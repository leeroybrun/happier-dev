import { isRecord } from '@happier-dev/protocol/common/records';
import { type DeploymentBindingSavedSecretRevisionV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import { resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { projectDeploymentFailureRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { readDeploymentReceiptFailureCodeV1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { DEPLOYMENT_SKIPPED_STATE_V1 } from '@happier-dev/protocol/deployments/deploymentStateV1';
import { deploymentAuthorizationFailure, readDeploymentAuthorizationFailure } from './deploymentAuthorizationFailure';
import { projectUnsignedHomeAuthorizationHttpFailure, SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import { deploymentOutputValidationFailure } from './outputValidation';
import { projectDeploymentException, readHomeStorageRefusal, readHomeStorageWriteRefusal, refuseDeploymentArtifactRead } from './deploymentFailure';
import { DeploymentEnvironmentGetResultV1Schema, DeploymentEnvironmentListHttpResultV1Schema,
  type DeploymentEnvironmentListInputV1, DeploymentPreviewArtifactReadAdmissionsV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readDeploymentTargetLinkForHost } from './readTargetLinkForHost';
import type { DeploymentArtifactDocumentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import axios from '@/api/client/credentialAxios';
import { readHttpStatus } from '@/api/client/httpStatusError';
import { DEPLOYMENT_STOP_ACCEPTED_HEADER_V1, DeploymentActionInputSchemasV1, DeploymentActionOutputSchemasV1, type DeploymentCancelInputV1, DeploymentTargetLinkStorageInputV1Schema, DeploymentHostedDeployAdmissionInputV1Schema, DeploymentHostedRollbackAdmissionInputV1Schema, DeploymentEnvironmentCreateResultV1Schema, type DeploymentActionInputV1, type DeploymentActionOutputV1, type DeploymentEnvironmentGetResultV1, type DeploymentReceiptResultV1, type DeploymentEnvironmentCreationReviewV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentDeployInputV1Schema, DeploymentRollbackInputV1Schema, isPreparedHostedDeploymentActionV1 } from '@happier-dev/protocol/deployments/deploymentDeployIntentV1';
import { DeploymentTeardownInputV1Schema, type DeploymentTeardownInputV1 } from '@happier-dev/protocol/deployments/deploymentTeardownRequestV1';
import { DeploymentPromoteInputV1Schema } from '@happier-dev/protocol/deployments/deploymentPromoteIntentV1';
import { DeploymentEnvironmentCreateInputV1Schema, DeploymentEnvironmentCreateAdmissionInputV1Schema } from '@happier-dev/protocol/deployments/deploymentEnvironmentCreateV1';
import { createDeploymentApprovalScopeResolverV1 } from '@happier-dev/protocol/deployments/deploymentApprovalScopeV1';
import { hasDeploymentEnvironmentContentPatchV1 } from '@happier-dev/protocol/deployments/deploymentEnvironmentContentPatchV1';
import type { ActionOperationDomainRefV1 } from '@happier-dev/protocol/actions/operations/v1';
import type { ActionExecutorContext, ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1, type DeploymentTransportActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { DeploymentHostedTelemetrySetStorageInputV1Schema, type DeploymentHostedTelemetrySetStorageInputV1 } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import type { DeploymentBindingsSetInputV1, DeploymentBindingsPreparedInputV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import type { DeploymentBindingsSetStorageInputV1 } from '@happier-dev/protocol/deployments/deploymentStorageInputsV1';
import type { MachineSecretGrantV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { isDeploymentPromoteActionIdV1, isDeploymentApprovalMetadataPreparationActionIdV1, DEPLOYMENT_TEARDOWN_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { DeploymentApprovalEnvironmentResultV1Schema, type DeploymentApprovalEnvironmentResultV1 } from '@happier-dev/protocol/deployments/deploymentApprovalScopeV1';
import { projectActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readHostAdmittedReviewedChildV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { isPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import { isDeploymentDomainNativeAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import {
  DeploymentEnvironmentAccessInputV1Schema, DeploymentEnvironmentAccessResultV1Schema,
  type DeploymentEnvironmentAccessInputV1, type DeploymentEnvironmentAccessResultV1,
  DEPLOYMENT_RECEIPTS_READ_BATCH_HTTP_PATH_V1, DeploymentReceiptReadBatchInputV1Schema, DeploymentReceiptReadBatchResultV1Schema,
  type DeploymentReceiptReadBatchInputV1, type DeploymentReceiptReadBatchResultV1, type DeploymentSecretRecipientV1,
} from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { MACHINE_ACTIVITY_LIST_ACTION_ID } from '@happier-dev/protocol/actions/specs/machineConnectionActionIdsV1';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { bindHomeDomainHttpRequestV1, classifyHomeDomainHttpMutationFailureV1, readHomeDomainConfirmedRollbackV1 } from '@happier-dev/protocol/actions/homeDomainHttpBinding';
import type { DeploymentEnvironmentContentPreparation, DeploymentEnvironmentContentPreparationResult, PreparedEnvironmentBindingContent } from './prepareEnvironmentContentForHost';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { normalizeServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { acquireRequesterAccountEncryptionCurrentness, type RequesterEnvironmentAccessObservation } from '@/api/client/accountEncryptionCurrentnessObservation';

type DeploymentStoragePreparation = DeploymentEnvironmentCreationReviewV1 & Readonly<{
  templateBindingCaptures?: readonly DeploymentBindingSavedSecretRevisionV1[];
}>;
type DeploymentEnvironmentRef = Extract<ActionOperationDomainRefV1, { kind: 'deploymentEnvironment' }>;
type ObserveTeardownSubject = (label: string, reference: DeploymentEnvironmentRef) => void;
type PreviewReadAdmissions = ReturnType<typeof DeploymentPreviewArtifactReadAdmissionsV1Schema.parse>;

type DeploymentRequestObservers = Readonly<{
  onStopAccepted?: () => void;
  onTeardownSubject?: ObserveTeardownSubject;
  onPreviewArtifactReads?: (admissions: PreviewReadAdmissions | undefined) => void;
}>;
type ReceiptSuccess = Extract<DeploymentReceiptResultV1, { ok: true; deploymentId: string }>;
type ReceiptAction = 'deployments.deploy' | 'deployments.rollback' | 'deployments.promote' | 'deployments.teardown';
export type DeploymentReceiptDispatchV1 = { [TAction in ReceiptAction]: Readonly<{
  actionId: TAction;
  input: TAction extends 'deployments.deploy' ? ReturnType<typeof DeploymentDeployInputV1Schema.parse>
    : TAction extends 'deployments.rollback' ? ReturnType<typeof DeploymentRollbackInputV1Schema.parse>
    : TAction extends 'deployments.teardown' ? DeploymentTeardownInputV1
    : ReturnType<typeof DeploymentPromoteInputV1Schema.parse>;
  receipt: ReceiptSuccess;
  context: ActionExecutorContext;
}> }[ReceiptAction];
export type PreparedDeploymentBindingStorageV1 = Omit<DeploymentBindingsSetStorageInputV1, 'grants'> & Readonly<{
  grants: readonly MachineSecretGrantV1[];
  providerVariables?: Extract<import('@happier-dev/protocol').DeploymentBindingsSetResultV1, { ok: true }>['providerVariables'];
  /** Reported in the Action result; never transported to Home. */
  secretRecipients?: DeploymentSecretRecipientV1[];
  /** Daemon-only effects that require the acknowledged Link CAS. Never transported to Home. */
  completeProviderVariables?: () => Promise<Readonly<{
    providerVariables: NonNullable<PreparedDeploymentBindingStorageV1['providerVariables']>;
    telemetrySyncAcknowledgement?: DeploymentBindingsSetStorageInputV1['telemetrySyncAcknowledgement'];
  }>>;
}>;
export type DeploymentBindingPreparationRequestV1 = Readonly<{
  input: DeploymentBindingsSetInputV1; context: ActionExecutorContext;
  /** Exact future placement from this invocation's admitted update operand. */
  buildMachineId?: string;
  /** Full candidate already admitted by the Environment content owner, before the same storage CAS. */
  environmentUpdate?: true;
  bindingContent?: PreparedEnvironmentBindingContent;
}>;
export type CliDeploymentEnvironmentAccessRead = (input: Omit<DeploymentEnvironmentAccessInputV1, 'environmentIds'>
  & Readonly<{ environmentIds: readonly string[] }>, context: ActionExecutorContext, effectActionId: string
) => Promise<DeploymentEnvironmentAccessResultV1 | ActionExecuteFailure>;
type CliDeploymentReceiptHeadersBatchRead = (input: Omit<DeploymentReceiptReadBatchInputV1, 'environmentIds'>
  & Readonly<{ environmentIds: readonly string[] }>, context: ActionExecutorContext
) => Promise<DeploymentReceiptReadBatchResultV1 | ActionExecuteFailure>;
const normalizeProviderVariables = (value: NonNullable<PreparedDeploymentBindingStorageV1['providerVariables']>, persisted: boolean) => ({ ...value, persisted });
const failure = (errorCode: string): ActionExecuteFailure => errorCode === 'invalid_action_output'
  ? deploymentOutputValidationFailure('deployments.home', undefined) : ({ ok: false, errorCode, error: errorCode });

const domainOperationUnavailable = (requiredFact: 'operationAcceptance' | 'requestId'): ActionExecuteFailure => {
  const phase = requiredFact === 'operationAcceptance'
    ? 'deployment.domain.operation_acceptance_missing' : 'deployment.domain.request_id_missing';
  return { ...failure('operation_unavailable'), error: `operation_unavailable (${phase})`,
    details: { requiredFact }, failureCause: { phase, errorClass: 'Error', errorCode: null, httpStatus: null } };
};
const transportRefusal = (error: unknown): ActionExecuteFailure | null => readHttpStatus(error) === 431
  ? { ...failure('request_headers_too_large'), details: { httpStatus: 431 } } : null;
/** Marks a throw from the Home transport itself; only that proves the Home could not be reached. */
class HomeTransportFailure extends Error {
  constructor(readonly transport: unknown) { super('home_transport_failed', { cause: transport }); }
}
const homeTransportFailure = (error: unknown): never => { throw new HomeTransportFailure(error); };
/** home_unreachable only for a proven Home transport failure; every other throw keeps its own typed cause. */
const homeRequestFailure = (error: unknown, context: ActionExecutorContext): ActionExecuteFailure => error instanceof HomeTransportFailure
  ? { ...failure('home_unreachable'), failureCause: normalizeActionExecutorThrownError(error.transport, 'deployment.home.request').failureCause }
  : projectDeploymentException(error, { signal: context.signal, phase: 'deployment.home.request' });
/** Admitted local or original-requester invalidations, not serialized operands or an ACL cache. */
export type CliDeploymentEnvironmentAccessObserve = (input: Readonly<{ serverId: string }>, context: ActionExecutorContext,
  listener: (event: RequesterEnvironmentAccessObservation) => void,
) => Promise<Readonly<{ dispose(): Promise<void> }> | ActionExecuteFailure>;
const localAdmissionFailure = (error: unknown): ActionExecuteFailure | null => error instanceof Error
  && 'code' in error && typeof error.code === 'string'
  && ['action_forbidden', 'authorityChanged', 'secret_use_client_required', 'secret_save_client_required'].includes(error.code)
  ? readDeploymentAuthorizationFailure(error) ?? failure(error.code) : null;

/** Account-bound storage carrier. The target owner alone executes and settles native effects. */
export function createCliDeploymentActionDeps(params: Readonly<{
  serverHttpBaseUrl: string;
  /** Private own-Account lifetime selected by the local composition, never a received requester fallback. */
  localAccount?: Readonly<{ accountId: string; token: string }>;
  admitAccount(serverId: string, context: ActionExecutorContext): ActionExecuteFailure | null | Promise<ActionExecuteFailure | null>;
  resolveRequestHeaders(context: ActionExecutorContext, actionId: string,
    request: Readonly<{ method: string; path: string; body?: unknown }>): Readonly<Record<string, string>> | null
      | Promise<Readonly<Record<string, string>> | null>;
  openLinkArtifact?(artifactId: string, context: ActionExecutorContext): Promise<DeploymentArtifactDocumentV1 | null>;
  dispatchReceipt(request: DeploymentReceiptDispatchV1): Promise<DeploymentReceiptResultV1 | ActionExecuteFailure>;
  admitTeardown?(input: DeploymentTeardownInputV1, context: ActionExecutorContext,
    onSubject?: ObserveTeardownSubject): Promise<ActionExecuteFailure | null>;
  prepareEnvironment?(request: DeploymentEnvironmentContentPreparation): Promise<DeploymentEnvironmentContentPreparationResult>;
  prepareBindings?(request: DeploymentBindingPreparationRequestV1):
    Promise<PreparedDeploymentBindingStorageV1 | ActionExecuteFailure>;
  prepareHostedTelemetry?(environment: Extract<DeploymentEnvironmentGetResultV1, { ok: true }>['environment'], enabled: boolean,
    context: ActionExecutorContext): Promise<Readonly<{ eventsPublicKey?: string;
        sealedContent?: DeploymentHostedTelemetrySetStorageInputV1['sealedContent'] }> | ActionExecuteFailure>;
}>): Pick<ActionExecutorDeps, 'deploymentAction' | 'resolveEnvironmentApprovalScope'> & Readonly<{
  readEnvironmentAccess: CliDeploymentEnvironmentAccessRead;
  readReceiptHeadersBatch: CliDeploymentReceiptHeadersBatchRead;
  observeEnvironmentAccessChanges: CliDeploymentEnvironmentAccessObserve;
  readSignedPreviewPage(input: DeploymentEnvironmentListInputV1, context: ActionExecutorContext): Promise<Readonly<{
    result: DeploymentActionOutputV1 | ActionExecuteFailure;
    admissions: PreviewReadAdmissions | undefined;
  }>>;
  requestStop(input: DeploymentCancelInputV1, context: ActionExecutorContext): Promise<Readonly<{
    result: ReturnType<(typeof DeploymentActionOutputSchemasV1)['deployments.cancel']['parse']> | ActionExecuteFailure;
    accepted: boolean;
  }>>;
}> {
  const observeEnvironmentAccessChanges: CliDeploymentEnvironmentAccessObserve = async (input, context, listener) => {
    let release: (() => Promise<void>) | undefined;
    let unsubscribe: (() => void) | undefined;
    let closed = false;
    const dispose = async () => {
      if (closed) return;
      closed = true;
      context.signal?.removeEventListener('abort', retire);
      unsubscribe?.();
      await release?.();
    };
    const retire = () => { listener({ kind: 'retired' }); void dispose(); };
    try {
      const denied = await params.admitAccount(input.serverId, context);
      if (denied) return denied;
      context.signal?.throwIfAborted();
      if (context.externalActionExecutionAuthorization) {
        const requester = readRequesterAccountActionContext(context.externalActionExecutionAuthorization);
        const binding = context.externalActionExecutionAuthorization.binding;
        if (!requester || requester.authorization.binding.accountId !== binding.accountId
          || requester.authorization.binding.serverIdentityId !== binding.serverIdentityId
          || normalizeServerHttpBaseUrl(requester.serverHttpBaseUrl) !== normalizeServerHttpBaseUrl(params.serverHttpBaseUrl)) {
          return failure('admission_unavailable');
        }
        if (!await requester.isCurrent()) return failure('action_forbidden');
        context.signal?.throwIfAborted();
        release = requester.retain();
        unsubscribe = requester.subscribeEnvironmentAccess(listener);
        // The caller reads access after this returns. History must arrive before that read, or it ends the new view.
        await requester.waitForPendingChanges?.(context.signal);
      } else {
        if (!params.localAccount) return failure('admission_unavailable');
        // Account admission above owns local authority; join its existing pooled Account/Home observation.
        const own = acquireRequesterAccountEncryptionCurrentness({ ...params.localAccount, serverBaseUrl: params.serverHttpBaseUrl });
        release = () => own.dispose();
        await own.read(context.signal, { requireLiveObservation: true });
        context.signal?.throwIfAborted();
        unsubscribe = own.subscribeEnvironmentAccess(listener);
        await own.waitForPendingChanges(context.signal);
      }
      context.signal?.addEventListener('abort', retire, { once: true });
      context.signal?.throwIfAborted();
      return { dispose };
    } catch (error) {
      await dispose();
      return projectDeploymentException(error, { signal: context.signal, phase: 'deployment.environment_access.observe' });
    }
  };
  async function readStoragePost<T extends Readonly<{ ok: boolean }>>(args: Readonly<{
    serverId: string; path: string; effectActionId: string; context: ActionExecutorContext;
    buildBody: (serverId: string) => unknown;
    emptyResult?: T;
    responseSchema: Readonly<{ safeParse(value: unknown): { success: true; data: T } | { success: false } }>;
  }>): Promise<T | ActionExecuteFailure> {
    const { serverId, path, effectActionId, context, buildBody, emptyResult, responseSchema } = args;
    try {
      const denied = await params.admitAccount(serverId, context);
      if (denied) return denied;
      context.signal?.throwIfAborted();
      if (emptyResult !== undefined) return emptyResult;
      const body = buildBody(context.externalActionExecutionAuthorization?.binding.serverIdentityId
        ?? (serverId === context.serverIdentityId ? serverId : await resolveServerProfileHomeIdentityId(serverId)) ?? serverId);
      if (body === undefined) return failure('invalid_parameters');
      const headers = await params.resolveRequestHeaders(context,
        context.externalActionExecutionAuthorization?.binding.actionId ?? effectActionId,
        { method: 'POST', path, body });
      if (!headers) return deploymentAuthorizationFailure('home_request_headers_refused');
      context.signal?.throwIfAborted();
      const response = await axios.request<unknown>({ method: 'POST', url: `${params.serverHttpBaseUrl}${path}`,
        headers, data: body, ...(context.signal ? { signal: context.signal } : {}), validateStatus: () => true })
        .catch(homeTransportFailure);
      context.signal?.throwIfAborted();
      const changed = await params.admitAccount(serverId, context);
      if (changed) return changed;
      context.signal?.throwIfAborted();
      const storageRefusal = readHomeStorageRefusal(response);
      if (storageRefusal) return storageRefusal;
      const parsed = responseSchema.safeParse(response.data);
      if (!parsed.success && (response.status === 401 || response.status === 403)) return projectUnsignedHomeAuthorizationHttpFailure(response.status);
      if (!parsed.success) return failure(response.status === 404 || response.status === 405 || response.status === 501
        ? 'unsupported_action' : 'invalid_action_output');
      if (!parsed.data.ok) return parsed.data;
      if (response.status < 200 || response.status >= 300) return failure('invalid_action_output');
      return parsed.data;
    } catch (error) {
      const thrown = error instanceof HomeTransportFailure ? error.transport : error;
      if (thrown instanceof SignedHomeAuthorizationHttpError) return thrown.failure;
      return context.signal?.aborted ? failure('cancelled')
        : transportRefusal(thrown) ?? localAdmissionFailure(thrown) ?? homeRequestFailure(error, context);
    }
  }

  const readEnvironmentAccess: CliDeploymentEnvironmentAccessRead = async (input, context, effectActionId) => {
    const selected = new Set(input.environmentIds);
    const result = await readStoragePost<DeploymentEnvironmentAccessResultV1>({
      serverId: input.serverId, path: '/v1/deployments/environments/access', effectActionId, context,
      ...(selected.size === 0 ? { emptyResult: { ok: true as const, items: [] } } : {}),
      buildBody(serverId) {
        const parsed = DeploymentEnvironmentAccessInputV1Schema.safeParse({ ...input, serverId, environmentIds: [...selected] });
        return parsed.success ? parsed.data : undefined;
      },
      responseSchema: DeploymentEnvironmentAccessResultV1Schema,
    });
    if (!result.ok) return result;
    for (const item of result.items) {
      if (!selected.delete(item.environmentId)) return failure('invalid_action_output');
    }
    return result;
  };

  const readReceiptHeadersBatch: CliDeploymentReceiptHeadersBatchRead = async (input, context) => {
    const selected = new Set(input.environmentIds);
    const result = await readStoragePost<DeploymentReceiptReadBatchResultV1>({
      serverId: input.serverId, path: DEPLOYMENT_RECEIPTS_READ_BATCH_HTTP_PATH_V1,
      effectActionId: MACHINE_ACTIVITY_LIST_ACTION_ID, context,
      buildBody(serverId) {
        const parsed = DeploymentReceiptReadBatchInputV1Schema.safeParse({ ...input, serverId, environmentIds: [...selected] });
        return parsed.success ? parsed.data : undefined;
      },
      responseSchema: DeploymentReceiptReadBatchResultV1Schema,
    });
    if (!result.ok) return result;
    for (const entry of result.results) {
      if (!selected.delete(entry.environmentId) || entry.items.some(row => row.environmentId !== entry.environmentId)) {
        return failure('invalid_action_output');
      }
    }
    return result;
  };
  function request(actionId: 'deployments.environments.get', input: DeploymentActionInputV1,
    context: ActionExecutorContext, authorizationActionId: 'deployments.environments.update'): Promise<DeploymentEnvironmentGetResultV1 | ActionExecuteFailure>;
  function request(actionId: DeploymentTransportActionIdV1, input: DeploymentActionInputV1,
    context: ActionExecutorContext, authorizationActionId?: DeploymentTransportActionIdV1,
    creationReview?: DeploymentStoragePreparation, approvalMetadata?: false, observers?: DeploymentRequestObservers): Promise<DeploymentActionOutputV1 | ActionExecuteFailure>;
  function request(actionId: 'deployments.environments.get', input: DeploymentActionInputV1,
    context: ActionExecutorContext, authorizationActionId: DeploymentTransportActionIdV1,
    creationReview: undefined, approvalMetadata: true): Promise<DeploymentApprovalEnvironmentResultV1 | ActionExecuteFailure>;
  async function request(actionId: DeploymentTransportActionIdV1, input: DeploymentActionInputV1,
    context: ActionExecutorContext, authorizationActionId: DeploymentTransportActionIdV1 = actionId,
    creationReview?: DeploymentStoragePreparation, approvalMetadata = false, observers?: DeploymentRequestObservers): Promise<DeploymentActionOutputV1 | DeploymentApprovalEnvironmentResultV1 | ActionExecuteFailure> {
    let issued = false;
    let method = 'POST';
    let preparedBindingArtifact: Pick<PreparedDeploymentBindingStorageV1, 'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'> | undefined;
    let preparedUpdateArtifact: typeof preparedBindingArtifact;
    let providerVariables: PreparedDeploymentBindingStorageV1['providerVariables'];
    let completeProviderVariables: PreparedDeploymentBindingStorageV1['completeProviderVariables'];
    let bindingsBody: (Omit<DeploymentBindingsSetStorageInputV1, 'grants'> & Readonly<{ grants: readonly MachineSecretGrantV1[] }>) | undefined;
    let secretRecipients: PreparedDeploymentBindingStorageV1['secretRecipients'];
    let bindingsPersisted = false;
    const withProviderEffect = (result: ActionExecuteFailure): ActionExecuteFailure => providerVariables
      ? { ...result, effectAttempted: true, details: {
        ...(isRecord(result.details) ? result.details : {}),
        providerVariables: normalizeProviderVariables(providerVariables, bindingsPersisted),
      } } : result;
    let preparedUpdateBindings: Pick<PreparedDeploymentBindingStorageV1, 'grants' | 'referencedSavedSecretRevisions'> | undefined;
    try {
      const denied = await params.admitAccount(input.serverId, context);
      if (denied) return denied;
      if (actionId === 'deployments.deploy' && !isPreparedHostedDeploymentActionV1(actionId, input) && !DeploymentDeployInputV1Schema.safeParse(input).success) return failure('client_required');
      if (actionId === 'deployments.targets.link' && !DeploymentTargetLinkStorageInputV1Schema.safeParse(input).success) return failure('client_required');
      if (actionId === 'deployments.rollback' && !isPreparedHostedDeploymentActionV1(actionId, input) && !DeploymentRollbackInputV1Schema.safeParse(input).success) return failure('client_required');
      let preparedHostedTelemetry: Readonly<{ eventsPublicKey?: string;
        sealedContent?: DeploymentHostedTelemetrySetStorageInputV1['sealedContent'] }> | undefined;
      if (actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1) {
        const telemetry = DeploymentActionInputSchemasV1[actionId].parse(input);
        if (telemetry.hostedEvents === undefined || !params.prepareHostedTelemetry) return failure('client_required');
        const current = await request(DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, {
          serverId: telemetry.serverId, environmentId: telemetry.environmentId,
        }, { ...context, onTransportIssued: undefined });
        if ('errorCode' in current) return current;
        const environment = DeploymentEnvironmentGetResultV1Schema.parse(current);
        if (!environment.ok) return failure(environment.error);
        const prepared = await params.prepareHostedTelemetry(environment.environment, telemetry.hostedEvents, context);
        if ('errorCode' in prepared) return prepared;
        preparedHostedTelemetry = prepared;
      }
      const hostedCreate = actionId === 'deployments.environments.create' && 'controllerMachineId' in input
        && input.controllerMachineId === null;
      if (actionId === 'deployments.environments.create' && !hostedCreate) {
        const prepared = DeploymentEnvironmentCreateInputV1Schema.safeParse(input);
        if (!prepared.success) {
          const { actionInputValidationFailure } = await import('@happier-dev/protocol/actions/executor/actionInputValidation');
          return actionInputValidationFailure(prepared.error);
        }
        input = prepared.data;
      }
      context.signal?.throwIfAborted();
      if (actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && !('detachKeepRunning' in input) && !('nothingDeployed' in input)) {
        if (!params.admitTeardown) return failure('unsupported_action');
        const unsupported = await params.admitTeardown(DeploymentTeardownInputV1Schema.parse(input), context, observers?.onTeardownSubject);
        if (unsupported) return unsupported;
      }
      let authoredEnvironmentInputDigest: string | undefined;
      if (actionId === 'deployments.environments.update' || actionId === 'deployments.environments.create' && !hostedCreate) {
        const preparedInput = actionId === 'deployments.environments.create'
          ? DeploymentEnvironmentCreateInputV1Schema.parse(input) : DeploymentActionInputSchemasV1[actionId].parse(input);
        let loaded: PreparedEnvironmentBindingContent['loaded'] | undefined;
        let prepareBuildPlacement = false;
        // Core retains this host-private review with its exact prepared input.
        // Direct prepared references still enter content admission below.
        let needsContentAdmission = actionId !== 'deployments.environments.create' || creationReview === undefined
          || 'purpose' in preparedInput && preparedInput.purpose === 'preview';
        if ('cloudflareWorkerBuilds' in preparedInput && preparedInput.cloudflareWorkerBuilds) needsContentAdmission = false;
        if ('patch' in preparedInput && preparedInput.patch) {
          // Placement alone does not open private definition content. Read its
          // exact current reference under the original update authorization;
          // this preparation read does not claim mutation custody.
          const current = await request('deployments.environments.get', {
            serverId: preparedInput.serverId, environmentId: preparedInput.environmentId,
          }, { ...context, onTransportIssued: undefined }, authorizationActionId);
          if ('errorCode' in current || !('ok' in current) || !current.ok) return current;
          if (!('environment' in current) || !('targetLinks' in current) || current.environment.id !== preparedInput.environmentId) return failure('invalid_action_output');
          if (current.environment.revision !== preparedInput.expectedRevision) return failure('deployment_conflict');
          needsContentAdmission = hasDeploymentEnvironmentContentPatchV1(preparedInput.patch)
            || preparedInput.patch.buildMachineId !== undefined
            || current.environment.contentArtifactId !== preparedInput.contentArtifactId
            || current.environment.contentHeaderVersion !== preparedInput.contentHeaderVersion
            || current.environment.contentBodyVersion !== preparedInput.contentBodyVersion;
          loaded = current;
          prepareBuildPlacement = preparedInput.patch.buildMachineId !== undefined
            && preparedInput.patch.buildMachineId !== current.environment.buildMachineId
            && preparedInput.patch.bindings === undefined && params.prepareBindings !== undefined;
        }
        if (needsContentAdmission) {
          if (!params.prepareEnvironment) return failure('client_required');
          const preparedContent = await params.prepareEnvironment({ actionId, input: preparedInput, context, loaded });
          if (preparedContent && 'errorCode' in preparedContent) return preparedContent;
          const candidate = preparedContent?.input ?? preparedInput;
          if (preparedContent) {
            input = preparedContent.input;
            authoredEnvironmentInputDigest = preparedContent.authoredInputDigest;
            if (actionId === 'deployments.environments.update' && ('patch' in preparedInput
              && hasDeploymentEnvironmentContentPatchV1(preparedInput.patch ?? {})
              || preparedContent.input.contentArtifactId !== preparedInput.contentArtifactId)) preparedUpdateArtifact = {
              contentArtifactId: preparedContent.input.contentArtifactId,
              contentHeaderVersion: preparedContent.input.contentHeaderVersion,
              contentBodyVersion: preparedContent.input.contentBodyVersion,
            };
          }
          if ('patch' in preparedInput && 'environmentId' in candidate
            && (preparedInput.patch?.bindings || prepareBuildPlacement)) {
            if (!params.prepareBindings) return failure('client_required');
            const prepared = await params.prepareBindings({ input: {
              serverId: candidate.serverId, environmentId: candidate.environmentId, expectedRevision: candidate.expectedRevision,
              contentArtifactId: candidate.contentArtifactId, contentHeaderVersion: candidate.contentHeaderVersion,
              contentBodyVersion: candidate.contentBodyVersion, referencedSavedSecretRevisions: [],
            }, context, bindingContent: preparedContent?.bindingContent,
              ...(preparedInput.patch?.bindings ? { environmentUpdate: true as const } : {}),
              ...(preparedInput.patch?.buildMachineId ? { buildMachineId: preparedInput.patch.buildMachineId } : {}) });
            if ('errorCode' in prepared) return prepared;
            preparedUpdateBindings = { grants: prepared.grants,
              referencedSavedSecretRevisions: prepared.referencedSavedSecretRevisions };
            secretRecipients = prepared.secretRecipients;
          }
        }
        const changed = await params.admitAccount(input.serverId, context);
        if (changed) return changed;
      }
      const spec = getActionSpec(actionId);
      if (!spec.serverTransport) throw new TypeError(`Missing deployment storage transport: ${actionId}`);
      const homeId = context.externalActionExecutionAuthorization?.binding.serverIdentityId
        ?? (input.serverId === context.serverIdentityId ? input.serverId
          : await resolveServerProfileHomeIdentityId(input.serverId));
      const targetedInput = homeId ? { ...input, serverId: homeId } : input;
      const linkDemand = actionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 && 'environmentId' in targetedInput
        && 'linkCoordinatesForPlugin' in targetedInput && targetedInput.linkCoordinatesForPlugin !== undefined
        ? targetedInput : undefined;
      const transportInput = linkDemand
        ? (({ linkCoordinatesForPlugin: _privateDemand, ...metadataInput }) => metadataInput)(linkDemand)
        : actionId === 'deployments.environments.create' && !hostedCreate ? (() => {
        const { copyFrom, copyPlan: _privatePlan, ...prepared } = DeploymentEnvironmentCreateInputV1Schema.parse(targetedInput);
        return { ...prepared, ...(copyFrom ? { copyFrom: {
          environmentId: copyFrom.environmentId, expectedRevision: copyFrom.expectedRevision,
        } } : {}) };
      })() : targetedInput;
      const bound = bindHomeDomainHttpRequestV1({ transport: spec.serverTransport,
        inputSchema: actionId === 'deployments.environments.create'
          ? DeploymentEnvironmentCreateAdmissionInputV1Schema : actionId === 'deployments.targets.link'
          ? DeploymentTargetLinkStorageInputV1Schema : isDeploymentPromoteActionIdV1(actionId)
          ? DeploymentPromoteInputV1Schema : preparedHostedTelemetry ? DeploymentHostedTelemetrySetStorageInputV1Schema
          : DeploymentActionInputSchemasV1[actionId], input: preparedHostedTelemetry?.sealedContent
            ? { ...transportInput, sealedContent: preparedHostedTelemetry.sealedContent } : transportInput });
      method = bound.method;
      const path = approvalMetadata ? `${bound.path}&projection=approvalScope` : bound.path;
      let body = bound.body;
      if (actionId === 'deployments.environments.update' && preparedUpdateBindings) {
        body = { ...transportInput, preparedBindings: preparedUpdateBindings };
      }
      if (actionId === 'deployments.environments.update' && authoredEnvironmentInputDigest) {
        body = { ...transportInput, ...(preparedUpdateBindings ? { preparedBindings: preparedUpdateBindings } : {}),
          authoredInputDigest: authoredEnvironmentInputDigest };
      }
      if (actionId === 'deployments.cancel') body = { ...transportInput, kind: 'cancel' };
      if ((actionId === 'deployments.environments.create' || actionId === 'deployments.environments.update')
        && creationReview?.templateBindingCaptures?.length) {
        if (!isRecord(body)) throw new TypeError('Home Environment mutation body must be an object');
        body = { ...body, referencedSavedSecretRevisions: creationReview.templateBindingCaptures };
      }
      if (actionId === 'deployments.deploy' || actionId === 'deployments.rollback' || actionId === 'deployments.promote'
        || actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && !('detachKeepRunning' in transportInput) && !('nothingDeployed' in transportInput)) {
        const hosted = isPreparedHostedDeploymentActionV1(actionId, transportInput);
        const actionOperationId = context.operationAcceptance?.operationId;
        if (!hosted && !actionOperationId) return failure('operation_unavailable');
        const approvalProfileId = !hosted && actionId === 'deployments.deploy' && context.approvalProfile?.resolution.status === 'available'
          ? context.approvalProfile.resolution.requestedId : undefined;
        const authored = hosted && !('contentArtifactId' in transportInput)
          ? actionId === 'deployments.deploy' ? DeploymentHostedDeployAdmissionInputV1Schema.parse(transportInput)
            : DeploymentHostedRollbackAdmissionInputV1Schema.parse(transportInput)
          : null;
        body = { ...transportInput, ...(actionOperationId ? { actionOperationId } : {}), ...(approvalProfileId ? { approvalProfileId } : {}),
          ...(authored ? { requestKey: authored.requestKey ?? context.actionRequestId } : {}) };
      }
      if (actionId === 'deployments.domains.add' || actionId === 'deployments.domains.remove') {
        const actionOperationId = context.operationAcceptance?.operationId;
        const requestId = context.externalActionExecutionAuthorization?.binding.requestId ?? context.actionRequestId;
        if (!actionOperationId) return domainOperationUnavailable('operationAcceptance');
        if (!requestId) return domainOperationUnavailable('requestId');
        const native = readHostAdmittedReviewedChildV1(context)?.deploymentNativeAdmission
          ?? context.externalActionExecutionAuthorization?.binding.deploymentNativeAdmission;
        body = { ...transportInput, actionOperationId, requestId,
          ...(actionId === 'deployments.domains.add' && isDeploymentDomainNativeAdmissionV1(native)
            && native.authoredMetadataDigest ? { authoredInputDigest: native.inputDigest } : {}) };
      }
      if (actionId === 'deployments.bindings.set') {
        if (!params.prepareBindings) return failure('client_required');
        const prepared = await params.prepareBindings({ input: DeploymentActionInputSchemasV1[actionId].parse(input), context });
        if ('errorCode' in prepared) return prepared;
        preparedBindingArtifact = { contentArtifactId: prepared.contentArtifactId,
          contentHeaderVersion: prepared.contentHeaderVersion, contentBodyVersion: prepared.contentBodyVersion };
        const { providerVariables: observed, completeProviderVariables: complete, secretRecipients: sealedTo, ...storage } = prepared;
        secretRecipients = sealedTo;
        providerVariables = observed;
        completeProviderVariables = complete;
        bindingsBody = homeId ? { ...storage, serverId: homeId } : storage;
        body = bindingsBody;
        const changed = await params.admitAccount(input.serverId, context);
        if (changed) return withProviderEffect(changed);
      }
      const headers = await params.resolveRequestHeaders(context, authorizationActionId, { method, path,
        ...(body === undefined ? {} : { body }) });
      if (!headers) return withProviderEffect(deploymentAuthorizationFailure('home_request_headers_refused'));
      context.signal?.throwIfAborted();
      issued = true;
      context.onTransportIssued?.();
      const response = await axios.request<unknown>({ url: `${params.serverHttpBaseUrl}${path}`,
        method, headers, ...(body === undefined ? {} : { data: body }),
        ...(context.signal ? { signal: context.signal } : {}), validateStatus: () => true }).catch(homeTransportFailure);
      const rollback = readHomeDomainConfirmedRollbackV1(response.status, response.data);
      if (rollback) return withProviderEffect({ ok: false, errorCode: rollback.code, error: rollback.code, effectAttempted: false,
        details: { ...rollback.details, requiredFact: 'transaction_commit',
          remedy: 'Retry the action; the Home rolled back its database transaction.' },
        failureCause: projectActionFailureCauseV1({ code: rollback.code, status: response.status }, 'home.database.transaction') });
      const storageRefusal = method === 'GET' ? readHomeStorageRefusal(response) : readHomeStorageWriteRefusal(response);
      if (storageRefusal) return withProviderEffect(storageRefusal);
      let responseData = response.data;
      if (observers?.onPreviewArtifactReads && actionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1) {
        const page = DeploymentEnvironmentListHttpResultV1Schema.safeParse(responseData);
        if (page.success && page.data.ok) {
          const { previewArtifactReadAdmissions, ...metadata } = page.data;
          observers.onPreviewArtifactReads(previewArtifactReadAdmissions);
          responseData = metadata;
        }
      }
      const telemetrySave = preparedHostedTelemetry
        ? DeploymentActionOutputSchemasV1[DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1].safeParse(response.data) : undefined;
      const parsed = telemetrySave ?? (approvalMetadata ? DeploymentApprovalEnvironmentResultV1Schema : actionId === 'deployments.environments.create'
        ? DeploymentEnvironmentCreateResultV1Schema : DeploymentActionOutputSchemasV1[actionId]).safeParse(responseData);
      if (!parsed.success && providerVariables) return withProviderEffect(failure('outcome_unknown'));
      if (!parsed.success && (response.status === 401 || response.status === 403)) return projectUnsignedHomeAuthorizationHttpFailure(response.status);
      if (!parsed.success && method === 'GET' && ![404, 405, 501].includes(response.status)) {
        return deploymentOutputValidationFailure(actionId, response.status, parsed.error);
      }
      if (!parsed.success) return failure(response.status === 404 || response.status === 405 || response.status === 501
        ? 'unsupported_action' : method === 'GET' ? 'invalid_action_output' : 'outcome_unknown');
      if (actionId === 'deployments.environments.get' && authorizationActionId === 'deployments.environments.update'
        && response.status !== 200 && 'ok' in parsed.data && parsed.data.ok) return failure('deployment_access_denied');
      if (method === 'GET') {
        context.signal?.throwIfAborted();
        const changed = await params.admitAccount(input.serverId, context);
        if (changed) return changed;
      }
      if (linkDemand) {
        const detail = DeploymentEnvironmentGetResultV1Schema.parse(parsed.data);
        if (!detail.ok) return detail;
        const liveLinks = detail.environment.deletedAtMs === undefined ? detail.targetLinks.filter(link =>
          link.source.kind === 'plugin' && link.source.contribution.pluginId === linkDemand.linkCoordinatesForPlugin
          && link.state !== 'detached' && link.detachedAtMs === undefined && link.deletedAtMs === undefined) : [];
        const open = params.openLinkArtifact;
        if (!open) return failure('client_required');
        const targetLinkCoordinates = await Promise.all(liveLinks.map(async link => {
          const opened = readDeploymentTargetLinkForHost(link, link.contentArtifactId === null ? null : await open(link.contentArtifactId, context), context,
            { id: linkDemand.environmentId, owner: detail.environment.owner });
          if (!opened.ok) return refuseDeploymentArtifactRead(opened);
          const { providerIdentity } = opened.content;
          if (!providerIdentity) return refuseDeploymentArtifactRead({ ok: false, error: 'deployment_content_unavailable',
            failureCause: { phase: 'deployment.target_link.read', errorClass: 'Error', errorCode: 'deployment_content_unavailable', httpStatus: null } });
          return { targetLinkId: link.id, providerIdentity };
        }));
        context.signal?.throwIfAborted();
        const changed = await params.admitAccount(input.serverId, context);
        if (changed) return changed;
        return { ...detail, targetLinkCoordinates };
      }
      if (actionId === 'deployments.cancel' && 'ok' in parsed.data && parsed.data.ok
        && response.headers[DEPLOYMENT_STOP_ACCEPTED_HEADER_V1] === '1') observers?.onStopAccepted?.();
      if (providerVariables && 'ok' in parsed.data && !parsed.data.ok && 'error' in parsed.data)
        return withProviderEffect(failure(parsed.data.error));
      if (actionId === 'deployments.environments.update' && 'ok' in parsed.data && parsed.data.ok && (preparedUpdateArtifact || secretRecipients))
        return { ...parsed.data, ...(preparedUpdateArtifact ? { preparedArtifact: preparedUpdateArtifact } : {}),
          ...(secretRecipients ? { secretRecipients } : {}) };
      if (telemetrySave?.success) {
        const saved = telemetrySave.data;
        if (!saved.ok) return failure(saved.error);
        const eventsPublicKey = preparedHostedTelemetry?.eventsPublicKey;
        if (eventsPublicKey && 'expectedRevision' in input && typeof input.expectedRevision === 'number' && saved.revision > input.expectedRevision) {
          return { ...saved, eventsPublicKey };
        }
        return saved;
      }
      if (actionId !== 'deployments.bindings.set' || !('ok' in parsed.data) || !parsed.data.ok
        || !preparedBindingArtifact) return parsed.data;
      bindingsPersisted = true;
      if (completeProviderVariables) {
        context.signal?.throwIfAborted();
        const completed = await completeProviderVariables().catch(error => ({
          failure: normalizeActionExecutorThrownError(error, 'deployment.provider.variables.sync'),
        }));
        if ('failure' in completed) return withProviderEffect({ ok: false, ...completed.failure });
        providerVariables = completed.providerVariables;
        if (completed.telemetrySyncAcknowledgement) {
          const candidate = bindingsBody?.targetLinkContent;
          if (!bindingsBody || !candidate || !('revision' in parsed.data))
            return withProviderEffect(failure('deployment_content_unavailable'));
          // The activation spends the same admission and exactly the candidates just accepted by Home.
          const activationBody: DeploymentBindingsSetStorageInputV1 = {
            serverId: bindingsBody.serverId, environmentId: bindingsBody.environmentId, expectedRevision: parsed.data.revision,
            ...preparedBindingArtifact, referencedSavedSecretRevisions: bindingsBody.referencedSavedSecretRevisions,
            grants: [], targetLinkContent: { ...candidate, expectedTargetLinkRevision: candidate.expectedTargetLinkRevision + 1 },
            telemetrySyncAcknowledgement: completed.telemetrySyncAcknowledgement,
          };
          const activationHeaders = await params.resolveRequestHeaders(context, authorizationActionId,
            { method, path, body: activationBody });
          if (!activationHeaders) return withProviderEffect(deploymentAuthorizationFailure('home_request_headers_refused'));
          context.signal?.throwIfAborted();
          const acknowledged = await axios.request<unknown>({ url: `${params.serverHttpBaseUrl}${path}`,
            method, headers: activationHeaders, data: activationBody, signal: context.signal,
            validateStatus: () => true }).catch(homeTransportFailure);
          const activationRefusal = readHomeStorageWriteRefusal(acknowledged);
          if (activationRefusal) return withProviderEffect(activationRefusal);
          const settled = DeploymentActionOutputSchemasV1['deployments.bindings.set'].safeParse(acknowledged.data);
          if (!settled.success) return withProviderEffect(acknowledged.status === 401 || acknowledged.status === 403
            ? projectUnsignedHomeAuthorizationHttpFailure(acknowledged.status) : failure('outcome_unknown'));
          if (!settled.data.ok) return withProviderEffect(failure(settled.data.error));
          if (settled.data.environmentId !== bindingsBody.environmentId || settled.data.revision !== parsed.data.revision)
            return withProviderEffect(failure('outcome_unknown'));
        }
      }
      return { ...parsed.data, preparedArtifact: preparedBindingArtifact, ...(secretRecipients ? { secretRecipients } : {}),
        ...(providerVariables ? { providerVariables: normalizeProviderVariables(providerVariables, true) } : {}) };
    } catch (caught) {
      const error = caught instanceof HomeTransportFailure ? caught.transport : caught;
      if (error instanceof SignedHomeAuthorizationHttpError) return withProviderEffect(error.failure);
      if (providerVariables) return withProviderEffect({ ...failure(context.signal?.aborted ? 'cancelled' : 'outcome_unknown'),
        failureCause: normalizeActionExecutorThrownError(error, 'deployment.home.request').failureCause });
      // HTTP rejected these headers before routing, including for mutations.
      if (!context.signal?.aborted) {
        const refused = transportRefusal(error);
        if (refused) return refused;
      }
      // A local admission refusal is not a Home outage. Issued mutations
      // retain their existing cancellation/outcome-unknown classification.
      if (!context.signal?.aborted && (!issued || method === 'GET')) {
        const denied = localAdmissionFailure(error);
        if (denied) return denied;
      }
      const outcome = classifyHomeDomainHttpMutationFailureV1({ error, issued, aborted: context.signal?.aborted === true });
      if (outcome === 'cancelled' || context.signal?.aborted || method !== 'GET' && outcome === 'outcome_unknown') {
        return { ...failure(outcome === 'cancelled' || context.signal?.aborted ? 'cancelled' : 'outcome_unknown'),
          failureCause: normalizeActionExecutorThrownError(error, 'deployment.home.request').failureCause };
      }
      return homeRequestFailure(caught, context);
    }
  }
  return { readEnvironmentAccess, readReceiptHeadersBatch, observeEnvironmentAccessChanges,
    async readSignedPreviewPage(input, context) {
      let admissions: PreviewReadAdmissions | undefined;
      const result = await request(DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1, input, context, undefined, undefined, false,
        { onPreviewArtifactReads: value => { admissions = value; } });
      return { result, admissions };
    },
    async requestStop(input: DeploymentCancelInputV1, context: ActionExecutorContext) {
      let accepted = false;
      const result = await request('deployments.cancel', input, context, undefined, undefined, false,
        { onStopAccepted: () => { accepted = true; } });
      if ('errorCode' in result && 'ok' in result && !result.ok) return { result, accepted: false };
      return { result: DeploymentActionOutputSchemasV1['deployments.cancel'].parse(result), accepted };
    },
    resolveEnvironmentApprovalScope: args => {
    const metadataRoot = isDeploymentApprovalMetadataPreparationActionIdV1(args.actionId) ? args.actionId : undefined;
    const admittedRoot = args.context.externalActionExecutionAuthorization?.binding.actionId;
    // A root writer admits its own scope read. A composed child keeps the
    // read's purpose under its parent rather than claiming a child mutation.
    const writerIsRoot = admittedRoot === undefined || admittedRoot === args.actionId;
    const reuseImmediateRead = args.context.surface === 'cli' && isPresentUserHostInvocation(args.context)
      && !args.context.onTransportIssued;
    return createDeploymentApprovalScopeResolverV1((actionId, input, context) =>
      request(actionId, input, { ...context, onTransportIssued: undefined },
        writerIsRoot && (args.actionId === 'deployments.environments.update' || args.actionId === 'deployments.bindings.set')
          ? args.actionId : actionId), metadataRoot
        ? ({ serverId, environmentId, context }) => request('deployments.environments.get', { serverId, environmentId },
          { ...context, onTransportIssued: undefined }, metadataRoot, undefined, true) : undefined,
      reuseImmediateRead ? async (context, serverId) => {
        context.signal?.throwIfAborted();
        const denied = await params.admitAccount(serverId, context);
        context.signal?.throwIfAborted();
        return denied ?? undefined;
      } : undefined)(args);
  },
    deploymentAction: async (actionId, input, context, creationReview) => {
    const operation = context.operationOwnerUpdate;
    let subjectLabel: string | undefined;
    const observers = actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && operation ? {
      onTeardownSubject(label: string, domainRef: DeploymentEnvironmentRef) {
        subjectLabel = label;
        operation.update({ subjectLabel: label, domainRef });
      },
    } : undefined;
    const result = await request(actionId, input, context, actionId, creationReview, false, observers);
    if ('errorCode' in result || !('ok' in result) || !result.ok
      || (actionId !== 'deployments.deploy' && actionId !== 'deployments.rollback' && actionId !== 'deployments.promote' && actionId !== 'deployments.teardown')) return result;
    if (!('deploymentRevision' in result)) return result;
    const receipt = result;
    operation?.update({
      ...(subjectLabel === undefined ? {} : { subjectLabel }),
      domainRef: { kind: 'deployment', serverId: input.serverId,
        environmentId: receipt.environmentId, deploymentId: receipt.deploymentId },
    });
    if (receipt.state === 'succeeded' || receipt.state === 'running_unverified' || receipt.state === DEPLOYMENT_SKIPPED_STATE_V1) return receipt;
    const receiptFailureCode = readDeploymentReceiptFailureCodeV1(receipt.state);
    if (receiptFailureCode && (actionId !== 'deployments.teardown' || receipt.state === 'cancelled')) {
      return { ok: false, errorCode: receiptFailureCode,
        error: receipt.state, details: projectDeploymentFailureRecoveryV1(receipt) };
    }
    if (isPreparedHostedDeploymentActionV1(actionId, input)) return receipt;
    const settled = await (actionId === 'deployments.teardown'
      ? params.dispatchReceipt({ actionId, input: DeploymentTeardownInputV1Schema.parse(input), receipt, context })
      : actionId === 'deployments.promote'
        ? params.dispatchReceipt({ actionId, input: DeploymentPromoteInputV1Schema.parse(input), receipt, context })
        : actionId === 'deployments.rollback'
          ? params.dispatchReceipt({ actionId, input: DeploymentRollbackInputV1Schema.parse(input), receipt, context })
          : params.dispatchReceipt({ actionId, input: DeploymentDeployInputV1Schema.parse(input), receipt, context }));
    // Preserve the dispatch owner's typed details, including nested receipt recovery.
    if ('errorCode' in settled) return settled.details === undefined
      ? { ...settled, details: projectDeploymentFailureRecoveryV1({}, settled.errorCode) } : settled;
    if (!('ok' in settled) || !settled.ok) return settled;
    if (!('deploymentId' in settled)) return settled;
    const settledFailureCode = readDeploymentReceiptFailureCodeV1(settled.state);
    if (settledFailureCode) {
      return { ok: false, errorCode: settledFailureCode,
        error: settled.state, details: projectDeploymentFailureRecoveryV1(settled) };
    }
    // Provider builds can be accepted while queued/running. Their known receipt
    // remains observable; acceptance does not claim the build has completed.
    return settled;
  } };
}
