import type { HostedDeploymentExecution } from '@/app/deployments/deploymentService';
import { isAutomationArmingSecretAllowedV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import type { VerifiedOtherResourceRecipientV1 } from "@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1";
import type { AutomationArmingGrantV1 } from '@happier-dev/protocol/automations/automationApiV3';
import { recordHomeAdministrationEventInTx } from '@/app/home/audit/homeAdministrationEvents';
import { type ManagedResourceDependencyV1, type ManagedResourceDispositionV1 } from '@happier-dev/protocol/machines/managed/managedDependencyV1';
import { isAdmittedSecretUse, type AdmittedSecretUse, type AdmittedDeploymentTargetCheckSecretUse, type AdmittedHomeCloudSecretUse } from './admittedSecretUse';
import { formatSharedSavedSecretRefV1, SHARED_SAVED_SECRET_REF_V1_PREFIX } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { isSessionEncryptionModeAllowedByStoragePolicy } from '@happier-dev/protocol/encryption/storagePolicyDecisions';
import { isTeamPrincipalRoleV1, TeamRoleV1Schema } from '@happier-dev/protocol/teams';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { captureSavedSecretRecipientCurrentnessInTx, type EncryptedSavedSecretMaterialStatus } from './savedSecretCurrentness';
import type { ResourceRecipientEnvelopeUse } from '@/app/teams/resourceGrantAccess';
import { SavedSecretCatalogEntryV1Schema, type SavedSecretCatalogEntryV1, type SavedSecretCatalogCorruptEntryV1, type SavedSecretCatalogResultV1, type SavedSecretResourceEnvelopeCensusRecipientV1 } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { describeSavedSecretResourceContentV1, isHomeCloudSessionConsent, isHostedWorkerConsentAllowedOnE2eeAccount, SavedSecretResourceStoredContentV1Schema, type HomeCloudSessionCredentialCopyV1, type SavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import type { HostedTermsAcceptance, HostedTermsOptInContext } from '@happier-dev/protocol/auth/hostedTermsAcceptance';
import { acceptHostedTermsOptInInTx, HostedTermsOptInRequiredError } from '@/app/legal/termsAcceptance';
import { type AccountSettingsStoredContentEnvelope } from '@happier-dev/protocol/account/settings/accountSettingsStoredContentEnvelope';
import { acceptsManagedResourceDispositions, readManagedResourceDependenciesInTx } from '@/app/machines/managed/managedRead';
import { resolveProjectSourcesAccessInTx } from '@/app/projects/sources/projectSourceService';
import type { SavedSecretBackupRekeyRequiredV1, SavedSecretGrantAutomationScopeInputV1, SharedSavedSecretListInputV1, SharedHostedCredentialListInputV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import type { AccountSettingsUpgradeInputV1 } from '@happier-dev/protocol/account/settings/accountSettingsUpgradeV1';
import { sameQualifiedConnectedAccountRef, type QualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence';
import { retireObsoleteSavedSecretGrantsInTx } from '@/app/deployments/environmentSecretGrantRepository';
import { readDeploymentBindingSavedSecretRevisionsV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import { SavedSecretReferenceCensusV1Schema, SavedSecretPromoteReferenceCensusV1Schema, SavedSecretCatalogMutationsV1Schema, SavedSecretOpaquePresetRewritesV1Schema, SavedSecretPersonalPromotionsV1Schema,
    type SavedSecretReferenceCensusV1, type SavedSecretPromoteReferenceCensusV1, type SavedSecretCatalogMutationsV1,
    type SavedSecretCatalogRevisionsV1, type SavedSecretOpaquePresetRewritesV1, type SavedSecretPersonalPromotionsV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import { deriveSavedSecretImportResourceIdV1, listAccountSettingsSavedSecretReferences,
    rewriteSavedSecretReferenceCatalogsV1,
    type SavedSecretReferenceCatalogsV1 } from '@happier-dev/protocol/account/settings/savedSecretMutationOwner';
import { openMcpServerCatalogContentV1, parseMcpServerCatalogMigrationContentV1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { openAcpCatalogContentV1, listAcpCatalogEnvelopeSavedSecretDiagnosticsV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { readAcpCatalogTransferSourceV2 } from '@happier-dev/protocol/acp/catalog/transferAcpCatalogV2';
import { openProviderConnectionsContentV1, parseProviderConnectionsMigrationContentV1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { openConnectedAccountCatalogContentV1, parseConnectedAccountCatalogMigrationContentV1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { AccountSettingsHistorySavedSecretTransferV1Schema, type AccountSettingsHistorySavedSecretTransferV1 } from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import { ProfileRowMutationV1Schema, type ProfileRowMutationV1, type ProfileRowV1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { type ProfileTransferControlV1 } from '@happier-dev/protocol/profiles/profileTransferV1';
import { listTransferredProfileIdsV1, loadAiLaunchProfileArtifacts, removeTransferredProfileSourcesV1, resolveProfileCatalogAuthorityV1 } from '@happier-dev/protocol/profiles/read';
import type { ArtifactSharingResourceV1 } from '@happier-dev/protocol/artifacts/artifactSharingV1';
import { readLaunchProfileArtifactForReferenceCensusV1 } from '@happier-dev/protocol/launchProfiles/launchProfileArtifactV1';
import { parseSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { RemoteHostCatalogRowMutationV1Schema, isCompleteRetainedRemoteHostCatalogV1, readRetainedRemoteHostCatalogV1, type RemoteHostCatalogRowMutationV1 } from '@happier-dev/protocol/remoteHosts/remoteHostRecordV1';
import { decryptSecretValueWithKeysV1 } from '@happier-dev/protocol/crypto/settingsSecretStringsV1';
import { projectManagedMachinePresetForRecipientV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import { mutateAccountSettingsHistorySnapshotsBatchInTx, recordAccountSettingsSnapshotsForWrite } from '@/app/accountSettings/accountSettingsHistoryRepository';
import { initializeAccountMachineDriveReachInTx } from '@/app/machines/machineDriveReach';
import { rewriteMachinePresetContentInTx } from '@/app/machines/managed/machinePresetService';
import { invalidateManagedMachineInTx, ManagedMachineError, readManagedJsonEqualityOperand } from '@/app/machines/managed/managedRows';
import { readStoredOpaquePresetLaunch, storeOpaquePresetLaunch } from '@/app/machines/managed/managedMachineProjection';
import { readRemoteHostCatalogRowInTx, mutateRemoteHostCatalogRowInTx, validateRemoteHostReferenceCensusInTx } from '@/app/account/remoteHosts/remoteHostRows';
import { NotificationChannelCatalogMutationV1Schema, readLegacyNotificationChannelInventoryV1,
    type NotificationChannelCatalogMutationV1 } from '@happier-dev/protocol/account/settings/notificationChannelRecordV1';
import { readNotificationChannelCatalogInTx, mutateNotificationChannelCatalogInTx, validateNotificationChannelReferenceCensusInTx } from '@/app/account/notifications/channelRows';
import type { Prisma } from "@prisma/client";
import { timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import * as privacyKit from "privacy-kit";
import { writeAccountSettingsInTx } from "@/app/accountSettings/writeAccountSettingsInTx";
import { acquireAccountEncryptionTransitionFenceInTx } from '@/app/encryption/accountEncryptionTransition';
import type { AccountAdmissionIntent } from '@/app/encryption/accountSessionOwnerMetadataFence';
import { readAccountCredentialSourceTeamAdmissionAccountIdsInTx } from '@/app/teams/teamChanges';
import { openPlainAccountSettingsDbValue } from '@/app/encryption/accountSettingsStorage';
import { advanceProfileReferenceGuardInTx, mutateProfileRowsInTx, validateProfileReferenceCensusInTx } from '@/app/account/profiles/profileRows';
import { readProfileTransferControlInTx } from '@/app/account/profiles/profileTransferControl';
import { readArtifactForCallerInTx, projectPlainArtifactSharingResourceV1 } from '@/app/artifacts/artifactAccessService';
import { sessionAccessAuthenticationFromTeamOperation } from '@/app/session/access/sessionAccessAuthentication';
import { projectTeamGroupNameForRecipient } from '@/app/teams/groups/privateLabels';
import { readEncryptionFeatureEnv } from "@/app/features/catalog/readFeatureEnv";
import { isServerFeatureEnabledForHome } from '@/app/features/catalog/serverFeatureGate';
import { readMcpServerCatalogRowInTx, mutateMcpServerCatalogRowInTx } from '@/app/account/mcp/serverRows';
import { readConfiguredAgentCatalogRowInTx, mutateConfiguredAgentCatalogRowInTx, transferConfiguredAgentCatalogSourceInTx } from '@/app/account/agents/configuredAgentRows';
import { readProviderConnectionsRowInTx, mutateProviderConnectionsRowInTx } from '@/app/account/providers/connectionRows';
import { readConnectedAccountCatalogRowInTx, mutateConnectedAccountCatalogRowInTx } from '@/app/account/connectedAccounts/configurationRows';
import { isQualifiedConnectedAccountKeyUnchangedSinceInTx, listQualifiedConnectedAccountCredentialSavedSecretResourceIdsInTx, listQualifiedConnectedAccountRefsHoldingSavedSecretInTx, mutateQualifiedConnectedServiceCredentialInTx, readQualifiedConnectedAccountSourceIdentityInTx } from '@/app/api/routes/connect/qualifiedConnectedAccounts/credentialRepository';
import { recordConnectedServiceAccountProfileChange } from '@/app/api/routes/connect/connectedServicesAccountProfileChange';
import type { SharedSavedSecretPromoteInputV1 as SharedSavedSecretPromoteWireInputV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import type { AccountEncryptionMigrateSavedSecretResourcesDirectiveV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import { readPromptLibraryRowInTx, mutatePromptLibraryRowInTx } from '@/app/account/prompts/promptLibraryRows';
import { acquireAccountChangePublicationLocksInTx, beforeAccountChangePublication, markAccountProjectionChanges, markAccountsChanged } from "@/app/changes/markAccountChanged";
import {
    RESOURCE_RECIPIENT_ACCOUNT_SELECT,
    attachResourceRecipientPqBindingsInTx,
    readResourceRecipientEnvelopeBinding,
    readExplicitResourceRecipientAccountsInTx,
    projectResourceRecipientReadinessV1,
    projectStoredResourceRecipientEnvelopeCensusV1,
    readResourceRecipientEnvelopeRejectionV1,
    readTargetOwnerRecipientEnvelopeRejectionV1,
    resolveSavedSecretAudienceAccountIdsInTx,
    type ResourceRecipientAccountRow,
    type ResourceRecipientEnvelopeRow,
    type ResourceRecipientEnvelopeRejectionV1,
} from "@/app/encryption/savedSecretRecipientEnvelopeCensus";
import { resolveShareSubjectsInTx, type ShareSubject } from "@/app/teams/shareEligibility";
import {
    qualifyTeamOperationAuthenticationInTx,
    qualifyTeamOperationAuthenticationsInTx,
    resolveTeamActorContextInTx,
    resolveTeamActorContextsInTx,
    type TeamOperationAuthenticationContext,
    type TeamActorContext,
} from "@/app/teams/actorContext";
import { resourceGrantArmWheres } from '@/app/teams/resourceGrantAccess';
import { resourceTeamShareScopeV1, type ResourceTeamShareScopeV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { resolveTeamCredentialCapabilities } from "@/app/teams/capabilities";
import {
    ACCOUNT_DISPLAY_PROFILE_SELECT,
    projectAccountDisplayProfileV1,
} from "@/app/account/profile/accountDisplayProfile";
import {
    decodeSensitiveContentFromAtRestStorage,
    encodeSensitiveContentForAtRestStorage,
} from "@/app/encryption/sensitiveContentAtRestStorage";
import { TransactionReplayRequiredError, type Tx } from "@/storage/inTx";
import { log } from "@/utils/logging/log";
import { getActivePrismaRuntime, getDbProviderFromEnv } from '@/storage/prisma';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import {
    readOwedSavedSecretCandidateAccountsInTx,
    readOwedSavedSecretRecipientsInTx,
    readSavedSecretAuthorizedAccountIdsByResourceInTx,
    readSavedSecretAuthorizedAccountIdsInTx,
    readSavedSecretAuthorizedAccountIdPageInTx,
} from './savedSecretRecipientAudience';

type StoredResourceRow = Prisma.SavedSecretResourceGetPayload<{ select: ReturnType<typeof authorizedSavedSecretRowSelect> }>;

type SavedSecretResourceReferenceCaptureInput = Readonly<{
    references: readonly string[];
    savedSecretRevisions: readonly Readonly<{ resourceId: string; expectedRevision: number }>[];
    /** Private Account catalogs may retain personal ids; shared-only catalogs omit this. */
    allowPersonal?: boolean;
}>;

/** The incumbent resource owner makes every catalog's use/access/currentness decision. */
export function validateSavedSecretResourceReferenceCapturesV1(
    resources: readonly SavedSecretCatalogResultV1[], input: SavedSecretResourceReferenceCaptureInput,
): boolean {
    for (const reference of input.references) {
        let parsed: ReturnType<typeof parseSavedSecretRefV1>;
        try {
            parsed = parseSavedSecretRefV1(reference);
        } catch {
            return false;
        }
        if (parsed.kind === 'personal') {
            if (!input.allowPersonal) return false;
            continue;
        }
        const entry = resources.find(resource => 'ref' in resource && resource.ref === formatSharedSavedSecretRefV1(parsed.resourceId));
        const captures = input.savedSecretRevisions.filter(candidate => candidate.resourceId === parsed.resourceId);
        if (!entry || !('ref' in entry) || !entry.capabilities.use || captures.length === 0
            || captures.some(capture => capture.expectedRevision !== entry.revision)) return false;
    }
    return true;
}

export async function validateSavedSecretResourceReferencesInTx(tx: Tx, input: SavedSecretResourceReferenceCaptureInput & Readonly<{
    accountId: string; authentication?: TeamOperationAuthenticationContext;
    /** Account-fenced writers cannot admit a foreign resource after own-only isolation preflight. */
    ownResourcesOnly?: boolean;
}>): Promise<boolean> {
    return validateSavedSecretResourceReferenceSetsInTx(tx, { ...input, captures: [input] });
}

/** Reads the union once, while requiring each referencing record to capture its own revisions. */
export async function validateSavedSecretResourceReferenceSetsInTx(tx: Tx, input: Readonly<{
    accountId: string;
    authentication?: TeamOperationAuthenticationContext;
    ownResourcesOnly?: boolean;
    captures: readonly SavedSecretResourceReferenceCaptureInput[];
}>): Promise<boolean> {
    const resourceIds = new Set<string>();
    for (const capture of input.captures) {
        for (const reference of capture.references) {
            try {
                const parsed = parseSavedSecretRefV1(reference);
                if (parsed.kind === 'shared_resource') resourceIds.add(parsed.resourceId);
                else if (!capture.allowPersonal) return false;
            } catch {
                return false;
            }
        }
    }
    const resources = resourceIds.size > 0
        ? await readSavedSecretResourcesForAccountInTx(tx, input.accountId, input.authentication, [...resourceIds]) : [];
    if (input.ownResourcesOnly && resources.some(resource => resource.relationship !== 'owner')) return false;
    return input.captures.every(capture => validateSavedSecretResourceReferenceCapturesV1(resources, capture));
}

/**
 * The archive state of a Saved Secret's Team-derived grant arms, as one filter
 * every reader applies.
 *
 * An archived Team or Group no longer authorizes anything, so its grant arm is
 * not an effective arm — for the outer row predicate, for the nested arms a
 * retained row is projected from, and for the recipient roster alike. These
 * lived as three byte-divergent expressions and only the roster reader carried
 * them on the nested relations, which is how an archived Group kept both
 * retaining and naming a row whose only other arm the caller failed.
 */
const ACTIVE_SAVED_SECRET_TEAM_GRANT_WHERE = { team: { archivedAt: null } } as const;
const ACTIVE_SAVED_SECRET_GROUP_GRANT_WHERE = {
    teamGroup: { archivedAt: null, team: { archivedAt: null } },
} as const;
// Explicit Group grants admit guests; only Team-wide grants require a principal role.
const ACTIVE_SAVED_SECRET_MEMBERSHIP_WHERE = {
    status: "active", account: { status: "active" },
} as const;
const ACTIVE_SAVED_SECRET_PRINCIPAL_MEMBERSHIP_WHERE = {
    ...ACTIVE_SAVED_SECRET_MEMBERSHIP_WHERE, role: { not: "guest" },
} as const;

/** Rows this Account can currently reach through any one of its four grant arms. */
function authorizedSavedSecretRowWhere(accountId: string, automationOnly = false): Prisma.SavedSecretResourceWhereInput {
    const scope = automationOnly ? { allowTeamAutomations: true } : {};
    return {
        OR: [
            { ownerAccountId: accountId },
            { accountGrants: { some: { accountId, ...scope } } },
            {
                teamGrants: {
                    some: {
                        ...scope,
                        team: {
                            archivedAt: null,
                            memberships: { some: { accountId, ...ACTIVE_SAVED_SECRET_PRINCIPAL_MEMBERSHIP_WHERE } },
                        },
                    },
                },
            },
            {
                groupGrants: {
                    some: {
                        ...scope,
                        teamGroup: {
                            archivedAt: null,
                            team: { archivedAt: null },
                            memberships: {
                                some: {
                                    teamMembership: {
                                        accountId,
                                        ...ACTIVE_SAVED_SECRET_MEMBERSHIP_WHERE,
                                    },
                                },
                            },
                        },
                    },
                },
            },
        ],
    };
}

/**
 * The one row shape both catalog and material reads project, with the caller's
 * own membership rows on each effective arm. Retention, provenance and material
 * disclosure therefore always read the same arms.
 */
function authorizedSavedSecretGrantSelect(accountId: string, automationOnly = false) {
    const scope = automationOnly ? { allowTeamAutomations: true } : {};
    return {
        accountGrants: { where: scope, select: { accountId: true, allowTeamAutomations: true, account: { select: ACCOUNT_DISPLAY_PROFILE_SELECT } } },
        teamGrants: {
            where: { ...ACTIVE_SAVED_SECRET_TEAM_GRANT_WHERE, ...scope },
            select: {
                teamId: true,
                allowTeamAutomations: true,
                team: {
                    select: {
                        id: true,
                        name: true,
                        memberships: {
                            where: { accountId, ...ACTIVE_SAVED_SECRET_PRINCIPAL_MEMBERSHIP_WHERE },
                            select: { accountId: true, role: true },
                        },
                    },
                },
            },
        },
        groupGrants: {
            where: { ...ACTIVE_SAVED_SECRET_GROUP_GRANT_WHERE, ...scope },
            select: {
                teamGroupId: true,
                allowTeamAutomations: true,
                teamGroup: {
                    select: {
                        id: true,
                        teamId: true,
                        name: true,
                        team: { select: { id: true, name: true } },
                        memberships: {
                            where: { teamMembership: { accountId, ...ACTIVE_SAVED_SECRET_MEMBERSHIP_WHERE } },
                            select: { teamMembership: { select: { accountId: true } } },
                        },
                    },
                },
            },
        },
    } as const;
}

function authorizedSavedSecretRowSelect(accountId: string) {
    return {
        id: true, ownerAccountId: true, displayName: true, kind: true,
        encryptionMode: true, revision: true, storedContent: true,
        owner: { select: ACCOUNT_DISPLAY_PROFILE_SELECT },
        ...authorizedSavedSecretGrantSelect(accountId),
        keyEnvelopes: {
            where: { recipientAccountId: accountId },
            select: { encryptedDataKey: true, recipientContentPublicKeyFingerprint: true },
        },
    } as const;
}

/** Use the current ordinary audience decision with the purpose restricted to opted-in grant rows. */
export async function allowSavedSecretAutomationUsesInTx(tx: Tx, input: Readonly<{
    accountId: string;
    resources: readonly Readonly<{ resourceId: string; ownerAccountId: string }>[];
}>): Promise<boolean> {
    const ids = [...new Set(input.resources.map(resource => resource.resourceId))];
    const allowed = new Map<string, string>();
    for (const chunk of portableQueryChunks({ values: ids, bindingsPerValue: 1, fixedBindings: 16 })) {
        const rows = await tx.savedSecretResource.findMany({
            where: { id: { in: [...chunk] }, ...authorizedSavedSecretRowWhere(input.accountId, true) },
            select: { id: true, ownerAccountId: true, ...authorizedSavedSecretGrantSelect(input.accountId, true) },
        });
        const qualified = await retainQualifiedSavedSecretRowsInTx(tx, {
            accountId: input.accountId, rows, authentication: { authenticationAuthority: 'account_automation' },
        });
        for (const row of qualified.rows) allowed.set(row.id, row.ownerAccountId);
    }
    return input.resources.every(resource => allowed.get(resource.resourceId) === resource.ownerAccountId);
}

/**
 * Which of these Teams the caller's exact credential currently qualifies for,
 * returning the already-resolved `TeamActorContext` map so callers never perform
 * a second per-Team lookup in the same transaction.
 */
async function qualifySavedSecretTeamsWithContextsInTx(
    tx: Tx,
    input: Readonly<{
        teamIds: readonly string[];
        actorAccountId: string;
        authentication?: TeamOperationAuthenticationContext;
    }>,
): Promise<Readonly<{
    qualifiedTeamIds: ReadonlySet<string>;
    contexts: ReadonlyMap<string, TeamActorContext>;
}>> {
    const teamIds = [...new Set(input.teamIds)];
    if (teamIds.length === 0) return { qualifiedTeamIds: new Set(), contexts: new Map() };
    if (!await isServerFeatureEnabledForHome('teams', { tx })) return { qualifiedTeamIds: new Set(), contexts: new Map() };
    const contexts = await resolveTeamActorContextsInTx(tx, {
        teamIds,
        actorAccountId: input.actorAccountId,
    });
    if (contexts.size === 0) return { qualifiedTeamIds: new Set(), contexts };
    const qualifications = await qualifyTeamOperationAuthenticationsInTx(tx, {
        ...input.authentication,
        contexts: [...contexts.values()],
    });
    const qualifiedTeamIds = new Set<string>();
    for (const [teamId, result] of qualifications) if (result.ok) qualifiedTeamIds.add(teamId);
    return { qualifiedTeamIds, contexts };
}

/**
 * Which of these Teams the caller's exact credential currently qualifies for.
 *
 * Shared Saved Secrets own no authentication policy: they read the one Team
 * qualification owner, in this transaction, for every Team-derived arm. The
 * batch entry point is used so a catalog page costs one qualification, not one
 * per row.
 */
async function qualifiedSavedSecretTeamIdsInTx(
    tx: Tx,
    input: Readonly<{
        teamIds: readonly string[];
        actorAccountId: string;
        authentication?: TeamOperationAuthenticationContext;
    }>,
): Promise<ReadonlySet<string>> {
    return (await qualifySavedSecretTeamsWithContextsInTx(tx, input)).qualifiedTeamIds;
}

type SavedSecretTeamDerivedRow = Readonly<{
    ownerAccountId: string;
    accountGrants: readonly { accountId: string }[];
    teamGrants: readonly { teamId: string; team: { memberships: readonly { role: string }[] } }[];
    groupGrants: readonly { teamGroup: { teamId: string; memberships: readonly unknown[] } }[];
}>;

/**
 * The Team-derived arms of one row that structurally authorize this Account,
 * before Team qualification: a Team arm needs a current principal membership,
 * a Group arm needs a current Group membership, and an archived Team or Group
 * carries no arm at all because the read never selected it.
 *
 * Retention and provenance both consume this one answer, so a row can never be
 * kept by an arm the projection would then refuse to name — or, worse, named by
 * an arm retention never proved.
 */
function effectiveSavedSecretTeamArms<TRow extends SavedSecretTeamDerivedRow>(row: TRow): Readonly<{
    teamGrants: readonly TRow["teamGrants"][number][];
    groupGrants: readonly TRow["groupGrants"][number][];
}> {
    return {
        teamGrants: row.teamGrants.filter((grant) => grant.team.memberships.some((membership) => {
            const role = TeamRoleV1Schema.safeParse(membership.role);
            return role.success && isTeamPrincipalRoleV1(role.data);
        })),
        groupGrants: row.groupGrants.filter((grant) => grant.teamGroup.memberships.length > 0),
    };
}

/**
 * Drop the rows whose only authorization is a Team or Group arm the caller's
 * current credential does not satisfy, and say which Teams it did satisfy.
 *
 * The owner and direct-Account arms are independent of any Team policy and are
 * never touched. Only the Team-derived arms consume the Lane 03 qualification,
 * so a restricted Team never discloses its granted secrets to a member holding
 * a weaker credential — and never refuses the caller's own resources either.
 *
 * The qualified Team set is returned because the row projection needs the same
 * answer: a row kept by its direct grant must not then name a restricted Team
 * the credential never qualified through. One batch call over the union of
 * every candidate row's Teams answers both questions, so provenance and
 * retention can never disagree.
 */
async function retainQualifiedSavedSecretRowsInTx<TRow extends SavedSecretTeamDerivedRow>(
    tx: Tx,
    input: Readonly<{
        rows: readonly TRow[];
        accountId: string;
        authentication?: TeamOperationAuthenticationContext;
    }>,
): Promise<Readonly<{ rows: readonly TRow[]; qualifiedTeamIds: ReadonlySet<string> }>> {
    const qualifiedTeamIds = await qualifiedSavedSecretTeamIdsInTx(tx, {
        teamIds: input.rows.flatMap(savedSecretRowTeamIds),
        actorAccountId: input.accountId,
        authentication: input.authentication,
    });
    return {
        rows: input.rows.filter((row) => isDirectlyAuthorizedSavedSecretRow(row, input.accountId)
            || savedSecretRowTeamIds(row).some((teamId) => qualifiedTeamIds.has(teamId))),
        qualifiedTeamIds,
    };
}

function isDirectlyAuthorizedSavedSecretRow(row: SavedSecretTeamDerivedRow, accountId: string): boolean {
    return row.ownerAccountId === accountId
        || row.accountGrants.some((grant) => grant.accountId === accountId);
}

function savedSecretRowTeamIds(row: SavedSecretTeamDerivedRow): readonly string[] {
    const arms = effectiveSavedSecretTeamArms(row);
    return [
        ...arms.teamGrants.map((grant) => grant.teamId),
        ...arms.groupGrants.map((grant) => grant.teamGroup.teamId),
    ];
}

/**
 * Compose the existing Home-local collaboration and Team credential decisions.
 * This service owns no role, lifecycle, friendship, membership, or Group rule.
 */
async function isSavedSecretAudienceEligibleInTx(
    tx: Tx,
    input: Readonly<{
        ownerAccountId: string;
        accountIds: readonly string[];
        teamIds: readonly string[];
        groupIds: readonly string[];
        authentication?: TeamOperationAuthenticationContext;
    }>,
): Promise<boolean> {
    const groups: Array<{ id: string; teamId: string }> = [];
    for (const chunk of portableQueryChunks({ values: input.groupIds, bindingsPerValue: 1, fixedBindings: 1 })) {
        groups.push(...await tx.teamGroup.findMany({
            where: { id: { in: [...chunk] } },
            select: { id: true, teamId: true },
        }));
    }
    if (groups.length !== input.groupIds.length) return false;

    const teamIds = [...new Set([...input.teamIds, ...groups.map((group) => group.teamId)])];
    // A Team or Group audience is Team-derived authority, so the writer's exact
    // credential must satisfy that Team's current authentication policy and
    // offer-credential capability before the grant is persisted. Reuse the one
    // resolved TeamActorContext map across qualification, capability, and share
    // eligibility so no Team or membership row is re-queried in this transaction.
    let teamActorContexts: ReadonlyMap<string, TeamActorContext> | undefined;
    if (teamIds.length > 0) {
        const { qualifiedTeamIds, contexts } = await qualifySavedSecretTeamsWithContextsInTx(tx, {
            teamIds,
            actorAccountId: input.ownerAccountId,
            authentication: input.authentication,
        });
        for (const teamId of teamIds) {
            if (!qualifiedTeamIds.has(teamId)) return false;
            const actor = contexts.get(teamId);
            if (!actor || !resolveTeamCredentialCapabilities({
                ...actor,
                teamArchivedAt: actor.team.archivedAt,
            }).offerOwnCredential) return false;
        }
        teamActorContexts = contexts;
    }

    const subjects: ShareSubject[] = [
        ...input.accountIds.map((accountId) => ({ kind: "account" as const, accountId })),
        ...input.teamIds.map((teamId) => ({ kind: "team" as const, teamId })),
        ...groups.map((group) => ({ kind: "group" as const, teamId: group.teamId, groupId: group.id })),
    ];
    if (subjects.length === 0) return true;
    const resolutions = await resolveShareSubjectsInTx(tx, {
        actorAccountId: input.ownerAccountId,
        resourceOwnerAccountId: input.ownerAccountId,
        subjects,
        hasExistingGrant: false,
        actorContexts: teamActorContexts,
    });
    return resolutions.every(({ eligibility }) => eligibility.ok);
}

export async function listAuthorizedAccountIdsForResourcesInTx(
    tx: Tx,
    resourceIds: readonly string[],
): Promise<readonly string[]> {
    return await readSavedSecretAuthorizedAccountIdsInTx(tx, resourceIds);
}

async function listAuthorizedAccountIdsForResourceInTx(tx: Tx, resourceId: string): Promise<readonly string[]> {
    return listAuthorizedAccountIdsForResourcesInTx(tx, [resourceId]);
}

/** Resolve before any Account subset or resource lock; growth uses the existing transaction replay. */
async function acquireSavedSecretPublicationAccountsInTx(tx: Tx, accountId: string,
    read: () => Promise<readonly string[]>, intent: AccountAdmissionIntent = 'content'): Promise<() => Promise<void>> {
    if (getDbProviderFromEnv(process.env, 'postgres') === 'sqlite') {
        // Reserve the single writer before mode/currentness reads. Only row
        // providers need this extra entry census to prevent Account-lock cycles.
        await acquireAccountChangePublicationLocksInTx(tx, [accountId], { intent });
        return async () => {};
    }
    const accountIds = await read();
    await acquireAccountChangePublicationLocksInTx(tx, accountIds, { includeSingleAccount: true, intent });
    const admitted = new Set(accountIds);
    const recheck = async () => {
        if ((await read()).some(accountId => !admitted.has(accountId))) {
            throw new TransactionReplayRequiredError('transaction-account-audience-changed');
        }
    };
    await recheck();
    beforeAccountChangePublication(tx, accountIds, recheck);
    return recheck;
}

/** Binding delivery and rotation share Account-before-Secret publication admission.
 * Hold every publisher through capture validation and grant insertion so a
 * rotation cannot retire a seal before this writer inserts it afterwards. */
export async function acquireSavedSecretReferencePublicationAccountsInTx(tx: Tx, input: Readonly<{
    accountId: string;
    resourceIds: readonly string[];
    publicationAccountIds: readonly string[];
}>): Promise<void> {
    await acquireSavedSecretPublicationAccountsInTx(tx, input.accountId, async () => [
        ...input.publicationAccountIds,
        ...await listAuthorizedAccountIdsForResourcesInTx(tx, input.resourceIds),
    ], 'serializing');
}

type SavedSecretCreationAudience = Pick<CreateSavedSecretResourceInput, 'accountGrants' | 'teamGrants' | 'groupGrants' | 'storedContent'> & Readonly<{
    keyEnvelopes?: readonly Readonly<{ recipientAccountId: string }>[];
}>;

/** Promotion packets and direct creators share the exact grant/publication owner.
 * Paired credential writes include their exclusive Team audience at entry. */
export async function acquireSavedSecretCreationAccountsInTx(tx: Tx, input: Readonly<{
    accountId: string;
    resources: readonly SavedSecretCreationAudience[];
    connectedAccountCredentialMutation?: PromoteSavedSecretResourceInput['connectedAccountCredentialMutation'];
}>): Promise<() => Promise<void>> {
    // Cloud grants share the owner Account fence with ordinary updates. Its
    // change publication advances the Account row within the same transaction.
    const intent = input.connectedAccountCredentialMutation ? 'exclusive'
        : input.resources.some(resource => readHomeCloudConsentRef(resource.storedContent)) ? 'serializing' : 'content';
    return acquireSavedSecretPublicationAccountsInTx(tx, input.accountId, async () => {
        const accountIds = new Set<string>();
        const teamIds = new Set<string>();
        const groupIds = new Set<string>();
        for (const resource of input.resources) {
            for (const id of resource.accountGrants ?? []) accountIds.add(id);
            for (const envelope of resource.keyEnvelopes ?? []) accountIds.add(envelope.recipientAccountId);
            for (const id of resource.teamGrants ?? []) teamIds.add(id);
            for (const id of resource.groupGrants ?? []) groupIds.add(id);
        }
        const audiences: string[] = [input.accountId];
        if (input.resources.length > 0) {
            audiences.push(...await resolveSavedSecretAudienceAccountIdsInTx(tx, {
                ownerAccountId: input.accountId,
                accountIds: [...accountIds],
                teamIds: [...teamIds],
                groupIds: [...groupIds],
            }));
        }
        if (input.connectedAccountCredentialMutation) {
            audiences.push(...await readAccountCredentialSourceTeamAdmissionAccountIdsInTx(tx, input));
        }
        return [...new Set(audiences)];
    }, intent);
}

async function markResourceChangedForAccounts(
    tx: Tx,
    resourceId: string,
    revision: number,
    accountIds: readonly string[],
    options?: Readonly<{ dropEnvironmentGrants: boolean }>,
): Promise<void> {
    await retireObsoleteSavedSecretGrantsInTx(tx, { resourceId, revision,
        dropEnvironmentGrants: options?.dropEnvironmentGrants ?? false });
    await markAccountsChanged(tx, {
        accountIds,
        kind: "savedSecretResource",
        entityId: resourceId,
    });
}

/** Binding lifecycle changes publish only the existing resource identity to its grant audience. */
export async function publishSavedSecretUsageChangesInTx(tx: Tx, resourceIds: readonly string[]): Promise<void> {
    const uniqueResourceIds = [...new Set(resourceIds)];
    if (uniqueResourceIds.length === 0) return;
    const audiencesByResource = await readSavedSecretAuthorizedAccountIdsByResourceInTx(tx, uniqueResourceIds);
    for (const resourceId of uniqueResourceIds) {
        await markAccountsChanged(tx, {
            accountIds: audiencesByResource.get(resourceId) ?? [],
            kind: 'savedSecretResource',
            entityId: resourceId,
        });
    }
}

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy;
}

function hasSameStringSet(left: readonly string[], right: readonly string[]): boolean {
    if (left.length !== right.length) return false;
    const rightSet = new Set(right);
    return rightSet.size === right.length && left.every((value) => rightSet.has(value));
}

type SavedSecretRecipientEnvelopeInput = Readonly<{
    recipientAccountId: string;
    encryptedDataKey: Uint8Array;
    recipientContentPublicKeyFingerprint: string;
}>;

type SavedSecretRecipientEnvelopeRejection = ResourceRecipientEnvelopeRejectionV1;

/**
 * One answer to "is this submitted envelope material current, verified and
 * well-formed for its recipient".
 *
 * Creation, grant replacement, mode conversion and envelope repair all admit
 * recipient material on exactly these terms; they used to write the same three
 * checks separately, so a change to key readiness had to be made in every copy.
 * Who may hold an envelope at all genuinely differs per operation and stays
 * with the caller, as does the error vocabulary each one publishes.
 */
function readSavedSecretRecipientEnvelopeRejection(
    envelopes: readonly SavedSecretRecipientEnvelopeInput[],
    recipientsById: ReadonlyMap<string, ResourceRecipientAccountRow>,
): SavedSecretRecipientEnvelopeRejection | null {
    return readResourceRecipientEnvelopeRejectionV1({
        envelopes: envelopes.map((envelope) => ({
            accountId: envelope.recipientAccountId,
            encryptedDataKey: envelope.encryptedDataKey,
            recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
        })),
        recipientsById,
    });
}

/** The one idempotent recipient-envelope write, shared by every admitting owner. */
async function upsertSavedSecretResourceKeyEnvelopesInTx(
    tx: Tx,
    resourceId: string,
    envelopes: readonly SavedSecretRecipientEnvelopeInput[],
): Promise<void> {
    if (envelopes.length === 0) return;
    if (envelopes.length === 1) {
        const envelope = envelopes[0]!;
        await tx.savedSecretResourceKeyEnvelope.upsert({
            where: {
                resourceId_recipientAccountId: {
                    resourceId,
                    recipientAccountId: envelope.recipientAccountId,
                },
            },
            create: {
                resourceId,
                recipientAccountId: envelope.recipientAccountId,
                encryptedDataKey: copyBytes(envelope.encryptedDataKey),
                recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
            },
            update: {
                encryptedDataKey: copyBytes(envelope.encryptedDataKey),
                recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
            },
        });
        return;
    }
    const byRecipient = new Map<string, SavedSecretRecipientEnvelopeInput>();
    for (const envelope of envelopes) byRecipient.set(envelope.recipientAccountId, envelope);
    const recipientIds = [...byRecipient.keys()];
    const existingByRecipient = new Map<string, { encryptedDataKey: Uint8Array; recipientContentPublicKeyFingerprint: string }>();
    for (const chunk of portableQueryChunks({ values: recipientIds, bindingsPerValue: 1, fixedBindings: 2 })) {
        const rows = await tx.savedSecretResourceKeyEnvelope.findMany({
            where: { resourceId, recipientAccountId: { in: [...chunk] } },
            select: { recipientAccountId: true, encryptedDataKey: true, recipientContentPublicKeyFingerprint: true },
        });
        for (const row of rows) existingByRecipient.set(row.recipientAccountId, row);
    }
    const toCreate: Array<{
        resourceId: string;
        recipientAccountId: string;
        encryptedDataKey: Uint8Array<ArrayBuffer>;
        recipientContentPublicKeyFingerprint: string;
    }> = [];
    const toUpdate: SavedSecretRecipientEnvelopeInput[] = [];
    for (const envelope of byRecipient.values()) {
        const current = existingByRecipient.get(envelope.recipientAccountId);
        if (!current) {
            toCreate.push({
                resourceId,
                recipientAccountId: envelope.recipientAccountId,
                encryptedDataKey: copyBytes(envelope.encryptedDataKey),
                recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
            });
            continue;
        }
        const unchanged = current.recipientContentPublicKeyFingerprint === envelope.recipientContentPublicKeyFingerprint
            && current.encryptedDataKey.byteLength === envelope.encryptedDataKey.byteLength
            && timingSafeEqual(current.encryptedDataKey, envelope.encryptedDataKey);
        if (!unchanged) toUpdate.push(envelope);
    }
    for (const chunk of portableQueryChunks({ values: toCreate, bindingsPerValue: 4, fixedBindings: 0 })) {
        await tx.savedSecretResourceKeyEnvelope.createMany({ data: [...chunk] });
    }
    for (const envelope of toUpdate) {
        await tx.savedSecretResourceKeyEnvelope.update({
            where: {
                resourceId_recipientAccountId: {
                    resourceId,
                    recipientAccountId: envelope.recipientAccountId,
                },
            },
            data: {
                encryptedDataKey: copyBytes(envelope.encryptedDataKey),
                recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
            },
        });
    }
}

const SAVED_SECRET_RECIPIENT_ACCOUNT_SELECT = RESOURCE_RECIPIENT_ACCOUNT_SELECT;

export type SavedSecretResourceServiceError =
    | "terms_acceptance_required"
    | "invalid_resource"
    | "resource_not_found"
    | "forbidden"
    | "resource_changed"
    | "recipient_changed"
    | "recipient_key_unavailable"
    | "invalid_cursor"
    | "recipient_mode_unsupported"
    | "settings_conflict"
    | "settings_invalid"
    | "references_conflict"
    | "references_invalid"
    | "resource_in_use"
    | "account_mode_mismatch"
    | "team_authentication_required"
    | "team_authentication_unavailable";

export type SavedSecretResourceServiceResult<T, Error extends SavedSecretResourceServiceError = SavedSecretResourceServiceError> =
    | Readonly<{ ok: true; value: T }>
    | Readonly<{ ok: false; error: Error }>;

export type SavedSecretResourceDeleteResult =
    | SavedSecretResourceServiceResult<{ resourceId: string }>
    | Readonly<{ ok: false; error: "managed_resources_review_required"; resources: readonly ManagedResourceDependencyV1[] }>;

/**
 * A typed business rejection discovered after promotion has already written rows.
 * It must escape the transaction callback so Prisma rolls every preceding write
 * back; the HTTP owner catches it only after `inTx` has completed that rollback.
 */
export class SavedSecretResourceTransactionAbort extends Error {
    readonly error: SavedSecretResourceServiceError;

    constructor(error: SavedSecretResourceServiceError) {
        super(`Saved Secret resource transaction aborted: ${error}`);
        this.name = "SavedSecretResourceTransactionAbort";
        this.error = error;
    }
}

/**
 * What the record holds, without the readable copy an encrypted key may have for this Home. Everything that goes to a
 * device reads this. Only `readHomeCopy` gives the copy to a start.
 */
function readStoredContent(resourceId: string, value: string): SavedSecretResourceStoredContentV1 | null {
    const content = readStoredContentWithHomeCopy(resourceId, value);
    if (content?.t !== 'encrypted' || !content.homeCopy) return content;
    const { homeCopy, ...encrypted } = content;
    return encrypted;
}

/** The key as its owner allowed this Home to read it. For a scheduled or Cloud start of that owner, and nothing else. */
function readHomeCopy(row: Readonly<{ id: string; encryptionMode: string; storedContent: string }>) {
    const content = row.encryptionMode === 'e2ee' ? readStoredContentWithHomeCopy(row.id, row.storedContent) : null;
    return content?.t === 'encrypted' ? content.homeCopy : undefined;
}

function readStoredContentWithHomeCopy(resourceId: string, value: string): SavedSecretResourceStoredContentV1 | null {
    try {
        return decodeSensitiveContentFromAtRestStorage({
            keyPath: ["storage", "saved_secret_resource", resourceId, "v1"],
            value,
            contentSchema: createStoredReadSchema(SavedSecretResourceStoredContentV1Schema),
        });
    } catch {
        return null;
    }
}

function storeContent(resourceId: string, content: SavedSecretResourceStoredContentV1): string {
    return encodeSensitiveContentForAtRestStorage({
        // A copy this Home can read is sealed at rest like a plain secret.
        contentMode: content.t === "plain" || content.homeCopy ? "plain" : "e2ee",
        keyPath: ["storage", "saved_secret_resource", resourceId, "v1"],
        content,
        contentSchema: SavedSecretResourceStoredContentV1Schema,
    });
}

function readSavedSecretMetadata(row: Pick<StoredResourceRow, 'id' | 'storedContent' | 'encryptionMode' | 'kind'>) {
    const stored = readStoredContent(row.id, row.storedContent);
    const encryptionMode = row.encryptionMode === 'plain' && stored?.t === 'plain' ? 'plain'
        : row.encryptionMode === 'e2ee' && stored?.t === 'encrypted' ? 'e2ee' : null;
    const kind = row.kind === 'apiKey' || row.kind === 'token' || row.kind === 'password' || row.kind === 'other' ? row.kind : null;
    if (!stored || !encryptionMode || !kind) return null;
    const storage = stored.storage ?? (stored.t === 'plain' ? describeSavedSecretResourceContentV1(stored.v) : undefined);
    return { stored, encryptionMode, kind, storage };
}

function projectCorruptRow(
    row: StoredResourceRow,
    accountId: string,
): SavedSecretCatalogCorruptEntryV1 {
    return row.ownerAccountId === accountId
        ? {
            materialStatus: "resource_corrupt",
            relationship: "owner",
            repair: {
                kind: "delete_resource",
                resourceId: row.id,
                expectedRevision: row.revision,
            },
        }
        : {
            materialStatus: "resource_corrupt",
            relationship: "recipient",
            repair: null,
        };
}

async function readSavedSecretProfileSupporterDecisionInTx(
    tx: Tx,
    rows: readonly StoredResourceRow[],
): Promise<boolean> {
    return rows.some((row) => row.owner.supporterRing === true
        || row.accountGrants.some((grant) => grant.account.supporterRing === true))
        && await isServerFeatureEnabledForHome("supporter", { tx });
}

/**
 * `qualifiedTeamIds` is the set the retention pass established for this caller
 * in this transaction. Recipient provenance names only the arms that actually
 * admitted the caller, so a resource kept by a direct grant never discloses the
 * identity of a restricted Team whose policy the caller failed. Owner `audience`
 * is the roster the owner wrote and is unaffected.
 */
function projectRow(
    row: StoredResourceRow,
    accountId: string,
    encryptedMaterialStatus: EncryptedSavedSecretMaterialStatus,
    qualifiedTeamIds: ReadonlySet<string>,
    supporterEnabled: boolean,
    includeHostedWorkerConsents = false,
    canReveal = encryptedMaterialStatus === "ready",
): SavedSecretCatalogResultV1 | null {
    const isOwner = row.ownerAccountId === accountId;
    const hasDirect = row.accountGrants.some((grant) => grant.accountId === accountId);
    const effective = effectiveSavedSecretTeamArms(row);
    const matchingTeams = effective.teamGrants.filter((grant) => qualifiedTeamIds.has(grant.teamId));
    const matchingGroups = effective.groupGrants.filter((grant) => qualifiedTeamIds.has(grant.teamGroup.teamId));
    const hasGrant = isOwner || hasDirect || matchingTeams.length > 0 || matchingGroups.length > 0;
    if (!hasGrant) return null;
    let ref: string;
    try {
        ref = formatSharedSavedSecretRefV1(row.id);
    } catch {
        return projectCorruptRow(row, accountId);
    }
    const metadata = readSavedSecretMetadata(row);
    if (!metadata) {
        return projectCorruptRow(row, accountId);
    }
    const { kind: metadataKind } = metadata;
    const materialStatus = row.encryptionMode === "e2ee"
        ? encryptedMaterialStatus
        : "ready";
    const projected = SavedSecretCatalogEntryV1Schema.safeParse({
        ref,
        source: "shared_resource",
        relationship: isOwner ? "owner" : "recipient",
        name: row.displayName.trim().length > 0 ? row.displayName : null,
        kind: metadataKind,
        ...(metadata.storage ? { storage: metadata.storage } : {}),
        ...(includeHostedWorkerConsents && isOwner && metadata.stored.t === 'plain'
            && (metadata.stored.v.v === 1 || metadata.stored.v.v === 3)
            && metadata.stored.v.hostedWorkerConsents ? { hostedWorkerConsents: metadata.stored.v.hostedWorkerConsents } : {}),
        encryptionMode: row.encryptionMode === "plain" || row.encryptionMode === "e2ee"
            ? row.encryptionMode
            : null,
        owner: {
            kind: "account",
            accountId: row.owner.id,
            ...projectAccountDisplayProfileV1(row.owner, supporterEnabled),
        },
        accessSources: isOwner ? [] : [
            ...(hasDirect ? [{ kind: "account" as const }] : []),
            ...matchingTeams.map((grant) => ({
                kind: "team" as const,
                teamId: grant.team.id,
                name: grant.team.name,
            })),
            ...matchingGroups.map((grant) => ({
                kind: "group" as const,
                teamId: grant.teamGroup.team.id,
                teamName: grant.teamGroup.team.name,
                groupId: grant.teamGroup.id,
                name: projectTeamGroupNameForRecipient({ serialized: grant.teamGroup.name, recipientAccountId: accountId }),
            })),
        ],
        audience: isOwner ? {
            accounts: row.accountGrants.map((grant) => ({
                kind: "account" as const,
                accountId: grant.account.id,
                ...projectAccountDisplayProfileV1(grant.account, supporterEnabled),
            })),
            teams: row.teamGrants.map((grant) => ({ kind: "team" as const, teamId: grant.team.id, name: grant.team.name })),
            groups: row.groupGrants.map((grant) => ({
                kind: "group" as const,
                teamId: grant.teamGroup.team.id,
                teamName: grant.teamGroup.team.name,
                groupId: grant.teamGroup.id,
                name: projectTeamGroupNameForRecipient({ serialized: grant.teamGroup.name, recipientAccountId: accountId }),
            })),
        } : null,
        ownerAccountId: row.ownerAccountId,
        revision: row.revision,
        materialStatus,
        capabilities: {
            use: materialStatus === "ready",
            reveal: row.encryptionMode === "plain" || canReveal,
            rename: isOwner,
            rotate: isOwner,
            manageAccess: isOwner,
            delete: isOwner,
        },
    });
    return projected.success ? projected.data : projectCorruptRow(row, accountId);
}

/** Selected-Team discovery reads grant identities, never material or recipient keys.
 * Ownership/direct access can admit a scoped resource, but cannot invent its
 * selected-Team audience. Group administration alone never supplies Group use.
 */
async function readSavedSecretScopedResourceIdsInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; sharedWithTeamId: string; authentication?: TeamOperationAuthenticationContext;
    admittedTeamActor?: TeamActorContext;
}>) {
    if (!await isServerFeatureEnabledForHome('teams', { tx })) return { ok: false as const, error: 'forbidden' as const };
    const actor = input.admittedTeamActor ?? await resolveTeamActorContextInTx(tx, { actorAccountId: input.actorAccountId, teamId: input.sharedWithTeamId });
    if (!actor?.capabilities.viewTeam) return { ok: false as const, error: 'forbidden' as const };
    const qualified = await qualifyTeamOperationAuthenticationInTx(tx, { context: actor, ...input.authentication });
    if (!qualified.ok) return qualified;
    const arms = resourceGrantArmWheres(input.actorAccountId, input.sharedWithTeamId);
    const independent = { OR: [{ ownerAccountId: input.actorAccountId },
        { accountGrants: { some: arms.account } }] };
    const [teams, groups] = await Promise.all([
        tx.savedSecretTeamGrant.findMany({ where: { teamId: input.sharedWithTeamId,
            OR: [arms.team, { resource: independent }] }, select: { resourceId: true } }),
        tx.savedSecretGroupGrant.findMany({ where: {
            teamGroup: { teamId: input.sharedWithTeamId, ...ACTIVE_SAVED_SECRET_GROUP_GRANT_WHERE.teamGroup },
            OR: [arms.group, { resource: independent }] }, select: { resourceId: true } }),
    ]);
    const teamIds = new Set(teams.map(row => row.resourceId)), groupIds = new Set(groups.map(row => row.resourceId));
    const resourceIds = [...new Set([...teamIds, ...groupIds])].sort();
    const shareScopes = new Map(resourceIds.map(id => [id,
        resourceTeamShareScopeV1({ team: teamIds.has(id), group: groupIds.has(id) })!]));
    return { ok: true as const, resourceIds, shareScopes,
        mayManageAutomationScopes: resolveTeamCredentialCapabilities({ ...actor, teamArchivedAt: actor.team.archivedAt }).manageCredentials };
}

/** Count and page consume the same viewer-qualified Team grant selection. */
export async function countSavedSecretResourcesInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; sharedWithTeamId: string; authentication?: TeamOperationAuthenticationContext;
    admittedTeamActor?: TeamActorContext;
}>) {
    const scoped = await readSavedSecretScopedResourceIdsInTx(tx, input);
    return scoped.ok ? { ok: true as const, count: scoped.resourceIds.length } : scoped;
}

/** Existing catalog Action with optional owner keyset paging and Team scope. */
export async function listSavedSecretResourcePageForAccountInTx(tx: Tx, input: SharedSavedSecretListInputV1 & Readonly<{
    actorAccountId: string; authentication?: TeamOperationAuthenticationContext;
}>) {
    const automationScopesResourceId = input.automationScopesResourceId;
    if (input.sharedWithTeamId === undefined && input.cursor === undefined && input.limit === undefined
        && !input.includeHostedWorkerConsents && automationScopesResourceId === undefined) {
        return { ok: true as const, value: { resources: [...await listSavedSecretResourcesForAccountInTx(tx, input.actorAccountId, input.authentication)] } };
    }
    let rows: readonly StoredResourceRow[];
    let qualifiedTeamIds: ReadonlySet<string>;
    let catalogScope: Readonly<{
        teamId: string; shareScopes: ReadonlyMap<string, ResourceTeamShareScopeV1>; mayManageAutomationScopes: boolean;
    }> | undefined;
    let nextCursor: string | null;
    if (input.sharedWithTeamId !== undefined) {
        const scope = await readSavedSecretScopedResourceIdsInTx(tx, { ...input, sharedWithTeamId: input.sharedWithTeamId });
        if (!scope.ok) return scope;
        catalogScope = { teamId: input.sharedWithTeamId, shareScopes: scope.shareScopes,
            mayManageAutomationScopes: scope.mayManageAutomationScopes };
        const resourceIds = automationScopesResourceId === undefined ? scope.resourceIds
            : scope.resourceIds.filter(id => id === automationScopesResourceId);
        const remaining = input.cursor === undefined ? resourceIds : resourceIds.filter(id => id > input.cursor!);
        const selected = input.limit === undefined ? remaining : remaining.slice(0, input.limit);
        const selectedRows: StoredResourceRow[] = [];
        for (const ids of portableQueryChunks({ values: selected, bindingsPerValue: 1, fixedBindings: 5 })) {
            selectedRows.push(...await tx.savedSecretResource.findMany({ where: { id: { in: [...ids] } },
                select: authorizedSavedSecretRowSelect(input.actorAccountId), orderBy: { id: 'asc' } }));
        }
        rows = selectedRows;
        qualifiedTeamIds = new Set([catalogScope.teamId]);
        nextCursor = selected.length < remaining.length ? selected.at(-1) ?? null : null;
    } else {
        // Carry candidate admission into metadata projection in this request's snapshot.
        // Filtered batches continue after their last read row, preserving keyset order.
        const wanted = input.limit === undefined ? undefined : input.limit + 1;
        const qualified: StoredResourceRow[] = [];
        const teams = new Set<string>();
        let after = input.cursor;
        for (;;) {
            const take = wanted === undefined ? undefined : wanted - qualified.length;
            const candidates = await tx.savedSecretResource.findMany({
                where: { ...authorizedSavedSecretRowWhere(input.actorAccountId),
                    ...(after === undefined && automationScopesResourceId === undefined
                        ? {} : { id: { equals: automationScopesResourceId, gt: after } }) },
                select: authorizedSavedSecretRowSelect(input.actorAccountId), orderBy: { id: 'asc' },
                ...(take === undefined ? {} : { take }),
            });
            const admitted = await retainQualifiedSavedSecretRowsInTx(tx, { rows: candidates, accountId: input.actorAccountId, authentication: input.authentication });
            qualified.push(...admitted.rows);
            for (const teamId of admitted.qualifiedTeamIds) teams.add(teamId);
            if (take === undefined || candidates.length < take || qualified.length === wanted) break;
            after = candidates.at(-1)!.id;
        }
        rows = input.limit === undefined ? qualified : qualified.slice(0, input.limit);
        qualifiedTeamIds = teams;
        nextCursor = rows.length < qualified.length ? rows.at(-1)?.id ?? null : null;
    }
    const account = rows.length > 0 ? await tx.account.findUnique({
        where: { id: input.actorAccountId },
        select: { publicKey: true, encryptionMode: true, contentPublicKey: true, contentPublicKeySig: true },
    }) : null;
    const projectEnvelope = await captureSavedSecretRecipientCurrentnessInTx(tx, input.actorAccountId, account, rows);
    const supporterEnabled = await readSavedSecretProfileSupporterDecisionInTx(tx, rows);
    const resources = rows.flatMap(row => {
        const envelope = row.keyEnvelopes?.[0] ?? null;
        const { status } = projectEnvelope(envelope);
        const canReveal = status === "ready" || projectEnvelope(envelope, "ordinary_read").status === "ready";
        const entry = projectRow(row, input.actorAccountId, status, qualifiedTeamIds, supporterEnabled,
            input.includeHostedWorkerConsents, canReveal);
        if (!entry) return [];
        const sharedWithTeamScope = catalogScope?.shareScopes.get(row.id);
        const ownsGrant = input.actorAccountId === row.ownerAccountId;
        const managedTeamId = catalogScope?.mayManageAutomationScopes ? catalogScope.teamId : null;
        const automationScopes = row.id === automationScopesResourceId && 'ref' in entry && (ownsGrant || managedTeamId !== null)
            ? [
                ...(ownsGrant ? row.accountGrants.map(grant => ({
                    grant: { kind: 'account' as const, accountId: grant.accountId }, allowed: grant.allowTeamAutomations,
                })) : []),
                ...row.teamGrants.filter(grant => ownsGrant || grant.teamId === managedTeamId).map(grant => ({
                    grant: { kind: 'team' as const, teamId: grant.teamId }, allowed: grant.allowTeamAutomations,
                })),
                ...row.groupGrants.filter(grant => ownsGrant || grant.teamGroup.teamId === managedTeamId).map(grant => ({
                    grant: { kind: 'group' as const, teamId: grant.teamGroup.teamId, groupId: grant.teamGroupId },
                    allowed: grant.allowTeamAutomations,
                })),
            ] : undefined;
        return [{
            ...entry,
            ...(sharedWithTeamScope === undefined ? {} : { sharedWithTeamScope }),
            ...(automationScopes === undefined ? {} : { automationScopes }),
        }];
    });
    return { ok: true as const, value: { resources, nextCursor } };
}

/** Value-free chooser; the same requester/Team qualifier owns discovery and acquisition. */
export async function listHostedCredentialResourcesInTx(tx: Tx, input: Extract<SharedHostedCredentialListInputV1, { ref: unknown }> & Readonly<{
    requesterAccountId: string; authentication?: TeamOperationAuthenticationContext;
}>) {
    if (input.purpose === 'cloud_session') {
        const lookup = { ownerAccountId: input.requesterAccountId, ref: input.ref };
        const { selections, ambiguous, selection } = await readOwnedHomeCloudCredentialOptionsInTx(tx, lookup);
        const ready = selection && await isHomeCloudCredentialCopyCurrentInTx(tx, lookup, selection.copyRevision);
        return {
            resources: selections.map(({ resourceId, revision, displayName }) => ({
                resourceId, revision, displayName, source: 'qualified_connected_account' as const,
            })),
            ...(ambiguous ? { cloudSelection: 'ambiguous' as const } : ready ? { cloudSelection: 'ready' as const } : {}),
        };
    }
    const candidates = await tx.savedSecretResource.findMany({
        where: authorizedSavedSecretRowWhere(input.requesterAccountId),
        select: authorizedSavedSecretRowSelect(input.requesterAccountId),
        orderBy: { id: 'asc' },
    });
    const qualified = await retainQualifiedSavedSecretRowsInTx(tx, {
        rows: candidates, accountId: input.requesterAccountId, authentication: input.authentication,
    });
    return { resources: qualified.rows.flatMap(row => {
        if (row.encryptionMode !== 'plain') return [];
        const content = readStoredContent(row.id, row.storedContent);
        if (content?.t !== 'plain' || (content.v.v !== 1 && content.v.v !== 3)
            || !content.v.hostedWorkerConsents?.some(consent => consent.service === 'always_on' && consent.purpose === input.purpose)) return [];
        if (content.v.v === 3 && !sameQualifiedConnectedAccountRef(content.v.source.ref, input.ref)) return [];
        return [{ resourceId: row.id, revision: row.revision, displayName: row.displayName,
            source: content.v.v === 1 ? 'standalone' as const : 'qualified_connected_account' as const }];
    }) };
}

/** Open the Home-managed material referenced by an already admitted Cloud credential. */
export async function readOwnedHomeCloudCredentialSecretValuesInTx(tx: Tx, input: Readonly<{
    ownerAccountId: string;
    references: readonly string[];
}>): Promise<ReadonlyMap<string, string>> {
    const ids = [...new Set(input.references.flatMap(reference => {
        const parsed = parseSavedSecretRefV1(reference);
        return parsed?.kind === 'shared_resource' ? [parsed.resourceId] : [];
    }))];
    const values = new Map<string, string>();
    for (const resourceIds of portableQueryChunks({ values: ids, bindingsPerValue: 1, fixedBindings: 3 })) {
        const rows = await tx.savedSecretResource.findMany({
            where: { id: { in: [...resourceIds] }, ownerAccountId: input.ownerAccountId, encryptionMode: 'plain' },
            select: { id: true, storedContent: true },
        });
        for (const row of rows) {
            const content = readStoredContent(row.id, row.storedContent);
            if (content?.t === 'plain' && content.v.v === 1) {
                values.set(formatSharedSavedSecretRefV1(row.id), content.v.value);
            }
        }
    }
    return values;
}

function readHomeCloudConsentRef(content: SavedSecretResourceStoredContentV1 | null | undefined) {
    return content?.t === 'plain' && content.v.v === 3 && content.v.hostedWorkerConsents.some(isHomeCloudSessionConsent)
        ? content.v.source.ref : null;
}

function readHomeCloudCredentialCopy(content: SavedSecretResourceStoredContentV1 | null | undefined) {
    return content?.t === 'plain' && content.v.v === 3 ? content.v.cloudSessionCredential : undefined;
}

function redactHomeCloudCredentialCopy(content: SavedSecretResourceStoredContentV1 | null): SavedSecretResourceStoredContentV1 | null {
    if (content?.t !== 'plain' || content.v.v !== 3 || !content.v.cloudSessionCredential) return content;
    const { cloudSessionCredential, ...value } = content.v;
    return { ...content, v: value };
}

function removeHomeCloudCredentialConsent(content: SavedSecretResourceStoredContentV1 | null) {
    if (content?.t !== 'plain' || content.v.v !== 3) return null;
    const { cloudSessionCredential, ...value } = content.v;
    return { ...content, v: { ...value, hostedWorkerConsents: value.hostedWorkerConsents.filter(grant => !isHomeCloudSessionConsent(grant)) } };
}

async function readHomeCloudCredentialCopyBasisInTx(tx: Tx, input: OwnedHomeCloudCredentialLookup) {
    const current = await readQualifiedConnectedAccountSourceIdentityInTx(tx, { accountId: input.ownerAccountId, ref: input.ref });
    return current?.credentialKind === 'token' ? current.credentialRevision : null;
}

async function isHomeCloudCredentialCopyCurrentInTx(tx: Tx, input: OwnedHomeCloudCredentialLookup, copyRevision: string | undefined) {
    return copyRevision !== undefined && copyRevision === await readHomeCloudCredentialCopyBasisInTx(tx, input);
}

/**
 * The mark comes from the entry the Home already holds and ends with its name, so an edit can neither add nor revive it.
 * An entry that was encrypted meanwhile loses it too: the Home can't tell whether the person renamed it.
 */
function keepCloudSessionEntryMark(content: SavedSecretResourceStoredContentV1, previous: SavedSecretResourceStoredContentV1 | null) {
    if (content.t !== 'plain' || content.v.v !== 3) return content;
    const { createdForCloudSession, ...value } = content.v;
    const kept = previous?.t === 'plain' && previous.v.v === 3 && previous.v.createdForCloudSession && previous.v.name === value.name;
    return { ...content, v: { ...value, ...(kept ? { createdForCloudSession: true as const } : {}) } };
}

/**
 * The entry Happier made for a Cloud Session Allow goes with that Allow. It stays while it carries another permission,
 * is shared, or a computer or an Environment still names it.
 */
async function deleteSpentCloudSessionEntryInTx(tx: Tx, input: Readonly<{
    resourceId: string; ownerAccountId: string; revision: number; content: SavedSecretResourceStoredContentV1;
}>): Promise<boolean> {
    const { content, resourceId } = input;
    if (content.t !== 'plain' || content.v.v !== 3 || !content.v.createdForCloudSession || content.v.hostedWorkerConsents.length > 0) return false;
    if ((await readManagedResourceDependenciesInTx(tx, { kind: 'saved-secret', resourceId })).length > 0
        || (await readDeploymentSavedSecretReferenceStatesInTx(tx, [resourceId])).get(resourceId) !== 'unreferenced') return false;
    const deleted = await tx.savedSecretResource.deleteMany({ where: {
        id: resourceId, ownerAccountId: input.ownerAccountId, revision: input.revision,
        accountGrants: { none: {} }, teamGrants: { none: {} }, groupGrants: { none: {} }, machineSecretGrants: { none: {} },
    } });
    return deleted.count === 1;
}

/** Credential or Account custody changed under the existing Account write fence. */
export async function withdrawHomeCloudCredentialCopiesInTx(tx: Tx, input: Readonly<{
    ownerAccountId: string;
    ref?: QualifiedConnectedAccountRef;
    heldSecretResourceId?: string;
    /** The connection itself is gone: its Allow ends on a plain Account too, where no key copy exists. */
    connectionRemoved?: true;
}>): Promise<void> {
    const rows = await tx.savedSecretResource.findMany({
        where: {
            ownerAccountId: input.ownerAccountId, encryptionMode: 'plain', kind: 'token',
            ...(input.heldSecretResourceId ? { id: { not: input.heldSecretResourceId } } : {}),
        },
        select: { id: true, revision: true, storedContent: true },
    });
    const copies = rows.flatMap(row => {
        const content = readStoredContent(row.id, row.storedContent);
        const ref = readHomeCloudConsentRef(content);
        if (!ref || (input.ref && !sameQualifiedConnectedAccountRef(input.ref, ref))) return [];
        if (!input.connectionRemoved && !readHomeCloudCredentialCopy(content)) return [];
        const withdrawn = removeHomeCloudCredentialConsent(content);
        return withdrawn ? [{ row, ref, withdrawn }] : [];
    });
    if (copies.length === 0) return;
    const holders = input.heldSecretResourceId
        ? await listQualifiedConnectedAccountRefsHoldingSavedSecretInTx(tx, input.ownerAccountId, input.heldSecretResourceId)
        : undefined;
    for (const { row, ref, withdrawn } of copies) {
        if (holders && !holders.some(holder => sameQualifiedConnectedAccountRef(holder, ref))) continue;
        const revision = row.revision + 1;
        if (!await deleteSpentCloudSessionEntryInTx(tx, { resourceId: row.id, ownerAccountId: input.ownerAccountId,
            revision: row.revision, content: withdrawn })) {
            await tx.savedSecretResource.update({
                where: { id: row.id, revision: row.revision },
                data: { revision, storedContent: storeContent(row.id, withdrawn) },
            });
        }
        await markResourceChangedForAccounts(tx, row.id, revision, [input.ownerAccountId], { dropEnvironmentGrants: true });
    }
}

/** The person's own Saved Secrets that only link this Connected Account. An encrypted person's links are plain, because a Home uses them. */
export async function listSavedSecretIdsLinkingConnectedAccountInTx(tx: Tx, input: Readonly<{
    ownerAccountId: string; ref: QualifiedConnectedAccountRef;
}>): Promise<string[]> {
    const rows = await tx.savedSecretResource.findMany({
        where: { ownerAccountId: input.ownerAccountId, encryptionMode: 'plain' }, select: { id: true, storedContent: true },
    });
    return rows.flatMap(({ id, storedContent }) => {
        const content = readStoredContent(id, storedContent);
        return content?.t === 'plain' && content.v.v === 3 && sameQualifiedConnectedAccountRef(content.v.source.ref, input.ref) ? [id] : [];
    });
}

type OwnedHomeCloudCredentialLookup = Readonly<{
    ownerAccountId: string;
    ref: QualifiedConnectedAccountRef;
}>;

/** Home Cloud uses and presents the same owned, exact, value-free Connected Account consent. */
async function readOwnedHomeCloudCredentialOptionsInTx(tx: Tx, input: OwnedHomeCloudCredentialLookup) {
    const rows = await tx.savedSecretResource.findMany({
        where: { ownerAccountId: input.ownerAccountId, encryptionMode: 'plain' },
        select: { id: true, revision: true, displayName: true, encryptionMode: true, storedContent: true },
    });
    const selections = rows.flatMap(row => {
        const content = readStoredContent(row.id, row.storedContent);
        const ref = readHomeCloudConsentRef(content);
        if (!ref || !sameQualifiedConnectedAccountRef(ref, input.ref)) return [];
        return [{ resourceId: row.id, revision: row.revision, displayName: row.displayName, ref,
            copyRevision: readHomeCloudCredentialCopy(content)?.credentialRevision }];
    });
    const [first, duplicate] = selections;
    const ambiguous = duplicate !== undefined;
    return { selections, ambiguous, selection: ambiguous ? null : first ?? null };
}

export async function readOwnedHomeCloudCredentialSelectionInTx(tx: Tx, input: OwnedHomeCloudCredentialLookup & Readonly<{
    accountEncryptionMode?: 'plain' | 'e2ee';
}>) {
    const { selection } = await readOwnedHomeCloudCredentialOptionsInTx(tx, input);
    if (!selection) return null;
    const { copyRevision, ...pin } = selection;
    if (input.accountEncryptionMode === 'e2ee'
        && !await isHomeCloudCredentialCopyCurrentInTx(tx, input, copyRevision)) return null;
    return pin;
}

/** Pin an explicitly selected owned standalone credential for one hosted purpose. */
export async function readOwnedHostedCredentialPinInTx(tx: Tx, input: Extract<SharedHostedCredentialListInputV1, { resourceId: string }> & Readonly<{
    requesterAccountId: string;
}>) {
    const row = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId, ownerAccountId: input.requesterAccountId },
        select: { id: true, revision: true, displayName: true, encryptionMode: true, storedContent: true },
    });
    if (!row) return { ok: false as const, error: 'resource_not_found' as const };
    const admitted = readHostedWorkerConsentedValue(row, { service: 'always_on', purpose: input.purpose });
    if (!admitted.ok) return admitted;
    if (input.purpose === 'telegram_automation_result' && !isAutomationArmingSecretAllowedV1(admitted.value)) {
        return { ok: false as const, error: 'external_secret_unsupported' as const };
    }
    return { ok: true as const, value: {
        resourceId: row.id, revision: row.revision, displayName: row.displayName, source: 'standalone' as const,
    } };
}

/** Lists only resources currently authorized for the Account. */
export async function listSavedSecretResourcesForAccountInTx(
    tx: Tx,
    accountId: string,
    authentication?: TeamOperationAuthenticationContext,
): Promise<readonly SavedSecretCatalogResultV1[]> {
    return (await listSavedSecretResourceMaterialsForAccountInTx(tx, accountId, authentication, undefined, true, 'reveal_catalog'))
        .map(resource => resource.entry);
}

/** Reference validation shares catalog authorization/material policy, but reads only named resources.
 * Filter by identity before reading grant arms: an accessible-catalog predicate
 * can scan unrelated grants even when combined with a resource-id predicate.
 */
export async function readSavedSecretResourcesForAccountInTx(
    tx: Tx,
    accountId: string,
    authentication?: TeamOperationAuthenticationContext,
    resourceIds?: readonly string[],
): Promise<readonly SavedSecretCatalogResultV1[]> {
    const [rows, account] = await Promise.all([tx.savedSecretResource.findMany({
        where: resourceIds ? { id: { in: [...resourceIds] } } : authorizedSavedSecretRowWhere(accountId),
        orderBy: { updatedAt: "desc" },
        select: authorizedSavedSecretRowSelect(accountId),
    }), tx.account.findUnique({
        where: { id: accountId },
        select: {
            publicKey: true,
            encryptionMode: true,
            contentPublicKey: true,
            contentPublicKeySig: true,
        },
    })]);
    const authorized = await retainQualifiedSavedSecretRowsInTx(tx, { rows, accountId, authentication });
    const projectEnvelope = await captureSavedSecretRecipientCurrentnessInTx(tx, accountId, account, authorized.rows);
    const supporterEnabled = await readSavedSecretProfileSupporterDecisionInTx(tx, authorized.rows);
    return authorized.rows.flatMap((row) => {
        const projected = projectRow(
            row,
            accountId,
            projectEnvelope(row.keyEnvelopes[0] ?? null).status,
            authorized.qualifiedTeamIds,
            supporterEnabled,
        );
        return projected ? [projected] : [];
    });
}

/** Source-principal consent for workload linking and Source continuity, independent of author membership or a client DEK. */
export async function readSavedSecretResourcesForPrincipalInTx(tx: Tx,
    principal: Extract<PrincipalRefV1, { kind: 'account' | 'team' }>, resourceIds: readonly string[],
): Promise<readonly SavedSecretCatalogResultV1[]> {
    if (principal.kind === 'account') return readSavedSecretResourcesForAccountInTx(tx, principal.accountId, undefined, resourceIds);
    if (resourceIds.length === 0) return [];
    const result: SavedSecretCatalogEntryV1[] = [];
    // The exact-id query adds the Team id and Prisma's root OFFSET binding.
    for (const ids of portableQueryChunks({ values: [...new Set(resourceIds)], bindingsPerValue: 1, fixedBindings: 2 })) {
        const rows = await tx.savedSecretResource.findMany({ where: { id: { in: [...ids] },
            teamGrants: { some: { teamId: principal.teamId, ...ACTIVE_SAVED_SECRET_TEAM_GRANT_WHERE } } },
            select: { id: true, ownerAccountId: true, displayName: true, kind: true, encryptionMode: true, revision: true, storedContent: true } });
        for (const row of rows) {
            const metadata = readSavedSecretMetadata(row);
            if (!metadata) continue;
            result.push(SavedSecretCatalogEntryV1Schema.parse({ ref: formatSharedSavedSecretRefV1(row.id), source: 'shared_resource',
                relationship: 'recipient', name: row.displayName, kind: metadata.kind, encryptionMode: metadata.encryptionMode,
                ...(metadata.storage ? { storage: metadata.storage } : {}),
                ownerAccountId: row.ownerAccountId, revision: row.revision, materialStatus: 'ready',
                capabilities: { use: true, rename: false, rotate: false, manageAccess: false, delete: false } }));
        }
    }
    return result;
}

/** The loader's row facts (owner, revision) let one qualified read decide management and currentness. */
type SavedSecretResourceMaterialRowFacts = Readonly<{ ownerAccountId: string; revision: number }>;
export type SavedSecretResourceMaterialProjection = SavedSecretResourceMaterialRowFacts & (Readonly<{
    resourceId: string;
    entry: SavedSecretCatalogEntryV1;
    encryptionMode: "plain" | "e2ee";
    storedContent: SavedSecretResourceStoredContentV1 | null;
    encryptedDataKey: Uint8Array | null;
    recipientContentPublicKeyFingerprint: string | null;
}> | Readonly<{
    entry: SavedSecretCatalogCorruptEntryV1;
}>);

export type SavedSecretResourceEnvelopeCensusProjection = Readonly<{
    resourceId: string;
    revision: number;
    recipients: readonly SavedSecretResourceEnvelopeCensusRecipientV1[];
    nextCursor: string | null;
}>;

/** Owner-only effective-recipient census used to prepare/repair current E2EE envelopes. */
/**
 * Refusal for a caller who is not the resource owner. Only a caller the qualified
 * catalog/material retention already admits learns that the resource exists
 * (`forbidden`); every other caller gets the same answer as a missing resource.
 */
async function refuseSavedSecretNonOwnerInTx(tx: Tx, input: Readonly<{
    accountId: string; resourceId: string; authentication?: TeamOperationAuthenticationContext;
}>): Promise<"forbidden" | "resource_not_found"> {
    const rows = await tx.savedSecretResource.findMany({
        where: { id: input.resourceId },
        select: authorizedSavedSecretRowSelect(input.accountId),
    });
    const retained = await retainQualifiedSavedSecretRowsInTx(tx, { rows, accountId: input.accountId, authentication: input.authentication });
    return retained.rows.length > 0 ? "forbidden" : "resource_not_found";
}

/** A custodian receives only the current recipients and revisions which need envelopes. */
export async function listOwedSavedSecretResourceEnvelopesInTx(
    tx: Tx,
    input: Readonly<{ accountId: string }>,
): Promise<readonly Readonly<{ resourceId: string; revision: number; recipients: readonly SavedSecretResourceEnvelopeCensusRecipientV1[] }>[]> {
    const candidatesById = new Map<string, ResourceRecipientAccountRow>();
    const fingerprints: { accountId: string; fingerprint: string }[] = [];
    const candidates = await attachResourceRecipientPqBindingsInTx(tx, await readOwedSavedSecretCandidateAccountsInTx(tx, input.accountId));
    for (const account of candidates) {
        const fingerprint = readResourceRecipientEnvelopeBinding(account)?.fingerprint;
        if (!fingerprint) continue;
        candidatesById.set(account.id, account);
        fingerprints.push({ accountId: account.id, fingerprint });
    }
    if (fingerprints.length === 0) return [];
    // A fingerprint match can only eliminate work. Never disclose a candidate
    // binding without the canonical cross-person verification below.
    const owed = await readOwedSavedSecretRecipientsInTx(tx, input.accountId, fingerprints);
    const supporterEnabled = owed.some((row) => candidatesById.get(row.recipient_id)?.supporterRing === true)
        && await isServerFeatureEnabledForHome("supporter", { tx });
    const projectedById = new Map<string, ReturnType<typeof projectResourceRecipientReadinessV1>>();
    const byResource = new Map<string, { resourceId: string; revision: number; recipients: SavedSecretResourceEnvelopeCensusRecipientV1[] }>();
    for (const row of owed) {
        let projected = projectedById.get(row.recipient_id);
        if (!projected) {
            const account = candidatesById.get(row.recipient_id);
            if (!account) continue;
            projected = projectResourceRecipientReadinessV1(account, supporterEnabled);
            projectedById.set(row.recipient_id, projected);
        }
        if (projected.readiness.status !== "available" && !projected.signedXWingRecipient) continue;
        let resource = byResource.get(row.resource_id);
        if (!resource) {
            resource = { resourceId: row.resource_id, revision: row.revision, recipients: [] };
            byResource.set(row.resource_id, resource);
        }
        resource.recipients.push({ ...projected, envelopeStatus: row.current_fingerprint === null ? "missing" : "stale" });
    }
    return [...byResource.values()];
}

export async function listSavedSecretResourceEnvelopeCensusInTx(
    tx: Tx,
    input: Readonly<{ accountId: string; resourceId: string; cursor?: string; limit: number; authentication?: TeamOperationAuthenticationContext }>,
): Promise<SavedSecretResourceServiceResult<SavedSecretResourceEnvelopeCensusProjection, "resource_not_found" | "forbidden" | "invalid_resource">> {
    const resource = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId },
        select: { ownerAccountId: true, encryptionMode: true, revision: true },
    });
    if (!resource) return { ok: false, error: "resource_not_found" };
    if (resource.ownerAccountId !== input.accountId) return { ok: false, error: await refuseSavedSecretNonOwnerInTx(tx, input) };
    if (resource.encryptionMode !== "e2ee") return { ok: false, error: "invalid_resource" };

    const authorizedIds = await readSavedSecretAuthorizedAccountIdPageInTx(tx, input);
    const pageIds = authorizedIds.slice(0, input.limit);
    const accounts = await tx.account.findMany({
        where: { id: { in: pageIds }, status: "active" },
        select: {
            ...RESOURCE_RECIPIENT_ACCOUNT_SELECT,
            savedSecretResourceKeyEnvelopes: {
                where: { resourceId: input.resourceId },
                select: { recipientContentPublicKeyFingerprint: true },
            },
        },
        orderBy: { id: "asc" },
    });
    const admitted = await attachResourceRecipientPqBindingsInTx(tx, accounts);
    const accountsById = new Map(admitted.map(account => [account.id, account]));
    const supporterEnabled = accounts.some((account) => account.supporterRing === true)
        && await isServerFeatureEnabledForHome("supporter", { tx });
    const recipients = pageIds.flatMap(id => {
        const account = accountsById.get(id);
        return account ? [projectStoredResourceRecipientEnvelopeCensusV1(
            account, account.savedSecretResourceKeyEnvelopes[0]?.recipientContentPublicKeyFingerprint ?? null, supporterEnabled,
        )] : [];
    });
    return {
        ok: true,
        value: {
            resourceId: input.resourceId,
            revision: resource.revision,
            recipients,
            nextCursor: authorizedIds.length > input.limit ? pageIds.at(-1) ?? null : null,
        },
    };
}

/** Person disclosure uses the same qualified grants as material reads, never management. */
export async function admitSavedSecretDisclosureInTx(tx: Tx, input: Readonly<{
    accountId: string; resourceId: string; expectedRevision: number; authentication?: TeamOperationAuthenticationContext;
}>): Promise<SavedSecretResourceServiceResult<{ ownerAccountId: string; revision: number; displayName: string }>> {
    if (input.authentication?.authenticationAuthority !== 'present_user') return { ok: false, error: 'forbidden' };
    const { accountGrants, teamGrants, groupGrants } = authorizedSavedSecretRowSelect(input.accountId);
    const row = await tx.savedSecretResource.findUnique({ where: { id: input.resourceId },
        select: { ownerAccountId: true, revision: true, displayName: true, accountGrants, teamGrants, groupGrants } });
    if (!row) return { ok: false, error: 'resource_not_found' };
    const retained = await retainQualifiedSavedSecretRowsInTx(tx, { rows: [row], accountId: input.accountId,
        authentication: input.authentication });
    if (retained.rows.length === 0) return { ok: false, error: 'resource_not_found' };
    if (row.revision !== input.expectedRevision) return { ok: false, error: 'resource_changed' };
    return { ok: true, value: { ownerAccountId: row.ownerAccountId, revision: row.revision, displayName: row.displayName } };
}

type HostedWorkerSavedSecretError =
    | 'invalid_usage_context'
    | 'admission_expired'
    | 'binding_not_found'
    | 'resource_not_found'
    | 'resource_changed'
    | 'secret_requires_home_managed_storage'
    | 'hosted_worker_use_not_allowed'
    | 'automation_resource_consent_required'
    | 'automation_rearm_required'
    | 'external_secret_unsupported'
    | 'cloud_credential_missing'
    | 'cloud_credential_unavailable';

type HostedWorkerSavedSecretValue = Readonly<{
    resourceId: string;
    ownerAccountId: string;
    revision: number;
    kind: string;
    secretValue: string;
    hostedWakeConfiguration?: Readonly<Record<string, import('@happier-dev/protocol/json/strictJsonValue').JsonValue>>;
    /** The browser sign-in this key comes from, which ends then. It is renewed outside the transaction that reads it. */
    signIn?: Readonly<{ ref: import('@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence').QualifiedConnectedAccountRef; expiresAtMs: number }>;
}>;

export type HostedWorkerSavedSecretResult =
    | Readonly<{ ok: true; value: HostedWorkerSavedSecretValue }>
    | Readonly<{ ok: false; error: HostedWorkerSavedSecretError }>;

export type HostedWorkerConnectedAccountResult =
    | Readonly<{ ok: true; value: Readonly<{
        resourceId: string; ownerAccountId: string; revision: number;
        ref: import('@happier-dev/protocol/connect/qualifiedConnectedAccountPersistence').QualifiedConnectedAccountRef;
        cloudSessionCredential?: HomeCloudSessionCredentialCopyV1;
    }> }>
    | Readonly<{ ok: false; error: HostedWorkerSavedSecretError }>;

export type HostedWorkerMaterialResult = HostedWorkerSavedSecretResult | HostedWorkerConnectedAccountResult;

export function emitHostedWorkerSecretAudit(
    admitted: Partial<AdmittedSecretUse | AdmittedDeploymentTargetCheckSecretUse | AdmittedHomeCloudSecretUse> | null,
    details: Readonly<{ outcome: 'granted' | HostedWorkerSavedSecretError; ownerAccountId?: string; revision?: number }>,
): void {
    // Plaintext secret values and storedContent are NEVER logged or persisted in durable job payloads.
    log(
        {
            module: 'saved-secrets-worker-audit',
            outcome: details.outcome,
            ...(admitted?.domainOwner ? { domainOwner: admitted.domainOwner } : {}),
            ...(admitted?.workerIdentity ? { workerIdentity: admitted.workerIdentity } : {}),
            ...(admitted?.service ? { service: admitted.service } : {}),
            ...(admitted?.purpose ? { purpose: admitted.purpose } : {}),
            ...(admitted?.jobId ? { jobId: admitted.jobId } : {}),
            ...(admitted?.bindingId ? { bindingId: admitted.bindingId } : {}),
            ...(admitted?.requesterAccountId ? { requesterAccountId: admitted.requesterAccountId } : {}),
            ...(admitted?.resourceId ? { resourceId: admitted.resourceId } : {}),
            ...(details.ownerAccountId ? { ownerAccountId: details.ownerAccountId } : {}),
            ...(details.revision !== undefined ? { revision: details.revision } : {}),
        },
        'hosted_worker_secret_read',
    );
}

/**
 * Canonical requester-scoped Saved Secret reader for in-process hosted workers.
 * A claimed Deployment operation carries its current durable receipt and pinned credential.
 * Other owners supply an opaque `AdmittedSecretUse<Service, Purpose>` and the reader verifies:
 * - opaque brand symbol (rejects caller-constructed plain objects)
 * - non-empty `workerIdentity` and unexpired `expiresAt`
 * - requester's current `use` capability (`retainQualifiedSavedSecretRowsInTx`)
 * - exact revision match (`row.revision === admitted.expectedRevision`)
 * - consented Home-managed inline storage or an exact qualified login link
 * - explicit service/purpose-scoped consent (`hostedWorkerConsents`)
 * - structured, plaintext-free audit event on every attempt
 */
export async function readHostedWorkerMaterialInTx(
    tx: Tx,
    admitted: AdmittedSecretUse | AdmittedDeploymentTargetCheckSecretUse | AdmittedHomeCloudSecretUse,
    options?: Readonly<{ authentication?: TeamOperationAuthenticationContext; now?: Date }>,
): Promise<HostedWorkerMaterialResult> {
    if (!isAdmittedSecretUse(admitted)) {
        emitHostedWorkerSecretAudit(null, { outcome: 'invalid_usage_context' });
        return { ok: false, error: 'invalid_usage_context' };
    }
    if (admitted.domainOwner === 'deployment_target_check') {
        if (admitted.transaction !== tx) {
            emitHostedWorkerSecretAudit(admitted, { outcome: 'invalid_usage_context' });
            return { ok: false, error: 'invalid_usage_context' };
        }
        return await readConsentedHostedWorkerSavedSecretValueInTx(tx, admitted, undefined, { ownerOnly: true });
    }
    if (admitted.domainOwner === 'home_cloud_session') {
        if (admitted.transaction !== tx) {
            emitHostedWorkerSecretAudit(admitted, { outcome: 'invalid_usage_context' });
            return { ok: false, error: 'invalid_usage_context' };
        }
        return await readConsentedHostedWorkerSavedSecretInTx(tx, admitted);
    }
    const now = options?.now ?? new Date();
    if (
        !admitted.jobId.trim()
        || !admitted.bindingId.trim()
        || !admitted.requesterAccountId.trim()
        || !admitted.resourceId.trim()
        || !admitted.workerIdentity.trim()
        || !Number.isInteger(admitted.expectedRevision)
        || admitted.expectedRevision < 1
    ) {
        emitHostedWorkerSecretAudit(admitted, { outcome: 'invalid_usage_context' });
        return { ok: false, error: 'invalid_usage_context' };
    }
    if (admitted.expiresAt.getTime() <= now.getTime()) {
        emitHostedWorkerSecretAudit(admitted, { outcome: 'admission_expired' });
        return { ok: false, error: 'admission_expired' };
    }
    return await readConsentedHostedWorkerSavedSecretInTx(tx, admitted, options?.authentication, {
        ownerOnly: admitted.purpose === 'telegram_automation_result',
    });
}

export async function readHostedWorkerSavedSecretInTx(
    tx: Tx,
    admitted: AdmittedSecretUse | AdmittedDeploymentTargetCheckSecretUse,
    options?: Readonly<{ authentication?: TeamOperationAuthenticationContext; now?: Date }>,
): Promise<HostedWorkerSavedSecretResult> {
    const result = await readHostedWorkerMaterialInTx(tx, admitted, options);
    if (result.ok && 'secretValue' in result.value) return { ok: true, value: result.value };
    if (!isAdmittedSecretUse(admitted) || admitted.domainOwner !== 'managed_machine'
        || admitted.service !== 'always_on' || admitted.purpose !== 'cloud_machine_wake') {
        return result.ok ? { ok: false, error: 'external_secret_unsupported' } : result;
    }
    const account = await tx.account.findUnique({ where: { id: admitted.requesterAccountId }, select: { encryptionMode: true } });
    if (account?.encryptionMode !== 'e2ee') {
        return result.ok && 'ref' in result.value && account?.encryptionMode === 'plain'
            ? await readPlainWakeConnectedAccountInTx(tx, admitted, result.value)
            : result.ok ? { ok: false, error: 'external_secret_unsupported' } : result;
    }
    if (!result.ok) {
        if (result.error === 'resource_changed') return { ok: false, error: 'automation_rearm_required' };
        if (result.error === 'resource_not_found' || result.error === 'hosted_worker_use_not_allowed'
            || result.error === 'secret_requires_home_managed_storage' || result.error === 'external_secret_unsupported') {
            return { ok: false, error: 'automation_resource_consent_required' };
        }
        return result;
    }
    if (!('ref' in result.value)) return { ok: false, error: 'invalid_usage_context' };
    const { resourceId, revision, ownerAccountId, ref } = result.value;
    if (ownerAccountId !== admitted.requesterAccountId) return { ok: false, error: 'automation_resource_consent_required' };

    const { openHostedArmedWorkflowWakeCredentialInTx } = await import('@/app/automations/automationArmingGrant');
    const held = await openHostedArmedWorkflowWakeCredentialInTx(tx, {
        accountId: ownerAccountId, runId: admitted.jobId, managedId: admitted.bindingId, resourceId, ref,
    });
    if (!held) return { ok: false, error: 'automation_rearm_required' };
    return { ok: true, value: {
        resourceId, revision, ownerAccountId, kind: 'token', secretValue: held.token,
        hostedWakeConfiguration: held.configuration ?? {},
    } };
}

/** A Plain Account's own connected provider account, opened at its current key for the wake its owner consented to. */
async function readPlainWakeConnectedAccountInTx(
    tx: Tx,
    admitted: AdmittedSecretUse,
    link: Extract<HostedWorkerConnectedAccountResult, { ok: true }>['value'],
): Promise<HostedWorkerSavedSecretResult> {
    const { resourceId, revision, ownerAccountId, ref } = link;
    if (ownerAccountId !== admitted.requesterAccountId) return { ok: false, error: 'automation_resource_consent_required' };
    const { acquireHostedQualifiedCredential } = await import('@/app/account/connectedAccounts/hostedQualifiedConnectedAccount');
    const opened = await acquireHostedQualifiedCredential({
        tx, ownerAccountId, ref, jobId: admitted.jobId, refreshOwnerId: admitted.workerIdentity,
        readReferencedSecrets: references => readOwnedHomeCloudCredentialSecretValuesInTx(tx, { ownerAccountId, references }),
        async materialize({ credentialValues, configuration }) {
            if (!credentialValues.token) throw new Error('hosted_wake_credential_unavailable');
            const expiresAtMs = Number(credentialValues.expiresAtMs);
            return { secretValue: credentialValues.token, hostedWakeConfiguration: configuration.values,
                ...(expiresAtMs > 0 ? { signIn: { ref, expiresAtMs } } : {}) };
        },
        async refresh() { throw new Error('hosted_wake_credential_unavailable'); },
    });
    // Only an account that is no longer connected is missing; every other failure may pass.
    if (!opened.ok) return { ok: false, error: opened.error === 'secret_requires_home_managed_storage'
        || opened.error === 'cloud_credential_missing' ? opened.error : 'cloud_credential_unavailable' };
    return { ok: true, value: { resourceId, revision, ownerAccountId, kind: 'token', ...opened.value } };
}

/**
 * Whether a computer's key is certainly the one it was made with. A Saved Secret is held at its exact revision;
 * a Connected Account is opened at its current key, which may since belong to another team at the provider.
 */
export async function isHostedWakeKeyUnchangedSinceInTx(tx: Tx, input: Readonly<{
    resourceId: string; resourceRevision: number; since: Date;
}>): Promise<boolean> {
    const row = await tx.savedSecretResource.findUnique({ where: { id: input.resourceId, revision: input.resourceRevision } });
    const content = row && readStoredContent(row.id, row.storedContent);
    if (!row || content?.t !== 'plain') return false;
    return content.v.v !== 3 || await isQualifiedConnectedAccountKeyUnchangedSinceInTx(tx, {
        accountId: row.ownerAccountId, ref: content.v.source.ref, since: input.since,
    });
}

/** Prove a present user's prospective Telegram binding before the endpoint exists. */
export async function readTelegramStatusNoticeSetupSecretInTx(tx: Tx, input: Readonly<{
    requesterAccountId: string;
    resourceId: string;
    expectedRevision: number;
}>): Promise<HostedWorkerSavedSecretResult> {
    return await readConsentedHostedWorkerSavedSecretValueInTx(tx, {
        ...input,
        service: 'always_on',
        purpose: 'channel_status_notice',
    });
}

export async function admitHostedDeploymentCredentialPinInTx(tx: Tx, requesterAccountId: string,
    pin: Readonly<{ resourceId: string; resourceRevision: number }>,
): Promise<boolean> {
    const row = await tx.savedSecretResource.findUnique({
        where: { id: pin.resourceId, ownerAccountId: requesterAccountId, revision: pin.resourceRevision },
        select: { id: true, encryptionMode: true, storedContent: true },
    });
    return row !== null && readHostedWorkerConsentedValue(row, {
        service: 'always_on', purpose: 'api_deploy',
    }).ok;
}

const hostedArmedWorkflowSecretUses = [
    { service: 'always_on', purpose: 'cloud_machine_wake' },
    { service: 'hosted_home', purpose: 'hosted_home_provision' },
] as const satisfies readonly Pick<AdmittedSecretUse, 'service' | 'purpose'>[];

type ArmedSavedSecretRow = Readonly<{ id: string; ownerAccountId: string; revision: number; encryptionMode: string; storedContent: string }>;

async function readArmedSavedSecretRowsInTx(tx: Tx, resources: Readonly<AutomationArmingGrantV1['resources']>) {
    const ids = [...new Set(resources.flatMap(resource => resource.kind === 'savedSecret' ? [resource.resourceId] : []))];
    const rowsById = new Map<string, ArmedSavedSecretRow>();
    for (const chunk of portableQueryChunks({ values: ids, bindingsPerValue: 1, fixedBindings: 1 })) {
        const rows = await tx.savedSecretResource.findMany({
            where: { id: { in: [...chunk] } },
            select: { id: true, ownerAccountId: true, revision: true, encryptionMode: true, storedContent: true },
        });
        for (const row of rows) rowsById.set(row.id, row);
    }
    return rowsById;
}

/**
 * Whether a Saved Secret still is what the arm was saved with. A link holds no key: the arm holds its account at that
 * account's own revision, so a renamed link to the same account changes nothing.
 */
function isArmedSavedSecretCurrent(
    row: ArmedSavedSecretRow | undefined,
    armed: Extract<AutomationArmingGrantV1['resources'][number], { kind: 'savedSecret' }>,
    resources: Readonly<AutomationArmingGrantV1['resources']>,
): row is ArmedSavedSecretRow {
    if (!row || row.ownerAccountId !== armed.ownerAccountId) return false;
    if (row.revision === armed.resourceRevision) return true;
    const content = row.encryptionMode === 'plain' ? readStoredContent(row.id, row.storedContent) : null;
    if (content?.t !== 'plain' || content.v.v !== 3) return false;
    const { ref } = content.v.source;
    return resources.some(resource => resource.kind === 'connectedService' && resource.credentialRevision !== undefined && !resource.teamCredentialResource
        && resource.ownerAccountId === row.ownerAccountId && sameQualifiedConnectedAccountRef(resource.ref, ref));
}

export async function areArmedSavedSecretsCurrentInTx(
    tx: Tx, resources: Readonly<AutomationArmingGrantV1['resources']>,
): Promise<boolean> {
    const rowsById = await readArmedSavedSecretRowsInTx(tx, resources);
    // A key without a revision is read as it is when the Run is due, which then says by name what is missing.
    return resources.every(resource => resource.kind !== 'savedSecret' || resource.resourceRevision === undefined
        || isArmedSavedSecretCurrent(rowsById.get(resource.resourceId), resource, resources));
}

/** Confirm the hosted consent on each armed resource and qualified login. */
export async function allowHostedArmedWorkflowResourcesInTx(
    tx: Tx,
    resources: Readonly<AutomationArmingGrantV1['resources']>,
    uses: readonly Pick<AdmittedSecretUse, 'service' | 'purpose'>[] = hostedArmedWorkflowSecretUses,
): Promise<boolean> {
    const saved = resources.filter(resource => resource.kind === 'savedSecret').filter(resource => resource.resourceRevision !== undefined);
    const connected = resources.filter(resource => resource.kind === 'connectedService')
        .filter(resource => resource.credentialRevision !== undefined);
    const rowsById = await readArmedSavedSecretRowsInTx(tx, resources);
    const links: Array<{ ownerAccountId: string; ref: QualifiedConnectedAccountRef }> = [];
    for (const resource of saved) {
        const row = rowsById.get(resource.resourceId);
        if (!isArmedSavedSecretCurrent(row, resource, resources)) return false;
        const admitted = readHostedWorkerConsentedContent(row, uses);
        if (!admitted.ok || (admitted.value.v === 1 && !isAutomationArmingSecretAllowedV1(admitted.value.value))) return false;
        if (admitted.value.v === 3) links.push({ ownerAccountId: resource.ownerAccountId, ref: admitted.value.source.ref });
    }
    return connected.every(resource => links.some(link => link.ownerAccountId === resource.ownerAccountId
        && sameQualifiedConnectedAccountRef(link.ref, resource.ref)));
}

function readHostedWorkerConsentedValue(
    row: Readonly<{ id: string; encryptionMode: string; storedContent: string }>,
    use: Pick<AdmittedSecretUse, 'service' | 'purpose'>,
) {
    const result = readHostedWorkerConsentedContent(row, [use]);
    if (!result.ok) return result;
    return result.value.v === 1 ? { ok: true as const, value: result.value.value }
        : { ok: false as const, error: 'external_secret_unsupported' as const };
}

function readHostedWorkerConsentedContent(
    row: Readonly<{ id: string; encryptionMode: string; storedContent: string }>,
    uses: readonly Pick<AdmittedSecretUse, 'service' | 'purpose'>[],
) {
    const [use, otherUse] = uses;
    const isOwnStart = use !== undefined && !otherUse && isHomeCloudSessionConsent(use);
    if (isOwnStart && row.encryptionMode === 'e2ee') {
        const copy = readHomeCopy(row);
        return copy ? { ok: true as const, value: { v: 1 as const, value: copy.value } }
            : { ok: false as const, error: 'hosted_worker_use_not_allowed' as const };
    }
    const stored = row.encryptionMode === 'plain' ? readStoredContent(row.id, row.storedContent) : null;
    if (!stored || stored.t !== 'plain') {
        return { ok: false as const, error: 'secret_requires_home_managed_storage' as const };
    }
    if (stored.v.v !== 1 && stored.v.v !== 3) return { ok: false as const, error: 'external_secret_unsupported' as const };
    // The Home keeps this key itself already, so its owner's own start uses it as it is.
    if (isOwnStart && stored.v.v === 1) return { ok: true as const, value: stored.v };
    const allowedUses = stored.v.v === 1 ? uses : uses.filter(use => use.purpose !== 'data_view_query');
    if (allowedUses.length === 0) {
        return { ok: false as const, error: 'external_secret_unsupported' as const };
    }
    if (!stored.v.hostedWorkerConsents?.some(grant => allowedUses.some(use => grant.service === use.service && grant.purpose === use.purpose))) {
        return { ok: false as const, error: 'hosted_worker_use_not_allowed' as const };
    }
    return { ok: true as const, value: stored.v };
}

export async function readHostedDeploymentOperationSecretInTx(tx: Tx,
    execution: HostedDeploymentExecution,
): Promise<HostedWorkerSavedSecretResult> {
    const { isHostedDeploymentExecutionActiveInTx } = await import('@/app/deployments/deploymentService');
    const use = {
        domainOwner: 'deployment_environment',
        requesterAccountId: execution.requesterAccountId,
        bindingId: execution.environmentId,
        jobId: execution.actionOperationId,
        workerIdentity: 'deployment_worker',
        service: 'always_on',
        purpose: 'api_deploy',
    } as const;
    if (!(await isHostedDeploymentExecutionActiveInTx(tx, execution))) {
        emitHostedWorkerSecretAudit(use, { outcome: 'binding_not_found' });
        return { ok: false, error: 'binding_not_found' };
    }
    const credential = execution.receipt.credential;
    return await readConsentedHostedWorkerSavedSecretValueInTx(tx, {
        ...use, resourceId: credential.resourceId, expectedRevision: credential.resourceRevision,
    }, undefined, { ownerOnly: true });
}

async function readConsentedHostedWorkerSavedSecretInTx(
    tx: Tx,
    use: Pick<AdmittedSecretUse, 'requesterAccountId' | 'resourceId' | 'expectedRevision' | 'service' | 'purpose'>
        & Partial<AdmittedSecretUse | AdmittedDeploymentTargetCheckSecretUse | AdmittedHomeCloudSecretUse>,
    authentication?: TeamOperationAuthenticationContext,
    options?: Readonly<{ ownerOnly?: boolean }>,
): Promise<HostedWorkerMaterialResult> {
    const home = use.domainOwner === 'home_cloud_session' ? use : undefined;
    const custodianAccountId = home?.ownerAccountId ?? use.requesterAccountId;
    const { accountGrants, teamGrants, groupGrants } = authorizedSavedSecretRowSelect(custodianAccountId);
    const readRow = (id: string) => tx.savedSecretResource.findUnique({
        where: { id,
            ...(options?.ownerOnly || home ? { ownerAccountId: custodianAccountId } : {}) },
        select: {
            id: true,
            ownerAccountId: true,
            revision: true,
            kind: true,
            encryptionMode: true,
            storedContent: true,
            accountGrants,
            teamGrants,
            groupGrants,
        },
    });
    let row = await readRow(use.resourceId);
    let expectedRevision = use.expectedRevision;
    if (home?.ref && (!row || row.revision !== expectedRevision)) {
        // A running Home Session retains its Connected Account, even when its owner renews the grant.
        const renewed = await readOwnedHomeCloudCredentialSelectionInTx(tx, {
            ownerAccountId: custodianAccountId, ref: home.ref,
        });
        if (!renewed) {
            emitHostedWorkerSecretAudit(use, { outcome: 'cloud_credential_missing' });
            return { ok: false, error: 'cloud_credential_missing' };
        }
        if (row?.id !== renewed.resourceId) row = await readRow(renewed.resourceId);
        expectedRevision = renewed.revision;
    }
    if (!row) {
        emitHostedWorkerSecretAudit(use, { outcome: 'resource_not_found' });
        return { ok: false, error: 'resource_not_found' };
    }
    const retained = await retainQualifiedSavedSecretRowsInTx(tx, {
        rows: [row],
        accountId: custodianAccountId,
        authentication,
    });
    if (retained.rows.length === 0) {
        // Growth bindings disclose no cross-Account resource existence to their worker caller.
        const error = use.domainOwner === 'growth_worker' ? 'binding_not_found' : 'resource_not_found';
        emitHostedWorkerSecretAudit(use, { outcome: error });
        return { ok: false, error };
    }
    if (use.domainOwner === 'growth_worker' && use.purpose !== 'growth_gsc_sync') {
        if (use.expectedTeamId === undefined) {
            emitHostedWorkerSecretAudit(use, { outcome: 'invalid_usage_context' });
            return { ok: false, error: 'invalid_usage_context' };
        }
        const hasScheduledAudience = use.expectedTeamId === null
            ? isDirectlyAuthorizedSavedSecretRow(row, use.requesterAccountId)
            : retained.qualifiedTeamIds.has(use.expectedTeamId) && savedSecretRowTeamIds(row).includes(use.expectedTeamId);
        if (!hasScheduledAudience) {
            emitHostedWorkerSecretAudit(use, { outcome: 'binding_not_found' });
            return { ok: false, error: 'binding_not_found' };
        }
    }
    if (row.revision !== expectedRevision) {
        emitHostedWorkerSecretAudit(use, { outcome: 'resource_changed', ownerAccountId: row.ownerAccountId, revision: row.revision });
        return { ok: false, error: 'resource_changed' };
    }
    const admitted = readHostedWorkerConsentedContent(row, [use]);
    if (!admitted.ok) {
        emitHostedWorkerSecretAudit(use, { outcome: admitted.error, ownerAccountId: row.ownerAccountId, revision: row.revision });
        return admitted;
    }
    // Without a named account the start uses a Provider key: the owner's own, and never one linked to an account.
    if (home && (home.ref ? admitted.value.v !== 3 || !sameQualifiedConnectedAccountRef(admitted.value.source.ref, home.ref)
        : admitted.value.v !== 1 || home.requesterAccountId !== row.ownerAccountId)) {
        emitHostedWorkerSecretAudit(use, { outcome: 'cloud_credential_missing', ownerAccountId: row.ownerAccountId, revision: row.revision });
        return { ok: false, error: 'cloud_credential_missing' };
    }
    const copy = home && admitted.value.v === 3 ? admitted.value.cloudSessionCredential : undefined;
    if (copy && row.ownerAccountId !== use.requesterAccountId) {
        emitHostedWorkerSecretAudit(use, { outcome: 'cloud_credential_missing', ownerAccountId: row.ownerAccountId, revision: row.revision });
        return { ok: false, error: 'cloud_credential_missing' };
    }
    await recordHomeAdministrationEventInTx(tx, {
        actor: { kind: 'account', accountId: use.requesterAccountId },
        target: { kind: 'account', id: row.ownerAccountId },
        detail: { action: 'hosted_worker.secret_used', summary: {
            resourceId: row.id, service: use.service, purpose: use.purpose, jobId: use.jobId,
        } },
    });
    emitHostedWorkerSecretAudit({ ...use, resourceId: row.id }, { outcome: 'granted', ownerAccountId: row.ownerAccountId, revision: row.revision });
    if (admitted.value.v === 3) return {
        ok: true,
        value: { resourceId: row.id, ownerAccountId: row.ownerAccountId,
            revision: row.revision, ref: admitted.value.source.ref, ...(copy ? { cloudSessionCredential: copy } : {}) },
    };
    return {
        ok: true,
        value: {
            resourceId: row.id,
            ownerAccountId: row.ownerAccountId,
            revision: row.revision,
            kind: row.kind,
            secretValue: admitted.value.value,
        },
    };
}

async function readConsentedHostedWorkerSavedSecretValueInTx(
    tx: Tx,
    use: Parameters<typeof readConsentedHostedWorkerSavedSecretInTx>[1],
    authentication?: TeamOperationAuthenticationContext,
    options?: Readonly<{ ownerOnly?: boolean }>,
): Promise<HostedWorkerSavedSecretResult> {
    const result = await readConsentedHostedWorkerSavedSecretInTx(tx, use, authentication, options);
    if (!result.ok) return result;
    return 'secretValue' in result.value ? result as HostedWorkerSavedSecretResult
        : { ok: false, error: 'external_secret_unsupported' };
}

/** Management remains the resource owner's authority. */
export async function admitSavedSecretResourceManagementInTx(tx: Tx, input: Readonly<{
    accountId: string; resourceId: string; expectedRevision?: number; authentication?: TeamOperationAuthenticationContext;
}>): Promise<SavedSecretResourceServiceResult<{ ownerAccountId: string; revision: number; displayName: string }>> {
    // Management is the resource owner's authority, independent of audience/use.
    const row = await tx.savedSecretResource.findUnique({ where: { id: input.resourceId },
        select: { ownerAccountId: true, revision: true, displayName: true } });
    if (!row) return { ok: false, error: 'resource_not_found' };
    if (row.ownerAccountId !== input.accountId) return { ok: false, error: await refuseSavedSecretNonOwnerInTx(tx, input) };
    if (input.expectedRevision !== undefined && row.revision !== input.expectedRevision) return { ok: false, error: 'resource_changed' };
    return { ok: true, value: row };
}

/** One metadata owner serves both the catalog census and replacement admission. */
async function readDeploymentSavedSecretUsesInTx(tx: Tx) {
    // Only the canonical empty capture array proves this Environment has no uses.
    // Legacy null and malformed rows still reach the decoder and preserve unknown census facts.
    const environments = await tx.deploymentEnvironment.findMany({ where: { deletedAt: null, OR: [
        { referencedSavedSecretRevisions: { equals: getActivePrismaRuntime().DbNull } },
        { referencedSavedSecretRevisions: { not: [] } },
    ] }, select: { id: true, projectSourceId: true, referencedSavedSecretRevisions: true } });
    return environments.map(environment => ({ environmentId: environment.id, projectSourceId: environment.projectSourceId,
        captures: readDeploymentBindingSavedSecretRevisionsV1(environment.referencedSavedSecretRevisions) }));
}

async function readDeploymentSavedSecretReferenceStatesInTx(tx: Tx, resourceIds: readonly string[]) {
    const states = new Map<string, 'referenced' | 'unreferenced' | 'unavailable'>();
    if (resourceIds.length === 0) return states;
    // One metadata sweep for the admitted Account catalog, independent of secret count.
    // This existing dependency contract reveals only whether a resource is used anywhere.
    const environments = await readDeploymentSavedSecretUsesInTx(tx);
    const referenced = new Set<string>();
    let unknown = false;
    for (const environment of environments) {
        const captures = environment.captures;
        if (captures === null) unknown = true;
        else for (const capture of captures) referenced.add(capture.resourceId);
    }
    for (const id of resourceIds) states.set(id, referenced.has(id) ? 'referenced' : unknown ? 'unavailable' : 'unreferenced');
    return states;
}

/** Returns authorized ciphertext/plain storage plus only the caller's envelope. */
export async function listSavedSecretResourceMaterialsForAccountInTx(
    tx: Tx,
    accountId: string,
    authentication?: TeamOperationAuthenticationContext,
    resourceIds?: readonly string[],
    includeReferenceCensus = false,
    /** Catalog repair uses the owned envelope. Exact Reveal can also open a received envelope. */
    purpose: ResourceRecipientEnvelopeUse | 'exact_reveal' | 'reveal_catalog' = 'current_only',
): Promise<readonly SavedSecretResourceMaterialProjection[]> {
    const [rows, account] = await Promise.all([tx.savedSecretResource.findMany({
        where: resourceIds ? { id: { in: [...resourceIds] } } : authorizedSavedSecretRowWhere(accountId),
        orderBy: { updatedAt: "desc" },
        select: authorizedSavedSecretRowSelect(accountId),
    }), tx.account.findUnique({
        where: { id: accountId },
        select: {
            publicKey: true,
            encryptionMode: true,
            contentPublicKey: true,
            contentPublicKeySig: true,
        },
    })]);
    const authorized = await retainQualifiedSavedSecretRowsInTx(tx, { rows, accountId, authentication });
    const deploymentReferences = includeReferenceCensus
        ? await readDeploymentSavedSecretReferenceStatesInTx(tx, authorized.rows.map(row => row.id)) : null;
    const projectEnvelope = await captureSavedSecretRecipientCurrentnessInTx(tx, accountId, account, authorized.rows);
    const supporterEnabled = await readSavedSecretProfileSupporterDecisionInTx(tx, authorized.rows);
    const projectedRows: SavedSecretResourceMaterialProjection[] = [];
    for (const row of authorized.rows) {
        const envelope = row.keyEnvelopes?.[0] ?? null;
        const { status, encryptedDataKey } = projectEnvelope(envelope,
            purpose === 'exact_reveal' || (purpose === 'ordinary_read' && row.ownerAccountId === accountId) ? 'ordinary_read' : 'current_only');
        const canReveal = status === 'ready' || (purpose === 'reveal_catalog' && projectEnvelope(envelope, 'ordinary_read').status === 'ready');
        const entry = projectRow(
            row,
            accountId,
            status,
            authorized.qualifiedTeamIds,
            supporterEnabled,
            false,
            canReveal,
        );
        if (!entry) continue;
        const facts = { ownerAccountId: row.ownerAccountId, revision: row.revision };
        if (entry.materialStatus === "resource_corrupt") {
            projectedRows.push({ ...facts, entry });
            continue;
        }
        projectedRows.push({
            ...facts,
            resourceId: row.id,
            entry: deploymentReferences ? { ...entry, deploymentReferenceState: deploymentReferences.get(row.id) ?? 'unavailable' } : entry,
            encryptionMode: row.encryptionMode === "plain" ? "plain" : "e2ee",
            storedContent: redactHomeCloudCredentialCopy(readStoredContent(row.id, row.storedContent)),
            encryptedDataKey,
            recipientContentPublicKeyFingerprint: encryptedDataKey && envelope ? envelope.recipientContentPublicKeyFingerprint : null,
        });
    }
    return projectedRows;
}

export type CreateSavedSecretResourceInput = Readonly<{
    accountId: string;
    termsAcceptance?: HostedTermsAcceptance;
    env?: NodeJS.ProcessEnv;
    authentication?: TeamOperationAuthenticationContext;
    /** Present person on the App's explicit Cloud Session consent write. */
    homeCloudCredentialConsentByOwner?: true;
    resourceId: string;
    displayName: string;
    kind: "apiKey" | "token" | "password" | "other";
    encryptionMode: "plain" | "e2ee";
    storedContent: SavedSecretResourceStoredContentV1;
    accountGrants?: readonly string[];
    teamGrants?: readonly string[];
    groupGrants?: readonly string[];
    keyEnvelopes?: readonly SavedSecretRecipientEnvelopeInput[];
}>;

function hostedWorkerConsents(content: SavedSecretResourceStoredContentV1) {
    if (content.t === 'encrypted') return content.homeCopy ? [content.homeCopy.consent] : [];
    return content.t === 'plain' && (content.v.v === 1 || content.v.v === 3)
        ? content.v.hostedWorkerConsents ?? [] : [];
}

async function admitHostedWorkerConsentWriteInTx(tx: Tx, input: Readonly<{
    accountId: string;
    resourceId: string;
    storedContent: SavedSecretResourceStoredContentV1;
    ownerMode: string;
    homeCloudCredentialConsentByOwner?: true;
    hasOtherAudience: boolean;
    termsAcceptance?: HostedTermsAcceptance;
    env?: NodeJS.ProcessEnv;
}>, previous?: SavedSecretResourceStoredContentV1 | null): Promise<SavedSecretResourceServiceError | null> {
    const ref = readHomeCloudConsentRef(input.storedContent);
    const previousRef = readHomeCloudConsentRef(previous);
    const copy = readHomeCloudCredentialCopy(input.storedContent);
    const previousCopy = readHomeCloudCredentialCopy(previous);
    const newCopy = copy && !sameStrictJsonValue(copy, previousCopy);
    if (input.storedContent.t === 'encrypted' && input.storedContent.homeCopy) {
        if (input.ownerMode !== 'e2ee') return 'account_mode_mismatch';
        // Only the person themselves hands this Home a key. As with an account's Allow, the storage policy doesn't decide it.
        if (input.homeCloudCredentialConsentByOwner !== true) return 'forbidden';
    }
    if (copy && (input.ownerMode !== 'e2ee' || input.hasOtherAudience)) return 'account_mode_mismatch';
    if (ref && input.ownerMode === 'e2ee' && !copy) return 'account_mode_mismatch';
    if (newCopy) {
        if (!ref || input.homeCloudCredentialConsentByOwner !== true) return 'forbidden';
        const revision = await readHomeCloudCredentialCopyBasisInTx(tx, { ownerAccountId: input.accountId, ref });
        if (copy.credentialRevision !== revision) return 'resource_changed';
    }
    if (ref && (!previousRef || !sameQualifiedConnectedAccountRef(previousRef, ref))) {
        const { selections } = await readOwnedHomeCloudCredentialOptionsInTx(tx, { ownerAccountId: input.accountId, ref });
        if (selections.some(selection => selection.resourceId !== input.resourceId)) return 'resource_changed';
    }
    const before = previous ? hostedWorkerConsents(previous) : [];
    const added = hostedWorkerConsents(input.storedContent).filter(next => (newCopy && isHomeCloudSessionConsent(next))
        || !before.some(current => current.service === next.service && current.purpose === next.purpose));
    if (added.length === 0) return null;
    const contexts = new Set(added.map((consent): HostedTermsOptInContext =>
        consent.purpose === 'api_deploy' ? 'provider_key_attachment' : 'hosted_secret_delegation'));
    try {
        for (const context of contexts) {
            await acceptHostedTermsOptInInTx(tx, { accountId: input.accountId, context,
                acceptance: input.termsAcceptance, env: input.env ?? process.env });
        }
        return null;
    } catch (error) {
        if (error instanceof HostedTermsOptInRequiredError) return 'terms_acceptance_required';
        throw error;
    }
}

function isSavedSecretCreateInputValid(input: CreateSavedSecretResourceInput): boolean {
    try {
        formatSharedSavedSecretRefV1(input.resourceId);
    } catch {
        return false;
    }
    if (!input.resourceId.trim() || !input.displayName.trim()) return false;
    if (input.resourceId.length > 256 || input.displayName.trim().length > 100) return false;
    if (!["apiKey", "token", "password", "other"].includes(input.kind)) return false;
    if (input.encryptionMode === "plain" && input.storedContent.t !== "plain") return false;
    if (input.encryptionMode === "e2ee" && input.storedContent.t !== "encrypted") return false;
    if (input.storedContent.t === "plain"
        && (input.storedContent.v.name !== input.displayName.trim() || input.storedContent.v.kind !== input.kind)) {
        return false;
    }
    return true;
}

function savedSecretResourceCreateData(input: CreateSavedSecretResourceInput) {
    return {
        id: input.resourceId,
        ownerAccountId: input.accountId,
        displayName: input.displayName.trim(),
        kind: input.kind,
        encryptionMode: input.encryptionMode,
        storedContent: storeContent(input.resourceId, input.storedContent),
    };
}

const savedSecretResourceCreateReceiptSelect = {
    id: true,
    ownerAccountId: true,
    revision: true,
    displayName: true,
    kind: true,
    encryptionMode: true,
    storedContent: true,
    accountGrants: { select: { accountId: true } },
    teamGrants: { select: { teamId: true } },
    groupGrants: { select: { teamGroupId: true } },
    keyEnvelopes: {
        select: {
            recipientAccountId: true,
            encryptedDataKey: true,
            recipientContentPublicKeyFingerprint: true,
        },
    },
} satisfies Prisma.SavedSecretResourceSelect;

type SavedSecretCreateReceipt = Prisma.SavedSecretResourceGetPayload<{ select: typeof savedSecretResourceCreateReceiptSelect }>;

function matchesSavedSecretCreateReceipt(input: CreateSavedSecretResourceInput, existing: SavedSecretCreateReceipt,
    recipients: readonly string[], teams: readonly string[], groups: readonly string[],
    requestedEnvelopes: readonly SavedSecretRecipientEnvelopeInput[]): boolean {
    const existingEnvelopesByRecipient = new Map(existing.keyEnvelopes.map((envelope) => [
        envelope.recipientAccountId,
        envelope,
    ]));
    return existing.ownerAccountId === input.accountId
        && existing.displayName === input.displayName.trim()
        && existing.kind === input.kind
        && existing.encryptionMode === input.encryptionMode
        && isDeepStrictEqual(readStoredContentWithHomeCopy(input.resourceId, existing.storedContent), input.storedContent)
        && hasSameStringSet(existing.accountGrants.map((grant) => grant.accountId), recipients)
        && hasSameStringSet(existing.teamGrants.map((grant) => grant.teamId), teams)
        && hasSameStringSet(existing.groupGrants.map((grant) => grant.teamGroupId), groups)
        && hasSameStringSet([...existingEnvelopesByRecipient.keys()], requestedEnvelopes.map(envelope => envelope.recipientAccountId))
        && requestedEnvelopes.every((requested) => {
            const persisted = existingEnvelopesByRecipient.get(requested.recipientAccountId);
            return persisted !== undefined
                && persisted.recipientContentPublicKeyFingerprint === requested.recipientContentPublicKeyFingerprint
                && persisted.encryptedDataKey.byteLength === requested.encryptedDataKey.byteLength
                && timingSafeEqual(persisted.encryptedDataKey, requested.encryptedDataKey);
        });
}

/** Creates one owner-controlled resource and its explicit grant tuples. */
export async function createSavedSecretResourceInTx(
    tx: Tx,
    input: CreateSavedSecretResourceInput,
): Promise<SavedSecretResourceServiceResult<{ resourceId: string; revision: number }>> {
    const result = await writeSavedSecretResourceInTx(tx, input);
    if (!result.ok) return result;
    const { resourceId, revision } = result.value;
    return { ok: true, value: { resourceId, revision } };
}

async function writeSavedSecretResourceInTx(
    tx: Tx,
    input: CreateSavedSecretResourceInput,
): Promise<SavedSecretResourceServiceResult<{ resourceId: string; revision: number; created: boolean }>> {
    if (!isSavedSecretCreateInputValid(input)) return { ok: false, error: "invalid_resource" };
    const recheckAudience = await acquireSavedSecretCreationAccountsInTx(tx, { accountId: input.accountId, resources: [input] });
    const owner = await tx.account.findUnique({ where: { id: input.accountId }, select: { id: true, encryptionMode: true } });
    if (!owner) return { ok: false, error: "resource_not_found" };
    if (input.encryptionMode === "e2ee" && owner.encryptionMode !== "e2ee") return { ok: false, error: "recipient_mode_unsupported" };
    if (input.encryptionMode === "e2ee"
        && !(input.keyEnvelopes ?? []).some((envelope) => envelope.recipientAccountId === input.accountId)) {
        return { ok: false, error: "invalid_resource" };
    }
    if (input.encryptionMode === "plain" && (input.keyEnvelopes?.length ?? 0) > 0) {
        return { ok: false, error: "invalid_resource" };
    }
    const recipients = [...new Set(input.accountGrants ?? [])].filter((accountId) => accountId !== input.accountId);
    const teams = [...new Set(input.teamGrants ?? [])];
    const groups = [...new Set(input.groupGrants ?? [])];
    const requestedEnvelopes = input.keyEnvelopes ?? [];
    const existing = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId },
        select: savedSecretResourceCreateReceiptSelect,
    });
    if (existing) {
        return matchesSavedSecretCreateReceipt(input, existing, recipients, teams, groups, requestedEnvelopes)
            ? { ok: true, value: { resourceId: input.resourceId, revision: existing.revision, created: false } }
            : { ok: false, error: "resource_changed" };
    }
    if (input.encryptionMode === "plain" && owner.encryptionMode === "e2ee") {
        // Explicit owner-only disclosure for consented hosted credential readers.
        const linkedLogin = input.storedContent.t === 'plain' && input.storedContent.v.v === 3;
        const consents = hostedWorkerConsents(input.storedContent);
        if (consents.length === 0 || consents.some(grant => !isHostedWorkerConsentAllowedOnE2eeAccount(grant, linkedLogin))
            || recipients.length || teams.length || groups.length) return { ok: false, error: "account_mode_mismatch" };
    }
    const consentRefusal = await admitHostedWorkerConsentWriteInTx(tx, {
        ...input, ownerMode: owner.encryptionMode, hasOtherAudience: Boolean(recipients.length || teams.length || groups.length),
    });
    if (consentRefusal) return { ok: false, error: consentRefusal };
    const envelopeRecipients = [...new Set(
        requestedEnvelopes.map((envelope) => envelope.recipientAccountId),
    )];
    if (!await isSavedSecretAudienceEligibleInTx(tx, {
        ownerAccountId: input.accountId,
        accountIds: recipients.filter((accountId) => accountId !== input.accountId),
        teamIds: teams,
        groupIds: groups,
        ...(input.authentication ? { authentication: input.authentication } : {}),
    })) {
        return { ok: false, error: "forbidden" };
    }
    // All recipient Accounts, Teams, and Groups were already verified live and
    // non-archived by `isSavedSecretAudienceEligibleInTx` above; owner was loaded
    // at entry and E2EE envelope recipients are validated against `authorized` below.
    const authorizedRecipientIds = await resolveSavedSecretAudienceAccountIdsInTx(tx, {
        ownerAccountId: input.accountId,
        accountIds: recipients,
        teamIds: teams,
        groupIds: groups,
    });
    const recipientIds = [...new Set([...authorizedRecipientIds, ...envelopeRecipients])];
    if (input.encryptionMode === "e2ee") {
        const authorized = new Set(authorizedRecipientIds);
        if (envelopeRecipients.some((accountId) => !authorized.has(accountId))) {
            return { ok: false, error: "invalid_resource" };
        }
        const recipientRows = await readExplicitResourceRecipientAccountsInTx(tx, envelopeRecipients);
        const recipientRowsById = new Map(recipientRows.map((account) => [account.id, account]));
        if (readSavedSecretRecipientEnvelopeRejection(requestedEnvelopes, recipientRowsById) !== null) {
            return { ok: false, error: "invalid_resource" };
        }
    }
    const resource = await tx.savedSecretResource.create({
        data: {
            ...savedSecretResourceCreateData(input),
            accountGrants: recipients.length ? { create: recipients.map((accountId) => ({ accountId, createdByAccountId: input.accountId })) } : undefined,
            teamGrants: teams.length ? { create: teams.map((teamId) => ({ teamId, createdByAccountId: input.accountId })) } : undefined,
            groupGrants: groups.length ? { create: groups.map((teamGroupId) => ({ teamGroupId, createdByAccountId: input.accountId })) } : undefined,
            keyEnvelopes: requestedEnvelopes.length ? {
                createMany: {
                    data: requestedEnvelopes.map((envelope) => ({
                        recipientAccountId: envelope.recipientAccountId,
                        encryptedDataKey: copyBytes(envelope.encryptedDataKey),
                        recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
                    })),
                },
            } : undefined,
        },
        select: { id: true, revision: true },
    });
    await recheckAudience();
    await markResourceChangedForAccounts(tx, input.resourceId, resource.revision, [input.accountId, ...recipientIds]);
    return { ok: true, value: { resourceId: resource.id, revision: resource.revision, created: true } };
}

export type PromoteSavedSecretResourceInput = CreateSavedSecretResourceInput & Readonly<{
    expectedSettingsVersion?: number;
    nextSettings: AccountSettingsStoredContentEnvelope | null;
    referenceCensus: SavedSecretPromoteReferenceCensusV1;
    profileMutations: readonly ProfileRowMutationV1[];
    catalogMutations?: SavedSecretCatalogMutationsV1;
    additionalSavedSecretResources?: readonly Omit<CreateSavedSecretResourceInput, 'accountId' | 'authentication'>[];
    personalSecretPromotions?: SavedSecretPersonalPromotionsV1;
    /** Client-opened exact Preset/snapshot replacements for a personal-source promotion. */
    opaquePresetRewrites?: SavedSecretOpaquePresetRewritesV1;
    remoteHostMutation?: RemoteHostCatalogRowMutationV1;
    notificationChannelMutation?: NotificationChannelCatalogMutationV1;
    /** The Connected Account credential that references the created resources; same rollback boundary. */
    connectedAccountCredentialMutation?: NonNullable<SharedSavedSecretPromoteWireInputV1['connectedAccountCredentialMutation']>;
}>;

export type SetSavedSecretResourceGrantsInput = Readonly<{
    accountId: string;
    authentication?: TeamOperationAuthenticationContext;
    resourceId: string;
    expectedRevision: number;
    accountGrants: readonly string[];
    teamGrants: readonly string[];
    groupGrants: readonly string[];
    keyEnvelopes?: readonly SavedSecretRecipientEnvelopeInput[];
}>;

export async function setSavedSecretGrantAutomationScopeInTx(tx: Tx, input: SavedSecretGrantAutomationScopeInputV1 & Readonly<{
    accountId: string;
    authentication: TeamOperationAuthenticationContext;
}>): Promise<SavedSecretResourceServiceResult<{ resourceId: string; revision: number }>> {
    const { resourceId, expectedRevision, accountId, authentication, automationScope: { grant, allowed } } = input;
    const resource = await tx.savedSecretResource.findUnique({
        where: { id: resourceId }, select: { ownerAccountId: true, revision: true },
    });
    if (!resource) return { ok: false, error: 'resource_not_found' };
    if (resource.ownerAccountId !== accountId) {
        const actor = grant.kind === 'account' || !await isServerFeatureEnabledForHome('teams', { tx })
            ? null : await resolveTeamActorContextInTx(tx, { teamId: grant.teamId, actorAccountId: accountId });
        if (!actor || !resolveTeamCredentialCapabilities({ ...actor, teamArchivedAt: actor.team.archivedAt }).manageCredentials
            || !(await qualifyTeamOperationAuthenticationInTx(tx, { ...authentication, context: actor })).ok) {
            return { ok: false, error: 'forbidden' };
        }
    }
    if (resource.revision !== expectedRevision) return { ok: false, error: 'resource_changed' };
    const readAudience = async () => [accountId, ...await listAuthorizedAccountIdsForResourceInTx(tx, resourceId)];
    const recheckAudience = await acquireSavedSecretPublicationAccountsInTx(tx, resource.ownerAccountId, readAudience, 'serializing');
    const locked = await tx.savedSecretResource.updateMany({
        where: { id: resourceId, ownerAccountId: resource.ownerAccountId, revision: expectedRevision },
        data: { revision: expectedRevision },
    });
    if (locked.count !== 1) return { ok: false, error: 'resource_changed' };
    await recheckAudience();
    const data = { allowTeamAutomations: allowed };
    const where = { resourceId, allowTeamAutomations: { not: allowed } };
    const changed = grant.kind === 'account'
        ? await tx.savedSecretAccountGrant.updateMany({ where: { ...where, accountId: grant.accountId }, data })
        : grant.kind === 'team'
            ? await tx.savedSecretTeamGrant.updateMany({ where: { ...where, teamId: grant.teamId }, data })
            : await tx.savedSecretGroupGrant.updateMany({
                where: { ...where, teamGroupId: grant.groupId, teamGroup: { teamId: grant.teamId } }, data,
            });
    if (changed.count > 0) {
        await markAccountsChanged(tx, { accountIds: await readAudience(), kind: 'savedSecretResource', entityId: resourceId });
    } else {
        const existing = grant.kind === 'account'
            ? await tx.savedSecretAccountGrant.count({ where: { resourceId, accountId: grant.accountId } })
            : grant.kind === 'team'
                ? await tx.savedSecretTeamGrant.count({ where: { resourceId, teamId: grant.teamId } })
                : await tx.savedSecretGroupGrant.count({ where: { resourceId, teamGroupId: grant.groupId, teamGroup: { teamId: grant.teamId } } });
        if (existing === 0) return { ok: false, error: 'resource_not_found' };
    }
    return { ok: true, value: { resourceId, revision: expectedRevision } };
}

export async function setSavedSecretResourceGrantsInTx(
    tx: Tx,
    input: SetSavedSecretResourceGrantsInput,
): Promise<SavedSecretResourceServiceResult<{ resourceId: string; revision: number }>> {
    const existing = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId },
        select: { ownerAccountId: true, revision: true, encryptionMode: true },
    });
    if (!existing) return { ok: false, error: "resource_not_found" };
    if (existing.ownerAccountId !== input.accountId) return { ok: false, error: await refuseSavedSecretNonOwnerInTx(tx, input) };
    if (existing.revision !== input.expectedRevision) return { ok: false, error: "resource_changed" };

    const accountIds = [...new Set(input.accountGrants)].filter((id) => id !== input.accountId);
    const teamIds = [...new Set(input.teamGrants)];
    const groupIds = [...new Set(input.groupGrants)];
    const recheckAudience = await acquireSavedSecretPublicationAccountsInTx(tx, input.accountId, async () => [
        ...await listAuthorizedAccountIdsForResourceInTx(tx, input.resourceId),
        ...await resolveSavedSecretAudienceAccountIdsInTx(tx, { ownerAccountId: input.accountId, accountIds, teamIds, groupIds }),
    ], 'serializing');
    if (!await isSavedSecretAudienceEligibleInTx(tx, {
        ownerAccountId: input.accountId,
        accountIds,
        teamIds,
        groupIds,
        ...(input.authentication ? { authentication: input.authentication } : {}),
    })) return { ok: false, error: "forbidden" };

    const [before, after] = await Promise.all([
        listAuthorizedAccountIdsForResourceInTx(tx, input.resourceId),
        resolveSavedSecretAudienceAccountIdsInTx(tx, {
            ownerAccountId: input.accountId,
            accountIds,
            teamIds,
            groupIds,
        }),
    ]);
    const envelopes = input.keyEnvelopes ?? [];
    if (existing.encryptionMode === "plain" && envelopes.length > 0) {
        return { ok: false, error: "invalid_resource" };
    }
    if (existing.encryptionMode === "e2ee") {
        const afterSet = new Set(after);
        if (envelopes.some((envelope) => !afterSet.has(envelope.recipientAccountId))) {
            return { ok: false, error: "invalid_resource" };
        }
        const recipientRows = envelopes.length === 0 ? [] : await readExplicitResourceRecipientAccountsInTx(tx, envelopes.map(envelope => envelope.recipientAccountId));
        const recipientRowsById = new Map(recipientRows.map((account) => [account.id, account]));
        if (readSavedSecretRecipientEnvelopeRejection(envelopes, recipientRowsById) !== null) {
            return { ok: false, error: "invalid_resource" };
        }
    }
    const updated = await tx.savedSecretResource.updateMany({
        where: {
            id: input.resourceId,
            ownerAccountId: input.accountId,
            revision: input.expectedRevision,
        },
        data: { revision: { increment: 1 } },
    });
    if (updated.count !== 1) return { ok: false, error: "resource_changed" };
    await recheckAudience();
    const existingAccounts = await tx.savedSecretAccountGrant.findMany({ where: { resourceId: input.resourceId }, select: { accountId: true } });
    const existingTeams = await tx.savedSecretTeamGrant.findMany({ where: { resourceId: input.resourceId }, select: { teamId: true } });
    const existingGroups = await tx.savedSecretGroupGrant.findMany({ where: { resourceId: input.resourceId }, select: { teamGroupId: true } });
    const keepAccountIds = new Set(accountIds);
    const keepTeamIds = new Set(teamIds);
    const keepGroupIds = new Set(groupIds);
    const removedAccounts = existingAccounts.map((row) => row.accountId).filter((id) => !keepAccountIds.has(id));
    const removedTeams = existingTeams.map((row) => row.teamId).filter((id) => !keepTeamIds.has(id));
    const removedGroups = existingGroups.map((row) => row.teamGroupId).filter((id) => !keepGroupIds.has(id));
    for (const chunk of portableQueryChunks({ values: removedAccounts, bindingsPerValue: 1, fixedBindings: 2 })) {
        await tx.savedSecretAccountGrant.deleteMany({ where: { resourceId: input.resourceId, accountId: { in: [...chunk] } } });
    }
    for (const chunk of portableQueryChunks({ values: removedTeams, bindingsPerValue: 1, fixedBindings: 2 })) {
        await tx.savedSecretTeamGrant.deleteMany({ where: { resourceId: input.resourceId, teamId: { in: [...chunk] } } });
    }
    for (const chunk of portableQueryChunks({ values: removedGroups, bindingsPerValue: 1, fixedBindings: 2 })) {
        await tx.savedSecretGroupGrant.deleteMany({ where: { resourceId: input.resourceId, teamGroupId: { in: [...chunk] } } });
    }
    if (existing.encryptionMode === "e2ee") {
        const keepEnvelopeRecipients = new Set(after);
        const existingEnvelopes = await tx.savedSecretResourceKeyEnvelope.findMany({
            where: { resourceId: input.resourceId },
            select: { recipientAccountId: true },
        });
        const removedEnvelopeRecipients = existingEnvelopes
            .map((row) => row.recipientAccountId)
            .filter((id) => !keepEnvelopeRecipients.has(id));
        for (const chunk of portableQueryChunks({ values: removedEnvelopeRecipients, bindingsPerValue: 1, fixedBindings: 2 })) {
            await tx.savedSecretResourceKeyEnvelope.deleteMany({
                where: { resourceId: input.resourceId, recipientAccountId: { in: [...chunk] } },
            });
        }
    }
    const retainedAccountIds = new Set(existingAccounts.map(row => row.accountId));
    const retainedTeamIds = new Set(existingTeams.map(row => row.teamId));
    const retainedGroupIds = new Set(existingGroups.map(row => row.teamGroupId));
    const addedAccounts = accountIds.filter(id => !retainedAccountIds.has(id));
    const addedTeams = teamIds.filter(id => !retainedTeamIds.has(id));
    const addedGroups = groupIds.filter(id => !retainedGroupIds.has(id));
    for (const chunk of portableQueryChunks({ values: addedAccounts, bindingsPerValue: 3, fixedBindings: 0 })) {
        await tx.savedSecretAccountGrant.createMany({
            data: chunk.map((accountId) => ({
                resourceId: input.resourceId,
                accountId,
                createdByAccountId: input.accountId,
            })),
        });
    }
    for (const chunk of portableQueryChunks({ values: addedTeams, bindingsPerValue: 3, fixedBindings: 0 })) {
        await tx.savedSecretTeamGrant.createMany({
            data: chunk.map((teamId) => ({
                resourceId: input.resourceId,
                teamId,
                createdByAccountId: input.accountId,
            })),
        });
    }
    for (const chunk of portableQueryChunks({ values: addedGroups, bindingsPerValue: 3, fixedBindings: 0 })) {
        await tx.savedSecretGroupGrant.createMany({
            data: chunk.map((teamGroupId) => ({
                resourceId: input.resourceId,
                teamGroupId,
                createdByAccountId: input.accountId,
            })),
        });
    }
    await upsertSavedSecretResourceKeyEnvelopesInTx(tx, input.resourceId, envelopes);
    await markResourceChangedForAccounts(
        tx,
        input.resourceId,
        input.expectedRevision + 1,
        [...new Set([...before, ...after])],
        { dropEnvironmentGrants: removedAccounts.length > 0 || removedTeams.length > 0 || removedGroups.length > 0 },
    );
    return { ok: true, value: { resourceId: input.resourceId, revision: input.expectedRevision + 1 } };
}

