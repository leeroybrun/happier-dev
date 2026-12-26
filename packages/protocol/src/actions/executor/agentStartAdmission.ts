import type { AiLaunchProfile } from '../../profiles/read.js';
import { EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1, EXECUTION_RUN_START_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, SUBAGENTS_DELEGATE_START_ACTION_ID_V1, WORKFLOW_STORE_ACTION_IDS_V1 } from '../actionIds.js';
import * as z from '../../zodRuntimePolicy.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { actionStartTargetUnavailableV1, measureActionStartPhaseV1 } from './actionStartDiagnostics.js';
export { actionStartTargetUnavailableV1, agentStartTeamCredentialUnavailableV1, measureActionStartPhaseV1 } from './actionStartDiagnostics.js';
export type { AgentStartContextRefusalV1 } from './actionStartDiagnostics.js';
export type { ActionStartDiagnosticV1, ActionStartPhaseV1 } from './actionStartDiagnostics.js';
import { isDelegatedPresetStartV1 } from '../../auth/restrictedMachineCredentialScope.js';
import { admitAgentStartV1, readAgentMachineReachRefusalV1, readAgentStartCallerWorkDepthV1, AgentStartSessionCallerV1Schema, type AgentStartRefusalV1, type AgentStartFactsV1, type AgentStartContextV1, type AgentStartRequestV1, type Unresolved } from '../../account/settings/admitAgentStartV1.js';
import { readMachineReachDenialDetailsV1, SessionAgentSpawnPolicyV1StrictSchema } from '../../account/settings/sessionAgentSpawnPolicyV1.js';
import { BackendTargetKeyV2InputSchema, PersistedBackendTargetRefV2Schema, buildBackendTargetKeyV2, normalizeBackendTargetKeyV2Input, parseBackendTargetKeyV2, type PersistedBackendTargetRefV2 } from '../../backends/targets/backendTargetRefV2.js';
import { normalizeConnectedServiceSelectionInput } from '../../connect/normalizeConnectedServiceSelectionInput.js';
import { PROVIDER_REASONING_EFFORT_OPTION_ID, readProviderReasoningEffortSelection } from '../../providers/catalog/reasoningEffort.js';
import { AgentStartBaselineSelectionErrorV1, resolveAgentStartBaselineSelectionV1 } from './agentStartBaselineSelectionV1.js';
export { resolveAgentStartBaselineSelectionV1 } from './agentStartBaselineSelectionV1.js';
import { createPersonalSessionModelSelection, PersonalSessionModelRefSchema, projectSessionModelRefToExecutionModelSelection, projectSessionModelSelectionV2ToV1, SessionModelSelectionSchema, type SessionModelSelection } from '../../providers/selection/v2.js';
import { parseAgentPermissionIntentV1Alias } from '../../runtime/permissionIntentV1.js';
import { AcpConfigOptionOverridesV1Schema, buildSessionConfigOptionOverridesFromServerStart } from '../../sessions/metadata/metadataOverridesV1.js';
import { capturePresetSecretBindingsV1 } from '../../profiles/secretReferenceOverlayV1.js';
import { SessionSpawnNewInputV2BaseSchema, SessionSpawnNewInputV2Schema, type SessionSpawnNewActionAuthoringInputV2 } from '../../sessions/creation/sessionSpawnNewInputV2.js';
import type { AgentBackendInventoryItem } from '../agentBackendInventory.js';
import { createActionExecuteFailureError, type ActionExecuteFailure } from '../actionExecutionResult.js';
import type { ActionExecutorContext, ActionExecutorDeps } from './types.js';
import { readActionCallerLedSubtreeSessionIds } from './sessionLedSubtree.js';
import { findSpawnConfigOptionAliasConflicts, mergeSpawnConfigOptionAliases } from '../sessionSpawnConfigOptions.js';
import { SpawnConfigOptionValueSchema } from '../sessionSpawnConfigOptions.js';
import { projectCapturedSessionSpawnModel, readNamedModelOnCallerProvider, selectsNewSessionProject } from './sessionSpawn.js';
import { resolveExecutionBackendTargetSelectionForValue } from '../resolveActionBackendTargetSelection.js';
import { TeamCredentialProviderModelSelectionV1Schema } from '../../teams/credentials/resourceV1.js';
import { findAssignedProviderModelCredentialBinding, readAuthoredSessionModelSelection } from '../../teams/credentials/sessionBindingIntentV1.js';
import { ExecutionRunIntentSchema, type ExecutionRunIntent } from '../../execution/runs/runPrimitives.js';
import { executionRunKindForIntent } from '../../execution/runs/startRequest.js';
import { AgentExecutionTargetV1Schema } from '../../agents/executionTargetV1.js';
import { projectExecutionRunChildChoiceV1, withExecutionRunStartFailureDetails } from '../../execution/runs/responseSchemas.js';
import { resolveWorkflowStepSelectionV1, type WorkflowResolvedStepSelectionV1 } from '../../workflows/workflowStepSelectionV1.js';
import { readRoleEngineSessionModelSelectionV1, readRoleStartKindRefusalV1, roleEngineModelFieldsV1, type RoleEngineV1, type RoleRunsAsV1 } from '../../prompts/roles/roleArtifactV1.js';
import { parseQualifiedPluginContributionKey } from '../../plugins/contributionIdentity.js';
import { sameStrictJsonValue } from '../../json/strictJsonValue.js';
import { ManagedAcquireAgentStartV1Schema } from '../../machines/managed/agentStartV1.js';
import { PROFILE_ACTION_OUTPUT_SCHEMAS_V1, parseProfileActionRequestV1 } from '../../profiles/profileActionsV1.js';
import { RoleActionOutputSchemasV1 } from '../../prompts/roles/roleActionsV1.js';
import { projectAccountRoleActionRefusalV1 } from '../../prompts/roles/accountRoleActions.js';
import { readActionFailureEnvelope } from './actionFailureEnvelope.js';
import { isUnapprovedWorkForAnotherPersonV1, OTHER_PERSON_MACHINE_REACH_ERROR_V1 } from '../actionRequestAttributionV1.js';
import { readExternalActionRequesterPolicy } from '../actionApprovalPolicy.js';
import { actionInputIssueFailure } from './actionInputValidation.js';
import { defaultExecutionRunPermissionMode, executionRunPermissionIntentV1, executionRunPermissionModeFromSessionModeV1 } from '../executionRunActionPermissionMode.js';
import { resolveEffectivePermissionMode } from '../permissionPrivilege.js';
import { BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1 } from '../../bots/templates/botTemplateActionIdsV1.js';
import { isAgentStartActionV1, readAgentStartActionV1, readAgentMachineDriveActionV1, hasAgentMachineDriveActionV1, type NamedMachineV1 } from '../agentStartActions.js';
export { isAgentStartActionV1 } from '../agentStartActions.js';
import { ReviewEngineReviewerSelectionV1Schema, ReviewReviewerSelectionV1Schema, type ReviewReviewerSelectionInputV1, type ReviewStartInput } from '../../reviews/reviewStart.js';
import { resolveExecutionRunScope, resolveSessionControlTarget } from './sessionScope.js';
import { openCrewStartDocumentsV1 } from '../../sessions/crews/openCrewStartDocumentsV1.js';
import type { SessionStartDocumentsV1 } from '../../sessions/creation/projectSessionSpawnStartV1.js';
import { executeCrewActionV1 } from '../../sessions/crews/executeCrewActionV1.js';
import { CrewActionOutputSchemasV1 } from '../../sessions/crews/crewActionsV1.js';
import { snapshotSessionRolesAtSpawnV1 } from '../../prompts/roles/sessionRolesSnapshot.js';
import { CREW_GET_ACTION_ID_V1 } from '../../sessions/crews/crewActionIdsV1.js';
import { prepareSessionStartV1, projectSessionStartPresetV1, type SessionStartRowV1 } from '../../sessions/creation/resolveSessionStartV1.js';
import { readNonEmptyString } from '../../inputs/inputRecords.js';
import { SessionCapabilitySelectionAuthoringV1Schema } from '../../reach/sessionCapabilitySelectionV1.js';
import { resolveManagedSessionDefaults } from '../../teams/managedDefaults.js';

/**
 * Another person's turn drives only the computer its Session runs on, whatever the owner lets their own Agents reach.
 * A Workflow step keeps the reach its Run was admitted with, unless that person chose the step's computer.
 */
export function withRequesterMachineReach(context: ActionExecutorContext): ActionExecutorContext {
    if (context.actionCaller?.kind === 'workflowRun' && !context.workflowStepComputerFromRun
        || !isUnapprovedWorkForAnotherPersonV1(context)) return context;
    return { ...context, machineDriveReach: { kind: 'own_machine' },
        ...(context.defaultSessionMachineId ? { machineDriveReachCallerMachineId: context.defaultSessionMachineId } : {}) };
}

function readReachRefusalErrorV1(context: ActionExecutorContext, refusal: AgentStartRefusalV1): string {
    return refusal.code === 'machine_reach_denied' && refusal.rule?.kind === 'own_machine' && isUnapprovedWorkForAnotherPersonV1(context)
        ? OTHER_PERSON_MACHINE_REACH_ERROR_V1 : refusal.code;
}

/** Resolve only the placement facts the effective policy needs, through the Session owner. */
export async function resolveActionAgentMachineReachTargetV1(
    deps: ActionExecutorDeps, context: ActionExecutorContext, caller: AgentStartContextV1,
    target: Readonly<{ machineId: string }> | Readonly<{ sessionId: string }>,
    requirePlacement = false,
) {
    context = withRequesterMachineReach(context);
    if ('machineId' in target) return { ok: true as const, machineId: target.machineId };
    const rule = context.machineDriveReach ?? caller.machineDriveReach;
    if (!requirePlacement && (!rule || rule.kind === 'any')) {
        return { ok: true as const, machineId: context.expectedSessionMachineId };
    }
    // The admitted caller baseline already locates its own Session. Other
    // Sessions need their own placement, and an exact target witness takes precedence.
    const targetContext = !context.expectedSessionMachineId
        && caller.caller.kind === 'session' && caller.caller.sessionId === target.sessionId
        ? { ...context, expectedSessionMachineId: caller.baseline.machineId } : context;
    const resolved = await resolveSessionControlTarget(deps, targetContext, target.sessionId);
    if (!resolved.ok) return resolved;
    return { ok: true as const, machineId: resolved.machineId };
}

/** Send and handoff drive existing work without passing through new-Agent start admission. */
export async function admitActionAgentMachineReachV1(
    deps: ActionExecutorDeps, context: ActionExecutorContext,
    target: NamedMachineV1 | Readonly<{ sessionId: string }>,
) {
    // Driving the caller's own Session is not new reach.
    if ('sessionId' in target && context.actionCaller?.kind === 'session' && context.actionCaller.sessionId === target.sessionId) {
        return { ok: true as const, machineId: context.expectedSessionMachineId };
    }
    context = withRequesterMachineReach(context);
    const rule = context.machineDriveReach ?? context.agentStartContext?.machineDriveReach;
    if (!rule || rule.kind === 'any') {
        return { ok: true as const, machineId: 'machineId' in target ? target.machineId : context.expectedSessionMachineId };
    }
    const refuse = (refusal: AgentStartRefusalV1) =>
        ({ ok: false as const, errorCode: refusal.code, error: readReachRefusalErrorV1(context, refusal), details: refusal });
    if ('unlocated' in target) return refuse({ code: 'machine_reach_denied', rule });
    if ('machineId' in target && context.machineDriveReachCallerMachineId) {
        // Both computers are known, so nothing about the Session needs to be read.
        return readMachineReachDenialDetailsV1(rule, context.machineDriveReachCallerMachineId, target.machineId)
            ? refuse({ code: 'machine_reach_denied', machineId: target.machineId, rule })
            : { ok: true as const, machineId: target.machineId };
    }
    const caller = await resolveActionAgentStartContextV1(deps, context, undefined, { purpose: 'session_scope' });
    if (caller && 'ok' in caller) return caller;
    if (!caller) return actionStartTargetUnavailableV1(context, 'agent_start_context', 'agent_start_context_unavailable');
    const resolved = await resolveActionAgentMachineReachTargetV1(deps, context, caller, target);
    if (!resolved.ok) return resolved;
    const callerMachineId = context.machineDriveReachCallerMachineId ?? caller.machineDriveReachCallerMachineId;
    const refusal = readAgentMachineReachRefusalV1(resolved.machineId, { ...caller, machineDriveReach: rule,
        ...(callerMachineId ? { machineDriveReachCallerMachineId: callerMachineId } : {}) });
    return refusal ? refuse(refusal) : { ok: true as const, machineId: resolved.machineId };
}

