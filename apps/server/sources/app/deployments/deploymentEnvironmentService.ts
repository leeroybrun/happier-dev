import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { withActionFailureCauseDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import { isDeepStrictEqual } from 'node:util';
import { computeDeploymentEnvironmentUpdateInputDigestV1, createDeploymentEnvironmentContentArtifactIdV1,
    isDeploymentBackupConfigureNativeAdmissionV1, isDeploymentEnvironmentUpdateNativeAdmissionV1, isDeploymentTelemetryNativeAdmissionV1,
    type ExternalActionExecutionAuthorizationBindingV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { DeploymentEnvironmentHeaderV1Schema, DeploymentEnvironmentPrincipalsV1Schema, DeploymentPreviewDataTargetsV1Schema,
    type DeploymentEnvironmentCreateResultV1, type DeploymentEnvironmentCreateStorageInputV1, type DeploymentEnvironmentHeaderV1 } from '@happier-dev/protocol';
import type { DeploymentEnvironmentCreateAdmissionInputV1, DeploymentHostedEnvironmentCreateInputV1 } from '@happier-dev/protocol/deployments/deploymentEnvironmentCreateV1';
import { DEFAULT_DEPLOYMENT_RETAIN_PREVIOUS_DEPLOYMENTS_V1 } from '@happier-dev/protocol/projects/deploymentCreationDefaultsV1';
import { newProjectSourceIdV1 } from '@happier-dev/protocol/projects/sources/projectSourceIdentityV1';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import { applyDeploymentTelemetryFunnelPatchV1, resolveDeploymentTelemetryCapabilitiesV1, withDeploymentHostedEventsV1,
    type DeploymentHostedTelemetrySetStorageInputV1 } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import { encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1, DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1,
    DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readDeploymentDatabaseReadAccessSetupV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { environmentSecretBindingIdentityV1, type EnvironmentSecretBindingV1 } from '@happier-dev/protocol/deployments/storedAppInputV1';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { DeploymentEnvironmentContentV1Schema, resolveDeploymentStoredDefinitionRevisionV1, isDeploymentEnvironmentBindingsOnlyUpdateV1, reconcileDeploymentRemovedDataServicesV1, applyOwnServerEnvironmentConfigurationPatchV1, isEnvironmentSecretBindingManagedByBindingsWriterV1, readRetainedOperationalEnvironmentBindingGrantsV1, type DeploymentEnvironmentTemplateSetInputV1, type DeploymentEnvironmentBackupSetInputV1 } from '@happier-dev/deployments/contracts/v1';
import { captureDeploymentBindingSavedSecretRevisionsV1, matchesDeploymentBindingSavedSecretCapturesV1, normalizeDeploymentBindingSavedSecretRevisionsV1, readDeploymentBindingSavedSecretRevisionsV1,
    type DeploymentBindingSavedSecretRevisionV1,
    isManagedDeploymentDataRoleBindingV1, isOwnServerDataRoleBindingRemovalV1, readRemovedDataRoleSecretResourcesV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import { machineSecretGrantSubjectKey, type MachineSecretGrantV1 } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { type DeploymentBindingsSetStorageInputV1, type DeploymentEnvironmentUpdateStorageInputV1 } from '@happier-dev/protocol/deployments/deploymentStorageInputsV1';
import { environmentSecretBindingInstallationsV1, projectEnvironmentSecretBindingRequiredUsesV1,
    readDeploymentEnvironmentArtifactV1,
    reconcileDeploymentAddedDataServicesV1, selectEnvironmentSecretCapturePurposesV1, type EnvironmentSecretRequiredUsesProjectionV1 } from '@happier-dev/deployments';
import { formatSharedSavedSecretRefV1, parseSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { readSavedSecretResourcesForAccountInTx, validateSavedSecretResourceReferenceCapturesV1,
    readSavedSecretResourcesForPrincipalInTx, publishSavedSecretUsageChangesInTx,
    acquireSavedSecretReferencePublicationAccountsInTx } from '@/app/account/savedSecrets/savedSecretResourceService';
import { defaultRepeatKeyExpiresAt, fetchRepeatKey, fetchRepeatKeys, lockPostgresRepeatKeyInTx, saveRepeatKey } from '@/storage/queue/repeatKey';
import { readTransactionDatabaseTime } from '@/storage/transactionDatabaseTime';
import { getDbProviderFromEnv, isPrismaUniqueConstraintError } from '@/storage/prisma';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import type { Tx } from '@/storage/inTx';
import { publishAutomationAssignmentResidencyChangesInTx } from '@/app/automations/automationChangePublisher';
import type { Prisma } from '@prisma/client';
import { resolveDeploymentEnvironmentAdmissionInTx, admitDeploymentMachineInTx, admitDeploymentMachinesInTx, deploymentFailure, canDeployDeploymentEnvironment, canEditDeploymentEnvironmentData,
    admitDeploymentDefinitionMachinesInTx, readDeploymentDefinitionMachinesInTx, admitDeploymentCopyRestoreRecipientInTx,
    isHostedDeploymentOwner, projectDeploymentSourceAdmissionRead, type DeploymentAuthentication, type DeploymentSourceAdmission } from './deploymentAdmission';
import { createHostedDeploymentStoredContentInTx, deploymentContentReference, plainDeploymentTargetLinkReadInput, readPlainDeploymentContentsInTx, readPlainDeploymentEnvironmentContentInTx, readPlainDeploymentTargetLinkContentInTx, admitDeploymentStoredContentsInTx, updateDeploymentStoredContentInTx, type PlainDeploymentContentReadInput } from './deploymentStoredContent';
import { clearedDeploymentTelemetryPendingAssignment, publishDeploymentChangesInTx, publishDeploymentTelemetryMachinesInTx, projectDeploymentTelemetryCapabilities, readDeploymentTelemetryMachineAudiencesInTx, readWorkersTelemetryCandidate, stampDeploymentTelemetryAssignmentInTx } from './deploymentPublication';
import { syncEnvironmentSecretGrantsInTx, readEnvironmentMachineSecretGrantsInTx, readEnvironmentCopySourceRequiredUses,
    setEnvironmentCopyRestoreSealInTx } from './environmentSecretGrantRepository';
import { readProjectSourceOwnerInTx, readProjectSourceCustodyInTx, createProjectSourceInTx,
    resolveProjectSourceAudienceInTx, resolveProjectSourcesAccessInTx } from '@/app/projects/sources/projectSourceService';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { hasCurrentManagedDataTargetLinkInTx, linkDeploymentTargetForAdmittedEnvironmentInTx, readCurrentManagedDataTargetLinksInTx, updateDeploymentEnvironmentForLinkedTargetsInTx,
    readDeploymentCurrentMachineInstallationsInTx, readDeploymentTargetRuntimeInstallations, type loadDeploymentTargetRowsInTx } from './deploymentTargetLinkService';
import { admitDeploymentEnvironmentPrincipalsInTx, createDeploymentEnvironmentPrincipalRows, deploymentEnvironmentPrincipalSelect,
    readDeploymentEnvironmentPrincipals, replaceDeploymentEnvironmentPrincipalsInTx, sameDeploymentEnvironmentPrincipals,
    type DeploymentEnvironmentPrincipalRow } from './deploymentEnvironmentDeployers';
import { admitPreviewEnvironmentRelationInTx } from './previewEnvironmentRelation';
import { readDeploymentDomainInventoryInTx } from './deploymentDomainService';
import { hasReceiptLinkGrantInTx, readReceiptLinkGranteesInTx } from '@/app/artifacts/artifactSourceReaders';
import { admitHostedAnalyticsActivationInTx } from './hostedAnalyticsAdmission';

export type DeploymentEnvironmentRow = NonNullable<Awaited<ReturnType<Tx['deploymentEnvironment']['findUnique']>>>;
export type DeploymentEnvironmentHeaderRow = Pick<
    DeploymentEnvironmentRow,
    | 'id' | 'projectSourceId' | 'createdByAccountId' | 'revision' | 'protection' | 'purpose'
    | 'previewTemplateEnvironmentId' | 'previewRepositoryId' | 'previewPullRequestId'
    | 'previewTargetLinkId' | 'previewCompanionOfEnvironmentId' | 'deployerMode'
    | 'dataEditorMode' | 'dataAgentAccess' | 'controllerMachineId' | 'buildMachineId'
    | 'edgeMachineId' | 'telemetryMachineId' | 'telemetryEventsEnabled' | 'runtimeTargetLinkId'
    | 'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'
    | 'createdAt' | 'updatedAt' | 'deletedAt'
>;
export const DEPLOYMENT_ENVIRONMENT_HEADER_SELECT = {
    id: true,
    projectSourceId: true,
    createdByAccountId: true,
    revision: true,
    protection: true,
    purpose: true,
    previewTemplateEnvironmentId: true,
    previewRepositoryId: true,
    previewPullRequestId: true,
    previewTargetLinkId: true,
    previewCompanionOfEnvironmentId: true,
    deployerMode: true,
    dataEditorMode: true,
    dataAgentAccess: true,
    controllerMachineId: true,
    buildMachineId: true,
    edgeMachineId: true,
    telemetryMachineId: true,
    telemetryEventsEnabled: true,
    runtimeTargetLinkId: true,
    contentArtifactId: true,
    contentHeaderVersion: true,
    contentBodyVersion: true,
    createdAt: true,
    updatedAt: true,
    deletedAt: true,
} as const satisfies Prisma.DeploymentEnvironmentSelect;
export type AdmittedDeploymentEnvironment = Extract<Awaited<ReturnType<typeof loadDeploymentEnvironmentInTx>>, { ok: true }>;

/** A refused first link must unwind the enclosing Environment transaction. */
export class DeploymentEnvironmentCreationError extends Error {
    constructor(readonly failure: Extract<DeploymentEnvironmentCreateResultV1, { ok: false }>) {
        super(failure.error);
        this.name = 'DeploymentEnvironmentCreationError';
    }
}

/** Environment row/revision and creation-intent locks own write exclusion, independently of Account publication. */
export function deploymentWriteIsolationLevel(hostedIngress = false): 'ReadCommitted' | 'Serializable' {
    // Hosted receipts also debit a monthly bucket shared across Environments and ingress producers.
    if (hostedIngress) return 'Serializable';
    return resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres')) === 'postgres' ? 'ReadCommitted' : 'Serializable';
}

/** One Environment row serializes receipt admission across every supported database provider. */
export async function lockDeploymentEnvironmentInTx(tx: Tx, environmentId: string): Promise<void> {
    const provider = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    if (provider === 'postgres') await tx.$queryRawUnsafe('SELECT "id" FROM "DeploymentEnvironment" WHERE "id" = $1 FOR UPDATE', environmentId);
    if (provider === 'mysql') await tx.$queryRawUnsafe('SELECT `id` FROM `DeploymentEnvironment` WHERE `id` = ? FOR UPDATE', environmentId);
    // SQLite's existing serialized writer transaction owns its write exclusion.
}

/** Batch-lock Environment rows in deterministic ascending id order across every supported database provider. */
export async function lockDeploymentEnvironmentsInTx(tx: Tx, environmentIds: readonly string[]): Promise<void> {
    const unique = [...new Set(environmentIds)].sort();
    if (unique.length === 0) return;
    if (unique.length === 1) {
        await lockDeploymentEnvironmentInTx(tx, unique[0]!);
        return;
    }
    const provider = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    if (provider === 'postgres') {
        for (const chunk of portableQueryChunks({ values: unique, bindingsPerValue: 1 })) {
            const placeholders = chunk.map((_, index) => `$${index + 1}`).join(', ');
            await tx.$queryRawUnsafe(
                `SELECT "id" FROM "DeploymentEnvironment" WHERE "id" IN (${placeholders}) ORDER BY "id" ASC FOR UPDATE`,
                ...chunk,
            );
        }
    }
    if (provider === 'mysql') {
        for (const chunk of portableQueryChunks({ values: unique, bindingsPerValue: 1 })) {
            const placeholders = chunk.map(() => '?').join(', ');
            await tx.$queryRawUnsafe(
                `SELECT \`id\` FROM \`DeploymentEnvironment\` WHERE \`id\` IN (${placeholders}) ORDER BY \`id\` ASC FOR UPDATE`,
                ...chunk,
            );
        }
    }
    // SQLite's existing serialized writer transaction owns its write exclusion.
}

/** A named data companion inherits the template of its one persisted preview relation. */
export function readDeploymentPreviewTemplateEnvironmentId(row: Readonly<{
    previewTemplateEnvironmentId: string | null;
    previewCompanionOfEnvironmentId?: string | null;
    previewCompanionOfEnvironment?: Readonly<{ previewTemplateEnvironmentId: string | null }> | null;
}>): string | undefined {
    return (row.previewCompanionOfEnvironmentId
        ? row.previewCompanionOfEnvironment?.previewTemplateEnvironmentId
        : row.previewTemplateEnvironmentId) ?? undefined;
}

/** Database access has one policy owner. Preview targets keep their own custody and inherit their template's policy. */
export async function readDeploymentDatabasePolicyInTx(tx: Tx, row: AdmittedDeploymentEnvironment['row']) {
    if (row.purpose === 'standard' && !row.previewCompanionOfEnvironmentId) return row;
    const templateId = readDeploymentPreviewTemplateEnvironmentId(row);
    if (!templateId) return null;
    return tx.deploymentEnvironment.findFirst({
        where: { id: templateId, projectSourceId: row.projectSourceId, purpose: 'standard',
            deletedAt: null, previewCompanionOfEnvironmentId: null },
        select: { id: true, revision: true, deletedAt: true, dataEditorMode: true, dataAgentAccess: true,
            principals: deploymentEnvironmentPrincipalSelect },
    });
}

export function canManageDeploymentEnvironmentBindings(admission: DeploymentSourceAdmission,
    row: Pick<DeploymentEnvironmentRow, 'deletedAt'>, admittedBindingsManagement?: true,
): boolean {
    return (admission.canManage || admittedBindingsManagement === true) && !row.deletedAt;
}

export function projectDeploymentEnvironmentHeader(row: DeploymentEnvironmentHeaderRow & Readonly<{
    principals?: readonly DeploymentEnvironmentPrincipalRow[];
    previewCompanionOfEnvironment?: Readonly<{ previewTemplateEnvironmentId: string | null }> | null;
}>, serverId: string, admission: DeploymentSourceAdmission, admittedBindingsManagement?: true,
    databasePolicy: (Parameters<typeof canEditDeploymentEnvironmentData>[1] & Pick<DeploymentEnvironmentRow, 'dataAgentAccess'>) | null = row,
    options?: Readonly<{ contentRedacted?: true }>): DeploymentEnvironmentHeaderV1 {
    const canDeploy = canDeployDeploymentEnvironment(admission, row);
    const previewTemplateEnvironmentId = readDeploymentPreviewTemplateEnvironmentId(row);
    const telemetryPlacement = options?.contentRedacted
        ? undefined
        : row.telemetryMachineId ? 'machine' : row.telemetryEventsEnabled ? 'hosted' : undefined;
    return {
        v: 1, id: row.id, serverId, projectSourceId: row.projectSourceId, revision: row.revision,
        owner: admission.owner,
        protection: row.protection as DeploymentEnvironmentHeaderV1['protection'],
        purpose: row.purpose as DeploymentEnvironmentHeaderV1['purpose'],
        deployerMode: row.deployerMode as DeploymentEnvironmentHeaderV1['deployerMode'],
        ...(previewTemplateEnvironmentId ? { previewTemplateEnvironmentId } : {}),
        ...(row.previewCompanionOfEnvironmentId ? { previewCompanionOfEnvironmentId: row.previewCompanionOfEnvironmentId } : {}),
        ...(row.purpose === 'preview' ? {
            previewRepositoryId: row.previewRepositoryId ?? undefined,
            previewPullRequestId: row.previewPullRequestId ?? undefined,
            previewTargetLinkId: row.previewTargetLinkId ?? undefined,
        } : {}),
        ...(row.principals ? { deployerPrincipals: readDeploymentEnvironmentPrincipals(row.principals, 'deploy') } : {}),
        dataEditorMode: (databasePolicy?.dataEditorMode ?? 'off') as DeploymentEnvironmentHeaderV1['dataEditorMode'],
        dataAgentAccess: (databasePolicy?.dataAgentAccess ?? 'none') as DeploymentEnvironmentHeaderV1['dataAgentAccess'],
        ...(databasePolicy?.principals ? { dataEditors: readDeploymentEnvironmentPrincipals(databasePolicy.principals, 'dataEdit') } : {}),
        controllerMachineId: row.controllerMachineId,
        telemetryMachineId: row.telemetryMachineId,
        ...(telemetryPlacement ? { telemetryPlacement } : {}),
        ...(row.buildMachineId ? { buildMachineId: row.buildMachineId } : {}),
        // Full mode lives in protected content; null edge custody never implies Tunnel.
        ...(row.edgeMachineId ? { ingress: { kind: 'edgeCaddy' as const, edgeMachineId: row.edgeMachineId } } : {}),
        ...(row.runtimeTargetLinkId ? { runtimeTargetLinkId: row.runtimeTargetLinkId } : {}),
        ...deploymentContentReference(row),
        ...(options?.contentRedacted ? { contentRedacted: true as const } : {}),
        capabilities: { role: admission.canManage ? 'manager' : canDeploy ? 'deployer' : 'reader',
            read: true, deploy: canDeploy, editData: !row.deletedAt && databasePolicy !== null
                && canEditDeploymentEnvironmentData(admission, databasePolicy), manage: admission.canManage && !row.deletedAt,
            manageBindings: canManageDeploymentEnvironmentBindings(admission, row, admittedBindingsManagement),
            manageTargets: admission.canManage && !row.deletedAt,
            delete: admission.canManage && !row.deletedAt },
        createdByAccountId: row.createdByAccountId, createdAtMs: row.createdAt.getTime(), updatedAtMs: row.updatedAt.getTime(),
        ...(row.deletedAt ? { deletedAtMs: row.deletedAt.getTime() } : {}),
    };
}

async function loadDeploymentEnvironmentWithRowInTx(
    tx: Tx,
    actorAccountId: string,
    serverId: string,
    environmentId: string,
    authentication: DeploymentAuthentication = {},
    acceptedRead?: Readonly<{ environmentId: string }>,
    knownSourceAdmission?: Readonly<{ projectSourceId: string; admission: DeploymentSourceAdmission }>,
) {
    const row = await tx.deploymentEnvironment.findUnique({ where: { id: environmentId },
        include: { principals: deploymentEnvironmentPrincipalSelect,
            previewCompanionOfEnvironment: { select: { previewTemplateEnvironmentId: true } } } });
    if (!row) {
        return { result: deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.load', causeKind: 'not_found' }), row: null } as const;
    }
    if (acceptedRead?.environmentId === row.id) {
        const custody = await readProjectSourceCustodyInTx(tx, row.projectSourceId);
        if (!custody) {
            return { result: deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.load.source_custody', causeKind: 'binding_missing' }), row } as const;
        }
        return { result: { ok: true as const, row, admission: { ...custody,
            canManage: false, canDeployMember: false, effectivePrincipals: [] } satisfies DeploymentSourceAdmission }, row } as const;
    }
    if (knownSourceAdmission && row.projectSourceId === knownSourceAdmission.projectSourceId) {
        if (await readCurrentServerIdentityId(process.env, tx) !== serverId) {
            return { result: deploymentFailure('deployment_unavailable', { phase: 'deployment.source.admission.server', causeKind: 'server_mismatch' }), row } as const;
        }
        return { result: { ok: true as const, row, admission: knownSourceAdmission.admission }, row } as const;
    }
    const source = await resolveDeploymentEnvironmentAdmissionInTx(tx, actorAccountId, { serverId, projectSourceId: row.projectSourceId }, authentication);
    if (!source.ok) return { result: source, row } as const;
    return { result: { ok: true as const, row, admission: source.admission }, row } as const;
}

/** Mutations and new reads resolve Source authority; accepted finite reads consume their scoped admission. */
export async function loadDeploymentEnvironmentInTx(tx: Tx, actorAccountId: string, serverId: string, environmentId: string,
    authentication: DeploymentAuthentication = {},
    acceptedRead?: Readonly<{ environmentId: string }>,
    knownSourceAdmission?: Readonly<{ projectSourceId: string; admission: DeploymentSourceAdmission }>,
) {
    return (await loadDeploymentEnvironmentWithRowInTx(
        tx, actorAccountId, serverId, environmentId, authentication, acceptedRead, knownSourceAdmission,
    )).result;
}

export type DeploymentLinkGrantReadScope =
    | Readonly<{ kind: 'link'; targetLinkId: string }>
    | Readonly<{ kind: 'environment' }>;

/**
 * Canonical read-only Environment loader with standalone Link View grant fallback.
 * When Project Source access is absent, admits read-only access iff the actor holds a
 * Link View grant on the exact Link or on at least one Link in the Environment.
 */
export async function loadDeploymentEnvironmentForReadInTx(
    tx: Tx,
    actorAccountId: string,
    serverId: string,
    environmentId: string,
    authentication: DeploymentAuthentication = {},
    options?: Readonly<{
        acceptedRead?: Readonly<{ environmentId: string }>;
        linkGrant?: DeploymentLinkGrantReadScope;
    }>,
) {
    const { result: loaded, row } = await loadDeploymentEnvironmentWithRowInTx(
        tx, actorAccountId, serverId, environmentId, authentication, options?.acceptedRead,
    );
    if (loaded.ok) {
        return { ...loaded, linkGrantOnly: false as const, grantedLinkIds: undefined };
    }
    if (!options?.linkGrant || !row) return loaded;
    if (await readCurrentServerIdentityId(process.env, tx) !== serverId) {
        return deploymentFailure('deployment_unavailable', { phase: 'deployment.source.admission.server', causeKind: 'server_mismatch' });
    }
    let grantedLinkIds: ReadonlySet<string>;
    if (options.linkGrant.kind === 'link') {
        const link = await tx.deploymentTargetLink.findFirst({
            where: { id: options.linkGrant.targetLinkId, environmentId: row.id },
            select: { id: true },
        });
        if (!link || !await hasReceiptLinkGrantInTx(tx, link.id, actorAccountId, authentication)) return loaded;
        grantedLinkIds = new Set([link.id]);
    } else {
        const grantees = await readReceiptLinkGranteesInTx(tx, { environmentId: row.id }, actorAccountId, authentication);
        const ids = [...grantees].flatMap(([linkId, accounts]) => accounts.has(actorAccountId) ? [linkId] : []);
        if (ids.length === 0) return loaded;
        grantedLinkIds = new Set(ids);
    }
    const custody = await readProjectSourceCustodyInTx(tx, row.projectSourceId);
    if (!custody) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.load.source_custody', causeKind: 'binding_missing' });
    return {
        ok: true as const,
        row,
        admission: {
            ...custody,
            canManage: false,
            canDeployMember: false,
            effectivePrincipals: [],
        } satisfies DeploymentSourceAdmission,
        linkGrantOnly: true as const,
        grantedLinkIds,
    };
}

/**
 * A Link View grant alone admits a Guest's read of that Link's database and receipts, so only a
 * manager of the Link's Environment may mint, change or remove one. A Team-admin custody grant on
 * the Link Artifact is storage custody, not Environment management. Other Artifacts are unaffected.
 */
export async function mayManageDeploymentTargetLinkGrantsForArtifactsInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; artifactIds: readonly string[];
    authentication?: DeploymentAuthentication;
}>): Promise<boolean> {
    const uniqueArtifactIds = [...new Set(input.artifactIds)];
    if (uniqueArtifactIds.length === 0) return true;
    const environmentIds = new Set<string>();
    for (const ids of portableQueryChunks({ values: uniqueArtifactIds, bindingsPerValue: 1, fixedBindings: 0 })) {
        const links = await tx.deploymentTargetLink.findMany({
            where: { contentArtifactId: { in: [...ids] } },
            select: { environmentId: true },
        });
        for (const link of links) environmentIds.add(link.environmentId);
    }
    if (environmentIds.size === 0) return true;
    if (!await readCurrentServerIdentityId(process.env, tx)) return false;
    const projectSourceIds = new Set<string>();
    for (const ids of portableQueryChunks({ values: [...environmentIds], bindingsPerValue: 1, fixedBindings: 0 })) {
        const environments = await tx.deploymentEnvironment.findMany({
            where: { id: { in: [...ids] } },
            select: { projectSourceId: true },
        });
        if (environments.length !== ids.length) return false;
        for (const environment of environments) projectSourceIds.add(environment.projectSourceId);
    }
    const sources = await resolveProjectSourcesAccessInTx(tx, input.actorAccountId, [...projectSourceIds],
        input.authentication, { includeDeleted: true });
    for (const id of projectSourceIds) {
        const source = projectDeploymentSourceAdmissionRead(sources.get(id));
        if (!source.ok || !source.admission.canManage) return false;
    }
    return true;
}

export async function mayManageDeploymentTargetLinkGrantsInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; artifactId: string;
    authentication?: DeploymentAuthentication;
}>): Promise<boolean> {
    return mayManageDeploymentTargetLinkGrantsForArtifactsInTx(tx, {
        actorAccountId: input.actorAccountId,
        artifactIds: [input.artifactId],
        ...(input.authentication === undefined ? {} : { authentication: input.authentication }),
    });
}

/** Captured receipt admission needs current Environment/Source custody, without re-admitting its work. */
export async function loadDeploymentEnvironmentCustodyInTx(tx: Tx, input: Readonly<{
    serverId: string; environmentId: string; includeRemoved?: boolean;
}>) {
    return admitDeploymentEnvironmentCustodyInTx(tx, input,
        () => tx.deploymentEnvironment.findUnique({ where: { id: input.environmentId } }));
}

/** A signed scope can supply its already-selected Environment without reading it again. */
export async function admitDeploymentEnvironmentCustodyInTx<T extends Pick<DeploymentEnvironmentRow, 'deletedAt' | 'projectSourceId'>>(tx: Tx,
    input: Readonly<{ serverId: string; includeRemoved?: boolean }>, readEnvironment: () => Promise<T | null>,
) {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.serverId) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.custody.server', causeKind: 'server_mismatch' });
    const row = await readEnvironment();
    if (!row || row.deletedAt && !input.includeRemoved) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.custody.load', causeKind: row?.deletedAt ? 'already_deleted' : 'not_found' });
    const custody = await readProjectSourceCustodyInTx(tx, row.projectSourceId);
    if (!custody) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.custody.source', causeKind: 'binding_missing' });
    return { ok: true as const, row, ...custody };
}

/** New installation-proved reads and secret acquisitions still require the Source's Machine grant. */
export async function loadDeploymentEnvironmentForInstalledMachineInTx(tx: Tx, input: Readonly<{
    serverId: string; environmentId: string; machineId: string; installationId: string;
}>) {
    const loaded = await loadDeploymentEnvironmentCustodyInTx(tx, input);
    if (!loaded.ok) return loaded;
    const denied = await admitDeploymentMachineInTx(tx, loaded.owner, input.machineId,
        loaded.row.buildMachineId === input.machineId ? 'build' : 'target', input.installationId);
    return denied ?? loaded;
}

/** Current placement requirements, independent of retained ciphertext for accepted work.
 * Without `purposes` every routed use counts, so operational families stay incomplete.
 * Supplied target and Machine rows must come from this Environment in the same transaction. */
export async function readDeploymentEnvironmentRequiredSecretUsesInTx(tx: Tx,
    row: Pick<DeploymentEnvironmentRow, 'id' | 'runtimeTargetLinkId' | 'buildMachineId' | 'referencedSavedSecretRevisions'>,
    purposes?: Parameters<typeof selectEnvironmentSecretCapturePurposesV1>[1],
    targetRows?: Readonly<Awaited<ReturnType<typeof loadDeploymentTargetRowsInTx>>>,
    currentMachines?: Awaited<ReturnType<typeof readDeploymentCurrentMachineInstallationsInTx>>,
): Promise<EnvironmentSecretRequiredUsesProjectionV1> {
    const captures = purposes ? selectEnvironmentSecretCapturePurposesV1(row.referencedSavedSecretRevisions, purposes)
        : readDeploymentBindingSavedSecretRevisionsV1(row.referencedSavedSecretRevisions);
    if (!captures) return { status: 'incomplete', requiredSecretUses: [] };
    const currentTargets = targetRows && new Map(targetRows.flatMap(target =>
        target.deletedAt === null ? [[target.id, target] as const] : []));
    const link = row.runtimeTargetLinkId
        ? currentTargets
            ? currentTargets.get(row.runtimeTargetLinkId)
            : await tx.deploymentTargetLink.findFirst({
                where: { id: row.runtimeTargetLinkId, environmentId: row.id, deletedAt: null },
                include: { machines: { orderBy: { position: 'asc' } } },
            })
        : null;
    const runtimeMembers = link ? readDeploymentTargetRuntimeInstallations(link) : [];
    const machines = currentMachines ?? await readDeploymentCurrentMachineInstallationsInTx(tx, link, row.buildMachineId);
    const installationFor = (machineId: string) => {
        const machine = machines.get(machineId);
        return machine?.canSeal ? { machineId, installationId: machine.installationId } : null;
    };
    const runtimeInstallations = !row.runtimeTargetLinkId ? [] : runtimeMembers.length > 0 && runtimeMembers.every(member =>
        installationFor(member.machineId)?.installationId === member.installationId)
        ? runtimeMembers : null;
    const registryIds = [...new Set(captures.flatMap(capture => capture.requiredBindings?.flatMap(binding =>
        binding.purpose === 'registry' ? [binding.targetLinkId] : []) ?? []))];
    const currentRegistryTargetLinkIds = currentTargets ? registryIds.filter(id => currentTargets.has(id)) : [];
    if (!currentTargets) {
        for (const ids of portableQueryChunks({ values: registryIds, bindingsPerValue: 1 })) {
            const links = await tx.deploymentTargetLink.findMany({ where: { id: { in: [...ids] },
                environmentId: row.id, deletedAt: null }, select: { id: true } });
            currentRegistryTargetLinkIds.push(...links.map(current => current.id));
        }
    }
    return projectEnvironmentSecretBindingRequiredUsesV1({ referencedSavedSecretRevisions: captures,
        runtimeVariablesManagedByProvider: link?.sourceKind === 'plugin' && link.role === 'runtime' && link.detachedAt === null,
        runtimeInstallations, ...(row.buildMachineId ? { buildInstallation: installationFor(row.buildMachineId) } : {}),
        currentRegistryTargetLinkIds });
}

export function deploymentIntentDigest(input: unknown): string {
    return createHash('sha256').update(JSON.stringify(input)).digest('base64url');
}

function environmentCreationRepeatKey(actorAccountId: string, requestKey: string): string {
    return `deployments.environments.create:${actorAccountId}:${requestKey}`;
}

/** Records that an Environment create atomically minted its Project Source so draft discard can only remove that Project. */
export function environmentCreatedProjectRepeatKey(environmentId: string): string {
    return `deployments.environments.created_project:${environmentId}`;
}

/** The host commitment covers private authored content; random Artifact materialization is not a new reviewed intent. */
function environmentCreationIntentDigest(input: DeploymentEnvironmentCreateAdmissionInputV1): string {
    const hasCommitment = 'definitionCommitment' in input && Boolean(input.definitionCommitment)
        || 'copyIntentCommitment' in input && Boolean(input.copyIntentCommitment);
    if (!('contentArtifactId' in input) || !hasCommitment) return deploymentIntentDigest(input);
    const { contentArtifactId: _contentArtifactId, contentHeaderVersion: _contentHeaderVersion,
        contentBodyVersion: _contentBodyVersion, preparedEnvironmentId: _preparedEnvironmentId, firstTargetLink, ...intent } = input;
    if (!firstTargetLink) return deploymentIntentDigest(intent);
    const { contentArtifactId: _targetArtifactId, contentHeaderVersion: _targetHeaderVersion,
        contentBodyVersion: _targetBodyVersion, ...targetIntent } = firstTargetLink;
    return deploymentIntentDigest({ ...intent, firstTargetLink: targetIntent });
}

function parseEnvironmentCreationRepeatValue(value: string) {
    const [digest, environmentId] = value.split(':');
    if (!digest || !environmentId) return null;
    const suffix = value.slice(digest.length + environmentId.length + 2);
    if (!suffix) return { digest, environmentId };
    try { return { digest, environmentId, previewDataTargets: DeploymentPreviewDataTargetsV1Schema.parse(JSON.parse(suffix)) }; }
    catch { return null; }
}

/** Resolve the existing acknowledged create intent; current Environment admission remains the caller's responsibility. */
export async function readCreatedDeploymentEnvironmentIdInTx(tx: Tx, actorAccountId: string, requestKey: string): Promise<string | null> {
    const value = await fetchRepeatKey(tx, environmentCreationRepeatKey(actorAccountId, requestKey), await readTransactionDatabaseTime(tx));
    return value ? parseEnvironmentCreationRepeatValue(value)?.environmentId ?? null : null;
}

/** Batch-resolve existing acknowledged create intents in one time read + one RepeatKey lookup. */
export async function readCreatedDeploymentEnvironmentIdsInTx(
    tx: Tx,
    actorAccountId: string,
    requestKeys: readonly string[],
): Promise<Map<string, string>> {
    const uniqueKeys = [...new Set(requestKeys)];
    const resolved = new Map<string, string>();
    if (uniqueKeys.length === 0) return resolved;
    const now = await readTransactionDatabaseTime(tx);
    const repeatKeysByRequestKey = new Map(uniqueKeys.map(requestKey => [requestKey, environmentCreationRepeatKey(actorAccountId, requestKey)]));
    const values = await fetchRepeatKeys(tx, [...repeatKeysByRequestKey.values()], now);
    for (const [requestKey, repeatKey] of repeatKeysByRequestKey) {
        const value = values.get(repeatKey);
        const environmentId = value ? parseEnvironmentCreationRepeatValue(value)?.environmentId ?? null : null;
        if (environmentId) resolved.set(requestKey, environmentId);
    }
    return resolved;
}

/** Binding writers and pending template captures share one Saved Secret reference admission. */
async function admitDeploymentBindingReferencesInTx(tx: Tx, actorAccountId: string,
    principal: DeploymentSourceAdmission['owner'],
    captures: DeploymentBindingsSetStorageInputV1['referencedSavedSecretRevisions'], authentication: DeploymentAuthentication,
) {
    const references = captures.map(ref => formatSharedSavedSecretRefV1(ref.resourceId));
    const savedSecretRevisions = captures.map(ref => ({ resourceId: ref.resourceId, expectedRevision: ref.revision }));
    const actorResources = savedSecretRevisions.length === 0 ? [] : await readSavedSecretResourcesForAccountInTx(tx, actorAccountId,
        authentication.authenticationAuthority ? { ...authentication, authenticationAuthority: authentication.authenticationAuthority } : undefined,
        savedSecretRevisions.map(ref => ref.resourceId));
    if (!validateSavedSecretResourceReferenceCapturesV1(actorResources, { references, savedSecretRevisions })) {
        return deploymentFailure('deployment_conflict');
    }
    // Selecting one's own resource records workload consent in this link, not
    // in a separate grant exposing the resource to the entire Source audience.
    const ownedReferences = new Set(actorResources.flatMap(resource => 'ref' in resource && resource.relationship === 'owner'
        ? [resource.ref] : []));
    const foreignRevisions = savedSecretRevisions.filter(ref => !ownedReferences.has(formatSharedSavedSecretRefV1(ref.resourceId)));
    if (foreignRevisions.length > 0 && (principal.kind !== 'account' || principal.accountId !== actorAccountId)
        && !validateSavedSecretResourceReferenceCapturesV1(await readSavedSecretResourcesForPrincipalInTx(tx, principal,
            foreignRevisions.map(ref => ref.resourceId)), {
            references: foreignRevisions.map(ref => formatSharedSavedSecretRefV1(ref.resourceId)), savedSecretRevisions: foreignRevisions,
        })) {
        return deploymentFailure('deployment_conflict');
    }
    return null;
}

/** Keep known reference identities while pending binding routing remains incomplete. */
async function preparePendingDeploymentBindingCapturesInTx(tx: Tx, actorAccountId: string,
    admission: DeploymentSourceAdmission, incoming: DeploymentBindingsSetStorageInputV1['referencedSavedSecretRevisions'],
    previous: unknown, authentication: DeploymentAuthentication,
) {
    const retained = readDeploymentBindingSavedSecretRevisionsV1(previous);
    if (!retained) return deploymentFailure('deployment_conflict');
    const resourceIds = [...new Set([...retained, ...incoming].map(capture => capture.resourceId))];
    await acquireSavedSecretReferencePublicationAccountsInTx(tx, { accountId: actorAccountId, resourceIds,
        publicationAccountIds: await resolveProjectSourceAudienceInTx(tx, [admission.source]) });
    const denied = await admitDeploymentBindingReferencesInTx(tx, actorAccountId, admission.owner, incoming, authentication);
    if (denied) return denied;
    const captures = new Map(retained.map(capture => [capture.resourceId, capture]));
    for (const { resourceId, revision } of incoming) captures.set(resourceId, { resourceId, revision });
    return { ok: true as const, captures: normalizeDeploymentBindingSavedSecretRevisionsV1([...captures.values()]) };
}

/** Create an independent private-content relationship after destination management and optional copy-source admission. */
export async function createDeploymentEnvironmentInTx(tx: Tx, actorAccountId: string, input: DeploymentEnvironmentCreateAdmissionInputV1,
    authentication: DeploymentAuthentication = {},
) {
    await lockPostgresRepeatKeyInTx(tx, environmentCreationRepeatKey(actorAccountId, input.requestKey));
    const digest = environmentCreationIntentDigest(input);
    const { newProject, projectSourceId, ...rest } = input;
    if (!newProject) return projectSourceId ? createDeploymentEnvironmentForSourceInTx(tx, actorAccountId,
        { ...rest, projectSourceId }, authentication, digest) : deploymentFailure('deployment_invalid');
    const projectRequestKey = `projects.sources.create:${actorAccountId}:${newProject.requestKey}`;
    await lockPostgresRepeatKeyInTx(tx, projectRequestKey);
    const now = await readTransactionDatabaseTime(tx);
    const projectExisted = (await fetchRepeatKey(tx, projectRequestKey, now)) !== null;
    // Content sealed before this request already names the Project.
    const preparedEnvironmentId = 'preparedEnvironmentId' in input ? input.preparedEnvironmentId : undefined;
    const created = await createProjectSourceInTx(tx, actorAccountId, { ...newProject, serverId: input.serverId }, authentication,
        preparedEnvironmentId && newProjectSourceIdV1(preparedEnvironmentId)).catch((error: unknown) => {
        if (preparedEnvironmentId && isPrismaUniqueConstraintError(error)) {
            throw new DeploymentEnvironmentCreationError(deploymentFailure('deployment_conflict'));
        }
        throw error;
    });
    if (!created.ok) return deploymentFailure(created.error === 'source_conflict' ? 'deployment_conflict' : 'deployment_access_denied');
    const result = await createDeploymentEnvironmentForSourceInTx(tx, actorAccountId,
        { ...rest, projectSourceId: created.source.id }, authentication, digest);
    // The same transaction owns both records. A refused Environment must not leave an orphan Project.
    if (!result.ok) throw new DeploymentEnvironmentCreationError(result);
    if (!projectExisted && !result.replayed) {
        await saveRepeatKey(tx, environmentCreatedProjectRepeatKey(result.environmentId), created.source.id, defaultRepeatKeyExpiresAt(now));
    }
    return result;
}

async function createDeploymentEnvironmentForSourceInTx(tx: Tx, actorAccountId: string,
    request: (Omit<DeploymentEnvironmentCreateStorageInputV1, 'projectSourceId' | 'newProject'>
        & { projectSourceId: string }) | (Omit<DeploymentHostedEnvironmentCreateInputV1, 'projectSourceId' | 'newProject'>
        & { projectSourceId: string }),
    authentication: DeploymentAuthentication, digest: string,
) {
    const prepared = 'contentArtifactId' in request ? request : undefined;
    const source = await resolveDeploymentEnvironmentAdmissionInTx(tx, actorAccountId, { ...request, includeDeletedSource: false }, authentication);
    if (!source.ok) return source;
    if (!source.admission.canManage) return deploymentFailure('deployment_access_denied');
    if (request.controllerMachineId === null && (!isHostedDeploymentOwner(source.admission.owner, actorAccountId)
        || !source.admission.source.repository || request.purpose !== 'standard'
        || prepared?.preview || prepared?.firstTargetLink || prepared?.buildMachineId)) {
        return deploymentFailure('deployment_access_denied');
    }
    if (!await admitDeploymentEnvironmentPrincipalsInTx(tx, source.admission, request.deployerPrincipals ?? [])) {
        return deploymentFailure('deployment_access_denied');
    }
    const knownSourceAdmission = { projectSourceId: source.admission.source.id, admission: source.admission };
    const now = await readTransactionDatabaseTime(tx);
    const repeatKey = environmentCreationRepeatKey(actorAccountId, request.requestKey);
    const repeated = await fetchRepeatKey(tx, repeatKey, now);
    const copyFrom = prepared?.copyFrom;
    if (copyFrom && !repeated) await lockDeploymentEnvironmentInTx(tx, copyFrom.environmentId);
    const copied = copyFrom
        ? await loadDeploymentEnvironmentInTx(tx, actorAccountId, request.serverId, copyFrom.environmentId,
            authentication, undefined, knownSourceAdmission)
        : undefined;
    if (copied && !copied.ok) return copied;
    if (copied?.row.deletedAt) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.copy.source', causeKind: 'already_deleted' });
    if (repeated) {
        const original = parseEnvironmentCreationRepeatValue(repeated);
        if (!original || original.digest !== digest) return deploymentFailure('deployment_conflict');
        const { environmentId } = original;
        const loaded = await loadDeploymentEnvironmentInTx(tx, actorAccountId, request.serverId, environmentId,
            authentication, undefined, knownSourceAdmission);
        return loaded.ok && !loaded.row.deletedAt ? { ok: true as const, environmentId, replayed: true as const,
            projectSourceId: loaded.row.projectSourceId, revision: loaded.row.revision,
            ...(loaded.row.runtimeTargetLinkId ? { runtimeTargetLinkId: loaded.row.runtimeTargetLinkId } : {}),
            ...(original.previewDataTargets ? { previewDataTargets: original.previewDataTargets } : {}) }
            : deploymentFailure('deployment_conflict');
    }
    const hostedEnvironmentId = randomUUID();
    const input: Omit<DeploymentEnvironmentCreateStorageInputV1, 'projectSourceId' | 'newProject'> & { projectSourceId: string }
        = 'contentArtifactId' in request ? request : {
            ...request,
            preparedEnvironmentId: hostedEnvironmentId,
            ...await createHostedDeploymentStoredContentInTx(tx, actorAccountId, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1,
                DeploymentEnvironmentContentV1Schema.parse({
                    name: request.name,
                    retainPreviousDeployments: request.retainPreviousDeployments ?? DEFAULT_DEPLOYMENT_RETAIN_PREVIOUS_DEPLOYMENTS_V1,
                    definition: { kind: 'repository', ref: request.definition.ref },
                    intendedPlatform: request.intendedPlatform, bindings: [],
                }), request.name, hostedEnvironmentId),
        };
    // An acknowledged intent keeps its result after the source advances. New copies capture an exact, independently writable revision.
    if (input.copyFrom && copied?.ok && (copied.row.revision !== input.copyFrom.expectedRevision
        || copied.row.contentArtifactId === input.contentArtifactId)) return deploymentFailure('deployment_conflict');
    const preview = await admitPreviewEnvironmentRelationInTx(tx, actorAccountId, input, authentication, knownSourceAdmission);
    if (!preview.ok) return preview;
    const dataRequests = input.previewDataTargetLinks ?? [];
    const sourceDataById = new Map<string, NonNullable<Awaited<ReturnType<Tx['deploymentTargetLink']['findUnique']>>>>();
    for (const ids of portableQueryChunks({ values: dataRequests.map(item => item.templateDataTargetLinkId),
        bindingsPerValue: 1, fixedBindings: 1 })) {
        const links = await tx.deploymentTargetLink.findMany({ where: { id: { in: [...ids] },
            environmentId: input.preview!.templateEnvironmentId, role: 'data', sourceKind: 'plugin', deletedAt: null, detachedAt: null } });
        for (const link of links) sourceDataById.set(link.id, link);
    }
    for (const item of dataRequests) {
        const link = sourceDataById.get(item.templateDataTargetLinkId);
        if (!link || link.revision !== item.expectedTemplateTargetLinkRevision || link.contentArtifactId === item.contentArtifactId)
            return deploymentFailure('deployment_conflict');
    }
    const machineFailure = await admitDeploymentDefinitionMachinesInTx(tx, actorAccountId, source.admission.owner,
        [...(input.controllerMachineId ? [{ machineId: input.controllerMachineId, role: 'controller' as const }] : []),
            ...(input.buildMachineId ? [{ machineId: input.buildMachineId, role: 'build' as const }] : []),
            ...(input.firstTargetLink?.machines ?? []),
            ...[...sourceDataById.values()].flatMap(link => link.machineId
                ? [{ machineId: link.machineId, installationId: link.installationId ?? undefined }] : [])]);
    if (machineFailure) return machineFailure;
    const content = prepared
        ? await readPlainDeploymentEnvironmentContentInTx(tx, actorAccountId, source.admission.owner, prepared,
            prepared.controllerMachineId === null ? undefined : true)
        : { ok: true as const, content: null };
    if (!content.ok) return content;
    // New Environments, including copies and previews, do not inherit another Environment's recovery ownership.
    if (content.content?.backup !== undefined) return deploymentFailure('deployment_conflict');
    if (content.content?.ingress !== undefined) return deploymentFailure('deployment_conflict');
    if (content.content?.eventsPublicKey !== undefined) return deploymentFailure('deployment_conflict');
    const linkContentFailures = await admitDeploymentStoredContentsInTx(tx, actorAccountId, source.admission.owner,
        [...(input.firstTargetLink ? [input.firstTargetLink] : []), ...dataRequests].map(reference => ({
            reference, expectedStoredKind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, preserveOwnerMode: true })));
    const linkContentFailure = linkContentFailures.find(item => item !== null);
    if (linkContentFailure) return linkContentFailure;
    const pending = input.referencedSavedSecretRevisions ? await preparePendingDeploymentBindingCapturesInTx(tx,
        actorAccountId, source.admission, input.referencedSavedSecretRevisions, [], authentication) : undefined;
    if (pending && !pending.ok) return pending;
    const row = await tx.deploymentEnvironment.create({ data: {
        ...(input.preparedEnvironmentId === undefined ? {} : { id: input.preparedEnvironmentId }),
        projectSourceId: input.projectSourceId, createdByAccountId: actorAccountId,
        protection: input.protection, purpose: input.purpose, deployerMode: input.deployerMode,
        ...preview.relation,
        principals: { create: createDeploymentEnvironmentPrincipalRows(actorAccountId, { deploy: input.deployerPrincipals }) },
        controllerMachineId: input.controllerMachineId, buildMachineId: input.buildMachineId,
        // Pending identities are admitted without claiming completed routing or grants.
        referencedSavedSecretRevisions: pending?.captures ?? [],
        ...deploymentContentReference(input),
    }, include: { principals: deploymentEnvironmentPrincipalSelect,
        previewCompanionOfEnvironment: { select: { previewTemplateEnvironmentId: true } } } }).catch((error: unknown) => {
        if (input.preparedEnvironmentId !== undefined && isPrismaUniqueConstraintError(error)) {
            throw new DeploymentEnvironmentCreationError(deploymentFailure('deployment_conflict'));
        }
        throw error;
    });
    let revision = row.revision;
    let runtimeTargetLinkId: string | undefined;
    if (input.firstTargetLink) {
        const linked = await linkDeploymentTargetForAdmittedEnvironmentInTx(tx, actorAccountId, {
            ...input.firstTargetLink, serverId: input.serverId, environmentId: row.id,
            expectedRevision: row.revision, requestKey: input.requestKey, targetId: 'own-server', role: 'runtime',
        }, { ok: true, row, admission: source.admission }, authentication, { creatingEnvironment: true });
        if (!linked.ok) throw new DeploymentEnvironmentCreationError(linked);
        revision = linked.revision;
        runtimeTargetLinkId = linked.targetLinkId;
    }
    const previewDataTargets: ReturnType<typeof DeploymentPreviewDataTargetsV1Schema.parse> = [];
    for (const item of dataRequests) {
        const sourceLink = sourceDataById.get(item.templateDataTargetLinkId)!;
        const linked = await linkDeploymentTargetForAdmittedEnvironmentInTx(tx, actorAccountId, {
            ...deploymentContentReference(item), serverId: input.serverId, environmentId: row.id, expectedRevision: revision,
            requestKey: `${input.requestKey}:${sourceLink.id}`, targetId: sourceLink.contributionLocalId!, role: 'data',
            source: { kind: 'plugin', contribution: { pluginId: sourceLink.pluginId!, localId: sourceLink.contributionLocalId! } },
            targetKind: sourceLink.targetKind, machines: [],
            ...(sourceLink.machineId ? { machineId: sourceLink.machineId, installationId: sourceLink.installationId! } : {}),
        }, { ok: true, row: { ...row, revision }, admission: source.admission }, authentication, { creatingEnvironment: true });
        if (!linked.ok) throw new DeploymentEnvironmentCreationError(linked);
        revision = linked.revision;
        previewDataTargets.push({ templateDataTargetLinkId: sourceLink.id,
            targetLinkId: linked.targetLinkId, targetLinkRevision: linked.targetLinkRevision });
    }
    if (revision !== row.revision) {
        await updateDeploymentEnvironmentForLinkedTargetsInTx(tx, row.id, row.revision, revision - row.revision, runtimeTargetLinkId);
    }
    if (pending) await publishSavedSecretUsageChangesInTx(tx, pending.captures.map(capture => capture.resourceId));
    await saveRepeatKey(tx, repeatKey, `${digest}:${row.id}${previewDataTargets.length ? `:${JSON.stringify(previewDataTargets)}` : ''}`, defaultRepeatKeyExpiresAt(now));
    if (row.controllerMachineId) await publishAutomationAssignmentResidencyChangesInTx(tx, [row.controllerMachineId]);
    await publishDeploymentChangesInTx(tx, source.admission, row.id, revision);
    return { ok: true as const, environmentId: row.id, projectSourceId: row.projectSourceId, revision,
        ...(input.copyFrom ? { replayed: false as const } : {}),
        ...(runtimeTargetLinkId ? { runtimeTargetLinkId } : {}),
        ...(previewDataTargets.length ? { previewDataTargets } : {}) };
}

/** Definition sub-revisions advance only for document/selectors; unrelated edits retain grants. */
export async function updateDeploymentEnvironmentInTx(tx: Tx, actorAccountId: string,
    input: DeploymentEnvironmentUpdateStorageInputV1, authentication: DeploymentAuthentication = {},
    contentWriter: 'environment' | 'template' | 'backup' = 'environment',
    admitted?: AdmittedDeploymentEnvironment,
    publicationAccountIds?: readonly string[],
    executionBinding?: ExternalActionExecutionAuthorizationBindingV1 | null,
    options?: Readonly<{ skipPublish?: boolean }>,
) {
    if (!admitted) await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const loaded = admitted ?? await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    if (!loaded.ok) return loaded;
    if (loaded.row.deletedAt || !loaded.admission.canManage) return deploymentFailure('deployment_access_denied');
    if (loaded.row.revision !== input.expectedRevision) return deploymentFailure('deployment_conflict');
    const hostedFunnel = input.hostedTelemetryFunnel;
    if (hostedFunnel) {
        if (contentWriter !== 'environment' || loaded.row.controllerMachineId !== null
            || !isHostedDeploymentOwner(loaded.admission.owner, actorAccountId)) {
            return deploymentFailure('deployment_access_denied');
        }
        if (!isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input))) {
            return deploymentFailure('deployment_conflict');
        }
    }
    if (input.cloudflareWorkerBuilds) {
        const native = executionBinding?.deploymentNativeAdmission;
        if (executionBinding?.accountId !== actorAccountId || executionBinding.actionId !== DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1
            || !isDeploymentEnvironmentUpdateNativeAdmissionV1(native) || !native.workerBuilds
            || native.environmentId !== input.environmentId || native.inputDigest !== computeDeploymentEnvironmentUpdateInputDigestV1(input)) {
            return deploymentFailure('deployment_access_denied');
        }
        if (loaded.row.runtimeTargetLinkId !== native.workerBuilds.targetLinkId
            || !isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input))) {
            return deploymentFailure('deployment_conflict');
        }
        return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision };
    }
    if (contentWriter !== 'environment' && input.patch) return deploymentFailure('deployment_conflict');
    const currentDeployerMode = DeploymentEnvironmentHeaderV1Schema.shape.deployerMode.parse(loaded.row.deployerMode);
    const deployerMode = input.patch?.deployerMode ?? currentDeployerMode;
    const principalsChanged = input.patch?.deployerPrincipals !== undefined
        && !sameDeploymentEnvironmentPrincipals(loaded.row.principals, 'deploy', input.patch.deployerPrincipals);
    const dataEditorMode = input.patch?.dataEditorMode ?? loaded.row.dataEditorMode;
    const dataAgentAccess = input.patch?.dataAgentAccess ?? loaded.row.dataAgentAccess;
    const dataEditorsChanged = input.patch?.dataEditors !== undefined
        && !sameDeploymentEnvironmentPrincipals(loaded.row.principals, 'dataEdit', input.patch.dataEditors);
    // Deployers and database editors share one chosen-principal admission against the Source's scope.
    for (const selection of [
        { purpose: 'deploy' as const, mode: deployerMode, currentMode: loaded.row.deployerMode, next: input.patch?.deployerPrincipals },
        { purpose: 'dataEdit' as const, mode: dataEditorMode, currentMode: loaded.row.dataEditorMode, next: input.patch?.dataEditors },
    ]) {
        if (selection.next === undefined && !(selection.mode === 'chosen' && selection.mode !== selection.currentMode)) continue;
        const principals = DeploymentEnvironmentPrincipalsV1Schema.safeParse(selection.next
            ?? readDeploymentEnvironmentPrincipals(loaded.row.principals, selection.purpose));
        if (!principals.success) return deploymentFailure('deployment_invalid');
        if (!await admitDeploymentEnvironmentPrincipalsInTx(tx, loaded.admission, principals.data)) {
            return deploymentFailure('deployment_access_denied');
        }
    }
    const buildMachineId = input.patch?.buildMachineId ?? loaded.row.buildMachineId;
    if (loaded.row.controllerMachineId === null && buildMachineId) return deploymentFailure('unsupported_action');
    const ingress = input.patch?.ingress;
    const edgeMachineId = ingress === undefined ? loaded.row.edgeMachineId : ingress?.kind === 'edgeCaddy' ? ingress.edgeMachineId : null;
    const protection = input.patch?.protection ?? loaded.row.protection;
    if (loaded.row.edgeMachineId && edgeMachineId !== loaded.row.edgeMachineId) {
        const inventory = await readDeploymentDomainInventoryInTx(tx, actorAccountId, input, authentication, loaded);
        if (!inventory.ok) return inventory;
        if (inventory.capturedMachineIds === null || inventory.domains.length > 0
            && !inventory.capturedMachineIds.includes(loaded.row.edgeMachineId)) return deploymentFailure('deployment_conflict');
    }
    type RuntimeLinkRow = NonNullable<Awaited<ReturnType<Tx['deploymentTargetLink']['findFirst']>>> & {
        machines: Awaited<ReturnType<Tx['deploymentTargetLinkMachine']['findMany']>>;
    };
    let runtimeLink: RuntimeLinkRow | null | undefined;
    if (ingress !== undefined && ingress !== null) {
        runtimeLink = loaded.row.runtimeTargetLinkId ? await tx.deploymentTargetLink.findFirst({ where: {
            id: loaded.row.runtimeTargetLinkId, environmentId: loaded.row.id, deletedAt: null,
        }, include: { machines: { orderBy: { position: 'asc' } } } }) : null;
        if (!runtimeLink || runtimeLink.detachedAt !== null || runtimeLink.targetKind !== 'ownServer' || runtimeLink.machines.length === 0
            || ingress.kind === 'edgeCaddy' && runtimeLink.machines.length < 2) return deploymentFailure('deployment_invalid');
    }
    const placementAdmissions = [
        ...(input.patch?.buildMachineId !== undefined && buildMachineId !== loaded.row.buildMachineId
            ? [{ machineId: input.patch.buildMachineId, role: 'build' as const }] : []),
        ...(ingress?.kind === 'edgeCaddy' ? [{ machineId: ingress.edgeMachineId, role: 'target' as const }] : []),
    ];
    const [content, previous] = await readPlainDeploymentContentsInTx(tx, actorAccountId, [
        { owner: loaded.admission.owner, reference: input, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
            open: readDeploymentEnvironmentArtifactV1 },
        { owner: loaded.admission.owner, reference: loaded.row, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
            open: readDeploymentEnvironmentArtifactV1 },
    ]);
    if (!content.ok) return content;
    let previousContent: Awaited<ReturnType<typeof readPlainDeploymentEnvironmentContentInTx>> | undefined;
    let definitionChanged = content.content === null
        && !isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input));
    if (content.content) {
        if (!previous.ok) return previous;
        previousContent = previous;
        if (!isDeepStrictEqual(content.content.ingress, ingress === undefined ? previous.content?.ingress : ingress ?? undefined)) {
            return deploymentFailure('deployment_conflict');
        }
        if (!previous.content) return deploymentFailure('deployment_conflict');
        const candidate = content.content.definition;
        const incumbent = previous.content.definition;
        let reconciled = previous.content;
        if (contentWriter === 'environment' && candidate.kind === 'stored' && !isDeepStrictEqual(incumbent, candidate)) {
            try { reconciled = await reconcileDeploymentRemovedDataServicesV1(previous.content, candidate); }
            catch (error) {
                if (error instanceof Error && 'code' in error && error.code === 'invalid_request') {
                    const phase = 'deployment.compose.parse';
                    return deploymentFailure('deployment_invalid', { phase, causeKind: 'native_failure',
                        error: withActionFailureCauseDiagnostic({}, error, phase) });
                }
                throw error;
            }
        }
        definitionChanged = contentWriter === 'environment' && !isDeepStrictEqual(previous.content, content.content);
        const native = executionBinding?.deploymentNativeAdmission;
        // Authentication admitted this exact prepared private edit; opaque and plain content share that owner.
        const admittedPreparedContent = isDeploymentEnvironmentUpdateNativeAdmissionV1(native)
            && native.environmentId === input.environmentId && native.inputDigest === input.authoredInputDigest;
        const desiredOwnServer = applyOwnServerEnvironmentConfigurationPatchV1(reconciled.ownServer, input.patch?.ownServer ?? {});
        if (contentWriter === 'environment') {
            if ((!input.preparedBindings && !isDeepStrictEqual(previous.content.bindings, content.content.bindings))
                || previous.content.eventsPublicKey !== content.content.eventsPublicKey
                || !isDeepStrictEqual(previous.content.previewProvenance, content.content.previewProvenance)
                || !isDeepStrictEqual(reconciled.template, content.content.template)
                || (!admittedPreparedContent && !isDeepStrictEqual(desiredOwnServer, content.content.ownServer))
                || (!admittedPreparedContent && !isDeepStrictEqual(previous.content.previewTemplate, content.content.previewTemplate))
                || !isDeepStrictEqual(reconciled.backup, content.content.backup)) return deploymentFailure('deployment_conflict');
        } else if (contentWriter === 'backup') {
            if (!isDeepStrictEqual({ ...previous.content, backup: undefined }, { ...content.content, backup: undefined })) {
                return deploymentFailure('deployment_conflict');
            }
        } else {
            // This writer owns only provenance. Definition and credential custody stay with their existing owners.
            const provenance = content.content.template;
            const definition = content.content.definition;
            if (!provenance || !isDeepStrictEqual({ ...previous.content, template: undefined, backup: undefined },
                { ...content.content, template: undefined, backup: undefined })) return deploymentFailure('deployment_conflict');
            // The saved backups stay, or take in the databases this template adds; a daemon before that rule leaves them as they are.
            if (!isDeepStrictEqual(previous.content.backup, content.content.backup) && !isDeepStrictEqual(
                reconcileDeploymentAddedDataServicesV1(previous.content, provenance).backup, content.content.backup)) {
                return deploymentFailure('deployment_conflict');
            }
            if ( definition.kind !== 'stored' || provenance.definition.kind !== 'stored'
                || provenance.definition.contentRevision !== definition.contentRevision
                || provenance.definition.composeDigest !== definition.composeDigest) return deploymentFailure('deployment_conflict');
        }
        if (candidate.kind === 'stored') {
            if (candidate.contentRevision !== resolveDeploymentStoredDefinitionRevisionV1(incumbent, candidate)) {
                return deploymentFailure('deployment_conflict');
            }
        }
    }
    const buildChanged = buildMachineId !== loaded.row.buildMachineId;
    const edgeChanged = edgeMachineId !== loaded.row.edgeMachineId;
    // Prepared content and placement continue in the binding writer, which admits the combined mutation once.
    if (!input.preparedBindings && (definitionChanged || buildChanged || edgeChanged)) {
        const denied = await admitDeploymentDefinitionMachinesInTx(tx, actorAccountId, loaded.admission.owner, [
            ...await readDeploymentDefinitionMachinesInTx(tx, loaded.row),
            ...placementAdmissions,
        ]);
        if (denied) return denied;
    }
    const pending = input.referencedSavedSecretRevisions ? await preparePendingDeploymentBindingCapturesInTx(tx,
        actorAccountId, loaded.admission, input.referencedSavedSecretRevisions, loaded.row.referencedSavedSecretRevisions, authentication) : undefined;
    if (pending && !pending.ok) return pending;
    if (!principalsChanged && deployerMode === loaded.row.deployerMode && !dataEditorsChanged
        && dataEditorMode === loaded.row.dataEditorMode && dataAgentAccess === loaded.row.dataAgentAccess
        && buildMachineId === loaded.row.buildMachineId && edgeMachineId === loaded.row.edgeMachineId && protection === loaded.row.protection
        && !hostedFunnel && !input.preparedBindings && (!pending || isDeepStrictEqual(pending.captures, loaded.row.referencedSavedSecretRevisions))
        && isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input))) {
        return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision };
    }
    if (buildChanged && !buildMachineId) return deploymentFailure('deployment_invalid');
    if (input.preparedBindings) {
        return setDeploymentEnvironmentBindingsForAdmittedEnvironmentInTx(tx, actorAccountId, {
            serverId: input.serverId, environmentId: input.environmentId, expectedRevision: input.expectedRevision,
            ...deploymentContentReference(input), ...input.preparedBindings,
        }, loaded, authentication, { buildMachineId, deployerMode, dataEditorMode, dataAgentAccess,
            ...(ingress !== undefined ? { edgeMachineId } : {}),
            ...(input.patch?.deployerPrincipals !== undefined ? { deployerPrincipals: input.patch.deployerPrincipals } : {}),
            ...(input.patch?.dataEditors !== undefined ? { dataEditors: input.patch.dataEditors } : {}),
            ...(input.patch?.protection !== undefined ? { protection: input.patch.protection } : {}) },
            undefined, { candidateContent: content, ...(previousContent ? { previousContent } : {}),
                ...(runtimeLink !== undefined ? { runtimeLink } : {}), ...(options?.skipPublish ? { skipPublish: true } : {}) });
    }
    if (buildChanged) {
        // Only the canonical plain reader can prove there is no binding custody.
        // Zero grant rows cannot establish that for opaque or unprepared content.
        if (content.content === null || content.content.bindings.length !== 0) return deploymentFailure('client_required');
    }
    let reference = deploymentContentReference(input);
    if (hostedFunnel) {
        if (content.content === null) return deploymentFailure('deployment_content_unavailable');
        const telemetryFunnel = applyDeploymentTelemetryFunnelPatchV1(content.content.telemetryFunnel, hostedFunnel);
        if (!telemetryFunnel) return deploymentFailure('deployment_conflict');
        const updated = await updateDeploymentStoredContentInTx(tx, actorAccountId, loaded.admission, reference, {
            expectedBodyVersion: reference.contentBodyVersion,
            body: encodePlainArtifactStoredContent({ body: JSON.stringify({ ...content.content, telemetryFunnel }) }),
        }, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, [], publicationAccountIds, true);
        if (!updated.ok) return updated;
        reference = updated.reference;
    }
    const changed = await tx.deploymentEnvironment.updateMany({ where: { id: loaded.row.id, revision: input.expectedRevision },
        data: { ...reference,
            ...(pending ? { referencedSavedSecretRevisions: pending.captures } : {}),
            ...(input.patch?.buildMachineId !== undefined ? { buildMachineId: input.patch.buildMachineId } : {}),
            ...(ingress !== undefined ? { edgeMachineId } : {}),
            ...(input.patch?.protection !== undefined ? { protection: input.patch.protection } : {}),
            deployerMode, dataEditorMode, dataAgentAccess,
            revision: { increment: 1 } } });
    if (changed.count !== 1) throw new Error('Locked deployment Environment changed during content CAS');
    if (principalsChanged && input.patch?.deployerPrincipals !== undefined) {
        await replaceDeploymentEnvironmentPrincipalsInTx(tx, loaded.row.id, actorAccountId, 'deploy', loaded.row.principals, input.patch.deployerPrincipals);
    }
    if (dataEditorsChanged && input.patch?.dataEditors !== undefined) {
        await replaceDeploymentEnvironmentPrincipalsInTx(tx, loaded.row.id, actorAccountId, 'dataEdit', loaded.row.principals, input.patch.dataEditors);
    }
    if (pending && !isDeepStrictEqual(pending.captures, loaded.row.referencedSavedSecretRevisions)) {
        await publishSavedSecretUsageChangesInTx(tx, pending.captures.map(capture => capture.resourceId));
    }
    if (!options?.skipPublish) {
        await publishDeploymentChangesInTx(tx, loaded.admission, loaded.row.id, loaded.row.revision + 1, undefined, false, publicationAccountIds);
    }
    return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision + 1 };
}

