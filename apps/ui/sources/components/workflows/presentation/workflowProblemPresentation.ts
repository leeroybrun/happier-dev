import { readRoleLeftOutV1 } from '@happier-dev/protocol/prompts/roles/roleLeftOutV1';
import { PQ_ACCOUNT_FOREIGN_MACHINE } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { DEMO_UNAVAILABLE, isDemoUnavailable } from '@/sync/runtime/demoUnavailable';
import type { SessionLifecycleStateReason } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { AutomationReplyHandoffBlockedCodeV1Schema } from '@happier-dev/protocol/automations/event';
import {
    readWorkflowOperationProblemCopyV1,
    WORKFLOW_RUN_REQUESTER_MACHINE_ACCESS_REDUCED_V1,
    WORKFLOW_OPERATION_PROBLEM_COPY_V1,
    type WorkflowOperationErrorCodeV1,
    type WorkflowTargetUnavailableReasonV1,
    type WorkflowConversationUnavailableDetailsV1,
    type WorkflowRunSummaryV1,
} from '@happier-dev/protocol/workflows/workflowProgressV1';
import type { WorkflowDefinitionContentUnavailableReasonV1, WorkflowDefinitionMetadataV1 } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import { MachinePoolResolveResultV1Schema } from '@happier-dev/protocol/machines/pools/v1';
import type { ManagedWorkspaceTargetRequired } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import type { RoleEngineUnavailableDisplayV1 } from '@happier-dev/protocol/prompts/roles/rolesV1';

