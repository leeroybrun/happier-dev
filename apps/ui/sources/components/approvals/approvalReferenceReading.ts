import * as React from 'react';
import { useStorage } from '@/sync/domains/state/storageStore';
import { buildSessionOrganizationServerKey } from '@/sync/domains/session/organization/keys';
import { readSessionOrganizationTagLabel } from '@/sync/domains/session/organization/tagLabels';
import { useArtifactTitleProjections } from '@/components/artifacts/useArtifactTitleProjections';
import { classifyArtifactViewKind } from '@/components/artifacts/artifactBrowserModel';
import { artifactKindLabel } from '@/components/artifacts/artifactKindPresentation';
import { presentLockedArtifact } from '@/components/artifacts/presentLockedArtifact';
import { readArtifactKindFromHintV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { core } from 'zod/mini';
import { getPreferredLanguage, t } from '@/text';
import { readMachineDisplayNamesById, storage, useArtifact, useProjectAccountRows } from '@/sync/domains/state/storage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { useAccountSettingsScope } from '@/sync/store/settingsWriters';
import { areServerProfileIdentifiersEquivalent, getServerProfileById, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { useProviderCatalogForServer } from '@/sync/store/useProviderCatalog';
import { readAccountProviderDeclaration, readAccountProviderDeclarations } from '@/providers/catalog/accountProviderDeclarations';
import { resolveModelDisplayName } from '@happier-dev/protocol/models/descriptor';
import { resolveBundledStaticModelDisplayName } from '@/sync/domains/models/modelOptions';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { presentProviderConnectionIdentity } from '@/providers/connection/presentation';
import { areProviderContributionKeysEqualV1, parseProviderContributionIdentityV1 } from '@happier-dev/protocol/providers/contribution-identity';
import { useProjectedPluginLocalizedTextResolver } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import type { PluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import { readBuiltInSettingUiIdentifierTitleKey } from '@/components/settings/catalog/settingDeclarations';
import { readVoiceSettingsDeclaration } from '@/voice/settings/voiceContributedSettingsDeclarations';
import { useMcpServerCatalogForServer } from '@/components/settings/mcpServers/useMcpServersSettings';
import { mcpServerDisplayName } from '@/components/settings/mcpServers/collection/mcpServerCollectionModel';
import { usePromptLibraryCatalogValue } from '@/sync/store/usePromptLibraryCatalog';
import { readAgentCatalogIdentities, useAgentCatalogIdentities } from '@/agents/registry/useSessionAgentCatalogIdentity';
import { readManagedLaunchName, getSettledMachineDisplayName } from '@/utils/sessions/machineDisplayNames';
import { readObservedTeamInvitation } from '@/hooks/teams/useTeamInvitations';
import { resolveTeamInvitationPresentation } from '@/components/settings/teams/invitations/teamInvitationPresentation';
import { formatPathRelativeToHome } from '@/utils/sessions/formatPathRelativeToHome';
import { BUILT_IN_REGISTRY_SOURCES_V1 } from '@happier-dev/protocol/registries';
import { APP_HAPPIER_COMMUNITY_SOURCE } from '@/registries/appRegistrySources';
import { describeHomeCommunitySource } from '@/registries/homeCommunitySource';
import { readBuiltinWidgetDescriptorV1 } from '@happier-dev/protocol/widgets';
import type { ApprovalActionReference } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import { projectPrivateLabelForRecipientV1, type PrivateLabelReadV1 } from '@happier-dev/protocol/crypto/privateLabelV1';
import { describeUnnamedApprovalSession, resolveApprovalHomeName, resolveApprovalHomeSentenceName } from './approvalRequesterLabels';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import type { OpenedManagedMachinePresetV1 } from '@/sync/ops/machines/machinePresetCollectionClient';
import { captureLazyActionAccountContext, type LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { readApprovalProfileDescriptor } from '@/sync/engine/settings/approvalProfileCatalog';
import { getBuiltInApprovalProfileV1 } from '@happier-dev/protocol/actions/approvalProfiles';
import { useRunAnsweringEngine } from '@/components/sessions/runs/useRunAnsweringEngine';
import { useOpenedTeamCredentialDisplayNames } from '@/components/settings/teams/credentials/teamCredentialPrivateLabels';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { readSignInIdentityName } from '@/sync/store/home/governance/homeGovernanceSnapshots';
import { createPrivateLabelClientForActionAccountContext, isPrivateLabelLifecycleFailureV1 } from '@/sync/ops/privateLabels/privateLabelClient';
import { useOpenedPrivateLabels } from '@/sync/ops/privateLabels/useOpenedPrivateLabels';
import { teamCredentialDisplayNameBinding, teamCredentialExternalApiKeyLabelBinding } from '@/sync/ops/teams/teamCredentialLabels';
import { readObservedTeamCredentialExternalKey, readObservedTeamCredentialLimit, readObservedTeamExternalGroupBinding, readTeamCredentialResourceApprovalProjection,
    readTeamDirectoryGroupName, readTeamDirectorySourceName, readTeamSetupStepName, subscribeTeamsSnapshots } from '@/sync/store/teams/teamsSnapshots';
import { limitMetricLabel, limitPeriodLabel, limitSubjectLine } from '@/components/settings/teams/credentials/teamCredentialPresentation';
import { openTeamGroupLabelProjection, openTeamGroupNameProjection } from '@/sync/ops/teams/teamGroupLabels';
import { readHomeSetupStepTitle } from '@/components/hub/setup/homeSetupStepTitles';
import { approvalProfileDefaultNoneTitle } from './approvalProfileDefaultChoiceCopy';
import { useScopedSharingRead } from '@/components/sharing/sharePrincipalNames';
import { readMcpServerCatalogInContext } from '@/sync/api/account/apiMcpServerCatalog';
import { projectMcpServerCatalogSnapshot } from '@/sync/store/settings/mcpServerCatalogSnapshot';
import { getPromptLibraryCatalogValue } from '@/sync/store/settings/promptLibraryCatalogSnapshot';
import { getProviderCatalogSnapshot, readProviderCatalogConnection, readProviderCatalogModel } from '@/sync/store/settings/providerCatalogSnapshot';
import { readProviderCatalogForAction } from '@/sync/engine/settings/providerCatalogEngine';
import { readSavedSecretCatalogName } from '@/sync/store/settings/savedSecretCatalogSnapshot';
import { getProfileCatalogSnapshot, type ProfileCatalogSnapshot } from '@/sync/store/settings/profileCatalogSnapshot';
import { readSessionPresetName } from '@/sync/store/useAiLaunchProfiles';
import { useProfileCatalogSelection } from '@/sync/store/useProfileCatalog';
import { useSavedSecretCatalogName } from '@/components/secrets/useSavedSecretCatalog';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { readCurrentProjectAccountRows, useProjectAccountWorkspaceRef, type ProjectAccountRowsSnapshot, type ProjectOrganizationRow } from '@/sync/domains/workspaces/projectAccountRows';
import { projectBaselineTitle, readProjectBaselineRef } from '@/sync/domains/workspaces/projectGroupDisplay';
import type { WorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { useApprovalSessionReading } from './useApprovalSessionReading';
import { readSessionRecordingVisibility } from '@/sync/store/sessionRecordingVisibility';
import { useWorkspaceSyncRelationshipSummary } from '@/sync/domains/sessionHandoff/useWorkspaceSyncRelationshipSummaries';
import { resolveWorkspaceRefById } from '@/sync/domains/workspaces/workspaceRefs';
import { describeWorkspaceSyncEndpoint, endpointFor, type WorkspaceSyncRelationshipEndpoint, type WorkspaceSyncRelationshipSummary } from '@/sync/domains/sessionHandoff/workspaceSyncRelationshipModel';
import { formatWorkspaceSyncRelationshipTitle } from '@/sync/domains/sessionHandoff/workspaceSyncPresentation';
import { useManagedMachineInventory } from '@/components/settings/machines/managed/useManagedMachineInventory';
import { isActionApprovalRequiredInState } from '@/sync/domains/settings/actionsSettings';
import { createManagedMachineActionClient } from '@/sync/api/machines/managedMachineActions';
import { createMachinePresetActionClient } from '@/sync/api/machines/managedMachinePresets';
import { createMachinePoolActionClient } from '@/sync/api/machines/machinePoolActions';
import { createMachinePoolPrivateLabelClientForAccount, openMachinePoolPrivateLabelV1,
    readMachinePoolPrivateNameV1 } from '@/sync/ops/machinePoolPrivateLabelProjection';
import { isManagedOpaquePresetMachineV1, type ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
export { readManagedLaunchName } from '@/utils/sessions/machineDisplayNames';
import { resolveRunNativeModelLabel } from '@/components/sessions/runs/resolveExecutionRunSelectionLabel';
import { readConnectedAccountTargetName } from '@/components/settings/connectedServices/model/readConnectedAccountTargetName';
import { useProjectedQualifiedConnectedAccountTargetPresentations, type ProjectedQualifiedConnectedAccountTarget } from '@/hooks/server/connectedServices/useProjectedQualifiedConnectedAccountTargetPresentations';
import { parseQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { readApprovalPrincipalName, useApprovalPrincipalName } from './approvalPrincipalReading';
import { useDiscussionTitleReadings } from '@/components/discussions/useDiscussionTitles';
import { readDiscussionTitle } from '@/sync/ops/discussions/useDiscussionRepositorySnapshot';
import { useHomeHubLayoutReading } from '@/components/hub/layout/useHomeHubLayout';
import { homeChildTitle, homeHubSectionTitle } from '@/components/hub/homeHubSectionTitles';
import { useWorkflowReferenceTitleRead } from '@/components/workflows/presentation/workflowReferenceOptions';
import { formatWorkflowRunDisplayName, resolveWorkflowRunDisplayName } from '@/components/workflows/presentation/workflowRunDisplayName';
import { useMachineDisplayNamesById, useServerScopedMachineLabel, useServerScopedMachineName } from '@/sync/store/hooks';
import { useApprovalWorkflowRunRow } from './useApprovalWorkflowRunRow';
import { useSessionListRuntimeDeadlineNowMs } from '@/hooks/session/sessionListRuntimeClock';
import { formatRelativeTimeShort, readRelativeTimeShortRefreshAtMs } from '@/utils/time/formatShortRelativeTime';
import { describeWidgetGroupAmong } from '@/components/widgets/group/widgetGroupMenu';
import { ACCOUNT_API_TOKENS_LIST_ACTION_ID_V1, ACCOUNT_SIGN_INS_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import type { AccountSignIn } from '@happier-dev/protocol/auth/accountSignIns';
import { listAccountSignIns } from '@/sync/api/account/accountSignIns';
import { resolveReviewCommentBodyPromptDefault } from '@/components/reviews/content';
import { createReviewCommentExecutor } from '@/sync/domains/reviews/comments/reviewRunComments';
import { listCurrentAccountApiTokens } from '@/sync/api/account/apiTokens';
import { createActivePluginCollectionClientForContractRef } from '@/sync/api/plugins/data/activePluginCollectionClient';
import { ensureAddressedPluginAccountAvailability, readPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { DATABASE_CONNECTION_COLLECTION_ID_V1 } from '@happier-dev/database-protocol/v1';
import { DATABASE_PLUGIN_ID_V1 } from '@happier-dev/database-protocol';
import { COMMUNITY_INDEX_HTTP_PATH_V1, CommunityIndexListingReadV1Schema } from '@happier-dev/protocol/registries';
import { ReviewCommentGetResponseV1Schema } from '@happier-dev/protocol/reviews/comments/actions';
import { accountApiTokenLabelBindingV1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { formatCalendarDate } from '@/utils/datetime/cachedIntlFormatters';
import { nameListedAccountSignIn } from '@/components/settings/account/accountSignInPresentation';
import { isApprovalUsageReference, readApprovalUsageText } from './approvalUsageReading';
import { builtInApprovalProfileTitle } from '@/components/approvals/builtInApprovalProfileTitle';
type ApprovalReference = ApprovalActionReference;

export type ApprovalReferenceReading = Readonly<{ text: string; named: boolean; resolving?: boolean; /** The account or pool is not on this Home's list. */ targetMissing?: true; subject?: 'managedMachine';
    /** What the row is called when the reference declares it (a Provider purpose slot's declared title); else the row keeps its own label. */
    label?: string;
    /** What the read learned beside the name (what a Preset makes, and who pays): a quieter line under it. */
    note?: string;
    /** There is no name, and `text` says why in words: the card shows it, and no title takes it as its subject. */
    explained?: true;
    /** Approving would act on something this card can't name: Approve stays off, `text` says why. */
    withholdsApproval?: true;
    /** A Home without a name: `text` is worded for a sentence, so a row showing it alone uses the title. */
    unnamedHome?: true;
    /** A Session this device read: the reference opens it. */
    session?: Readonly<{ id: string; serverId: string | null }>;
    /** A document this device read: the reference opens it, so a person reads what they approve. */
    document?: Readonly<{ artifactId: string }> }>;

/** Both cached UI rows and authorized exact reads use the same content-readable name rule. */
function readApprovalArtifactReference(reference: Extract<ApprovalReference, { kind: 'artifact' | 'skill' }>,
    artifact: DecryptedArtifact | null | undefined): ApprovalReferenceReading {
    const { kind, id, unavailableWithoutName } = reference;
    const readable = artifact?.isDecrypted === true && (kind === 'artifact'
        || kind === 'skill' && artifact.header?.kind === 'prompt_bundle.v2'
            && artifact.header.bundleSchemaId === 'skills.skill_md_v1');
    const title = readable ? artifact.title?.trim() || artifact.header?.title?.trim() : null;
    // An item this Account can't open still says what it is: the kind its Home stores in the clear.
    const lockedKind = kind === 'artifact' && artifact?.isDecrypted === false ? readArtifactKindFromHintV1(artifact.kindHint) : null;
    if (artifact?.isDecrypted === false && lockedKind) {
        return { text: `${artifactKindLabel(classifyArtifactViewKind({ id, header: { kind: lockedKind } }))} · ${presentLockedArtifact(artifact).title}`,
            named: false, explained: true };
    }
    return { text: title || (unavailableWithoutName ? t('common.unavailable') : id), named: Boolean(title),
        ...(title && kind === 'artifact' ? { document: { artifactId: id } } : {}) };
}

function isApprovalProjectInScope(reference: ApprovalReference | undefined, rows: ProjectAccountRowsSnapshot | null,
    viewer: ApprovalReferenceSources['viewer'], approvalServerId: string | null): rows is ProjectAccountRowsSnapshot {
    return reference?.kind === 'project' && rows !== null && viewer !== null && viewer !== undefined && rows.scope.accountId === viewer.accountId
        && areServerProfileIdentifiersEquivalent(viewer.serverId, approvalServerId) && areServerProfileIdentifiersEquivalent(rows.scope.serverId, approvalServerId);
}

function readApprovalProject(reference: ApprovalReference | undefined, rows: ProjectAccountRowsSnapshot | null,
    viewer: ApprovalReferenceSources['viewer'], approvalServerId: string | null): ProjectOrganizationRow | null {
    return isApprovalProjectInScope(reference, rows, viewer, approvalServerId)
        ? rows.organizations.find(row => row.key.projectKey === reference!.id) ?? null : null;
}

/** A Project without its own label reads by its baseline checkout, as the Project list names it. */
function readApprovalProjectBaseline(reference: ApprovalReference | undefined, rows: ProjectAccountRowsSnapshot | null,
    viewer: ApprovalReferenceSources['viewer'], approvalServerId: string | null): WorkspaceRefV1 | null {
    const projectKey = reference?.id;
    if (!projectKey || !isApprovalProjectInScope(reference, rows, viewer, approvalServerId) || !rows.scope.serverId) return null;
    return readProjectBaselineRef(rows.workspaceRefs, { serverId: rows.scope.serverId, projectKey });
}

/** A Provider model always has a name to show: its catalog's, else the id it is asked for by (a hand-typed model is in no catalog). */
function readApprovalProviderModelName(scope: ServerAccountScope | null | undefined, reference: ApprovalReference | undefined): string | null {
    if (reference?.kind !== 'providerModel') return null;
    const { connectionId, id } = reference;
    const manual = readProviderCatalogModel(scope, connectionId, id);
    const source = readProviderCatalogConnection(scope, connectionId)?.source;
    const catalog = source?.kind === 'contribution'
        ? readAccountProviderDeclaration(source.contributionKey, { kind: 'account' })?.definition.catalog
        : undefined;
    const staticModels = catalog && 'staticModels' in catalog ? catalog.staticModels : [];
    return resolveModelDisplayName(manual ?? { id }, staticModels);
}

/** An invocation has captured its Account; references are read there, never on the focused Home. */
export async function readApprovalReferenceForConfirmation(reference: ApprovalReference | undefined,
    account: LazyActionAccountContext, signal?: AbortSignal): Promise<ApprovalReferenceReading> {
    if (!reference) return { text: '', named: false };
    const scope = { serverId: account.serverId, accountId: account.accountId };
    if (reference.kind === 'providerConnection' && !reference.displayName) {
        account.assertCurrent();
        await readProviderCatalogForAction(scope, signal);
        account.assertCurrent();
    }
    const state = storage.getState();
    const projects = readCurrentProjectAccountRows(state);
    const sources: ApprovalReferenceSources = {
        sessionTagName: readSessionTagName(state, reference, account.serverId),
        serverId: reference.kind === 'session' ? reference.serverId ?? account.serverId : account.serverId,
        viewer: scope, ownHome: true, sessionReading: { name: null, machineId: '', status: 'unavailable' },
        // Account references carry no execution Machine from which to admit installed declarations.
        declarations: readAccountProviderDeclarations({ kind: 'account' }),
        agents: reference.kind === 'agent' ? readAgentCatalogIdentities([reference.id]) : undefined,
        machine: reference.kind === 'machine' && (!reference.serverId
            || areServerProfileIdentifiersEquivalent(reference.serverId, account.serverId))
            ? resolveServerScopedMachine(state, account.serverId, reference.id) : null,
        registries: getPromptLibraryCatalogValue(scope, 'registry-sources'),
        project: readApprovalProject(reference, projects, scope, account.serverId),
        projectBaseline: readApprovalProjectBaseline(reference, projects, scope, account.serverId),
        projectCensusComplete: projects?.status === 'ready' && projects.coverage === 'complete',
        providerConnection: readProviderCatalogConnection(scope, reference.kind === 'providerConnection' ? reference.id
            : reference.kind === 'providerModel' ? reference.connectionId
            : reference.kind === 'connectedAccount' ? reference.purpose?.connectionId ?? '' : ''),
        providerModelName: readApprovalProviderModelName(scope, reference),
        providerCatalogLoading: getProviderCatalogSnapshot(scope)?.status === 'loading',
        savedSecret: reference.kind === 'savedSecret'
            ? readSavedSecretCatalogName(scope, reference.id) : undefined,
        launchProfileName: reference.kind === 'launchProfile' ? readSessionPresetName(getProfileCatalogSnapshot(scope), reference.id) : null,
        connectedAccount: reference.kind === 'connectedAccount' ? readConnectedAccountTargetName(scope, reference) ?? undefined : undefined,
        workspace: reference.kind === 'workspace' ? readConfirmationWorkspace(reference.id, projects, scope, state) : null,
        discussionTitle: reference.kind === 'discussion' ? readDiscussionTitle({ serverId: account.serverId, discussionId: reference.id }) : null,
    };
    let principal: ApprovalReference | undefined = reference;
    if (reference.kind === 'teamCredentialAudience') {
        account.assertCurrent();
        principal = credentialAudiencePrincipal(reference, readTeamCredentialResourceApprovalProjection(scope, reference.resourceId)?.teamId);
    }
    sources.principalName = await readApprovalPrincipalName(principal, scope, signal, () => { account.assertCurrent(); return true; });
    if (sources.principalName !== null) account.assertCurrent();
    if (reference.kind === 'approvalProfile' && reference.id !== null && !getBuiltInApprovalProfileV1(reference.id)) {
        try {
            sources.approvalProfileName = (await readApprovalProfileDescriptor(account, reference.id, signal))?.name;
        } catch {
            // Missing display metadata does not change what may be approved.
        }
        account.assertCurrent();
    }
    if (isApprovalUsageReference(reference)) {
        sources.usageText = await readApprovalUsageText(reference, account, readUsageSourceHomeDir(reference, account.serverId), signal)
            .catch(() => null);
        account.assertCurrent();
    }
    if (reference.kind === 'machinePreset' || reference.kind === 'machinePool') {
        if (reference.kind === 'machinePreset' && reference.makesMachine) sources.madeMachine = await readMachineMadeFromPreset(reference, account, signal);
        else sources.machineCatalogName = await readMachineCatalogReferenceName(reference, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'privateLabel') {
        sources.privateLabelName = await readApprovalPrivateLabel(reference, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'teamCredentialResource') {
        try {
            sources.teamCredentialResourceName = await createPrivateLabelClientForActionAccountContext(account).open({
                binding: teamCredentialDisplayNameBinding(reference.id),
                label: readTeamCredentialResourceApprovalProjection(scope, reference.id)?.displayName ?? null,
                readPolicy: { kind: 'team-resource' },
                signal,
            });
        } catch {
            // Unopened labels retain the same unavailable reading as missing projections.
        }
        account.assertCurrent();
    }
    if (reference.kind === 'teamCredentialExternalKey') {
        const teamId = readTeamCredentialResourceApprovalProjection(scope, reference.resourceId)?.teamId;
        const label = teamId ? readObservedTeamCredentialExternalKey(scope, teamId, reference.resourceId, reference.id)?.label : null;
        if (label) {
            try {
                sources.teamCredentialExternalKeyName = await createPrivateLabelClientForActionAccountContext(account).open({
                    binding: teamCredentialExternalApiKeyLabelBinding(reference.id), label, readPolicy: { kind: 'team-resource' }, signal,
                });
            } catch {
                // A missing or unreadable projection keeps the ordinary unavailable reading.
            }
            account.assertCurrent();
        }
    }
    if (reference.kind === 'signInConnection' || reference.kind === 'signInProvider') {
        sources.signInIdentityName = await readApprovalSignInIdentityName(reference, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'teamDirectorySource') {
        account.assertCurrent();
        sources.teamDirectorySourceName = readTeamDirectorySourceName(scope, reference.teamId, reference.id);
    }
    if (isTeamDomainReference(reference)) {
        sources.teamDomainName = await readTeamDomainReference(reference, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'homeSetupStep') sources.homeSetupStepName = readSetupStepName(reference.id, scope);
    if (reference.kind === 'teamInvitation') {
        account.assertCurrent();
        sources.teamInvitationName = readTeamInvitationName(scope, reference);
    }
    if (reference.kind === 'artifact' || reference.kind === 'skill') {
        sources.artifact = await account.readArtifactHeader(reference.id, { signal });
        account.assertCurrent();
    }
    if (reference.kind === 'mcpServer') {
        const snapshot = await readMcpServerCatalogInContext(account, signal);
        account.assertCurrent();
        sources.mcp = projectMcpServerCatalogSnapshot(snapshot);
    }
    if (reference.kind === 'accountApiToken') {
        sources.apiTokenName = await readApprovalApiTokenName(reference.id, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'reviewComment') {
        sources.reviewCommentName = await readApprovalReviewCommentName(reference.id, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'storeListing' && !reference.elsewhere) {
        sources.storeListingName = await readApprovalStoreListingName(reference.id, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'databaseConnection') {
        sources.databaseConnectionName = await readApprovalDatabaseConnectionName(reference, account, signal);
        account.assertCurrent();
    }
    if (reference.kind === 'accountSignIn') {
        sources.signIns = await readApprovalSignIns(account, signal);
        account.assertCurrent();
        sources.signInMachineNames = readMachineDisplayNamesById(storage.getState(), signInMachineIds(sources.signIns), account.serverId);
    }
    const managedHomeId = reference.kind === 'managedMachine' ? reference.homeId ?? account.serverIdentityId : null;
    if (reference.kind === 'managedMachine' && managedHomeId && managedHomeId === account.serverIdentityId) {
        try {
            const machine = await readManagedMachineForConfirmation(account, managedHomeId, reference.id, signal);
            if (machine && machine.id === reference.id && machine.homeId === managedHomeId) sources.managedMachine = machine;
        } catch {
            // A display reference may be unreadable; it never grants resource access.
        }
        account.assertCurrent();
        sources.managedEnrolledMachine = sources.managedMachine?.enrolledMachineId
            ? resolveServerScopedMachine(storage.getState(), account.serverId, sources.managedMachine.enrolledMachineId) : null;
    }
    return resolveApprovalReferenceReading(reference, reference.id ?? '', account.serverId, sources);
}

/** A confirmation name never issues a Get that asks first, including the Get this confirmation asks about. */
async function readConfirmationGetUnlessAskFirst<T>(
    account: LazyActionAccountContext,
    actionId: Parameters<typeof isActionApprovalRequiredInState>[1],
    read: () => Promise<T | null | undefined>,
): Promise<T | null> {
    account.assertCurrent();
    const getAsksFirst = isActionApprovalRequiredInState({ settings: await account.readSettings() }, actionId, { surface: 'ui' });
    account.assertCurrent();
    if (getAsksFirst) return null;
    return (await read()) ?? null;
}

/** The reviewing Account's own signed-in devices, read with its own credential; null when they can't be read. */
async function readApprovalSignIns(account: LazyActionAccountContext, signal?: AbortSignal): Promise<readonly AccountSignIn[] | null> {
    try {
        const read = await readConfirmationGetUnlessAskFirst(account, ACCOUNT_SIGN_INS_LIST_ACTION_ID_V1,
            () => listAccountSignIns({}, { accountContext: account, signal }));
        return read && 'signIns' in read ? read.signIns : null;
    } catch {
        return null;
    }
}

/** An API token by its name and the day it was created (connections may share a name), or null when it can't be read. */
async function readApprovalApiTokenName(tokenId: string, account: LazyActionAccountContext, signal?: AbortSignal): Promise<string | null> {
    try {
        const read = await readConfirmationGetUnlessAskFirst(account, ACCOUNT_API_TOKENS_LIST_ACTION_ID_V1,
            () => listCurrentAccountApiTokens({ tokenId, includeChildren: true }, { accountContext: account, signal }));
        const token = read && 'tokens' in read ? read.tokens.find(row => row.tokenId === tokenId) : undefined;
        if (!token) return null;
        const name = await createPrivateLabelClientForActionAccountContext(account).open({
            binding: accountApiTokenLabelBindingV1(tokenId), label: token.label, signal,
            readPolicy: { kind: 'account-owned', contentEncryptionMode: await account.resolveAccountMode(signal) },
        });
        return name ? [name, t('settingsApiTokens.detail.created', { date: formatCalendarDate(Date.parse(token.createdAt), getPreferredLanguage()) })].join(' · ') : null;
    } catch {
        return null;
    }
}

/** A review comment by its finding's title, else the first line it says; null when it can't be read or has no text. */
async function readApprovalReviewCommentName(commentId: string, account: LazyActionAccountContext, signal?: AbortSignal): Promise<string | null> {
    try {
        const read = await readConfirmationGetUnlessAskFirst(account, 'reviews.comments.get', () => createReviewCommentExecutor({
            serverId: account.serverId, accountId: account.accountId })('reviews.comments.get', { commentId }, { signal }));
        if (!read) return null;
        const { comment } = ReviewCommentGetResponseV1Schema.parse(read);
        const title = comment.finding?.title ?? resolveReviewCommentBodyPromptDefault(comment.body)?.trim().split('\n', 1)[0];
        return title?.trim() || null;
    } catch {
        return null;
    }
}

/** A public listing's title from this Home's own Index; null when it's restricted, gone or can't be read. */
async function readApprovalStoreListingName(slug: string, account: LazyActionAccountContext, signal?: AbortSignal): Promise<string | null> {
    try {
        const response = await account.request(`${COMMUNITY_INDEX_HTTP_PATH_V1}/listings/${encodeURIComponent(slug)}`, { signal });
        return response.ok ? CommunityIndexListingReadV1Schema.parse(await response.json()).summary.title.trim() || null : null;
    } catch {
        return null;
    }
}

/** A saved database connection by its owner's name for it, the reviewer's own or one shared with them; null when it can't be read. */
async function readApprovalDatabaseConnectionName(reference: Extract<ApprovalReference, { kind: 'databaseConnection' }>,
    account: LazyActionAccountContext, signal?: AbortSignal): Promise<string | null> {
    try {
        const { accountLifetime } = account;
        await ensureAddressedPluginAccountAvailability(accountLifetime, DATABASE_PLUGIN_ID_V1);
        const admission = readPluginAccountAvailability(accountLifetime.scope).readCurrentCollectionContract({
            pluginId: DATABASE_PLUGIN_ID_V1, collectionId: DATABASE_CONNECTION_COLLECTION_ID_V1 });
        if (admission.kind !== 'available') return null;
        const collection = await createActivePluginCollectionClientForContractRef({ ref: admission.ref, accountLifetime, signal });
        if (collection.status !== 'ready') return null;
        const { ownerAccountId, id: rowId } = reference;
        const own = ownerAccountId === account.accountId ? await collection.client.get(rowId, { signal }) : null;
        const value = own ? own.status === 'ready' ? own.row?.value : undefined
            : (await collection.client.sharing.get({ ownerAccountId, rowId }, { signal }))?.value;
        return typeof value?.label === 'string' ? value.label.trim() || null : null;
    } catch {
        return null;
    }
}

/** A sign-in provider or connection by its name. The Home is asked when this App has not shown it yet; null when it can't be read. */
async function readApprovalSignInIdentityName(reference: Extract<ApprovalReference, { kind: 'signInConnection' | 'signInProvider' }>,
    account: LazyActionAccountContext, signal?: AbortSignal): Promise<string | null> {
    account.assertCurrent();
    const scope = { serverId: account.serverId, accountId: account.accountId };
    const { id, kind, teamId } = reference;
    const shown = readSignInIdentityName(scope, reference);
    if (shown) return shown;
    try {
        if (kind === 'signInConnection') {
            const { createIdentityAdministrationClient, identityAdministrationActionId } =
                await import('@/components/settings/teams/identity/identityAdministrationClient');
            const read = await readConfirmationGetUnlessAskFirst(account, identityAdministrationActionId('teams.identity.connections.list', teamId), () =>
                createIdentityAdministrationClient(scope).execute('teams.identity.connections.list', { v: 1, teamId }, { signal }));
            return read?.ok ? read.value.items.find(connection => connection.id === id)?.provider.displayName ?? null : null;
        }
        const { createManagedIdentityProviderClient } = await import('@/components/settings/home/identity/managedIdentityProviderClient');
        const read = await readConfirmationGetUnlessAskFirst(account, 'identity.providers.list', () =>
            createManagedIdentityProviderClient(scope).execute('identity.providers.list',
                { owner: teamId === null ? { kind: 'home' } : { kind: 'team', teamId } }, { signal }));
        return read?.kind === 'succeeded' ? read.value.items.find(provider => provider.id === id)?.displayName ?? null : null;
    } catch {
        return null;
    }
}

/** A device sign-out names its device from the person's own list; without that list it can't be approved. */
function readAccountSignInReading(id: string, signIns: readonly AccountSignIn[] | null, resolving: boolean,
    machineNames: Readonly<Record<string, string>> | undefined): ApprovalReferenceReading {
    if (resolving) return { text: t('common.loading'), named: false, resolving: true };
    if (!signIns) return { text: t('settingsAccount.deviceSignIns.requestNotNamed'), named: false, explained: true, withholdsApproval: true };
    const name = nameListedAccountSignIn(signIns, id, machineNames ?? {});
    return name ? { text: name, named: true }
        : { text: t('settingsAccount.deviceSignIns.requestNotListed'), named: false, explained: true };
}

/**
 * A request's fields, title and review open at once: they share one read while it is in flight. One of them closing
 * never fails it for the others, so it takes no reader's signal.
 */
const referenceReadsInFlight = new Map<string, Promise<unknown>>();
function shareApprovalReferenceRead<T>(scope: Readonly<{ serverId: string; accountId: string }>, key: string,
    read: (account: LazyActionAccountContext) => Promise<T>): Promise<T | null> {
    const sharedKey = `${scope.serverId}\u0000${scope.accountId}\u0000${key}`;
    const pending = referenceReadsInFlight.get(sharedKey);
    if (pending) return pending as Promise<T | null>;
    const shared = (async () => {
        const account = await captureLazyActionAccountContext(scope.serverId);
        try {
            return account.accountId === scope.accountId ? await read(account) : null;
        } finally {
            account.dispose();
        }
    })().finally(() => referenceReadsInFlight.delete(sharedKey));
    referenceReadsInFlight.set(sharedKey, shared);
    return shared;
}
const readSharedApprovalSignIns = (scope: Readonly<{ serverId: string; accountId: string }>) =>
    shareApprovalReferenceRead(scope, 'accountSignIns', account => readApprovalSignIns(account));

/**
 * The reading of a sign-out request's device, from the reviewing Account's own device list on the approval's Home.
 * Null for any other reference. Every reader of that device (the card's fields, its title, the review's admission) uses it.
 */
export function useApprovalAccountSignInReading(reference: ApprovalReference | undefined,
    approvalServerId: string | null): ApprovalReferenceReading | null {
    const signIn = reference?.kind === 'accountSignIn' ? reference : null;
    const signIns = useScopedSharingRead(signIn ? 'accountSignIns' : null, approvalServerId, readSharedApprovalSignIns);
    const machineNames = useMachineDisplayNamesById(signInMachineIds(signIns.value), { serverId: approvalServerId ?? undefined });
    return signIn ? readAccountSignInReading(signIn.id, signIns.value, signIns.resolving, machineNames) : null;
}

function signInMachineIds(signIns: readonly AccountSignIn[] | null | undefined): readonly string[] {
    return signIns?.flatMap(row => row.machineId ? [row.machineId] : []) ?? EMPTY_STRING_IDS;
}

type MachineCatalogReference = Extract<ApprovalReference, { kind: 'machinePreset' | 'machinePool' }>;

type TeamDomainReference = Extract<ApprovalReference, {
    kind: 'teamDirectoryGroup' | 'teamExternalGroupBinding' | 'teamCredentialLimit';
}>;

async function readManagedMachineForConfirmation(account: LazyActionAccountContext, homeId: string, managedId: string,
    signal?: AbortSignal): Promise<ManagedMachineV1 | null> {
    return readConfirmationGetUnlessAskFirst(account, 'machines.managed.get', async () => {
        const read = await createManagedMachineActionClient({ request: account.request }).execute('machines.managed.get',
            { homeId, managedId }, { signal });
        const { createManagedMachinePresetReadCustodyV1 } = await import('@/sync/ops/machines/managedMachinePresetCustody');
        const { openManagedMachineReadSnapshotsAtCustody } = await import('@/sync/ops/machines/machinePresetCollectionClient');
        const custody = createManagedMachinePresetReadCustodyV1({ account, signal });
        try {
            const [machine] = await openManagedMachineReadSnapshotsAtCustody([read], custody);
            return machine ?? null;
        } finally {
            await custody?.dispose();
        }
    });
}

function isTeamDomainReference(reference: ApprovalReference | undefined): reference is TeamDomainReference {
    return reference?.kind === 'teamDirectoryGroup' || reference?.kind === 'teamExternalGroupBinding'
        || reference?.kind === 'teamCredentialLimit';
}

function readSetupStepName(id: string, scope: ApprovalReferenceSources['viewer']): string | null {
    const builtIn = readHomeSetupStepTitle(id);
    if (builtIn || !scope) return builtIn;
    const team = readTeamSetupStepName(scope, id);
    return team ? t('homeSetup.teamSetupTitle', { team }) : null;
}

async function readTeamDomainReference(reference: TeamDomainReference, account: LazyActionAccountContext,
    signal?: AbortSignal): Promise<string | null> {
    account.assertCurrent();
    const scope = { serverId: account.serverId, accountId: account.accountId };
    if (reference.kind === 'teamDirectoryGroup') {
        return reference.sourceId ? readTeamDirectoryGroupName(scope, reference.teamId, reference.sourceId, reference.id) : null;
    }
    if (reference.kind === 'teamExternalGroupBinding') {
        const row = readObservedTeamExternalGroupBinding(scope, reference.teamId, reference.id);
        if (!row) return null;
        if (row.kind === 'directoryGroup') return row.displayName;
        const targetName = await openTeamGroupNameProjection({
            client: createPrivateLabelClientForActionAccountContext(account),
            groupId: row.target.teamGroupId, name: row.target.name, signal,
        });
        return targetName ? `${t('identityAdministration.mappedTo')} · ${targetName}` : null;
    }
    const { resourceId, resourceRevision, id } = reference;
    const limit = readObservedTeamCredentialLimit(scope, resourceId, resourceRevision, id);
    if (!limit) return null;
    const teamId = limit.subjectKind === 'team_group' ? readTeamCredentialResourceApprovalProjection(scope, resourceId)?.teamId : null;
    const principal = limit.subjectKind === 'team_member' ? { kind: 'account' as const, id: limit.subjectId }
        : teamId ? { kind: 'group' as const, id: limit.subjectId, teamId } : undefined;
    const subjectName = await readApprovalPrincipalName(principal, scope, signal, () => { account.assertCurrent(); return true; });
    account.assertCurrent();
    return [limitSubjectLine(limit, () => subjectName), limitMetricLabel(limit.metric), limitPeriodLabel(limit.period), limit.maximum].join(' · ');
}

type PrivateLabelReference = Extract<ApprovalReference, { kind: 'privateLabel' }>;

async function readExactPoolForApproval(id: string, account: LazyActionAccountContext, signal?: AbortSignal) {
    return readConfirmationGetUnlessAskFirst(account, 'machines.pools.get', async () => {
        const view = await createMachinePoolActionClient({ request: account.request }).execute('machines.pools.get',
            { poolId: id }, { serverId: account.serverId, signal });
        return view.pool.id === id ? view : null;
    });
}

async function readApprovalPrivateLabel(reference: PrivateLabelReference, account: LazyActionAccountContext,
    signal?: AbortSignal): Promise<string | null> {
    const { owner, id, field } = reference;
    let label: PrivateLabelReadV1;
    try {
        label = projectPrivateLabelForRecipientV1({ stored: reference.stored, recipientAccountId: account.accountId });
    } catch (error) {
        if (!(error instanceof core.$ZodError)) throw error;
        return null;
    }
    if (owner === 'teamGroup') {
        const client = createPrivateLabelClientForActionAccountContext(account);
        try {
            return await openTeamGroupLabelProjection({ client, groupId: id, field, label, signal });
        } catch (error) {
            if (isPrivateLabelLifecycleFailureV1(error, signal)) throw error;
            return null;
        }
    }
    const labels = createMachinePoolPrivateLabelClientForAccount(account);
    const retained = typeof owner === 'object' ? await readExactPoolForApproval(id, account, signal) : null;
    if (typeof owner === 'object' && retained?.pool.revision !== owner.expectedRevision) return null;
    const readPolicy = retained ? await labels.readPolicyForPool(retained, signal)
        : await labels.readPolicyForAudience(owner === 'teamPool' ? 'team' : 'private', signal);
    const opened = await openMachinePoolPrivateLabelV1({ poolId: id, field, label: { kind: 'available', label }, labels,
        readPolicy, signal });
    return opened.kind === 'available' ? opened.value : null;
}

async function readMachineCatalogReferenceName(reference: MachineCatalogReference, account: LazyActionAccountContext,
    signal?: AbortSignal): Promise<string | null> {
    try {
        if (reference.kind === 'machinePool') {
            const view = await readExactPoolForApproval(reference.id, account, signal);
            if (!view) return null;
            return await readMachinePoolPrivateNameV1({ view, labels: createMachinePoolPrivateLabelClientForAccount(account), signal });
        }
        return (await openApprovalPreset(reference, account, signal))?.name ?? null;
    } catch {
        return null;
    }
}

type MadeMachine = Readonly<{ name: string; label: string; note: string }>;

/** The preset a start makes its machine from, with what that machine is and who pays, from the preset facts' owner. */
async function readMachineMadeFromPreset(reference: Extract<ApprovalReference, { kind: 'machinePreset' }>, account: LazyActionAccountContext,
    signal?: AbortSignal): Promise<MadeMachine | null> {
    try {
        const preset = await openApprovalPreset(reference, account, signal);
        if (!preset) return null;
        const { describeMachineMadeFromPreset } = await import('@/components/settings/machines/managed/managedConfigurationPresentation');
        const { readUiMachineProvisionerDeclaration } = await import('@/sync/domains/machines/readUiMachineProvisionerDeclaration');
        return { name: preset.name, ...describeMachineMadeFromPreset(preset, preset.launch
            ? readUiMachineProvisionerDeclaration(preset.launch.provider, account.accountLifetime) : null) };
    } catch {
        return null;
    }
}

async function openApprovalPreset(reference: Extract<ApprovalReference, { kind: 'machinePreset' }>, account: LazyActionAccountContext,
    signal?: AbortSignal): Promise<OpenedManagedMachinePresetV1 | null> {
        const homeId = reference.homeId ?? account.serverIdentityId;
        if (!homeId || homeId !== account.serverIdentityId) return null;
        const found = await readConfirmationGetUnlessAskFirst(account, 'machines.presets.get', () =>
            createMachinePresetActionClient({ request: account.request }).execute('machines.presets.get',
                { homeId, id: reference.id }, { signal }));
        if (!found || found.kind !== 'found' || found.preset.id !== reference.id || found.preset.homeId !== homeId) return null;
        const { createManagedMachinePresetReadCustodyV1 } = await import('@/sync/ops/machines/managedMachinePresetCustody');
        const { openStoredMachinePresetAtCustody } = await import('@/sync/ops/machines/machinePresetCollectionClient');
        const custody = createManagedMachinePresetReadCustodyV1({ account, signal });
        try {
            const preset = await openStoredMachinePresetAtCustody(found.preset, async () => custody);
            return preset && typeof preset !== 'string' ? preset : null;
        } finally {
            await custody?.dispose();
        }
}

/** The confirmation's workspace, read from the invoking Account's census the way the approval page reads it. */
function readConfirmationWorkspace(workspaceRefId: string, rows: ProjectAccountRowsSnapshot | null,
    scope: Readonly<{ serverId: string; accountId: string }>, state: ReturnType<typeof storage.getState>): WorkspaceSyncRelationshipEndpoint {
    const refs = rows && rows.scope.accountId === scope.accountId
        && areServerProfileIdentifiersEquivalent(rows.scope.serverId, scope.serverId) ? rows.workspaceRefs : [];
    const resolution = resolveWorkspaceRefById(refs, workspaceRefId, scope.serverId);
    const machineId = resolution.kind === 'resolved' ? resolution.ref.machineId : '';
    return endpointFor(workspaceRefId, refs, machineId ? readMachineDisplayNamesById(state, [machineId]) : {}, scope.serverId);
}

/** A Home approval can name only items from the viewing Account's captured Home. */
export function useApprovalHomeLayoutItemReading(approvalServerId: string | null, viewerServerId?: string) {
    const ownHome = areServerProfileIdentifiersEquivalent(viewerServerId, approvalServerId);
    const layout = useHomeHubLayoutReading(ownHome);
    const sections = ownHome
        ? layout.sections.flatMap<(typeof layout.sections)[number]>(section =>
            section.kind === 'group' ? [section, ...section.children] : [section])
        : [];
    return {
        resolving: ownHome && layout.status === 'loading',
        readName: (id: string): string | null => {
            const section = sections.find(candidate => candidate.id === id);
            if (!section) return null;
            return section.kind === 'group'
                ? describeWidgetGroupAmong(layout.items, section.group, homeChildTitle(layout.sections))
                : homeHubSectionTitle(section);
        },
    };
}

/** What the App itself reads from the Home to name this reference, or null when it reads nothing for it. */
function approvalReferenceLookup(reference: ApprovalReference | undefined): Readonly<{ key: string;
    read: (account: LazyActionAccountContext) => Promise<string | null> }> | null {
    if (!reference) return null;
    const key = JSON.stringify(reference);
    if (isApprovalUsageReference(reference)) {
        return { key, read: account => readApprovalUsageText(reference, account, readUsageSourceHomeDir(reference, account.serverId)) };
    }
    if (reference.kind === 'accountApiToken') return { key, read: account => readApprovalApiTokenName(reference.id, account) };
    if (reference.kind === 'reviewComment') return { key, read: account => readApprovalReviewCommentName(reference.id, account) };
    if (reference.kind === 'storeListing') return reference.elsewhere ? null : { key, read: account => readApprovalStoreListingName(reference.id, account) };
    if (reference.kind === 'databaseConnection') return { key, read: account => readApprovalDatabaseConnectionName(reference, account) };
    if (reference.kind === 'signInConnection' || reference.kind === 'signInProvider') {
        return { key, read: account => readApprovalSignInIdentityName(reference, account) };
    }
    if (reference.kind === 'privateLabel') return { key, read: account => readApprovalPrivateLabel(reference, account) };
    if (reference.kind === 'machinePreset' && reference.makesMachine) return null;
    if (reference.kind === 'machinePreset' || reference.kind === 'machinePool') {
        return { key: JSON.stringify([reference.kind, reference.id, reference.kind === 'machinePreset' && reference.homeId]),
            read: account => readMachineCatalogReferenceName(reference, account) };
    }
    if (isTeamDomainReference(reference)) return { key, read: account => readTeamDomainReference(reference, account) };
    // No profile, or a built-in one, has its name already.
    const profileId = reference.kind === 'approvalProfile' && !getBuiltInApprovalProfileV1(reference.id) ? reference.id : null;
    return profileId === null ? null : { key: JSON.stringify([reference.kind, profileId]),
        read: async account => (await readApprovalProfileDescriptor(account, profileId))?.name ?? null };
}

/** That one read. It always settles, named or not, so a review can hold Approve until it has. */
export function useApprovalReferenceLookup(reference: ApprovalReference | undefined, approvalServerId: string | null) {
    const lookup = approvalReferenceLookup(reference);
    return useScopedSharingRead(lookup?.key ?? null, approvalServerId,
        async scope => lookup ? await shareApprovalReferenceRead(scope, lookup.key, lookup.read) : null);
}

export function useApprovalReferenceReading(reference: ApprovalReference | undefined, literal: string, approvalServerId: string | null,
    /** A page opened by a link mounts no Session list, so it settles a Session reference with one exact read. */
    options?: Readonly<{ exactRead?: boolean }>): ApprovalReferenceReading {
    const serverId = reference?.kind === 'session' ? reference.serverId ?? approvalServerId : approvalServerId;
    const sessionReading = useApprovalSessionReading(reference?.kind === 'session' ? serverId : null,
        reference?.kind === 'session' ? reference.id : '', undefined, options);
    const viewer = useAccountSettingsScope();
    const ownHome = areServerProfileIdentifiersEquivalent(viewer?.serverId, approvalServerId);
    const sessionTagKey = reference?.kind === 'sessionTag' && ownHome && approvalServerId
        ? buildSessionOrganizationServerKey(approvalServerId, reference.id)
        : null;
    const sessionTagScope = React.useMemo(
        () => (sessionTagKey ? { sessionOrganizationTagsByTagKey: [sessionTagKey] as const } : {}),
        [sessionTagKey],
    );
    const sessionTagName = useStorage(state => readSessionTagName(state, reference, ownHome ? approvalServerId : null), sessionTagScope);
    const artifact = useArtifact((reference?.kind === 'skill' || reference?.kind === 'artifact') && ownHome ? reference.id : '');
    // A Document this Account can open names itself on a cold page: the one exact demand Doc labels use opens it.
    const artifactRefs = React.useMemo(() => (reference?.kind === 'skill' || reference?.kind === 'artifact') && ownHome
        ? [reference.id] : NO_ARTIFACT_REFS, [ownHome, reference]);
    const artifactTitles = useArtifactTitleProjections(viewer, artifactRefs, artifactRefs.length > 0);
    const machineReference = reference?.kind === 'machine' && (!reference.serverId
        || areServerProfileIdentifiersEquivalent(reference.serverId, approvalServerId)) ? reference : null;
    const machineName = useServerScopedMachineLabel(approvalServerId, machineReference?.id);
    const sessionMachineName = useServerScopedMachineLabel(
        serverId,
        reference?.kind === 'session' ? sessionReading.machineId : null,
    );
    const mcp = useMcpServerCatalogForServer(reference?.kind === 'mcpServer' ? approvalServerId : null, reference?.kind === 'mcpServer');
    const registries = usePromptLibraryCatalogValue('registry-sources', reference?.kind === 'registrySource' && ownHome ? viewer : null);
    const project = useProjectAccountRows(rows => readApprovalProject(reference, rows, viewer, approvalServerId),
        reference?.kind === 'project' && ownHome);
    const projectBaseline = useProjectAccountRows(rows => readApprovalProjectBaseline(reference, rows, viewer, approvalServerId),
        reference?.kind === 'project' && ownHome);
    const projectCensusComplete = useProjectAccountRows(rows => rows?.status === 'ready' && rows.coverage === 'complete',
        reference?.kind === 'workspaceSyncRelationship');
    const agentIds = React.useMemo(
        () => (reference?.kind === 'agent' ? [reference.id] : EMPTY_STRING_IDS),
        [reference],
    );
    const agents = useAgentCatalogIdentities({ agentIds, machineId: null,
        serverId: reference?.kind === 'agent' ? approvalServerId : null });
    const providerConnectionId = reference?.kind === 'providerConnection' ? reference.id
        : reference?.kind === 'providerModel' ? reference.connectionId : null;
    // A purpose slot of an existing connection reads its Provider through that connection.
    const slotConnectionId = reference?.kind === 'connectedAccount' && !reference.purpose?.contributionKey ? reference.purpose?.connectionId ?? null : null;
    const catalogServerId = providerConnectionId || slotConnectionId ? approvalServerId : null;
    const providerConnection = useProviderCatalogForServer(catalogServerId,
        snapshot => readProviderCatalogConnection(snapshot?.scope, providerConnectionId ?? slotConnectionId ?? ''));
    const providerModelName = useProviderCatalogForServer(catalogServerId,
        snapshot => readApprovalProviderModelName(snapshot?.scope, reference));
    const providerCatalogLoading = useProviderCatalogForServer(catalogServerId, snapshot => snapshot?.status === 'loading');
    const localizePluginText = useProjectedPluginLocalizedTextResolver();
    const declarations = readAccountProviderDeclarations({ kind: 'account' });
    const syncLink = useWorkspaceSyncRelationshipSummary(reference?.kind === 'workspaceSyncRelationship' ? reference.id : null, approvalServerId ?? undefined);
    const workspaceRefId = reference?.kind === 'workspace' ? reference.id : null;
    const workspaceRef = useProjectAccountWorkspaceRef(workspaceRefId, approvalServerId ?? undefined);
    const workspaceMachineName = useServerScopedMachineName(workspaceRef?.serverId, workspaceRef?.machineId);
    const workspace = workspaceRefId ? describeWorkspaceSyncEndpoint(workspaceRefId, workspaceRef, workspaceMachineName) : null;
    const { managedMachine, managedEnrolledMachineName, managedMachineLoading } = useManagedReferenceSources(reference, approvalServerId);
    const connectedAccountTargets = React.useMemo((): readonly ProjectedQualifiedConnectedAccountTarget[] => {
        const service = reference?.kind === 'connectedAccount' ? parseQualifiedPluginContributionKey(reference.service) : null;
        if (reference?.kind !== 'connectedAccount' || !service) return [];
        return [{ key: CONNECTED_ACCOUNT_KEY, target: reference.pool
            ? { kind: 'group', service, groupId: reference.id }
            : { kind: 'account', account: { service, accountId: reference.id } } }];
    }, [reference]);
    const connectedAccount = useProjectedQualifiedConnectedAccountTargetPresentations(approvalServerId, connectedAccountTargets)
        .presentationsByKey[CONNECTED_ACCOUNT_KEY];
    // A Saved Secret reads by its name from the Account's catalog on its own Home; another Home's catalog is not read.
    const savedSecret = useSavedSecretCatalogName(reference?.kind === 'savedSecret' ? reference.id : null, ownHome ? viewer : null);
    // A Session preset reads by its name on its own Home; undefined while that Home's presets are still being read.
    const launchProfileId = reference?.kind === 'launchProfile' ? reference.id : null;
    const launchProfileName = useProfileCatalogSelection(launchProfileId !== null && ownHome ? viewer : null,
        React.useCallback((snapshot: ProfileCatalogSnapshot | null) => launchProfileId === null ? null
            : readSessionPresetName(snapshot, launchProfileId) ?? (snapshot?.data ? null : undefined), [launchProfileId]));
    const credentialAudience = reference?.kind === 'teamCredentialAudience' ? reference : null;
    const credentialKey = reference?.kind === 'teamCredentialExternalKey' ? reference : null;
    const credentialResourceId = credentialAudience?.resourceId ?? credentialKey?.resourceId
        ?? (reference?.kind === 'teamCredentialResource' ? reference.id : null);
    const credentialProjection = useApprovalTeamCredentialResource(credentialResourceId, approvalServerId);
    const principal = useApprovalPrincipalName(credentialAudience
        ? credentialAudiencePrincipal(credentialAudience, credentialProjection.resource?.teamId) : reference, approvalServerId);
    const nativeModel = reference?.kind === 'agentModel' ? reference : null;
    const modelTarget = nativeModel?.target && areServerProfileIdentifiersEquivalent(nativeModel.target.serverId, approvalServerId)
        ? nativeModel.target : null;
    const { catalogProfiles: nativeModelCatalog } = useRunAnsweringEngine({
        backendTarget: modelTarget ? nativeModel?.agentTargetKey : null,
        modelId: modelTarget ? nativeModel?.id : null,
        machineId: modelTarget?.machineId, cwd: modelTarget?.cwd, serverId: modelTarget ? approvalServerId : null,
    });
    const lookup = useApprovalReferenceLookup(reference, approvalServerId);
    const madeFrom = reference?.kind === 'machinePreset' && reference.makesMachine ? reference : null;
    const madeMachineKey = madeFrom ? JSON.stringify([madeFrom, getPreferredLanguage()]) : null;
    const madeMachine = useScopedSharingRead(madeMachineKey, approvalServerId, async scope => madeFrom && madeMachineKey
        ? shareApprovalReferenceRead(scope, madeMachineKey, account => readMachineMadeFromPreset(madeFrom, account)) : null);
    const machineCatalogReference = reference?.kind === 'machinePreset' || reference?.kind === 'machinePool' ? reference : null;
    const teamReference = isTeamDomainReference(reference) ? reference : null;
    const privateLabel = reference?.kind === 'privateLabel' ? reference : null;
    const usageReference = isApprovalUsageReference(reference) ? reference : null;
    const signInReading = useApprovalAccountSignInReading(reference, approvalServerId);
    const discussion = useApprovalDiscussionTitle(reference, approvalServerId);
    const teamCredentialResourceName = useApprovalTeamCredentialResourceName(
        reference?.kind === 'teamCredentialResource' ? reference.id : null, credentialProjection);
    const keyId = credentialKey?.id;
    const keyTeamId = credentialProjection.resource?.teamId;
    const keyLabel = credentialKey && keyTeamId && credentialProjection.scope
        ? readObservedTeamCredentialExternalKey(credentialProjection.scope, keyTeamId, credentialKey.resourceId, credentialKey.id)?.label : null;
    const keyLabelRequests = React.useMemo(() => keyId && keyLabel ? [{ key: keyId, label: keyLabel,
        binding: teamCredentialExternalApiKeyLabelBinding(keyId), readPolicy: { kind: 'team-resource' as const } }] : [], [keyId, keyLabel]);
    const openedKeyLabels = useOpenedPrivateLabels({ scope: credentialProjection.scope, requests: keyLabelRequests });
    const teamCredentialExternalKeyName = keyId && keyLabel ? openedKeyLabels[keyId] ?? null : null;
    const signInReference = reference?.kind === 'signInConnection' || reference?.kind === 'signInProvider' ? reference : null;
    const directorySource = reference?.kind === 'teamDirectorySource' ? reference : null;
    const invitation = reference?.kind === 'teamInvitation' ? reference : null;
    const governanceBinding = useServerCredentialAccountScopeBinding(signInReference || directorySource || invitation ? approvalServerId : null).binding;
    const governanceScope = governanceBinding?.isCurrent() ? governanceBinding.scope : null;
    const signInIdentityName = signInReference && governanceScope ? readSignInIdentityName(governanceScope, signInReference) : null;
    const teamDirectorySourceName = directorySource && governanceScope
        ? readTeamDirectorySourceName(governanceScope, directorySource.teamId, directorySource.id) : null;
    const teamInvitationName = invitation && governanceScope ? readTeamInvitationName(governanceScope, invitation) : null;
    const workflowRefs = React.useMemo(() => reference?.kind === 'workflow' && ownHome ? [reference.id] : NO_WORKFLOW_REFS,
        [ownHome, reference]);
    const workflowTitles = useWorkflowReferenceTitleRead(workflowRefs, workflowRefs.length > 0);
    const workflowRun = useApprovalWorkflowRun(reference?.kind === 'workflowRun' && ownHome ? reference.id : null);
    const homeLayout = useApprovalHomeLayoutItemReading(reference?.kind === 'homeLayoutItem' ? approvalServerId : null, viewer?.serverId);
    const homeLayoutItemName = reference?.kind === 'homeLayoutItem' ? homeLayout.readName(reference.id) : null;
    return signInReading ?? resolveApprovalReferenceReading(reference, literal, approvalServerId, { sessionTagName, serverId, sessionReading, viewer, ownHome, artifact, artifactResolving: artifactRefs.length > 0 && artifactTitles[0] === undefined, machineName, connectedAccount, savedSecret,
        launchProfileName, launchProfileResolving: launchProfileId !== null && ownHome && launchProfileName === undefined,
        managedMachine, managedEnrolledMachineName, managedMachineLoading, sessionMachineName, mcp, registries, project, projectBaseline, projectCensusComplete, agents,
        providerConnection, providerModelName, providerCatalogLoading, declarations, localizePluginText,
        syncLink, workspace, discussionTitle: discussion.title, discussionTitleResolving: discussion.resolving,
        principalName: principal.name, principalResolving: principal.resolving,
        approvalProfileName: reference?.kind !== 'approvalProfile' ? undefined : lookup.value ?? undefined,
        approvalProfileResolving: reference?.kind === 'approvalProfile' && lookup.resolving,
        nativeModelCatalog,
        teamCredentialResourceName, teamCredentialExternalKeyName, teamDirectorySourceName, teamInvitationName, homeLayoutItemName,
        apiTokenName: reference?.kind === 'accountApiToken' ? lookup.value : null,
        apiTokenResolving: reference?.kind === 'accountApiToken' && lookup.resolving,
        reviewCommentName: reference?.kind === 'reviewComment' ? lookup.value : null,
        reviewCommentResolving: reference?.kind === 'reviewComment' && lookup.resolving,
        signInIdentityName: signInIdentityName ?? (signInReference ? lookup.value : null),
        signInIdentityResolving: signInReference !== null && !signInIdentityName && lookup.resolving,
        storeListingName: reference?.kind === 'storeListing' ? lookup.value : null,
        storeListingResolving: reference?.kind === 'storeListing' && lookup.resolving,
        databaseConnectionName: reference?.kind === 'databaseConnection' ? lookup.value : null,
        databaseConnectionResolving: reference?.kind === 'databaseConnection' && lookup.resolving,
        privateLabelName: privateLabel ? lookup.value : null,
        privateLabelResolving: privateLabel !== null && lookup.resolving,
        teamDomainName: teamReference ? lookup.value : null,
        teamDomainResolving: teamReference !== null && lookup.resolving,
        usageText: usageReference ? lookup.value : null,
        usageResolving: usageReference !== null && lookup.resolving,
        homeSetupStepName: reference?.kind === 'homeSetupStep' ? readSetupStepName(reference.id, ownHome ? viewer : null) : null,
        homeLayoutItemResolving: reference?.kind === 'homeLayoutItem' && homeLayout.resolving,
        machineCatalogName: machineCatalogReference ? lookup.value : null,
        madeMachine: madeMachine.value,
        machineCatalogResolving: machineCatalogReference !== null && (lookup.resolving || madeMachine.resolving),
        workflowTitle: workflowRefs[0] ? workflowTitles.title(workflowRefs[0]) : null,
        workflowTitleResolving: workflowRefs[0] ? workflowTitles.isPending(workflowRefs[0]) : false,
        workflowRunName: workflowRun.text, workflowRunResolving: workflowRun.resolving });
}

const NO_WORKFLOW_REFS: readonly string[] = Object.freeze([]);
const NO_ARTIFACT_REFS: readonly string[] = Object.freeze([]);
const EMPTY_STRING_IDS: readonly string[] = Object.freeze([]);
/**
 * An existing Run reads as its Run rows do: its Workflow's title from the Run label owner and when it started, on
 * the shared list clock. A Run this device has not read yet gets one exact read through the Run owner.
 */
function useApprovalWorkflowRun(runId: string | null): Readonly<{ text: string | null; resolving: boolean }> {
    const { row, resolving } = useApprovalWorkflowRunRow(runId);
    const startedAt = row?.summary ? Date.parse(row.summary.createdAt) : Number.NaN;
    const started = Number.isFinite(startedAt);
    const readNextRefresh = React.useCallback((nowMs: number) => started ? readRelativeTimeShortRefreshAtMs(startedAt, nowMs) : null,
        [started, startedAt]);
    const nowMs = useSessionListRuntimeDeadlineNowMs(readNextRefresh, started);
    if (!runId) return { text: null, resolving: false };
    if (!row) return { text: null, resolving };
    const name = formatWorkflowRunDisplayName(resolveWorkflowRunDisplayName(row.metadata));
    return { text: started ? `${name} · ${formatRelativeTimeShort(startedAt, nowMs)}` : name, resolving: false };
}

function readTeamInvitationName(scope: NonNullable<ApprovalReferenceSources['viewer']>,
    reference: Extract<ApprovalReference, { kind: 'teamInvitation' }>): string | null {
    const invitation = readObservedTeamInvitation(scope, reference.teamId, reference.id);
    return invitation ? resolveTeamInvitationPresentation(invitation, Date.now(), scope.accountId).title : null;
}

const NO_DISCUSSION_IDS: readonly string[] = Object.freeze([]);

function credentialAudiencePrincipal(
    reference: Extract<ApprovalReference, { kind: 'teamCredentialAudience' }>,
    teamId: string | undefined,
): ApprovalReference | undefined {
    if (!teamId) return undefined;
    return reference.audience === 'group'
        ? { kind: 'group', id: reference.id, teamId }
        : { kind: 'teamMembership', id: reference.id, teamId };
}

export function useApprovalTeamCredentialResource(resourceId: string | null, approvalServerId: string | null) {
    const { binding } = useServerCredentialAccountScopeBinding(resourceId ? approvalServerId : null);
    const scope = binding?.scope ?? null;
    const subscribe = React.useCallback((listener: () => void) => scope && resourceId
        ? subscribeTeamsSnapshots(listener, { scopes: [scope], slices: ['credentialResources', 'credentialCatalog'] })
        : () => {}, [scope, resourceId]);
    const read = React.useCallback(() => binding?.isCurrent() && resourceId
        ? readTeamCredentialResourceApprovalProjection(binding.scope, resourceId) : null, [binding, resourceId]);
    const resource = React.useSyncExternalStore(subscribe, read, read);
    return { scope, resource };
}

function useApprovalTeamCredentialResourceName(
    resourceId: string | null,
    { scope, resource }: ReturnType<typeof useApprovalTeamCredentialResource>,
): string | null {
    const label = resource?.displayName;
    const resources = React.useMemo(() => resourceId && label ? [{ id: resourceId, displayName: label }] : [],
        [resourceId, label]);
    const opened = useOpenedTeamCredentialDisplayNames({ scope, resources });
    return label && resourceId ? opened[resourceId] ?? null : null;
}

/** A Discussion reads by the title this Account can read, from the one shared Discussion repository. */
function useApprovalDiscussionTitle(reference: ApprovalReference | undefined, approvalServerId: string | null): Readonly<{ title: string | null; resolving: boolean }> {
    const discussionId = reference?.kind === 'discussion' && approvalServerId ? reference.id : null;
    // The repository is keyed by the Home's scope id; an approval may carry any of that Home's identifiers.
    const scopeServerId = discussionId && approvalServerId ? resolveServerProfileScopeIdForIdentifier(approvalServerId) : null;
    const address = React.useMemo(() => (scopeServerId ? { serverId: scopeServerId } : null), [scopeServerId]);
    const discussionIds = React.useMemo(() => (discussionId ? [discussionId] : NO_DISCUSSION_IDS), [discussionId]);
    const { titles, resolving } = useDiscussionTitleReadings({ address, discussionIds });
    return { title: discussionId ? titles.get(discussionId) ?? null : null, resolving: discussionId !== null && resolving.has(discussionId) };
}

/** The managed row and its enrolled Machine behind a managed reference, read in the reference's own Home. */
function useManagedReferenceSources(reference: ApprovalReference | undefined, approvalServerId: string | null) {
    const managedServerId = reference?.kind === 'managedMachine'
        && (!reference.homeId || areServerProfileIdentifiersEquivalent(reference.homeId, approvalServerId))
        ? approvalServerId : null;
    const managedHomeId = reference?.kind === 'managedMachine' && managedServerId
        ? reference.homeId ?? getServerProfileById(managedServerId)?.serverIdentityId : undefined;
    const managedServerIds = React.useMemo(
        () => (managedServerId ? [managedServerId] : EMPTY_STRING_IDS),
        [managedServerId],
    );
    const managed = useManagedMachineInventory(managedServerIds,
        reference?.kind === 'managedMachine' ? reference.id : undefined);
    const managedMachine = managedServerId ? managed.machinesByServerId[managedServerId]?.find(row =>
        reference?.kind === 'managedMachine' && row.id === reference.id && row.homeId === managedHomeId) : undefined;
    const managedEnrolledMachineName = useServerScopedMachineLabel(
        managedServerId,
        managedMachine?.enrolledMachineId,
    );
    return { managedMachine, managedEnrolledMachineName, managedMachineLoading: managed.loading };
}

/** The managed guest's name: its enrolled Machine's current display name, else the launch name it was created with. */
function readManagedMachineName(
    sources: Pick<ApprovalReferenceSources, 'managedMachine' | 'managedEnrolledMachine' | 'managedEnrolledMachineName'>,
): string | undefined {
    return (sources.managedEnrolledMachineName ?? getSettledMachineDisplayName(sources.managedEnrolledMachine))
        ?? readManagedLaunchName(sources.managedMachine);
}

/** The provisioner plugin id that owns this managed resource (e.g. Coder vs SSH Remote Host). */
export function readManagedProviderPluginId(machine: ManagedMachineV1 | undefined): string | null {
    if (!machine || isManagedOpaquePresetMachineV1(machine)) return null;
    return machine.launch.provider.pluginId;
}

/**
 * The name and provider plugin id of a managed guest by its managed id, from the one shared
 * managed-reference source so surfaces never open a second subscription for the provider mark.
 */
export function useManagedMachineIdentity(
    serverId: string | null,
    managedId: string | null,
): Readonly<{ name: string | null; providerPluginId: string | null }> {
    const homeId = serverId ? getServerProfileById(serverId)?.serverIdentityId : undefined;
    const sources = useManagedReferenceSources(homeId && managedId ? { kind: 'managedMachine', id: managedId, homeId } : undefined, serverId);
    const name = readManagedMachineName(sources) || null;
    const providerPluginId = readManagedProviderPluginId(sources.managedMachine);
    return React.useMemo(() => ({ name, providerPluginId }), [name, providerPluginId]);
}

/**
 * The name of a managed guest by its managed id, for a surface about it that is not an approval (an Action
 * operation runs on the controller but concerns the guest). Null until the guest is read.
 */
export function useManagedMachineName(serverId: string | null, managedId: string | null): string | null {
    return useManagedMachineIdentity(serverId, managedId).name;
}

const CONNECTED_ACCOUNT_KEY = 'connectedAccount';

type ApprovalReferenceSources = {
    sessionTagName?: string | null;
    artifactResolving?: boolean;
    serverId: string | null;
    principalName?: string | null;
    principalResolving?: boolean;
    nativeModelCatalog?: ReturnType<typeof useRunAnsweringEngine>['catalogProfiles'];
    approvalProfileName?: string;
    approvalProfileResolving?: boolean;
    teamCredentialResourceName?: string | null;
    teamCredentialExternalKeyName?: string | null;
    signInIdentityName?: string | null;
    signInIdentityResolving?: boolean;
    signIns?: readonly AccountSignIn[] | null;
    signInMachineNames?: Readonly<Record<string, string>>;
    teamDirectorySourceName?: string | null;
    apiTokenName?: string | null;
    apiTokenResolving?: boolean;
    reviewCommentName?: string | null;
    reviewCommentResolving?: boolean;
    storeListingName?: string | null;
    storeListingResolving?: boolean;
    databaseConnectionName?: string | null;
    databaseConnectionResolving?: boolean;
    privateLabelName?: string | null;
    privateLabelResolving?: boolean;
    teamDomainName?: string | null;
    teamDomainResolving?: boolean;
    homeSetupStepName?: string | null;
    usageText?: string | null;
    usageResolving?: boolean;
    teamInvitationName?: string | null;
    homeLayoutItemName?: string | null;
    homeLayoutItemResolving?: boolean;
    machineCatalogName?: string | null;
    madeMachine?: MadeMachine | null;
    machineCatalogResolving?: boolean;
    connectedAccount?: { accessibilityLabel: string; targetMissing?: true };
    savedSecret?: Readonly<{ name: string | null; resolving: boolean }>;
    launchProfileName?: string | null;
    launchProfileResolving?: boolean;
    sessionReading: Pick<ReturnType<typeof useApprovalSessionReading>, 'name' | 'machineId' | 'status'>;
    viewer: ReturnType<typeof useAccountSettingsScope>;
    ownHome: boolean;
    artifact?: DecryptedArtifact | null;
    machine?: Machine | null;
    machineName?: string | null;
    /** The Home's Machines, so a name shared by several carries the suffix that tells this one apart. */
    machineInventory?: readonly Machine[] | null;
    managedMachine?: ManagedMachineV1;
    managedEnrolledMachine?: Machine | null;
    managedEnrolledMachineName?: string | null;
    managedMachineLoading?: boolean;
    sessionMachine?: Machine | null;
    sessionMachineName?: string | null;
    mcp?: ReturnType<typeof useMcpServerCatalogForServer>;
    registries?: Pick<ReturnType<typeof usePromptLibraryCatalogValue<'registry-sources'>>, 'value'>;
    project?: ProjectOrganizationRow | null;
    projectBaseline?: WorkspaceRefV1 | null;
    projectCensusComplete?: boolean;
    agents?: ReturnType<typeof useAgentCatalogIdentities>;
    providerConnection?: ReturnType<typeof readProviderCatalogConnection>;
    providerModelName?: string | null;
    providerCatalogLoading?: boolean;
    declarations: ReturnType<typeof readAccountProviderDeclarations>;
    /** Absent where no plugin projection is mounted (a confirmation read): a declared title then reads by its fallback. */
    localizePluginText?: PluginLocalizedTextResolver;
    syncLink?: WorkspaceSyncRelationshipSummary | null;
    workspace?: WorkspaceSyncRelationshipEndpoint | null;
    /** The Discussion's title as this Account reads it; null while it is not readable. */
    discussionTitle?: string | null;
    /** The title is still being read: the destination reads as loading, not unavailable. */
    discussionTitleResolving?: boolean;
    workflowTitle?: string | null;
    workflowTitleResolving?: boolean;
    /** The Run's Workflow title and start time, as its Run rows read it. */
    workflowRunName?: string | null;
    workflowRunResolving?: boolean;
};

function readUsageSourceHomeDir(reference: ApprovalReference, serverId: string): string | undefined {
    return reference.kind === 'usageSource'
        ? resolveServerScopedMachine(storage.getState(), serverId, reference.machineId)?.metadata?.homeDir : undefined;
}

function readSessionTagName(state: ReturnType<typeof storage.getState>, reference: ApprovalReference | undefined, serverId: string | null): string | null {
    if (reference?.kind !== 'sessionTag' || !serverId) return null;
    const tag = state.sessionOrganizationTagsByTagKey[buildSessionOrganizationServerKey(serverId, reference.id)];
    return tag && tag.archivedAt === null ? readSessionOrganizationTagLabel(tag) : null;
}

/**
 * A null profile says what applies instead (the person's own, or each person's own, Account settings); a profile left
 * out of replaced defaults says it goes and, for a Home, Team or Group, what applies next; a default picker's null is
 * its None choice.
 */
function readUnsetApprovalProfile(unset: Extract<ApprovalReference, { kind: 'approvalProfile' }>['unset']): string {
    switch (unset) {
        case undefined: return approvalProfileDefaultNoneTitle();
        case 'accountSettings': return t('approvalProfilePage.startAccount');
        case 'eachAccountSettings': return t('approvals.projectFields.profileEachAccount');
        case 'notSet': return t('approvals.projectFields.profileNotSet');
        case 'notSetForHome': return `${t('approvals.projectFields.profileNotSet')} ${t('approvals.defaultsFields.thenAccount')}`;
        case 'notSetForTeam': return `${t('approvals.projectFields.profileNotSet')} ${t('approvals.defaultsFields.thenHome')}`;
        case 'notSetForGroup': return `${t('approvals.projectFields.profileNotSet')} ${t('approvals.defaultsFields.thenTeam')}`;
        case 'unlistedGroups': return t('approvals.defaultsFields.unlistedGroups');
    }
}

function resolveApprovalReferenceReading(reference: ApprovalReference | undefined, literal: string, approvalServerId: string | null, sources: ApprovalReferenceSources): ApprovalReferenceReading {
    const { serverId, sessionReading, viewer, ownHome, artifact, machine, sessionMachine, mcp, registries, agents, declarations } = sources;
    if (reference?.kind === 'sessionTag') return { text: sources.sessionTagName ?? '', named: Boolean(sources.sessionTagName) };
    if (reference?.kind === 'accountSignIn') return readAccountSignInReading(reference.id, sources.signIns ?? null, false, sources.signInMachineNames);
    if (reference?.kind === 'homeLayoutItem') {
        const name = sources.homeLayoutItemName;
        return { text: name ?? t(sources.homeLayoutItemResolving ? 'common.loading' : 'common.unavailable'),
            named: Boolean(name), ...(sources.homeLayoutItemResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'teamCredentialAudience') {
        return { text: sources.principalName ?? t(sources.principalResolving ? 'common.loading' : 'common.unavailable'),
            named: Boolean(sources.principalName), ...(sources.principalResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'accountApiToken') {
        return { text: sources.apiTokenName ?? t(sources.apiTokenResolving ? 'common.loading' : 'common.unavailable'),
            named: sources.apiTokenName != null, ...(sources.apiTokenResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'reviewComment') {
        return { text: sources.reviewCommentName ?? t(sources.reviewCommentResolving ? 'common.loading' : 'common.unavailable'),
            named: sources.reviewCommentName != null, ...(sources.reviewCommentResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'storeListing') {
        // The link name is readable and unique, so it names a listing whose title can't be read.
        const label = t('capabilities.store.community.publish.listingLabel');
        return sources.storeListingResolving ? { label, text: t('common.loading'), named: false, resolving: true }
            : { label, text: sources.storeListingName ?? reference.id, named: true };
    }
    if (reference?.kind === 'databaseConnection') {
        return { text: sources.databaseConnectionName ?? t(sources.databaseConnectionResolving ? 'common.loading' : 'common.unavailable'),
            named: sources.databaseConnectionName != null, ...(sources.databaseConnectionResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'privateLabel') {
        return { text: sources.privateLabelName ?? t(sources.privateLabelResolving ? 'common.loading' : 'common.unavailable'),
            named: sources.privateLabelName != null, ...(sources.privateLabelResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'teamCredentialResource') {
        const name = sources.teamCredentialResourceName;
        return { text: name ?? t('common.unavailable'), named: Boolean(name) };
    }
    if (reference?.kind === 'teamCredentialExternalKey') {
        const name = sources.teamCredentialExternalKeyName;
        return { text: name ?? t('common.unavailable'), named: name != null };
    }
    if (reference?.kind === 'teamDirectorySource') {
        const name = sources.teamDirectorySourceName;
        return { text: name ?? t('common.unavailable'), named: Boolean(name) };
    }
    if (isTeamDomainReference(reference)) {
        return { text: sources.teamDomainName ?? t(sources.teamDomainResolving ? 'common.loading' : 'common.unavailable'),
            named: sources.teamDomainName != null, ...(sources.teamDomainResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'usageSource' || reference?.kind === 'usageResetLimits') {
        if (sources.usageText) return { text: sources.usageText, named: true };
        if (sources.usageResolving) return { text: t('common.loading'), named: false, resolving: true };
        return { text: t(reference.kind === 'usageSource' ? 'approvals.usageReview.sourceUnreadable' : 'approvals.usageReview.limitsUnreadable'),
            named: false, explained: true };
    }
    if (reference?.kind === 'homeSetupStep') {
        return { text: sources.homeSetupStepName ?? t('common.unavailable'), named: sources.homeSetupStepName != null };
    }
    if (reference?.kind === 'signInConnection' || reference?.kind === 'signInProvider') {
        const name = sources.signInIdentityName;
        return { text: name ?? t(sources.signInIdentityResolving ? 'common.loading' : 'common.unavailable'), named: Boolean(name),
            ...(sources.signInIdentityResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'teamInvitation') {
        const name = sources.teamInvitationName;
        return { text: name ?? t('common.unavailable'), named: Boolean(name) };
    }
    if (reference?.kind === 'machinePreset' || reference?.kind === 'machinePool') {
        const made = reference.kind === 'machinePreset' && reference.makesMachine ? sources.madeMachine : null;
        const name = made?.name ?? sources.machineCatalogName;
        return { text: name ?? (sources.machineCatalogResolving ? t('common.loading') : t('common.unavailable')),
            named: Boolean(name), ...(made ? { label: made.label, note: made.note } : {}), ...(sources.machineCatalogResolving ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'managedMachine') {
        const title = readManagedMachineName(sources);
        // The generic word stands in for a machine that could not be read; it is not a name, so a title never
        // takes it as its subject ("Delete managed machine · Machine").
        return { text: title || t(reference.unavailableWithoutName ? 'common.unavailable' : 'contextBar.machine'), named: Boolean(title), subject: 'managedMachine',
            ...(sources.managedMachineLoading && !title ? { resolving: true } : {}) };
    }
    if (reference?.kind === 'skill' || reference?.kind === 'artifact') {
        if (sources.artifactResolving) return { text: t('common.loading'), named: false, resolving: true };
        return readApprovalArtifactReference(reference, ownHome ? artifact : null);
    }
    if (reference?.kind === 'builtinWidget') {
        const descriptor = readBuiltinWidgetDescriptorV1({ kind: 'builtin', id: reference.id });
        const name = descriptor ? t(descriptor.titleKey) : null;
        return { text: name ?? t('common.unavailable'), named: Boolean(name) };
    }
    if (reference?.kind === 'machine') {
        // A machine whose details were never read has no name yet: the reference's own id stands in, unnamed.
        const name = sources.machineName !== undefined
            ? sources.machineName
            : getSettledMachineDisplayName(machine, sources.machineInventory ?? undefined);
        const title = name ?? (reference.unavailableWithoutName ? t('common.unavailable') : reference.id);
        // The row's own label already names the kind ("Machine"); the value is just its name.
        return { text: reference.workspaceRoot ? `${formatPathRelativeToHome(reference.workspaceRoot)} · ${title}` : title, named: Boolean(name) };
    }
    if (reference?.kind === 'workspaceSyncRelationship') {
        const link = sources.syncLink;
        // The link reads as the two folders it joins, each with its machine: "repo · Studio → repo-copy · Laptop".
        return link ? { text: formatWorkspaceSyncRelationshipTitle({
            alphaLabel: describeApprovalWorkspaceEndpoint(link.alpha), betaLabel: describeApprovalWorkspaceEndpoint(link.beta),
            mode: link.relationship.mode }), named: true }
            // A link the complete census no longer lists is gone; until it is read, the id is not copy either.
            : sources.projectCensusComplete ? { text: t('approvals.linkRemoved'), named: true }
            : { text: t('common.loading'), named: true, resolving: true };
    }
    if (reference?.kind === 'workspace') {
        const endpoint = sources.workspace;
        return endpoint?.workspaceRef ? { text: describeApprovalWorkspaceEndpoint(endpoint), named: true }
            : { text: reference.unavailableWithoutName ? t('common.unavailable') : literal, named: false };
    }
    if (reference?.kind === 'mcpServer') {
        const server = mcp?.value?.servers.find(row => row.id === reference.id);
        return { text: server ? mcpServerDisplayName(server) : reference.id, named: Boolean(server) };
    }
    if (reference?.kind === 'registrySource') {
        const source = registries?.value?.sources.find(row => row.id === reference.id)
            ?? (reference.id === APP_HAPPIER_COMMUNITY_SOURCE.id
                ? APP_HAPPIER_COMMUNITY_SOURCE : BUILT_IN_REGISTRY_SOURCES_V1.find(row => row.id === reference.id));
        const home = source || !approvalServerId ? null : describeHomeCommunitySource(approvalServerId);
        const title = source?.title ?? (home?.id === reference.id ? home.title : undefined);
        return { text: title ?? reference.id, named: title !== undefined };
    }
    if (reference?.kind === 'project') {
        const title = sources.project?.value.label ?? (sources.projectBaseline ? projectBaselineTitle(sources.projectBaseline) : null);
        return { text: title ?? reference.id, named: Boolean(title) };
    }
    if (reference?.kind === 'workflow' || reference?.kind === 'workflowRun') {
        const name = reference.kind === 'workflow' ? sources.workflowTitle : sources.workflowRunName;
        if (!name && (reference.kind === 'workflow' ? sources.workflowTitleResolving : sources.workflowRunResolving)) {
            return { text: t('common.loading'), named: false, resolving: true };
        }
        // Unnamed, the card reads it as unavailable and keeps the id in Technical details, as for a Project.
        return { text: name || reference.id, named: Boolean(name) };
    }
    if (reference?.kind === 'agent') {
        const title = agents?.map(row => row.entry.title).join(', ') ?? '';
        return { text: title || reference.id, named: Boolean(title) };
    }
    if (reference?.kind === 'setting') {
        const titleKey = readBuiltInSettingUiIdentifierTitleKey(reference.id);
        const title = titleKey ? t(titleKey) : readVoiceSettingsDeclaration(reference.id, sources.localizePluginText)?.title;
        return { text: title ?? reference.id, named: title !== undefined };
    }
    if (reference?.kind === 'providerContribution') {
        const declaration = declarations.find(row => areProviderContributionKeysEqualV1(row.contributionKey, reference.id));
        return { text: declaration?.definition.name ?? t('common.unavailable'), named: true };
    }
    if (reference?.kind === 'connectedAccount') {
        // "Service · account" from the one connected-account naming rule; until it is read, the generic name.
        const label = reference.purpose ? readDeclaredPurposeTitle(reference.purpose, sources) : undefined;
        return sources.connectedAccount ? { text: sources.connectedAccount.accessibilityLabel, named: true, ...(sources.connectedAccount.targetMissing ? { targetMissing: true as const } : {}), ...(label ? { label } : {}) }
            : { text: t('connectedServices.fallbackName'), named: false, ...(label ? { label } : {}) };
    }
    if (reference?.kind === 'launchProfile') {
        if (sources.launchProfileName) return { text: sources.launchProfileName, named: true };
        return sources.launchProfileResolving ? { text: t('common.loading'), named: false, resolving: true }
            : { text: reference.id, named: false };
    }
    if (reference?.kind === 'savedSecret') {
        // Its name only, never its value; a secret the catalog no longer lists reads as unavailable, not as its id.
        const saved = sources.savedSecret;
        return saved?.name ? { text: saved.name, named: true }
            : saved?.resolving ? { text: t('common.loading'), named: true, resolving: true }
            : { text: t('common.unavailable'), named: true };
    }
    if (reference?.kind === 'teamModel') {
        if (sources.principalName) return { text: `${reference.id} · ${sources.principalName}`, named: true };
        if (sources.principalResolving) return { text: t('common.loading'), named: false, resolving: true };
        return { text: reference.id, named: false };
    }
    if (reference?.kind === 'agentModel') {
        // The Agent catalog's own title for its model ("GPT-6 Luna"), as every Session surface reads it; a hand-typed one reads by its id.
        const title = resolveRunNativeModelLabel(reference.agentTargetKey, sources.nativeModelCatalog)(reference.id);
        return { text: resolveBundledStaticModelDisplayName(reference.id, title), named: true };
    }
    if (reference?.kind === 'providerModel') {
        const name = sources.providerModelName;
        return { text: name ?? '', named: Boolean(name) };
    }
    if (reference?.kind === 'providerConnection') {
        const connection = sources.providerConnection;
        if (connection) {
            const sourceName = connection.source.kind === 'custom' ? connection.source.template.name
                : declarations.find(row => connection.source.kind === 'contribution'
                    && areProviderContributionKeysEqualV1(row.contributionKey, connection.source.contributionKey))?.definition.name;
            return { text: presentProviderConnectionIdentity({ ...connection,
                providerName: sourceName ?? t('common.unavailable') }).title, named: true };
        }
        if (!reference.displayName && sources.providerCatalogLoading) {
            return { text: t('common.loading'), named: true, resolving: true };
        }
        return { text: reference.displayName ?? t('common.unavailable'), named: true };
    }
    if (reference?.kind === 'session') {
        if (sessionReading.status === 'resolving') return { text: t('common.loading'), named: false, resolving: true };
        const title = sessionReading.name ?? describeUnnamedApprovalSession(resolveApprovalHomeSentenceName(serverId));
        const session = sessionReading.status === 'ready' ? { session: { id: reference.id, serverId } } : {};
        if (reference.presentation !== 'destructive_target'
            || !readSessionRecordingVisibility()({ sessionId: reference.id, serverId })) return { text: title, named: true, ...session };
        const machineName = (sources.sessionMachineName !== undefined
            ? sources.sessionMachineName
            : getSettledMachineDisplayName(sessionMachine))
            ?? (sessionReading.machineId || t('common.unavailable'));
        return {
            text: `${title} · ${t('contextBar.machine')} ${machineName} · …${reference.id.slice(-8)}`,
            named: true,
            ...session,
        };
    }
    if (reference?.kind === 'discussion') {
        // A destination this device cannot read yet never borrows its opaque id as a name (the id stays in Technical details).
        return sources.discussionTitle ? { text: sources.discussionTitle, named: true }
            : sources.discussionTitleResolving ? { text: t('common.loading'), named: false, resolving: true }
            : { text: t('common.unavailable'), named: false };
    }
    if (reference?.kind === 'home') {
        const home = resolveApprovalHomeName(reference.id);
        if (home !== null) return { text: home, named: true };
        // Titles and summaries put this text inside a sentence, so the unnamed Home reads "this Home".
        return areServerProfileIdentifiersEquivalent(reference.id, approvalServerId)
            ? { text: t('settingsAccount.thisHome'), named: true, unnamedHome: true }
            : { text: reference.unavailableWithoutName ? t('common.unavailable') : literal, named: false };
    }
    if (reference?.kind === 'account') {
        const own = viewer !== null && viewer.accountId === reference.id && areServerProfileIdentifiersEquivalent(viewer.serverId, approvalServerId);
        if (own) return { text: t('accountDisplay.yours'), named: true };
    }
    if (reference?.kind === 'replacedDefaults') {
        return { text: t('approvals.defaultsFields.othersRemoved'), named: true, label: t('approvals.defaultsFields.others') };
    }
    if (reference?.kind === 'approvalProfile') {
        // A list of replaced Group defaults speaks of the Groups it doesn't name, not of one profile.
        const label = reference.unset === 'unlistedGroups' ? t('approvals.defaultsFields.otherGroups')
            : t('teams.settings.memberDefaults.approvalProfile');
        if (reference.id === null) return { text: readUnsetApprovalProfile(reference.unset), named: true, label };
        // A built-in profile is not an Artifact; it reads by its one translated name.
        const builtInName = builtInApprovalProfileTitle(reference.id);
        if (builtInName) return { text: builtInName, named: true, label };
        if (sources.approvalProfileName) return { text: sources.approvalProfileName, named: true, label };
        if (sources.approvalProfileResolving) return { text: t('common.loading'), named: false, resolving: true, label };
        // A profile this device can't read says so, never suggesting it is safe or stricter; its id stays in Technical details (J12).
        return { text: t('approvalProfilePage.unreadableProfile'), named: false, explained: true, label };
    }
    if (sources.principalName) return { text: sources.principalName, named: true };
    if (sources.principalResolving) return { text: t('common.loading'), named: false, resolving: true };
    if (reference?.kind === 'group' || reference?.kind === 'homeAccount') return { text: t('common.unavailable'), named: false };
    return { text: literal, named: false };
}

/** A purpose slot's title as its Provider declares it, localized by the Provider's plugin; undefined when the declaration is not known. */
function readDeclaredPurposeTitle(purpose: NonNullable<Extract<ApprovalReference, { kind: 'connectedAccount' }>['purpose']>,
    sources: Pick<ApprovalReferenceSources, 'declarations' | 'providerConnection' | 'localizePluginText'>): string | undefined {
    const connection = purpose.connectionId ? sources.providerConnection : undefined;
    const contributionKey = purpose.contributionKey ?? (connection?.source.kind === 'contribution' ? connection.source.contributionKey : undefined);
    if (!contributionKey) return undefined;
    const declaration = sources.declarations.find(row => areProviderContributionKeysEqualV1(row.contributionKey, contributionKey));
    const title = declaration?.definition.connectedAccounts?.find(row => row.purpose === purpose.id)?.title;
    if (!title) return undefined;
    const pluginId = parseProviderContributionIdentityV1(contributionKey)?.identity.pluginId ?? contributionKey;
    return (sources.localizePluginText?.(pluginId, title) ?? (typeof title === 'string' ? title : title.fallback)) || undefined;
}

function describeApprovalWorkspaceEndpoint(endpoint: WorkspaceSyncRelationshipEndpoint): string {
    return endpoint.machineName ? `${endpoint.name} · ${endpoint.machineName}` : endpoint.name;
}

