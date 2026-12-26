import { REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { describe, expect, it } from 'vitest';
import { APPROVAL_NOT_SUPPORTED_REASONS_V1, createActionExecuteFailureError, createApprovalNotSupportedFailureV1, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createProviderErrorV1, providerErrorFromRpcFailure, ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';

import { presentProviderError, presentProviderRecoveryAction } from './errorPresentation';

describe('provider error presentation', () => {
    it('shows approval creation recovery for the host refusal carried through a Provider read', () => {
        const refusal = createApprovalNotSupportedFailureV1(APPROVAL_NOT_SUPPORTED_REASONS_V1.requestCreationUnavailable);
        const providerError = providerErrorFromRpcFailure(createActionExecuteFailureError(refusal));
        expect(presentProviderError(providerError)).toMatchObject({
            descriptionKey: 'approvals.requestNotSupported',
            action: null,
            context: { failureCause: refusal.failureCause },
        });
        expect(presentProviderRecoveryAction(providerError, { reviewConnection: true })).toBeNull();
    });
    it('distinguishes catalog, runtime, materialization, settings and connection failures in picker titles', () => {
        const cases = [
            ['provider_probe_response_invalid', 'settingsProviders.errors.probeResponseInvalidTitle'],
            ['provider_agent_runtime_unsupported', 'settingsProviders.errors.agentRuntimeUnsupportedTitle'],
            ['provider_materialization_failed', 'settingsProviders.errors.materializationFailedTitle'],
            ['provider_settings_invalid', 'settingsProviders.errors.connectionInvalidTitle'],
            ['provider_connection_invalid', 'settingsProviders.errors.connectionConfigurationInvalidTitle'],
        ] as const;
        for (const [code, titleKey] of cases) {
            expect(presentProviderError(createProviderErrorV1(code)).titleKey).toBe(titleKey);
        }
    });
    it('presents a refused server save with Retry and retains the closed database cause', () => {
        const failureCause = { phase: 'providers.connections.save', errorCode: 'database_transaction_timeout',
            errorClass: 'Error', httpStatus: 503 } as const;
        expect(presentProviderError(createProviderErrorV1('provider_catalog_unavailable', { failureCause }))).toMatchObject({
            titleKey: 'settingsProviders.errors.saveFailedTitle',
            descriptionKey: 'settingsProviders.errors.saveFailedDescription',
            action: 'retry', context: { failureCause },
        });
    });

    it('offers Retry when the catalog is unavailable without an endpoint refusal', () => {
        expect(presentProviderError(createProviderErrorV1('provider_catalog_unavailable'))).toMatchObject({
            titleKey: 'common.unavailable', descriptionKey: 'errors.tryAgain', action: 'retry',
        });
    });

    it('says the Home cannot be reached when it did not answer, instead of asking to review the settings', () => {
        const cause = (errorCode: string): ActionFailureCauseV1 => ({ phase: 'providers.connections.save', errorCode, errorClass: 'Error', httpStatus: null });
        for (const error of [
            createProviderErrorV1('provider_catalog_unavailable', { failureCause: cause('server_unreachable') }),
            createProviderErrorV1('provider_catalog_unavailable', { failureCause: cause('unreachable') }),
            providerErrorFromRpcFailure(createActionExecuteFailureError({ ok: false, errorCode: 'server_unreachable', error: 'server_unreachable' })),
        ]) expect(presentProviderError(error)).toMatchObject({
            titleKey: 'pluginRuntime.homeUnreachableTitle', descriptionKey: 'pluginRuntime.homeUnreachableReason', action: 'retry',
        });
    });

    it('says the model is missing when the Provider list lacks it, and that the machine is out of date otherwise', () => {
        const failureCause = { phase: 'providers.model_list', errorCode: 'provider_model_not_found', errorClass: 'Error', httpStatus: null } as const;
        const missing = presentProviderError(createProviderErrorV1('provider_model_not_found'));
        expect(presentProviderError(createProviderErrorV1('provider_compatibility_unverified', { failureCause })))
            .toMatchObject({ titleKey: missing.titleKey, descriptionKey: missing.descriptionKey, context: { failureCause } });
        expect(presentProviderError(createProviderErrorV1('provider_compatibility_unverified')).titleKey)
            .toBe('settingsProvidersCollection.machineOutdatedTitle');
    });

    it('names an unresolvable host from the typed probe cause, and keeps the generic sentence otherwise', () => {
        const cause = (errorCode: string): ActionFailureCauseV1 => ({ phase: 'providers.probe.resolve_host', errorCode, errorClass: 'Error', httpStatus: null });
        const unreachable = createProviderErrorV1('provider_endpoint_unreachable');
        expect(presentProviderError({ ...unreachable, failureCause: cause('ENOTFOUND') }).descriptionKey)
            .toBe('settingsProviders.errors.hostNotFoundDescription');
        expect(presentProviderError({ ...unreachable, failureCause: cause('ECONNRESET') }).descriptionKey)
            .toBe(presentProviderError(unreachable).descriptionKey);
    });

    it('names the person\'s own computer when somebody else\'s holds none of their Account', () => {
        const withheld = { phase: 'requester.settings', errorCode: 'requester_account_material_unavailable', errorClass: 'Error',
            httpStatus: null, nativeErrorReason: REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 };
        expect(presentProviderError({ ...createProviderErrorV1('agent_error'), failureCause: withheld }).descriptionKey)
            .toBe('settingsProviders.errors.ownComputerNeededDescription');
    });

    it('classifies stale Account grants separately from stale Machine grants', () => {
        expect(presentProviderError(createProviderErrorV1('provider_account_grant_stale', { connectionId: 'pc_a' })))
            .toMatchObject({ scope: 'account', action: 'review_account_grant', descriptionKey: 'settingsProviders.accountAccessStale' });
        expect(presentProviderError(createProviderErrorV1('provider_machine_grant_stale', { connectionId: 'pc_a', machineId: 'machine-a' })))
            .toMatchObject({ scope: 'machine', action: 'review_machine_grant' });
    });

    it('names the unavailable Machine plugin runtime in the picker and retains the request identity', () => {
        const failureCause = { phase: 'dispatch', errorClass: 'Error',
            errorCode: 'PLUGIN_DAEMON_RUNTIME_UNAVAILABLE', httpStatus: null } as const;
        expect(presentProviderError(createProviderErrorV1('agent_error', {
            machineId: 'machine-a', requestId: 'request-provider-read', failureCause,
        }))).toMatchObject({
            titleKey: 'settingsProviders.errors.pluginRuntimeUnavailableTitle',
            descriptionKey: 'settingsProviders.errors.pluginRuntimeUnavailableDescription',
            context: { machineId: 'machine-a', requestId: 'request-provider-read', failureCause },
        });
        expect(presentProviderError(createProviderErrorV1('agent_error')).titleKey)
            .toBe('settingsProviders.errors.genericTitle');
    });

    it('keeps unavailable keys and Account-only enablement distinct from plugin or connection failures', () => {
        expect(presentProviderError(createProviderErrorV1('provider_secret_unavailable'))).toMatchObject({
            titleKey: 'settingsProviders.errors.secretUnavailableTitle',
            descriptionKey: 'settingsProviders.errors.secretUnavailableDescription', action: 'retry',
        });
        expect(presentProviderError(createProviderErrorV1('provider_account_scope_required'))).toMatchObject({
            titleKey: 'settingsProviders.errors.accountScopeRequiredTitle',
            descriptionKey: 'settingsProviders.errors.accountScopeRequiredDescription', action: 'enable_connection',
        });
    });
    it.each([
        ['source_unavailable', 'secretsSettings.vaultReadUnanswered'],
        ['authentication_required', 'secretsSettings.vaultReadSignIn'],
        ['access_denied', 'secretsSettings.vaultVerifyDenied'],
        ['a_newer_code', 'secretsSettings.vaultReadUnanswered'],
    ])('says what the vault of a linked secret answered: %s', (errorCode, descriptionKey) => {
        expect(presentProviderError(createProviderErrorV1('provider_secret_unavailable', { failureCause: {
            phase: 'secrets.vault_read', errorClass: 'Error', errorCode, httpStatus: null } }))).toMatchObject({
            titleKey: 'settingsProviders.errors.secretUnavailableTitle', descriptionKey, action: 'retry',
        });
    });
    it('identifies unsupported effort without rejecting a compatible Provider and Agent pairing', () => {
        expect(presentProviderError(createProviderErrorV1('provider_model_config_option_unsupported'))).toMatchObject({
            titleKey: 'settingsProviders.errors.effortUnsupportedTitle',
            descriptionKey: 'settingsProviders.errors.effortUnsupportedDescription',
            action: 'choose_model',
        });
    });
    it('presents direct Run inheritance as a credential selection requirement', () => {
        expect(presentProviderError('provider_run_credential_selection_required')).toMatchObject({
            titleKey: 'settingsProviders.errors.runCredentialRequiredTitle',
            descriptionKey: 'settingsProviders.errors.runCredentialRequiredDescription',
            action: 'choose_connection', severity: 'warning',
        });
        expect(presentProviderError('provider_credential_transport_unavailable').titleKey)
            .toBe('settingsProviders.errors.credentialUnsupportedTitle');
    });
    it('asks for a model when the launch owner requires an explicit choice', () => {
        expect(presentProviderError(createProviderErrorV1('model_selection_required'))).toMatchObject({
            titleKey: 'newSession.selectModelTitle', descriptionKey: 'newSession.selectModelDescription',
            action: 'choose_model', severity: 'warning',
        });
    });

    it.each([
        ['model_not_granted', 'session.pendingMessages.admissionRejected.modelNotGranted', 'settingsProviders.errors.actions.chooseModel', 'choose_model'],
        ['permission_mode_not_granted', 'session.pendingMessages.admissionRejected.permissionModeNotGranted', 'settingsProviders.errors.actions.reviewAccountGrant', 'review_account_grant'],
    ] as const)('presents %s as a grant refusal rather than a Provider outage', (code, titleKey, descriptionKey, action) => {
        expect(presentProviderError(createProviderErrorV1(code))).toMatchObject({
            titleKey, descriptionKey, action, severity: 'warning',
        });
    });

    it('maps stable provider errors to actionable translation keys', () => {
        expect(presentProviderError('provider_secret_missing')).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.secretMissingTitle',
            descriptionKey: 'settingsProviders.errors.secretMissingDescription',
            action: 'add_secret',
        }));
        expect(presentProviderError('provider_not_enabled_on_machine').descriptionKey)
            .toBe('settingsProviders.errors.notEnabledOnMachineDescription');
        expect(presentProviderError('provider_contribution_unavailable').titleKey)
            .toBe('settingsProviders.errors.sourceUnavailableTitle');
    });

    it('distinguishes unsupported Agent runtimes while retaining connection review', () => {
        expect(presentProviderError('provider_agent_runtime_unsupported')).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.agentRuntimeUnsupportedTitle',
            descriptionKey: 'settingsProviders.errors.incompatibleDescription',
            action: 'review_connection',
        }));
    });

    it('keeps machine transport and managed-daemon guidance distinct from endpoint and generic runtime copy', () => {
        expect(presentProviderError(createProviderErrorV1('provider_machine_unavailable', { machineId: 'machine-a' }))).toMatchObject({
            titleKey: 'settingsProviders.errors.machineUnavailableTitle',
            descriptionKey: 'settingsProviders.errors.machineUnavailableDescription',
            action: 'retry',
        });
        expect(presentProviderError(createProviderErrorV1('provider_machine_unavailable', { connectionId: 'pc_work' }))).toMatchObject({
            titleKey: 'common.unavailable',
            descriptionKey: 'settingsProviders.errors.ownComputerNeededDescription',
            action: 'retry',
        });
        expect(presentProviderError('provider_managed_requires_daemon')).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.managedRequiresDaemonTitle',
            descriptionKey: 'settingsProviders.errors.managedRequiresDaemonDescription',
            action: 'review_connection',
        }));
    });

    it('presents materialization failures as connection review rather than restart continuity', () => {
        expect(presentProviderError('provider_materialization_failed')).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.materializationFailedTitle',
            descriptionKey: 'settingsProviders.errors.genericDescription',
            action: 'review_connection',
        }));
    });

    it('does not send a person to their connection when the computer itself could not prepare the Agent', () => {
        const cause = { phase: 'dispatch', errorClass: 'Error', errorCode: null, httpStatus: null } as const;
        const fault = createProviderErrorV1('provider_materialization_failed', { connectionId: 'pc_work', failureCause: cause });
        expect(presentProviderError(fault)).toMatchObject({
            titleKey: 'settingsProviders.errors.materializationFailedTitle',
            descriptionKey: 'settingsProviders.errors.preparationFaultDescription', action: null,
        });
        expect(presentProviderRecoveryAction(fault, { reviewConnection: true })).toBeNull();
        // A cause with a code of its own, such as a refused address, can still be the connection's.
        expect(presentProviderError(createProviderErrorV1('provider_materialization_failed', { connectionId: 'pc_work',
            failureCause: { ...cause, errorCode: 'ECONNREFUSED' } }))).toMatchObject({ action: 'review_connection' });
    });

    it('presents connection revision conflicts as reload-and-review rather than access loss', () => {
        expect(presentProviderError('provider_connection_changed')).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.connectionChangedTitle',
            descriptionKey: 'settingsProviders.errors.connectionChangedDescription',
            action: 'review_connection',
            severity: 'neutral',
        }));
    });

    it('presents an invalid RPC response as a contract failure rather than an unreachable Provider endpoint', () => {
        const presentation = presentProviderError(createProviderErrorV1('provider_rpc_response_invalid'));

        expect(presentation).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.rpcResponseInvalidTitle',
            descriptionKey: 'settingsProviders.errors.rpcResponseInvalidDescription',
            action: 'retry',
            severity: 'neutral',
        }));
        expect(presentation.titleKey).not.toBe('settingsProviders.errors.unreachableTitle');
        expect(presentation.descriptionKey).not.toBe('settingsProviders.errors.unreachableDescription');
    });

    it.each([
        ['machine_offline', 'settingsProviders.errors.machineOfflineTitle', 'settingsProviders.errors.machineOfflineDescription', 'retry'],
        ['agent_unavailable', 'settingsProviders.errors.machineUnavailableTitle', 'settingsProviders.errors.machineUnavailableDescription', 'review_connection'],
        ['agent_timeout', 'settingsProviders.errors.machineTimeoutTitle', 'settingsProviders.errors.machineTimeoutDescription', 'retry'],
        ['agent_error', 'settingsProviders.errors.genericTitle', 'settingsProviders.errors.genericDescription', 'review_connection'],
    ] as const)('presents %s with distinct transport guidance', (code, titleKey, descriptionKey, action) => {
        expect(presentProviderError(createProviderErrorV1(code))).toEqual(expect.objectContaining({
            titleKey,
            descriptionKey,
            action,
        }));
    });

    it('presents an unknown mutation outcome as review-only rather than replayable', () => {
        const presentation = presentProviderError(createProviderErrorV1('provider_rpc_mutation_outcome_unknown', {
            connectionId: 'pc_work',
            machineId: 'machine-a',
        }));

        expect(presentation).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.mutationOutcomeUnknownTitle',
            descriptionKey: 'settingsProviders.errors.mutationOutcomeUnknownDescription',
            action: 'review_current_state',
            severity: 'warning',
            context: { connectionId: 'pc_work', machineId: 'machine-a' },
        }));
    });

    it('does not expose unknown transport or daemon prose', () => {
        expect(presentProviderError('secret=do-not-render')).toEqual(expect.objectContaining({
            titleKey: 'settingsProviders.errors.genericTitle',
            descriptionKey: 'settingsProviders.errors.genericDescription',
            action: null,
        }));
    });

    it('preserves typed recovery context without exposing arbitrary payload fields', () => {
        expect(presentProviderError(createProviderErrorV1('provider_machine_grant_stale', {
            connectionId: 'pc_work',
            machineId: 'machine-a',
        }))).toEqual(expect.objectContaining({
            severity: 'warning',
            action: 'review_machine_grant',
            context: { connectionId: 'pc_work', machineId: 'machine-a' },
        }));
    });

    it('says that only the owner can do it when the computer keeps an operation to its owner', () => {
        const refused = createProviderErrorV1('provider_endpoint_unavailable', { connectionId: 'pc_work', machineId: 'machine-a',
            failureCause: { phase: 'execution_authorization', errorClass: 'Error', errorCode: 'custodian_only', httpStatus: 403 } });
        expect(presentProviderError(refused)).toMatchObject({ descriptionKey: 'errors.custodianOnly', action: null, severity: 'warning' });
        expect(presentProviderRecoveryAction(refused, { retry: true })).toBeNull();
    });

    it('uses danger severity for credential and invalid-connection failures', () => {
        expect(presentProviderError(createProviderErrorV1('provider_endpoint_unauthorized')).severity).toBe('danger');
        expect(presentProviderError(createProviderErrorV1('provider_connection_invalid')).severity).toBe('danger');
    });

    it('has an explicit presentation for every stable provider error code', () => {
        for (const code of ProviderErrorCodeV1Schema.options) {
            const presentation = presentProviderError(code);
            expect(presentation.titleKey, code).toBeTruthy();
            expect(presentation.descriptionKey, code).toBeTruthy();
            expect(presentProviderError(code), code).not.toEqual({
                titleKey: 'settingsProviders.errors.genericTitle',
                descriptionKey: 'settingsProviders.errors.genericDescription',
                action: null,
            });
        }
    });

    it.each([
        ['provider_feature_disabled', {}, {}, 'settingsProviders.errors.actions.reviewFeatures'],
        ['provider_connection_not_found', {}, {}, 'settingsProviders.errors.actions.chooseConnection'],
        ['provider_contribution_unavailable', {}, {}, 'settingsProviders.errors.actions.restorePlugin'],
        ['provider_connection_disabled', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.enableConnection'],
        ['provider_account_grant_stale', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.reviewAccountGrant'],
        ['provider_not_enabled_on_machine', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.enableOnMachine'],
        ['provider_machine_grant_stale', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.reviewMachineGrant'],
        ['provider_compatibility_unverified', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.chooseModel'],
        ['provider_secret_missing', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.addSecret'],
        ['provider_credential_transport_unavailable', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.reviewCredentialTransport'],
        ['provider_probe_response_invalid', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.reviewConnection'],
        ['provider_endpoint_unreachable', {}, { retry: true }, 'settingsProviders.errors.actions.retry'],
        ['provider_endpoint_unauthorized', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.replaceSecret'],
        ['provider_model_not_found', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.chooseModel'],
        ['provider_model_unloaded', { connectionId: 'pc_a', modelLoadAvailable: true }, { loadModel: true }, 'settingsProviders.errors.actions.loadModel'],
        ['provider_binding_changed', {}, { reviewAndRestart: true }, 'settingsProviders.errors.actions.reviewAndRestart'],
        ['provider_probe_authorization_invalid', {}, { retry: true }, 'settingsProviders.errors.actions.restartProbe'],
        ['provider_settings_limit_exceeded', {}, {}, 'settingsProviders.errors.actions.reduceProviderSettings'],
        ['provider_profile_migration_source_changed', { sourceProfileId: 'profile-a' }, {}, 'settingsProviders.errors.actions.reviewProfileMigration'],
        ['provider_rpc_mutation_outcome_unknown', { connectionId: 'pc_a' }, {}, 'settingsProviders.errors.actions.reviewCurrentState'],
    ] as const)('presents exact actionable copy for %s', (code, context, availability, expectedTitleKey) => {
        expect(presentProviderRecoveryAction(createProviderErrorV1(code, context), availability)).toEqual({
            titleKey: expectedTitleKey,
        });
    });

    it('does not present an action that would no-op without its required context or callback', () => {
        expect(presentProviderRecoveryAction(createProviderErrorV1('provider_secret_missing'), {})).toBeNull();
        expect(presentProviderRecoveryAction(createProviderErrorV1('provider_endpoint_unreachable'), {})).toBeNull();
        expect(presentProviderRecoveryAction(createProviderErrorV1('provider_binding_changed'), {})).toBeNull();
        expect(presentProviderRecoveryAction(createProviderErrorV1('provider_profile_migration_source_changed'), {})).toBeNull();
    });
});