import type { PluginUiActionFailurePresentationV1, PluginUiActionFailureV1 } from '@happier-dev/protocol/plugins/ui/client';
import type { TranslationKeyNoParams } from '@/text/i18n';
import { isAutomationApiErrorCode } from '@/sync/api/automations/automationApiError';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
import { roleDisplayName } from '@/sync/domains/roles/roleCatalog';
import { isWorkflowOperationErrorCode, WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { t } from '@/text';
import { resolveRequesterAccountMaterialCauseCopy } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import type { TechnicalDetailsLine } from '@/components/ui/lists/TechnicalDetailsDisclosure';
import { DiscussionErrorCodeV1Schema } from '@happier-dev/protocol/discussions/api';
import { discussionFailureLabel } from '@/components/discussions/discussionFailureLabel';
import { formatExactTurnAutomationError } from '@/components/automations/automationErrorFormatting';
import { ExternalActionHttpErrorSchema } from '@happier-dev/protocol/actions/externalActionHttpError';
import { presentSessionStartupFailureCause } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { isActionTurnedOffErrorCode, SAVED_CONTENT_AUTHORSHIP_REQUIRED } from '@happier-dev/protocol/actions/actionExecutionResult';
import { formatApprovalDecisionFailureLabel } from '@/components/approvals/approvalStatusLabel';
import { readOtherPersonRefusalForViewV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { readWorkflowStepRefusedNameV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { WORKFLOW_TRIGGER_TARGET_SAVE_REQUIRED_V1 } from '@happier-dev/protocol/workflows/triggers/triggerTargetV1';
import { describeMachinePoolUnavailable } from '@/components/machines/pools/machinePoolRowPresentation';
import { describeManagedCreationFailureCode } from '@/components/settings/machines/managed/managedCreationPresentation';
import { describeActionExecutionPrerequisite, presentActionExecutionFailure, resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';

/**
 * The one place a Workflow failure becomes something a person can read.
 *
 * `workflowActionError.ts` preserves the closed Protocol code precisely so a
 * surface does not have to match prose — but preserving it only helps if
 * something turns it into copy. Every workflow surface (library, editor, Run
 * detail, availability gate) read that error and either dropped the code for
 * one generic sentence or leaked the server's internal reason, so the same
 * failure said four different things depending on where it landed.
 *
 * Two rules are structural rather than stylistic:
 *
 * 1. **Nothing here decides a failure.** The code always comes from the Action
 *    owner; this module only describes it, and an unrecognized transport
 *    failure stays generic rather than being coerced into a workflow code the
 *    owner never reported.
 * 2. **No surface string-matches on its own.** Adding a branch on a reason code
 *    anywhere else is a second mapping, which is the drift this replaces.
 */

export type WorkflowProblemRepair = 'retry' | 'refresh' | 'settings' | 'agent_setup' | 'none';

export type WorkflowProblemPresentation = Readonly<{
    /** Only an owner-reported missing definition uses the missing-link recovery. */
    missingDefinition?: true;
    /** The closed Workflow Protocol code, or `null` for other failures. */
    code: WorkflowOperationErrorCodeV1 | typeof DEMO_UNAVAILABLE | null;
    technicalDetails?: readonly TechnicalDetailsLine[];
    title: string;
    /** Localized copy. Never a raw code and never the server's own sentence. */
    message: string;
    repair: WorkflowProblemRepair;
    startRecovery?: 'choose_own_machine';
    declinedByAccountId?: string;
    /** The Agent the Run's computer didn't have; the Run's page names it with that computer. */
    missingAgentId?: string;
    /** A refused start's way to the computer it concerns, or to the Run that computer works for, for whoever draws the refusal. */
    machineLink?: Readonly<{ label: string; target: Readonly<{ serverId: string; machineId: string } | { serverId: string; runId: string }>; page?: 'agents'; agentId?: string }>;
    /** Already-translated label, or `null` when nothing the person presses helps. */
    repairLabel: string | null;
    /**
     * Whether this interrupts what the person just did, or reports something
     * they are waiting on. It drives the live-region role, so a wait does not
     * assertively interrupt a screen reader.
     */
    accessibilitySemantics: 'alert' | 'status';
}>;

/** What a preset without a free computer says: the Run its computer works for, which may still wait for that computer. */
export type WorkflowPresetBusyDetails = Readonly<{ serverId?: string; run?: Readonly<{ id: string; title: string; exists: boolean }> }>;
/** Why a refused computer wasn't made, where the App knows more than its code. */
export type WorkflowComputerRefusalDetails = Readonly<{ startsWithoutAccountKey?: true }>;
/** A Pool at its maximum: whether some of its computers take work again with full access. */
export type WorkflowFullPoolDetails = Readonly<{ restrictedComputers?: boolean }>;

type WorkflowProblemShape = Readonly<{
    titleKey?: TranslationKeyNoParams;
    messageKey: TranslationKeyNoParams;
    repair: WorkflowProblemRepair;
    accessibilitySemantics: 'alert' | 'status';
}>;

/**
 * The complete closed vocabulary. It is a record rather than a switch so a
 * Protocol addition fails to compile here — at the one owner — instead of
 * silently reaching four screens as the generic sentence.
 *
 * Codes share copy only where the person's situation and repair are genuinely
 * identical: a missing reference and an out-of-scope reference are both "this
 * definition needs repair before it can run", and a conversation that is gone
 * and one that cannot be continued both mean the same thing to the reader.
 */
const WORKFLOW_PROBLEM_SHAPES = {
    approval_required: { titleKey: 'notifications.activity.permissionFallbackBody', repair: 'none', accessibilitySemantics: 'alert' },
    not_authenticated: { repair: 'none', accessibilitySemantics: 'alert' },
    admission_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    invalid_token: { repair: 'none', accessibilitySemantics: 'alert' },
    access_denied: { repair: 'none', accessibilitySemantics: 'alert' },
    machine_reach_denied: { repair: 'none', accessibilitySemantics: 'alert' },
    approval_stale: { repair: 'none', accessibilitySemantics: 'alert' },
    workflow_requester_confirmation_required: { repair: 'none', accessibilitySemantics: 'alert' },
    subtree_denied: { repair: 'none', accessibilitySemantics: 'alert' },
    role_target_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    role_policy_unenforceable: { repair: 'none', accessibilitySemantics: 'alert' },
    role_runs_as_mismatch: { repair: 'none', accessibilitySemantics: 'alert' },
    policy_denied_field: { repair: 'none', accessibilitySemantics: 'alert' },
    permission_exceeds_ceiling: { repair: 'none', accessibilitySemantics: 'alert' },
    work_depth_exceeded: { repair: 'none', accessibilitySemantics: 'alert' },
    definition_exceeds_authority: { repair: 'none', accessibilitySemantics: 'alert' },
    invalid_input: { repair: 'none', accessibilitySemantics: 'alert' },
    missing_reference: { repair: 'none', accessibilitySemantics: 'alert' },
    invalid_reference_scope: { repair: 'none', accessibilitySemantics: 'alert' },
    target_unavailable: { repair: 'retry', accessibilitySemantics: 'alert' },
    github_webhook_home_unreachable: { repair: 'none', accessibilitySemantics: 'alert' },
    mcp_webhook_home_unreachable: { repair: 'none', accessibilitySemantics: 'alert' },
    mcp_webhook_subscription_forbidden: { repair: 'none', accessibilitySemantics: 'alert' },
    mcp_webhook_setup_failed: { repair: 'none', accessibilitySemantics: 'alert' },
    run_not_found: { titleKey: 'workflows.problem.notFoundTitle', repair: 'none', accessibilitySemantics: 'alert' },
    run_access_denied: { repair: 'none', accessibilitySemantics: 'alert' },
    visible_team_not_granted: { repair: 'none', accessibilitySemantics: 'alert' },
    currentness_conflict: { repair: 'refresh', accessibilitySemantics: 'alert' },
    event_watcher_not_current: { repair: 'none', accessibilitySemantics: 'alert' },
    event_watcher_not_owned: { repair: 'none', accessibilitySemantics: 'alert' },
    workflow_input_too_large: { repair: 'none', accessibilitySemantics: 'alert' },
    // A stop that cannot yet be proven is a wait, not a rejection — and no
    // acknowledgement anywhere may bypass it, so the copy has to say what is
    // being waited on rather than name the condition.
    workflow_outcome_unresolved: { repair: 'refresh', accessibilitySemantics: 'status' },
    workflow_http_error: { repair: 'retry', accessibilitySemantics: 'alert' },
    workflow_interaction_capacity_exceeded: { repair: 'retry', accessibilitySemantics: 'status' },
    workflow_conversation_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    pull_request_head_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    continuation_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    review_reviewer_retry_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    workflow_workspace_restore_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    workflow_workspace_restore_failed: { repair: 'retry', accessibilitySemantics: 'alert' },
    workflow_step_preparation_failed: { repair: 'none', accessibilitySemantics: 'alert' },
    workflow_wait_self_dependency: { repair: 'none', accessibilitySemantics: 'alert' },
    ineligible_state: { repair: 'refresh', accessibilitySemantics: 'status' },
    custody_pending: { repair: 'refresh', accessibilitySemantics: 'status' },
    requester_custody_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    requester_account_material_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    installation_key_unbound: { repair: 'none', accessibilitySemantics: 'alert' },
    installation_key_mismatch: { repair: 'none', accessibilitySemantics: 'alert' },
    recipient_key_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    recipient_changed: { repair: 'none', accessibilitySemantics: 'alert' },
    // The Account-content owner already has this sentence; a second one here
    // would be the same concept said two ways.
    content_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    history_not_readable: { titleKey: 'workflows.readState.historyTitle', repair: 'none', accessibilitySemantics: 'alert' },
    encryption_setup_required: { titleKey: 'workflows.readState.encryptionTitle', repair: 'settings', accessibilitySemantics: 'alert' },
    waiting_for_keys: { titleKey: 'workflows.readState.keysTitle', repair: 'retry', accessibilitySemantics: 'status' },
    storage_unavailable: { titleKey: 'workflows.readState.storageTitle', repair: 'retry', accessibilitySemantics: 'alert' },
    placement_requires_session_machine: { repair: 'none', accessibilitySemantics: 'alert' },
    placement_cannot_read_private_session_preset: { repair: 'none', accessibilitySemantics: 'alert' },
    placement_cannot_use_provider: { repair: 'none', accessibilitySemantics: 'alert' },
    placement_cannot_open_setup_secrets: { repair: 'none', accessibilitySemantics: 'alert' },
    placement_cannot_install_setup_apps: { repair: 'none', accessibilitySemantics: 'alert' },
    source_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    automation_rearm_required: { repair: 'retry', accessibilitySemantics: 'alert' },
    automation_controller_online_required: { repair: 'retry', accessibilitySemantics: 'alert' },
    automation_not_turned_off: { repair: 'retry', accessibilitySemantics: 'alert' },
    automation_broker_changed: { repair: 'none', accessibilitySemantics: 'alert' },
    automation_broker_unavailable: { repair: 'retry', accessibilitySemantics: 'alert' },
    automation_broker_not_set_up: { repair: 'none', accessibilitySemantics: 'alert' },
    placement_preset_managed_by_other_member: { repair: 'none', accessibilitySemantics: 'alert' },
    home_not_guest_reachable: { repair: 'none', accessibilitySemantics: 'alert' },
    automation_hosted_escrow_not_enabled: { repair: 'none', accessibilitySemantics: 'alert' },
    automation_hosted_escrow_unavailable: { repair: 'retry', accessibilitySemantics: 'alert' },
    automation_hosted_escrow_not_supported: { repair: 'none', accessibilitySemantics: 'alert' },
    hosted_sql_concurrency_unavailable: { repair: 'none', accessibilitySemantics: 'alert' },
    legacy_conversion_unsupported: { repair: 'none', accessibilitySemantics: 'alert' },
    native_goal_owner: { repair: 'none', accessibilitySemantics: 'alert' },
    session_already_started: { repair: 'none', accessibilitySemantics: 'alert' },
    bot_paused: { repair: 'none', accessibilitySemantics: 'alert' },
    pull_request_link_required: { repair: 'none', accessibilitySemantics: 'alert' },
    present_user_required: { repair: 'none', accessibilitySemantics: 'alert' },
} as const satisfies Readonly<Record<WorkflowOperationErrorCodeV1, Omit<WorkflowProblemShape, 'messageKey'>>>;

function workflowProblemShape(code: WorkflowOperationErrorCodeV1): WorkflowProblemShape {
    return { ...WORKFLOW_PROBLEM_SHAPES[code], messageKey: WORKFLOW_OPERATION_PROBLEM_COPY_V1[code].key };
}

const UNAVAILABLE_TARGET = workflowProblemShape('target_unavailable');

const WORKFLOW_CONTENT_REASON_KEYS = {
    history_not_readable: 'workflows.readState.historyBody',
    invalid_header: 'workflows.contentReasons.invalidHeader',
    revision_mismatch: 'workflows.contentReasons.revisionMismatch',
    missing_body: 'workflows.contentReasons.missingBody',
    invalid_body: 'workflows.contentReasons.invalidBody',
    not_found: 'workflows.contentReasons.notFound',
} as const satisfies Readonly<Record<WorkflowDefinitionContentUnavailableReasonV1, TranslationKeyNoParams>>;

const WORKFLOW_TARGET_REASON_SHAPES = {
    // Host diagnostics refine the formerly bare target refusal. Retain its
    // existing presentation while keeping the finite consumer exhaustive.
    requester_projection_unavailable: UNAVAILABLE_TARGET,
    agent_start_context_unavailable: UNAVAILABLE_TARGET,
    caller_session_unavailable: UNAVAILABLE_TARGET,
    caller_run_unavailable: UNAVAILABLE_TARGET,
    caller_witness_invalid: UNAVAILABLE_TARGET,
    caller_depth_unavailable: UNAVAILABLE_TARGET,
    caller_machine_unavailable: UNAVAILABLE_TARGET,
    caller_workspace_unavailable: UNAVAILABLE_TARGET,
    caller_agent_unavailable: UNAVAILABLE_TARGET,
    caller_permission_unavailable: UNAVAILABLE_TARGET,
    role_source_incomplete: UNAVAILABLE_TARGET,
    role_overrides_unavailable: UNAVAILABLE_TARGET,
    spawn_policy_invalid: UNAVAILABLE_TARGET,
    materialization_owner_unavailable: { messageKey: 'workflows.problem.preExecution.materializationUnavailable', repair: 'retry' },
    run_admission_unavailable: UNAVAILABLE_TARGET,
    target_binding_mismatch: UNAVAILABLE_TARGET,
    publisher_machine_unavailable: UNAVAILABLE_TARGET,
    requester_runtime_unavailable: UNAVAILABLE_TARGET,
    credentialed_factory_failed: UNAVAILABLE_TARGET,
    profile_unavailable: { messageKey: 'workflows.problem.preExecution.profileUnavailable', repair: 'none' },
    engine_unavailable: { messageKey: 'workflows.problem.preExecution.engineUnavailable', repair: 'none' },
    machine_check_failed: { messageKey: 'workflows.problem.preExecution.machineCheckFailed', repair: 'retry' },
    agent_probe_failed: { messageKey: 'workflows.problem.preExecution.agentProbeFailed', repair: 'retry' },
    agent_not_installed: { messageKey: 'machineAgents.notInstalled', repair: 'none' },
    platform_unsupported: { messageKey: 'machineAgents.unsupportedOs', repair: 'none' },
    dependency_not_installed: { messageKey: 'machineAgents.blockSetUpToStart', repair: 'none' },
    session_unavailable: { messageKey: 'workflows.problem.conversationChecks.session_unavailable', repair: 'none' },
    action_unavailable: { messageKey: 'workflows.problem.preExecution.actionUnavailable', repair: 'none' },
    selection_unavailable: { messageKey: 'workflows.problem.preExecution.selectionUnavailable', repair: 'none' },
    session_creation_unavailable: { messageKey: 'workflows.problem.preExecution.sessionCreationUnavailable', repair: 'none' },
    detached_execution_unavailable: { messageKey: 'workflows.problem.preExecution.detachedExecutionUnavailable', repair: 'none' },
    workspace_unavailable: { messageKey: 'workflows.problem.workspaceUnavailable', repair: 'none' },
    team_key_own_start_only: { messageKey: 'session.startFailure.teamCredentialBinding.ownStartRequired', repair: 'none' },
} as const satisfies Readonly<Record<WorkflowTargetUnavailableReasonV1, Pick<WorkflowProblemShape, 'messageKey' | 'repair'>>>;

export function formatWorkflowDefinitionContentUnavailableReason(reason: WorkflowDefinitionContentUnavailableReasonV1): string {
    return t(WORKFLOW_CONTENT_REASON_KEYS[reason]);
}

type WorkflowDefinitionLibraryTitleSource = Readonly<{
    metadata: WorkflowDefinitionMetadataV1 | null;
    definitionId?: string;
    contentUnavailableReason?: WorkflowDefinitionContentUnavailableReasonV1;
}>;

/** The title admitted from the header, if one could be read. */
export function readWorkflowDefinitionLibraryTitle(definition: WorkflowDefinitionLibraryTitleSource): string | null {
    if (definition.contentUnavailableReason === 'history_not_readable'
        && (!definition.metadata || definition.metadata.title === definition.definitionId)) {
        return null;
    }
    return definition.metadata?.title ?? null;
}

export function formatWorkflowDefinitionLibraryTitle(definition: WorkflowDefinitionLibraryTitleSource): string {
    return readWorkflowDefinitionLibraryTitle(definition) ?? t(definition.contentUnavailableReason === 'history_not_readable'
        ? 'workflows.readState.historyTitle' : 'common.unavailable');
}

function repairLabelFor(repair: WorkflowProblemRepair): string | null {
    if (repair === 'retry') return t('workflows.retry');
    if (repair === 'refresh') return t('common.refresh');
    if (repair === 'settings') return t('workflows.readState.openSettings');
    if (repair === 'agent_setup') return t('machineAgents.setUp');
    return null;
}

function present(
    code: WorkflowOperationErrorCodeV1 | null,
    shape: WorkflowProblemShape,
): WorkflowProblemPresentation {
    return {
        code,
        title: shape.titleKey ? t(shape.titleKey) : code === 'content_unavailable' ? t('common.unavailable') : shape.accessibilitySemantics === 'status'
            ? t('workflows.problem.waitingTitle')
            : t('workflows.problem.title'),
        message: t(shape.messageKey),
        repair: shape.repair,
        repairLabel: repairLabelFor(shape.repair),
        accessibilitySemantics: shape.accessibilitySemantics,
    };
}

const GENERIC_SHAPE: WorkflowProblemShape = {
    messageKey: 'workflows.problem.generic',
    repair: 'retry',
    accessibilitySemantics: 'alert',
};

export function resolveWorkflowRepositoryCheckoutProblem(refusal: ManagedWorkspaceTargetRequired) {
    return { ...present(null, {
        messageKey: 'workflows.destination.repository.machineCheckoutRequired',
        repair: 'none', accessibilitySemantics: 'alert',
    }), code: refusal.kind };
}

/** Localize Workflow repairs and preserve shared Action refusals with their diagnostics. */
export function resolveWorkflowProblemPresentation(
    error: unknown,
    scope?: 'run' | 'start',
    target?: Readonly<{ machineName?: string | null }>,
): WorkflowProblemPresentation {
    if (error instanceof WorkflowActionError && error.rawCode === 'approval_rejected') {
        const details = error.rawDetails;
        const declinedByAccountId = details && typeof details === 'object'
            && 'decidingAccountId' in details && typeof details.decidingAccountId === 'string'
            ? details.decidingAccountId : undefined;
        return {
            ...present(null, { ...GENERIC_SHAPE, repair: 'none', accessibilitySemantics: 'status' }),
            message: formatApprovalDecisionFailureLabel(error.rawCode) ?? t('approvals.status.rejected'),
            declinedByAccountId,
        };
    }
    const problem = resolveWorkflowProblemCopy(error, scope);
    const actionFailure = error instanceof WorkflowActionError ? error.actionFailure : undefined;
    const refusedAtAuthorization = actionFailure?.failureCause?.phase === 'execution_authorization';
    if (problem.code === null && actionFailure && (refusedAtAuthorization || problem.repair === 'retry')) {
        const presented = presentActionExecutionFailure(actionFailure, problem.message, { closedCodesOnly: true });
        const refused = isActionTurnedOffErrorCode(actionFailure.errorCode)
            || describeActionExecutionPrerequisite(actionFailure.errorCode) !== null
            || refusedAtAuthorization;
        return {
            ...problem,
            message: presented.reason,
            technicalDetails: presented.technicalDetails,
            ...(refused ? { repair: 'none', repairLabel: null } as const : {}),
            ...(refusedAtAuthorization && actionFailure.errorCode === PQ_ACCOUNT_FOREIGN_MACHINE
                ? { startRecovery: 'choose_own_machine' } as const : {}),
        };
    }
    const authorization = error instanceof WorkflowActionError
        ? ExternalActionHttpErrorSchema.safeParse(error.rawDetails) : null;
    const authorizationPhase = authorization?.success && 'authorizationRefusal' in authorization.data
        ? authorization.data.authorizationRefusal : undefined;
    const technicalCode = problem.code ?? (authorizationPhase && authorization?.success
        ? 'code' in authorization.data ? authorization.data.code : authorization.data.error
        : error instanceof WorkflowActionError ? error.rawCode : null);
    if (technicalCode === null) return problem;
    const failure = error instanceof WorkflowActionError ? error.failure : null;
    const details = failure && 'details' in failure ? failure.details : null;
    const scheduleSharing = failure?.errorCode === 'invalid_input' && failure.details?.code === 'workflow_schedule_sharing_conflict'
        ? failure.details.scheduleSharing : undefined;
    const roleLeftOut = readRoleLeftOutV1(details);
    return { ...problem,
        ...(roleLeftOut ? { message: t(`workflows.problem.roleLeftOut.${roleLeftOut.reason}`, { role: roleLeftOut.name }) } : {}),
        ...(scheduleSharing === undefined ? {} : { message: t(`workflows.triggers.editor.scheduleSharing.${scheduleSharing}`) }),
        ...(authorizationPhase ? { message: t('session.startFailure.cause.permission_denied'),
            repair: 'none', repairLabel: null } as const : {}),
        ...(problem.code === 'target_unavailable' && target?.machineName
            ? { message: `${target.machineName}: ${problem.message}` } : {}),
        technicalDetails: [
        { key: 'code', label: t('workflows.run.technical.failureCode'), value: technicalCode },
        ...(error instanceof WorkflowActionError && error.requestId ? [{ key: 'requestId',
            label: t('approvals.failureTechnicalLabels.requestId'), value: error.requestId }] : []),
        ...(authorizationPhase ? [{ key: 'authorization-phase',
            label: t('approvals.failureTechnicalLabels.causePhase'), value: authorizationPhase }] : []),
        ...(details && 'reason' in details && typeof details.reason === 'string'
            ? [{ key: 'reason', label: t('workflows.run.technical.failureCause'), value: details.reason }] : []),
    ] };
}

export function isHostedWorkflowLoginIneligible(code: string | null): boolean {
    return code === 'hosted_worker_use_not_allowed' || code === 'secret_requires_home_managed_storage'
        || code === 'external_secret_unsupported';
}

function resolveWorkflowProblemCopy(
    error: unknown,
    /**
     * `run`: a control on a Run (Stop, Pause, a hold's answer). A Run has no local work to keep, so a
     * revision conflict there says the Run moved on rather than the editor's reassurance.
     * `start`: a Run its computer should have started later, for which the Workflow changed meanwhile.
     */
    scope?: 'run' | 'start',
): WorkflowProblemPresentation {
    if (isDemoUnavailable(error)) return {
        code: DEMO_UNAVAILABLE, title: t('common.demo.notInDemo'), message: t('common.demo.notInDemoReason'),
        repair: 'none', repairLabel: null, accessibilitySemantics: 'status',
    };
    const code = error instanceof WorkflowActionError && isWorkflowOperationErrorCode(error.code) ? error.code : null;
    if (
        isAutomationApiErrorCode(error, 'automation_resource_consent_required')
        || (code === null && error instanceof WorkflowActionError && error.rawCode === 'automation_resource_consent_required')
    ) {
        return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.problem.automationResourceConsentRequired', repair: 'none',
        });
    }
    if (error instanceof Error && 'code' in error && error.code === 'trigger_project_required') return present(null, {
        ...GENERIC_SHAPE, messageKey: 'projects.noneOpenDescription', repair: 'none',
    });
    if (code === null && error instanceof WorkflowActionError) {
        if (error.rawCode === 'mcp_sign_in_required') return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.problem.mcpWebhookSignInRequired', repair: 'none',
        });
        if (error.rawCode === 'broker_signer_unavailable') return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.bi.hostedBrokerSignerUnavailable', repair: 'none',
        });
        if (error.rawCode === 'broker_enrollment_invalid' || error.rawCode === 'broker_scope_mismatch') return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.bi.hostedBrokerPackageInvalid', repair: 'none',
        });
        if (error.rawCode === 'hosted_data_view_schedule_start_past') return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.bi.hostedScheduleStartPast', repair: 'none',
        });
        if (error.rawCode === 'data_view_create_again') return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.bi.hostedResultCreateAgain', repair: 'none',
        });
        if (error.rawCode === 'data_view_needs_new_view') return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.bi.hostedResultNeedsNewView', repair: 'none',
        });
        if (error.rawCode === 'data_view_rearm_required') return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.bi.hostedResultNeedsRearm', repair: 'none',
        });
        if (isHostedWorkflowLoginIneligible(error.rawCode)) return present(null, {
            ...GENERIC_SHAPE, messageKey: 'workflows.triggers.hosted.cloudReadableLogin', repair: 'none',
        });
        const discussionCode = DiscussionErrorCodeV1Schema.safeParse(error.rawCode);
        if (discussionCode.success) {
            const details = error.rawDetails;
            const label = discussionFailureLabel(discussionCode.data);
            const participant = details && typeof details === 'object' && 'participantLabel' in details
                && typeof details.participantLabel === 'string' ? details.participantLabel : null;
            return {
                ...present(null, { ...GENERIC_SHAPE, repair: 'none' }),
                message: participant === null ? label
                    : discussionCode.data === 'discussion_access_forbidden'
                        ? t('session.collaboration.discussion.invite.sessionRefused', { name: participant })
                        : `${participant} · ${label}`,
            };
        }
    }
    if (code === null && error instanceof WorkflowActionError && error.rawCode === 'preset_limit_reached') {
        const { run, serverId } = (error.rawDetails ?? {}) as WorkflowPresetBusyDetails;
        if (serverId) return { ...present(null, { ...GENERIC_SHAPE, repair: 'none' }),
            message: run ? t('workflows.destination.now.presetBusy', { run: run.title }) : t('workflows.destination.now.presetFull'),
            ...(run?.exists ? { machineLink: { label: t('workflows.destination.now.open'), target: { serverId, runId: run.id } } } : {}) };
    }
    if (code === null && error instanceof WorkflowActionError && error.rawCode === 'full_access_required'
        && (error.rawDetails as WorkflowComputerRefusalDetails | undefined)?.startsWithoutAccountKey)
        return { ...present(null, { ...GENERIC_SHAPE, repair: 'none' }), message: t('managedMachines.creation.fullAccessAfterCreation') };
    if (code === null && error instanceof WorkflowActionError && error.rawCode === 'creation_canceled')
        return { ...present(null, { ...GENERIC_SHAPE, repair: 'none', accessibilitySemantics: 'status' }), message: t('workflows.runState.cancelled') };
    const failure = error instanceof WorkflowActionError ? error.failure : null;
    if (failure?.errorCode === 'currentness_conflict' || failure?.errorCode === 'invalid_input' || failure?.errorCode === 'run_access_denied') {
        const copy = readWorkflowOperationProblemCopyV1(failure.errorCode, failure.details);
        if (copy.key !== WORKFLOW_OPERATION_PROBLEM_COPY_V1[failure.errorCode].key) {
            return present(code, { ...workflowProblemShape(failure.errorCode), messageKey: copy.key, repair: 'none' });
        }
    }
    const exactTurn = formatExactTurnAutomationError(error);
    if (exactTurn) return { ...present(code, workflowProblemShape('ineligible_state')), message: exactTurn.message };
    if (scope && code === 'currentness_conflict') {
        return present(code, { ...workflowProblemShape('currentness_conflict'),
            messageKey: scope === 'run' ? 'workflows.problem.runMovedOn' : 'workflows.problem.changedAfterStart' });
    }
    // Only a control on a Run waits for earlier work to stop; a save or a start just got no answer.
    if (scope !== 'run' && code === 'workflow_outcome_unresolved') {
        return present(code, { ...workflowProblemShape(code), messageKey: 'workflows.problem.unanswered' });
    }
    if (failure?.errorCode === 'workflow_conversation_unavailable' && failure.details) {
        return { ...present(code, workflowProblemShape('workflow_conversation_unavailable')),
            message: formatWorkflowConversationProblem(failure.details) };
    }
    if (failure?.errorCode === 'target_unavailable' && failure.details && 'reason' in failure.details
        && failure.details.reason !== undefined) {
        if (failure.details.reason === 'workspace_unavailable') {
            const workspaceProblem = describeWorkflowWorkspaceProblem(failure.details.errorCode, code);
            if (workspaceProblem) return workspaceProblem;
            if (failure.details.errorCode === 'agent_isolation_unavailable') return present(code, {
                ...workflowProblemShape('target_unavailable'), messageKey: 'errors.agentIsolationUnavailable', repair: 'none',
            });
        }
        return describeWorkflowTargetUnavailableProblem({ ...failure.details, reason: failure.details.reason });
    }
    if (failure?.errorCode === 'recipient_key_unavailable' && failure.details?.reason === 'plain_account') {
        return present(code, { ...workflowProblemShape('recipient_key_unavailable'), messageKey: 'workflows.problem.encryptedWorkflowPlainAccount' });
    }
    if (failure?.errorCode === 'content_unavailable' && failure.details !== undefined) {
        if (failure.details.reason === 'not_found') {
            return { ...present(code, { ...workflowProblemShape('content_unavailable'),
                messageKey: WORKFLOW_CONTENT_REASON_KEYS.not_found }), missingDefinition: true };
        }
        if (failure.details.reason === 'account_role_overrides_unavailable') {
            return present(code, { ...workflowProblemShape('content_unavailable'),
                titleKey: 'workflows.problem.accountRolesUnavailableTitle',
                messageKey: 'workflows.problem.accountRolesUnavailable', repair: 'retry' });
        }
        if (failure.details.reason === 'ended_before_start') {
            // Nothing is private here: the Run ended before it stored anything, and it says how.
            const { state, errorCode } = failure.details;
            const ended = present(code, { ...workflowProblemShape('content_unavailable'),
                titleKey: `workflows.runState.${state}`, messageKey: 'approvals.confidential.inputsNothingRan' });
            const cause = resolveWorkflowRunProblemPresentation({ state, errorCode });
            return cause ? { ...ended, message: cause.message } : ended;
        }
        return present(code, { ...workflowProblemShape('content_unavailable'),
            messageKey: WORKFLOW_CONTENT_REASON_KEYS[failure.details.reason] });
    }
    if (code === 'target_unavailable' && error instanceof WorkflowActionError) {
        const pool = MachinePoolResolveResultV1Schema.safeParse(error.rawDetails).data;
        if (pool?.kind === 'unavailable' && pool.reason !== 'managed_preset_unavailable') {
            return { ...describeWorkflowOperationProblem(code), message: describeMachinePoolUnavailable({ reason: pool.reason, code: pool.code }) };
        }
    }
    if (code === 'access_denied' && error instanceof WorkflowActionError) {
        const reason = resolveRequesterAccountMaterialCauseCopy(code, error.failureCause);
        if (reason) return { ...describeWorkflowOperationProblem(code), message: reason };
    }
    if (code !== null) return describeWorkflowOperationProblem(code);
    // A cloud computer that couldn't be made for the Run keeps its own reason.
    const creation = error instanceof WorkflowActionError && error.rawCode !== null
        ? describeMachinePoolRefusal(error.rawCode, error.rawDetails as WorkflowFullPoolDetails | undefined)
            ?? presentSessionStartupFailureCause(error.rawCode) ?? describeComputerNotReady(error.rawCode) : undefined;
    return { ...present(null, GENERIC_SHAPE), ...(creation ? { message: creation } : {}) };
}

