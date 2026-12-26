import type { RequestOriginDeclaration } from '@happier-dev/protocol/telemetryRequestOrigin';
import { MachineInstallationXWingKeySignatureV1Schema, MachineInstallationXWingPublicKeySchema } from '@happier-dev/protocol/machines/identity/installationKeySchemas';
import { loadInstallationKeysV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import type { MachineTargetNotCurrentReasonV1 } from '@happier-dev/protocol/machines/machineTargetNotCurrentReasonV1';
import { MACHINE_ACTION_BOOTSTRAP_PROJECTION_V1 } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { cliRequestOrigin } from '@/api/client/requestOrigin';
import { readSessionStopChildTargetV1 } from '@happier-dev/protocol/actions/sessionFolders';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { fetchAccountMachineReplacements } from '@/api/machine/fetchAccountMachineReplacements';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readAuthenticatedHomeServerIdentityId } from '@/features/authenticatedHomeServerIdentity';
import { logger } from '@/ui/logger';
import { readAccountEncryptionModeOnce } from '@/api/client/accountEncryptionMode';
import { ConnectedServiceCredentialHttpClient } from '@/api/client/connectedServiceCredentialApi';
import { AccessibleMachineAccessV1Schema, MachineAccessClassV1Schema, MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { requireMachineRequesterCustodyAccessV1 } from '@happier-dev/protocol/sessions/creation/requesterCustodyAccessV1';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { assertMachineNotReportedOfflineV1 } from '@happier-dev/protocol/machines/machineReachabilityV1';
import {
  resolvePublishedMachineContentCodec,
  type ExpectedRunnerMachineContentKeyBindingScope,
} from '@/api/machine/machineDataEncryptionKey';
import { appendStoredEncryptionMaterial, type StoredCredentials } from '@/persistence';
import { requestOtherComputerSignIn } from '@/api/accountSignInForOtherComputer';
import { resolveSessionControlSocketConnectTimeoutMs } from '@/session/transport/shared/sessionTimeouts';
import type { SocketRpcAuthorizationContext } from '@happier-dev/protocol/socketRpc';
import { isRpcMethodNotAvailableError, RpcError } from '@happier-dev/protocol/rpcErrors';
import { resolveCanonicalMachineId } from '@happier-dev/protocol/machines/identity/canonicalMachineId';
import axios from '@/api/client/credentialAxios';
import { isAxiosError } from 'axios';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createUserScopedSocketConnection } from '@/api/session/sockets';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { isRawSessionSpawnRpcMethodV1, RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { proveMachineRpcAccountRequestV1 } from '@happier-dev/protocol/crypto/accountKeyProofV1';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { resolveRequesterCustodyMachineRpcMethodV1 } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { ACTION_OPERATION_RPC_METHODS_V1 } from '@happier-dev/protocol/actions/operations/v1';
import { SessionRequesterBootstrapRpcRequestV1Schema, sealSessionRequesterBootstrapRpcRequestV1,
  SessionRequesterHandoffBootstrapRpcRequestV1Schema, sealSessionRequesterHandoffBootstrapRpcRequestV1,
  SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema, sealSessionRequesterHandoffPreflightBootstrapRpcRequestV1,
  SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema, sealSessionRequesterHandoffWorkspaceCaptureRpcRequestV1,
  type ExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { SessionSpawnNewInputV2Schema, projectSessionSpawnNewActionInputV2,
  type SessionSpawnNewActionAuthoringInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { SessionSpawnNewResultV1Schema, SessionSpawnNewMachineActionResultV1Schema, readSessionSpawnNewActionResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { fetchAccountProfile } from '@/api/accountProfile';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions';
import { assertAccountContentKeysAvailable } from '@/api/encryption/resourceDataKey';
import { refuseActionOnSessionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { ActionApprovalRequestCreatedResultSchema, createActionExecuteFailureError, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions';
import type { CliActionDepsParams } from '@/session/actions/cliActionDeps/types';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readHostReviewedChildOperationV1, readHostAdmittedReviewedChildV1, readRestrictedSpawnBeforeActionSelectionV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { getActionSpec, isActionAboutSessionV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { TargetedActionRpcRequestV1Schema } from '@happier-dev/protocol/actions/actionRpcTransport';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { readDeploymentReferenceServiceListEnvironmentIdV1 } from '@happier-dev/protocol/actions/specs/deploymentPreparationScope';
import { createExternalActionHeaderRefusalError } from '@/api/externalActionHeaderRefusal';
import {
  createExternalActionAuthorizedRequestHeaders,
  resolveApprovedProposalAccount,
  resolveExternalActionRequesterServerRequestHeaders,
  resolveExternalActionServerRequestHeaders,
  createExternalActionMachineRpcExecution,
  createExternalActionSourceMachineRpcExecution,
  readExternalActionSourceMachineRpcSigner,
  isReviewedMachineRpcChild,
  readReviewedDeploymentChildRoot,
  requiresDeploymentChildSourceProof,
  isReviewedSessionActionCreationChild,
  dispatchOriginalAccountAction,
  readExternalActionRequesterInvocation,
  readRecipientMachineExecutorKeyPin,
  type ExternalActionMachineRequestSigningKey,
  type DeploymentArchiveOriginForHost,
  type DeploymentChildDerivationRefusal,
} from '@/api/externalActionExecutionAuthorization';
import { readReviewedMachineRpcChildFamilyV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/reviewedChildFamilyV1';
import { callSocketRpc } from '@happier-dev/sync-client/rpc/callSocketRpc';
import { markRpcRequestDisposition, readRpcRequestDisposition, type RpcRequestDisposition } from '@happier-dev/sync-client/rpc/rpcDisposition';
import { isSocketIoAckTimeoutError, raceSocketIoAckTimeout } from '@happier-dev/sync-client/rpc/socketRpcCancellation';
import type { SocketRpcContent } from '@happier-dev/sync-client/rpc/socketRpcCodec';
import {
  acquireSharedUserScopedSocket,
  awaitUserScopedRpcConnect,
  readRpcObservation,
  runWithNotSentRpcDisposition,
  withSharedUserScopedSocket,
  withUserScopedRpcSocket,
  type RpcObservationOptions,
} from './withUserScopedRpcSocket';
import { readRequesterAccountActionContext, readRequesterAccountActionTransportContext } from "@/daemon/sessionEncryption/requesterAccountActionContext";
import { reportRequesterMachineUse } from '@/api/machine/requesterMachineNotice';
import type { RpcHandlerContext } from '@/api/rpc/types';
import { createWorkspaceSyncSourceOperationContinuation } from '@/api/rpc/workspaceSyncOperationContinuation';
import { createWorkspaceSyncTargetContent } from '@/api/rpc/workspaceSyncTargetContent';
import { readPublishedMachineRow } from '@/api/machine/readPublishedMachineRow';
import { createDeploymentChildExecutionProofV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { readDeploymentChildRpcV1 } from '@happier-dev/protocol/deployments/deploymentChildRpcV1';
import { projectDeploymentChildRoutingV1 } from '@happier-dev/protocol/deployments/deploymentChildRoutingV1';
import { readDeploymentArchiveRpcEffectV1 } from '@happier-dev/protocol/deployments/deploymentArchiveRpcV1';
import { WorkspaceSyncSourceExecutionV1Schema, type WorkspaceSyncSourceExecutionV1 } from '@happier-dev/protocol/socketRpc';
import type { AdmittedDeploymentArchiveChildForHost } from '@/api/deploymentChildExecutionAuthorization';
import { readMachineIrohEndpointAuthorityV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { CONNECTED_SERVICE_POOL_SELECTION_RPC_METHOD } from '@happier-dev/protocol/connect/connectedServicePoolSelection';

export function executionRunAuthorityCeiling(opts?: Pick<ActionExecutorContext, 'authority'>): Readonly<{
  authorityCeiling?: 'account_automation';
}> {
  return opts?.authority === 'account_automation' ? { authorityCeiling: 'account_automation' } : {};
}

export type MachineRpcRequestDisposition = RpcRequestDisposition;
export const readMachineRpcRequestDisposition = readRpcRequestDisposition;
const DEFAULT_MACHINE_RPC_TIMEOUT_MS = 20_000;

type SharedMachineRpcTargetEntry = {
  readonly target: Promise<Awaited<ReturnType<typeof resolveMachineRpcContentCodec>>>;
};
type SharedMachineRpcTransportPoolState = {
  closed: boolean;
  entries: Map<string, SharedMachineRpcTargetEntry>;
};
const sharedMachineRpcTransportStorage = new AsyncLocalStorage<SharedMachineRpcTransportPoolState>();

function sharedCredentialsEncryptionDiscriminator(credentials: StoredCredentials): string {
  const encryption = credentials.encryption;
  const custody = 'accountE2eeCustody' in credentials ? credentials.accountE2eeCustody ?? null : null;
  if (!encryption) return JSON.stringify(['plain', custody]);
  const hash = createHash('sha256');
  appendStoredEncryptionMaterial(hash, encryption);
  return JSON.stringify(['encrypted', hash.digest('hex'), custody]);
}

/**
 * Reuses one user-scoped socket and resolved machine codec across sequential
 * RPCs and account-change observations within a single composite Action invocation,
 * then closes every pooled socket deterministically on exit.
 */
export async function withSharedMachineRpcTransport<R>(run: () => Promise<R>): Promise<R> {
  return await withSharedUserScopedSocket(async () => {
    const existing = sharedMachineRpcTransportStorage.getStore();
    if (existing && !existing.closed) return await run();
    const pool: SharedMachineRpcTransportPoolState = {
      closed: false,
      entries: new Map(),
    };
    try {
      return await sharedMachineRpcTransportStorage.run(pool, run);
    } finally {
      pool.closed = true;
      pool.entries.clear();
    }
  });
}

type DeploymentArchiveContinuation = Readonly<{
  origin: DeploymentArchiveOriginForHost;
  receiver: AdmittedDeploymentArchiveChildForHost;
}>;

type MachineRpcExternalAction = Readonly<{
  context: ActionExecutorContext;
  effectActionId: string;
  installationId: string;
  privateKey: ExternalActionMachineRequestSigningKey;
  deploymentArchive?: DeploymentArchiveContinuation;
  /** The calling Session's decision, for a destination that can't read the requester's Settings. */
  invocation?: ExternalActionRequesterInvocationV1;
}>;

export class MachineRpcEncryptionModeMismatchError extends RpcError {
  readonly code = 'machine_content_mode_mismatch' as const;

  constructor(readonly machineId: string) {
    super(`Machine ${machineId} content mode does not match the verified caller's expectation`, 'machine_content_mode_mismatch');
    this.name = 'MachineRpcEncryptionModeMismatchError';
  }
}

/** The public caller retains V2 creation identity; the existing exact target reader selects private custody. */
const REQUESTER_SPAWN_ORIGIN = {
  owner: 'session-birth', purpose: 'dispatch-review-child',
  callSite: 'session/transport/rpc/machineRpc.ts#dispatchRequesterSessionSpawnNewRpc',
} satisfies RequestOriginDeclaration;

export async function dispatchRequesterSessionSpawnNewRpc(params: Readonly<{
  credentials: StoredCredentials; input: unknown; serverId: string; serverUrl: string; serverIdentityId?: string;
  context?: ActionExecutorContext & Partial<Pick<RpcHandlerContext, 'workspaceSyncSourceExecution'
    | 'machineAdmission' | 'verifyMachineAdmissionCurrent'>>;
  externalActionMachineInstallationId?: string;
  externalActionMachineRequestPrivateKey?: ExternalActionMachineRequestSigningKey;
  /** The target must admit the original Action input before it is lowered to a launch request. */
  requireTargetAction?: true;
  /** Pool launches require the real daemon Account-group owner, even on a Machine the Account owns. */
  poolAuthoring?: SessionSpawnNewActionAuthoringInputV2;
  followAdmittedStartSignIn?: CliActionDepsParams['followAdmittedStartSignIn'];
}>): Promise<ActionExecuteResult | null> {
  const parsed = SessionSpawnNewInputV2Schema.safeParse(params.input);
  if (!parsed.success || parsed.data.executionTarget.serverId !== params.serverId) return null;
  const signal = params.context?.signal;
  const machineId = parsed.data.executionTarget.machineId;
  const root = params.context?.externalActionExecutionAuthorization;
  if (root?.binding.actionId === 'discussion.second_opinion.start') {
    const requester = readRequesterAccountActionContext(root);
    if (!params.context || !params.externalActionMachineInstallationId || !params.externalActionMachineRequestPrivateKey
      || !await isReviewedSessionActionCreationChild({ authorization: root, envelope: params.context.originalActionEnvelope,
        actionId: 'session.spawn_new', machineId, params: parsed.data, ...(signal ? { signal } : {}) })) {
      return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    }
    if (!requester) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    const packet = params.context.workspaceSyncSourceExecution;
    if (packet && params.context.machineAdmission?.machineId === machineId
      && params.context.machineAdmission.actorAccountId === root.binding.accountId
      && packet.method === `${machineId}:${RPC_METHODS.SESSION_SPAWN_NEW}`
      && packet.externalActionExecution.effectActionId === 'session.spawn_new'
      && packet.externalActionExecution.authorization.token === root.token
      && sameStrictJsonValue(packet.externalActionExecution.authorization.binding, root.binding)
      && sameStrictJsonValue(packet.originalActionEnvelope, params.context.originalActionEnvelope)
      && params.context.verifyMachineAdmissionCurrent && await params.context.verifyMachineAdmissionCurrent()) return null;
    const result = SessionSpawnNewResultV1Schema.safeParse(await callExactMachineRpc({ credentials: requester.credentials,
      serverUrl: params.serverUrl, machineId, method: RPC_METHODS.SESSION_SPAWN_NEW, request: parsed.data,
      requestOrigin: REQUESTER_SPAWN_ORIGIN,
      authorityCeiling: 'account_automation', timeoutMs: null, requireCurrentMachine: true, requiredMachineKind: 'persistent',
      externalAction: { context: params.context, effectActionId: 'session.spawn_new',
        installationId: params.externalActionMachineInstallationId, privateKey: params.externalActionMachineRequestPrivateKey },
      ...(signal ? { signal } : {}) }));
    return result.success ? { ok: true, result: result.data }
      : { ok: false, errorCode: 'invalid_action_transport_output', error: 'invalid_action_transport_output' };
  }
  const profilePromise = runWithServerHttpBaseUrl(params.serverUrl,
    () => fetchAccountProfile({ token: params.credentials.token, projection: 'self', ...(signal ? { signal } : {}) }));
  void profilePromise.catch(() => {});
  // The Home already named the computer of a Team's Preset. Somebody else's isn't this person's to read.
  const presetCustodian = params.context?.sessionCreationDefaults?.managedPresetControllerAccess?.custodian;
  const target = presetCustodian && presetCustodian.accountId !== (await profilePromise).id ? { access: { custodian: presetCustodian } }
    : await resolveMachineRpcContentCodec({ credentials: params.credentials, machineId, method: RPC_METHODS.SESSION_SPAWN_NEW,
      serverUrl: params.serverUrl, timeoutMs: DEFAULT_MACHINE_RPC_TIMEOUT_MS, requireCurrentMachine: true,
      requiredMachineKind: 'persistent', ...(signal ? { signal } : {}) });
  if (!target.access) return null;
  const profile = await profilePromise;
  const pool = params.context?.sessionCreationDefaults?.multiProviderPool;
  if (target.access.custodian.accountId === profile.id && !params.requireTargetAction && !pool && !params.poolAuthoring) return null;
  // An Agent, a connected assistant or a program isn't the person. This computer has already applied the person's own
  // settings to it, and their sign-in stays here.
  const startsWithoutSignIn = params.context?.surface === 'agent' || params.context?.surface === 'mcp'
    || params.context?.actionCaller !== undefined && params.context.actionCaller.kind !== 'host'
    || Boolean(params.context?.causalPermissionAuthority);
  const before = await readRestrictedSpawnBeforeActionSelectionV1(params.context);
  const requestId = params.context?.actionRequestId ?? randomUUID();
  const approvedAsk = params.context?.approvedActionReplay?.artifactId;
  const invocation = params.context ? readExternalActionRequesterInvocation(params.context) : undefined;
  // That yes also covers the sign-in of the computer this start makes, as for an acquire (owner ruling 2026-11-26).
  const endSignIn = startsWithoutSignIn && presetCustodian && presetCustodian.accountId !== profile.id && params.context
    ? params.followAdmittedStartSignIn?.(requestId, params.context) : undefined;
  const execution = await dispatchOriginalAccountAction({ credentials: params.credentials, actionId: 'session.spawn_new',
    input: params.poolAuthoring ?? projectSessionSpawnNewActionInputV2(parsed.data), target: { kind: 'machine', machineId }, serverHttpBaseUrl: params.serverUrl,
    serverIdentityId: params.serverIdentityId, requestId,
    // The person's answer, or their "allow", was already given here. The Preset's computer can't ask them again.
    ...(invocation ? { invocation: startsWithoutSignIn && presetCustodian
      ? { ...invocation, requesterPolicy: { actionId: 'session.spawn_new' as const, requestId, approvalRequired: false,
        // This person's new computer reads the same answer at the Home.
        ...(approvedAsk ? { approvedAsk: { artifactId: approvedAsk, actionId: 'session.spawn_new' as const } } : {}) } } : invocation } : {}),
    ...(before !== undefined ? { restrictedSpawnBeforeActionSelection: before } : {}),
    ...(startsWithoutSignIn ? { startsWithoutSignIn } : {}),
    ...(params.context?.authority ? { authority: params.context.authority } : {}),
    ...(signal ? { signal } : {}) }).finally(() => endSignIn?.());
  if (!execution.ok) return execution;
  const approval = ActionApprovalRequestCreatedResultSchema.safeParse(execution.result);
  if (approval.success) return { ...execution, result: approval.data };
  const output = SessionSpawnNewMachineActionResultV1Schema.safeParse(execution.result);
  return output.success ? { ok: true, result: readSessionSpawnNewActionResultV1(output.data) }
    : { ok: false, errorCode: 'invalid_action_transport_output', error: 'invalid_action_transport_output' };
}

export type MachineRpcTargetNotCurrentReason = MachineTargetNotCurrentReasonV1;

export class MachineRpcTargetNotCurrentError extends RpcError {
  readonly code = 'machine_target_not_current' as const;
  override readonly cause: ActionExecuteFailure;

  constructor(readonly machineId: string, readonly reason: MachineRpcTargetNotCurrentReason,
    readonly derivationReason?: DeploymentChildDerivationRefusal) {
    super(`Machine ${machineId} RPC target refused: ${reason}${derivationReason ? `/${derivationReason}` : ''}`, 'machine_target_not_current');
    this.name = 'MachineRpcTargetNotCurrentError';
    const details = { reason, ...(derivationReason === undefined ? {} : { derivationReason }) };
    this.cause = { ok: false, errorCode: this.code, error: this.message, details };
    logger.infoFile('[MachineRPC] exact target refused', details);
  }
}

export class MachineRpcMachineKindMismatchError extends RpcError {
  readonly code = 'machine_kind_mismatch' as const;

  constructor(
    readonly machineId: string,
    readonly expectedKind: 'persistent' | 'ephemeral_session_runner',
  ) {
    super(`Machine ${machineId} is not a ${expectedKind}`, 'machine_kind_mismatch');
    this.name = 'MachineRpcMachineKindMismatchError';
  }
}

/** The calling Session host's installation, when this context names it. */
function readSessionHostSigner(externalAction: NonNullable<Parameters<typeof callExactMachineRpc>[0]['externalAction']>) {
  const machineId = externalAction.context.defaultSessionMachineId;
  return machineId ? { machineId, installationId: externalAction.installationId } : undefined;
}

function isOriginalRequesterSource(externalAction: NonNullable<Parameters<typeof callExactMachineRpc>[0]['externalAction']>): boolean {
  const authorization = externalAction.context.externalActionExecutionAuthorization;
  const source = authorization ? readExternalActionSourceMachineRpcSigner(authorization, readSessionHostSigner(externalAction)) : null;
  return Boolean(source
    && (externalAction.context.defaultSessionMachineId === undefined
      || externalAction.context.defaultSessionMachineId === source.machineId)
    && externalAction.installationId === source.installationId);
}

function isHandoffRootTargetBootstrap(
  externalAction: Pick<MachineRpcExternalAction, 'effectActionId'> | undefined,
  authorization: ExternalActionExecutionAuthorizationV1 | undefined,
  machineId: string,
  method: string | undefined,
): boolean {
  return externalAction !== undefined
    && authorization?.binding.actionId === 'session.handoff'
    && !authorization.binding.handoffContinuation
    && !authorization.binding.handoffPreflight
    && authorization.binding.handoffAdmission?.targetMachineId === machineId
    && externalAction.effectActionId === 'session.handoff.prepare_target'
    && (method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE
      || method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE);
}

async function resolveMachineRpcContentCodec(params: Readonly<{
  credentials: StoredCredentials;
  method: string;
  includeAccessClass?: boolean;
  machineId: string;
  serverUrl?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  expectedRunnerMachineContentKeyBinding?: ExpectedRunnerMachineContentKeyBindingScope;
  requireCurrentMachine?: boolean;
  requireOnlineIfKnown?: boolean;
  requiredMachineKind?: 'persistent' | 'ephemeral_session_runner';
  deploymentSetupExecution?: WorkspaceSyncSourceExecutionV1;
  deploymentArchiveExecution?: WorkspaceSyncSourceExecutionV1;
  expectedInstallationId?: string;
  externalAction?: MachineRpcExternalAction;
}>) {
  const path = `/v1/machines/${encodeURIComponent(params.machineId)}`;
  const externalAuthorization = params.externalAction?.context.externalActionExecutionAuthorization;
  const externalTarget = params.externalAction?.context.externalActionTarget;
  const referenceServiceList = params.method === RPC_METHODS.MACHINES_SERVICE_LIST
    && readDeploymentReferenceServiceListEnvironmentIdV1(externalAuthorization?.binding, params.externalAction?.effectActionId,
      readHostAdmittedReviewedChildV1(params.externalAction?.context) ?? undefined);
  const childFamily = params.externalAction ? readReviewedMachineRpcChildFamilyV1({ binding: externalAuthorization?.binding,
    effectActionId: params.externalAction.effectActionId, method: params.method,
    target: { machineId: params.machineId, installationId: params.externalAction.installationId },
    reviewedChild: readHostAdmittedReviewedChildV1(params.externalAction.context) ?? undefined }) : null;
  // Backup spends its reviewed proof. Fleet's lookup is an Account read under the root;
  // only the native Machine RPC spends the summary effect.
  const moveChildRead = childFamily !== null && childFamily !== 'backup_receiver_setup' && childFamily !== 'fleet_vitals';
  const codecEffectActionId = childFamily === 'fleet_vitals' ? externalAuthorization?.binding.actionId : params.externalAction?.effectActionId;
  if (params.externalAction && (!externalAuthorization || !externalTarget)) {
    throw new Error('External Action Machine HTTP authorization is unavailable');
  }
  const referenceHeaders = referenceServiceList && params.externalAction
    ? await resolveExternalActionRequesterServerRequestHeaders({ context: params.externalAction.context,
      effectActionId: params.externalAction.effectActionId,
      serverHttpBaseUrl: params.serverUrl ?? resolveServerHttpBaseUrl(), method: 'GET', path }) : undefined;
  if (referenceServiceList && !referenceHeaders) throw new MachineRpcTargetNotCurrentError(params.machineId, 'requester_unavailable');
  const handoffRootTargetBootstrap = isHandoffRootTargetBootstrap(
    params.externalAction, externalAuthorization, params.machineId, params.method,
  );
  const requesterProjection = !referenceServiceList && !handoffRootTargetBootstrap && params.externalAction && externalAuthorization && externalTarget
    && !params.deploymentArchiveExecution && !params.deploymentSetupExecution
    ? resolveExternalActionServerRequestHeaders({
        context: params.externalAction.context,
        effectActionId: codecEffectActionId ?? params.externalAction.effectActionId,
        daemonToken: params.credentials.token,
        serverIdentityId: externalAuthorization.binding.serverIdentityId,
        installationId: isOriginalRequesterSource(params.externalAction)
          ? externalAuthorization.binding.installationId : params.externalAction.installationId,
        privateKey: params.externalAction.privateKey,
        method: 'GET', path,
      }) : undefined;
  // The requester owner selects native Account transport for admitted Template
  // children. Other finite children keep their existing codec-custody read.
  const requesterHeaders = !moveChildRead || requesterProjection?.ok && requesterProjection.machineRpcAuthorization === 'account'
    ? requesterProjection : undefined;
  if (requesterHeaders && !requesterHeaders.ok) {
    throw createExternalActionHeaderRefusalError(requesterHeaders);
  }
  const headers = {
        ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
        Accept: MACHINE_ACTION_BOOTSTRAP_PROJECTION_V1,
        ...(params.includeAccessClass ? { [MACHINE_ACCESS_CLASS_HTTP_HEADER_V1]: '1' } : {}),
        ...(referenceHeaders || (requesterHeaders?.ok ? requesterHeaders.headers
          : !handoffRootTargetBootstrap && params.externalAction && externalAuthorization && externalTarget && (!moveChildRead || params.deploymentArchiveExecution || params.deploymentSetupExecution)
          ? createExternalActionAuthorizedRequestHeaders({
              authorization: externalAuthorization,
              effectActionId: params.deploymentArchiveExecution || externalAuthorization.binding.actionId === 'projects.service.relocate'
                ? externalAuthorization.binding.actionId : codecEffectActionId ?? params.externalAction.effectActionId,
              target: externalTarget,
              installationId: !params.deploymentArchiveExecution && isOriginalRequesterSource(params.externalAction)
                ? externalAuthorization.binding.installationId : params.externalAction.installationId,
              ...(params.deploymentArchiveExecution ? { deploymentChildExecution: params.deploymentArchiveExecution,
                deploymentArchiveOrigin: params.externalAction.deploymentArchive?.origin } : {}),
              ...(params.deploymentSetupExecution ? { deploymentChildExecution: params.deploymentSetupExecution } : {}),
              method: 'GET',
              path,
              privateKey: params.externalAction.privateKey,
            })
          : { Authorization: `Bearer ${params.credentials.token}` })),
      };
  const response = await axios.get(
    `${params.serverUrl ?? resolveServerHttpBaseUrl()}${path}`,
    {
      headers,
      timeout: params.timeoutMs,
      ...(params.signal ? { signal: params.signal } : {}),
    },
  ).catch((error: unknown) => {
    if (isAxiosError<unknown>(error) && error.response?.status === 404) {
      const body = error.response.data;
      // Home deliberately sends the same response for missing and hidden Machines.
      if (body && typeof body === 'object' && 'error' in body && body.error === 'Machine not found') {
        throw new RpcError('Machine access denied', 'access_denied', {
          phase: 'rpc.admission.machine', errorClass: 'RpcError', errorCode: 'access_denied', httpStatus: 404,
        });
      }
    }
    throw error;
  });
  const raw = response.data?.machine as
    | {
        id?: unknown;
        kind?: 'persistent' | 'ephemeral_session_runner';
        installationId?: string | null;
        installationPublicKey?: unknown;
        installationXWingPublicKey?: unknown;
        installationXWingKeySignature?: unknown;
        installationKeySelfBindingV1?: unknown;
        operationProtocolCapabilities?: unknown;
        operationProtocolCapabilitiesRevision?: unknown;
        dataEncryptionKey?: unknown;
        storageMode?: 'plain' | 'e2ee';
        access?: unknown;
        accessClass?: unknown;
        active?: unknown;
        presenceProtocolVersion?: unknown;
        runnerContentKeyBinding?: unknown;
        revokedAt?: unknown;
        replacedByMachineId?: unknown;
      }
    | null
    | undefined;
  if (!raw || String(raw.id ?? '').trim() !== params.machineId) {
    throw new Error(`Machine ${params.machineId} was not returned by the server`);
  }
  if (
    params.requireCurrentMachine === true
    && (
      (raw?.revokedAt !== null && raw?.revokedAt !== undefined)
      || (typeof raw?.replacedByMachineId === 'string' && raw.replacedByMachineId.trim().length > 0)
    )
  ) {
    throw new MachineRpcTargetNotCurrentError(params.machineId, 'machine_revoked_or_replaced');
  }
  const actualMachineKind = raw?.kind ?? 'persistent';
  if (params.requiredMachineKind && actualMachineKind !== params.requiredMachineKind) {
    throw new MachineRpcMachineKindMismatchError(params.machineId, params.requiredMachineKind);
  }
  const access = raw?.access === undefined ? undefined : AccessibleMachineAccessV1Schema.parse(raw.access);
  const parsedAccessClass = MachineAccessClassV1Schema.safeParse(raw.accessClass);
  const accessClass = parsedAccessClass.success ? parsedAccessClass.data : undefined;
  // Setup on a Machine is Manage work, for each Setup family the owner names.
  if ((childFamily === 'setup_plan' || childFamily === 'backup_receiver_setup') && access?.role !== 'manage') {
    throw new MachineRpcTargetNotCurrentError(params.machineId, 'setup_manage_required');
  }
  if (access && access.accessState !== 'ready') throw new MachineRpcEncryptionModeMismatchError(params.machineId);
  // The exact lookup already carries Home's presence decision. Keep predecessor
  // and legacy routing unchanged when it cannot answer for the current Machine.
  if (params.requireOnlineIfKnown || params.method === RPC_METHODS.SCM_WORK_EVIDENCE_READ) assertMachineNotReportedOfflineV1(raw);
  if (params.expectedInstallationId && raw?.installationId !== params.expectedInstallationId) {
    throw new MachineRpcTargetNotCurrentError(params.machineId, 'installation_mismatch');
  }
  let expectedAccountMode: 'plain' | 'e2ee' | 'unknown' = access?.resourceMode ?? raw?.storageMode ?? 'unknown';
  if (expectedAccountMode === 'unknown' && !params.deploymentArchiveExecution && !params.deploymentSetupExecution) {
    const mode = await readAccountEncryptionModeOnce({ credentials: params.credentials, request: () => axios.get(
      `${params.serverUrl ?? resolveServerHttpBaseUrl()}/v1/account/encryption`, {
        headers: { Authorization: `Bearer ${params.credentials.token}` },
        timeout: params.timeoutMs,
        ...(params.signal ? { signal: params.signal } : {}),
      },
    ) });
    if (mode.kind === 'resolved') expectedAccountMode = mode.mode;
  }
  // A deployment step and an image copy are sealed to the installation itself: the computers can belong to
  // different people, so neither has the other's content key, and the request brings no Account keys.
  const sealsToInstallation = expectedAccountMode === 'e2ee'
    && (params.deploymentArchiveExecution !== undefined || params.deploymentSetupExecution !== undefined);
  if (expectedAccountMode !== 'plain' && !sealsToInstallation) assertAccountContentKeysAvailable(params.credentials);
  const codec = sealsToInstallation ? null : await resolvePublishedMachineContentCodec({
    credentials: params.credentials,
    machineId: params.machineId,
    expectedAccountMode,
    access: raw?.access,
    publishedDataEncryptionKey: raw?.dataEncryptionKey,
    machineKind: raw?.kind,
    installationId: raw?.installationId,
    runnerContentKeyBinding: raw?.runnerContentKeyBinding,
    ...(params.expectedRunnerMachineContentKeyBinding
      ? { expectedRunnerMachineContentKeyBinding: params.expectedRunnerMachineContentKeyBinding }
      : {}),
  });
  return { codec, access, accessClass, kind: actualMachineKind, installationId: raw?.installationId,
    installationPublicKey: raw?.installationPublicKey, installationXWingPublicKey: raw?.installationXWingPublicKey,
    installationXWingKeySignature: raw?.installationXWingKeySignature,
    installationKeySelfBindingV1: raw?.installationKeySelfBindingV1,
    machineRpcAuthorization: requesterHeaders?.ok ? requesterHeaders.machineRpcAuthorization : undefined,
    endpoint: readMachineIrohEndpointAuthorityV1({ capabilities: raw?.operationProtocolCapabilities,
      revision: raw?.operationProtocolCapabilitiesRevision }) };
}

/** The same proof-scoped exact Machine read attests archive origin before any
 * local reuse or finite dial. It never opens a socket or grants filesystem work. */
export async function verifyDeploymentArchiveOriginForHost(input: Readonly<{
  credentials: StoredCredentials; method: string; machineId: string; serverUrl?: string; signal?: AbortSignal;
  expectedInstallationId?: string;
  externalAction: MachineRpcExternalAction & Readonly<{ deploymentArchive: DeploymentArchiveContinuation }>;
}>) {
  const { origin, receiver } = input.externalAction.deploymentArchive;
  const expectedInstallationId = input.machineId === origin.holderMachineId ? origin.holderInstallationId
    : input.machineId === receiver.job.machineId ? receiver.job.installationId : null;
  if (!expectedInstallationId || input.expectedInstallationId && input.expectedInstallationId !== expectedInstallationId) {
    throw new MachineRpcTargetNotCurrentError(input.machineId, 'archive_origin_mismatch');
  }
  const target = await resolveMachineRpcContentCodec({ ...input, timeoutMs: DEFAULT_MACHINE_RPC_TIMEOUT_MS,
    requireCurrentMachine: true, requiredMachineKind: 'persistent', expectedInstallationId,
    deploymentArchiveExecution: receiver.execution });
  return { installationId: expectedInstallationId, endpoint: target.endpoint };
}

/** Home consumes the same signed child job whether its executor is local or reached by RPC. */
export async function buildDeploymentChildMachineReadProof(input: Readonly<{
  child: import('@happier-dev/protocol').DeploymentChildRpcV1;
  originalActionEnvelope: unknown;
  requestId?: string;
  sign: NonNullable<Parameters<typeof callSocketRpc>[0]['createExternalActionExecution']>;
}>): Promise<WorkspaceSyncSourceExecutionV1> {
  const method = `${input.child.machineId}:${RPC_METHODS.DAEMON_DEPLOYMENT_CHILD}`;
  const requestId = input.requestId ?? randomUUID();
  return WorkspaceSyncSourceExecutionV1Schema.parse({ method, requestId, params: input.child,
    originalActionEnvelope: input.originalActionEnvelope,
    externalActionExecution: await input.sign({ method, requestId, params: input.child }) });
}

/** What a person approved is called as the requester's own Action; the signed request for it can't carry another Action. */
function callAsApprovedRequester(call: Parameters<typeof callExactMachineRpc>[0]): Parameters<typeof callExactMachineRpc>[0] {
  const approved = call.externalAction ? resolveApprovedProposalAccount(call.externalAction) : null;
  if (!approved) return call;
  if (!approved.ok) throw markRpcRequestDisposition(createExternalActionHeaderRefusalError(approved), 'notSent');
  const { externalAction: _proposal, ...ownCall } = call;
  return { ...ownCall, credentials: approved.credentials,
    ...(approved.authorityCeiling ? { authorityCeiling: approved.authorityCeiling } : {}) };
}

/** One exact account-scoped machine RPC; retry and target selection stay caller-owned. */
export async function callExactMachineRpc(call: Readonly<{
  credentials: StoredCredentials;
  operationContext?: RpcHandlerContext['localActionContext'];
  authorityCeiling?: 'account_automation';
  machineId: string;
  serverUrl?: string;
  method: string;
  requestOrigin?: RequestOriginDeclaration;
  /** Host-owned original invocation correlation; ordinary calls retain a fresh id. */
  requestId?: string;
  authorization?: SocketRpcAuthorizationContext;
  /** Captured from verified Account/Machine context, never inferred from key presence. */
  expectedEncryptionMode?: 'plain' | 'e2ee';
  /** Independently trusted Home/Account/Machine scope required for an encrypted Runner Machine. */
  expectedRunnerMachineContentKeyBinding?: ExpectedRunnerMachineContentKeyBindingScope;
  /** Reject a revoked/replaced row before encryption or socket emission. */
  requireCurrentMachine?: boolean;
  /** Refuse when Home's exact Machine row already reports it offline. */
  requireOnlineIfKnown?: boolean;
  /** Reject a different Machine class before encryption or socket emission. */
  requiredMachineKind?: 'persistent' | 'ephemeral_session_runner';
  /** Null delegates acknowledgement lifetime to the caller signal/server lifecycle. */
  timeoutMs?: number | null;
  /** Cooperative cancellation retains this call's acknowledgement after emission. */
  waitForResultOnCancel?: boolean;
  /** Only read-only observations may be repeated after transport reconnect. */
  reattachOnReconnect?: true | RpcObservationOptions;
  signal?: AbortSignal;
  externalAction?: MachineRpcExternalAction;
}> & (
  | Readonly<{ request: unknown; prepareRequest?: never }>
  | Readonly<{ request?: never; prepareRequest: () => unknown }>
)): Promise<unknown> {
  const params = callAsApprovedRequester(call);
  let issued = false;
  const removalContinuation = !!params.operationContext && params.method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_COMMITTED_COPY_REMOVE;
  const waitForResultOnCancel = params.waitForResultOnCancel || removalContinuation;
  const deadlineController = new AbortController();
  const signal = params.signal ? AbortSignal.any([params.signal, deadlineController.signal]) : deadlineController.signal;
  try {
    signal.throwIfAborted();
    const machineId = params.machineId.trim();
    if (!machineId) throw new Error('Machine id is required');
    // Deferred private inputs are prepared only after target admission. Ask for
    // the same class fact during that existing read, before preparation can run.
    // An Agent's Action to another Machine arrives wrapped with its target; what it acts on is inside.
    const wrappedAction = params.externalAction ? TargetedActionRpcRequestV1Schema.safeParse(params.request) : null;
    const actsOnSession = params.externalAction !== undefined && isActionAboutSessionV1({
      actionId: params.externalAction.effectActionId, input: wrappedAction?.success ? wrappedAction.data.input : params.request,
      target: params.externalAction.context.externalActionTarget, caller: params.externalAction.context.actionCaller,
      surface: params.externalAction.context.surface });
    const includeAccessClass = actsOnSession || params.prepareRequest !== undefined || Boolean(params.request
      && typeof params.request === 'object' && 'requesterBootstrap' in params.request);
    const moveAuthorization = params.externalAction?.context.externalActionExecutionAuthorization;
    const reviewedChild = readHostAdmittedReviewedChildV1(params.externalAction?.context) ?? undefined;
    // The one owner decides whether this reviewed child may reach another Machine.
    const childFamily = params.externalAction ? readReviewedMachineRpcChildFamilyV1({ binding: moveAuthorization?.binding,
      effectActionId: params.externalAction.effectActionId, method: params.method,
      target: { machineId, installationId: params.externalAction.installationId }, reviewedChild }) : null;
    const stopChild = childFamily === 'stop';
    const stopChildTarget = stopChild ? readSessionStopChildTargetV1(params.request) : null;
    const setupPlanChild = childFamily === 'setup_plan';
    const referenceServiceList = params.method === RPC_METHODS.MACHINES_SERVICE_LIST
      && readDeploymentReferenceServiceListEnvironmentIdV1(moveAuthorization?.binding, params.externalAction?.effectActionId, reviewedChild);
    const referenceExecution = referenceServiceList ? readRequesterAccountActionContext(moveAuthorization)?.deploymentChildExecution : undefined;
    const creationChild = childFamily === 'creation';
    const readinessChild = childFamily === 'readiness';
    const deploymentChild = moveAuthorization && params.externalAction ? readDeploymentChildRpcV1({ deploymentChildRoot: moveAuthorization.binding.deploymentChildRoot,
      rootActionId: moveAuthorization.binding.actionId, effectActionId: params.externalAction.effectActionId,
      rootPreparationAdmission: moveAuthorization.binding.deploymentPreparationAdmission, reviewedChild,
      method: params.method, params: params.request }) : null;
    const archiveEffect = readDeploymentArchiveRpcEffectV1(params.method);
    const deploymentArchive = params.externalAction && archiveEffect === params.externalAction.effectActionId
      ? params.externalAction.deploymentArchive : undefined;
    if (moveAuthorization && (moveAuthorization.binding.deploymentChildRoot === true)
      && archiveEffect && !deploymentArchive) throw new MachineRpcTargetNotCurrentError(machineId, 'archive_child_unavailable');
    const archiveInstallationId = deploymentArchive
      ? machineId === deploymentArchive.origin.holderMachineId ? deploymentArchive.origin.holderInstallationId
        : machineId === deploymentArchive.receiver.job.machineId ? deploymentArchive.receiver.job.installationId : null
      : undefined;
    if (deploymentArchive && (!archiveInstallationId
      || archiveEffect === 'daemon.filesystem.download' && machineId !== deploymentArchive.origin.holderMachineId
      || archiveEffect === 'daemon.filesystem.copy' && machineId !== deploymentArchive.receiver.job.machineId)) {
      throw new MachineRpcTargetNotCurrentError(machineId, 'archive_origin_mismatch');
    }
    const moveChild = childFamily !== null;
    const fleetVitalsChild = childFamily === 'fleet_vitals';
    const timeoutMs = params.timeoutMs === null ? null
      : typeof params.timeoutMs === 'number' && params.timeoutMs > 0 ? params.timeoutMs : DEFAULT_MACHINE_RPC_TIMEOUT_MS;
    const setupTimeoutMs = timeoutMs ?? DEFAULT_MACHINE_RPC_TIMEOUT_MS;
    const connectTimeoutMs = typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? setupTimeoutMs : resolveSessionControlSocketConnectTimeoutMs();
    const deadlineAtMs = timeoutMs === null ? null : Date.now() + timeoutMs;
    const remainingTimeoutMs = () => deadlineAtMs === null ? null : Math.max(1, deadlineAtMs - Date.now());
    const externalAction = params.externalAction;
    const createExecution = (transportAuthorization = externalAction?.context.externalActionExecutionAuthorization): Parameters<typeof callSocketRpc>[0]['createExternalActionExecution'] => externalAction
      ? (request) => {
        const authorization = transportAuthorization;
        const target = stopChildTarget ?? externalAction.context.externalActionTarget;
        const sourceMachineId = authorization
          ? readExternalActionSourceMachineRpcSigner(authorization, readSessionHostSigner(externalAction))?.machineId : undefined;
        const execution = !deploymentArchive && !referenceServiceList && isOriginalRequesterSource(externalAction) && authorization && target && sourceMachineId
          ? createExternalActionSourceMachineRpcExecution({ authorization, target, sourceMachineId, context: externalAction.context,
            sourceInstallationId: externalAction.installationId, effectActionId: externalAction.effectActionId,
            ...(deploymentChild ? { deploymentChildRouting: projectDeploymentChildRoutingV1(deploymentChild) } : {}),
            ...request, privateKey: externalAction.privateKey })
          : createExternalActionMachineRpcExecution({
          context: { ...externalAction.context, externalActionExecutionAuthorization: authorization },
          effectActionId: externalAction.effectActionId,
          installationId: externalAction.installationId,
          ...(deploymentChild ? { deploymentChildRouting: projectDeploymentChildRoutingV1(deploymentChild) } : {}),
          ...(deploymentArchive ? { deploymentChildExecution: deploymentArchive.receiver.execution,
            deploymentArchiveOrigin: deploymentArchive.origin } : {}),
          ...(referenceExecution ? { deploymentChildExecution: referenceExecution } : {}),
          ...request,
          privateKey: externalAction.privateKey,
        });
        if (!execution) throw new Error('External Action Machine RPC authorization is unavailable');
        return execution;
      } : undefined;
    const originalEnvelope = externalAction?.context.originalActionEnvelope;
    const sourceProvesDeploymentChild = Boolean(deploymentChild && moveAuthorization?.invocationTransportKey && requiresDeploymentChildSourceProof({
      binding: moveAuthorization.binding, child: deploymentChild,
    }));
    if (sourceProvesDeploymentChild && deploymentChild && moveAuthorization) {
      // The clear Machine lookup packet is signed too. Prove the derivation
      // before releasing either signature, while the root key is still local.
      if (!externalAction || !isOriginalRequesterSource(externalAction)) {
        throw new MachineRpcTargetNotCurrentError(machineId, 'child_not_derived', 'root_custody_unavailable');
      }
      const requester = readRequesterAccountActionTransportContext(moveAuthorization);
      if (!requester) throw new MachineRpcTargetNotCurrentError(machineId, 'requester_unavailable');
      if (requester.credentials.token !== params.credentials.token) throw new MachineRpcTargetNotCurrentError(machineId, 'requester_credentials_mismatch');
      let refusal: DeploymentChildDerivationRefusal | undefined;
      if (!await readReviewedDeploymentChildRoot({ authorization: moveAuthorization, envelope: originalEnvelope,
        actionId: deploymentChild.actionId, method: params.method, machineId, params: deploymentChild, signal, reviewedChild,
        onRefused: reason => { refusal = reason; } })) {
        throw new MachineRpcTargetNotCurrentError(machineId, 'child_not_derived', refusal);
      }
    }
    let deploymentChildRequestId: string | undefined;
    let deploymentSetupExecution: WorkspaceSyncSourceExecutionV1 | undefined;
    if (deploymentChild) {
      // The final encrypted RPC is separately signed with the same request id.
      const sign = createExecution();
      if (!sign) throw new Error('External Action Machine RPC authorization is unavailable');
      deploymentSetupExecution = await buildDeploymentChildMachineReadProof({ child: deploymentChild,
        originalActionEnvelope: externalAction?.context.originalActionEnvelope,
        ...(params.requestId === undefined ? {} : { requestId: params.requestId }), sign });
      deploymentChildRequestId = deploymentSetupExecution.requestId;
    }
    const sharedPool = sharedMachineRpcTransportStorage.getStore();
    const canReuseShared = Boolean(
      sharedPool
      && !params.externalAction
      && !params.reattachOnReconnect
      && !params.authorization
      && !params.prepareRequest
      // Pool selections in a finite Usage read share the exact Machine admission.
      && (!params.requireCurrentMachine || params.method === CONNECTED_SERVICE_POOL_SELECTION_RPC_METHOD)
      && !params.requireOnlineIfKnown
      && !params.requiredMachineKind
      && !params.expectedRunnerMachineContentKeyBinding
      && !params.operationContext,
    );
    const effectiveServerUrl = canReuseShared ? (params.serverUrl ?? resolveServerHttpBaseUrl()) : params.serverUrl;
    const sharedKey = canReuseShared
      ? JSON.stringify([
          params.credentials.token,
          sharedCredentialsEncryptionDiscriminator(params.credentials),
          params.authorityCeiling ?? null,
          effectiveServerUrl,
          machineId,
          params.requireCurrentMachine === true,
          includeAccessClass,
        ])
      : null;
    const runWithSocket = <R>(
      runner: (
        socket: ReturnType<typeof createUserScopedSocketConnection>['socket'],
        connect: () => Promise<void>,
        attemptSignal?: AbortSignal,
        reusedTarget?: Promise<Awaited<ReturnType<typeof resolveMachineRpcContentCodec>>>,
      ) => Promise<R>,
    ): Promise<R> => {
      if (sharedPool && !sharedPool.closed && sharedKey && !signal?.aborted) {
        const sharedSocket = acquireSharedUserScopedSocket({
          token: params.credentials.token,
          ...(params.authorityCeiling ? { authorityCeiling: params.authorityCeiling } : {}),
          ...(effectiveServerUrl ? { serverUrl: effectiveServerUrl } : {}),
          connectTimeoutMs,
        });
        if (sharedSocket) {
          let targetEntry = sharedPool.entries.get(sharedKey);
          if (!targetEntry) {
            let created!: SharedMachineRpcTargetEntry;
            const target = resolveMachineRpcContentCodec({
              credentials: params.credentials,
              method: params.method,
              includeAccessClass,
              machineId,
              serverUrl: effectiveServerUrl,
              timeoutMs: remainingTimeoutMs() ?? setupTimeoutMs,
              ...(params.requireCurrentMachine ? { requireCurrentMachine: true } : {}),
              ...(signal ? { signal } : {}),
            }).catch((error) => {
              if (sharedPool.entries.get(sharedKey) === created) sharedPool.entries.delete(sharedKey);
              throw error;
            });
            void target.catch(() => {});
            created = { target };
            targetEntry = created;
            sharedPool.entries.set(sharedKey, targetEntry);
          }
          return runWithNotSentRpcDisposition(() => runner(
            sharedSocket.entry.connection.socket,
            () => awaitUserScopedRpcConnect(sharedSocket.entry.connected, signal),
            signal,
            targetEntry.target,
          ));
        }
      }
      return withUserScopedRpcSocket({
        token: params.credentials.token,
        ...(params.authorityCeiling ? { authorityCeiling: params.authorityCeiling } : {}),
        ...(params.serverUrl ? { serverUrl: params.serverUrl } : {}),
        connectTimeoutMs,
        signal,
        ...(params.reattachOnReconnect ? { reattachOnReconnect: true } : {}),
      }, (socket, connect, attemptSignal) => runner(socket, connect, attemptSignal));
    };
    // The box of a Sync link between two people's computers, bound to this deployment step, and for a copy its image.
    const createInstalledDeploymentContent = async (target: Awaited<ReturnType<typeof resolveMachineRpcContentCodec>>, attemptSignal?: AbortSignal) => {
      const routing = deploymentArchive ? createDeploymentChildExecutionProofV1(deploymentArchive.receiver.execution, deploymentArchive.origin)
        : deploymentSetupExecution?.externalActionExecution.deploymentChildRouting;
      const { installationId, installationPublicKey } = target;
      if (!routing || !installationId || typeof installationPublicKey !== 'string')
        throw new MachineRpcTargetNotCurrentError(machineId, 'installation_key_unavailable');
      const serverHttpBaseUrl = params.serverUrl ?? resolveServerHttpBaseUrl();
      const readOptions = attemptSignal ? { signal: attemptSignal } : {};
      const executorKeyPin = await readRecipientMachineExecutorKeyPin({ credentials: params.credentials, machineId, serverHttpBaseUrl,
        readRow: () => runWithServerHttpBaseUrl(serverHttpBaseUrl, () => readPublishedMachineRow(machineId, params.credentials, readOptions)),
        readHomeId: () => externalAction?.context.externalActionExecutionAuthorization?.binding.serverIdentityId, ...readOptions });
      return createWorkspaceSyncTargetContent({ method: `${machineId}:${params.method}`, executorKeyPin,
        destination: { machineId, installationId, installationPublicKey: encodeBase64(decodeBase64(installationPublicKey, 'base64'), 'base64url') },
        routing });
    };
    const operation = runWithSocket(async (socket, connect, attemptSignal, reusedTarget) => {
      const machineTarget = reusedTarget ? await reusedTarget : await resolveMachineRpcContentCodec({
        credentials: params.credentials,
        method: params.method,
        includeAccessClass,
        machineId,
        serverUrl: params.serverUrl,
        timeoutMs: remainingTimeoutMs() ?? setupTimeoutMs,
        ...(params.expectedRunnerMachineContentKeyBinding ? { expectedRunnerMachineContentKeyBinding: params.expectedRunnerMachineContentKeyBinding } : {}),
        ...(params.requireCurrentMachine ? { requireCurrentMachine: true } : {}),
        ...(params.requireOnlineIfKnown ? { requireOnlineIfKnown: true } : {}),
        ...(params.requiredMachineKind ? { requiredMachineKind: params.requiredMachineKind } : {}),
        ...(params.externalAction ? { externalAction: params.externalAction } : {}),
        ...(deploymentSetupExecution ? { deploymentSetupExecution } : {}),
        ...(deploymentArchive ? { deploymentArchiveExecution: deploymentArchive.receiver.execution } : {}),
        ...(archiveInstallationId ? { expectedInstallationId: archiveInstallationId } : {}),
        ...(attemptSignal ? { signal: attemptSignal } : {}),
      });
      const accountRpc = machineTarget.machineRpcAuthorization === 'account';
      const reviewedMove = !accountRpc && moveChild && params.externalAction && moveAuthorization;
      const requester = reviewedMove ? readRequesterAccountActionTransportContext(reviewedMove) : null;
      if (reviewedMove && params.externalAction) {
        if (childFamily === 'service_move') {
          const { readProjectServiceMoveReviewedStopInput } = await import('@/daemon/local/services/actions/projectServiceMoveChildren');
          const child = ActionIdSchema.safeParse(params.externalAction.effectActionId);
          const wrapper = TargetedActionRpcRequestV1Schema.safeParse(params.request);
          // Execution stamps Stop's derived confirmation nonce after review; the receiver
          // compares the reviewed operand through the same projection.
          const normalized = child.success ? getActionSpec(child.data).inputSchema.safeParse(
            readProjectServiceMoveReviewedStopInput(wrapper.success ? wrapper.data.input : params.request)) : null;
          if (!child.success || !normalized?.success || !readHostReviewedChildOperationV1(params.externalAction.context,
            child.data, projectNativeJsonValueForTransport(normalized.data))) throw new MachineRpcTargetNotCurrentError(machineId, 'child_not_derived');
        }
        if (!requester) throw new MachineRpcTargetNotCurrentError(machineId, 'requester_unavailable');
        if (requester.credentials.token !== params.credentials.token) throw new MachineRpcTargetNotCurrentError(machineId, 'requester_credentials_mismatch');
        if (!await requester.isCurrent()) throw new MachineRpcTargetNotCurrentError(machineId, 'requester_not_current');
        let derivationReason: DeploymentChildDerivationRefusal | undefined;
        if (!sourceProvesDeploymentChild && (!childFamily || !await isReviewedMachineRpcChild(childFamily, { authorization: reviewedMove,
          envelope: params.externalAction.context.originalActionEnvelope, signal,
          actionId: params.externalAction.effectActionId, machineId, params: params.request, method: params.method,
          target: stopChildTarget, reviewedChild, onRefused: reason => { derivationReason = reason; } }))) {
          throw new MachineRpcTargetNotCurrentError(machineId, 'child_not_derived', derivationReason);
        }
      }
      const machineCodec = machineTarget.codec;
      if (deploymentChild && (deploymentChild.machineId !== machineId
        || deploymentChild.installationId !== machineTarget.installationId)) throw new MachineRpcTargetNotCurrentError(machineId, 'installation_mismatch');
      if (params.expectedEncryptionMode !== undefined && (machineCodec?.mode ?? 'e2ee') !== params.expectedEncryptionMode) {
        throw new MachineRpcEncryptionModeMismatchError(machineId);
      }
      // Some private payloads are meaningful only after the exact Machine
      // class and content authority have been admitted. Keep that check with
      // the transport owner rather than asking callers to read the row twice.
      let request = params.prepareRequest ? params.prepareRequest() : params.request;
      if ((!externalAction || accountRpc) && isRawSessionSpawnRpcMethodV1(params.method)
        && request && typeof request === 'object' && !Array.isArray(request)) {
        request = proveMachineRpcAccountRequestV1({ machineId, method: params.method }, request, resolveAccountProofKeys(params.credentials));
      }
      if (request && typeof request === 'object' && 'kind' in request
        && (request.kind === 'requester_session_bootstrap_v1' || request.kind === 'requester_session_handoff_bootstrap_v1'
          || request.kind === 'requester_session_handoff_preflight_bootstrap_v1'
          || request.kind === 'requester_session_handoff_workspace_capture_v1')) {
        let privateRequest = request.kind === 'requester_session_bootstrap_v1'
          ? SessionRequesterBootstrapRpcRequestV1Schema.parse(request) : request.kind === 'requester_session_handoff_bootstrap_v1'
            ? SessionRequesterHandoffBootstrapRpcRequestV1Schema.parse(request)
            : request.kind === 'requester_session_handoff_workspace_capture_v1'
              ? SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema.parse(request)
              : SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema.parse(request);
        const expectedMethod = resolveRequesterCustodyMachineRpcMethodV1(privateRequest);
        const targetMachineId = privateRequest.kind === 'requester_session_bootstrap_v1'
          ? privateRequest.input.executionTarget.machineId : privateRequest.input.targetMachineId;
        if (params.method !== expectedMethod || targetMachineId !== machineId) throw new MachineRpcTargetNotCurrentError(machineId, 'private_target_mismatch');
        let bootstrap = privateRequest.requesterBootstrap;
        // Its sender sealed it after asking the owner below, and an encrypted Account's schedule brings no Account key.
        const keptSchedule = expectedMethod === RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY && 'kind' in bootstrap;
        // The bootstrap carries the requester's sign-in, and this Machine runs their Sessions without it.
        if (machineTarget.access?.sessionStart === 'scoped' && !keptSchedule) {
          throw createActionExecuteFailureError(refuseActionOnSessionWithoutRequesterSignInV1());
        }
        const custodyAccess = await requireMachineRequesterCustodyAccessV1({
          requesterAccountId: params.externalAction?.context.externalActionExecutionAuthorization?.binding.accountId
            ?? readAccountIdFromToken(params.credentials.token) ?? '',
          machine: machineTarget, scopedStart: keptSchedule,
          accountEncryptionMode: async () => {
            const requester = readRequesterAccountActionContext(params.externalAction?.context.externalActionExecutionAuthorization);
            const mode = requester?.accountEncryptionCurrentness.mode
              ?? await runWithServerHttpBaseUrl(params.serverUrl ?? resolveServerHttpBaseUrl(), () =>
                new ConnectedServiceCredentialHttpClient(params.credentials).getAccountEncryptionMode({
                  signal: attemptSignal, throwOnTransportError: true,
                }));
            if (mode === 'unknown') throw new MachineRpcTargetNotCurrentError(machineId, 'requester_unavailable');
            return mode;
          },
        });
        if (expectedMethod === RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY && !('kind' in bootstrap)) {
          throw new MachineRpcTargetNotCurrentError(machineId, 'private_target_mismatch');
        }
        if (custodyAccess === 'deliver' && !('kind' in bootstrap)) {
          // The Account key proof covers the request it was made for, and only the person's own Machine reads it.
          const { accountKeyProof: _ownMachineProof, ...ordinary } = bootstrap;
          bootstrap = { ...ordinary, credentials: { ...bootstrap.credentials,
            token: await requestOtherComputerSignIn(bootstrap.credentials.token, { machineId,
              serverHttpBaseUrl: params.serverUrl ?? resolveServerHttpBaseUrl(), signal: attemptSignal }) } };
          privateRequest = { ...privateRequest, requesterBootstrap: bootstrap } as typeof privateRequest;
          request = privateRequest;
        }
        if ('kind' in bootstrap) {
          if (bootstrap.installationId !== machineTarget.installationId) throw new MachineRpcTargetNotCurrentError(machineId, 'installation_mismatch');
        } else if (machineCodec?.mode === 'plain' || privateRequest.kind === 'requester_session_handoff_preflight_bootstrap_v1'
          || privateRequest.kind === 'requester_session_handoff_workspace_capture_v1') {
          const installationId = machineTarget.installationId;
          const encodedKey = machineTarget.installationPublicKey;
          if (!installationId || typeof encodedKey !== 'string') throw new MachineRpcTargetNotCurrentError(machineId, 'installation_key_unavailable');
          const publicKey = decodeBase64(encodedKey, 'base64');
          if (encodeBase64(publicKey, 'base64') !== encodedKey) throw new MachineRpcTargetNotCurrentError(machineId, 'installation_key_invalid');
          const executorKeyPin = machineCodec?.mode === 'plain' ? undefined : await readRecipientMachineExecutorKeyPin({
            credentials: params.credentials, machineId, serverHttpBaseUrl: params.serverUrl ?? resolveServerHttpBaseUrl(),
            readRow: async () => ({ ...machineTarget, id: machineId }),
            readHomeId: () => params.externalAction?.context.externalActionExecutionAuthorization?.binding.serverIdentityId
              ?? readAuthenticatedHomeServerIdentityId({ serverUrl: params.serverUrl ?? resolveServerHttpBaseUrl(),
                token: params.credentials.token, ...(attemptSignal ? { signal: attemptSignal } : {}) }),
            ...(attemptSignal ? { signal: attemptSignal } : {}) });
          const sealing = { installationId, installationPublicKey: publicKey, executorKeyPin,
            randomBytes: (length: number) => new Uint8Array(randomBytes(length)) };
          request = privateRequest.kind === 'requester_session_bootstrap_v1'
            ? sealSessionRequesterBootstrapRpcRequestV1({ ...sealing, request: { ...privateRequest, requesterBootstrap: bootstrap } })
            : privateRequest.kind === 'requester_session_handoff_bootstrap_v1'
              ? sealSessionRequesterHandoffBootstrapRpcRequestV1({ ...sealing, request: { ...privateRequest, requesterBootstrap: bootstrap } })
              : privateRequest.kind === 'requester_session_handoff_workspace_capture_v1'
                ? sealSessionRequesterHandoffWorkspaceCaptureRpcRequestV1({ ...sealing, request: { ...privateRequest, requesterBootstrap: bootstrap } })
                : sealSessionRequesterHandoffPreflightBootstrapRpcRequestV1({ ...sealing, request: { ...privateRequest, requesterBootstrap: bootstrap } });
        }
      }
      await connect();
      const content: SocketRpcContent = !machineCodec ? await createInstalledDeploymentContent(machineTarget, attemptSignal)
        : machineCodec.mode === 'plain' ? { mode: 'plain' } : {
        mode: 'e2ee',
        responseContentVersion: 1,
        cipher: {
          encryptRaw: async (value) => machineCodec.encodeRpc(value),
          decryptRaw: async (ciphertext) => machineCodec.decodeRpc(ciphertext),
        },
      };
      return await readRpcObservation({ request, signal: attemptSignal,
        observation: params.reattachOnReconnect === true ? undefined : params.reattachOnReconnect,
        read: async request => {
          // The existing requester projection owns Account-vs-root transport.
          // An admitted Account template child uses native Account admission;
          // its controller root cannot be resealed as destination authority.
          let transportAuthorization = accountRpc ? undefined : externalAction?.context.externalActionExecutionAuthorization;
          const handoffRootTargetBootstrap = isHandoffRootTargetBootstrap(
            externalAction, transportAuthorization, machineId, params.method,
          );
          // Vitals Get needs only the signed requester and Home's exact Machine admission.
          const needsPrivateCustody = !referenceServiceList && !handoffRootTargetBootstrap && !fleetVitalsChild;
          if (!needsPrivateCustody && transportAuthorization?.requesterAccountContext) {
            const { requesterAccountContext: _privateCustody, ...carrier } = transportAuthorization;
            transportAuthorization = carrier;
          }
          const seal = transportAuthorization?.requesterAccountProjection?.sealRequesterAccountContext;
          const hasPrivateBootstrap = request && typeof request === 'object'
            && (Reflect.get(request, 'kind') === 'requester_session_bootstrap_v1'
              || Reflect.get(request, 'kind') === 'requester_session_handoff_bootstrap_v1'
              || Reflect.get(request, 'kind') === 'requester_session_handoff_preflight_bootstrap_v1'
              || Reflect.get(request, 'kind') === 'requester_session_handoff_workspace_capture_v1');
          let foreignCustodian = false;
          if (seal && transportAuthorization && !hasPrivateBootstrap && !deploymentArchive && needsPrivateCustody) {
            // An Agent on the requester's own Machine acts on a Session there too, as its Stop does.
            // A Restricted Machine never gets the requester's sign-in.
            if (actsOnSession && machineTarget.access?.sessionStart === 'scoped' && machineTarget.accessClass !== 'full') {
              throw createActionExecuteFailureError(refuseActionOnSessionWithoutRequesterSignInV1());
            }
            const encodedKey = machineTarget.installationPublicKey;
            if (!moveChild && (machineTarget.installationId !== transportAuthorization.binding.installationId
              || transportAuthorization.binding.machineId !== machineId)) {
              throw new MachineRpcTargetNotCurrentError(machineId, 'root_target_mismatch');
            }
            if (!machineTarget.installationId || typeof encodedKey !== 'string') throw new MachineRpcTargetNotCurrentError(machineId, 'installation_key_unavailable');
            const publicKey = decodeBase64(encodedKey, 'base64');
            if (encodeBase64(publicKey, 'base64') !== encodedKey) throw new MachineRpcTargetNotCurrentError(machineId, 'installation_key_invalid');
            const xWingKey = MachineInstallationXWingPublicKeySchema.safeParse(machineTarget.installationXWingPublicKey);
            if (!xWingKey.success) throw new MachineRpcTargetNotCurrentError(machineId, 'installation_key_unavailable');
            const keySignature = MachineInstallationXWingKeySignatureV1Schema.safeParse(machineTarget.installationXWingKeySignature);
            const recipient = await loadInstallationKeysV1({ installationPublicKey: encodeBase64(publicKey, 'base64url'),
              installationXWingPublicKey: xWingKey.data, installationXWingKeySignature: keySignature.success ? keySignature.data : undefined });
            const custodian = machineTarget.access?.custodian;
            const sealed = await seal({ authorization: transportAuthorization,
              ...(custodian ? { destinationCustodianAccountId: custodian.accountId } : {}),
              ...(externalAction?.invocation ? { invocation: externalAction.invocation } : {}),
              purpose: { kind: 'machine_rpc', method: params.method, params: request,
                ...((deploymentChild || creationChild || childFamily === 'backup_receiver_setup' || childFamily === 'session_project_files_source'
                  || childFamily === 'session_workspace_return_capture') && reviewedChild ? { reviewedChild } : {}),
                ...(moveChild && !readinessChild ? { recipient: { machineId, installationId: machineTarget.installationId } } : {}) }, ...recipient });
            if (!sealed || !sealed.requesterAccountContext) throw new Error('Requester Account custody unavailable');
            foreignCustodian = Boolean(requester && custodian && custodian.accountId !== sealed.binding.accountId);
            transportAuthorization = sealed;
          }
          if (!accountRpc && moveChild && needsPrivateCustody && !seal) throw new Error('Requester Account custody unavailable');
          if (sourceProvesDeploymentChild && !sameStrictJsonValue(request, deploymentChild)) {
            throw new MachineRpcTargetNotCurrentError(machineId, 'child_not_derived', 'child_input_mismatch');
          }
          const createExternalActionExecution = accountRpc ? undefined : createExecution(transportAuthorization);
          return await callSocketRpc({
            origin: cliRequestOrigin(params.requestOrigin),
            socket,
            target: { kind: 'machine', id: machineId },
            method: params.method,
            params: request,
            content,
            ...(params.operationContext && removalContinuation
              ? { onContinuation: createWorkspaceSyncSourceOperationContinuation(params.operationContext), waitForResultOnCancel: true } : {}),
            requestId: deploymentChildRequestId ?? params.requestId ?? randomUUID(),
            timeoutMs: remainingTimeoutMs(),
            onIssued: () => {
              issued = true;
              if (foreignCustodian && requester) reportRequesterMachineUse({ credentials: requester.credentials,
                serverBaseUrl: requester.serverHttpBaseUrl, machineId, surface: 'agent' });
            },
            signal: attemptSignal,
            ...(waitForResultOnCancel ? { waitForResultOnCancel: true } : {}),
            authorization: params.authorization,
            ...(createExternalActionExecution ? { createExternalActionExecution } : {}),
            ...(!accountRpc && (params.method === RPC_METHODS.PROJECTS_OPEN || params.method === RPC_METHODS.DAEMON_PROJECTS_SCRIPT_RUN
              || params.method === RPC_METHODS.DAEMON_PROJECTS_COMPUTE_EXEC || moveChild
              || (params.method === ACTION_OPERATION_RPC_METHODS_V1.cancel
                && transportAuthorization?.binding.actionId === 'action.operations.cancel')) && externalAction?.context.originalActionEnvelope
              ? { originalActionEnvelope: externalAction.context.originalActionEnvelope } : {}),
          });
        },
      });
    });
    return await raceSocketIoAckTimeout(operation, timeoutMs ?? undefined, waitForResultOnCancel ? undefined : signal);
  } catch (error) {
    if (isSocketIoAckTimeoutError(error)) {
      throw markRpcRequestDisposition(Object.assign(new Error('Machine RPC call timeout'), { code: 'MACHINE_RPC_TIMEOUT' }), issued ? 'outcomeUnknown' : 'notSent');
    }
    throw readRpcRequestDisposition(error) === null ? markRpcRequestDisposition(error, 'notSent') : error;
  } finally {
    deadlineController.abort();
  }
}

/**
 * The machine this recorded id IS now, when the recorded one could not be
 * reached and only then.
 *
 * A replaced machine keeps its row and gains a forward pointer, and nothing
 * re-homes the Sessions, recent paths or RPC targets that named it — so the
 * recorded id stays the predecessor forever. Resolution reuses the one
 * replacement walk the UI target resolvers and the daemon-side entitlement gate
 * already share; a second walk would let this client address a successor the
 * daemon then refuses as foreign.
 *
 * `null` whenever nothing changes hands: no chain recorded, an unreadable chain,
 * or a canonical id equal to the one already tried. The caller's fallback is the
 * original error, so every failure here is inert.
 */
async function resolveSuccessorMachineId(params: Readonly<{
  credentials: StoredCredentials;
  machineId: string;
  serverUrl?: string;
}>): Promise<string | null> {
  const machines = await fetchAccountMachineReplacements({ credentials: params.credentials, serverUrl: params.serverUrl });
  if (!machines) return null;
  const canonicalMachineId = resolveCanonicalMachineId(params.machineId, machines)?.machineId ?? null;
  return canonicalMachineId && canonicalMachineId !== params.machineId.trim()
    ? canonicalMachineId
    : null;
}

/**
 * One account-scoped machine RPC, addressed to the machine the recorded id names
 * TODAY.
 *
 * A user who replaces a machine keeps the Sessions the previous one hosted, so a
 * CLI- or MCP-driven send or resume must not die with the predecessor. Resolving
 * the replacement chain is a no-op unless a replacement was actually recorded,
 * so it is paid on FAILURE rather than on every call: the recorded id is
 * addressed exactly as before, and only a machine the server could find no
 * target for is re-addressed — exactly once, and only when the chain names a
 * different machine. A reached machine, including one that answered with an
 * error, pays nothing and is never re-addressed; re-running an answered call
 * against a different machine would be a correctness bug, and an unknown outcome
 * could execute twice. When nothing changes hands the ORIGINAL error surfaces
 * unchanged, because the user's problem is the RPC and not the lookup.
 *
 * Private material delivery uses callExactMachineRpc directly: replacement
 * resolution is deliberately absent from that operation.
 */
export async function callMachineRpc(call: Parameters<typeof callExactMachineRpc>[0]): Promise<unknown> {
  const params = callAsApprovedRequester(call);
  try {
    return await callExactMachineRpc(params);
  } catch (error) {
    // Only "the server found no target for this machine" may be re-addressed:
    // it proves the request reached no machine at all.
    if (!isRpcMethodNotAvailableError(error)) throw error;
    // A captured handoff admission names two exact installations, not their successors.
    if (params.externalAction?.context.externalActionExecutionAuthorization?.binding.handoffAdmission) throw error;
    const successorMachineId = await resolveSuccessorMachineId({
      credentials: params.credentials,
      machineId: params.machineId,
      serverUrl: params.serverUrl,
    });
    if (!successorMachineId) throw error;
    return await callExactMachineRpc({ ...params, machineId: successorMachineId });
  }
}
