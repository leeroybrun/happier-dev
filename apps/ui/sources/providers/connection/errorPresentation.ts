import {
    createProviderErrorV1,
    ProviderErrorCodeV1Schema,
    ProviderErrorV1Schema,
    type ProviderErrorCodeV1,
    type ProviderErrorV1,
    type ProviderRecoveryActionV1,
} from '@happier-dev/protocol/providers/errors';

import { isProviderPreparationFaultV1 } from '@happier-dev/protocol/providers/refusalTextV1';
import { REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { PluginSecretSourceFailureV1Schema, SAVED_SECRET_VAULT_READ_PHASE_V1, type PluginSecretSourceFailureV1 } from '@happier-dev/protocol/plugins/contributions/secretSources';
import type { ConnectedServiceCredentialKindRecovery } from '@happier-dev/protocol/connect/connectedServiceCredentialKind';
import type { TranslationKeyNoParams } from '@/text';
import { isMachineCustodyRefusal, resolveApprovalNotSupportedDescriptionKey } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import { SERVER_UNREACHABLE_ERROR_CODE } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { canDispatchProviderRecoveryAction, type ProviderRecoveryAvailability } from './recovery';

export type ProviderErrorPresentation = Readonly<{
    titleKey: TranslationKeyNoParams;
    descriptionKey: TranslationKeyNoParams;
    action: ProviderRecoveryActionV1 | null;
    severity: 'neutral' | 'warning' | 'danger';
    /** The grant being repaired; independent of the Machine currently inspected. */
    scope: 'account' | 'machine' | null;
    context: Readonly<{
        requestId?: string;
        failureCause?: ProviderErrorV1['failureCause'];
        connectionId?: string;
        connectedAccountTarget?: ProviderErrorV1['connectedAccountTarget'];
        machineId?: string;
        sourceProfileId?: string;
        retryAfterMs?: number;
    }>;
}>;

type ProviderErrorCopy = Pick<ProviderErrorPresentation, 'titleKey' | 'descriptionKey'>;

export const PROVIDER_CREDENTIAL_KIND_RECOVERY_DESCRIPTION_KEYS = {
    refresh_sign_in: 'connectedServices.diagnostics.body.refreshSignInForCredentialKind',
    reconnect_token: 'connectedServices.diagnostics.body.reconnectTokenForCredentialKind',
    refresh_sign_in_or_reconnect_token: 'connectedServices.diagnostics.body.refreshSignInOrReconnectTokenForCredentialKind',
} as const satisfies Record<ConnectedServiceCredentialKindRecovery, TranslationKeyNoParams>;

const PRESENTATIONS = Object.freeze({
    connected_service_credential_reconnect_required: {
        titleKey: 'connectedServices.diagnostics.title.connected_service_credential_reconnect_required',
        descriptionKey: 'connectedServices.diagnostics.body.connected_service_credential_reconnect_required',
    },
    model_not_granted: {
        titleKey: 'session.pendingMessages.admissionRejected.modelNotGranted',
        descriptionKey: 'settingsProviders.errors.actions.chooseModel',
    },
    model_selection_required: {
        titleKey: 'newSession.selectModelTitle',
        descriptionKey: 'newSession.selectModelDescription',
    },
    permission_mode_not_granted: {
        titleKey: 'session.pendingMessages.admissionRejected.permissionModeNotGranted',
        descriptionKey: 'settingsProviders.errors.actions.reviewAccountGrant',
    },
    provider_secret_missing: {
        titleKey: 'settingsProviders.errors.secretMissingTitle',
        descriptionKey: 'settingsProviders.errors.secretMissingDescription',
    },
    provider_secret_unavailable: {
        titleKey: 'settingsProviders.errors.secretUnavailableTitle',
        descriptionKey: 'settingsProviders.errors.secretUnavailableDescription',
    },
    provider_account_scope_required: {
        titleKey: 'settingsProviders.errors.accountScopeRequiredTitle',
        descriptionKey: 'settingsProviders.errors.accountScopeRequiredDescription',
    },
    provider_not_enabled_on_machine: {
        titleKey: 'settingsProviders.errors.notEnabledOnMachineTitle',
        descriptionKey: 'settingsProviders.errors.notEnabledOnMachineDescription',
    },
    provider_own_machine_required: {
        titleKey: 'common.unavailable',
        descriptionKey: 'settingsProviders.errors.ownMachineRequiredDescription',
    },
    provider_connection_disabled: {
        titleKey: 'settingsProviders.errors.disabledTitle',
        descriptionKey: 'settingsProviders.errors.disabledDescription',
    },
    provider_endpoint_unreachable: {
        titleKey: 'settingsProviders.errors.unreachableTitle',
        descriptionKey: 'settingsProviders.errors.unreachableDescription',
    },
    provider_connection_not_found: {
        titleKey: 'settingsProviders.errors.notFoundTitle',
        descriptionKey: 'settingsProviders.errors.notFoundDescription',
    },
    provider_connection_changed: {
        titleKey: 'settingsProviders.errors.connectionChangedTitle',
        descriptionKey: 'settingsProviders.errors.connectionChangedDescription',
    },
    provider_contribution_unavailable: {
        titleKey: 'settingsProviders.errors.sourceUnavailableTitle',
        descriptionKey: 'settingsProviders.errors.sourceUnavailableDescription',
    },
    provider_feature_disabled: {
        titleKey: 'settingsProviders.errors.featureDisabledTitle',
        descriptionKey: 'settingsProviders.errors.featureDisabledDescription',
    },
    provider_endpoint_auth_required: {
        titleKey: 'settingsProviders.errors.secretMissingTitle',
        descriptionKey: 'settingsProviders.errors.secretMissingDescription',
    },
    provider_endpoint_unauthorized: {
        titleKey: 'settingsProviders.errors.unauthorizedTitle',
        descriptionKey: 'settingsProviders.errors.unauthorizedDescription',
    },
    provider_endpoint_rate_limited: {
        titleKey: 'settingsProviders.errors.rateLimitedTitle',
        descriptionKey: 'settingsProviders.errors.rateLimitedDescription',
    },
    provider_account_grant_stale: {
        titleKey: 'settingsProviders.errors.accessChangedTitle',
        descriptionKey: 'settingsProviders.accountAccessStale',
    },
    provider_machine_grant_stale: {
        titleKey: 'settingsProviders.errors.accessChangedTitle',
        descriptionKey: 'settingsProviders.errors.accessChangedDescription',
    },
    provider_incompatible_with_agent: {
        titleKey: 'settingsProviders.errors.incompatibleTitle',
        descriptionKey: 'settingsProviders.errors.incompatibleDescription',
    },
    model_context_window_required: {
        titleKey: 'settingsProviders.models.contextWindow',
        descriptionKey: 'settingsProviders.compatibility.reasons.modelContextWindowRequired',
    },
    // Only an older Machine service still refuses a model for this; the current one starts it.
    provider_compatibility_unverified: {
        titleKey: 'settingsProvidersCollection.machineOutdatedTitle',
        descriptionKey: 'settingsProvidersCollection.machineOutdatedDescription',
    },
    provider_credential_transport_unavailable: {
        titleKey: 'settingsProviders.errors.credentialUnsupportedTitle',
        descriptionKey: 'settingsProviders.errors.credentialUnsupportedDescription',
    },
    provider_run_credential_selection_required: {
        titleKey: 'settingsProviders.errors.runCredentialRequiredTitle',
        descriptionKey: 'settingsProviders.errors.runCredentialRequiredDescription',
    },
    provider_endpoint_unavailable: {
        titleKey: 'settingsProviders.errors.unreachableTitle',
        descriptionKey: 'settingsProviders.errors.unreachableDescription',
    },
    provider_machine_unavailable: {
        titleKey: 'settingsProviders.errors.machineUnavailableTitle',
        descriptionKey: 'settingsProviders.errors.machineUnavailableDescription',
    },
    machine_offline: {
        titleKey: 'settingsProviders.errors.machineOfflineTitle',
        descriptionKey: 'settingsProviders.errors.machineOfflineDescription',
    },
    agent_unavailable: {
        titleKey: 'settingsProviders.errors.machineUnavailableTitle',
        descriptionKey: 'settingsProviders.errors.machineUnavailableDescription',
    },
    agent_timeout: {
        titleKey: 'settingsProviders.errors.machineTimeoutTitle',
        descriptionKey: 'settingsProviders.errors.machineTimeoutDescription',
    },
    agent_error: {
        titleKey: 'settingsProviders.errors.genericTitle',
        descriptionKey: 'settingsProviders.errors.genericDescription',
    },
    provider_catalog_unavailable: {
        titleKey: 'common.unavailable',
        descriptionKey: 'errors.tryAgain',
    },
    provider_probe_capacity_exhausted: {
        titleKey: 'settingsProviders.errors.probeCapacityTitle',
        descriptionKey: 'settingsProviders.errors.probeCapacityDescription',
    },
    provider_rpc_response_invalid: {
        titleKey: 'settingsProviders.errors.rpcResponseInvalidTitle',
        descriptionKey: 'settingsProviders.errors.rpcResponseInvalidDescription',
    },
    provider_rpc_mutation_outcome_unknown: {
        titleKey: 'settingsProviders.errors.mutationOutcomeUnknownTitle',
        descriptionKey: 'settingsProviders.errors.mutationOutcomeUnknownDescription',
    },
    provider_probe_response_invalid: {
        titleKey: 'settingsProviders.errors.probeResponseInvalidTitle',
        descriptionKey: 'settingsProviders.errors.genericDescription',
    },
    provider_model_not_found: {
        titleKey: 'settingsProviders.errors.modelNotFoundTitle',
        descriptionKey: 'settingsProviders.errors.modelNotFoundDescription',
    },
    provider_model_config_option_unsupported: {
        titleKey: 'settingsProviders.errors.effortUnsupportedTitle',
        descriptionKey: 'settingsProviders.errors.effortUnsupportedDescription',
    },
    provider_model_unloaded: {
        titleKey: 'settingsProviders.errors.modelUnloadedTitle',
        descriptionKey: 'settingsProviders.errors.modelUnloadedDescription',
    },
    provider_authorization_changed: {
        titleKey: 'settingsProviders.errors.accessChangedTitle',
        descriptionKey: 'settingsProviders.errors.accessChangedDescription',
    },
    share_again_required: {
        titleKey: 'teams.credentials.share.againWaiting',
        descriptionKey: 'teams.credentials.share.askAgain',
    },
    shared_connection_changed: {
        titleKey: 'teams.credentials.share.connectionChanged',
        descriptionKey: 'teams.credentials.share.askAgain',
    },
    shared_connection_off: {
        titleKey: 'teams.credentials.share.connectionOff',
        descriptionKey: 'teams.credentials.share.connectionOffAsk',
    },
    share_record_unavailable: {
        titleKey: 'teams.credentials.sessionDeniedTitle',
        descriptionKey: 'teams.credentials.share.memberCheckFailed',
    },
    provider_binding_changed: {
        titleKey: 'settingsProviders.errors.restartRequiredTitle',
        descriptionKey: 'settingsProviders.errors.restartRequiredDescription',
    },
    provider_switch_unsupported: {
        titleKey: 'settingsProviders.errors.restartRequiredTitle',
        descriptionKey: 'settingsProviders.errors.restartRequiredDescription',
    },
    provider_agent_runtime_unsupported: {
        titleKey: 'settingsProviders.errors.agentRuntimeUnsupportedTitle',
        descriptionKey: 'settingsProviders.errors.incompatibleDescription',
    },
    runner_entrypoint_unavailable: {
        titleKey: 'common.unavailable',
        descriptionKey: 'settingsProviders.errors.runnerEntrypointUnavailableDescription',
    },
    provider_managed_requires_daemon: {
        titleKey: 'settingsProviders.errors.managedRequiresDaemonTitle',
        descriptionKey: 'settingsProviders.errors.managedRequiresDaemonDescription',
    },
    provider_materialization_failed: {
        titleKey: 'settingsProviders.errors.materializationFailedTitle',
        descriptionKey: 'settingsProviders.errors.genericDescription',
    },
    provider_probe_authorization_invalid: {
        titleKey: 'settingsProviders.errors.probeExpiredTitle',
        descriptionKey: 'settingsProviders.errors.probeExpiredDescription',
    },
    provider_settings_limit_exceeded: {
        titleKey: 'settingsProviders.errors.settingsLimitTitle',
        descriptionKey: 'settingsProviders.errors.settingsLimitDescription',
    },
    provider_settings_invalid: {
        titleKey: 'settingsProviders.errors.connectionInvalidTitle',
        descriptionKey: 'settingsProviders.errors.connectionInvalidDescription',
    },
    provider_connection_invalid: {
        titleKey: 'settingsProviders.errors.connectionConfigurationInvalidTitle',
        descriptionKey: 'settingsProviders.errors.connectionInvalidDescription',
    },
    provider_profile_migration_source_changed: {
        titleKey: 'settingsProviders.errors.migrationChangedTitle',
        descriptionKey: 'settingsProviders.errors.migrationChangedDescription',
    },
    provider_profile_migration_source_not_found: {
        titleKey: 'settingsProviders.errors.migrationMissingTitle',
        descriptionKey: 'settingsProviders.errors.migrationMissingDescription',
    },
    provider_profile_migration_conflict: {
        titleKey: 'settingsProviders.errors.migrationConflictTitle',
        descriptionKey: 'settingsProviders.errors.migrationConflictDescription',
    },
} satisfies Record<ProviderErrorCodeV1, ProviderErrorCopy>);

const GENERIC: ProviderErrorPresentation = Object.freeze({
    titleKey: 'settingsProviders.errors.genericTitle',
    descriptionKey: 'settingsProviders.errors.genericDescription',
    action: null,
    severity: 'danger',
    scope: null,
    context: {},
});

const DANGER_CODES: ReadonlySet<ProviderErrorCodeV1> = new Set([
    'provider_endpoint_unauthorized',
    'provider_probe_response_invalid',
    'provider_settings_invalid',
    'provider_connection_invalid',
    'provider_credential_transport_unavailable',
]);

const RECOVERY_ACTION_TITLE_KEYS = {
    review_features: 'settingsProviders.errors.actions.reviewFeatures',
    choose_connection: 'settingsProviders.errors.actions.chooseConnection',
    restore_plugin: 'settingsProviders.errors.actions.restorePlugin',
    enable_connection: 'settingsProviders.errors.actions.enableConnection',
    review_account_grant: 'settingsProviders.errors.actions.reviewAccountGrant',
    enable_on_machine: 'settingsProviders.errors.actions.enableOnMachine',
    review_machine_grant: 'settingsProviders.errors.actions.reviewMachineGrant',
    review_compatibility: 'settingsProviders.errors.actions.chooseModel',
    add_secret: 'settingsProviders.errors.actions.addSecret',
    review_credential_transport: 'settingsProviders.errors.actions.reviewCredentialTransport',
    review_connection: 'settingsProviders.errors.actions.reviewConnection',
    retry: 'settingsProviders.errors.actions.retry',
    replace_secret: 'settingsProviders.errors.actions.replaceSecret',
    choose_model: 'settingsProviders.errors.actions.chooseModel',
    load_model: 'settingsProviders.errors.actions.loadModel',
    review_and_restart: 'settingsProviders.errors.actions.reviewAndRestart',
    restart_probe: 'settingsProviders.errors.actions.restartProbe',
    reduce_provider_settings: 'settingsProviders.errors.actions.reduceProviderSettings',
    review_profile_migration: 'settingsProviders.errors.actions.reviewProfileMigration',
    review_current_state: 'settingsProviders.errors.actions.reviewCurrentState',
} as const satisfies Record<ProviderRecoveryActionV1, TranslationKeyNoParams>;

function severityFor(error: ProviderErrorV1): ProviderErrorPresentation['severity'] {
    if (DANGER_CODES.has(error.code)) return 'danger';
    return error.retryable ? 'neutral' : 'warning';
}

/** A refusal no Provider setting can fix: the reason itself, without a repair. */
function resolveRefusalDescriptionKey({ code, failureCause }: ProviderErrorV1): TranslationKeyNoParams | null {
    // Nothing about the connection helps here: the sentence says which computer to choose.
    if (code === 'provider_own_machine_required') return PRESENTATIONS[code].descriptionKey;
    return isMachineCustodyRefusal(undefined, failureCause) ? 'errors.custodianOnly'
        : resolveApprovalNotSupportedDescriptionKey(failureCause?.errorCode, failureCause);
}

const VAULT_READ_DESCRIPTION_KEYS = {
    source_unavailable: 'secretsSettings.vaultReadUnanswered',
    acquisition_failed: 'secretsSettings.vaultReadUnanswered',
    cancelled: 'secretsSettings.vaultReadUnanswered',
    native_unavailable: 'secretsSettings.vaultReadSignIn',
    authentication_required: 'secretsSettings.vaultReadSignIn',
    access_denied: 'secretsSettings.vaultVerifyDenied',
    not_found: 'secretsSettings.vaultVerifyDenied',
    rate_limited: 'secretsSettings.vaultVerifyRateLimited',
} as const satisfies Record<PluginSecretSourceFailureV1['code'], TranslationKeyNoParams>;

/** A linked Saved Secret whose vault gave no value: what the vault said, not what to do in Happier. */
function resolveVaultReadDescriptionKey({ failureCause }: ProviderErrorV1): TranslationKeyNoParams | null {
    if (failureCause?.phase !== SAVED_SECRET_VAULT_READ_PHASE_V1) return null;
    const code = PluginSecretSourceFailureV1Schema.shape.code.safeParse(failureCause.errorCode);
    return VAULT_READ_DESCRIPTION_KEYS[code.success ? code.data : 'source_unavailable'];
}

export function presentProviderError(input: unknown): ProviderErrorPresentation {
    const full = ProviderErrorV1Schema.safeParse(input);
    const codeCandidate = typeof input === 'object' && input !== null && 'code' in input
        ? (input as { code?: unknown }).code
        : input;
    const code = ProviderErrorCodeV1Schema.safeParse(codeCandidate);
    let error: ProviderErrorV1;
    if (full.success) error = full.data;
    else if (code.success) error = createProviderErrorV1(code.data);
    else return GENERIC;
    const needsManagedSetup = error.code === 'provider_connection_invalid'
        && error.reason === 'managed_purpose_bindings_missing';
    const context = {
        ...(error.requestId ? { requestId: error.requestId } : {}),
        ...(error.failureCause ? { failureCause: error.failureCause } : {}),
        ...(error.connectionId ? { connectionId: error.connectionId } : {}),
        ...(error.connectedAccountTarget ? { connectedAccountTarget: error.connectedAccountTarget } : {}),
        ...(error.machineId ? { machineId: error.machineId } : {}),
        ...(error.sourceProfileId ? { sourceProfileId: error.sourceProfileId } : {}),
        ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
    };
    const refusalDescriptionKey = resolveRefusalDescriptionKey(error);
    if (refusalDescriptionKey) return {
        titleKey: 'common.unavailable', descriptionKey: refusalDescriptionKey,
        action: null, severity: 'warning', scope: null, context,
    };
    const vaultReadDescriptionKey = resolveVaultReadDescriptionKey(error);
    return {
        ...PRESENTATIONS[error.code],
        ...(error.code === 'provider_machine_unavailable' && !error.machineId ? {
            titleKey: 'common.unavailable' as const,
            descriptionKey: 'settingsProviders.errors.ownComputerNeededDescription' as const,
        } : {}),
        ...(isProviderPreparationFaultV1(error) ? { descriptionKey: 'settingsProviders.errors.preparationFaultDescription' as const } : {}),
        ...(vaultReadDescriptionKey ? {
            titleKey: 'settingsProviders.errors.secretUnavailableTitle' as const, descriptionKey: vaultReadDescriptionKey,
        } : {}),
        ...(error.credentialKindRecovery ? {
            titleKey: 'common.unavailable' as const,
            descriptionKey: PROVIDER_CREDENTIAL_KIND_RECOVERY_DESCRIPTION_KEYS[error.credentialKindRecovery],
        } : {}),
        ...(needsManagedSetup ? {
            titleKey: 'settingsProviders.local.configureManaged' as const,
            descriptionKey: 'settingsProviders.local.configureManagedDescription' as const,
        } : {}),
        ...(error.code === 'provider_catalog_unavailable' && error.failureCause?.phase === 'providers.connections.save' ? {
            titleKey: 'settingsProviders.errors.saveFailedTitle' as const,
            descriptionKey: 'settingsProviders.errors.saveFailedDescription' as const,
        } : {}),
        // The Home itself did not answer: no Provider setting is wrong. The Account catalog read names it `unreachable`.
        ...(error.failureCause?.errorCode === SERVER_UNREACHABLE_ERROR_CODE
            || error.code === 'provider_catalog_unavailable' && error.failureCause?.errorCode === 'unreachable' ? {
            titleKey: 'pluginRuntime.homeUnreachableTitle' as const,
            descriptionKey: 'pluginRuntime.homeUnreachableReason' as const,
        } : {}),
        ...(error.failureCause?.errorCode === 'PLUGIN_DAEMON_RUNTIME_UNAVAILABLE' ? {
            titleKey: 'settingsProviders.errors.pluginRuntimeUnavailableTitle' as const,
            descriptionKey: 'settingsProviders.errors.pluginRuntimeUnavailableDescription' as const,
        } : {}),
        ...(error.failureCause?.errorCode === 'provider_model_not_found' ? PRESENTATIONS.provider_model_not_found : {}),
        ...(error.failureCause?.errorCode === 'credential_snapshot_unavailable' ? {
            titleKey: 'connectedServices.errors.profileNotFound' as const,
        } : {}),
        // A typed transport cause that names the fix replaces the generic sentence (an unknown host: the Base URL).
        ...(error.failureCause?.errorCode === 'ENOTFOUND' ? { descriptionKey: 'settingsProviders.errors.hostNotFoundDescription' as const } : {}),
        // Somebody else's computer holds none of this person's Account.
        ...(error.failureCause && 'nativeErrorReason' in error.failureCause
            && error.failureCause.nativeErrorReason === REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 ? {
                titleKey: 'common.unavailable' as const, descriptionKey: 'settingsProviders.errors.ownComputerNeededDescription' as const } : {}),
        ...(error.failureCause?.errorCode === 'machine_manage_required' ? { descriptionKey: 'toolView.actionOutcome.cause.machineManageRequired' as const } : {}),
        ...(error.failureCause?.phase === 'execution_authorization'
            && 'nativeErrorReason' in error.failureCause
            && error.failureCause.nativeErrorReason === SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 ? {
            descriptionKey: 'settingsProviders.errors.restrictedMachineSavedConnectionDescription' as const,
        } : {}),
        action: isProviderPreparationFaultV1(error) ? null : error.action,
        severity: needsManagedSetup ? 'neutral' : severityFor(error),
        scope: error.action === 'review_account_grant' ? 'account'
            : error.action === 'review_machine_grant' ? 'machine' : null,
        context,
    };
}

export function presentProviderRecoveryAction(
    input: unknown,
    availability: ProviderRecoveryAvailability,
): Readonly<{ titleKey: TranslationKeyNoParams }> | null {
    const parsed = ProviderErrorV1Schema.safeParse(input);
    if (!parsed.success
        || resolveRefusalDescriptionKey(parsed.data)
        || isProviderPreparationFaultV1(parsed.data)
        || !canDispatchProviderRecoveryAction(parsed.data, availability)) return null;
    return { titleKey: RECOVERY_ACTION_TITLE_KEYS[parsed.data.action] };
}
