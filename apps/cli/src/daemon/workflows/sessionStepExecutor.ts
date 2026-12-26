import { readAgentSessionCloudLaunchV1, readRetainedProviderSessionIdV1 } from '@happier-dev/protocol/runtime';
import { readActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { StoredCredentials } from '@/persistence';
import { logger } from '@/ui/logger';
import { readRequesterSessionCustodyRefusalCode } from '@/daemon/sessionEncryption/requesterCurrentness';
import { parsePermissionIntentAlias, resolveAgentExecutionTargetFromSessionMetadata } from '@happier-dev/agents';
import { buildExecutionRunResultContractPrompt } from '@happier-dev/protocol/execution/runs/resultContract';
import { zodSchemaToJsonSchemaObject } from '@happier-dev/protocol/actions/actionInputJsonSchema';
import { ReviewModelOutputV1Schema } from '@happier-dev/protocol/reviews/reviewModelOutputV1';
import { ReviewSessionInputV1Schema } from '@happier-dev/protocol/reviews/reviewRoundActionsV1';
import { REVIEW_CURRENT_FINDINGS_GUIDANCE } from '@/agent/reviews/prompt/buildStandardReviewPrompt';
import { resolveWorkflowStepResultContractV1, WORKFLOW_SESSION_AUTHORING_SELECTION_FIELD_IDS } from '@happier-dev/protocol/workflows/workflowV1';
import { EXISTING_SESSION_FIELD_APPLICATIONS } from '@happier-dev/protocol/sessions/authoring/existingSessionFieldApplication';
import { deriveWorkflowSessionInputLocalIdV2 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { areSessionCapabilitySelectionsEquivalentV1 } from '@happier-dev/protocol/reach/sessionCapabilitySelectionV1';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { formatWorkflowStepSessionTitle } from '@happier-dev/protocol/workflows/workflowStepLabel';
import type { SessionInputAttention } from '@/session/services/sessionInputAttention';
import { cancelSessionInput } from '@/session/services/cancelSessionInput';
import { discardPendingQueueV2Messages, readPendingQueueV2DeliveryStatusByLocalIdFromServer, withdrawPendingQueueV2Message } from '@/api/session/pendingQueueV2Transport';
import { readAdmittedAgentCatalogSnapshotForRequest } from '@/agent/catalog/snapshot';
import { resolveSessionCreationAgentTarget } from '@/session/creation/resolveSessionCreationAgentTarget';
import type { CreateSpawnedSessionParams } from '@/session/services/createSpawnedSession';
import { buildSessionCreationCorrespondence } from '@/session/shared/sessionCreationCorrespondence';
import type { ManagedSessionDirectoryIntentV1, SessionDirectoryIntentV1 } from '@happier-dev/protocol/sessions/creation/sessionDirectoryIntentV1';
import { createSessionCreationSpawnNonce } from '@/session/shared/spawnNonce';
import {
  createWorkflowStepAccountSettingsScope,
  deriveWorkflowSessionCreationTag,
  resolveScopedWorkflowOriginSessionRoles,
  resolveScopedWorkflowTeamSummary,
  type WorkflowRunSessionStartupScope,
  type WorkflowStepAccountSettingsScope,
} from './workflowSessionStartup';
import { isSessionNamedByHeldWorkflowStart, readHeldWorkflowStepAccounts } from './heldWorkflowStepSession';
import { resolveWorkflowSessionLaunch } from './sessionStepLaunch';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import type { ActionCompletionOperation } from '@happier-dev/protocol/actions/actionCompletion';
import { projectNativeJsonValueForTransport, sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { projectSessionRuntimeIssueMetadataV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueMetadataV1';
import type { SessionLifecycleStateReason } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { rethrowWorkflowSessionStartupFailure } from './workflowSessionStartupFailure';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { canonicalAbsolutePathsEqual } from '@/utils/path/expandHomeDirPath';
import type {
  WorkflowAuthoredProducerRef,
  WorkflowProgressEnvelopeV1,
  WorkflowSessionAuthoringSelection,
  WorkflowStepExecutionSelection,
  WorkflowWorkspaceDescriptorV1,
  WorkflowSessionLaunchFieldId,
} from '@happier-dev/protocol/workflows';
import { WORKFLOW_SESSION_LAUNCH_FIELD_IDS } from '@happier-dev/protocol/workflows';
import { readAuthoredSessionModelSelection } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import type { ResolvedRoleV1, SessionAwarenessOriginV1, SessionInitialAccessDraftV1, SessionOwnerModeCatalogV2, SessionRolesV1 } from '@happier-dev/protocol';
import { assertNonEscalatingPermissionMode } from '@happier-dev/protocol/actions/permissionPrivilege';
import { resolveInheritedApprovalProfileIdV1, workflowApprovalProfileReachesStepV1 } from '@happier-dev/protocol/actions/approvalProfiles';
import {
  classifyWorkflowAbort,
  assertWorkflowAdmissionSignal,
  WorkflowRuntimeInterruption,
  type WorkflowStepExecutionResult,
  type WorkflowStepExecutor,
  type WorkflowStepPreparer,
  type WorkflowActionExecutor,
} from './coordinator';
import { ActionApprovalRequestCreatedResultSchema, isActionOutcomeUnknownErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readWorkflowActionApprovalSettlement } from './actionApproval';
import {
  classifyWorkflowSessionInputResult,
  enqueueWorkflowSessionInput,
  observeWorkflowSessionInputResult,
  workflowRuntimeFailureKind,
} from './stepExecution';
import { resolveWorkflowConversationSelection, WorkflowSessionCompositionError, type WorkflowConversationBinding } from './workflowConversation';
export { WorkflowSessionCompositionError } from './workflowConversation';
import type { WorkflowProducerBinding } from './workflowScopeBinding';
import { resolveSessionRuntimeSnapshot, type SessionRuntimeSnapshot } from '@/daemon/sessions/runtimeSnapshot/resolveSessionRuntimeSnapshot';
import { requestInactiveSessionResume } from '@/session/services/requestInactiveSessionResume';
import { callExactMachineRpc } from '@/session/transport/rpc/machineRpc';
import { consumeVerifiedWorkflowSessionAuthorization, resolveWorkflowAuthorizedSession } from './invocationRecoveryObserver';
import { resolveSessionModeOverrideValue } from '@/agent/runtime/permissions/modeFromMetadata';
import { buildAcpConfigOptionOverridesV1 } from '@happier-dev/protocol/sessions/metadata/overrides';
import type { SessionSpawnNewSelectionV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewSelectionV2';
import { isServerProfileHomeIdentity } from '@/server/serverProfiles';
import { createDiscussionActionDeps } from '@/discussions/discussionActionDeps';
import { askBeforeSessionStepInput, describeSessionStepAsk, readHeldSessionStepAsk, sessionStepAsksFirst, settleSessionStepAsk } from './sessionStepAsk';
import { admitEnrolledStepSessionCalls, isEnrolledRunCredentials } from './enrolledStepSession';
import { projectWorkflowSessionReviewResult, readWorkflowSessionReviewStep, type WorkflowSessionReviewInput } from './reviewSessionStep';
import { DiscussionInviteResultV1Schema } from '@happier-dev/protocol/discussions/actions';
import { DiscussionParticipantsListResponseV1Schema } from '@happier-dev/protocol/discussions/participants';
import type { WorkflowAcceptedOriginV1 } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import { materializeActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { SessionModelSelectionV1Schema } from '@happier-dev/protocol/providers/selection/v1';
import { projectSessionAuthoringTerminalForSpawn } from '@/terminal/runtime/terminalConfig';
import type { WorkflowConversationUnavailableDetailsV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import type { ActionExecutorContext } from '@happier-dev/protocol';
import {
  SessionSpawnNewInputV2BaseSchema, SessionSpawnNewInputV2Schema, projectSessionSpawnNewActionInputV2,
  type SessionSpawnNewActionInputV2,
} from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import type { SessionSpawnNewActionResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';

/**
 * The profile a step asks of the Session it runs in: its own, else the one its Run was admitted with. A profile chosen
 * on the trigger is for the work the Run starts, so a step that received none keeps its Session's own.
 */
function readAdmittedStepApprovalProfileId(
  execution: Pick<WorkflowSessionAuthoringSelection, 'approvalProfileId'>,
  origin: Pick<WorkflowAcceptedOriginV1, 'actionPolicy'> | undefined,
): string | null | undefined {
  if (execution.approvalProfileId !== undefined) return execution.approvalProfileId;
  return workflowApprovalProfileReachesStepV1(origin?.actionPolicy?.approvalProfileSource ?? 'none', true)
    ? origin?.actionPolicy?.approvalProfileId : undefined;
}

function workflowSessionResumeOptions(
  selection: WorkflowStepExecutionSelection,
  modelSelection = readAuthoredSessionModelSelection(selection),
): NonNullable<Parameters<typeof requestInactiveSessionResume>[0]['incomingOptions']> {
  const terminal = projectSessionAuthoringTerminalForSpawn(selection.terminal);
  return {
    ...(selection.environmentVariables ? { environmentVariables: selection.environmentVariables } : {}),
    ...(selection.providerSessionResume ? { resume: selection.providerSessionResume.providerSessionId } : {}),
    ...(selection.permissionMode ? { permissionMode: parsePermissionIntentAlias(selection.permissionMode) ?? undefined } : {}),
    ...(selection.permissionModeUpdatedAt === undefined ? {} : { permissionModeUpdatedAt: selection.permissionModeUpdatedAt }),
    ...(modelSelection ? { modelSelection } : {}),
    ...(selection.profileId ? { profileId: selection.profileId } : {}),
    ...(terminal ? { terminal } : {}),
    ...(selection.windowsRemoteSessionLaunchMode ? { windowsRemoteSessionLaunchMode: selection.windowsRemoteSessionLaunchMode } : {}),
    ...(selection.windowsRemoteSessionConsole ? { windowsRemoteSessionConsole: selection.windowsRemoteSessionConsole } : {}),
    ...(selection.windowsTerminalWindowName ? { windowsTerminalWindowName: selection.windowsTerminalWindowName } : {}),
    ...(selection.acpSessionModeId ? { agentModeId: selection.acpSessionModeId } : {}),
    ...(selection.capabilitySelection ? { capabilitySelection: selection.capabilitySelection } : {}),
    ...(selection.connectedServices ? { connectedServices: selection.connectedServices } : {}),
    ...(selection.transcriptStorage ? { transcriptStorage: selection.transcriptStorage } : {}),
    ...(selection.runtimeDescriptorV1 ? { runtimeDescriptorV1: selection.runtimeDescriptorV1 } : {}),
    ...(selection.sessionConfigOptionOverrides ? { sessionConfigOptionOverrides: selection.sessionConfigOptionOverrides } : {}),
  };
}

export type PreparedWorkflowSessionConversation = Readonly<{
  kind: 'workflow_session_conversation';
  existing: WorkflowSessionConversation | null;
  inputPath?: 'origin_session';
}>;

export type WorkflowSessionConversation = Readonly<{
  sessionId: string;
  machineId: string;
  directory: string;
  agentTarget?: WorkflowSessionAuthoringSelection['agentTarget'];
  runtimeSelection?: WorkflowSessionAuthoringSelection;
  /** Authenticated applied-mode catalog; desired launch intent is not evidence. */
  sessionModes?: SessionOwnerModeCatalogV2;
  /** Authenticated Session role configuration used by scoped trigger admission. */
  sessionRoles?: SessionRolesV1;
  runtimeSnapshot?: Pick<SessionRuntimeSnapshot, 'permissionMode' | 'modelSelection' | 'teamModelSelection'>;
  /** Session-owned creation facts, retained across shared inputs and recovery. */
  origin?: SessionAwarenessOriginV1;
  workDepth?: number;
}>;

/** A fresh managed birth reports its Session id without presenting the Run's directory as its own. */
type MaterializedWorkflowSessionConversation = Omit<WorkflowSessionConversation, 'directory'> & Readonly<{ directory?: string }>;

export type CreateFreshWorkflowSessionConversation = (params: Readonly<{
  selection: Omit<Parameters<WorkflowStepExecutor>[0]['execution'], 'conversation' | 'workspace'>;
  directory?: ManagedSessionDirectoryIntentV1;
  launch?: SessionSpawnNewSelectionV2;
  workspace: WorkflowWorkspaceDescriptorV1;
  creationKey: string;
  initialTitle?: string;
  /** The accepted selected Role, never re-resolved from mutable Settings. */
  frozenRole?: ResolvedRoleV1;
  admittedPresetSecretBindingsV1?: ActionExecutorContext['admittedPresetSecretBindingsV1'];
  initialTriggers?: Parameters<WorkflowStepExecutor>[0]['initialTriggers'];
  observationOnly?: boolean;
  retainedStartupOperation?: ActionCompletionOperation;
  retainedStartupOperationSnapshot?: unknown;
  startupAuthorization?: Parameters<WorkflowStepExecutor>[0]['authorization'];
  origin?: WorkflowAcceptedOriginV1;
  retainedInvitationApproval?: Extract<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'action' }>;
  onInvitationApproval?: (execution: Extract<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'action' }>) => Promise<void>;
  onStartupObservation?: (operation: ActionOperationSnapshotV1, serverId: string) => Promise<void>;
  /** Explicit empty tool list enforced for tool-free decisionMode steps. */
  tools?: readonly [];
  signal?: AbortSignal;
}> & Pick<Parameters<WorkflowStepExecutor>[0], 'source' | 'sourceKey' | 'frozenChildrenSavedBy' | 'automationCause' | 'workflowApprovalProfileSource'>) => Promise<MaterializedWorkflowSessionConversation>;

/** Installed original Session startup custody, never an alternate creator. */
export type WorkflowSessionStartup = (input: Readonly<{
  creationKey: string;
  request: CreateSpawnedSessionParams;
  retainedOperation?: ActionCompletionOperation;
  retainedOperationSnapshot?: unknown;
  authorization?: Parameters<WorkflowStepExecutor>[0]['authorization'];
  /** Private original Action admission; retained startup observes its existing decision. */
  actionAdmission?: Readonly<{ input: SessionSpawnNewActionInputV2; context: ActionExecutorContext;
    /** Portable definitions retain explicit native authentication as null. */
    connectedServices?: null;
    sessionPlacement?: import('@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1').SessionPlacementSelectionV1;
    projectFiles?: import('@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1').SessionProjectFilesV1;
  }>;
  /** Whether the accepted Run's definition has the step with this name. A held Run starts no Session without it. */
  isAcceptedStep?: (creationKey: string) => boolean;
  /** Run-claim-scoped reuse of startup harness and /v1/features; cleared on claim abort. */
  runStartupScope?: WorkflowRunSessionStartupScope;
  /** Per-child-step-admission Account settings reuse (shared within one child step only). */
  stepAccountSettingsScope?: WorkflowStepAccountSettingsScope;
  onObservation?: (operation: ActionOperationSnapshotV1) => Promise<void>;
}>) => Promise<Readonly<{ sessionId: string;
  /** What the start itself answered, such as whether the Session took its first message. */
  started?: Extract<SessionSpawnNewActionResultV1, { type: 'success' }> }>>;

/**
 * Binds workflow fresh-conversation creation to the same target preparation,
 * Agent catalog, Connected Service defaulting, credential/currentness and
 * create-or-rejoin owners as ordinary authored Sessions.
 */
export function createProductionFreshWorkflowSessionConversation(deps: Readonly<{
  credentials: StoredCredentials;
  serverId: string;
  /** Portable identity of the same Home as the Session transport profile. */
  serverIdentityId?: string;
  machineId: string;
  /** Accepted Run depth, shared by every retry and recovery. */
  workDepth: number;
  originRunId: string;
  /** Saved host selection frozen into the accepted Run, separate from its portable definition. */
  sessionPlacement?: import('@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1').SessionPlacementSelectionV1;
  /** Effective private default frozen in the accepted Run, separate from authored placement. */
  projectFiles?: import('@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1').SessionProjectFilesV1;
  /** Accepted Session origin, when the Workflow was started under a lead. */
  originSessionId?: string;
  /** That Session's own Agent started the Run. Otherwise its steps' Sessions leave the lead asleep. */
  startedByOriginAgent?: boolean;
  /** Only selected model participants acquire C3 slot ownership. */
  discussionOrigin?: WorkflowAcceptedOriginV1['discussion'];
  /** Frozen Run visibility, not the Workflow's mutable access document. */
  visibleTeamId?: string | null;
  machineAdmissionTransport: NonNullable<Parameters<typeof enqueueWorkflowSessionInput>[0]['machineAdmissionTransport']>;
  sessionStartup?: WorkflowSessionStartup;
  /** Run-claim-scoped reuse of startup harness and /v1/features; cleared on claim abort. */
  runStartupScope?: WorkflowRunSessionStartupScope;
  /** The Run's canonical Action policy and approval/replay owner. */
  action?: WorkflowActionExecutor;
}>): CreateFreshWorkflowSessionConversation {
  const isCurrentHome = (serverId: string) => serverId === deps.serverId || serverId === deps.serverIdentityId
    || isServerProfileHomeIdentity(deps.serverId, serverId);
  return async ({ selection: authoredSelection, directory: managedDirectory, launch, workspace, creationKey, initialTitle, frozenRole, admittedPresetSecretBindingsV1, initialTriggers, observationOnly, retainedStartupOperation, retainedStartupOperationSnapshot, startupAuthorization, origin: acceptedOrigin, source, sourceKey, frozenChildrenSavedBy, automationCause, workflowApprovalProfileSource, retainedInvitationApproval, onInvitationApproval, onStartupObservation, tools, signal }) => {
    signal?.throwIfAborted();
    if (workspace.machineId !== deps.machineId) {
      throw new WorkflowSessionCompositionError('target_unavailable');
    }
    if (launch) {
      if (readAgentSessionCloudLaunchV1(launch.configuration)) {
        throw new WorkflowSessionCompositionError('cloud_placement_unsupported');
      }
      if (!await isCurrentHome(launch.executionTarget.serverId) || launch.executionTarget.machineId !== deps.machineId
        || launch.directory.kind !== 'path'
        || launch.checkoutCreationDraft != null) {
        throw new WorkflowSessionCompositionError('target_unavailable');
      }
      // Participant selection freezes the model recipe. The resolved step workspace
      // owns placement, including generated worktrees; never mutate the frozen input.
      launch = resolveWorkflowSessionLaunch({ launch, selection: authoredSelection, workspace });
    }
    if (launch?.roleId && frozenRole?.roleId !== launch.roleId) {
      throw new WorkflowSessionCompositionError('role_target_unavailable');
    }
    // A participant's frozen launch wins; the authored step (or its defaults) fills each New Session
    // choice it leaves open. Both carry the Session spawn selection's own field names.
    const sessionChoices = Object.fromEntries(WORKFLOW_SESSION_LAUNCH_FIELD_IDS.map(field => [field,
      launch?.[field] !== undefined ? launch[field] : authoredSelection[field]])) as Pick<SessionSpawnNewSelectionV2, WorkflowSessionLaunchFieldId>;
    if (sessionChoices.primaryTeamId !== undefined && deps.visibleTeamId && sessionChoices.primaryTeamId !== deps.visibleTeamId) {
      throw new WorkflowSessionCompositionError('target_unavailable');
    }
    const launchConfiguration = launch?.configuration;
    const workspaceWrites = authoredSelection.workspaceWrites ?? launchConfiguration?.workspaceWrites;
    const retainedProviderSessionId = readRetainedProviderSessionIdV1(launchConfiguration?.providerSessionResume);
    const configuredModelSelection = launch && launchConfiguration?.model.value
      ? SessionModelSelectionV1Schema.parse({ v: 1, updatedAt: launchConfiguration.model.updatedAtMs,
        ref: { agentTargetKey: buildBackendTargetKeyV2(launch.agentTarget), providerConnectionId: null,
          modelId: launchConfiguration.model.value } }) : undefined;
    const chosenSelection: Omit<WorkflowStepExecutionSelection, 'conversation' | 'workspace'> = launch ? {
      agentTarget: launch.agentTarget,
      ...(launch.projectContext ? { projectContext: launch.projectContext } : {}),
      ...(launch.modelSelection ?? configuredModelSelection
        ? { modelSelection: launch.modelSelection ?? configuredModelSelection } : {}),
      ...(launch.profileId ? { profileId: launch.profileId } : {}),
      ...(authoredSelection.approvalProfileId !== undefined ? { approvalProfileId: authoredSelection.approvalProfileId }
        : launch.approvalProfileId === undefined ? {} : { approvalProfileId: launch.approvalProfileId }),
      ...(launch.permissionMode ?? launchConfiguration?.permissionIntent.value
        ? { permissionMode: launch.permissionMode ?? launchConfiguration?.permissionIntent.value ?? undefined }
        : {}),
      ...(launchConfiguration ? { permissionModeUpdatedAt: launchConfiguration.permissionIntent.updatedAtMs,
        sessionConfigOptionOverrides: buildAcpConfigOptionOverridesV1({
          updatedAt: Math.max(launchConfiguration.mode.updatedAtMs, launchConfiguration.model.updatedAtMs,
            launchConfiguration.permissionIntent.updatedAtMs,
            ...Object.values(launchConfiguration.options).map(option => option.updatedAtMs)),
          overrides: Object.fromEntries(Object.entries(launchConfiguration.options)
            .map(([id, option]) => [id, { value: option.value, updatedAt: option.updatedAtMs }])),
        }),
        ...(retainedProviderSessionId !== undefined ? {
          providerSessionResume: { kind: 'provider_session.v1' as const, providerSessionId: retainedProviderSessionId },
        } : {}),
      } : {}),
      ...(launch.agentModeId ?? launchConfiguration?.mode.value
        ? { acpSessionModeId: launch.agentModeId ?? launchConfiguration?.mode.value ?? undefined } : {}),
      ...(launch.connectedServices !== undefined ? { connectedServices: launch.connectedServices } : {}),
      ...(launch.capabilitySelection ? { capabilitySelection: launch.capabilitySelection } : {}),
      ...(launch.transcriptStorage ? { transcriptStorage: launch.transcriptStorage } : {}),
      ...(launch.initialToolCalls !== undefined ? { initialToolCalls: launch.initialToolCalls } : {}),
      ...(launch.codingPromptBehaviorOverrides !== undefined ? { codingPromptBehaviorOverrides: launch.codingPromptBehaviorOverrides } : {}),
      ...(launch.terminal ? { terminal: launch.terminal } : {}),
      ...(tools !== undefined
        ? { allowedTools: [...tools], unlistedTools: 'deny' as const }
        : {
            ...(launch.allowedTools ?? launchConfiguration?.allowedTools
              ? { allowedTools: launch.allowedTools ?? launchConfiguration?.allowedTools } : {}),
            ...(launch.unlistedTools ?? launchConfiguration?.unlistedTools
              ? { unlistedTools: launch.unlistedTools ?? launchConfiguration?.unlistedTools } : {}),
          }),
    } : tools !== undefined
      ? { ...authoredSelection, allowedTools: [...tools], unlistedTools: 'deny' as const }
      : authoredSelection;
    const stepAccounts = readHeldWorkflowStepAccounts(deps.credentials, chosenSelection);
    const selection = stepAccounts === undefined ? chosenSelection : { ...chosenSelection, connectedServices: stepAccounts };
    const discussionParticipant = deps.discussionOrigin && launch
      ? { discussionId: deps.discussionOrigin.discussion.discussionId, participantSlotId: creationKey }
      : undefined;
    const origin: SessionAwarenessOriginV1 = discussionParticipant
      ? { kind: 'discussion', discussionParticipant } : { kind: 'run_step', runId: deps.originRunId };
    const discussionAction = discussionParticipant ? createDiscussionActionDeps({ credentials: deps.credentials,
      serverId: deps.serverId, serverHttpBaseUrl: resolveServerHttpBaseUrl() }).discussionAction : undefined;
    if (discussionParticipant && deps.discussionOrigin) {
      const sameHome = deps.discussionOrigin.discussion.serverId === deps.serverId
        || await isServerProfileHomeIdentity(deps.serverId, deps.discussionOrigin.discussion.serverId);
      if (!sameHome) throw new WorkflowSessionCompositionError('target_unavailable');
    }
    if (!retainedStartupOperation && (!deps.action || !startupAuthorization || !deps.sessionStartup)) {
      throw new WorkflowSessionCompositionError('approval_context_unavailable');
    }
    const buildStartupContext = async (role?: typeof frozenRole): Promise<ActionExecutorContext> => {
      return await deps.action!.buildContext({ runId: deps.originRunId, authorization: startupAuthorization!,
        workDepth: deps.workDepth, workspace, sessionStartup: true, ...(acceptedOrigin ? { origin: acceptedOrigin } : {}),
        ...(source ? { source } : {}), ...(sourceKey ? { sourceKey } : {}), ...(frozenChildrenSavedBy ? { frozenChildrenSavedBy } : {}),
        ...(automationCause ? { automationCause } : {}),
        ...(workflowApprovalProfileSource ? { workflowApprovalProfileSource } : {}),
        ...(selection.approvalProfileId === undefined ? {} : { approvalProfileId: selection.approvalProfileId }),
        ...(deps.originSessionId ? { originSessionId: deps.originSessionId } : {}),
        ...(role ? { role } : {}), ...(signal ? { signal } : {}) });
    };
    let discussionStartupContext: ActionExecutorContext | undefined;
    if (discussionParticipant && launch && !retainedStartupOperation) {
      const context = await buildStartupContext();
      const actionRequestId = `${creationKey}:discussion.invite`;
      const policy = acceptedOrigin?.actionPolicy;
      const { authenticatedStarterV1, authenticatedStarterPolicySurface, startApprovedByOwner } =
        context.actionCaller?.kind === 'workflowRun' ? context.actionCaller : {};
      const actionContext = { ...context,
        ...(policy?.actionsSettings ? { actionsSettings: policy.actionsSettings } : {}),
        authority: 'account_automation' as const,
        actionRequestId, actionCaller: { kind: 'workflowRun' as const,
        runId: deps.originRunId, authorization: startupAuthorization!,
        ...(authenticatedStarterV1 ? { authenticatedStarterV1 } : {}),
        discussionModelReservation: {
          ...discussionParticipant, ...(policy?.surface ? { policySurface: policy.surface } : {}),
        } } };
      discussionStartupContext = actionContext;
      const input = { discussionId: discussionParticipant.discussionId,
        participant: { kind: 'model', participantSlotId: creationKey, launch: projectNativeJsonValueForTransport(launch) } };
      const execute = async (actionId: 'discussion.invite' | 'approval.request.get', input: unknown,
        invocationContext: ActionExecutorContext = actionContext) => {
        const prepared = await deps.action!.executor.prepare(actionId, input, invocationContext);
        return prepared.kind === 'ready' ? await prepared.invocation.run() : prepared.result;
      };
      const settleApproval = async (execution: NonNullable<typeof retainedInvitationApproval>) => {
        const settled = await readWorkflowActionApprovalSettlement({ runId: deps.originRunId, execution,
          read: async artifactId => { const observed = await execute('approval.request.get', { artifactId });
            return observed.ok ? observed.result : null; } });
        if (settled?.kind === 'completed') return settled.result;
        if (settled?.kind === 'unresolved' && settled.code === 'approval_required' && deps.action?.observeApproval) {
          const approval = ActionApprovalRequestCreatedResultSchema.parse(execution.output);
          const observed = await deps.action.observeApproval({ artifactId: approval.artifactId, actionRequestId,
            ...(startupAuthorization ? { authorization: startupAuthorization } : {}), signal: signal ?? new AbortController().signal });
          if (!observed.ok) throw new WorkflowSessionCompositionError(observed.errorCode);
          return observed.result;
        }
        throw new WorkflowSessionCompositionError(settled?.code ?? 'approval_unavailable');
      };
      let result: unknown;
      if (retainedInvitationApproval) {
        if (retainedInvitationApproval.actionRequestId !== actionRequestId
          || createCanonicalJsonSigningInput(retainedInvitationApproval.input) !== createCanonicalJsonSigningInput(input)) {
          throw new WorkflowSessionCompositionError('approval_unavailable');
        }
        result = await settleApproval(retainedInvitationApproval);
      } else {
        const invoked = await execute('discussion.invite', input, { ...actionContext, actionCaller: {
          ...actionContext.actionCaller,
          ...(authenticatedStarterPolicySurface ? { authenticatedStarterPolicySurface } : {}),
          ...(startApprovedByOwner ? { startApprovedByOwner } : {}),
        } });
        if (!invoked.ok) throw new WorkflowSessionCompositionError(invoked.errorCode);
        const approval = ActionApprovalRequestCreatedResultSchema.safeParse(invoked.result);
        if (approval.success) {
          if (approval.data.actionId !== 'discussion.invite') throw new WorkflowSessionCompositionError('invalid_action_output');
          const execution = { kind: 'action' as const, actionId: 'discussion.invite', actionRequestId,
            localInputId: creationKey, input, output: approval.data };
          await onInvitationApproval?.(execution);
          if (deps.action?.observeApproval) {
            const observed = await deps.action.observeApproval({ artifactId: approval.data.artifactId, actionRequestId,
              ...(startupAuthorization ? { authorization: startupAuthorization } : {}), signal: signal ?? new AbortController().signal });
            if (!observed.ok) throw new WorkflowSessionCompositionError(observed.errorCode);
            result = observed.result;
          } else {
            result = await settleApproval(execution);
          }
        } else result = invoked.result;
      }
      const reserved = DiscussionInviteResultV1Schema.safeParse(result);
      if (!reserved.success || reserved.data.discussionId !== discussionParticipant.discussionId
        || reserved.data.modelParticipant?.participant.participantSlotId !== creationKey) {
        throw new WorkflowSessionCompositionError(result && typeof result === 'object' && 'errorCode' in result
          && typeof result.errorCode === 'string' ? result.errorCode : 'discussion_subject_ineligible');
      }
      // An uncertain retry preserves a person's intervening policy decision;
      // reservation must never silently switch reads-only back to speaking.
      if (reserved.data.modelParticipant.answerPolicy !== 'when_addressed') {
        throw new WorkflowSessionCompositionError('discussion_answer_policy_denied');
      }
      signal?.throwIfAborted();
    }
    const confirmDiscussionBinding = async (sessionId: string) => {
      if (!discussionParticipant || !discussionAction) return;
      const result = await discussionAction({ actionId: 'discussion.participants.list',
        input: { discussionId: discussionParticipant.discussionId },
        context: { serverId: deps.serverId, surface: 'api', authority: 'account_automation' },
        ...(signal ? { signal } : {}),
      });
      const roster = DiscussionParticipantsListResponseV1Schema.safeParse(result);
      const participant = roster.success && roster.data.discussionId === discussionParticipant.discussionId
        ? roster.data.participants.find(row => row.participant.kind === 'model'
          && row.participant.participantSlotId === discussionParticipant.participantSlotId) : undefined;
      if (!participant || !('sessionId' in participant) || participant.sessionId !== sessionId) {
        throw new WorkflowSessionCompositionError('discussion_subject_ineligible');
      }
      if (participant.answerPolicy !== 'when_addressed') throw new WorkflowSessionCompositionError('discussion_answer_policy_denied');
      signal?.throwIfAborted();
    };
    // The plugin list may have failed when the daemon started. A cold computer can read it only now, while it holds the Run.
    if (selection.agentTarget) await readAdmittedAgentCatalogSnapshotForRequest({
      pluginId: selection.agentTarget.identity.pluginId, ...(signal ? { signal } : {}) });
    const resolvedAgent = selection.agentTarget
      ? resolveSessionCreationAgentTarget(selection.agentTarget)
      : null;
    if (!resolvedAgent) throw new WorkflowSessionCompositionError('target_unavailable', 'target_unavailable',
      undefined, undefined, undefined,
      readActionFailureCauseV1({ phase: 'session.agent_target', errorClass: 'Error', errorCode: 'agent_contribution_unavailable', httpStatus: null }));
    if (retainedStartupOperation) {
      if (!deps.sessionStartup) throw new WorkflowSessionCompositionError('workflow_session_startup_observation_unavailable');
      const created = await deps.sessionStartup({ creationKey, retainedOperation: retainedStartupOperation,
        retainedOperationSnapshot: retainedStartupOperationSnapshot,
        ...(startupAuthorization ? { authorization: startupAuthorization } : {}),
        request: { credentials: deps.credentials, serverId: deps.serverId, machineId: deps.machineId,
          directory: workspace.directory, spawnNonce: creationKey,
          agentTarget: selection.agentTarget ?? undefined, backendTarget: resolvedAgent.backendTarget,
          ...(signal ? { signal } : {}) },
        ...(onStartupObservation ? { onObservation: operation => onStartupObservation(operation, deps.serverId) } : {}) });
      await confirmDiscussionBinding(created.sessionId);
      return { sessionId: created.sessionId, machineId: deps.machineId, directory: workspace.directory,
        origin, workDepth: deps.workDepth + 1 };
    }
    // The Workflow workspace owner has already realized the checkout. Session
    // target preparation and unset defaults belong to the admitted spawn below.
    const connectedServices = selection.connectedServices;
    const terminal = projectSessionAuthoringTerminalForSpawn(selection.terminal);
    const permissionMode = selection.permissionMode
      ? parsePermissionIntentAlias(selection.permissionMode)
      : null;
    if (selection.permissionMode && !permissionMode) {
      throw new WorkflowSessionCompositionError('target_unavailable');
    }
    const authoredModel = readAuthoredSessionModelSelection({
      agentTarget: selection.agentTarget, modelSelection: selection.modelSelection,
      teamCredentialBindings: sessionChoices.teamCredentialBindings,
    });
    const stepAccountSettingsScope = createWorkflowStepAccountSettingsScope();
    const [team, resolvedOriginSessionRoles, startupContext] = await Promise.all([
      deps.visibleTeamId
        ? resolveScopedWorkflowTeamSummary({
            credentials: deps.credentials,
            serverId: deps.serverId,
            teamId: deps.visibleTeamId,
            runStartupScope: deps.runStartupScope,
            ...(signal ? { signal } : {}),
          })
        : null,
      deps.originSessionId
        ? resolveScopedWorkflowOriginSessionRoles({
            credentials: deps.credentials,
            serverId: deps.serverId,
            originSessionId: deps.originSessionId,
            resolvedAgentBackendTarget: resolvedAgent.backendTarget,
            ...(authoredModel ? { authoredModelId: authoredModel.ref.modelId } : {}),
            permissionMode,
            ...(frozenRole ? { frozenRole } : {}),
            runStartupScope: deps.runStartupScope,
            stepAccountSettingsScope,
            ...(signal ? { signal } : {}),
          })
        : undefined,
      discussionStartupContext ?? buildStartupContext(frozenRole),
    ]);
    const initialAccess: SessionInitialAccessDraftV1 | undefined = team
      ? { grants: [{ subject: { kind: 'team', teamId: team.id }, accessLevel: 'view', canApprovePermissions: false }] }
      : undefined;
    let initialSessionRolesV1: SessionRolesV1 | undefined = resolvedOriginSessionRoles;
    if (frozenRole) initialSessionRolesV1 = { ...(initialSessionRolesV1 ?? {
      overrides: {}, sessionRoles: { [frozenRole.roleId]: frozenRole }, notes: '',
    }), roleId: frozenRole.roleId };
    const approvalProfileId = startupContext?.approvalProfileId !== undefined
      ? startupContext.approvalProfileId
      : selection.approvalProfileId !== undefined || acceptedOrigin?.actionPolicy?.approvalProfileId !== undefined
        ? resolveInheritedApprovalProfileIdV1(selection.approvalProfileId, acceptedOrigin?.actionPolicy?.approvalProfileId)
        : undefined;
    signal?.throwIfAborted();
    const directory: SessionDirectoryIntentV1 = managedDirectory ?? { kind: 'path', path: workspace.directory };
    const request: CreateSpawnedSessionParams = {
      credentials: deps.credentials,
      serverId: deps.serverId,
      machineId: deps.machineId,
      directory: workspace.directory,
      approvedNewDirectoryCreation: false,
      spawnNonce: creationKey,
      ...(observationOnly ? { resumeOnly: true } : {}),
      ...(discussionParticipant ? { originKind: 'discussion', discussionParticipant, discussionParticipantLaunch: launch }
        : { originKind: 'run_step', originRunId: deps.originRunId,
          ...(deps.originSessionId ? { originSessionId: deps.originSessionId,
            manager: { sessionId: deps.originSessionId,
              ...(deps.startedByOriginAgent ? {} : { policy: { preset: 'quiet' as const } }) } } : {}) }),
      ...(team ? {
        initialAccess,
        // Ordinary Team visibility is view-only, not a primary-Team choice.
        // Required Teams use the existing server policy writer and edit floor.
        ...(team.policy.sessionCreationPolicy === 'team_required' ? { primaryTeamId: team.id } : {}),
      } : {}),
      ...(sessionChoices.primaryTeamId !== undefined ? { primaryTeamId: sessionChoices.primaryTeamId } : {}),
      ...(sessionChoices.organizationPlacement ? { organizationPlacement: sessionChoices.organizationPlacement } : {}),
      ...(launch?.placementOrigin ? { placementOrigin: launch.placementOrigin } : {}),
      ...(sessionChoices.secretReferenceOverlay ? { secretReferenceOverlay: sessionChoices.secretReferenceOverlay } : {}),
      ...(sessionChoices.memoryEnabled !== undefined ? { memoryEnabled: sessionChoices.memoryEnabled } : {}),
      workDepth: deps.workDepth + 1,
      ...(initialSessionRolesV1 ? { initialSessionRolesV1 } : {}),
      ...(sessionChoices.title ? { initialTitle: sessionChoices.title } : initialTitle ? { initialTitle } : {}),
      backendTarget: resolvedAgent.backendTarget,
      agentTarget: selection.agentTarget ?? undefined,
      ...(selection.modelSelection ? { modelSelection: selection.modelSelection } : {}),
      ...(selection.profileId ? { profileId: selection.profileId } : {}),
      ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
      ...(selection.environmentVariables ? { environmentVariables: selection.environmentVariables } : {}),
      ...(selection.providerSessionResume ? { resume: selection.providerSessionResume.providerSessionId } : {}),
      ...(permissionMode ? { permissionMode } : {}),
      ...(workspaceWrites !== undefined ? { workspaceWrites } : {}),
      ...(selection.allowedTools !== undefined ? { allowedTools: selection.allowedTools } : {}),
      ...(selection.unlistedTools !== undefined ? { unlistedTools: selection.unlistedTools } : {}),
      ...(selection.permissionModeUpdatedAt === undefined ? {} : { permissionModeUpdatedAt: selection.permissionModeUpdatedAt }),
      ...(selection.acpSessionModeId ? { agentModeId: selection.acpSessionModeId } : {}),
      ...(launchConfiguration ? { agentModeUpdatedAt: launchConfiguration.mode.updatedAtMs } : {}),
      ...(selection.sessionConfigOptionOverrides
        ? { sessionConfigOptionOverrides: selection.sessionConfigOptionOverrides }
        : {}),
      ...(selection.connectedServices
        ? { connectedServices: selection.connectedServices }
        : {}),
      ...(sessionChoices.teamCredentialBindings !== undefined
        ? { teamCredentialBindings: sessionChoices.teamCredentialBindings } : {}),
      ...(selection.capabilitySelection ? { capabilitySelection: selection.capabilitySelection } : {}),
      ...(selection.transcriptStorage ? { transcriptStorage: selection.transcriptStorage } : {}),
      ...(terminal && Object.keys(terminal).length > 0 ? { terminal } : {}),
      ...(selection.windowsRemoteSessionLaunchMode
        ? { windowsRemoteSessionLaunchMode: selection.windowsRemoteSessionLaunchMode }
        : selection.terminal?.windows?.launchMode
          ? { windowsRemoteSessionLaunchMode: selection.terminal.windows.launchMode }
          : {}),
      ...(selection.windowsRemoteSessionConsole
        ? { windowsRemoteSessionConsole: selection.windowsRemoteSessionConsole }
        : selection.terminal?.windows?.console
          ? { windowsRemoteSessionConsole: selection.terminal.windows.console }
          : {}),
      ...(selection.windowsTerminalWindowName
        ? { windowsTerminalWindowName: selection.windowsTerminalWindowName }
        : selection.terminal?.windows?.windowName
          ? { windowsTerminalWindowName: selection.terminal.windows.windowName }
          : {}),
      ...(selection.runtimeDescriptorV1 ? { runtimeDescriptorV1: selection.runtimeDescriptorV1 } : {}),
      machineAdmissionTransport: deps.machineAdmissionTransport,
      ...(signal ? { signal } : {}),
    };
    const baseConfiguration = launchConfiguration ?? (workspaceWrites || selection.sessionConfigOptionOverrides || selection.providerSessionResume ? {
      mode: { value: request.agentModeId ?? null, updatedAtMs: request.agentModeUpdatedAt ?? 0 },
      model: { value: authoredModel?.ref.modelId ?? null, updatedAtMs: authoredModel?.updatedAt ?? 0 },
      permissionIntent: { value: permissionMode ?? null, updatedAtMs: request.permissionModeUpdatedAt ?? 0 },
      options: Object.fromEntries(Object.entries(selection.sessionConfigOptionOverrides?.overrides ?? {})
        .map(([key, option]) => [key, { value: option.value, updatedAtMs: option.updatedAt }])),
      ...(selection.providerSessionResume ? { providerSessionResume: selection.providerSessionResume } : {}),
    } : null);
    const configuration = baseConfiguration && workspaceWrites ? { ...baseConfiguration, workspaceWrites } : baseConfiguration;
    const correspondence = buildSessionCreationCorrespondence({
      identity: { sessionCreationTag: deriveWorkflowSessionCreationTag(deps.serverId, deps.originRunId, creationKey) },
      recipe: { execution: { machineId: deps.machineId, directory },
        organization: request.organizationPlacement ?? { folderId: null, tagIds: [] }, agentTarget: selection.agentTarget!,
        modelSelection: request.modelSelection ?? null, profileId: request.profileId ?? null,
        ...(request.approvalProfileId === undefined ? {} : { approvalProfileId: request.approvalProfileId }),
        ...(request.memoryEnabled !== undefined ? { memoryEnabled: request.memoryEnabled } : {}),
        requestedPermissionMode: permissionMode ?? null, agentModeId: request.agentModeId ?? null, configuration,
        ...(admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1 } : {}),
        ...(selection.initialToolCalls !== undefined ? { initialToolCalls: selection.initialToolCalls } : {}),
        ...(selection.codingPromptBehaviorOverrides !== undefined ? { codingPromptBehaviorOverrides: selection.codingPromptBehaviorOverrides } : {}),
        connectedServices: connectedServices ?? null, capabilitySelection: request.capabilitySelection ?? null,
        transcriptStorage: request.transcriptStorage ?? null, terminal: selection.terminal ?? null,
        ...(discussionParticipant ? { discussionParticipant } : {}),
        ...(request.allowedTools !== undefined ? { allowedTools: request.allowedTools } : {}),
        ...(request.unlistedTools !== undefined ? { unlistedTools: request.unlistedTools } : {}),
        ...(request.agentSessionStartupInstructionsV1 ? { agentSessionStartupInstructionsMarkerV1: {
          v: request.agentSessionStartupInstructionsV1.v, id: request.agentSessionStartupInstructionsV1.id,
          revision: request.agentSessionStartupInstructionsV1.revision,
        } } : {}),
      },
    });
    const creationRequest = { ...request, sessionCreationTag: correspondence.sessionCreationTag,
      sessionCreationCorrespondence: correspondence };
    let placement = deps.sessionPlacement;
    if (placement?.kind === 'machine' && await isCurrentHome(placement.target.serverId)) {
      // The saved placement may name this Home by its portable id. Bind it to the
      // same alias as the execution target; another Home stays named and is refused.
      const source = placement.projectFilesSource;
      placement = {
        ...placement,
        target: { ...placement.target, serverId: deps.serverId },
        ...(source && 'target' in source && await isCurrentHome(source.target.serverId)
          ? { projectFilesSource: { ...source, target: { ...source.target, serverId: deps.serverId } } } : {}),
      };
    }
    const actionAdmission = { context: { ...startupContext,
      ...(deps.serverIdentityId ? { serverIdentityId: deps.serverIdentityId } : {}),
      ...(admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1 } : {}),
    },
      ...(selection.connectedServices === null ? { connectedServices: null } : {}),
      ...(placement ? { sessionPlacement: placement } : {}),
      ...(deps.projectFiles ? { projectFiles: deps.projectFiles } : {}),
      input: projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
        // Project shared authoring fields from their canonical owner. Workflow-only
        // selection keys and unset nullable Workflow defaults are not Action input.
        ...Object.fromEntries(Object.entries(selection).filter(([key, value]) =>
          key in SessionSpawnNewInputV2BaseSchema.shape && value !== undefined
          && (value !== null || key === 'approvalProfileId'))),
        ...launch,
        ...(initialTriggers?.length ? { initialTriggers } : {}),
        ...(request.allowedTools !== undefined ? { allowedTools: request.allowedTools } : {}),
        ...(request.unlistedTools !== undefined ? { unlistedTools: request.unlistedTools } : {}),
        ...(selection.projectContext ? { projectContext: selection.projectContext } : {}),
        executionTarget: { serverId: deps.serverId, machineId: deps.machineId },
        directory, creationKey, agentTarget: selection.agentTarget,
        ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
        ...(request.agentModeId ? { agentModeId: request.agentModeId } : {}),
        ...(configuration ? { configuration } : {}),
        ...(request.connectedServices ? { connectedServices: request.connectedServices } : {}),
        ...(request.teamCredentialBindings ? { teamCredentialBindings: request.teamCredentialBindings } : {}),
        ...(request.environmentVariables ? { environmentVariables: request.environmentVariables } : {}),
        ...(request.initialTitle ? { title: request.initialTitle } : {}),
        ...(request.initialAccess ? { initialAccess: request.initialAccess } : {}),
        ...(request.primaryTeamId !== undefined ? { primaryTeamId: request.primaryTeamId } : {}),
        ...(request.manager ? { manager: request.manager } : {}),
        ...(discussionParticipant ? { discussionParticipant } : {}),
        ...(request.organizationPlacement ? { organizationPlacement: request.organizationPlacement } : {}),
      })) };
    logger.infoFile('[WORKFLOW] Run phase', { event: 'workflow_run_phase', runId: deps.originRunId,
      phase: 'session_spawn_start', timestamp: new Date().toISOString() });
    const created = await deps.sessionStartup!({ creationKey, request: creationRequest,
      authorization: startupAuthorization!, actionAdmission,
      ...(deps.runStartupScope ? { runStartupScope: deps.runStartupScope } : {}),
      stepAccountSettingsScope,
      ...(onStartupObservation ? { onObservation: operation => onStartupObservation(operation, deps.serverId) } : {}) })
      .catch((error: unknown) => rethrowWorkflowSessionStartupFailure(
        error, createSessionCreationSpawnNonce(correspondence.sessionCreationTag),
      ));
    signal?.throwIfAborted();
    await confirmDiscussionBinding(created.sessionId);
    return { sessionId: created.sessionId, machineId: deps.machineId,
      ...(directory.kind === 'path' ? { directory: directory.path } : {}), origin, workDepth: deps.workDepth + 1 };
  };
}

/** One refusal/log owner for the compatibility checker and authenticated reuse readers. */
export function workflowConversationUnavailable(
  reason: WorkflowConversationUnavailableDetailsV1['reason'],
  expected: WorkflowConversationUnavailableDetailsV1['expected'] = { kind: 'available' },
  observed: WorkflowConversationUnavailableDetailsV1['observed'] = { kind: 'unavailable' },
  code = 'workflow_conversation_unavailable',
): WorkflowSessionCompositionError {
  return new WorkflowSessionCompositionError(code, code, { code: 'workflow_conversation_unavailable', reason, expected, observed });
}

function workflowConversationFailure(...args: Parameters<typeof workflowConversationUnavailable>): Extract<WorkflowStepExecutionResult, { kind: 'failed' }> {
  const refusal = workflowConversationUnavailable(...args);
  return { kind: 'failed', code: refusal.code, reasonDetails: refusal.details };
}

/** Both Session input paths render at the producer; the origin consumes frozen text. */
export function withWorkflowRoleInstructions(text: string, roleInstructions?: string): string {
  return roleInstructions ? `${roleInstructions}\n\n${text}` : text;
}

let cachedReviewModelOutputJsonSchema: ReturnType<typeof zodSchemaToJsonSchemaObject> | undefined;
function getReviewModelOutputJsonSchema() {
  cachedReviewModelOutputJsonSchema ??= zodSchemaToJsonSchemaObject(ReviewModelOutputV1Schema);
  return cachedReviewModelOutputJsonSchema;
}

export function renderWorkflowSessionStepInput(params: Readonly<{
  input: Pick<Parameters<WorkflowStepExecutor>[0]['input'], 'text' | 'renderedText'> &
    Partial<Pick<Parameters<WorkflowStepExecutor>[0]['input'], 'values'>>;
  result: Parameters<WorkflowStepExecutor>[0]['step']['result'];
  decisionMode?: Parameters<WorkflowStepExecutor>[0]['step']['decisionMode'];
  roleInstructions?: string;
}>): string {
  if (params.input.renderedText !== undefined) return params.input.renderedText;
  const isReview = params.input.values?.some(value => ReviewSessionInputV1Schema.safeParse(value).success);
  const effectiveResult = resolveWorkflowStepResultContractV1({
    result: params.result,
    ...(params.decisionMode !== undefined ? { decisionMode: params.decisionMode } : {}),
  });
  const instruction = buildExecutionRunResultContractPrompt(isReview
    ? { kind: 'json', schema: getReviewModelOutputJsonSchema() }
    : effectiveResult);
  const text = withWorkflowRoleInstructions(params.input.text, params.roleInstructions);
  const reviewGuidance = isReview
    ? `\n\n${REVIEW_CURRENT_FINDINGS_GUIDANCE}\nRate the quality of the reviewed changes from 1 to 5 in quality.score, with a one-line rationale in quality.rationale.`
    : '';
  return instruction ? `${text}${reviewGuidance}\n\n${instruction}` : text;
}

/** Session-first leaf adapter. Conversation selection/creation stays in its injected Session owner. */
export function createWorkflowSessionStepExecutor(deps: Readonly<{
  credentials: StoredCredentials;
  /** Frozen role block rendered by ORC's canonical role renderer. */
  resolveRoleInstructions?: (params: Parameters<WorkflowStepExecutor>[0]) => string | undefined;
  workDepth?: number;
  /** Asks the person before a trigger strangers can write to reaches a Session that changes things by itself. */
  action?: WorkflowActionExecutor;
  /** The host publishes correlated structured Review output before storing the step result. */
  materializeReview?: (input: WorkflowSessionReviewInput) => Promise<WorkflowStepExecutionResult>;
  prepareConversation: (params: Parameters<WorkflowStepExecutor>[0]) => Promise<PreparedWorkflowSessionConversation>;
  materializeConversation: (
    prepared: PreparedWorkflowSessionConversation,
    params: Parameters<WorkflowStepExecutor>[0],
  ) => Promise<Readonly<{
    sessionId: string;
    machineAdmissionTransport: NonNullable<Parameters<typeof enqueueWorkflowSessionInput>[0]['machineAdmissionTransport']>;
  }>>;
  sessionInput?: Readonly<{
    enqueue: typeof enqueueWorkflowSessionInput;
    observe: typeof observeWorkflowSessionInputResult;
    cancel?: typeof cancelSessionInput;
  }>;
  originSessionInput?: Readonly<{
    withdraw: (input: Readonly<{ sessionId: string; localInputId: string }>) => Promise<'withdrawn' | 'dispatched'>;
    cancelDispatched: (input: Readonly<{ sessionId: string; localInputId: string }>) => Promise<void>;
  }>;
}>): WorkflowStepExecutor {
  const sessionInput = {
    enqueue: enqueueWorkflowSessionInput,
    observe: observeWorkflowSessionInputResult,
    cancel: cancelSessionInput,
    ...deps.sessionInput,
  };
  const execute = async (params: Parameters<WorkflowStepExecutor>[0], allowed?: Readonly<{ input: unknown }>): Promise<WorkflowStepExecutionResult> => {
    const held = readHeldSessionStepAsk(params);
    if (held) {
      if (!deps.action) return { kind: 'needs_attention', code: 'approval_unavailable' };
      const unanswered = await settleSessionStepAsk(deps.action, params, deps.workDepth ?? 0, held);
      if (unanswered) return unanswered;
      const { execution: _asked, ...invocation } = params.invocation;
      return await execute({ ...params, invocation }, { input: held.input });
    }
    const onAgentTurnStarted = params.onAgentTurnStarted;
    const observeSessionInput: typeof observeWorkflowSessionInputResult = onAgentTurnStarted
      ? input => sessionInput.observe({ ...input,
        onObservedWorkflowTurn: turnId => onAgentTurnStarted(input.sessionId, turnId) })
      : sessionInput.observe;
    const observeAttention = (sessionId: string, localInputId: string) => (sessionInputAttention: SessionInputAttention) =>
      params.onExecutionObservation?.({ execution: { kind: 'session', sessionId, localInputId }, sessionInputAttention }) ?? Promise.resolve();
    const originInput = params.conversationBinding?.kind === 'origin_session'
      || params.execution.conversation?.kind === 'origin_session'
      || (isPreparedWorkflowSessionConversation(params.preparedStep) && params.preparedStep.inputPath === 'origin_session');
    const requestedPermissionCeiling = params.execution.permissionMode;
    let originStopRequested = false;
    const observeOriginInput = async (sessionId: string, localId: string, signal: AbortSignal | undefined) => {
      const withdrawal = new AbortController();
      const observerSignal = signal ? AbortSignal.any([signal, withdrawal.signal]) : withdrawal.signal;
      const observed = await observeSessionInput({
        credentials: deps.credentials, sessionId, localId,
        ...(params.invocation.observationDeadline?.kind === 'at'
          ? { deadlineMs: Date.parse(params.invocation.observationDeadline.expiresAt) }
          : params.step.timeoutMs === undefined ? {} : { timeoutAfterInputMs: params.step.timeoutMs }),
        signal: observerSignal,
        onAttentionRequired: observeAttention(sessionId, localId),
        beforeInputObservation: async () => {
          const control = await params.readOriginInputControl?.() ?? 'running';
          if (control === 'running' || !deps.originSessionInput) return;
          // Missing/runtime-unavailable answers leave the offer intact. The
          // canonical observer keeps waiting on the same exact input.
          try {
            const answer = await deps.originSessionInput.withdraw({ sessionId, localInputId: localId });
            if (answer === 'withdrawn') withdrawal.abort('workflow_origin_input_withdrawn');
            else if (control === 'cancel_requested' && !originStopRequested) {
              await deps.originSessionInput.cancelDispatched({ sessionId, localInputId: localId });
              originStopRequested = true;
            }
          } catch { /* The origin's startup pull will answer when available. */ }
        },
        onInputMaterialized: async (acceptedAtMs) => {
          await params.onInputAccepted({ kind: 'session', sessionId, localInputId: localId }, acceptedAtMs);
        },
      });
      return withdrawal.signal.aborted
        ? { ok: false as const, code: 'cancelled' as const, withdrawn: true }
        : observed;
    };
    const cancelAcceptedInput = async (sessionId: string, localId: string) => {
      if (originInput) {
        if (!deps.originSessionInput) return { kind: 'needs_attention' as const, code: 'workflow_origin_input_withdrawal_unavailable' };
        try {
          const answer = await deps.originSessionInput.withdraw({ sessionId, localInputId: localId });
          if (answer === 'withdrawn') return { kind: 'cancelled' as const, code: 'workflow_origin_input_withdrawn' };
          if (!originStopRequested) {
            await deps.originSessionInput.cancelDispatched({ sessionId, localInputId: localId });
            originStopRequested = true;
          }
          // Stop acceptance is not terminal evidence. Rejoin the same host
          // turn after the authoritative stop request and observe settlement.
          const settled = await observeOriginInput(sessionId, localId, undefined);
          if (!settled.ok) return { kind: 'needs_attention' as const, code: 'workflow_origin_input_stop_pending' };
          const classified = classifyWorkflowSessionInputResult(settled.result);
          if (classified.kind === 'pending') return { kind: 'needs_attention' as const, code: 'workflow_origin_input_stop_pending' };
          return await settleObservedInput(sessionId, localId, settled.result, settled.replyOutcome);
        } catch (error) {
          return { kind: 'needs_attention' as const, code: error instanceof WorkflowSessionCompositionError
            ? error.code : 'workflow_origin_input_withdrawal_unavailable' };
        }
      }
      // The exact Session can outlive this coordinator, but its retained
      // Machine must still match before any Pending or turn mutation.
      let authorizedTarget: NonNullable<Awaited<ReturnType<typeof resolveWorkflowAuthorizedSession>>>['target'] | undefined;
      try {
        const authorized = await resolveWorkflowAuthorizedSession({ credentials: deps.credentials,
          sessionId, machineId: params.workspace.machineId });
        if (!authorized) return { kind: 'needs_attention' as const, code: 'workflow_conversation_unavailable' };
        authorizedTarget = authorized.target;
      } catch {
        return { kind: 'needs_attention' as const, code: 'workflow_conversation_unavailable' };
      }
      const cancelled = await sessionInput.cancel({ credentials: deps.credentials, sessionId, localId,
        ...(authorizedTarget ? { resolvedSessionTarget: authorizedTarget } : {}) });
      switch (cancelled.kind) {
        case 'pending_retired': return { kind: 'cancelled' as const, code: 'session_input_pending_retired' };
        case 'turn_cancel_requested':
        case 'turn_cancel_refused': {
          // The stop response is not settlement. Observe the same input without
          // the cancelled claim signal, using its existing observation deadline.
          try {
            const settled = await observeSessionInput({
              credentials: deps.credentials, sessionId, localId,
              ...(authorizedTarget ? { resolvedSessionTarget: authorizedTarget } : {}),
              ...(params.invocation.observationDeadline?.kind === 'at'
                ? { deadlineMs: Date.parse(params.invocation.observationDeadline.expiresAt) }
                : params.step.timeoutMs === undefined ? {} : { timeoutAfterInputMs: params.step.timeoutMs }),
            });
            return settled.ok ? settleObservedInput(sessionId, localId, settled.result, settled.replyOutcome)
              : { kind: 'needs_attention' as const, code: settled.code };
          } catch {
            return { kind: 'needs_attention' as const, code: 'session_input_result_read_failed' };
          }
        }
        case 'turn_cancel_unavailable': return { kind: 'needs_attention' as const, code: cancelled.code };
      }
    };
    /** Withdraws an earlier prompt that still waits in its Session. True when the Agent took it and has not finished it. */
    const agentHasEarlierInput = async (earlier: Readonly<{ sessionId: string; localInputId: string }>) => {
      const input = { token: deps.credentials.token, sessionId: earlier.sessionId, localId: earlier.localInputId,
        ...(params.signal ? { signal: params.signal } : {}) };
      const enrolled = isEnrolledRunCredentials(deps.credentials);
      if (enrolled && !await admitEnrolledStepSessionCalls({ credentials: deps.credentials, sessionId: input.sessionId })) return false;
      const outcome = enrolled ? undefined : (await withdrawPendingQueueV2Message({ ...input,
        resolveAuthorizationHeaders: () => ({ Authorization: `Bearer ${input.token}` }) })).outcome;
      if (outcome === 'removed') return false;
      const delivery = await readPendingQueueV2DeliveryStatusByLocalIdFromServer(input);
      if (enrolled && delivery?.status === 'queued') {
        await discardPendingQueueV2Messages({ ...input, localIds: [input.localId], reason: 'session_input_cancelled' });
        return false;
      }
      if (delivery && delivery.status !== 'discarded') return true;
      let taken = false;
      const observed = await sessionInput.observe({ credentials: deps.credentials, sessionId: input.sessionId, localId: input.localId,
        deadlineMs: Date.now(), onInputMaterialized: async () => { taken = true; },
        ...(params.signal ? { signal: params.signal } : {}) });
      // Home still held it a moment ago, or its turn is still open.
      return taken && (outcome === 'delivery_unknown' || (observed.ok && observed.result.kind === 'pending'));
    };
    // Observation ended because this attempt was aborted. Only an abort with
    // stop authority retires/cancels the exact accepted input; a bare claim
    // interruption leaves the Session turn running for reclaim/reattach.
    const settleAcceptedInputAfterAbort = async (sessionId: string, localId: string) => {
      if (classifyWorkflowAbort(params.signal) === 'interrupted') throw new WorkflowRuntimeInterruption();
      return await cancelAcceptedInput(sessionId, localId);
    };
    const settleBeforeAdmissionAfterAbort = (): WorkflowStepExecutionResult => {
      if (classifyWorkflowAbort(params.signal) === 'interrupted') throw new WorkflowRuntimeInterruption();
      return { kind: 'cancelled', code: 'session_input_cancelled' };
    };
    const settleObservedInput = async (
      sessionId: string,
      localInputId: string,
      result: Parameters<typeof classifyWorkflowSessionInputResult>[0],
      replyOutcome?: Parameters<typeof classifyWorkflowSessionInputResult>[1],
    ): Promise<WorkflowStepExecutionResult> => {
      const observed = classifyWorkflowSessionInputResult(result, replyOutcome);
      switch (observed.kind) {
        case 'completed': {
          if (!params.input.values.some(value => ReviewSessionInputV1Schema.safeParse(value).success)) return observed;
          if (!deps.materializeReview) return projectWorkflowSessionReviewResult(params, { kind: 'failed', code: 'review_comment_persistence_unavailable',
            ...(observed.usage ? { usage: observed.usage } : {}), ...(observed.replyOutcome ? { replyOutcome: observed.replyOutcome } : {}) });
          const materialized = await deps.materializeReview({ params, sessionId, localInputId,
            rawText: typeof observed.result === 'string' ? observed.result : '' });
          return projectWorkflowSessionReviewResult(params, { ...materialized, ...(observed.usage ? { usage: observed.usage } : {}),
            ...(observed.replyOutcome ? { replyOutcome: observed.replyOutcome } : {}) });
        }
        case 'needs_attention': return observed;
        case 'failed': return projectWorkflowSessionReviewResult(params, observed);
        case 'pending': return { kind: 'needs_attention', code: 'workflow_step_timeout' };
        case 'cancelled': return projectWorkflowSessionReviewResult(params, { ...observed, code: 'session_input_cancelled' });
      }
    };
    if (params.invocation.execution && !(params.invocation.execution.kind === 'action'
      && (params.invocation.execution.actionId === 'session.spawn_new' || params.invocation.execution.actionId === 'discussion.invite'))) {
      if (params.invocation.execution.kind === 'session_ready') {
        return params.step.inputMode === 'none' ? { kind: 'completed', result: '' }
          : { kind: 'failed', code: 'workflow_execution_target_mismatch' };
      }
      if (params.invocation.execution.kind !== 'session') {
        return { kind: 'failed', code: 'workflow_execution_target_mismatch' };
      }
      const observed = originInput ? await observeOriginInput(params.invocation.execution.sessionId, params.invocation.execution.localInputId, params.signal)
        : await observeSessionInput({
        credentials: deps.credentials,
        sessionId: params.invocation.execution.sessionId,
        localId: params.invocation.execution.localInputId,
        onAttentionRequired: observeAttention(params.invocation.execution.sessionId, params.invocation.execution.localInputId),
        ...(params.invocation.observationDeadline?.kind === 'at'
          ? { deadlineMs: Date.parse(params.invocation.observationDeadline.expiresAt) }
          : params.step.timeoutMs === undefined ? {} : { timeoutAfterInputMs: params.step.timeoutMs }),
        onInputMaterialized: async (acceptedAtMs) => {
          if (params.invocation.execution?.kind === 'session') await params.onInputAccepted(params.invocation.execution, acceptedAtMs);
        },
        ...(params.signal ? { signal: params.signal } : {}),
      });
      if (!observed.ok && 'withdrawn' in observed && observed.withdrawn) {
        return { kind: 'cancelled', code: 'workflow_origin_input_withdrawn' };
      }
      if (!observed.ok && originInput && observed.code === 'session_not_found') {
        return workflowConversationFailure('session_unavailable', { kind: 'session', ids: [params.invocation.execution.sessionId] },
          { kind: 'unavailable', ids: [observed.code] });
      }
      if (!observed.ok) return observed.code === 'cancelled'
        ? await settleAcceptedInputAfterAbort(params.invocation.execution.sessionId, params.invocation.execution.localInputId)
        : { kind: 'needs_attention', code: observed.code };
      return settleObservedInput(params.invocation.execution.sessionId, params.invocation.execution.localInputId,
        observed.result, 'replyOutcome' in observed ? observed.replyOutcome : undefined);
    }
    if (!assertNonEscalatingPermissionMode({
      requestedMode: requestedPermissionCeiling ?? 'default',
      callerMode: params.authorization.admittedPermissionCeiling,
    }).ok) {
      return { kind: 'failed', code: 'workflow_permission_escalation_denied' };
    }
    let prepared: PreparedWorkflowSessionConversation;
    try {
      prepared = isPreparedWorkflowSessionConversation(params.preparedStep)
        ? params.preparedStep
        : await deps.prepareConversation(params);
    } catch (error) {
      if (params.signal?.aborted) return settleBeforeAdmissionAfterAbort();
      if (error instanceof WorkflowSessionCompositionError && (error.code === 'approval_required' || error.code === 'approval_unavailable')) {
        return { kind: 'needs_attention', code: error.code };
      }
      if (error instanceof WorkflowSessionCompositionError && isActionOutcomeUnknownErrorCodeV1(error.code)) {
        return { kind: 'outcome_uncertain', code: error.code };
      }
      if (error instanceof WorkflowSessionCompositionError) return { kind: workflowRuntimeFailureKind(error.runtimeIssueV1), code: error.code,
        ...(error.runtimeIssueV1 ? { runtimeIssueV1: error.runtimeIssueV1 } : {}),
        ...(error.failureCause ? { failureCause: error.failureCause } : {}),
        ...(error.details ? { reasonDetails: error.details } : {}),
        ...(error.message === error.code ? {} : { message: error.message }) };
      throw error;
    }
    const keepsStepSessionDepth = (prepared.existing?.origin?.kind === 'run_step'
      || prepared.existing?.origin?.kind === 'discussion' && params.participant?.kind === 'model'
        && prepared.existing.origin.discussionParticipant?.discussionId === params.origin?.discussion?.discussion.discussionId)
      && params.conversationBinding?.kind !== 'existing_session'
      && params.execution.conversation?.kind !== 'existing_session'
      && prepared.inputPath !== 'origin_session';
    if (keepsStepSessionDepth && prepared.existing?.workDepth === undefined) {
      return workflowConversationFailure('work_depth_unavailable', { kind: 'number' }, { kind: 'unset' });
    }
    const onOriginInputOffered = params.onOriginInputOffered;
    const inputDepth = keepsStepSessionDepth ? prepared.existing?.workDepth
      : deps.workDepth === undefined ? undefined : deps.workDepth + (prepared.existing ? 0 : 1);
    if (prepared.inputPath === 'origin_session') {
      if (!onOriginInputOffered) {
        return { kind: 'failed', code: 'workflow_origin_input_offer_unavailable' };
      }
      if (!prepared.existing || prepared.existing.sessionId !== params.originSessionId) {
        return workflowConversationFailure(prepared.existing ? 'session_identity_mismatch' : 'origin_session_missing',
          params.originSessionId ? { kind: 'session', ids: [params.originSessionId] } : { kind: 'unset' },
          prepared.existing ? { kind: 'session', ids: [prepared.existing.sessionId] } : { kind: 'unavailable' });
      }
      if (prepared.existing.machineId !== params.workspace.machineId
        || !canonicalAbsolutePathsEqual(prepared.existing.directory, params.workspace.directory)) {
        return workflowConversationFailure(prepared.existing.machineId !== params.workspace.machineId ? 'machine_mismatch' : 'workspace_mismatch',
          { kind: 'object' }, { kind: 'object' }, 'conversation_workspace_mismatch');
      }
    }
    // What a Session says about itself comes back through the Home. On a cold computer the sealed step alone decides.
    const runtime = isEnrolledRunCredentials(deps.credentials) ? undefined : prepared.existing?.runtimeSnapshot;
    const modelSelection = readAuthoredSessionModelSelection(params.execution);
    const trackedTeamModelSelection = runtime?.teamModelSelection;
    const selectedControls = runtime ? resolveSessionRuntimeSnapshot({
      incomingOptions: { directory: params.workspace.directory,
        permissionMode: requestedPermissionCeiling ? parsePermissionIntentAlias(requestedPermissionCeiling) ?? undefined : undefined,
        permissionModeUpdatedAt: params.execution.permissionModeUpdatedAt, modelSelection: modelSelection ?? undefined },
      trackedSpawnOptions: { directory: params.workspace.directory,
        ...(runtime.permissionMode ? { permissionMode: runtime.permissionMode.value, permissionModeUpdatedAt: runtime.permissionMode.updatedAt } : {}),
        ...(trackedTeamModelSelection
          ? { modelSelection: trackedTeamModelSelection }
          : {}),
      },
      ...(trackedTeamModelSelection ? {} : { trackedModelSelection: runtime.modelSelection }),
    }).snapshot : null;
    const text = renderWorkflowSessionStepInput({ input: params.input, result: params.step.result,
      ...(params.step.decisionMode !== undefined ? { decisionMode: params.step.decisionMode } : {}),
      roleInstructions: deps.resolveRoleInstructions?.(params) });
    const permissionMode = params.execution.permissionMode === null ? null : selectedControls?.permissionMode?.value ?? requestedPermissionCeiling;
    if (!params.observationOnly && params.step.inputMode !== 'none' && prepared.existing
      // Without a mode of its own the input runs in the Session's.
      && sessionStepAsksFirst(params, prepared.existing, (prepared.inputPath === 'origin_session' ? null : permissionMode) ?? runtime?.permissionMode?.value)) {
      const shown = describeSessionStepAsk(params, prepared.existing.sessionId, text);
      if (allowed) {
        // The yes is for the message the person saw, and only for that one.
        if (!sameStrictJsonValue(allowed.input, shown)) return { kind: 'failed', code: 'approval_unavailable' };
      } else {
        if (!deps.action) return { kind: 'failed', code: 'approval_context_unavailable' };
        await params.beforeInputAdmission(text);
        assertWorkflowAdmissionSignal(params.signal);
        const unanswered = await askBeforeSessionStepInput(deps.action, params, deps.workDepth ?? 0, shown);
        if (unanswered) return unanswered;
      }
    }
    let conversation: Awaited<ReturnType<typeof deps.materializeConversation>>;
    const explicitExisting = params.conversationBinding?.kind === 'existing_session'
      || params.execution.conversation?.kind === 'existing_session';
    if (params.step.inputMode === 'none' || (!params.observationOnly && prepared.existing
      && (explicitExisting || prepared.inputPath === 'origin_session'))) {
      if (params.step.inputMode === 'none' && !params.onSessionReady) return { kind: 'failed', code: 'workflow_session_creation_correspondence_unavailable' };
      if (!params.observationOnly || prepared.existing) await params.beforeInputAdmission();
      assertWorkflowAdmissionSignal(params.signal);
    }
    try {
      conversation = await deps.materializeConversation(prepared, params);
    } catch (error) {
      if (error instanceof WorkflowSessionCompositionError && error.launchFailure) {
        return { kind: 'failed', code: error.code, message: error.message };
      }
      if (params.signal?.aborted) return settleBeforeAdmissionAfterAbort();
      if (error instanceof WorkflowSessionCompositionError && error.code === 'held_by_person' && prepared.inputPath === 'origin_session') {
        return { kind: 'needs_attention', code: error.code, message: error.message };
      }
      if (error instanceof WorkflowSessionCompositionError && (error.code === 'approval_required' || error.code === 'approval_unavailable')) {
        return { kind: 'needs_attention', code: error.code };
      }
      if (error instanceof WorkflowSessionCompositionError && isActionOutcomeUnknownErrorCodeV1(error.code)) {
        return { kind: 'outcome_uncertain', code: error.code };
      }
      if (error instanceof WorkflowSessionCompositionError) return projectWorkflowSessionReviewResult(params, {
        kind: workflowRuntimeFailureKind(error.runtimeIssueV1), code: error.code,
        ...(error.runtimeIssueV1 ? { runtimeIssueV1: error.runtimeIssueV1 } : {}),
        ...(error.failureCause ? { failureCause: error.failureCause } : {}),
        ...(error.details ? { reasonDetails: error.details } : {}),
        ...(error.message === error.code ? {} : { message: error.message }),
      });
      throw error;
    }
    if (prepared.inputPath === 'origin_session' && prepared.existing && onOriginInputOffered) {
      const localId = deriveWorkflowSessionInputLocalIdV2({
        purpose: 'invocation', runId: params.runId,
        invocationRecordId: params.invocationRecordId ?? params.invocation.logicalInvocationRecordId,
      });
      if (!params.observationOnly) {
        await params.beforeInputAdmission();
        params.signal?.throwIfAborted();
        // This row commit is the producer offer. ORC pulls it into the
        // origin's one input queue; no Session Pending item is written here.
        try {
          await onOriginInputOffered({ kind: 'session', sessionId: prepared.existing.sessionId, localInputId: localId }, text);
        } catch (error) {
          if (params.signal?.aborted && classifyWorkflowAbort(params.signal) !== 'interrupted') {
            await cancelAcceptedInput(prepared.existing.sessionId, localId);
          }
          throw error;
        }
      }
      if (params.signal?.aborted) return await settleAcceptedInputAfterAbort(prepared.existing.sessionId, localId);
      const observed = await observeOriginInput(prepared.existing.sessionId, localId, params.signal);
      if (!observed.ok && 'withdrawn' in observed && observed.withdrawn) {
        return { kind: 'cancelled', code: 'workflow_origin_input_withdrawn' };
      }
      if (!observed.ok && observed.code === 'session_not_found') {
        return workflowConversationFailure('session_unavailable', { kind: 'session', ids: [prepared.existing.sessionId] },
          { kind: 'unavailable', ids: [observed.code] });
      }
      if (!observed.ok) return observed.code === 'cancelled'
        ? await settleAcceptedInputAfterAbort(prepared.existing.sessionId, localId)
        : { kind: 'needs_attention', code: observed.code };
      return settleObservedInput(prepared.existing.sessionId, localId, observed.result, observed.replyOutcome);
    }
    if (params.step.inputMode === 'none') {
      await params.onSessionReady!({ kind: 'session_ready', sessionId: conversation.sessionId });
      return { kind: 'completed', result: '' };
    }
    if (params.observationOnly) {
      const localId = deriveWorkflowSessionInputLocalIdV2({
        purpose: 'invocation', runId: params.runId,
        invocationRecordId: params.invocationRecordId ?? params.invocation.logicalInvocationRecordId,
      });
      let materialized = false;
      const observe = (snapshot: boolean) => observeSessionInput({
        credentials: deps.credentials, sessionId: conversation.sessionId, localId,
        onAttentionRequired: observeAttention(conversation.sessionId, localId),
        ...(snapshot ? { deadlineMs: Date.now() } : params.invocation.observationDeadline?.kind === 'at'
          ? { deadlineMs: Date.parse(params.invocation.observationDeadline.expiresAt) }
          : params.step.timeoutMs === undefined ? {} : { timeoutAfterInputMs: params.step.timeoutMs }),
        onInputMaterialized: async (acceptedAtMs) => {
          materialized = true;
          await params.onInputAccepted({ kind: 'session', sessionId: conversation.sessionId, localInputId: localId }, acceptedAtMs);
        },
        ...(params.signal ? { signal: params.signal } : {}),
      });
      // An admitting row can survive interruption before the send. Snapshot
      // its exact input first: without materialization proof, waiting with no
      // authored deadline can never distinguish that gap from active work.
      let observed = await observe(!params.invocation.execution);
      if (observed.ok && observed.result.kind === 'pending' && !params.invocation.execution) {
        if (!materialized) return { kind: 'needs_attention', code: 'workflow_admission_ack_uncertain' };
        observed = await observe(false);
      }
      if (!observed.ok) return observed.code === 'cancelled'
        ? await settleAcceptedInputAfterAbort(conversation.sessionId, localId)
        : { kind: 'needs_attention', code: observed.code };
      return settleObservedInput(conversation.sessionId, localId, observed.result, observed.replyOutcome);
    }
    await params.beforeInputAdmission(text);
    assertWorkflowAdmissionSignal(params.signal);
    // A resumed step's earlier attempt may still have its prompt in this Session. Left waiting, it holds up the
    // new one; once the Agent took it, sending it again would run the same work twice. A changed instruction is
    // new work and is always sent.
    const earlier = params.recoveryPreviousExecution;
    if (!params.reviewGeneration && earlier?.kind === 'session' && earlier.sessionId === conversation.sessionId
      && await agentHasEarlierInput(earlier) && params.invocation.recovery?.input.kind !== 'replacement') {
      const resumedAtMs = Date.now();
      await params.onInputAccepted(earlier, resumedAtMs);
      return await execute({ ...params, invocation: { ...params.invocation, execution: earlier,
        ...(params.invocation.observationDeadline || params.step.timeoutMs === undefined ? {}
          : { observationDeadline: { kind: 'at' as const, expiresAt: new Date(resumedAtMs + params.step.timeoutMs).toISOString() } }) } });
    }
    assertWorkflowAdmissionSignal(params.signal);
    const discussionDestination = params.input.discussionReplyTo ?? params.origin?.discussion;
    const starter = params.origin?.authenticatedStarterV1;
    const attribution = params.origin?.actionRequestAttributionV1 ?? (starter
      ? materializeActionRequestAttributionV1({ ...starter,
        persona: { serverId: starter.requester.serverId, sessionId: conversation.sessionId }, origin: null })
      : undefined);
    const admittedApprovalProfileId = readAdmittedStepApprovalProfileId(params.execution, params.origin);
    const review = readWorkflowSessionReviewStep(params.input);
    const admission = await sessionInput.enqueue({
      credentials: deps.credentials,
      ...(params.reviewVerification ? { reviewVerification: params.reviewVerification } : {}),
      sessionId: conversation.sessionId,
      targetMachineId: params.workspace.machineId,
      // The step's visible number travels on its provenance, so the transcript shows the number the
      // step's heading and Session title show (stamped here, never recomputed by a reader).
      workflow: { purpose: 'invocation', runId: params.runId, invocationRecordId: params.invocationRecordId ?? params.invocation.logicalInvocationRecordId,
        ...(params.stepOrdinal === undefined ? {} : { stepOrdinal: params.stepOrdinal }) },
      ...(inputDepth === undefined ? {} : { workDepth: inputDepth }),
      text,
      ...(params.input.displayText === undefined ? {} : { displayText: params.input.displayText }),
      ...(review ? { review: { reviewId: review.prepared.reviewRound.reviewId } } : {}),
      mentions: params.input.references,
      attachments: params.input.attachments,
      machineAdmissionTransport: conversation.machineAdmissionTransport,
      permissionMode,
      incomingResumeOptions: workflowSessionResumeOptions(params.execution, modelSelection),
      ...(params.authorization.sourceAuthority
        ? { sourceAuthority: params.authorization.sourceAuthority }
        : {}),
      ...(attribution
        ? { actionRequestAttributionV1: attribution }
        : {}),
      ...(admittedApprovalProfileId !== undefined
        ? { approvalProfileId: admittedApprovalProfileId }
        : {}),
      ...(discussionDestination ? { discussionAddressing: {
        discussionId: discussionDestination.discussion.discussionId,
        messageId: discussionDestination.messageId,
        throughSeq: discussionDestination.throughSeq,
        participantSessionId: conversation.sessionId,
      } } : {}),
      ...(modelSelection === undefined
        ? {}
        : { modelSelectionInput: modelSelection === null ? { modelId: null }
            : selectedControls?.teamModelSelection?.ref
              ?? (selectedControls?.modelSelection
                ? selectedControls.modelSelection.value ?? { modelId: null }
                : undefined)
              ?? modelSelection.ref,
          ...(modelSelection === null ? {} : { modelSelectionUpdatedAt: selectedControls?.modelSelection?.updatedAt ?? modelSelection.updatedAt }) }),
      ...(params.signal ? { signal: params.signal } : {}),
    });
    if (admission.status === 'rejected') return { kind: 'failed',
      // The person who started the Run may no longer use this computer, so the step says that, as a refused new Session does.
      code: admission.failureCause?.phase === 'session.input.committed_machine_binding' && admission.failureCause.errorCode === 'access_removed'
        ? 'machine_access_withdrawn' satisfies SessionLifecycleStateReason : admission.code,
      ...(admission.failureCause ? { failureCause: admission.failureCause } : {}) };
    if (admission.status === 'outcomeUnknown') return { kind: 'outcome_uncertain', code: admission.code };
    try {
      await params.onInputAccepted({
        kind: 'session', sessionId: conversation.sessionId, localInputId: admission.localId,
      });
    } catch (error) {
      if (params.signal?.aborted && classifyWorkflowAbort(params.signal) !== 'interrupted') {
        await cancelAcceptedInput(conversation.sessionId, admission.localId);
      }
      throw error;
    }
    if (params.signal?.aborted) return await settleAcceptedInputAfterAbort(conversation.sessionId, admission.localId);
    if (admission.status === 'held') {
      return { kind: 'needs_attention', code: admission.failureCause?.errorCode ?? admission.code };
    }
    const deadlineMs = params.invocation.observationDeadline?.kind === 'at'
      ? Date.parse(params.invocation.observationDeadline.expiresAt)
      : undefined;
    const observed = await observeSessionInput({
      credentials: deps.credentials,
      sessionId: conversation.sessionId,
      localId: admission.localId,
      onAttentionRequired: observeAttention(conversation.sessionId, admission.localId),
      ...(deadlineMs === undefined ? params.step.timeoutMs === undefined ? {} : { timeoutAfterInputMs: params.step.timeoutMs } : { deadlineMs }),
      onInputMaterialized: async (acceptedAtMs) => {
        await params.onInputAccepted({ kind: 'session', sessionId: conversation.sessionId, localInputId: admission.localId }, acceptedAtMs);
      },
      ...(params.signal ? { signal: params.signal } : {}),
    });
    if (!observed.ok) return observed.code === 'cancelled'
      ? await settleAcceptedInputAfterAbort(conversation.sessionId, admission.localId)
      : { kind: 'needs_attention', code: observed.code };
    return settleObservedInput(conversation.sessionId, admission.localId, observed.result, observed.replyOutcome);
  };
  return async params => await execute(params);
}

export type ProductionWorkflowConversationOwner = Readonly<{
  prepare: (params: Omit<Parameters<WorkflowStepPreparer>[0], 'producerBinding'> & Readonly<{
    producerBinding?: WorkflowProducerBinding;
  }>) => Promise<PreparedWorkflowSessionConversation>;
  materialize: (
    prepared: PreparedWorkflowSessionConversation,
    params: Parameters<WorkflowStepExecutor>[0],
  ) => Promise<MaterializedWorkflowSessionConversation>;
}>;

export function isPreparedWorkflowSessionConversation(
  value: unknown,
): value is PreparedWorkflowSessionConversation {
  return typeof value === 'object' && value !== null
    && 'kind' in value && value.kind === 'workflow_session_conversation'
    && 'existing' in value;
}

function workflowSelectionDiagnostic(
  field: keyof WorkflowSessionAuthoringSelection,
  selection: WorkflowSessionAuthoringSelection,
): WorkflowConversationUnavailableDetailsV1['expected'] {
  const value = selection[field];
  if (value === undefined) return { kind: 'unset' };
  if (value === null) return { kind: 'null' };
  if (field === 'agentTarget' && selection.agentTarget?.kind === 'agent') {
    return { kind: 'agent', ids: [`${selection.agentTarget.identity.pluginId}/${selection.agentTarget.identity.localId}`] };
  }
  // Only these schema-owned identifiers are safe to disclose. In particular, configuration
  // option values, terminal names and runtime bags can contain arbitrary private content.
  if ((field === 'profileId' || field === 'acpSessionModeId' || field === 'transcriptStorage'
    || field === 'windowsRemoteSessionLaunchMode' || field === 'windowsRemoteSessionConsole')
    && typeof value === 'string') return { kind: 'string', ...(value ? { ids: [value] } : {}) };
  if (field === 'connectedServices' && selection.connectedServices) {
    return { kind: 'object', ids: Object.entries(selection.connectedServices.bindingsByServiceId).flatMap(([serviceId, binding]) => [
      serviceId, binding.source,
      ...(binding.source === 'connected' ? [binding.selection ?? 'profile',
        ...(binding.profileId ? [binding.profileId] : []), ...('groupId' in binding ? [binding.groupId] : [])] : []),
      ...(binding.source === 'team_resource' ? [binding.resourceId, binding.deliveryMode] : []),
    ]) };
  }
  if (field === 'sessionConfigOptionOverrides' && selection.sessionConfigOptionOverrides) {
    return { kind: 'object', ids: Object.keys(selection.sessionConfigOptionOverrides.overrides) };
  }
  if (Array.isArray(value)) return { kind: 'array' };
  return { kind: typeof value === 'object' ? 'object' : typeof value === 'boolean' ? 'boolean'
    : typeof value === 'number' ? 'number' : 'string' };
}

function assertWorkflowSessionReuseCompatible(
  requested: WorkflowSessionAuthoringSelection,
  actual: WorkflowSessionConversation,
  keepSessionAgent = false,
): void {
  // Explicit existing targets keep their Agent; the canonical resume snapshot
  // decides which authored launch controls can apply when the runner is offline.
  for (const field of WORKFLOW_SESSION_AUTHORING_SELECTION_FIELD_IDS) {
    if (keepSessionAgent && field !== 'allowedTools' && field !== 'unlistedTools' && field !== 'approvalProfileId') continue;
    // Session Pending applies message fields. Other application capabilities do not
    // change Workflow reuse policy: no settings Actions run on retained Sessions.
    if (EXISTING_SESSION_FIELD_APPLICATIONS[field].via === 'message' || requested[field] === undefined) continue;
    const retained = field === 'agentTarget' ? actual.agentTarget : actual.runtimeSelection?.[field];
    let retainedSelection = field === 'agentTarget' ? { agentTarget: actual.agentTarget } : actual.runtimeSelection ?? {};
    if (field === 'capabilitySelection' && requested.capabilitySelection && actual.runtimeSelection?.capabilitySelection
      && areSessionCapabilitySelectionsEquivalentV1(requested.capabilitySelection, actual.runtimeSelection.capabilitySelection)) continue;
    let requestedValue: unknown = requested[field];
    let retainedValue: unknown = retained;
    // A Session records only what was chosen, so an unset field matches an authored "nothing chosen".
    if (requestedValue === null) retainedValue = retained ?? null;
    // Every Agent reports the runtime it started with; without a chosen one there is nothing to compare.
    if (field === 'runtimeDescriptorV1' && requestedValue === null) continue;
    if (field === 'unlistedTools') retainedValue = retained ?? 'ask';
    if (field === 'acpSessionModeId') {
      requestedValue = resolveSessionModeOverrideValue(requested.acpSessionModeId, actual.sessionModes);
      // A chosen mode must be the one the Agent runs in. Without one, compare with what was chosen
      // for the Session: an Agent also reports a mode of its own that nobody chose.
      const retainedModeId = resolveSessionModeOverrideValue(requestedValue !== '' && actual.sessionModes
        ? actual.sessionModes.currentModeId : actual.runtimeSelection?.acpSessionModeId, actual.sessionModes);
      retainedValue = retainedModeId;
      retainedSelection = retainedModeId ? { acpSessionModeId: retainedModeId } : {};
    }
    if (field === 'sessionConfigOptionOverrides') {
      const requestedConfig = requested.sessionConfigOptionOverrides;
      const retainedConfig = actual.runtimeSelection?.sessionConfigOptionOverrides;
      if (requestedConfig && Object.keys(requestedConfig.overrides).some((id) => !retainedConfig?.overrides[id])) {
        throw workflowConversationUnavailable(field, workflowSelectionDiagnostic(field, requested), workflowSelectionDiagnostic(field, retainedSelection));
      }
      requestedValue = requestedConfig && Object.fromEntries(Object.entries(requestedConfig.overrides).map(([id, entry]) => [id, entry.value]));
      retainedValue = requestedConfig && retainedConfig && Object.fromEntries(Object.keys(requestedConfig.overrides)
        .map((id) => [id, retainedConfig.overrides[id]?.value]));
    }
    if (retainedValue === undefined
      || createCanonicalJsonSigningInput(requestedValue) !== createCanonicalJsonSigningInput(retainedValue)) {
      throw workflowConversationUnavailable(field, workflowSelectionDiagnostic(field, requested), workflowSelectionDiagnostic(field, retainedSelection));
    }
  }
}

/** Session identity stays exact; authored continuity is interpreted by the common binder. */
export function createProductionWorkflowConversationOwner(deps: Readonly<{
  credentials?: StoredCredentials;
  serverId?: string;
  machineId: string;
  createFreshConversation: CreateFreshWorkflowSessionConversation;
  resolveFrozenRole?: (params: Pick<Parameters<WorkflowStepExecutor>[0], 'step' | 'invocation' | 'role'>) => ResolvedRoleV1 | undefined;
  resolveSharedRunConversation: (params: Readonly<{
    runId: string;
    invocation: WorkflowProgressEnvelopeV1;
    conversationBinding?: WorkflowConversationBinding;
  }>) => Promise<WorkflowSessionConversation | null>;
  resolveProducerConversation: (params: Readonly<{
    runId: string;
    producer: WorkflowAuthoredProducerRef;
    invocation: WorkflowProgressEnvelopeV1;
    producerBinding?: WorkflowProducerBinding;
  }>) => Promise<WorkflowSessionConversation | null>;
  resolveExistingSessionConversation: (params: Readonly<{
    sessionId: string;
    machineId: string;
    signal?: AbortSignal;
    onUnavailable?: (details: WorkflowConversationUnavailableDetailsV1) => void;
  }>) => Promise<WorkflowSessionConversation | null>;
}>): ProductionWorkflowConversationOwner {
  const readExisting = async (params: Parameters<typeof deps.resolveExistingSessionConversation>[0]) => {
    let refusal: WorkflowConversationUnavailableDetailsV1 | undefined;
    const actual = await deps.resolveExistingSessionConversation({ ...params, onUnavailable: (details) => { refusal = details; } });
    if (!actual && refusal) throw new WorkflowSessionCompositionError(refusal.code, refusal.code, refusal);
    return actual;
  };
  return {
    prepare: async (params): Promise<PreparedWorkflowSessionConversation> => {
      params.signal?.throwIfAborted();
      if (params.participant?.kind === 'session') {
        if (deps.serverId && params.participant.session.serverId !== deps.serverId
          && !await isServerProfileHomeIdentity(deps.serverId, params.participant.session.serverId)) {
          throw new WorkflowSessionCompositionError('target_unavailable');
        }
        if (params.conversationBinding?.kind !== 'existing_session'
          || params.conversationBinding.sessionId !== params.participant.session.sessionId
          || params.conversationBinding.machineId !== params.participant.machineId) {
          throw new WorkflowSessionCompositionError('workflow_execution_target_mismatch');
        }
      }
      if (params.invocation.execution?.kind === 'action'
        && (params.invocation.execution.actionId === 'session.spawn_new'
          || (params.invocation.execution.actionId === 'discussion.invite' && params.participant?.kind === 'model'))) {
        return { kind: 'workflow_session_conversation', existing: null };
      }
      const isOrigin = params.conversationBinding?.kind === 'origin_session'
        || params.execution.conversation?.kind === 'origin_session';
      if (!params.invocation.execution && isOrigin && params.invocation.recovery?.conversation === 'fresh_agent') {
        throw new WorkflowSessionCompositionError('workflow_recovery_conversation_unsupported');
      }
      const resolution = resolveWorkflowConversationSelection(params);
      if (resolution.kind === 'unavailable') throw workflowConversationUnavailable('recovery_execution_missing');
      if (resolution.kind === 'observe') {
        if (resolution.execution.kind !== 'session' && resolution.execution.kind !== 'session_ready') {
          throw new WorkflowSessionCompositionError('workflow_execution_target_mismatch');
        }
        // The executor rejoins this input directly. Neither fresh selection nor
        // a configuration/workspace read may replace or prevent its observation.
        return { kind: 'workflow_session_conversation', existing: null,
          ...(isOrigin ? { inputPath: 'origin_session' as const } : {}) };
      }
      if (isOrigin && !params.onOriginInputOffered) {
        throw new WorkflowSessionCompositionError('workflow_origin_input_offer_unavailable');
      }
      const selection = resolution.kind === 'select' ? resolution.binding : null;
      if ((selection?.kind === 'existing_session' || isOrigin) && params.execution.workspace?.kind === 'new_worktree') {
        throw workflowConversationUnavailable('workspace_mismatch', { kind: 'object', ids: ['new_worktree'] },
          { kind: 'object', ids: [selection?.kind ?? 'origin_session'] }, 'conversation_workspace_mismatch');
      }
      let existing: WorkflowSessionConversation | null = null;
      if (resolution.kind === 'retained') {
        if (resolution.execution.kind !== 'session' && resolution.execution.kind !== 'session_ready') {
          throw workflowConversationUnavailable('target_kind_mismatch', { kind: 'session' }, { kind: resolution.execution.kind });
        }
        const machineId = params.recoveryPreviousWorkspace?.machineId;
        if (!machineId) throw workflowConversationUnavailable('machine_mismatch', { kind: 'string' }, { kind: 'unset' });
        existing = await readExisting({
          sessionId: resolution.execution.sessionId, machineId,
          ...(params.signal ? { signal: params.signal } : {}),
        });
        if (!existing) throw workflowConversationUnavailable('session_unavailable', { kind: 'session', ids: [resolution.execution.sessionId] });
      } else if (selection?.kind === 'shared') {
        existing = await deps.resolveSharedRunConversation({ runId: params.runId, invocation: params.invocation,
          conversationBinding: selection });
      } else if (selection?.kind === 'from_step') {
        existing = await deps.resolveProducerConversation({
          runId: params.runId,
          producer: selection.producer,
          invocation: params.invocation,
          ...(params.producerBinding ? { producerBinding: params.producerBinding } : {}),
        });
        if (!existing) throw workflowConversationUnavailable('producer_conversation_missing', { kind: 'session', ids: [selection.producer.blockId] });
      } else if (selection?.kind === 'existing_session') {
        existing = await readExisting({
          sessionId: selection.sessionId,
          machineId: selection.machineId,
          ...(params.signal ? { signal: params.signal } : {}),
        });
        if (!existing) throw workflowConversationUnavailable('session_unavailable', { kind: 'session', ids: [selection.sessionId] });
      } else if (selection?.kind === 'origin_session') {
        if (!params.originSessionId) throw workflowConversationUnavailable('origin_session_missing');
        existing = await readExisting({
          sessionId: params.originSessionId, machineId: deps.machineId,
          ...(params.signal ? { signal: params.signal } : {}),
        });
        if (!existing || existing.sessionId !== params.originSessionId) {
          throw workflowConversationUnavailable(existing ? 'session_identity_mismatch' : 'session_unavailable',
            { kind: 'session', ids: [params.originSessionId] }, existing ? { kind: 'session', ids: [existing.sessionId] } : { kind: 'unavailable' });
        }
      }
      if (isOrigin && existing && existing.machineId !== deps.machineId) {
        throw workflowConversationUnavailable('machine_mismatch', { kind: 'string', ids: [deps.machineId] }, { kind: 'string', ids: [existing.machineId] });
      }
      if (isOrigin && (!existing || !params.originSessionId || existing.sessionId !== params.originSessionId)) {
        throw workflowConversationUnavailable(existing && params.originSessionId ? 'session_identity_mismatch' : 'origin_session_missing',
          params.originSessionId ? { kind: 'session', ids: [params.originSessionId] } : { kind: 'available' },
          existing ? { kind: 'session', ids: [existing.sessionId] } : { kind: 'unavailable' });
      }
      const admittedApprovalProfileId = readAdmittedStepApprovalProfileId(params.execution, params.origin);
      const baseSelection = admittedApprovalProfileId !== undefined && params.execution.approvalProfileId === undefined
        ? { ...params.execution, approvalProfileId: admittedApprovalProfileId }
        : params.execution;
      const effectiveSelection = ('tools' in params && params.tools !== undefined) || params.step.decisionMode !== undefined
        ? { ...baseSelection, allowedTools: [] as string[], unlistedTools: 'deny' as const }
        : baseSelection;
      if (existing && selection?.kind !== 'existing_session' && !isOrigin) {
        const actual = resolution.kind === 'retained' ? existing : await readExisting({
          sessionId: existing.sessionId, machineId: existing.machineId,
          ...(params.signal ? { signal: params.signal } : {}),
        });
        if (!actual) throw workflowConversationUnavailable('session_unavailable', { kind: 'session', ids: [existing.sessionId] });
        existing = actual;
        assertWorkflowSessionReuseCompatible(effectiveSelection, actual);
      } else if (existing && (selection?.kind === 'existing_session' || isOrigin)) {
        assertWorkflowSessionReuseCompatible(effectiveSelection, existing, true);
      }
      params.signal?.throwIfAborted();
      return {
        kind: 'workflow_session_conversation',
        existing,
        ...(isOrigin ? { inputPath: 'origin_session' as const } : {}),
      };
    },
    materialize: async (prepared, params) => {
      const { conversation: authoredConversation, workspace: _workspace, ...authoredSelection } = params.execution;
      const directory = authoredConversation?.kind === 'fresh' ? authoredConversation.directory : undefined;
      if (prepared.existing) {
        if (prepared.existing.machineId !== params.workspace.machineId) {
          throw workflowConversationUnavailable('machine_mismatch', { kind: 'string', ids: [prepared.existing.machineId] },
            { kind: 'string', ids: [params.workspace.machineId] }, 'conversation_workspace_mismatch');
        }
        if (!directory && !canonicalAbsolutePathsEqual(prepared.existing.directory, params.workspace.directory)) {
          throw workflowConversationUnavailable('workspace_mismatch', { kind: 'object' }, { kind: 'object' }, 'conversation_workspace_mismatch');
        }
        if (params.step.inputMode === 'none' || (!params.observationOnly && (
          params.conversationBinding?.kind === 'existing_session' || params.execution.conversation?.kind === 'existing_session'
          || prepared.inputPath === 'origin_session'
        ))) {
          const credentials = deps.credentials;
          if (!credentials) throw workflowConversationUnavailable('account_scope_unavailable');
          params.signal?.throwIfAborted();
          const requestedSessionId = prepared.inputPath === 'origin_session'
            ? params.originSessionId
            : params.conversationBinding?.kind === 'existing_session'
              ? params.conversationBinding.sessionId
              : params.execution.conversation?.kind === 'existing_session'
                ? params.execution.conversation.sessionId
                : prepared.existing.sessionId;
          const requestedMachineId = prepared.inputPath === 'origin_session'
            ? deps.machineId
            : params.conversationBinding?.kind === 'existing_session'
              ? params.conversationBinding.machineId
              : params.execution.conversation?.kind === 'existing_session'
                ? (params.execution.conversation.machineId ?? params.workspace.machineId)
                : params.workspace.machineId;
          if (!requestedSessionId) throw workflowConversationUnavailable('origin_session_missing');
          let refusal: WorkflowConversationUnavailableDetailsV1 | undefined;
          const authorized = consumeVerifiedWorkflowSessionAuthorization(prepared.existing, {
            credentials,
            sessionId: requestedSessionId,
            machineId: requestedMachineId,
          }) ?? await resolveWorkflowAuthorizedSession({ credentials,
            sessionId: requestedSessionId, machineId: requestedMachineId,
            onUnavailable: (details) => { refusal = details; },
            ...(params.signal ? { signal: params.signal } : {}) });
          if (!authorized) throw refusal ? new WorkflowSessionCompositionError(refusal.code, refusal.code, refusal)
            : workflowConversationUnavailable('session_unavailable', { kind: 'session', ids: [requestedSessionId] });
          // A live origin receives context through its existing host input queue.
          // It needs neither native resume support nor another launch/configuration request.
          if (prepared.inputPath === 'origin_session' && authorized.target.rawSession.active === true) {
            return prepared.existing;
          }
          // Nobody's sign-in starts this Session here: the Home asks this computer to once the message waits in it.
          if (params.step.inputMode !== 'none' && isSessionNamedByHeldWorkflowStart(credentials, requestedSessionId)) return prepared.existing;
          const resumed = await requestInactiveSessionResume({ credentials,
            sessionId: prepared.existing.sessionId, requestId: `workflow:${params.runId}:${params.invocationRecordId ?? params.invocation.logicalInvocationRecordId}:session-ready`,
            rawSession: authorized.target.rawSession, metadata: authorized.metadata,
            executionAuthority: 'account_automation',
            incomingOptions: workflowSessionResumeOptions(params.execution), waitForReady: true,
            machineRpcTransport: async (method, request, options) => await callExactMachineRpc({
              credentials, machineId: prepared.existing!.machineId, requireCurrentMachine: true,
              authorityCeiling: 'account_automation', method, request, ...options,
            }),
            ...(params.signal ? { signal: params.signal } : {}) });
          if (!resumed.ok) {
            // An authored Pending input can be accepted even while the readiness check reports a Stop hold.
            if (resumed.code === 'held_by_person' && params.step.inputMode !== 'none' && prepared.inputPath !== 'origin_session') {
              return prepared.existing;
            }
            if (resumed.code === 'held_by_person') throw new WorkflowSessionCompositionError(resumed.code, resumed.message);
            const reason = resumed.spawnRefusalReason;
            const launchDetail = resumed.errorDetail?.kind === 'launch_error' ? resumed.errorDetail : undefined;
            const custodyRefusal = readRequesterSessionCustodyRefusalCode(reason);
            const code = custodyRefusal && launchDetail?.failureCause?.code === custodyRefusal ? launchDetail.code : reason;
            const cause = launchDetail?.failureCause?.code === reason ? launchDetail?.failureCause : undefined;
            const runtimeIssue = reason && code ? projectSessionRuntimeIssueMetadataV1({
              v: 1, scope: 'primary_session', status: 'failed', code, source: 'unknown', occurredAt: Date.now(),
              failureCause: { phase: cause?.phase ?? 'client_start', failureReason: cause?.failureReason ?? 'unknown', code: reason },
            }) : undefined;
            throw new WorkflowSessionCompositionError(resumed.code, resumed.messageFromLaunch ? resumed.code : resumed.message,
              undefined, undefined, runtimeIssue, resumed.failureCause);
          }
        }
        return prepared.existing;
      }
      params.signal?.throwIfAborted();
      if (!params.execution.agentTarget) throw new WorkflowSessionCompositionError('target_unavailable');
      const toolFree = params.tools !== undefined || params.step.decisionMode !== undefined;
      const selection = toolFree
        ? { ...authoredSelection, allowedTools: [...(params.tools ?? [])], unlistedTools: 'deny' as const }
        : authoredSelection;
      const frozenRole = deps.resolveFrozenRole?.(params);
      const initialTitle = params.stepOrdinal === undefined ? null : formatWorkflowStepSessionTitle({
        step: params.step, stepOrdinal: params.stepOrdinal,
        ...(params.item ? { item: params.item } : {}),
      });
      const conversation = await deps.createFreshConversation({
        selection,
        ...(directory ? { directory } : {}),
        ...(toolFree ? { tools: params.tools ?? ([] as const) } : {}),
        ...(params.participant?.kind === 'model' ? { launch: params.participant.launch } : {}),
        ...(frozenRole ? { frozenRole } : {}),
        ...(params.admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1: params.admittedPresetSecretBindingsV1 } : {}),
        ...(params.initialTriggers?.length ? { initialTriggers: params.initialTriggers } : {}),
        ...(initialTitle === null ? {} : { initialTitle }),
        workspace: params.workspace,
        creationKey: `workflow:${params.runId}:${params.invocationRecordId ?? params.invocation.logicalInvocationRecordId}`,
        startupAuthorization: params.authorization,
        ...(params.source ? { source: params.source } : {}),
        ...(params.sourceKey ? { sourceKey: params.sourceKey } : {}),
        ...(params.frozenChildrenSavedBy ? { frozenChildrenSavedBy: params.frozenChildrenSavedBy } : {}),
        ...(params.automationCause ? { automationCause: params.automationCause } : {}),
        ...(params.workflowApprovalProfileSource ? { workflowApprovalProfileSource: params.workflowApprovalProfileSource } : {}),
        ...(params.origin ? { origin: params.origin } : {}),
        ...(params.invocation.execution?.kind === 'action' && params.invocation.execution.actionId === 'discussion.invite'
          ? { retainedInvitationApproval: params.invocation.execution } : {}),
        onInvitationApproval: async execution => await params.onExecutionObservation?.({ execution }),
        ...(params.invocation.execution?.kind === 'action' && params.invocation.execution.actionId === 'session.spawn_new'
          && params.invocation.execution.awaitedOperations?.[0]
          ? { retainedStartupOperation: params.invocation.execution.awaitedOperations[0],
            retainedStartupOperationSnapshot: params.invocation.execution.output
              && typeof params.invocation.execution.output === 'object' && !Array.isArray(params.invocation.execution.output)
              && 'operation' in params.invocation.execution.output
              ? params.invocation.execution.output.operation : undefined } : {}),
        onStartupObservation: async (operation, serverId) => {
          if (operation.actionId !== 'session.spawn_new' || operation.scope.machineId !== params.workspace.machineId) {
            throw new Error('workflow_invocation_fact_conflict');
          }
          const creationKey = `workflow:${params.runId}:${params.invocationRecordId ?? params.invocation.logicalInvocationRecordId}`;
          await params.onExecutionObservation?.({ execution: { kind: 'action', actionId: operation.actionId,
            actionRequestId: creationKey, localInputId: creationKey, input: { creationKey },
            output: projectNativeJsonValueForTransport({ operation }),
            awaitedOperations: [{ key: 'startup', serverId,
              machineId: params.workspace.machineId, operationId: operation.operationId }] },
            ...(operation.setupReview ? { setupConsentOutput: { operation } } : {}) });
        },
        ...(params.observationOnly ? { observationOnly: true } : {}),
        ...(params.signal ? { signal: params.signal } : {}),
      });
      params.signal?.throwIfAborted();
      if (conversation.machineId !== deps.machineId
        || (!directory && (!conversation.directory || !canonicalAbsolutePathsEqual(conversation.directory, params.workspace.directory)))) {
        throw conversation.machineId !== deps.machineId
          ? workflowConversationUnavailable('machine_mismatch', { kind: 'string', ids: [deps.machineId] }, { kind: 'string', ids: [conversation.machineId] })
          : workflowConversationUnavailable('workspace_mismatch', { kind: 'object' }, { kind: 'object' });
      }
      return conversation;
    },
  };
}