export async function repairSavedSecretResourceKeyEnvelopesInTx(
    tx: Tx,
    input: Readonly<{
        accountId: string;
        resourceId: string;
        expectedRevision: number;
        keyEnvelopes: readonly SavedSecretRecipientEnvelopeInput[];
        authentication?: TeamOperationAuthenticationContext;
    }>,
): Promise<SavedSecretResourceServiceResult<{ resourceId: string; revision: number }>> {
    const resource = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId },
        select: { ownerAccountId: true, encryptionMode: true, revision: true },
    });
    if (!resource) return { ok: false, error: "resource_not_found" };
    if (resource.ownerAccountId !== input.accountId) return { ok: false, error: await refuseSavedSecretNonOwnerInTx(tx, input) };
    if (resource.revision !== input.expectedRevision) return { ok: false, error: "resource_changed" };
    if (resource.encryptionMode !== "e2ee" || input.keyEnvelopes.length === 0) {
        return { ok: false, error: "invalid_resource" };
    }
    await acquireSavedSecretPublicationAccountsInTx(tx, input.accountId, async () => [input.accountId,
        ...input.keyEnvelopes.map(envelope => envelope.recipientAccountId)], 'serializing');
    // Acquire the resource-row write lock without advancing the content/audience
    // revision. Concurrent grant/update/delete transactions serialize here, so
    // the eligibility and key checks below belong to this exact revision.
    const current = await tx.savedSecretResource.updateMany({
        where: {
            id: input.resourceId,
            ownerAccountId: input.accountId,
            revision: input.expectedRevision,
            encryptionMode: "e2ee",
        },
        data: { revision: input.expectedRevision },
    });
    if (current.count !== 1) return { ok: false, error: "resource_changed" };
    const recipientIds = input.keyEnvelopes.map((envelope) => envelope.recipientAccountId);
    const authorizedIds = new Set(await listAuthorizedAccountIdsForResourceInTx(tx, input.resourceId));
    if (recipientIds.some((accountId) => !authorizedIds.has(accountId))) {
        return { ok: false, error: "recipient_changed" };
    }
    const recipients = await readExplicitResourceRecipientAccountsInTx(tx, recipientIds, { status: "active" });
    const rejection = readSavedSecretRecipientEnvelopeRejection(
        input.keyEnvelopes,
        new Map(recipients.map((recipient) => [recipient.id, recipient])),
    );
    // Repair publishes a recoverable answer where creation only says "invalid":
    // the owner device is expected to re-read the census and reseal.
    if (rejection !== null) {
        return {
            ok: false,
            error: rejection === "key_unavailable" ? "recipient_key_unavailable"
                : rejection === "unknown_recipient" || rejection === "fingerprint_mismatch" ? "recipient_changed"
                    : "invalid_resource",
        };
    }
    await upsertSavedSecretResourceKeyEnvelopesInTx(tx, input.resourceId, input.keyEnvelopes);
    await markResourceChangedForAccounts(tx, input.resourceId, resource.revision, [input.accountId, ...recipientIds]);
    return { ok: true, value: { resourceId: input.resourceId, revision: resource.revision } };
}

