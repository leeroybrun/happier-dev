import { REASONING_EFFORT_NOT_ALLOWED } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import type { SessionBrokerApplicationFailureEvidence } from '@/providers/broker/sessionBrokerApplicationEvidence';
import { randomUUID } from 'node:crypto';
import { on } from 'node:events';
import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { configuration } from '@/configuration';
import type { RequesterAgentStartPolicyV1 } from '@/daemon/sessionEncryption/requesterAgentStartPolicy';

import {
  AGENT_RUNTIME_DAEMON_SERVICES_PATH,
  PROVIDER_BROKER_CARRIER_OPEN_PHASE,
  AgentRuntimeDaemonServiceRequestV1Schema,
  AgentRuntimeDaemonServiceResponseV1Schema,
  isTurnPreparationOperation,
  type AgentRuntimeDaemonServiceOperationV1,
  type AgentRuntimeDaemonServiceRequestV1,
  type AgentRuntimeDaemonServiceResponseV1,
  type RunnerDaemonPluginServicesPreparationCauseV1,
} from './agentRuntimeDaemonServiceProtocol';
import type {
  AgentRuntimeDaemonModelTransitionAuthorizationResultV1,
  AgentRuntimeDaemonTurnContributionsResultV1,
} from './agentRuntimeRunnerProtocol';
import { createProviderErrorV1, ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';
import type { SessionInputEnqueueResultV1 } from '@happier-dev/protocol';
import { projectSessionRuntimeFailureCause, readRequesterSessionRuntimeRefusalCode } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { projectActionFailureCauseV1, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionErrorClassV1';
import { TeamCredentialErrorCodeV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import {
  HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY,
  readAgentRuntimeDaemonServiceAuthority,
  readCurrentRunnerAgentRuntimeDaemonServiceAuthority,
  type AgentRuntimeDaemonServiceAuthorityDocumentV2,
  type AgentRuntimeDaemonServiceAuthorityExpectedInput,
} from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { buildDaemonControlHttpHeaders, readDaemonControlHttpResponse } from '@/daemon/controlHttp';
import {
  createNativeAgentSessionEffectBoundaryError,
  NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE,
  NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE,
} from '@/agent/runtime/registry/engineRegistry/nativeAgentSessionBoundaryError';
import {
  decodeRunnerDaemonPluginServiceWireValueV1,
  RUNNER_PLUGIN_SERVICES_UNTYPED_FAILURE_CODE,
  type RunnerDaemonPluginServiceOperationV1,
} from './agentRuntimeDaemonPluginServicesProtocol';
import { PluginError } from '@happier-dev/plugin-sdk';
import { TeamCredentialDirectMaterialOperationError } from '@happier-dev/protocol/teams/credentials/directMaterialOpenerV1';
import { isProvenPreDispatchConnectionFailure, readNormalizedConnectionErrorCode } from '@/api/client/classifyServerEndpointError';
import { DaemonLocallyPersistedStateSchema } from '@/persistence';
import { readMcpRequestAuthDiagnosticCode } from '@/mcp/runtime/mcpRequestAuth';
import { SessionTeamCredentialLaunchUnavailableError } from '@/session/services/sessionTeamCredentialLaunchError';
import { ProviderBrokerAdmissionFailureCodeV1Schema } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { logger } from '@/ui/logger';

export const RUNNER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_TRANSITION_CODE =
  'runner_agent_runtime_daemon_service_authority_transition';

export function recordRunnerTeamCredentialRefusalRead(input: Readonly<{
  authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
  turnId: string;
  outcome: 'hit' | 'miss' | 'failed';
  reason?: 'no_evidence' | 'read_failed' | 'unsupported';
}>): void {
  try {
    logger.infoFile('[provider-broker-application]', {
      stage: 'runner-refusal-read',
      sessionId: input.authority.sessionId,
      turnId: input.turnId,
      pid: input.authority.runner.pid,
      processStartTimeMs: input.authority.runner.processStartTimeMs,
      outcome: input.outcome,
      ...(input.reason ? { reason: input.reason } : {}),
    });
  } catch { /* Diagnostics cannot change the refusal read outcome. */ }
}

export async function readCurrentRunnerTeamCredentialBrokerFailureEvidence(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    turnId: string;
    signal?: AbortSignal;
  }>,
): Promise<SessionBrokerApplicationFailureEvidence | null> {
  let diagnostic: Readonly<{
    outcome: 'hit' | 'miss' | 'failed';
    reason?: 'no_evidence' | 'read_failed';
  }> = { outcome: 'failed', reason: 'read_failed' };
  try {
    const response = await dispatchCurrentAgentRuntimeDaemonServiceRequest({
      authority: input.authority,
      signal: input.signal,
      createRequest: token => ({
        v: 1,
        context: { token, sessionId: input.authority.sessionId },
        operation: { kind: 'provider_broker.refusal.read', requestId: randomUUID(), turnId: input.turnId },
      }),
    });
    if (!response.ok || response.result.kind !== 'provider_broker.refusal') return null;
    diagnostic = response.result.denial
      ? { outcome: 'hit' }
      : { outcome: 'miss', reason: 'no_evidence' };
    return { denial: response.result.denial, ...(response.result.carrierFailure
      ? { carrierFailure: response.result.carrierFailure } : {}) };
  } finally {
    recordRunnerTeamCredentialRefusalRead({ authority: input.authority, turnId: input.turnId, ...diagnostic });
  }
}

/**
 * The sign-in the computer has now, for a guest's Session that was started with it. Null while no daemon answers.
 * It is told only to this Session's own process.
 */
export async function readCurrentMachineSignInForRunner(
  sessionId: string, environment: NodeJS.ProcessEnv = sessionProcessEnvironment(),
): Promise<string | null> {
  const path = environment[HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY];
  if (!path) return null;
  const response = await dispatchAgentRuntimeDaemonServiceRequestForCurrentRunner({
    authority: { happyHomeDir: configuration.happyHomeDir, publicReleaseRing: configuration.publicReleaseRing, path, sessionId },
    timeoutMs: null,
    createRequest: token => ({ v: 1, context: { token, sessionId },
      operation: { kind: 'admitted_facts.read', demand: { kind: 'machine_sign_in' } } }),
  });
  return response?.ok && response.result.kind === 'admitted_facts' && response.result.facts.kind === 'machine_sign_in'
    ? response.result.facts.token : null;
}

/** The existing Session capability selects the policy's Account and source. */
export async function readCurrentRunnerAgentStartPolicyV1(
  sessionId: string, signal?: AbortSignal, environment: NodeJS.ProcessEnv = sessionProcessEnvironment(),
): Promise<RequesterAgentStartPolicyV1 | null> {
  const path = environment[HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY];
  if (!path) return null;
  const response = await dispatchAgentRuntimeDaemonServiceRequestForCurrentRunner({
    authority: { happyHomeDir: configuration.happyHomeDir, publicReleaseRing: configuration.publicReleaseRing, path, sessionId },
    signal,
    timeoutMs: null,
    createRequest: token => ({ v: 1, context: { token, sessionId }, operation: { kind: 'agent_start.policy.read' } }),
  });
  return response?.ok && response.result.kind === 'agent_start.policy' ? response.result.policy : null;
}

/** The daemon reads this Session's own conversation: it holds the Agents' readers, this process names the conversation. */
export async function readCurrentRunnerOwnConversation(
  sessionId: string,
  operation: Extract<AgentRuntimeDaemonServiceOperationV1, { kind: 'own_conversation.page' | 'own_conversation.read_after' }>,
  options: Readonly<{ signal?: AbortSignal; environment?: NodeJS.ProcessEnv }> = {},
) {
  const path = (options.environment ?? sessionProcessEnvironment())[HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY];
  if (!path) return null;
  const response = await dispatchAgentRuntimeDaemonServiceRequestForCurrentRunner({
    authority: { happyHomeDir: configuration.happyHomeDir, publicReleaseRing: configuration.publicReleaseRing, path, sessionId },
    signal: options.signal,
    timeoutMs: null,
    createRequest: token => ({ v: 1, context: { token, sessionId }, operation }),
  });
  return response?.ok ? response.result : null;
}

function createRunnerAgentRuntimeDaemonServiceAuthorityTransitionError():
Error & { code: typeof RUNNER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_TRANSITION_CODE } {
  return Object.assign(
    new Error(
      'Runner Agent daemon service authority changed while the request was in flight',
    ),
    {
      code:
        RUNNER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_TRANSITION_CODE,
    } as const,
  );
}

export function isCurrentRunnerAgentRuntimeDaemonServiceAuthorityTransition(
  error: unknown,
): boolean {
  return error instanceof Error
    && Reflect.get(error, 'code')
      === RUNNER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_TRANSITION_CODE;
}

function unavailableResponse(cause?: RunnerDaemonPluginServicesPreparationCauseV1,
  failureCause?: ActionFailureCauseV1): AgentRuntimeDaemonServiceResponseV1 {
  return {
    ok: false,
    error: {
      code: NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE,
      message:
        'Native Agent privileged effect authority is unavailable before dispatch',
      ...(cause ? { cause } : {}),
      ...(failureCause ? { failureCause } : {}),
    },
  };
}
function unknownOutcomeResponse(cause?: RunnerDaemonPluginServicesPreparationCauseV1,
  failureCause?: ActionFailureCauseV1): AgentRuntimeDaemonServiceResponseV1 {
  return {
    ok: false,
    error: {
      code: NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE,
      message:
        'Native Agent privileged effect outcome is unknown after dispatch',
      ...(cause ? { cause } : {}),
      ...(failureCause ? { failureCause } : {}),
    },
  };
}

/** The failed control-route boundary: its status only. Refusal codes stay file-log evidence. */
function responseCause(httpStatus: number): ActionFailureCauseV1 {
  return { phase: 'agent_runtime.daemon_response', errorClass: 'HttpStatusError', errorCode: null,
    httpStatus: httpStatus >= 100 && httpStatus <= 599 ? httpStatus : null };
}

type DaemonServiceRefusal = Extract<AgentRuntimeDaemonServiceResponseV1, { ok: false }>['error'];

/** A settled daemon refusal's own cause, or its typed code when the daemon sent none. */
function readDaemonServiceRefusalActionCause(error: DaemonServiceRefusal): ActionFailureCauseV1 {
  return error.failureCause ?? {
    phase: 'agent_runtime.daemon_result', errorClass: 'Error', errorCode: readActionErrorCodeV1(error), httpStatus: null,
  };
}

/**
 * Project a daemon preparation refusal before the native effect starts. An
 * uncertain daemon request can block preparation without dispatching that effect.
 */
export function projectDaemonServiceRefusalCause(error: DaemonServiceRefusal, phase: 'turn_start' | 'client_start' = 'turn_start') {
  if (error.failureCause !== undefined) {
    const code = error.code === NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE
      ? NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE
      : error.code;
    return projectSessionRuntimeFailureCause({ code, failureCause: error.failureCause }, phase);
  }
  return projectSessionRuntimeFailureCause({ failureCause: readDaemonServiceRefusalActionCause(error) }, phase);
}

async function didCurrentRunnerAuthorityRotate(
  input: Readonly<{
    expected: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    observed: Readonly<{
      capability: string;
      httpPort: number;
    }>;
  }>,
): Promise<boolean> {
  const current =
    await readCurrentRunnerAgentRuntimeDaemonServiceAuthority({
      happyHomeDir: input.expected.happyHomeDir,
      publicReleaseRing: input.expected.publicReleaseRing,
      path: input.expected.path,
      expectedSessionId: input.expected.sessionId,
    });
  return Boolean(
    current
    && (
      current.capability !== input.observed.capability
      || current.httpPort !== input.observed.httpPort
    ),
  );
}

type TurnContributionsOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'turn_contributions.resolve' }
>;
type ModelTransitionOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'model_transition.authorize' }
>;
type SessionInputAdmissionOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'session.input.admit' }
>;
type SessionOpenAttestationOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'session.open.attest' }
>;
type SessionOpenAttestationResult = Extract<
  Extract<
    AgentRuntimeDaemonServiceResponseV1,
    { ok: true }
  >['result'],
  { kind: 'session.open.attestation' }
