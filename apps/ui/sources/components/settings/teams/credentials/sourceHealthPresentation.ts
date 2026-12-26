import { CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';

import { t } from '@/text';

/** Present a confirmed source fact; absence or upstream prose is not authentication evidence. */
export function teamCredentialReconnectPresentation(code: unknown, sourceOwnerDisplayName?: string | null) {
    if (code !== CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired) return null;
    const title = t('connectedServices.diagnostics.title.connected_service_credential_reconnect_required');
    return { title, message: [title, teamCredentialOwnerHandoffLabel(sourceOwnerDisplayName)].join('. ') };
}

/** The Home's typed reason for a share its sharer still has to share again. */
export function isTeamCredentialShareAgainReason(reason: unknown): boolean {
    return reason === 'share_again_required';
}

/** Explain a shared credential refusal to the member who made the request. */
export function teamCredentialShareRefusalForMember(code: unknown, sourceOwnerDisplayName?: string | null): string | null {
    if (code === 'request_constraint_unsupported') return t('teams.credentials.share.requestConstraintUnsupported');
    if (code === 'share_record_unavailable') return t('teams.credentials.share.memberCheckFailed');
    if (code === 'shared_connection_changed') return teamCredentialConnectionChangedMessage(sourceOwnerDisplayName);
    if (code === 'shared_connection_off') return teamCredentialConnectionOffMessage(sourceOwnerDisplayName);
    if (!isTeamCredentialShareAgainReason(code)) return null;
    return `${t('teams.credentials.share.againWaiting')} ${teamCredentialShareAgainHandoff(sourceOwnerDisplayName)}`;
}

/** Its owner changed the connection after sharing it, so only they can share the new version. */
export function teamCredentialConnectionChangedMessage(sourceOwnerDisplayName?: string | null): string {
    const name = sourceOwnerDisplayName?.trim();
    return name ? t('teams.credentials.share.connectionChangedNamed', { name })
        : `${t('teams.credentials.share.connectionChanged')} ${teamCredentialShareAgainHandoff()}`;
}

/** The connection is turned off, for its owner too, and only they can turn it on. */
export function teamCredentialConnectionOffMessage(sourceOwnerDisplayName?: string | null): string {
    const name = sourceOwnerDisplayName?.trim();
    return name ? t('teams.credentials.share.connectionOffNamed', { name })
        : `${t('teams.credentials.share.connectionOff')} ${t('teams.credentials.share.connectionOffAsk')}`;
}

/** "Ask <sharer> to share it again.", or the person who shared it when the name isn't known. */
export function teamCredentialShareAgainHandoff(sourceOwnerDisplayName?: string | null): string {
    const name = sourceOwnerDisplayName?.trim();
    return name ? t('teams.credentials.share.askAgainNamed', { name }) : t('teams.credentials.share.askAgain');
}

/** "Ask <owner> …" when the projection names the source owner, otherwise the person who shared it. */
export function teamCredentialOwnerHandoffLabel(sourceOwnerDisplayName?: string | null): string {
    const name = sourceOwnerDisplayName?.trim();
    return name
        ? t('teams.credentials.recovery.ownerHandoffNamed', { name })
        : t('teams.credentials.recovery.ownerHandoff');
}
