import { readLaunchValuesPresetIdV1 } from '@happier-dev/protocol/profiles/secretReferenceOverlayV1';
import { readSessionCreationCorrespondence } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import type { SpawnSessionOptions } from '@/session/shared/spawnSessionContract';

import type { DaemonSessionMarker } from '../sessionRegistry';
import type { TrackedSession } from '../types';
import type { ConnectedServiceMaterializedStateObservationBinding } from '../connectedServices/materialization/materializer';

/** Selects existing host custody only; discovery paths and metadata cannot issue a grant. */
export function readTrackedSessionMaterializedStateObservationBinding(
  trackedSessions: Iterable<TrackedSession>,
  sessionId: string,
): ConnectedServiceMaterializedStateObservationBinding | null {
  if (!sessionId.trim()) return null;
  let matched: TrackedSession | null = null;
  for (const tracked of trackedSessions) {
    if (tracked.happySessionId !== sessionId) continue;
    if (matched) return null;
    matched = tracked;
  }
  if (!matched || matched.reportMarkerCustody?.retiring
    || matched.spawnStartupReadinessFailure
    || matched.sessionWebhookTimedOutAtMs !== undefined
    || matched.agentRuntimeRunnerRestartDisposition
    || matched.ownerRemainderResult) return null;
  return matched.materializedStateObservationBinding ?? null;
}

export function resolveReattachedRunnerAgentInvocationContext(
  marker: Pick<
    DaemonSessionMarker,
    | 'startedBy'
    | 'cwd'
    | 'metadata'
    | 'agentRuntimeDaemonServiceAuthorityFilePath'
    | 'runnerManagedDependencyRetentionV1'
  >,
  spawnOptions?: Pick<SpawnSessionOptions, 'profileId' | 'secretReferenceOverlay'>,
): TrackedSession['runnerAgentInvocationContext'] {
  if (
    (marker.startedBy !== 'daemon' && !(marker.startedBy === 'terminal' && spawnOptions))
    || !marker.agentRuntimeDaemonServiceAuthorityFilePath
    || typeof marker.cwd !== 'string'
    || !marker.cwd.trim()
  ) return undefined;

  // The Session's own admitted start, which its runner reported, names the Preset of its Crew row.
  const admittedPreset = readSessionCreationCorrespondence(marker.metadata)?.recipe.admittedPresetSecretBindingsV1;
  const profileId = readLaunchValuesPresetIdV1({ profileId: spawnOptions?.profileId, admittedPreset });
  // The keys picked for this start; the marker's launch record leaves them out.
  const picked = (admittedPreset?.exactNames ?? []).flatMap(name => {
    const binding = admittedPreset?.bindings[name];
    return binding ? [[name, binding] as const] : [];
  });
  const secretReferenceOverlay = spawnOptions?.secretReferenceOverlay
    ?? (picked.length > 0 ? { v: 1 as const, bindings: Object.fromEntries(picked) } : undefined);
  return Object.freeze({
    cwd: marker.cwd,
    ...(profileId ? { profileId } : {}),
    ...(secretReferenceOverlay ? { secretReferenceOverlay } : {}),
    environment: Object.freeze({}),
    providerBindingActive: Boolean(
      marker.runnerManagedDependencyRetentionV1
        ?.adoptedManagedProviderAuthority,
    ),
  });
}