>;
type ManagedServiceEndpointReadClaimOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'managed_server.endpoint.read.claim' }
>;
type ProviderBrokerBindingOpenOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'provider_broker.binding.open' }
>;
type ProviderBrokerBindingCloseOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'provider_broker.binding.close' }
>;

type ManagedProviderOperation<Kind extends AgentRuntimeDaemonServiceRequestV1['operation']['kind']> =
  Omit<Extract<AgentRuntimeDaemonServiceRequestV1['operation'], { kind: Kind }>, 'kind' | 'requestId'>;
type ManagedProviderResult<Kind extends Extract<AgentRuntimeDaemonServiceResponseV1, { ok: true }>['result']['kind']> =
  Extract<Extract<AgentRuntimeDaemonServiceResponseV1, { ok: true }>['result'], { kind: Kind }>;

/** Closed, host-private Account Run ports. No capability or upstream credential
 * is part of a plugin service, Account snapshot or synced Run record. */
export type RunnerManagedProviderRunServices = Readonly<{
  resolvePurpose(input: ManagedProviderOperation<'provider_managed.purpose.resolve'> & Readonly<{ signal: AbortSignal }>): Promise<ManagedProviderResult<'provider_managed.purpose'>>;
  openBinding(input: ManagedProviderOperation<'provider_managed.binding.open'> & Readonly<{ signal: AbortSignal }>): Promise<ManagedProviderResult<'provider_managed.binding'>>;
  readBinding(input: ManagedProviderOperation<'provider_managed.binding.read'> & Readonly<{ signal: AbortSignal }>): Promise<ManagedProviderResult<'provider_managed.binding'>>;
  closeBinding(input: ManagedProviderOperation<'provider_managed.binding.close'>): Promise<void>;
}>;

