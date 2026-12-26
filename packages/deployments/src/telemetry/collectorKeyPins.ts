import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import type { DeploymentEnvironmentHeaderV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { createActionExecuteFailureError, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { SavedHealthWatcherKeyPinV1, TelemetryCollectorKeyPinV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import type { DeploymentArtifactContentReferenceV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { readSourceTelemetryCollectorGrantV1 } from './sourceCollectorGrant.js';
import {
  readDeploymentEnvironmentArtifactV1,
  type DeploymentArtifactDocumentV1,
} from '../artifacts/deploymentArtifacts.js';

export type TelemetryCollectorKeyPinPortsV1 = Readonly<{
  /** The reader's own Home header read for these exact Environments. */
  listEnvironments(
    environmentIds: readonly string[],
  ): Promise<readonly DeploymentEnvironmentHeaderV1[]>;
  /** The reader's own Account Artifact opener, in request order; null when unavailable. */
  readArtifacts(
    artifactIds: readonly string[],
  ): Promise<readonly (DeploymentArtifactDocumentV1 | null)[]>;
  readSourceGrantArtifact?(artifactId: string, projectSourceId: string): Promise<DeploymentArtifactDocumentV1 | null>;
  readArtifactWithKey?(artifactId: string): Promise<(DeploymentArtifactDocumentV1 & {
    encryptionMode: 'plain' | 'e2ee'; dataKey: Uint8Array | null;
  }) | null>;
}>;

const unavailable = (failureCause?: ActionFailureCauseV1) =>
  createActionExecuteFailureError({
    ok: false,
    errorCode: 'deployment_content_unavailable',
    error: 'deployment_content_unavailable',
    effectAttempted: false,
    ...(failureCause ? { failureCause } : {}),
  });
const pinPhase = (phase: string): ActionFailureCauseV1 => ({
  phase,
  errorClass: 'Error',
  errorCode: 'deployment_content_unavailable',
  httpStatus: null,
});

/**
 * Opens each admitted Environment's private content with the reader's own
 * opener and returns its collector pin for the codec sealing owner, which
 * decides whether the Home-delivered key may be used.
 */
export async function readTelemetryCollectorKeyPinsV1(
  environmentIds: readonly string[],
  ports: TelemetryCollectorKeyPinPortsV1,
  admitted?: Readonly<{ environmentId: string; environmentContent?: DeploymentArtifactContentReferenceV1 }>,
): Promise<TelemetryCollectorKeyPinV1[]> {
  const reference = admitted?.environmentContent;
  if (reference) {
    const artifact = await ports.readArtifactWithKey?.(reference.contentArtifactId);
    const opened = readDeploymentEnvironmentArtifactV1(reference, artifact ?? null);
    if (!opened.ok) throw unavailable(opened.failureCause);
    if (!artifact || (artifact.encryptionMode === 'e2ee') !== (artifact.dataKey !== null)) {
      throw unavailable(pinPhase('deployment.telemetry.pin.key'));
    }
    const collector = opened.content.telemetryCollector;
    return [{ environmentId: admitted.environmentId, ...(collector ? { collector } : {}),
      environmentContent: { reference, contentKey: artifact.dataKey } }];
  }
  const openedGrants = new Map<string, ReturnType<NonNullable<TelemetryCollectorKeyPinPortsV1['readSourceGrantArtifact']>>>();
  const environments = await readEnvironmentKeyPinContents(environmentIds, ports, 'deployment.telemetry.pin.list');
  return Promise.all(environments.map(async ({ header, content }) => {
    if (!content.ok) {
      const grant = header.telemetryCollectorGrant;
      if (!grant || !ports.readSourceGrantArtifact) throw unavailable(content.failureCause);
      const { projectSourceId } = header;
      let pending = openedGrants.get(projectSourceId);
      if (!pending) {
        pending = ports.readSourceGrantArtifact(grant.contentArtifactId, projectSourceId);
        openedGrants.set(projectSourceId, pending);
      }
      const opened = readSourceTelemetryCollectorGrantV1(grant, await pending);
      if (!opened.ok) throw unavailable(opened.failureCause);
      if (opened.content.projectSourceId !== projectSourceId) throw unavailable(pinPhase('deployment.telemetry.pin.source'));
      const collector = opened.content.pins.find(pin => pin.environmentId === header.id)?.collector;
      return { environmentId: header.id, ...(collector ? { collector } : {}) };
    }
    const collector = content.content.telemetryCollector;
    return { environmentId: header.id, ...(collector ? { collector } : {}) };
  }));
}

/** Returns the reader-verified pin for this exact saved installation, without its Environment key. */
export async function readSavedHealthWatcherKeyPinV1(
  request: Readonly<{ environmentId: string; machineId: string; installationId: string }>,
  ports: TelemetryCollectorKeyPinPortsV1,
): Promise<SavedHealthWatcherKeyPinV1 | undefined> {
  const [opened] = await readEnvironmentKeyPinContents([request.environmentId], ports, 'deployment.health.watcher_pin.list');
  if (!opened) return undefined;
  if (!opened.content.ok) throw unavailable(opened.content.failureCause);
  const watcher = opened.content.content.savedHealthWatcherPins?.find(pin =>
    pin.machineId === request.machineId && pin.installationId === request.installationId);
  return watcher ? { environmentId: request.environmentId, watcher } : undefined;
}

async function readEnvironmentKeyPinContents(
  environmentIds: readonly string[], ports: TelemetryCollectorKeyPinPortsV1, listPhase: string,
) {
  const headers = new Map(
    (await ports.listEnvironments(environmentIds)).map((header) => [
      header.id,
      header,
    ]),
  );
  const selected = environmentIds.map((environmentId) =>
    headers.get(environmentId),
  );
  const readable = selected.flatMap(header => header && hasDeploymentArtifactContentV1(header) ? [header] : []);
  if (readable.length !== selected.length) throw unavailable(pinPhase(listPhase));
  const artifacts = await ports.readArtifacts(
    readable.map(header => header.contentArtifactId),
  );
  return readable.map((header, index) => ({
    header, content: readDeploymentEnvironmentArtifactV1(header, artifacts[index] ?? null),
  }));
}