/** Instantiation's metadata-only admission shares the canonical Environment lock, revision CAS and publication. */
export async function setDeploymentEnvironmentTemplateInTx(tx: Tx, actorAccountId: string,
    input: DeploymentEnvironmentTemplateSetInputV1, authentication: DeploymentAuthentication = {},
) {
    return updateDeploymentEnvironmentInTx(tx, actorAccountId, input, authentication, 'template');
}

/** Backup configuration owns only its content leaf, sharing the Environment admission, lock and revision CAS. */
export async function setDeploymentEnvironmentBackupInTx(tx: Tx, actorAccountId: string,
    input: DeploymentEnvironmentBackupSetInputV1, authentication: DeploymentAuthentication = {},
) {
    return updateDeploymentEnvironmentInTx(tx, actorAccountId, input, authentication, 'backup');
}

/** Complete captures, prepared Artifact and installation grants commit with one Environment CAS. */
export async function setDeploymentEnvironmentBindingsInTx(tx: Tx, actorAccountId: string,
    input: DeploymentBindingsSetStorageInputV1, authentication: DeploymentAuthentication = {},
    executionBinding?: ExternalActionExecutionAuthorizationBindingV1,
) {
    await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const loaded = await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    if (!loaded.ok) return loaded;
    if (loaded.row.deletedAt || !loaded.admission.canManage) return deploymentFailure('deployment_access_denied');
    if (loaded.row.revision !== input.expectedRevision) return deploymentFailure('deployment_conflict');
    if (input.copyRestoreSeal) return setDeploymentEnvironmentCopyRestoreSealInTx(tx, actorAccountId,
        { ...input, copyRestoreSeal: input.copyRestoreSeal }, loaded.row);
    return setDeploymentEnvironmentBindingsForAdmittedEnvironmentInTx(tx, actorAccountId, input, loaded, authentication, undefined, executionBinding);
}