/**
 * Concrete daemon Session composition. Durable invocation rows remain the
 * only conversation correspondence store: these read callbacks project prior
 * exact Session ids and this adapter creates only genuinely fresh Sessions.
 */
export function createProductionWorkflowSessionStepExecutor(deps: Readonly<{
  credentials: StoredCredentials;
  workDepth?: number;
  resolveRoleInstructions?: (params: Parameters<WorkflowStepExecutor>[0]) => string | undefined;
  resolveFrozenRole?: Parameters<typeof createProductionWorkflowConversationOwner>[0]['resolveFrozenRole'];
  machineId: string;
  machineAdmissionTransport: NonNullable<Parameters<typeof enqueueWorkflowSessionInput>[0]['machineAdmissionTransport']>;
  /** Canonical prepared Session-creation owner; this adapter never authors raw spawn options. */
  createFreshConversation: CreateFreshWorkflowSessionConversation;
  resolveSharedRunConversation: (params: Readonly<{
    runId: string;
    invocation: WorkflowProgressEnvelopeV1;
    conversationBinding?: WorkflowConversationBinding;
  }>) => Promise<WorkflowSessionConversation | null>;
  resolveProducerConversation: (params: Readonly<{
    runId: string;
    producer: WorkflowAuthoredProducerRef;
    invocation: WorkflowProgressEnvelopeV1;
    producerBinding?: WorkflowProducerBinding;
  }>) => Promise<WorkflowSessionConversation | null>;
  resolveExistingSessionConversation: Parameters<typeof createProductionWorkflowConversationOwner>[0]['resolveExistingSessionConversation'];
  sessionInput?: Parameters<typeof createWorkflowSessionStepExecutor>[0]['sessionInput'];
  originSessionInput?: Parameters<typeof createWorkflowSessionStepExecutor>[0]['originSessionInput'];
  materializeReview?: Parameters<typeof createWorkflowSessionStepExecutor>[0]['materializeReview'];
}>): WorkflowStepExecutor {
  const conversations = createProductionWorkflowConversationOwner(deps);
  return createWorkflowSessionStepExecutor({
    credentials: deps.credentials,
    ...(deps.workDepth !== undefined ? { workDepth: deps.workDepth } : {}),
    ...(deps.resolveRoleInstructions ? { resolveRoleInstructions: deps.resolveRoleInstructions } : {}),
    ...(deps.sessionInput ? { sessionInput: deps.sessionInput } : {}),
    ...(deps.originSessionInput ? { originSessionInput: deps.originSessionInput } : {}),
    ...(deps.materializeReview ? { materializeReview: deps.materializeReview } : {}),
    prepareConversation: async (params) => await conversations.prepare(params),
    materializeConversation: async (prepared, params) => {
      const conversation = await conversations.materialize(prepared, params);
      return { sessionId: conversation.sessionId, machineAdmissionTransport: deps.machineAdmissionTransport };
    },
  });
}
