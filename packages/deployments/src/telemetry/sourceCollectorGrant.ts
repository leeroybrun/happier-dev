import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { z } from '@happier-dev/protocol/zodRuntimePolicy';
import { SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import {
  readDeploymentArtifactContentV1,
  type DeploymentArtifactContentReferenceV1,
  type DeploymentArtifactDocumentV1,
} from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { DeploymentIdentifierV1Schema } from '@happier-dev/protocol/deployments/deploymentIdentifiersV1';
import { DeploymentTelemetryCollectorPinV1Schema } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import { DeploymentEnvironmentListResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { createActionExecuteFailureError, parseActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorContext, ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import type { ProjectSourcePublicationPatchV1, ProjectSourcesUpdateInputV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { nameArtifactProjectSourceV1 } from '@happier-dev/protocol/artifacts/artifactProjectSourceV1';
import type { ProjectSourceOwnerV1 } from '@happier-dev/protocol/projects/sources/projectSourceIdentityV1';
import { readDeploymentEnvironmentArtifactV1 } from '../artifacts/deploymentArtifacts.js';

const SourceTelemetryCollectorPinsV1Schema = z.strictObject({
  projectSourceId: DeploymentIdentifierV1Schema,
  pins: z.array(z.strictObject({
    environmentId: DeploymentIdentifierV1Schema,
    collector: DeploymentTelemetryCollectorPinV1Schema,
  })),
});

export function readSourceTelemetryCollectorGrantV1(
  reference: DeploymentArtifactContentReferenceV1,
  artifact: DeploymentArtifactDocumentV1 | null,
) {
  return readDeploymentArtifactContentV1(reference, artifact, SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_KIND_V1,
    SourceTelemetryCollectorPinsV1Schema);
}

/** Source audience changes publish only the collector pins to the prospective audience. */
export async function prepareSourceTelemetryCollectorGrantV1(
  input: ProjectSourcesUpdateInputV1,
  context: ActionExecutorContext,
  ports: Readonly<{
    /** Who shares the pins. */
    accountId: string;
    deploymentAction: NonNullable<ActionExecutorDeps['deploymentAction']>;
    readArtifacts(ids: readonly string[]): Promise<readonly (DeploymentArtifactDocumentV1 | null)[]>;
    createArtifact(input: Readonly<{ header: Readonly<Record<string, unknown>>; body: string; signal?: AbortSignal }>): Promise<{
      artifactId: string; revision: { headerVersion: number; bodyVersion: number };
    }>;
    prepareRecipients(artifactId: string, patch: ProjectSourcePublicationPatchV1): Promise<boolean>;
  }>,
): Promise<DeploymentArtifactContentReferenceV1 | undefined> {
  const unavailable = () => createActionExecuteFailureError({
    ok: false, errorCode: 'deployment_content_unavailable', error: 'deployment_content_unavailable', effectAttempted: false,
  });
  const { serverId, sourceId, patch } = input;
  const pins: z.infer<typeof SourceTelemetryCollectorPinsV1Schema>['pins'] = [];
  let owner: ProjectSourceOwnerV1 | undefined = patch.owner;
  let cursor: string | null = null;
  do {
    context.signal?.throwIfAborted();
    const response = await ports.deploymentAction(DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1,
      { serverId, projectSourceId: sourceId, ...(cursor ? { cursor } : {}) }, context);
    const refusal = parseActionExecuteFailure(response);
    if (!cursor && refusal?.errorCode === 'unsupported_action') return undefined;
    if (refusal) throw createActionExecuteFailureError(refusal);
    const page = DeploymentEnvironmentListResultV1Schema.safeParse(response);
    if (!page.success || !page.data.ok || page.data.coverage === 'partial') throw unavailable();
    const collectors = page.data.items.filter(hasDeploymentArtifactContentV1).filter(environment => environment.telemetryMachineId);
    if (collectors.length) {
      const artifacts = await ports.readArtifacts(collectors.map(environment => environment.contentArtifactId));
      for (const [index, environment] of collectors.entries()) {
        const opened = readDeploymentEnvironmentArtifactV1(environment, artifacts[index] ?? null);
        if (!opened.ok) throw unavailable();
        // Every Environment has the owner of its Project.
        owner ??= environment.owner;
        const collector = opened.content.telemetryCollector;
        if (collector) pins.push({ environmentId: environment.id, collector });
      }
    }
    cursor = page.data.nextCursor;
  } while (cursor);
  if (!pins.length || !owner) return undefined;
  const artifact = await ports.createArtifact({
    header: nameArtifactProjectSourceV1({ kind: SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_KIND_V1, title: 'Telemetry collector pins' }, sourceId, owner, ports.accountId),
    body: JSON.stringify({ projectSourceId: sourceId, pins }),
    ...(context.signal ? { signal: context.signal } : {}),
  });
  if (!await ports.prepareRecipients(artifact.artifactId, { owner: patch.owner, audience: patch.audience })) throw unavailable();
  return { contentArtifactId: artifact.artifactId, contentHeaderVersion: artifact.revision.headerVersion,
    contentBodyVersion: artifact.revision.bodyVersion };
}
