import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

import chalk from 'chalk';

import type { ActionExecuteResult, ActionId, ArtifactPublicLinkIssuedV1 } from '@happier-dev/protocol';
import { WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ARTIFACT_PUBLIC_LINK_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/artifacts/artifactActionIdsV1';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { resolveActionExecutionPlacementForInput } from '@happier-dev/protocol/actions/actionSpecsAsync';
import { readMissingActionSecretInputPaths } from '@happier-dev/protocol/actions/actionInputHintsRuntime';
import { isManagedWorkspaceRefV2, type WorkspaceAddressV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import {
  isWorkspacePathWithinRootV1,
  normalizeWorkspaceRootPathV1,
  resolveWorkspaceSubpathV1,
  workspaceAddressFromRefV1,
} from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import type { z } from 'zod/mini';
import { argvBeforeOptionTerminator } from '@/cli/commands/shared/argvFlags';

import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readActiveMachineId, readRegisteredMachineId } from '@/daemon/machineIdentity/machineRegistrationStore';
import { printJsonEnvelope, writeJsonStdout, writeLineAndWaitForStdout } from '@/cli/output/jsonEnvelope';
import type { executeSessionMcpAction } from '@/cli/commands/toolsSessionMcp';
import { hasSessionMcpContext } from '@/mcp/runtime/sessionMcpLocalContext';
import { projectCliActionFailure } from '@/cli/commands/session/shared/projectCliActionFailure';
import { isApprovalRequestCreatedResult, tryHandleApprovalRequestCreated } from '@/cli/commands/session/shared/tryHandleApprovalRequestCreated';
import { configuration } from '@/configuration';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { NOT_AUTHENTICATED_MESSAGE } from '@/api/client/httpStatusError';
import {
  readStoredCredentials,
  readStoredCredentialsForServerId,
  type StoredCredentials,
} from '@/persistence';
import { describeNoActiveHome, getServerProfile, resolveServerProfileHomeIdentityId, type ServerProfile } from '@/server/serverProfiles';
import type { ServerFeaturesSnapshotStore } from '@/features/serverFeaturesSnapshotStore';
import type { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';

import type { CompiledActionCliCommand } from './compileSingleCommand';
import { isWorkflowActionCliCommand, readActionCliExecutionTarget } from './executionTarget';
import {
  actionCliEnvelopeKind,
  loadActionCliPresentation,
  type ActionCliFailure,
  type ActionCliPresentationContext,
} from './commandPresentation';
import {
  actionCliCommandInputArgv,
  composeActionCliInput,
  requiresTopLevelStringField,
  type ActionCliParseSuccess,
} from './parseCommandInput';
import {
  ACTION_CLI_SERVER_ID_FLAG,
  readActionCliServerId,
  resolveActionCliCredentialTarget,
  type ActionCliFixedServerTarget,
} from './actionServerTarget';
import {
  needsSavedSecretsInputPreparation,
  selectSavedSecretsTypedSchema,
  prepareSavedSecretsCliInput,
  SavedSecretsInputFailure,
  SavedSecretsInputReadApproval,
} from './adapters/savedSecretsInput';
import {
  commandTransportValueFlags,
  hasFlagBeforeTerminator,
  readTransportMachineId,
} from './executeCommand';
import { ACTION_CLI_YES_FLAG, sessionPlacementRefusal, takesYesFlag } from './flags';
import { answersOwnTerminalQuestion, readApprovalTargetName } from './ownTerminalAnswer';

type Executor = Pick<
  ReturnType<typeof createCliActionExecutorFromCredentials>,
  'execute' | 'resolveSessionTarget'
>;
type ExecutorParams = Parameters<typeof createCliActionExecutorFromCredentials>[0];

export type ActionCliWorkspaceResolutionResult =
  | Readonly<{ ok: true; workspace: WorkspaceAddressV1 }>
  | Readonly<{ ok: false; errorCode: string; errorMessage: string }>;

export type ActionCliExecutionDeps = Readonly<{
  readCredentialsFn: () => Promise<StoredCredentials | null>;
  readCredentialsForServerIdFn: (serverId: string) => Promise<StoredCredentials | null>;
  getServerProfileFn: (serverId: string) => Promise<ServerProfile>;
  createServerFeaturesSnapshotStoreFn?: (params: Readonly<{
    serverUrl: string;
    token: string;
  }>) => ServerFeaturesSnapshotStore;
  createExecutorFn: (params: ExecutorParams) => Executor | Promise<Executor>;
  resolveWorkspaceForCwdFn: (params: Readonly<{
    cwd: string;
    credentials: StoredCredentials;
    serverId: string;
    serverIdentityId?: string;
    serverApiUrl?: string;
    machineId?: string | null;
    signal?: AbortSignal;
  }>) => Promise<ActionCliWorkspaceResolutionResult>;
  executeSessionMcpActionFn: typeof executeSessionMcpAction;
  hasSessionMcpContextFn: typeof hasSessionMcpContext;
  getCwdFn: () => string;
}>;

const PLACEHOLDER_CONTEXTUAL_WORKSPACE: WorkspaceAddressV1 = Object.freeze({
  serverId: 'pending',
  workspaceId: 'pending',
  machineId: 'pending',
  rootPath: '/',
});

export async function resolveDefaultCliWorkspaceForCwd(params: Readonly<{
  cwd: string;
  credentials: StoredCredentials;
  serverId: string;
  serverIdentityId?: string;
  serverApiUrl?: string;
  machineId?: string | null;
  signal?: AbortSignal;
}>): Promise<ActionCliWorkspaceResolutionResult> {
  const accountId = readAccountIdFromToken(params.credentials.token);
  const localMachineId = await readRegisteredMachineId(params.serverId, accountId)
    ?? await readActiveMachineId();
  const requestedMachineId = params.machineId?.trim() || null;
  if (requestedMachineId && requestedMachineId !== localMachineId) {
    return {
      ok: false,
      errorCode: 'invalid_arguments',
      errorMessage: 'Cannot infer a project checkout from the current directory when --machine-id targets a different machine. Pass --workspace-json explicitly.',
    };
  }
  const resolvedMachineId = localMachineId;
  if (!resolvedMachineId) {
    return {
      ok: false,
      errorCode: 'invalid_arguments',
      errorMessage: 'No registered machine found for the current directory. Pass --workspace-json or run inside a registered project checkout.',
    };
  }
  const homeId = params.serverIdentityId ?? await resolveServerProfileHomeIdentityId(params.serverId) ?? params.serverId;
  const serverHttpBaseUrl = params.serverApiUrl ?? resolveServerHttpBaseUrl();
  const { readProjectAccountRows } = await import('@/workspaces/projectAccountRows');
  const rows = await runWithServerHttpBaseUrl(serverHttpBaseUrl, () => readProjectAccountRows({
    credentials: params.credentials,
    serverId: homeId,
    ...(params.signal ? { signal: params.signal } : {}),
    selection: { kinds: ['workspace-ref'], serverId: homeId },
  }));
  const matching = rows.workspaceRefs.filter((ref) => (
    !isManagedWorkspaceRefV2(ref)
    && ref.machineId === resolvedMachineId
    && isWorkspacePathWithinRootV1(params.cwd, ref.rootPath)
  ));
  if (matching.length === 0) {
    return {
      ok: false,
      errorCode: 'invalid_arguments',
      errorMessage: 'No registered project checkout found for the current directory. Pass --workspace-json or run inside a registered project checkout.',
    };
  }
  const ranked = matching
    .map((ref) => ({ ref, depth: normalizeWorkspaceRootPathV1(ref.rootPath)?.length ?? 0 }))
    .sort((left, right) => right.depth - left.depth);
  if (ranked.length > 1 && ranked[0]!.depth === ranked[1]!.depth) {
    return {
      ok: false,
      errorCode: 'invalid_arguments',
      errorMessage: 'Multiple registered project checkouts match the current directory. Pass --workspace-json to select one.',
    };
  }
  return { ok: true, workspace: workspaceAddressFromRefV1(ranked[0]!.ref) };
}

const DEFAULT_DEPS: ActionCliExecutionDeps = {
  readCredentialsFn: readStoredCredentials,
  readCredentialsForServerIdFn: readStoredCredentialsForServerId,
  getServerProfileFn: getServerProfile,
  createExecutorFn: async (params) => (
    await import('@/session/actions/createCliActionExecutorFromCredentials')
  ).createCliActionExecutorFromCredentials(params),
  resolveWorkspaceForCwdFn: resolveDefaultCliWorkspaceForCwd,
  executeSessionMcpActionFn: async (...args) => (
    await import('@/cli/commands/toolsSessionMcp')
  ).executeSessionMcpAction(...args),
  hasSessionMcpContextFn: hasSessionMcpContext,
  getCwdFn: () => process.cwd(),
};

function requestSignalForCommand(
  command: CompiledActionCliCommand,
  callerSignal: AbortSignal | undefined,
): AbortSignal | undefined {
  if (command.requestTimeout !== 'session_control') return callerSignal;
  const deadline = AbortSignal.timeout(configuration.sessionControlHttpTimeoutMs);
  return callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
}

/** The command's own deadline ended the wait: say so, not that it was cancelled or failed for no known reason. */
const REQUEST_TIMEOUT_FAILURE = Object.freeze({ ok: false as const, errorCode: 'timeout',
  error: 'The Home did not answer in time. Try again.' });

function requestTimedOut(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true && signal.reason instanceof Error && signal.reason.name === 'TimeoutError';
}

async function reportFailure(params: Readonly<{
  actionId?: string;
  json: boolean;
  kind: string;
  failure: ActionCliFailure;
  extraFields: Readonly<Record<string, unknown>> | null;
  humanSuffix: string | null;
  unexpected: boolean;
  help: string | null;
}>): Promise<void> {
  if (params.json) {
    await printJsonEnvelope(
      {
        ok: false,
        kind: params.kind,
        ...(params.failure.automationNotices ? { automationNotices: params.failure.automationNotices } : {}),
        error: {
          ...(params.extraFields ?? {}),
          ...projectCliActionFailure(params.failure, undefined, { actionId: params.actionId }),
        },
      },
      { exitCode: params.unexpected ? 2 : 1 },
    );
    return;
  }
  const { formatCliActionFailureText } = await import('@/cli/commands/session/shared/normalizeActionExecuteResult');
  console.error(chalk.red('Error:'), formatCliActionFailureText(undefined, params.failure, { actionId: params.actionId, suffix: params.humanSuffix }));
  if (params.failure.candidates?.length) {
    console.error(`Candidates: ${params.failure.candidates.join(', ')}`);
  }
  if (params.help) console.error(params.help);
  process.exitCode = params.unexpected ? 2 : 1;
}

export async function runParsedActionCliCommand(params: Readonly<{
  command: CompiledActionCliCommand;
  argv: readonly string[];
  json: boolean;
  parsed: ActionCliParseSuccess;
  getHelp: () => string;
  signal?: AbortSignal;
  deps?: Partial<ActionCliExecutionDeps>;
  consumeSuccess?: (payload: unknown) => boolean | Promise<boolean>;
  agentBridgeSessionId?: string;
  confirmedByPerson?: boolean;
}>): Promise<void> {
  const { command, json, parsed, getHelp } = params;
  const isArtifactPublicLinkCreate = command.actionId === ARTIFACT_PUBLIC_LINK_CREATE_ACTION_ID_V1;
  const presentation = await loadActionCliPresentation(command.actionId);
  const kind = presentation?.envelopeKind?.(command) ?? actionCliEnvelopeKind(command.path);

  const deps: ActionCliExecutionDeps = { ...DEFAULT_DEPS, ...params.deps };
  const invocationId = randomUUID();
  const prepareSavedInput = needsSavedSecretsInputPreparation(command.actionId);
  const workspaceContextualDefault = command.spec.contextualDefaults?.workspace ?? null;
  const workspaceSuppliedInInput = (parsed.canonicalBase !== null && Object.prototype.hasOwnProperty.call(parsed.canonicalBase, 'workspace'))
    || Object.prototype.hasOwnProperty.call(parsed.callerOverlay, 'workspace');
  const needsContextualWorkspaceResolution = workspaceContextualDefault !== null && !workspaceSuppliedInInput;
  const cwdSuppliedInInput = (parsed.canonicalBase !== null && Object.prototype.hasOwnProperty.call(parsed.canonicalBase, 'cwd'))
    || Object.prototype.hasOwnProperty.call(parsed.callerOverlay, 'cwd');
  const shouldDefaultComputeExecCwd = needsContextualWorkspaceResolution
    && command.actionId === 'projects.compute.exec'
    && !cwdSuppliedInInput;
  const effectiveParsed = shouldDefaultComputeExecCwd
    ? { ...parsed, callerOverlay: Object.freeze({ ...parsed.callerOverlay, cwd: deps.getCwdFn() }) }
    : parsed;
  const workspaceBinding = needsContextualWorkspaceResolution
    ? await import('@/agent/tools/happierTools/actionToolContext')
    : null;
  const isSessionMcp = params.agentBridgeSessionId !== undefined || deps.hasSessionMcpContextFn();
  const linkJson = isArtifactPublicLinkCreate && json && !isSessionMcp;
  const serverIdSuppliedInInput = (parsed.canonicalBase !== null && Object.prototype.hasOwnProperty.call(parsed.canonicalBase, 'serverId'))
    || Object.prototype.hasOwnProperty.call(parsed.callerOverlay, 'serverId');
  const needsTransportServerIdBinding = !isSessionMcp
    && command.acceptsServerId
    && !serverIdSuppliedInInput
    && requiresTopLevelStringField(command.spec.inputSchema, 'serverId')
    && (!command.spec.cli?.inputSchema || requiresTopLevelStringField(command.callerSchema, 'serverId'));
  const basePreTransportCanonicalSchema = selectSavedSecretsTypedSchema({ actionId: command.actionId, parsed,
    inputSchema: command.spec.inputSchema, callerSchema: command.callerSchema })
    ?? (workspaceBinding
      ? workspaceBinding.projectSessionBoundActionToolInputSchema({
          actionId: command.actionId,
          inputSchema: command.spec.inputSchema,
          contextualDefaults: command.spec.contextualDefaults,
          context: { defaultSessionWorkspace: PLACEHOLDER_CONTEXTUAL_WORKSPACE },
        }) as z.ZodMiniType
      : command.spec.inputSchema);
  const composed = composeActionCliInput({
    parsed: effectiveParsed,
    canonicalSchema: basePreTransportCanonicalSchema,
    wholeInputSchema: command.wholeInputSchema,
    callerSchema: command.callerSchema,
    deferServerId: needsTransportServerIdBinding,
    bindInput: command.spec.cli?.bindInput,
    secretInput: command.spec,
    context: {
      actionId: command.actionId,
      invocationId,
      commandPath: command.path,
      output: json ? 'json' : 'human',
    },
  });
  if (!composed.ok) {
    await reportFailure({
      json,
      kind,
      failure: { errorCode: composed.code, errorMessage: composed.message,
        ...(composed.details === undefined ? {} : { details: composed.details }) },
      extraFields: null,
      humanSuffix: null,
      unexpected: false,
      help: json ? null : getHelp(),
    });
    return;
  }
  let input = composed.input;
  const prepareInput = prepareSavedInput || readMissingActionSecretInputPaths(command.spec, input).length > 0;
  const callerInput = composed.callerInput;
  let context: ActionCliPresentationContext = { command, json, input, callerInput };

  let result: ActionExecuteResult;
  let bridgeSessionId = params.agentBridgeSessionId;
  type FollowUpExecuteFn = (actionId: ActionId, actionInput: unknown, signal?: AbortSignal) => Promise<ActionExecuteResult>;
  let followUpExecute: FollowUpExecuteFn | null = null;
  let followUpUseSharedTransport = false;
  let resolvedOperationServerId: string | undefined;
  if (isSessionMcp) {
    const inputArgv = actionCliCommandInputArgv(command, params.argv);
    const placementFlag = commandTransportValueFlags(command).find(flag => hasFlagBeforeTerminator(inputArgv, new Set([flag])));
    if (placementFlag) {
      await reportFailure({ json, kind, failure: { errorCode: 'invalid_arguments',
        errorMessage: sessionPlacementRefusal(placementFlag) },
        extraFields: null, humanSuffix: null, unexpected: false, help: null });
      return;
    }
    // This argument records provenance only. The admitted MCP endpoint owns
    // Session authority; neither it nor Action input is resolved via an Account.
    const observation = command.binding.observation ? new AbortController() : null;
    const onInterrupt = () => observation?.abort();
    if (observation) process.on('SIGINT', onInterrupt);
    const callerSignal = observation
      ? params.signal ? AbortSignal.any([params.signal, observation.signal]) : observation.signal
      : params.signal;
    const requestSignal = requestSignalForCommand(command, callerSignal);
    const execute = (actionId: Parameters<typeof prepareSavedSecretsCliInput>[0]['actionId'], actionInput: unknown) =>
      deps.executeSessionMcpActionFn(actionId, actionInput, { ...(requestSignal ? { signal: requestSignal } : {}) });
    followUpExecute = (actionId, actionInput, signal) =>
      deps.executeSessionMcpActionFn(actionId, actionInput, { ...(signal ? { signal } : {}) });
    try {
      if (prepareInput) {
        input = await prepareSavedSecretsCliInput({ actionId: command.actionId, input, signal: requestSignal,
          secretInput: command.spec, execute, sessionContext: true });
        const validated = basePreTransportCanonicalSchema.safeParse(input);
        if (!validated.success) throw new SavedSecretsInputFailure({ errorCode: 'invalid_arguments', errorMessage: 'Invalid prepared Action input.' });
        input = validated.data as Readonly<Record<string, unknown>>;
        context = { command, json, input, callerInput };
      }
      result = await execute(command.actionId, input);
    } catch (error) {
      if (error instanceof SavedSecretsInputReadApproval) {
        await tryHandleApprovalRequestCreated({ envelopeKind: kind, json, result: error.result });
        return;
      }
      if (error instanceof SavedSecretsInputFailure) {
        await reportFailure({ json, kind, failure: error.failure, extraFields: null, humanSuffix: null,
          unexpected: false, help: null });
        return;
      }
      const { normalizeCliActionThrownError } = await import('@/cli/commands/session/shared/normalizeActionExecuteResult');
      const mapped = normalizeCliActionThrownError(error);
      await reportFailure({ json, kind, failure: mapped.failure,
        extraFields: null, humanSuffix: null, unexpected: mapped.unexpected, help: null });
      return;
    } finally { if (observation) process.removeListener('SIGINT', onInterrupt); }
  } else {
  let credentials: StoredCredentials | null;
  let fixedServer: ActionCliFixedServerTarget | null = null;
  let serverIdentityId: string | undefined;
  let machineId: string | null;
  let executionTarget: ReturnType<typeof readActionCliExecutionTarget>;
  try {
    machineId = readTransportMachineId(command, params.argv);
    executionTarget = readActionCliExecutionTarget(
      command.transportProjectTargetFlags.length ? params.argv : [], machineId,
    );
    const requestedServerId = readActionCliServerId(params.argv, command.acceptsServerId);
    if (command.requiresServerId && requestedServerId === null) {
      throw Object.assign(
        new Error(`Option ${ACTION_CLI_SERVER_ID_FLAG} is required for this Home-scoped command.`),
        { code: 'invalid_arguments' },
      );
    }
    ({ credentials, fixedServer, serverIdentityId } = await resolveActionCliCredentialTarget({
      requestedServerId,
      requireServerIdentityId: command.requiresServerId,
      signal: params.signal,
      deps,
    }));
  } catch (error) {
    const { normalizeCliActionThrownError } = await import('@/cli/commands/session/shared/normalizeActionExecuteResult');
    const mapped = normalizeCliActionThrownError(error);
    await reportFailure({
      json,
      kind,
      failure: mapped.failure,
      extraFields: null,
      humanSuffix: null,
      unexpected: mapped.unexpected,
      help: mapped.failure.errorCode === 'invalid_arguments' && !json ? getHelp() : null,
    });
    return;
  }
  if (!credentials) {
    await reportFailure({
      json,
      kind,
      failure: {
        errorCode: 'not_authenticated',
        errorMessage: configuration.serverUrl
          ? NOT_AUTHENTICATED_MESSAGE
          : await describeNoActiveHome(),
      },
      extraFields: presentation?.failureFields?.({ errorCode: 'not_authenticated' }, context) ?? null,
      humanSuffix: null,
      unexpected: false,
      help: null,
    });
    return;
  }

  if (needsTransportServerIdBinding) {
    const resolvedServerId = serverIdentityId ?? fixedServer?.serverId ?? configuration.activeServerId;
    const boundServerInput = { ...input, serverId: resolvedServerId };
    if (prepareInput) {
      input = Object.freeze(boundServerInput);
    } else {
      const validated = basePreTransportCanonicalSchema.safeParse(boundServerInput);
      if (!validated.success) {
        await reportFailure({
          json,
          kind,
          failure: { errorCode: 'invalid_arguments', errorMessage: 'Invalid Action input after resolving Home serverId.' },
          extraFields: null,
          humanSuffix: null,
          unexpected: false,
          help: null,
        });
        return;
      }
      input = Object.freeze(validated.data as Record<string, unknown>);
    }
    context = { command, json, input, callerInput };
  }

  const observation = command.binding.observation ? new AbortController() : null;
  const onInterrupt = () => observation?.abort();
  if (observation) process.on('SIGINT', onInterrupt);
  const callerSignal = observation
    ? params.signal ? AbortSignal.any([params.signal, observation.signal]) : observation.signal
    : params.signal;
  const requestSignal = requestSignalForCommand(command, callerSignal);
  try {
    const createServerFeaturesSnapshotStore = deps.createServerFeaturesSnapshotStoreFn
      ?? (await import('@/features/serverFeaturesSnapshotStore')).createServerUrlServerFeaturesSnapshotStore;
    const serverFeaturesStore = createServerFeaturesSnapshotStore({
      serverUrl: fixedServer?.serverApiUrl ?? resolveServerHttpBaseUrl(),
      token: credentials.token,
    });
    let serverFeaturesSnapshotPromise: ReturnType<ServerFeaturesSnapshotStore['refresh']> | null = null;
    const resolveServerFeaturesSnapshot = () => {
      serverFeaturesSnapshotPromise ??= serverFeaturesStore.refresh();
      return serverFeaturesSnapshotPromise;
    };
    const { createCliActionApprovalPresenter } = await import('./createCliActionApprovalPresenter');
    const terminal = isArtifactPublicLinkCreate && !json && !isSessionMcp ? await import('@/terminal/prompts/promptInput') : null;
    const typedYes = takesYesFlag(command)
      && argvBeforeOptionTerminator(actionCliCommandInputArgv(command, params.argv)).includes(ACTION_CLI_YES_FLAG);
    const isWorkflowStart = command.actionId === WORKFLOW_RUN_START_ACTION_ID_V1;
    const answersHere = answersOwnTerminalQuestion(command.spec, credentials.token);
    const approve = isWorkflowStart ? typedYes : params.confirmedByPerson === true || answersHere && typedYes;
    const { isInteractiveTerminal } = await import('@/terminal/prompts/promptInput');
    const executorOptions = {
      credentials,
      shareAccountEncryptionModeCache: true,
      ...(answersHere && !approve && !isInteractiveTerminal() ? { refuseUnansweredAsk: true as const } : {}),
      ...(!linkJson ? { onApprovalRequested: createCliActionApprovalPresenter({
        actionId: command.actionId,
        json,
        envelopeKind: kind,
        credentialToken: credentials.token,
        approve,
        getInput: () => input,
        readTargetName: async (reference): Promise<string | undefined> => await readApprovalTargetName(reference, async (actionId, listInput) => {
          const options = { ...executorOptions, onApprovalRequested: undefined, refuseUnansweredAsk: true as const };
          return await (await deps.createExecutorFn(fixedServer ? { ...options, ...fixedServer } : options))
            .execute(actionId, listInput, { surface: 'cli', actionRequestId: randomUUID(),
              ...(fixedServer ? { serverId: fixedServer.serverId } : {}), ...(serverIdentityId ? { serverIdentityId } : {}) });
        }),
      }) } : {}),
      ...(terminal?.isInteractiveTerminal() ? {
        // The prompt can use /dev/tty with redirected stdout on POSIX. Keep the link on that terminal.
        onPublicLinkIssued: ({ url }: ArtifactPublicLinkIssuedV1) => process.stdout.isTTY
          ? writeLineAndWaitForStdout(url) : writeFile('/dev/tty', `${url}\n`),
      } : {}),
      ...(serverIdentityId ? { serverIdentityId } : {}),
      readCredentials: fixedServer
        ? () => deps.readCredentialsForServerIdFn(fixedServer.serverId)
        : deps.readCredentialsFn,
      resolveServerFeaturesSnapshot,
      ...(machineId !== null ? { machineId } : {}),
      // Workflow admission needs the daemon's executable registry; mounted
      // client Actions and discovery use that same external ingress. The CLI
      // compiler projects commands without becoming another runtime owner.
      ...(command.actionId === 'action.spec.search'
        || command.actionId === 'action.spec.get'
        || isWorkflowActionCliCommand(command.actionId)
        || resolveActionExecutionPlacementForInput(command.spec, input, undefined, params.agentBridgeSessionId ? 'agent' : 'cli') === 'client'
        ? { externalActionClient: true as const }
        : {}),
    };
    if (workspaceBinding) {
      const resolvedWorkspace = await deps.resolveWorkspaceForCwdFn({
        cwd: deps.getCwdFn(),
        credentials,
        serverId: fixedServer?.serverId ?? configuration.activeServerId,
        ...(serverIdentityId ? { serverIdentityId } : {}),
        ...(fixedServer?.serverApiUrl ? { serverApiUrl: fixedServer.serverApiUrl } : {}),
        ...(machineId !== null ? { machineId } : {}),
        ...(requestSignal ? { signal: requestSignal } : {}),
      });
      if (!resolvedWorkspace.ok) {
        await reportFailure({
          json,
          kind,
          failure: { errorCode: resolvedWorkspace.errorCode, errorMessage: resolvedWorkspace.errorMessage },
          extraFields: null,
          humanSuffix: null,
          unexpected: false,
          help: null,
        });
        return;
      }
      let boundInput = workspaceBinding.bindContextualActionToolInput({
        actionId: command.actionId,
        input,
        contextualDefaults: command.spec.contextualDefaults,
        context: { defaultSessionWorkspace: resolvedWorkspace.workspace },
      });
      if (
        command.actionId === 'projects.compute.exec'
        && boundInput && typeof boundInput === 'object' && !Array.isArray(boundInput)
      ) {
        const record = boundInput as Readonly<Record<string, unknown>>;
        if (typeof record.cwd === 'string') {
          const resolvedCwd = resolveWorkspaceSubpathV1(resolvedWorkspace.workspace.rootPath, record.cwd);
          if (!resolvedCwd.ok) {
            await reportFailure({
              json,
              kind,
              failure: {
                errorCode: resolvedCwd.reason === 'outside_root' ? 'outside_root' : 'invalid_arguments',
                errorMessage: 'Working directory must stay within the workspace root.',
              },
              extraFields: null,
              humanSuffix: null,
              unexpected: false,
              help: null,
            });
            return;
          }
          boundInput = { ...record, cwd: resolvedCwd.path };
        }
      }
      const validated = command.spec.inputSchema.safeParse(boundInput);
      if (!validated.success) {
        await reportFailure({
          json,
          kind,
          failure: { errorCode: 'invalid_arguments', errorMessage: 'Invalid Action input after resolving workspace.' },
          extraFields: null,
          humanSuffix: null,
          unexpected: false,
          help: null,
        });
        return;
      }
      input = Object.freeze(validated.data as Record<string, unknown>);
      context = { command, json, input, callerInput };
    }
    const executor = await deps.createExecutorFn(fixedServer
      ? { ...executorOptions, ...fixedServer }
      : executorOptions);
    resolvedOperationServerId = serverIdentityId ?? fixedServer?.serverId ?? configuration.activeServerId;
    followUpUseSharedTransport = true;
    followUpExecute = (actionId, actionInput, signal) => executor.execute(actionId, actionInput, {
      surface: bridgeSessionId ? 'agent' : 'cli',
      actionRequestId: randomUUID(),
      defaultSessionId: bridgeSessionId ?? (typeof input.sessionId === 'string' ? input.sessionId : null),
      ...(signal ? { signal } : {}),
      ...(fixedServer ? { serverId: fixedServer.serverId } : {}),
      ...(serverIdentityId ? { serverIdentityId } : {}),
    });
    // Friendly Session commands accept ids, tags and unambiguous prefixes. Do
    // that resolution once at the CLI transport boundary so execution and the
    // typed presenter both receive the immutable Session id. The Action binder
    // stays pure and cannot accidentally become another Session resolver.
    if (typeof input.sessionId === 'string') {
      const resolved = await executor.resolveSessionTarget(input.sessionId);
      if (!resolved.ok) {
        await reportFailure({
          json,
          kind,
          failure: {
            errorCode: resolved.code,
            ...(resolved.candidates ? { candidates: resolved.candidates } : {}),
          },
          extraFields: null,
          humanSuffix: null,
          unexpected: false,
          help: null,
        });
        return;
      }
      input = Object.freeze({ ...input, sessionId: resolved.sessionId });
      context = { command, json, input, callerInput };
    }
    if (params.agentBridgeSessionId) {
      const resolved = await executor.resolveSessionTarget(params.agentBridgeSessionId);
      if (!resolved.ok) throw Object.assign(new Error(resolved.code), { code: resolved.code });
      bridgeSessionId = resolved.sessionId;
    }
    if (prepareInput) {
      input = await prepareSavedSecretsCliInput({ actionId: command.actionId, input, signal: requestSignal,
        secretInput: command.spec,
        execute: (actionId, readInput) => executor.execute(actionId, readInput, {
          surface: bridgeSessionId ? 'agent' : 'cli', actionRequestId: randomUUID(),
          defaultSessionId: bridgeSessionId ?? null,
          ...(requestSignal ? { signal: requestSignal } : {}),
          ...(fixedServer ? { serverId: fixedServer.serverId } : {}),
          ...(serverIdentityId ? { serverIdentityId } : {}),
        }),
      });
      const validated = command.spec.inputSchema.safeParse(input);
      if (!validated.success) throw new SavedSecretsInputFailure({ errorCode: 'invalid_arguments', errorMessage: 'Invalid prepared Action input.' });
      input = validated.data as Readonly<Record<string, unknown>>;
      context = { command, json, input, callerInput };
    }
    result = await executor.execute(command.actionId, input, {
      surface: bridgeSessionId ? 'agent' : 'cli',
      actionRequestId: invocationId,
      defaultSessionId: bridgeSessionId ?? (typeof input.sessionId === 'string' ? input.sessionId : null),
      ...(requestSignal ? { signal: requestSignal } : {}),
      ...(fixedServer ? { serverId: fixedServer.serverId } : {}),
      ...(serverIdentityId ? { serverIdentityId } : {}),
      // Workflow aliases retain the generic invocation's complete target;
      // Account Actions also retain their exact execution Machine selector.
      ...(executionTarget && (isWorkflowActionCliCommand(command.actionId)
        || resolveActionExecutionPlacementForInput(command.spec, input, undefined, bridgeSessionId ? 'agent' : 'cli') === 'account')
        ? { externalActionTarget: executionTarget } : {}),
      ...(command.binding.observation === 'changes' ? {
        onWaitSnapshot: async (snapshot: unknown) => writeJsonStdout({
          kind, target: input.target, condition: input.condition, snapshot,
        }),
      } : {}),
    });
    if (!result.ok && requestTimedOut(requestSignal)) result = REQUEST_TIMEOUT_FAILURE;
  } catch (error) {
    if (error instanceof SavedSecretsInputReadApproval) {
      await tryHandleApprovalRequestCreated({ envelopeKind: kind, json, result: error.result });
      return;
    }
    if (error instanceof SavedSecretsInputFailure) {
      await reportFailure({ json, kind, failure: error.failure, extraFields: null, humanSuffix: null,
        unexpected: false, help: null });
      return;
    }
    const { normalizeCliActionThrownError } = await import('@/cli/commands/session/shared/normalizeActionExecuteResult');
    const mapped = requestTimedOut(requestSignal)
      ? { failure: { errorCode: REQUEST_TIMEOUT_FAILURE.errorCode, errorMessage: REQUEST_TIMEOUT_FAILURE.error }, unexpected: false }
      : normalizeCliActionThrownError(error);
    await reportFailure({
      json,
      kind,
      actionId: command.actionId,
      failure: mapped.failure,
      extraFields: presentation?.failureFields?.(mapped.failure, context) ?? null,
      humanSuffix: null,
      unexpected: mapped.unexpected,
      help: null,
    });
    return;
  } finally {
    if (observation) process.removeListener('SIGINT', onInterrupt);
  }
  }

  const {
    normalizeActionExecuteResult, normalizeCliActionThrownError, unwrapCliActionSuccessPayload,
  } = await import('@/cli/commands/session/shared/normalizeActionExecuteResult');
  const isProjectComputeTerminalWait = !json
    && callerInput.wait !== false
    && (command.actionId === 'projects.compute.exec' || command.actionId === 'projects.script.run');

  const finiteOutcome = isProjectComputeTerminalWait ? await import('./finiteOutcome') : null;
  const payload = result.ok ? unwrapCliActionSuccessPayload(result.result) : undefined;
  if (result.ok) {
    if (linkJson && isApprovalRequestCreatedResult(payload)) {
      await reportFailure({ json, kind, failure: { errorCode: 'approval_required',
        errorMessage: 'Create the link in the Happier app or an interactive terminal to approve and receive it.' },
        extraFields: { artifactId: payload.artifactId }, humanSuffix: null, unexpected: false, help: null });
      return;
    }
    if (await tryHandleApprovalRequestCreated({ envelopeKind: kind, json, result: payload, automationNotices: result.automationNotices,
      ...(finiteOutcome ? { exitCode: finiteOutcome.finiteActionExitCode('approval_waiting') } : {}) })) return;
    // The Action succeeded; its outcome union may still report a pending or
    // refused operation. Classify that canonical payload before generic nested
    // failure normalization discards the domain-specific receipt.
    const classified = presentation?.classifyResult?.(payload, { actionId: command.actionId }) ?? null;
    if (classified) {
      await reportFailure({
        json,
        kind,
        failure: { ...classified, ...(result.automationNotices ? { automationNotices: result.automationNotices } : {}) },
        extraFields: presentation?.failureFields?.(classified, context) ?? null,
        humanSuffix: presentation?.describeFailure?.(classified, context) ?? null,
        unexpected: false,
        help: null,
      });
      return;
    }
  }

  const normalized = normalizeActionExecuteResult(result);
  if (!normalized.ok) {
    const failure: ActionCliFailure = normalized;
    await reportFailure({
      json,
      kind,
      actionId: command.actionId,
      failure,
      extraFields: presentation?.failureFields?.(failure, context) ?? null,
      humanSuffix: presentation?.describeFailure?.(failure, context) ?? null,
      unexpected: false,
      help: null,
    });
    return;
  }

  if (linkJson && !(payload && typeof payload === 'object' && 'url' in payload && typeof payload.url === 'string')) {
    await reportFailure({ json, kind, failure: { errorCode: 'public_link_delivery_unavailable',
      errorMessage: 'Check the Artifact’s Share sheet for the link and its revocation controls.' },
      extraFields: null, humanSuffix: null, unexpected: false, help: null });
    return;
  }

  if (finiteOutcome && followUpExecute) {
    const [
      { ProjectSetupConsentRequiredV1Schema },
      { ProjectCommandActionOutputV1Schema },
    ] = await Promise.all([
      import('@happier-dev/protocol/actions/projectActionFamily'),
      import('@happier-dev/protocol/actions/actionCompletion'),
    ]);
    const pendingSetup = ProjectSetupConsentRequiredV1Schema.safeParse(payload);
    if (pendingSetup.success) {
      (await import('./projectSetupApprovalNotice')).printProjectSetupApprovalNotice(pendingSetup.data.code);
      process.exitCode = finiteOutcome.finiteActionExitCode('approval_waiting');
      return;
    }
    const launched = ProjectCommandActionOutputV1Schema.safeParse(payload);
    if (launched.success) {
      const [
        { ActionOperationGetV1ResponseSchema },
        { TerminalStreamReadOkResponseSchema },
        { presentTerminalStreamOutput },
      ] = await Promise.all([
        import('@happier-dev/protocol/actions/operations/v1'),
        import('@happier-dev/protocol/terminal/stream'),
        import('./outputPresentation'),
      ]);
      const initialOp = launched.data.operation;
      const inputWorkspaceServerId = input.workspace && typeof input.workspace === 'object'
        && 'serverId' in input.workspace && typeof input.workspace.serverId === 'string'
        ? input.workspace.serverId
        : undefined;
      const operationServerId = (initialOp.domainRef?.kind === 'projectCommand' ? initialOp.domainRef.serverId : undefined)
        ?? inputWorkspaceServerId
        ?? resolvedOperationServerId
        ?? configuration.activeServerId;

      const waitInterrupt = new AbortController();
      const onWaitInterrupt = () => waitInterrupt.abort();
      process.on('SIGINT', onWaitInterrupt);
      const waitSignal = params.signal ? AbortSignal.any([params.signal, waitInterrupt.signal]) : waitInterrupt.signal;

      const drainAndPropagate = async (): Promise<void> => {
        let settledOp: ActionOperationSnapshotV1 = initialOp;
        if (settledOp.state === 'accepted' || settledOp.state === 'running') {
          const getRes = await followUpExecute!('action.operations.get', {
            serverId: operationServerId,
            machineId: settledOp.scope.machineId,
            operationId: settledOp.operationId,
            waitForTerminal: true,
            includeSetupReview: true,
          }, waitSignal);
          if (!getRes.ok) {
            await reportFailure({
              json: false,
              kind,
              failure: { errorCode: getRes.errorCode, errorMessage: getRes.error },
              extraFields: null,
              humanSuffix: null,
              unexpected: false,
              help: null,
            });
            return;
          }
          const rawGet = unwrapCliActionSuccessPayload(getRes.result);
          const parsedGet = ActionOperationGetV1ResponseSchema.safeParse(rawGet);
          if (!parsedGet.success || parsedGet.data.kind !== 'found') {
            console.error(chalk.red('Error:'), `Could not observe operation ${settledOp.operationId}.`);
            process.exitCode = 1;
            return;
          }
          settledOp = parsedGet.data.operation;
        }

        let observedStreamExitCode: number | null = null;
        let wroteOutput = false;
        if (settledOp.domainRef?.kind === 'projectCommand' && settledOp.domainRef.terminalId) {
          // Bounded page loop guards against stalled cursors while draining large command output.
          const MAX_OUTPUT_DRAIN_PAGES = 1024;
          let byteOffset = 0;
          let outputTruncated = false;
          for (let pageIndex = 0; pageIndex < MAX_OUTPUT_DRAIN_PAGES; pageIndex += 1) {
            const readRes = await followUpExecute!('projects.execution.output.read', {
              serverId: operationServerId,
              machineId: settledOp.scope.machineId,
              operationId: settledOp.operationId,
              byteOffset,
            }, waitSignal);
            if (!readRes.ok) {
              console.error(`Warning: could not read command output (${readRes.errorCode}).`);
              break;
            }
            const rawPage = unwrapCliActionSuccessPayload(readRes.result);
            const parsedPage = TerminalStreamReadOkResponseSchema.safeParse(
              rawPage && typeof rawPage === 'object' && !Array.isArray(rawPage)
                ? { ok: true, ...rawPage }
                : rawPage,
            );
            if (!parsedPage.success) {
              console.error('Warning: received malformed command output page.');
              break;
            }
            const page = parsedPage.data;
            for (const frame of page.frames) {
              if (frame.t === 'bytes' && frame.byteLength > 0) wroteOutput = true;
              if (frame.t === 'exit' && typeof frame.exitCode === 'number') {
                observedStreamExitCode = frame.exitCode;
              }
            }
            await presentTerminalStreamOutput(page);
            if (page.done && page.nextByteOffset >= page.availableByteOffset) break;
            if (page.nextByteOffset <= byteOffset) break;
            byteOffset = page.nextByteOffset;
            if (pageIndex === MAX_OUTPUT_DRAIN_PAGES - 1) {
              outputTruncated = true;
            }
          }
          if (outputTruncated) {
            console.error(`[output truncated after ${byteOffset} bytes]`);
          }
        }

        const domainExitCode = settledOp.domainRef?.kind === 'projectCommand'
          ? settledOp.domainRef.exitCode
          : undefined;
        const failureDetailExitCode = settledOp.error?.details
          && typeof settledOp.error.details === 'object'
          && 'kind' in settledOp.error.details
          && settledOp.error.details.kind === 'finiteCommand'
          && typeof settledOp.error.details.exitCode === 'number'
          ? settledOp.error.details.exitCode
          : undefined;
        const numericExitCode = typeof domainExitCode === 'number'
          ? domainExitCode
          : typeof failureDetailExitCode === 'number'
            ? failureDetailExitCode
            : observedStreamExitCode;

        if (settledOp.setupReview) {
          (await import('./projectSetupApprovalNotice')).printProjectSetupApprovalNotice(settledOp.setupReview.code);
          process.exitCode = finiteOutcome.finiteActionExitCode('approval_waiting');
          return;
        }
        if (
          settledOp.observation?.kind === 'outcome_uncertain'
          || settledOp.observation?.kind === 'stop_unconfirmed'
        ) {
          if (!wroteOutput) {
            console.error(
              chalk.red('Error:'),
              settledOp.error?.error ?? `Operation ${settledOp.operationId} outcome is uncertain (${settledOp.observation.kind}: ${settledOp.observation.code}).`,
            );
          }
          process.exitCode = finiteOutcome.finiteActionExitCode('outcome_uncertain');
          return;
        }
        if (settledOp.state === 'succeeded') {
          process.exitCode = typeof numericExitCode === 'number' ? numericExitCode : 0;
          return;
        }
        if (settledOp.state === 'failed') {
          if (typeof numericExitCode === 'number' && numericExitCode !== 0) {
            process.exitCode = numericExitCode;
            return;
          }
          if (!wroteOutput) {
            console.error(chalk.red('Error:'), settledOp.error?.error ?? settledOp.error?.errorCode ?? 'Command failed.');
          }
          process.exitCode = 1;
          return;
        }
        if (settledOp.state === 'cancelled') {
          if (!wroteOutput) console.error('Operation was cancelled.');
          process.exitCode = 1;
          return;
        }
        console.error(`Operation ${settledOp.operationId} did not settle (state: ${settledOp.state}).`);
        process.exitCode = 1;
      };

      try {
        if (followUpUseSharedTransport) {
          const { withSharedMachineRpcTransport } = await import('@/session/transport/rpc/machineRpc');
          await withSharedMachineRpcTransport(drainAndPropagate);
        } else {
          await drainAndPropagate();
        }
      } catch (error) {
        const mapped = normalizeCliActionThrownError(error);
        await reportFailure({
          json: false,
          kind,
          failure: mapped.failure,
          extraFields: null,
          humanSuffix: null,
          unexpected: mapped.unexpected,
          help: null,
        });
      } finally {
        process.removeListener('SIGINT', onWaitInterrupt);
      }
      return;
    }
  }

  if (params.consumeSuccess) {
    try {
      if (await params.consumeSuccess(payload)) return;
    } catch (error) {
      const mapped = normalizeCliActionThrownError(error);
      await reportFailure({ json, kind,
        failure: mapped.failure,
        extraFields: null, humanSuffix: null, unexpected: mapped.unexpected, help: null });
      return;
    }
  }
  if (presentation?.presentSuccess) {
    try {
      if (await presentation.presentSuccess(payload, context)) {
        if (command.actionId === 'execution.run.start' && !isSessionMcp && followUpExecute && typeof input.sessionId === 'string') {
          await (await import('./projectSetupApprovalNotice')).printRunProjectSetupApprovalNotice(followUpExecute, input.sessionId);
        }
        return;
      }
    } catch {
      // Presentation is deliberately downstream of the completed Action. A
      // stale or stricter friendly presenter must never reinterpret or replay
      // a successful effect. JSON retains the canonical success payload. Human
      // output cannot safely dump an unexpected payload, so report only the
      // local presentation failure and deliberately discard both the payload
      // and the thrown value (which may contain secrets).
      if (!json) {
        await reportFailure({
          json: false,
          kind,
          failure: { errorCode: 'presentation_failed' },
          extraFields: null,
          humanSuffix: 'The Action completed, but its result could not be displayed.',
          unexpected: true,
          help: null,
        });
        return;
      }
    }
  }

  if (json) {
    await printJsonEnvelope({ ok: true, kind, data: payload,
      ...(result.automationNotices ? { automationNotices: result.automationNotices } : {}) });
    return;
  }
  await writeJsonStdout(payload, { pretty: true });
}
