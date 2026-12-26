import {
    DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1,
    DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1,
    PROJECT_DEPLOYMENT_DEFAULTS_ARTIFACT_STORED_KIND_V1,
    SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_STORED_KIND_V1,
} from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import type { Tx } from '@/storage/inTx';
import type { ResourceAccessLevelV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { PROJECT_SETUP_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/projects/projectSetupV1';
import type { ProjectSourceV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';

export interface ProjectSourceContentReference {
    readonly projectSourceId: string;
    readonly contentArtifactId: string;
    readonly contentHeaderVersion: number;
    readonly contentBodyVersion: number;
    readonly expectedStoredKind: string;
    readonly environmentId?: string;
    readonly targetLinkId?: string;
    readonly receiptTargetLinkId?: string;
    readonly hostedDeploymentAuthorAccountId?: string;
}

const contentSelect = { contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } as const;

/** Read access never permits widening another person's private content through a Source. */
export function mayPublishProjectSourceDirectArtifact(actorAccountId: string, artifactOwnerAccountId: string | null): boolean {
    return actorAccountId === artifactOwnerAccountId;
}

/** Setup is selected by its Source id; never reverse-scan the Source JSON catalog. */
export function projectSourceSetupContentReference(source: ProjectSourceV1): ProjectSourceContentReference | null {
    const attachment = source.attachments?.find(item => item.purpose === 'setup');
    return attachment?.purpose === 'setup' ? { projectSourceId: source.id, contentArtifactId: attachment.ref.artifactId,
        contentHeaderVersion: attachment.contentRevision.headerVersion, contentBodyVersion: attachment.contentRevision.bodyVersion,
        expectedStoredKind: PROJECT_SETUP_ARTIFACT_STORED_KIND_V1 } : null;
}

/** Source-owned content selected at its parent address uses no reverse catalog scan. */
export function projectSourceDirectContentReference(source: ProjectSourceV1, storedKind: string | null): ProjectSourceContentReference | null {
    if (storedKind === PROJECT_SETUP_ARTIFACT_STORED_KIND_V1) return projectSourceSetupContentReference(source);
    if (storedKind === SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_STORED_KIND_V1 && source.telemetryCollectorGrant) {
        return { ...source.telemetryCollectorGrant, projectSourceId: source.id, expectedStoredKind: storedKind };
    }
    return null;
}

export function isProjectSourceDirectContentKind(storedKind: string | null): boolean {
    return storedKind === PROJECT_SETUP_ARTIFACT_STORED_KIND_V1 || storedKind === SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_STORED_KIND_V1;
}

/** Defaults need durable write custody; deployment definitions and receipts require admin custody. */
export function projectSourceContentTeamCustodyLevels(storedKind: string): ResourceAccessLevelV1[] {
    return storedKind === PROJECT_DEPLOYMENT_DEFAULTS_ARTIFACT_STORED_KIND_V1 ? ['edit', 'admin'] : ['admin'];
}

/**
 * Existing private-content relations only. Receipt references carry their exact Link for audience projection.
 * Ordinary Source attachments keep independent Artifact access.
 */
export async function readProjectSourceContentReferencesInTx(tx: Tx,
    input: Readonly<{ sourceIds: readonly string[] }>
        | Readonly<{ artifactIds: readonly string[]; receiptStates?: readonly string[]; storedKind?: string }>,
): Promise<ProjectSourceContentReference[]> {
    const references: ProjectSourceContentReference[] = [];
    const { receiptStates, storedKind } = 'artifactIds' in input ? input : {};
    const includesKind = (kind: string) => storedKind === undefined || kind === storedKind;
    for (const ids of portableQueryChunks({ values: [...new Set('sourceIds' in input ? input.sourceIds : input.artifactIds)],
        bindingsPerValue: 1, fixedBindings: 1 + (receiptStates?.length ?? 0) })) {
        const sourceWhere = 'sourceIds' in input ? { projectSourceId: { in: [...ids] } } : {};
        const artifactWhere = 'artifactIds' in input ? { contentArtifactId: { in: [...ids] } } : {};
        const environmentWhere = 'sourceIds' in input ? { environment: sourceWhere } : {};
        const defaults = includesKind(PROJECT_DEPLOYMENT_DEFAULTS_ARTIFACT_STORED_KIND_V1)
            ? await tx.projectDeploymentDefaults.findMany({
                where: { ...sourceWhere, ...artifactWhere }, select: { projectSourceId: true, ...contentSelect } })
            : [];
        const environments = includesKind(DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1)
            ? await tx.deploymentEnvironment.findMany({
                where: { ...sourceWhere, ...artifactWhere }, select: { id: true, projectSourceId: true, createdByAccountId: true, ...contentSelect } })
            : [];
        const links = includesKind(DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1)
            ? await tx.deploymentTargetLink.findMany({
                where: { ...environmentWhere, ...artifactWhere },
                select: { id: true, createdByAccountId: true, environment: { select: { projectSourceId: true } }, ...contentSelect } })
            : [];
        const receipts = includesKind(DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1)
            ? await tx.deployment.findMany({ where: { ...environmentWhere, ...artifactWhere,
                ...(receiptStates ? { state: { in: [...receiptStates] } } : {}) },
                select: { environment: { select: { projectSourceId: true } },
                    targetLinkId: true, requestedByAccountId: true, ...contentSelect } })
            : [];
        const domains = includesKind(DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1)
            ? await tx.deploymentDomain.findMany({
                where: { ...environmentWhere, ...artifactWhere, ...('sourceIds' in input ? { deletedAt: null } : {}) },
                select: { environment: { select: { projectSourceId: true } }, ...contentSelect } })
            : [];
        for (const row of defaults) if (row.contentArtifactId && row.contentHeaderVersion !== null && row.contentBodyVersion !== null) {
            references.push({ projectSourceId: row.projectSourceId, contentArtifactId: row.contentArtifactId,
                contentHeaderVersion: row.contentHeaderVersion, contentBodyVersion: row.contentBodyVersion,
                expectedStoredKind: PROJECT_DEPLOYMENT_DEFAULTS_ARTIFACT_STORED_KIND_V1 });
        }
        for (const { id, createdByAccountId, ...row } of environments) if (row.contentArtifactId !== null) {
            references.push({ ...row, contentArtifactId: row.contentArtifactId, environmentId: id, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
                hostedDeploymentAuthorAccountId: createdByAccountId });
        }
        for (const { environment, targetLinkId, requestedByAccountId, ...content } of receipts) if (content.contentArtifactId !== null) {
            references.push({ ...content, contentArtifactId: content.contentArtifactId, projectSourceId: environment.projectSourceId,
                expectedStoredKind: DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1, receiptTargetLinkId: targetLinkId,
                ...(requestedByAccountId ? { hostedDeploymentAuthorAccountId: requestedByAccountId } : {}) });
        }
        for (const { id, environment, createdByAccountId, ...content } of links) {
            if (content.contentArtifactId !== null) {
                references.push({ ...content, contentArtifactId: content.contentArtifactId, projectSourceId: environment.projectSourceId,
                    targetLinkId: id, expectedStoredKind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1,
                    ...(createdByAccountId ? { hostedDeploymentAuthorAccountId: createdByAccountId } : {}) });
            }
        }
        for (const { environment, ...content } of domains) {
            if (content.contentArtifactId !== null) {
                references.push({ ...content, contentArtifactId: content.contentArtifactId, projectSourceId: environment.projectSourceId,
                    expectedStoredKind: DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1 });
            }
        }
    }
    return references;
}

export const projectSourceDeploymentContentStoredKinds: readonly string[] = [
    PROJECT_DEPLOYMENT_DEFAULTS_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
    DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1,
    DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1,
];

export function isProjectSourceContentStoredKind(kind: string | null): boolean {
    return kind !== null && (isProjectSourceDirectContentKind(kind) || projectSourceDeploymentContentStoredKinds.includes(kind));
}