export function createCurrentRunnerManagedProviderRunServices(
  authority: AgentRuntimeDaemonServiceAuthorityExpectedInput,
): RunnerManagedProviderRunServices {
  const dispatch = async (operation: AgentRuntimeDaemonServiceRequestV1['operation'], signal?: AbortSignal) => {
    const response = await dispatchCurrentAgentRuntimeDaemonServiceRequest({ authority,
      createRequest: capability => ({ v: 1, context: { token: capability, sessionId: authority.sessionId }, operation }),
      ...(signal ? { signal } : {}),
    });
    if (response.ok) return response.result;
    const code = ProviderErrorCodeV1Schema.safeParse(response.error.code);
    if (code.success) throw createProviderErrorV1(code.data, {
      ...('runtimeBindingBasis' in operation ? { connectionId: operation.runtimeBindingBasis.connectionId } : {}),
      failureCause: readDaemonServiceRefusalActionCause(response.error),
    });
    throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
      failureCause: projectDaemonServiceRefusalCause(response.error),
    });
  };
  const services: RunnerManagedProviderRunServices = {
    async resolvePurpose({ signal, ...proof }) {
      const result = await dispatch({ kind: 'provider_managed.purpose.resolve', requestId: randomUUID(), ...proof }, signal);
      if (result.kind !== 'provider_managed.purpose') throw createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect');
      return result;
    },
    async openBinding({ signal, ...proof }) {
      const result = await dispatch({ kind: 'provider_managed.binding.open', requestId: randomUUID(), ...proof }, signal);
      if (result.kind !== 'provider_managed.binding') throw createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect');
      return result;
    },
    async readBinding({ signal, ...proof }) {
      const result = await dispatchReadAcrossOneProvenAuthorityTransition(() =>
        dispatchCurrentAgentRuntimeDaemonServiceRequest({ authority, signal,
          createRequest: capability => ({ v: 1, context: { token: capability, sessionId: authority.sessionId },
            operation: { kind: 'provider_managed.binding.read', requestId: randomUUID(), ...proof } }),
        }));
      if (result.ok && result.result.kind === 'provider_managed.binding') return result.result;
      if (!result.ok) {
        const code = ProviderErrorCodeV1Schema.safeParse(result.error.code);
        if (code.success) throw createProviderErrorV1(code.data, { connectionId: proof.runtimeBindingBasis.connectionId,
          failureCause: readDaemonServiceRefusalActionCause(result.error) });
      }
      throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
        ...(!result.ok ? { failureCause: projectDaemonServiceRefusalCause(result.error) } : {}),
      });
    },
    async closeBinding(proof) {
      const result = await dispatch({ kind: 'provider_managed.binding.close', requestId: randomUUID(), ...proof });
      if (result.kind !== 'provider_managed.binding.closed') throw createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect');
    },
  };
  return Object.freeze(services);
}

export async function openCurrentRunnerTeamCredentialProviderBinding(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    operation: Omit<ProviderBrokerBindingOpenOperation, 'requestId'>;
    signal?: AbortSignal;
  }>,
) {
  const response = await dispatchCurrentAgentRuntimeDaemonServiceRequest({
    authority: input.authority,
    createRequest: (capability) => ({
      v: 1,
      context: { token: capability, sessionId: input.authority.sessionId },
      operation: { ...input.operation, requestId: randomUUID() },
    }),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (response.ok && response.result.kind === 'provider_broker.binding') {
    return response.result;
  }
  if (!response.ok) {
    if (response.error.failureCause?.phase === PROVIDER_BROKER_CARRIER_OPEN_PHASE) {
      throw Object.assign(new Error(response.error.message), {
        code: response.error.code,
        failureCause: projectDaemonServiceRefusalCause(response.error),
      });
    }
    if (response.error.code === REASONING_EFFORT_NOT_ALLOWED) {
      throw new SessionTeamCredentialLaunchUnavailableError(REASONING_EFFORT_NOT_ALLOWED, 'binding', response.error);
    }
    if (response.error.code === 'team_credential_provider_selection_not_current') {
      throw new SessionTeamCredentialLaunchUnavailableError(undefined, 'binding', response.error);
    }
    const requesterRefusal = readRequesterSessionRuntimeRefusalCode(response.error.code);
    if (requesterRefusal) throw Object.assign(new Error(response.error.message), { code: requesterRefusal });
    const brokerCode = ProviderBrokerAdmissionFailureCodeV1Schema.safeParse(response.error.code);
    const providerCode = ProviderErrorCodeV1Schema.safeParse(response.error.code);
    if (providerCode.success) {
      const error = brokerCode.success
        ? new SessionTeamCredentialLaunchUnavailableError(brokerCode.data, 'binding', response.error)
        : new Error(providerCode.data);
      throw Object.assign(error, createProviderErrorV1(providerCode.data, {
        connectionId: input.operation.resourceId,
        failureCause: readDaemonServiceRefusalActionCause(response.error),
      }));
    }
    if (brokerCode.success) {
      throw new SessionTeamCredentialLaunchUnavailableError(brokerCode.data, 'binding', response.error);
    }
    const teamCredentialCode = TeamCredentialErrorCodeV1Schema.safeParse(response.error.code);
    if (teamCredentialCode.success) {
      throw new TeamCredentialDirectMaterialOperationError({ error: teamCredentialCode.data }, response.error);
    }
  }
  throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
    ...(!response.ok ? { failureCause: projectDaemonServiceRefusalCause(response.error) } : {}),
  });
}

