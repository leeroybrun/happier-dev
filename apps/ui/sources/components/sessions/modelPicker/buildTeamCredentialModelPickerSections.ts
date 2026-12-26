import { createElement } from 'react';
import { teamsUnavailableHomeReason, type TeamsDirectoryUnavailableHome } from '@/components/settings/teams/teamsDirectoryViewState';
import { teamCredentialCatalogStatusLabel } from '@/components/settings/teams/credentials/catalogStatusPresentation';
import type { TeamCredentialResourceStatus } from '@/sync/domains/teams/teamCredentialResourceStatus';
import type { TeamCredentialProviderModelSelectionV1, TeamCredentialResourceCatalogEntryV1 } from '@happier-dev/protocol/teams';
import { readTeamCredentialDeliveryReadinessV1 } from '@happier-dev/protocol/teams/credentials/readinessV1';
import { readTeamCredentialSessionUseRequirementV1 } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { needsOwnStartTeamKeyV1 } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import type { ProviderErrorCodeV1 } from '@happier-dev/protocol/providers/errors';
import { resolveProviderModelCapabilityCompatibilityV1 } from '@happier-dev/protocol/providers/binding-compatibility';

import { t } from '@/text';
import { presentProviderError } from '@/providers/connection/errorPresentation';
import { describeSharedUnreadableKey, type SharedConnectionName } from '@/providers/connection/unreadableKey';
import { resolveAccountAgentProviderRequirements } from '@/providers/catalog/accountProviderDeclarations';
import { deliveryModeLabel as teamCredentialDeliveryLabel } from '@/sync/domains/teams/teamCredentialDeliveryPresentation';
export { teamCredentialDeliveryLabel };
import { resourceShortUnavailableLabel, resourceStateLabel } from '@/components/settings/teams/credentials/readinessPresentation';
import { teamCredentialCatalogConfidenceLabel } from '@/components/settings/teams/credentials/catalogConfidencePresentation';
import { describeTeamCredentialSelectionConsequence, projectTeamCredentialSelectionConsequence } from '@/components/sessions/teamCredentials/teamCredentialSelection';
import { formatLimitResetUtc, limitMetricLabel, sourceKindLabel, teamCredentialRecoveryLabel, teamCredentialRecoveryPresentation } from '@/components/settings/teams/credentials/teamCredentialPresentation';
import { describeDirectDeliveryVisibility } from '@/components/sessions/teamCredentials/directDeliveryDisclosure';
import { StatusPill } from '@/components/ui/status/StatusPill';
import { presentRunTeamCredentialRejection } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import type { buildSessionModelPickerSections, SessionModelPickerOption, SessionModelPickerSection } from './buildSessionModelPickerSections';
import type { FavoriteModelRef } from '@happier-dev/protocol/providers/modelFavoritesV1';
import { sessionModelSelectionKey } from './sessionModelSelectionKey';
import { sessionModelProtocolEligible } from './sessionModelProtocolEligibility';

type TeamCredentialDisplayNames = Readonly<Record<string, string | null>> | undefined;

/** The shared connection by name, for a sentence about it; null where its private name can't be read. */
export function readSharedConnectionName(
    resource: Pick<TeamCredentialResourceCatalogEntryV1, 'id' | 'sourceOwnerDisplayName'>, displayNames: TeamCredentialDisplayNames,
): SharedConnectionName | null {
    const connectionName = displayNames?.[resource.id]?.trim();
    return connectionName ? { connectionName, sharedBy: resource.sourceOwnerDisplayName } : null;
}

function teamCredentialDeliveryUnavailableReason(reason: ProviderErrorCodeV1, connection: SharedConnectionName | null,
    deliveryMode?: TeamCredentialProviderModelSelectionV1['deliveryMode'], short = false): string {
    if (short) return t(presentProviderError(reason).titleKey);
    if (reason === 'provider_secret_unavailable' && connection) return describeSharedUnreadableKey(connection);
    if (deliveryMode === 'vendor-native' && reason === 'provider_credential_transport_unavailable') {
        return t('teams.credentials.errors.nativeDeliveryUnavailable');
    }
    return t(presentProviderError(reason).descriptionKey);
}

