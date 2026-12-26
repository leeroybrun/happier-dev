import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';
import type { PendingDeliveryFailureV1 } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { SESSION_SPAWN_GUEST_RECONNECTED_WITHOUT_BIRTH, SessionSpawnNewActionResultV1Schema, projectSessionSpawnNewRefusalFailureV1, type SessionSpawnNewIncompatibleTargetV1, type SessionSpawnNewInitialInputDispositionV1, type SessionSpawnNewResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { isRecord } from '@happier-dev/protocol/common/records';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import type { ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readExternalActionEnvelopeRefusalStepV1 } from '@happier-dev/protocol/actions/actionFailureCauseV1';
import { readRoleLeftOutV1 } from '@happier-dev/protocol/prompts/roles/roleLeftOutV1';
import { ApprovalStaleFailureDetailsSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { WorkflowTargetUnavailableDetailsV1Schema } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { SessionCreationCurrentnessFailureV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnLaunchErrorV1';

import { readTeamCredentialRefusalCodeV1, TEAM_CREDENTIAL_REFUSAL_CODE_PREFIX_V1 } from '@happier-dev/protocol/teams/credentials/sessionBindingRejectionV1';
import { SPAWN_SESSION_ERROR_CODES, SPAWN_SESSION_ERROR_DETAIL_KINDS, type SpawnSessionErrorDetail } from '@happier-dev/protocol/spawnSession';

import { presentSessionStartupFailureCause, presentSessionStartupFailureCauseFromRedactedText, presentSessionStartupFailureRecovery, presentSessionTeamCredentialBindingRejection } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { presentSessionAccessReason } from '@/components/sessions/access/presentSessionAccessFailure';
import { describeSessionListDropReason } from '@/components/sessions/shell/dropPreview/sessionListDropPresentation';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { describeOwnUnreadableKey, describeSharedUnreadableKey, type SharedConnectionName } from '@/providers/connection/unreadableKey';
import { describeSharedModelRefusal } from '@/providers/connection/sharedModelRefusal';
import { connectedServicePoolExclusionCountsText } from '@/components/sessions/connectedServices/diagnostics/poolExclusionPresentation';
import { formatResetAtTime } from '@/utils/time/formatResetAtTime';
import { resolveConnectedServiceUxDiagnosticPresentation } from '@/components/sessions/connectedServices/diagnostics/connectedServiceUxDiagnostics';
import { resolveExternalActionEnvelopeRefusalCopy, resolveRequesterAccountMaterialCauseCopy, resolveMachineUnsupportedOperationReasonCopy, type MachineUnsupportedOperationContext } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import { readSessionStartOwnAccountRecoveryV1 } from '@happier-dev/protocol/sessions/creation/sessionStartConnectedServicesV1';
import { SessionTeamCredentialBindingRejectionV1Schema } from '@happier-dev/protocol/teams/credentials/sessionBindingRejectionV1';
import { t } from '@/text';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import type { SessionSpawnNewActionResult } from './sessionSpawnNewAction';

/** Read the creation owner's refusal directly or inside its Action settlement. */
export function readSessionSpawnNewFailure(result: unknown): Extract<SessionSpawnNewResultV1, { type: 'error' }> | null {
    const value = isRecord(result) && result.type !== 'error'
        ? result.ok === true ? result.result : result.details
        : result;
    const parsed = SessionSpawnNewActionResultV1Schema.safeParse(value);
    return parsed.success && parsed.data.type === 'error' ? parsed.data : null;
}

export function isSessionSpawnGuestReconnectFailure(result: Exclude<SessionSpawnNewResultV1, { type: 'success' }>): boolean {
    if (result.type !== 'error' || result.code !== 'spawn_failed' || !result.retryable) return false;
    const cause = projectSessionSpawnNewRefusalFailureV1(result).failureCause;
    return cause !== undefined && !('kind' in cause)
        && cause.nativeErrorReason === SESSION_SPAWN_GUEST_RECONNECTED_WITHOUT_BIRTH;
}

export type SessionSpawnNewActionFailurePresentation =
    | 'update_required'
    | 'generic_failure';

export type SessionSpawnNewActionFailureMessageKey =
    | 'newSession.actionMethodUnavailable'
    | 'newSession.failedToStart';

export type SessionSpawnNewResultFailureMessageKey =
    | 'connectedServices.diagnostics.body.connected_service_credential_reconnect_required'
    | 'connectedServices.diagnostics.body.connected_service_credential_refresh_unavailable'
    | 'newSession.launchStillPendingBody'
    | 'newSession.daemonRpcUnavailableBody'
    | 'newSession.actionMethodUnavailable'
    | 'newSession.checkoutUnavailableBody'
    | 'newSession.requesterCredentialsUnavailableBody'
    | 'session.access.repairBody'
    | 'session.access.setup'
    | 'session.access.preparationKeyUnavailable'
    | 'teams.policy.externalSharingDisabled'
    | 'teams.policy.externalSharingAdmins'
    | 'session.collaboration.accessUnavailableReason'
    | 'newSession.failedToStart';

/**
 * Keeps the strict creation callers on one typed compatibility presentation.
 * An older CLI can reject the Action method before it sees a spawn request;
 * that is distinct from an ordinary creation failure and never authorizes a
 * private-RPC retry.
 */
export function resolveSessionSpawnNewActionFailurePresentation(
    result: Extract<SessionSpawnNewActionResult, Readonly<{ ok: false }>>,
): SessionSpawnNewActionFailurePresentation {
    return result.errorCode === RPC_ERROR_CODES.METHOD_NOT_AVAILABLE
        ? 'update_required'
        : 'generic_failure';
}

export function resolveSessionSpawnNewActionFailureMessageKey(
    result: Extract<SessionSpawnNewActionResult, Readonly<{ ok: false }>>,
): SessionSpawnNewActionFailureMessageKey {
    return resolveSessionSpawnNewActionFailurePresentation(result) === 'update_required'
        ? 'newSession.actionMethodUnavailable'
        : 'newSession.failedToStart';
}

/** Incompatibility reasons that mean the target Machine's Happier predates what this start needs. */
const INCOMPATIBLE_TARGET_NEEDS_UPDATE: ReadonlySet<SessionSpawnNewIncompatibleTargetV1['reason']> = new Set([
    'initial_access_unsupported', 'target_preparation_rpc_unavailable', 'target_preparation_invalid_result',
    'session_spawn_protocol_unavailable', 'creation_lookup_unavailable', 'initial_trigger_protocol_unavailable',
    'context_memory_protocol_unavailable', 'spawn_rpc_unavailable', 'creation_settlement_unavailable',
]);

/**
 * Projects the strict action result without discarding its originating typed
 * outcome. Only an explicit `machine_offline` result claims unavailable
 * daemon transport; a caller deadline is a neutral spawn failure.
 */
export function resolveSessionSpawnNewResultFailureMessageKey(
    result: Exclude<SessionSpawnNewResultV1, Readonly<{ type: 'success' }>>,
): SessionSpawnNewResultFailureMessageKey {
    if (result.type === 'pending') {
        return 'newSession.launchStillPendingBody';
    }
    if (result.code === 'spawn_failed' && result.launchError?.code === 'connected_service_credential_reconnect_required') {
        return 'connectedServices.diagnostics.body.connected_service_credential_reconnect_required';
    }
    if (result.code === 'spawn_failed' && result.launchError?.code === 'connected_service_credential_refresh_unavailable') {
        return 'connectedServices.diagnostics.body.connected_service_credential_refresh_unavailable';
    }
    // A target that cannot take this start says what to do on that Machine, never a bare code.
    const incompatible = result.code === 'incompatible_target' ? result.incompatibleTarget?.reason : undefined;
    if (incompatible === 'checkout_unavailable') return 'newSession.checkoutUnavailableBody';
    if (incompatible === 'requester_credentials_unavailable') return 'newSession.requesterCredentialsUnavailableBody';
    if (incompatible === 'daemon_rpc_unavailable') return 'newSession.daemonRpcUnavailableBody';
    if (incompatible && INCOMPATIBLE_TARGET_NEEDS_UPDATE.has(incompatible)) return 'newSession.actionMethodUnavailable';
    if (result.code === 'recipient_key_unavailable') {
        return 'session.access.setup';
    }
    if (result.code === 'session_access_invalid_recipient_envelope' || result.code === 'recipient_envelope_required'
        || result.code === 'session_data_key_unavailable') {
        return 'session.access.preparationKeyUnavailable';
    }
    if (result.code === 'session_access_external_sharing_disabled') {
        return 'teams.policy.externalSharingDisabled';
    }
    if (result.code === 'session_access_external_sharing_requires_team_admin') {
        return 'teams.policy.externalSharingAdmins';
    }
    if (result.code === 'session_access_sharing_unavailable') {
        return 'session.collaboration.accessUnavailableReason';
    }
    return result.code === 'machine_offline'
        ? 'newSession.daemonRpcUnavailableBody'
        : 'newSession.failedToStart';
}

export type SessionSpawnFailureCodePlacement = 'inline' | 'details' | 'unknown-only';

function formatSessionSpawnFailureCode(message: string, code: string, placement: SessionSpawnFailureCodePlacement): string {
    return placement === 'details' ? message : t('errors.errorWithCode', { message, code });
}

/** Keep localized recovery guidance while exposing the typed cause of otherwise generic failures. */
export function resolveSessionSpawnNewActionFailureMessage(
    result: Extract<SessionSpawnNewActionResult, Readonly<{ ok: false }>>,
    codePlacement: SessionSpawnFailureCodePlacement = 'inline',
    machine?: MachineUnsupportedOperationContext,
): string {
    const requesterMaterialCopy = resolveRequesterAccountMaterialCauseCopy(result.errorCode, result.failureCause, machine?.displayName);
    if (requesterMaterialCopy) return requesterMaterialCopy;
    const machineUnsupported = resolveMachineUnsupportedOperationReasonCopy(result.errorCode, result.failureCause, machine);
    if (machineUnsupported) return machineUnsupported;
    if (readExternalActionEnvelopeRefusalStepV1(result.failureCause)) {
        const envelopeRefusal = resolveExternalActionEnvelopeRefusalCopy(result.failureCause);
        if (envelopeRefusal) return envelopeRefusal;
    }
    const refusal = readSessionSpawnNewFailure(result);
    if (refusal) return resolveSessionSpawnNewResultFailureMessage(refusal, result.requestId, codePlacement);

    // Home accepted this start, then refused the person's Team credential for it: the Session exists.
    const cause = result.failureCause;
    if (cause && !('kind' in cause) && cause.phase === 'external_action.session_birth.publish'
        && cause.errorCode?.startsWith(TEAM_CREDENTIAL_REFUSAL_CODE_PREFIX_V1)) {
        const reason = readTeamCredentialRefusalCodeV1(cause.errorCode);
        return [t('session.startFailure.teamCredentialSessionCreated'),
            reason ? presentSessionTeamCredentialBindingRejection(reason) : t('session.startFailure.teamCredentialTryAgain')].join(' ');
    }

    const unavailable = presentStartSelectionUnavailable(result);
    if (unavailable) return unavailable;
    const cancelled = presentCancelledStart(result.errorCode);
    if (cancelled) return cancelled;
    if (readSessionStartOwnAccountRecoveryV1(result.details)) {
        const reason = SessionTeamCredentialBindingRejectionV1Schema.safeParse(result.errorCode);
        return reason.success ? presentSessionTeamCredentialBindingRejection(reason.data)
            : t('session.startFailure.cause.teamCredential');
    }

    const key = resolveSessionSpawnNewActionFailureMessageKey(result);
    const message = presentSessionCreationRefusal(result.errorCode, result.failureCause) ?? t(key);
    return key === 'newSession.failedToStart'
        ? formatSessionSpawnFailureCode(message, sessionSpawnFailureDisplayCode(result), codePlacement)
        : message;
}

function sessionSpawnFailureDisplayCode(failure: Readonly<{ errorCode: string; details?: unknown; failureCause?: ActionFailureCauseV1 }>): string {
    const stale = failure.errorCode === 'approval_stale' ? ApprovalStaleFailureDetailsSchema.safeParse(failure.details) : null;
    if (stale?.success) return `${failure.errorCode}:${stale.data.reason}`;
    const unavailable = failure.errorCode === 'target_unavailable'
        ? WorkflowTargetUnavailableDetailsV1Schema.safeParse(failure.details) : null;
    if (unavailable?.success) return `${failure.errorCode}:${unavailable.data.reason}`;
    const cause = failure.failureCause;
    const causeCode = cause && !('kind' in cause) ? cause.nativeErrorReason ?? cause.errorCode : undefined;
    return causeCode && causeCode !== failure.errorCode ? `${failure.errorCode}:${causeCode}` : failure.errorCode;
}

export function resolveSessionSpawnNewResultFailureMessage(
    result: Exclude<SessionSpawnNewResultV1, Readonly<{ type: 'success' }>>,
    requestId?: string | null,
    codePlacement: SessionSpawnFailureCodePlacement = 'inline',
    /** The shared connection this start chose; the refusal itself names none. */
    sharedConnection?: SharedConnectionName | null,
    startupAgentId?: string,
): string {
    const refusal = sharedConnection && result.type === 'error' && result.code === 'spawn_failed' && !result.providerError
        ? result.launchError : undefined;
    const shared = !sharedConnection || !refusal ? null
        : refusal.code === 'provider_secret_unavailable' ? describeSharedUnreadableKey(sharedConnection)
        : describeSharedModelRefusal(refusal.code, refusal.failureCause, sharedConnection.sharedBy, sharedConnection.brokered === true);
    const message = shared ?? resolveSessionSpawnNewResultFailureBody(result, codePlacement, startupAgentId);
    return requestId && codePlacement === 'inline' ? `${message}\n\n${t('session.startFailure.requestId', { id: requestId })}` : message;
}

/** The requester-settings admission owner publishes a typed cause through the spawn settlement. */
export function readSessionSpawnMultiProviderPoolFailure(
    result: Exclude<SessionSpawnNewResultV1, Readonly<{ type: 'success' }>>,
): string | null {
    if (result.type !== 'error') return null;
    const cause = projectSessionSpawnNewRefusalFailureV1(result).failureCause;
    return cause && !('kind' in cause) && cause.phase === 'session.multi_provider_pool' ? cause.errorCode ?? null : null;
}

/** Retained inputs consume the same typed-cause copy as failed Session starts. */
export function resolvePendingDeliveryFailureMessage(failure: PendingDeliveryFailureV1): string {
    const label = t('session.pendingMessages.errors.sendFailed');
    const detail = failure.errorDetail;
    if (!detail) return label;
    if (detail.kind === 'provider_error') {
        return label + '\n' + resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: false, providerError: detail.providerError,
        });
    }
    if (detail.kind === 'launch_error') {
        // The stored cause is typed only; the launch message and child stderr stay on the Machine,
        // so the typed launch presentation never reads them here.
        const { childExit: _childExit, ...typedLaunchError } = detail;
        return label + '\n' + resolveSessionSpawnNewResultFailureMessage({
            type: 'error', code: 'spawn_failed', retryable: false, launchError: { ...typedLaunchError, message: '' },
        }, undefined, 'unknown-only');
    }
    const diagnostic = resolveConnectedServiceUxDiagnosticPresentation('uxDiagnostic' in detail ? detail.uxDiagnostic : undefined);
    return diagnostic ? label + '\n' + (presentSessionStartupFailureCause(diagnostic.code) ?? t(diagnostic.bodyKey)) : label;
}

/** Why a row of a Session's crew could not start, for a Session and for a Subagent alike; null for any other code. */
export function describeCrewRowStartRefusal(code: string, details?: unknown): string | null {
    if (code === 'target_unavailable' && isRecord(details) && details.reason === 'profile_unavailable'
        && typeof details.presetId === 'string' && typeof details.presetName === 'string') {
        return `${t('crews.memberPresetGone', { name: details.presetName })}. ${t('crews.chooseSetup')}`;
    }
    switch (code) {
        case 'crew_row_unavailable':
            return t('crews.memberGone');
        case 'role_target_unavailable':
            return t('crews.memberRoleGone');
        default:
            return null;
    }
}

/** A start or a schedule uses a saved secret that can't go to that computer: it says which one. */
export function presentStartSavedSecretUnavailable(code: unknown, details: unknown): string | null {
    if (code !== 'saved_secret_unavailable' || !isRecord(details) || typeof details.name !== 'string') return null;
    const { name, reason } = details;
    return t(reason === 'linked_to_vault' ? 'newSession.startSecretLinkedToVault'
        : reason === 'not_shareable' ? 'newSession.startSecretNotShareable' : 'newSession.startSecretUnavailable', { name });
}

/** The start decision names which choice is gone, so the person knows which one to change. */
function presentStartSelectionUnavailable(result: Readonly<{ errorCode: string; details?: unknown }>): string | null {
    if (result.errorCode === 'role_target_unavailable') {
        const leftOut = readRoleLeftOutV1(result.details);
        if (leftOut) return t(`workflows.problem.roleLeftOut.${leftOut.reason}`, { role: leftOut.name });
        // With a crew the Role is its lead's: that is changed in the crew, not in Start as.
        return t(isRecord(result.details) && typeof result.details.crewId === 'string' ? 'crews.leadRoleGone' : 'newSession.startRoleUnavailable');
    }
    if (result.errorCode === 'crew_not_found') return t('crews.sessionStartUnavailable');
    if (result.errorCode === 'connected_account_selection_conflict') return t('newSession.startPresetAccountsConflict');
    const savedSecret = presentStartSavedSecretUnavailable(result.errorCode, result.details);
    if (savedSecret) return savedSecret;
    if (result.errorCode !== 'target_unavailable') return null;
    const crewRow = describeCrewRowStartRefusal(result.errorCode, result.details);
    if (crewRow) return crewRow;
    switch (WorkflowTargetUnavailableDetailsV1Schema.safeParse(result.details).data?.reason) {
        case 'selection_unavailable':
        case 'engine_unavailable':
            return t('newSession.startAgentUnavailable');
        case 'profile_unavailable':
            return t('newSession.startPresetUnavailable');
        default:
            return null;
    }
}

/** Somebody stopped this start: nothing failed, so no failure and no code is shown. */
function presentCancelledStart(code: string): string | null {
    return code === 'cancelled' || code === 'action_cancelled' ? t('inbox.actionOperations.status.cancelled') : null;
}

function presentSessionCreationRefusal(code: string, cause?: ActionFailureCauseV1): string | null {
    const known = describeCrewRowStartRefusal(code) ?? presentCancelledStart(code);
    if (known) return known;
    switch (code) {
        case 'organization_invalid':
            return cause && !('kind' in cause) && cause.errorCode ? describeSessionListDropReason(cause.errorCode).message : null;
        case 'REMOTE_RATE_LIMITED':
            return t('projects.open.githubRateLimited');
        case SPAWN_SESSION_ERROR_CODES.AUTOMATIONS_UNSUPPORTED_ON_RESTRICTED_MACHINE:
            return t('newSession.automationsUnsupportedOnRestrictedMachine');
        case 'session_team_credential_binding_rejected':
            return t('session.startFailure.cause.teamCredential');
        case 'connected_service_credential_reconnect_required':
            return t('connectedServices.diagnostics.body.connected_service_credential_reconnect_required');
        case 'account_mode_downgrade_unverified':
        case 'connected_account_not_lendable':
        case 'access_only_expired':
        case 'access_only_expiry_unavailable':
        case 'github_account_access_required':
        case 'cloud_permission_policy_unsupported':
            return presentSessionStartupFailureCause(code);
        case 'session_access_authentication_required':
        case 'session_access_authentication_unavailable':
        case 'session_access_subject_not_found':
        case 'session_access_subject_ineligible':
        case 'session_access_external_sharing_disabled':
        case 'session_access_external_sharing_requires_team_admin':
        case 'session_access_sharing_unavailable':
        case 'data_key_not_required':
        case 'recipient_key_unavailable':
            return presentSessionAccessReason(code).message;
        case 'recipient_envelope_required':
        case 'session_access_invalid_recipient_envelope':
            return t('session.access.preparationKeyUnavailable');
        default:
            return null;
    }
}

/** A creator refusal carried as a spawn error detail (a Fork) reads the same words as a refused Session start. */
export function resolveSessionSpawnErrorDetailFailureMessage(detail: SpawnSessionErrorDetail | undefined): string | null {
    if (detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_ACCESS_REFUSED) {
        return presentSessionCreationRefusal(detail.code);
    }
    return detail?.kind === SPAWN_SESSION_ERROR_DETAIL_KINDS.SESSION_CREATION_TEAM_CREDENTIAL_REFUSED
        ? resolveSessionSpawnNewResultFailureMessage({ type: 'error', code: detail.code, reason: detail.reason, retryable: false })
        : null;
}

function resolveSessionSpawnNewResultFailureBody(
    result: Exclude<SessionSpawnNewResultV1, Readonly<{ type: 'success' }>>,
    codePlacement: SessionSpawnFailureCodePlacement,
    startupAgentId?: string,
): string {
    if (result.type === 'error') {
        const { errorCode, failureCause } = projectSessionSpawnNewRefusalFailureV1(result);
        const requesterMaterialCopy = resolveRequesterAccountMaterialCauseCopy(errorCode, failureCause);
        if (requesterMaterialCopy) return requesterMaterialCopy;
    }
    const launchError = result.type === 'error' && result.code === 'spawn_failed' ? result.launchError : undefined;
    const launchMessage = launchError && redactBugReportSensitiveText(launchError.message);
    const failureCause = launchError?.failureCause;
    const safeCause = failureCause?.providerErrorMessage ? { ...failureCause,
        providerErrorMessage: redactBugReportSensitiveText(failureCause.providerErrorMessage) } : failureCause;
    const withCode = ({ message, code }: Readonly<{ message: string; code: string }>) =>
        formatSessionSpawnFailureCode(message, code, codePlacement);
    const multiProviderPoolFailure = readSessionSpawnMultiProviderPoolFailure(result);
    if (multiProviderPoolFailure) {
        const key = multiProviderPoolFailure === 'multi_provider_pool_mapping_unavailable' ? 'multiProviderPools.missingMapping'
            : multiProviderPoolFailure === 'multi_provider_pool_no_eligible_leg' ? 'multiProviderPools.exhausted'
            : 'multiProviderPools.missingPool';
        return withCode({ message: t(key), code: multiProviderPoolFailure });
    }
    if (isSessionSpawnGuestReconnectFailure(result)) return t('newSession.guestReconnectedBeforeSessionConfirmed');
    if (result.type === 'error' && result.code === 'session_team_credential_binding_rejected') {
        return presentSessionTeamCredentialBindingRejection(result.reason);
    }
    const refusal = result.type === 'error' ? presentSessionCreationRefusal(result.code, projectSessionSpawnNewRefusalFailureV1(result).failureCause) : null;
    if (refusal) return refusal;
    if (result.type === 'error' && (result.code === SPAWN_SESSION_ERROR_CODES.POLICY_DENIED_FIELD
        || result.code === SPAWN_SESSION_ERROR_CODES.PERMISSION_EXCEEDS_CEILING)) {
        const path = result.launchError?.policyPath;
        const key = result.code === SPAWN_SESSION_ERROR_CODES.PERMISSION_EXCEEDS_CEILING || path === 'limits.permissionCeiling'
            ? 'organizationPolicy.launchPermissionRefused'
            : path === 'limits.allowedAgents'
                ? 'organizationPolicy.launchAgentRefused'
                : 'organizationPolicy.launchPolicyRefused';
        return withCode({ message: t(key), code: path ? `${result.code}:${path}` : result.code });
    }
    if (result.type === 'error' && result.code === 'spawn_failed' && result.launchError?.pluginCodeRefusal) {
        return t(result.launchError.pluginCodeRefusal.remedy.kind === 'ask_machine_manager'
            ? 'errors.pluginCodeUnreadableAskManager' : 'errors.pluginCodeUnreadableOpenSecurity');
    }
    if (result.type === 'error' && result.code === 'spawn_failed'
        && result.launchError?.agentIsolationRefusal?.reason === 'workspace_not_ready') {
        return t('errors.agentIsolationWorkspaceUnavailable');
    }
    if (result.type === 'error' && result.code === 'spawn_failed' && result.launchError?.agentIsolationRefusal?.remedy) {
        return t(result.launchError.agentIsolationRefusal.remedy.kind === 'ask_machine_manager'
            ? 'errors.agentIsolationMemberSetupAskManager' : 'errors.agentIsolationMemberSetupOpenSecurity');
    }
    if (result.type === 'error' && result.code === 'spawn_failed' && result.providerError) {
        const unreadableKey = describeOwnUnreadableKey(result.providerError);
        if (unreadableKey) return unreadableKey;
        const presentation = presentProviderError(result.providerError);
        return `${t(presentation.titleKey)}\n\n${t(presentation.descriptionKey)}`;
    }
    const poolFailure = resolveSessionSpawnNewConnectedAccountFailure(result);
    if (poolFailure) return poolFailure.message;
    const diagnostic = result.type === 'error' && result.code === 'spawn_failed'
        ? resolveConnectedServiceUxDiagnosticPresentation(result.launchError?.uxDiagnostic) : null;
    if (diagnostic) return withCode({
        message: presentSessionStartupFailureCause(diagnostic.code) ?? t(diagnostic.bodyKey), code: diagnostic.code,
    });
    const key = resolveSessionSpawnNewResultFailureMessageKey(result);
    if (result.type === 'error' && result.code === 'spawn_failed' && result.launchError?.profileRefusal) {
        const { profileId, reason, catalogStatus } = result.launchError.profileRefusal;
        const message = withCode({ message: launchMessage ?? t(key), code: result.launchError.code });
        return codePlacement === 'details' ? message
            : `${message}\n\n${profileId}: ${reason}${catalogStatus ? ` (${catalogStatus})` : ''}`;
    }
    if (result.type === 'error' && result.code === 'spawn_failed'
        && result.launchError?.code === 'currentness_unavailable') {
        const currentness = SessionCreationCurrentnessFailureV1Schema.safeParse(result.launchError.currentnessFailure);
        return withCode({ message: t(key), code: currentness.success
            ? `${result.launchError.code}:${currentness.data.reason}` : result.launchError.code });
    }
    if (result.type === 'error' && result.code === 'spawn_failed'
        && result.launchError?.code === 'CHILD_EXITED_BEFORE_WEBHOOK' && result.launchError.childExit) {
        return `${withCode({ message: t(key), code: result.launchError.code })}\n\n${launchMessage ?? t(key)}`;
    }
    if (result.type !== 'pending' && (key === 'newSession.failedToStart'
        || key === 'connectedServices.diagnostics.body.connected_service_credential_reconnect_required')) {
        // Prefer localized recovery; otherwise retain the launch owner's redacted explanation.
        const cause = result.code === 'spawn_failed' ? result.launchError?.code : undefined;
        const message = presentSessionStartupFailureCauseFromRedactedText(
            cause, undefined, safeCause, codePlacement === 'unknown-only' ? undefined : launchMessage, startupAgentId,
        );
        const presented = presentSessionStartupFailureRecovery([cause])?.message ?? (message !== null && cause !== undefined
            ? codePlacement === 'unknown-only' ? message : withCode({ message, code: cause })
            : withCode({
                // SessionSpawnLaunchErrorV1 carries the producer's redacted launch explanation.
                message: t(key),
                code: launchError?.code ?? sessionSpawnFailureDisplayCode(projectSessionSpawnNewRefusalFailureV1(result)),
            }));
        const defaultFailure = result.code === 'spawn_failed'
            ? result.launchError?.failureCause?.connectedServicesDefault : undefined;
        return defaultFailure ? `${presented}\n\n${defaultFailure.phase}${defaultFailure.catalogReason ? `: ${defaultFailure.catalogReason}` : ''}` : presented;
    }
    return t(key);
}

export type SessionSpawnConnectedAccountRecoveryAction =
    | Readonly<{ kind: 'reconnect'; serviceId: string; profileId: string }>
    | Readonly<{ kind: 'select'; serviceId: string }>;

/** Consumes the admitted requester's remedy; Security owns any subsequent setup review. */
export function presentSessionSpawnNewAgentIsolationFailure(
    result: Exclude<SessionSpawnNewResultV1, Readonly<{ type: 'success' }>>,
    navigate: (href: ReturnType<typeof machinePageHref>) => void,
    alert: typeof import('@/modal').Modal.alert,
    requestId?: string | null,
): boolean {
    const remedy = result.type === 'error' && result.code === 'spawn_failed'
        ? result.launchError?.pluginCodeRefusal?.remedy ?? result.launchError?.agentIsolationRefusal?.remedy : undefined;
    if (!remedy) return false;
    const message = resolveSessionSpawnNewResultFailureMessage(result, requestId);
    if (remedy.kind === 'ask_machine_manager') alert(t('common.error'), message);
    else alert(t('common.error'), message, [
        { text: t('machineDetailPage.subPages.security'), onPress: () => navigate(machinePageHref({
            door: 'rail', target: remedy.target, tab: { id: 'security' },
        })) },
        { text: t('common.cancel'), style: 'cancel' },
    ]);
    return true;
}

/** Shared recovery for fresh-start and Resume credential refusals. */
export function presentSessionCredentialReconnectFailure(
    failure: Readonly<{ errorCode?: string; message: string }>,
    onReconnect: () => void,
    alert: typeof import('@/modal').Modal.alert,
): boolean {
    if (failure.errorCode !== 'connected_service_credential_reconnect_required') return false;
    alert(t('connectedServices.diagnostics.title.connected_service_credential_reconnect_required'), failure.message, [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('connectedServices.detail.actions.reconnect'), onPress: onReconnect },
    ]);
    return true;
}

