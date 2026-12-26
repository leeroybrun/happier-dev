import { readActiveMachineId } from '@/daemon/machineIdentity/machineRegistrationStore';
import type { ResolvedSessionTransport } from '../actions/cliActionDeps/types';
import type { CliActionDepsParams, CurrentMachineControlIdentity } from '../actions/cliActionDeps/types';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { SESSION_ROLLBACK_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { type SessionActionRpcOriginV1 } from '@happier-dev/protocol/socketRpc';
import { resolveSessionRoleRpcOrigin } from '../actions/sessionRoleRpcOrigin';
import type { SessionBridgeLifecycleHookEventIdV1, ActionExecutorContext } from '@happier-dev/protocol';
import { RoleActionRefusalV1 } from '@happier-dev/protocol/prompts/roles/accountRoleActions';
import { configuration } from '@/configuration';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { isAuthenticationError, readHomeRefusalCode } from '@/api/client/httpStatusError';
import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import type { getPreferredHostName } from '@/daemon/machine/metadata';
import { createCliBoundSessionMetadataReader } from '../actions/resolveCliActionCallerSession';
import type { requestInactiveSessionResume } from '@/session/services/requestInactiveSessionResume';
import { type SessionResumeRequestV1 } from '@happier-dev/protocol/sessions/control/sessionResumeRequestV1';
import type { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { enqueueSessionOpenRequest, waitForRequestedSessionStart } from '@/session/services/enqueueSessionOpenRequest';
import { isActionRefusedWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { readSessionStopHoldCauseV1, resolveSessionResumeControlIntent } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import type { callSessionRpc, resolveSessionRpcContent } from '@/session/transport/rpc/sessionRpc';
import { executionRunAuthorityCeiling } from '@/session/transport/rpc/machineRpc';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readSignedSessionActionRpcV1 } from '@happier-dev/protocol/rpc/socketSessionAuthorization';
import { buildRunScopedExecutionPermissionRequestId } from '@happier-dev/protocol/execution/runs/runPrimitives';
import { readActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readMachineActionRpcResult } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { isRpcError, readRpcErrorCode, RpcError } from '@happier-dev/protocol/rpcErrors';
import { isRpcRequestOutcomeUnknown } from '@happier-dev/sync-client/rpc/rpcDisposition';
import type { getSessionHostBridge } from '@/agent/runtime/bridges/session/SessionHostBridge';
import { readAuthenticatedServerIdentityIdFromFeaturesSnapshot, type CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import type { CliMachineActionCall } from '@/session/actions/cliActionDeps/machineTransport';
import type { CliProjectAdmission } from '@/session/actions/cliActionDeps/projectAdmission';
import type { InactiveSessionResumeResult } from '@/session/services/requestInactiveSessionResume';
import { readRequesterAccountActionTransportContext, resolveReceivedSessionRequester } from '@/daemon/sessionEncryption/requesterAccountActionContext';

type LifecycleHookSessionContext = Readonly<{
    machineId?: string;
    cwd?: string;
    workspaceId?: string;
  }>;
export type SessionRpcAuthority = Pick<Parameters<typeof callSessionRpc>[0], 'authorityCeiling' | 'externalAction'>;
type SessionActionTransportResolution = (ResolvedSessionTransport & Readonly<{ homeServerIdentityId: string | null }>)
  | Readonly<{ ok: false; code: string; candidates?: string[] }>;

export function createSessionRpcAuthority(
  params: Pick<CliActionDepsParams, 'externalActionMachineInstallationId' | 'externalActionMachineRequestPrivateKey'>,
): (effectActionId: string, context?: ActionExecutorContext) => SessionRpcAuthority {
  return (effectActionId, context) => {
    const ceiling = executionRunAuthorityCeiling(context);
    if (!context || (context.externalActionCredential === undefined && context.externalActionExecutionAuthorization === undefined)) return ceiling;
    if (!context.externalActionExecutionAuthorization || !context.externalActionTarget
      || !params.externalActionMachineInstallationId || !params.externalActionMachineRequestPrivateKey) {
      throw new RpcError('not_authenticated', 'not_authenticated');
    }
    return { ...ceiling, externalAction: {
      context,
      effectActionId,
      installationId: params.externalActionMachineInstallationId,
      privateKey: params.externalActionMachineRequestPrivateKey,
    } };
  };
}

export type CliSessionActionTransport = Readonly<{
  sessionRpcAuthority: (effectActionId: string, context?: ActionExecutorContext) => SessionRpcAuthority;
  readTransportSessionOwnerMetadata: (transport: ResolvedSessionTransport, context?: ActionExecutorContext) => ReturnType<typeof tryDecryptSessionOwnerMetadataView>;
  readCurrentMachineControlIdentity: () => Promise<CurrentMachineControlIdentity>;
  resolveTransportForSession: (idOrPrefix: string, signal?: AbortSignal, caller?: Readonly<{ context: ActionExecutorContext; actionId: ActionId }>, expectedSessionAddress?: ActionExecutorContext['expectedSessionAddress']) => Promise<SessionActionTransportResolution>;
  resumeInactiveSessionTransport: (input: Readonly<{
    transport: ResolvedSessionTransport;
    localId: string;
    effectActionId: 'execution.run.start' | 'session.open' | 'session.user_action.answer' | 'session.message.send' | typeof SESSION_ROLLBACK_ACTION_ID_V1;
    context?: ActionExecutorContext;
    /** Admitted invocation authority when the caller has no Session-Resume context to lend. */
    executionAuthority?: ActionExecutorContext['authority'];
    signal?: AbortSignal;
    waitForReady?: boolean;
    approvedNewDirectoryCreation?: boolean;
    resumeRequest?: SessionResumeRequestV1;
  }>) => Promise<InactiveSessionResumeResult>;
  callSessionRpcForTransport: (transport: ResolvedSessionTransport, methodSuffix: string, request: unknown, signal?: AbortSignal, timeoutMs?: number | null, authority?: SessionRpcAuthority) => Promise<unknown>;
  readSessionActionRpcOrigin: (method: string, context: ActionExecutorContext) => SessionActionRpcOriginV1;
  callSessionActionRpc: (transport: ResolvedSessionTransport, method: string, input: unknown, context: ActionExecutorContext) => Promise<unknown>;
  callLiveSessionActionRpc: (sessionId: string, method: string, input: unknown, context: ActionExecutorContext, actionId: ActionId) => Promise<unknown>;
  dispatchSessionLifecycleHookEvent: (event: Readonly<{
    eventId: SessionBridgeLifecycleHookEventIdV1;
    happySessionId: string;
    backendTarget?: string;
    exactSessionContext?: LifecycleHookSessionContext;
    payload: Record<string, unknown>;
  }>) => Promise<void>;
  callResolvedSessionRpc: (sessionId: string, method: string, request: unknown, signal?: AbortSignal) => Promise<unknown>;
}>;
export function createCliSessionActionTransport(
  params: CliActionDepsParams,
  { callMachineAction, normalizeStringValue, readCurrentSessionMetadata, readServerFeaturesSnapshot, resolveCurrentSessionValue, resolveServerRequestHeaders, withProjectHome }: Readonly<{
    callMachineAction: CliMachineActionCall;
    normalizeStringValue: (value: unknown) => string | null;
    readCurrentSessionMetadata: ReturnType<typeof createCliBoundSessionMetadataReader>;
    readServerFeaturesSnapshot: () => Promise<CliServerFeaturesSnapshot | undefined>;
    resolveCurrentSessionValue: (key: 'path' | 'host' | 'machineId', signal?: AbortSignal) => Promise<string | null>;
    resolveServerRequestHeaders: (context: ActionExecutorContext | undefined, effectActionId: string, request: Readonly<{ method: string; path: string; body?: unknown }>) => Readonly<Record<string, string>> | null;
    withProjectHome: CliProjectAdmission['withProjectHome'];
  }>,
): CliSessionActionTransport {
  // Another person's work runs only as their own admitted Account; the installed Account never stands in.
  // Without their custody the refusal names that cause, as the Session's own lifecycle owner does.
  const credentialsForRequester = (context?: ActionExecutorContext) => {
    const requester = readRequesterAccountActionTransportContext(context?.externalActionExecutionAuthorization);
    if (requester) return { credentials: requester.credentials, code: 'not_authenticated' } as const;
    return resolveReceivedSessionRequester(context) === 'unavailable'
      ? { credentials: null, code: 'requester_session_custody_unavailable' } as const
      : { credentials: params.credentials ?? null, code: 'not_authenticated' } as const;
  };

  const readTransportSessionOwnerMetadata = (transport: ResolvedSessionTransport, context?: ActionExecutorContext) => {
    const { credentials } = credentialsForRequester(context);
    return credentials ? tryDecryptSessionOwnerMetadataView({ credentials,
      accountEncryptionMode: transport.accountEncryptionCurrentness.mode, rawSession: transport.rawSession }) : null;
  };


  let currentMachineControlIdentityPromise: Promise<CurrentMachineControlIdentity> | null = null;

  const readCurrentMachineControlIdentity = async (): Promise<CurrentMachineControlIdentity> => {
    currentMachineControlIdentityPromise ??= (async () => {
      let machineId: string | null = null;
      try {
        machineId = await readActiveMachineId();
      } catch {
        machineId = null;
      }

      let host: string | null = null;
      try {
        const { getPreferredHostName } = await import("@/daemon/machine/metadata");
        host = normalizeStringValue(await getPreferredHostName());
      } catch {
        host = null;
      }

      return {
        machineId,
        host,
        homeDir: normalizeStringValue(homedir()),
      };
    })();
    return await currentMachineControlIdentityPromise;
  };

  const resolveTransportForSession = async (idOrPrefix: string, operationSignal?: AbortSignal,
    caller?: Readonly<{ context: ActionExecutorContext; actionId: ActionId }>,
    expectedSessionAddress?: ActionExecutorContext['expectedSessionAddress']): Promise<SessionActionTransportResolution> => {
    const signal = operationSignal ?? caller?.context.signal;
    signal?.throwIfAborted();
    const requester = credentialsForRequester(caller?.context);
    const credentials = requester.credentials;
    if (!credentials) {
      return { ok: false, code: requester.code };
    }

    const normalized = String(idOrPrefix ?? '').trim();
    if (!normalized) {
      return { ok: false, code: 'session_not_found' };
    }
    const serverFeaturesSnapshot = await readServerFeaturesSnapshot();
    const binding = caller?.context.externalActionExecutionAuthorization?.binding;
    const exactSessionAddress = expectedSessionAddress ?? caller?.context.expectedSessionAddress
      ?? (binding?.target.kind === 'session' && binding.actionId === caller?.actionId && readSignedSessionActionRpcV1(binding.actionId)
        ? { sessionId: binding.target.sessionId, serverId: binding.serverIdentityId } : undefined);
    const { resolveSessionTransportContext } = await import('@/session/services/resolveSessionTransportContext');
    const read = () => resolveSessionTransportContext({
      reason: 'session-action',
      credentials,
      idOrPrefix: normalized,
      ...(exactSessionAddress ? { expectedSessionAddress: exactSessionAddress } : {}),
      ...(caller?.context.actionRequestId ? { actionRequestId: caller.context.actionRequestId } : {}),
      ...(signal ? { signal } : {}),
      ...(caller ? { resolveAuthorizationHeaders: request => resolveServerRequestHeaders(caller.context,
        // Reference/manager reads prepare the admitted root. A preview's
        // described Action is not a second signed execution authority.
        caller.context.externalActionExecutionAuthorization?.binding.actionId ?? caller.actionId, request) } : {}),
      ...(serverFeaturesSnapshot ? { serverFeaturesSnapshot } : {}),
    });
    let resolved: Awaited<ReturnType<typeof read>>;
    try {
      resolved = await withProjectHome(read);
    } catch (error) {
      signal?.throwIfAborted();
      // Home's typed refusal of the signed read reaches the caller unchanged.
      if (!isAuthenticationError(error) || error instanceof SignedHomeAuthorizationHttpError) throw error;
      // The person can meet a Team's sign-in rule, so that refusal keeps its name.
      return { ok: false, code: readHomeRefusalCode(error) === 'team_authentication_required' ? 'team_authentication_required' : 'not_authenticated' };
    }
    if (!resolved.ok) {
      return {
        ok: false,
        code: resolved.code,
        ...(resolved.candidates ? { candidates: resolved.candidates } : {}),
      };
    }

    // A Session can move or lose access between Actions and between capability
    // preflight and admission. Resolve its current transport at each boundary.
    return { ...resolved, homeServerIdentityId: readAuthenticatedServerIdentityIdFromFeaturesSnapshot(serverFeaturesSnapshot) };
  };

  const resumeInactiveSessionTransport = async (input: Readonly<{
    transport: ResolvedSessionTransport;
    localId: string;
    effectActionId: 'execution.run.start' | 'session.open' | 'session.user_action.answer' | 'session.message.send' | typeof SESSION_ROLLBACK_ACTION_ID_V1;
    context?: ActionExecutorContext;
    /** Admitted invocation authority when the caller has no Session-Resume context to lend. */
    executionAuthority?: ActionExecutorContext['authority'];
    signal?: AbortSignal;
    waitForReady?: boolean;
    approvedNewDirectoryCreation?: boolean;
    resumeRequest?: SessionResumeRequestV1;
  }>): Promise<InactiveSessionResumeResult> => {
    if (input.transport.rawSession.active === true && !input.resumeRequest) {
      return { ok: true } as const;
    }
    if (!params.credentials) {
      return {
        ok: false,
        code: 'unsupported',
        message: 'Inactive session resume requires authentication',
      } as const;
    }
    const metadata = readTransportSessionOwnerMetadata(input.transport) ?? {};
    const selectedWorkspaceDirectory = input.effectActionId === 'session.open' && input.context?.authority === 'present_user'
      && input.resumeRequest?.attachMetadataIdentityPolicy === 'replace_with_runtime_identity'
      ? input.resumeRequest.directory : undefined;
    const resumeControls = input.resumeRequest ? (() => {
      const { type: _type, sessionId: _sessionId, directory: _directory,
        agentTarget: _agentTarget, backendTarget: _backendTarget,
        executionAuthorization: _executionAuthorization, initialTranscriptAfterSeq: _initialTranscriptAfterSeq,
        spawnNonce: _spawnNonce, initialGoal: _initialGoal,
        approvedNewDirectoryCreation: _approvedNewDirectoryCreation,
        attachMetadataIdentityPolicy: _attachMetadataIdentityPolicy, ...controls } = input.resumeRequest;
      return controls;
    })() : undefined;
    // A request can date an already admitted explicit Resume. Its payload cannot grant that authority.
    const authorization = input.resumeRequest?.executionAuthorization;
    const explicitResumeRequestedAt = input.effectActionId === 'session.open' && input.context?.authority === 'present_user'
      && authorization?.provenance === 'user_request' && authorization.requestId === input.localId
      ? authorization.requestedAt : undefined;
    const automaticWake = input.effectActionId === 'session.user_action.answer' || input.effectActionId === 'session.message.send'
      || input.effectActionId === SESSION_ROLLBACK_ACTION_ID_V1;
    // Answer, message and rewind may wake their lost host. Explicit Resume owns clearing Stop.
    const executionAuthority = automaticWake ? 'account_automation' as const : input.executionAuthority ?? input.context?.authority;
    const author = { ...(executionAuthority ? { executionAuthority } : {}),
      ...(!automaticWake && input.context ? { actionContext: input.context } : {}) };
    const { projectResumeActionFailure, requestInactiveSessionResume } = await import("@/session/services/requestInactiveSessionResume");
    const resumed = await requestInactiveSessionResume({
      credentials: params.credentials,
      sessionId: input.transport.sessionId,
      localId: input.localId,
      rawSession: input.transport.rawSession,
      metadata,
      ...author,
      ...(explicitResumeRequestedAt !== undefined ? { explicitResumeRequestedAt } : {}),
      ...(resumeControls ? { incomingOptions: resumeControls,
        ...(input.resumeRequest?.initialGoal ? { initialGoal: input.resumeRequest.initialGoal } : {}),
      } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      ...(input.waitForReady === true ? { waitForReady: true } : {}),
      ...(selectedWorkspaceDirectory ? { selectedWorkspaceDirectory } : {}),
      ...(input.approvedNewDirectoryCreation === true ? { approvedNewDirectoryCreation: true } : {}),
      machineRpcTransport: (method, request, options) => callMachineAction({
        machineId: normalizeStringValue(input.transport.rawSession.machineId) ?? normalizeStringValue(metadata.machineId) ?? '',
        method, request, ...options, exactMachine: true, requireCurrentMachine: true,
        ...(input.context ? { context: input.context, authority: input.context.authority } : {}),
        ...(input.effectActionId === SESSION_ROLLBACK_ACTION_ID_V1 && input.context?.externalActionExecutionAuthorization
          ? { authorization: { kind: 'session.write', sessionId: input.transport.sessionId } } : {}),
        effectActionId: input.effectActionId,
      }),
    });
    // A message is a request that waits at the Home; its sender decides what follows.
    if (resumed.ok || resumed.effectAttempted === true || input.resumeRequest || input.effectActionId === 'session.message.send') return resumed;
    const { sessionId, rawSession } = input.transport;
    const machineId = normalizeStringValue(rawSession.machineId) ?? normalizeStringValue(metadata.machineId);
    const intent = resolveSessionResumeControlIntent({ rawSession, metadata, ...author });
    if (!machineId || intent !== 'person' && intent !== 'manager' && intent !== 'automatic') return resumed;
    const signal = input.signal ? { signal: input.signal } : {};
    // Nothing answers on a computer that is off, and the Home's words for that differ by whose it is. Its own row says so for both.
    const { describeOfflineSessionMachine } = await import('@/api/machine/resolveCurrentAccountMachineTarget');
    const { credentials } = params;
    const describeOffline = () => describeOfflineSessionMachine({ credentials, machineId,
      serverHttpBaseUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(), ...signal });
    const offline = await describeOffline();
    input.signal?.throwIfAborted();
    if (offline) return { ok: false, code: 'machine_offline', effectAttempted: false,
      message: `${offline}. Nothing was started. Try again when it is on.` };
    // Someone else's Machine starts their Session as `session.open` does: with their own sign-in, or, where it runs without
    // one, by a request that waits at the Home.
    if (params.machineActionDirectTargetTransport) return resumed;
    const requestId = normalizeStringValue(input.context?.actionRequestId) ?? randomUUID();
    const { prepareOriginalAccountPendingSessionResume } = await import('@/api/externalActionExecutionAuthorization');
    const preparation = await prepareOriginalAccountPendingSessionResume({ credentials: params.credentials, sessionId,
      machineId, requestId, serverHttpBaseUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
      personStopHeld: readSessionStopHoldCauseV1(metadata) !== null,
      ...(params.serverIdentityId ? { serverIdentityId: params.serverIdentityId } : {}),
      ...(executionAuthority ? { authority: executionAuthority } : {}), ...signal }).catch(() => null);
    input.signal?.throwIfAborted();
    if (!preparation) return resumed;
    // The owner's daemon answers once the Session's host has reported, as it does for the owner.
    if (preparation !== 'pending-activation' && 'deliver' in preparation) {
      return projectResumeActionFailure(await preparation.deliver()) ?? { ok: true };
    }
    if (preparation !== 'pending-activation' && !isActionRefusedWithoutRequesterSignInV1(preparation)) return resumed;
    const request = { token: params.credentials.token, sessionId, localId: requestId, ...signal };
    await enqueueSessionOpenRequest({ crypto: input.transport, ...request,
      executionAuthority: intent === 'person' ? 'present_user' : 'account_automation' });
    return input.waitForReady ? await waitForRequestedSessionStart({ ...request, machineId, describeOffline }) : { ok: true };
  };

  const callSessionRpcForTransport = async (
    transport: ResolvedSessionTransport,
    methodSuffix: string,
    request: unknown,
    operationSignal?: AbortSignal,
    timeoutMs?: number | null,
    authority?: SessionRpcAuthority,
  ): Promise<unknown> => {
    const requester = credentialsForRequester(authority?.externalAction?.context);
    const credentials = requester.credentials;
    if (!credentials) {
      return { ok: false, errorCode: requester.code, error: requester.code };
    }

    const signal = operationSignal ?? authority?.externalAction?.context.signal;
    try {
      signal?.throwIfAborted();
      const { callSessionRpc } = await import("@/session/transport/rpc/sessionRpc");
      const call = () => callSessionRpc({
        ...transport,
        token: credentials.token,
        sessionId: transport.sessionId,
        method: `${transport.sessionId}:${methodSuffix}`,
        request,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        ...authority,
        ...(signal ? { signal } : {}),
      });
      return readMachineActionRpcResult(await (authority?.externalAction ? withProjectHome(call) : call()));
    } catch (error) {
      signal?.throwIfAborted();
      const isResetCredit = methodSuffix === SESSION_RPC_METHODS.SESSION_USAGE_LIMIT_CONSUME_RESET_CREDIT;
      const admissionCode = isResetCredit && isRpcError(error) ? error.failureCause?.errorCode : undefined;
      const errorCode = admissionCode ?? (isResetCredit && isRpcRequestOutcomeUnknown(error)
        ? 'outcome_unknown' : readRpcErrorCode(error) ?? 'session_rpc_failed');
      // The Session's own refusal keeps its typed cause, whether it was received or thrown.
      const failureCause: unknown = error instanceof Error ? Reflect.get(error, 'failureCause') : undefined;
      const effectAttempted: unknown = error instanceof Error ? Reflect.get(error, 'effectAttempted') : undefined;
      return {
        ok: false,
        errorCode,
        error: errorCode,
        errorMessage: error instanceof Error ? error.message : errorCode,
        ...(failureCause === undefined ? {} : { failureCause: readActionFailureCauseV1(failureCause) }),
        ...(typeof effectAttempted === 'boolean' ? { effectAttempted } : {}),
        sessionId: transport.sessionId,
      };
    }
  };

  const readSessionActionRpcOrigin = (method: string, context: ActionExecutorContext): SessionActionRpcOriginV1 => {
    const raisesQuestion = method === SESSION_RPC_METHODS.SESSION_NEEDS_YOU_RAISE;
    const questionMethod = raisesQuestion || method === RPC_METHODS.SESSION_USER_ACTION_ANSWER;
    const origin = questionMethod && context.readSessionActionRpcOrigin
      ? context.readSessionActionRpcOrigin()
      : resolveSessionRoleRpcOrigin(context);
    if (!origin) throw new RpcError('role_rpc_origin_unavailable', 'role_rpc_origin_unavailable');
    if (raisesQuestion && context.runtimeRunId && context.runtimeRunOccurrenceId) {
      return { ...origin, requestId: buildRunScopedExecutionPermissionRequestId({
        runId: context.runtimeRunId, controllerOccurrenceId: context.runtimeRunOccurrenceId, providerRequestId: origin.requestId,
      }) };
    }
    // A child of an approved parent keeps its own admission; only the approved Action names its record.
    const approval = context.presentUserApproval;
    if (approval?.artifactId && approval.actionId === method && approval.artifactId === context.approvedActionReplay?.artifactId) {
      return { ...origin, approvalArtifactId: approval.artifactId };
    }
    return origin;
  };

  const callSessionActionRpc = async (
    transport: ResolvedSessionTransport,
    method: string,
    input: unknown,
    context: ActionExecutorContext,
  ): Promise<unknown> => {
    if (context.authority === 'present_user') return await callSessionRpcForTransport(transport, method, input, context.signal);
    if (!params.sessionActionRpcTransport) {
      throw new RpcError('role_rpc_origin_unavailable', 'role_rpc_origin_unavailable');
    }
    context.signal?.throwIfAborted();
    if (context.actionCaller?.kind === 'workflowRun') {
      const caller = context.agentStartContext;
      if (!params.credentials || !params.serverIdentityId || !params.externalActionMachineInstallationId
        || !params.externalActionMachineRequestPrivateKey || !caller || caller.caller.kind !== 'originless') {
        throw Object.assign(new Error('role_rpc_origin_unavailable'), { code: 'role_rpc_origin_unavailable' });
      }
      const { prepareInstalledWorkflowActionAuthorization } = await import('@/api/installedWorkflowActionAuthorization');
      const authorization = await prepareInstalledWorkflowActionAuthorization({
        credentials: params.credentials, context, input,
        actionId: method,
        target: { kind: 'session', sessionId: transport.sessionId }, machineId: caller.baseline.machineId,
        serverId: params.serverId ?? configuration.activeServerId, serverIdentityId: params.serverIdentityId,
        serverHttpBaseUrl: params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
        installationId: params.externalActionMachineInstallationId, privateKey: params.externalActionMachineRequestPrivateKey,
      });
      if (!authorization) throw new RoleActionRefusalV1('run_access_denied');
      const { resolveSessionRpcContent } = await import("@/session/transport/rpc/sessionRpc");
      return await params.sessionActionRpcTransport({ sessionId: transport.sessionId, method, input,
        content: resolveSessionRpcContent(transport), executionAuthorization: authorization,
        ...(context.signal ? { signal: context.signal } : {}) });
    }
    const origin = readSessionActionRpcOrigin(method, context);
    const { resolveSessionRpcContent } = await import("@/session/transport/rpc/sessionRpc");
    return await params.sessionActionRpcTransport({ sessionId: transport.sessionId, method, input,
      content: resolveSessionRpcContent(transport), origin,
      ...(context.signal ? { signal: context.signal } : {}),
    });
  };

  const normalizeLifecycleHookSessionContext = (context: Readonly<{
    machineId?: unknown;
    cwd?: unknown;
    workspaceId?: unknown;
  }>): LifecycleHookSessionContext => {
    const machineId = normalizeStringValue(context.machineId);
    const cwd = normalizeStringValue(context.cwd);
    const workspaceId = normalizeStringValue(context.workspaceId);
    return {
      ...(machineId ? { machineId } : {}),
      ...(cwd ? { cwd } : {}),
      ...(workspaceId ? { workspaceId } : {}),
    };
  };

  const resolveLifecycleHookSessionContext = async (event: Readonly<{
    happySessionId: string;
    exactSessionContext?: LifecycleHookSessionContext;
  }>): Promise<LifecycleHookSessionContext> => {
    if (event.exactSessionContext !== undefined) {
      return normalizeLifecycleHookSessionContext(event.exactSessionContext);
    }

    if (event.happySessionId === params.sessionId) {
      const metadata = await readCurrentSessionMetadata();
      return normalizeLifecycleHookSessionContext({
        machineId: await resolveCurrentSessionValue('machineId'),
        cwd: await resolveCurrentSessionValue('path'),
        workspaceId: metadata?.workspaceId,
      });
    }

    try {
      const transport = await resolveTransportForSession(event.happySessionId);
      if (!transport.ok) return {};
      const metadata = readTransportSessionOwnerMetadata(transport);
      return normalizeLifecycleHookSessionContext({
        machineId: normalizeStringValue(transport.rawSession.machineId) ?? metadata?.machineId,
        cwd: normalizeStringValue(transport.rawSession.path) ?? metadata?.path,
        workspaceId: metadata?.workspaceId,
      });
    } catch {
      return {};
    }
  };

  const dispatchSessionLifecycleHookEvent = async (event: Readonly<{
    eventId: SessionBridgeLifecycleHookEventIdV1;
    happySessionId: string;
    backendTarget?: string;
    exactSessionContext?: LifecycleHookSessionContext;
    payload: Record<string, unknown>;
  }>): Promise<void> => {
    const happyHomeDir = typeof params.happyHomeDir === 'string' && params.happyHomeDir.trim().length > 0
      ? params.happyHomeDir.trim()
      : null;
    if (!happyHomeDir) {
      return;
    }
    const sessionContext = await resolveLifecycleHookSessionContext(event);

    const { getSessionHostBridge } = await import("@/agent/runtime/bridges/session/SessionHostBridge");
    await getSessionHostBridge().emitLifecycleHookEvent({
      happyHomeDir,
      eventId: event.eventId,
      happySessionId: event.happySessionId,
      ...sessionContext,
      ...(event.backendTarget ? { backendTarget: event.backendTarget } : {}),
      payload: event.payload,
    });
  };

  const callResolvedSessionRpc = async (
    sessionId: string,
    method: string,
    request: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    // A Session runner already holds this exact host-bound transport, but no
    // Account bearer. Other Sessions still require normal credential resolution.
    if (sessionId === params.sessionId && params.invokeBoundSessionRpc) {
      return await params.invokeBoundSessionRpc(method, request, signal);
    }
    if (!params.credentials) {
      return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
    }
    const transport = await resolveTransportForSession(sessionId, signal);
    if (!transport.ok) {
      return { ok: false, errorCode: transport.code, error: transport.code, ...(transport.candidates ? { candidates: transport.candidates } : {}) };
    }
    return await callSessionRpcForTransport(transport, method, request, signal);
  };
  const callLiveSessionActionRpc = async (
    sessionId: string,
    method: string,
    request: unknown,
    context: ActionExecutorContext,
    actionId: ActionId,
  ): Promise<unknown> => {
    if (sessionId === params.sessionId && params.invokeBoundSessionRpc) {
      const origin = context.authority === 'present_user' ? undefined : readSessionActionRpcOrigin(method, context);
      return await params.invokeBoundSessionRpc(method, request, context.signal, origin);
    }
    const transport = await resolveTransportForSession(sessionId, context.signal, { context, actionId });
    if (!transport.ok) return { ok: false, errorCode: transport.code, error: transport.code };
    if (transport.sessionId !== sessionId) return { ok: false, errorCode: 'session_not_found', error: 'session_not_found' };
    return await callSessionActionRpc(transport, method, request, context);
  };
  return { sessionRpcAuthority: createSessionRpcAuthority(params), readTransportSessionOwnerMetadata, readCurrentMachineControlIdentity, resolveTransportForSession, resumeInactiveSessionTransport, callSessionRpcForTransport, readSessionActionRpcOrigin, callSessionActionRpc, dispatchSessionLifecycleHookEvent, callResolvedSessionRpc, callLiveSessionActionRpc };
}