/** An Agent's start from a Team Preset that the person's own computer decided and sealed for the Preset's computer. */
export function isTeamPresetStartDecidedByRequesterV1(actionId: string, context: ActionExecutorContext): boolean {
    const root = context.externalActionExecutionAuthorization?.binding;
    return root !== undefined && isDelegatedPresetStartV1(root) && context.actionCaller?.kind === 'session'
        && readExternalActionRequesterPolicy(actionId, context)?.approvalRequired === false;
}

/** That start going on at the new computer, which Home made for it and which belongs to the person who started. */
function isTeamPresetStartOnNewComputerV1(actionId: string, context: ActionExecutorContext): boolean {
    const root = context.externalActionExecutionAuthorization?.binding;
    return root !== undefined && 'authentication' in root && root.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && actionId === root.actionId
        && root.accountId === root.custodianAccountId && !root.sessionActionOrigin && root.managedContinuation?.controller !== undefined
        && root.managedContinuation.creationRequestId === root.requestId
        && context.managedContinuationSessionCreationTag !== undefined && context.actionCaller?.kind === 'session';
}

/**
 * Agent starts admitted once upstream retain that stamp instead of admitting again:
 * - native Workflow leaves keep the depth stamped by materialization;
 * - a Session-origin root keeps the admission its source host decided with the
 *   requester's policy before Home signed the origin. The stamp counts only for
 *   the signed Action and the exact Session caller the origin names;
 * - a Team Preset's start brings the decision of the person's own computer, sealed for this one, and the
 *   depth of the Session that asked. This computer can't read that Session, and neither does the new computer where
 *   that same start goes on.
 */
export function readAdmittedAgentStartV1(actionId: string, context: ActionExecutorContext,
    input: Readonly<Record<string, unknown>>): Readonly<{ workDepth: number; workspaceWrites?: 'allow' | 'deny' }> | undefined {
    if (isAgentStartActionV1(actionId) && context.actionCaller?.kind === 'workflowRun'
        && context.executionRunWorkflowRunId === context.actionCaller.runId) {
        // The Run was admitted for the computers its Workflow names, not for one another person brought along.
        return context.agentStartWorkDepth === undefined || context.workflowStepComputerFromRun && isUnapprovedWorkForAnotherPersonV1(context)
            ? undefined : { workDepth: context.agentStartWorkDepth };
    }
    if (isTeamPresetStartDecidedByRequesterV1(actionId, context) || isTeamPresetStartOnNewComputerV1(actionId, context)) {
        const caller = AgentStartSessionCallerV1Schema.safeParse(context.actionCaller);
        return caller.success ? { workDepth: readAgentStartCallerWorkDepthV1(caller.data) + 1,
            ...(context.workspaceWrites ? { workspaceWrites: context.workspaceWrites } : {}) } : undefined;
    }
    return context.externalActionExecutionAuthorization?.binding.actionId === actionId
        && isAgentStartActionInvocationV1(actionId, input) ? readSessionOriginAgentStartAdmissionV1(context) : undefined;
}

/**
 * The source host's signed Agent-start admission for the exact Session caller
 * its Home-signed origin names. Hosts continuing that admitted root (the
 * controller's Session start and child dispatch) consume it instead of the
 * requester's own credentials.
 */
export function readSessionOriginAgentStartAdmissionV1(context: ActionExecutorContext | undefined):
    Readonly<{ workDepth: number; workspaceWrites?: 'allow' | 'deny' }> | undefined {
    const binding = context?.externalActionExecutionAuthorization?.binding;
    const origin = binding && 'authentication' in binding ? binding.sessionActionOrigin : undefined;
    return origin?.agentStartAdmission && context?.actionCaller?.kind === 'session'
        && sameStrictJsonValue(context.actionCaller, origin.caller) ? origin.agentStartAdmission : undefined;
}

/**
 * A Session-origin root that its source Machine forwarded to this receiver: the
 * source host decided the Agent's Machine reach once, before Home signed the
 * root, for this exact Action and Session caller. The receiver consumes that
 * decision; it cannot rebuild the source Session caller to decide again.
 */
export function isSourceAdmittedForwardedRootV1(actionId: string, context: ActionExecutorContext): boolean {
    const binding = context.externalActionExecutionAuthorization?.binding;
    if (!binding || !('authentication' in binding) || binding.actionId !== actionId) return false;
    const origin = binding.sessionActionOrigin;
    const source = binding.sessionActionSource;
    return Boolean(origin && source && source.machineId !== binding.machineId
        && context.actionCaller?.kind === 'session' && sameStrictJsonValue(context.actionCaller, origin.caller));
}

export async function readSessionStartPresetV1(id: string,
    deps: Pick<ActionExecutorDeps, 'profileActionExecute'>, context: ActionExecutorContext,
): Promise<Readonly<{ ok: true; profile: AiLaunchProfile }> | ActionExecuteFailure> {
    if (!deps.profileActionExecute) {
        return actionStartTargetUnavailableV1(context, 'agent_start_context', 'profile_unavailable');
    }
    const response = await deps.profileActionExecute(parseProfileActionRequestV1('launch_profiles.read', { id }), context);
    if (!response.ok) return response;
    const read = PROFILE_ACTION_OUTPUT_SCHEMAS_V1['launch_profiles.read'].safeParse(response.result);
    if (!read.success || read.data.status !== 'present') {
        return actionStartTargetUnavailableV1(context, 'agent_start_context', 'profile_unavailable');
    }
    return { ok: true, profile: read.data.profile };
}

/** Open Preset authoring once under the original requester before host placement. */
export async function openSessionStartPresetV1(input: Pick<SessionSpawnNewActionAuthoringInputV2, 'profileId' | 'roleId' | 'secretReferenceOverlay'>,
    deps: Pick<ActionExecutorDeps, 'profileActionExecute'>, context: ActionExecutorContext) {
    const opened = input.profileId ? await readSessionStartPresetV1(input.profileId, deps, context) : undefined;
    if (opened && !opened.ok) return opened;
    const preset = opened?.profile;
    if (preset?.enabled === false) return actionStartTargetUnavailableV1(context, 'agent_start_context', 'profile_unavailable');
    const startsAs = preset?.startsAs;
    const roleId = input.roleId ?? (startsAs?.kind === 'role' ? startsAs.roleId : undefined);
    const presetCrewId = !input.roleId && startsAs?.kind === 'crew' ? startsAs.crewId : undefined;
    if (!preset) return { ok: true as const, roleId, presetCrewId };
    const captured = capturePresetSecretBindingsV1({ requirements: preset.envVarRequirements,
        bindings: preset.secretBindings, overlay: input.secretReferenceOverlay, savedStorage: preset.defaultPersistenceModeByTargetKey });
    if (!captured.ok) return { ok: false as const, errorCode: 'provider_settings_invalid', error: 'provider_settings_invalid',
        details: { reason: 'undeclared_requirement', requirementName: captured.requirementName } };
    return { ok: true as const, preset, roleId, presetCrewId, admittedPresetSecretBindingsV1: captured.admitted };
}

async function openStartRoleV1(roleId: string, deps: Pick<ActionExecutorDeps, 'roleActionExecute'>,
    context: ActionExecutorContext) {
    try {
        const result = await deps.roleActionExecute?.({ actionId: 'roles.get', input: { roleId }, context });
        const failure = readActionFailureEnvelope(result);
        if (failure) return failure;
        const parsed = RoleActionOutputSchemasV1['roles.get'].safeParse(result);
        if (!parsed.success || !parsed.data.role.enabled) {
            return { ok: false as const, errorCode: 'role_target_unavailable', error: 'role_target_unavailable', details: { roleId } };
        }
        return { ok: true as const, role: { ...parsed.data.role, roleId: parsed.data.roleId } };
    } catch (error) {
        const failure = projectAccountRoleActionRefusalV1(error);
        if (failure) return failure;
        throw error;
    }
}

function refuseRoleStartKindV1(role: Parameters<typeof readRoleStartKindRefusalV1>[0], runsAs: RoleRunsAsV1['kind']) {
    const refusal = readRoleStartKindRefusalV1(role, runsAs);
    return refusal ? { ok: false as const, errorCode: refusal.code, error: refusal.code, details: refusal } : undefined;
}

async function openPersonStartRoleV1(roleId: string, deps: Pick<ActionExecutorDeps, 'roleActionExecute'>,
    context: ActionExecutorContext, runsAs: RoleRunsAsV1['kind']) {
    const opened = await openStartRoleV1(roleId, deps, context);
    if (!opened.ok) return opened;
    return refuseRoleStartKindV1(opened.role, runsAs) ?? opened;
}

export function createCrewStartDocumentPortsV1(
    deps: Pick<ActionExecutorDeps, 'artifactAction' | 'profileActionExecute' | 'readCrewRecipientChoices'>, context: ActionExecutorContext,
) {
    return {
        openCrew: async (crewId: string) => {
            if (!deps.artifactAction) return { ok: false as const, errorCode: 'crew_content_unavailable', error: 'crew_content_unavailable' };
            const result = await executeCrewActionV1({ actionId: CREW_GET_ACTION_ID_V1, input: { crewId } }, context, deps.artifactAction);
            if (!result.ok) return result;
            const { crew, revision } = CrewActionOutputSchemasV1[CREW_GET_ACTION_ID_V1].parse(result.result);
            return { ok: true as const, crew, revision };
        },
        readRecipientChoices: (crewId: string) => deps.readCrewRecipientChoices?.(crewId, context) ?? Promise.resolve(undefined),
        openPreset: async (presetId: string) => {
            const result = await readSessionStartPresetV1(presetId, deps, context);
            return result.ok ? { ok: true as const, preset: result.profile } : result;
        },
    };
}

/** A heard name rarely has the written spacing ("Open Code"), and people add or drop a word ("Claude Code"). */
function matchSpokenAgentName(agents: readonly AgentBackendInventoryItem[], spoken: string) {
    const wordsOf = (name: string | undefined) => name?.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const heard = wordsOf(spoken);
    const holds = (all: readonly string[], some: readonly string[]) => some.length > 0 && some.every(word => all.includes(word));
    const named = (matches: (words: readonly string[]) => boolean) =>
        agents.filter(agent => [agent.label, agent.agentId].some(name => matches(wordsOf(name))));
    const exact = named(words => heard.length > 0 && words.join('') === heard.join(''));
    const matches = exact.length > 0 ? exact : named(words => holds(heard, words) || holds(words, heard));
    return matches.length === 1 ? matches[0]!.agentTarget : undefined;
}

async function resolveSpokenSessionAgentV1({ spokenAgentName, ...input }: SessionSpawnNewActionAuthoringInputV2,
    deps: Pick<ActionExecutorDeps, 'agentsBackendsList'>): Promise<SessionSpawnNewActionAuthoringInputV2> {
    if (spokenAgentName === undefined) return input;
    const listed = await deps.agentsBackendsList?.({ machineId: input.executionTarget?.machineId, sessionCreateOnly: true, catalogOnly: true });
    const agentTarget = matchSpokenAgentName(listed?.items ?? [], spokenAgentName);
    if (!agentTarget) throw createActionExecuteFailureError({ ...actionInputIssueFailure({ code: 'unknown_agent', path: ['spokenAgentName'],
        message: 'No single Agent has this name. Ask which Agent the person means; listAgentBackends has the names.' }), effectAttempted: false });
    return { ...input, agentTarget };
}

