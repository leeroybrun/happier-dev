import { t } from '@/text';
import { alertActionFailure } from '@/utils/errors/alertActionFailure';
import { ActionFailureCauseV1Schema, isActionTurnedOffErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { PluginDiagnosticDataV1Schema, PluginDiagnosticRemediationV1Schema } from '@happier-dev/protocol/daemon/pluginContributionIntrospection';
import { resolvePluginDiagnosticRemediationMessage } from '@/components/settings/plugins/diagnostics/pluginDiagnosticRemediation';
import { MACHINE_RPC_UNREACHABLE_ERROR_CODE, readRpcErrorCode, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { normalizeLegacyConnectedServiceUxDiagnosticCode } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import type { OauthAuthorizationDenial } from '@happier-dev/protocol/connect/oauthAuthorizationResponse';
import { ConnectedAccountOAuthDenialDiagnosticSchema } from '@happier-dev/protocol/connect/connectedAccountDaemonRpcV1';

type ErrorLike = Readonly<{
    code?: unknown;
    message?: unknown;
    status?: unknown;
    generation?: unknown;
    resetAtMs?: unknown;
    diagnostic?: unknown;
    details?: unknown;
    requestId?: unknown;
    failureCause?: unknown;
}>;

function asErrorLike(error: unknown): ErrorLike {
    return error && typeof error === 'object' ? error as ErrorLike : {};
}

export function resolveConnectedAccountOAuthDenialReason(denial: OauthAuthorizationDenial): string {
    return denial.error === 'access_denied' ? t('capabilities.connectedAccountCallback.cancelledTitle')
        : denial.errorDescription?.trim() || t('capabilities.connectedAccountCallback.deniedBody');
}

export function readConnectedAccountOAuthDenialReason(error: unknown): string | null {
    const failure = asErrorLike(error);
    if (failure.code !== 'connected_account_oauth_denied') return null;
    const diagnostic = ConnectedAccountOAuthDenialDiagnosticSchema.safeParse(failure.diagnostic);
    return diagnostic.success ? resolveConnectedAccountOAuthDenialReason(diagnostic.data.denial) : null;
}

export function readConnectedServiceSettingsErrorRequestId(error: unknown): string | undefined {
    const requestId = asErrorLike(error).requestId;
    return typeof requestId === 'string' ? requestId : undefined;
}

export function alertConnectedServiceSettingsFailure(error: unknown): void {
    const cause = ActionFailureCauseV1Schema.safeParse(asErrorLike(error).failureCause);
    const code = readConnectedServiceSettingsErrorDetailsCode(error);
    const reason = resolveConnectedServiceSettingsErrorMessage(error);
    alertActionFailure({
        reason: isActionTurnedOffErrorCode(code) ? resolveActionExecutionErrorMessage(error, reason) : reason,
        code,
        requestId: readConnectedServiceSettingsErrorRequestId(error),
        ...(cause.success ? { failureCause: cause.data } : {}),
    });
}

export function readConnectedServiceSettingsErrorDetailsCode(error: unknown): string | null {
    const errorLike = asErrorLike(error);
    if (errorLike.diagnostic !== null && typeof errorLike.diagnostic === 'object'
        && 'code' in errorLike.diagnostic && typeof errorLike.diagnostic.code === 'string'
        && errorLike.diagnostic.code.trim().length > 0) {
        return errorLike.diagnostic.code;
    }
    return readConnectedServiceSettingsErrorCode(error);
}

export function readConnectedServiceSettingsErrorCode(error: unknown): string | null {
    const errorLike = asErrorLike(error);
    if (typeof errorLike.code === 'string' && errorLike.code.trim().length > 0) {
        return errorLike.code;
    }
    const rpcCode = readRpcErrorCode(error);
    if (rpcCode) return rpcCode;
    if (typeof errorLike.message === 'string' && (/^connect[_a-z0-9]+$/i.test(errorLike.message)
        || errorLike.message === 'saved-secret-unavailable')) {
        return errorLike.message;
    }
    return null;
}

export function resolveConnectedServiceSettingsErrorRecovery(error: unknown): 'edit' | 'retry' {
    const status = asErrorLike(error).status;
    return status === 'rejected' || status === 'reconnectRequired' ? 'edit' : 'retry';
}

/** What an unavailable service reported about itself. */
export function readConnectedServiceSettingsErrorDiagnostic(error: unknown) {
    return PluginDiagnosticDataV1Schema.safeParse(asErrorLike(error).diagnostic).data;
}

/** The account a repeated Connect found already there, named by the credential settlement owner. */
export function readAlreadyConnectedAccountId(error: unknown): string | null {
    if (readConnectedServiceSettingsErrorCode(error) !== 'connected_account_already_connected') return null;
    const details = readConnectedServiceSettingsErrorDiagnostic(error)?.details;
    return details && typeof details === 'object' && 'accountId' in details && typeof details.accountId === 'string' ? details.accountId : null;
}

/** A missing project is saved Account configuration, not an expired sign-in. */
export function resolveConnectedAccountRepair(code: string | undefined): 'configuration' | undefined {
    return code === 'vercel_project_required' ? 'configuration' : undefined;
}

export function isConnectedServiceRuntimeCooldownError(error: unknown): boolean {
    return readConnectedServiceSettingsErrorCode(error) === 'connect_group_profile_runtime_cooldown';
}

export function readConnectedServiceRuntimeCooldownResetAtMs(error: unknown): number | null {
    const value = asErrorLike(error).resetAtMs;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function formatResetAt(error: unknown): string {
    const resetAtMs = readConnectedServiceRuntimeCooldownResetAtMs(error);
    return resetAtMs === null ? t('connectedServices.errors.unknownResetTime') : new Date(resetAtMs).toLocaleString();
}

/**
 * A refused or unavailable sign-in's typed cause: its message, then its remediation when it carries one.
 * The authentication owner redacts these structured probe messages; transport Error.message stays outside
 * this display contract, and a message that only repeats its code, or that the host itself wrote, stays in Details.
 */
function readAuthenticationCauseMessage(errorLike: ErrorLike): string | null {
    const details = errorLike.details;
    const actionDiagnostic = PluginDiagnosticDataV1Schema.safeParse(details && typeof details === 'object' && 'diagnostic' in details ? details.diagnostic : undefined);
    if (!actionDiagnostic.success && errorLike.status !== 'rejected' && errorLike.status !== 'unavailable') return null;
    const diagnostic = actionDiagnostic.success ? actionDiagnostic.data : errorLike.diagnostic;
    if (diagnostic === null || typeof diagnostic !== 'object' || !('message' in diagnostic) || typeof diagnostic.message !== 'string') return null;
    const message = diagnostic.message.trim();
    if (!message || 'code' in diagnostic && message === diagnostic.code) return null;
    // The host's own failures use the connected_account_ namespace; their message is an internal
    // detail (a plugin activation failure, a transport fault), so the typed copy for the code leads.
    if ('code' in diagnostic && typeof diagnostic.code === 'string' && diagnostic.code.startsWith('connected_account_')) return null;
    // The wire carries the closed remediation union; one renderer owns its copy.
    const remediation = resolvePluginDiagnosticRemediationMessage(
        PluginDiagnosticRemediationV1Schema.safeParse('remediation' in diagnostic ? diagnostic.remediation : undefined).data);
    return remediation ? `${message} ${remediation}` : message;
}

/**
 * What the failing step was doing. `load`: reading a sign-in (its description, its form, a waiting
 * attempt) — nothing was changed, so an unexplained failure there says the sign-in couldn't load.
 */
export type ConnectedServiceSettingsErrorContext =
    | Readonly<{ phase: 'load'; serviceName: string }>
    /** `usage`: reading or refreshing an account's usage; an unexplained failure says usage couldn't refresh. */
    | Readonly<{ phase: 'usage' }>
    | Readonly<{ phase: 'oauthCompletion' }>;

export function resolveConnectedServiceSettingsErrorMessage(error: unknown, context?: ConnectedServiceSettingsErrorContext): string {
    const errorLike = asErrorLike(error);
    const rawCode = readConnectedServiceSettingsErrorCode(error);
    const code = rawCode === null ? null : normalizeLegacyConnectedServiceUxDiagnosticCode(rawCode);
    const unexplained = context?.phase === 'load'
        ? t('connectedServices.errors.signInLoadFailed', { service: context.serviceName })
        : context?.phase === 'usage'
            ? t('connectedServices.errors.quotaRefreshFailed')
            : t('connectedServices.errors.generic');
    // The typed cause names what actually failed, so it wins over any generic copy for the code.
    const cause = readAuthenticationCauseMessage(errorLike);
    if (cause) return cause;

    switch (code) {
        case 'share_record_unavailable':
            return t('teams.credentials.share.notSaved');
        case 'connected_account_machine_required':
            return t('settingsPlugins.registriesNoMachine');
        case '-32081':
        case 'auth_failure':
            return t('connectedServices.errors.quotaRefreshNoLogin');
        case '-32082':
            return t('connectedServices.errors.quotaRefreshMintFailed');
        case '-32080':
        case 'provider_backoff':
            return t('connectedServices.errors.quotaRefreshRateLimited');
        case 'action_account_scope_changed':
            return t('connectedServices.errors.accountConfigurationChanged');
        case 'connected_account_purpose_catalog_unavailable':
            return t('connectedServices.errors.catalogDefaultsUnavailable');
        case 'unauthorized':
            return t('connectedServices.errors.catalogSignInRequired');
        case 'forbidden':
            return t('connectedServices.errors.accountAccessUnavailable');
        case 'ownership_unproven':
            return t('connectedServices.errors.quotaOwnershipUnproven', {});
        case 'unreachable':
            return t('errors.connectedAccountsUnavailable');
        case 'account-inconsistent':
        case 'account-mode-mismatch':
        case 'encryption-material-unavailable':
            return t('connectedServices.errors.catalogEncryptionUnavailable');
        case 'invalid-stored-content':
            return t('connectedServices.errors.catalogContentUnreadable');
        case 'invalid-reference':
        case 'saved-secret-unavailable':
            return t('connectedServices.errors.catalogSecretUnavailable');
        // The chosen secret can't be read, or its value isn't what this service's field takes.
        case 'connected_account_credential_secret_unavailable':
            return t('connectedServices.errors.accountSavedSecretUnusable');
        case 'cancelled':
            return t('connectedServices.errors.catalogCancelled');
        case RPC_ERROR_CODES.FORBIDDEN:
            return t('connectedServices.errors.accountSharedMachineUnavailable');
        case 'connected_account_browser_sign_in_machine_unavailable':
            return t('connectedServices.errors.browserSignInMachineUnavailable');
        case 'cli_update_required':
            return t('connectedServices.errors.browserSignInMachineUpdateRequired');
        case 'connected_account_browser_sign_in_machine_reconnecting':
            return t('connectedServices.errors.browserSignInMachineReconnecting');
        case 'connected_account_sign_in_machine_restricted':
            return t('connectedServices.errors.signInMachineRestricted');
        case 'plugin_account_execution_unavailable':
        case 'plugin_ui_declaration_pending':
        case 'plugin_ui_declaration_invalid':
        case 'plugin_release_unavailable':
            return t('sessionDrafts.availability.pluginUnavailable');
        case 'connected_account_runtime_generation_changed':
        case 'connected_account_producer_result_stale':
            return t('connectedServices.errors.accountRuntimeChanged');
        case MACHINE_RPC_UNREACHABLE_ERROR_CODE:
        case RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE:
            return context?.phase === 'oauthCompletion'
                ? t('connectedServices.errors.oauthCompletionNotSent')
                : t('connectedServices.errors.accountMachineUnavailable');
        case 'connected_account_daemon_unavailable':
        case 'connected_account_daemon_owner_unavailable':
        case 'connected_account_daemon_runtime_unavailable':
        case 'connected_account_runtime_unavailable':
        case 'connected_account_peer_operation_admission_unavailable':
            return t('connectedServices.errors.accountMachineUnavailable');
        case 'connected_account_app_service_unavailable':
        case 'artifact_source_unavailable':
            return t('connectedServices.errors.accountAppServiceUnavailable');
        case 'connect_quotas_not_found':
        case 'connected_account_service_unavailable':
        case 'connected_account_service_description_unavailable':
        case 'connected_account_options_unavailable':
        case 'connected_account_control_unavailable':
        case 'connected_account_authentication_mode_unavailable':
        case 'connected_account_authentication_operation_unavailable':
        case 'connected_account_attempt_internal_unavailable':
        case 'connected_account_attempt_unavailable':
        case 'connected_account_attempt_discovery_unavailable':
        case 'connected_account_producer_context_unavailable':
        case 'connected_account_configuration_target_unavailable':
        case 'connected_account_purpose_binding_owner_unavailable':
        case 'connected_account_materialization_consumer_unavailable':
        case 'connected_account_request_auth_unavailable':
        case 'connected_account_request_auth_backoff_unavailable':
        case 'connected_account_request_auth_http_port_unavailable':
        case 'connected_account_session_binding_unavailable':
        case 'connected_account_launch_environment_purpose_unavailable':
        case 'connected_account_launch_file_environment_purpose_unavailable':
        case 'connected_account_purpose_unavailable':
            return t('connectedServices.errors.accountServiceUnavailable');
        case 'unsupported':
        case 'connect_credential_unsupported_format':
        case 'connect_group_runtime_fallback_unsupported':
        case 'connected_account_legacy_operation_unsupported':
        case 'connected_account_v4_operation_unsupported':
        case 'connected_account_service_identity_unsupported':
        case 'connected_account_v4_contract_unavailable':
        case 'connected_account_v4_contract_violation':
        case 'connected_account_capability_indeterminate':
        case 'connected_account_daemon_response_invalid':
        case 'connected_account_producer_result_invalid':
        case 'connected_account_credential_conflict_response_invalid':
        case 'connected_account_group_conflict_response_invalid':
            return t('connectedServices.errors.accountOperationUnsupported');
        case 'connected_account_configuration_required':
        case 'connected_account_configured_origins_unavailable':
            return t('connectedServices.errors.accountConfigurationRequired');
        case 'scope-retired':
        case 'account-not-found':
        case 'conflict':
        case 'settings-conflict':
        case 'source-version-conflict':
        case 'connected_account_configuration_changed':
        case 'connected_account_configuration_stale':
        case 'connected_account_configuration_consequence_stale':
        case 'connected_account_configuration_settings_conflict':
        case 'connected_account_credential_changed':
        case 'connected_account_settlement_conflict':
        case 'connected_account_device_transaction_conflict':
        case 'connected_account_attempt_transaction_conflict':
        case 'connected_account_configuration_revision_unavailable':
            return t('connectedServices.errors.accountConfigurationChanged');
        case 'outcome_unknown':
        case 'connected_account_authentication_outcome_unknown':
        case 'connected_account_settlement_outcome_unknown':
        case 'connected_account_configuration_settings_outcome_unknown':
        case 'connected_account_revoke_outcome_unknown':
        case 'connected_account_provider_operation_interrupted':
        case 'connected_account_late_evidence_unavailable':
        case 'connected_account_authentication_reconciliation_unavailable':
        case 'connected_account_configuration_consequence_unavailable':
        case 'connected_account_configuration_atomic_service_settlement_unavailable':
        case 'connected_account_request_auth_activation_failed':
        case 'connected_account_session_binding_activation_failed':
        case RPC_ERROR_CODES.OUTCOME_UNKNOWN:
            return t('connectedServices.errors.accountStateUncertain');
        case 'connect_authentication_mode_mismatch':
        case 'connect_oauth_state_mismatch':
        case 'connect_oauth_timeout':
        case 'connect_oauth_invalid_grant':
        case 'connect_oauth_missing_refresh_token':
        case 'connect_reconnect_required':
        case 'connected_account_attempt_expired':
        case 'connected_account_attempt_not_found':
        case 'connected_account_attempt_cancelled':
        case 'connected_account_attempt_phase_mismatch':
        case 'connected_account_authentication_mode_mismatch':
        case 'connected_account_device_authorization_expired':
        case 'connected_account_device_transaction_invalid':
        case 'connected_account_device_transaction_unavailable':
        case 'connected_account_oauth_authorization_interrupted':
        case 'connected_account_oauth_transaction_invalid':
        case 'connected_account_oauth_transaction_unavailable':
        case 'connected_account_attempt_transaction_not_found':
        case 'connected_account_configuration_settings_cancelled':
            return t('connectedServices.errors.accountAuthenticationRestartRequired');
        case 'connected_account_attempt_in_progress':
        case 'connected_account_attempt_capacity_exhausted':
        case 'connected_account_attempt_configuration_capacity_exhausted':
        case 'connected_account_attempt_cleanup_pending':
        case 'connected_account_configuration_settings_locked':
        case 'connected_account_request_auth_capability_lock_timeout':
            return t('connectedServices.errors.accountOperationBusy');
        case 'connect_credential_invalid':
        case 'connect_oauth_exchange_failed':
        case 'connected_account_authentication_rejected':
        case 'connected_account_manual_fields_invalid':
        case 'connected_account_oauth_completion_invalid':
        case 'connected_account_provider_result_invalid':
        case 'connected_account_identity_unavailable':
            return t('connectedServices.errors.accountAuthenticationRejected');
        case 'account_availability_not_loaded':
        case 'connected_account_authentication_unavailable':
            return t('connectedServices.errors.accountAuthenticationUnavailable');
        case 'connect_reconnect_provider_identity_mismatch':
        case 'connected_account_reconnect_identity_mismatch':
        case 'connected_account_reconnect_provider_identity_mismatch':
        case 'connected_account_settlement_identity_mismatch':
        case 'connected_account_configuration_target_mismatch':
        case 'connected_account_canonical_session_identity_conflict':
        case 'connected_account_purpose_resolution_account_mismatch':
        case 'connected_account_purpose_resolution_service_mismatch':
        case 'connected_account_scm_hosting_purpose_consumer_identity_mismatch':
            return t('connectedServices.errors.accountIdentityMismatch');
        case 'connected_account_session_binding_already_active':
        case 'connected_account_session_binding_duplicate_purpose':
        case 'connected_account_session_binding_undeclared_purpose':
        case 'connected_account_session_binding_duplicate_binding':
        case 'connected_account_session_binding_direct_material_origin_mismatch':
        case 'connected_account_session_binding_duplicate_direct_material_origin':
        case 'connected_account_execution_run_binding_already_active':
        case 'connected_account_execution_run_binding_duplicate_purpose':
        case 'connected_account_execution_run_binding_undeclared_purpose':
        case 'connected_account_execution_run_binding_duplicate_binding':
        case 'connected_account_execution_run_binding_direct_material_origin_mismatch':
        case 'connected_account_execution_run_binding_duplicate_direct_material_origin':
        case 'connected_account_agent_catalog_observation_binding_already_active':
        case 'connected_account_agent_catalog_observation_binding_duplicate_purpose':
        case 'connected_account_agent_catalog_observation_binding_undeclared_purpose':
        case 'connected_account_agent_catalog_observation_binding_duplicate_binding':
        case 'connected_account_agent_catalog_observation_binding_consumer_mismatch':
        case 'connected_account_agent_catalog_observation_binding_direct_material_consumer_unsupported':
        case 'connected_account_operation_binding_already_active':
        case 'connected_account_operation_binding_duplicate_purpose':
        case 'connected_account_operation_binding_undeclared_purpose':
        case 'connected_account_operation_binding_duplicate_binding':
        case 'connected_account_operation_binding_consumer_mismatch':
        case 'connected_account_operation_binding_direct_material_origin_mismatch':
        case 'connected_account_operation_binding_duplicate_direct_material_origin':
        case 'connected_account_operation_binding_direct_material_consumer_unsupported':
        case 'connected_account_managed_provider_operation_binding_already_active':
        case 'connected_account_managed_provider_operation_binding_duplicate_purpose':
        case 'connected_account_managed_provider_operation_binding_undeclared_purpose':
        case 'connected_account_managed_provider_operation_binding_duplicate_binding':
        case 'connected_account_managed_provider_operation_binding_consumer_mismatch':
        case 'connected_account_managed_provider_operation_binding_direct_material_consumer_unsupported':
        case 'connected_account_ambiguous':
        case 'connected_account_attempt_identity_forbidden':
        case 'connected_account_configuration_read_only':
        case 'connected_account_request_auth_capability_path_unsafe':
        case 'connected_account_request_auth_capability_scope_invalid':
        case 'connected_account_purpose_projection_conflicting_scope':
        case 'connected_account_purpose_reconciliation_consumer_mismatch':
        case 'connected_account_purpose_reconciliation_duplicate_consumer':
        case 'connected_account_purpose_reconciliation_duplicate_purpose':
        case 'connected_account_agent_purpose_consumer_identity_missing':
        case 'connected_account_session_binding_snapshot_invalid':
        case 'connected_account_session_binding_snapshot_duplicate_binding':
        case 'connected_account_session_binding_snapshot_duplicate_purpose':
        case 'connected_account_session_binding_snapshot_undeclared_purpose':
        case 'connected_account_session_binding_scope_duplicate_purpose':
        case 'connected_account_session_binding_scope_subject_id_required':
        case 'connected_account_session_binding_session_id_required':
        case 'connected_account_execution_run_binding_agent_id_required':
        case 'connected_account_execution_run_binding_run_id_required':
        case 'connected_account_execution_run_binding_runner_pid_required':
        case 'connected_account_agent_catalog_observation_binding_operation_id_required':
        case 'connected_account_operation_binding_operation_id_required':
        case 'connected_account_managed_provider_operation_binding_identity_required':
        case 'connected_account_managed_provider_operation_binding_operation_id_required':
            return t('connectedServices.errors.accountAccessUnavailable');
        case 'connected_account_configuration_unavailable':
            return errorLike.status === 'unavailable'
                ? t('connectedServices.errors.accountServiceUnavailable')
                : context?.phase === 'load' ? unexplained : t('connectedServices.errors.accountSaveUnavailable');
        case 'connect_credential_seal_unavailable':
        case 'connected_account_configuration_atomic_persistence_unavailable':
        case 'connected_account_configuration_persistence_unavailable':
        case 'connected_account_persistence_unavailable':
        case 'connected_account_device_settlement_persistence_unavailable':
        case 'connected_account_oauth_settlement_persistence_unavailable':
        case 'connected_account_oauth_transaction_persistence_unavailable':
        case 'connected_account_configuration_settings_unavailable':
        case 'connected_account_attempt_transaction_storage_mode_mismatch':
        case 'connected_account_attempt_transaction_unreadable':
        case 'connected_account_revoke_unavailable':
        case 'source-currentness-unavailable':
        case 'source-transfer-unavailable':
        case 'not_dispatched':
        case 'authority-not-confirmed':
        case 'database_transaction_conflict_exhausted':
        case 'database_transaction_timeout':
        case 'database_connection_unavailable':
            return t('connectedServices.errors.accountSaveUnavailable');
        case 'connect_credential_not_found':
        case 'connected_account_not_found':
            return t('connectedServices.errors.profileNotFound');
        case 'connect_oauth_invalid_client':
        case 'connected_account_configuration_invalid':
        case 'connected_account_configuration_secret_field_invalid':
        case 'connected_account_configuration_settings_invalid':
        case 'connected_account_settlement_configuration_invalid':
        case 'connected_account_attempt_transaction_contract_invalid':
        case 'connected_account_attempt_transaction_expiry_invalid':
            return t('connectedServices.account.configurationInvalid');
        case 'connect_credential_referenced_by_group':
            return t('connectedServices.errors.credentialReferencedByGroup');
        case 'connected_account_already_connected':
            return t('connectedServices.errors.accountAlreadyConnected');
        case 'connect_credential_mutation_superseded':
            return t('connectedServices.errors.generic');
        case 'connect_group_profile_runtime_cooldown':
            return t('connectedServices.errors.runtimeCooldown', { time: formatResetAt(error) });
        case 'connect_group_generation_conflict':
        case 'connect_group_incarnation_conflict':
        case 'connect_group_runtime_state_revision_conflict':
        case 'connect_group_source_revision_conflict':
            return typeof errorLike.generation === 'number'
                ? t('connectedServices.errors.generationConflictWithGeneration', { generation: errorLike.generation })
                : t('connectedServices.errors.generationConflict');
        case 'connect_group_generation_required':
        case 'connect_group_runtime_state_revision_required':
            return t('connectedServices.errors.generationRequired');
        case 'connect_group_not_found':
            return t('connectedServices.errors.groupNotFound');
        case 'connect_group_member_not_found':
            return t('connectedServices.errors.groupMemberNotFound');
        case 'connect_group_member_profile_not_found':
            return t('connectedServices.errors.profileNotFound');
        case 'connect_group_active_profile_not_member':
            return t('connectedServices.errors.activeProfileNotMember');
        case 'connect_group_fallback_disabled':
            return t('connectedServices.errors.fallbackDisabled');
        case 'connect_group_duplicate_member':
        case 'connect_group_member_already_exists':
            return t('connectedServices.errors.duplicateMember');
        case 'connect_group_already_exists':
            return t('connectedServices.errors.groupAlreadyExists');
        case 'connect_group_invalid':
            return t('connectedServices.errors.invalidGroup');
        case 'connected_service_request_failed':
            break;
        default: {
            const catalogHttpStatus = /^connected_account_catalog_http_(\d{3})$/.exec(code ?? '')?.[1];
            if (catalogHttpStatus) return t('connectedServices.errors.requestFailedWithStatus', { status: Number(catalogHttpStatus) });
            if (errorLike.status === 'reconnectRequired') return t('connectedServices.errors.accountAuthenticationRestartRequired');
            if (errorLike.status === 'outcomeUnknown') return t('connectedServices.errors.accountStateUncertain');
            if (errorLike.status === 'rejected') return t('connectedServices.errors.accountAuthenticationRejected');
            if (errorLike.status === 'unavailable') {
                return code === null && readConnectedServiceSettingsErrorDetailsCode(error) !== null
                    ? t('connectedServices.errors.accountAuthenticationUnavailable')
                    : t('connectedServices.errors.accountServiceUnavailable');
            }
            if (code) return unexplained;
        }
    }

    if (typeof errorLike.status === 'number') {
        return t('connectedServices.errors.requestFailedWithStatus', { status: errorLike.status });
    }
    return unexplained;
}

export function resolveConnectedServiceRuntimeCooldownOverrideBody(error: unknown): string {
    return t('connectedServices.errors.runtimeCooldownOverrideBody', { time: formatResetAt(error) });
}