export function teamCredentialUnavailableReason(
    resource: TeamCredentialResourceCatalogEntryV1,
    deliveryMode?: TeamCredentialProviderModelSelectionV1['deliveryMode'],
    short = false,
    displayNames?: TeamCredentialDisplayNames,
): string | null {
    if (resource.deliveryUnavailableReason) {
        const unavailableMode = deliveryMode ?? (resource.allowedRoutes?.includes('vendor-native') ? 'vendor-native' : undefined);
        return teamCredentialDeliveryUnavailableReason(resource.deliveryUnavailableReason, readSharedConnectionName(resource, displayNames), unavailableMode, short);
    }
    const readiness = deliveryMode ? readTeamCredentialDeliveryReadinessV1(resource.readiness, deliveryMode) : resource.readiness;
    if (short) return readiness.kind === 'available' ? null : resourceShortUnavailableLabel(readiness);
    switch (readiness.kind) {
        case 'available': return null;
        case 'broker_unavailable': return t('teams.credentials.errors.brokerUnavailable');
        case 'source_unavailable': return resourceStateLabel(readiness);
        case 'update_required': return t('teams.unavailable.updateRequired');
        case 'policy_denied': return t('teams.credentials.forbidden');
        case 'limit_reached': return [
            t('teams.credentials.limits.reached'), readiness.metric === undefined ? null : limitMetricLabel(readiness.metric),
            readiness.resetsAtUtc ? formatLimitResetUtc(readiness.resetsAtUtc) : null,
        ].filter((part): part is string => Boolean(part)).join(' · ');
        case 'resource_corrupt': return resourceStateLabel(readiness);
        case 'resource_unavailable': return t('teams.credentials.detail.notFound');
    }
}

/** The sentence about an unreadable key already says what to do, so nothing repeats it. */
export function namesOwnRecovery(resource: TeamCredentialResourceCatalogEntryV1, displayNames: TeamCredentialDisplayNames): boolean {
    return resource.deliveryUnavailableReason === 'provider_secret_unavailable' && readSharedConnectionName(resource, displayNames) !== null;
}

/** A saved share can outlive its catalog row or the person's membership. */
export function retainedTeamModelUnavailableReason(
    ref: Extract<FavoriteModelRef, { source: 'team_resource' }>,
    input: Pick<Parameters<typeof buildSessionModelPickerSections>[0], 'teamCredentialResources' | 'teamCredentialResourceStatusByKey' | 'teamCredentialDisplayNames'>
        & Readonly<{ teamCredentialCatalogCondition?: Pick<TeamsDirectoryUnavailableHome, 'reason'> | null }>,
): string {
    const status = input.teamCredentialResourceStatusByKey?.get(`${ref.teamId}:${ref.resourceId}`);
    const resource = input.teamCredentialResources?.find(candidate => candidate.teamId === ref.teamId && candidate.id === ref.resourceId);
    return (status && teamCredentialCatalogStatusLabel(status))
        ?? (resource ? teamCredentialUnavailableReason(resource, ref.deliveryMode, false, input.teamCredentialDisplayNames) : null)
        ?? (input.teamCredentialCatalogCondition ? teamsUnavailableHomeReason(input.teamCredentialCatalogCondition) : null)
        ?? t(resource ? 'settingsProviders.models.connectionUnavailable' : 'teams.credentials.detail.notFound');
}

