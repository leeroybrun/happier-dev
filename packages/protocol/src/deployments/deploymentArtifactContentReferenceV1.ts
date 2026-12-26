import type { ArtifactDocumentV1Schema } from '../artifacts/artifactActionsV1.js';
import { DEPLOYMENT_DOMAIN_ARTIFACT_KIND_V1 } from '../artifacts/deploymentArtifactKindsV1.js';
import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { DeploymentIdentifierV1Schema, DeploymentRevisionV1Schema } from './deploymentIdentifiersV1.js';
import { readRecord } from '../inputs/inputRecords.js';
import type { ActionFailureCauseV1 } from '../actions/actionExecutionResult.js';

/** Shared storage address, independent of Action catalog initialization. */
export const DeploymentArtifactContentReferenceV1Schema = lazyZodSchema(() => z.strictObject({
  contentArtifactId: DeploymentIdentifierV1Schema.check(z.describe('Exact prepared deployment content Artifact ID returned by preparation. Omit for compact rollback or teardown requests.')),
  contentHeaderVersion: DeploymentRevisionV1Schema.check(z.describe('Header revision of that prepared content Artifact.')),
  contentBodyVersion: DeploymentRevisionV1Schema.check(z.describe('Body revision of that prepared content Artifact.')),
}));
export type DeploymentArtifactContentReferenceV1 = z.infer<typeof DeploymentArtifactContentReferenceV1Schema>;

/** A retained deployment header can outlive the Account that owned its private Artifact. */
export const RetainedDeploymentArtifactContentReferenceV1Schema = lazyZodSchema(() => z.extend(
  DeploymentArtifactContentReferenceV1Schema, { contentArtifactId: z.nullable(DeploymentIdentifierV1Schema) },
));
export type RetainedDeploymentArtifactContentReferenceV1 = z.infer<typeof RetainedDeploymentArtifactContentReferenceV1Schema>;

export function hasDeploymentArtifactContentV1<T extends { contentArtifactId: string | null }>(
  row: T,
): row is T & { contentArtifactId: string } {
  return typeof row.contentArtifactId === 'string';
}

export function hasDeploymentContentUnlessRemovedV1(row: RetainedDeploymentArtifactContentReferenceV1 & { deletedAtMs?: number | undefined }): boolean {
  return row.deletedAtMs !== undefined || hasDeploymentArtifactContentV1(row);
}

/** Exact Environment content CAS, shared without initializing the Action catalog. */
export const DeploymentEnvironmentContentCasV1Schema = lazyZodSchema(() => z.strictObject({
  serverId: DeploymentIdentifierV1Schema.check(z.describe('Home ID that owns the Environment.')),
  environmentId: DeploymentIdentifierV1Schema.check(z.describe('Saved Environment ID from deployments.environments.list or deployments.environments.get.')),
  expectedRevision: DeploymentRevisionV1Schema.check(z.describe('Exact Environment revision captured by preparation; compact rollback and teardown requests resolve it automatically.')),
  ...DeploymentArtifactContentReferenceV1Schema.shape,
}));

/** Already opened by the incumbent Artifact owner; no credentials or decryption here. */
export type OpenedDeploymentArtifactV1 = Readonly<{
  artifactId: string;
  revision: Readonly<{ headerVersion: number; bodyVersion: number }>;
  header: unknown;
  body?: unknown;
}>;
export type DeploymentArtifactReadFailureV1 = Readonly<{
  ok: false; error: 'deployment_content_unavailable' | 'deployment_conflict';
  failureCause: ActionFailureCauseV1;
}>;

/** Only fixed validation steps leave this boundary, never Artifact content or parser prose. */
export function deploymentArtifactReadFailureV1(
  step: 'missing' | 'revision' | 'kind' | 'header' | 'body' | 'json' | 'content' | 'steps',
): DeploymentArtifactReadFailureV1 {
  const error = step === 'revision' ? 'deployment_conflict' : 'deployment_content_unavailable';
  return { ok: false, error, failureCause: { phase: `deployment.artifact.${step}`,
    errorClass: 'TypeError', errorCode: error, httpStatus: null } };
}