export function buildTrackedSessionFromMarker(params: Readonly<{
  marker: DaemonSessionMarker;
  startedByFallback: string;
  spawnOptions?: SpawnSessionOptions;
  vendorResumeId?: string;
  processCommandHash?: string;
  processStartTimeMs?: number;
  processCommand?: string;
  reattachedFromDiskMarker?: boolean;
}>): TrackedSession {
  const { marker } = params;
  const processCommandHash = params.processCommandHash ?? marker.processCommandHash;
  const processStartTimeMs = params.processStartTimeMs ?? marker.processStartTimeMs;
  const processCommand = params.processCommand ?? marker.processCommand;
  const runnerAgentInvocationContext =
    resolveReattachedRunnerAgentInvocationContext(marker, params.spawnOptions);

  return {
    startedBy: marker.startedBy ?? params.startedByFallback,
    ...(marker.sessionRunnerStartingMode !== undefined
      ? { sessionRunnerStartingMode: marker.sessionRunnerStartingMode } : {}),
    happySessionId: marker.happySessionId,
    ...(marker.linuxLaunchUnit ? { linuxLaunchUnit: marker.linuxLaunchUnit } : {}),
    ...(marker.requesterWorkAttributionV1
      ? { requesterWorkAttributionV1: marker.requesterWorkAttributionV1 } : {}),
    ...(marker.scopedSessionRequester ? { scopedSessionRequester: marker.scopedSessionRequester,
      followedApprovalProfile: marker.respawn?.approvalProfile } : {}),
    ...(marker.activeTurnId
      ? { reattachedInterruptedTurnId: marker.activeTurnId }
      : {}),
    ...(marker.agentSessionStartupInstructionsMarkerV1
      ? {
          agentSessionStartupInstructionsMarkerV1:
            marker.agentSessionStartupInstructionsMarkerV1,
        }
      : {}),
    happySessionMetadataFromLocalWebhook: marker.metadata,
    ...(params.spawnOptions ? { spawnOptions: {
      ...params.spawnOptions,
      ...(marker.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: marker.requesterWorkAttributionV1 } : {}),
    } } : {}),
    ...(params.vendorResumeId ? { vendorResumeId: params.vendorResumeId } : {}),
    ...(marker.controllerWorkspaceRelaySocketPath
      ? { controllerWorkspaceRelaySocketPath: marker.controllerWorkspaceRelaySocketPath } : {}),
    ...(marker.heldAgentsV1?.length ? { heldAgentsV1: marker.heldAgentsV1 } : {}),
    ...(marker.agentRuntimeDaemonServiceAuthorityFilePath
      ? {
          agentRuntimeDaemonServiceAuthorityFilePath:
            marker.agentRuntimeDaemonServiceAuthorityFilePath,
        }
      : {}),
    ...(runnerAgentInvocationContext
      ? { runnerAgentInvocationContext }
      : {}),
    ...(marker.runnerManagedDependencyRetentionV1
      ? {
          runnerManagedDependencyRetentionV1:
            marker.runnerManagedDependencyRetentionV1,
        }
      : {}),
    ...(marker.runnerAgentSourceCustodyV1
      ? {
          runnerAgentSourceCustodyV1:
            marker.runnerAgentSourceCustodyV1,
        }
      : {}),
    ...(marker.materializedStateObservationBinding
      ? { materializedStateObservationBinding: marker.materializedStateObservationBinding }
      : {}),
    ...(marker.commandSecretCustody ? { commandSecretCustody: marker.commandSecretCustody } : {}),
    ...(marker.agentRuntimeDaemonServiceActiveAdmission
      ? {
          agentRuntimeDaemonServiceAdmittedTurnId:
            marker.agentRuntimeDaemonServiceActiveAdmission
              .turnId,
          agentRuntimeDaemonServiceAdmittedInputId:
            marker.agentRuntimeDaemonServiceActiveAdmission
              .inputId,
          agentRuntimeDaemonServiceAdmittedUserMessageSeq:
            marker.agentRuntimeDaemonServiceActiveAdmission
              .userMessageSeq,
          agentRuntimeDaemonServiceAdmittedUserMessageSeqs: [
            ...marker.agentRuntimeDaemonServiceActiveAdmission
              .userMessageSeqs,
          ],
        }
      : {}),
    ...(marker.agentRuntimeDaemonServiceSessionOpenAttestation
      ? {
          agentRuntimeDaemonServiceSessionOpenAttestation:
            marker.agentRuntimeDaemonServiceSessionOpenAttestation,
        }
      : {}),
    trackingKey: marker.trackingKey,
    pid: marker.pid,
    ...(processCommandHash ? { processCommandHash } : {}),
    ...(processStartTimeMs !== undefined ? { processStartTimeMs } : {}),
    ...(processCommand ? { processCommand } : {}),
    ...(params.reattachedFromDiskMarker ? { reattachedFromDiskMarker: true } : {}),
  };
}