export async function closeCurrentRunnerTeamCredentialProviderBinding(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    operation: Omit<ProviderBrokerBindingCloseOperation, 'requestId'>;
    signal?: AbortSignal;
  }>,
): Promise<void> {
  const response = await dispatchCurrentAgentRuntimeDaemonServiceRequest({
    authority: input.authority,
    createRequest: (capability) => ({
      v: 1,
      context: { token: capability, sessionId: input.authority.sessionId },
      operation: { ...input.operation, requestId: randomUUID() },
    }),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (response.ok && response.result.kind === 'provider_broker.binding.closed') return;
  throw createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect');
}

async function dispatchReadAcrossOneProvenAuthorityTransition(
  dispatch: () => Promise<AgentRuntimeDaemonServiceResponseV1>,
): Promise<AgentRuntimeDaemonServiceResponseV1> {
  try {
    return await dispatch();
  } catch (error) {
    if (
      !isCurrentRunnerAgentRuntimeDaemonServiceAuthorityTransition(
        error,
      )
    ) {
      throw error;
    }
    return await dispatch();
  }
}

export async function resolveCurrentAgentRuntimeDaemonTurnContributions(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    requestId: string;
    request: TurnContributionsOperation['request'];
    timeoutMs?: number | null;
    signal?: AbortSignal;
  }>,
): Promise<AgentRuntimeDaemonTurnContributionsResultV1> {
  const dispatch = () =>
    dispatchCurrentAgentRuntimeDaemonServiceRequest({
      authority: input.authority,
      createRequest: (capability) => ({
        v: 1,
        context: {
          token: capability,
          sessionId: input.authority.sessionId,
        },
        operation: {
          kind: 'turn_contributions.resolve',
          requestId: input.requestId,
          request: input.request,
        },
      }),
      ...(input.timeoutMs !== undefined
        ? { timeoutMs: input.timeoutMs }
        : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });
  const response =
    await dispatchReadAcrossOneProvenAuthorityTransition(
      dispatch,
    );
  if (
    response.ok
    && response.result.kind === 'turn_contributions'
    && response.result.status === 'resolved'
  ) {
    return response.result.contributions;
  }
  const preparationCause = !response.ok && response.error.cause
    ? { ...response.error.cause, requestId: input.requestId } : undefined;
  const failureCause = response.ok ? undefined : projectDaemonServiceRefusalCause(response.error);
  if (!response.ok
    && response.error.code !== NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE
    && response.error.code !== NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE) {
    // The daemon has settled a pre-dispatch refusal. Preserve only its code
    // and closed diagnostic; its message may contain private source content.
    throw new PluginError({ code: response.error.code, message: 'Session input preparation was refused',
      retryable: response.error.retryable ?? true,
      ...(preparationCause || failureCause ? { details: {
        ...(preparationCause ? { cause: preparationCause } : {}),
        ...(failureCause ? { failureCause } : {}),
      } } : {}) });
  }
  const boundaryError = createNativeAgentSessionEffectBoundaryError(
    // Turn contributions are resolved before new-turn admission and before
    // Provider send. A lost daemon response may make the contribution result
    // unusable, but cannot make the Provider effect ambiguous.
    'authority_unavailable_before_effect',
  );
  throw Object.assign(boundaryError, {
    ...(preparationCause ? { preparationCause } : {}),
    ...(failureCause ? { failureCause } : {}),
  });
}

export async function admitCurrentRunnerSessionInput(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    requestId: string;
    request: SessionInputAdmissionOperation['request'];
    timeoutMs?: number | null;
    signal?: AbortSignal;
  }>,
): Promise<SessionInputEnqueueResultV1> {
  if (input.signal?.aborted) {
    return { status: 'rejected', code: 'session_input_cancelled' };
  }
  const dispatch = () =>
    dispatchCurrentAgentRuntimeDaemonServiceRequest({
      authority: input.authority,
      createRequest: (capability) => ({
        v: 1,
        context: {
          token: capability,
          sessionId: input.authority.sessionId,
        },
        operation: {
          kind: 'session.input.admit',
          requestId: input.requestId,
          request: input.request,
        },
      }),
      ...(input.timeoutMs !== undefined
        ? { timeoutMs: input.timeoutMs }
        : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });

  let response: AgentRuntimeDaemonServiceResponseV1;
  try {
    response = await dispatchReadAcrossOneProvenAuthorityTransition(dispatch);
  } catch {
    return {
      status: 'outcomeUnknown',
      localId: input.request.localId,
      code: input.signal?.aborted
        ? 'machine_admission_cancelled_after_daemon_dispatch'
        : 'machine_admission_daemon_transport_failed',
    };
  }
  if (
    response.ok
    && response.result.kind === 'session.input.admission'
    && response.result.status === 'resolved'
  ) {
    return response.result.admission;
  }
  if (
    !response.ok
    && response.error.code === NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE
  ) {
    return {
      status: 'outcomeUnknown',
      localId: input.request.localId,
      code: 'machine_admission_daemon_response_unknown',
    };
  }
  if (!response.ok) {
    if (response.error.code === NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE) {
      return { status: 'rejected', code: 'session_input_target_unavailable' };
    }
    if (response.error.code === 'agent_runtime_daemon_service_generation_not_current') {
      return { status: 'rejected', code: 'session_input_source_authority_mismatch' };
    }
  }
  return {
    status: 'outcomeUnknown',
    localId: input.request.localId,
    code: 'machine_admission_daemon_response_unknown',
  };
}

export async function authorizeCurrentAgentRuntimeDaemonModelTransition(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    requestId: string;
    selection: ModelTransitionOperation['selection'];
    timeoutMs?: number | null;
    signal?: AbortSignal;
  }>,
): Promise<AgentRuntimeDaemonModelTransitionAuthorizationResultV1> {
  const dispatch = () =>
    dispatchCurrentAgentRuntimeDaemonServiceRequest({
      authority: input.authority,
      createRequest: (capability) => ({
        v: 1,
        context: {
          token: capability,
          sessionId: input.authority.sessionId,
        },
        operation: {
          kind: 'model_transition.authorize',
          requestId: input.requestId,
          selection: input.selection,
        },
      }),
      ...(input.timeoutMs !== undefined
        ? { timeoutMs: input.timeoutMs }
        : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });
  const response =
    await dispatchReadAcrossOneProvenAuthorityTransition(
      dispatch,
    );
  if (
    response.ok
    && response.result.kind === 'model_transition'
    && response.result.status === 'authorized'
  ) {
    return response.result.authorization;
  }
  if (!response.ok) {
    const providerCode = ProviderErrorCodeV1Schema.safeParse(response.error.code);
    if (providerCode.success) {
      throw Object.assign(new Error(providerCode.data), createProviderErrorV1(providerCode.data, {
        connectionId: input.selection.providerConnectionId,
        failureCause: readDaemonServiceRefusalActionCause(response.error),
      }));
    }
  }
  throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
    ...(!response.ok ? { failureCause: projectDaemonServiceRefusalCause(response.error) } : {}),
  });
}


