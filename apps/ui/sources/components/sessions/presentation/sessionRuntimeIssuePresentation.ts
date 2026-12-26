import { formatResetAtTime } from '@/utils/time/formatResetAtTime';
import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED } from '@happier-dev/protocol/account/encryptionMode';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { MachineTargetNotCurrentReasonV1Schema } from '@happier-dev/protocol/machines/machineTargetNotCurrentReasonV1';
import { SPAWN_SESSION_ERROR_CODES, type SpawnSessionErrorDetail } from '@happier-dev/protocol/spawnSession';
import {
    CONNECTED_SERVICE_BINDING_UNSUPPORTED,
    AGENT_STARTUP_FAILURE_PREVIEWS,
    SESSION_WORKSPACE_FAILURE_PREVIEWS,
    type SessionWorkspaceFailureCodeV1,
    readAgentStartupFailureCode,
    readRequesterSessionRuntimeRefusalCode,
    readSessionRuntimeIssueNativeAuthAgentId,
    readSessionPreparationFailureCode,
    isAgentIsolationLaunchMaterialFailureCode,
    type SessionRuntimeIssueV1,
} from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { INPUT_STOPPED_BEFORE_READ } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { SESSION_HOST_LOST_TURN_ISSUE_CODE } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import {
    ProviderBrokerAdmissionFailureCodeV1Schema,
    type ProviderBrokerAdmissionFailureCodeV1,
} from '@happier-dev/protocol/providers/brokerRouteGrantV1';

