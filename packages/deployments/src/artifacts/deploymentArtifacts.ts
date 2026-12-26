import { z } from '@happier-dev/protocol/zodRuntimePolicy';
import type { AccountSettingsSavedSecretReference } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { DeploymentEnvironmentListResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentArtifactContentReferenceV1Schema, readDeploymentArtifactHeaderV1,
    deploymentArtifactReadFailureV1, hasDeploymentArtifactContentV1, type DeploymentArtifactReadFailureV1,
    type DeploymentArtifactDocumentV1, type DeploymentArtifactHeaderV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { readDeploymentEnvironmentArtifactV1 } from '@happier-dev/protocol/deployments/deploymentEnvironmentContentV1';
export { readDeploymentEnvironmentArtifactHeaderV1, readDeploymentEnvironmentArtifactV1 }
    from '@happier-dev/protocol/deployments/deploymentEnvironmentContentV1';
export { readDeploymentDomainArtifactV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import { DeploymentStepV1Schema, type DeploymentStepV1 } from '@happier-dev/protocol/deployments/deploymentStateV1';
import type { DeploymentContentV1 } from '@happier-dev/protocol/deployments/deploymentReceiptContentV1';
export const DeploymentEnvironmentArtifactHeaderV1Schema = z.strictObject({ kind: z.literal(DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1), title: z.string(), environmentId: z.optional(z.string()) });
export const DeploymentTargetLinkArtifactHeaderV1Schema = z.strictObject({ kind: z.literal(DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1), title: z.string(), environmentId: z.optional(z.string()), secretMark: z.optional(z.string()) });
export const DeploymentReceiptArtifactHeaderV1Schema = z.strictObject({ kind: z.literal(DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1), title: z.string(),
    steps: z.optional(z.array(DeploymentStepV1Schema)) });
export type DeploymentReceiptArtifactHeaderV1 = z.infer<typeof DeploymentReceiptArtifactHeaderV1Schema>;

/** A private, atomic header projection of the receipt's canonical content. */
export function createDeploymentReceiptArtifactHeaderV1(title: string, content: Pick<DeploymentContentV1, 'steps'>): DeploymentReceiptArtifactHeaderV1 {
    return DeploymentReceiptArtifactHeaderV1Schema.parse({ kind: DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, title, steps: content.steps });
}

export type { DeploymentArtifactDocumentV1, DeploymentArtifactHeaderV1, DeploymentArtifactReadResultV1 }
    from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
type ContentReference = z.infer<typeof DeploymentArtifactContentReferenceV1Schema>;
type ReadFailure = DeploymentArtifactReadFailureV1;

export function readDeploymentReceiptArtifactHeaderV1(reference: ContentReference, artifact: DeploymentArtifactHeaderV1 | null): { ok: true; title: string; steps: DeploymentStepV1[] | null } | ReadFailure {
    const header = readDeploymentArtifactHeaderV1(reference, artifact, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1);
    if (!header.ok) return header;
    const steps = DeploymentReceiptArtifactHeaderV1Schema.shape.steps.safeParse(artifact?.header.steps);
    return steps.success ? { ...header, steps: steps.data ?? null } : deploymentArtifactReadFailureV1('steps');
}

/** Enriches a presentation after Deployment admission and the viewer's Account open. */
export async function resolveSavedSecretEnvironmentLabelsV1(
    ref: string,
    references: readonly AccountSettingsSavedSecretReference[] | null,
    port: Readonly<{
        listEnvironments(cursor: string | undefined): Promise<unknown>;
        readArtifacts(ids: readonly string[]): Promise<readonly PromiseSettledResult<DeploymentArtifactDocumentV1 | null>[]>;
    }>,
): Promise<readonly AccountSettingsSavedSecretReference[] | null> {
    if (!references) return null;
    const generic = references.find(row => row.owner === 'deploymentEnvironment' && row.referrer === undefined);
    if (!generic) return references;

    const named = new Map<string, AccountSettingsSavedSecretReference>();
    let cursor: string | undefined;
    do {
        const page = DeploymentEnvironmentListResultV1Schema.safeParse(await port.listEnvironments(cursor));
        if (!page.success || !page.data.ok) break;
        const readable = page.data.items.filter(row => row.contentRedacted !== true).filter(hasDeploymentArtifactContentV1);
        const ids = [...new Set(readable.map(row => row.contentArtifactId))];
        const artifacts = ids.length ? await port.readArtifacts(ids) : [];
        const byId = new Map(ids.map((id, index) => [id, artifacts[index]]));
        for (const row of readable) {
            const artifact = byId.get(row.contentArtifactId);
            const opened = readDeploymentEnvironmentArtifactV1(row, artifact?.status === 'fulfilled' ? artifact.value : null);
            if (opened.ok && opened.content.bindings.some(binding => binding.source.kind === 'secret' && binding.source.ref === ref)) {
                named.set(row.id, { ...generic, referrer: { kind: 'deploymentEnvironment', id: row.id, displayName: opened.title } });
            }
        }
        cursor = page.data.nextCursor ?? undefined;
    } while (cursor);

    return named.size ? references.flatMap(row => row === generic ? [...named.values()] : [row]) : references;
}