/** Complete a spoken Agent name, omitted Project Start as and default-roster choices at Session admission. */
export async function prepareSessionStartActionInvocationV1(
    prepare: NonNullable<ActionExecutorDeps['prepareSessionSpawnNewInput']>,
    authored: SessionSpawnNewActionAuthoringInputV2,
    context: ActionExecutorContext,
    deps: Pick<ActionExecutorDeps, 'artifactAction' | 'profileActionExecute' | 'roleActionExecute' | 'readCrewRecipientChoices' | 'agentsBackendsList'>,
    documents?: SessionStartDocumentsV1,
) {
    const input = await resolveSpokenSessionAgentV1(authored, deps);
    let openedContext = context;
    let openedDocuments = documents;
    const refuseDefault = (failure: ActionExecuteFailure) =>
        createActionExecuteFailureError({ ...failure, effectAttempted: false }, context.actionRequestId ?? undefined);
    const { input: prepared, defaults, defaultSubagentsList } = await prepare(input, context, documents, async managed => {
        if (!input.projectContext || input.profileId || input.roleId || input.crewId || input.crewRowId
            || input.keepRunningAsBot || input.discussionParticipant || documents?.row) return undefined;
        const presetId = resolveManagedSessionDefaults({ ...managed, agentTargetKey: '' }).startAsPresetId.value;
        if (!presetId) return undefined;
        const projectInput = { ...input, profileId: presetId };
        const opened = await openPersonSessionStartV1(projectInput, deps, context);
        if (!opened.ok) throw refuseDefault(opened);
        openedContext = opened.context;
        openedDocuments = opened.documents;
        return { input: projectInput, documents: opened.documents };
    });
    const creationContext = { ...openedContext, sessionCreationDefaults: defaults };
    const current = creationContext.admittedSessionRolesV1;
    if (current?.crew || !defaultSubagentsList) return { input: prepared, defaults, context: creationContext };
    const role = openedDocuments?.role;
    const roles = current?.sessionRoles ?? context.agentStartContext?.roles ?? (role ? { [role.roleId]: role } : {});
    const opened = await openCrewStartDocumentsV1({ kind: 'session', defaultList: defaultSubagentsList }, {
        roles, openRole: id => openStartRoleV1(id, deps, context), ...createCrewStartDocumentPortsV1(deps, context),
    });
    if (!opened.ok) throw refuseDefault(opened);
    const admittedSessionRolesV1 = current ? { ...current, crew: opened.crew } : snapshotSessionRolesAtSpawnV1({
        leadSessionId: context.defaultSessionId ?? undefined, roleId: role?.roleId,
        roles, notes: context.sessionRoleConfiguration?.notes, crew: opened.crew,
    });
    return { input: prepared, defaults, context: { ...creationContext, admittedSessionRolesV1 } };
}

/**
 * Gives a start the kind of Run its Role is. What the caller filled in for another kind of Run doesn't
 * describe it, and a Run that only reads stays that way whatever its starter or Setup may do.
 */
function projectRoleRunIntentV1(input: Readonly<Record<string, unknown>>, intent: ExecutionRunIntent | undefined): Readonly<Record<string, unknown>> {
    if (!intent) return input;
    const { intentInput: _otherKind, ...rest } = input;
    return { ...(input.intent === undefined || input.intent === intent ? input : rest), intent,
        ...(defaultExecutionRunPermissionMode(intent) === 'read_only' && input.permissionMode !== 'no_tools'
            ? { permissionMode: 'read_only' } : {}) };
}

/** Resolve one current-Session Crew assignment before the ordinary Run admission. */
export async function openCrewRunStartV1(
    actionId: 'execution.run.start' | typeof SUBAGENTS_DELEGATE_START_ACTION_ID_V1,
    input: Readonly<Record<string, unknown>>,
    deps: Pick<ActionExecutorDeps, 'artifactAction' | 'profileActionExecute' | 'readSessionStartAgentRouting'
      | 'readCrewRunSetupConnectedServiceFacts' | 'readPersonSessionCrewStart' | 'roleActionExecute'>,
    context: ActionExecutorContext,
    start: AgentStartContextV1 | null,
) {
    const crewRowId = readNonEmptyString(input.crewRowId) ?? undefined;
    const roleId = readNonEmptyString(input.roleId) ?? undefined;
    const sessionId = resolveExecutionRunScope(input, context);
    const caller = start?.caller;
    const person = !start && context.authority === 'present_user' && (!context.actionCaller || context.actionCaller.kind === 'host');
    const personSession = person && sessionId ? await deps.readPersonSessionCrewStart?.(sessionId, context) : undefined;
    if (personSession && 'ok' in personSession) return personSession;
    const agent = caller?.kind === 'session' && caller.sessionId === sessionId ? start : undefined;
    const retainedSessionOnly = agent && crewRowId && context.retainedSessionCrewRowsAsRuns ? true : undefined;
    const crew = agent?.crew ?? personSession?.roles.crew;
    const machineId = agent?.baseline.machineId ?? personSession?.parent?.executionTarget?.machineId;
    if (!sessionId || !crew || !machineId || person && context.expectedSessionMachineId
        && context.expectedSessionMachineId !== machineId) {
        return crewRowId ? { ok: false as const, error: 'crew_row_unavailable', errorCode: 'crew_row_unavailable',
            details: { crewRowId }, effectAttempted: false } : undefined;
    }
    const opened = await openCrewStartDocumentsV1({ kind: 'subagent', crewRowId, roleId, retainedSessionOnly,
        parent: { sessionId, crew } }, {
        roles: agent?.roles ?? {},
        rolesLeftOut: agent?.rolesLeftOut,
        isSessionEngine: agent ? engine => isCallerEngineV1(engine, agent.baseline) : undefined,
        openRole: person ? id => openStartRoleV1(id, deps, context) : undefined,
        ...createCrewStartDocumentPortsV1(deps, context),
    });
    if (!opened.ok) return opened;
    if (!opened.startedCrewRow) return undefined;
    const requestedPresetId = readNonEmptyString(input.presetId ?? input.launchProfileId) ?? undefined;
    if (retainedSessionOnly && requestedPresetId) {
        return { ...actionStartTargetUnavailableV1(context, 'agent_start_context', 'profile_unavailable'), effectAttempted: false };
    }
    // The Preset the start names comes before the row's own setup, as in a Session start; the row keeps its Role.
    const named = await openSessionStartPresetV1({ profileId: requestedPresetId,
        roleId: opened.role?.roleId }, deps, context);
    if (!named.ok) return { ...named, effectAttempted: false };
    if (named.presetCrewId) return actionStartTargetUnavailableV1(context, 'agent_start_context', 'selection_unavailable');
    const preset = named.preset && projectSessionStartPresetV1(named.preset);
    const attachedTarget = AgentExecutionTargetV1Schema.safeParse(agent?.baseline.configuration?.agentTarget ?? personSession?.parent?.agentTarget);
    const attachedRouting = attachedTarget.success
        ? { target: attachedTarget.data, key: buildBackendTargetKeyV2(attachedTarget.data) } : undefined;
    const routingFor = (key: string) => {
        const captured = deps.readSessionStartAgentRouting?.(key);
        if (captured) return captured;
        if (attachedRouting?.key === key) return attachedRouting;
        // Retained rows resolve the target here; the ordinary attached Run host checks its availability.
        if (agent && !retainedSessionOnly && !agent.availableAgentTargetKeys?.includes(key)) return undefined;
        const target = AgentExecutionTargetV1Schema.safeParse(readExecutionRunStartTargetV1(key));
        return target.success ? { target: target.data, key: buildBackendTargetKeyV2(target.data) } : undefined;
    };
    const delegateTargets = actionId === SUBAGENTS_DELEGATE_START_ACTION_ID_V1 && Array.isArray(input.backendTargetKeys)
        ? input.backendTargetKeys : undefined;
    if (delegateTargets && delegateTargets.length !== 1) {
        return actionInputIssueFailure({ code: 'invalid_selection', path: ['backendTargetKeys'] });
    }
    const backendTarget = delegateTargets ? readExecutionRunStartTargetV1(delegateTargets[0]) : readAgentStartTargetV1(input.backendTarget);
    const authoredTarget = backendTarget ? routingFor(buildBackendTargetKeyV2(backendTarget)) : undefined;
    if ((delegateTargets || input.backendTarget !== undefined) && !authoredTarget) {
        return actionStartTargetUnavailableV1(context, 'agent_start_context', 'selection_unavailable');
    }
    // Naming the Session's own model on its own Agent chooses nothing else, so the row still runs like the Session.
    const targetKey = authoredTarget?.key ?? attachedRouting?.key;
    const takesSessionAgent = opened.takesSessionAgent === true && !preset && targetKey === attachedRouting?.key;
    const namesSessionModel = takesSessionAgent && !!agent && targetKey !== undefined && typeof input.modelId === 'string'
        && input.modelSelection === undefined && input.teamCredentialModel === undefined
        && isCallerEngineV1({ agentTargetKey: targetKey, modelId: input.modelId }, agent.baseline);
    const hasAuthoredModel = !namesSessionModel
        && (input.modelSelection !== undefined || input.modelId !== undefined || input.teamCredentialModel !== undefined);
    const authoredCredentials = input.connectedServices !== undefined || input.connectedServicesByBackendTargetKey !== undefined
        || input.connectedServicesDefaultServiceIds !== undefined || input.childSelection !== undefined;
    const connectedSetup = authoredCredentials ? undefined : preset?.connectedAccounts ?? opened.row?.connectedAccounts;
    const selection = prepareSessionStartV1({
        composer: { target: authoredTarget, capabilitySelection: SessionCapabilitySelectionAuthoringV1Schema.safeParse(input.capabilitySelection).data },
        preset,
        row: opened.row,
        // The Session's snapshot names its own engine for a Role that names none; the Run host takes that selection whole.
        role: opened.role ? { ok: true, selection: takesSessionAgent ? { ...opened.role, engine: undefined } : opened.role } : undefined,
        parent: { target: attachedRouting },
        account: {}, managed: {}, routingFor, suppressInheritedAutomations: true,
        useSetupConnectedServices: connectedSetup !== undefined,
    });
    if (!selection.ok) return { ok: false as const, error: selection.refusal.code, errorCode: selection.refusal.code,
        effectAttempted: false, details: selection.refusal };
    const readSetupFacts = deps.readCrewRunSetupConnectedServiceFacts;
    if (connectedSetup !== undefined && !readSetupFacts) {
        return { ok: false as const, error: 'connected_services_default_unavailable',
            errorCode: 'connected_services_default_unavailable', effectAttempted: false };
    }
    const setupConnectedServiceFacts = connectedSetup !== undefined && readSetupFacts && selection.agentTarget
        ? await readSetupFacts({ choices: connectedSetup, agentTarget: selection.agentTarget,
            machineId, context }) : undefined;
    const chosen = selection.complete({ setupConnectedServiceFacts });
    if (!chosen.ok) return { ok: false as const, error: chosen.refusal.code, errorCode: chosen.refusal.code,
        effectAttempted: false, details: chosen.refusal };
    const { fields } = chosen;
    const intent = opened.role?.runsAs.kind === 'background_run' ? opened.role.runsAs.intent : undefined;
    const { crewRowId: _selector, presetId: _presetId, modelId: authoredModelId, ...projected } = projectRoleRunIntentV1(input, intent);
    const request: Readonly<Record<string, unknown>> = authoredModelId === undefined || namesSessionModel ? projected
        : { ...projected, modelId: authoredModelId };
    const credentials = chosen.connected.bindings;
    // Accounts the row chose for itself stay its choice.
    const callerProviderModel = takesSessionAgent && agent && credentials === undefined
        ? readNamedModelOnCallerProvider(agent.baseline, targetKey, request.modelId, input) : undefined;
    let permissionMode = request.permissionMode
        ?? (fields.permissionMode && executionRunPermissionModeFromSessionModeV1(fields.permissionMode));
    if (permissionMode === undefined && retainedSessionOnly && agent) {
        const runIntent = ExecutionRunIntentSchema.safeParse(request.intent).data ?? 'delegate';
        const defaultPermission = defaultExecutionRunPermissionMode(runIntent);
        const effective = resolveEffectivePermissionMode({ currentMode: executionRunPermissionIntentV1(defaultPermission),
            admittedPermissionCeiling: agent.callerPermissionCeiling });
        if (effective.ok) permissionMode = executionRunPermissionModeFromSessionModeV1(effective.effectiveMode);
    }
    if (permissionMode === undefined && actionId === EXECUTION_RUN_START_ACTION_ID_V1) {
        return { ...actionInputIssueFailure({ code: 'custom', path: ['permissionMode'], message: 'Permission mode is required' }), effectAttempted: false };
    }
    const model = !hasAuthoredModel && input.childSelection === undefined ? fields.modelSelection : undefined;
    // Naming an Agent on a retained row leaves model and account selection to ordinary attached Run admission.
    const independentDefault = !retainedSessionOnly && !takesSessionAgent
        && model === undefined && credentials === undefined && !hasAuthoredModel && !authoredCredentials;
    const config = fields.configuration && input.sessionConfigOptionOverrides === undefined && input.configOptions === undefined
        ? buildSessionConfigOptionOverridesFromServerStart(fields.configuration) : undefined;
    return { ok: true as const, startedCrewRow: opened.startedCrewRow, machineId, preset: named.preset, rowPreset: opened.rowPreset,
        role: opened.role, input: {
        ...request, sessionId,
        roleId: opened.role?.roleId,
        ...(actionId === SUBAGENTS_DELEGATE_START_ACTION_ID_V1
            ? { backendTargetKeys: [buildBackendTargetKeyV2(fields.agentTarget)] } : { backendTarget: fields.agentTarget }),
        ...(intent && input.kind !== undefined ? { kind: executionRunKindForIntent(intent) } : {}),
        ...(model === null ? { modelSelection: null }
            : model ? projectSessionModelRefToExecutionModelSelection(model.ref)
            : callerProviderModel ? { modelSelection: callerProviderModel } : {}),
        ...(permissionMode === undefined ? {} : { permissionMode }),
        ...(input.approvalProfileId === undefined && fields.approvalProfileId !== undefined
            ? { approvalProfileId: fields.approvalProfileId } : {}),
        ...(credentials === undefined ? {} : { connectedServices: credentials }),
        ...(config ? { sessionConfigOptionOverrides: config } : {}),
        ...(selection.workspaceWrites ? { workspaceWrites: selection.workspaceWrites } : {}),
        ...(preset && actionId === EXECUTION_RUN_START_ACTION_ID_V1 ? {
            ...(fields.capabilitySelection ? { capabilitySelection: fields.capabilitySelection } : {}),
            ...(input.codingPromptBehaviorOverrides === undefined && fields.codingPromptBehaviorOverrides
                ? { codingPromptBehaviorOverrides: fields.codingPromptBehaviorOverrides } : {}),
        } : {}),
        ...(independentDefault ? { childSelection: 'agentDefault' as const } : {}),
    } };
}

