import { createTestWorkflowCoordinator as createWorkflowCoordinator } from './workflowCoordinator.testkit';
import axios from 'axios';
import { areSameAgentRoutingIdentity } from '@happier-dev/agents/runtime/identity/routing';
import { encodeBase64, encryptLegacy, encryptWithDataKey } from '@/api/encryption';
import { createResourceDataKey } from '@/api/encryption/resourceDataKey';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import type { CapabilitiesDescribeResponse } from '@happier-dev/protocol/capabilities';
import { registerCapabilitiesHandlers } from '@/rpc/handlers/capabilities';
import { createCliActionDeps } from '@/session/actions/createCliActionDeps';
import {
  AccountSettingsSchema, ActionIdSchema, DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, buildBackendTargetKeyV2, readBackendTargetRefV2,
  createActionExecutor, type ActionExecutorDeps,
  type ActionExecutorContext, type JsonValue, StrictJsonValueSchema, ActionsSettingsV1Schema, type ActionsSettingsV1,

  ReviewCommentV1Schema, type ReviewCommentV1,
  ResolvedRoleV1Schema,
} from '@happier-dev/protocol';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID } from '@happier-dev/protocol/actions/approvalProfileIdV1';
import { readSessionInputCausalPermissionAuthorityV1, SessionInputRequestV2Schema, settleSessionInputRequestV2, withSessionInputAuthority } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { REVIEW_COMMENT_PRINCIPAL_HEADER_V1, ReviewCommentActionOutputSchemasV1, ReviewCommentPrincipalHeaderV1Schema } from '@happier-dev/protocol/reviews/comments/actions';
import { sealReviewCommentSensitiveEnvelopeV1, splitReviewCommentV1, type StoredReviewCommentV1 } from '@happier-dev/protocol/reviews/comments/content';
import { deriveReviewCommentStructuralMutationV1, ReviewCommentCommitMutationRequestV1Schema, ReviewCommentPrepareMutationRequestV1Schema } from '@happier-dev/protocol/reviews/comments/mutation';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { createExecutionRunPermissionHandler } from '@/agent/executionRuns/policy/executionRunPermissionDecision';
import { createNativeRunHappierMcpBridge } from '@/agent/runtime/bridges/executionRun/nativeRunHappierMcpBridge';
import { callSessionMcpTool } from '@/cli/commands/toolsSessionMcp';
import { prepareRequesterSessionBootstrap } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { createPluginInvocationActionsService } from '@/plugins/runtime/invocation/services/actions';
import { createPluginActionCallerMaterializationFixture } from '@/plugins/runtime/invocation/services/actionCaller.testkit';
import { admitAgentNativeMcpPlacementForHost, createStablePluginExecService } from '@/plugins/runtime/invocation/services/exec';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { bindApiSessionSocketMock, createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { createCliActionExecutor } from '@/session/actions/createCliActionExecutor';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { readOrCreateInstallationIdentity } from '@/daemon/identity/store';
import { withConfiguredDaemonTestHome } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import type { ReviewVerificationScopeV1 } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { ReviewCommentCreateRequestV1Schema } from '@happier-dev/protocol/reviews/comments/v1';
import { createActionExecuteFailureError, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionCompletionRunObservationV1 } from '@happier-dev/protocol/actions/actionCompletion';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { withExecutionRunStartFailureDetails } from '@happier-dev/protocol';
import { REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import {
  getWorkflowStarterExamplesV1, materializeWorkflowAcceptedSnapshotV1,
  resolveBuiltinWorkflowDefinitionV1, type WorkflowDefinitionV1, type WorkflowAcceptedAuthorizationV1, type WorkflowStep,
  WorkflowDefinitionV1Schema,
  captureWorkflowDiscussionV1,
  WorkflowTriggerRemoveRequestV1Schema,
} from '@happier-dev/protocol/workflows';
import { workflowInvocationKey, type WorkflowStepExecutor } from './coordinator';
import { bindAutomationWorkflowInputs, WorkflowInputResolutionError, type WorkflowJsonValue } from './input';
import { createWorkflowSessionStepExecutor, createProductionWorkflowConversationOwner } from './sessionStepExecutor';
import { materializeWorkflowSessionReview } from './reviewSessionStep';
import { buildWorkflowActionContext } from './workflowActionContext';
import { createWorkflowDetachedExecutionRunStepExecutor, createWorkflowStepExecutorDispatcher } from './executionRunStepExecutor';
import { createInMemoryWorkflowCoordinatorStore } from './workflowCoordinator.testkit';
import { createCoordinatorWorkspaceResolver, prepareWorkflowAcceptedWorkspaceTarget, verifyWorkflowWorkspaceCurrentness } from './resolveWorkflowWorkspace';
import { AgentProfile } from '@/agent/executionRuns/profiles/agent/AgentProfile';
import { ExecutionRunResultContractV1Schema } from '@happier-dev/protocol/execution/runs/resultContractV1';
import { routeSessionGoalControl } from '@/session/goalControls/sessionGoalControlRouter';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { SessionGoalSetRequestV1Schema, type SessionGoalSetRequestV1 } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateRpc';
import { createWorkflowTriggerActions, type WorkflowTriggerActionsDependencies } from '@happier-dev/protocol/actions/executor/workflowTriggerActions';
import { createWorkflowActionExecutor } from '@happier-dev/protocol/actions/executor/workflowAccountActions';
import { createWorkflowDefinitionActions } from '@happier-dev/protocol/actions/executor/workflowDefinitions';
import type { AutomationDefinitionDetail } from '@happier-dev/protocol/automations/automationApiV3';
import { AutomationTriggerDetailSchema } from '@happier-dev/protocol/automations/automationTriggerProjectionV1';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { AutomationSessionLifecycleTriggerSchema, projectAutomationSessionLifecycleStructuralTrigger } from '@happier-dev/protocol/automations/automationTriggerDefinition';
import { openAutomationTriggerDefinitionStoredEnvelopeV1, sealAutomationTriggerDefinitionStoredEnvelopeV1 } from '@happier-dev/protocol/automations/automationTriggerDefinitionStoredContent';
import { ScmComparisonCaptureInputSchema, ScmComparisonCaptureOutputSchema } from '@happier-dev/protocol/scm/diffSummary';
import { createWorkflowAccountRunActionOwner } from '@happier-dev/protocol/actions/executor/workflowRunActions';
import { sealWorkflowAcceptedSnapshotStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1,
  openWorkflowAcceptedSnapshotStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import { createWorkflowRunUsageAccumulatorV1, WorkflowRunSummaryV1Schema, type WorkflowUsageV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { WorkflowRunRecipientCensusResponseV1Schema } from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import type { SessionMessageReplyOutcomeV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { DiscussionOpenedMessageV1Schema, DiscussionReadResultV1Schema } from '@happier-dev/protocol/discussions/actions';
import { DiscussionMessagesQueryV1Schema } from '@happier-dev/protocol/discussions/api';
import historicalReviewAndConvergeV1 from '../../../../../packages/protocol/src/workflows/fixtures/historicalReviewAndConvergeV1.json';
import { REVIEW_ARTIFACT_KIND_V1, ReviewRoundBindingV1Schema } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { createInMemoryReviewRecordPortV1 } from '../../../../../packages/protocol/src/reviews/reviewArtifactV1.testkit';
import { projectReviewNeedsYouV1, type ReviewRequestedReviewerV1, type ReviewVerdictV1 } from '@happier-dev/protocol/reviews/reviewHumanV1';
import { reviewReviewerIdsForStartV1, reviewReviewerIdForSelectionV1, type ReviewStartInput } from '@happier-dev/protocol/reviews/reviewStart';
import { ReviewStartInputSchema } from '@happier-dev/protocol/reviews/reviewStart';
import * as reviewComposition from '@happier-dev/protocol/workflows/builtins/reviewAndConverge';
import { admitAgentStartV1 } from '@happier-dev/protocol/account/settings/admitAgentStartV1';
import { readWorkflowRunLeafStartRequestV1 } from '@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1';
import { RoleArtifactV1Schema } from '@happier-dev/protocol/prompts/roles/roleArtifactV1';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';

const socket = vi.hoisted(() => ({ io: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: socket.io }));

const agentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.codex', localId: 'codex' } };
const engine = buildBackendTargetKeyV2(agentTarget);
const otherAgentTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
const otherEngine = buildBackendTargetKeyV2(otherAgentTarget);
const workspace = { machineId: 'machine', directory: '/repo', checkoutRootPath: '/repo' };
const credentials = { token: 'native-boundary-fixture', encryption: null };
// Persisted user choices at the Account-settings boundary, not an executor
// bypass or a mocked policy decision. Default confirmation is tested separately.
const allowedCommentActions = ActionsSettingsV1Schema.parse({ v: 1,
  approvalWaivedSurfaces: { 'reviews.comments.transition': ['agent'], 'reviews.comments.setDisposition': ['agent'] } });
const askCommentActions = ActionsSettingsV1Schema.parse({ v: 1,
  actions: { 'reviews.comments.transition': { approvalRequiredSurfaces: ['agent'] },
    'reviews.comments.setDisposition': { approvalRequiredSurfaces: ['agent'] } } });
const allowedPrAction = ActionsSettingsV1Schema.parse({ v: 1,
  approvalWaivedSurfaces: { 'scm.pullRequest.openOrReuse': ['agent'] } });

function builtin(id: string): WorkflowDefinitionV1 {
  const resolved = resolveBuiltinWorkflowDefinitionV1(id);
  if (!resolved) throw new Error(`Missing built-in ${id}`);
  return resolved.definition;
}

function historicalReview(): WorkflowDefinitionV1 {
  return WorkflowDefinitionV1Schema.parse(historicalReviewAndConvergeV1);
}

function engineReviewers(engineIds: readonly string[]) {
  return engineIds.map(engineId => ({ kind: 'engine' as const, engineId }));
}

type AcceptanceOptions = Pick<Parameters<typeof materializeWorkflowAcceptedSnapshotV1>[0], 'admission'> & {
  source?: Parameters<typeof materializeWorkflowAcceptedSnapshotV1>[0]['context']['source'];
  effects?: Partial<Parameters<typeof materializeWorkflowAcceptedSnapshotV1>[0]['effects']>;
  observeSessionAccess?: () => boolean;
};
async function accepted(definition: WorkflowDefinitionV1, evidence: Record<string, WorkflowJsonValue> = {}, origin = true, discussion = false,
  options?: AcceptanceOptions) {
  const inputs = bindAutomationWorkflowInputs({ definition, evidence });
  const result = await materializeWorkflowAcceptedSnapshotV1({ definition, context: {
    source: options?.source ?? { kind: 'inline' }, inputs, machineId: workspace.machineId, executionTarget: { kind: 'session' },
    workspaceTarget: { project: workspace }, origin: { kind: 'direct', ...(origin && !discussion ? { originSessionId: 'origin' } : {}),
      ...(discussion ? { discussion: { discussion: { serverId: 'home', discussionId: 'discussion' }, messageId: 'question', throughSeq: 2 } } : {}) },
    authorization: { principal: { kind: 'host' } },
  }, roleSelection: { defaultEngine: { agentTargetKey: engine }, availableAgentTargetKeys: [engine, otherEngine] },
  admission: options?.admission ?? { kind: 'user' }, effects: {
    resolveSessionTarget: async (value) => {
      const address = typeof value === 'string' ? { serverId: 'home', sessionId: value } : value;
      return (options?.observeSessionAccess?.() ?? true) && address && typeof address === 'object' && !Array.isArray(address)
        && address.serverId === 'home' && typeof address.sessionId === 'string'
        ? { address: { serverId: address.serverId, sessionId: address.sessionId }, machineId: workspace.machineId } : null;
    }, // authorized Session metadata/transport boundary
    resolveTargetAvailability: async () => true, // native installed-engine inventory boundary
    readActionContract: async (id) => {
      const parsed = ActionIdSchema.safeParse(id);
      if (!parsed.success) return null;
      const spec = getActionSpec(parsed.data);
      return freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(spec));
    },
    ...options?.effects,
  } });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.snapshot;
}

type NativeRun = { localInputId: string; value: JsonValue; intent: string; failed?: boolean };
type Fixtures = {
  reviewCreateFailure?: ActionExecuteFailure;
  workDepthLimit?: number;
  reviewCounts?: { total: number; needsDecision: number } | (() => { total: number; needsDecision: number });
  reviewRequests?: readonly ReviewRequestedReviewerV1[];
  reviewVerdicts?: readonly ReviewVerdictV1[];
  serverId?: string;
  happierGoal?: boolean;
  checks?: readonly JsonValue[];
  rawAgentOutput?: (value: JsonValue) => string;
  agentResult?: JsonValue;
  opinion?: 'agree' | 'disagree' | 'uncertain';
  recentSessionTurn?: string;
  usage?: number; budget?: number;
  session?: (id: string, input: Parameters<WorkflowStepExecutor>[0]['input']) => JsonValue | Promise<JsonValue>;
  reply?: (sessionId: string, stepId: string) => SessionMessageReplyOutcomeV1;
  discussionRead?: NonNullable<ActionExecutorDeps['discussionAction']>;
  reviewerFailureCode?: string;
  reviewerUsage?: WorkflowUsageV1;
  reviewerProvisioningRefusal?: 'retained' | 'first';
  messageRefusal?: string;
  reviewerStartRefusal?: 'agent_isolation_unavailable';
  detachedReviewerStartFailure?: ActionExecuteFailure;
  readExecutionProtocol?: ActionExecutorDeps['executionRunCheckProtocolV2'];
  reviewCatalogRefusal?: boolean;
  reviewPartial?: boolean;
  reviewLaunchFailureAgentId?: string;
  requireReviewWorkflowReadProof?: boolean;
  comments?: () => readonly ReviewCommentV1[];
  panelCommentIds?: readonly string[];
  judgeVerdicts?: JsonValue[];
  commentWrite?: (actionId: string, input: unknown) => Promise<unknown>;
  actionsSettings?: ActionsSettingsV1;
  approvalsCreate?: ActionExecutorDeps['approvalsCreate'];
  workflowAction?: ActionExecutorDeps['workflowAction'];
  prepareWorkspace?: Parameters<typeof createWorkflowAccountRunActionOwner>[0]['prepareWorkspace'];
  reviewSessionAccess?: (observation: number) => boolean;
  freshSessionId?: string;
  onFreshSessionStart?: (launch: unknown) => void;
  machineAdmission?: ActionExecutorContext['machineAdmission'];
  observeNativeStart?: (
    ...args: [...Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>, runId: string]
  ) => Promise<void>;
};

/** Only native execution/session transports and persistent network reads are faked.
 * Admission, role selection, reference binding, both leaf adapters, Action
 * preparation/completion, loop bookkeeping and result decoding remain real. */
function harness(fixtures: Fixtures = {}) {
  // Artifact storage and the admitted Home aggregate read are boundaries. The
  // real Review record port owns start, coverage projection and settlement.
  const reviewRecords = createInMemoryReviewRecordPortV1({
    beforeCreate: () => {
      if (fixtures.reviewCreateFailure) throw createActionExecuteFailureError(fixtures.reviewCreateFailure);
    },
  });
  const aggregateReads: string[] = [];
  let store = createInMemoryWorkflowCoordinatorStore();
  const snapshots = new Map<string, string>();
  const retainSnapshot = (runId: string, snapshot: Awaited<ReturnType<typeof accepted>>) => snapshots.set(runId,
    serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account', runId }, acceptedSnapshot: snapshot })));
  const openRetainedSnapshot = (runId: string) => {
    const retained = snapshots.get(runId);
    if (!retained) throw new Error('Missing admitted Workflow');
    const opened = openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
      binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'account', runId },
      envelope: parseWorkflowStoredContentEnvelopeV1(retained) });
    if (opened.kind !== 'available') throw new Error('Admitted Workflow unavailable');
    return opened.content;
  };
  const keyCensus = (runId: string) => WorkflowRunRecipientCensusResponseV1Schema.parse({ runId, ownerAccountId: 'account', visibleTeamId: null,
    encryptionMode: 'plain', access: 'owner', ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null },
    dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [] });
  const terminalWorkflows = new Map<string, Awaited<ReturnType<ReturnType<typeof createWorkflowCoordinator>['run']>>>();
  const runSummary = (runId: string) => WorkflowRunSummaryV1Schema.parse({ id: runId, sourceArtifactId: null, ownerAccountId: 'account', visibleTeamId: null,
    attentionRequired: false, failureUnseen: false, invocationAttentionRequired: false, attentionSeenFailureAt: null, finishedAt: null,
    origin: { kind: 'direct' }, state: terminalWorkflows.get(runId)?.state ?? 'running', revision: 1, machineId: workspace.machineId,
    workflowCustodyState: 'pending', originDeliveryAckRevision: null,
    availability: { pause: true, resumeBoundary: false, restoreWorkspace: false, cancel: true, inspectExecution: false, disabledReasons: [] },
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
  const runOwner = createWorkflowAccountRunActionOwner({ resolveAccountId: async () => 'account',
    resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
    normalizeAbsolutePath: path => path.startsWith('/') ? path : null,
    prepareWorkspace: fixtures.prepareWorkspace ?? (async ({ projectTarget }) => ({ ok: true, workspaceTarget: { project: { ...projectTarget, checkoutRootPath: projectTarget.directory } } })),
    randomBytes: () => { throw new Error('plain_account_needs_no_keys'); },
    definitions: { get: async () => { throw new Error('unexpected_definition_read'); } },
    resolveRunReportPolicy: async () => ({ preset: 'important' }),
    resolveMaterializationContext: async () => ({
      roleSelection: { defaultEngine: { agentTargetKey: engine }, availableAgentTargetKeys: [engine, otherEngine] },
      effects: {
        resolveTargetAvailability: async () => true,
        resolveSessionTarget: async value => value && typeof value === 'object' && !Array.isArray(value)
          && value.serverId === 'home' && typeof value.sessionId === 'string'
          ? { address: { serverId: value.serverId, sessionId: value.sessionId }, machineId: workspace.machineId } : null,
        readActionContract: async id => {
          const parsed = ActionIdSchema.safeParse(id);
          return parsed.success ? freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(parsed.data))) : null;
        },
      },
    }),
    storage: { execute: async operation => {
      if (operation.operation === 'admit') {
        snapshots.set(String(operation.runId), String(operation.acceptedEnvelope));
        return { kind: 'created', run: runSummary(String(operation.runId)) };
      }
      if (operation.operation === 'invocations.list') {
        const rows = await Promise.all(store.list().filter(row => row.runId === operation.runId)
          .map(row => store.readInvocationBindingRow(row.recordId)));
        const root = await store.readInvocationBindingRow(workflowInvocationKey({ runId: operation.runId, blockId: '$root', scope: [], attempt: 0 }));
        if (root && !rows.some(row => row?.index.id === root.index.id)) rows.unshift(root);
        const parentRecordIds = Array.isArray(operation.parentRecordIds) ? new Set(operation.parentRecordIds.map(String)) : undefined;
        // The storage selection contract: one exact record, one parent's members, one member slot or a batch of parents.
        const selected = rows.flatMap(row => row && (operation.invocationId === undefined || row.index.id === operation.invocationId)
          && (operation.parentRecordId === undefined || row.index.parentRecordId === operation.parentRecordId)
          && (operation.memberOrdinal === undefined || row.index.memberOrdinal === operation.memberOrdinal)
          && (!parentRecordIds || row.index.parentRecordId !== null && parentRecordIds.has(row.index.parentRecordId)) ? [row] : []);
        return { invocations: selected.map(row => row.index), parentRevision: 1,
          ...(operation.progressEnvelopes === true ? { keyCensus: keyCensus(operation.runId), progressEnvelopesByInvocationId: Object.fromEntries(selected.map(row => [
            row.index.id, serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
              binding: { v: 1, purpose: 'invocation_progress', accountId: 'account', runId: row.index.runId,
                recordId: row.index.id, sequence: row.index.sequence, parentRecordId: row.index.parentRecordId,
                memberOrdinal: row.index.memberOrdinal, attempt: row.index.attempt }, progress: row.progress })),
          ])) } : {}) };
      }
      if (operation.operation === 'invocations.get') {
        const row = await store.readInvocationBindingRow(String(operation.invocationId));
        if (!row || row.index.runId !== operation.runId) throw new Error('unexpected_invocation_read');
        return { invocation: { index: row.index, parentRevision: 1,
          contentEnvelope: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({ mode: 'plain',
            binding: { v: 1, purpose: 'invocation_progress', accountId: 'account', runId: row.index.runId,
              recordId: row.index.id, sequence: row.index.sequence, parentRecordId: row.index.parentRecordId,
              memberOrdinal: row.index.memberOrdinal, attempt: row.index.attempt }, progress: row.progress })) } };
      }
      const retained = snapshots.get(String(operation.runId));
      if (operation.operation === 'get' && !retained && operation.prepareAdmission) {
        return { run: null, keyCensus: keyCensus(String(operation.runId)) };
      }
      if (operation.operation === 'get' && !retained) throw Object.assign(new Error('run_not_found'), { code: 'run_not_found' });
      if (operation.operation !== 'get' || !retained) throw new Error('unexpected_run_read');
      const runId = String(operation.runId);
      return { run: runSummary(runId),
        acceptedEnvelope: retained,
        checkpointEnvelope: null, resultEnvelope: null,
        keyCensus: keyCensus(runId) };
    } },
  });
  const events: string[] = [];
  const nativeRuns = new Map<string, NativeRun>();
  const launches: { sessionId: string | null | undefined; request: Record<string, unknown>;
    options?: Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>[2] }[] = [];
  const notifications: unknown[] = [];
  const goals: unknown[] = [];
  let goalMetadata: Record<string, unknown> = { machineId: 'machine', path: '/repo',
    runtimeDescriptorV1: { v: 1, agentId: 'custom-acp', agent: { definitionId: 'configured-test' } },
    acpConfiguredBackendV1: { v: 1, updatedAt: 1, backendId: 'configured-test', title: 'Configured Agent' } };
  const goalControl = (operation: 'get' | 'set', request?: SessionGoalSetRequestV1) => routeSessionGoalControl({
    token: credentials.token, credentials, sessionId: 'origin',
    rawSession: createSessionRecordFixture({ id: 'origin', active: false, machineId: 'machine', path: '/repo', encryptionMode: 'plain' }),
    metadata: goalMetadata, currentMachineId: 'machine', mode: 'plain', ctx: null, operation,
    ...(request ? { request } : {}), callLiveSessionRpc: async () => { throw new Error('inactive Session has no RPC'); },
    // Session persistence is the transport boundary; Goal routing/merge/custody remain real.
    stageWorkStateMutation: async mutation => { goalMetadata = { ...goalMetadata,
      sessionWorkStateV1: mutation.op.kind === 'set' ? mutation.op.value : null }; },
  });
  const removedTriggers: unknown[] = [];
  const reviewReads: string[] = [];
  const reviewInventoryReads: Parameters<NonNullable<ActionExecutorDeps['reviewEnginesList']>>[0][] = [];
  const commentReads: { actionId: string; commentId?: string }[] = [];
  const sessionTargets: string[] = [];
  const scmRequests: unknown[] = [];
  let checkIndex = 0;
  let sessionStep: Parameters<WorkflowStepExecutor>[0] | undefined;
  const sessionSteps = new Map<string, Parameters<WorkflowStepExecutor>[0]>();
  const sessionInputs: { sessionId: string; stepId: string; text: string }[] = [];
  const pendingVerification = new Map<string, ReviewVerificationScopeV1>();
  const sentMessages: { sessionId: string; message: string }[] = [];
  /** The permission each message asks of the Session it is sent to. */
  const sentPermissions: unknown[] = [];
  let enqueueIndex = 0;
  let sessionAccessObservations = 0;
  const nativeDeps: Partial<ActionExecutorDeps> = {
    reviewRecords: () => reviewRecords,
    ...(fixtures.approvalsCreate ? { approvalsCreate: fixtures.approvalsCreate } : {}),
    ...(fixtures.reviewCounts ? {
      homeDomainAction: async ({ actionId, input }: Parameters<NonNullable<ActionExecutorDeps['homeDomainAction']>>[0]) => {
        if (actionId !== 'review.get') throw new Error('Unexpected Home aggregate Action');
        const reviewId = String((input as { reviewId: string }).reviewId);
        const metadata = reviewRecords.readMetadata(reviewId);
        if (!metadata) throw new Error('Review not admitted');
        const counts = typeof fixtures.reviewCounts === 'function' ? fixtures.reviewCounts() : fixtures.reviewCounts!;
        aggregateReads.push(reviewId);
        return { review: { ...metadata, reviewId, createdAt: 1, updatedAt: 2, counts },
          human: { reviewId, roundOrdinal: metadata.currentRoundOrdinal, requests: fixtures.reviewRequests ?? [], verdicts: fixtures.reviewVerdicts ?? [],
            needsYou: projectReviewNeedsYouV1({ reviewId, roundOrdinal: metadata.currentRoundOrdinal,
              actorAccountId: 'account', canRead: true, canDecide: true,
              pendingDecisionCount: counts.needsDecision,
              // This transport fixture resolves the Account principal as the human service does.
              requests: (fixtures.reviewRequests ?? []).map(request => ({ roundOrdinal: request.roundOrdinal, required: request.required,
                eligibleAccountIds: request.principal.kind === 'account' ? [request.principal.accountId] : [] })),
              verdicts: fixtures.reviewVerdicts ?? [] }) } };
      },
    } : {}),
    ...(fixtures.discussionRead ? { discussionAction: fixtures.discussionRead } : {}),
    resolveSessionReference: async ({ sessionId }) => sessionId
      ? { kind: 'unique', address: { serverId: 'home', sessionId } } : { kind: 'none' },
    readActionsSettings: () => fixtures.actionsSettings ?? ActionsSettingsV1Schema.parse({ v: 1 }),
    executionRunCheckProtocolV2: fixtures.readExecutionProtocol ?? (async () => ({ ok: true })),
    executionRunStart: async (sessionId, request, options) => {
      if (request.intent === 'review' && fixtures.detachedReviewerStartFailure) {
        expect(sessionId).toBeNull();
        return fixtures.detachedReviewerStartFailure;
      }
      if (request.intent === 'review' && fixtures.reviewerStartRefusal) {
        return { ok: false, code: fixtures.reviewerStartRefusal,
          details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
      }
      if (request.intent === 'review' && fixtures.reviewLaunchFailureAgentId
        && areSameAgentRoutingIdentity(readBackendTargetRefV2(request.backendTarget).backendId, fixtures.reviewLaunchFailureAgentId)) {
        // The native start boundary returns a typed pre-creation refusal;
        // arbitrary thrown error codes are intentionally normalized upstream.
        return { ok: false, code: 'execution_run_target_unavailable',
          details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
      }
      const runId = `native-${launches.length}`;
      launches.push({ sessionId, request, ...(options ? { options } : {}) });
      await fixtures.observeNativeStart?.(sessionId, request, options, runId);
      let value: JsonValue = 'native result';
      const instructions = typeof request.instructions === 'string' ? request.instructions : '';
      if (request.intent === 'agent') {
        if (fixtures.agentResult !== undefined) {
          value = fixtures.agentResult;
        } else if (instructions.includes('Before this goal') || instructions.includes('Is this change ready')) {
          events.push('second-opinion');
          value = { verdict: fixtures.opinion ?? 'agree', confidence: 0.8, risks: [], missingEvidence: [], nextStep: 'review' };
        } else if (instructions.includes('Return a document explaining')) {
          events.push('synthesis'); value = { document: 'A plan', proposal: { invalid: true } };
        } else if (instructions.includes('Draft a read-only plan')) {
          value = 'native result';
        } else if (instructions.includes('Rule only on disputed')) {
          events.push('judge'); value = { verdicts: fixtures.judgeVerdicts ?? [] };
        } else {
          events.push('check'); value = fixtures.checks?.[checkIndex++] ?? { verdict: 'converged' };
        }
      } else events.push(String(request.intent));
      const decoded = fixtures.rawAgentOutput && request.intent === 'agent' ? AgentProfile.onBoundedComplete({
        start: { sessionId: null, runId, callId: `call-${runId}`, sidechainId: `sidechain-${runId}`,
          intent: 'agent', backendId: 'codex', backendTarget: { kind: 'builtInAgent', agentId: 'codex' },
          instructions, resultContract: ExecutionRunResultContractV1Schema.parse(request.resultContract),
          permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'long_lived',
          ioMode: 'request_response', startedAtMs: 1 },
        rawText: fixtures.rawAgentOutput(value), finishedAtMs: 2,
      }) : undefined;
      nativeRuns.set(runId, { localInputId: typeof request.localInputId === 'string' ? request.localInputId : '',
        value: decoded ? StrictJsonValueSchema.parse(decoded.toolResultOutput) : value,
        ...(decoded ? { failed: decoded.status === 'failed' } : {}),
        intent: typeof request.intent === 'string' ? request.intent : 'agent' });
      return { runId, callId: `call-${runId}`, sidechainId: `sidechain-${runId}` };
    },
    executionRunGet: async (_sessionId, input) => {
      const run = nativeRuns.get(input.runId);
      if (!run) throw new Error('Missing native run');
      return { run: { runId: input.runId, callId: `call-${input.runId}`, sidechainId: `sidechain-${input.runId}`,
        intent: 'agent', backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, permissionMode: 'workspace_write',
        retentionPolicy: 'resumable', runClass: 'long_lived', ioMode: 'request_response', status: 'running', startedAtMs: 1,
        inputTurns: { occurrenceId: `occurrence-${input.runId}`, last: {
          turnId: `turn-${run.localInputId}`, inputIds: [run.localInputId], state: run.failed ? 'failed' : 'completed',
          ...(!run.failed ? { result: { kind: typeof run.value === 'string' ? 'text' : 'json', value: run.value } } : {}),
        } } } };
    },
    reviewEnginesList: async request => {
      reviewInventoryReads.push(request);
      if (fixtures.reviewCatalogRefusal) throw createActionExecuteFailureError({ ok: false,
        errorCode: 'ACP_CATALOG_UNAVAILABLE', error: 'ACP_CATALOG_UNAVAILABLE',
        failureCause: { phase: 'acp_catalog.snapshot.source_stale', errorClass: 'Error', errorCode: 'ACP_CATALOG_UNAVAILABLE',
          nativeErrorReason: 'source-stale', httpStatus: null } });
      return { items: [engine, otherEngine].map((value) => ({ value, label: value })) };
    },
    agentsBackendsList: async () => ({ items: [engine, otherEngine].map((targetKey) => ({ targetKey, label: targetKey, enabled: true })) }),
    sessionStatusGet: async ({ sessionId }) => {
      return { session: { id: sessionId, title: 'Selected reviewer', createdAt: 1, updatedAt: 1,
        active: true, activeAt: 1, encryption: null, path: workspace.directory, machineId: workspace.machineId } };
    },
    reviewCommentAction: Object.assign(async ({ actionId, input, reviewCommentPrincipal }: Parameters<NonNullable<ActionExecutorDeps['reviewCommentAction']>>[0]) => {
      if (fixtures.requireReviewWorkflowReadProof && actionId === 'reviews.comments.list'
        && !reviewCommentPrincipal?.workflowScope) {
        return { ok: false, errorCode: 'review_comment_permission_denied', error: 'The shared host requires the exact Workflow invocation' };
      }
      if (actionId === 'reviews.comments.get') {
        const { commentId } = input as { commentId: string };
        commentReads.push({ actionId, commentId });
        const comment = fixtures.comments?.().find((entry) => entry.id === commentId);
        return comment ? { comment } : { ok: false, errorCode: 'review_comment_not_found', error: 'review_comment_not_found' };
      }
      if (actionId !== 'reviews.comments.list') {
        events.push(actionId);
        if (!fixtures.commentWrite) throw new Error('Unexpected canonical comment write');
        return fixtures.commentWrite(actionId, input);
      }
      const request = input as { limit?: number; cursor?: string; sessionId?: string };
      commentReads.push({ actionId });
      if (request.sessionId) reviewReads.push(request.sessionId);
      const comments = fixtures.comments?.() ?? [];
      const offset = request.cursor ? Number(request.cursor) : 0;
      const limit = request.limit ?? 50;
      const items = comments.slice(offset, offset + limit);
      events.push('comments'); return { items, cursor: offset + limit < comments.length ? String(offset + limit) : null };
    }, {
      // The native HTTP boundary publishes findings through the batch transport.
      createBatch: async (items: readonly Pick<Parameters<NonNullable<ActionExecutorDeps['reviewCommentAction']>>[0], 'input'>[]) =>
        Promise.all(items.map(async ({ input }) => {
          if (!fixtures.commentWrite) throw new Error('Unexpected canonical comment batch');
          const result = ReviewCommentActionOutputSchemasV1['reviews.comments.create'].parse(
            await fixtures.commentWrite('reviews.comments.create', input),
          );
          return { ok: true as const, comment: result.comment, replayed: false };
        })),
    }),
    notificationsNotifyMe: async (input) => { notifications.push(input); return { attemptedChannels: 1, deliveredChannels: 1 }; },
    sessionSendMessage: async ({ sessionId, message, context }) => {
      sentMessages.push({ sessionId, message });
      sentPermissions.push(context?.actionCaller?.kind === 'workflowRun' ? context.actionCaller.authorization.admittedPermissionCeiling : undefined);
      return fixtures.messageRefusal ? { status: 'rejected', code: fixtures.messageRefusal }
        : { status: 'accepted', localId: `fix-${sentMessages.length}` };
    },
    sessionGoalSet: async (input) => {
      goals.push({ sessionId: input.sessionId, status: input.status });
      if (fixtures.happierGoal) {
        expect(input.sessionId).toBe('origin');
        return await goalControl('set', SessionGoalSetRequestV1Schema.parse({
          objective: input.objective, status: input.status, tokenBudget: input.tokenBudget,
        }));
      }
      return { ok: true };
    },
    workflowAction: Object.assign(async (args: Parameters<NonNullable<ActionExecutorDeps['workflowAction']>>[0]): ReturnType<NonNullable<ActionExecutorDeps['workflowAction']>> => {
      if (args.actionId === 'workflow.run.start' || args.actionId === 'workflow.run.get' || args.actionId === 'workflow.run.invocations.get'
        || args.actionId === 'workflow.run.invocations.list') {
        return runOwner.execute(args);
      }
      if (fixtures.workflowAction) return fixtures.workflowAction(args);
      const { actionId, input } = args;
      if (actionId !== 'workflow.trigger.remove') throw new Error('Unexpected native Workflow Action');
      const removal = WorkflowTriggerRemoveRequestV1Schema.parse(input);
      if (fixtures.happierGoal) {
        expect(await goalControl('get')).toMatchObject({ nativeGoalOwner: false,
          workState: { items: [expect.objectContaining({ origin: 'happier', status: 'complete' })] } });
      }
      removedTriggers.push(removal); events.push('detach');
      return { set: { automationId: 'origin-automation', revision: 1, enabled: false, health: 'available', triggers: [] } };
    }, { prepareTriggerMutation: fixtures.workflowAction?.prepareTriggerMutation }),
    scmActionExecute: async ({ actionId, input }) => {
      if (actionId === 'scm.diffSummary.capture') {
        const capture = ScmComparisonCaptureInputSchema.parse(input);
        const source = capture.source ?? { kind: 'workingTree' as const };
        const id = capture.comparisonId ?? 'c'.repeat(64);
        return ScmComparisonCaptureOutputSchema.parse({ success: true, comparison: { id, source,
          repository: { rootPath: capture.cwd }, endpoints: {}, inventory: { state: 'complete', files: [], reasons: [] } },
          metadata: { source, sourceKey: id } });
      }
      if (actionId !== 'scm.pullRequest.openOrReuse') throw new Error(`Unexpected native SCM Action: ${actionId}`);
      scmRequests.push(input); events.push('open-pr'); return { success: true, nextAction: { kind: 'none' }, pullRequest: {
      number: 1, title: 'PR', url: 'https://example.test/pr/1', state: 'open', draft: false,
      provider: { id: 'fixture', kind: 'github', displayName: 'Fixture', baseUrl: 'https://example.test' },
      baseBranch: 'main', headBranch: 'feature',
    } }; },
  };
  // This intentionally partial native-transport fixture fails loudly if a
  // built-in reaches a boundary not included in its recipe.
  const executor = createActionExecutor(nativeDeps as ActionExecutorDeps);
  const context = (params: Parameters<typeof buildWorkflowActionContext>[0] & { originSessionId?: string; role?: unknown;
    inputRoles?: NonNullable<ActionExecutorContext['agentStartContext']>['roles'] }): ActionExecutorContext => {
    const role = ResolvedRoleV1Schema.safeParse(params.role);
    return {
    ...buildWorkflowActionContext(params),
    ...(fixtures.machineAdmission ? { machineAdmission: fixtures.machineAdmission, verifyMachineAdmissionCurrent: async () => true } : {}),
    surface: 'agent', serverId: fixtures.serverId ?? 'home', authority: 'account_automation', callerPermissionMode: params.authorization.admittedPermissionCeiling,
    ...(fixtures.actionsSettings ? { actionsSettings: fixtures.actionsSettings } : {}),
    defaultSessionId: params.originSessionId ?? null,
    sessionAgentSpawnPolicyV1: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
    agentStartContext: { caller: { kind: 'originless', runId: params.runId, runDepth: params.workDepth ?? 0,
      ...(params.originSessionId ? { runOriginSessionId: params.originSessionId } : {}) },
      baseline: { machineId: workspace.machineId, directory: workspace.directory }, ledSubtreeSessionIds: [],
      callerPermissionCeiling: params.authorization.admittedPermissionCeiling,
      roles: { ...params.inputRoles, ...(role.success ? { [role.data.roleId]: role.data } : {}) }, workDepthLimit: fixtures.workDepthLimit ?? 4 },
    executionRunTargetMachineId: workspace.machineId,
    externalActionTarget: { kind: 'machine', machineId: workspace.machineId, project: { machineId: workspace.machineId, directory: workspace.directory } },
  }; };
  const freshConversations = createProductionWorkflowConversationOwner({ machineId: workspace.machineId,
    createFreshConversation: async ({ selection, launch }) => {
      if (fixtures.onFreshSessionStart) fixtures.onFreshSessionStart(launch);
      else {
        expect(launch).toMatchObject({ agentTarget, permissionMode: 'read-only',
          configuration: { workspaceWrites: 'deny' }, executionTarget: { serverId: 'home', machineId: 'machine' } });
        expect(selection.permissionMode).toBe('read-only');
      }
      return { sessionId: fixtures.freshSessionId!, ...workspace };
    },
    resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
    resolveExistingSessionConversation: async () => { throw new Error('Unexpected existing model Session'); },
  });
  const usesFreshModelConversation = (params: Parameters<WorkflowStepExecutor>[0]) =>
    fixtures.freshSessionId !== undefined && params.participant?.kind === 'model';
  const session = createWorkflowSessionStepExecutor({ credentials,
    materializeReview: input => materializeWorkflowSessionReview({ ...input,
      context: context({ runId: input.params.runId, authorization: input.params.authorization }),
      comments: nativeDeps.reviewCommentAction!, workspace: { machineId: workspace.machineId, path: workspace.directory },
      agentId: 'session-agent', serverId: 'home',
    }),
    prepareConversation: async (params) => {
      sessionStep = params;
      if (usesFreshModelConversation(params)) return freshConversations.prepare(params);
      const sessionId = params.execution.conversation?.kind === 'existing_session' ? params.execution.conversation.sessionId : 'origin';
      sessionTargets.push(sessionId);
      sessionSteps.set(sessionId, params);
      return { kind: 'workflow_session_conversation', existing: { sessionId, ...workspace },
        ...(params.execution.conversation?.kind === 'origin_session' ? { inputPath: 'origin_session' as const } : {}) };
    },

    materializeConversation: async (prepared, params) => {
      const freshModel = usesFreshModelConversation(params);
      const sessionId = freshModel ? (await freshConversations.materialize(prepared, params)).sessionId : prepared.existing?.sessionId ?? 'origin';
      if (freshModel) { sessionTargets.push(sessionId); sessionSteps.set(sessionId, params); }
      return { sessionId, machineAdmissionTransport: async () => ({ status: 'accepted', localId: 'native-input' }) };
    },
    sessionInput: { enqueue: async (request) => {
      if (request.reviewVerification) pendingVerification.set(request.sessionId, request.reviewVerification);
      return { status: 'accepted', localId: `pending-${enqueueIndex++}` };
    },
      observe: async (request) => {
        const currentStep = sessionSteps.get(request.sessionId) ?? sessionStep;
        if (!currentStep) throw new Error('Missing native session input');
        await request.onInputMaterialized?.(1);
        const step = currentStep;
        sessionInputs.push({ sessionId: request.sessionId, stepId: step.step.id, text: step.input.text });
        events.push(step.step.id);
        const value = await fixtures.session?.(step.step.id, step.input) ?? 'session finished';
        const replyOutcome = fixtures.reply?.(request.sessionId, step.step.id);
        return { ok: true, sessionId: request.sessionId, localId: request.localId,
          ...(replyOutcome ? { replyOutcome } : {}),
          result: replyOutcome && replyOutcome.kind !== 'answer' ? { kind: 'fulfilled', outcome: replyOutcome }
            : { kind: 'final_text', text: typeof value === 'string' ? value : JSON.stringify(value) } };
      },
    },
  });
  const detachedRun = createWorkflowDetachedExecutionRunStepExecutor({ actionExecutor: executor, workDepth: 0,
    resolveSharedRunConversation: async () => null, resolveProducerConversation: async () => null,
    buildActionContext: context,
  });
  const readRunUsage = (runId: string) => {
    const usage = createWorkflowRunUsageAccumulatorV1();
    for (const row of store.list()) if (row.runId === runId) usage.add(row);
    return usage.read();
  };
  const coordinator = () => createWorkflowCoordinator({ store,
    executeStep: createWorkflowStepExecutorDispatcher({ session, detachedRun }),
    resolveWorkspace: createCoordinatorWorkspaceResolver({ store, projectWorkspace: workspace, scm: {
      inspectLocation: async () => ({ inspection: { rootPath: workspace.checkoutRootPath } }),
      verifyRecordedWorkspace: async (descriptor, creationIntent) => verifyWorkflowWorkspaceCurrentness(descriptor, {
        creationIntent, pathIsDirectory: async () => true,
        inspectLocation: async () => ({ inspection: { rootPath: workspace.checkoutRootPath } }),
      }),
    } }),
    sessionContext: {
      resolveSessionContext: async (recentTurns) => ({
        usage: { kind: 'unavailable' },
        turns: recentTurns > 0 && fixtures.recentSessionTurn
          ? [{ initiator: 'user', text: fixtures.recentSessionTurn }] : [],
        truncated: false,
      }),
      resolveSessionContextField: async (field) => {
        const value = field === 'usage.tokensUsed' ? fixtures.usage : fixtures.budget;
        if (value === undefined) throw new WorkflowInputResolutionError('missing_reference');
        return value;
      },
    }, action: { executor, buildContext: async (params) => context(params),
      // The remote daemon boundary consumes the exact snapshot admitted by the real Run owner.
      observeWorkflow: async target => {
        const snapshot = openRetainedSnapshot(target.runId);
        const run = await coordinator().run({ ...snapshot, runId: target.runId,
          ...(snapshot.origin?.kind === 'direct' && snapshot.origin.originSessionId
            ? { originSessionId: snapshot.origin.originSessionId } : {}) });
        terminalWorkflows.set(target.runId, run);
        const usageSummary = readRunUsage(target.runId);
        return { observation: 'terminal', matchedCondition: 'terminal', result: run.finalOutput,
          run: { ...runSummary(target.runId), state: run.state, ...(run.reason ? { errorCode: run.reason } : {}),
            ...(usageSummary ? { usageSummary } : {}) } };
      },
      observeRun: async (run) => nativeRuns.get(run.runId)?.intent === 'review'
        && (fixtures.reviewerProvisioningRefusal === 'retained'
          || (fixtures.reviewerProvisioningRefusal === 'first' && run.key === 'step-1-reviewer-1'))
        ? readActionCompletionRunObservationV1({ run: {
          status: 'failed', startedAtMs: 1, finishedAtMs: 2,
          error: { code: 'connected_service_run_materialization_blocked',
            ...(fixtures.reviewerProvisioningRefusal === 'first' ? { inputDispatch: 'not_attempted' as const } : {}) },
        } })
        : fixtures.reviewerFailureCode && nativeRuns.get(run.runId)?.intent === 'review'
        ? { kind: 'failed', code: fixtures.reviewerFailureCode }
        : { kind: 'completed', result: nativeRuns.get(run.runId)?.intent === 'plan' ? nativeRuns.get(run.runId)!.value : {}, commentIds: [...(fixtures.panelCommentIds ?? fixtures.comments?.().map((comment) => comment.id) ?? [])],
          reviewedFingerprint: 'panel-fingerprint', materialization: fixtures.reviewPartial
            ? { kind: 'partial', errorCode: 'review_materialization_partial' } : { kind: 'complete' },
          ...(fixtures.reviewerUsage ? { usage: fixtures.reviewerUsage } : {}) },
    },
  });
  let goalInitialized = false;
  return { get store() { return store; }, events, launches, notifications, goals, removedTriggers, scmRequests, reviewReads, commentReads, sessionTargets, sessionInputs, sentMessages, sentPermissions, aggregateReads, pendingVerification, reviewInventoryReads,
    readReviewMetadata: reviewRecords.readMetadata,
    readReview: (reviewId: string) => reviewRecords.read(reviewId),
    readRunUsage, executeAction: executor.execute.bind(executor), readGoal: () => goalControl('get'),
    admitReview: (reviewInput: ReviewStartInput) => reviewRecords.start({ reviewId: 'review', title: 'Review',
      subjectKind: 'repository', sourceKind: 'workflow', reviewerIds: reviewReviewerIdsForStartV1(reviewInput), startedAt: 1 })
      .then(({ reviewRound }) => reviewRound),
    runAccepted: async (snapshot: Awaited<ReturnType<typeof accepted>>, origin = true, runId = 'builtin-run') => {
      retainSnapshot(runId, snapshot);
      return coordinator().run({ ...openRetainedSnapshot(runId), runId, ...(origin ? { originSessionId: 'origin' } : {}) });
    },
    run: async (definition: WorkflowDefinitionV1, evidence: Record<string, WorkflowJsonValue> = {}, origin = true, runId = 'builtin-run') => {
      store = createInMemoryWorkflowCoordinatorStore();
      if (fixtures.happierGoal && !goalInitialized) {
        await goalControl('set', { objective: 'Finish the objective' });
        goalInitialized = true;
      }
      const snapshot = await accepted(definition, evidence, origin, fixtures.discussionRead !== undefined, fixtures.reviewSessionAccess
        ? { admission: { kind: 'user' }, observeSessionAccess: () => fixtures.reviewSessionAccess!(++sessionAccessObservations) }
        : undefined);
      retainSnapshot(runId, snapshot);
      const outcome = await coordinator().run({ ...snapshot, runId, ...(origin ? { originSessionId: 'origin' } : {}) });
      if (outcome.state === 'failed') throw new Error(JSON.stringify({ outcome,
        failures: store.list().filter((row) => row.lifecycle === 'failed').map((row) => ({ blockId: row.blockId, reason: row.reason,
          ...(row.validationIssues ? { validationIssues: row.validationIssues } : {}) })), events }));
      return outcome;
    },
  };
}

describe('built-ins through accepted materialization and native leaf adapters', () => {
  it('admits a Session-bound Review Workflow on its resolved workspace without starting a reviewer', async () => {
    const h = harness({ prepareWorkspace: input => prepareWorkflowAcceptedWorkspaceTarget({ ...input,
      // Substitute filesystem and SCM inspection only; retain workspace admission.
      pathIsDirectory: async () => true,
      inspectLocation: async () => ({ inspection: { rootPath: workspace.directory } }),
    }) });
    const result = await h.executeAction('review.start', {
      sessionId: 'origin', cwd: workspace.directory, scope: 'repository', instructions: 'Review this repository read-only.',
      reviewers: [{ kind: 'session', session: { serverId: 'home', sessionId: 'origin' } }],
    }, { surface: 'ui', serverId: 'home', authority: 'present_user', callerPermissionMode: 'read-only',
      defaultSessionId: 'origin', defaultSessionMachineId: workspace.machineId,
      externalActionTarget: { kind: 'session', sessionId: 'origin' },
    });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: {
      admission: 'created', run: { machineId: workspace.machineId, state: 'running' },
      reviewRound: { reviewId: expect.any(String), roundOrdinal: 1 },
    } });
    expect(h.launches).toEqual([]);
  });

  it('retains the declared Review storage failure without replaying an uncertain Hunt write', async () => {
    const failure: ActionExecuteFailure = { ok: false, errorCode: 'action_failed', error: 'action_failed',
      details: { reasonCode: 'review_record_write_unavailable' }, failureCause: {
        phase: 'artifact.create', errorClass: 'HttpStatusError', errorCode: 'database_unavailable', httpStatus: 503,
      } };
    const h = harness({ reviewCreateFailure: failure });
    const snapshot = await accepted(builtin('repository-review'), { cwd: '/repo', instructions: 'Find repository issues.',
      reviewers: [{ kind: 'engine', engineId: engine }],
    }, false);
    expect(await h.runAccepted(snapshot, false, 'uncertain-hunt')).toMatchObject({ state: 'outcome_uncertain' });
    const retained = h.store.list().find(row => row.blockId === 'review');
    expect(retained).toMatchObject({ lifecycle: 'outcome_uncertain', result: failure.details, failureCause: failure.failureCause });
    expect(h.launches).toEqual([]);
    expect(await h.runAccepted(snapshot, false, 'uncertain-hunt')).toMatchObject({ state: 'outcome_uncertain' });
    expect(h.store.list().find(row => row.blockId === 'review')).toEqual(retained);
  });
  it.each([false, true])('retains saved Hunt lineage through real Review execution (composed: %s)', async composed => {
    const reviewIds: string[] = [];
    for (const runId of ['hunt-first-attempt', 'hunt-retry']) {
      const h = harness({ reviewCounts: { total: 0, needsDecision: 0 },
        reviewerUsage: { inputTokens: 100, outputTokens: 20, costUsd: 0.5 } });
      const snapshot = await accepted(builtin('repository-review'), { cwd: '/repo', instructions: 'Find repository issues.',
        reviewers: [{ kind: 'engine', engineId: engine }, ...(composed ? [{ kind: 'engine', engineId: otherEngine }] : [])],
      }, false, false, { source: { kind: 'saved', definitionId: 'saved-hunt',
        revision: { headerVersion: 2, bodyVersion: 2 }, savedBy: null } });
      const outcome = await h.runAccepted(snapshot, false, runId);
      expect(outcome).toMatchObject({ state: 'succeeded' });
      const reviews = h.launches.filter(launch => launch.request.intent === 'review');
      expect(reviews).toHaveLength(composed ? 2 : 1);
      expect(h.readRunUsage(runId)).toEqual(composed ? { inputTokens: 200, outputTokens: 40, costUsd: 1 }
        : { inputTokens: 100, outputTokens: 20, costUsd: 0.5 });
      for (const launch of reviews) {
        const intentInput = launch.request.intentInput as Readonly<Record<string, unknown>>;
        const round = ReviewRoundBindingV1Schema.parse(intentInput.reviewRound);
        expect(h.readReviewMetadata(round.reviewId)).toMatchObject({ workflowId: 'saved-hunt', sourceKind: 'workflow' });
        if (!reviewIds.includes(round.reviewId)) reviewIds.push(round.reviewId);
      }
    }
    expect(reviewIds).toHaveLength(2);
  });
  it.each(['bug', 'question', 'request'] as const)('preserves the original issue in the %s response after classification', async kind => {
    const issue = 'Write exactly FIXED_224 to the scoped issue file; preserve this instruction verbatim.';
    const h = harness({ agentResult: { kind, summary: 'A deliberately lossy summary' } });
    const definition = getWorkflowStarterExamplesV1().find(example => example.key === 'triage-an-issue')!.definition;
    await h.run(definition, { issue }, false);
    const response = h.store.list().find(row => row.blockId === (kind === 'bug' ? 'fix' : 'reply'));
    expect(response?.input?.input).toContain(issue);
    expect(response?.input?.input).toContainEqual({ kind, summary: 'A deliberately lossy summary' });
  });
  const participants = ['one', 'two'].map(sessionId => ({ kind: 'session' as const, session: { serverId: 'home', sessionId } }));
  it('executes every captured role participant and preserves exact nested answer dependencies after a roster edit', async () => {
    const discussion = { serverId: 'home', discussionId: 'discussion' };
    const message = (id: string, seq: number, sessionId?: string, parent?: string) => DiscussionOpenedMessageV1Schema.parse({
      id, seq, discussionId: discussion.discussionId, localId: null, authorAccountId: null, accountActor: null,
      producerV1: sessionId ? { v: 1, kind: 'agent', sessionId } : null,
      content: { v: 1, parts: [{ t: 'text', text: 'Compare' }] }, mentionedAccountIds: [], createdAt: seq,
      messageRef: { kind: 'discussion', discussion, messageId: id },
      ...(parent ? { replyTarget: { kind: 'message', messageId: parent } } : {}),
    });
    const messages = [message('question', 1), message('one', 2, 'one', 'question'), message('two', 3, 'two', 'question'),
      message('three', 4, 'three', 'question'), message('four', 5, 'four', 'question'), message('review', 6, 'reviewer', 'one'),
      message('peer-review', 7, 'peer-reviewer', 'one'), message('contrast', 8, 'contraster', 'one')];
    const draft = captureWorkflowDiscussionV1({ discussion, messageIds: messages.map(message => message.id), choices: [
      { messageId: 'three', role: 'step', instruction: 'Consider the risks independently.' },
      { messageId: 'four', role: 'step', instruction: 'Consider the risks independently.' },
      { messageId: 'contrast', role: 'step', instruction: 'Compare the exact supplied answer with the question.' },
    ] }, messages);
    expect(draft.status).toBe('ready');
    if (!draft.definition) throw new Error('missing_capture_definition');
    const h = harness({ session: id => id === 'step_1' ? 'EXACT-ANSWER' : id === 'step_3' ? 'OTHER-ROLE-ANSWER' : 'REVIEW' });
    expect(await h.run(draft.definition, { ...draft.inputs, participants: [...participants,
      { kind: 'session', session: { serverId: 'home', sessionId: 'extra' } }] })).toMatchObject({ state: 'succeeded' });
    expect(h.sessionInputs.filter(input => input.stepId === 'step_1').map(input => input.sessionId).sort())
      .toEqual(['extra', 'one', 'two']);
    expect(h.sessionInputs.filter(input => input.stepId === 'step_3')).toHaveLength(2);
    const reviews = h.sessionInputs.filter(input => input.stepId === 'step_5');
    expect(reviews).toHaveLength(2);
    for (const reviewed of reviews) {
      expect(reviewed.text).toContain('EXACT-ANSWER');
      expect(reviewed.text).not.toContain('OTHER-ROLE-ANSWER');
    }
  });
  it.each(['Code', 'Fixed Claude'] as const)('starts %s with the resolved model and source', async presetName => {
    const { DEFAULT_SESSION_PRESET_ID, readBuiltInSessionPreset } = await import('@happier-dev/protocol/profiles/visibilityV1');
    const code = readBuiltInSessionPreset(DEFAULT_SESSION_PRESET_ID)!;
    const modelSelection = { v: 2 as const, updatedAt: 1,
      ref: { source: 'account_provider_connection' as const, agentTargetKey: otherEngine, providerConnectionId: 'private-zai', modelId: 'GLM-4.7' } };
    const fixedModel = { ...modelSelection, ref: { ...modelSelection.ref, providerConnectionId: 'fixed-source', modelId: 'fixed-model' } };
    const preset = presetName === 'Code' ? code : { ...code, id: 'fixed-claude', name: presetName, isBuiltIn: false,
      preferredAgentTargetKey: otherEngine, preferredModelSelection: fixedModel };
    const configuration = { mode: { value: 'plan', updatedAtMs: 1 }, options: { verbosity: { value: 'low', updatedAtMs: 1 } } };
    const participant = { kind: 'agent', choice: { kind: 'preset', presetId: preset.id, presetName },
      placement: { executionTarget: { serverId: 'home', machineId: workspace.machineId },
        directory: { kind: 'path', path: workspace.directory } },
      presetEngineFallback: { agentTargetKey: otherEngine, modelSelection, configuration } };
    const snapshot = await accepted(builtin('fresh-opinions'),
      { question: 'Compare', participants: [participant, participants[0]!], synthesis: false }, true, false,
      { effects: { readLaunchProfile: async id => id === preset.id ? preset : null } });
    const onFreshSessionStart = vi.fn();
    const h = harness({ freshSessionId: 'code-reviewer', onFreshSessionStart });
    const outcome = await h.runAccepted(snapshot);
    expect(onFreshSessionStart, JSON.stringify({ outcome, failures: h.store.list()
      .filter(row => row.lifecycle === 'failed').map(row => ({ blockId: row.blockId, reason: row.reason, message: row.reasonMessage })) }))
      .toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        agentTarget: otherAgentTarget, profileId: preset.id, modelSelection: presetName === 'Code' ? modelSelection : fixedModel,
        configuration: expect.objectContaining({ mode: configuration.mode, options: configuration.options }),
      }));
  });
  it('runs Fresh opinions independently and skips synthesis when every participant passes', async () => {
    const h = harness({ reply: () => ({ kind: 'pass' }) });
    expect(await h.run(builtin('fresh-opinions'), { question: 'Compare', participants, synthesis: true })).toMatchObject({ state: 'succeeded' });
    expect(h.sessionInputs.map(input => input.stepId)).toEqual(['answer', 'answer']);
    expect(h.sessionInputs.every(input => !input.text.includes('session finished'))).toBe(true);
  });
  it.each([2, 23])('executes exactly the selected %s Fresh-opinion reviewers without a cutoff or hidden participant effects', async count => {
    const selected = Array.from({ length: count }, (_, index) => ({ kind: 'session' as const,
      session: { serverId: 'home', sessionId: `selected-reviewer-${index}` } }));
    const question = `Review the source at /work/${'nested-review-source/'.repeat(96)}answer.ts`;
    const h = harness({ session: () => 'Independent selected answer',
      reply: sessionId => ({ kind: 'answer', result: { sessionId, messageId: 'selected-answer' } }) });
    expect(await h.run(builtin('fresh-opinions'), { question, participants: selected, synthesis: false }))
      .toMatchObject({ state: 'succeeded' });
    expect(h.sessionInputs).toHaveLength(count);
    expect(h.sessionInputs.map(input => input.sessionId).sort()).toEqual(selected.map(row => row.session.sessionId).sort());
    expect(h.sessionInputs.every(input => input.stepId === 'answer' && input.text.includes(question))).toBe(true);
    expect(h.launches).toHaveLength(0);
  });
  it('synthesizes successful and failed Fresh opinions without retrying the failed participant', async () => {
    const h = harness({ session: id => id === 'answer' ? 'FAST-ANSWER' : 'SYNTHESIS',
      reply: (sessionId, stepId) => sessionId === 'two' && stepId === 'answer' ? { kind: 'failed' }
        : { kind: 'answer', result: { sessionId, messageId: 'answer' } } });
    expect(await h.run(builtin('fresh-opinions'), { question: 'Compare', participants, synthesis: true }))
      .toMatchObject({ state: 'succeeded', completedWithFailures: true, finalOutput: { allPassed: false,
        outcomeReferences: expect.arrayContaining([expect.objectContaining({ kind: 'failed' }), expect.objectContaining({ kind: 'answer', result: 'FAST-ANSWER' })]) } });
    expect(h.sessionInputs.filter(input => input.stepId === 'answer')).toHaveLength(2);
    expect(h.sessionInputs.filter(input => input.stepId === 'answer').every(input => !input.text.includes('FAST-ANSWER'))).toBe(true);
    expect(h.sessionInputs.find(input => input.stepId === 'synthesis')?.text).toContain('FAST-ANSWER');
    expect(h.sessionInputs.find(input => input.stepId === 'synthesis')?.text).toContain('failed');
  });
  it('reviews the exact first answer through a typed reviewer and does not review a pass', async () => {
    const h = harness({ session: id => id === 'answer' ? 'EXACT-FIRST-ANSWER' : 'reviewed' });
    expect(await h.run(builtin('answer-and-review'), { question: 'Compare', answerer: participants[0]!, reviewer: participants[1]! }))
      .toMatchObject({ state: 'succeeded' });
    expect(h.sessionInputs.find(input => input.stepId === 'review')?.text).toContain('EXACT-FIRST-ANSWER');
    expect(h.sessionInputs.find(input => input.stepId === 'review')?.text).toContain('<happier_discussion_context>');
    const pass = harness({ reply: () => ({ kind: 'pass' }) });
    await pass.run(builtin('answer-and-review'), { question: 'Compare', answerer: participants[0]!, reviewer: participants[1]! });
    expect(pass.sessionInputs.map(input => input.stepId)).toEqual(['answer']);
  });
  it('ends Debate on typed all-pass before another round or digest call', async () => {
    const h = harness({ reply: () => ({ kind: 'pass' }) });
    expect(await h.run(builtin('debate'), { question: 'Compare', participants, rounds: 4 })).toMatchObject({ state: 'succeeded' });
    expect(h.sessionInputs).toHaveLength(2);
    expect(h.sessionInputs.every(input => input.stepId === 'reply')).toBe(true);
  });
  it('ends a Debate with no eligible speakers without treating a failure as pass or retrying it', async () => {
    const h = harness({ reply: sessionId => sessionId === 'two' ? { kind: 'failed' } : { kind: 'pass' } });
    expect(await h.run(builtin('debate'), { question: 'Compare', participants, rounds: 3 }))
      .toMatchObject({ state: 'succeeded', completedWithFailures: true });
    expect(h.sessionInputs).toHaveLength(2);
    expect(h.store.list().find(row => row.blockId === 'outcomes')?.result).toMatchObject({ allPassed: false, hasNext: false });
  });
  it('uses the explicitly selected Debate digest author through the ordinary participant owner', async () => {
    const h = harness({ reply: sessionId => ({ kind: 'answer', result: { sessionId, messageId: 'answer' } }) });
    const digestAuthor = { kind: 'session', session: { serverId: 'home', sessionId: 'scribe' } };
    expect(await h.run(builtin('debate'), { question: 'Compare', participants, rounds: 1, digestAuthor })).toMatchObject({ state: 'succeeded' });
    expect(h.sessionInputs.find(input => input.stepId.includes('digest'))?.sessionId).toBe('scribe');
  });
  it('gives Debate round two the previous digest and removes an unaddressed passer', async () => {
    const h = harness({ reply: sessionId => sessionId === 'two' ? { kind: 'pass' }
      : { kind: 'answer', result: { sessionId, messageId: 'answer' } },
      session: id => id.endsWith('digest') ? 'PREVIOUS-ROUND-DIGEST' : 'answer' });
    expect(await h.run(builtin('debate'), { question: 'Compare', participants, rounds: 2 })).toMatchObject({ state: 'succeeded' });
    const later = h.sessionInputs.filter(input => input.stepId === 'reply').slice(2);
    expect(later).toHaveLength(1);
    expect(later[0]).toMatchObject({ sessionId: 'one' });
    expect(later[0]?.text).toContain('PREVIOUS-ROUND-DIGEST');
  });
  it('runs Panel planners as typed participants and refuses contradictory engine choices', async () => {
    const h = harness();
    expect(await h.run(builtin('plan-with-a-panel'), { request: 'Plan it', participants })).toMatchObject({ state: 'waiting_for_review' });
    expect(h.sessionInputs.filter(input => input.stepId === 'participant-plan')).toHaveLength(2);
    expect(h.launches.find(launch => String(launch.request.instructions).includes('Produce the requested plan'))?.request.instructions)
      .toContain('"sessionId":"one"');
    expect(h.events).not.toContain('plan');
    await expect(h.run(builtin('plan-with-a-panel'), { request: 'Plan it', participants, engines: [otherEngine] })).rejects.toThrow('invalid_input');
  });
  it.each([false, true])('captures human context once per Debate round; only explicit addressing restores a passer (watcher: %s)', async watcher => {
    let reads = 0;
    const h = harness({ reply: sessionId => sessionId === 'two' ? { kind: 'pass' }
      : { kind: 'answer', result: { sessionId, messageId: 'answer' } }, session: id => id.endsWith('digest') ? 'DIGEST' : 'PEER-ANSWER',
      discussionRead: async args => {
        if (args.actionId !== 'discussion.read') throw new Error('unexpected_discussion_action');
        const { discussionId: _discussionId, ...query } = args.input;
        const selection = DiscussionMessagesQueryV1Schema.safeParse(query);
        if (!selection.success) return { ok: false, errorCode: 'discussion_invalid_content', error: 'discussion_invalid_content' };
        const initial = reads++ === 0;
        const seq = (selection.data.afterSeq ?? 2) + 1;
        return DiscussionReadResultV1Schema.parse({ v: 1, serverId: 'home', discussionId: 'discussion', messageSeq: initial ? 2 : 4,
          hasMoreOlder: !initial, incomplete: false, messages: initial ? [] : [{
            id: `human-${seq}`, discussionId: 'discussion', localId: null, seq, authorAccountId: null, accountActor: null, producerV1: null,
            createdAt: seq, mentionedAccountIds: [], content: { v: 1, parts: [{ t: 'text', text: seq === 4 ? 'NEW-HUMAN-CONTEXT' : 'READDRESS-TWO' }] },
            addressingV1: { throughSeq: seq, participantSessionIds: seq === 3 ? ['two'] : [], ...(watcher && seq === 3 ? { watcherSessionIds: ['two'] } : {}) },
            messageRef: { kind: 'discussion', discussion: { serverId: 'home', discussionId: 'discussion' }, messageId: `human-${seq}` },
          }] });
      } });
    expect(await h.run(builtin('debate'), { question: 'Compare', participants, rounds: 2 })).toMatchObject({ state: 'succeeded' });
    const turns = h.sessionInputs.filter(input => input.stepId === 'reply');
    expect(turns).toHaveLength(watcher ? 3 : 4);
    expect(turns.slice(0, 2).every(input => !input.text.includes('NEW-HUMAN-CONTEXT') && !input.text.includes('PEER-ANSWER'))).toBe(true);
    expect(turns.slice(2).every(input => input.text.includes('NEW-HUMAN-CONTEXT') && input.text.includes('READDRESS-TWO'))).toBe(true);
    expect(reads).toBe(3);
  });
  it('retains a Discussion scope refusal in the failed Debate round row', async () => {
    const h = harness({ serverId: 'foreign-home', discussionRead: async () => { throw new Error('unexpected_discussion_read'); } });
    const snapshot = await accepted(builtin('debate'), { question: 'Compare', participants, rounds: 2 }, false, true);
    expect(await h.runAccepted(snapshot, false)).toMatchObject({ state: 'failed' });
    expect(h.store.list().find(row => row.blockId === 'context')).toMatchObject({ lifecycle: 'failed',
      reason: 'invalid_reference_scope', reasonMessage: 'invalid_reference_scope' });
    expect(h.sessionInputs).toHaveLength(0);
  });
  it('retains the typed refusal for a foreign-Home Debate context page before any participant turn', async () => {
    const h = harness({ discussionRead: async () => DiscussionReadResultV1Schema.parse({
      v: 1, serverId: 'foreign-home', discussionId: 'discussion', messageSeq: 2, hasMoreOlder: false, incomplete: false, messages: [],
    }) });
    await expect(h.run(builtin('debate'), { question: 'Compare', participants, rounds: 2 }))
      .resolves.toEqual({ state: 'interrupted', reason: 'workflow_discussion_context_unavailable' });
    expect(h.store.list().find(row => row.blockId === 'context')).toMatchObject({ lifecycle: 'failed',
      reason: 'workflow_discussion_context_unavailable' });
    expect(h.sessionInputs).toHaveLength(0);
  });
  it('dispatches input-bound scalar engines and replays the accepted selections after authored defaults change', async () => {
    const alternateTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const choices = {
      answerer: { agentTarget, modelSelection: { v: 1 as const, updatedAt: 0,
        ref: { agentTargetKey: engine, providerConnectionId: null, modelId: 'answer-model' } } },
      reviewer: { agentTarget: alternateTarget, modelSelection: { v: 1 as const, updatedAt: 0,
        ref: { agentTargetKey: otherEngine, providerConnectionId: null, modelId: 'review-model' } } },
    };
    const definition: WorkflowDefinitionV1 = { version: 1,
      inputs: [{ name: 'choices', valueType: 'json', required: true }],
      defaults: { agentTarget: alternateTarget }, blocks: ['answerer', 'reviewer'].map((name): WorkflowStep => ({
        kind: 'step', id: name, document: { text: `Ask ${name}`, references: [], attachments: [] }, input: [], result: { kind: 'text' },
        execution: { engine: { kind: 'input', name: 'choices', path: [name] }, executionTarget: { kind: 'detached_run' },
          conversation: { kind: 'fresh' }, permissionMode: 'read-only' },
      })) };
    const snapshot = await accepted(definition, { choices });
    // Mutable authoring data is not restart authority. Each coordinator instance
    // consumes the admitted snapshot while the native transport keeps its runs.
    choices.answerer.modelSelection.ref.modelId = 'changed-after-admission';
    definition.defaults.agentTarget = agentTarget;
    const h = harness({ agentResult: 'An independent answer' });
    expect(await h.runAccepted(snapshot)).toMatchObject({ state: 'succeeded' });
    expect(h.launches.map(({ request, sessionId }) => ({ sessionId, target: request.backendTarget,
      model: request.modelId }))).toEqual([
      { sessionId: null, target: agentTarget, model: 'answer-model' },
      { sessionId: null, target: alternateTarget, model: 'review-model' },
    ]);
    const executionIds = h.store.list().filter(row => row.execution).map(row => row.recordId);
    expect(await h.runAccepted(snapshot)).toMatchObject({ state: 'succeeded' });
    expect(h.store.list().filter(row => row.execution).map(row => row.recordId)).toEqual(executionIds);
    expect(h.launches).toHaveLength(2);
  });
  it('dispatches every item-bound engine to its own native target through the accepted loop binding', async () => {
    const alternateTarget = { kind: 'agent' as const, identity: { pluginId: 'happier.agent.claude', localId: 'claude' } };
    const definition: WorkflowDefinitionV1 = { version: 1,
      inputs: [{ name: 'engines', valueType: 'json', required: true }], defaults: { agentTarget },
      blocks: [{ kind: 'loop', id: 'opinions', repetition: { kind: 'items', items: { kind: 'input', name: 'engines' },
        execution: 'parallel', failurePolicy: 'collect_outcomes' }, body: [{
        kind: 'step', id: 'opinion', document: { text: 'Give an independent opinion', references: [], attachments: [] },
        input: [], result: { kind: 'text' }, execution: { engine: { kind: 'item', field: 'value' },
          executionTarget: { kind: 'detached_run' }, conversation: { kind: 'fresh' }, permissionMode: 'read-only' },
      }] }] };
    const h = harness({ agentResult: 'An independent opinion' });
    expect(await h.run(definition, { engines: [{ agentTarget }, { agentTarget: alternateTarget }] }))
      .toMatchObject({ state: 'succeeded' });
    expect(h.launches.map(({ request, sessionId }) => ({ sessionId, target: request.backendTarget })))
      .toEqual(expect.arrayContaining([{ sessionId: null, target: agentTarget }, { sessionId: null, target: alternateTarget }]));
    expect(h.launches).toHaveLength(2);
    expect(h.store.list().filter(row => row.blockId === 'opinion').map(row => row.lifecycle)).toEqual(['completed', 'completed']);
  });
  async function firingGoalFixture(beforeRemove?: () => Promise<void>) {
    const rows = new Map<string, AutomationDefinitionDetail>();
    const removals: string[] = [];
    const claims = new Map<string, { sessionId: string; triggerId: string; automationId: string }>();
    const unexpected = async (): Promise<never> => { throw new Error('Unexpected persistence operation'); };
    const deps: WorkflowTriggerActionsDependencies = {
      newId: (kind) => kind === 'automation' ? 'firing-automation' : 'firing-trigger',
      resolveWorkflow: async () => ({ definition: builtin('keep-going') }),
      resolveSession: async () => ({ project: { machineId: workspace.machineId, directory: workspace.directory }, nativeGoalOwner: false }),
      resolveRunTrigger: async (runId) => claims.get(runId) ?? null,
      openContext: async (row) => row.executionRecipe?.v === 2 && row.executionRecipe.workflow.t === 'plain'
        ? row.executionRecipe.workflow.v : null,
      sealContext: async ({ templateVersion, context }) => ({ v: 2, templateVersion,
        workflow: { t: 'plain', v: context }, triggerEvidence: null }),
      openSessionLifecycleTrigger: async (row, item) => {
        const opened = openAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain',
          binding: { v: 1, automationId: row.id, triggerId: item.id, triggerRevision: item.revision, triggerKind: item.kind },
          envelope: JSON.parse(item.triggerDefinitionEnvelope) });
        if (opened.kind !== 'available') throw new Error(opened.kind);
        return AutomationSessionLifecycleTriggerSchema.parse(opened.definition);
      },
      automations: {
        list: async () => ({ automations: [...rows.values()], nextCursor: null }),
        listDetails: async () => ({ automations: [...rows.values()], nextCursor: null }),
        get: async (id) => rows.get(id) ?? null,
        create: async (input) => {
          const row: AutomationDefinitionDetail = { id: input.automationId, name: input.name, description: null,
            enabled: input.enabled, targetType: null, existingSessionId: null, templateVersion: 1,
            lastRunAt: null, createdAt: 1, updatedAt: 1, workflowDefinitionId: input.workflowDefinitionId,
            scopeSessionId: input.scopeSessionId, executionRecipe: input.executionRecipe,
            assignments: [{ machineId: workspace.machineId, enabled: true, priority: 0, updatedAt: 1 }],
            triggers: input.triggers.map(({ triggerId, trigger }) => {
              const { enabled, ...definition } = trigger;
              const lifecycle = AutomationSessionLifecycleTriggerSchema.parse(definition);
              return AutomationTriggerDetailSchema.parse({ ...projectAutomationSessionLifecycleStructuralTrigger(lifecycle),
                enabled, id: triggerId, revision: 0, createdAt: 1, updatedAt: 1, remainingOccurrences: 1,
                status: { state: 'waiting', runId: null }, triggerDefinitionEnvelope: JSON.stringify(
                  sealAutomationTriggerDefinitionStoredEnvelopeV1({ mode: 'plain', binding: { v: 1,
                    automationId: input.automationId, triggerId: AutomationTriggerIdSchema.parse(triggerId),
                    triggerRevision: 0, triggerKind: 'sessionLifecycle' }, definition: lifecycle })) });
            }),
          };
          rows.set(row.id, row); return row;
        },
        reconcile: async (id, input, _current, beforeWrite) => {
          await beforeWrite?.();
          await beforeRemove?.();
          const row = rows.get(id);
          if (!row) throw new Error('Missing Automation');
          removals.push(...input.removedTriggers.map((item) => item.triggerId));
          const next = { ...row, triggers: row.triggers.filter((trigger) =>
            !input.removedTriggers.some((item) => item.triggerId === trigger.id)) };
          rows.set(id, next); return next;
        },
        delete: unexpected,
      },
    };
    const triggers = createWorkflowTriggerActions(deps);
    const added = await triggers.sessionAdd({ sessionId: 'origin', target: { kind: 'workflow', ref: 'builtin:keep-going' },
      trigger: { kind: 'sessionLifecycle', enabled: true, subject: { kind: 'session', serverId: 'home', sessionId: 'origin' }, events: ['parentTurnCompleted'],
        policy: { kind: 'everyMatch' } } });
    if (!added.triggerId) throw new Error('Missing firing trigger');
    const firing = { sessionId: 'origin', triggerId: added.triggerId, automationId: added.set.automationId };
    claims.set('first-occurrence', firing);
    claims.set('coalesced-occurrence', firing);
    const definitions = createWorkflowDefinitionActions({ artifactStore: { list: async () => ({ items: [] }), read: async () => null,
      create: unexpected, update: unexpected, delete: unexpected }, encodeListCursor: (row) => row.artifactId,
      assertDefinitionWriteAllowed: async () => undefined });
    const workflowAction = createWorkflowActionExecutor({ isWorkflowFeatureEnabled: () => true, definitions, triggers,
      runs: { execute: unexpected } });
    return { rows, removals, firing, workflowAction };
  }
  it('FIX80 settles both done occurrences while removing only their claim-bound firing trigger once', async () => {
    // Only Home persistence/authorized Run reads are substituted. The trigger
    // owner, family registration, executor, Goal router and coordinator are real.
    const { rows, removals, firing, workflowAction } = await firingGoalFixture();
    const h = harness({ happierGoal: true, checks: [{ verdict: 'done' }, { verdict: 'done' }, { verdict: 'done' }], workflowAction });
    const evidence = { automationId: firing.automationId, triggerId: firing.triggerId };
    expect(await h.run(builtin('keep-going'), evidence, true, 'first-occurrence')).toMatchObject({ state: 'succeeded' });
    const completedGoal = { nativeGoalOwner: false, workState: { primaryItemId: 'goal:derived:happier:session-goal',
      items: [{ id: 'goal:derived:happier:session-goal', origin: 'happier', title: 'Finish the objective', status: 'complete' }] } };
    expect(await h.readGoal()).toMatchObject(completedGoal);
    expect(await h.run(builtin('keep-going'), evidence, true, 'coalesced-occurrence')).toMatchObject({ state: 'succeeded' });
    // Goal writes may refresh updatedAt; completion succeeds on the same Goal
    // without reopening it or replacing its objective.
    expect(await h.readGoal()).toMatchObject(completedGoal);
    expect(h.goals).toEqual([{ sessionId: 'origin', status: 'complete' }, { sessionId: 'origin', status: 'complete' }]);
    expect(removals).toEqual([firing.triggerId]);
    expect(rows.get(firing.automationId)?.triggers).toEqual([]);
    // A caller-supplied id without the corresponding claim must still fail,
    // even after the legitimate trigger has gone.
    await expect(h.run(builtin('keep-going'), { automationId: firing.automationId, triggerId: 'unrelated-trigger' }, true, 'coalesced-occurrence'))
      .rejects.toThrow();
    expect(h.store.list().find(row => row.blockId === 'detach'))
      .toMatchObject({ lifecycle: 'failed', reason: 'approvals_not_supported' });
    expect(removals).toEqual([firing.triggerId]);
  });
  it('FIX75 completes the Happier-owned configured-Agent Goal before detaching its firing trigger', async () => {
    const { removals, firing, workflowAction } = await firingGoalFixture(async () => {
      expect(await h.readGoal()).toMatchObject({ nativeGoalOwner: false,
        workState: { items: [expect.objectContaining({ origin: 'happier', status: 'complete' })] } });
    });
    const h = harness({ happierGoal: true, checks: [{ verdict: 'progress' }, { verdict: 'done' }], workflowAction });
    expect(await h.run(builtin('keep-going'), { automationId: firing.automationId, triggerId: firing.triggerId }, true, 'first-occurrence'))
      .toMatchObject({ state: 'succeeded' });
    await expect(h.readGoal()).resolves.toMatchObject({ nativeGoalOwner: false,
      workState: { items: [expect.objectContaining({ origin: 'happier', title: 'Finish the objective', status: 'complete' })] } });
    expect(removals).toEqual([firing.triggerId]);
    expect(h.events).toEqual(['check', 'continue', 'check']);
    expect(h.goals).toEqual([{ sessionId: 'origin', status: 'complete' }]);
  });
  it.each(['keep-going', 'review-and-converge'])('refuses %s without an origin before native effects', async (id) => {
    const h = harness();
    await expect(h.run(builtin(id), { reviewers: [{ kind: 'engine', engineId: engine }] }, false)).rejects.toThrow('invalid_input');
    expect(h.launches).toEqual([]); expect(h.goals).toEqual([]);
  });
  // REVIEWS-1117 plan 03 U2: new authored starts are one pass. Accepted
  // historical definitions retain their original loop, rather than supplying
  // that loop as the current starter's execution policy.
  it('admits each intentional Review engine once and dispatches its frozen Role after the catalog changes', async () => {
    const h = harness({ workDepthLimit: 1, reviewCounts: { total: 0, needsDecision: 0 } });
    const reviewInput = ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Review once.', reviewers: [
      { kind: 'engine', engineId: engine, roleId: 'custom-reviewer', connectedServices: null },
      { kind: 'engine', engineId: engine, roleId: 'custom-reviewer', connectedServices: null },
    ] });
    let source = RoleArtifactV1Schema.parse({ name: 'Reviewer', instructions: roleInstructionsFromTextV1('Review as selected.'), enabled: true,
      workspaceWrites: 'allow', secondOpinion: 'off',
      engine: { agentTargetKey: otherEngine, modelId: 'admitted-model' }, runsAs: { kind: 'background_run', intent: 'task' } });
    const roleReads: string[] = [];
    const admitted: string[] = [];
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const snapshot = await accepted(composed.definition, composed.inputs, true, false, {
      admission: { kind: 'agent', admitLeaf: async (leaf, facts) => {
        admitted.push(leaf.blockId);
        return admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, readWorkflowRunLeafStartRequestV1(leaf), {
          caller: { kind: 'originless', runId: 'author', runDepth: 0 }, baseline: { machineId: workspace.machineId, directory: workspace.directory },
          ledSubtreeSessionIds: [], roles: facts.role ? { [facts.role.roleId]: facts.role } : {},
          callerPermissionCeiling: 'read-only', workDepthLimit: 1,
        });
      } },
      effects: { readRoleSelection: async roleId => {
        if (roleId === undefined) return {};
        roleReads.push(roleId);
        return { settingsRoles: { [roleId]: source } };
      } },
    });
    expect(admitted).toEqual(['step-1-reviewer-1', 'step-1-reviewer-2']);
    expect(roleReads).toEqual(['custom-reviewer']);
    expect(snapshot.materializedLeaves.filter(leaf => leaf.role).map(leaf => ({
      roleId: leaf.role?.roleId, target: leaf.selection.agentTarget, model: leaf.selection.modelSelection?.ref.modelId,
    }))).toEqual(Array.from({ length: 2 }, () => ({ roleId: 'custom-reviewer',
      target: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, model: 'admitted-model' })));
    source = RoleArtifactV1Schema.parse({ ...source, enabled: false,
      engine: { agentTargetKey: engine, modelId: 'changed-model' } });
    expect(await h.runAccepted(snapshot)).toMatchObject({ state: 'succeeded' });
    expect(roleReads).toEqual(['custom-reviewer']);
    expect(h.store.list().filter(row => row.lifecycle === 'failed').map(row => ({ blockId: row.blockId, reason: row.reason }))).toEqual([]);
    expect(h.launches.map(({ request }) => ({ intent: request.intent, modelId: request.modelId,
      backendTarget: request.backendTarget, connectedServices: request.connectedServices }))).toEqual([
      { intent: 'task', modelId: 'admitted-model', backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: null },
      { intent: 'task', modelId: 'admitted-model', backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } }, connectedServices: null },
    ]);
    expect(admitted).toHaveLength(2);
  });

  // An Action can name its Role inside its own input rather than on the step. Admission freezes that
  // definition too, so the start carries what the person accepted after the catalog changes.
  it.each([
    { startedBy: 'user', actionId: 'review.start' },
    { startedBy: 'agent', actionId: 'review.start' },
    { startedBy: 'trigger', actionId: 'review.start' },
    { startedBy: 'user', actionId: 'execution.run.start' },
    { startedBy: 'user', actionId: 'subagents.delegate.start' },
  ] as const)('dispatches the frozen Role an Action names in its input ($actionId, started by $startedBy)', async ({ startedBy, actionId }) => {
    const h = harness({ workDepthLimit: 1, reviewCounts: { total: 0, needsDecision: 0 } });
    let source = RoleArtifactV1Schema.parse({ name: 'Reviewer', instructions: roleInstructionsFromTextV1('Review as selected.'), enabled: true,
      workspaceWrites: 'deny', secondOpinion: 'off', engine: { agentTargetKey: otherEngine, modelId: 'role-model' },
      runsAs: { kind: 'background_run', intent: actionId === 'review.start' ? 'review' : 'delegate' } });
    const literal = (value: WorkflowJsonValue) => ({ kind: 'literal' as const, value });
    const target = { kind: 'detached' };
    const definition: WorkflowDefinitionV1 = { version: 1, defaults: {},
      inputs: actionId === 'review.start' ? [{ name: 'reviewers', valueType: 'json', required: true }] : [],
      blocks: [{ kind: 'action', id: 'named-role', actionId, input: actionId === 'review.start'
        ? { target: literal(target), scope: literal('repository'), instructions: literal('Review once.'), reviewers: { kind: 'input', name: 'reviewers' } }
        : actionId === 'execution.run.start'
          ? { sessionId: literal(null), intent: literal('delegate'), instructions: literal('Work.'), roleId: literal('custom-reviewer'),
            backendTarget: literal({ kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } }),
            permissionMode: literal('read_only'), retentionPolicy: literal('resumable'), runClass: literal('bounded'), ioMode: literal('request_response') }
          : { target: literal(target), instructions: literal('Work.'), backendTargetKeys: literal([engine]), roleId: literal('custom-reviewer') } }] };
    const roleReads: string[] = [];
    const acceptance = accepted(definition, actionId === 'review.start'
      ? { reviewers: [{ kind: 'engine', engineId: engine, roleId: 'custom-reviewer', connectedServices: null }] } : {}, true, false, {
      ...(startedBy !== 'user' ? { admission: { ...(startedBy === 'trigger' ? { kind: 'trigger' as const, workDepth: 1 } : { kind: 'agent' as const }),
        admitLeaf: async (leaf, facts) =>
        admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, readWorkflowRunLeafStartRequestV1(leaf), {
          caller: { kind: 'originless', runId: 'author', runDepth: 0 }, baseline: { machineId: workspace.machineId, directory: workspace.directory },
          ledSubtreeSessionIds: [], roles: facts.role ? { [facts.role.roleId]: facts.role } : {},
          callerPermissionCeiling: 'default', workDepthLimit: 1,
        }) } } : {}),
      effects: { readRoleSelection: async roleId => {
        if (roleId === undefined) return {};
        roleReads.push(roleId);
        return { settingsRoles: { [roleId]: source } };
      } },
    });
    await expect(acceptance).resolves.toBeDefined();
    const snapshot = await acceptance;
    source = RoleArtifactV1Schema.parse({ ...source, enabled: false });
    const outcome = await h.runAccepted(snapshot);
    const evidence = JSON.stringify({ outcome, failed: h.store.list().filter(row => row.lifecycle === 'failed').map(row => row.reason) });
    expect(h.launches, evidence).toHaveLength(1);
    expect(h.launches[0]?.options?.agentStartContext?.roles['custom-reviewer'], evidence).toMatchObject({
      roleId: 'custom-reviewer', enabled: true, instructions: roleInstructionsFromTextV1('Review as selected.'), workspaceWrites: 'deny' });
    // The Role's own engine never replaces the one the Action names.
    expect(h.launches[0]?.request, evidence).toMatchObject({ roleId: 'custom-reviewer' });
    expect(JSON.stringify(h.launches[0]?.request.backendTarget), evidence).toContain('codex');
    expect(roleReads).toEqual(['custom-reviewer']);
  });

  it.each([
    // A Role the requester cannot see is absent from a complete listing, exactly like a deleted one.
    { listing: 'ready', code: 'role_target_unavailable' },
    { listing: 'partial', code: 'role_source_incomplete' },
  ] as const)('refuses a reviewer Role missing from a $listing listing at acceptance and names it', async ({ listing, code }) => {
    await expect(accepted({ version: 1, defaults: {}, inputs: [], blocks: [{ kind: 'action', id: 'named-role', actionId: 'review.start', input: {
      target: { kind: 'literal', value: { kind: 'detached' } }, scope: { kind: 'literal', value: 'repository' },
      instructions: { kind: 'literal', value: 'Review once.' },
      reviewers: { kind: 'literal', value: [{ kind: 'engine', engineId: engine, roleId: 'hidden-reviewer', connectedServices: null }] } } }] }, {}, true, false, {
      effects: { readRoleSelection: async () => ({ roleSourceInventory: { status: listing, entries: [] } }) },
    })).rejects.toThrow(JSON.stringify({ code, roleId: 'hidden-reviewer', blockId: 'named-role' }));
  });

  it('refuses a forbidden Review engine at acceptance before native effects', async () => {
    const h = harness();
    const reviewInput = ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Review once.',
      reviewers: [{ kind: 'engine', engineId: engine }] });
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, await h.admitReview(reviewInput));
    await expect(accepted(composed.definition, composed.inputs, true, false, {
      admission: { kind: 'agent', admitLeaf: async leaf => admitAgentStartV1({ ...DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
        allowBackendTargetOverride: false }, readWorkflowRunLeafStartRequestV1(leaf), {
        caller: { kind: 'originless', runId: 'author', runDepth: 0 }, baseline: { machineId: workspace.machineId, directory: workspace.directory },
        ledSubtreeSessionIds: [], roles: {}, callerPermissionCeiling: 'read-only', workDepthLimit: 1,
      }) },
    })).rejects.toThrow('policy_denied_field');
    expect(h.launches).toEqual([]);
  });

  it.each(['owner', 'guest'] as const)('admits an authored outside Workflow repeat of the exact Review it created (%s)', async (requester) => {
    const parentRunId = '00000000-0000-4000-8000-000000000a12';
    const reviewers = [engine, otherEngine].map(engineId => ({ kind: 'engine', engineId }));
    const settings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
      'review.start': ['agent'], 'review.new_round': ['agent'], 'workflow.run.start': ['agent'],
    } });
    let reviewRound: ReturnType<typeof ReviewRoundBindingV1Schema.parse> | undefined;
    let originalRunId: string | undefined;
    const unexpectedApprovals: string[] = [];
    const h: ReturnType<typeof harness> = harness({ actionsSettings: settings, reviewCounts: { total: 0, needsDecision: 0 },
      ...(requester === 'guest' ? { machineAdmission: {
        actorAccountId: 'account', custodianAccountId: 'machine-owner', machineId: workspace.machineId,
        installationId: '00000000-0000-4000-8000-000000000a13', role: 'manage', encryptionMode: 'plain',
      } } : {}),
      approvalsCreate: async ({ request }) => {
        unexpectedApprovals.push(request.actionId);
        throw new Error('Unexpected approval in the authored Review journey');
      },
      session: async () => {
        // The native Session returns an exact Run link from the Review the coordinator just finished.
        const launches = h.launches.filter(({ request }) => request.intent === 'review');
        expect(launches).toHaveLength(2);
        const binding = ReviewRoundBindingV1Schema.parse(
          (launches[0]?.request.intentInput as { reviewRound?: unknown }).reviewRound);
        expect(launches[1]?.request.intentInput).toMatchObject({ reviewRound: binding });
        reviewRound = binding;
        expect(h.readReviewMetadata(binding.reviewId)).toMatchObject({ workflowRunId: parentRunId });
        const record = await h.readReview(binding.reviewId);
        const round = record?.rounds.find(candidate => candidate.ordinal === binding.roundOrdinal);
        const roundRun = round?.runs.find(run => run.kind === 'workflow');
        if (!roundRun) throw new Error('Review did not record its round Workflow');
        originalRunId = roundRun.runId;
        return { runId: roundRun.runId };
      },
    });
    const definition = WorkflowDefinitionV1Schema.parse({ version: 1,
      defaults: { agentTarget, approvalProfileId: null, permissionMode: 'read-only', conversation: { kind: 'origin_session' } },
      blocks: [
        { kind: 'action', id: 'initial-review', actionId: 'review.start', input: {
          target: { kind: 'literal', value: { kind: 'detached' } },
          cwd: { kind: 'literal', value: workspace.directory },
          scope: { kind: 'literal', value: 'repository' },
          instructions: { kind: 'literal', value: 'Review the repository' },
          reviewers: { kind: 'literal', value: reviewers },
        } },
        { kind: 'step', id: 'choose-repeat', document: { text: 'Select the completed Review Run.', references: [], attachments: [] },
          input: [{ kind: 'result', producer: { blockId: 'initial-review', scope: { kind: 'current' } }, path: [] }],
          result: { kind: 'json', schema: { type: 'object', properties: { runId: { type: 'string' } },
            required: ['runId'], additionalProperties: false } } },
        { kind: 'action', id: 'repeat-review', actionId: 'review.new_round', input: {
          runId: { kind: 'result', producer: { blockId: 'choose-repeat', scope: { kind: 'current' } }, path: ['runId'] },
        } },
      ],
    });
    const parent = await accepted(definition);
    const outcome = await h.runAccepted({ ...parent, origin: { kind: 'direct',
      ...parent.origin, actionPolicy: { authority: 'account_automation',
        approvalProfileId: null, approvalProfileSource: 'workflow' } } }, true, parentRunId);
    const steps = h.store.list().filter(row => row.runId === parentRunId);
    const diagnostic = JSON.stringify({ state: outcome.state, reason: outcome.reason, unexpectedApprovals,
      steps: steps.map(({ blockId, lifecycle, reason, failureCause }) => ({ blockId, lifecycle, reason, failureCause })) });
    expect(h.launches.filter(({ request }) => request.intent === 'review').length, diagnostic).toBeGreaterThanOrEqual(2);
    expect(reviewRound, diagnostic).toBeDefined();
    const repeated = steps.find(row => row.blockId === 'repeat-review');
    expect(repeated, diagnostic).toMatchObject({ lifecycle: 'completed', result: {
      admission: 'created', run: { id: expect.any(String), ownerAccountId: 'account' },
    } });
    expect(repeated?.result).not.toMatchObject({ run: { id: originalRunId } });
    expect(outcome, diagnostic).toMatchObject({ state: 'succeeded' });
  });

  it('admits an unresolved Review roster at invocation through the ordinary depth policy', async () => {
    const h = harness({ workDepthLimit: 1, session: () => [{ kind: 'engine', engineId: engine }] });
    const definition = WorkflowDefinitionV1Schema.parse({ version: 1,
      defaults: { agentTarget, permissionMode: 'read-only', conversation: { kind: 'origin_session' } },
      blocks: [
        { kind: 'step', id: 'choose', document: { text: 'Choose reviewers', references: [], attachments: [] },
          result: { kind: 'json', schema: { type: 'array', items: { type: 'object' } } } },
        { kind: 'action', id: 'review', actionId: 'review.start', input: {
          scope: { kind: 'literal', value: 'repository' }, instructions: { kind: 'literal', value: 'Review once.' },
          reviewers: { kind: 'result', producer: { blockId: 'choose', scope: { kind: 'current' } }, path: [] },
        } },
      ],
    });
    const snapshot = await accepted(definition, {}, true, false, {
      admission: { kind: 'agent', admitLeaf: async leaf => admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
        readWorkflowRunLeafStartRequestV1(leaf), {
          caller: { kind: 'originless', runId: 'author', runDepth: 0 }, baseline: { machineId: workspace.machineId, directory: workspace.directory },
          ledSubtreeSessionIds: [], roles: {}, callerPermissionCeiling: 'read-only', workDepthLimit: 1,
        }) },
    });
    expect(await h.runAccepted(snapshot)).toMatchObject({ state: 'failed', reason: 'work_depth_exceeded' });
    expect(h.launches).toEqual([]);
  });

  it('executes a frozen multipass Review panel after the starter changes', async () => {
    const h = harness({ checks: [{ verdict: 'continue' }, { verdict: 'converged' }], session: (id) => {
      expect(id).toBe('verify'); return 'verified';
    } });
    // Keep the earlier panel topology with the current Review Action operand.
    const snapshot = await accepted(historicalReview(), { reviewers: engineReviewers([engine]) });
    await expect(h.runAccepted(snapshot)).resolves.toMatchObject({ state: 'succeeded',
      finalOutput: { kind: 'stop_condition', arm: 0 } });
    expect(h.events).toEqual(['review', 'check', 'verify', 'review', 'check']);
    expect(h.launches.filter(({ request }) => request.intent === 'review')).toHaveLength(2);
    expect(h.sessionTargets).toEqual(['origin']);
  });
  it('executes a newly authored review once without an automatic fix or model completion check', async () => {
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 } });
    const run = await h.run(builtin('review-and-converge'), { reviewers: [{ kind: 'engine', engineId: engine }] });
    expect(run, JSON.stringify(h.store.list())).toMatchObject({ state: 'succeeded' });
    expect(h.launches.filter(({ request }) => request.intent === 'review')).toHaveLength(1);
    expect(h.events).not.toContain('check');
    expect(h.events).not.toContain('verify');
    expect(h.commentReads).toEqual([]);
  });
  it('interrupts Review & converge with the reviewer refusal when every leg was denied', async () => {
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 }, reviewerFailureCode: 'resource_forbidden' });
    const reviewers = [{ kind: 'engine', engineId: engine }];
    const snapshot = await accepted(builtin('review-and-converge'), { reviewers, then: 'fix',
      steps: [{ kind: 'review', reviewers, instructions: 'Find defects' },
        { kind: 'verify', reviewers, instructions: 'Verify persisted findings' }] });

    const run = await h.runAccepted(snapshot);
    const launchedReviewers = h.launches.filter(({ request }) => request.intent === 'review');
    expect(launchedReviewers).toHaveLength(2);
    const reviewRound = ReviewRoundBindingV1Schema.parse(
      (launchedReviewers[0]?.request.intentInput as { reviewRound?: unknown }).reviewRound);
    expect(h.readReviewMetadata(reviewRound.reviewId)?.state).toBe('failed');
    expect((await h.readReview(reviewRound.reviewId))?.rounds[0]?.reviewerOutcomes).toMatchObject([
      { reason: { errorCode: 'resource_forbidden' } }, { reason: { errorCode: 'resource_forbidden' } },
    ]);
    await expect(h.executeAction('review.get', { reviewId: reviewRound.reviewId }, { surface: 'ui', serverId: 'home' }))
      .resolves.toMatchObject({ ok: true, result: { review: { state: 'failed', counts: { total: 0 } } } });
    expect(run).toMatchObject({ state: 'interrupted', reason: 'resource_forbidden' });
    expect(h.store.list().find(row => row.blockId === 'settle')).toMatchObject({ lifecycle: 'failed', reason: 'resource_forbidden' });
    expect(h.store.list().some(row => row.blockId === 'fix')).toBe(false);
  });
  it.each([
    { code: 'agent_isolation_unavailable', fixtures: { reviewerStartRefusal: 'agent_isolation_unavailable' } },
    { code: 'ACP_CATALOG_UNAVAILABLE', fixtures: { reviewCatalogRefusal: true } },
  ] as const)('settles a Review Workflow when every reviewer start is refused with $code', async ({ code, fixtures }) => {
    const h = harness({ ...fixtures, reviewCounts: { total: 0, needsDecision: 0 } });
    const reviewers = [{ kind: 'engine', engineId: engine }];
    const snapshot = await accepted(builtin('review-and-converge'), { reviewers, then: 'fix',
      steps: [{ kind: 'review', reviewers, instructions: 'Find defects' },
        { kind: 'verify', reviewers, instructions: 'Verify persisted findings' }] });

    const run = await h.runAccepted(snapshot);
    const prepared = h.store.list().find(row => row.blockId === 'prepare')?.result as { reviewRound?: unknown } | undefined;
    const reviewRound = ReviewRoundBindingV1Schema.parse(prepared?.reviewRound);
    expect((await h.readReview(reviewRound.reviewId))?.rounds[0]).toMatchObject({ state: 'failed', reviewerOutcomes: [
      { reason: { run: 'launch_failed', errorCode: code } }, { reason: { run: 'launch_failed', errorCode: code } },
    ] });
    expect(run).toMatchObject({ state: 'interrupted', reason: code });
    expect(h.readReviewMetadata(reviewRound.reviewId)?.state).toBe('failed');
    expect(h.store.list().some(row => row.blockId === 'fix')).toBe(false);
  });
  it('retains the withheld Settings refusal through two detached Review leaves and settlement', async () => {
    const code = 'requester_account_material_unavailable';
    const failureCause = { phase: 'requester.settings', errorClass: 'Error', errorCode: code,
      httpStatus: null, nativeErrorReason: REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } as const;
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 }, detachedReviewerStartFailure: {
      ok: false, errorCode: code, error: code, effectAttempted: false, failureCause,
      details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated'),
    } });
    const snapshot = await accepted(builtin('review-and-converge'), { reviewers: [
      { kind: 'engine', engineId: engine }, { kind: 'engine', engineId: otherEngine },
    ] });

    const run = await h.runAccepted(snapshot);
    expect(run, JSON.stringify(h.store.list())).toMatchObject({ state: 'interrupted', reason: code });
    expect(h.store.list().find(row => row.blockId === 'settle')).toMatchObject({ lifecycle: 'failed',
      reason: code, failureCause });
    const prepared = h.store.list().find(row => row.blockId === 'prepare')?.result as { reviewRound?: unknown } | undefined;
    const round = ReviewRoundBindingV1Schema.parse(prepared?.reviewRound);
    const saved = await h.readReview(round.reviewId);
    expect(saved?.rounds[0]).toMatchObject({ state: 'failed', reviewerOutcomes: [
      { reason: { run: 'launch_failed', errorCode: code, failureCause } },
      { reason: { run: 'launch_failed', errorCode: code, failureCause } },
    ] });
  });

  it('READY311 interrupts before Fix when the acknowledged reviewer never executed', async () => {
    const h = harness({ reviewerProvisioningRefusal: 'retained', reviewCounts: { total: 0, needsDecision: 0 } });
    const reviewers = [{ kind: 'engine', engineId: engine }];
    const snapshot = await accepted(builtin('review-and-converge'), { reviewers, then: 'fix' });
    const run = await h.runAccepted(snapshot);
    const prepared = h.store.list().find(row => row.blockId === 'prepare')?.result as { reviewRound?: unknown } | undefined;
    const reviewRound = ReviewRoundBindingV1Schema.parse(prepared?.reviewRound);
    expect((await h.readReview(reviewRound.reviewId))?.rounds[0]).toMatchObject({ state: 'failed', reviewerOutcomes: [
      { reason: { errorCode: 'connected_service_run_materialization_blocked' } },
    ] });
    expect(h.store.list().find(row => row.blockId === 'fix')).toBeUndefined();
    expect(run).toMatchObject({ state: 'interrupted', reason: 'connected_service_run_materialization_blocked' });
  });
  it('READY311 skips Fix for a complete review with zero findings', async () => {
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 } });
    const snapshot = await accepted(builtin('review-and-converge'), { reviewers: [{ kind: 'engine', engineId: engine }], then: 'fix' });
    const run = await h.runAccepted(snapshot);
    expect(h.store.list().find(row => row.blockId === 'fix')).toMatchObject({ lifecycle: 'skipped' });
    expect(run).toMatchObject({ state: 'succeeded', finalOutput: { review: { review: { state: 'completed', counts: { total: 0 } } } } });
  });
  it('finishes one authored Review pass without reading the Review aggregate or paging findings', async () => {
    const h = harness({ reviewCounts: { total: 51, needsDecision: 1 } });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [{ kind: 'engine', engineId: engine }], instructions: 'Review once' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    await expect(h.run(composed.definition, composed.inputs)).resolves.toMatchObject({ state: 'succeeded', finalOutput: binding });
    expect((await h.readReview(binding.reviewId))?.rounds[0]?.state).toBe('completed');
    expect(h.launches.filter(({ request }) => request.intent === 'review')).toHaveLength(1);
    expect(h.events).toEqual(['review']);
    expect(h.launches[0]?.request.instructions).toContain('"reviewId":"review"');
    expect(h.aggregateReads).toEqual([]);
    expect(h.commentReads).toEqual([]);
  });
  it.each([[engine], [engine, otherEngine], [engine, otherEngine, engine]].map(engineIds => ({ engineIds })))(
    'shares passive Machine reads across generated Review leaves ($engineIds)',
    async ({ engineIds }) => {
      const receiver = new RpcHandlerManager({ scopePrefix: workspace.machineId, encryptionMode: 'plain', logger: () => {} });
      registerCapabilitiesHandlers(receiver);
      const full = await receiver.invokeLocal(RPC_METHODS.CAPABILITIES_DESCRIBE, {}) as CapabilitiesDescribeResponse;
      expect(full.capabilities.some(({ id }) => id !== 'tool.executionRuns')).toBe(true);
      const descriptions: CapabilitiesDescribeResponse[] = [];
      const invoke = vi.fn(async (...args: Parameters<RpcHandlerManager['invokeLocal']>) => {
        const response = await receiver.invokeLocal(...args);
        if (args[0] === RPC_METHODS.CAPABILITIES_DESCRIBE) descriptions.push(response as CapabilitiesDescribeResponse);
        return response;
      });
      const caller = createCliActionDeps({ credentials, token: credentials.token, sessionId: 'cli-global', mode: 'plain',
        ctx: null, serverId: 'home', serverIdentityId: 'home', serverHttpBaseUrl: 'https://home.test',
        machineActionDirectTargetTransport: { machineId: workspace.machineId, invoke } });
      const h = harness({ reviewCounts: { total: 0, needsDecision: 0 }, readExecutionProtocol: caller.executionRunCheckProtocolV2 });
      const input = ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Review once',
        reviewers: engineReviewers(engineIds) });
      const binding = await h.admitReview(input);
      const composed = reviewComposition.buildReviewStepsWorkflowV1(input, binding);
      const result = await h.run(composed.definition, composed.inputs);
      const described = invoke.mock.calls.filter(([method]) => method === RPC_METHODS.CAPABILITIES_DESCRIBE);
      const unrelatedDescriptors = descriptions.flatMap(response => response.capabilities)
        .filter(({ id }) => id !== 'tool.executionRuns').length;
      console.info('[review-machine-describe-projection-cost]', JSON.stringify({
        reviewers: engineIds.length, inventoryReads: h.reviewInventoryReads.length, describes: descriptions.length, unrelatedDescriptors,
        serializedResponseBytes: descriptions.reduce((bytes, response) => bytes + Buffer.byteLength(JSON.stringify(response)), 0),
      }));
      expect(result).toMatchObject({
        state: 'succeeded', finalOutput: { reviewId: binding.reviewId, roundOrdinal: binding.roundOrdinal },
      });
      expect((await h.readReview(binding.reviewId))?.rounds[0]?.reviewerOutcomes?.map(outcome => outcome.reviewerId).sort())
        .toEqual(reviewReviewerIdsForStartV1(input).slice().sort());
      expect(h.launches.filter(({ request }) => request.intent === 'review')).toHaveLength(engineIds.length);
      expect(described).toHaveLength(invoke.mock.calls.length);
      expect(h.reviewInventoryReads).toHaveLength(new Set(engineIds).size);
      expect({
        queriedEngines: h.reviewInventoryReads.flatMap(read => read.engineIds ?? []).sort(),
        describedCapabilities: descriptions.map(response => response.capabilities),
      }).toEqual({
        queriedEngines: [...new Set(engineIds)].sort(),
        describedCapabilities: [full.capabilities.filter(({ id }) => id === 'tool.executionRuns')],
      });
    });

  it('retries only the selected reviewer in a new round of the same Review', async () => {
    const h = harness({ workDepthLimit: 1, reviewCounts: { total: 0, needsDecision: 0 } });
    const reviewInput = ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Review once.', reviewers: [
      { kind: 'engine', engineId: engine, connectedServices: null }, { kind: 'engine', engineId: otherEngine, connectedServices: null }] });
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, await h.admitReview(reviewInput));
    const snapshot = await accepted(composed.definition, { ...composed.inputs, previousRoundContext: { runId: 'partial-run',
      state: 'succeeded', outcomes: [], costConsent: false, reviewerIds: ['step-1-reviewer-2'] } }, true, false, {
      admission: { kind: 'agent', admitLeaf: async (leaf, facts) => admitAgentStartV1(DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
        readWorkflowRunLeafStartRequestV1(leaf), {
          caller: { kind: 'originless', runId: 'author', runDepth: 0 }, baseline: { machineId: workspace.machineId, directory: workspace.directory },
          ledSubtreeSessionIds: [], roles: facts.role ? { [facts.role.roleId]: facts.role } : {},
          callerPermissionCeiling: 'read-only', workDepthLimit: 1,
        }) },
    });
    await h.runAccepted(snapshot, true, 'retry-selected-reviewer');
    expect(h.reviewInventoryReads.map(read => read.engineIds)).toEqual([[otherEngine]]);
    const leaves = h.store.list().filter(row => row.blockId.startsWith('step-1-reviewer-'));
    expect(leaves.map(row => [row.blockId, row.lifecycle === 'skipped'])).toEqual(expect.arrayContaining([
      ['step-1-reviewer-1', true], ['step-1-reviewer-2', false]]));
    expect(leaves.find(row => row.blockId === 'step-1-reviewer-1')?.reason).toBe('condition_false');
    expect((await h.readReview('review'))?.rounds.map(round => [round.ordinal, round.reviewerIds])).toEqual([
      [1, ['step-1-reviewer-1', 'step-1-reviewer-2']], [2, ['step-1-reviewer-2']]]);
    expect((await h.readReview('review'))?.rounds[1]?.runs).toContainEqual({ kind: 'workflow', runId: 'retry-selected-reviewer' });
  });
  it.each([
    { state: 'completed', fixtures: {} },
    { state: 'failed', fixtures: { reviewerFailureCode: 'native_review_failed' } },
    { state: 'partial', fixtures: { reviewPartial: true } },
  ])('keeps empty authored Review findings distinct from $state execution coverage ($fixtures)', async ({ state, fixtures }) => {
    const h = harness({ ...fixtures, reviewCounts: { total: 0, needsDecision: 0 } });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [{ kind: 'engine', engineId: engine }], instructions: 'Review once' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const run = await h.runAccepted(await accepted(composed.definition, composed.inputs));
    if (state === 'failed') {
      expect(run).toMatchObject({ state: 'failed', reason: 'native_review_failed' });
      expect((await h.readReview(binding.reviewId))?.rounds[0]).toMatchObject({ state });
      expect(h.aggregateReads).toEqual([]);
    } else {
      expect(run).toMatchObject({ state: 'succeeded', finalOutput: binding });
      expect((await h.readReview(binding.reviewId))?.rounds[0]).toMatchObject({ state });
      expect(h.aggregateReads).toEqual([]);
    }
    expect(h.commentReads).toEqual([]);
    expect(h.events).not.toContain('check');
    expect(h.events).not.toContain('verify');
  });
  it.each([false, true])('retains a direct Review reviewer launch refusal (another reviewer succeeds: %s)', async anotherReviewer => {
    const refusedAgentId = agentTarget.identity.localId;
    const h = harness({ reviewLaunchFailureAgentId: refusedAgentId, reviewCounts: { total: 0, needsDecision: 0 } });
    const engines = anotherReviewer ? [otherEngine, engine] : [engine];
    const reviewInput = ReviewStartInputSchema.parse({
      reviewers: engines.map(engineId => ({ kind: 'engine', engineId })), instructions: 'Review once',
    });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const snapshot = await accepted(composed.definition, composed.inputs);
    expect(await h.runAccepted(snapshot)).toMatchObject(anotherReviewer ? { state: 'succeeded', finalOutput: binding }
      : { state: 'failed', reason: 'execution_run_target_unavailable' });
    const round = (await h.readReview(binding.reviewId))?.rounds[0];
    expect(round?.state).toBe(anotherReviewer ? 'partial' : 'failed');
    expect(round?.reviewerOutcomes).toHaveLength(engines.length);
    for (const [index, engineId] of engines.entries()) {
      const isRefusedAgent = areSameAgentRoutingIdentity(readBackendTargetRefV2(engineId).backendId, refusedAgentId);
      const receipt = round?.reviewerOutcomes?.find(outcome => outcome.reviewerId === reviewReviewerIdForSelectionV1(index));
      expect(receipt).toMatchObject(isRefusedAgent
        ? { reason: { run: 'launch_failed', errorCode: 'execution_run_target_unavailable' } }
        : { outcome: 'completed' });
    }
  });
  it('keeps authored Review and verification engines read-only despite a broader launch preference', async () => {
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 } });
    const reviewers = [{ kind: 'engine' as const, engineId: engine }];
    const reviewInput = ReviewStartInputSchema.parse({ reviewers, instructions: 'Review once', permissionMode: 'full_access',
      steps: [{ kind: 'review', reviewers, instructions: 'Find defects' },
        { kind: 'verify', reviewers, instructions: 'Verify persisted findings' }] });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const outcome = await h.run(composed.definition, composed.inputs).catch((error: unknown) => error);
    expect(h.launches[0]?.request.permissionMode).toBe('read_only');
    expect(outcome).toMatchObject({ state: 'succeeded', finalOutput: { reviewId: binding.reviewId, roundOrdinal: binding.roundOrdinal } });
    expect((await h.readReview(binding.reviewId))?.rounds[0]).toMatchObject({ state: 'completed' });
    expect(h.launches.filter(({ request }) => request.intent === 'review').map(({ request }) => request.permissionMode))
      .toEqual(['read_only', 'read_only']);
    expect(h.aggregateReads).toEqual([binding.reviewId]);
    expect(h.commentReads).toEqual([]);
  });
  it('carries only the compiled verification leaf’s Review into detached Run admission', async () => {
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 } });
    const reviewers = [{ kind: 'engine' as const, engineId: engine }];
    const run = await h.run(builtin('review-and-converge'), { reviewers, steps: [
      { kind: 'review', reviewers, instructions: 'Find defects' },
      { kind: 'verify', reviewers, instructions: 'Verify persisted findings' },
    ] });
    expect(run.state).toBe('succeeded');
    const [review, verify] = h.launches.filter(({ request }) => request.intent === 'review');
    const { reviewId } = ReviewRoundBindingV1Schema.parse(
      (verify?.request.intentInput as { reviewRound?: unknown } | undefined)?.reviewRound,
    );
    expect(review?.options).not.toHaveProperty('reviewVerification');
    expect(verify?.request.permissionMode).toBe('read_only');
    expect(verify?.options).toMatchObject({ reviewVerification: { reviewId, verify: true } });
  });
  // Someone else's computer never holds the keys of an encrypted Account and can't save these verdicts,
  // so the encrypted case runs on the person's own computer.
  it.each([
    { mode: 'plain' as const, custodian: 'installed-account', approvalProfileId: undefined },
    { mode: 'e2ee' as const, custodian: 'team-reviewer', approvalProfileId: EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID },
  ])('reopens both Team verifier Run verdicts and applies the finding only after the person accepts it ($mode)', ({ mode, custodian, approvalProfileId }) =>
    withConfiguredDaemonTestHome({ prefix: 'team-review-verifier-', machineId: 'machine' }, async ({ homeDir }) => {
      const requester = 'team-reviewer';
      const workflowRunId = '00000000-0000-4000-8000-000000000a11';
      const { installationId } = await readOrCreateInstallationIdentity();
      const machineAdmission = { actorAccountId: requester, custodianAccountId: custodian,
        machineId: 'machine', installationId, role: 'manage' as const, encryptionMode: mode };
      const findingIds = ['finding', 'another-finding', 'third-finding'];
      const defaultActions = ActionsSettingsV1Schema.parse({ v: 1 });
      const tokenFor = (id: string) => `header.${Buffer.from(JSON.stringify({ sub: id })).toString('base64url')}.signature`;
      const secret = new Uint8Array(32).fill(19);
      const requesterCredentials = { token: tokenFor(requester), encryption: mode === 'e2ee' ? { type: 'legacy' as const, secret } : null };
      const resource = await createResourceDataKey({ suite: 'legacy', purpose: 'artifact', credentials: requesterCredentials, mode });
      const encode = (value: unknown) => resource.mode === 'e2ee'
        ? encodeBase64(encryptWithDataKey(value, resource.dataKey))
        : encodePlainArtifactStoredContent(value);
      const executorFor = () => {
        return createCliActionExecutor({ token: requesterCredentials.token, credentials: requesterCredentials, sessionId: '', mode, ctx: null,
          serverId: 'home', serverHttpBaseUrl: 'https://home.example.test', pluginActionExecutionOwner: 'current_process',
          actionsSettingsProvider: { getActionsSettings: () => defaultActions } });
      };
      const installedCredentials = custodian === requester ? requesterCredentials : { token: tokenFor(custodian), encryption: null };
      const installedExecutor = createCliActionExecutorFromCredentials({
        credentials: installedCredentials, readCredentials: async () => installedCredentials,
        serverId: 'home', serverIdentityId: 'srv_home', serverApiUrl: 'https://home.example.test',
        machineId: 'machine', pluginActionExecutionOwner: 'current_process',
      });
      const workspaceFile = join(homeDir, 'review.ts');
      await writeFile(workspaceFile, 'const reviewed = true;');
      const findings = new Map<string, StoredReviewCommentV1>();
      const proposedFindings = new Map<string, StoredReviewCommentV1['structural']>();
      let reviewId: string | undefined;
      const unexpectedWrites: string[] = [];
      let admittedVerifierWorkflowRunId: string | undefined;
      let nativeFailure: unknown;
      const verifierRunIds: string[] = [];
      const signedActors: unknown[] = [];
      const firstVerdict = Promise.withResolvers<void>();
      const authorize = (header: unknown) => expect(header).toBe(`Bearer ${tokenFor(requester)}`);
      const get = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
        authorize(config?.headers?.Authorization);
        if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode, updatedAt: 1 } };
        if (url.endsWith('/v1/account/profile')) return { status: 200, data: { id: requester } };
        if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
          mode, version: 1, settingsVersion: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
        } };
        if (url.endsWith('/v2/account/settings')) {
          const settings = AccountSettingsSchema.parse({ actionsSettingsV1: defaultActions });
          return { status: 200, data: { version: 1, content: mode === 'plain' ? { t: 'plain', v: settings }
            : { t: 'encrypted', c: encodeBase64(encryptLegacy(settings, secret)) } } };
        }
        if (approvalProfileId && url.endsWith(`/v1/artifacts/${encodeURIComponent(approvalProfileId)}`)) {
          return { status: 404, data: { error: 'Artifact not found' } };
        }
        if (reviewId && url.endsWith(`/v1/artifacts/${reviewId}`)) {
          const review = await h.readReview(reviewId);
          expect(review?.reviewId).toBe(reviewId);
          return { status: 200, data: { id: reviewId, ownerAccountId: requester, access: 'owner', publicAudience: 'none',
            encryptionMode: mode, dataEncryptionKey: resource.mode === 'e2ee' ? resource.dataEncryptionKey : ARTIFACT_PLAIN_DATA_KEY_MARKER,
            headerVersion: 1, bodyVersion: 1,
            header: encode({ kind: REVIEW_ARTIFACT_KIND_V1, v: 1, reviewId, title: review!.title }),
            body: encode({ body: JSON.stringify({ v: 1, rounds: review!.rounds }) }),
            seq: 1, createdAt: 1, updatedAt: 1 } };
        }
        expect(url).toBe('https://home.example.test/v1/reviews/comments');
        return { status: 200, data: { items: [...findings.values()], cursor: null } };
      });
      const post = vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
        authorize(config?.headers?.Authorization);
        const path = new URL(url).pathname;
        const signedHeader = config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1];
        const principal = signedHeader ? ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(
          Buffer.from(String(signedHeader), 'base64url').toString('utf8'),
        )) : undefined;
        if (principal) {
          expect(principal).toMatchObject({ actor: { kind: 'workflow', runId: admittedVerifierWorkflowRunId },
            proof: { machineId: 'machine', installationId, method: 'POST', path } });
          if (path.endsWith('/prepare')) signedActors.push(principal.actor);
        }
        const actor = principal?.actor ?? { kind: 'user' as const, userId: requester };
        if (path === '/v1/reviews/comments/mutations/prepare') {
          const request = ReviewCommentPrepareMutationRequestV1Schema.parse(body);
          if (request.mutation.actionId !== 'reviews.comments.setDisposition' && request.mutation.actionId !== 'reviews.comments.transition') {
            throw new Error('Unexpected Review Comment mutation preparation');
          }
          expect(JSON.stringify(request)).not.toMatch(/(?:confirm|dismiss) evidence for/);
          const { structural, sensitiveEnvelope } = findings.get(request.mutation.input.commentId)!;
          expect(request.mutation).toMatchObject({
            actionId: principal ? 'reviews.comments.setDisposition' : 'reviews.comments.transition',
            input: { reviewId: structural.reviewId, expectedServerRevision: structural.serverRevision },
          });
          const { records, failed } = deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, accountId: requester,
            actor, current: [structural], runtime: { now: () => structural.serverRevision + 1, createId: (prefix) => `${prefix}-1` } });
          const previous = { structural, source: { v: 1, layout: 'canonical_v1', envelope: sensitiveEnvelope } };
          const receipt = `receipt-${structural.id}-${structural.serverRevision}`;
          if (records[0]) proposedFindings.set(receipt, records[0].structural);
          return { status: 200, data: { v: 1, request, receipt,
            records: records.map(record => ({ ...record, previous })), replayed: false, failed } };
        }
        if (path !== '/v1/reviews/comments/mutations/commit') {
          unexpectedWrites.push(path);
          throw new Error(`Unexpected Home write during Double-check: ${path}`);
        }
        const { receipt, records } = ReviewCommentCommitMutationRequestV1Schema.parse(body);
        const structural = proposedFindings.get(receipt);
        expect(structural?.id).toBe(records[0]?.commentId);
        const sensitiveEnvelope = records[0]!.sensitiveEnvelope;
        expect(sensitiveEnvelope.t).toBe(mode === 'e2ee' ? 'encrypted' : 'plain');
        if (mode === 'e2ee') expect(JSON.stringify(body)).not.toMatch(/(?:confirm|dismiss) evidence for/);
        const finding = { v: 1 as const, structural: structural!, sensitiveEnvelope };
        findings.set(finding.structural.id, finding);
        return { status: 200, data: { v: 1, comments: [finding], replayed: false, failed: [] } };
      });
      onTestFinished(() => { get.mockRestore(); post.mockRestore(); });

      const h = harness({ machineAdmission, reviewCounts: { total: findingIds.length, needsDecision: findingIds.length },
        observeNativeStart: (_sessionId, request, options, runId) => (async () => {
          if (request.intent !== 'review') return;
          const operand = request.intentInput as { reviewRound: unknown; reviewReviewerId: string };
          const binding = ReviewRoundBindingV1Schema.parse(operand.reviewRound);
          reviewId = binding.reviewId;
          const review = await h.readReview(binding.reviewId);
          admittedVerifierWorkflowRunId = review?.rounds[0]?.runs.find(run => run.kind === 'workflow')?.runId;
          expect(admittedVerifierWorkflowRunId).toBeTruthy();
          if (operand.reviewReviewerId === 'step-1-reviewer-1') {
            findingIds.forEach((id, index) => {
              const comment = ReviewCommentV1Schema.parse({ v: 1, id, accountId: requester, reviewId: binding.reviewId,
                findingId: id, findingIdentity: String(index + 1).repeat(64), body: `Potential defect ${index + 1}`, bodyVersion: 1, edits: [],
                anchor: { kind: 'file', filePath: `file-${index + 1}.ts` }, snapshot: { kind: 'none', capturedAt: 1 },
                author: { kind: 'workflow', runId: workflowRunId }, state: 'open', flags: {}, dispositions: {},
                threadId: id, transitions: [], createdAt: 1, updatedAt: 1, serverRevision: 1 });
              const { structural, sensitive } = splitReviewCommentV1(comment);
              const plainEnvelope = sealReviewCommentSensitiveEnvelopeV1({ structural, sensitive, mode: 'plain' });
              if (plainEnvelope.t !== 'plain') throw new Error('Expected logical finding content');
              findings.set(id, { v: 1, structural, sensitiveEnvelope: mode === 'e2ee'
                ? { t: 'encrypted', c: encode(plainEnvelope.v) } : plainEnvelope });
            });
            return;
          }
          const first = operand.reviewReviewerId === 'step-2-reviewer-1';
          verifierRunIds[first ? 0 : 1] = runId;
          // The second verifier reads the first verifier's committed revision, exactly
          // as an agent retrying a concurrent finding update must do.
          if (!first) await firstVerdict.promise;
          expect(request.permissionMode).toBe('read_only');
          const permissionHandler = createExecutionRunPermissionHandler({ permissionMode: 'read_only', backendId: 'codex',
            reviewVerification: options?.reviewVerification });
          const write = await permissionHandler.handleToolCall('workspace-write', 'Write', { file_path: workspaceFile },
            { origin: 'host_acp_fs_write' });
          if (write?.decision === 'approved') await writeFile(workspaceFile, 'Unexpected workspace change');
          expect(write).toMatchObject({ decision: 'denied' });
          const context = options?.runtimeAccountContext;
          expect(context?.machineAdmission).toEqual(machineAdmission);
          if (!context?.machineAdmission || !context.verifyMachineAdmissionCurrent) throw new Error('Requester admission is missing');
          bindApiSessionSocketMock(socket.io, createApiSessionSocketStub());
          const attribution = { accountId: requester, serverId: 'home', machineId: 'machine', installationId };
          const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials: requesterCredentials,
            attribution, machineAdmission: context.machineAdmission, verifyMachineAdmissionCurrent: context.verifyMachineAdmissionCurrent,
            boundary: { serverId: 'home', serverHttpBaseUrl: 'https://home.example.test', happyHomeDir: homeDir,
              getObservedServerIdentityId: () => 'srv_home' } });
          if (!prepared) throw new Error('Workflow requester bootstrap is missing');
          onTestFinished(prepared.cleanupOnFailure);
          const nativeTools = async (actorAccountId: string, admittedInstallationId = installationId) => {
            const controller = new AbortController();
            const { signal } = controller;
            const isOccurrenceCurrent = () => !signal.aborted;
            const exec = createStablePluginExecService({ signal, isOccurrenceCurrent,
              agentIsolation: { requesterIdentity: { kind: 'isolated', separationRequired: false, accountAutomation: true, requester: attribution },
                read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
              async resolveExecutable() { throw new Error('The fixture has no native process'); },
              async resolvePath() { throw new Error('The fixture has no path lookup'); },
            });
            const placement = await admitAgentNativeMcpPlacementForHost(exec, signal);
            if (!placement) throw new Error('The native Run MCP placement is missing');
            const actions = createPluginInvocationActionsService({ seed: {
              ...createPluginActionCallerMaterializationFixture('acme.verifier'),
              plugin: { id: 'acme.verifier', version: '1.0.0' }, contribution: { id: 'verifier', qualifiedId: 'acme.verifier/agents/verifier' },
              occurrenceId: 'team-review-verifier', surface: 'agent', signal, isOccurrenceCurrent,
              processOwner: { kind: 'run', runId },
              approvalContext: { ...context,
                machineAdmission: { ...context.machineAdmission!, actorAccountId, installationId: admittedInstallationId },
                requesterSessionBootstrap: prepared.admitted, workspaceWrites: 'deny',
                reviewVerification: options?.reviewVerification, approvalProfileId },
            }, actionExecutor: installedExecutor, async invokeContributedAction() { throw new Error('The verifier uses a built-in Action'); } });
            const mcp = await createNativeRunHappierMcpBridge({ services: { ...createUnavailablePluginServices(), actions, exec },
              signal, placement, directory: homeDir, machineId: 'machine',
              readPermission: () => ({ mode: 'read-only', witness: null, reviewVerification: options?.reviewVerification }), });
            onTestFinished(async () => { controller.abort(); await mcp.dispose(); });
            return (actionId: ActionId, input: unknown) => callSessionMcpTool({ source: 'happier', toolName: 'action_execute',
              args: { actionId, input }, sessionContext: mcp.readContext() });
          };
          const ingress = await nativeTools(requester);
          const verdict = first ? 'confirm' : 'dismiss';
          const decisionFor = (commentId: string) => ({
            reviewId: binding.reviewId, commentId, expectedServerRevision: findings.get(commentId)!.structural.serverRevision,
            disposition: first ? 'suggest_fix' : 'suggest_ignore', reason: `${verdict} evidence for ${commentId}`,
            clientMutationId: `verdict-${runId}-${commentId}`,
          });
          for (const id of findingIds) {
            const decision = decisionFor(id);
            const saved = await ingress('reviews.comments.setDisposition', decision);
            expect(saved, JSON.stringify(saved)).toMatchObject({ ok: true, result: { comment: {
              id, state: 'open', serverRevision: decision.expectedServerRevision + 1,
            } } });
          }
          if (first) {
            const decision = decisionFor('finding');
            const writesBeforeRefusals = post.mock.calls.length;
            const foreign = await nativeTools('installed-account');
            const unassignedInstallation = await nativeTools(requester, '00000000-0000-4000-8000-000000000a12');
            await expect(foreign('reviews.comments.setDisposition', decision))
              .resolves.toMatchObject({ ok: false, errorCode: 'review_comment_account_custody_denied' });
            await expect(unassignedInstallation('reviews.comments.setDisposition', decision))
              .resolves.toMatchObject({ ok: false, errorCode: 'review_comment_account_custody_denied' });
            await expect(ingress('reviews.comments.setDisposition', { ...decision, reviewId: 'foreign-review' }))
              .resolves.toMatchObject({ ok: false, errorCode: 'permission_exceeds_ceiling' });
            await expect(ingress('reviews.comments.transition', {
              reviewId: binding.reviewId, commentId: 'finding', expectedState: 'open', toState: 'dismissed',
              expectedServerRevision: decision.expectedServerRevision, reason: 'Verifier may only suggest', clientMutationId: 'refused-dismissal',
            })).resolves.toMatchObject({ ok: false, errorCode: 'permission_exceeds_ceiling' });
            const { reason: _reason, ...ordinaryDecision } = decision;
            await expect(ingress('reviews.comments.setDisposition', { ...ordinaryDecision, disposition: 'blocking' }))
              .resolves.toMatchObject({ ok: false, errorCode: 'permission_exceeds_ceiling' });
            expect(post).toHaveBeenCalledTimes(writesBeforeRefusals);
          }
          if (first) firstVerdict.resolve();
        })().catch((error: unknown) => {
          nativeFailure ??= error;
          firstVerdict.resolve();
          throw error;
        }) });
      const reviewers = engineReviewers([engine]);
      const outcome = await h.run(builtin('review-and-converge'), { reviewers, steps: [
        { kind: 'review', reviewers, instructions: 'Find defects' },
        { kind: 'verify', reviewers: engineReviewers([engine, otherEngine]), instructions: 'Verify persisted findings' },
      ] }, true, workflowRunId);
      if (nativeFailure) throw nativeFailure;
      expect(outcome.state).toBe('succeeded');
      expect(reviewId).toBeTruthy();
      expect(unexpectedWrites, 'Verdicts create no approval Artifact or Inbox write').toEqual([]);
      expect(h.notifications).toEqual([]);
      expect(verifierRunIds).toHaveLength(2);
      expect(new Set(verifierRunIds).size).toBe(2);
      const persistedRound = (await h.readReview(reviewId!))?.rounds[0];
      expect(persistedRound?.reviewerOutcomes?.filter(item => item.reviewerId.startsWith('step-2-')).map(item => item.runId))
        .toEqual(verifierRunIds);

      const reopened = executorFor();
      const person = { surface: 'cli', authority: 'present_user' } as const;
      const readAgain = async (viewer: ReturnType<typeof executorFor>) => {
        const response = await viewer.execute('reviews.comments.list', { reviewId, includeHistory: true }, person);
        if (!response.ok) throw new Error(response.error);
        return ReviewCommentActionOutputSchemasV1['reviews.comments.list'].parse(response.result).items;
      };
      const reread = await readAgain(reopened);
      expect(reread.map(comment => comment.id)).toEqual(findingIds);
      for (const saved of reread) {
        const firstKey = `workflow:${admittedVerifierWorkflowRunId}:executionRun:${verifierRunIds[0]}`;
        const secondKey = `workflow:${admittedVerifierWorkflowRunId}:executionRun:${verifierRunIds[1]}`;
        expect(saved).toMatchObject({ state: 'open', serverRevision: 3,
          dispositions: { [firstKey]: 'suggest_fix', [secondKey]: 'suggest_ignore' },
          dispositionNotes: {
            [firstKey]: { reason: `confirm evidence for ${saved.id}`, at: 2,
              by: { kind: 'workflow', runId: admittedVerifierWorkflowRunId, executionRunId: verifierRunIds[0] } },
            [secondKey]: { reason: `dismiss evidence for ${saved.id}`, at: 3,
              by: { kind: 'workflow', runId: admittedVerifierWorkflowRunId, executionRunId: verifierRunIds[1] } },
          },
        });
        expect(saved.reviewTriageStatus).toBeUndefined();
      }
      expect(signedActors).toEqual(verifierRunIds.flatMap(executionRunId => findingIds.map(() => ({
        kind: 'workflow', runId: admittedVerifierWorkflowRunId, executionRunId,
      }))));
      const fix = { reviewId, destination: 'prompt' };
      await expect(reopened.execute('review.apply', fix, person)).resolves.toMatchObject({
        ok: true, result: { status: 'unchanged', commentIds: [] },
      });
      await expect(reopened.execute('reviews.comments.transition', {
        reviewId, commentId: 'finding', expectedState: 'open', toState: 'open',
        expectedServerRevision: 3, reviewTriageStatus: 'accept', clientMutationId: 'person-accepts',
      }, person)).resolves.toMatchObject({ ok: true, result: { comment: { state: 'open', reviewTriageStatus: 'accept' } } });
      await expect(reopened.execute('review.apply', fix, person)).resolves.toMatchObject({
        ok: true, result: { status: 'prepared', commentIds: ['finding'] },
      });
      const afterDecision = await readAgain(executorFor());
      expect(afterDecision.find(comment => comment.id === 'finding')).toMatchObject({
        state: 'open', reviewTriageStatus: 'accept', dispositions: reread[0]!.dispositions, dispositionNotes: reread[0]!.dispositionNotes,
        transitions: [expect.objectContaining({ transitionedBy: { kind: 'user', userId: requester }, reviewTriageStatus: 'accept' })],
      });
      expect(afterDecision.filter(comment => comment.reviewTriageStatus === 'accept').map(comment => comment.id)).toEqual(['finding']);
      expect(await readFile(workspaceFile, 'utf8')).toBe('const reviewed = true;');
    }));
  it('verifies an authored pass in the selected Session and saves its suggestion without another panel', async () => {
    let comment = ReviewCommentV1Schema.parse({ v: 1, id: 'finding', accountId: 'account', reviewId: 'review',
      findingIdentity: 'a'.repeat(64),
      workspace: { machineId: 'machine', path: '/repo' }, sessionId: 'origin',
      anchor: { kind: 'line', filePath: 'a.ts', line: 1 }, snapshot: { kind: 'none', capturedAt: 1 },
      body: 'Potential defect', bodyVersion: 1, edits: [], author: { kind: 'workflow', runId: 'builtin-run' },
      state: 'open', flags: {}, dispositions: {}, threadId: 'finding', transitions: [],
      createdAt: 1, updatedAt: 1, serverRevision: 1 });
    const writes: unknown[] = [];
    const verifier = { kind: 'agent' as const, agentId: 'session-agent', sessionId: 'origin' };
    const reason = 'The guard returns before the dereference';
    const sessionKey = 'agent:session-agent:origin';
    const h = harness({ comments: () => [comment], reviewCounts: { total: 1, needsDecision: 1 },
      commentWrite: async (actionId, input) => {
        expect(actionId).toBe('reviews.comments.setDisposition');
        writes.push(input);
        comment = ReviewCommentV1Schema.parse({ ...comment, serverRevision: 2,
          dispositions: { [sessionKey]: 'suggest_ignore' },
          dispositionNotes: { [sessionKey]: { by: verifier, at: 2, reason } },
        });
        return { comment };
      },
      session: async (id) => {
        expect(id).toBe('step-2-reviewer-1');
        const inputAdmissionReceipt = { v: 1, issuer: 'authenticatedMachine' } as const;
        const authority = settleSessionInputRequestV2({
          inputAdmissionReceipt, currentSessionPermissionCeiling: 'default',
          request: SessionInputRequestV2Schema.parse({ v: 2, producer: 'workflow', caller: { kind: 'host' },
            workflow: { purpose: 'invocation', runId: 'builtin-run', invocationRecordId: id },
            permission: { requestedPermissionCeiling: 'read-only' }, reviewVerification: h.pendingVerification.get('origin') }),
        });
        const actor: ActionExecutorContext = { surface: 'agent', authority: 'account_automation', serverId: 'home', defaultSessionId: 'origin',
          reviewCommentPrincipal: { actor: verifier },
          causalPermissionAuthority: readSessionInputCausalPermissionAuthorityV1(withSessionInputAuthority({}, authority), 'stored', inputAdmissionReceipt) };
        const page = await h.executeAction('reviews.comments.list', { reviewId: 'review' }, actor);
        expect(page).toMatchObject({ ok: true, result: { items: [{ id: 'finding', state: 'open' }] } });
        const saved = await h.executeAction('reviews.comments.setDisposition', { reviewId: 'review', commentId: 'finding',
          expectedServerRevision: 1, disposition: 'suggest_ignore', reason, clientMutationId: 'verify-finding-r1' }, actor);
        expect(saved, JSON.stringify(saved)).toMatchObject({ ok: true });
        return { reviewOutcome: 'complete', summary: 'Verified', overviewMarkdown: 'Verified the persisted finding.',
          findings: [], questions: [], assumptions: [] };
      },
    });
    const reviewers = [{ kind: 'engine' as const, engineId: engine }];
    const reviewInput = ReviewStartInputSchema.parse({ reviewers, instructions: 'Review once', steps: [
      { kind: 'review', reviewers, instructions: 'Find defects' },
      { kind: 'verify', reviewers: [{ kind: 'session', session: { serverId: 'home', sessionId: 'origin' } }],
        instructions: 'Verify the persisted findings' },
    ] });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const run = await h.run(composed.definition, composed.inputs);
    expect(run, JSON.stringify(h.store.list())).toMatchObject({ state: 'succeeded', finalOutput: binding });
    expect((await h.readReview(binding.reviewId))?.rounds[0]).toMatchObject({ state: 'completed' });
    expect(writes).toEqual([expect.objectContaining({ reviewId: 'review', commentId: 'finding', expectedServerRevision: 1,
      disposition: 'suggest_ignore', reason })]);
    expect(h.notifications).toEqual([]);
    expect(h.launches.filter(({ request }) => request.intent === 'review')).toHaveLength(1);
    expect(h.sessionTargets).toEqual(['origin']);
    expect(h.pendingVerification.get('origin')).toEqual({ reviewId: binding.reviewId, verify: true });
    expect(h.aggregateReads).toEqual(['review']);
    expect(h.commentReads).toEqual([{ actionId: 'reviews.comments.list' }]);
    expect(h.events).not.toContain('check');
  });
  it('finishes executable coverage while a required human verdict remains visible without a Workflow hold', async () => {
    const principal = { kind: 'account' as const, accountId: 'account' };
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 }, reviewRequests: [
      { id: 'request', roundOrdinal: 1, principal, required: true, needsAccess: false },
    ] });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [{ kind: 'person', principal, required: true }],
      instructions: 'Please review these changes' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    await expect(h.run(composed.definition, composed.inputs)).resolves.toMatchObject({ state: 'succeeded', finalOutput: binding });
    expect(h.launches).toEqual([]);
    expect(h.sessionTargets).toEqual([]);
    expect(h.store.list().some(row => row.lifecycle === 'waiting_for_review')).toBe(false);
    expect(h.aggregateReads).toEqual([]);
    await expect(h.executeAction('review.get', { reviewId: binding.reviewId }, { surface: 'ui' })).resolves.toMatchObject({
      ok: true, result: { review: { state: 'completed' }, human: { requests: [{ required: true }],
        needsYou: { needsYou: true, requestedVerdict: true } } },
    });
  });
  it('materializes a selected model reviewer finding before reporting completed coverage', async () => {
    const writes: unknown[] = [];
    const comment = ReviewCommentV1Schema.parse({ v: 1, id: 'model-finding', accountId: 'account', reviewId: 'review',
      findingIdentity: 'b'.repeat(64), workspace: { machineId: 'machine', path: '/repo' }, sessionId: 'model-session',
      body: 'Unchecked input', bodyVersion: 1, edits: [], flags: {}, dispositions: {}, threadId: 'model-finding', transitions: [],
      anchor: { kind: 'line', filePath: 'a.ts', line: 1 }, snapshot: { kind: 'none', capturedAt: 1 },
      author: { kind: 'workflow', runId: 'builtin-run' }, state: 'proposed', serverRevision: 1, createdAt: 1, updatedAt: 1 });
    const h = harness({ freshSessionId: 'model-session', reviewCounts: () => ({ total: writes.length, needsDecision: writes.length }),
      session: () => ({ reviewOutcome: 'complete', summary: 'One defect', overviewMarkdown: 'One defect.',
        findings: [{ id: 'input', title: 'Unchecked input', summary: 'Validate before reading.', severity: 'high',
          category: 'correctness', filePath: 'a.ts', startLine: 1 }], questions: [], assumptions: [] }),
      commentWrite: async (actionId, input) => {
        expect(actionId).toBe('reviews.comments.create');
        writes.push(input);
        return { comment };
      },
    });
    const reviewInput = ReviewStartInputSchema.parse({ instructions: 'Review without changing code', reviewers: [{ kind: 'model',
      launch: { executionTarget: { serverId: 'home', machineId: 'machine' }, directory: { kind: 'path', path: '/repo' }, agentTarget, permissionMode: 'yolo' } }] });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const run = await h.run(composed.definition, composed.inputs);
    expect(run, JSON.stringify(h.store.list())).toMatchObject({ state: 'succeeded', finalOutput: binding });
    expect((await h.readReview(binding.reviewId))?.rounds[0]?.state).toBe('completed');
    expect(writes).toEqual([expect.objectContaining({ reviewId: 'review', sessionId: 'model-session',
      appearance: expect.objectContaining({ roundOrdinal: 1, reviewerId: 'step-1-reviewer-1', machineId: 'machine' }) })]);
    expect(h.launches).toEqual([]);
    expect(h.sessionTargets).toEqual(['model-session']);
    expect(h.aggregateReads).toEqual([]);
  });
  it.each([
    { ending: 'after stopping only its existing Session reviewer', stop: 'session' },
    { ending: 'after stopping only its newly launched Agent reviewer', stop: 'model' },
  ] as const)('reopens a partial Review $ending', async ({ stop }) => {
    const interruptedReviewerStarted = Promise.withResolvers<void>();
    const survivorStarted = Promise.withResolvers<void>();
    const stopReviewer = Promise.withResolvers<void>();
    const finishSurvivor = Promise.withResolvers<void>();
    const savedComments: ReviewCommentV1[] = [];
    const h = harness({
      ...(stop === 'model' ? { freshSessionId: 'stopped-reviewer' } : {}),
      reviewCounts: () => ({ total: savedComments.length, needsDecision: savedComments.length }),
      comments: () => savedComments,
      reply: sessionId => sessionId === 'stopped-reviewer' ? { kind: 'cancelled' }
        : { kind: 'answer', result: { sessionId, messageId: 'finding-reply' } },
      session: async reviewerId => {
        if (reviewerId === 'step-1-reviewer-1') {
          interruptedReviewerStarted.resolve();
          await stopReviewer.promise;
        } else {
          survivorStarted.resolve();
          await finishSurvivor.promise;
        }
        return { reviewOutcome: 'complete', summary: 'One defect', overviewMarkdown: 'One defect.',
          findings: [{ id: 'input', title: 'Unchecked input', summary: 'Validate before reading.', severity: 'high',
            category: 'correctness', filePath: 'a.ts', startLine: 1 }], questions: [], assumptions: [] };
      },
      commentWrite: async (actionId, input) => {
        expect(actionId).toBe('reviews.comments.create');
        const request = ReviewCommentCreateRequestV1Schema.parse(input);
        expect(request).toMatchObject({ reviewId: 'review', sessionId: 'reporting-reviewer',
          appearance: { roundOrdinal: 1, reviewerId: 'step-1-reviewer-2' } });
        const comment = ReviewCommentV1Schema.parse({ v: 1, id: 'surviving-finding', accountId: 'account', reviewId: 'review',
          sessionId: 'reporting-reviewer', findingIdentity: 'b'.repeat(64), workspace: { machineId: 'machine', path: '/repo' },
          body: request.body, bodyVersion: 1, edits: [], flags: {}, dispositions: {}, threadId: 'surviving-finding', transitions: [],
          anchor: { kind: 'line', filePath: 'a.ts', line: 1 }, snapshot: { kind: 'none', capturedAt: 1 },
          author: { kind: 'workflow', runId: 'builtin-run' }, state: 'proposed', serverRevision: 1, createdAt: 1, updatedAt: 1 });
        savedComments.push(comment);
        return { comment };
      },
    });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [
      stop === 'model'
        ? { kind: 'model', launch: { executionTarget: { serverId: 'home', machineId: 'machine' },
          directory: { kind: 'path', path: '/repo' }, agentTarget, permissionMode: 'yolo' } }
        : { kind: 'session', session: { serverId: 'home', sessionId: 'stopped-reviewer' } },
      { kind: 'session', session: { serverId: 'home', sessionId: 'reporting-reviewer' } },
    ], instructions: 'Review independently' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const run = h.run(composed.definition, composed.inputs);
    try {
      const bothStarted = Promise.all([interruptedReviewerStarted.promise, survivorStarted.promise]).then(() => true);
      expect(await Promise.race([bothStarted, run.then(() => false)])).toBe(true);
      stopReviewer.resolve();
      await vi.waitFor(() => expect(h.store.list().find(row => row.blockId === 'step-1-reviewer-1'))
        .toMatchObject({ lifecycle: 'completed' }));
    } finally {
      // The native turn observer reports cancellation after the individual reviewer stops.
      stopReviewer.resolve();
      finishSurvivor.resolve();
    }
    expect(await run).toMatchObject({ state: 'succeeded', finalOutput: binding });
    const reopened = (await h.readReview(binding.reviewId))?.rounds[0];
    expect(reopened).toMatchObject({ state: 'partial', reviewerOutcomes: [
      { reviewerId: 'step-1-reviewer-1', outcome: 'cancelled', reason: { run: 'cancelled' } },
      { reviewerId: 'step-1-reviewer-2', outcome: 'completed' },
    ] });
    expect(reopened?.reviewerOutcomes?.[0]?.reason).not.toHaveProperty('errorCode');
    await expect(h.executeAction('review.get', { reviewId: binding.reviewId }, { surface: 'ui' })).resolves.toMatchObject({
      ok: true, result: { review: { state: 'partial', counts: { total: 1 } } },
    });
    await expect(h.executeAction('reviews.comments.list', { reviewId: binding.reviewId }, { surface: 'ui' })).resolves.toMatchObject({
      ok: true, result: { items: [{ id: 'surviving-finding', body: expect.stringContaining('Validate before reading.'),
        sessionId: 'reporting-reviewer' }] },
    });
  });
  it('skips Fix when every reviewer stops despite a retained accepted finding', async () => {
    const acceptedFinding = ReviewCommentV1Schema.parse({ v: 1, id: 'accepted', accountId: 'account', reviewId: 'review',
      findingIdentity: 'a'.repeat(64),
      workspace: { machineId: 'machine', path: '/repo' }, body: 'Accepted defect from the previous round', bodyVersion: 1,
      edits: [], flags: {}, dispositions: {}, threadId: 'accepted', transitions: [],
      anchor: { kind: 'file', filePath: 'a.ts' }, snapshot: { kind: 'none', capturedAt: 1 },
      author: { kind: 'workflow', runId: 'previous-run' }, state: 'open', reviewTriageStatus: 'accept',
      serverRevision: 3, createdAt: 1, updatedAt: 1 });
    const h = harness({
      reviewCounts: { total: 1, needsDecision: 0 }, comments: () => [acceptedFinding],
      reply: () => ({ kind: 'cancelled' }),
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
        approvalWaivedSurfaces: { 'review.apply': ['agent'], 'session.message.send': ['agent'] } }),
    });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [
      { kind: 'session', session: { serverId: 'home', sessionId: 'first-reviewer' } },
      { kind: 'session', session: { serverId: 'home', sessionId: 'second-reviewer' } },
    ], sessionId: 'origin', instructions: 'Check the previous round', then: 'fix' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    expect(await h.run(composed.definition, composed.inputs)).toMatchObject({ state: 'succeeded',
      finalOutput: { review: { state: 'cancelled', counts: { total: 1, needsDecision: 0 } } } });
    expect((await h.readReview(binding.reviewId))?.rounds[0]?.state).toBe('cancelled');
    expect(h.sentMessages).toEqual([]);
  });
  it('returns the current human verdict from the canonical aggregate without another review pass', async () => {
    const principal = { kind: 'account' as const, accountId: 'account' };
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 }, reviewRequests: [
      { id: 'request', roundOrdinal: 1, principal, required: true, needsAccess: false },
    ], reviewVerdicts: [{ accountId: 'account', roundOrdinal: 1, verdict: 'request_changes', submittedAt: 2, revision: 1 }] });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [{ kind: 'person', principal, required: true }],
      instructions: 'Please review these changes' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    await expect(h.run(composed.definition, composed.inputs)).resolves.toMatchObject({ state: 'succeeded', finalOutput: binding });
    expect(h.launches).toEqual([]);
    expect(h.aggregateReads).toEqual([]);
    await expect(h.executeAction('review.get', { reviewId: binding.reviewId }, { surface: 'ui' })).resolves.toMatchObject({
      ok: true, result: { review: { state: 'completed' }, human: { verdicts: [{ verdict: 'request_changes', revision: 1 }],
        needsYou: { needsYou: false, requestedVerdict: false } } },
    });
    expect(h.events).not.toContain('check');
  });
  it('retains a failed Session reviewer cause beside a successful engine reviewer', async () => {
    const h = harness({ reviewCounts: { total: 0, needsDecision: 0 },
      reply: () => ({ kind: 'failed', runtimeIssueV1: { v: 1, scope: 'primary_session', status: 'failed',
        source: 'agent_session_error', occurredAt: 1, code: 'agent_cli_not_ready',
        failureCause: { phase: 'client_start', failureReason: 'unknown', code: 'agent_cli_not_ready', retryable: false } } }) });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [
      { kind: 'session', session: { serverId: 'home', sessionId: 'selected-reviewer' } },
      { kind: 'engine', engineId: engine },
    ], instructions: 'Review independently' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    expect(await h.run(composed.definition, composed.inputs)).toMatchObject({ state: 'succeeded', finalOutput: binding });
    expect((await h.readReview(binding.reviewId))?.rounds[0]).toMatchObject({ state: 'partial', reviewerOutcomes: [
      { reviewerId: 'step-1-reviewer-1', outcome: 'failed', reason: { errorCode: 'session_input_failed',
        runtimeIssue: { source: 'agent_session_error', code: 'agent_cli_not_ready' } } },
      { reviewerId: 'step-1-reviewer-2', outcome: 'completed' },
    ] });
  });
  it.each([false, true])('sends one explicit Fix request from persisted acceptance (one reviewer refused: %s)', async (reviewerRefused) => {
    const comment = ReviewCommentV1Schema.parse({ v: 1, id: 'accepted', accountId: 'account', reviewId: 'review',
      findingIdentity: 'a'.repeat(64),
      workspace: { machineId: 'machine', path: '/repo' }, body: 'Accepted defect', bodyVersion: 1,
      edits: [], flags: {}, dispositions: {}, threadId: 'accepted', transitions: [],
      anchor: { kind: 'file', filePath: 'a.ts' }, snapshot: { kind: 'none', capturedAt: 1 },
      author: { kind: 'workflow', runId: 'builtin-run' }, state: 'open', reviewTriageStatus: 'accept',
      serverRevision: 3, createdAt: 1, updatedAt: 1 });
    const h = harness({ requireReviewWorkflowReadProof: true, ...(reviewerRefused ? { reviewerProvisioningRefusal: 'first' } : {}),
      reviewCounts: { total: 1, needsDecision: 0 }, comments: () => [comment],
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
        approvalWaivedSurfaces: { 'review.apply': ['agent'], 'session.message.send': ['agent'] } }) });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [{ kind: 'engine', engineId: engine },
      ...(reviewerRefused ? [{ kind: 'engine', engineId: otherEngine }] : [])],
      sessionId: 'origin', instructions: 'Review once', then: 'fix' });
    const binding = await h.admitReview(reviewInput);
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, binding);
    const run = await h.run(composed.definition, composed.inputs);
    expect(run, JSON.stringify(h.store.list())).toMatchObject({ state: 'succeeded',
      finalOutput: { review: { state: reviewerRefused ? 'partial' : 'completed', counts: { total: 1, needsDecision: 0 } } } });
    if (reviewerRefused) expect((await h.readReview(binding.reviewId))?.rounds[0]?.reviewerOutcomes).toMatchObject([
      { reviewerId: 'step-1-reviewer-1', outcome: 'failed', reason: { run: 'launch_failed', errorCode: 'connected_service_run_materialization_blocked' } },
      { reviewerId: 'step-1-reviewer-2', outcome: 'completed' },
    ]);
    expect(h.sentMessages).toEqual([{ sessionId: 'origin', message: expect.stringContaining('Accepted defect') }]);
    // The Session that fixes may edit; a Session its person keeps read-only refuses the message instead.
    expect(h.sentPermissions).toEqual(['default']);
    const settleFix = (currentSessionPermissionCeiling: string) => settleSessionInputRequestV2({ currentSessionPermissionCeiling,
      inputAdmissionReceipt: { v: 1, issuer: 'authenticatedMachine' },
      request: SessionInputRequestV2Schema.parse({ v: 2, producer: 'workflow', caller: { kind: 'host' },
        workflow: { purpose: 'invocation', runId: 'builtin-run', invocationRecordId: 'fix' },
        permission: { requestedPermissionCeiling: h.sentPermissions[0] } }) }).permission.admittedPermissionCeiling;
    expect(settleFix('default')).toBe('default');
    expect(() => settleFix('read-only')).toThrow('permission_escalation_denied');
    expect(h.launches.filter(({ request }) => request.intent === 'review').map(({ request }) => request.permissionMode))
      .toEqual(reviewerRefused ? ['read_only', 'read_only'] : ['read_only']);
    expect(h.launches.filter(({ request }) => request.intent === 'review')).toHaveLength(reviewerRefused ? 2 : 1);
    expect(h.commentReads).toEqual([{ actionId: 'reviews.comments.list' }]);
    expect(h.aggregateReads).toEqual(['review']);
    expect(h.events).not.toContain('check');
  });
  it('fails the Fix and its Run with the refusal of the Session', async () => {
    const comment = ReviewCommentV1Schema.parse({ v: 1, id: 'accepted', accountId: 'account', reviewId: 'review',
      findingIdentity: 'a'.repeat(64),
      workspace: { machineId: 'machine', path: '/repo' }, body: 'Accepted defect', bodyVersion: 1,
      edits: [], flags: {}, dispositions: {}, threadId: 'accepted', transitions: [],
      anchor: { kind: 'file', filePath: 'a.ts' }, snapshot: { kind: 'none', capturedAt: 1 },
      author: { kind: 'workflow', runId: 'builtin-run' }, state: 'open', reviewTriageStatus: 'accept',
      serverRevision: 3, createdAt: 1, updatedAt: 1 });
    const messageRefusal = 'session_input_permission_ceiling_rejected';
    const h = harness({ messageRefusal, reviewCounts: { total: 1, needsDecision: 0 }, comments: () => [comment],
      actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
        approvalWaivedSurfaces: { 'review.apply': ['agent'], 'session.message.send': ['agent'] } }) });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [{ kind: 'engine', engineId: engine }],
      sessionId: 'origin', instructions: 'Review once', then: 'fix' });
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, await h.admitReview(reviewInput));
    expect(await h.run(composed.definition, composed.inputs)).toMatchObject({ state: 'interrupted', reason: messageRefusal });
    expect(h.sentMessages).toHaveLength(1);
    expect(h.store.list().find(row => row.blockId === 'fix')).toMatchObject({ lifecycle: 'failed',
      reason: messageRefusal });
  });
  it.each(['undecided', 'ignored'] as const)('asks before Fix only while a finding is left to fix (%s)', async (decision) => {
    const comment = ReviewCommentV1Schema.parse({ v: 1, id: 'nit', accountId: 'account', reviewId: 'review',
      findingIdentity: 'a'.repeat(64),
      workspace: { machineId: 'machine', path: '/repo' }, body: 'Rename the helper', bodyVersion: 1,
      edits: [], flags: {}, dispositions: {}, threadId: 'nit', transitions: [],
      anchor: { kind: 'file', filePath: 'a.ts' }, snapshot: { kind: 'none', capturedAt: 1 },
      author: { kind: 'workflow', runId: 'builtin-run' }, state: 'open',
      ...(decision === 'ignored' ? { reviewTriageStatus: 'reject' } : {}),
      serverRevision: 3, createdAt: 1, updatedAt: 1 });
    const h = harness({ reviewCounts: { total: 1, needsDecision: decision === 'undecided' ? 1 : 0 }, comments: () => [comment] });
    const reviewInput = ReviewStartInputSchema.parse({ reviewers: [{ kind: 'engine', engineId: engine }],
      sessionId: 'origin', instructions: 'Review once', then: 'fix' });
    const composed = reviewComposition.buildReviewStepsWorkflowV1(reviewInput, await h.admitReview(reviewInput));
    // This harness has nobody to ask, so a Fix that asks fails at its question.
    const run = h.run(composed.definition, composed.inputs);
    if (decision === 'ignored') await expect(run).resolves.toMatchObject({ state: 'succeeded' });
    else await expect(run).rejects.toThrow('"blockId":"fix","reason":"approvals_not_supported"');
    expect(h.sentMessages).toEqual([]);
  });
  it('runs admitted Review on its Machine and verifies in the selected reviewSession', async () => {
    const h = harness({ checks: [{ verdict: 'continue' }, { verdict: 'converged' }], session: (id) => {
      expect(id).toBe('verify'); return 'verified';
    } });
    expect(await h.run(historicalReview(), {
      reviewers: engineReviewers([engine]), reviewSession: { serverId: 'home', sessionId: 'review-target' },
    })).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'stop_condition', arm: 0 } });
    // c3fdd1c57c1 keeps Workflow Review on the admitted Machine while the
    // accepted Session binding remains its scope and verification destination.
    const reviews = h.launches.filter(({ request }) => request.intent === 'review');
    expect(reviews, JSON.stringify(h.store.list())).toHaveLength(2);
    for (const review of reviews) expect(review).toMatchObject({ sessionId: null,
      options: { targetMachineId: 'machine', workflowScope: { sessions: [{ serverId: 'home', sessionId: 'review-target' }] } },
    });
    expect(h.reviewReads).toEqual([]);
    expect(h.sessionTargets).toEqual(['review-target']);
  });
  it('resolves the admitted reviewSession once through comment transport', async () => {
    let accessObservations = 0;
    const h = harness({ reviewSessionAccess: observation => {
      accessObservations = observation;
      return observation === 1;
    } });
    const definition: WorkflowDefinitionV1 = { version: 1, defaults: {},
      inputs: [{ name: 'reviewSession', valueType: 'json', required: true, inputType: { hostType: 'session' } }],
      blocks: [{ kind: 'action', id: 'read', actionId: 'reviews.comments.list',
        input: { sessionId: { kind: 'input', name: 'reviewSession', path: ['sessionId'] } } }] };
    await expect(h.run(definition, { reviewSession: { serverId: 'home', sessionId: 'review-target' } }))
      .resolves.toMatchObject({ state: 'succeeded' });
    expect(h.launches).toEqual([]);
    expect(h.reviewReads).toEqual(['review-target']);
    expect(h.sessionTargets).toEqual([]);
    expect(accessObservations).toBe(1);
  });
  it.each(['raw', 'fenced'])('checks first with %s Judge output, continues only from round two, completes the origin goal, and returns its recorded stop arm', async (encoding) => {
    const h = harness({ checks: [{ verdict: 'progress' }, { verdict: 'done' }],
      rawAgentOutput: (value) => encoding === 'fenced' ? `\`\`\`json\n${JSON.stringify(value)}\n\`\`\`` : JSON.stringify(value) });
    expect(await h.run(builtin('keep-going'))).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'stop_condition', arm: 0 } });
    expect(h.events).toEqual(['check', 'continue', 'check']);
    expect(h.goals).toEqual([{ sessionId: 'origin', status: 'complete' }]);
  });
  it('lets the independent Keep Going checker verify the recent turn before completing the goal', async () => {
    const evidence = 'The session replied LOOKS3-READY as requested.';
    const checkerPrompts: string[] = [];
    const h = harness({
      checks: [{ verdict: 'done' }],
      recentSessionTurn: evidence,
      observeNativeStart: async (_sessionId, request) => {
        if (typeof request.instructions === 'string' && request.instructions.includes('Before this goal')) {
          checkerPrompts.push(request.instructions);
        }
      },
    });
    const run = await h.run(builtin('keep-going'), { secondOpinion: true });
    expect(checkerPrompts).toEqual([expect.stringContaining(evidence)]);
    expect(run).toMatchObject({
      state: 'succeeded', finalOutput: { kind: 'stop_condition', arm: 0 },
    });
    expect(h.events).toContain('second-opinion');
    expect(h.goals).toEqual([{ sessionId: 'origin', status: 'complete' }]);
  });
  it.each(['disagree', 'uncertain'] as const)('notifies without completing or parking on second-opinion %s', async (opinion) => {
    const h = harness({ checks: [{ verdict: 'done' }], opinion });
    expect(await h.run(builtin('keep-going'), { secondOpinion: true })).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'stop_condition', arm: 0 } });
    expect(h.goals).toEqual([]); expect(h.notifications).toHaveLength(1);
    expect(h.store.list().some((row) => row.lifecycle === 'waiting_for_review')).toBe(false);
  });
  it.each([
    { checks: [{ verdict: 'progress' }], usage: 10, budget: 10, arm: 1 },
    { checks: [{ verdict: 'no_progress' }, { verdict: 'no_progress' }], arm: 2 },
  ])('stops without goal writes on budget or trailing strikes $arm', async ({ arm, ...fixtures }) => {
    const h = harness(fixtures);
    expect(await h.run(builtin('keep-going'), { strikes: 2 })).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'stop_condition', arm } });
    expect(h.goals).toEqual([]);
  });
  it('resets trailing strikes on progress and honors a non-default round cap', async () => {
    const h = harness({ checks: [{ verdict: 'no_progress' }, { verdict: 'progress' }, { verdict: 'no_progress' }] });
    expect(await h.run(builtin('keep-going'), { strikes: 2, maxRounds: 3 })).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'exhausted', rounds: 3 } });
    expect(h.goals).toEqual([]);
  });
  it('runs default Review without missing Judge results and verifies before the second panel', async () => {
    let comments = [ReviewCommentV1Schema.parse({ v: 1, id: 'finding-1', accountId: 'account', projectId: 'project',
      sessionId: 'origin', anchor: { kind: 'line', filePath: 'a.ts', line: 1 }, snapshot: { kind: 'none', capturedAt: 1 },
      body: 'A material finding', bodyVersion: 1, edits: [], author: { kind: 'workflow', runId: 'builtin-run' },
      state: 'open', flags: {}, dispositions: {}, threadId: 'finding-1', transitions: [], createdAt: 1, updatedAt: 1, serverRevision: 1 })];
    const h = harness({ comments: () => comments, checks: [{ verdict: 'continue' }, { verdict: 'converged' }], session: (id, input) => {
      expect(id).toBe('verify');
      expect(input.values).toHaveLength(1); expect(JSON.stringify(input.values)).toContain('finding-1');
      comments = []; return 'verified and fixed';
    } });
    expect(await h.run(historicalReview(), { reviewers: engineReviewers([engine, otherEngine]) })).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'stop_condition', arm: 0 } });
    expect(h.events).not.toContain('judge');
    expect(h.events.indexOf('verify')).toBeGreaterThan(h.events.indexOf('check'));
    expect(h.events.slice(h.events.indexOf('verify') + 1).filter((event) => event === 'review')).toHaveLength(2);
    expect(h.launches.filter(({ request }) => request.intent === 'review').every(({ request, sessionId }) =>
      sessionId === null && request.instructions === 'Review the changes made in this session.')).toBe(true);
    expect(String(h.launches.find(({ request }) => request.intent === 'agent')?.request.instructions)).toContain('A material finding');
  });
  it.each([{ engines: ['codex'] }, { engines: [engine, otherEngine] }])('supplies the complete requested engine set to Check for a zero-finding panel: $engines', async ({ engines }) => {
    const h = harness();
    const reviewers = engineReviewers(engines);
    await h.run(historicalReview(), { reviewers, maxRounds: 1 });
    const check = h.store.list().find(row => row.blockId === 'check');
    // READY227 supplied completed/materialized outcomes and no commentIds,
    // but omitted the requested engines, so Check could not establish coverage.
    expect(check?.input?.input).toContainEqual(reviewers);
    expect(check?.input?.input).toContainEqual(expect.arrayContaining(engines.map(() => expect.objectContaining({
      status: 'completed', results: { review: expect.objectContaining({ commentIds: [],
        perEngineOutcome: [expect.objectContaining({ key: reviewReviewerIdForSelectionV1(0), outcome: 'completed', materialization: { kind: 'complete' } })],
      }) },
    }))));
  });
  it('reports once without fixing or another panel, with Judge off', async () => {
    const h = harness({ checks: [{ verdict: 'continue' }], session: (id, input) => {
      expect(id).toBe('report');
      expect(input.values).toHaveLength(1); return 'verified only';
    } });
    expect(await h.run(historicalReview(), { reviewers: engineReviewers([engine, otherEngine]), apply: 'report' })).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'stop_condition', arm: 1 } });
    expect(h.events.filter((event) => event === 'review')).toHaveLength(2); expect(h.events).not.toContain('verify');
  });
  it('notifies after non-convergence without parking or leaving the next run blocked', async () => {
    const h = harness({ checks: [{ verdict: 'continue' }] });
    expect(await h.run(historicalReview(), { reviewers: engineReviewers([engine, otherEngine]), maxRounds: 1 })).toMatchObject({ state: 'succeeded', finalOutput: { kind: 'exhausted', rounds: 1 } });
    expect(h.notifications).toHaveLength(1); expect(h.store.list().some((row) => row.lifecycle === 'waiting_for_review')).toBe(false);
  });
  it('retains a failed reviewer as check evidence rather than losing the round', async () => {
    const h = harness({ checks: [{ verdict: 'continue' }], reviewerFailureCode: 'native_review_failed' });
    expect(await h.run(historicalReview(), { reviewers: engineReviewers([engine, otherEngine]), maxRounds: 1 }))
      .toMatchObject({ state: 'succeeded', finalOutput: { kind: 'exhausted', rounds: 1 } });
    expect(String(h.launches.find(({ request }) => request.intent === 'agent')?.request.instructions)).toContain('native_review_failed');
    expect(h.notifications).toHaveLength(1);
  });
  it('collects a reviewer that provably launched no run while preserving its successful sibling', async () => {
    const h = harness({ checks: [{ verdict: 'continue' }], reviewLaunchFailureAgentId: agentTarget.identity.localId });
    expect(await h.run(historicalReview(), { reviewers: engineReviewers([engine, otherEngine]), maxRounds: 1 }))
      .toMatchObject({ state: 'succeeded', finalOutput: { kind: 'exhausted', rounds: 1 } });
    expect(h.store.list().map(({ blockKind, lifecycle, reason }) => ({ blockKind, lifecycle, reason })))
      .toContainEqual({ blockKind: 'action', lifecycle: 'failed', reason: 'execution_run_target_unavailable' });
    const reviewLaunches = h.launches.filter(({ request }) => request.intent === 'review');
    expect(reviewLaunches).toHaveLength(1);
    expect(areSameAgentRoutingIdentity(
      readBackendTargetRefV2(reviewLaunches[0].request.backendTarget).backendId,
      otherAgentTarget.identity.localId,
    )).toBe(true);
    expect(h.notifications).toHaveLength(1);
  });
  it.each([
    { verdict: 'dismiss', project: true }, { verdict: 'dismiss', project: false },
    { verdict: 'uphold', project: true }, { verdict: 'uphold', project: false },
  ] as const)('applies $verdict through the canonical scoped CAS Action (project: $project)', async ({ verdict, project }) => {
    const scope: Record<string, JsonValue> = project ? { projectId: 'project' } : { workspace: { machineId: 'machine', path: '/repo' } };
    let comment = ReviewCommentV1Schema.parse({ v: 1, id: 'finding-1', accountId: 'account', ...scope,
      sessionId: 'origin', anchor: { kind: 'line', filePath: 'a.ts', line: 1 }, snapshot: { kind: 'none', capturedAt: 1 },
      body: 'A disputed finding', bodyVersion: 1, edits: [], author: { kind: 'workflow', runId: 'builtin-run' },
      state: 'open', flags: { disputed: true }, dispositions: {}, threadId: 'finding-1', transitions: [],
      createdAt: 1, updatedAt: 1, serverRevision: 2 });
    const writes: unknown[] = [];
    const h = harness({ actionsSettings: allowedCommentActions, comments: () => [comment], judgeVerdicts: [{ commentId: comment.id, verdict,
      reason: 'Concrete evidence', expectedServerRevision: comment.serverRevision, expectedState: comment.state,
      clientMutationId: 'judge-finding-1-r2', ...scope,
      ...(verdict === 'dismiss' && project ? { evidence: [{ kind: 'reasoning', message: 'Proof' }] } : {}) }],
      checks: [{ verdict: verdict === 'dismiss' ? 'converged' : 'continue' }],
      commentWrite: async (actionId, input) => {
        writes.push(input);
        expect(actionId).toBe(verdict === 'dismiss' ? 'reviews.comments.transition' : 'reviews.comments.setDisposition');
        comment = { ...comment, serverRevision: 3, ...(verdict === 'dismiss' ? { state: 'dismissed' as const }
          : { dispositions: { 'workflow:builtin-run': 'blocking' as const } }) };
        return { comment };
      },
    });
    const retained = await accepted(historicalReview(), { reviewers: engineReviewers([engine]), useJudge: true, maxRounds: 1 });
    expect(await h.runAccepted(retained)).toMatchObject({ state: 'succeeded' });
    expect(writes).toEqual([expect.objectContaining({ ...scope, commentId: 'finding-1', expectedServerRevision: 2,
      clientMutationId: 'judge-finding-1-r2', ...(verdict === 'dismiss' ? { expectedState: 'open', toState: 'dismissed', reason: 'Concrete evidence',
        ...(project ? { evidence: [{ kind: 'reasoning', message: 'Proof' }] } : {}) }
        : { disposition: 'blocking' }) })]);
    const check = h.launches.find(({ request }) => typeof request.instructions === 'string' && request.instructions.includes('Check convergence'));
    expect(String(check?.request.instructions)).toContain(verdict === 'dismiss' ? 'dismissed' : 'blocking');
  });
  it('keeps a rejected CAS verdict unresolved and reaches the persisted convergence check', async () => {
    const comment = ReviewCommentV1Schema.parse({ v: 1, id: 'finding-1', accountId: 'account', projectId: 'project',
      sessionId: 'origin', anchor: { kind: 'line', filePath: 'a.ts', line: 1 }, snapshot: { kind: 'none', capturedAt: 1 },
      body: 'Unresolved after concurrent edit', bodyVersion: 1, edits: [], author: { kind: 'workflow', runId: 'builtin-run' },
      state: 'open', flags: { disputed: true }, dispositions: {}, threadId: 'finding-1', transitions: [],
      createdAt: 1, updatedAt: 1, serverRevision: 3 });
    const h = harness({ actionsSettings: allowedCommentActions, judgeVerdicts: [{ commentId: 'finding-1', verdict: 'dismiss', reason: 'Evidence',
      expectedServerRevision: 2, expectedState: 'open', clientMutationId: 'judge-r2', projectId: 'project' }],
      comments: () => [comment], checks: [{ verdict: 'continue' }],
      commentWrite: async () => ({ ok: false, errorCode: 'review_comment_conflict', error: 'review_comment_conflict' }),
    });
    await expect(h.run(historicalReview(), { reviewers: engineReviewers([engine]), useJudge: true, maxRounds: 1 }))
      .resolves.toMatchObject({ state: 'succeeded', completedWithFailures: true, finalOutput: { kind: 'exhausted', rounds: 1 } });
    expect(h.events).toContain('check');
    const check = h.launches.find(({ request }) => typeof request.instructions === 'string' && request.instructions.includes('Check convergence'));
    expect(String(check?.request.instructions)).toContain('Unresolved after concurrent edit');
    expect(comment.state).toBe('open');
    expect(h.store.list().find((row) => row.blockId === 'dismiss-project'))
      .toMatchObject({ lifecycle: 'failed', reason: 'review_comment_conflict' });
    expect(h.notifications).toHaveLength(1);
  });
  it.each([false, true])('reads only current panel findings amid retained session history (Judge: %s)', async (useJudge) => {
    const comments = Array.from({ length: 54 }, (_, index) => ReviewCommentV1Schema.parse({ v: 1,
      id: `finding-${index}`, accountId: 'account', projectId: 'project', sessionId: 'origin',
      anchor: { kind: 'line', filePath: 'a.ts', line: index + 1 }, snapshot: { kind: 'none', capturedAt: 1 },
      body: `Persisted finding body [${index}]`, bodyVersion: 1, edits: [], author: { kind: 'workflow', runId: index < 51 ? 'other-run' : 'builtin-run' },
      state: 'resolved', flags: {}, dispositions: {}, threadId: `finding-${index}`, transitions: [],
      createdAt: 1, updatedAt: 1, serverRevision: 1 }));
    const current = comments.slice(-3);
    const unrelated = comments.slice(0, -3);
    const h = harness({ comments: () => comments, panelCommentIds: current.map((comment) => comment.id) });
    await expect(h.run(historicalReview(), { reviewers: engineReviewers([engine]), maxRounds: 1, useJudge }))
      .resolves.toMatchObject({ state: 'succeeded', finalOutput: { kind: 'stop_condition', arm: 0 } });
    const check = h.launches.find(({ request }) => typeof request.instructions === 'string' && request.instructions.includes('Check convergence'));
    for (const comment of current) expect(String(check?.request.instructions)).toContain(comment.body);
    for (const comment of unrelated) expect(String(check?.request.instructions)).not.toContain(comment.body);
    expect(h.commentReads).toHaveLength(current.length * (useJudge ? 2 : 1));
    expect(h.commentReads.every((read) => read.actionId === 'reviews.comments.get' && current.some((comment) => comment.id === read.commentId))).toBe(true);
    const judge = h.launches.find(({ request }) => typeof request.instructions === 'string' && request.instructions.includes('Rule only on disputed'));
    if (useJudge) {
      for (const comment of current) expect(String(judge?.request.instructions)).toContain(comment.body);
      for (const comment of unrelated) expect(String(judge?.request.instructions)).not.toContain(comment.body);
    } else expect(judge).toBeUndefined();
  });
  it('keeps a missing panel comment as persisted convergence failure evidence', async () => {
    const h = harness({ panelCommentIds: ['missing-finding'], checks: [{ verdict: 'continue' }] });
    await expect(h.run(historicalReview(), { reviewers: engineReviewers([engine]), maxRounds: 1 }))
      .resolves.toMatchObject({ state: 'succeeded', completedWithFailures: true, finalOutput: { kind: 'exhausted', rounds: 1 } });
    const check = h.launches.find(({ request }) => typeof request.instructions === 'string' && request.instructions.includes('Check convergence'));
    expect(String(check?.request.instructions)).toContain('review_comment_not_found');
    expect(h.notifications).toHaveLength(1);
  });
  it('refuses an undeclared apply mode before launching any reviewer or verification turn', async () => {
    const h = harness();
    await expect(h.run(historicalReview(), { reviewers: engineReviewers([engine]), apply: 'anything' })).rejects.toThrow('invalid_input');
    expect(h.launches).toEqual([]);
    expect(h.events).toEqual([]);
  });
  it.each(['uphold', 'dismiss'] as const)('keeps the person\'s own Ask first for Judge %s before the native mutation', async verdict => {
    // Starting the Run answers the default question (84270874eb2); an Ask the person set stays.
    const h = harness({ actionsSettings: askCommentActions, judgeVerdicts: [{ commentId: 'finding-1', verdict, reason: 'Evidence',
      expectedServerRevision: 2, expectedState: 'open', clientMutationId: 'judge-r2', projectId: 'project' }],
      checks: [{ verdict: 'continue' }],
      commentWrite: async () => { throw new Error('Unapproved comment mutation'); },
    });
    await expect(h.run(historicalReview(), { reviewers: engineReviewers([engine]), useJudge: true, maxRounds: 1 }))
      .resolves.toMatchObject({ state: 'succeeded', completedWithFailures: true, finalOutput: { kind: 'exhausted', rounds: 1 } });
    expect(h.events).not.toContain(verdict === 'uphold' ? 'reviews.comments.setDisposition' : 'reviews.comments.transition');
    expect(h.events).toContain('check');
    expect(h.store.list().find((row) => row.blockId === `${verdict}-project`))
      .toMatchObject({ lifecycle: 'failed', reason: 'approvals_not_supported' });
  });
  it.each([false, true])('plans with two detached engines and pauses synthesis (origin: %s)', async (origin) => {
    const h = harness();
    const result = await h.run(builtin('plan-with-a-panel'), { request: 'Plan it', engines: [engine, otherEngine] }, origin);
    expect(result, JSON.stringify({ result, events: h.events, rows: h.store.list().filter((row) => row.lifecycle === 'failed') })).toMatchObject({ state: 'waiting_for_review' });
    expect(h.launches.every(({ sessionId }) => sessionId === null)).toBe(true);
    const planners = h.launches.filter(({ request }) => String(request.instructions).includes('Draft a read-only plan'));
    expect(planners).toHaveLength(2);
    expect(planners.map(({ request }) => request)).toEqual(expect.arrayContaining([agentTarget, otherAgentTarget].map(target => expect.objectContaining({
      intent: 'agent', permissionMode: 'read_only', instructions: expect.stringContaining('Plan it'),
      backendTarget: target,
    }))));
    expect(planners.every(({ request }) => String(request.instructions).includes('Do not implement changes'))).toBe(true);
    expect(h.store.list().filter((row) => row.blockId === 'plan')).toHaveLength(2);
    for (const row of h.store.list().filter((row) => row.blockId === 'plan')) {
      expect(row).toMatchObject({ lifecycle: 'completed', result: 'native result', resultContract: { kind: 'text' } });
    }
    expect(h.launches.find(({ request }) => String(request.instructions).includes('Return a document explaining'))?.request.instructions)
      .toContain('native result');
    expect(h.store.list().find((row) => row.blockId === 'synthesis')).toMatchObject({ lifecycle: 'waiting_for_review',
      result: { document: 'A plan' }, resultContract: { kind: 'json' } });
  });
  it('plans with request alone and no manufactured Session or planner leaves', async () => {
    const h = harness();
    expect(await h.run(builtin('plan-with-a-panel'), { request: 'Plan it' }, false)).toMatchObject({ state: 'waiting_for_review' });
    expect(h.events).toEqual(['synthesis']); expect(h.launches[0]?.sessionId).toBeNull();
  });
  it('keeps the previous round context in the held Panel plan through ordinary input materialization', async () => {
    const h = harness();
    const previousRoundContext = { outcomes: [{ status: 'completed', answer: 'prior-plan-sentinel' },
      { status: 'failed', reason: 'previous planner unavailable' }] };
    expect(await h.run(builtin('plan-with-a-panel'), { request: 'Refine it', engines: [engine], previousRoundContext }, false))
      .toMatchObject({ state: 'waiting_for_review' });
    const plannerInstructions = h.launches.find(({ request }) => String(request.instructions).includes('Draft a read-only plan'))?.request.instructions;
    expect(plannerInstructions).toContain('Refine it');
    expect(plannerInstructions).toContain('prior-plan-sentinel');
    expect(plannerInstructions).toContain('previous planner unavailable');
    expect(h.launches.find(({ request }) => String(request.instructions).includes('Return a document explaining'))?.request.instructions)
      .toContain('prior-plan-sentinel');
    expect(h.launches.find(({ request }) => String(request.instructions).includes('Return a document explaining'))?.request.instructions)
      .toContain('previous planner unavailable');
    expect(h.store.list().find((row) => row.blockId === 'synthesis'))
      .toMatchObject({ lifecycle: 'waiting_for_review', result: { document: 'A plan' } });
  });
  it.each(['disagree', 'uncertain'] as const)('holds the PR effect on %s', async (opinion) => {
    const h = harness({ opinion });
    expect(await h.run(builtin('open-a-pull-request'), { base: 'main', title: 'PR' }, false)).toMatchObject({ state: 'waiting_for_review' });
    expect(h.events).toEqual(['second-opinion']);
  });
  it('opens a PR on agreement with the exact bound workspace and answers with its link', async () => {
    const h = harness({ opinion: 'agree', actionsSettings: allowedPrAction });
    expect(await h.run(builtin('open-a-pull-request'), { base: 'main', title: 'PR', body: 'Details' }, false))
      .toMatchObject({ state: 'succeeded', finalOutput: 'https://example.test/pr/1' });
    expect(h.scmRequests).toEqual([expect.objectContaining({ cwd: '/repo', base: 'main', title: 'PR', body: 'Details' })]);
  });
  it('repairs through Builder session turns and preserves the final check behind the Wait', async () => {
    const seed = getWorkflowStarterExamplesV1().find((item) => item.key === 'repair-until-it-passes');
    if (!seed) throw new Error('Missing repair seed');
    let checks = 0;
    const h = harness({ session: (id) => id === 'check' ? { passed: ++checks === 2, failures: checks === 2 ? '' : 'test failure' } : 'fix' });
    expect(await h.run(seed.definition, { request: 'Repair it', maxAttempts: 4 }, false)).toMatchObject({ state: 'waiting_for_review' });
    expect(h.events).toEqual(['fix', 'check', 'fix', 'check']);
    expect(h.store.list().filter((row) => row.blockId === 'check').map((row) => row.result)).toEqual([
      { passed: false, failures: 'test failure' }, { passed: true, failures: '' },
    ]);
  });
});