export async function attestCurrentRunnerAgentSessionOpen(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    requestId: string;
    phase?: SessionOpenAttestationOperation['phase'];
    failure?: SessionOpenAttestationOperation['failure'];
    request: SessionOpenAttestationOperation['request'];
    providerSessionId: string | null;
    openedRuntimeDescriptor?: SessionOpenAttestationOperation['openedRuntimeDescriptor'];
    awaitProviderSessionIdPersistence?: SessionOpenAttestationOperation['awaitProviderSessionIdPersistence'];
    replacesProviderSessionId?: SessionOpenAttestationOperation['replacesProviderSessionId'];
    nativeExternalTranscriptSource?: SessionOpenAttestationOperation['nativeExternalTranscriptSource'];
    ownerRuntimeFacts?: SessionOpenAttestationOperation['ownerRuntimeFacts'];
    timeoutMs?: number | null;
    signal?: AbortSignal;
  }>,
): Promise<SessionOpenAttestationResult> {
  const phase = input.phase ?? 'commit';
  const dispatch = () =>
    dispatchCurrentAgentRuntimeDaemonServiceRequest({
      authority: input.authority,
      createRequest: (capability) => ({
        v: 1,
        context: {
          token: capability,
          sessionId: input.authority.sessionId,
        },
        operation: {
          kind: 'session.open.attest',
          requestId: input.requestId,
          phase,
          ...(input.failure ? { failure: input.failure } : {}),
          request: input.request,
          providerSessionId: input.providerSessionId,
          ...(input.openedRuntimeDescriptor ? { openedRuntimeDescriptor: input.openedRuntimeDescriptor } : {}),
          ...(input.awaitProviderSessionIdPersistence ? { awaitProviderSessionIdPersistence: true as const } : {}),
          ...(input.replacesProviderSessionId ? { replacesProviderSessionId: input.replacesProviderSessionId } : {}),
          ...(input.nativeExternalTranscriptSource ? { nativeExternalTranscriptSource: input.nativeExternalTranscriptSource } : {}),
          ...(input.ownerRuntimeFacts ? { ownerRuntimeFacts: input.ownerRuntimeFacts } : {}),
        },
      }),
      ...(input.timeoutMs !== undefined
        ? { timeoutMs: input.timeoutMs }
        : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });
  const response =
    await dispatchReadAcrossOneProvenAuthorityTransition(
      dispatch,
    );
  if (
    response.ok
    && response.result.kind === 'session.open.attestation'
    && response.result.status
      === (phase === 'prepare' ? 'accepted' : 'recorded')
  ) {
    return response.result;
  }
  throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
    ...(!response.ok ? { failureCause: projectDaemonServiceRefusalCause(response.error) } : {}),
  });
}

export async function dispatchCurrentRunnerDaemonPluginService(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    operation: RunnerDaemonPluginServiceOperationV1;
    timeoutMs?: number | null;
    signal?: AbortSignal;
  }>,
): Promise<unknown> {
  const response =
    await dispatchCurrentAgentRuntimeDaemonServiceRequest({
      authority: input.authority,
      createRequest: (capability) => ({
        v: 1,
        context: {
          token: capability,
          sessionId: input.authority.sessionId,
        },
        operation: input.operation,
      }),
      ...(input.timeoutMs !== undefined
        ? { timeoutMs: input.timeoutMs }
        : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });
  if (
    response.ok
    && response.result.kind === 'plugin_services.result_v1'
    && response.result.requestId === input.operation.requestId
  ) {
    return decodeRunnerDaemonPluginServiceWireValueV1(
      response.result.value,
    );
  }
  if (
    input.operation.kind === 'plugin_services.prepare_v1' && !response.ok
    && (response.error.code === NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE
      || response.error.code === NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE)
  ) {
    // The daemon call prepares Agent services. Agent startup has not run yet.
    throw Object.assign(createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect'), {
      failureCause: projectDaemonServiceRefusalCause(response.error, 'client_start'),
    });
  }
  if (
    !response.ok
    && response.error.code === NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE
    && response.error.cause
  ) {
    throw new PluginError({
      code: response.error.code,
      message: response.error.message,
      retryable: false,
      details: { cause: response.error.cause },
    });
  }
  if (
    !response.ok
    && response.error.code
      !== NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE
    && response.error.code
      !== NATIVE_AGENT_SESSION_EFFECT_OUTCOME_UNKNOWN_CODE
  ) {
    const { cause, providerError, finiteCommandFailure } = response.error;
    // As in the daemon and on Home, a plugin's HTTP request fails untyped when it got no answer.
    if (response.error.code === RUNNER_PLUGIN_SERVICES_UNTYPED_FAILURE_CODE && input.operation.kind === 'plugin_fetch.request_v1') {
      throw Object.assign(new Error(response.error.message), { code: cause?.code ?? response.error.code,
        ...(response.error.failureCause ? { failureCause: response.error.failureCause } : {}) });
    }
    throw new PluginError({
      code: response.error.code,
      message: response.error.message,
      ...(response.error.retryable === undefined ? {} : { retryable: response.error.retryable }),
      ...(finiteCommandFailure || cause || providerError ? { details: finiteCommandFailure ?? {
        ...(cause ? { cause } : {}),
        ...(providerError ? { providerError } : {}),
      } } : {}),
      ...(response.error.failureCause ? { failureCause: response.error.failureCause } : {}),
    });
  }
  throw createNativeAgentSessionEffectBoundaryError(
    response.ok
      || response.error.code
        === NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE
      ? 'authority_unavailable_before_effect'
      : 'outcome_unknown_after_dispatch',
  );
}