/** Why the computer that a Run waited for could not be made ready, before the Run exists and on the Run itself. */
function describeComputerNotReady(code: string): string | undefined {
    return describeManagedCreationFailureCode({ code })
        ?? (code.startsWith('machine_setup_') ? t('workflows.problem.machineSetupFailed') : undefined);
}

/** The Pool's own answer, never the limit of a preset in it. */
function describeMachinePoolRefusal(code: string, details?: WorkflowFullPoolDetails): string | undefined {
    return code === 'pool_not_found' ? t('machinePools.poolNotFound')
        : code === 'maximum_reached' ? describeMachinePoolUnavailable({ reason: code, restrictedComputers: details?.restrictedComputers }) : undefined;
}

/** A known private-read reason from the metadata owner uses the same presentation as an Action failure. */
export function describeWorkflowOperationProblem(code: WorkflowOperationErrorCodeV1): WorkflowProblemPresentation {
    const problem = present(code, workflowProblemShape(code));
    if (code !== 'requester_account_material_unavailable') return problem;
    const message = resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, problem.message);
    return { ...problem, message: message ?? problem.message };
}

export function describeWorkflowTargetUnavailableProblem(diagnostic?: Readonly<{
    reason: WorkflowTargetUnavailableReasonV1;
    platformReason?: 'os' | 'arch';
    agentId?: string;
    roleId?: string;
}> & RoleEngineUnavailableDisplayV1): WorkflowProblemPresentation {
    const reason = diagnostic?.reason;
    const presentation = present('target_unavailable', { ...UNAVAILABLE_TARGET,
        ...(reason === undefined ? {} : WORKFLOW_TARGET_REASON_SHAPES[reason]),
        ...(reason === 'platform_unsupported' && diagnostic?.platformReason === 'arch'
            ? { messageKey: 'machineAgents.unsupportedArch' } : {}) });
    if (reason === 'agent_not_installed' && diagnostic?.agentId) return { ...presentation, missingAgentId: diagnostic.agentId };
    if (reason !== 'engine_unavailable' || !diagnostic?.roleName) return presentation;
    const roleName = roleDisplayName({ roleId: diagnostic.roleId ?? '', name: diagnostic.roleName });
    const installed = diagnostic.installedAgents;
    const inventory = installed === undefined ? t('workflows.problem.preExecution.machineCheckFailed')
        : `${t('machineDetailPage.toolsTab.installed')} · ${installed.join(', ') || t('common.none')}`;
    return { ...presentation, message: `${roleName} · ${t('workflows.issue.chooseWorkflowAgent')}\n${inventory}` };
}

