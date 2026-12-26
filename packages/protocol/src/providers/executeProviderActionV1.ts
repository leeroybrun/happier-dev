import { PairingContentRelinkRequiredError } from '../crypto/pairingProvisioning.js';
import { normalizeActionExecutorThrownError } from '../actions/executor/normalizeActionExecutorThrownError.js';
import { ActionApprovalRequestCreatedResultSchema, createActionExecuteFailureError, isActionOutcomeUnknownErrorCodeV1, parseActionExecuteFailure, type ActionExecuteResult } from '../actions/actionExecutionResult.js';
import type { ActionExecutorContext, ActionExecutorDeps } from '../actions/executor/types.js';
import { RPC_METHODS } from '../rpc/methods.js';
import { readMachineRpcFailureReply, readRpcErrorCode, RPC_ERROR_CODES } from '../rpc/errors.js';
import { readRecord } from '../inputs/inputRecords.js';
import { createProviderErrorV1, ProviderErrorV1Schema, providerErrorFromRpcFailure } from './errors.js';
import { failProviderActionV1 } from './refusalTextV1.js';
import { PROVIDER_ACTION_OUTPUT_SCHEMAS_V1, PROVIDER_CONNECTION_ACTION_ID_BY_OPERATION_V1, resolveProviderActionOwnerV1, type ProviderActionInputByIdV1, type ProviderActionRequestV1 } from './providerActionsV1.js';
import { resolveProviderActionRpcRouteV1 } from './providerActionIdsV1.js';
import { approvedAddressChangeStandsV1 } from './connections/endpointPolicyReviewV1.js';
import { resolveProviderActionOwnershipV1 } from './providerActionOwnershipV1.js';
import { isActionRefusedWithoutRequesterSignInV1 } from '../auth/restrictedMachineCredentialScope.js';
export { resolveProviderActionRpcRouteV1 } from './providerActionIdsV1.js';
import type { ProviderMachineGrantV1 } from './grants/v1.js';
import type { ProviderMachineNotAskedV1 } from './connections/accountProviderActionV1.js';
import type { ProviderConnectionId } from './ids.js';
import { classifyProviderEndpointSyntaxScope } from './safety/url.js';
import { readSessionModelSelectionIntentSourceV1, type ProviderDefaultModelSelectionMutationV1 } from './selection/v1.js';
import { projectSessionModelSelectionV2ToV1 } from './selection/projection.js';
import { SessionModelSelectionV2Schema, type SessionModelSelectionV1 } from './selection/schemas.js';
import type { AccountSettingsMutationResult } from '../account/settings/accountSettingMutationV1.js';
import { DaemonProviderBindingStatusRequestV1Schema, DaemonProviderBindingStatusResponseV1Schema, type DaemonProviderConnectionViewV1 } from '../rpc/providers.js';
import { readSessionProviderBindingMetadataStateV1 } from './sessions/bindingMetadataV1.js';

type AccountActionId = 'providers.defaults.set' | 'providers.models.source_visibility.set' | 'providers.gateways.choose';
type ProviderMachineEnableInputV1 = ProviderActionInputByIdV1['providers.connections.enabled.set'] & Readonly<{ machineId: string }>;
type RpcRequest = Exclude<ProviderActionRequestV1, { actionId: AccountActionId }>;

function readBindingStatusModelSelection(metadata: Readonly<Record<string, unknown>>): SessionModelSelectionV1 | null {
  if (metadata.modelSelectionIntentV2 !== undefined) {
    const intent = SessionModelSelectionV2Schema.safeParse(metadata.modelSelectionIntentV2);
    return intent.success ? projectSessionModelSelectionV2ToV1(intent.data) : null;
  }
  const intent = readSessionModelSelectionIntentSourceV1({ canonical: metadata.modelSelectionIntentV1, legacy: undefined });
  return intent.status === 'canonical' && intent.intent.selection
    ? { v: 1, updatedAt: intent.intent.updatedAt, ref: intent.intent.selection }
    : null;
}