export async function claimCurrentRunnerManagedServiceEndpointRead(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    requestId: ManagedServiceEndpointReadClaimOperation['requestId'];
    projectionToken: ManagedServiceEndpointReadClaimOperation['projectionToken'];
    signal?: AbortSignal;
  }>,
): Promise<Readonly<{ daemonCapability: string }>> {
  let dispatchedCapability: string | null = null;
  const response = await dispatchCurrentAgentRuntimeDaemonServiceRequest({
    authority: input.authority,
    signal: input.signal,
    createRequest: (capability) => {
      dispatchedCapability = capability;
      return {
        v: 1,
        context: {
          token: capability,
          sessionId: input.authority.sessionId,
        },
        operation: {
          kind: 'managed_server.endpoint.read.claim',
          requestId: input.requestId,
          projectionToken: input.projectionToken,
        },
      };
    },
  });
  if (
    response.ok
    && response.result.kind === 'managed_server.endpoint.read'
    && response.result.status === 'claimed'
    && response.result.requestId === input.requestId
    && dispatchedCapability
  ) {
    return Object.freeze({ daemonCapability: dispatchedCapability });
  }
  throw createNativeAgentSessionEffectBoundaryError(
    'authority_unavailable_before_effect',
  );
}

type ManagedServiceDeclaredSecretOperation = Extract<
  AgentRuntimeDaemonServiceRequestV1['operation'],
  { kind: 'managed_server.secret.read' }
>;

async function dispatchCurrentRunnerManagedServiceDeclaredSecret(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    operation: Omit<ManagedServiceDeclaredSecretOperation, 'requestId'>;
    signal?: AbortSignal;
  }>,
): Promise<AgentRuntimeDaemonServiceResponseV1> {
  const requestId = randomUUID();
  const dispatch = () =>
    dispatchCurrentAgentRuntimeDaemonServiceRequest({
      authority: input.authority,
      createRequest: (capability) => ({
        v: 1,
        context: {
          token: capability,
          sessionId: input.authority.sessionId,
        },
        operation: { ...input.operation, requestId },
      }),
      ...(input.signal ? { signal: input.signal } : {}),
    });
  const response = await dispatchReadAcrossOneProvenAuthorityTransition(
    dispatch,
  );
  return response.ok
    && response.result.kind === 'managed_server.secret'
    && response.result.requestId === requestId
    ? response
    : unavailableResponse();
}

/**
 * Reads one declared managed-service secret from the CURRENT daemon.
 *
 * `null` means the daemon authority is unavailable, rotated away, or refuses
 * the declaration; the caller must fail before any credential-bearing effect.
 * A resolved `value` of `null` is the ordinary unconfigured/empty credential.
 */