/** Names a missing Agent and the computer it is missing on; a person who manages that computer can set it up there. */
export function nameMissingAgentProblem<T extends WorkflowProblemPresentation | null>(problem: T,
    machine: Readonly<{ name: string | null; canManage: boolean }>): T {
    if (!problem?.missingAgentId) return problem;
    const agent = resolveAgentCatalogTitle(problem.missingAgentId);
    const repair = machine.canManage ? 'agent_setup' : 'none';
    return { ...problem, repair, repairLabel: repairLabelFor(repair),
        message: machine.name ? t('machineAgents.blockNotInstalled', { agent, machine: machine.name })
            : `${agent} · ${t('machineAgents.notInstalled')}` };
}

const WORKFLOW_WORKSPACE_PROBLEM_KEYS = {
    workspace_unavailable: 'workflows.problem.workspaceUnavailable',
    workspace_conflict: 'workflows.problem.workspaceConflict',
    committed_revision_unavailable: 'workflows.problem.committedRevisionUnavailable',
} as const;

/** Why a folder or commit can't be used, for a refused Start, a failed Run and its failed step. */
export function describeWorkflowWorkspaceProblem(
    reason: string | undefined, code: WorkflowOperationErrorCodeV1 | null = 'target_unavailable',
): WorkflowProblemPresentation | null {
    if (reason === undefined || !Object.hasOwn(WORKFLOW_WORKSPACE_PROBLEM_KEYS, reason)) return null;
    return present(code, { ...workflowProblemShape('target_unavailable'), repair: 'none',
        messageKey: WORKFLOW_WORKSPACE_PROBLEM_KEYS[reason as keyof typeof WORKFLOW_WORKSPACE_PROBLEM_KEYS] });
}