export type UpdateSavedSecretResourceInput = Readonly<{
    accountId: string;
    termsAcceptance?: HostedTermsAcceptance;
    env?: NodeJS.ProcessEnv;
    authentication?: TeamOperationAuthenticationContext;
    homeCloudCredentialConsentByOwner?: true;
    resourceId: string;
    expectedRevision: number;
    displayName: string;
    kind: "apiKey" | "token" | "password" | "other";
    storedContent: SavedSecretResourceStoredContentV1;
    /**
     * Explicit owner mode conversion (plan 10.08 §10.5/§11.0). Absent keeps the
     * current mode, so rename and value rotation are unchanged.
     */
    toMode?: "plain" | "e2ee";
    /** Owner and current-recipient envelopes, only for a Plain to E2EE conversion. */
    keyEnvelopes?: readonly SavedSecretRecipientEnvelopeInput[];
    /**
     * Only the Account-mode migration transaction sets this. The Account row
     * still holds the source mode until the migration's final step, so the
     * admitted target mode and the verified target content key stand in for
     * the persisted owner mode and key; the route already admitted the target
     * against Home policy.
     */
    accountModeTransition?: SavedSecretAccountModeTransition;
}>;

export type SavedSecretAccountModeTransition = Readonly<{
    toMode: "plain" | "e2ee";
    ownerContentPublicKeyFingerprint: string | null;
    targetRecipient?: VerifiedOtherResourceRecipientV1;
}>;

