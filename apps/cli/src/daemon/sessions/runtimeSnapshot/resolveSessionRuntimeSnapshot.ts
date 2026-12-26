import type { Metadata, PermissionMode } from '@/api/types';
import { isPermissionMode } from '@/api/types';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents/runtime/identity/resolveAgentIdFromSessionMetadata';
import { resolveModelSelectionIntentFromSessionMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { resolveVendorResumeIdFromSessionMetadata } from '@happier-dev/agents/session/controls/vendorResumePolicy';
import {
  resolvePermissionIntentFromMetadataSnapshot,
  resolveSessionModeOverrideFromMetadataSnapshot,
} from '@/agent/runtime/permissions/modeFromMetadata';
import type { SpawnSessionOptions, SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import {
  resolveSpawnLaunchProfileDefaults,
  type ResolveSpawnLaunchProfileDefaultsResult,
} from '@/daemon/spawn/resolveSpawnLaunchProfileDefaults';
import { omitLaunchScopedSpawnOptions } from '@/daemon/spawn/omitLaunchScopedSpawnOptions';
import { hasStoredSessionRolesV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import { SessionCapabilitySelectionV1Schema } from '@happier-dev/protocol/reach/sessionCapabilitySelectionV1';
import { readAppliedSessionCapabilitySelectionFromMetadataV1, readSessionCapabilitySelectionFromMetadataV1 } from '@happier-dev/protocol/reach/sessionCapabilityMetadataV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { readRuntimeDescriptorV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import { SessionCreationCorrespondenceV1ReadSchema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { projectSessionModelSelectionV2ToV1, sessionModelSelectionV2TeamBindingIntent, type SessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import type { ProviderBoundModelRef, ConnectedServiceMaterializationIdentityV1, SessionModelSelectionV2, ConnectedServiceBindingsV2, SessionCapabilitySelectionV1, SessionTeamCredentialBindingIntentV1 } from '@happier-dev/protocol';
import { resolveBackendTargetFromSessionMetadata } from '@/session/backendTargets/resolveBackendTargetFromSessionMetadata';
import type { CatalogAgentId } from '@/agent/catalog/ids';
import {
  readConnectedServiceMaterializationIdentityFromEnvironment,
  readConnectedServiceMaterializationIdentityFromMetadata,
  readConnectedServiceMaterializationIdentityFromSpawnOptions,
} from '@/daemon/connectedServices/materialization/identity';
import { readPersistedProviderResumeState } from '@/providers/lifecycle/readPersistedResumeSelection';
import { PortableRuntimeDescriptorV1Schema, readRuntimeDescriptorV1 } from '@happier-dev/protocol/sessions/metadata/runtimeDescriptorV1';
import { resolveLatestConnectedServiceBindings } from '@/daemon/connectedServices/connectedServiceRuntimeSnapshot';

export class SessionRuntimeDescriptorSelectionError extends Error {
  readonly code = 'session_runtime_descriptor_agent_mismatch';
  constructor() { super('session_runtime_descriptor_agent_mismatch'); }
}

/** Authored launch choices may change a driver, never Session/native identity. */
function resolveRuntimeDescriptorSelection(params: ResolveSessionRuntimeSnapshotParams): SessionRuntimeSnapshot['runtimeDescriptorV1'] {
  const persisted = readRuntimeDescriptorV1FromMetadata(params.persistedMetadata);
  const authored = PortableRuntimeDescriptorV1Schema.safeParse(readRuntimeDescriptorV1(params.incomingOptions.runtimeDescriptorV1));
  if (!authored.success) return persisted;
  const actualAgentId = persisted?.agentId ?? resolveAgentIdFromSessionMetadata(params.persistedMetadata);
  if (actualAgentId && actualAgentId !== authored.data.agentId) throw new SessionRuntimeDescriptorSelectionError();
  if (params.resolutionMode === 'retained_live_process') return persisted;
  return persisted ? { ...persisted, agent: { ...persisted.agent, ...authored.data.agent } } : authored.data;
}

type SnapshotValue<T> = Readonly<{ value: T; updatedAt: number }>;

type TeamResourceSessionModelSelection = SessionModelSelectionV2 & Readonly<{
  ref: Extract<SessionModelSelectionV2['ref'], { source: 'team_resource' }>;
}>;

export type SessionRuntimeSnapshot = Readonly<{
  sessionId: string | null;
  connectedServices: ConnectedServiceBindingsV2 | null;
  connectedServicesUpdatedAt: number | null;
  connectedServiceMaterializationIdentityV1: ConnectedServiceMaterializationIdentityV1 | null;
  capabilitySelection: SessionCapabilitySelectionV1 | null;
  runtimeDescriptorV1: SpawnSessionOptions['runtimeDescriptorV1'] | null;
  permissionMode: SnapshotValue<PermissionMode> | null;
  agentModeId: SnapshotValue<string> | null;
  modelSelection: SnapshotValue<ProviderBoundModelRef | null> | null;
  teamCredentialBindings: SpawnSessionOptions['teamCredentialBindings'] | null;
  teamModelSelection: TeamResourceSessionModelSelection | null;
  vendorResumeId: Readonly<{ value: string; updatedAt: number | null }> | null;
}>;

export type ResolveSessionRuntimeSnapshotParams = Readonly<{
  incomingOptions: SpawnSessionOptions;
  persistedMetadata?: Record<string, unknown> | null;
  /** Current Home-accepted slot, read with this exact Session's attach snapshot. */
  acceptedTeamCredentialBinding?: SessionTeamCredentialBindingIntentV1 | null;
  trackedSpawnOptions?: SpawnSessionOptions | null;
  /** Canonical tracked intent includes clears, unlike launch-only model refs. */
  trackedModelSelection?: SessionRuntimeSnapshot['modelSelection'];
  persistedVendorResumeId?: string | null;
  trackedVendorResumeId?: string | null;
  /**
   * A retained live process already has one active model/binding envelope. Its
   * persisted model intent is for the next launch and must not rewrite the
   * identity of the process being adopted.
   */
  resolutionMode?: 'ordinary' | 'retained_live_process';
}>;

export type ResolveSessionRuntimeSnapshotResult = Readonly<{
  snapshot: SessionRuntimeSnapshot;
  spawnOptions: SpawnSessionOptions;
  retainedProfileId?: string;
}>;

type CandidateSource = 'persisted' | 'tracked' | 'incoming';
type TimestampedCandidate<T> = SnapshotValue<T> & Readonly<{ source: CandidateSource }>;

const SOURCE_PRIORITY: Record<CandidateSource, number> = {
  persisted: 1,
  tracked: 2,
  incoming: 3,
};

function normalizeNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function normalizeFiniteTimestamp(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

function readSessionId(options: SpawnSessionOptions): string | null {
  return normalizeNonEmptyString(options.existingSessionId) ?? normalizeNonEmptyString(options.sessionId);
}

function readAgentIdFromOptions(options: SpawnSessionOptions | null | undefined): CatalogAgentId | null {
  const descriptorAgentId = readRuntimeDescriptorV1FromMetadata({
    runtimeDescriptorV1: options?.runtimeDescriptorV1,
  })?.agentId;
  if (descriptorAgentId) return descriptorAgentId;
  const target = options?.backendTarget && typeof options.backendTarget === 'object'
    ? options.backendTarget as Record<string, unknown>
    : null;
  const rawAgentId =
    target?.kind === 'backend'
      ? target.backendId
      : target?.kind === 'builtInAgent'
        ? target.agentId
        : null;
  const agentId = typeof rawAgentId === 'string' ? rawAgentId.trim() : '';
  return agentId || null;
}

function parseCapabilitySelection(value: unknown): SessionCapabilitySelectionV1 | null {
  if (value === undefined || value === null) return null;
  const parsed = SessionCapabilitySelectionV1Schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function chooseTimestamped<T>(
  candidates: ReadonlyArray<TimestampedCandidate<T> | null>,
): SnapshotValue<T> | null {
  const valid = candidates.filter((candidate): candidate is TimestampedCandidate<T> => candidate !== null);
  if (valid.length < 1) return null;

  const chosen = [...valid].sort((left, right) => {
    const timestampDelta = right.updatedAt - left.updatedAt;
    if (timestampDelta !== 0) return timestampDelta;
    return SOURCE_PRIORITY[right.source] - SOURCE_PRIORITY[left.source];
  })[0];
  return { value: chosen.value, updatedAt: chosen.updatedAt };
}

type SessionPermissionOptions = Pick<SpawnSessionOptions, 'permissionMode' | 'permissionModeUpdatedAt'>;

function readPermissionFromOptions(
  options: SessionPermissionOptions | null | undefined,
  source: CandidateSource,
): TimestampedCandidate<PermissionMode> | null {
  const value = normalizeNonEmptyString(options?.permissionMode);
  const updatedAt = normalizeFiniteTimestamp(options?.permissionModeUpdatedAt);
  if (!value || updatedAt === null || !isPermissionMode(value)) return null;
  return { source, value, updatedAt };
}

function readPermissionFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
): TimestampedCandidate<PermissionMode> | null {
  const resolved = resolvePermissionIntentFromMetadataSnapshot({ metadata: metadata as Metadata | null | undefined });
  return resolved ? { source: 'persisted', value: resolved.intent, updatedAt: resolved.updatedAt } : null;
}

export function resolveSessionRuntimePermission(params: Readonly<{
  persistedMetadata?: Record<string, unknown> | null;
  incomingOptions?: SessionPermissionOptions;
  trackedSpawnOptions?: SessionPermissionOptions | null;
}>): SessionRuntimeSnapshot['permissionMode'] {
  return chooseTimestamped([
    readPermissionFromMetadata(params.persistedMetadata),
    readPermissionFromOptions(params.trackedSpawnOptions, 'tracked'),
    readPermissionFromOptions(params.incomingOptions, 'incoming'),
  ]);
}

function readStringControlFromOptions(
  options: SpawnSessionOptions | null | undefined,
  valueKey: 'agentModeId',
  updatedAtKey: 'agentModeUpdatedAt',
  source: CandidateSource,
): TimestampedCandidate<string> | null {
  const value = normalizeNonEmptyString(options?.[valueKey]);
  const updatedAt = normalizeFiniteTimestamp(options?.[updatedAtKey]);
  return value && updatedAt !== null ? { source, value, updatedAt } : null;
}

function readDirectStringControlFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
  valueKey: 'agentModeId',
  updatedAtKey: 'agentModeUpdatedAt',
): TimestampedCandidate<string> | null {
  const value = normalizeNonEmptyString(metadata?.[valueKey]);
  const updatedAt = normalizeFiniteTimestamp(metadata?.[updatedAtKey]);
  return value && updatedAt !== null ? { source: 'persisted', value, updatedAt } : null;
}

function readAgentModeFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
): TimestampedCandidate<string> | null {
  const direct = readDirectStringControlFromMetadata(metadata, 'agentModeId', 'agentModeUpdatedAt');
  const resolved = resolveSessionModeOverrideFromMetadataSnapshot({ metadata: metadata as Metadata | null | undefined });
  const fromOverride = resolved && resolved.modeId
    ? { source: 'persisted' as const, value: resolved.modeId, updatedAt: resolved.updatedAt }
    : null;
  const chosen = chooseTimestamped([direct, fromOverride]);
  return chosen ? { source: 'persisted', ...chosen } : null;
}

function readModelFromOptions(
  options: SpawnSessionOptions | null | undefined,
  source: CandidateSource,
): TimestampedCandidate<SessionModelSelection | null> | null {
  return options?.modelSelection
    ? { source, value: options.modelSelection, updatedAt: options.modelSelection.updatedAt }
    : null;
}

function resolveModelTargetKey(params: ResolveSessionRuntimeSnapshotParams): string | null {
  const target = params.incomingOptions.agentTarget
    ?? params.trackedSpawnOptions?.agentTarget
    ?? params.incomingOptions.backendTarget
    ?? params.trackedSpawnOptions?.backendTarget
    ?? resolveBackendTargetFromSessionMetadata(params.persistedMetadata);
  return target ? buildBackendTargetKeyV2(target) : null;
}

function readModelFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
  agentTargetKey: string | null,
  selection: SessionModelSelection | null,
): TimestampedCandidate<SessionModelSelection | null> | null {
  if (selection?.v === 2) return { source: 'persisted', value: selection, updatedAt: selection.updatedAt };
  if (!agentTargetKey) return null;
  const resolved = resolveModelSelectionIntentFromSessionMetadata(metadata, agentTargetKey);
  return resolved
    ? { source: 'persisted', value: resolved.selection
      ? { v: 1, ref: resolved.selection, updatedAt: resolved.updatedAt } : null, updatedAt: resolved.updatedAt }
    : null;
}

// A resume id is the Agent's own opaque session identity. This owner decides
// presence and hands the bytes back exactly; it never re-canonicalizes them.
function chooseExplicitVendorResumeId(params: ResolveSessionRuntimeSnapshotParams): string | null {
  return readNonBlankOpaqueIdentifier(params.incomingOptions.resume)
    ?? readNonBlankOpaqueIdentifier(params.trackedSpawnOptions?.resume);
}

function chooseVendorResumeId(
  params: ResolveSessionRuntimeSnapshotParams,
  explicitResumeId: string | null,
): SessionRuntimeSnapshot['vendorResumeId'] {
  const metadata = params.persistedMetadata ?? null;
  const agentId =
    readAgentIdFromOptions(params.incomingOptions)
    ?? readAgentIdFromOptions(params.trackedSpawnOptions)
    ?? resolveAgentIdFromSessionMetadata(metadata);
  const metadataVendorResumeId = agentId
    ? resolveVendorResumeIdFromSessionMetadata(agentId, metadata)
    : null;
  if (explicitResumeId) return { value: explicitResumeId, updatedAt: null };

  // The persisted current view wins over a tracked runtime observation for every
  // Agent alike. A Claude-only divergence gate used to refuse the resume outright
  // here, on the strength of a continuity proof that no longer exists (`AM-24`);
  // there is nothing left for it to decide, and one rule for every Agent is what
  // keeps this from being a second resume decision-maker.
  const observedVendorResumeId =
    metadataVendorResumeId
    ?? readNonBlankOpaqueIdentifier(params.persistedVendorResumeId)
    ?? readNonBlankOpaqueIdentifier(params.trackedVendorResumeId);
  return observedVendorResumeId
    ? { value: observedVendorResumeId, updatedAt: null }
    : null;
}

function chooseConnectedServiceMaterializationIdentity(
  params: ResolveSessionRuntimeSnapshotParams,
): ConnectedServiceMaterializationIdentityV1 | null {
  return readConnectedServiceMaterializationIdentityFromMetadata(params.persistedMetadata)
    ?? readConnectedServiceMaterializationIdentityFromSpawnOptions(params.trackedSpawnOptions)
    ?? readConnectedServiceMaterializationIdentityFromEnvironment(params.trackedSpawnOptions?.environmentVariables)
    ?? readConnectedServiceMaterializationIdentityFromSpawnOptions(params.incomingOptions)
    ?? readConnectedServiceMaterializationIdentityFromEnvironment(params.incomingOptions.environmentVariables);
}

function applySnapshotToSpawnOptions(
  options: SpawnSessionOptions,
  snapshot: SessionRuntimeSnapshot,
  modelSelection: SessionModelSelection | null | undefined,
  explicitResumeId: string | null,
  retainedLiveRuntimeOptions?: SpawnSessionOptions | null,
): SpawnSessionOptions {
  // The snapshot's spawn options are the DURABLE respawn/resume identity (persisted as tracked
  // spawn options and replayed by crash/auth respawns). One-shot delivery fields from a single
  // resume RPC must not survive into it: a stale `initialTranscriptAfterSeq` makes every later
  // respawn replay already-processed user messages through the explicit startup catch-up.
  // That includes a Resume's admission hook, which closes over its own temporary requester
  // context: kept here, every later respawn re-ran it against the retired context and was refused.
  const { executionAuthorization: _executionAuthorization, ...durableOptions } = omitLaunchScopedSpawnOptions(options);
  const next: SpawnSessionOptions = { ...durableOptions };

  if (snapshot.connectedServices) {
    next.connectedServices = snapshot.connectedServices;
    if (snapshot.connectedServicesUpdatedAt !== null) {
      next.connectedServicesUpdatedAt = snapshot.connectedServicesUpdatedAt;
    }
  }

  if (snapshot.connectedServiceMaterializationIdentityV1) {
    next.connectedServiceMaterializationIdentityV1 = snapshot.connectedServiceMaterializationIdentityV1;
  }

  if (snapshot.capabilitySelection) {
    next.capabilitySelection = snapshot.capabilitySelection;
  }

  if (snapshot.runtimeDescriptorV1) {
    next.runtimeDescriptorV1 = snapshot.runtimeDescriptorV1;
  }

  if (snapshot.permissionMode) {
    next.permissionMode = snapshot.permissionMode.value;
    next.permissionModeUpdatedAt = snapshot.permissionMode.updatedAt;
  }

  if (snapshot.agentModeId) {
    next.agentModeId = snapshot.agentModeId.value;
    next.agentModeUpdatedAt = snapshot.agentModeId.updatedAt;
  }

  if (snapshot.modelSelection) {
    if (modelSelection) {
      next.modelSelection = modelSelection;
    } else {
      delete next.modelSelection;
    }
  }
  if (snapshot.teamCredentialBindings) {
    next.teamCredentialBindings = snapshot.teamCredentialBindings;
  } else {
    delete next.teamCredentialBindings;
  }

  if (retainedLiveRuntimeOptions) {
    next.directory = retainedLiveRuntimeOptions.directory;
    next.approvedNewDirectoryCreation = retainedLiveRuntimeOptions.approvedNewDirectoryCreation;
    if (retainedLiveRuntimeOptions.modelSelection) {
      next.modelSelection = retainedLiveRuntimeOptions.modelSelection;
    } else {
      delete next.modelSelection;
    }
    if (retainedLiveRuntimeOptions.providerBindingMetadataV1) {
      next.providerBindingMetadataV1 =
        retainedLiveRuntimeOptions.providerBindingMetadataV1;
    } else {
      delete next.providerBindingMetadataV1;
    }
  }

  // Observed provider identity remains snapshot evidence. Only a host-authored Resume may enter
  // durable tracked options; otherwise a later refresh could mistake derived evidence for intent.
  if (explicitResumeId) {
    next.resume = explicitResumeId;
  } else {
    delete next.resume;
  }

  return next;
}

export function resolveSessionRuntimeSnapshot(
  params: ResolveSessionRuntimeSnapshotParams,
): ResolveSessionRuntimeSnapshotResult {
  // Persisted Provider selection and binding are one continuity envelope. Validate
  // that envelope before any source arbitration so malformed/orphan state cannot
  // be reinterpreted as native by takeover, respawn, or inactive replay callers.
  const persistedProvider = readPersistedProviderResumeState(params.persistedMetadata ?? null);

  const connectedServices = resolveLatestConnectedServiceBindings(
    params.incomingOptions, params.trackedSpawnOptions, params.persistedMetadata,
  );

  const modelTargetKey = resolveModelTargetKey(params);
  const explicitResumeId = chooseExplicitVendorResumeId(params);
  const retainedLiveRuntimeOptions = params.resolutionMode === 'retained_live_process'
    ? params.trackedSpawnOptions ?? params.incomingOptions
    : null;
  const retainedLiveRuntimeSource = retainedLiveRuntimeOptions
    ? params.trackedSpawnOptions
      ? 'tracked'
      : 'incoming'
    : null;
  // Arbitrate the complete source envelope once; its native tuple and Team
  // binding must describe the same winning selection, including incoming V2.
  const selectedModel = retainedLiveRuntimeOptions
    ? readModelFromOptions(retainedLiveRuntimeOptions, retainedLiveRuntimeSource!)
    : chooseTimestamped([
      readModelFromMetadata(params.persistedMetadata, modelTargetKey, persistedProvider.selection),
      params.trackedModelSelection
        ? { source: 'tracked', updatedAt: params.trackedModelSelection.updatedAt,
          value: params.trackedModelSelection.value ? { v: 1 as const,
            ref: params.trackedModelSelection.value, updatedAt: params.trackedModelSelection.updatedAt } : null }
        : readModelFromOptions(params.trackedSpawnOptions, 'tracked'),
      readModelFromOptions(params.incomingOptions, 'incoming'),
    ]);
  const selection = selectedModel?.value;
  const teamModelSelection: TeamResourceSessionModelSelection | null = selection?.v === 2 && selection.ref.source === 'team_resource'
    ? { v: 2, updatedAt: selection.updatedAt, ref: selection.ref } : null;
  const nativeSelection = selection?.v === 2 ? projectSessionModelSelectionV2ToV1(selection) : selection;
  const modelSelection = selectedModel ? { ...selectedModel,
    value: teamModelSelection ? { agentTargetKey: teamModelSelection.ref.agentTargetKey, providerConnectionId: null,
      modelId: teamModelSelection.ref.modelId } : nativeSelection?.ref ?? null } : null;
  const snapshot: SessionRuntimeSnapshot = {
    sessionId: readSessionId(params.incomingOptions),
    connectedServices: connectedServices?.connectedServices ?? null,
    connectedServicesUpdatedAt: connectedServices?.connectedServicesUpdatedAt ?? null,
    connectedServiceMaterializationIdentityV1: chooseConnectedServiceMaterializationIdentity(params),
    capabilitySelection:
      (params.persistedMetadata && (params.persistedMetadata.mcpSelectionV1 !== undefined || params.persistedMetadata.skillSelectionV1 !== undefined)
        ? (retainedLiveRuntimeOptions ? readAppliedSessionCapabilitySelectionFromMetadataV1 : readSessionCapabilitySelectionFromMetadataV1)(params.persistedMetadata)
        : null)
      ?? parseCapabilitySelection(params.incomingOptions.capabilitySelection)
      ?? parseCapabilitySelection(params.trackedSpawnOptions?.capabilitySelection),
    runtimeDescriptorV1: resolveRuntimeDescriptorSelection(params),
    permissionMode: resolveSessionRuntimePermission(params),
    agentModeId: chooseTimestamped([
      readAgentModeFromMetadata(params.persistedMetadata),
      readStringControlFromOptions(params.trackedSpawnOptions, 'agentModeId', 'agentModeUpdatedAt', 'tracked'),
      readStringControlFromOptions(params.incomingOptions, 'agentModeId', 'agentModeUpdatedAt', 'incoming'),
    ]),
    modelSelection,
    teamCredentialBindings: (() => {
      if (retainedLiveRuntimeOptions) return retainedLiveRuntimeOptions.teamCredentialBindings ?? null;
      if (!teamModelSelection) {
        // The native attach consumer already uses this accepted Home witness.
        // V1's null Account Provider connection must not erase its Team route.
        const accepted = params.acceptedTeamCredentialBinding;
        if (selection?.v === 2 || params.persistedMetadata?.modelSelectionIntentV2 !== undefined) return null;
        return accepted?.slot.kind === 'provider_model' && accepted.resourceId !== null ? [accepted] : null;
      }
      // Protocol owns how a V2 Team selection becomes a launch binding intent,
      // including its route and Team identity; this owner only decides when.
      const intent = sessionModelSelectionV2TeamBindingIntent(teamModelSelection);
      return intent.resourceId === null ? null : [intent];
    })(),
    teamModelSelection,
    vendorResumeId: chooseVendorResumeId(params, explicitResumeId),
  };

  const spawnOptions = applySnapshotToSpawnOptions(
    params.incomingOptions,
    snapshot,
    selection,
    explicitResumeId,
    retainedLiveRuntimeOptions,
  );
  const sessionId = readSessionId(params.incomingOptions);
  // The Session owner retains the original recipe across resumed invocations.
  const persistedCorrespondence = sessionId !== null || params.resolutionMode === 'retained_live_process'
    ? SessionCreationCorrespondenceV1ReadSchema.safeParse(params.persistedMetadata?.sessionCreationCorrespondenceV1)
    : undefined;
  if (persistedCorrespondence?.success) {
    spawnOptions.sessionCreationCorrespondence = persistedCorrespondence.data;
  } else if (params.incomingOptions.existingSessionId) {
    delete spawnOptions.sessionCreationCorrespondence;
  }
  const retainedRecipe = persistedCorrespondence?.success ? persistedCorrespondence.data.recipe : undefined;
  const retainedProfileId = typeof params.persistedMetadata?.profileId === 'string' ? params.persistedMetadata.profileId : undefined;
  const profileId = retainedLiveRuntimeOptions?.profileId ?? (retainedRecipe
    ? retainedRecipe.profileId
    : params.incomingOptions.profileId ?? retainedProfileId ?? params.trackedSpawnOptions?.profileId);
  spawnOptions.profileId = profileId ?? undefined;
  const secretReferenceOverlay = params.incomingOptions.secretReferenceOverlay
    ?? params.trackedSpawnOptions?.secretReferenceOverlay
    ?? retainedRecipe?.secretReferenceOverlay;
  if (secretReferenceOverlay) spawnOptions.secretReferenceOverlay = secretReferenceOverlay;
  // Only the tracked launch of this exact Session can supply missing facts.
  // Server metadata is never a producer of admitted requester attribution.
  if (!spawnOptions.requesterWorkAttributionV1 && sessionId
    && params.trackedSpawnOptions?.requesterWorkAttributionV1
    && readSessionId(params.trackedSpawnOptions) === sessionId) {
    spawnOptions.requesterWorkAttributionV1 = params.trackedSpawnOptions.requesterWorkAttributionV1;
  }
  const directoryKind = params.incomingOptions.freshSessionCreation === true && params.incomingOptions.directoryKind === 'managed'
    ? 'managed'
    : params.persistedMetadata
      ? readSessionDirectoryKind(params.persistedMetadata)
      : params.trackedSpawnOptions?.directoryKind ?? spawnOptions.directoryKind;
  if (directoryKind) spawnOptions.directoryKind = directoryKind;
  if (directoryKind === 'managed') spawnOptions.approvedNewDirectoryCreation = false;

  return {
    snapshot,
    spawnOptions,
    ...(!retainedLiveRuntimeOptions && !retainedRecipe && retainedProfileId && profileId === retainedProfileId ? { retainedProfileId } : {}),
  };
}

type PresetLaunchInputs = Parameters<typeof resolveSpawnLaunchProfileDefaults>[0];
type RetainedPresetFacts = Pick<PresetLaunchInputs, 'rawSettings' | 'profileCatalog' | 'artifactsById' | 'profilesSnapshot' | 'readRole'>;
export type ReadRetainedPreset = (profileId: string) => Promise<
  | { ok: true; facts: RetainedPresetFacts }
  | { ok: false; result: SpawnSessionResult }
>;
export type RetainedPresetLaunch = Extract<ResolveSpawnLaunchProfileDefaultsResult, { ok: true }>;

export async function resolveColdSessionRuntimeSnapshot(params: ResolveSessionRuntimeSnapshotParams & Readonly<{
  effectiveBackendTarget: PresetLaunchInputs['effectiveBackendTarget'];
  effectiveAgentTarget?: PresetLaunchInputs['effectiveAgentTarget'];
  readRetainedPreset?: ReadRetainedPreset;
}>): Promise<
  | { ok: true; options: SpawnSessionOptions; retainedPresetLaunch?: RetainedPresetLaunch }
  | { ok: false; result: SpawnSessionResult }
> {
  const { snapshot, spawnOptions, retainedProfileId } = resolveSessionRuntimeSnapshot(params);
  if (!retainedProfileId || !params.readRetainedPreset || params.incomingOptions.adoptSessionHolder) {
    return { ok: true, options: spawnOptions };
  }
  const opened = await params.readRetainedPreset(retainedProfileId);
  if (!opened.ok) return opened;
  const launch = await resolveSpawnLaunchProfileDefaults({
    ...opened.facts,
    options: spawnOptions,
    effectiveBackendTarget: params.effectiveBackendTarget,
    effectiveAgentTarget: params.effectiveAgentTarget,
    retainedModelCleared: snapshot.modelSelection?.value === null,
    hasStoredSessionRole: hasStoredSessionRolesV1(params.persistedMetadata),
  });
  return launch.ok ? { ok: true, options: launch.options, retainedPresetLaunch: launch } : launch;
}
