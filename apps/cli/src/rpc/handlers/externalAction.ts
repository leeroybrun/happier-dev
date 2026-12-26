import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { createExternalActionDaemonDispatchResponse, ExternalActionDaemonDispatchRequestSchema, EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, prepareExternalActionResponseEnvelopeV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { ActionExecuteResult, ExternalActionDaemonDispatchRequest, ExternalActionDaemonDispatchResultV1 } from '@happier-dev/protocol';
import type { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { isSocketRpcActionApiServerOriginAuthorizationContext } from '@happier-dev/protocol/socketRpc';
import { RPC_ERROR_CODES, RPC_ERROR_MESSAGES } from '@happier-dev/protocol/rpcErrors';

import type { RpcHandlerContext, RpcHandlerRegistrar } from '@/api/rpc/types';
import type {
  ExternalActionExecutor,
  ResolveExternalActionTarget,
  ResolveExternalActionEncryption,
  VerifyExternalActionExecutionAuthorization,
  PrepareExternalActionRequesterAccountContext,
} from '@/daemon/externalActions/executeExternalAction';
import { executeExternalAction } from '@/daemon/externalActions/executeExternalAction';
import { UNAVAILABLE_ON_SOMEONE_ELSES_COMPUTER_MESSAGE } from '@/api/externalActionExecutionAuthorization';
import { traceExternalActionStage } from '@/daemon/externalActions/externalActionPhase';
import type { ExternalActionTargetRefusalCode, ExternalActionTargetRefusalPhase } from '@happier-dev/protocol/actions/externalActionHttpError';
import { isGuestApiTokenActionCustody, isGuestApiTokenLocalHistoryRead, isRetainedSessionAccountActionCustody } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { isManagedControllerCodecActionV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { REVIEW_START_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import type { RestrictedMachineCredentialScopeV1 } from '@happier-dev/protocol/auth/authToken';
import { isDelegatedPresetStartV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { matchesInstalledRestrictedActionScope, matchesInstalledRestrictedSpawnScope } from '@/auth/restrictedMachineCredentialScope';

/** Receiving custody is host-private and never replaces the approved origin. */
export type ExternalActionApprovalReplay = ReturnType<typeof createActionExecutor>['replayApprovedApprovalRequest'];

export type ExternalActionRpcRegistrationOptions = Readonly<{
  machineId: string;
  /** Set only by a receiver that executes inside exactly one Session. */
  sessionId?: string;
  currentServerId: string;
  currentServerHttpBaseUrl?: string;
  resolveAccountId: (signal?: AbortSignal) => Promise<string | null>;
  resolveInstallationId: () => string | null;
  resolveRestrictedMachineScope?: () => RestrictedMachineCredentialScopeV1 | null | undefined;
  verifyExecutionAuthorization: VerifyExternalActionExecutionAuthorization;
  resolveTarget: ResolveExternalActionTarget;
  executor: ExternalActionExecutor & Partial<Pick<ReturnType<typeof createActionExecutor>,
    'continueConfidentialApprovalRequest'>> & Readonly<{ replayApprovedApprovalRequest?: ExternalActionApprovalReplay }>;
  resolveEncryption?: ResolveExternalActionEncryption;
  admitPlainOwnAccount?: Parameters<typeof executeExternalAction>[0]['admitPlainOwnAccount'];
  prepareRequesterAccountContext?: PrepareExternalActionRequesterAccountContext;
  invokeResource?: Parameters<typeof executeExternalAction>[0]['invokeResource'];
  approvalAcknowledgement?: Parameters<typeof executeExternalAction>[0]['approvalAcknowledgement'];
  externalActionMachineRequestPrivateKey?: string | Uint8Array;
  acquirePluginRuntimeRegistryLease?: Parameters<typeof executeExternalAction>[0]['acquirePluginRuntimeRegistryLease'];
  resolvePluginExecutionOriginContext?: Parameters<typeof executeExternalAction>[0]['resolvePluginExecutionOriginContext'];
  resolveAccountPluginExecutionSelection?: Parameters<typeof executeExternalAction>[0]['resolveAccountPluginExecutionSelection'];
}>;

/** Shared Action-owner dependencies; transport adapters add only identity facts. */
export type ExternalActionIngressOwner = Readonly<Pick<
  ExternalActionRpcRegistrationOptions,
  | 'currentServerId'
  | 'currentServerHttpBaseUrl'
  | 'prepareRequesterAccountContext'
  | 'resolveTarget'
  | 'executor'
  | 'resolveEncryption'
  | 'admitPlainOwnAccount'
  | 'externalActionMachineRequestPrivateKey'
  | 'acquirePluginRuntimeRegistryLease'
  | 'resolvePluginExecutionOriginContext'
  | 'resolveAccountPluginExecutionSelection'
  | 'invokeResource'
  | 'approvalAcknowledgement'
>>;

function forbidden() {
  return {
    error: RPC_ERROR_MESSAGES.FORBIDDEN,
    errorCode: RPC_ERROR_CODES.FORBIDDEN,
  };
}

type ExternalActionDaemonRelayResponse = Extract<
  ExternalActionDaemonDispatchResultV1,
  Readonly<{ kind: 'response' }>
>;

type ExternalActionDaemonRelayAdmissionResult = ExternalActionDaemonRelayResponse | Readonly<{
  kind: 'invalid_request';
  errorCode: ExternalActionTargetRefusalCode;
  requestId: string;
  phase: ExternalActionTargetRefusalPhase;
}>;

function response(
  request: ExternalActionDaemonDispatchRequest,
  execution: ActionExecuteResult,
): ExternalActionDaemonRelayResponse {
  return createExternalActionDaemonDispatchResponse(
    prepareExternalActionResponseEnvelopeV1({
      v: 1,
      actionId: request.actionId,
      ...(request.envelope.requestId === undefined ? {} : { requestId: request.envelope.requestId }),
      execution,
    }),
  );
}

function refuseTarget(request: ExternalActionDaemonDispatchRequest, phase: ExternalActionTargetRefusalPhase): ExternalActionDaemonRelayAdmissionResult {
  const errorCode = phase === 'target_requester_context' ? 'requester_account_context_unavailable' : 'target_not_local';
  if (request.envelope.v === 2) {
    return {
      kind: 'invalid_request',
      errorCode,
      requestId: request.envelope.requestId,
      phase,
    };
  }
  return response(request, {
    ok: false,
    errorCode,
    error: phase === 'target_requester_context' ? UNAVAILABLE_ON_SOMEONE_ELSES_COMPUTER_MESSAGE : errorCode,
    details: { phase },
  });
}

export function registerExternalActionRpcHandler(
  rpc: RpcHandlerRegistrar,
  options: ExternalActionRpcRegistrationOptions,
): void {
  const register = (method: typeof EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1 | typeof RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW) =>
    rpc.registerHandler(method, async (raw, context) => {
    const sender = method === RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW ? context?.sendHostResourceWatchFrame : undefined;
    if (method === RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW && !sender) return forbidden();
    // RpcHandlerManager also rejects this before dispatch. Keep the assertion
    // at the receiver so an in-process registrar cannot bypass the closed
    // server-origin transport contract.
    if (!isSocketRpcActionApiServerOriginAuthorizationContext(context?.authorization)) {
      return forbidden();
    }
    const parsed = ExternalActionDaemonDispatchRequestSchema.safeParse(raw);
    if (!parsed.success) return forbidden();
    const request = parsed.data;
    const trace = (stage: string) => traceExternalActionStage(request.actionId, request.envelope.requestId, stage, context?.transportRequestId);
    trace('rpc.received');
    if (
      request.placement.machineId !== options.machineId
      || request.placement.target.machineId !== options.machineId
    ) {
      return refuseTarget(request, 'target_placement');
    }
    if (!request.executionAuthorization || !options.externalActionMachineRequestPrivateKey) {
      return forbidden();
    }

    const signal = context?.signal;
    let accountId: string | null;
    try {
      trace('rpc.account_resolution.begin');
      accountId = await options.resolveAccountId(signal);
    } catch {
      accountId = null;
    }
    trace('rpc.account_resolution.end');
    const installationId = options.resolveInstallationId();
    const binding = request.executionAuthorization.binding;
    const restrictedMachineScope = options.resolveRestrictedMachineScope?.();
    const installedRestrictedSpawn = options.sessionId === undefined && matchesInstalledRestrictedSpawnScope(
      restrictedMachineScope, request.executionAuthorization,
    );
    // Home admitted a member's start with a Team Preset; it brings its own one-use codec, never the member's sign-in.
    const delegatedPresetStart = options.sessionId === undefined && isDelegatedPresetStartV1(binding);
    const requiresInstalledSpawn = binding.restrictedSessionSpawnCodec === true
      || (!delegatedPresetStart && (binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 || binding.actionId === REVIEW_START_ACTION_ID_V1)
        && binding.restrictedTarget === true);
    const machineAdmission = context?.machineAdmission;
    const tokenAdmission = 'credentialId' in binding && machineAdmission !== undefined
      && machineAdmission.actorAccountId === binding.accountId
      && machineAdmission.custodianAccountId === binding.custodianAccountId
      && machineAdmission.machineId === binding.machineId
      && machineAdmission.installationId === binding.installationId;
    // A Home-admitted Local History PAT read uses the executor's requester
    // metadata projection. It does not open the requester's Account Settings.
    const tokenLocalHistoryRead = tokenAdmission && isGuestApiTokenLocalHistoryRead(binding);
    const guestApiToken = tokenAdmission && options.prepareRequesterAccountContext !== undefined && isGuestApiTokenActionCustody(binding);
    const refusedTargetPhase = signal?.aborted ? 'target_cancelled'
      : accountId !== binding.custodianAccountId ? 'target_custodian'
      : installationId !== binding.installationId ? 'target_installation'
      // A Restricted computer takes only the starts that bring no sign-in, its own person's included, and what follows one up.
      : requiresInstalledSpawn && !installedRestrictedSpawn || restrictedMachineScope !== undefined
        && !matchesInstalledRestrictedActionScope(restrictedMachineScope, request.executionAuthorization) ? 'target_requester_context'
      // Shared Account effects need requester-owned dependency ports. Managed
      // effects instead open their exact invocation-only controller codec in
      // the execution owner below; they must not require requester Account keys.
      : (accountId !== request.principal.accountId
        && !installedRestrictedSpawn
        && !delegatedPresetStart
        && !tokenLocalHistoryRead
        && !guestApiToken
        && !isManagedControllerCodecActionV1(request.executionAuthorization.binding)
        && request.executionAuthorization.binding.restrictedReviewStartCodec !== true
        && (!options.prepareRequesterAccountContext || !request.executionAuthorization.requesterAccountContext
          && !isRetainedSessionAccountActionCustody(request.executionAuthorization.binding))) ? 'target_requester_context' : null;
    if (refusedTargetPhase) {
      return refuseTarget(request, refusedTargetPhase);
    }

    const result = await executeExternalAction({
      actionId: request.actionId,
      envelope: request.envelope,
      principal: request.principal,
      currentMachineId: options.machineId,
      ...(options.sessionId === undefined ? {} : { currentSessionId: options.sessionId }),
      currentServerId: options.currentServerId,
      // Admitted above: both equal the binding's custodian/installation.
      currentAccountId: accountId ?? undefined,
      currentServerHttpBaseUrl: options.currentServerHttpBaseUrl,
      prepareRequesterAccountContext: options.prepareRequesterAccountContext,
      currentInstallationId: installationId ?? undefined,
      // HTTP-port reconstruction reuses this ingress's admitted root. Keep
      // installation retirement local; fresh effect admission stays below.
      isInstallationCurrent: () => options.resolveInstallationId() === installationId,
      verifyExecutionAuthorization: async (input) => {
        if (options.resolveInstallationId() !== installationId) return false;
        const current = await options.verifyExecutionAuthorization(input);
        return current && options.resolveInstallationId() === installationId;
      },
      resolveEncryption: options.resolveEncryption,
      admitPlainOwnAccount: options.admitPlainOwnAccount,
      resolveTarget: options.resolveTarget,
      executor: options.executor,
      approvalAcknowledgement: options.approvalAcknowledgement,
      ...(request.observeSessionBirth ? { observeSessionBirth: true } : {}),
      invokeResource: options.invokeResource,
      ...(sender ? { sendHostResourceWatchFrame: sender } : {}),
      acquirePluginRuntimeRegistryLease: options.acquirePluginRuntimeRegistryLease,
      resolvePluginExecutionOriginContext: options.resolvePluginExecutionOriginContext,
      resolveAccountPluginExecutionSelection: options.resolveAccountPluginExecutionSelection,
      executionAuthorization: request.executionAuthorization,
      sessionCollectorSource: request.sessionCollectorSource,
      externalActionMachineRequestPrivateKey: options.externalActionMachineRequestPrivateKey,
      transportRequestId: context?.transportRequestId,
      ...(context?.machineAdmission ? { machineAdmission: context.machineAdmission } : {}),
      ...(context?.ownerShareUnlisted ? { ownerShareUnlisted: true } : {}),
      ...(signal ? { signal } : {}),
    });
    trace('rpc.completed');
    if (result.kind === 'invalid_request') return result;
    return createExternalActionDaemonDispatchResponse(result.prepared);
  });
  register(EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1);
  if (options.invokeResource) register(RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW);
}