/** Present the producer's exclusions; account eligibility is never re-evaluated here. */
export function resolveSessionSpawnNewConnectedAccountFailure(
    result: Exclude<SessionSpawnNewResultV1, Readonly<{ type: 'success' }>>,
    serviceTitle?: string | ((serviceId: string) => string),
): Readonly<{ title: string; reasons: string; message: string; actions: readonly SessionSpawnConnectedAccountRecoveryAction[] }> | null {
    const pool = result.type === 'error' && 'launchError' in result ? result.launchError?.connectedAccountPool : undefined;
    if (!pool) return null;
    const counts = connectedServicePoolExclusionCountsText(pool.excluded.map(member => member.reason));
    // The pool owner's own retry times: the earliest one still ahead says when a start can succeed.
    const now = Date.now();
    const nextRetryAtMs = pool.excluded.reduce<number | null>((earliest, member) => typeof member.retryAtMs === 'number'
        && member.retryAtMs > now && (earliest === null || member.retryAtMs < earliest) ? member.retryAtMs : earliest, null);
    const retry = nextRetryAtMs === null ? '' : t('connectedServicesPool.startUnavailableRetryAfter', { time: formatResetAtTime(nextRetryAtMs, now) });
    const reasons = counts && retry ? `${counts}. ${retry}` : counts || retry;
    const reconnect = pool.excluded.find(member => member.reason === 'auth_invalid');
    const actions: SessionSpawnConnectedAccountRecoveryAction[] = [];
    if (reconnect) actions.push({ kind: 'reconnect', serviceId: pool.serviceId, profileId: reconnect.profileId });
    actions.push({ kind: 'select', serviceId: pool.serviceId });
    const service = serviceTitle ? (typeof serviceTitle === 'function' ? serviceTitle(pool.serviceId) : serviceTitle) : null;
    const title = service ? t('connectedServicesPool.startUnavailable', { service, reasons: '' })
        : t('connectedServices.diagnostics.title.no_eligible_group_member');
    return { title, reasons, message: service ? t('connectedServicesPool.startUnavailable', { service, reasons })
        : `${title}${reasons ? `: ${reasons}` : ''}`, actions };
}

