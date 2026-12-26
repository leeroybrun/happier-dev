import { isSessionModelRefSourceBound, projectSessionModelRefToExecutionModelSelection, readSessionModelRefProviderConnectionId, type PersonalSessionModelRef, type SessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { randomUUID } from 'node:crypto';
import { readMachineIsolationPolicyV1, readMachineIsolationV1 } from '@happier-dev/protocol/machines/machineIsolationV1';
import { resolveManagedAgentSandbox } from '@happier-dev/protocol/teams/managedDefaults';
import { resolveDetachedRunManagedDefaults } from './resolveDetachedRunManagedDefaults';
import { evaluateNativeForkEligibility } from '@happier-dev/agents/session/controls/nativeForkEligibility';
import { readProviderSessionIdSessionState } from '@happier-dev/agents/session/state/bindings/providerSessionId';
import { readRuntimeDescriptorV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import { readAgentSessionCapabilities, readAgentNativeSandboxCapabilities } from '@/plugins/projection/registry/agentContributionDefinition';
import { normalizeExecutionRunSendDelivery, readExactInFlightRunInputRefusal } from './turnDelivery';
import { resolveExecutionRunInputAuthority } from '@/agent/executionRuns/policy/executionRunPermissionDecision';
import { FollowPolicyV1Schema, type FollowPolicyV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1';
import { findReasoningEffortOption } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import { resolveExecutionRunNotifyParentDefaultV1 } from '@happier-dev/protocol/execution/runs/executionRunNotifyParentDefaultV1';
import type { ExecutionRunOutputObservation } from '@happier-dev/protocol/reviews/reviewNarration';
import { readExecutionRunOfferedModel, usesExecutionRunProviderModel } from './structuredOutputAdmission';
import { isExecutionRunInRequesterAccountScope, isInstalledAccountExecutionRun, isSideQuestionForAnotherAccount, isUnnamedOwnerExecutionRun, resolveExecutionRunLaunchAuthority, resolveExecutionRunRequesterAccountId } from './requesterScope';
import { runWithScmAccountScope } from '@/scm/accountScope';
import { runWithScmExecutionRunAccountScope } from './profileStart';
import { hasUnstoredReviewFindings, materializeReviewFindings, readReviewFindingsMaterializationError, writesOwnReviewResult } from './materializeReviewFindings';
import { createMemberScmComparisonOperations } from '@/scm/rpc/memberScmComparison';

import {
  type ExecutionRunHostRuntime,
  type ExecutionRunHostRuntimeEvent,
  type ExecutionRunNativeInputContext,
} from './executionRunHostRuntime';
import type {
  ExecutionRunHistoryDeleteResult,
  ExecutionRunObservedInputTurn,
  ExecutionRunPermissionResponseBridgeResult,
  ExecutionRunPermissionCompletionInput,
} from './executionRunBridgeContract';
import { resolveNativePermissionChoice, resolvePlainNativePermissionChoice } from '@/agent/permissions/nativePermissionChoice';
import type { ACPMessageData, ACPProvider } from '../../../../api/session/sessionMessageTypes';
import type { StreamedTranscriptWriterSession } from '../../../../api/session/streamedTranscriptWriter';
import type { ExecutionBudgetRegistry } from '../../../../daemon/executionBudget/ExecutionBudgetRegistry';
import { buildBackendTargetKey } from '@happier-dev/protocol/backends/targets/backendTargetRef';
import { buildBackendTargetKeyV2, parseBackendTargetKeyV2, readBackendTargetRefV2, resolveBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { ExecutionRunApprovalProfileSetInputSchema, ExecutionRunScmDiffSummaryInputV1Schema, SessionTitleTaskInputV1Schema, readExecutionRunBackgroundTaskIdV1 } from '@happier-dev/protocol/execution/runs/startRequest';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { createActionExecuteFailureError, isActionOutcomeUnknownErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { refuseExecutionRunStartOutsideCallerGrantV1 } from '@happier-dev/protocol/actions/executor/executionRuns';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { EXECUTION_RUN_PARENT_SELECTION_UNAVAILABLE_MESSAGE, crewRowNamesOwnSelection,
  executionRunChildSelectionNeedsAppliedParent, readExecutionRunAppliedParentModelId, resolveExecutionRunAgentDefaultSelection, resolveExecutionRunChildSelection, type ExecutionRunAppliedParentSelection, type ExecutionRunAppliedParentSelectionReader, type ResolvedExecutionRunChildSelection } from './runtime/openInputs';
import type { AcpConfigOptionOverridesV1, BackendTargetRefV1, ConnectedServiceBindingsV2, ExecutionRunConnectedServicesLaunchV1, ExecutionRunUserTranscriptDirective, ExecutionRunBridgeLifecycleHookEventIdV1, ExecutionRunListRequest, ExecutionRunPublicState, ExecutionRunStartRequest, ExecutionRunResultContractV1, TeamCredentialProviderModelSelectionV1, SessionRunPromptReadActionIdV1, SessionRunPromptContextV1, SessionInputCausalPermissionAuthorityV1, SecretReferenceOverlayV1 } from '@happier-dev/protocol';
import { SessionRunPromptContextV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import {
  buildTrustedHostSessionInputAdmissionV1,
  readSessionInputCausalPermissionAuthorityV1,
  type SessionInputAdmissionReceiptV1,
  type SessionInputRequest,
} from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { executionRunPermissionIntentV1 } from '@happier-dev/protocol/actions/executionRunActionPermissionMode';
import { resolveEffectivePermissionMode } from '@happier-dev/protocol/actions/permissionPrivilege';
import { renderSessionInputContextBlockV1, renderWorkerUpdatePromptBlockV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import { isSessionProviderInputOutcomeTerminal, type DurableProviderInputAcceptanceV1, type SessionProviderInputOutcome } from '@happier-dev/agent-session-host/providerInputOutcome';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { sameQualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { readActionCompletionRunObservationV1, isActionCompletionRunObservationPendingV1 } from '@happier-dev/protocol/actions/actionCompletion';
import { listSecretReferenceOverlayV1BindingNames } from '@happier-dev/protocol/profiles/secretReferenceOverlayV1';
import { refuseSavedSecret } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import { selectRunStartEnvironmentV1, type RunStartEnvironmentV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { EXECUTION_RUN_START_ACTION_ID_V1, REVIEW_NEW_ROUND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { readWorkflowRunLaunchProfileV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';

import { VoiceAgentError, VoiceAgentManager } from '../../../voice/agent/VoiceAgentManager';
import type {
  SessionExecutionRunBrokerAuthorityRequestV1,
  SessionExecutionRunBrokerAuthorityResponseV1,
} from '@happier-dev/protocol';
import { resolveCliVoicePromptPreparation } from '../../../prompts/library/resolveCliVoicePromptStackBlocks';
import type { VoicePromptPreparation } from '../../../voice/agent/voiceAgentTypes';
import { configuration } from '../../../../configuration';
import {
  type ExecutionRunActionParams,
  type ExecutionRunActionResult,
  type ExecutionRunManagerStartParams,
  type AttachRetainedRunSessionInput,
  type RetainedRunSessionInputAttachment,
  type ExecutionRunStartResult,
  type ExecutionRunState,
} from './executionRunTypes';
import { reviewScopeForInput } from '@happier-dev/protocol/reviews/reviewEngines';
import type { ExecutionRunStructuredMeta } from '@/agent/executionRuns/profiles/ExecutionRunIntentProfile';
import type { ExecutionRunBackendStartContext } from '@/agent/executionRuns/registry/executionRunBackendTypes';
import type { ExecutionRunBackendController, ExecutionRunController } from '@/agent/executionRuns/controllers/types';
import { readBackendResumableRuntimeId } from '@/agent/executionRuns/controllers/types';
import {
  buildExecutionRunProfileCatalog,
  resolveExecutionRunIntentProfile,
  resolveExecutionRunIntentProfileFromCatalog,
  resolveExecutionRunProfileSelectionForAgent,
  type ExecutionRunProfileContributionCatalog,
} from '@/agent/executionRuns/profiles/intentRegistry';
import { createExecutionRunBridgeRuntime } from './createExecutionRunBridgeRuntime';
import type { ExecutionRunConnectedAccountProviderLaunch, ExecutionRunProviderLaunchServices, ExecutionRunTeamCredentialProviderBindingPreparer } from './runtime/providerLaunch';
import type { ExecutionRunManagedProviderEndpointPreparer } from './runtime/managedProvider';
import type { ResolveManagedProviderPurposeBindingIntent } from '@/providers/managed/resolvePurposeBindingSnapshot';
import type { ProviderRuntimeModelProjectionReader } from '@/providers/spawn/runtimeCatalog';
import type { ExecutionRunConnectedServicesSelectionReport } from './runtime/create';
import { withExecutionRunHostRuntimeCleanup } from './hostRuntime/cleanup';
import { readStoredCredentials } from '@/persistence';
import { SessionTeamCredentialLaunchUnavailableError } from '@/session/services/sessionTeamCredentialLaunchError';
import { createLazyExecutionRunHostRuntime } from './hostRuntime/lazy';
import { borrowExecutionRunRuntimeTurn } from './hostRuntime/borrowedTurn';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { buildSessionTranscriptRetrievalInvocation } from '@/agent/tools/happierTools/runtime/buildSessionTranscriptRetrievalInvocation';
import { readBackgroundRunTaskChoice, readLlmTaskRunnerCandidatesOnThisMachine, resolveLlmTaskRunnerOnThisMachine } from '@/agent/executionRuns/tasks/llmTaskRunner';
import { projectLlmTaskRunnerResolutionWireV1 } from '@happier-dev/protocol/llm/tasks/llmTaskRunnerSelection';
import { createUsageObservationPublisher } from '@/usage/createUsageObservationPublisher';
import { readRequesterAccountActionTransportContext, readRequesterAccountActionContext, readRunRequesterAuthorization } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { hasInstalledRuntimeAccountCustody } from '@/daemon/lifecycle/requesterWorkAttribution';
import { resolveBackendTargetFromSessionMetadata } from '@/session/backendTargets/resolveBackendTargetFromSessionMetadata';
import {
  createExecutionRunSnapshotLease,
  executionRunContributionSnapshotUnavailable,
} from './contributionSnapshotLease';
import { readExecutionRunAppliedChildSelection, resolveExecutionRunResumeBackendOptions } from './resolveExecutionRunResumeBackendOptions';
import type { ExecutionRunWorkflowObservationSink } from './executionRunWorkflowObservation';
import {
  cancelVoiceAgentTurnStream,
  commitVoiceAgentUserTranscript,
  readVoiceAgentTurnStream,
  startVoiceAgentTurnStream,
} from './voiceAgentTurnStreams';
import { sendBackendLongLivedRun } from './send/backendLongLivedPrompt';
import { joinFinishedTurnPublication, stopExecutionRun } from './executionRunStop';
import { applyExecutionRunAction } from './executionRunApplyAction';
import { getExecutionRunAvailableActionIds } from './availableActionIds';
import { executeBoundedBackendRun } from './bounded/loop';
import { ensureExecutionRun, type ExecutionRunEnsureResult } from './ensureExecutionRun';
import { captureExecutionRunResumeMaterialization, type ExecutionRunResumeMaterializationAuthority } from './resumeBackendController';
import { applyReviewWalkthroughAction, applyReviewExplainFindingsAction, type ReviewNarrationInputAdmission } from './reviewNarrationAction';
import { readEffectiveReviewFindings } from '@/agent/reviews/normalize/readEffectiveReviewFindings';
import { readRetainedReviewFindings } from '@/agent/reviews/normalize/readRetainedReviewFindings';
import { finishExecutionRun } from './finishExecutionRun';
import { shouldWakeParentForExecutionRunUpdate } from './executionRunWorkerUpdate';
import { isExecutionRunControllerCurrent, settleExecutionRunController } from './settleExecutionRunController';
import { createNativeProcessCustodyForHost } from '@/plugins/runtime/invocation/services/exec';
import {
  createExecutionRunOccurrenceWitnessRegistry,
  projectExecutionRunInputTurns,
  type ExecutionRunOccurrenceWitnessReaderV1,
  type RegisterExecutionRunOccurrence,
} from './runOccurrenceWitness';
import { readExecutionRunStartLimits } from './rolePolicy';
import { limitAgentStartToCallerV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import type { AgentStartCallerLimitsV1 } from '@happier-dev/protocol/account/settings/admitAgentStartV1';
import type { ExecutionRunAdmittedPendingInputV1 } from '@/api/session/client/transport/sessionClientInteractionApi';
import { refuseExecutionRunInputOutsideTokenLimits } from './callerLimits';
import { createExecutionRunPendingInputConsumer, type ExecutionRunPendingInputConsumer } from './pending/executionRunPendingInputConsumer';
import { createRetainedExecutionRunInputDelivery, observeRetainedExecutionRunTurns, readRetainedExecutionRunInputTextReservation } from './pending/retainedExecutionRunInputDelivery';
import { publishExecutionRunTurn } from './publishExecutionRunTurn';
import { resolveAgentDisplayTitle } from '@/agent/catalog/agentDisplayTitle';
import { createRuntimeFailureTranscriptProjector } from '@/agent/runtime/session/transcripts/runtimeFailureTranscript';
import { commitRuntimeTurnCancellationMarker, commitRuntimeTurnFailureMarker } from '@/agent/runtime/session/transcripts/projectRuntimeTranscriptEvent';
import { buildExecutionRunProfileStartParams } from './profileStart';
import { buildExecutionRunResultContractPrompt } from '@happier-dev/protocol/execution/runs/resultContract';
import { projectExecutionRunTranscriptBody } from './sidechainStreamText';
import {
  acknowledgeExecutionRunWorkerUpdate,
  deleteRetainedExecutionRunHistory,
  openFiniteReviewWork,
  readPendingExecutionRunWorkerUpdates,
  reconcileRetainedExecutionRunRecord,
  reconcileRetainedExecutionRunRecords,
  retainExecutionRunState,
  subscribeToRetainedExecutionRunExpiry,
  type RetainedExecutionRunWorkerUpdate,
} from '@/daemon/executionRunRegistry';
import type {
  HostContextOnlySourceInput,
  PreparedWorkerContextItem,
} from '@/agent/runtime/session/contextOnly/hostContextOnlyInput';
import { deriveExecutionRunIdFromActionRequestId, omitExecutionRunRoleCompositionContext, projectExistingExecutionRunStartResult, startExecutionRun } from './startExecutionRun';
import { cancelCurrentExecutionRunTurn } from './cancelCurrentExecutionRunTurn';
import type { ExecutionRunTranscriptPublisher } from './executionRunTranscriptPublisher';
import { buildExecutionRunTranscriptCall, buildRetainedExecutionRunTranscriptResult, shouldPublishExecutionRunTranscriptMarker } from './executionRunTranscriptPublisher';
import { enqueueExecutionRunMarkerWrite, writeExecutionRunActivityMarker, type ExecutionRunActivityMarkerOptions } from './activityMarkers';
import type { ExecutionRunHostBridgeContract, ExecutionRunHostDisposeReason, ExecutionRunIngressStartParams, ExecutionRunRequestedStartParams, ExecutionRunStartCaller } from './executionRunBridgeContract';
import { resolveExecutionRunRequester, readExecutionRunWorkAuthority } from './takeExecutionRunInput';
import type { ExecutionRunRequestedBy } from './executionRunTypes';
import { EXECUTION_RUN_HOST_LOSS_OCCURRENCE_PREFIX, isExecutionRunResultSettled, type RetainedExecutionRunRecord } from './retainedState';
import { areExecutionRunBackendTargetsEqual, matchesExecutionRunLegacyBackendId, resolveExecutionRunRuntimeBackendId, resolveExecutionRunRuntimeBackendTarget } from './backendTargets';
import {
  bindExecutionRunInputPermissionStore,
  createStandaloneExecutionRunPermissionStore,
  readExecutionRunPermissionResponseFromDispatch,
  observeExecutionRunPermissionStore,
  readExecutionRunPermissionResponseTargetFromDispatch,
  type ExecutionRunParentSessionPermissionResponseTarget,
  type ExecutionRunPermissionRequestStore,
  type ExecutionRunPermissionRequestStoreProvider,
} from './executionRunPermissionResponseTarget';
import type { AgentStateResponseTargetDispatch } from '@/agent/permissions/agentStateRequestStore';
import { readExecutionRunParentSessionPermissionResponseTarget } from '@/agent/executionRuns/policy/executionRunPermissionInteractionPolicy';
import { buildRunScopedExecutionPermissionRequestId } from '@/agent/executionRuns/policy/runScopedExecutionPermissionHandler';
import { readRunScopedExecutionPermissionRequestIdentity } from '@happier-dev/protocol/execution/runs/runPrimitives';
import { isAgentStructuredQuestionRequest } from '@/agent/permissions/requestKind';
import { normalizeStructuredQuestionPermissionAnswers, readStructuredQuestionPermissionQuestions } from '@/agent/permissions/structuredQuestionAnswers';
import { emitBridgeLifecycleHookEventBestEffort } from '@/agent/runtime/bridges/_shared/emitBridgeLifecycleHookEventBestEffort';
import { createExecutionRunCodedError, createExecutionRunDiagnosticError, EXECUTION_RUN_ACCOUNTS_CHANGED, projectExecutionRunError, markExecutionRunStartPreparationFailure } from './errors';
import type { ResolvedCliEngineRegistry } from '@/agent/runtime/registry/engineRegistryTypes';
import type { ResolvedContributionRegistry } from '@/plugins/projection/registry/types';
import type {
  ExecutionRunHostRunScopeBinding,
  NativeAgentSessionInteractionHostBinding,
  NativeAgentSessionRunTranscriptTarget,
} from '@/agent/runtime/registry/engineRegistryTypes';
import { runWithExecutionRunTranscriptCustody, createExecutionRunTranscriptProjection } from './messages/sessionStateEmission';
import { isCommittedTranscriptAdmissionSatisfied } from '@happier-dev/agent-session-host/transcriptPort';
import { joinStreamedAnswersToTranscript, writeTranscriptAnswerByHost } from '@happier-dev/agent-session-host/projectRuntimeTranscriptEvent';
import { createExecutionRunTranscriptCustodyError, awaitHomeUntilExecutionRunEnds, endExecutionRunHomeDeliveryWait, isExecutionRunTranscriptCustodyError, readExecutionRunAnswerAdmission } from './executionRunTranscriptPublisher';
import { logger } from '@/ui/logger';
import { redactTranscriptSecrets, runInExecutionRunTranscriptSecretScope } from '@/api/session/client/transport/transcriptSecretRedaction';
import { projectSessionComposerAttachmentDispatchInput } from '@/agent/runtime/runPermissionModePromptLoop';
import type { AccountSettingsSnapshotResolver, ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveExecutionRunLifecycle } from './resolveExecutionRunLifecycle';
import { projectExecutionRunPublicState, readBackendExecutionRunTurnInFlight, type ExecutionRunPublicStateUpdateOptions } from './publicState';
import { ExecutionRunQuestionOfferSchema, isExecutionRunActive } from '@happier-dev/protocol/execution/runs/responseSchemas';
import {
  LaunchSecretReferenceOverlayError,
  attachLaunchSecretReferenceOverlayProviderError,
  assertRequiredMachineSecrets,
  resolveSecretReferenceOverlayEnvironment,
} from '@/settings/secrets/secretReferenceOverlay';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScopeStore';
import { prepareProviderSettingsForCli } from '@/providers/settings/hydrate';
import { readHeldRunProvider, readHeldWorkflowStartEnvironments } from '@/daemon/workflows/heldWorkflowStepSession';
import { readInstallationIdentityIfExists } from '@/daemon/identity/store';
import { SavedSecretOperationAdmissionError } from "@/settings/secrets/savedSecretCatalogRead";
import { createSavedSecretMaterializerFromSnapshotV1 } from '@/settings/secrets/savedSecretCatalog';
import type { ReviewRunCommentService } from '@/agent/executionRuns/profiles/review/reviewComments';
import { readWorktreeChangeFingerprint } from '@/scm/readWorktreeChangeFingerprint';
import { createExecutionRunProjectSetup, createExecutionRunProjectSetupOperationOwner, readExecutionRunProjectSetupSnapshot,
  settleExecutionRunProjectSetup } from './executionRunProjectSetup';
import type { ExecutionRunProjectLaunchContext } from '@/agent/runtime/registry/engineRegistryTypes';
import { appendExecutionRunControllerHostBarrier } from '@/agent/executionRuns/controllers/failureSignal';
import { EXECUTION_RUN_REPLY_REFUSALS_META_KEY, fulfillExecutionRunInputReply, isExecutionRunCommittedAssistantResult, observeExecutionRunCommittedReply } from './messages/sessionMessageReply';

type ExecutionRunProfileCatalogResolution = Readonly<{
  profileCatalog: ExecutionRunProfileContributionCatalog;
  engineRegistry: ResolvedCliEngineRegistry;
  release?: () => Promise<void>;
  providerLaunch?: ExecutionRunProviderLaunchServices;
  readNativeOfferedModel?: ExecutionRunManagerStartParams['readNativeOfferedModel'];
  nativeModelRegistry?: ResolvedContributionRegistry;
}>;

async function awaitExecutionRunObservation<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return await promise;
  signal.throwIfAborted();
  let onAbort!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason ?? new Error('Execution run wait cancelled'));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
  try {
    return await Promise.race([promise, cancelled]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/**
 * One host-authored prompt projection for a retained Session-owned Run.
 * Launch provenance and advertised reads are descriptive only; Action calls
 * still re-enter their canonical policy, authority, and currentness owners.
 */
export function buildExecutionRunSessionPromptContext(params: Readonly<{
  sessionId: string;
  launchOrigin?: ExecutionRunStartRequest['launchOrigin'];
  supportedReadActions: readonly SessionRunPromptReadActionIdV1[];
}>): SessionRunPromptContextV1 {
  const origin = params.launchOrigin?.kind === 'discussion'
    ? {
        kind: params.launchOrigin.kind,
        serverId: params.launchOrigin.serverId,
        discussionId: params.launchOrigin.discussionId,
        messageIds: params.launchOrigin.messageIds,
      }
    : null;
  return SessionRunPromptContextV1Schema.parse({
    kind: 'happier_session_run',
    sessionId: params.sessionId,
    ...(origin ? { origin } : {}),
    supportedReadActions: params.supportedReadActions,
  });
}

type ExecutionRunRuntimeCreateOptions = Readonly<{
  reviewVerification?: ExecutionRunManagerStartParams['reviewVerification'];
  backgroundTaskDirect?: true | 'voice_auto';
  runnerAgentTarget?: import('@happier-dev/protocol').AgentExecutionTargetV1;
  nativeSandbox?: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionConfigurationSnapshot['nativeSandbox'];
  functionTools?: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionOpenRequest['functionTools'];
  projectLaunchContext?: import('@/agent/runtime/registry/engineRegistryTypes').ExecutionRunProjectLaunchContext;
  projectContext?: import('@happier-dev/protocol/projects/projectSessionDefaultsSelectionV1').ProjectSessionDefaultsContextSelectionV1;
  projectSetupOperation?: import('@/workspaces/projectSetup/projectSetupExecution').ProjectSetupOperationContext;
  cwd?: string;
  runId?: string;
  controllerOccurrenceId?: string;
  callId?: string;
  sidechainId?: string;
  getPermissionRequestStore?: ExecutionRunPermissionRequestStoreProvider;
  backendId: string;
  backendTarget?: BackendTargetRefV1;
  permissionMode: string;
  workspaceWrites?: 'allow' | 'deny';
  modelId?: string;
  modelSelection?: PersonalSessionModelRef;
  teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
  sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
  modelSelectionSource?: ResolvedExecutionRunChildSelection['modelSelectionSource'];
  secretReferenceOverlay?: SecretReferenceOverlayV1;
  /** First launch only: materialized before Run creation and retained only in this runtime closure. */
  secretReferenceEnvironment?: Readonly<Record<string, string>>;
  broughtPreset?: RunStartEnvironmentV1['launchProfile'];
  causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
  accountSettings?: Readonly<Record<string, unknown>> | null;
  connectedServices?: ConnectedServiceBindingsV2 | null;
  connectedServicesDefaultServiceIds?: readonly string[];
  start?: ExecutionRunBackendStartContext;
  engineRegistry?: ResolvedCliEngineRegistry;
  providerLaunch?: ExecutionRunProviderLaunchServices;
  onConnectedServicesSelection?: (selection: ExecutionRunConnectedServicesSelectionReport) => void | Promise<void>;
  onConnectedServicesRegistration?: (registration: ExecutionRunConnectedServicesLaunchV1) => void | Promise<void>;
  machineId?: string;
  resolveProvidersFeatureEnabled?: () => boolean | Promise<boolean>;
  resolveAccountSettingsSnapshot?: import('@/settings/accountSettings/activeAccountSettingsSnapshot').AccountSettingsSnapshotResolver;
}>;

function bindRetainedRunProjectLaunch(
  launch: ExecutionRunProjectLaunchContext | undefined,
  authorization: NonNullable<ExecutionRunProjectLaunchContext['ingress']>['callerInputAuthorization'],
): ExecutionRunProjectLaunchContext | undefined {
  const ingress = launch?.ingress;
  return launch && ingress && authorization ? {
    ...launch,
    forRunLifetime: signal => {
      // Admission already selected the requester and Machine. Project/setup
      // consume that selection under the Run's signal. New Account reads
      // use the retained ports and their own credential checks.
      const isCurrent = async () => !signal.aborted;
      const bindActionContext = <T extends NonNullable<typeof ingress.localActionContext>>(context: T) => ({
        ...context, signal, externalActionExecutionAuthorization: authorization, callerInputAuthorization: authorization,
        verifyMachineAdmissionCurrent: isCurrent, operationProgress: undefined, operationOwnerUpdate: undefined,
        operationAcceptance: undefined, operationCancellation: undefined, operationReview: undefined,
      });
      return { ...launch, isCurrent, requester: undefined, operation: undefined,
        ingress: { ...bindActionContext(ingress),
          requesterSessionBootstrap: undefined,
          ...(ingress.localActionContext ? { localActionContext: bindActionContext(ingress.localActionContext) } : {}) },
        ...(launch.setupAutostart ? { setupAutostart: { ...launch.setupAutostart, callerInputAuthorization: authorization,
          context: bindActionContext(launch.setupAutostart.context) } } : {}) };
    },
  } : launch;
}

function isExecutionRunProfileCatalogResolution(
  value: unknown,
): value is ExecutionRunProfileCatalogResolution {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const resolution = value as Partial<ExecutionRunProfileCatalogResolution>;
  const engineRegistry = resolution.engineRegistry;
  const contributions = engineRegistry?.contributions;
  return Boolean(
    resolution.profileCatalog
    && engineRegistry
    && typeof engineRegistry.resolveForBackendId === 'function'
    && contributions
    && contributions.agentDefinitionsById instanceof Map,
  );
}

function compareExecutionRunStatesForList(left: ExecutionRunState, right: ExecutionRunState): number {
  if (left.startedAtMs !== right.startedAtMs) {
    return right.startedAtMs - left.startedAtMs;
  }
  return left.runId.localeCompare(right.runId);
}

function normalizeExecutionRunListLimit(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

async function prepareExecutionRunManagerStartParams(
  { preparedReviewScmScope, ...params }: ExecutionRunManagerStartParams,
  cwd: string,
  profileCatalog: ExecutionRunProfileContributionCatalog,
  { engineRegistry, hasExplicitReviewRunnerBinding, readReplaySummaryCandidates }: Readonly<{
    engineRegistry?: ExecutionRunProfileCatalogResolution['engineRegistry'];
    hasExplicitReviewRunnerBinding: boolean;
    readReplaySummaryCandidates?: () => ReturnType<typeof readLlmTaskRunnerCandidatesOnThisMachine>;
  }>,
): Promise<ExecutionRunManagerStartParams> {
  const runtimeTarget = resolveExecutionRunRuntimeBackendTarget(params.backendTarget, engineRegistry?.contributions);
  if (runtimeTarget) params = { ...params, backendTarget: runtimeTarget };
  if (params.intent === 'review') {
    const selection = resolveExecutionRunProfileSelectionForAgent(profileCatalog, {
      intent: params.intent,
      agentId: resolveExecutionRunRuntimeBackendId(params.backendTarget),
      profileId: params.profileId,
      profileSourceCustody: params.profileSourceCustody,
      reviewScope: reviewScopeForInput(params.intentInput),
    });
    if (selection) params = { ...params, profileId: selection.profileId,
      ...(selection.profileSourceCustody ? { profileSourceCustody: selection.profileSourceCustody } : {}) };
  }
  const profile = resolveExecutionRunIntentProfileFromCatalog(
    profileCatalog,
    params.intent,
    params.profileId,
    params.profileSourceCustody,
  );
  const input = params.intentInput && typeof params.intentInput === 'object' && !Array.isArray(params.intentInput)
    ? params.intentInput as Readonly<Record<string, unknown>> : {};
  const offeredModel = (params.intent === 'scm_diff_summary'
    || (params.intent === 'review' && Array.isArray(input.outputs) && input.outputs.includes('walkthrough')))
    ? await readExecutionRunOfferedModel({ ...params, cwd }) : undefined;
  const startProfilePatch = await runWithScmExecutionRunAccountScope({
    requesterWorkAttributionV1: params.requesterWorkAttributionV1,
    executionAuthorization: params.requesterExecutionAuthorization ?? params.projectLaunchContext?.ingress?.callerInputAuthorization,
    workflowOriginSessionId: params.workflowOriginSessionId,
  }, () => profile.prepareStartParams?.({
    sessionId: params.sessionId,
    request: omitExecutionRunRoleCompositionContext(params) as unknown as ExecutionRunStartRequest,
    hasExplicitReviewRunnerBinding,
    ...(params.intent === 'voice_agent' ? { promptCredentials: params.promptCredentials, readReplaySummaryCandidates } : {}),
    ...(preparedReviewScmScope ? { preparedReviewScmScope } : {}),
    ...(params.accountSettings ? { accountSettings: params.accountSettings } : {}),
    cwd,
    ...(offeredModel?.contextWindowTokens ? { contextWindowTokens: offeredModel.contextWindowTokens } : {}),
  }));

  const prepared: Record<string, unknown> = {
    ...(params as unknown as Record<string, unknown>),
    cwd,
    // A profile may name its own folder: a captured comparison is investigated in its saved copy.
    ...(startProfilePatch ?? {}),
    requesterWorkAttributionV1: params.requesterWorkAttributionV1,
    ...(offeredModel ? { nativeOfferedModel: offeredModel } : {}),
  };
  if (params.intent !== 'side_question') delete prepared.replay;

  return prepared as ExecutionRunManagerStartParams;
}

export type ExecutionRunHostBridgeOptions = Readonly<{
  readMachineMetadataSnapshot?: () => import('@happier-dev/protocol/machines/machineMetadataFieldV1').MachineMetadataFieldReadV1;
  admitStart?: () => Promise<void>;
  /** Installed host Account, captured by composition rather than supplied by a Run request. */
  runtimeAccountId?: string;
  parentProvider: ACPProvider;
  cwd: string;
  sendAcp: ExecutionRunTranscriptPublisher;
  streamedTranscriptSession?: StreamedTranscriptWriterSession;
  transcriptWriter?: Readonly<{
    appendUserTextCommitted?: (
      text: string,
      options: Readonly<{ localId: string; meta: Record<string, unknown> }>,
    ) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
    appendAssistantTextCommitted?: (
      text: string,
      options: Readonly<{ localId: string; meta: Record<string, unknown> }>,
    ) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
    commitVoiceAgentTranscriptTurn: (turn: Readonly<{
      turnId: string;
      user: Readonly<{ text: string; localId: string; meta: Record<string, unknown> }>;
      assistant: Readonly<{ text: string; meta: Record<string, unknown> }>;
    }>) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
  }>;
  onPublicStateUpdated?: (run: ExecutionRunPublicState) => void;
  onVoiceAgentWelcomed?: (run: ExecutionRunPublicState, welcomedEpoch: number) => void | Promise<void>;
  getNowMs?: () => number;
  boundedTimeoutMs?: number;
  maxTurns?: number;
  budgetRegistry?: ExecutionBudgetRegistry;
  getPermissionRequestStore?: ExecutionRunPermissionRequestStoreProvider | null;
  resolveAccountSettings?: () => Promise<Record<string, unknown> | null> | Record<string, unknown> | null;
  resolveRunReportPolicy?: (signal?: AbortSignal) => Promise<FollowPolicyV1>;
  resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
  resolveManagedPurposeBindingIntentSelection?: import('@/providers/modelManagement/connectedAccountCatalog').ResolveManagedProviderPurposeBindingIntentSelection;
  managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
  connectedAccountProviderLaunch?: ExecutionRunConnectedAccountProviderLaunch;
  readModelProjection?: ProviderRuntimeModelProjectionReader;
  prepareManagedEndpoint?: ExecutionRunManagedProviderEndpointPreparer;
  resolveVoicePromptPreparation?: (args: Readonly<{
    settings?: unknown;
    profileId?: string | null;
    sessionId?: string | null;
    workingDirectory?: string | null;
    signal?: AbortSignal;
  }>) => Promise<VoicePromptPreparation>;
  resolveProtectedVoicePromptPreparation?: (args: Readonly<{
    sessionId: string;
    /** The Run's recorded requester; it outlives the signed admission across host loss. */
    requesterAccountId?: string;
    authorization?: ExternalActionExecutionAuthorizationV1;
    signal?: AbortSignal;
  }>) => Promise<VoicePromptPreparation>;
  executionRunProfileCatalog?: ExecutionRunProfileContributionCatalog;
  resolveExecutionRunProfileCatalog?: (backendTarget?: ExecutionRunManagerStartParams['backendTarget'],
    runnerAgentTarget?: ExecutionRunManagerStartParams['runnerAgentTarget'], nativeRequester?: ExecutionRunManagerStartParams['nativeRequester'],
    pickedSecretNames?: readonly string[]) =>
    | Promise<ExecutionRunProfileCatalogResolution>
    | ExecutionRunProfileCatalogResolution;
  happyHomeDir?: string;
  sessionInteractionHost?: NativeAgentSessionInteractionHostBinding;
  prepareRunTeamCredentialProviderBinding?: ExecutionRunTeamCredentialProviderBindingPreparer;
  reviewComments?: ReviewRunCommentService;
  checkConnectedServicesGenerationCurrent?: (input: Readonly<{
    runId: string;
    registration: ExecutionRunConnectedServicesLaunchV1;
    signal?: AbortSignal;
  }>) => Promise<Readonly<{ current: boolean }>>;
  machineId?: string;
  resolveProvidersFeatureEnabled?: () => boolean | Promise<boolean>;
  resolveAccountSettingsSnapshot?: import('@/settings/accountSettings/activeAccountSettingsSnapshot').AccountSettingsSnapshotResolver;
}>;

/** The Session's own host would answer with its owner's Agent. The asker's question runs outside the Session. */
const SIDE_QUESTION_RUNNER_UNAVAILABLE = {
  errorCode: 'LLM_TASK_RUNNER_UNAVAILABLE',
  error: "A side question about another person's session runs on a computer you can use. Update Happier and ask again.",
} as const;

/**
 * Canonical execution-run host-bridge owner. The older March/plan-only
 * `AgentExecutionRunRuntimeBridge` / `createExecutionRunRuntimeBridge.ts` naming is superseded by
 * this class plus the shared execution-run runtime helpers it composes.
 */
type ExecutionRunTurnInput = Readonly<{
  message: string;
  resume?: boolean;
  delivery?: unknown;
  localInputId?: string;
  resultContract?: ExecutionRunResultContractV1;
  structuredInput?: import('@happier-dev/protocol').HappierStructuredInputV1;
  causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
  actionRequestId?: string;
  effectiveCallerPermissionMode?: string;
  signal?: AbortSignal;
  permissionRequestStore?: ExecutionRunPermissionRequestStore;
  workflowObservationSink?: ExecutionRunWorkflowObservationSink;
  admittedRun?: ExecutionRunState;
  startEnvironment?: RunStartEnvironmentV1;
  projectLaunchContext?: ExecutionRunRuntimeCreateOptions['projectLaunchContext'];
  /** Session Pending custody, installed before the recovered bounded turn can emit output. */
  pendingInput?: Readonly<{
    acceptance: Promise<DurableProviderInputAcceptanceV1>;
    observe: (outcome: SessionProviderInputOutcome) => void;
    senderLimits?: ExecutionRunNativeInputContext['senderLimits'];
  }>;
}>;
type RequestedTurnInput = ExecutionRunTurnInput & Readonly<{ requestedBy: ExecutionRunRequestedBy }>;

export class ExecutionRunHostBridge implements ExecutionRunHostBridgeContract {
  readonly projectSetupOperations: ReturnType<typeof createExecutionRunProjectSetupOperationOwner>;

  private resolveRunProjectSetupOperation(runId: string, context?: ExecutionRunProjectLaunchContext) {
    const run = this.runs.get(runId);
    const controller = this.controllers.get(runId);
    if (!run || controller?.kind !== 'backend' || controller.cancelled) return undefined;
    if (run.projectSetup && 'context' in run.projectSetup && run.projectSetup.context.signal === controller.backend.getRuntimeLifetimeSignal()) return run.projectSetup.context;
    const ingress = context?.ingress;
    const accountId = context?.requester?.bootstrap.attribution.accountId ?? ingress?.machineAdmission?.actorAccountId
      ?? ingress?.callerInputAuthorization?.binding.accountId ?? run.requesterWorkAttributionV1?.accountId;
    const machineId = this.machineId ?? context?.requester?.bootstrap.attribution.machineId
      ?? ingress?.machineAdmission?.machineId ?? run.requesterWorkAttributionV1?.machineId;
    if (!accountId || !machineId) return undefined;
    const setup = createExecutionRunProjectSetup({ runId, scope: { accountId, machineId, ...(run.sessionId ? { sessionId: run.sessionId } : {}) },
      signal: controller.backend.getRuntimeLifetimeSignal(), readRun: () => this.runs.get(runId),
      publish: () => {
        this.emitPublicStateUpdated(runId);
        const current = this.runs.get(runId)?.projectSetup;
        const operation = current && readExecutionRunProjectSetupSnapshot(current);
        const binding = controller.workflowObservation;
        if (operation?.setupReview && binding) controller.pendingHostBarrier = appendExecutionRunControllerHostBarrier(controller,
          () => binding.sink.commit({ kind: 'project_setup', runId, localInputId: binding.localInputId, operation }),
          () => this.emitPublicStateUpdated(runId));
      } });
    this.runs.set(runId, { ...run, projectSetup: setup });
    return setup.context;
  }
  private readonly admitStart: ExecutionRunHostBridgeOptions['admitStart'];
  private readonly parentProvider: ACPProvider;
  private readonly cwd: string;
  private readonly sendAcp: ExecutionRunTranscriptPublisher;
  private readonly streamedTranscriptSession: StreamedTranscriptWriterSession | null;
  private readonly transcriptWriter:
    | Readonly<{
        appendUserTextCommitted?: (
          text: string,
          options: Readonly<{ localId: string; meta: Record<string, unknown> }>,
        ) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
        appendAssistantTextCommitted?: (
          text: string,
          options: Readonly<{ localId: string; meta: Record<string, unknown> }>,
        ) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
        commitVoiceAgentTranscriptTurn: (turn: Readonly<{
          turnId: string;
          user: Readonly<{ text: string; localId: string; meta: Record<string, unknown> }>;
          assistant: Readonly<{ text: string; meta: Record<string, unknown> }>;
        }>) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
      }>
    | null;
  private readonly getNowMs: () => number;
  private readonly boundedTimeoutMs: number | null;
  private readonly maxTurns: number | null;
  private readonly budgetRegistry: ExecutionBudgetRegistry | null;
  private readonly happyHomeDir: string | null;
  private readonly sessionInteractionHost: NativeAgentSessionInteractionHostBinding | null;
  private readonly readMachineMetadataSnapshot: ExecutionRunHostBridgeOptions['readMachineMetadataSnapshot'];
  private readonly prepareRunTeamCredentialProviderBinding: ExecutionRunTeamCredentialProviderBindingPreparer | null;
  private readonly reviewComments: ReviewRunCommentService | undefined;
  private readonly checkConnectedServicesGenerationCurrent: ExecutionRunHostBridgeOptions['checkConnectedServicesGenerationCurrent'];
  private readonly machineId: string | null;
  private readonly runtimeAccountId: string | undefined;
  private readonly resolveProvidersFeatureEnabled: ExecutionRunHostBridgeOptions['resolveProvidersFeatureEnabled'];
  private readonly resolveAccountSettingsSnapshot: ExecutionRunHostBridgeOptions['resolveAccountSettingsSnapshot'];
  private readonly resolveAccountSettings: ExecutionRunHostBridgeOptions['resolveAccountSettings'];
  private readonly resolveRunReportPolicy: ExecutionRunHostBridgeOptions['resolveRunReportPolicy'];
  private readonly resolveManagedPurposeBindingIntent: ExecutionRunHostBridgeOptions['resolveManagedPurposeBindingIntent'];
  private readonly resolveManagedPurposeBindingIntentSelection: ExecutionRunHostBridgeOptions['resolveManagedPurposeBindingIntentSelection'];
  private readonly managedProviderAccountAuthority: ExecutionRunHostBridgeOptions['managedProviderAccountAuthority'];
  private readonly connectedAccountProviderLaunch: ExecutionRunHostBridgeOptions['connectedAccountProviderLaunch'];
  private readonly readModelProjection: ExecutionRunHostBridgeOptions['readModelProjection'];
  private readonly prepareManagedEndpoint: ExecutionRunHostBridgeOptions['prepareManagedEndpoint'];
  /** Rebuildable projection of the marker owner's retained terminal completions. Taking never consumes. */
  private readonly workerUpdates = new Map<string, RetainedExecutionRunWorkerUpdate>();
  private readonly workerUpdateWaiters = new Set<(sessionId: string) => void>();
  private workerUpdatePublisher: Readonly<{
    sessionId: string;
    publish: (input: Pick<PreparedWorkerContextItem, 'localId' | 'update'>) => Promise<void>;
  }> | null = null;
  private workerUpdateRecovery: Promise<void> | null = null;
  private workerUpdateAcknowledgements: Promise<void> = Promise.resolve();
  private readonly getPermissionRequestStore: ExecutionRunPermissionRequestStoreProvider | null;
  private readonly runs = new Map<string, ExecutionRunState>();
  private readonly unsubscribeRetainedRunExpiry: () => void;
  private readonly unsubscribeHomeConnection: (() => void) | undefined;
  /** The Home refused this process's sign-in for good, so a finished answer has no receipt to wait for. */
  private readonly homeRefused = new AbortController();
  private retainedRunRecovery: Promise<void> | null = null;
  private readonly controllers = new Map<string, ExecutionRunController>();
  private readonly boundedRecoveryInputs = new Map<string, { localId: string; consumer?: ExecutionRunPendingInputConsumer }>();
  private readonly markerWriteChains = new Map<string, Promise<void>>();
  private readonly terminalMarkerWritePromises = new Map<string, Promise<void>>();
  /** What an Agent streams and its own record both reach a Run through one target, which knows what is already written. */
  private readonly runTranscriptTargets = new Map<string, NativeAgentSessionRunTranscriptTarget>();
  /** Each Run's own transcript secret store: its launches register there, its writers mask with it. */
  private readonly runTranscriptSecrets = new Map<string, Map<string, number>>();
  private readonly runStateChangeWaiters = new Set<(runId: string) => void>();
  private readonly inputRefusalWaiters = new Set<(runId: string, localId: string, code: string) => void>();
  private readonly voiceAgentManager: VoiceAgentManager;
  private executionRunProfileCatalog: ExecutionRunProfileContributionCatalog;
  private readonly resolveExecutionRunProfileCatalogOption:
    | NonNullable<ExecutionRunHostBridgeOptions['resolveExecutionRunProfileCatalog']>
    | null;
  private readonly onPublicStateUpdated: ((run: ExecutionRunPublicState) => void) | null;
  private readonly publishedBackendReadiness = new WeakMap<ExecutionRunBackendController, boolean | undefined>();
  private readonly onVoiceAgentWelcomed: ((run: ExecutionRunPublicState, welcomedEpoch: number) => void | Promise<void>) | null;
  private permissionResponseTargetStore: ExecutionRunPermissionRequestStore | null = null;
  private unregisterPermissionStoreHandlers: (() => void) | null = null;
  private disposePromise: Promise<void> | null = null;

  /**
   * Stable occurrence identities projected from this bridge's canonical
   * controller map. Consumers rebuilt per request hold `.reader` so currentness
   * always resolves through that map and the controller runtime lifetime.
   */
  private readonly runOccurrenceWitnesses = createExecutionRunOccurrenceWitnessRegistry(this.controllers);

  /** The exact Run occurrence/turn witness reader for this bridge's Session. */
  readExecutionRunOccurrenceWitnessReader(): ExecutionRunOccurrenceWitnessReaderV1 {
    return this.runOccurrenceWitnesses.reader;
  }

  /** Host-private materialization proof from this bridge's canonical resume owner. */
  captureResumeMaterialization(runId: string, occurrenceId: string): ExecutionRunResumeMaterializationAuthority | null {
    return captureExecutionRunResumeMaterialization({ runId, occurrenceId, controllers: this.controllers });
  }

  /** Lend the requester already admitted to this detached Run occurrence. */
  async captureRequester(runId: string): Promise<Readonly<{
    bootstrap: NonNullable<ExecutionRunBackendController['requesterSessionBootstrap']>;
    workflowRunId?: string;
    /** The accounts an encrypted person's own device lent this Run. */
    runSignIns?: NonNullable<ReturnType<typeof readRequesterAccountActionContext>>['runSignIns'];
    isCurrent(): boolean;
  }> | null> {
    const controller = this.controllers.get(runId);
    const run = this.runs.get(runId);
    if (controller?.kind !== 'backend' || run?.sessionId !== null
      || run.originWorkflowRunId !== controller.workflowRunId) return null;
    const signal = controller.backend.getRuntimeLifetimeSignal();
    const isCurrent = () => this.controllers.get(runId) === controller && !controller.cancelled && !signal.aborted;
    if (!isCurrent()) return null;
    if (controller.workflowRunId) {
      const bootstrap = controller.requesterSessionBootstrap;
      return bootstrap ? Object.freeze({ bootstrap, workflowRunId: controller.workflowRunId, isCurrent }) : null;
    }
    const preparation = controller.requesterAccountBootstrap ??= this.prepareDetachedRequesterBootstrap(run, signal, isCurrent);
    let bootstrap: Awaited<typeof preparation> | undefined;
    try {
      bootstrap = await preparation;
    } finally {
      if (!bootstrap && controller.requesterAccountBootstrap === preparation) delete controller.requesterAccountBootstrap;
    }
    const runSignIns = readRequesterAccountActionContext(run.executionAuthorization)?.runSignIns;
    return bootstrap && isCurrent() ? Object.freeze({ bootstrap, ...(runSignIns ? { runSignIns } : {}), isCurrent }) : null;
  }

  private async prepareDetachedRequesterBootstrap(run: ExecutionRunState, signal: AbortSignal, isCurrent: () => boolean) {
    const attribution = run.requesterWorkAttributionV1;
    const requester = readRequesterAccountActionContext(run.executionAuthorization);
    const binding = requester?.authorization.binding;
    if (!attribution || !requester || !binding || binding.accountId === binding.custodianAccountId
      || binding.accountId !== attribution.accountId || binding.machineId !== attribution.machineId
      || binding.installationId !== attribution.installationId
      || requester.authorization.requesterAccountProjection?.serverId !== attribution.serverId) return null;

    const { prepareRequesterSessionBootstrap } = await import('@/daemon/sessionEncryption/requesterSessionCredentials');
    if (!isCurrent()) return null;
    let custodyCurrent: Promise<boolean> | undefined;
    const verifyMachineAdmissionCurrent = async () => isCurrent() && await (custodyCurrent ??= requester.isCurrent());
    const prepared = await prepareRequesterSessionBootstrap({
      admittedAccount: requester,
      credentials: requester.credentials,
      attribution,
      machineAdmission: { actorAccountId: binding.accountId, custodianAccountId: binding.custodianAccountId },
      homeServerIdentityId: binding.serverIdentityId,
      boundary: { serverId: attribution.serverId, serverHttpBaseUrl: requester.serverHttpBaseUrl, happyHomeDir: configuration.happyHomeDir },
      ownRequestEvidence: { kind: 'admitted' },
      verifyMachineAdmissionCurrent,
      signal,
    });
    if (!prepared) return null;
    const release = () => prepared.cleanupOnFailure().catch(() => {
      logger.warnLocalFile('[EXECUTION RUN] Requester credential preparation cleanup failed', { runId: run.runId });
    });
    if (!isCurrent()) {
      await release();
      return null;
    }
    signal.addEventListener('abort', () => { void release(); }, { once: true });
    return prepared.admitted;
  }

  /** Resolve broker/Follow authority from the exact live controller owner. */
  resolveLiveBrokerAuthority(
    request: SessionExecutionRunBrokerAuthorityRequestV1,
    detachedRequesterAccountId?: string,
  ): SessionExecutionRunBrokerAuthorityResponseV1 {
    const deny = (reason: Extract<SessionExecutionRunBrokerAuthorityResponseV1, { status: 'not_current' }>['reason']) => ({
      status: 'not_current' as const,
      reason,
    });
    const run = this.runs.get(request.executionRunId);
    if (!run) return deny('not_found');
    if (detachedRequesterAccountId !== undefined
      && (run.sessionId !== null || !isExecutionRunInRequesterAccountScope(run, detachedRequesterAccountId, this.runtimeAccountId))) {
      return deny('identity_mismatch');
    }
    if (request.expectedIntent !== undefined && run.intent !== request.expectedIntent) return deny('identity_mismatch');
    if (run.status !== 'running') return deny('terminal');
    const controller = this.controllers.get(run.runId);
    if (!controller || controller.cancelled) return deny('runtime_unavailable');
    if (request.expectedProviderConnectionModel) {
      const expected = request.expectedProviderConnectionModel;
      const accepted = run.launch?.modelSelection;
      if (!accepted || run.backendId !== expected.agentId
        || accepted.agentTargetKey !== expected.agentTargetKey
        || readSessionModelRefProviderConnectionId(accepted) !== expected.providerConnectionId
        || accepted.modelId !== expected.modelId) return deny('identity_mismatch');
    }
    // The Run's own accepted provider-model selection; null when it selected
    // nothing and inherits its parent Session's. One derivation serves the
    // direct-material expectation below and the broker attestation returned.
    const ownTeamCredentialModel = run.launch?.teamCredentialModel
      ? {
        resourceId: run.launch.teamCredentialModel.resourceId,
        deliveryMode: run.launch.teamCredentialModel.deliveryMode,
      }
      : null;
    if (request.expectedDirectMaterialUse) {
      const expectedDirectMaterialUse = request.expectedDirectMaterialUse;
      if (expectedDirectMaterialUse.slot.kind === 'provider_model') {
        if (
          ownTeamCredentialModel?.resourceId !== expectedDirectMaterialUse.resourceId
          || ownTeamCredentialModel.deliveryMode !== 'direct'
        ) {
          return deny('identity_mismatch');
        }
      } else {
        if (!('disclosedMember' in expectedDirectMaterialUse)) return deny('identity_mismatch');
        // The registration once materialization returned; before that, the
        // exact selection this Run reported for the materialization now asking.
        const registration = run.launch?.connectedServicesRegistration;
        const attested = registration
          ? { bindings: registration.connectedServicesBindings, agent: registration.agentContribution ?? null }
          : run.launch?.connectedServicesSelection && run.launch.connectedServicesSelectionAgent
            ? { bindings: run.launch.connectedServicesSelection, agent: run.launch.connectedServicesSelectionAgent }
            : null;
        const serviceId = buildQualifiedPluginContributionKey(
          expectedDirectMaterialUse.disclosedMember.service,
        );
        const selection = attested?.bindings.bindingsByServiceId[serviceId];
        const purpose = expectedDirectMaterialUse.slot.purpose;
        if (
          !attested?.agent
          || attested.agent.pluginId !== purpose.consumer.pluginId
          || attested.agent.localId !== purpose.consumer.localId
          || selection?.source !== 'team_resource'
          || selection.resourceId !== expectedDirectMaterialUse.resourceId
          || selection.deliveryMode !== 'direct'
          || !selection.disclosedMember
          || !sameQualifiedConnectedAccountRef(
            selection.disclosedMember,
            expectedDirectMaterialUse.disclosedMember,
          )
        ) return deny('identity_mismatch');
      }
    }

    let occurrenceId: string;
    let runtimeState: 'active_turn' | 'idle';
    let activeTurnId: string | null;
    if (controller.kind === 'backend') {
      if (controller.backend.getRuntimeLifetimeSignal().aborted) return deny('runtime_unavailable');
      occurrenceId = controller.controllerOccurrenceId;
      try {
        const witness = controller.backend.readActiveTurnAdmissionWitness?.() ?? null;
        runtimeState = witness ? 'active_turn' : 'idle';
        activeTurnId = witness?.turnId ?? null;
      } catch {
        return deny('runtime_unavailable');
      }
    } else {
      const occurrence = this.runOccurrenceWitnesses.reader.readCurrentRunOccurrence(run.runId);
      if (!occurrence) return deny('runtime_unavailable');
      const witness = occurrence.readActiveTurnAdmissionWitness();
      occurrenceId = occurrence.occurrenceId;
      runtimeState = witness ? 'active_turn' : 'idle';
      activeTurnId = witness?.turnId ?? null;
    }
    if (request.expectedOccurrenceId !== null && occurrenceId !== request.expectedOccurrenceId) {
      return deny('occurrence_mismatch');
    }
    const requesterAccountId = request.includeRequester ? resolveExecutionRunRequesterAccountId(run) : undefined;
    return {
      status: 'current',
      executionRunId: run.runId,
      occurrenceId,
      parentSessionId: run.sessionId,
      ...(run.sessionId === null && controller.kind === 'backend' && controller.workflowRunId
        ? { workflowRunId: controller.workflowRunId } : {}),
      // An attached Run draws Team credentials through its parent Session, never its own Project source.
      ...(run.sessionId === null && run.launch?.projectSourceRef ? { projectSourceRef: run.launch.projectSourceRef } : {}),
      intent: run.intent,
      runtimeState,
      activeTurnId,
      ...(run.actionInvocation ? { actionInvocation: run.actionInvocation } : {}),
      ...(requesterAccountId ? { requesterAccountId } : {}),
      teamCredentialProviderModel: ownTeamCredentialModel,
    };
  }

  /**
   * The host-only Run scope one Session-owned Run's runtime composition consumes.
   *
   * It retains the accepted Action invocation, exposes this bridge's
   * canonical occurrence owner and re-scopes the parent Session's
   * durable transcript writer onto this Run's sidechain. Detached Runs and Runs
   * without parent Session custody receive no scope at all.
   */
  private createSessionOwnedRunScope(runId: string, completingController?: ExecutionRunBackendController): ExecutionRunHostRunScopeBinding | null {
    const host = this.sessionInteractionHost;
    const run = this.runs.get(runId);
    if (!host || !run || typeof run.sessionId !== 'string' || run.sessionId.trim().length === 0) {
      return null;
    }
    const sidechainId = run.sidechainId;
    const parentSession = host.session;
    const requesterAccountId = resolveExecutionRunRequesterAccountId(run);
    return Object.freeze({
      runId,
      workDepth: run.depth,
      ...(run.actionInvocation ? { actionInvocation: run.actionInvocation } : {}),
      ...(requesterAccountId ? { requesterAccountId } : {}),
      sidechainId,
      readCurrentRunOccurrence: (id: string) => (
        this.runOccurrenceWitnesses.reader.readCurrentRunOccurrence(id)
      ),
      publishSupportedSessionReadActions: (actionIds, runtimeLifetimeSignal) => {
        const controller = this.controllers.get(runId);
        if (
          !controller
          || controller.kind !== 'backend'
          || runtimeLifetimeSignal.aborted
          || controller.backend.getRuntimeLifetimeSignal() !== runtimeLifetimeSignal
        ) return;
        controller.supportedSessionReadActions = Object.freeze([...actionIds]);
      },
      retainInheritedProject: projectRef => {
        const current = this.runs.get(runId);
        // A chosen Project is already in the record, and so is one inherited by an earlier opening.
        if (!current || current.launch?.projectRef || current.launch?.projectSourceRef) return;
        this.runs.set(runId, { ...current, launch: { ...current.launch, projectRef } });
      },
      projectRunTranscriptSession: () => {
        const existing = completingController ? undefined : this.runTranscriptTargets.get(runId);
        if (existing) return existing;
        const target: NativeAgentSessionRunTranscriptTarget = {
          sessionId: parentSession.sessionId,
          requiresDurableTurnCompletionMarker: true,
          readHostTurnCompletionPublication: (turnId) => {
            const controller = this.controllers.get(runId);
            if (controller?.kind !== 'backend' || controller.cancelled) return;
            const hostCompletion = controller.hostCompletionPublication;
            return hostCompletion?.turnId === turnId ? hostCompletion.publication : undefined;
          },
          updateMetadata: (updater) => parentSession.updateMetadata(updater),
          enqueueUserTextMessageCommitted: async (text, opts) => {
            const controller = this.controllers.get(runId);
            const enqueue = parentSession.enqueueUserTextMessageCommitted?.bind(parentSession);
            if (!controller || !enqueue) throw createExecutionRunTranscriptCustodyError();
            const write = () => enqueue(text, { ...opts, sidechainId });
            if (controller.kind === 'backend') {
              return await runWithExecutionRunTranscriptCustody({ controller, write, isCurrent: () => isExecutionRunControllerCurrent({
                runId, controller, controllers: this.controllers,
              }) });
            }
            return await write();
          },
          enqueueAgentMessageCommitted: async (provider, body, opts) => {
            // Custody is re-read per write: a superseded or settled controller
            // must refuse rather than reach the parent's main transcript.
            const controller = this.controllers.get(runId);
            if (!controller) throw createExecutionRunTranscriptCustodyError();
            if (controller.kind !== 'backend') {
              // Voice and other non-backend controllers own no pending-input
              // acceptance gate, but the sidechain is still theirs.
              return await parentSession.enqueueAgentMessageCommitted(
                provider,
                { ...body, sidechainId },
                opts,
              );
            }
            const currentRun = this.runs.get(runId);
            if (!currentRun) throw createExecutionRunTranscriptCustodyError();
            if (body.type === 'task_complete' || body.type === 'turn_failed' || body.type === 'turn_cancelled') {
              // Host structured completion must reach durable custody before the
              // native terminal fact selects the exact visible reply result.
              if (completingController !== controller) await controller.pendingHostBarrier;
            }
            const profile = resolveExecutionRunIntentProfileFromCatalog(this.readRunProfileCatalog(runId),
              currentRun.intent, currentRun.profileId, currentRun.profileSourceCustody);
            body = projectExecutionRunTranscriptBody(profile, body);
            const runtimeTurnId = typeof opts.meta?.runtimeTurnId === 'string'
              ? opts.meta.runtimeTurnId.trim()
              : '';
            const inputTurn = runtimeTurnId.length > 0
              ? [controller.currentInputTurn, controller.lastInputTurn]
                  .find((candidate) => candidate?.turnId === runtimeTurnId)
              : undefined;
            const toolNormalizationSource = controller.backend.toolNormalizationSource;
            const sourceOptions = toolNormalizationSource ? { ...opts, toolNormalizationSource } : opts;
            const runScopedOpts = inputTurn
              ? {
                  ...sourceOptions,
                  meta: {
                    ...opts.meta,
                    happierExecutionRunInputTurnV1: {
                      turnId: inputTurn.turnId,
                      inputIds: [...inputTurn.inputIds],
                      state: inputTurn.state,
                    },
                  },
                }
              : sourceOptions;
            const projected = createExecutionRunTranscriptProjection({
              controller,
              sidechainId,
              isCurrent: () => isExecutionRunControllerCurrent({
                runId,
                controller,
                controllers: this.controllers,
              }),
              session: parentSession,
            }).enqueueAgentMessageCommitted;
            if (!projected) throw createExecutionRunTranscriptCustodyError();
            const terminal = body.type === 'task_complete' || body.type === 'turn_failed' || body.type === 'turn_cancelled';
            const requiresDeliveredResult = terminal || isExecutionRunCommittedAssistantResult(body, runScopedOpts);
            const publicationOptions = requiresDeliveredResult ? { ...runScopedOpts, admission: {
              ...readExecutionRunAnswerAdmission(controller),
              ...runScopedOpts.admission,
              requireDelivery: true,
            } } : runScopedOpts;
            const replyObservation = { controller, runId, session: parentSession, sidechainId, body, options: runScopedOpts,
              isCurrent: () => isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers }),
              isReplaced: () => this.isRunControllerReplaced(runId, controller) };
            // The accepted input and its committed answer are the Home's fulfillment
            // witnesses. The terminal row carries a refusal if Home cannot settle it.
            const replyOwnedByBoundedCompletion = currentRun.runClass === 'bounded'
              && controller.pendingInputAcceptance !== undefined && completingController !== controller;
            const refusals = body.type === 'task_complete' && !replyOwnedByBoundedCompletion
              ? await observeExecutionRunCommittedReply(replyObservation) : undefined;
            const result = await projected(provider, body, refusals ? {
              ...publicationOptions, meta: { ...publicationOptions.meta, [EXECUTION_RUN_REPLY_REFUSALS_META_KEY]: refusals },
            } : publicationOptions);
            if (body.type !== 'task_complete' && isCommittedTranscriptAdmissionSatisfied(publicationOptions.admission, result)) {
              await observeExecutionRunCommittedReply({ ...replyObservation, awaitsHome: requiresDeliveredResult && !result.delivered });
            }
            return result;
          },
        };
        if (!completingController) this.runTranscriptTargets.set(runId, target);
        return Object.freeze(target);
      },
    });
  }

  private registerRunOccurrence(params: Parameters<RegisterExecutionRunOccurrence>[0]): () => void {
    const { runId, sidechainId, controller } = params;
    // Voice has one controller occurrence across its chat/isolated-commit
    // runtimes. Its existing terminal fact owns this registration's lifetime;
    // the manager must also prove an actual current runtime on every read.
    let runtimeLifetimeSignal: AbortSignal;
    if (controller.kind === 'backend') {
      runtimeLifetimeSignal = controller.backend.getRuntimeLifetimeSignal();
      const transcript = this.createSessionOwnedRunScope(runId)?.projectRunTranscriptSession();
      if (transcript && controller.streamWriter) {
        controller.streamWriter = joinStreamedAnswersToTranscript({
          writer: controller.streamWriter, session: transcript, sidechainId, streamedSoFar: async () => await controller.pendingHostBarrier,
        });
      } else if (transcript && this.runs.get(runId)?.runClass === 'bounded') {
        writeTranscriptAnswerByHost(transcript);
      }
    } else {
      const lifetime = new AbortController();
      runtimeLifetimeSignal = lifetime.signal;
      void controller.terminalPromise.then(() => lifetime.abort());
    }
    const occurrence = this.runOccurrenceWitnesses.register({ runId, sidechainId, controller,
      runtimeLifetimeSignal,
      isRuntimeLive: () => !controller.cancelled && (controller.kind === 'backend'
        || this.voiceAgentManager.readCurrentRuntimeOccurrence(controller.voiceAgentId) !== null),
      readActiveTurnAdmissionWitness: () => controller.kind === 'backend'
        ? controller.backend.readActiveTurnAdmissionWitness?.() ?? null
        : this.voiceAgentManager.readCurrentRuntimeOccurrence(controller.voiceAgentId)?.activeTurnAdmissionWitness ?? null,
      readAppliedChildSelection: () => readExecutionRunAppliedChildSelection(this.runs.get(runId)),
      readStartLimits: () => this.readStartLimits(runId),
    });
    const unsubscribeRuntimeEvents = controller.kind === 'backend'
      ? controller.backend.subscribeRuntimeEvents?.(event => {
        if (event.kind === 'runtime-ended') {
          void this.handleBackendRuntimeEnded(runId, controller, event).catch(() => {
            logger.warnLocalFile('[EXECUTION RUN] Native termination settlement failed', { runId, code: 'execution_run_settlement_failed' });
          });
        } else if (event.kind === 'recovery-waiting' || event.kind === 'recovery-wait-ended') {
          if (!isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers })) return;
          if (event.kind === 'recovery-waiting') {
            const { status, resetAtMs, nextCheckAtMs } = event.recovery;
            controller.recoveryWait = { turnId: event.turnId, display: { status, resetAtMs, nextCheckAtMs, reason: event.reason } };
          } else {
            if (controller.recoveryWait?.turnId !== event.turnId) return;
            delete controller.recoveryWait;
          }
          this.emitPublicStateUpdated(runId);
        } else if (event.kind === 'config-options') {
          const run = this.runs.get(runId);
          const effortOptionId = findReasoningEffortOption(event.configOptions)?.id;
          if (!run || !effortOptionId || run.effortOptionId === effortOptionId) return;
          this.runs.set(runId, { ...run, effortOptionId });
          this.emitPublicStateUpdated(runId);
        }
      }) : undefined;
    const run = this.runs.get(runId);
    const detachedTurns = controller.kind === 'backend' && run?.sessionId === null && run.runClass === 'long_lived'
      ? observeRetainedExecutionRunTurns({
        runId, controller, autonomousOnly: true,
        onInputTurnUpdated: () => this.emitPublicStateUpdated(runId),
        onTurnComplete: async turn => {
          await controller.streamWriter?.flushAll({ reason: 'turn-end' });
          await publishExecutionRunTurn({
            ...turn, runId, controller, runs: this.runs, controllers: this.controllers,
            profileCatalog: controller.profileCatalog ?? this.executionRunProfileCatalog,
            parentProvider: this.parentProvider, sendAcp: this.sendAcp,
            onPublicStateUpdated: id => this.emitPublicStateUpdated(id),
          });
        },
        onTurnFailed: async ({ failure, ...turn }) => {
          await controller.streamWriter?.flushAll({ reason: 'turn-end' });
          const published = await publishExecutionRunTurn({
            ...turn, runId, controller, runs: this.runs, controllers: this.controllers, diagnostic: failure.diagnostic,
            profileCatalog: controller.profileCatalog ?? this.executionRunProfileCatalog,
            parentProvider: this.parentProvider, sendAcp: this.sendAcp,
          });
          const current = this.runs.get(runId);
          if (current?.status !== 'running' || !isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers })) return;
          const error = projectExecutionRunError(createExecutionRunDiagnosticError(
            failure.diagnostic, failure.emittedAtMs, current.backendId,
          ), { runId });
          const report = turn.rawText.trim();
          if (!published && report && !(controller.streamWriter && controller.sidechainStreamBuffer.trim())) {
            await this.sendAcp(this.parentProvider, { type: 'message', message: report, sidechainId: current.sidechainId },
              { meta: { runtimeTurnId: turn.turnId } });
          }
          this.runs.set(runId, { ...current, error,
            ...(!published ? { summary: error.message, ...(report ? { latestToolResult: report } : {}) } : {}) });
          this.emitPublicStateUpdated(runId);
        },
      }) : undefined;
    return () => { detachedTurns?.dispose(); unsubscribeRuntimeEvents?.(); occurrence.dispose(); };
  }

  private async handleBackendRuntimeEnded(
    runId: string,
    controller: ExecutionRunBackendController,
    event: Extract<ExecutionRunHostRuntimeEvent, { kind: 'runtime-ended' }>,
  ): Promise<void> {
    // A provider exit arrives from the process, outside the Run operation; its diagnostic can carry provider text.
    await runInExecutionRunTranscriptSecretScope(this.readRunTranscriptSecrets(runId),
      () => this.handleBackendRuntimeEndedInRunSecretScope(runId, controller, event));
  }

  private async handleBackendRuntimeEndedInRunSecretScope(
    runId: string,
    controller: ExecutionRunBackendController,
    event: Extract<ExecutionRunHostRuntimeEvent, { kind: 'runtime-ended' }>,
  ): Promise<void> {
    const isCurrent = () => isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers });
    if (!isCurrent() || this.runs.get(runId)?.status !== 'running') return;
    let error = projectExecutionRunError(createExecutionRunDiagnosticError(
      event.diagnostic ?? { code: 'agent_execution_run_ended', severity: 'error' }, event.emittedAtMs,
      this.runs.get(runId)?.backendId,
    ));
    // A native completed turn can still be publishing. Preserve that result
    // before closing the conversation; never replay its input to recover death.
    try { await controller.pendingHostBarrier; }
    catch (publicationError) { error = projectExecutionRunError(publicationError, { runId }); }
    const run = this.runs.get(runId);
    if (!run || run.status !== 'running' || !isCurrent()) return;
    controller.cancelled = true;
    if (controller.currentInputTurn) {
      controller.lastInputTurn = { ...controller.currentInputTurn, state: 'failed', error };
      controller.currentInputTurn = undefined;
    }
    controller.turnInFlight = false;
    await this.endFailedRun(run, error, controller);
  }

  /** One projection supplies both prepared sizing and actual retained delivery. */
  private readRetainedRunSessionPromptContext(runId: string): SessionRunPromptContextV1 | undefined {
    const host = this.sessionInteractionHost;
    const controller = this.controllers.get(runId);
    if (!host || controller?.kind !== 'backend') return undefined;
    return buildExecutionRunSessionPromptContext({ sessionId: host.session.sessionId,
      launchOrigin: this.runs.get(runId)?.launch?.launchOrigin,
      supportedReadActions: controller.supportedSessionReadActions ?? [] });
  }

  private async commitRunCompletionMessage(params: Readonly<{
    runId: string;
    controller: ExecutionRunBackendController;
    provider: ACPProvider;
    body: ACPMessageData;
    meta: NonNullable<Parameters<ExecutionRunTranscriptPublisher>[2]>['meta'];
    finishedAtMs: number;
  }>): Promise<void> {
    const { runId, controller, provider, body, meta, finishedAtMs } = params;
    const session = this.sessionInteractionHost?.session;
    const transcript = this.createSessionOwnedRunScope(runId)?.projectRunTranscriptSession();
    if (!session || !transcript?.enqueueAgentMessageCommitted || !body.sidechainId) {
      throw createExecutionRunTranscriptCustodyError();
    }
    const options = { localId: randomUUID(), ...(meta ? { meta } : {}), createdAt: finishedAtMs,
      provenance: { kind: 'non_dependent' as const, source: 'external' as const },
      admission: readExecutionRunAnswerAdmission(controller) };
    const committed = await transcript.enqueueAgentMessageCommitted(provider, body, options);
    if (!isCommittedTranscriptAdmissionSatisfied(options.admission, committed)) throw createExecutionRunTranscriptCustodyError();
    await observeExecutionRunCommittedReply({ controller, runId, session, sidechainId: body.sidechainId,
      body, options, awaitsHome: !committed.delivered, source: 'host_structured_completion',
      isCurrent: () => isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers }),
      isReplaced: () => this.isRunControllerReplaced(runId, controller) });
  }

  /** An ended Run's controller leaves the map; another one there has taken the Run over. */
  private isRunControllerReplaced(runId: string, controller: ExecutionRunController | undefined): boolean {
    const current = this.controllers.get(runId);
    return current !== undefined && current !== controller;
  }

  private async commitRunCompletionMarker(runId: string, controller: ExecutionRunBackendController, turnId: string, finishedAtMs: number): Promise<void> {
    const transcript = this.createSessionOwnedRunScope(runId, controller)?.projectRunTranscriptSession();
    const terminal = await transcript?.enqueueAgentMessageCommitted(this.parentProvider, { type: 'task_complete', id: turnId }, {
      localId: `${turnId}:task_complete`, createdAt: finishedAtMs,
      meta: { source: 'runtime', runtimeEventKind: 'turn-complete', runtimeTurnId: turnId },
      provenance: { kind: 'non_dependent', source: 'external' },
    });
    if (!terminal || !isCommittedTranscriptAdmissionSatisfied(readExecutionRunAnswerAdmission(controller), terminal)) {
      throw createExecutionRunTranscriptCustodyError();
    }
  }

  private createRunFailureProjector(runId: string, session: Parameters<typeof createRuntimeFailureTranscriptProjector>[0]['session']) {
    const agentId = this.runs.get(runId)?.backendId;
    return createRuntimeFailureTranscriptProjector({ session, provider: this.parentProvider,
      providerName: agentId ? resolveAgentDisplayTitle(agentId) ?? '' : '' });
  }

  /** A message the Agent refused while it works says why in the Run's conversation. Without a working turn the Run itself ends with the reason. */
  private async commitRunInputRefusal(runId: string, controller: ExecutionRunBackendController,
    outcome: Parameters<NonNullable<Parameters<typeof createExecutionRunPendingInputConsumer>[0]['onInputRefused']>>[0]): Promise<void> {
    if (outcome.reason !== 'provider_rejected_before_acceptance' || !controller.currentInputTurn) return;
    const session = this.createSessionOwnedRunScope(runId, controller)?.projectRunTranscriptSession();
    if (!session) return;
    await this.createRunFailureProjector(runId, session)({ kind: 'input-rejected', sessionId: session.sessionId,
      emittedAtMs: this.getNowMs(), inputIds: [outcome.localId], diagnostic: outcome.diagnostic, retryable: false });
  }

  /** A failed turn says why in the Run's own conversation, unless its profile already did, and settles whoever waits. */
  private async commitRunFailure(runId: string, controller: ExecutionRunBackendController,
    failure: Extract<ExecutionRunHostRuntimeEvent, { kind: 'turn-failed' }>, rawText: string, reasonPublished: boolean): Promise<void> {
    const session = this.createSessionOwnedRunScope(runId, controller)?.projectRunTranscriptSession();
    if (!session) throw createExecutionRunTranscriptCustodyError();
    if (reasonPublished) {
      await commitRuntimeTurnFailureMarker({ session, provider: this.parentProvider, event: failure });
      return;
    }
    const issue = controller.lastInputTurn?.turnId === failure.turnId
      ? controller.lastInputTurn.error?.runtimeIssueV1 : undefined;
    const project = this.createRunFailureProjector(runId, session);
    if (!('sequence' in failure)) throw createExecutionRunTranscriptCustodyError();
    const event = { ...failure, sessionId: session.sessionId };
    // Some Agents end their answer with the reason itself, such as a usage limit. The writer doesn't repeat it.
    const reason = failure.diagnostic.message?.trim();
    if (reason && rawText.trim().endsWith(reason)) {
      await project({ kind: 'transcript-message-committed', sessionId: event.sessionId, sequence: event.sequence,
        emittedAtMs: event.emittedAtMs, turnId: event.turnId, messageId: event.turnId, role: 'assistant', text: reason });
    }
    await project(event, issue ? { issue } : undefined);
  }

  /**
   * Compose one exact-target pending consumer for a retained Session-owned Run.
   * The parent Session client owns custody, claim ordering and settlement.
   */
  private attachRetainedRunSessionInput(params: Readonly<{
    /** The one-shot Run began in this process, so every message it took is known here. */
    startedHere?: boolean;
    runId: string;
    sidechainId: string;
    controller: ExecutionRunBackendController;
    firstInput?: Parameters<AttachRetainedRunSessionInput>[0]['firstInput'];
    /** The message this Run was already opened again for. Refused once more, it ends the Run. */
    reopenedForInput?: string;
  }>): RetainedRunSessionInputAttachment | null {
    const { controller, firstInput, runId, sidechainId } = params;
    const bounded = controller.boundedInput;
    // Explicit bounded recovery already owns this exact target's Pending binding.
    // The ordinary consumer follows once that input is accepted.
    if (this.boundedRecoveryInputs.has(runId)) return null;
    const host = this.sessionInteractionHost;
    const bindPendingInput = host?.session.bindExecutionRunPendingInput;
    if (!host || typeof bindPendingInput !== 'function') return null;
    const profileCatalog = controller.profileCatalog ?? this.executionRunProfileCatalog;
    // A one-shot Run stops taking messages as soon as its loop has decided to end.
    const isCurrent = (): boolean => (!bounded || controller.boundedInput === bounded) && isExecutionRunControllerCurrent({
      runId,
      controller,
      controllers: this.controllers,
    });
    const publishTurn = async (turn: Readonly<{ turnId: string; inputIds?: readonly string[]; rawText: string; finishedAtMs: number;
      resultContract?: ExecutionRunBackendController['turnResultContract'];
      failure?: Extract<ExecutionRunHostRuntimeEvent, { kind: 'turn-failed' }> }>): Promise<void> => {
      const { failure, ...finishedTurn } = turn;
      const published = await publishExecutionRunTurn({
        ...finishedTurn, ...(failure ? { diagnostic: failure.diagnostic } : {}), runId, controller, runs: this.runs, controllers: this.controllers,
        profileCatalog, parentProvider: this.parentProvider,
        sendAcp: async (provider, body, options) => {
          // This callback receives canonical profile completions, not arbitrary
          // native metadata. Baseline/admission notices are not turn results.
          if (body.type !== 'message' || options?.meta?.runtimeTurnId !== turn.turnId) {
            await this.sendAcp(provider, body, options);
            return;
          }
          await this.commitRunCompletionMessage({ runId, controller, provider, body, meta: options.meta,
            finishedAtMs: turn.finishedAtMs });
        },
        reviewComments: this.reviewComments,
        onPublicStateUpdated: (id) => this.emitPublicStateUpdated(id),
        admitNextInput: async ({ instructions, localId }) => {
          if (!isCurrent() || controller.cancelled) return { status: 'rejected', code: 'execution_run_not_allowed' };
          const admit = host.session.enqueueSessionUserMessageWithDisposition;
          if (!admit) return { status: 'rejected', code: 'execution_run_not_allowed', message: 'Canonical retained continuation admission is unavailable' };
          const result = await admit.call(host.session, { text: instructions, localId,
            inputAdmission: this.buildRunInputAdmission(runId),
            recipient: { kind: 'execution_run', runId }, requestedAction: { v: 1, kind: 'enqueue' } });
          return result.status === 'rejected' || result.status === 'outcomeUnknown'
            ? { status: result.status, code: result.code } : { status: 'accepted' };
        },
      });
      if (!turn.inputIds?.length || !isCurrent()) return;
      if (failure) {
        await controller.streamWriter?.flushAll({ reason: 'turn-end', admission: readExecutionRunAnswerAdmission(controller) });
        await this.commitRunFailure(runId, controller, failure, turn.rawText, published);
        return;
      }
      const completedInput = controller.lastInputTurn;
      if (completedInput?.turnId !== turn.turnId || completedInput.state !== 'completed') return;
      const admission = readExecutionRunAnswerAdmission(controller);
      const flushed = await controller.streamWriter?.flushAll({ reason: 'turn-end', admission });
      if (!isCurrent()) return;
      const currentInput = controller.lastInputTurn;
      if (currentInput?.turnId !== turn.turnId) return;
      const answer = flushed?.segments.findLast(segment => segment.kind === 'assistant'
        && segment.sidechainId === sidechainId && segment.sawText
        && segment.meta?.runtimeTurnId === turn.turnId);
      if (answer && !currentInput.committedResultLocalId) {
        if (!isCommittedTranscriptAdmissionSatisfied(admission, { persisted: answer.didDurablyFlush, delivered: answer.didDeliver })) {
          throw createExecutionRunTranscriptCustodyError();
        }
        controller.lastInputTurn = { ...currentInput, committedResultLocalId: answer.localId,
          ...(answer.didDeliver ? {} : { resultAwaitsHome: true }) };
      }
      // Streaming only decides whether an answer also shows while it is written. Without it, the answer is written here.
      const text = turn.rawText.trim();
      const run = this.runs.get(runId);
      if (!published && !controller.streamWriter && !currentInput.committedResultLocalId && text && run
        && resolveExecutionRunIntentProfileFromCatalog(profileCatalog, run.intent, run.profileId, run.profileSourceCustody)
          .transcriptMaterialization === 'full') {
        await this.commitRunCompletionMessage({ runId, controller, provider: this.parentProvider,
          body: { type: 'message', message: text, sidechainId }, meta: { runtimeTurnId: turn.turnId }, finishedAtMs: turn.finishedAtMs });
      }
      await this.commitRunCompletionMarker(runId, controller, turn.turnId, turn.finishedAtMs);
    };
    const referencingRun = this.runs.get(runId);
    const referenceReads = referencingRun && host.bindRunReferenceReads?.({
      requesterAccountId: resolveExecutionRunRequesterAccountId(referencingRun), authorization: referencingRun.executionAuthorization,
    });
    const runInput = createRetainedExecutionRunInputDelivery({
      runId,
      runs: this.runs,
      agentId: this.runs.get(runId)?.backendId,
      controller,
      onInputTurnUpdated: () => {
        this.emitPublicStateUpdated(params.runId);
        // What waited for this turn can go now. A one-shot Run looks itself before it ends.
        if (!bounded && !controller.turnInFlight) consumer.wake();
      },
      ...(bounded ? { prepareNextBoundedTurn: bounded.prepareNextTurn } : {
        onTurnComplete: publishTurn, onTurnFailed: publishTurn,
        // Somebody stopped this turn and the Run goes on. The marker settles whoever waits for its answer.
        onTurnCancelled: async (event) => {
          if (!isCurrent()) return;
          await controller.streamWriter?.flushAll({ reason: 'abort', interruptedReason: 'turn-cancelled' });
          const transcript = this.createSessionOwnedRunScope(runId, controller)?.projectRunTranscriptSession();
          if (!transcript) throw createExecutionRunTranscriptCustodyError();
          await commitRuntimeTurnCancellationMarker({ session: transcript, provider: this.parentProvider, event });
        },
      }),
      beforeNativeInputDispatch: (localId, steer) => {
        const incumbentAcceptance = (steer || controller.turnInFlight)
          ? controller.pendingInputAcceptance ?? (bounded ? Promise.resolve('accepted' as const) : undefined) : undefined;
        const anchor = consumer.awaitAcceptedUserAnchor(localId);
        // Native dispatch may have effects even without a reply, so replace the
        // fence before dispatch. Only positive durable refusal can retain the
        // still-active incumbent turn's accepted anchor; unknown custody cannot.
        controller.pendingInputAcceptance = incumbentAcceptance
          ? anchor.then(result => result === 'not_accepted' ? incumbentAcceptance : result)
          : anchor;
      },
      beforeProviderInput: async (localId) => {
        // Settle prior output before a new turn can reset its buffer or capture an obsolete saved revision.
        await controller.pendingHostBarrier;
        const start = this.runs.get(runId);
        if (!start || !isCurrent()) throw createExecutionRunTranscriptCustodyError();
        const profile = resolveExecutionRunIntentProfileFromCatalog(profileCatalog,
          start.intent, start.profileId, start.profileSourceCustody);
        await profile.onBeforeRetainedInput?.({ start, localId });
      },
      readInitialProfileContext: () => {
        const start = this.runs.get(runId);
        if (!start) return '';
        const profile = resolveExecutionRunIntentProfileFromCatalog(profileCatalog,
          start.intent, start.profileId, start.profileSourceCustody);
        return profile.buildInitialInputContext?.({ start, structuredMeta: start.structuredMeta }) ?? '';
      },
      ...(firstInput ? { firstInput: { ...firstInput, render: (text) => {
        const start = this.runs.get(runId);
        // The Agent intent's task has its own input beside the words. A conversation starts with the words themselves.
        const task = start?.intent === 'agent'
          ? resolveExecutionRunIntentProfileFromCatalog(profileCatalog, start.intent, start.profileId, start.profileSourceCustody)
            .buildPrompt({ ...buildExecutionRunProfileStartParams(start), instructions: text })
          : text;
        return [task, buildExecutionRunResultContractPrompt(firstInput.resultContract)].filter(Boolean).join('\n\n');
      } } } : {}),
      sessionRunContext: this.readRetainedRunSessionPromptContext(runId),
      authorizeProviderEffect: () => this.authorizeRunProviderEffect(runId),
      structuredInputContext: {
        catalogs: {
          ...(referenceReads ?? (host.readReferenceAction ? { readReferenceAction: host.readReferenceAction } : {})),
          ...(typeof host.listSkills === 'function' ? { listSkills: host.listSkills } : {}),
          ...(typeof host.listVendorPlugins === 'function'
            ? { listVendorPlugins: host.listVendorPlugins }
            : {}),
        },
        ...(typeof host.resolveComposerReference === 'function'
          ? {
              composerReferences: {
                resolve: host.resolveComposerReference,
                signal: controller.backend.getRuntimeLifetimeSignal(),
              },
            }
          : {}),
        ...(typeof host.resolveComposerAttachmentForDispatch === 'function'
          ? {
              composerAttachments: {
                scope: { kind: 'session' as const, sessionId: host.session.sessionId },
                resolve: async (input) => await host.resolveComposerAttachmentForDispatch!(
                  projectSessionComposerAttachmentDispatchInput(input, host.session.sessionId),
                ),
                signal: controller.backend.getRuntimeLifetimeSignal(),
              },
            }
          : {}),
      },
    });
    const consumer = createExecutionRunPendingInputConsumer({
      recipient: { kind: 'execution_run', runId },
      sidechainId,
      bindPendingInput: (binding) => bindPendingInput.call(host.session, binding),
      homeRefused: this.homeRefused.signal,
      getMetadataSnapshot: () => host.session.getMetadataSnapshot(),
      readPermissionCeiling: (request, receipt) => this.readRunStarterPermissionCeiling(runId, request, receipt),
      readRuntimeActivity: () => ({
        turnInFlight: controller.turnInFlight,
        supportsSteer: !controller.delegatedTurn
          && controller.backend.interaction?.capabilities.delivery.includes('steer') === true,
      }),
      isCurrent,
      refuseInput: (input) => this.refuseInputOutsideTokenLimits(runId, input),
      onInputRefused: (outcome) => {
        this.endWaitsForRefusedInput(runId, outcome.localId, outcome.diagnostic.code);
        void this.commitRunInputRefusal(runId, controller, outcome).catch(() => {
          logger.warn('[EXECUTION RUN] The reason of a refused message could not be written', { runId });
        });
      },
      reopenForInput: async ({ localId, diagnostic, release }) => !bounded && diagnostic.code === EXECUTION_RUN_ACCOUNTS_CHANGED
        && params.reopenedForInput !== localId && await this.reopenRunWithCurrentAccounts(runId, controller, localId, release),
      onInputRejectedBeforeEffect: async (outcome) => {
        // A one-shot Run's loop settles its own turns.
        if (bounded) return;
        // Refusal during an accepted turn cannot settle that incumbent. Its
        // completion can append a later publication barrier before turning idle.
        if (controller.turnInFlight) return;
        let error = projectExecutionRunError(createExecutionRunDiagnosticError(
          outcome.diagnostic, this.getNowMs(), this.runs.get(runId)?.backendId,
        ), { runId });
        // Prior accepted output must finish publication before terminal profile
        // settlement can mark the remaining saved outputs failed. A rejected
        // publication is settled too; preserve that failure at the same owner.
        try {
          await controller.pendingHostBarrier;
        } catch (publicationError) {
          error = isExecutionRunTranscriptCustodyError(publicationError)
            ? projectExecutionRunError(createExecutionRunTranscriptCustodyError(), { runId })
            : projectExecutionRunError(publicationError, { runId });
        }
        const run = this.runs.get(runId);
        if (!run || !isCurrent() || controller.turnInFlight
          || resolveExecutionRunLifecycle(run, controller, 'input').projection.state !== 'current') return;
        // A refused intervention cannot settle a different, still-active native
        // turn. Idle retained Runs have no native turn-failed event to own this edge.
        await this.endFailedRun(run, error, controller);
      },
      delivery: runInput.delivery,
    });
    return Object.freeze({
      awaitInputAdmission: (localId: string) => consumer.awaitAcceptedUserAnchor(localId),
      ...(bounded ? { drain: async () => await consumer.drain().catch(() => {
        logger.warn('[EXECUTION RUN] Waiting messages could not be read', { runId });
      }) } : {}),
      release: async () => {
        runInput.dispose();
        await consumer.dispose();
        // Nobody reads what still waits for a finished one-shot Run, so its sender is told: now, or once the Home is back.
        if (bounded) this.returnWaitingRunInputs(runId, params.startedHere);
      },
    });
  }

  private returnWaitingRunInputs(runId: string, returnLostClaims?: boolean): void {
    const giveBack = () => this.reconcilePendingExecutionRunTarget(runId, { returnLostClaims });
    void (this.sessionInteractionHost?.session.repeatUntilHomeAnswers?.(`execution-run-return:${runId}`, giveBack) ?? giveBack()).catch(() => {
      logger.warn('[EXECUTION RUN] Waiting messages of a finished Run could not be returned', { runId });
    });
  }

  /** The Run fails with this error, and its Agent ends with it. */
  private async endFailedRun(run: ExecutionRunState, error: ReturnType<typeof projectExecutionRunError>, controller?: ExecutionRunBackendController): Promise<void> {
    const { runId } = run;
    if (controller) controller.cancelled = true;
    const finishedAtMs = this.getNowMs();
    try {
      await this.finishRun(runId, { status: 'failed', summary: error.message, finishedAtMs, error }, {
        output: { status: 'failed', summary: error.message, runId, callId: run.callId, sidechainId: run.sidechainId,
          backendTarget: run.backendTarget, intent: run.intent, startedAtMs: run.startedAtMs, finishedAtMs, error },
        isError: true,
      });
    } finally {
      if (controller) await settleExecutionRunController({ runId, controller, controllers: this.controllers });
      this.emitPublicStateUpdated(runId);
    }
  }

  /**
   * The accounts of a waiting Run changed, for example because its pool went on to the next one. The Run opens the same
   * conversation again with what it would get now, as "Resume conversation" does, and its waiting messages follow.
   */
  private async reopenRunWithCurrentAccounts(
    runId: string, controller: ExecutionRunBackendController, localId: string, releaseInput: () => void,
  ): Promise<boolean> {
    // What an ended turn could not store ends the Run with that reason instead.
    if (!await Promise.resolve(controller.pendingHostBarrier).then(() => true, () => false)) return false;
    const run = this.runs.get(runId);
    if (!run || controller.turnInFlight || !isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers })
      || resolveExecutionRunLifecycle(run, null, 'input').projection.state !== 'recoverable') return false;
    releaseInput();
    controller.cancelled = true;
    await settleExecutionRunController({ runId, controller, controllers: this.controllers });
    const reopened = await this.ensure(runId, { resume: 'if_running', reopenedForInput: localId });
    if (reopened.ok) return true;
    const left = this.runs.get(runId);
    const holder = this.controllers.get(runId);
    if (left?.status === 'running' && (!holder || holder === controller)) {
      await this.endFailedRun(left, projectExecutionRunError(createExecutionRunCodedError(reopened.errorCode, reopened.error), { runId }));
    }
    // The released message is told the Run's own reason, like those that waited behind it.
    this.returnWaitingRunInputs(runId, true);
    return true;
  }

  /** Connects a one-shot Run that takes further messages to its Session's queue for as long as it works. */
  private attachBoundedRunSessionInput(runId: string, controller: ExecutionRunBackendController, startedHere: boolean): void {
    const run = this.runs.get(runId);
    if (!run || run.sessionId === null || !controller.backend.interaction) return;
    const attachment = this.attachRetainedRunSessionInput({ runId, sidechainId: run.sidechainId, controller, startedHere });
    if (!attachment || !controller.boundedInput) return;
    controller.boundedInput.attachment = attachment;
    const releaseOccurrence = controller.releaseSessionInputAttachment;
    controller.releaseSessionInputAttachment = async () => {
      await releaseOccurrence?.();
      await attachment.release();
    };
  }

  private emitPublicStateUpdated(runId: string, options?: ExecutionRunPublicStateUpdateOptions): void {
    const controller = this.controllers.get(runId);
    const transcriptSettled = options && 'transcriptSettled' in options ? options.transcriptSettled : null;
    if (transcriptSettled && controller !== transcriptSettled) return;
    // A Run that a still working turn starts after the refusal.
    if (this.homeRefused.signal.aborted && controller?.kind === 'backend') endExecutionRunHomeDeliveryWait(controller);
    const alreadyRetained = options && 'alreadyRetained' in options;
    const state = transcriptSettled || alreadyRetained ? null : this.captureCheckpoint(runId);
    const waiting = this.waitingCheckpoints.get(runId);
    if (state && waiting) waiting.state = state;
    else if (state) {
      const checkpoint = { state };
      void this.enqueueMarkerWrite(runId, () => {
        if (this.waitingCheckpoints.get(runId) === checkpoint) this.waitingCheckpoints.delete(runId);
        return retainExecutionRunState(checkpoint.state);
      }).catch(() => {
        logger.warn('[EXECUTION RUN] Run checkpoint unavailable', { runId, code: 'execution_run_state_unavailable' });
      });
      this.waitingCheckpoints.set(runId, checkpoint);
    }
    for (const waiter of this.runStateChangeWaiters) waiter(runId);
    const callback = this.onPublicStateUpdated;
    if (!callback) return;
    // Session-state projection is not a detached-run registry. Detached runs
    // remain at this bridge/marker owner and must not acquire Session list
    // membership merely because this bridge also serves Session runs.
    if (this.runs.get(runId)?.sessionId === null) return;
    // A transcript barrier can expose a readiness transition without changing retained content.
    if (transcriptSettled && this.publishedBackendReadiness.has(transcriptSettled)
      && this.publishedBackendReadiness.get(transcriptSettled) === readBackendExecutionRunTurnInFlight(transcriptSettled)) return;
    const run = (() => {
      try {
        return this.getPublic(runId);
      } catch {
        return null;
      }
    })();
    if (!run) return;
    try {
      callback(run);
      if (controller?.kind === 'backend') this.publishedBackendReadiness.set(controller, run.turnInFlight);
    } catch {
      // Best effort
    }
  }

  async waitForRunStateChange(runId: string, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      let finished = false;
      const finish = (error?: unknown) => {
        if (finished) return;
        finished = true;
        this.runStateChangeWaiters.delete(onChange);
        signal?.removeEventListener('abort', onAbort);
        error === undefined ? resolve() : reject(error);
      };
      const onChange = (updatedRunId: string) => {
        if (updatedRunId === runId) finish();
      };
      const onAbort = () => finish(signal?.reason ?? new Error('Execution-run observation aborted'));
      this.runStateChangeWaiters.add(onChange);
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
    });
  }

  /** Checkpoints that are last in their Run's line of writes: a newer one takes their place instead of adding a write. */
  private readonly waitingCheckpoints = new Map<string, { state: ExecutionRunState }>();

  private enqueueMarkerWrite(runId: string, write: () => Promise<void>): Promise<void> {
    this.waitingCheckpoints.delete(runId);
    return enqueueExecutionRunMarkerWrite({ markerWriteChains: this.markerWriteChains, runId, write });
  }

  private async writeActivityMarker(
    runId: string,
    nowMs: number,
    opts?: ExecutionRunActivityMarkerOptions,
  ): Promise<void> {
    const state = opts?.force === true ? this.captureCheckpoint(runId) : null;
    await writeExecutionRunActivityMarker({
      runId,
      nowMs,
      opts,
      runs: this.runs,
      ...(state ? { retainedState: state } : {}),
      controllers: this.controllers,
      enqueueMarkerWrite: this.enqueueMarkerWrite.bind(this),
    });
  }

  private async handleVoiceAgentIdleReaped(voiceAgentId: string): Promise<void> {
    const owned = [...this.controllers.entries()].find(([, controller]) => (
      controller.kind === 'voice_agent' && controller.voiceAgentId === voiceAgentId
    )) ?? null;
    if (!owned) return;

    const [runId, controller] = owned;
    const run = this.runs.get(runId) ?? null;
    if (!run || run.status !== 'running' || controller.cancelled) return;

    controller.cancelled = true;
    const finishedAtMs = this.getNowMs();
    const output = {
      status: 'cancelled',
      summary: 'Cancelled after inactivity',
      runId: run.runId,
      callId: run.callId,
      sidechainId: run.sidechainId,
      backendTarget: run.backendTarget,
      intent: run.intent,
      startedAtMs: run.startedAtMs,
      finishedAtMs,
    };

    try {
      await this.finishRun(
        runId,
        { status: 'cancelled', summary: 'Cancelled after inactivity', finishedAtMs },
        { output },
      );
    } finally {
      await settleExecutionRunController({
        runId,
        controller,
        controllers: this.controllers,
      });
      this.emitPublicStateUpdated(runId);
    }
  }

  private async handleVoiceAgentTerminalFailure(voiceAgentId: string): Promise<void> {
    const owned = [...this.controllers.entries()].find(([, controller]) => (
      controller.kind === 'voice_agent' && controller.voiceAgentId === voiceAgentId
    )) ?? null;
    if (!owned) return;

    const [runId, controller] = owned;
    const run = this.runs.get(runId) ?? null;
    if (!run || run.status !== 'running' || controller.cancelled) return;

    controller.cancelled = true;
    const finishedAtMs = this.getNowMs();
    const summary = 'Voice agent runtime failed';
    const output = {
      status: 'failed',
      summary,
      runId: run.runId,
      callId: run.callId,
      sidechainId: run.sidechainId,
      backendTarget: run.backendTarget,
      intent: run.intent,
      startedAtMs: run.startedAtMs,
      finishedAtMs,
    };

    try {
      await this.finishRun(
        runId,
        { status: 'failed', summary, finishedAtMs },
        { output, isError: true },
      );
    } finally {
      await settleExecutionRunController({
        runId,
        controller,
        controllers: this.controllers,
      });
      this.emitPublicStateUpdated(runId);
    }
  }

  private readRunProfileCatalog(runId: string): ExecutionRunProfileContributionCatalog {
    return this.controllers.get(runId)?.profileCatalog ?? this.executionRunProfileCatalog;
  }

  private async resolveExecutionRunProfileCatalog(backendTarget?: ExecutionRunManagerStartParams['backendTarget'], runId?: string,
    reuseLiveRuntimeOnly = false, runnerAgentTarget?: ExecutionRunManagerStartParams['runnerAgentTarget'],
    nativeRequester?: ExecutionRunManagerStartParams['nativeRequester'],
    secretReferenceOverlay?: SecretReferenceOverlayV1): Promise<Readonly<{
    profileCatalog: ExecutionRunProfileContributionCatalog;
    engineRegistry?: ResolvedCliEngineRegistry;
    release?: () => Promise<void>;
    providerLaunch?: ExecutionRunProviderLaunchServices;
    readNativeOfferedModel?: ExecutionRunManagerStartParams['readNativeOfferedModel'];
    nativeModelRegistry?: ResolvedContributionRegistry;
  }>> {
    const controller = runId ? this.controllers.get(runId) : undefined;
    const pinned = controller?.profileCatalog;
    // Materialization after retirement must acquire a new executable snapshot;
    // controls of the incumbent occurrence keep its admitted catalog instead.
    if (pinned && (!reuseLiveRuntimeOnly || (controller && !controller.cancelled && runId !== undefined
      && this.runs.get(runId)?.status === 'running'))) return { profileCatalog: pinned,
        readNativeOfferedModel: controller?.readNativeOfferedModel, nativeModelRegistry: controller?.nativeModelRegistry };
    const resolver = this.resolveExecutionRunProfileCatalogOption;
    if (!resolver) {
      return { profileCatalog: this.executionRunProfileCatalog };
    }
    const run = runId ? this.runs.get(runId) : undefined;
    const pickedSecrets = secretReferenceOverlay ?? run?.launch?.secretReferenceOverlay;
    const resolved = await resolver(backendTarget, runnerAgentTarget
      ?? (run ? resolveExecutionRunResumeBackendOptions({ run }).runnerAgentTarget : undefined),
      nativeRequester === undefined ? run?.nativeRequester : nativeRequester,
      pickedSecrets ? listSecretReferenceOverlayV1BindingNames(pickedSecrets) : run?.launch?.startEnvironment?.names);
    if (!isExecutionRunProfileCatalogResolution(resolved)) {
      throw executionRunContributionSnapshotUnavailable();
    }
    this.executionRunProfileCatalog = resolved.profileCatalog;
    return resolved;
  }

  constructor(opts: ExecutionRunHostBridgeOptions) {
    this.projectSetupOperations = createExecutionRunProjectSetupOperationOwner({ runs: this.runs,
      stop: runId => this.stop(runId), waitForChange: (runId, signal) => this.waitForRunStateChange(runId, signal),
      subscribe: listener => { this.runStateChangeWaiters.add(listener); return () => { this.runStateChangeWaiters.delete(listener); }; } });
    this.admitStart = opts.admitStart;
    this.parentProvider = opts.parentProvider;
    this.cwd = opts.cwd;
    this.sendAcp = opts.sendAcp;
    this.streamedTranscriptSession = opts.streamedTranscriptSession ?? null;
    this.transcriptWriter = opts.transcriptWriter ?? null;
    this.getNowMs = opts.getNowMs ?? (() => Date.now());
    this.boundedTimeoutMs =
      typeof opts.boundedTimeoutMs === 'number' && Number.isFinite(opts.boundedTimeoutMs) && opts.boundedTimeoutMs >= 1
        ? Math.floor(opts.boundedTimeoutMs)
        : null;
    this.maxTurns =
      typeof opts.maxTurns === 'number' && Number.isFinite(opts.maxTurns) && opts.maxTurns >= 1
        ? Math.floor(opts.maxTurns)
        : null;
    this.budgetRegistry = opts.budgetRegistry ?? null;
    this.getPermissionRequestStore = typeof opts.getPermissionRequestStore === 'function'
      ? opts.getPermissionRequestStore
      : null;
    this.happyHomeDir = typeof opts.happyHomeDir === 'string' && opts.happyHomeDir.trim().length > 0
      ? opts.happyHomeDir.trim()
      : configuration.happyHomeDir;
    this.sessionInteractionHost = opts.sessionInteractionHost ?? null;
    this.readMachineMetadataSnapshot = opts.readMachineMetadataSnapshot;
    this.prepareRunTeamCredentialProviderBinding = opts.prepareRunTeamCredentialProviderBinding ?? null;
    this.reviewComments = opts.reviewComments;
    this.checkConnectedServicesGenerationCurrent = opts.checkConnectedServicesGenerationCurrent;
    this.machineId = typeof opts.machineId === 'string' && opts.machineId.trim().length > 0
      ? opts.machineId.trim()
      : null;
    this.runtimeAccountId = opts.runtimeAccountId;
    this.resolveProvidersFeatureEnabled = opts.resolveProvidersFeatureEnabled;
    this.resolveAccountSettingsSnapshot = opts.resolveAccountSettingsSnapshot;
    this.resolveAccountSettings = opts.resolveAccountSettings;
    this.resolveRunReportPolicy = opts.resolveRunReportPolicy;
    this.resolveManagedPurposeBindingIntent = opts.resolveManagedPurposeBindingIntent;
    this.resolveManagedPurposeBindingIntentSelection = opts.resolveManagedPurposeBindingIntentSelection;
    this.managedProviderAccountAuthority = opts.managedProviderAccountAuthority;
    this.connectedAccountProviderLaunch = opts.connectedAccountProviderLaunch;
    this.readModelProjection = opts.readModelProjection;
    this.prepareManagedEndpoint = opts.prepareManagedEndpoint;
    this.onPublicStateUpdated = typeof opts.onPublicStateUpdated === 'function' ? opts.onPublicStateUpdated : null;
    this.onVoiceAgentWelcomed = typeof opts.onVoiceAgentWelcomed === 'function' ? opts.onVoiceAgentWelcomed : null;
    this.executionRunProfileCatalog = opts.executionRunProfileCatalog ?? buildExecutionRunProfileCatalog();
    this.resolveExecutionRunProfileCatalogOption = typeof opts.resolveExecutionRunProfileCatalog === 'function'
      ? opts.resolveExecutionRunProfileCatalog
      : null;
    const resolveAccountSettings = opts.resolveAccountSettings ?? (async () => null);
    const resolveVoicePromptPreparation = opts.resolveVoicePromptPreparation
      ?? (async ({
        settings,
        profileId,
        sessionId,
        workingDirectory,
        signal,
      }: Readonly<{
        settings?: unknown;
        profileId?: string | null;
        sessionId?: string | null;
        workingDirectory?: string | null;
        signal?: AbortSignal;
      }>) => await resolveCliVoicePromptPreparation({ settings, profileId, sessionId, directory: workingDirectory ?? undefined, signal }));

    this.voiceAgentManager = new VoiceAgentManager({
      createRuntime: ({ backendTarget, backendId, modelId, permissionIntent, start, connectedServices, functionTools }) => {
        try {
          return this.createExecutionRunRuntime({
            ...(functionTools ? { functionTools } : {}),
            backendId,
            backendTarget,
            modelId,
            permissionMode: permissionIntent,
            ...(start ? { start } : {}),
            ...(connectedServices !== undefined ? { connectedServices } : {}),
          });
        } catch (e) {
          // Backend init failures should surface as "unsupported" so callers can fall back to
          // alternate voice engines. If the backend already classified the error, preserve it.
          if (e instanceof VoiceAgentError) throw e;
          const message = e instanceof Error ? e.message : 'unsupported';
          throw new VoiceAgentError('VOICE_AGENT_UNSUPPORTED', message);
        }
      },
      resolvePromptPreparation: async ({ voiceAgentId, profileId, sessionId, workingDirectory, signal }) => {
        if (sessionId && opts.resolveProtectedVoicePromptPreparation) {
          const run = this.runs.get(voiceAgentId);
          if (run?.status !== 'running' || run.sessionId !== sessionId) {
            throw createExecutionRunCodedError('execution_run_not_allowed', 'The Voice Run is unavailable');
          }
          return await opts.resolveProtectedVoicePromptPreparation({ sessionId,
            requesterAccountId: resolveExecutionRunRequesterAccountId(run), authorization: run.executionAuthorization, signal });
        }
        const settings = await resolveAccountSettings();
        return await resolveVoicePromptPreparation({
          settings,
          profileId,
          sessionId,
          workingDirectory: workingDirectory ?? this.cwd,
          ...(signal ? { signal } : {}),
        });
      },
      responseTimeoutMs: configuration.voiceAgentResponseTimeoutMs,
      onIdleReaped: this.handleVoiceAgentIdleReaped.bind(this),
      onTerminalFailure: this.handleVoiceAgentTerminalFailure.bind(this),
      onActivityChanged: (voiceAgentId, cause) => {
        // The Run's start or resume publishes readiness together with its
        // applied Voice configuration and resume handle.
        if (cause === 'start_completed') return;
        const run = this.runs.get(voiceAgentId);
        const controller = this.controllers.get(voiceAgentId);
        if (
          run?.status !== 'running'
          || controller?.kind !== 'voice_agent'
          || controller.cancelled
          || controller.voiceAgentId !== voiceAgentId
        ) return;
        this.emitPublicStateUpdated(voiceAgentId);
      },
      onResumeHandleChanged: (voiceAgentId, resumeHandle) => {
        const run = this.runs.get(voiceAgentId);
        const controller = this.controllers.get(voiceAgentId);
        if (
          run?.status !== 'running'
          || controller?.kind !== 'voice_agent'
          || controller.cancelled
          || controller.voiceAgentId !== voiceAgentId
        ) return;
        this.runs.set(voiceAgentId, { ...run, resumeHandle });
        this.emitPublicStateUpdated(voiceAgentId);
      },
      ...(this.sessionInteractionHost?.prepareAccountVoiceFollowContext
        ? { prepareFollowContext: this.sessionInteractionHost.prepareAccountVoiceFollowContext }
        : {}),
    });
    this.unsubscribeRetainedRunExpiry = subscribeToRetainedExecutionRunExpiry(expired => {
      const current = this.runs.get(expired.runId);
      if (current && current.status === expired.status && current.finishedAtMs === expired.finishedAtMs
        && current.retentionPolicy === expired.retentionPolicy) {
        this.removeRunProjection(expired.runId);
      }
    });
    this.unsubscribeHomeConnection = this.sessionInteractionHost?.session.subscribeToSessionConnectionState?.(state => {
      if (state.phase !== 'auth_failed') return;
      this.homeRefused.abort();
      for (const controller of this.controllers.values()) {
        if (controller.kind === 'backend') endExecutionRunHomeDeliveryWait(controller);
      }
    });
  }

  private ensurePermissionResponseTargetHandlerRegistered(): void {
    const store = this.getPermissionRequestStore?.() ?? null;
    if (!store || this.permissionResponseTargetStore === store) return;

    this.unregisterPermissionStoreHandlers?.();
    this.permissionResponseTargetStore = null;
    this.unregisterPermissionStoreHandlers = null;

    const unregisterResponse = store.registerResponseTargetHandler('execution_run_host_bridge', (
      dispatch: AgentStateResponseTargetDispatch,
    ) => {
      return this.handleExecutionRunPermissionResponseTargetDispatch(dispatch);
    }, { application: 'beforeCompletion' });
    const unregisterChanges = store.subscribeToRunRequestChanges?.(({ runId, controllerOccurrenceId }) => {
      const controller = this.controllers.get(runId);
      if (controller?.kind === 'backend' && controller.controllerOccurrenceId === controllerOccurrenceId) {
        this.emitPublicStateUpdated(runId);
      }
    });
    this.unregisterPermissionStoreHandlers = () => {
      unregisterChanges?.();
      unregisterResponse();
    };
    this.permissionResponseTargetStore = store;
  }

  private async handleExecutionRunPermissionResponseTargetDispatch(
    dispatch: AgentStateResponseTargetDispatch,
  ): Promise<boolean> {
    const responseTarget = readExecutionRunPermissionResponseTargetFromDispatch(dispatch);
    if (!responseTarget) return false;
    if (!this.isExactExecutionRunPermissionRequestIdentity(dispatch.requestId, responseTarget)) return false;

    const response = readExecutionRunPermissionResponseFromDispatch(dispatch);
    if (response === null) return false;
    const approved = typeof response === 'boolean' ? response
      : response.decision !== 'denied' && response.decision !== 'abort';

    const result = await this.respondToPermissionRequest(responseTarget.runId, {
      requestId: responseTarget.providerRequestId,
      approved,
      ...(typeof response === 'object' ? { response } : {}),
      responseTarget,
    });
    return result.delivery?.delivered === true;
  }

  private isExactExecutionRunPermissionRequestIdentity(
    requestId: string,
    target: ExecutionRunParentSessionPermissionResponseTarget,
  ): boolean {
    if (!target.controllerOccurrenceId) return false;
    return requestId === buildRunScopedExecutionPermissionRequestId({
      runId: target.runId,
      controllerOccurrenceId: target.controllerOccurrenceId,
      providerRequestId: target.providerRequestId,
    });
  }

  private bindDetachedPermissionInput(
    controller: ExecutionRunBackendController,
    localInputId: string,
    store: ExecutionRunPermissionRequestStore,
    turnId?: string,
  ): void {
    bindExecutionRunInputPermissionStore(controller, { localInputId, store, ...(turnId ? { turnId } : {}) },
      dispatch => this.handleExecutionRunPermissionResponseTargetDispatch(dispatch));
  }

  private resolvePermissionRequestStore(): ExecutionRunPermissionRequestStore | null {
    this.ensurePermissionResponseTargetHandlerRegistered();
    return this.permissionResponseTargetStore ?? this.getPermissionRequestStore?.() ?? null;
  }

  private bindInvocationAccountSettingsSnapshot(ingress?: import('@/api/rpc/types').RpcHandlerContext) {
    const resolver = this.resolveAccountSettingsSnapshot;
    return resolver?.forInvocation ? resolver.forInvocation(ingress) : resolver;
  }

  /** The settings of whoever asks: their admitted custody, or this host's Account when nobody else is named. */
  private readRequesterSettingsOperation(
    authorization: ExternalActionExecutionAuthorizationV1 | undefined,
    accountSnapshotResolver: AccountSettingsSnapshotResolver | undefined,
    requesterAccountId = authorization?.binding.accountId,
  ) {
    return readRequesterAccountActionContext(authorization)?.savedSecretOperationContext
      ?? (requesterAccountId === undefined || requesterAccountId === this.runtimeAccountId
        ? accountSnapshotResolver?.readOperationContext?.() ?? undefined : undefined);
  }

  private async prepareBackgroundTaskStart(
    task: Exclude<ReturnType<typeof readExecutionRunBackgroundTaskIdV1>, 'memory_hints' | undefined>,
    request: ExecutionRunIngressStartParams,
    accountSnapshotResolver?: AccountSettingsSnapshotResolver,
    authorization?: ExternalActionExecutionAuthorizationV1,
    callerConstraints?: ExecutionRunStartCaller,
  ): Promise<ExecutionRunManagerStartParams> {
    const requester = readRequesterAccountActionContext(authorization);
    if (!requester && !hasInstalledRuntimeAccountCustody(request.projectLaunchContext?.ingress?.machineAdmission, authorization)) {
      throw createActionExecuteFailureError({ ok: false, errorCode: 'requester_account_context_unavailable',
        error: 'Requester account settings are unavailable.' });
    }
    const operation = requester?.savedSecretOperationContext ?? accountSnapshotResolver?.readOperationContext?.() ?? undefined;
    const snapshot = operation ? operation.readSnapshot() : await accountSnapshotResolver?.({ signal: request.signal });
    if (operation && !snapshot) throw createActionExecuteFailureError({ ok: false, errorCode: 'requester_account_context_unavailable',
      error: 'Requester account settings are unavailable.' });
    const settings = snapshot?.settings ?? accountSettingsParse(request.accountSettings ?? {});
    const requestedTarget = request.runnerAgentTarget ?? request.backendTarget;
    let model: SessionModelRef | undefined;
    if (request.teamCredentialModel) {
      const { kind: _kind, ...ref } = request.teamCredentialModel;
      model = { source: 'team_resource', ...ref };
    } else {
      model = request.modelSelection ?? (requestedTarget ? {
        agentTargetKey: resolveBackendTargetKeyV2(requestedTarget), providerConnectionId: null, modelId: request.modelId ?? 'default',
      } : undefined);
    }
    const choice = readBackgroundRunTaskChoice({ task, settings, invocationChoice: model ? {
      v: 1, modelSelection: model, connectedServices: request.connectedServices,
      sessionConfigOptionOverrides: request.sessionConfigOptionOverrides,
    } : undefined });
    const parentHost = this.sessionInteractionHost;
    const parent = parentHost && parentHost.session.sessionId === request.sessionId
      ? resolveBackendTargetFromSessionMetadata(parentHost.session.getMetadataSnapshot()) : null;
    const titleContext = task === 'session_title' && request.intentInput && typeof request.intentInput === 'object'
      && 'input' in request.intentInput ? SessionTitleTaskInputV1Schema.safeParse(request.intentInput.input).data : undefined;
    const selected = await resolveLlmTaskRunnerOnThisMachine({ task, choice, signal: request.signal,
      sessionAgentTargetKey: parent ? resolveBackendTargetKeyV2(parent) : titleContext?.sessionAgentTargetKey,
      readCandidates: () => readLlmTaskRunnerCandidatesOnThisMachine({ credentials: operation?.credentials ?? request.promptCredentials,
        machineId: this.machineId ?? undefined, savedSecretOperationContext: operation, signal: request.signal }, settings) });
    if (!selected.ok) throw createActionExecuteFailureError({ ok: false, errorCode: selected.errorCode,
      error: selected.reason === 'no_ready_agent' ? 'No Agent is ready to run this task.' : 'No ready Agent offers a model for this task.',
      details: { llmTaskRunner: projectLlmTaskRunnerResolutionWireV1(selected) } });
    const { runner } = selected;
    const target = parseBackendTargetKeyV2(runner.modelSelection.agentTargetKey);
    const backendTarget = resolveExecutionRunRuntimeBackendTarget(target);
    if (!backendTarget) throw createExecutionRunCodedError('target_unavailable', 'The task runner Agent is unavailable.');
    const prepared = {
      ...request, accountSettings: settings, backendTarget,
      runnerAgentTarget: target.kind === 'agent' ? target : undefined,
      modelId: runner.modelSelection.modelId, modelSelection: undefined, teamCredentialModel: undefined,
      ...projectSessionModelRefToExecutionModelSelection(runner.modelSelection),
      connectedServices: runner.connectedServices, connectedServicesDefaultServiceIds: undefined,
      sessionConfigOptionOverrides: runner.sessionConfigOptionOverrides, childSelection: undefined,
      permissionMode: runner.permissionMode ?? 'no_tools',
      roleId: undefined, resolvedRole: undefined, launchProfileId: undefined, profileId: undefined,
      initialContext: undefined, initialInput: undefined, structuredInput: undefined, resultContract: undefined,
    } satisfies ExecutionRunManagerStartParams;
    const denied = callerConstraints && refuseExecutionRunStartOutsideCallerGrantV1(prepared, callerConstraints);
    if (denied) throw createActionExecuteFailureError(denied);
    return prepared;
  }

  private createExecutionRunRuntime(opts: ExecutionRunRuntimeCreateOptions): ExecutionRunHostRuntime {
    let toolNormalizationSource: ExecutionRunHostRuntime['toolNormalizationSource'];
    const run = opts.runId ? this.runs.get(opts.runId) : undefined;
    const cwd = opts.cwd ?? opts.start?.cwd ?? this.cwd;
    const runScope = run?.sessionId;
    const scope = (
      (typeof runScope === 'string' && runScope.trim().length > 0)
      || (runScope === undefined && opts.start?.intent === 'voice_agent')
    ) ? 'session_owned' as const : 'detached' as const;
    // A detached Voice occurrence can replace its chat runtime and open a separate
    // commit runtime. The Run owns all of their processes until each settles.
    const nativeProcessOwner = (() => {
      if (scope !== 'detached' || run?.intent !== 'voice_agent') return undefined;
      const controller = this.controllers.get(run.runId);
      if (controller?.kind !== 'voice_agent' || controller.cancelled
        || controller.controllerOccurrenceId !== opts.controllerOccurrenceId) {
        throw createExecutionRunCodedError('execution_run_not_allowed', 'Voice Agent Run occurrence is no longer current');
      }
      return controller.nativeProcessOwner ??= createNativeProcessCustodyForHost();
    })();
    const happierSessionId = scope === 'session_owned'
      ? (typeof runScope === 'string' && runScope.trim().length > 0
        ? runScope
        : this.sessionInteractionHost?.session.sessionId)
      : undefined;
    const readPermissionStore = () => {
      if (runScope !== null) return this.resolvePermissionRequestStore();
      const controller = opts.runId ? this.controllers.get(opts.runId) : null;
      return controller?.kind === 'backend' && !controller.cancelled
        && controller.controllerOccurrenceId === opts.controllerOccurrenceId
        ? controller.currentInputPermissionRequestStore?.store ?? null
        : null;
    };
    const readWorkflowController = () => {
      const controller = opts.runId ? this.controllers.get(opts.runId) : undefined;
      return scope === 'detached' && controller?.kind === 'backend'
        && controller.controllerOccurrenceId === opts.controllerOccurrenceId
        && (controller.workflowRunId || controller.workflowObservation?.workflowRunId)
        ? controller : undefined;
    };
    // An attached Run with captured requester custody must use the requesting Account.
    const attachedRequester = scope === 'session_owned' ? run?.executionAuthorization : undefined;
    const requesterCustody = readRequesterAccountActionContext(attachedRequester);
    const usesSessionAccount = hasInstalledRuntimeAccountCustody(undefined, attachedRequester);
    const sessionAccountSnapshotResolver = Object.hasOwn(opts, 'resolveAccountSettingsSnapshot')
      ? opts.resolveAccountSettingsSnapshot
      : this.bindInvocationAccountSettingsSnapshot(opts.projectLaunchContext?.ingress);
    // Both direct Provider launch and the daemon service check this snapshot's
    // Account scope before opening the selected credential.
    const launchAuthority = resolveExecutionRunLaunchAuthority({
      run, launch: opts.projectLaunchContext, installedAccountId: this.runtimeAccountId,
    });
    const requesterIngress = opts.projectLaunchContext?.ingress;
    const carriesRequester = readRunRequesterAuthorization(requesterIngress) || requesterIngress?.requesterSessionBootstrap
      || (scope === 'detached' && run?.executionAuthorization);
    const workflow = requesterIngress?.requesterSessionBootstrap;
    const starter = readRequesterAccountActionContext(run?.executionAuthorization ?? readRunRequesterAuthorization(requesterIngress));
    const broughtAgents = workflow?.credentials.heldWorkflowRun
      ? { accountId: workflow.attribution.accountId, agents: workflow.credentials.heldWorkflowRun.birth.signIns?.ownAgents }
      : starter && { accountId: starter.authorization.binding.accountId, agents: starter.runSignIns?.ownAgents };
    const broughtProvider = workflow && opts.modelSelection && this.machineId
      ? readHeldRunProvider(workflow.credentials, opts.modelSelection, this.machineId) : undefined;
    const accountSnapshotResolver = usesSessionAccount
      ? (launchAuthority !== 'requester' || carriesRequester ? sessionAccountSnapshotResolver : undefined)
      : requesterCustody ? Object.assign(async () => requesterCustody.savedSecretOperationContext.readSnapshot(), {
        readOperationContext: () => requesterCustody.savedSecretOperationContext,
      }) : undefined;
    // The Machine's purpose resolver selects from its installed Account. The
    // admitted requester must own that Account before a detached Run can use it.
    const canUseInstalledAccount = usesSessionAccount && (scope === 'session_owned'
        || (run && this.runtimeAccountId && resolveExecutionRunRequesterAccountId(run) === this.runtimeAccountId));
    const resolveManagedPurposeBindingIntentSelection = canUseInstalledAccount ? this.resolveManagedPurposeBindingIntentSelection : undefined;
    const start = opts.start;
    const workflowUsageBound = start?.workflowUsageBound || Boolean(run?.originWorkflowRunId);
    const finiteAccountUsage = run && start && run.runClass === 'bounded' ? (() => {
      const ingress = opts.projectLaunchContext?.ingress;
      const admitted = run.executionAuthorization;
      const inbound = readRunRequesterAuthorization(ingress);
      const requesterAccountId = admitted?.binding.accountId ?? resolveExecutionRunRequesterAccountId(run)
        ?? inbound?.binding.accountId ?? ingress?.machineAdmission?.actorAccountId;
      const requester = readRequesterAccountActionTransportContext(admitted)
        ?? (inbound?.binding.accountId === requesterAccountId ? readRequesterAccountActionTransportContext(inbound) : null);
      const ownsSession = scope === 'session_owned' && (requesterAccountId === undefined
        ? usesSessionAccount : requesterAccountId === this.runtimeAccountId);
      if (ownsSession) return undefined;
      const bootstrap = ingress?.requesterSessionBootstrap ?? opts.projectLaunchContext?.requester?.bootstrap;
      const transport = requester ?? (bootstrap?.attribution.accountId === requesterAccountId ? bootstrap : undefined)
        ?? (requesterAccountId !== undefined && requesterAccountId === this.runtimeAccountId
          ? sessionAccountSnapshotResolver?.readOperationContext?.() : undefined);
      if (!transport || workflowUsageBound) return {};
      const { token } = transport.credentials;
      const attribution = run.requesterWorkAttributionV1;
      return {
        publish: createUsageObservationPublisher({ token, apiServerUrl: transport.serverHttpBaseUrl, emitUsageEvent: () => null }).publishAccountRuntime,
        ...(attribution ? { accountingAuthority: { token, serverId: attribution.serverId, machineId: attribution.machineId } } : {}),
      };
    })() : undefined;
    const sessionConfigurationMetadata = (() => {
      if (scope !== 'session_owned') return undefined;
      const metadata = this.sessionInteractionHost?.session.getMetadataSnapshot();
      const selectedTarget = opts.runnerAgentTarget ?? opts.backendTarget;
      return metadata && selectedTarget
        && areExecutionRunBackendTargetsEqual(resolveBackendTargetFromSessionMetadata(metadata), selectedTarget)
        ? metadata
        : undefined;
    })();
    const poolRef = opts.modelSelection && isSessionModelRefSourceBound(opts.modelSelection) ? opts.modelSelection : undefined;
    const contributes = opts.engineRegistry?.contributions;
    const runtime = createExecutionRunBridgeRuntime({
      launchAuthority,
      nativeSandbox: opts.nativeSandbox,
      ...(opts.functionTools ? { functionTools: opts.functionTools } : {}),
      onToolNormalizationSource: (source) => { toolNormalizationSource = source; },
      ...(scope === 'detached' && opts.runId ? { workflowActionContext: {
        readRunId: () => {
          const controller = readWorkflowController();
          return controller?.workflowRunId ?? controller?.workflowObservation?.workflowRunId;
        },
        fail: (error: Error) => { readWorkflowController()?.failureSignal?.fail(error); },
      } } : {}),
      ...(opts.runId ? { resolveProjectSetupOperation: () => this.resolveRunProjectSetupOperation(opts.runId!, opts.projectLaunchContext),
        onProjectSetupQuestion: (open: boolean) => {
          const controller = this.controllers.get(opts.runId!);
          if (controller?.kind !== 'backend') return;
          controller.projectSetupQuestionOpen = open;
          this.emitPublicStateUpdated(opts.runId!);
        } } : {}),
      ...(opts.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
      ...(opts.projectContext ? { projectContext: opts.projectContext } : {}),
      ...(opts.projectSetupOperation ? { projectSetupOperation: opts.projectSetupOperation } : {}),
      cwd,
      scope,
      nativeProcessOwner,
      runId: opts.runId,
      ...(opts.runId ? { readApprovalProfileSelection: () => {
        const run = this.runs.get(opts.runId!);
        return { approvalProfileId: run?.approvalProfileId ?? null,
          approvalProfileTeamOrGroupDerived: run?.approvalProfileTeamOrGroupDerived === true };
      } } : {}),
      ...(opts.controllerOccurrenceId ? { controllerOccurrenceId: opts.controllerOccurrenceId } : {}),
      ...(opts.callId ? { callId: opts.callId } : {}),
      ...(opts.sidechainId ? { sidechainId: opts.sidechainId } : {}),
      ...(opts.getPermissionRequestStore || runScope !== undefined ? {
        getPermissionRequestStore: () => {
          const store = readPermissionStore();
          if (!store || !opts.runId || (store === this.permissionResponseTargetStore && store.subscribeToRunRequestChanges)) return store;
          return observeExecutionRunPermissionStore(store, () => this.emitPublicStateUpdated(opts.runId!));
        },
      } : {}),
      backendId: opts.backendId,
      backendTarget: opts.backendTarget,
      runnerAgentTarget: opts.runnerAgentTarget,
      permissionMode: opts.permissionMode,
      workspaceWrites: opts.workspaceWrites,
      ...(opts.reviewVerification ? { reviewVerification: opts.reviewVerification } : {}),
      ...(opts.causalPermissionAuthority
        ? { causalPermissionAuthority: opts.causalPermissionAuthority }
        : {}),
      modelId: opts.modelId,
      modelSelectionSource: opts.modelSelectionSource,
      ...(opts.backgroundTaskDirect ? { backgroundTaskDirect: opts.backgroundTaskDirect } : {}),
      onEffectiveEngine: (engine) => {
        const run = opts.runId ? this.runs.get(opts.runId) : null;
        if (run) {
          const meta = run.structuredMeta;
          this.runs.set(run.runId, { ...run, effectiveEngine: engine,
            ...(meta?.kind === 'side_question.v1' && meta.payload && typeof meta.payload === 'object' ? { structuredMeta: {
              ...meta, payload: { ...meta.payload, ...engine },
            } } : {}),
          });
        }
      },
      ...(opts.modelSelection ? { modelSelection: opts.modelSelection } : {}),
      ...(sessionConfigurationMetadata ? { sessionConfigurationMetadata } : {}),
      ...(opts.teamCredentialModel ? { teamCredentialModel: opts.teamCredentialModel } : {}),
      // Only the pool's owner decides which of its accounts pays for a Run.
      ...(poolRef && contributes && opts.runId && canUseInstalledAccount && (launchAuthority === 'installed_account' || isUnnamedOwnerExecutionRun(run)) ? {
        resolvePoolTeamAccount: async (signal: AbortSignal) => {
          const [{ resolvePoolRunTeamAccount, readOfferingPoolTarget }, { createAccountServerActionDeps }] = await Promise.all([
            import('@/session/services/poolTeamCredentialLaunch'), import('@/api/accountServerActionDeps')]);
          const { readModelProjection, machineId } = this;
          const connectedServices = opts.connectedServices ?? null;
          const decided = await resolvePoolRunTeamAccount({ contributes, ref: poolRef, connectedServices, signal,
            ...(readModelProjection && machineId ? { readOfferingTarget: async () => await readOfferingPoolTarget({
              ref: poolRef, connectedServices, machineId, readModelProjection, signal }) } : {}),
            readProviderSettings: async () => {
              const settings = await accountSnapshotResolver?.({ signal }) ?? null;
              return await prepareProviderSettingsForCli({ readSnapshot: () => settings, signal,
                operationContext: accountSnapshotResolver?.readOperationContext?.() ?? undefined });
            },
            openHome: async () => {
              const credentials = accountSnapshotResolver?.readOperationContext?.()?.credentials ?? await readStoredCredentials();
              if (!credentials) throw new SessionTeamCredentialLaunchUnavailableError();
              return { token: credentials.token,
                homeDomainAction: createAccountServerActionDeps({ token: credentials.token, credentials }).homeDomainAction };
            } });
          if (!decided.teamCredentialModel && !this.runs.get(opts.runId!)?.launch?.teamCredentialModel) return decided;
          // The Home asks this owner to attest the account while the broker opens.
          const current = this.runs.get(opts.runId!);
          if (!current || current.status !== 'running') throw new Error('Execution-run pool account has no live run owner');
          const { teamCredentialModel: _previous, ...launch } = current.launch ?? {};
          this.runs.set(current.runId, { ...current, launch: { ...launch,
            ...(decided.teamCredentialModel ? { teamCredentialModel: decided.teamCredentialModel } : {}) } });
          return decided;
        },
      } : {}),
      ...(opts.sessionConfigOptionOverrides
        ? { sessionConfigOptionOverrides: opts.sessionConfigOptionOverrides }
        : {}),
      ...(opts.secretReferenceOverlay
        ? { secretReferenceOverlay: opts.secretReferenceOverlay }
        : {}),
      ...(opts.secretReferenceEnvironment
        ? { secretReferenceEnvironment: opts.secretReferenceEnvironment }
        : {}),
      ...(broughtAgents ? { broughtAgents } : {}),
      ...(broughtProvider ? { broughtProvider } : {}),
      ...(run?.launchProfileId ? { presetId: run.launchProfileId,
        broughtPreset: opts.broughtPreset ?? (Array.isArray(starter?.runSignIns?.startEnvironments)
          ? starter.runSignIns.startEnvironments.find(({ selection }) => selection.profileId === run.launchProfileId)?.launchProfile
          : undefined),
        presetInherited: run.launchProfileId === (this.sessionInteractionHost?.session.getMetadataSnapshot()?.profileId
          ?? requesterIngress?.localActionContext?.agentStartContext?.baseline.configuration?.profileId) } : {}),
      accountSettings: opts.accountSettings ?? null,
      ...(happierSessionId ? { happierSessionId } : {}),
      ...(opts.connectedServices !== undefined
        ? { connectedServices: opts.connectedServices }
        : {}),
      ...(opts.connectedServicesDefaultServiceIds && opts.connectedServicesDefaultServiceIds.length > 0
        ? { connectedServicesDefaultServiceIds: opts.connectedServicesDefaultServiceIds }
        : {}),
      start: start ? { ...start,
        ...(finiteAccountUsage ? { finiteAccountUsage } : {}),
        ...(workflowUsageBound ? { workflowUsageBound: true as const } : {}),
        ...(run?.intent === 'review' && run.runClass === 'bounded' && run.requesterWorkAttributionV1
          ? { openReviewWork: () => openFiniteReviewWork(run, cwd, async () => {
            const current = this.runs.get(run.runId);
            if (!current) throw new Error('Review Run disappeared before retaining its checkpoint.');
            const checkpoint = { ...current, reviewWorkPreparedCwd: cwd };
            this.runs.set(run.runId, checkpoint);
            await this.enqueueMarkerWrite(run.runId, () => retainExecutionRunState(checkpoint));
          }) } : {}),
      } : null,
      happyHomeDir: this.happyHomeDir,
      ...(opts.engineRegistry ? { engineRegistry: opts.engineRegistry } : {}),
      ...(opts.providerLaunch ? { providerLaunch: opts.providerLaunch } : {}),
      ...(scope === 'session_owned' && this.sessionInteractionHost
        ? { sessionInteractionHost: this.sessionInteractionHost }
        : {}),
      ...(this.prepareRunTeamCredentialProviderBinding
        ? { prepareRunTeamCredentialProviderBinding: this.prepareRunTeamCredentialProviderBinding }
        : {}),
      ...(() => {
        const sessionOwnedRunScope = scope === 'session_owned' && opts.runId
          ? this.createSessionOwnedRunScope(opts.runId)
          : null;
        return sessionOwnedRunScope ? { sessionOwnedRunScope } : {};
      })(),
      ...(opts.runId ? { onConnectedServicesDefaultWarning: warning => {
        const current = this.runs.get(opts.runId!);
        if (!current || current.status !== 'running') return;
        this.runs.set(current.runId, { ...current, connectedServicesDefaultWarning: warning });
        this.emitPublicStateUpdated(current.runId);
      } } : {}),
      ...(opts.onConnectedServicesSelection
        ? { onConnectedServicesSelection: opts.onConnectedServicesSelection }
        : opts.runId
        ? {
            // Recorded before materialization, beside the registration hook
            // below: the Home asks this owner to attest the Run's own direct
            // Team material while that materialization is still running.
            onConnectedServicesSelection: (selection: ExecutionRunConnectedServicesSelectionReport) => {
              const run = this.runs.get(opts.runId!);
              if (!run || run.status !== 'running') {
                throw new Error('Execution-run connected-services selection has no live run owner');
              }
              this.runs.set(run.runId, {
                ...run,
                launch: {
                  ...(run.launch ?? {}),
                  connectedServicesSelection: opts.modelSelection && 'source' in opts.modelSelection
                    ? { v: 2, bindingsByServiceId: { ...opts.connectedServices?.bindingsByServiceId,
                      ...selection.connectedServicesBindings.bindingsByServiceId } }
                    : selection.connectedServicesBindings,
                  ...(selection.agentContribution
                    ? { connectedServicesSelectionAgent: selection.agentContribution }
                    : {}),
                },
              });
            },
          }
        : {}),
      ...(opts.onConnectedServicesRegistration
        ? { onConnectedServicesRegistration: opts.onConnectedServicesRegistration }
        : opts.runId
          ? {
              onConnectedServicesRegistration: async (registration: ExecutionRunConnectedServicesLaunchV1) => {
                if (registration.runKey !== opts.runId) {
                  throw new Error('Execution-run connected-services registration run key mismatch');
                }
                const run = this.runs.get(opts.runId!);
                if (!run || run.status !== 'running') {
                  throw new Error('Execution-run connected-services registration has no live run owner');
                }
                const runWithRegistration = {
                  ...run,
                  launch: {
                    ...(run.launch ?? {}),
                    ...(opts.modelSelection && 'source' in opts.modelSelection
                      ? {} : { connectedServicesSelection: registration.connectedServicesBindings }),
                    connectedServicesRegistration: registration,
                  },
                };
                this.runs.set(run.runId, runWithRegistration);
                try {
                  await this.writeActivityMarker(run.runId, this.getNowMs(), { force: true });
                  const current = this.runs.get(run.runId);
                  if (
                    current !== runWithRegistration
                    || current.status !== 'running'
                    || current.launch?.connectedServicesRegistration !== registration
                  ) {
                    throw new Error(
                      'Execution-run connected-services registration is no longer current',
                    );
                  }
                } catch (error) {
                  if (this.runs.get(run.runId) === runWithRegistration) {
                    this.runs.set(run.runId, run);
                  }
                  throw error;
                }
              },
            }
          : {}),
      ...(this.machineId ? { machineId: this.machineId } : {}),
      ...(this.resolveProvidersFeatureEnabled
        ? {
            resolveProvidersFeatureEnabled:
              this.resolveProvidersFeatureEnabled,
          }
        : {}),
      ...(accountSnapshotResolver
        ? { resolveAccountSettingsSnapshot: accountSnapshotResolver }
        : {}),
      ...(this.resolveManagedPurposeBindingIntent ? { resolveManagedPurposeBindingIntent: this.resolveManagedPurposeBindingIntent } : {}),
      ...(resolveManagedPurposeBindingIntentSelection ? { resolveManagedPurposeBindingIntentSelection } : {}),
      managedProviderAccountAuthority: this.managedProviderAccountAuthority,
      connectedAccountProviderLaunch: canUseInstalledAccount ? this.connectedAccountProviderLaunch : undefined,
      ...(this.readModelProjection ? { readModelProjection: this.readModelProjection } : {}),
      ...(this.prepareManagedEndpoint ? { prepareManagedEndpoint: async (input) => {
        const runId = opts.runId;
        const controller = runId ? this.controllers.get(runId) : null;
        if (!runId || !controller || (controller.kind !== 'backend' && controller.kind !== 'voice_agent')
          || controller.controllerOccurrenceId !== opts.controllerOccurrenceId) {
          throw Object.assign(new Error('provider_authorization_changed'), { code: 'provider_authorization_changed' });
        }
        const signal = controller.kind === 'backend' ? controller.backend.getRuntimeLifetimeSignal() : input.signal;
        if (!signal) throw Object.assign(new Error('provider_authorization_changed'), { code: 'provider_authorization_changed' });
        const isCurrent = () => !signal.aborted && this.runs.get(runId)?.status === 'running'
          && isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers });
        if (!isCurrent()) throw Object.assign(new Error('provider_authorization_changed'), { code: 'provider_authorization_changed' });
        const acceptedRun = this.runs.get(runId);
        if (!acceptedRun) throw Object.assign(new Error('provider_authorization_changed'), { code: 'provider_authorization_changed' });
        return await this.prepareManagedEndpoint!({ ...input, agentId: acceptedRun.backendId,
          executionRunOccurrenceId: controller.controllerOccurrenceId, signal, isCurrent });
      } } : {}),
    });
    // An admitted Account Action can return before this lazy runtime opens.
    // Keep its private requester ports with the existing runtime lifetime,
    // including cold resume; currentness still checks the admitted authority.
    const releaseRequester = opts.projectLaunchContext?.forRunLifetime ? undefined
      : (requesterCustody ?? readRequesterAccountActionContext(opts.projectLaunchContext?.ingress?.callerInputAuthorization))?.retain()
        ?? opts.projectLaunchContext?.requester?.bootstrap.retain?.();
    const retainedRuntime = releaseRequester ? withExecutionRunHostRuntimeCleanup(runtime, releaseRequester) : runtime;
    // Preserve runtime accessors and the host's pending-permission projection.
    return Object.create(retainedRuntime, {
      toolNormalizationSource: { get: () => toolNormalizationSource },
      readPendingPermissionRequests: { value: () => {
        const controller = opts.runId ? this.controllers.get(opts.runId) : null;
        if (!controller || controller.kind !== 'backend' || controller.cancelled
          || controller.controllerOccurrenceId !== opts.controllerOccurrenceId) return [];
        return (readPermissionStore()?.listOutstandingRequests?.() ?? []).filter((request) => {
          const target = readExecutionRunParentSessionPermissionResponseTarget(request.responseTarget)
            ?? readRunScopedExecutionPermissionRequestIdentity(request.requestId);
          return target !== null && target.runId === opts.runId && target.controllerOccurrenceId === controller.controllerOccurrenceId;
        }).map(request => ({ requestId: request.requestId, createdAt: request.createdAt,
          ...(isAgentStructuredQuestionRequest(request) ? { question: true as const } : {}),
          ...(request.nativeChoices === undefined ? {} : { nativeChoices: request.nativeChoices }) }));
      } },
    }) as ExecutionRunHostRuntime;
  }

  /**
   * ONE resume backend factory (LC-F2): every recreation path rehydrates the run's immutable launch
   * record so the recreated backend re-applies the SAME model, config overrides, connected-service
   * selection, and admitted start intent (daemon re-materializes the selection, fail-closed) instead
   * of falling back to a bare backend on ambient/native auth. Keeps resume symmetric with start.
   */
  private createResumeExecutionRunRuntime(opts: Readonly<{
    functionTools?: ExecutionRunRuntimeCreateOptions['functionTools'];
    backgroundTaskDirect?: ExecutionRunRuntimeCreateOptions['backgroundTaskDirect'];
    start?: ExecutionRunBackendStartContext;
    providerLaunch?: ExecutionRunProviderLaunchServices;
    projectLaunchContext?: ExecutionRunRuntimeCreateOptions['projectLaunchContext'];
    resolveAccountSettingsSnapshot?: ExecutionRunRuntimeCreateOptions['resolveAccountSettingsSnapshot'];
    startEnvironment?: RunStartEnvironmentV1;
    runId?: string;
    controllerOccurrenceId?: string;
    backendId: string;
    backendTarget?: BackendTargetRefV1;
    permissionMode: string;
    causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    modelId?: string;
    modelSelection?: PersonalSessionModelRef;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    modelSelectionSource?: ResolvedExecutionRunChildSelection['modelSelectionSource'];
    accountSettings?: Readonly<Record<string, unknown>> | null;
    engineRegistry?: ResolvedCliEngineRegistry;
    onConnectedServicesSelection?: (selection: ExecutionRunConnectedServicesSelectionReport) => void | Promise<void>;
    onConnectedServicesRegistration?: (registration: ExecutionRunConnectedServicesLaunchV1) => void | Promise<void>;
  }>): ExecutionRunHostRuntime {
    const run = opts.runId ? this.runs.get(opts.runId) ?? null : null;
    const resumeOptions = resolveExecutionRunResumeBackendOptions({ run });
    const environment = opts.startEnvironment;
    const requiredName = run?.launch?.startEnvironment?.names.find(name =>
      !environment || !Object.hasOwn(environment.values, name));
    if (requiredName) {
      const failure = refuseSavedSecret(requiredName, 'unavailable');
      throw Object.assign(createExecutionRunCodedError(failure.errorCode, failure.error), { details: failure.details });
    }
    const observeProjectPlacement = <T extends ExecutionRunProjectLaunchContext>(captured: T): T => {
      const prepareNativeOperation = captured.prepareNativeOperation;
      return prepareNativeOperation && run ? {
        ...captured,
        prepareNativeOperation: async (...input: Parameters<typeof prepareNativeOperation>) => {
          const native = await prepareNativeOperation(...input);
          const current = this.runs.get(run.runId);
          if (current) {
            const accountId = resolveExecutionRunRequesterAccountId(current, this.runtimeAccountId);
            const executionAuthorization = captured.ingress?.callerInputAuthorization;
            const scmComparisonOperations = native?.memberIdentity
              ? runWithScmAccountScope(accountId, () => createMemberScmComparisonOperations({ native,
                signal: native.signal }), executionAuthorization)
              : undefined;
            this.runs.set(run.runId, { ...current, scmComparisonOperations, executionAuthorization });
          }
          return native;
        },
      } : captured;
    };
    const createRuntime = (
      projectLaunchContext: ExecutionRunProjectLaunchContext | undefined,
      resolveAccountSettingsSnapshot: ExecutionRunRuntimeCreateOptions['resolveAccountSettingsSnapshot'],
    ) => this.createExecutionRunRuntime({
      ...(opts.functionTools ? { functionTools: opts.functionTools } : {}),
      resolveAccountSettingsSnapshot,
      ...(run ? { callId: run.callId, sidechainId: run.sidechainId } : {}),
      ...(projectLaunchContext ? { projectLaunchContext: observeProjectPlacement(projectLaunchContext) } : {}),
      ...(resumeOptions.projectContext ? { projectContext: resumeOptions.projectContext } : {}),
      ...(opts.runId ? { runId: opts.runId } : {}),
      ...(opts.controllerOccurrenceId ? { controllerOccurrenceId: opts.controllerOccurrenceId } : {}),
      backendId: opts.backendId,
      ...(opts.backendTarget ? { backendTarget: opts.backendTarget } : {}),
      permissionMode: opts.permissionMode,
      workspaceWrites: resumeOptions.workspaceWrites,
      nativeSandbox: resumeOptions.nativeSandbox,
      modelSelectionSource: opts.modelSelectionSource ?? resumeOptions.modelSelectionSource,
      ...(opts.backgroundTaskDirect ? { backgroundTaskDirect: opts.backgroundTaskDirect } : {}),
      ...(opts.providerLaunch ? { providerLaunch: opts.providerLaunch } : {}),
      ...(opts.causalPermissionAuthority
        ? { causalPermissionAuthority: opts.causalPermissionAuthority }
        : {}),
      accountSettings: opts.accountSettings ?? null,
      ...(opts.engineRegistry ? { engineRegistry: opts.engineRegistry } : {}),
      ...(opts.onConnectedServicesSelection ? { onConnectedServicesSelection: opts.onConnectedServicesSelection } : {}),
      ...(opts.onConnectedServicesRegistration ? { onConnectedServicesRegistration: opts.onConnectedServicesRegistration } : {}),
      ...(opts.modelId !== undefined
        ? { modelId: opts.modelId }
        : resumeOptions.modelId
          ? { modelId: resumeOptions.modelId }
          : {}),
      ...(resumeOptions.modelSelection
        ? { modelSelection: resumeOptions.modelSelection }
        : {}),
      ...(resumeOptions.runnerAgentTarget ? { runnerAgentTarget: resumeOptions.runnerAgentTarget } : {}),
      ...(resumeOptions.teamCredentialModel
        ? { teamCredentialModel: resumeOptions.teamCredentialModel }
        : {}),
      ...(resumeOptions.sessionConfigOptionOverrides
        ? { sessionConfigOptionOverrides: resumeOptions.sessionConfigOptionOverrides }
        : {}),
      ...(resumeOptions.secretReferenceOverlay
        ? { secretReferenceOverlay: resumeOptions.secretReferenceOverlay }
        : {}),
      ...(resumeOptions.connectedServices !== undefined
        ? { connectedServices: resumeOptions.connectedServices }
        : {}),
      ...(environment ? { secretReferenceEnvironment: environment.values, broughtPreset: environment.launchProfile } : {}),
      start: { ...resumeOptions.start, ...opts.start },
    });
    const launch = opts.projectLaunchContext;
    const resolveAccountSettingsSnapshot = opts.resolveAccountSettingsSnapshot;
    const runAccountId = run?.sessionId === null ? resolveExecutionRunRequesterAccountId(run, this.runtimeAccountId) : undefined;
    if (!runAccountId || runAccountId === this.runtimeAccountId) return createRuntime(launch, resolveAccountSettingsSnapshot);

    // Cold detached recovery has the same requester custody requirement as Start.
    const capture = resolveAccountSettingsSnapshot?.captureForDetachedRun;
    const requester = readRequesterAccountActionContext(launch?.ingress?.callerInputAuthorization);
    // A claimed Workflow lends its own requester for as long as it holds the Run, as it does at Start.
    if (!requester && launch?.ingress?.requesterSessionBootstrap?.attribution.accountId === runAccountId) {
      return createRuntime(launch, resolveAccountSettingsSnapshot);
    }
    if (!capture || requester?.authorization.binding.accountId !== runAccountId) {
      throw createExecutionRunCodedError('provider_authorization_changed', 'requester_not_current');
    }
    return createLazyExecutionRunHostRuntime({
      ownsDetachedAgentProcesses: true,
      resolveRuntime: async signal => {
        const retained = await capture(signal);
        try {
          if (retained.authorization?.binding.accountId !== runAccountId) {
            throw createExecutionRunCodedError('provider_authorization_changed', 'requester_not_current');
          }
          const project = bindRetainedRunProjectLaunch(launch, retained.authorization);
          const forRunLifetime = project?.forRunLifetime;
          const runtime = createRuntime(project && forRunLifetime ? {
            ...project,
            forRunLifetime: lifetime => observeProjectPlacement(forRunLifetime(lifetime)),
          } : project, retained.read);
          return withExecutionRunHostRuntimeCleanup(runtime, retained.release);
        } catch (error) {
          await retained.release();
          throw error;
        }
      },
    });
  }

  private bindExecutionRunRuntimeSnapshot(
    resolution: Readonly<{
      engineRegistry?: ResolvedCliEngineRegistry;
      release?: () => Promise<void>;
      releaseAccountSnapshot?: () => Promise<void>;
      providerLaunch?: ExecutionRunProviderLaunchServices;
    }>,
    createRuntime: (opts: ExecutionRunRuntimeCreateOptions) => ExecutionRunHostRuntime = (
      opts,
    ) => this.createExecutionRunRuntime(opts),
  ): Readonly<{
    createRuntime: (opts: ExecutionRunRuntimeCreateOptions) => ExecutionRunHostRuntime;
    releaseOwner: () => Promise<void>;
  }> {
    const { engineRegistry, releaseAccountSnapshot } = resolution;
    // A live-catalog borrow cannot construct a replacement, even when this
    // Start owns an admitted requester snapshot.
    const createBoundRuntime = !engineRegistry && this.resolveExecutionRunProfileCatalogOption
      ? () => { throw executionRunContributionSnapshotUnavailable(); }
      : createRuntime;
    if (!engineRegistry && !releaseAccountSnapshot) {
      return {
        createRuntime: createBoundRuntime,
        releaseOwner: async () => {},
      };
    }

    const releaseCatalog = engineRegistry ? resolution.release : undefined;
    const snapshotLease = createExecutionRunSnapshotLease(releaseAccountSnapshot ? async () => {
      try { await releaseAccountSnapshot(); }
      finally { await releaseCatalog?.(); }
    } : releaseCatalog);
    return {
      createRuntime: (opts) => {
        const releaseRuntime = snapshotLease.retain();
        try {
          const runtime = createBoundRuntime({
            ...opts,
            ...(engineRegistry ? { engineRegistry,
              ...(resolution.providerLaunch ? { providerLaunch: resolution.providerLaunch } : {}) } : {}),
          });
          return withExecutionRunHostRuntimeCleanup(runtime, releaseRuntime);
        } catch (error) {
          void releaseRuntime();
          throw error;
        }
      },
      releaseOwner: snapshotLease.releaseOwner,
    };
  }

  get(runId: string): ExecutionRunState | null {
    return this.runs.get(runId) ?? null;
  }

  async getForRequest(
    runId: string,
    scopeSessionId: string | null,
    requester: ExecutionRunState['requesterWorkAttributionV1'],
    options?: Parameters<ExecutionRunHostBridgeContract['getForRequest']>[3],
  ): Promise<ExecutionRunState | null> {
    if (options?.refreshRetained || !this.runs.has(runId)) await this.recoverRetainedRun(runId);
    const run = this.runs.get(runId);
    if (!run || !this.isRunInRequestScope(run, scopeSessionId, requester)) return null;
    const accountId = options?.protectedObservationAccountId;
    if (accountId !== undefined && !isExecutionRunInRequesterAccountScope(run, accountId ?? undefined)) return null;
    return run;
  }

  async deleteForRequest(runId: string, requester: ExecutionRunState['requesterWorkAttributionV1']): Promise<ExecutionRunHistoryDeleteResult> {
    const run = await this.getForRequest(runId, null, requester);
    if (!run) return { ok: false, errorCode: 'session_absent', error: 'Session not found or not owned by user' };
    if (run.status === 'running') return { ok: false, errorCode: 'session_active', error: 'Session is active' };
    // Join existing terminal/checkpoint writes before removing their retained
    // destination. Deletion never stops or opens the provider conversation.
    const controller = this.controllers.get(runId);
    await controller?.terminalPromise;
    await controller?.terminalMarkerWritePromise?.catch(() => {});
    await this.terminalMarkerWritePromises.get(runId)?.catch(() => {});
    await this.markerWriteChains.get(runId);
    await deleteRetainedExecutionRunHistory(runId);
    this.removeRunProjection(runId);
    return { success: true };
  }

  private removeRunProjection(runId: string): void {
    this.runs.delete(runId);
    this.runTranscriptSecrets.delete(runId);
    this.runTranscriptTargets.delete(runId);
    this.terminalMarkerWritePromises.delete(runId);
    this.emitPublicStateUpdated(runId);
  }

  private isRunInRequestScope(run: ExecutionRunState, scopeSessionId: string | null, requester: ExecutionRunState['requesterWorkAttributionV1']): boolean {
    return run.sessionId === scopeSessionId && (run.sessionId !== null
      || isExecutionRunInRequesterAccountScope(run, requester?.accountId, this.runtimeAccountId));
  }

  /** Lets a Session request refuse a Run attached elsewhere without revealing detached Run existence. */
  hasAttachedRun(runId: string): boolean {
    const run = this.runs.get(runId);
    return Boolean(run && run.sessionId !== null);
  }

  private captureRetainedState(runId: string): ExecutionRunState | null {
    const run = this.runs.get(runId);
    if (!run) return null;
    const controller = this.controllers.get(runId);
    const runtimeId = run.retentionPolicy === 'resumable' ? readBackendResumableRuntimeId(controller ?? null, run.resumeHandle) : null;
    const ownedVendorSessionId = controller?.kind === 'backend' ? controller.backend.readOwnedVendorSessionId?.() : null;
    const inputTurns = this.projectInputTurns(run, controller);
    return {
      ...run, ...(ownedVendorSessionId ? { ownedVendorSessionId } : {}), attention: this.readRunAttention(run, controller), ...(inputTurns ? { inputTurns } : {}),
      ...(runtimeId ? { resumeHandle: { kind: 'provider_session.v1' as const, backendTarget: readBackendTargetRefV2(run.backendTarget), providerSessionId: runtimeId } } : {}),
    };
  }

  /**
   * What the retained record stores: a running one-shot Run carries its finished answer there, with `finishedAtMs`.
   * The marker and the public state don't get it, because their readers take that time as the end of the Run.
   */
  private captureCheckpoint(runId: string): ExecutionRunState | null {
    const run = this.captureRetainedState(runId);
    const controller = this.controllers.get(runId);
    if (run?.status !== 'running' || controller?.kind !== 'backend' || !controller.finishedAnswer) return run;
    // Another host of this computer may be the one that finds it, and a finding's place is read from the Run's own folder.
    return { ...run, launch: { ...run.launch, cwd: run.launch?.cwd ?? this.cwd }, ...controller.finishedAnswer.state };
  }

  /** Corpus recovery for inventory and consumers that need more than one Run. */
  async recoverRetainedRuns(): Promise<void> {
    if (!this.retainedRunRecovery) {
      this.retainedRunRecovery = (async () => {
        const records = await reconcileRetainedExecutionRunRecords({
          nowMs: this.getNowMs(), onReconciled: record => this.mergeRetainedRun(record),
        });
        if (!this.sessionInteractionHost) return;
        const affected = new Set<string>();
        for (const request of this.getPermissionRequestStore?.()?.listOutstandingRequests?.() ?? []) {
          const identity = readRunScopedExecutionPermissionRequestIdentity(request.requestId);
          if (identity) affected.add(identity.runId);
        }
        await Promise.all(records.filter(({ state }) => affected.has(state.runId))
          .map(({ state }) => this.settleRecoveredRunRequests(state)));
      })().finally(() => { this.retainedRunRecovery = null; });
    }
    await this.retainedRunRecovery;
  }

  private async recoverRetainedRun(runId: string): Promise<void> {
    if (this.controllers.has(runId)) return;
    const record = await reconcileRetainedExecutionRunRecord(runId, {
      nowMs: this.getNowMs(), onReconciled: record => this.mergeRetainedRun(record),
    });
    if (record === 'unavailable') {
      if (!this.controllers.has(runId)) this.runs.delete(runId);
    } else if (record) {
      await this.settleRecoveredRunRequests(record.state);
    }
  }

  private async settleRecoveredRunRequests(run: ExecutionRunState): Promise<void> {
    if (run.status === 'running' || this.controllers.has(run.runId)
      || run.sessionId !== this.sessionInteractionHost?.session.sessionId) return;
    await this.settleRunRequests(run, undefined);
  }

  private mergeRetainedRun(record: RetainedExecutionRunRecord): void {
    const runId = record.state.runId;
    if (this.controllers.has(runId)) return;
    // A live foreign owner may have resumed a previously recovered terminal Run.
    if (record.state.status === 'running') {
      if (record.ownerPid !== process.pid) this.runs.delete(runId);
      return;
    }
    // The record carries no setup operation and no usage; a Run that waited for Project setup stays listed after it ends,
    // and the Workflow step that waited for a Run reads what it used.
    const known = this.runs.get(runId);
    const { projectSetup, workflowUsage } = known ?? {};
    this.runs.set(runId, { ...record.state, ...(projectSetup ? { projectSetup } : {}), ...(workflowUsage ? { workflowUsage } : {}),
      ...(record.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: record.requesterWorkAttributionV1 } : {}),
    });
    if (!known || known.status === 'running') this.settleLostReviewRound(this.runs.get(runId)!);
  }

  /**
   * A Review that settles its own round had nobody left to do so when its host was lost. Only the
   * installed Account's own work is written here; another requester's access ended with that host.
   */
  private settleLostReviewRound(run: ExecutionRunState): void {
    if (!run.terminalOccurrenceId?.startsWith(EXECUTION_RUN_HOST_LOSS_OCCURRENCE_PREFIX) || run.installedReviewCustody === 'refused'
      || !isInstalledAccountExecutionRun({ run, installedAccountId: this.runtimeAccountId })) return;
    const { reviewComments } = this;
    if (!reviewComments) return;
    void (hasUnstoredReviewFindings(run) && writesOwnReviewResult(run, this.runtimeAccountId)
      ? this.storeLostReviewFindings(run, reviewComments) : reviewComments.settleRound(run)).catch(() => {
      logger.warn('[ExecutionRun] The Review record of a lost Run could not be stored', { runId: run.runId });
    });
  }

  /** The reviewer had answered: its findings and its round are written now, as its own host would have done. */
  private async storeLostReviewFindings(run: ExecutionRunState, reviewComments: ReviewRunCommentService): Promise<void> {
    const { materialization, structuredMeta, toolResult } = await runWithScmExecutionRunAccountScope(run, () => materializeReviewFindings({
      run, toolResult: { output: run.latestToolResult }, structuredMeta: run.structuredMeta, expectFindings: true, reviewComments }));
    const error = readReviewFindingsMaterializationError(materialization);
    const stored: ExecutionRunState = { ...run, structuredMeta, latestToolResult: toolResult.output, ...(error ? { status: 'failed', error } : {}) };
    // While Home can't be reached this throws, and the next start of a host tries again.
    await reviewComments.settleRound(stored);
    if (this.controllers.has(run.runId) || this.runs.get(run.runId)?.terminalOccurrenceId !== run.terminalOccurrenceId) return;
    this.runs.set(run.runId, stored);
    this.emitPublicStateUpdated(run.runId);
  }

  getRunningCount(): number {
    let count = 0;
    for (const run of this.runs.values()) {
      if (run.status === 'running') count += 1;
    }
    return count;
  }

  getStructuredMeta(runId: string): { kind: string; payload: unknown } | null {
    const run = this.runs.get(runId);
    if (!run) return null;
    return run.structuredMeta ?? null;
  }

  async projectReviewFindings(run: ExecutionRunState): Promise<import('@happier-dev/protocol/messages/structured/reviewFindingsV2').ReviewFindingsV2 | null> {
    const original = readRetainedReviewFindings(run);
    if (!original) return null;
    if (run.intent === 'review') await this.recoverRetainedRuns();
    return readEffectiveReviewFindings(run, this.runs, original);
  }

  getLatestToolResult(runId: string): unknown | null {
    return this.runs.get(runId)?.latestToolResult ?? null;
  }

  async waitForTerminal(
    runId: string,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<void> {
    const localController = this.controllers.get(runId);
    // An admitted local occurrence already owns terminal publication. Unrelated
    // retained-state discovery cannot supply or withdraw that settlement.
    if (!localController && !this.runs.has(runId)) await this.recoverRetainedRun(runId);
    while (this.runs.get(runId)?.status === 'running') {
      const wait = this.waitForRunStateChange(runId, options?.signal);
      // Close the lost-wakeup window between reading state and registering.
      if (this.runs.get(runId)?.status !== 'running') this.emitPublicStateUpdated(runId);
      await wait;
    }
    const ctrl = localController ?? this.controllers.get(runId);
    if (ctrl) {
      await awaitExecutionRunObservation(ctrl.terminalPromise, options?.signal);
      await awaitExecutionRunObservation(
        ctrl.terminalMarkerWritePromise?.catch(() => {}) ?? Promise.resolve(),
        options?.signal,
      );
      await awaitExecutionRunObservation(
        this.terminalMarkerWritePromises.get(runId)?.catch(() => {}) ?? Promise.resolve(),
        options?.signal,
      );
      return;
    }
    await awaitExecutionRunObservation(
      this.terminalMarkerWritePromises.get(runId)?.catch(() => {}) ?? Promise.resolve(),
      options?.signal,
    );
    // If there's no controller, the run is either unknown or already terminal.
    return;
  }

  async waitForOutput(runId: string, observation: ExecutionRunOutputObservation, signal?: AbortSignal): Promise<void> {
    if (!this.runs.has(runId)) await this.recoverRetainedRun(runId);
    const settled = (): boolean => {
      const run = this.runs.get(runId);
      if (!run || run.status !== 'running') return true;
      return !isActionCompletionRunObservationPendingV1(readActionCompletionRunObservationV1({
        run, structuredMeta: run.structuredMeta, latestToolResult: run.latestToolResult,
      }, observation));
    };
    while (!settled()) {
      const waiting = this.waitForRunStateChange(runId, signal);
      if (settled()) this.emitPublicStateUpdated(runId);
      await waiting;
    }
    const controller = this.controllers.get(runId);
    if (controller?.kind === 'backend') await awaitExecutionRunObservation(controller.pendingHostBarrier ?? Promise.resolve(), signal);
    if (this.runs.get(runId)?.status !== 'running') await this.waitForTerminal(runId, { signal });
  }

  rebindWorkflowInputPermissionRequestStore(runId: string, params: Readonly<{
    workflowRunId: string;
    localInputId: string;
    store: ExecutionRunPermissionRequestStore;
  }>): boolean {
    const run = this.runs.get(runId);
    if (!run || run.sessionId !== null) return false;
    const controller = this.controllers.get(runId);
    const turns = this.projectInputTurns(run, controller);
    // A settled result remains an observation; it cannot retarget a successor input.
    if (run.status !== 'running' || [turns?.current, turns?.last]
      .some(turn => turn?.inputIds.includes(params.localInputId) && turn.state !== 'active')) return true;
    if (controller?.kind !== 'backend' || controller.cancelled
      || controller.workflowRunId !== params.workflowRunId) return false;
    const binding = controller.currentInputPermissionRequestStore;
    if (!binding) {
      // An approved message can start its turn while no step was there to lend its store.
      const turn = controller.currentInputTurn;
      if (turn?.state !== 'active' || !turn.inputIds.includes(params.localInputId)) return false;
      this.bindDetachedPermissionInput(controller, params.localInputId, params.store, turn.turnId);
      return true;
    }
    if (binding.localInputId !== params.localInputId) return false;
    if (binding.turnId !== undefined) {
      const turn = controller.currentInputTurn;
      if (!turn || turn.turnId !== binding.turnId || !turn.inputIds.includes(params.localInputId)) return false;
    } else if (!controller.initialInputPending) return false;
    return binding.store.rebindPersistenceTargetFrom?.(params.store) === true;
  }

  async waitForInputTurn(
    runId: string,
    localInputId: string,
    signal?: AbortSignal,
  ): Promise<ExecutionRunObservedInputTurn | Readonly<{ refusedCode: string }> | null> {
    // A refused message gets no turn: its refusal ends the wait, also one from before the wait.
    const ended = new AbortController();
    let refuse!: (code: string) => void;
    const refused = new Promise<Readonly<{ refusedCode: string }>>(resolve => { refuse = refusedCode => resolve({ refusedCode }); });
    const onRefused = (refusedRunId: string, localId: string, code: string) => {
      if (refusedRunId === runId && localId === localInputId) refuse(code);
    };
    this.inputRefusalWaiters.add(onRefused);
    try {
      void this.readRefusedInputCode(runId, localInputId).then(code => { if (code) refuse(code); });
      return await Promise.race([refused,
        this.waitForSettledInputTurn(runId, localInputId, signal ? AbortSignal.any([signal, ended.signal]) : ended.signal)]);
    } finally {
      this.inputRefusalWaiters.delete(onRefused);
      ended.abort();
    }
  }

  private endWaitsForRefusedInput(runId: string, localId: string, code: string): void {
    for (const waiter of this.inputRefusalWaiters) waiter(runId, localId, code);
  }

  /** The code on the queue row of a message this Run refused earlier. */
  private async readRefusedInputCode(runId: string, localInputId: string): Promise<string | null> {
    const rows = await this.sessionInteractionHost?.session.listExecutionRunPendingDeliveryStatuses?.(runId).catch(() => []) ?? [];
    const status = rows.find(row => row.localId === localInputId)?.deliveryStatus;
    return status?.status === 'blocked' && status.reason === 'provider_rejected_before_acceptance'
      ? status.runtimeIssueV1?.code ?? status.reason : null;
  }

  private async waitForSettledInputTurn(runId: string, localInputId: string, signal: AbortSignal): Promise<ExecutionRunObservedInputTurn | null> {
    if (!this.runs.has(runId)) await this.recoverRetainedRun(runId);
    const readSettledOrUnobservable = (): Readonly<{
      settled: boolean;
      observation: ExecutionRunObservedInputTurn | null;
    }> => {
      const run = this.runs.get(runId);
      if (!run) return { settled: true, observation: null };
      const controller = this.controllers.get(runId);
      // The same projection public state exposes, so a blocking exact wait can
      // never disagree with `getPublic` over one live controller.
      const inputTurns = this.projectInputTurns(run, controller);
      const turn = [inputTurns?.current, inputTurns?.last]
        .find((candidate) => candidate?.inputIds.includes(localInputId));
      if (turn !== undefined && turn.state !== 'active' && inputTurns) {
        return { settled: true, observation: { occurrenceId: inputTurns.occurrenceId, turn } };
      }
      if (run.status !== 'running') return { settled: true, observation: null };
      // A live exact-turn result can only be observed from the current backend
      // controller. A running marker/state without that process-local owner is
      // recovery evidence, not a reason to wait forever or to replay input.
      if (!controller || controller.kind !== 'backend') return { settled: true, observation: null };
      return { settled: false, observation: null };
    };
    while (true) {
      const current = readSettledOrUnobservable();
      if (current.settled) return current.observation;
      const wait = this.waitForRunStateChange(runId, signal);
      const afterRegistration = readSettledOrUnobservable();
      if (afterRegistration.settled) this.emitPublicStateUpdated(runId);
      await wait;
    }
  }

  private projectInputTurns(
    run: ExecutionRunState,
    controller: ExecutionRunController | undefined,
  ): ExecutionRunState['inputTurns'] {
    return projectExecutionRunInputTurns({
      runId: run.runId,
      retained: run.inputTurns,
      controller,
      reader: this.runOccurrenceWitnesses.reader,
    });
  }

  private readRunAttention(run: ExecutionRunState, controller: ExecutionRunController | null | undefined): ExecutionRunPublicState['attention'] {
    const pending = run.status === 'running' && controller?.kind === 'backend'
      ? [...controller.backend.readPendingPermissionRequests?.() ?? []].sort((left, right) => left.requestId < right.requestId ? -1 : left.requestId > right.requestId ? 1 : 0) : [];
    if (pending.length === 0) return undefined;
    const questionRequestIds = pending.filter(request => request.question).map(request => request.requestId);
    const onlyQuestions = questionRequestIds.length === pending.length;
    const requests = pending.flatMap(request => typeof request.createdAt === 'number' && Number.isSafeInteger(request.createdAt) && request.createdAt >= 0
      ? [{ requestId: request.requestId, createdAt: request.createdAt,
        ...(request.nativeChoices === undefined ? {} : {
          nativeChoices: request.nativeChoices === null ? null : { ...request.nativeChoices, choices: [...request.nativeChoices.choices] },
        }) }] : []);
    return {
      kind: onlyQuestions ? 'user_action_required' : 'permission_required',
      requestIds: pending.map(request => request.requestId),
      ...(questionRequestIds.length > 0 && !onlyQuestions ? { questionRequestIds } : {}),
      ...(requests.length === pending.length ? { requests } : {}),
    };
  }

  /** The open question is the only source: this process holds it, or the daemon tells the Session's process about it. */
  private waitsForProjectSetupAnswer(run: ExecutionRunState, controller: ExecutionRunController | null): boolean {
    return run.status === 'running' && ((controller?.kind === 'backend' && controller.projectSetupQuestionOpen === true)
      || (run.projectSetup !== undefined && readExecutionRunProjectSetupSnapshot(run.projectSetup)?.setupReview !== undefined));
  }

  projectDetachedQuestionOffers(run: ExecutionRunState, requestIds: readonly string[]): ReturnType<ExecutionRunHostBridgeContract['projectDetachedQuestionOffers']> {
    const controller = this.controllers.get(run.runId);
    const store = controller?.kind === 'backend' ? controller.currentInputPermissionRequestStore?.store : undefined;
    if (!store?.readOutstandingRequest) return [];
    return runInExecutionRunTranscriptSecretScope(this.readRunTranscriptSecrets(run.runId), () => requestIds.flatMap(requestId => {
      const request = store.readOutstandingRequest?.(requestId);
      if (!request) return [];
      const questions = readStructuredQuestionPermissionQuestions(request).map(question => {
        const prompt = redactTranscriptSecrets(question.prompt);
        if (question.type === 'text') return { ...question, prompt };
        return { ...question, prompt, choices: question.choices.map(choice => ({
          ...choice, label: redactTranscriptSecrets(choice.label),
          ...(choice.description === undefined ? {} : { description: redactTranscriptSecrets(choice.description) }),
        })) };
      });
      // A legacy answer key may be the prompt or choice text itself. A masked key
      // would no longer address the original question, so omit that whole form.
      if (questions.some(question => redactTranscriptSecrets(question.id) !== question.id
        || (question.type !== 'text' && question.choices.some(choice => redactTranscriptSecrets(choice.id) !== choice.id)))) return [];
      const offer = ExecutionRunQuestionOfferSchema.safeParse({ requestId, questions });
      return offer.success ? [offer.data] : [];
    }));
  }

  projectPublicState(run: ExecutionRunState): ExecutionRunPublicState {
    const ctrl = this.controllers.get(run.runId) ?? null;
    const inputTurns = this.projectInputTurns(run, ctrl ?? undefined);
    const availableActionIds = getExecutionRunAvailableActionIds(run, ctrl, this.readRunProfileCatalog(run.runId));
    const attention = this.readRunAttention(run, ctrl);
    const voiceImageDestination = run.status === 'running' && ctrl?.kind === 'voice_agent'
      ? this.voiceAgentManager.getImageDestination(ctrl.voiceAgentId) : undefined;
    return {
      ...(voiceImageDestination ? { voiceImageDestination } : {}),
      ...projectExecutionRunPublicState(
        { ...run, ...(inputTurns ? { inputTurns } : {}) },
        ctrl,
        ctrl?.kind === 'voice_agent' ? this.voiceAgentManager.isTurnInFlight(ctrl.voiceAgentId) : undefined,
      ),
      ...(availableActionIds.length > 0 ? { availableActionIds: [...availableActionIds] } : {}),
      ...(attention ? { attention } : {}),
      ...(this.waitsForProjectSetupAnswer(run, ctrl) ? { waitingFor: 'project_setup_answer' as const } : {}),
    };
  }

  getPublic(runId: string): ExecutionRunPublicState | null {
    const run = this.runs.get(runId);
    return run ? this.projectPublicState(run) : null;
  }

  listPublic(): readonly ExecutionRunPublicState[] {
    const out: ExecutionRunPublicState[] = [];
    for (const run of this.runs.values()) {
      out.push(this.projectPublicState(run));
    }
    return out;
  }

  listPublicForRequest(
    request: ExecutionRunListRequest,
    scopeSessionId: string | null,
    requester?: ExecutionRunState['requesterWorkAttributionV1'],
    protectedObservationAccountId?: string | null,
  ): readonly ExecutionRunPublicState[] | null {
    if (scopeSessionId === null && !requester) return null;
    const requestedBackendId =
      typeof request.backendId === 'string' && request.backendId.trim().length > 0 ? request.backendId.trim() : null;
    const requestedBackendTargetKey =
      request.backendTarget ? buildBackendTargetKeyV2(readBackendTargetRefV2(request.backendTarget)) : null;
    const requestedStatus =
      typeof request.status === 'string' && request.status.trim().length > 0 ? request.status.trim() : null;
    const requestedLimit = normalizeExecutionRunListLimit(request.limit);

    const selected: ExecutionRunState[] = [];
    for (const run of this.runs.values()) {
      if (!this.isRunInRequestScope(run, scopeSessionId, requester)) {
        continue;
      }
      if (protectedObservationAccountId !== undefined
        && !isExecutionRunInRequesterAccountScope(run, protectedObservationAccountId ?? undefined)) {
        continue;
      }
      if (requestedBackendTargetKey && buildBackendTargetKeyV2(readBackendTargetRefV2(run.backendTarget)) !== requestedBackendTargetKey) {
        continue;
      }
      if (!requestedBackendTargetKey && requestedBackendId && !matchesExecutionRunLegacyBackendId(run.backendTarget, requestedBackendId)) {
        continue;
      }
      if (requestedStatus && run.status !== requestedStatus) {
        continue;
      }
      selected.push(run);
    }

    const sorted = selected.sort(compareExecutionRunStatesForList);
    const bounded = requestedLimit === null ? sorted : sorted.slice(0, requestedLimit);
    return bounded.map((run) => this.projectPublicState(run));
  }

  getDepthByRunId(runId: string): number | null {
    const run = this.runs.get(runId);
    return run ? run.depth : null;
  }

  getDepthByCallId(callId: string, scopeSessionId?: string | null): number | null {
    for (const run of this.runs.values()) {
      if (scopeSessionId !== undefined && run.sessionId !== scopeSessionId) continue;
      if (run.callId === callId) return run.depth;
    }
    return null;
  }

  /** The Run's terminal writer masks with the Run's own store wherever its settlement was triggered. */
  private async finishRun(
    runId: string,
    next: Omit<
      ExecutionRunState,
      | 'runId'
      | 'callId'
      | 'sidechainId'
      | 'sessionId'
      | 'depth'
      | 'intent'
      | 'backendTarget'
      | 'backendId'
      | 'instructions'
      | 'permissionMode'
      | 'retentionPolicy'
      | 'runClass'
      | 'ioMode'
      | 'startedAtMs'
      | 'resumeHandle'
    > & {
      status: ExecutionRunState['status'];
      finishedAtMs: number;
    },
    toolResult: { output: any; isError?: boolean; meta?: Record<string, unknown> },
    structuredMeta?: ExecutionRunStructuredMeta,
  ): Promise<void> {
    await runInExecutionRunTranscriptSecretScope(this.readRunTranscriptSecrets(runId),
      () => this.finishRunInRunSecretScope(runId, next, toolResult, structuredMeta));
  }

  private async settleRunRequests(run: ExecutionRunState, controller: ExecutionRunController | undefined): Promise<void> {
    try {
      const inputStore = controller?.kind === 'backend' ? controller.currentInputPermissionRequestStore?.store : null;
      const store = inputStore ?? (run.sessionId === null ? null : this.getPermissionRequestStore?.());
      await store?.cancelRunRequests?.(run.runId);
    } catch {
      logger.warnLocalFile('[EXECUTION RUN] Request settlement failed for ended Run', { runId: run.runId });
    }
  }

  private async finishRunInRunSecretScope(
    runId: string,
    next: Omit<
      ExecutionRunState,
      | 'runId'
      | 'callId'
      | 'sidechainId'
      | 'sessionId'
      | 'depth'
      | 'intent'
      | 'backendTarget'
      | 'backendId'
      | 'instructions'
      | 'permissionMode'
      | 'retentionPolicy'
      | 'runClass'
      | 'ioMode'
      | 'startedAtMs'
      | 'resumeHandle'
    > & {
      status: ExecutionRunState['status'];
      finishedAtMs: number;
    },
    toolResult: { output: any; isError?: boolean; meta?: Record<string, unknown> },
    structuredMeta?: ExecutionRunStructuredMeta,
  ): Promise<void> {
    let terminalTransitionClaimed = false;
    try {
      terminalTransitionClaimed = await finishExecutionRun({
        runId,
        next,
        toolResult,
        structuredMeta,
        runs: this.runs,
        controllers: this.controllers,
        budgetRegistry: this.budgetRegistry,
        parentProvider: this.parentProvider,
        sendAcp: this.sendAcp,
        enqueueMarkerWrite: this.enqueueMarkerWrite.bind(this),
        terminalMarkerWritePromises: this.terminalMarkerWritePromises,
        settleRequests: this.settleRunRequests.bind(this),
        onWorkerUpdateRetained: async (input) => {
          this.workerUpdates.set(input.localId, input);
          await this.publishWorkerUpdate(input);
          if (!input.parentRunId) for (const wake of this.workerUpdateWaiters) wake(input.sessionId);
        },
        profileCatalog: this.readRunProfileCatalog(runId),
        ...(this.reviewComments ? { reviewComments: this.reviewComments } : {}),
      });
      // Stop retires the native writer before a provider cancellation event can
      // arrive. Use its existing host terminal fact and exact admitted turn.
      const controller = this.controllers.get(runId);
      const session = this.sessionInteractionHost?.session;
      const stoppedTurn = controller?.kind === 'backend' ? controller.lastInputTurn : undefined;
      if (terminalTransitionClaimed && next.status === 'cancelled' && stoppedTurn?.state === 'cancelled'
        && session && this.runs.get(runId)?.sessionId === session.sessionId) {
        const reply = fulfillExecutionRunInputReply({ session, turnId: stoppedTurn.turnId, inputIds: stoppedTurn.inputIds,
            outcome: { kind: 'cancelled' }, ...(stoppedTurn.committedPartialResultLocalId ? {
              nativeResult: { runId, sidechainId: this.runs.get(runId)!.sidechainId, localId: stoppedTurn.committedPartialResultLocalId },
            } : {}), isCurrent: () => !this.isRunControllerReplaced(runId, controller) }).catch(() => {
              // Original custody remains pending and observable if publication is unavailable.
              logger.warn('[EXECUTION RUN] Cancelled input reply publication unavailable', { runId });
            });
        // A person's Stop does not wait for Home's answer. When the host itself ends, this is the last
        // moment to tell a waiting sender, because its Session connection closes next.
        if (this.disposePromise) await reply;
      }
    } catch (error) {
      terminalTransitionClaimed = this.runs.get(runId)?.status !== 'running';
      throw error;
    } finally {
      this.emitPublicStateUpdated(runId);
      const completedRun = this.runs.get(runId);
      if (terminalTransitionClaimed && completedRun && completedRun.status !== 'running') {
        void this.emitLifecycleHookEvent({
          eventId: 'executionRun.completed',
          runId,
          payload: {
            sessionId: completedRun.sessionId,
            runId,
            status: completedRun.status === 'succeeded'
              ? 'succeeded'
              : completedRun.status === 'cancelled'
                ? 'canceled'
                : 'failed',
            ...(completedRun.error ? { error: completedRun.error } : {}),
          },
        });
        // Everything this Run stores is written; a later resume's launch registers again. Drop only this
        // Run's reference: a follow-up child shares its running parent's store, which must outlive the child.
        this.runTranscriptSecrets.delete(runId);
        // Evict live-only transient host closures, credentials, and settings on settlement so
        // completed runs never pin accountSettings, SCM handles, setup watchers, or auth tokens.
        if (this.runs.get(runId) === completedRun) {
          const {
            runtimeSettings: _runtimeSettings,
            requesterReviewPorts: _requesterReviewPorts,
            scmComparisonOperations: _scmComparisonOperations,
            executionAuthorization: _executionAuthorization,
            projectSetup,
            actionInvocation: _actionInvocation,
            launch,
            ...settledState
          } = completedRun;
          const settledProjectSetup = settleExecutionRunProjectSetup(projectSetup);
          const settledLaunch = launch
            ? (() => {
                const {
                  connectedServicesRegistration: _registration,
                  connectedServicesSelectionAgent: _selectionAgent,
                  ...persistedLaunch
                } = launch;
                return persistedLaunch;
              })()
            : undefined;
          this.runs.set(runId, {
            ...settledState,
            ...(settledLaunch ? { launch: settledLaunch } : {}),
            ...(settledProjectSetup ? { projectSetup: settledProjectSetup } : {}),
          });
        }
      }
    }
  }

  /** Publication does not take or acknowledge the retained parent input. */
  setWorkerUpdatePublisher(
    sessionId: string,
    publish: (input: Pick<PreparedWorkerContextItem, 'localId' | 'update'>) => Promise<void>,
  ): () => void {
    const binding = { sessionId, publish };
    this.workerUpdatePublisher = binding;
    void this.recoverWorkerUpdates({ missedResultsSessionId: sessionId }).catch(() => {
      logger.warn('[EXECUTION RUN] Parent completion publication recovery unavailable', { sessionId });
    });
    return () => {
      if (this.workerUpdatePublisher === binding) this.workerUpdatePublisher = null;
    };
  }

  /** The host's own input to a Run goes on with the work it has, for its person and within its limits. */
  private buildRunInputAdmission(runId: string): ReturnType<typeof buildTrustedHostSessionInputAdmissionV1> {
    const launch = this.runs.get(runId)?.launch;
    return buildTrustedHostSessionInputAdmissionV1(null, launch?.actionRequestAttributionV1, launch?.workPermissionAuthority?.admittedPermissionCeiling);
  }

  private async publishWorkerUpdate(input: RetainedExecutionRunWorkerUpdate): Promise<void> {
    if (input.parentRunId && shouldWakeParentForExecutionRunUpdate(input)) {
      const session = this.sessionInteractionHost?.session;
      if (session?.sessionId !== input.sessionId || !session.enqueueSessionUserMessageWithDisposition) return;
      try {
        const result = await session.enqueueSessionUserMessageWithDisposition({
          localId: input.localId,
          text: renderWorkerUpdatePromptBlockV1(input.update),
          recipient: { kind: 'execution_run', runId: input.parentRunId },
          requestedAction: { v: 1, kind: 'enqueue' },
          inputAdmission: buildTrustedHostSessionInputAdmissionV1(null, input.actionRequestAttributionV1,
            input.causalPermissionAuthority?.admittedPermissionCeiling),
        });
        if (result.status === 'accepted' || result.status === 'alreadyAccepted') {
          this.projectWorkerUpdate(input).acknowledgeAccepted();
        } else {
          logger.warn('[EXECUTION RUN] Exact parent completion admission unavailable', { runId: input.parentRunId, code: result.code });
        }
      } catch {
        logger.warn('[EXECUTION RUN] Exact parent completion admission failed', { runId: input.parentRunId });
      }
      return;
    }
    const binding = this.workerUpdatePublisher;
    if (!binding || binding.sessionId !== input.sessionId) return;
    try {
      await binding.publish(input);
    } catch {
      // Keep sealed custody. Ordinary intake retries the same transcript identity.
      logger.warn('[EXECUTION RUN] Parent completion card publication unavailable', { sessionId: input.sessionId });
    }
  }

  /**
   * A host that died, or could not store a Run's last row, left the Run's call open in the transcript.
   * The Session's next host sends the result; each ending keeps one row id, so a repeat changes nothing.
   */
  private async publishMissedResults(sessionId: string): Promise<void> {
    for (const run of [...this.runs.values()]) {
      if (run.sessionId !== sessionId || run.status === 'running' || !run.terminalOccurrenceId
        || !run.terminalOccurrenceId.startsWith(EXECUTION_RUN_HOST_LOSS_OCCURRENCE_PREFIX) && !isExecutionRunTranscriptCustodyError(run.error)
        || !shouldPublishExecutionRunTranscriptMarker(resolveExecutionRunIntentProfile(run.intent), {
          sessionId, launchOrigin: run.launch?.launchOrigin, intent: run.intent, promoted: run.promoted,
        })) continue;
      try {
        await this.sendAcp(this.parentProvider, buildRetainedExecutionRunTranscriptResult(run), { localId: run.terminalOccurrenceId });
      } catch {
        logger.warn('[EXECUTION RUN] Missed Run result publication unavailable', { runId: run.runId });
      }
    }
  }

  private async recoverWorkerUpdates(options?: Readonly<{ missedResultsSessionId?: string }>): Promise<void> {
    await this.workerUpdateAcknowledgements;
    if (options?.missedResultsSessionId) {
      await this.recoverRetainedRuns();
      await this.publishMissedResults(options.missedResultsSessionId);
    }
    if (!this.workerUpdateRecovery) {
      this.workerUpdateRecovery = readPendingExecutionRunWorkerUpdates(undefined, this.workerUpdates.values()).then(async (updates) => {
        const retainedIds = new Set(updates.map((update) => update.localId));
        for (const id of this.workerUpdates.keys()) {
          if (!retainedIds.has(id)) this.workerUpdates.delete(id);
        }
        for (const update of updates) {
          if (!this.workerUpdates.has(update.localId)) this.workerUpdates.set(update.localId, update);
          await this.publishWorkerUpdate(update);
        }
      }).finally(() => {
        this.workerUpdateRecovery = null;
      });
    }
    await this.workerUpdateRecovery;
    await this.workerUpdateAcknowledgements;
  }

  private projectWorkerUpdate(input: RetainedExecutionRunWorkerUpdate): Extract<HostContextOnlySourceInput, { kind: 'worker_update' }> {
    return {
      kind: 'worker_update', localId: input.localId, update: input.update,
      ...(input.actionRequestAttributionV1 ? { actionRequestAttributionV1: input.actionRequestAttributionV1 } : {}),
      ...(input.causalPermissionAuthority ? { causalPermissionAuthority: input.causalPermissionAuthority } : {}),
      recheckAdmission: async (signal) => !signal.aborted && this.workerUpdates.get(input.localId) === input,
      acknowledgeAccepted: () => {
        this.workerUpdateAcknowledgements = this.workerUpdateAcknowledgements.then(async () => {
          if (this.workerUpdates.get(input.localId) !== input) return;
          if (await acknowledgeExecutionRunWorkerUpdate(input)) this.workerUpdates.delete(input.localId);
        }).catch((error: unknown) => {
          logger.warn('[EXECUTION RUN] Failed to acknowledge parent worker update', {
            runId: input.update.workerId, error: error instanceof Error ? error.message : String(error),
          });
        });
      },
    };
  }

  async takeWorkerUpdate(sessionId: string, signal: AbortSignal): Promise<Extract<HostContextOnlySourceInput, { kind: 'worker_update' }> | null> {
    await this.recoverWorkerUpdates();
    if (signal.aborted) return null;
    const pending = [...this.workerUpdates.values()].find((input) => input.sessionId === sessionId && !input.parentRunId
      && shouldWakeParentForExecutionRunUpdate(input));
    return pending ? this.projectWorkerUpdate(pending) : null;
  }

  async prepareWorkerUpdates(sessionId: string, input: Readonly<{ signal: AbortSignal }>): Promise<readonly PreparedWorkerContextItem[]> {
    await this.recoverWorkerUpdates();
    if (input.signal.aborted) return [];
    const prepared: PreparedWorkerContextItem[] = [];
    for (const pending of this.workerUpdates.values()) {
      if (pending.sessionId !== sessionId || (pending.parentRunId && shouldWakeParentForExecutionRunUpdate(pending))) continue;
      const source = this.projectWorkerUpdate(pending);
      prepared.push({ localId: pending.localId, update: pending.update, recheckAdmission: source.recheckAdmission, acknowledgeAccepted: source.acknowledgeAccepted });
    }
    return prepared;
  }

  async waitForWorkerUpdateChange(sessionId: string, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return false;
    return new Promise<boolean>((resolve, reject) => {
      const finish = (changed: boolean) => {
        this.workerUpdateWaiters.delete(onChange);
        signal.removeEventListener('abort', onAbort);
        resolve(changed);
      };
      const hasWake = () => [...this.workerUpdates.values()].some((pending) => pending.sessionId === sessionId && !pending.parentRunId
        && shouldWakeParentForExecutionRunUpdate(pending));
      const onChange = (changedSessionId: string) => { if (changedSessionId === sessionId && hasWake()) finish(true); };
      const onAbort = () => finish(false);
      this.workerUpdateWaiters.add(onChange);
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) finish(false);
      void this.recoverWorkerUpdates().then(() => {
        if (hasWake()) finish(true);
      }, (error: unknown) => {
        this.workerUpdateWaiters.delete(onChange);
        signal.removeEventListener('abort', onAbort);
        reject(error);
      });
    });
  }

  private async emitLifecycleHookEvent(params: Readonly<{
    eventId: ExecutionRunBridgeLifecycleHookEventIdV1;
    runId: string;
    payload: Record<string, unknown>;
  }>): Promise<void> {
    if (!this.happyHomeDir) return;

    const run = this.runs.get(params.runId);
    if (!run) return;
    if (run.sessionId === null) return;

    await emitBridgeLifecycleHookEventBestEffort({
      happyHomeDir: this.happyHomeDir,
      event: {
        eventId: params.eventId,
        scope: 'session',
        happySessionId: run.sessionId,
        backendTarget: buildBackendTargetKey(run.backendTarget),
        payload: params.payload,
      },
    });
  }

  /** A Run started by another Run's Agent takes that Run's selection. A side question continues the Session's own conversation. */
  private readAppliedParentSelectionReader(params: ExecutionRunManagerStartParams): ExecutionRunAppliedParentSelectionReader | undefined {
    const callingRunId = params.intent === 'side_question' ? undefined : params.workerUpdateParentRunId;
    if (callingRunId) return () => readExecutionRunAppliedChildSelection(this.runs.get(callingRunId));
    const read = this.sessionInteractionHost?.readAppliedChildSelection;
    const { nativeRequester } = params;
    if (!read || nativeRequester === undefined || nativeRequester?.requester.accountId === this.runtimeAccountId) return read;
    // Somebody else's Run takes nothing its person has no right to: no account, and no model that needs an account, a connection or a Team.
    return async options => {
      const selection = await read(options);
      if (selection.status !== 'applied') return selection;
      const { modelSelection, teamCredentialModel } = selection;
      return teamCredentialModel || (modelSelection && isSessionModelRefSourceBound(modelSelection))
        ? { status: 'applied', backendTarget: selection.backendTarget, modelId: null, connectedServices: null }
        : { ...selection, connectedServices: null };
    };
  }

  private readStartLimits(runId: string): AgentStartCallerLimitsV1 {
    return readExecutionRunStartLimits(this.runs.get(runId), this.sessionInteractionHost?.session.getMetadataSnapshot());
  }

  /** The same facts the Run's own tools use, for a daemon that carries out a start for its Agent. */
  readAgentStartParent(runId: string): Readonly<{ selection: ExecutionRunAppliedParentSelection; limits: AgentStartCallerLimitsV1 }> | null {
    const run = this.runs.get(runId);
    return run ? { selection: readExecutionRunAppliedChildSelection(run), limits: this.readStartLimits(runId) } : null;
  }

  async readAppliedBackendTarget(sessionId: string): ReturnType<NonNullable<ExecutionRunHostBridgeContract['readAppliedBackendTarget']>> {
    const host = this.sessionInteractionHost;
    if (host?.session.sessionId !== sessionId) return { status: 'unavailable' };
    const applied = await host.readAppliedChildSelection?.({ waitForReady: true });
    if (applied?.status === 'applied') return { status: 'applied', backendTarget: readBackendTargetRefV2(applied.backendTarget) };
    return { status: 'unavailable', ...(applied?.failureCause ? { failureCause: applied.failureCause } : {}) };
  }

  async start(params: ExecutionRunIngressStartParams & Readonly<{ requestedBy?: ExecutionRunRequestedBy }>, startCaller?: ExecutionRunStartCaller): Promise<ExecutionRunStartResult> {
    const { actionRequestAttributionV1, requestedBy = actionRequestAttributionV1 ?? 'not_named', ...start } = params;
    return await this.startWithRetainedRuntime({ ...start, requestedBy }, undefined, undefined, startCaller);
  }

  /** The Run's store, created once; a start binds the store its launch already registered into. */
  private readRunTranscriptSecrets(runId: string, startStore?: Map<string, number>): Map<string, number> {
    let secrets = this.runTranscriptSecrets.get(runId);
    if (!secrets) {
      secrets = startStore ?? new Map<string, number>();
      this.runTranscriptSecrets.set(runId, secrets);
    }
    return secrets;
  }

  private async startWithRetainedRuntime(
    params: ExecutionRunRequestedStartParams,
    retained?: Readonly<{ runId: string; controller: ExecutionRunBackendController }>,
    capturedAccountSource?: Pick<ExecutionRunRuntimeCreateOptions, 'resolveAccountSettingsSnapshot'>,
    startCaller?: ExecutionRunStartCaller,
  ): Promise<ExecutionRunStartResult> {
    // The Run id exists only once Start allocates it; its launch registers into this store first.
    const secrets = retained ? this.readRunTranscriptSecrets(retained.runId) : new Map<string, number>();
    return await runInExecutionRunTranscriptSecretScope(secrets, () => (
      this.startInRunSecretScope(secrets, params, retained, capturedAccountSource, startCaller)));
  }

  private async startInRunSecretScope(
    secrets: Map<string, number>,
    requested: ExecutionRunRequestedStartParams,
    retained?: Readonly<{ runId: string; controller: ExecutionRunBackendController }>,
    capturedAccountSource?: Pick<ExecutionRunRuntimeCreateOptions, 'resolveAccountSettingsSnapshot'>,
    startCaller?: ExecutionRunStartCaller,
  ): Promise<ExecutionRunStartResult> {
    const { requestedBy, presetSecretReferences, ...ingress } = requested;
    const launchIngress = ingress.projectLaunchContext?.ingress;
    const workflow = launchIngress?.requesterSessionBootstrap;
    const heldRun = workflow?.credentials.heldWorkflowRun;
    let environments: Parameters<typeof selectRunStartEnvironmentV1>[0];
    let workflowPreset: RunStartEnvironmentV1['launchProfile'];
    if (ingress.sessionId === null && startCaller?.admittedWorkflowStepStart === EXECUTION_RUN_START_ACTION_ID_V1
      && workflow && heldRun && heldRun.runId === ingress.workflowRunId) {
      if (ingress.launchProfileId) workflowPreset = readWorkflowRunLaunchProfileV1(heldRun.birth, ingress.launchProfileId) ?? undefined;
      if (typeof heldRun.birth.signIns?.startEnvironments === 'string') {
        const installation = await readInstallationIdentityIfExists();
        if (!workflow.homeServerIdentityId || !installation || installation.installationId !== workflow.attribution.installationId) {
          throw markExecutionRunStartPreparationFailure(createExecutionRunCodedError('credential_scope_denied',
            'The Workflow start values are unavailable on this installation'), 'execution_run_profile_preparation_failed');
        }
        environments = await readHeldWorkflowStartEnvironments({
          sealedContent: heldRun.birth.signIns.startEnvironments, homeId: workflow.homeServerIdentityId,
          accountId: workflow.attribution.accountId, runId: heldRun.runId, installation,
        }).catch((error: unknown) => { throw markExecutionRunStartPreparationFailure(error, 'execution_run_profile_preparation_failed'); });
      }
    } else if (ingress.sessionId === null) {
      environments = readRequesterAccountActionContext(ingress.requesterExecutionAuthorization
        ?? readRunRequesterAuthorization(launchIngress))?.runSignIns?.startEnvironments;
    } else if (startCaller?.heldStartEnvironment) {
      environments = [startCaller.heldStartEnvironment];
    }
    const broughtEnvironment = selectRunStartEnvironmentV1(environments, {
      profileId: ingress.launchProfileId, secretReferenceOverlay: ingress.secretReferenceOverlay,
    });
    const broughtPreset = broughtEnvironment?.launchProfile ?? workflowPreset;
    const requester = resolveExecutionRunRequester(requestedBy);
    const request: ExecutionRunIngressStartParams = { ...ingress,
      ...(presetSecretReferences ? { secretReferenceOverlay: { v: 1, bindings: {
        ...Object.fromEntries(Object.entries(presetSecretReferences).map(([name, ref]) => [name, { ref }])),
        ...ingress.secretReferenceOverlay?.bindings } } } : {}), ...(requester ? { actionRequestAttributionV1: requester } : {}) };
    // It would answer with the Session's own Agent sign-in and conversation.
    if (isSideQuestionForAnotherAccount({ ...request, executionAuthorization: request.requesterExecutionAuthorization }, this.runtimeAccountId)) {
      throw markExecutionRunStartPreparationFailure(createExecutionRunCodedError(SIDE_QUESTION_RUNNER_UNAVAILABLE.errorCode,
        SIDE_QUESTION_RUNNER_UNAVAILABLE.error), 'execution_run_profile_preparation_failed');
    }
    if (request.intent === 'voice_agent') request.signal?.throwIfAborted();
    const accountSnapshotResolver = capturedAccountSource
      ? capturedAccountSource.resolveAccountSettingsSnapshot
      : this.bindInvocationAccountSettingsSnapshot(request.projectLaunchContext?.ingress);
    const captureAccount = !retained && request.sessionId === null ? accountSnapshotResolver?.captureForDetachedRun : undefined;
    let admittedAccount: Awaited<ReturnType<NonNullable<typeof captureAccount>>> | undefined;
    let daemonAdmission: Promise<void> | undefined;
    const admitStart = this.admitStart || captureAccount ? async () => {
      await (daemonAdmission ??= this.admitStart?.() ?? Promise.resolve());
      if (captureAccount) admittedAccount ??= await captureAccount(request.signal);
      return admittedAccount?.authorization;
    } : undefined;
    let params: ExecutionRunManagerStartParams;
    let recoveredRunId: string | undefined;
    const task = readExecutionRunBackgroundTaskIdV1(request);
    const usesBackgroundTaskRunner = task !== undefined && task !== 'memory_hints';
    if (!retained && usesBackgroundTaskRunner) {
      const requestId = request.actionRequestId?.trim();
      if (requestId) {
        const runId = deriveExecutionRunIdFromActionRequestId(requestId);
        await this.recoverRetainedRun(runId);
        recoveredRunId = runId;
        const existing = this.runs.get(runId);
        if (existing) {
          if (!this.isRunInRequestScope(existing, request.sessionId, request.requesterWorkAttributionV1)) {
            throw createExecutionRunCodedError('execution_run_not_found', 'The requested Run is unavailable.');
          }
          return projectExistingExecutionRunStartResult(existing);
        }
      }
      try {
        const authorization = await admitStart?.();
        params = await this.prepareBackgroundTaskStart(task, request, admittedAccount?.read ?? accountSnapshotResolver,
          request.requesterExecutionAuthorization ?? authorization, startCaller);
      } catch (error) {
        await admittedAccount?.release().catch(() => {});
        throw markExecutionRunStartPreparationFailure(error, 'execution_run_profile_preparation_failed');
      }
    } else {
      if (!request.backendTarget) throw createExecutionRunCodedError('target_unavailable', 'The Run requires an Agent target');
      params = { ...request, backendTarget: request.backendTarget };
    }
    if (retained) await this.recoverRetainedRun(retained.runId);
    this.ensurePermissionResponseTargetHandlerRegistered();
    const resolution = await this.resolveExecutionRunProfileCatalog(params.backendTarget, retained?.runId, false,
      params.runnerAgentTarget, params.nativeRequester, params.secretReferenceOverlay).catch(async (error: unknown) => {
      await admittedAccount?.release().catch(() => {});
      throw markExecutionRunStartPreparationFailure(error, 'execution_run_contribution_snapshot_unavailable');
    });
    let nativeSandbox: ExecutionRunRuntimeCreateOptions['nativeSandbox'] = params.nativeSandbox;
    const runtimeSnapshot = retained ? {
      createRuntime: () => {
        const controller = retained.controller;
        const custody = controller.delegatedTurn;
        if (!custody || !controller.runtimeId) throw createExecutionRunCodedError('execution_run_not_allowed', 'The retained reviewer is unavailable');
        return borrowExecutionRunRuntimeTurn(controller.backend, controller.runtimeId, () => (
          this.controllers.get(retained.runId) === controller && controller.delegatedTurn === custody && !controller.cancelled
        ), async () => {
          const authorized = await this.authorizeRunProviderEffect(retained.runId);
          if (!authorized.ok) throw createExecutionRunCodedError(authorized.errorCode, authorized.error);
        });
      },
      releaseOwner: async () => { await resolution.release?.(); },
    } : this.bindExecutionRunRuntimeSnapshot(captureAccount ? {
      ...resolution,
      releaseAccountSnapshot: async () => { await admittedAccount?.release(); },
    } : resolution, options => {
      const projectLaunchContext = bindRetainedRunProjectLaunch(params.projectLaunchContext, admittedAccount?.authorization);
      return this.createExecutionRunRuntime({ ...options, nativeSandbox,
        broughtPreset,
        ...(params.reviewVerification ? { reviewVerification: params.reviewVerification } : {}),
        resolveAccountSettingsSnapshot: admittedAccount?.read ?? accountSnapshotResolver,
        ...(params.projectSetupOperation && !projectLaunchContext?.forRunLifetime ? { projectSetupOperation: params.projectSetupOperation } : {}),
        ...(projectLaunchContext ? { projectLaunchContext } : {}) });
    });
    try {
      let connectedServicesDefaultWarning: ExecutionRunState['connectedServicesDefaultWarning'];
      if (params.intent === 'voice_agent') params.signal?.throwIfAborted();
      const roleSessionMetadata = this.sessionInteractionHost?.session.getMetadataSnapshot();
      // A Run may use what its Session's tool list and its own list both allow.
      if (params.sessionId !== null && roleSessionMetadata?.unlistedTools === 'deny') {
        params = limitAgentStartToCallerV1(params, 'execution_run', { callerLimits: { onlyTools: roleSessionMetadata.allowedTools ?? [] } });
      }
      if (!retained && !params.resumeHandle) {
        if (params.sessionId !== null) {
          if (params.approvalProfileId === undefined) params = { ...params,
            approvalProfileId: roleSessionMetadata?.approvalProfileId ?? null,
            approvalProfileTeamOrGroupDerived: roleSessionMetadata?.approvalProfileTeamOrGroupDerived === true,
          };
          nativeSandbox = roleSessionMetadata?.nativeSandbox;
        } else {
          const machineMetadata = this.readMachineMetadataSnapshot?.();
          const openedMachineMetadata = machineMetadata?.status === 'ready' ? machineMetadata.metadata : undefined;
          const agent = resolution.engineRegistry?.contributions.agentDefinitionsById
            .get(resolveExecutionRunRuntimeBackendId(params.backendTarget));
          const agentSandboxContext = {
            machineIsolation: readMachineIsolationV1(openedMachineMetadata),
            machineIsolationPolicy: readMachineIsolationPolicyV1(openedMachineMetadata ?? {}),
            nativeSandboxAvailable: readAgentNativeSandboxCapabilities(agent?.richDefinition?.definition)?.off === true,
          };
          const defaults = await resolveDetachedRunManagedDefaults(params, {
            machineId: this.machineId, agentSandbox: agentSandboxContext, engineRegistry: resolution.engineRegistry,
          }).catch((error: unknown) => {
            throw markExecutionRunStartPreparationFailure(error, 'execution_run_profile_preparation_failed');
          });
          connectedServicesDefaultWarning = defaults?.connectedServicesDefaultWarning;
          if (defaults) params = { ...params,
            childSelection: defaults.childSelection,
            approvalProfileId: defaults.approvalProfileId,
            approvalProfileTeamOrGroupDerived: params.approvalProfileId === undefined
              ? defaults.approvalProfileTeamOrGroupDerived : params.approvalProfileTeamOrGroupDerived === true,
            permissionMode: usesBackgroundTaskRunner ? params.permissionMode : defaults.permissionMode ?? params.permissionMode,
            connectedServices: defaults.connectedServices,
            ...(usesBackgroundTaskRunner ? {} : {
              teamCredentialModel: defaults.teamCredentialModel,
              modelSelection: defaults.modelSelection,
              modelId: defaults.modelSelection?.modelId,
            }),
          };
          const agentSandbox = defaults?.agentSandbox ?? resolveManagedAgentSandbox({
            ...agentSandboxContext, explicitAgentSandbox: params.nativeSandbox,
          });
          if (agentSandbox.availability?.status === 'unavailable') {
            throw markExecutionRunStartPreparationFailure(Object.assign(
              createExecutionRunCodedError('target_unavailable', 'Agent native sandbox is unavailable'), {
                details: { issues: [{ code: agentSandbox.availability.reason, path: ['configuration', 'nativeSandbox'] }] },
              }), 'execution_run_profile_preparation_failed');
          }
          nativeSandbox = agentSandbox.value;
        }
      }
      params = { ...params, nativeSandbox, roleSessionMetadata,
        ...(resolution.readNativeOfferedModel ? { readNativeOfferedModel: resolution.readNativeOfferedModel } : {}) };
      let summarySelection: ResolvedExecutionRunChildSelection | undefined;
      try {
        if (params.intent === 'scm_diff_summary' && params.sessionId !== null && !params.workflowRunId) {
          const input = ExecutionRunScmDiffSummaryInputV1Schema.parse(params.intentInput ?? {});
          const lifecycle = crewRowNamesOwnSelection(params) ? 'independent' : 'attached';
          const needsAppliedParent = executionRunChildSelectionNeedsAppliedParent({ ...params, lifecycle });
          const parent = needsAppliedParent
            ? await Promise.resolve().then(() => this.readAppliedParentSelectionReader(params)?.({
              waitForReady: true, ...(params.signal ? { signal: params.signal } : {}),
            }))
              .catch(() => ({ status: 'unavailable' as const })) ?? { status: 'unavailable' as const }
            : { status: 'unavailable' as const };
          if (parent.status === 'applied'
            && params.modelId === undefined && params.modelSelection === undefined && params.teamCredentialModel === undefined
            && params.childSelection === undefined && !params.profileId && params.connectedServices === undefined
            && !params.connectedServicesDefaultServiceIds?.length
            && !readExecutionRunAppliedParentModelId(parent) && input.modelSelector?.backendTargetKey
            && !areExecutionRunBackendTargetsEqual(input.modelSelector.backendTargetKey, params.backendTarget)) {
            // The SCM owner must admit another default Agent through the Action
            // gate; a profile input cannot change the already admitted target.
            throw createExecutionRunCodedError('execution_run_parent_selection_unavailable',
              EXECUTION_RUN_PARENT_SELECTION_UNAVAILABLE_MESSAGE);
          }
          const needsDefaultRoute = params.childSelection === 'agentDefault';
          const accountSettings = params.accountSettings ?? (needsDefaultRoute ? await this.resolveAccountSettings?.() : undefined);
          const selectionTarget = params.runnerAgentTarget ?? params.backendTarget;
          const agentDefaultSelection = needsDefaultRoute
            ? resolveExecutionRunAgentDefaultSelection({ backendTarget: selectionTarget, accountSettings }) : null;
          summarySelection = resolveExecutionRunChildSelection({
            backendTarget: selectionTarget, lifecycle, parent,
            ...(resolution.engineRegistry ? {
              agentCatalogEntry: resolution.engineRegistry.contributions.agentDefinitionsById
                .get(resolveExecutionRunRuntimeBackendId(selectionTarget))?.catalogEntry ?? null,
              providerRegistry: resolution.engineRegistry.contributions,
            } : {}),
            modelId: params.modelId, modelSelection: params.modelSelection,
            teamCredentialModel: params.teamCredentialModel, connectedServices: params.connectedServices,
            connectedServicesDefaultServiceIds: params.connectedServicesDefaultServiceIds,
            childSelection: params.childSelection, agentDefaultSelection,
          });
          const { selectionSource: _source, inheritedFromDifferentAgent: _differentAgent, ...selectionInputs } = summarySelection;
          params = { ...params, ...selectionInputs, ...(accountSettings ? { accountSettings } : {}) };
        }
      } catch (error) {
        throw markExecutionRunStartPreparationFailure(error, 'execution_run_profile_preparation_failed');
      }
      let reviewedFingerprint: Awaited<ReturnType<typeof readWorktreeChangeFingerprint>> | undefined;
      if (params.intent === 'review') {
        const intentInput = params.intentInput && typeof params.intentInput === 'object' && !Array.isArray(params.intentInput)
          ? params.intentInput as Readonly<Record<string, unknown>> : {};
        // Comparison selectors need the profile's captured source before deciding
        // whether pending worktree bytes are relevant. Ordinary mutable starts
        // can read preferences and their worktree concurrently.
        const [accountSettings, fingerprint] = await Promise.all([
          params.accountSettings ?? this.resolveAccountSettings?.(),
          typeof intentInput.comparisonId === 'string' ? undefined : readWorktreeChangeFingerprint(params.cwd ?? this.cwd),
        ]);
        reviewedFingerprint = fingerprint;
        params = { ...params, ...(accountSettings ? { accountSettings } : {}) };
      }
      let preparedParams = await prepareExecutionRunManagerStartParams(
        params,
        params.cwd ?? this.cwd,
        resolution.profileCatalog,
        {
          engineRegistry: resolution.engineRegistry,
          hasExplicitReviewRunnerBinding: Boolean(request.runnerAgentTarget || request.teamCredentialModel
            || (request.modelSelection && isSessionModelRefSourceBound(request.modelSelection))),
          readReplaySummaryCandidates: async () => {
            const authorization = params.requesterExecutionAuthorization ?? readRunRequesterAuthorization(params.projectLaunchContext?.ingress);
            const requesterAccountId = authorization?.binding.accountId
              ?? params.projectLaunchContext?.ingress?.machineAdmission?.actorAccountId ?? params.requesterWorkAttributionV1?.accountId;
            const operation = this.readRequesterSettingsOperation(authorization, accountSnapshotResolver, requesterAccountId);
            const settings = operation?.readSnapshot()?.settings;
            // Without the asking person's settings nothing is chosen for them; recent messages remain.
            if (!settings && requesterAccountId !== undefined && requesterAccountId !== this.runtimeAccountId) {
              return { candidates: [], unavailableAgents: [] };
            }
            return readLlmTaskRunnerCandidatesOnThisMachine({ credentials: params.promptCredentials,
              savedSecretOperationContext: operation, signal: params.signal }, settings);
          },
        },
      ).catch((error: unknown) => {
        throw markExecutionRunStartPreparationFailure(error, 'execution_run_profile_preparation_failed');
      });
      if (params.intent === 'review') {
        const input = preparedParams.intentInput && typeof preparedParams.intentInput === 'object' && !Array.isArray(preparedParams.intentInput)
          ? preparedParams.intentInput as Readonly<Record<string, unknown>> : {};
        const source = input.source && typeof input.source === 'object' && !Array.isArray(input.source)
          ? input.source as Readonly<Record<string, unknown>> : {};
        const immutable = typeof input.comparisonId === 'string'
          && (source.kind === 'commit' || source.kind === 'revisionRange' || source.kind === 'branch' || source.kind === 'pullRequest');
        const fingerprint = immutable ? undefined : reviewedFingerprint ?? await readWorktreeChangeFingerprint(params.cwd ?? this.cwd);
        preparedParams = { ...preparedParams, intentInput: { ...input,
          reviewedFingerprint: fingerprint?.kind === 'available' ? fingerprint.fingerprint : null } };
      }
      if (params.reviewNarration) {
        const input = preparedParams.intentInput && typeof preparedParams.intentInput === 'object' && !Array.isArray(preparedParams.intentInput)
          ? preparedParams.intentInput as Readonly<Record<string, unknown>> : {};
        preparedParams = { ...preparedParams, intentInput: { ...input, reviewNarration: params.reviewNarration } };
      }
      const notifyParentOnCompletion = preparedParams.notifyParentOnCompletion
        ?? resolveExecutionRunNotifyParentDefaultV1({
          runClass: preparedParams.runClass,
          accountDefault: preparedParams.accountSettings?.executionRunsNotifyParentOnCompletionDefault === true,
        });
      const { runReportPolicy: _callerReportPolicy, ...runParams } = preparedParams;
      preparedParams = { ...runParams, notifyParentOnCompletion,
        // Later inputs carry the Run's permission too, and a Run without any tool may not act by itself.
        ...(runParams.unlistedTools === 'deny' && !runParams.allowedTools?.length && runParams.permissionMode !== 'no_tools'
          ? { permissionMode: 'read_only' } : {}) };
      if (preparedParams.sessionId !== null && notifyParentOnCompletion) {
        if (!this.resolveRunReportPolicy) throw createExecutionRunCodedError('execution_run_not_allowed', 'Run report preferences are unavailable');
        // Always replace caller/profile fields with the current owning Account
        // choice. A failed fresh read cannot inherit a predecessor default.
        preparedParams = { ...preparedParams, runReportPolicy: FollowPolicyV1Schema.parse(await this.resolveRunReportPolicy(params.signal)) };
      }
      const { secretReferenceOverlay, requiredMachineSecretNames } = preparedParams;
      let runInteractionStore = preparedParams.getPermissionRequestStore?.() ?? null;
      const startsDetachedInput = preparedParams.sessionId === null
        && preparedParams.initialInput?.kind !== 'deferred_session_pending';
      if (startsDetachedInput && !preparedParams.workflowRunId) {
        const localInputId = preparedParams.localInputId ?? randomUUID();
        preparedParams = { ...preparedParams, localInputId };
      }
      const preparedProfile = resolveExecutionRunIntentProfileFromCatalog(resolution.profileCatalog,
        preparedParams.intent, preparedParams.profileId, preparedParams.profileSourceCustody);
      const finalizeStartParamsForRuntime: Parameters<typeof startExecutionRun>[0]['finalizeStartParamsForRuntime'] =
        preparedProfile.finalizeStartParams ? async (current, prepareRuntime, runId) => {
          const resolveMaxInputUnicodeCharacters = async () => {
            const runtime = prepareRuntime();
            let maxInputUnicodeCharacters = await runtime.prepareInputBudget?.();
            if (maxInputUnicodeCharacters !== undefined && current.sessionId !== null && runtime.interaction) {
              const sessionRunContext = this.readRetainedRunSessionPromptContext(runId);
              const provenance = buildTrustedHostSessionInputAdmissionV1(null).provenance;
              // The first generated input carries the Run context. Its exact
              // envelope bounds this same Run's multipart plan; later parts omit
              // that context and retain the same fixed host provenance.
              const reservation = readRetainedExecutionRunInputTextReservation({
                provenanceBlock: renderSessionInputContextBlockV1({ provenance }),
                ...(sessionRunContext ? { sessionRunContext } : {}) });
              maxInputUnicodeCharacters = Math.max(0, maxInputUnicodeCharacters - reservation);
            }
            return maxInputUnicodeCharacters;
          };
          const patch = await preparedProfile.finalizeStartParams?.({ sessionId: current.sessionId,
            request: omitExecutionRunRoleCompositionContext(current) as unknown as ExecutionRunStartRequest,
            cwd: current.cwd ?? this.cwd,
            resolveMaxInputUnicodeCharacters });
          return { ...current, ...patch };
        } : undefined;
      const started = await startExecutionRun({
        admitStart,
        runtimeAccountId: this.runtimeAccountId,
        requestedByOwner: requestedBy === 'account_owner',
        recoverRetainedRun: retained ? undefined : async runId => {
          if (runId !== recoveredRunId) await this.recoverRetainedRun(runId);
        },
        params: preparedParams,
        broughtPreset,
        ...(!workflow && broughtEnvironment && Object.keys(broughtEnvironment.values).length > 0
          ? { startEnvironment: { ...(broughtEnvironment.receipt ? { receipt: broughtEnvironment.receipt } : {}),
              names: Object.keys(broughtEnvironment.values) } } : {}),
        resolveSideQuestionNativeFork: (current, parent, callbacks) => {
          if (parent?.status !== 'applied' || !current.sessionId) return;
          const metadata = this.sessionInteractionHost?.session.getMetadataSnapshot();
          if (!metadata?.path) return;
          const agentId = resolveExecutionRunRuntimeBackendId(current.runnerAgentTarget ?? current.backendTarget);
          const parentAgentId = resolveExecutionRunRuntimeBackendId(readBackendTargetRefV2(parent.backendTarget));
          const definition = resolution.engineRegistry?.contributions.agentDefinitionsById.get(agentId)?.richDefinition?.definition;
          const verdict = evaluateNativeForkEligibility({
            agentId: parentAgentId, metadata, forkPoint: { type: 'latest' },
            sessionCapabilities: readAgentSessionCapabilities(definition),
            run: {
              parent: { agentId: parentAgentId, connectedServices: parent.connectedServices },
              child: { agentId, connectedServices: current.connectedServices },
              workspaceMatches: (current.cwd ?? this.cwd) === metadata.path,
              usesProviderModel: usesExecutionRunProviderModel(parent) || usesExecutionRunProviderModel(current),
            },
          });
          if (verdict.strategy !== 'native') return;
          const providerSessionId = readProviderSessionIdSessionState(metadata).value;
          if (providerSessionId) return {
            source: { sessionId: current.sessionId, providerSessionId, cwd: metadata.path },
            runtimeDescriptorV1: readRuntimeDescriptorV1FromMetadata(metadata) ?? undefined,
            ...callbacks,
          };
          return undefined;
        },
        resolveSideQuestionReplaySeed: async (current, authorization) => {
          const replay = current.replay;
          if (replay?.kind !== 'side_question.v1') return;
          const sessionId = current.sessionId ?? replay.sessionId;
          if (!sessionId) return;
          const requester = readRequesterAccountActionTransportContext(authorization);
          if (!requester) throw createExecutionRunCodedError('requester_account_context_unavailable', 'Side question context requires the asking Account');
          const requesterSettings = this.readRequesterSettingsOperation(authorization, accountSnapshotResolver);
          const settings = replay.strategy === 'summary_plus_recent' ? requesterSettings?.readSnapshot()?.settings : undefined;
          const summaryRunner = settings?.sessionReplaySummaryRunnerV1;
          const cwd = current.cwd ?? this.cwd;
          const agentId = resolveExecutionRunRuntimeBackendId(current.runnerAgentTarget ?? current.backendTarget);
          // Only a Run inside the Session is handed the tool that reads it.
          const renderInvocation = current.sessionId && replay.transcriptAccess && current.permissionMode === 'read_only'
            ? buildSessionTranscriptRetrievalInvocation({
                agentId,
                agentCatalogEntry: resolution.engineRegistry?.contributions.agentDefinitionsById.get(agentId)?.catalogEntry ?? null,
                sessionId,
                directory: cwd,
              })
            : null;
          const { resolveReplaySeedDraft } = await import('@/session/replay/resolveReplaySeedDraft');
          const seeded = await runWithServerHttpBaseUrl(requester.serverHttpBaseUrl, () => resolveReplaySeedDraft({
            credentials: requester.credentials,
            resolveAuthorizationHeaders: () => ({ Authorization: `Bearer ${requester.credentials.token}` }),
            cwd,
            source: { kind: 'side_question', sessionId },
            strategy: replay.strategy,
            maxSeedChars: replay.maxSeedChars,
            recentMessagesCount: null,
            candidateLimit: configuration.replaySeedCandidateLimit,
            summaryRunner,
            ...(summaryRunner && settings && requesterSettings ? {
              summaryExecution: {
                credentials: requester.credentials,
                signal: current.signal,
                deps: {
                  readCandidates: () => readLlmTaskRunnerCandidatesOnThisMachine({
                    credentials: requester.credentials,
                    savedSecretOperationContext: requesterSettings,
                    signal: current.signal,
                  }, settings),
                  executeStart: async (input, context) => {
                    // The summary is a bounded child of the admitted ask on this host.
                    const { createExecutionRunRpcActionExecutor } = await import('@/rpc/handlers/executionRuns/dispatchExecutionRunRpcAction');
                    const { resolveExecutionRunPolicy } = await import('@/agent/executionRuns/policy/executionRunPolicy');
                    const outsideSession = current.sessionId === null;
                    return await createExecutionRunRpcActionExecutor({
                      manager: this,
                      policy: resolveExecutionRunPolicy(),
                      isExecutionRunsEnabled: () => true,
                      context: {
                        // Another person's Session gets no summary Run either.
                        sessionId: current.sessionId, cwd, ...(this.machineId ? { machineId: this.machineId } : {}),
                        serverId: authorization?.binding.serverIdentityId,
                        serverUrl: requester.serverHttpBaseUrl,
                        runtimeAccountId: this.runtimeAccountId,
                        attachedRequesterAuthorization: authorization,
                        ...(outsideSession && current.projectLaunchContext
                          ? { resolveProjectLaunchContext: async () => current.projectLaunchContext ?? null } : {}),
                        resolveAccountSettings: () => settings,
                      },
                    }).execute('execution.run.start', outsideSession ? { ...input, sessionId: null } : input,
                      outsideSession ? { ...context, defaultSessionId: undefined, callerInputAuthorization: authorization,
                        externalActionExecutionAuthorization: authorization, externalActionContinuation: true } : context);
                  },
                },
              },
            } : {}),
            ...(renderInvocation ? { retrieval: { sessionId, renderInvocation } } : {}),
          }));
          if (seeded.status === 'seeded') return seeded.seedDraft;
          if (seeded.status === 'no_source_dialog') return;
          const reason = seeded.status === 'unavailable' ? seeded.reason ?? seeded.status : seeded.status;
          throw Object.assign(createExecutionRunCodedError('execution_run_context_unavailable', reason), {
            details: { reason },
          });
        },
        ...(finalizeStartParamsForRuntime ? { finalizeStartParamsForRuntime } : {}),
        resolveAccountSettingsSnapshot: accountSnapshotResolver,
        childSelectionContext: {
          lifecycle: preparedParams.sessionId === null || preparedParams.workflowRunId
            || crewRowNamesOwnSelection(preparedParams) || usesBackgroundTaskRunner ? 'independent' : 'attached',
          readAppliedParentSelection: this.readAppliedParentSelectionReader(preparedParams),
          ...(summarySelection ? { resolvedSelection: summarySelection } : {}),
        },
        profileCatalog: resolution.profileCatalog,
        ...(resolution.engineRegistry
          ? { contributions: resolution.engineRegistry.contributions }
          : {}),
        parentProvider: this.parentProvider,
        sendAcp: this.sendAcp,
        streamedTranscriptSession: this.streamedTranscriptSession,
        createRuntime: runtimeSnapshot.createRuntime,
        ...(broughtEnvironment || secretReferenceOverlay || requiredMachineSecretNames?.length
          ? {
              admitSecretReferenceOverlay: async () => {
                if (broughtEnvironment) {
                  assertRequiredMachineSecrets(requiredMachineSecretNames ?? [], broughtEnvironment.values);
                  return broughtEnvironment.values;
                }
                assertRequiredMachineSecrets(requiredMachineSecretNames ?? [], resolveExecutionRunLaunchAuthority({
                  run: { ...preparedParams, executionAuthorization: preparedParams.requesterExecutionAuthorization },
                  launch: preparedParams.projectLaunchContext, installedAccountId: this.runtimeAccountId,
                }) === 'installed_account' ? sessionProcessEnvironment() : undefined);
                if (!secretReferenceOverlay) return {};
                let snapshot: ActiveAccountSettingsSnapshot | null;
                try {
                  snapshot = await accountSnapshotResolver?.({
                    secretReferenceOverlay,
                  }) ?? null;
                } catch (error) {
                  if (error instanceof SavedSecretOperationAdmissionError) {
                    attachLaunchSecretReferenceOverlayProviderError(error);
                  }
                  throw error;
                }
                if (!snapshot) {
                  throw attachLaunchSecretReferenceOverlayProviderError(
                    new LaunchSecretReferenceOverlayError('reference_unavailable', 'launch'),
                  );
                }
                try {
                  const operationContext = accountSnapshotResolver?.readOperationContext?.() ?? undefined;
                  return resolveSecretReferenceOverlayEnvironment({
                    savedSecretMaterializer: createSavedSecretMaterializerFromSnapshotV1(snapshot, { operationContext }),
                    accountSettings: snapshot.settings,
                    settingsSecretsReadKeys: snapshot.settingsSecretsReadKeys,
                    ...(snapshot.savedSecretResources
                      ? { savedSecretResources: snapshot.savedSecretResources }
                      : {}),
                    secretReferenceOverlay,
                  });
                } catch (error) {
                  if (error instanceof LaunchSecretReferenceOverlayError) {
                    attachLaunchSecretReferenceOverlayProviderError(error);
                  }
                  throw error;
                }
              },
            }
          : {}),
        getNowMs: this.getNowMs,
        budgetRegistry: this.budgetRegistry,
        getPermissionRequestStore: this.resolvePermissionRequestStore.bind(this),
        runs: this.runs,
        controllers: this.controllers,
        enqueueMarkerWrite: this.enqueueMarkerWrite.bind(this),
        writeActivityMarker: this.writeActivityMarker.bind(this),
        finishRun: this.finishRun.bind(this),
        executeBoundedRun: (args) => this.executeBoundedRun(args, resolution.profileCatalog),
        send: (runId, { actionRequestAttributionV1, ...sendParams }) => {
          this.readRunTranscriptSecrets(runId, secrets);
          return this.takeTurn(runId, {
            ...sendParams,
            requestedBy: actionRequestAttributionV1 ?? 'not_named',
            ...(runInteractionStore ? { permissionRequestStore: runInteractionStore } : {}),
          });
        },
        ...(this.sessionInteractionHost?.session.enqueueSessionUserMessageWithDisposition
          ? {
              enqueueRetainedRunInitialInput: async ({ runId, text, localId, requestedAction }) => {
                return await this.sessionInteractionHost!.session.enqueueSessionUserMessageWithDisposition!({
                  text,
                  localId,
                  inputAdmission: this.buildRunInputAdmission(runId),
                  recipient: { kind: 'execution_run', runId },
                  startsExecutionRun: true,
                  requestedAction,
                });
              },
            }
          : {}),
        voiceAgentManager: this.voiceAgentManager,
        onPublicStateUpdated: this.emitPublicStateUpdated.bind(this),
        attachRetainedRunSessionInput: (attachParams) => this.attachRetainedRunSessionInput(attachParams),
        registerRunOccurrence: (occurrenceParams) => {
          const { controller } = occurrenceParams;
          if (startsDetachedInput && controller.kind === 'backend' && !preparedParams.workflowRunId) {
            runInteractionStore ??= createStandaloneExecutionRunPermissionStore(occurrenceParams.runId);
            controller.standalonePermissionRequestStore = runInteractionStore;
          }
          // Detached input custody must be ready before provisioning can send
          // the first prompt. Attached Runs use the Session-owned dispatcher.
          if (startsDetachedInput && controller.kind === 'backend' && runInteractionStore && preparedParams.localInputId
            && (preparedParams.runClass === 'bounded' || controller.initialInputPending)) {
            this.bindDetachedPermissionInput(controller, preparedParams.localInputId, runInteractionStore);
          }
          this.readRunTranscriptSecrets(occurrenceParams.runId, secrets);
          return this.registerRunOccurrence(occurrenceParams);
        },
      });
      const startedRun = connectedServicesDefaultWarning ? this.runs.get(started.runId) : undefined;
      if (startedRun) this.runs.set(startedRun.runId, { ...startedRun, connectedServicesDefaultWarning });
      this.readRunTranscriptSecrets(started.runId, secrets);
      const startedController = this.controllers.get(started.runId);
      if (startedController) {
        startedController.readNativeOfferedModel = resolution.readNativeOfferedModel;
        startedController.nativeModelRegistry = resolution.nativeModelRegistry;
      }
      if (preparedParams.intent !== 'voice_agent') this.emitPublicStateUpdated(started.runId);
      await this.emitLifecycleHookEvent({
        eventId: 'executionRun.started',
        runId: started.runId,
        payload: {
          sessionId: preparedParams.sessionId,
          runId: started.runId,
          intent: preparedParams.intent,
          runtimeTargetKeys: [buildBackendTargetKey(preparedParams.backendTarget)],
          runClass: preparedParams.runClass,
          ioMode: preparedParams.ioMode,
          retentionPolicy: preparedParams.retentionPolicy,
          permissionMode: preparedParams.permissionMode,
        },
      });
      return started;
    } finally {
      await runtimeSnapshot.releaseOwner();
    }
  }

  private resolveBoundedTimeoutMs(params: ExecutionRunManagerStartParams): number | null {
    if (typeof params.boundedTimeoutMs === 'number' && Number.isFinite(params.boundedTimeoutMs) && params.boundedTimeoutMs >= 1) {
      return Math.floor(params.boundedTimeoutMs);
    }
    return this.boundedTimeoutMs;
  }

  private async authorizeRunProviderEffect(runId: string): Promise<
    { ok: true } | { ok: false; errorCode: string; error: string }
  > {
    const run = this.runs.get(runId);
    const controller = this.controllers.get(runId) ?? null;
    const canAcceptInput = (candidate: ExecutionRunState | undefined): boolean => Boolean(candidate
      && resolveExecutionRunLifecycle(candidate, controller, 'input').projection.state === 'current');
    const unavailable = () => ({ ok: false as const, errorCode: 'execution_run_not_allowed', error: 'Run is unavailable for new input' });
    if (!run || !canAcceptInput(run)) {
      return unavailable();
    }
    const registration = run.launch?.connectedServicesRegistration;
    if (!registration) return { ok: true };
    const checker = this.checkConnectedServicesGenerationCurrent;
    if (checker) {
      let generationCurrent = true;
      try {
        generationCurrent = (await checker({ runId, registration,
          ...(controller?.kind === 'backend' ? { signal: controller.backend.getRuntimeLifetimeSignal() } : {}),
        })).current;
      } catch {
        // Only a known change refuses: a message is not lost because nobody could be asked.
      }
      const current = this.runs.get(runId);
      if (current === run && current.launch?.connectedServicesRegistration === registration
        && this.controllers.get(runId) === controller) {
        if (!canAcceptInput(current)) return unavailable();
        if (generationCurrent) return { ok: true };
      }
    }
    return {
      ok: false,
      errorCode: EXECUTION_RUN_ACCOUNTS_CHANGED,
      error: 'Connected-service credentials changed. Restart or resume this execution run before sending.',
    };
  }

  private async executeBoundedRun(args: {
    runId: string;
    callId: string;
    sidechainId: string;
    startedAtMs: number;
    params: ExecutionRunManagerStartParams;
    initialSenderLimits?: ExecutionRunNativeInputContext['senderLimits'];
    initialInputAdmission?: Readonly<{
      resolve: () => void;
      reject: (error: Error) => void;
    }>;
  }, profileCatalog = this.executionRunProfileCatalog): Promise<void> {
    const { runId, sidechainId } = args;
    const controller = this.controllers.get(runId);
    const session = this.sessionInteractionHost?.session;
    const publishInputReply: Parameters<typeof executeBoundedBackendRun>[0]['publishInputReply'] =
      controller?.kind === 'backend' && session && this.runs.get(runId)?.sessionId === session.sessionId
      ? async ({ turnId, finishedAtMs, result }) => {
          const inputTurn = controller.lastInputTurn;
          if (inputTurn?.turnId !== turnId) return;
          if (result.kind === 'failed' || result.kind === 'cancelled' || result.kind === 'terminal_no_result') {
            await awaitHomeUntilExecutionRunEnds(controller, fulfillExecutionRunInputReply({ session, turnId, inputIds: inputTurn.inputIds,
              outcome: result, isCurrent: () => !this.isRunControllerReplaced(runId, controller) }));
            return;
          }
          if (result.kind === 'streamed') {
            controller.lastInputTurn = { ...inputTurn, committedResultLocalId: result.localId,
              ...(result.awaitsHome ? { resultAwaitsHome: true } : {}) };
          } else {
            await this.commitRunCompletionMessage({ runId, controller, provider: this.parentProvider,
              body: { type: 'message', message: result.text, sidechainId }, meta: { ...result.meta, runtimeTurnId: turnId }, finishedAtMs });
          }
          await this.commitRunCompletionMarker(runId, controller, turnId, finishedAtMs);
        }
      : undefined;
    // No caller waits for this. The Run already holds its ending; an error nobody takes would end the whole Session.
    await executeBoundedBackendRun({
      ...(publishInputReply ? { publishInputReply } : {}),
      ...(controller?.kind === 'backend'
        ? { attachFollowUpInput: () => this.attachBoundedRunSessionInput(runId, controller, true) } : {}),
      ...args,
      profileCatalog,
      controllers: this.controllers,
      runs: this.runs,
      installedAccountId: this.runtimeAccountId,
      sendAcp: this.sendAcp,
      parentProvider: this.parentProvider,
      getNowMs: this.getNowMs,
      boundedTimeoutMs: this.resolveBoundedTimeoutMs(args.params),
      finishRun: this.finishRun.bind(this),
      onPublicStateUpdated: this.emitPublicStateUpdated.bind(this),
    }).catch((error: unknown) => {
      logger.warn('[EXECUTION RUN] An ended background Run could not store everything', { runId, code: projectExecutionRunError(error, { runId }).code });
    });
  }

  async send(
    runId: string,
    params: ExecutionRunTurnInput & Readonly<{ requestedBy?: ExecutionRunRequestedBy }>,
  ): ReturnType<typeof sendBackendLongLivedRun> {
    return await this.takeTurn(runId, { ...params, requestedBy: params.requestedBy ?? 'not_named' });
  }

  private async takeTurn(
    runId: string,
    params: RequestedTurnInput,
  ): ReturnType<typeof sendBackendLongLivedRun> {
    // Every turn of a Run masks with the secrets its own launches registered (detached: in the daemon).
    return await runInExecutionRunTranscriptSecretScope(this.readRunTranscriptSecrets(runId), () => this.sendInRunSecretScope(runId, params));
  }

  private async sendInRunSecretScope(
    runId: string,
    input: RequestedTurnInput,
  ): ReturnType<typeof sendBackendLongLivedRun> {
    if (!input.admittedRun) await this.recoverRetainedRun(runId);
    const { requestedBy, ...turn } = input;
    const requester = resolveExecutionRunRequester(requestedBy,
      this.runs.get(runId)?.launch?.actionRequestAttributionV1, this.runtimeAccountId);
    let params: ExecutionRunTurnInput & Pick<ExecutionRunManagerStartParams, 'actionRequestAttributionV1'> = {
      ...turn, ...(requester ? { actionRequestAttributionV1: requester } : {}) };
    this.ensurePermissionResponseTargetHandlerRegistered();
    const run = this.runs.get(runId) ?? null;
    if (!run || (params.admittedRun && run !== params.admittedRun)) {
      return { ok: false, errorCode: 'execution_run_not_found', error: 'Not found' };
    }
    if (isSideQuestionForAnotherAccount(run, this.runtimeAccountId)) return { ok: false, ...SIDE_QUESTION_RUNNER_UNAVAILABLE };
    const accountSnapshotResolver = this.bindInvocationAccountSettingsSnapshot(params.projectLaunchContext?.ingress);
    if (params.pendingInput && (run.sessionId === null || run.runClass !== 'bounded'
      || run.status !== 'failed' || params.resume !== true)) {
      return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Explicit recovery requires a failed Session-owned bounded Run' };
    }
    if (run.sessionId === null) {
      const authority = resolveExecutionRunInputAuthority({ permissionMode: run.permissionMode,
        ...(Object.hasOwn(params, 'causalPermissionAuthority') ? { causalPermissionAuthority: params.causalPermissionAuthority } : {}),
        ...(params.effectiveCallerPermissionMode !== undefined ? { effectiveCallerPermissionMode: params.effectiveCallerPermissionMode } : {}),
      });
      if (!authority.ok) return authority;
      params = { ...params, causalPermissionAuthority: authority.causalPermissionAuthority,
        effectiveCallerPermissionMode: authority.effectiveCallerPermissionMode };
    } else if (!params.pendingInput && !params.causalPermissionAuthority && params.effectiveCallerPermissionMode === undefined) {
      // A direct send that names no limits works under the Run's own permission, like its start.
      // With none, the Agent could ask nobody and its first question would stop the turn.
      params = { ...params, causalPermissionAuthority: readExecutionRunWorkAuthority(run, undefined) };
    }
    const receipt = run.launch?.startEnvironment?.receipt;
    const startEnvironment = params.resume === true && receipt && params.startEnvironment?.receipt === receipt
      ? params.startEnvironment : undefined;
    const incumbent = this.controllers.get(runId);
    if (incumbent?.kind === 'backend' && incumbent.delegatedTurn) {
      return { ok: false, errorCode: 'execution_run_busy', error: 'Run is busy' };
    }
    if ((params.permissionRequestStore || params.workflowObservationSink) && !params.localInputId?.trim()) {
      return {
        ok: false,
        errorCode: 'execution_run_invalid_action_input',
        error: 'A detached invocation binding requires an exact local input id',
      };
    }
    const turnInteraction = run.sessionId === null
      ? {
          permissionRequestStore: params.permissionRequestStore,
          handlePermissionResponseTarget: (dispatch: AgentStateResponseTargetDispatch) => (
            this.handleExecutionRunPermissionResponseTargetDispatch(dispatch)
          ),
        }
      : {};

    let result: Awaited<ReturnType<typeof sendBackendLongLivedRun>>;

    if (params.resume === true && run.runClass === 'bounded') {
      const localInputId = params.localInputId;
      const inputTurns = this.projectInputTurns(run, this.controllers.get(runId));
      if (localInputId && [inputTurns?.current, inputTurns?.last].some(turn => turn?.inputIds.includes(localInputId))) {
        return { ok: false, errorCode: 'execution_run_invalid_action_input',
          error: 'This input is already retained; bounded recovery requires a fresh localInputId' };
      }
      const lifecycle = resolveExecutionRunLifecycle(run, this.controllers.get(runId) ?? null);
      if (lifecycle.projection.state === 'recoverable_with_input') {
        const ensured = await this.ensure(runId, {
          resume: true,
          inputFollowsResume: true,
          boundedTurnFollows: true,
          admittedRun: run,
          ...(startEnvironment ? { startEnvironment } : {}),
          resolveAccountSettingsSnapshot: accountSnapshotResolver,
          ...(params.projectLaunchContext ? { projectLaunchContext: params.projectLaunchContext } : {}),
          ...(params.causalPermissionAuthority
            ? { causalPermissionAuthority: params.causalPermissionAuthority }
            : {}),
          ...(params.actionRequestAttributionV1 ? { actionRequestAttributionV1: params.actionRequestAttributionV1 } : {}),
        });
        if (!ensured.ok) return ensured;

        const resumedRun = this.runs.get(runId);
        if (!resumedRun || resumedRun.status !== 'running') {
          return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
        }
        const controller = this.controllers.get(runId);
        const resumedInputId = localInputId ?? (resumedRun.sessionId === null ? randomUUID() : undefined);
        if (resumedRun.sessionId === null && controller?.kind === 'backend' && resumedInputId) {
          this.bindDetachedPermissionInput(controller, resumedInputId,
            params.permissionRequestStore ?? createStandaloneExecutionRunPermissionStore(runId));
        }
        if (params.pendingInput) {
          if (controller?.kind !== 'backend') {
            return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Run is unavailable' };
          }
          controller.pendingInputAcceptance = params.pendingInput.acceptance;
          const pendingInput = params.pendingInput;
          const signal = controller.backend.getRuntimeLifetimeSignal();
          let unsubscribe: (() => void) | undefined;
          const release = () => { unsubscribe?.(); signal.removeEventListener('abort', release); };
          unsubscribe = controller.backend.subscribeProviderInputOutcomes?.(outcome => {
            if (outcome.localId !== params.localInputId) return;
            pendingInput.observe(outcome);
            if (isSessionProviderInputOutcomeTerminal(outcome)) release();
          });
          signal.addEventListener('abort', release, { once: true });
          if (signal.aborted) release();
        }
        const resumeOptions = resolveExecutionRunResumeBackendOptions({ run: resumedRun });
        let resolveAdmission!: () => void;
        let rejectAdmission!: (error: Error) => void;
        const admission = new Promise<void>((resolve, reject) => {
          resolveAdmission = resolve;
          rejectAdmission = reject;
        });
        void this.executeBoundedRun({
          runId,
          callId: resumedRun.callId,
          sidechainId: resumedRun.sidechainId,
          startedAtMs: resumedRun.startedAtMs,
          params: {
            sessionId: resumedRun.sessionId,
            intent: resumedRun.intent,
            backendTarget: resumedRun.backendTarget,
            accountSettings: resumedRun.runtimeSettings?.accountSettings ?? null,
            instructions: params.message,
            ...(resumeOptions.start?.intentInput !== undefined
              ? { intentInput: resumeOptions.start.intentInput }
              : {}),
            ...(resumedInputId ? { localInputId: resumedInputId } : {}),
            ...(params.resultContract ? { resultContract: params.resultContract } : {}),
            ...(params.structuredInput ? { structuredInput: params.structuredInput } : {}),
            ...(params.workflowObservationSink
              ? { workflowObservationSink: params.workflowObservationSink }
              : {}),
            ...(resumeOptions.start?.cwd ? { cwd: resumeOptions.start.cwd } : {}),
            ...(resumeOptions.start?.capabilitySelection ? { capabilitySelection: resumeOptions.start.capabilitySelection } : {}),
            ...(resumedRun.display ? { display: resumedRun.display } : {}),
            ...(resumedRun.launch?.launchOrigin ? { launchOrigin: resumedRun.launch.launchOrigin } : {}),
            ...(resumeOptions.modelId ? { modelId: resumeOptions.modelId } : {}),
            ...(resumeOptions.modelSelection ? { modelSelection: resumeOptions.modelSelection } : {}),
            ...(resumeOptions.runnerAgentTarget ? { runnerAgentTarget: resumeOptions.runnerAgentTarget } : {}),
            ...(resumeOptions.teamCredentialModel ? { teamCredentialModel: resumeOptions.teamCredentialModel } : {}),
            ...(resumeOptions.sessionConfigOptionOverrides
              ? { sessionConfigOptionOverrides: resumeOptions.sessionConfigOptionOverrides }
              : {}),
            ...(resumeOptions.connectedServices !== undefined
              ? { connectedServices: resumeOptions.connectedServices }
              : {}),
            ...(params.causalPermissionAuthority
              ? { causalPermissionAuthority: params.causalPermissionAuthority }
              : {}),
            ...(params.actionRequestAttributionV1 ? { actionRequestAttributionV1: params.actionRequestAttributionV1 } : {}),
            permissionMode: resumedRun.permissionMode,
            workspaceWrites: resumeOptions.workspaceWrites,
            retentionPolicy: resumedRun.retentionPolicy,
            runClass: resumedRun.runClass,
            ioMode: resumedRun.ioMode,
            ...(resumedRun.notifyParentOnCompletion === true ? { notifyParentOnCompletion: true } : {}),
            runReportPolicy: resumedRun.runReportPolicy ?? { preset: 'important' },
            ...(resumeOptions.start?.profileId ? { profileId: resumeOptions.start.profileId } : {}),
            ...(resumedRun.profileSourceCustody ? { profileSourceCustody: resumedRun.profileSourceCustody } : {}),
            resumeHandle: resumedRun.resumeHandle,
          },
          initialSenderLimits: params.pendingInput?.senderLimits,
          initialInputAdmission: {
            resolve: resolveAdmission,
            reject: rejectAdmission,
          },
        }, this.readRunProfileCatalog(runId));
        try {
          await admission;
        } catch (error) {
          const failure = projectExecutionRunError(error, {
            runId, requestId: params.actionRequestId ?? params.actionRequestAttributionV1?.requestRef,
          });
          return { ok: false, errorCode: failure.code, error: failure.message,
            ...(failure.failureCause ? { failureCause: failure.failureCause } : {}) };
        }
        await this.emitLifecycleHookEvent({
          eventId: 'executionRun.messageSent',
          runId,
          payload: {
            sessionId: run.sessionId,
            runId,
            message: params.message,
            resume: true,
          },
        });
        return { ok: true };
      }
    }

    if (params.resume === true && run.runClass !== 'bounded') {
      // Long-lived recovery remains centralized in the retained sender. Bounded
      // recovery above couples controller creation to its terminalizing input.
      const resolution = await this.resolveExecutionRunProfileCatalog(run.backendTarget, runId, true);
      const runtimeSnapshot = this.bindExecutionRunRuntimeSnapshot(
        resolution,
        (opts) => this.createResumeExecutionRunRuntime({ ...opts,
          resolveAccountSettingsSnapshot: accountSnapshotResolver,
          ...(startEnvironment ? { startEnvironment } : {}),
          ...(params.projectLaunchContext ? { projectLaunchContext: params.projectLaunchContext } : {}) }),
      );
      try {
        result = await sendBackendLongLivedRun({
          runId,
          reviewComments: this.reviewComments,
          params,
          runs: this.runs,
          controllers: this.controllers,
          budgetRegistry: this.budgetRegistry,
          createRuntime: runtimeSnapshot.createRuntime,
          maxTurns: this.maxTurns,
          getNowMs: this.getNowMs,
          finishRun: this.finishRun.bind(this),
          sendAcp: this.sendAcp,
          parentProvider: this.parentProvider,
          streamedTranscriptSession: this.streamedTranscriptSession,
          getPermissionRequestStore: this.resolvePermissionRequestStore.bind(this),
          writeActivityMarker: this.writeActivityMarker.bind(this),
          onPublicStateUpdated: this.emitPublicStateUpdated.bind(this),
          profileCatalog: resolution.profileCatalog,
          readNativeOfferedModel: resolution.readNativeOfferedModel,
          nativeModelRegistry: resolution.nativeModelRegistry,
          authorizeProviderEffect: () => this.authorizeRunProviderEffect(runId),
          ...turnInteraction,
        });
        if (result.ok) {
          await this.emitLifecycleHookEvent({
            eventId: 'executionRun.messageSent',
            runId,
            payload: {
              sessionId: run.sessionId,
              runId,
              message: params.message,
              resume: true,
            },
          });
        }
        return result;
      } finally {
        await runtimeSnapshot.releaseOwner();
      }
    }

    if (run.runClass === 'bounded') {
      const ctrl = this.controllers.get(runId) ?? null;
      if (!ctrl || ctrl.kind !== 'backend' || !ctrl.runtimeId) {
        return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
      }
      if (ctrl.cancelled) return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
      if (!ctrl.turnInFlight) return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not in flight' };
      const exactRefusal = readExactInFlightRunInputRefusal(params);
      if (exactRefusal) return exactRefusal;
      if (
        ctrl.turnCancelReason === 'outcome_unknown'
        && ctrl.turnCancelEpoch === ctrl.turnEpoch
      ) {
        return { ok: false, errorCode: 'execution_run_busy', error: 'Run is busy' };
      }

      const delivery = normalizeExecutionRunSendDelivery(params.delivery);
      if (params.signal?.aborted) {
        return { ok: false, errorCode: 'cancelled', error: 'Execution run send cancelled' };
      }
      // enqueue: bounded runner will implement delivery semantics while the turn is running
      result = await new Promise((resolve) => {
        let settled = false;
        let onAbort: (() => void) | null = null;
        const finish = (result: Awaited<ReturnType<typeof sendBackendLongLivedRun>>) => {
          if (settled) return;
          settled = true;
          if (onAbort) params.signal?.removeEventListener('abort', onAbort);
          resolve(result);
        };
        const queuedMessage = {
          message: params.message,
          ...(params.structuredInput ? { structuredInput: params.structuredInput } : {}),
          delivery,
          ...(params.causalPermissionAuthority
            ? { causalPermissionAuthority: params.causalPermissionAuthority }
            : {}),
          ...(params.actionRequestAttributionV1 ? { actionRequestAttributionV1: params.actionRequestAttributionV1 } : {}),
          ...(params.effectiveCallerPermissionMode !== undefined
            ? { effectiveCallerPermissionMode: params.effectiveCallerPermissionMode } : {}),
          authorizeProviderEffect: async () => {
            const admission = await this.authorizeRunProviderEffect(runId);
            if (!admission.ok) {
              throw createExecutionRunCodedError(
                admission.errorCode ?? 'execution_run_connected_service_generation_refresh_required',
                admission.error ?? 'Connected-service credentials changed. Restart or resume this execution run before sending.',
              );
            }
          },
          resolve: () => finish({ ok: true }),
          reject: (error: Error) => {
            const failure = projectExecutionRunError(error, {
              runId, requestId: params.actionRequestId ?? params.actionRequestAttributionV1?.requestRef,
            });
            finish({ ok: false, errorCode: failure.code, error: failure.message,
              ...(failure.failureCause ? { failureCause: failure.failureCause } : {}) });
          },
        } as const;
        onAbort = () => {
          const index = ctrl.admittedLiveInterventions.indexOf(queuedMessage);
          if (index < 0) return;
          ctrl.admittedLiveInterventions.splice(index, 1);
          finish({
            ok: false,
            errorCode: 'cancelled',
            error: 'Execution run send cancelled',
          });
        };
        ctrl.admittedLiveInterventions.push(queuedMessage);
        if (ctrl.admittedLiveInterventionsSignal) {
          ctrl.admittedLiveInterventionsSignal.resolve();
          ctrl.admittedLiveInterventionsSignal = null;
        }
        params.signal?.addEventListener('abort', onAbort, { once: true });
        if (params.signal?.aborted) onAbort();
      });
      if (result.ok) {
        await this.emitLifecycleHookEvent({
          eventId: 'executionRun.messageSent',
          runId,
          payload: {
            sessionId: run.sessionId,
            runId,
            message: params.message,
            resume: false,
          },
        });
      }
      return result;
    }

    result = await sendBackendLongLivedRun({
      runId,
      reviewComments: this.reviewComments,
      params,
      runs: this.runs,
      controllers: this.controllers,
      budgetRegistry: this.budgetRegistry,
      createRuntime: ({ runId: resumedRunId, controllerOccurrenceId, backendId, backendTarget, permissionMode, causalPermissionAuthority, accountSettings, onConnectedServicesSelection, onConnectedServicesRegistration }) =>
        this.createResumeExecutionRunRuntime({
          resolveAccountSettingsSnapshot: accountSnapshotResolver,
          ...(params.projectLaunchContext ? { projectLaunchContext: params.projectLaunchContext } : {}),
          runId: resumedRunId,
          controllerOccurrenceId,
          backendId,
          backendTarget,
          permissionMode,
          ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
          accountSettings,
          onConnectedServicesSelection,
          onConnectedServicesRegistration,
        }),
      maxTurns: this.maxTurns,
      getNowMs: this.getNowMs,
      finishRun: this.finishRun.bind(this),
      sendAcp: this.sendAcp,
      parentProvider: this.parentProvider,
      streamedTranscriptSession: this.streamedTranscriptSession,
      getPermissionRequestStore: this.resolvePermissionRequestStore.bind(this),
      writeActivityMarker: this.writeActivityMarker.bind(this),
      onPublicStateUpdated: this.emitPublicStateUpdated.bind(this),
      profileCatalog: this.readRunProfileCatalog(runId),
      authorizeProviderEffect: () => this.authorizeRunProviderEffect(runId),
      ...turnInteraction,
    });
    if (result.ok) {
      await this.emitLifecycleHookEvent({
        eventId: 'executionRun.messageSent',
        runId,
        payload: {
          sessionId: run.sessionId,
          runId,
          message: params.message,
          resume: false,
        },
      });
    }
    return result;
  }

  async ensure(
    runId: string,
    params: Readonly<{
      actionInvocation?: ExecutionRunState['actionInvocation'];
      executionAuthorization?: ExecutionRunState['executionAuthorization'];
      resume?: boolean | 'if_running';
      signal?: AbortSignal;
      /** Host-only coupling used by bounded `send({ resume: true })`. */
      inputFollowsResume?: boolean;
      /** The resumed one-shot Run's own loop connects the Session's queue. */
      boundedTurnFollows?: true;
      startEnvironment?: RunStartEnvironmentV1;
      /** The waiting message whose refusal opens this Run again. */
      reopenedForInput?: string;
      admittedRun?: ExecutionRunState;
      resolveAccountSettingsSnapshot?: ExecutionRunRuntimeCreateOptions['resolveAccountSettingsSnapshot'];
      causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
      actionRequestAttributionV1?: import('@happier-dev/protocol/actions/actionRequestAttributionV1').ActionRequestAttributionV1;
      projectLaunchContext?: ExecutionRunRuntimeCreateOptions['projectLaunchContext'];
    }>,
  ): Promise<ExecutionRunEnsureResult> {
    // A resumed launch registers its secrets in the Run's own store, as Start's does.
    return await runInExecutionRunTranscriptSecretScope(this.readRunTranscriptSecrets(runId), () => this.ensureInRunSecretScope(runId, params));
  }

  private async ensureInRunSecretScope(
    runId: string,
    params: Parameters<ExecutionRunHostBridge['ensure']>[1],
  ): Promise<ExecutionRunEnsureResult> {
    if (!params.admittedRun) await this.recoverRetainedRun(runId);
    if (params.admittedRun && this.runs.get(runId) !== params.admittedRun) {
      return { ok: false, errorCode: 'execution_run_not_found', error: 'Not found', resumeFailureKind: 'indeterminate' };
    }
    const retainedRun = this.runs.get(runId);
    if (retainedRun && isSideQuestionForAnotherAccount(retainedRun, this.runtimeAccountId)) {
      // This Run can't resume here, so its waiting input shows as blocked instead of waiting forever.
      return { ok: false, ...SIDE_QUESTION_RUNNER_UNAVAILABLE, resumeFailureKind: 'permanent' };
    }
    this.ensurePermissionResponseTargetHandlerRegistered();
    const accountSnapshotResolver = Object.hasOwn(params, 'resolveAccountSettingsSnapshot')
      ? params.resolveAccountSettingsSnapshot
      : this.bindInvocationAccountSettingsSnapshot(params.projectLaunchContext?.ingress);
    const resolution = await this.resolveExecutionRunProfileCatalog(this.runs.get(runId)?.backendTarget, runId, true);
    const runtimeSnapshot = this.bindExecutionRunRuntimeSnapshot(
      resolution,
      (opts) => this.createResumeExecutionRunRuntime({ ...opts,
        resolveAccountSettingsSnapshot: accountSnapshotResolver,
        ...(params.startEnvironment ? { startEnvironment: params.startEnvironment } : {}),
        ...(params.projectLaunchContext ? { projectLaunchContext: params.projectLaunchContext } : {}) }),
    );
    try {
      const ensured = await ensureExecutionRun({
        runId,
        params,
        runs: this.runs,
        controllers: this.controllers,
        budgetRegistry: this.budgetRegistry,
        finishRun: this.finishRun.bind(this),
        createRuntime: runtimeSnapshot.createRuntime,
        sendAcp: this.sendAcp,
        parentProvider: this.parentProvider,
        streamedTranscriptSession: this.streamedTranscriptSession,
        getPermissionRequestStore: this.resolvePermissionRequestStore.bind(this),
        getNowMs: this.getNowMs,
        writeActivityMarker: this.writeActivityMarker.bind(this),
        voiceAgentManager: this.voiceAgentManager,
        onPublicStateUpdated: this.emitPublicStateUpdated.bind(this),
        profileCatalog: resolution.profileCatalog,
        readNativeOfferedModel: resolution.readNativeOfferedModel,
        nativeModelRegistry: resolution.nativeModelRegistry,
        ...(params.boundedTurnFollows ? {} : {
          attachRetainedRunSessionInput: (attachParams) => this.attachRetainedRunSessionInput({
            ...attachParams, ...(params.reopenedForInput ? { reopenedForInput: params.reopenedForInput } : {}) }),
        }),
        registerRunOccurrence: (occurrenceParams) => this.registerRunOccurrence(occurrenceParams),
      });
      const notReopened = ensured.ok ? undefined : this.runs.get(runId);
      // Like a settled Run, one that did not reopen keeps nobody's sign-in.
      if (notReopened?.executionAuthorization && notReopened.status !== 'running') {
        const { executionAuthorization: _executionAuthorization, ...ended } = notReopened;
        this.runs.set(runId, ended);
      }
      return ensured;
    } finally {
      await runtimeSnapshot.releaseOwner();
    }
  }

  /**
   * Reconciles one exact Pending target named by the parent Session's durable
   * pending-version update. The Run registry is the only classification
   * authority: absence or a transient resume failure leaves the rows queued.
   *
   * `returnLostClaims` also gives back what the Home handed out but this host never received. Only a Run whose
   * whole life was in this process may ask for it: after a restart the Agent may have taken such a message.
   */
  async reconcilePendingExecutionRunTarget(runId: string, options?: Readonly<{ returnLostClaims?: boolean }>): Promise<void> {
    await this.recoverRetainedRun(runId);
    const leaving = this.controllers.get(runId);
    if (leaving?.cancelled && this.runs.get(runId)?.status === 'running') {
      await leaving.terminalPromise;
      // It is being opened again, which takes its waiting messages along.
      if (this.runs.get(runId)?.status === 'running') return;
    }
    const host = this.sessionInteractionHost?.session;
    if (
      !host?.listExecutionRunPendingDeliveryStatuses
      || !host.blockExecutionRunPendingDelivery
    ) return;

    const statuses = await host.listExecutionRunPendingDeliveryStatuses(runId);
    const queuedLocalIds = statuses
      .filter((entry) => entry.status === 'queued'
        || options?.returnLostClaims === true && entry.status === 'delivering' && host.hasPendingProviderInput?.(entry.localId) === false)
      .map((entry) => entry.localId);
    if (queuedLocalIds.length === 0) return;
    const block = async (localId: string): Promise<void> => {
      // The sender reads the same reason beside the message as on the Run.
      const run = this.runs.get(runId);
      const cause = run?.status === 'running' ? undefined : run?.error?.runtimeIssueV1;
      await host.blockExecutionRunPendingDelivery!(runId, localId, ...(cause ? [cause] : []));
    };

    const isPositivelyUnavailable = (): boolean => {
      const run = this.runs.get(runId);
      if (!run) return false;
      if (run.sessionId !== host.sessionId) return true;
      const controller = this.controllers.get(runId);
      // A one-shot Run takes messages only while it works, and only where its profile allows it.
      if (run.runClass === 'bounded') {
        return run.status !== 'running' || Boolean(controller && (controller.cancelled || controller.kind !== 'backend'
          || (controller.runtimeId !== null && !controller.boundedInput)));
      }
      // Lifecycle owns ordinary-input admission as well as retained recovery.
      // Live interaction remains independent of retention and transcript IO.
      if (resolveExecutionRunLifecycle(run, controller ?? null, 'input').projection.state === 'unavailable') return true;
      if (!controller) return false;
      return controller.cancelled
        || controller.kind !== 'backend'
        // Lazy runtime capabilities are unknown until this occurrence is provisioned.
        || (controller.runtimeId !== null && controller.backend.interaction == null);
    };

    const pendingRun = this.runs.get(runId);
    if (pendingRun?.sessionId === host.sessionId && pendingRun.runClass === 'bounded') {
      const recovery = statuses.find(entry => entry.status === 'queued'
        && entry.requestedAction?.kind === 'recover_execution_run');
      // Ordinary input waits only for a working Run. This explicit failed-checkpoint
      // operation binds the existing Pending claim owner to start it again.
      if (recovery && pendingRun.status === 'failed'
        && resolveExecutionRunLifecycle(pendingRun, this.controllers.get(runId) ?? null).projection.state === 'recoverable_with_input') {
        for (const entry of statuses) {
          if (entry.status === 'queued' && entry.requestedAction?.kind !== 'recover_execution_run') {
            await block(entry.localId);
          }
        }
        this.attachBoundedRunRecoveryInput(runId, recovery.localId, pendingRun.sidechainId);
        return;
      }
      if (this.boundedRecoveryInputs.has(runId)) return;
    }
    let shouldBlock = isPositivelyUnavailable();
    const run = this.runs.get(runId);
    if (
      !shouldBlock
      && run
      && run.sessionId === host.sessionId
      // A starting one-shot Run has no Agent yet; its own start attaches the queue.
      && run.runClass !== 'bounded'
      && !this.controllers.has(runId)
    ) {
      // Recheck input admission inside Ensure after its asynchronous preparation.
      // Only an explicit caller may recover a terminal checkpoint.
      const ensureResult = await this.ensure(runId, { resume: 'if_running' });
      // The existing backend ensure owner may positively prove that this
      // retained occurrence cannot resume. Guard that result with the same Run
      // object and the absence of a controller so a concurrent/superseding
      // resume never turns into a false terminal classification. Unknown and
      // transport failures remain queued for the ordinary recovery path.
      const retainedRunStillCurrent = this.runs.get(runId) === run;
      shouldBlock = isPositivelyUnavailable()
        || (
          !ensureResult.ok
          && ensureResult.resumeFailureKind === 'permanent'
          && retainedRunStillCurrent
          && !this.controllers.has(runId)
        );
    }

    if (!shouldBlock) return;
    for (const localId of queuedLocalIds) {
      await block(localId);
    }
  }

  private refuseInputOutsideTokenLimits(runId: string, input: ExecutionRunAdmittedPendingInputV1) {
    const run = this.runs.get(runId);
    return run ? refuseExecutionRunInputOutsideTokenLimits(run, input.inputAdmissionReceipt) : null;
  }

  /** Only the Run's verified starter uses its permission for direct input. */
  private readRunStarterPermissionCeiling(
    runId: string,
    request: SessionInputRequest,
    receipt: SessionInputAdmissionReceiptV1,
  ) {
    const run = this.runs.get(runId);
    if (!run?.personStarterAccountId
      || (receipt.issuer !== 'authenticatedAccount' && receipt.issuer !== 'authenticatedMachine')
      || receipt.verifiedPresentUser !== true || receipt.sessionRelationship !== 'owner'
      || receipt.actorAccountId !== run.personStarterAccountId
      || receipt.admittedTarget?.sessionId !== run.sessionId
      || request.v !== 1 || request.caller?.kind === 'plugin') {
      return undefined;
    }
    return executionRunPermissionIntentV1(run.permissionMode);
  }

  /** One exact claimed recovery input; controller creation and dispatch remain in send. */
  private attachBoundedRunRecoveryInput(runId: string, localId: string, sidechainId: string): void {
    const session = this.sessionInteractionHost?.session;
    if (!session?.bindExecutionRunPendingInput) return;
    const existing = this.boundedRecoveryInputs.get(runId);
    if (existing) { existing.consumer?.wake(); return; }
    const entry: { localId: string; consumer?: ExecutionRunPendingInputConsumer } = { localId };
    this.boundedRecoveryInputs.set(runId, entry);
    let observe: (outcome: SessionProviderInputOutcome) => void = () => {};
    const isCurrent = () => !this.disposePromise && this.boundedRecoveryInputs.get(runId) === entry;
    const retireRecoveryInput = () => {
      if (!isCurrent()) return;
      this.boundedRecoveryInputs.delete(runId);
      void entry.consumer?.dispose();
      // The recovered Run takes further messages through its ordinary Pending binding.
      const controller = this.controllers.get(runId);
      if (controller?.kind === 'backend' && controller.boundedInput && !controller.cancelled) {
        this.attachBoundedRunSessionInput(runId, controller, false);
      }
    };
    const consumer = createExecutionRunPendingInputConsumer({
      recipient: { kind: 'execution_run', runId }, sidechainId,
      bindPendingInput: binding => session.bindExecutionRunPendingInput!(binding),
      homeRefused: this.homeRefused.signal,
      isCurrent,
      getMetadataSnapshot: () => session.getMetadataSnapshot(),
      readPermissionCeiling: (request, receipt) => this.readRunStarterPermissionCeiling(runId, request, receipt),
      readRuntimeActivity: () => ({ turnInFlight: false, supportsSteer: false }),
      refuseInput: (input) => this.refuseInputOutsideTokenLimits(runId, input),
      onInputRefused: (outcome) => {
        this.endWaitsForRefusedInput(runId, outcome.localId, outcome.diagnostic.code);
        if (outcome.localId === localId) retireRecoveryInput();
      },
      delivery: {
        subscribeProviderInputOutcomes: handler => { observe = handler; return () => { observe = () => {}; }; },
        deliver: async input => {
          if (input.localId !== localId || input.pendingRequestedAction?.kind !== 'recover_execution_run') {
            return { status: 'rejected_before_effect', reason: 'provider_unavailable_before_acceptance',
              diagnostic: { code: 'execution_run_not_allowed', severity: 'error' }, retryable: false };
          }
          const acceptance = consumer.awaitAcceptedUserAnchor(localId);
          // Begin observation only after this input is claimed. A queued row
          // correctly reads not_accepted and must not retire its binding early.
          void acceptance.then(retireRecoveryInput);
          const causalPermissionAuthority = readSessionInputCausalPermissionAuthorityV1(input.meta, 'stored');
          const result = await this.takeTurn(runId, { message: input.content.text, localInputId: localId, resume: true,
            ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
            requestedBy: input.actionRequestAttributionV1 ?? 'not_named',
            pendingInput: { acceptance, observe: outcome => observe(outcome),
              senderLimits: input.inputAdmissionReceipt?.callerInputConstraints },
          });
          if (!result.ok) return { status: 'rejected_before_effect', reason: 'provider_unavailable_before_acceptance',
            diagnostic: { code: result.errorCode ?? 'execution_run_failed', message: result.error, severity: 'error' }, retryable: false };
          return { status: 'admitted' };
        },
      },
    });
    entry.consumer = consumer;
  }


  async ensureOrStart(params: Readonly<{
    runId?: string | null;
    start?: ExecutionRunManagerStartParams;
    resume?: boolean;
    causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
  }>): Promise<
    | { ok: true; runId: string; created: false }
    | (ExecutionRunStartResult & { ok: true; created: true })
    | { ok: false; errorCode?: string; error: string; details?: Extract<ExecutionRunEnsureResult, { ok: false }>['details'] }
  > {
    const runId = typeof params.runId === 'string' ? params.runId.trim() : '';
    if (runId) {
      const ensured = await this.ensure(runId, {
        resume: params.resume,
        ...(params.causalPermissionAuthority
          ? { causalPermissionAuthority: params.causalPermissionAuthority }
          : {}),
      });
      if (!ensured.ok) return { ok: false, error: ensured.error ?? 'Ensure failed',
        ...(ensured.errorCode ? { errorCode: ensured.errorCode } : {}),
        ...(ensured.details ? { details: ensured.details } : {}) };
      return { ok: true, runId, created: false };
    }

    if (!params.start) return { ok: false, error: 'Missing start params', errorCode: 'execution_run_invalid_action_input' };
    const started = await this.start(params.start);
    return { ok: true, ...started, created: true };
  }

  async startTurnStream(
    runId: string,
    params: Readonly<{
      message: string;
      displayMessage?: string;
      images?: readonly import('@happier-dev/protocol/execution/runs/streaming').ExecutionRunVoiceTurnImage[];
      speechSegmentTargetChars?: number;
      resume?: boolean;
      userTranscript?: ExecutionRunUserTranscriptDirective;
      causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
      requestedBy?: ExecutionRunRequestedBy;
    }>,
  ): Promise<{ ok: true; streamId: string } | { ok: false; errorCode: string; error: string }> {
    if (!this.runs.has(runId)) await this.recoverRetainedRun(runId);
    if (params.resume === true) {
      const ensured = await this.ensure(runId, {
        resume: true,
        ...(params.causalPermissionAuthority
          ? { causalPermissionAuthority: params.causalPermissionAuthority }
          : {}),
      });
      if (!ensured.ok) return { ok: false, errorCode: ensured.errorCode ?? 'execution_run_failed', error: ensured.error ?? 'Ensure failed' };
    }
    const requester = resolveExecutionRunRequester(params.requestedBy ?? 'not_named',
      this.runs.get(runId)?.launch?.actionRequestAttributionV1, this.runtimeAccountId);
    return startVoiceAgentTurnStream({
      runId,
      params: {
        message: params.message,
        images: params.images,
        ...(params.speechSegmentTargetChars !== undefined
          ? { speechSegmentTargetChars: params.speechSegmentTargetChars }
          : {}),
        ...(typeof params.displayMessage === 'string' ? { displayMessage: params.displayMessage } : {}),
        ...(params.userTranscript ? { userTranscript: params.userTranscript } : {}),
        ...(params.causalPermissionAuthority
          ? { causalPermissionAuthority: params.causalPermissionAuthority }
          : {}),
        ...(requester ? { actionRequestAttributionV1: requester } : {}),
      },
      runs: this.runs,
      controllers: this.controllers,
      voiceAgentManager: this.voiceAgentManager,
      transcriptWriter: this.transcriptWriter
        ? {
            ...(this.transcriptWriter.appendUserTextCommitted
              ? { appendUserTextCommitted: this.transcriptWriter.appendUserTextCommitted }
              : {}),
            ...(this.transcriptWriter.appendAssistantTextCommitted
              ? { appendAssistantTextCommitted: this.transcriptWriter.appendAssistantTextCommitted }
              : {}),
            commitVoiceAgentTranscriptTurn: this.transcriptWriter.commitVoiceAgentTranscriptTurn,
          }
        : null,
    });
  }

  async readTurnStream(
    runId: string,
    params: Readonly<{ streamId: string; cursor: number; maxEvents?: number; waitForEvents?: boolean; signal?: AbortSignal }>,
  ): ReturnType<typeof readVoiceAgentTurnStream> {
    return readVoiceAgentTurnStream({
      runId,
      params,
      runs: this.runs,
      controllers: this.controllers,
      voiceAgentManager: this.voiceAgentManager,
      transcriptWriter: this.transcriptWriter
        ? {
            ...(this.transcriptWriter.appendUserTextCommitted
              ? { appendUserTextCommitted: this.transcriptWriter.appendUserTextCommitted }
              : {}),
            ...(this.transcriptWriter.appendAssistantTextCommitted
              ? { appendAssistantTextCommitted: this.transcriptWriter.appendAssistantTextCommitted }
              : {}),
            commitVoiceAgentTranscriptTurn: this.transcriptWriter.commitVoiceAgentTranscriptTurn,
          }
        : null,
      writeActivityMarker: this.writeActivityMarker.bind(this),
      getNowMs: this.getNowMs,
    });
  }

  async commitUserTranscript(
    runId: string,
    params: Readonly<{ text: string; displayText?: string; localId: string }>,
  ): Promise<{ ok: true } | { ok: false; errorCode: string; error: string }> {
    return await commitVoiceAgentUserTranscript({
      runId,
      text: params.text,
      ...(typeof params.displayText === 'string' ? { displayText: params.displayText } : {}),
      localId: params.localId,
      runs: this.runs,
      controllers: this.controllers,
      transcriptWriter: this.transcriptWriter
        ? {
            ...(this.transcriptWriter.appendUserTextCommitted
              ? { appendUserTextCommitted: this.transcriptWriter.appendUserTextCommitted }
              : {}),
            ...(this.transcriptWriter.appendAssistantTextCommitted
              ? { appendAssistantTextCommitted: this.transcriptWriter.appendAssistantTextCommitted }
              : {}),
            commitVoiceAgentTranscriptTurn: this.transcriptWriter.commitVoiceAgentTranscriptTurn,
          }
        : null,
    });
  }

  async cancelTurnStream(
    runId: string,
    params: Readonly<{ streamId: string }>,
  ): Promise<{ ok: true } | { ok: false; errorCode: string; error: string }> {
    return cancelVoiceAgentTurnStream({
      runId,
      params,
      runs: this.runs,
      controllers: this.controllers,
      voiceAgentManager: this.voiceAgentManager,
    });
  }

  async cancelCurrentTurn(
    runId: string,
    params: Readonly<{ occurrenceId: string; turnId: string }>,
  ): Promise<import('@happier-dev/protocol').ExecutionRunCancelTurnResponse> {
    if (!this.runs.has(runId)) await this.recoverRetainedRun(runId);
    return await cancelCurrentExecutionRunTurn({
      runId,
      ...params,
      runs: this.runs,
      controllers: this.controllers,
      occurrenceReader: this.runOccurrenceWitnesses.reader,
    });
  }

  async stop(runId: string, admittedRun?: ExecutionRunState): ReturnType<typeof stopExecutionRun> {
    return await this.stopWithIntent(runId, 'explicit_stop', admittedRun);
  }

  private async stopWithIntent(
    runId: string, intent: 'explicit_stop' | 'dispose', admittedRun?: ExecutionRunState,
  ): ReturnType<typeof stopExecutionRun> {
    return await runInExecutionRunTranscriptSecretScope(this.readRunTranscriptSecrets(runId), () => this.stopInRunSecretScope(runId, intent, admittedRun));
  }

  private async stopInRunSecretScope(
    runId: string, intent: 'explicit_stop' | 'dispose', admittedRun?: ExecutionRunState,
  ): ReturnType<typeof stopExecutionRun> {
    if (!admittedRun) await this.recoverRetainedRun(runId);
    if (admittedRun && this.runs.get(runId) !== admittedRun) {
      return { ok: false, errorCode: 'execution_run_not_found', error: 'Not found' };
    }
    const recoveryInput = this.boundedRecoveryInputs.get(runId);
    this.boundedRecoveryInputs.delete(runId);
    await recoveryInput?.consumer?.dispose();
    const controller = this.controllers.get(runId);
    if (controller?.kind === 'backend' && controller.delegatedTurn && !this.terminalMarkerWritePromises.has(runId)) {
      const custody = controller.delegatedTurn;
      controller.cancelled = true;
      const childId = await custody.admission;
      if (childId && this.runs.get(childId)?.status === 'running') await this.stopWithIntent(childId, intent);
      await custody.settled;
    }
    return await stopExecutionRun({
      runId,
      intent,
      runs: this.runs,
      controllers: this.controllers,
      terminalMarkerWritePromises: this.terminalMarkerWritePromises,
      voiceAgentManager: this.voiceAgentManager,
      getNowMs: this.getNowMs,
      finishRun: this.finishRun.bind(this),
      onPublicStateUpdated: (updatedRunId) => this.emitPublicStateUpdated(updatedRunId),
      onStopped: async run => await this.emitLifecycleHookEvent({
        eventId: 'executionRun.stopped',
        runId,
        payload: { sessionId: run.sessionId, runId, reason: 'user' },
      }),
    });
  }

  async dispose(reason: ExecutionRunHostDisposeReason = 'host_shutdown'): Promise<void> {
    if (this.disposePromise) {
      return await this.disposePromise;
    }

    this.unsubscribeRetainedRunExpiry();
    this.unsubscribeHomeConnection?.();
    this.disposePromise = (async () => {
      const recoveryInputs = [...this.boundedRecoveryInputs.values()];
      this.boundedRecoveryInputs.clear();
      await Promise.all(recoveryInputs.map(entry => entry.consumer?.dispose()));
      const runningRunIds = [...this.runs.values()]
        .filter((run) => run.status === 'running')
        .map((run) => run.runId);

      await Promise.allSettled(runningRunIds.map(async (runId) => {
        let run = this.captureRetainedState(runId);
        const controller = this.controllers.get(runId);
        if (run?.retentionPolicy === 'resumable' && controller?.kind === 'backend'
          && !controller.turnInFlight) {
          // Native completion can precede its host-owned structured publication.
          // Publication itself is active for replacement, but retirement must
          // still join that work before deciding whether a result survived.
          await joinFinishedTurnPublication(controller);
          run = this.captureRetainedState(runId);
        }
        if (run?.status === 'running' && run.retentionPolicy === 'resumable'
          && controller?.kind === 'backend' && isExecutionRunControllerCurrent({ runId, controller, controllers: this.controllers })
          && !isExecutionRunActive(projectExecutionRunPublicState(run, controller))
          && isExecutionRunResultSettled(run)) {
          // Retiring the host closes native custody, not the completed turn.
          // Keep its published result and exact resume identity for replacement.
          controller.cancelled = true;
          await this.finishRun(runId, { status: 'succeeded', finishedAtMs: this.getNowMs(), summary: run.summary },
            { output: run.latestToolResult }, run.structuredMeta);
          return;
        }
        await this.stopWithIntent(runId, reason === 'session_closed' ? 'explicit_stop' : 'dispose');
      }));

      const remainingControllers = [...this.controllers.entries()];
      await Promise.allSettled(remainingControllers.map(async ([runId, ctrl]) => {
        if (this.controllers.get(runId) !== ctrl) return;
        ctrl.cancelled = true;
        this.budgetRegistry?.releaseExecutionRun(runId);
        if (ctrl.kind === 'voice_agent') {
          try {
            await this.voiceAgentManager.stop({ voiceAgentId: ctrl.voiceAgentId });
          } catch {
            // best effort
          }
        }
        await settleExecutionRunController({
          runId,
          controller: ctrl,
          controllers: this.controllers,
        });
      }));

      try {
        await this.voiceAgentManager.dispose();
      } catch {
        // best effort
      }

      this.unregisterPermissionStoreHandlers?.();
      this.unregisterPermissionStoreHandlers = null;
      this.permissionResponseTargetStore = null;
      await Promise.all(this.markerWriteChains.values());
      await this.workerUpdateAcknowledgements;
    })();

    return await this.disposePromise;
  }

  async respondToPermissionRequest(
    runId: string,
    params: Readonly<{
      requestId: string;
      approved: boolean;
      response?: import('@/agent/permissions/BasePermissionHandler').PermissionResult;
      responseTarget?: ExecutionRunParentSessionPermissionResponseTarget | null;
    }>,
  ): Promise<ExecutionRunPermissionResponseBridgeResult> {
    const run = this.runs.get(runId) ?? null;
    if (!run) {
      return { ok: false, errorCode: 'execution_run_not_found', error: 'Not found' };
    }
    if (run.status !== 'running') {
      return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
    }

    const ctrl = this.controllers.get(runId) ?? null;
    if (!ctrl || ctrl.kind !== 'backend' || ctrl.cancelled) {
      return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Not running' };
    }

    const target = params.responseTarget ?? null;
    if (
      !target
      || target.runId !== run.runId
      || target.sessionId !== run.sessionId
      || target.callId !== run.callId
      || target.sidechainId !== run.sidechainId
      || target.backendId !== run.backendId
      || !target.controllerOccurrenceId
      || target.controllerOccurrenceId !== ctrl.controllerOccurrenceId
    ) {
      return {
        ok: false,
        errorCode: 'execution_run_invalid_action_input',
        error: 'Permission response target does not match the active execution run',
      };
    }
    if (target.providerRequestId !== params.requestId) {
      return {
        ok: false,
        errorCode: 'execution_run_invalid_action_input',
        error: 'Permission response request id does not match the response target',
      };
    }

    const respondToPermission = ctrl.backend.permissionCapability === 'responds'
      ? ctrl.backend.respondToPermission
      : undefined;
    if (!respondToPermission) {
      return { ok: false, errorCode: 'execution_run_action_not_supported', error: 'Unsupported action' };
    }

    const delivery = await respondToPermission(params.requestId, params.approved, params.response);
    if (delivery.delivered !== true) {
      return {
        ok: false,
        errorCode: 'execution_run_permission_not_delivered',
        error: 'Permission response was not delivered',
        delivery,
      };
    }
    try {
      await this.sendAcp(this.parentProvider, {
        type: 'permission-response',
        permissionId: params.requestId,
        approved: params.approved,
        decision: delivery.result?.decision ?? (params.approved ? 'approved' : 'denied'),
        sidechainId: run.sidechainId,
      });
    } catch {
      const custodyError = createExecutionRunTranscriptCustodyError();
      const finishedAtMs = this.getNowMs();
      ctrl.cancelled = true;
      try {
        await this.finishRun(
          runId,
          {
            status: 'failed',
            summary: custodyError.message,
            finishedAtMs,
            error: { code: custodyError.code, message: custodyError.message },
          },
          {
            output: {
              status: 'failed',
              summary: custodyError.message,
              runId: run.runId,
              callId: run.callId,
              sidechainId: run.sidechainId,
              backendTarget: run.backendTarget,
              intent: run.intent,
              startedAtMs: run.startedAtMs,
              finishedAtMs,
              error: { code: custodyError.code, message: custodyError.message },
            },
            isError: true,
          },
        );
      } catch {
        // finishRun claims terminal state before publishing the terminal fact.
        // A second transcript failure therefore remains the same typed custody
        // failure and must not keep the provider occurrence alive for replay.
      } finally {
        await settleExecutionRunController({
          runId,
          controller: ctrl,
          controllers: this.controllers,
        });
        this.emitPublicStateUpdated(runId);
      }
      return {
        ok: false,
        errorCode: 'execution_run_transcript_custody_unavailable',
        error: 'Permission response was delivered but its transcript fact was not admitted to durable custody',
        delivery,
      };
    }
    await this.writeActivityMarker(runId, this.getNowMs(), { force: true });
    this.emitPublicStateUpdated(runId, { alreadyRetained: true });
    return { ok: true, delivery };
  }

  async completePermissionRequest(
    runId: string,
    params: ExecutionRunPermissionCompletionInput,
  ): Promise<Readonly<{ ok: true } | { ok: false; errorCode: string; error: string }>> {
    // The person's answer arrives through its own call; the request's stored form and its comparisons use this Run's scope.
    return await runInExecutionRunTranscriptSecretScope(this.readRunTranscriptSecrets(runId),
      () => this.completePermissionRequestInRunSecretScope(runId, params));
  }

  private async completePermissionRequestInRunSecretScope(
    runId: string,
    params: ExecutionRunPermissionCompletionInput,
  ): Promise<Readonly<{ ok: true } | { ok: false; errorCode: string; error: string }>> {
    const run = this.runs.get(runId) ?? null;
    if (!run || run.status !== 'running') {
      return { ok: false, errorCode: run ? 'execution_run_not_allowed' : 'execution_run_not_found', error: 'Not running' };
    }
    const controller = this.controllers.get(runId) ?? null;
    if (controller?.kind !== 'backend') {
      return { ok: false, errorCode: 'permission_request_not_found', error: 'Permission request not found' };
    }
    const interaction = controller.currentInputPermissionRequestStore ?? null;
    const store = interaction?.store ?? null;
    const outstanding = store?.readOutstandingRequest?.(params.requestId) ?? null;
    const target = readExecutionRunParentSessionPermissionResponseTarget(outstanding?.responseTarget);
    if (
      !store?.completeRequest
      || !target
      || target.sessionId !== null
      || target.runId !== runId
      || target.callId !== run.callId
      || target.sidechainId !== run.sidechainId
      || target.backendId !== run.backendId
      || target.controllerOccurrenceId !== controller.controllerOccurrenceId
      || !this.isExactExecutionRunPermissionRequestIdentity(params.requestId, target)
      || !controller.turnInFlight
      || !interaction?.turnId
      || (controller.currentInputTurn && (interaction.turnId !== controller.currentInputTurn.turnId
        || !controller.currentInputTurn.inputIds.includes(interaction.localInputId)))
    ) {
      return { ok: false, errorCode: 'permission_request_not_found', error: 'Permission request not found' };
    }
    const question = outstanding && isAgentStructuredQuestionRequest(outstanding) ? outstanding : null;
    const answered = 'answers' in params
      ? question && !question.nativeChoices
        ? normalizeStructuredQuestionPermissionAnswers({
            toolName: question.toolName, toolInput: question.toolInput, questionV1: question.questionV1,
            answers: params.answers, answerDetails: params.answerDetails,
          })
        : params
      : null;
    const answers = answered?.answers ?? null;
    const answerDetails = answered?.answerDetails;
    if (question && !question.nativeChoices
      && ('answers' in params || ('approved' in params && params.approved)) && !answers) {
      return { ok: false, errorCode: 'execution_run_invalid_question_answer', error: 'Invalid structured question answer' };
    }
    const response = 'nativeChoice' in params
      ? resolveNativePermissionChoice(outstanding?.nativeChoices, params.nativeChoice)?.result
      : 'answers' in params
        ? { decision: 'approved' as const, answers,
          ...(answerDetails === undefined ? {} : { answerDetails }) }
        : outstanding?.nativeChoices
          // As in a Session, a plain yes or no stands for the one choice the Agent offers for it.
          ? resolveNativePermissionChoice(outstanding.nativeChoices, resolvePlainNativePermissionChoice(outstanding.nativeChoices, params))?.result
        : { decision: params.approved ? 'approved' as const : 'denied' as const };
    if (!response) return { ok: false, errorCode: 'execution_run_invalid_action_input', error: 'Invalid native permission choice' };
    const completed = await store.completeRequest({
      requestId: params.requestId,
      status: response.decision === 'abort' ? 'canceled' : response.decision === 'denied' ? 'denied' : 'approved',
      decision: response.decision,
      extraCompletedFields: { ...response },
      ...(question ? { expectedQuestionOccurrence: question } : {}),
      ...(answers ? { structuredAnswersV1: answers,
        ...(answerDetails === undefined ? {} : { answerDetails }) } : {}),
    });
    this.emitPublicStateUpdated(runId);
    return completed
      ? { ok: true }
      : { ok: false, errorCode: 'permission_request_not_found', error: 'Permission request not found' };
  }

  private async promoteRun(runId: string): Promise<ExecutionRunActionResult> {
    await this.enqueueMarkerWrite(runId, async () => {
      const run = this.runs.get(runId);
      if (!run || run.promoted) return;
      await this.sendAcp(this.parentProvider, buildExecutionRunTranscriptCall({ ...run, promoted: true }));
      // Finish can settle while the call enters custody. Whoever observes the
      // terminal state and promotion first owns the one result publication.
      const current = this.captureCheckpoint(runId)!;
      if (current.status !== 'running') {
        await this.sendAcp(this.parentProvider, buildRetainedExecutionRunTranscriptResult(current), {
          localId: current.terminalOccurrenceId ?? `${current.callId}:result`,
          ...(current.resumeHandle ? { meta: { happierExecutionRun: { resumeHandle: current.resumeHandle } } } : {}),
        });
      }
      // From here a concurrent finish owns the result and queues its retained
      // state behind this write. An active Run keeps the mark between turns.
      this.runs.set(runId, { ...this.runs.get(runId)!, promoted: true });
      await retainExecutionRunState({ ...current, promoted: true });
      this.emitPublicStateUpdated(runId, { alreadyRetained: true });
    });
    return { ok: true, result: { runId, promoted: true } };
  }

  async applyAction(
    runId: string,
    params: ExecutionRunActionParams,
    opts?: Readonly<{
      requestedBy?: ExecutionRunRequestedBy;
      causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
      effectiveCallerPermissionMode?: string;
      agentStartContext?: import('@happier-dev/protocol/account/settings/admitAgentStartV1').AgentStartContextV1;
      readNativeOfferedModel?: ExecutionRunManagerStartParams['readNativeOfferedModel'];
      reviewRoundCapture?: Parameters<ReviewRunCommentService['prepareNewRound']>[1];
      reviewRoundCustody?: import('./executionRunTypes').ExecutionRunReviewRoundCustody;
      /** The settings this Action was admitted with. A Run it starts takes them instead of opening the Account's again. */
      accountSettings?: ExecutionRunManagerStartParams['accountSettings'];
    } & Pick<ExecutionRunRuntimeCreateOptions, 'projectLaunchContext' | 'resolveAccountSettingsSnapshot'>>,
  ): Promise<ExecutionRunActionResult> {
    await this.recoverRetainedRun(runId);
    const accountSnapshotResolver = opts && Object.hasOwn(opts, 'resolveAccountSettingsSnapshot')
      ? opts.resolveAccountSettingsSnapshot
      : this.bindInvocationAccountSettingsSnapshot(opts?.projectLaunchContext?.ingress);
    const run = this.runs.get(runId) ?? null;
    const requester = resolveExecutionRunRequester(opts?.requestedBy ?? 'not_named', run?.launch?.actionRequestAttributionV1, this.runtimeAccountId);
    // Everything this Action starts or sends belongs to the person who asked for the Action.
    const requestedBy = requester ?? opts?.requestedBy ?? 'not_named';
    if (!run && params.actionId !== 'review.triage') {
      return { ok: false, errorCode: 'execution_run_not_found', error: 'Not found' };
    }
    if (!run && params.actionId === 'review.triage') {
      return this.reviewComments ? await this.reviewComments.triage(runId, params.input)
        : { ok: false, errorCode: 'review_comment_persistence_unavailable', error: 'ReviewComment persistence is unavailable' };
    }
    if (run && params.actionId === 'approval_profile.set') {
      const parsed = ExecutionRunApprovalProfileSetInputSchema.safeParse(params.input);
      if (!parsed.success) return { ok: false, errorCode: 'execution_run_invalid_action_input', error: 'Invalid approval profile selection' };
      this.runs.set(runId, { ...run, approvalProfileId: parsed.data.approvalProfileId,
        approvalProfileTeamOrGroupDerived: false });
      if (run.status === 'running') await this.writeActivityMarker(runId, this.getNowMs(), { force: true });
      else await this.enqueueMarkerWrite(runId, () => retainExecutionRunState(this.captureRetainedState(runId)!));
      this.emitPublicStateUpdated(runId, { alreadyRetained: true });
      return { ok: true, result: { approvalProfileId: parsed.data.approvalProfileId } };
    }
    // Going on with a Run never gives it more than it had, whatever the caller may do.
    const runMode = run && executionRunPermissionIntentV1(run.permissionMode);
    const callerMode = opts?.effectiveCallerPermissionMode;
    const held = runMode && callerMode ? resolveEffectivePermissionMode({ admittedPermissionCeiling: runMode, currentMode: callerMode }) : null;
    const narrowedPermissionMode = held?.ok && held.effectiveMode === runMode ? run!.permissionMode : callerMode;
    // Narration selects other Reviews. Follow-up preparation reads the effective findings.
    if (run?.intent === 'review' && (params.actionId === 'review.walkthrough'
      || params.actionId === 'review.explain_findings' || params.actionId === 'review.follow_up')) {
      await this.recoverRetainedRuns();
    }
    let resolution = await this.resolveExecutionRunProfileCatalog(run?.backendTarget, runId);
    // A recovered occurrence has no retained native catalog. Reacquire through
    // the same snapshot owner for this action, then release it with the action.
    if (params.actionId === 'review.walkthrough' && this.resolveExecutionRunProfileCatalogOption
      && (!resolution.readNativeOfferedModel || run?.status !== 'running')) {
      await resolution.release?.();
      resolution = await this.resolveExecutionRunProfileCatalog(run?.backendTarget, undefined, false,
        run ? resolveExecutionRunResumeBackendOptions({ run }).runnerAgentTarget : undefined);
    }
    try {
      return await applyExecutionRunAction({
        runId,
        params,
        readPaidAutomaticWork: async () => {
          const snapshot = await accountSnapshotResolver?.();
          return snapshot && snapshot.source !== 'none' ? snapshot.settings.paidAutomaticWorkV1 : undefined;
        },
        runs: this.runs,
        controllers: this.controllers,
        voiceAgentManager: this.voiceAgentManager,
        startRun: async (startParams) => {
          startParams = { ...startParams,
            ...(opts?.accountSettings ? { accountSettings: opts.accountSettings } : {}),
            ...(startParams.roleId ? { resolvedRole: opts?.agentStartContext?.roles[startParams.roleId] } : {}) };
          const newRound = params.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1;
          const startFresh = () => this.startWithRetainedRuntime({ ...startParams, resumeHandle: null, requestedBy,
            ...(opts?.readNativeOfferedModel ? { readNativeOfferedModel: opts.readNativeOfferedModel } : {}),
            ...(opts?.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
          }, undefined, { resolveAccountSettingsSnapshot: accountSnapshotResolver });
          if (newRound && startParams.resumeHandle === null) return await startFresh();
          const parentId = runId;
          // Establish the retained occurrence even for a finished reviewer. Its
          // controller is the one input authority while a child borrows the native conversation.
          const ensured = await this.ensure(parentId, { resume: true, inputFollowsResume: true,
            resolveAccountSettingsSnapshot: accountSnapshotResolver,
            ...(requester ? { actionRequestAttributionV1: requester } : {}),
            ...(opts?.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
            ...(opts?.causalPermissionAuthority ? { causalPermissionAuthority: opts.causalPermissionAuthority } : {}) });
          if (!ensured.ok) {
            // Nothing was asked yet, so a new round reads the code with a fresh reviewer.
            if (newRound) return await startFresh();
            throw createExecutionRunCodedError(ensured.errorCode, ensured.error);
          }
          const controller = this.controllers.get(parentId);
          if (controller?.kind !== 'backend') {
            throw createExecutionRunCodedError('execution_run_not_allowed', 'The retained reviewer is unavailable');
          }
          // A Pending dispatch can have effects before its acceptance event sets
          // turnInFlight. Join that existing custody before claiming the turn.
          await controller.pendingInputAcceptance;
          const parent = this.runs.get(parentId);
          if (!parent || parent.status !== 'running' || this.controllers.get(parentId) !== controller || controller.cancelled) {
            throw createExecutionRunCodedError('execution_run_not_allowed', 'The retained reviewer is unavailable');
          }
          if (controller.turnInFlight || controller.delegatedTurn) {
            throw createExecutionRunCodedError('execution_run_busy', 'The reviewer is processing another input');
          }
          let resolveAdmission!: (id: string | null) => void;
          let resolveSettlement!: () => void;
          const custody = {
            admission: new Promise<string | null>(resolve => { resolveAdmission = resolve; }),
            settled: new Promise<void>(resolve => { resolveSettlement = resolve; }),
          };
          controller.delegatedTurn = custody;
          controller.turnInFlight = true;
          this.runs.set(parentId, { ...parent, runClass: 'long_lived', ioMode: 'streaming' });
          this.emitPublicStateUpdated(parentId);
          const release = () => {
            if (controller.delegatedTurn === custody) {
              controller.delegatedTurn = undefined;
              controller.turnInFlight = false;
              this.emitPublicStateUpdated(parentId);
            }
            resolveSettlement();
          };
          const observeSettlement = (childId: string) => {
            resolveAdmission(childId);
            void this.waitForTerminal(childId).then(release).catch(() => {
              // No terminal witness means the native turn still owns custody.
              logger.warn('[EXECUTION RUN] Follow-up settlement observation failed', { runId: parentId, childRunId: childId });
            });
          };
          try {
            const { start: _start, ...selection } = resolveExecutionRunResumeBackendOptions({ run: parent });
            const started = await this.startWithRetainedRuntime({ ...startParams, ...selection, requestedBy,
              ...(opts?.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
            }, { runId: parentId, controller }, { resolveAccountSettingsSnapshot: accountSnapshotResolver });
            observeSettlement(started.runId);
            return started;
          } catch (error) {
            resolveAdmission(null);
            release();
            throw error;
          }
        },
        ...(run && run.sessionId !== null
          ? { enqueueCommittedAcp: this.streamedTranscriptSession?.enqueueAgentMessageCommitted }
          : {}),
        parentProvider: this.parentProvider,
        profileCatalog: resolution.profileCatalog,
        ...(opts?.causalPermissionAuthority
          ? { causalPermissionAuthority: opts.causalPermissionAuthority }
          : {}),
        ...(narrowedPermissionMode ? { effectiveCallerPermissionMode: narrowedPermissionMode } : {}),
        ...(this.reviewComments ? { reviewComments: this.reviewComments } : {}),
        ...(opts?.reviewRoundCapture ? { reviewRoundCapture: opts.reviewRoundCapture } : {}),
        ...(opts?.reviewRoundCustody ? { reviewRoundCustody: opts.reviewRoundCustody } : {}),
        promoteRun: this.promoteRun.bind(this),
        applyReviewNarrationAction: async (actionId, input) => {
          const enqueue = this.sessionInteractionHost?.session.enqueueSessionUserMessageWithDisposition;
          if (run?.sessionId !== null && !enqueue) return { ok: false, errorCode: 'execution_run_host_action_unavailable', error: 'Canonical Session Pending admission is unavailable' };
          const host = {
            runId, input, cwd: this.cwd, runs: this.runs, controllers: this.controllers,
            readNativeOfferedModel: resolution.readNativeOfferedModel,
            nativeModelRegistry: resolution.nativeModelRegistry,
            acpCatalogSnapshot: (await accountSnapshotResolver?.())?.acpCatalog,
            startRun: (params: ExecutionRunManagerStartParams) => this.startWithRetainedRuntime({ ...params, requestedBy,
              ...(opts?.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
              ...(opts?.causalPermissionAuthority ? { causalPermissionAuthority: opts.causalPermissionAuthority } : {}) },
              undefined, { resolveAccountSettingsSnapshot: accountSnapshotResolver }),
            ensureRun: (id: string) => this.ensure(id, { resume: true,
              resolveAccountSettingsSnapshot: accountSnapshotResolver,
              ...(opts?.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
              ...(opts?.causalPermissionAuthority ? { causalPermissionAuthority: opts.causalPermissionAuthority } : {}) }),
            waitForTerminal: (id: string, signal: AbortSignal) => this.waitForTerminal(id, { signal }),
            enqueueInput: async ({ runId: id, text, localId }: Readonly<{ runId: string; text: string; localId: string }>): Promise<ReviewNarrationInputAdmission> => {
              const target = this.runs.get(id);
              // The owner's own request isn't limited. Anybody else's names its limits, or gets no more than the Run itself.
              const work = target && (opts?.causalPermissionAuthority || opts?.requestedBy !== 'account_owner')
                ? readExecutionRunWorkAuthority(target, opts?.causalPermissionAuthority) : undefined;
              if (target?.sessionId !== null) return enqueue!.call(this.sessionInteractionHost!.session,
                { text, localId, ...(requester || work ? { inputAdmission: buildTrustedHostSessionInputAdmissionV1(null, requester,
                  work?.admittedPermissionCeiling) } : {}),
                  recipient: { kind: 'execution_run' as const, runId: id }, requestedAction: { v: 1 as const, kind: 'enqueue' as const } });
              // Detached turns use the incumbent Run sender and its exact input custody.
              const sent = await this.takeTurn(id, { message: text, localInputId: localId, requestedBy,
                ...(opts?.causalPermissionAuthority ? { causalPermissionAuthority: opts.causalPermissionAuthority } : {}),
                ...(opts?.effectiveCallerPermissionMode !== undefined ? { effectiveCallerPermissionMode: opts.effectiveCallerPermissionMode } : {}) });
              if (sent.ok) return { status: 'accepted', localId };
              return { status: !sent.errorCode || isActionOutcomeUnknownErrorCodeV1(sent.errorCode) ? 'outcomeUnknown' : 'rejected',
                code: sent.errorCode ?? 'narration_input_admission_unknown', message: sent.error, failureCause: sent.failureCause };
            },
            onStateUpdated: (id: string) => this.emitPublicStateUpdated(id),
            failNarration: async (id: string, inputId: string | undefined, code: string, message: string) => {
              const controller = this.controllers.get(id);
              if (controller?.kind !== 'backend' || controller.cancelled) return;
              const publication = await this.resolveExecutionRunProfileCatalog(run?.backendTarget, id);
              try { await publishExecutionRunTurn({ runId: id, turnId: inputId ?? `review-narration-failed:${id}`, ...(inputId ? { inputIds: [inputId] } : {}),
                rawText: '', finishedAtMs: this.getNowMs(), diagnostic: { code, message }, controller,
                controllers: this.controllers, runs: this.runs, profileCatalog: publication.profileCatalog,
                sendAcp: this.sendAcp, parentProvider: this.parentProvider,
                reviewComments: this.reviewComments,
                onPublicStateUpdated: (updatedId) => this.emitPublicStateUpdated(updatedId) });
              } finally { await publication.release?.(); }
            },
          };
          return actionId === 'review.walkthrough' ? await applyReviewWalkthroughAction(host) : await applyReviewExplainFindingsAction(host);
        },
        onVoiceAgentWelcomed: async (welcomedRunId, welcomedEpoch) => {
          if (this.runs.get(welcomedRunId)?.sessionId === null) return;
          const callback = this.onVoiceAgentWelcomed;
          if (!callback) return;
          const publicRun = this.getPublic(welcomedRunId);
          if (!publicRun) return;
          await callback(publicRun, welcomedEpoch);
        },
      });
    } finally {
      await resolution.release?.();
    }
  }
}