export async function readCurrentRunnerManagedServiceDeclaredSecret(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    secretId: string;
    canonicalOrigin: string;
    signal?: AbortSignal;
  }>,
): Promise<Readonly<{ value: string | null; revision: string }> | null> {
  const response = await dispatchCurrentRunnerManagedServiceDeclaredSecret({
    authority: input.authority,
    operation: {
      kind: 'managed_server.secret.read',
      phase: 'read',
      secretId: input.secretId,
      canonicalOrigin: input.canonicalOrigin,
    },
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (
    !response.ok
    || response.result.kind !== 'managed_server.secret'
    || response.result.status !== 'resolved'
  ) {
    return null;
  }
  return Object.freeze({
    value: response.result.value,
    revision: response.result.revision,
  });
}

/**
 * Rechecks the same declaration against the CURRENT daemon immediately before
 * the runner dispatches a credential-bearing request. Anything other than an
 * exact `current` answer is refused.
 */
export async function revalidateCurrentRunnerManagedServiceDeclaredSecret(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    secretId: string;
    canonicalOrigin: string;
    expectedRevision: string;
    signal?: AbortSignal;
  }>,
): Promise<boolean> {
  const response = await dispatchCurrentRunnerManagedServiceDeclaredSecret({
    authority: input.authority,
    operation: {
      kind: 'managed_server.secret.read',
      phase: 'revalidate',
      secretId: input.secretId,
      canonicalOrigin: input.canonicalOrigin,
      expectedRevision: input.expectedRevision,
    },
    ...(input.signal ? { signal: input.signal } : {}),
  });
  return response.ok
    && response.result.kind === 'managed_server.secret'
    && response.result.status === 'current';
}

export async function validateCurrentRunnerManagedServiceEndpointRead(
  input: Readonly<{
    authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
    daemonCapability: string;
  }>,
): Promise<boolean> {
  const current =
    await readCurrentRunnerAgentRuntimeDaemonServiceAuthority({
      happyHomeDir: input.authority.happyHomeDir,
      publicReleaseRing: input.authority.publicReleaseRing,
      path: input.authority.path,
      expectedSessionId: input.authority.sessionId,
    });
  return Boolean(
    current
    && current.capability === input.daemonCapability,
  );
}

type DaemonServiceDispatchInput = Readonly<{
  authority: AgentRuntimeDaemonServiceAuthorityExpectedInput;
  createRequest(capability: string): AgentRuntimeDaemonServiceRequestV1;
  timeoutMs?: number | null;
  signal?: AbortSignal;
  /** Whatever a turn asks waits until its daemon has let that turn in. */
  admitsTurn?: true;
}>;

const runningTurnAdmissions = new Map<string, Promise<unknown>>();

async function waitForReplacementRunnerAuthority(
  expected: AgentRuntimeDaemonServiceAuthorityExpectedInput,
  incumbent: AgentRuntimeDaemonServiceAuthorityDocumentV2,
  signal: AbortSignal,
): Promise<AgentRuntimeDaemonServiceAuthorityDocumentV2 | null> {
  const statePath = configuration.daemonStateFile;
  signal.throwIfAborted();
  try {
    // Subscribe before the first read so a publication during the failed
    // connection or while installing the watcher cannot strand this request.
    const watcher = watch(dirname(statePath), { persistent: false });
    const changes = on(watcher, 'change', { signal, close: ['close'] });
    try {
      const readAttachment = async () => {
        const content = await readFile(statePath, 'utf8').catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (content === null) return undefined;
        const state = DaemonLocallyPersistedStateSchema.safeParse(JSON.parse(content));
        if (!state.success || state.data.httpPort === 0) return undefined;

        // The bootstrap publishes its listener after retained attachment and
        // its currentness fence. The authority file alone is published earlier.
        const current = await readAgentRuntimeDaemonServiceAuthority(expected);
        if (current?.httpPort === state.data.httpPort
          && (current.httpPort !== incumbent.httpPort || current.capability !== incumbent.capability)) {
          return current;
        }
        // A successor ready without this runner's authority is a refusal.
        return state.data.httpPort === incumbent.httpPort ? undefined : null;
      };
      const attachment = await readAttachment();
      if (attachment !== undefined) return attachment;
      for await (const [, filename] of changes) {
        if (filename != null && filename !== basename(statePath)) continue;
        const attachment = await readAttachment();
        if (attachment !== undefined) return attachment;
      }
    } finally {
      watcher.close();
      await changes.return?.();
    }
  } catch {
    signal.throwIfAborted();
  }
  return null;
}

export function dispatchCurrentAgentRuntimeDaemonServiceRequest(
  input: DaemonServiceDispatchInput,
): Promise<AgentRuntimeDaemonServiceResponseV1> {
  const dispatched = dispatchCurrentAuthority(input);
  if (input.admitsTurn) {
    const { path } = input.authority;
    const settled = dispatched.catch(() => undefined).then(() => {
      if (runningTurnAdmissions.get(path) === settled) runningTurnAdmissions.delete(path);
    });
    runningTurnAdmissions.set(path, settled);
  }
  return dispatched;
}

async function dispatchCurrentAuthority(
  input: DaemonServiceDispatchInput,
): Promise<AgentRuntimeDaemonServiceResponseV1> {
  const authority =
    await readAgentRuntimeDaemonServiceAuthority(input.authority);
  if (!authority) {
    logger.infoFile('[AgentRuntime] Daemon service authority refused', {
      sessionId: input.authority.sessionId,
      checkpoint: 'authority_read',
      code: NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE,
    });
    return unavailableResponse(undefined, { phase: 'agent_runtime.authority_read', errorClass: 'Error', errorCode: null, httpStatus: null });
  }

  return dispatchResolvedAuthority(input, authority);
}

/** Resolve this process's authority and use that document for the immediate dispatch. */
export async function dispatchAgentRuntimeDaemonServiceRequestForCurrentRunner(
  input: Omit<DaemonServiceDispatchInput, 'authority'> & Readonly<{
    authority: Pick<AgentRuntimeDaemonServiceAuthorityExpectedInput, 'happyHomeDir' | 'publicReleaseRing' | 'path' | 'sessionId'>;
  }>,
): Promise<AgentRuntimeDaemonServiceResponseV1 | null> {
  const authority = await readCurrentRunnerAgentRuntimeDaemonServiceAuthority({
    ...input.authority, expectedSessionId: input.authority.sessionId,
  });
  if (!authority) return null;
  return dispatchResolvedAuthority({
    ...input, authority: { ...input.authority, runner: authority.runner, retainedAgent: authority.retainedAgent },
  }, authority);
}

function dispatchResolvedAuthority(
  input: DaemonServiceDispatchInput,
  authority: AgentRuntimeDaemonServiceAuthorityDocumentV2,
): Promise<AgentRuntimeDaemonServiceResponseV1> {
  // Native launch preparation can await Project setup, approval and requester
  // admission. Its containing operation owns cancellation and any deadline;
  // elapsed transport time does not establish a failed privileged effect.
  const timeoutMs = input.timeoutMs ?? null;
  const timeoutSignal =
    timeoutMs === null ? null : AbortSignal.timeout(timeoutMs);
  const signal = input.signal && timeoutSignal
    ? AbortSignal.any([input.signal, timeoutSignal])
    : input.signal ?? timeoutSignal ?? undefined;
  return dispatchAtAuthority(input, authority, signal, timeoutSignal, true);
}

async function dispatchAtAuthority(
  input: DaemonServiceDispatchInput,
  authority: AgentRuntimeDaemonServiceAuthorityDocumentV2,
  signal: AbortSignal | undefined,
  timeoutSignal: AbortSignal | null,
  allowAttachmentWait: boolean,
): Promise<AgentRuntimeDaemonServiceResponseV1> {
  const issuedRequest = input.createRequest(authority.capability);
  const request = AgentRuntimeDaemonServiceRequestV1Schema.parse({ ...issuedRequest,
    context: { ...issuedRequest.context, ...(input.authority.executionRunSnapshotId
      ? { executionRunSnapshotId: input.authority.executionRunSnapshotId } : {}) },
  });
  if (request.context.token !== authority.capability) {
    return unavailableResponse();
  }

  const operation = request.operation;
  if ('witness' in operation && operation.kind !== 'turn.admission.authorize') await runningTurnAdmissions.get(input.authority.path);
  const waitForAttachment = allowAttachmentWait && input.signal && !input.authority.executionRunSnapshotId
    && (isTurnPreparationOperation(operation)
      || (operation.kind === 'plugin_services.managed_provider.read_shared_gateway_access_v1' && !operation.outage));

  try {
    const response = await readDaemonControlHttpResponse({
      httpPort: authority.httpPort,
      path: AGENT_RUNTIME_DAEMON_SERVICES_PATH,
      headers: buildDaemonControlHttpHeaders(authority.capability),
      body: request,
      ...(signal ? { signal } : {}),
    });
    const rawBody = response.body;
    if (
      response.status === 401
      || response.status === 403
      || response.status === 501
      || response.status === 503
    ) {
      // Only the route's two post-dispatch custody responses prove dispatch
      // occurred. A merely well-formed typed 503 may still be a pre-dispatch
      // refusal and therefore is not evidence of an ambiguous effect. The
      // privileged effect behind these responses may already have
      // run, so the only honest classification is outcome unknown — never a
      // proven pre-dispatch miss. Every other 503 shape (the daemon-quiescing
      // refusal or an unparseable body) was refused before dispatch.
      let settledCandidate: unknown = null;
      try { settledCandidate = rawBody.trim() ? JSON.parse(rawBody) as unknown : null; }
      catch { /* Malformed control responses retain the existing classification. */ }
      const settled = AgentRuntimeDaemonServiceResponseV1Schema.safeParse(settledCandidate);
      if (response.status === 403 && operation.kind === 'provider_broker.binding.open'
        && settled.success && !settled.data.ok
        && settled.data.error.failureCause?.phase === PROVIDER_BROKER_CARRIER_OPEN_PHASE) {
        return settled.data;
      }
      const daemonShuttingDown = settledCandidate !== null && typeof settledCandidate === 'object'
        && 'errorCode' in settledCandidate && settledCandidate.errorCode === 'daemon_shutting_down';
      if (daemonShuttingDown && waitForAttachment && signal) {
        const replacement = await waitForReplacementRunnerAuthority(input.authority, authority, signal);
        if (replacement) return await dispatchAtAuthority(input, replacement, signal, timeoutSignal, false);
      }
      if (await didCurrentRunnerAuthorityRotate({
        expected: input.authority,
        observed: authority,
      })) {
        throw createRunnerAgentRuntimeDaemonServiceAuthorityTransitionError();
      }
      // Preserve the failed boundary before the effect classifier deliberately
      // collapses it. Only admitted diagnostic codes enter this local record;
      // capability paths, tokens, request content and response text never do.
      const diagnosticCode = settled.success && !settled.data.ok
        ? readMcpRequestAuthDiagnosticCode(settled.data.error)
        : daemonShuttingDown
          ? 'daemon_shutting_down'
          : NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE;
      logger.infoFile('[AgentRuntime] Daemon service authority refused', {
        sessionId: input.authority.sessionId,
        checkpoint: 'daemon_response',
        operation: request.operation.kind,
        httpStatus: response.status,
        code: diagnosticCode,
      });
      // The existing private cause carries code-only evidence for MCP omission
      // logs. It never changes whether a privileged effect was attempted.
      let cause: RunnerDaemonPluginServicesPreparationCauseV1 | undefined;
      if (request.operation.kind === 'mcp.request_auth.open') {
        const code = diagnosticCode === NATIVE_AGENT_SESSION_EFFECT_AUTHORITY_UNAVAILABLE_CODE
          && !(settled.success && !settled.data.ok)
          ? 'mcp_request_auth_unavailable' : diagnosticCode;
        cause = { code, stage: 'dispatch' };
      }
      if (response.status === 503) {
        if (
          settled.success
          && settled.data.ok === false
          && (
            settled.data.error.code
              === 'agent_runtime_daemon_service_admission_custody_unavailable'
            || settled.data.error.code
              === 'agent_runtime_daemon_service_admission_invalid'
          )
        ) {
          return unknownOutcomeResponse(cause, responseCause(response.status));
        }
      }
      return unavailableResponse(cause, responseCause(response.status));
    }
    const parsedBody = rawBody.trim()
      ? JSON.parse(rawBody) as unknown
      : null;
    const parsed =
      AgentRuntimeDaemonServiceResponseV1Schema.safeParse(parsedBody);
    if (
      parsed.success
      && (response.ok || parsed.data.ok === false)
    ) {
      return parsed.data;
    }
    if (await didCurrentRunnerAuthorityRotate({
      expected: input.authority,
      observed: authority,
    })) {
      throw createRunnerAgentRuntimeDaemonServiceAuthorityTransitionError();
    }
    return unknownOutcomeResponse(undefined, responseCause(response.status));
  } catch (error) {
    input.signal?.throwIfAborted();
    if (
      isCurrentRunnerAgentRuntimeDaemonServiceAuthorityTransition(error)
    ) {
      throw error;
    }
    if (waitForAttachment && signal && !signal.aborted && readNormalizedConnectionErrorCode(error) === 'ECONNREFUSED') {
      const replacement = await waitForReplacementRunnerAuthority(input.authority, authority, signal);
      if (replacement) return dispatchAtAuthority(input, replacement, signal, timeoutSignal, false);
      return unavailableResponse(undefined, projectActionFailureCauseV1(error, 'agent_runtime.daemon_connect'));
    }
    if (await didCurrentRunnerAuthorityRotate({
      expected: input.authority,
      observed: authority,
    })) {
      throw createRunnerAgentRuntimeDaemonServiceAuthorityTransitionError();
    }
    if (isProvenPreDispatchConnectionFailure(error)) {
      return unavailableResponse(undefined, projectActionFailureCauseV1(error, 'agent_runtime.daemon_connect'));
    }
    return unknownOutcomeResponse(timeoutSignal?.aborted
      ? { code: 'TimeoutError', stage: 'dispatch' }
      : undefined, projectActionFailureCauseV1(error, 'agent_runtime.daemon_response'));
  }
}
