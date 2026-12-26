import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readPluginModuleFailureCause } from '@/plugins/runtime/moduleFailure';
import { ACTION_IDS, ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { resolvePluginLocalizedStringV2Text } from '@happier-dev/protocol/plugins/contributions/public-types';
import { formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { readGithubStarRootActionV1 } from '@happier-dev/protocol/plans/githubStarV1';
import { parseQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { describeAccountPluginCensusFailure, ORGANIZATION_BLOCKED_PLUGIN_MESSAGE } from '@/plugins/projection/registry/builtIn/enablement';
import { readPluginName } from '@/plugins/projection/registry/builtIn/locators';
import type { ActionExecutorContext, ActionId, QualifiedPluginActionId } from '@happier-dev/protocol/actions';
import { buildApprovalExecutionOriginV1, isHostAdmittedReviewedChildPolicyV1, readHostReviewedChildOperationV1, type HostReviewedChildPortV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { actionInputIssueFailure, projectActionInputIssues } from '@happier-dev/protocol/actions/executor/actionInputValidation';
import { randomUUID } from 'node:crypto';
import { AgentRuntimeJsonValueV1Schema } from '@happier-dev/protocol/runtime/agentSessionV1';
import type { HostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import type { RpcHandlerContext } from '@/api/rpc/types';
import { runTracedExternalActionStage } from '@/daemon/externalActions/externalActionPhase';
import { isDeploymentActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { hasOwnWorkflowStepSecretsV1, readAccountChangeRefusalV1, readHostingAccountRefusalV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { pluginActionRequiresPresentUserIntent, pluginActionDeclarationAlwaysNeedsAccountOwner, pluginActionDeclarationChangesAccountForInput, pluginActionDeclarationIsReadOnlyForInput, pluginActionDeclarationReadsAccountContentForInput, pluginActionDeclarationRequiresConfirmationForInput, readPluginActionFailureAuthorPayload } from '@happier-dev/protocol/plugins/actions/invocation';
import { projectPluginActionReadOnlySideEffectClass } from '@happier-dev/protocol/plugins/actions/readOnly';
import { APPROVAL_REQUESTER_UNAVAILABLE_MESSAGE_V1, resolveApprovalRequesterConfirmationV1 } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { projectTargetActionApprovalInput } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import type { ActionsSettingsV1, ApprovalExecutionOriginV1, JsonValue, MessageActionAvailableSnapshotV1, MessageActionReferenceV1, PluginMachineExecutionOriginV1, RehydratedPluginContributionPointOperationV1, TargetActionApprovalReplayPlacementV1, UiContributedActionExecuteRequestV1 } from '@happier-dev/protocol';
import { UiContributedActionExecuteRequestV1Schema } from '@happier-dev/protocol/plugins/actions/clientInvocationV1';
import type { PluginActionContributionV2 } from '@happier-dev/protocol/plugins/actions/v2';
import { arePluginMachineExecutionOriginsEqual, getPluginMachineExecutionOriginRef, arePluginMachineExecutionRoutingsEqual, getPluginMachineExecutionRouting } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import type { PluginMachineExecutionRoutingV1 } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import type { PluginMachineMaterializationRefV1 } from '@happier-dev/protocol/plugins/availability/materializationRefV1';
import type { PluginUiSelectedActionInputCarrierV1 } from '@happier-dev/protocol/plugins/ui';
import type {
  PluginInvocationCaller,
  PluginInvocationOriginSurface,
} from '@happier-dev/plugin-sdk';
import { PluginError } from '@happier-dev/plugin-sdk';
import { validateTargetedOperationInput, validateTargetedOperationResult } from '@happier-dev/cli-common/plugins/registration';
import type { PluginActionHandlerInvocation } from '@happier-dev/plugin-sdk/actions';

import type {
  ResolvedActionContribution,
  ResolvedActionDefinition,
  ResolvedContributionRegistry,
} from '@/plugins/projection/registry/types';
import { toActionDefinition } from '@/plugins/projection/registry/normalize/registry';
import { projectPluginFailureText } from '@/plugins/runtime/lifecycle/utils';
import { readsBeyondSessionRepository } from './hostingRepositoryRead';
import { resolveActionContribution } from '@/plugins/projection/registry/actions';
import type { PluginCompatibilityDiagnostic } from '@/plugins/validation/diagnostics/types';
import { logger } from '@/ui/logger';
import { contributedActionFailureResult } from './contributedActionFailure';
import { blocksPublicProviderComment, INTERNAL_DISCUSSION_REPLY_MESSAGE, INTERNAL_DISCUSSION_REPLY_REQUIRED,
  readActionSourceDiscussionId } from './internalDiscussionCommentPolicy';
import type { PluginActionSurface } from '@/plugins/runtime/types';
import type { ResolvedExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import type { ContributionPolicyFacts } from '@/plugins/runtime/policy/evaluate';
import { createTargetActionExecutor, type TargetActionCurrentIntentRequest, type TargetActionCurrentIntentResult } from '@/plugins/runtime/invocation/actionExecutor';
import { readTargetActionSecretInputs } from '@/plugins/runtime/invocation/targetActionSecretInputs';
import type { TargetActionOperationProgressPort } from '@/plugins/runtime/invocation/targetActionRegistry';
import type { PluginExternalActionContext } from '@/plugins/runtime/invocation/services/types';
import { isActionEnabledByActionsSettings } from '@happier-dev/protocol/actions/actionSettings';
import { resolveProfiledActionsSettingsV1 } from '@happier-dev/protocol/actions/approvalProfiles';
import { isCalledAsInternalStep, omitInternalStep } from './internalStepSettings';
import { isSharedRequesterActionV1, readExplicitActionApprovalPreferenceV1, resolveActionApprovalRouting, type ActionEnvironmentApprovalScopeAdmissionV1 } from '@happier-dev/protocol/actions/actionApprovalPolicy';
import { isHomeAdmittedPresentUserHostInvocation, isPresentUserHostInvocation, readInitiatingActionCallerV1 } from '@happier-dev/protocol/actions/invocationAuthority';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { readOwnInstallationRecipient } from '@/daemon/externalActions/openInstalledControllerCodec';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { isOriginalOwnAccountActionCustody, retainRequesterTokenAccountProjection } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { readRequesterAccountActionContext, readRequestPluginData, resolvePluginInvocationSecretCustody } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import type { RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import { parseActionSurfaceKey } from '@happier-dev/protocol/actions/executor/callerContext';
import { readActionPrincipalAccountId, readClientActionRequesterRefusal } from '@/session/actions/actionPrincipalAccount';
import { checkManagedProviderOperationCustody, isAdmittedManagedProviderCustodyCurrent, type AdmittedManagedProviderOperationExecutionRequest,
  type AdmittedConnectedAccountPurposeBindingExecutionRequest } from './managedProviderCustody';
export type { AdmittedManagedProviderOperationExecutionRequest, AdmittedConnectedAccountPurposeBindingExecutionRequest } from './managedProviderCustody';

export type PluginActionExecutorResult = Pick<import('@happier-dev/protocol/actions/actionExecutionResult').ActionExecuteResult, 'automationNotices'> & Readonly<
  | {
    ok: true;
    result: JsonValue | null;
    /** Host-private handoff from current-intent admission to Action ingress. */
    deferredApprovalArtifactId?: string;
    /** Present only for the contributed-Action execution-origin request. */
    executionOrigin?: PluginMachineExecutionOriginV1;
    executionMaterialization?: PluginMachineMaterializationRefV1;
  }
  | {
    ok: false;
    errorCode: string;
    error: string;
    /** Canonical host Action details, projected by their owning producer. */
    details?: unknown;
    /** Present only for a proven canonical PluginError from the target handler. */
    retryable?: boolean;
    /** The target's own published PluginError contract payload. */
    data?: JsonValue;
    /** Present only when the target Action handler did not begin. */
    actionHandlerInvocation?: PluginActionHandlerInvocation;
  }
>;

export type PluginActionExecutionAttempt = Readonly<
  | { matched: false }
  | { matched: true; result: PluginActionExecutorResult }
>;

/** The connected App that an approval was asked for. Its id ends when that App disconnects. */
export type ChosenAnsweringApp = NonNullable<TargetActionCurrentIntentRequest['answeringApp']>;

export type ClientContributedActionExecutor = (
  request: UiContributedActionExecuteRequestV1,
  options: Readonly<{ signal?: AbortSignal; clientId?: string; principalAccountId?: string; selectAccountClientCustody?: true;
    /** Origin policy runs after the existing Account/client occurrence selection, before sending. */
    admitDispatch?: (accountDeclaration: PluginActionContributionV2 | undefined,
      dispatch: (approvedFor?: ChosenAnsweringApp) => Promise<PluginActionExecutorResult>,
      chooseApp: () => Promise<Readonly<{ app: ChosenAnsweringApp } | { refusal: PluginActionExecutorResult }>>) => Promise<PluginActionExecutorResult> }>,
) => Promise<PluginActionExecutorResult>;

type PluginActionExecutionRegistry = ResolvedContributionRegistry | ResolvedExecutablePluginRuntimeRegistry;

/**
 * Host-private evidence carried only from one original admitted targeted
 * operation handle to the canonical contributed-Action dispatcher.
 */
export type AdmittedTargetedOperationExecutionRequest = Readonly<{
  action: Readonly<{
    pluginId: string;
    localId: string;
  }>;
  target: Readonly<{
    pluginId: string;
    occurrenceId: string;
  }>;
  contributorOccurrenceId: string;
  targetProtocol: RehydratedPluginContributionPointOperationV1;
}>;

type CurrentTargetExecutionOrigin = Readonly<
  | { status: 'resolved'; origin: PluginMachineExecutionOriginV1; executionMaterialization?: PluginMachineMaterializationRefV1 }
  | { status: 'aborted' | 'unavailable' }
>;

type CurrentTargetApprovalReplayPlacement = Readonly<
  | { status: 'resolved'; placement: NonNullable<Awaited<ReturnType<NonNullable<
      ResolvedExecutablePluginRuntimeRegistry['resolveCurrentPluginApprovalReplayPlacement']>>>> }
  | { status: 'aborted' | 'unavailable' }
>;

const BUILT_IN_ACTION_IDS = new Set<string>(ACTION_IDS);

function isBuiltInActionId(actionId: string): boolean {
  return BUILT_IN_ACTION_IDS.has(actionId);
}

function resolveContributedActionSettingsId(
  pluginId: string,
  localId: string,
): QualifiedPluginActionId | null {
  try {
    return formatQualifiedPluginActionId({ pluginId, localId });
  } catch {
    // Published contributed Actions already satisfy the canonical contribution
    // identity contract. Legacy in-memory test fixtures without that identity
    // remain outside the settings namespace rather than acquiring an alias.
    return null;
  }
}

function isExecutablePluginRuntimeRegistry(
  registry: PluginActionExecutionRegistry,
): registry is ResolvedExecutablePluginRuntimeRegistry {
  return 'contributes' in registry;
}

function readContributionRegistry(registry: PluginActionExecutionRegistry): ResolvedContributionRegistry {
  return isExecutablePluginRuntimeRegistry(registry) ? registry.contributes : registry;
}

async function resolveCurrentTargetExecutionOrigin(
  registry: ResolvedExecutablePluginRuntimeRegistry,
  pluginId: string,
  signal: AbortSignal | undefined,
  captureMaterialization: boolean,
): Promise<CurrentTargetExecutionOrigin> {
  if (signal?.aborted) return Object.freeze({ status: 'aborted' as const });
  const resolver = registry.resolveCurrentPluginExecutionOrigin;
  if (!resolver) return Object.freeze({ status: 'unavailable' as const });
  try {
    const origin = await resolver(pluginId, signal);
    if (signal?.aborted) return Object.freeze({ status: 'aborted' as const });
    const ref = origin && getPluginMachineExecutionOriginRef(origin);
    if (!origin || ref?.pluginId !== pluginId) {
      return Object.freeze({ status: 'unavailable' as const });
    }
    const materialization = captureMaterialization && 'sourceRef' in origin
      ? registry.resolveCurrentPluginMaterializationRef?.(pluginId)
      : null;
    return Object.freeze({ status: 'resolved' as const, origin,
      ...(materialization?.pluginId === pluginId && materialization.machineId === ref.machineId
        ? { executionMaterialization: materialization } : {}) });
  } catch {
    return Object.freeze({
      status: signal?.aborted ? 'aborted' as const : 'unavailable' as const,
    });
  }
}

async function resolveCurrentTargetApprovalReplayPlacement(
  registry: ResolvedExecutablePluginRuntimeRegistry,
  pluginId: string,
  signal: AbortSignal | undefined,
): Promise<CurrentTargetApprovalReplayPlacement> {
  if (signal?.aborted) return Object.freeze({ status: 'aborted' as const });
  const resolver = registry.resolveCurrentPluginApprovalReplayPlacement;
  if (!resolver) return Object.freeze({ status: 'unavailable' as const });
  try {
    const placement = await resolver(pluginId, signal);
    if (signal?.aborted) return Object.freeze({ status: 'aborted' as const });
    if (!placement) return Object.freeze({ status: 'unavailable' as const });
    return Object.freeze({ status: 'resolved' as const, placement });
  } catch {
    return Object.freeze({
      status: signal?.aborted ? 'aborted' as const : 'unavailable' as const,
    });
  }
}

/**
 * Admission binds the contributor's exact process-local occurrence and, when
 * supplied, its materialization. A cold installation exposes its admitted
 * materialization before demand activation. Execution checks the active one.
 */
async function readExpectedPluginMismatch(params: Readonly<{
  runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry | null;
  pluginId: string;
  expectedOccurrenceId: string;
  expectedMaterializationId?: string;
  materializationPhase: 'admitted' | 'active' | 'occurrenceOnly';
}>): Promise<Readonly<{ currentOccurrenceId: string | null | undefined }> | null> {
  if (!params.runtimeRegistry) return { currentOccurrenceId: undefined };
  try {
    const currentOccurrenceId = params.runtimeRegistry.readPluginOccurrenceId?.(params.pluginId);
    if (currentOccurrenceId !== params.expectedOccurrenceId) {
      return { currentOccurrenceId };
    }
    if (params.materializationPhase === 'occurrenceOnly' || params.expectedMaterializationId === undefined) {
      return null;
    }
    const currentMaterialization = params.materializationPhase === 'admitted'
      ? params.runtimeRegistry.resolveAdmittedPluginMaterializationRef?.(params.pluginId)
      : params.runtimeRegistry.resolveCurrentPluginMaterializationRef?.(params.pluginId);
    return currentMaterialization?.pluginId === params.pluginId
      && currentMaterialization.materializationId === params.expectedMaterializationId
      ? null : { currentOccurrenceId };
  } catch {
    return { currentOccurrenceId: undefined };
  }
}

function actionHandlerNotStartedFailure(
  errorCode: string,
  error: string,
  cause?: unknown,
): Extract<PluginActionExecutorResult, { ok: false }> {
  return {
    ok: false,
    errorCode,
    error,
    ...(cause === undefined ? {} : { data: { failureCause: projectActionFailureCauseV1(cause, 'plugin.activation') } }),
    actionHandlerInvocation: 'notStarted',
  };
}

/** Read the same deliberate enabled preference before planning an admitted role. */
export function checkContributedActionSettingsAvailability(params: Readonly<{
  action: ResolvedActionContribution;
  surface: NonNullable<import('@happier-dev/protocol/actions/actionSettings').ActionEnablementContext['surface']>;
  actionsSettings?: ActionsSettingsV1;
}>): Extract<PluginActionExecutorResult, { ok: false }> | null {
  const pluginId = params.action.pluginId;
  const settingsId = pluginId ? resolveContributedActionSettingsId(pluginId, params.action.definition.id) : null;
  const { safety, sideEffectClass, returnsContent } = params.action.definition;
  if (settingsId === null) return null;
  const settings = params.actionsSettings ?? createActionSettingsProvider().getActionsSettings();
  if (!isActionEnabledByActionsSettings(settingsId,
    isCalledAsInternalStep(params.action.definition, params.surface) ? omitInternalStep(settings, settingsId) : settings, {
      surface: params.surface, actionDefinition: { id: settingsId, safety, sideEffectClass, returnsContent },
    })) {
    return actionHandlerNotStartedFailure('plugin_action_unavailable', 'Plugin action is disabled by Action settings');
  }
  return null;
}

function admittedContributorOccurrenceRetired(): PluginActionExecutorResult {
  return actionHandlerNotStartedFailure(
    'plugin_action_generation_retired',
    'Admitted contributor occurrence is no longer current',
  );
}

function admittedTargetOccurrenceRetired(): PluginActionExecutorResult {
  return actionHandlerNotStartedFailure(
    'plugin_action_generation_retired',
    'Admitted target occurrence is no longer current',
  );
}

function admittedTargetedOperationInvalid(): PluginActionExecutorResult {
  return actionHandlerNotStartedFailure(
    'plugin_admitted_targeted_operation_handle_invalid',
    'Admitted targeted operation binding is invalid',
  );
}


function matchesAdmittedTargetedOperation(
  operation: AdmittedTargetedOperationExecutionRequest,
  action: ResolvedActionContribution,
  caller: PluginInvocationCaller | undefined,
): boolean {
  return operation.action.pluginId === action.pluginId
    && operation.action.localId === action.definition.id
    && caller?.kind === 'plugin'
    && caller.pluginId === operation.target.pluginId;
}

async function activateOwningPluginForAction(params: Readonly<{
  registry: PluginActionExecutionRegistry;
  action: ResolvedActionContribution;
}>): Promise<PluginActionExecutorResult | null> {
  if (!isExecutablePluginRuntimeRegistry(params.registry)) {
    return null;
  }
  const pluginId = params.action.pluginId;
  if (!pluginId) {
    return null;
  }
  await params.registry.activateContributionsOnDemand([{
    pluginId,
    family: 'actions',
    localId: params.action.definition.id,
  }]);
  const activationFailure = readActionActivationFailure(params.registry, pluginId, params.action.definition.id);
  return activationFailure ? projectActionActivationFailure(activationFailure) : null;
}

export function readActionActivationFailure(
  registry: ResolvedExecutablePluginRuntimeRegistry,
  pluginId: string,
  localId: string,
  occurrenceId?: string,
): PluginCompatibilityDiagnostic | undefined {
  return registry.targetActivationFacts?.find((fact) => (
    fact.pluginId === pluginId && fact.status === 'unavailable'
    && (occurrenceId === undefined || fact.occurrenceId === occurrenceId)
    && fact.required.some((registration) => (
      registration.family === 'actions' && registration.localId === localId
    ))
  ))?.diagnostics[0];
}

export function projectActionActivationFailure(activationFailure: PluginCompatibilityDiagnostic) {
  const diagnostic = readPluginActionFailureAuthorPayload(activationFailure.details);
  const cause = readPluginModuleFailureCause(activationFailure.details);
  return actionHandlerNotStartedFailure(
    activationFailure.code,
    activationFailure.message,
    diagnostic.failureCause ? { failureCause: diagnostic.failureCause } : cause ? { code: cause.code } : undefined,
  );
}

/**
 * A plugin's child of work that another person started through a Session's Agent. It asks as the
 * same Action does when that Agent calls it directly.
 */
export function isGuestAgentPluginChild(surface: string, context: ActionExecutorContext | undefined): boolean {
  return surface === 'plugin' && context !== undefined && isSharedRequesterActionV1(context)
    && readInitiatingActionCallerV1(context.actionCaller)?.kind === 'session';
}

export async function executeContributedAction(params: Readonly<{
  registry?: ResolvedContributionRegistry;
  runtimeRegistry?: ResolvedExecutablePluginRuntimeRegistry;
  actionId: ActionId | string;
  input?: unknown;
  /** Host routing metadata, never contributed business input or a UI authority claim. */
  clientId?: string;
  /** Host-only read constraint; checked before activation on this registry lease. */
  requiredDangerLevel?: 'safe';
  resolveEnvironmentApprovalScope?: import('@happier-dev/protocol/actions').ActionExecutorDeps['resolveEnvironmentApprovalScope'];
  requiredReadOnly?: true;
  resourceSessionId?: string;
  readObservation?: import('../targetActionRegistry').InvokeTargetActionParams['readObservation'];
  /** Host-admitted settings snapshot; scoped runtimes must never consult ambient Account policy. */
  actionsSettings?: ActionsSettingsV1;
  /** Host-private request from ActionsService.executeWithExecutionOrigin only. */
  captureExecutionOrigin?: true;
  /** Original root authority, captured before normalization or secret projection. */
  approvalExecutionOrigin?: ApprovalExecutionOriginV1;
  /** Set only by the daemon host that retains the approval waiter. */
  daemonHoldsApprovalWaiter?: true;
  /** Private admitted host context; never supplied through Action input. */
  approvalContext?: ActionExecutorContext & Partial<Pick<RpcActionExecutorContext, 'callerInputAuthorization'>>;
  /** Exact native review; consumed only after target admission, without granting role-policy admission. */
  reviewedChild?: HostReviewedChildPortV1;
  /** Equality-only precondition from ActionsService.executeWithExecutionOrigin only. */
  expectedExecutionOrigin?: PluginMachineExecutionOriginV1;
  /** Placement-only equality precondition; never a target selector. */
  expectedExecutionRouting?: PluginMachineExecutionRoutingV1;
  /** Exact daemon placement re-read from a durable target-Action approval subject. */
  expectedApprovalReplayPlacement?: TargetActionApprovalReplayPlacementV1;
  approvedEnvironmentScope?: ActionEnvironmentApprovalScopeAdmissionV1['scope'];
  /** Host-private receiving installation identity for daemon approval replay. */
  approvalReplayInstallationId?: string;
  /**
   * Host-stamped targeted-contribution admission fence. It is never Action
   * input, a target selector, or public SDK call option.
   */
  expectedContributorOccurrenceId?: string;
  /**
   * Optional only when the host admitted this operation with a real runtime
   * materialization. Cold bundled contributors never manufacture this value.
   */
  expectedContributorMaterializationId?: string;
  /** Untrusted committed identity; the answering client resolves it after Action admission. */
  messageActionReference?: MessageActionReferenceV1;
  /** Opaque target-operation evidence forwarded only by the original handle owner. */
  admittedTargetedOperation?: AdmittedTargetedOperationExecutionRequest;
  /** A nested cross-realm call retains its original protocol and handler fence. */
  inheritedTargetedOperation?: Readonly<{
    targetProtocol: RehydratedPluginContributionPointOperationV1;
    beforeHandlerInvocation(): Promise<void>;
  }>;
  /** Private current managed-resource admission; never an SDK or Action-input field. */
  admittedManagedProviderOperation?: AdmittedManagedProviderOperationExecutionRequest;
  /** Private initial check/options credential scope; never a public call option. */
  admittedConnectedAccountPurposeBinding?: AdmittedConnectedAccountPurposeBindingExecutionRequest;
  /** A source Session hands off the execution only after its qualified Action gate admits it. */
  executeAdmittedSessionCollectorRead?: AdmittedConnectedAccountPurposeBindingExecutionRequest['executeBrokeredAction'];
  requestCurrentIntent?: (request: TargetActionCurrentIntentRequest) => Promise<TargetActionCurrentIntentResult>;
  /** Host-stamped: the present person's own UI press reached this plugin-to-plugin call. */
  presentUserIntent?: 'confirmed';
  context: Readonly<{
    defaultSessionId?: string;
    /** Declared target capability surface. */
    surface?: PluginActionSurface;
    /** Actual host invocation origin, never inferred from diagnostic provenance. */
    invocationSurface?: PluginActionSurface;
    /** Receiver-admitted client/Account Action call, never a wire or SDK claim. */
    admittedPluginActionSurface?: 'plugin';
    /** Diagnostic provenance from the immediate plugin caller, never a policy surface. */
    originSurface?: PluginInvocationOriginSurface;
    /** Host-stamped caller provenance for plugin-to-plugin dispatch. */
    caller?: PluginInvocationCaller;
    /** Private original Action admission; never a target authorization surface or SDK input. */
    initiatingActionCaller?: import('@happier-dev/protocol/actions').ActionCaller;
    /** Bounded descriptive fact from the authenticated host-control transport. */
    startedBy?: import('@happier-dev/protocol').WorkflowRunStartedByV1;
    /** Host-private external API authority; never plugin-authored input. */
    externalActionContext?: PluginExternalActionContext;
    /**
     * Request-scoped mounted-caller revalidation from the ingress daemon. The
     * target Action owner consumes it exactly before invoking its handler.
     */
    isMountedCallerCurrent?: () => boolean | Promise<boolean>;
    /** Private admitted Account caller placement; never supplied through the wire or SDK. */
    approvalInputCustody?: 'live_only';
    /** Untrusted transient settlement from the mounted UI ingress only. */
    selectedActionInputCarrier?: PluginUiSelectedActionInputCarrierV1;
    /** Bounded whole-message disclosure stamped by the ingress host. */
    messageAction?: MessageActionAvailableSnapshotV1;
    signal?: AbortSignal;
    facts?: ContributionPolicyFacts;
    operationProgress?: TargetActionOperationProgressPort;
    observePluginExecution?: HostActionOperationRuntime['observePluginExecution'];
    operationRequestId?: string;
    operationRpcContext?: Parameters<HostActionOperationRuntime['observePluginExecution']>[0]['rpcContext']
      & Pick<RpcHandlerContext, 'callerInputAuthorization'>;
    /** Host-owned custody transition after final admission, before plugin code. */
    beforeHandlerInvocation?: () => Promise<void>;
  }>;
}>): Promise<PluginActionExecutionAttempt> {
  const actionId = String(params.actionId);
  const actionRequestId = params.approvalContext?.actionRequestId ?? params.approvalExecutionOrigin?.requestId;
  if (!params.runtimeRegistry && !params.registry && isBuiltInActionId(actionId)) {
    return { matched: false };
  }

  const registry = params.runtimeRegistry
    ?? params.registry;
  if (!registry) {
    return { matched: false };
  }
  const contributes = readContributionRegistry(registry);
  const requestedIdentity = parseQualifiedPluginContributionKey(actionId);
  const resolution = requestedIdentity ? resolveActionContribution(contributes, requestedIdentity) : { status: 'unknown' as const };
  if (resolution.status === 'unavailable') {
    return { matched: true, result: actionHandlerNotStartedFailure(resolution.errorCode, resolution.errorCode) };
  }
  const action = resolution.status === 'available' ? resolution.action : undefined;
  if (!action) {
    const identity = parseQualifiedPluginContributionKey(actionId);
    const admission = identity && contributes.pluginEnablementById?.[identity.pluginId];
    if (identity && admission?.unavailableCode === 'plugin_account_census_failed') {
      return { matched: true, result: {
        ...actionHandlerNotStartedFailure(admission.unavailableCode, `${readPluginName(contributes, identity.pluginId)}: ${describeAccountPluginCensusFailure(admission.unavailableCause)}`),
        retryable: true,
        data: {
          ...(admission.unavailableCause ? { failureCause: admission.unavailableCause } : {}),
          ...(admission.unavailableRequestId ? { details: { requestId: admission.unavailableRequestId } } : {}),
        },
      } };
    }
    if (admission?.unavailableCode === 'organization_policy_plugin_blocked') {
      return { matched: true, result: actionHandlerNotStartedFailure(admission.unavailableCode, ORGANIZATION_BLOCKED_PLUGIN_MESSAGE) };
    }
    return { matched: false };
  }
  const sourceDiscussionId = readActionSourceDiscussionId(
    params.approvalExecutionOrigin?.sessionInputSource ?? params.approvalContext?.sessionInputSource,
  );
  if (sourceDiscussionId && await blocksPublicProviderComment(sourceDiscussionId,
    action.identity ?? parseQualifiedPluginContributionKey(actionId))) {
    return { matched: true, result: actionHandlerNotStartedFailure(
      INTERNAL_DISCUSSION_REPLY_REQUIRED, INTERNAL_DISCUSSION_REPLY_MESSAGE,
    ) };
  }
  const trackedOperation = action.definition.execution?.target === 'daemon' ? action.definition.operation : undefined;
  const observeOperation = trackedOperation ? params.context.observePluginExecution : undefined;

  if (params.requiredDangerLevel === 'safe' && action.definition.dangerLevel !== 'safe') {
    return { matched: true, result: actionHandlerNotStartedFailure(
      'plugin_action_read_only_required', 'This source requires a read-only contributed Action',
    ) };
  }

  const surface = params.context.surface ?? 'cli';
  const invocationSurface = params.context.invocationSurface ?? surface;
  const clientTarget = (
    typeof action.definition.execution === 'object'
    && action.definition.execution !== null
    && 'target' in action.definition.execution
    && action.definition.execution.target === 'client'
  );
  const accountTarget = typeof action.definition.execution === 'object'
    && action.definition.execution !== null
    && 'target' in action.definition.execution
    && action.definition.execution.target === 'account';
  if ((params.requiredReadOnly || params.readObservation)
    && (clientTarget || !params.readObservation && (action.definition.readOnly === undefined || action.definition.readOnly === false))) {
    return { matched: true, result: actionHandlerNotStartedFailure(
      'plugin_action_read_only_required', 'This Resource requires an explicitly declared read operand',
    ) };
  }
  if (params.messageActionReference && !clientTarget) {
    return { matched: true, result: actionHandlerNotStartedFailure(
      'plugin_message_action_unavailable',
      'This Action cannot resolve an explicit client Message reference',
    ) };
  }
  if (params.clientId !== undefined && !clientTarget) {
    return { matched: true, result: actionHandlerNotStartedFailure(
      'client_routing_not_applicable', 'clientId is only supported for client-targeted Actions',
    ) };
  }
  // Only authenticated host automated origins can use the reverse channel.
  // Plugin provenance and host-private execution bindings cannot be flattened
  // into a host invocation on another process. An ordinary root invocation's
  // approval origin is descriptive custody, not a replay binding: the answering
  // client's canonical dispatcher still admits its own Action and approval.
  if (clientTarget && (
    (invocationSurface !== 'agent' && invocationSurface !== 'mcp' && invocationSurface !== 'cli')
    || params.context.caller !== undefined
    || params.context.externalActionContext !== undefined
    || params.captureExecutionOrigin !== undefined
    || params.expectedExecutionOrigin !== undefined
    || params.expectedExecutionRouting !== undefined
    || params.expectedApprovalReplayPlacement !== undefined
    || params.admittedTargetedOperation !== undefined
    || params.admittedManagedProviderOperation !== undefined
    || params.admittedConnectedAccountPurposeBinding !== undefined
  )) {
    return {
      matched: true,
      result: actionHandlerNotStartedFailure(
        'plugin_action_client_target_unavailable',
        'Client-target actions must execute on the invoking UI client',
      ),
    };
  }

  // An admitted client/Account Action calls the target on its plugin surface,
  // independently of the physical origin retained for confirmation. Otherwise
  // the declared-surface check follows the host-stamped invocation origin, not
  // the caller kind. A mounted Plugin UI invocation derives a plugin-kind
  // caller — the plugin that owns the validated mount — but its authority is
  // the user's UI interaction itself: the daemon ingress admits that caller
  // only after matching the request's mounted binding against the live
  // registry lease, so the `ui`/`voice` execution surface it stamped is UI
  // authority no direct plugin call can claim. The plugin runtime
  // (ActionsService) and background/automation ingresses are the real
  // plugin-authority callers and check the target's `plugin` surface.
  const pluginId = action.pluginId;
  if (!pluginId) {
    return {
      matched: true,
      result: actionHandlerNotStartedFailure(
        'plugin_action_handler_missing',
        'Plugin action requires a daemon entry handler',
      ),
    };
  }
  const starRoot = readGithubStarRootActionV1(pluginId, action.definition.id);
  if (starRoot && params.approvalContext?.externalActionExecutionAuthorization?.binding.actionId !== starRoot) {
    return { matched: true, result: actionHandlerNotStartedFailure(
      'plugin_action_unavailable', 'GitHub starring requires its admitted Machine Action',
    ) };
  }
  const contributedActionSettingsId = resolveContributedActionSettingsId(
    pluginId,
    action.definition.id,
  );
  const reviewedInput = params.input ?? null;
  const reviewedOperation = contributedActionSettingsId
    ? readHostReviewedChildOperationV1(params.approvalContext, contributedActionSettingsId, reviewedInput) : null;
  const hasAdmittedReview = contributedActionSettingsId !== null
    && isHostAdmittedReviewedChildPolicyV1(reviewedOperation, contributedActionSettingsId, reviewedInput);
  const actionSurface = params.context.admittedPluginActionSurface
    ?? (invocationSurface === 'plugin' || invocationSurface === 'background' ? 'plugin' : invocationSurface);
  if (!hasAdmittedReview && action.definition.surfaces[actionSurface] !== true) {
    return {
      matched: true,
      result: actionHandlerNotStartedFailure(
        'plugin_action_unavailable',
        'Plugin action is not available on the requested surface',
      ),
    };
  }
  // Another person's work doesn't change the Account or read what it keeps outside this Session. Two choices weren't theirs: the child step of a deployment they were
  // admitted to (any other parent only wraps their own request), and the Saved Secret in a step of the Account's own Workflow. The
  // second answers only for Actions whose input decides: an Action that is always the Account's own isn't about a secret.
  const chosenByAccount = hasAdmittedReview && reviewedOperation !== null && isDeploymentActionIdV1(reviewedOperation.parent.actionId)
    || contributedActionSettingsId !== null && !pluginActionDeclarationAlwaysNeedsAccountOwner(action.definition)
      && hasOwnWorkflowStepSecretsV1(params.approvalContext, contributedActionSettingsId);
  // Comments, reviews and merges go out with the hosting account this Action's plugin signs in with.
  const reachesHostingService = (contributes.scmHostingProviders ?? []).some(provider => provider.pluginId === pluginId);
  const actsAtHostingService = reachesHostingService && action.definition.dangerLevel !== 'safe' && action.definition.dangerLevel !== 'writesLocal';
  const readsAtHostingService = reachesHostingService && action.admittedTarget?.hostAccessRequests.some(({ request }) => request.capability === 'connectedAccounts');
  const accountChangeRefusal = chosenByAccount ? null
    : actsAtHostingService ? readHostingAccountRefusalV1(params.approvalContext)
    : pluginActionDeclarationChangesAccountForInput(action.definition, params.input)
      || pluginActionDeclarationReadsAccountContentForInput(action.definition, params.input)
      || readsAtHostingService && await readsBeyondSessionRepository(params.approvalContext, params.input) ? readAccountChangeRefusalV1(params.approvalContext) : null;
  if (accountChangeRefusal) {
    return { matched: true, result: actionHandlerNotStartedFailure(accountChangeRefusal.errorCode, accountChangeRefusal.error) };
  }
  // An Action that declares nothing still runs; the services it gets don't use what is the Account's own.
  const accountUseRefusal = chosenByAccount ? null : readAccountChangeRefusalV1(params.approvalContext);
  const replayingApproval = params.expectedApprovalReplayPlacement !== undefined;
  const requesterPolicy = params.approvalContext?.externalRequesterPolicy;
  const sourceAdmittedPolicy = requesterPolicy?.admittedSessionCollector ? requesterPolicy : undefined;
  const internalStepId = isCalledAsInternalStep(action.definition, actionSurface) ? contributedActionSettingsId : null;
  const savedActionsSettings = replayingApproval || sourceAdmittedPolicy ? undefined
    : params.actionsSettings ?? createActionSettingsProvider().getActionsSettings();
  const accountActionsSettings = savedActionsSettings && internalStepId
    ? omitInternalStep(savedActionsSettings, internalStepId) : savedActionsSettings;
  const savedApprovalProfile = params.approvalContext?.approvalProfile;
  const boundApprovalProfile = savedApprovalProfile?.profile && internalStepId
    ? { ...savedApprovalProfile, profile: omitInternalStep(savedApprovalProfile.profile, internalStepId) } : savedApprovalProfile;
  const profiledActionsSettings = accountActionsSettings && resolveProfiledActionsSettingsV1(accountActionsSettings,
    params.approvalContext?.approvalProfileId, {
      boundProfile: boundApprovalProfile ?? null,
      approvalProfileTeamOrGroupDerived: params.approvalContext?.approvalProfileTeamOrGroupDerived,
      context: params.approvalContext,
    }).settings;
  // A present person's own UI press reached this Action through a plugin without
  // reviewing it. The Action's own policy decides as that press (owner 2026-11-15,
  // option A): UI-surface defaults and Settings, plus the plugin row it is called on.
  const approvalContextForPress = params.approvalContext;
  const presentsOwnUiReview = approvalContextForPress?.surface === 'ui'
    && (isPresentUserHostInvocation(approvalContextForPress)
      || isHomeAdmittedPresentUserHostInvocation(approvalContextForPress, ACTION_INVOKE_ACTION_ID_V1));
  const ownPressChild = params.presentUserIntent === 'confirmed' && !hasAdmittedReview && !params.reviewedChild
    && actionSurface === 'plugin' && presentsOwnUiReview;
  // An admitted review finishes after a later Off (next natural boundary). An own
  // press child is checked on its own surface and as that UI press.
  const settingsUnavailable = hasAdmittedReview || !profiledActionsSettings ? null
    : checkContributedActionSettingsAvailability({ action, surface: actionSurface,
      actionsSettings: profiledActionsSettings })
    ?? (ownPressChild && !internalStepId ? checkContributedActionSettingsAvailability({ action, surface: 'ui',
      actionsSettings: profiledActionsSettings }) : null);
  if (settingsUnavailable) return { matched: true, result: settingsUnavailable };

  // Native consent answers review only. The target's original context still
  // admits its Session, availability and host-access policy below.
  const reviewContext = params.reviewedChild
    ? { ...params.approvalContext, hostReviewedChild: params.reviewedChild }
    : params.approvalContext;
  const admittedReviewOperation = params.reviewedChild && contributedActionSettingsId !== null
    ? readHostReviewedChildOperationV1(reviewContext, contributedActionSettingsId, reviewedInput)
    : reviewedOperation;
  const reviewAdmitted = params.reviewedChild && contributedActionSettingsId !== null
    ? isHostAdmittedReviewedChildPolicyV1(admittedReviewOperation, contributedActionSettingsId, reviewedInput)
    : hasAdmittedReview;
  const declarationCaller = params.approvalContext?.actionCaller;
  const mountedPluginUiAction = invocationSurface === 'ui'
    && params.approvalContext?.mountedHostedUiAction && declarationCaller?.kind === 'plugin';
  const mountedOwnUiAction = mountedPluginUiAction && declarationCaller.pluginId === pluginId;
  // As in the App, an Action that takes the present person's press takes it from any plugin's page. The press
  // answers for this Action alone: its nested effects follow the plugin whose page it is.
  const pressedOnPluginPage = mountedOwnUiAction || mountedPluginUiAction && action.definition.dangerLevel !== 'destructive'
    && action.definition.confirmationWhen !== undefined && 'presentUserUi' in action.definition.confirmationWhen;
  const declarationAuthority = accountTarget && pressedOnPluginPage
    ? 'present_user' : params.approvalContext?.authority ?? 'account_automation';
  const sharedRequester = params.approvalContext !== undefined && isSharedRequesterActionV1(params.approvalContext);
  const guestAgentChild = isGuestAgentPluginChild(actionSurface, params.approvalContext);
  const binding = params.approvalContext?.externalActionExecutionAuthorization?.binding;
  const mountedHostedUiEffect = mountedOwnUiAction && !sharedRequester && !!binding
    && binding.accountId === binding.custodianAccountId;
  const resolveContributedApproval = contributedActionSettingsId !== null && accountActionsSettings && profiledActionsSettings
    ? (definition: ResolvedActionDefinition, surfaceDefault: boolean, actionInput: unknown,
        contributedActionWrites: boolean,
        environmentAdmission?: ActionEnvironmentApprovalScopeAdmissionV1,
        includeOriginProfile = true) => {
        const manifestDefault = guestAgentChild
          ? pluginActionRequiresPresentUserIntent(definition, 'agent', actionInput, declarationAuthority) : surfaceDefault;
        const context = { ...reviewContext, ...(boundApprovalProfile ? { approvalProfile: boundApprovalProfile } : {}), surface: admittedReviewOperation || ownPressChild ? reviewContext?.surface
          : guestAgentChild ? 'agent' as const : actionSurface };
        if (!includeOriginProfile) {
          context.approvalProfileId = undefined;
          context.approvalProfile = undefined;
          context.approvalProfileTeamOrGroupDerived = undefined;
          context.workflowApprovalProfileSource = undefined;
          context.sessionApprovalConsents = undefined;
        }
        const routing = resolveActionApprovalRouting({ actionId: ACTION_INVOKE_ACTION_ID_V1, profileActionId: contributedActionSettingsId,
          contributedActionWrites,
          spec: getActionSpec(ACTION_INVOKE_ACTION_ID_V1), settings: accountActionsSettings,
          approvalScope: environmentAdmission?.scope ?? undefined,
          ...(environmentAdmission?.targetApproval ? { targetApproval: environmentAdmission.targetApproval } : {}),
          defaultSafety: definition.safety, input: admittedReviewOperation ? reviewedInput : actionInput,
          defaultUiConfirmation: manifestDefault,
          defaultConfirmation: manifestDefault || sharedRequester && definition.dangerLevel === 'writesRemote'
            && pluginActionDeclarationRequiresConfirmationForInput(definition, invocationSurface, actionInput, declarationAuthority),
          reviewAdmitted,
          approvedOperation: admittedReviewOperation,
          context,
        });
        // The person also chose Ask for this Action's plugin callers; it asks them too.
        const pluginAsk = (ownPressChild || guestAgentChild) && readExplicitActionApprovalPreferenceV1(contributedActionSettingsId,
          includeOriginProfile ? profiledActionsSettings : accountActionsSettings,
          { ...context, surface: 'plugin' }, environmentAdmission?.scope ?? undefined) === true;
        return { routing, required: routing.deciderRequirement ?? (routing.required || routing.uiConfirmationRequired === true || pluginAsk) };
      }
    : undefined;

  const runtimeRegistry = isExecutablePluginRuntimeRegistry(registry)
    ? registry
    : null;
  if (accountTarget !== (runtimeRegistry?.executionRealm === 'account')) {
    return { matched: true, result: actionHandlerNotStartedFailure(
      runtimeRegistry?.executionRealm === 'account' ? 'plugin_action_machine_required' : 'plugin_action_execution_placement_unavailable',
      'The Action is unavailable in this execution host',
    ) };
  }
  const managedCustodyInput = { contributes, runtimeRegistry, action, operation: params.admittedManagedProviderOperation,
    probeBinding: params.admittedConnectedAccountPurposeBinding };
  const managedCustodyRefusal = await checkManagedProviderOperationCustody({ ...managedCustodyInput,
    input: params.input, approvalContext: params.approvalContext });
  if (managedCustodyRefusal !== null) return { matched: true, result: managedCustodyRefusal };
  const isManagedCustodyCurrent = () => isAdmittedManagedProviderCustodyCurrent(managedCustodyInput);
  const admittedTargetedOperation = params.admittedTargetedOperation;
  const expectedContributorOccurrenceId = admittedTargetedOperation === undefined
    ? params.expectedContributorOccurrenceId
    : admittedTargetedOperation.contributorOccurrenceId;
  const expectedContributorMaterializationId =
    params.expectedContributorMaterializationId;
  if (
    admittedTargetedOperation !== undefined
    && params.expectedContributorOccurrenceId !== undefined
    && params.expectedContributorOccurrenceId
      !== admittedTargetedOperation.contributorOccurrenceId
  ) {
    return { matched: true, result: admittedTargetedOperationInvalid() };
  }
  if (
    expectedContributorMaterializationId !== undefined
    && expectedContributorOccurrenceId === undefined
  ) {
    return { matched: true, result: admittedContributorOccurrenceRetired() };
  }
  if (
    admittedTargetedOperation !== undefined
    && !matchesAdmittedTargetedOperation(admittedTargetedOperation, action, params.context.caller)
  ) {
    return { matched: true, result: admittedTargetedOperationInvalid() };
  }
  const replayPlacement = params.expectedApprovalReplayPlacement;
  // Agent and MCP callers get the operation receipt at admission. A live-only Ask
  // then waits inside that operation, held by this daemon (F10, ruling B).
  const admissionResponse = actionSurface !== 'plugin' && (invocationSurface === 'agent' || invocationSurface === 'mcp')
    && !params.approvalContext?.approvedActionReplay && !params.expectedApprovalReplayPlacement;
  let announceLiveAsk: ((artifactId: string) => void) | undefined;
  const liveAsk = observeOperation && trackedOperation && admissionResponse && params.daemonHoldsApprovalWaiter
    ? new Promise<string>(resolve => { announceLiveAsk = resolve; }) : undefined;
  const retainedApprovalProgress = params.daemonHoldsApprovalWaiter && actionSurface !== 'plugin'
    && (invocationSurface === 'cli' || invocationSurface === 'api')
    ? params.approvalContext?.operationOwnerUpdate : undefined;
  let waitedForApproval = false;
  let approvalProfileSource: ReturnType<typeof resolveActionApprovalRouting>['approvalProfileSource'];
  // The pressing person reviews in their own UI: the parent carries its review
  // back for a digest-bound re-press. Never a self-approval Artifact.
  const requestCurrentIntent = ownPressChild
    ? async (): Promise<TargetActionCurrentIntentResult> => ({ status: 'unavailable', code: 'action_interactive_review_required' })
    // Durable replay already acquired placement and holds the confirmed Ask.
    : params.requestCurrentIntent && !replayPlacement
    ? async (request: TargetActionCurrentIntentRequest): Promise<TargetActionCurrentIntentResult> => {
        if (!runtimeRegistry) return { status: 'unavailable', code: 'plugin_action_current_intent_unavailable' };
        if (params.daemonHoldsApprovalWaiter && actionSurface === 'ui' && presentsOwnUiReview
          && request.automaticChecks?.humanApprovalRequired !== false) {
          return { status: 'unavailable', code: 'action_interactive_review_required' };
        }
        const projectedInput = projectTargetActionApprovalInput(request.action.input, request.action.secretInputPaths ?? []);
        // Declared live custody, confidential input, an open App and Account hosts
        // without a replay-placement producer belong to the existing live waiter.
        const liveOnly = clientTarget || params.context.approvalInputCustody === 'live_only'
          || action.definition.approvalInputCustody === 'live_only'
          || (projectedInput?.confidentialPaths.length ?? 0) > 0
          || (accountTarget && !runtimeRegistry.resolveCurrentPluginApprovalReplayPlacement);
        const currentIntentRequest = accountTarget || (liveOnly && (announceLiveAsk || retainedApprovalProgress)) ? {
          ...request,
          onLiveApprovalRequested: (artifactId: string) => {
            waitedForApproval = true;
            request.onLiveApprovalRequested?.(artifactId);
            if (liveOnly) {
              announceLiveAsk?.(artifactId);
              // Report the persisted approval while this daemon holds the private input.
              retainedApprovalProgress?.update({ progress: { phase: 'waiting_for_approval', label: 'Waiting for approval',
                approval: { kind: 'approval_request_created', artifactId, actionId: ACTION_INVOKE_ACTION_ID_V1 } } });
            }
          },
        } : request;
        const requestedSurface = request.invocationSurface ?? request.surface;
        const deferredSurface = requestedSurface === 'api' || requestedSurface === 'cli'
          || requestedSurface === 'agent' || requestedSurface === 'mcp' ? requestedSurface : null;
        const needsApprovalPlacement = (deferredSurface !== null || sharedRequester)
          && pluginActionRequiresPresentUserIntent(request.action, requestedSurface, request.action.input);
        if (!liveOnly && !needsApprovalPlacement) return await params.requestCurrentIntent!(currentIntentRequest);
        const retainedInput = { action: { pluginId: request.action.pluginId, localId: request.action.localId },
          input: projectedInput?.input ?? request.action.input };
        const requesterAdmission = resolveApprovalRequesterConfirmationV1({ context: params.approvalContext,
          actionId: 'action.invoke', input: retainedInput, required: sharedRequester });
        if (!requesterAdmission.ok) return { status: 'unavailable', code: requesterAdmission.errorCode };
        const { requesterConfirmation } = requesterAdmission;
        let placement: TargetActionApprovalReplayPlacementV1 | undefined;
        let placementServerIdentityId: string | undefined;
        // Standalone live custody needs no Machine. A daemon-held waiter must
        // retain its host's own placement so another client can deliver consent.
        if (!liveOnly || params.daemonHoldsApprovalWaiter) {
          const currentPlacement = await resolveCurrentTargetApprovalReplayPlacement(
            runtimeRegistry,
            pluginId,
            request.signal,
          );
          if (currentPlacement.status === 'aborted' || (!liveOnly && currentPlacement.status !== 'resolved')) {
            return {
              status: 'unavailable',
              code: currentPlacement.status === 'aborted'
                ? 'plugin_action_aborted'
                : 'plugin_action_execution_origin_unavailable',
            };
          }
          if (currentPlacement.status === 'resolved') {
            placementServerIdentityId = currentPlacement.placement.serverIdentityId;
            placement = Object.freeze({
              serverId: currentPlacement.placement.serverId,
              machineId: currentPlacement.placement.machineId,
              ...(params.context.defaultSessionId === undefined
                ? {}
                : { defaultSessionId: params.context.defaultSessionId }),
            });
          }
        }
        const originSurface = deferredSurface ?? (requestedSurface === 'plugin' || placement ? parseActionSurfaceKey(requestedSurface) : null);
        // The source holds the live read operand. Its Ask returns to this
        // Session host with the ordinary local origin. The collector proof
        // stays in the admitted effect closure.
        let originContext = params.executeAdmittedSessionCollectorRead ? {
          ...params.approvalContext, externalActionExecutionAuthorization: undefined,
          externalActionCredential: undefined, externalActionTarget: undefined,
          originalActionEnvelope: undefined, executionRunTargetMachineId: params.approvalContext?.defaultSessionMachineId,
        } : params.approvalContext;
        let resealedRequester = false;
        const retainedAuthorization = params.executeAdmittedSessionCollectorRead ? undefined
          : params.approvalExecutionOrigin?.externalActionExecutionAuthorization;
        const admittedAuthorization = originContext?.externalActionExecutionAuthorization;
        if (retainedAuthorization?.requesterAccountContext && admittedAuthorization) {
          if (retainedAuthorization.token !== admittedAuthorization.token
            || !sameStrictJsonValue(retainedAuthorization.binding, admittedAuthorization.binding)) {
            return { status: 'unavailable', code: 'approval_context_unavailable' };
          }
          // Re-entry signs the already retained proof, not a newly randomized
          // box. Actual execution continues to use the reopened private ports.
          originContext = { ...originContext, externalActionExecutionAuthorization: retainedAuthorization };
        }
        const authorization = originContext?.externalActionExecutionAuthorization;
        const binding = authorization?.binding;
        if (!liveOnly && authorization && binding && 'authentication' in binding
          && (binding.authentication.kind === 'account' || binding.authentication.kind === 'terminal')
          && !binding.sessionActionOrigin && !binding.workflowActionOrigin
          && !isOriginalOwnAccountActionCustody(binding) && !authorization.requesterAccountContext
          && !authorization.invocationTransportKey) {
          // An encrypted invocation with its own transport key already owns replay.
          // Live admission otherwise deliberately strips the incoming credential box.
          // Durable replay must retain the same admitted source, not borrow
          // the later approval decider's Account. Its private owner alone can
          // reseal that exact root for this installation.
          const installation = readInstallationIdentityIfExistsSync();
          const seal = authorization.requesterAccountProjection?.sealRequesterAccountContext;
          if (!installation || installation.installationId !== binding.installationId || !seal) {
            return { status: 'unavailable', code: 'approval_context_unavailable' };
          }
          const sealed = await seal({ authorization, purpose: { kind: 'external_action' },
            ...await readOwnInstallationRecipient(installation) });
          if (!sealed?.requesterAccountContext || sealed.token !== authorization.token
            || !sameStrictJsonValue(sealed.binding, binding)) {
            return { status: 'unavailable', code: 'approval_context_unavailable' };
          }
          originContext = { ...originContext, externalActionExecutionAuthorization: sealed };
          resealedRequester = true;
        }
        // The outer Action captures caller authority before this target's
        // placement is known. Fill only its absent Machine from the admitted
        // host; existing routing, caller, credential and input proof stay exact.
        const capturedOrigin = !requesterConfirmation && !resealedRequester && !params.executeAdmittedSessionCollectorRead
          ? params.approvalExecutionOrigin : undefined;
        const executionOriginV1 = (capturedOrigin && placement && capturedOrigin.machineId === undefined
          ? { ...capturedOrigin, machineId: placement.machineId }
          : capturedOrigin) ?? (originSurface === null ? null : buildApprovalExecutionOriginV1({
          actionId: 'action.invoke',
          input: requesterConfirmation ? retainedInput : { action: { pluginId: request.action.pluginId, localId: request.action.localId }, input: request.action.input },
          ...(requesterConfirmation ? { requesterConfirmation } : {}),
          context: {
            ...originContext,
            serverIdentityId: originContext?.serverIdentityId ?? placementServerIdentityId,
            surface: originSurface,
            actionCaller: params.approvalContext?.actionCaller ?? params.context.initiatingActionCaller ?? { kind: 'host' },
            ...(placement ? { serverId: placement.serverId, executionRunTargetMachineId: placement.machineId } : {}),
            actionRequestId: actionRequestId ?? randomUUID(),
          },
          targetSessionId: placement?.defaultSessionId ?? params.context.defaultSessionId ?? null,
        }));
        // A portable Account registry has no Machine resolver. Signed API consent
        // returns to the daemon already bound into its immutable execution origin.
        if (liveOnly && requestedSurface === 'api' && !placement
          && executionOriginV1?.externalActionExecutionAuthorization && executionOriginV1.machineId) {
          placement = Object.freeze({
            serverId: executionOriginV1.serverId,
            machineId: executionOriginV1.machineId,
            ...(executionOriginV1.sessionId ? { defaultSessionId: executionOriginV1.sessionId } : {}),
          });
        }
        if (requesterConfirmation && (!executionOriginV1?.externalActionExecutionAuthorization || !executionOriginV1.externalActionInputSignature)) {
          return { status: 'unavailable', code: 'approval_requester_unavailable' };
        }
        const result = await params.requestCurrentIntent!({
          ...currentIntentRequest,
          // The calling plugin waits for its child's result, so its Ask is held here rather than deferred.
          ...(liveOnly || guestAgentChild && requestedSurface === 'plugin' ? { approvalInputCustody: 'live_only' } : {}),
          ...(placement ? { replayPlacement: placement } : {}),
          ...(executionOriginV1 ? { executionOriginV1: approvalProfileSource
            ? { ...executionOriginV1, approvalProfileSource } : executionOriginV1 } : {}),
          ...(requesterConfirmation ? { requesterConfirmation } : {}),
        });
        return result;
      }
    : params.requestCurrentIntent;
  if (clientTarget) {
    const requesterRefusal = readClientActionRequesterRefusal(params.approvalContext);
    if (requesterRefusal) return { matched: true, result: actionHandlerNotStartedFailure(requesterRefusal.errorCode, requesterRefusal.error) };
    const currentOccurrenceId = runtimeRegistry?.readPluginOccurrenceId?.(pluginId);
    const contributorOccurrenceId = expectedContributorOccurrenceId ?? currentOccurrenceId;
    if (!contributorOccurrenceId || await readExpectedPluginMismatch({
      runtimeRegistry, pluginId, expectedOccurrenceId: contributorOccurrenceId,
      ...(expectedContributorMaterializationId === undefined ? {} : {
        expectedMaterializationId: expectedContributorMaterializationId,
      }),
      materializationPhase: 'active',
    })) {
      return { matched: true, result: admittedContributorOccurrenceRetired() };
    }
    if (params.context.signal?.aborted) {
      return { matched: true, result: actionHandlerNotStartedFailure('plugin_action_aborted', 'Action invocation was cancelled') };
    }
    if (!runtimeRegistry?.executeClientAction) {
      return { matched: true, result: actionHandlerNotStartedFailure(
        params.clientId ? 'client_not_available' : 'plugin_action_client_target_unavailable', 'No answering UI client is available',
      ) };
    }
    const request = UiContributedActionExecuteRequestV1Schema.safeParse({
      v: 1, action: { pluginId, localId: action.definition.id },
      input: params.input ?? null, surface: invocationSurface,
      ...(actionRequestId ? { actionRequestId } : {}),
      ...(params.messageActionReference ? { messageActionReference: params.messageActionReference } : {}),
      expectedContributorOccurrenceId: contributorOccurrenceId,
      ...(params.context.defaultSessionId === undefined ? {} : { defaultSessionId: params.context.defaultSessionId }),
      ...(params.requiredDangerLevel === undefined ? {} : { requiredDangerLevel: params.requiredDangerLevel }),
    });
    if (!request.success) {
      return { matched: true, result: {
        ...actionHandlerNotStartedFailure('plugin_action_input_invalid', 'Client Action request is invalid'),
        details: { issues: projectActionInputIssues(request.error) },
      } };
    }
    // The host-stamped admission names the acting Account; the daemon's client transport
    // reaches only its own Account's Apps, whichever host route invoked this Action.
    const principalAccountId = readActionPrincipalAccountId(params.approvalContext);
    // The answering app applies its ordinary Account policy. This request carries
    // no origin profile, so an Ask that only the profile requires is asked here,
    // while the live call waits.
    const hasOriginProfile = params.approvalContext?.approvalProfileId != null
      || params.approvalContext?.approvalProfile?.profile != null;
    return { matched: true, result: await runtimeRegistry.executeClientAction(request.data, {
      ...(hasOriginProfile && resolveContributedApproval ? {
        admitDispatch: async (accountDeclaration, dispatch, chooseApp) => {
          const definition = accountDeclaration ? toActionDefinition(accountDeclaration) : action.definition;
          const actionInput = request.data.input;
          // The App's executable parser runs after dispatch. Only a declaration
          // that is read-only for every input proves this hop cannot change anything.
          const writes = projectPluginActionReadOnlySideEffectClass(definition.readOnly) !== 'read';
          const manifestDefault = pluginActionRequiresPresentUserIntent(definition, invocationSurface, actionInput, declarationAuthority);
          const approval = resolveContributedApproval(definition, manifestDefault, actionInput, writes);
          if (!approval.required || approval.routing.profile?.status !== 'available') return await dispatch();
          // A conditional confirmation can change after the App parses the input.
          const appManifestConfirmation = definition.confirmationWhen === undefined && manifestDefault;
          if (resolveContributedApproval(definition, appManifestConfirmation, actionInput, writes, undefined, false).required) return await dispatch();
          const sourceCustody = runtimeRegistry.readPluginSourceCustody?.(pluginId);
          const declaration = accountDeclaration ?? action.admittedTarget?.declaration;
          if (!requestCurrentIntent || !sourceCustody || !declaration) return actionHandlerNotStartedFailure(
            'plugin_action_current_intent_unavailable', 'Client Action requires approval on its invoking host');
          approvalProfileSource = approval.routing.approvalProfileSource;
          // Approving can itself change which App was used last, so the App is fixed before the person is asked.
          const chosen = await chooseApp();
          if ('refusal' in chosen) return chosen.refusal;
          const secretInputs = readTargetActionSecretInputs(declaration);
          let settled: PluginActionExecutorResult | undefined;
          const asked = await createTargetActionExecutor({
            resolve: () => ({
              qualifiedId: `${pluginId}/actions/${definition.id}`, pluginId, localId: definition.id, occurrenceId: contributorOccurrenceId,
              title: declaration.title, dangerLevel: declaration.dangerLevel, scopes: declaration.scopes, surfaces: declaration.surfaces,
              ...(declaration.confirmation === undefined ? {} : { confirmation: declaration.confirmation }),
              ...(declaration.confirmationWhen === undefined ? {} : { confirmationWhen: declaration.confirmationWhen }),
              ...(declaration.personOnly ? { personOnly: declaration.personOnly } : {}),
              ...secretInputs,
              approvalRequiredByActionSettings: true, hostAccess: [], input: actionInput, sourceCustody, policyFingerprint: '',
              ...(approval.routing.deciderRequirement ? { deciderRequirement: approval.routing.deciderRequirement } : {}),
            }),
            resolveAuthorizationFacts: () => ({ generation: { targetGeneration: contributorOccurrenceId,
              desiredGeneration: contributorOccurrenceId, appliedGeneration: contributorOccurrenceId },
              resourceSelections: [], scopedGrants: [], operatingSystemAuthorization: [] }),
            // Only an approval needs this; the daemon starts without the plugin services.
            resolveHostBinding: async resolved => {
              const { createPluginInvocationServiceBinding } = await import('@/plugins/runtime/invocation/services/unavailable');
              return { action: resolved, serviceBinding: createPluginInvocationServiceBinding(contributorOccurrenceId, contributorOccurrenceId) };
            },
            requestCurrentIntent: request => requestCurrentIntent({ ...request, answeringApp: chosen.app }),
            invoke: async () => {
              settled = await dispatch(chosen.app);
              // What the App answers is the person's own data (a draft's SQL, a value in an error). It goes to the
              // caller; the approval's stored receipt gets only success, or the error code and whether anything started.
              return settled.ok ? { status: 'executed', value: null }
                : { status: 'failed', code: settled.errorCode, message: settled.errorCode,
                  ...(settled.actionHandlerInvocation ? { actionHandlerInvocation: settled.actionHandlerInvocation } : {}) };
            },
            hostConsumesExecutedValue: true,
          }).execute({ pluginId, localId: definition.id, input: actionInput, surface: invocationSurface,
            invocationAuthority: declarationAuthority,
            ...(params.context.defaultSessionId ? { sessionId: params.context.defaultSessionId } : {}),
            ...(params.context.signal ? { signal: params.context.signal } : {}) });
          // The App's own answer stays the result, whatever happened to the approval's receipt.
          if (settled) return settled;
          return asked.status === 'failed' || asked.status === 'unavailable'
            ? actionHandlerNotStartedFailure(asked.code, asked.message)
            : actionHandlerNotStartedFailure('plugin_action_current_intent_unavailable', 'Client Action requires approval on its invoking host');
        },
      } : {}),
      ...(expectedContributorOccurrenceId === undefined ? { selectAccountClientCustody: true } : {}),
      ...(params.context.signal ? { signal: params.context.signal } : {}),
      ...(principalAccountId ? { principalAccountId } : {}),
      ...(params.clientId === undefined ? {} : { clientId: params.clientId }),
    }) };
  }
  const targetActionInvocations = runtimeRegistry
    ? runtimeRegistry.targetActionInvocations
    : undefined;
  if (runtimeRegistry && targetActionInvocations?.expects(pluginId, action.definition.id)) {
    // Occurrence admission precedes activation: a retired handle must not
    // activate its replacement or be reported as a missing handler.
    const checkAdmittedCurrentness = async (materializationPhase: 'admitted' | 'active'): Promise<PluginActionExecutorResult | null> => {
      if (expectedContributorOccurrenceId !== undefined) {
        const mismatch = await readExpectedPluginMismatch({
          runtimeRegistry,
          pluginId,
          expectedOccurrenceId: expectedContributorOccurrenceId,
          expectedMaterializationId: expectedContributorMaterializationId,
          materializationPhase,
        });
        if (mismatch) {
          // Terminal activation can remove the occurrence from the serving
          // registry while retaining its exact failure in the lifecycle fact.
          const failure = mismatch.currentOccurrenceId === null
            ? readActionActivationFailure(runtimeRegistry, pluginId, action.definition.id, expectedContributorOccurrenceId)
            : undefined;
          logger.warnLocalFile('Plugin Action contributor occurrence refused', {
            pluginId, localId: action.definition.id,
            requestId: actionRequestId,
            expectedOccurrenceId: expectedContributorOccurrenceId,
            currentOccurrenceId: mismatch.currentOccurrenceId,
            code: failure?.code ?? 'plugin_action_generation_retired',
          });
          return failure ? projectActionActivationFailure(failure) : admittedContributorOccurrenceRetired();
        }
      }
      if (admittedTargetedOperation !== undefined
        && await readExpectedPluginMismatch({
          runtimeRegistry,
          pluginId: admittedTargetedOperation.target.pluginId,
          expectedOccurrenceId: admittedTargetedOperation.target.occurrenceId,
          materializationPhase: 'occurrenceOnly',
        })) {
        return admittedTargetOccurrenceRetired();
      }
      return null;
    };
    if (!targetActionInvocations.has(pluginId, action.definition.id)) {
      const beforeDemandCurrentness = await checkAdmittedCurrentness('admitted');
      if (beforeDemandCurrentness !== null) {
        return { matched: true, result: beforeDemandCurrentness };
      }
      let activationFailure: PluginActionExecutorResult | null;
      try {
        activationFailure = await activateOwningPluginForAction({
          registry: runtimeRegistry,
          action,
        });
      } catch (error) {
        activationFailure = actionHandlerNotStartedFailure(
          'plugin_activation_failed',
          projectPluginFailureText(error),
          error,
        );
      }
      if (activationFailure || !targetActionInvocations.has(pluginId, action.definition.id)) {
        // Failed activation can retire its own occurrence. Preserve that cause;
        // stale handles were already refused before demand activation.
        return {
          matched: true,
          result: activationFailure ?? await checkAdmittedCurrentness('active') ?? actionHandlerNotStartedFailure(
            'plugin_action_handler_missing',
            'Declared target action did not publish a committed generation handler',
          ),
        };
      }
    }
    const requiresExecutionOrigin = params.captureExecutionOrigin === true
      || params.expectedExecutionOrigin !== undefined
      || params.expectedExecutionRouting !== undefined;
    const beforeExecutionOrigin = requiresExecutionOrigin
      ? await resolveCurrentTargetExecutionOrigin(
          runtimeRegistry,
          pluginId,
          params.context.signal,
          params.captureExecutionOrigin === true,
        )
      : null;
    if (beforeExecutionOrigin && beforeExecutionOrigin.status !== 'resolved') {
      return {
        matched: true,
        result: actionHandlerNotStartedFailure(
          beforeExecutionOrigin.status === 'aborted'
            ? 'plugin_action_aborted'
            : 'plugin_action_execution_origin_unavailable',
          beforeExecutionOrigin.status === 'aborted'
            ? 'Plugin action invocation was aborted'
            : 'Current target execution origin is unavailable',
        ),
      };
    }
    if (beforeExecutionOrigin?.status === 'resolved'
      && ((params.expectedExecutionOrigin !== undefined
        && !arePluginMachineExecutionOriginsEqual(params.expectedExecutionOrigin, beforeExecutionOrigin.origin))
        || (params.expectedExecutionRouting !== undefined
          && !arePluginMachineExecutionRoutingsEqual(
            params.expectedExecutionRouting,
            getPluginMachineExecutionRouting(beforeExecutionOrigin.origin),
          )))) {
      return {
        matched: true,
        result: actionHandlerNotStartedFailure(
          'plugin_action_execution_origin_mismatch',
          'Expected target execution origin does not match the current target',
        ),
      };
    }
    const beforeApprovalReplayPlacement = params.expectedApprovalReplayPlacement === undefined
      ? null
      : await resolveCurrentTargetApprovalReplayPlacement(
          runtimeRegistry,
          pluginId,
          params.context.signal,
        );
    if (beforeApprovalReplayPlacement && beforeApprovalReplayPlacement.status !== 'resolved') {
      return {
        matched: true,
        result: actionHandlerNotStartedFailure(
          beforeApprovalReplayPlacement.status === 'aborted'
            ? 'plugin_action_aborted'
            : 'plugin_action_execution_origin_unavailable',
          beforeApprovalReplayPlacement.status === 'aborted'
            ? 'Plugin action invocation was aborted'
            : 'Current target approval replay placement is unavailable',
        ),
      };
    }
    if (beforeApprovalReplayPlacement?.status === 'resolved'
      && params.expectedApprovalReplayPlacement !== undefined
      && (
        beforeApprovalReplayPlacement.placement.serverId
          !== params.expectedApprovalReplayPlacement.serverId
        || beforeApprovalReplayPlacement.placement.machineId
          !== params.expectedApprovalReplayPlacement.machineId
      )) {
      return {
        matched: true,
        result: actionHandlerNotStartedFailure(
          'plugin_action_execution_origin_mismatch',
          'Persisted target approval does not match the current target execution origin',
        ),
      };
    }
    // The occurrence fence follows every await above (demand activation,
    // execution origin, replay placement), immediately before the target
    // registry admits the handler. `beforeHandlerInvocation` covers the only
    // later await on a person.
    const beforeHandlerCurrentness = await checkAdmittedCurrentness('active');
    if (beforeHandlerCurrentness !== null) {
      return { matched: true, result: beforeHandlerCurrentness };
    }
    const targetProtocol = admittedTargetedOperation?.targetProtocol ?? params.inheritedTargetedOperation?.targetProtocol;
    const validatedInput = targetProtocol === undefined
      ? null
      : validateTargetedOperationInput(targetProtocol, params.input);
    if (validatedInput !== null && !validatedInput.ok) {
      return { matched: true, result: validatedInput.result };
    }
    const caller = params.context.caller?.kind === 'plugin'
      ? Object.freeze({
          ...params.context.caller,
          ...(params.context.originSurface
            ? { originSurface: params.context.originSurface }
            : {}),
        })
      : params.context.caller;
    const exactPurposeBindingSubjectId = params.admittedManagedProviderOperation?.exactPurposeBindingSubjectId
      ?? params.admittedConnectedAccountPurposeBinding?.exactPurposeBindingSubjectId;
    const executeBrokeredAction = params.executeAdmittedSessionCollectorRead
      ?? params.admittedManagedProviderOperation?.executeBrokeredAction
      ?? params.admittedConnectedAccountPurposeBinding?.executeBrokeredAction;
    const nativeCredentials = params.admittedManagedProviderOperation?.managedNativeCredentials;
    const requestId = params.context.operationRequestId ?? params.approvalContext?.actionRequestId ?? undefined;
    const requesterAuthorization = params.approvalContext?.externalActionExecutionAuthorization
      ?? params.approvalContext?.callerInputAuthorization
      ?? params.context.operationRpcContext?.externalActionExecutionAuthorization
      ?? params.context.operationRpcContext?.callerInputAuthorization;
    let asksForSavedData = false;
    let asksOnlyForSavedData = false;
    const targetInvocation = {
      ...(requestId === undefined ? {} : { requestId }),
      ...(executeBrokeredAction ? { executeBrokeredAction } : {}),
      pluginId,
      localId: action.definition.id,
      input: validatedInput === null ? params.input : validatedInput.value,
      ...(params.requiredReadOnly ? { requiredReadOnly: true as const } : {}),
      ...(params.resourceSessionId ? { resourceSessionId: params.resourceSessionId } : {}),
      ...(params.readObservation ? { readObservation: params.readObservation } : {}),
      surface: actionSurface,
      invocationSurface: ownPressChild ? 'ui' as const : invocationSurface,
      invocationAuthority: declarationAuthority,
      ...(mountedHostedUiEffect ? { confirmationAuthority: 'present_user' as const } : {}),
      ...(params.approvalContext ? { approvalContext: sourceAdmittedPolicy
        ? { ...params.approvalContext, actionAutomationPort: undefined, actionAutomationAdmission: undefined }
        // The Action's host steps read the same saved choices as the Action itself.
        : { ...params.approvalContext, ...(accountActionsSettings ? { actionsSettings: accountActionsSettings } : {}),
          ...(mountedHostedUiEffect ? { mountedHostedUiEffect: true as const } : {}) } } : {}),
      ...(beforeApprovalReplayPlacement?.status === 'resolved' && params.approvalReplayInstallationId
        ? { approvalReplayMachine: { machineId: beforeApprovalReplayPlacement.placement.machineId,
            installationId: params.approvalReplayInstallationId } }
        : {}),
      ...resolvePluginInvocationSecretCustody(params.approvalContext, requesterAuthorization),
      ...(accountUseRefusal ? { accountUseRefusal } : {}),
      ...(params.resolveEnvironmentApprovalScope ? { resolveEnvironmentApprovalScope: params.resolveEnvironmentApprovalScope } : {}),
      ...(params.approvalContext?.invocationServices?.machineConnectorSecrets
        ? { machineConnectorSecrets: params.approvalContext.invocationServices.machineConnectorSecrets }
        : {}),
      ...(caller ? { caller } : {}),
      ...(params.context.initiatingActionCaller ? { initiatingActionCaller: params.context.initiatingActionCaller } : {}),
      ...(params.context.startedBy ? { startedBy: params.context.startedBy } : {}),
      ...(params.context.externalActionContext
        ? { externalActionContext: params.context.externalActionContext }
        : {}),
      ...(admittedTargetedOperation === undefined
        ? {}
        : {
          expectedAdmittedTargetOccurrence: Object.freeze({
            pluginId: admittedTargetedOperation.target.pluginId,
            occurrenceId: admittedTargetedOperation.target.occurrenceId,
          }),
        }),
      ...(params.context.isMountedCallerCurrent
        ? { isMountedCallerCurrent: params.context.isMountedCallerCurrent }
        : {}),
      ...(params.context.selectedActionInputCarrier
        ? { selectedActionInputCarrier: params.context.selectedActionInputCarrier }
        : {}),
      ...(params.context.messageAction ? { messageAction: params.context.messageAction } : {}),
      ...(params.context.defaultSessionId ? { sessionId: params.context.defaultSessionId } : {}),
      ...(params.context.signal && !observeOperation ? { signal: params.context.signal } : {}),
      ...(params.context.facts ? { facts: params.context.facts } : {}),
      ...(params.context.operationProgress
        ? { operationProgress: params.context.operationProgress }
        : {}),
      ...(params.admittedManagedProviderOperation || params.admittedConnectedAccountPurposeBinding || params.context.beforeHandlerInvocation || params.inheritedTargetedOperation || (accountTarget && requestCurrentIntent && runtimeRegistry.revalidateAccountExecution)
        ? { beforeHandlerInvocation: async () => {
            await params.context.beforeHandlerInvocation?.();
            await params.inheritedTargetedOperation?.beforeHandlerInvocation();
            // The live waiter crosses a new admission boundary before effects.
            if (waitedForApproval && accountTarget && runtimeRegistry.revalidateAccountExecution
              && !await runtimeRegistry.revalidateAccountExecution(pluginId, params.context.signal)) {
              throw new PluginError({ code: 'plugin_action_generation_retired', message: 'The Account target is retired' });
            }
            if (!await isManagedCustodyCurrent()) {
              throw new PluginError({ code: 'plugin_managed_provider_operation_custody_invalid',
                message: 'The native provisioner role requires current managed-resource custody' });
            }
          } }
        : {}),
      ...(exactPurposeBindingSubjectId === undefined
        ? {}
        : { exactPurposeBindingSubjectId }),
      ...((params.admittedManagedProviderOperation?.onProcessOutput ?? params.approvalContext?.invocationServices?.deploymentBuildOutput) === undefined
        ? {}
        : { execOutputObserver: params.admittedManagedProviderOperation?.onProcessOutput
            ?? params.approvalContext?.invocationServices?.deploymentBuildOutput }),
      ...(params.admittedManagedProviderOperation?.bindProcessInput === undefined
        ? {}
        : { execChannelInput: params.admittedManagedProviderOperation.bindProcessInput }),
      ...(params.admittedManagedProviderOperation?.execTimeoutMs === undefined
        ? {}
        : { execInvocationTimeoutMs: params.admittedManagedProviderOperation.execTimeoutMs }),
      ...(params.admittedManagedProviderOperation?.readBootstrapCredential
        ? { managedBootstrapCredential: {
            role: params.admittedManagedProviderOperation.role,
            readBootstrapCredential: params.admittedManagedProviderOperation.readBootstrapCredential,
            ...(params.admittedManagedProviderOperation.readGuestHostCredential
              ? { readGuestHostCredential: params.admittedManagedProviderOperation.readGuestHostCredential } : {}),
            isCurrent: isManagedCustodyCurrent,
          } }
        : {}),
      ...((params.admittedManagedProviderOperation?.managedSshHostTrust ?? params.approvalContext?.invocationServices?.managedSshHostTrust)
        ? { managedSshHostTrust: params.admittedManagedProviderOperation?.managedSshHostTrust
            ?? params.approvalContext?.invocationServices?.managedSshHostTrust } : {}),
      ...(nativeCredentials
        ? { managedNativeCredentials: nativeCredentials }
        : {}),
      ...(replayPlacement ? { replayPlacement } : {}),
      ...(params.expectedApprovalReplayPlacement === undefined
        ? {}
        : { requireCurrentIntent: true as const, approvedEnvironmentScope: params.approvedEnvironmentScope }),
      ...(sourceAdmittedPolicy ? { isApprovalRequiredByActionSettings: () => sourceAdmittedPolicy.approvalRequired }
        : resolveContributedApproval ? {
          isApprovalRequiredByActionSettings: (manifestDefault: boolean, parsedInput?: unknown,
            environmentAdmission?: ActionEnvironmentApprovalScopeAdmissionV1) => {
            // The target owner parsed this invocation before asking policy.
            // Consent binds its semantic operand, not schema-produced defaults.
            const writes = !pluginActionDeclarationIsReadOnlyForInput(action.definition, parsedInput);
            const approval = resolveContributedApproval(action.definition, manifestDefault, parsedInput, writes, environmentAdmission);
            approvalProfileSource = approval.routing.approvalProfileSource;
            asksOnlyForSavedData = asksForSavedData && !approval.required;
            return asksForSavedData || approval.required || (approval.routing.answeredBySavedAllow ? 'answeredBySavedAllow' : false);
          },
        } : {}),
      ...(requestCurrentIntent ? { requestCurrentIntent: async (request: TargetActionCurrentIntentRequest) => await requestCurrentIntent(
        asksOnlyForSavedData ? { ...request, action: { ...request.action, askedForSavedData: true as const } } : request) } : {}),
    } as const;
    type TargetResult = Awaited<ReturnType<typeof targetActionInvocations.invoke>>;
    /**
     * The call needed what the person saved, which only their own App can open. An Agent's call then becomes an Ask:
     * their yes brings it along. Only for work whose plugin says that it reads saved data.
     */
    const becomesAskForSavedData = (result: TargetResult): boolean => {
      if (asksForSavedData || result.status !== 'failed' || result.code !== 'requester_account_material_unavailable'
        || !requestCurrentIntent || !resolveContributedApproval || invocationSurface === 'ui' || actionSurface === 'plugin'
        || readRequestPluginData(requesterAuthorization).some(sent => sent.pluginId === pluginId)
        || !(contributes.actions ?? []).some(({ pluginId: owner, admittedTarget }) => {
          const execution = admittedTarget?.declaration.execution;
          return owner === pluginId && execution?.target === 'account' && execution.requestDataFor?.actions?.includes(action.definition.id);
        })) return false;
      return asksForSavedData = true;
    };
    const projectTargetResult = async (targetResult: TargetResult): Promise<PluginActionExecutorResult> => {
      if (targetResult.status === 'deferred') {
        return {
          ok: true,
          result: { kind: 'approval_request_created', artifactId: targetResult.artifactId, actionId: 'action.invoke' },
          deferredApprovalArtifactId: targetResult.artifactId,
        };
      }
      const validatedResult = targetResult.status !== 'executed' || targetProtocol === undefined || params.readObservation !== undefined
        ? null
        // A retained outer admission attaches its refusals after this dispatch.
        : validateTargetedOperationResult(targetProtocol, targetResult.value,
          targetInvocation.approvalContext?.sessionTargetsV1?.contributedActionId === contributedActionSettingsId
            ? undefined
            : { declaration: action.definition.sessionTarget, input: targetInvocation.input });
      if (validatedResult !== null && !validatedResult.ok) return validatedResult.result;
      if (targetResult.status === 'executed') {
        // Origin and routing were decided once at admission, before the effect.
        // A known settlement survives later retirement so callers never retry
        // an effect that ran. The origin-bearing request reports the admitted
        // origin as execution evidence; a changed or retired origin is refused
        // at the next admission, never granted later routing authority.
        return {
          ok: true,
          result: validatedResult === null ? targetResult.value : validatedResult.value,
          ...(targetResult.automationNotices ? { automationNotices: targetResult.automationNotices } : {}),
          ...(beforeExecutionOrigin?.status === 'resolved'
            ? { executionOrigin: beforeExecutionOrigin.origin,
              ...(beforeExecutionOrigin.executionMaterialization ? { executionMaterialization: beforeExecutionOrigin.executionMaterialization } : {}) }
            : {}),
        };
      }
      const inputFailure = targetResult.status === 'invalid' && targetResult.code === 'plugin_action_input_schema_invalid'
        && targetResult.issues ? actionInputIssueFailure(...targetResult.issues.map(issue => {
          // The declared operand supplies its repair guidance even when a nested field is malformed.
          const path = issue.path.map(part => typeof part === 'number' ? '[]' : part).join('.');
          const hint = action.definition.inputHints?.fields.find(field => field.description
            && (path === field.path || path.startsWith(`${field.path}.`)));
          return hint ? { ...issue, message: `${issue.message} ${hint.description}` } : issue;
        })) : null;
      return {
        ok: false,
        errorCode: targetResult.code,
        ...(targetResult.automationNotices ? { automationNotices: targetResult.automationNotices } : {}),
        error: inputFailure ? targetResult.code : targetResult.code === 'approval_requester_unavailable'
          ? APPROVAL_REQUESTER_UNAVAILABLE_MESSAGE_V1 : targetResult.message,
        ...(inputFailure ? { details: inputFailure.details } : {}),
        ...(targetResult.retryable === undefined
          ? {}
          : { retryable: targetResult.retryable }),
        ...(targetResult.data === undefined ? {} : { data: targetResult.data }),
        ...(targetResult.actionHandlerInvocation === undefined
          ? {}
          : { actionHandlerInvocation: targetResult.actionHandlerInvocation }),
      };
    };
    if (observeOperation && trackedOperation) {
      const callerSignal = params.context.signal;
      if (callerSignal?.aborted) {
        return { matched: true, result: actionHandlerNotStartedFailure('plugin_action_aborted', 'Action invocation was cancelled') };
      }
      // The caller owns the preparation wait. Once admitted, the operation
      // owns both its handler and any Ask it is still holding.
      const preparation = callerSignal || liveAsk ? new AbortController() : undefined;
      const abortPreparation = () => preparation?.abort(callerSignal?.reason);
      callerSignal?.addEventListener('abort', abortPreparation, { once: true });
      const preparing = targetActionInvocations.prepare(preparation
        ? { ...targetInvocation, signal: preparation.signal } : targetInvocation);
      const admitted = await (liveAsk
        ? Promise.race([preparing.then(prepared => ({ prepared })), liveAsk.then(artifactId => ({ artifactId }))])
        : preparing.then(prepared => ({ prepared })))
        .finally(() => callerSignal?.removeEventListener('abort', abortPreparation));
      if ('prepared' in admitted && admitted.prepared.kind === 'settled') {
        return { matched: true, result: await projectTargetResult(admitted.prepared.result) };
      }
      const rawTitle = action.definition.title;
      const admittedReady = 'prepared' in admitted && admitted.prepared.kind === 'ready' ? admitted.prepared : undefined;
      const heldArtifactId = 'artifactId' in admitted ? admitted.artifactId : undefined;
      const receivesFile = params.approvalContext?.receiveFileUpload !== undefined;
      const observing = observeOperation({ actionId, title: resolvePluginLocalizedStringV2Text(rawTitle),
        operation: trackedOperation, input: targetInvocation.input,
        ...(params.approvalContext ? { actionContext: params.approvalContext } : {}),
        // CLI and SDK callers consume the outer handler result. A child's
        // approval stays progress, rather than completing that invocation.
        // A selected file needs the operation's accepted receipt first so the browser can deliver it.
        ...(!receivesFile && (actionSurface === 'plugin' || invocationSurface === 'cli')
          ? { response: 'terminal' as const }
          : admissionResponse ? { response: 'admission' as const } : {}),
        failureResult: contributedActionFailureResult,
        ...(params.context.operationRpcContext ?? params.approvalContext
          ? { rpcContext: params.context.operationRpcContext ?? params.approvalContext } : {}),
        ...(requestId ? { requestId } : {}),
        ...(params.context.defaultSessionId ? { sessionId: params.context.defaultSessionId } : {}),
        execute: async ({ signal, operationProgress, operationAcceptance, operationOwnerUpdate }) => {
          // As with native host operations, early acceptance must not retire
          // the original requester's services while its actual handler runs.
          const authorization = params.approvalContext?.externalActionExecutionAuthorization
            ?? params.context.operationRpcContext?.externalActionExecutionAuthorization
            ?? params.context.operationRpcContext?.callerInputAuthorization;
          const release = readRequesterAccountActionContext(authorization)?.retain()
            ?? retainRequesterTokenAccountProjection(authorization);
          try {
            let prepared: Awaited<typeof preparing>;
            if (admittedReady) prepared = admittedReady;
            else {
              // The person decides in the Inbox; cancelling the operation withdraws the Ask.
              const withdraw = () => preparation?.abort(signal.reason);
              signal.addEventListener('abort', withdraw, { once: true });
              if (signal.aborted) withdraw();
              if (heldArtifactId) operationOwnerUpdate?.update({ progress: { phase: 'waiting_for_approval', label: 'Waiting for approval',
                approval: { kind: 'approval_request_created', artifactId: heldArtifactId, actionId: 'action.invoke' } } });
              try { prepared = await preparing; }
              finally {
                signal.removeEventListener('abort', withdraw);
                operationOwnerUpdate?.update({ progress: { label: 'Continuing' } });
              }
            }
            if (prepared.kind === 'settled') return await projectTargetResult(prepared.result);
            const operationContext = { signal, operationProgress, operationAcceptance, operationOwnerUpdate };
            const ran = await prepared.run(operationContext);
            if (!becomesAskForSavedData(ran)) return await projectTargetResult(ran);
            const asked = await targetActionInvocations.prepare({ ...targetInvocation, signal });
            return await projectTargetResult(asked.kind === 'settled' ? asked.result : await asked.run(operationContext));
          }
          finally { await release?.(); }
        },
      });
      // An operation that was never admitted cannot hold the Ask; withdraw it.
      const observed = await observing.catch((error: unknown) => { preparation?.abort(); throw error; });
      if (!observed.ok) preparation?.abort();
      return { matched: true, result: observed.ok ? { ok: true, result: AgentRuntimeJsonValueV1Schema.parse(observed.result) } : observed };
    }
    const invokeTarget = () => runTracedExternalActionStage('action.invoke', params.approvalContext?.actionRequestId,
      'contributed.target_invoke', () => targetActionInvocations.invoke(targetInvocation));
    const targetResult = await invokeTarget();
    return {
      matched: true,
      result: await projectTargetResult(becomesAskForSavedData(targetResult) ? await invokeTarget() : targetResult),
    };
  }

  return {
    matched: true,
    result: actionHandlerNotStartedFailure(
      'plugin_action_handler_missing',
      'Plugin action is not bound through named activation',
    ),
  };
}