/** Exact identity/revisions and private kind are shared by header and full-content readers. */
export function readDeploymentArtifactHeaderV1(
  reference: RetainedDeploymentArtifactContentReferenceV1,
  artifact: OpenedDeploymentArtifactV1 | null,
  expectedKind: string,
): Readonly<{ ok: true; title: string }> | DeploymentArtifactReadFailureV1 {
  if (!hasDeploymentArtifactContentV1(reference) || !artifact) return deploymentArtifactReadFailureV1('missing');
  if (artifact.artifactId !== reference.contentArtifactId
    || artifact.revision.headerVersion !== reference.contentHeaderVersion
    || artifact.revision.bodyVersion !== reference.contentBodyVersion)
    return deploymentArtifactReadFailureV1('revision');
  const header = readRecord(artifact.header);
  if (header.kind !== expectedKind) return deploymentArtifactReadFailureV1('kind');
  if (typeof header.title === 'string') return { ok: true, title: header.title };
  // Provider-assigned Domains can be saved before there is a hostname to use as their title.
  if (header.kind === DEPLOYMENT_DOMAIN_ARTIFACT_KIND_V1 && header.title === undefined) return { ok: true, title: '' };
  return deploymentArtifactReadFailureV1('header');
}

/** Domain callers must still parse the full body or the exact leaf they consume. */
export function readDeploymentArtifactJsonBodyV1(
  reference: RetainedDeploymentArtifactContentReferenceV1,
  artifact: OpenedDeploymentArtifactV1 | null,
  expectedKind: string,
): Readonly<{ ok: true; title: string; body: unknown }> | DeploymentArtifactReadFailureV1 {
  const header = readDeploymentArtifactHeaderV1(reference, artifact, expectedKind);
  if (!header.ok) return header;
  if (typeof artifact?.body !== 'string') return deploymentArtifactReadFailureV1('body');
  try { return { ...header, body: JSON.parse(artifact.body) as unknown }; }
  catch { return deploymentArtifactReadFailureV1('json'); }
}

/** Already opened by the canonical Artifact owner; this boundary never decrypts content. */
export type DeploymentArtifactDocumentV1 = Pick<z.infer<typeof ArtifactDocumentV1Schema>, 'artifactId' | 'body' | 'revision'> & {
    header: Readonly<Record<string, unknown>>;
};
export type DeploymentArtifactHeaderV1 = Omit<DeploymentArtifactDocumentV1, 'body'>;
export type DeploymentArtifactReadResultV1<T> = { ok: true; content: T; title: string } | DeploymentArtifactReadFailureV1;

export function readDeploymentArtifactContentV1<T>(reference: RetainedDeploymentArtifactContentReferenceV1, artifact: DeploymentArtifactDocumentV1 | null,
    expectedKind: string, contentSchema: z.ZodMiniType<T>): DeploymentArtifactReadResultV1<T> {
    const opened = readDeploymentArtifactJsonBodyV1(reference, artifact, expectedKind);
    if (!opened.ok) return opened;
    const content = contentSchema.safeParse(opened.body);
    return content.success ? { ok: true, content: content.data, title: opened.title } : deploymentArtifactReadFailureV1('content');
}

/** Exact runtime content CAS shared by prepared deployment operation inputs. */
export const DeploymentRuntimeContentCasV1Schema = lazyZodSchema(() => z.extend(DeploymentEnvironmentContentCasV1Schema, {
  requestKey: DeploymentIdentifierV1Schema.check(z.describe('Request identity retained when retrying the same prepared operation.')),
  targetLinkId: DeploymentIdentifierV1Schema.check(z.describe('Linked deployment target ID selected for the operation.')),
  expectedTargetLinkRevision: DeploymentRevisionV1Schema.check(z.describe('Exact target-link revision captured by preparation.')),
}));
