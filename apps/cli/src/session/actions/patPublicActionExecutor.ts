import { readActionCredentialScopeDeniedHttpFailureV1 } from '@happier-dev/protocol/actions/externalActionHttpError';
import {
  ACTION_INVOKE_ACTION_ID_V1,
  isWorkflowRunSummaryActionIdV1,
  isWorkspaceSyncRelationshipWriteActionId,
  PROJECT_SERVICE_RELOCATE_ACTION_ID_V1,
  SESSION_SPAWN_CONNECTED_SERVICES_LIST_ACTION_ID_V1,
} from '@happier-dev/protocol/actions/actionIds';
import { bindCallerInput } from '@happier-dev/protocol/actions/actionExecutor';
import {
  createActionExecuteFailureError,
  parseActionExecuteFailure,
} from '@happier-dev/protocol/actions/actionExecutionResult';
import {
  getActionSpec,
  projectSessionSpawnNewApiRequest,
  PublicActionIdSchema,
  resolveActionExecutionPlacementForInput,
} from '@happier-dev/protocol/actions/actionSpecs';
import { resolveActionOriginationPreferenceFailureV1 } from '@happier-dev/protocol/actions/executor/actionOriginationPreferences';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { resolveActionSessionListAccessFailure } from '@happier-dev/protocol/actions/executor/sessionListAccess';
import {
  readActionSessionTargetField,
  replaceActionSessionTargetField,
} from '@happier-dev/protocol/actions/executor/sessionTargets';
import { normalizeSessionTargetV1 } from '@happier-dev/protocol/actions/sessionTargetV1';
import {
  LOCAL_SERVICE_CONTROL_ACTION_RPC_METHODS,
  readLocalServiceControlActionRequest,
} from '@happier-dev/protocol/actions/specs/localServices';
import { DeploymentPrepareInputV1Schema } from '@happier-dev/protocol/deployments/deploymentPreparationV1';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { isSessionBoardActionIdV1 } from '@happier-dev/protocol/sessions/board/actionIds';
import { SessionListResultSchema } from '@happier-dev/protocol/sessions/control/listResult';
import { WORKSPACE_SYNC_RELATIONSHIP_WRITE_ACTION_INPUT_SCHEMAS_V1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { ProjectServiceRelocateInputV1Schema } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import { isManagedWorkspaceRefV2, type WorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import type {
  ActionExecuteFailure,
  ActionExecuteResult,
  ActionExecutorContext,
  ActionId,
} from '@happier-dev/protocol';
import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED } from '@happier-dev/protocol/account/encryptionMode';
import type { ActionTarget, HappierClient, PublicActionInputById } from '@happier-dev/sdk';

import { resolveCliApiTokenForSdk } from '@/auth/cliApiToken';
import type { StoredCredentials } from '@/persistence';
import { selectApprovalReplayCredentials } from '@/session/actions/approvals/replayCredentials';
import type { SessionSelectorListPage } from '@/session/query/resolveSessionId';
import type { RuntimeActionSettingsProvider } from '@/settings/actionsSettingsProvider';

export type PatActionTransportPlan =
  | Readonly<{ kind: 'ready'; input: unknown; target?: ActionTarget }>
  | Readonly<{ kind: 'settled'; result: ActionExecuteResult }>;
export type PatReadyActionTransportPlan = Extract<PatActionTransportPlan, Readonly<{ kind: 'ready' }>>;

export type CliActionSessionTarget =
  | Readonly<{ ok: true; sessionId: string }>
  | Readonly<{ ok: false; code: string; candidates?: readonly string[] }>;

export type CliActionMachineTarget =
  | Readonly<{ ok: true; machineId: string }>
  | Readonly<{ ok: false; code: string; candidates?: readonly string[]; details?: Readonly<Record<string, unknown>> }>;

/**
 * Optional reusable SDK client handle for long-lived PAT surfaces (such as stdio
 * `mcp serve`). When omitted, each PAT SDK call creates and closes a one-shot
 * client for CLI invocation semantics.
 */
export type PatSdkClientHandle = Readonly<{
  acquire: (sdk: typeof import('@happier-dev/sdk')) => Promise<HappierClient>;
  close: () => Promise<void>;
}>;

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized ? normalized : null;
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : null;
}

function readBoundSessionId(value: string): string | null {
  const sessionId = value.trim();
  return sessionId && sessionId !== 'cli-global' && sessionId !== 'plugin-global' ? sessionId : null;
}

function readPatSessionListPage(value: unknown): SessionSelectorListPage {
  const parsed = SessionListResultSchema.safeParse(value);
  if (!parsed.success) throw new Error('invalid_session_list_result');
  return {
    sessions: parsed.data.sessions.map((session) => ({
      id: session.id,
      ...(session.tag ? { tag: session.tag } : {}),
    })),
    nextCursor: parsed.data.nextCursor ?? null,
    hasNext: parsed.data.hasNext === true,
  };
}

function actionFailure(errorCode: string): ActionExecuteFailure {
  return { ok: false, errorCode, error: errorCode };
}