/** Host the Events-only capability with the existing Environment and Artifact revision owners. */
export async function setDeploymentHostedTelemetryInTx(tx: Tx, actorAccountId: string,
    input: DeploymentHostedTelemetrySetStorageInputV1, authentication: DeploymentAuthentication = {},
) {
    await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const loaded = await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    if (!loaded.ok) return loaded;
    const { row, admission } = loaded;
    if (row.deletedAt || !admission.canManage) return deploymentFailure('deployment_access_denied');
    if (row.revision !== input.expectedRevision || row.telemetryMachineId !== null) return deploymentFailure('deployment_conflict');
    const saved = { ok: true as const, state: 'saved' as const, environmentId: row.id };
    if (input.hostedEvents === row.telemetryEventsEnabled) return { ...saved, revision: row.revision };
    if (input.hostedEvents) {
        const activation = await admitHostedAnalyticsActivationInTx(tx, admission.owner, process.env);
        if (!activation.ok) return activation;
    }
    const content = await readPlainDeploymentEnvironmentContentInTx(tx, actorAccountId, admission.owner, row);
    if (!content.ok) return content;
    const sealed = input.sealedContent;
    if (content.content === null && (!sealed || input.hostedEvents !== (sealed.eventsPublicKeyHash !== undefined))) {
        return deploymentFailure('deployment_content_unavailable');
    }
    if (content.content !== null && sealed) return deploymentFailure('deployment_conflict');
    const eventsPublicKey = content.content && input.hostedEvents ? `pub_${randomBytes(32).toString('base64url')}` : undefined;
    const eventsPublicKeyHash = eventsPublicKey ? createHash('sha256').update(eventsPublicKey).digest('hex')
        : sealed?.eventsPublicKeyHash ?? null;
    const body = content.content ? encodePlainArtifactStoredContent({
        body: JSON.stringify(withDeploymentHostedEventsV1(content.content, eventsPublicKey)),
    }) : sealed!.body;
    const update = await updateDeploymentStoredContentInTx(tx, actorAccountId, admission, row, {
        expectedBodyVersion: row.contentBodyVersion, body,
    }, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, [], undefined, content.content ? true : undefined);
    if (!update.ok) return update;
    const changed = await tx.deploymentEnvironment.updateMany({ where: { id: row.id, revision: row.revision }, data: {
        ...update.reference, revision: { increment: 1 }, telemetryEventsEnabled: input.hostedEvents, analyticsPublicKeyHash: eventsPublicKeyHash,
    } });
    if (changed.count !== 1) throw new Error('Locked deployment Environment changed during telemetry CAS');
    await publishDeploymentChangesInTx(tx, admission, row.id, row.revision + 1);
    return { ...saved, revision: row.revision + 1, ...(eventsPublicKey ? { eventsPublicKey } : {}) };
}