const GENERIC_RUN_FAILURE: WorkflowProblemShape = {
    messageKey: 'errors.operationFailed', repair: 'none', accessibilitySemantics: 'alert',
};

/** A Run can fail before it has an invocation that could carry its cause. */
export function resolveWorkflowRunProblemPresentation(
    run: Pick<WorkflowRunSummaryV1, 'state' | 'errorCode'>,
): WorkflowProblemPresentation | null {
    const code = run.errorCode ?? null;
    if (run.state === 'missed') return present(null, {
        messageKey: code === 'machine_offline' ? 'workflows.triggers.once.missedOffline'
            : code === 'machine_presence_at_due_unavailable' ? 'workflows.triggers.once.missedUnavailable'
                : 'workflows.triggers.once.missed',
        repair: 'none', accessibilitySemantics: 'status',
    });
    if (code === null || (run.state !== 'failed' && run.state !== 'interrupted' && run.state !== 'dispatch_failed')) return null;
    return describeKnownWorkflowRunFailure(code) ?? present(null, GENERIC_RUN_FAILURE);
}

/** Why the account, Provider connection or key a step uses stopped it, by its name; for a missing Allow, also where the person gives it. */
export function describeWorkflowStepSignInRefusal(code: string, recordedMessage: string | undefined): string | null {
    const name = readWorkflowStepRefusedNameV1(recordedMessage);
    if (name === null) return null;
    if (code === 'hosted_worker_use_not_allowed') return t('workflows.problem.scheduledSignInNotAllowed', { name });
    const cause = code === 'placement_cannot_use_provider' ? describeWorkflowOperationProblem(code).message : presentSessionStartupFailureCause(code);
    return cause ? `${name}: ${cause}` : null;
}

