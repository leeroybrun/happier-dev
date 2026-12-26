import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { readHostedDeploymentGitTargetInTx } from './deploymentHostedOperation';
import { readDeploymentTargetLinkSelectionConflictV1 } from '@happier-dev/protocol/deployments/targetLinkInput';
import { admitHostedDeploymentCredentialPinInTx } from '@/app/account/savedSecrets/savedSecretResourceService';
import type { DeploymentHostedTargetLinkInputV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { requiresPrivateBrokerDeploymentCustodyV1 } from '@happier-dev/protocol/deployments/vercelDeploymentIdentityV1';
import { readDeploymentCredentialCustody } from './privateBroker/submitPrivateBrokerOperation';
import { isPrivateBrokerCredentialResourceId } from '@happier-dev/protocol/deployments/deploymentIdentifiersV1';
import { selectUnlinkedRuntimePredecessorV1 } from '@happier-dev/protocol/deployments/targetLinkInput';
import type { DeploymentTargetLinkHeaderV1, DeploymentTargetLinkInputV1 } from '@happier-dev/protocol';
import type { Prisma } from '@prisma/client';
import { DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { getDbProviderFromEnv, resolveDbSqlDialect } from '@/config/databaseProvider';
import type { Tx } from '@/storage/inTx';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { getActivePrismaRuntime } from '@/storage/prisma';
import { defaultRepeatKeyExpiresAt, fetchRepeatKey, saveRepeatKey } from '@/storage/queue/repeatKey';
import { readTransactionDatabaseTime } from '@/storage/transactionDatabaseTime';
import { admitDeploymentDefinitionMachinesInTx, projectDeploymentDefinitionMachines, deploymentFailure, isHostedDeploymentOwner, type DeploymentAuthentication, type DeploymentSourceAdmission } from './deploymentAdmission';
import { admitDeploymentStoredContentInTx, createHostedDeploymentStoredContentInTx, deploymentContentReference } from './deploymentStoredContent';
import { deploymentIntentDigest, loadDeploymentEnvironmentInTx, lockDeploymentEnvironmentInTx, type AdmittedDeploymentEnvironment } from './deploymentEnvironmentService';
import type { DeploymentContentReference } from './deploymentStoredContent';
import { clearedDeploymentTelemetryPendingAssignment, publishDeploymentChangesInTx, publishDeploymentTelemetryMachinesInTx, readDeploymentTelemetryMachineAudiencesInTx } from './deploymentPublication';
import { deploymentInProgressStates } from './deploymentAcceptedExecution';
import { readLatestDeploymentTeardownInTx, hasCurrentDeploymentTeardownProofInTx } from './deploymentTeardownProof';
import { acquireArtifactPublicationLocksInTx } from '@/app/artifacts/artifactAccessService';
import { readArtifactAudiencesForPublicationInTx } from '@/app/artifacts/artifactGrantStorageAdapter';
import { isDeploymentTargetLinkCustodyGrant, readReceiptLinkGranteesInTx } from '@/app/artifacts/artifactSourceReaders';
import { TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } from '@happier-dev/protocol/changes';
import { markAccountsChanged } from '@/app/changes/markAccountChanged';
import { resolveProjectSourceAudienceInTx } from '@/app/projects/sources/projectSourceService';

type RuntimePlacement = Readonly<{
    sourceKind: string;
    machineId: string | null;
    installationId: string | null;
    machines: readonly Readonly<{ machineId: string; installationId: string }>[];
}>;
type CurrentInstallations = ReadonlyMap<string, Readonly<{ installationId: string; canSeal: boolean }>>;

/** Plugin daemon roles use the selected scalar installation; native workloads use their member rows. */
export function readDeploymentTargetRuntimeInstallations(row: RuntimePlacement): RuntimePlacement['machines'] {
    return row.sourceKind === 'plugin'
        ? row.machineId && row.installationId ? [{ machineId: row.machineId, installationId: row.installationId }] : []
        : row.machines;
}

/** Reinstall and secret scope consume the same current placement. Sealing also needs a key and
 * an active custodian; read those facts in the same statement without a second relation lookup. */
export type DeploymentControllerMachinePresence = Readonly<{
    active: boolean;
    lastActiveAt: Date;
    revokedAt: Date | null;
}>;

const toMachineDate = (value: Date | string | number | bigint): Date =>
    value instanceof Date ? value : new Date(typeof value === 'bigint' ? Number(value) : value);

/**
 * One Machine query for Environment reads: current sealing installations plus
 * optional controller presence, avoiding a second Machine lookup on detail views.
 */
export async function readDeploymentEnvironmentMachinesInTx(tx: Tx, input: Readonly<{
    runtimeLink?: RuntimePlacement | null;
    buildMachineId?: string | null;
    controllerMachineId?: string | null;
    machineIds?: readonly string[];
}>): Promise<Readonly<{
    currentMachines: CurrentInstallations;
    controllerMachine: DeploymentControllerMachinePresence | null;
}>> {
    const ids = [...new Set([
        ...(input.runtimeLink ? readDeploymentTargetRuntimeInstallations(input.runtimeLink).map(member => member.machineId) : []),
        ...(input.buildMachineId ? [input.buildMachineId] : []),
        ...(input.controllerMachineId ? [input.controllerMachineId] : []),
        ...(input.machineIds ?? []),
    ])];
    const currentMachines = new Map<string, Readonly<{ installationId: string; canSeal: boolean }>>();
    let controllerMachine: DeploymentControllerMachinePresence | null = null;
    if (!ids.length) return { currentMachines, controllerMachine };
    const { sql, raw, join } = getActivePrismaRuntime();
    const quote = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'sqlite')) === 'mysql' ? '`' : '"';
    const identifier = (name: string) => raw(`${quote}${name}${quote}`);
    for (const chunk of portableQueryChunks({ values: ids, bindingsPerValue: 1 })) {
        const rows = await tx.$queryRaw<Array<{
            id: string;
            installationId: string | null;
            sealingKey: number | bigint;
            accountStatus: string;
            active: boolean | number;
            lastActiveAt: Date | string | number | bigint;
            revokedAt: Date | string | number | bigint | null;
            replacedByMachineId: string | null;
        }>>(sql`
            SELECT m.id, m.${identifier('installationId')}, a.status AS ${identifier('accountStatus')},
                CASE WHEN m.${identifier('installationPublicKey')} IS NULL THEN 0 ELSE 1 END AS ${identifier('sealingKey')},
                m.${identifier('active')}, m.${identifier('lastActiveAt')}, m.${identifier('revokedAt')}, m.${identifier('replacedByMachineId')}
            FROM ${identifier('Machine')} m JOIN ${identifier('Account')} a ON a.id = m.${identifier('accountId')}
            WHERE m.id IN (${join([...chunk])})
        `);
        for (const row of rows) {
            if (row.installationId !== null && row.revokedAt === null && row.replacedByMachineId === null) {
                currentMachines.set(row.id, {
                    installationId: row.installationId,
                    canSeal: row.accountStatus === 'active' && Boolean(row.sealingKey),
                });
            }
            if (input.controllerMachineId && row.id === input.controllerMachineId) {
                controllerMachine = {
                    active: Boolean(row.active),
                    lastActiveAt: toMachineDate(row.lastActiveAt),
                    revokedAt: row.revokedAt == null ? null : toMachineDate(row.revokedAt),
                };
            }
        }
    }
    return { currentMachines, controllerMachine };
}