/** A Preset the start names decides its launch values; otherwise the values come from the Preset of its Crew row. */
export function captureRowPresetSecretBindingsV1(preset: AiLaunchProfile | undefined, rowPreset: AiLaunchProfile | undefined,
    overlay: SessionSpawnNewActionAuthoringInputV2['secretReferenceOverlay'], context: ActionExecutorContext,
    row: Pick<SessionStartRowV1, 'defaultPersistenceModeByTargetKey'> | undefined = rowPreset) {
    const source = preset ?? rowPreset;
    const savedStorage = { ...row?.defaultPersistenceModeByTargetKey, ...preset?.defaultPersistenceModeByTargetKey };
    if (!source && !Object.values(savedStorage).includes('direct')) return { ok: true as const, context };
    const captured = capturePresetSecretBindingsV1({ requirements: source?.envVarRequirements, bindings: source?.secretBindings,
        ...(source ? { overlay } : {}), savedStorage });
    if (!captured.ok) return { ok: false as const, errorCode: 'provider_settings_invalid', error: 'provider_settings_invalid',
        details: { reason: 'undeclared_requirement', requirementName: captured.requirementName } };
    return { ok: true as const, context: { ...context,
        admittedPresetSecretBindingsV1: preset || !source ? captured.admitted : { ...captured.admitted, presetId: source.id } } };
}

/** Direct roots prepare under the originating Account before sealing a Machine request. */
export function openPersonSessionStartV1(input: Parameters<typeof openPersonAgentStartV1>[0],
    deps: Parameters<typeof openPersonAgentStartV1>[1], context: ActionExecutorContext) {
    return openPersonAgentStartV1(input, deps, context, 'session');
}