/**
 * Rewrites the owner's resource content, and — when the owner asks for it —
 * the mode that content is stored in.
 *
 * Rename, value rotation and mode conversion are the same content write under
 * the same revision CAS, so the resource keeps its id, references, grants and
 * audience across a conversion and advances exactly one revision. The mode the
 * write lands in decides which stored container is correct, so a mode/content
 * mismatch stays rejected in every arm.
 */
export type SavedSecretResourceUpdateResult =
    | SavedSecretResourceServiceResult<{ resourceId: string; revision: number }>
    | Readonly<SavedSecretBackupRekeyRequiredV1 & { ok: false }>;

async function readSavedSecretBackupReplacementRefusalInTx(tx: Tx, input: UpdateSavedSecretResourceInput): Promise<
    Readonly<SavedSecretBackupRekeyRequiredV1 & { ok: false }> | null
> {
    const uses = (await readDeploymentSavedSecretUsesInTx(tx)).flatMap(environment => {
        const capture = environment.captures?.find(capture => capture.resourceId === input.resourceId
            && capture.revision === input.expectedRevision);
        if (!capture) return [];
        const backups = capture.requiredBindings?.filter(binding => binding.purpose === 'backupDestination');
        // Older prepared callers could omit all routing, including a repository password use.
        // Only an exact matched resource/revision acquires this incomplete-use meaning.
        const role = backups?.some(binding => binding.role === 'repositoryPassword') ? 'repositoryPassword' as const
            : backups === undefined || backups.some(binding => binding.role === undefined) ? 'unknown' as const : null;
        return role ? [{ environmentId: environment.environmentId, projectSourceId: environment.projectSourceId, role }] : [];
    });
    if (uses.length === 0) return null;
    const access = await resolveProjectSourcesAccessInTx(tx, input.accountId, uses.map(use => use.projectSourceId), input.authentication);
    const backups: SavedSecretBackupRekeyRequiredV1['backups'] = [];
    let hasOtherBackups = false;
    for (const use of uses) {
        if (access.get(use.projectSourceId)?.ok) backups.push({ environmentId: use.environmentId, role: use.role });
        else hasOtherBackups = true;
    }
    return { ok: false, error: 'backup_rekey_required', backups, hasOtherBackups };
}

