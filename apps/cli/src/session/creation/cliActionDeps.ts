import { qualifiedPurposeKey } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { hasInstalledRuntimeAccountCustody } from '@/daemon/lifecycle/requesterWorkAttribution';
import { readAgentSessionCloudLaunchV1, readRetainedProviderSessionIdV1 } from '@happier-dev/protocol/runtime';
import { accountSettingsParse, readCrewRecipientChoicesForIdV1 } from '@happier-dev/protocol/account/settings/accountSettings';
import { createActionExecuteFailureError, isActionExecuteFailure, readActionFailureCauseV1, projectActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isResolvedSessionProjectFilesV1, readMachineIsolationV1 } from '@happier-dev/protocol/machines/machineIsolationV1';
import { isJsonObject, sameStrictJsonValue, projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { isManagedPresetAcquireInputV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { DEFAULT_SESSION_WEBHOOK_TIMEOUT_MS } from '@happier-dev/protocol/sessions/creation/sessionSpawnBudget';
import { BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1 } from '@happier-dev/protocol/bots/templates/botTemplateActionIdsV1';
import { isUnapprovedWorkForAnotherPersonV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/v1';
import { applyMachineSetupBeforeAgent } from '@/machines/setup/applyMachineSetupBeforeAgent';
import { resolveInheritedApprovalProfileIdV1 } from '@happier-dev/protocol/actions/approvalProfiles';
import type { CliActionDepsParams } from '../actions/cliActionDeps/types';
import type { SessionSpawnNewInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import type { SessionExecutionTargetV1 } from '@happier-dev/protocol/sessions/creation/sessionExecutionTargetV1';
import { readSessionPlacementProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';
import { prepareSessionAgentReadiness } from './prepareSessionAgentReadiness';
import { basename } from 'node:path';
import { prepareEnrolledSessionProjectFiles, resolveSessionProjectFiles } from './prepareEnrolledSessionProjectFiles';
import { needsEnrolledSessionProjectFilesOpenV1, sessionProjectFilesOpenChildrenV1 } from '@happier-dev/protocol/sessions/creation/sessionProjectFilesOpenV1';
import { openSandboxCopySource } from './prepareEnrolledSessionProjectFiles';
import { incompatibleSessionSpawnTarget, projectMachineReachSpawnRefusal, projectSessionInitialAccessEnvelopeHostErrorResult } from '../actions/cliActionDeps/sessionSpawnErrors';
import { SessionSpawnNewIncompatibleTargetV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { createPrepareSessionCreationAuthorization, createReviewedSecondOpinionSessionCreationAuthorization } from '@/api/externalActionExecutionAuthorization';
import type { resolveCliPromptStackSystemAppendBlocks } from '@/agent/prompts/library/resolveCliPromptStackSystemAppendBlocks';
import { PromptStackPreparationError } from '@happier-dev/protocol/prompts/library/resolvePromptStackSystemAppendBlocksV1';
import { AgentStartRefusalV1Schema } from '@happier-dev/protocol/account/settings/admitAgentStartV1';
import type { SessionFollowSourceKeyPreparationResultV1, ActionExecutorDeps, ActionExecutorContext, SessionSpawnNewResultV1, SessionCreationTargetPreparationRequestV1, SessionCreationTargetPreparationResultV1 } from '@happier-dev/protocol';
import { buildAcpConfigOptionOverridesV1 } from '@happier-dev/protocol/sessions/metadata/overrides';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { normalizeSessionCreationOrganizationPlacementV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { withSessionNativeSandbox } from '@/session/shared/sessionCreationCorrespondence';
import type { buildSessionCreationCorrespondence } from '@/session/shared/sessionCreationCorrespondence';
import { projectDiscussionModelParticipantLaunchV1 } from '@happier-dev/protocol/discussions/modelParticipantLaunch';
import { readSessionCreationTargetPreparationResultV1, projectSessionCreationTargetPreparationRpcFailureV1, SessionCreationDirectoryApprovalV1Schema, needsSessionCreationDirectoryApprovalPreflightV1, projectSessionCreationDirectoryApprovalV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationTargetPreparationV1';
import { SessionAuthoringTerminalV1Schema } from '@happier-dev/protocol/sessions/authoring/creationFieldsV1';
import { projectSessionAuthoringTerminalForSpawn, projectSessionAuthoringWindowsForSpawn } from '@/terminal/runtime/terminalConfig';
import { normalizeSpawnSessionErrorDetail, SessionCreationTerminalSpawnErrorDetailSchema, SPAWN_SESSION_ERROR_DETAIL_KINDS, isSessionCreationCorrespondenceConflictSpawnErrorDetail, isSessionCreationOrganizationInvalidSpawnErrorDetail } from '@happier-dev/protocol/spawnSession';
import { supportsMachineOperationProtocolCapabilityV1, supportsMachineSessionSpawnProtocolVersionV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1 } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import type { SPAWN_SESSION_ERROR_CODES } from '@/session/shared/spawnSessionContract';
import type { createStableSpawnNonce } from '@/session/shared/spawnNonce';
import { configuration } from '@/configuration';
import { isDelegatedPresetStartV1, refuseTeamPresetWithoutOwnComputerV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { matchesInstalledRestrictedSpawnScope, readRestrictedMachineCredentialScope } from '@/auth/restrictedMachineCredentialScope';
import { logger } from '@/ui/logger';
import type { MachineAdmissionTransportUnavailableError } from '@/daemon/machineAdmissionTransport';
import { isAuthenticationError } from '@/api/client/httpStatusError';
import type { readSessionCreationTerminalSpawnErrorDetail } from '@/api/session/sessionCreationTerminalSpawnErrorDetail';
import type { readMachineOperationProtocolCapabilitiesV1 } from '@/api/machine/machineOperationProtocolCapabilities';
import { SessionInitialAccessUpdateRequiredError } from '@/api/session/sessionCreationInitialAccess';
import type { PrepareSessionInitialAutomations } from '../actions/workflowFamily';
import { applyBotMemoryUpkeepDefaultV1 } from '@happier-dev/protocol/workflows/builtins/examples';
import { type RoleSourceReader } from '@/session/roles/roleSources';
import { readAccountIdFromToken, sameAccountSignIn } from '@/cloud/decodeJwtPayload';
import { hasStoredSessionCredentialProvenance, readStoredCredentials } from '@/persistence';
import type { createSpawnedSession, ReplaySeededSessionCreationV1 } from '@/session/services/createSpawnedSession';
import type { buildReplaySeededSpawnRecipe } from '@/session/replay/buildReplaySeededSpawnRecipe';
import type { resolveReplaySourceContextAuthority } from '@/session/replay/resolveReplaySourceContextAuthority';
import { fetchAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentness';
import { measureSessionLaunchPhase } from './sessionLaunchTiming';
import { readProvenLimitedApiToken } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { readRequesterAccountActionContext, resolveRequesterSavedSecretActionCustody, resolveRequesterSessionDefaultsCustody } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { readRestrictedSessionBirthCarrier, readStartRoles } from '@/daemon/sessionEncryption/restrictedSessionBirthCarrier';
import { listRequesterRoleIdsV1, readRequesterRoleOverridesV1, readRequesterRoleSourcesV1, type RequesterRolesV1 } from '@happier-dev/protocol/prompts/roles/requesterRolesV1';
import { resolveRolesSnapshotV1 } from '@happier-dev/protocol/prompts/roles/resolveRoleSelectionV1';
import { createRoleLeftOutFailureV1, listRolesLeftOutV1, roleSourcesUnavailableV1 } from '@happier-dev/protocol/prompts/roles/roleLeftOutV1';
import type { buildPluginSessionInputAttachmentDraftsV1 } from '@/session/composer/admitPluginSessionInputAttachmentsV1';
import type { buildSessionSpawnInitialInputAdmissionForLocalIdV1, requiresMachineAdmissionForSessionInput } from '@/session/services/sessionInputAdmissionIdentity';
import type { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import type { dispatchRequesterSessionSpawnNewRpc, readMachineRpcRequestDisposition } from '@/session/transport/rpc/machineRpc';
import type { resolveLiveDaemonControlTargetForServer } from '@/daemon/multiDaemon';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError, isMachineRpcTimeoutError, MACHINE_RPC_TIMEOUT_ERROR_CODE, RPC_ERROR_CODES, readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { type RuntimeActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import type { CliMachineActionCall } from '@/session/actions/cliActionDeps/machineTransport';
import type { AccountRoleOverridesReadV1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { buildHostOnboardingInput } from './hostOnboardingInput';
import { createTemplateHostOnboardingAdmissionTransport } from '@/api/session/templateHostOnboardingAdmission';
import { resolveManagedAgentSandbox } from '@happier-dev/protocol/teams/managedDefaults';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { canReadPrivateSessionDefaults, createCliManagedSessionDefaultsContextLoader,
  readSessionCreationAccountSettingsContext, readSessionCreationPoolAuthoring } from './cliManagedSessionDefaultsContext';
import type { ReadMachineAgentProjection } from './resolveSessionCreationAgentTarget';
import { resolveConnectedServicesLaunchAuth } from '@happier-dev/protocol/connect/resolveConnectedServicesLaunchAuthV1';
import { readBuiltInLegacyConnectedAccountServiceKeyIngress } from '@happier-dev/protocol/connect/connectedServiceBindings';
import { readSessionSpawnModelChoice } from '@happier-dev/protocol/actions/executor/sessionSpawn';
import { resolveSessionSpawnMultiProviderPool, type MultiProviderPoolLaunchRoute } from './resolveSessionSpawnMultiProviderPool';
import type { MultiProviderPoolLaunchAccountAdmission } from './admitMultiProviderPoolLaunchRoute';
import type { SessionSpawnIsolationDecision } from './resolveSessionSpawnManagedDefaults';

type SpawnActionDeps = Pick<ActionExecutorDeps, 'sessionSpawnNewDirectoryApprovalPreflight' | 'prepareSessionSpawnNewInput'>
  & Required<Pick<ActionExecutorDeps, 'sessionSpawnNew' | 'prepareSessionSpawnProjectFilesReview' | 'readCrewRunSetupConnectedServiceFacts' | 'readCrewRecipientChoices'>>;

function captureSpawnIsolation(resolve: () => SessionSpawnIsolationDecision | null) {
  try { return { ok: true as const, value: resolve() }; }
  catch (error) { return { ok: false as const, error }; }
}

const cloudPlacementRefusal = { type: 'error', code: 'cloud_placement_unsupported', retryable: false } as const;

const admittedSpawnIsolation = Symbol('admittedSpawnIsolation');
type SpawnIsolationContext = ActionExecutorContext & Readonly<{
  [admittedSpawnIsolation]?: Readonly<{ metadata: unknown; decision: ReturnType<typeof captureSpawnIsolation> }>;
}>;

export function createCliSpawnActionDeps(
  params: CliActionDepsParams,
  { callMachineAction, isSameActionHomeId, machineReferenceServerUrl, normalizeStringValue, prepareAccountRoleOverrides, prepareSourceKeyAfterCommit, projectHomeId, readAccountRoleOverrides, readMachineAgentProjection, readRecord, readRoleSources, resolveServerRequestHeaders, roleSettingsProvider, spawnConnectedServicesList, prepareSessionInitialAutomations }: Readonly<{
    callMachineAction: CliMachineActionCall;
    isSameActionHomeId: (serverId: string) => boolean;
    machineReferenceServerUrl: string;
    normalizeStringValue: (value: unknown) => string | null;
    prepareAccountRoleOverrides: (signal?: AbortSignal) => Promise<void>;
    prepareSourceKeyAfterCommit: (input: Readonly<{
    effectActionId: 'session.manager.set' | 'session.spawn_new';
    sourceSessionId: string;
    destinationSessionId: string;
    context?: ActionExecutorContext;
    signal?: AbortSignal;
  }>) => Promise<SessionFollowSourceKeyPreparationResultV1>;
    projectHomeId: string;
    readAccountRoleOverrides: () => AccountRoleOverridesReadV1 | Readonly<{ status: 'unavailable'; reason: string }>;
    readMachineAgentProjection: ReadMachineAgentProjection;
    readRecord: (value: unknown) => Record<string, unknown>;
    readRoleSources: RoleSourceReader;
    resolveServerRequestHeaders: (context: ActionExecutorContext | undefined, effectActionId: string, request: Readonly<{ method: string; path: string; body?: unknown }>) => Readonly<Record<string, string>> | null;
    roleSettingsProvider: RuntimeActionSettingsProvider;
    spawnConnectedServicesList: NonNullable<ActionExecutorDeps['spawnConnectedServicesList']>;
    prepareSessionInitialAutomations: PrepareSessionInitialAutomations;
  }>,
): SpawnActionDeps {

function hasPossiblyAcceptedSpawnNonce(error: unknown): boolean {
  const details = readRecord(readRecord(error).details);
  return typeof details.spawnNonce === 'string' && details.spawnNonce.trim().length > 0;
}

function readSessionCreationTargetRpcCause(error: unknown): Readonly<{
  code: string;
  message: string;
  rpcErrorCode?: typeof MACHINE_RPC_TIMEOUT_ERROR_CODE | typeof RPC_ERROR_CODES.OUTCOME_UNKNOWN | typeof RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE;
}> | null {
  const code = isMachineRpcTimeoutError(error) ? MACHINE_RPC_TIMEOUT_ERROR_CODE : readRpcErrorCode(error);
  if (!code) return null;
  const rpcErrorCode = code === MACHINE_RPC_TIMEOUT_ERROR_CODE || code === RPC_ERROR_CODES.OUTCOME_UNKNOWN
    || code === RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE ? code : undefined;
  const message = rpcErrorCode === MACHINE_RPC_TIMEOUT_ERROR_CODE ? 'Target Machine RPC timed out.'
    : rpcErrorCode === RPC_ERROR_CODES.OUTCOME_UNKNOWN ? 'Target Machine RPC outcome is unknown.'
      : rpcErrorCode === RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE ? 'Target Machine transport is unavailable.'
        : 'Session target preparation was refused.';
  return rpcErrorCode ? { code, message, rpcErrorCode } : { code, message };
}

/**
 * The Action surface consumes only the protocol-owned terminal detail, never
 * daemon/server wording. Direct daemon-control failures carry it at
 * `details.errorDetail`; the awaiter path nests the original response once.
 */
function readSessionCreationOrganizationInvalidDetail(error: unknown) {
  const details = readRecord(readRecord(error).details);
  return [details.errorDetail, readRecord(details.spawnResponse).errorDetail]
    .find(isSessionCreationOrganizationInvalidSpawnErrorDetail);
}

function hasSessionCreationCorrespondenceConflictDetail(error: unknown): boolean {
  const details = readRecord(readRecord(error).details);
  return isSessionCreationCorrespondenceConflictSpawnErrorDetail(
    details.errorDetail,
  ) || isSessionCreationCorrespondenceConflictSpawnErrorDetail(
    readRecord(details.spawnResponse).errorDetail,
  );
}

  const ambiguousSpawnActionRequestIds = new Set<string>();

  type SessionSpawnTargetPreparation =
    | Readonly<{
        ok: true;
        preparedTarget: Extract<
          SessionCreationTargetPreparationResultV1,
          Readonly<{ ok: true }>
        >;
      }>
    | Readonly<{
        ok: false;
        result: Extract<SessionSpawnNewResultV1, Readonly<{ type: 'error' }>>;
      }>;

  /**
   * A direct transport is installed only by the authenticated exact-machine
   * receiver. Once that receiver has selected this daemon, its local profile
   * id is not an Account-routing identity: retain the portable server id in
   * the Action input and approval artifact instead of comparing it to that
   * profile-local value.
   */
  const isCurrentSessionSpawnExecutionTarget = (executionTarget: SessionExecutionTargetV1,
    selectedTarget?: SessionExecutionTargetV1): boolean => {
    if (selectedTarget && (selectedTarget.machineId !== executionTarget.machineId
      || !isSameActionHomeId(selectedTarget.serverId))) return false;
    const directTargetTransport = params.sessionSpawnDirectTargetTransport;
    if (directTargetTransport?.machineId === executionTarget.machineId) {
      return true;
    }
    // Retained plugin recipes carry portable Home identities too. Use the
    // same captured Home equivalence as other Actions before target I/O.
    return isSameActionHomeId(executionTarget.serverId)
      && (params.serverId !== undefined || configuration.activeServerId === projectHomeId);
  };

  /**
   * One exact-target bridge to the daemon-owned preparation RPC. Both the
   * Action approval probe and the eventual V2 spawn consume this owner; no
   * caller resolves a remote path or synthesizes its directory state.
   */
  const prepareSessionSpawnTarget = async (input: Readonly<{
    executionTarget: Readonly<{ serverId: string; machineId: string }>;
    directory: SessionCreationTargetPreparationRequestV1['directory'];
    sessionCreationTag?: SessionCreationTargetPreparationRequestV1['sessionCreationTag'];
    checkoutCreationDraft?: SessionCreationTargetPreparationRequestV1['checkoutCreationDraft'];
    context?: ActionExecutorContext;
    signal?: AbortSignal;
  }>): Promise<SessionSpawnTargetPreparation> => {
    if (!params.credentials) {
      return {
        ok: false,
        result: { type: 'error', code: 'permission_denied', retryable: false },
      };
    }
    if (input.signal?.aborted) {
      return {
        ok: false,
        result: { type: 'error', code: 'cancelled', retryable: true },
      };
    }

    const directTargetTransport = params.sessionSpawnDirectTargetTransport?.machineId === input.executionTarget.machineId
      ? params.sessionSpawnDirectTargetTransport : undefined;

    let rawPreparedTarget: unknown;
    try {
      rawPreparedTarget = directTargetTransport && !needsSessionCreationDirectoryApprovalPreflightV1(input)
        ? await directTargetTransport.prepare(
          {
            directory: input.directory,
            ...(input.sessionCreationTag ? { sessionCreationTag: input.sessionCreationTag } : {}),
            ...(input.checkoutCreationDraft !== undefined
              ? { checkoutCreationDraft: input.checkoutCreationDraft }
              : {}),
          },
          input.signal ? { signal: input.signal } : undefined,
        )
        : await callMachineAction({
            machineId: input.executionTarget.machineId,
            exactMachine: true,
            ...(input.context ? { context: input.context, effectActionId: 'session.spawn_new' } : {}),
            method: needsSessionCreationDirectoryApprovalPreflightV1(input)
              ? RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT : RPC_METHODS.DAEMON_SESSION_CREATION_PREPARE,
            request: {
              directory: input.directory,
              ...(needsSessionCreationDirectoryApprovalPreflightV1(input) ? { prepareAgentIsolationMember: true as const } : {}),
              ...(input.sessionCreationTag ? { sessionCreationTag: input.sessionCreationTag } : {}),
              ...(input.checkoutCreationDraft !== undefined
                ? { checkoutCreationDraft: input.checkoutCreationDraft }
                : {}),
            },
            ...(input.signal ? { signal: input.signal } : {}),
            // A person's first start can ask for the administrator password. Their answer ends that wait.
            ...(needsSessionCreationDirectoryApprovalPreflightV1(input) ? { timeoutMs: null } : {}),
          });
    } catch (error) {
      if (input.signal?.aborted) {
        return {
          ok: false,
          result: { type: 'error', code: 'cancelled', retryable: true },
        };
      }
      const refusal = projectSessionCreationTargetPreparationRpcFailureV1(error);
      if (refusal) return { ok: false, result: refusal };
      if (isRpcMethodNotAvailableError(error) || isRpcMethodNotFoundError(error)) {
        return {
          ok: false,
          result: incompatibleSessionSpawnTarget('target_preparation_rpc_unavailable'),
        };
      }
      const [{ MachineRpcTargetNotCurrentError }, { projectSessionSpawnFailure }] = await Promise.all([
        import('@/session/transport/rpc/machineRpc'), import('./projectSessionSpawnFailure'),
      ]);
      const targetRefusal = error instanceof MachineRpcTargetNotCurrentError ? error : null;
      const targetRpcCause = readSessionCreationTargetRpcCause(error);
      const failureCause = projectActionFailureCauseV1(error, 'session.target_preparation');
      const failure = projectSessionSpawnFailure({
        errorCode: targetRefusal?.code ?? targetRpcCause?.code ?? failureCause.errorCode ?? 'SPAWN_FAILED',
        errorMessage: targetRefusal?.reason ?? targetRpcCause?.message ?? 'Session target preparation failed',
        ...(targetRpcCause ? { errorDetail: {
          kind: 'launch_error', code: targetRpcCause.code, message: targetRpcCause.message,
          ...(targetRpcCause.rpcErrorCode ? { rpcErrorCode: targetRpcCause.rpcErrorCode } : {}),
        } } : {}),
      });
      return {
        ok: false,
        // These strict refusals carry no lower-layer cause.
        result: failure.code === 'update_required' || failure.code === 'session_team_credential_binding_rejected' ? failure
          : { ...failure, failureCause },
      };
    }

    return readSessionCreationTargetPreparationResultV1(rawPreparedTarget);
  };
  const admitSpawnPlacement = (
    input: Pick<SessionSpawnNewInputV2, 'configuration' | 'sessionPlacement'>,
  ) => {
    const placement = params.sessionSpawnBirthContext?.sessionPlacement ?? input.sessionPlacement;
    const cloudSelection = readAgentSessionCloudLaunchV1(input.configuration);
    // Workflow birth placement can override the placement validated at Action ingress.
    if (cloudSelection && placement?.kind === 'in_place') {
      return { type: 'error', result: cloudPlacementRefusal } as const;
    }
    return { type: 'accepted', placement, cloudSelection } as const;
  };
  const readPreparedPresetPlacement = async (context?: ActionExecutorContext) => {
    if (context?.sessionCreationPresetPlacement) return context.sessionCreationPresetPlacement;
    const binding = context?.externalActionExecutionAuthorization?.binding;
    const acquisition = context?.sessionCreationDefaults?.managedPresetAcquisition;
    if (binding?.actionId !== SESSION_SPAWN_NEW_ACTION_ID_V1 || !binding.sessionPresetAcquisition?.admission
      || !acquisition || !isManagedPresetAcquireInputV1(acquisition)) return undefined;
    const prepared = await params.acquireSessionIsolationSandbox?.preparePresetPlacement?.({
      acquisition, binding, requireAccountAuthorship: context?.authority !== 'present_user',
      ...(context?.signal ? { signal: context.signal } : {}),
    });
    if (prepared?.placement.kind !== 'remote' && isDelegatedPresetStartV1(binding)) {
      throw createActionExecuteFailureError(refuseTeamPresetWithoutOwnComputerV1());
    }
    return prepared;
  };
  return {
    prepareSessionSpawnProjectFilesReview: async (input, context) => {
      const birthPlacement = params.sessionSpawnBirthContext?.sessionPlacement;
      const sessionPlacement = birthPlacement ?? input.sessionPlacement;
      const projectFiles = params.sessionSpawnBirthContext?.projectFiles;
      const executionTarget = input.executionTarget;
      const files = { sessionPlacement, projectFiles, executionTarget };
      const openChildren = () => ({ children: sessionProjectFilesOpenChildrenV1(files) });
      const { projectFilesSource } = readSessionPlacementProjectFilesV1(sessionPlacement, projectFiles);
      const transport = params.sessionSpawnDirectTargetTransport;
      if (!projectFilesSource || needsEnrolledSessionProjectFilesOpenV1({ placement: sessionPlacement, projectFiles, executionTarget })
        || context.sessionCreationDefaults?.managedPresetAcquisition || input.isolationOverride
        || transport?.machineId !== executionTarget.machineId) return openChildren();
      const { leavesMachineIsolationPolicy, resolveSessionSpawnIsolation } = await import('./resolveSessionSpawnManagedDefaults');
      const withoutPolicy = leavesMachineIsolationPolicy(input, context);
      const snapshot = withoutPolicy ? undefined : transport.readMachineMetadataSnapshot?.();
      // Only the receiving daemon's opened metadata can establish folder reuse.
      if (!withoutPolicy && snapshot?.status !== 'ready') return openChildren();
      const metadata = snapshot?.status === 'ready' ? snapshot.metadata : undefined;
      const decision = captureSpawnIsolation(() => resolveSessionSpawnIsolation(input, metadata, context, birthPlacement));
      const placementReview = decision.ok && decision.value?.choice.kind !== 'sandbox' ? { children: [] } : openChildren();
      return { ...placementReview, prepareExecutionContext: async (execution): Promise<SpawnIsolationContext> => ({
        ...execution, [admittedSpawnIsolation]: { metadata, decision },
      }) };
    },
    readCrewRecipientChoices: async (crewId, context) => {
      if (!params.credentials || !canReadPrivateSessionDefaults(params.credentials, context)) return undefined;
      const { credentials, operation } = resolveRequesterSavedSecretActionCustody({ credentials: params.credentials,
        authorization: context.externalActionExecutionAuthorization, operationContext: params.savedSecretOperationContext });
      const snapshot = operation ? operation.readSnapshot()
        : await runWithServerHttpBaseUrl(machineReferenceServerUrl, () => bootstrapAccountSettingsContext({
          credentials, mode: 'blocking', publication: 'invocation', deps: { applySideEffects: () => undefined }, signal: context.signal,
        }));
      return snapshot ? readCrewRecipientChoicesForIdV1(snapshot.settings.crewRecipientChoicesV1, crewId) : undefined;
    },
    readCrewRunSetupConnectedServiceFacts: async ({ choices, agentTarget, machineId, context }) => {
      if (!params.credentials) {
        throw createActionExecuteFailureError({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
          details: { reason: 'requester_account_unavailable' }, effectAttempted: false });
      }
      const { credentials, operation } = canReadPrivateSessionDefaults(params.credentials, context)
        ? resolveRequesterSavedSecretActionCustody({ credentials: params.credentials,
          authorization: context.externalActionExecutionAuthorization, operationContext: params.savedSecretOperationContext })
        : { credentials: params.credentials, operation: undefined };
      const [{ readSessionCreationAgentTarget }, { readSessionStartConnectedServiceFacts }] = await Promise.all([
        import('./resolveSessionCreationAgentTarget'), import('./readSessionStartConnectedServiceFacts'),
      ]);
      const agent = await readSessionCreationAgentTarget({ agentTarget, executionTarget: { serverId: projectHomeId, machineId },
        context, readMachineAgentProjection, localMachineId: params.machineActionDirectTargetTransport?.machineId });
      if (!agent) throw createActionExecuteFailureError({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
        details: { reason: 'agent_contribution_unavailable' }, effectAttempted: false });
      return await readSessionStartConnectedServiceFacts({ choices, agentId: agent.agentId, credentials, operationContext: operation,
        context, executionMachineId: machineId, serverId: projectHomeId, serverHttpBaseUrl: operation?.serverHttpBaseUrl ?? machineReferenceServerUrl,
        serverIdentityId: params.serverIdentityId, externalActionMachineInstallationId: params.externalActionMachineInstallationId,
        externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey });
    },
    prepareSessionSpawnNewInput: async (...args) => {
      const { createPrepareSessionSpawnInput } = await import('./prepareSessionSpawnInput');
      return createPrepareSessionSpawnInput(params, {
        serverId: projectHomeId, serverHttpBaseUrl: machineReferenceServerUrl,
      }, { spawnConnectedServicesList, readMachineAgentProjection })(...args);
    },
    sessionSpawnNewDirectoryApprovalPreflight: async ({ input, context, signal }) => {
      if (!params.credentials) {
        return {
          type: 'error' as const,
          result: { type: 'error' as const, code: 'permission_denied' as const, retryable: false },
        };
      }
      if (signal?.aborted) {
        return {
          type: 'error' as const,
          result: { type: 'error' as const, code: 'cancelled' as const, retryable: true },
        };
      }
      if (!isCurrentSessionSpawnExecutionTarget(input.executionTarget)) {
        return {
          type: 'error' as const,
          result: { type: 'error' as const, code: 'target_unavailable' as const, retryable: false },
        };
      }
      const admission = admitSpawnPlacement(input);
      if (admission.type === 'error') return admission;
      const { placement } = admission;
      const presetPlacement = await readPreparedPresetPlacement(context);
      if (presetPlacement?.placement.kind === 'remote') return { type: 'not_required' as const, presetPlacement };
      if (placement?.kind === 'in_place' || needsEnrolledSessionProjectFilesOpenV1({
        placement,
        projectFiles: params.sessionSpawnBirthContext?.projectFiles, executionTarget: input.executionTarget,
      })
        || !needsSessionCreationDirectoryApprovalPreflightV1(input) && !input.checkoutCreationDraft?.automatic) {
        // The managed target or Project files owner supplies the execution directory.
        return { type: 'not_required' as const, presetPlacement };
      }

      const preparation = await prepareSessionSpawnTarget({
        executionTarget: input.executionTarget,
        directory: input.directory,
        ...(context ? { context } : {}),
        ...(signal ? { signal } : {}),
      });
      if (!preparation.ok) {
        return { type: 'error' as const, result: preparation.result };
      }
      const approval = projectSessionCreationDirectoryApprovalV1(input.executionTarget, preparation.preparedTarget);
      // An automatic worktree is made at the start itself; only its missing folder is asked about here.
      const preparedTarget = input.checkoutCreationDraft?.automatic ? undefined : preparation.preparedTarget;
      return approval ? { type: 'approval_required' as const, approval, preparedTarget, presetPlacement }
        : { type: 'not_required' as const, preparedTarget, presetPlacement };
    },
    sessionSpawnNew: async (input, continuation) => {
      const admission = admitSpawnPlacement(input);
      if (admission.type === 'error') return admission.result;
      const { placement: sessionPlacement, cloudSelection } = admission;
      const [{ leavesMachineIsolationPolicy, resolveSessionSpawnManagedDefaults }, { createAccountServerActionDeps },
        { requireSessionSpawnConnectedServicesPurposeCatalog },
        { readSessionCreationAgentTarget }] = await Promise.all([
        import('./resolveSessionSpawnManagedDefaults'), import('@/api/accountServerActionDeps'),
        import('@/session/services/spawnConnectedServicesDefaults'), import('./resolveSessionCreationAgentTarget'),
      ]);
      const poolAuthoring = readSessionCreationPoolAuthoring(input.context?.sessionCreationDefaults);
      const reviewedOpinionSpawn = input.context?.externalActionExecutionAuthorization?.binding.actionId === 'discussion.second_opinion.start';
      const providerSelection = input.configuration?.providerSessionResume;
      const retainedProviderId = readRetainedProviderSessionIdV1(providerSelection);
      const needsTargetAction = cloudSelection !== undefined && params.sessionSpawnDirectTargetTransport?.machineId !== input.executionTarget.machineId;
      if (!continuation && input.admittedInput && params.credentials
        && params.credentials.credentialProvenance !== 'api_token'
        && isSameActionHomeId(input.admittedInput.executionTarget.serverId)
        && (reviewedOpinionSpawn || params.sessionSpawnDirectTargetTransport?.machineId !== input.executionTarget.machineId)) {
        const { resolveLiveDaemonControlTargetForServer } = await import("@/daemon/multiDaemon");
        const localDaemon = reviewedOpinionSpawn ? null
          : await resolveLiveDaemonControlTargetForServer(projectHomeId).catch(() => null);
        const ownsRequestedMachine = localDaemon?.accountId === readAccountIdFromToken(params.credentials.token)
          && localDaemon?.machineId === input.executionTarget.machineId;
        if (needsTargetAction || !ownsRequestedMachine) {
          try {
            const { dispatchRequesterSessionSpawnNewRpc } = await import("@/session/transport/rpc/machineRpc");
            const dispatched = await dispatchRequesterSessionSpawnNewRpc({ credentials: params.credentials, input: input.admittedInput,
              context: input.context, serverId: input.admittedInput.executionTarget.serverId, serverUrl: machineReferenceServerUrl,
              ...(needsTargetAction ? { requireTargetAction: true } : {}),
              ...(params.followAdmittedStartSignIn ? { followAdmittedStartSignIn: params.followAdmittedStartSignIn } : {}),
              serverIdentityId: params.serverIdentityId ?? input.context?.serverIdentityId,
              ...(poolAuthoring && !input.context?.externalActionExecutionAuthorization
                ? { poolAuthoring: { ...poolAuthoring, executionTarget: input.executionTarget, creationKey: input.creationKey } } : {}),
              ...(params.externalActionMachineInstallationId
                ? { externalActionMachineInstallationId: params.externalActionMachineInstallationId } : {}),
              ...(params.externalActionMachineRequestPrivateKey
                ? { externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey } : {}),
            });
            if (dispatched) return dispatched.ok ? dispatched.result : dispatched;
          } catch (error) {
            const errorCode = input.signal?.aborted ? 'cancelled' : 'target_unavailable';
            return { ok: false, errorCode, error: errorCode,
              failureCause: projectActionFailureCauseV1(error, 'session.requester_dispatch') };
          }
        }
      }
      if (needsTargetAction) return incompatibleSessionSpawnTarget('session_spawn_protocol_unavailable');
      const preparedPreset = await readPreparedPresetPlacement(input.context);
      if (preparedPreset?.placement.kind === 'remote') {
        const context = input.context;
        const acquisition = context?.sessionCreationDefaults?.managedPresetAcquisition;
        if (!context || !acquisition || !isManagedPresetAcquireInputV1(acquisition) || !input.admittedInput
          || !input.executeSessionIsolationAcquire || !params.acquireSessionIsolationSandbox) {
          return { type: 'error', code: 'target_unavailable', retryable: false };
        }
        // On the Preset owner's computer the approved request arrived with the start.
        const approvedArtifactId = context.approvedActionReplay?.artifactId;
        const approvedAsk = approvedArtifactId ? { artifactId: approvedArtifactId, actionId: SESSION_SPAWN_NEW_ACTION_ID_V1 }
          : context.externalRequesterPolicy?.approvedAsk;
        const started = await params.acquireSessionIsolationSandbox({
          acquisition, executeSessionIsolationAcquire: input.executeSessionIsolationAcquire,
          parent: { actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, input: input.admittedInput },
          enrolledSession: { input: { ...input.admittedInput, creationKey: input.creationKey }, tag: input.sessionCreationTag,
            ...(approvedAsk ? { approvedAsk } : {}) },
          context: { ...context, sessionCreationPresetPlacement: preparedPreset },
          ...(input.signal ? { signal: input.signal } : {}),
        });
        if (!started.sessionResult) return { type: 'error', code: 'target_unavailable', retryable: false };
        return started.sessionResult.ok ? started.sessionResult.result : started.sessionResult;
      }
      const {
      context,
      creationAuthorization: admittedCreationAuthorization,
      callerInputConstraints,
      executionTarget,
      directory,
      initialAccess,
      initialTriggers,
      initialSessionRolesV1: requestedInitialSessionRolesV1,
      roleId,
      manager,
      primaryTeamId,
      teamCredentialBindings,
      organizationPlacement,
      projectContext,
      placementOrigin,
      managedTargetPlacement: authoredManagedTargetPlacement,
      isolationOverride,
      authoringOrigin,
      agentTarget: originalAgentTarget,
      multiProviderPoolId,
      modelSelection: requestedModelSelection,
      profileId,
      secretReferenceOverlay,
      permissionMode: requestedPermissionMode,
      allowedTools,
      unlistedTools,
      agentModeId,
      configuration: requestedConfigurationSnapshot,
      connectedServices: requestedConnectedServices,
      capabilitySelection,
      transcriptStorage,
      terminal,
      checkoutCreationDraft,
      title,
      identity,
      attestedContext,
      memoryEnabled,
      approvalProfileId,
      promptStack,
      managedCreation: authoredManagedCreation,
      discussionParticipant,
      discussionParticipantLaunch: admittedDiscussionLaunch,
      initialInput: authoredInitialInput,
      agentSessionStartupInstructionsV1,
      environmentVariables,
      sessionCreationTag: requestedSessionCreationTag,
      sourceContext,
      legacyMetadataLabel,
      actionCaller,
      callerSurface,
      actionRequestId,
      resumeActionRequest,
      sessionCreationDirectoryApproval,
      workDepth,
      originKind,
      originSessionId,
      originRunId,
      signal,
      } = input;
      let managedTargetPlacement = authoredManagedTargetPlacement;
      const managedCreation = authoredManagedCreation;
      const onboardingInput = continuation?.hostOnboarding
        ? buildHostOnboardingInput(continuation.hostOnboarding) : null;
      const initialInput = onboardingInput?.initialInput ?? authoredInitialInput;
      const prepareSpawn = context?.externalActionExecutionAuthorization?.binding.actionId === 'deployments.prepare';
      const prepareAuthorization = prepareSpawn && input.admittedInput
        && params.externalActionMachineInstallationId && params.externalActionMachineRequestPrivateKey
        ? createPrepareSessionCreationAuthorization({ context: context!, publicInput: input.admittedInput,
          installationId: params.externalActionMachineInstallationId, privateKey: params.externalActionMachineRequestPrivateKey })
        : null;
      const creationAuthorization = prepareSpawn
        ? prepareAuthorization?.ok ? prepareAuthorization.authorization : null
        : context?.externalActionExecutionAuthorization?.binding.actionId === 'discussion.second_opinion.start'
        ? input.admittedInput && params.externalActionMachineInstallationId && params.externalActionMachineRequestPrivateKey
          ? createReviewedSecondOpinionSessionCreationAuthorization({ context, publicInput: input.admittedInput,
            installationId: params.externalActionMachineInstallationId, privateKey: params.externalActionMachineRequestPrivateKey })
          : null
        : admittedCreationAuthorization;
      if ((prepareSpawn || context?.externalActionExecutionAuthorization?.binding.actionId === 'discussion.second_opinion.start') && !creationAuthorization) {
        return { ok: false, errorCode: 'permission_denied', error: 'permission_denied', effectAttempted: false,
          ...(prepareAuthorization?.ok === false ? { details: { reason: prepareAuthorization.reason } } : {}),
          failureCause: readActionFailureCauseV1({ phase: 'session.creation.authorization', errorClass: 'Error', errorCode: 'permission_denied', httpStatus: null }) };
      }
      const birthContext = params.sessionSpawnBirthContext;
      const { projectFiles: effectiveProjectFiles, projectFilesSource } = readSessionPlacementProjectFilesV1(
        sessionPlacement, birthContext?.projectFiles,
      );
      if (managedTargetPlacement && cloudSelection && effectiveProjectFiles?.kind === 'none') {
        managedTargetPlacement = { ...managedTargetPlacement, projectFiles: effectiveProjectFiles };
      }
      const inPlaceSelection = sessionPlacement?.kind === 'in_place' ? sessionPlacement : undefined;
      const inPlaceWorkspace = inPlaceSelection?.workspace;
      const sessionCreationTag = birthContext?.sessionCreationTag ?? requestedSessionCreationTag;
      const startAuthorization = context?.externalActionExecutionAuthorization;
      const authorizedFirstInputTag = startAuthorization?.binding.verifiedPresentSessionSpawnCreationTag;
      const initialInputAuthorization = authorizedFirstInputTag && authorizedFirstInputTag === sessionCreationTag
        && startAuthorization?.binding.machineId === executionTarget.machineId ? startAuthorization : undefined;
      let initialSessionRolesV1 = birthContext?.initialSessionRolesV1 ?? requestedInitialSessionRolesV1;
      let configurationSnapshot = requestedConfigurationSnapshot;
      const discussionParticipantLaunch = discussionParticipant
        ? admittedDiscussionLaunch ?? projectDiscussionModelParticipantLaunchV1(input)
        : undefined;
      const sessionAllowedTools = allowedTools ?? configurationSnapshot?.allowedTools;
      const sessionUnlistedTools = unlistedTools ?? configurationSnapshot?.unlistedTools;
      if (!params.credentials) {
        return { type: 'error', code: 'permission_denied', retryable: false };
      }
      const limitedToken = readProvenLimitedApiToken(context?.externalActionExecutionAuthorization);
      // Its owner allowed the start, not the documents of a lead Session or the Session of a Discussion.
      if (limitedToken && (manager || discussionParticipant) && params.credentials.encryptionUnavailable) return params.credentials.encryptionUnavailable;
      const requesterHttpAuthorization = onboardingInput && context?.externalActionCredential
        && context.externalActionExecutionAuthorization?.binding.actionId === BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1
        ? (request: Readonly<{ method: string; path: string; body?: unknown }>) => {
            const headers = resolveServerRequestHeaders(context, BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1, request);
            if (!headers) throw Object.assign(new Error('Requester HTTP authorization unavailable'), { code: 'permission_denied' });
            return headers;
          }
        : undefined;
      const requesterAccountId = context?.externalActionExecutionAuthorization?.binding.accountId
        ?? context?.externalActionCredential?.accountId;
      const requesterCurrentnessCredentials = requesterAccountId !== readAccountIdFromToken(params.credentials.token)
        ? { ...params.credentials, encryption: null }
        : params.credentials;
      const requesterCredentials = requesterHttpAuthorization ? requesterCurrentnessCredentials : params.credentials;
      const templateOnboardingAdmission = onboardingInput
        ? createTemplateHostOnboardingAdmissionTransport({ credentials: params.credentials,
          ...(params.serverHttpBaseUrl ? { serverHttpBaseUrl: params.serverHttpBaseUrl } : {}),
          ...(requesterHttpAuthorization ? { authorizeRequest: requesterHttpAuthorization } : {}) })
        : undefined;
      const machineAdmissionTransport = templateOnboardingAdmission ?? params.machineAdmissionTransport;
      if (signal?.aborted) {
        return { type: 'error', code: 'cancelled', retryable: true };
      }
      if ((initialInput?.attachments?.length ?? 0) > 0 && actionCaller.kind !== 'plugin') {
        return { type: 'error', code: 'invalid_input', retryable: false };
      }
      const externalRequest = context?.externalActionCredential !== undefined
        || context?.externalActionExecutionAuthorization !== undefined;
      const launchOperationId = context?.operationAcceptance?.operationId;
      const readSpawnAccountCurrentness = (request: Parameters<typeof fetchAccountEncryptionCurrentness>[0]) =>
        measureSessionLaunchPhase('spawn_requester_account_currentness_preflight', { operationId: launchOperationId },
          () => fetchAccountEncryptionCurrentness(request));
      // Another person's Restricted start: Home signed their Account mode into this root, and this
      // Machine may not read their Account. The start consumes that mode and reads nothing.
      const restrictedSpawnAuthorization = context?.externalActionExecutionAuthorization
        && matchesInstalledRestrictedSpawnScope(readRestrictedMachineCredentialScope(params.credentials.token),
          context.externalActionExecutionAuthorization) ? context.externalActionExecutionAuthorization : undefined;
      let accountEncryptionCurrentness = restrictedSpawnAuthorization ? null
        : readRequesterAccountActionContext(context?.externalActionExecutionAuthorization)?.accountEncryptionCurrentness;
      if (externalRequest && accountEncryptionCurrentness === undefined) {
        const authorizationHeaders = requesterHttpAuthorization
          ? requesterHttpAuthorization({ method: 'GET', path: '/v1/account/encryption/currentness' })
          : onboardingInput ? { Authorization: `Bearer ${params.credentials.token}` }
          : resolveServerRequestHeaders(context, 'session.spawn_new', {
          method: 'GET', path: '/v1/account/encryption/currentness',
        });
        if (!authorizationHeaders) {
          return { type: 'error', code: 'permission_denied', retryable: false };
        }
        accountEncryptionCurrentness = await readSpawnAccountCurrentness({
          // A signed requester read cannot borrow the installed custodian's
          // custody. Prepared requester material is already admitted above.
          credentials: requesterCurrentnessCredentials,
          token: params.credentials.token,
          ...(params.serverHttpBaseUrl ? { serverBaseUrl: params.serverHttpBaseUrl } : {}),
          authorizationHeaders,
          ...(signal ? { signal } : {}),
        });
      }
      if (initialInput && !machineAdmissionTransport) {
        // New Sessions use persisted Account mode, never the parent's mode or
        // credential key presence. Existing Session sends read their own mode.
        const { buildSessionSpawnInitialInputAdmissionForLocalIdV1, requiresMachineAdmissionForSessionInput } = await import("@/session/services/sessionInputAdmissionIdentity");
        const accountEncryptionMode = restrictedSpawnAuthorization
          ? restrictedSpawnAuthorization.binding.accountEncryptionMode === 'plain' ? 'plain' : 'e2ee'
          : (accountEncryptionCurrentness ??= await readSpawnAccountCurrentness({
            credentials: params.credentials, token: params.credentials.token,
            ...(params.serverHttpBaseUrl ? { serverBaseUrl: params.serverHttpBaseUrl } : {}),
            ...(signal ? { signal } : {}),
          })).mode;
        const { inputAdmission } = onboardingInput?.buildInitialInputHandoff?.(sessionCreationTag)
          ?? buildSessionSpawnInitialInputAdmissionForLocalIdV1({
          actionCaller,
          callerSurface,
          callerAuthority: context?.authority,
          ...(context?.actionRequestAttributionV1 ? { actionRequestAttributionV1: context.actionRequestAttributionV1 } : {}),
          // Only admission facts are inspected here; the creator owns the
          // actual first-input local id after settling the Session identity.
          localId: sessionCreationTag,
        });
        if (requiresMachineAdmissionForSessionInput({
          request: inputAdmission.request,
          mode: accountEncryptionMode,
          ...(context?.externalActionExecutionAuthorization
            ? { callerInputAuthorization: context.externalActionExecutionAuthorization }
            : {}),
        })) {
          const [{ MachineAdmissionTransportUnavailableError }, { SPAWN_SESSION_ERROR_CODES }] = await Promise.all([import("@/daemon/machineAdmissionTransport"), import("@/session/shared/spawnSessionContract")]);
          const cause = new MachineAdmissionTransportUnavailableError();
          // Refuse unadmittable protected input before a Session exists.
          throw Object.assign(createActionExecuteFailureError({
            ok: false, errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE, error: cause.message,
          }), { cause });
        }
      }

      if (!isCurrentSessionSpawnExecutionTarget(executionTarget,
        birthContext?.sessionPlacement?.kind === 'machine' ? birthContext.sessionPlacement.target : undefined)) {
        return { type: 'error', code: 'target_unavailable', retryable: false };
      }
      if (inPlaceWorkspace) {
        const authorization = context?.externalActionExecutionAuthorization;
        const installationId = context?.machineAdmission?.installationId ?? params.externalActionMachineInstallationId;
        if (!isSameActionHomeId(inPlaceWorkspace.serverId) || inPlaceWorkspace.controller.machineId !== executionTarget.machineId
          || inPlaceWorkspace.controller.installationId !== installationId) {
          return { type: 'error', code: 'target_unavailable', retryable: false };
        }
        const requester = readRequesterAccountActionContext(authorization);
        const tokenRuntime = authorization && 'credentialId' in authorization.binding && authorization.requesterHttpProjection
          ? { accountAuthorization: authorization, serverId: inPlaceWorkspace.serverId,
            serverHttpBaseUrl: authorization.requesterHttpProjection.serverHttpBaseUrl }
          : null;
        if (externalRequest && !requester && !tokenRuntime) {
          return { type: 'error', code: 'target_unavailable', retryable: false };
        }
        const runtime = requester ? {
          credentials: requester.credentials, serverId: inPlaceWorkspace.serverId, serverHttpBaseUrl: requester.serverHttpBaseUrl,
          sessionCustody: { serverId: inPlaceWorkspace.serverId, serverHttpBaseUrl: requester.serverHttpBaseUrl,
            accountId: requester.authorization.binding.accountId, isCurrent: () => requester.isCurrent() },
        } : tokenRuntime ?? { credentials: params.credentials, serverId: inPlaceWorkspace.serverId, serverHttpBaseUrl: machineReferenceServerUrl };
        const { readAcceptedManagedWorkspaceRef } = await import('@/workspaces/acceptedManagedWorkspace');
        try {
          const accepted = await readAcceptedManagedWorkspaceRef(runtime, inPlaceWorkspace, signal ?? new AbortController().signal);
          signal?.throwIfAborted();
          if (!accepted) return { type: 'error', code: 'target_unavailable', retryable: false };
          managedTargetPlacement = { managedId: accepted.ref.managedId, workspaceRoot: accepted.ref.rootPath };
        } catch (error) {
          if (signal?.aborted) return { type: 'error', code: 'cancelled', retryable: true };
          return { type: 'error', code: 'target_unavailable', retryable: false,
            failureCause: projectActionFailureCauseV1(error, 'project_rows.read', { allowUnknownErrorCode: true }) };
        }
      }
      if (managedCreation) {
        // The retained resource is a private preset fact. A public read may
        // establish placement but cannot prove this Session may use it.
        if (!params.credentials) {
          return { type: 'error', code: 'target_unavailable', retryable: false };
        }
        try {
          const { readManagedMachineFull } = await import("@/machines/managed/readManagedMachine");
          const retained = await readManagedMachineFull({ credentials: params.credentials,
            serverHttpBaseUrl: machineReferenceServerUrl, homeId: managedCreation.homeId,
            managedId: managedCreation.managedId, signal,
            ...(context?.externalActionExecutionAuthorization
              ? { authorization: context.externalActionExecutionAuthorization } : {}),
          });
          if (retained.homeId !== managedCreation.homeId || retained.id !== managedCreation.managedId
            || !sameStrictJsonValue(retained.controller, managedCreation.controller)
            || retained.creationState !== 'active' || retained.archivedAt !== undefined
            || retained.allocation !== 'bound' || !retained.resource
            || (retained.enrolledMachineId !== executionTarget.machineId
              && !(retained.acquisitionMode === 'resource-bound'
                && retained.controller?.machineId === executionTarget.machineId
                && retained.custodianAccountId === (context?.externalActionExecutionAuthorization?.binding.accountId
                  ?? readAccountIdFromToken(params.credentials.token))))) {
            return { type: 'error', code: 'invalid_input', retryable: false };
          }
        } catch (error) {
          const failureCause = projectActionFailureCauseV1(error, 'session.managed_target');
          return isAuthenticationError(error)
            ? { type: 'error', code: 'permission_denied', retryable: false, failureCause }
            : { type: 'error', code: 'spawn_failed', retryable: true, failureCause };
        }
      }
      const normalizedActionRequestId = normalizeStringValue(actionRequestId);
      if (resumeActionRequest === true && !normalizedActionRequestId) {
        return { type: 'error', code: 'invalid_input', retryable: false };
      }
      const [{ createStableSpawnNonce }, { buildSessionCreationCorrespondence }] = await Promise.all([import("@/session/shared/spawnNonce"), import("@/session/shared/sessionCreationCorrespondence")]);
      const spawnNonce = birthContext?.spawnNonce ?? (normalizedActionRequestId
        ? createStableSpawnNonce('session.spawn_new.action', { actionRequestId: normalizedActionRequestId })
        : undefined);

      const directTargetTransport = params.sessionSpawnDirectTargetTransport?.machineId === executionTarget.machineId
        ? params.sessionSpawnDirectTargetTransport : undefined;
      // The receiving daemon resolves unset facets once. UI preview values
      // already sent by New Session are explicit choices; file policy locks
      // still win at this canonical effect owner.
      const admittedRequester = readRequesterAccountActionContext(context?.externalActionExecutionAuthorization);
      // A signed no-box request has public defaults authority, but no private
      // Account reader. Never borrow the installed custodian's preferences.
      const retainedDefaults = sourceContext !== undefined || retainedProviderId !== undefined;
      const defaultsCustody = !retainedDefaults && canReadPrivateSessionDefaults(params.credentials, context)
        ? resolveRequesterSessionDefaultsCustody({
          authorization: context?.externalActionExecutionAuthorization, credentials: params.credentials,
          operationContext: params.savedSecretOperationContext,
        })
        // The preparation in this process already read this Account's own Settings for the start.
        : !retainedDefaults && readSessionCreationAccountSettingsContext(context?.sessionCreationDefaults)
          ? { credentials: params.credentials, operation: undefined, settingsWithheld: false } : null;
      const defaultsCredentials = defaultsCustody?.credentials ?? params.credentials;
      const defaultsOperation = defaultsCustody?.operation;
      const reviewedIsolation = (context as SpawnIsolationContext | undefined)?.[admittedSpawnIsolation];
      const needsMachineMetadata = !reviewedIsolation && !leavesMachineIsolationPolicy(input, context);
      const readTargetMachine = async () => {
        const { ApiClient } = await import('@/api/api');
        const api = await ApiClient.create(defaultsCredentials);
        return await runWithServerHttpBaseUrl(machineReferenceServerUrl,
          () => api.getMachine(executionTarget.machineId, {
            ...(context?.externalActionExecutionAuthorization ? { authorization: context.externalActionExecutionAuthorization } : {}),
            effectActionId: SESSION_SPAWN_NEW_ACTION_ID_V1, ...(signal ? { signal } : {}),
          }));
      };
      // The signed and restricted routes may use different authority for capability
      // negotiation and private content. An ordinary start reads one publication.
      const shareMachinePublication = !directTargetTransport && needsMachineMetadata && !externalRequest
        && readRestrictedMachineCredentialScope(defaultsCredentials.token) === undefined;
      let targetMachine: Awaited<ReturnType<typeof readTargetMachine>> = null;
      let placementOriginSupported = Boolean(directTargetTransport);
      let authoringOriginSupported = Boolean(directTargetTransport);
      let secretReferenceOverlaySupported = Boolean(directTargetTransport);
      if (onboardingInput || !directTargetTransport) {
        let targetCapabilityProjection: Awaited<ReturnType<typeof readMachineOperationProtocolCapabilitiesV1>>;
        try {
          if (shareMachinePublication) {
            targetMachine = await readTargetMachine();
            const capabilities = targetMachine?.operationProtocolCapabilities;
            const revision = targetMachine?.operationProtocolCapabilitiesRevision;
            targetCapabilityProjection = capabilities && revision != null ? { capabilities, revision } : null;
          } else {
            const { readMachineOperationProtocolCapabilitiesV1 } = await import("@/api/machine/machineOperationProtocolCapabilities");
            targetCapabilityProjection = await readMachineOperationProtocolCapabilitiesV1({
              credentials: params.credentials,
              machineId: executionTarget.machineId,
              ...(requesterHttpAuthorization ? { authorizeRequest: requesterHttpAuthorization } : {}),
              ...(signal ? { signal } : {}),
            });
          }
        } catch (error) {
          const failureCause = projectActionFailureCauseV1(error, 'session.target_capabilities');
          const spawnMayHaveBeenAccepted = hasPossiblyAcceptedSpawnNonce(error);
          if (signal?.aborted) {
            if (spawnMayHaveBeenAccepted) {
              return {
                type: 'pending',
                retryWithSameCreationKey: true,
                outcome: 'unknown',
              };
            }
            return { type: 'error', code: 'cancelled', retryable: true, failureCause };
          }
          if (isAuthenticationError(error)) {
            return { type: 'error', code: 'permission_denied', retryable: false, failureCause };
          }
          if (shareMachinePublication && readRecord(error).code === 'machine_content_key_unavailable') {
            return { type: 'error', code: 'target_unavailable', retryable: true, failureCause };
          }
          return { type: 'error', code: 'machine_offline', retryable: true, failureCause };
        }
        if (
          !targetCapabilityProjection
          || !supportsMachineOperationProtocolCapabilityV1(
            targetCapabilityProjection.capabilities,
            'sessionSpawn',
          )
        ) {
          if (initialSessionRolesV1 !== undefined) {
            return {
              type: 'error', code: 'update_required', retryable: false,
              details: {
                kind: 'update_required', operation: 'session.spawn_new', component: 'daemon',
                reason: 'session_roles_snapshot_update_required',
              },
            };
          }
          if (initialAccess !== undefined || primaryTeamId !== undefined) {
            return {
              type: 'error', code: 'update_required', retryable: false,
              details: new SessionInitialAccessUpdateRequiredError('daemon').details,
            };
          }
          return incompatibleSessionSpawnTarget('session_spawn_protocol_unavailable');
        }
        placementOriginSupported = supportsMachineOperationProtocolCapabilityV1(
          targetCapabilityProjection.capabilities,
          'sessionSpawnPlacementOrigin',
        );
        authoringOriginSupported = supportsMachineOperationProtocolCapabilityV1(
          targetCapabilityProjection.capabilities,
          'sessionSpawnAuthoringOrigin',
        );
        secretReferenceOverlaySupported = supportsMachineSessionSpawnProtocolVersionV1(
          targetCapabilityProjection.capabilities,
          2,
        );
      }
      if (authoringOrigin !== undefined && !authoringOriginSupported) {
        return { type: 'error', code: 'update_required', retryable: false,
          details: { kind: 'update_required', operation: 'session.spawn_new', component: 'daemon',
            reason: 'session_spawn_authoring_origin_update_required' } };
      }
      if (secretReferenceOverlay && !secretReferenceOverlaySupported) {
        return {
          type: 'error',
          code: 'update_required',
          retryable: false,
          details: {
            kind: 'update_required',
            operation: 'session.spawn_new',
            component: 'daemon',
            reason: 'session_secret_reference_overlay_update_required',
          },
        };
      }

      const retainedSettings = defaultsOperation?.readSnapshot();
      if (defaultsOperation && !retainedSettings) {
        return { type: 'error', code: 'permission_denied', retryable: false };
      }
      const defaultsContext = defaultsCustody && !defaultsCustody.settingsWithheld ? retainedSettings ?? readSessionCreationAccountSettingsContext(context?.sessionCreationDefaults)
        ?? await runWithServerHttpBaseUrl(machineReferenceServerUrl,
        () => bootstrapAccountSettingsContext({ credentials: defaultsCredentials, mode: 'blocking', publication: 'invocation',
          deps: { applySideEffects: () => undefined }, ...(signal ? { signal } : {}) })) : null;
      const operation = defaultsContext ? defaultsOperation ?? createInvocationSavedSecretOperationContextV1({
        credentials: defaultsCredentials, snapshot: defaultsContext, serverHttpBaseUrl: machineReferenceServerUrl,
        isCurrent: async () => admittedRequester ? admittedRequester.isCurrent()
          : params.isCredentialCurrent ? params.isCredentialCurrent()
          : sameAccountSignIn((await readStoredCredentials())?.token ?? '', defaultsCredentials.token),
      }) : null;
      const poolSettings = defaultsContext?.settings ?? accountSettingsParse({});
      const poolRefusal = (errorCode: string): SessionSpawnNewResultV1 => ({
        type: 'error', code: 'target_unavailable', retryable: false,
        failureCause: readActionFailureCauseV1({ phase: 'session.multi_provider_pool', errorClass: 'Error', errorCode, httpStatus: null }),
      });
      const authoredModel = readSessionSpawnModelChoice(poolAuthoring ?? {
        modelSelection: requestedModelSelection, configuration: configurationSnapshot, teamCredentialBindings,
      }, originalAgentTarget);
      const authIntent = poolAuthoring?.connectedServicesAuthIntent;
      const intentBindings = authIntent?.kind === 'connected' && authIntent.serviceId && authIntent.selection
        ? resolveConnectedServicesLaunchAuth({ intent: authIntent, inventory: null,
          supportedServiceIds: [readBuiltInLegacyConnectedAccountServiceKeyIngress(authIntent.serviceId) ?? authIntent.serviceId] })
        : authIntent?.kind === 'native' ? null : undefined;
      const poolSelection = resolveSessionSpawnMultiProviderPool({
        settings: poolSettings,
        poolSnapshot: context?.sessionCreationDefaults?.multiProviderPool,
        poolId: retainedDefaults ? null : multiProviderPoolId,
        authoredAgent: context?.sessionCreationDefaults
          ? context.sessionCreationDefaults.authoredChoices.agentTarget : originalAgentTarget,
        authoredModelId: poolAuthoring?.modelSelectionInput?.modelId ?? authoredModel?.ref.modelId,
        authoredOptions: configurationSnapshot?.options,
        authoredBindings: intentBindings !== undefined ? intentBindings
          : birthContext?.connectedServices === null ? null : poolAuthoring ? poolAuthoring.connectedServices : requestedConnectedServices,
        authoredProviderBinding: (authoredModel ? 'source' in authoredModel.ref
          ? authoredModel.ref.source !== 'native' : authoredModel.ref.providerConnectionId !== null : false)
          || poolAuthoring?.modelSelectionInput?.providerConnectionId != null
          || authIntent?.kind === 'connected' && intentBindings === undefined
          || teamCredentialBindings?.some(binding => binding.slot.kind === 'provider_model' || binding.slot.kind === 'connected_service_purpose') === true,
      });
      if (poolSelection.kind === 'refused') return poolRefusal(poolSelection.errorCode);
      if (poolSelection.kind === 'pool' && !directTargetTransport) {
        if (!input.admittedInput || !poolAuthoring || !defaultsCustody || context?.externalActionExecutionAuthorization) {
          return poolRefusal('multi_provider_pool_launch_admission_unavailable');
        }
        try {
          const { dispatchRequesterSessionSpawnNewRpc } = await import('@/session/transport/rpc/machineRpc');
          const dispatched = await dispatchRequesterSessionSpawnNewRpc({ credentials: defaultsCredentials,
            input: input.admittedInput, context, serverId: executionTarget.serverId, serverUrl: machineReferenceServerUrl,
            serverIdentityId: params.serverIdentityId ?? context?.serverIdentityId,
            poolAuthoring: { ...poolAuthoring, executionTarget, creationKey: input.creationKey,
              multiProviderPoolId: poolSelection.pool.id },
          });
          if (dispatched) return dispatched.ok ? dispatched.result : dispatched;
        } catch (error) {
          signal?.throwIfAborted();
          return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
            failureCause: projectActionFailureCauseV1(error, 'session.requester_dispatch') };
        }
        return poolRefusal('multi_provider_pool_launch_admission_unavailable');
      }
      const homeActions = createAccountServerActionDeps({ token: defaultsCredentials.token, credentials: defaultsCredentials,
        serverId: executionTarget.serverId, serverHttpBaseUrl: machineReferenceServerUrl,
        serverIdentityId: params.serverIdentityId, externalActionMachineInstallationId: params.externalActionMachineInstallationId,
        externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey });
      const contextLoader = createCliManagedSessionDefaultsContextLoader({ credentials: defaultsCredentials,
        serverId: executionTarget.serverId, serverHttpBaseUrl: machineReferenceServerUrl, context,
        serverIdentityId: params.serverIdentityId, externalActionMachineInstallationId: params.externalActionMachineInstallationId,
        externalActionMachineRequestPrivateKey: params.externalActionMachineRequestPrivateKey,
        ...(signal ? { signal } : {}) });
      const { createSpawnConnectedServicesTeamResourceCatalogResolver } = await import('@/session/services/spawnConnectedServicesDefaults');
      let openedMachineMetadata = reviewedIsolation?.metadata;
      if (needsMachineMetadata) {
        if (directTargetTransport?.readMachineMetadataSnapshot) {
          const snapshot = directTargetTransport.readMachineMetadataSnapshot();
          if (snapshot.status !== 'ready') return { type: 'error', code: 'target_unavailable', retryable: true };
          openedMachineMetadata = snapshot.metadata;
        } else {
          try {
            const machine = shareMachinePublication ? targetMachine : await readTargetMachine();
            if (!machine) return { type: 'error', code: 'target_unavailable', retryable: true };
            openedMachineMetadata = machine.metadata;
            if (!openedMachineMetadata || typeof openedMachineMetadata !== 'object' || Array.isArray(openedMachineMetadata)) {
              return { type: 'error', code: 'target_unavailable', retryable: true };
            }
          } catch (error) {
            signal?.throwIfAborted();
            const failureCause = projectActionFailureCauseV1(error, 'session.target_metadata');
            return isAuthenticationError(error)
              ? { type: 'error', code: 'permission_denied', retryable: false, failureCause }
              : { type: 'error', code: 'target_unavailable', retryable: true, failureCause };
          }
        }
      }
      const machineIsolation = readMachineIsolationV1(openedMachineMetadata);
      const signedActionBinding = context?.externalActionExecutionAuthorization?.binding;
      const prepareLaunchRoute = async (pool: MultiProviderPoolLaunchRoute | undefined) => {
        const agentTarget = pool?.model.agentTarget ?? originalAgentTarget;
        let candidateConfiguration = configurationSnapshot;
        let resolvedAgentTarget: Awaited<ReturnType<typeof readSessionCreationAgentTarget>>;
        try {
          resolvedAgentTarget = await readSessionCreationAgentTarget({ agentTarget, executionTarget, context: context ?? {},
            localMachineId: params.sessionSpawnDirectTargetTransport?.machineId ?? params.machineActionDirectTargetTransport?.machineId,
            readMachineAgentProjection,
          });
        } catch (error) {
          const { projectAccountPluginCensusLaunchError } = await import('@/plugins/projection/registry/builtIn/enablement');
          const launchError = projectAccountPluginCensusLaunchError(error);
          if (!launchError) throw error;
          const { projectSessionSpawnFailure } = await import('./projectSessionSpawnFailure');
          return { ok: false as const, result: projectSessionSpawnFailure({ errorCode: 'spawn_failed', errorMessage: launchError.message, errorDetail: launchError }) };
        }
        if (!resolvedAgentTarget) {
          return { ok: false as const, result: { type: 'error' as const, code: 'target_unavailable' as const, retryable: false,
            failureCause: readActionFailureCauseV1({ phase: 'session.agent_target', errorClass: 'Error', errorCode: 'agent_contribution_unavailable', httpStatus: null }) } };
        }
        let selectedRuntimeSource;
        let hasNativeCloudCustody = false;
        if (cloudSelection) {
          const { resolveBackendEngineAdapterResolution } = await import('@/agent/runtime/registry/engineRegistry');
          const resolution = await resolveBackendEngineAdapterResolution(undefined, { agentTarget });
          selectedRuntimeSource = resolution?.executionSurfaces.resolveCloudSource?.(cloudSelection);
          if (!selectedRuntimeSource) {
            return { ok: false as const, result: { type: 'error' as const, code: 'invalid_input' as const, retryable: false } };
          }
          hasNativeCloudCustody = hasInstalledRuntimeAccountCustody(context?.machineAdmission, context?.externalActionExecutionAuthorization);
          // Retained Sessions require continuity with the custodian.
          const needsNativeCustody = retainedProviderId !== undefined
            || (!selectedRuntimeSource.cloudCredentialPurpose && !selectedRuntimeSource.cloudCliCredentialPurpose);
          if (needsNativeCustody && !hasNativeCloudCustody) {
            return { ok: false as const, result: { type: 'error' as const, code: 'permission_denied' as const, retryable: false } };
          }
        }
        if (pool && !resolvedAgentTarget.connectedAccountServiceIds.includes(pool.serviceId)) {
          return { ok: false as const, result: poolRefusal('multi_provider_pool_selection_incompatible') };
        }
        const poolBindings = pool ? resolveConnectedServicesLaunchAuth({
          intent: { kind: 'connected', serviceId: pool.serviceId, selection: 'group', id: pool.groupId },
          supportedServiceIds: [pool.serviceId], inventory: null,
        }) : null;
        const poolModelSelection = pool ? {
          v: 1 as const,
          ref: { agentTargetKey: buildBackendTargetKeyV2(agentTarget), providerConnectionId: null, modelId: pool.model.modelId },
          updatedAt: requestedModelSelection?.updatedAt ?? candidateConfiguration?.model.updatedAtMs ?? 0,
        } : undefined;
        if (poolModelSelection && pool?.model.effort) {
          const { optionId, valueId } = pool.model.effort;
          const updatedAtMs = poolModelSelection.updatedAt;
          candidateConfiguration = {
            ...candidateConfiguration,
            mode: candidateConfiguration?.mode ?? { value: null, updatedAtMs },
            model: { value: poolModelSelection.ref.modelId, updatedAtMs, selectionSource: 'explicit' },
            permissionIntent: candidateConfiguration?.permissionIntent ?? { value: null, updatedAtMs },
            options: { ...candidateConfiguration?.options, [optionId]: { value: valueId, updatedAtMs } },
          };
        }
        const defaultsSnapshot = operation?.readSnapshot();
        let defaultsSettings = pool ? poolSettings : defaultsSnapshot?.settings ?? poolSettings;
        const defaults = await resolveSessionSpawnManagedDefaults({ executionTarget, agentTarget, projectContext,
          approvalProfileId, primaryTeamId, initialAccess, teamCredentialBindings,
          permissionMode: requestedPermissionMode, modelSelection: poolModelSelection ?? requestedModelSelection,
          configuration: candidateConfiguration,
          connectedServices: poolBindings ?? (birthContext?.connectedServices === null ? null : requestedConnectedServices),
          identity, attestedContext, isolationOverride, sourceContext,
          ...(input.sessionPlacement ? { sessionPlacement: input.sessionPlacement } : {}) }, {
          agentId: resolvedAgentTarget.agentId,
          sessionSource: selectedRuntimeSource?.descriptor.agent.source === 'cloud'
            || birthContext?.runtimeDescriptorV1?.agent.source === 'cloud' ? 'cloud' : 'local',
          get accountSettings() { return defaultsCustody?.settingsWithheld ? null : defaultsSettings; },
          openedMachineMetadata, startContext: context, admittedInput: input.admittedInput,
          ...(context?.sessionCreationDefaults ? { capturedContext: context.sessionCreationDefaults.context,
            authoredChoices: context.sessionCreationDefaults.authoredChoices,
            unavailableDefaults: context.sessionCreationDefaults.unavailableDefaults } : {}),
          ...(birthContext?.sessionPlacement ? { admittedWorkflowPlacement: birthContext.sessionPlacement } : {}),
          nativeSandboxAvailable: resolvedAgentTarget.nativeSandboxAvailable, machineIsolation,
          purposeCatalog: defaultsSnapshot?.connectedPurposeCatalog,
          ...(operation ? { readPurposeCatalog: async () => {
            const catalog = await requireSessionSpawnConnectedServicesPurposeCatalog({
              credentials: defaultsCredentials, operationContext: operation, signal,
            });
            // First activation may publish settings while retiring a legacy purpose source.
            if (!pool) defaultsSettings = operation.readSnapshot()?.settings ?? poolSettings;
            return catalog;
          } } : {}),
          organizationPolicy: configuration.organizationPolicy,
          ...contextLoader,
          resolveTeamCredentialResourceCatalog: createSpawnConnectedServicesTeamResourceCatalogResolver({
            homeDomainAction: request => homeActions.homeDomainAction!({ ...request, context: context ?? request.context }),
            serverId: executionTarget.serverId,
            accountId: readAccountIdFromToken(defaultsCredentials.token) ?? '',
            ...(signedActionBinding?.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
              ? { executionMachineId: signedActionBinding.machineId } : {}),
          }),
          ...(signal ? { signal } : {}),
        });
        // The receiving daemon was admitted once; organization placement can refuse it.
        if (defaults.placement.lock && !context?.managedContinuationSessionCreationTag && (defaults.placement.value?.kind === 'machine'
          ? !sameStrictJsonValue(defaults.placement.value.target, executionTarget)
          : !context?.sessionCreationDefaults?.managedPresetAcquisition)) {
          return { ok: false as const, result: { type: 'error' as const, code: 'permission_denied' as const, retryable: false } };
        }
        const { modelSelection, connectedServices } = defaults;
        const cloudCredentialPurpose = selectedRuntimeSource?.cloudCredentialPurpose;
        const cloudAccountService = cloudCredentialPurpose && defaults.selectedPurposes.find(selection =>
          qualifiedPurposeKey(selection.purpose) === qualifiedPurposeKey(cloudCredentialPurpose))?.service;
        const cloudAccount = cloudAccountService
          && connectedServices.bindingsByServiceId[buildQualifiedPluginContributionKey(cloudAccountService)];
        if (cloudCredentialPurpose && (!cloudAccount || cloudAccount.source === 'native')) {
          const { resolveAgentDisplayTitle } = await import('@/agent/catalog/agentDisplayTitle');
          const agent = resolveAgentDisplayTitle(resolvedAgentTarget.agentId) ?? resolvedAgentTarget.agentId;
          return { ok: false as const, result: { type: 'error' as const, code: 'spawn_failed' as const, retryable: false, launchError: {
            kind: 'launch_error' as const, code: 'cloud_account_required',
            message: `No account is chosen for ${agent} in the cloud, and one chosen for your computer isn't used there. In the App, open Settings > Agents > ${agent} and choose an account in the cloud row (the same one works), or name one for this start in connectedServices.`,
          } } };
        }
        const cloudCliCredentialPurpose = selectedRuntimeSource?.cloudCliCredentialPurpose;
        if (cloudCliCredentialPurpose
          && !hasNativeCloudCustody
          && !defaults.selectedPurposes.some(selection => selection.target?.kind === 'account'
            && qualifiedPurposeKey(selection.purpose) === qualifiedPurposeKey(cloudCliCredentialPurpose))) {
          return { ok: false as const, result: { type: 'error' as const, code: 'permission_denied' as const, retryable: false } };
        }
        if (pool && poolModelSelection) {
          const binding = connectedServices?.bindingsByServiceId[pool.serviceId];
          if (!sameStrictJsonValue(modelSelection?.ref ?? null, poolModelSelection.ref)
            || binding?.source !== 'connected' || binding.selection !== 'group' || binding.groupId !== pool.groupId) {
            return { ok: false as const, result: poolRefusal('multi_provider_pool_selection_incompatible') };
          }
        }
        let poolLaunchAccountAdmission: MultiProviderPoolLaunchAccountAdmission | undefined;
        const admitPoolRoute = directTargetTransport?.admitMultiProviderPoolLaunchRoute;
        if (pool) {
          const requesterAccountId = readAccountIdFromToken(defaultsCredentials.token);
          if (!requesterAccountId || !connectedServices || !admitPoolRoute) {
            return { ok: false as const, result: poolRefusal('multi_provider_pool_launch_admission_unavailable') };
          }
          try {
            const admitted = await admitPoolRoute({ requesterAccountId, agentId: resolvedAgentTarget.agentId,
              modelId: pool.model.modelId, bindings: connectedServices, teamCredentialBindings: defaults.teamCredentialBindings,
              creationTag: sessionCreationTag, ...(signal ? { signal } : {}) }, params.requesterSessionBootstrap);
            if (admitted.kind === 'exhausted') return { ok: false as const, exhausted: true as const };
            poolLaunchAccountAdmission = admitted.launchAccountAdmission;
          } catch (error) {
            signal?.throwIfAborted();
            const { buildConnectedServiceCredentialSpawnErrorResult } =
              await import('@/daemon/connectedServices/diagnostics/buildConnectedServiceDiagnosticSpawnErrorResult');
            const detail = buildConnectedServiceCredentialSpawnErrorResult({ agentId: resolvedAgentTarget.agentId, error });
            if (!detail) return { ok: false as const, result: poolRefusal('multi_provider_pool_launch_admission_unavailable') };
            const { projectSessionSpawnFailure } = await import('./projectSessionSpawnFailure');
            return { ok: false as const, result: projectSessionSpawnFailure(detail) };
          }
        }
        return { ok: true as const, pool, resolvedAgentTarget, agentTarget, defaults, defaultsSettings,
          configuration: candidateConfiguration, poolLaunchAccountAdmission, selectedRuntimeSource };
      };

      let launchRoute: Extract<Awaited<ReturnType<typeof prepareLaunchRoute>>, { ok: true }> | undefined;
      for (const candidate of poolSelection.kind === 'pool' ? poolSelection.routes : [undefined]) {
        const plannedRoute = await prepareLaunchRoute(candidate);
        if (!plannedRoute.ok) {
          if ('exhausted' in plannedRoute) continue;
          return plannedRoute.result;
        }
        launchRoute = plannedRoute;
        break;
      }
      if (!launchRoute) return poolRefusal('multi_provider_pool_no_eligible_leg');
      const { pool, resolvedAgentTarget, agentTarget, defaults, defaultsSettings, poolLaunchAccountAdmission, selectedRuntimeSource } = launchRoute;
      const { backendTarget } = resolvedAgentTarget;
      if (defaults.connectedServicesDefaultWarning) {
        logger.warn('[Session creation] Default Connected Accounts unavailable for Team launch', defaults.connectedServicesDefaultWarning);
      }
      const { permissionMode, modelSelection, connectedServices } = defaults;
      configurationSnapshot = launchRoute.configuration;
      const runtimeDescriptorV1 = selectedRuntimeSource?.descriptor ?? birthContext?.runtimeDescriptorV1;
      const retainsConfiguration = sourceContext !== undefined || retainedProviderId !== undefined;
      const selectedApprovalProfileId = retainsConfiguration ? approvalProfileId : defaults.approvalProfileId;
      const selectedApprovalProfileTeamOrGroupDerived = defaults.approvalProfileTeamOrGroupDerived;
      // An absent managed default must not author a Team choice for a private birth.
      const selectedPrimaryTeamId = defaults.primaryTeamId === null ? primaryTeamId : primaryTeamId ?? defaults.primaryTeamId;
      const configurationWithNativeSandbox = (nativeSandbox: typeof defaults.nativeSandbox) =>
        withSessionNativeSandbox(configurationSnapshot, nativeSandbox);
      configurationSnapshot = configurationWithNativeSandbox(defaults.nativeSandbox);
      // Root starts have no lead snapshot. Bind the selected Account role at
      // the native spawn owner before the launch contract drops Action roleId.
      if (roleId && initialSessionRolesV1 === undefined) {
        // A start that brings its person's Roles uses only those: this computer can't open their Account.
        const carrier = startAuthorization && readRestrictedSessionBirthCarrier(startAuthorization);
        // Another person's start without Roles never takes this computer's Account's in their place.
        const brought: RequesterRolesV1 | undefined = (startAuthorization && readStartRoles(startAuthorization))
          ?? (restrictedSpawnAuthorization && restrictedSpawnAuthorization.binding.accountId !== restrictedSpawnAuthorization.binding.custodianAccountId
            ? { changes: { status: 'ready', overrides: {} }, own: { status: 'ready', entries: [] }, leftOut: [] } : undefined);
        // Without that person's sign-in it brings only the Role it starts with.
        if (brought && !carrier?.birth.credentials && listRequesterRoleIdsV1(brought).some(id => id !== roleId)) {
          return { ok: false, errorCode: 'role_target_unavailable', error: 'role_target_unavailable' };
        }
        if (!brought) await prepareAccountRoleOverrides(signal);
        const inventory = brought ? readRequesterRoleSourcesV1(brought) : await readRoleSources(signal);
        const leftOut = listRolesLeftOutV1(inventory).find(entry => entry.roleId === roleId);
        if (leftOut) return createRoleLeftOutFailureV1(leftOut);
        const overrides = brought ? readRequesterRoleOverridesV1(brought) : readAccountRoleOverrides();
        if (overrides.status !== 'ready') return { ok: false, errorCode: 'account_role_overrides_unavailable', error: 'account_role_overrides_unavailable' };
        if (roleSourcesUnavailableV1(inventory)) return { ok: false, errorCode: 'role_source_incomplete', error: 'role_source_incomplete' };
        const roles = resolveRolesSnapshotV1({ roleSourceInventory: inventory, settingsOverrides: overrides.overrides,
          defaultEngine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget),
            ...(modelSelection?.ref.modelId ? { modelId: modelSelection.ref.modelId } : {}) },
        });
        if (!roles[roleId]) {
          const code = inventory.status === 'ready' ? 'role_target_unavailable' : 'role_source_incomplete';
          return { ok: false, errorCode: code, error: code };
        }
        initialSessionRolesV1 = { roleId, overrides: {}, sessionRoles: roles, notes: '' };
      }
      if (signal?.aborted) {
        return { type: 'error', code: 'cancelled', retryable: true };
      }
      const resolvedConnectedServices = connectedServices;
      const resolvedConnectedServicesUpdatedAt = defaults.connectedServicesUpdatedAt;
      const resolvedTeamCredentialBindings = defaults.teamCredentialBindings;
      const normalizedPlacement =
        normalizeSessionCreationOrganizationPlacementV1(organizationPlacement);
      const normalizedTerminal = terminal === undefined
        ? undefined
        : SessionAuthoringTerminalV1Schema.safeParse(terminal);
      if (normalizedTerminal !== undefined && !normalizedTerminal.success) {
        return { type: 'error', code: 'invalid_input', retryable: false };
      }
      const spawnTerminal = projectSessionAuthoringTerminalForSpawn(normalizedTerminal?.data);
      const normalizedConfigurationOverrides = configurationSnapshot
        ? buildAcpConfigOptionOverridesV1({
            updatedAt: Math.max(
              configurationSnapshot.mode.updatedAtMs,
              configurationSnapshot.model.updatedAtMs,
              configurationSnapshot.permissionIntent.updatedAtMs,
              ...Object.values(configurationSnapshot.options).map((entry) => entry.updatedAtMs),
            ),
            overrides: Object.fromEntries(
              Object.entries(configurationSnapshot.options).map(([key, entry]) => [
                key,
                { updatedAt: entry.updatedAtMs, value: entry.value },
              ]),
            ),
          })
        : undefined;
      const resolvedModelSelection = modelSelection;
      // A caller's permission limit is checked against Default when the start names no mode. The start and its record
      // name it, so no saved choice fills in another one, now or when the Session is started again.
      // A cloud start is recorded the same way, once this person's saved choices were read and hold none: the Agent
      // follows its own cloud policy only for a Default that the start names.
      const startsCloudOnDefault = runtimeDescriptorV1?.agent.source === 'cloud'
        && defaultsContext !== null && defaultsContext.source !== 'none' && !defaults.unavailableDefaults;
      const resolvedPermissionMode = permissionMode
        ?? (callerInputConstraints?.permissionModes || startsCloudOnDefault ? 'default' as const : undefined);
      const resolvedAgentModeId = agentModeId
        ?? configurationSnapshot?.mode.value
        ?? undefined;
      const startupInstructionsMarker = agentSessionStartupInstructionsV1
        ? {
            v: agentSessionStartupInstructionsV1.v,
            id: agentSessionStartupInstructionsV1.id,
            revision: agentSessionStartupInstructionsV1.revision,
          }
        : null;
      // Resolve policy once. A retained Session may rejoin despite a later policy
      // refusal, so the fresh-only callback consumes the captured outcome.
      const isolationDecision = reviewedIsolation?.decision ?? captureSpawnIsolation(defaults.resolveIsolation);
      const prepareProjectFiles = needsEnrolledSessionProjectFilesOpenV1({ placement: sessionPlacement,
        projectFiles: effectiveProjectFiles, executionTarget });
      // The captured source path belongs to its Machine. Only the target owner
      // selects the new execution root, including a policy-selected sandbox.
      const targetDirectoryIntent = inPlaceWorkspace || prepareProjectFiles ? { kind: 'managed' as const } : directory;
      const targetPreparation: SessionSpawnTargetPreparation = !inPlaceWorkspace && context?.sessionCreationPreparedTarget
        ? { ok: true, preparedTarget: context.sessionCreationPreparedTarget }
        : await prepareSessionSpawnTarget({
          executionTarget,
          directory: targetDirectoryIntent,
          sessionCreationTag,
          ...(context ? { context } : {}),
          ...(checkoutCreationDraft !== undefined ? { checkoutCreationDraft } : {}),
          ...(signal ? { signal } : {}),
        });
      if (!targetPreparation.ok) return targetPreparation.result;
      const preparedTarget = targetPreparation.preparedTarget;
      // A created receipt is not current exclusive custody. Pre-spawn failures
      // retain the checkout; deleting files remains an explicit SCM operation.
      if (signal?.aborted) {
        return { type: 'error', code: 'cancelled', retryable: true };
      }
      const directoryApproval = SessionCreationDirectoryApprovalV1Schema.safeParse(
        sessionCreationDirectoryApproval,
      );
      if (
        preparedTarget.directoryCreationRequired
        && (
          !directoryApproval.success
          || directoryApproval.data.executionTarget.serverId !== executionTarget.serverId
          || directoryApproval.data.executionTarget.machineId !== executionTarget.machineId
          || directoryApproval.data.directory !== preparedTarget.directory
        )
      ) {
        return { type: 'error', code: 'permission_denied', retryable: false };
      }
      const normalizedDirectory = preparedTarget.directory;
      if (input.machineSetupPlanInput) {
        const children = SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1;
        const planInput = { ...input.machineSetupPlanInput, mode: 'effects' as const };
        const setupFailure = await applyMachineSetupBeforeAgent({
          planInput,
          plan: () => context!.hostReviewedChild!.invoke({ ...children.plan,
            input: projectNativeJsonValueForTransport(planInput) }),
          apply: operand => context!.hostReviewedChild!.invoke({ ...children.apply,
            input: projectNativeJsonValueForTransport(operand) }),
          observe: request => params.machineActionDirectTargetTransport!.invoke(ACTION_OPERATION_RPC_METHODS_V2.get, request,
            { ...(signal ? { signal } : {}), rpcContext: context }),
        });
        if (setupFailure) return setupFailure;
      }
      const agentReadiness = await prepareSessionAgentReadiness({
        machineId: executionTarget.machineId, serverId: executionTarget.serverId, agentId: resolvedAgentTarget.agentId,
        ...(selectedRuntimeSource ? { sessionSource: 'cloud' } : {}),
        ...(selectedRuntimeSource?.cloudCredentialPurpose ? { cloudCredentialPurpose: selectedRuntimeSource.cloudCredentialPurpose } : {}),
        ...(agentTarget.definitionId === undefined ? {} : { definitionId: agentTarget.definitionId }),
        ...(input.agentInstallConsent === undefined ? {} : { consent: input.agentInstallConsent }),
        ...(normalizedActionRequestId ? { requestId: normalizedActionRequestId } : {}),
        invoke: input.invokeAgentReadinessAction, ...(signal ? { signal } : {}),
      });
      if (agentReadiness && 'result' in agentReadiness) return agentReadiness.result;
      const initialTriggerPreparationState: { failure?: unknown } = {};
      let cleanupInitialTriggerCustody: (() => Promise<void>) | undefined;
      // No automation starts from here for a Restricted start, and the setting read here is this computer's Account's.
      const addsBotUpkeep = identity?.bot?.kind === 'bot' && !restrictedSpawnAuthorization;
      const prepareInitialTriggers: Parameters<typeof createSpawnedSession>[0]['prepareInitialTriggers'] =
        !discussionParticipant && (addsBotUpkeep || (initialTriggers && initialTriggers.length > 0)) ? async (preparedFinalSessionId) => {
          try {
            let preparedDrafts = [...(initialTriggers ?? [])];
            if (addsBotUpkeep) {
              const settings = roleSettingsProvider.getAccountSettings?.();
              if (!settings) throw Object.assign(new Error('account_settings_content_unavailable'), { code: 'account_settings_content_unavailable' });
              preparedDrafts = applyBotMemoryUpkeepDefaultV1(preparedDrafts, settings.memoryUpkeepInNewBots);
            }
            if (preparedDrafts.length === 0) return [];
            const prepared = await prepareSessionInitialAutomations({
              preparedFinalSessionId,
              project: { machineId: executionTarget.machineId, directory: normalizedDirectory },
              initialTriggers: preparedDrafts,
              caller: {
                ...context,
                approvalProfileId: resolveInheritedApprovalProfileIdV1(selectedApprovalProfileId, context?.approvalProfileId),
                ...(actionCaller ? { actionCaller } : {}),
                ...(callerSurface ? { surface: callerSurface } : {}),
                ...(signal ? { signal } : {}),
              },
            });
            cleanupInitialTriggerCustody = prepared.releaseUnusedCustody;
            return prepared.initialTriggers;
          } catch (error) {
            initialTriggerPreparationState.failure = error;
            throw error;
          }
        } : undefined;
      const immutableCheckout = preparedTarget.checkout
        ? {
            kind: preparedTarget.checkout.kind,
            finalDirectory: preparedTarget.checkout.finalDirectory,
            baseRef: preparedTarget.checkout.baseRef,
            branchMode: preparedTarget.checkout.branchMode,
            ...(preparedTarget.checkout.branchName !== undefined ? { branchName: preparedTarget.checkout.branchName } : {}),
          }
        : null;
      const baseCorrespondence = buildSessionCreationCorrespondence({
        identity: { sessionCreationTag },
        recipe: {
          execution: {
            machineId: executionTarget.machineId,
            directory: targetDirectoryIntent.kind === 'managed' ? targetDirectoryIntent : { kind: 'path', path: normalizedDirectory },
          },
          organization: normalizedPlacement,
          agentTarget,
          ...(input.recordAssociationKey === undefined ? {} : { recordAssociationKey: input.recordAssociationKey }),
          modelSelection: resolvedModelSelection ?? null,
          profileId: profileId ?? null,
          ...(identity !== undefined ? { identity } : {}),
          ...(memoryEnabled !== undefined ? { memoryEnabled } : {}),
          ...(selectedApprovalProfileId !== undefined ? { approvalProfileId: selectedApprovalProfileId,
            approvalProfileTeamOrGroupDerived: selectedApprovalProfileTeamOrGroupDerived ?? false } : {}),
          ...(promptStack !== undefined ? { promptStack } : {}),
          ...(managedCreation ? { managedCreation } : {}),
          ...(inPlaceWorkspace ? { inPlaceWorkspace: {
            ...inPlaceWorkspace,
            ...(inPlaceSelection?.agent ? { agent: inPlaceSelection.agent } : {}),
          } } : {}),
          // A target the start named itself has no other record; reopening reads this one.
          ...(managedTargetPlacement && !inPlaceWorkspace ? { managedTargetPlacement } : {}),
          ...(effectiveProjectFiles && isResolvedSessionProjectFilesV1(effectiveProjectFiles) ? { projectFiles: effectiveProjectFiles } : {}),
          ...(projectFilesSource ? { projectFilesSource } : {}),
          ...(discussionParticipant ? { discussionParticipant } : {}),
          ...(secretReferenceOverlay ? { secretReferenceOverlay } : {}),
          ...(context?.admittedPresetSecretBindingsV1 ? {
            admittedPresetSecretBindingsV1: context.admittedPresetSecretBindingsV1,
          } : {}),
          ...(onboardingInput && checkoutCreationDraft ? { checkoutCreationDraft } : {}),
          requestedPermissionMode: resolvedPermissionMode ?? null,
          ...(sessionAllowedTools !== undefined ? { allowedTools: sessionAllowedTools } : {}),
          ...(sessionUnlistedTools !== undefined ? { unlistedTools: sessionUnlistedTools } : {}),
          agentModeId: resolvedAgentModeId ?? null,
          configuration: configurationSnapshot ?? null,
          connectedServices: resolvedConnectedServices ?? null,
          capabilitySelection: capabilitySelection ?? null,
          transcriptStorage: transcriptStorage ?? null,
          terminal: normalizedTerminal?.data ?? null,
          agentSessionStartupInstructionsMarkerV1: startupInstructionsMarker,
          ...(input.initialVoiceConversation ? { initialVoiceConversation: input.initialVoiceConversation } : {}),
          ...(input.admittedInput?.initialToolCalls ? { initialToolCalls: input.admittedInput.initialToolCalls } : {}),
          ...(input.admittedInput?.codingPromptBehaviorOverrides ? {
            codingPromptBehaviorOverrides: input.admittedInput.codingPromptBehaviorOverrides,
          } : {}),
          ...(input.admittedInput?.projectContext ? { projectContext: input.admittedInput.projectContext } : {}),
          ...(input.admittedInput?.sideChatUiRouteV1 ? { sideChatUiRouteV1: input.admittedInput.sideChatUiRouteV1 } : {}),
          checkout: immutableCheckout,
        },
      });
      const correspondence = signedActionBinding?.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
        ? { ...baseCorrespondence, externalActionRequestDigest: signedActionBinding.requestEnvelopeDigest }
        : baseCorrespondence;
      /** The folder this computer copies into a sandbox, opened now. */
      const openProjectFilesSource: Parameters<typeof createSpawnedSession>[0]['openProjectFilesSource'] = async chosen =>
        sessionPlacement && projectFilesSource ? await openSandboxCopySource({ placement: sessionPlacement,
          ...(chosen ? { projectFiles: chosen } : {}),
          invokeReviewedChild: context?.hostReviewedChild?.invoke, ...(signal ? { signal } : {}) }) : {};
      const prepareSessionIsolation: Parameters<typeof createSpawnedSession>[0]['prepareSessionIsolation'] = async () => {
        if (!isolationDecision.ok) throw isolationDecision.error;
        const isolation = isolationDecision.value;
        const sandboxChoice = isolation?.choice.kind === 'sandbox' ? isolation.choice : undefined;
        const presetAcquisition = context?.sessionCreationDefaults?.managedPresetAcquisition;
        const projectFiles = !sandboxChoice && !presetAcquisition && prepareProjectFiles
          ? await prepareEnrolledSessionProjectFiles({ placement: sessionPlacement,
            projectFiles: effectiveProjectFiles, executionTarget,
            targetDirectory: normalizedDirectory, invokeReviewedChild: context?.hostReviewedChild?.invoke, signal }) : undefined;
        if (projectFiles && !projectFiles.ok) throw projectFiles;
        const resolveNativeSandbox = (sandboxTypeSupportsNativeSandbox?: boolean) => {
          const agentSandbox = resolveManagedAgentSandbox({
            machineIsolation: sandboxChoice && isolation?.configuredSandbox ? { environment: 'managed-guest',
              provisionerId: buildQualifiedPluginContributionKey(isolation.configuredSandbox.provisioner) } : machineIsolation,
            machineIsolationPolicy: isolation?.policy,
            sandboxTypeSupportsNativeSandbox,
            nativeSandboxAvailable: resolvedAgentTarget.nativeSandboxAvailable,
            explicitAgentSandbox: requestedConfigurationSnapshot?.nativeSandbox,
            retainedNativeProfile: readRetainedProviderSessionIdV1(requestedConfigurationSnapshot?.providerSessionResume) !== undefined,
          });
          if (agentSandbox.availability?.status === 'unavailable') {
            const failure = { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
              failureCause: { phase: 'session.spawn_new', errorClass: 'Error', errorCode: 'target_unavailable', httpStatus: null,
                nativeErrorReason: agentSandbox.availability.reason } } satisfies ActionExecuteFailure;
            throw Object.assign(new Error('Agent native sandbox is unavailable', { cause: failure }), {
              code: failure.errorCode, failureCause: failure.failureCause,
            });
          }
          return agentSandbox.value;
        };
        let acquired: Extract<Awaited<ReturnType<NonNullable<typeof params.acquireSessionIsolationSandbox>>>,
          { managedCreation: unknown }> | undefined;
        if (presetAcquisition) {
          if (!isManagedPresetAcquireInputV1(presetAcquisition) || !context || !params.acquireSessionIsolationSandbox
            || !input.admittedInput || !input.executeSessionIsolationAcquire) {
            throw Object.assign(new Error('Selected preset acquisition is unavailable'), { code: 'target_unavailable' });
          }
          const result = await params.acquireSessionIsolationSandbox({ acquisition: presetAcquisition,
            executeSessionIsolationAcquire: input.executeSessionIsolationAcquire,
            parent: { actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, input: input.admittedInput },
            ...(effectiveProjectFiles ? { projectFiles: effectiveProjectFiles } : {}),
            resolveNativeSandbox, context: { ...context, sessionCreationPresetPlacement: preparedPreset }, ...(signal ? { signal } : {}),
          });
          if ('managedCreation' in result) acquired = result;
        } else if (sandboxChoice) {
          if (authoredManagedCreation) {
            throw Object.assign(new Error('Authored managed placement conflicts with Machine sandbox policy'),
              { code: 'target_unavailable' });
          }
          if (!isolation?.configuredSandbox || !context || !params.acquireSessionIsolationSandbox
            || !input.admittedInput || !input.executeSessionIsolationAcquire) {
            throw Object.assign(new Error('Machine sandbox acquisition is unavailable'), { code: 'target_unavailable' });
          }
          const result = await params.acquireSessionIsolationSandbox({
            executeSessionIsolationAcquire: input.executeSessionIsolationAcquire,
            parent: { actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, input: input.admittedInput },
            configuredSandbox: isolation.configuredSandbox, lifecycle: sandboxChoice.lifecycle,
            ...(effectiveProjectFiles ? { projectFiles: effectiveProjectFiles } : {}),
            resolveNativeSandbox,
            context, ...(signal ? { signal } : {}),
          });
          if ('managedCreation' in result) acquired = result;
        }
        const projectFilesChoice = acquired?.projectFiles ?? projectFiles?.projectFiles ?? effectiveProjectFiles
          ?? (acquired ? { kind: 'copy_once' as const } : undefined);
        const resolvedProjectFiles = projectFilesChoice ? await resolveSessionProjectFiles({
          projectFiles: projectFilesChoice, placement: sessionPlacement, directory,
          invokeReviewedChild: context?.hostReviewedChild?.invoke, ...(signal ? { signal } : {}),
        }) : undefined;
        if (resolvedProjectFiles && !resolvedProjectFiles.ok) throw createActionExecuteFailureError(resolvedProjectFiles);
        const concreteProjectFiles = resolvedProjectFiles?.projectFiles;
        const openedSource = acquired && concreteProjectFiles?.kind !== 'git_clone'
          ? await openProjectFilesSource(concreteProjectFiles) : undefined;
        const nativeSandbox = acquired ? acquired.nativeSandbox : resolveNativeSandbox();
        // The sandbox replaces a target the start named, so only the sandbox is kept as the Session's place.
        const { managedTargetPlacement: _named, ...recipeWithoutNamedTarget } = correspondence.recipe;
        return {
          ...(projectFiles ? { directory: projectFiles.directory,
            // A clone is a Project's checkout, also where it takes the reserved folder's place.
            // A copy may lie under the same reserved name in the folder of the user its Agent runs as.
            directoryKind: basename(projectFiles.directory) === basename(preparedTarget.directory) && projectFiles.projectFiles?.kind !== 'git_clone'
              ? preparedTarget.directoryKind : 'path' as const } : {}),
          sessionCreationCorrespondence: { ...correspondence, recipe: { ...(acquired ? recipeWithoutNamedTarget : correspondence.recipe),
            ...(projectFiles?.projectFilesOrigin ? { projectFilesOrigin: projectFiles.projectFilesOrigin } : {}),
            ...(projectFiles?.managedGitCheckout ? { managedGitCheckout: projectFiles.managedGitCheckout } : {}),
            ...(acquired ? { managedCreation: acquired.managedCreation,
              managedCreationOrigin: presetAcquisition ? 'session_defaults' as const : 'machine_policy' as const } : {}),
            ...(concreteProjectFiles ? { projectFiles: concreteProjectFiles } : {}),
            ...(nativeSandbox !== undefined && requestedConfigurationSnapshot?.nativeSandbox === undefined
              && (acquired || machineIsolation) ? {
                nativeSandboxOrigin: presetAcquisition ? 'session_defaults' as const : 'machine_policy' as const } : {}),
            configuration: configurationWithNativeSandbox(nativeSandbox) ?? null,
          } },
          ...(acquired ? { managedTargetPlacement: {
            managedId: acquired.managedCreation.managedId, workspaceRoot: normalizedDirectory,
            ...(projectFilesSource ? { projectFilesSource } : {}),
            ...(concreteProjectFiles ? { projectFiles: concreteProjectFiles } : {}), ...openedSource } } : {}),
          ...(nativeSandbox !== undefined ? { nativeSandbox } : {}),
        };
      };
      // A source recipe is required semantics, not a hint: it is resolved to an
      // exact cutoff before any Session row exists, and a failure creates no
      // child so the authoring draft and its chip stay intact.
      let replaySeededCreation: ReplaySeededSessionCreationV1 | undefined;
      let managedDirectorySeed: Parameters<typeof createSpawnedSession>[0]['managedDirectorySeed'];
      // Only the source is read with a key a Plain Account kept. The new Session is created on the requester's own sign-in.
      const sourceCredentials = admittedRequester?.olderSourceCredentials ?? params.credentials;
      if (sourceContext && resumeActionRequest !== true) {
        let sourceAuthority: Awaited<ReturnType<typeof resolveReplaySourceContextAuthority>>;
        try {
          const { resolveReplaySourceContextAuthority } = await import("@/session/replay/resolveReplaySourceContextAuthority");
          sourceAuthority = await resolveReplaySourceContextAuthority({
            credentials: sourceCredentials,
            sourceSessionId: sourceContext.sourceSessionId,
          });
        } catch (error) {
          const failureCause = projectActionFailureCauseV1(error, 'session.source_authority');
          return isAuthenticationError(error)
            ? { type: 'error', code: 'permission_denied', retryable: false, failureCause }
            : { type: 'error', code: 'spawn_failed', retryable: true, failureCause };
        }
        if (sourceAuthority.status !== 'owned') {
          return sourceAuthority.status === 'not_owned'
            ? { type: 'error', code: 'permission_denied', retryable: false }
            : { type: 'error', code: 'spawn_failed', retryable: true };
        }
        const sameMachine = sourceAuthority.sourceMachineId === executionTarget.machineId;
        if (directory.kind === 'managed' && sourceAuthority.managedSource && (
          sourceAuthority.sourceMachineId === null || (sameMachine && !sourceAuthority.managedDirectorySeed)
        )) {
          // A managed fork promises proven local file continuity or an explicit
          // cross-machine empty folder. Unknown locality cannot satisfy either.
          return { type: 'error', code: 'spawn_failed', retryable: true };
        }
        if (directory.kind === 'managed' && sameMachine) managedDirectorySeed = sourceAuthority.managedDirectorySeed;
        const filesNotCopied = directory.kind === 'managed' && sourceAuthority.sourceMachineId !== null && !sameMachine
          ? { reason: 'cross_machine' as const } : undefined;
        const { buildReplaySeededSpawnRecipe } = await import("@/session/replay/buildReplaySeededSpawnRecipe");
        const recipeResult = await buildReplaySeededSpawnRecipe({
          credentials: sourceCredentials,
          cwd: normalizedDirectory,
          source: {
            sourceSessionId: sourceContext.sourceSessionId,
            forkPoint: sourceContext.forkPoint,
            ...(sourceContext.continuation ? { continuation: sourceContext.continuation } : {}),
          },
          agentHintAgentId: resolvedAgentTarget.agentId,
          // Source-local media survives only when the source and selected child
          // target are proven to be the same exact machine and this process is
          // directly preparing that target. A replacement relation or a direct
          // transport alone does not make an old workspace path usable.
          mediaContinuityUsableOnCreatingMachine:
            Boolean(directTargetTransport)
            && sourceAuthority.sourceMachineId === executionTarget.machineId,
        });
        if (!recipeResult.ok) {
          // No child was created. A source this computer holds no key for stays unreadable on a retry.
          if (sourceAuthority.sourceKeyUnavailable) return { type: 'error', code: 'session_data_key_unavailable', retryable: false };
          // Any other failure can be a transient source read, so it stays retryable and keeps the recipe owner's cause.
          return { type: 'error', code: 'spawn_failed', retryable: true, launchError: recipeResult.errorDetail
            ?? { kind: 'launch_error', code: recipeResult.errorCode, message: recipeResult.errorMessage } };
        }
        replaySeededCreation = {
          tag: sessionCreationTag,
          flavor: resolvedAgentTarget.agentId,
          metadata: {
            ...recipeResult.recipe.metadata,
            ...(filesNotCopied ? { forkV1: {
              ...(recipeResult.recipe.metadata.forkV1 && typeof recipeResult.recipe.metadata.forkV1 === 'object'
                ? recipeResult.recipe.metadata.forkV1 : {}),
              filesNotCopied,
            } } : {}),
          },
          sourceRecipe: {
            sourceSessionId: sourceContext.sourceSessionId,
            cutoffSeqInclusive: recipeResult.recipe.cutoffSeqInclusive,
          },
        };
      }
      try {
        const [{ createSpawnedSession }, { buildSessionSpawnInitialInputAdmissionForLocalIdV1 }, { buildPluginSessionInputAttachmentDraftsV1 }] = await Promise.all([import("@/session/services/createSpawnedSession"), import("@/session/services/sessionInputAdmissionIdentity"), import("@/session/composer/admitPluginSessionInputAttachmentsV1")]);
        // The owner allowed this start. This computer makes the Session with its own sign-in. The call itself has no Account
        // keys: what it names was read without them above, or refused.
        const startCredentials = limitedToken && params.installedCredentials ? params.installedCredentials : requesterCredentials;
        const created = await createSpawnedSession({
          ...(context?.operationAcceptance?.actionId === 'session.spawn_new'
            && context.operationAcceptance.previousSessionCreationFailure
            ? { previousSessionCreationFailure: context.operationAcceptance.previousSessionCreationFailure } : {}),
          ...(creationAuthorization ? { creationAuthorization } : {}),
          ...(callerInputConstraints ? { callerInputConstraints } : {}),
          credentials: startCredentials,
          ...(admittedRequester ? { admittedAccount: admittedRequester } : {}),
          ...(launchOperationId ? { launchOperationId } : {}),
          ...(requesterHttpAuthorization ? { authorizeRequest: requesterHttpAuthorization } : {}),
          ...(accountEncryptionCurrentness !== undefined ? { accountEncryptionCurrentness } : {}),
          serverId: executionTarget.serverId,
          serverIdentityId: context?.serverIdentityId ?? params.serverIdentityId,
          accountSettings: defaultsSettings,
          ...(workDepth !== undefined ? { workDepth } : {}),
          ...(discussionParticipant ? { originKind: 'discussion' as const, discussionParticipant, discussionParticipantLaunch }
            : originKind !== undefined ? { originKind, originSessionId, originRunId } : {}),
          directory: normalizedDirectory,
          directoryKind: preparedTarget.directoryKind,
          ...(managedDirectorySeed ? { managedDirectorySeed } : {}),
          ...(initialAccess !== undefined ? { initialAccess } : {}),
          ...(prepareInitialTriggers ? { prepareInitialTriggers } : {}),
          ...((promptStack?.length ?? 0) > 0 ? { preparePromptStack: async () => {
            const { resolveCliPromptStackSystemAppendBlocks } = await import("@/agent/prompts/library/resolveCliPromptStackSystemAppendBlocks");
            await resolveCliPromptStackSystemAppendBlocks({ surface: 'coding', sessionEntries: promptStack,
              credentials: params.credentials, serverId: executionTarget.serverId, ...(memoryEnabled !== undefined ? { memoryEnabled } : {}),
              ...(signal ? { signal } : {}) });
          } } : {}),
          ...(initialSessionRolesV1 !== undefined ? { initialSessionRolesV1 } : {}),
          ...(manager !== undefined ? { manager: isUnapprovedWorkForAnotherPersonV1(context)
            ? { ...manager, setByAnotherPerson: true } : manager } : {}),
          ...(selectedPrimaryTeamId !== undefined ? { primaryTeamId: selectedPrimaryTeamId } : {}),
          ...(resolvedTeamCredentialBindings !== undefined
            ? { teamCredentialBindings: resolvedTeamCredentialBindings }
            : {}),
          machineId: executionTarget.machineId,
          backendTarget,
          ...(pool && poolLaunchAccountAdmission
            ? { multiProviderPoolLaunchAdmission: { pin: {
                ...pool.pin,
                ...(context?.callerInputConstraints ? { callerInputConstraints: context.callerInputConstraints } : {}),
                ...(callerInputConstraints ? { credentialInputConstraints: callerInputConstraints } : {}),
              }, account: poolLaunchAccountAdmission } } : {}),
          ...(input.agentArgs !== undefined ? { agentArgs: input.agentArgs } : {}),
          ...(runtimeDescriptorV1 ? { runtimeDescriptorV1 } : {}),
          sessionCreationTag,
          ...(replaySeededCreation ? { replaySeededCreation } : {}),
          ...(sourceContext ? { sourceContext } : {}),
          approvedNewDirectoryCreation: preparedTarget.directoryCreationRequired,
          ...(legacyMetadataLabel ? { legacyMetadataLabel } : {}),
          sessionCreationCorrespondence: correspondence,
          ...(effectiveProjectFiles ? { authoredProjectFiles: effectiveProjectFiles } : {}),
          ...(requestedConfigurationSnapshot?.nativeSandbox !== undefined
            ? { authoredNativeSandbox: requestedConfigurationSnapshot.nativeSandbox } : {}),
          prepareSessionIsolation,
          openProjectFilesSource,
          organizationPlacement: normalizedPlacement,
          ...(placementOrigin && placementOriginSupported ? { placementOrigin } : {}),
          ...(managedTargetPlacement ? { managedTargetPlacement } : {}),
          ...(authoringOrigin !== undefined ? { authoringOrigin } : {}),
          ...(resolvedModelSelection ? { modelSelection: resolvedModelSelection } : {}),
          ...(profileId ? { profileId } : {}),
          ...(profileId && input.admittedInput?.profileRevision ? { profileRevision: input.admittedInput.profileRevision } : {}),
          ...(secretReferenceOverlay ? { secretReferenceOverlay } : {}),
          // Raw launch environment is deliberately absent from the
          // server-visible creation correspondence above; it reaches only this
          // direct-to-daemon spawn.
          ...(environmentVariables ? { environmentVariables } : {}),
          ...(resolvedPermissionMode ? { permissionMode: resolvedPermissionMode } : {}),
          ...(sessionAllowedTools !== undefined ? { allowedTools: sessionAllowedTools } : {}),
          ...(sessionUnlistedTools !== undefined ? { unlistedTools: sessionUnlistedTools } : {}),
          ...(configurationSnapshot?.workspaceWrites !== undefined ? { workspaceWrites: configurationSnapshot.workspaceWrites } : {}),
          ...(defaults.nativeSandbox !== undefined ? { nativeSandbox: defaults.nativeSandbox } : {}),
          ...(resolvedAgentModeId ? { agentModeId: resolvedAgentModeId } : {}),
          ...(normalizedConfigurationOverrides
            ? { sessionConfigOptionOverrides: normalizedConfigurationOverrides }
            : {}),
          ...(resolvedConnectedServices ? { connectedServices: resolvedConnectedServices } : {}),
          ...(resolvedConnectedServicesUpdatedAt !== undefined
            ? { connectedServicesUpdatedAt: resolvedConnectedServicesUpdatedAt }
            : {}),
          ...(capabilitySelection ? { capabilitySelection } : {}),
          ...(transcriptStorage ? { transcriptStorage } : {}),
          ...(spawnTerminal ? { terminal: spawnTerminal } : {}),
          ...projectSessionAuthoringWindowsForSpawn(normalizedTerminal?.data),
          ...(retainedProviderId !== undefined ? { resume: retainedProviderId } : {}),
          ...(title ? { initialTitle: title } : {}),
          ...(selectedApprovalProfileId !== undefined ? { approvalProfileId: selectedApprovalProfileId,
            approvalProfileTeamOrGroupDerived: selectedApprovalProfileTeamOrGroupDerived ?? false } : {}),
          ...(identity !== undefined ? { identity } : {}),
          ...(memoryEnabled !== undefined ? { memoryEnabled } : {}),
          ...(promptStack !== undefined ? { promptStack } : {}),
          ...(initialInput ? { initialInput } : {}),
          ...(initialInputAuthorization ? { initialInputAuthorization } : {}),
          ...(continuation ? { beforeLaunch: continuation.beforeLaunch } : {}),
          ...(attestedContext !== undefined ? { attestedContext } : {}),
          ...(initialInput
            ? {
                buildInitialInputHandoff: (localId: string) => {
                  if (onboardingInput?.buildInitialInputHandoff) return onboardingInput.buildInitialInputHandoff(localId);
                  const admission = buildSessionSpawnInitialInputAdmissionForLocalIdV1({
                    actionCaller,
                    callerSurface,
                    callerAuthority: context?.authority,
                    localId,
                    ...(context?.actionRequestAttributionV1 ? { actionRequestAttributionV1: context.actionRequestAttributionV1 } : {}),
                  });
                  const attachments = initialInput.attachments ?? [];
                  const authoredComposerAttachments = attachments.length > 0 && actionCaller.kind === 'plugin'
                    ? buildPluginSessionInputAttachmentDraftsV1({
                        caller: actionCaller,
                        attachments: params.resolveComposerAttachmentSendPreparation?.() ?? null,
                        messageLocalId: localId,
                        authored: attachments,
                      })
                    : [];
                  const structuredInput = initialInput.structuredInput;
                  if (!structuredInput && authoredComposerAttachments.length === 0) {
                    return admission;
                  }
                  return {
                    ...admission,
                    meta: {
                      [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: {
                        ...(structuredInput ?? { v: 1 }),
                        ...(authoredComposerAttachments.length > 0
                          ? { composerAttachments: [
                              ...(structuredInput?.composerAttachments ?? []),
                              ...authoredComposerAttachments,
                            ] }
                          : {}),
                      },
                    },
                  };
                },
              }
            : {}),
          ...(machineAdmissionTransport
            ? { machineAdmissionTransport }
            : {}),
          ...(directTargetTransport
            ? { directTransport: { ...directTargetTransport.spawnedSession,
                spawn: (request, options) => {
                  const parentInput = input.admittedInput ? projectNativeJsonValueForTransport(input.admittedInput) : undefined;
                  return directTargetTransport.spawnedSession.spawn(request, {
                    ...options, ...(context ? { localActionContext: { ...context,
                      ...(isJsonObject(parentInput) ? { setupAutostart: {
                        parent: { actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, input: parentInput }, context,
                      } } : {}),
                    } } : {}),
                  });
                },
              } }
            : {}),
          machineActionTransport: (method, request, options) => callMachineAction({
            machineId: executionTarget.machineId,
            exactMachine: true,
            serverId: executionTarget.serverId,
            method,
            request,
            ...(context ? { context, effectActionId: 'session.spawn_new' } : {}),
            timeoutMs: DEFAULT_SESSION_WEBHOOK_TIMEOUT_MS,
            ...(options?.signal ? { signal: options.signal } : {}),
          }),
          ...(agentSessionStartupInstructionsV1
            ? { agentSessionStartupInstructionsV1 }
            : {}),
          ...(context?.operationAcceptance?.actionId === 'session.spawn_new'
            ? { observeSessionBirth: context.operationAcceptance.observeSessionBirth } : {}),
          ...(spawnNonce ? { spawnNonce } : {}),
          ...(resumeActionRequest === true || birthContext?.resumeOnly === true ? { resumeOnly: true } : {}),
          ...(signal ? { signal } : {}),
        });
        if (limitedToken) {
          const { deliverStartedSessionKeyToApiToken } = await import('@/api/session/limitedApiTokenSessionKey');
          // The Session runs either way. Without its key the token can't send to it or read it.
          await deliverStartedSessionKeyToApiToken({ credentials: startCredentials, sessionId: created.sessionId, recipient: limitedToken,
            serverIdentityId: context!.externalActionExecutionAuthorization!.binding.serverIdentityId, ...(signal ? { signal } : {}) })
            .catch(error => logger.warn('[SESSION SPAWN] The API token did not receive the key of its Session', projectActionFailureCauseV1(error, 'session.token_key')));
        }
        const committed: Extract<SessionSpawnNewResultV1, { type: 'success' }> = {
          type: 'success',
          disposition: created.disposition,
          sessionId: created.sessionId,
          executionTarget,
          organizationPlacement: created.organizationPlacement,
          initialInput: created.initialInput,
          ...(preparedTarget.checkout?.worktreeInclude ? { worktreeInclude: preparedTarget.checkout.worktreeInclude } : {}),
          ...(agentReadiness ? { agentUpdate: agentReadiness.agentUpdate } : {}),
          ...(created.attestedContext ? { attestedContext: created.attestedContext } : {}),
          ...(created.filesNotCopied ? { filesNotCopied: created.filesNotCopied } : {}),
        };
        if (!manager) return committed;
        const preparation = await prepareSourceKeyAfterCommit({ effectActionId: 'session.spawn_new',
          sourceSessionId: created.sessionId, destinationSessionId: manager.sessionId,
          ...(context ? { context } : {}), ...(signal ? { signal } : {}) });
        // The Session and manager edge are already committed. Keep the
        // independent preparation outcome visible without turning creation
        // into an error that invites another spawn.
        return { ...committed, sourceKeyPreparation: preparation };
      } catch (error) {
        if (isActionExecuteFailure(error)) throw error;
        const rawCode = readRecord(error).code;
        const code = typeof rawCode === 'string' ? rawCode : '';
        const [{ SPAWN_SESSION_ERROR_CODES }, { readMachineRpcRequestDisposition }] = await Promise.all([
          import("@/session/shared/spawnSessionContract"), import("@/session/transport/rpc/machineRpc"),
        ]);
        const requestDisposition = readMachineRpcRequestDisposition(error);
        const failedTriggerPreparation = 'failure' in initialTriggerPreparationState && initialTriggerPreparationState.failure === error;
        const launchUncertain = !(error instanceof PromptStackPreparationError) && !failedTriggerPreparation && (
          code === 'outcome_unknown'
          || code === SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT
          || requestDisposition === 'outcomeUnknown'
          || requestDisposition === null && code === 'MACHINE_RPC_TIMEOUT'
        );
        if (birthContext?.projectCreationFailure && !launchUncertain) return birthContext.projectCreationFailure(error);
        // A proven pre-persistence failure creates no Session, but does not
        // establish that the checkout still has no other consumer.
        if (error instanceof PromptStackPreparationError) throw error;
        if (failedTriggerPreparation) {
          const code = readRecord(error).code;
          if (signal?.aborted || code === 'cancelled') {
            return { type: 'error', code: 'cancelled', retryable: true };
          }
          const { projectSessionSpawnFailure } = await import("@/session/creation/projectSessionSpawnFailure");
          if (isAuthenticationError(error) || code === 'permission_denied' || code === 'run_access_denied'
            || code === 'visible_team_not_granted') {
            return { type: 'error', code: 'permission_denied', retryable: false,
              failureCause: projectActionFailureCauseV1(error, 'session.spawn_new', { allowUnknownErrorCode: true }) };
          }
          if (code === 'invalid_input') {
            return { type: 'error', code: 'invalid_input', retryable: false };
          }
          const policyRefusal = AgentStartRefusalV1Schema.safeParse({ code });
          if (policyRefusal.success && code !== 'target_unavailable' && code !== 'role_target_unavailable') {
            return { type: 'error', code: 'permission_denied', retryable: false };
          }
          if (code === 'source_unavailable' || code === 'content_unavailable' || code === 'target_unavailable'
            || code === 'role_target_unavailable' || code === 'feature_disabled'
            || code === 'account_settings_content_unavailable') {
            return { type: 'error', code: 'target_unavailable', retryable: false };
          }
          return projectSessionSpawnFailure({ errorCode: typeof code === 'string' ? code : '',
            errorMessage: readRecord(error).message });
        }
        const details = readRecord(readRecord(error).details);
        const spawnResponse = readRecord(details.spawnResponse);
        const sessionId = details.sessionId ?? spawnResponse.sessionId;
        const [{ readSessionCreationTerminalSpawnErrorDetail }, { projectSessionSpawnFailure }] = await Promise.all([import("@/api/session/sessionCreationTerminalSpawnErrorDetail"), import("@/session/creation/projectSessionSpawnFailure")]);
        const spawnErrorDetails = [readSessionCreationTerminalSpawnErrorDetail(error), details, details.errorDetail, spawnResponse.errorDetail]
          .map(normalizeSpawnSessionErrorDetail);
        if (spawnErrorDetails.some(detail => SessionCreationTerminalSpawnErrorDetailSchema.safeParse(detail).success)) {
          await cleanupInitialTriggerCustody?.();
        }
        const initialTriggerRefusal = spawnErrorDetails.find(
          (detail) => detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_INITIAL_TRIGGER_REFUSED,
        );
        // This typed witness proves no Session was born, even when caller
        // cancellation arrives with the response. Unknown outcomes retain checkout custody.
        if (initialTriggerRefusal?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_INITIAL_TRIGGER_REFUSED) {
          const restrictedAutomations = initialTriggerRefusal.code === SPAWN_SESSION_ERROR_CODES.AUTOMATIONS_UNSUPPORTED_ON_RESTRICTED_MACHINE;
          return { type: 'error', code: initialTriggerRefusal.code === 'feature_disabled' ? 'target_unavailable' : initialTriggerRefusal.code,
            retryable: false, ...(restrictedAutomations ? { effectAttempted: false } : {}) };
        }
        const busy = spawnErrorDetails.find(detail => detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_MANAGED_TARGET_BUSY);
        if (busy) {
          return projectSessionSpawnFailure({ errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
            errorMessage: readRecord(error).message, errorDetail: busy });
        }
        const initialAccessFailure = projectSessionInitialAccessEnvelopeHostErrorResult(error);
        if (initialAccessFailure) return initialAccessFailure;
        const reachRefusal = projectMachineReachSpawnRefusal(error);
        if (reachRefusal) return reachRefusal;
        const accessRefusal = spawnErrorDetails.find(detail => detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_ACCESS_REFUSED);
        if (accessRefusal) {
          return projectSessionSpawnFailure({ errorCode: code, errorMessage: readRecord(error).message, errorDetail: accessRefusal });
        }
        if (code === 'target_unavailable') {
          return { type: 'error', code: 'target_unavailable', retryable: false,
            failureCause: projectActionFailureCauseV1(error, 'session.spawn_new') };
        }
        if (code === 'session_input_invalid') {
          return { type: 'error', code: 'invalid_input', retryable: false };
        }
        if (code === 'session_input_target_unavailable') {
          return { type: 'error', code: 'target_unavailable', retryable: false };
        }
        if (isAuthenticationError(error)) {
          return { type: 'error', code: 'permission_denied', retryable: false,
            failureCause: projectActionFailureCauseV1(error, 'session.spawn_new', { allowUnknownErrorCode: true }) };
        }
        const placementRefusal = readSessionCreationOrganizationInvalidDetail(error);
        if (placementRefusal) {
          return { type: 'error', code: 'organization_invalid', retryable: false, ...(placementRefusal.reason ? { failureCause: {
            phase: 'session.organization', errorClass: 'Error', errorCode: placementRefusal.reason, httpStatus: null } } : {}) };
        }
        if (code === SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST
          && requestDisposition !== 'outcomeUnknown'
          && !spawnErrorDetails.some(detail => detail?.kind === 'launch_error')) {
          return { type: 'error', code: 'invalid_input', retryable: false };
        }
        if (code === 'creation_conflict' || hasSessionCreationCorrespondenceConflictDetail(error)) {
          return { type: 'error', code: 'creation_conflict', retryable: false };
        }
        if (launchUncertain) {
          return {
            type: 'pending',
            retryWithSameCreationKey: true,
            outcome: 'unknown',
          };
        }
        if (signal?.aborted) {
          return { type: 'error', code: 'cancelled', retryable: true };
        }
        if (code === SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE) {
          if (spawnErrorDetails.some(detail => detail?.kind === 'requester_home_unavailable')) {
            return { type: 'error', code: 'target_unavailable', retryable: true };
          }
          const predicate = SessionSpawnNewIncompatibleTargetV1Schema.safeParse(
            details.incompatibleTarget ?? readRecord(details.spawnResponse).incompatibleTarget,
          );
          return incompatibleSessionSpawnTarget(predicate.success ? predicate.data.reason : 'daemon_rpc_unavailable');
        }
        for (const detail of spawnErrorDetails) {
          if (detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.TERMINAL_HOST_UNAVAILABLE) {
            return { ...incompatibleSessionSpawnTarget('terminal_host_unavailable'), terminalHostError: detail };
          }
          if (detail?.kind === 'update_required') {
            return { type: 'error', code: 'update_required', retryable: false, details: detail };
          }
          if (detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.PROVIDER_ERROR) {
            return projectSessionSpawnFailure({ errorCode: code, errorMessage: detail.providerError.code, errorDetail: detail, sessionId,
              ...(callerInputConstraints ? { callerInputConstraints } : {}) });
          }
        }
        return projectSessionSpawnFailure({
          errorCode: code, errorMessage: readRecord(error).message,
          agentId: details.agentId ?? spawnResponse.agentId,
          sessionId,
          errorDetail: spawnErrorDetails.find(detail => detail?.kind === 'launch_error'
            || detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SPAWN_FAILURE
            || detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_TEAM_CREDENTIAL_REFUSED
            || detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_CURRENTNESS_UNAVAILABLE
            || detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.CONNECTED_SERVICE_UX_DIAGNOSTIC),
        });
      }
    },
  };
}