export async function readDeploymentCurrentMachineInstallationsInTx(tx: Tx, link: RuntimePlacement | null | undefined,
    buildMachineId?: string | null,
): Promise<CurrentInstallations> {
    return (await readDeploymentEnvironmentMachinesInTx(tx, { runtimeLink: link, buildMachineId })).currentMachines;
}

export async function readDeploymentCurrentMachineInstallationsByIdsInTx(
    tx: Tx,
    machineIds: readonly string[],
): Promise<CurrentInstallations> {
    return (await readDeploymentEnvironmentMachinesInTx(tx, { machineIds })).currentMachines;
}

/**
 * The one decision that an Environment's runtime Machine was reinstalled: a native member whose Machine
 * is still current but now runs a different installation than the one recorded at link time. Only the
 * Machine's own Account can register that installation; the Link replacement onto it is the remedy.
 */
export function projectDeploymentRuntimeReinstallMembers(link: RuntimePlacement | null | undefined,
    current: ReadonlyMap<string, Readonly<{ installationId: string }>>,
) {
    if (link?.sourceKind !== 'host') return [];
    return link.machines.flatMap(member => {
        const installationId = current.get(member.machineId)?.installationId;
        return installationId && installationId !== member.installationId
            ? [{ machineId: member.machineId, retiredInstallationId: member.installationId, currentInstallationId: installationId }] : [];
    });
}