export async function updateSavedSecretResourceInTx(
    tx: Tx,
    input: UpdateSavedSecretResourceInput,
): Promise<SavedSecretResourceUpdateResult> {
    const ownership = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId },
        select: { ownerAccountId: true },
    });
    if (!ownership) return { ok: false, error: "resource_not_found" };
    if (ownership.ownerAccountId !== input.accountId) return { ok: false, error: await refuseSavedSecretNonOwnerInTx(tx, input) };
    // Existing-resource writers acquire their complete Account publication
    // cohort before the resource CAS. Serialize here too: no Account lock
    // upgrade while holding the Secret, and mode/key reads follow admission.
    const recheckAudience = await acquireSavedSecretPublicationAccountsInTx(tx, input.accountId,
        () => listAuthorizedAccountIdsForResourceInTx(tx, input.resourceId), 'serializing');
    const resource = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId },
        select: { ownerAccountId: true, encryptionMode: true, revision: true, storedContent: true },
    });
    if (!resource) return { ok: false, error: "resource_not_found" };
    if (resource.ownerAccountId !== input.accountId) return { ok: false, error: await refuseSavedSecretNonOwnerInTx(tx, input) };
    if (resource.revision !== input.expectedRevision) return { ok: false, error: "resource_changed" };
    const nextMode = input.toMode ?? resource.encryptionMode;
    if ((nextMode === "plain" && input.storedContent.t !== "plain")
        || (nextMode === "e2ee" && input.storedContent.t !== "encrypted")) {
        return { ok: false, error: "invalid_resource" };
    }
    if (input.storedContent.t === "plain"
        && (input.storedContent.v.name !== input.displayName.trim() || input.storedContent.v.kind !== input.kind)) {
        return { ok: false, error: "invalid_resource" };
    }
    const converting = input.toMode !== undefined && input.toMode !== resource.encryptionMode;
    const transition = input.accountModeTransition;
    // The person allows a key by itself, never along with an Account's change of mode.
    if (transition && input.storedContent.t === 'encrypted' && input.storedContent.homeCopy) return { ok: false, error: "invalid_resource" };
    const owner = await tx.account.findUnique({
        where: { id: input.accountId },
        select: SAVED_SECRET_RECIPIENT_ACCOUNT_SELECT,
    });
    if (!owner) return { ok: false, error: "resource_not_found" };
    const accountMode = transition?.toMode ?? owner.encryptionMode;
    const previousContent = readStoredContent(input.resourceId, resource.storedContent);
    const previousCopy = readHomeCloudCredentialCopy(previousContent);
    const previousRef = readHomeCloudConsentRef(previousContent);
    const nextRef = readHomeCloudConsentRef(input.storedContent);
    // An encrypted key keeps no copy from before: a save without one ends the Allow, for a new key, a new name and a
    // withdrawal alike. This Home must not carry it over either, as it can't tell whether the key is still the same.
    // The client reads a redacted record. A metadata edit keeps the previously
    // admitted copy, and removing the grant removes it in the same write.
    const nextContent = keepCloudSessionEntryMark(input.storedContent, previousContent);
    const storedContent = previousCopy && previousRef && nextRef && sameQualifiedConnectedAccountRef(previousRef, nextRef)
        && nextContent.t === 'plain' && nextContent.v.v === 3 && !nextContent.v.cloudSessionCredential
        ? { ...nextContent, v: { ...nextContent.v, cloudSessionCredential: previousCopy } } : nextContent;
    // Account.encryptionMode is the authority: on an E2EE Account a rename or
    // rotation never lands Plain, including on a shared resource a Plain-to-E2EE
    // switch left Plain; the client re-seals it to E2EE or the write is refused.
    // Exception (ORCH rulings 10-31, D1 and F1(b)): the owner's confirmed
    // Home-managed directive (`toMode: "plain"`) is a deliberate choice to let
    // the Home manage that secret. It is re-confirmed in place on every Plain
    // write, whether converting ("Make Home-managed") or keeping a Plain
    // resource Plain on rename/rotate ("Keep Home-managed"); nothing is stored.
    if (nextMode === "plain" && accountMode === "e2ee" && input.toMode !== "plain") return { ok: false, error: "account_mode_mismatch" };
    // A conversion is "subject to Home policy" (plan 10.08 §10.5): the Home's
    // storage policy decides which content mode it admits, with the same
    // decision Session storage applies. Rename and rotation in the existing
    // mode are not a conversion and stay outside it.
    // "Keep Home-managed" is the same owner choice as the conversion, so the
    // same Home policy decides it.
    const homeManagedChoice = input.toMode === "plain" && accountMode === "e2ee";
    // A Home that now requires encryption can still discard a previously admitted copy.
    const pureCloudWithdrawal = !converting && previousCopy !== undefined
        && sameStrictJsonValue(removeHomeCloudCredentialConsent(previousContent), storedContent);
    if ((converting || homeManagedChoice) && !pureCloudWithdrawal && !transition && input.toMode !== undefined && !isSessionEncryptionModeAllowedByStoragePolicy(
        readEncryptionFeatureEnv(process.env).storagePolicy,
        input.toMode,
    )) {
        return { ok: false, error: "forbidden" };
    }
    const envelopes = input.keyEnvelopes ?? [];
    // Recipient material travels only with a conversion into E2EE. Every other
    // envelope write stays with the census/repair owner, so this write never
    // becomes a second way to reseal a resource.
    if (envelopes.length > 0 && !(converting && nextMode === "e2ee")) {
        return { ok: false, error: "invalid_resource" };
    }
    const authorizedAccountIds = await listAuthorizedAccountIdsForResourceInTx(tx, input.resourceId);
    if (converting && nextMode === "e2ee") {
        if (accountMode !== "e2ee") return { ok: false, error: "recipient_mode_unsupported" };
        const authorized = new Set(authorizedAccountIds);
        if (envelopes.some((envelope) => !authorized.has(envelope.recipientAccountId))) {
            return { ok: false, error: "invalid_resource" };
        }
        if (transition) {
            if (transition.ownerContentPublicKeyFingerprint === null || readTargetOwnerRecipientEnvelopeRejectionV1({
                ownerAccountId: input.accountId,
                ownerContentPublicKeyFingerprint: transition.ownerContentPublicKeyFingerprint,
                targetRecipient: transition.targetRecipient,
                envelopes: envelopes.map((envelope) => ({
                    accountId: envelope.recipientAccountId,
                    encryptedDataKey: envelope.encryptedDataKey,
                    recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
                })),
            }) !== null) {
                return { ok: false, error: "invalid_resource" };
            }
        } else {
            // The owner must keep its own access, exactly as at creation; the
            // remaining recipients are prepared by the existing census/repair pass.
            if (!envelopes.some((envelope) => envelope.recipientAccountId === input.accountId)) {
                return { ok: false, error: "invalid_resource" };
            }
            const recipientRows = await readExplicitResourceRecipientAccountsInTx(tx, envelopes.map(envelope => envelope.recipientAccountId));
            const recipientRowsById = new Map(recipientRows.map((account) => [account.id, account]));
            if (readSavedSecretRecipientEnvelopeRejection(envelopes, recipientRowsById) !== null) {
                return { ok: false, error: "invalid_resource" };
            }
        }
    }
    // The admitted Account migration re-seals the same value in either direction.
    // Public mode conversion or replacement cannot supply this internal transition authority.
    if (!transition) {
        const backupRefusal = await readSavedSecretBackupReplacementRefusalInTx(tx, input);
        if (backupRefusal) return backupRefusal;
        const consentRefusal = await admitHostedWorkerConsentWriteInTx(tx, {
            ...input, storedContent, ownerMode: accountMode, hasOtherAudience: authorizedAccountIds.some(id => id !== input.accountId),
        }, previousContent);
        if (consentRefusal) return { ok: false, error: consentRefusal };
    }
    // The same receipt answers both: a withdrawn Allow also takes the entry Happier made for it.
    const updated = !transition && await deleteSpentCloudSessionEntryInTx(tx, { resourceId: input.resourceId,
        ownerAccountId: input.accountId, revision: input.expectedRevision, content: storedContent })
        ? { count: 1 } : await tx.savedSecretResource.updateMany({
        where: { id: input.resourceId, ownerAccountId: input.accountId, revision: input.expectedRevision },
        data: {
            displayName: input.displayName.trim(),
            kind: input.kind,
            storedContent: storeContent(input.resourceId, storedContent),
            ...(converting ? { encryptionMode: nextMode } : {}),
            revision: { increment: 1 },
        },
    });
    if (updated.count !== 1) return { ok: false, error: "resource_changed" };
    await recheckAudience();
    if (converting) {
        // Envelopes belong to the mode the resource is now in: a Plain resource
        // keeps none, and a converted E2EE one keeps exactly what this write
        // sealed. Grants, audience and the resource id are untouched.
        await tx.savedSecretResourceKeyEnvelope.deleteMany({
            where: {
                resourceId: input.resourceId,
                ...(envelopes.length > 0
                    ? { recipientAccountId: { notIn: envelopes.map((envelope) => envelope.recipientAccountId) } }
                    : {}),
            },
        });
        await upsertSavedSecretResourceKeyEnvelopesInTx(tx, input.resourceId, envelopes);
    }
    if (!transition && accountMode === 'e2ee' && !previousCopy && !readHomeCloudCredentialCopy(storedContent)) {
        // A held Saved Secret can change without changing its Connected Account revision.
        await withdrawHomeCloudCredentialCopiesInTx(tx, { ownerAccountId: input.accountId, heldSecretResourceId: input.resourceId });
    }
    await markResourceChangedForAccounts(tx, input.resourceId, input.expectedRevision + 1, authorizedAccountIds,
        { dropEnvironmentGrants: Boolean(transition) || pureCloudWithdrawal });
    return { ok: true, value: { resourceId: input.resourceId, revision: input.expectedRevision + 1 } };
}

