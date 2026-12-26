import { readRoleLeftOutV1 } from '@happier-dev/protocol/prompts/roles/roleLeftOutV1';
import { isAccountModeDowngradeUnverifiedError } from '@happier-dev/sync-client';
import { API_TOKEN_ENCRYPTED_CONTENT_REFUSAL, API_TOKEN_PRESENT_USER_REFUSAL } from '@happier-dev/protocol/auth/accountApiTokenCredentialV1';
import { describeAccountRoleSettingsStartRefusalV1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { KEEP_ENCRYPTION_KEYS_COMMAND } from '@/sync/domains/machines/machineDaemonRpcErrors';
import { describeMachineRestartBlockedFailure } from '@/sync/domains/machines/restartBlockedCopy';
import { resolveSshSignInFailureCopy } from '@/sync/domains/machines/sshSignInFailureCopy';
import { isDemoUnavailable } from '@/sync/runtime/demoUnavailable';
import { VENDOR_HANDOFF_UNSUPPORTED } from '@happier-dev/agents';
import { MACHINE_MANAGE_REQUIRED } from '@happier-dev/protocol/machines/machineAccessV1';
import type { ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { PendingActivationHoldReasonV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import { INPUT_STOPPED_BEFORE_READ, PROVIDER_REJECTED_BEFORE_ACCEPTANCE } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { SESSION_MODEL_NOT_SAVED_V1, SessionModelTransitionResultV1Schema } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { SESSION_ROLE_NOT_SAVED_V1 } from '@happier-dev/protocol/prompts/roles/sessionRoleEditV1';
import { readPluginUiOpenSurfaceFailureReasonV1, type PluginUiActionFailureV1, type PluginUiActionFailurePresentationV1 } from '@happier-dev/protocol/plugins/ui/client';
import { readSafeFailureDetails } from '@/utils/errors/actionFailureDetails';
import { formatApprovalDecisionFailureLabel } from '@/components/approvals/approvalStatusLabel';
import { isPluginError } from '@happier-dev/protocol/plugins/errors';
import { readPluginActionFailureAuthorPayload } from '@happier-dev/protocol/plugins/actions/invocation';
import { PluginDiagnosticRemediationV1Schema } from '@happier-dev/protocol/daemon/pluginContributionIntrospection';
import { isActionOutcomeUnknownErrorCodeV1, isActionTurnedOffErrorCode, readActionFailureCauseV1, SAVED_CONTENT_AUTHORSHIP_REQUIRED, type SavedContentAuthorshipKind } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DiscussionErrorCodeV1Schema } from '@happier-dev/protocol/discussions/api';
import { MachineElevationFailureV1Schema } from '@happier-dev/protocol/machines/adminAccessV1';
import { MachineReachabilityNativeFailureDetailsV1Schema } from '@happier-dev/protocol/machines/reachability/actionsV1';
import { CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import { MACHINE_RPC_UNREACHABLE_ERROR_CODE, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { isDeploymentTelemetryNotSetUpV1 } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import { readDeploymentInstallationReplacementRefusalV1, readDeploymentMoveStorageFailureDetailsV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { readDeploymentRefusalRecoveryText } from '@/components/projects/deployments/deploymentRecoveryText';
import { PRIVATE_BINARY_STORAGE_UNAVAILABLE_CODE_V1 } from '@happier-dev/protocol/storage/binaryBlobV1';
import { FeatureDecisionSchema } from '@happier-dev/protocol/features/decision';
import { readTeamCreationPolicyRefusalV1 } from '@happier-dev/protocol/teams';
import { PLUGIN_WEBHOOK_HEARTBEAT_DISABLED_V1, PLUGIN_WEBHOOK_HEARTBEAT_ENROLL_FAILURE_PHASE_V1 } from '@happier-dev/protocol/plugins/webhooks/endpointV1';
import { teamsCreateRefusalText } from '@/components/settings/teams/collection/teamsCreateGuidanceText';

import { DEFAULT_LANGUAGE, getPreferredLanguage, getTranslationValue, t, tLoose } from '@/text';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';
import { readProviderRefusalCodeV1 } from '@happier-dev/protocol/providers/refusalTextV1';
import { connectedServiceUxDiagnosticBodyKey } from '@/components/sessions/connectedServices/diagnostics/connectedServiceUxDiagnostics';
import { describeManagedAcquisitionRefusal } from './managedAcquisitionFailureCopy';
import { isMachineAgentStartRefusalCode } from '@/components/machines/agents/machineAgentStartRefusalCode';
import { discussionFailureLabel } from '@/components/discussions/discussionFailureLabel';
import { getSessionInputFailureLabelKey } from '@/components/sessions/pending/pendingMessageVisualState';
import { presentModelChangeRefusedByAgent, presentRunTeamCredentialRejection, readExecutionRunTeamCredentialRejection } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { readTransientAvailabilityFailure } from '@/utils/errors/transientAvailability';
import { isFetchTransportFailure } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { presentStartSavedSecretUnavailable, readSessionSpawnNewFailure, resolveSessionSpawnNewResultFailureMessage, type SessionSpawnFailureCodePlacement } from './sessionSpawnFailurePresentation';
import { resolveApprovalNotSupportedDescriptionKey, resolveExternalActionEnvelopeRefusalCopy, resolveMachineAvailabilityReasonCopy, resolveRequesterAccountMaterialCauseCopy, resolveMachineCustodyRefusalCopy, resolveMachineTargetUnavailableReasonCopy, resolveMachineUnsupportedOperationReasonCopy, resolvePluginSurfaceStaleReasonMessage, resolveReasonCopy, type MachineUnsupportedOperationContext } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import { resolveFeatureAvailabilityArm } from '@/hooks/server/resolveFeatureAvailabilityArm';
import { getUiFeatureDefinition } from '@/sync/domains/features/featureRegistry';
import { readSessionInputHeldCauseV1, type SessionInputHeldCauseV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

export function describeWidgetPublicProfileRefusal(code: unknown): string | null {
    return code === 'widget_public_profile_presentation_unavailable' ? t('widgetAdd.refusals.publicPresentationUnavailable') : null;
}

/**
 * Why the Home refused a widget's inputs, from the refusal's own field reasons: the first field that names a
 * cause the person can act on decides, so a locked Session, a choice that is gone and choices that could not
 * load each say so. A refusal with no such reason keeps the general sentence.
 */
function readWidgetInputsInvalidMessage(details: unknown): string {
    const fields = asRecord(details)?.fields;
    for (const field of Array.isArray(fields) ? fields : []) {
        const record = asRecord(field);
        if (!record) continue;
        const publicRefusal = describeWidgetPublicProfileRefusal(record.reasonCode);
        if (publicRefusal) return publicRefusal;
        if (record.status === 'denied') return t('widgetAdd.refusals.inputsAccessDenied');
        if (record.status === 'unavailable') return t('widgetAdd.refusals.inputsChoicesUnavailable');
        if (record.reasonCode === 'input_type_option_invalid' || record.reasonCode === 'widget_input_option_unavailable') return t('widgetAdd.refusals.inputsChoiceGone');
    }
    return t('widgetAdd.refusals.inputsInvalid');
}

/** Widget write refusals whose reason and next step the person can act on; any other code keeps the caller's fallback. */
function readWidgetRefusalMessage(code: unknown, details?: unknown): string | null {
    switch (code) {
        case 'widget_area_layout_default_protected': return t('projects.dashboard.defaultProtected');
        case 'widget_area_layout_owner_required': return t('errors.permissionDenied');
        case 'widget_area_owner_mismatch': return t('widgetAdd.areaScopeRecovery');
        case 'widget_area_layout_owner_ambiguous':
        case 'widget_area_layout_owner_unavailable': return t('widgetAdd.areaScopeRecovery');
        case 'widget_area_not_found': return t('artifacts.notFound');
        case 'widget_layouts_unavailable': return t('widgetAdd.refusals.areaUnavailable');
        case 'artifact_access_unavailable': return t('widgetAdd.refusals.areaUnavailable');
        case 'invalid_widget_area_record': return t('errors.invalidFormat');
        case 'widget_area_unavailable': return t('widgetAdd.refusals.areaUnavailable');
        case 'widget_area_scope_retired':
        case 'widget_scope_unavailable': return t('widgetAdd.areaScopeRecovery');
        case 'widget_inputs_invalid': return readWidgetInputsInvalidMessage(details);
        case 'widget_type_unavailable': return t('widgetAdd.refusals.typeUnavailable');
        case 'widget_size_unsupported': return t('widgetAdd.refusals.sizeUnsupported');
        case 'widget_edit_denied': return t('widgetAdd.refusals.editDenied');
        default:
            // A write whose acknowledgement never came back (`widget_add_unknown`, `widget_write_ack_unknown`, …) may or may
            // not have landed: say the Home did not confirm it, never that it simply failed.
            return describeWidgetPublicProfileRefusal(code) ??
                (typeof code === 'string' && /^widget_[a-z_]+_unknown$/.test(code) ? t('widgetAdd.refusals.writeUnconfirmed') : null);
    }
}

const SESSION_INPUT_HELD_CAUSE_COPY = {
    // A person's Stop holds a Send; it waits in Pending until a person resumes the Session (docs/pending-delivery.md).
    held_by_person: () => t('errors.sessionHeldByPerson'),
    // A managing Session's Stop holds it until that Session runs its own Resume.
    held_by_manager: () => t('errors.sessionHeldByManager'),
} satisfies Record<SessionInputHeldCauseV1, () => string>;

/** Why a Send waits under a Stop hold, in words; null for any code that is not a hold cause. */
export function describeSessionInputHeldCause(code: unknown): string | null {
    const cause = readSessionInputHeldCauseV1(code);
    return cause ? SESSION_INPUT_HELD_CAUSE_COPY[cause]() : null;
}

/**
 * A Machine's native setup refusal, in words. Action results and recorded Workflow failures (a Setup step's
 * reported code) read the same sentence; the raw code stays with the caller's technical detail.
 */
export function describeMachineNativeFailureCode(code: unknown, details?: unknown, failure?: unknown): string | null {
    const nativeDetails = MachineReachabilityNativeFailureDetailsV1Schema.safeParse(details);
    if (nativeDetails.success) return nativeDetails.data.remedy;
    const restartBlocked = describeMachineRestartBlockedFailure(code, details);
    if (restartBlocked) return restartBlocked;
    const wrapped = asRecord(details);
    const elevation = MachineElevationFailureV1Schema.safeParse(failure
        ?? (wrapped?.kind === 'machineSetup' ? wrapped.failure : undefined));
    if (elevation.success && elevation.data.remedy) return elevation.data.remedy;
    switch (code) {
        case 'invalid_machine_recipe_inputs': return t('machinePresets.setup.recipeInputsInvalid');
        case 'machine_setup_conflict': return t('machinePresets.setup.sourceConflict');
        case 'native_protocol_invalid': return t('errors.machineNativeProtocolInvalid');
        case 'native_check_unavailable': return t('errors.machineNativeCheckUnavailable');
        case 'native_check_unsupported': return t('errors.machineNativeCheckUnsupported');
        case 'native_effect_failed': return t('errors.machineNativeEffectFailed');
        default: return null;
    }
}

/**
 * A runtime family's refusal carries its typed reason inside the envelope's error, in the one format Protocol's
 * `createRuntimeActionDisabledResult` writes (`runtime_action_disabled:<family>:<reason>`); a host-side opener may
 * write the bare reason. Closed decode only: anything else is not a reason and reads as nothing.
 */
export function readRuntimeActionDisabledReason(value: unknown): Readonly<{ family: string | null; reason: string }> | null {
    const record = asRecord(value);
    if ((record?.errorCode ?? record?.code) !== 'runtime_action_disabled' || typeof record?.error !== 'string') return null;
    const namespaced = /^runtime_action_disabled:([a-z][A-Za-z0-9_.]*):([a-z][a-z0-9_]*(?::[a-z][a-z0-9_]*)*)$/u.exec(record.error);
    if (namespaced) return { family: namespaced[1], reason: namespaced[2] };
    return /^[a-z][a-z0-9_]*$/u.test(record.error) && record.error !== 'runtime_action_disabled'
        ? { family: null, reason: record.error } : null;
}

export type FailurePresentationOptions = Readonly<{ safeToRetry?: boolean; notAppliedMessage?: string; closedCodesOnly?: boolean;
    outcomeUnknownMessage?: string;
    reviewStart?: boolean;
    retryIntent?: 'send-question-answer';
    /** Replaces the generic "selected target is unavailable" sentence when the refusal names no more exact reason. */
    targetUnavailableMessage?: string;
    detailsAudience?: 'recipient';
    /** The plugin whose surface or Action failed: its own texts say its own error codes. */
    pluginId?: string;
    /** Where a typed Session-start refusal puts its code: `details` when the caller shows it behind Technical details. */
    spawnCodePlacement?: SessionSpawnFailureCodePlacement;
    machine?: MachineUnsupportedOperationContext;
    serviceCommand?: Readonly<{ service: string; machine: string }> }>;

/** The Home did not answer, so nothing was sent to it. */
export function isHomeUnreachableFailureCode(code: unknown): boolean {
    return code === 'server_unreachable' || code === 'home_unreachable' || code === 'endpoint_offline'
        || code === 'transport_unavailable';
}

/** The Machine itself did not answer: its daemon is offline or its socket is gone. */
export function isMachineUnreachableFailureCode(code: unknown): boolean {
    return code === 'machine_unavailable' || code === 'machine_offline' || code === 'machine_socket_unavailable'
        || code === MACHINE_RPC_UNREACHABLE_ERROR_CODE;
}

/** A sleeping Machine that this command can't start: the Home has no way to, or its owner turned that off. */
export function isMachineStartRequiredFailureCause(cause: unknown): boolean {
    const reason = asRecord(cause)?.nativeErrorReason;
    return reason === 'no_controller' || reason === ('managed_power_required' satisfies PendingActivationHoldReasonV1);
}

/** A refused read needs its prerequisite resolved, rather than another identical attempt. */
export function describeActionExecutionPrerequisite(code: unknown): Readonly<{
    message: string;
    recovery: 'machine_security' | 'machine_console' | 'access';
}> | null {
    if (code === 'not_preauthorized') {
        return { message: t('machineDetailPage.security.reasons.restorePasswordlessSudo'), recovery: 'machine_console' };
    }
    if (code === 'mode_none') {
        return { message: t('machineDetailPage.security.reasons.needsAdminToCheck'), recovery: 'machine_security' };
    }
    if (code === 'action_forbidden' || code === 'credential_scope_denied' || code === 'source_access_denied'
        || code === 'artifact_access_forbidden' || code === 'artifact_kind_internal'
        || code === 'project_account_access_denied' || code === 'session_access_denied' || code === 'deployment_access_denied'
        || code === 'forbidden' || code === 'access_denied'
        || code === 'permission_denied' || code === 'denied'
        || code === RPC_ERROR_CODES.FORBIDDEN) {
        return { message: t('errors.permissionDenied'), recovery: 'access' };
    }
    if (code === MACHINE_MANAGE_REQUIRED) return { message: t('toolView.actionOutcome.cause.machineManageRequired'), recovery: 'access' };
    if (code === 'manager_forbidden') return { message: t('sessionWork.putUnder.errors.forbidden'), recovery: 'access' };
    return null;
}

function describeSavedContentAuthorshipRefusal(code: unknown, details: unknown): string | null {
    if (code !== SAVED_CONTENT_AUTHORSHIP_REQUIRED) return null;
    const recovery = asRecord(details);
    const keys = {
        workflow: 'errors.workflowAuthorshipRequired',
        environment: 'errors.environmentAuthorshipRequired',
        preset: 'errors.presetAuthorshipRequired',
        pluginArchive: 'errors.pluginArchiveAuthorshipRequired',
    } as const satisfies Record<SavedContentAuthorshipKind, string>;
    const kind = recovery?.savedContentKind;
    if (typeof kind !== 'string' || !Object.hasOwn(keys, kind)) return null;
    const message = t(keys[kind as SavedContentAuthorshipKind]);
    return recovery?.finishDeviceUpdate === true
        ? t('errors.savedContentAuthorshipUpdateFirst', { recovery: message })
        : message;
}

const MACHINE_CODE_TOKEN = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/;

const accountSettingsRefusalMessageKeys = {
    'review-withheld': 'workflows.problem.encryptedSharedMachineReviewUnavailable',
    'read-failed': 'workflows.problem.accountRolesUnavailable',
} as const;

export function describeActionAccountSettingsRefusal(failure: Parameters<typeof describeAccountRoleSettingsStartRefusalV1>[0]) {
    const refusal = describeAccountRoleSettingsStartRefusalV1(failure);
    return refusal && { ...refusal, messageKey: accountSettingsRefusalMessageKeys[refusal.kind] };
}

/**
 * A plugin says its own error codes in its own language files, one text per code: `plugins.<plugin>.failure.<code>`.
 * The author's sentence is English and can hold more (an address, a name, a number), so it stays for an English
 * reader and becomes a detail beside the text for everyone else.
 */
function readPluginFailureText(code: unknown, authored: string | null, options?: FailurePresentationOptions): string | null {
    if (!options?.pluginId || typeof code !== 'string') return null;
    if (authored && getPreferredLanguage() === DEFAULT_LANGUAGE) return null;
    const text = getTranslationValue(pluginFailureTextKey(options.pluginId, code));
    return typeof text === 'string' ? text : null;
}

function pluginFailureTextKey(pluginId: string, code: string): string {
    return `plugins.${pluginId.replace(/^happier\./, '')}.failure.${code}`;
}

/** What a plugin says about its own error code, for a screen that has its own words for every other code. */
export function resolvePluginOwnFailureText(
    failure: Readonly<{ code: string; message?: string }>,
    pluginId: string,
): Readonly<{ reason: string; original: string | null }> | null {
    const text = readPluginFailureText(failure.code, null, { pluginId });
    if (text === null) return null;
    const authored = failure.message?.trim() || null;
    const reason = readPluginFailureText(failure.code, authored, { pluginId }) ?? authored ?? text;
    return { reason, original: readReplacedAuthorSentence({ ok: false, errorCode: failure.code, ...(authored === null ? {} : { message: authored }) }, { pluginId }) };
}

/** The author's sentence behind a plugin text that replaced it, unless it is that same text in English. */
function readReplacedAuthorSentence(failure: PluginUiActionFailureV1, options?: FailurePresentationOptions): string | null {
    const authored = failure.message?.trim();
    if (!authored || !readPluginFailureText(failure.errorCode, authored, options)) return null;
    return authored === getTranslationValue(pluginFailureTextKey(options!.pluginId!, failure.errorCode), DEFAULT_LANGUAGE) ? null : authored;
}

function readFailureMessage(value: unknown, options?: FailurePresentationOptions): string | null {
    if (isDemoUnavailable(value)) return t('common.demo.notInDemoReason');
    const record = asRecord(value);
    if (!record) return null;
    const code = record.errorCode ?? record.code ?? record.rpcErrorCode;
    const authorship = describeSavedContentAuthorshipRefusal(code, record.details);
    if (authorship) return authorship;
    if (code === 'session_crew_unavailable') return t('crews.sessionEditUnavailable');
    if (code === SESSION_ROLE_NOT_SAVED_V1) return t('crews.roleNotSaved');
    if (code === SESSION_MODEL_NOT_SAVED_V1) return t('session.modelTransitionFailure.notSaved');
    if (code === PLUGIN_WEBHOOK_HEARTBEAT_DISABLED_V1.error
        && readActionFailureCauseV1(record.failureCause).phase === PLUGIN_WEBHOOK_HEARTBEAT_ENROLL_FAILURE_PHASE_V1) {
        return t('errors.heartbeatPluginWebhooksDisabled');
    }
    const settings = describeActionAccountSettingsRefusal({
        errorCode: code,
        details: options?.detailsAudience === 'recipient' ? undefined : record.details,
        failureCause: record.failureCause,
        reviewStart: options?.reviewStart,
    });
    if (settings) return t(settings.messageKey);
    const roleLeftOut = readRoleLeftOutV1(options?.detailsAudience === 'recipient' ? undefined : record.details);
    if (roleLeftOut) return t(`workflows.problem.roleLeftOut.${roleLeftOut.reason}`, { role: roleLeftOut.name });
    if (options?.closedCodesOnly) return readFailureFallbackMessage({
        errorCode: code,
        // Only the runtime refusal's closed reason is read from it; its text never becomes the sentence here.
        error: record.error,
        details: options.detailsAudience === 'recipient' ? undefined : record.details,
        failureCause: record.failureCause,
        status: record.status,
    }, options);
    if (record.type === 'error') {
        const spawn = readSessionSpawnNewFailure(record);
        return spawn ? resolveSessionSpawnNewResultFailureMessage(spawn, undefined, options?.spawnCodePlacement) : null;
    }
    const pluginError = isPluginError(value);
    // Resource snapshots retain adapter diagnostics in `message`; only an
    // authored failure envelope (or PluginError) supplies user-facing repair.
    const authoredMessage = pluginError ? value.data.message
        : !(value instanceof Error) && isFailedResult(record) ? record.message : undefined;
    const message = typeof authoredMessage === 'string' ? authoredMessage.trim() : '';
    const remediation = pluginError ? readPluginActionFailureAuthorPayload(value.data).remediation
        : PluginDiagnosticRemediationV1Schema.safeParse(record.remediation).data;
    // A bare machine token in the message slot ("outcome_unknown") is a code, not the author's words: the typed code says it.
    const authored = message && message !== code && !MACHINE_CODE_TOKEN.test(message) ? message : null;
    const reason = readPluginFailureText(code, authored, options) ?? authored ?? readFailureFallbackMessage(record, options);
    return reason && remediation?.kind === 'retry' ? `${reason} ${t('errors.tryAgain')}` : reason;
}

/** Volume inventory can wrap the target refusal in action_failed and retain its reason in error. */
export function resolveTeardownPreviewUnavailableMessage(
    code: unknown, reason: unknown, cause: ActionFailureCauseV1 | null | undefined,
): string | null {
    if (cause?.phase !== 'deployment.teardown.preview') return null;
    if (cause.errorCode === 'target_unavailable' || (code === 'action_failed' && reason === 'target_unavailable')) {
        return resolveMachineAvailabilityReasonCopy('machine-unavailable');
    }
    return null;
}

export function describeDeploymentMoveStorageFailure(code: unknown, details: unknown): string | null {
    const refusal = readDeploymentMoveStorageFailureDetailsV1(code, details);
    if (!refusal) return null;
    const { service, mount } = refusal;
    switch (refusal.reason) {
        case 'writable_host_bind': return t('projects.deployments.move.writableHostMount', { service, mount });
        case 'anonymous_volume': return t('projects.deployments.move.anonymousVolume', { service, mount });
        case 'unresolved_mount': return t('projects.deployments.move.unresolvedMount', { service, mount });
    }
}

/** Host code copy is the fallback when the author supplied no reason. */
function readFailureFallbackMessage(record: Record<string, unknown>, options?: FailurePresentationOptions): string | null {
    const childSession = readSessionSpawnNewFailure(record);
    if (childSession) {
        return resolveSessionSpawnNewResultFailureMessage(childSession, undefined, options?.spawnCodePlacement);
    }
    // A plugin page hears its host's coarse "denied"; the reason beside it says the person turned the Action off.
    const reason = asRecord(record.details)?.reason;
    const code = isActionTurnedOffErrorCode(reason) ? reason : record.errorCode ?? record.code ?? record.rpcErrorCode;
    // Surfaces that know the Agent and the Machine word this with their names before they ask here.
    if (isMachineAgentStartRefusalCode(code)) return t('machineAgents.agentNotReady');
    if (record.error === API_TOKEN_ENCRYPTED_CONTENT_REFUSAL) return t('errors.apiTokenEncryptedContentRefusal');
    if (record.error === API_TOKEN_PRESENT_USER_REFUSAL) return t('errors.apiTokenPresentUserRefusal');
    if (code === 'api_token_required') return t('approvalProfileConnections.failure.connectionGone');
    const savedSecret = presentStartSavedSecretUnavailable(code, record.details);
    if (savedSecret) return savedSecret;
    if (code === 'recipient_key_unavailable' && asRecord(record.details)?.reason === 'encryption_setup_required') {
        return `${t('errors.clientRequired')} ${t('navigation.restoreWithSecretKey')}.`;
    }
    if (code === 'recipient_key_unavailable' && asRecord(record.details)?.reason === 'update_required') {
        return t('settingsAccount.encryptionUpdateRequired');
    }
    if (isAccountModeDowngradeUnverifiedError({ code })) {
        // A computer refused the work before it started; without that fact it is this device that asks.
        return record.effectAttempted === false
            ? `${t('machineDetailPage.recovery.enrollmentRequired')}. ${t('machineDetailPage.recovery.enrollmentOwner', { command: KEEP_ENCRYPTION_KEYS_COMMAND })}`
            : t('server.homes.accountModeDowngradeUnverifiedTitle');
    }
    if (code === 'REMOTE_RATE_LIMITED') return t('projects.open.githubRateLimited');
    if (code === VENDOR_HANDOFF_UNSUPPORTED) return t('session.actionMenu.handoffUnavailable.agentUnsupported');
    if (code === 'handoff_guest_unsupported') return t('sessionHandoff.failure.guestAgent');
    const transition = SessionModelTransitionResultV1Schema.safeParse(record.details);
    const refusedByAgent = transition.success && !transition.data.ok && transition.data.status === code
        ? presentModelChangeRefusedByAgent(transition.data.status, transition.data.failureCause) : null;
    if (refusedByAgent) return refusedByAgent;
    if (transition.success && !transition.data.ok && transition.data.status === code
        // An unsupported change with its own reason is a refusal of another kind; its reason is read below.
        && (code !== 'unsupported' || (!transition.data.reason && !transition.data.failureCause))) {
        return t(`session.modelTransitionFailure.cause.${transition.data.status}`);
    }
    // A runtime family's refusal is read by its typed reason, not by the family-wide wrapper code. A bare reason
    // code (a Service flow's own refusal) keeps its caller's named copy.
    const runtimeRefusal = readRuntimeActionDisabledReason(record);
    if (runtimeRefusal?.reason === 'browser_view_unavailable') return t('localServices.actions.failure.browserViewUnavailable');
    if (runtimeRefusal?.reason === 'browser_control_unavailable') return t('localServices.actions.failure.browserNotOpenHere');
    const installationReplacement = readDeploymentInstallationReplacementRefusalV1(code, record.details);
    if (installationReplacement) return installationReplacement.remedy;
    if (isDeploymentTelemetryNotSetUpV1(code, record.details)) return t('deploymentTelemetry.sheet.refused.collector_required');
    const moveStorage = describeDeploymentMoveStorageFailure(code, record.details);
    if (moveStorage) return moveStorage;
    const stalePluginViewMessage = typeof code === 'string' ? resolvePluginSurfaceStaleReasonMessage(code) : null;
    if (stalePluginViewMessage) return stalePluginViewMessage;
    const teamCredentialRefusal = readExecutionRunTeamCredentialRejection(code, asRecord(record.details)?.reason);
    if (teamCredentialRefusal) return presentRunTeamCredentialRejection(teamCredentialRefusal.reason);
    const teamCreationRefusal = readTeamCreationPolicyRefusalV1(code, record.details);
    if (teamCreationRefusal) return teamsCreateRefusalText(teamCreationRefusal.reason === 'managed_only'
        ? { kind: 'administered', administratorNames: [] }
        : { kind: 'off' });
    if (code === RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE) return t('errors.networkError');
    // Refused before anything ran, for a cause the Machine could not name: the same press can simply be given again.
    if (code === 'action_not_admitted') return `${t('ui.pluginUi.actionFailed')} ${t('errors.tryAgain')}`;
    if (code === INPUT_STOPPED_BEFORE_READ) return t('session.runtimeFailure.inputStopped');
    if (code === 'database_outcome_unknown') return t('plugins.database.failure.database_outcome_unknown');
    const transient = readTransientFailure(record, options);
    if (transient) return !options?.safeToRetry && transient.effectMayHaveApplied ? t('toolView.pending.unknownDescription') : transient.message;
    // An unconfirmed effect keeps its recovery even when its transport cause is known.
    // One neutral sentence for every surface; drag-and-drop keeps its own list wording at its own call sites.
    if (isActionOutcomeUnknownErrorCodeV1(code)) {
        return options?.outcomeUnknownMessage ?? t(options?.safeToRetry ? 'errors.tryAgain' : 'errors.scmOutcomeUnknown');
    }
    // A transport wrapper can say Forbidden while its producer names unavailable
    // infrastructure. Present that validated cause before the wrapper's generic copy.
    const cause = record.failureCause === undefined ? null : readActionFailureCauseV1(record.failureCause);
    if (cause && !('kind' in cause) && cause.nativeErrorReason === PROVIDER_REJECTED_BEFORE_ACCEPTANCE) {
        return t('session.runtimeFailure.inputRejected');
    }
    if (isMachineStartRequiredFailureCause(cause)) return t('managedWake.startBeforeSend');
    const openSurfaceReason = readPluginUiOpenSurfaceFailureReasonV1(cause ?? undefined);
    if (openSurfaceReason) return t(`pluginSurfaces.openRefusal.${openSurfaceReason}`);
    if (code === 'recipient_key_unavailable' && cause?.phase === 'approval.artifact_create'
        && asRecord(record.details)?.reason === 'encryption_inconsistent') {
        return t('approvals.artifactEncryptionInconsistent');
    }
    const approvalDescriptionKey = resolveApprovalNotSupportedDescriptionKey(code, cause);
    if (approvalDescriptionKey) return t(approvalDescriptionKey);
    if (cause?.phase.startsWith('plugin.webhook.')) {
        switch (cause.errorCode) {
            case 'idempotency_conflict':
            case 'credentialChanged':
            case 'revisionConflict':
                return t('approvals.conflictFailure');
            case 'targetUnavailable':
                return t('settingsPlugins.webhookAdministration.retargetUnavailable');
            case 'targetMismatch':
                return t('settingsPlugins.webhookAdministration.targetChanged');
            case 'incompatible':
                return t('settingsPlugins.webhookAdministration.targetIncompatible');
            case 'replayLimit':
                return t('settingsPlugins.webhookAdministration.replayLimitReached');
            case 'not_found':
                // The Home answers this for its own endpoint routes only while plugin webhooks are off.
                if (cause.phase.startsWith('plugin.webhook.endpoint')) return t('errors.heartbeatPluginWebhooksDisabled');
                break;
            case 'unavailable':
            case 'endpoint_unavailable':
                return cause.phase.startsWith('plugin.webhook.delivery')
                    ? t('settingsPlugins.webhookAdministration.deliveryUnavailable')
                    : t('settingsPlugins.webhookAdministration.endpointUnavailable');
        }
    }
    const envelopeRefusalCopy = resolveExternalActionEnvelopeRefusalCopy(cause);
    if (envelopeRefusalCopy) return envelopeRefusalCopy;
    const requesterMaterialCopy = resolveRequesterAccountMaterialCauseCopy(code, cause, options?.machine?.displayName ?? options?.serviceCommand?.machine);
    if (requesterMaterialCopy) return requesterMaterialCopy;
    const custodyCopy = resolveMachineCustodyRefusalCopy(code, cause);
    if (custodyCopy) return custodyCopy;
    const machineUnsupported = resolveMachineUnsupportedOperationReasonCopy(code, cause, options?.machine);
    if (machineUnsupported) return machineUnsupported;
    if (cause && !('kind' in cause) && cause.errorCode !== null && cause.errorCode !== code) {
        const causeMessage = readFailureFallbackMessage({ code: cause.errorCode, failureCause: cause }, options);
        if (causeMessage) return causeMessage;
    }
    if (code === 'provider_account_grant_stale' || code === 'provider_account_scope_required' || code === 'provider_model_not_found') {
        return t(presentProviderError(code).descriptionKey);
    }
    if (code === CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialScopeMissing) {
        return t(connectedServiceUxDiagnosticBodyKey(code));
    }
    if (code === 'plugin_connected_account_binding_out_of_scope') {
        return t('connectedServices.errors.accountAccessUnavailable');
    }
    if (options?.serviceCommand) {
        const { service, machine } = options.serviceCommand;
        switch (code) {
            case 'service_admission_unavailable':
            case 'service_operation_unavailable':
            case 'service_selection_invalid':
            case 'compose_service_unavailable':
            case 'unsupported_action': return t('machineServices.command.reason.unavailable', { service, machine });
            case 'secret_redaction_unavailable':
            case 'secret_redaction_redeploy_required': return t('machineServices.command.reason.redeploy', { service });
            case 'action_account_scope_changed': return t('machineServices.command.reason.account');
        }
    }
    // A cloud computer can be on while its Happier never confirmed the start; retrying or waiting is the next step.
    if (isMachineUnreachableFailureCode(code) || code === 'native_boot_unconfirmed') {
        return t('errors.daemonUnavailableBody');
    }
    if (code === 'workspace_target_unavailable') return t('files.pane.workspaceUnavailableReason');
    // A Home answer outside its named refusals (5xx, 408, 429) is the Home's own failure; the code stays in details.
    if (code === 'upstream_error' || code === 'service_unavailable' || code === 'home_unknown') return t('errors.serverError');
    if (code === 'command_failed') return t('workflows.problem.commandFailed');
    const discussionCode = typeof code === 'string' && code.startsWith('discussion')
        ? DiscussionErrorCodeV1Schema.safeParse(code) : null;
    if (discussionCode?.success) return discussionFailureLabel(discussionCode.data);
    const prerequisite = describeActionExecutionPrerequisite(code);
    if (prerequisite) return record.kind === 'refused' && prerequisite.recovery === 'access'
        ? t('files.transfers.failureReasons.accessRefused') : prerequisite.message;
    if (code === 'account_key_added_in_another_tab') return t('settingsAccount.keyAddedInAnotherTab');
    if (code === 'contributed_action_unavailable') return t('pluginRuntime.actionUnavailable');
    if (code === 'takeover_required') return t('session.pendingMessages.admissionRejected.takeoverRequired');
    if (code === 'session_input_target_unavailable' || code === 'requester_session_not_current') return t('session.pendingMessages.admissionRejected.targetUnavailable');
    if (code === 'permission_exceeds_ceiling') return t('organizationPolicy.permissionModeChangeRefused');
    if (code === 'client_required') return t('errors.clientRequired');
    if (code === 'secret_save_client_required') return t('errors.secretSaveClientRequired');
    if (code === 'workspace_sync_client_required') return t('errors.workspaceSyncClientRequired');
    if (code === 'secret_use_client_required') return t('errors.secretUseClientRequired');
    if (code === 'resource_in_use') return t('secrets.catalog.inUseTitle');
    // The Home names neither person, so the sentence holds for whichever of the two has no username.
    if (code === 'username-required') return t('friends.bothNeedUsername');
    if (code === 'friends-disabled') return t('friends.disabled');
    if (code === 'cancelled') return t('approvals.failureUnworded');
    if (code === 'admission_unavailable') return t('session.startFailure.cause.admission_unavailable');
    if (code === 'role_policy_unenforceable') return t('errors.rolePolicyUnenforceable');
    if (code === 'compose_docker_tool_unavailable') return t('errors.machineComposeDockerToolUnavailable');
    if (code === 'systemd_tool_unavailable') return t('errors.machineSystemdToolUnavailable');
    if (code === 'machine_admin_access_required') return t('errors.machineAdminAccessRequired');
    if (code === 'machine_network_review_required') return t('errors.machineNetworkReviewRequired');
    if (code === 'managed_cli_unavailable') return t('errors.machineManagedCliUnavailable');
    if (code === 'agent_isolation_unavailable') return t('errors.agentIsolationUnavailable');
    // Sync and Service moves to another person's Machine wait for an owner-decided consent step; none exists yet.
    if (code === 'requester_credential_disclosure_required') return t('errors.requesterCredentialDisclosureRequired');
    if (code === 'requester_account_material_unavailable') return t('errors.requesterAccountMaterialUnavailable', {
        machine: options?.machine?.displayName ?? options?.serviceCommand?.machine ?? t('machines.sharing.accessClass.thisMachine') });
    const heldCause = describeSessionInputHeldCause(code);
    if (heldCause) return heldCause;
    if (code === 'sandbox_unavailable' || code === 'managed_package_missing' || code === 'browser_runtime_provisioning_failed') {
        return resolveReasonCopy({ kind: 'browserFrame', reasonCode: code }).body;
    }
    if (code === 'reviewed_form_changed') return t('errors.reviewedFormChanged');
    if (code === 'human_interrupted') return t('errors.personHadControl');
    if (code === 'profile_exists') return t('browserShell.profile.management.profileExists');
    if (code === 'profile_not_found') return t('browserShell.profile.management.profileNotFound');
    if (code === 'profile_unavailable') return t('browserShell.profile.management.profileUnavailable');
    if (code === 'profile_purge_failed') return t('browserShell.profile.management.profilePurgeFailed');
    if (code === 'managed_browser_required') return t('browserShell.profile.management.managedBrowserRequired');
    if (code === 'file_save_failed' || code === 'file_save_unavailable' || code === 'browser_download_unavailable') {
        return t('files.fileWriteFailed');
    }
    if (code === 'navigation_placement_not_applied'
        || code === 'space_reorder_not_applied'
        || code === 'saved_view_reorder_not_applied') return t('entityDragDrop.reasons.generic');
    if (code === 'project_workspace_unavailable') return t('terminalEmbedded.errors.projectWorkspaceUnavailable');
    if (code === 'terminal_busy') return t('terminalEmbedded.errors.busy');
    const sshFailure = resolveSshSignInFailureCopy(code);
    if (sshFailure) return sshFailure;
    const nativeFailure = describeMachineNativeFailureCode(code, record.details, record.failure);
    if (nativeFailure) return nativeFailure;
    if (code === 'invalid_setting_value' || code === 'account_settings_mutation_invalid'
        || code === 'plugin_settings_invalid_value') return t('settings.writeValueRefused');
    // The plugin Settings owner's typed refusals: the declaration or target moved before the write. Its storage-unavailable codes keep the caller's save-failed sentence.
    if (code === 'plugin_settings_unknown_key' || code === 'plugin_settings_target_not_current') return t('settings.writeContextChanged');
    // A Settings write sets a value, so repeating it after no answer is safe.
    if (code === 'account_settings_mutation_outcome_unknown') return t('errors.tryAgain');
    // The computer was taking over the Account's new state, for example after encryption was switched, and started nothing.
    if (code === 'requester_account_context_unavailable' && record.effectAttempted === false) return t('errors.tryAgain');
    if (code === 'setting_not_bound' || code === 'action_account_scope_changed'
        || code === 'account_settings_mutation_conflict') return t('settings.writeContextChanged');
    if (code === 'mcp_catalog_conflict' || code === 'acp_catalog_conflict' || code === 'revision_conflict'
        || code === 'resource_changed' || code === 'settings_conflict' || code === 'references_conflict'
        || code === 'currentness_conflict' || code === 'coach_remedy_unavailable' || code === 'coach_evidence_not_current') {
        return t('approvals.conflictFailure');
    }
    if (code === 'version_mismatch' || code === 'version-mismatch') return t('artifacts.browser.conflict.title');
    if (code === 'artifact_not_found' || code === 'not_found') return t('artifacts.notFound');
    if (code === 'artifact_content_unavailable') {
        return t((record.status ?? cause?.httpStatus) === 503 ? 'common.unavailable' : 'artifacts.contentUnavailable');
    }
    if (code === PRIVATE_BINARY_STORAGE_UNAVAILABLE_CODE_V1) return t('artifacts.storageUnavailable');
    if (code === 'public_share_not_found') return t('shareSheet.publicLink.gone');
    if (typeof code === 'string' && code.startsWith('project_account_')) return t('widgetAdd.refusals.areaUnavailable');
    if (isHomeUnreachableFailureCode(code)) {
        return options?.retryIntent === 'send-question-answer'
            ? t('tools.askUserQuestion.offlineRetry')
            : t('settingsPlugins.targetSelection.unreachableThisHome');
    }
    if (code === 'unreachable' || (code == null && record.kind === 'unreachable')) return t('errors.networkError');
    if (code === 'invalid_encrypted_envelope' || code === 'plugin_action_input_schema_invalid') return t('common.requestFailed');
    if (code === 'plugin_action_unavailable') return t('ui.pluginUi.actionUnavailable');
    if (code === 'PLUGIN_DAEMON_RUNTIME_UNAVAILABLE') return t('settingsProviders.errors.pluginRuntimeUnavailableDescription');
    if (code === 'preset_limit_reached') return t('machinePresets.limitWaits');
    if (code === 'pool_no_available_machine') return t('machinePresets.poolNoMachine');
    if (code === 'approval_required') return options?.notAppliedMessage ?? t('notifications.activity.permissionFallbackBody');
    if (code === 'approval_stale') return t('approvals.staleFailure');
    if (code === 'present_user_required') return t('settingsActions.reasons.presentUserRequired');
    if (code === 'team_authentication_required') return t('session.access.authenticationRequired');
    if (code === 'team_authentication_unavailable') return t('session.access.authenticationUnavailable');
    // A person's decline keeps the approval vocabulary the App already uses; a surface's own not-applied message still wins.
    if (code === 'approval_rejected') return options?.notAppliedMessage ?? formatApprovalDecisionFailureLabel(code);
    if (code === 'plugin_action_current_intent_rejected') {
        return options?.notAppliedMessage ?? formatApprovalDecisionFailureLabel('approval_rejected');
    }
    if (code === 'approval_canceled') {
        return options?.notAppliedMessage ?? t('voiceSurface.actionCanceled');
    }
    if (isActionTurnedOffErrorCode(code)) {
        // Decode the owner's decision at the public failure boundary; presentation never resolves policy again.
        const decision = FeatureDecisionSchema.safeParse(asRecord(record.details)?.featureDecision).data;
        const titleKey = decision && resolveFeatureAvailabilityArm(decision) === 'policy_disabled' && decision.blockedBy === 'local_policy'
            ? getUiFeatureDefinition(decision.featureId).settingsToggle?.titleKey : undefined;
        return titleKey
            ? t('settingsVoice.pages.conversations.agentFeatureRequired', { feature: tLoose(titleKey) })
            : t('actionConfirmations.turnedOffUnnamedMessage');
    }
    const widgetRefusal = readWidgetRefusalMessage(code, record.details);
    if (widgetRefusal) return widgetRefusal;
    const sessionInputLabel = getSessionInputFailureLabelKey({ code });
    if (sessionInputLabel) return t(sessionInputLabel);
    if (code === 'codex_reset_credit_sign_in_required' || code === 'codex_reset_credit_native_login_required') {
        return t('newSession.codexCloud.signInRequired');
    }
    if (code === 'codex_reset_credit_rejected') return t('errors.operationFailed');
    if (code === 'codex_reset_credit_window_unavailable') return t('session.usageLimitRecovery.resetCreditWindowUnavailable');
    if (code === 'feature_policy_disabled') return t('settingsVoice.pages.conversations.agentFeatureRequired', { feature: t('settingsFeatures.expVoiceAgent') });
    if (code === 'account_mode_mismatch' || code === 'recipient_mode_unsupported') return t('secrets.catalog.status.recipient_mode_unsupported');
    const managedRefusal = typeof code === 'string' ? describeManagedAcquisitionRefusal(code) : null;
    if (managedRefusal) return managedRefusal;
    if (code === 'database_editing_off') return t('plugins.database.access.editingOff');
    if (code === 'database_not_an_editor') return t('plugins.database.access.viewOnly');
    switch (code) {
        case 'read_role_invalid':
        case 'target_mismatch':
        case 'database_connection_refused':
        case 'database_connection_unavailable':
        case 'database_read_role_binding_failed':
        case 'database_read_role_database_unavailable':
        case 'database_read_role_mandatory_roles':
        case 'database_read_role_not_read_only':
        case 'database_read_role_plan_changed':
        case 'database_read_role_setup_failed':
        case 'database_read_role_setup_incomplete':
        case 'database_read_role_tls_hostname_required':
        case 'database_cancelled':
            return t(`plugins.database.failure.${code}`);
    }
    // Telemetry setup repairs its own unconfirmed key; the shared sentence is about a computer.
    const deploymentRefusal = code === 'template_domain_required' || code === 'deployment_docker_socket_access_denied' || code === 'artifact_encryption_material_unavailable'
        || (code === 'installation_key_unbound' && asRecord(record.details)?.recovery !== 'telemetry_setup') ? readDeploymentRefusalRecoveryText(code, record.details) : null;
    if (deploymentRefusal) return deploymentRefusal.remedy;
    if (code === 'installation_key_mismatch' && asRecord(record.details)?.recovery === 'restart_daemon') {
        return readDeploymentRefusalRecoveryText('installation_key_unbound', record.details)?.remedy ?? null;
    }
    // The Home refused the target Machine as offline (its admission's typed availability diagnostic, carried as the
    // HTTP refusal body or as the diagnostic itself): say so instead of a bare "Request failed."
    const targetDetails = code === 'target_unavailable' ? asRecord(record.details) : null;
    const availabilityCopy = targetDetails && resolveMachineTargetUnavailableReasonCopy(targetDetails, options?.machine?.displayName);
    if (availabilityCopy) return availabilityCopy;
    const teardownPreviewCopy = resolveTeardownPreviewUnavailableMessage(code, record.error, cause);
    if (teardownPreviewCopy) return teardownPreviewCopy;
    // A Workflow start whose project folder the target Machine could not use (`workflow_workspace` refusal).
    if (targetDetails?.reason === 'workspace_unavailable') return t('errors.workspaceUnavailableOnMachine');
    if (code === 'target_unavailable') return options?.targetUnavailableMessage ?? t('errors.actionTargetUnavailable');
    // The chosen window closed before the choice was saved: the picker's own sentence asks for another one.
    if (code === 'computer_target_not_available') return t('computerUse.picker.closed');
    if (code === 'machine_not_found') return t('machine.notFoundReason');
    // A read or run that needs a Machine nobody chose (no Session to run in, and no Machine named).
    if (code === 'machine_not_selected') return t('workflows.page.unavailable.machine_not_selected');
    // A read or run that needs a Session nobody chose (a walkthrough's Narrator choices come from its Session).
    if (code === 'session_not_selected') return t('errors.sessionNotSelected');
    // The chosen Role is gone, turned off, or runs as its own Session where background work was asked for.
    if (code === 'role_target_unavailable' || code === 'role_runs_as_mismatch') return t('workflows.problem.roleTargetUnavailable');
    // A typed Session id that opens no Session for this Account (unknown, or not this Account's).
    if (code === 'session_not_found') return t('errors.sessionNotFound');
    if (code === 'session_runner_unavailable') return t('errors.sessionRunnerUnavailable');
    // The computer chosen for a Run did not answer.
    if (code === 'execution_run_target_unavailable') return t('session.startFailure.cause.execution_run_target_unavailable');
    if (code === 'execution_run_contribution_snapshot_unavailable') return t('session.startFailure.cause.execution_run_contribution_snapshot_unavailable');
    // A Home or Machine answer the reader could not parse; the code alone says nothing to a person.
    if (code === 'invalid_response') return t('errors.unreadableReply');
    // A read of the Home that got no answer: a lost connection, or a Home that is down behind its proxy.
    if (code === 'network_error' || code === 'http_error') return t('server.homes.unavailableDescription');
    // The Action executor wraps a fetch rejection in a generic failure and carries its original error class.
    if (code == null || code === 'action_failed') {
        const fetchMessage = record instanceof TypeError ? record.message
            : cause?.errorClass === 'TypeError' && cause.errorCode == null && cause.httpStatus == null && typeof record.error === 'string'
                ? record.error : null;
        if (fetchMessage !== null && isFetchTransportFailure(fetchMessage, true)) return t('errors.networkError');
        const httpStatus = cause?.httpStatus ?? record.status;
        if (httpStatus === 502 || httpStatus === 503 || httpStatus === 504) return t('server.homes.unavailableDescription');
    }
    if (options?.closedCodesOnly) return null;
    // The refusing computer writes a Provider refusal's standard sentence in English; the person reads its translation.
    const refusal = readProviderRefusalCodeV1({ ...record, errorCode: code });
    if (refusal) return t(presentProviderError(refusal).descriptionKey);
    // Error text that only repeats its code leaves the caller's fallback in place.
    // A runtime refusal's error is its reason code, not a sentence.
    const error = typeof record.error === 'string' && !runtimeRefusal ? record.error.trim() : '';
    if (error.length > 0 && error !== code) {
        // An error text can be a bare code itself; it reads as that code, and never as words for a person.
        return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(error) ? readFailureFallbackMessage({ errorCode: error }, options) : error;
    }
    const errorMessage = typeof record.errorMessage === 'string' ? record.errorMessage.trim() : '';
    if (errorMessage.length > 0 && errorMessage !== code) return errorMessage;
    // A provider's typed refusal is true for any Action. Every other cause leaves the caller its own sentence; a failed
    // step's Agent causes belong to `presentWorkflowStepFailure`.
    const provider = ProviderErrorCodeV1Schema.safeParse(code);
    return provider.success ? t(presentProviderError(provider.data).descriptionKey) : null;
}

function readTransientFailure(record: Record<string, unknown> | null, options?: FailurePresentationOptions) {
    return readTransientAvailabilityFailure(record?.errorCode ?? record?.code, options)
        ?? readTransientAvailabilityFailure(asRecord(record?.failureCause)?.errorCode, options);
}

/** Thrown adapters retain the same typed failure copy as Action result envelopes. */
export function resolveActionExecutionErrorMessage(error: unknown, fallbackMessage: string, options?: FailurePresentationOptions): string {
    return readFailureMessage(error, options) ?? fallbackMessage;
}

export function resolveSideChatFailureMessage(reason?: string): string {
    const unavailable = t('sideChat.unavailable');
    if (reason === 'route_claim_unavailable') return `${unavailable} ${t('errors.tryAgain')}`;
    if (reason === 'side_chat_scope_retired') return t('errors.actionTargetUnavailable');
    if (reason === 'route_claim_refused') return t('sideChat.reclaim');
    if (reason === 'not_found') return unavailable;
    return resolveActionExecutionErrorMessage({ code: reason }, unavailable, { closedCodesOnly: true });
}

/** A failed plugin-setting save: the owner's typed refusal in its Settings copy, any other failure in the generic save sentence. */
export function presentPluginSettingSaveFailure(refusalCode: string | null | undefined): string {
    const generic = t('settingsPlugins.genericSettingsSaveError');
    return refusalCode ? resolveActionExecutionErrorMessage({ code: refusalCode }, generic) : generic;
}

function isFailedResult(value: unknown): boolean {
    const record = asRecord(value);
    return record?.ok === false || record?.type === 'error';
}

/** Both thrown adapters and returned Action envelopes use the cause owner's title. */
export function resolveActionExecutionFailureTitle(value: unknown, fallbackTitle: string): string {
    const failure = readActionExecutionFailureRecord(value) ?? asRecord(value);
    if (isDemoUnavailable(failure)) return t('common.demo.notInDemo');
    return readTransientFailure(failure)?.title ?? fallbackTitle;
}

export function readActionExecutionFailureRecord(value: unknown): Record<string, unknown> | null {
    const topLevel = asRecord(value);
    if (!topLevel || isFailedResult(topLevel)) return topLevel;
    const inner = asRecord(topLevel.result);
    if (isFailedResult(inner)) return inner;
    const results = Array.isArray(inner?.results) ? inner.results : [];
    return asRecord(results.find(isFailedResult));
}

export function resolveActionExecutionFailureMessage(
    result: unknown,
    fallbackMessage: string,
    options?: FailurePresentationOptions,
): string | null {
    if (!asRecord(result)) return fallbackMessage;
    const failure = readActionExecutionFailureRecord(result);
    return failure ? readFailureMessage(failure, options) ?? fallbackMessage : null;
}


/** The existing combined reason/recovery copy, with the disclosure's safe reference fields. */
export function presentActionExecutionFailure(failure: PluginUiActionFailureV1, fallbackMessage = t('common.requestFailed'), options?: FailurePresentationOptions): PluginUiActionFailurePresentationV1 {
    // New document and link recipient disclosures use the Action envelope's reference fields.
    const details = options?.detailsAudience === 'recipient' ? {} : readSafeFailureDetails(failure.details);
    const authorSentence = readReplacedAuthorSentence(failure, options);
    const technicalDetails = [
        ...(authorSentence ? [{ key: 'message', label: t('approvals.failureTechnicalLabels.reason'), value: authorSentence }] : []),
        { key: 'code', label: t('workflows.run.technical.failureCode'), value: failure.errorCode },
        ...(failure.requestId ? [{ key: 'requestId', label: t('browserDiagnostics.host.devtools.fields.requestId'), value: failure.requestId }] : []),
        ...(failure.effectAttempted === undefined ? [] : [{ key: 'effectAttempted', label: t('approvals.failureTechnicalLabels.effectAttempted'), value: String(failure.effectAttempted) }]),
        ...Object.entries(details).map(([key, value]) => ({ key, label: key, value: String(value) })),
        ...(failure.failureCause ? [
            { key: 'causePhase', label: t('approvals.failureTechnicalLabels.causePhase'), value: failure.failureCause.phase },
            ...(failure.failureCause.errorClass === 'AxiosError' ? []
                : [{ key: 'errorClass', label: t('approvals.failureTechnicalLabels.errorClass'), value: failure.failureCause.errorClass }]),
            ...(failure.failureCause.errorCode && failure.failureCause.errorCode !== failure.errorCode
                ? [{ key: 'causeCode', label: t('approvals.failureTechnicalLabels.causeCode'), value: failure.failureCause.errorCode }] : []),
            ...('nativeErrorCode' in failure.failureCause && failure.failureCause.nativeErrorCode
                ? [{ key: 'nativeErrorCode', label: t('approvals.failureTechnicalLabels.causeCode'), value: failure.failureCause.nativeErrorCode }] : []),
            ...('nativeErrorReason' in failure.failureCause && failure.failureCause.nativeErrorReason
                ? [{ key: 'nativeErrorReason', label: t('approvals.failureTechnicalLabels.reason'), value: failure.failureCause.nativeErrorReason }] : []),
            ...(failure.failureCause.httpStatus != null ? [{ key: 'httpStatus', label: t('approvals.failureTechnicalLabels.httpStatus'), value: String(failure.failureCause.httpStatus) }] : []),
        ] : []),
    ];
    return { reason: resolveActionExecutionFailureMessage(failure, fallbackMessage, options) ?? fallbackMessage,
        // The presenter currently owns one combined message; never infer a second instruction from code.
        nextStep: null, technicalDetails };
}
