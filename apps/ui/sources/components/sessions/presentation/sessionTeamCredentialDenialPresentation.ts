import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { ProviderBrokerAdmissionFailureCodeV1Schema } from '@happier-dev/protocol/providers/brokerRouteGrantV1';

import {
    credentialApprovalFailureMessage,
    formatLimitResetUtc,
    limitMetricLabel,
} from '@/components/settings/teams/credentials/teamCredentialPresentation';
import { t } from '@/text';
import { teamCredentialOwnerHandoffLabel, teamCredentialReconnectPresentation, teamCredentialShareRefusalForMember } from '@/components/settings/teams/credentials/sourceHealthPresentation';

import { presentSessionTeamCredentialBindingRejection, readExecutionRunTeamCredentialRejection } from './sessionRuntimeIssuePresentation';

export type SessionTeamCredentialDenialPresentation = Readonly<{
    kind: 'team-credential-denied';
    action: 'choose-model';
    /** The shared credential the requester selected, when the refusal named one. */
    resourceId: string | null;
    title: string;
    body?: string;
    actionLabel: string;
}>;

/**
 * What a member is told when the Home broker refuses a request made with a
 * shared Team credential.
 *
 * The classifier already turned the broker's typed 403 into
 * `source: 'team_credential'` plus the recipient-safe facts; without this arm the
 * member only ever saw the runtime's sanitized preview and could not tell *which*
 * shared credential refused, why, or when an exhausted allowance returns.
 *
 * No copy is invented here. The admission code reads in the same words the
 * credential surfaces already use (`credentialApprovalFailureMessage`), and an
 * exhausted ceiling names its measure and reset through the same two helpers the
 * model picker renders. A refusal without resource attribution can carry its
 * closed reason in the Session issue's failure cause.
 */
export function presentSessionTeamCredentialDenial(input: Readonly<{
    issue: SessionRuntimeIssueV1 | null | undefined;
    /** Display name of that credential, when this viewer's catalog carries it. */
    resolveResourceDisplayName: (resourceId: string) => string | null;
    /** Who shared it, when this viewer's catalog says so. */
    resolveSourceOwnerName?: (resourceId: string) => string | null;
}>): SessionTeamCredentialDenialPresentation | null {
    const issue = input.issue;
    if (!issue || issue.source !== 'team_credential') return null;
    const denial = issue.teamCredential ?? null;
    const resourceId = denial?.resourceId ?? null;
    const usageLimit = denial?.usageLimit ?? null;
    const reason = denial?.reasonCode
        ?? ProviderBrokerAdmissionFailureCodeV1Schema.safeParse(issue.failureCause?.code).data;
    const bindingReason = reason === 'access_removed' ? reason
        : reason === undefined
            ? readExecutionRunTeamCredentialRejection(issue.failureCause?.code, issue.failureCause?.providerErrorCode)?.reason
            : undefined;
    const reconnect = teamCredentialReconnectPresentation(reason);
    const details = [
        resourceId === null ? null : input.resolveResourceDisplayName(resourceId),
        // A reconnect refusal is its title; the body adds only who can reconnect it.
        bindingReason ? presentSessionTeamCredentialBindingRejection(bindingReason)
            : reason === undefined ? null : reconnect ? teamCredentialOwnerHandoffLabel() : teamCredentialShareRefusalForMember(reason, resourceId === null ? null : input.resolveSourceOwnerName?.(resourceId))
                ?? credentialApprovalFailureMessage(reason) ?? reason,
        usageLimit?.metric === undefined ? null : limitMetricLabel(usageLimit.metric),
        usageLimit?.remaining === undefined ? null : t('teams.credentials.limits.remaining', { remaining: usageLimit.remaining }),
        usageLimit === null ? null : formatLimitResetUtc(usageLimit.resetsAtUtc),
    ].filter((part): part is string => Boolean(part));
    return {
        kind: 'team-credential-denied',
        action: 'choose-model',
        resourceId,
        title: reconnect?.title ?? t('teams.credentials.sessionDeniedTitle'),
        ...(details.length > 0 ? { body: details.join(' · ') } : {}),
        actionLabel: reason === 'model_not_allowed'
            ? t('session.providerBinding.chooseModelAction')
            : t('teams.credentials.recovery.chooseAnother'),
    };
}
