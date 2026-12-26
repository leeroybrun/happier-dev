import { finishHostedAnalyticsEnvironmentErasure } from '@/app/deployments/hostedAnalyticsService';
import { deleteProjectSourcesOfEndedTeamInTx, eraseProjectSourceAccountReferencesInTx } from '@/app/projects/sources/projectSourceService';
import { refreshTeamCredentialUsageCountersInTx } from '@/app/teams/credentials/teamCredentialUsageCounters';
import { recordHomeAdministrationEventInTx } from "@/app/home/audit/homeAdministrationEvents";
import { AccountErasureRequestV1Schema } from '@happier-dev/protocol/auth/accountErasure';
import { ARTIFACT_KEY_HANDOFF_REQUIRED_V1, type TeamArtifactCustodyLossV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import { readTeamArtifactCustodyRefusalInTx } from '@/app/artifacts/artifactTeamCustody';
import { z } from 'zod';
import { PluginIdSchema } from '@happier-dev/protocol/plugins/plugin-id';
import { type ManagedResourceDependencyV1, type ManagedResourceDispositionV1 } from '@happier-dev/protocol/machines/managed/managedDependencyV1';
import type { AccountErasureDeploymentBlockerV1, HomeAccountDeleteResultV1, HomeGovernanceErrorV1 } from "@happier-dev/protocol/home/governance";
import { acceptsManagedResourceDispositions, readManagedResourceDependenciesInTx } from "@/app/machines/managed/managedRead";
import { attemptOrdinaryHostedMachineErasure, listHostedManagedMachineIdsForAccountInTx, readAccountErasureBrokerOperationsInTx } from "@/app/machines/managed/hostedMachineCleanup";
import { buildPluginDomainAccountChangeEntityId } from '@happier-dev/protocol/changes/pluginDomain';
import { endCollectionSharingInTx, readCollectionSharingAudienceInTx } from './collections/sharingStorage';

import { acquireAccountChangePublicationLocksInTx, enqueueAccountChangePublication, markAccountChangesBatch, markAccountChanged } from "@/app/changes/markAccountChanged";
import { withdrawPublicProfileInTx } from '@/app/account/profile/publicProfileWithdrawal';
import { deleteErasedAccountRunsInTx, detachTeamOwnedWorkflowReceiptsInTx } from '@/app/workflows/workflowRunErasure';
import { withdrawHostedEscrowArmsInTx } from '@/app/automations/automationArmingGrant';
import { eraseCommunityIndexAccountInTx } from '@/app/communityIndex/erase';
import { writeCommunityIndexCatalogRevisionInTx } from '@/app/communityIndex/catalogRevision';
import { eraseAccountSupporterProfileInTx } from '@/app/supporter/supporterPerks';
import { releaseErasedAccountCloudGrowthUsageInTx } from '@/app/automations/automationCloudGrowthUsage';
import { readAccountAssignmentResidencyChangesInTx } from '@/app/automations/automationAssignmentService';
import { eraseMachineRecoveryNoticeRequestsForAccountInTx } from '@/app/activity/remoteAlerts/submitMachineRemoteAlerts';
import { clearBillingReconcileEpochInTx } from '@/app/billing/reconcileBilling';
import { clearAccountPlanAddOnsInTx } from '@/app/plans/accountPlanAddOns';
import { clearProviderPlanCandidatesInTx } from '@/app/billing/providerPlanCandidates';
import { forgetSubscriberInTx } from '@/app/billing/subscriberPeriods';
import { finishHostedAccountErasure, makeInitialOutsideAccountErasure, readOutsideAccountErasure } from '@/app/account/erasure/hostedAccountErasureRegistry';
import { pendingAccountErasureKeys, pendingAdminErasurePrefix, pendingSelfErasurePrefix } from '@/app/account/erasure/accountErasureIntent';
import { enqueueEndingTeamBillingInTx } from '@/app/billing/teamBillingCancellation';
import { deleteErasedAccountMachinesInTx, deleteErasedAccountRows, type StoppedErasure } from '@/app/account/erasure/deleteErasedAccountRows';
import { withdrawErasedAccountAccessInTx } from '@/app/account/erasure/withdrawErasedAccountAccess';
import { eraseSessionRetentionNoticeInTx } from '@/app/retention/sessionRetentionNoticeDelivery';
import { anonymizeAccountDailyCostsInTx } from '@/app/economics/operatorCosts';
import { clearManagedServerEnrollmentsInTx } from '@/app/plans/accountPlanEntitlement';
import { eraseMachineMaintenancePoliciesForAccountInTx } from '@/app/machines/machineMaintenancePolicy';
import { readMachineAudienceAccountIdsForMachinesInTx } from "@/app/machines/machineRecipientWork";
import { readMachineAccessGrantsForAccountErasureInTx } from "@/app/machines/machineAccessEffects";
import { acquireAccountEncryptionTransitionFenceInTx } from "@/app/encryption/accountEncryptionTransition";
import {
    assertHomeOwnershipSurvivesTransitionInTx,
    authorizeHomeAccountErasureActorInTx,
    authorizeHomeGovernanceMutationInTx,
} from "@/app/home/governance/homeCapabilities";
import { acquireAccountLifecycleAdmissionInTx, setAccountStatusInTx } from "@/app/home/governance/accountLifecycle";
import { publishHomeGovernanceChangedInTx } from "@/app/home/governance/governanceChanges";
import { readPluginsFeatureEnv } from "@/app/features/catalog/readFeatureEnv";
import { admitAccountDataEraseThroughEncryptionTransitionInTx, readActiveAccountEncryptionTransitionIdInTx } from "@/app/encryption/accountEncryptionTransitionCoordinator";
import { cleanupPluginWebhooksForAccountDeletionTxV1 } from "@/app/plugins/webhooks/accountDeletion";
import { deleteDefaultAccountPetPrivateObject } from "@/app/pets/accountPetLibraryRuntime";
import { deleteRetiredAccountSessionsInTx } from "@/app/session/delete/deleteOwnedSession";
import { deleteDiscussionMessageReactionsInTx } from "@/app/expressions/deleteMessageReactions";
import { publishNativeCredentialPolicyChangesInTx } from '@/app/teams/credentials/nativePolicyChanges';
import { readSessionAccessGrantsForAccountErasureInTx } from "@/app/session/access/sessionAccessGrantService";
import { readDiscussionAccessGrantsForAccountErasureInTx } from "@/app/discussions/accessService";
import { resolveDiscussionAudiencesInTx } from "@/app/discussions/access";
import { assertTeamOwnershipAllowsAccountErasureInTx } from "@/app/teams/memberships/erasurePrecondition";
import { purgeRetiredAccountDeploymentGraphInTx } from "@/app/deployments/deploymentAccountPurge";
import { publishAccountTeamMembershipsChangedInTx } from "@/app/teams/teamChanges";
import { clearSessionResponsibilitiesForAccountRemovalInTx, readSessionResponsibilityRemovalSessionIdsInTx } from "@/app/session/access/sessionResponsibilityService";
import { getWorkflowPublicationAudienceInTx } from "@/app/workflows/workflowPublicationAudience";
import { readAutomationMachineAssignmentRemovalPublicationAudienceInTx } from "@/app/automations/automationMachineAssignmentRemoval";
import { erasePrematerializedEphemeralRunnerActivationsForAccountInTx } from "@/app/ephemeralRunner/activationLifecycle";
import {
    buildPluginAccountStoragePhysicalKey,
    buildPluginDeclarativeSettingsPhysicalKey,
} from "@/app/kv/accountScopedKv";
import { applyUserKvMutationsInTx, type KVMutation } from "@/app/kv/kvMutate";
import { deletePublicFile, deletePrivateFile } from "@/storage/blob/files";
import { hasPendingAccountPrivateFileUploadInTx, isAccountPrivateFileUpload } from "@/storage/privateFiles/accountPrivateFileCustody";
import { inReadSnapshot, inTx, TransactionReplayRequiredError, type Tx } from "@/storage/inTx";
import { isTransactionStorageError } from "@/storage/transactionErrors";
import { log, warn } from "@/utils/logging/log";
import { readUnexpectedActionErrorDiagnosticV1 } from "@happier-dev/protocol/actions/actionExecutionResult";
import { readDatabaseTransactionTimeoutsFromEnv } from "@/config/databaseTransactions";
import { getActivePrismaRuntime, getDbProviderFromEnv } from "@/storage/prisma";

import { retirePluginCollectionCandidatePreparationStagesTx } from "./collections/candidatePreparationLifecycle";
import { advancePluginCollectionRevision } from "./collections/mutation";
import {
    applyPluginCollectionUsageDeltaInTx,
    buildPluginCollectionUsageSnapshot,
    createPluginCollectionUsageDelta,
    resetPluginCollectionIndexUsageInTx,
} from "./collections/usageTotals";

type PluginAccountDataEraseTombstoneResult = Readonly<{
    status: "tombstoned" | "already-tombstoned";
    revision: number;
}>;

export type PluginAccountDataEraseResult =
    | Readonly<{ status: "account-not-found" }>
    | Readonly<{ status: "transition-cleanup-pending" }>
    | Readonly<{ status: "managed-resources-review-required"; resources: readonly ManagedResourceDependencyV1[] }>
    | Readonly<{
        status: "erased";
        accountStorage: PluginAccountDataEraseTombstoneResult;
        declarativeSettings: PluginAccountDataEraseTombstoneResult;
        collections: Readonly<{
            tombstonedRowCount: number;
            scrubbedHistoricalTombstoneContentCount: number;
            deletedProjectionCount: number;
            deletedIndexEntryCount: number;
            resetIndexStateCount: number;
            retiredRelationCount: number;
        }>;
    }>;

type ReservedKvTombstone = Readonly<{
    key: string;
    result: PluginAccountDataEraseTombstoneResult;
}>;

type CollectionChange = Readonly<{
    collectionId: string;
    contractDigest: string;
    revision: number;
}>;

type ErasureLiveCollectionRow = Readonly<{
    id: string;
    pluginId: string;
    collectionId: string;
    rowId: string;
    contractId: string;
    contentEnvelope: unknown;
    projections: readonly Readonly<{ fieldId: string; typedEncodedValue: string }>[];
    contractDigest: string;
    revision: number;
}>;

type ErasureHistoricalTombstoneRow = Readonly<{
    id: string;
    contentEnvelope: unknown;
}>;

type ErasureIdRow = Readonly<{ id: string }>;

/**
 * Tombstones one or more server-owned reserved Account KV rows through the
 * sole UserKV CAS owner. Existing tombstones are intentionally not written a
 * second time, so a retry cannot advance a revision or re-publish a change.
 */
async function tombstoneReservedAccountKvRowsInTx(input: Readonly<{
    tx: Tx;
    accountId: string;
    keys: readonly string[];
}>): Promise<readonly ReservedKvTombstone[]> {
    const existing = await Promise.all(input.keys.map(async (key) => ({
        key,
        row: await input.tx.userKVStore.findUnique({
            where: { accountId_key: { accountId: input.accountId, key } },
            select: { value: true, version: true },
        }),
    })));
    const mutations: KVMutation[] = existing
        .filter(({ row }) => row === null || row.value !== null)
        .map(({ key, row }) => ({
            key,
            value: null,
            version: row?.version ?? -1,
        }));
    const appliedByKey = new Map<string, number>();
    if (mutations.length > 0) {
        const application = await applyUserKvMutationsInTx(
            input.tx,
            { uid: input.accountId },
            mutations,
        );
        if (!application.success) {
            throw new Error("Reserved Account KV tombstone lost its transaction-local CAS.");
        }
        for (const result of application.results) appliedByKey.set(result.key, result.version);
    }
    return Object.freeze(existing.map(({ key, row }) => {
        const revision = appliedByKey.get(key);
        if (revision !== undefined) return { key, result: { status: "tombstoned" as const, revision } };
        if (!row) throw new Error("Reserved Account KV tombstone result was missing.");
        return { key, result: { status: "already-tombstoned" as const, revision: row.version } };
    }));
}

function mergeCollectionChange(input: Readonly<{
    byCollection: Map<string, CollectionChange>;
    row: Readonly<{ collectionId: string; contractDigest: string; revision: number }>;
}>): void {
    const candidate: CollectionChange = {
        collectionId: input.row.collectionId,
        contractDigest: input.row.contractDigest,
        revision: advancePluginCollectionRevision(input.row.revision),
    };
    const current = input.byCollection.get(candidate.collectionId);
    if (
        !current
        || candidate.revision > current.revision
        || (
            candidate.revision === current.revision
            && candidate.contractDigest < current.contractDigest
        )
    ) {
        input.byCollection.set(candidate.collectionId, candidate);
    }
}

function orderedCollectionChanges(
    byCollection: ReadonlyMap<string, CollectionChange>,
): readonly CollectionChange[] {
    return Object.freeze([...byCollection.values()].sort((left, right) => (
        left.collectionId < right.collectionId ? -1 : left.collectionId > right.collectionId ? 1 : 0
    )));
}

/**
 * Erases the server-owned Account-data destinations for one plugin.
 *
 * This is deliberately not the present-user Account-erase entry point: the
 * caller that has such authority must separately compose the canonical whole
 * Account Settings CAS for secret bindings. Immutable collection contracts are
 * global admission records, so this owner retains them while tombstoning only
 * the selected Account's rows and clearing their derived projections/index
 * entries/relation edges.
 */
export async function erasePluginAccountDataInTx(input: Readonly<{
    tx: Tx;
    accountId: string;
    pluginId: string;
    managedResourceDispositions?: readonly ManagedResourceDispositionV1[];
}>): Promise<PluginAccountDataEraseResult> {
    const pluginId = PluginIdSchema.parse(input.pluginId);
    const collectionAudience = await readCollectionSharingAudienceInTx(input.tx, { accountId: input.accountId, pluginId });
    await acquireAccountChangePublicationLocksInTx(input.tx, [input.accountId, ...collectionAudience], { intent: 'exclusive' });
    const fence = await acquireAccountEncryptionTransitionFenceInTx(input.tx, input.accountId, "exclusive");
    if (fence.status === "account_not_found") return { status: "account-not-found" };
    if (fence.status === "account_inconsistent") {
        throw new Error("Plugin Account data erase requires a consistent Account encryption mode.");
    }
    // Review retained native custody before transition cancellation or any
    // selected Data destination is mutated. Manual acceptance is not cleanup.
    const resources = await readManagedResourceDependenciesInTx(input.tx, {
        kind: "plugin", accountId: input.accountId, pluginId,
    });
    if (!acceptsManagedResourceDispositions(resources, input.managedResourceDispositions)) {
        return { status: "managed-resources-review-required", resources };
    }
    // The Account-owned coordinator takes the shared serialization fence and
    // asks the active lifecycle to cancel before this Data owner reads or
    // mutates anything. A single call may only drain its bounded cleanup
    // chunk, so return a retryable result rather than tombstoning selected
    // destinations while staged envelopes remain.
    const transitionAdmission = await admitAccountDataEraseThroughEncryptionTransitionInTx({
        tx: input.tx,
        accountId: input.accountId,
    });
    if (transitionAdmission.status === "account_not_found") {
        return { status: "account-not-found" };
    }
    if (transitionAdmission.status === "account_inconsistent") {
        throw new Error("Plugin Account data erase requires a consistent Account encryption mode.");
    }
    if (transitionAdmission.status === "transition_cleanup_pending") {
        return { status: "transition-cleanup-pending" };
    }

    // Candidate target bytes are non-authoritative and scoped to this exact
    // Account/plugin lifetime. Retire them before erasure mutates the source
    // rows so retries cannot retain an erased source snapshot.
    await retirePluginCollectionCandidatePreparationStagesTx({
        tx: input.tx,
        accountId: input.accountId,
        pluginId,
    });

    const accountStorageKey = buildPluginAccountStoragePhysicalKey(pluginId);
    const declarativeSettingsKey = buildPluginDeclarativeSettingsPhysicalKey(pluginId);
    const reservedKvRows = await tombstoneReservedAccountKvRowsInTx({
        tx: input.tx,
        accountId: input.accountId,
        keys: [accountStorageKey, declarativeSettingsKey],
    });
    const accountStorage = reservedKvRows.find((row) => row.key === accountStorageKey)?.result;
    const declarativeSettings = reservedKvRows.find((row) => row.key === declarativeSettingsKey)?.result;
    if (!accountStorage || !declarativeSettings) {
        throw new Error("Plugin Account data erase did not tombstone every reserved destination.");
    }

    const maximumBatchRows = readPluginsFeatureEnv(process.env).collectionLimits.maxBatchRows;
    const collectionChangesById = new Map<string, CollectionChange>();
    const now = new Date();
    let tombstonedRowCount = 0;
    let lastLiveRowId: string | null = null;
    for (;;) {
        const liveRows: ErasureLiveCollectionRow[] = await input.tx.pluginCollectionRow.findMany({
            where: {
                accountId: input.accountId,
                pluginId,
                deletedAt: null,
                ...(lastLiveRowId ? { id: { gt: lastLiveRowId } } : {}),
            },
            orderBy: { id: "asc" },
            take: maximumBatchRows,
            select: {
                id: true,
                pluginId: true,
                collectionId: true,
                rowId: true,
                contractId: true,
                contentEnvelope: true,
                projections: { select: { fieldId: true, typedEncodedValue: true } },
                contractDigest: true,
                revision: true,
            },
        });
        if (liveRows.length === 0) break;
        // `mergeCollectionChange` allocates each row's tombstone revision
        // through the canonical Collection allocator, so a row the persisted
        // column can no longer advance refuses the erase batch — inside this
        // transaction, before any tombstone write — instead of overflowing.
        for (const row of liveRows) {
            mergeCollectionChange({ byCollection: collectionChangesById, row });
        }
        const rowTombstone = await input.tx.pluginCollectionRow.updateMany({
            where: { id: { in: liveRows.map((row) => row.id) }, deletedAt: null },
            data: {
                revision: { increment: 1 },
                deletedAt: now,
                contentEnvelope: getActivePrismaRuntime().JsonNull,
            },
        });
        tombstonedRowCount += rowTombstone.count;
        await endCollectionSharingInTx(input.tx, liveRows.map(row => row.id));
        await applyPluginCollectionUsageDeltaInTx({
            tx: input.tx,
            accountId: input.accountId,
            delta: createPluginCollectionUsageDelta({
                before: buildPluginCollectionUsageSnapshot({ rows: liveRows }),
                after: { rows: [], indexEntries: [] },
            }),
        });
        lastLiveRowId = liveRows[liveRows.length - 1]!.id;
    }

    // Historical tombstones must be content-free too. Do not increment their
    // revision or rewrite deletion history: this is erasure scrubbing, not a
    // new logical Collection mutation.
    let scrubbedHistoricalTombstoneContentCount = 0;
    let lastHistoricalTombstoneId: string | null = null;
    for (;;) {
        const historicalTombstones: ErasureHistoricalTombstoneRow[] = await input.tx.pluginCollectionRow.findMany({
            where: {
                accountId: input.accountId,
                pluginId,
                deletedAt: { not: null },
                ...(lastHistoricalTombstoneId ? { id: { gt: lastHistoricalTombstoneId } } : {}),
            },
            orderBy: { id: "asc" },
            take: maximumBatchRows,
            select: { id: true, contentEnvelope: true },
        });
        if (historicalTombstones.length === 0) break;
        const historicalTombstoneContentIds = historicalTombstones
            .filter((row) => row.contentEnvelope !== null)
            .map((row) => row.id);
        if (historicalTombstoneContentIds.length > 0) {
            const scrub = await input.tx.pluginCollectionRow.updateMany({
                where: { id: { in: historicalTombstoneContentIds } },
                data: { contentEnvelope: getActivePrismaRuntime().JsonNull },
            });
            scrubbedHistoricalTombstoneContentCount += scrub.count;
        }
        lastHistoricalTombstoneId = historicalTombstones[historicalTombstones.length - 1]!.id;
    }

    let deletedProjectionCount = 0;
    let lastProjectionId: string | null = null;
    for (;;) {
        const projections: ErasureIdRow[] = await input.tx.pluginCollectionProjection.findMany({
            where: {
                accountId: input.accountId,
                pluginId,
                ...(lastProjectionId ? { id: { gt: lastProjectionId } } : {}),
            },
            orderBy: { id: "asc" },
            take: maximumBatchRows,
            select: { id: true },
        });
        if (projections.length === 0) break;
        const deletion = await input.tx.pluginCollectionProjection.deleteMany({
            where: { id: { in: projections.map((projection) => projection.id) } },
        });
        deletedProjectionCount += deletion.count;
        lastProjectionId = projections[projections.length - 1]!.id;
    }
    let deletedIndexEntryCount = 0;
    let resetIndexStateCount = 0;
    let lastIndexStateId: string | null = null;
    for (;;) {
        const indexStates: ErasureIdRow[] = await input.tx.pluginCollectionIndexState.findMany({
            where: {
                accountId: input.accountId,
                pluginId,
                ...(lastIndexStateId ? { id: { gt: lastIndexStateId } } : {}),
            },
            orderBy: { id: "asc" },
            take: maximumBatchRows,
            select: { id: true },
        });
        if (indexStates.length === 0) break;
        const indexStateIds = indexStates.map((state) => state.id);
        const indexEntryDeletion = await input.tx.pluginCollectionIndexEntry.deleteMany({
            where: { indexStateId: { in: indexStateIds } },
        });
        deletedIndexEntryCount += indexEntryDeletion.count;
        await resetPluginCollectionIndexUsageInTx({
            tx: input.tx,
            accountId: input.accountId,
            indexStateIds,
        });
        const indexStateReset = await input.tx.pluginCollectionIndexState.updateMany({
            where: {
                id: { in: indexStateIds },
                OR: [
                    { indexedThroughRevision: { not: 0 } },
                    { indexedThroughRevision: null },
                ],
            },
            data: { indexedThroughRevision: 0 },
        });
        resetIndexStateCount += indexStateReset.count;
        lastIndexStateId = indexStates[indexStates.length - 1]!.id;
    }
    let retiredRelationCount = 0;
    let lastRelationId: string | null = null;
    for (;;) {
        const relations: ErasureIdRow[] = await input.tx.pluginCollectionRelation.findMany({
            where: {
                accountId: input.accountId,
                sourcePluginId: pluginId,
                deletedAt: null,
                ...(lastRelationId ? { id: { gt: lastRelationId } } : {}),
            },
            orderBy: { id: "asc" },
            take: maximumBatchRows,
            select: { id: true },
        });
        if (relations.length === 0) break;
        const retirement = await input.tx.pluginCollectionRelation.updateMany({
            where: { id: { in: relations.map((relation) => relation.id) }, deletedAt: null },
            data: { deletedAt: now },
        });
        retiredRelationCount += retirement.count;
        lastRelationId = relations[relations.length - 1]!.id;
    }
    const collectionChanges = orderedCollectionChanges(collectionChangesById);

    if (accountStorage.status === "tombstoned") {
        const hint = {
            pluginDomain: "dataKv" as const,
            pluginId,
            full: true as const,
        };
        await markAccountChanged(input.tx, {
            accountId: input.accountId,
            kind: "pluginDomain",
            entityId: buildPluginDomainAccountChangeEntityId(hint),
            hint,
        });
    }
    if (declarativeSettings.status === "tombstoned") {
        const hint = {
            pluginDomain: "settings" as const,
            pluginId,
            scope: "account" as const,
            revision: declarativeSettings.revision,
        };
        await markAccountChanged(input.tx, {
            accountId: input.accountId,
            kind: "pluginDomain",
            entityId: buildPluginDomainAccountChangeEntityId(hint),
            hint,
        });
    }
    for (const collection of collectionChanges) {
        const hint = {
            pluginDomain: "dataCollection" as const,
            pluginId,
            collectionId: collection.collectionId,
            contractDigest: collection.contractDigest,
            revision: collection.revision,
            full: true as const,
        };
        await markAccountChanged(input.tx, {
            accountId: input.accountId,
            kind: "pluginDomain",
            entityId: buildPluginDomainAccountChangeEntityId(hint),
            hint,
        });
    }

    return {
        status: "erased",
        accountStorage,
        declarativeSettings,
        collections: {
            tombstonedRowCount,
            scrubbedHistoricalTombstoneContentCount,
            deletedProjectionCount,
            deletedIndexEntryCount,
            resetIndexStateCount,
            retiredRelationCount,
        },
    };
}

export async function erasePluginAccountData(input: Readonly<{
    accountId: string;
    pluginId: string;
    managedResourceDispositions?: readonly ManagedResourceDispositionV1[];
}>): Promise<PluginAccountDataEraseResult> {
    // Existing exclusive Account admission precedes every dependency/collection
    // census and excludes the canonical collection and managed-resource writers.
    return await inTx(async (tx) => await erasePluginAccountDataInTx({ tx, ...input }), { isolationLevel: "ReadCommitted" });
}

export type DeleteAccountForErasureResult =
    | HomeAccountDeleteResultV1
    | Readonly<{ status: "already-deleted" }>
    | Readonly<{ status: "failed"; code: "account_erasure_managed_resources_review_required"; resources: readonly ManagedResourceDependencyV1[] }>
    | Readonly<{ status: "failed"; code: "account_erasure_deployment_cleanup_required"; blocker: AccountErasureDeploymentBlockerV1 }>
    | Readonly<{ status: "failed"; code: typeof ARTIFACT_KEY_HANDOFF_REQUIRED_V1; items: TeamArtifactCustodyLossV1[] }>
    | Readonly<{
        status: "failed";
        code:
            | "account_erasure_transition_cleanup_pending"
            | "account_erasure_upload_pending"
            // Retirement failed and rolled back: nothing was revoked or deleted.
            | "account_erasure_not_started"
            // The Account was reactivated after Phase A retired it, so this
            // erasure is no longer the current intent for that Account.
            | "account_erasure_incomplete"
            | "home_owner_transfer_required"
            // A live, staffed Team would lose its last owner. Team ownership is
            // decided by its own owner; this composition only refuses to erase.
            | "team_owner_transfer_required"
            | "home_governance_forbidden"
            | "home_account_not_found";
    }>;

export function accountErasureFailureResponse(result: Extract<DeleteAccountForErasureResult, { status: "failed" }>,
    includeDeploymentReferences = true): HomeGovernanceErrorV1 {
    switch (result.code) {
        case "account_erasure_managed_resources_review_required":
            return { error: result.code, resources: [...result.resources] };
        case "account_erasure_deployment_cleanup_required":
            return { error: result.code, blocker: includeDeploymentReferences ? result.blocker : { reason: result.blocker.reason } };
        case ARTIFACT_KEY_HANDOFF_REQUIRED_V1:
            return { error: result.code, items: result.items };
        default:
            return { error: result.code };
    }
}

/**
 * Who admitted this erasure.
 *
 * This is an internal caller context established by the entry point that
 * already authenticated a principal — never a field parsed from a request
 * body. `self` is the released present-user erasure of one's own Account and
 * carries no authority over anyone else, so it is also the safe default for
 * trusted internal cleanup compositions. `home_administration` is the only way
 * to erase a different Account, and it must name the verified actor so the
 * admitting transaction can decide that actor's current authority once.
 */
export type AccountErasureActor =
    | Readonly<{ kind: "self" }>
    | Readonly<{ kind: "home_administration"; actorAccountId: string }>;

type AccountErasureActorRejection = "home_governance_forbidden" | "home_account_not_found";

/**
 * Decides an administrative actor's current `eraseAccounts` authority inside
 * the admitting transaction, before anything is retired or deleted.
 *
 * The decision covers this one invocation. A demotion that lands while the
 * admitted erasure runs takes effect at the actor's next request (owner ruling
 * 2026-10-29: revocation at the next natural boundary), so the final
 * transaction does not re-admit the actor.
 */
async function admitAccountErasureActorInTx(tx: Tx, input: Readonly<{
    actor: AccountErasureActor;
    accountId: string;
}>): Promise<AccountErasureActorRejection | null> {
    if (input.actor.kind === "self") return null;
    const admission = await authorizeHomeGovernanceMutationInTx(tx, {
        actorAccountId: input.actor.actorAccountId,
        request: { operation: "erase_account", targetAccountId: input.accountId },
    });
    return admission.status === "authorized" ? null : admission.code;
}

async function admitAccountErasureActorForAbsentTargetInTx(
    tx: Tx,
    actor: AccountErasureActor,
): Promise<"home_governance_forbidden" | null> {
    if (actor.kind === "self") return null;
    const admission = await authorizeHomeAccountErasureActorInTx(tx, actor.actorAccountId);
    return admission.status === "authorized" ? null : admission.code;
}

type AccountErasurePublicBlobLocator = Readonly<{
    id: string;
    path: string;
}>;

type AccountErasurePrivateBlobLocator = Readonly<{
    id: string;
    objectKey: string;
}>;

type AccountErasureBlobLocators = Readonly<{
    publicFiles: readonly AccountErasurePublicBlobLocator[];
    privatePetAssets: readonly AccountErasurePrivateBlobLocator[];
    privateFiles: readonly AccountErasurePrivateBlobLocator[];
}>;

/** Every object that still has a row was among those whose stored bytes were deleted. */
function areAccountErasureBlobsDeleted(current: AccountErasureBlobLocators, deleted: AccountErasureBlobLocators): boolean {
    const covers = <T extends { id: string }>(rows: readonly T[], gone: readonly T[], location: (row: T) => string) => {
        const byId = new Map(gone.map(row => [row.id, location(row)]));
        return rows.every(row => byId.get(row.id) === location(row));
    };
    return covers(current.publicFiles, deleted.publicFiles, row => row.path)
        && covers(current.privatePetAssets, deleted.privatePetAssets, row => row.objectKey)
        && covers(current.privateFiles, deleted.privateFiles, row => row.objectKey);
}

async function captureAccountErasureBlobLocatorsInTx(
    tx: Tx,
    accountId: string,
): Promise<AccountErasureBlobLocators> {
    const [uploadedFiles, privatePetAssets, privateArtifactBlobs, privateDiscussionAttachments] = await Promise.all([
        tx.uploadedFile.findMany({
            where: { accountId },
            select: { id: true, path: true, reuseKey: true },
            orderBy: [{ path: "asc" }, { id: "asc" }],
        }),
        tx.accountPetAsset.findMany({
            where: { accountId },
            select: { id: true, objectKey: true },
            orderBy: [{ objectKey: "asc" }, { id: "asc" }],
        }),
        tx.artifactBlob.findMany({
            where: { artifact: { accountId } }, select: { id: true, storageKey: true },
            orderBy: [{ storageKey: 'asc' }, { id: 'asc' }],
        }),
        tx.discussionAttachment.findMany({ where: { removedByAccountId: null, message: { discussion: { ownerAccountId: accountId } } },
            select: { blobId: true, storageKey: true }, orderBy: [{ storageKey: 'asc' }, { blobId: 'asc' }] }),
    ]);
    return Object.freeze({
        publicFiles: Object.freeze(uploadedFiles.filter(row => !isAccountPrivateFileUpload(row))
            .map(({ id, path }) => Object.freeze({ id, path }))),
        privatePetAssets: Object.freeze(privatePetAssets.map(({ id, objectKey }) => Object.freeze({ id, objectKey }))),
        privateFiles: Object.freeze([
            ...privateArtifactBlobs.map(({ id, storageKey }) => Object.freeze({ id, objectKey: storageKey })),
            ...privateDiscussionAttachments.map(({ blobId, storageKey }) => Object.freeze({ id: blobId, objectKey: storageKey })),
            ...uploadedFiles.filter(isAccountPrivateFileUpload).map(({ id, path }) => Object.freeze({ id, objectKey: path })),
        ]),
    });
}

async function deleteAccountErasureBlobLocators(
    locators: AccountErasureBlobLocators,
): Promise<boolean> {
    const [publicResults, privateResults, fileResults] = await Promise.all([
        Promise.allSettled(locators.publicFiles.map(async ({ path }) => await deletePublicFile(path))),
        Promise.allSettled(locators.privatePetAssets.map(async ({ objectKey }) => await deleteDefaultAccountPetPrivateObject(objectKey))),
        Promise.allSettled(locators.privateFiles.map(async ({ objectKey }) => await deletePrivateFile(objectKey))),
    ]);
    return publicResults.every((result) => result.status === "fulfilled")
        && privateResults.every((result) => result.status === "fulfilled")
        && fileResults.every((result) => result.status === 'fulfilled');
}

/** Cleanup discovery belongs to its domain owners, not the ordinary status census. */
async function readAccountErasureScopeInTx(tx: Tx, accountId: string) {
    const [shares, discussions, ownedSessions, responsibilitySessionIds, machines] = await Promise.all([
        readSessionAccessGrantsForAccountErasureInTx(tx, accountId),
        readDiscussionAccessGrantsForAccountErasureInTx(tx, accountId),
        tx.session.findMany({ where: { accountId }, select: { id: true } }),
        readSessionResponsibilityRemovalSessionIdsInTx(tx, accountId),
        readMachineAccessGrantsForAccountErasureInTx(tx, accountId),
    ]);
    // Physical deletion cascades owned Machines and received/authored grants.
    // Admit their current audience before lifecycle locks, even when a foreign
    // grant creator no longer has access to the Machine it once shared.
    const machineIds = machines.sort();
    const machineAudiences = await readMachineAudienceAccountIdsForMachinesInTx(tx, machineIds);
    const machineAccountIds = [...new Set([...machineAudiences.values()].flat())].sort();
    const ownedSessionIds = ownedSessions.map(session => session.id).sort();
    // Deleting an owned Session retires its scoped Automations through their
    // real owner, including review, Run, Follow and managed-wake projections.
    const scopedAutomations = await tx.automation.findMany({ where: {
        accountId, scopeSessionId: { in: ownedSessionIds }, deletedAt: null,
    }, select: { id: true, scopeSessionId: true } });
    const automationIds = scopedAutomations.map(automation => automation.id);
    const [discussionAudiences, workflowAudience, runners] = await Promise.all([
        resolveDiscussionAudiencesInTx(tx, discussions.map(discussion => discussion.id)),
        getWorkflowPublicationAudienceInTx(tx, { accountId, automationIds,
            runWhere: { accountId, automationId: { in: automationIds } } }),
        tx.ephemeralRunnerActivation.findMany({ where: {
            sessionId: { in: ownedSessionIds }, state: 'materialized',
        }, select: { creatorAccountId: true, machineId: true, sessionId: true } }),
    ]);
    const runnerAudiences = await Promise.all(runners.flatMap(runner => runner.machineId
        ? [readAutomationMachineAssignmentRemovalPublicationAudienceInTx(tx, {
            accountId: runner.creatorAccountId, machineId: runner.machineId,
        })] : []));
    return {
        machineIds,
        machineAccountIds,
        ownedSessionIds,
        scopedLifecycleSessionIds: [
            ...scopedAutomations.flatMap(automation => automation.scopeSessionId ? [automation.scopeSessionId] : []),
            ...runners.map(runner => runner.sessionId),
        ],
        sessionIds: [...new Set([...ownedSessionIds, ...shares.map(share => share.sessionId),
            ...responsibilitySessionIds, ...workflowAudience.sessionIds,
            ...runnerAudiences.flatMap(audience => audience.sessionIds)])].sort(),
        discussionIds: discussions.map(discussion => discussion.id).sort(),
        accountIds: [...new Set([accountId, ...machineAccountIds, ...[...discussionAudiences.values()].flat(), ...workflowAudience.accountIds,
            ...runners.map(runner => runner.creatorAccountId), ...runnerAudiences.flatMap(audience => audience.accountIds)])].sort(),
    };
}

/** Lock the existing parents so in-flight FK insertions become visible before
 * capturing the controller wake that follows Account cascade. */
async function publishAccountNativeCredentialPolicyChangesInTx(tx: Tx, accountId: string): Promise<void> {
    const provider = getDbProviderFromEnv(process.env, 'postgres');
    if (provider !== 'sqlite') {
        await tx.$queryRawUnsafe(provider === 'mysql'
            ? 'SELECT `id` FROM `Session` WHERE `accountId` = ? ORDER BY `id` FOR UPDATE'
            : 'SELECT "id" FROM "Session" WHERE "accountId" = $1 ORDER BY "id" FOR UPDATE', accountId);
        await tx.$queryRawUnsafe(provider === 'mysql'
            ? 'SELECT `id` FROM `TeamCredentialResource` WHERE `custodianAccountId` = ? ORDER BY `id` FOR UPDATE'
            : 'SELECT "id" FROM "TeamCredentialResource" WHERE "custodianAccountId" = $1 ORDER BY "id" FOR UPDATE', accountId);
    }
    await publishNativeCredentialPolicyChangesInTx(tx, { accountId });
}

const pendingAdminErasureSchema = z.object({
    actorAccountId: z.string().min(1),
    managedResourceDispositions: AccountErasureRequestV1Schema.shape.managedResourceDispositions,
});

function pendingErasureKey(accountId: string, actor: AccountErasureActor): string {
    return (actor.kind === "self" ? pendingSelfErasurePrefix : pendingAdminErasurePrefix) + accountId;
}

function readPendingErasure(row: Readonly<{ key: string; value: string }>): AccountErasureRequest {
    if (row.key.startsWith(pendingSelfErasurePrefix)) {
        return {
            accountId: row.key.slice(pendingSelfErasurePrefix.length),
            actor: { kind: "self" },
            managedResourceDispositions: AccountErasureRequestV1Schema.shape.managedResourceDispositions.parse(JSON.parse(row.value)),
        };
    }
    const stored = pendingAdminErasureSchema.parse(JSON.parse(row.value));
    return {
        accountId: row.key.slice(pendingAdminErasurePrefix.length),
        actor: { kind: "home_administration", actorAccountId: stored.actorAccountId },
        managedResourceDispositions: stored.managedResourceDispositions,
    };
}

type AccountErasureRequest = Readonly<{
    accountId: string;
    now?: Date;
    /** Defaults to the released present-user erasure of one's own Account. */
    actor?: AccountErasureActor;
    managedResourceDispositions?: readonly ManagedResourceDispositionV1[];
}>;

/**
 * Erases an Account through the sole physical deletion owner. Retirement
 * records self-erasure intent before external IO can interrupt the request.
 */
export async function deleteAccountForErasure(input: AccountErasureRequest): Promise<DeleteAccountForErasureResult> {
    return await eraseAccount(input, "request");
}

/** Resumes admitted Account erasures on the existing retention sweep cadence. */
export async function finishPendingAccountErasures(): Promise<void> {
    const pending = await inReadSnapshot(tx => tx.simpleCache.findMany({
        where: { OR: [
            { key: { startsWith: pendingSelfErasurePrefix } },
            { key: { startsWith: pendingAdminErasurePrefix } },
        ] },
        select: { key: true, value: true },
    }), { singleStatementRead: true });
    if (pending.length === 0) return;

    let deleted = 0;
    // The person and a Home administrator can both have asked for the same Account.
    const unfinished = new Set<string>();
    for (const row of pending) {
        try {
            const outside = readOutsideAccountErasure(row.value);
            if (outside) {
                const prefix = row.key.startsWith(pendingSelfErasurePrefix) ? pendingSelfErasurePrefix : pendingAdminErasurePrefix;
                await finishHostedAccountErasure({ accountId: row.key.slice(prefix.length), env: process.env }, row, outside);
                continue;
            }
            const request = readPendingErasure(row);
            if (unfinished.has(request.accountId)) continue;
            const result = await eraseAccount(request, "resume");
            if (result.status === "deleted") {
                deleted++;
            } else if (result.status !== "already-deleted") {
                if (result.status !== "failed") unfinished.add(request.accountId);
                const reason = result.status === "failed" ? result.code : result.status;
                warn({ module: "account-erasure", accountId: request.accountId, reason }, "Account erasure is still pending");
            }
        } catch (error) {
            // Keep custody for a later sweep and let other Accounts proceed.
            warn({ module: "account-erasure", reason: "completion_error", ...readUnexpectedActionErrorDiagnosticV1(error) },
                "Account erasure completion failed");
        }
    }
    log({ module: "account-erasure", examined: pending.length, deleted }, "Account erasure completion sweep ran");
}

/** Owns retirement, idempotent external cleanup, and the fenced database purge. */
export async function readManualAccountManagedResourceDependenciesInTx(tx: Tx, accountId: string): Promise<readonly ManagedResourceDependencyV1[]> {
    const hostedIdsHandledByErasure = new Set(await listHostedManagedMachineIdsForAccountInTx(tx, accountId));
    return readManagedResourceDependenciesInTx(tx, { kind: "account", accountId, hostedIdsHandledByErasure });
}

/** The read-only deterministic refusal checks used by both preview and retirement. */
export async function readAccountErasureBlockingPreconditionInTx(tx: Tx, accountId: string, fence: 'read' | 'account-mutation' = 'read') {
    const ownership = await assertHomeOwnershipSurvivesTransitionInTx(tx, {
        targetAccountId: accountId, removesAccount: true,
    });
    if (ownership.status === "rejected") return { status: "rejected" as const, code: ownership.code };
    const teamOwnership = await assertTeamOwnershipAllowsAccountErasureInTx(tx, {
        accountId, includeSoleOwnerTeams: true,
    });
    if (teamOwnership.status === "rejected") return { status: "rejected" as const, code: teamOwnership.code };
    const custodyRefusal = await readTeamArtifactCustodyRefusalInTx(tx, { accountId, fence, accountEnds: true });
    if (custodyRefusal) return { status: 'rejected' as const, code: custodyRefusal.error, items: custodyRefusal.items };
    const deploymentCleanup = await purgeRetiredAccountDeploymentGraphInTx(tx, {
        accountId, preflight: true,
    });
    if (deploymentCleanup.status === "rejected") return deploymentCleanup;
    const [activeTransitionId, uploadPending] = await Promise.all([
        readActiveAccountEncryptionTransitionIdInTx(tx, accountId),
        hasPendingAccountPrivateFileUploadInTx(tx, accountId),
    ]);
    return { status: "ok" as const, soleOwnerTeams: teamOwnership.soleOwnerTeams ?? [],
        transitionActive: activeTransitionId !== null, uploadPending,
        retiringEnvironmentControllerIds: deploymentCleanup.retiringEnvironmentControllerIds,
        remainingDeployments: deploymentCleanup.remainingDeployments };
}

async function eraseAccount(input: AccountErasureRequest, invocation: "request" | "resume"): Promise<DeleteAccountForErasureResult> {
    const actor: AccountErasureActor = input.actor ?? { kind: "self" };
    const pendingKey = pendingErasureKey(input.accountId, actor);
    const pendingKeys = pendingAccountErasureKeys(input.accountId);
    const fenceAccounts = async (tx: Tx, admittingActorAccountId: string | null,
        environmentControllerIds?: readonly string[],
    ) => {
        const captured = await readAccountErasureScopeInTx(tx, input.accountId);
        await acquireAccountLifecycleAdmissionInTx(tx, {
            accountId: input.accountId,
            additionalAccountIds: [...captured.accountIds,
                ...(admittingActorAccountId ? [admittingActorAccountId] : [])],
            additionalSessionIds: captured.sessionIds,
            includeLifecyclePublications: true,
            accountErasure: true,
            environmentControllerIds,
        });
        // A wait may expose a newly authored/received grant or cleanup resource.
        // Replay complete admission; never extend its sorted cohort afterward.
        const current = await readAccountErasureScopeInTx(tx, input.accountId);
        const grew = (ids: readonly string[], previous: readonly string[]) => {
            const admitted = new Set(previous);
            return ids.some(id => !admitted.has(id));
        };
        if (grew(current.machineIds, captured.machineIds)
            || grew(current.sessionIds, captured.sessionIds) || grew(current.discussionIds, captured.discussionIds)
            || grew(current.accountIds, captured.accountIds)) {
            throw new TransactionReplayRequiredError('transaction-account-audience-changed');
        }
        return current;
    };
    const capturePreflight = async (tx: Tx) => {
        await fenceAccounts(tx, actor.kind === "home_administration" ? actor.actorAccountId : null);
        const fence = await acquireAccountEncryptionTransitionFenceInTx(
            tx,
            input.accountId,
            "exclusive",
        );
        if (fence.status === "account_not_found") {
            const actorRejection = await admitAccountErasureActorForAbsentTargetInTx(tx, actor);
            if (actorRejection) return { status: "rejected" as const, code: actorRejection };
            const markers = await tx.simpleCache.findMany({
                where: { key: { in: pendingKeys } },
                select: { value: true },
            });
            for (const { value } of markers) {
                const outside = readOutsideAccountErasure(value);
                if (outside) return { status: "outside-pending" as const, pending: outside.pending };
            }
            return { status: "already-deleted" as const };
        }
        if (fence.status === "account_inconsistent") {
            throw new Error("Plugin Account deletion requires a consistent Account encryption mode.");
        }
        let dispositions = input.managedResourceDispositions;
        if (invocation === "resume") {
            const intent = await tx.simpleCache.findUnique({ where: { key: pendingKey }, select: { value: true } });
            if (!intent) return { status: "already-deleted" as const };
            const lifecycle = await tx.account.findUniqueOrThrow({ where: { id: input.accountId }, select: { status: true } });
            if (lifecycle.status !== "disabled") {
                await tx.simpleCache.delete({ where: { key: pendingKey } });
                return { status: "rejected" as const, code: "account_erasure_incomplete" as const };
            }
            dispositions = readPendingErasure({ key: pendingKey, value: intent.value }).managedResourceDispositions;
        }
        // Decide authority for each new request before retirement. The durable
        // marker carries the admitted actor through a later cleanup sweep.
        const actorRejection = invocation === "request"
            ? await admitAccountErasureActorInTx(tx, { actor, accountId: input.accountId }) : null;
        if (actorRejection) return { status: "rejected" as const, code: actorRejection };
        // The preview and retirement consume the same canonical ownership and deployment checks.
        const precondition = await readAccountErasureBlockingPreconditionInTx(tx, input.accountId, 'account-mutation');
        if (precondition.status === "rejected") return precondition;

        const resources = await readManualAccountManagedResourceDependenciesInTx(tx, input.accountId);
        if (!acceptsManagedResourceDispositions(resources, dispositions)) {
            return { status: "rejected" as const, code: "account_erasure_managed_resources_review_required" as const, resources };
        }

        // Reuse the transition owner's bounded cancellation before revoking
        // the caller or deleting source data. A pending chunk commits its
        // progress and leaves the Account available for the same request's retry.
        const transitionAdmission = await admitAccountDataEraseThroughEncryptionTransitionInTx({
            tx,
            accountId: input.accountId,
            ...(input.now ? { now: input.now } : {}),
        });
        if (transitionAdmission.status === "transition_cleanup_pending") {
            return { status: "rejected" as const, code: "account_erasure_transition_cleanup_pending" as const };
        }
        if (transitionAdmission.status === "account_not_found") return { status: "already-deleted" as const };
        if (transitionAdmission.status === "account_inconsistent") {
            throw new Error("Account deletion requires a consistent Account encryption mode.");
        }

        // Keep the caller's authentication usable for retry while a different API
        // replica owns pending IO. The Account fence prevents a new candidate
        // from being captured between this check and the terminal disable.
        if (precondition.uploadPending) {
            return { status: "rejected" as const, code: "account_erasure_upload_pending" as const };
        }

        // Terminal disable and credential revocation commit before the first
        // irreversible external delete. This is what makes the final deletion
        // safe to attempt: once the Account is inactive it can no longer be
        // assigned a Home role, promoted to Team owner, or named as a
        // provisioning target, so it cannot acquire required ownership while
        // its blobs are being removed. A retry of an already-retired Account
        // reports `unchanged` and proceeds.
        const retired = await setAccountStatusInTx(tx, {
            actorAccountId: input.accountId,
            targetAccountId: input.accountId,
            status: "disabled",
            authority: "account_erasure",
        });
        if (retired.status === "rejected") {
            return retired.code === "home_owner_transfer_required"
                ? { status: "rejected" as const, code: "home_owner_transfer_required" as const }
                : { status: "already-deleted" as const };
        }
        await withdrawHostedEscrowArmsInTx(tx, input.accountId, input.now ?? new Date());
        for (const team of precondition.soleOwnerTeams) {
            await enqueueEndingTeamBillingInTx(tx, team, process.env);
        }
        const alreadyRetiring = invocation === "request" && retired.status === "unchanged"
            && await tx.simpleCache.count({ where: { key: { in: pendingKeys } } }) !== 0;
        if (invocation === "request") {
            const value = actor.kind === "self"
                ? JSON.stringify(dispositions ?? [])
                : JSON.stringify({ actorAccountId: actor.actorAccountId, managedResourceDispositions: dispositions ?? [] });
            await tx.simpleCache.upsert({
                where: { key: pendingKey },
                create: { key: pendingKey, value },
                update: { value },
            });
        }
        // Public disclosure retires with access, not with retryable physical IO.
        await withdrawPublicProfileInTx(tx, input.accountId);
        await eraseAccountSupporterProfileInTx(tx, input.accountId);
        // An administrator's erasure is audited when access is revoked and again when the
        // Account is gone, so an erasure that stops in between still has its row (§3.9).
        if (actor.kind === "home_administration" && retired.status === "applied") {
            await recordHomeAdministrationEventInTx(tx, {
                actor: { kind: "account", accountId: actor.actorAccountId },
                target: { kind: "account", id: input.accountId },
                detail: { action: "account.delete", summary: { outcome: "disabled_pending_completion" } },
            });
        }
        await erasePrematerializedEphemeralRunnerActivationsForAccountInTx(tx, {
            creatorAccountId: input.accountId,
        });
        return {
            status: "captured" as const,
            alreadyRetiring,
            dispositions,
            retiringEnvironmentControllerIds: precondition.retiringEnvironmentControllerIds,
            deploymentsMayRemain: precondition.remainingDeployments.length > 0,
            soleOwnerTeamIds: new Set(precondition.soleOwnerTeams.map(team => team.id)),
            locators: await captureAccountErasureBlobLocatorsInTx(tx, input.accountId),
        };
    };
    const preflight = await inTx(capturePreflight, {
        isolationLevel: "ReadCommitted", transactionClass: "account-erasure.retire",
    }).catch((error: unknown) => {
        // Retirement is one transaction, so this failure rolled back before
        // anything was revoked or deleted. Storage errors keep their own
        // retryable mapping; every other cause is a typed, retryable no-op.
        if (isTransactionStorageError(error)) throw error;
        warn({ module: "account-erasure", reason: "retire_failed", invocation, ...readUnexpectedActionErrorDiagnosticV1(error) },
            "Account erasure retirement failed; nothing was deleted");
        return { status: "not_started" as const };
    });
    if (preflight.status === "not_started") return { status: "failed", code: "account_erasure_not_started" };
    if (preflight.status === "outside-pending") return { status: "deleted", unconfirmedExternalSteps: preflight.pending };
    if (preflight.status === "already-deleted") return { status: "already-deleted" };
    if (preflight.status === "rejected") {
        if (preflight.code === "account_erasure_managed_resources_review_required") return { status: "failed", code: preflight.code, resources: preflight.resources };
        if (preflight.code === "account_erasure_deployment_cleanup_required") return { status: "failed", code: preflight.code, blocker: preflight.blocker };
        if (preflight.code === ARTIFACT_KEY_HANDOFF_REQUIRED_V1) return { status: "failed", code: preflight.code, items: preflight.items };
        return { status: "failed", code: preflight.code };
    }
    // The actor was admitted above; Phase C finishes this admitted invocation.
    const capturedLocators = preflight.locators;

    const blobsDeleted = await deleteAccountErasureBlobLocators(capturedLocators);
    const unconfirmed = await attemptOrdinaryHostedMachineErasure(input.accountId, !preflight.alreadyRetiring);
    const readingOwnAccount = actor.kind === "self" || actor.actorAccountId === input.accountId;
    const unconfirmedMachines = unconfirmed.map(({ machine }) => readingOwnAccount ? machine : { managedId: machine.managedId });
    const outsideNotice = { ...(unconfirmedMachines.length ? { unconfirmedMachines } : {}),
        ...(preflight.deploymentsMayRemain ? { deploymentsMayRemain: true as const } : {}) };
    if (!blobsDeleted || (invocation === "request" && unconfirmed.some(({ ownSignIn }) => ownSignIn))) {
        return { status: "disabled_pending_completion", ...outsideNotice };
    }

    // From here on the erasure commits in steps: other people's access ends, then
    // the growing collections go in bounded rounds, then the Account itself.
    // ReadCommitted lets late publication allocate current cursors for the wider
    // Home/Team/Session audience, including Accounts updated during this cleanup.
    const stopped = (result: StoppedErasure["result"]): StoppedErasure => ({ status: "stopped", result });
    const pendingWithNotice = (result: StoppedErasure["result"]): StoppedErasure["result"] =>
        result.status === "disabled_pending_completion" ? { ...result, ...outsideNotice } : result;
    /** The Account must still be the one Phase A retired. A reactivated Account is a
     * partially erased Account that something restored, and deleting on would silently
     * finish an erasure its owner may have since revoked. */
    const admitRetiredAccount = async (tx: Tx) => {
        const fence = await acquireAccountEncryptionTransitionFenceInTx(tx, input.accountId, "exclusive");
        if (fence.status === "account_not_found") return stopped({ status: "already-deleted" });
        if (fence.status === "account_inconsistent") {
            throw new Error("Plugin Account deletion requires a consistent Account encryption mode.");
        }
        const lifecycle = await tx.account.findUnique({ where: { id: input.accountId }, select: { status: true } });
        if (!lifecycle) return stopped({ status: "already-deleted" });
        if (lifecycle.status !== "disabled") {
            await tx.simpleCache.deleteMany({ where: { key: { in: pendingKeys } } });
            return stopped({ status: "failed", code: "account_erasure_incomplete" });
        }
        return { status: "admitted" as const };
    };
    /** The complete review, before the first content row goes and again before the Account row does. */
    const admitDeletion = async (tx: Tx, environmentControllerIds: readonly string[]) => {
        // Retirement already removed this Account from active ownership and
        // prevents new ownership/admission. Its existing Account fence also
        // serializes Session, content and managed-resource publication.
        const erasureScope = await fenceAccounts(tx, null, environmentControllerIds);
        const admission = await admitRetiredAccount(tx);
        if (admission.status === "stopped") return admission;
        // Ownership is rechecked defensively: another transaction may have
        // demoted or retired the remaining owners while the external objects
        // were being deleted.
        const ownership = await assertHomeOwnershipSurvivesTransitionInTx(tx, {
            targetAccountId: input.accountId,
            removesAccount: true,
        });
        if (ownership.status === "rejected") return stopped({ status: "failed", code: ownership.code });
        const teamOwnership = await assertTeamOwnershipAllowsAccountErasureInTx(tx, {
            accountId: input.accountId, includeSoleOwnerTeams: true,
        });
        if (teamOwnership.status === "rejected") return stopped({ status: "failed", code: teamOwnership.code });
        for (const team of teamOwnership.soleOwnerTeams ?? []) {
            if (!preflight.soleOwnerTeamIds.has(team.id)) await enqueueEndingTeamBillingInTx(tx, team, process.env);
        }
        // Retirement already committed. Preserve custody and report pending
        // deletion; the next Home owner request reviews the current resource
        // before erasure can continue.
        const resources = await readManualAccountManagedResourceDependenciesInTx(tx, input.accountId);
        if (!acceptsManagedResourceDispositions(resources, preflight.dispositions)
            || !areAccountErasureBlobsDeleted(await captureAccountErasureBlobLocatorsInTx(tx, input.accountId), capturedLocators)) {
            return stopped({ status: "disabled_pending_completion" });
        }
        return { status: "admitted" as const, erasureScope };
    };
    const stepFailed = (step: string) => (error: unknown) => {
        // Phase A already committed credential revocation, and each step is one
        // transaction, so a failure here rolled back only that step. It can
        // neither become a no-effect refusal nor certify physical deletion: the
        // admitted intent remains durable for the next sweep or an explicit
        // Home-owner recovery, and the caller learns exactly that.
        warn({ module: "account-erasure", reason: "purge_failed", accountId: input.accountId, step, invocation,
            ...readUnexpectedActionErrorDiagnosticV1(error) },
            "Account erasure purge failed; the retired Account remains pending completion");
        return stopped({ status: "disabled_pending_completion" });
    };

    const withdrawn = await inTx(async (tx) => {
        const admission = await admitDeletion(tx, preflight.retiringEnvironmentControllerIds);
        if (admission.status === "stopped") return admission;
        // The deployment owner validates closure before its first mutation, so a refusal changes nothing.
        const deploymentCleanup = await purgeRetiredAccountDeploymentGraphInTx(tx, { accountId: input.accountId });
        if (deploymentCleanup.status === "rejected") {
            return stopped({ status: "failed", code: deploymentCleanup.code, blocker: deploymentCleanup.blocker });
        }
        await publishAccountNativeCredentialPolicyChangesInTx(tx, input.accountId);
        // Before the Sessions and Automations these receipts point to are deleted.
        await detachTeamOwnedWorkflowReceiptsInTx(tx, input.accountId);
        await withdrawErasedAccountAccessInTx(tx, { accountId: input.accountId,
            machineIds: admission.erasureScope.machineIds, machineAccountIds: admission.erasureScope.machineAccountIds });
        await eraseProjectSourceAccountReferencesInTx(tx, input.accountId, deploymentCleanup.retiringSetups);
        // A release keeps its package Artifacts from being deleted.
        await tx.accountPluginUiArtifact.deleteMany({ where: { release: { accountId: input.accountId } } });
        await tx.accountPluginRelease.deleteMany({ where: { accountId: input.accountId } });
        return { status: "withdrawn" as const,
            retiringEnvironmentIds: deploymentCleanup.retiringEnvironments.map(environment => environment.id) };
    }, { isolationLevel: "ReadCommitted", transactionClass: "account-erasure.withdraw-access" }).catch(stepFailed("withdraw-access"));
    if (withdrawn.status === "stopped") return pendingWithNotice(withdrawn.result);

    const rows = await deleteErasedAccountRows({
        accountId: input.accountId,
        deletedBlobIds: new Set(capturedLocators.privateFiles.map(file => file.id)),
        admit: async (tx, audience) => {
            const scope = audience ? await fenceAccounts(tx, null, []) : null;
            const admission = await admitRetiredAccount(tx);
            return admission.status === "stopped" ? admission : { status: "admitted", scope };
        },
        // A request keeps the time one erasure transaction could always take; the sweep finishes the rest.
        ...(invocation === "request" ? { maxElapsedMs: readDatabaseTransactionTimeoutsFromEnv(
            process.env, getDbProviderFromEnv(process.env, "postgres")).timeoutMs } : {}),
    });
    if (rows.status === "stopped") return pendingWithNotice(rows.result);
    if (rows.status === "unfinished") return pendingWithNotice({ status: "disabled_pending_completion" });

    const purged = await inTx(async (tx) => {
        const admission = await admitDeletion(tx, []);
        if (admission.status === "stopped") return admission;
        const { erasureScope } = admission;
        const machines = await tx.machine.findMany({ where: { accountId: input.accountId }, select: { id: true } });
        await tx.publicShareAccessLog.deleteMany({ where: { userId: input.accountId } });
        await deleteRetiredAccountSessionsInTx(tx, {
            accountId: input.accountId,
            sessionIds: erasureScope.ownedSessionIds,
            scopedLifecycleSessionIds: erasureScope.scopedLifecycleSessionIds,
        });
        await erasePrematerializedEphemeralRunnerActivationsForAccountInTx(tx, {
            creatorAccountId: input.accountId,
        });
        await clearSessionResponsibilitiesForAccountRemovalInTx(tx, { accountId: input.accountId });
        // Requester erasure removes its tuples, never a foreign Machine.
        // Custodian erasure also removes every tuple referencing its Machines,
        // but foreign requester Sessions and their retained history survive.
        await tx.accessKey.deleteMany({ where: { accountId: input.accountId } });
        await tx.usageReport.deleteMany({ where: { accountId: input.accountId } });
        await tx.accountPushToken.deleteMany({ where: { accountId: input.accountId } });
        await tx.artifact.deleteMany({ where: { accountId: input.accountId } });
        await tx.uploadedFile.deleteMany({ where: { accountId: input.accountId } });
        // Manual responsibility destroys Account custody, not the native resource.
        // The exact recovery facts were reviewed before retirement; no secret escrow survives erasure.
        const managedMachineWhere = { custodianAccountId: input.accountId };
        const managedMachines = await tx.managedMachine.findMany({ where: managedMachineWhere, select: { id: true } });
        const outside = makeInitialOutsideAccountErasure(await readAccountErasureBrokerOperationsInTx(tx, input.accountId), process.env);
        const marker = { key: pendingKey, value: JSON.stringify(outside) };
        await tx.managedMachine.deleteMany({ where: managedMachineWhere });
        await eraseMachineMaintenancePoliciesForAccountInTx(tx, input.accountId);
        await deleteErasedAccountMachinesInTx(tx, { accountId: input.accountId,
            machineIds: machines.map(machine => machine.id), machineAccountIds: erasureScope.machineAccountIds });
        await cleanupPluginWebhooksForAccountDeletionTxV1(tx, {
            accountId: input.accountId,
            ...(input.now ? { now: input.now } : {}),
        });
        // Publish the physical removal in the same transaction. The existing
        // AccountChange owner schedules its socket wake after commit, so no
        // observer can refresh between this marker and the row deletion.
        await publishHomeGovernanceChangedInTx(tx, {
            facet: "roster",
            excludeAccountIds: [input.accountId],
        });
        // Membership rows disappear with the Account. Publish while they still
        // identify the exact affected Teams, through the ordinary Team-change
        // audience owner, so every retained Team view observes the removal.
        await publishAccountTeamMembershipsChangedInTx(tx, {
            accountId: input.accountId,
            excludeAccountIds: [input.accountId],
            accountErasing: true,
        });
        // This already-exclusively-admitted erasure is the sole resource-tail
        // exception: allocate queued invalidations before the Account and its
        // retained rows disappear through their existing FK cascades/SET NULL.
        const deletedAccountId = input.accountId;
        // Deployment purge already queued the retiring Environment controllers.
        await markAccountChangesBatch(tx, await readAccountAssignmentResidencyChangesInTx(tx, deletedAccountId, { environmentControllerIds: [] }));
        enqueueAccountChangePublication(tx, [deletedAccountId], async publicationTx => {
            const usageResources = await publicationTx.usageEvent.groupBy({
                by: ['teamCredentialResourceId'], _min: { observedAt: true }, _max: { observedAt: true },
                where: { accountId: deletedAccountId, teamCredentialResourceId: { not: null } },
            });
            await clearAccountPlanAddOnsInTx(publicationTx, deletedAccountId);
            await clearProviderPlanCandidatesInTx(publicationTx, deletedAccountId);
            await clearBillingReconcileEpochInTx(publicationTx, deletedAccountId);
            await clearManagedServerEnrollmentsInTx(publicationTx, deletedAccountId);
            await eraseMachineRecoveryNoticeRequestsForAccountInTx(publicationTx, deletedAccountId);
            await releaseErasedAccountCloudGrowthUsageInTx(publicationTx, deletedAccountId);
            await publicationTx.hostedUsageBucket.deleteMany({ where: { ownerKind: 'account', ownerId: deletedAccountId } });
            await anonymizeAccountDailyCostsInTx(publicationTx, deletedAccountId);
            await eraseSessionRetentionNoticeInTx(publicationTx, deletedAccountId);
            // Commit the minimum outside custody atomically with the physical purge.
            await publicationTx.simpleCache.deleteMany({ where: { key: { in: pendingKeys, not: marker.key } } });
            await publicationTx.simpleCache.upsert({
                where: { key: marker.key }, create: marker, update: { value: marker.value },
            });
            const catalogChanged = await eraseCommunityIndexAccountInTx(publicationTx, deletedAccountId);
            await deleteDiscussionMessageReactionsInTx(publicationTx, { ownerAccountId: deletedAccountId });
            const machineAuditTargetIds = managedMachines.map(machine => machine.id);
            await publicationTx.homeAdministrationEvent.deleteMany({ where: { OR: [
                { actorAccountId: deletedAccountId },
                { targetKind: "account", targetId: deletedAccountId },
                ...(machineAuditTargetIds.length ? [{ targetKind: "machine", targetId: { in: machineAuditTargetIds } }] : []),
            ] } });
            // Team grants retain their authority and anonymize their author through the FK.
            // Account-owned grants keep the original author-erasure withdrawal.
            await publicationTx.artifactGrant.deleteMany({
                where: { createdByAccountId: deletedAccountId, artifact: { accountId: { not: null } } },
            });
            await deleteErasedAccountRunsInTx(publicationTx, deletedAccountId);
            const teamIds = (await publicationTx.teamMembership.findMany({ where: { accountId: deletedAccountId }, select: { teamId: true } }))
                .map(({ teamId }) => teamId);
            await publicationTx.account.delete({ where: { id: deletedAccountId } });
            // Recovery of an ownerless Team promotes one of its members, so without any membership nobody can open it
            // again. A Team stays while it holds files, sign-in connections, directories, GitHub Apps, Machine pools or
            // cloud computer presets: cleaning up a running cloud computer needs its preset and the Team's credential.
            for (const id of teamIds) {
                const ended = await publicationTx.team.deleteMany({ where: { id,
                    memberships: { none: {} }, ownedArtifacts: { none: {} }, machinePools: { none: {} }, managedMachinePresets: { none: {} }, githubAppRegistrations: { none: {} },
                    identityProviderInstances: { none: {} }, identityConnections: { none: {} }, directorySources: { none: {} } } });
                if (ended.count !== 1) continue;
                await deleteProjectSourcesOfEndedTeamInTx(publicationTx, id);
                await forgetSubscriberInTx(publicationTx, 'team', id, new Date());
            }
            await refreshTeamCredentialUsageCountersInTx(publicationTx, {
                resourceIds: usageResources.flatMap(row => row.teamCredentialResourceId ? [row.teamCredentialResourceId] : []),
                changedObservedAts: usageResources.flatMap(row => [
                    ...(row._min.observedAt ? [row._min.observedAt] : []),
                    ...(row._max.observedAt ? [row._max.observedAt] : []),
                ]),
            });
            // Publish after the Account FK cascades so Like and Follow removal use the same lock order.
            if (catalogChanged) await writeCommunityIndexCatalogRevisionInTx(publicationTx, 'advance');
        });
        return { status: "purged" as const, outside, marker };
    }, { isolationLevel: "ReadCommitted", transactionClass: "account-erasure.delete-retired" }).catch(stepFailed("delete-retired"));
    if (purged.status === "stopped") return pendingWithNotice(purged.result);
    const unconfirmedExternalSteps = await finishHostedAccountErasure(
        { accountId: input.accountId, env: process.env }, purged.marker, purged.outside,
    );
    let analyticsUnconfirmed = false;
    for (const environmentId of withdrawn.retiringEnvironmentIds) {
        if (!await finishHostedAnalyticsEnvironmentErasure(environmentId, process.env)) analyticsUnconfirmed = true;
    }
    if (analyticsUnconfirmed) unconfirmedExternalSteps.push('hosted_analytics');
    return { status: "deleted", unconfirmedExternalSteps, ...outsideNotice };
}
