import { startsWithoutRequesterAccountKeyV1 } from '../sessions/creation/enrolledWorkflowRunStepV1.js';
import { ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1, ACCOUNT_IDENTITY_DISCONNECT_ACTION_ID_V1, ACTION_IDS, REVIEW_COMMENT_SET_DISPOSITION_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from './actionIds.js';
import { isDiscussionInviteActionIdV1 } from '../discussions/actionIds.js';
import { isSharedRequesterActionV1 } from './actionRequestAttributionV1.js';
import { isRefusedForAnotherPersonV1 } from './executor/accountChangeRefusal.js';
import { isOwnWorkflowStartV1, isOwnWorkflowStepV1 } from './invocationAuthority.js';
import { matchesAdmittedReviewVerificationSuggestion } from '../reviews/reviewRoundBindingV1.js';
import { publishesReviewDecisionV1 } from '../reviews/comments/v1.js';
import { SessionInputCausalPermissionAuthorityV1Schema } from '../sessions/messages/sessionInputCausalPermissionAuthorityV1.js';
import { ACCOUNT_DELETE_ACTION_ID_V1 } from './accountLifecycleActionIdsV1.js';
import { WORKFLOW_TRIGGER_REMOVE_ACTION_ID, WORKFLOW_TRIGGER_UPDATE_ACTION_ID } from './workflowTriggerActionIds.js';
import { choosesApprovalProfileV1, evaluateApprovalProfileSessionAttentionAutoDecisionV1, getBuiltInApprovalProfileV1, isExternalRestrictedApprovalProfileIdV1, resolveProfiledActionsSettingsV1, type ApprovalProfileResolutionV1, type ApprovalProfileSessionAttentionActionIdV1, type ActionTargetApprovalV1 } from './approvalProfiles.js';
import { isAutomationApprovalRequestSurface, canRequestPresentUserApprovalForActionInputV1 } from './decisionAuthority.js';
import { allowsBrowserStepsV1, isBrowserStepActionIdV1, isCurrentUiContextActionId, type ActionId } from './actionIds.js';

const ACTION_ID_SET: ReadonlySet<string> = new Set(ACTION_IDS);

function asBuiltInActionId(actionId: ActionSettingsActionId): ActionId | null {
  return typeof actionId === 'string' && ACTION_ID_SET.has(actionId) ? (actionId as ActionId) : null;
}
import { MACHINE_SETUP_APPLY_ACTION_ID_V1 } from '../machines/managed/actionIdsV1.js';
import { MACHINE_PRESET_PREPARE_ACTION_ID_V1 } from '../machines/managed/machinePresetActionIdsV1.js';
import { resolveUnattendedPresetPreparationPolicyV1, type UnattendedPresetPreparationEvidenceV1, type UnattendedPresetPreparationPolicyV1 } from './managedPresetPreparationApproval.js';
import type { ActionExecutorContext } from './actionExecutor.js';
import {
  type ActionApprovalScopeV1,
  type ActionSettingsActionId,
  type ActionsSettingsV1,
} from './actionSettings.js';
import { resolveActionApprovalFlow, type ActionApprovalFlow, type ActionApprovalResult } from './actionApprovalMetadata.js';
import { getActionSpec, resolveActionExecutionPlacementForInput, resolveActionPermissionChangingV1, type ActionSpec } from './actionSpecs.js';
import { lazyActionSpecArray } from './lazyActionSpecValue.js';
import { isAgentOrUnresolvedSurface, resolveApprovalSurface, sharesAgentApprovalDefault } from './actionApprovalSurface.js';
import { isAccountEncryptionDowngradeSettingsInvocationV1, readBuiltInSettingDeclarationV1, readBuiltInSettingsPermissionChangingV1 } from './settings/settingsDeclarations.js';
import { isSettingsDeclarationWriteActionIdV1 } from './settingsDeclarationActionIdsV1.js';
import { readRecord } from '../inputs/inputRecords.js';
import { matchesApprovedOperationStepV1 } from './approvedOperationV1.js';
import { isActionHeldByExternalRestrictedV1 } from './externalRestrictedActions.js';
import { delegatesApprovalClassificationToResolvedAction } from './executor/actionFamilies.js';
import { isApiTokenActionAskChosenV1, isApiTokenActionNamedV1 } from '../auth/apiTokenGrantSchemaV1.js';
import type { WorkflowApprovedOperationV1 } from '../workflows/workflowDefinitionV1.js';
import { inheritsPersonDecisionV1, isHostAdmittedReviewedChildPolicyV1 } from './executor/deploymentRoleChild.js';
import { isHomeAdmittedPresentUserHostInvocation, isPresentUserHostInvocation, isTypedTerminalCommand, readInitiatingActionCallerV1 } from './invocationAuthority.js';
import { readExplicitActionApprovalPreferenceFromSettingsV1 } from './actionApprovalPreference.js';
import { APPROVAL_PROFILE_CHOICE_FIELDS_V1 } from './approvalProfileIdV1.js';
import { PROJECT_SOURCE_UPDATE_ACTION_ID_V1 } from './specs/projectSourcesActionIdsV1.js';
import { TEAM_POLICY_SET_ACTION_ID_V1 } from '../teams/actionIdsV1.js';
import { asksDespiteTypedCommandV1 } from './typedCommandActionIds.js';
import { MACHINE_ACCESS_GRANT_SET_ACTION_ID_V1 } from './specs/machine/accessActionIdsV1.js';
import { isApprovalRuleChangeActionId, SESSION_APPROVAL_PROFILE_SET_ACTION_ID } from './actionPolicyActionIds.js';
import type { MachineAccessClassV1 } from '../machines/machineAccessV1.js';
import { normalizeId } from './executor/inputReading.js';
import { resolveSessionIdFromInput } from './executor/sessionScope.js';
export { isSharedRequesterActionV1 } from './actionRequestAttributionV1.js';
export { isAgentOrUnresolvedSurface } from './actionApprovalSurface.js';

export type ActionApprovalRoutingDecision = Readonly<{
  required: boolean;
  deciderRequirement?: ActionExecutorContext['approvalDeciderRequirement'];
  /** Nothing asks because the person saved Allow for this Action: their yes to the verdict their own Workflow step publishes. */
  answeredBySavedAllow?: true;
  /** Local product review, presented by the UI host without an approval Artifact. */
  uiConfirmationRequired?: true;
  /** The executor can present this exact operation through its bound Session port. */
  sessionConfirmation?: Readonly<{ sessionId: string; preview: unknown }>;
  /** The person stored "Ask first" for Voice, so their spoken request waits for a yes; a default Ask does not. */
  askStored?: true;
  /** Actual missing confidential operands or binding choices use their existing acquisition lifecycle. */
  inputRequired?: true;
  flow: ActionApprovalFlow;
  result: ActionApprovalResult;
  liveSideChatUiRoute?: ActionExecutorContext['sideChatUiRouteV1'];
  profile?: ApprovalProfileResolutionV1;
  approvalProfileSource?: ActionExecutorContext['workflowApprovalProfileSource'];
  unattendedPresetPreparation?: UnattendedPresetPreparationPolicyV1;
}>;

/** Host-private scope and inheritance proved at admission; never caller-authored. */
export type ActionApprovalPolicyScopeV1 =
  | Extract<ActionApprovalScopeV1, { kind: 'machine' }>
  | (Extract<ActionApprovalScopeV1, { kind: 'environment' }> & Readonly<{ inheritedEnvironmentId?: string }>);

/** Host-private result of current Environment admission. */
export type ActionEnvironmentApprovalScopeAdmissionV1 = Readonly<{
  /** Retains the child identity and its admitted template. Null is an admitted global-only operation. */
  scope: Extract<ActionApprovalPolicyScopeV1, { kind: 'environment' }> | null;
  /** The admitted target's database agent level (D13), the AE 03 applier's Action-time target input. */
  targetApproval?: Pick<ActionTargetApprovalV1, 'databaseAgentLevel'>;
  /** A full, exact Environment GET whose transport can validate the result at immediate dispatch. */
  readAdmittedEnvironment?: (context: ActionExecutorContext) => Promise<
    Extract<import('../deployments/deploymentActionsV1.js').DeploymentEnvironmentGetResultV1, { ok: true }>
    | import('./actionExecutionResult.js').ActionExecuteFailure>;
}>;

/** A replay uses the admitted scope, including an admitted global-only target. */
export function consumeApprovedEnvironmentApprovalScopeV1(
  environmentScoped: boolean, scope: ActionEnvironmentApprovalScopeAdmissionV1['scope'] | undefined,
): ActionEnvironmentApprovalScopeAdmissionV1 | import('./actionExecutionResult.js').ActionExecuteFailure | undefined {
  if (environmentScoped !== (scope !== undefined)) {
    return { ok: false, errorCode: 'approval_stale', error: 'approval_stale', effectAttempted: false };
  }
  return scope === undefined ? undefined : { scope };
}

type ApprovalInvocationContext = Pick<ActionExecutorContext,
  'approvalProfileId' | 'approvalProfile' | 'approvalProfileTeamOrGroupDerived' | 'surface' | 'callerSurface' | 'authority' | 'presentUserConfirmation' | 'actionCaller'
  | 'externalActionCredential' | 'externalActionExecutionAuthorization' | 'rpcSessionAuthorization' | 'workflowTriggerMutationAdmission'
  | 'mountedHostedUiEffect' | 'sideChatUiRouteV1' | 'actionRequestAttributionV1' | 'runtimeAccountId' | 'typedTerminalCommand' | 'contentFromAnotherPerson'>;

export function readWorkflowTokenApprovalSurface(ctx: ApprovalInvocationContext | null | undefined): 'api' | 'mcp' | undefined {
  const caller = ctx?.actionCaller;
  const binding = ctx?.externalActionExecutionAuthorization?.binding;
  return caller?.kind === 'workflowRun' && caller.authorization.principal.kind === 'api'
    && binding && !('authentication' in binding) ? binding.patSurface ?? 'api' : undefined;
}

/**
 * Who already said yes to this call. `named_token`: it is made with a token that names this Action, or the Action whose
 * own step this is. That answers the person's settings too; what a Team or an External profile requires stays above it.
 * `typed_command`: the person typed it at their own command line. That answers the default question; their settings stay
 * above it.
 */
export function readPersonsYesV1(ctx: ApprovalInvocationContext | null | undefined, actionId: ActionSettingsActionId,
  input: unknown, parentActionId?: ActionSettingsActionId): 'named_token' | 'typed_command' | null {
  // A profile that this call names and that can't be found leaves the question to the settings: its rules are unknown.
  if (ctx?.approvalProfileId && !(ctx.approvalProfile === undefined
    ? getBuiltInApprovalProfileV1(ctx.approvalProfileId) : ctx.approvalProfile?.profile)) return null;
  if (ctx?.surface === 'cli' && (isOwnPersonInvocation(actionId, ctx) || isTypedTerminalCommand(ctx, actionId))
    && !asksDespiteTypedCommandV1(actionId)) return 'typed_command';
  const grant = ctx?.externalActionCredential?.grant;
  const caller = ctx?.actionCaller;
  const tokenSurface = readWorkflowTokenApprovalSurface(ctx)
    ?? (!caller || caller.kind === 'host' ? ctx?.surface : undefined);
  if (!ctx || !grant || tokenSurface !== 'api' && tokenSurface !== 'mcp'
    || ctx.approvalProfileTeamOrGroupDerived || isExternalRestrictedApprovalProfileIdV1(ctx.approvalProfileId)
    || isExternalRestrictedApprovalProfileIdV1(ctx.approvalProfile?.profile?.id)) return null;
  // For a deploy the token's visible Automatic or Ask decides, on the Environments it names. Edits to them don't withdraw it.
  const environments = actionId === 'deployments.deploy' ? grant.targets && (grant.targets.environments ?? []) : null;
  // Apps in a setup are Actions of their own, so a setup with them keeps its question.
  const setupTargets = actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1 ? readRecord(input).targets : undefined;
  const covered = Array.isArray(setupTargets) ? setupTargets.every(target => {
      const apps = readRecord(target).appChildren;
      return apps === undefined || Array.isArray(apps) && apps.length === 0;
    })
    : environments === null || environments.some(id => id === readRecord(input).environmentId);
  return covered && isApiTokenActionNamedV1(grant, actionId, tokenSurface)
    || parentActionId !== undefined && isApiTokenActionNamedV1(grant, parentActionId, tokenSurface)
      && !isApiTokenActionAskChosenV1(grant, actionId, tokenSurface) ? 'named_token' : null;
}

function usesMountedHostedUiDirectDefault(spec: ActionSpec, ctx: ApprovalInvocationContext | null | undefined, input: unknown): boolean {
  if (ctx?.surface !== 'plugin' || ctx.mountedHostedUiEffect !== true || ctx.callerSurface === 'foreign_session_html') return false;
  const direct = spec.approvalPolicy?.mountedHostedUiDirect;
  return direct === true || direct?.(input) === true;
}

/** The person who made this call is still at it, so a live-only result waits there instead of with whoever decides the Ask. */
export function originalPersonAwaitsLiveResult(spec: ActionSpec, ctx: ActionExecutorContext, input: unknown): boolean {
  return isPresentUserHostInvocation(ctx) || isHomeAdmittedPresentUserHostInvocation(ctx, spec.id)
    || usesMountedHostedUiDirectDefault(spec, ctx, input);
}

function isOwnUiInvocation(actionId: ActionSettingsActionId, ctx?: ApprovalInvocationContext | null): boolean {
  return ctx?.surface === 'ui' && ctx.callerSurface !== 'foreign_session_html' && isOwnPersonInvocation(actionId, ctx);
}

/** The person's own press or command, here or delivered under their signed request. */
function isOwnPersonInvocation(actionId: ActionSettingsActionId, ctx: ApprovalInvocationContext): boolean {
  if (isPresentUserHostInvocation(ctx)) return true;
  const builtIn = asBuiltInActionId(actionId);
  return builtIn !== null && isHomeAdmittedPresentUserHostInvocation(ctx, builtIn);
}

/** A signed CLI Machine share carries the person's direct grant review. */
export function isSignedCliMachineGrantReviewInvocationV1(actionId: ActionId, ctx?: ApprovalInvocationContext | null): boolean {
  const binding = ctx?.externalActionExecutionAuthorization?.binding;
  return actionId === MACHINE_ACCESS_GRANT_SET_ACTION_ID_V1 && ctx?.surface === 'cli'
    && !!binding && binding.accountId === binding.custodianAccountId
    && isHomeAdmittedPresentUserHostInvocation(ctx, actionId);
}

/** Consume only the admitted requester's decision for this signed foreign root. */
export function readExternalActionRequesterPolicy(actionId: string | undefined, context?: ActionExecutorContext):
  ActionExecutorContext['externalRequesterPolicy'] {
  const policy = context?.externalRequesterPolicy;
  // The replay of exactly the Ask the requester approved consumes the decision that came with the approval.
  const approved = policy?.approvedAsk;
  if (approved && actionId === approved.actionId && context?.approvedActionReplay?.artifactId === approved.artifactId) {
    return { actionId: approved.actionId, requestId: policy.requestId, approvalRequired: false };
  }
  const root = context?.externalActionExecutionAuthorization?.binding;
  return root && policy && policy.actionId === actionId && root.actionId === actionId && policy.requestId === root.requestId
    && startsWithoutRequesterAccountKeyV1(root) ? policy : undefined;
}

export type ResolveActionApprovalRoutingArgs = Readonly<{
  actionId: ActionId;
  /** Resolved contributed identity when the host Action delegates classification and Settings policy. */
  profileActionId?: ActionSettingsActionId;
  /** Classification of the admitted contributed Action input, independent of the carrier. */
  contributedActionWrites?: boolean;
  spec: ActionSpec;
  input?: unknown;
  settings?: ActionsSettingsV1 | null;
  /** Exact scope proved by the host's Action admission, never raw caller context. */
  approvalScope?: ActionApprovalPolicyScopeV1;
  /** Already admitted by the target owner; identity and scope come from this invocation. */
  targetApproval?: Pick<ActionTargetApprovalV1, 'databaseAgentLevel'>;
  context?: ApprovalInvocationContext & Pick<ActionExecutorContext, 'actionRequestAttributionV1' | 'runtimeAccountId' | 'bypassApprovals' | 'defaultSessionId' | 'isPluginSettingsIntentCurrent' | 'machineServiceLogsResource' | 'approvalProfileId' | 'approvalProfile' | 'workflowApprovalProfileSource' | 'approvalProfileTeamOrGroupDerived' | 'approvalProfileChange' | 'workflowTriggerMutationAdmission' | 'workflowAutomationCause' | 'actionsSettings' | 'sessionApprovalConsents' | 'sessionAttentionProjectId' | 'reviewVerification' | 'causalPermissionAuthority' | 'requesterReviewRequired'> | null;
  /** Availability and Account policy were already resolved by the authenticated requester. */
  externalRequesterPolicy?: Pick<NonNullable<ActionExecutorContext['externalRequesterPolicy']>, 'approvalRequired' | 'actionChoices'>;
  requiredByPolicy?: boolean;
  /** A replay consumes the recorded decision instead of resolving a fresh Ask. */
  approvalReplay?: boolean;
  /** Trusted, invocation-specific requirement supplied by the admitting host. */
  deciderRequirement?: ActionExecutorContext['approvalDeciderRequirement'];
  /** Prepared content requires its durable decision even for a present initiator. */
  requiresPreparedPersonDecision?: true;
  /** Host fact: the receiving signed root owns this invocation's Ask, so the local host creates none. */
  approvalOwner?: 'receiver' | 'local';
  /** Host fact: the Account has saved settings whose encrypted content this host cannot read. */
  accountSettingsUnreadable?: boolean;
  /** Explicit Artifact creation requests approval, independently of target execution defaults. */
  explicitApprovalRequest?: true;
  /** Prepared child review belongs to this parent; a parent waiver does not answer it. */
  childReviewRequired?: boolean;
  /** A consequence discovered by the host, independent of a configurable confirmation default. */
  reviewRequired?: boolean;
  /** The input owner still needs a choice; a boolean review answer cannot supply it. */
  inputRequired?: boolean;
  /** The executor's exact admitted review answers this operation's approval. Never caller input. */
  reviewAdmitted?: boolean;
  /** Host-proved contextual classification, resolved through the same settings/waiver owner. */
  defaultSafety?: ActionSpec['safety'];
  /** Host-proved exposure classification; Settings and execution authority still apply. */
  defaultUiConfirmation?: boolean;
  /** An admitted shared request's outward effect; still subject to Settings Require/Waive. */
  defaultConfirmation?: boolean;
  /** Current access class of the person's terminal sign-in, resolved by its Home. */
  tokenCreateMachineAccess?: MachineAccessClassV1;
  /** The owner of the shared Computer or Browser tab reports it as allowed; never a caller-authored grant. */
  shareConsentGranted?: boolean;
  /** Private evidence retained by the exact Home-signed Prepare delivery. */
  unattendedPresetPreparation?: UnattendedPresetPreparationEvidenceV1;
  /** Exact live host operation proved by the executor's private factory port. */
  retainHostOperationApproval?: boolean;
  /** The executor has the live Session confirmation port. */
  hasSessionActionConfirmation?: boolean;
  /** Private operation opened from current admitted Run storage, never caller input. */
  approvedOperation?: Pick<WorkflowApprovedOperationV1, 'parent' | 'steps'> | null;
  /** The Action whose own reviewed step this is. */
  reviewedParentActionId?: ActionId;
}>;

/**
 * Person-class Actions default to Ask on the automation request surfaces (agent, MCP, plugin
 * and the declared carve-outs). Per-surface, never caller detection: CLI and UI follow their
 * own surface defaults, and a saved waiver above this check lets the call run (owner ruling
 * 2026-10-29, no present-user floors).
 */
function defaultsPersonClassActionToAsk(
  ctx: ApprovalInvocationContext | null | undefined,
  spec: Pick<ActionSpec, 'id' | 'requiredAuthority' | 'approvalInputCustody' | 'approvalPolicy' | 'safety' | 'safetyForInput'>,
  input: unknown,
): boolean {
  // A use the Action itself declares safe (a preview) shares nothing and changes nothing, so its Agent doesn't ask.
  // Work another person asked for still asks this Account's person.
  if (spec.safety === 'danger' && spec.safetyForInput?.(input) === 'safe' && ctx && !isSharedRequesterActionV1(ctx)
    && sharesAgentApprovalDefault(resolveApprovalSurface(ctx))) return false;
  // A step of the person's own Workflow whose Action says that this use reaches nobody else: their start answered it.
  if (isOwnWorkflowStepV1(ctx?.actionCaller) && spec.approvalPolicy?.ownWorkflowStepDirect?.(input) === true) return false;
  return canRequestPresentUserApprovalForActionInputV1(spec, input)
    && isAutomationApprovalRequestSurface(ctx?.surface, spec, input);
}

/** Consequential Settings are declared (sensitive, or explicit `agentSafety: 'danger'`); unannotated ones are not. */
function isNonConsequentialSettingDeclaration(anchor: unknown): boolean {
  const declaration = readBuiltInSettingDeclarationV1(anchor);
  return declaration !== null && declaration.sensitive === false && declaration.agentSafety !== 'danger';
}

/**
 * Published projections of the declaration-owned confirmation defaults. They are derived on
 * first read: importing approval policy must not resolve every Action spec (module top level
 * stays cheap to evaluate).
 */
export const EGRESS_SENSITIVE_AGENT_FLOOR: readonly ActionId[] = lazyActionSpecArray(() => Object.freeze(
  ACTION_IDS.filter(id => getActionSpec(id).approvalPolicy?.agentDefault === "egress")));
export const SURFACE_AUTHORITY_AGENT_FLOOR: readonly ActionId[] = lazyActionSpecArray(() => Object.freeze(
  ACTION_IDS.filter(id => getActionSpec(id).approvalPolicy?.agentDefault === "authority")));
export const AGENT_INITIATED_APPROVAL_REQUIRED_ACTION_IDS: readonly ActionId[] = lazyActionSpecArray(() => Object.freeze(
  ACTION_IDS.filter(isAgentInitiatedApprovalRequiredByDefault)));

/**
 * True when an Action result leaving the host on this surface must be redacted before it can
 * egress to an agent turn — the canonical owner of the egress-surface question (INV-1 / DEC-2).
 *
 * This resolves the agent trust boundary for result redaction. MCP also shares agent approval
 * defaults, but retains its own result delivery. This replaced two hand-rolled
 * `context.surface === 'agent'` allowlists (the local-services runtime-action executors in the
 * daemon and in the UI sync domain) which failed OPEN — every surface value other than the exact
 * string `'agent'`, including `undefined`, received the unredacted payload.
 *
 * This predicate answers *whether* to redact. *What* to redact stays with the payload owner (for
 * public-preview URLs: `local/services/public/v1.ts`); do not add redaction rules here.
 */
export function requiresAgentEgressRedaction(
  ctx?: Pick<ActionExecutorContext, 'surface'> | null,
): boolean {
  return isAgentOrUnresolvedSurface(ctx);
}

/**
 * True when `actionId` is in the dangerous agent-initiated subset that requires human approval
 * by default. Exported so the action-settings UI (Phase 3.3) can surface the default and let a
 * user require, waive, or restore the default confirmation policy.
 */
export function isAgentInitiatedApprovalRequiredByDefault(actionId: ActionId): boolean {
  const spec = getActionSpec(actionId);
  return spec.approvalPolicy?.agentDefault !== undefined
    || (spec.safety === 'danger' && spec.surfaces.agent === true);
}

function requiresDefaultApprovalFloor(
  spec: ActionSpec,
  ctx: ApprovalInvocationContext | null | undefined,
  defaultSafety: ActionSpec['safety'] | undefined,
  input: unknown,
  mountedHostedUiDirect: boolean,
): boolean {
  const surface = resolveApprovalSurface(ctx);
  const { id: actionId, approvalPolicy: policy } = spec;
  const safety = defaultSafety ?? spec.safetyForInput?.(input) ?? spec.safety;
  // The person's own UI press answers the automation approval floor. Product
  // confirmations are a separate fact consumed only by the UI host below.
  if (isOwnUiInvocation(actionId, ctx)) return false;
  if (policy?.pluginCaptureWaiver === true) return true;
  // Permission answers share the Agent default on MCP too; persisted surface
  // waivers remain resolved by the same ActionsSettings owner above this floor.
  if (surface.kind !== 'ambiguous' && policy?.requiredSurfaces?.includes(surface.surface)) return true;
  if (mountedHostedUiDirect) return false;
  // What a person types at their own command line is their yes. What can't be undone keeps its question in the
  // terminal, and so do the Actions named in the list. A danger that only the host found was not in what they typed.
  const hostFoundDanger = safety === 'danger' && (spec.safetyForInput?.(input) ?? spec.safety) !== 'danger';
  if (spec.irreversible !== true && !hostFoundDanger && readPersonsYesV1(ctx, actionId, input) === 'typed_command') return false;
  // Admitted Run cleanup retains its consent; the trigger owner restricts it
  // to the exact firing trigger (FIN 03 §5.7). Ordinary own/led Session access
  // authorizes execution but does not answer the dangerous Action's Ask default.
  if (actionId === WORKFLOW_TRIGGER_REMOVE_ACTION_ID
    && ctx?.workflowTriggerMutationAdmission?.actionId === WORKFLOW_TRIGGER_REMOVE_ACTION_ID
    && ctx.workflowTriggerMutationAdmission.exactFiringCleanup !== undefined) return false;
  // Present-person hosts suppress the duplicate default after a completed
  // confirmation for this exact Action. Explicit settings are evaluated first
  // and still win.
  if (
    surface.kind === 'non_agent'
    && ctx && isPresentUserHostInvocation(ctx)
    && ctx.presentUserConfirmation?.actionId === actionId
  ) {
    return false;
  }
  // A Voice Settings write needs the person's answer even when its reversible input
  // is safe. Spoken confirmation answers this above; without delegation the
  // existing approval request supplies the one-tap answer (owner 2026-10-30).
  if (surface.kind === 'non_agent' && surface.surface === 'voice'
    && isSettingsDeclarationWriteActionIdV1(actionId)) return true;
  // CLI surface default (owner ruling 2026-10-29: per-Action, per-surface; the CLI asks only for
  // consequential Actions). A Settings write is direct unless its declaration is consequential
  // (permission-changing or sensitive). Keyed on the surface only, never on who is calling.
  if (surface.kind === 'non_agent' && surface.surface === 'cli' && isSettingsDeclarationWriteActionIdV1(actionId)
    && !readBuiltInSettingsPermissionChangingV1(input) && isNonConsequentialSettingDeclaration(readRecord(input).anchor)) {
    return false;
  }
  // A Run a person started or approved, or a trigger they switched on, is their yes for the steps they or their Agent saved.
  // Another person's version keeps the question, and so do a Run an Agent started itself and a triggered deployment:
  // its trigger page has the person's own choice.
  // What a step's plugin Action does with it is part of that step.
  const initiating = readInitiatingActionCallerV1(ctx?.actionCaller);
  if (isOwnWorkflowStepV1(initiating) && (actionId !== 'deployments.deploy'
    || initiating?.kind === 'workflowRun' && isOwnWorkflowStartV1(initiating))) return false;
  if (safety === 'danger') {
    if (surface.kind === 'ambiguous') return true;
    if (policy?.directSurfaces?.includes(surface.surface)) return false;
    // General RPC remains an internal transport surface. These new semantic
    // filesystem methods are directly reachable effect entry points, however,
    // and use the same configurable Ask-first owner as their other surfaces.
    // Released unrooted aliases retain their separate incumbent admission path.
    if (surface.surface !== 'rpc' || policy?.rpcConfirmation === true) {
      return spec.surfaces[surface.surface] === true;
    }
  }
  // Agent and external MCP share the declared agent default once here, unless the Action is direct for a connected
  // assistant (`directSurfaces`). Surface Require/Waive preferences are resolved above this floor (owner 2026-10-12/29).
  return sharesAgentApprovalDefault(surface)
    && !(surface.kind === 'non_agent' && policy?.directSurfaces?.includes(surface.surface))
    && (policy?.agentDefault !== undefined || Boolean(policy?.agentDefaultForInput?.(input)));
}

/** Asks an Agent by default and not a connected assistant, so an Agent that calls as one has to be told apart. */
export function asksAgentButNotConnectedAssistantByDefaultV1(spec: Pick<ActionSpec, 'approvalPolicy'>): boolean {
  const policy = spec.approvalPolicy;
  return policy?.agentDefault !== undefined && policy.directSurfaces?.includes('mcp') === true
    || policy?.requiredSurfaces?.includes('agent') === true && !policy.requiredSurfaces.includes('mcp');
}

export function usesAgentApprovalDefault(
  context: Pick<ActionExecutorContext, 'surface' | 'agentAuthoredContent'>,
): boolean {
  return context.agentAuthoredContent === true || sharesAgentApprovalDefault(resolveApprovalSurface(context));
}

/**
 * True when this surface's inherited answer asks only for some inputs (a declared
 * `agentDefaultForInput` consequence). Settings presents that default and lets the person
 * waive it explicitly, because the input-free answer alone reads as "does not ask".
 */
export function hasInputDependentAgentApprovalDefaultV1(
  actionId: ActionSettingsActionId,
  ctx?: Readonly<{ surface?: ActionExecutorContext['surface'] | null }> | null,
): boolean {
  const builtIn = asBuiltInActionId(actionId);
  return builtIn !== null && getActionSpec(builtIn).approvalPolicy?.agentDefaultForInput !== undefined
    && sharesAgentApprovalDefault(resolveApprovalSurface(ctx));
}

function hasExactApprovedOperationStep(
  approvedOperation: Pick<WorkflowApprovedOperationV1, 'steps'> | null | undefined,
  actionId: ActionSettingsActionId,
  input: unknown,
): boolean {
  return approvedOperation?.steps.some(step => step.binding === undefined
    && matchesApprovedOperationStepV1(step, actionId, input)) === true;
}

/** The reservation is issued by the host for a participant from the Run's accepted program. */
function hasAdmittedDiscussionModelReservation(actionId: ActionSettingsActionId, ctx: ApprovalInvocationContext | null | undefined): boolean {
  const caller = ctx?.actionCaller;
  return isDiscussionInviteActionIdV1(actionId) && caller?.kind === 'workflowRun'
    && caller.discussionModelReservation !== undefined && isOwnWorkflowStartV1(caller);
}

/**
 * Generic approvals policy resolution rooted in persisted ActionsSettings.
 *
 * Notes:
 * - This answers “should this action be routed through approvals on this surface?”
 * - It does not decide enablement (use `isActionEnabledByActionsSettings` separately).
 * - Missing/unknown surfaces retain the danger/egress floor. A trusted person's direct UI
 *   interaction answers Account Ask; designed confirmations and host-discovered consequences still apply.
 */
export function isApprovalRequiredByActionsSettings(
  actionId: ActionSettingsActionId,
  settings: ActionsSettingsV1,
  ctx?: ApprovalInvocationContext | null,
  defaultSafety?: ActionSpec['safety'],
  /** Contributed Action manifest default, resolved by its shared admission owner. */
  contributedApprovalDefault?: boolean,
  input?: unknown,
  _defaultUiConfirmation?: boolean,
  defaultConfirmation?: boolean,
  approvedOperation?: Pick<WorkflowApprovedOperationV1, 'parent' | 'steps'> | null,
  approvalScope?: ActionApprovalPolicyScopeV1,
): boolean {
  // The parent owner admitted this exact role at its natural
  // preparation boundary. It is not a new independently approvable operation.
  if (isHostAdmittedReviewedChildPolicyV1(approvedOperation, actionId, input)) return false;
  const builtInActionId = asBuiltInActionId(actionId);
  const builtInSpec = builtInActionId !== null ? getActionSpec(builtInActionId) : null;
  const ignoreGlobalWaiver = builtInSpec?.approvalPolicy?.pluginCaptureWaiver === true;
  const mountedHostedUiDirect = builtInSpec !== null && usesMountedHostedUiDirectDefault(builtInSpec, ctx, input);
  if (mountedHostedUiDirect
    && readExplicitActionApprovalPreferenceFromSettingsV1(actionId, settings, { ...ctx, surface: 'ui' }, approvalScope, ignoreGlobalWaiver) === true) return true;
  if (readPersonsYesV1(ctx, actionId, input) === 'named_token') return false;
  const explicit = readExplicitActionApprovalPreferenceFromSettingsV1(actionId, settings, ctx, approvalScope, ignoreGlobalWaiver);
  if (explicit !== undefined) return explicit;
  if (ignoreGlobalWaiver) {
    return ctx?.surface !== 'plugin' || ctx.actionCaller?.kind !== 'plugin'
      || settings.pluginHostCaptureApprovalWaived?.includes(ctx.actionCaller.pluginId) !== true;
  }
  if (hasAdmittedDiscussionModelReservation(actionId, ctx)) return defaultConfirmation === true;
  if (builtInSpec !== null && !mountedHostedUiDirect && defaultsPersonClassActionToAsk(ctx, builtInSpec, input)) return true;

  // The receiving host has opened the current Run/step through its admitted
  // storage boundary. Only this exact effect receives the parent's consent;
  // explicit Settings Require and nonwaivable authority remain above it.
  // Saved variable bindings become execution consent only after host materialization.
  if (hasExactApprovedOperationStep(approvedOperation, actionId, input)) return false;

  return builtInSpec !== null
    ? defaultConfirmation === true || requiresDefaultApprovalFloor(builtInSpec, ctx, defaultSafety, input, mountedHostedUiDirect)
    // In the person's own Run a plugin Action's question was answered with the start, as for a built-in one.
    // Approving a pull request or asking for changes still takes their yes to that step.
    : contributedApprovalDefault === true && (!isOwnWorkflowStepV1(ctx?.actionCaller) || publishesReviewDecisionV1(input));
}

/** The explicit preference layer, shared by root preparation and ordinary execution. */
export function readExplicitActionApprovalPreferenceV1(
  actionId: ActionSettingsActionId,
  settings: ActionsSettingsV1,
  ctx?: ApprovalInvocationContext | null,
  approvalScope?: ActionApprovalPolicyScopeV1,
): boolean | undefined {
  const builtIn = asBuiltInActionId(actionId);
  const ignoreGlobalWaiver = builtIn !== null && getActionSpec(builtIn).approvalPolicy?.pluginCaptureWaiver === true;
  return readExplicitActionApprovalPreferenceFromSettingsV1(actionId, settings, ctx, approvalScope, ignoreGlobalWaiver);
}

/**
 * Fail-safe default when no approval-requirement signal is supplied (neither an explicit
 * `requiredByPolicy` boolean nor persisted `settings`). A host that never wired the approval
 * policy must NOT silently fall open for dangerous Actions: the surface-keyed danger floor
 * still applies on every recognized exposed surface. Unknown surfaces retain the fail-closed
 * result, while internal RPC has no human confirmation host.
 *
 * Centralized here (rather than coerced at the executor call site with `=== true`) so the safe
 * default is applied in exactly one place. F7 (Runtime Unification v2 finalization).
 */
function resolveUnwiredApprovalDefault(
  spec: ActionSpec,
  context: ApprovalInvocationContext | null | undefined,
  defaultSafety: ActionSpec['safety'] | undefined,
  input: unknown,
): boolean {
  if (hasAdmittedDiscussionModelReservation(spec.id, context)) return false;
  const mountedHostedUiDirect = usesMountedHostedUiDirectDefault(spec, context, input);
  return (!mountedHostedUiDirect && defaultsPersonClassActionToAsk(context, spec, input))
    || requiresDefaultApprovalFloor(spec, context, defaultSafety, input, mountedHostedUiDirect);
}

export function readSideChatUiApprovalRoute(
  actionId: ActionId,
  context?: Pick<ActionExecutorContext, 'actionCaller' | 'sideChatUiRouteV1'> | null,
): ActionExecutorContext['sideChatUiRouteV1'] {
  return context?.actionCaller?.kind === 'session' && isCurrentUiContextActionId(actionId)
    ? context.sideChatUiRouteV1 : undefined;
}

export function readActionApprovalDeciderRequirement(spec: ActionSpec, input: unknown,
  hostRequirement?: ActionExecutorContext['approvalDeciderRequirement']): ActionExecutorContext['approvalDeciderRequirement'] {
  return hostRequirement ?? spec.approvalPolicy?.deciderRequirementForInput?.(input);
}

export function isSessionAttentionResponseActionId(actionId: string): actionId is ApprovalProfileSessionAttentionActionIdV1 {
  return actionId === 'session.permission.respond' || actionId === 'session.user_action.answer';
}

type SessionAttentionTriggerTarget = Readonly<{
  sourceSessionId: string;
  sourceTurnId?: string;
  requestId?: string;
}>;

/** What started the Run this call belongs to; undefined outside a Run. */
function readRunCause(ctx: ResolveActionApprovalRoutingArgs['context']) {
  return ctx?.actionCaller?.kind === 'automationRun'
    ? ctx.actionCaller.cause
    : ctx?.actionCaller?.kind === 'workflowRun'
      ? ctx.actionCaller.automation?.cause ?? ctx.workflowAutomationCause
      : ctx?.workflowAutomationCause;
}

function readSessionAttentionTriggerCause(
  ctx: ResolveActionApprovalRoutingArgs['context'],
) {
  const cause = readRunCause(ctx);
  if (
    cause?.kind === 'trigger'
    && cause.triggerKind === 'sessionLifecycle'
    && cause.evidence.event === 'userActionRequired'
  ) {
    return { evidence: cause.evidence, occurredAt: cause.occurredAt };
  }
  return undefined;
}

export function matchesSessionAttentionTriggerTarget(
  evidence: SessionAttentionTriggerTarget,
  actionInput: unknown,
  context: Pick<ActionExecutorContext, 'defaultSessionId'>,
): boolean {
  const record = readRecord(actionInput);
  const responseSessionId = resolveSessionIdFromInput(actionInput, context);
  if (!responseSessionId || responseSessionId !== evidence.sourceSessionId) {
    return false;
  }
  if (evidence.requestId !== undefined && normalizeId(record.requestId) !== evidence.requestId) {
    return false;
  }
  if (evidence.sourceTurnId !== undefined && normalizeId(record.turnId) !== evidence.sourceTurnId) {
    return false;
  }
  return true;
}

/** Reuse the admitted question identity when a Workflow answers its triggering request. */
export function readTriggeredQuestionCreatedAt(
  actionInput: unknown,
  context: ActionExecutorContext,
): number | undefined {
  const cause = readSessionAttentionTriggerCause(context);
  if (cause?.evidence.requestKind !== 'user_action' ||
      !matchesSessionAttentionTriggerTarget(cause.evidence, actionInput, context)) return undefined;
  return cause.occurredAt;
}

/**
 * Whether this request selects a different approval profile, or edits what one means.
 * Every carrier shares this fact, so a child-start or Run-control waiver cannot escape it.
 */
function changesApprovalProfile(args: ResolveActionApprovalRoutingArgs): boolean {
  const input = readRecord(args.input);
  const runProfileControl = args.actionId === 'execution.run.action' && input.actionId === 'approval_profile.set';
  // A trigger edit chooses through its own field, reported as `changesProfile`; this one only echoes what was shown.
  const { [APPROVAL_PROFILE_CHOICE_FIELDS_V1.selected]: echoedProfile, ...patch } = args.actionId === WORKFLOW_TRIGGER_UPDATE_ACTION_ID ? readRecord(input.patch) : {};
  // A save is compared with the stored Preset, as `approvalProfileChange`.
  const savesPreset = args.actionId === 'launch_profiles.create' || args.actionId === 'launch_profiles.save';
  const { [APPROVAL_PROFILE_CHOICE_FIELDS_V1.selected]: presetProfile, ...preset } = savesPreset ? readRecord(input.profile) : {};
  const differsFromInherited = (value: unknown) => (value === null || typeof value === 'string')
    && (value !== (args.context?.approvalProfileId ?? null)
      // Accepting an inherited id clears tighten-only just as choosing another id does.
      || typeof value === 'string' && args.context?.approvalProfileTeamOrGroupDerived === true);
  // Editing a profile's rows or a Machine default changes what a running Session's profile means.
  const triggerMutation = args.context?.workflowTriggerMutationAdmission;
  return args.context?.approvalProfileChange === true || runProfileControl
    || triggerMutation?.actionId === args.actionId && triggerMutation.changesProfile
    || (args.actionId === 'actions.policy.set' && input.profileChange !== undefined)
    || args.actionId === 'launch_profiles.create' && differsFromInherited(presetProfile)
    || args.spec.sideEffectClass !== 'read' && !PROFILE_DECIDED_ELSEWHERE.has(args.actionId) && (differsFromInherited(echoedProfile)
      || choosesApprovalProfileV1(args.actionId === WORKFLOW_TRIGGER_UPDATE_ACTION_ID ? patch : savesPreset ? { ...input, profile: preset } : args.input, differsFromInherited));
}

/** Their profile fields choose nothing here: another owner decides each of them. */
const PROFILE_DECIDED_ELSEWHERE: ReadonlySet<ActionSettingsActionId> = new Set<ActionSettingsActionId>([
  // Compared with the saved Project row, as `approvalProfileChange`.
  PROJECT_SOURCE_UPDATE_ACTION_ID_V1, 'projects.organization.update',
  // A default for later Sessions. Their own `permissionChangingForInput` asks, and the person's MCP waiver on them answers it.
  'home.policy.set', TEAM_POLICY_SET_ACTION_ID_V1,
  // Each step of the Run asks when it acts under another profile than its start.
  WORKFLOW_RUN_START_ACTION_ID_V1,
  // Only a plugin may send `source`, its connected source's own configuration; anyone else's is refused.
  SESSION_MESSAGE_SEND_ACTION_ID_V1,
  // These carry another Action, which is asked about itself.
  'approval.request.create', 'action.invoke', 'ui.current_context.command.invoke',
]);

/**
 * A permission-changing request from an Agent or unresolved surface needs a person, and no
 * waiver answers it (owner 2026-11-20). Choosing another approval profile through any carrier
 * is the same change; work already reviewed or admitted is not asked about again.
 * A step of an Action that a person approved inherits that yes; it is one wish.
 * External MCP shares that default, but the person's own Account waiver
 * for the changing Action's MCP row relaxes it; approval profiles and Agent waivers do not (owner
 * 2026-10-12 and 2026-10-29). Other recognized surfaces keep their ordinary approval policy.
 */
/**
 * The person allowed one Browser step, or attaching a tab, in the caller's Session; that covers the other steps in this
 * Session's own Browser, for the person's own work. Opening a page in a saved profile or the person's own browser asks: they hold sign-ins.
 * A saved answer on this Action still wins.
 */
function hasSessionYesToBrowserStepsV1(actionId: ActionSettingsActionId, input: unknown,
  ctx: ResolveActionApprovalRoutingArgs['context']): boolean {
  const consents = ctx?.sessionApprovalConsents;
  if (!consents || !isBrowserStepActionIdV1(actionId) || isSharedRequesterActionV1(ctx)) return false;
  const target = readRecord(input);
  const browser = target.browserSessionId ?? target.scopeId;
  return (browser === undefined || browser === consents.sessionId) && target.profileId === undefined && target.engineOverride !== 'userBrowser'
    && consents.rows.some(row =>
    row.mode === 'allowed' && !row.scope && row.audience === ctx.surface && allowsBrowserStepsV1(row.actionId));
}

function requiresPermissionChangePersonDecision(args: ResolveActionApprovalRoutingArgs, credentialRequiresApproval: boolean): boolean {
  const surface = resolveApprovalSurface(args.context);
  if (!sharesAgentApprovalDefault(surface) || inheritsPersonDecisionV1(args.approvedOperation, args.actionId, args.input)) return false;
  const changingActionIds: ActionSettingsActionId[] = [];
  if (resolveActionPermissionChangingV1(args.spec, args.input, args.profileActionId)) {
    changingActionIds.push(args.profileActionId ?? args.actionId);
  }
  if (!args.reviewAdmitted && args.context?.bypassApprovals !== true && changesApprovalProfile(args)) {
    changingActionIds.push(SESSION_APPROVAL_PROFILE_SET_ACTION_ID);
  }
  return changingActionIds.some(actionId => readPersonsYesV1(args.context, actionId, args.input, args.reviewedParentActionId) !== 'named_token'
    && (surface.kind !== 'non_agent' || !args.settings
    || readExplicitActionApprovalPreferenceV1(actionId, args.settings, args.context, args.approvalScope) !== false || credentialRequiresApproval));
}

/** The owner pressed a button that another person wrote: it asks where that person's own Agent would be asked or refused. */
function asksForAnotherPersonsButton(args: ResolveActionApprovalRoutingArgs, settings: ActionsSettingsV1 | null | undefined): boolean {
  const actionId = args.profileActionId ?? args.actionId;
  if (args.context?.contentFromAnotherPerson !== true
    || args.profileActionId === undefined && delegatesApprovalClassificationToResolvedAction(args.actionId)) return false;
  const builtIn = asBuiltInActionId(actionId);
  const spec = builtIn === null ? null : getActionSpec(builtIn);
  // What no Agent can call at all has no question of its own to copy.
  return builtIn !== null && isRefusedForAnotherPersonV1(builtIn, args.input)
    || spec?.safety === 'danger' && spec.surfaces.agent !== true
    || isApprovalRequiredByActionsSettings(actionId, settings ?? { v: 1, actions: {} }, { surface: 'agent', authority: 'account_automation' },
      args.defaultSafety, args.defaultConfirmation, args.input, undefined, undefined, undefined, args.approvalScope);
}

export function resolveActionApprovalRouting(args: ResolveActionApprovalRoutingArgs): ActionApprovalRoutingDecision {
  const policy = args.spec.approvalPolicy;
  const approvalControl = policy?.control === true;
  const policyActionId = args.profileActionId ?? args.actionId;
  const workflowCaller = args.context?.actionCaller?.kind === 'workflowRun' ? args.context.actionCaller : undefined;
  const delegatesClassification = args.profileActionId === undefined
    && delegatesApprovalClassificationToResolvedAction(args.actionId);
  const approvalProfileId = args.context?.approvalProfileId;
  const boundApprovalProfile = args.context?.approvalProfile;
  // The caller's approval profile replaces the Account rows of the Actions it names. Everything
  // below decides once on the merged settings, with the same floors and person-class defaults.
  const isExternalRestricted = isExternalRestrictedApprovalProfileIdV1(approvalProfileId)
    || isExternalRestrictedApprovalProfileIdV1(boundApprovalProfile?.profile?.id);
  const restrictActionBySpec = args.contributedActionWrites
    ?? (!delegatesClassification && isActionHeldByExternalRestrictedV1(args.spec));
  const credentialActionPolicy = args.context?.externalActionCredential?.grant?.actionPolicy;
  // Changing approval rules uses Account settings. Credential Ask can still tighten them.
  const accountSettingsOnly = isApprovalRuleChangeActionId(args.actionId) && !isExternalRestricted;
  const hasProfiledSettingsModifier = Boolean(
    approvalProfileId
    || boundApprovalProfile
    || isExternalRestricted
    || args.context?.sessionApprovalConsents?.rows.length
    || args.targetApproval
    || (args.context?.actionCaller?.kind === 'workflowRun' && args.context.actionCaller.discussionModelReservation !== undefined),
  );
  const profiled = credentialActionPolicy || (!accountSettingsOnly && hasProfiledSettingsModifier
    && (args.settings || boundApprovalProfile?.profile || isExternalRestricted || args.context?.sessionApprovalConsents?.rows.length))
    ? resolveProfiledActionsSettingsV1(args.settings ?? { v: 1, actions: {} }, accountSettingsOnly ? undefined : approvalProfileId, {
      approvalOnly: true,
      actionId: policyActionId,
      credentialActionPolicy,
      credentialSurface: readWorkflowTokenApprovalSurface(args.context),
      ...(!accountSettingsOnly ? {
        boundProfile: boundApprovalProfile,
        approvalProfileTeamOrGroupDerived: args.context?.approvalProfileTeamOrGroupDerived,
        context: args.context ?? undefined,
        restrictActionBySpec,
        ...(args.targetApproval ? { targetApproval: { actionId: policyActionId,
          databaseAgentLevel: args.targetApproval.databaseAgentLevel, approvalScope: args.approvalScope } } : {}),
      } : { context: { surface: args.context?.surface } }),
    }) : undefined;
  const settings = profiled?.settings ?? args.settings;
  const credentialRequiresApproval = profiled?.credentialRequiresApproval === true;
  const surface = args.context?.surface;
  const approvalAlreadyOwned = args.approvalReplay || args.approvalOwner === 'receiver' || approvalControl;
  const directReviewInvocation = isOwnUiInvocation(args.actionId, args.context)
    || isSignedCliMachineGrantReviewInvocationV1(args.actionId, args.context)
    || args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && args.context?.surface === 'cli'
      && args.context.requesterReviewRequired === true && isPresentUserHostInvocation(args.context)
    || (args.actionId === ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1 || args.actionId === ACCOUNT_IDENTITY_DISCONNECT_ACTION_ID_V1)
      && args.context?.surface === 'cli' && isPresentUserHostInvocation(args.context);
  const declaredDecider = approvalAlreadyOwned ? undefined : policy?.deciderRequirementForInput?.(args.input);
  // Policy confirmation with a person decider survives a saved waiver on any surface.
  const personConfirmationRequired = policy?.uiConfirmation === 'policy' && declaredDecider === 'person';
  const deciderRequirement = approvalAlreadyOwned
    ? undefined : args.requiresPreparedPersonDecision ? 'person'
    // A named required surface and a person decider together declare a
    // separate approval even when the person starts the request on that surface.
    : !args.explicitApprovalRequest && args.context?.authority === 'present_user'
      ? (surface != null && policy?.requiredSurfaces?.includes(surface)) || (personConfirmationRequired && !directReviewInvocation)
        ? declaredDecider : undefined
    : requiresPermissionChangePersonDecision(args, credentialRequiresApproval) ? 'person'
    : args.deciderRequirement ?? declaredDecider;
  const approvalProfileSource = args.context?.workflowApprovalProfileSource;
  const profile = profiled?.profile ?? (approvalProfileId
    ? { status: 'missing' as const, requestedId: approvalProfileId } : undefined);
  const unattendedPresetPreparation = args.actionId === MACHINE_PRESET_PREPARE_ACTION_ID_V1
    && args.unattendedPresetPreparation && !args.approvalReplay
    ? resolveUnattendedPresetPreparationPolicyV1(args.context?.externalActionExecutionAuthorization, args.unattendedPresetPreparation, args.input,
      Boolean(!args.settings || args.explicitApprovalRequest || deciderRequirement || args.requiredByPolicy || args.reviewRequired
        || args.childReviewRequired || args.inputRequired || settings &&
          readExplicitActionApprovalPreferenceV1(policyActionId, settings, args.context, args.approvalScope) === true))
    : undefined;
  if (unattendedPresetPreparation) return {
    required: unattendedPresetPreparation.kind !== 'unattended_local_preset_preparation',
    flow: resolveActionApprovalFlow(args.spec.approval), result: args.spec.approval.result, unattendedPresetPreparation,
  };
  const explicitPreference = (directReviewInvocation || surface === 'voice') && settings ? readExplicitActionApprovalPreferenceV1(
    policyActionId, settings, args.context, args.approvalScope) : undefined;
  // Account settings decide who may change profiles, never the profile being escaped.
  const profileControlRequired = !args.reviewAdmitted && changesApprovalProfile(args)
    && isApprovalRequiredByActionsSettings('session.approval_profile.set', args.settings ?? { v: 1, actions: {} },
      args.context, undefined, undefined, args.input, undefined, undefined, undefined, args.approvalScope);
  // The person's profile-control Ask joins the carrier's native confirmation;
  // a carrier waiver cannot waive that consequence or create self-approval.
  // Account erasure and turning off encryption keep their disclosures even when ordinary confirmations are waived.
  const preparedReviewRequired = !args.reviewAdmitted && (args.reviewRequired === true
    || args.actionId === ACCOUNT_DELETE_ACTION_ID_V1 && args.context?.surface === 'ui'
    || (args.context?.surface === 'ui' || args.context?.surface === 'voice')
      && isAccountEncryptionDowngradeSettingsInvocationV1(args.input));
  const uiConfirmationRequired = !deciderRequirement && !args.inputRequired && directReviewInvocation && (preparedReviewRequired
    || !args.reviewAdmitted && personConfirmationRequired
    || !args.reviewAdmitted && !args.context?.bypassApprovals
    && (args.requiredByPolicy === true || args.childReviewRequired || profileControlRequired
      || args.externalRequesterPolicy?.approvalRequired === true || explicitPreference === true
      // A legacy marker answers only the default; exact admitted consent answers Ask above.
      || args.context?.presentUserConfirmation?.actionId !== args.actionId && asksForAnotherPersonsButton(args, settings)
      || explicitPreference !== false && args.context?.presentUserConfirmation?.actionId !== args.actionId
      && (args.defaultUiConfirmation ?? policy?.uiConfirmationForInput?.(args.input)
        ?? (policy?.uiConfirmation === 'policy'
          || policy?.uiConfirmation !== 'direct' && args.spec.irreversible === true
          || args.defaultSafety === 'danger' || args.defaultConfirmation === true))));
  const shareConsent = (policy?.shareConsent === true && args.shareConsentGranted === true
      || args.externalRequesterPolicy?.approvalRequired !== true && args.defaultConfirmation !== true
        && hasSessionYesToBrowserStepsV1(policyActionId, args.input, args.context))
    && args.context?.authority !== 'present_user' && args.context?.bypassApprovals !== true;
  const readSettingsApproval = (currentSettings: ActionsSettingsV1 | null | undefined) => {
    // When the signed requester supplied the decision for an Action that runs without their sign-in,
    // the receiving computer has no Account settings to supply to this fallback.
    if (currentSettings == null && args.defaultConfirmation !== true && args.spec.originalExecution?.requesterCredentials === 'none'
      && args.externalRequesterPolicy) return args.externalRequesterPolicy.approvalRequired;
    if (args.tokenCreateMachineAccess === 'full') {
      return currentSettings != null
        && readExplicitActionApprovalPreferenceV1(policyActionId, currentSettings, args.context, args.approvalScope) === true;
    }
    const hasPolicyContext = Boolean(currentSettings || args.approvedOperation || args.context?.externalActionCredential);
    if (!hasPolicyContext) return args.defaultConfirmation === true
      || resolveUnwiredApprovalDefault(args.spec, args.context, args.defaultSafety, args.input);
    return isApprovalRequiredByActionsSettings(policyActionId, currentSettings ?? { v: 1, actions: {} }, args.context,
      args.defaultSafety, args.defaultConfirmation, args.input, args.defaultUiConfirmation,
      args.defaultConfirmation === true ? true : undefined, args.approvedOperation, args.approvalScope);
  };
  // The person's exact completed review answers Ask, including a saved preference. Voice's read-back
  // is no review of a saved preference: `askStored` sends that request to the ordinary question.
  // The executor withholds this admission when a new child consequence needs review.
  const verifierScope = args.actionId === REVIEW_COMMENT_SET_DISPOSITION_ACTION_ID_V1
    ? args.context?.reviewVerification
      ?? SessionInputCausalPermissionAuthorityV1Schema.safeParse(args.context?.causalPermissionAuthority).data?.reviewVerification
    : undefined;
  const admittedVerificationSuggestion = matchesAdmittedReviewVerificationSuggestion(verifierScope, args.actionId, args.input);
  // The requester's own computer read this saved Ask and sealed that no answer is missing, so they gave it already.
  const requesterAnsweredAsk = args.externalRequesterPolicy?.approvalRequired === false
    && settings != null && args.settings === args.externalRequesterPolicy.actionChoices?.settings
    && readExplicitActionApprovalPreferenceV1(policyActionId, settings, args.context, args.approvalScope) === true;
  // A connected assistant's default can answer for absent settings, but cannot answer an unreadable saved Ask.
  const unreadableAccountAsk = args.accountSettingsUnreadable === true && surface === 'mcp' && !approvalAlreadyOwned
    && args.spec.sideEffectClass !== 'read' && args.spec.sideEffectClass !== 'none';
  const requiredByPolicy = args.reviewAdmitted === true || directReviewInvocation
    ? false
    : args.requiredByPolicy === true || (credentialRequiresApproval && args.approvalOwner !== 'receiver') ? true
    : readPersonsYesV1(args.context, policyActionId, args.input, args.reviewedParentActionId) === 'named_token'
    // The owner of the shared computer or database chose this Ask, not the person who made the token.
    ? args.externalRequesterPolicy?.approvalRequired === true || args.targetApproval?.databaseAgentLevel === 'readWriteAsk'
    : unreadableAccountAsk ? true
    : admittedVerificationSuggestion || requesterAnsweredAsk ? false
    : shareConsent ? !!settings
      && readExplicitActionApprovalPreferenceV1(policyActionId, settings, args.context, args.approvalScope) === true
    : args.defaultConfirmation === true
    ? readSettingsApproval(settings) || args.externalRequesterPolicy?.approvalRequired === true && !args.approvedOperation
    : args.externalRequesterPolicy?.approvalRequired === true ? true
    : typeof args.requiredByPolicy === 'boolean'
    ? args.requiredByPolicy
    : args.approvalOwner === 'receiver'
    ? false
    : readSettingsApproval(settings);
  // Enforce ApprovalProfileV1 sessionAttention bounds once at the canonical approval router.
  const boundProfile = boundApprovalProfile?.profile;
  const sessionAttentionActionId = isSessionAttentionResponseActionId(args.actionId) ? args.actionId : undefined;
  const sessionAttentionBounds = sessionAttentionActionId
    ? boundProfile?.actions?.[sessionAttentionActionId]?.sessionAttention
    : undefined;
  const attentionTriggerEvidence = sessionAttentionActionId
    ? readSessionAttentionTriggerCause(args.context)?.evidence
    : undefined;
  const attentionKind = attentionTriggerEvidence?.attentionKind;
  // The bounds say what a trigger may answer. By hand, Run now or an Agent follows the ordinary rules.
  const isUnattendedSessionAttentionInvocation = Boolean(
    sessionAttentionActionId
    && readRunCause(args.context)?.kind === 'trigger'
    && !args.approvalReplay
    && !directReviewInvocation
    && !args.reviewAdmitted
    && (
      sessionAttentionBounds !== undefined
      || attentionTriggerEvidence !== undefined
    ),
  );
  let effectiveRequiredByPolicy = requiredByPolicy;
  if (isUnattendedSessionAttentionInvocation && sessionAttentionActionId) {
    const effectiveSafety = args.spec.safetyForInput?.(args.input) ?? args.defaultSafety ?? args.spec.safety;
    if (!sessionAttentionBounds) {
      // A waiting Session started this Run. The ordinary rules decide, but a waiver never gives a dangerous answer: that takes `allowDanger`.
      effectiveRequiredByPolicy = requiredByPolicy || effectiveSafety === 'danger';
    } else if (
      !attentionTriggerEvidence ||
      attentionKind === undefined ||
      !matchesSessionAttentionTriggerTarget(attentionTriggerEvidence, args.input, args.context ?? {})
    ) {
      effectiveRequiredByPolicy = true;
    } else {
      const decision = evaluateApprovalProfileSessionAttentionAutoDecisionV1({
        profile: boundProfile,
        actionId: sessionAttentionActionId,
        attentionKind,
        safety: effectiveSafety,
        ...(args.context?.sessionAttentionProjectId !== undefined
          ? { projectId: args.context.sessionAttentionProjectId }
          : {}),
      });
      if (!decision.allowed) {
        effectiveRequiredByPolicy = true;
      } else if (!credentialRequiresApproval && !args.context?.approvalProfileTeamOrGroupDerived && !isExternalRestricted
        && args.requiredByPolicy !== true) {
        // The bounds answer the product's own question, never an Ask that somebody chose.
        effectiveRequiredByPolicy = requiredByPolicy && (args.externalRequesterPolicy?.approvalRequired === true
          || settings != null && readExplicitActionApprovalPreferenceV1(policyActionId, settings, args.context, args.approvalScope) === true);
      }
    }
  }
  // Approval replay answers the admitted operation once; a profile is never a new authority.
  const required = deciderRequirement !== undefined || !approvalControl
    && (args.inputRequired || !directReviewInvocation && preparedReviewRequired || (args.context?.bypassApprovals === true
      ? false
      : effectiveRequiredByPolicy || (!directReviewInvocation && profileControlRequired)));

  // The public Action API reports a created approval artifact to its caller;
  // it cannot retain an HTTP or server-relay request as the blocking waiter.
  // UI ingress has the same lifecycle shape, including an automation-narrowed
  // Account carrier: its mounted continuation follows the Artifact and consumes
  // the replayed typed result,
  // while the original invocation returns immediately. CLI commands likewise
  // need the Artifact id before exiting, rather than a silent daemon HTTP
  // waiter whose response expires before a human can discover the approval.
  // Private inputs keep the exact invocation. A live-only result stays there
  // only for the original person; automated durable-input requests defer so
  // the deciding person receives the fresh result on their approval screen.
  // Keep required-result metadata for replay/settlement. Durable Agent/MCP
  // requests also return the Artifact unless this host retains live custody.
  // Explicit proposal creation returns an Artifact and has no target invocation to retain.
  const originalPersonOwnsLiveResult = args.explicitApprovalRequest !== true && !!args.context
    && originalPersonAwaitsLiveResult(args.spec, args.context, args.input);
  const liveSideChatUiRoute = args.explicitApprovalRequest ? undefined : readSideChatUiApprovalRoute(args.actionId, args.context);
  const custodyStaysOnLiveInvocation = args.spec.approvalInputCustody === 'live_only'
    || args.spec.approvalResultCustody === 'live_only' && originalPersonOwnsLiveResult || !!liveSideChatUiRoute;
  // A mounted Settings field already owns an exact declaration/target intent.
  // Retain that same closure with the incumbent human waiter; Artifact replay
  // cannot restore a host-private field assertion. Other UI/CLI callers keep
  // their existing deferred custody.
  const retainPluginSettingsFieldIntent = args.context?.surface === 'ui'
    && (!args.context.actionCaller || args.context.actionCaller.kind === 'host')
    && typeof args.context.isPluginSettingsIntentCurrent === 'function'
    && args.spec.safety === 'danger'
    && args.spec.approvalPolicy?.retainUiFieldIntent === true;
  // A mounted native read retains interest, not the Machine's replay authority.
  // Its durable operands/result still belong to the exact daemon. The original
  // host waits for that recorded receipt and can withdraw its abandoned intent.
  const retainedNativeRead = args.retainHostOperationApproval === true
    && args.context?.surface === 'ui' && (!args.context.actionCaller || args.context.actionCaller.kind === 'host')
    && args.spec.sideEffectClass === 'read' && !custodyStaysOnLiveInvocation
    && resolveActionExecutionPlacementForInput(args.spec, args.input, args.context.actionCaller, args.context.surface) === 'machine'
    // The Resource observation cannot be reconstructed by detached Artifact
    // replay. Only its executor-proved live invocation retains that callback.
    && !(args.actionId === 'machines.services.logs.read' && args.context.machineServiceLogsResource);
  const retainsLiveInvocation = custodyStaysOnLiveInvocation || retainPluginSettingsFieldIntent
    || args.retainHostOperationApproval === true && !retainedNativeRead;
  const flow = args.inputRequired || preparedReviewRequired ? 'deferred' : required || args.explicitApprovalRequest ? retainsLiveInvocation ? 'blocking' : 'deferred'
    : resolveActionApprovalFlow(args.spec.approval);

  // A bound Session can answer its own permission through the native prompt.
  // If that port has no live witness, Artifact fallback keeps its own flow.
  const sessionId = !deciderRequirement && args.hasSessionActionConfirmation && required && !args.explicitApprovalRequest
    && !args.inputRequired && !preparedReviewRequired && args.context?.surface === 'agent'
    && args.context.authority === 'account_automation' && args.spec.executionPlacement === 'session'
    && args.spec.approvalResultCustody !== 'live_only' && args.spec.projectSessionConfirmation
    ? resolveSessionIdFromInput(args.input, args.context) : null;
  const sessionPreview = sessionId && sessionId === normalizeId(args.context?.defaultSessionId)
    ? args.spec.projectSessionConfirmation?.(args.input, { sessionId }) : null;
  const profileCausedHold = required && approvalProfileSource && workflowCaller && profile?.status === 'available'
    && !deciderRequirement && !args.inputRequired && !preparedReviewRequired && !profileControlRequired
    && !shareConsent && args.requiredByPolicy === undefined && args.externalRequesterPolicy?.approvalRequired !== true
    && !args.targetApproval && !args.context?.sessionApprovalConsents?.rows.length
    && workflowCaller.discussionModelReservation === undefined
    && requiredByPolicy && settings !== args.settings && !readSettingsApproval(args.settings);

  const answeredBySavedAllow = !required && settings != null && publishesReviewDecisionV1(args.input) && isOwnWorkflowStepV1(args.context?.actionCaller)
    && readExplicitActionApprovalPreferenceV1(policyActionId, settings, args.context, args.approvalScope) === false;

  return {
    required: required === true,
    ...(deciderRequirement ? { deciderRequirement } : {}),
    ...(answeredBySavedAllow ? { answeredBySavedAllow: true as const } : {}),
    ...(uiConfirmationRequired ? { uiConfirmationRequired: true as const } : {}),
    ...(required === true && surface === 'voice' && explicitPreference === true ? { askStored: true as const } : {}),
    ...(sessionId && sessionPreview != null ? { sessionConfirmation: { sessionId, preview: sessionPreview } } : {}),
    ...(args.inputRequired ? { inputRequired: true as const } : {}),
    flow,
    result: deciderRequirement || args.inputRequired || preparedReviewRequired ? 'required' : args.spec.approval.result,
    ...(liveSideChatUiRoute ? { liveSideChatUiRoute } : {}),
    ...(profile ? { profile } : {}),
    ...(profileCausedHold ? { approvalProfileSource } : {}),
  };
}