/** Another person's Machine resolves the grant and can't write the requester's catalog. The device that asked saves it. */
export async function saveReturnedProviderMachineGrantV1(request: ProviderActionRequestV1, result: unknown, context: ActionExecutorContext,
  save: (request: ProviderActionRequestV1, context: ActionExecutorContext, machineGrant: ProviderMachineGrantV1) => Promise<ActionExecuteResult>,
): Promise<ActionExecuteResult> {
  // Only turning it on there asks that Machine for a grant.
  if (request.actionId !== 'providers.connections.enabled.set' || resolveProviderActionOwnerV1(request) !== 'machine') return { ok: true, result };
  const output = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1[request.actionId].safeParse(result);
  if (!output.success || !('machineGrant' in output.data) || !output.data.machineGrant) return { ok: true, result };
  const { machineGrant, ...enabled } = output.data;
  const saved = await save(request, context, machineGrant);
  return saved.ok ? { ok: true, result: enabled } : saved;
}

function rpcErrorContext(request: RpcRequest, machineId: string) {
  let connectionId: string | undefined;
  switch (request.actionId) {
    case 'providers.binding.status':
      connectionId = 'launchBinding' in request.input ? request.input.launchBinding.connectionId : undefined;
      break;
    case 'providers.models.projection':
    case 'providers.models.refresh':
      connectionId = 'connectionId' in request.input ? request.input.connectionId : request.input.currentSelection?.providerConnectionId ?? undefined;
      break;
    case 'providers.models.visibility.set':
      connectionId = request.input.ref.providerConnectionId ?? undefined;
      break;
    case 'providers.models.visibility.reset':
      connectionId = request.input.scope.kind === 'connection' ? request.input.scope.connectionId : undefined;
      break;
    case 'providers.models.visibility.bulk': {
      const first = request.input.changes[0]?.ref.providerConnectionId;
      connectionId = first && request.input.changes.every(change => change.ref.providerConnectionId === first) ? first : undefined;
      break;
    }
    default:
      connectionId = 'connectionId' in request.input ? request.input.connectionId : undefined;
  }
  const input = readRecord(request.input);
  return { machineId,
    ...(connectionId ? { connectionId } : {}),
    ...(typeof input.sourceProfileId === 'string' ? { sourceProfileId: input.sourceProfileId } : {}),
  };
}

/** Turns a saved connection on where only that Machine can. The save stands either way; the connection says why it is still off. */
async function enableSavedConnectionV1<T extends { connection: DaemonProviderConnectionViewV1 }>(saved: T, input: ProviderMachineEnableInputV1,
  enable: (input: ProviderMachineEnableInputV1) => Promise<unknown>): Promise<T> {
  let error;
  try {
    const enabled = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.connections.enabled.set'].parse(await enable(input));
    if (enabled.status !== 'error') return 'connection' in enabled ? { ...saved, connection: enabled.connection } : saved;
    error = enabled.error;
  } catch (caught) {
    error = providerErrorFromRpcFailure(caught, { machineId: input.machineId, connectionId: input.connectionId });
  }
  return { ...saved, connection: { ...saved.connection, authorizationError: error } };
}

/**
 * What a committed save still owes its chosen Machine, for Actions, Machine RPC and the SDK facade:
 * its own grant for an address only that Machine reaches, otherwise one check of the saved key or keyless address.
 */