/**
 * The Account-mode migration step for Saved Secrets (F1, ORCH 10-31).
 *
 * Every resource the Account owns with no Account, Team or Group grant is
 * resealed to the target mode in the migration transaction, so it commits or
 * aborts with the credential reseal and the Account mode flip. The census is
 * this owner's: the directive must name exactly those resources, otherwise the
 * migration is refused and nothing stays behind server-readable. Shared
 * resources keep their mode; their next write re-seals them under the Account
 * mode rule in `updateSavedSecretResourceInTx`. Each reseal goes through that
 * one resource writer with the transition authority; the server never opens
 * E2EE material.
 */
export async function migrateSavedSecretResourcesForAccountModeInTx(tx: Tx, input: Readonly<{
    accountId: string;
    fromMode: "plain" | "e2ee";
    toMode: "plain" | "e2ee";
    ownerContentPublicKeyFingerprint: string | null;
    targetRecipient?: VerifiedOtherResourceRecipientV1;
    directive: AccountEncryptionMigrateSavedSecretResourcesDirectiveV1 | undefined;
}>): Promise<Readonly<{ status: "applied" | "migration_incomplete" | "invalid_content" }>> {
    const owned = await tx.savedSecretResource.findMany({
        where: {
            ownerAccountId: input.accountId,
            encryptionMode: input.fromMode,
            accountGrants: { none: {} },
            teamGrants: { none: {} },
            groupGrants: { none: {} },
        },
        select: { id: true, displayName: true, kind: true },
    });
    const items = input.directive?.items ?? [];
    const ownedById = new Map(owned.map((row) => [row.id, row]));
    if (items.length !== owned.length || items.some((item) => !ownedById.has(item.resourceId))) {
        return { status: "migration_incomplete" };
    }
    for (const item of items) {
        const row = ownedById.get(item.resourceId)!;
        if (row.kind !== "apiKey" && row.kind !== "token" && row.kind !== "password" && row.kind !== "other") {
            return { status: "invalid_content" };
        }
        let keyEnvelopes: SavedSecretRecipientEnvelopeInput[] = [];
        if (item.ownerKeyEnvelope) {
            const encryptedDataKey = privacyKit.decodeBase64(item.ownerKeyEnvelope.encryptedDataKey);
            keyEnvelopes = [{
                recipientAccountId: item.ownerKeyEnvelope.recipientAccountId,
                encryptedDataKey,
                recipientContentPublicKeyFingerprint: item.ownerKeyEnvelope.recipientContentPublicKeyFingerprint,
            }];
        }
        const result = await updateSavedSecretResourceInTx(tx, {
            accountId: input.accountId,
            resourceId: item.resourceId,
            expectedRevision: item.expectedRevision,
            displayName: row.displayName,
            kind: row.kind,
            storedContent: item.storedContent,
            toMode: input.toMode,
            keyEnvelopes,
            accountModeTransition: {
                toMode: input.toMode,
                ownerContentPublicKeyFingerprint: input.ownerContentPublicKeyFingerprint,
                targetRecipient: input.targetRecipient,
            },
        });
        if (!result.ok) return { status: result.error === "resource_changed" ? "migration_incomplete" : "invalid_content" };
    }
    if (input.fromMode === 'e2ee' && input.toMode === 'plain') {
        await withdrawHomeCloudCredentialCopiesInTx(tx, { ownerAccountId: input.accountId });
    }
    return { status: "applied" };
}

type SavedSecretCatalogReferenceFacets = Pick<SavedSecretReferenceCatalogsV1,
    'mcp' | 'acp' | 'providerConnections' | 'connectedConfigurations' | 'connectedPurposes' | 'registrySources'>;
type SavedSecretCatalogCapturedContents = Partial<Record<keyof SavedSecretCatalogRevisionsV1,
    Readonly<{ revision: number | 'absent'; content: unknown | null }>>>;

function savedSecretCatalogCaptureError(row: Readonly<{ status: string; revision?: number }>, capture: number | 'absent' | undefined) {
    if (row.status !== 'present' && row.status !== 'absent' && row.status !== 'deleted') return 'references_invalid' as const;
    const revision = row.status === 'absent' ? 'absent' : row.revision;
    return revision === (capture ?? 'absent') ? null : 'references_conflict' as const;
}

/**
 * Closed domain arms reuse their complete stored-envelope owners before census admission.
 * E2EE payload inventory stays client-declared; visible envelope carriers cannot be skipped.
 */
async function readSavedSecretCatalogCensusInTx(tx: Tx, input: Readonly<{
    accountId: string; accountMode: 'plain' | 'e2ee'; captures?: Partial<SavedSecretCatalogRevisionsV1>; destinationOnly?: boolean;
}>): Promise<SavedSecretResourceServiceResult<{
    catalogs: SavedSecretCatalogReferenceFacets; contents: SavedSecretCatalogCapturedContents;
}>> {
    const catalogs: { -readonly [K in keyof SavedSecretCatalogReferenceFacets]: SavedSecretCatalogReferenceFacets[K] } = {};
    const contents: SavedSecretCatalogCapturedContents = {};
    if (!input.destinationOnly || input.captures?.mcp !== undefined) {
        const row = await readMcpServerCatalogRowInTx(tx, input);
        const error = savedSecretCatalogCaptureError(row, input.captures?.mcp);
        if (error) return { ok: false, error };
        if (row.status === 'present') {
            if (!parseMcpServerCatalogMigrationContentV1(row.content)) return { ok: false, error: 'references_invalid' };
            contents.mcp = { revision: row.revision, content: row.content };
            if (input.accountMode === 'plain') {
                const opened = openMcpServerCatalogContentV1({ mode: 'plain', material: null, content: row.content });
                if (opened.status !== 'opened') return { ok: false, error: 'references_invalid' };
                catalogs.mcp = opened.catalog;
            }
        } else if (row.status === 'deleted') { catalogs.mcp = null; contents.mcp = { revision: row.revision, content: null }; }
        else contents.mcp = { revision: 'absent', content: null };
    }
    if (!input.destinationOnly || input.captures?.acp !== undefined) {
        const row = await readConfiguredAgentCatalogRowInTx(tx, input);
        const error = savedSecretCatalogCaptureError(row, input.captures?.acp);
        if (error) return { ok: false, error };
        if (row.status === 'present') {
            if (listAcpCatalogEnvelopeSavedSecretDiagnosticsV1(row.content).length > 0) return { ok: false, error: 'references_invalid' };
            contents.acp = { revision: row.revision, content: row.content };
            if (input.accountMode === 'plain') {
                const opened = openAcpCatalogContentV1({ mode: 'plain', material: null, content: row.content });
                if (opened.status !== 'opened') return { ok: false, error: 'references_invalid' };
                catalogs.acp = opened.record;
            }
        } else if (row.status === 'deleted') { catalogs.acp = null; contents.acp = { revision: row.revision, content: null }; }
        else contents.acp = { revision: 'absent', content: null };
    }
    if (!input.destinationOnly || input.captures?.providerConnections !== undefined) {
        const row = await readProviderConnectionsRowInTx(tx, input);
        const error = savedSecretCatalogCaptureError(row, input.captures?.providerConnections);
        if (error) return { ok: false, error };
        if (row.status === 'present') {
            if (!parseProviderConnectionsMigrationContentV1(row.content)) return { ok: false, error: 'references_invalid' };
            contents.providerConnections = { revision: row.revision, content: row.content };
            if (input.accountMode === 'plain') {
                const opened = openProviderConnectionsContentV1({ mode: 'plain', material: null, content: row.content });
                if (opened.status !== 'opened') return { ok: false, error: 'references_invalid' };
                catalogs.providerConnections = opened.catalog;
            }
        } else if (row.status === 'deleted') { catalogs.providerConnections = null; contents.providerConnections = { revision: row.revision, content: null }; }
        else contents.providerConnections = { revision: 'absent', content: null };
    }
    if (!input.destinationOnly || input.captures?.connectedConfigurations !== undefined) {
        const row = await readConnectedAccountCatalogRowInTx(tx, { accountId: input.accountId, key: 'configurations' });
        const error = savedSecretCatalogCaptureError(row, input.captures?.connectedConfigurations);
        if (error) return { ok: false, error };
        if (row.status === 'present') {
            if (!parseConnectedAccountCatalogMigrationContentV1(row.content, 'configurations')) return { ok: false, error: 'references_invalid' };
            contents.connectedConfigurations = { revision: row.revision, content: row.content };
            if (input.accountMode === 'plain') {
                const opened = openConnectedAccountCatalogContentV1({ key: 'configurations', mode: 'plain', material: null, content: row.content });
                if (opened.status !== 'opened' || opened.record.key !== 'configurations') return { ok: false, error: 'references_invalid' };
                catalogs.connectedConfigurations = opened.record.value;
            }
        } else if (row.status === 'deleted') { catalogs.connectedConfigurations = null; contents.connectedConfigurations = { revision: row.revision, content: null }; }
        else contents.connectedConfigurations = { revision: 'absent', content: null };
    }
    if (!input.destinationOnly || input.captures?.connectedPurposes !== undefined) {
        const row = await readConnectedAccountCatalogRowInTx(tx, { accountId: input.accountId, key: 'purposes' });
        const error = savedSecretCatalogCaptureError(row, input.captures?.connectedPurposes);
        if (error) return { ok: false, error };
        if (row.status === 'present') {
            if (!parseConnectedAccountCatalogMigrationContentV1(row.content, 'purposes')) return { ok: false, error: 'references_invalid' };
            contents.connectedPurposes = { revision: row.revision, content: row.content };
            if (input.accountMode === 'plain') {
                const opened = openConnectedAccountCatalogContentV1({ key: 'purposes', mode: 'plain', material: null, content: row.content });
                if (opened.status !== 'opened' || opened.record.key !== 'purposes') return { ok: false, error: 'references_invalid' };
                catalogs.connectedPurposes = opened.record.value;
            }
        } else if (row.status === 'deleted') { catalogs.connectedPurposes = null; contents.connectedPurposes = { revision: row.revision, content: null }; }
        else contents.connectedPurposes = { revision: 'absent', content: null };
    }
    if (!input.destinationOnly || input.captures?.registrySources !== undefined) {
        const row = await readPromptLibraryRowInTx(tx, { accountId: input.accountId, key: 'registry-sources' });
        const error = savedSecretCatalogCaptureError(row, input.captures?.registrySources);
        if (error) return { ok: false, error };
        if (row.status === 'present') {
            contents.registrySources = { revision: row.revision, content: row.content };
            if (input.accountMode === 'plain') {
                if (row.content.t !== 'plain' || row.content.v.key !== 'registry-sources') return { ok: false, error: 'references_invalid' };
                catalogs.registrySources = row.content.v.value;
            }
        } else if (row.status === 'deleted') { catalogs.registrySources = null; contents.registrySources = { revision: row.revision, content: null }; }
        else contents.registrySources = { revision: 'absent', content: null };
    }
    return { ok: true, value: { catalogs, contents } };
}

/** The Account fence serializes Settings, Profile CRUD and this resource write. */
export async function readSavedSecretReferenceCensusInTx(tx: Tx, input: Readonly<{
    accountId: string; authentication?: TeamOperationAuthenticationContext; expectedSettingsVersion: number; referenceCensus: SavedSecretReferenceCensusV1;
}>): Promise<SavedSecretResourceServiceResult<{
    rows: readonly ProfileRowV1[]; settingsContent: AccountSettingsStoredContentEnvelope | null;
    profileControl: ProfileTransferControlV1 | null;
    artifactsById: ReadonlyMap<string, ArtifactSharingResourceV1>;
    catalogs: SavedSecretCatalogReferenceFacets;
    catalogContents: SavedSecretCatalogCapturedContents;
    remoteHostRecords?: SavedSecretReferenceCatalogsV1['remoteHostRecords'];
    remoteHostResourceRefs: readonly string[];
    notificationChannelResourceRefs: readonly string[];
}>> {
    const parsed = SavedSecretReferenceCensusV1Schema.safeParse(input.referenceCensus);
    if (!parsed.success) return { ok: false, error: 'references_invalid' };
    const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, input.accountId, "content", { includeSettings: true });
    if (fence.status !== 'ready') return { ok: false, error: 'settings_invalid' };
    if (fence.account.currentness.encryptionMode !== parsed.data.accountMode) return { ok: false, error: 'references_conflict' };
    if (fence.account.settingsVersion !== input.expectedSettingsVersion) return { ok: false, error: 'settings_conflict' };
    const catalogs = await readSavedSecretCatalogCensusInTx(tx, { accountId: input.accountId,
        accountMode: parsed.data.accountMode, captures: parsed.data.catalogs });
    if (!catalogs.ok) return catalogs;
    const remoteHosts = await validateRemoteHostReferenceCensusInTx(tx, { accountId: input.accountId, capture: parsed.data.remoteHosts });
    if (remoteHosts.status !== 'ready') return { ok: false, error: remoteHosts.status === 'references-conflict' ? 'references_conflict' : 'references_invalid' };
    const notificationChannels = await validateNotificationChannelReferenceCensusInTx(tx, { accountId: input.accountId, capture: parsed.data.notificationChannels });
    if (notificationChannels.status !== 'ready') return { ok: false, error: notificationChannels.status === 'references-conflict' ? 'references_conflict' : 'references_invalid' };
    const control = await readProfileTransferControlInTx(tx, { accountId: input.accountId });
    if (control.status !== 'present' && control.status !== 'deleted' && control.status !== 'absent') {
        return { ok: false, error: 'references_invalid' };
    }
    if ((control.status === 'absent' ? 'absent' : control.revision) !== (parsed.data.profileTransferRevision ?? 'absent')) {
        return { ok: false, error: 'references_conflict' };
    }
    const profiles = await validateProfileReferenceCensusInTx(tx, { accountId: input.accountId,
        referenceGuardRevision: parsed.data.profiles.referenceGuardRevision, rows: parsed.data.profiles.rows,
        expectedAccountMode: parsed.data.accountMode });
    if (profiles.status !== 'ready') return { ok: false,
        error: profiles.status === 'reference-conflict' ? 'references_conflict' : 'references_invalid' };
    try {
        const settingsContent = parsed.data.accountMode === 'plain'
            ? openPlainAccountSettingsDbValue({ accountId: input.accountId, dbValue: fence.account.settings })
            : fence.account.settings ? { t: 'encrypted' as const, c: fence.account.settings } : null;
        const profileControl = control.status === 'present' && control.envelope.t === 'plain' ? control.envelope.v : null;
        const capturedArtifacts = new Map((parsed.data.artifacts ?? []).map(artifact => [artifact.artifactId, artifact]));
        const reachedArtifacts = new Set<string>();
        let artifactFailure: 'references_conflict' | 'references_invalid' | null = null;
        const readCapturedArtifact = async (artifactId: string): Promise<ArtifactSharingResourceV1 | null> => {
            reachedArtifacts.add(artifactId);
            const captured = capturedArtifacts.get(artifactId);
            if (!captured) { artifactFailure = 'references_conflict'; return null; }
            const current = await readArtifactForCallerInTx(tx, { actorAccountId: input.accountId, artifactId,
                authentication: sessionAccessAuthenticationFromTeamOperation(input.authentication) });
            if (!current.ok || current.artifact.headerVersion !== captured.headerVersion
                || current.artifact.bodyVersion !== captured.bodyVersion) {
                artifactFailure = 'references_conflict'; return null;
            }
            if (current.artifact.encryptionMode !== 'plain') {
                // The admitted E2EE client opens its captured Artifact. The
                // server checks only its real access and exact revisions.
                if (parsed.data.accountMode === 'plain') artifactFailure = 'references_invalid';
                return null;
            }
            const resource = projectPlainArtifactSharingResourceV1(current.artifact);
            if (!resource || !readLaunchProfileArtifactForReferenceCensusV1(resource)) { artifactFailure = 'references_invalid'; return null; }
            return resource;
        };
        let artifactsById: ReadonlyMap<string, ArtifactSharingResourceV1>;
        if (parsed.data.accountMode === 'plain') {
            const raw = settingsContent?.t === 'plain' ? settingsContent.v : {};
            const source = profileControl && resolveProfileCatalogAuthorityV1({ rawSettings: raw, control: profileControl }) === 'destination'
                ? removeTransferredProfileSourcesV1(raw, listTransferredProfileIdsV1(profileControl)) : raw;
            artifactsById = await loadAiLaunchProfileArtifacts([
                ...profiles.rows.flatMap(row => row.content?.t === 'plain' ? [row.content.v] : []),
                ...(Array.isArray(source.profiles) ? source.profiles : []),
            ], { read: readCapturedArtifact });
            if (reachedArtifacts.size !== capturedArtifacts.size) return { ok: false, error: 'references_conflict' };
        } else {
            const opened = new Map<string, ArtifactSharingResourceV1>();
            for (const artifactId of capturedArtifacts.keys()) {
                const resource = await readCapturedArtifact(artifactId);
                if (resource) opened.set(artifactId, resource);
            }
            artifactsById = opened;
        }
        if (artifactFailure) return { ok: false, error: artifactFailure };
        return { ok: true, value: { rows: profiles.rows, settingsContent, profileControl, artifactsById,
            catalogs: catalogs.value.catalogs, catalogContents: catalogs.value.contents,
            remoteHostRecords: remoteHosts.remoteHostRecords, remoteHostResourceRefs: remoteHosts.resourceRefs,
            notificationChannelResourceRefs: notificationChannels.resourceRefs } };
    } catch {
        return { ok: false, error: 'settings_invalid' };
    }
}

/**
 * History's caller holds its current Account/Settings/control fences. This
 * read-only proof admits only a characterized source identity's real, usable,
 * owner-controlled destination at the captured revision; it never opens E2EE.
 */
async function readSavedSecretHistoryResourceValueInTx(tx: Tx, input: Readonly<{
    resourceId: string; expectedRevision: number;
}>): Promise<string | null> {
    const row = await tx.savedSecretResource.findUnique({ where: { id: input.resourceId },
        select: { revision: true, encryptionMode: true, storedContent: true } });
    if (!row || row.revision !== input.expectedRevision || row.encryptionMode !== 'plain') return null;
    const content = readStoredContent(input.resourceId, row.storedContent);
    return content?.t === 'plain' && content.v.v === 1 ? content.v.value : null;
}

export type SavedSecretHistoryProofReads = Readonly<{
    resources: Map<string, ReturnType<typeof readSavedSecretResourcesForAccountInTx>>;
    values: Map<string, ReturnType<typeof readSavedSecretHistoryResourceValueInTx>>;
}>;
export function createSavedSecretHistoryProofReads(): SavedSecretHistoryProofReads { return { resources: new Map(), values: new Map() }; }

export async function validateSavedSecretHistoryTransferProofsInTx(tx: Tx, input: Readonly<{
    accountId: string; transfers: readonly AccountSettingsHistorySavedSecretTransferV1[];
    recordedContent?: AccountSettingsStoredContentEnvelope | null;
    /** Shared by one batch, so many versions with the same secrets read them once. */
    reads?: SavedSecretHistoryProofReads;
}>): Promise<Readonly<{ status: 'ready' | 'conflict' | 'invalid' }>> {
    const sourceIds = new Set<string>();
    for (const transfer of input.transfers) {
        const parsed = AccountSettingsHistorySavedSecretTransferV1Schema.safeParse(transfer);
        if (!parsed.success) return { status: 'invalid' };
        try {
            const source = 'savedSecretId' in parsed.data
                ? { kind: 'personal-saved-secret' as const, secretId: parsed.data.savedSecretId } : parsed.data.source;
            const resourceId = deriveSavedSecretImportResourceIdV1({ accountId: input.accountId, source });
            if (sourceIds.has(resourceId) || resourceId !== transfer.resourceId) return { status: 'invalid' };
            sourceIds.add(resourceId);
        } catch {
            return { status: 'invalid' };
        }
    }
    if (input.transfers.length === 0) return { status: 'ready' };
    const reads = input.reads ?? createSavedSecretHistoryProofReads();
    const resourceKey = JSON.stringify([...sourceIds].sort());
    const pendingResources = reads.resources.get(resourceKey) ?? readSavedSecretResourcesForAccountInTx(tx, input.accountId, undefined, [...sourceIds]);
    reads.resources.set(resourceKey, pendingResources);
    const resources = await pendingResources;
    const readValue = (transfer: AccountSettingsHistorySavedSecretTransferV1) => {
        const key = JSON.stringify([transfer.resourceId, transfer.expectedRevision]);
        const pending = reads.values.get(key) ?? readSavedSecretHistoryResourceValueInTx(tx, transfer);
        reads.values.set(key, pending);
        return pending;
    };
    for (const transfer of input.transfers) {
        const ref = formatSharedSavedSecretRefV1(transfer.resourceId);
        const resource = resources.find(candidate => 'ref' in candidate && candidate.ref === ref);
        if (!resource || !('ref' in resource)) return { status: 'conflict' };
        if (resource.relationship !== 'owner' || !resource.capabilities.use) return { status: 'invalid' };
        if (resource.revision !== transfer.expectedRevision) return { status: 'conflict' };
        if ('source' in transfer && transfer.source.kind === 'remote-host-ssh-credential' && input.recordedContent == null)
            return { status: 'invalid' };
        if ('source' in transfer && transfer.source.kind === 'remote-host-ssh-credential' && input.recordedContent?.t === 'plain') {
            const raw = input.recordedContent.v.remoteHostsV1;
            if (!isCompleteRetainedRemoteHostCatalogV1(raw)) return { status: 'invalid' };
            const inventory = readRetainedRemoteHostCatalogV1(raw);
            const source = transfer.source;
            const host = inventory.status === 'ready' ? inventory.hosts.find(host => host.id === source.hostId) : null;
            const secret = host?.ssh[source.slot === 'password' ? 'passwordEnc' : 'identityPrivateKeyEnc'];
            if (secret == null) return { status: 'invalid' };
            // Opaque nested E2EE material retains the existing exact client proof boundary.
            const value = decryptSecretValueWithKeysV1(secret, []);
            if (value !== null && resource.encryptionMode === 'plain'
                && await readValue(transfer) !== value) return { status: 'invalid' };
        }
        if ('source' in transfer && transfer.source.kind === 'notification-channel-signing-secret' && input.recordedContent?.t === 'plain') {
            // An unreadable neighbor stays recorded; this proof is about the one webhook that moved.
            const inventory = readLegacyNotificationChannelInventoryV1(input.recordedContent.v);
            const source = transfer.source;
            const channel = inventory.status !== 'unavailable' ? inventory.channels.find(channel => channel.id === source.channelId) : null;
            if (channel?.kind !== 'webhook' || channel.signingSecret == null) return { status: 'invalid' };
            const value = decryptSecretValueWithKeysV1(channel.signingSecret, []);
            if (value !== null && resource.encryptionMode === 'plain'
                && await readValue(transfer) !== value) return { status: 'invalid' };
        }
    }
    return { status: 'ready' };
}