/**
 * A cross-Machine Data Move seals the source's backup credential for its destination data installation. The source's
 * content, captures and revision are unchanged; Home creates only that recipient's missing required seals, never their
 * plaintext, and never touches a seal it already holds. The recipient must be the person's own current Machine. The seal is
 * read only by a copy restore on that installation and is dropped by the source's next credential write.
 */
async function setDeploymentEnvironmentCopyRestoreSealInTx(tx: Tx, actorAccountId: string,
    input: DeploymentBindingsSetStorageInputV1 & { copyRestoreSeal: NonNullable<DeploymentBindingsSetStorageInputV1['copyRestoreSeal']> },
    row: Readonly<{ id: string; revision: number; referencedSavedSecretRevisions: unknown;
        contentArtifactId: string | null; contentHeaderVersion: number; contentBodyVersion: number }>,
) {
    const captures = readDeploymentBindingSavedSecretRevisionsV1(row.referencedSavedSecretRevisions);
    const unchanged = captures !== null && isDeepStrictEqual(deploymentContentReference(row), deploymentContentReference(input))
        && isDeepStrictEqual(normalizeDeploymentBindingSavedSecretRevisionsV1(captures),
            normalizeDeploymentBindingSavedSecretRevisionsV1(input.referencedSavedSecretRevisions));
    if (!unchanged || input.telemetryMachineId !== undefined || input.telemetryCapabilities !== undefined || input.eventsPublicKeyHash !== undefined
        || input.targetLinkContent || input.telemetrySyncAcknowledgement || input.retainGrantsForOwnServerDataRoleRemoval) {
        return deploymentFailure('deployment_conflict');
    }
    const recipient = await admitDeploymentCopyRestoreRecipientInTx(tx, actorAccountId, input.copyRestoreSeal);
    if (!recipient.ok) return recipient;
    const required = readEnvironmentCopySourceRequiredUses(row.referencedSavedSecretRevisions, recipient);
    if (!required?.length) return deploymentFailure('deployment_invalid', { phase: 'deployment.copy_restore.backup', causeKind: 'binding_missing' });
    if (!await setEnvironmentCopyRestoreSealInTx(tx, { environmentId: row.id, recipient, requiredSecretUses: required,
        issuer: { homeId: input.serverId, accountId: actorAccountId },
        grants: input.grants })) return deploymentFailure('deployment_conflict');
    return { ok: true as const, environmentId: row.id, revision: row.revision };
}

