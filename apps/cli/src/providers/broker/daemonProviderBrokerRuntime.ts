import type { TeamCredentialRequestModelCatalog } from './teamCredentialModelCatalog';
import type { ProviderBrokerQuotaProjectionV4, SignedProviderBrokerQuotaRouteGrantV4, WithBrokerQuotaFreshness } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { ProviderBrokerApplicationFailureError } from './providerBrokerApplicationFailure';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { SignedProviderBrokerActionRouteGrantV3, ProviderBrokerActionAdmissionResponseV3 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import type { PeerMediationLoopbackIrohMachineAdmissionOptions } from '@/daemon/peer/mediation/loopback/irohMachineAdmission';
import type {
  ProviderBrokerAdmissionFailureCodeV1,
  ProviderBrokerApplicationBindingV1,
  ProviderBrokerRelayApplicationBindingV1,
  ProviderBrokerRequestAdmissionResponseV1,
  PeerTcpTunnelRelayAuthorizationV2,
  SignedProviderBrokerRouteGrantV1,
  UsageObservationTokens,
} from '@happier-dev/protocol';
import { decodeProviderBrokerAuthorityV1, type SignedProviderBrokerModelRouteGrantV1,
  type SignedProviderBrokerWatcherRouteGrantV1, type SignedProviderBrokerRouteGrantV2,
  type ProviderBrokerSourceApplicationBindingV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import { computeTeamCredentialSourceMemberKeyV1 } from '@happier-dev/protocol/teams/credentials/directMaterialV1';
import { preserveBrokerSourceHealthFailure } from './sourceFailure';
import { pickSharedPoolAccount, type AdmittedTeamCredentialSource, type TeamCredentialShareAdmission } from './teamCredentialShareAdmission';

import {
  providerBrokerRouteGrantExpectedBindingV1 as expectedBinding,
  verifyProviderBrokerRouteGrantV1,
} from '@/daemon/peer/mediation/verifyProviderBrokerRouteGrantV1';
import type { DirectRouteGrantTrustRoot } from '@/daemon/peer/mediation/verifyRouteGrantSignature';
import { startProviderBrokerApplicationServer, type ProviderBrokerActionStreamContext } from './providerBrokerApplicationServer';
import { runProviderBrokerApplicationPhase } from './providerBrokerApplicationFailureContext';
import {
  createProviderBrokerRequestHandler,
  type ProviderBrokerApplicationStreamLifetime,
  type ProviderBrokerExternalRequestPolicySnapshot,
  type ProviderBrokerRequestAdmission,
  type ProviderBrokerRequestHandlerResult,
} from './providerBrokerRequestHandler';
import type {
  TeamCredentialExternalProviderAdmissionResponseV1,
  TeamCredentialExternalProviderTerminalUsageResponseV1,
  TeamCredentialExternalProviderTerminalUsageV1,
  TeamCredentialRequestPolicyV1,
  TeamCredentialResourceSummaryV1,
  TeamCredentialResourceReadinessV1,
  TeamCredentialResourceTestAdmissionResponseV1,
} from '@happier-dev/protocol/teams';
import type { RunnerCredentialSelectionBindingV1 } from '@happier-dev/protocol/ephemeralRunner/review';
import type { ManagedServiceRequest, ManagedServiceResponse } from '@happier-dev/plugin-sdk/managed-services';
import type { ManagedProviderEndpointHttpAccess } from '@/plugins/runtime/invocation/services/managedServicesAdapter';
import {
  teamCredentialBrokerResourceAcceptsMachine,
  type TeamCredentialBrokerOperation,
  type TeamCredentialBrokerSourceOwner,
  type TeamCredentialBrokerSourceAcquireResult,
} from './teamCredentialBrokerSourceOwner';

function brokerSourceAcquisitionFailure(failure: Extract<TeamCredentialBrokerSourceAcquireResult, { ok: false }>) {
  return { ok: false as const,
    reasonCode: failure.reasonCode === 'broker_machine_mismatch' ? 'broker_unavailable' as const : failure.reasonCode,
    ...(failure.failureCause ? { failureCause: failure.failureCause } : {}),
    ...(failure.sourceOpenFailureReason ? { sourceOpenFailureReason: failure.sourceOpenFailureReason } : {}) };
}

type SelectedProviderBrokerRequestAdmission = ProviderBrokerRequestAdmission & Readonly<{
  sourceMemberKey: string;
}>;

/** Home refusals that mean the Session/Run operation itself has lost its
 * authority, as opposed to one request being refused (limits, turn state,
 * source rotation, an unreachable Home). */
const PROVIDER_BROKER_OPERATION_AUTHORITY_LOST: ReadonlySet<ProviderBrokerAdmissionFailureCodeV1> = new Set([
  'resource_forbidden',
  'session_not_active',
  'operation_not_current',
  'execution_run_not_found',
  'execution_run_terminal',
]);

/**
 * Map Home's retained-operation authorization result without confusing a
 * temporary inability to observe authority with authority loss. Forward an
 * exact access refusal to the current request while the carrier drains.
 */
export function revalidateExternalProviderBrokerAuthorization(
  result: Readonly<{
    ok: true;
  } | {
    ok: false;
    reasonCode: ProviderBrokerAdmissionFailureCodeV1;
  }>,
): boolean {
  if (result.ok) return true;
  if (result.reasonCode === 'resource_forbidden') throw new ProviderBrokerApplicationFailureError(result);
  if (PROVIDER_BROKER_OPERATION_AUTHORITY_LOST.has(result.reasonCode)) return false;
  throw new Error('external broker authority unavailable');
}

type ProviderBrokerApplicationTargetInput = Parameters<NonNullable<
  PeerMediationLoopbackIrohMachineAdmissionOptions['resolveProviderBrokerApplicationTarget']
>>[0];

export type ProviderBrokerAccountConnectionAccess = Readonly<{
  access: ManagedProviderEndpointHttpAccess;
  revalidate(signal?: AbortSignal): Promise<boolean>;
  cleanup(): Promise<void>;
  retire(): Promise<void>;
}>;

export { resolveRunnerCredentialSelectionCurrentness } from './runnerCredentialSelectionCurrentness';

export type DaemonProviderBrokerRuntime = Readonly<{
  accountConnectionIngress: boolean;
  actionOperationIngress?: boolean;
  quotaReadIngress?: boolean;
  checkRunnerCredentialSelectionCurrentness(
    input: Readonly<{
      selection: RunnerCredentialSelectionBindingV1;
      modelId: string;
    }>,
    signal: AbortSignal,
  ): Promise<TeamCredentialResourceReadinessV1>;
  resolveProviderBrokerApplicationTarget(
    input: ProviderBrokerApplicationTargetInput,
  ): Promise<Readonly<{ port: number; localCapability: string }> | null>;
  resolveExternalProviderBrokerApplicationTarget(input: Readonly<{
    binding: ProviderBrokerRelayApplicationBindingV1;
    relayAuthorization?: PeerTcpTunnelRelayAuthorizationV2;
    signal?: AbortSignal;
  }>): Promise<Readonly<{ port: number; localCapability: string }> | null>;
  close(): Promise<void>;
}>;

async function responseWithCleanup(
  response: ManagedServiceResponse,
  cleanup: () => Promise<void>,
): Promise<ManagedServiceResponse> {
  if (!response.body) {
    await cleanup().catch(() => undefined);
    return response;
  }
  const source = response.body;
  const reader = source.getReader();
  let finalized = false;
  const finalize = async (): Promise<void> => {
    if (finalized) return;
    finalized = true;
    reader.releaseLock();
    await cleanup().catch(() => undefined);
  };
  return {
    ...response,
    body: new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = await reader.read();
          if (next.done) {
            controller.close();
            await finalize();
            return;
          }
          controller.enqueue(next.value);
        } catch (error) {
          controller.error(error);
          await finalize();
        }
      },
      async cancel(reason) {
        await reader.cancel(reason).catch(() => undefined);
        await finalize();
      },
    }),
  };
}