/** Worker replies can carry either a known Run cause or ordinary result text. */
export function describeKnownWorkflowRunFailure(code: string, recordedMessage?: string): WorkflowProblemPresentation | null {
    const otherPersonRefusal = readOtherPersonRefusalForViewV1(recordedMessage);
    if (otherPersonRefusal) return { ...present(null, GENERIC_RUN_FAILURE), message: otherPersonRefusal };
    const signInRefusal = describeWorkflowStepSignInRefusal(code, recordedMessage);
    if (signInRefusal) return { ...present(null, GENERIC_RUN_FAILURE), message: signInRefusal };
    const workspaceProblem = describeWorkflowWorkspaceProblem(code);
    if (workspaceProblem) return workspaceProblem;
    if (code === 'plugin_action_execution_placement_unavailable') {
        return describeWorkflowTargetUnavailableProblem({ reason: 'action_unavailable' });
    }
    if (isWorkflowOperationErrorCode(code)) return describeWorkflowOperationProblem(code);
    if (code === WORKFLOW_RUN_REQUESTER_MACHINE_ACCESS_REDUCED_V1) return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.problem.requesterMachineAccessReduced',
    });
    if (code === 'credential_scope_denied') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.recovery.starterAccessEnded',
    });
    if (code === 'invalid_template') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'automations.detail.runDetail.invalidTemplate',
    });
    if (code === 'connected_service_run_materialization_blocked') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.problem.preExecution.connectedAccountPreparationBlocked',
    });
    if (code === 'automation_resource_consent_required') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.problem.automationResourceConsentRequired',
    });
    if (code === 'offline_delivery_requires_home_custody') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.problem.scheduledDeliveryStopped',
    });
    if (code === 'hosted_worker_use_not_allowed' || code === 'secret_requires_home_managed_storage'
        || code === 'binding_not_found') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.problem.scheduledKeyNotAllowed',
    });
    // Also raised by a computer that holds the key, when one item can't be opened.
    if (code === 'artifact_encryption_material_unavailable' || code === 'encryption_material_unavailable') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.problem.encryptedContentUnavailable',
    });
    if (code === 'machine_access_withdrawn' satisfies SessionLifecycleStateReason) return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'session.machineNoLongerAvailable',
    });
    if (code === 'session_reply_timeout') return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'workflows.problem.sessionReplyTimedOut',
    });
    if (code === SAVED_CONTENT_AUTHORSHIP_REQUIRED) return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'errors.workflowAuthorshipRequired',
    });
    if (code === WORKFLOW_TRIGGER_TARGET_SAVE_REQUIRED_V1) return present(null, {
        ...GENERIC_RUN_FAILURE, messageKey: 'errors.workflowTriggerTargetSaveRequired',
    });
    const cause = describeMachinePoolRefusal(code) ?? presentSessionStartupFailureCause(code) ?? describeActionExecutionPrerequisite(code)?.message
        ?? describeComputerNotReady(code);
    return cause ? { ...present(null, GENERIC_RUN_FAILURE), message: cause } : null;
}