function teamCredentialModelUnavailableReason(
    resource: TeamCredentialResourceCatalogEntryV1,
    row: TeamCredentialResourceCatalogEntryV1['providerModels'][number],
    displayNames: TeamCredentialDisplayNames,
    short = false,
): string | null {
    if (row.deliveryUnavailableReason) return teamCredentialDeliveryUnavailableReason(row.deliveryUnavailableReason,
        readSharedConnectionName(resource, displayNames), row.selection.deliveryMode, short);
    switch (row.availability) {
        case 'available': return teamCredentialUnavailableReason(resource, row.selection.deliveryMode, short, displayNames);
        case 'source_owner_required': return t(short ? 'teams.credentials.unavailableShort.askOwner' : 'teams.credentials.errors.sourceOwnerRequired');
        case 'resource_corrupt': return short ? resourceShortUnavailableLabel({ kind: 'resource_corrupt' }) : resourceStateLabel({ kind: 'resource_corrupt' });
        case 'policy_denied': return short ? resourceShortUnavailableLabel({ kind: 'policy_denied' }) : t('teams.credentials.forbidden');
    }
}

/** Read the worker's refusal, including failures that could not produce compatibility. */
function isTeamCredentialModelIncompatible(row: TeamCredentialResourceCatalogEntryV1['providerModels'][number]): boolean {
    return row.compatibility?.result.status === 'incompatible'
        || row.deliveryUnavailableReason === 'provider_incompatible_with_agent';
}

/** Share exact-Agent admission between offered rows and retained-selection recovery. */
export function createTeamCredentialModelEligibility(
    input: Pick<Parameters<typeof buildSessionModelPickerSections>[0], 'agentTargetKey' | 'declarationContext' | 'providerProtocols'>,
): (row: TeamCredentialResourceCatalogEntryV1['providerModels'][number] | null) => boolean {
    const requirements = resolveAccountAgentProviderRequirements(input.agentTargetKey, input.declarationContext);
    return row => requirements.kind === 'known' && (!row || (
        row.selection.agentTargetKey === input.agentTargetKey
        && sessionModelProtocolEligible(input.providerProtocols, row.compatibility?.result, row.selection)
        && !isTeamCredentialModelIncompatible(row)
        && !resolveProviderModelCapabilityCompatibilityV1({
            required: requirements.requirements.required, model: row.descriptor,
        }).incompatible
    ));
}

/**
 * A shared credential's name in a picker. Its label is private and may not be readable here; then it is named by
 * what it shares ("Connected account"), never by the word "Unavailable", which would read as its state.
 */
export function presentTeamCredentialPickerName(
    resource: Pick<TeamCredentialResourceCatalogEntryV1, 'id' | 'sourcePresentation'>,
    displayNames: Readonly<Record<string, string | null>> | undefined,
): string {
    return displayNames?.[resource.id]?.trim()
        || (resource.sourcePresentation ? sourceKindLabel(resource.sourcePresentation) : t('teams.credentials.title'));
}

/**
 * How the account reaches the Agent, where it matters to the person: a sign-in that goes to the computer can be read
 * there. One that stays with the Team's own computer changes nothing for them, so it says nothing.
 */
function teamCredentialWayNote(deliveryMode: TeamCredentialProviderModelSelectionV1['deliveryMode']): string | null {
    switch (deliveryMode) {
        case 'brokered': return null;
        case 'direct': return describeDirectDeliveryVisibility();
        case 'vendor-native': return teamCredentialDeliveryLabel(deliveryMode);
    }
}

