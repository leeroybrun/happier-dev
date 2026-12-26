import type { ExecutionRunActionTransportOptions } from './types';
import type { CliActionDepsParams, CurrentMachineControlIdentity, ExecutionRunProtocolV2Requirement, ResolvedSessionTransport } from './types';
import { executionRunAuthorityCeiling } from './machineTransport';
import { resolveLocalSessionRpcRoute, type LocalSessionRpcActionContext } from '@/session/transport/rpc/localSessionRpcChannel';
import { EXECUTION_RUN_GET_ACTION_ID_V1, EXECUTION_RUN_START_ACTION_ID_V1, EXECUTION_RUN_SEND_ACTION_ID_V1, EXECUTION_RUN_WAIT_ACTION_ID_V1, isReviewRunStartActionIdV1, REVIEW_NEW_ROUND_ACTION_ID_V1, SIDE_QUESTION_PROMOTE_ACTION_ID, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { randomUUID } from 'node:crypto';
import type { ActionExecutorDeps, ActionExecutorContext } from '@happier-dev/protocol';
import { withExecutionRunStartFailureDetails, ExecutionRunGetResponseSchema, ExecutionRunGetRequestSchema, ExecutionRunWaitResultSchema, type ExecutionRunStartTargetUnavailableReason } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { isApiTokenGrantRestrictedV1, type ApiTokenGrantDenialReasonV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { isUnapprovedWorkForAnotherPersonV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { canUseLocalRuntimeAccount } from '@/daemon/lifecycle/requesterWorkAttribution';
import { resolveTokenStartContext } from '../tokenStartContext';
import { isCrewRowRunActionV1 } from '@happier-dev/protocol/actions/actionIds';
import { readReviewRunRequestV1 } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { isHomeAdmittedPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import { refuseActionOnSessionWithoutRequesterSignInV1, SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { isOriginalAccountActionCustody, readProvenLimitedApiToken } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { readRequesterAccountActionContext, readRequesterAccountActionTransportContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { readCliActionBoundSessionId } from '../resolveCliActionCallerSession';
import type { SessionResumeRequestV1 } from '@happier-dev/protocol/sessions/control/sessionResumeRequestV1';
import type { cancelExecutionRunStream, ensureExecutionRun, ensureOrStartExecutionRun, executeExecutionRunAction, getExecutionRun, listExecutionRuns, readExecutionRunStream, startExecutionRun, startExecutionRunStream, stopExecutionRun, waitForExecutionRun } from '@/session/services/executionRuns';
import type { normalizeExecutionRunWaitTimeoutMs } from '@/session/services/executionRunWaitTiming';
import type { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import type { callSessionRpc } from '@/session/transport/rpc/sessionRpc';
import type { callExactMachineRpc, callMachineRpc, readMachineRpcRequestDisposition } from '@/session/transport/rpc/machineRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { describeExecutionRunTransportNextStep, startsRunOnAgentDefaultAccountV1, startsSessionRunOnPersonsAccountV1 } from '@happier-dev/protocol/execution/runs/runPrimitives';
import type { ExecutionRunStartRequest } from '@happier-dev/protocol/execution/runs/startRequest';
import { readBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { ConnectedServiceBindingsV2IngressSchema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { readBackgroundRunAccountsV1, selectRunStartEnvironmentV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { startsEncryptedForeignRunV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readExecutionRunMissingMethodRefusal } from '@happier-dev/protocol/execution/runs/protocolSupport';
import { describeExecutionRunProtocolV2 } from './preflight';
import { buildExecutionRunCallOptions } from '@happier-dev/protocol/actions/executor/executionRuns';
import { readActionFailureEnvelope, readConfirmedRpcForbiddenFailure, readMachineActionRpcResult } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { parseActionExecuteFailure, projectActionFailureCauseV1, type ActionExecuteResult, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';

import type { CliMachineActionCall, CliMachineActionServerScopeCurrent, CliOriginalAccountMachineActionDispatch } from './machineTransport';

import type { InactiveSessionResumeResult } from '@/session/services/requestInactiveSessionResume';


const DETACHED_EXECUTION_RUN_CALLER_LIFECYCLE_METHODS = new Set<string>([
  SESSION_RPC_METHODS.EXECUTION_RUN_START,
  SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE,
  SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE_OR_START,
  SESSION_RPC_METHODS.EXECUTION_RUN_SEND,
  SESSION_RPC_METHODS.EXECUTION_RUN_ACTION,
  SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_START,
  SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_START_V2,
  SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_CANCEL,
  SESSION_RPC_METHODS.EXECUTION_RUN_STOP,
  SESSION_RPC_METHODS.EXECUTION_RUN_WAIT,
]);
/** Ensuring a Run nobody named is the start itself, with everything its caller carries. */
export async function ensureOrStartThroughStart(start: NonNullable<ActionExecutorDeps['executionRunStart']>,
  ...[sessionId, request, opts]: Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>): Promise<unknown> {
  const started = await start(sessionId, request, opts);
  if (!started || typeof started !== 'object' || 'ok' in started && started.ok !== true) return started;
  return 'data' in started && started.data && typeof started.data === 'object'
    ? { ...started, data: { ...started.data, created: true } } : { ...started, created: true };
}

export type CliExecutionRunActionDeps = Pick<ActionExecutorDeps, "executionRunCheckProtocolV2" | "executionRunStart" | "executionRunList" | "executionRunGet" | "detachedExecutionRunSend" | "detachedSessionDelete" | "executionRunEnsure" | "executionRunEnsureOrStart" | "executionRunStreamStart" | "executionRunStreamRead" | "executionRunStreamCancel" | "executionRunCancelTurn" | "executionRunStop" | "executionRunAction" | "executionRunPermissionRespond" | "executionRunWait"> & Required<Pick<ActionExecutorDeps, 'executionRunStart' | 'executionRunList' | 'executionRunGet' | 'detachedExecutionRunSend' | 'executionRunWait'>>;
export type CliExecutionRunHost = Readonly<{
  sessionRpcAuthority: import('@/session/transport/cliActionTransport').CliSessionActionTransport['sessionRpcAuthority'];
  readActionAutomationPort?: () => ActionExecutorDeps['actionAutomations'];
  resolveTransportForSession: (idOrPrefix: string, signal?: AbortSignal, caller?: Readonly<{ context: ActionExecutorContext; actionId: ActionId }>, expectedSessionAddress?: ActionExecutorContext['expectedSessionAddress']) => Promise<ResolvedSessionTransport | Readonly<{
    ok: false;
    code: string;
    candidates?: string[];
  }>>;
  readCurrentMachineControlIdentity: () => Promise<CurrentMachineControlIdentity>;
  readTransportSessionOwnerMetadata: (transport: ResolvedSessionTransport) => ReturnType<typeof tryDecryptSessionOwnerMetadataView>;
  resumeInactiveSessionTransport: (input: Readonly<{
    transport: ResolvedSessionTransport;
    localId: string;
    effectActionId: 'execution.run.start' | 'session.open' | 'session.user_action.answer';
    context?: ActionExecutorContext;
    signal?: AbortSignal;
    waitForReady?: boolean;
    approvedNewDirectoryCreation?: boolean;
    resumeRequest?: SessionResumeRequestV1;
  }>) => Promise<InactiveSessionResumeResult>;
  callMachineAction: CliMachineActionCall;
  dispatchOriginalAccountMachineAction: CliOriginalAccountMachineActionDispatch;
  isMachineActionServerScopeCurrent: CliMachineActionServerScopeCurrent;
  normalizeStringValue: (value: unknown) => string | null;
  isExecutionRunActionAbort: (error: unknown, signal?: AbortSignal) => boolean;
  readApprovalProfile: NonNullable<ActionExecutorDeps['readApprovalProfile']>;
  executionRunActionFailure: (code: string, message?: string, details?: unknown) => Readonly<{ ok: false; errorCode: string; error: string; details?: unknown }>;
}>;
export type CliExecutionRunFamily = Readonly<{
  actionDeps: CliExecutionRunActionDeps;
  callDetachedExecutionRunRpc: (sessionId: string | null, method: string, request: unknown, opts?: ExecutionRunActionTransportOptions) => Promise<unknown>;
  readExecutionRunTransportMachineId: (transport: ResolvedSessionTransport) => string | null;
}>;
export function createCliExecutionRunActionDeps(params: CliActionDepsParams, host: CliExecutionRunHost): CliExecutionRunFamily {
  const { resolveTransportForSession, readCurrentMachineControlIdentity, readTransportSessionOwnerMetadata, resumeInactiveSessionTransport, callMachineAction, isMachineActionServerScopeCurrent, normalizeStringValue, isExecutionRunActionAbort, executionRunActionFailure } = host;
  const sessionRpcAuthority = (effectActionId: ActionId, opts?: ExecutionRunActionTransportOptions) => host.sessionRpcAuthority(
    effectActionId, opts ? { ...opts, surface: opts.surface ?? 'rpc', callerPermissionMode: opts.effectiveCallerPermissionMode } : undefined,
  );

  type ExecutionRunMachineTarget =
    | Readonly<{ ok: true; machineId: string }>
    | Readonly<{ ok: false; errorCode: 'execution_run_target_not_selected' | 'execution_run_target_unavailable' }>;

  const readExecutionRunTransportMachineId = (transport: ResolvedSessionTransport): string | null => {
    const metadata = readTransportSessionOwnerMetadata(transport);
    return normalizeStringValue(transport.rawSession.machineId)
      ?? normalizeStringValue(metadata?.machineId);
  };

  /**
   * Scope selection is authoritative before this point. This only resolves the
   * already-selected Session's daemon (or the caller's current device outside
   * a Session); it never scans, falls back, or accepts a machine id from Action
   * input.
   */
  const resolveExecutionRunMachineTarget = async (
    sessionId: string | null,
    opts?: ExecutionRunActionTransportOptions,
  ): Promise<ExecutionRunMachineTarget> => {
    const preflightMachineId = normalizeStringValue(opts?.exactMachineId);
    if (preflightMachineId) return { ok: true, machineId: preflightMachineId };

    // A bound host admits this target before Action dispatch. It is neither
    // mutable Action input nor a fallback candidate: V2 capability preflight
    // must interrogate this exact daemon before the resulting exactMachineId
    // pins every later control.
    const admittedMachineId = normalizeStringValue(opts?.targetMachineId);
    if (admittedMachineId) return { ok: true, machineId: admittedMachineId };

    const originSessionId = normalizeStringValue(opts?.originSessionId);
    const ownSessionId = readCliActionBoundSessionId(params.sessionId);
    const targetSessionId = sessionId ?? originSessionId ?? ownSessionId;

    if (targetSessionId) {
      const transport = await resolveTransportForSession(targetSessionId, opts?.signal);
      if (!transport.ok) return { ok: false, errorCode: 'execution_run_target_unavailable' };
      const machineId = readExecutionRunTransportMachineId(transport);
      return machineId
        ? { ok: true, machineId }
        : { ok: false, errorCode: 'execution_run_target_unavailable' };
    }

    const local = await readCurrentMachineControlIdentity();
    return local.machineId
      ? { ok: true, machineId: local.machineId }
      : { ok: false, errorCode: 'execution_run_target_not_selected' };
  };

  const requiresDirectExecutionRunTransport = (opts?: ExecutionRunActionTransportOptions) =>
    opts?.workDepth !== undefined || opts?.startedCrewRow !== undefined
      || opts?.workspaceWrites !== undefined || opts?.permissionRequestStore !== undefined
      || opts?.workflowObservationSink !== undefined || opts?.workflowRunId !== undefined
      || opts?.runtimeAccountContext?.actionRequestAttributionV1 !== undefined
      || opts?.requesterWorkAttributionV1 !== undefined || opts?.causalPermissionAuthority !== undefined
      || opts?.effectiveCallerPermissionMode !== undefined || opts?.reviewVerification !== undefined;

  /** The context beside this request names an inherited profile; repeated in the request it would read as the caller's choice. */
  const withoutInheritedProfile = (request: unknown, opts?: ExecutionRunActionTransportOptions): unknown => {
    if (!opts?.approvalProfileInherited || !request || typeof request !== 'object') return request;
    const { approvalProfileId: _inherited, ...authored } = request as Readonly<Record<string, unknown>>;
    return authored;
  };

  /** The admitting host reads the profile with its requester's access. The receiver may hold another Account's. */
  const refuseUnresolvedApprovalProfile = async (profileId: string | null | undefined, opts?: ExecutionRunActionTransportOptions) => {
    if (!profileId) return null;
    const context = opts?.runtimeAccountContext;
    const refuse = (code: string, message: string, failureCause?: ActionFailureCauseV1) => ({
      ...executionRunActionFailure(code, message, withExecutionRunStartFailureDetails(undefined, 'noRunCreated')),
      ...(failureCause ? { failureCause } : {}),
    });
    try {
      const bound = context?.approvalProfile?.resolution.requestedId === profileId ? context.approvalProfile
        : await host.readApprovalProfile(profileId, { ...context, ...(opts?.signal ? { signal: opts.signal } : {}) });
      return bound.resolution.status === 'available' ? null
        : refuse('approval_profile_unavailable', `The approval profile "${profileId}" chosen for this Run no longer exists or isn't shared with you. Choose another profile.`);
    } catch (error) {
      if (isExecutionRunActionAbort(error, opts?.signal)) return refuse('cancelled', 'cancelled');
      return refuse('approval_context_unavailable', `The approval profile "${profileId}" chosen for this Run couldn't be read. Try again.`,
        projectActionFailureCauseV1(error, 'action.approval_profile.read'));
    }
  };

  const projectExecutionRunContext = (opts?: ExecutionRunActionTransportOptions): LocalSessionRpcActionContext => ({
      ...(opts?.admittedHostWorkflowRequester ? { admittedHostWorkflowRequester: opts.admittedHostWorkflowRequester } : {}),
      ...(opts?.surface ? { surface: opts.surface } : {}),
      ...(opts?.authority ? { authority: opts.authority } : {}),
      ...(opts?.actionCaller ? { actionCaller: opts.actionCaller } : {}),
      ...(opts?.actionRequestId ? { actionRequestId: opts.actionRequestId } : {}),
      // The person who asked for this work: the Run and everything it starts keep them.
      ...(opts?.runtimeAccountContext?.actionRequestAttributionV1
        ? { actionRequestAttributionV1: opts.runtimeAccountContext.actionRequestAttributionV1 } : {}),
      ...(opts?.workDepth === undefined ? {} : {
        surface: 'agent' as const,
        authority: 'account_automation' as const,
        agentStartWorkDepth: opts.workDepth,
        agentStartContext: opts.agentStartContext,
        sessionAgentSpawnPolicyV1: opts.sessionAgentSpawnPolicyV1,
        callerPermissionMode: opts.agentStartContext?.callerPermissionCeiling,
      }),
      // Retained sends have no start depth, but still carry their
      // admitted authority and current narrowed permission mode.
      ...(opts?.workDepth !== undefined || opts?.causalPermissionAuthority !== undefined
        ? { causalPermissionAuthority: opts.causalPermissionAuthority } : {}),
      ...(opts?.effectiveCallerPermissionMode !== undefined
        ? { callerPermissionMode: opts.effectiveCallerPermissionMode } : {}),
      ...(opts?.workspaceWrites === undefined ? {} : { agentStartWorkspaceWrites: opts.workspaceWrites }),
      // What the caller inherited, so the receiver can still tell a different choice in the request.
      ...(opts?.approvalProfileId === undefined ? {} : { approvalProfileId: opts.approvalProfileId }),
      ...((opts?.runtimeAccountContext ?? opts)?.approvalProfileTeamOrGroupDerived ? { approvalProfileTeamOrGroupDerived: true } : {}),
      ...(opts?.startedCrewRow ? { startedCrewRunRow: opts.startedCrewRow, startedCrewRunRole: opts.startedCrewRole } : {}),
      ...(opts?.workflowRunId ? { executionRunWorkflowRunId: opts.workflowRunId } : {}),
      ...(opts?.workflowScope ? { executionRunWorkflowScope: opts.workflowScope } : {}),
      ...(opts?.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: opts.requesterWorkAttributionV1 } : {}),
      // The attribution above is projected from this authenticated root; the
      // receiving Run admits the requester from the root itself.
      ...(opts?.runtimeAccountContext?.authenticatedLocalRootCustody
        ? { authenticatedLocalRootCustody: opts.runtimeAccountContext.authenticatedLocalRootCustody } : {}),
  });

  /** The daemon admitted this person's own request for exactly this Session on this computer. A request that carries a Run's content names the computer; the admitted target names the Session. */
  const isAdmittedForSessionHere = (sessionId: string, opts?: ExecutionRunActionTransportOptions): boolean => {
    const authorization = opts?.externalActionExecutionAuthorization;
    const binding = authorization?.binding;
    const target = opts?.externalActionTarget;
    return binding !== undefined && isOriginalAccountActionCustody(binding)
      && target?.kind === 'session' && target.sessionId === sessionId
      && binding.machineId === params.machineActionDirectTargetTransport?.machineId
      && binding.installationId === params.externalActionMachineInstallationId
      && readRequesterAccountActionTransportContext(authorization)?.credentials.token === params.token;
  };

  const admitExecutionRunContext = async (
    opts?: ExecutionRunActionTransportOptions,
    sessionId?: string,
  ): Promise<LocalSessionRpcActionContext | null> => {
    const binding = opts?.externalActionExecutionAuthorization?.binding;
    const addressedCrewRun = sessionId && opts?.startedCrewRow && opts.authority === 'present_user'
      && binding && isCrewRowRunActionV1(binding.actionId) && isAdmittedForSessionHere(sessionId, opts);
    const permitted = addressedCrewRun || await canUseLocalRuntimeAccount(opts?.runtimeAccountContext
      ?? { ...opts, serverId: opts?.serverId ?? params.serverId }, readAccountIdFromToken(params.token), params.serverId);
    return permitted ? projectExecutionRunContext(opts) : null;
  };

  /** An attached Run's next turn keeps the person who asked. Another person's turn never goes on without them. */
  const resolveExecutionRunTurnContext = async (sessionId: string, method: string, opts?: ExecutionRunActionTransportOptions) => {
    const context = opts?.runtimeAccountContext;
    const actionRequestAttributionV1 = context?.actionRequestAttributionV1;
    if (!actionRequestAttributionV1) return { ok: true as const, localActionContext: undefined };
    // This turn is already decided here, like a Start.
    const localActionContext: LocalSessionRpcActionContext = { actionRequestAttributionV1, bypassApprovals: true,
      ...(opts?.authority ? { authority: opts.authority } : {}),
      ...(opts?.actionRequestId ? { actionRequestId: opts.actionRequestId } : {}),
      // What this turn was admitted for goes along, never what the Run's first turn was.
      ...(opts?.causalPermissionAuthority !== undefined ? { causalPermissionAuthority: opts.causalPermissionAuthority } : {}),
      ...(opts?.effectiveCallerPermissionMode !== undefined ? { callerPermissionMode: opts.effectiveCallerPermissionMode } : {}) };
    if (await canUseLocalRuntimeAccount(context, readAccountIdFromToken(params.token), params.serverId)
      && resolveLocalSessionRpcRoute({ sessionId, method, token: params.token, ...executionRunAuthorityCeiling(opts), localActionContext })) {
      return { ok: true as const, localActionContext };
    }
    return isUnapprovedWorkForAnotherPersonV1(context) ? executionRunActionFailure('execution_run_target_unavailable',
      'Only the computer this Session runs on can continue this Run for the person who asked.') : { ok: true as const, localActionContext: undefined };
  };

  const isPersonRunStart = (opts?: ExecutionRunActionTransportOptions) => {
    const runtime = opts?.runtimeAccountContext;
    return runtime && !runtime.actionRequestAttributionV1 && opts?.workDepth === undefined
      && isHomeAdmittedPresentUserHostInvocation(runtime, EXECUTION_RUN_START_ACTION_ID_V1);
  };

  const readAdmittedResumeContext = (sessionId: string, opts?: ExecutionRunActionTransportOptions) => {
    const runtime = opts?.runtimeAccountContext;
    return runtime && !runtime.actionRequestAttributionV1 && opts?.workDepth === undefined
      && isHomeAdmittedPresentUserHostInvocation(runtime, EXECUTION_RUN_SEND_ACTION_ID_V1)
      && isAdmittedForSessionHere(sessionId, opts)
      ? { ...projectExecutionRunContext(opts), bypassApprovals: true as const } : undefined;
  };

  /** An encrypted guest's Session opens only in its own process here, so what the daemon admitted to start in it goes straight there. */
  const readOwnProcessContext = async (code: string, sessionId: string, method: string, request: unknown, opts?: ExecutionRunActionTransportOptions) => {
    if (code !== 'encryption_material_unavailable' || !isAdmittedForSessionHere(sessionId, opts)) return null;
    const binding = opts?.externalActionExecutionAuthorization?.binding;
    const admitted: LocalSessionRpcActionContext | undefined = method === SESSION_RPC_METHODS.EXECUTION_RUN_SEND
      ? readAdmittedResumeContext(sessionId, opts) : {
        ...projectExecutionRunContext(opts),
        ...(method === SESSION_RPC_METHODS.EXECUTION_RUN_START && binding && isPersonRunStart(opts)
          ? { admittedSessionRunStarter: { sessionId, accountId: binding.accountId } } : {}),
      };
    if (!admitted || !resolveLocalSessionRpcRoute({ sessionId, method, request, token: params.token,
      ...executionRunAuthorityCeiling(opts), localActionContext: admitted })) return null;
    const { SessionRpcTransportUnavailableError } = await import('@/session/services/resolveSessionTransportContext');
    return { token: params.token, sessionId, mode: 'deferred' as const,
      resolveEncryption: async () => { throw new SessionRpcTransportUnavailableError(code); },
      ...executionRunAuthorityCeiling(opts), localActionContext: { ...admitted, bypassApprovals: true },
      ...(opts?.signal ? { signal: opts.signal } : {}) };
  };

  /** Without that process, only a message from the guest opens their Session again. */
  const refuseWithoutTransport = (code: string, sessionId: string, opts?: ExecutionRunActionTransportOptions) =>
    code === 'encryption_material_unavailable' && isAdmittedForSessionHere(sessionId, opts)
      ? { ok: false as const, code: 'requester_session_custody_unavailable', message: SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1,
        failureCause: { ...refuseActionOnSessionWithoutRequesterSignInV1().failureCause, errorCode: 'requester_session_custody_unavailable' } }
      : { ok: false as const, code };

  /** The guest's own Session process gets only what this admitted request brought. */
  const withRequesterRunStartHandover = async <T>(sessionId: string, opts: ExecutionRunActionTransportOptions | undefined,
    run: () => Promise<T>, start?: ExecutionRunStartRequest, resume?: true): Promise<T> => {
    const requester = readRequesterAccountActionTransportContext(opts?.externalActionExecutionAuthorization
      ?? opts?.runtimeAccountContext?.externalActionExecutionAuthorization);
    if (!requester) return await run();
    const binding = requester.authorization.binding;
    const environments = requester.runSignIns?.startEnvironments;
    const canLend = startsEncryptedForeignRunV1(binding) && isAdmittedForSessionHere(sessionId, opts)
      && !binding.sessionActionSource && !binding.workflowActionOrigin;
    const startEnvironment = canLend && start && 'authentication' in binding && binding.authentication.kind === 'account'
      && opts?.workDepth === undefined
      ? selectRunStartEnvironmentV1(environments, {
        profileId: start.launchProfileId, secretReferenceOverlay: start.secretReferenceOverlay,
      })
      : canLend && resume && readAdmittedResumeContext(sessionId, opts) && Array.isArray(environments) && environments.length === 1 ? environments[0] : undefined;
    if (!requester.reviewRunKey && !startEnvironment) return await run();
    if (!params.serverId || !opts?.actionRequestId) throw new Error('requester_session_custody_unavailable');
    const { withRunStartHandoverForSession } = await import('@/daemon/sessionEncryption/reviewRunKeyHandover');
    return await withRunStartHandoverForSession({ serverId: params.serverId, sessionId, requestId: opts.actionRequestId,
      requesterAccountId: binding.accountId, reviewRunKey: requester.reviewRunKey, startEnvironment }, run);
  };

  /** The Session's process ended with the Run, or the Session was stopped. Resuming a Run or starting a Review's next one starts it, as a message does. */
  const startRunSession = async (transport: Parameters<typeof resumeInactiveSessionTransport>[0]['transport'],
    actionId: 'execution.run.ensure' | 'execution.run.action', opts?: ExecutionRunActionTransportOptions) => {
    const resumed = await resumeInactiveSessionTransport({
      transport,
      localId: `${actionId}:${randomUUID()}`,
      effectActionId: 'execution.run.start',
      ...(opts?.authority ? { executionAuthority: opts.authority } : {}),
      ...(opts?.signal ? { signal: opts.signal } : {}),
      waitForReady: true,
    });
    return resumed.ok ? null : { ok: false as const, code: resumed.code, message: resumed.message,
      ...(resumed.failureCause ? { failureCause: resumed.failureCause } : {}) };
  };

  /** Only a signed request can carry a Discussion's key or the person's account to somebody else's computer. Null: this request needs none. */
  const sendRunWithItsContent = async (actionId: 'execution.run.start' | 'execution.run.action', machineId: string | null,
    sessionId: string | null, request: object, opts?: ExecutionRunActionTransportOptions) => {
    // Launch provenance belongs to the receiving computer.
    const { launchOrigin: _launchOrigin, ...input } = { launchOrigin: undefined, ...request, sessionId };
    if (!opts?.runtimeAccountContext || !machineId || machineId === params.machineActionDirectTargetTransport?.machineId
      || !readReviewRunRequestV1(actionId, input) && !startsSessionRunOnPersonsAccountV1(actionId, input)) return null;
    const sent = await host.dispatchOriginalAccountMachineAction({ actionId, machineId, input, context: opts.runtimeAccountContext,
      foreignTargetOnly: 'run_content', ...(opts.signal ? { signal: opts.signal } : {}) });
    if (!sent || sent.ok || actionId !== 'execution.run.start') return sent && { result: sent.ok ? sent.result : sent };
    return { result: { ...sent, details: withExecutionRunStartFailureDetails(sent.details,
      sent.effectAttempted === false ? 'noRunCreated' : 'outcomeUnknown') } };
  };

  /**
   * A guest's Session holds nothing of their Account but what its start brought. The accounts and own Agent their device sent
   * are kept for the Session's Runs, and the default among the accounts is named here.
   */
  const withSignInsBroughtAlong = (sessionId: string, request: ExecutionRunStartRequest, opts: ExecutionRunActionTransportOptions | undefined): ExecutionRunStartRequest => {
    const requester = readRequesterAccountActionTransportContext(opts?.externalActionExecutionAuthorization
      ?? opts?.runtimeAccountContext?.externalActionExecutionAuthorization);
    const { childSelection: _childSelection, ...start } = request;
    const agentTargetKey = readBackendTargetKeyV2(start.runnerAgentTarget ?? start.backendTarget);
    if (!requester?.runSignIns || !agentTargetKey || !startsSessionRunOnPersonsAccountV1('execution.run.start', { ...request, sessionId })) return request;
    params.machineActionDirectTargetTransport?.keepRunSignIns?.(sessionId, requester.authorization.binding.accountId, requester.runSignIns);
    // An own Agent alone brings no account, so the request stays as it was asked.
    if (start.connectedServices === undefined && !startsRunOnAgentDefaultAccountV1('execution.run.start', request)) return request;
    const accounts = readBackgroundRunAccountsV1({ agentTargetKey,
      ...(start.connectedServices === undefined ? {} : { connectedServices: ConnectedServiceBindingsV2IngressSchema.parse(start.connectedServices) }) }, requester.runSignIns) ?? null;
    return { ...start, ...(startsRunOnAgentDefaultAccountV1('execution.run.start', request) ? { modelSelection: null } : {}),
      connectedServices: accounts };
  };

  /** The Review a new round names helps only this device pick the key; an older computer refuses the unknown field. */
  const withoutNamedReview = <T extends Readonly<{ actionId: string; input?: unknown }>>(request: T): T => {
    if (request.actionId !== REVIEW_NEW_ROUND_ACTION_ID_V1) return request;
    const { continuedReviewId: _continuedReviewId, ...input } = readRecord(request.input);
    return { ...request, input };
  };

  const callDetachedExecutionRunRpc = async (
    sessionId: string | null,
    method: string,
    request: unknown,
    opts?: ExecutionRunActionTransportOptions,
    /** The request as the person's device wrote it; only the signed road reads the Review it names. */
    authored: object = readRecord(request),
  ): Promise<unknown> => {
    const isStart = method === SESSION_RPC_METHODS.EXECUTION_RUN_START;
    const isSend = method === SESSION_RPC_METHODS.EXECUTION_RUN_SEND;
    const isPassiveRead = method === SESSION_RPC_METHODS.EXECUTION_RUN_LIST
      || method === SESSION_RPC_METHODS.EXECUTION_RUN_GET || method === SESSION_RPC_METHODS.EXECUTION_RUN_WAIT;
    const failure = (code: string, runCreation: 'noRunCreated' | 'outcomeUnknown', message?: string,
      failureCause?: ActionFailureCauseV1, reason?: ExecutionRunStartTargetUnavailableReason | ApiTokenGrantDenialReasonV1) => ({
      ok: false as const,
      code,
      ...(message ? { message } : {}),
      ...(failureCause ? { failureCause } : {}),
      ...(isStart
        ? { details: withExecutionRunStartFailureDetails(reason ? { reason } : undefined, runCreation) }
        : {}),
    });
    if (!params.credentials) {
      return failure('not_authenticated', 'noRunCreated');
    }
    // This Machine keeps the Run's conversation in the clear, so no key would refuse it.
    const { encryptionUnavailable } = params.credentials;
    const directBackgroundRun = sessionId === null;
    // A limited token's proven call gets no Account keys. This computer's own sign-in carries its Run.
    const provenSignIn = directBackgroundRun && readProvenLimitedApiToken(opts?.externalActionExecutionAuthorization)
      ? params.installedCredentials : undefined;
    if (encryptionUnavailable && !provenSignIn) return failure(encryptionUnavailable.errorCode, 'noRunCreated');
    // A limited token's rules bind the Run also when the call goes on without the token.
    const limitedGrant = opts?.externalActionCredential && isApiTokenGrantRestrictedV1(opts.externalActionCredential.grant)
      ? opts.externalActionCredential.grant : undefined;
    const target = await resolveExecutionRunMachineTarget(sessionId, opts);
    if (!target.ok) return failure(target.errorCode, 'noRunCreated', describeExecutionRunTransportNextStep(target.errorCode));
    const isAction = method === SESSION_RPC_METHODS.EXECUTION_RUN_ACTION;
    const signed = isStart || isAction ? await sendRunWithItsContent(isStart ? 'execution.run.start' : 'execution.run.action',
      target.machineId, sessionId, authored, opts) : null;
    if (signed) return signed.result;
    const direct = params.machineActionDirectTargetTransport;
    let ownAdmission: ActionExecutorContext['machineAdmission'];
    let ownRequester: Awaited<ReturnType<NonNullable<NonNullable<typeof direct>['acquireInstalledRequester']>>> = null;
    if (opts?.runtimeAccountContext && direct?.machineId === target.machineId) {
      try {
        const carried = await resolveTokenStartContext(opts.runtimeAccountContext, { machineId: target.machineId,
          installation: params.externalActionMachineInstallationId && params.externalActionMachineRequestPrivateKey ? {
            installationId: params.externalActionMachineInstallationId, privateKey: params.externalActionMachineRequestPrivateKey } : undefined,
          serverHttpBaseUrl: resolveServerHttpBaseUrl(), credentials: provenSignIn ?? params.credentials, directBackgroundRun,
          ...(opts.signal ? { signal: opts.signal } : {}) });
        if (!carried.ok) {
          return { ok: false as const, code: carried.errorCode, message: carried.error,
            details: isStart ? withExecutionRunStartFailureDetails(carried.details, 'noRunCreated') : carried.details };
        }
        if (carried.context !== opts.runtimeAccountContext) {
          const { externalActionExecutionAuthorization: _root, externalActionCredential: _token, externalActionTarget: _target,
            reviewedChildActionContext: _reviewed, ...own } = opts;
          opts = { ...own, actionCaller: carried.context.actionCaller, runtimeAccountContext: carried.context };
          // The computer decides whose background Run this is, as it does for the person's own app.
          ownAdmission = sessionId === null ? carried.context.machineAdmission : undefined;
          // No Session's sign-in stands behind a background Run, so this computer's own Account is prepared for its work.
          if (ownAdmission && !isPassiveRead) ownRequester = await direct.acquireInstalledRequester?.(ownAdmission) ?? null;
        }
      } catch (error) {
        // Home couldn't say whether the token is still valid, so nothing started.
        if (isExecutionRunActionAbort(error, opts.signal)) return failure('cancelled', 'noRunCreated');
        return failure('execution_run_target_unavailable', 'noRunCreated', undefined,
          projectActionFailureCauseV1(error, method), 'local_account_admission_unavailable');
      }
    }
    // The token's rules didn't let this computer carry the call, so the refusal of the Account's keys stands.
    if (encryptionUnavailable && opts?.externalActionExecutionAuthorization) return failure(encryptionUnavailable.errorCode, 'noRunCreated');
    let result: unknown;
    try {
      if (requiresDirectExecutionRunTransport(opts) && direct?.machineId !== target.machineId) {
        return failure('execution_run_target_unavailable', 'noRunCreated', undefined, undefined,
          direct ? 'direct_machine_mismatch' : 'direct_machine_transport_unavailable');
      }
      if (direct?.machineId === target.machineId) {
        // The installed receiver already holds the requester’s private Account
        // custody for a signed Action or a claimed Workflow Run.
        const requester = readRequesterAccountActionContext(opts?.externalActionExecutionAuthorization);
        const binding = requester?.authorization.binding;
        const hasRequesterCustody = binding?.machineId === direct.machineId
          && binding.installationId === params.externalActionMachineInstallationId;
        const hasWorkflowCustody = opts?.workflowRunId && direct.workflowRunId === opts.workflowRunId;
        const localActionContext = hasRequesterCustody || hasWorkflowCustody
          ? projectExecutionRunContext(opts) : await admitExecutionRunContext(opts);
        // A Workflow caller's contextual Session is its accepted origin; it travels with that Run's identity.
        const workflowOriginSessionId = isStart && sessionId === null && opts?.workflowRunId
          ? normalizeStringValue(opts.originSessionId) : null;
        if (!localActionContext) {
          const token = opts?.externalActionCredential;
          return token && token.accountId === readAccountIdFromToken(params.token) && isApiTokenGrantRestrictedV1(token.grant)
            ? failure('credential_scope_denied', 'noRunCreated',
              token.grant.create ? "This API token may only create Sessions with one Agent. That rule doesn't cover background Runs. "
                + 'Let the token create Sessions with any Agent, or use a full-access token.'
                : isStart ? "This limited API token can't start a background Run on your own computer. Use a full-access token."
                : "This limited API token can't use background Runs on your own computer. Use a full-access token.", undefined, 'run_agent_start_not_granted')
            : failure('execution_run_target_unavailable', 'noRunCreated', undefined, undefined, 'local_account_admission_unavailable');
        }
        const actionAutomationPort = host.readActionAutomationPort?.();
        const grant = opts?.externalActionCredential?.grant ?? limitedGrant;
        const callerInputConstraints = opts?.callerInputConstraints
          ?? (grant && { models: grant.models, permissionModes: grant.permissionModes });
        result = await direct.invoke(method, withoutInheritedProfile(request, opts), {
          ...(opts?.signal ? { signal: opts.signal } : {}),
          ...(ownAdmission ? { rpcContext: { callerAuthority: 'account_automation', machineAdmission: ownAdmission,
            ...(ownRequester ? { requesterSessionBootstrap: ownRequester.bootstrap,
              verifyMachineAdmissionCurrent: ownRequester.bootstrap.isCurrent } : {}) } } : params.requesterSessionBootstrap
            ? { rpcContext: { requesterSessionBootstrap: params.requesterSessionBootstrap } }
            : {}),
          localActionContext: {
            ...localActionContext,
            // What the caller's token allows holds for the Run too, also when its Workflow asks.
            ...(callerInputConstraints ? { callerInputConstraints } : {}),
            // The admitting host already decided this one call, by an Ask where its profile wants one.
            bypassApprovals: true,
            // Private requester ports stay on this in-process dispatch only.
            ...(opts?.reviewVerification ? { reviewVerification: opts.reviewVerification } : {}),
            ...(opts?.reviewedChildActionContext ? { reviewedChildActionContext: opts.reviewedChildActionContext } : {}),
            ...(actionAutomationPort ? { actionAutomationPort } : {}),
            ...(opts?.externalActionExecutionAuthorization
              ? { externalActionExecutionAuthorization: opts.externalActionExecutionAuthorization } : {}),
            ...(opts?.externalActionTarget ? { externalActionTarget: opts.externalActionTarget } : {}),
            ...(hasRequesterCustody && opts?.runtimeAccountContext?.signExternalActionApprovalInput
              ? { signExternalActionApprovalInput: opts.runtimeAccountContext.signExternalActionApprovalInput } : {}),
            ...(opts?.permissionRequestStore === undefined ? {} : { executionRunPermissionRequestStore: opts.permissionRequestStore }),
            ...(opts?.workflowObservationSink === undefined ? {} : { executionRunWorkflowObservationSink: opts.workflowObservationSink }),
            ...(opts?.runtimeAccountContext?.admittedWorkflowStepStart
              ? { admittedWorkflowStepStart: opts.runtimeAccountContext.admittedWorkflowStepStart } : {}),
            ...(workflowOriginSessionId ? { executionRunWorkflowOriginSessionId: workflowOriginSessionId } : {}),
          },
          ...(opts?.permissionRequestStore === undefined
            ? {}
            : { executionRunPermissionRequestStore: opts.permissionRequestStore }),
          ...(opts?.workflowObservationSink === undefined
            ? {}
            : { executionRunWorkflowObservationSink: opts.workflowObservationSink }),
          ...(opts?.workflowRunId ? { executionRunWorkflowRunId: opts.workflowRunId } : {}),
          ...(opts?.workflowScope ? { executionRunWorkflowScope: opts.workflowScope } : {}),
        });
      } else if (method === SESSION_RPC_METHODS.EXECUTION_RUN_ACTION
        && request !== null && typeof request === 'object' && 'actionId' in request
        && typeof request.actionId === 'string' && isReviewRunStartActionIdV1(request.actionId)) {
        result = await callMachineAction({ machineId: target.machineId, method,
          request: { ...request, sessionId }, effectActionId: 'execution.run.action',
          context: { ...opts, surface: opts?.surface ?? 'cli', callerPermissionMode: opts?.effectiveCallerPermissionMode },
          authority: opts?.authority, serverId: opts?.serverId ?? undefined, timeoutMs: null,
          ...(opts?.signal ? { signal: opts.signal } : {}),
        });
      } else {
        const getRequest = method === SESSION_RPC_METHODS.EXECUTION_RUN_GET
          ? ExecutionRunGetRequestSchema.safeParse(request)
          : null;
        const { callMachineRpc } = await import("@/session/transport/rpc/machineRpc");
        result = await callMachineRpc({
          credentials: params.credentials,
          machineId: target.machineId,
          method,
          request,
          ...executionRunAuthorityCeiling(opts),
          ...(DETACHED_EXECUTION_RUN_CALLER_LIFECYCLE_METHODS.has(method)
            || getRequest?.success && Boolean(getRequest.data.waitForInputId || getRequest.data.waitForOutput)
            || method === SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_READ
              && request !== null && typeof request === 'object' && 'waitForEvents' in request && request.waitForEvents === true
            ? { timeoutMs: null }
            : {}),
          ...(opts?.signal ? { signal: opts.signal } : {}),
        });
      }
    } catch (error) {
      const unsupported = isPassiveRead ? readExecutionRunMissingMethodRefusal(error) : null;
      if (unsupported) return unsupported;
      const refusal = readActionFailureEnvelope(error);
      if (refusal && !isStart) return refusal;
      const { readMachineRpcRequestDisposition } = await import("@/session/transport/rpc/machineRpc");
      const requestDisposition = readMachineRpcRequestDisposition(error);
      if (isStart && requestDisposition === 'notSent') {
        const forbidden = readConfirmedRpcForbiddenFailure(error, requestDisposition);
        if (forbidden) return { ...forbidden, details: withExecutionRunStartFailureDetails(forbidden.details, 'noRunCreated') };
      }
      if (refusal) return refusal;
      const runCreation = requestDisposition === 'notSent'
        ? 'noRunCreated'
        : 'outcomeUnknown';
      if (
        isSend
        && requestDisposition !== 'notSent'
      ) {
        return failure(
          'execution_run_send_outcome_unknown',
          'outcomeUnknown',
          'The execution-run input may have been accepted before its response failed',
          projectActionFailureCauseV1(error, method),
        );
      }
      if (isExecutionRunActionAbort(error, opts?.signal)) {
        return failure('cancelled', runCreation);
      }
      // Start and Send keep the transport's code-only cause under the outer disposition.
      return failure('execution_run_target_unavailable', runCreation, undefined,
        isStart || isSend ? projectActionFailureCauseV1(error, method) : undefined);
    } finally {
      // A started Run holds its requester until it ends.
      await ownRequester?.release().catch(() => undefined);
    }
    // A received refusal is not a lost acknowledgement. Keep it outside the
    // transport uncertainty handler and ahead of any successful Run schema.
    if (isStart) {
      const forbidden = readConfirmedRpcForbiddenFailure(result, 'handlerReply');
      if (forbidden) return { ...forbidden, details: withExecutionRunStartFailureDetails(forbidden.details, 'noRunCreated') };
    }
    return (isPassiveRead ? readExecutionRunMissingMethodRefusal(result) : null) ?? readMachineActionRpcResult(result);
  };

  const readExecutionRunProtocolV2 = async (
    sessionId: string | null,
    requirement: ExecutionRunProtocolV2Requirement,
    opts?: ExecutionRunActionTransportOptions,
  ): Promise<
    | Readonly<{ ok: true; exactMachineId: string }>
    | Readonly<{ ok: false; errorCode: string; error: string }>
  > => {
    if (!params.credentials) {
      return executionRunActionFailure('not_authenticated');
    }
    if (opts?.signal?.aborted) {
      return executionRunActionFailure('cancelled');
    }
    // A selected Resume already has the Session's receiving Machine admission.
    // Capability discovery uses that target without opening the guest Session.
    const admittedMachineId = sessionId && readAdmittedResumeContext(sessionId, opts)
      ? opts?.externalActionExecutionAuthorization?.binding.machineId : undefined;
    const target = admittedMachineId ? { ok: true as const, machineId: admittedMachineId }
      : await resolveExecutionRunMachineTarget(sessionId, opts);
    if (!target.ok) return executionRunActionFailure(target.errorCode, describeExecutionRunTransportNextStep(target.errorCode));
    return await describeExecutionRunProtocolV2(callMachineAction, target.machineId, requirement, opts);
  };
  const admittedRunReader = (opts?: ExecutionRunActionTransportOptions) => {
    const requesterAccountId = opts?.runtimeAccountContext?.externalActionExecutionAuthorization?.binding.accountId;
    return requesterAccountId === undefined ? {} : { requesterAccountId };
  };
  // Once Home sees the Session inactive, the exact Machine can still read the
  // retained Run for the requester admitted by the original Machine Action.
  const observeInactiveAttachedRun = async (
    actionId: typeof EXECUTION_RUN_GET_ACTION_ID_V1 | typeof EXECUTION_RUN_WAIT_ACTION_ID_V1,
    transport: ResolvedSessionTransport,
    request: ReturnType<typeof ExecutionRunGetRequestSchema.parse>
      | Parameters<CliExecutionRunActionDeps['executionRunWait']>[1],
    opts?: ExecutionRunActionTransportOptions,
  ): Promise<ActionExecuteResult | null> => {
    if (transport.rawSession.active !== false || !opts?.runtimeAccountContext) return null;
    const machineId = readExecutionRunTransportMachineId(transport);
    if (!machineId) return null;
    const context = opts.runtimeAccountContext;
    const binding = context.externalActionExecutionAuthorization?.binding;
    if (!binding) return await host.dispatchOriginalAccountMachineAction({ actionId, machineId,
      input: { ...request, sessionId: transport.sessionId }, context, ...(opts.signal ? { signal: opts.signal } : {}) });
    if (binding.actionId !== actionId) return null;
    if (binding.target?.kind !== 'machine'
      || binding.machineId !== machineId || binding.target.machineId !== machineId
      || binding.installationId !== params.externalActionMachineInstallationId
      || params.machineActionDirectTargetTransport?.machineId !== machineId) {
      return executionRunActionFailure('execution_run_target_unavailable');
    }
    const { readRetainedAttachedExecutionRun, projectTerminalExecutionRunWaitResult } = await import('@/session/services/executionRuns');
    const retained = await readRetainedAttachedExecutionRun({ sessionId: transport.sessionId,
      // A wait answers with the whole result, as it does while the Session runs.
      request: actionId === EXECUTION_RUN_GET_ACTION_ID_V1 ? request : { runId: request.runId, includeStructured: true },
      requesterAccountId: binding.accountId, signal: opts.signal });
    if (!retained.ok) return executionRunActionFailure(retained.code, retained.message);
    if (actionId === EXECUTION_RUN_GET_ACTION_ID_V1) return { ok: true, result: retained.data };
    const terminal = projectTerminalExecutionRunWaitResult(retained.data);
    return terminal ? { ok: true, result: terminal } : executionRunActionFailure('execution_run_target_unavailable');
  };

  const actionDeps: CliExecutionRunActionDeps = {
    detachedSessionDelete: async ({ input, context }) => readMachineActionRpcResult(await callMachineAction({
      machineId: input.machineId, method: SESSION_RPC_METHODS.SESSION_DELETE, request: input,
      effectActionId: 'session.delete', exactMachine: true, context,
      ...(context.authority ? { authority: context.authority } : {}),
      ...(context.serverId ? { serverId: context.serverId } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
      ...(context.actionRequestId ? { requestId: context.actionRequestId } : {}),
    })),
    executionRunCheckProtocolV2: async (sessionId, requirement, opts) => {
      if (
        !requirement.detachedScope
        && !requirement.startAndWait
        && !requirement.exactInputResults
        && !requirement.runScopedAgentBindings
        && !requirement.secretReferenceOverlay
      ) {
        return { ok: true };
      }
      return await readExecutionRunProtocolV2(sessionId, requirement, opts);
    },
    executionRunStart: async (sessionId, request, opts) => {
      const profileFailure = await refuseUnresolvedApprovalProfile(request.approvalProfileId, opts);
      if (profileFailure) return profileFailure;
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_START,
          request,
          opts,
        );
      }
      const localActionContext = requiresDirectExecutionRunTransport(opts) ? await admitExecutionRunContext(opts, sessionId) : undefined;
      const unavailable = (reason: ExecutionRunStartTargetUnavailableReason) => ({
        ok: false as const,
        code: 'execution_run_target_unavailable',
        details: withExecutionRunStartFailureDetails({ reason }, 'noRunCreated'),
      });
      if (localActionContext === null) return unavailable('local_account_admission_unavailable');
      // Only the exact local daemon can carry an already-admitted start; public Session RPC cannot
      // retain these facts. Refuse what no Resume can fix before it, and check the Session's own
      // local route after it: a stopped Session has no host to route to until Resume spawns one.
      if (localActionContext) {
        if (!params.machineActionDirectTargetTransport) return unavailable('direct_machine_transport_unavailable');
        if (opts?.permissionRequestStore !== undefined) return unavailable('permission_request_store_unsupported');
        if (opts?.workflowObservationSink !== undefined) return unavailable('workflow_observation_sink_unsupported');
      }
      const rpcAuthority = localActionContext ? executionRunAuthorityCeiling(opts) : sessionRpcAuthority('execution.run.start', opts);
      let transport: Awaited<ReturnType<typeof resolveTransportForSession>>;
      try {
        transport = await resolveTransportForSession(sessionId, opts?.signal);
      } catch (error) {
        // Fresh transport preparation has not attempted resume or Start. Its
        // failure is positive evidence that this invocation created no Run.
        if (isExecutionRunActionAbort(error, opts?.signal)) {
          return { ok: false, code: 'cancelled', details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
        }
        const refusal = parseActionExecuteFailure(error);
        if (refusal) {
          return {
            ok: false,
            code: refusal.errorCode,
            message: refusal.error,
            ...(refusal.failureCause ? { failureCause: refusal.failureCause } : {}),
            details: withExecutionRunStartFailureDetails(refusal.details, 'noRunCreated'),
          };
        }
        return unavailable('session_transport_resolution_failed');
      }
      if (!transport.ok) {
        const ownProcess = await readOwnProcessContext(transport.code, sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_START, request, opts);
        if (ownProcess) {
          const { startExecutionRun } = await import("@/session/services/executionRuns");
          return await withRequesterRunStartHandover(sessionId, opts, () => startExecutionRun({ ...ownProcess,
            request: withoutInheritedProfile(withSignInsBroughtAlong(sessionId, request, opts), opts) }), request);
        }
        return {
          ...refuseWithoutTransport(transport.code, sessionId, opts),
          ...(transport.candidates ? { candidates: transport.candidates } : {}),
          details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated'),
        };
      }
      const sendWithItsContent = () => sendRunWithItsContent('execution.run.start', readExecutionRunTransportMachineId(transport), transport.sessionId, request, opts);
      const review = request.intent === 'review' ? await sendWithItsContent() : null;
      if (review) return review.result;
      if (localActionContext && readExecutionRunTransportMachineId(transport) !== params.machineActionDirectTargetTransport?.machineId) {
        return unavailable('direct_machine_mismatch');
      }
      const admittedMachineId = normalizeStringValue(opts?.exactMachineId);
      if (
        admittedMachineId
        && readExecutionRunTransportMachineId(transport) !== admittedMachineId
      ) {
        return unavailable('admitted_machine_mismatch');
      }
      const resumed = await resumeInactiveSessionTransport({
        transport,
        localId: `execution.run.start:${randomUUID()}`,
        effectActionId: 'execution.run.start',
        ...(opts?.authority ? { executionAuthority: opts.authority } : {}),
        ...(opts?.signal ? { signal: opts.signal } : {}),
        waitForReady: true,
      });
      if (!resumed.ok) {
        return {
          ...unavailable('session_resume_failed'),
          message: resumed.message,
          ...(resumed.failureCause ? { failureCause: resumed.failureCause } : {}),
        };
      }
      if (localActionContext && !resolveLocalSessionRpcRoute({ sessionId, method: SESSION_RPC_METHODS.EXECUTION_RUN_START,
        token: params.token, ...executionRunAuthorityCeiling(opts), localActionContext })) {
        return unavailable('local_session_rpc_unavailable');
      }
      // The account goes to the running Session, so a stopped one was started again first.
      const withAccount = request.intent === 'review' ? null : await sendWithItsContent();
      if (withAccount) return withAccount.result;
      request = withSignInsBroughtAlong(transport.sessionId, request, opts);
      const { startExecutionRun } = await import("@/session/services/executionRuns");
      const started = await withRequesterRunStartHandover(transport.sessionId, opts, () => startExecutionRun({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...rpcAuthority,
        // This Start is already decided here; its profile goes on deciding inside the Run.
        localActionContext: localActionContext && { ...localActionContext, bypassApprovals: true },
        request: localActionContext ? withoutInheritedProfile(request, opts) as typeof request : request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      }), request);
      if (started.ok && opts?.onStartMachine) {
        const machineId = readExecutionRunTransportMachineId(transport);
        if (machineId) opts.onStartMachine(machineId);
      }
      return started;
    },
    executionRunList: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_LIST,
          request,
          opts,
        );
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { candidates: transport.candidates } : {}) };
      }
      const { listExecutionRuns } = await import("@/session/services/executionRuns");
      return await listExecutionRuns({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...executionRunAuthorityCeiling(opts),
        ...admittedRunReader(opts),
        request,
        skipLiveRpc: transport.rawSession.active === false,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunGet: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_GET,
          request,
          opts,
        );
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { candidates: transport.candidates } : {}) };
      }
      const retained = await observeInactiveAttachedRun(EXECUTION_RUN_GET_ACTION_ID_V1, transport,
        ExecutionRunGetRequestSchema.parse(request), opts);
      if (retained) return retained.ok ? { ok: true, data: retained.result } : retained;
      const { getExecutionRun } = await import("@/session/services/executionRuns");
      return await getExecutionRun({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...executionRunAuthorityCeiling(opts),
        ...admittedRunReader(opts),
        request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    detachedExecutionRunSend: async (sessionId, request, opts) => {
      if (sessionId === null) return await callDetachedExecutionRunRpc(
        sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_SEND, { ...request, sessionId }, opts,
      );
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      const input = { ...request, sessionId };
      const ownProcess = !transport.ok && request.resume === true
        ? await readOwnProcessContext(transport.code, sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_SEND, input, opts) : null;
      const { sendExecutionRunMessage } = await import('@/session/services/executionRuns');
      if (ownProcess) return await withRequesterRunStartHandover(sessionId, opts,
        () => sendExecutionRunMessage({ ...ownProcess, request: input }), undefined, true);
      if (!transport.ok) return refuseWithoutTransport(transport.code, sessionId, opts);

      // Preserve the request ID even when this daemon can resolve a public transport for the Session.
      const admittedTurn = request.resume === true ? readAdmittedResumeContext(transport.sessionId, opts) : undefined;
      const localRoute = admittedTurn && resolveLocalSessionRpcRoute({
        sessionId: transport.sessionId, method: SESSION_RPC_METHODS.EXECUTION_RUN_SEND, request: input, token: params.token,
        ...executionRunAuthorityCeiling(opts), localActionContext: admittedTurn,
      });
      const turn = localRoute ? { ok: true as const, localActionContext: admittedTurn }
        : await resolveExecutionRunTurnContext(transport.sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_SEND, opts);
      if (!turn.ok) return turn;
      return await withRequesterRunStartHandover(transport.sessionId, opts, () => sendExecutionRunMessage({
        ...transport, token: params.token, sessionId: transport.sessionId, localActionContext: turn.localActionContext,
        ...(turn.localActionContext ? executionRunAuthorityCeiling(opts) : sessionRpcAuthority('execution.run.send', opts)),
        request: { ...input, sessionId: transport.sessionId }, ...(opts?.signal ? { signal: opts.signal } : {}),
      }), undefined, request.resume === true ? true : undefined);
    },
    executionRunEnsure: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE,
          request,
          opts,
        );
      }
      const rpcAuthority = sessionRpcAuthority('execution.run.ensure', opts);
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { details: transport.candidates } : {}) };
      }
      if (request.resume === true) {
        const refused = await startRunSession(transport, 'execution.run.ensure', opts);
        if (refused) return refused;
      }
      const { ensureExecutionRun } = await import("@/session/services/executionRuns");
      return await ensureExecutionRun({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...rpcAuthority,
        request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunEnsureOrStart: async (sessionId, request, opts) => {
      if (sessionId === null) {
        if (!request.runId && params.machineActionDirectTargetTransport) {
          return await ensureOrStartThroughStart(actionDeps.executionRunStart, sessionId, request.start, opts);
        }
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE_OR_START,
          request,
          opts,
        );
      }
      if (!request.runId && requiresDirectExecutionRunTransport(opts) && (params.machineActionDirectTargetTransport
        || isUnapprovedWorkForAnotherPersonV1(opts?.runtimeAccountContext))) {
        return await ensureOrStartThroughStart(actionDeps.executionRunStart, sessionId, request.start, opts);
      }
      const rpcAuthority = sessionRpcAuthority('execution.run.ensure_or_start', opts);
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { details: transport.candidates } : {}) };
      }
      const { ensureOrStartExecutionRun } = await import("@/session/services/executionRuns");
      return await ensureOrStartExecutionRun({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...rpcAuthority,
        // Home's own admission names the person here; a named Run keeps the one it was started for.
        localActionContext: undefined,
        request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunStreamStart: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_START,
          request,
          opts,
        );
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { details: transport.candidates } : {}) };
      }
      const turn = await resolveExecutionRunTurnContext(transport.sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_START, opts);
      if (!turn.ok) return turn;
      const { startExecutionRunStream } = await import("@/session/services/executionRuns");
      return await startExecutionRunStream({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...executionRunAuthorityCeiling(opts),
        localActionContext: turn.localActionContext,
        request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunStreamRead: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_READ,
          request,
          opts,
        );
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { details: transport.candidates } : {}) };
      }
      const { readExecutionRunStream } = await import("@/session/services/executionRuns");
      return await readExecutionRunStream({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...executionRunAuthorityCeiling(opts),
        request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunStreamCancel: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_CANCEL,
          request,
          opts,
        );
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { details: transport.candidates } : {}) };
      }
      const { cancelExecutionRunStream } = await import("@/session/services/executionRuns");
      return await cancelExecutionRunStream({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...executionRunAuthorityCeiling(opts),
        request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunCancelTurn: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_CANCEL_TURN_V1, request, opts);
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) return { ok: false, code: transport.code };
      const { callSessionRpc } = await import("@/session/transport/rpc/sessionRpc");
      return await callSessionRpc({
        ...transport, token: params.token, sessionId: transport.sessionId,
        method: SESSION_RPC_METHODS.EXECUTION_RUN_CANCEL_TURN_V1, request,
        ...executionRunAuthorityCeiling(opts),
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunStop: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_STOP,
          request,
          opts,
        );
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { candidates: transport.candidates } : {}) };
      }
      const { stopExecutionRun } = await import("@/session/services/executionRuns");
      return await stopExecutionRun({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...(request.sideQuestion === true ? sessionRpcAuthority('execution.run.stop', opts) : executionRunAuthorityCeiling(opts)),
        request,
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
    executionRunAction: async (sessionId, request, opts) => {
      if (sessionId === null) {
        return await callDetachedExecutionRunRpc(
          sessionId,
          SESSION_RPC_METHODS.EXECUTION_RUN_ACTION,
          withoutNamedReview(request),
          opts,
          request,
        );
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        const ownProcess = await readOwnProcessContext(transport.code, sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_ACTION, request, opts);
        if (ownProcess) {
          const { executeExecutionRunAction } = await import("@/session/services/executionRuns");
          return await withRequesterRunStartHandover(sessionId, opts, () => executeExecutionRunAction({ ...ownProcess, request: withoutNamedReview(request) }));
        }
        return { ...refuseWithoutTransport(transport.code, sessionId, opts), ...(transport.candidates ? { candidates: transport.candidates } : {}) };
      }
      if (isReviewRunStartActionIdV1(request.actionId)) {
        const refused = await startRunSession(transport, 'execution.run.action', opts);
        if (refused) return refused;
      }
      const signed = await sendRunWithItsContent('execution.run.action', readExecutionRunTransportMachineId(transport), transport.sessionId, request, opts);
      if (signed) return signed.result;
      const turn = await resolveExecutionRunTurnContext(transport.sessionId, SESSION_RPC_METHODS.EXECUTION_RUN_ACTION, opts);
      if (!turn.ok) return turn;
      const { executeExecutionRunAction } = await import("@/session/services/executionRuns");
      return await withRequesterRunStartHandover(transport.sessionId, opts, () => executeExecutionRunAction({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        localActionContext: turn.localActionContext,
        ...(!turn.localActionContext && request.actionId === SIDE_QUESTION_PROMOTE_ACTION_ID
          ? sessionRpcAuthority('execution.run.action', opts) : executionRunAuthorityCeiling(opts)),
        request: withoutNamedReview(request),
        ...(opts?.signal ? { signal: opts.signal } : {}),
      }));
    },
    executionRunPermissionRespond: async (request, context) => {
      if (!await isMachineActionServerScopeCurrent({ serverId: context.serverId, machineId: context.executionRunTargetMachineId, context, signal: context.signal })) {
        return { ok: false, errorCode: 'server_scope_mismatch', error: 'server_scope_mismatch' };
      }
      // A token's answer goes the way of its other calls to a background Run, so the computer decides whose Run it is.
      if (context.externalActionCredential) {
        return await callDetachedExecutionRunRpc(null, RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND, request,
          buildExecutionRunCallOptions(context.authority, context.serverId ?? null, context.signal, context.defaultSessionId,
            context.executionRunTargetMachineId, undefined, undefined, context));
      }
      const target = await resolveExecutionRunMachineTarget(null, {
        targetMachineId: context.executionRunTargetMachineId,
        originSessionId: context.defaultSessionId,
        serverId: context.serverId,
        signal: context.signal,
      });
      if (!target.ok) return { ok: false, errorCode: target.errorCode, error: describeExecutionRunTransportNextStep(target.errorCode) ?? target.errorCode };
      const direct = params.machineActionDirectTargetTransport;
      if (direct?.machineId === target.machineId) {
        return readMachineActionRpcResult(await direct.invoke(RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND, request, {
          ...(context.signal ? { signal: context.signal } : {}),
          localActionContext: { ...context,
            executionRunTargetMachineId: context.executionRunTargetMachineId ?? undefined },
        }));
      }
      if (!params.credentials) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const { callExactMachineRpc } = await import("@/session/transport/rpc/machineRpc");
      return readMachineActionRpcResult(await callExactMachineRpc({
        credentials: params.credentials,
        machineId: target.machineId,
        serverUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
        method: RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND,
        request,
        ...executionRunAuthorityCeiling(context),
        ...(context.signal ? { signal: context.signal } : {}),
      }));
    },
    executionRunWait: async (sessionId, request, opts) => {
      if (sessionId === null) {
        if (!params.credentials) return { ok: false, code: 'not_authenticated' };
        const target = await resolveExecutionRunMachineTarget(sessionId, opts);
        if (!target.ok) return { ok: false, code: target.errorCode, message: describeExecutionRunTransportNextStep(target.errorCode) };
        const [{ waitForExecutionRun }, { normalizeExecutionRunWaitTimeoutMs }] = await Promise.all([import("@/session/services/executionRuns"), import("@/session/services/executionRunWaitTiming")]);
        return await waitForExecutionRun({ credentials: params.credentials, machineId: target.machineId,
          serverUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
          ...executionRunAuthorityCeiling(opts), runId: request.runId,
          timeoutMs: normalizeExecutionRunWaitTimeoutMs(request.timeoutSeconds),
          ...(request.condition ? { condition: request.condition } : {}),
          ...(request.after ? { after: ExecutionRunGetResponseSchema.parse(request.after) } : {}),
          ...(opts?.onSnapshot ? { onSnapshot: opts.onSnapshot } : {}),
          ...(opts?.signal ? { signal: opts.signal } : {}),
          ...(params.machineActionDirectTargetTransport?.machineId === target.machineId || requiresDirectExecutionRunTransport(opts)
            ? { invokeWait: (request: unknown, signal?: AbortSignal) =>
            callDetachedExecutionRunRpc(null, SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, request,
              { ...opts, exactMachineId: target.machineId, ...(signal ? { signal } : {}) }) } : {}),
        });
      }
      const transport = await resolveTransportForSession(sessionId, opts?.signal);
      if (!transport.ok) {
        return { ok: false, code: transport.code, ...(transport.candidates ? { candidates: transport.candidates } : {}) };
      }

      if (!opts?.onSnapshot && (request.condition === undefined || request.condition === 'terminal')) {
        const retained = await observeInactiveAttachedRun(EXECUTION_RUN_WAIT_ACTION_ID_V1, transport, request, opts);
        if (retained) return retained.ok ? ExecutionRunWaitResultSchema.parse(retained.result) : retained;
      }
      const [{ waitForExecutionRun }, { normalizeExecutionRunWaitTimeoutMs }] = await Promise.all([import("@/session/services/executionRuns"), import("@/session/services/executionRunWaitTiming")]);
      return await waitForExecutionRun({
        ...transport,
        token: params.token,
        sessionId: transport.sessionId,
        ...executionRunAuthorityCeiling(opts),
        ...admittedRunReader(opts),
        runId: request.runId,
        timeoutMs: normalizeExecutionRunWaitTimeoutMs(request.timeoutSeconds),
        ...(request.condition ? { condition: request.condition } : {}),
        ...(request.after ? { after: ExecutionRunGetResponseSchema.parse(request.after) } : {}),
        ...(opts?.onSnapshot ? { onSnapshot: opts.onSnapshot } : {}),
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
    },
  };
  return { actionDeps, callDetachedExecutionRunRpc, readExecutionRunTransportMachineId };
}
