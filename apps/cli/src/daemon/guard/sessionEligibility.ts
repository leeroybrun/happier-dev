import type { IdlePlanningDemand } from './guardPlanner';
import type { TrackedSession } from '../types';
import type { LiveWorkInventoryV1 } from '../lifecycle/managedActivity';
import { buildInactiveSessionResumeSpawnOptions, type BuildInactiveSessionResumeSpawnOptionsParams } from '../sessions/runtimeSnapshot/buildInactiveSessionResumeSpawnOptions';
import type { SessionDraftPresence } from '@/session/drafts/readSessionDraftPresence';
import type { SpawnSessionOptions } from '@/session/shared/spawnSessionContract';
import { readSessionDraftPresence } from '@/session/drafts/readSessionDraftPresence';
import { isCustodianTrackedSession, withTrackedSessionRpc } from '../sessionEncryption/withTrackedSessionRpc';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { createSessionLiveWorkProducer } from '../lifecycle/sessionLiveWorkProducer';
import { requestSessionInputLiveWork } from '@/agent/runtime/session/input/sessionProviderInputAdmissionRpc';
import { resolveSessionMetadataAgentIdentity } from '@happier-dev/agents/runtime/identity/resolveAgentIdFromSessionMetadata';
import { resolveVendorResumeIdFromSessionMetadata } from '@happier-dev/agents/session/controls/vendorResumePolicy';
import { isSessionResumeSupported } from '@/session/runtime/resumeSupport';
import { resolveConfiguredAcpBackendFromAccountSettings } from '@/agent/acp/catalog/configured/resolveBackend';
import { refreshActiveAcpCatalog } from '@/agent/acp/catalog/hydrateAcpCatalog';
import type { AcpCatalogSnapshotV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { getActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { resolveCurrentExternalSessionAgentRoutingId } from '@/api/session/external/linking/qualifiedLinkIdentityRegistry';
import { readSessionLiveWorkEligibility } from '@/agent/runtime/session/input/sessionLiveWorkEligibility';
import { readKnownPendingQueueState } from '@/api/session/pendingQueueState';

export type SessionEligibilityReason = Readonly<{
  kind: 'working' | 'waiting_for_you' | 'subagents_running' | 'unsent_draft' | 'draft_unknown'
    | 'not_resumable' | 'kill_protected' | 'activity_unknown';
  count?: number;
}>;
export type SessionEligibility = Readonly<
  | { eligible: true; settledAt: number; resumeOptions: SpawnSessionOptions; idleOnly?: true }
  | { eligible: false; reasons: readonly SessionEligibilityReason[] }
>;

/** Exact runner facts; aggregate Machine coverage belongs to Machine retention. */
export function readSessionActivityEligibility(tracked: TrackedSession, inventory: LiveWorkInventoryV1): Readonly<
  { eligible: true; settledAt: number } | { eligible: false; reasons: readonly SessionEligibilityReason[] }
> {
  return readSessionLiveWorkEligibility(inventory.items.filter(item => item.ownerRef === tracked));
}

// Aggregate unknown coverage may belong to another Session or Machine owner.
// Only this runner's four-category observation can replace the initial activity read.
function observedSessionActivity(items?: LiveWorkInventoryV1['items']): LiveWorkInventoryV1 | undefined {
  return items && (['session', 'input', 'agents', 'attention'] as const)
    .every(category => items.some(item => item.category === category))
    ? { items, coverage: items.some(item => item.state === 'unknown') ? 'unknown' : 'complete' }
    : undefined;
}

/** Idle planning may exclude a runner from activity alone, never admit one or explain it to a viewer. */
export function readIdleSessionExclusion(items: LiveWorkInventoryV1['items'] | undefined, demand: IdlePlanningDemand) {
  const observed = observedSessionActivity(items);
  if (!observed) return undefined;
  const activity = readSessionLiveWorkEligibility(observed.items);
  if (!activity.eligible) {
    // The full check uses this same runner observation. An unknown state already rules out a stop.
    if (observed.coverage === 'unknown') return activity;
    return activity.reasons.some(reason => reason.kind !== 'activity_unknown') ? activity : undefined;
  }
  // Draft and keep-running anchors can only move the stop later. Never defer a due or untrusted observation.
  const deferredUntil = activity.settledAt + demand.afterMs;
  const now = demand.now();
  if (activity.settledAt > now || !Number.isSafeInteger(deferredUntil) || deferredUntil <= now) return undefined;
  return { eligible: false, reasons: [], deferredUntil } as const;
}

export async function readCurrentSessionEligibility(input: Readonly<{
  access: Parameters<typeof withTrackedSessionRpc>[0];
  /** Initial exact-owner observation only; post-draft activity is always read again. */
  inventory?: LiveWorkInventoryV1;
}>): Promise<SessionEligibility> {
  const unavailable = { eligible: false, reasons: [{ kind: 'not_resumable' }] } as const;
  const { access } = input;
  const { tracked } = access;
  const observed = observedSessionActivity(input.inventory?.items.filter(item => item.ownerRef === tracked));
  try {
    if (!isCustodianTrackedSession(access)) {
      const { openGuestGuardSession } = await import('./scopedSessionAccess');
      const guest = await openGuestGuardSession(access);
      if (!guest) return unavailable;
      const { sessionId } = guest;
      const { readLocalSessionLiveWork } = await import('@/session/transport/rpc/localSessionRpcChannel');
      const readActivity = createSessionLiveWorkProducer({
        readSessions: () => access.isTrackedCurrent() ? [tracked] : [],
        readActivity: async () => await readLocalSessionLiveWork({
          sessionId, expectedHostPid: tracked.sessionRunnerPid ?? tracked.pid, signal: access.signal,
        }) ?? { session: 'unknown', input: 'unknown' },
      }).read;
      const inventory = observed ?? await readActivity();
      const activity = readSessionActivityEligibility(tracked, inventory);
      if (!activity.eligible) return activity;
      const { readTrackedSessionRecovery } = await import('../sessionRegistry');
      const recovery = await readTrackedSessionRecovery(tracked);
      if (!recovery) return unavailable;
      const session = await guest.readSession();
      if (!session || session.id !== sessionId || !access.isTrackedCurrent()) return unavailable;
      let conversationId: string | null | undefined = recovery.conversationId;
      if (!tracked.scopedSessionRequester?.start) {
        const credentials = access.requesterBootstrap?.credentials;
        if (!credentials || session.encryptionMode !== 'plain') return unavailable;
        const metadata = tryDecryptSessionOwnerMetadataView({ credentials, accountEncryptionMode: 'plain', rawSession: session });
        const { agentId } = resolveSessionMetadataAgentIdentity(metadata);
        conversationId = agentId ? resolveVendorResumeIdFromSessionMetadata(agentId, metadata) : null;
      }
      if (!conversationId) return unavailable;
      const pending = readKnownPendingQueueState(session);
      if (!pending) return { eligible: false, reasons: [{ kind: 'activity_unknown' }] };
      if (pending.pendingCount > 0) return { eligible: false, reasons: [{ kind: 'working' }] };
      const draft = await guest.readDraft();
      const { buildSpawnSessionOptionsFromRespawnDescriptorV1 } = await import('../processSupervision/sessionRunnerRespawnDescriptor');
      const result = await evaluateSessionEligibility({ tracked, inventory: await readActivity(), draft,
        resume: { sessionId, options: { ...buildSpawnSessionOptionsFromRespawnDescriptorV1(recovery.respawn),
          existingSessionId: sessionId, resume: conversationId } } });
      return result.eligible ? { ...result, idleOnly: true } : result;
    }
    return await withTrackedSessionRpc(input.access, async (callRpc, access) => {
      // This stop concerns one runner. Unavailable Sync/Service/other-Session
      // coverage cannot replace its own fresh input, subagent and attention facts.
      const activity = createSessionLiveWorkProducer({
        readSessions: () => input.access.isTrackedCurrent() ? [input.access.tracked] : [],
        readActivity: () => requestSessionInputLiveWork({ callRpc }),
      });
      const metadata = tryDecryptSessionOwnerMetadataView({ credentials: access.credentials,
        accountEncryptionMode: access.accountEncryptionMode, rawSession: access.rawSession });
      if (!metadata) return unavailable;
      // A fresh Session read is the Pending authority for a stop decision: the runner's
      // projection may not have received a `pending-changed` committed just before it.
      const serverPending = readKnownPendingQueueState(access.rawSession);
      if (serverPending && serverPending.pendingCount > 0) return { eligible: false, reasons: [{ kind: 'working' }] };
      const resume = { sessionId: access.sessionId, rawSession: access.rawSession, metadata,
        fallbackMachineId: input.access.machineId };
      const readAcpCatalogSnapshot = async () => {
        const operationContext = input.access.requesterBootstrap?.savedSecretOperationContext;
        const snapshot = operationContext?.readSnapshot() ?? getActiveAccountSettingsSnapshot();
        if (snapshot?.scopeKey !== resolveAccountSettingsScopeKey(access.credentials) || !await access.isCurrent()) {
          return { status: 'unavailable', reason: 'scope-retired' } as const;
        }
        return snapshot.acpCatalog?.status === 'ready' ? snapshot.acpCatalog : await refreshActiveAcpCatalog({
          credentials: access.credentials, signal: input.access.signal, operationContext,
        });
      };
      const preliminary = await evaluateSessionEligibility({ tracked: input.access.tracked,
        inventory: observed ?? await activity.read(), resume, draft: { status: 'absent' }, readAcpCatalogSnapshot });
      if (!preliminary.eligible) return preliminary;
      const draft = await readSessionDraftPresence({ sessionId: access.sessionId, signal: input.access.signal,
        requester: { token: access.credentials.token, serverHttpBaseUrl: access.serverHttpBaseUrl,
          isCurrent: access.isCurrent } });
      const inventory = await activity.read();
      return await evaluateSessionEligibility({ tracked: input.access.tracked, inventory, resume, draft, readAcpCatalogSnapshot });
    }) ?? unavailable;
  } catch { return { eligible: false, reasons: [{ kind: 'draft_unknown' }] }; }
}

/** The one automatic-stop predicate. Callers supply fresh inventory/draft facts, not idle guesses. */
export async function evaluateSessionEligibility(input: Readonly<{
  tracked: TrackedSession;
  inventory: LiveWorkInventoryV1;
  draft: SessionDraftPresence | Readonly<{ status: 'present' }>;
  resume: BuildInactiveSessionResumeSpawnOptionsParams | Readonly<{ sessionId: string; options: SpawnSessionOptions }>;
  readAcpCatalogSnapshot?(): Promise<AcpCatalogSnapshotV1>;
}>): Promise<SessionEligibility> {
  const { tracked, inventory, draft } = input;
  const reasons: SessionEligibilityReason[] = [];
  const add = (reason: SessionEligibilityReason) => { if (!reasons.some(existing => existing.kind === reason.kind)) reasons.push(reason); };
  const activity = readSessionActivityEligibility(tracked, inventory);
  const settledAt = activity.eligible ? activity.settledAt : undefined;
  if (inventory.coverage !== 'complete') add({ kind: 'activity_unknown' });
  if (!activity.eligible) for (const reason of activity.reasons) add(reason);
  if (tracked.reattachedFromDiskMarker) add({ kind: 'kill_protected' });
  if (tracked.stopRequestedAtMs !== undefined) add({ kind: 'working' });
  if (draft.status === 'present') add({ kind: 'unsent_draft' });
  else if (draft.status === 'unknown') add({ kind: 'draft_unknown' });
  let resumeOptions: SpawnSessionOptions | null = null;
  if (tracked.happySessionId === input.resume.sessionId && 'options' in input.resume) {
    resumeOptions = input.resume.options;
  } else if (tracked.happySessionId === input.resume.sessionId && 'metadata' in input.resume) {
    try {
      resumeOptions = buildInactiveSessionResumeSpawnOptions(input.resume);
      if (resumeOptions) {
        const definitionId = resumeOptions.agentTarget?.definitionId
          ?? (resumeOptions.backendTarget?.sourceKind === 'configured'
            ? resumeOptions.backendTarget.configuredBackendId ?? resumeOptions.backendTarget.backendId : null);
        const configuredBackend = definitionId ? resolveConfiguredAcpBackendFromAccountSettings({}, definitionId,
          await input.readAcpCatalogSnapshot?.()) : undefined;
        const agentId = definitionId
          ? await resolveCurrentExternalSessionAgentRoutingId(resumeOptions.agentTarget?.identity ?? CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1)
          : resolveSessionMetadataAgentIdentity(input.resume.metadata).agentId;
        const supported = await isSessionResumeSupported({
          agentId,
          ...(resumeOptions.runtimeDescriptorV1 ? { runtimeDescriptorV1: resumeOptions.runtimeDescriptorV1 } : {}),
          ...(definitionId ? { configuredBackend: configuredBackend ?? null } : {}),
        });
        if (!supported || !agentId || !resolveVendorResumeIdFromSessionMetadata(agentId, input.resume.metadata)) resumeOptions = null;
      }
    } catch { resumeOptions = null; /* Unproven recovery cannot authorize an automatic stop. */ }
  }
  if (resumeOptions === null) add({ kind: 'not_resumable' });
  if (reasons.length || settledAt === undefined || resumeOptions === null) return { eligible: false, reasons };
  return { eligible: true, settledAt: Math.max(settledAt, draft.status === 'absent' ? draft.updatedAt ?? 0 : 0), resumeOptions };
}