/** One private application stream owns one *joined view* of the operation's
 * managed Provider projection. The operation itself — the signed Session or
 * Execution Run — outlives every one of its request streams: an Agent keeps
 * several connections alive and opens more between turns. Closing a stream
 * therefore releases only that join; retiring the operation's semantic custody
 * is the separate explicit act below. Home still admits every request, and
 * Connected Pools re-enter their canonical selector before each admission so
 * normal source-owner switching does not strand the stream on a stale member. */
export function createPrivateProviderBrokerStreamLifetime(input: Readonly<{
  sourceOwner: Pick<TeamCredentialBrokerSourceOwner, 'acquire' | 'retireOperation'>;
  application: ProviderBrokerApplicationBindingV1;
  /** The Session or Execution Run the verified authority names. */
  operation: TeamCredentialBrokerOperation;
  brokerAdmissionFingerprint?: string;
  borrowedPoolRequest?: true;
}>): ProviderBrokerApplicationStreamLifetime {
  const lifetimeController = new AbortController();
  let bindingKey: string | null = null;
  let projectionPromise: Promise<Awaited<ReturnType<TeamCredentialBrokerSourceOwner['acquire']>> | null> | null = null;
  let currentPoolSource: Readonly<{
    acquired: Extract<TeamCredentialBrokerSourceAcquireResult, { ok: true }>;
    resourceRevision: number;
    sourceRevision: string | undefined;
  }> | null = null;
  let poolRefreshChain: Promise<void> = Promise.resolve();
  let selectedResult: Readonly<{ access: ManagedProviderEndpointHttpAccess; sourceMemberKey: string }> | null = null;
  let retired = false;
  let released = false;
  let closeInFlight: Promise<void> | null = null;

  const releaseProjection = async (
    acquired: Extract<Awaited<ReturnType<TeamCredentialBrokerSourceOwner['acquire']>>, { ok: true }> | null,
  ): Promise<void> => {
    if (acquired) await acquired.projection.cleanup();
  };

  const close = (): Promise<void> => {
    if (released) return Promise.resolve();
    retired = true;
    lifetimeController.abort();
    closeInFlight ??= (async () => {
      await poolRefreshChain.catch(() => undefined);
      if (currentPoolSource) {
        const { acquired } = currentPoolSource;
        currentPoolSource = null;
        await releaseProjection(acquired);
        return;
      }
      const acquired = await projectionPromise?.catch(() => null);
      if (acquired?.ok) await releaseProjection(acquired);
    })().then(
      () => {
        released = true;
        closeInFlight = null;
      },
      (error: unknown) => {
        closeInFlight = null;
        throw error;
      },
    );
    return closeInFlight;
  };

  return Object.freeze({
    async acquireSource({ share, resourceId, brokerMachineId, operation, expectedResourceRevision, application, modelId, sourceRevision, sourceCatalog, admittedSource }) {
      if (retired) return null;
      const source = share.binding;
      const admittedSourceMember = admittedSource?.sourceMember;
      // Home checks this admitted job's activity at each request. The model
      // remains a request fact evaluated against its admitted policy; the
      // source projection belongs to this exact operation and application.
      const nextBindingKey = JSON.stringify([
        resourceId,
        brokerMachineId,
        operation,
        source,
        application,
        // A Pool retry can admit another member's catalog on this same stream.
        source.kind === 'connected_pool' ? null : sourceRevision,
      ]);
      if (bindingKey !== null && bindingKey !== nextBindingKey) {
        await close();
        return null;
      }
      if (source.kind === 'connected_pool') {
        bindingKey ??= nextBindingKey;
        let result: Awaited<ReturnType<ProviderBrokerApplicationStreamLifetime['acquireSource']>> = null;
        const refresh = async (): Promise<void> => {
          if (retired) return;
          const current = currentPoolSource;
          // Home admitted this request. A live join to that exact member and
          // resource revision can serve it without reopening custody.
          if (admittedSource && current?.resourceRevision === expectedResourceRevision
            && current.sourceRevision === sourceRevision
            && current.acquired.sourceMemberKey === admittedSource.sourceMemberKey
            && current.acquired.projection.isCurrent()) {
            result = Object.freeze({
              access: current.acquired.projection.access,
              sourceMemberKey: current.acquired.sourceMemberKey,
            });
            return;
          }
          const acquired = await input.sourceOwner.acquire({
            share,
            resourceId,
            resourceRevision: expectedResourceRevision,
            brokerMachineId,
            operation,
            application: input.application,
            modelId,
            sourceRevision,
            ...(sourceCatalog ? { sourceCatalog } : {}),
            ...(input.brokerAdmissionFingerprint ? { brokerAdmissionFingerprint: input.brokerAdmissionFingerprint } : {}),
            ...(admittedSourceMember ? { admittedSourceMember } : {}),
            signal: lifetimeController.signal,
          }).catch(preserveBrokerSourceHealthFailure);
          if (retired || !acquired?.ok || !acquired.projection.isCurrent()) {
            // The source owner decides semantic retirement. A stale or closed
            // joined view releases only this stream's projection.
            if (acquired?.ok) {
              await releaseProjection(acquired).catch(() => undefined);
            }
            if (!retired && acquired && !acquired.ok) {
              result = brokerSourceAcquisitionFailure(acquired);
            }
            return;
          }
          const previous = currentPoolSource;
          currentPoolSource = { acquired, resourceRevision: expectedResourceRevision, sourceRevision };
          if (previous) await releaseProjection(previous.acquired);
          result = Object.freeze({
            access: acquired.projection.access,
            sourceMemberKey: acquired.sourceMemberKey,
          });
        };
        const queued = poolRefreshChain.then(refresh, refresh);
        poolRefreshChain = queued.then(() => undefined, () => undefined);
        await queued;
        return result;
      }
      if (!projectionPromise) {
        bindingKey = nextBindingKey;
        projectionPromise = input.sourceOwner.acquire({
          share,
          resourceId,
          resourceRevision: expectedResourceRevision,
          brokerMachineId,
          operation,
          application: input.application,
          modelId,
          sourceRevision,
          ...(sourceCatalog ? { sourceCatalog } : {}),
          ...(input.brokerAdmissionFingerprint ? { brokerAdmissionFingerprint: input.brokerAdmissionFingerprint } : {}),
          ...(admittedSourceMember ? { admittedSourceMember } : {}),
          signal: lifetimeController.signal,
        }).catch(preserveBrokerSourceHealthFailure);
      }
      const acquired = await projectionPromise;
      if (retired || !acquired?.ok || !acquired.projection.isCurrent()) {
        const failure = !retired && acquired && !acquired.ok ? brokerSourceAcquisitionFailure(acquired) : null;
        await close();
        if (failure && !input.borrowedPoolRequest
          && failure.reasonCode !== CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired) {
          return { ...failure, reasonCode: 'resource_unavailable' };
        }
        return failure;
      }
      selectedResult ??= Object.freeze({
        access: acquired.projection.access,
        sourceMemberKey: acquired.sourceMemberKey,
      });
      return selectedResult;
    },
    close,
    async retire() {
      // The authorized explicit close. It arrives on its own carrier stream,
      // which has acquired nothing, so the operation named by the verified
      // authority — not a projection this stream happens to hold — is what is
      // retired. Releasing this stream's own join stays part of closing it.
      await close();
      await input.sourceOwner.retireOperation({
        operation: input.operation,
        application: input.application,
      });
    },
  });
}