export async function readDeploymentRuntimeReinstallMembersInTx(tx: Tx, link: RuntimePlacement | null | undefined) {
    if (link?.sourceKind !== 'host') return [];
    return projectDeploymentRuntimeReinstallMembers(link, await readDeploymentCurrentMachineInstallationsInTx(tx, link));
}

/** The server-readable relation that makes a target link a current managed data link, for every Account mode. */
function currentManagedDataTargetLinkWhere(environmentId: string) {
    return { environmentId, role: 'data', sourceKind: 'plugin', deletedAt: null, detachedAt: null } as const;
}

/** One current relation owner validates every managed data-role link consumer. */
export async function readCurrentManagedDataTargetLinksInTx(tx: Tx, input: Readonly<{
    environmentId: string;
    targetLinkIds: readonly string[];
    retiredTargetLinkIds?: readonly string[];
}>): Promise<readonly Readonly<{ id: string; revision: number; pluginId: string;
    contributionLocalId: string | null } & DeploymentContentReference>[] | null> {
    const retired = new Set(input.retiredTargetLinkIds);
    const requested = [...input.targetLinkIds, ...retired];
    if (new Set(requested).size !== requested.length) return null;
    const links = new Map<string, Readonly<{ id: string; revision: number; pluginId: string;
        contributionLocalId: string | null } & DeploymentContentReference>>();
    const { deletedAt, detachedAt, ...scope } = currentManagedDataTargetLinkWhere(input.environmentId);
    for (const ids of portableQueryChunks({ values: requested, bindingsPerValue: 1, fixedBindings: 5 })) {
        const rows = await tx.deploymentTargetLink.findMany({ where: { id: { in: [...ids] },
            ...scope, ...(retired.size === 0 ? { deletedAt, detachedAt } : {}) },
            select: { id: true, revision: true, pluginId: true, contributionLocalId: true, deletedAt: true, detachedAt: true,
                contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } });
        for (const row of rows) {
            const { deletedAt: deleted, detachedAt: detached, ...link } = row;
            if (retired.has(row.id)) {
                if (!deleted && !detached) return null;
                retired.delete(row.id);
                continue;
            }
            if (deleted || detached) return null;
            if (!row.pluginId) return null;
            links.set(row.id, { ...link, pluginId: row.pluginId });
        }
    }
    return retired.size === 0 && links.size === input.targetLinkIds.length ? input.targetLinkIds.map(id => links.get(id)!) : null;
}

/** Opaque (E2EE) Environment content cannot name its links; the current link relation is the controller-recipient fact. */
export async function hasCurrentManagedDataTargetLinkInTx(tx: Tx, environmentId: string, contentArtifactId?: string): Promise<boolean> {
    return (await tx.deploymentTargetLink.findFirst({ where: { ...currentManagedDataTargetLinkWhere(environmentId),
        ...(contentArtifactId ? { contentArtifactId } : {}),
        pluginId: { not: null } }, select: { id: true } })) !== null;
}

/** The detach timestamp is the decision recorded by older Links. */
export function readDeploymentTargetLinkState(row: Readonly<{ state: string; detachedAt: Date | null }>) {
    return row.detachedAt ? 'detached' : row.state;
}