/**
 * A failed step's reason for a surface that shows only the step's result (a Design panel's variant): the Action's own
 * reading first, then what stopped its Agent. Session causes belong here, never in the shared Action failure owner.
 */
export function presentWorkflowStepFailure(failure: PluginUiActionFailureV1): PluginUiActionFailurePresentationV1 {
    const runFallback = failure.errorCode === SAVED_CONTENT_AUTHORSHIP_REQUIRED
        ? undefined : describeKnownWorkflowRunFailure(failure.errorCode, failure.error)?.message;
    return presentActionExecutionFailure(failure, runFallback);
}

/**
 * Why a missed Run was missed, without restating that it was missed or what to do: for a surface whose heading
 * already says "Missed on …" and states its own instruction (a spent one-time trigger's History, R12 M12).
 */
export function formatWorkflowRunMissedCause(run: Pick<WorkflowRunSummaryV1, 'state' | 'errorCode'>): string | null {
    if (run.state !== 'missed') return null;
    return run.errorCode === 'machine_offline' ? t('workflows.triggers.once.missedCauseOffline')
        : run.errorCode === 'machine_presence_at_due_unavailable' ? t('workflows.triggers.once.missedCauseUnavailable') : null;
}

/** The same typed refusal is shown for an Action and a persisted invocation failure. */
export function formatWorkflowConversationProblem(details: WorkflowConversationUnavailableDetailsV1): string {
    return t(`workflows.problem.conversationChecks.${details.reason}`);
}