export async function completeSavedProviderConnectionV1(request: ProviderActionRequestV1, saved: unknown, host: Readonly<{
  /** The Machine's own enable, which derives the grant from what it resolves. */
  enable(input: ProviderMachineEnableInputV1): Promise<unknown>;
  probe(input: Readonly<{ machineId: string; connectionId: ProviderConnectionId }>): Promise<unknown>;
  describe(input: Readonly<{ machineId: string; connectionId: ProviderConnectionId }>): Promise<unknown>;
}>): Promise<unknown> {
  // Account authoring remains usable without a Machine. Machine-private creation
  // already probes inside its authoring owner, so it must not be checked again.
  if (resolveProviderActionOwnerV1(request) !== 'accountCatalog'
    || (request.actionId !== PROVIDER_CONNECTION_ACTION_ID_BY_OPERATION_V1.createContribution
      && request.actionId !== PROVIDER_CONNECTION_ACTION_ID_BY_OPERATION_V1.createCustom) || !request.input.machineId) return saved;
  const parsed = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1[request.actionId].safeParse(saved);
  if (!parsed.success || parsed.data.status !== 'success' || !('connection' in parsed.data)) return saved;
  const output = parsed.data;
  const machineId = request.input.machineId;
  const connectionId = output.connection.connectionId;
  // The Account grant just written cannot authorize a loopback or private address; the Machine refreshes what it enables.
  if (request.input.enable && output.created && output.connection.endpoints.some(endpoint =>
    endpoint.baseUrl !== null && classifyProviderEndpointSyntaxScope(endpoint.baseUrl) === 'machine')) {
    return enableSavedConnectionV1(output, { action: 'setEnabled', scope: 'machine', enabled: true, machineId, connectionId }, host.enable);
  }
  const { credential } = output.connection;
  // Without a key, an enabled address is still checked: its name may lead where only this Machine's own consent reaches.
  // A managed service has no address yet, and saving never starts it.
  if (!credential?.accountBound && (credential || !request.input.enable || !output.created
    || output.connection.deployment.kind !== 'external')) return saved;
  try {
    const probe = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.probe'].parse(await host.probe({ machineId, connectionId }));
    if (probe.status === 'not_supported') return saved;
    // The probe owns health; read its published summary rather than deriving
    // a second health verdict from its model list, including failed observations.
    const described = await host.describe({ machineId, connectionId })
      .then(value => PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.connections.describe'].parse(value))
      .catch(caught => ({ status: 'error' as const,
        error: providerErrorFromRpcFailure(caught, { machineId, connectionId }) }));
    const connection = described.status === 'success'
      ? described.connections.find(row => row.connectionId === connectionId) ?? output.connection : output.connection;
    const error = probe.status === 'error' ? probe.error : described.status === 'error' ? described.error : null;
    return { ...output, connection: error ? { ...connection, authorizationError: error } : connection };
  } catch (caught) {
    // Verification cannot undo a committed save, including an unreachable Machine.
    const error = providerErrorFromRpcFailure(caught, { machineId, connectionId });
    return { ...output, connection: { ...output.connection, authorizationError: error } };
  }
}

/** One dispatch owner: Account catalog semantics and exact-machine runtime effects. */
export function createProviderActionExecuteV1(host: Readonly<{
  assertCurrent(context: ActionExecutorContext, request: ProviderActionRequestV1): void;
  /** Authenticated owner-only snapshot; no Provider decision is made by the host. */
  readSessionMetadata?(input: Readonly<{ machineId: string; sessionId: string }>, context: ActionExecutorContext): Promise<Readonly<Record<string, unknown>> | null>;
  rpc(input: Readonly<{ machineId: string; method: string; request: ProviderActionRequestV1; context: ActionExecutorContext;
    operationTimeoutMs?: null }>): Promise<unknown>;
  setDefault(input: ProviderDefaultModelSelectionMutationV1, context: ActionExecutorContext): Promise<Pick<AccountSettingsMutationResult, 'status'>>;
  account?(request: ProviderActionRequestV1, context: ActionExecutorContext, machineGrant?: ProviderMachineGrantV1 | ProviderMachineNotAskedV1): Promise<ActionExecuteResult>;
  /** This device may turn a connection on for a Machine it can't ask: the person's own App, not a paired terminal, whose request is asked about there. */
  enablesWithoutMachine?: true;
}>): NonNullable<ActionExecutorDeps['providerActionExecute']> {
  const execute = async (request: ProviderActionRequestV1, context: ActionExecutorContext): Promise<ActionExecuteResult> => {
    host.assertCurrent(context, request);
    const owner = resolveProviderActionOwnerV1(request);
    const enable = async (input: ProviderMachineEnableInputV1) => {
      const enabled = await execute({ actionId: 'providers.connections.enabled.set', input }, context);
      if (!enabled.ok) throw createActionExecuteFailureError(enabled);
      return enabled.result;
    };
    const describe = (input: Readonly<{ machineId: string; connectionId: ProviderConnectionId }>) => host.rpc({ machineId: input.machineId,
      method: RPC_METHODS.DAEMON_PROVIDERS_CONNECTIONS_DESCRIBE, context, request: { actionId: 'providers.connections.describe', input } });
    if (owner === 'accountCatalog' && host.account) {
      const saved = await host.account(request, context);
      if (!saved.ok) return saved;
      return { ...saved, result: await completeSavedProviderConnectionV1(request, saved.result, {
        enable,
        probe: input => host.rpc({ machineId: input.machineId, method: RPC_METHODS.DAEMON_PROVIDERS_PROBE, context,
          request: { actionId: 'providers.probe', input } }),
        describe,
      }) };
    }
    if (request.actionId === 'providers.models.source_visibility.set' || request.actionId === 'providers.gateways.choose') {
      return { ok: false, errorCode: 'provider_account_action_unavailable', error: 'provider_account_action_unavailable' };
    }
    if (request.actionId === 'providers.defaults.set') {
      const outcome = await host.setDefault(request.input, context);
      if (outcome.status === 'applied' || outcome.status === 'satisfied' || outcome.status === 'unchanged') {
        return { ok: true, result: { status: 'updated' } };
      }
      const errorCode = outcome.status === 'outcomeUnknown'
        ? 'account_settings_mutation_outcome_unknown'
        : `account_settings_mutation_${outcome.status}`;
      return { ok: false, errorCode, error: errorCode, details: outcome };
    }
    if (owner !== 'machine') {
      return { ok: false, errorCode: 'provider_account_action_unavailable', error: 'provider_account_action_unavailable' };
    }
    if (request.actionId === 'providers.binding.status' && 'sessionId' in request.input) {
      const { sessionId, machineId } = request.input;
      const metadata = await host.readSessionMetadata?.({ sessionId, machineId }, context);
      if (!metadata || metadata.machineId !== machineId) {
        return { ok: false, errorCode: 'session_target_unavailable', error: 'session_target_unavailable' };
      }
      const binding = readSessionProviderBindingMetadataStateV1(metadata);
      const selection = readBindingStatusModelSelection(metadata);
      const prepared = DaemonProviderBindingStatusRequestV1Schema.safeParse({ machineId,
        agentTargetKey: selection?.ref.agentTargetKey, selection,
        launchBinding: binding.kind === 'valid' ? binding.binding : null });
      if (!prepared.success) {
        const error = createProviderErrorV1('provider_binding_changed', { machineId });
        return failProviderActionV1(error);
      }
      request = { actionId: request.actionId, input: prepared.data };
    }
    const machineId = 'machineId' in request.input ? request.input.machineId : undefined;
    if (!machineId) return { ok: false, errorCode: 'provider_machine_required', error: 'provider_machine_required' };
    const { method, mutation } = resolveProviderActionRpcRouteV1(request.actionId);
    const schema = request.actionId === 'providers.binding.status'
      ? DaemonProviderBindingStatusResponseV1Schema : PROVIDER_ACTION_OUTPUT_SCHEMAS_V1[request.actionId];
    const input = readRecord(request.input);
    const errorContext = rpcErrorContext(request, machineId);
    // The owner's yes to a new address also covers this Machine's consent, where it is on now; only its own enable renews that.
    const approvedWhereOn = request.actionId === 'providers.connections.endpoint.set' && request.input.machineId
      && context.approvedActionReplay?.approvedProviderAddress ? { machineId: request.input.machineId, connectionId: request.input.connectionId } : null;
    const current = approvedWhereOn && await describe(approvedWhereOn)
      .then(value => PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.connections.describe'].safeParse(value).data, () => undefined);
    const connection = current?.status === 'success' ? current.connections.find(row => row.connectionId === approvedWhereOn?.connectionId) : undefined;
    const wasOn = connection?.grants.effectiveState === 'valid';
    if (connection && request.actionId === 'providers.connections.endpoint.set') {
      const { endpointTemplateId } = request.input;
      if (approvedAddressChangeStandsV1(context.approvedActionReplay?.approvedProviderAddress,
        connection.endpoints.find(endpoint => endpoint.endpointTemplateId === endpointTemplateId)?.baseUrl, request.input)) {
        // The Machine still saves only at this revision, so a change after this read is not overwritten.
        request = { ...request, input: { ...request.input, expectedRevision: connection.revision } };
      }
    }
    let result: unknown;
    try {
      result = await host.rpc({ machineId, method, request, context,
        // The projection owns its end-to-end Provider budget and source-scoped
        // refusals. A shorter acknowledgement timer would discard those results.
        ...(method === RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION ? { operationTimeoutMs: null } : {}),
      });
      // A successful Home ACK can carry the daemon manager's failure reply.
      // Decode it before validating this Action's Provider-domain response.
      const failed = readMachineRpcFailureReply(result);
      if (failed) throw failed;
    } catch (caught) {
      if (caught instanceof PairingContentRelinkRequiredError) {
        return { ok: false, ...normalizeActionExecutorThrownError(caught) };
      }
      // Admission/currentness refusals happen before transport and are not uncertain mutations.
      if (caught && typeof caught === 'object' && 'code' in caught &&
        ['action_account_scope_changed', 'scope-retired', 'server_scope_mismatch', 'not_authenticated'].includes(String(caught.code))) throw caught;
      const typed = ProviderErrorV1Schema.safeParse(caught);
      const refusal = parseActionExecuteFailure(caught);
      // Nothing was sent. The start brings the connection along, so the person still sees and chooses its saved models for that Machine.
      if (refusal?.failureCause && host.account && isActionRefusedWithoutRequesterSignInV1(refusal) && !context.externalActionExecutionAuthorization
        && resolveProviderActionOwnershipV1(request).answeredWithoutMachine && (!mutation || host.enablesWithoutMachine)) {
        return host.account(request, context, { machineId, cause: refusal.failureCause });
      }
      if (refusal && !isActionOutcomeUnknownErrorCodeV1(refusal.errorCode) && refusal.errorCode !== 'invalid_action_output') return refusal;
      const rpcCode = readRpcErrorCode(caught);
      const refusedBeforeEffect = readRecord(caught).effectAttempted === false
        || rpcCode === RPC_ERROR_CODES.FORBIDDEN
        || rpcCode === RPC_ERROR_CODES.METHOD_NOT_AVAILABLE
        || rpcCode === RPC_ERROR_CODES.METHOD_NOT_FOUND;
      const error = typed.success ? typed.data : mutation && !refusedBeforeEffect
        ? createProviderErrorV1('provider_rpc_mutation_outcome_unknown', errorContext)
        // A question changes nothing. Losing its answer (the Machine went to sleep or offline) means only that it did not answer.
        : isActionOutcomeUnknownErrorCodeV1(refusal?.errorCode ?? rpcCode) && !mutation
        ? createProviderErrorV1('agent_timeout', errorContext, caught)
        : providerErrorFromRpcFailure(caught, errorContext);
      return failProviderActionV1(error);
    }
    // Forwarded Actions may await approval rather than carry Provider output.
    // Keep only this invocation's receipt for the existing Action continuation.
    if (readRecord(result).kind === 'approval_request_created') {
      const pending = ActionApprovalRequestCreatedResultSchema.safeParse(result);
      if (pending.success && pending.data.actionId === request.actionId) {
        host.assertCurrent(context, request);
        return { ok: true, result: pending.data };
      }
    }
    const parsed = schema.safeParse(result);
    // A different successful operation is not an acknowledgement of this request.
    const output = parsed.success ? readRecord(parsed.data) : {};
    if (!parsed.success || output.status === 'success' && typeof output.action === 'string' && output.action !== input.action) {
      const error = createProviderErrorV1(mutation ? 'provider_rpc_mutation_outcome_unknown' : 'provider_rpc_response_invalid', errorContext);
      return failProviderActionV1(error);
    }
    // Mutation ACKs survive post-commit Account retirement; reads never disclose stale content.
    if (!mutation) host.assertCurrent(context, request);
    if (wasOn && approvedWhereOn) {
      const saved = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.connections.endpoint.set'].parse(parsed.data);
      if (saved.status === 'success' && 'connection' in saved && saved.connection.grants.effectiveState !== 'valid') {
        return { ok: true, result: await enableSavedConnectionV1(saved, { action: 'setEnabled', scope: 'machine', enabled: true, ...approvedWhereOn }, enable) };
      }
    }
    // A Machine answering for someone passes the grant back.
    return host.account && !context.externalActionExecutionAuthorization
      ? await saveReturnedProviderMachineGrantV1(request, parsed.data, context, host.account)
      : { ok: true, result: parsed.data };
  };
  return execute;
}