export function presentSessionSpawnNewConnectedAccountFailure(
    result: Exclude<SessionSpawnNewResultV1, Readonly<{ type: 'success' }>>,
    resolveServiceTitle: (serviceId: string) => string,
    onRecover: (action: SessionSpawnConnectedAccountRecoveryAction) => void,
    alert: typeof import('@/modal').Modal.alert,
    /** The caller's presented name for a connected account; null when it has none to show. */
    resolveAccountLabel?: (serviceId: string, profileId: string) => string | null,
): boolean {
    const presentation = resolveSessionSpawnNewConnectedAccountFailure(result, resolveServiceTitle);
    if (!presentation) return false;
    // The cause is the title; the body counts why as one sentence and says the draft stays. The
    // recoveries lead (sign-in names the account it reconnects) and Cancel closes the stack.
    alert(presentation.title, presentation.reasons
        ? t('connectedServicesPool.startUnavailableBody', { counts: presentation.reasons })
        : t('connectedServicesPool.startUnavailableDraftKept'), [
        ...presentation.actions.map(action => {
            const account = action.kind === 'reconnect' ? resolveAccountLabel?.(action.serviceId, action.profileId) ?? null : null;
            return {
                text: action.kind === 'select' ? t('connectedServicesPool.useAnotherAccount')
                    : account ? t('connectedServicesPool.signInAccount', { account })
                    : t('connectionStatus.summary.signInAgain'),
                onPress: () => onRecover(action),
            };
        }),
        { text: t('common.cancel'), style: 'cancel' },
    ]);
    return true;
}

/** Present a terminal operation failure through the same localized spawn-failure owner as the direct Action path. */
/** A settled start keeps its typed refusal, so reading it again says what the live refusal said. */
export function resolveSessionSpawnNewOperationFailureMessage(
    operation: Pick<ActionOperationSnapshotV1, 'error' | 'result'>,
): string {
    const refusal = readSessionSpawnNewFailure(operation.result);
    if (refusal) return resolveSessionSpawnNewResultFailureMessage(refusal);
    const failure = operation.error;
    if (!failure) return t('newSession.failedToStart');
    return resolveRequesterAccountMaterialCauseCopy(failure.errorCode, failure.failureCause)
        ?? presentSessionCreationRefusal(failure.errorCode) ?? t('errors.errorWithCode', {
        message: t('newSession.failedToStart'),
        code: sessionSpawnFailureDisplayCode(failure),
    });
}

/** First-input admission is separate from creation; retain its diagnostic without claiming rejection. */
export function resolveSessionSpawnNewInitialInputFailureMessage(
    initialInput: Extract<SessionSpawnNewInitialInputDispositionV1, { status: 'rejected' | 'outcomeUnknown' }>,
    message: string,
): string {
    return t('errors.errorWithCode', { message, code: initialInput.code });
}