export function projectDeploymentTargetHeader(row: Prisma.DeploymentTargetLinkGetPayload<{ include: { machines: true } }>): DeploymentTargetLinkHeaderV1 {
    const state = readDeploymentTargetLinkState(row) as DeploymentTargetLinkHeaderV1['state'];
    return {
        v: 1, id: row.id, environmentId: row.environmentId, revision: row.revision,
        role: row.role as DeploymentTargetLinkHeaderV1['role'],
        source: row.sourceKind === 'plugin'
            ? { kind: 'plugin', contribution: { pluginId: row.pluginId!, localId: row.contributionLocalId! } }
            : { kind: 'host', id: row.hostTargetId! },
        targetKind: row.targetKind, state,
        machines: row.machines.map(member => member.machineId),
        members: row.machines.map(member => ({
            machineId: member.machineId,
            installationId: member.installationId,
            state: member.state as DeploymentTargetLinkHeaderV1['members'][number]['state'],
        })),
        ...(row.activeDeploymentId ? { activeDeploymentId: row.activeDeploymentId } : {}),
        ...(row.predecessorTargetLinkId ? { predecessorTargetLinkId: row.predecessorTargetLinkId } : {}),
        ...(row.machineId && row.installationId ? { machineId: row.machineId, installationId: row.installationId } : {}),
        ...deploymentContentReference(row), createdByAccountId: row.createdByAccountId,
        createdAtMs: row.createdAt.getTime(), updatedAtMs: row.updatedAt.getTime(),
        ...(row.deletedAt ? { deletedAtMs: row.deletedAt.getTime() } : {}),
        ...(row.detachedAt ? { detachedAtMs: row.detachedAt.getTime() } : {}),
    };
}

export async function readDeploymentTargetInTx(tx: Tx, environmentId: string, targetLinkId: string) {
    const row = await tx.deploymentTargetLink.findFirst({ where: { id: targetLinkId, environmentId },
        include: { machines: { orderBy: { position: 'asc' } } } });
    return row ? projectDeploymentTargetHeader(row) : null;
}

