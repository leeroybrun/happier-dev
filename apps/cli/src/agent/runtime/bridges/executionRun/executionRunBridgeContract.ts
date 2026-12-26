import type {
  ExecutionRunListRequest,
  ExecutionRunInputTurnV1,
  ExecutionRunPublicState,
  ExecutionRunResultContractV1,
  SessionInputCausalPermissionAuthorityV1,
} from '@happier-dev/protocol';
import type { ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { BackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';

export type ExecutionRunHostDisposeReason = Extract<
  import('@happier-dev/agent-session-host/runtimeTurnOperations').RuntimeTurnDisposeReason, 'session_closed' | 'host_shutdown'
>;

export type ExecutionRunObservedInputTurn = Readonly<{
  occurrenceId: string;
  turn: ExecutionRunInputTurnV1;
}>;

export type ExecutionRunHistoryDeleteResult =
  | Readonly<{ success: true }>
  | Readonly<{ ok: false; errorCode: 'session_absent' | 'session_active'; error: string }>;

import type {
  ExecutionRunActionParams,
  ExecutionRunActionResult,
  ExecutionRunManagerStartParams,
  ExecutionRunRequestedBy,
  ExecutionRunReviewRoundCustody,
  ExecutionRunStartResult,
  ExecutionRunState,
} from './executionRunTypes';
import type { ExecutionRunUserTranscriptDirective } from '@happier-dev/protocol';
import type { ExecutionRunEnsureFailureDetails } from './ensureExecutionRun';
import type { ExecutionRunParentSessionPermissionResponseTarget } from '@/agent/executionRuns/policy/executionRunPermissionInteractionPolicy';
import type { RuntimePermissionResponseOutcome } from './executionRunHostRuntime';
import type { ExecutionRunPermissionRequestStore } from './executionRunPermissionResponseTarget';
import type { stopExecutionRun } from './executionRunStop';
import type { RequesterWorkAttributionV1 } from '@happier-dev/protocol/machines/requesterWorkAttributionV1';
import type { ExecutionRunPermissionRespondInputSchema } from '@happier-dev/protocol/actions/specs/executionRuns';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';

import type { ExecutionRunGetResponse } from '@happier-dev/protocol/execution/runs/responseSchemas';

export type ExecutionRunIngressStartParams = Omit<ExecutionRunManagerStartParams, 'backendTarget'> &
  Partial<Pick<ExecutionRunManagerStartParams, 'backendTarget'>>
  & Readonly<{ /** Saved Secrets the Run's Preset names; the start adds them to its overlay. */ presetSecretReferences?: Readonly<Record<string, string>> }>;
type RequestedBy = Readonly<{ requestedBy: ExecutionRunRequestedBy }>;
export type ExecutionRunRequestedStartParams = Omit<ExecutionRunIngressStartParams, 'actionRequestAttributionV1'> & RequestedBy;
export type ExecutionRunStartCaller = Pick<ActionExecutorContext,
  'callerInputConstraints' | 'externalActionCredential' | 'admittedWorkflowStepStart'> & Readonly<{
    heldStartEnvironment?: import('@happier-dev/protocol/workflows/workflowRunSignInsV1').RunStartEnvironmentV1;
  }>;

type WithoutRunId<Input> = Input extends unknown ? Omit<Input, 'runId'> : never;
export type ExecutionRunPermissionCompletionInput = WithoutRunId<ReturnType<typeof ExecutionRunPermissionRespondInputSchema.parse>>;

export type ExecutionRunPermissionResponseBridgeResult =
  | Readonly<{ ok: true; delivery: RuntimePermissionResponseOutcome }>
  | Readonly<{
      ok: false;
      errorCode?: string;
      error?: string;
      delivery?: RuntimePermissionResponseOutcome;
    }>;

/**
 * Canonical live execution-run host-bridge surface. This is the concrete owner that superseded
 * the plan-only `AgentExecutionRunRuntimeBridge` noun.
 */
export interface ExecutionRunHostBridgeContract {
  waitForOutput(runId: string, observation: import('@happier-dev/protocol/reviews/reviewNarration').ExecutionRunOutputObservation, signal?: AbortSignal): Promise<void>;
  recoverRetainedRuns(): Promise<void>;
  get(runId: string): ExecutionRunState | null;
  getForRequest(runId: string, scopeSessionId: string | null, requester: RequesterWorkAttributionV1 | undefined, options?: Readonly<{
    refreshRetained?: boolean;
    /** A protected attached observation needs the Run's own Account. Null has no requester proof. */
    protectedObservationAccountId?: string | null;
  }>): Promise<ExecutionRunState | null>;
  deleteForRequest(runId: string, requester: RequesterWorkAttributionV1 | undefined): Promise<ExecutionRunHistoryDeleteResult>;
  hasAttachedRun(runId: string): boolean;
  projectPublicState(run: ExecutionRunState): ExecutionRunPublicState;
  projectDetachedQuestionOffers(run: ExecutionRunState, requestIds: readonly string[]): NonNullable<ExecutionRunGetResponse['questionOffers']>;
  getRunningCount(): number;
  getStructuredMeta(runId: string): { kind: string; payload: unknown } | null;
  projectReviewFindings(run: ExecutionRunState): Promise<import('@happier-dev/protocol/messages/structured/reviewFindingsV2').ReviewFindingsV2 | null>;
  getLatestToolResult(runId: string): unknown | null;
  waitForTerminal(runId: string, options?: Readonly<{ signal?: AbortSignal }>): Promise<void>;
  waitForRunStateChange(runId: string, signal?: AbortSignal): Promise<void>;
  waitForInputTurn(
    runId: string,
    localInputId: string,
    signal?: AbortSignal,
  ): Promise<ExecutionRunObservedInputTurn | Readonly<{ refusedCode: string }> | null>;
  rebindWorkflowInputPermissionRequestStore(runId: string, params: Readonly<{
    workflowRunId: string;
    localInputId: string;
    store: ExecutionRunPermissionRequestStore;
  }>): boolean;
  getPublic(runId: string): ExecutionRunPublicState | null;
  listPublic(): readonly ExecutionRunPublicState[];
  listPublicForRequest(
    request: ExecutionRunListRequest,
    scopeSessionId: string | null,
    requester?: RequesterWorkAttributionV1,
    /** A protected attached observation lists only the Runs of this Account. Null has no requester proof. */
    protectedObservationAccountId?: string | null,
  ): readonly ExecutionRunPublicState[] | null;
  getDepthByRunId(runId: string): number | null;
  getDepthByCallId(callId: string, scopeSessionId?: string | null): number | null;
  /** The parent's applied Agent, or its typed refusal, for a Run that inherits it. */
  readAppliedBackendTarget?(sessionId: string): Promise<Readonly<
    | { status: 'applied'; backendTarget: BackendTargetRefV2 }
    | { status: 'unavailable'; failureCause?: ActionFailureCauseV1 }
  >>;
  start(params: ExecutionRunRequestedStartParams, startCaller?: ExecutionRunStartCaller): Promise<ExecutionRunStartResult>;
  send(
    runId: string,
    params: RequestedBy & Readonly<{
      message: string;
      resume?: boolean;
      delivery?: unknown;
      localInputId?: string;
      actionRequestId?: string;
      resultContract?: ExecutionRunResultContractV1;
      structuredInput?: import('@happier-dev/protocol').HappierStructuredInputV1;
      causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
      effectiveCallerPermissionMode?: string;
      signal?: AbortSignal;
      /** State admitted for this call by the request scope reader. */
      admittedRun?: ExecutionRunState;
      /** Host-private exact-input interaction target; never an RPC field. */
      permissionRequestStore?: ExecutionRunPermissionRequestStore;
    }>,
  ): Promise<{ ok: boolean; errorCode?: string; error?: string; details?: ExecutionRunEnsureFailureDetails; failureCause?: ActionFailureCauseV1 }>;
  ensure(
    runId: string,
    params: Readonly<{ actionInvocation?: ExecutionRunState['actionInvocation']; executionAuthorization?: ExecutionRunState['executionAuthorization'];
      resume?: boolean; signal?: AbortSignal; causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
      /** State admitted for this call by the request scope reader. */
      admittedRun?: ExecutionRunState;
      projectLaunchContext?: import('@/agent/runtime/registry/engineRegistryTypes').ExecutionRunProjectLaunchContext; }>,
  ): Promise<{ ok: boolean; actionInvocation?: ExecutionRunState['actionInvocation']; errorCode?: string; error?: string; details?: ExecutionRunEnsureFailureDetails }>;
  ensureOrStart(params: Readonly<{
    runId?: string | null;
    start?: ExecutionRunManagerStartParams;
    resume?: boolean;
    causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
  }>): Promise<
    | { ok: true; runId: string; created: false }
    | (ExecutionRunStartResult & { ok: true; created: true })
    | { ok: false; errorCode?: string; error: string; details?: ExecutionRunEnsureFailureDetails }
  >;
  startTurnStream(
    runId: string,
    params: Readonly<{
      message: string;
      displayMessage?: string;
      images?: readonly import('@happier-dev/protocol/execution/runs/streaming').ExecutionRunVoiceTurnImage[];
      speechSegmentTargetChars?: number;
      resume?: boolean;
      userTranscript?: ExecutionRunUserTranscriptDirective;
      causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    }> & RequestedBy,
  ): Promise<{ ok: true; streamId: string } | { ok: false; errorCode: string; error: string }>;
  readTurnStream(
    runId: string,
    params: Readonly<{ streamId: string; cursor: number; maxEvents?: number; waitForEvents?: boolean; signal?: AbortSignal }>,
  ): Promise<
    | ({ ok: true } & Omit<import('@/agent/voice/agent/voiceAgentTypes').VoiceAgentTurnStreamReadResult, 'terminalEvent'>)
    | { ok: false; errorCode: string; error: string }
  >;
  cancelTurnStream(
    runId: string,
    params: Readonly<{ streamId: string }>,
  ): Promise<{ ok: true } | { ok: false; errorCode: string; error: string }>;
  commitUserTranscript?(
    runId: string,
    params: Readonly<{ text: string; displayText?: string; localId: string }>,
  ): Promise<{ ok: true } | { ok: false; errorCode: string; error: string }>;
  stop(runId: string, admittedRun?: ExecutionRunState): ReturnType<typeof stopExecutionRun>;
  cancelCurrentTurn(runId: string, params: Readonly<{ occurrenceId: string; turnId: string }>): Promise<import('@happier-dev/protocol').ExecutionRunCancelTurnResponse>;
  dispose?(reason?: ExecutionRunHostDisposeReason): Promise<void>;
  respondToPermissionRequest(
    runId: string,
    params: Readonly<{
      requestId: string;
      approved: boolean;
      response?: import('@/agent/permissions/BasePermissionHandler').PermissionResult;
      responseTarget?: ExecutionRunParentSessionPermissionResponseTarget | null;
    }>,
  ): Promise<ExecutionRunPermissionResponseBridgeResult>;
  completePermissionRequest(
    runId: string,
    params: ExecutionRunPermissionCompletionInput,
  ): Promise<Readonly<{ ok: true } | { ok: false; errorCode: string; error: string }>>;
  applyAction(
    runId: string,
    params: ExecutionRunActionParams,
    opts: RequestedBy & Readonly<{
      causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
      effectiveCallerPermissionMode?: string;
      readNativeOfferedModel?: ExecutionRunManagerStartParams['readNativeOfferedModel'];
      reviewRoundCapture?: Parameters<import('@/agent/executionRuns/profiles/review/reviewComments').ReviewRunCommentService['prepareNewRound']>[1];
      reviewRoundCustody?: ExecutionRunReviewRoundCustody;
      /** The settings this Action was admitted with. A Run it starts takes them instead of opening the Account's again. */
      accountSettings?: ExecutionRunManagerStartParams['accountSettings'];
      projectLaunchContext?: import('@/agent/runtime/registry/engineRegistryTypes').ExecutionRunProjectLaunchContext;
      agentStartContext?: import('@happier-dev/protocol/account/settings/admitAgentStartV1').AgentStartContextV1;
      resolveAccountSettingsSnapshot?: import('@/settings/accountSettings/activeAccountSettingsSnapshot').AccountSettingsSnapshotResolver;
    }>,
  ): Promise<ExecutionRunActionResult>;
}

/** Ingress can project an admitted record, but cannot read the host's unscoped store. */
export type ExecutionRunRequestBridgeContract<T extends ExecutionRunHostBridgeContract = ExecutionRunHostBridgeContract> = Omit<T,
  'get' | 'getPublic' | 'listPublic' | 'getStructuredMeta' | 'getLatestToolResult' | 'getDepthByRunId' | 'getDepthByCallId'>;
