import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { describeProviderRefusalV1, describeUnreadableConnectionKeyV1 } from '@happier-dev/protocol/providers/refusalTextV1';
import { AccountModeDowngradeUnverifiedError } from '@happier-dev/sync-client';
import { REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { describe, expect, it } from 'vitest';
import { DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { createDeploymentEnvironmentOwnerDeployRefusalV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { PluginError } from '@happier-dev/plugin-sdk';
import { RPC_ERROR_CODES, RpcError } from '@happier-dev/protocol/rpcErrors';
import { ExternalActionHttpErrorSchema, projectExternalActionHttpFailureV1 } from '@happier-dev/protocol/actions/externalActionHttpError';
import { projectPluginUiOpenSurfaceFailureCauseV1, PluginUiPresentActionFailureRequestV1Schema } from '@happier-dev/protocol/plugins/ui/client';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { completeSpawnActionResult } from '@happier-dev/protocol/actions/executor/resultProjection';
import { ServerScopedTransportUnavailableError } from '@/sync/runtime/homeCarrier';
import { HappyError } from '@/utils/errors/errors';
import { AccountRecipientKeyUnavailableError } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { actionTargetUnavailable } from '@happier-dev/protocol/actions/actionExecutionResult';
import { refuseActionOnSessionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { withExecutionRunStartFailureDetails } from '@happier-dev/protocol/execution/runs/responseSchemas';

import { getPreferredLanguage, preloadTranslations, setPreferredLanguageFromSettings, t } from '@/text';

import { presentActionExecutionFailure, presentPluginSettingSaveFailure, resolveActionExecutionErrorMessage, resolveActionExecutionFailureMessage, resolveActionExecutionFailureTitle } from './resolveActionExecutionFailureMessage';
import { resolveSessionSpawnNewResultFailureMessage } from './sessionSpawnFailurePresentation';

describe('Action failure presentation', () => {
    it('says a plugin Action is turned off and where to change it, also behind a host code of denied', () => {
        const expected = t('actionConfirmations.turnedOffUnnamedMessage');
        // The Session Board's front door hands on the reason; a plugin page hears "denied" with the reason beside it.
        for (const failure of [{ errorCode: 'plugin_action_disabled' },
            { errorCode: 'denied', details: { reason: 'plugin_action_disabled', actionId: 'acme.tasks/actions/move' } }]) {
            expect(presentActionExecutionFailure({ ok: false, ...failure }).reason).toBe(expected);
        }
        expect(presentActionExecutionFailure({ ok: false, errorCode: 'denied' }).reason).toBe(t('errors.permissionDenied'));
    });

    it('localizes a typed webhook enrollment refusal and preserves other feature refusals', async () => {
        await preloadTranslations('de');
        const previous = getPreferredLanguage();
        const failure = { ok: false as const, errorCode: 'feature_unavailable',
            message: 'Plugin webhooks are off on this Home. A Home owner can turn them on in Home settings, under Features.' };
        const failureCause = { phase: 'heartbeat.endpoint.enroll', errorClass: 'AxiosError' as const,
            errorCode: failure.errorCode, httpStatus: 404 };
        try {
            setPreferredLanguageFromSettings('de');
            const presentation = presentActionExecutionFailure({ ...failure, failureCause });
            expect(presentation.reason).toBe(
                'Plugin-Webhooks sind auf diesem Home ausgeschaltet. Ein Home-Eigentümer kann sie in den Home-Einstellungen unter Funktionen einschalten.',
            );
            expect(presentation.technicalDetails).toEqual(expect.arrayContaining([
                expect.objectContaining({ key: 'code', value: 'feature_unavailable' }),
                expect.objectContaining({ key: 'causePhase', value: 'heartbeat.endpoint.enroll' }),
            ]));
            expect(presentation.technicalDetails.filter(fact => fact.value === 'feature_unavailable')).toHaveLength(1);
            expect(presentation.technicalDetails).not.toContainEqual(expect.objectContaining({ key: 'errorClass' }));
            expect(presentActionExecutionFailure({ ...failure, failureCause: { ...failureCause, phase: 'deployment.feature.read' } }).reason)
                .toBe(failure.message);
            expect(presentActionExecutionFailure(failure).reason).toBe(failure.message);
        } finally {
            setPreferredLanguageFromSettings(previous);
        }
    });
    it("tells a guest that this Agent's Sessions move only between their own computers", () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'handoff_guest_unsupported',
            error: 'An OpenCode conversation can only be moved from and to your own computer.' }, 'Fallback'))
            .toBe(t('sessionHandoff.failure.guestAgent'));
    });

    it('says that Happier did not answer on a cloud computer that is on but whose start was not confirmed', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'native_boot_unconfirmed', error: 'native_boot_unconfirmed',
            failureCause: { phase: 'machines.managed.power.set', errorClass: 'SystemTaskExecutionError', errorCode: 'remote_command_failed', httpStatus: null } },
        'Fallback', { closedCodesOnly: true })).toBe(t('errors.daemonUnavailableBody'));
    });

    it('says that the server of a folder is out of reach, not an internal sentence', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'workspace_target_unavailable',
            error: 'The server this folder is on can’t be reached' }, 'Fallback', { closedCodesOnly: true })).toBe(t('files.pane.workspaceUnavailableReason'));
    });

    it('says that a request could not be authorized instead of its code', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' }, 'Fallback'))
            .toBe(t('session.startFailure.cause.admission_unavailable'));
    });

    it('says to take over a conversation begun outside first, not that it is gone', () => {
        const said = resolveActionExecutionFailureMessage({ ok: false, errorCode: 'session_input_target_unavailable', error: 'x',
            failureCause: { phase: 'session.message.target_takeover', errorClass: 'Error', errorCode: 'takeover_required', httpStatus: null } }, 'fallback');
        expect(said).toMatch(/take it over first/i);
    });

    it('says an API token is gone when the Home no longer has the selected one', () => {
        expect(presentActionExecutionFailure({ ok: false, errorCode: 'api_token_required', error: 'api_token_required' }, 'Fallback').reason)
            .toBe(t('approvalProfileConnections.failure.connectionGone'));
    });
    it('explains why an approval could not be saved and preserves its typed cause', () => {
        const failure = {
            ok: false as const,
            ...normalizeActionExecutorThrownError(
                new AccountRecipientKeyUnavailableError('encryption_inconsistent'),
                'approval.artifact_create',
            ),
            requestId: 'approval-attempt',
            effectAttempted: false,
        };
        const presentation = presentActionExecutionFailure(failure, 'Fallback');
        expect(presentation.reason).toMatch(/encryption.*another.*device/i);
        expect(presentation.technicalDetails).toEqual(expect.arrayContaining([
            expect.objectContaining({ key: 'requestId', value: failure.requestId }),
            expect.objectContaining({ key: 'causePhase', value: 'approval.artifact_create' }),
            expect.objectContaining({ key: 'reason', value: 'encryption_inconsistent' }),
        ]));
    });

    it('offers signed-in App recovery when a legacy host supplies no capability reason', () => {
        const code = 'approvals_not_supported';
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Fallback'))
            .toMatch(/request approval.*signed in/i);
    });

    it.each([
        ['approval.artifact_create', 'request_creation_unavailable', /request approval.*signed in/i],
        ['approval.artifact_create', 'requester_sign_in_required', /request approval.*signed in/i],
        ['approval.continuation', 'continuation_unavailable', /continue.*approval.*Open Happier/i],
    ])('presents the current host refusal from %s with reason %s', (phase, nativeErrorReason, guidance) => {
        const errorCode = 'approvals_not_supported';
        const failure = { ok: false, errorCode, error: errorCode, failureCause: {
            phase, errorClass: 'Error', errorCode, httpStatus: null, nativeErrorReason,
        } };
        expect(resolveActionExecutionFailureMessage(failure, 'Fallback')).toMatch(guidance);
    });

    it('distinguishes withheld Reviewer settings from a failed Settings read in a Review start result', () => {
        const code = 'account_role_overrides_unavailable';
        const runStart = { v: 1, runCreation: 'noRunCreated' };
        const envelope = (failure: object) => ({ ok: true, result: { results: [{ ok: false, ...failure }] } });
        const result = (reason: string) => envelope({ errorCode: code, error: code, details: { reason, executionRunStart: runStart } });
        const withheldCode = 'requester_account_material_unavailable';
        const withheld = { errorCode: withheldCode, error: withheldCode,
            details: { executionRunStart: runStart },
            failureCause: { phase: 'requester.settings', errorClass: 'Error', errorCode: withheldCode,
                httpStatus: null, nativeErrorReason: REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } };
        const review = { reviewStart: true };
        const withheldReviewCopy = "Reviews on someone else's Machine aren't available yet with an encrypted Account. Run this one on your own Machine.";
        expect(resolveActionExecutionFailureMessage(envelope(withheld), t('common.requestFailed'), review))
            .toBe(withheldReviewCopy);
        expect(resolveActionExecutionFailureMessage({ ok: false, ...withheld }, t('common.requestFailed'), review))
            .toBe(withheldReviewCopy);
        // Outside a Review start the withheld refusal keeps its earlier presentation.
        expect(resolveActionExecutionFailureMessage(envelope(withheld), t('common.requestFailed')))
            .not.toBe(withheldReviewCopy);
        expect(resolveActionExecutionFailureMessage(result('source-unavailable'), t('common.requestFailed')))
            .toBe(t('workflows.problem.accountRolesUnavailable'));
        expect(resolveActionExecutionFailureMessage(result('credentials-unavailable'), t('common.requestFailed')))
            .toBe(t('workflows.problem.accountRolesUnavailable'));
    });

    it('names the Role that could not go to another computer and says why', () => {
        const details = { roleLeftOut: { roleId: 'my-planner', name: 'My planner', reason: 'library_document' } };
        const message = resolveActionExecutionFailureMessage({ ok: false, errorCode: 'role_target_unavailable', error: 'role_target_unavailable', details }, 'fallback');
        expect(message).toBe(t('workflows.problem.roleLeftOut.library_document', { role: 'My planner' }));
        expect(message).toContain('My planner');
    });

    it.each(['codex_reset_credit_sign_in_required', 'codex_reset_credit_native_login_required'])(
        'presents the Codex login repair on a settled Action for %s', (code) => {
            const expected = t('newSession.codexCloud.signInRequired');
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'fallback'))
                .toBe(expected);
            expect(resolveActionExecutionErrorMessage({ code }, '', { closedCodesOnly: true })).toBe(expected);
        });

    it('says that the computer lacks the sign-in when a Run can\'t start in a guest\'s own Session there', () => {
        const refusal = { ...refuseActionOnSessionWithoutRequesterSignInV1(), details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') };
        expect(resolveActionExecutionFailureMessage(refusal, 'fallback')).toBe(t('errors.sessionOnOthersMachineUnavailable'));
    });

    it('names a typed Session id that opens no Session, rather than a missing artifact', () => {
        expect(resolveActionExecutionErrorMessage({ errorCode: 'session_not_found' }, '', { closedCodesOnly: true }))
            .toBe(t('errors.sessionNotFound'));
    });

    it('says how to repair a computer whose key is not confirmed yet, for any Action', () => {
        const failure = (recovery: string) => ({ ok: false, errorCode: 'installation_key_unbound', error: 'installation_key_unbound',
            details: { machineId: 'machine-7', recovery } });
        const shown = resolveActionExecutionFailureMessage(failure('restart_daemon'), 'Request failed.');
        expect(shown).toContain('recovery key');
        expect(shown).toContain('pair the computer again');
        // Telemetry setup has its own repair and keeps its caller's sentence.
        expect(resolveActionExecutionFailureMessage(failure('telemetry_setup'), 'Request failed.')).toBe('Request failed.');
    });

    it('names the missing Session behind choices that come from a Session (walkthrough Narrator)', () => {
        const reason = resolveActionExecutionErrorMessage({ errorCode: 'session_not_selected' }, '', { closedCodesOnly: true });
        expect(reason).not.toBe('');
        expect(reason).toBe(t('errors.sessionNotSelected'));
    });

    it('explains why a reset credit was left unused when Codex has no reset time', () => {
        const code = 'codex_reset_credit_window_unavailable';
        const expected = t('session.usageLimitRecovery.resetCreditWindowUnavailable');
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'fallback')).toBe(expected);
        expect(resolveActionExecutionErrorMessage({ code }, 'fallback', { closedCodesOnly: true })).toBe(expected);
    });
    it('names the existing Account recovery step for unfinished recipient enrollment', () => {
        const project = (reason: 'encryption_setup_required' | 'encryption_inconsistent') =>
            resolveActionExecutionFailureMessage({ ok: false,
                ...normalizeActionExecutorThrownError(new AccountRecipientKeyUnavailableError(reason)) }, 'fallback');
        expect(project('encryption_setup_required')).toContain(t('navigation.restoreWithSecretKey'));
        expect(project('encryption_setup_required')).toContain(t('errors.clientRequired'));
        expect(project('encryption_inconsistent')).not.toContain(t('navigation.restoreWithSecretKey'));
    });
    it('tells the person to update when the Account recipient key cannot be prepared by this version', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false,
            ...normalizeActionExecutorThrownError(new AccountRecipientKeyUnavailableError('update_required')) }, 'fallback'))
            .toBe(t('settingsAccount.encryptionUpdateRequired'));
    });
    it('says in words that the Home reports an encrypted Account as unencrypted', () => {
        const failure = normalizeActionExecutorThrownError(new AccountModeDowngradeUnverifiedError());
        expect(failure.errorCode).toBe('account_mode_downgrade_unverified');
        expect(resolveActionExecutionFailureMessage({ ok: false, ...failure }, 'fallback'))
            .toBe(t('server.homes.accountModeDowngradeUnverifiedTitle'));
    });
    it('names the command when a computer, not this device, waits for the encryption change to be confirmed', () => {
        const failure = projectExternalActionHttpFailureV1(ExternalActionHttpErrorSchema.parse({
            error: 'invalid_request', code: 'account_mode_downgrade_unverified', requestId: 'request-unconfirmed' }));
        const message = resolveActionExecutionFailureMessage(failure, 'fallback');
        expect(message).toContain(t('machineDetailPage.recovery.enrollmentRequired'));
        expect(message).toContain('happier auth keep-encryption-keys');
    });
    it('guides a refused in-session model change to a new session', () => {
        const activeSelection = {
            agentTargetKey: 'agent:happier.agent.ohmypi/ohmypi',
            providerConnectionId: 'pc_work',
            modelId: 'old',
        };
        const refusal = {
            ok: false as const,
            errorCode: 'unsupported',
            error: 'unsupported',
            details: {
                ok: false,
                status: 'unsupported',
                activeSelection,
                requestedSelection: { ...activeSelection, modelId: 'next' },
            },
        };
        expect(resolveActionExecutionFailureMessage(refusal, 'fallback'))
            .toBe(t('session.modelTransitionFailure.cause.unsupported'));
        expect(resolveActionExecutionFailureMessage({
            ...refusal,
            details: { ...refusal.details, reason: 'model_not_granted' },
        }, 'fallback')).toBe('fallback');
    });

    it.each(['restart_required', 'superseded', 'apply_failed', 'publication_failed_rolled_back', 'reconciliation_required', 'owner_unavailable'] as const)(
        'says why an in-session model change was refused (%s)', status => {
        const selection = { agentTargetKey: 'agent:happier.agent.opencode/opencode', providerConnectionId: null, modelId: 'old' };
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: status, error: status, details: {
            ok: false, status, activeSelection: selection, requestedSelection: { ...selection, modelId: 'next' }, reason: 'owner_reason_code',
        } }, 'fallback')).toBe(t(`session.modelTransitionFailure.cause.${status}`));
    });

    it('never presents a machine code carried as the failure message: the typed code says it in plain words (owner 2026-12-07, Boat)', () => {
        const failure = { ok: false as const, errorCode: 'plugin_action_outcome_unknown', error: 'plugin_action_outcome_unknown',
            message: 'outcome_unknown' };
        const reason = resolveActionExecutionFailureMessage(failure, 'fallback');
        expect(reason).not.toBe('outcome_unknown');
        expect(reason).toBe(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'plugin_action_outcome_unknown',
            error: 'plugin_action_outcome_unknown' }, 'fallback'));
        // An authored sentence is still the author's.
        expect(resolveActionExecutionFailureMessage({ ...failure, message: 'Boat could not confirm the request.' }, 'fallback'))
            .toBe('Boat could not confirm the request.');
    });

    it('presents a distinct recovery message for each code-only database setup refusal', () => {
        const codes = [
            'read_role_invalid', 'target_mismatch', 'database_connection_unavailable', 'database_connection_refused',
            'database_read_role_binding_failed', 'database_read_role_database_unavailable',
            'database_read_role_mandatory_roles', 'database_read_role_not_read_only',
            'database_read_role_plan_changed', 'database_read_role_setup_failed',
            'database_read_role_setup_incomplete', 'database_read_role_tls_hostname_required',
            'database_cancelled', 'database_outcome_unknown',
        ];
        const fallback = 'Unmapped failure';
        const reasons = codes.map(errorCode => {
            const failure = presentActionExecutionFailure({ ok: false, errorCode, error: errorCode }, fallback);
            expect(failure.technicalDetails).toContainEqual(expect.objectContaining({ key: 'code', value: errorCode }));
            expect(failure.reason).not.toBe(errorCode);
            return failure.reason;
        });
        expect(reasons).not.toContain(fallback);
        expect(new Set(reasons).size).toBe(codes.length);
    });

    it('asks the person to check the database when a connection error leaves the outcome unknown', () => {
        expect(presentActionExecutionFailure({
            ok: false, errorCode: 'database_outcome_unknown',
            failureCause: { phase: 'database_apply', errorClass: 'Error', errorCode: 'database_connection_unavailable', httpStatus: null },
        }).reason).toBe(t('plugins.database.failure.database_outcome_unknown'));
    });

    it.each([
        ['database_editing_off', 'plugins.database.access.editingOff'],
        ['database_not_an_editor', 'plugins.database.access.viewOnly'],
    ] as const)('explains code-only Database Workbench refusal %s', (errorCode, reasonKey) => {
        expect(presentActionExecutionFailure({ ok: false, errorCode, error: errorCode })).toMatchObject({
            reason: t(reasonKey),
            technicalDetails: expect.arrayContaining([expect.objectContaining({ key: 'code', value: errorCode })]),
        });
    });

    it.each([
        ['provider_account_grant_stale', 'settingsProviders.accountAccessStale'],
        ['provider_account_scope_required', 'settingsProviders.errors.accountScopeRequiredDescription'],
        ['plugin_connected_account_binding_out_of_scope', 'connectedServices.errors.accountAccessUnavailable'],
        ['connected_service_credential_scope_missing', 'connectedServices.diagnostics.body.connected_service_credential_scope_missing'],
    ] as const)('presents the qualified provider refusal %s through an Action envelope', (errorCode, key) => {
        const requestId = 'qualified-provider-check';
        const presentation = presentActionExecutionFailure({
            ok: false, errorCode: 'credential_scope_denied', requestId,
            failureCause: { phase: 'provider_check', errorClass: 'Error', errorCode, httpStatus: 403 },
        });
        expect(presentation.reason).toBe(t(key));
        expect(presentation.technicalDetails).toEqual(expect.arrayContaining([
            expect.objectContaining({ key: 'causeCode', value: errorCode }),
            expect.objectContaining({ key: 'requestId', value: requestId }),
        ]));
    });

    it('presents a delegate-start refusal caused by a runtime model outside the Provider catalog', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
            details: { code: 'target_unavailable', reason: 'engine_unavailable' },
            failureCause: { phase: 'session.model.readback', errorClass: 'Error', errorCode: 'provider_model_not_found', httpStatus: null },
        }, 'fallback')).toBe(t('settingsProviders.errors.modelNotFoundDescription'));
    });

    it('says a provider refusal for any Action and leaves a Session start or Agent cause to its caller', () => {
        const say = (errorCode: string) => resolveActionExecutionFailureMessage({ ok: false, errorCode }, 'the caller’s own sentence');
        expect(say('provider_secret_missing')).toBe(t('settingsProviders.errors.secretMissingDescription'));
        expect(say('machine_target_not_current')).toBe('the caller’s own sentence');
        expect(say('claude_billing_error')).toBe('the caller’s own sentence');
    });

    it('says a Provider refusal in the person’s language although the failure carries its English sentence', () => {
        const refusal = createProviderErrorV1('provider_not_enabled_on_machine', { connectionId: 'pc_work', machineId: 'studio' });
        const said = t('settingsProviders.errors.notEnabledOnMachineDescription');
        const text = describeProviderRefusalV1(refusal);
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: refusal.code, error: text, details: refusal }, 'fallback')).toBe(said);
        // A refusal that says more than the standard sentence keeps its own words.
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: refusal.code, error: 'Work has no model “x”.', details: refusal },
            'fallback')).toBe('Work has no model “x”.');
        // A stored start keeps the named English sentence and its cause, but no details.
        const unreadable = 'provider_secret_unavailable';
        for (const sharedBy of [undefined, null, 'Ada']) {
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'spawn_failed',
                error: describeUnreadableConnectionKeyV1({ name: 'Work', sharedBy }),
                failureCause: { phase: 'session.launch', errorClass: 'Error', errorCode: unreadable, httpStatus: null } }, 'fallback'))
                .toBe(t('settingsProviders.errors.secretUnavailableDescription'));
        }
    });

    it('says what a typed refusal means and what the person can do, never its code', () => {
        const say = (failure: Record<string, unknown>) => resolveActionExecutionFailureMessage({ ok: false, ...failure }, 'fallback');
        expect(say({ errorCode: 'requester_credential_disclosure_required', error: 'requester_credential_disclosure_required' }))
            .toBe(t('errors.requesterCredentialDisclosureRequired'));
        // Restricted Team access: the Home or sealer refused before any effect, the same reason through a wrapped cause.
        const restricted = { errorCode: 'requester_account_material_unavailable', error: 'requester_account_material_unavailable', effectAttempted: false };
        const unnamed = t('errors.requesterAccountMaterialUnavailable', { machine: t('machines.sharing.accessClass.thisMachine') });
        expect(say(restricted)).toBe(unnamed);
        expect(say({ errorCode: 'session_input_target_unavailable', failureCause: { phase: 'session.message.send',
            errorClass: 'Error', errorCode: 'requester_account_material_unavailable', httpStatus: null } })).toBe(unnamed);
        expect(say({ ...restricted, failureCause: { phase: 'approval.artifact_create', errorClass: 'Error',
            errorCode: 'requester_account_material_unavailable', httpStatus: null, nativeErrorReason: 'requester_readmission_required' } }))
            .toBe(t('errors.requesterReadmissionRequired'));
        // A Send held by a person's Stop: the sender's receipt carries the hold as its cause.
        expect(say({ errorCode: 'held_by_person' })).toBe(t('errors.sessionHeldByPerson'));
        expect(say({ errorCode: 'session_input_target_unavailable', failureCause: { phase: 'session.message.send',
            errorClass: 'Error', errorCode: 'held_by_person', httpStatus: null } })).toBe(t('errors.sessionHeldByPerson'));
        // A Send held by its managing Session's Stop names that Session's Resume, not a person (Workflow cause lines read this too).
        expect(say({ errorCode: 'session_input_target_unavailable', failureCause: { phase: 'session.message.send',
            errorClass: 'Error', errorCode: 'held_by_manager', httpStatus: null } })).toBe(t('errors.sessionHeldByManager'));
        // A Machine guest refused by a Service Action: the refusal names its typed reason under the runtime wrapper.
        expect(say({ errorCode: 'runtime_action_disabled', error: 'runtime_action_disabled:localServices:local_services_launcher_request_failed',
            failureCause: { phase: 'localServices', errorClass: 'RpcError', errorCode: 'custodian_only', httpStatus: null } }))
            .toBe(t('errors.custodianOnly'));
        expect(say({ errorCode: 'runtime_action_disabled', error: 'runtime_action_disabled:browser:browser_view_unavailable' }))
            .toBe(t('localServices.actions.failure.browserViewUnavailable'));
        // A press on a Browser that isn't open on this device names that, instead of a general failure.
        expect(say({ errorCode: 'runtime_action_disabled', error: 'runtime_action_disabled:browser:browser_control_unavailable' }))
            .toBe(t('localServices.actions.failure.browserNotOpenHere'));
        // A runtime refusal's error is a code, not a sentence: an unknown reason keeps the caller's line.
        expect(say({ errorCode: 'runtime_action_disabled', error: 'runtime_action_disabled:browser:browser_future_reason' })).toBe('fallback');
    });

    it('says that Docker refused access when a list of its services could not be read', () => {
        expect(presentActionExecutionFailure({ ok: false, errorCode: 'deployment_docker_socket_access_denied' }, undefined, { closedCodesOnly: true }).reason)
            .toBe(t('deploymentRecovery.remedy.deployment_docker_socket_access_denied'));
    });

    it('explains when execution authorization says the selected Machine cannot run an Action', () => {
        const failure = { ok: false as const, error: 'target_unavailable', errorCode: 'target_unavailable',
            failureCause: { phase: 'execution_authorization', errorClass: 'Error' as const, errorCode: 'unsupported_operation', httpStatus: null } };
        expect(resolveActionExecutionFailureMessage(failure, t('common.requestFailed')))
            .toBe(t('errors.machineOperationUnsupported'));
        expect(presentActionExecutionFailure(failure).technicalDetails)
            .toContainEqual(expect.objectContaining({ key: 'causeCode', value: 'unsupported_operation' }));
    });

    it('explains an unsupported Action on a named Restricted Machine', () => {
        const failure = { ok: false as const, error: 'target_unavailable', errorCode: 'target_unavailable',
            failureCause: { phase: 'execution_authorization', errorClass: 'Error' as const, errorCode: 'unsupported_operation', httpStatus: null } };
        expect(presentActionExecutionFailure(failure, undefined, {
            machine: { accessClass: 'restricted', displayName: 'Build VPS' },
        }).reason).toBe("Not available on a Restricted Machine. Build VPS doesn't get your Account key, which this needs.");
        expect(presentActionExecutionFailure(failure, undefined, {
            machine: { accessClass: 'full', displayName: 'Build VPS' },
        }).reason).toBe(t('errors.machineOperationUnsupported'));
    });

    it('presents the deployment installation refusal from the HTTP failure envelope', () => {
        const details = { reason: 'machine_installation_replaced', requiredFact: 'installationId=retired-installation',
            remedy: 'This Machine was reinstalled. Keep this Environment and reinstall it on the current installation.',
            machineId: 'machine-1', actionIds: [...DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1] };
        const refusal = projectExternalActionHttpFailureV1(ExternalActionHttpErrorSchema.parse({
            error: 'credential_scope_denied', requestId: 'backup-run', details,
        }));
        expect(presentActionExecutionFailure(refusal).reason).toBe(details.remedy);
        expect(presentActionExecutionFailure(refusal, undefined, { closedCodesOnly: true, detailsAudience: 'recipient' }).reason)
            .toBe(t('errors.permissionDenied'));
        const bare = projectExternalActionHttpFailureV1(ExternalActionHttpErrorSchema.parse({ error: 'credential_scope_denied' }));
        expect(presentActionExecutionFailure(bare).reason).toBe(t('errors.permissionDenied'));
    });

    it('says how to set up telemetry when the Environment has none', () => {
        const details = { reason: 'telemetry_not_set_up', requiredFact: 'telemetryMachineId', remedy: 'English remedy' };
        for (const errorCode of ['credential_scope_denied', 'telemetry_not_set_up']) {
            expect(presentActionExecutionFailure({ ok: false, errorCode, error: errorCode, details }).reason)
                .toBe(t('deploymentTelemetry.sheet.refused.collector_required'));
        }
    });

    it('preserves an existing reason when only recipient Technical details are narrowed', () => {
        const result = { ok: false as const, errorCode: 'action_failed', error: 'Private transport diagnostic',
            message: 'Private remedy from the producing Machine' };
        const fallback = t('common.requestFailed');
        expect(presentActionExecutionFailure(result, fallback, { detailsAudience: 'recipient' }).reason).toBe(result.message);
        expect(presentActionExecutionFailure(result, fallback, { closedCodesOnly: true, detailsAudience: 'recipient' }).reason)
            .toBe(fallback);
    });

    it('explains Team creation policy refusals and keeps a bare Team refusal generic', () => {
        const failure = { ok: false, errorCode: 'team_forbidden', error: 'team_forbidden' };
        const fallback = t('teams.errors.forbidden');
        expect(resolveActionExecutionFailureMessage(failure, fallback)).toBe(fallback);
        expect(resolveActionExecutionFailureMessage({ ...failure,
            details: { error: 'team_forbidden', details: { reason: 'managed_only' }, httpStatus: 403 },
        }, fallback)).toBe(t('teams.directory.createAdministeredUnnamed'));
        expect(resolveActionExecutionFailureMessage({ ...failure,
            details: { error: 'team_forbidden', details: { reason: 'disabled' }, httpStatus: 403 },
        }, fallback)).toBe(t('teams.directory.createOff'));
    });

    it('shows the typed spawn cause from the canonical terminal Action failure', () => {
        const failure = completeSpawnActionResult({ type: 'error', code: 'spawn_failed', retryable: true,
            launchError: { kind: 'launch_error', code: 'admission_unavailable', message: 'admission_unavailable' } });
        expect(failure.ok).toBe(false);
        expect(resolveActionExecutionFailureMessage(failure, 'Fallback')).toContain('admission_unavailable');
    });
    it('explains the retired plugin UI generation from the Install refusal and keeps its diagnostic reference', () => {
        // Captured product Install result: TH-QA-POOLS-1116/r2-install-cli.json.
        const failure = { ok: false as const, errorCode: 'plugin_ui_generation_retired', error: 'plugin_ui_generation_retired',
            requestId: 'bae9b445-56e4-4836-aff4-18af13e17405',
            details: { name: 'PluginError', code: 'plugin_ui_generation_retired', message: 'plugin_ui_generation_retired', retryable: false },
            failureCause: { phase: 'dispatch', errorClass: 'Error', errorCode: 'plugin_ui_generation_retired', httpStatus: null } } as const;
        const expected = t('pluginRuntime.viewNotCurrent');
        expect(resolveActionExecutionFailureMessage(failure, 'Fallback')).toBe(expected);
        const presented = presentActionExecutionFailure(failure);
        expect(presented.reason).toBe(expected);
        expect(presented.technicalDetails).toEqual(expect.arrayContaining([
            expect.objectContaining({ key: 'code', value: failure.errorCode }),
            expect.objectContaining({ key: 'requestId', value: failure.requestId }),
        ]));
    });
    it.each(['stale_surface', 'plugin_ui_generation_retired', 'plugin_action_generation_retired'])(
        'explains a code-only %s failure while retaining authored recovery', code => {
            const expected = t('pluginRuntime.viewNotCurrent');
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, message: code }, 'Fallback')).toBe(expected);
            expect(resolveActionExecutionErrorMessage(new PluginError({ code, message: code }), 'Fallback')).toBe(expected);
            const message = 'Reopen the Dev Containers page on the selected machine.';
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, message }, 'Fallback')).toBe(message);
            expect(resolveActionExecutionErrorMessage(new PluginError({ code, message }), 'Fallback')).toBe(message);
        },
    );
    it('says the Machine is not answering when the Home refuses its target as offline (Deploy draft, QA #27b)', () => {
        const fallback = t('common.requestFailed');
        // The Home's action route answers 409 with the Machine admission's typed availability diagnostic.
        const diagnostic = { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' };
        const refused = (details: unknown) => ({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable', details });
        expect(resolveActionExecutionFailureMessage(refused({ error: 'invalid_request', code: 'target_unavailable', diagnostic }), fallback))
            .toBe(t('errors.machineNotAnswering'));
        expect(resolveActionExecutionFailureMessage(refused(diagnostic), fallback)).toBe(t('errors.machineNotAnswering'));
        // A page that knows which computer was asked has it named.
        expect(resolveActionExecutionFailureMessage(refused(diagnostic), fallback, { machine: { displayName: 'Studio' } }))
            .toBe(t('errors.machineNotAnsweringNamed', { machine: 'Studio' }));
        // An unrecognized diagnostic still names the target refusal without assuming a Machine fault.
        expect(resolveActionExecutionFailureMessage(refused({ diagnostic: { reason: 'session_absent' } }), fallback))
            .toBe(t('errors.actionTargetUnavailable'));
    });
    it('explains how to restore an Account Action when none of the Account’s Machines can receive it', () => {
        const refused = actionTargetUnavailable('own_reachable_machine_absent');
        expect(presentActionExecutionFailure(refused, t('common.requestFailed'), { detailsAudience: 'recipient' }).reason)
            .toBe(t('pluginRuntime.machineTargetUnavailable'));
    });
    it.each([
        [{ error: 'invalid_request', code: 'target_unavailable' }, t('errors.actionTargetUnavailable')],
        [{ error: 'invalid_request', code: 'source_access_denied' }, t('errors.permissionDenied')],
        [{ error: 'present_user_required' }, t('settingsActions.reasons.presentUserRequired')],
        [{ error: 'invalid_request', code: 'approval_stale' }, t('approvals.staleFailure')],
    ] as const)('presents the closed Action refusal %j after HTTP projection', (reply, expected) => {
        const failure = projectExternalActionHttpFailureV1(ExternalActionHttpErrorSchema.parse(reply));
        const fallback = t('common.requestFailed');
        expect(presentActionExecutionFailure(failure, fallback, { closedCodesOnly: true, detailsAudience: 'recipient' }).reason)
            .toBe(expected);
    });
    it('says the folder is missing on the Machine when a Workflow start refuses its workspace (Review Retry, U8 R4 P6)', () => {
        // Observed refusal shape: `actionStartTargetUnavailableV1(..., 'workflow_workspace', 'workspace_unavailable')`.
        const refused = { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
            details: { code: 'target_unavailable', reason: 'workspace_unavailable' } };
        expect(resolveActionExecutionFailureMessage(refused, t('common.error'))).toBe(t('errors.workspaceUnavailableOnMachine'));
        expect(resolveActionExecutionErrorMessage(Object.assign(new Error('target_unavailable'), refused), t('common.error')))
            .toBe(t('errors.workspaceUnavailableOnMachine'));
    });
    it('retains a child Session refusal through returned and thrown parent Action failures', () => {
        const child = SessionSpawnNewActionResultV1Schema.parse({ type: 'error', code: 'agent_signed_out',
            retryable: false, agentId: 'claude', launchError: { kind: 'launch_error', code: 'agent_signed_out',
                message: 'Private native authentication diagnostic',
                failureCause: { phase: 'authentication', failureReason: 'authentication_required' } } });
        if (child.type !== 'error') throw new Error('Expected a Session refusal');
        const expected = resolveSessionSpawnNewResultFailureMessage(child);
        const failure = { ok: false, errorCode: child.code, error: child.code, details: child };
        expect(resolveActionExecutionFailureMessage(failure, 'Parent unavailable')).toBe(expected);
        expect(resolveActionExecutionErrorMessage(new HappyError(child.code, false,
            { code: child.code, details: child }), 'Parent unavailable')).toBe(expected);
        expect(expected).not.toContain('Private native authentication diagnostic');
        expect(resolveActionExecutionFailureMessage({ ...failure, message: 'Choose another signed-in Agent.' }, 'fallback'))
            .toBe('Choose another signed-in Agent.');
    });
    it('presents a typed interrupted read without exposing socket adapter text', () => {
        const error = 'Socket disconnected before the read completed';
        const failure = { ok: false as const, errorCode: RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE, error };
        expect(resolveActionExecutionErrorMessage(new RpcError(error, RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE), 'fallback'))
            .toBe(t('errors.networkError'));
        expect(resolveActionExecutionFailureMessage(failure, 'fallback')).toBe(t('errors.networkError'));
    });
    it.each(['Failed to fetch', 'Load failed'])('uses shared network copy for %s and keeps typed refusals', error => {
        const rejection = new TypeError(error);
        const failure = { ok: false as const, ...normalizeActionExecutorThrownError(rejection) };
        expect(resolveActionExecutionErrorMessage(rejection, 'fallback')).toBe(t('errors.networkError'));
        expect(resolveActionExecutionFailureMessage(failure, 'fallback')).toBe(t('errors.networkError'));
        expect(resolveActionExecutionFailureMessage({ ...failure, errorCode: 'action_forbidden' }, 'fallback'))
            .toBe(t('errors.permissionDenied'));
    });
    it('explains how to retry a question answer when the Home could not be reached', () => {
        const options = { retryIntent: 'send-question-answer' } as const;
        const offline = new HappyError('server_unreachable', true, { code: 'server_unreachable', kind: 'network' });
        const endpointOffline = new HappyError('server_unreachable', false, { code: 'endpoint_offline', kind: 'network' });
        const unconfirmed = new RpcError('Disconnected after sending', RPC_ERROR_CODES.OUTCOME_UNKNOWN);

        expect(resolveActionExecutionErrorMessage(offline, 'fallback', options)).toBe(t('tools.askUserQuestion.offlineRetry'));
        expect(resolveActionExecutionErrorMessage(endpointOffline, 'fallback', options)).toBe(t('tools.askUserQuestion.offlineRetry'));
        expect(resolveActionExecutionErrorMessage(offline, 'fallback')).toBe(t('settingsPlugins.targetSelection.unreachableThisHome'));
        expect(resolveActionExecutionErrorMessage(endpointOffline, 'fallback')).toBe(t('settingsPlugins.targetSelection.unreachableThisHome'));
        expect(resolveActionExecutionErrorMessage(unconfirmed, 'fallback', options)).toBe(t('errors.scmOutcomeUnknown'));
    });
    it('explains a carrier refusal for any Action and offers question-specific recovery when requested', () => {
        const refusal = new ServerScopedTransportUnavailableError();
        const options = { retryIntent: 'send-question-answer' } as const;
        expect(resolveActionExecutionErrorMessage(refusal, 'fallback')).toBe(t('settingsPlugins.targetSelection.unreachableThisHome'));
        expect(resolveActionExecutionErrorMessage(refusal, 'fallback', options)).toBe(t('tools.askUserQuestion.offlineRetry'));
        expect(presentActionExecutionFailure({ ok: false, errorCode: refusal.code }, 'fallback', { closedCodesOnly: true }).reason)
            .toBe(t('settingsPlugins.targetSelection.unreachableThisHome'));
    });
    it('says the Home did not answer when a Home read fails in transport or behind its proxy, never its code', () => {
        for (const code of ['network_error', 'http_error']) {
            expect(resolveActionExecutionErrorMessage(new HappyError(code, false, { kind: 'network', code }), 'fallback'))
                .toBe(t('server.homes.unavailableDescription'));
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'fallback'))
                .toBe(t('server.homes.unavailableDescription'));
        }
    });
    it('says the Home did not answer when an untyped HTTP failure carries a proxy status', () => {
        for (const status of [502, 503, 504]) {
            expect(resolveActionExecutionErrorMessage(new HappyError('Machine read failed', true, { status, kind: 'server' }), 'fallback', { closedCodesOnly: true }))
                .toBe(t('server.homes.unavailableDescription'));
        }
        expect(resolveActionExecutionErrorMessage(new HappyError('Machine read failed', false, { status: 500, kind: 'server' }), 'fallback', { closedCodesOnly: true }))
            .toBe('fallback');
    });
    it('keeps consumer refusal reasons and recovery in prose, with correlation in Details', () => {
        const cases = [
            { consumer: 'plugin action', errorCode: 'credential_unavailable', message: 'Sign in to the provider.',
                remediation: { kind: 'retry' as const }, expected: `Sign in to the provider. ${t('errors.tryAgain')}` },
            { consumer: 'Account erasure', errorCode: 'action_forbidden', expected: t('errors.permissionDenied') },
            { consumer: 'Browser form approval', errorCode: 'reviewed_form_changed', expected: t('errors.reviewedFormChanged') },
            { consumer: 'Browser under a person', errorCode: 'human_interrupted', expected: t('errors.personHadControl') },
            { consumer: 'provider CLI', errorCode: 'managed_cli_unavailable', expected: t('errors.machineManagedCliUnavailable') },
            { consumer: 'file save', errorCode: 'file_save_failed', expected: t('files.fileWriteFailed') },
        ];
        for (const row of cases) {
            const requestId = `refusal-${row.consumer}`;
            // Use the actual host API codec, rather than a fixture that bypasses its strict input boundary.
            const failure = PluginUiPresentActionFailureRequestV1Schema.parse({
                ok: false, errorCode: row.errorCode, requestId, effectAttempted: false,
                ...(row.message ? { message: row.message } : {}),
                ...(row.remediation ? { remediation: row.remediation } : {}),
            });
            const input = row.consumer === 'plugin action' ? { ok: true, result: failure } : failure;
            expect(resolveActionExecutionFailureMessage(input, 'Fallback'), row.consumer).toBe(row.expected);
            if (row.consumer === 'Account erasure') {
                expect(resolveActionExecutionErrorMessage(new HappyError('Private transport detail', false,
                    { code: row.errorCode, requestId }), 'Fallback')).toBe(row.expected);
            }
            const presented = presentActionExecutionFailure(failure);
            expect(presented.reason, row.consumer).toBe(row.expected);
            // Recovery is currently combined into reason by this owner; consumers must not invent a second step.
            expect(presented.nextStep, row.consumer).toBeNull();
            expect(presented.reason).not.toContain(requestId);
            expect(presented.technicalDetails, row.consumer).toEqual(expect.arrayContaining([
                expect.objectContaining({ key: 'code', value: row.errorCode }),
                expect.objectContaining({ key: 'requestId', value: requestId }),
                expect.objectContaining({ key: 'effectAttempted', value: 'false' }),
            ]));
        }
    });
    it('presents an invalid Action envelope without diagnosing cryptography or losing its technical code', () => {
        const failure = { ok: false as const, errorCode: 'invalid_encrypted_envelope', error: 'invalid_encrypted_envelope',
            requestId: 'setup-plan-request', effectAttempted: false };
        const expected = t('common.requestFailed');
        for (const result of [failure, { ok: true, result: failure }]) {
            expect(resolveActionExecutionFailureMessage(result, 'fallback')).toBe(expected);
        }
        expect(resolveActionExecutionErrorMessage(Object.assign(new Error(failure.error), { code: failure.errorCode }), 'fallback'))
            .toBe(expected);
        expect(presentActionExecutionFailure(failure)).toMatchObject({ reason: expected,
            technicalDetails: expect.arrayContaining([
                expect.objectContaining({ key: 'code', value: failure.errorCode }),
                expect.objectContaining({ key: 'requestId', value: failure.requestId }),
                expect.objectContaining({ key: 'effectAttempted', value: 'false' }),
            ]) });
        const authored = { ...failure, message: 'Reconnect the requesting device.', remediation: { kind: 'retry' } };
        expect(resolveActionExecutionFailureMessage(authored, 'fallback'))
            .toBe(`${authored.message} ${t('errors.tryAgain')}`);
    });
    it.each([
        { errorCode: 'required_fact_unavailable', details: { requiredFact: 'caddyContainer',
            failure: { kind: 'native_observation_unavailable', reason: 'required_fact_unavailable', requiredFact: 'caddyContainer', errorCode: 'ENOENT' },
            remedy: 'Restore native container inventory before reviewing Network again.' } },
        { errorCode: 'native_check_unavailable', details: {
            failure: { kind: 'native_check_unavailable', reason: 'required_fact_unavailable', requiredFact: 'administratorSudoToRoot',
                remedy: 'Choose an administrator with its own sudo-to-root right, then retry.' },
            remedy: 'Choose an administrator with its own sudo-to-root right, then retry.' } },
    ])('presents the closed native recovery across returned and thrown Network failures: $errorCode', ({ errorCode, details }) => {
        const failure = { ok: false, errorCode, error: errorCode, details };
        expect(resolveActionExecutionErrorMessage(failure, 'Network unavailable')).toBe(details.remedy);
        for (const result of [failure, { ok: true, result: failure }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Network unavailable')).toBe(details.remedy);
        }
        const invalid = { ...failure, details: { ...details, stderr: 'private native diagnostic' } };
        expect(resolveActionExecutionErrorMessage(invalid, 'Network unavailable')).not.toBe(details.remedy);
        expect(resolveActionExecutionErrorMessage(invalid, 'Network unavailable')).not.toContain('private native diagnostic');
    });
    it.each(['credential_unavailable', 'preset_limit_reached'])('prefers authored repair over fallback copy for %s across thrown and returned failures', code => {
        const data = { code, message: 'Sign in to Docker: run sbx login', retryable: true, remediation: { kind: 'retry' as const } };
        const expected = `${data.message} ${t('errors.tryAgain')}`;
        expect(resolveActionExecutionErrorMessage(new PluginError(data), 'fallback')).toBe(expected);
        const failure = { ok: false, ...data };
        for (const result of [failure, { ok: true, result: failure }, { ok: true, result: { results: [failure] } }]) {
            expect(resolveActionExecutionFailureMessage(result, 'fallback')).toBe(expected);
        }
    });
    it('says that the Agent can’t only read, without blaming a Role nobody chose', () => {
        const expected = 'This Agent can’t be limited to reading files. Choose another Agent.';
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'role_policy_unenforceable', error: 'role_policy_unenforceable' }, 'fallback')).toBe(expected);
        expect(resolveActionExecutionErrorMessage(Object.assign(new Error('role_policy_unenforceable'), { code: 'role_policy_unenforceable' }), 'fallback')).toBe(expected);
    });
    it('names the Account Voice feature repair', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'feature_policy_disabled', details: { recovery: 'open_features' } }, 'fallback')).toBe(t('settingsVoice.pages.conversations.agentFeatureRequired', { feature: t('settingsFeatures.expVoiceAgent') }));
    });
    it('keeps authored plugin reason and retry recovery across returned and thrown failures', () => {
        const failure = { ok: false, code: 'provider_unavailable', message: 'Provider is offline', remediation: { kind: 'retry' } };
        const expected = `Provider is offline ${t('errors.tryAgain')}`;
        expect(resolveActionExecutionFailureMessage(failure, 'fallback')).toBe(expected);
        expect(resolveActionExecutionErrorMessage(new PluginError({ code: 'provider_unavailable', message: failure.message, remediation: { kind: 'retry' } }), 'fallback')).toBe(expected);
    });
    it('names systemctl and its daemon PATH when the optional service adapter cannot discover units', () => {
        const presented = presentActionExecutionFailure({ ok: false, errorCode: 'systemd_tool_unavailable' },
            'Request failed', { closedCodesOnly: true });
        expect(presented.reason).toMatch(/systemctl.*PATH/i);
    });
    it('keeps the Docker sign-in instruction without interpreting its text', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, code: 'credential_unavailable', message: 'Sign in to Docker: run sbx login' }, 'fallback')).toBe('Sign in to Docker: run sbx login');
        const expected = t('session.startFailure.cause.credential_unavailable');
        expect(expected).not.toContain('startFailure.cause.');
        expect(resolveActionExecutionFailureMessage({ ok: false, code: 'credential_unavailable' }, 'fallback')).toBe(expected);
        expect(resolveActionExecutionErrorMessage(new PluginError({ code: 'credential_unavailable' }), 'fallback')).toBe(expected);
    });
    it.each([
        ['mode_none', 'machineDetailPage.security.reasons.needsAdminToCheck'],
        ['not_preauthorized', 'machineDetailPage.security.reasons.restorePasswordlessSudo'],
    ] as const)('names the administrator prerequisite for %s without treating it as transport failure', (code, key) => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Could not read the network'))
            .toBe(t(key));
        expect(resolveActionExecutionErrorMessage({ code }, 'Could not read the network'))
            .toBe(t(key));
    });
    it.each(['access_denied', 'permission_denied', 'session_access_denied', 'denied', RPC_ERROR_CODES.FORBIDDEN])('preserves the %s denial from a Resource read', code => {
        expect(resolveActionExecutionErrorMessage({ code, message: 'Resource is unavailable' }, 'Could not read services'))
            .toBe(t('errors.permissionDenied'));
        expect(presentActionExecutionFailure({ ok: false, errorCode: code, error: code })).toMatchObject({
            reason: t('errors.permissionDenied'),
            technicalDetails: expect.arrayContaining([expect.objectContaining({ key: 'code', value: code })]),
        });
    });
    it('uses the surface fallback for projected adapter errors rather than treating their diagnostic message as authored repair', () => {
        const fallback = t('machineDetailPage.security.staleFailed');
        expect(resolveActionExecutionErrorMessage({ code: 'service_transport_unavailable', message: 'Resource is unavailable' }, fallback))
            .toBe(fallback);
    });
    it.each(['approval_required', 'approval_canceled', 'plugin_action_current_intent_rejected'])
    ('preserves the known unapplied outcome for %s without recommending repetition', (code) => {
        const options = { notAppliedMessage: 'Not saved' };
        expect(resolveActionExecutionErrorMessage(new PluginError({ code }), 'Fallback', options)).toBe('Not saved');
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Fallback', options)).toBe('Not saved');
        if (code !== 'approval_required') {
            expect(resolveActionExecutionErrorMessage(new PluginError({ code }), 'Fallback'))
                .toBe(t(code === 'approval_canceled' ? 'voiceSurface.actionCanceled' : 'approvals.status.rejected'));
        }
        expect(resolveActionExecutionErrorMessage(new PluginError({ code: 'outcome_unknown' }), 'Fallback', options))
            .toBe(t('errors.scmOutcomeUnknown'));
    });

    it('shows a declined approval in the App\'s own declined wording, not a generic failure', () => {
        const declined = t('approvals.status.rejected');
        expect(resolveActionExecutionErrorMessage(new PluginError({ code: 'approval_rejected' }), 'Fallback')).toBe(declined);
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'approval_rejected', error: 'approval_rejected' }, 'Fallback')).toBe(declined);
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'approval_rejected', error: 'approval_rejected' }, 'Fallback',
            { notAppliedMessage: 'Not saved' })).toBe('Not saved');
    });

    it.each([
        ['plugin_action_input_schema_invalid', 'common.requestFailed'],
        ['plugin_action_unavailable', 'ui.pluginUi.actionUnavailable'],
        ['approval_required', 'notifications.activity.permissionFallbackBody'],
        ['preset_limit_reached', 'machinePresets.limitWaits'],
        ['pool_no_available_machine', 'machinePresets.poolNoMachine'],
    ] as const)('presents plugin refusal %s through thrown errors and Action envelopes', (code, key) => {
        expect(resolveActionExecutionErrorMessage(new PluginError({ code }), 'Save failed')).toBe(t(key));
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Save failed')).toBe(t(key));
    });

    it('offers safe repetition for busy reads and idempotent writes without asserting rollback', () => {
        for (const errorCode of ['database_transaction_conflict_exhausted', 'database_transaction_timeout', 'database_connection_unavailable']) {
            expect(resolveActionExecutionErrorMessage({ code: errorCode }, 'Fallback', { safeToRetry: true }))
                .toBe(t('approvals.transientFailureTitle'));
        }
        expect(resolveActionExecutionErrorMessage({ code: 'outcome_unknown' }, 'Fallback', { safeToRetry: true }))
            .toBe(t('errors.tryAgain'));
    });
    it('asks for another try when an Account Settings write gets no answer, never the engine text', () => {
        const unsettled = { ok: false, errorCode: 'account_settings_mutation_outcome_unknown',
            error: 'Account Settings mutation did not settle: outcomeUnknown' };
        expect(resolveActionExecutionErrorMessage(unsettled, 'Fallback')).toBe(t('errors.tryAgain'));
        expect(resolveActionExecutionFailureMessage(unsettled, 'Fallback')).toBe(t('errors.tryAgain'));
    });
    it('asks for another try when a computer was still taking over the Account and nothing started', () => {
        const refused = { ok: false, errorCode: 'requester_account_context_unavailable', error: 'requester_account_context_retired' };
        expect(resolveActionExecutionErrorMessage({ ...refused, effectAttempted: false }, 'Fallback')).toBe(t('errors.tryAgain'));
        expect(resolveActionExecutionErrorMessage(refused, 'Fallback')).toBe('Fallback');
    });
    it('names a typed busy-server refusal through thrown and returned adapters', () => {
        const refused = { ok: false, errorCode: 'database_transaction_conflict_exhausted', error: 'private transport detail' };
        for (const result of [refused, { ok: true, result: refused }, { ok: true, result: { results: [refused] } }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Delete failed')).toBe(t('approvals.transientFailure'));
            expect(resolveActionExecutionFailureTitle(result, 'Delete failed')).toBe(t('approvals.transientFailureTitle'));
        }
        expect(resolveActionExecutionErrorMessage({ code: refused.errorCode }, 'Delete failed')).toBe(t('approvals.transientFailure'));
        expect(resolveActionExecutionFailureTitle({ code: refused.errorCode }, 'Delete failed')).toBe(t('approvals.transientFailureTitle'));
        expect(resolveActionExecutionFailureTitle({ code: 'unknown' }, 'Delete failed')).toBe('Delete failed');
        expect(resolveActionExecutionErrorMessage({ code: 'database_transaction_timeout' }, 'Delete failed'))
            .toBe(t('toolView.pending.unknownDescription'));
        const uncertain = { ok: false, errorCode: 'outcome_uncertain', error: 'outcome_uncertain',
            failureCause: { phase: 'session.draft.delete', errorClass: 'HappyError', errorCode: 'database_transaction_timeout', httpStatus: 503 } };
        expect(resolveActionExecutionFailureTitle(uncertain, 'Delete failed')).toBe(t('approvals.transientFailureTitle'));
        expect(resolveActionExecutionFailureMessage(uncertain, 'Delete failed')).toBe(t('toolView.pending.unknownDescription'));
    });
    it('retains discussion refusal meanings across Action envelopes without assigning generic codes to Discussions', () => {
        const refused = { ok: false, errorCode: 'discussion_post_denied', error: 'discussion_post_denied' };
        for (const result of [refused, { ok: true, result: refused }, { ok: true, result: { results: [refused] } }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Fallback'))
                .toBe(t('session.collaboration.discussion.postDenied'));
        }
        expect(resolveActionExecutionErrorMessage({ code: refused.errorCode }, 'Fallback'))
            .toBe(t('session.collaboration.discussion.postDenied'));
        expect(resolveActionExecutionErrorMessage({ code: 'invalid_parameters' }, 'Fallback')).toBe('Fallback');
        expect(resolveActionExecutionErrorMessage({ code: 'discussion_unknown_code' }, 'Fallback')).toBe('Fallback');
    });

    it.each([
        ['native_protocol_invalid', 'errors.machineNativeProtocolInvalid'],
        ['native_check_unavailable', 'errors.machineNativeCheckUnavailable'],
        ['native_check_unsupported', 'errors.machineNativeCheckUnsupported'],
        ['native_effect_failed', 'errors.machineNativeEffectFailed'],
    ] as const)('presents the native elevation reason %s through Action envelopes', (errorCode, key) => {
        const refused = { ok: false, errorCode, error: errorCode };
        for (const result of [refused, { ok: true, result: refused }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Could not add domain')).toBe(t(key));
        }
        expect(resolveActionExecutionErrorMessage({ code: errorCode }, 'Could not add domain')).toBe(t(key));
    });
    it('directs a no-posture Domain refusal to Machine Network review through each Action envelope', () => {
        const refused = { ok: false, errorCode: 'machine_network_review_required', error: 'machine_network_review_required' };
        for (const result of [refused, { ok: true, result: refused }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Could not add domain'))
                .toBe(t('errors.machineNetworkReviewRequired'));
        }
        expect(resolveActionExecutionErrorMessage({ code: refused.errorCode }, 'Could not add domain'))
            .toBe(t('errors.machineNetworkReviewRequired'));
    });

    it('explains how to recover a Domain add when the managed Happier CLI is unavailable', () => {
        const refused = { ok: false, errorCode: 'managed_cli_unavailable', error: 'managed_cli_unavailable',
            errorDetails: { recovery: { kind: 'install_managed_cli', executablePath: '/private/managed/happier' } } };
        for (const result of [refused, { ok: true, result: refused }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Could not add domain'))
                .toBe(t('errors.machineManagedCliUnavailable'));
        }
        expect(resolveActionExecutionErrorMessage({ code: refused.errorCode }, 'Could not add domain'))
            .toBe(t('errors.machineManagedCliUnavailable'));
    });

    it('explains the administrator-access remedy for a refused Domain add at each Action envelope', () => {
        const refused = { ok: false, errorCode: 'machine_admin_access_required', error: 'machine_admin_access_required' };
        for (const result of [refused, { ok: true, result: refused }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Could not add domain'))
                .toBe(t('errors.machineAdminAccessRequired'));
        }
        expect(resolveActionExecutionErrorMessage({ code: refused.errorCode }, 'Could not add domain'))
            .toBe(t('errors.machineAdminAccessRequired'));
    });

    it('keeps dashboard deletion refusals distinct from a generic delete failure', () => {
        for (const [code, key] of [
            ['widget_area_layout_default_protected', 'projects.dashboard.defaultProtected'],
            ['widget_area_layout_owner_required', 'errors.permissionDenied'],
            ['widget_area_layout_owner_ambiguous', 'widgetAdd.areaScopeRecovery'],
            ['widget_area_layout_owner_unavailable', 'widgetAdd.areaScopeRecovery'],
            ['artifact_access_unavailable', 'widgetAdd.refusals.areaUnavailable'],
            ['invalid_widget_area_record', 'errors.invalidFormat'],
            ['artifact_kind_internal', 'errors.permissionDenied'],
            ['project_account_rows_unavailable', 'widgetAdd.refusals.areaUnavailable'],
            ['version_mismatch', 'artifacts.browser.conflict.title'],
            ['private_storage_unavailable', 'artifacts.storageUnavailable'],
            ['widget_area_not_found', 'artifacts.notFound'],
        ] as const) {
            expect(resolveActionExecutionErrorMessage({ code, error: code }, 'Delete failed')).toBe(t(key));
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Delete failed')).toBe(t(key));
        }
    });

    it('presents a failed plugin-setting save as the typed refusal when one is known and the generic sentence otherwise', () => {
        expect(presentPluginSettingSaveFailure('plugin_settings_invalid_value')).toBe(t('settings.writeValueRefused'));
        expect(presentPluginSettingSaveFailure('plugin_settings_unavailable')).toBe(t('settingsPlugins.genericSettingsSaveError'));
        expect(presentPluginSettingSaveFailure(null)).toBe(t('settingsPlugins.genericSettingsSaveError'));
        expect(presentPluginSettingSaveFailure(undefined)).toBe(t('settingsPlugins.genericSettingsSaveError'));
    });

    it('presents each typed plugin Settings refusal with its own actionable reason, not the generic save failure', () => {
        for (const [code, key] of [
            ['plugin_settings_invalid_value', 'settings.writeValueRefused'],
            ['plugin_settings_unknown_key', 'settings.writeContextChanged'],
            ['plugin_settings_target_not_current', 'settings.writeContextChanged'],
        ] as const) {
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Fallback')).toBe(t(key));
        }
        // A storage-unavailable code is the owner's transport word: the caller's save-failed sentence speaks.
        for (const code of ['plugin_settings_unavailable', 'plugin_secret_custody_unavailable']) {
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Fallback')).toBe('Fallback');
        }
    });

    it('retains distinct actionable Settings refusal reasons for returned and thrown adapters', () => {
        for (const [code, key] of [
            ['invalid_setting_value', 'settings.writeValueRefused'],
            ['setting_not_bound', 'settings.writeContextChanged'],
            ['account_settings_mutation_conflict', 'settings.writeContextChanged'],
        ] as const) {
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: code, error: code }, 'Fallback')).toBe(t(key));
            expect(resolveActionExecutionErrorMessage({ code }, 'Fallback')).toBe(t(key));
        }
    });

    it('says that a Session cannot be set as lead instead of showing the refusal code', () => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'manager_forbidden', error: 'manager_forbidden' }, 'fallback'))
            .toBe(t('sessionWork.putUnder.errors.forbidden'));
    });
    it('says that Manage is missing only when the Home names that cause', () => {
        const refusal = (errorCode: string) => presentActionExecutionFailure({ ok: false, errorCode: 'credential_scope_denied',
            failureCause: { phase: 'execution_authorization', errorClass: 'Error', httpStatus: null, errorCode } }).reason;
        expect(refusal('machine_manage_required')).toBe(t('toolView.actionOutcome.cause.machineManageRequired'));
        expect(refusal('access_denied')).toBe(t('errors.permissionDenied'));
    });

    it.each(['credential_scope_denied', 'action_forbidden'])('uses the existing permission denial for %s refusals', (errorCode) => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode, error: errorCode }, 'Fallback'))
            .toBe(t('errors.permissionDenied'));
        expect(resolveActionExecutionErrorMessage({ code: errorCode }, 'Fallback'))
            .toBe(t('errors.permissionDenied'));
    });
    it('uses runner restart guidance for returned Review launch failures at each Action envelope', () => {
        const refused = { ok: false, errorCode: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
            error: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING' };
        for (const result of [refused, { ok: true, result: refused },
            { ok: true, result: { results: [{ key: 'claude', ...refused }] } }]) {
            expect(resolveActionExecutionFailureMessage(result, 'Launch failed'))
                .toBe(t('session.staleRunner.banner.body'));
        }
        expect(resolveActionExecutionErrorMessage({ code: refused.errorCode }, 'Launch failed'))
            .toBe(t('session.staleRunner.banner.body'));
    });

    it('says the Home did not confirm a widget write whose acknowledgement never came back, instead of the generic fallback', () => {
        for (const errorCode of ['widget_add_unknown', 'widget_write_ack_unknown']) {
            expect(resolveActionExecutionErrorMessage({ kind: 'refused', errorCode }, 'Couldn’t add it.')).toBe(t('widgetAdd.refusals.writeUnconfirmed'));
        }
        expect(resolveActionExecutionErrorMessage({ kind: 'refused', errorCode: 'something_else' }, 'Couldn’t add it.')).toBe('Couldn’t add it.');
    });

    it('explains an unsupported public widget in both placement and field refusals', () => {
        const reasonCode = 'widget_public_profile_presentation_unavailable';
        const copy = t('widgetAdd.refusals.publicPresentationUnavailable');
        const placement = { ok: false, errorCode: reasonCode, error: reasonCode };
        const input = { ok: false, errorCode: 'widget_inputs_invalid', error: 'widget_inputs_invalid',
            details: { status: 'denied', fields: [{ path: 'input', status: 'denied', reasonCode }] } };

        expect(resolveActionExecutionFailureMessage(placement, 'Fallback')).toBe(copy);
        expect(resolveActionExecutionFailureMessage(input, 'Fallback')).toBe(copy);
    });

    it('says what is wrong with a widget input the Home refused, from the refusal\'s own reason', () => {
        const refusal = (status: string, reasonCode: string) => ({ kind: 'refused', errorCode: 'widget_inputs_invalid',
            details: { status, fields: [{ path: 'session', status, reasonCode }] } });
        const message = (status: string, reasonCode: string) => resolveActionExecutionErrorMessage(refusal(status, reasonCode), 'Couldn’t add it.');
        // A pinned Session the person cannot read, a choice that is gone, and choices that could not load say different things.
        expect(message('denied', 'widget_session_access_denied')).toBe(t('widgetAdd.refusals.inputsAccessDenied'));
        expect(message('invalid', 'input_type_option_invalid')).toBe(t('widgetAdd.refusals.inputsChoiceGone'));
        expect(message('unavailable', 'input_type_options_unavailable')).toBe(t('widgetAdd.refusals.inputsChoicesUnavailable'));
        expect(new Set([message('denied', 'widget_session_access_denied'), message('invalid', 'input_type_option_invalid'),
            message('unavailable', 'input_type_options_unavailable')]).size).toBe(3);
        // Without a reason the refusal keeps the general sentence.
        expect(resolveActionExecutionErrorMessage({ kind: 'refused', errorCode: 'widget_inputs_invalid' }, 'Couldn’t add it.'))
            .toBe(t('widgetAdd.refusals.inputsInvalid'));
    });

    it('retains ordinary Action failure and successful-result behavior', () => {
        expect(resolveActionExecutionErrorMessage(new Error('Private transport detail'), 'Fallback'))
            .toBe('Fallback');
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'other_failure', error: 'Details' }, 'Fallback'))
            .toBe('Details');
        expect(resolveActionExecutionFailureMessage({ ok: true, result: { results: [{ ok: true }] } }, 'Fallback'))
            .toBeNull();
    });

    it('keeps presentation-owned typed UI refusals specific through the shared Action-failure copy owner', () => {
        for (const [errorCode, key] of [
            ['file_save_failed', 'files.fileWriteFailed'],
            ['file_save_unavailable', 'files.fileWriteFailed'],
            ['browser_download_unavailable', 'files.fileWriteFailed'],
            ['navigation_placement_not_applied', 'entityDragDrop.reasons.generic'],
            ['space_reorder_not_applied', 'entityDragDrop.reasons.generic'],
            ['saved_view_reorder_not_applied', 'entityDragDrop.reasons.generic'],
        ] as const) {
            expect(resolveActionExecutionFailureMessage({ ok: false, errorCode }, 'Operation failed')).toBe(t(key));
            expect(resolveActionExecutionErrorMessage({ code: errorCode }, 'Operation failed')).toBe(t(key));
        }
    });
    it('asks for the Team sign-in when the Home refuses a Session read for it, never the raw code', () => {
        const failure = { ok: false, errorCode: 'team_authentication_required', error: 'team_authentication_required' };
        expect(resolveActionExecutionFailureMessage(failure, 'fallback')).toBe(t('session.access.authenticationRequired'));
        expect(presentActionExecutionFailure(failure, 'Request failed', { closedCodesOnly: true }).reason)
            .toBe(t('session.access.authenticationRequired'));
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'team_authentication_unavailable',
            error: 'team_authentication_unavailable' }, 'fallback')).toBe(t('session.access.authenticationUnavailable'));
    });
    it.each(['role_target_unavailable', 'role_runs_as_mismatch'])('says that the chosen Role cannot be used here for %s', errorCode => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode, error: errorCode }, t('common.requestFailed')))
            .toBe(t('workflows.problem.roleTargetUnavailable'));
    });

    it('says why a stopped Run could not go on with a shared account, from the Team\'s own reason', () => {
        const refused = (reason: string) => resolveActionExecutionFailureMessage({ ok: false, errorCode: 'session_team_credential_binding_rejected',
            error: 'Team credential binding refused during Session creation', details: { reason } }, 'fallback');
        expect(refused('access_removed')).toBe(t('session.startFailure.teamCredentialBinding.access_removed'));
        expect(refused('team_visibility_required')).toBe(t('session.startFailure.teamCredentialBinding.runTeamVisibilityRequired'));
    });

    it('reads an error text that is itself a code as that code, never raw', () => {
        const says = (error: string) => presentActionExecutionFailure({ ok: false, errorCode: 'action_failed', error }).reason;
        expect(says('server_unreachable')).toBe(t('settingsPlugins.targetSelection.unreachableThisHome'));
        expect(says('some_future_code')).toBe(t('common.requestFailed'));
        expect(says('The disk is full.')).toBe('The disk is full.');
    });

    it('says that a reply Happier could not read was unreadable, never the raw code', () => {
        // The exact-Home Session reader's typed cause reaches the person as the Action's own code.
        const failure = { ok: false as const, errorCode: 'invalid_response', error: 'invalid_response' };
        expect(resolveActionExecutionFailureMessage(failure, 'fallback')).toBe(t('errors.unreadableReply'));
        expect(presentActionExecutionFailure(failure, 'Request failed', { closedCodesOnly: true }).reason).toBe(t('errors.unreadableReply'));
    });

    it('says to ask the owner when a Team member cannot open the encrypted Environment they deploy', async () => {
        await preloadTranslations('de');
        const previous = getPreferredLanguage();
        const { details, ...failure } = createDeploymentEnvironmentOwnerDeployRefusalV1();
        try {
            setPreferredLanguageFromSettings('de');
            expect(resolveActionExecutionFailureMessage({ ...failure, details }, 'fallback')).toMatch(/verschlüsselte Umgebung.*Bitte ihren Eigentümer/);
            expect(resolveActionExecutionFailureMessage(failure, 'fallback')).not.toMatch(/Eigentümer/);
        } finally { setPreferredLanguageFromSettings(previous); }
    });

    it('says that plugin webhooks are off on this Home when the Home answers not found for an endpoint', () => {
        const failureCause = { phase: 'plugin.webhook.endpoint.ensure', errorClass: 'AxiosError' as const, errorCode: 'not_found', httpStatus: 404 };
        const failure = { ok: false as const, errorCode: 'not_found', error: 'not_found', failureCause };
        expect(resolveActionExecutionFailureMessage(failure, 'fallback')).toBe(t('errors.heartbeatPluginWebhooksDisabled'));
        expect(resolveActionExecutionFailureMessage({ ...failure, failureCause: { ...failureCause, phase: 'artifact.read' } }, 'fallback'))
            .toBe(t('artifacts.notFound'));
    });

    it.each(['agent_signed_out', 'agent_cli_missing', 'agent_cli_not_ready'])('says that the Agent needs its setup when a refused start (%s) carries no names', errorCode => {
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode }, 'fallback')).toMatch(/Agent isn’t ready.*Agents page.*sign in or set it up/);
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode, message: 'Sign in to Codex first.' }, 'fallback')).toBe('Sign in to Codex first.');
    });

    it('says that a plugin page cannot open temporarily, not a text key', () => {
        const failureCause = projectPluginUiOpenSurfaceFailureCauseV1('plugin_surface_open_temporary_unsupported');
        expect(resolveActionExecutionFailureMessage({ ok: false, errorCode: 'unsupported_method', error: 'x', failureCause }, 'fallback'))
            .toBe('This plugin destination can’t open temporarily.');
    });
});
