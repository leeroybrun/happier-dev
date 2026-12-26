import {
    SessionAccessErrorCodeV1Schema,
    type SessionAccessErrorCodeV1,
} from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import {
    SessionTeamCredentialBindingMutationRejectionV1Schema,
    SessionTeamCredentialBindingRejectionV1Schema,
} from '@happier-dev/protocol/teams/credentials/sessionBindingRejectionV1';
import { presentSessionTeamCredentialBindingRejection } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { HistoricalSessionSharingError, SessionAccessApiError } from '@/sync/api/session/sessionAccessHttpFailure';
import { readHomeTransportFailure } from '@/sync/http/client';
import { t } from '@/text';
import { HappyError } from '@/utils/errors/errors';
import { readTransientAvailabilityFailure } from '@/utils/errors/transientAvailability';

import { projectSessionAccessLevelLabel } from './projectSessionAccessLevelLabel';
import type { SessionAccessUiError, SessionAccessUiReason } from './sessionAccessEditorTypes';
import { isActionApprovalDeclinedErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';

function sessionAccessFailureMessage(code: string, status?: number): string {
    const transient = readTransientAvailabilityFailure(code);
    if (transient) return transient.effectMayHaveApplied
        ? t('session.access.outcomeUnknown') : transient.message;
    switch (code) {
        case 'public_share_isolation_unavailable':
            return t('session.collaboration.pane.linkUnavailable');
        case 'session_access_external_sharing_disabled':
            return `${t('teams.settings.externalSharingSection')}: ${t('teams.policy.externalSharingDisabled')}`;
        case 'session_access_external_sharing_requires_team_admin':
            return `${t('teams.settings.externalSharingSection')}: ${t('teams.policy.externalSharingAdmins')}`;
        case 'session_access_team_policy_required':
            return t('session.access.teamPolicyRequired');
        case 'session_access_context_policy_unavailable':
            return t('session.access.contextPolicyUnavailable');
        // A manager cannot change their own direct grant. That is an ordinary,
        // explainable row state, so it must never surface as a generic failure.
        case 'session_access_self_grant_invalid':
            return t('session.access.selfGrantManaged');
        case 'session_access_owner_grant_invalid':
            return t('session.access.ownerGrantManaged');
        case 'invalid_request':
            return t('session.access.requestInvalid');
        case 'session_access_session_not_found':
            return t('session.access.sessionNotAvailable');
        case 'session_access_permission_delegation_forbidden':
            return t('session.access.delegationForbidden');
        case 'session_access_permission_delegation_requires_edit':
            return t('session.access.delegationRequiresEdit', {
                view: projectSessionAccessLevelLabel('view'),
                edit: projectSessionAccessLevelLabel('edit'),
                admin: projectSessionAccessLevelLabel('admin'),
            });
        case 'session_access_subject_not_found':
            return t('session.access.subjectNotFound');
        case 'session_access_subject_ineligible':
            return t('session.access.subjectIneligible');
        case 'session_access_authentication_required':
            return t('session.access.authenticationRequired');
        case 'session_access_authentication_unavailable':
            return t('session.access.authenticationUnavailable');
        case 'recipient_key_unavailable':
        case 'recipient_envelope_required':
            return t('session.access.setup');
        case 'session_access_invalid_recipient_envelope':
            return t('session.access.repair');
        // The recipient's grant or keys moved between sealing and storing; nothing was saved.
        case 'recipient_changed':
            return t('session.access.recipientChanged');
        // The Home saying this Session needs no data key is the Plain answer, not
        // an encryption failure: the collection reader already treats it as
        // "nothing to prepare", so the copy must not assert the opposite.
        case 'data_key_not_required':
            return t('session.access.notRequired');
        // This Home's Session sharing is off: state that cause. An update would
        // not change it, so the update copy below must not be reused here.
        case 'session_access_sharing_unavailable':
            return t('session.collaboration.accessUnavailableReason');
        // The Home, not the content, lacks a required capability here: this Session
        // is otherwise usable and updating the Home is the fix.
        case 'unsupported_action':
            return t('session.access.homeUnsupported');
        // The canonical transport now names an ambiguous mutation outcome, so
        // the typed code and the untyped transport loss below share one copy.
        case 'outcome_unknown':
            return t('session.access.outcomeUnknown');
        default:
            return t(status === 403 || code === 'session_access_forbidden'
                ? 'errors.permissionDenied'
                : 'errors.operationFailed');
    }
}

/** The same typed copy owner is used for server failures and disabled row controls. */
export function presentSessionAccessReason(code: SessionAccessErrorCodeV1): SessionAccessUiReason {
    return { code, message: sessionAccessFailureMessage(code) };
}

/**
 * How a settled approval of a Session-access family Action reads to its mounted
 * origin. A declined or canceled approval is the person's own answer — nothing
 * changed and nothing needs reporting — while an execution whose acknowledgement
 * was lost is the family's ordinary unknown outcome and must be reconciled.
 */
export function presentSessionAccessApprovalSettlement(code: string): SessionAccessUiError | null {
    if (isActionApprovalDeclinedErrorCode(code)) return null;
    return presentSessionAccessFailure(new SessionAccessApiError(
        code === 'approval_execution_outcome_unknown' ? 'outcome_unknown' : code,
    ));
}

/** One presentation mapping for grant, context, and public-link access failures. */
export function presentSessionAccessFailure(
    error: unknown,
    options?: Readonly<{ outcomeUnknown?: boolean }>,
): SessionAccessUiError {
    if (options?.outcomeUnknown && !(error instanceof SessionAccessApiError) && !(error instanceof HappyError)) {
        return { code: 'outcome_unknown', message: t('session.access.outcomeUnknown'), retryable: true };
    }
    if (error instanceof HistoricalSessionSharingError) {
        return { code: error.code, message: t('session.access.historicalSessionCannotShare'), retryable: false };
    }
    if (error instanceof SessionAccessApiError) {
        if (SessionTeamCredentialBindingMutationRejectionV1Schema.shape.code.safeParse(error.code).success) {
            const reason = SessionTeamCredentialBindingRejectionV1Schema.safeParse(
                error.failureCause && 'nativeErrorReason' in error.failureCause ? error.failureCause.nativeErrorReason : undefined);
            return {
                code: error.code,
                message: reason.success
                    ? presentSessionTeamCredentialBindingRejection(reason.data)
                    : t('session.startFailure.cause.teamCredential'),
                retryable: false,
            };
        }
        const message = sessionAccessFailureMessage(error.code, error.status);
        // Deferred approval supplies the owner's code without its HTTP status.
        // The same closed grant and context refusals stay settled in both paths.
        const terminal = SessionAccessErrorCodeV1Schema.safeParse(error.code).success
            || (error.status !== undefined && error.status >= 400 && error.status < 500)
            || error.code === 'public_share_isolation_unavailable'
            || error.code === 'unsupported_action';
        return { code: error.code, message, retryable: !terminal };
    }
    if (error instanceof HappyError) {
        return { code: error.code ?? 'session_access_failed', message: error.message, retryable: error.canTryAgain };
    }
    const transportFailure = readHomeTransportFailure(error);
    if (transportFailure) {
        return { code: transportFailure, message: t('teams.unavailable.offline'), retryable: true };
    }
    return { code: 'session_access_failed', message: t('errors.operationFailed'), retryable: true };
}