export async function deleteSavedSecretResourceInTx(
    tx: Tx,
    input: Readonly<{ accountId: string; resourceId: string; expectedRevision: number; authentication?: TeamOperationAuthenticationContext;
        expectedSettingsVersion: number; referenceCensus: SavedSecretReferenceCensusV1; onlyIfUnshared?: true;
        managedResourceDispositions?: readonly ManagedResourceDispositionV1[] }>,
): Promise<SavedSecretResourceDeleteResult> {
    const existing = await tx.savedSecretResource.findUnique({
        where: { id: input.resourceId },
        select: { ownerAccountId: true, revision: true,
            accountGrants: { select: { accountId: true } }, teamGrants: { select: { teamId: true } },
            groupGrants: { select: { teamGroupId: true } } },
    });
    if (!existing) return { ok: false, error: "resource_not_found" };
    if (existing.ownerAccountId !== input.accountId) return { ok: false, error: await refuseSavedSecretNonOwnerInTx(tx, input) };
    if (existing.revision !== input.expectedRevision) return { ok: false, error: "resource_changed" };
    if (input.onlyIfUnshared && (existing.accountGrants.length || existing.teamGrants.length || existing.groupGrants.length)) {
        return { ok: false, error: "resource_in_use" };
    }
    // Retain the grant identities so terminal validation can still see Team or
    // group audience growth after the resource and its grant rows are deleted.
    // Deletion reads the Account reference census in a Serializable transaction.
    // Serialize publication at entry so unrelated Account sequence
    // updates cannot repeatedly invalidate its snapshot during that census.
    const recheckAudience = await acquireSavedSecretPublicationAccountsInTx(tx, input.accountId, () => resolveSavedSecretAudienceAccountIdsInTx(tx, {
        ownerAccountId: input.accountId, accountIds: existing.accountGrants.map(grant => grant.accountId),
        teamIds: existing.teamGrants.map(grant => grant.teamId), groupIds: existing.groupGrants.map(grant => grant.teamGroupId),
    }), 'serializing');
    const resources = await readManagedResourceDependenciesInTx(tx, { kind: "saved-secret", resourceId: input.resourceId });
    if (!acceptsManagedResourceDispositions(resources, input.managedResourceDispositions)) {
        return { ok: false, error: "managed_resources_review_required", resources };
    }
    const census = await readSavedSecretReferenceCensusInTx(tx, input);
    if (!census.ok) return census;
    const referenceCandidate = `${SHARED_SAVED_SECRET_REF_V1_PREFIX}${input.resourceId}`;
    const deploymentReferences = await readDeploymentSavedSecretReferenceStatesInTx(tx, [input.resourceId]);
    if (deploymentReferences.get(input.resourceId) !== 'unreferenced') return { ok: false, error: 'resource_in_use' };
    // A Connected Account credential holding this resource as its key keeps it in use.
    if ((await listQualifiedConnectedAccountCredentialSavedSecretResourceIdsInTx(tx, input.accountId)).has(input.resourceId)) {
        return { ok: false, error: 'resource_in_use' };
    }
    if (census.value.notificationChannelResourceRefs.includes(referenceCandidate)) return { ok: false, error: 'resource_in_use' };
    if (census.value.remoteHostResourceRefs.includes(referenceCandidate)) return { ok: false, error: 'resource_in_use' };
    // Preset and retained Managed Machine bodies are opaque at Home. A
    // keyholding caller's complete capture can still refuse a destructive
    // delete without asking this service to parse either carrier.
    if ((input.referenceCensus.opaquePresetReferences?.presets.length ?? 0) > 0
        || (input.referenceCensus.opaquePresetReferences?.snapshots.length ?? 0) > 0) {
        return { ok: false, error: 'resource_in_use' };
    }
    // Plain references are derived from the real stored payload, never the
    // caller's projection. E2EE is opened and classified by the captured client.
    if (input.referenceCensus.accountMode === 'plain') {
        try {
            const settings = census.value.settingsContent?.t === 'plain' ? census.value.settingsContent.v : {};
            const profileRecords = census.value.rows.flatMap(row => row.content?.t === 'plain' ? [row.content.v] : []);
            // Recovery can target a retained invalid opaque identity. This is
            // a conservative reference search, not a producer of valid refs.
            if (listAccountSettingsSavedSecretReferences(settings, referenceCandidate, { ...census.value.catalogs, profileRecords,
                profileControl: census.value.profileControl, artifactsById: census.value.artifactsById,
                remoteHostRecords: census.value.remoteHostRecords }).length > 0) {
                return { ok: false, error: 'resource_in_use' };
            }
        } catch {
            return { ok: false, error: 'references_invalid' };
        }
    }
    const guard = await advanceProfileReferenceGuardInTx(tx, { accountId: input.accountId,
        expectedRevision: input.referenceCensus.profiles.referenceGuardRevision });
    if (guard.status !== 'updated') return { ok: false, error: guard.status === 'conflict' ? 'references_conflict' : 'references_invalid' };
    const authorizedAccountIds = await listAuthorizedAccountIdsForResourceInTx(tx, input.resourceId);
    const deleted = await tx.savedSecretResource.deleteMany({
        where: { id: input.resourceId, ownerAccountId: input.accountId, revision: input.expectedRevision },
    });
    if (deleted.count !== 1) throw new SavedSecretResourceTransactionAbort('resource_changed');
    await recheckAudience();
    await markResourceChangedForAccounts(tx, input.resourceId, input.expectedRevision + 1, authorizedAccountIds);
    return { ok: true, value: { resourceId: input.resourceId } };
}

const savedSecretCatalogMutationKeys = ['mcp', 'acp', 'providerConnections', 'connectedConfigurations', 'connectedPurposes', 'registrySources'] as const;

function rejectSavedSecretCatalogMutation(result: Readonly<{ status: string }>): void {
    if (result.status !== 'updated') throw new SavedSecretResourceTransactionAbort(result.status === 'conflict'
        ? 'references_conflict' : result.status === 'settings-conflict' ? 'settings_conflict' : 'references_invalid');
}

/** The domain transaction remains the only catalog writer and resource-reference classifier. */
async function mutateSavedSecretCatalogsInTx(tx: Tx, input: Readonly<{
    accountId: string; authentication?: TeamOperationAuthenticationContext; mutations: SavedSecretCatalogMutationsV1;
    savedSecretRefs?: ReadonlyMap<string, string>;
}>): Promise<Partial<SavedSecretCatalogRevisionsV1>> {
    const actor = { accountId: input.accountId, authentication: input.authentication };
    const revisions: Partial<SavedSecretCatalogRevisionsV1> = {};
    const capture = (key: keyof SavedSecretCatalogRevisionsV1, result: Readonly<{ status: string; revision?: number }>) => {
        rejectSavedSecretCatalogMutation(result);
        if (result.revision === undefined) throw new SavedSecretResourceTransactionAbort('references_invalid');
        revisions[key] = result.revision;
    };
    if (input.mutations.mcp) {
        capture('mcp', await mutateMcpServerCatalogRowInTx(tx, { ...actor, mutation: input.mutations.mcp }));
    }
    if (input.mutations.acp) {
        const mutation = input.mutations.acp;
        if (mutation.expectedRevision === 'absent' && mutation.source && mutation.sourceSettingsVersion !== undefined) {
            capture('acp', await transferConfiguredAgentCatalogSourceInTx(tx, { ...actor,
                mutation: { ...mutation, expectedRevision: 'absent', source: mutation.source, sourceSettingsVersion: mutation.sourceSettingsVersion },
                savedSecretRefs: input.savedSecretRefs }));
        } else capture('acp', await mutateConfiguredAgentCatalogRowInTx(tx, { ...actor, ...mutation }));
    }
    if (input.mutations.providerConnections) {
        capture('providerConnections', await mutateProviderConnectionsRowInTx(tx, { ...actor, ...input.mutations.providerConnections }));
    }
    if (input.mutations.connectedConfigurations) {
        capture('connectedConfigurations', await mutateConnectedAccountCatalogRowInTx(tx,
            { ...actor, key: 'configurations', ...input.mutations.connectedConfigurations }));
    }
    if (input.mutations.connectedPurposes) {
        capture('connectedPurposes', await mutateConnectedAccountCatalogRowInTx(tx,
            { ...actor, key: 'purposes', ...input.mutations.connectedPurposes }));
    }
    if (input.mutations.registrySources) {
        const mutation = input.mutations.registrySources;
        capture('registrySources', await mutatePromptLibraryRowInTx(tx, { ...actor, key: 'registry-sources', ...mutation }));
    }
    return revisions;
}

function savedSecretPromotionResources(input: PromoteSavedSecretResourceInput): readonly CreateSavedSecretResourceInput[] {
    return [input, ...(input.additionalSavedSecretResources ?? []).map(resource => ({ ...resource,
        accountId: input.accountId, authentication: input.authentication,
        termsAcceptance: input.termsAcceptance, env: input.env }))];
}

async function validateNotificationPromotionReferencesInTx(tx: Tx, input: PromoteSavedSecretResourceInput,
    mutation: NotificationChannelCatalogMutationV1): Promise<boolean> {
    return validateSavedSecretResourceReferencesInTx(tx, { accountId: input.accountId, authentication: input.authentication,
        references: mutation.savedSecretRevisions.map(capture => capture.resourceRef),
        savedSecretRevisions: mutation.savedSecretRevisions.map(capture => {
            const parsed = parseSavedSecretRefV1(capture.resourceRef);
            if (parsed.kind !== 'shared_resource') throw new Error('Non-resource notification reference');
            return { resourceId: parsed.resourceId, expectedRevision: capture.revision };
        }) });
}

async function validatePersonalPromotionSourcesInTx(tx: Tx, input: PromoteSavedSecretResourceInput, removesSettingsSources = false,
    catalogs?: SavedSecretCatalogReferenceFacets, savedSecretRefs?: ReadonlyMap<string, string>): Promise<boolean> {
    if (!input.personalSecretPromotions?.length && !removesSettingsSources) return true;
    if (input.personalSecretPromotions?.length && input.opaquePresetRewrites === undefined) return false;
    const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, input.accountId, "content", { includeSettings: true });
    if (fence.status !== 'ready') return false;
    // Encrypted Settings remain the admitted client's captured source declaration.
    const settings = fence.account.currentness.encryptionMode === 'plain'
        ? openPlainAccountSettingsDbValue({ accountId: input.accountId, dbValue: fence.account.settings }) : null;
    const secrets = settings?.t === 'plain' && Array.isArray(settings.v.secrets) ? settings.v.secrets : [];
    const mapped = new Set(input.personalSecretPromotions?.map(promotion => promotion.personalSecretId) ?? []);
    if (settings?.t === 'plain' && [...mapped].some(id => !secrets.some(secret => secret !== null && typeof secret === 'object'
        && !Array.isArray(secret) && 'id' in secret && secret.id === id))) return false;
    const nextSecrets = input.nextSettings?.t === 'plain' && Array.isArray(input.nextSettings.v.secrets) ? input.nextSettings.v.secrets : [];
    const removed = removesSettingsSources ? secrets.flatMap(secret => secret !== null && typeof secret === 'object' && !Array.isArray(secret)
        && 'id' in secret && typeof secret.id === 'string' && !mapped.has(secret.id)
        && !nextSecrets.some(next => next !== null && typeof next === 'object' && !Array.isArray(next) && 'id' in next && next.id === secret.id)
        ? [secret.id] : []) : [];
    if (mapped.size === 0 && removed.length === 0) return true;
    if (catalogs?.registrySources) {
        const registrySources = catalogs.registrySources;
        if (registrySources.sources.some(source => source.token && removed.includes(source.token.secretRef)
            && !savedSecretRefs?.has(source.token.secretRef))) return false;
        let rewritten: SavedSecretReferenceCatalogsV1 = { profileRecords: [], registrySources };
        for (const [sourceRef, targetRef] of savedSecretRefs ?? []) {
            rewritten = rewriteSavedSecretReferenceCatalogsV1(rewritten, sourceRef, targetRef);
        }
        if (!sameStrictJsonValue(rewritten.registrySources, registrySources)) {
            const proposed = input.catalogMutations?.registrySources?.content;
            if (proposed?.t !== 'plain' || proposed.v.key !== 'registry-sources'
                || !sameStrictJsonValue(proposed.v.value, rewritten.registrySources)) return false;
        }
    }
    // Preset/setup content remains opaque here. Its keyholding caller supplies
    // exact replacement carriers; the transaction applies them below.
    return true;
}

/**
 * The caller has already opened and resealed private bodies. This transaction
 * owns only their currentness, authority, recipient admission, and atomic
 * persistence; it never discovers or interprets a sealed reference itself.
 */
async function rewritePromotedOpaquePresetReferencesInTx(tx: Tx, input: PromoteSavedSecretResourceInput): Promise<void> {
    const rewrites = input.opaquePresetRewrites;
    if (!rewrites) return;
    for (const source of rewrites.presets) {
        let result: Awaited<ReturnType<typeof rewriteMachinePresetContentInTx>>;
        try {
            result = await rewriteMachinePresetContentInTx(tx, {
                context: { accountId: input.accountId, ...(input.authentication ? { authentication: input.authentication } : {}) },
                presetId: source.presetId,
                expectedRevision: source.expectedRevision,
                replacement: source.replacement,
            });
        } catch (error) {
            if (error instanceof ManagedMachineError) throw new SavedSecretResourceTransactionAbort('references_invalid');
            throw error;
        }
        if (result.kind === 'not_found' || result.kind === 'conflict') {
            throw new SavedSecretResourceTransactionAbort('references_conflict');
        }
        // Capture produces changed-only source bodies. A no-op means the
        // submitted private mapping was not the exact body the caller opened.
        if (result.revision !== source.expectedRevision + 1) {
            throw new SavedSecretResourceTransactionAbort('references_invalid');
        }
    }
    if (rewrites.snapshots.length === 0) return;

    const rows = await tx.managedMachine.findMany({ where: {
        id: { in: rewrites.snapshots.map((rewrite) => rewrite.managedId) },
        custodianAccountId: input.accountId,
    } });
    if (rows.length !== rewrites.snapshots.length) throw new SavedSecretResourceTransactionAbort('references_conflict');
    const rowsById = new Map(rows.map((row) => [row.id, row]));
    for (const snapshot of rewrites.snapshots) {
        const row = rowsById.get(snapshot.managedId);
        if (!row || row.presetId !== snapshot.presetId) throw new SavedSecretResourceTransactionAbort('references_conflict');
        let stored: ReturnType<typeof readStoredOpaquePresetLaunch>;
        let projection: ReturnType<typeof projectManagedMachinePresetForRecipientV1>;
        try {
            stored = readStoredOpaquePresetLaunch(row.launch);
            projection = projectManagedMachinePresetForRecipientV1({
                content: stored.content,
                recipients: stored.recipients,
                recipientAccountId: input.accountId,
            });
        } catch {
            throw new SavedSecretResourceTransactionAbort('references_invalid');
        }
        if (stored.contentEncryptionMode !== snapshot.expectedContentEncryptionMode
            || !sameStrictJsonValue(projection.content, snapshot.expectedContent)
            || !sameStrictJsonValue(projection.recipientEnvelope, snapshot.expectedRecipientEnvelope)) {
            throw new SavedSecretResourceTransactionAbort('references_conflict');
        }
        let launch: ReturnType<typeof storeOpaquePresetLaunch>;
        try {
            launch = storeOpaquePresetLaunch({
                contentEncryptionMode: stored.contentEncryptionMode,
                content: snapshot.replacementContent,
                recipients: stored.recipients,
                ...(stored.controllerPoolId === undefined ? {} : { controllerPoolId: stored.controllerPoolId }),
            });
        } catch {
            throw new SavedSecretResourceTransactionAbort('references_invalid');
        }
        const updated = await tx.managedMachine.updateMany({ where: {
            id: row.id,
            custodianAccountId: input.accountId,
            launch: { equals: readManagedJsonEqualityOperand(row.launch) },
        }, data: { launch } });
        if (updated.count !== 1) throw new SavedSecretResourceTransactionAbort('references_conflict');
        await invalidateManagedMachineInTx(tx, row);
    }
}

/** Retry proof reads only the exact opaque envelopes committed by the first attempt. */
async function provePromotedOpaquePresetReferencesInTx(tx: Tx, input: PromoteSavedSecretResourceInput): Promise<SavedSecretResourceServiceResult<null>> {
    const rewrites = input.opaquePresetRewrites;
    if (!rewrites) return { ok: true, value: null };
    const sourceRows = rewrites.presets.length === 0 ? [] : await tx.managedMachinePreset.findMany({ where: {
        id: { in: rewrites.presets.map((rewrite) => rewrite.presetId) },
    } });
    const snapshotRows = rewrites.snapshots.length === 0 ? [] : await tx.managedMachine.findMany({ where: {
        id: { in: rewrites.snapshots.map((rewrite) => rewrite.managedId) },
        custodianAccountId: input.accountId,
    } });
    if (sourceRows.length !== rewrites.presets.length || snapshotRows.length !== rewrites.snapshots.length) {
        return { ok: false, error: 'references_conflict' };
    }
    const sourcesById = new Map(sourceRows.map((row) => [row.id, row]));
    for (const source of rewrites.presets) {
        const row = sourcesById.get(source.presetId);
        if (!row || row.revision !== source.expectedRevision + 1) return { ok: false, error: 'references_conflict' };
        try {
            const stored = readStoredOpaquePresetLaunch(row.launch);
            if (!sameStrictJsonValue(stored.content, source.replacement.content)
                || !sameStrictJsonValue(stored.recipients, source.replacement.recipients)) {
                return { ok: false, error: 'references_conflict' };
            }
        } catch {
            return { ok: false, error: 'references_conflict' };
        }
    }
    const snapshotsById = new Map(snapshotRows.map((row) => [row.id, row]));
    for (const snapshot of rewrites.snapshots) {
        const row = snapshotsById.get(snapshot.managedId);
        if (!row || row.presetId !== snapshot.presetId) return { ok: false, error: 'references_conflict' };
        try {
            const stored = readStoredOpaquePresetLaunch(row.launch);
            const projection = projectManagedMachinePresetForRecipientV1({
                content: stored.content,
                recipients: stored.recipients,
                recipientAccountId: input.accountId,
            });
            if (stored.contentEncryptionMode !== snapshot.expectedContentEncryptionMode
                || !sameStrictJsonValue(stored.content, snapshot.replacementContent)
                || !sameStrictJsonValue(projection.recipientEnvelope, snapshot.expectedRecipientEnvelope)) {
                return { ok: false, error: 'references_conflict' };
            }
        } catch {
            return { ok: false, error: 'references_conflict' };
        }
    }
    return { ok: true, value: null };
}

/** An owner-only promotion can validate all rows and publish its new resources in sets. */
function isOwnerOnlySavedSecretPromotion(resources: readonly CreateSavedSecretResourceInput[]): boolean {
    return resources.every(resource => !resource.accountGrants?.length && !resource.teamGrants?.length
        && !resource.groupGrants?.length && !hostedWorkerConsents(resource.storedContent).length
        && (resource.keyEnvelopes ?? []).every(envelope => envelope.recipientAccountId === resource.accountId));
}

async function settleOwnerOnlySavedSecretPromotionInTx(tx: Tx, accountId: string,
    resources: readonly CreateSavedSecretResourceInput[], operation: 'create' | 'prove',
): Promise<SavedSecretResourceServiceResult<readonly string[]>> {
    if (resources.length === 0) return { ok: true, value: [] };
    const ids = resources.map(resource => resource.resourceId);
    if (new Set(ids).size !== ids.length || resources.some(resource => !isSavedSecretCreateInputValid(resource))) {
        return { ok: false, error: 'invalid_resource' };
    }
    const owner = await tx.account.findUnique({ where: { id: accountId }, select: { encryptionMode: true } });
    if (!owner) return { ok: false, error: 'resource_not_found' };
    if (resources.some(resource => resource.encryptionMode === 'e2ee' && owner.encryptionMode !== 'e2ee')) {
        return { ok: false, error: 'recipient_mode_unsupported' };
    }
    if (resources.some(resource => resource.encryptionMode === 'e2ee'
        ? resource.keyEnvelopes?.length !== 1 : (resource.keyEnvelopes?.length ?? 0) !== 0)) {
        return { ok: false, error: 'invalid_resource' };
    }
    const existing = new Map<string, SavedSecretCreateReceipt>();
    for (const chunk of portableQueryChunks({ values: ids, bindingsPerValue: 1, fixedBindings: 0 })) {
        const rows = await tx.savedSecretResource.findMany({
            where: { id: { in: [...chunk] } }, select: savedSecretResourceCreateReceiptSelect,
        });
        for (const row of rows) existing.set(row.id, row);
    }
    if (operation === 'prove' && existing.size !== resources.length) return { ok: false, error: 'references_conflict' };
    const missing: CreateSavedSecretResourceInput[] = [];
    for (const resource of resources) {
        const row = existing.get(resource.resourceId);
        if (!row) {
            if (owner.encryptionMode !== resource.encryptionMode) return { ok: false, error: 'account_mode_mismatch' };
            missing.push(resource);
        } else if (row.revision !== 1 || !matchesSavedSecretCreateReceipt(resource, row, [], [], [], resource.keyEnvelopes ?? [])) {
            return { ok: false, error: 'resource_changed' };
        }
    }
    if (missing.length === 0) return { ok: true, value: [] };

    const envelopes = missing.flatMap(resource => (resource.keyEnvelopes ?? []).map(envelope => ({
        resourceId: resource.resourceId, recipientAccountId: envelope.recipientAccountId,
        encryptedDataKey: copyBytes(envelope.encryptedDataKey),
        recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
    })));
    if (envelopes.length > 0) {
        const recipients = await readExplicitResourceRecipientAccountsInTx(tx, [accountId]);
        const recipientsById = new Map(recipients.map(recipient => [recipient.id, recipient]));
        if (envelopes.some(envelope => readSavedSecretRecipientEnvelopeRejection([envelope], recipientsById) !== null)) {
            return { ok: false, error: 'invalid_resource' };
        }
    }
    for (const chunk of portableQueryChunks({ values: missing, bindingsPerValue: 9, fixedBindings: 0 })) {
        await tx.savedSecretResource.createMany({ data: chunk.map(savedSecretResourceCreateData) });
    }
    for (const chunk of portableQueryChunks({ values: envelopes, bindingsPerValue: 6, fixedBindings: 0 })) {
        await tx.savedSecretResourceKeyEnvelope.createMany({ data: [...chunk] });
    }
    const createdIds = missing.map(resource => resource.resourceId);
    await markAccountProjectionChanges(tx, 'savedSecretResource', new Map(createdIds.map(id => [id, [accountId]])));
    return { ok: true, value: createdIds };
}

async function createSavedSecretPromotionResourcesInTx(tx: Tx, input: PromoteSavedSecretResourceInput): Promise<readonly string[]> {
    const resources = savedSecretPromotionResources(input);
    if (isOwnerOnlySavedSecretPromotion(resources)) {
        const result = await settleOwnerOnlySavedSecretPromotionInTx(tx, input.accountId, resources, 'create');
        if (!result.ok) throw new SavedSecretResourceTransactionAbort(result.error);
        await rewritePromotedOpaquePresetReferencesInTx(tx, input);
        return result.value;
    }
    const created: string[] = [];
    for (const resource of resources) {
        const result = await writeSavedSecretResourceInTx(tx, resource);
        if (!result.ok) throw new SavedSecretResourceTransactionAbort(result.error);
        if (result.value.revision !== 1) throw new SavedSecretResourceTransactionAbort('resource_changed');
        if (result.value.created) created.push(result.value.resourceId);
    }
    await rewritePromotedOpaquePresetReferencesInTx(tx, input);
    return created;
}

/** A lost-response receipt can inspect existing resources, never create while proving a prior commit. */
async function proveSavedSecretPromotionResourcesInTx(tx: Tx, input: PromoteSavedSecretResourceInput): Promise<SavedSecretResourceServiceResult<null>> {
    const resources = savedSecretPromotionResources(input);
    if (isOwnerOnlySavedSecretPromotion(resources)) {
        const result = await settleOwnerOnlySavedSecretPromotionInTx(tx, input.accountId, resources, 'prove');
        return result.ok ? provePromotedOpaquePresetReferencesInTx(tx, input) : result;
    }
    const existing = await tx.savedSecretResource.count({ where: { id: { in: resources.map(resource => resource.resourceId) } } });
    if (existing !== resources.length) return { ok: false, error: 'references_conflict' };
    for (const resource of resources) {
        // All identities already exist: this canonical exact-retry branch is
        // read-only, so a refusal can safely return without rolling back writes.
        const result = await createSavedSecretResourceInTx(tx, resource);
        if (!result.ok) return result;
        if (result.value.revision !== 1) return { ok: false, error: 'resource_changed' };
    }
    const opaqueReferences = await provePromotedOpaquePresetReferencesInTx(tx, input);
    if (!opaqueReferences.ok) return opaqueReferences;
    return { ok: true, value: null };
}

async function promoteCatalogOnlySavedSecretResourcesInTx(tx: Tx, input: PromoteSavedSecretResourceInput,
    census: Extract<SavedSecretPromoteReferenceCensusV1, { scope: 'catalogs' }>, mutations: SavedSecretCatalogMutationsV1,
): Promise<SavedSecretResourceServiceResult<{ resourceId: string; settingsVersion: number; remoteHostRevision?: number; notificationChannelRevision?: number; catalogRevisions?: Partial<SavedSecretCatalogRevisionsV1>; connectedAccountCredential?: Readonly<{ credentialRevision: string; configurationRevision: string | null }> }>> {
    if (input.nextSettings !== null || input.profileMutations.length !== 0) return { ok: false, error: 'references_invalid' };
    let count = 0;
    const postCaptures: Partial<SavedSecretCatalogRevisionsV1> = {};
    const declaredReferences = new Set<string>();
    for (const key of savedSecretCatalogMutationKeys) {
        const mutation = mutations[key];
        const capture = census.catalogs[key];
        if (!mutation) {
            if (capture !== undefined) return { ok: false, error: 'references_invalid' };
            continue;
        }
        count += 1;
        if (typeof capture !== 'number' || mutation.expectedRevision !== capture || mutation.sourceSettingsVersion !== undefined
            || 'source' in mutation && mutation.source !== undefined) return { ok: false, error: 'references_invalid' };
        postCaptures[key] = capture + 1;
        (mutation.referencedSavedSecretIds ?? []).forEach(reference => declaredReferences.add(reference));
    }
    const remote = input.remoteHostMutation;
    if (remote) {
        if (census.remoteHosts?.revision !== remote.expectedRevision) return { ok: false, error: 'references_invalid' };
        count += 1;
        remote.referencedSavedSecretRevisions.forEach(capture => declaredReferences.add(formatSharedSavedSecretRefV1(capture.resourceId)));
    } else if (census.remoteHosts !== undefined) return { ok: false, error: 'references_invalid' };
    const notification = input.notificationChannelMutation;
    if (notification) {
        if (typeof notification.expectedRevision !== 'number' || notification.sourceSettingsVersion !== undefined
            || notification.settingsMutation !== undefined || census.notificationChannels?.revision !== notification.expectedRevision)
            return { ok: false, error: 'references_invalid' };
        count += 1;
        notification.savedSecretRevisions.forEach(capture => declaredReferences.add(capture.resourceRef));
    } else if (census.notificationChannels !== undefined) return { ok: false, error: 'references_invalid' };
    const credential = input.connectedAccountCredentialMutation;
    let connectedAccountCredential: Readonly<{ credentialRevision: string; configurationRevision: string | null }> | undefined;
    if (credential) {
        count += 1;
        (credential.savedSecretResourceIds ?? []).forEach(id => declaredReferences.add(formatSharedSavedSecretRefV1(id)));
    }
    const receiptValue = (settingsVersion: number) => ({ resourceId: input.resourceId, settingsVersion,
        ...(Object.keys(postCaptures).length ? { catalogRevisions: postCaptures } : {}),
        ...(remote ? { remoteHostRevision: typeof remote.expectedRevision === 'number' ? remote.expectedRevision + 1 : 0 } : {}),
        ...(notification ? { notificationChannelRevision: typeof notification.expectedRevision === 'number' ? notification.expectedRevision + 1 : 0 } : {}) });
    const resources = savedSecretPromotionResources(input);
    if (new Set(resources.map(resource => resource.resourceId)).size !== resources.length) return { ok: false, error: 'references_invalid' };
    let resourcesBound: boolean;
    try { resourcesBound = count === 0 || resources.every(resource => declaredReferences.has(formatSharedSavedSecretRefV1(resource.resourceId))); }
    catch { return { ok: false, error: 'invalid_resource' }; }
    const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, input.accountId, "content", { includeSettings: true });
    if (fence.status !== 'ready') return { ok: false, error: 'settings_invalid' };
    if (fence.account.currentness.encryptionMode !== census.accountMode) return { ok: false, error: 'references_conflict' };
    let current = await readSavedSecretCatalogCensusInTx(tx, { accountId: input.accountId, accountMode: census.accountMode,
        captures: census.catalogs, destinationOnly: true });
    if (remote) {
        const hostCensus = await validateRemoteHostReferenceCensusInTx(tx, { accountId: input.accountId, capture: census.remoteHosts });
        if (hostCensus.status !== 'ready') current = { ok: false, error: hostCensus.status === 'references-conflict' ? 'references_conflict' : 'references_invalid' };
    }
    if (notification) {
        const channelCensus = await validateNotificationChannelReferenceCensusInTx(tx, { accountId: input.accountId, capture: census.notificationChannels });
        if (channelCensus.status !== 'ready') current = { ok: false, error: channelCensus.status === 'references-conflict' ? 'references_conflict' : 'references_invalid' };
    }
    if (!current.ok) {
        if (current.error !== 'references_conflict') return current;
        const receipt = await readSavedSecretCatalogCensusInTx(tx, { accountId: input.accountId, accountMode: census.accountMode,
            captures: postCaptures, destinationOnly: true });
        if (!resourcesBound || !receipt.ok || savedSecretCatalogMutationKeys.some(key => mutations[key]
            && !sameStrictJsonValue(receipt.value.contents[key]?.content, mutations[key]!.content))) return current;
        if (remote) {
            const row = await readRemoteHostCatalogRowInTx(tx, { accountId: input.accountId });
            if (row.status !== 'present' || row.revision !== receiptValue(fence.account.settingsVersion).remoteHostRevision
                || !sameStrictJsonValue(row.content, remote.content)) return current;
        }
        if (notification) {
            const row = await readNotificationChannelCatalogInTx(tx, { accountId: input.accountId });
            if (row.status !== 'present' || row.revision !== receiptValue(fence.account.settingsVersion).notificationChannelRevision
                || !sameStrictJsonValue(row.content, notification.content)) return current;
        }
        const resourcesReceipt = await proveSavedSecretPromotionResourcesInTx(tx, input);
        if (!resourcesReceipt.ok) return resourcesReceipt;
        if (remote && !await validateSavedSecretResourceReferencesInTx(tx, { accountId: input.accountId, authentication: input.authentication,
            references: remote.referencedSavedSecretRevisions.map(capture => formatSharedSavedSecretRefV1(capture.resourceId)),
            savedSecretRevisions: remote.referencedSavedSecretRevisions.map(capture => ({ resourceId: capture.resourceId, expectedRevision: capture.revision })) })) return { ok: false, error: 'references_invalid' };
        if (notification && !await validateNotificationPromotionReferencesInTx(tx, input, notification)) return { ok: false, error: 'references_invalid' };
        for (const key of savedSecretCatalogMutationKeys) {
            const mutation = mutations[key];
            if (mutation && !await validateSavedSecretResourceReferencesInTx(tx, { accountId: input.accountId,
                authentication: input.authentication, references: mutation.referencedSavedSecretIds ?? [],
                savedSecretRevisions: mutation.savedSecretRevisions ?? [] })) return { ok: false, error: 'references_invalid' };
        }
        return { ok: true, value: receiptValue(fence.account.settingsVersion) };
    }
    if (!resourcesBound) return { ok: false, error: 'references_invalid' };
    if (!await validatePersonalPromotionSourcesInTx(tx, input)) return { ok: false, error: 'references_invalid' };
    const createdResources = await createSavedSecretPromotionResourcesInTx(tx, input);
    await mutateSavedSecretCatalogsInTx(tx, { accountId: input.accountId, authentication: input.authentication, mutations });
    if (remote) rejectSavedSecretCatalogMutation(await mutateRemoteHostCatalogRowInTx(tx, { accountId: input.accountId, authentication: input.authentication, ...remote }));
    if (notification) rejectSavedSecretCatalogMutation(await mutateNotificationChannelCatalogInTx(tx, { accountId: input.accountId, authentication: input.authentication, ...notification }));
    if (credential) {
        const createdSavedSecretResourceIds = createdResources.filter(resourceId => credential.savedSecretResourceIds?.includes(resourceId));
        // The promotion schema refuses held-key updates; they commit through the credential write.
        const written = await mutateQualifiedConnectedServiceCredentialInTx(tx, { accountId: input.accountId, ...credential,
            savedSecretResourceUpdates: undefined,
            createdSavedSecretResourceIds: createdSavedSecretResourceIds.length ? createdSavedSecretResourceIds : undefined });
        // `saved_secret_held`: the credential writer keeps one record per key; the edit rolls back with its new resource.
        if (written.status !== 'written') throw new SavedSecretResourceTransactionAbort(written.status === 'superseded' || written.status === 'saved_secret_held'
            ? 'references_conflict' : 'references_invalid');
        await recordConnectedServiceAccountProfileChange({
            tx, accountId: input.accountId, service: credential.ref.service,
            reason: credential.expectedCredentialRevision === null ? 'credential-create' : 'credential-replace',
        });
        connectedAccountCredential = { credentialRevision: written.credentialRevision, configurationRevision: written.configurationRevision };
    }
    return { ok: true, value: { ...receiptValue(fence.account.settingsVersion),
        ...(connectedAccountCredential ? { connectedAccountCredential } : {}) } };
}

