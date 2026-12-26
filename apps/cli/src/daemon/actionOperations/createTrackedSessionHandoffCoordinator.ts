import { AgentExecutionTargetV1Schema } from '@happier-dev/protocol/agents/executionTargetV1';
import { HandoffWorkspaceActionV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { HandoffTargetReplacementApprovalV1Schema } from '@happier-dev/protocol/sessions/control/handoff/handoffTargetReplacementApprovalV1';
import { normalizeSpawnSessionNonceResolution } from '@happier-dev/protocol/sessions/spawnSessionNonce';
import { readRuntimeDescriptorV1 } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import { normalizeSpawnSessionErrorDetail, readSpawnSessionRefusalCode, SPAWN_SESSION_ERROR_CODES, SpawnSessionExecutionAuthorizationSchema } from '@happier-dev/protocol/spawnSession';
import { ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';
import { resolveWorkspaceSyncEndpoint } from '@happier-dev/protocol/workspaces/workspaceSyncTopology';
import type { ActionExecuteResult, SessionHandoffPrepareTargetResponse, SessionHandoffStorageMode } from '@happier-dev/protocol';
import { SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SessionHandoffCapabilityV3Schema, SessionHandoffPrepareTargetObservationV3Schema,
  SessionHandoffPrepareTargetPrivateRequestV1Schema } from '@happier-dev/protocol/sessions/control/handoff/handoffSchemas';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { SessionHandoffWorkspaceCaptureResultV3Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError } from '@happier-dev/protocol/rpcErrors';
import { projectActionFailureCauseV1, readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { sessionControlUnavailable } from '@/session/shared/sessionControlFailure';

import type { StoredCredentials } from '@/persistence';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { resolveMachineRpcExternalActionEffectV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/routePolicyV1';
import { readExternalActionHandoffWorkspaceTargetAdmissionV1, type ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { prepareExternalActionHandoffContinuationAuthorization, type ExternalActionMachineRequestSigningKey } from '@/api/externalActionExecutionAuthorization';
import type { createSessionHandoffSourceExportStore } from '@/session/handoff/state/sessionHandoffSourceExportStore';
import { resolveSessionHandoffSourceAuthority } from '@/session/handoff/resolveSessionHandoffSourceAuthority';
import { readSessionHandoffBundleFormat } from '@/session/handoff/agentBundle/export';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { awaitSpawnedSessionId, type AwaitSpawnedSessionIdResult } from '@/session/services/awaitSpawnedSessionId';
import { readRequesterSessionCustodyRefusalCode } from '@/daemon/sessionEncryption/requesterCurrentness';
import { buildMachineResumeRequest } from '@/session/services/requestInactiveSessionResume';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import type { SpawnSessionOptions } from '@/session/shared/spawnSessionContract';
import { createSessionHandoffTargetSpawnNonce } from '@/session/shared/spawnNonce';
import { callMachineRpc } from '@/session/transport/rpc/machineRpc';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import { readProjectAccountRows } from '@/workspaces/projectAccountRows';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readWorkspaceSyncChildMachineFacts } from '@/workspaces/sync/workspaceSyncTargetAuthority';
import { resolveWorkspaceTransferRootWithScmWorkspace } from '@/scm/workspace';
import { getPathRemainderWithinBase, resolveSessionHandoffWorkspaceSessionPath } from '@/session/handoff/paths/sessionHandoffPathNormalization';

import type { ActionOperationOwnerUpdate } from './actionOperationTypes';
import { coordinateTrackedSessionHandoff } from './sessionHandoffCoordinator';
import { resolveSessionHandoffWorkspaceContext } from './sessionHandoffWorkspaceContext';
import { buildTrackedSessionHandoffMachineCall } from './trackedSessionHandoffMachineCall';
import { moveExternalSessionLink } from '@/session/handoff/moveExternalSessionLink';
import { createSessionHandoffPreflightMachineRpc } from '@/session/handoff/sessionHandoffPreflightMachineRpc';
import { prepareSessionHandoffRequesterBootstrap } from '@/session/handoff/prepareSessionHandoffRequesterBootstrap';
import type { WorkspaceSyncHandoffAdapter } from '@/workspaces/sync/workspaceSyncHandoffAdapter';

type SourceContext =
  | Readonly<{
      ok: true;
      sourceMachineId: string;
      sourceRootPath?: string;
      directoryKind?: 'path' | 'managed';
      sessionStorageMode: SessionHandoffStorageMode;
      ownerMetadata?: Record<string, unknown> | null;
    }>
  | Readonly<{ ok: false; errorCode: string; error: string }>;

type MachineCall = typeof callMachineRpc;

type CoordinatorDeps = Readonly<{
  /** Local profile scope for requester credentials and daemon lifetime. */
  expectedAccountServerId: string;
  /** Workspace semantic Home; materialization requires a fresh witness, membership can use the captured Home. */
  resolveWorkspaceAccountServerId?: (signal?: AbortSignal, options?: Readonly<{ requireFreshHome: boolean }>) => Promise<string | null>;
  readCredentials: () => Promise<StoredCredentials | null>;
  resolveSource?: (
    credentials: StoredCredentials,
    sessionId: string,
    signal: AbortSignal,
  ) => Promise<SourceContext>;
  callMachine?: MachineCall;
  handoffAuthorization?: Readonly<{
    sourceExportStore: ReturnType<typeof createSessionHandoffSourceExportStore>;
    serverHttpBaseUrl: string;
    readSourceInstallation(): Readonly<{ machineId: string; installationId: string;
      privateKey: ExternalActionMachineRequestSigningKey }> | null;
  }>;
  awaitTargetCustody?: (input: Readonly<{
    credentials: StoredCredentials;
    machineId: string;
    sessionId: string;
    spawnNonce: string;
    spawnResult: unknown;
    signal: AbortSignal;
  }>) => Promise<AwaitSpawnedSessionIdResult>;
  workspaceSyncAdapter: WorkspaceSyncHandoffAdapter;
  resolveWorkspaceTransferRoot?: typeof resolveWorkspaceTransferRootWithScmWorkspace;
  refreshProjectSnapshot?: typeof readProjectAccountRows;
}>;

type HostCoordinatorInput = Readonly<{
  operationId: string;
  actionInput: unknown;
  start: (privateActionInput: unknown) => Promise<ActionExecuteResult>;
  settleSource?: (effect: 'abort' | 'cleanup', request: Readonly<{ handoffId: string; reason?: string }>) => Promise<unknown>;
  signal: AbortSignal;
  publishOwnerUpdate: (update: ActionOperationOwnerUpdate) => void;
  /** Preserved by the accepted Action owner, never read from author input. */
  context?: RpcActionExecutorContext;
}>;

type PreparedHandoffTarget = SessionHandoffPrepareTargetResponse & Readonly<{
  resume: NonNullable<SessionHandoffPrepareTargetResponse['resume']> & Readonly<{
    agentTarget: NonNullable<NonNullable<SessionHandoffPrepareTargetResponse['resume']>['agentTarget']>;
  }>;
}>;

function readNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function projectTargetResumeRefusal(response: unknown, fallback: string): Extract<ActionExecuteResult, { ok: false }> {
  const record = response && typeof response === 'object' ? response : null;
  const errorCode = readActionErrorCodeV1(record) ?? fallback;
  const detail = normalizeSpawnSessionErrorDetail(record && Reflect.get(record, 'errorDetail'));
  const runtimeCause = detail?.kind === 'launch_error' ? detail.failureCause : undefined;
  const custodyReason = readRequesterSessionCustodyRefusalCode(runtimeCause?.code);
  // Legacy targets and clients use errorMessage for these closed Provider codes.
  const legacyProviderCode = errorCode === SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED
    ? ProviderErrorCodeV1Schema.safeParse(record && Reflect.get(record, 'errorMessage')).data : undefined;
  const refusalCode = readSpawnSessionRefusalCode(detail) ?? legacyProviderCode;
  const phase = 'session.handoff.resume';
  const carriedCause = record && 'failureCause' in record ? record.failureCause : runtimeCause?.actionCause;
  const cause = carriedCause ?? (refusalCode ? {
    phase, errorClass: 'Error', errorCode: refusalCode, httpStatus: null,
    ...(custodyReason ? { nativeErrorReason: custodyReason } : {}),
  } : undefined);
  const failureCause = cause !== undefined
    ? projectActionFailureCauseV1({ failureCause: cause }, phase)
    : errorCode === 'target_unavailable' ? projectActionFailureCauseV1(record, phase) : undefined;
  // Native spawn previews and launch detail may contain machine-private diagnostics.
  return { ok: false, errorCode, error: legacyProviderCode ?? errorCode, ...(failureCause ? { failureCause } : {}) };
}

function readWorkspaceFailure(error: unknown, fallback: string): ActionExecuteResult {
  const record = error && typeof error === 'object' && !Array.isArray(error)
    ? error as Readonly<Record<string, unknown>>
    : null;
  const errorCode = typeof record?.code === 'string' && record.code.trim()
    ? record.code.trim()
    : fallback;
  return {
    ok: false,
    errorCode,
    error: error instanceof Error && error.message.trim() ? error.message.trim() : errorCode,
  };
}

async function resolveSourceContext(
  credentials: StoredCredentials,
  sessionId: string,
  signal: AbortSignal,
): Promise<SourceContext> {
  const transport = await resolveSessionTransportContext({ reason: 'session-control', credentials, idOrPrefix: sessionId, signal });
  if (!transport.ok) {
    return { ok: false, errorCode: transport.code, error: transport.code };
  }
  let ownerMetadata: ReturnType<typeof tryDecryptSessionOwnerMetadataView> = null;
  const authority = resolveSessionHandoffSourceAuthority({
    credentials,
    rawSession: transport.rawSession,
    accountEncryptionMode: transport.accountEncryptionCurrentness.mode,
    decryptOwnerMetadataView: input => ownerMetadata = tryDecryptSessionOwnerMetadataView(input),
  });
  return authority.ok ? { ...authority, ownerMetadata } : authority;
}

async function waitForTargetCustody(input: Readonly<{
  credentials: StoredCredentials;
  machineId: string;
  sessionId: string;
  spawnNonce: string;
  spawnResult: unknown;
  signal: AbortSignal;
  callMachine: MachineCall;
}>): Promise<AwaitSpawnedSessionIdResult> {
  return await awaitSpawnedSessionId({
    result: input.spawnResult,
    spawnNonce: input.spawnNonce,
    resolveSpawnSessionByNonce: async (spawnNonce, timeoutMs, observation) => normalizeSpawnSessionNonceResolution(
      await input.callMachine({
        credentials: input.credentials,
        machineId: input.machineId,
        method: RPC_METHODS.DAEMON_SPAWN_SESSION_RESOLVE,
        request: { spawnNonce, ...(timeoutMs !== undefined ? { timeoutMs } : {}) },
        timeoutMs: null,
        reattachOnReconnect: {
          readRequest: () => ({ spawnNonce,
            timeoutMs: observation?.readRemainingTimeoutMs() ?? timeoutMs }),
        },
        signal: observation?.signal ?? input.signal,
      }),
    ),
    signal: input.signal,
  });
}

export function buildTrackedSessionHandoffSpawnOptions(params: Readonly<{
  targetMachineId: string;
  prepared: PreparedHandoffTarget;
  stateTransfer?: 'transfer' | 'existing';
}>): SpawnSessionOptions {
  const prepared = params.prepared;
  const runtimeDescriptorV1 = readRuntimeDescriptorV1(prepared.runtimeDescriptorV1) ?? undefined;
  if (runtimeDescriptorV1 && runtimeDescriptorV1.agentId !== prepared.resume.agent) {
    throw new Error('Runtime descriptor Agent identity must match handoff resume Agent');
  }
  const agentTarget = AgentExecutionTargetV1Schema.parse(prepared.resume.agentTarget);
  return {
    machineId: params.targetMachineId,
    directory: prepared.resume.directory,
    ...(prepared.resume.directoryKind === 'managed' ? { directoryKind: 'managed' as const } : {}),
    agentTarget,
    resume: prepared.resume.resume,
    attachMetadataIdentityPolicy: 'replace_with_runtime_identity',
    transcriptStorage: prepared.resume.transcriptStorage,
    ...(params.stateTransfer === 'existing' ? { handoffStateTransfer: 'existing' as const } : {}),
    executionAuthorization: SpawnSessionExecutionAuthorizationSchema.parse({
      provenance: 'user_request',
      requestId: prepared.handoffId,
    }),
    ...(runtimeDescriptorV1 ? { runtimeDescriptorV1 } : {}),
    ...(prepared.resume.environmentVariables
      ? { environmentVariables: prepared.resume.environmentVariables }
      : {}),
  };
}

export function createTrackedSessionHandoffCoordinator(deps: CoordinatorDeps) {
  const resolveSource = deps.resolveSource ?? resolveSourceContext;
  const callMachine: MachineCall = deps.callMachine ?? (async (input) => await callMachineRpc(input));
  const preflightMachineRpc = createSessionHandoffPreflightMachineRpc({ callMachine, authorization: deps.handoffAuthorization });
  const refreshProjectSnapshot = deps.refreshProjectSnapshot ?? readProjectAccountRows;
  const resolveWorkspaceTransferRoot = deps.resolveWorkspaceTransferRoot ?? resolveWorkspaceTransferRootWithScmWorkspace;

  return async (hostInput: HostCoordinatorInput): Promise<ActionExecuteResult> => {
    const requester = hostInput.context?.requesterSessionBootstrap;
    const coordinate = async (): Promise<ActionExecuteResult> => {
    const rawInput = hostInput.actionInput && typeof hostInput.actionInput === 'object'
      && !Array.isArray(hostInput.actionInput)
      ? hostInput.actionInput as Readonly<Record<string, unknown>>
      : {};
    const sessionId = readNonEmptyString(rawInput.sessionId);
    const targetMachineId = readNonEmptyString(rawInput.targetMachineId);
    let targetPath = readNonEmptyString(rawInput.targetPath);
    const operationId = readNonEmptyString(hostInput.operationId);
    if (!operationId || !sessionId || !targetMachineId) {
      return { ok: false, errorCode: 'invalid_input', error: 'invalid_input' };
    }
    if (rawInput.stateTransfer !== undefined && rawInput.stateTransfer !== 'transfer' && rawInput.stateTransfer !== 'existing') {
      return { ok: false, errorCode: 'invalid_input', error: 'invalid_input' };
    }
    const stateTransfer = rawInput.stateTransfer;
    const admission = hostInput.context?.machineAdmission;
    if (requester && (requester.getBoundSessionId() !== sessionId
      || requester.attribution.serverId !== deps.expectedAccountServerId
      || admission && (requester.attribution.accountId !== admission.actorAccountId
        || requester.attribution.machineId !== admission.machineId
        || requester.attribution.installationId !== admission.installationId)
      || !await requester.isCurrent())) {
      return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    }
    const credentials = requester?.credentials ?? await deps.readCredentials();
    if (!credentials) {
      return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
    }
    const source = await resolveSource(credentials, sessionId, hostInput.signal);
    if (!source.ok) return source;
    if (requester && (source.sourceMachineId !== requester.attribution.machineId || !await requester.isCurrent())) {
      return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    }
    const managedTarget = source.directoryKind === 'managed';
    if (managedTarget) targetPath = null;
    const {
      sessionId: _untrustedSessionId,
      sourceMachineId: _untrustedSourceMachineId,
      targetMachineId: _untrustedTargetMachineId,
      sessionStorageMode: _untrustedSessionStorageMode,
      preferredTransportStrategies: _untrustedPreferredTransportStrategies,
      targetPath: _untrustedTargetPath,
      targetDirectory: _untrustedTargetDirectory,
      operationId: _untrustedOperationId,
      workspaceAction: _untrustedWorkspaceAction,
      stateTransfer: _untrustedStateTransfer,
      ...forwardedActionInput
    } = rawInput;
    const privateStartInput = {
      ...forwardedActionInput,
      sessionId,
      sourceMachineId: source.sourceMachineId,
      targetMachineId,
      sessionStorageMode: source.sessionStorageMode,
      preferredTransportStrategies: ['direct_peer', 'server_routed_stream'] as const,
      ...(managedTarget ? { operationId, targetDirectory: { kind: 'managed' as const } } : {}),
      ...(targetPath ? { targetPath } : {}),
      ...(stateTransfer ? { stateTransfer } : {}),
    };

    const parsedWorkspaceAction = managedTarget || rawInput.workspaceAction === undefined
      ? null
      : HandoffWorkspaceActionV1Schema.safeParse(rawInput.workspaceAction);
    if (parsedWorkspaceAction && !parsedWorkspaceAction.success) {
      return { ok: false, errorCode: 'invalid_input', error: 'invalid_input' };
    }
    const workspaceAction = parsedWorkspaceAction?.data;
    if (workspaceAction?.kind === 'copy_once' && !targetPath) {
      return { ok: false, errorCode: 'invalid_input', error: 'invalid_input' };
    }
    if (workspaceAction) Object.assign(privateStartInput, { workspaceAction });
    const parsedTargetReplacementApproval = rawInput.handoffTargetReplacementApproval === undefined
      ? null
      : HandoffTargetReplacementApprovalV1Schema.safeParse(rawInput.handoffTargetReplacementApproval);
    if (parsedTargetReplacementApproval && !parsedTargetReplacementApproval.success) {
      return { ok: false, errorCode: 'invalid_input', error: 'invalid_input' };
    }
    const targetReplacementApproval = parsedTargetReplacementApproval?.data;
    const targetReplacementApprovalReceiptId = readNonEmptyString(rawInput.handoffTargetReplacementApprovalReceiptId) ?? undefined;
    const targetReplacementApprovalActionInput = rawInput.handoffTargetReplacementApprovalActionInput;
    // The person's installed copy carries the reviewed input directly. A retained
    // approval or a handoff with requester custody still uses its saved receipt.
    const installedPersonCopy = workspaceAction?.kind === 'copy_once' && hostInput.context?.authority === 'present_user'
      && !requester && !hostInput.context.externalActionExecutionAuthorization
      && (!admission || admission.actorAccountId === admission.custodianAccountId);
    if ((targetReplacementApproval !== undefined) !== (targetReplacementApprovalActionInput !== undefined)
      || (targetReplacementApprovalReceiptId !== undefined && !targetReplacementApproval)
      || (targetReplacementApproval && !targetReplacementApprovalReceiptId && !installedPersonCopy)) {
      return { ok: false, errorCode: 'approval_stale', error: 'approval_stale' };
    }
    const daemonMaterializesEndpoints = workspaceAction?.kind === 'create_relationship' || workspaceAction?.kind === 'copy_once';
    const daemonResolvesWorkspaceMembership = workspaceAction?.kind === 'relationship' || workspaceAction?.kind === 'linked_workspace';
    const directContentSelection = workspaceAction?.kind === 'copy_once' || workspaceAction?.kind === 'create_relationship'
      ? workspaceAction.contentPolicy.selection
      : undefined;
    const sessionCwd = source.sourceRootPath;
    const directTransferRoot = directContentSelection === 'git_worktree' && sessionCwd && !hostInput.signal.aborted
      // Settle Git independently so a Home refusal or cancellation can still return immediately.
      ? resolveWorkspaceTransferRoot({ sessionCwd }).then(
          value => ({ ok: true as const, value }),
          (error: unknown) => ({ ok: false as const, error }),
        )
      : undefined;
    const accountServerId = readNonEmptyString(rawInput.accountServerId);
    let workspaceAccountServerId = deps.expectedAccountServerId.trim();
    if (daemonMaterializesEndpoints || daemonResolvesWorkspaceMembership) {
      try {
        hostInput.signal.throwIfAborted();
        const observedHome = deps.resolveWorkspaceAccountServerId
          ? await deps.resolveWorkspaceAccountServerId(hostInput.signal, { requireFreshHome: daemonMaterializesEndpoints }) : workspaceAccountServerId;
        hostInput.signal.throwIfAborted();
        if (!observedHome || (daemonMaterializesEndpoints || accountServerId !== null) && accountServerId !== observedHome.trim()) {
          return { ok: false, errorCode: 'workspace_ref_not_ready', error: 'workspace_ref_not_ready' };
        }
        workspaceAccountServerId = observedHome.trim();
      } catch (error) {
        return readWorkspaceFailure(error, 'workspace_ref_not_ready');
      }
    }
    if (targetReplacementApproval && (
      !daemonMaterializesEndpoints
      || targetReplacementApproval.operationId !== operationId
      || targetReplacementApproval.serverId !== workspaceAccountServerId
      || targetReplacementApproval.machineId !== targetMachineId
    )) {
      return { ok: false, errorCode: 'approval_stale', error: 'approval_stale' };
    }
    let workspaceContext: ReturnType<typeof resolveSessionHandoffWorkspaceContext> | undefined;
    let sessionRelativeCwd = '';
    let sourceWorkspaceRootPath = source.sourceRootPath;
    if (workspaceAction?.kind === 'relationship' || workspaceAction?.kind === 'linked_workspace') {
      try {
        // Endpoint identity is read from the authenticated Home's Project rows.
        const authorization = hostInput.context?.externalActionExecutionAuthorization;
        const sessionCwd = source.sourceRootPath;
        if (!sessionCwd) throw Object.assign(new Error('Source workspace path is unavailable'), { code: 'workspace_ref_not_ready' });
        const [projectRead, childMachinesRead] = await Promise.allSettled([
          refreshProjectSnapshot({
            ...(requester ? { credentials, sessionCustody: { serverId: requester.attribution.serverId,
              accountId: requester.attribution.accountId, serverHttpBaseUrl: requester.serverHttpBaseUrl, isCurrent: requester.isCurrent } }
              : authorization ? { authorization, effectActionId: authorization.binding.actionId }
                : { credentials, publication: 'installed' as const }),
            serverId: workspaceAccountServerId, signal: hostInput.signal,
            selection: { kinds: ['workspace-ref', 'relationship-graph'] },
          }),
          readWorkspaceSyncChildMachineFacts({
            serverId: workspaceAccountServerId, serverHttpBaseUrl: resolveServerHttpBaseUrl(), credentials,
            machineIds: [source.sourceMachineId, targetMachineId], signal: hostInput.signal,
          }),
        ]);
        if (projectRead.status === 'rejected') throw projectRead.reason;
        if (childMachinesRead.status === 'rejected') throw childMachinesRead.reason;
        const projectSnapshot = projectRead.value;
        const childMachines = childMachinesRead.value;
        const selectedRelationship = workspaceAction.kind === 'relationship'
          ? projectSnapshot.relationships.find((relationship) => relationship.relationshipId === workspaceAction.relationshipId)
          : undefined;
        const sourceCandidates = projectSnapshot.workspaceRefs.filter((ref) => (
          ref.serverId.trim() === workspaceAccountServerId
          && ref.machineId === source.sourceMachineId
          && getPathRemainderWithinBase(sessionCwd, ref.rootPath) !== null
        )).filter((ref) => {
          const endpoint = resolveWorkspaceSyncEndpoint({ workspace: ref, workspaceRefs: projectSnapshot.workspaceRefs, childMachines });
          if (!endpoint.ok) throw Object.assign(new Error('Child workspace Sync endpoint is unavailable'), { code: endpoint.code });
          return workspaceAction.kind !== 'relationship' || !selectedRelationship
            || endpoint.endpoint.id === selectedRelationship.alphaWorkspaceRefId || endpoint.endpoint.id === selectedRelationship.betaWorkspaceRefId;
        });
        if (sourceCandidates.length !== 1) {
          throw Object.assign(new Error('Source workspace is not uniquely identified'), { code: 'relationship_source_mismatch' });
        }
        sourceWorkspaceRootPath = sourceCandidates[0]!.rootPath;
        sessionRelativeCwd = getPathRemainderWithinBase(sessionCwd, sourceWorkspaceRootPath)!;
        workspaceContext = resolveSessionHandoffWorkspaceContext({
          serverId: workspaceAccountServerId,
          action: workspaceAction,
          workspaceRefs: projectSnapshot.workspaceRefs,
          relationships: projectSnapshot.relationships,
          childMachines,
          sourceMachineId: source.sourceMachineId,
          sourceRootPath: sourceWorkspaceRootPath,
          targetMachineId,
          ...(targetPath ? { targetRootPath: targetPath } : {}),
        });
        const sourceHasGitLink = workspaceContext.contentSelection === 'git_worktree';
        if (sourceHasGitLink) {
          const transferRoot = await resolveWorkspaceTransferRoot({ sessionCwd });
          if (!transferRoot || transferRoot.repositoryRoot !== sourceWorkspaceRootPath) {
            throw Object.assign(new Error('Git worktree selection is unavailable for the source'), { code: 'git_selection_unavailable' });
          }
        }
      } catch (error) {
        return readWorkspaceFailure(error, 'workspace_ref_not_ready');
      }
    }
    if (directTransferRoot) {
      try {
        const git = await directTransferRoot;
        if (!git.ok) throw git.error;
        const transferRoot = git.value;
        if (!transferRoot) throw Object.assign(new Error('Git worktree selection is unavailable'), { code: 'git_selection_unavailable' });
        sourceWorkspaceRootPath = transferRoot.repositoryRoot;
        sessionRelativeCwd = transferRoot.sessionRelativeCwd;
      } catch (error) {
        return readWorkspaceFailure(error, 'git_selection_unavailable');
      }
    }
    const workspaceTargetRootPath = workspaceContext?.targetRootPath ?? targetPath ?? undefined;
    let targetSessionPath = workspaceTargetRootPath;
    const preservesWorkspaceSessionPath = workspaceAction?.kind === 'relationship'
      || workspaceAction?.kind === 'linked_workspace'
      || directContentSelection === 'git_worktree';
    if (preservesWorkspaceSessionPath && workspaceTargetRootPath) {
      try {
        targetSessionPath = resolveSessionHandoffWorkspaceSessionPath({
          targetRoot: workspaceTargetRootPath,
          sessionRelativeCwd,
        });
      } catch (error) {
        return readWorkspaceFailure(error, 'workspace_root_unsafe');
      }
    }

    let signedTargetFolder = false;
    // Source Start admits existing state. For transfer, give
    // the receiving daemon the same chance to refuse before workspace or source effects.
    if (stateTransfer !== 'existing' && source.sourceMachineId !== targetMachineId) {
      const preflightPath = targetSessionPath ?? source.sourceRootPath;
      if (!preflightPath) return { ok: false, errorCode: 'target_unavailable', error: 'The target session directory is unavailable.' };
      const agentBundle = source.ownerMetadata ? await readSessionHandoffBundleFormat(source.ownerMetadata) : null;
      hostInput.signal.throwIfAborted();
      const capability = await preflightMachineRpc({
        credentials, machineId: targetMachineId, method: RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET,
        request: { sessionId, sourceMachineId: source.sourceMachineId, targetMachineId,
          targetPath: preflightPath, sourceSessionStorageMode: source.sessionStorageMode,
          ...(agentBundle ? { agentBundle } : {}) },
        context: hostInput.context, signal: hostInput.signal,
      });
      hostInput.signal.throwIfAborted();
      const refused = readActionFailureEnvelope(capability);
      if (refused) return refused;
      const parsedCapability = SessionHandoffCapabilityV3Schema.safeParse(capability);
      if (!parsedCapability.success) {
        return { ok: false, errorCode: 'target_unavailable', error: 'The target handoff capability is unavailable.' };
      }
      signedTargetFolder = parsedCapability.data.signedTargetFolder;
    }

    // The TARGET decides whether this requester copies only into their own member
    // folder there (no Manage on another person's Machine) and captures it before
    // any Sync effect. Capture can persist endpoint rows, so capability must
    // already have succeeded. The SOURCE's terminal state releases the capture.
    let memberCapture: Readonly<{ sourceWorkspaceRefId: string; targetWorkspaceRefId: string; targetRootPath: string }> | undefined;
    // The TARGET preflight that authorized the actual capture; the native leaf's continuation presents it.
    let targetCapturePreflight: ExternalActionExecutionAuthorizationV1 | undefined;
    if (daemonMaterializesEndpoints && workspaceAction && targetPath && sourceWorkspaceRootPath) {
      let captureAuthorization: ExternalActionExecutionAuthorizationV1 | undefined;
      const captured = SessionHandoffWorkspaceCaptureResultV3Schema.safeParse(await preflightMachineRpc({ credentials,
        machineId: targetMachineId, method: RPC_METHODS.DAEMON_SESSION_HANDOFF_WORKSPACE_CAPTURE_V3,
        request: { sessionId, sourceMachineId: source.sourceMachineId, targetMachineId, operationId,
          accountServerId: workspaceAccountServerId, sourceRootPath: sourceWorkspaceRootPath, targetPath, workspaceAction },
        onAuthorized: authorization => { captureAuthorization = authorization; },
        ...(hostInput.context ? { context: hostInput.context } : {}), signal: hostInput.signal }));
      if (!captured.success) return { ok: false, errorCode: 'workspace_sync_prepare_failed', error: 'The target workspace capture was invalid' };
      if (!captured.data.ok) return { ...captured.data, error: captured.data.error ?? captured.data.errorCode,
        ...(captured.data.failureCause || captured.data.errorCode === 'target_unavailable' ? {
          failureCause: projectActionFailureCauseV1(captured.data, 'session.handoff.workspace_capture'),
        } : {}) };
      // The member capture's root is the requested path itself (any other path is refused).
      if (captured.data.capture === 'member') memberCapture = captured.data;
      targetCapturePreflight = captureAuthorization;
    }
    // Another person's folder on another computer, which this person may manage: the original request names it to Home and
    // to the TARGET. As for a direct Sync link, that needs Manage on the SOURCE as well.
    const foreignFolderRequest = targetCapturePreflight && !memberCapture && source.sourceMachineId !== targetMachineId
      && admission?.role !== 'use'
      && readExternalActionHandoffWorkspaceTargetAdmissionV1(targetCapturePreflight.binding)?.ownership === 'foreign'
      ? hostInput.context?.originalActionEnvelope : undefined;
    // A TARGET that can't take the folder from the request still takes another computer's one-time copy where its owner lists the folder.
    const originalActionEnvelope = signedTargetFolder ? foreignFolderRequest : undefined;
    if (foreignFolderRequest && !signedTargetFolder && !(requester && workspaceAction?.kind === 'copy_once')) {
      return { ok: false, errorCode: 'workspace_sync_update_required', error: 'The receiving computer needs a newer version' };
    }
    const handoffRoot = hostInput.context?.externalActionExecutionAuthorization;
    const personHandoffRoot = handoffRoot?.binding.actionId === 'session.handoff'
      && handoffRoot.binding.accountId !== handoffRoot.binding.custodianAccountId ? handoffRoot : undefined;
    const releaseMemberCapture = async () => {
      if (!memberCapture || !workspaceAction || !targetPath || !sourceWorkspaceRootPath) return;
      // Terminal release runs even after cancellation; only this operation's own capture is released.
      const releaseSignal = new AbortController().signal;
      await preflightMachineRpc({ credentials, machineId: targetMachineId, method: RPC_METHODS.DAEMON_SESSION_HANDOFF_WORKSPACE_CAPTURE_V3,
        request: { sessionId, sourceMachineId: source.sourceMachineId, targetMachineId, operationId,
          accountServerId: workspaceAccountServerId, sourceRootPath: sourceWorkspaceRootPath, targetPath, workspaceAction, release: true },
        ...(hostInput.context ? { context: { ...hostInput.context, signal: releaseSignal } } : {}), signal: releaseSignal,
      }).catch(() => undefined);
    };

    let spawnResult: unknown;
    let spawnNonce: string | null = null;
    let movedLink: Pick<Parameters<typeof moveExternalSessionLink>[0], 'target' | 'movedAtMs'> | undefined;
    const root = hostInput.context?.externalActionExecutionAuthorization;
    let admittedContinuation: Readonly<{
      handoffId: string;
      authorization: NonNullable<typeof root>;
    }> | null = null;
    let targetAuthorization: NonNullable<typeof root> | null = null;
    const workspaceHandoffMethods = new Set<string>([
      RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3,
      RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_RESULT_GET_V3,
      RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT_V3,
      RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3,
    ]);
    const rpc = async (machineId: string, method: string, request: unknown, signal?: AbortSignal,
      observation?: Pick<Parameters<MachineCall>[0], 'timeoutMs' | 'reattachOnReconnect'>) => {
      if (requester && !await requester.isCurrent()) {
        return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      }
      try {
        let externalAction: Parameters<MachineCall>[0]['externalAction'];
        if (root) {
          const boundary = deps.handoffAuthorization;
          const phaseInput = request && typeof request === 'object'
            && Reflect.get(request, 'kind') === 'requester_session_handoff_bootstrap_v1' ? Reflect.get(request, 'input') : request;
          const requestHandoffId = phaseInput && typeof phaseInput === 'object' ? readNonEmptyString(Reflect.get(phaseInput, 'handoffId')) : null;
          const handoffId = requestHandoffId ?? admittedContinuation?.handoffId;
          const custody = admittedContinuation === null && handoffId && boundary
            ? await boundary.sourceExportStore.load(handoffId) : null;
          const signer = boundary?.readSourceInstallation();
          const admission = root.binding.handoffAdmission;
          if (!boundary || !handoffId || !signer || !admission
            || signer.machineId !== admission.sourceMachineId || signer.installationId !== admission.sourceInstallationId
            || (admittedContinuation !== null && admittedContinuation.handoffId !== handoffId)) {
            return sessionControlUnavailable('session.handoff.continuation.custody');
          }
          if (!admittedContinuation) {
            // The source export has already accepted this root. Keep the admitted value for
            // this invocation; subsequent effects still bind and sign their own request.
            if (custody?.acceptedHandoffAuthorization?.token !== root.token
              || custody.sessionId !== sessionId || custody.sourceMachineId !== source.sourceMachineId
              || custody.targetMachineId !== targetMachineId || admission.sessionId !== sessionId
              || admission.sourceMachineId !== source.sourceMachineId || admission.targetMachineId !== targetMachineId) {
              return sessionControlUnavailable('session.handoff.continuation.custody');
            }
            admittedContinuation = { handoffId, authorization: custody.acceptedHandoffAuthorization };
          }
          const phaseMode = phaseInput && typeof phaseInput === 'object' ? Reflect.get(phaseInput, 'mode') : undefined;
          if (machineId === source.sourceMachineId && (method === RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3
            || method === RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT_V3 && phaseMode === 'source_cleanup')) {
            const reason = phaseInput && typeof phaseInput === 'object' ? readNonEmptyString(Reflect.get(phaseInput, 'reason')) : null;
            return hostInput.settleSource ? await hostInput.settleSource(
              method === RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3 ? 'abort' : 'cleanup',
              { handoffId, ...(reason ? { reason } : {}) },
            ) : sessionControlUnavailable('session.handoff.continuation.custody');
          }
          if (!targetAuthorization && method === RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3 && machineId === targetMachineId) {
            targetAuthorization = await prepareExternalActionHandoffContinuationAuthorization({
              authorization: admittedContinuation.authorization, handoffId, holdTarget: true,
              ...(targetCapturePreflight ? { targetCapturePreflight } : {}),
              actionId: SESSION_HANDOFF_PREPARE_TARGET_ACTION_ID_V1, input: request, machineId, sourceMachineId: signer.machineId,
              sourceInstallationId: signer.installationId, privateKey: signer.privateKey, serverHttpBaseUrl: boundary.serverHttpBaseUrl,
              credentials, ...(signal ? { signal } : {}),
            });
            const currentSigner = boundary.readSourceInstallation();
            if (!currentSigner || currentSigner.machineId !== signer.machineId
              || currentSigner.installationId !== signer.installationId) targetAuthorization = null;
          }
          const authorization = targetAuthorization && requester
            ? await requester.projectExternalActionAuthorization(targetAuthorization, targetAuthorization.binding.serverIdentityId, signal)
            : targetAuthorization;
          const actionId = authorization && resolveMachineRpcExternalActionEffectV1(method, authorization.binding,
            { machineId, installationId: admission.targetInstallationId });
          if (!authorization || !actionId) {
            return sessionControlUnavailable('session.handoff.continuation.authorization');
          }
          externalAction = { context: { ...hostInput.context!, authority: 'account_automation',
            defaultSessionMachineId: signer.machineId, externalActionTarget: authorization.binding.target,
            externalActionExecutionAuthorization: authorization }, effectActionId: actionId,
            installationId: signer.installationId, privateKey: signer.privateKey };
        }
        return await callMachine(buildTrackedSessionHandoffMachineCall({
          credentials,
          machineId,
          method,
          request,
          ...(externalAction ? { externalAction, authorityCeiling: 'account_automation' as const } : {}),
          ...(signal ? { signal } : {}),
          ...(observation ?? {}),
        }));
      } catch (error) {
        if (workspaceAction?.kind !== undefined && workspaceAction.kind !== 'none'
          && workspaceHandoffMethods.has(method)
          && (isRpcMethodNotAvailableError(error) || isRpcMethodNotFoundError(error))) {
          return {
            ok: false,
            errorCode: 'workspace_sync_update_required',
            error: 'Workspace sync requires a newer daemon',
          };
        }
        throw error;
      }
    };

    try {
    // A kept-synced copy into the requester's member folder pauses here once: the issuing App
    // commits the exact captured pair to its own Account rows before the Sync owner reads them
    // and before the source stops. A copy never pauses; without an issuing App nothing changes.
    if (memberCapture && workspaceAction?.kind === 'create_relationship' && sourceWorkspaceRootPath
      && hostInput.context?.settleHandoffWorkspaceEndpoints) {
      try {
        const settled = await hostInput.context.settleHandoffWorkspaceEndpoints({ kind: 'session_handoff_workspace_endpoints_v1',
          serverId: workspaceAccountServerId, sourceMachineId: source.sourceMachineId, sourceRootPath: sourceWorkspaceRootPath,
          sourceWorkspaceRefId: memberCapture.sourceWorkspaceRefId, targetMachineId,
          targetRootPath: memberCapture.targetRootPath, targetWorkspaceRefId: memberCapture.targetWorkspaceRefId });
        if (settled.sourceWorkspaceRefId !== memberCapture.sourceWorkspaceRefId
          || settled.targetWorkspaceRefId !== memberCapture.targetWorkspaceRefId) {
          return { ok: false, errorCode: 'workspace_ref_not_ready', error: 'The App settled a different workspace pair' };
        }
      } catch (error) {
        return { ok: false, ...normalizeActionExecutorThrownError(error, 'session.handoff.workspace_endpoints'), effectAttempted: false };
      }
    }
    return await coordinateTrackedSessionHandoff({
      input: {
        operationId,
        sessionId,
        targetMachineId,
        ...(managedTarget ? { targetDirectory: { kind: 'managed' as const } } : {}),
        ...(targetSessionPath ? { targetPath: targetSessionPath } : {}),
        ...(stateTransfer ? { stateTransfer } : {}),
        ...(preservesWorkspaceSessionPath && workspaceTargetRootPath
          ? { workspaceSyncTargetSessionRelativeCwd: sessionRelativeCwd }
          : {}),
        ...(rawInput.targetSessionStorageMode === 'direct' || rawInput.targetSessionStorageMode === 'persisted'
          ? { targetSessionStorageMode: rawInput.targetSessionStorageMode }
          : {}),
        ...(workspaceAction ? { workspaceAction } : {}),
        ...(daemonMaterializesEndpoints ? { accountServerId: workspaceAccountServerId } : {}),
        ...(targetReplacementApproval ? { targetReplacementApproval, targetReplacementApprovalActionInput } : {}),
        ...(targetReplacementApprovalReceiptId ? { targetReplacementApprovalReceiptId } : {}),
        ...(workspaceContext ? {
          workspaceSyncSourceRootPath: workspaceContext.sourceRootPath,
          workspaceSyncTargetRootPath: workspaceContext.targetRootPath,
          workspaceSyncSourceWorkspaceRefId: workspaceContext.sourceWorkspaceRefId,
          workspaceSyncTargetWorkspaceRefId: workspaceContext.targetWorkspaceRefId,
        } : memberCapture ? {
          workspaceSyncSourceRootPath: sourceWorkspaceRootPath,
          workspaceSyncTargetRootPath: memberCapture.targetRootPath,
          workspaceSyncSourceWorkspaceRefId: memberCapture.sourceWorkspaceRefId,
          workspaceSyncTargetWorkspaceRefId: memberCapture.targetWorkspaceRefId,
        } : daemonMaterializesEndpoints ? {
          workspaceSyncSourceRootPath: sourceWorkspaceRootPath,
          ...(targetPath ? { workspaceSyncTargetRootPath: targetPath } : {}),
        } : {}),
      },
      signal: hostInput.signal,
      start: async () => await hostInput.start(privateStartInput),
      resolveSource: async () => source,
      prepareTarget: async (request, signal) => {
        let transportRequest: unknown = request;
        // Home admitted this requester Restricted on the TARGET when it authorized the capture: the TARGET never
        // receives their sign-in, and its leaf runs on its own installation from the copied admission.
        const restrictedTarget = targetCapturePreflight !== undefined && readExternalActionHandoffWorkspaceTargetAdmissionV1(
          targetCapturePreflight.binding)?.machineAdmission.effectiveAccessClass === 'restricted';
        if ((requester || root) && !restrictedTarget) {
          try {
            transportRequest = await prepareSessionHandoffRequesterBootstrap({
              credentials,
              request: { kind: 'requester_session_handoff_bootstrap_v1',
                input: SessionHandoffPrepareTargetPrivateRequestV1Schema.parse({ ...request, sessionId }) },
            });
          } catch (error) {
            signal?.throwIfAborted();
            return { ok: false, ...normalizeActionExecutorThrownError(error, 'session.handoff.requester_bootstrap'), effectAttempted: false };
          }
        }
        return await rpc(targetMachineId, RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3, transportRequest, signal);
      },
      observePreparedTarget: async ({ handoffId, after: initialStatus }, signal, onStatus) => {
        let after = initialStatus;
        const readRequest = () => ({ handoffId, observe: after ? { after } : {} });
        return await rpc(targetMachineId, RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_RESULT_GET_V3,
          readRequest(), signal, {
            timeoutMs: null,
            reattachOnReconnect: {
              readRequest,
              onResult: result => {
                const update = SessionHandoffPrepareTargetObservationV3Schema.safeParse(result);
                if (!update.success || update.data.handoffId !== handoffId || update.data.status.handoffId !== handoffId) return true;
                after = update.data.status;
                onStatus(after);
                return false;
              },
            },
          });
      },
      resumeTarget: async ({ sessionId: resumeSessionId, prepared }, signal) => {
        spawnNonce = createSessionHandoffTargetSpawnNonce(prepared.handoffId);
        const options = buildTrackedSessionHandoffSpawnOptions({
          targetMachineId,
          prepared: prepared as PreparedHandoffTarget,
          ...(stateTransfer ? { stateTransfer } : {}),
        });
        if (source.sessionStorageMode === 'direct' && prepared.remoteSessionId && prepared.directSource) {
          movedLink = { movedAtMs: Date.now(), target: { machineId: targetMachineId,
            remoteSessionId: prepared.remoteSessionId, source: prepared.directSource,
            ...(options.runtimeDescriptorV1 ? { runtimeDescriptorV1: options.runtimeDescriptorV1 } : {}) } };
        }
        spawnResult = await rpc(
          targetMachineId,
          RPC_METHODS.SPAWN_HAPPY_SESSION,
          buildMachineResumeRequest(options, resumeSessionId, spawnNonce),
          signal,
        );
        return spawnResult && typeof spawnResult === 'object' && Reflect.get(spawnResult, 'type') === 'success'
          ? { ok: true }
          : projectTargetResumeRefusal(spawnResult, 'session_handoff_resume_failed');
      },
      confirmTarget: async ({ sessionId: expectedSessionId }, signal) => {
        if (!spawnNonce) {
          return { ok: false, errorCode: 'session_handoff_target_unconfirmed', error: 'session_handoff_target_unconfirmed' };
        }
        const custodyInput = {
          credentials,
          machineId: targetMachineId,
          sessionId: expectedSessionId,
          spawnNonce,
          spawnResult,
          signal,
        };
        const settled = deps.awaitTargetCustody ? await deps.awaitTargetCustody(custodyInput)
          : await waitForTargetCustody({ ...custodyInput, callMachine: async input => await rpc(input.machineId,
              input.method, input.request, input.signal, { timeoutMs: input.timeoutMs,
                reattachOnReconnect: input.reattachOnReconnect }) });
        if (settled.type !== 'success' || settled.sessionId !== expectedSessionId) {
          return projectTargetResumeRefusal(settled, 'session_handoff_target_unconfirmed');
        }
        if (movedLink) {
          try {
            await moveExternalSessionLink({ credentials, sessionId: expectedSessionId, ...movedLink });
          } catch (error) {
            return { ok: false, ...normalizeActionExecutorThrownError(error, 'session.handoff.link') };
          }
        }
        return { ok: true };
      },
      commitTarget: async ({ machineId, ...request }, signal) => await rpc(
        machineId,
        RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT_V3,
        request,
        signal,
      ),
      cleanupSource: async ({ machineId, ...request }, signal) => await rpc(
        machineId,
        RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT_V3,
        request,
        signal,
      ),
      abort: async ({ machineId, ...request }) => {
        // Signed handoffs settle through their bound continuation above.
        if (!root && machineId === source.sourceMachineId && hostInput.settleSource) {
          return await hostInput.settleSource('abort', request);
        }
        return await rpc(machineId, RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3, request);
      },
      publishOwnerUpdate: hostInput.publishOwnerUpdate,
      workspaceSyncAdapter: deps.workspaceSyncAdapter,
      // Only the requester this ingress admitted above; no requester keeps today's call.
      // For another person's handoff (the root's signed Account is not the SOURCE custodian), its admitted
      // session.handoff root and this ingress's admission currentness ride in-process only: the link that
      // handoff creates is theirs, signed with that root (ruling 2026-11-24 23:16Z (a)). The SOURCE
      // owner's own handoff keeps today's context.
      ...(requester ? { workspaceSyncContext: (() => {
        const localActionContext = {
          ...(personHandoffRoot && hostInput.context?.verifyMachineAdmissionCurrent
            ? { externalActionExecutionAuthorization: personHandoffRoot,
                ...(originalActionEnvelope ? { originalActionEnvelope } : {}) } : {}),
          ...(hostInput.context?.callerPermissionMode !== undefined
            ? { callerPermissionMode: hostInput.context.callerPermissionMode } : {}),
          ...(hostInput.context?.causalPermissionAuthority !== undefined
            ? { causalPermissionAuthority: hostInput.context.causalPermissionAuthority } : {}),
          ...(hostInput.context?.workspaceWrites
            ? { workspaceWrites: hostInput.context.workspaceWrites } : {}),
        };
        return {
          signal: hostInput.signal,
          requesterSessionBootstrap: requester,
          ...(admission ? { machineAdmission: admission } : {}),
          ...(hostInput.context?.authority ? { callerAuthority: hostInput.context.authority } : {}),
          ...(hostInput.context?.sessionActionOrigin ? { sessionActionOrigin: hostInput.context.sessionActionOrigin } : {}),
          ...(hostInput.context?.callerInputConstraints ? { callerInputConstraints: hostInput.context.callerInputConstraints } : {}),
          ...(personHandoffRoot && hostInput.context?.verifyMachineAdmissionCurrent
            ? { verifyMachineAdmissionCurrent: hostInput.context.verifyMachineAdmissionCurrent } : {}),
          ...(Object.keys(localActionContext).length > 0 ? { localActionContext } : {}),
        };
      })() } : root?.binding.actionId === 'session.handoff' && !root.binding.handoffContinuation
        && !root.binding.handoffPreflight
        && root.binding.accountId === root.binding.custodianAccountId
        && root.binding.machineId === source.sourceMachineId
        && root.binding.handoffAdmission?.sourceMachineId === source.sourceMachineId
        && root.binding.handoffAdmission?.targetMachineId === targetMachineId
        && root.binding.serverIdentityId === workspaceAccountServerId
        ? { workspaceSyncContext: {
            signal: hostInput.signal,
            localActionContext: { externalActionExecutionAuthorization: root, ...(originalActionEnvelope ? { originalActionEnvelope } : {}) },
            // Somebody else's folder is written with the person's own signed request, as from a third computer.
            ...(originalActionEnvelope ? {
              ...(admission ? { machineAdmission: admission } : {}),
              ...(hostInput.context?.authority ? { callerAuthority: hostInput.context.authority } : {}),
              ...(hostInput.context?.sessionActionOrigin ? { sessionActionOrigin: hostInput.context.sessionActionOrigin } : {}),
              ...(hostInput.context?.callerInputConstraints ? { callerInputConstraints: hostInput.context.callerInputConstraints } : {}),
              ...(hostInput.context?.verifyMachineAdmissionCurrent
                ? { verifyMachineAdmissionCurrent: hostInput.context.verifyMachineAdmissionCurrent } : {}),
            } : {}),
          } } : {}),
    });
    } finally {
      await releaseMemberCapture();
    }
    };
    return requester ? await runWithServerHttpBaseUrl(requester.serverHttpBaseUrl, coordinate) : await coordinate();
  };
}