/** Convenience for the surfaces that show one sentence rather than a state card. */
export function formatWorkflowProblemMessage(error: unknown, scope?: 'start'): string {
    return resolveWorkflowProblemPresentation(error, scope).message;
}

/**
 * The Workflow capability is not available on this server.
 *
 * This is not a failed read, and the load-failure copy the gate borrowed both
 * misdescribed it and invited a retry that could never succeed.
 */
export function resolveWorkflowsUnavailablePresentation(): WorkflowProblemPresentation {
    return {
        code: null,
        title: t('workflows.unavailable.title'),
        message: t('workflows.unavailable.body'),
        repair: 'none',
        repairLabel: null,
        accessibilitySemantics: 'status',
    };
}

/** Present the closed reply refusal without reclassifying its recovery eligibility. */
export function describeWorkflowReplyHandoffProblem(code: string | null): string | null {
    const refusal = AutomationReplyHandoffBlockedCodeV1Schema.safeParse(code);
    if (!refusal.success) return null;
    switch (refusal.data) {
        case 'history_not_readable':
        case 'encryption_setup_required':
        case 'waiting_for_keys':
            return describeWorkflowOperationProblem(refusal.data).message;
        case 'actionUnavailable':
            return t('pluginRuntime.actionUnavailable');
        case 'actionExecutionFailed':
        case 'retryExhausted':
            return t('pluginRuntime.actionFailed');
        case 'targetMismatch':
            return t('pluginRuntime.actionStale');
        case 'targetUnavailable':
            return describeWorkflowOperationProblem('target_unavailable').message;
        case 'invalidRequest':
        case 'invalidCustodyRequest':
            return t('pluginRuntime.invalidParameters');
        case 'unauthorizedCaller':
            return t('session.startFailure.cause.permission_denied');
        case 'contractIncompatible':
        case 'contractInvalid':
            return t('automations.detail.runMeta.replyHandoffUnrecoverableTitle');
        case 'immutableHandoffInvalid':
        case 'materialUnavailable':
        case 'payloadInvalid':
        case 'contentInvalid':
        case 'modeMismatch':
        case 'bindingMismatch':
        case 'legacyUnsupported':
            return t('workflows.contentUnavailable');
    }
}