/** One relational read supplies current and retained link custody. */
export function loadDeploymentTargetRowsInTx(tx: Tx, environmentId: string) {
    return tx.deploymentTargetLink.findMany({ where: { environmentId },
        include: { machines: { orderBy: { position: 'asc' } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
}

/** One demanded Environment read carries current and retained link custody. */
export async function readDeploymentTargetsInTx(tx: Tx, environmentId: string) {
    const rows = await loadDeploymentTargetRowsInTx(tx, environmentId);
    return rows.map(projectDeploymentTargetHeader);
}

/**
 * Migrate non-custody ArtifactGrant rows (e.g. Guest Link View grants) from a superseded or
 * unlinked predecessor Link onto its successor Link atomically in the same transaction, leaving
 * zero zombie grants on the predecessor so revoking on the active head revokes the whole lineage.
 */
export async function migrateTargetLinkArtifactGrantsInTx(
    tx: Tx,
    input: Readonly<{
        actorAccountId: string;
        fromArtifactId: string;
        toArtifactId: string;
        toLinkId: string;
        owner: DeploymentSourceAdmission['owner'];
        additionalPublicationAccountIds?: readonly string[];
    }>,
): Promise<void> {
    if (input.fromArtifactId === input.toArtifactId) return;
    // Pre-compute the complete prospective publication Account cohort across BOTH Artifacts
    // plus any enclosing deployment/telemetry publication audiences BEFORE acquiring either
    // Artifact lock, so call 1 locks the full sorted Account cohort once (Account -> Artifact
    // order) and call 2 hits the held-cohort fast path even when toArtifactId < fromArtifactId.
    const audiences = await readArtifactAudiencesForPublicationInTx(tx, [input.fromArtifactId, input.toArtifactId]);
    const fromAudience = audiences.get(input.fromArtifactId) ?? { accountIds: [] };
    const toAudience = audiences.get(input.toArtifactId) ?? { accountIds: [] };
    const lockAccountIds = [...new Set([
        input.actorAccountId,
        ...fromAudience.accountIds,
        ...toAudience.accountIds,
        ...(input.additionalPublicationAccountIds ?? []),
    ])];
    for (const artifactId of [input.fromArtifactId, input.toArtifactId].sort()) {
        await acquireArtifactPublicationLocksInTx(tx, artifactId, lockAccountIds);
    }
    // A reused document grant cannot identify which Link was shared.
    const linkCount = await tx.deploymentTargetLink.count({ where: { contentArtifactId: input.fromArtifactId } });
    if (linkCount !== 1) return;
    const sourceGrants = await tx.artifactGrant.findMany({
        where: { artifactId: input.fromArtifactId },
        select: {
            id: true,
            principalKind: true,
            accountId: true,
            teamId: true,
            teamGroupId: true,
            accessLevel: true,
            createdByAccountId: true,
            requiredByTeamPolicy: true,
        },
    });
    const toMigrate = sourceGrants.filter(grant => !isDeploymentTargetLinkCustodyGrant(grant, input.owner));
    if (toMigrate.length === 0) return;
    const existing = await tx.artifactGrant.findMany({
        where: { artifactId: input.toArtifactId },
        select: { principalKind: true, accountId: true, teamId: true, teamGroupId: true },
    });
    const grantKey = (grant: Readonly<{ principalKind: string; accountId: string | null; teamId: string | null; teamGroupId: string | null }>) =>
        `${grant.principalKind}:${grant.accountId ?? ''}:${grant.teamId ?? ''}:${grant.teamGroupId ?? ''}`;
    const existingKeys = new Set(existing.map(grantKey));
    const toCreate = toMigrate.filter(grant => !existingKeys.has(grantKey(grant)));
    if (toCreate.length > 0) {
        for (const grantChunk of portableQueryChunks({ values: toCreate, bindingsPerValue: 10 })) {
            await tx.artifactGrant.createMany({
                data: grantChunk.map(grant => ({
                    artifactId: input.toArtifactId,
                    principalKind: grant.principalKind,
                    accountId: grant.accountId,
                    teamId: grant.teamId,
                    teamGroupId: grant.teamGroupId,
                    accessLevel: grant.accessLevel,
                    createdByAccountId: grant.createdByAccountId,
                })),
            });
        }
    }
    const deleteIds = toMigrate.map(grant => grant.id);
    for (const idChunk of portableQueryChunks({ values: deleteIds, bindingsPerValue: 1 })) {
        await tx.artifactGrant.deleteMany({
            where: { id: { in: [...idChunk] } },
        });
    }
    const migratedGrantees = await readReceiptLinkGranteesInTx(tx, { linkIds: [input.toLinkId] });
    const migratedAccountIds = [...(migratedGrantees.get(input.toLinkId) ?? [])];
    if (migratedAccountIds.length > 0) {
        await markAccountsChanged(tx, { accountIds: migratedAccountIds, kind: 'artifact', entityId: input.toArtifactId });
        await markAccountsChanged(tx, { accountIds: migratedAccountIds, kind: 'artifact', entityId: input.fromArtifactId });
    }
    if (toCreate.length > 0 && toAudience.ownerAccountId) {
        await markAccountsChanged(tx, {
            accountIds: [toAudience.ownerAccountId],
            kind: 'account',
            entityId: TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1,
        });
    }
}

function selectUnlinkedRuntimePredecessor(rows: readonly Readonly<{
    id: string; role: string; contentArtifactId: string | null; predecessorTargetLinkId: string | null;
    deletedAt: Date | null; detachedAt: Date | null; createdAt: Date;
}>[]) {
    return selectUnlinkedRuntimePredecessorV1(rows.map(row => ({
        ...row, createdAtMs: row.createdAt.getTime(), deletedAtMs: row.deletedAt?.getTime(), detachedAtMs: row.detachedAt?.getTime(),
    })));
}

/** Source-admitted associations keep one selected runtime and independent data links with retained predecessors. */
export async function linkDeploymentTargetInTx(tx: Tx, actorAccountId: string, input: DeploymentTargetLinkInputV1 | DeploymentHostedTargetLinkInputV1,
    authentication: DeploymentAuthentication = {},
) {
    await lockDeploymentEnvironmentInTx(tx, input.environmentId);
    const loaded = await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    if (!loaded.ok) return loaded;
    if (loaded.row.deletedAt || !loaded.admission.canManage) return deploymentFailure('deployment_access_denied');
    const needsUnlinkedRuntimePredecessor = input.role === 'runtime' && !input.replacesLinkId;
    const loadedLinks = await tx.deploymentTargetLink.findMany({
        where: needsUnlinkedRuntimePredecessor
            ? { environmentId: loaded.row.id }
            : { environmentId: loaded.row.id, deletedAt: null, detachedAt: null },
        include: { machines: { orderBy: { position: 'asc' } } },
    });
    const activeLinks = needsUnlinkedRuntimePredecessor
        ? loadedLinks.filter(row => row.deletedAt === null && row.detachedAt === null)
        : loadedLinks;
    const unlinkedRuntimePredecessor = needsUnlinkedRuntimePredecessor
        ? selectUnlinkedRuntimePredecessor(loadedLinks) ?? null
        : undefined;
    const denied = loaded.row.controllerMachineId ? await admitDeploymentDefinitionMachinesInTx(tx, actorAccountId, loaded.admission.owner, [
        ...projectDeploymentDefinitionMachines(loaded.row, activeLinks),
        ...input.machines, ...(input.machineId ? [{ machineId: input.machineId, installationId: input.installationId }] : []),
    ]) : null;
    if (denied) return denied;
    return linkDeploymentTargetForAdmittedEnvironmentInTx(tx, actorAccountId, input, loaded, authentication, {
        activeLinks,
        ...(needsUnlinkedRuntimePredecessor ? { unlinkedRuntimePredecessor } : {}),
    });
}

/** Trusted write continuation: the public writer (or coupled create) already admitted Source and requester placement. */
export async function linkDeploymentTargetForAdmittedEnvironmentInTx(tx: Tx, actorAccountId: string, input: DeploymentTargetLinkInputV1 | DeploymentHostedTargetLinkInputV1,
    loaded: AdmittedDeploymentEnvironment, authentication: DeploymentAuthentication,
    preparation?: Readonly<{
        creatingEnvironment?: true;
        activeLinks?: readonly Prisma.DeploymentTargetLinkGetPayload<{ include: { machines: true } }>[];
        unlinkedRuntimePredecessor?: Readonly<{ id: string; contentArtifactId: string | null }> | null;
    }>,
) {
    const plugin = input.source?.kind === 'plugin' ? input.source : null;
    if (!('hostedProvider' in input) && !hasDeploymentArtifactContentV1(input)) return deploymentFailure('deployment_content_unavailable');
    const authored = 'hostedProvider' in input ? input : null;
    if (loaded.row.controllerMachineId && authored) return deploymentFailure('unsupported_action');
    if (!loaded.row.controllerMachineId) {
        if (!isHostedDeploymentOwner(loaded.admission.owner, actorAccountId)) return deploymentFailure('deployment_access_denied');
        if (!plugin || !input.targetKind) return deploymentFailure('unsupported_action');
        const placement = await readHostedDeploymentGitTargetInTx(tx, actorAccountId, loaded, {
            ...input, pluginId: plugin.contribution.pluginId, targetKind: input.targetKind,
        });
        if (!placement.ok) return placement;
        if (authored) {
            if (placement.principal.target.kind !== 'hosted') return deploymentFailure('deployment_access_denied');
            const credential = placement.principal.target.hostedCredential;
            // A broker reference associates only public metadata with this Link. The broker owns credential admission.
            const privateCustody = requiresPrivateBrokerDeploymentCustodyV1(plugin.contribution.pluginId, input.targetKind);
            const available = isPrivateBrokerCredentialResourceId(credential.resourceId)
                ? privateCustody
                : (!privateCustody || readDeploymentCredentialCustody() === 'home') && await admitHostedDeploymentCredentialPinInTx(tx, actorAccountId, credential);
            if (!available) return deploymentFailure('deployment_access_denied');
        }
    }
    const contentFailure = !preparation?.creatingEnvironment && loaded.row.controllerMachineId && 'contentArtifactId' in input
        ? await admitDeploymentStoredContentInTx(tx, actorAccountId, loaded.admission.owner, input,
            DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, 'write', undefined, true) : null;
    if (contentFailure) return contentFailure;
    // The Environment create intent already records these first links atomically with the new row.
    const standaloneRepeat = preparation?.creatingEnvironment ? null : {
        now: await readTransactionDatabaseTime(tx),
        key: `deployments.targets.link:${actorAccountId}:${input.environmentId}:${input.requestKey}`,
        digest: deploymentIntentDigest(input),
    };
    if (standaloneRepeat) {
        const repeated = await fetchRepeatKey(tx, standaloneRepeat.key, standaloneRepeat.now);
        if (repeated) {
            const [originalDigest, targetLinkId] = repeated.split(':');
            if (originalDigest !== standaloneRepeat.digest || !targetLinkId) return deploymentFailure('deployment_conflict');
            const link = preparation?.activeLinks
                ? preparation.activeLinks.find(row => row.id === targetLinkId) ?? null
                : await tx.deploymentTargetLink.findFirst({ where: { id: targetLinkId, environmentId: input.environmentId, deletedAt: null, detachedAt: null } });
            return link ? { ok: true as const, environmentId: input.environmentId, revision: loaded.row.revision,
                targetLinkId: link.id, targetLinkRevision: link.revision } : deploymentFailure('deployment_conflict');
        }
    }
    const previous = input.replacesLinkId
        ? (preparation?.activeLinks
            ? preparation.activeLinks.find(row => row.id === input.replacesLinkId) ?? null
            : await tx.deploymentTargetLink.findFirst({ where: {
                id: input.replacesLinkId, environmentId: input.environmentId, deletedAt: null, detachedAt: null,
            }, include: { machines: { orderBy: { position: 'asc' } } } }))
        : null;
    if (readDeploymentTargetLinkSelectionConflictV1(input, loaded.row, previous)) return deploymentFailure('deployment_conflict');
    const replacesPreviewData = previous !== null && input.role === 'data';
    if (previous) {
        if (replacesPreviewData) {
            // The branch result replaces its child bootstrap scope without changing the
            // link identity already captured by the creating Workflow for teardown.
            if (loaded.row.purpose !== 'preview' || !loaded.row.previewTemplateEnvironmentId || !plugin
                || previous.sourceKind !== 'plugin' || previous.pluginId !== plugin.contribution.pluginId
                || previous.contributionLocalId !== plugin.contribution.localId || previous.targetKind !== input.targetKind
                || (previous.machineId ?? undefined) !== input.machineId
                || (previous.installationId ?? undefined) !== input.installationId) return deploymentFailure('deployment_conflict');
        }
        // Selection retains the complete predecessor and its native custody.
        // Teardown/unlink prove physical removal after Move has verified its destination.
        if (!plugin && previous.sourceKind === 'host' && previous.hostTargetId !== input.targetId)
            return deploymentFailure('deployment_conflict');
        const busy = await tx.deployment.findFirst({ where: { environmentId: input.environmentId,
            state: { in: deploymentInProgressStates() } }, select: { id: true } });
        if (busy) return { ok: false as const, error: 'deployment_in_progress' as const, deploymentId: busy.id,
            href: `/deployments/environments/${encodeURIComponent(input.environmentId)}/deployments/${encodeURIComponent(busy.id)}` };
    }
    const retainsOwnServer = !plugin && previous?.sourceKind === 'host';
    if (previous && retainsOwnServer) {
        // A member whose Machine stays selected was admitted by the writer at that Machine's
        // current installation, so a different recorded one is retired: that Machine
        // was reinstalled and rejoins through Deploy; it has no removal to prove.
        const selectedMachines = new Set(input.machines.map(member => member.machineId));
        const removed = previous.machines.filter(member => !selectedMachines.has(member.machineId));
        const retainsMembers = removed.length < previous.machines.length;
        // A fleet reduction consumes the existing signed member teardown. A Move
        // to disjoint Machines retains predecessor custody through disposition.
        if (input.drainedDeploymentId !== undefined || (retainsMembers && removed.length > 0)) {
            const teardown = await readLatestDeploymentTeardownInTx(tx, previous);
            const neverDeployed = input.drainedDeploymentId === undefined && !teardown.latest
                && previous.state === 'configured' && !previous.activeDeploymentId;
            if (!neverDeployed && !await hasCurrentDeploymentTeardownProofInTx(tx, teardown, {
                teardownDeploymentIds: input.drainedDeploymentId ? [input.drainedDeploymentId] : [],
                targetLinkRevision: previous.revision, machines: removed,
            })) {
                return deploymentFailure('deployment_teardown_required');
            }
        }
    } else if (input.drainedDeploymentId !== undefined) return deploymentFailure('deployment_conflict');
    const unlinkedPredecessor = input.role === 'runtime' && previous === null && !preparation?.creatingEnvironment
        ? preparation && 'unlinkedRuntimePredecessor' in preparation
            ? preparation.unlinkedRuntimePredecessor ?? null
            : selectUnlinkedRuntimePredecessor(await tx.deploymentTargetLink.findMany({
                where: { environmentId: input.environmentId, role: 'runtime' },
                select: { id: true, role: true, contentArtifactId: true, predecessorTargetLinkId: true,
                    deletedAt: true, detachedAt: true, createdAt: true },
            })) ?? null
        : null;
    const predecessorForLineage = previous ?? unlinkedPredecessor;
    const predecessorArtifactId = predecessorForLineage?.contentArtifactId;
    const content = 'hostedProvider' in input
        ? await createHostedDeploymentStoredContentInTx(tx, actorAccountId, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1,
            input.hostedProvider.v, input.title ?? input.targetId, input.environmentId)
        : deploymentContentReference(input);
    const link = replacesPreviewData && previous
        ? await tx.deploymentTargetLink.update({ where: { id: previous.id }, data: {
            ...content, revision: { increment: 1 },
        } })
        : await tx.deploymentTargetLink.create({ data: {
        environmentId: input.environmentId, role: input.role,
        ...(plugin ? { sourceKind: 'plugin', pluginId: plugin.contribution.pluginId, contributionLocalId: plugin.contribution.localId,
            machineId: input.machineId, installationId: input.installationId }
            : { sourceKind: 'host', hostTargetId: input.targetId }),
        targetKind: plugin ? input.targetKind! : 'ownServer',
        state: retainsOwnServer ? previous.state : input.provisioned ? 'provisioned' : 'configured',
        createdByAccountId: actorAccountId, ...content,
        ...(predecessorForLineage ? { predecessorTargetLinkId: predecessorForLineage.id,
            ...(retainsOwnServer && previous ? { activeDeploymentId: previous.activeDeploymentId } : {}) } : {}),
        machines: { create: input.machines.map((machine, position) => ({ ...machine, position,
            state: previous?.machines.find(member => member.machineId === machine.machineId && member.installationId === machine.installationId)?.state ?? 'joining' })) },
    } });
    const willPublishTelemetry = !preparation?.creatingEnvironment
        && input.role === 'runtime' && Boolean(loaded.row.telemetryMachineId) && loaded.row.telemetryPendingTokenHash !== null;
    const sourcePublicationAccountIds = !preparation?.creatingEnvironment
        ? await resolveProjectSourceAudienceInTx(tx, [loaded.admission.source], { knownActiveAccountIds: [actorAccountId] })
        : undefined;
    const telemetryAudiences = willPublishTelemetry
        ? await readDeploymentTelemetryMachineAudiencesInTx(tx, [loaded.row.telemetryMachineId])
        : undefined;
    if (!replacesPreviewData && predecessorArtifactId != null) {
        const additionalPublicationAccountIds = [
            ...(sourcePublicationAccountIds ?? []),
            ...(telemetryAudiences ? [...telemetryAudiences.values()].flat() : []),
        ];
        await migrateTargetLinkArtifactGrantsInTx(tx, {
            actorAccountId,
            fromArtifactId: predecessorArtifactId,
            toArtifactId: content.contentArtifactId,
            toLinkId: link.id,
            owner: loaded.admission.owner,
            additionalPublicationAccountIds,
        });
    }
    if (standaloneRepeat) {
        await updateDeploymentEnvironmentForLinkedTargetsInTx(tx, loaded.row.id, input.expectedRevision, 1,
            input.role === 'runtime' ? link.id : undefined);
        await saveRepeatKey(tx, standaloneRepeat.key, `${standaloneRepeat.digest}:${link.id}`,
            defaultRepeatKeyExpiresAt(standaloneRepeat.now));
        if (willPublishTelemetry) {
            await publishDeploymentTelemetryMachinesInTx(tx, [loaded.row.telemetryMachineId], telemetryAudiences);
        }
        await publishDeploymentChangesInTx(tx, loaded.admission, loaded.row.id, loaded.row.revision + 1,
            undefined, false, sourcePublicationAccountIds);
    }
    return { ok: true as const, environmentId: loaded.row.id, revision: loaded.row.revision + 1,
        targetLinkId: link.id, targetLinkRevision: link.revision };
}

/** The association owner commits the Environment head once for one or more admitted links. */
export async function updateDeploymentEnvironmentForLinkedTargetsInTx(tx: Tx, environmentId: string,
    expectedRevision: number, addedRevision: number, runtimeTargetLinkId?: string,
): Promise<void> {
    const changed = await tx.deploymentEnvironment.updateMany({ where: { id: environmentId, revision: expectedRevision },
        data: { ...(runtimeTargetLinkId === undefined ? {} : { runtimeTargetLinkId, pendingDeployContent: getActivePrismaRuntime().DbNull,
            ...clearedDeploymentTelemetryPendingAssignment }),
            revision: { increment: addedRevision } } });
    if (changed.count !== 1) throw new Error('Locked deployment Environment changed during target association');
}