/** Every person's start opens its Preset, Role or Crew here. Only a Session can start as a Crew. */
export async function openPersonAgentStartV1(input: Parameters<typeof openSessionStartPresetV1>[0]
    & Pick<SessionSpawnNewActionAuthoringInputV2, 'crewId' | 'crewRowId' | 'keepRunningAsBot' | 'manager'
        | 'projectContext' | 'sourceContext' | 'configuration'>,
    deps: Pick<ActionExecutorDeps, 'profileActionExecute' | 'roleActionExecute' | 'artifactAction'
        | 'readPersonSessionCrewStart' | 'readCrewRecipientChoices'>,
    context: ActionExecutorContext, runsAs: RoleRunsAsV1['kind']) {
    try {
        const parentSessionId = input.crewRowId ? input.manager?.sessionId : undefined;
        if (parentSessionId && (input.crewId || input.roleId || input.profileId || input.keepRunningAsBot)) {
            return { ok: false as const, errorCode: 'invalid_parameters', error: 'invalid_parameters', effectAttempted: false };
        }
        const source = parentSessionId ? await deps.readPersonSessionCrewStart?.(parentSessionId, context) : undefined;
        if (source && 'ok' in source) return source;
        const parent = source && parentSessionId ? { sessionId: parentSessionId, crew: source.roles.crew } : undefined;
        const opened = await openSessionStartPresetV1(input, deps, context);
        if (!opened.ok) return opened;
        const { preset, roleId, presetCrewId, admittedPresetSecretBindingsV1 } = opened;
        if (input.crewId && (input.roleId || input.profileId)) {
            return { ok: false as const, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
        }
        const crewId = input.crewId ?? presetCrewId;
        if (crewId && runsAs !== 'session') return actionStartTargetUnavailableV1(context, 'agent_start_context', 'selection_unavailable');
        if (crewId || parentSessionId) {
            const roles = source?.roles.sessionRoles ?? {};
            const crew = await openCrewStartDocumentsV1({ kind: 'session', crewId, crewRowId: input.crewRowId, parent,
                inheritDefaultList: !selectsNewSessionProject(input) }, {
                roles, openRole: id => openStartRoleV1(id, deps, context), ...createCrewStartDocumentPortsV1(deps, context),
            });
            if (!crew.ok) return crew;
            const { role, row, rowPreset, crew: roster, startedCrewRow } = crew;
            // Only the Role that starts here must run as a Session; the crew's Subagents are read for their names.
            const kindRefusal = role && refuseRoleStartKindV1(role, 'session');
            if (kindRefusal) return kindRefusal;
            const secret = captureRowPresetSecretBindingsV1(preset, rowPreset, input.secretReferenceOverlay, context, row);
            if (!secret.ok) return secret;
            const admittedSessionRolesV1 = snapshotSessionRolesAtSpawnV1({ leadSessionId: parentSessionId, roleId: role?.roleId,
                roles: role ? { ...roles, [role.roleId]: role } : roles, crew: roster, startedCrewRow });
            return { ok: true as const, documents: { preset, role, row, crewId,
                parent: source?.parent && { ...source.parent, modelSelection: crew.takesSessionAgent && source.parent.modelSelection } },
                context: { ...secret.context, admittedSessionRolesV1 } };
        }
        if (input.crewRowId || input.keepRunningAsBot) {
            return { ok: false as const, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
        }
        const selected = roleId ? await openPersonStartRoleV1(roleId, deps, context, runsAs) : undefined;
        if (selected && !selected.ok) return selected;
        return { ok: true as const, documents: { preset, role: selected?.role, row: undefined },
            context: admittedPresetSecretBindingsV1 ? { ...context, admittedPresetSecretBindingsV1 } : context };
    } catch (error) {
        const failure = projectAccountRoleActionRefusalV1(error);
        if (failure) return failure;
        throw error;
    }
}

/** Authenticated Session identity itself proves its own-target relation. */
export function isActionCallerOwnSessionV1(context: ActionExecutorContext | undefined, sessionId: unknown): boolean {
    return context?.actionCaller?.kind === 'session' && context.actionCaller.sessionId === sessionId;
}
const unresolved = { kind: 'unresolved' } as const;
const RunStartConfigOptionsSchema = z.record(z.string(), SpawnConfigOptionValueSchema);
// Admission needs authoritative selection facts, not a dynamically bound task
// body. The native Session owner still validates the complete effective input.
const spawnPolicyFields = lazyZodSchema(() => z.object(z.pick(SessionSpawnNewInputV2BaseSchema, {
    executionTarget: true, directory: true, agentTarget: true, roleId: true,
    modelSelection: true, teamCredentialBindings: true, permissionMode: true, agentModeId: true, configuration: true,
    profileId: true, environmentVariables: true, connectedServices: true, capabilitySelection: true, transcriptStorage: true,
}).shape));
type SpawnStartFactsInput = {
    [Key in keyof z.infer<typeof spawnPolicyFields>]?: z.infer<typeof spawnPolicyFields>[Key] | Unresolved;
};
function isUnresolvedStartFact(value: unknown): value is Unresolved {
    return value !== null && typeof value === 'object' && 'kind' in value && value.kind === 'unresolved';
}
/** Acquisition admits Agent work only when it carries ordinary Session authoring. */
export function isAgentStartActionInvocationV1(actionId: string, input: Readonly<Record<string, unknown>>): boolean {
    if (actionId === EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1) return !input.runId && input.start !== undefined;
    if (actionId === BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) return true;
    if (actionId === 'review.start') {
        // The Actions front door supplies parsed input; human requests admit no Agent work.
        const review = input as Pick<ReviewStartInput, 'reviewers' | 'steps'>;
        return review.reviewers === undefined
            || review.reviewers.some(reviewer => reviewer.kind !== 'person')
            || review.steps?.some(step => step.reviewers.some(reviewer => reviewer.kind !== 'person')) === true;
    }
    return isAgentStartActionV1(actionId)
        || (actionId === 'session.goal.set' && typeof input.objective === 'string' && input.resumeInactiveWithInitialGoal !== false)
        || (actionId === 'machines.managed.acquire' && input.agentStart !== undefined && !('workflowRun' in (input.agentStart as object)));
}
/** Action policies that may admit new Agent work, unlike observation and own-Session controls. */
export function requiresActionAgentStartDepthV1(actionId: string): boolean {
    return isAgentStartActionV1(actionId) || actionId === BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1
        || actionId === 'workflow.run.start' || actionId === 'workflow.trigger.run_now'
        || actionId === 'workflow.definition.create' || actionId === 'workflow.definition.update'
        || actionId === 'workflow.definition.edit' || actionId === WORKFLOW_STORE_ACTION_IDS_V1.adopt || actionId === WORKFLOW_STORE_ACTION_IDS_V1.apply
        || actionId === 'workflow.trigger.add' || actionId === 'workflow.trigger.update';
}
/** Policy hydration also covers driving work in an existing Session or moving it to a Machine. */
export function requiresActionAgentWorkPolicyV1(actionId: string): boolean {
    return requiresActionAgentStartDepthV1(actionId) || hasAgentMachineDriveActionV1(actionId);
}
/** Native target input supplied by Workflow Agent selection. */
export function readActionWorkflowTargetInputFieldV1(actionId: string): 'agentTarget' | 'backendTarget' | 'reviewers' | 'backendTargetKeys' | null {
    if (!isAgentStartActionV1(actionId)) return null;
    return actionId === 'session.spawn_new' ? 'agentTarget'
        : actionId === 'execution.run.start' ? 'backendTarget'
            : actionId === 'review.start' ? 'reviewers' : 'backendTargetKeys';
}
/** Session creation represents native credentials as empty bindings; Runs retain their native null choice. */
function projectStartConnectedServicesV1<Connected>(value: Connected, kind: 'spawn_new' | 'execution_run') {
    return kind === 'spawn_new' && value === null ? { v: 2 as const, bindingsByServiceId: {} } : value;
}
/** Retained Workflow selections can bind a model with a legacy spelling of its Agent target. */
function normalizeWorkflowStartModelSelectionV1<T extends SessionModelSelection | null | undefined>(model: T): T {
    if (!model) return model;
    const agentTargetKey = normalizeBackendTargetKeyV2Input(model.ref.agentTargetKey);
    return typeof agentTargetKey === 'string' && agentTargetKey !== model.ref.agentTargetKey
        ? { ...model, ref: { ...model.ref, agentTargetKey } }
        : model;
}
/** Workflow selection fields shared by static validation and native admission. */
export function projectActionWorkflowSelectionInputV1(
    actionId: string,
    input: Readonly<Record<string, unknown>>,
    selected: WorkflowResolvedStepSelectionV1 | undefined,
): Record<string, unknown> {
    const projected = { ...input };
    if (!selected || !isAgentStartActionV1(actionId)) return projected;
    const targetField = readActionWorkflowTargetInputFieldV1(actionId);
    if (selected.agentTarget && targetField) {
        if (projected[targetField] === undefined) projected[targetField] = targetField === 'agentTarget' || targetField === 'backendTarget'
            ? selected.agentTarget : targetField === 'reviewers'
                ? [{ kind: 'engine', engineId: buildBackendTargetKeyV2(selected.agentTarget) }]
                : [buildBackendTargetKeyV2(selected.agentTarget)];
    }
    for (const key of ['permissionMode', 'allowedTools', 'unlistedTools', 'connectedServices', 'capabilitySelection', 'transcriptStorage'] as const) {
        if (projected[key] === undefined && selected[key] !== undefined) projected[key] = key === 'connectedServices'
            ? projectStartConnectedServicesV1(selected.connectedServices, actionId === 'session.spawn_new' ? 'spawn_new' : 'execution_run')
            : selected[key];
    }
    const profileField = actionId === 'session.spawn_new' ? 'profileId' : 'launchProfileId';
    if (projected[profileField] === undefined && selected.profileId !== undefined
        && (actionId === 'session.spawn_new' || selected.profileId !== null))
        projected[profileField] = selected.profileId;
    if (projected.agentModeId === undefined && projected.acpSessionModeId === undefined && selected.acpSessionModeId !== undefined)
        projected.agentModeId = selected.acpSessionModeId;
    // Review inherits model references per reviewer; a native reset applies to every target.
    if (projected.modelSelection === undefined && projected.modelId === undefined && projected.teamCredentialModel === undefined) {
        const model = normalizeWorkflowStartModelSelectionV1(readAuthoredSessionModelSelection(selected));
        if (actionId === 'session.spawn_new') {
            const binding = selected.modelSelection?.v !== 2 && model?.v === 2
                ? findAssignedProviderModelCredentialBinding(selected.teamCredentialBindings) : null;
            if (!binding && model !== undefined) projected.modelSelection = model;
            if (binding && model && projected.teamCredentialBindings === undefined) {
                const target = readAgentStartTargetV1(projected.agentTarget);
                if (target && buildBackendTargetKeyV2(target) === model.ref.agentTargetKey) {
                    projected.teamCredentialBindings = [binding];
                }
            }
        } else if (model === null) projected.modelSelection = null;
        else if (model && actionId !== 'review.start') Object.assign(projected, projectSessionModelRefToExecutionModelSelection(model.ref));
    }
    if (actionId !== 'session.spawn_new' && actionId !== 'review.start' && projected.sessionConfigOptionOverrides === undefined && projected.configOptions === undefined
        && selected.sessionConfigOptionOverrides !== undefined) projected.sessionConfigOptionOverrides = selected.sessionConfigOptionOverrides;
    return projected;
}
export function resolveRunStartModelAndConfig(data: Readonly<Record<string, unknown>>) {
    const modelId = typeof data.modelId === 'string' ? data.modelId.trim() : undefined;
    const canonical = AcpConfigOptionOverridesV1Schema.safeParse(data.sessionConfigOptionOverrides);
    const canonicalOverrides = canonical.success ? canonical.data : undefined;
    const shorthand = RunStartConfigOptionsSchema.safeParse(data.configOptions);
    const configOptions = shorthand.success ? shorthand.data : undefined;
    const conflicts = findSpawnConfigOptionAliasConflicts({ sessionConfigOptionOverrides: canonicalOverrides, configOptions });
    if (conflicts.length > 0) {
        return { ok: false as const, error: actionInputIssueFailure(...conflicts.map(conflict => ({
            code: 'conflicting_selection', path: ['configOptions', conflict.id],
        }))) };
    }
    const merged = mergeSpawnConfigOptionAliases({
        ...(canonicalOverrides ? { sessionConfigOptionOverrides: canonicalOverrides } : {}),
        ...(configOptions ? { configOptions } : {}),
    });
    return { ok: true as const, options: {
            ...(modelId ? { modelId } : {}), ...(merged ? { sessionConfigOptionOverrides: merged } : {}),
        } };
}
/** The same selected Action facts are admitted before a Workflow row and at native dispatch. */
export function resolveActionAgentStartRequestsV1(params: Readonly<{
    actionId: string;
    input: Readonly<Record<string, unknown>>;
    context: ActionExecutorContext;
    baseline: AgentStartContextV1['baseline'];
    effectiveSelection?: Readonly<{
        selection: WorkflowResolvedStepSelectionV1;
        overrideEngine?: boolean;
    }>;
}>): Readonly<{
    ok: true;
    requests: readonly AgentStartRequestV1[];
    effectiveInput: Readonly<Record<string, unknown>>;
}> | Readonly<{
    ok: false;
    errorCode: 'target_unavailable' | 'invalid_parameters';
    details?: ActionExecuteFailure['details'];
    knownFacts?: AgentStartFactsV1;
    /** Concrete fan-out members still need Workflow admission while another member is deferred. */
    knownRequests?: readonly AgentStartRequestV1[];
}> {
    const { actionId, input: request, context, baseline } = params;
    if (actionId === BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1 || actionId === EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1) {
        if (actionId === EXECUTION_RUN_ENSURE_OR_START_ACTION_ID_V1 && request.runId) return { ok: true, requests: [], effectiveInput: request };
        const field = actionId === BOT_TEMPLATE_INSTANTIATE_ACTION_ID_V1 ? 'creation' : 'start';
        const nested = request[field];
        if (!nested || typeof nested !== 'object' || Array.isArray(nested)) return { ok: false, errorCode: 'invalid_parameters' };
        const resolved = resolveActionAgentStartRequestsV1({ ...params,
            actionId: field === 'creation' ? 'session.spawn_new' : 'execution.run.start',
            input: field === 'creation' ? nested as Readonly<Record<string, unknown>>
                : { ...nested, sessionId: request.sessionId },
        });
        if (!resolved.ok) return resolved;
        const effectiveInput = { ...resolved.effectiveInput };
        if (field === 'start') delete effectiveInput.sessionId;
        return { ...resolved, effectiveInput: { ...request, [field]: effectiveInput } };
    }
    if (actionId === 'session.goal.set' || actionId === 'session.goal.clear') {
        return { ok: true, effectiveInput: request,
            requests: [{ kind: 'session_target', targetSessionId: String(request.sessionId) }] };
    }
    if (actionId === 'machines.managed.acquire' && request.agentStart !== undefined && !('workflowRun' in (request.agentStart as object))) {
        const continuation = ManagedAcquireAgentStartV1Schema.safeParse(request.agentStart);
        if (!continuation.success) return { ok: false, errorCode: 'invalid_parameters' };
        return { ok: true, effectiveInput: request, requests: [{
            kind: 'spawn_new',
            facts: { ...spawnStartFactsV1(continuation.data), machineId: { kind: 'new_machine' } },
            ...(continuation.data.roleId ? { roleId: continuation.data.roleId } : {}),
        }] };
    }
    const selected = params.effectiveSelection?.selection;
    const workflowModel = selected && normalizeWorkflowStartModelSelectionV1(readAuthoredSessionModelSelection(selected));
    const overrideEngine = params.effectiveSelection?.overrideEngine === true;
    let inheritWorkflowModel = true;
    const selectedModelForTarget = (target: AgentStartFactsV1['agentTarget']) => {
        const model = workflowModel;
        if (model === undefined || model === null)
            return model;
        if (!target || target.kind === 'unresolved')
            return undefined;
        let modelTarget: PersistedBackendTargetRefV2 | null;
        try {
            modelTarget = parseBackendTargetKeyV2(model.ref.agentTargetKey);
        }
        catch {
            const identity = parseQualifiedPluginContributionKey(model.ref.agentTargetKey);
            modelTarget = identity ? { kind: 'agent', identity } : null;
        }
        return modelTarget && buildBackendTargetKeyV2(modelTarget) === buildBackendTargetKeyV2(target) ? model.v === 1 ? model.ref : model : undefined;
    };
    const selectedFacts = (facts: AgentStartFactsV1): AgentStartFactsV1 => {
        if (!selected)
            return facts;
        const target = overrideEngine ? selected.agentTarget ?? unresolved : facts.agentTarget ?? selected.agentTarget ?? undefined;
        const options = target?.kind === 'agent'
            ? resolveWorkflowStepSelectionV1({ defaults: selected, step: { agentTarget: target }, purpose: 'authoring' })
                .selection.sessionConfigOptionOverrides : selected.sessionConfigOptionOverrides;
        const selectedModel = inheritWorkflowModel ? selectedModelForTarget(target) : undefined;
        return {
            ...facts,
            agentTarget: target,
            modelSelection: overrideEngine ? selectedModel : facts.modelSelection === undefined ? selectedModel : facts.modelSelection,
            permissionMode: facts.permissionMode ?? selection(SessionSpawnNewInputV2Schema.shape.permissionMode._zod.def.innerType, selected.permissionMode),
            agentModeId: facts.agentModeId === undefined ? selected.acpSessionModeId : facts.agentModeId,
            configOptions: facts.configOptions === undefined ? options === null ? null : options ? Object.fromEntries(Object.entries(options.overrides)
                .map(([name, option]) => [name, { value: option.value, updatedAtMs: option.updatedAt }])) : undefined : facts.configOptions,
            profileId: actionId !== 'session.spawn_new' && selected.profileId !== undefined ? selected.profileId
                : facts.profileId === undefined ? selected.profileId : facts.profileId,
            connectedServices: facts.connectedServices === undefined ? selected.connectedServices : facts.connectedServices,
            capabilitySelection: facts.capabilitySelection === undefined ? selected.capabilitySelection : facts.capabilitySelection,
            transcriptStorage: facts.transcriptStorage ?? selection(SessionSpawnNewInputV2Schema.shape.transcriptStorage._zod.def.innerType, selected.transcriptStorage),
        };
    };
    const action = readAgentStartActionV1(actionId);
    if (!action)
        return { ok: true, requests: [], effectiveInput: request };
    let selectedInput = projectActionWorkflowSelectionInputV1(actionId, request, selected);
    const projectSelectedEngine = (input: Readonly<Record<string, unknown>>, kind: 'spawn_new' | 'execution_run') => {
        if (!overrideEngine || !selected?.agentTarget)
            return input;
        const effort = readProviderReasoningEffortSelection(selected.sessionConfigOptionOverrides?.overrides);
        const projected = projectAgentStartSelectionV1(input, { engine: { agentTargetKey: buildBackendTargetKeyV2(selected.agentTarget),
                ...(selected.modelSelection ? { modelId: selected.modelSelection.ref.modelId } : {}), ...(effort !== undefined ? { effort } : {}) },
            ...(kind === 'spawn_new' && selected.profileId ? { profileId: selected.profileId } : {}),
        }, kind, baseline, normalizeWorkflowStartModelSelectionV1(selected.modelSelection));
        // A native Execution Action profile is plugin-owned execution policy, not
        // the portable Launch Profile used to materialize Workflow Agent settings.
        return kind === 'spawn_new' ? projected : { ...projected,
            ...(input.profileId === undefined ? {} : { profileId: input.profileId }),
            ...(input.profileSourceCustody === undefined ? {} : { profileSourceCustody: input.profileSourceCustody }),
        };
    };
    if (action.kind === 'spawn_new') {
        const target = overrideEngine ? selected?.agentTarget : readAgentStartTargetV1(request.agentTarget) ?? selected?.agentTarget;
        if (!overrideEngine && request.modelSelection === undefined && selected?.modelSelection !== undefined
            && selectedModelForTarget(target ?? undefined) === undefined)
            delete selectedInput.modelSelection;
        const effectiveInput = projectSelectedEngine({ ...selectedInput,
            ...(selected?.agentTarget && (overrideEngine || request.agentTarget === undefined) ? { agentTarget: selected.agentTarget } : {}),
        }, 'spawn_new');
        const spawn = spawnPolicyFields.safeParse(effectiveInput);
        if (spawn.success)
            return { ok: true, effectiveInput,
                requests: [{ kind: 'spawn_new', facts: selectedFacts(spawnStartFactsV1(spawn.data)), roleId: spawn.data.roleId }] };
        const deferred: Partial<Record<keyof typeof spawnPolicyFields.shape, true>> = {};
        for (const key of z.keyof(spawnPolicyFields).options) {
            if (isUnresolvedStartFact(effectiveInput[key]))
                deferred[key] = true;
        }
        if (Object.keys(deferred).length > 0) {
            // Validate all known required fields with the same native schema. Only
            // actual deferred values are omitted, then retained as unresolved facts.
            const known = z.omit(spawnPolicyFields, deferred).safeParse(effectiveInput);
            if (known.success) {
                const partial: SpawnStartFactsInput = { ...known.data };
                for (const key of z.keyof(spawnPolicyFields).options)
                    if (deferred[key])
                        partial[key] = unresolved;
                // An unresolved Role can change the eventual effective Agent Engine.
                if (deferred.roleId)
                    partial.agentTarget = unresolved;
                return { ok: true, effectiveInput, requests: [{ kind: 'spawn_new',
                            facts: selectedFacts(spawnStartFactsV1(partial)), ...(typeof partial.roleId === 'string' ? { roleId: partial.roleId } : {}),
                        }] };
            }
        }
        return { ok: false, errorCode: 'invalid_parameters' };
    }
    if (action.kind === 'review') {
        if (isUnresolvedStartFact(selectedInput.reviewers)) return { ok: false, errorCode: 'target_unavailable',
            knownFacts: selectedFacts(executionRunStartFactsV1(selectedInput, unresolved, context, baseline)) };
        const roster = z.array(z.unknown()).safeParse(selectedInput.reviewers);
        if (!roster.success) return { ok: false, errorCode: 'invalid_parameters' };
        const requests: AgentStartRequestV1[] = [];
        const reviewers: ReviewReviewerSelectionInputV1[] = [];
        let deferredTarget: Extract<ReturnType<typeof resolveActionAgentStartRequestsV1>, { ok: false }> | undefined;
        for (const value of roster.data) {
            if (isUnresolvedStartFact(value)) {
                deferredTarget = { ok: false, errorCode: 'target_unavailable',
                    knownFacts: selectedFacts(executionRunStartFactsV1(selectedInput, unresolved, context, baseline)) };
                continue;
            }
            // Accepted historical loops defer their item-bound engine until execution.
            // Preserve concrete siblings for static admission, as native fan-out does.
            if (value && typeof value === 'object' && 'kind' in value && value.kind === 'engine'
                && 'engineId' in value && isUnresolvedStartFact(value.engineId)) {
                const { engineId: _engineId, ...known } = value;
                const selection = z.omit(z.strictObject(ReviewEngineReviewerSelectionV1Schema.shape), { engineId: true }).safeParse(known);
                if (!selection.success) return { ok: false, errorCode: 'invalid_parameters' };
                const resolved = resolveActionAgentStartRequestsV1({ actionId: 'execution.run.start',
                    input: { ...request, ...selection.data, backendTarget: unresolved, intent: 'review' },
                    context, baseline, effectiveSelection: selected ? { selection: selected } : undefined });
                if (!resolved.ok) deferredTarget = resolved;
                continue;
            }
            const parsedReviewer = ReviewReviewerSelectionV1Schema.safeParse(value);
            if (!parsedReviewer.success) return { ok: false, errorCode: 'invalid_parameters' };
            const reviewer = parsedReviewer.data;
            if (reviewer.kind === 'person' || reviewer.kind === 'agent') {
                // A saved choice resolves when the composed Review admits its Session leaf.
                reviewers.push(reviewer);
                continue;
            }
            if (reviewer.kind === 'session') {
                requests.push({ kind: 'session_target', targetSessionId: reviewer.session.sessionId });
                reviewers.push(reviewer);
                continue;
            }
            let nativeInput: Record<string, unknown>;
            if (reviewer.kind === 'model') {
                nativeInput = reviewer.launch;
            } else {
                const { kind: _kind, engineId, options: _options, ...selection } = reviewer;
                nativeInput = { ...request };
                // A reviewer's explicit model source replaces the inherited source as a unit.
                if (selection.modelId !== undefined || selection.modelSelection !== undefined || selection.teamCredentialModel !== undefined) {
                    delete nativeInput.modelId;
                    delete nativeInput.modelSelection;
                    delete nativeInput.teamCredentialModel;
                    delete nativeInput.teamCredentialSessionBindingConsent;
                }
                Object.assign(nativeInput, selection, {
                    backendTarget: readExecutionRunStartTargetV1(engineId), intent: 'review',
                });
            }
            const reviewerTarget = reviewer.kind === 'engine' ? readExecutionRunStartTargetV1(reviewer.engineId) : null;
            const preservesReviewerModel = reviewer.kind === 'engine' && reviewerTarget && selected?.agentTarget
                && buildBackendTargetKeyV2(reviewerTarget) === buildBackendTargetKeyV2(selected.agentTarget)
                && (reviewer.modelId !== undefined || reviewer.modelSelection !== undefined || reviewer.teamCredentialModel !== undefined);
            const nativeSelection = selected ? { ...params.effectiveSelection, selection: {
                ...selected,
                ...(reviewer.kind === 'engine' && typeof nativeInput.launchProfileId === 'string'
                    ? { profileId: nativeInput.launchProfileId } : {}),
            }, overrideEngine: preservesReviewerModel ? false : overrideEngine } : undefined;
            const resolved = resolveActionAgentStartRequestsV1({
                actionId: reviewer.kind === 'model' ? 'session.spawn_new' : 'execution.run.start',
                input: nativeInput, context, baseline, effectiveSelection: nativeSelection,
            });
            const reviewRequests = (values: readonly AgentStartRequestV1[]) => values.map(value => value.kind === 'execution_run'
                ? { ...value, source: 'review' as const, intent: 'review' as const } : value);
            if (!resolved.ok) return { ...resolved, knownRequests: [...requests, ...reviewRequests(resolved.knownRequests ?? [])] };
            requests.push(...reviewRequests(resolved.requests));
            if (reviewer.kind === 'model') {
                reviewers.push({ ...reviewer, launch: { ...reviewer.launch, ...resolved.effectiveInput } });
            } else {
                const effectiveSelection = Object.fromEntries(Object.keys(ReviewEngineReviewerSelectionV1Schema.shape)
                    .filter(key => resolved.effectiveInput[key] !== undefined)
                    .map(key => [key, resolved.effectiveInput[key]]));
                const target = readAgentStartTargetV1(resolved.effectiveInput.backendTarget);
                reviewers.push({ ...effectiveSelection, kind: 'engine',
                    engineId: target ? buildBackendTargetKeyV2(target) : reviewer.engineId,
                    ...(reviewer.options === undefined ? {} : { options: reviewer.options }) });
            }
        }
        if (deferredTarget) return { ...deferredTarget, knownRequests: requests };
        const effectiveInput: Record<string, unknown> = { ...projectSelectedEngine(selectedInput, 'execution_run'), reviewers };
        delete effectiveInput.backendTarget;
        return { ok: true, requests, effectiveInput };
    }
    const targetValues = request.backendTargetKeys;
    const projectedTargetValues = selectedInput.backendTargetKeys;
    let targets = actionId === 'execution.run.start' ? [readAgentStartTargetV1(selectedInput.backendTarget)]
        : (Array.isArray(projectedTargetValues) ? projectedTargetValues : []).map(readExecutionRunStartTargetV1);
    if (overrideEngine && selected?.agentTarget)
        targets = (targets.length ? targets : [selected.agentTarget]).map(() => selected.agentTarget!);
    const runOptions = resolveRunStartModelAndConfig(request);
    const teamModel = TeamCredentialProviderModelSelectionV1Schema.safeParse(request.teamCredentialModel);
    const startInput = { ...request, ...(runOptions.ok ? runOptions.options : {}),
        ...(teamModel.success ? { modelId: teamModel.data.modelId } : {}) };
    if (targets.length === 0)
        return { ok: false, errorCode: 'target_unavailable',
            knownFacts: selectedFacts(executionRunStartFactsV1(startInput, unresolved, context, baseline)),
        };
    inheritWorkflowModel = targets.every((target) => !target || selected?.modelSelection === undefined || selectedModelForTarget(target) !== undefined);
    if (selected) {
        // The Workflow selection owner drops inherited model/effort when any concrete engine replaces it.
        const compatible = targets.reduce((selection, target) => target?.kind === 'agent'
            ? resolveWorkflowStepSelectionV1({ defaults: selection, step: { agentTarget: target }, purpose: 'authoring' }).selection
            : selection, selected);
        selectedInput = projectActionWorkflowSelectionInputV1(actionId, request, compatible);
    }
    if (!inheritWorkflowModel && request.modelSelection === undefined && request.modelId === undefined && request.teamCredentialModel === undefined)
        delete selectedInput.modelSelection;
    const perTargetConnectedServices = request.connectedServicesByBackendTargetKey;
    const intent = actionId === 'execution.run.start' ? ExecutionRunIntentSchema.safeParse(request.intent) : null;
    const roleSuppliesRunTarget = actionId === 'execution.run.start' && selectedInput.backendTarget === undefined
        && typeof request.roleId === 'string';
    const requests: AgentStartRequestV1[] = [];
    for (const [index, target] of targets.entries()) {
        if (!target && !roleSuppliesRunTarget) continue;
        const key = Array.isArray(targetValues) ? targetValues[index] : undefined;
        const connected = typeof key === 'string' && perTargetConnectedServices && typeof perTargetConnectedServices === 'object'
            && !Array.isArray(perTargetConnectedServices) ? Reflect.get(perTargetConnectedServices, key) : undefined;
        const effective = { ...startInput,
            ...(connected !== undefined ? { connectedServices: connected } : {}),
        };
        requests.push({ kind: 'execution_run',
            source: action.source,
            intent: intent?.success ? intent.data
                : action.intent ?? 'voice_agent',
            ...(typeof request.roleId === 'string' ? { roleId: request.roleId } : {}),
            facts: selectedFacts(executionRunStartFactsV1(effective, target ?? undefined, context, baseline)),
            backendTargets: target ? [target] : [],
        });
    }
    if (!roleSuppliesRunTarget && targets.some(target => !target))
        return { ok: false, errorCode: 'target_unavailable', knownRequests: requests,
            knownFacts: selectedFacts(executionRunStartFactsV1(startInput, unresolved, context, baseline)),
        };
    if (!runOptions.ok)
        return { ok: false, errorCode: 'invalid_parameters', details: runOptions.error.details };
    if (intent && !intent.success)
        return { ok: false, errorCode: 'invalid_parameters' };
    let projectedConnectedServices: Readonly<Record<string, unknown>> | undefined;
    if (overrideEngine && Array.isArray(targetValues) && perTargetConnectedServices
        && typeof perTargetConnectedServices === 'object' && !Array.isArray(perTargetConnectedServices)) {
        const selections = new Map<string, {
            value: unknown;
            normalized: ReturnType<typeof normalizeConnectedServiceSelectionInput>;
        }>();
        for (const [index, rawKey] of targetValues.entries()) {
            if (typeof rawKey !== 'string')
                return { ok: false, errorCode: 'target_unavailable' };
            const target = targets[index];
            if (!target)
                return { ok: false, errorCode: 'target_unavailable' };
            const selectedValue = Reflect.get(perTargetConnectedServices, rawKey);
            const value = selectedValue === undefined ? request.connectedServices : selectedValue;
            const normalized = normalizeConnectedServiceSelectionInput(value);
            if (!normalized.ok)
                return { ok: false, errorCode: 'target_unavailable' };
            const key = buildBackendTargetKeyV2(target);
            const existing = selections.get(key);
            if (existing && !sameStrictJsonValue(existing.normalized, normalized))
                return { ok: false, errorCode: 'target_unavailable' };
            selections.set(key, { value, normalized });
        }
        projectedConnectedServices = Object.fromEntries([...selections].flatMap(([key, selection]) => selection.value === undefined ? [] : [[key, selection.value]]));
    }
    const effectiveInput: Record<string, unknown> = { ...projectSelectedEngine(selectedInput, 'execution_run') };
    if (actionId === 'execution.run.start' && request.backendTarget === undefined && targets[0])
        effectiveInput.backendTarget = targets[0];
    if (actionId !== 'execution.run.start' && (overrideEngine || targetValues === undefined)) {
        delete effectiveInput.backendTarget;
        effectiveInput.backendTargetKeys = targets.map((target) => buildBackendTargetKeyV2(target!));
    }
    if (projectedConnectedServices)
        effectiveInput.connectedServicesByBackendTargetKey = projectedConnectedServices;
    return { ok: true, requests, effectiveInput };
}
function readExecutionRunStartTargetV1(value: unknown): PersistedBackendTargetRefV2 | null {
    if (typeof value !== 'string') return null;
    const canonical = BackendTargetKeyV2InputSchema.safeParse(value);
    const key = canonical.success ? canonical.data : resolveExecutionBackendTargetSelectionForValue(value)?.backendTargetKey;
    return key ? parseBackendTargetKeyV2(key) : null;
}
function selection<Value>(schema: z.core.$ZodType<Value>, value: unknown) {
    if (value === undefined)
        return undefined;
    const parsed = z.safeParse(schema, value);
    return parsed.success ? parsed.data : unresolved;
}

function readExecutionRunPersonalModelSelection(value: unknown): SessionModelSelection | null | Unresolved {
    if (value === null) return null;
    const parsed = PersonalSessionModelRefSchema.safeParse(value);
    return parsed.success ? createPersonalSessionModelSelection(parsed.data, 0) : unresolved;
}
/** Selection translation only. All policy, role and depth decisions stay in admitAgentStartV1. */
export function executionRunStartFactsV1(input: Readonly<Record<string, unknown>>, target: PersistedBackendTargetRefV2 | Unresolved | undefined, context: ActionExecutorContext, baseline: AgentStartContextV1['baseline']): AgentStartFactsV1 {
    const modelTarget = input.runnerAgentTarget === undefined ? target
        : selection(AgentExecutionTargetV1Schema, input.runnerAgentTarget) ?? unresolved;
    const modelSelection = input.modelSelection !== undefined
        ? readExecutionRunPersonalModelSelection(input.modelSelection)
        : typeof input.modelId === 'string'
            ? !modelTarget || modelTarget.kind === 'unresolved' ? unresolved : { agentTargetKey: buildBackendTargetKeyV2(modelTarget), providerConnectionId: null, modelId: input.modelId }
            : undefined;
    const overrides = AcpConfigOptionOverridesV1Schema.safeParse(input.sessionConfigOptionOverrides);
    const shorthand = input.configOptions;
    const shorthandOptions = RunStartConfigOptionsSchema.safeParse(shorthand);
    const configOptions = input.sessionConfigOptionOverrides !== undefined
        ? overrides.success ? Object.fromEntries(Object.entries(overrides.data.overrides).map(([key, entry]) => [key, {
                value: entry.value, updatedAtMs: baseline.configuration?.configOptions?.[key]?.updatedAtMs ?? 0,
            }])) : unresolved
        : shorthand !== undefined ? shorthandOptions.success
            ? Object.fromEntries(Object.entries(shorthandOptions.data).map(([key, value]) => [key, { value, updatedAtMs: baseline.configuration?.configOptions?.[key]?.updatedAtMs ?? 0 }]))
            : unresolved : undefined;
    const connected = input.connectedServices === undefined ? undefined : normalizeConnectedServiceSelectionInput(input.connectedServices);
    const runMachineId = context.executionRunTargetMachineId
        ?? (context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.machineId : undefined);
    return {
        agentTarget: target,
        ...(input.cwd !== undefined ? { directory: selection(z.string().check(z.minLength(1)), input.cwd) } : {}),
        // Reach is decided on the Machine the Run is routed to: the attached Session's
        // Machine, else the external target the signed root addresses.
        ...(runMachineId ? { machineId: runMachineId } : {}),
        ...(modelSelection !== undefined ? { modelSelection } : {}),
        ...(input.permissionMode !== undefined ? { permissionMode: typeof input.permissionMode === 'string' ? parseAgentPermissionIntentV1Alias(input.permissionMode) ?? unresolved : unresolved } : {}),
        ...(input.agentModeId !== undefined || input.acpSessionModeId !== undefined ? { agentModeId: selection(z.string().check(z.minLength(1)), input.agentModeId ?? input.acpSessionModeId) } : {}),
        ...(configOptions !== undefined ? { configOptions } : {}),
        ...(input.launchProfileId !== undefined ? { profileId: selection(SessionSpawnNewInputV2Schema.shape.profileId._zod.def.innerType, input.launchProfileId) } : {}),
        ...(connected !== undefined ? { connectedServices: connected.ok && connected.defaultServiceIds.length === 0 ? connected.bindings : unresolved } : {}),
        ...(input.capabilitySelection !== undefined ? { capabilitySelection: selection(SessionSpawnNewInputV2Schema.shape.capabilitySelection._zod.def.innerType, input.capabilitySelection) } : {}),
        ...(input.transcriptStorage !== undefined ? { transcriptStorage: selection(SessionSpawnNewInputV2Schema.shape.transcriptStorage._zod.def.innerType, input.transcriptStorage) } : {}),
    };
}
export function spawnStartFactsV1(input: Readonly<SpawnStartFactsInput>): AgentStartFactsV1 {
    const configuration = isUnresolvedStartFact(input.configuration) ? undefined : input.configuration;
    const configurationUnresolved = isUnresolvedStartFact(input.configuration);
    // A Start that names only a Role leaves the Agent to that Role; admission reads it from the Role.
    const target = input.agentTarget ?? (typeof input.roleId === 'string' ? undefined : unresolved);
    const modelSelection = isUnresolvedStartFact(input.modelSelection) || isUnresolvedStartFact(input.teamCredentialBindings)
        ? unresolved
        : readAuthoredSessionModelSelection({
            agentTarget: !target || target.kind === 'unresolved' ? undefined : target,
            modelSelection: input.modelSelection,
            teamCredentialBindings: input.teamCredentialBindings,
        });
    return {
        machineId: input.executionTarget && !isUnresolvedStartFact(input.executionTarget) ? input.executionTarget.machineId : unresolved,
        directory: input.directory && !isUnresolvedStartFact(input.directory)
            ? input.directory.kind === 'path' ? input.directory.path : input.directory
            : unresolved,
        agentTarget: target,
        modelSelection: modelSelection ?? (configurationUnresolved ? unresolved : configuration?.model.value ? !target || target.kind === 'unresolved' ? unresolved : {
            agentTargetKey: buildBackendTargetKeyV2(target), providerConnectionId: null, modelId: configuration.model.value,
        } : undefined),
        permissionMode: input.permissionMode ?? (configurationUnresolved ? unresolved : configuration?.permissionIntent.value ?? undefined),
        agentModeId: input.agentModeId ?? (configurationUnresolved ? unresolved : configuration?.mode.value ?? undefined),
        configOptions: configurationUnresolved ? unresolved : configuration?.options,
        profileId: input.profileId, connectedServices: input.connectedServices,
        hasEnvironmentVariables: input.environmentVariables !== undefined && input.environmentVariables !== null,
        capabilitySelection: input.capabilitySelection, transcriptStorage: input.transcriptStorage,
    };
}
export async function resolveActionAgentStartContextV1(deps: Pick<ActionExecutorDeps, 'resolveAgentStartContext'> & Partial<Pick<ActionExecutorDeps, 'sessionList' | 'sessionRead'>>, context: ActionExecutorContext, targetSessionId?: string | readonly string[],
    options?: Parameters<NonNullable<ActionExecutorDeps['resolveAgentStartContext']>>[1]): Promise<Awaited<ReturnType<NonNullable<ActionExecutorDeps['resolveAgentStartContext']>>>> {
    let resolved = context.agentStartContext
      ?? (options?.purpose === 'workflow_scope' ? context.workflowAgentStartScope : undefined)
      ?? await measureActionStartPhaseV1(context, 'agent_start_context',
      async () => await deps.resolveAgentStartContext?.(context, options) ?? null);
    if (resolved && 'ok' in resolved) return resolved;
    if (context.actionCaller?.kind === 'session') {
        const caller = context.actionCaller;
        if (!resolved || resolved.caller.kind !== 'session' || resolved.caller.sessionId !== caller.sessionId) {
            return resolved ? actionStartTargetUnavailableV1(context, 'agent_start_context', 'caller_witness_invalid') : null;
        }
        const original = AgentStartSessionCallerV1Schema.safeParse(caller);
        if (!original.success) {
            return actionStartTargetUnavailableV1(context, 'agent_start_context', 'caller_witness_invalid');
        }
        resolved = { ...resolved, caller: original.data };
    }
    if (!resolved || targetSessionId === undefined)
        return resolved;
    const origin = resolved.caller.kind === 'session' ? resolved.caller.sessionId
      : resolved.caller.kind === 'originless' ? resolved.caller.runOriginSessionId : undefined;
    const targets = (typeof targetSessionId === 'string' ? [targetSessionId] : targetSessionId).filter(id => id !== origin);
    if (!origin || targets.length === 0)
        return resolved;
    // Captured start facts preserve caller identity and depth, not a continuing
    // grant to a Session that has since been detached or revoked.
    // Readable led Sessions do not widen an explicitly current-Session-only
    // start corpus, including when captured caller facts named them earlier.
    const ids = context.sessionListAccess !== 'current_session' && deps.sessionRead
        ? await readActionCallerLedSubtreeSessionIds({ sessionRead: deps.sessionRead },
          { ...context, defaultSessionId: origin }, undefined, targets) : null;
    return { ...resolved, ledSubtreeSessionIds: !context.signal?.aborted && ids ? [...ids] : [] };
}
export function admitActionAgentStartV1(context: ActionExecutorContext, request: AgentStartRequestV1,
    resolved: Awaited<ReturnType<NonNullable<ActionExecutorDeps['resolveAgentStartContext']>>>,
    options?: Readonly<{ placedByOwner?: boolean }>) {
    if (!options?.placedByOwner) context = withRequesterMachineReach(context);
    if (resolved && 'ok' in resolved) return { ok: false as const, refusal: resolved.details, error: resolved };
    const policy = SessionAgentSpawnPolicyV1StrictSchema.safeParse(context.sessionAgentSpawnPolicyV1 ?? {});
    if (!resolved || !policy.success) {
        const reason = !resolved ? 'agent_start_context_unavailable' as const : 'spawn_policy_invalid' as const;
        const error = actionStartTargetUnavailableV1(context, 'agent_start_context', reason);
        return { ok: false as const, refusal: { code: 'target_unavailable' as const, reason },
            error };
    }
    const callerMachineId = context.machineDriveReachCallerMachineId ?? resolved.machineDriveReachCallerMachineId;
    const admission = admitAgentStartV1(policy.data, request, {
        ...resolved, machineDriveReach: context.machineDriveReach ?? resolved.machineDriveReach,
        ...(callerMachineId ? { machineDriveReachCallerMachineId: callerMachineId } : {}),
    });
    if (!admission.ok && admission.refusal.code === 'target_unavailable' && admission.refusal.reason)
        context.recordActionStartDiagnostic?.({ phase: 'agent_start_context', refusalReason: admission.refusal.reason });
    return admission.ok ? admission : { ok: false as const, refusal: admission.refusal, error: {
            ok: false as const, errorCode: admission.refusal.code, error: options?.placedByOwner ? admission.refusal.code
                : readReachRefusalErrorV1(context, admission.refusal), details: admission.refusal,
        } satisfies ActionExecuteFailure };
}
export function readAgentStartTargetV1(value: unknown) {
    const parsed = PersistedBackendTargetRefV2Schema.safeParse(value);
    return parsed.success ? parsed.data : null;
}
/** The calling Session's own Agent and model. Its Roles snapshot gives this engine to every Role that names no Agent. */
export function isCallerEngineV1(engine: RoleEngineV1, baseline: AgentStartContextV1['baseline']): boolean {
    const caller = baseline.configuration;
    const callerModel = baseline.appliedTeamModelSelection?.ref
        ?? (caller?.modelSelection && ('ref' in caller.modelSelection ? caller.modelSelection.ref : caller.modelSelection));
    return engine.modelId === callerModel?.modelId && caller?.agentTarget !== undefined
        && (engine.providerConnectionId === undefined || engine.providerConnectionId === roleEngineModelFieldsV1(callerModel).providerConnectionId)
        && engine.agentTargetKey === buildBackendTargetKeyV2(caller.agentTarget);
}
export function stampAgentStartSelectionV1(input: Readonly<Record<string, unknown>>, stamped: Extract<ReturnType<typeof admitAgentStartV1>, {
    ok: true;
}>['stamped'], kind: 'spawn_new' | 'execution_run', context: AgentStartContextV1, runSessionId?: string | null): Record<string, unknown> {
    const baseline = context.caller.kind === 'session' ? context.baseline : { machineId: context.baseline.machineId, directory: context.baseline.directory };
    const roleSelection = stamped.roleId && stamped.engine
        ? projectAgentStartSelectionV1(input, { ...stamped, engine: stamped.engine }, kind, baseline)
        : input;
    const selected = kind === 'spawn_new' ? projectCapturedSessionSpawnModel(roleSelection, context) : roleSelection;
    const target = readAgentStartTargetV1(kind === 'spawn_new' ? selected.agentTarget : selected.runnerAgentTarget ?? selected.backendTarget);
    const profileField = kind === 'spawn_new' ? 'profileId' : 'launchProfileId';
    const machineId = kind === 'spawn_new' && selected.executionTarget && typeof selected.executionTarget === 'object'
        && 'machineId' in selected.executionTarget ? selected.executionTarget.machineId : selected.machineId;
    const authoredModel = kind === 'spawn_new' ? readAuthoredSessionModelSelection({
        agentTarget: target,
        modelSelection: spawnPolicyFields.shape.modelSelection.safeParse(selected.modelSelection).data,
        teamCredentialBindings: spawnPolicyFields.shape.teamCredentialBindings.safeParse(selected.teamCredentialBindings).data,
    }) : undefined;
    const crewStart = context.caller.kind === 'session' && kind === 'spawn_new' && !context.crewRowTakesSessionAgent
        && (typeof selected.crewId === 'string' || (context.crew && typeof selected.crewRowId === 'string'));
    try {
        const inherited = resolveAgentStartBaselineSelectionV1({
            targetKey: target ? buildBackendTargetKeyV2(target) : undefined,
            profileId: selected[profileField], connectedServices: selected.connectedServices,
            connectedServicesDefaultServiceIds: selected.connectedServicesDefaultServiceIds,
            modelSelection: authoredModel ?? selected.modelSelection,
            teamCredentialModel: selected.teamCredentialModel, childSelection: selected.childSelection,
        }, crewStart || machineId !== undefined && machineId !== baseline.machineId ? undefined
            : baseline.directParentCustody ? { directParentCustody: true } : baseline.configuration);
        // The host of a Run in the caller's own Session takes model, Provider and sign-ins from it together.
        const hostInherits = kind === 'execution_run' && context.caller.kind === 'session' && runSessionId === context.caller.sessionId
            && (selected.modelId === undefined || target !== null && typeof selected.modelId === 'string'
                && isCallerEngineV1({ agentTargetKey: buildBackendTargetKeyV2(target), modelId: selected.modelId }, baseline))
            && selected.modelSelection === undefined && selected.connectedServices === undefined;
        const callerProviderModel = kind === 'execution_run' && !hostInherits && target
            ? readNamedModelOnCallerProvider(baseline, buildBackendTargetKeyV2(target), selected.modelId, selected) : undefined;
        return { ...selected,
            ...(callerProviderModel ? { modelSelection: callerProviderModel } : {}),
            ...(inherited.profileId !== undefined ? { [profileField]: inherited.profileId } : {}),
            ...(inherited.connectedServices !== undefined && !hostInherits ? { connectedServices: projectStartConnectedServicesV1(inherited.connectedServices, kind) } : {}),
        };
    } catch (error) {
        if (error instanceof AgentStartBaselineSelectionErrorV1 && target) {
            const parentModel = baseline.configuration?.modelSelection;
            const details = withExecutionRunStartFailureDetails({ childChoice: projectExecutionRunChildChoiceV1({
                agentTargetKey: buildBackendTargetKeyV2(target), parentRouteCompatibility: 'incompatible',
                parentModelSelection: parentModel && 'ref' in parentModel
                    ? (parentModel.v === 1 ? parentModel : projectSessionModelSelectionV2ToV1(parentModel))?.ref ?? null
                    : parentModel ?? null,
            }) }, 'noRunCreated');
            Object.assign(error, { details, cause: {
                ok: false, errorCode: error.code, error: error.message, details,
            } satisfies ActionExecuteFailure });
        }
        throw error;
    }
}
/** Holds a start from a Run's Agent to that Run's limits; a request for more is narrowed, not refused. */
export function limitAgentStartToCallerV1<Input extends Readonly<Record<string, unknown>>>(input: Input, kind: 'spawn_new' | 'execution_run',
    context: Pick<AgentStartContextV1, 'callerLimits'> | undefined): Input {
    const { onlyTools, workspaceWrites } = context?.callerLimits ?? {};
    if (!onlyTools && !workspaceWrites) return input;
    const configuration = kind === 'spawn_new' ? input.configuration as SessionSpawnNewActionAuthoringInputV2['configuration'] : undefined;
    const requested = input.allowedTools ?? configuration?.allowedTools;
    return { ...input,
        ...(onlyTools ? { unlistedTools: 'deny',
            allowedTools: Array.isArray(requested) ? requested.filter(tool => onlyTools.includes(tool)) : [...onlyTools] } : {}),
        // A Run takes the write limit from its admission stamp; a new Session is born with it.
        ...(kind === 'spawn_new' && workspaceWrites ? { configuration: { ...(configuration ?? {
            mode: { value: null, updatedAtMs: 0 }, model: { value: null, updatedAtMs: 0, selectionSource: 'inherited' },
            permissionIntent: { value: null, updatedAtMs: 0 }, options: {},
        }), workspaceWrites } } : {}),
    };
}
/** A Role start that names no model of its own and runs its caller's, on the caller's Agent. */
function takesCallerModel(input: Readonly<Record<string, unknown>>, engine: RoleEngineV1, baseline: AgentStartContextV1['baseline']): boolean {
    return input.modelId === undefined && input.modelSelection === undefined && input.teamCredentialModel === undefined
        && input.childSelection === undefined && engine.modelId !== undefined && isCallerEngineV1(engine, baseline);
}
export function projectAgentStartSelectionV1(input: Readonly<Record<string, unknown>>, selection: Readonly<{
    engine: RoleEngineV1;
    profileId?: string;
    intent?: Extract<ReturnType<typeof admitAgentStartV1>, {
        ok: true;
    }>['stamped']['intent'];
}>, kind: 'spawn_new' | 'execution_run', baseline: AgentStartContextV1['baseline'], modelSelection?: SessionModelSelection | null) {
    const stamped = selection;
    const target = parseBackendTargetKeyV2(stamped.engine.agentTargetKey);
    const result: Record<string, unknown> = { ...(kind === 'execution_run' ? projectRoleRunIntentV1(input, stamped.intent) : input), ...(kind === 'spawn_new' ? { agentTarget: target } : { backendTarget: target }) };
    delete result.modelSelection;
    delete result.modelId;
    delete result.teamCredentialModel;
    delete result.teamCredentialSessionBindingConsent;
    if (kind === 'spawn_new' && stamped.profileId !== undefined) {
        delete result.profileId;
        delete result.profileSourceCustody;
    }
    else if (kind === 'execution_run' && stamped.profileId !== undefined) {
        delete result.launchProfileId;
    }
    if (kind === 'spawn_new') {
        const configuration = SessionSpawnNewInputV2Schema.shape.configuration.safeParse(input.configuration);
        if (configuration.success && configuration.data)
            result.configuration = {
                ...configuration.data,
                model: { value: stamped.engine.modelId ?? null, updatedAtMs: 0 },
            };
    }
    if (stamped.engine.modelId) {
        const inputSelection = kind === 'execution_run' ? readExecutionRunPersonalModelSelection(input.modelSelection)
            : SessionModelSelectionSchema.safeParse(input.modelSelection).data;
        const inputTeam = TeamCredentialProviderModelSelectionV1Schema.safeParse(input.teamCredentialModel);
        let explicitTeam: SessionModelSelection | undefined;
        if (inputTeam.success) {
            const { kind: _kind, ...ref } = inputTeam.data;
            explicitTeam = { v: 2, updatedAt: 0, ref: { source: 'team_resource', ...ref } };
        }
        const inherited = modelSelection ?? (inputSelection && 'ref' in inputSelection
            ? inputSelection : explicitTeam ?? baseline.configuration?.modelSelection);
        const modelEngine = kind === 'execution_run' && input.runnerAgentTarget !== undefined
            ? { ...stamped.engine,
                agentTargetKey: buildBackendTargetKeyV2(AgentExecutionTargetV1Schema.parse(input.runnerAgentTarget)) }
            : stamped.engine;
        const selected = readRoleEngineSessionModelSelectionV1(modelEngine, inherited)!;
        if (kind === 'spawn_new')
            result.modelSelection = selected;
        else {
            result.modelId = stamped.engine.modelId;
            Object.assign(result, projectSessionModelRefToExecutionModelSelection(selected.ref));
        }
    }
    else if (modelSelection === null || input.modelSelection === null) result.modelSelection = null;
    if (stamped.profileId)
        result[kind === 'spawn_new' ? 'profileId' : 'launchProfileId'] = stamped.profileId;
    if (stamped.engine.effort) {
        if (kind === 'spawn_new') {
            const configuration = SessionSpawnNewInputV2Schema.shape.configuration.parse(result.configuration);
            result.configuration = { model: { value: null, updatedAtMs: 0 }, mode: { value: null, updatedAtMs: 0 }, permissionIntent: { value: null, updatedAtMs: 0 }, ...configuration,
                options: { ...configuration?.options, [PROVIDER_REASONING_EFFORT_OPTION_ID]: { value: stamped.engine.effort, updatedAtMs: 0 } } };
        }
        else {
            const overrides = AcpConfigOptionOverridesV1Schema.safeParse(input.sessionConfigOptionOverrides);
            result.sessionConfigOptionOverrides = { v: 1, updatedAt: 0, overrides: { ...(overrides.success ? overrides.data.overrides : {}), [PROVIDER_REASONING_EFFORT_OPTION_ID]: { value: stamped.engine.effort, updatedAt: 0 } } };
        }
    }
    else if (kind === 'execution_run' && baseline.appliedReasoningEffort && !modelSelection && takesCallerModel(input, stamped.engine, baseline)) {
        // The model is named from here on, so the Run could no longer tell that it is the Session's.
        const { optionId, value } = baseline.appliedReasoningEffort;
        const canonical = AcpConfigOptionOverridesV1Schema.safeParse(input.sessionConfigOptionOverrides);
        const overrides = canonical.success ? canonical.data.overrides : {};
        const named = { ...overrides, ...(input.configOptions && typeof input.configOptions === 'object' ? input.configOptions : {}) };
        if (!(optionId in named) && !(PROVIDER_REASONING_EFFORT_OPTION_ID in named))
            result.sessionConfigOptionOverrides = { v: 1, updatedAt: 0, overrides: { ...overrides, [optionId]: { value, updatedAt: 0 } } };
    }
    return result;
}