/**
 * Installs the target daemon's one Provider-broker application handler.
 * The carrier authenticates each stream. The source owner retains the signed
 * job's admitted source and policy; Home checks only job activity per request.
 */
export async function startDaemonProviderBrokerRuntime(input: Readonly<{
  machineId: string;
  /** Asked once per request, on open streams too. */
  shareAdmission: TeamCredentialShareAdmission;
  /** Captured canonical Home/Account identity; personal ingress stays absent
   * until the private catalog and shared-custody producer are installed. */
  quotaRead?(input: Readonly<{
    authority: SignedProviderBrokerQuotaRouteGrantV4;
    signal: AbortSignal;
  }>): Promise<WithBrokerQuotaFreshness<ProviderBrokerQuotaProjectionV4>>;
  actionOperations?: Readonly<{
    admit(request: Readonly<{ v: 3; authority: SignedProviderBrokerActionRouteGrantV3 }>, signal: AbortSignal): Promise<ProviderBrokerActionAdmissionResponseV3>;
    execute(request: Parameters<ProviderBrokerActionStreamContext['execute']>[0]
      & Readonly<{ authority: SignedProviderBrokerActionRouteGrantV3;
        source: AdmittedTeamCredentialSource<SignedProviderBrokerActionRouteGrantV3['payload']['source']> }>): Promise<ActionExecuteResult>;
  }>;
  accountConnection?: Readonly<{
    homeId: string;
    accountId: string;
    open(request: Readonly<{ authority: SignedProviderBrokerRouteGrantV2; signal: AbortSignal }>): Promise<ProviderBrokerAccountConnectionAccess | null>;
    retire(request: Readonly<{ authority: SignedProviderBrokerRouteGrantV2 }>): Promise<void>;
  }>;
  watcherReads?(request: Readonly<{
    authority: SignedProviderBrokerWatcherRouteGrantV1;
    source: AdmittedTeamCredentialSource;
    requestId: string;
    request: ManagedServiceRequest;
  }>): Promise<ProviderBrokerRequestHandlerResult>;
  resolveTrustRoots: () => readonly DirectRouteGrantTrustRoot[];
  nowMs: () => number;
  resolveRequestPolicy: Parameters<typeof createProviderBrokerRequestHandler>[0]['resolveRequestPolicy'];
  admitRequest(input: SelectedProviderBrokerRequestAdmission): Promise<ProviderBrokerRequestAdmissionResponseV1>;
  authorizeModelCatalog: NonNullable<Parameters<typeof createProviderBrokerRequestHandler>[0]['authorizeModelCatalog']>;
  resolveExternalRequestPolicy?(input: Readonly<{
    binding: Extract<ProviderBrokerRelayApplicationBindingV1, { kind: 'external_api_key' }>;
    request: ManagedServiceRequest;
  }>): Promise<ProviderBrokerExternalRequestPolicySnapshot | null>;
  admitExternalRequest?(input: Readonly<{
    binding: Extract<ProviderBrokerRelayApplicationBindingV1, { kind: 'external_api_key' }>;
    expectedResourceRevision: number;
    application: ProviderBrokerSourceApplicationBindingV1;
    requestFacts: ProviderBrokerRequestAdmission['requestFacts'];
    request: ManagedServiceRequest;
  }>): Promise<TeamCredentialExternalProviderAdmissionResponseV1>;
  retireExternalApiKey?(input: Readonly<{
    externalApiKeyId: string;
    operationId: string;
    application: ProviderBrokerSourceApplicationBindingV1;
  }>): Promise<boolean>;
  retireExternalOperation?(input: Readonly<{
    externalApiKeyId: string;
    operationId: string;
    brokerMachineId: string;
  }>): Promise<void>;
  recordExternalTerminalUsage?(
    request: TeamCredentialExternalProviderTerminalUsageV1,
  ): Promise<TeamCredentialExternalProviderTerminalUsageResponseV1>;
  resolveResourceTestRequestPolicy?(input: Readonly<{
    binding: Extract<ProviderBrokerRelayApplicationBindingV1, { kind: 'resource_test' }>;
    request: ManagedServiceRequest;
  }>): Promise<Readonly<{
    resourceRevision: number;
    policy: TeamCredentialRequestPolicyV1 | null;
    application: ProviderBrokerSourceApplicationBindingV1;
    modelCatalog: TeamCredentialRequestModelCatalog;
  }> | null>;
  admitResourceTestRequest?(input: Readonly<{
    binding: Extract<ProviderBrokerRelayApplicationBindingV1, { kind: 'resource_test' }>;
    relayAuthorization: PeerTcpTunnelRelayAuthorizationV2;
    expectedResourceRevision: number;
    application: ProviderBrokerSourceApplicationBindingV1;
    requestFacts: ProviderBrokerRequestAdmission['requestFacts'];
    request: ManagedServiceRequest;
  }>): Promise<TeamCredentialResourceTestAdmissionResponseV1>;
  sourceOwner: TeamCredentialBrokerSourceOwner;
  checkRunnerCredentialSelectionCurrentness?(input: Readonly<{
    selection: RunnerCredentialSelectionBindingV1;
    modelId: string;
    signal: AbortSignal;
  }>): Promise<TeamCredentialResourceReadinessV1>;
  createRequestId: () => string;
}>): Promise<DaemonProviderBrokerRuntime> {
  const admitShare = <T extends Parameters<TeamCredentialShareAdmission['admit']>[0]['source']>(
    share: Readonly<{ teamId: string; resourceId: string }>, source: T,
  ) => input.shareAdmission.admit({ teamId: share.teamId, resourceId: share.resourceId, source, route: 'brokered' });
  const retireExternalApiKey = async (request: Readonly<{
    binding: Extract<ProviderBrokerRelayApplicationBindingV1, { kind: 'external_api_key' }>;
    application: ProviderBrokerSourceApplicationBindingV1;
  }>): Promise<void> => {
    const retire = input.retireExternalApiKey;
    if (!retire || !request.binding.operationId) return;
    await retire({
      externalApiKeyId: request.binding.externalApiKeyId,
      operationId: request.binding.operationId,
      application: request.application,
    }).catch(() => false);
  };

  const handler = createProviderBrokerRequestHandler({
    shareAdmission: input.shareAdmission,
    readAdmittedRequestPolicy: input.sourceOwner.readAdmittedRequestPolicy,
    retainAdmittedRequestPolicy: input.sourceOwner.retainAdmittedRequestPolicy,
    resolveRequestPolicy: input.resolveRequestPolicy,
    authorizeModelCatalog: async (request) => {
      const authorization = await input.authorizeModelCatalog(request);
      if (
        !authorization.ok
        && request.authorization.kind === 'external_api_key'
        && PROVIDER_BROKER_OPERATION_AUTHORITY_LOST.has(authorization.reasonCode)
      ) {
        await retireExternalApiKey({
          binding: request.authorization.binding,
          application: request.authorization.application,
        });
      }
      return authorization;
    },
    ...(input.resolveExternalRequestPolicy ? {
      resolveExternalRequestPolicy: input.resolveExternalRequestPolicy,
    } : {}),
    ...(input.resolveResourceTestRequestPolicy ? {
      resolveResourceTestRequestPolicy: input.resolveResourceTestRequestPolicy,
    } : {}),
    createRequestId: input.createRequestId,
    admit: async (request) => {
      const unavailable = { ok: false as const, reasonCode: 'resource_unavailable' as const };
      const streamLifetime = request.streamLifetime;
      if (!streamLifetime) return unavailable;
      const { share } = request;
      // Home admission precedes every source effect (L10/03 request path,
      // L10/11 BROKER-05): the member it attributes the request to is read
      // without starting or joining managed custody, so a refused request
      // materializes nothing.
      const retainedPoolMember = request.selectedSource.kind === 'connected_pool' ? request.admittedSource : undefined;
      let selectedMember = (retainedPoolMember ? undefined : request.admittedSource) ?? (retainedPoolMember && request.refusedSourceMemberKeys
        ? null : await runProviderBrokerApplicationPhase('source_select', request.requestId, () =>
        input.sourceOwner.selectSourceMember({
          source: request.selectedSource,
          application: request.authority.payload.application,
          pickPoolAccount: pickSharedPoolAccount(share, { modelId: request.refusedSourceMemberKeys ? request.requestFacts.modelId : undefined,
            retainedMemberKey: retainedPoolMember?.sourceMemberKey,
            refusedMemberKeys: request.refusedSourceMemberKeys, reportQuotaExhaustion: retainedPoolMember ? undefined : true }),
          signal: request.request.signal ?? new AbortController().signal,
        })).catch(preserveBrokerSourceHealthFailure));
      let { sourceCatalog, expectedSourceRevision } = request;
      if (retainedPoolMember && !selectedMember) {
        // The signed operation keeps its policy, while the pool can choose a different
        // shared account for this model at the next request boundary.
        const replacement = await runProviderBrokerApplicationPhase('source_select', request.requestId, () => input.resolveRequestPolicy({
          authority: request.authority.payload,
          request: request.request,
          authorizedResource: { resourceRevision: request.expectedResourceRevision, source: request.selectedSource,
            policy: request.policy },
          poolRetry: { modelId: request.requestFacts.modelId, refusedMemberKeys: request.refusedSourceMemberKeys },
        }));
        const catalog = replacement?.sourceCatalog;
        const member = catalog?.sourceMember;
        if (!catalog || !member) return unavailable;
        sourceCatalog = catalog;
        expectedSourceRevision = catalog.sourceRevision;
        selectedMember = { sourceMember: member, sourceMemberKey: computeTeamCredentialSourceMemberKeyV1(member) };
      }
      if (!selectedMember) return unavailable;
      const { sourceMemberKey } = selectedMember;
      if (request.refusedSourceMemberKeys?.has(sourceMemberKey)) return unavailable;
      // A borrowed account answers through its own owner's computer, so a refused request can't be repeated there.
      if (request.refusedSourceMemberKeys && 'borrowedMemberKey' in selectedMember) return unavailable;
      // A borrowed member opens nothing here; its own owner's record decides.
      if (!('borrowedMemberKey' in selectedMember)) share.requireMember(selectedMember.sourceMember);
      const admitted = await runProviderBrokerApplicationPhase('home_admission', request.requestId, () =>
        input.admitRequest({ ...request, expectedSourceRevision, sourceCatalog, sourceMemberKey }));
      // Home liveness refuses this request at its natural boundary. Physical
      // custody belongs to the operation and may still serve an in-flight body.
      if (!admitted.ok) return admitted;
      if (
        admitted.resourceId !== request.authority.payload.resourceId
        || admitted.brokerMachineId !== input.machineId
        || JSON.stringify(admitted.source) !== JSON.stringify(request.selectedSource)
        || JSON.stringify(admitted.operation) !== JSON.stringify(request.authority.payload.consumer)
      ) return unavailable;
      if ('borrowedMemberKey' in selectedMember) {
        return request.authority.payload.connectedPool === true && admitted.usageEventId
          ? { ok: true as const, poolUsageEventId: admitted.usageEventId }
          : unavailable;
      }
      const selected = await runProviderBrokerApplicationPhase('source_open', request.requestId, () =>
        streamLifetime.acquireSource({
          share,
          resourceId: request.authority.payload.resourceId,
          brokerMachineId: request.authority.payload.target.machineId,
          operation: request.authority.payload.consumer,
          expectedResourceRevision: request.expectedResourceRevision,
          application: request.authority.payload.application,
          modelId: request.requestFacts.modelId,
          sourceRevision: expectedSourceRevision,
          ...(sourceCatalog ? { sourceCatalog } : {}),
          admittedSource: selectedMember,
        }));
      if (!selected) return unavailable;
      if ('reasonCode' in selected) return selected;
      // Acquisition materializes the admitted member; never forward under a
      // member the Home did not admit.
      if (selected.sourceMemberKey !== sourceMemberKey) {
        return { ok: false as const, reasonCode: 'resource_changed' as const };
      }
      return {
        ok: true as const,
        access: selected.access,
        quotaVisible: admitted.quotaVisible,
        sourceMemberKey,
      };
    },
    ...(input.admitExternalRequest ? {
      admitExternal: async (request) => {
        const admitted = await input.admitExternalRequest!(request);
        if (!admitted.ok) {
          if (PROVIDER_BROKER_OPERATION_AUTHORITY_LOST.has(admitted.reasonCode)) {
            await retireExternalApiKey({
              binding: request.binding,
              application: request.application,
            });
          }
          // Every refusal is terminal for this request. Only the authority-loss
          // subset retires retained custody; transient/currentness refusals keep
          // the operation for a later, explicitly revalidated attempt.
          return admitted;
        }
        const admissionUsageEventId = admitted.usageEventId;
        const terminalRequestId = admitted.terminalRequestId;
        const terminalUsage = admissionUsageEventId && terminalRequestId
          && input.recordExternalTerminalUsage
          ? {
              record: async ({ outcome, actualModelId, tokens, reportedCostUsd }: Readonly<{
                outcome: 'succeeded' | 'failed' | 'cancelled';
                actualModelId: string | null;
                tokens: UsageObservationTokens | null;
                reportedCostUsd?: number;
              }>) => {
                const result = await input.recordExternalTerminalUsage!({
                  v: 1,
                  admissionUsageEventId,
                  requestId: terminalRequestId,
                  brokerMachineId: admitted.brokerMachineId,
                  completedAtMs: input.nowMs(),
                  outcome,
                  // The observed token fact is the measurement; there is no
                  // separate claim the Home could believe without it.
                  measurement: tokens ? 'reported' : 'unavailable',
                  actualModelId,
                  tokens,
                  ...(reportedCostUsd !== undefined ? { reportedCostUsd } : {}),
                });
                if (!result.ok) throw new Error(`External terminal usage rejected: ${result.reasonCode}`);
              },
            }
          : undefined;
        const share = await admitShare({ teamId: request.binding.teamId, resourceId: admitted.resourceId }, admitted.source)
          .catch(async (error: unknown) => {
            await terminalUsage?.record({ outcome: 'failed', actualModelId: null, tokens: null }).catch(() => undefined);
            throw error;
          });
        const acquired = await input.sourceOwner.acquire({
          share,
          resourceId: admitted.resourceId,
          resourceRevision: request.expectedResourceRevision,
          brokerMachineId: admitted.brokerMachineId,
          operation: admitted.operation,
          ...(input.retireExternalOperation ? {
            retirementGroup: {
              identity: JSON.stringify([admitted.operation.externalApiKeyId, admitted.operation.operationId]),
              onRetired: async () => await input.retireExternalOperation!({
                externalApiKeyId: admitted.operation.externalApiKeyId,
                operationId: admitted.operation.operationId,
                brokerMachineId: admitted.brokerMachineId,
              }),
            },
          } : {}),
          application: request.application,
          signal: request.request.signal ?? new AbortController().signal,
        });
        if (!acquired.ok) {
          await terminalUsage?.record({
            outcome: request.request.signal?.aborted ? 'cancelled' : 'failed',
            // Nothing reached the Provider, so no token fact exists.
            actualModelId: null,
            tokens: null,
          }).catch(() => undefined);
          return brokerSourceAcquisitionFailure(acquired);
        }
        let cleaned = false;
        const cleanup = async () => { if (!cleaned) { cleaned = true; await acquired.projection.cleanup(); } };
        return {
          ok: true as const,
          quotaVisible: admitted.source.kind !== 'connected_pool' && admitted.quotaVisible === true,
          ...(terminalUsage ? { terminalUsage: { ...terminalUsage,
            ...(acquired.projection.requestCostParser ? { requestCostParser: acquired.projection.requestCostParser } : {}),
          } } : {}),
          access: {
            ...(acquired.projection.access.quotaTelemetry ? { quotaTelemetry: acquired.projection.access.quotaTelemetry } : {}),
            endpointUrl: acquired.projection.access.endpointUrl,
            async request(providerRequest: ManagedServiceRequest) {
              try {
                const response = await acquired.projection.access.request(providerRequest);
                return await responseWithCleanup(response, cleanup);
              } catch (error) {
                await cleanup().catch(() => undefined);
                throw error;
              }
            },
          },
        };
      },
    } : {}),
    ...(input.admitResourceTestRequest ? {
      admitResourceTest: async (request) => {
        const admitted = await input.admitResourceTestRequest!(request);
        if (!admitted.ok) return admitted;
        const share = await admitShare({ teamId: request.binding.teamId, resourceId: admitted.resourceId }, admitted.source);
        const acquired = await input.sourceOwner.acquire({
          share,
          resourceId: admitted.resourceId,
          resourceRevision: admitted.resourceRevision,
          brokerMachineId: admitted.brokerMachineId,
          operation: {
            ...admitted.operation,
            requestId: request.binding.requestId,
          },
          application: request.application,
          signal: request.request.signal ?? new AbortController().signal,
        });
        if (!acquired.ok) return brokerSourceAcquisitionFailure(acquired);
        let cleaned = false;
        // A resource test is genuinely one request: its operation is keyed by
        // that request id and nothing else will ever join it, so the response
        // ending is the operation ending.
        const cleanup = async (): Promise<void> => {
          if (cleaned) return;
          cleaned = true;
          try {
            await acquired.retire();
          } finally {
            await acquired.projection.cleanup();
          }
        };
        return {
          ok: true as const,
          access: {
            endpointUrl: acquired.projection.access.endpointUrl,
            async request(providerRequest: ManagedServiceRequest) {
              try {
                return await responseWithCleanup(
                  await acquired.projection.access.request(providerRequest),
                  cleanup,
                );
              } catch (error) {
                await cleanup().catch(() => undefined);
                throw error;
              }
            },
          },
        };
      },
    } : {}),
  });
  const application = await startProviderBrokerApplicationServer({ handler });

  return Object.freeze({
    accountConnectionIngress: input.accountConnection !== undefined,
    actionOperationIngress: input.actionOperations !== undefined,
    quotaReadIngress: input.quotaRead !== undefined,
    async checkRunnerCredentialSelectionCurrentness(currentness, signal) {
      return await input.checkRunnerCredentialSelectionCurrentness?.({ ...currentness, signal }) ?? { kind: 'update_required' };
    },
    async resolveExternalProviderBrokerApplicationTarget({ binding, relayAuthorization, signal }) {
      if (binding.kind === 'external_api_key') {
        if (!input.resolveExternalRequestPolicy || !input.admitExternalRequest || !input.recordExternalTerminalUsage) return null;
      } else if (!input.resolveResourceTestRequestPolicy || !input.admitResourceTestRequest) {
        return null;
      }
      if (binding.kind === 'resource_test') {
        if (relayAuthorization === undefined) return null;
        return await application.createStreamTarget({ kind: 'external', binding, relayAuthorization }, signal);
      }
      return await application.createStreamTarget({ kind: 'external', binding }, signal);
    },
    async resolveProviderBrokerApplicationTarget(request) {
      request.signal.throwIfAborted();
      const handshake = request.handshake.value;
      if (handshake.v === 4) {
        const read = input.quotaRead;
        if (!read) return null;
        const { authority } = handshake;
        return await application.createQuotaStreamTarget({
          kind: 'quota_read',
          read: signal => read({ authority, signal }),
        }, request.signal);
      }
      if (handshake.v === 3) {
        const executor = input.actionOperations;
        if (!executor) return null;
        const { authority } = handshake;
        return await application.createActionStreamTarget({ kind: 'action_operation', authority,
          execute: async request => {
            const admitted = await executor.admit({ v: 3, authority }, request.signal);
            if (!admitted.ok) throw new ProviderBrokerApplicationFailureError(admitted);
            request.signal.throwIfAborted();
            const source = await admitShare(authority.payload, authority.payload.source);
            return await executor.execute({ ...request, authority, source });
          },
        }, request.signal);
      }
      if (handshake.v === 2) {
        const owner = input.accountConnection;
        const { authority } = handshake;
        if (!owner || authority.payload.homeId !== owner.homeId || authority.payload.accountId !== owner.accountId) return null;
        if (handshake.intent === 'release' || authority.payload.expiresAt <= input.nowMs()) {
          return await application.createStreamTarget({
            kind: 'account_connection', authority, releaseOnly: true,
            authenticatedRemoteEndpointId: request.authenticatedRemoteEndpointId,
            acquireSource: async () => null,
            streamLifetime: {
              // A release-only stream never acquires a source join.
              close: async () => {},
              retire: () => owner.retire({ authority }),
            },
          }, request.signal);
        }
        // Native's control deadline covers signed carrier admission. Private
        // Home/catalog reads and gateway startup belong to the application
        // request, as for Team sources. No endpoint or inference is exposed
        // until the same canonical source owner has admitted and revalidated it.
        const lifetime = new AbortController();
        let opening: Promise<ProviderBrokerAccountConnectionAccess | null> | undefined;
        let closed = false;
        let closing: Promise<void> | undefined;
        const close = (): Promise<void> => {
          closed = true;
          lifetime.abort();
          closing ??= (async () => {
            const opened = await opening?.catch(() => null);
            await opened?.cleanup();
          })().catch(error => { closing = undefined; throw error; });
          return closing;
        };
        try {
          request.signal.throwIfAborted();
          return await application.createStreamTarget({
            kind: 'account_connection', authority,
            authenticatedRemoteEndpointId: request.authenticatedRemoteEndpointId,
            async acquireSource(signal) {
              signal?.throwIfAborted();
              if (closed) return null;
              // A fresh source open already performs this request's Home
              // admission. Existing access admits only the next request.
              const opened = opening
                ? await opening.then(async current => current && await current.revalidate(signal ?? lifetime.signal) ? current : null)
                : await (opening = owner.open({ authority, signal: lifetime.signal }));
              if (closed || !opened) return null;
              signal?.throwIfAborted();
              return closed ? null : opened.access;
            },
            streamLifetime: {
              close,
              retire: async () => {
                await close();
                await owner.retire({ authority });
              },
            },
          }, request.signal);
        } catch (error) {
          await close().catch(() => undefined);
          throw error;
        }
      }
      const { payload, signature } = handshake.authority;
      if ('scope' in payload) {
        const read = input.watcherReads;
        if (!read) return null;
        const authority = { payload, signature };
        const expected = expectedBinding(authority);
        return await application.createStreamTarget({
          kind: 'automation_event_watcher',
          authority,
          async read(applicationRequest, authorization) {
            // A renewed bearer can keep using the same authenticated stream.
            // The canonical verifier binds it to the stream's signed watcher.
            const signed = authorization?.startsWith('Bearer ')
              ? decodeProviderBrokerAuthorityV1(authorization.slice('Bearer '.length)) : null;
            if (!signed || !('scope' in signed.payload)) return { ok: false, reasonCode: 'transport_identity_mismatch' };
            const requestAuthority = { payload: signed.payload, signature: signed.signature };
            const verified = verifyProviderBrokerRouteGrantV1({
              authority: requestAuthority,
              expected,
              trustRoots: input.resolveTrustRoots(),
              nowMs: input.nowMs(),
              authenticatedRemoteEndpointId: request.authenticatedRemoteEndpointId,
            });
            if (!verified.valid) return { ok: false,
              reasonCode: verified.reasonCode === 'grant_expired' ? 'grant_expired' : 'transport_identity_mismatch' };
            const source = await admitShare(signed.payload, signed.payload.source);
            return await read({ authority: requestAuthority, source, requestId: input.createRequestId(), request: applicationRequest });
          },
        }, request.signal);
      }
      const authority = { payload, signature };
      const expected = expectedBinding(authority);
      // Expiry bounds new work, not the operation (L10/04 §5.6, L10/11 A3):
      // a stream admitted on an expired authority exists only to release
      // the exact claim that authority already names, so a long-lived
      // Session/Run can still retire its custody after the handshake TTL.
      const releaseOnly = authority.payload.expiresAt <= input.nowMs();
      request.signal.throwIfAborted();
      return await application.createStreamTarget({
        authenticatedRemoteEndpointId: request.authenticatedRemoteEndpointId,
        authority,
        expected,
        releaseOnly,
        streamLifetime: createPrivateProviderBrokerStreamLifetime({
          sourceOwner: input.sourceOwner,
          application: authority.payload.application,
          operation: authority.payload.consumer,
          brokerAdmissionFingerprint: authority.payload.brokerPlacementFingerprint,
          ...(authority.payload.poolRequest ? { borrowedPoolRequest: true as const } : {}),
        }),
      }, request.signal);
    },
    async close() {
      try { await application.close(); }
      finally { input.sourceOwner.clearAdmittedRequests(); }
    },
  });
}