function actionResolutionFailure(params: Readonly<{
  code: string;
  candidates?: readonly string[];
  details?: Readonly<Record<string, unknown>>;
}>): ActionExecuteResult {
  return {
    ok: false,
    errorCode: params.code,
    error: params.code,
    ...(params.details || (params.candidates && params.candidates.length > 0)
      ? { details: { ...params.details, ...(params.candidates?.length ? { candidates: params.candidates } : {}) } }
      : {}),
  };
}

function withExactSessionId(input: unknown, sessionId: string): unknown {
  const record = readRecord(input);
  return record ? { ...record, sessionId } : input;
}

function combineSignals(
  invocationSignal: AbortSignal | undefined,
  requestSignal: AbortSignal | undefined,
): AbortSignal | undefined {
  if (!invocationSignal) return requestSignal;
  if (!requestSignal || requestSignal === invocationSignal) return invocationSignal;
  return AbortSignal.any([invocationSignal, requestSignal]);
}

export function createReusablePatSdkClient(params: Readonly<{
  credentials: StoredCredentials;
  serverApiUrl: string;
}>): PatSdkClientHandle {
  let activeClient: Readonly<{ token: string; client: HappierClient }> | null = null;
  let closed = false;
  let closePromise: Promise<void> | null = null;

  return {
    acquire: async (sdk) => {
      if (closed) {
        throw new sdk.HappierClientClosedError();
      }
      const resolvedToken = resolveCliApiTokenForSdk(params.credentials.token);
      if (activeClient && activeClient.token === resolvedToken) {
        return activeClient.client;
      }
      if (activeClient) {
        const previous = activeClient.client;
        activeClient = null;
        await previous.close().catch(() => undefined);
        if (closed) {
          throw new sdk.HappierClientClosedError();
        }
      }
      const client = sdk.connect({
        endpoint: params.serverApiUrl,
        token: resolvedToken,
      });
      activeClient = { token: resolvedToken, client };
      return client;
    },
    close: async () => {
      closed = true;
      if (closePromise) return await closePromise;
      const pending = activeClient;
      activeClient = null;
      if (!pending) return;
      closePromise = pending.client.close();
      await closePromise;
    },
  };
}

export async function resolveConfiguredMachineTarget(): Promise<ActionTarget | null> {
  const { readActiveMachineId } = await import('@/daemon/machineIdentity/machineRegistrationStore');
  const machineId = await readActiveMachineId();
  return machineId ? { kind: 'machine', machineId } : null;
}

async function resolveDaemonLocalActionMachineId(serverApiUrl: string): Promise<string | null> {
  const { resolveLiveDaemonExternalActionEndpoint } = await import('@/daemon/multiDaemon');
  const endpoint = await resolveLiveDaemonExternalActionEndpoint(serverApiUrl);
  return endpoint?.machineId ?? null;
}

function encryptedDaemonTarget(credentials: StoredCredentials, machineId: string): ActionTarget | undefined {
  // V2 authenticates an explicit target. The existing live-daemon publication
  // supplies it; bearer-only V1 keeps its implicit local placement contract.
  return resolveCliApiTokenForSdk(credentials.token) !== credentials.token
    ? { kind: 'machine', machineId }
    : undefined;
}

