import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 } from '../artifacts/deploymentArtifactKindsV1.js';
import { DeploymentArtifactContentReferenceV1Schema, hasDeploymentArtifactContentV1, readDeploymentArtifactHeaderV1,
  RetainedDeploymentArtifactContentReferenceV1Schema, type RetainedDeploymentArtifactContentReferenceV1, type OpenedDeploymentArtifactV1 } from '../deployments/deploymentArtifactContentReferenceV1.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { ManagedResourceDependencyV1Schema } from '../machines/managed/managedResourceDependencyV1.js';
import { z } from '../zodRuntimePolicy.js';
import { AccountErasureStoreCancellationV1Schema, accountErasureRemainingDeploymentFieldsV1, accountErasureReviewUnavailable,
  accountErasureSharedEnvironmentFieldsV1,
  type AccountErasureReviewV1 } from './accountErasureReviewBindingV1.js';

export { ACCOUNT_ERASURE_REVIEW_UNAVAILABLE_CODE, AccountErasureReviewV1Schema, AccountErasureStoreCancellationV1Schema,
  accountErasureReviewUnavailable, deploymentTargetKindLabelV1, type AccountErasureReviewV1 } from './accountErasureReviewBindingV1.js';

export const ACCOUNT_ERASURE_PREVIEW_HTTP_PATH_V1 = '/v1/auth/account/delete/preview' as const;
/** The Home provides scope and counts. The owner opens names via their Artifact keys. */
export const AccountErasurePreviewResponseV1Schema = lazyZodSchema(() => z.strictObject({
  sharedEnvironments: z.array(z.strictObject({ ...accountErasureSharedEnvironmentFieldsV1, ...DeploymentArtifactContentReferenceV1Schema.shape })),
  storeCancellations: z.optional(z.array(AccountErasureStoreCancellationV1Schema)),
  managedResources: z.optional(z.array(ManagedResourceDependencyV1Schema)),
  erasureBlocked: z.optional(z.boolean()),
  remainingDeployments: z.optional(z.array(z.strictObject({ ...accountErasureRemainingDeploymentFieldsV1,
    /** The Home already stores Project names in plain text; the titles below stay in their Artifacts. */
    projectName: z.string(),
    environmentContent: DeploymentArtifactContentReferenceV1Schema, targetContent: RetainedDeploymentArtifactContentReferenceV1Schema }))),
}));
export type AccountErasurePreviewResponseV1 = z.infer<typeof AccountErasurePreviewResponseV1Schema>;

export async function openAccountErasureReviewV1(preview: AccountErasurePreviewResponseV1,
  readHeaders: (ids: readonly string[]) => Promise<readonly OpenedDeploymentArtifactV1[]>,
): Promise<AccountErasureReviewV1 | ReturnType<typeof accountErasureReviewUnavailable>> {
  const remaining = preview.remainingDeployments ?? [];
  const ids = [...new Set([...preview.sharedEnvironments, ...remaining.flatMap(row => [row.environmentContent, row.targetContent])]
    .filter(hasDeploymentArtifactContentV1).map(content => content.contentArtifactId))];
  const headers = new Map((ids.length ? await readHeaders(ids) : []).map(artifact => [artifact.artifactId, artifact]));
  const readTitle = (content: RetainedDeploymentArtifactContentReferenceV1, kind: string) => {
    if (!hasDeploymentArtifactContentV1(content)) return '';
    const opened = readDeploymentArtifactHeaderV1(content, headers.get(content.contentArtifactId) ?? null, kind);
    return opened.ok ? opened.title.trim() : '';
  };
  const sharedEnvironments: AccountErasureReviewV1['sharedEnvironments'] = [];
  for (const environment of preview.sharedEnvironments) {
    const name = readTitle(environment, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1);
    if (!name) return accountErasureReviewUnavailable();
    sharedEnvironments.push({ environmentId: environment.environmentId, memberCount: environment.memberCount, name });
  }
  // Environments are "Production" by default, so the Project leads and a target adds its title only when it differs.
  const remainingDeployments = remaining.map(({ projectName, environmentContent, targetContent, ...row }) => ({ ...row,
    name: [...new Set([projectName.trim(), readTitle(environmentContent, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1),
      readTitle(targetContent, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1)])].filter(Boolean).join(' · ') }));
  return { sharedEnvironments, ...(preview.storeCancellations ? { storeCancellations: preview.storeCancellations } : {}),
    ...(remainingDeployments.length ? { remainingDeployments } : {}) };
}