import { formatReasoningEffortTierLabel, REASONING_EFFORT_NOT_ALLOWED } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import { readVisitorFailureCode, VISITOR_FAILURE_COPY } from './visitorRuntimeIssue';
import { presentSessionAgentAuthRequired } from './sessionAgentAuthRequiredPresentation';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
import { t, type TranslationKey } from '@/text';
import type { TranslationKeyNoParams } from '@/text/i18n';
import { KEEP_ENCRYPTION_KEYS_COMMAND } from '@/sync/domains/machines/machineDaemonRpcErrors';
import { describeManagedAcquisitionRefusal } from '@/sync/ops/actions/managedAcquisitionFailureCopy';
import { teamCredentialReconnectPresentation, teamCredentialShareRefusalForMember } from '@/components/settings/teams/credentials/sourceHealthPresentation';
import { resourceStateLabel } from '@/components/settings/teams/credentials/readinessPresentation';
import { formatMoment } from '@/utils/datetime/formatMoment';
import { nowServerMs } from '@/sync/runtime/time';
import { createProviderErrorV1, ProviderErrorCodeV1Schema, type ProviderErrorCodeV1 } from '@happier-dev/protocol/providers/errors';
import type { PendingActivationFailureDetailsV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { describeAgentReadinessCause } from '@/components/sessions/model/sessionReadinessPresentation';
import { readSessionModelTransitionFailureStatus, type SessionModelTransitionFailureStatusV1 } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';
import { EXECUTION_RUN_OWN_AGENT_UNAVAILABLE, EXECUTION_RUN_TOOL_REFUSED, ExecutionRunErrorSchema, type ExecutionRunError } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { readHappierActionToolPayload } from '@happier-dev/protocol/actions/happierActionToolResult';
import type { SessionProviderBindingMetadataV1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { SessionTeamCredentialBindingMutationRejectionV1Schema, type SessionTeamCredentialBindingRejectionV1 } from '@happier-dev/protocol/teams/credentials/sessionBindingV1';
import { readTeamCredentialRefusalCodeV1 } from '@happier-dev/protocol/teams/credentials/sessionBindingRejectionV1';
import { presentProviderConnectionIdentity } from '@/providers/connection/presentation';
import type { ProviderConnectionReviewRecovery } from '@/providers/connection/recovery';

/** Closed spawn refusals retain the same availability vocabulary as the Machine inventory. */
export function readSessionAgentAvailabilityFailure(code: unknown): 'needsSignIn' | 'notInstalled' | null {
    if (code === SPAWN_SESSION_ERROR_CODES.AGENT_SIGNED_OUT) return 'needsSignIn';
    if (code === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING) return 'notInstalled';
    return null;
}

function resolveSessionConnectedServiceAuthSwitchErrorMessageKey(
    errorCode: string | undefined,
): TranslationKey {
    switch (errorCode) {
        case 'provider_state_sharing_required':
            return 'connectedServices.authSwitch.errors.providerStateSharingRequired';
        case 'group_generation_conflict':
            return 'connectedServices.authSwitch.errors.groupGenerationConflict';
        case 'not_group_selection':
            return 'connectedServices.authSwitch.errors.notGroupSelection';
        case 'connected_service_required':
            return 'connectedServices.authSwitch.errors.connectedServiceRequired';
        case 'profile_action_required':
            return 'connectedServices.authSwitch.errors.profileActionRequired';
        case 'provider_state_sharing_unavailable':
            return 'connectedServices.authSwitch.errors.providerStateSharingUnavailable';
        case 'profile_disconnected':
            return 'connectedServices.authSwitch.errors.profileDisconnected';
        case 'profile_missing':
            return 'connectedServices.authSwitch.errors.profileMissing';
        case 'group_missing':
            return 'connectedServices.authSwitch.errors.groupMissing';
        case 'metadata_update_failed':
            return 'connectedServices.authSwitch.errors.metadataUpdateFailed';
        case 'restart_failed':
            return 'connectedServices.authSwitch.errors.restartFailed';
        case 'restart_disallowed_by_execution_policy':
            return 'connectedServices.authSwitch.errors.restartDisallowedByExecutionPolicy';
        case 'hot_apply_failed':
            return 'connectedServices.authSwitch.errors.hotApplyFailed';
        case 'provider_account_adoption_mismatch':
        case 'post_switch_verification_failed':
            return 'connectedServices.authSwitch.switchFailed';
        case 'agent_mismatch':
            return 'connectedServices.authSwitch.errors.agentMismatch';
        case 'session_not_found':
            return 'connectedServices.authSwitch.errors.sessionNotFound';
        case 'unsupported_service':
            return 'connectedServices.authSwitch.errors.unsupportedService';
        default:
            return 'connectedServices.authSwitch.switchFailed';
    }
}

export function presentSessionAuthSwitchFailure(errorCode: string | undefined): string {
    const messageKey = resolveSessionConnectedServiceAuthSwitchErrorMessageKey(errorCode);
    const message = messageKey === 'connectedServices.authSwitch.switchFailed'
        ? `${t(messageKey)}\n\n${t('connectedServices.diagnostics.body.default')}`
        : t(messageKey);
    return errorCode ? t('errors.errorWithCode', { message, code: errorCode }) : message;
}

function isTeamCredentialRefusal(code: string): code is ProviderBrokerAdmissionFailureCodeV1 {
    return ProviderBrokerAdmissionFailureCodeV1Schema.safeParse(code).success;
}

/** Manual startup repair shared by Run failures, Session creation, and Session wake/open. */
export function presentSessionStartupFailureRecovery(codes: readonly unknown[]): Readonly<{
    cause: string;
    repairGuidance: string;
    message: string;
    recovery: 'machine_runtime_reload';
}> | null {
    if (!codes.includes('SOURCE_RUNTIME_RELOAD_REQUIRED')) return null;
    const cause = t('session.startFailure.cause.SOURCE_RUNTIME_RELOAD_REQUIRED');
    const repairGuidance = t('workflows.recovery.reloadSourceRuntime');
    return { cause, repairGuidance, message: `${cause}\n\n${repairGuidance}`, recovery: 'machine_runtime_reload' as const };
}

export function presentProjectRequesterSignInFailure(
    code: unknown,
    cause?: SessionRuntimeIssueV1['failureCause'],
): string | null {
    const unavailable = 'project_requester_credentials_unavailable';
    return code === unavailable || cause?.providerErrorCode === unavailable || cause?.actionCause?.errorCode === unavailable
        ? t('terminalEmbedded.errors.projectRequesterCredentialsUnavailable') : null;
}

/**
 * The localized cause and recovery step for a closed startup-failure code, or null for any other code.
 * Protocol admits the code; the translation keys are named by it, so a code Protocol adds cannot be
 * presented until every locale has its copy. Broker reachability reuses the
 * credential owner's recovery; other broker refusals share the Team message.
 */
function resolveSessionStartupFailureCause(
    code: unknown,
    issue?: SessionRuntimeIssueV1,
    failureCause = issue?.failureCause,
): string | null {
    const requesterSignIn = presentProjectRequesterSignInFailure(code, failureCause);
    if (requesterSignIn) return requesterSignIn;
    const unavailableConversation = typeof code === 'string' ? presentUnreachableConversation(code) : null;
    if (unavailableConversation) return unavailableConversation.message;
    if (code === PAIRING_CONTENT_RELINK_REQUIRED) {
        return t('settingsAccount.encryptionMachineKeyUnavailable', { name: t('machine.thisMachineInSentence') });
    }
    if (code === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED) {
        return `${t('machineDetailPage.recovery.enrollmentRequired')}. ${t('machineDetailPage.recovery.enrollmentOwner', { command: KEEP_ENCRYPTION_KEYS_COMMAND })}`;
    }
    if (typeof code === 'string' && Object.hasOwn(SESSION_WORKSPACE_FAILURE_PREVIEWS, code)) {
        const workspaceCode = code as SessionWorkspaceFailureCodeV1;
        return `${t('session.startFailure.phase.workspace')}: ${t(`session.startFailure.cause.${workspaceCode}`)}`;
    }
    if (code === 'organization_policy_plugin_blocked') return t('organizationPolicy.pluginBlocked');
    if (code === 'plugin_account_census_failed') {
        return `${t('settingsProviders.status.sourceUnavailable')}. ${t('errors.tryAgain')}.`;
    }
    if (code === 'cloud_account_required') return t('session.startFailure.cloudAccountRequired', { connect: t('settings.connectAccount') });
    if (code === 'context_source_unavailable') return t('session.startFailure.cause.context_source_unavailable');
    // The account a member picked for a start on another person's Machine (the export owner's refusals).
    if (code === 'connected_account_not_lendable' || code === 'access_only_expired' || code === 'access_only_expiry_unavailable') {
        return t(`session.startFailure.cause.${code}`);
    }
    if (code === 'github_account_access_required') return t('projects.open.githubAccountNeeded');
    if (code === 'database_transaction_timeout') return t('session.startFailure.cause.database_transaction_timeout');
    // The Home refused the create request itself, so no Agent ran. The code stays for Details.
    if (code === 'home_refused_session_request') return t('session.startFailure.cause.home_refused_session_request');
    if (code === 'agent_startup_model_reconciliation_failed'
        && failureCause?.failureReason === 'model_selection_required') return t('session.startFailure.modelSelectionRequired');
    const agentAvailability = readSessionAgentAvailabilityFailure(code);
    if (agentAvailability) return describeAgentReadinessCause({
        title: t('newSession.wizardSection.agent'), state: agentAvailability,
    });
    if (code === 'codex_refresh_free_auth_unsupported') {
        if (issue?.failureCause?.reason === 'refresh_bridge_unavailable') {
            return t('session.startFailure.cause.codex_refresh_bridge_unavailable');
        }
        if (issue?.failureCause?.reason === 'experimental_api_unavailable') {
            return t('session.startFailure.cause.codex_experimental_api_unavailable');
        }
    }
    if ((issue?.teamCredential?.reasonCode ?? failureCause?.code ?? code) === 'team_credential_usage_limit') {
        return t('teams.credentials.limits.reached');
    }
    const reconnect = teamCredentialReconnectPresentation(code);
    if (reconnect) return reconnect.message;
    const shareRefusal = teamCredentialShareRefusalForMember(issue?.teamCredential?.reasonCode ?? code);
    if (shareRefusal) return shareRefusal;
    if (issue?.teamCredential?.reasonCode === 'access_removed') {
        return presentSessionTeamCredentialBindingRejection(issue.teamCredential.reasonCode);
    }
    if (needsProviderCredit(code, failureCause)) return t('session.runtimeFailure.providerCreditRequired');
    if (code === 'update_required') return resourceStateLabel('update_required');
    if (code === 'ACP_CATALOG_UNAVAILABLE') return t('settings.acpCatalogUnavailable');
    if (code === 'machine_target_not_current') return t('session.startFailure.cause.admission_unavailable');
    // #890: the Agent on the controller needs workspace tools its adapter lacks; the person runs it in the workspace.
    if (code === 'controller_workspace_agent_unavailable') return t('session.startFailure.cause.controller_workspace_agent_unavailable');
    // The Run's target Machine refused it before any agent work: name that in words; the code stays for Details.
    if (code === 'execution_run_target_unavailable' || code === 'execution_run_protocol_unsupported') {
        return t(`session.startFailure.cause.${code}`);
    }
    // The Session's own process couldn't prepare the Run; stopping the Session and starting it again replaces that process.
    if (code === 'execution_run_contribution_snapshot_unavailable') return t('session.startFailure.cause.execution_run_contribution_snapshot_unavailable');
    switch (code) {
        case 'execution_run_host_lost': return t('runs.runDetails.hostLost');
        case 'provider_inactivity_timeout': return t('runs.runDetails.agentInactive');
        case 'execution_run_budget_exceeded': return t('runs.runDetails.budgetExceeded');
        case 'execution_run_output_limit_exceeded': return t('runs.runDetails.outputLimitExceeded');
        case 'execution_run_provider_state_missing': return t('runs.runDetails.savedConversationMissing');
    }
    if (code === 'project_setup_step_failed') return t('projects.scripts.setup.failed');
    // The Agent answered, but the Run couldn't read a result from it; the code stays for Details.
    if (code === 'invalid_output') return t('session.startFailure.cause.invalid_output');
    if (code === EXECUTION_RUN_TOOL_REFUSED) return t('runs.runDetails.toolRefused');
    if (code === EXECUTION_RUN_OWN_AGENT_UNAVAILABLE) return t('runs.runDetails.ownAgentUnavailable', { agent: null });
    const startupRecovery = presentSessionStartupFailureRecovery([code]);
    if (startupRecovery) return startupRecovery.cause;
    // The Machine's own read of the Home went unanswered. With a cause, ECONNREFUSED can be the Agent's own server instead.
    if (code === 'server_unreachable' || (code === 'ECONNREFUSED' && !failureCause)
        || (code === 'preparation_pending' && failureCause?.code !== 'encryption-material-unavailable' && !failureCause?.preparationCause)) {
        return t('workflows.readState.storageBody');
    }
    if (code === SPAWN_SESSION_ERROR_CODES.SESSION_DIRECTORY_MISSING) return t('errors.workspaceFolderMissing');
    if (code === SPAWN_SESSION_ERROR_CODES.BACKEND_DISABLED) return t('session.startFailure.cause.backend_disabled');
    if (code === 'broker_unavailable') {
        if (failureCause?.actionCause?.errorCode === 'initiator_endpoint_missing') {
            return t('teams.credentials.errors.brokerInitiatorUnavailable');
        }
        // The Home just reached the broker, so it isn't away; the two computers found no way to each other.
        if (failureCause?.actionCause?.errorCode === 'machines_unreachable') return t('workspaceSync.error.machinesUnreachable');
        if (failureCause?.actionCause?.errorCode === 'machines_unreachable_no_relay') return t('workspaceSync.error.machinesUnreachableNoRelay');
        if (failureCause?.actionCause && 'nativeErrorReason' in failureCause.actionCause
            && failureCause.actionCause.nativeErrorReason === 'incompatible') {
            const presented = presentProviderError('provider_incompatible_with_agent');
            return `${t(presented.titleKey)}\n${t(presented.descriptionKey)}`;
        }
        return [
            t('teams.credentials.errors.brokerUnavailable'),
            t('teams.credentials.recovery.ownerHandoff'),
        ].join(' ');
    }
    if (failureCause?.providerErrorCode) {
        const bindingRejection = SessionTeamCredentialBindingMutationRejectionV1Schema.safeParse({
            code, reason: failureCause.providerErrorCode,
        });
        if (bindingRejection.success) return presentSessionTeamCredentialBindingRejection(bindingRejection.data.reason);
    }
    const teamRefusal = readTeamCredentialRefusalCodeV1(code);
    if (teamRefusal) return presentSessionTeamCredentialBindingRejection(teamRefusal);
    if (code === 'team_credential_provider_binding_unavailable') return t('session.startFailure.cause.teamCredential');
    const provider = ProviderErrorCodeV1Schema.safeParse(code);
    if (provider.success) {
        // The cause first (its title), then what to do: a one-line reader shows the cause.
        const presented = presentProviderError(createProviderErrorV1(provider.data,
            failureCause?.actionCause ? { failureCause: failureCause.actionCause } : {}));
        return `${t(presented.titleKey)}\n${t(presented.descriptionKey)}`;
    }
    const startup = readAgentStartupFailureCode(code);
    if (startup === 'role_policy_unenforceable') return t('errors.rolePolicyUnenforceable');
    if (startup === 'codex_continuation_unreachable') return t('workflows.problem.conversationUnavailable');
    if (startup) return t(`session.startFailure.cause.${startup}`);
    const requester = readRequesterSessionRuntimeRefusalCode(code);
    if (requester) return t(`session.startFailure.cause.${requester}`);
    const managedRefusal = typeof code === 'string' ? describeManagedAcquisitionRefusal(code) : null;
    if (managedRefusal) return managedRefusal;
    const preparation = readSessionPreparationFailureCode(code);
    // Native vendor codes retain their producer's typed cause without implying Agent sign-in.
    if (!preparation) return failureCause?.failureReason === 'authentication_required'
        ? t('errors.authenticationFailed') : null;
    if (preparation === 'no_eligible_member' || preparation === 'no_eligible_group_member') {
        return t('connectedServices.diagnostics.body.no_eligible_group_member');
    }
    if (preparation === 'agent_isolation_unavailable' || preparation === 'filesystem_identity_custody_unavailable'
        || isAgentIsolationLaunchMaterialFailureCode(preparation)) {
        return t('errors.agentIsolationUnavailable');
    }
    if (preparation === REASONING_EFFORT_NOT_ALLOWED) {
        const actionCause = failureCause?.actionCause;
        const effort = actionCause && 'reasoningEffort' in actionCause ? actionCause.reasoningEffort : undefined;
        return effort ? t('session.startFailure.teamReasoningEffortRefused', {
            allowed: effort.allowedValues.map(formatReasoningEffortTierLabel).join(', '),
            runnable: effort.runnableValues.map(formatReasoningEffortTierLabel).join(', ') || t('common.none'),
        }) : t('session.startFailure.cause.teamCredential');
    }
    return isTeamCredentialRefusal(preparation)
        ? t('session.startFailure.cause.teamCredential')
        : t(`session.startFailure.cause.${preparation}`);
}

/**
 * The one sentence for a refused Team credential binding, read by a refused Session start and a refused Fork. The
 * reasons the startup-cause presenter already says keep its words; every other reason of the closed set names its
 * own key, so a reason Protocol adds fails the type check until it has a sentence.
 */
export function presentSessionTeamCredentialBindingRejection(reason: SessionTeamCredentialBindingRejectionV1): string {
    switch (reason) {
        case 'connected_service_credential_reconnect_required':
        case 'broker_unavailable':
        case 'resource_corrupt':
        case 'update_required':
            return resolveSessionStartupFailureCause(reason) ?? t('session.startFailure.cause.teamCredential');
        default:
            return t(`session.startFailure.teamCredentialBinding.${reason}`);
    }
}

export function hasSessionUsageLimitResetElapsed(resetAtMs: number | null, nowMs: number | null | undefined): boolean {
    return resetAtMs !== null
        && typeof nowMs === 'number'
        && Number.isFinite(nowMs)
        && nowMs >= resetAtMs;
}

export function presentSessionStartupFailureCause(
    code: unknown,
    issue?: SessionRuntimeIssueV1,
    failureCause = issue?.failureCause,
    executionRunMessage?: string,
): string | null {
    return presentSessionStartupFailureCauseFromRedactedText(code, issue,
        failureCause?.providerErrorMessage ? { ...failureCause,
            providerErrorMessage: redactBugReportSensitiveText(failureCause.providerErrorMessage) } : failureCause,
        executionRunMessage === undefined ? undefined : redactBugReportSensitiveText(executionRunMessage));
}

/** Spawn presentation redacts its two text carriers once before selecting a refusal branch. */
/** The caller's typed reason for refusing its picked Machine, when that reason has its own remedy. */
function presentMachineTargetNotCurrentReason(reason: string | undefined): string | null {
    const parsed = MachineTargetNotCurrentReasonV1Schema.safeParse(reason?.trim());
    if (!parsed.success) return null;
    switch (parsed.data) {
        case 'machine_revoked_or_replaced':
        case 'installation_mismatch':
        case 'setup_manage_required':
            return t(`session.startFailure.cause.${parsed.data}`);
        default:
            return null;
    }
}

export function presentSessionStartupFailureCauseFromRedactedText(
    code: unknown,
    issue?: SessionRuntimeIssueV1,
    failureCause = issue?.failureCause,
    executionRunMessage?: string,
    startupAgentId?: string,
): string | null {
    // A refused start carries the typed cause and the launcher already knows the selected Agent.
    const nativeStartupAuth = !issue && code === 'provider_endpoint_auth_required'
        && failureCause?.failureReason === 'authentication_required';
    const nativeAuth = presentSessionAgentAuthRequired(issue ?? (nativeStartupAuth
        ? { code, source: 'auth_error', agentId: startupAgentId } : null));
    if (nativeAuth) return nativeAuth.message;
    if (failureCause?.code === 'usage_limit') {
        const title = t('session.usageLimitRecovery.banner.title');
        return failureCause.resetAtMs === undefined ? title : `${title}. ${t('connectedServicesPool.startUnavailableRetryAfter', {
            time: formatResetAtTime(failureCause.resetAtMs),
        })}`;
    }
    if (code === CONNECTED_SERVICE_BINDING_UNSUPPORTED || failureCause?.code === CONNECTED_SERVICE_BINDING_UNSUPPORTED) {
        const correction = failureCause?.providerErrorMessage ?? executionRunMessage;
        if (correction) return correction.trim() || null;
    }
    const targetRefusal = code === 'machine_target_not_current'
        ? presentMachineTargetNotCurrentReason(executionRunMessage) : null;
    if (targetRefusal) return targetRefusal;
    const message = resolveSessionStartupFailureCause(
        nativeStartupAuth ? SPAWN_SESSION_ERROR_CODES.AGENT_SIGNED_OUT : code, issue, failureCause);
    if (executionRunMessage !== undefined) {
        const phaseSentence = message ?? (failureCause ? t(`session.startFailure.phase.${failureCause.phase}`) : null);
        const raw = failureCause?.providerErrorMessage ?? (message ? undefined : executionRunMessage);
        const reason = raw?.trim() ?? '';
        const generic = !reason || reason === code || reason === failureCause?.code
            || reason === 'Session launch failed' || reason === 'Failed to spawn session'
            || reason === 'Agent native Session construction failed'
            || reason === 'Agent runner exited before native Session startup completed'
            || Object.values(AGENT_STARTUP_FAILURE_PREVIEWS).some(preview => preview === reason);
        return generic ? phaseSentence : phaseSentence ? `${phaseSentence}: ${reason}` : reason;
    }
    // The refusal is the issue itself, or the cause under the code of the message it refused.
    if ((code === 'agent_startup_rpc_rejected' || failureCause?.code === 'agent_startup_rpc_rejected') && failureCause?.phase === 'thread_open') {
        return failureCause.providerErrorMessage?.trim() || message;
    }
    const preparationCause = issue?.source === 'dependency_failure' ? issue.failureCause?.preparationCause : undefined;
    const preparationMessage = message ?? issue?.sanitizedPreview;
    const presented = preparationCause && preparationMessage
        ? t('errors.errorWithCode', { message: preparationMessage, code: preparationCause.code })
        : message;
    return presented && preparationCause?.requestId
        ? `${presented}\n${t('session.startFailure.requestId', { id: preparationCause.requestId })}` : presented;
}

/** Run turn evidence is producer-redacted and separate from the raw RPC error message. */
export function presentExecutionRunTurnFailure(
    cause: SessionRuntimeIssueV1['failureCause'],
): string | null {
    if (cause?.phase !== 'turn' && cause?.phase !== 'turn_start') return null;
    const explanation = cause.providerErrorMessage && redactBugReportSensitiveText(cause.providerErrorMessage).trim();
    return explanation || (cause.httpStatus !== undefined ? t('runs.runDetails.httpStatus', { status: cause.httpStatus }) : null);
}

/** A published line that names no cause only says that the Agent failed or refused; the Agent's own reason, where it gave one, says why. */
export function readUnexplainedTurnReason(presented: Readonly<{ unexplained: boolean; summary: string | null }>, issue: SessionRuntimeIssueV1): string | null {
    const refused = issue.inputRejected && presented.summary === t('session.runtimeFailure.inputRejected');
    const providerRefused = issue.failureCause?.httpStatus === 403 && presented.summary === t('session.runtimeFailure.providerRefused');
    const reason = (presented.unexplained || refused || providerRefused) && issue.failureCause?.providerErrorMessage
        ? presentExecutionRunTurnFailure(issue.failureCause) : null;
    return reason && refused ? `${presented.summary} ${reason}` : reason;
}

/** Compatibility for older Run responses that only carry a code and a message. */
export function readLegacyExecutionRunFailureMessage(code: string, error: unknown): string | undefined {
    if (code !== 'acp_turn_failed' && code !== 'usage_limit'
        && code !== 'codex_tool_restriction_unsupported_model') return undefined;
    const message = error instanceof Error ? error.message : undefined;
    if (!message || message === code) return undefined;
    return redactBugReportSensitiveText(message).trim() || undefined;
}

function readExecutionRunIssueReason(presented: Parameters<typeof readUnexplainedTurnReason>[0], issue: SessionRuntimeIssueV1): string | null {
    if (readSessionRuntimeIssueNativeAuthAgentId(issue)) return null;
    if (issue.source === 'auth_error' && issue.failureCause?.phase === 'authentication'
        && issue.failureCause.providerErrorMessage) {
        return redactBugReportSensitiveText(issue.failureCause.providerErrorMessage).trim() || null;
    }
    return readUnexplainedTurnReason(presented, issue);
}

type ExecutionRunFailureInput = Readonly<Pick<ExecutionRunError, 'code' | 'runtimeIssueV1' | 'details' | 'refusedTool' | 'finiteCommandFailure'>>;

export function presentRunTeamCredentialRejection(reason: SessionTeamCredentialBindingRejectionV1): string {
    if (reason === 'team_context_required') return t('session.startFailure.teamCredentialBinding.runTeamContextRequired');
    if (reason === 'team_visibility_required') return t('session.startFailure.teamCredentialBinding.runTeamVisibilityRequired');
    return presentSessionTeamCredentialBindingRejection(reason);
}

export function readExecutionRunTeamCredentialRejection(code: unknown, reason: unknown) {
    return SessionTeamCredentialBindingMutationRejectionV1Schema.safeParse({ code, reason }).data;
}

export function presentExecutionRunTeamCredentialFailure(error: ExecutionRunFailureInput): string | null {
    if (error.code !== 'session_team_credential_binding_rejected') return null;
    const refusal = readExecutionRunTeamCredentialRejection(error.code, error.details?.reason)
        ?? readExecutionRunTeamCredentialRejection(error.code, error.runtimeIssueV1?.failureCause?.providerErrorCode);
    return refusal ? presentRunTeamCredentialRejection(refusal.reason) : null;
}

/**
 * A failed Run's one sentence: its typed runtime issue when it carries one, else the cause its typed
 * error code names, else a plain "stopped with an error" with that code, unless the code only says it failed.
 * A failed Run never shows nothing. `agent` is the Run's Agent as the caller names it.
 */
export function presentExecutionRunFailure(error: ExecutionRunFailureInput | null | undefined, agent?: string | null): Readonly<{
    message: string;
    reset: string | null;
    recovery: string | null;
}> | null {
    if (!error) return null;
    const teamCredentialFailure = presentExecutionRunTeamCredentialFailure(error);
    if (teamCredentialFailure) return { message: teamCredentialFailure, reset: null, recovery: null };
    if (error.finiteCommandFailure) {
        const { exitCode, signal } = error.finiteCommandFailure;
        const outcome = signal
            ? `${t('approvals.failureTechnicalLabels.signal')} ${signal}`
            : exitCode === null ? null : t('localServices.actions.failure.exitCode', { code: String(exitCode) });
        if (outcome) return { message: `${t('projects.scripts.setup.failed')} · ${outcome}`, reset: null, recovery: null };
    }
    if (error.refusedTool) return { reset: null, recovery: null, message: t('runs.runDetails.toolRefusedNamed', {
        tool: error.refusedTool.name, readOnly: error.refusedTool.readOnly }) };
    if (agent && error.code === EXECUTION_RUN_OWN_AGENT_UNAVAILABLE) return { reset: null, recovery: null,
        message: t('runs.runDetails.ownAgentUnavailable', { agent }) };
    if (error.runtimeIssueV1) {
        const issue = presentSessionRuntimeIssue(error.runtimeIssueV1, { sessionRestart: 'unavailable' });
        const message = readExecutionRunIssueReason(issue, error.runtimeIssueV1)
            ?? issue.message ?? presentExecutionRunTurnFailure(error.runtimeIssueV1.failureCause);
        if (message) return { message, reset: issue.reset, recovery: issue.recovery };
    }
    return {
        message: presentSessionStartupFailureRecovery([error.code])?.message ?? presentSessionStartupFailureCause(error.code)
            ?? (error.code === 'execution_run_failed' ? t('runs.runDetails.failedWithoutCause')
                : t('errors.errorWithCode', { message: t('runs.runDetails.failedWithoutCause'), code: error.code })),
        reset: null,
        recovery: null,
    };
}

/**
 * A failed Run's one line where it is listed (a run row, a failed task card): its runtime issue's summary when it
 * carries one, else the first line of its typed cause; with the limit's reset when it names one.
 */
type ExecutionRunFailureSummary = Readonly<{ summary: string; reset: string | null }>;
export function presentExecutionRunFailureSummary(error: ExecutionRunFailureInput, agent?: string | null): ExecutionRunFailureSummary;
export function presentExecutionRunFailureSummary(error: ExecutionRunFailureInput | null | undefined, agent?: string | null): ExecutionRunFailureSummary | null;
export function presentExecutionRunFailureSummary(error: ExecutionRunFailureInput | null | undefined, agent?: string | null): ExecutionRunFailureSummary | null {
    if (!error) return null;
    if (error.runtimeIssueV1 && !error.finiteCommandFailure) {
        const teamCredentialFailure = presentExecutionRunTeamCredentialFailure(error);
        if (teamCredentialFailure) return { summary: teamCredentialFailure, reset: null };
        const issue = presentSessionRuntimeIssue(error.runtimeIssueV1, { sessionRestart: 'unavailable' });
        if (issue.summary && !readExecutionRunIssueReason(issue, error.runtimeIssueV1)) return { summary: issue.summary.split('\n')[0]!, reset: issue.reset };
    }
    const presented = presentExecutionRunFailure(error, agent);
    return presented ? { summary: presented.message.split('\n')[0]!, reset: presented.reset } : null;
}

/**
 * The sentence for a failed Run's own result (a SubAgentRun marker that settled `failed` with a typed
 * error): the same words as the Run's failure, never the executor's raw text, which can carry SDK
 * output and local paths. Null when the result is not a typed failure.
 */
export function presentExecutionRunResultFailure(result: unknown): string | null {
    const payload = readHappierActionToolPayload(result);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const record = payload as Record<string, unknown>;
    if (record.status !== 'failed') return null;
    const error = ExecutionRunErrorSchema.safeParse(record.error);
    if (!error.success) return null;
    const presented = presentExecutionRunFailure(error.data, typeof record.backendId === 'string' ? record.backendId : null);
    return presented ? [presented.message, presented.reset].filter(Boolean).join(' · ') : null;
}

/** The one next step for queued input whose Session's Agent account or Provider refused it; all reuse existing recovery owners. */
export type SessionActivationFailureRecovery = 'sign_in_again' | 'choose_account' | 'new_session' | 'review_connection' | 'choose_model' | 'restart';

/** Refusals the person answers by turning the connection on, or by picking a model where the connection or model is gone. */
const PROVIDER_REFUSAL_RECOVERIES: Readonly<Partial<Record<string, 'review_connection' | 'choose_model'>>> = {
    provider_connection_disabled: 'review_connection',
    provider_account_grant_stale: 'review_connection',
    provider_not_enabled_on_machine: 'review_connection',
    provider_machine_grant_stale: 'review_connection',
    provider_connection_not_found: 'choose_model',
    provider_model_not_found: 'choose_model',
} satisfies Partial<Record<ProviderErrorCodeV1, 'review_connection' | 'choose_model'>>;

export type SessionActivationFailurePresentation = Readonly<{
    message: string;
    detail?: string;
    recovery: SessionActivationFailureRecovery | null;
}>;

/**
 * The Agent can no longer reopen this Session's native conversation; retrying it cannot recover.
 * The one typed decision read by blocked queued input and by a failed explicit Resume.
 */
export function isSessionNativeConversationUnreachable(cause: string | SpawnSessionErrorDetail | null | undefined): boolean {
    const code = typeof cause === 'string' ? cause
        : cause?.kind === 'launch_error' ? cause.code
        : cause?.kind === 'connected_service_resume_unreachable' ? cause.reason
        : cause?.kind === 'connected_service_ux_diagnostic' ? cause.uxDiagnostic.code : undefined;
    return code === 'codex_continuation_unreachable' || code === 'AGENT_RESUME_PROVIDER_STATE_MISSING';
}

function presentUnreachableConversation(cause: string | null | undefined): SessionActivationFailurePresentation | null {
    return isSessionNativeConversationUnreachable(cause)
        ? { message: t('workflows.problem.conversationUnavailable'), recovery: 'new_session' }
        : null;
}

/** Native continuation has settled before acceptance; retrying the same conversation cannot recover it. */
export function presentSessionContinuationFailure(
    issue: SessionRuntimeIssueV1 | null | undefined,
): SessionActivationFailurePresentation | null {
    return presentUnreachableConversation(issue?.code);
}

/**
 * The single message and next action for input blocked because its Session could not start.
 * The composer's status line renders it; the blocked row and the quota meter add nothing.
 * Account recovery requires a credential or pool refusal; other failures retain their cause.
 */
export function presentSessionActivationFailure(
    details: PendingActivationFailureDetailsV1 | null | undefined,
    runtimeIssue?: SessionRuntimeIssueV1,
): SessionActivationFailurePresentation {
    const reason = runtimeIssue?.code ?? details?.runtimeReason;
    const unreachableConversation = presentUnreachableConversation(reason);
    if (unreachableConversation) return unreachableConversation;
    if (reason === 'no_eligible_member') return {
        message: t('connectedServices.diagnostics.title.no_eligible_group_member'),
        detail: t('connectedServices.diagnostics.body.no_eligible_group_member'),
        recovery: 'choose_account',
    };
    if (reason === 'connected_service_credential_reconnect_required' || reason === 'connected_service_credential_refresh_unavailable') return {
        message: t(`connectedServices.diagnostics.title.${reason}`),
        detail: t(`connectedServices.diagnostics.body.${reason}`),
        recovery: reason === 'connected_service_credential_reconnect_required' ? 'sign_in_again' : 'choose_account',
    };
    if (reason === 'saved_secret_unavailable') return {
        message: t('session.pendingMessages.deliveryBlockedReasons.savedSecretUnavailable'), recovery: 'new_session' };
    // The computer keeps nothing to start this Session with; asking it again can't recover it.
    if (!reason && details?.reason === 'identity-unavailable') return {
        message: t('session.pendingMessages.deliveryBlockedReasons.startNotPossible'), recovery: 'new_session' };
    if (!reason && details?.reason === 'takeover-required') return {
        message: t('session.pendingMessages.admissionRejected.takeoverRequired'), recovery: null };
    const modelTransition = readSessionModelTransitionFailureStatus(reason);
    if (modelTransition) {
        const refusedByAgent = presentModelChangeRefusedByAgent(modelTransition, runtimeIssue?.failureCause);
        if (refusedByAgent) return { message: refusedByAgent, recovery: 'choose_model' };
        return { message: t(`session.modelTransitionFailure.cause.${modelTransition}`),
            recovery: MODEL_TRANSITIONS_SETTLED_BY_RESTART.has(modelTransition) ? 'restart' : null };
    }
    const fallback = t('session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked');
    return {
        message: presentSessionStartupFailureCause(reason ?? details?.spawnErrorCode, runtimeIssue)
            ?? (runtimeIssue ? t('errors.errorWithCode', { message: fallback, code: runtimeIssue.code }) : fallback),
        recovery: (reason ? PROVIDER_REFUSAL_RECOVERIES[reason] : undefined) ?? null,
    };
}

const SENTENCE_END = /[.!?。！？]$/u;

/**
 * The one failure line every transcript failure row draws: what failed, then its cause or next step, joined by
 * " · " on a single line, and ending as a sentence. A cause owner's two-line pair ("Title\nNext step.") reads as
 * "Title · Next step."; every part after " · " starts as a sentence does ("· Resets Wed 01:31 AM"), and a line whose last part is
 * a label or a fact takes the locale's end. `quoted` is the Agent's own words, kept as written for Find and copy.
 */
export function formatSessionFailureLine(parts: readonly (string | null | undefined)[], quoted?: string | null): string | null {
    const segments = parts.flatMap(part => part?.split('\n') ?? []).map(part => part.trim()).filter(Boolean)
        .map((part, index) => index === 0 ? part : `${part.charAt(0).toLocaleUpperCase()}${part.slice(1)}`);
    const words = quoted?.trim();
    if (words) segments.push(words);
    if (segments.length === 0) return null;
    const line = segments.join(' · ');
    return SENTENCE_END.test(line) ? line : `${line}${t('errors.sentenceEnd')}`;
}

/** Whether a runtime issue is a usage limit: the one rule the failure line and a failed task's route choice share. */
export function isUsageLimitedRuntimeIssue<Issue extends Readonly<{ code?: string | null; source?: string | null }>>(
    issue: Issue | null | undefined,
): issue is Issue {
    return issue?.source === 'usage_limit' || issue?.code === 'usage_limit';
}

/**
 * A refused model where no Session can be restarted (a reviewer, a Workflow step, a Run): what happened to that
 * work, never the Session's restart or new-Session advice. A model the Agent can't take at all asks for another one,
 * since running it again with the same model fails the same way.
 */
const MODEL_TRANSITION_FAILURE_WITHOUT_RESTART = {
    restart_required: 'session.modelTransitionFailure.withoutRestart.chooseAnotherModel',
    unsupported: 'session.modelTransitionFailure.withoutRestart.chooseAnotherModel',
    superseded: 'session.modelTransitionFailure.cause.superseded',
    apply_failed: 'session.modelTransitionFailure.withoutRestart.notStarted',
    team_account_not_restored: 'session.modelTransitionFailure.withoutRestart.notStarted',
    publication_failed_rolled_back: 'session.modelTransitionFailure.withoutRestart.notStarted',
    reconciliation_required: 'session.modelTransitionFailure.withoutRestart.unconfirmed',
    owner_unavailable: 'session.modelTransitionFailure.withoutRestart.machineUnreachable',
} as const satisfies Record<SessionModelTransitionFailureStatusV1, TranslationKeyNoParams>;

/** The model failures whose own words ask for a restart. */
const MODEL_TRANSITIONS_SETTLED_BY_RESTART: ReadonlySet<SessionModelTransitionFailureStatusV1> =
    new Set(['restart_required', 'apply_failed', 'reconciliation_required']);

/** The Agent refuses this change again after a restart, so its cause names the way on instead. */
export function presentModelChangeRefusedByAgent(
    status: SessionModelTransitionFailureStatusV1 | null,
    failureCause: SessionRuntimeIssueV1['failureCause'],
): string | null {
    const code = failureCause?.code;
    return (status === 'apply_failed' && code === 'agent_own_model_unavailable')
        || (status === 'unsupported' && code === 'agent_conversation_stays_with_provider')
        ? t(`session.startFailure.cause.${code}`) : null;
}

// The daemon retains its diagnostic preview for the CLI and Technical details. Session history
// uses the typed endpoint code to say what happened and what the person can do about it.
const PROVIDER_ENDPOINT_TRANSCRIPT_COPY: Readonly<Partial<Record<ProviderErrorCodeV1, TranslationKeyNoParams>>> = {
    provider_endpoint_rate_limited: 'session.providerEndpointFailure.rateLimited',
    provider_endpoint_unreachable: 'session.providerEndpointFailure.unreachable',
    provider_endpoint_unavailable: 'session.providerEndpointFailure.unavailable',
    provider_endpoint_auth_required: 'session.providerEndpointFailure.authRequired',
    provider_endpoint_unauthorized: 'session.providerEndpointFailure.unauthorized',
} satisfies Record<Extract<ProviderErrorCodeV1, `provider_endpoint_${string}`>, TranslationKeyNoParams>;

/** Every Agent's provider says it this way; only Claude also has its own code. */
function needsProviderCredit(code: unknown, cause: SessionRuntimeIssueV1['failureCause']): boolean {
    return code === 'claude_billing_error' || cause?.httpStatus === 402;
}

export function isSessionProviderCapacityFailure(issue: SessionRuntimeIssueV1): boolean {
    return issue.usageLimit?.limitCategory === 'capacity' || issue.failureCause?.failureReason === 'capacity';
}

/** What the provider refused, from the same facts as the CLI's closed line (`presentSessionRuntimeIssueSourcePreview`). */
function presentProviderRefusal(issue: SessionRuntimeIssueV1 | null | undefined): string | null {
    if (issue?.source !== 'agent_session_error' && issue?.source !== 'agent_status_error') return null;
    const cause = issue.failureCause;
    if (isSessionProviderCapacityFailure(issue)) return t('session.usageLimitRecovery.overloadTitle');
    if (needsProviderCredit(issue.code, cause)) return t('session.runtimeFailure.providerCreditRequired');
    if (cause?.failureReason === 'plan') return t('session.runtimeFailure.providerPlanEnded');
    if (cause?.httpStatus === 429 && cause.failureReason === 'rate_limit') return t('session.providerEndpointFailure.rateLimited');
    if (cause?.phase === 'turn' && cause.providerErrorCode === 'CyberPolicy') return t('session.runtimeFailure.contentFlagged');
    return cause?.httpStatus === 403 ? t('session.runtimeFailure.providerRefused') : null;
}

/** Present the typed cause, reported reset and recovery supported by the carried Connected Account context. */
/** The failure of the last turn beside work that goes on: "Last turn failed: Claude isn’t signed in". */
export function describeSessionLastTurnFailure(issue: SessionRuntimeIssueV1 | null | undefined): string {
    const presented = presentSessionRuntimeIssue(issue);
    if (readVisitorFailureCode(issue?.code) && presented.summary) return presented.summary;
    const reason = presentSessionAgentAuthRequired(issue)?.title
        ?? (presented.unexplained ? presented.transcriptSummary : presented.summary);
    return reason ? t('status.lastTurnFailedBecause', { reason }) : t('status.lastTurnFailed');
}

export function presentSessionRuntimeIssue(issue: SessionRuntimeIssueV1 | null | undefined, context?: Readonly<{
    /** The surface's own failure text that wraps this issue (a worker's result), when it has one. */
    failureText?: string | null;
    /** The runtime-applied owner binding, never a pending selection or catalog guess. */
    appliedProviderBinding?: Pick<SessionProviderBindingMetadataV1, 'connectionId' | 'displaySnapshot'> | null;
    /** The surface has no Session the person can restart: a reviewer, a Workflow step or a Run. */
    sessionRestart?: 'unavailable';
    nowMs?: number;
}>): Readonly<{
    message: string | null;
    /**
     * One plain line: the localized cause, otherwise that the Agent stopped with an error. The Agent's own
     * text (SDK output, local paths, payload dumps) is never this line; it stays in `details`.
     */
    summary: string | null;
    /** When present, replaces the stored diagnostic preview in Session history. */
    transcriptSummary: string | null;
    /** True when no known cause explains the failure, so `summary` is only the plain fallback line. */
    unexplained: boolean;
    cause: string | null;
    details: string | null;
    /** The same raw cause as labelled lines for the one Technical details disclosure. */
    technicalLines: readonly Readonly<{ key: string; label: string; value: string }>[];
    reset: string | null;
    recovery: string | null;
    recoveryAction: 'choose_model' | null;
    providerFailure?: Readonly<{ sourceLabel: string; recovery: ProviderConnectionReviewRecovery }>;
}> {
    const providerCode = ProviderErrorCodeV1Schema.safeParse(issue?.code);
    const modelTransition = readSessionModelTransitionFailureStatus(issue?.code);
    const directTranscriptCopy = providerCode.success ? PROVIDER_ENDPOINT_TRANSCRIPT_COPY[providerCode.data] : undefined;
    const carriedCauseCode = directTranscriptCopy ? undefined : issue?.failureCause?.code;
    const carriedProviderCode = carriedCauseCode ? ProviderErrorCodeV1Schema.safeParse(carriedCauseCode) : undefined;
    const cursorBillingCause = issue?.code === 'cursor_payment_method_required'
        ? t('session.runtimeFailure.cursorPaymentMethodRequired') : null;
    const transcriptCopy = directTranscriptCopy
        ?? (carriedProviderCode?.success ? PROVIDER_ENDPOINT_TRANSCRIPT_COPY[carriedProviderCode.data] : undefined);
    const nestedProviderCode = ProviderErrorCodeV1Schema.safeParse(`provider_${issue?.failureCause?.providerErrorCode}`);
    const providerRecovery = providerCode.success ? createProviderErrorV1(providerCode.data).action
        : nestedProviderCode.success ? createProviderErrorV1(nestedProviderCode.data).action : null;
    const modelReconciliationReason = issue?.code === 'agent_startup_model_reconciliation_failed'
        ? issue.failureCause?.failureReason : null;
    const recoveryAction = providerRecovery === 'choose_model' || providerRecovery === 'review_compatibility'
        || (issue && PROVIDER_REFUSAL_RECOVERIES[issue.code] === 'choose_model')
        || issue?.code === 'team_credential_model_selection_required'
        || (issue?.usageLimit?.limitCategory === 'plan_invalid' && issue.usageLimit.quotaScope === 'model')
        || issue?.teamCredential?.reasonCode === 'access_removed'
        || modelReconciliationReason === 'model_selection_required'
        || modelReconciliationReason === 'model_selection_invalid'
        ? 'choose_model' as const : null;
    const resetAtMs = issue?.usageLimit?.resetAtMs ?? null;
    const resetNowMs = resetAtMs === null ? null : context?.nowMs ?? nowServerMs();
    // A refused model change happens in a running Session, so it is never a start failure: its title, then the
    // cause with its next step. The Agent's own words stay in Details.
    const refusedByAgent = presentModelChangeRefusedByAgent(modelTransition, issue?.failureCause);
    const withoutRestart = modelTransition && context?.sessionRestart === 'unavailable'
        ? refusedByAgent ?? t(MODEL_TRANSITION_FAILURE_WITHOUT_RESTART[modelTransition]) : null;
    const transitionTitle = modelTransition && !withoutRestart ? t('session.modelTransitionFailure.title') : null;
    // OpenCode answers this for its free models, which it uses when it has no key: the way on is a sign-in or a key.
    const freeModelsLimit = issue?.agentId && isUsageLimitedRuntimeIssue(issue) && issue.failureCause?.providerErrorCode === 'FreeUsageLimitError'
        ? t('session.runtimeFailure.freeModelsLimit', { agent: resolveAgentCatalogTitle(issue.agentId) }) : null;
    const visitorFailure = issue?.inputRejected ? null : readVisitorFailureCode(issue?.code);
    const localized = (visitorFailure ? t(VISITOR_FAILURE_COPY[visitorFailure]) : null) ?? cursorBillingCause ?? freeModelsLimit ?? withoutRestart ?? refusedByAgent ?? (modelTransition ? t(`session.modelTransitionFailure.cause.${modelTransition}`)
        : issue?.code === SESSION_HOST_LOST_TURN_ISSUE_CODE ? t('session.transcriptTurnEnd.cutOff')
        : presentSessionContinuationFailure(issue)?.message ?? presentSessionStartupFailureCause(issue?.code, issue ?? undefined)
            ?? presentProviderRefusal(issue));
    // The way on names what the Session lost; why the switch was refused stands before it.
    const teamAccountNotRestored = modelTransition === 'team_account_not_restored';
    const refusedBecause = teamAccountNotRestored && !withoutRestart
        ? transcriptCopy ? t(transcriptCopy) : presentProviderRefusal(issue)
            ?? (carriedProviderCode?.success ? t(presentProviderError(createProviderErrorV1(carriedProviderCode.data)).titleKey) : null)
        : null;
    const inputRefusal = issue?.code === INPUT_STOPPED_BEFORE_READ ? t('session.runtimeFailure.inputStopped')
        : issue?.inputRejected && !localized && !transcriptCopy && !isUsageLimitedRuntimeIssue(issue)
        ? t('session.runtimeFailure.inputRejected') : null;
    const message = transitionTitle ? formatSessionFailureLine([transitionTitle, refusedBecause, localized])
        : presentSessionStartupFailureRecovery([issue?.code])?.message ?? localized ?? inputRefusal ?? issue?.sanitizedPreview ?? null;
    const requestId = issue?.failureCause?.requestId;
    const httpStatus = issue?.failureCause?.httpStatus;
    const carrierFailure = issue?.failureCause?.carrierFailure;
    // A usage limit is said as the limit itself; the provider's advice stays in Details.
    const usageLimited = isUsageLimitedRuntimeIssue(issue);
    const summary = issue ? (recoveryAction === 'choose_model' && issue.source !== 'team_credential'
        && issue.code !== 'agent_startup_model_reconciliation_failed' ? t('session.startFailure.modelUnavailable') : null)
        ?? transitionTitle ?? localized ?? inputRefusal ?? (usageLimited ? t('session.usageLimitRecovery.banner.title') : null)
        ?? t('errors.agentStoppedWithError') : null;
    const rawText = context?.failureText ?? issue?.sanitizedPreview;
    const raw = rawText == null ? null : redactBugReportSensitiveText(rawText);
    const binding = context?.appliedProviderBinding;
    const providerFailure = binding && issue && (PROVIDER_REFUSAL_RECOVERIES[issue.code] === 'review_connection'
        || issue.failureCause?.failureReason === 'authentication_required' && !presentSessionAgentAuthRequired(issue))
        ? {
            sourceLabel: presentProviderConnectionIdentity({ providerName: binding.displaySnapshot.providerName,
                displayName: binding.displaySnapshot.connectionName, role: binding.displaySnapshot.connectionRole,
                displayNameMode: binding.displaySnapshot.connectionDisplayNameMode }).sourceLabel,
            recovery: { action: 'review_connection', connectionId: binding.connectionId } satisfies ProviderConnectionReviewRecovery,
        } : null;
    return {
        recoveryAction,
        ...(providerFailure ? { providerFailure } : {}),
        summary,
        transcriptSummary: teamAccountNotRestored ? null : cursorBillingCause ?? (transcriptCopy ? t(transcriptCopy) : inputRefusal ?? presentProviderRefusal(issue)),
        unexplained: summary === t('errors.agentStoppedWithError'),
        cause: message,
        details: issue ? [raw !== summary ? raw : null, issue.code, issue.failureCause?.code, issue.failureCause?.providerErrorCode,
            issue.failureCause?.phase, httpStatus,
            carrierFailure ? `${carrierFailure.closingSide}: ${carrierFailure.closingStage}` : null,
            requestId ? t('session.startFailure.requestId', { id: requestId }) : null].filter(value => value != null).join('\n') : null,
        technicalLines: issue ? [
            raw && raw !== summary ? { key: 'output', label: t('toolView.output'), value: raw } : null,
            { key: 'code', label: t('common.error'), value: issue.code },
            issue.failureCause?.phase ? { key: 'phase', label: t('approvals.failureTechnicalLabels.phase'), value: issue.failureCause.phase } : null,
            issue.failureCause?.code && issue.failureCause.code !== issue.code ? { key: 'cause-code', label: t('approvals.failureTechnicalLabels.causeCode'), value: issue.failureCause.code } : null,
            issue.failureCause?.providerErrorCode ? { key: 'provider-code', label: t('approvals.failureTechnicalLabels.providerCode'),
                value: String(issue.failureCause.providerErrorCode) } : null,
            httpStatus === undefined ? null : { key: 'http-status', label: t('approvals.failureTechnicalLabels.httpStatus'), value: String(httpStatus) },
            carrierFailure ? { key: 'connection', label: t('approvals.failureTechnicalLabels.connection'),
                value: `${carrierFailure.closingSide}: ${carrierFailure.closingStage}` } : null,
            requestId ? { key: 'request-id', label: t('approvals.failureTechnicalLabels.requestId'), value: requestId } : null,
        ].filter(line => line !== null) : [],
        message: message && requestId ? `${message}\n${t('session.startFailure.requestId', { id: requestId })}` : message,
        recovery: issue?.usageLimit?.connectedService ? t('session.usageLimitRecovery.actions.switchAccountNow') : null,
        reset: resetAtMs !== null && resetNowMs !== null && !hasSessionUsageLimitResetElapsed(resetAtMs, resetNowMs)
            && Number.isFinite(new Date(resetAtMs).getTime())
            ? t('usage.board.plans.capacityResets', { time: formatMoment(resetAtMs, resetNowMs) })
            : null,
    };
}