export async function resolvePatMachineTarget(params: Readonly<{
  credentials: StoredCredentials;
  requestedMachineId?: string;
  signal?: AbortSignal;
  serverApiUrl: string;
  allowConfiguredMachineTarget: boolean;
}>): Promise<CliActionMachineTarget> {
  const daemonLocalMachineId = await resolveDaemonLocalActionMachineId(params.serverApiUrl);
  if (daemonLocalMachineId) {
    if (params.requestedMachineId !== undefined && params.requestedMachineId !== daemonLocalMachineId) {
      return { ok: false, code: 'target_unavailable' };
    }
    return { ok: true, machineId: daemonLocalMachineId };
  }

  if (params.allowConfiguredMachineTarget && params.requestedMachineId === undefined) {
    const configuredTarget = await resolveConfiguredMachineTarget();
    if (configuredTarget?.kind === 'machine') {
      return { ok: true, machineId: configuredTarget.machineId };
    }
  }

  const { resolveCurrentAccountMachineTarget } = await import('@/api/machine/resolveCurrentAccountMachineTarget');
  const resolved = await resolveCurrentAccountMachineTarget({
    token: params.credentials.token,
    ...(params.requestedMachineId !== undefined ? { requestedMachineId: params.requestedMachineId } : {}),
    ...(!params.allowConfiguredMachineTarget ? { serverHttpBaseUrl: params.serverApiUrl } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  });
  if (resolved.kind === 'selected') return { ok: true, machineId: resolved.target.machineId };
  if (resolved.kind === 'selection_required') {
    return { ok: false, code: 'machine_selection_required', candidates: resolved.candidates.map(({ machineId }) => machineId) };
  }
  return { ok: false, code: resolved.code, ...(resolved.details ? { details: resolved.details } : {}) };
}

export async function resolvePatSessionTarget(params: Readonly<{
  credentials: StoredCredentials;
  idOrPrefix: string;
  machineId?: string;
  signal?: AbortSignal;
  serverApiUrl: string;
  allowConfiguredMachineTarget: boolean;
  sdkClient?: PatSdkClientHandle;
}>): Promise<CliActionSessionTarget> {
  const { isFullSessionId, resolveSessionIdOrPrefixFromSessionList } = await import('@/session/query/resolveSessionId');
  if (isFullSessionId(params.idOrPrefix)) {
    return { ok: true, sessionId: params.idOrPrefix };
  }
  const daemonLocalMachineId = await resolveDaemonLocalActionMachineId(params.serverApiUrl);
  if (daemonLocalMachineId && params.machineId !== undefined && params.machineId !== daemonLocalMachineId) {
    return { ok: false, code: 'target_unavailable' };
  }
  const machineTarget = daemonLocalMachineId
    ? null
    : await resolvePatMachineTarget({
        credentials: params.credentials,
        ...(params.machineId !== undefined ? { requestedMachineId: params.machineId } : {}),
        ...(params.signal ? { signal: params.signal } : {}),
        serverApiUrl: params.serverApiUrl,
        allowConfiguredMachineTarget: params.allowConfiguredMachineTarget,
      });
  if (machineTarget && !machineTarget.ok) return machineTarget;
  return await resolveSessionIdOrPrefixFromSessionList({
    idOrPrefix: params.idOrPrefix,
    ...(params.signal ? { signal: params.signal } : {}),
    listPage: async ({ limit, cursor, archivedOnly }) => {
      const sdk = await import('@happier-dev/sdk');
      const client = params.sdkClient
        ? await params.sdkClient.acquire(sdk)
        : sdk.connect({
            endpoint: params.serverApiUrl,
            token: resolveCliApiTokenForSdk(params.credentials.token),
          });
      try {
        const result = await client.actions.execute(
          'session.list',
          {
            limit,
            archivedOnly,
            ...(cursor ? { cursor } : {}),
          },
          {
            ...(machineTarget
              ? { target: { kind: 'machine', machineId: machineTarget.machineId } }
              : daemonLocalMachineId
                ? { target: encryptedDaemonTarget(params.credentials, daemonLocalMachineId) }
                : {}),
            ...(params.signal ? { signal: params.signal } : {}),
          },
        );
        return readPatSessionListPage(result);
      } catch (error) {
        if (error instanceof sdk.HappierTransportError && error.code === 'credential_scope_denied') {
          const refusal = readActionCredentialScopeDeniedHttpFailureV1(error.status ?? 0, error.details);
          if (refusal) throw createActionExecuteFailureError(refusal);
        }
        throw error;
      } finally {
        if (!params.sdkClient) {
          await client.close();
        }
      }
    },
  });
}

export async function readAccountWorkspaceRef(params: Readonly<{
  credentials: StoredCredentials;
  workspace: Readonly<{ serverId: string; id: string }>;
  serverId: string;
  serverIdentityId?: string;
  serverApiUrl: string;
  signal?: AbortSignal;
}>): Promise<Readonly<{ ok: true; ref: WorkspaceRefV1 }> | Extract<CliActionMachineTarget, { ok: false }>> {
  const [
    { isServerProfileHomeIdentity, resolveServerProfileHomeIdentityId },
    { runWithServerHttpBaseUrl },
    { readProjectAccountRows },
    { resolveWorkspaceRefById },
  ] = await Promise.all([
    import('@/server/serverProfiles'),
    import('@/api/client/serverHttpBaseUrl'),
    import('@/workspaces/projectAccountRows'),
    import('@/workspaces/workspaceRefsV1'),
  ]);
  const workspaceServerId = params.serverIdentityId
    ?? await resolveServerProfileHomeIdentityId(params.serverId)
    ?? params.serverId;
  if (
    params.workspace.serverId !== params.serverIdentityId
    && !await isServerProfileHomeIdentity(params.serverId, params.workspace.serverId)
  ) {
    return { ok: false, code: 'server_target_mismatch' };
  }
  try {
    const rows = await runWithServerHttpBaseUrl(params.serverApiUrl, async () => await readProjectAccountRows({
      credentials: params.credentials,
      serverId: workspaceServerId,
      ...(params.signal ? { signal: params.signal } : {}),
      selection: { key: { kind: 'workspace-ref', serverId: workspaceServerId, id: params.workspace.id } },
    }));
    const ref = resolveWorkspaceRefById(rows.workspaceRefs, params.workspace.id, workspaceServerId);
    return ref ? { ok: true, ref } : { ok: false, code: 'workspace_ref_unavailable' };
  } catch {
    return { ok: false, code: params.signal?.aborted ? 'cancelled' : 'workspace_ref_unavailable' };
  }
}

export async function resolveAccountWorkspaceMachine(
  params: Parameters<typeof readAccountWorkspaceRef>[0],
): Promise<CliActionMachineTarget> {
  const selected = await readAccountWorkspaceRef(params);
  if (!selected.ok) return selected;
  return isManagedWorkspaceRefV2(selected.ref)
    ? { ok: false, code: 'workspace_ref_unavailable' }
    : { ok: true, machineId: selected.ref.machineId };
}

/** Workspace Sync writes and service moves start on their accepted SOURCE checkout. */
export function readSourceWorkspaceWrite(actionId: string, input: unknown, homeId: string) {
  if (isWorkspaceSyncRelationshipWriteActionId(actionId)) {
    const write = WORKSPACE_SYNC_RELATIONSHIP_WRITE_ACTION_INPUT_SCHEMAS_V1[actionId].safeParse(input);
    return write.success ? { actionId, input: write.data, workspace: { serverId: homeId, id: write.data.sourceWorkspaceRefId } } : null;
  }
  if (actionId === PROJECT_SERVICE_RELOCATE_ACTION_ID_V1) {
    const relocate = ProjectServiceRelocateInputV1Schema.safeParse(input);
    return relocate.success ? {
      actionId,
      input: relocate.data,
      workspace: { serverId: relocate.data.workspace.serverId, id: relocate.data.workspace.refId },
    } : null;
  }
  return undefined;
}

export function readSourceWorkspaceSelector(actionId: string, input: unknown, homeId: string): Readonly<{
  serverId: string;
  id: string;
}> | null | undefined {
  const sourceWrite = readSourceWorkspaceWrite(actionId, input, homeId);
  if (sourceWrite !== undefined) return sourceWrite?.workspace ?? null;
  if (actionId === 'deployments.prepare') {
    const prepare = DeploymentPrepareInputV1Schema.safeParse(input);
    return prepare.success ? prepare.data.workspace : null;
  }
  return undefined;
}

export async function resolvePatActionTransportPlan(params: Readonly<{
  actionId: string;
  credentials: StoredCredentials;
  input: unknown;
  context: ActionExecutorContext | undefined;
  machineId?: string;
  invocationSignal?: AbortSignal;
  serverId: string;
  serverIdentityId?: string;
  serverApiUrl: string;
  allowConfiguredMachineTarget: boolean;
  sdkClient?: PatSdkClientHandle;
}>): Promise<PatActionTransportPlan> {
  const publicActionId = PublicActionIdSchema.safeParse(params.actionId);
  if (!publicActionId.success) {
    return { kind: 'settled', result: actionFailure('unsupported') };
  }

  const spec = getActionSpec(publicActionId.data);
  if (params.context?.surface === 'mcp') {
    // Preserve the originating MCP contract before the public API projection
    // changes the input shape. API admission and credential authority stay at Home.
    const bound = await bindCallerInput(spec, params.input, params.context);
    if (!bound.ok) return { kind: 'settled', result: bound };
    // The MCP envelope's `machineId` is this SDK target, as `--machine-id` is;
    // the serving Machine stays the default and Home admission decides reach.
    const named = params.context.externalActionTarget;
    params = { ...params, input: bound.input, ...(named?.kind === 'machine' ? { machineId: named.machineId } : {}) };
  }
  const signal = combineSignals(params.invocationSignal, params.context?.signal);
  const workspace = readSourceWorkspaceSelector(publicActionId.data, params.input, params.serverIdentityId ?? params.serverId);
  if (workspace !== undefined) {
    if (!workspace) return { kind: 'settled', result: actionFailure('invalid_parameters') };
    const source = await resolveAccountWorkspaceMachine({ ...params, workspace, ...(signal ? { signal } : {}) });
    if (!source.ok) return { kind: 'settled', result: actionResolutionFailure(source) };
    const capturedTarget = params.context?.externalActionTarget;
    if (
      (params.machineId !== undefined && params.machineId !== source.machineId)
      || (capturedTarget && (capturedTarget.kind !== 'machine' || capturedTarget.machineId !== source.machineId))
    ) {
      return { kind: 'settled', result: actionFailure('target_unavailable') };
    }
    const local = await resolveDaemonLocalActionMachineId(params.serverApiUrl);
    if (local && local !== source.machineId) return { kind: 'settled', result: actionFailure('target_not_local') };
    return {
      kind: 'ready',
      input: params.input,
      target: capturedTarget ?? (local
        ? encryptedDaemonTarget(params.credentials, local)
        : { kind: 'machine', machineId: source.machineId }),
    };
  }
  if (Object.hasOwn(LOCAL_SERVICE_CONTROL_ACTION_RPC_METHODS, publicActionId.data)) {
    const request = readLocalServiceControlActionRequest(publicActionId.data, params.input);
    if (!request) return { kind: 'settled', result: actionFailure('invalid_parameters') };
    const machineId = request.target.machineId;
    const capturedTarget = params.context?.externalActionTarget;
    if (
      (params.machineId !== undefined && params.machineId !== machineId)
      || (capturedTarget && (capturedTarget.kind !== 'machine' || capturedTarget.machineId !== machineId))
    ) {
      return { kind: 'settled', result: actionFailure('target_unavailable') };
    }
    const local = await resolveDaemonLocalActionMachineId(params.serverApiUrl);
    if (local && local !== machineId) return { kind: 'settled', result: actionFailure('target_unavailable') };
    if (local) {
      return {
        kind: 'ready',
        input: request,
        target: capturedTarget ?? encryptedDaemonTarget(params.credentials, local),
      };
    }
    const target = await resolvePatMachineTarget({
      credentials: params.credentials,
      requestedMachineId: machineId,
      ...(signal ? { signal } : {}),
      serverApiUrl: params.serverApiUrl,
      allowConfiguredMachineTarget: params.allowConfiguredMachineTarget,
    });
    if (!target.ok) return { kind: 'settled', result: actionResolutionFailure(target) };
    return {
      kind: 'ready',
      input: request,
      target: capturedTarget ?? { kind: 'machine', machineId: target.machineId },
    };
  }
  const projectTarget = params.context?.externalActionTarget?.kind === 'machine'
    ? params.context.externalActionTarget.project
    : undefined;
  if (publicActionId.data === 'workflow.run.start' && !projectTarget) {
    return { kind: 'settled', result: actionFailure('target_required') };
  }
  const daemonLocalMachineId = await resolveDaemonLocalActionMachineId(params.serverApiUrl);
  if (daemonLocalMachineId && params.machineId !== undefined && params.machineId !== daemonLocalMachineId) {
    return { kind: 'settled', result: actionFailure('target_unavailable') };
  }
  if (publicActionId.data === 'session.spawn_new') {
    // The shared spawn projection retains canonical input for every caller.
    // API admission derives placement from the stamped envelope and Home.
    let projection: ReturnType<typeof projectSessionSpawnNewApiRequest>;
    try {
      projection = projectSessionSpawnNewApiRequest(params.input);
    } catch {
      return { kind: 'settled', result: actionFailure('invalid_parameters') };
    }
    const { connectedServicesAuthIntent, ...input } = projection.input;
    const target = daemonLocalMachineId ? encryptedDaemonTarget(params.credentials, daemonLocalMachineId) : projection.target;
    if (!connectedServicesAuthIntent || connectedServicesAuthIntent.kind === 'default') return { kind: 'ready', input, target };
    try {
      const [
        { DEFAULT_AGENT_ID },
        { resolveSessionCreationAgentTarget },
        { resolveSessionSpawnConnectedServices },
        { resolveCurrentAccountAdministrationMachine },
      ] = await Promise.all([
        import('@happier-dev/agents'),
        import('@/session/creation/resolveSessionCreationAgentTarget'),
        import('@/session/creation/prepareSessionSpawnInput'),
        import('@/api/machine/resolveCurrentAccountMachineTarget'),
      ]);
      const agentId = input.agentTarget
        ? resolveSessionCreationAgentTarget(input.agentTarget)?.agentId : DEFAULT_AGENT_ID;
      if (!agentId) throw createActionExecuteFailureError(actionFailure('target_unavailable'));
      const connectedServices = await resolveSessionSpawnConnectedServices({ connectedServicesAuthIntent }, agentId, async (args) => {
        // Public inventory needs a manageable transport. The launch Machine is
        // only a preference among the requester's eligible transports.
        const inventoryMachineId = daemonLocalMachineId ?? await resolveCurrentAccountAdministrationMachine({
          token: params.credentials.token,
          serverHttpBaseUrl: params.serverApiUrl,
          preferredMachineId: projection.target.machineId,
          requiredAccessRole: 'manage',
          ...(signal ? { signal } : {}),
        });
        if (!inventoryMachineId) throw createActionExecuteFailureError(actionFailure('target_unavailable'));
        const inventoryTarget = daemonLocalMachineId ? target : { kind: 'machine' as const, machineId: inventoryMachineId };
        const result = await executePatPublicActionPlan({
          actionId: SESSION_SPAWN_CONNECTED_SERVICES_LIST_ACTION_ID_V1,
          credentials: params.credentials,
          serverApiUrl: params.serverApiUrl,
          context: undefined,
          ...(signal ? { invocationSignal: signal } : {}),
          plan: { kind: 'ready', input: args, target: inventoryTarget },
          ...(params.sdkClient ? { sdkClient: params.sdkClient } : {}),
        });
        if (!result.ok) throw createActionExecuteFailureError(result);
        return result.result ?? null;
      });
      return { kind: 'ready', input: connectedServices ? { ...input, connectedServices } : input, target };
    } catch (error) {
      return {
        kind: 'settled',
        result: {
          ok: false,
          ...normalizeActionExecutorThrownError(error, 'session.creation.preparation', signal?.aborted ? 'cancelled' : 'action_failed'),
          effectAttempted: false,
        },
      };
    }
  }
  const inputSessionId = readNonEmptyString(readRecord(params.input)?.sessionId);
  let placementInput = params.input;
  if (spec.executionPlacementForInput) {
    const admittedInput = spec.inputSchema.safeParse(params.input);
    if (!admittedInput.success) return { kind: 'settled', result: actionFailure('invalid_parameters') };
    placementInput = admittedInput.data;
  }
  const executionPlacement = resolveActionExecutionPlacementForInput(
    spec,
    placementInput,
    params.context?.actionCaller,
    params.context?.surface ?? 'cli',
  );
  const targetInput = readRecord(params.input);
  if (spec.sessionTarget && targetInput) {
    const rawTarget = readActionSessionTargetField(targetInput, spec.sessionTarget.field);
    if (rawTarget !== undefined && rawTarget !== null) {
      let target;
      try {
        target = normalizeSessionTargetV1(rawTarget);
      } catch {
        return { kind: 'settled', result: actionFailure('invalid_parameters') };
      }
      if (typeof target !== 'string') {
        // Placement reaches the admitted daemon. Only the shared Action front
        // door enumerates the selector and freezes its approval/effect targets.
        const base = readNonEmptyString(params.context?.defaultSessionId);
        const input = target.selector !== 'sessions' && !target.of && base
          ? replaceActionSessionTargetField(targetInput, spec.sessionTarget.field, { ...target, of: base })
          : params.input;
        if (daemonLocalMachineId) {
          return {
            kind: 'ready',
            input,
            target: encryptedDaemonTarget(params.credentials, daemonLocalMachineId),
          };
        }
        const machine = await resolvePatMachineTarget({
          credentials: params.credentials,
          ...(params.machineId !== undefined ? { requestedMachineId: params.machineId } : {}),
          ...(signal ? { signal } : {}),
          serverApiUrl: params.serverApiUrl,
          allowConfiguredMachineTarget: params.allowConfiguredMachineTarget,
        });
        if (!machine.ok) return { kind: 'settled', result: actionResolutionFailure(machine) };
        return { kind: 'ready', input, target: { kind: 'machine', machineId: machine.machineId } };
      }
    }
  }
  // The generic Session command resolves its positional selector before
  // invoking this adapter; first-class CLI and MCP Actions carry `sessionId`.
  // In each case the selector remains this adapter's only Session-target input
  // and is resolved to the immutable Session id before crossing the API seam.
  // MCP contextual binding can also copy the host label into `sessionId`.
  const requestedSessionId = executionPlacement === 'session'
    ? readBoundSessionId(inputSessionId ?? params.context?.defaultSessionId ?? '')
    : null;
  if (requestedSessionId) {
    const resolved = await resolvePatSessionTarget({
      credentials: params.credentials,
      idOrPrefix: requestedSessionId,
      ...(params.machineId !== undefined ? { machineId: params.machineId } : {}),
      ...(signal ? { signal } : {}),
      serverApiUrl: params.serverApiUrl,
      allowConfiguredMachineTarget: params.allowConfiguredMachineTarget,
      ...(params.sdkClient ? { sdkClient: params.sdkClient } : {}),
    });
    if (!resolved.ok) {
      return {
        kind: 'settled',
        result: actionResolutionFailure({
          code: resolved.code,
          ...(resolved.candidates ? { candidates: resolved.candidates } : {}),
        }),
      };
    }
    return {
      kind: 'ready',
      // Board authorization is revalidated at its exact Session-owned effect
      // route. Local daemon delivery does not change that authority target.
      ...(isSessionBoardActionIdV1(publicActionId.data)
        ? { target: { kind: 'session' as const, sessionId: resolved.sessionId } }
        : daemonLocalMachineId
          ? { target: encryptedDaemonTarget(params.credentials, daemonLocalMachineId) }
          : params.machineId !== undefined
            ? { target: { kind: 'machine' as const, machineId: params.machineId } }
            : { target: { kind: 'session' as const, sessionId: resolved.sessionId } }),
      input: inputSessionId || spec.contextualDefaults?.sessionId === 'current_session'
        ? withExactSessionId(params.input, resolved.sessionId)
        : params.input,
    };
  }

  if (executionPlacement === 'session') {
    return { kind: 'settled', result: actionFailure('target_required') };
  }

  if (isWorkflowRunSummaryActionIdV1(publicActionId.data) && params.machineId === undefined
    && params.context?.externalActionTarget === undefined && !inputSessionId) {
    return { kind: 'ready', input: params.input };
  }

  // Deploy from CI (plan 40 §6.8): Home names the Environment's current controller
  // through one scoped content-free read before an encrypted request seals its target.
  if (publicActionId.data === 'deployments.deploy' || publicActionId.data === 'deployments.rollback') {
    const parsed = spec.inputSchema.safeParse(params.input);
    if (!parsed.success) return { kind: 'settled', result: actionFailure('invalid_parameters') };
    const [{ resolveDeploymentEnvironmentExecutionMachineIdV1 }, { readApiTokenDeploymentController }] = await Promise.all([
      import('@happier-dev/protocol/deployments/deploymentActionsV1'),
      import('@/deployments/readApiTokenDeploymentController'),
    ]);
    const selected = await resolveDeploymentEnvironmentExecutionMachineIdV1(publicActionId.data, parsed.data, {
      ...(params.machineId !== undefined ? { explicitMachineId: params.machineId } : {}),
      readEnvironmentController: (request) => readApiTokenDeploymentController(
        { serverApiUrl: params.serverApiUrl, bearer: params.credentials.token, ...(signal ? { signal } : {}) },
        request,
      ),
    });
    if (selected.ok) return { kind: 'ready', input: params.input, target: { kind: 'machine', machineId: selected.machineId } };
    // A hosted Environment has no controller; its rollback runs on the computer chosen below.
    if (publicActionId.data === 'deployments.deploy' || selected.errorCode !== 'unsupported_action') {
      return { kind: 'settled', result: selected };
    }
  }

  if (daemonLocalMachineId) {
    if (projectTarget && projectTarget.machineId !== daemonLocalMachineId) {
      return { kind: 'settled', result: actionFailure('target_unavailable') };
    }
    const target = encryptedDaemonTarget(params.credentials, daemonLocalMachineId);
    return {
      kind: 'ready',
      input: params.input,
      ...(target
        ? { target: { ...target, ...(projectTarget ? { project: projectTarget } : {}) } }
        : projectTarget
          ? { target: { kind: 'machine', machineId: daemonLocalMachineId, project: projectTarget } }
          : {}),
    };
  }

  // The admitted operand names its Machine through the one selector owner, as
  // --machine-id does; Home's Machine admission then decides that Machine.
  const operand = params.machineId === undefined
    ? (await import('@/daemon/externalActions/reconcileExternalActionTarget')).resolveExternalActionMachineTarget({
        actionId: publicActionId.data,
        rawInput: params.input,
        ...(params.context ? { context: params.context } : {}),
      })
    : null;
  if (
    executionPlacement === 'account'
    && !inputSessionId && !params.context?.externalActionTarget
    && operand?.kind === 'rejected' && !operand.execution.ok && operand.execution.errorCode === 'target_required'
    && (spec.safetyForInput?.(placementInput) ?? spec.safety) === 'safe'
    && resolveCliApiTokenForSdk(params.credentials.token) === params.credentials.token
    && (
      (spec.serverTransport?.method === 'GET' && spec.sideEffectClass === 'read')
      || (await import('@happier-dev/protocol/actions/homeDomainActionFamily')).isHomeClearInputActionSpecV1(spec)
    )
  ) {
    // Home admits unaddressed bearer reads and clear-input Actions. Protected
    // SDK calls still need their existing target to bind the encrypted request.
    return { kind: 'ready', input: params.input };
  }
  const requestedMachineId = params.machineId ?? (operand?.kind === 'ready' ? operand.machineId : undefined);
  const target = await resolvePatMachineTarget({
    credentials: params.credentials,
    ...(requestedMachineId !== undefined ? { requestedMachineId } : {}),
    ...(signal ? { signal } : {}),
    serverApiUrl: params.serverApiUrl,
    allowConfiguredMachineTarget: params.allowConfiguredMachineTarget,
  });
  if (!target.ok) return { kind: 'settled', result: actionResolutionFailure(target) };
  if (projectTarget && projectTarget.machineId !== target.machineId) {
    return { kind: 'settled', result: actionFailure('target_unavailable') };
  }
  return {
    kind: 'ready',
    target: { kind: 'machine', machineId: target.machineId, ...(projectTarget ? { project: projectTarget } : {}) },
    input: params.input,
  };
}

// Target selection is already settled in the resolved plan; this executor only
// dispatches it, so it never re-reads the configured-machine allowance.
export async function executePatPublicActionPlan(params: Readonly<{
  actionId: string;
  credentials: StoredCredentials;
  plan: PatReadyActionTransportPlan;
  context: ActionExecutorContext | undefined;
  invocationSignal?: AbortSignal;
  serverApiUrl: string;
  sdkClient?: PatSdkClientHandle;
}>): Promise<ActionExecuteResult> {
  const publicActionId = PublicActionIdSchema.parse(params.actionId);
  const signal = combineSignals(params.invocationSignal, params.context?.signal);
  const sdk = await import('@happier-dev/sdk');
  const client = params.sdkClient
    ? await params.sdkClient.acquire(sdk)
    : sdk.connect({
        endpoint: params.serverApiUrl,
        token: resolveCliApiTokenForSdk(params.credentials.token),
      });
  try {
    // `createCliActionExecutor` accepts unknown because it is the canonical
    // Action owner. The daemon ingress validates the public input schema.
    const result = await client.actions.execute(
      publicActionId,
      params.plan.input as PublicActionInputById[typeof publicActionId],
      {
        ...(params.plan.target ? { target: params.plan.target } : {}),
        ...(params.context?.surface === 'mcp' ? { surface: params.context.surface } : {}),
        ...(params.context?.actionRequestId ? { requestId: params.context.actionRequestId } : {}),
        ...(signal ? { signal } : {}),
      },
    );
    return { ok: true, result };
  } catch (error) {
    if (error instanceof sdk.HappierActionError) {
      return parseActionExecuteFailure(error.cause) ?? {
        ok: false,
        errorCode: error.code,
        error: error.message,
        ...(error.requestId === undefined ? {} : { requestId: error.requestId }),
        ...(error.details === undefined ? {} : { details: error.details }),
      };
    }
    // Home's typed refusal (such as target_not_local) passes through unchanged;
    // only a codeless transport failure stays a thrown reachability error.
    if (error instanceof sdk.HappierTransportError && error.code) {
      const credentialRefusal = error.code === 'credential_scope_denied'
        ? readActionCredentialScopeDeniedHttpFailureV1(error.status ?? 0, error.details) : null;
      if (credentialRefusal) return credentialRefusal;
      return {
        ...actionFailure(error.code),
        // The SDK pairs these codes with the sentence a person should read.
        ...(error.code === 're_link_required' || error.code === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED ? { error: error.message } : {}),
        ...(error.requestId === undefined ? {} : { requestId: error.requestId }),
        ...(error.details === undefined ? {} : { details: error.details }),
        ...(error.failureCause === undefined ? {} : { failureCause: error.failureCause }),
      };
    }
    throw error;
  } finally {
    if (!params.sdkClient) {
      await client.close();
    }
  }
}

export async function executePatPublicAction(params: Readonly<{
  actionId: string;
  credentials: StoredCredentials;
  input: unknown;
  context: ActionExecutorContext | undefined;
  machineId?: string;
  invocationSignal?: AbortSignal;
  serverId: string;
  serverIdentityId?: string;
  serverApiUrl: string;
  allowConfiguredMachineTarget: boolean;
  sdkClient?: PatSdkClientHandle;
}>): Promise<ActionExecuteResult> {
  const plan = await resolvePatActionTransportPlan(params);
  if (plan.kind === 'settled') return plan.result;
  return await executePatPublicActionPlan({
    actionId: params.actionId,
    credentials: params.credentials,
    plan,
    context: params.context,
    ...(params.invocationSignal ? { invocationSignal: params.invocationSignal } : {}),
    serverApiUrl: params.serverApiUrl,
    ...(params.sdkClient ? { sdkClient: params.sdkClient } : {}),
  });
}

/**
 * Canonical PAT Action executor for standalone MCP servers. Shares the exact
 * PAT planning, authorization, and dispatch owner above while keeping one
 * `@happier-dev/sdk` client alive for the lifetime of the server.
 */
export function createPatPublicActionMcpExecutor(params: Readonly<{
  credentials: StoredCredentials;
  actionsSettingsProvider: RuntimeActionSettingsProvider;
  serverId: string;
  serverApiUrl: string;
  machineId?: string;
  serverIdentityId?: string;
}>): Readonly<{
  execute: (actionId: ActionId, input: unknown, context?: ActionExecutorContext) => Promise<ActionExecuteResult>;
  close: () => Promise<void>;
}> {
  const sdkClient = createReusablePatSdkClient({
    credentials: params.credentials,
    serverApiUrl: params.serverApiUrl,
  });

  const executeSingle = async (
    actionId: ActionId,
    input: unknown,
    context?: ActionExecutorContext,
  ): Promise<ActionExecuteResult> => {
    // A standalone PAT host without an admitted Session corpus needs a keyed client to list Sessions.
    if (resolveActionSessionListAccessFailure(actionId, context)) return actionFailure('client_required');
    if (context?.signal?.aborted) return actionFailure('cancelled');
    if (actionId === 'approval.request.decide') {
      const selection = selectApprovalReplayCredentials(
        params.credentials,
        params.credentials,
        context?.runtimeAccountId,
      );
      if (!selection.ok) return selection;
    }
    if (
      actionId === 'machines.managed.acquire'
      && !context?.externalActionExecutionAuthorization
      && context?.surface !== 'rpc'
    ) {
      const preferenceFailure = resolveActionOriginationPreferenceFailureV1(actionId, {
        managedMachineCreationEnabled: params.actionsSettingsProvider.getAccountSettings?.()?.managedMachineCreationEnabled,
      });
      if (preferenceFailure) return preferenceFailure;
    }
    return await executePatPublicAction({
      actionId,
      credentials: params.credentials,
      input,
      context,
      ...(params.machineId !== undefined ? { machineId: params.machineId } : {}),
      serverId: params.serverId,
      ...(params.serverIdentityId ? { serverIdentityId: params.serverIdentityId } : {}),
      serverApiUrl: params.serverApiUrl,
      allowConfiguredMachineTarget: false,
      sdkClient,
    });
  };

  return {
    execute: (actionId, input, context) => {
      const action = parseQualifiedPluginActionId(actionId);
      return action
        ? executeSingle(ACTION_INVOKE_ACTION_ID_V1, { action, input }, context)
        : executeSingle(actionId, input, context);
    },
    close: sdkClient.close,
  };
}