/** Combined definition/binding edits continue the same locked Environment admission. */
async function setDeploymentEnvironmentBindingsForAdmittedEnvironmentInTx(tx: Tx, actorAccountId: string,
    input: DeploymentBindingsSetStorageInputV1, loaded: AdmittedDeploymentEnvironment, authentication: DeploymentAuthentication,
    placement?: Readonly<{ buildMachineId: string | null; protection?: DeploymentEnvironmentCreateStorageInputV1['protection'];
        edgeMachineId?: string | null;
        deployerMode?: DeploymentEnvironmentCreateStorageInputV1['deployerMode'];
        deployerPrincipals?: readonly PrincipalRefV1[];
        dataEditorMode?: string; dataAgentAccess?: string; dataEditors?: readonly PrincipalRefV1[] }>,
    executionBinding?: ExternalActionExecutionAuthorizationBindingV1,
    preloaded?: Readonly<{
        candidateContent?: Awaited<ReturnType<typeof readPlainDeploymentEnvironmentContentInTx>>;
        previousContent?: Awaited<ReturnType<typeof readPlainDeploymentEnvironmentContentInTx>>;
        runtimeLink?: (NonNullable<Awaited<ReturnType<Tx['deploymentTargetLink']['findFirst']>>> & {
            machines: Awaited<ReturnType<Tx['deploymentTargetLinkMachine']['findMany']>>;
        }) | null;
        skipPublish?: boolean;
    }>,
) {
    // The signed binding writer admits this effect only for Attach or Create Apply.
    const readAccessSetup = readDeploymentDatabaseReadAccessSetupV1(executionBinding?.deploymentReadAdmission);
    const databaseReadBinding = readAccessSetup?.allowsBindingWrite && readAccessSetup.environmentId === input.environmentId
        ? readAccessSetup : undefined;
    const nativeAdmission = executionBinding?.deploymentNativeAdmission;
    const backupConfigure = executionBinding?.actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1
        && isDeploymentBackupConfigureNativeAdmissionV1(nativeAdmission)
        && nativeAdmission.environmentId === loaded.row.id
        && nativeAdmission.intent !== 'test' && nativeAdmission.intent !== 'markNotNeeded' ? nativeAdmission : undefined;
    const telemetryAdmission = executionBinding?.actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1
        && isDeploymentTelemetryNativeAdmissionV1(nativeAdmission) && nativeAdmission.environmentId === loaded.row.id
        ? nativeAdmission : undefined;
    const syncAcknowledgement = input.telemetrySyncAcknowledgement;
    const telemetryRotated = telemetryAdmission?.rotate === true && telemetryAdmission.expectedRevision === input.expectedRevision;
    const telemetryMachineId = input.telemetryMachineId === undefined ? loaded.row.telemetryMachineId : input.telemetryMachineId;
    const telemetryChanged = telemetryMachineId !== loaded.row.telemetryMachineId;
    const previousTelemetryCapabilities = resolveDeploymentTelemetryCapabilitiesV1(projectDeploymentTelemetryCapabilities(loaded.row));
    const telemetryCapabilities = input.telemetryCapabilities === undefined ? previousTelemetryCapabilities
        : resolveDeploymentTelemetryCapabilitiesV1(input.telemetryCapabilities);
    const telemetryCapabilitiesChanged = !isDeepStrictEqual(previousTelemetryCapabilities, telemetryCapabilities);
    const eventsKeyChanged = input.eventsPublicKeyHash !== undefined && input.eventsPublicKeyHash !== loaded.row.analyticsPublicKeyHash;
    if ((input.eventsPublicKeyHash !== undefined && (!telemetryCapabilities.events
        || previousTelemetryCapabilities.events && !telemetryAdmission))
        || telemetryCapabilities.events && (!previousTelemetryCapabilities.events || telemetryRotated) && !eventsKeyChanged) {
        return deploymentFailure('deployment_conflict');
    }
    if (telemetryMachineId === null && telemetryCapabilities.events && (!previousTelemetryCapabilities.events || telemetryChanged)) {
        const activation = await admitHostedAnalyticsActivationInTx(tx, loaded.admission.owner, process.env);
        if (!activation.ok) return activation;
    }
    if (input.telemetryMachineId) {
        const alreadyAdmitted = telemetryAdmission?.expectedRevision === input.expectedRevision
            && telemetryAdmission.collector?.machineId === input.telemetryMachineId;
        if (!alreadyAdmitted) {
            const denied = await admitDeploymentMachineInTx(tx, loaded.admission.owner, input.telemetryMachineId, 'telemetry');
            if (denied) return denied;
        }
    }
    const link = preloaded && 'runtimeLink' in preloaded ? preloaded.runtimeLink ?? null
        : loaded.row.runtimeTargetLinkId ? await tx.deploymentTargetLink.findFirst({
            where: { id: loaded.row.runtimeTargetLinkId, environmentId: loaded.row.id, deletedAt: null },
            include: { machines: { orderBy: { position: 'asc' } } },
        }) : null;
    // A reviewed read setup writes one managed login, so it is a managed-data-role write like any other.
    const platformRuntime = link?.sourceKind === 'plugin' && !placement && !backupConfigure;
    const workersLink = link?.targetKind === 'cloudflare-workers';
    const firstTelemetryStamp = !workersLink && syncAcknowledgement && (telemetryChanged || loaded.row.telemetryTokenHash === null)
        ? { machineId: syncAcknowledgement.telemetryMachineId, tokenHash: syncAcknowledgement.telemetryTokenHash } : null;
    const previousWorkersCandidate = readWorkersTelemetryCandidate({ ...loaded.row, runtimeTargetLink: link });
    const telemetryPublicationMachineIds = telemetryChanged || telemetryCapabilitiesChanged || eventsKeyChanged || firstTelemetryStamp
        || (workersLink && (syncAcknowledgement || (input.targetLinkContent && previousWorkersCandidate)))
        ? [loaded.row.telemetryMachineId, telemetryMachineId] : [];
    const resourceIds = [...new Set([
        ...input.referencedSavedSecretRevisions,
        ...(readDeploymentBindingSavedSecretRevisionsV1(loaded.row.referencedSavedSecretRevisions) ?? []),
    ].map(capture => capture.resourceId))];
    let knownAccountIds: readonly string[] | undefined;
    let telemetryAudiences: ReadonlyMap<string, readonly string[]> | undefined;
    if (resourceIds.length > 0) {
        knownAccountIds = await resolveProjectSourceAudienceInTx(tx, [loaded.admission.source]);
        telemetryAudiences = telemetryPublicationMachineIds.length > 0
            ? await readDeploymentTelemetryMachineAudiencesInTx(tx, telemetryPublicationMachineIds) : undefined;
        await acquireSavedSecretReferencePublicationAccountsInTx(tx, { accountId: actorAccountId, resourceIds,
            publicationAccountIds: [
                ...knownAccountIds,
                ...(telemetryAudiences ? [...telemetryAudiences.values()].flat() : []),
            ] });
    }
    const linkCandidate = input.targetLinkContent;
    const platformVariables = platformRuntime && linkCandidate !== undefined;
    const managedPlatformBindings = platformRuntime && linkCandidate === undefined;
    if (linkCandidate && (!platformRuntime
        || linkCandidate.targetLinkId !== link.id || linkCandidate.expectedTargetLinkRevision !== link.revision
        || link.detachedAt !== null)) return deploymentFailure('deployment_conflict');
    let workersCandidate: { machineId: string; tokenHash: string } | undefined;
    if (syncAcknowledgement) {
        if (!telemetryAdmission || !linkCandidate || !link || syncAcknowledgement.telemetryMachineId !== telemetryMachineId)
            return deploymentFailure('deployment_access_denied');
        const stamp = { machineId: syncAcknowledgement.telemetryMachineId, tokenHash: syncAcknowledgement.telemetryTokenHash };
        if (workersLink && input.expectedRevision === telemetryAdmission.expectedRevision + 1) {
            // A provider ACK promotes only the digest staged with these exact candidates.
            if (stamp.tokenHash !== previousWorkersCandidate
                || input.telemetryMachineId !== undefined || input.telemetryCapabilities !== undefined
                || input.grants.length !== 0 || input.retainGrantsForOwnServerDataRoleRemoval
                || !isDeepStrictEqual(readDeploymentBindingSavedSecretRevisionsV1(loaded.row.referencedSavedSecretRevisions) ?? [],
                    input.referencedSavedSecretRevisions)
                || !isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input))
                || !isDeepStrictEqual(deploymentContentReference(link), deploymentContentReference(linkCandidate)))
                return deploymentFailure('deployment_conflict');
            await stampDeploymentTelemetryAssignmentInTx(tx, loaded.row.id, stamp, undefined, { clearPending: true });
            const stampAudience = telemetryAudiences?.get(stamp.machineId);
            await publishDeploymentTelemetryMachinesInTx(tx, [stamp.machineId],
                stampAudience ? new Map([[stamp.machineId, stampAudience]]) : undefined);
            return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision };
        }
        if ((!workersLink && link.targetKind !== 'vercel') || input.expectedRevision !== telemetryAdmission.expectedRevision)
            return deploymentFailure('deployment_access_denied');
        if (workersLink) workersCandidate = stamp;
    }
    if (managedPlatformBindings && (telemetryChanged || telemetryCapabilitiesChanged || link.detachedAt !== null))
        return deploymentFailure('deployment_conflict');
    const sameEnvRef = isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input));
    const readLinkPair = Boolean(linkCandidate && link);
    const readEnvCandidate = !preloaded?.candidateContent;
    const readEnvPrevious = !sameEnvRef && !preloaded?.previousContent;
    const batchReads: PlainDeploymentContentReadInput<unknown>[] = [];
    const linkCandidateIndex = readLinkPair
        ? batchReads.push(plainDeploymentTargetLinkReadInput(loaded.admission.owner, linkCandidate!)) - 1 : -1;
    const linkPreviousIndex = readLinkPair
        ? batchReads.push(plainDeploymentTargetLinkReadInput(loaded.admission.owner, link!)) - 1 : -1;
    const envCandidateIndex = readEnvCandidate ? batchReads.push({
        owner: loaded.admission.owner, reference: input, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
        open: readDeploymentEnvironmentArtifactV1,
    }) - 1 : -1;
    const envPreviousIndex = readEnvPrevious ? batchReads.push({
        owner: loaded.admission.owner, reference: loaded.row, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
        open: readDeploymentEnvironmentArtifactV1,
    }) - 1 : -1;
    const batchResults = batchReads.length > 0 ? await readPlainDeploymentContentsInTx(tx, actorAccountId, batchReads) : [];
    if (linkCandidate && link) {
        const candidate = batchResults[linkCandidateIndex] as Awaited<ReturnType<typeof readPlainDeploymentTargetLinkContentInTx>>;
        if (!candidate.ok) return candidate;
        const previous = batchResults[linkPreviousIndex] as Awaited<ReturnType<typeof readPlainDeploymentTargetLinkContentInTx>>;
        if (!previous.ok) return previous;
        if (candidate.content) {
            if (!previous.content) return deploymentFailure('deployment_content_unavailable');
            const { ownedVariables: _old, ownedTelemetryDestinations: previousDestinations, ...oldIdentity } = previous.content;
            const { ownedVariables: _new, ownedTelemetryDestinations: candidateDestinations, ...newIdentity } = candidate.content;
            if (!isDeepStrictEqual(oldIdentity, newIdentity) || link.targetKind !== 'cloudflare-workers'
                && !isDeepStrictEqual(previousDestinations, candidateDestinations)) return deploymentFailure('deployment_conflict');
        }
    }
    const buildMachineId = placement?.buildMachineId ?? loaded.row.buildMachineId;
    const runtimeInstallations = link ? readDeploymentTargetRuntimeInstallations(link) : [];
    const preparedContent = preloaded?.candidateContent
        ?? (batchResults[envCandidateIndex] as Awaited<ReturnType<typeof readPlainDeploymentEnvironmentContentInTx>>);
    if (!preparedContent.ok) return preparedContent;
    const managedBackupCaptures = (captures: readonly DeploymentBindingSavedSecretRevisionV1[]) =>
        normalizeDeploymentBindingSavedSecretRevisionsV1(captures.flatMap(capture => {
            const requiredBindings = capture.requiredBindings?.filter(binding => binding.purpose === 'backupDestination'
                && binding.managedTargetLinkId !== undefined) ?? [];
            return requiredBindings.length ? [{ ...capture, requiredBindings }] : [];
        }));
    const selectedBackupCaptures = managedBackupCaptures(input.referencedSavedSecretRevisions);
    const selectedBackupLinkIds = [...new Set(selectedBackupCaptures.flatMap(capture =>
        capture.requiredBindings?.flatMap(binding => binding.purpose === 'backupDestination' && binding.managedTargetLinkId
            ? [binding.managedTargetLinkId] : []) ?? []))];
    if (selectedBackupLinkIds.length > 1) return deploymentFailure('deployment_conflict');
    const managedBackupWrite = backupConfigure && selectedBackupLinkIds.length > 0;
    if (managedBackupWrite && await readCurrentManagedDataTargetLinksInTx(tx, { environmentId: loaded.row.id,
        targetLinkIds: selectedBackupLinkIds }) === null) return deploymentFailure('deployment_conflict');
    const previous = sameEnvRef ? preparedContent
        : preloaded?.previousContent
            ?? (batchResults[envPreviousIndex] as Awaited<ReturnType<typeof readPlainDeploymentEnvironmentContentInTx>>);
    if (!previous.ok) return previous;
    if (preparedContent.content && (!previous.content || (!placement
        && !isDeploymentEnvironmentBindingsOnlyUpdateV1(previous.content, preparedContent.content,
            managedPlatformBindings || input.telemetryCapabilities === undefined ? 'bindings' : 'telemetry')))) {
        return deploymentFailure('deployment_conflict');
    }
    const retiredTargetLinkIds = new Set<string>();
    if (databaseReadBinding && preparedContent.content && previous.content) {
        const selected = environmentSecretBindingIdentityV1({
            purpose: 'dataRole', targetLinkId: databaseReadBinding.targetLinkId, role: 'readOnlyPassword',
        });
        const otherBindings = (bindings: readonly EnvironmentSecretBindingV1[]) =>
            bindings.filter(binding => environmentSecretBindingIdentityV1(binding) !== selected);
        const replacement = preparedContent.content.bindings.find(binding => environmentSecretBindingIdentityV1(binding) === selected);
        const before = otherBindings(previous.content.bindings);
        const after = otherBindings(preparedContent.content.bindings);
        const retained = new Set(after.map(environmentSecretBindingIdentityV1));
        for (const binding of before) {
            if (isManagedDeploymentDataRoleBindingV1(binding) && !retained.has(environmentSecretBindingIdentityV1(binding))) {
                retiredTargetLinkIds.add(binding.targetLinkId);
            }
        }
        if (replacement?.source.kind !== 'secret'
            || !isDeepStrictEqual(before.filter(binding => !isManagedDeploymentDataRoleBindingV1(binding)
                || !retiredTargetLinkIds.has(binding.targetLinkId)), after))
            return deploymentFailure('deployment_conflict');
    }
    // Validate the links that still carry bindings and the retirement that permits the reader's cleanup.
    // Opaque content leaves the server the current link relation only.
    const managedDataLinks = preparedContent.content ? await readCurrentManagedDataTargetLinksInTx(tx, { environmentId: loaded.row.id,
        targetLinkIds: [...new Set(preparedContent.content.bindings.filter(isManagedDeploymentDataRoleBindingV1)
            .map(binding => binding.targetLinkId))], retiredTargetLinkIds: [...retiredTargetLinkIds] }) : null;
    if (preparedContent.content && managedDataLinks === null) return deploymentFailure('deployment_conflict');
    const controllerManagesData = managedDataLinks ? managedDataLinks.length > 0
        : await hasCurrentManagedDataTargetLinkInTx(tx, loaded.row.id);
    const controller = (managedBackupWrite || controllerManagesData) && loaded.row.controllerMachineId ? await tx.machine.findUnique({ where: { id: loaded.row.controllerMachineId },
        select: { id: true, installationId: true } }) : null;
    const controllerInstallation = controller?.installationId ? { machineId: controller.id, installationId: controller.installationId } : null;
    if ((managedBackupWrite || controllerManagesData) && !controllerInstallation) return deploymentFailure('deployment_conflict');
    if (preparedContent.content && input.telemetryCapabilities !== undefined
        && !isDeepStrictEqual(resolveDeploymentTelemetryCapabilitiesV1(preparedContent.content.telemetry), telemetryCapabilities))
        return deploymentFailure('deployment_conflict');
    if (preparedContent.content) {
        const key = preparedContent.content.eventsPublicKey;
        if (input.eventsPublicKeyHash !== undefined) {
            if (!key || createHash('sha256').update(key).digest('hex') !== input.eventsPublicKeyHash)
                return deploymentFailure('deployment_conflict');
        } else if (key !== (telemetryCapabilities.events ? previous.content?.eventsPublicKey : undefined)) {
            return deploymentFailure('deployment_conflict');
        }
    }
    const existingGrants = await readEnvironmentMachineSecretGrantsInTx(tx, { environmentId: loaded.row.id });
    // Retained identities come from stored custody, independently of caller seals.
    const previousBindingCaptures = previous.content ? captureDeploymentBindingSavedSecretRevisionsV1(previous.content.bindings)
        : readDeploymentBindingSavedSecretRevisionsV1(loaded.row.referencedSavedSecretRevisions) ?? [];
    const previousBackupCaptures = managedBackupCaptures(previousBindingCaptures);
    if (!backupConfigure && !isDeepStrictEqual(previousBackupCaptures, selectedBackupCaptures))
        return deploymentFailure('deployment_conflict');
    if (managedBackupWrite && backupConfigure && (backupConfigure.intent === 'rekeyAndSave'
        ? !previousBackupCaptures.some(capture => capture.requiredBindings?.some(binding =>
            binding.purpose === 'backupDestination' && binding.managedTargetLinkId === selectedBackupLinkIds[0]))
        : backupConfigure.managedTargetLinkId !== selectedBackupLinkIds[0])) return deploymentFailure('deployment_conflict');
    const managedBackupInstallations = managedBackupWrite && controllerInstallation
        ? new Map(selectedBackupLinkIds.map(id => [id, controllerInstallation])) : undefined;
    const managedBackupResourceIds = new Set((managedBackupWrite ? selectedBackupCaptures : previousBackupCaptures)
        .map(capture => capture.resourceId));
    const backupOnlyResourceIds = new Set(input.referencedSavedSecretRevisions.filter(capture =>
        managedBackupResourceIds.has(capture.resourceId) && capture.requiredBindings?.every(binding =>
            binding.purpose === 'backupDestination' && binding.managedTargetLinkId !== undefined))
        .map(capture => capture.resourceId));
    const writer = platformVariables ? 'variables' : managedPlatformBindings ? 'managedDataRoles'
        : placement ? 'environment' : backupConfigure ? 'backupBindings' : 'bindings';
    // References survive authoring before placement; grants cover only current installations.
    const secretRevisions = new Map(input.referencedSavedSecretRevisions.map(ref => [ref.resourceId, ref.revision]));
    let grants: readonly MachineSecretGrantV1[] = input.grants;
    if (input.retainGrantsForOwnServerDataRoleRemoval) {
        if (placement || databaseReadBinding || link?.sourceKind !== 'host' || link.targetKind !== 'ownServer'
            || link.detachedAt !== null || controllerManagesData || telemetryChanged || telemetryCapabilitiesChanged || input.grants.length) {
            return deploymentFailure('deployment_conflict');
        }
        const removed = readRemovedDataRoleSecretResourcesV1(previousBindingCaptures, input.referencedSavedSecretRevisions);
        if (!removed || preparedContent.content && (!previous.content || !isOwnServerDataRoleBindingRemovalV1(
            previous.content.bindings, preparedContent.content.bindings, removed))) return deploymentFailure('deployment_conflict');
        // Revocation needs no installation proof and sends no seal to the requester. The existing CAS
        // can only retain stored envelopes byte for byte or delete them with the removed resources.
        grants = existingGrants.filter(grant => grant.kind !== 'secret' || (!removed.has(grant.resourceId)
            && secretRevisions.get(grant.resourceId) === grant.resourceRevision));
    }
    const capturesOutsideWriter = (captures: typeof input.referencedSavedSecretRevisions) =>
        normalizeDeploymentBindingSavedSecretRevisionsV1(captures.flatMap(capture => {
            const requiredBindings = capture.requiredBindings?.filter(binding => binding.purpose !== (platformVariables ? 'variable' : 'dataRole')) ?? [];
            return requiredBindings.length ? [{ ...capture, requiredBindings }] : [];
        }));
    const retainedCaptures = platformVariables || managedPlatformBindings ? capturesOutsideWriter(previousBindingCaptures) : [];
    if ((platformVariables || managedPlatformBindings) && previous.content === null
        && previousBindingCaptures.some(capture => !capture.requiredBindings)) return deploymentFailure('deployment_conflict');
    if ((platformVariables || managedPlatformBindings)
        && !isDeepStrictEqual(retainedCaptures, capturesOutsideWriter(input.referencedSavedSecretRevisions)))
        return deploymentFailure('deployment_conflict');
    const managedPlatformCaptures = new Map(managedPlatformBindings ? input.referencedSavedSecretRevisions.flatMap(capture =>
        capture.requiredBindings?.some(binding => binding.purpose === 'dataRole') ? [[capture.resourceId, capture.revision] as const] : []) : []);
    if (managedPlatformBindings) {
        if (preparedContent.content && previous.content) {
            if (![...previous.content.bindings, ...preparedContent.content.bindings].some(isManagedDeploymentDataRoleBindingV1))
                return deploymentFailure('deployment_conflict');
        } else if (!executionBinding || !databaseReadBinding && (executionBinding.actionId !== DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1
                || executionBinding.environmentId !== input.environmentId)
            || input.contentHeaderVersion !== 1 || input.contentBodyVersion !== 1
            // The read-setup child publishes under its root's bindings writer identity (prepareDeploymentBindingsForHost).
            || createDeploymentEnvironmentContentArtifactIdV1({ ...executionBinding, actionId: DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1,
                environmentId: input.environmentId }) !== input.contentArtifactId
            || !controllerInstallation || input.referencedSavedSecretRevisions.some(capture => !capture.requiredBindings)
            || managedPlatformCaptures.size === 0 && !previousBindingCaptures.some(capture =>
                capture.requiredBindings?.some(binding => binding.purpose === 'dataRole'))) {
            // For opaque content the signed writer owns private binding scope. Home protects its exact
            // Environment candidate, retained public references, and controller-only grant delivery.
            return deploymentFailure('deployment_conflict');
        }
    }
    const retainedPlatformGrants = platformVariables ? existingGrants.filter((grant): grant is Extract<typeof grant, { kind: 'secret' }> => grant.kind === 'secret'
        && retainedCaptures.some(capture => capture.resourceId === grant.resourceId
            && capture.revision === grant.resourceRevision)) : [];
    if (platformVariables) {
        // Keep caller duplicates visible to the existing subject uniqueness check.
        grants = [...retainedPlatformGrants.filter(retained => !grants.some(grant =>
            machineSecretGrantSubjectKey(grant) === machineSecretGrantSubjectKey(retained))), ...grants];
    }
    const retainedGrants = preparedContent.content && previous.content
        ? readRetainedOperationalEnvironmentBindingGrantsV1({ previousBindings: previous.content.bindings,
            bindings: preparedContent.content.bindings, existingGrants, writer })
        // Opaque binding semantics belong to the admitted content owner. Existing exact seals add no delivery authority.
        : platformVariables ? retainedPlatformGrants
        : managedPlatformBindings ? existingGrants.filter(grant => grant.kind === 'environmentValues'
            || grant.kind === 'secret' && retainedCaptures.some(capture =>
                capture.resourceId === grant.resourceId && capture.revision === grant.resourceRevision))
        : existingGrants.filter(existing => grants.some(grant => isDeepStrictEqual(existing, grant)));
    if (retainedGrants === null) return deploymentFailure('deployment_conflict');
    const retainedSubjects = new Map(retainedGrants.map(grant => [machineSecretGrantSubjectKey(grant), grant]));
    const subjects = new Set<string>();
    const recipients = new Map<string, { machineId: string; installationId: string; role: 'target' | 'build' | 'controller' }>();
    for (const grant of grants) {
        if (grant.kind === 'connectorToken' || grant.environmentId !== input.environmentId) return deploymentFailure('deployment_conflict');
        const key = machineSecretGrantSubjectKey(grant);
        if (subjects.has(key)) return deploymentFailure('deployment_conflict');
        subjects.add(key);
        const retained = retainedSubjects.get(key);
        if (platformVariables ? !retained || !isDeepStrictEqual(retained, grant)
            : retained && !isDeepStrictEqual(retained, grant)) return deploymentFailure('deployment_conflict');
        const runtime = runtimeInstallations.some(member => member.machineId === grant.machineId && member.installationId === grant.installationId);
        const build = buildMachineId === grant.machineId;
        const controllerRecipient = grant.kind === 'secret' && controllerInstallation !== null && controllerInstallation.machineId === grant.machineId
            && controllerInstallation.installationId === grant.installationId;
        if (grant.kind === 'secret' && backupOnlyResourceIds.has(grant.resourceId)
            && (managedBackupWrite ? !controllerRecipient : !retained)) return deploymentFailure('deployment_conflict');
        if (managedPlatformBindings && !retained && (!controllerRecipient || grant.kind !== 'secret'
            || managedPlatformCaptures.get(grant.resourceId) !== grant.resourceRevision))
            return deploymentFailure('deployment_conflict');
        if (!retained && (grant.kind === 'environmentValues' ? grant.binding.phase === 'runtime' ? !runtime : !build
            : !runtime && !build && !controllerRecipient)) {
            return deploymentFailure('deployment_conflict');
        }
        if (runtime || build || controllerRecipient) recipients.set(JSON.stringify([grant.machineId, grant.installationId]), {
            machineId: grant.machineId, installationId: grant.installationId,
            role: controllerRecipient ? 'controller' : runtime ? 'target' : 'build',
        });
        if (grant.kind === 'secret') {
            const existing = secretRevisions.get(grant.resourceId);
            if (existing !== undefined && existing !== grant.resourceRevision) return deploymentFailure('deployment_conflict');
            secretRevisions.set(grant.resourceId, grant.resourceRevision);
        }
    }
    if (managedBackupWrite && controllerInstallation && selectedBackupCaptures.some(capture =>
        !subjects.has(machineSecretGrantSubjectKey({ ...controllerInstallation, v: 1, kind: 'secret',
            environmentId: input.environmentId, resourceId: capture.resourceId, resourceRevision: capture.revision }))))
        return deploymentFailure('deployment_conflict');
    if (!backupConfigure && existingGrants.some(grant => grant.kind === 'secret' && backupOnlyResourceIds.has(grant.resourceId)
        && secretRevisions.get(grant.resourceId) === grant.resourceRevision && !subjects.has(machineSecretGrantSubjectKey(grant)))) return deploymentFailure('deployment_conflict');
    if (managedPlatformBindings && (retainedGrants.some(grant => !subjects.has(machineSecretGrantSubjectKey(grant)))
        || !preparedContent.content && controllerInstallation && [...managedPlatformCaptures].some(([resourceId, resourceRevision]) =>
            !subjects.has(machineSecretGrantSubjectKey({ ...controllerInstallation, v: 1, kind: 'secret',
                environmentId: input.environmentId, resourceId, resourceRevision })))))
        return deploymentFailure('deployment_conflict');
    if (secretRevisions.size !== input.referencedSavedSecretRevisions.length
        || input.referencedSavedSecretRevisions.some(ref => secretRevisions.get(ref.resourceId) !== ref.revision)) {
        return deploymentFailure('deployment_conflict');
    }
    let definitionChanged = preparedContent.content === null
        && !isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input));
    let referencedSavedSecretRevisions = normalizeDeploymentBindingSavedSecretRevisionsV1(input.referencedSavedSecretRevisions);
    if (preparedContent.content) {
        definitionChanged = !isDeepStrictEqual(previous.content, preparedContent.content);
        const contentReferences = new Map<string, number>();
        const requiredSubjects = new Set(retainedSubjects.keys());
        const registryTargetIds = new Set<string>();
        const buildRecipient = buildMachineId
            ? [...recipients.values()].find(recipient => recipient.machineId === buildMachineId) : undefined;
        for (const binding of preparedContent.content.bindings) {
            let resourceId: string | undefined;
            if (binding.source.kind === 'secret') {
                const ref = parseSavedSecretRefV1(binding.source.ref);
                if (ref.kind !== 'shared_resource') return deploymentFailure('deployment_conflict');
                resourceId = ref.resourceId;
                const previous = contentReferences.get(resourceId);
                if (previous !== undefined && previous !== binding.source.resourceRevision) return deploymentFailure('deployment_conflict');
                contentReferences.set(resourceId, binding.source.resourceRevision);
            }
            if (managedPlatformBindings && !isManagedDeploymentDataRoleBindingV1(binding)) continue;
            if (platformVariables && binding.purpose !== 'variable') continue;
            if (!isEnvironmentSecretBindingManagedByBindingsWriterV1(binding, writer)) continue;
            if (binding.purpose === 'registry') registryTargetIds.add(binding.targetLinkId);
            if (platformVariables && binding.purpose === 'variable') continue;
            const needsBuild = binding.purpose === 'registry' ? buildMachineId !== null
                : binding.purpose === 'variable' && binding.phase === 'build';
            if (needsBuild && !buildRecipient) return deploymentFailure('deployment_conflict');
            const destinations = binding.purpose === 'dataRole'
                ? 'targetLinkId' in binding
                    ? controllerInstallation ? [controllerInstallation] : []
                    : runtimeInstallations.filter(member => grants.some(grant => grant.kind === 'secret'
                    && grant.resourceId === resourceId && grant.resourceRevision === binding.source.resourceRevision
                    && grant.machineId === member.machineId && grant.installationId === member.installationId))
                : environmentSecretBindingInstallationsV1<{ machineId: string; installationId: string }>(binding,
                    { runtimeInstallations, buildInstallation: buildRecipient, managedBackupInstallations }) ?? [];
            if (binding.purpose === 'dataRole' && destinations.length === 0) return deploymentFailure('deployment_conflict');
            for (const destination of destinations) {
                const common = { v: 1 as const, environmentId: loaded.row.id,
                    machineId: destination.machineId, installationId: destination.installationId };
                if (binding.source.kind === 'secret' && resourceId) {
                    requiredSubjects.add(machineSecretGrantSubjectKey({ ...common, kind: 'secret', resourceId,
                        resourceRevision: binding.source.resourceRevision }));
                } else if (binding.purpose === 'variable') {
                    const subjectBase = { ...common, kind: 'environmentValues' as const };
                    requiredSubjects.add(machineSecretGrantSubjectKey(binding.grantRef
                        ? { ...subjectBase, binding: { purpose: 'variable', phase: binding.phase, grantRef: binding.grantRef } }
                        : { ...subjectBase, binding: { purpose: 'variable', phase: binding.phase, name: binding.name } }));
                }
            }
        }
        if (contentReferences.size !== secretRevisions.size
            || [...contentReferences].some(([id, revision]) => secretRevisions.get(id) !== revision)) {
            return deploymentFailure('deployment_conflict');
        }
        if ([...requiredSubjects].some(subject => !subjects.has(subject))
            || grants.some(grant => !requiredSubjects.has(machineSecretGrantSubjectKey(grant)))) {
            return deploymentFailure('deployment_conflict');
        }
        // The selected runtime relation was already read; resolve only additional exact registry links.
        const currentRegistryTargets = new Set(link ? [link.id] : []);
        for (const ids of portableQueryChunks({ values: [...registryTargetIds].filter(id => !currentRegistryTargets.has(id)), bindingsPerValue: 1 })) {
            const rows = await tx.deploymentTargetLink.findMany({ where: { id: { in: [...ids] },
                environmentId: loaded.row.id, deletedAt: null }, select: { id: true } });
            rows.forEach(row => currentRegistryTargets.add(row.id));
        }
        if ([...registryTargetIds].some(id => !currentRegistryTargets.has(id))) return deploymentFailure('deployment_conflict');
        const canonicalCaptures = captureDeploymentBindingSavedSecretRevisionsV1(preparedContent.content.bindings);
        if (!matchesDeploymentBindingSavedSecretCapturesV1(canonicalCaptures, referencedSavedSecretRevisions)) {
            return deploymentFailure('deployment_conflict');
        }
        referencedSavedSecretRevisions = canonicalCaptures;
    }
    const buildChanged = buildMachineId !== loaded.row.buildMachineId;
    const edgeChanged = placement?.edgeMachineId !== undefined && placement.edgeMachineId !== loaded.row.edgeMachineId;
    const contentOrPlacementChanged = definitionChanged || buildChanged || edgeChanged;
    const admitMutation = async () => admitDeploymentDefinitionMachinesInTx(tx, actorAccountId, loaded.admission.owner, [
            ...await readDeploymentDefinitionMachinesInTx(tx, loaded.row),
            ...recipients.values(),
            ...(buildChanged ? [buildMachineId].flatMap(machineId => machineId
                ? [{ machineId, role: 'build' as const }] : []) : []),
            ...(edgeChanged ? [placement?.edgeMachineId].flatMap(machineId => machineId
                ? [{ machineId, role: 'target' as const }] : []) : []),
        ]);
    if (contentOrPlacementChanged) {
        const denied = await admitMutation();
        if (denied) return denied;
    }
    const referenceFailure = await admitDeploymentBindingReferencesInTx(tx, actorAccountId,
        loaded.admission.owner, input.referencedSavedSecretRevisions, authentication);
    if (referenceFailure) return referenceFailure;
    const previousCaptures = loaded.row.referencedSavedSecretRevisions;
    // Enriching capture metadata does not change the immutable content or the
    // resource revisions held by an already admitted builder.
    const retainAcceptedBuildCustody = isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input))
        && Array.isArray(previousCaptures) && previousCaptures.length === referencedSavedSecretRevisions.length
        && previousCaptures.every((capture, index) => capture !== null && typeof capture === 'object' && !Array.isArray(capture)
            && capture.resourceId === referencedSavedSecretRevisions[index]!.resourceId
            && capture.revision === referencedSavedSecretRevisions[index]!.revision);
    const grantsChanged = await syncEnvironmentSecretGrantsInTx(tx, { environmentId: loaded.row.id, grants, existingGrants,
        issuer: { homeId: input.serverId, accountId: actorAccountId },
        ...(!contentOrPlacementChanged ? { admitMutation } : {}),
        ...(link?.activeDeploymentId ? { servingSecretRevisions: secretRevisions } : {}),
        ...(retainAcceptedBuildCustody ? { retainAcceptedBuildCustody: true } : {}) });
    if (grantsChanged === null) return deploymentFailure('deployment_conflict');
    if (typeof grantsChanged === 'object') return grantsChanged;
    if (!contentOrPlacementChanged && !grantsChanged) {
        const placements = await admitDeploymentMachinesInTx(tx, loaded.admission.owner, [...recipients.values()]);
        if (!placements.ok) return placements;
    }
    const principalsChanged = placement?.deployerPrincipals !== undefined
        && !sameDeploymentEnvironmentPrincipals(loaded.row.principals, 'deploy', placement.deployerPrincipals);
    const dataEditorsChanged = placement?.dataEditors !== undefined
        && !sameDeploymentEnvironmentPrincipals(loaded.row.principals, 'dataEdit', placement.dataEditors);
    if (!linkCandidate && !grantsChanged && !principalsChanged && !dataEditorsChanged && !telemetryChanged && !telemetryCapabilitiesChanged
        && !telemetryRotated && !eventsKeyChanged
        && (placement?.dataEditorMode ?? loaded.row.dataEditorMode) === loaded.row.dataEditorMode
        && (placement?.dataAgentAccess ?? loaded.row.dataAgentAccess) === loaded.row.dataAgentAccess
        && (placement?.deployerMode ?? loaded.row.deployerMode) === loaded.row.deployerMode
        && (placement?.protection ?? loaded.row.protection) === loaded.row.protection
        && buildMachineId === loaded.row.buildMachineId
        && (placement?.edgeMachineId === undefined || placement.edgeMachineId === loaded.row.edgeMachineId)
        && isDeepStrictEqual(deploymentContentReference(loaded.row), deploymentContentReference(input))
        && isDeepStrictEqual(loaded.row.referencedSavedSecretRevisions, referencedSavedSecretRevisions)) {
        return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision };
    }
    if (linkCandidate && link) {
        const updated = await tx.deploymentTargetLink.updateMany({ where: { id: link.id, revision: link.revision },
            data: { ...deploymentContentReference(linkCandidate), revision: { increment: 1 } } });
        if (updated.count !== 1) throw new Error('Locked deployment TargetLink changed during binding CAS');
    }
    // Acknowledged Vercel variables are consumed by a build of this exact Link revision.
    // Native rotation keeps the serving bearer live until redeploy while marking the current Link pending.
    const pendingTelemetry = !workersLink && linkCandidate && syncAcknowledgement && !firstTelemetryStamp
        && syncAcknowledgement.telemetryTokenHash !== loaded.row.telemetryTokenHash
        ? { telemetryPendingTokenHash: syncAcknowledgement.telemetryTokenHash, telemetryPendingTargetLinkId: linkCandidate.targetLinkId,
            telemetryPendingTargetLinkRevision: linkCandidate.expectedTargetLinkRevision + 1 }
        : !platformRuntime && telemetryRotated && !telemetryChanged && link && loaded.row.telemetryTokenHash !== null
            ? { telemetryPendingTokenHash: null, telemetryPendingTargetLinkId: link.id,
                telemetryPendingTargetLinkRevision: link.revision }
        : !workersCandidate && (telemetryChanged || syncAcknowledgement || (linkCandidate && previousWorkersCandidate))
            ? clearedDeploymentTelemetryPendingAssignment : {};
    const data = { ...deploymentContentReference(input), ...(telemetryChanged ? { telemetryMachineId, telemetryTokenHash: null } : {}),
        ...pendingTelemetry,
        ...(telemetryCapabilitiesChanged ? { telemetryMetricsEnabled: telemetryCapabilities.metrics,
            telemetryAppLlmCostEnabled: telemetryCapabilities.appLlmCost, telemetryExceptionsEnabled: telemetryCapabilities.exceptions,
            telemetryEventsEnabled: telemetryCapabilities.events } : {}),
        ...(eventsKeyChanged ? { analyticsPublicKeyHash: input.eventsPublicKeyHash }
            : previousTelemetryCapabilities.events && !telemetryCapabilities.events ? { analyticsPublicKeyHash: null } : {}),
        ...(placement ? { buildMachineId,
            ...(placement.edgeMachineId !== undefined ? { edgeMachineId: placement.edgeMachineId } : {}),
            ...(placement.protection !== undefined ? { protection: placement.protection } : {}),
            ...(placement.deployerMode !== undefined ? { deployerMode: placement.deployerMode } : {}),
            ...(placement.dataEditorMode !== undefined ? { dataEditorMode: placement.dataEditorMode } : {}),
            ...(placement.dataAgentAccess !== undefined ? { dataAgentAccess: placement.dataAgentAccess } : {}) } : {}),
            referencedSavedSecretRevisions, revision: { increment: 1 } } satisfies Prisma.DeploymentEnvironmentUncheckedUpdateManyInput;
    const changed = await tx.deploymentEnvironment.updateMany({ where: { id: loaded.row.id, revision: input.expectedRevision }, data });
    if (changed.count !== 1) throw new Error('Locked deployment Environment changed during binding CAS');
    if (principalsChanged && placement?.deployerPrincipals !== undefined) {
        await replaceDeploymentEnvironmentPrincipalsInTx(tx, loaded.row.id, actorAccountId, 'deploy', loaded.row.principals, placement.deployerPrincipals);
    }
    if (dataEditorsChanged && placement?.dataEditors !== undefined) {
        await replaceDeploymentEnvironmentPrincipalsInTx(tx, loaded.row.id, actorAccountId, 'dataEdit', loaded.row.principals, placement.dataEditors);
    }
    if (!isDeepStrictEqual(previousCaptures, referencedSavedSecretRevisions)) {
        await publishSavedSecretUsageChangesInTx(tx, [
            ...(readDeploymentBindingSavedSecretRevisionsV1(previousCaptures) ?? []).map(capture => capture.resourceId),
            ...referencedSavedSecretRevisions.map(capture => capture.resourceId),
        ]);
    }
    if (workersCandidate && linkCandidate) await stampDeploymentTelemetryAssignmentInTx(tx, loaded.row.id, workersCandidate,
        { id: linkCandidate.targetLinkId, revision: linkCandidate.expectedTargetLinkRevision + 1 });
    if (firstTelemetryStamp) await stampDeploymentTelemetryAssignmentInTx(tx, loaded.row.id, firstTelemetryStamp);
    if (telemetryPublicationMachineIds.length > 0)
        await publishDeploymentTelemetryMachinesInTx(tx, telemetryPublicationMachineIds, telemetryAudiences);
    if (!preloaded?.skipPublish) {
        await publishDeploymentChangesInTx(tx, loaded.admission, loaded.row.id, loaded.row.revision + 1, undefined, false, knownAccountIds);
    }
    return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision + 1 };
}