/**
 * Commits the App's conversion against the exact captured Settings version.
 * The source remains available after every rejection or interrupted transaction.
 */
export async function upgradeAccountSettingsInTx(tx: Tx, input: Readonly<{
    accountId: string;
    authentication: TeamOperationAuthenticationContext;
    upgrade: AccountSettingsUpgradeInputV1;
    resources: readonly CreateSavedSecretResourceInput[];
}>): Promise<SavedSecretResourceServiceResult<{ settingsVersion: number }>> {
    const { accountId, authentication, upgrade, resources } = input;
    const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, accountId, 'content', { includeSettings: true });
    if (fence.status === 'account_not_found') return { ok: false, error: 'resource_not_found' };
    if (fence.status !== 'ready') return { ok: false, error: 'settings_invalid' };
    if (fence.account.settingsVersion !== upgrade.expectedSettingsVersion) return { ok: false, error: 'settings_conflict' };
    const mode = fence.account.currentness.encryptionMode;
    if ((upgrade.nextSettings.t === 'plain' ? 'plain' : 'e2ee') !== mode
        || resources.some(resource => resource.encryptionMode !== mode)) return { ok: false, error: 'account_mode_mismatch' };
    if (!isOwnerOnlySavedSecretPromotion(resources)) return { ok: false, error: 'forbidden' };

    const created = await settleOwnerOnlySavedSecretPromotionInTx(tx, accountId, resources, 'create');
    if (!created.ok) throw new SavedSecretResourceTransactionAbort(created.error);
    if (upgrade.catalogMutations) {
        let savedSecretRefs: Map<string, string> | undefined;
        if (upgrade.catalogMutations.acp && upgrade.nextSettings.t === 'plain') {
            const current = openPlainAccountSettingsDbValue({ accountId, dbValue: fence.account.settings });
            if (current?.t !== 'plain') throw new SavedSecretResourceTransactionAbort('settings_invalid');
            const source = readAcpCatalogTransferSourceV2({ rawSettings: current.v, sourceSettingsVersion: upgrade.expectedSettingsVersion });
            if (source.status !== 'ready' && source.status !== 'partial') throw new SavedSecretResourceTransactionAbort('settings_invalid');
            // An Agent whose secret the App could not convert names none here, and stays in Settings.
            const converted = new Set(upgrade.catalogMutations.acp.referencedSavedSecretIds);
            savedSecretRefs = new Map(source.references.map(({ secretId }) => [secretId, formatSharedSavedSecretRefV1(
                deriveSavedSecretImportResourceIdV1({ accountId, source: { kind: 'personal-saved-secret', secretId } }))] as const)
                .filter(([, ref]) => converted.has(ref)));
        }
        await mutateSavedSecretCatalogsInTx(tx, { accountId, authentication, mutations: upgrade.catalogMutations, savedSecretRefs });
    }
    if (upgrade.notificationChannelMutation) {
        rejectSavedSecretCatalogMutation(await mutateNotificationChannelCatalogInTx(tx,
            { accountId, authentication, ...upgrade.notificationChannelMutation }));
    }
    if (upgrade.profileMutations.length > 0) {
        rejectSavedSecretCatalogMutation(await mutateProfileRowsInTx(tx, { accountId, authentication,
            mutations: upgrade.profileMutations, expectedReferenceGuardRevision: upgrade.expectedProfileReferenceGuardRevision }));
    }
    if (upgrade.settingsHistory) {
        // The write below keeps the converted document as history too; a recorded version is never replaced by it.
        const converted = { accountId, version: upgrade.expectedSettingsVersion,
            settingsDbValue: fence.account.settings, encryptionMode: mode };
        await recordAccountSettingsSnapshotsForWrite({ tx, previous: converted, next: converted });
        const history = await mutateAccountSettingsHistorySnapshotsBatchInTx({ tx, accountId, mutations: upgrade.settingsHistory.mutations });
        const refused = history.find(({ status }) => status !== 'applied' && status !== 'unchanged' && status !== 'not_found');
        if (refused) throw new SavedSecretResourceTransactionAbort(refused.status === 'conflict' ? 'settings_conflict' : 'settings_invalid');
    }
    const settings = await writeAccountSettingsInTx({ tx, accountId,
        authenticatedTokenEpoch: authentication.authenticatedTokenEpoch,
        expectedVersion: upgrade.expectedSettingsVersion,
        next: { kind: 'v2', content: upgrade.nextSettings, remoteAlertPolicy: upgrade.remoteAlertPolicy },
    });
    if (settings.status !== 'success') throw new SavedSecretResourceTransactionAbort(
        settings.status === 'version_mismatch' ? 'settings_conflict' : 'settings_invalid');
    if (upgrade.machineDriveReach) await initializeAccountMachineDriveReachInTx(tx, accountId, upgrade.machineDriveReach);
    return { ok: true, value: { settingsVersion: settings.version } };
}

/** Creates resources and any paired catalog, private-reference or Settings changes in one rollback boundary. */
export async function promoteSavedSecretResourceInTx(
    tx: Tx,
    candidate: PromoteSavedSecretResourceInput,
): Promise<SavedSecretResourceServiceResult<{ resourceId: string; settingsVersion: number; remoteHostRevision?: number; notificationChannelRevision?: number; catalogRevisions?: Partial<SavedSecretCatalogRevisionsV1>; connectedAccountCredential?: Readonly<{ credentialRevision: string; configurationRevision: string | null }> }>> {
    const parsedPromotionCensus = SavedSecretPromoteReferenceCensusV1Schema.safeParse(candidate.referenceCensus);
    const parsedCatalogMutations = SavedSecretCatalogMutationsV1Schema.safeParse(candidate.catalogMutations ?? {});
    const parsedSources = SavedSecretPersonalPromotionsV1Schema.safeParse(candidate.personalSecretPromotions ?? []);
    const parsedOpaquePresetRewrites = candidate.opaquePresetRewrites === undefined
        ? null
        : SavedSecretOpaquePresetRewritesV1Schema.safeParse(candidate.opaquePresetRewrites);
    const destinationIds = new Set(savedSecretPromotionResources(candidate).map(resource => resource.resourceId));
    if (!parsedSources.success
        || parsedSources.data.some(source => !destinationIds.has(source.resourceId))
        || parsedSources.data.length > 0 && (parsedOpaquePresetRewrites === null || !parsedOpaquePresetRewrites.success)
        || parsedSources.data.length === 0 && parsedOpaquePresetRewrites !== null) {
        return { ok: false, error: 'references_invalid' };
    }
    const parsedRemote = candidate.remoteHostMutation ? RemoteHostCatalogRowMutationV1Schema.safeParse(candidate.remoteHostMutation) : null;
    if (parsedRemote && !parsedRemote.success) return { ok: false, error: 'references_invalid' };
    const parsedNotification = candidate.notificationChannelMutation ? NotificationChannelCatalogMutationV1Schema.safeParse(candidate.notificationChannelMutation) : null;
    if (parsedNotification && (!parsedNotification.success || parsedNotification.data.settingsMutation !== undefined)) return { ok: false, error: 'references_invalid' };
    if (!parsedPromotionCensus.success || !parsedCatalogMutations.success) return { ok: false, error: 'references_invalid' };
    if (!Array.isArray(candidate.profileMutations)) return { ok: false, error: 'references_invalid' };
    await acquireSavedSecretCreationAccountsInTx(tx, { accountId: candidate.accountId,
        resources: savedSecretPromotionResources(candidate),
        connectedAccountCredentialMutation: candidate.connectedAccountCredentialMutation });
    if ('scope' in parsedPromotionCensus.data) {
        if (parsedSources.data.length !== 0 || parsedOpaquePresetRewrites !== null) {
            return { ok: false, error: 'references_invalid' };
        }
        return promoteCatalogOnlySavedSecretResourcesInTx(tx, { ...candidate,
            ...(parsedRemote?.success ? { remoteHostMutation: parsedRemote.data } : {}),
            ...(parsedNotification?.success ? { notificationChannelMutation: parsedNotification.data } : {}) }, parsedPromotionCensus.data, parsedCatalogMutations.data);
    }
    if (candidate.expectedSettingsVersion === undefined) return { ok: false, error: 'references_invalid' };
    const input = { ...candidate, expectedSettingsVersion: candidate.expectedSettingsVersion,
        referenceCensus: parsedPromotionCensus.data,
        ...(parsedOpaquePresetRewrites?.success ? { opaquePresetRewrites: parsedOpaquePresetRewrites.data } : {}),
    };
    if (parsedNotification?.success && input.referenceCensus.notificationChannels?.revision !== parsedNotification.data.expectedRevision)
        return { ok: false, error: 'references_invalid' };
    if (parsedNotification?.success && parsedNotification.data.expectedRevision === 'absent'
        && parsedNotification.data.sourceSettingsVersion !== input.expectedSettingsVersion) return { ok: false, error: 'settings_conflict' };
    if (input.nextSettings === null && input.profileMutations.length === 0 && (parsedRemote?.success || parsedNotification?.success)
        && savedSecretCatalogMutationKeys.every(key => !parsedCatalogMutations.data[key])) {
        const remote = parsedRemote?.success ? parsedRemote.data : undefined;
        const notification = parsedNotification?.success ? parsedNotification.data : undefined;
        if (remote && input.referenceCensus.remoteHosts?.revision !== remote.expectedRevision
            && !(input.referenceCensus.remoteHosts === undefined && remote.expectedRevision === 'absent')
            || notification && input.referenceCensus.notificationChannels?.revision !== notification.expectedRevision)
            return { ok: false, error: 'references_invalid' };
        const declaredRefs = new Set([
            ...(remote?.referencedSavedSecretRevisions.map(capture => formatSharedSavedSecretRefV1(capture.resourceId)) ?? []),
            ...(notification?.savedSecretRevisions.map(capture => capture.resourceRef) ?? []),
        ]);
        const resources = savedSecretPromotionResources(input);
        if (new Set(resources.map(resource => resource.resourceId)).size !== resources.length
            || !resources.every(resource => declaredRefs.has(formatSharedSavedSecretRefV1(resource.resourceId)))) return { ok: false, error: 'references_invalid' };
        const remoteRow = remote ? await readRemoteHostCatalogRowInTx(tx, { accountId: input.accountId }) : null;
        const notificationRow = notification ? await readNotificationChannelCatalogInTx(tx, { accountId: input.accountId }) : null;
        const rowRevision = (row: typeof remoteRow | typeof notificationRow) => row?.status === 'absent' ? 'absent' : row && 'revision' in row ? row.revision : null;
        const remoteRevision = remote ? remote.expectedRevision === 'absent' ? 0 : remote.expectedRevision + 1 : undefined;
        const notificationRevision = notification ? notification.expectedRevision === 'absent' ? 0 : notification.expectedRevision + 1 : undefined;
        const receipt = { resourceId: input.resourceId, settingsVersion: input.expectedSettingsVersion,
            ...(remote ? { remoteHostRevision: remoteRevision } : {}),
            ...(notification ? { notificationChannelRevision: notificationRevision } : {}) };
        if (remote && rowRevision(remoteRow) !== remote.expectedRevision || notification && rowRevision(notificationRow) !== notification.expectedRevision) {
            if (remote && (remoteRow?.status !== 'present' || remoteRow.revision !== remoteRevision || !sameStrictJsonValue(remoteRow.content, remote.content))
                || notification && (notificationRow?.status !== 'present' || notificationRow.revision !== notificationRevision || !sameStrictJsonValue(notificationRow.content, notification.content))) return { ok: false, error: 'references_conflict' };
            const census = await readSavedSecretReferenceCensusInTx(tx, { ...input, referenceCensus: { ...input.referenceCensus,
                ...(remote && remoteRevision !== undefined ? { remoteHosts: { revision: remoteRevision, resourceRefs: remote.referencedSavedSecretRevisions.map(capture => formatSharedSavedSecretRefV1(capture.resourceId)) } } : {}),
                ...(notification && notificationRevision !== undefined ? { notificationChannels: { revision: notificationRevision, resourceRefs: notification.savedSecretRevisions.map(capture => capture.resourceRef) } } : {}) } });
            if (!census.ok) return census;
            const resourcesReceipt = await proveSavedSecretPromotionResourcesInTx(tx, input);
            if (!resourcesReceipt.ok) return resourcesReceipt;
            if (remote && !await validateSavedSecretResourceReferencesInTx(tx, { accountId: input.accountId, authentication: input.authentication,
                references: remote.referencedSavedSecretRevisions.map(capture => formatSharedSavedSecretRefV1(capture.resourceId)),
                savedSecretRevisions: remote.referencedSavedSecretRevisions.map(capture => ({ resourceId: capture.resourceId, expectedRevision: capture.revision })) })) return { ok: false, error: 'references_invalid' };
            if (notification && !await validateNotificationPromotionReferencesInTx(tx, input, notification)) return { ok: false, error: 'references_invalid' };
            return { ok: true, value: receipt };
        }
        const census = await readSavedSecretReferenceCensusInTx(tx, input);
        if (!census.ok) return census;
        if (!await validatePersonalPromotionSourcesInTx(tx, input)) return { ok: false, error: 'references_invalid' };
        await createSavedSecretPromotionResourcesInTx(tx, input);
        if (remote) rejectSavedSecretCatalogMutation(await mutateRemoteHostCatalogRowInTx(tx, { accountId: input.accountId, authentication: input.authentication, ...remote }));
        if (notification) rejectSavedSecretCatalogMutation(await mutateNotificationChannelCatalogInTx(tx, { accountId: input.accountId, authentication: input.authentication, ...notification }));
        return { ok: true, value: receipt };
    }
    const parsedCensus = SavedSecretReferenceCensusV1Schema.safeParse(input.referenceCensus);
    if (!parsedCensus.success) return { ok: false, error: 'references_invalid' };
    if (!Array.isArray(input.profileMutations)) return { ok: false, error: 'references_invalid' };
    const parsedMutations = input.profileMutations.map(mutation => ProfileRowMutationV1Schema.safeParse(mutation));
    if (parsedMutations.some(mutation => !mutation.success)) return { ok: false, error: 'references_invalid' };
    const capturedRows = new Map(parsedCensus.data.profiles.rows.map(row => [row.id, row.revision]));
    if (new Set(input.profileMutations.map(row => row.id)).size !== input.profileMutations.length
        || input.profileMutations.some(row => (row.operation !== 'update' && row.operation !== 'import')
            || row.content === null || row.settingsCleanup !== undefined || capturedRows.get(row.id) !== row.expectedRevision)) {
        return { ok: false, error: 'references_invalid' };
    }
    const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, input.accountId, "content", { includeSettings: true });
    if (fence.status !== 'ready') return { ok: false, error: 'settings_invalid' };
    if (fence.account.currentness.encryptionMode !== parsedCensus.data.accountMode) return { ok: false, error: 'references_conflict' };
    const unchangedSettings = input.nextSettings === null;
    const existingWithoutSettingsWrite = unchangedSettings
        ? await tx.savedSecretResource.findUnique({ where: { id: input.resourceId }, select: { id: true } }) : null;
    if (fence.account.settingsVersion !== input.expectedSettingsVersion || existingWithoutSettingsWrite) {
        // A lost-response retry must prove the exact committed resource,
        // Settings bytes AND complete post-write Profile census. Never create
        // a resource while testing whether a prior attempt committed.
        const existing = existingWithoutSettingsWrite
            ?? await tx.savedSecretResource.findUnique({ where: { id: input.resourceId }, select: { id: true } });
        if (!existing || fence.account.settingsVersion !== input.expectedSettingsVersion + (unchangedSettings ? 0 : 1)) throw new SavedSecretResourceTransactionAbort('settings_conflict');
        if (!unchangedSettings) {
            const current = await writeAccountSettingsInTx({ tx, accountId: input.accountId,
                authenticatedTokenEpoch: input.authentication?.authenticatedTokenEpoch,
                expectedVersion: input.expectedSettingsVersion,
                expectedProfileTransferRevision: parsedCensus.data.profileTransferRevision ?? 'absent',
                next: { kind: 'v2', content: input.nextSettings } });
            if (current.status === 'profile_transfer_mismatch') throw new SavedSecretResourceTransactionAbort('references_conflict');
            if (current.status !== 'version_mismatch' || !sameStrictJsonValue(current.currentContent, input.nextSettings)) throw new SavedSecretResourceTransactionAbort('settings_conflict');
        }
        const resourcesReceipt = await proveSavedSecretPromotionResourcesInTx(tx, input);
        if (!resourcesReceipt.ok) return resourcesReceipt;
        const changedRows = new Map(input.profileMutations.map(row => [row.id, row]));
        const postCatalogs = parsedCensus.data.catalogs ? { ...parsedCensus.data.catalogs } : undefined;
        for (const key of savedSecretCatalogMutationKeys) if (postCatalogs && parsedCatalogMutations.data[key]) {
            const expected = parsedCatalogMutations.data[key]!.expectedRevision;
            postCatalogs[key] = expected === 'absent' ? 0 : expected + 1;
        }
        const remoteHostRevision = parsedRemote?.success ? (parsedRemote.data.expectedRevision === 'absent' ? 0 : parsedRemote.data.expectedRevision + 1) : undefined;
        const notificationChannelRevision = parsedNotification?.success ? (parsedNotification.data.expectedRevision === 'absent' ? 0 : parsedNotification.data.expectedRevision + 1) : undefined;
        const retryCensus = await readSavedSecretReferenceCensusInTx(tx, { ...input,
            expectedSettingsVersion: fence.account.settingsVersion,
            referenceCensus: { ...parsedCensus.data, catalogs: postCatalogs,
                ...(parsedNotification?.success ? { notificationChannels: { revision: notificationChannelRevision!, resourceRefs: parsedNotification.data.savedSecretRevisions.map(capture => capture.resourceRef) } } : {}),
                ...(parsedRemote?.success ? { remoteHosts: { revision: remoteHostRevision!, resourceRefs: parsedRemote.data.referencedSavedSecretRevisions.map(capture => formatSharedSavedSecretRefV1(capture.resourceId)) } } : {}), profiles: {
                referenceGuardRevision: parsedCensus.data.profiles.referenceGuardRevision === 'absent' ? 0 : parsedCensus.data.profiles.referenceGuardRevision + 1,
                rows: parsedCensus.data.profiles.rows.map(row => ({ ...row, revision: row.revision + (changedRows.has(row.id) ? 1 : 0) })),
            } } });
        if (!retryCensus.ok) return retryCensus;
        if (retryCensus.value.rows.some(row => changedRows.has(row.id) && !sameStrictJsonValue(row.content, changedRows.get(row.id)!.content))) return { ok: false, error: 'references_conflict' };
        const catalogRevisions: Partial<SavedSecretCatalogRevisionsV1> = {};
        for (const key of savedSecretCatalogMutationKeys) if (parsedCatalogMutations.data[key]) {
            const captured = retryCensus.value.catalogContents[key];
            if (typeof captured?.revision !== 'number' || !sameStrictJsonValue(captured.content, parsedCatalogMutations.data[key]!.content)) {
                return { ok: false, error: 'references_conflict' };
            }
            catalogRevisions[key] = captured.revision;
        }
        if (parsedRemote?.success) {
            const row = await readRemoteHostCatalogRowInTx(tx, { accountId: input.accountId });
            if (row.status !== 'present' || row.revision !== remoteHostRevision || !sameStrictJsonValue(row.content, parsedRemote.data.content)) return { ok: false, error: 'references_conflict' };
        }
        if (parsedNotification?.success) {
            const row = await readNotificationChannelCatalogInTx(tx, { accountId: input.accountId });
            if (row.status !== 'present' || row.revision !== notificationChannelRevision || !sameStrictJsonValue(row.content, parsedNotification.data.content)
                || !await validateNotificationPromotionReferencesInTx(tx, input, parsedNotification.data)) return { ok: false, error: 'references_conflict' };
        }
        return { ok: true, value: { resourceId: input.resourceId, settingsVersion: fence.account.settingsVersion,
            ...(Object.keys(catalogRevisions).length ? { catalogRevisions } : {}),
            ...(notificationChannelRevision === undefined ? {} : { notificationChannelRevision }),
            ...(remoteHostRevision === undefined ? {} : { remoteHostRevision }) } };
    }
    const census = await readSavedSecretReferenceCensusInTx(tx, input);
    if (!census.ok) return census;
    const sourceCleanup = parsedCatalogMutations.data.acp?.settingsCleanup?.nextSettings;
    const proposedSettings = input.nextSettings?.t === 'plain' ? input.nextSettings.v : null;
    if (census.value.settingsContent?.t === 'plain' && sourceCleanup?.t === 'plain' && proposedSettings
        && Object.keys(census.value.settingsContent.v).some(key => !Object.hasOwn(sourceCleanup.v, key)
            && Object.hasOwn(proposedSettings, key))) return { ok: false, error: 'references_invalid' };
    const savedSecretRefs = new Map((input.personalSecretPromotions ?? []).map(promotion =>
        [promotion.personalSecretId, formatSharedSavedSecretRefV1(promotion.resourceId)] as const));
    if (census.value.settingsContent?.t === 'plain' && Array.isArray(census.value.settingsContent.v.secrets)) {
        for (const secret of census.value.settingsContent.v.secrets) {
            if (secret === null || typeof secret !== 'object' || Array.isArray(secret) || !('id' in secret) || typeof secret.id !== 'string') continue;
            const destination = deriveSavedSecretImportResourceIdV1({ accountId: input.accountId,
                source: { kind: 'personal-saved-secret', secretId: secret.id } });
            if (!savedSecretRefs.has(secret.id) && savedSecretPromotionResources(input).some(resource => resource.resourceId === destination))
                savedSecretRefs.set(secret.id, formatSharedSavedSecretRefV1(destination));
        }
    }
    if (!await validatePersonalPromotionSourcesInTx(tx, input, true, census.value.catalogs, savedSecretRefs)) return { ok: false, error: 'references_invalid' };
    for (const key of savedSecretCatalogMutationKeys) if (parsedCatalogMutations.data[key]
        && parsedCensus.data.catalogs?.[key] !== parsedCatalogMutations.data[key]!.expectedRevision) return { ok: false, error: 'references_invalid' };
    await createSavedSecretPromotionResourcesInTx(tx, input);
    const catalogRevisions = await mutateSavedSecretCatalogsInTx(tx, { accountId: input.accountId, authentication: input.authentication,
        mutations: parsedCatalogMutations.data, savedSecretRefs });
    let remoteHostRevision: number | undefined;
    let notificationChannelRevision: number | undefined;
    if (parsedNotification?.success) {
        const result = await mutateNotificationChannelCatalogInTx(tx, { accountId: input.accountId, authentication: input.authentication, ...parsedNotification.data });
        rejectSavedSecretCatalogMutation(result);
        if (result.status !== 'updated') throw new SavedSecretResourceTransactionAbort('references_invalid');
        notificationChannelRevision = result.revision;
    }
    if (parsedRemote?.success) {
        const result = await mutateRemoteHostCatalogRowInTx(tx, { accountId: input.accountId, authentication: input.authentication, ...parsedRemote.data });
        rejectSavedSecretCatalogMutation(result);
        if (result.status !== 'updated') throw new SavedSecretResourceTransactionAbort('references_invalid');
        remoteHostRevision = result.revision;
    }
    if (input.profileMutations.length > 0) {
        const profiles = await mutateProfileRowsInTx(tx, { accountId: input.accountId,
            authentication: input.authentication, mutations: input.profileMutations,
            expectedReferenceGuardRevision: parsedCensus.data.profiles.referenceGuardRevision });
        if (profiles.status !== 'updated') throw new SavedSecretResourceTransactionAbort(
            profiles.status === 'conflict' ? 'references_conflict' : profiles.status === 'settings-conflict' ? 'settings_conflict' : 'references_invalid');
    } else {
        const guard = await advanceProfileReferenceGuardInTx(tx, { accountId: input.accountId,
            expectedRevision: parsedCensus.data.profiles.referenceGuardRevision });
        if (guard.status !== 'updated') throw new SavedSecretResourceTransactionAbort(guard.status === 'conflict' ? 'references_conflict' : 'references_invalid');
    }
    if (unchangedSettings) return { ok: true, value: { resourceId: input.resourceId, settingsVersion: input.expectedSettingsVersion,
        ...(Object.keys(catalogRevisions).length ? { catalogRevisions } : {}),
        ...(notificationChannelRevision === undefined ? {} : { notificationChannelRevision }),
        ...(remoteHostRevision === undefined ? {} : { remoteHostRevision }) } };
    const settingsWrite = await writeAccountSettingsInTx({
        tx,
        accountId: input.accountId,
        authenticatedTokenEpoch: input.authentication?.authenticatedTokenEpoch,
        expectedVersion: input.expectedSettingsVersion,
        expectedProfileTransferRevision: parsedCensus.data.profileTransferRevision ?? 'absent',
        next: { kind: "v2", content: input.nextSettings },
    });
    if (settingsWrite.status === "version_mismatch") {
        throw new SavedSecretResourceTransactionAbort("settings_conflict");
    }
    if (settingsWrite.status === 'profile_transfer_mismatch') throw new SavedSecretResourceTransactionAbort('references_conflict');
    if (settingsWrite.status !== "success") {
        throw new SavedSecretResourceTransactionAbort("settings_invalid");
    }
    return { ok: true, value: { resourceId: input.resourceId, settingsVersion: settingsWrite.version,
        ...(Object.keys(catalogRevisions).length ? { catalogRevisions } : {}),
        ...(notificationChannelRevision === undefined ? {} : { notificationChannelRevision }),
        ...(remoteHostRevision === undefined ? {} : { remoteHostRevision }) } };
}