export function buildTeamCredentialModelPickerSections(
    input: Pick<Parameters<typeof buildSessionModelPickerSections>[0],
        'agentTargetKey' | 'declarationContext' | 'providerProtocols' | 'teamCredentialResources'
        | 'teamCredentialDisplayNames' | 'teamNameById' | 'homeNameByTeamId'
        | 'teamCredentialResourceStatusByKey' | 'onRecoverTeamCredentialResource' | 'teamCredentialUsePrimaryTeamId' | 'forWorkflowStep'>,
    modelEligible = createTeamCredentialModelEligibility(input),
): SessionModelPickerSection[] {
    if (!input.teamCredentialResources?.length) return [];
    return input.teamCredentialResources.flatMap((resource): SessionModelPickerSection[] => {
        // Filtering every model must not create a generic refusal placeholder for another Agent.
        const displayName = presentTeamCredentialPickerName(resource, input.teamCredentialDisplayNames);
        const eligibleModels = resource.providerModels.filter(modelEligible);
        if (resource.providerModels.length > 0 && eligibleModels.length === 0) return [];
        const requirement = input.teamCredentialUsePrimaryTeamId !== undefined && resource.sessionUsePolicy
            ? readTeamCredentialSessionUseRequirementV1({ policy: resource.sessionUsePolicy, teamId: resource.teamId, primaryTeamId: input.teamCredentialUsePrimaryTeamId })
            : null;
        const status: TeamCredentialResourceStatus = input.teamCredentialResourceStatusByKey?.get(`${resource.teamId}:${resource.id}`)
            ?? { kind: input.teamCredentialResourceStatusByKey ? 'pending' : 'current' };
        const current = status.kind === 'current';
        const resourcePolicyReason = current && requirement ? presentRunTeamCredentialRejection(requirement) : null;
        const readPolicyReason = (row: (typeof eligibleModels)[number]) => resourcePolicyReason
            ?? (current && input.forWorkflowStep && needsOwnStartTeamKeyV1(row.selection)
                ? t('session.startFailure.teamCredentialBinding.ownStartRequired') : null);
        const teamName = input.teamNameById?.[resource.teamId] ?? t('teams.title');
        const homeName = input.homeNameByTeamId?.[resource.teamId];
        const accountName = `${displayName} · ${teamName}`;
        const isAvailable = (row: (typeof eligibleModels)[number]) => !readPolicyReason(row) && current
            && readTeamCredentialDeliveryReadinessV1(resource.readiness, row.selection.deliveryMode).kind === 'available'
            && row.availability === 'available';
        // What is true of the whole account stands once under its heading: who sees the Session, and where the
        // sign-in goes. Only an account offered both ways says the way on its rows.
        const availableWays = new Set(eligibleModels.filter(isAvailable).map(row => row.selection.deliveryMode));
        const sharedWay = availableWays.size === 1 ? [...availableWays][0]! : null;
        const note = availableWays.size === 0 ? null : [
            describeTeamCredentialSelectionConsequence(projectTeamCredentialSelectionConsequence(resource, 'brokered')),
            sharedWay ? teamCredentialWayNote(sharedWay) : null,
        ].filter((value): value is string => Boolean(value)).join(' ') || null;
        const options = eligibleModels.flatMap((row): SessionModelPickerOption[] => {
            const available = isAvailable(row);
            const policyReason = readPolicyReason(row);
            const way = available ? teamCredentialWayNote(row.selection.deliveryMode)
                : row.selection.deliveryMode === 'brokered' ? null : teamCredentialDeliveryLabel(row.selection.deliveryMode);
            const confidence = teamCredentialCatalogConfidenceLabel(row);
            const experimental = row.compatibility?.result.status === 'experimental'
                ? t('settingsProviders.models.experimental') : null;
            // What choosing this row means, said in the list because nothing asks again afterwards.
            const consequence = available ? describeTeamCredentialSelectionConsequence(
                projectTeamCredentialSelectionConsequence(resource, row.selection.deliveryMode),
            ) : null;
            const unavailableReason = policyReason ?? (current ? teamCredentialModelUnavailableReason(resource, row, input.teamCredentialDisplayNames) : teamCredentialCatalogStatusLabel(status));
            // Recovery remains a description unless this consumer can open the resource.
            const recoveryPresentation = available || policyReason ? null : teamCredentialRecoveryPresentation(
                resource.recoveryAction, { isSourceCustodian: false },
            );
            const recovery = recoveryPresentation === null || namesOwnRecovery(resource, input.teamCredentialDisplayNames)
                ? null : teamCredentialRecoveryLabel(recoveryPresentation);
            return [{
                value: row.selection,
                upstreamRef: row.descriptor.upstreamRef,
                label: row.descriptor.name || row.selection.modelId,
                // The heading names the account, so a search for it still finds its models.
                searchText: `${row.selection.modelId} ${accountName}`,
                ...(experimental ? { titleAccessory: createElement(StatusPill, {
                    testID: `team-provider-model-experimental:${sessionModelSelectionKey(row.selection)}`,
                    variant: 'neutral', hideDot: true, label: experimental,
                }) } : {}),
                source: { label: accountName, native: false, inDescription: true },
                description: [available && sharedWay ? null : way, confidence, unavailableReason, recovery]
                    .filter((value): value is string => Boolean(value)).join(' · ') || undefined,
                standaloneDescription: [accountName, row.selection.deliveryMode === 'direct' && available ? null : way,
                    confidence, unavailableReason, recovery, consequence]
                    .filter((value): value is string => Boolean(value)).join(' · '),
                ...(consequence ? { consequence, descriptionLines: 0 } : {}),
                disabled: Boolean(policyReason) || (!available && !input.onRecoverTeamCredentialResource),
                availability: available ? 'available' : 'unavailable',
                ...(policyReason ? { refusedHere: true } : {}),
                unavailableReason: available ? null : policyReason
                    ?? (current ? teamCredentialModelUnavailableReason(resource, row, input.teamCredentialDisplayNames, true) ?? t('common.unavailable')
                        : resourceShortUnavailableLabel(resource.readiness, status)),
                ...(!available && !policyReason && input.onRecoverTeamCredentialResource
                    ? { onActivate: () => input.onRecoverTeamCredentialResource?.(resource) } : {}),
                accessibilityLabel: [
                    input.teamNameById?.[resource.teamId] ?? t('teams.title'), input.homeNameByTeamId?.[resource.teamId],
                    displayName, row.descriptor.name || row.selection.modelId,
                    row.selection.deliveryMode === 'direct' && available ? undefined : way, confidence, experimental, consequence,
                    available ? undefined : unavailableReason, available ? undefined : recovery,
                ].filter((value): value is string => Boolean(value)).join(', '),
            }];
        });
        if (options.length === 0) {
            const unavailableReason = teamCredentialUnavailableReason(resource, undefined, false, input.teamCredentialDisplayNames);
            if (!unavailableReason) return [];
            const recoveryPresentation = teamCredentialRecoveryPresentation(
                resource.recoveryAction, { isSourceCustodian: false },
            );
            const recovery = recoveryPresentation === null || namesOwnRecovery(resource, input.teamCredentialDisplayNames)
                ? null : teamCredentialRecoveryLabel(recoveryPresentation);
            options.push({
                value: null,
                key: `team-resource:${resource.teamId}:${resource.id}`,
                label: displayName,
                description: [unavailableReason, recovery]
                    .filter((value): value is string => Boolean(value)).join(' · '),
                disabled: !input.onRecoverTeamCredentialResource,
                availability: 'unavailable',
                unavailableReason: teamCredentialUnavailableReason(resource, undefined, true)
                    ?? resourceShortUnavailableLabel(resource.readiness,
                        input.teamCredentialResourceStatusByKey?.get(`${resource.teamId}:${resource.id}`)),
                ...(input.onRecoverTeamCredentialResource
                    ? { onActivate: () => input.onRecoverTeamCredentialResource?.(resource) } : {}),
                accessibilityLabel: [teamName, homeName, displayName, unavailableReason, recovery]
                    .filter((value): value is string => Boolean(value)).join(', '),
            });
        }
        return [{
            id: `team-resource:${resource.teamId}:${resource.id}`,
            title: accountName,
            ...(note ? { note } : {}),
            options,
        }];
    });
}
