import { EMPTY_STORAGE_SCOPE } from '@/sync/domains/state/storageSubscriptions';
import { readSessionArchivePending, readSessionArchiveOperationsForServers, projectSessionArchiveRow, projectSessionArchiveRowsByServerId } from '../domains/session/listing/sessionArchiveState';
import { projectSessionOpenApprovalRow, projectSessionOpenApprovalRowsByServerId, readSessionOpenApproval, readSessionOpenApprovals, readSessionsWithHeldReview, type SessionOpenApproval } from '../domains/session/listing/sessionOpenApprovalRows';
import { actionOperationStore } from '../domains/actionOperations/actionOperationStore';
import { resolveSessionRpcAvailabilityState } from '../domains/session/sessionRpcAvailability';
import React from 'react';
import { useStoreWithEqualityFn } from 'zustand/traditional';
import { retainAutomationCatalogDemand, retainAutomationRunHistoryDemand } from '../domains/automations/automationReadDemand';
import { readDeferredWorkflowRunIds, retainWorkflowRunReadDemand } from '../domains/workflows/workflowRunReadDemand';
import { areServerAccountScopesEqual } from '../domains/scope/serverAccountScope';
import { readMachineField, type MachineFieldContent } from './machineFieldRead';
import { subscribeMachineField, subscribeMachineFields, subscribeServerScopedMachineRecords, type ServerScopedMachineRecordTarget } from './machineFieldSubscription';
import { useSetting, useLocalSetting } from './settingsReadHooks';
import { projectAtmospherePreviewKey, settingsPreviewScopeMatches, useSettingsPreviewStore } from './settingsPreview';
export {
  useSettings,
  useSettingsSelector,
  useSettingsVersion,
  useSettingsReady,
  useSetting,
  useLocalSettings,
  useLocalSetting,
} from './settingsReadHooks';
import { useHomeAiLaunchProfiles } from './useAiLaunchProfiles';
export { useSelectedThemeProfiles, useThemeProfileReferenceSelection } from './useThemeProfiles';
import { useServerProfilesGeneration } from '@/hooks/server/useServerProfilesGeneration';
import { usePreferredLanguage } from '@/text/usePreferredLanguage';
import { sync, retainArtifactBodies } from '@/sync/sync';
import type { AccountInventory } from '@/sync/syncEngine';
import type { PeripheralFeed } from '@/sync/engine/viewDemandSync';
import { log } from '@/log';
import type { AuthoringMemory } from './domains/authoringMemory';
import { PROFILE_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/profiles/profileActionsV1';
import { parseSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { readSavedSecretCatalog } from '@/sync/api/account/apiSavedSecretCatalog';
import type { SessionMessagesTailBoundary } from '@/sync/runtime/sessionMessagesTailDiscontinuity';
import { isPendingMessageForRecipient } from '@/sync/domains/pending/pendingMessageRecipient';
import { readLatestLocalOutboundPendingUserMessageAt } from '@/sync/domains/messages/outgoingUserMessageActivity';
import { countNextTurnHostInputs } from '@/sync/domains/session/input/hostAuthoredInput';
import {
  readPendingRequestSummaryFromSession,
  readStoredTranscriptRequestStatesCache,
} from '@/sync/domains/session/pending/listPendingSessionRequests';
import { useShallow } from 'zustand/react/shallow';
import { selectReviewFollowUps, type ReviewFollowUpEntry } from './reviewFollowUps';
import { ALWAYS_ACTIVE, useActiveGatedExternalStore, type ActiveSignal } from '@/utils/react/activeGatedExternalStore';
import type { ReturnedAnswerEntry } from './sessionReturnedAnswers';
import { EMPTY_SESSION_USER_MESSAGE_HISTORY, EMPTY_USER_MESSAGE_HISTORY, type SessionUserMessageHistory } from './sessionUserMessageHistory';
import { hasExecutionRunSignals } from '../domains/session/participants/deriveExecutionRunPollingRefreshKey';
import { shallow } from 'zustand/shallow';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import type { MachinePoolViewV1 } from '@happier-dev/protocol/machines/pools/v1';
import type { PrimaryTurnStatusV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readSessionMetadataLayoutVersion } from '@/sync/engine/sessions/parsePlainSessionPayload';
import { readSessionListRenderableOwnerMetadataView, readSessionListRenderableSharedMetadata } from '@/sync/domains/session/listing/sessionListRenderableSessionProjection';
import {
  readExactWorkflowRun,
  resolveAutomationRunProjections,
  resolveWorkflowRunRows,
  workflowRunStoreKey,
  type WorkflowRunListRow,
  type WorkflowRunRow,
} from '@/sync/store/domains/workflowRuns';
import { isSessionRetiredForServer, resolveSessionListMachineDisplaysForServer } from '@/sync/store/domains/sessions';
import { buildSessionListIndexWithServerScope } from './sessionListIndex/buildSessionListIndexWithServerScope';
import { resolveHomeListDisplayLabel } from '@/components/settings/server/homeDisplayName';
import { normalizeSessionAddress, sessionAddressKey, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import {
  listSessionAddressesForSessionIdFromLocalState,
  resolveSessionAddressFromLocalState,
} from '@/sync/domains/session/resolveSessionAddressFromLocalState';

import type {
  AutomationDefinition,
  AutomationDefinitionRun,
} from '../domains/automations/automationTypes';
import type {
  DiscardedPendingMessage,
  ScmStatus,
  ScmWorkingSnapshot,
  Machine,
  PendingMessage,
  Session,
} from '../domains/state/storageTypes';
import type { DecryptedArtifact } from '../domains/artifacts/artifactTypes';
import { isArtifactInventoryReady, type ArtifactInventorySelection } from '../domains/artifacts/artifactInventory';
import type { ArtifactInventoryView } from '../domains/artifacts/artifactInventory';
import { listInboxArtifactBodyHydrationRequests } from '../domains/artifacts/inboxArtifacts';
import type { DiscussionApprovalAttentionFact } from '@/activity/attention/buildDiscussionListAttention';
import {
  collectOpenApprovalSessionReferenceFacts,
  listComposerApprovalArtifactsForSession,
  listOpenApprovalArtifactsForSession,
  listApprovalArtifactIdsNeedingHydrationForSession,
  listOpenApprovalInboxArtifactHydrationRequests,
  listDiscussionRequesterApprovals,
  listTranscriptApprovalArtifactsForSession,
  type ApprovalSettledPresentation,
  type DiscussionRequesterApproval,
  type OpenApprovalAttentionArtifactForSession,
  type OpenApprovalArtifactForSession,
  type OpenApprovalSessionReference,
} from '../domains/artifacts/approvalArtifacts';
import { useApprovalsDecidingHere } from '../domains/artifacts/approvalsDecidingHere';
import { countEnabledAutomationDefinitionsLinkedToSession } from '../domains/automations/automationSessionLink';
import type { LocalSettings } from '../domains/settings/localSettings';
import type { SessionMobileSurface } from '@/components/workspaceCockpit/session/sessionCockpitState';
import type { ProjectRememberedSelectionId } from '@/components/workspaceCockpit/project/projectCockpitState';
import { sessionLastMobileSurfaceState, projectLastMobileSurfaceState } from '../domains/state/navigationUiState';
import { usePersistentUiStateValue } from '../domains/state/persistentUiState';
import {
    readSessionMobileSurfaceWithPredecessor,
    resolveProjectMobileSurfaceStorageKey,
    resolveSessionMobileSurfacePersistenceKeys,
    type SessionMobileSurfacePersistenceKeys,
} from '../domains/settings/mobileSurfacePersistence';
import type { AgentTextMessage, Message } from "@happier-dev/session-core/messages";
import { findLatestUserTextMessage, isFollowedByUserTextMessage } from '../domains/messages/latestUserTextMessage';
import { messageAttentionImpact } from "@happier-dev/session-core/messages";
import { projectSidechainMessages } from "@happier-dev/session-core/reducer";
import type {
  Settings,
  SettingsWriteDelta,
  WritableSettingsKey,
} from '../domains/settings/settings';
import { projectCurrentSecretBindingsByProfileId, type CurrentSecretBindingsByProfileId } from '../domains/settings/secretBindings';
import {
  areSessionListRenderablesEqual,
  deriveSessionListRenderableHasUnreadMessagesFromSession,
  isSessionListRenderableWarmCacheProgressOnlyChange,
  resolveSessionListReadableSeq,
  summarizeSessionListReadableActivityFromMessageRecords,
  type SessionListRenderableSession,
} from '../domains/session/listing/sessionListRenderable';
import {
  buildSessionListHomeObservations,
  type SessionListHomeObservationByServerId,
} from '../domains/session/listing/sessionListHomeObservation';
import type { SessionListQueryHomeState } from '../domains/session/listing/sessionListQueryController';
import type { SessionListIndexItem } from '../domains/sessionList/sessionListIndex';
import { deriveSessionListMeaningfulActivityAt } from '../domains/session/listing/deriveSessionListActivity';
import { getPermissionsInUiWhileLocal } from '../domains/state/agentStateCapabilities';
import { getSessionLocalControlState, type SessionLocalControlState } from '../domains/session/control/sessionLocalControl';
import { readExternalSessionLink } from '../domains/session/external/readExternalSessionLink';
import { resolveSessionMachineId } from '../domains/session/external/resolveSessionMachineId';
import type { SessionForkSupportSource } from '../domains/sessionFork/forkUiSupport';
import { agentTextLooksLikeExecutionRunSignal, shouldIncludeSubagentSourceMessage } from '../domains/session/subagents/subagentSourceMessageDetection';
import { reconcileSubagentSourceMessageProjection, type SubagentSourceMessageProjection } from './subagentSourceMessageProjection';
import type { ReviewCommentDraft } from '../domains/input/reviewComments/reviewCommentTypes';
import type { UserProfile } from '../domains/social/friendTypes';
import { buildSessionMessageRouteId, resolveSessionMessageRouteId } from "@happier-dev/session-core/messages";
import {
  buildMessageLegacySignature,
  buildMessageRefsSelectionKey,
  createMessagesByRefsSelector,
  type MessageStoreRef,
  type MessagesByRefsSelectorOptions,
} from './messageSelection';
import {
  useApplyLocalSettings,
  useApplyFavoriteModelSelectionReplacementIntent,
  useApplyRememberedEngineSelectionReplacementIntent,
  requireUpdatedProfileOperation,
  useAccountSettingsScope,
  useProfileActionExecute,
  useApplySettings,
} from './settingsWriters';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { buildWorkspaceCacheKey, type WorkspaceScopeBase } from '../domains/workspaces/workspaceScope';
import { resolveWorkspaceTargetForSessionFromState } from '../domains/session/resolveWorkspaceTargetForSessionFromState';
import { createProjectForSessionResolver } from '../runtime/orchestration/projectForSessionResolver';
import { normalizeSessionId } from '../domains/session/normalizeSessionId';
import { selectHomeQualifiedSession } from '../domains/session/selectHomeQualifiedSession';
import { readSessionAcceptedWorkspaceRef } from '../domains/session/sessionAcceptedWorkspace';
import type { ServerAccountScope } from '../domains/scope/serverAccountScope';
import type { WorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
export { useProjectAccountRows } from '../domains/workspaces/projectAccountRows';
import { buildSessionMetadataStabilitySignature } from '../domains/session/metadata/sessionMetadataStability';
import { readSessionOwnerMetadataView } from '../domains/session/readSessionOwnerMetadataView';
import { areMachineDisplaySemanticsEqual, buildMachineDisplayRenderableFromMachine } from '../domains/machines/machineDisplayRenderable';
import type { MachineDisplayRenderable } from '../domains/machines/machineDisplayRenderable';
import { normalizeTrimmedString } from '../domains/session/listing/normalizeTrimmedString';
import {
  buildSessionListServerScopedRowKey,
  type NormalizedSessionListKeyParts,
} from '../domains/session/listing/sessionListKeyNormalization';
import {
  buildSessionListRuntimePriorityRowKeys,
  resolveSessionListRuntimePriorityRowNextChangeAtMs,
} from '../domains/session/listing/sessionListRuntimePriorityRows';
import { useSessionListRuntimeDeadlineNowMs } from '@/hooks/session/sessionListRuntimeClock';
import { useActiveServerSnapshot } from '@/hooks/server/useActiveServerSnapshot';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { captureActiveServerAccountScopeLifetime, getActiveServerAccountScope, selectActiveServerAccountScopeForServer, type ActiveServerAccountScopeLifetime } from '../domains/scope/activeServerAccountScope';
import {
  subscribeAppliedActiveServer,
  subscribeAppliedActiveServerRuntimeAvailability,
} from '../runtime/orchestration/connectionManager';
import {
  areServerProfileIdentifiersEquivalent,
  captureServerProfileScopeResolver,
  getServerProfileById,
  getServerProfilesGeneration,
  resolveServerProfileScopeIdForIdentifier,
} from '../domains/server/serverProfiles';
import { subscribeStoragePaths, type StorageSubscriptionScope } from '../domains/state/storageSubscriptions';
import { resolveServerScopedMachineInventory, resolveServerScopedMachineInventoryKeys } from '../domains/machines/resolveServerScopedMachines';
import {
  readSessionListRowForServerId,
  readSessionListRowsForServerId,
  resolveSessionListHomeKey,
  resolveSessionListHomeSubscriptionKeys,
} from '../domains/session/listing/sessionListRowStateLookup';
import { buildSessionFolderAssignmentKey } from '../domains/session/folders';
import {
  buildSessionOrganizationProjection,
  buildSessionOrganizationProjections,
  type SessionOrganizationProjection,
} from '../domains/session/organization';
import {
  formatMachineDisplayNameParts, getMachineDisplayNameParts, getSettledMachineDisplayName, isMachineDisplayHydrating,
  readDisplayedMachineName, readManagedMachineNameReference,
} from '@/utils/sessions/machineDisplayNames';
import {
  readAdmittedManagedEnrollmentName, subscribeAdmittedManagedEnrollmentName,
} from '@/components/settings/machines/managed/managedMachineInventorySnapshotReader';
import { useMachinePresenceSummary, useMachinePresenceSummaries } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import {
  buildSessionRealtimeScmScopeFromSnapshot,
  getMountedSessionRealtimeScmConsumerScopeResetVersion,
  registerSessionRealtimeScmConsumerScope,
  subscribeMountedSessionRealtimeScmConsumerScopeResets,
} from '@/sync/runtime/sessionRealtimeScmConsumers';
import {
  clearAllSessionTranscriptDerivedCaches,
  registerSessionTranscriptDerivedCacheClear,
} from '@/sync/runtime/sessionTranscriptDerivedCaches';
import { formatShortRelativeTimeAt } from '@/utils/time/formatShortRelativeTime';
import { isLiveSessionRuntime, SESSION_RUNTIME_STATUS_STALE_SIGNAL_MS } from '../domains/session/attention/runtimePresentation';
import {
  sortTranscriptMessagesOldestFirst,
} from "@happier-dev/session-core/messages";

import { getStorage, useStorage } from '../domains/state/storageStore';
import { resolveSessionActionDefaultBackend } from '../domains/session/resolveSessionActionDefaultBackend';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import {
  emptySessionMessagesSnapshot,
  readSessionMessagesSnapshot,
  sessionMessagesArrayCache,
  SESSION_MESSAGES_ARRAY_CACHE_MAX,
} from './sessionMessagesSnapshot';
export { readSessionMessagesSnapshot } from './sessionMessagesSnapshot';
import type { ForkedTranscriptSnapshot } from '../domains/sessionFork/forkedTranscriptSnapshot';
import { getForkedTranscriptSnapshotCached } from '../domains/sessionFork/forkedTranscriptSnapshot';
import {
  resolveSessionListLookupSessionServerScopeFromState,
  resolveSessionListPreferredSessionMetadataFromState,
  type SessionMetadataLike,
} from '../domains/session/listing/sessionListLookupState';
import { resolveVisibleMachinesForActiveServerFromState } from './domains/machines/resolveMachinesForActiveServerFromState';
import { areMachineLaunchInputsEqual } from './domains/areStoredMachinesEqual';
import { readManagedControllerCandidateIds } from './domains/machines/machineInventory';
import { machineInventoryPresentation, type MachineInventoryPresentationPurpose } from './machineInventoryPresentation';
import { linkMachineActivity } from '@/sync/domains/machines/machineActivity';
import { isMachineVisibleForSelection } from '@/sync/domains/machines/identity/filterVisibleMachines';
import type { SessionsDomainSlice, StorageState } from './types';
import { retainDeep } from '../domains/state/structuralSharing';
import { createFriendRequestCountSelector } from './friendRequestCount';
import {
  readProjectWorkspaceRefs,
  readProjectAtmosphere,
  readCurrentProjectAccountRows,
  EMPTY_PINNED_WORKSPACE_REF_IDS,
  EMPTY_WORKSPACE_REFS,
  EMPTY_WORKSPACE_RELATIONSHIPS,
  EMPTY_PROJECT_ORGANIZATIONS,
} from './domains/projectAccountRows';

export function useWorkspaceRefs(enabled = true) {
  return useStorage(state => enabled ? readProjectWorkspaceRefs(state) : EMPTY_WORKSPACE_REFS);
}

/** One fact over the current Account's checkouts; the reader renders only when that fact changes. */
export function useWorkspaceRefsSelector<T>(select: (refs: readonly WorkspaceRefV1[]) => T): T {
  // Shallow, so a selection of several existing refs keeps its identity while those refs do.
  return useStorage(useShallow((state) => select(readProjectWorkspaceRefs(state))));
}

export function useProjectOrganizations(enabled = true) {
  return useStorage((state) => (enabled ? readCurrentProjectAccountRows(state)?.organizations : undefined) ?? EMPTY_PROJECT_ORGANIZATIONS);
}

export function useProjectAtmosphere(project?: Readonly<{ serverId: string; projectKey: string }>) {
  const scope = useStorage(state => state.settingsScope);
  const key = project ? projectAtmospherePreviewKey(project) : null;
  const preview = useSettingsPreviewStore(state => key && settingsPreviewScopeMatches(scope, state.scope) ? state.projects[key]?.value : undefined);
  const value = useStorage(state => project ? readProjectAtmosphere(state, project) : undefined);
  return preview ?? value;
}

export function useWorkspaceSyncRelationships() {
  return useStorage((state) => readCurrentProjectAccountRows(state)?.relationships ?? EMPTY_WORKSPACE_RELATIONSHIPS);
}

export function usePinnedWorkspaceRefIds() {
  return useStorage((state) => readCurrentProjectAccountRows(state) ? state.pinnedWorkspaceRefIds : EMPTY_PINNED_WORKSPACE_REF_IDS);
}

/** One workspace ref's pin bit: a boolean selection, so only the row whose pin state changed re-renders. */
export function useIsWorkspaceRefPinned(workspaceRefId: string | undefined): boolean {
  return useStorage((state) => workspaceRefId !== undefined && readCurrentProjectAccountRows(state) !== null
    && state.pinnedWorkspaceRefIds.includes(workspaceRefId));
}

export { useAccountSettingsScope } from './settingsWriters';
export type { MessageStoreRef } from './messageSelection';

export function useSessions() {
  const snapshot = useStorage(
    useShallow((state) => ({
      isDataReady: state.isDataReady,
      sessions: state.sessions,
    }))
  );

  return React.useMemo(() => {
    if (!snapshot.isDataReady) return null;
    return Object.values(snapshot.sessions);
  }, [snapshot.isDataReady, snapshot.sessions]);
}

export function useSession(id: string, serverId?: string | null): Session | null {
  return useSessionSelector(id, serverId ?? undefined, useShallow((session: Session | null) => session));
}

/** One Home-qualified live carrier owner; projections retain their own subscription granularity. */
export function useSessionSelector<T>(id: string, serverId: string | null | undefined, select: (session: Session | null) => T): T {
  const normalizedSessionId = normalizeSessionId(id);
  const normalizedServerId = normalizeTrimmedString(serverId);
  const activeServerId = useActiveServerSnapshot(Boolean(normalizedServerId)).serverId;
  return useStorage((state) => select(selectHomeQualifiedSession(state, normalizedSessionId, serverId, activeServerId)),
    { sessions: normalizedSessionId ? [normalizedSessionId] : [] });
}

/** Select the census owner's accepted checkout; transcript and unrelated Project edits retain identity. */
export function useSessionAcceptedWorkspaceRef(id: string | null, scope: ServerAccountScope | null): WorkspaceRefV1 | null {
  const sessionId = normalizeSessionId(id ?? '');
  return useStorage((state) => {
    if (!sessionId || !scope) return null;
    const session = selectHomeQualifiedSession(state, sessionId, scope.serverId, scope.serverId);
    return session ? readSessionAcceptedWorkspaceRef(session, scope, state) : null;
  }, { sessions: sessionId ? [sessionId] : [], projectAccountRows: true, profileScope: true, sessionLocalStateScope: true });
}

/**
 * The exact Session fields used to derive a displayed title and its readability. Current UI context
 * needs this projection, not turn-lifecycle facts such as `thinking` or
 * `agentState`, so it remains stable for updates that cannot change its output.
 */
export type SessionDisplayNameSource = Readonly<Pick<
  Session,
  'id' | 'serverId' | 'archivedAt' | 'metadataLayoutVersion' | 'ownerMetadataView' | 'encryptionMode' | 'encryptedContentAvailability'
  | 'lockedDisplayTitle' | 'access' | 'accessLevel'
> & { metadata: Session['metadata'] | SessionListRenderableSession['metadata'] }>;

const EMPTY_SESSION_DISPLAY_NAME_SCOPE: StorageSubscriptionScope = Object.freeze({});
const EMPTY_STORAGE_PATHS: readonly (readonly PropertyKey[])[] = Object.freeze([]);
const NOOP_STORAGE_PATHS_UNSUBSCRIBE = () => {};

function areStorageSubscriptionPathsEqual(
  left: readonly (readonly PropertyKey[])[],
  right: readonly (readonly PropertyKey[])[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]!;
    const b = right[i]!;
    if (a === b) continue;
    if (a.length !== b.length) return false;
    for (let j = 0; j < a.length; j += 1) {
      if (a[j] !== b[j]) return false;
    }
  }
  return true;
}

/** Subscribe directly to exact storage leaf paths without waking on sibling keys in the same Home or map. */
export function useStoragePathsSelector<T>(
  paths: readonly (readonly PropertyKey[])[],
  select: (state: StorageState) => T,
  equal?: (previous: T, next: T) => boolean,
): T {
  const stablePathsRef = React.useRef<readonly (readonly PropertyKey[])[]>(EMPTY_STORAGE_PATHS);
  if (!areStorageSubscriptionPathsEqual(stablePathsRef.current, paths)) {
    stablePathsRef.current = paths.length === 0 ? EMPTY_STORAGE_PATHS : paths;
  }
  const stablePaths = stablePathsRef.current;
  const source = React.useMemo(() => {
    const store = getStorage();
    return {
      getState: store.getState,
      getInitialState: store.getInitialState,
      subscribe: (listener: (state: StorageState, previous: StorageState) => void) => (
        stablePaths.length === 0
          ? NOOP_STORAGE_PATHS_UNSUBSCRIBE
          : subscribeStoragePaths(stablePaths, event => {
            const state = store.getState();
            if (event.kind === 'state') listener(state, state);
          })
      ),
    };
  }, [stablePaths]);
  return useStoreWithEqualityFn(source, select, equal);
}

/** Exact leaf paths for Home-qualified session list rows (and optionally the archive operations and open requests they show). */
export function buildSessionListRowLeafSubscriptionPaths(
  itemKeys: readonly Readonly<{ serverId: string; sessionId: string }>[],
  resolveScopeId?: ReturnType<typeof captureServerProfileScopeResolver>,
  includeRowOverlays = true,
): readonly (readonly PropertyKey[])[] {
  if (itemKeys.length === 0) return EMPTY_STORAGE_PATHS;
  const homeKeysByServerId = new Map<string, readonly string[]>();
  const seenLeafKeys = itemKeys.length > 1 ? new Set<string>() : null;
  const paths: (readonly PropertyKey[])[] = [];
  for (const itemKey of itemKeys) {
    const serverId = normalizeTrimmedString(itemKey.serverId);
    const sessionId = normalizeSessionId(itemKey.sessionId);
    if (!serverId || !sessionId) continue;
    let homeKeys = homeKeysByServerId.get(serverId);
    if (!homeKeys) {
      homeKeys = resolveSessionListHomeSubscriptionKeys(serverId, resolveScopeId);
      homeKeysByServerId.set(serverId, homeKeys);
    }
    if (includeRowOverlays) paths.push(['state', 'artifactApprovalArtifactsBySessionId', sessionId]);
    for (const homeKey of homeKeys) {
      if (seenLeafKeys) {
        const dedupeKey = `${homeKey.length}:${homeKey}:${sessionId}`;
        if (seenLeafKeys.has(dedupeKey)) continue;
        seenLeafKeys.add(dedupeKey);
      }
      paths.push(['state', 'sessionListRowsByServerId', homeKey, sessionId]);
      if (includeRowOverlays) paths.push(['state', 'sessionArchiveOperations', homeKey, sessionId]);
    }
  }
  return paths.length > 0 ? paths : EMPTY_STORAGE_PATHS;
}

function buildSessionArchiveOperationLeafSubscriptionPaths(
  serverId: string,
  sessionId: string,
  resolveScopeId?: ReturnType<typeof captureServerProfileScopeResolver>,
): readonly (readonly PropertyKey[])[] {
  const normalizedServerId = normalizeTrimmedString(serverId);
  const normalizedSessionId = normalizeSessionId(sessionId);
  if (!normalizedServerId || !normalizedSessionId) return EMPTY_STORAGE_PATHS;
  const homeKeys = resolveSessionListHomeSubscriptionKeys(normalizedServerId, resolveScopeId);
  if (homeKeys.length === 0) return EMPTY_STORAGE_PATHS;
  return homeKeys.map((homeKey) => ['state', 'sessionArchiveOperations', homeKey, normalizedSessionId] as const);
}

/**
 * Canonical subscription scope matching every slice {@link selectSessionDisplayNameSource} reads:
 * Home-scoped list rows when `serverId` is known, and list rows plus membership when `serverId`
 * is omitted so unqualified title updates never go stale while unrelated slices (and unrelated
 * `sessions[otherId]` writes) trigger 0 wakes.
 */
export function buildSessionDisplayNameSubscriptionScope(
  sessionIds: readonly string[],
  serverId?: string | null,
): StorageSubscriptionScope {
  if (sessionIds.length === 0) return EMPTY_SESSION_DISPLAY_NAME_SCOPE;
  const normalizedServerId = normalizeTrimmedString(serverId);
  if (normalizedServerId) {
    const homeKeys = resolveSessionListHomeSubscriptionKeys(normalizedServerId);
    if (homeKeys.length > 0) {
      return {
        sessions: sessionIds,
        sessionListRowsByServerId: homeKeys,
      };
    }
  }
  return {
    sessions: sessionIds,
    ordinarySessionListMembershipByServerId: true,
    sessionListRowsByServerId: true,
  };
}

export function useSessionDisplayNameSource(sessionId: string, serverId?: string | null): SessionDisplayNameSource | null {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const normalizedSessionId = normalizeSessionId(sessionId);
  const normalizedServerId = normalizeTrimmedString(serverId);
  const inferredServerPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(
    () => (!normalizedServerId && normalizedSessionId
      ? [['state', 'sessions', normalizedSessionId], ['state', 'ordinarySessionListMembershipByServerId']]
      : EMPTY_STORAGE_PATHS),
    [normalizedServerId, normalizedSessionId],
  );
  const inferredServerId = useStoragePathsSelector(
    inferredServerPaths,
    (state) => (!normalizedServerId && normalizedSessionId
      ? resolveSessionAddressFromLocalState(state, normalizedSessionId)?.serverId ?? null
      : null),
  );
  const effectiveServerId = normalizedServerId || inferredServerId || '';
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    if (!normalizedSessionId) return EMPTY_STORAGE_PATHS;
    const paths: (readonly PropertyKey[])[] = [['state', 'sessions', normalizedSessionId]];
    if (effectiveServerId) {
      paths.push(...buildSessionListRowLeafSubscriptionPaths(
        [{ serverId: effectiveServerId, sessionId: normalizedSessionId }],
        resolveScopeId,
        false,
      ));
    }
    return paths;
  }, [effectiveServerId, normalizedSessionId, resolveScopeId]);
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => (normalizedSessionId
      ? selectSessionDisplayNameSource(state, normalizedSessionId, normalizedServerId, resolveScopeId)
      : null),
    shallow,
  );
}

/**
 * The display-name projection of one Home-qualified session: its canonical sidebar row when held,
 * otherwise the hydrated record for that Home. The row already composes opened owner metadata and
 * transcript-derived titles; a still-loading live shell must not replace it with an encrypted label.
 */
export function selectSessionDisplayNameSource(
  state: StorageState,
  sessionId: string,
  serverId?: string | null,
  resolveScopeId?: ReturnType<typeof captureServerProfileScopeResolver>,
): SessionDisplayNameSource | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  if (!normalizedSessionId) return null;
  const normalizedServerId = normalizeTrimmedString(serverId);
  const directSession = state.sessions[normalizedSessionId];
  const resolvedAddress = normalizedServerId
    ? { serverId: normalizedServerId, sessionId: normalizedSessionId }
    : resolveSessionAddressFromLocalState(state, normalizedSessionId);
  const session = (resolvedAddress
    ? readSessionListRowForServerId(
        state.sessionListRowsByServerId,
        resolvedAddress.serverId,
        resolvedAddress.sessionId,
        resolveScopeId,
      )
    : null)
    ?? (!normalizedServerId || areServerProfileIdentifiersEquivalent(directSession?.serverId, normalizedServerId, resolveScopeId)
      ? directSession : undefined);
  if (!session) return null;
  return projectSessionDisplayNameSource(session, normalizedServerId || directSession?.serverId, session === directSession ? directSession : undefined);
}

export function projectSessionDisplayNameSource(
  session: Session | SessionListRenderableSession,
  serverId: string | undefined,
  hydrated?: Session,
): SessionDisplayNameSource {
  return {
    id: session.id,
    archivedAt: session.archivedAt,
    serverId,
    encryptionMode: session.encryptionMode,
    encryptedContentAvailability: session.encryptedContentAvailability,
    lockedDisplayTitle: session.lockedDisplayTitle,
    access: session.access,
    accessLevel: session.accessLevel,
    metadata: hydrated ? hydrated.metadata : readSessionListRenderableSharedMetadata(session),
    metadataLayoutVersion: session.metadataLayoutVersion,
    ownerMetadataView: hydrated ? hydrated.ownerMetadataView : readSessionListRenderableOwnerMetadataView(session),
  };
}

/**
 * Projects several sessions through `project` in one subscription; the result keeps its identity
 * while every projected value is unchanged (`project` should return a primitive, such as a title).
 */
export function useSessionDisplayNameProjections<T>(
  addresses: ReadonlyArray<Readonly<{ sessionId: string; serverId?: string | null }>>,
  project: (source: SessionDisplayNameSource | null) => T,
): readonly T[] {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const normalizedAddresses = addresses.map((address) => ({
    sessionId: normalizeSessionId(address.sessionId),
    serverId: normalizeTrimmedString(address.serverId),
  }));
  const unqualifiedIds: string[] = [];
  for (const address of normalizedAddresses) {
    if (address.sessionId && !address.serverId) unqualifiedIds.push(address.sessionId);
  }
  const inferredServerPaths: (readonly PropertyKey[])[] = unqualifiedIds.length > 0
    ? [
        ...unqualifiedIds.map((sessionId) => ['state', 'sessions', sessionId] as const),
        ['state', 'ordinarySessionListMembershipByServerId'],
      ]
    : [];
  const inferredServerIds = useStoragePathsSelector(
    inferredServerPaths,
    (state) => (unqualifiedIds.length > 0
      ? unqualifiedIds.map((sessionId) => resolveSessionAddressFromLocalState(state, sessionId)?.serverId ?? '')
      : (EMPTY_STORAGE_PATHS as unknown as readonly string[])),
    shallow,
  );
  const subscriptionPaths: (readonly PropertyKey[])[] = [];
  const rowTargets: { serverId: string; sessionId: string }[] = [];
  const seenSessionIds = new Set<string>();
  let unqualifiedIndex = 0;
  for (const address of normalizedAddresses) {
    if (!address.sessionId) continue;
    if (!seenSessionIds.has(address.sessionId)) {
      seenSessionIds.add(address.sessionId);
      subscriptionPaths.push(['state', 'sessions', address.sessionId]);
    }
    const effectiveServerId = address.serverId || (inferredServerIds[unqualifiedIndex++] ?? '');
    if (effectiveServerId) {
      rowTargets.push({ serverId: effectiveServerId, sessionId: address.sessionId });
    }
  }
  if (rowTargets.length > 0) {
    subscriptionPaths.push(...buildSessionListRowLeafSubscriptionPaths(rowTargets, resolveScopeId, false));
  }
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => (addresses.length === 0
      ? (EMPTY_STORAGE_PATHS as unknown as readonly T[])
      : addresses.map((address) => project(selectSessionDisplayNameSource(state, address.sessionId, address.serverId, resolveScopeId)))),
    shallow,
  );
}

export type SessionReferenceTarget = Readonly<{
  /**
   * `true` only when this viewer has positive evidence the session is gone. A cache miss is not
   * evidence: see the note below.
   */
  deleted: boolean;
  metadata: SessionListRenderableSession['metadata'] | Session['metadata'] | null;
}>;

/**
 * The exact projection a transcript session reference consumes. A reference's identity is its
 * Home-qualified session address, so only two things can change what it renders: whether that
 * exact session is still present for this viewer, and the metadata its title is derived from. Turn-lifecycle churn
 * (thinking, agentState, seq, presence, updatedAt) changes neither, so a reference chip must
 * not re-render for it.
 *
 * **A cache miss is not evidence that the session is gone**, which is the whole content of this
 * hook. Both the qualified row cache and hydrated Session map are scoped caches, and neither is
 * a record of what exists:
 *
 * - `sessionListRowsByServerId` holds rows learned for a Home; ordinary and archived membership
 *   are separate. A replace-mode `/v2/sessions` page can remove ordinary membership, and that
 *   endpoint filters `archivedAt: null` **server-side**.
 * - `sessions` holds only the full records this run hydrated, which is a deliberately small set.
 *   It is in practice a *subset* of the renderables, so it can never rescue a row the renderable
 *   eviction removed. That is why answering presence from either map, or from their union,
 *   produces the same false "Unavailable session" for an archived target.
 *
 * An archived session is fully readable: opening `/session/<id>` from exactly that
 * both-maps-empty state loads and renders it. So an uncached reference stays pressable, and the
 * session route — which already answers a genuinely missing id with its own explicit
 * "Session isn't available" screen — owns the failure the client cannot predict.
 *
 * `deleted` therefore comes from `deletedSessionIds`, written only by `deleteSession`, and is read
 * for this reference's own Home: a deletion on another Home says nothing about this target. A
 * current exact-Home row stays positive evidence that this Home's target exists.
 * `metadata` comes from the canonical exact-Home row (or the active Session record at the legacy
 * unqualified boundary), so a known session still shows its live title without cross-Home bleed.
 */
export function useSessionReferenceTarget(
  sessionId: string,
  serverId?: string | null,
): SessionReferenceTarget {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const normalizedSessionId = normalizeSessionId(sessionId);
  const normalizedServerId = normalizeTrimmedString(serverId);
  const activeServerId = useActiveServerSnapshot(!normalizedServerId).serverId;
  const lookupServerId = normalizedServerId || normalizeTrimmedString(activeServerId);
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    if (!normalizedSessionId) return EMPTY_STORAGE_PATHS;
    const paths: (readonly PropertyKey[])[] = [
      ['state', 'deletedSessionIds', normalizedSessionId],
    ];
    if (lookupServerId) {
      paths.push(...buildSessionListRowLeafSubscriptionPaths(
        [{ serverId: lookupServerId, sessionId: normalizedSessionId }],
        resolveScopeId,
        false,
      ));
    }
    if (!normalizedServerId) {
      paths.push(['state', 'sessions', normalizedSessionId]);
    }
    return paths;
  }, [lookupServerId, normalizedServerId, normalizedSessionId, resolveScopeId]);
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => selectSessionReferenceTarget(state, sessionId, serverId, activeServerId),
    shallow,
  );
}

/**
 * {@link useSessionReferenceTarget}'s projection, for a caller that holds several references in one
 * subscription (a message's inline `@Session` chips). `activeServerId` qualifies an unqualified address.
 */
export function selectSessionReferenceTarget(
  state: StorageState,
  sessionId: string,
  serverId: string | null | undefined,
  activeServerId: string | null | undefined,
): SessionReferenceTarget {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const normalizedServerId = normalizeTrimmedString(serverId);
  const lookupServerId = normalizedServerId || normalizeTrimmedString(activeServerId);
  const exactRow = lookupServerId && normalizedSessionId
    ? readSessionListRowForServerId(state.sessionListRowsByServerId, lookupServerId, normalizedSessionId)
    : null;
  return {
    // A current exact row is positive evidence that this Home's target exists,
    // even if the active-Home compatibility deletion map holds the same bare id.
    deleted: exactRow
      ? false
      : isSessionRetiredForServer(state.deletedSessionIds, normalizedSessionId, lookupServerId),
    metadata: exactRow?.metadata
      ?? (!normalizedServerId ? state.sessions[normalizedSessionId]?.metadata : null)
      ?? null,
  };
}

type SessionForkSupportSourceCacheEntry = Readonly<{
  signature: string;
  value: SessionForkSupportSource;
}>;

export function useSessionForkSupportSource(
  sessionId: string | null,
  serverId?: string | null,
): SessionForkSupportSource | null {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const normalizedSessionId = normalizeSessionId(sessionId);
  const normalizedServerId = normalizeTrimmedString(serverId);
  // Previous metadata is useful only to this mounted target. An address-keyed
  // process cache outlived both deleted Sessions and retired Homes.
  const cache = React.useMemo(() => ({ current: null as SessionForkSupportSourceCacheEntry | null }),
    [sessionId, serverId]);
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    if (!normalizedSessionId) return EMPTY_STORAGE_PATHS;
    const paths: (readonly PropertyKey[])[] = [['state', 'sessions', normalizedSessionId]];
    if (normalizedServerId) {
      paths.push(...buildSessionListRowLeafSubscriptionPaths(
        [{ serverId: normalizedServerId, sessionId: normalizedSessionId }],
        resolveScopeId,
        false,
      ));
    }
    return paths;
  }, [normalizedServerId, normalizedSessionId, resolveScopeId]);
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => {
      if (!normalizedSessionId) {
        cache.current = null;
        return null;
      }
      const directSession = state.sessions[normalizedSessionId] ?? null;
      const session = normalizedServerId
        ? directSession && areServerProfileIdentifiersEquivalent(directSession.serverId, normalizedServerId, resolveScopeId)
          ? directSession
          : readSessionListRowForServerId(
              state.sessionListRowsByServerId,
              normalizedServerId,
              normalizedSessionId,
              resolveScopeId,
            )
        : directSession;
      if (!session) {
        cache.current = null;
        return null;
      }

      const ownerMetadataView = 'ownerMetadataView' in session
        ? readSessionOwnerMetadataView(session)
        : null;
      const resolvedServerId = normalizedServerId || directSession?.serverId || null;
      const signature = [
        resolvedServerId ?? '',
        'metadataLayoutVersion' in session
          ? readSessionMetadataLayoutVersion(session.metadataLayoutVersion)
          : 0,
        buildSessionMetadataStabilitySignature(ownerMetadataView ?? session.metadata),
      ].join('\u0000');
      const cached = cache.current;
      if (cached?.signature === signature) return cached.value;

      const value: SessionForkSupportSource = {
        metadata: session.metadata,
        ...('ownerMetadataView' in session
          ? {
              metadataLayoutVersion: session.metadataLayoutVersion,
              ownerMetadataView: session.ownerMetadataView,
            }
          : {}),
        serverId: resolvedServerId,
      };
      cache.current = { signature, value };
      return value;
    },
    shallow,
  );
}

export type SessionChatFooterState = Readonly<{
  controlledByUser: boolean;
  localControl: SessionLocalControlState | null;
  permissionsInUiWhileLocal: boolean;
}>;

const sessionChatFooterStateCache = new Map<string, Readonly<{
  signature: string;
  value: SessionChatFooterState;
}>>();

function buildSessionChatFooterStateSignature(value: SessionChatFooterState): string {
  const localControl = value.localControl;
  return [
    value.controlledByUser ? '1' : '0',
    value.permissionsInUiWhileLocal ? '1' : '0',
    localControl ? '1' : '0',
    localControl?.attached ? '1' : '0',
    localControl?.topology ?? '',
    localControl?.remoteWritable ? '1' : '0',
    localControl?.canAttach ? '1' : '0',
    localControl?.canDetach ? '1' : '0',
  ].join('|');
}

export function useSessionChatFooterState(sessionId: string | null): SessionChatFooterState | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    useShallow((state) => {
      const session = normalizedSessionId ? state.sessions[normalizedSessionId] ?? null : null;
      if (!session) return null;

      const localControl = getSessionLocalControlState(session);
      const value: SessionChatFooterState = {
        controlledByUser: localControl?.attached === true && localControl.topology === 'exclusive',
        localControl,
        permissionsInUiWhileLocal: getPermissionsInUiWhileLocal(session.agentState?.capabilities),
      };
      const signature = buildSessionChatFooterStateSignature(value);
      const cached = sessionChatFooterStateCache.get(session.id);
      if (cached?.signature === signature) return cached.value;

      sessionChatFooterStateCache.set(session.id, { signature, value });
      return value;
    }),
    { sessions: normalizedSessionId ? [normalizedSessionId] : [] },
  );
}

export function useSessionMetadata(sessionId: string, serverId?: string | null): Session['metadata'] | null {
  return useSessionSelector(sessionId, serverId, (session) => session?.metadata ?? null);
}

/**
 * The session's machine id, as a PRIMITIVE.
 *
 * Same reason as {@link useSessionInteractionSource}: a caller that only needs "which machine does
 * this session live on" must not subscribe to the whole `Session` record — nor to `metadata`, which
 * is an object the sync layer replaces wholesale on a push and so re-renders a `useShallow` /
 * reference-compared subscriber for every unrelated field it carries. A string compares by value, so
 * the subscription fires exactly when the answer changes.
 *
 * V-3 (2026-08-18): it resolves the OWNER view, not raw `metadata`. `machineId` is an owner key, so
 * a layout-v1 session's shared `metadata` cannot carry it and the raw read answered `null` for every
 * such session. `readSessionOwnerMetadataView` is the layout owner and returns `metadata` unchanged
 * on layout 0, so this is strictly the same answer where the old read had one and a real answer
 * where it did not. Callers that need this id keep asking one hook rather than each re-deciding
 * where the id lives — the agent-transition divider row was the second such decision and is now a
 * consumer.
 */
export function useSessionMachineId(sessionId: string): string | null {
  return useStorage((state) => {
    const session = state.sessions[sessionId];
    return session ? resolveSessionMachineId(readSessionOwnerMetadataView(session)) : null;
  }, { sessions: sessionId ? [sessionId] : [] });
}

/**
 * The Session's own Agent target key, as a primitive (see {@link useSessionMachineId}). Owned by
 * `resolveSessionActionDefaultBackend`, the identity fork/replay/Run already use.
 */
export function useSessionAgentTargetKey(sessionId: string): string | null {
  return useStorage((state) => {
    const session = state.sessions[sessionId];
    const resolved = session ? resolveSessionActionDefaultBackend({ session }) : null;
    const target = resolved?.agentTarget ?? resolved?.backendTarget ?? null;
    return target ? buildBackendTargetKeyV2(target) : null;
  }, { sessions: sessionId ? [sessionId] : [] });
}

/**
 * Whether the session works in a user folder (`'path'`) or a private one (`'managed'`), as a
 * PRIMITIVE for the same reason as {@link useSessionMachineId}: the directory record is an owner
 * key, read through the owner view, and a surface that only names its root must not re-render for
 * every unrelated metadata push. `null` while the session is unknown here.
 */
export function useSessionDirectoryKind(sessionId: string, serverId?: string | null): 'path' | 'managed' | null {
  return useSessionSelector(sessionId, serverId ?? undefined, (session) => session ? readSessionDirectoryKind(readSessionOwnerMetadataView(session)) : null);
}

export type SessionInteractionSource = Readonly<{
  access: Session['access'];
  active: Session['active'];
}>;

/**
 * The exact projection `deriveTranscriptInteractionFromSession` consumes. Transcript rows
 * subscribe to this instead of the whole `Session` record: turn-lifecycle churn (thinking,
 * agentState, agentStateVersion, updatedAt, seq, presence) cannot change interaction rights,
 * so a row must not re-render for it.
 */
export function useSessionInteractionSource(
  sessionId: string,
  serverId?: string | null,
): SessionInteractionSource | null {
  const normalizedServerId = normalizeTrimmedString(serverId);
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    if (!sessionId) return EMPTY_STORAGE_PATHS;
    return normalizedServerId
      ? [['state', 'sessionListRowsByServerId', normalizedServerId, sessionId]]
      : [['state', 'sessions', sessionId]];
  }, [normalizedServerId, sessionId]);
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => {
      const session = normalizedServerId
        ? state.sessionListRowsByServerId[normalizedServerId]?.[sessionId]
        : state.sessions[sessionId];
      if (!session) return null;
      return {
        access: session.access,
        active: session.active,
      };
    },
    shallow,
  );
}

export function useSessionListPreferredMetadata(
  target: SessionAddress | string | null | undefined,
): SessionMetadataLike {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const normalizedTarget = typeof target === 'object' && target !== null
    ? normalizeSessionAddress(target.serverId, target.sessionId)
    : normalizeSessionId(target);
  const targetServerId = typeof normalizedTarget === 'object' && normalizedTarget !== null
    ? normalizedTarget.serverId
    : '';
  const targetSessionId = typeof normalizedTarget === 'object' && normalizedTarget !== null
    ? normalizedTarget.sessionId
    : (normalizedTarget ?? '');
  const inferredServerPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(
    () => (!targetServerId && targetSessionId
      ? [['state', 'sessions', targetSessionId], ['state', 'ordinarySessionListMembershipByServerId']]
      : EMPTY_STORAGE_PATHS),
    [targetServerId, targetSessionId],
  );
  const inferredServerId = useStoragePathsSelector(
    inferredServerPaths,
    (state) => (!targetServerId && targetSessionId
      ? resolveSessionAddressFromLocalState(state, targetSessionId)?.serverId ?? null
      : null),
  );
  const effectiveServerId = targetServerId || inferredServerId || '';
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    if (!targetSessionId) return EMPTY_STORAGE_PATHS;
    const paths: (readonly PropertyKey[])[] = [['state', 'sessions', targetSessionId]];
    if (effectiveServerId) {
      paths.push(...buildSessionListRowLeafSubscriptionPaths(
        [{ serverId: effectiveServerId, sessionId: targetSessionId }],
        resolveScopeId,
        false,
      ));
    }
    return paths;
  }, [effectiveServerId, resolveScopeId, targetSessionId]);
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => (targetSessionId
      ? resolveSessionListPreferredSessionMetadataFromState(
          state,
          targetServerId ? { serverId: targetServerId, sessionId: targetSessionId } : targetSessionId,
        )
      : null),
    shallow,
  );
}


export function useSessionListRenderable(id: string): SessionListRenderableSession | null {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const normalizedSessionId = normalizeSessionId(id);
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(
    () => (activeServerId && normalizedSessionId
      ? buildSessionListRowLeafSubscriptionPaths(
          [{ serverId: activeServerId, sessionId: normalizedSessionId }],
          resolveScopeId,
          false,
        )
      : EMPTY_STORAGE_PATHS),
    [activeServerId, normalizedSessionId, resolveScopeId],
  );
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => (normalizedSessionId
      ? readSessionListRowForServerId(state.sessionListRowsByServerId, activeServerId, normalizedSessionId, resolveScopeId)
      : null),
    shallow,
  );
}

const ROW_PROGRESS_RENDERABLE_MIN_UPDATE_INTERVAL_MS = 30_000;

const sessionListRowRenderableProjectionCache = new WeakMap<SessionListRenderableSession, SessionListRenderableSession>();
type SessionListRowRenderableProjection = Readonly<{
  source: SessionListRenderableSession;
  projected: SessionListRenderableSession;
}>;

function finiteTimestamp(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : null;
}

function resolveProgressTimestamp(renderable: SessionListRenderableSession): number | null {
  const updatedAt = finiteTimestamp(renderable.updatedAt);
  const meaningfulActivityAt = finiteTimestamp(renderable.meaningfulActivityAt);
  if (updatedAt === null) return meaningfulActivityAt;
  if (meaningfulActivityAt === null) return updatedAt;
  return Math.max(updatedAt, meaningfulActivityAt);
}

function canReuseActiveHeartbeatAdvance(input: Readonly<{
  previous: SessionListRenderableSession;
  next: SessionListRenderableSession;
  nowMs: number;
}>): boolean {
  const { previous, next, nowMs } = input;
  if (previous.activeAt === next.activeAt) return true;

  const previousActiveAt = finiteTimestamp(previous.activeAt);
  const nextActiveAt = finiteTimestamp(next.activeAt);
  if (previousActiveAt === null || nextActiveAt === null) return false;
  if (nextActiveAt <= previousActiveAt) return false;
  if (nextActiveAt - previousActiveAt >= ROW_PROGRESS_RENDERABLE_MIN_UPDATE_INTERVAL_MS) return false;

  return previousActiveAt + SESSION_RUNTIME_STATUS_STALE_SIGNAL_MS - nowMs
    > ROW_PROGRESS_RENDERABLE_MIN_UPDATE_INTERVAL_MS;
}

function hasSameRelativeProgressLabels(
  previous: SessionListRenderableSession,
  next: SessionListRenderableSession,
  nowMs: number,
): boolean {
  const previousUpdatedAt = finiteTimestamp(previous.updatedAt);
  const nextUpdatedAt = finiteTimestamp(next.updatedAt);
  if (previousUpdatedAt !== null && nextUpdatedAt !== null) {
    if (formatShortRelativeTimeAt(previousUpdatedAt, nowMs) !== formatShortRelativeTimeAt(nextUpdatedAt, nowMs)) {
      return false;
    }
  }

  const previousMeaningfulActivityAt = finiteTimestamp(previous.meaningfulActivityAt);
  const nextMeaningfulActivityAt = finiteTimestamp(next.meaningfulActivityAt);
  if (previousMeaningfulActivityAt !== null && nextMeaningfulActivityAt !== null) {
    if (
      formatShortRelativeTimeAt(previousMeaningfulActivityAt, nowMs)
      !== formatShortRelativeTimeAt(nextMeaningfulActivityAt, nowMs)
    ) {
      return false;
    }
  }

  return true;
}

function shouldReusePreviousProgressProjection(input: Readonly<{
  previous: SessionListRenderableSession;
  next: SessionListRenderableSession;
  /** The projections of `previous` and `next`: the row compares what it renders, not the dropped clocks. */
  previousProjected: SessionListRenderableSession;
  nextProjected: SessionListRenderableSession;
  nowMs: number;
}>): boolean {
  const { previous, next, nowMs } = input;
  if (previous === next) return false;
  // A turn re-versions the Session's documents without changing what the row shows; those versions and
  // clocks are zeroed in the projection, so equal projections are not a change.
  if (areSessionListRenderablesEqual(input.previousProjected, input.nextProjected)) return true;
  if (!isSessionListRenderableWarmCacheProgressOnlyChange(input.previousProjected, input.nextProjected)) return false;
  if (!canReuseActiveHeartbeatAdvance({ previous, next, nowMs })) return false;

  const previousTimestamp = resolveProgressTimestamp(previous);
  const nextTimestamp = resolveProgressTimestamp(next);
  if (previousTimestamp === null || nextTimestamp === null) return false;
  if (nextTimestamp < previousTimestamp) return false;
  if (nextTimestamp - previousTimestamp >= ROW_PROGRESS_RENDERABLE_MIN_UPDATE_INTERVAL_MS) return false;

  return hasSameRelativeProgressLabels(previous, next, nowMs);
}

function buildProjectedSessionListRowRenderable(renderable: SessionListRenderableSession): SessionListRenderableSession {
  const isActiveStreaming = isLiveSessionRuntime(renderable) && renderable.thinking === true;
  return {
    ...renderable,
    updatedAt: isActiveStreaming ? 0 : renderable.updatedAt,
    thinkingAt: 0,
    pendingVersion: undefined,
    metadataVersion: 0,
    agentStateVersion: 0,
  };
}

function createSessionListRowRenderableProjector() {
  // Progress reuse belongs to a mounted address, not a process-lifetime row
  // inventory. The weak raw-row cache still shares projections across readers.
  let previousProjection: SessionListRowRenderableProjection | null = null;
  return (renderable: SessionListRenderableSession | null | undefined): SessionListRenderableSession | null => {
    if (!renderable) {
      previousProjection = null;
      return null;
    }
    const cached = sessionListRowRenderableProjectionCache.get(renderable);
    if (cached) {
      previousProjection = { source: renderable, projected: cached };
      return cached;
    }

    const projected = buildProjectedSessionListRowRenderable(renderable);
    if (previousProjection && shouldReusePreviousProgressProjection({
      previous: previousProjection.source,
      next: renderable,
      previousProjected: previousProjection.projected,
      nextProjected: projected,
      nowMs: Date.now(),
    })) {
      sessionListRowRenderableProjectionCache.set(renderable, previousProjection.projected);
      // Keep the source this projection was taken from: progress timing compares against it.
      return previousProjection.projected;
    }

    sessionListRowRenderableProjectionCache.set(renderable, projected);
    previousProjection = { source: renderable, projected };
    return projected;
  };
}

export function useSessionListRenderableWithServerScope(
  serverId: string | null | undefined,
  sessionId: string,
): SessionListRenderableSession | null {
  // Correspondence belongs to the existing profile publication lifecycle,
  // not to unrelated row-store notifications. A real profile publication
  // replaces these selectors with a fresh captured resolver.
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const normalizedSessionId = normalizeSessionId(sessionId);
  const normalizedServerId = normalizeTrimmedString(serverId);
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  const effectiveServerId = normalizedServerId || activeServerId;
  const projectionScopeKey = React.useMemo(() => {
    if (!normalizedSessionId) return null;
    return effectiveServerId
      ? sessionAddressKey({ serverId: effectiveServerId, sessionId: normalizedSessionId })
      : JSON.stringify(['legacy_unscoped_session', normalizedSessionId]);
  }, [effectiveServerId, normalizedSessionId]);
  const projectSessionListRowRenderable = React.useMemo(createSessionListRowRenderableProjector, [projectionScopeKey]);

  const rowPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(
    () => (effectiveServerId && normalizedSessionId
      ? buildSessionListRowLeafSubscriptionPaths(
          [{ serverId: effectiveServerId, sessionId: normalizedSessionId }],
          resolveScopeId,
          false,
        )
      : EMPTY_STORAGE_PATHS),
    [effectiveServerId, normalizedSessionId, resolveScopeId],
  );
  const row = useStoragePathsSelector(
    rowPaths,
    (state) => {
      if (!normalizedSessionId) {
        return projectSessionListRowRenderable(null);
      }

      if (normalizedServerId) {
        const scoped = readSessionListRowsForServerId(state.sessionListRowsByServerId, normalizedServerId, resolveScopeId);
        if (scoped && typeof scoped === 'object') {
          return projectSessionListRowRenderable(
            scoped[normalizedSessionId],
          );
        }

        return projectSessionListRowRenderable(null);
      }

      return projectSessionListRowRenderable(
        readSessionListRowForServerId(state.sessionListRowsByServerId, activeServerId, normalizedSessionId, resolveScopeId),
      );
    },
    shallow,
  );
  const targetServerId = normalizedServerId ?? activeServerId;
  const archivePendingPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(
    () => (targetServerId && normalizedSessionId
      ? buildSessionArchiveOperationLeafSubscriptionPaths(targetServerId, normalizedSessionId, resolveScopeId)
      : EMPTY_STORAGE_PATHS),
    [normalizedSessionId, resolveScopeId, targetServerId],
  );
  const pending = useStoragePathsSelector(
    archivePendingPaths,
    (state) => Boolean(targetServerId && normalizedSessionId
      && readSessionArchivePending(state, { serverId: targetServerId, sessionId: normalizedSessionId }, resolveScopeId)),
  );
  const openApproval = useSessionOpenApproval(targetServerId, normalizedSessionId);
  return projectSessionArchiveRow(projectSessionOpenApprovalRow(row, openApproval), pending);
}

/** The request this Session waits on that is held outside it: one the Inbox lists, or work its computer holds. */
export function useSessionOpenApproval(serverId: string | null | undefined, sessionId: string): SessionOpenApproval | null {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  const paths = React.useMemo<readonly (readonly PropertyKey[])[]>(
    () => (sessionId ? [['state', 'artifactApprovalArtifactsBySessionId', sessionId]] : EMPTY_STORAGE_PATHS),
    [sessionId],
  );
  useSessionsWithHeldReview();
  return useStoragePathsSelector(paths, (state) => (serverId && sessionId
    ? readSessionOpenApproval(state, { serverId, sessionId }, resolveScopeId) : null));
}

/** Work a computer holds for its person lives beside the storage state; a row reader follows both. */
function useSessionsWithHeldReview(): void {
  React.useSyncExternalStore(actionOperationStore.subscribe, readSessionsWithHeldReview, readSessionsWithHeldReview);
}

/** One fact of a Home-qualified list row; a reader subscribes to that fact, not to the whole row. */
export function useSessionListRowSelector<T>(
  serverId: string | null | undefined,
  sessionId: string,
  select: (row: SessionListRenderableSession | null) => T,
): T {
  return useSessionListRowStorageSelector(serverId, sessionId, (state, resolveScopeId) => select(
    readSessionListRowForServerId(state.sessionListRowsByServerId, serverId, sessionId, resolveScopeId),
  ), false);
}

/** Projects the direct Session and its Home-qualified list row under the same store revision. */
export function useSessionListRowAndDetailSelector<T>(
  serverId: string,
  sessionId: string,
  select: (state: StorageState) => T,
  equal: (previous: T, next: T) => boolean,
): T {
  return useSessionListRowStorageSelector(serverId, sessionId, select, true, equal);
}

function useSessionListRowStorageSelector<T>(
  serverId: string | null | undefined,
  sessionId: string,
  select: (state: StorageState, resolveScopeId: ReturnType<typeof captureServerProfileScopeResolver>) => T,
  includeDetail: boolean,
  equal?: (previous: T, next: T) => boolean,
): T {
  const profileGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profileGeneration]);
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    const home = normalizeTrimmedString(serverId);
    const id = normalizeSessionId(sessionId);
    const paths = home && id ? buildSessionListRowLeafSubscriptionPaths([{ serverId: home, sessionId: id }], resolveScopeId, false) : EMPTY_STORAGE_PATHS;
    // Legacy callers without a Home still project the result of local address lookup.
    return includeDetail && id
      ? home ? [...paths, ['state', 'sessions', id]] : [['state']]
      : paths;
  }, [includeDetail, resolveScopeId, serverId, sessionId]);
  const read = React.useCallback((state: StorageState) => select(state, resolveScopeId), [resolveScopeId, select]);
  return useStoragePathsSelector(subscriptionPaths, read, equal);
}

const EMPTY_SESSION_LIST_RENDERABLES_BY_ID: Record<string, SessionListRenderableSession> = {};

export function useSessionListRenderablesById(): Record<string, SessionListRenderableSession> {
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  const rows = useSessionListRowsByServerId(activeServerId ? [activeServerId] : []);
  return activeServerId ? rows[activeServerId] ?? EMPTY_SESSION_LIST_RENDERABLES_BY_ID : EMPTY_SESSION_LIST_RENDERABLES_BY_ID;
}

export type SessionListAttentionRow = Readonly<{
  serverId: string | null;
  serverName: string | null;
  session: SessionListRenderableSession;
}>;

const EMPTY_SESSION_LIST_ROWS_BY_SERVER_ID: SessionsDomainSlice['sessionListRowsByServerId'] = Object.freeze({});

/**
 * The Session ids whose rows can differ from `previousRows`, taken from the store's row delta.
 * `null` means unknown (first read, a revision gap, an archive overlay change): read every row.
 */
export type SessionListRowChanges = Readonly<{
  previousRows: SessionsDomainSlice['sessionListRowsByServerId'];
  sessionIds: ReadonlySet<string>;
}>;

/**
 * Session rows, keyed by Home. Pass `serverIds` to subscribe to those Homes only: a row write on any
 * other Home then re-renders nothing, and an empty selection (a disabled consumer) never re-renders.
 * Without it the consumer follows every Home's rows. `select` also receives the row changes since its
 * previous call, so a projection can re-read only those rows.
 */
export function useSessionListRowsByServerId<T>(
  serverIds: ReadonlyArray<string> | undefined,
  select: (rows: SessionsDomainSlice['sessionListRowsByServerId'], changes: SessionListRowChanges | null) => T,
): T;
export function useSessionListRowsByServerId(
  serverIds?: ReadonlyArray<string>,
): SessionsDomainSlice['sessionListRowsByServerId'];
export function useSessionListRowsByServerId<T>(
  serverIds?: ReadonlyArray<string>,
  select?: (rows: SessionsDomainSlice['sessionListRowsByServerId'], changes: SessionListRowChanges | null) => T,
) {
  const serverProfilesGeneration = useServerProfilesGeneration();
  useSessionsWithHeldReview();
  const serverIdsKey = serverIds ? serverIds.join('\u0001') : null;
  const selectedServerIds = React.useMemo(
    () => (serverIds
      ? [...new Set(serverIds.map((serverId) => normalizeTrimmedString(serverId)).filter((serverId): serverId is string => Boolean(serverId)))]
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key is the selection's identity
    [serverIdsKey],
  );
  const selector = React.useMemo(() => {
    const resolveScopeId = captureServerProfileScopeResolver();
    let previous: Readonly<{ rows: SessionsDomainSlice['sessionListRowsByServerId']; value: T | SessionsDomainSlice['sessionListRowsByServerId'] }> | undefined;
    // The row delta revision at which `previous.rows` was still current, and the archive overlay it saw.
    let previousRevision: number | null = null;
    let previousArchiveOperations: StorageState['sessionArchiveOperations'];
    let previousOpenApprovals: readonly SessionOpenApproval[] | undefined;
    return (state: StorageState) => {
      const revision = state.sessionListRenderableDelta?.revision ?? null;
      let rows = selectedServerIds?.length === 0 ? EMPTY_SESSION_LIST_ROWS_BY_SERVER_ID : state.sessionListRowsByServerId;
      if (selectedServerIds?.length) {
        const selected: Record<string, SessionsDomainSlice['sessionListRowsByServerId'][string]> = {};
        for (const serverId of selectedServerIds) {
          const bucket = readSessionListRowsForServerId(rows, serverId, resolveScopeId);
          if (bucket) selected[serverId] = bucket;
        }
        rows = selected;
      }
      const openApprovals = readSessionOpenApprovals(state);
      const projected = projectSessionArchiveRowsByServerId(projectSessionOpenApprovalRowsByServerId(rows, openApprovals),
        readSessionArchiveOperationsForServers(state, selectedServerIds, resolveScopeId));
      // A caller may allocate nested results. Produce that snapshot only when its admitted row buckets change.
      const archiveOperations = state.sessionArchiveOperations;
      if (previous && shallow(previous.rows, projected)) {
        previousRevision = revision;
        previousArchiveOperations = archiveOperations;
        previousOpenApprovals = openApprovals;
        return previous.value;
      }
      // Exactly the next revision with the same row overlays: its row lists name every changed row.
      const delta = state.sessionListRenderableDelta;
      const changes = previous && delta && previousRevision !== null && delta.revision === previousRevision + 1
        && archiveOperations === previousArchiveOperations && openApprovals === previousOpenApprovals
        ? { previousRows: previous.rows, sessionIds: new Set([...delta.changedSessionIds, ...delta.removedSessionIds]) }
        : null;
      const value = select ? select(projected, changes) : projected;
      previous = { rows: projected, value };
      previousRevision = revision;
      previousArchiveOperations = archiveOperations;
      previousOpenApprovals = openApprovals;
      return value;
    };
  }, [selectedServerIds, select, serverProfilesGeneration]);
  return useStorage(useShallow(selector));
}

export function useOrdinarySessionListMembershipByServerId(): SessionsDomainSlice['ordinarySessionListMembershipByServerId'] {
  return useStorage(useShallow((state) => state.ordinarySessionListMembershipByServerId ?? {}));
}

export function useSessionListQueryMembershipByKey(): SessionsDomainSlice['sessionListQueryMembershipByKey'] {
  return useStorage((state) => state.sessionListQueryMembershipByKey);
}

export function useArchivedSessionListMembershipByServerId(): SessionsDomainSlice['archivedSessionListMembershipByServerId'] {
  return useStorage(useShallow((state) => state.archivedSessionListMembershipByServerId ?? {}));
}

const SESSION_LIST_RUNTIME_PRIORITY_SCOPE: StorageSubscriptionScope = Object.freeze({ sessionListRowsByServerId: true });
const emptySessionListRuntimePriorityRowKeys = new Set<string>() as ReadonlySet<string>;

function areSessionListRuntimePriorityKeySetsEqual(
  previous: ReadonlySet<string> | null,
  next: ReadonlySet<string>,
): boolean {
  if (previous === null || previous.size !== next.size) return false;
  for (const key of next) {
    if (!previous.has(key)) return false;
  }
  return true;
}

function createSessionListRuntimePriorityRowKeysSelector(
  items: ReadonlyArray<SessionListIndexItem> | null | undefined,
  nowMs: number,
): (state: StorageState) => ReadonlySet<string> {
  const stableItems = items ?? (emptyArray as ReadonlyArray<SessionListIndexItem>);
  let previousOutput: ReadonlySet<string> | null = null;

  return (state) => {
    const nextRaw = buildSessionListRuntimePriorityRowKeys(
      stableItems,
      state.sessionListRowsByServerId,
      Math.max(nowMs, Date.now()),
    );
    const next = nextRaw.size === 0 ? emptySessionListRuntimePriorityRowKeys : nextRaw;
    if (areSessionListRuntimePriorityKeySetsEqual(previousOutput, next)) {
      return previousOutput ?? emptySessionListRuntimePriorityRowKeys;
    }

    previousOutput = next;
    return next;
  };
}

function resolveNextSessionListRuntimePriorityChangeAtMs(
  items: ReadonlyArray<SessionListIndexItem> | null | undefined,
  rowStateByServerId: StorageState['sessionListRowsByServerId'],
  nowMs: number,
): number | null {
  let nextAt: number | null = null;
  for (const item of items ?? []) {
    if (item.type !== 'session') continue;
    const serverId = typeof item.serverId === 'string' ? item.serverId.trim() : '';
    const sessionId = typeof item.sessionId === 'string' ? item.sessionId.trim() : '';
    if (!serverId || !sessionId) continue;
    const changesAt = resolveSessionListRuntimePriorityRowNextChangeAtMs(
      rowStateByServerId[serverId]?.[sessionId],
      nowMs,
    );
    if (changesAt === null) continue;
    nextAt = nextAt === null ? changesAt : Math.min(nextAt, changesAt);
  }
  return nextAt;
}

function useSessionListRuntimePriorityNowMs(
  items: ReadonlyArray<SessionListIndexItem> | null | undefined,
): number {
  const store = getStorage();
  const readDeadline = React.useCallback((nowMs: number) => (
    resolveNextSessionListRuntimePriorityChangeAtMs(items, store.getState().sessionListRowsByServerId, nowMs)
  ), [items, store]);
  const subscribeDeadlines = React.useCallback((listener: () => void) => (
    store.subscribe(listener, SESSION_LIST_RUNTIME_PRIORITY_SCOPE)
  ), [store]);
  return useSessionListRuntimeDeadlineNowMs(readDeadline, Boolean(items?.length), undefined, subscribeDeadlines);
}

export function useSessionListRuntimePriorityRowKeysForItems(
  items: ReadonlyArray<SessionListIndexItem> | null | undefined,
  options: Readonly<{ enabled?: boolean }> = {},
): ReadonlySet<string> {
  const activeItems = options.enabled === false ? null : items;
  const runtimeNowMs = useSessionListRuntimePriorityNowMs(activeItems);
  const selector = React.useMemo(
    () => createSessionListRuntimePriorityRowKeysSelector(activeItems, runtimeNowMs),
    [activeItems, runtimeNowMs],
  );
  return useStorage(selector, activeItems?.length ? SESSION_LIST_RUNTIME_PRIORITY_SCOPE : EMPTY_STORAGE_SCOPE);
}

type SessionListReachabilityMetadata = Pick<NonNullable<SessionListRenderableSession['metadata']>,
  'machineId' | 'host' | 'homeDir' | 'path' | 'sessionDirectoryV1' | 'externalSessionV1'>;
export type SessionListReachabilityRenderable = Readonly<{
  id: string;
  metadata: SessionListReachabilityMetadata | null;
}>;

const SESSION_LIST_REACHABILITY_METADATA_FIELDS = [
  'machineId', 'host', 'homeDir', 'path', 'sessionDirectoryV1', 'externalSessionV1',
] as const satisfies readonly (keyof SessionListReachabilityMetadata)[];

type SessionListReachabilityItemKey = Readonly<{
  key: string;
  serverId: string;
  sessionId: string;
}>;

const emptySessionListReachabilityRenderablesByKey =
  new Map<string, SessionListReachabilityRenderable>() as ReadonlyMap<string, SessionListReachabilityRenderable>;

export function buildSessionListReachabilityRenderableKey(
  serverId: string | null | undefined,
  sessionId: string | null | undefined,
  keyParts?: NormalizedSessionListKeyParts,
): string | null {
  return buildSessionListServerScopedRowKey(serverId, sessionId, keyParts);
}

function projectSessionListReachabilityRenderable(
  renderable: SessionListRenderableSession,
  cached: SessionListReachabilityRenderable | undefined,
): SessionListReachabilityRenderable {
  if (cached?.id === renderable.id && (cached.metadata === renderable.metadata
    || (Boolean(cached.metadata) === Boolean(renderable.metadata)
      && SESSION_LIST_REACHABILITY_METADATA_FIELDS.every(field =>
        Object.is(cached.metadata?.[field], renderable.metadata?.[field]))))) {
    return cached;
  }

  const value: SessionListReachabilityRenderable = {
    id: renderable.id,
    metadata: renderable.metadata ? {
      machineId: renderable.metadata.machineId,
      host: renderable.metadata.host,
      homeDir: renderable.metadata.homeDir,
      path: renderable.metadata.path,
      sessionDirectoryV1: renderable.metadata.sessionDirectoryV1,
      externalSessionV1: renderable.metadata.externalSessionV1,
    } : null,
  };
  return value;
}

export function useSessionListReachabilityRenderablesForItems(
  items: ReadonlyArray<SessionListIndexItem> | null | undefined,
): ReadonlyMap<string, SessionListReachabilityRenderable> {
  const profileGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profileGeneration]);
  const previousItemKeys = React.useRef<SessionListReachabilityItemKey[]>(emptyArray as SessionListReachabilityItemKey[]);
  const itemKeys = React.useMemo(() => {
    if (!items || items.length === 0) {
      previousItemKeys.current = emptyArray as SessionListReachabilityItemKey[];
      return previousItemKeys.current;
    }
    const next: SessionListReachabilityItemKey[] = [];
    for (const item of items) {
      if (!item || item.type !== 'session') continue;
      const key = buildSessionListReachabilityRenderableKey(item.serverId, item.sessionId, item.keyParts);
      if (!key) continue;
      next.push({
        key,
        serverId: normalizeTrimmedString(item.serverId)!,
        sessionId: normalizeSessionId(item.sessionId)!,
      });
    }
    if (next.length === 0) {
      previousItemKeys.current = emptyArray as SessionListReachabilityItemKey[];
      return previousItemKeys.current;
    }
    const prev = previousItemKeys.current;
    if (prev.length === next.length && prev.every((entry, index) => (
      entry.key === next[index]!.key
      && entry.serverId === next[index]!.serverId
      && entry.sessionId === next[index]!.sessionId
    ))) {
      return prev;
    }
    previousItemKeys.current = next;
    return next;
  }, [items]);

  const previousMap = React.useRef(emptySessionListReachabilityRenderablesByKey);
  const selector = React.useMemo(() => {
    let previousRows: StorageState['sessionListRowsByServerId'] | undefined;
    return (state: StorageState) => {
      const previous = previousMap.current;
      // Machine/profile-independent notifications do not change this input owner.
      if (previousRows === state.sessionListRowsByServerId) return previous;
      previousRows = state.sessionListRowsByServerId;
      const next = new Map<string, SessionListReachabilityRenderable>();
      for (const itemKey of itemKeys) {
        const row = readSessionListRowForServerId(state.sessionListRowsByServerId,
          itemKey.serverId, itemKey.sessionId, resolveScopeId);
        if (row) next.set(itemKey.key, projectSessionListReachabilityRenderable(row, previous.get(itemKey.key)));
      }
      if (next.size !== previous.size || [...next].some(([key, row]) => previous.get(key) !== row)) {
        previousMap.current = next.size === 0 ? emptySessionListReachabilityRenderablesByKey : next;
      }
      return previousMap.current;
    };
  }, [itemKeys, resolveScopeId]);
  return useStorage(selector);
}

const emptySessionListRowRenderablesByKey =
  new Map<string, SessionListRenderableSession>() as ReadonlyMap<string, SessionListRenderableSession>;

export function useSessionListRowRenderablesForItems(
  items: ReadonlyArray<SessionListIndexItem> | null | undefined,
  /** A list surface's data demand: while off, the rows keep the renderables they last showed. */
  gate: ActiveSignal = ALWAYS_ACTIVE,
): ReadonlyMap<string, SessionListRenderableSession> {
  const profileGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profileGeneration]);
  const previousItemKeys = React.useRef<SessionListReachabilityItemKey[]>(emptyArray as SessionListReachabilityItemKey[]);
  const itemKeys = React.useMemo(() => {
    if (!items || items.length === 0) {
      previousItemKeys.current = emptyArray as SessionListReachabilityItemKey[];
      return previousItemKeys.current;
    }
    const next: SessionListReachabilityItemKey[] = [];
    for (const item of items) {
      if (!item || item.type !== 'session') continue;
      const key = buildSessionListReachabilityRenderableKey(item.serverId, item.sessionId, item.keyParts);
      if (!key) continue;
      next.push({
        key,
        serverId: normalizeTrimmedString(item.serverId)!,
        sessionId: normalizeSessionId(item.sessionId)!,
      });
    }
    if (next.length === 0) {
      previousItemKeys.current = emptyArray as SessionListReachabilityItemKey[];
      return previousItemKeys.current;
    }
    const prev = previousItemKeys.current;
    if (prev.length === next.length && prev.every((entry, index) => (
      entry.key === next[index]!.key
      && entry.serverId === next[index]!.serverId
      && entry.sessionId === next[index]!.sessionId
    ))) {
      return prev;
    }
    previousItemKeys.current = next;
    return next;
  }, [items]);

  const previousProjectors = React.useRef(new Map<string, ReturnType<typeof createSessionListRowRenderableProjector>>());
  const projectors = React.useMemo(() => {
    // Keep progress history only for this mounted reader's current addresses.
    // Removing an item drops its projector; missing rows clear it on selection.
    const next = new Map<string, ReturnType<typeof createSessionListRowRenderableProjector>>();
    for (const item of itemKeys) {
      next.set(item.key, previousProjectors.current.get(item.key) ?? createSessionListRowRenderableProjector());
    }
    previousProjectors.current = next;
    return next;
  }, [itemKeys]);

  const subscriptionPaths = React.useMemo(
    () => buildSessionListRowLeafSubscriptionPaths(itemKeys, resolveScopeId),
    [itemKeys, resolveScopeId],
  );
  const store = getStorage();
  const subscribeRows = React.useCallback((listener: () => void) => {
    if (subscriptionPaths.length === 0) return () => {};
    const leaveRows = subscribeStoragePaths(subscriptionPaths, event => {
      if (event.kind === 'state') listener();
    });
    const leaveHeldReviews = actionOperationStore.subscribe(listener);
    return () => { leaveRows(); leaveHeldReviews(); };
  }, [subscriptionPaths]);
  const previousMap = React.useRef(emptySessionListRowRenderablesByKey);
  const select = React.useMemo(() => {
    let previousRows: StorageState['sessionListRowsByServerId'] | undefined;
    let previousArchiveOperations: StorageState['sessionArchiveOperations'] | undefined;
    let previousOpenApprovals: readonly SessionOpenApproval[] | undefined;
    return (state: StorageState) => {
      const previous = previousMap.current;
      const openApprovals = readSessionOpenApprovals(state);
      if (itemKeys.length === 0) {
        previousRows = state.sessionListRowsByServerId;
        previousArchiveOperations = state.sessionArchiveOperations;
        previousMap.current = emptySessionListRowRenderablesByKey;
        return emptySessionListRowRenderablesByKey;
      }
      if (previousRows === state.sessionListRowsByServerId
        && previousArchiveOperations === state.sessionArchiveOperations
        && previousOpenApprovals === openApprovals) {
        return previous;
      }
      previousRows = state.sessionListRowsByServerId;
      previousArchiveOperations = state.sessionArchiveOperations;
      previousOpenApprovals = openApprovals;
      const next = new Map<string, SessionListRenderableSession>();
      for (const itemKey of itemKeys) {
        const row = readSessionListRowForServerId(
          state.sessionListRowsByServerId,
          itemKey.serverId,
          itemKey.sessionId,
          resolveScopeId,
        );
        const projected = projectSessionArchiveRow(projectSessionOpenApprovalRow(projectors.get(itemKey.key)!(row),
          readSessionOpenApproval(state, itemKey, resolveScopeId)),
          readSessionArchivePending(state, { serverId: itemKey.serverId, sessionId: itemKey.sessionId }, resolveScopeId));
        if (!projected) continue;
        next.set(itemKey.key, projected);
      }

      if (next.size !== previous.size || [...next].some(([key, row]) => previous.get(key) !== row)) {
        previousMap.current = next.size === 0 ? emptySessionListRowRenderablesByKey : next;
      }
      return previousMap.current;
    };
  }, [itemKeys, projectors, resolveScopeId]);
  return useActiveGatedExternalStore(gate, subscribeRows, () => select(store.getState()));
}

const EMPTY_SESSION_LIST_INDEX_BY_SERVER_ID: Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>> = {};

function normalizeSelectedSessionListServerIds(serverIds: ReadonlyArray<string> | null | undefined): string[] {
  if (!Array.isArray(serverIds)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const rawServerId of serverIds) {
    const serverId = String(rawServerId ?? '').trim();
    if (!serverId || seen.has(serverId)) continue;
    seen.add(serverId);
    out.push(serverId);
  }
  return out;
}

function selectSelectedSessionListIndexSource(
  indexByServerId: Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>>,
  selectedServerIds: ReadonlyArray<string> | null,
  resolveScopeId: ReturnType<typeof captureServerProfileScopeResolver>,
): Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>> {
  if (selectedServerIds === null) return indexByServerId;
  if (selectedServerIds.length === 0) return EMPTY_SESSION_LIST_INDEX_BY_SERVER_ID;
  const selected: Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined> = {};
  for (const serverId of selectedServerIds) {
    const resolvedServerId = resolveSessionListHomeKey(indexByServerId, serverId, resolveScopeId);
    if (!resolvedServerId) continue;
    selected[resolvedServerId] = indexByServerId[resolvedServerId] ?? null;
  }
  return Object.keys(selected).length > 0 ? selected : EMPTY_SESSION_LIST_INDEX_BY_SERVER_ID;
}

function mergeRetainedSessionArchiveRowsIntoIndex(params: Readonly<{
  state: StorageState;
  source: Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>>;
  retained: readonly Readonly<{ serverId: string; sessionId: string }>[];
  retainedRows: readonly (SessionListRenderableSession | null)[];
  layoutV1: StorageState['settings']['sessionListLayoutV1'];
  resolveScopeId: ReturnType<typeof captureServerProfileScopeResolver>;
}>): Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>> {
  const { state, source, retained, retainedRows, layoutV1, resolveScopeId } = params;
  if (retained.length === 0) return source;
  const retainedByServerId = new Map<string, SessionListRenderableSession[]>();
  for (let index = 0; index < retained.length; index += 1) {
    const operation = retained[index]!;
    const retainedRow = retainedRows[index];
    if (!retainedRow) continue;
    const serverId = resolveSessionListHomeKey(source, operation.serverId, resolveScopeId)
      ?? resolveScopeId(operation.serverId);
    const previousIndex = source[serverId] ?? [];
    if (previousIndex.some(item => item.type === 'session' && item.sessionId === operation.sessionId)) continue;
    const rows = retainedByServerId.get(serverId) ?? [];
    rows.push(retainedRow);
    retainedByServerId.set(serverId, rows);
  }
  if (retainedByServerId.size === 0) return source;
  const result = { ...source };
  for (const [serverId, rows] of retainedByServerId) {
    const previousIndex = source[serverId] ?? [];
    const candidates: Record<string, SessionListRenderableSession> = {};
    for (const item of previousIndex) {
      if (item.type !== 'session') continue;
      const row = readSessionListRowForServerId(state.sessionListRowsByServerId, serverId, item.sessionId, resolveScopeId);
      if (row) candidates[item.sessionId] = row;
    }
    for (const row of rows) candidates[row.id] = projectSessionArchiveRow(row, true)!;
    const machineKey = resolveSessionListHomeKey(state.machineListByServerId, serverId, resolveScopeId) ?? serverId;
    result[serverId] = buildSessionListIndexWithServerScope({
      sessions: candidates,
      machines: resolveSessionListMachineDisplaysForServer(state, machineKey),
      layoutV1, previousIndex,
      serverScope: { serverId, serverName: resolveHomeListDisplayLabel(getServerProfileById(serverId), serverId) },
    });
  }
  return result;
}

function selectMissingRetainedSessionArchiveOperations(
  state: StorageState,
  source: Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>>,
  selectedServerIds: ReadonlyArray<string> | null,
  resolveScopeId: ReturnType<typeof captureServerProfileScopeResolver>,
) {
  return readSessionArchiveOperationsForServers(state, selectedServerIds, resolveScopeId).filter(operation => {
    const key = resolveSessionListHomeKey(source, operation.serverId, resolveScopeId);
    return !key || !source[key]?.some(item => item.type === 'session' && item.sessionId === operation.sessionId);
  });
}

function readRetainedSessionArchiveRows(
  state: StorageState,
  retained: readonly Readonly<{ serverId: string; sessionId: string }>[],
  resolveScopeId: ReturnType<typeof captureServerProfileScopeResolver>,
): (SessionListRenderableSession | null)[] {
  return retained.map(operation => readSessionListRowForServerId(
    state.sessionListRowsByServerId, operation.serverId, operation.sessionId, resolveScopeId));
}

/**
 * Project the selected Homes' session list index including any retained pending
 * archive/restore rows that the list still displays. Shared by the list hook and
 * scalar summary selectors so they never disagree.
 */
export function selectSessionListIndexByServerId(
  state: StorageState,
  serverIds?: ReadonlyArray<string>,
): Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>> {
  const resolveScopeId = captureServerProfileScopeResolver();
  const selectedServerIds = Array.isArray(serverIds) ? normalizeSelectedSessionListServerIds(serverIds) : null;
  const source = selectSelectedSessionListIndexSource(
    state.sessionListIndexByServerId ?? EMPTY_SESSION_LIST_INDEX_BY_SERVER_ID,
    selectedServerIds,
    resolveScopeId,
  );
  const retained = selectMissingRetainedSessionArchiveOperations(state, source, selectedServerIds, resolveScopeId);
  if (retained.length === 0) return source;
  const retainedRows = readRetainedSessionArchiveRows(state, retained, resolveScopeId);
  return mergeRetainedSessionArchiveRowsIntoIndex({
    state,
    source,
    retained,
    retainedRows,
    layoutV1: state.settings.sessionListLayoutV1,
    resolveScopeId,
  });
}

export function useSessionListIndexByServerId(
  serverIds?: ReadonlyArray<string>,
): Readonly<Record<string, ReadonlyArray<SessionListIndexItem> | null | undefined>> {
  const hasExplicitServerSelection = Array.isArray(serverIds);
  const serverIdsKey = hasExplicitServerSelection ? serverIds.join('\u0001') : null;
  const selectedServerIds = React.useMemo(
    () => hasExplicitServerSelection ? normalizeSelectedSessionListServerIds(serverIds) : [],
    [hasExplicitServerSelection, serverIds, serverIdsKey],
  );

  const source = useStorage(useShallow((state) => selectSelectedSessionListIndexSource(
    state.sessionListIndexByServerId ?? EMPTY_SESSION_LIST_INDEX_BY_SERVER_ID,
    hasExplicitServerSelection ? selectedServerIds : null,
    captureServerProfileScopeResolver(),
  )));
  const retained = useStorage(useShallow(state => selectMissingRetainedSessionArchiveOperations(
    state, source, hasExplicitServerSelection ? selectedServerIds : null, captureServerProfileScopeResolver(),
  )));
  const retainedRows = useStorage(useShallow(state => readRetainedSessionArchiveRows(
    state, retained, captureServerProfileScopeResolver(),
  )));
  const retainedMachines = useStorage(useShallow(state => {
    const resolveScopeId = captureServerProfileScopeResolver();
    return retained.map(operation => {
      const key = resolveSessionListHomeKey(state.machineListByServerId, operation.serverId, resolveScopeId) ?? operation.serverId;
      return state.machineListByServerId[key] ?? state.machineDisplayById;
    });
  }));
  const layoutV1 = useSetting('sessionListLayoutV1');
  return React.useMemo(() => {
    void retainedMachines;
    return mergeRetainedSessionArchiveRowsIntoIndex({
      state: getStorage().getState(),
      source,
      retained,
      retainedRows,
      layoutV1,
      resolveScopeId: captureServerProfileScopeResolver(),
    });
    // Raw index changes own ordinary structural invalidation. Retained rows and
    // Home machine inputs add only the missing pending candidates above.
  }, [source, retained, retainedRows, retainedMachines, layoutV1]);
}

export function useSessionFolderAssignment(serverId: string | null | undefined, sessionId: string): string | null {
  const assignmentKey = buildSessionFolderAssignmentKey(serverId, sessionId);
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ sessionOrganizationFolderAssignmentsBySessionKey: [assignmentKey] }),
    [assignmentKey],
  );
  return useStorage(
    (state) => state.sessionOrganizationFolderAssignmentsBySessionKey[assignmentKey]?.folderId ?? null,
    scope,
  );
}

const sessionFolderAssignmentsProjectionCache = new WeakMap<
  StorageState['sessionOrganizationFolderAssignmentsBySessionKey'],
  Record<string, string | null>
>();

function projectSessionFolderAssignmentValues(
  assignments: StorageState['sessionOrganizationFolderAssignmentsBySessionKey'],
): Record<string, string | null> {
  const cached = sessionFolderAssignmentsProjectionCache.get(assignments);
  if (cached) return cached;
  const projected = Object.fromEntries(
    Object.entries(assignments).map(([key, assignment]) => [key, assignment.folderId]),
  );
  sessionFolderAssignmentsProjectionCache.set(assignments, projected);
  return projected;
}

export function useSessionFolderAssignmentsBySessionKey(): Record<string, string | null> {
  return useStorage(useShallow((state) => projectSessionFolderAssignmentValues(
    state.sessionOrganizationFolderAssignmentsBySessionKey,
  )));
}

type SessionOrganizationProjectionCache = {
  inputs: WeakMap<object, SessionOrganizationProjectionCache>;
  projections?: Map<string, SessionOrganizationProjection>;
};

// The tuple of admitted input identities owns shared projection reuse. Every
// edge is weak: a different Home's projection cannot root obsolete full maps
// after Session organization changes or Account/Home retirement.
const sessionOrganizationProjectionCache: SessionOrganizationProjectionCache = { inputs: new WeakMap() };

export function readSessionOrganizationProjectionCached(
  state: StorageState,
  serverId: string,
): SessionOrganizationProjection {
  let cache = sessionOrganizationProjectionCache;
  for (const input of [
    state.sessionOrganizationSchemaVersionByServerId,
    state.sessionOrganizationSnapshotVersionByServerId,
    state.sessionOrganizationFolderAssignmentsCompleteByServerId,
    state.sessionOrganizationPinsBySessionKey,
    state.sessionOrganizationFoldersByFolderKey,
    state.sessionOrganizationFolderAssignmentsBySessionKey,
    state.sessionOrganizationTagsByTagKey,
    state.sessionOrganizationTagAssignmentsBySessionKey,
    state.sessionOrganizationAttentionStandingsBySessionKey,
    state.sessionOrganizationAppearancesBySessionKey,
    state.sessionOrganizationSessionAppearancesSupportedByServerId,
    state.sessionOrganizationOrderEntriesByScopeKey,
    state.sessionOrganizationLabelsByLabelKey,
  ]) {
    let next = cache.inputs.get(input);
    if (!next) {
      next = { inputs: new WeakMap() };
      cache.inputs.set(input, next);
    }
    cache = next;
  }
  const cached = cache.projections?.get(serverId);
  if (cached) return cached;

  const value = buildSessionOrganizationProjection({
    schemaVersionByServerId: state.sessionOrganizationSchemaVersionByServerId,
    snapshotVersionByServerId: state.sessionOrganizationSnapshotVersionByServerId,
    folderAssignmentsCompleteByServerId: state.sessionOrganizationFolderAssignmentsCompleteByServerId,
    pinsBySessionKey: state.sessionOrganizationPinsBySessionKey,
    foldersByFolderKey: state.sessionOrganizationFoldersByFolderKey,
    folderAssignmentsBySessionKey: state.sessionOrganizationFolderAssignmentsBySessionKey,
    tagsByTagKey: state.sessionOrganizationTagsByTagKey,
    tagAssignmentsBySessionKey: state.sessionOrganizationTagAssignmentsBySessionKey,
    attentionStandingsBySessionKey: state.sessionOrganizationAttentionStandingsBySessionKey,
    appearancesBySessionKey: state.sessionOrganizationAppearancesBySessionKey,
    sessionAppearancesSupportedByServerId: state.sessionOrganizationSessionAppearancesSupportedByServerId,
    orderEntriesByScopeKey: state.sessionOrganizationOrderEntriesByScopeKey,
    labelsByLabelKey: state.sessionOrganizationLabelsByLabelKey,
  }, serverId);
  cache.projections ??= new Map();
  cache.projections.set(serverId, value);
  return value;
}

export function useSessionOrganizationProjection(serverId: string | null | undefined): SessionOrganizationProjection | null {
  const normalizedServerId = String(serverId ?? '').trim();
  return useStorage(useShallow((state) => {
    if (!normalizedServerId) return null;
    return readSessionOrganizationProjectionCached(state, normalizedServerId);
  }));
}

const EMPTY_SESSION_ORGANIZATION_PROJECTIONS_BY_SERVER_ID: Readonly<Record<string, SessionOrganizationProjection>> = Object.freeze({});

/**
 * The canonical multi-Home organization projection selector. Every value is
 * produced by the same cache as the single-Home hook, so mounted list filters
 * do not create another organization-state owner.
 */
export function useSessionOrganizationProjections(
  serverIds: readonly string[],
): Readonly<Record<string, SessionOrganizationProjection>> {
  return useStorage(useShallow((state) => {
    const projections = buildSessionOrganizationProjections(
      serverIds,
      (serverId) => readSessionOrganizationProjectionCached(state, serverId),
    );
    return Object.keys(projections).length > 0
      ? projections
      : EMPTY_SESSION_ORGANIZATION_PROJECTIONS_BY_SERVER_ID;
  }));
}

export function useSessionOrganizationSnapshotVersions(serverId: string | null | undefined): Readonly<{
  schemaVersion: number | null;
  version: number | null;
}> {
  const normalizedServerId = String(serverId ?? '').trim();
  return useStorage(useShallow((state) => ({
    schemaVersion: normalizedServerId ? state.sessionOrganizationSchemaVersionByServerId[normalizedServerId] ?? null : null,
    version: normalizedServerId ? state.sessionOrganizationSnapshotVersionByServerId[normalizedServerId] ?? null : null,
  })));
}

const EMPTY_MACHINE_DISPLAY_BY_ID: Record<string, MachineDisplayRenderable> = {};
const EMPTY_MACHINE_DISPLAYS_BY_SERVER_ID: Readonly<Record<string, Record<string, MachineDisplayRenderable>>> = Object.freeze({});
const EMPTY_MACHINE_DISPLAY_NAMES: Readonly<Record<string, string>> = Object.freeze({});
const MACHINE_DISPLAY_SCOPE: StorageSubscriptionScope = Object.freeze({ machineDisplayById: true });
const MACHINE_INVENTORY_SCOPE: StorageSubscriptionScope = Object.freeze({
  machines: true,
  machineListByServerId: true,
  machineListStatusByServerId: true,
  profileScope: true,
});
const HIDDEN_MACHINE_INVENTORY_SCOPE: StorageSubscriptionScope = Object.freeze({
  machines: [],
  machineListByServerId: [],
  machineListStatusByServerId: [],
  machineRecordsByServerId: [],
  machineDisplayById: [],
  profileScope: true,
});
const MACHINES_ONLY_SCOPE: StorageSubscriptionScope = Object.freeze({ machines: true });
const SESSION_ROW_FACTS_SCOPE: StorageSubscriptionScope = Object.freeze({ sessions: true, isDataReady: true });
const MACHINE_LIST_BY_SERVER_SCOPE: StorageSubscriptionScope = Object.freeze({ machineListByServerId: true });
const MACHINE_LIST_BY_SERVER_PRESENTED_SCOPE: StorageSubscriptionScope = Object.freeze({
  machineListByServerId: true,
  profileScope: true,
});
const EMPTY_SERVER_SCOPED_MACHINE_TARGETS: readonly ServerScopedMachineRecordTarget[] = Object.freeze([]);
const readEmptyMachineDisplayNames = (): Readonly<Record<string, string>> => EMPTY_MACHINE_DISPLAY_NAMES;

export function useMachineDisplayById<T>(select: (machines: Record<string, MachineDisplayRenderable>) => T, machineIds?: readonly string[]): T;
export function useMachineDisplayById(): Record<string, MachineDisplayRenderable>;
export function useMachineDisplayById<T>(
  select?: (machines: Record<string, MachineDisplayRenderable>) => T,
  machineIds?: readonly string[],
) {
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => (machineIds !== undefined ? { machineDisplayById: machineIds } : MACHINE_DISPLAY_SCOPE),
    [machineIds],
  );
  return useStorage(useShallow((state) => {
    const machines = state.machineDisplayById ?? EMPTY_MACHINE_DISPLAY_BY_ID;
    return select ? select(machines) : machines;
  }), scope);
}

/**
 * Home-scoped display inventory: daemon content and heartbeat clocks have their own subscribers. `machineIds` keeps
 * only those Machines (one Machine's page), so the rest of the fleet changing publishes nothing to it.
 */
export function useMachineDisplaysByServerId(serverIds: readonly string[], options?: Readonly<{ machineIds?: readonly string[] }>): Readonly<Record<string, Record<string, MachineDisplayRenderable>>> {
  const onlyKey = options?.machineIds ? [...new Set(options.machineIds)].sort().join('\n') : null;
  const serverIdsCount = serverIds.length;
  const serverIdsKey = serverIdsCount > 0 ? serverIds.join('\u0000') : '';
  const profilesGeneration = useServerProfilesGeneration(serverIdsCount > 0);
  const homeKeys = React.useMemo<readonly string[]>(() => {
    if (serverIdsCount === 0) return emptyArray as readonly string[];
    const keys = new Set<string>();
    for (const serverId of serverIdsKey.split('\u0000')) {
      for (const key of resolveSessionListHomeSubscriptionKeys(serverId)) {
        keys.add(key);
      }
    }
    return keys.size > 0 ? [...keys] : emptyArray as readonly string[];
  }, [profilesGeneration, serverIdsCount, serverIdsKey]);
  const hasHomeKeys = homeKeys.length > 0;
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => (hasHomeKeys ? { profileScope: true, machineListByServerId: homeKeys } : EMPTY_STORAGE_SCOPE),
    [hasHomeKeys, homeKeys],
  );
  const select = React.useMemo(() => {
    const only = onlyKey === null ? null : new Set(onlyKey ? onlyKey.split('\n') : []);
    const heldByServer = new Map<string, Readonly<{
      machines: Machine[] | null;
      displays: Record<string, MachineDisplayRenderable>;
    }>>();
    return (state: StorageState) => {
      if (serverIds.length === 0) return EMPTY_MACHINE_DISPLAYS_BY_SERVER_ID;
      if (!hasHomeKeys) {
        const next: Record<string, Record<string, MachineDisplayRenderable>> = {};
        for (const serverId of serverIds) next[serverId] = EMPTY_MACHINE_DISPLAY_BY_ID;
        return next;
      }
      const next: Record<string, Record<string, MachineDisplayRenderable>> = {};
      for (const serverId of serverIds) {
        const machines = readMachineListForServer(state, serverId);
        const held = heldByServer.get(serverId);
        if (held?.machines === machines) {
          next[serverId] = held.displays;
          continue;
        }
        const displays: Record<string, MachineDisplayRenderable> = {};
        for (const machine of selectVisibleMachines(machines) ?? []) {
          if (only && !only.has(machine.id)) continue;
          const display = buildMachineDisplayRenderableFromMachine(machine);
          const previous = held?.displays[machine.id];
          if (previous && areMachineDisplaySemanticsEqual(previous, display)) {
            linkMachineActivity(display, previous);
            displays[machine.id] = previous;
          } else displays[machine.id] = display;
        }
        const value = held && shallow(held.displays, displays) ? held.displays : displays;
        heldByServer.set(serverId, { machines, displays: value });
        next[serverId] = value;
      }
      return next;
    };
  }, [hasHomeKeys, serverIds, onlyKey]);
  return usePresentedMachineInventory(select, true, undefined, scope);
}

/** The display names of an already-bounded machine set, read once from a store snapshot. */
export function readMachineDisplayNamesById(
  state: Readonly<{ machineDisplayById?: StorageState['machineDisplayById'] }> & Partial<Pick<StorageState,
    'machines' | 'machineListByServerId' | 'machineRecordsByServerId' | 'machineListStatusByServerId'>>,
  machineIds: readonly string[],
  serverId?: string,
  inventory?: readonly Machine[],
): Record<string, string> {
  const names: Record<string, string> = {};
  const scopedState = serverId === undefined ? null : { machines: state.machines ?? {}, machineListByServerId: state.machineListByServerId,
    machineRecordsByServerId: state.machineRecordsByServerId, machineListStatusByServerId: state.machineListStatusByServerId };
  for (const machineId of machineIds) {
    // The name the Machine list shows, same-named Machines told apart (R3-3); none while it has nothing to show.
    const machine = scopedState ? resolveServerScopedMachine(scopedState, serverId, machineId)
      : state.machineDisplayById?.[machineId];
    const name = readDisplayedMachineName(machine, inventory);
    if (name) names[machineId] = name;
  }
  return names;
}

/** Subscribe only to display-name changes for an already-bounded machine set. */
export function useMachineDisplayNamesById(machineIds: readonly (string | undefined)[],
  options: Readonly<{ serverId?: string; presented?: boolean }> = {},
): Readonly<Record<string, string>> {
  const normalizedIdsKey = [...new Set(machineIds.map((id) => id?.trim() ?? '').filter(Boolean))].sort().join('\u0000');
  const normalizedIds = React.useMemo(
    () => (normalizedIdsKey ? normalizedIdsKey.split('\u0000') : emptyArray as readonly string[]),
    [normalizedIdsKey],
  );
  const presented = options.presented !== false;
  const serverId = options.serverId;
  const historicalTargets = React.useMemo(
    () => (presented && normalizedIds.length > 0
      ? normalizedIds.map((machineId) => ({ serverId, machineId }))
      : EMPTY_SERVER_SCOPED_MACHINE_TARGETS),
    [normalizedIds, presented, serverId],
  );
  const selectHistoricalDemand = React.useCallback((state: StorageState) => (presented && normalizedIds.length > 0
    ? normalizedIds.filter(id => resolveServerScopedMachine(state, serverId, id)?.historicalContentOmitted)
    : emptyArray as readonly string[]), [normalizedIds, presented, serverId]);
  const historicalDemand = useServerScopedMachineRecordSelection(historicalTargets, selectHistoricalDemand);
  useHistoricalMachineContent(serverId, presented ? historicalDemand : undefined);

  const inventoryOwner = machineInventoryPresentation(getStorage());
  const select = React.useCallback((state: StorageState) => {
    if (normalizedIds.length === 0) return EMPTY_MACHINE_DISPLAY_NAMES;
    const inventory = serverId === undefined ? undefined
      : inventoryOwner.home(state, serverId, 'name') ?? [];
    return readMachineDisplayNamesById(state, normalizedIds, serverId, inventory);
  }, [inventoryOwner, normalizedIds, serverId]);
  const serverScopedTargets = React.useMemo(
    () => (presented && serverId !== undefined && normalizedIds.length > 0
      ? normalizedIds.map((machineId) => ({ serverId, machineId }))
      : EMPTY_SERVER_SCOPED_MACHINE_TARGETS),
    [normalizedIds, presented, serverId],
  );
  const presentedServerScopedSelect = React.useMemo(
    () => createPresentedMachineInventorySelector(select, presented),
    [presented, select],
  );
  const serverScopedNames = useServerScopedMachineRecordSelection(
    serverScopedTargets,
    serverId !== undefined ? presentedServerScopedSelect : readEmptyMachineDisplayNames,
    true,
  );
  const activeNames = usePresentedMachineInventory(
    serverId === undefined ? select : readEmptyMachineDisplayNames,
    serverId === undefined && normalizedIds.length > 0 ? presented : false,
    undefined,
    serverId === undefined && normalizedIds.length > 0 ? MACHINE_DISPLAY_SCOPE : EMPTY_STORAGE_SCOPE,
  );
  return serverId !== undefined ? serverScopedNames : activeNames;
}

const noopSessionServerIdSubscribe = () => () => {};
const readNullSessionServerId = () => null;

export function useSessionServerId(sessionId: string, enabled = true): string | null {
    const normalizedSessionId = normalizeSessionId(sessionId);
    const store = getStorage();
    const getSnapshot = React.useCallback(() => {
      const state = store.getState();
      return resolveSessionListLookupSessionServerScopeFromState({
        sessions: state.sessions as Record<string, { serverId?: unknown } | null>,
        sessionListIndexByServerId: state.sessionListIndexByServerId,
        sessionListRowsByServerId: state.sessionListRowsByServerId,
        ordinarySessionListMembershipByServerId: state.ordinarySessionListMembershipByServerId,
        concurrentSessionListCacheByServerId: state.concurrentSessionListCacheByServerId,
      }, normalizedSessionId)?.serverId ?? null;
    }, [normalizedSessionId, store]);
    const subscribe = React.useCallback((listener: () => void) => store.subscribe(listener, {
      sessions: true, sessionListIndexByServerId: true, sessionListRowsByServerId: true,
      ordinarySessionListMembershipByServerId: true, concurrentSessionListCacheByServerId: true,
    }), [store]);
    return React.useSyncExternalStore(
      enabled ? subscribe : noopSessionServerIdSubscribe,
      enabled ? getSnapshot : readNullSessionServerId,
      enabled ? getSnapshot : readNullSessionServerId,
    );
}

function resolveSessionLastMobileSurfacePersistenceKeysFromState(
  state: Pick<StorageState, 'profileScope' | 'sessions' | 'sessionListIndexByServerId' | 'sessionListRowsByServerId' | 'ordinarySessionListMembershipByServerId' | 'concurrentSessionListCacheByServerId'>,
  sessionId: string,
  activeServerId: string | null | undefined,
  explicitServerId?: string | null,
): SessionMobileSurfacePersistenceKeys | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  if (!normalizedSessionId) return null;
  const resolvedExplicitServerId = normalizeTrimmedString(explicitServerId);
  const resolvedServerId = resolvedExplicitServerId
    || (resolveSessionListLookupSessionServerScopeFromState({
      sessions: state.sessions as Record<string, { serverId?: unknown } | null>,
      sessionListIndexByServerId: state.sessionListIndexByServerId,
      sessionListRowsByServerId: state.sessionListRowsByServerId,
      ordinarySessionListMembershipByServerId: state.ordinarySessionListMembershipByServerId,
      concurrentSessionListCacheByServerId: state.concurrentSessionListCacheByServerId,
    }, normalizedSessionId)?.serverId ?? null);
  return resolveSessionMobileSurfacePersistenceKeys({
    sessionId: normalizedSessionId,
    activeScope: state.profileScope,
    activeServerId,
    targetServerId: resolvedServerId,
  });
}

function resolveProjectLastMobileSurfaceStorageKeyFromState(
  state: Pick<StorageState, 'profileScope' | 'projectAccountRows'>,
  workspaceRefId: string,
  activeServerId: string | null | undefined,
  explicitServerId?: string | null,
): string | null {
  return resolveProjectMobileSurfaceStorageKey({
    workspaceRefs: readProjectWorkspaceRefs(state),
    workspaceRefId,
    activeScope: state.profileScope,
    activeServerId,
    targetServerId: explicitServerId,
  });
}

const emptyArray: unknown[] = emptySessionMessagesSnapshot;
const emptyRecord: Record<string, any> = {};
const emptyReviewCommentDrafts: ReviewCommentDraft[] = [];
const emptyOpenApprovalSessionReferences: ReadonlyArray<OpenApprovalSessionReference> = Object.freeze([]);
const emptyOpenApprovalArtifactsForSession: ReadonlyArray<OpenApprovalAttentionArtifactForSession> = Object.freeze([]);

type UseSessionMessagesOptions = Readonly<{
  enabled?: boolean;
  /**
   * False for readers that never present streamed agent text (tool/user/structure facts): they then
   * follow `transcriptStructureVersion` and skip text-only deltas, exactly like `useSessionMessagesById`.
   */
  textUpdates?: boolean;
}>;

type SessionSubagentSourceMessagesCacheEntry = Readonly<{
  sourceVersion: number;
  projection: SubagentSourceMessageProjection;
}>;

const sessionSubagentSourceMessagesCache = new Map<string, SessionSubagentSourceMessagesCacheEntry>();

export function clearSessionMessageDerivedCachesForServerScopeReset(): void {
  sessionMessagesArrayCache.clear();
  sessionSubagentSourceMessagesCache.clear();
  clearAllSessionTranscriptDerivedCaches();
}

// Transcript memory release seam: these module caches root a session's materialized
// Message objects (the array cache also keeps a ref to the whole messagesById record),
// so `evictSessionMessages`/`deleteSession` must clear them alongside the store entry.
registerSessionTranscriptDerivedCacheClear((sessionId) => {
  sessionMessagesArrayCache.delete(sessionId);
  sessionSubagentSourceMessagesCache.delete(sessionId);
});

function trimSessionSubagentSourceMessagesCache(): void {
  while (sessionSubagentSourceMessagesCache.size > SESSION_MESSAGES_ARRAY_CACHE_MAX) {
    const oldestKey = sessionSubagentSourceMessagesCache.keys().next().value;
    if (typeof oldestKey !== 'string') break;
    sessionSubagentSourceMessagesCache.delete(oldestKey);
  }
}

export function useSessionSubagentSourceMessages(sessionId: string): readonly Message[] {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage((state) => {
    const session = state.sessionMessages[normalizedSessionId];
    if (!session) return emptyArray as any as readonly Message[];

    const sourceVersion = typeof session.subagentSourceVersion === 'number' && Number.isFinite(session.subagentSourceVersion)
      ? Math.trunc(session.subagentSourceVersion)
      : session.messagesVersion;
    const cached = sessionSubagentSourceMessagesCache.get(normalizedSessionId);
    if (cached && cached.sourceVersion === sourceVersion) {
      sessionSubagentSourceMessagesCache.delete(normalizedSessionId);
      sessionSubagentSourceMessagesCache.set(normalizedSessionId, cached);
      return cached.projection.messages;
    }

    const sourceMessages: Message[] = [];
    const ids = session.messageIdsOldestFirst;
    const orderedMessages = Array.isArray(ids) && ids.length > 0
      ? ids.map((id) => session.messagesById[id]).filter((message): message is Message => message != null)
      : sortTranscriptMessagesOldestFirst(Object.values(session.messagesById ?? {}));

    for (const message of orderedMessages) {
      if (!shouldIncludeSubagentSourceMessage(message)) continue;
      sourceMessages.push(message);
    }

    const projection = reconcileSubagentSourceMessageProjection(sourceMessages, cached?.projection);
    const next = { sourceVersion, projection } satisfies SessionSubagentSourceMessagesCacheEntry;
    sessionSubagentSourceMessagesCache.delete(normalizedSessionId);
    sessionSubagentSourceMessagesCache.set(normalizedSessionId, next);
    trimSessionSubagentSourceMessagesCache();
    return next.projection.messages;
  }, { sessionMessages: [normalizedSessionId] });
}

const sortedValuesByUpdatedAtDescendingCache = new WeakMap<object, readonly { updatedAt: number }[]>();

function sortValuesByUpdatedAtDescending<T extends { updatedAt: number }>(values: Record<string, T>): T[] {
  const cached = sortedValuesByUpdatedAtDescendingCache.get(values) as T[] | undefined;
  if (cached) return cached;
  const sorted = Object.values(values).sort((left, right) => right.updatedAt - left.updatedAt);
  sortedValuesByUpdatedAtDescendingCache.set(values, sorted);
  return sorted;
}

export function useSessionReviewFollowUps(
  sessionId: string,
  parentKeys: readonly (string | null)[],
  enabled = true,
): readonly (readonly ReviewFollowUpEntry[])[] {
  const id = normalizeSessionId(sessionId);
  const subscribed = enabled && id.length > 0 && parentKeys.some(key => key !== null);
  return useStorage(useShallow(state => selectReviewFollowUps(
    subscribed ? state.sessionMessages[id]?.reviewFollowUpsByParent : undefined, parentKeys,
  )), { sessionMessages: subscribed ? [id] : [] });
}

export function useSessionMessages(
  sessionId: string,
  options?: UseSessionMessagesOptions,
): { messages: Message[]; isLoaded: boolean } {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const enabled = options?.enabled !== false;
  // IMPORTANT:
  // Do not derive new arrays inside the Zustand selector. React 18 can call getSnapshot twice, and if the
  // selector allocates new references for unchanged store state it can trigger:
  // - "The result of getSnapshot should be cached…"
  // - "Maximum update depth exceeded"
  //
  // Subscribe to stable primitives instead (ids + version), then derive via useMemo.
  const textUpdates = options?.textUpdates !== false;
  const { ids, isLoaded } = useSessionTranscriptIds(normalizedSessionId, enabled);
  const messagesById = useSessionMessagesById(normalizedSessionId, enabled, { textUpdates });
  const version = useSessionMessagesVersion(normalizedSessionId, enabled, { textUpdates });

  const messages = React.useMemo(() => enabled
    ? readSessionMessagesSnapshot(normalizedSessionId, ids, messagesById, version, isLoaded)
    : emptyArray as Message[], [enabled, ids, isLoaded, messagesById, normalizedSessionId, version]);

  return React.useMemo(() => ({ messages, isLoaded }), [isLoaded, messages]);
}

/** Whether the Session's transcript has been read at least once; a boolean subscription, no ids. */
export function useSessionTranscriptLoaded(sessionId: string): boolean {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage((state) => state.sessionMessages[normalizedSessionId]?.isLoaded ?? false, { sessionMessages: [normalizedSessionId] });
}

export function useSessionTranscriptIds(sessionId: string, enabled: boolean = true): { ids: string[]; isLoaded: boolean } {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const snapshot = useStorage(
    useShallow((state) => {
      if (!enabled) {
        return {
          committedIds: emptyArray as any as string[],
          isLoaded: false,
        };
      }
      const session = state.sessionMessages[normalizedSessionId];
      return {
        committedIds: session?.messageIdsOldestFirst ?? (emptyArray as any as string[]),
        isLoaded: session?.isLoaded ?? false,
      };
    }), { sessionMessages: enabled ? [normalizedSessionId] : [] }
  );
  return React.useMemo(
    () => ({ ids: snapshot.committedIds as string[], isLoaded: snapshot.isLoaded }),
    [snapshot.committedIds, snapshot.isLoaded],
  );
}

/**
 * Whether the Session's transcript holds committed messages, and whether it has loaded. A reader that decides only
 * on emptiness (show the timeline or a placeholder) subscribes here, so a message arriving in a non-empty transcript
 * publishes nothing to it; `useSessionTranscriptIds` re-publishes on every arrival.
 */
export function useSessionTranscriptCommittedPresence(sessionId: string): Readonly<{ hasCommittedMessages: boolean; isLoaded: boolean }> {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    useShallow((state) => {
      const session = state.sessionMessages[normalizedSessionId];
      return {
        hasCommittedMessages: (session?.messageIdsOldestFirst?.length ?? 0) > 0,
        isLoaded: session?.isLoaded ?? false,
      };
    }), { sessionMessages: [normalizedSessionId] }
  );
}

export function useForkedTranscriptSnapshot(sessionId: string, options?: Readonly<{ textUpdates?: boolean }>): ForkedTranscriptSnapshot | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    useShallow((state) => getForkedTranscriptSnapshotCached(state, normalizedSessionId, options))
  );
}

/**
 * UI-observable per-session "newer catch-up in flight" signal. True while sync is
 * silently catching the transcript up to newer activity (e.g. after reopening a
 * background-working session). Drives the bottom-anchored
 * {@link '@/components/sessions/transcript/CatchUpProgressOverlay'.CatchUpProgressOverlay}.
 * Fail-closed: unknown session reads false.
 */
export function useSessionCatchingUpNewer(sessionId: string, enabled: boolean = true): boolean {
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => (enabled ? { sessionCatchUpNewerInFlight: [sessionId] } : EMPTY_STORAGE_SCOPE),
    [enabled, sessionId],
  );
  return useStorage((state) => {
    if (!enabled) return false;
    return (state.sessionCatchUpNewerInFlight[sessionId] ?? 0) > 0;
  }, scope);
}

/**
 * Tail-contiguity floor for the session's MAIN chain (tail-reset discontinuity walk).
 * Null when the full loaded set is contiguous with the live tail.
 */
export function useSessionTailContiguousBoundary(sessionId: string): SessionMessagesTailBoundary | null {
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ sessionTailContiguousBoundary: [sessionId] }),
    [sessionId],
  );
  return useStorage((state) => state.sessionTailContiguousBoundary[sessionId] ?? null, scope);
}

/** Key-scoped presentation facts; unrelated transcript arrivals retain the selected array's identity. */
export function useSessionReturnedAnswers(sessionId: string, requestKeys: readonly string[]): readonly ReturnedAnswerEntry[] {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(useShallow((state) => {
    const index = state.sessionMessages[normalizedSessionId]?.returnedAnswersByRequest;
    return requestKeys.flatMap(key => index?.[key] ?? []);
  }), { sessionMessages: [normalizedSessionId] });
}

/** Shell support is one fact, not a subscription to the transcript's token-wide snapshot. */
export function useSessionHasExecutionRunSignals(sessionId: string, enabled = true): boolean {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage((state) => {
    const transcript = enabled ? state.sessionMessages[normalizedSessionId] : undefined;
    if (!transcript) return false;
    return transcript.executionRunSignalMessageIds !== undefined
      ? transcript.executionRunSignalMessageIds.size > 0
      // Retained development snapshots are admitted by the next message/load write.
      : hasExecutionRunSignals(readSessionMessagesSnapshot(normalizedSessionId,
        transcript.messageIdsOldestFirst, transcript.messagesById,
        transcript.messagesVersion, transcript.isLoaded));
  }, { sessionMessages: enabled ? [normalizedSessionId] : [] });
}

/** Only inventory membership/order facts enter history; message seq/runtime changes do not. */
export function useUserMessageHistorySessionIds(serverId: string | null, enabled: boolean): readonly string[] {
  return useStorage(useShallow((state) => {
    if (!enabled || !serverId) return emptyArray as readonly string[];
    const rows = readSessionListRowsForServerId(state.sessionListRowsByServerId, serverId) ?? {};
    const sessions = new Map(Object.entries(rows));
    for (const session of Object.values(state.sessions)) {
      if (session.serverId && !areServerProfileIdentifiersEquivalent(session.serverId, serverId)) continue;
      if (!sessions.has(session.id)) sessions.set(session.id, session);
    }
    const activityAt = (id: string) => {
      const session = sessions.get(id);
      return deriveSessionListMeaningfulActivityAt({ sessionMeaningfulActivityAt: session?.meaningfulActivityAt,
        sessionCreatedAt: session?.createdAt, latestCommittedMessageCreatedAt: undefined,
        latestPendingMessageCreatedAt: undefined }) ?? 0;
    };
    return [...sessions.keys()].sort((a, b) => activityAt(b) - activityAt(a) || a.localeCompare(b));
  }));
}

export function useUserMessageHistorySessionServerIds(enabled: boolean): Readonly<Record<string, string | undefined>> {
  return useStorage(useShallow((state) => enabled
    ? Object.fromEntries(Object.values(state.sessions).map(session => [session.id, session.serverId])) : {}));
}

/** User-only producer facts; null selects the applied Account's loaded corpus. */
export function useSessionUserMessageHistory(sessionId: string | null, enabled = true): SessionUserMessageHistory {
  const normalizedSessionId = sessionId === null ? null : normalizeSessionId(sessionId);
  const localScope = React.useMemo<StorageSubscriptionScope>(
    () => ({
      sessionUserMessageHistory: enabled && normalizedSessionId !== null ? [normalizedSessionId] : [],
    }),
    [enabled, normalizedSessionId],
  );
  const local = useStorage(
    (state) => (enabled && normalizedSessionId !== null
      ? state.sessionUserMessageHistory?.[normalizedSessionId] ?? EMPTY_USER_MESSAGE_HISTORY
      : EMPTY_USER_MESSAGE_HISTORY),
    localScope,
  );
  const globalScope = React.useMemo<StorageSubscriptionScope>(
    () => ({
      sessionUserMessageHistory: enabled && normalizedSessionId === null ? true : [],
    }),
    [enabled, normalizedSessionId],
  );
  const global = useStorage(
    (state) => (enabled && normalizedSessionId === null
      ? Object.fromEntries(Object.entries(state.sessionUserMessageHistory ?? EMPTY_SESSION_USER_MESSAGE_HISTORY)
        .filter(([, rows]) => rows !== EMPTY_USER_MESSAGE_HISTORY))
      : EMPTY_SESSION_USER_MESSAGE_HISTORY),
    globalScope,
    shallow,
  );
  return React.useMemo(() => (normalizedSessionId === null ? global
    : { [normalizedSessionId]: local }), [global, local, normalizedSessionId]);
}

export function useSessionMessagesById(sessionId: string, enabled: boolean = true, options?: Readonly<{ textUpdates?: boolean }>): Record<string, Message> {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const textUpdates = options?.textUpdates !== false;
  const selector = React.useMemo(() => {
    let previousVersion: number | undefined;
    let previousTranscript: StorageState['sessionMessages'][string] | undefined;
    let current = { messagesById: emptyRecord as Record<string, Message> };
    return (state: StorageState) => {
      const transcript = enabled ? state.sessionMessages[normalizedSessionId] : undefined;
      const version = textUpdates ? transcript?.messagesVersion ?? 0
        : transcript?.transcriptStructureVersion ?? transcript?.messagesVersion ?? 0;
      if (previousVersion === version
        && previousTranscript?.messageIdsOldestFirst === transcript?.messageIdsOldestFirst
        && (textUpdates ? previousTranscript?.messagesById === transcript?.messagesById
          : previousTranscript?.reducerState === transcript?.reducerState)) return current;
      previousVersion = version;
      previousTranscript = transcript;
      // Keep the revision wrapper: legacy same-map writes still notify live readers.
      current = { messagesById: transcript?.messagesById ?? emptyRecord as Record<string, Message> };
      return current;
    };
  }, [enabled, normalizedSessionId, textUpdates]);
  return useStorage(selector, { sessionMessages: enabled ? [normalizedSessionId] : [] }).messagesById;
}

export function useSessionMessagesVersion(sessionId: string, enabled: boolean = true, options?: Readonly<{ textUpdates?: boolean }>): number {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const textUpdates = options?.textUpdates !== false;
  return useStorage(
    useShallow((state) => {
      if (!enabled) return 0;
      const session = state.sessionMessages[normalizedSessionId];
      return textUpdates ? session?.messagesVersion ?? 0
        : session?.transcriptStructureVersion ?? session?.messagesVersion ?? 0;
    }), { sessionMessages: enabled ? [normalizedSessionId] : [] }
  );
}

/**
 * Committed rows of one sidechain, projected through the transcript reducer's
 * own conversion.
 *
 * A Run whose profile does not materialize a parent tool marker still commits
 * its transcript under the Run's sidechain id, so a surface that has the Run
 * but no marker reads the rows here instead of re-deriving a transcript of its
 * own. Sidechains mutate in place. The reducer publishes their own revision
 * so a main-turn update skips sidechain projection.
 */
export function useSessionSidechainMessages(sessionId: string, sidechainId: string | null): readonly Message[] {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const normalizedSidechainId = typeof sidechainId === 'string' && sidechainId.trim().length > 0
    ? sidechainId.trim()
    : null;
  const { reducerState, sidechainsVersion } = useStorage(useShallow((state) => {
    const reducerState = normalizedSidechainId
      ? state.sessionMessages[normalizedSessionId]?.reducerState
      : null;
    return { reducerState, sidechainsVersion: reducerState?.sidechainsVersion ?? 0 };
  }), { sessionMessages: normalizedSidechainId ? [normalizedSessionId] : [] });

  return React.useMemo(() => {
    if (!reducerState || !normalizedSidechainId) return emptyArray as readonly Message[];
    const projected = projectSidechainMessages(reducerState, normalizedSidechainId);
    return projected.length > 0 ? projected : emptyArray as readonly Message[];
    // The reducer state object is mutated in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedSidechainId, reducerState, sidechainsVersion]);
}

export function useSessionMessagesReducerState(sessionId: string, options?: Readonly<{ textUpdates?: boolean }>) {
  return useSessionMessagesReducerSnapshot(sessionId, options).reducerState;
}

function useSessionMessagesReducerSnapshot(sessionId: string, options?: Readonly<{ textUpdates?: boolean }>) {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    useShallow((state) => {
      const session = state.sessionMessages[normalizedSessionId];
      return {
        reducerState: session?.reducerState ?? null,
        reducerVersion: options?.textUpdates === false
          ? session?.transcriptStructureVersion ?? session?.messagesVersion ?? 0
          : session?.reducerVersion ?? 0,
      };
    }), { sessionMessages: [normalizedSessionId] }
  );
}

function selectSessionLatestUserTextMessage(state: StorageState, sessionId: string): Message | null {
  const session = state.sessionMessages[sessionId];
  return session ? findLatestUserTextMessage(session.messageIdsOldestFirst, session.messagesById) : null;
}

/** Id of the session's newest committed user message; `null` when disabled or none exists. */
export function useSessionLatestUserTextMessageId(sessionId: string, enabled: boolean): string | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    (state) => (enabled ? selectSessionLatestUserTextMessage(state, normalizedSessionId)?.id ?? null : null),
    { sessionMessages: [normalizedSessionId] },
  );
}

/**
 * Whether the user has sent a message after `message`. Selects a boolean so only the row whose answer
 * flips re-renders when a new user message commits.
 */
export function useIsFollowedByUserTextMessage(sessionId: string, message: Message, enabled: boolean): boolean {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    (state) => enabled && isFollowedByUserTextMessage(message, selectSessionLatestUserTextMessage(state, normalizedSessionId)),
    { sessionMessages: [normalizedSessionId] },
  );
}

export function useSessionLatestThinkingMessageId(sessionId: string): string | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    useShallow((state) => {
      const session = state.sessionMessages[normalizedSessionId];
      return session?.latestThinkingMessageId ?? null;
    }), { sessionMessages: [normalizedSessionId] }
  );
}

export function readSessionLatestThinkingMessageActivityAtMs(sessionId: string): number | null {
  return getStorage().getState().sessionMessages[normalizeSessionId(sessionId)]?.latestThinkingMessageActivityAtMs ?? null;
}

/**
 * A projection of the latest thinking activity stamp. Every thinking delta restamps it, so callers
 * select the displayed fact (e.g. "inside the stale window") instead of subscribing to the stamp.
 */
export function useSessionLatestThinkingMessageActivity<T>(sessionId: string, select: (activityAtMs: number | null) => T): T {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage((state) => select(state.sessionMessages[normalizedSessionId]?.latestThinkingMessageActivityAtMs ?? null),
    { sessionMessages: [normalizedSessionId] });
}

export function useHasUnreadMessages(sessionId: string): boolean {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  return useStorage((state) => {
    const renderable = readSessionListRowForServerId(
      state.sessionListRowsByServerId,
      activeServerId,
      normalizedSessionId,
    );
    const session = state.sessions[normalizedSessionId];
    if (session) {
      const readableActivity = summarizeCommittedSessionMessagesForUnread(state.sessionMessages[normalizedSessionId]);
      const readableSeq = resolveSessionListReadableSeq(session, readableActivity);
      const hasUnreadMessages = deriveSessionListRenderableHasUnreadMessagesFromSession(session, readableActivity);
      if (
        hasUnreadMessages === false
        && readableActivity === undefined
        && readableSeq <= 0
        && !readExternalSessionLink(readSessionOwnerMetadataView(session))
      ) {
        return renderable?.hasUnreadMessages === true;
      }
      return hasUnreadMessages;
    }

    return renderable?.hasUnreadMessages === true;
  }, { sessionMessages: [normalizedSessionId] });
}

export function useSessionReadyActivity(sessionId: string): {
  latestReadyEventSeq: number | null;
  latestReadyEventAt: number | null;
} {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({
      sessions: [normalizedSessionId],
      sessionMessages: [normalizedSessionId],
      sessionListRowsByServerId: resolveSessionListHomeSubscriptionKeys(activeServerId),
    }),
    [activeServerId, normalizedSessionId],
  );
  return useStorage(
    useShallow((state) => {
      const session = state.sessions[normalizedSessionId];
      const sessionMessages = state.sessionMessages[normalizedSessionId];
      const renderable = readSessionListRowForServerId(
        state.sessionListRowsByServerId,
        activeServerId,
        normalizedSessionId,
      );
      return {
        latestReadyEventSeq:
          sessionMessages?.latestReadyEventSeq
          ?? session?.latestReadyEventSeq
          ?? renderable?.latestReadyEventSeq
          ?? null,
        latestReadyEventAt:
          sessionMessages?.latestReadyEventAt
          ?? session?.latestReadyEventAt
          ?? renderable?.latestReadyEventAt
          ?? null,
      };
    }),
    scope,
  );
}

export function useSessionVisibleReadSeq(
  sessionId: string,
  params: Readonly<{
    sessionSeq: number | null;
    latestTurnStatus: PrimaryTurnStatusV1 | null | undefined;
  }>,
): number | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  const { sessionSeq, latestTurnStatus } = params;
  const selector = React.useMemo(() => {
    let previousSessionMessages: StorageState['sessionMessages'][string] | null | undefined;
    let previousSession: StorageState['sessions'][string] | null | undefined;
    let previousRenderable: SessionListRenderableSession | null | undefined;
    let previousResult: number | null = null;

    return (state: StorageState): number | null => {
      const sessionMessages = state.sessionMessages[normalizedSessionId];
      const session = state.sessions[normalizedSessionId];
      const renderable = readSessionListRowForServerId(
        state.sessionListRowsByServerId,
        activeServerId,
        normalizedSessionId,
      );
      if (
        sessionMessages === previousSessionMessages
        && session === previousSession
        && renderable === previousRenderable
      ) {
        return previousResult;
      }

      previousSessionMessages = sessionMessages;
      previousSession = session;
      previousRenderable = renderable;

      if (!sessionMessages || sessionMessages.isLoaded !== true) {
        previousResult = null;
        return previousResult;
      }
      const readableActivity = summarizeSessionListReadableActivityFromMessageRecords(
        sessionMessages.messageIdsOldestFirst,
        sessionMessages.messagesById,
        sessionMessages.renderableAggregate,
      );
      const latestReadyEventSeq =
        sessionMessages.latestReadyEventSeq
        ?? session?.latestReadyEventSeq
        ?? renderable?.latestReadyEventSeq
        ?? null;
      const latestNonRenderableMessageSeq = sessionMessages.latestNonRenderableMessageSeq ?? null;
      if (
        readableActivity?.latestCommittedMessageSeq == null
        && latestReadyEventSeq == null
        && latestNonRenderableMessageSeq == null
        && !(hasTerminalPrimaryTurnStatus(latestTurnStatus) && sessionSeq != null)
      ) {
        previousResult = null;
        return previousResult;
      }
      previousResult = resolveSessionListReadableSeq({
        seq: sessionSeq ?? 0,
        latestReadyEventSeq,
        latestTurnStatus,
      }, readableActivity);
      if (latestNonRenderableMessageSeq !== null) {
        previousResult = Math.max(previousResult ?? 0, latestNonRenderableMessageSeq);
      }
      return previousResult;
    };
  }, [activeServerId, latestTurnStatus, normalizedSessionId, sessionSeq]);

  return useStorage(selector, { sessionMessages: [normalizedSessionId] });
}

function hasTerminalPrimaryTurnStatus(status: PrimaryTurnStatusV1 | null | undefined): boolean {
  return status === 'completed' || status === 'cancelled' || status === 'failed';
}

export function useSessionPendingMessages(
  sessionId: string,
  recipient?: PendingMessage['recipient'],
): { messages: PendingMessage[]; discarded: DiscardedPendingMessage[]; isLoaded: boolean; readState?: 'loading' | 'error' } {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ sessionPending: [normalizedSessionId] }),
    [normalizedSessionId],
  );
  const messages = useStorage(useShallow((state) =>
    (state.sessionPending[normalizedSessionId]?.messages ?? emptyArray)
      .filter((message) => isPendingMessageForRecipient(message, recipient))
  ), scope);
  const discarded = useStorage(useShallow((state) =>
    (state.sessionPending[normalizedSessionId]?.discarded ?? emptyArray)
      .filter((message) => isPendingMessageForRecipient(message, recipient))
  ), scope);
  const isLoaded = useStorage((state) => state.sessionPending[normalizedSessionId]?.isLoaded ?? false, scope);
  const readState = useStorage((state) => state.sessionPending[normalizedSessionId]?.readState, scope);
  return React.useMemo(() => ({ messages, discarded, isLoaded, readState }), [messages, discarded, isLoaded, readState]);
}

export function useSessionStatusPendingFacts(sessionId: string, session: Session | null, enabled: boolean) {
  const id = normalizeSessionId(sessionId);
  return useStorage(useShallow((state: StorageState) => {
    if (!enabled) return null;
    const messages = (state.sessionPending[id]?.messages ?? emptyArray)
      .filter(message => isPendingMessageForRecipient(message, undefined));
    const requests = session?.active ? readStoredTranscriptRequestStatesCache(state.sessionMessages[id], session) : undefined;
    const pending = session ? readPendingRequestSummaryFromSession(session, requests) : null;
    const nextTurnInputs = countNextTurnHostInputs(messages);
    return {
      hasPendingUserMessages: messages.length > nextTurnInputs,
      nextTurnInputs,
      optimisticPendingUserMessageAt: readLatestLocalOutboundPendingUserMessageAt(messages),
      ...pending,
    };
  }), enabled ? { sessionMessages: [id], sessionPending: [id] } : {});
}

export function useSessionListMeaningfulActivityAt(sessionId: string): number | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  return useStorage(
    useShallow((state) => selectSessionListMeaningfulActivityAt(state, activeServerId, normalizedSessionId)), { sessionMessages: [normalizedSessionId] }
  );
}

function selectSessionListMeaningfulActivityAt(
  state: StorageState,
  activeServerId: string,
  sessionId: string,
): number | null {
  const session = state.sessions[sessionId];
  const renderable = readSessionListRowForServerId(
    state.sessionListRowsByServerId,
    activeServerId,
    sessionId,
  );
  const transcript = state.sessionMessages[sessionId];
  const pending = state.sessionPending[sessionId];

  let latestCommittedMessageCreatedAt: number | null = null;
  for (const messageId of transcript?.messageIdsOldestFirst ?? emptyArray) {
    const message = transcript?.messagesById?.[messageId];
    const createdAt = message?.createdAt;
    if (!message || !messageAttentionImpact(message).affectsMeaningfulActivity) continue;
    if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt <= 0) continue;
    latestCommittedMessageCreatedAt =
      latestCommittedMessageCreatedAt == null ? createdAt : Math.max(latestCommittedMessageCreatedAt, createdAt);
  }

  let latestPendingMessageCreatedAt: number | null = null;
  const pendingMessages = pending?.messages ?? emptyArray;
  for (const pendingMessage of pendingMessages as PendingMessage[]) {
    const createdAt = pendingMessage?.createdAt;
    if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt <= 0) continue;
    latestPendingMessageCreatedAt =
      latestPendingMessageCreatedAt == null ? createdAt : Math.max(latestPendingMessageCreatedAt, createdAt);
  }

  return deriveSessionListMeaningfulActivityAt({
    sessionMeaningfulActivityAt: session?.meaningfulActivityAt ?? renderable?.meaningfulActivityAt ?? null,
    sessionCreatedAt: session?.createdAt ?? renderable?.createdAt ?? null,
    latestCommittedMessageCreatedAt,
    latestPendingMessageCreatedAt,
  });
}

export function useSessionReviewCommentsDrafts(sessionId: string): ReviewCommentDraft[] {
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ reviewCommentsDraftsBySessionId: [sessionId] }),
    [sessionId],
  );
  return useStorage(
    useShallow((state) => state.reviewCommentsDraftsBySessionId[sessionId] ?? emptyReviewCommentDrafts),
    scope,
  );
}

export function useWorkspaceReviewCommentsDrafts(scope: WorkspaceScopeBase | null): ReviewCommentDraft[] {
  const cacheKey = React.useMemo(() => {
    if (!scope) return null;
    try {
      return buildWorkspaceCacheKey(scope);
    } catch {
      return null;
    }
  }, [scope]);
  const storageScope = React.useMemo<StorageSubscriptionScope>(
    () => (cacheKey ? { reviewCommentsDraftsByWorkspaceCacheKey: [cacheKey] } : EMPTY_STORAGE_SCOPE),
    [cacheKey],
  );

  return useStorage(
    useShallow((state) => (cacheKey ? (state.reviewCommentsDraftsByWorkspaceCacheKey?.[cacheKey] ?? emptyReviewCommentDrafts) : emptyReviewCommentDrafts)),
    storageScope,
  );
}

function summarizeCommittedSessionMessagesForUnread(
  sessionMessages: StorageState['sessionMessages'][string] | undefined,
): ReturnType<typeof summarizeSessionListReadableActivityFromMessageRecords> {
  if (!sessionMessages) return undefined;
  return summarizeSessionListReadableActivityFromMessageRecords(
    sessionMessages.messageIdsOldestFirst,
    sessionMessages.messagesById,
    sessionMessages.renderableAggregate,
  );
}

export function useMessage(sessionId: string, messageId: string): Message | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage(
    useShallow((state) => {
      const session = state.sessionMessages[normalizedSessionId];
      const message = session?.messagesById?.[messageId] ?? null;
      if (!message) {
        return {
          message: null,
          revision: 0,
          legacySignature: '',
        };
      }
      const revision = session?.messageRevisionsById?.[messageId] ?? null;
      const legacyMessagesVersion = revision === null ? session?.messagesVersion ?? 0 : 0;
      return {
        message,
        revision,
        legacySignature: revision === null ? buildMessageLegacySignature(message, legacyMessagesVersion) : null,
      };
    }), { sessionMessages: [normalizedSessionId] }
  ).message;
}

export function useMessagesByRefs(
  messageRefs: readonly MessageStoreRef[],
  options?: MessagesByRefsSelectorOptions,
): readonly (Message | null)[] {
  const selectionKey = React.useMemo(
    () => buildMessageRefsSelectionKey(messageRefs),
    [messageRefs],
  );
  const retain = options?.retain;
  const selector = React.useMemo(
    () => createMessagesByRefsSelector(messageRefs.slice(), retain ? { retain } : undefined),
    [selectionKey, retain],
  );
  return useStorage(selector, { sessionMessages: messageRefs.map(ref => ref.sessionId) }).messages;
}

export function useResolvedSessionMessageRouteId(sessionId: string, routeMessageId: string): string | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage((state) => {
    const session = state.sessionMessages[normalizedSessionId];
    return resolveSessionMessageRouteId({
      routeMessageId,
      messagesById: session?.messagesById ?? emptyRecord,
      reducerState: session?.reducerState,
    });
  }, { sessionMessages: [normalizedSessionId] });
}

export function useSessionMessageRouteId(sessionId: string, messageId: string): string | null {
  const normalizedSessionId = normalizeSessionId(sessionId);
  return useStorage((state) => {
    const session = state.sessionMessages[normalizedSessionId];
    return buildSessionMessageRouteId({
      messageId,
      messagesById: session?.messagesById ?? emptyRecord,
      reducerState: session?.reducerState,
    });
  }, { sessionMessages: [normalizedSessionId] });
}

export function useMessagesByIds(sessionId: string, messageIds: readonly string[]): Message[] {
  const messageRefs = React.useMemo(
    () => (Array.isArray(messageIds) ? messageIds : []).map((messageId) => ({ sessionId, messageId })),
    [messageIds, sessionId],
  );
  const selectedMessages = useMessagesByRefs(messageRefs);
  return React.useMemo(() => {
    const messages = selectedMessages.filter((message): message is Message => message !== null);
    return messages.length > 0 ? messages : (emptyArray as Message[]);
  }, [selectedMessages]);
}

export type ExactSessionUsageScope = Readonly<{
  serverId: string;
  session?: Pick<Session, 'id' | 'serverId' | 'latestUsage'>;
}>;

/**
 * Reads the active transcript's usage, with an exact-Home mode for mounted
 * Session surfaces. The transcript reducer is intentionally keyed by the
 * legacy bare Session id because it belongs to the active Home; an exact
 * caller may consume it only while that active Home is equivalent to its
 * target. The Home-qualified Session carrier supplies persisted usage; an
 * explicitly supplied Session remains its fallback for an inactive Home.
 */
export function useSessionUsage(sessionId: string, exactScope?: ExactSessionUsageScope) {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const targetServerId = resolveServerProfileScopeIdForIdentifier(exactScope?.serverId);
  const activeServerId = resolveServerProfileScopeIdForIdentifier(
    useActiveServerSnapshot(Boolean(exactScope)).serverId,
  );
  const suppliedSession = exactScope?.session ?? null;
  const suppliedSessionServerId = resolveServerProfileScopeIdForIdentifier(suppliedSession?.serverId);
  const exactSessionMatches = Boolean(
    exactScope
    && normalizedSessionId
    && targetServerId
    && (
      !suppliedSession || (
        normalizeSessionId(suppliedSession.id) === normalizedSessionId
        && (
          suppliedSessionServerId
            ? areServerProfileIdentifiersEquivalent(suppliedSessionServerId, targetServerId)
            : areServerProfileIdentifiersEquivalent(activeServerId, targetServerId)
        )
      )
    )
  );
  const activeHomeMatches = exactSessionMatches
    && areServerProfileIdentifiersEquivalent(activeServerId, targetServerId);
  const hasExactScope = Boolean(exactScope);
  const subscriptionScope = React.useMemo<StorageSubscriptionScope>(() => {
    if (!normalizedSessionId || (hasExactScope && !exactSessionMatches)) {
      return EMPTY_STORAGE_SCOPE;
    }
    if (hasExactScope) {
      return activeHomeMatches
        ? {
            sessions: [normalizedSessionId],
            sessionMessages: [normalizedSessionId],
            sessionLocalStateScope: true,
          }
        : {
            sessions: [normalizedSessionId],
            sessionLocalStateScope: true,
          };
    }
    return {
      sessions: [normalizedSessionId],
      sessionMessages: [normalizedSessionId],
    };
  }, [activeHomeMatches, exactSessionMatches, hasExactScope, normalizedSessionId]);

  return useStorage(
    useShallow((state) => {
      if (!normalizedSessionId || (hasExactScope && !exactSessionMatches)) return null;
      const sessionMessages = activeHomeMatches || !hasExactScope
        ? state.sessionMessages?.[normalizedSessionId]
        : undefined;
      // A mounted surface's supplied Session can be held across usage-only writes (the Session shell
      // does not follow latestUsage), so the exact Home's live carrier wins over it when present.
      return sessionMessages?.reducerState?.latestUsage
        ?? (hasExactScope
          ? (exactSessionMatches
            ? selectHomeQualifiedSession(state, normalizedSessionId, targetServerId, activeServerId)?.latestUsage
            : undefined) ?? suppliedSession?.latestUsage
          : state.sessions?.[normalizedSessionId]?.latestUsage)
        ?? null;
    }),
    subscriptionScope,
  );
}

export function useSettingMutable<K extends WritableSettingsKey>(
  name: K
): [Settings[K], (value: Settings[K] | ((current: Settings[K]) => Settings[K] | null)) => void] {
  const applySettings = useApplySettings();
  const setValue = React.useCallback(
    (value: Settings[K] | ((current: Settings[K]) => Settings[K] | null)) => {
      const delta = (next: Settings[K]): SettingsWriteDelta => {
        const result: SettingsWriteDelta = {};
        result[name] = next;
        return result;
      };
      const change = typeof value === 'function'
        ? (current: Settings) => {
          const next = value(current[name]);
          return next === null ? null : delta(next);
        }
        : delta(value);
      fireAndForget(applySettings(change).catch(async (failure: unknown) => {
        const { presentSettingWriteFailure } = await import('@/components/settings/shell/writeFailure');
        presentSettingWriteFailure(failure);
      }), { tag: 'settings.presentWriteFailure' });
    },
    [applySettings, name]
  );
  const value = useSetting(name);
  return [value, setValue];
}

/**
 * Profile bindings are the admitted entity/resource projection. Edits apply
 * only changed keys to the private row, never copy shared defaults or Settings.
 */
export function useCurrentSecretBindingsByProfileIdMutable(
  observedProfiles?: ReturnType<typeof useHomeAiLaunchProfiles>,
): [
  CurrentSecretBindingsByProfileId,
  (value: CurrentSecretBindingsByProfileId) => Promise<void>,
] {
  const scope = useAccountSettingsScope();
  const execute = useProfileActionExecute();
  const catalogProfiles = useHomeAiLaunchProfiles(observedProfiles === undefined ? scope : null);
  const profiles = observedProfiles ?? catalogProfiles;
  const currentBindings = React.useMemo(() => projectCurrentSecretBindingsByProfileId(profiles), [profiles]);
  const setCurrentBindings = React.useCallback(
    async (nextBindings: CurrentSecretBindingsByProfileId) => {
      if (!scope) throw new Error('Profile Account is unavailable');
      for (const id of new Set([...Object.keys(currentBindings), ...Object.keys(nextBindings)])) {
        const before = currentBindings[id] ?? {};
        const next = nextBindings[id] ?? {};
        const changedNames = [...new Set([...Object.keys(before), ...Object.keys(next)])]
          .filter(name => before[name] !== next[name]);
        if (changedNames.length === 0) continue;
        const catalog = changedNames.some(name => next[name] !== undefined) ? await readSavedSecretCatalog(scope) : null;
        if (catalog && !catalog.ok) throw new Error(catalog.failure.kind);
        const selections = changedNames.map(envName => {
          const reference = next[envName];
          if (reference === undefined) return { envName, selection: { kind: 'none' as const } };
          const parsed = parseSavedSecretRefV1(reference);
          if (parsed.kind !== 'shared_resource') throw new Error('saved-secret-unavailable');
          const resource = catalog?.ok ? catalog.resources.find(entry => 'resourceId' in entry && entry.resourceId === parsed.resourceId) : undefined;
          if (!resource || resource.entry.materialStatus !== 'ready' || resource.entry.revision === null || !resource.entry.capabilities.use) {
            throw new Error('saved-secret-unavailable');
          }
          return { envName, selection: { kind: 'resource' as const, resourceId: parsed.resourceId,
            expectedResourceRevision: resource.entry.revision } };
        });
        requireUpdatedProfileOperation(PROFILE_ACTION_OUTPUT_SCHEMAS_V1['launch_profiles.secrets.select'].parse(
          await execute({ actionId: 'launch_profiles.secrets.select', input: { id, selections,
            expectedRevision: profiles.find(profile => profile.id === id)?.profileRecordRevision ?? 'absent' } })));
      }
    },
    [scope, execute, currentBindings, profiles],
  );
  return [currentBindings, setCurrentBindings];
}

/**
 * New Session consumes only the strict Favorite projection. Its replacement
 * intent is replayed by the canonical Account Settings CAS owner.
 */
export function useCurrentFavoriteModelSelectionsV1Mutable(): [
  Settings['currentFavoriteModelSelectionsV1'],
  (value: Settings['currentFavoriteModelSelectionsV1']) => void,
] {
  const applyFavoriteReplacement = useApplyFavoriteModelSelectionReplacementIntent();
  const currentFavorites = useSetting('currentFavoriteModelSelectionsV1');
  const setCurrentFavorites = React.useCallback(
    (nextFavorites: Settings['currentFavoriteModelSelectionsV1']) => {
      fireAndForget(
        applyFavoriteReplacement({ base: currentFavorites, proposed: nextFavorites }),
        { tag: 'useCurrentFavoriteModelSelectionsV1Mutable' },
      );
    },
    [applyFavoriteReplacement, currentFavorites],
  );
  return [currentFavorites, setCurrentFavorites];
}

/**
 * New Session consumes only the strict remembered-selection projection. Its
 * replacement intent cannot replace an opaque future value at the same scope
 * key, including after a concurrent CAS winner arrives.
 */
export function useCurrentRememberedEngineSelectionsByScopeV1Mutable(): [
  AuthoringMemory['currentRememberedEngineSelectionsByScopeV1'],
  (value: AuthoringMemory['currentRememberedEngineSelectionsByScopeV1']) => void,
] {
  const applyRememberedReplacement = useApplyRememberedEngineSelectionReplacementIntent();
  const currentSelections = useAuthoringMemoryField('currentRememberedEngineSelectionsByScopeV1');
  const setCurrentSelections = React.useCallback(
    (nextSelections: AuthoringMemory['currentRememberedEngineSelectionsByScopeV1']) => {
      fireAndForget(
        applyRememberedReplacement({ base: currentSelections, proposed: nextSelections }),
        { tag: 'useCurrentRememberedEngineSelectionsByScopeV1Mutable' },
      );
    },
    [applyRememberedReplacement, currentSelections],
  );
  return [currentSelections, setCurrentSelections];
}

export function useAuthoringMemoryField<K extends keyof AuthoringMemory>(name: K): AuthoringMemory[K] {
  useAccountInventoryDemand(['authoringMemory']);
  return useStorage((state) => state.authoringMemory[name], { authoringMemory: [name] });
}

export function useAllMachines<T>(select: (machines: Machine[]) => T): T;
export function useAllMachines(): Machine[];
export function useAllMachines(select?: (machines: Machine[]) => unknown) {
  const store = getStorage();
  const selectSnapshot = useShallow((state: StorageState) => {
    const machines = resolveVisibleMachinesForActiveServerFromState(state);
    return select ? select(machines) : machines;
  });
  const getSnapshot = () => selectSnapshot(store.getState());
  const subscribe = React.useCallback(
    (listener: () => void) => store.subscribe(listener, MACHINE_INVENTORY_SCOPE),
    [store],
  );
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Park presentation-only inventory while retaining the draft's selection.
 * Account withdrawal/replacement still refreshes the snapshot while hidden.
 */
function createPresentedMachineInventorySelector<T>(select: (state: StorageState) => T, presented: boolean, reconcile?: (previous: T | undefined, next: T, state: StorageState) => T) {
    let held: { value: T; serverId: string | undefined; accountId: string | undefined } | null = null;
    return (state: StorageState): T => {
      const scope = state.profileScope;
      const sameScope = held !== null && held.serverId === scope?.serverId && held.accountId === scope?.accountId;
      if (presented || !sameScope) {
        const next = select(state);
        held = { value: reconcile ? reconcile(sameScope && held ? held.value : undefined, next, state) : next,
          serverId: scope?.serverId, accountId: scope?.accountId };
      }
      return held!.value;
    };
}

function usePresentedMachineInventory<T>(
  select: (state: StorageState) => T,
  presented: boolean,
  reconcile?: (previous: T | undefined, next: T, state: StorageState) => T,
  scope?: StorageSubscriptionScope,
): T {
  const disabled = scope === EMPTY_STORAGE_SCOPE;
  const selector = React.useMemo(
    () => (disabled ? select : createPresentedMachineInventorySelector(select, presented, reconcile)),
    [disabled, presented, select, reconcile],
  );
  return useStorage(
    useShallow(selector),
    disabled ? EMPTY_STORAGE_SCOPE : (presented ? scope : HIDDEN_MACHINE_INVENTORY_SCOPE),
  );
}

function useActiveHomeMachineInventoryScope(enabled: boolean): StorageSubscriptionScope {
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot(enabled).serverId);
  const profilesGeneration = useServerProfilesGeneration(enabled && activeServerId.length > 0);
  return React.useMemo<StorageSubscriptionScope>(() => {
    if (!enabled) return EMPTY_STORAGE_SCOPE;
    if (!activeServerId) return MACHINE_INVENTORY_SCOPE;
    const homeKeys = resolveSessionListHomeSubscriptionKeys(activeServerId);
    return {
      machines: true,
      machineListByServerId: homeKeys,
      machineListStatusByServerId: homeKeys,
      profileScope: true,
    };
  }, [activeServerId, enabled, profilesGeneration]);
}

export function useLaunchSelectionMachines(presented = true, enabled = true): Machine[] {
  const scope = useActiveHomeMachineInventoryScope(enabled);
  const owner = machineInventoryPresentation(getStorage());
  const select = React.useCallback((state: StorageState) => enabled
    ? owner.active(state, 'launch') : emptyArray as Machine[], [enabled, owner]);
  return usePresentedMachineInventory(select, presented || !enabled, undefined, scope);
}

function createLaunchSelectionReconciler() {
  return (previous: Machine[] | undefined, next: Machine[]): Machine[] => {
    const reconciled = next.map((machine, index) => {
      const held = previous?.[index];
      return held && areMachineLaunchInputsEqual(held, machine) ? held : machine;
    });
    return previous && previous.length === reconciled.length && reconciled.every((machine, index) => machine === previous[index]) ? previous : reconciled;
  };
}

export function useMachineRecordValues(enabled = true): Machine[] {
  return useStorage(
    useShallow((state) => {
      if (!enabled) return emptyArray as Machine[];
      return Object.values(state.machines);
    }),
    enabled ? MACHINES_ONLY_SCOPE : EMPTY_STORAGE_SCOPE,
  );
}

const EMPTY_MACHINE_LIST_BY_SERVER_ID: Record<string, Machine[] | null> = {};

function selectVisibleMachines(machines: Machine[] | null): Machine[] | null {
  if (!Array.isArray(machines)) return machines;
  const visibleMachines = machines.filter(isMachineVisibleForSelection);
  return visibleMachines.length === machines.length ? machines : visibleMachines;
}

/**
 * Raw server-scoped inventory for consumers that must retain unavailable
 * tombstones. Launch and session pickers should use `useMachineListByServerId`
 * instead, which intentionally removes revoked records.
 */
export function useMachineRecordListsByServerId(enabled = true): Record<string, Machine[] | null> {
  const machineListByServerId = useStorage(useShallow((state) => (
    enabled ? state.machineListByServerId : EMPTY_MACHINE_LIST_BY_SERVER_ID
  )), enabled ? MACHINE_LIST_BY_SERVER_SCOPE : EMPTY_STORAGE_SCOPE);
  return React.useMemo(() => {
    return machineListByServerId && typeof machineListByServerId === 'object'
      ? (machineListByServerId as Record<string, Machine[] | null>)
      : EMPTY_MACHINE_LIST_BY_SERVER_ID;
  }, [machineListByServerId]);
}

/**
 * Visible server-scoped Machine lists (tombstones removed). Rows have facts semantics: a row keeps its identity
 * across publications that change only the daemon resource channel (`areMachineFactsEqual`), so a held row's
 * `daemonStateVersion`, `seq` and `resources` can be older than the store's. `launch` keeps
 * launch inputs instead (`areMachineLaunchInputsEqual`). Readers of the live daemon version or resources read the
 * raw records (`useMachineRecordListsByServerId`, `useMachine`) or their own resource hooks.
 * `presented: false` holds the last presented lists while a retained surface is hidden.
 */
export function useMachineListByServerId(presented = true, purpose: 'facts' | 'launch' = 'facts', enabled = true): Record<string, Machine[] | null> {
  const owner = machineInventoryPresentation(getStorage());
  const select = React.useCallback((state: StorageState) => enabled
    ? owner.lists(state, purpose) : EMPTY_MACHINE_LIST_BY_SERVER_ID, [enabled, owner, purpose]);
  return usePresentedMachineInventory(
    select,
    presented || !enabled,
    undefined,
    enabled ? MACHINE_LIST_BY_SERVER_PRESENTED_SCOPE : EMPTY_STORAGE_SCOPE,
  );
}

/**
 * Visible machine inventory for one Home. This keeps always-mounted consumers
 * off the whole multi-Home map while preserving the list hook's tombstone
 * filtering and source-array identity for unchanged inventory.
 */
function readMachineListForServer(state: StorageState, serverId: string): Machine[] | null {
  const inventory = state.machineListByServerId ?? EMPTY_MACHINE_LIST_BY_SERVER_ID;
  for (const key of resolveServerScopedMachineInventoryKeys({ serverId, machineListByServerId: inventory })) {
    const list = inventory[key];
    if (list) return list;
  }
  return null;
}

export function useManagedControllerCandidateIds(serverId: string): ReadonlySet<string> {
  return useStorage(React.useCallback((state: StorageState) => readManagedControllerCandidateIds(
    serverId ? readMachineListForServer(state, serverId) : null), [serverId]), serverId ? MACHINE_LIST_BY_SERVER_SCOPE : EMPTY_STORAGE_SCOPE);
}

/** One Home's visible list, with the facts semantics and presentation hold of `useMachineListByServerId`. */
export function useMachineListForServer(serverId: string, enabled = true, presented = true, purpose: MachineInventoryPresentationPurpose = 'facts'): Machine[] | null {
  const hasServerId = enabled && normalizeTrimmedString(serverId).length > 0;
  const profilesGeneration = useServerProfilesGeneration(hasServerId);
  const homeKeys = React.useMemo(
    () => (hasServerId ? resolveSessionListHomeSubscriptionKeys(serverId) : emptyArray as readonly string[]),
    [hasServerId, profilesGeneration, serverId],
  );
  const active = hasServerId && homeKeys.length > 0;
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => (active ? { profileScope: true, machineListByServerId: homeKeys } : EMPTY_STORAGE_SCOPE),
    [active, homeKeys],
  );
  const owner = machineInventoryPresentation(getStorage());
  const select = React.useCallback((state: StorageState) => (active ? owner.home(state, serverId, purpose) : null), [active, owner, purpose, serverId]);
  return usePresentedMachineInventory(select, presented || !active, undefined, scope);
}

/** `presented: false` holds the last presented facts while a retained surface is hidden (see `usePresentedMachineInventory`). */
export function useActiveMachineFacts(enabled = true, presented = true): Machine[] {
  const scope = useActiveHomeMachineInventoryScope(enabled);
  const owner = machineInventoryPresentation(getStorage());
  const select = React.useCallback((state: StorageState) => enabled
    ? owner.active(state, 'facts') : emptyArray as Machine[], [enabled, owner]);
  return usePresentedMachineInventory(select, presented || !enabled, undefined, scope);
}

/** Active Home inventory held stable until inputs to Machine display naming change. */
export function useActiveMachineNameInventory(enabled = true): readonly Machine[] {
  const owner = machineInventoryPresentation(getStorage());
  const select = React.useCallback((state: StorageState) => enabled
    ? owner.active(state, 'name') : emptyArray as readonly Machine[], [enabled, owner]);
  return useStorage(select, enabled ? MACHINE_INVENTORY_SCOPE : EMPTY_STORAGE_SCOPE);
}

export function useScopedMachineNameInventories(serverIds: readonly string[]): Readonly<Record<string, readonly Machine[] | null>> {
  const owner = machineInventoryPresentation(getStorage());
  const select = React.useCallback((state: StorageState) => owner.scopedNames(state, serverIds), [owner, serverIds]);
  return useStorage(useShallow(select), serverIds.length ? MACHINE_INVENTORY_SCOPE : EMPTY_STORAGE_SCOPE);
}

/**
 * One fact derived from one Home's visible inventory. A reader that needs only a name, a count or a boolean
 * selects it here and redraws only when that value changes. Without field demand, `select` reads the inventory
 * presentation owner's `launch` list: a row keeps its identity across a publication that changes only its daemon
 * resource channel and record timestamps (socket ingress stamps `updatedAt` on every update), so another Machine's
 * resource sample does no selection work. Held rows can carry an older `seq`, `daemonStateVersion`, resource
 * sample, `activeAt` or `updatedAt`; presence is read through the linked activity, and a selector that needs those
 * channels reads raw records instead.
 * `select` must be stable and return a value comparable with `Object.is`; it reruns only when the list changes.
 * Field demand uses caller-held membership and the exact Machine field owner, so unrelated publications do no selection work.
 */
export function useMachineListForServerSelection<T>(serverId: string | null, select: (machines: readonly Machine[]) => T,
  demand?: Readonly<{ machineIds: readonly string[]; fields: readonly {
    [Section in keyof MachineFieldContent]: Readonly<{ section: Section; field: keyof MachineFieldContent[Section] }>
  }[keyof MachineFieldContent][] }>,
): T {
  const store = getStorage();
  const owner = machineInventoryPresentation(store);
  const hasHomeSubscription = serverId !== null && !demand && normalizeTrimmedString(serverId).length > 0;
  const profilesGeneration = useServerProfilesGeneration(hasHomeSubscription);
  const homeScope = React.useMemo<StorageSubscriptionScope | null>(() => {
    if (!hasHomeSubscription || serverId === null) return null;
    const homeKeys = resolveSessionListHomeSubscriptionKeys(serverId);
    return homeKeys.length > 0 ? { machineListByServerId: homeKeys } : null;
  }, [hasHomeSubscription, profilesGeneration, serverId]);
  const selector = React.useMemo(() => {
    let last: { list: Machine[] | null; value: T } | null = null;
    return (state: StorageState, refresh = false): T => {
      // Exact-field readers retain this selector's snapshot between owner notifications,
      // including incidental renders caused by a sibling inventory subscription.
      if (demand && last && !refresh) return last.value;
      // Demanded fields can include the resource channel the launch list holds back, so they read the raw rows.
      const list = serverId === null ? null
        : demand ? readMachineListForServer(state, serverId) : owner.home(state, serverId, 'launch');
      if (last?.list === list) return last.value;
      last = { list, value: select((demand ? selectVisibleMachines(list) : list) ?? emptyArray as Machine[]) };
      return last.value;
    };
  }, [demand, owner, select, serverId]);
  const getSnapshot = React.useCallback(() => selector(store.getState()), [selector, store]);
  const subscribe = React.useCallback((listener: () => void) => {
    if (serverId === null) return () => {};
    if (!demand) return homeScope ? store.subscribe(listener, homeScope) : () => {};
    const refresh = () => { selector(store.getState(), true); listener(); };
    const stop = subscribeMachineFields(store, { ...demand, serverId }, refresh);
    // Observe any relevant change between the first render and installing the subscription.
    refresh();
    return stop;
  }, [demand, homeScope, selector, serverId, store]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export type MachineLaunchInventoryInput = Readonly<{
  activeMachines: Machine[];
  machineListByServerId: Record<string, Machine[] | null>;
  machineListStatusByServerId: StorageState['machineListStatusByServerId'];
}>;

/**
 * A value derived from every Home's launch inventory. A row publication replaces these lists even when the derived
 * answer is unchanged, so a reader that needs a summary selects it here and redraws only when the value changes.
 * `select` must be stable; it reruns only when the inventories change, and an equal result keeps its identity.
 */
export function useMachineLaunchInventorySelection<T>(select: (inventory: MachineLaunchInventoryInput) => T): T {
  const store = getStorage();
  const owner = machineInventoryPresentation(store);
  const retained = React.useRef<T | undefined>(undefined);
  const getSnapshot = React.useMemo(() => {
    let last: { activeMachines: Machine[]; lists: Record<string, Machine[] | null>; statuses: unknown; value: T } | undefined;
    return (): T => {
      const state = store.getState();
      const activeMachines = owner.active(state, 'launch');
      const lists = owner.lists(state, 'launch');
      const statuses = state.machineListStatusByServerId;
      if (last && last.activeMachines === activeMachines && last.lists === lists && last.statuses === statuses) return last.value;
      const value = retainDeep(retained.current, select({ activeMachines, machineListByServerId: lists, machineListStatusByServerId: statuses }));
      retained.current = value;
      last = { activeMachines, lists, statuses, value };
      return value;
    };
  }, [owner, select, store]);
  const subscribe = React.useCallback((listener: () => void) => store.subscribe(listener, {
    machines: true, machineListByServerId: true, machineListStatusByServerId: true,
  }), [store]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

const EMPTY_MACHINE_LIST_STATUS_BY_SERVER_ID: Record<string, 'idle' | 'loading' | 'signedOut' | 'error'> = {};

export function useMachineListStatusByServerId(enabled = true): Record<string, 'idle' | 'loading' | 'signedOut' | 'error'> {
  const machineListStatusByServerId = useStorage(useShallow((state) => (
    enabled ? state.machineListStatusByServerId : EMPTY_MACHINE_LIST_STATUS_BY_SERVER_ID
  )));
  return React.useMemo(() => {
    return machineListStatusByServerId && typeof machineListStatusByServerId === 'object'
      ? (machineListStatusByServerId as unknown as Record<string, 'idle' | 'loading' | 'signedOut' | 'error'>)
      : {};
  }, [machineListStatusByServerId]);
}

/**
 * Whether this Home's machine list has been read and applied, so a machine absent from it has
 * really left. App data readiness (sessions) can arrive before the machine list does.
 */
export function useIsMachineListSettled(serverId: string | null | undefined): boolean {
  useServerProfilesGeneration(Boolean(serverId));
  return useStorage((state) => {
    if (!serverId) return false;
    const inventory = resolveServerScopedMachineInventory<Machine>({
      serverId,
      activeServerId: '',
      activeMachines: [],
      machineListByServerId: state.machineListByServerId ?? {},
      machineListStatusByServerId: state.machineListStatusByServerId,
    });
    return inventory.status === 'idle' && inventory.machines !== null;
  }, serverId ? MACHINE_INVENTORY_SCOPE : EMPTY_STORAGE_SCOPE);
}

export function useIsActiveMachineListSettled(): boolean {
  return useIsMachineListSettled(useActiveServerSnapshot().serverId);
}

export function useMachineListStatusForServer(serverId: string): 'idle' | 'loading' | 'signedOut' | 'error' {
  useServerProfilesGeneration(Boolean(serverId));
  return useStorage((state) => {
    if (!serverId) return 'loading';
    const inventory = state.machineListStatusByServerId ?? EMPTY_MACHINE_LIST_STATUS_BY_SERVER_ID;
    for (const key of resolveServerScopedMachineInventoryKeys({ serverId, machineListByServerId: inventory })) {
      const status = inventory[key];
      if (status) return status;
    }
    return 'loading';
  }, serverId ? MACHINE_INVENTORY_SCOPE : EMPTY_STORAGE_SCOPE);
}

const EMPTY_MACHINE_POOL_LIST_BY_SERVER_ID: Record<string, MachinePoolViewV1[] | null> = Object.freeze({});
const EMPTY_MACHINE_POOL_LIST_STATUS_BY_SERVER_ID: Record<string, 'idle' | 'loading' | 'signedOut' | 'error'> = Object.freeze({});
const EMPTY_MACHINE_POOL_ACCOUNT_ID_BY_SERVER_ID: Record<string, string> = Object.freeze({});

export type MachinePoolStateForServers = Readonly<{
  listByServerId: Readonly<Record<string, MachinePoolViewV1[] | null>>;
  statusByServerId: Readonly<Record<string, 'idle' | 'loading' | 'signedOut' | 'error'>>;
  accountIdByServerId: Readonly<Record<string, string>>;
}>;

const EMPTY_MACHINE_POOL_STATE_FOR_SERVERS: MachinePoolStateForServers = Object.freeze({
  listByServerId: EMPTY_MACHINE_POOL_LIST_BY_SERVER_ID,
  statusByServerId: EMPTY_MACHINE_POOL_LIST_STATUS_BY_SERVER_ID,
  accountIdByServerId: EMPTY_MACHINE_POOL_ACCOUNT_ID_BY_SERVER_ID,
});

function areMachinePoolStatesEqual(left: MachinePoolStateForServers, right: MachinePoolStateForServers): boolean {
  return left === right
    || (shallow(left.listByServerId, right.listByServerId)
      && shallow(left.statusByServerId, right.statusByServerId)
      && shallow(left.accountIdByServerId, right.accountIdByServerId));
}

export function useMachinePoolListByServerId(): Record<string, MachinePoolViewV1[] | null> {
  return useStorage((state) => state.machinePoolListByServerId ?? EMPTY_MACHINE_POOL_LIST_BY_SERVER_ID);
}

export function useMachinePoolListForServer(serverId: string): MachinePoolViewV1[] | null {
  return useStorage(
    (state) => state.machinePoolListByServerId[serverId] ?? null,
    { machinePoolListByServerId: serverId ? [serverId] : [] },
  );
}

export function useMachinePoolListStatusByServerId(): Record<string, 'idle' | 'loading' | 'signedOut' | 'error'> {
  return useStorage((state) => state.machinePoolListStatusByServerId ?? EMPTY_MACHINE_POOL_LIST_STATUS_BY_SERVER_ID);
}

export function useMachinePoolAccountIdByServerId(): Record<string, string> {
  return useStorage((state) => state.machinePoolAccountIdByServerId ?? EMPTY_MACHINE_POOL_ACCOUNT_ID_BY_SERVER_ID);
}

export function useMachinePoolStateForServers(serverIds: readonly string[]): MachinePoolStateForServers {
  let uniqueServerIdsKey = '';
  if (serverIds.length === 1) {
    uniqueServerIdsKey = serverIds[0] ?? '';
  } else if (serverIds.length > 1) {
    const seen = new Set<string>();
    for (const serverId of serverIds) {
      if (serverId) seen.add(serverId);
    }
    if (seen.size > 0) uniqueServerIdsKey = [...seen].join('\u0000');
  }
  const uniqueServerIds = React.useMemo<readonly string[]>(
    () => (uniqueServerIdsKey.length > 0 ? uniqueServerIdsKey.split('\u0000') : emptyArray as readonly string[]),
    [uniqueServerIdsKey],
  );
  const scope = React.useMemo<StorageSubscriptionScope>(() => (
    uniqueServerIds.length > 0
      ? {
          machinePoolListByServerId: uniqueServerIds,
          machinePoolListStatusByServerId: uniqueServerIds,
          machinePoolAccountIdByServerId: uniqueServerIds,
        }
      : EMPTY_STORAGE_SCOPE
  ), [uniqueServerIds]);
  const select = React.useCallback((state: StorageState): MachinePoolStateForServers => {
    if (uniqueServerIds.length === 0) return EMPTY_MACHINE_POOL_STATE_FOR_SERVERS;
    const lists = state.machinePoolListByServerId ?? EMPTY_MACHINE_POOL_LIST_BY_SERVER_ID;
    const statuses = state.machinePoolListStatusByServerId ?? EMPTY_MACHINE_POOL_LIST_STATUS_BY_SERVER_ID;
    const accounts = state.machinePoolAccountIdByServerId ?? EMPTY_MACHINE_POOL_ACCOUNT_ID_BY_SERVER_ID;
    const listByServerId: Record<string, MachinePoolViewV1[] | null> = {};
    const statusByServerId: Record<string, 'idle' | 'loading' | 'signedOut' | 'error'> = {};
    const accountIdByServerId: Record<string, string> = {};
    for (const serverId of uniqueServerIds) {
      if (Object.prototype.hasOwnProperty.call(lists, serverId)) {
        listByServerId[serverId] = lists[serverId]!;
      }
      if (Object.prototype.hasOwnProperty.call(statuses, serverId)) {
        statusByServerId[serverId] = statuses[serverId]!;
      }
      if (Object.prototype.hasOwnProperty.call(accounts, serverId)) {
        accountIdByServerId[serverId] = accounts[serverId]!;
      }
    }
    return { listByServerId, statusByServerId, accountIdByServerId };
  }, [uniqueServerIds]);
  return useStorage(select, scope, areMachinePoolStatesEqual);
}

const noopMachineSubscribe = () => () => {};
const readNullMachine = () => null;

/** Exact admitted content field; identity is retained by applyMachines, never by the reader. */
export function useMachineField<Section extends keyof MachineFieldContent, Field extends keyof MachineFieldContent[Section]>(
  machineId: string,
  section: Section,
  field: Field,
  options: Readonly<{ enabled?: boolean; serverId?: string | null }> = {},
): MachineFieldContent[Section][Field] | null {
  const store = getStorage();
  const enabled = options.enabled !== false;
  const serverId = options.serverId?.trim() || null;
  const normalizedMachineId = machineId.trim();
  const getSnapshot = React.useCallback(() => {
    const state = store.getState();
    return readMachineField(state, normalizedMachineId, section, field, serverId);
  }, [field, normalizedMachineId, section, serverId, store]);
  const subscribe = React.useCallback((listener: () => void) => subscribeMachineField(store, {
    machineId: normalizedMachineId, serverId, section, field,
  }, listener), [store, normalizedMachineId, serverId, section, field]);
  return React.useSyncExternalStore(
    enabled ? subscribe : noopMachineSubscribe,
    enabled ? getSnapshot : readNullMachine,
    enabled ? getSnapshot : readNullMachine,
  );
}

type AnyMachineFieldSpec = {
  [Section in keyof MachineFieldContent]: Readonly<{ section: Section; field: keyof MachineFieldContent[Section] }>;
}[keyof MachineFieldContent];

export type MachineFieldSpec<
  Section extends keyof MachineFieldContent = keyof MachineFieldContent,
  Field extends keyof MachineFieldContent[Section] = keyof MachineFieldContent[Section],
> = Readonly<{ section: Section; field: Field }>;

type MachineFieldsTuple<Specs extends readonly AnyMachineFieldSpec[]> = {
  readonly [K in keyof Specs]: Specs[K] extends Readonly<{ section: infer S; field: infer F }>
    ? S extends keyof MachineFieldContent
      ? F extends keyof MachineFieldContent[S]
        ? MachineFieldContent[S][F] | null
        : never
      : never
    : never;
};

/** Multiple admitted content fields on one Machine through a single store subscription. */
export function useMachineFields<const Specs extends readonly AnyMachineFieldSpec[]>(
  machineId: string,
  specs: Specs,
  options: Readonly<{ enabled?: boolean; serverId?: string | null }> = {},
): MachineFieldsTuple<Specs> {
  const store = getStorage();
  const enabled = options.enabled !== false;
  const serverId = options.serverId?.trim() || null;
  const normalizedMachineId = machineId.trim();
  const specsKey = specs.map((spec) => `${String(spec.section)}.${String(spec.field)}`).join('\u0000');
  const stableSpecs = React.useMemo(() => specs, [specsKey]);
  const emptyValues = React.useMemo(
    () => Object.freeze(stableSpecs.map(() => null)) as unknown as MachineFieldsTuple<Specs>,
    [stableSpecs],
  );
  const getDisabledSnapshot = React.useCallback(() => emptyValues, [emptyValues]);
  const getSnapshot = React.useMemo(() => {
    let previous: MachineFieldsTuple<Specs> = emptyValues;
    return (): MachineFieldsTuple<Specs> => {
      const state = store.getState();
      const next = stableSpecs.map((spec) => (
        spec.section === 'metadata'
          ? readMachineField(state, normalizedMachineId, 'metadata', spec.field, serverId)
          : readMachineField(state, normalizedMachineId, 'daemonState', spec.field, serverId)
      ));
      if (next.length === previous.length && next.every((value, index) => Object.is(value, previous[index]))) {
        return previous;
      }
      previous = next as unknown as MachineFieldsTuple<Specs>;
      return previous;
    };
  }, [emptyValues, normalizedMachineId, serverId, stableSpecs, store]);
  const subscribe = React.useCallback((listener: () => void) => subscribeMachineFields(store, {
    machineIds: [normalizedMachineId],
    serverId,
    fields: stableSpecs,
  }, listener), [store, normalizedMachineId, serverId, stableSpecs]);
  return React.useSyncExternalStore(
    enabled ? subscribe : noopMachineSubscribe,
    enabled ? getSnapshot : getDisabledSnapshot,
    enabled ? getSnapshot : getDisabledSnapshot,
  );
}

export function useMachine(machineId: string, enabled = true): Machine | null {
  const store = getStorage();
  const getSnapshot = React.useCallback(
    () => store.getState().machines[machineId] ?? null,
    [machineId, store],
  );
  const subscribe = React.useCallback((listener: () => void) => store.subscribe(listener, { machines: [machineId] }), [store, machineId]);
  const machine = React.useSyncExternalStore(
    enabled ? subscribe : noopMachineSubscribe,
    enabled ? getSnapshot : readNullMachine,
    enabled ? getSnapshot : readNullMachine,
  );
  useHistoricalMachineContent(undefined, machine?.historicalContentOmitted ? machineId : undefined);
  return machine;
}

export type MachineCliDetectionTarget = Readonly<{
  daemonStateVersion: number;
  isOnline: boolean;
}>;
export type MachineCliDetectionTargets = Readonly<Record<string, MachineCliDetectionTarget>>;

type MachineCliDetectionTargetCacheEntry = Readonly<{
  signature: string;
  target: MachineCliDetectionTarget;
}>;

function getStableMachineCliDetectionTarget(
  cache: Map<string, MachineCliDetectionTargetCacheEntry>,
  machineId: string,
  machine: Machine | null,
  isOnline: boolean,
  serverId: string | null = null,
): MachineCliDetectionTarget {
  const daemonStateVersion = machine?.daemonStateVersion ?? 0;
  const signature = `${daemonStateVersion}:${isOnline ? 'online' : 'offline'}`;
  // The same machine ID can have different facts on independently observed Homes.
  const cacheKey = JSON.stringify([serverId, machineId]);
  const cached = cache.get(cacheKey);
  if (cached?.signature === signature) {
    return cached.target;
  }
  const target = { daemonStateVersion, isOnline };
  cache.set(cacheKey, { signature, target });
  return target;
}

export function useMachineCliDetectionTarget(
  machineId: string | null,
  serverId?: string | null,
): MachineCliDetectionTarget {
  const store = getStorage();
  const normalizedMachineId = String(machineId ?? '').trim();
  const exactServerId = String(serverId ?? '').trim() || null;
  const cacheServerId = exactServerId
    ? resolveServerProfileScopeIdForIdentifier(exactServerId)
    : null;
  const presence = useMachinePresenceSummary(serverId, normalizedMachineId);
  const isOnline = presence.reachability === 'reachable';
  // Presence includes this reader's credential binding. A newly mounting
  // reader must not replace a settled reader's external-store snapshot.
  const cache = React.useRef(new Map<string, MachineCliDetectionTargetCacheEntry>());
  const targets = React.useMemo(
    () => (exactServerId && normalizedMachineId
      ? [{ serverId: exactServerId, machineId: normalizedMachineId }]
      : EMPTY_SERVER_SCOPED_MACHINE_TARGETS),
    [exactServerId, normalizedMachineId],
  );
  const getSnapshot = React.useCallback(() => {
    const state = store.getState();
    const machine = !normalizedMachineId ? null
      : exactServerId ? resolveServerScopedMachine(state, exactServerId, normalizedMachineId)
        : state.machines[normalizedMachineId] ?? null;
    return getStableMachineCliDetectionTarget(cache.current, normalizedMachineId, machine, isOnline, cacheServerId);
  }, [cacheServerId, exactServerId, isOnline, normalizedMachineId, store]);
  const subscribe = React.useCallback((listener: () => void) => {
    if (!normalizedMachineId) return noopMachineSubscribe();
    if (exactServerId) {
      return subscribeServerScopedMachineRecords(store, targets, listener);
    }
    return store.subscribe(listener, { machines: [normalizedMachineId] });
  }, [exactServerId, normalizedMachineId, store, targets]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function normalizeMachineCliDetectionTargetIds(machineIds: readonly string[]): string[] {
  return [...new Set(machineIds.map((machineId) => String(machineId ?? '').trim()).filter(Boolean))].sort();
}

/**
 * Projects currentness for a dynamic set through one store subscription.
 * Each entry reuses the exact-machine target owner above, so plural callers
 * do not duplicate daemon-version or online normalization.
 */
export function useMachineCliDetectionTargets(machineIds: readonly string[]): MachineCliDetectionTargets {
  const normalizedMachineIds = normalizeMachineCliDetectionTargetIds(machineIds);
  const normalizedMachineIdsKey = normalizedMachineIds.join('\u0000');
  const stableMachineIds = React.useMemo(() => normalizedMachineIds, [normalizedMachineIdsKey]);
  const presence = useMachinePresenceSummaries(null, stableMachineIds);
  const cache = React.useRef(new Map<string, MachineCliDetectionTargetCacheEntry>());
  const selectTargets = React.useCallback((state: StorageState): MachineCliDetectionTargets => {
    const targets: Record<string, MachineCliDetectionTarget> = {};
    for (const [index, machineId] of stableMachineIds.entries()) {
      targets[machineId] = getStableMachineCliDetectionTarget(cache.current, machineId, state.machines[machineId] ?? null, presence[index]?.reachability === 'reachable');
    }
    return targets;
  }, [presence, stableMachineIds]);
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ machines: stableMachineIds }),
    [stableMachineIds],
  );
  return useStorage(useShallow(selectTargets), scope);
}

/** Launch choices observe semantic inputs; live reachability remains owned by the presence hooks. */
export function useServerScopedLaunchMachine(serverId: string | null | undefined, machineId: string | null | undefined): Machine | null {
  const store = getStorage();
  const normalizedMachineId = machineId?.trim() ?? '';
  const activeServerId = useActiveServerSnapshot().serverId;
  const profilesGeneration = useServerProfilesGeneration();
  const targets = React.useMemo(
    () => (normalizedMachineId ? [{ serverId, machineId: normalizedMachineId }] : EMPTY_SERVER_SCOPED_MACHINE_TARGETS),
    [serverId, normalizedMachineId],
  );
  const select = React.useCallback((state: StorageState): Machine[] => {
    const machine = resolveServerScopedMachine(state, serverId, normalizedMachineId);
    return machine ? [machine] : emptyArray as Machine[];
  }, [serverId, normalizedMachineId, activeServerId, profilesGeneration]);
  const reconcile = React.useMemo(createLaunchSelectionReconciler, []);
  const selector = React.useMemo(() => createPresentedMachineInventorySelector(select, true, reconcile), [select, reconcile]);
  const getSnapshot = React.useCallback(() => selector(store.getState()), [selector, store]);
  return useServerScopedMachineSnapshot(targets, getSnapshot, Boolean(normalizedMachineId))[0] ?? null;
}

export function useServerScopedMachinePresentation(
  serverId: string | null | undefined,
  machineId: string | null | undefined,
  view: 'facts' | 'full' = 'facts',
): Machine | null {
  const store = getStorage();
  const id = machineId?.trim() ?? '';
  const targets = React.useMemo(
    () => (id ? [{ serverId, machineId: id }] : EMPTY_SERVER_SCOPED_MACHINE_TARGETS),
    [serverId, id],
  );
  const getSnapshot = React.useMemo(() => {
    if (!id) return () => null;
    const read = view === 'facts'
      ? machineInventoryPresentation(store).createFactsSelection(serverId, id)
      : (state: StorageState) => resolveServerScopedMachine(state, serverId, id);
    return () => read(store.getState());
  }, [store, serverId, id, view]);
  const machine = useServerScopedMachineSnapshot(targets, getSnapshot, Boolean(id));
  useHistoricalMachineContent(serverId, machine?.historicalContentOmitted ? id : undefined);
  return machine;
}

/** Read selected records without opening historical content. A primitive or shallow projection retains equal outputs. */
export function useServerScopedMachineRecordSelection<T>(
  targets: readonly ServerScopedMachineRecordTarget[],
  select: (state: StorageState) => T,
  observeInventoryNames = false,
): T {
  const store = getStorage();
  const selectSnapshot = useShallow(select);
  const getSnapshot = () => selectSnapshot(store.getState());
  const subscribe = React.useCallback((listener: () => void) =>
    subscribeServerScopedMachineRecords(store, targets, listener, observeInventoryNames), [store, targets, observeInventoryNames]);
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Ordered raw records for joined presentation, with no background content demand. */
export function useServerScopedMachineRecords(targets: readonly ServerScopedMachineRecordTarget[]): readonly (Machine | null)[] {
  return useServerScopedMachineRecordSelection(targets, state =>
    targets.map(({ serverId, machineId }) => resolveServerScopedMachine(state, serverId, machineId)));
}

export function useServerScopedMachine(serverId: string | null | undefined, machineId: string | null | undefined): Machine | null;
export function useServerScopedMachine<T>(serverId: string | null | undefined, machineId: string | null | undefined, select: (machine: Machine | null) => T): T;
export function useServerScopedMachine<T>(serverId: string | null | undefined, machineId: string | null | undefined, select?: (machine: Machine | null) => T): T | Machine | null {
  const normalizedMachineId = typeof machineId === 'string' ? machineId.trim() : '';
  const targets = React.useMemo(() => [{ serverId, machineId: normalizedMachineId }], [serverId, normalizedMachineId]);
  const [value, historicalDemand] = useServerScopedMachineRecordSelection(targets, state => {
    const machine = normalizedMachineId ? resolveServerScopedMachine(state, serverId, normalizedMachineId) : null;
    return [select ? select(machine) : machine, machine?.historicalContentOmitted ? normalizedMachineId : undefined] as const;
  });
  useHistoricalMachineContent(serverId, historicalDemand);
  return value;
}

/**
 * A Machine's name as rows show it, subscribed to that name rather than the record presence heartbeats replace.
 * While sync re-reads the row (no content and no availability yet) the name it last settled stands, so a row
 * goes from its locked or previous name straight to the opened one and never through an empty label.
 */
export function useServerScopedMachineLabel(serverId: string | null | undefined, machineId: string | null | undefined): string | null {
  return useServerScopedMachineLabelState(serverId, machineId) ?? null;
}

/** Undefined means the name is still opening. Null means the owner has no name to show. */
export function useServerScopedMachineLabelState(
  serverId: string | null | undefined,
  machineId: string | null | undefined,
): string | null | undefined {
  return useServerScopedMachineNameState(serverId, machineId, false);
}

/** Inline references can omit the Machine's name when the Home cannot show one. */
export function useServerScopedMachineName(serverId: string | null | undefined, machineId: string | null | undefined): string | null {
  return useServerScopedMachineNameState(serverId, machineId, true) ?? null;
}

function useServerScopedMachineNameState(
  serverId: string | null | undefined,
  machineId: string | null | undefined,
  nameOnly: boolean,
): string | null | undefined {
  const store = getStorage();
  const id = machineId?.trim() ?? '';
  usePreferredLanguage(Boolean(id));
  const targets = React.useMemo(() => [{ serverId, machineId: id }], [serverId, id]);
  const settled = React.useRef<Readonly<{ scopeId: string; accountId: string | undefined; id: string; label: string | null }> | null>(null);
  const [label, historicalDemand, scopeId, accountId, managedHomeId, managedId, hint] = useServerScopedMachineRecordSelection(targets, state => {
    if (!id) return [null, undefined] as const;
    const machine = resolveServerScopedMachine(state, serverId, id);
    const historicalDemand = machine?.historicalContentOmitted ? id : undefined;
    const previous = settled.current;
    const accountId = state.profileScope?.accountId;
    const scopeId = resolveServerProfileScopeIdForIdentifier(serverId || getActiveServerSnapshot().serverId);
    if (machine ? isMachineDisplayHydrating(machine)
      : state.machineListByServerId[scopeId] === undefined || state.machineListStatusByServerId[scopeId] === 'loading') {
      const label = previous?.id === id && previous.scopeId === scopeId && previous.accountId === accountId ? previous.label : undefined;
      return [label, historicalDemand] as const;
    }
    const inventory = machineInventoryPresentation(store).home(state, scopeId, 'name') ?? [];
    const label = nameOnly ? readDisplayedMachineName(machine, inventory) : getSettledMachineDisplayName(machine, inventory);
    settled.current = { scopeId, accountId, id, label };
    const reference = readManagedMachineNameReference(machine);
    return [label, historicalDemand, reference && scopeId, reference && accountId, reference?.homeId, reference?.managedId,
      reference && machine ? getMachineDisplayNameParts(machine, inventory).hint : null] as const;
  }, true);
  useHistoricalMachineContent(serverId, historicalDemand);
  const enrollment = React.useMemo(() => scopeId && accountId && managedHomeId && managedId
    ? { scope: { serverId: scopeId, accountId }, homeId: managedHomeId, managedId, enrolledMachineId: id } : null,
  [scopeId, accountId, managedHomeId, managedId, id]);
  const subscribe = React.useCallback((listener: () => void) => {
    if (!enrollment) return () => {};
    const unsubscribe = subscribeAdmittedManagedEnrollmentName(enrollment, listener);
    const retirement = captureActiveServerAccountScopeLifetime()?.onRetire(() => queueMicrotask(listener));
    return () => { retirement?.dispose(); unsubscribe(); };
  }, [enrollment]);
  const read = React.useCallback(() => enrollment ? readAdmittedManagedEnrollmentName(enrollment) : undefined, [enrollment]);
  const managedName = React.useSyncExternalStore(subscribe, read, () => undefined);
  return managedName ? formatMachineDisplayNameParts({ name: managedName, hint: hint ?? null }) : label;
}

/** Visible exact readers reopen a compact row through the scoped inventory owner. */
function useHistoricalMachineContent(
  serverId: string | null | undefined,
  demand: string | readonly string[] | undefined,
): void {
  React.useEffect(() => {
    if (!demand?.length) return;
    const home = serverId || getActiveServerSnapshot().serverId;
    const machineIds = typeof demand === 'string' ? [demand] : demand;
    void sync.refreshMachines({ serverId: home, machineIds }).catch(() => {
      // A later open or Machine change can acquire the row again.
    });
  }, [serverId, demand]);
}

function useServerScopedMachineSnapshot<T>(
  targets: readonly ServerScopedMachineRecordTarget[],
  getSnapshot: () => T,
  enabled: boolean,
): T {
  const store = getStorage();
  const subscribe = React.useCallback(
    (listener: () => void) => subscribeServerScopedMachineRecords(store, targets, listener),
    [store, targets],
  );
  return React.useSyncExternalStore(
    enabled ? subscribe : noopMachineSubscribe,
    getSnapshot,
    getSnapshot,
  );
}

export function useAllSessions(): Session[] {
  return useStorage(
    useShallow((state) => {
      if (!state.isDataReady) return emptyArray as Session[];
      return sortValuesByUpdatedAtDescending(state.sessions);
    })
  );
}

export type SessionJoinFact = Readonly<{ id: string; serverId: string | undefined }>;
const NO_SESSION_JOIN_TUPLES: unknown[] = [];

/**
 * The Session identity a consumer joins against (newest first), for owners that only match Sessions to
 * other facts and read the rest from the store when they need it. A streaming Session replaces its record
 * on every update but keeps `metadata`, so the flat (id, serverId, metadata) tuples stay shallow-equal and
 * the consumer does not render for output it cannot show; a metadata change (the input of Machine-target
 * resolution) still does.
 */
export function useSessionJoinFacts(): readonly SessionJoinFact[] {
  const tuples = useStorage(
    useShallow((state) => {
      if (!state.isDataReady) return NO_SESSION_JOIN_TUPLES;
      const flat: unknown[] = [];
      for (const session of sortValuesByUpdatedAtDescending(state.sessions)) flat.push(session.id, session.serverId, session.metadata);
      return flat;
    })
  );
  return React.useMemo(() => {
    const facts: SessionJoinFact[] = [];
    for (let index = 0; index < tuples.length; index += 3) {
      facts.push({ id: tuples[index] as string, serverId: tuples[index + 1] as string | undefined });
    }
    return facts;
  }, [tuples]);
}

const NO_SESSION_ROW_FACTS: unknown[] = [];

/**
 * Every Session (newest first) projected to the few facts a list screen renders, for screens that list
 * Sessions but are not transcript surfaces. `project` returns a fixed-shape tuple of primitives (or
 * stored objects compared by identity, such as `metadata`), or null to omit the Session. A streaming
 * Session replaces its record but none of those facts, so the result keeps its identity and the screen
 * does not render; `enabled: false` subscribes to nothing that changes.
 */
export function useSessionRowFacts<Row extends readonly unknown[]>(
  project: (session: Session) => Row | null,
  enabled = true,
): readonly Row[] {
  // Subscribed to the Sessions alone, and not at all while off: no other store change re-sorts or re-projects them.
  const flat = useStorage(
    useShallow((state) => {
      if (!enabled || !state.isDataReady) return NO_SESSION_ROW_FACTS;
      const out: unknown[] = [];
      for (const session of sortValuesByUpdatedAtDescending(state.sessions)) {
        const row = project(session);
        if (row) out.push(row.length, ...row);
      }
      return out;
    }),
    enabled ? SESSION_ROW_FACTS_SCOPE : EMPTY_STORAGE_SCOPE,
  );
  return React.useMemo(() => {
    const rows: Row[] = [];
    for (let index = 0; index < flat.length; index += 1 + (flat[index] as number)) {
      rows.push(flat.slice(index + 1, index + 1 + (flat[index] as number)) as unknown as Row);
    }
    return rows;
  }, [flat]);
}

export function useAllSessionsForAttention(): Session[] {
  return useStorage(
    useShallow((state) => sortValuesByUpdatedAtDescending(state.sessions))
  );
}

export function useAllSessionListRenderables(): SessionListRenderableSession[] {
  const activeServerId = normalizeTrimmedString(useActiveServerSnapshot().serverId);
  return useStorage(
    useShallow((state) => {
      if (!state.isDataReady) return emptyArray as SessionListRenderableSession[];
      return sortValuesByUpdatedAtDescending(
        readSessionListRowsForServerId(state.sessionListRowsByServerId, activeServerId)
        ?? EMPTY_SESSION_LIST_RENDERABLES_BY_ID,
      );
    })
  );
}

function normalizeOptionalString(value: string | null | undefined): string | null {
  const normalized = typeof value === 'string' ? value.trim() : '';
  return normalized ? normalized : null;
}

function appendSessionListAttentionRows(params: Readonly<{
  rows: SessionListAttentionRow[];
  seenKeys: Set<string>;
  serverId: string | null;
  serverName?: string | null;
  sessions: Readonly<Record<string, SessionListRenderableSession>> | null | undefined;
}>): void {
  const sessions = params.sessions;
  if (!sessions || typeof sessions !== 'object') return;

  const serverId = normalizeOptionalString(params.serverId);
  const serverName = normalizeOptionalString(params.serverName);
  for (const sessionIdRaw in sessions) {
    const sessionId = normalizeOptionalString(sessionIdRaw);
    if (!sessionId) continue;
    const session = sessions[sessionIdRaw];
    if (!session) continue;

    // Structured tuple, never a delimiter: a Home named `local`, a delimiter-bearing Home id and
    // a row with no Home binding must all stay distinct here (L07-R36).
    const key = JSON.stringify([serverId, session.id]);
    if (params.seenKeys.has(key)) continue;
    params.seenKeys.add(key);
    params.rows.push({ serverId, serverName, session });
  }
}

/**
 * The raw per-Home list observation for every currently known Home. It is the one currentness
 * fact Lane 07 surfaces project through `buildSessionContextFacts`; no consumer re-derives
 * staleness from Session timestamps or its own clock.
 */
export function useSessionListHomeObservations(
  queryStatesByServerId?: Readonly<Record<string, SessionListQueryHomeState | undefined>>,
): SessionListHomeObservationByServerId {
  const cacheByServerId = useStorage((state) => state.concurrentSessionListCacheByServerId);

  return React.useMemo(() => buildSessionListHomeObservations({
    concurrentSessionListCacheByServerId: cacheByServerId,
    queryStatesByServerId,
  }), [cacheByServerId, queryStatesByServerId]);
}

export function useAllSessionListAttentionRows(): SessionListAttentionRow[] {
  const snapshot = useStorage(
    useShallow((state) => ({
      isDataReady: state.isDataReady,
      sessionListRowsByServerId: state.sessionListRowsByServerId,
      ordinarySessionListMembershipByServerId: state.ordinarySessionListMembershipByServerId,
      concurrentSessionListCacheByServerId: state.concurrentSessionListCacheByServerId,
    }))
  );

  return React.useMemo(() => {
    const rows: SessionListAttentionRow[] = [];
    const seenKeys = new Set<string>();

    for (const serverIdRaw in snapshot.ordinarySessionListMembershipByServerId ?? {}) {
      const serverId = normalizeOptionalString(serverIdRaw);
      if (!serverId) continue;
      const rowsForServer = snapshot.sessionListRowsByServerId?.[serverIdRaw];
      const membership = snapshot.ordinarySessionListMembershipByServerId?.[serverIdRaw] ?? [];
      const sessions = Object.fromEntries(
        membership.flatMap((sessionId) => {
          const row = rowsForServer?.[sessionId];
          return row ? [[sessionId, row] as const] : [];
        }),
      );
      appendSessionListAttentionRows({
        rows,
        seenKeys,
        serverId,
        serverName: snapshot.concurrentSessionListCacheByServerId?.[serverIdRaw]?.serverName ?? null,
        sessions,
      });
    }

    if (rows.length > 1) {
      rows.sort((left, right) => right.session.updatedAt - left.session.updatedAt);
    }
    return rows;
  }, [
    snapshot.concurrentSessionListCacheByServerId,
    snapshot.ordinarySessionListMembershipByServerId,
    snapshot.sessionListRowsByServerId,
  ]);
}

export function useLocalSettingMutable<K extends keyof LocalSettings>(
  name: K
): [LocalSettings[K], (value: LocalSettings[K]) => void] {
  const applyLocalSettings = useApplyLocalSettings();
  const setValue = React.useCallback(
    (value: LocalSettings[K]) => {
      applyLocalSettings({ [name]: value } as Partial<LocalSettings>);
    },
    [applyLocalSettings, name]
  );
  const value = useLocalSetting(name);
  return [value, setValue];
}

// Project management hooks
export function useProject(projectId: string | null) {
  return useStorage(useShallow((state) => (projectId ? state.getProject(projectId) : null)));
}

export function useProjectForSession(sessionId: string | null, serverId?: string | null) {
  return useStorage(
    useShallow((state) => (sessionId ? state.getProjectForSession(sessionId, serverId) : null))
  );
}

/**
 * The workspace root the session targets.
 *
 * The project lookup is resolved purely, not through the store's `getProjectForSession`, which
 * reads *by writing*: it calls `projectManager.addSession`, which re-files the session across
 * several `Map`s. This selector is what zustand runs as its snapshot-equality check, so it
 * re-executes for every mounted consumer on every publish — a transcript mounts one consumer per
 * row wrapper and a streaming session publishes continuously — and the machine-target resolver
 * reaches the lookup twice per resolution, so the writes multiply by rows x publishes x 2. The
 * registration is redundant besides: `applySessions` re-files every session whose project grouping
 * fields moved, so the manager is maintained by its producer rather than by its readers.
 *
 * The result is a plain `string | null`, so `useShallow` would only add a ref and a wrapper — the
 * default `Object.is` snapshot check is already exact for a primitive.
 */
export function useSessionWorkspacePath(sessionId: string | null, serverId?: string | null): string | null {
  const profilesGeneration = useServerProfilesGeneration();
  const resolveScopeId = React.useMemo(() => captureServerProfileScopeResolver(), [profilesGeneration]);
  useActiveServerSnapshot();
  const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
  const exactServerId = normalizeTrimmedString(serverId);
  const inferredServerPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(
    () => (!exactServerId && normalizedSessionId
      ? [['state', 'sessions', normalizedSessionId], ['state', 'ordinarySessionListMembershipByServerId']]
      : EMPTY_STORAGE_PATHS),
    [exactServerId, normalizedSessionId],
  );
  const inferredServerId = useStoragePathsSelector(
    inferredServerPaths,
    (state) => (!exactServerId && normalizedSessionId
      ? resolveSessionAddressFromLocalState(state, normalizedSessionId)?.serverId ?? null
      : null),
  );
  const effectiveServerId = exactServerId || inferredServerId || '';
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    if (!normalizedSessionId) return EMPTY_STORAGE_PATHS;
    const paths: (readonly PropertyKey[])[] = [
      ['state', 'sessions', normalizedSessionId],
      ['state', 'machines'],
    ];
    if (effectiveServerId) {
      paths.push(...buildSessionListRowLeafSubscriptionPaths(
        [{ serverId: effectiveServerId, sessionId: normalizedSessionId }],
        resolveScopeId,
        false,
      ));
    }
    return paths;
  }, [effectiveServerId, normalizedSessionId, resolveScopeId]);
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => {
      if (!normalizedSessionId) return null;
      return resolveWorkspaceTargetForSessionFromState({
        sessions: state.sessions,
        sessionListRowsByServerId: state.sessionListRowsByServerId,
        ordinarySessionListMembershipByServerId: state.ordinarySessionListMembershipByServerId,
        machines: state.machines,
        sessionListIndexByServerId: state.sessionListIndexByServerId,
        getProjectForSession: createProjectForSessionResolver(state.sessions),
        // A qualified caller names the Home; only an unqualified one may fall back to
        // same-id cache discovery, which cannot separate two Homes hosting one Session id.
      }, exactServerId ? { sessionId: normalizedSessionId, serverId: exactServerId } : normalizedSessionId)?.rootPath ?? null;
    },
  );
}

export function useSessionRpcAvailabilityState(sessionId: string | null, serverId?: string | null): Readonly<{
  sessionExists: boolean;
  sessionRpcAvailable: boolean;
}> {
  const normalizedServerId = normalizeTrimmedString(serverId);
  const subscriptionPaths = React.useMemo<readonly (readonly PropertyKey[])[]>(() => {
    if (!sessionId) return EMPTY_STORAGE_PATHS;
    return normalizedServerId
      ? [['state', 'sessionListRowsByServerId', normalizedServerId, sessionId]]
      : [['state', 'sessions', sessionId]];
  }, [normalizedServerId, sessionId]);
  return useStoragePathsSelector(
    subscriptionPaths,
    (state) => resolveSessionRpcAvailabilityState(state, sessionId, serverId),
    shallow,
  );
}

export { useProjectSessions } from '../domains/session/listing/useProjectSessions';
export {
  useProjectScmStatus, useSessionProjectScmStatus, useProjectScmSnapshot,
  useSessionProjectScmIsRepo, useSessionProjectScmSnapshot, useSessionProjectScmSummarySnapshot, useSessionProjectScmSnapshotError,
  useWorkspaceScmStatus, useWorkspaceScmSnapshot, useWorkspaceScmFileSnapshot, useWorkspaceScmSummarySnapshot, useWorkspaceScmSnapshotError,
  useWorkspaceScmCommitSelectionPaths, useWorkspaceScmCommitSelectionPatches,
  useWorkspaceScmOperationLog, useWorkspaceScmInFlightOperation,
  useSessionProjectScmCommitSelectionPaths, useSessionProjectScmCommitSelectionPatches,
  useSessionProjectScmOperationLog, useSessionProjectScmInFlightOperation,
} from './scmHooks';

/**
 * Registers the mounted SCM surface's exact Session address, so realtime routing and the
 * workspace-mutation side channel can never match the same Session id on another Home.
 */
export function useSessionRealtimeScmTranscriptConsumer(
  address: Readonly<{ serverId?: string | null; sessionId: string | null }>,
  snapshot: ScmWorkingSnapshot | null,
): void {
  const mountedScmConsumerResetVersion = React.useSyncExternalStore(
    subscribeMountedSessionRealtimeScmConsumerScopeResets,
    getMountedSessionRealtimeScmConsumerScopeResetVersion,
    getMountedSessionRealtimeScmConsumerScopeResetVersion,
  );
  const sessionId = address.sessionId;
  const serverId = address.serverId ?? null;

  React.useEffect(() => {
    if (!sessionId) return undefined;
    const scope = snapshot
      ? buildSessionRealtimeScmScopeFromSnapshot(getStorage().getState(), { serverId, sessionId }, snapshot)
        ?? { serverId, sessionId }
      : { serverId, sessionId };
    return registerSessionRealtimeScmConsumerScope(scope);
  }, [mountedScmConsumerResetVersion, serverId, sessionId, snapshot]);
}

export function useSessionRepositoryTreeExpandedPaths(sessionId: string | null): string[] {
  return useStorage(
    useShallow((state) => (sessionId ? state.getSessionRepositoryTreeExpandedPaths(sessionId) : []))
  );
}

export function useWorkspaceRepositoryTreeExpandedPaths(scope: WorkspaceScopeBase | null): string[] {
  const cacheKey = React.useMemo(() => {
    if (!scope) return null;
    try {
      return buildWorkspaceCacheKey(scope);
    } catch {
      return null;
    }
  }, [scope]);

  return useStorage(
    useShallow((state) => (cacheKey ? state.getWorkspaceRepositoryTreeExpandedPaths(scope as WorkspaceScopeBase) : []))
  );
}

export function useSessionLastMobileSurface(
  sessionId: string | null,
  serverId?: string | null,
): SessionMobileSurface | null {
  const activeServer = useActiveServerSnapshot();
  const persistenceKeys = useStorage(useShallow((state) => {
    if (!sessionId) return null;
    const normalizedSessionId = normalizeSessionId(sessionId);
    if (!normalizedSessionId) return null;
    return resolveSessionLastMobileSurfacePersistenceKeysFromState(
      state,
      normalizedSessionId,
      activeServer.serverId,
      serverId,
    );
  }));
  const currentStorageKey = persistenceKeys?.realmQualifiedStorageKey ?? null;
  const predecessorStorageKey = persistenceKeys?.predecessorServerQualifiedStorageKey ?? null;
  const current = usePersistentUiStateValue(sessionLastMobileSurfaceState, currentStorageKey);
  const predecessor = usePersistentUiStateValue(sessionLastMobileSurfaceState, predecessorStorageKey);
  const selection = readSessionMobileSurfaceWithPredecessor({
    ...(currentStorageKey && current ? { [currentStorageKey]: current } : {}),
    ...(predecessorStorageKey && predecessor ? { [predecessorStorageKey]: predecessor } : {}),
  }, persistenceKeys);
  const predecessorSurface = selection.predecessorSurface;

  React.useEffect(() => {
    if (!currentStorageKey || !predecessorStorageKey || !predecessorSurface) return;
    const currentPredecessorSurface = sessionLastMobileSurfaceState.read(predecessorStorageKey);
    if (!currentPredecessorSurface) return;
    if (sessionLastMobileSurfaceState.read(currentStorageKey) === undefined) {
      sessionLastMobileSurfaceState.set(currentStorageKey, currentPredecessorSurface);
    }
    sessionLastMobileSurfaceState.remove(predecessorStorageKey);
  }, [currentStorageKey, predecessorStorageKey, predecessorSurface]);

  return selection.surface;
}

export function usePersistSessionLastMobileSurface(): (
  sessionId: string,
  surface: SessionMobileSurface,
  serverId?: string | null,
) => void {
  const activeServer = useActiveServerSnapshot();
  return React.useCallback((sessionId, surface, serverId) => {
    const normalizedSessionId = normalizeSessionId(sessionId);
    if (!normalizedSessionId) return;
    const state = getStorage().getState();
    const persistenceKeys = resolveSessionLastMobileSurfacePersistenceKeysFromState(
      state,
      normalizedSessionId,
      activeServer.serverId,
      serverId,
    );
    if (!persistenceKeys) return;
    const currentStorageKey = persistenceKeys.realmQualifiedStorageKey;
    const predecessorStorageKey = persistenceKeys.predecessorServerQualifiedStorageKey;
    sessionLastMobileSurfaceState.set(currentStorageKey, surface);
    sessionLastMobileSurfaceState.remove(predecessorStorageKey);
  }, [activeServer.serverId]);
}

export { readSessionCompanionPreferenceSlotFromState, useSessionCompanionPreferenceSlot, useMutateSessionCompanionPreference } from './sessionCompanion';
export type { SessionCompanionPreferenceEntry, SessionCompanionPreferenceSlot } from './sessionCompanion';

export function useProjectLastMobileSurface(workspaceRefId: string | null, explicitServerId?: string | null): ProjectRememberedSelectionId | null {
  const activeServer = useActiveServerSnapshot();
  const storageKey = useStorage((state) => {
    if (!workspaceRefId) return null;
    return resolveProjectLastMobileSurfaceStorageKeyFromState(
      state,
      workspaceRefId,
      activeServer.serverId,
      explicitServerId,
    );
  });
  return usePersistentUiStateValue(projectLastMobileSurfaceState, storageKey) ?? null;
}

export function usePersistProjectLastMobileSurface(): (
  workspaceRefId: string,
  surface: ProjectRememberedSelectionId,
  serverId?: string | null,
) => void {
  const activeServer = useActiveServerSnapshot();
  return React.useCallback((workspaceRefId, surface, serverId) => {
    const state = getStorage().getState();
    const storageKey = resolveProjectLastMobileSurfaceStorageKeyFromState(
      state,
      workspaceRefId,
      activeServer.serverId,
      serverId,
    );
    if (!storageKey) return;
    projectLastMobileSurfaceState.set(storageKey, surface);
  }, [activeServer.serverId]);
}

// Artifact hooks
export function useArtifacts(view?: ArtifactInventoryView | 'none'): DecryptedArtifact[] {
  const artifacts = useStorage((state) => view === 'browserListed' ? state.artifactBrowserArtifacts
    : view === 'promptLibrary' ? state.artifactPromptLibraryArtifacts : view === 'none' ? EMPTY_ARTIFACT_ROWS : state.artifacts);
  return React.useMemo(() => sortValuesByUpdatedAtDescending(artifacts)
    .filter((artifact) => !artifact.draft), [artifacts]);
}

/** Attention consumers share the Inbox owner's admitted open requests, never settled receipts. */
/**
 * The Discussion attention facts a list reads (Artifact id and its attention) for its own Discussions, newest
 * first. Projected in the selector and retained: an Artifact write that moves none of these facts (a newer
 * timestamp, a body read, another Discussion's request) renders nothing.
 */
export function useDiscussionApprovalAttentionEntries(discussionIds: readonly string[]): readonly DiscussionApprovalAttentionFact[] {
  const idsKey = JSON.stringify(discussionIds);
  const select = React.useMemo(() => {
    const ids = new Set(JSON.parse(idsKey) as string[]);
    let source: StorageState['artifactDiscussionAttentionEntries'] | undefined;
    let facts: readonly DiscussionApprovalAttentionFact[] | undefined;
    return (state: StorageState) => {
      const entries = state.artifactDiscussionAttentionEntries;
      if (facts && entries === source) return facts;
      source = entries;
      facts = retainDeep(facts, Object.values(entries)
        .filter(entry => entry.discussionAttention !== null && ids.has(entry.discussionAttention.discussionId))
        .sort((a, b) => b.artifact.updatedAt - a.artifact.updatedAt)
        .map((entry): DiscussionApprovalAttentionFact => ({ artifact: { id: entry.artifact.id }, discussionAttention: entry.discussionAttention })));
      return facts;
    };
  }, [idsKey]);
  return useStorage(select);
}

const EMPTY_ARTIFACT_ROWS: Record<string, DecryptedArtifact> = Object.freeze({});

/** Exact body demand for mounted Inbox presenters. */
export function useInboxArtifactBodyHydration(
  artifacts: readonly DecryptedArtifact[] | Readonly<Record<string, DecryptedArtifact>>,
  fallbackServerId: string | null | undefined,
  accountId: string | null | undefined,
  /** Also hydrate approval bodies for a consumer that presents the request's content. */
  approvalBodies = true,
  options?: Readonly<{ retainedRows?: typeof artifacts; includeDismissedNotices?: boolean }>,
): Readonly<{ pending: boolean; failed: boolean; retry: () => void }> {
  const retainedRows = options?.retainedRows ?? artifacts;
  const includeDismissedNotices = options?.includeDismissedNotices;
  const requests = React.useMemo(
    () => listInboxArtifactBodyHydrationRequests(Array.isArray(artifacts) ? artifacts : Object.values(artifacts), fallbackServerId, accountId,
      { approvalBodies, includeDismissedNotices }),
    [artifacts, fallbackServerId, accountId, approvalBodies, includeDismissedNotices],
  );
  const retainedIds = React.useMemo(() => listInboxArtifactBodyHydrationRequests(
    (Array.isArray(retainedRows) ? retainedRows : Object.values(retainedRows)).filter(row => row.body !== undefined),
    fallbackServerId, accountId, { approvalBodies, includeHydrated: true, includeDismissedNotices },
  ).filter(request => fallbackServerId && areServerProfileIdentifiersEquivalent(request.serverId, fallbackServerId))
    .map(request => request.artifactId), [retainedRows, fallbackServerId, accountId, approvalBodies, includeDismissedNotices]);
  useRetainArtifactBodies(retainedIds, fallbackServerId, accountId);
  const key = JSON.stringify(requests);
  const requestsRef = React.useRef(requests);
  requestsRef.current = requests;
  const [retryVersion, retry] = React.useReducer((value: number) => value + 1, 0);
  const [attempt, setAttempt] = React.useState<Readonly<{ key: string; pending: boolean; failed: boolean }> | null>(null);
  React.useEffect(() => {
    // Nothing to hydrate settles nothing; `pending` is already false for an empty key.
    if (requestsRef.current.length === 0) return;
    // A new key is pending by derivation (`attempt.key !== key`); only a retry of the settled key resets it.
    setAttempt(previous => previous?.key === key ? { key, pending: true, failed: false } : previous);
    let current = true;
    const artifactIdsByServerId = new Map<string, string[]>();
    for (const request of requestsRef.current) {
      const ids = artifactIdsByServerId.get(request.serverId) ?? [];
      ids.push(request.artifactId);
      artifactIdsByServerId.set(request.serverId, ids);
    }
    void Promise.all([...artifactIdsByServerId].map(([serverId, artifactIds]) =>
      sync.hydrateSessionApprovalArtifacts(serverId, artifactIds))).then(() => {
        if (current) setAttempt({ key, pending: false, failed: false });
      }, error => {
        log.log(`Inbox artifact hydration failed: ${error instanceof Error ? error.name : 'unknown'}`);
        if (current) setAttempt({ key, pending: false, failed: true });
      });
    return () => { current = false; };
  }, [key, retryVersion]);
  return { pending: requests.length > 0 && (attempt?.key !== key || attempt.pending),
    failed: requests.length > 0 && attempt?.key === key && attempt.failed, retry };
}

export function useArtifactsLoaded(selection?: ArtifactInventorySelection): boolean {
  return useStorage((state) => state.isDataReady && isArtifactInventoryReady(state, selection));
}

function collectOpenApprovalSessionReferenceListFromEntries(
  entries: StorageState['artifactOpenApprovalEntries'],
  previousReferences: ReadonlyArray<OpenApprovalSessionReference>,
): ReadonlyArray<OpenApprovalSessionReference> {
  const references = collectOpenApprovalSessionReferenceFacts(Object.values(entries).flatMap(entry => entry.references), previousReferences);
  return references.length === 0 ? emptyOpenApprovalSessionReferences : references;
}

export function useOpenApprovalSessionReferences(): ReadonlyArray<OpenApprovalSessionReference> {
  const selectorRef = React.useRef<((state: StorageState) => ReadonlyArray<OpenApprovalSessionReference>) | null>(null);
  if (!selectorRef.current) {
    let previousIsDataReady: boolean | null = null;
    let previousEntries: StorageState['artifactOpenApprovalEntries'] | null = null;
    let previousReferences: ReadonlyArray<OpenApprovalSessionReference> = emptyOpenApprovalSessionReferences;

    selectorRef.current = (state) => {
      if (state.isDataReady === previousIsDataReady && state.artifactOpenApprovalEntries === previousEntries) {
        return previousReferences;
      }

      previousIsDataReady = state.isDataReady;
      previousEntries = state.artifactOpenApprovalEntries;
      previousReferences = state.isDataReady
        ? collectOpenApprovalSessionReferenceListFromEntries(state.artifactOpenApprovalEntries, previousReferences)
        : emptyOpenApprovalSessionReferences;
      return previousReferences;
    };
  }

  return useStorage(useShallow(selectorRef.current));
}

export function useOpenApprovalArtifactsForSession(
  target: SessionAddress | null | undefined,
): ReadonlyArray<OpenApprovalAttentionArtifactForSession> {
  useSessionOpenApprovalBodyDemand(target);
  return useSessionApprovalArtifacts(target, null, 'open');
}

/** The same open approvals, by id, for a reader outside React. */
export function readOpenApprovalIdsForSession(state: StorageState, target: SessionAddress): ReadonlySet<string> {
  const rows = state.isDataReady ? state.artifactApprovalArtifactsBySessionId[target.sessionId] : undefined;
  return new Set(rows ? listOpenApprovalArtifactsForSession(Object.values(rows), target, {
    knownSessionAddresses: listSessionAddressesForSessionIdFromLocalState(state, target.sessionId),
  }).map(entry => entry.artifact.id) : []);
}

/**
 * A mounted approval row reads its own body (quick actions, requester, review). The Inbox list itself
 * groups and counts from header facts, so only rows a person can see read bodies.
 */
export function useOpenApprovalArtifactBodyDemand(
  artifact: DecryptedArtifact | null | undefined,
  requestedServerId?: string,
): void {
  const serverId = useStorage(state => state.isDataReady ? state.profileScope?.serverId ?? null : null);
  const request = artifact && (requestedServerId === undefined || areServerProfileIdentifiersEquivalent(serverId, requestedServerId)) ? listOpenApprovalInboxArtifactHydrationRequests([artifact], serverId, true)[0] ?? null : null;
  const requestServerId = request?.serverId ?? null;
  const artifactId = request?.artifactId ?? null;
  const needsBody = artifact?.body === undefined;
  useRetainArtifactBodies(artifactId ? [artifactId] : [], requestServerId);
  React.useEffect(() => {
    if (!requestServerId || !artifactId || !needsBody) return;
    void sync.hydrateSessionApprovalArtifacts(requestServerId, [artifactId]).catch(error => {
      log.log(`Open approval hydration failed: ${error instanceof Error ? error.name : 'unknown'}`);
    });
  }, [requestServerId, artifactId, needsBody]);
}

/** A mounted Session surface demands bodies only for its own open requests (the shell count reads headers). */
function useSessionOpenApprovalBodyDemand(target: SessionAddress | null | undefined): void {
  const sessionId = target?.sessionId;
  const approvalScope = React.useMemo<StorageSubscriptionScope>(
    () => (sessionId ? { artifactApprovalArtifactsBySessionId: [sessionId] } : EMPTY_STORAGE_SCOPE),
    [sessionId],
  );
  const rows = useStorage(state => sessionId
    ? state.artifactApprovalArtifactsBySessionId[sessionId] ?? EMPTY_ARTIFACT_ROWS : EMPTY_ARTIFACT_ROWS, approvalScope);
  const ready = useStorage(state => state.isDataReady);
  const serverId = target?.serverId;
  const demandedIds = React.useMemo(() => serverId && ready
    ? listOpenApprovalInboxArtifactHydrationRequests(Object.values(rows), serverId, true).map(request => request.artifactId)
    : [], [rows, serverId, ready]);
  useRetainArtifactBodies(demandedIds, serverId);
  const missingKey = JSON.stringify(demandedIds.filter(id => rows[id]?.body === undefined).sort());
  React.useEffect(() => {
    const missingIds: string[] = JSON.parse(missingKey);
    if (!serverId || missingIds.length === 0) return;
    void sync.hydrateSessionApprovalArtifacts(serverId, missingIds).catch(error => {
      log.log(`Open approval hydration failed: ${error instanceof Error ? error.name : 'unknown'}`);
    });
  }, [serverId, missingKey]);
}

/**
 * The composer's approvals: every open request under the same projection as the open hook, plus
 * settled requests whose body declares an attention presentation. It demands bodies for this
 * Session's open requests only; settled receipts stay index-only unless the transcript demands them.
 */
export function useComposerApprovalArtifactsForSession(
  target: SessionAddress | null | undefined,
  settledPresentations: readonly ApprovalSettledPresentation[],
): ReadonlyArray<OpenApprovalAttentionArtifactForSession> {
  useSessionApprovalArtifactDiscovery(target?.serverId, target?.sessionId ? [target.sessionId] : []);
  useSessionOpenApprovalBodyDemand(target);
  return useSessionApprovalArtifacts(target, settledPresentations, 'composer');
}

/** A visible Session discovers its receipts by relationship, independently of the open Inbox census. */
function useSessionApprovalArtifactDiscovery(serverId: string | null | undefined, sessionIds: readonly string[]): void {
  const scope = useAccountSettingsScope();
  const profilesGeneration = useServerProfilesGeneration();
  const key = JSON.stringify([...new Set(sessionIds)].sort());
  React.useEffect(() => {
    if (!scope || !serverId || !areServerProfileIdentifiersEquivalent(scope.serverId, serverId)) return;
    const ids: string[] = JSON.parse(key);
    if (ids.length === 0) return;
    return sync.observeArtifactInventory(scope, { approvalSessionIds: ids }, { refreshOnAdmission: true });
  }, [scope?.serverId, scope?.accountId, serverId, key, profilesGeneration]);
}

/**
 * The transcript's approvals: open ones plus settled ones whose approval body declares a settled
 * presentation (pass a module-stable list). Badges and counts use the open hook; the composer uses
 * its dedicated hook so transcript hydration cannot replace the open-request contract.
 */
export function useTranscriptApprovalArtifactsForSession(
  target: SessionAddress | null | undefined,
  settledPresentations: readonly ApprovalSettledPresentation[],
  /** A detail surface may demand one Action family without opening unrelated private receipts. */
  actionIds?: readonly string[],
): ReadonlyArray<OpenApprovalArtifactForSession> {
  const serverId = target?.serverId;
  const sessionId = target?.sessionId;
  useSessionApprovalArtifactDiscovery(serverId, sessionId ? [sessionId] : []);
  const profilesGeneration = useServerProfilesGeneration();
  const approvalScope = React.useMemo<StorageSubscriptionScope>(
    () => (sessionId ? { artifactApprovalArtifactsBySessionId: [sessionId] } : EMPTY_STORAGE_SCOPE),
    [sessionId],
  );
  const sessionScope = React.useMemo<StorageSubscriptionScope>(
    () => (sessionId ? { sessions: [sessionId] } : EMPTY_STORAGE_SCOPE),
    [sessionId],
  );
  const artifacts = useStorage(state => sessionId
    ? state.artifactApprovalArtifactsBySessionId[sessionId] ?? EMPTY_ARTIFACT_ROWS : EMPTY_ARTIFACT_ROWS, approvalScope);
  const ready = useStorage(state => state.isDataReady);
  const membership = useStorage(state => state.ordinarySessionListMembershipByServerId);
  const sessionServerId = useStorage(state => sessionId ? state.sessions[sessionId]?.serverId : undefined, sessionScope);
  const demandedIds = React.useMemo(() => serverId && sessionId && ready
    ? listApprovalArtifactIdsNeedingHydrationForSession(Object.values(artifacts), { serverId, sessionId },
      listSessionAddressesForSessionIdFromLocalState(getStorage().getState(), sessionId), actionIds, true) : [],
  [artifacts, serverId, sessionId, ready, membership, sessionServerId, profilesGeneration, actionIds]);
  useRetainArtifactBodies(demandedIds, serverId);
  const missingIds = React.useMemo(() => demandedIds.filter(id => artifacts[id]?.body === undefined), [demandedIds, artifacts]);
  React.useEffect(() => {
    if (!serverId || missingIds.length === 0) return;
    void sync.hydrateSessionApprovalArtifacts(serverId, missingIds).catch(error => {
      log.log(`Approval transcript hydration failed: ${error instanceof Error ? error.name : 'unknown'}`);
    });
  }, [serverId, missingIds, profilesGeneration]);
  return useSessionApprovalArtifacts(target, settledPresentations, 'transcript', actionIds);
}

const emptyDiscussionRequesterApprovals: ReadonlyArray<DiscussionRequesterApproval> = Object.freeze([]);

/**
 * A Discussion's requester-bound outward requests (open and decided), each joined to the message that
 * asked by its admitted cause. Bodies are demanded only for approvals linked to the Sessions this
 * thread names (the Bot that was asked), through the same hydration owner as the transcript.
 */
export function useDiscussionRequesterApprovals(
  discussion: Readonly<{ serverId: string; discussionId: string }> | null,
  /** Exact linked Session demand; equal addresses do not restart hydration. */
  linkedSessions: ReadonlyArray<SessionAddress>,
): ReadonlyArray<DiscussionRequesterApproval> {
  const serverId = discussion?.serverId ?? null;
  const discussionId = discussion?.discussionId ?? null;
  const linkedSessionKey = JSON.stringify(linkedSessions.map(({ serverId, sessionId }) => ({ serverId, sessionId })));
  useSessionApprovalArtifactDiscovery(serverId, linkedSessions.filter(address => serverId
    && areServerProfileIdentifiersEquivalent(address.serverId, serverId)).map(address => address.sessionId));
  const profilesGeneration = useServerProfilesGeneration();
  const linkedSessionIds = React.useMemo(
    () => linkedSessions.map(address => address.sessionId),
    [linkedSessionKey],
  );
  const linkedApprovalsScope = React.useMemo<StorageSubscriptionScope>(
    () => ({ artifactApprovalArtifactsBySessionId: linkedSessionIds }),
    [linkedSessionIds],
  );
  const linkedSessionsScope = React.useMemo<StorageSubscriptionScope>(
    () => ({ sessions: linkedSessionIds }),
    [linkedSessionIds],
  );
  const ready = useStorage(state => state.isDataReady);
  const linkedArtifacts = useStorage(useShallow(state => linkedSessions.map(address =>
    state.artifactApprovalArtifactsBySessionId[address.sessionId] ?? EMPTY_ARTIFACT_ROWS)), linkedApprovalsScope);
  const membership = useStorage(state => state.ordinarySessionListMembershipByServerId);
  const sessionHomes = useStorage(useShallow(state => linkedSessions.map(address => state.sessions[address.sessionId]?.serverId)), linkedSessionsScope);
  const { demandedIds, missingIds } = React.useMemo(() => {
    const demanded = new Set<string>();
    const missing = new Set<string>();
    if (ready) {
      const state = getStorage().getState();
      const addresses: SessionAddress[] = JSON.parse(linkedSessionKey);
      for (const [index, address] of addresses.entries()) {
        const rows = linkedArtifacts[index]!;
        for (const id of listApprovalArtifactIdsNeedingHydrationForSession(Object.values(rows), address,
          listSessionAddressesForSessionIdFromLocalState(state, address.sessionId), undefined, true)) {
          demanded.add(id);
          if (rows[id]?.body === undefined) missing.add(id);
        }
      }
    }
    return { demandedIds: [...demanded], missingIds: [...missing].sort() };
  }, [ready, linkedArtifacts, membership, sessionHomes, profilesGeneration, linkedSessionKey]);
  useRetainArtifactBodies(demandedIds, serverId);
  React.useEffect(() => {
    if (!serverId || missingIds.length === 0) return;
    void sync.hydrateSessionApprovalArtifacts(serverId, missingIds).catch(error => {
      log.log(`Discussion approval hydration failed: ${error instanceof Error ? error.name : 'unknown'}`);
    });
  }, [serverId, missingIds, profilesGeneration]);
  const discussionApprovalsScope = React.useMemo<StorageSubscriptionScope>(
    () => (discussionId ? { artifactApprovalArtifactsByDiscussionId: [discussionId] } : EMPTY_STORAGE_SCOPE),
    [discussionId],
  );
  const artifacts = useStorage(state => discussionId
    ? state.artifactApprovalArtifactsByDiscussionId[discussionId] ?? EMPTY_ARTIFACT_ROWS : EMPTY_ARTIFACT_ROWS, discussionApprovalsScope);
  return React.useMemo(() => serverId && discussionId && ready
    ? listDiscussionRequesterApprovals(Object.values(artifacts), { serverId, discussionId })
    : emptyDiscussionRequesterApprovals, [artifacts, serverId, discussionId, ready, profilesGeneration]);
}

function useSessionApprovalArtifacts(
  target: SessionAddress | null | undefined,
  settledPresentations: readonly ApprovalSettledPresentation[] | null,
  projection: 'open' | 'composer',
): ReadonlyArray<OpenApprovalAttentionArtifactForSession>;
function useSessionApprovalArtifacts(
  target: SessionAddress | null | undefined,
  settledPresentations: readonly ApprovalSettledPresentation[] | null,
  projection: 'transcript',
  actionIds?: readonly string[],
): ReadonlyArray<OpenApprovalArtifactForSession>;
function useSessionApprovalArtifacts(
  target: SessionAddress | null | undefined,
  settledPresentations: readonly ApprovalSettledPresentation[] | null,
  projection: 'open' | 'composer' | 'transcript',
  actionIds?: readonly string[],
): ReadonlyArray<OpenApprovalAttentionArtifactForSession> {
  const targetServerId = target?.serverId ?? null;
  const targetSessionId = target?.sessionId ?? null;
  const profilesGeneration = useServerProfilesGeneration();
  const approvalScope = React.useMemo<StorageSubscriptionScope>(
    () => (targetSessionId ? { artifactApprovalArtifactsBySessionId: [targetSessionId] } : EMPTY_STORAGE_SCOPE),
    [targetSessionId],
  );
  const sessionScope = React.useMemo<StorageSubscriptionScope>(
    () => (targetSessionId ? { sessions: [targetSessionId] } : EMPTY_STORAGE_SCOPE),
    [targetSessionId],
  );
  const rows = useStorage(state => targetSessionId
    ? state.artifactApprovalArtifactsBySessionId[targetSessionId] ?? EMPTY_ARTIFACT_ROWS : EMPTY_ARTIFACT_ROWS, approvalScope);
  const ready = useStorage(state => state.isDataReady);
  const membership = useStorage(state => targetSessionId ? state.ordinarySessionListMembershipByServerId : null);
  const sessionServerId = useStorage(state => targetSessionId ? state.sessions[targetSessionId]?.serverId : undefined, sessionScope);
  const decidingHere = useApprovalsDecidingHere();
  return React.useMemo(() => {
    if (!targetServerId || !targetSessionId || !ready) return emptyOpenApprovalArtifactsForSession;
    const normalizedTarget = { serverId: targetServerId, sessionId: targetSessionId };
    const visible = Object.values(rows);
    const artifacts = actionIds ? visible.filter(artifact => typeof artifact.header?.actionId === 'string'
      && actionIds.includes(artifact.header.actionId)) : visible;
    const options = {
      knownSessionAddresses: listSessionAddressesForSessionIdFromLocalState(getStorage().getState(), targetSessionId),
      ...(settledPresentations ? { settledPresentations, decidingHere } : {}),
    };
    const approvals = projection === 'open'
      ? listOpenApprovalArtifactsForSession(artifacts, normalizedTarget, options)
      : projection === 'composer'
        ? listComposerApprovalArtifactsForSession(artifacts, normalizedTarget, options)
        : listTranscriptApprovalArtifactsForSession(artifacts, normalizedTarget, options);
    return approvals.length === 0 ? emptyOpenApprovalArtifactsForSession : approvals;
  }, [rows, ready, membership, sessionServerId, targetServerId, targetSessionId, projection,
    settledPresentations, profilesGeneration, actionIds, decidingHere]);
}

export function useAllArtifacts(): DecryptedArtifact[] {
  return useStorage(
    useShallow((state) => {
      if (!state.isDataReady) return emptyArray as DecryptedArtifact[];
      // Return all artifacts including drafts
      return sortValuesByUpdatedAtDescending(state.artifacts);
    })
  );
}

export function useAutomationCatalogRead(enabled: boolean, serverId?: string | null): void {
  const lifetime = useActiveServerAccountScopeLifetime(enabled);
  React.useEffect(() => {
    if (!lifetime?.isCurrent() || (serverId !== undefined && !areServerProfileIdentifiersEquivalent(serverId ?? '', lifetime.scope.serverId))) return;
    const release = retainAutomationCatalogDemand(lifetime);
    void sync.ensureAutomationsRead().catch(() => {});
    return release;
  }, [lifetime, serverId]);
}

export function useAutomations(options: Readonly<{ read?: boolean; enabled?: boolean }> = {}): AutomationDefinition[] {
  const enabled = options.enabled !== false;
  useAutomationCatalogRead(enabled && options.read === true);
  // An Account can hold a high-cardinality Automation catalog with no aggregate
  // definition ceiling, and a selector runs on every store mutation. Subscribe
  // to the stable record instead and order it once per actual Automation change
  // (see the note on useSessionMessages).
  const isDataReady = useStorage((state) => enabled && state.isDataReady);
  const automations = useStorage((state) => enabled ? state.automations : null);
  return React.useMemo(
    () => (isDataReady && automations
      ? sortValuesByUpdatedAtDescending(automations).sort((left, right) => (
          right.updatedAt - left.updatedAt || left.id.localeCompare(right.id)
        ))
      : emptyArray as AutomationDefinition[]),
    [isDataReady, automations],
  );
}

export function useAutomationDefinitionNextCursor(enabled = true): string | null {
  return useStorage((state) => enabled ? state.automationDefinitionNextCursor : null);
}

/** Definitions named by the consuming window; other catalog rows do not invalidate that window. */
export function useAutomationDefinitionsById(automationIds: readonly string[]): Readonly<Record<string, AutomationDefinition>> {
  return useStorage(useShallow((state) => Object.fromEntries(automationIds.flatMap(id => {
    const definition = state.automations[id];
    return definition ? [[id, definition] as const] : [];
  }))), { automations: automationIds });
}

export function useEnabledAutomationsCountForSession(
  sessionId: string | null | undefined,
  options: Readonly<{ enabled?: boolean; serverId?: string | null }> = {},
): number {
  const normalizedSessionId = normalizeSessionId(sessionId);
  const enabled = options.enabled !== false;
  useAutomationCatalogRead(enabled && !!normalizedSessionId, options.serverId);
  const selector = React.useMemo(() => {
    let previousIsDataReady: boolean | null = null;
    let previousAutomations: StorageState['automations'] | null = null;
    let previousCount = 0;

    return (state: StorageState): number => {
      if (!enabled || !normalizedSessionId || !state.isDataReady) {
        previousIsDataReady = state.isDataReady;
        previousAutomations = state.automations;
        previousCount = 0;
        return previousCount;
      }

      if (state.isDataReady === previousIsDataReady && state.automations === previousAutomations) {
        return previousCount;
      }

      previousIsDataReady = state.isDataReady;
      previousAutomations = state.automations;
      previousCount = countEnabledAutomationDefinitionsLinkedToSession(
        Object.values(state.automations),
        normalizedSessionId,
      );
      return previousCount;
    };
  }, [enabled, normalizedSessionId]);

  return useStorage(selector);
}

export function useAutomation(
  automationId: string,
  options: Readonly<{ serverId?: string | null }> = {},
): AutomationDefinition | null {
  const activeScope = useActiveServerAccountScope(options.serverId);
  useAutomationCatalogRead(Boolean(automationId), options.serverId);
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => (options.serverId === undefined || activeScope ? { automations: [automationId] } : EMPTY_STORAGE_SCOPE),
    [activeScope, automationId, options.serverId],
  );
  return useStorage(useShallow((state) => (
    options.serverId === undefined || activeScope
      ? state.automations[automationId] ?? null
      : null
  )), scope);
}

/**
 * An Automation's ordered Run window, projected onto the shared Run bodies.
 * The shallow comparison keeps the identity of an unchanged window stable, so
 * a refresh that restates the same revisions does not rerender the history.
 */
const EMPTY_AUTOMATION_RUN_IDS: readonly string[] = Object.freeze([]);

export function useAutomationRuns(automationId: string): AutomationDefinitionRun[] {
  const lifetime = useActiveServerAccountScopeLifetime();
  React.useEffect(() => retainAutomationRunHistoryDemand(lifetime, [automationId]), [automationId, lifetime]);
  const runIdsScope = React.useMemo<StorageSubscriptionScope>(
    () => ({ automationRunIdsByAutomationId: [automationId] }),
    [automationId],
  );
  const runIds = useStorage(
    (state) => state.automationRunIdsByAutomationId[automationId] ?? EMPTY_AUTOMATION_RUN_IDS,
    runIdsScope,
  );
  const rowScope = lifetime?.scope ?? null;
  const runsScope = React.useMemo<StorageSubscriptionScope>(
    () => ({ workflowRunsById: runIds.map((id) => workflowRunStoreKey(id, rowScope)) }),
    [runIds, rowScope],
  );
  const selectRuns = React.useCallback(
    (state: StorageState) => (runIds.length === 0
      ? emptyArray as AutomationDefinitionRun[]
      : resolveAutomationRunProjections(state.workflowRunsById, runIds, rowScope)),
    [runIds, rowScope],
  );
  return useStorage(selectRuns, runsScope, shallow) as AutomationDefinitionRun[];
}

const inFlightDeferredWorkflowRuns = new WeakMap<ActiveServerAccountScopeLifetime, Set<string>>();

function catchUpDeferredWorkflowRuns(lifetime: ActiveServerAccountScopeLifetime, runIds: readonly string[]): void {
  const inFlight = inFlightDeferredWorkflowRuns.get(lifetime);
  const stale = readDeferredWorkflowRunIds(lifetime, runIds).filter((id) => !inFlight?.has(id));
  if (stale.length === 0) return;
  const active = inFlight ?? new Set<string>();
  inFlightDeferredWorkflowRuns.set(lifetime, active);
  for (const id of stale) active.add(id);
  void import('@/sync/engine/workflows/refreshWorkflowRun')
    .then(({ refreshWorkflowRunsByIds }) => refreshWorkflowRunsByIds(stale, { accountLifetime: lifetime, fence: lifetime }))
    .catch(() => undefined)
    .finally(() => { for (const id of stale) active.delete(id); });
}

/**
 * One exact Run by its own identity. This is the reader an exact route, a deep
 * link or a notification uses: it resolves the same body an Automation list
 * shows, and it never needs the Run's origin Automation.
 */
export function useWorkflowRun(runId: string | null | undefined, options: Readonly<{ enabled?: boolean; scope?: import('@/sync/domains/scope/serverAccountScope').ServerAccountScope | null }> = {}): WorkflowRunRow | null {
  const enabled = options.enabled !== false;
  const activeRunId = enabled && runId ? runId : null;
  const scope = options.scope;
  React.useEffect(() => {
    if (!activeRunId) return;
    const lifetime = captureActiveServerAccountScopeLifetime();
    if (!lifetime?.isCurrent()) return;
    if (scope !== undefined && (scope === null || !areServerAccountScopesEqual(lifetime.scope, scope))) return;
    const release = retainWorkflowRunReadDemand(lifetime);
    catchUpDeferredWorkflowRuns(lifetime, [activeRunId]);
    return release;
  }, [activeRunId, scope?.serverId, scope?.accountId]);
  const key = activeRunId ? workflowRunStoreKey(activeRunId, scope) : null;
  const keys = key === null ? [] : [key];
  return useStorage(state => key === null ? null : readExactWorkflowRun(state, key),
    { workflowRunsById: keys, workflowRunDetailsById: keys }, shallow);
}

/**
 * An ordered window of Run ids projected onto shared list facts.
 * Opening exact detail wakes the exact reader without projecting this window.
 */
type UseWorkflowRunRowsOptions = Readonly<{
  scope?: import('@/sync/domains/scope/serverAccountScope').ServerAccountScope | null;
  retainDemand?: boolean;
}>;

export function useWorkflowRunRows(
  runIds: readonly string[],
  scope?: import('@/sync/domains/scope/serverAccountScope').ServerAccountScope | null,
  options?: Readonly<{ retainDemand?: boolean }>,
): WorkflowRunListRow[];
export function useWorkflowRunRows(
  runIds: readonly string[],
  options: UseWorkflowRunRowsOptions,
): WorkflowRunListRow[];
export function useWorkflowRunRows(
  runIds: readonly string[],
  scopeOrOptions?:
    | import('@/sync/domains/scope/serverAccountScope').ServerAccountScope
    | null
    | UseWorkflowRunRowsOptions,
  options?: Readonly<{ retainDemand?: boolean }>,
): WorkflowRunListRow[] {
  const isOptionsArg = scopeOrOptions !== null && typeof scopeOrOptions === 'object' && !('serverId' in scopeOrOptions);
  const scope = isOptionsArg ? scopeOrOptions.scope : scopeOrOptions;
  const retainDemand = (isOptionsArg ? scopeOrOptions.retainDemand : options?.retainDemand) === true;
  const runIdsKey = runIds.length === 0 ? '' : runIds.join('\u0000');
  const activeLifetime = useActiveServerAccountScopeLifetime(scope === undefined && runIds.length > 0);
  const rowScope = scope === undefined ? activeLifetime?.scope ?? null : scope;
  const subscription = React.useMemo(() => ({ workflowRunsById: runIds.map(id => workflowRunStoreKey(id, rowScope)) }), [runIds, rowScope]);
  React.useEffect(() => {
    if (!runIdsKey) return;
    const lifetime = scope === undefined ? activeLifetime : captureActiveServerAccountScopeLifetime();
    if (!lifetime?.isCurrent()) return;
    if (scope !== undefined && (scope === null || !areServerAccountScopesEqual(lifetime.scope, scope))) return;
    const release = retainDemand ? retainWorkflowRunReadDemand(lifetime) : undefined;
    catchUpDeferredWorkflowRuns(lifetime, runIdsKey.split('\u0000'));
    return release;
  }, [activeLifetime, retainDemand, runIdsKey, scope?.serverId, scope?.accountId]);
  const selectRows = React.useCallback((state: StorageState) => runIds.length === 0
    ? emptyArray as WorkflowRunListRow[]
    : resolveWorkflowRunRows(state.workflowRunsById, runIds, rowScope), [runIds, rowScope]);
  return useStorage(selectRows, subscription, shallow);
}

/**
 * The Automation projection of one exact Run. Automation surfaces keep their
 * existing row contract while resolving the same shared body a workflow route
 * resolves, so the two cannot render divergent copies.
 */
export function useAutomationRunById(runId: string | null | undefined): AutomationDefinitionRun | null {
  const activeLifetime = useActiveServerAccountScopeLifetime(Boolean(runId));
  const key = runId ? workflowRunStoreKey(runId, activeLifetime?.scope ?? null) : null;
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ workflowRunsById: key === null ? [] : [key] }),
    [key],
  );
  return useStorage((state) => (key === null ? null : state.workflowRunsById[key]?.automation ?? null), scope);
}

export function useAutomationRunNextCursor(automationId: string): string | null {
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ automationRunNextCursorByAutomationId: [automationId] }),
    [automationId],
  );
  return useStorage((state) => state.automationRunNextCursorByAutomationId[automationId] ?? null, scope);
}

export function useDraftArtifacts(): DecryptedArtifact[] {
  return useStorage(
    useShallow((state) => {
      if (!state.isDataReady) return emptyArray as DecryptedArtifact[];
      // Return only draft artifacts
      return sortValuesByUpdatedAtDescending(state.artifacts).filter((artifact) => artifact.draft === true);
    })
  );
}

export function useArtifact(artifactId: string | null): DecryptedArtifact | null {
  const subscribe = React.useCallback((listener: () => void) => artifactId
    ? getStorage().subscribe(listener, { artifacts: [artifactId] })
    : () => {}, [artifactId]);
  const read = React.useCallback(() => artifactId ? getStorage().getState().artifacts[artifactId] ?? null : null, [artifactId]);
  const readInitial = React.useCallback(() => artifactId
    ? getStorage().getInitialState().artifacts[artifactId] ?? null : null, [artifactId]);
  return React.useSyncExternalStore(subscribe, read, readInitial);
}

/** Exact admitted rows in caller order; unrelated publications never replace the selected input. */
export function useArtifactRows(artifactIds: readonly string[]): readonly (DecryptedArtifact | null)[] {
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ artifacts: artifactIds }),
    [artifactIds],
  );
  return useStorage(useShallow((state) => artifactIds.map(id => state.artifacts[id] ?? null)), scope);
}

export function useArtifactsCount(): number {
  return useStorage(
    useShallow((state) => {
      // Count only non-draft artifacts
      return Object.values(state.artifacts).filter((a) => !a.draft).length;
    })
  );
}


export function useSocketStatus() {
  return useStorage(
    useShallow((state) => ({
      status: state.socketStatus,
      lastConnectedAt: state.socketLastConnectedAt,
      lastDisconnectedAt: state.socketLastDisconnectedAt,
      lastError: state.socketLastError,
      lastErrorAt: state.socketLastErrorAt,
    }))
  );
}

export function useEndpointConnectivity() {
  return useStorage(
    useShallow((state) => ({
      status: state.endpointStatus,
      reason: state.endpointReason,
      attempt: state.endpointAttempt,
      nextRetryAt: state.endpointNextRetryAt,
      lastConnectedAt: state.endpointLastConnectedAt,
      lastDisconnectedAt: state.endpointLastDisconnectedAt,
      lastErrorMessage: state.endpointLastErrorMessage,
    }))
  );
}

export function useEndpointStatus() {
  return useStorage((state) => state.endpointStatus);
}

/** Admission over the endpoint verdict: our own supervision restart is not evidence against an online Home. */
export function useEndpointOnlineVerdict(): boolean {
  return useStorage((state) => state.endpointStatus === 'online' || state.endpointOnlineRetained);
}

export function useEndpointLastConnectedAt(): number | null {
  return useStorage((state) => state.endpointLastConnectedAt);
}

export function useSyncError() {
  return useStorage(useShallow((state) => state.syncError));
}

export function useAccountSettingsSyncStatus() {
  return useStorage(useShallow((state) => state.accountSettingsSyncStatus));
}

export function useLastSyncAt() {
  return useStorage(useShallow((state) => state.lastSyncAt));
}

export function useSessionScmStatus(sessionId: string): ScmStatus | null {
  const scope = React.useMemo<StorageSubscriptionScope>(
    () => ({ sessionScmStatus: [sessionId] }),
    [sessionId],
  );
  return useStorage(useShallow((state) => state.sessionScmStatus[sessionId] ?? null), scope);
}

export function useIsDataReady(): boolean {
  return useStorage(useShallow((state) => state.isDataReady));
}

export function useIsSessionDraftsReady(): boolean {
  return useStorage((state) => state.isSessionDraftsReady);
}

export function useProfile<T>(select: (profile: StorageState['profile']) => T, keys?: readonly (keyof StorageState['profile'])[]): T;
export function useProfile(): StorageState['profile'];
export function useProfile(select?: (profile: StorageState['profile']) => unknown, keys?: readonly (keyof StorageState['profile'])[]) {
  return useStorage(useShallow((state) => select ? select(state.profile) : state.profile), keys === undefined ? undefined : { profile: keys });
}

/** Explicit Home readers follow the applied runtime; unscoped Settings retain their Profile scope. */
export function useActiveServerAccountScope(serverId?: string | null, enabled = true) {
  const live = serverId !== undefined;
  const subscribe = React.useCallback((listener: () => void) => {
    if (!enabled) return () => {};
    const unsubscribeProfile = getStorage().subscribe(listener, { profileScope: true });
    if (!live) return unsubscribeProfile;
    const unsubscribeApplied = subscribeAppliedActiveServer(listener);
    const unsubscribeAvailability = subscribeAppliedActiveServerRuntimeAvailability(listener);
    return () => {
      unsubscribeProfile();
      unsubscribeApplied();
      unsubscribeAvailability();
    };
  }, [enabled, live]);
  const selectScope = useShallow(React.useCallback(() => serverId === undefined
    ? getStorage().getState().profileScope ?? null
    : selectActiveServerAccountScopeForServer(getActiveServerAccountScope(), serverId), [serverId]));
  const read = React.useCallback(() => enabled ? selectScope(undefined) : null, [enabled, selectScope]);
  const readServerSnapshot = React.useCallback(() => {
    if (!enabled) return null;
    const initialScope = getStorage().getInitialState().profileScope ?? null;
    return serverId === undefined
      ? initialScope
      : selectActiveServerAccountScopeForServer(initialScope, serverId);
  }, [enabled, serverId]);
  return React.useSyncExternalStore(subscribe, read, readServerSnapshot);
}

/** Live readers renew demand and subscriptions together when even the same Account is restored. */
export function useActiveServerAccountScopeLifetime(enabled = true): ActiveServerAccountScopeLifetime | null {
  const subscribe = React.useCallback((listener: () => void) => {
    if (!enabled) return () => {};
    let disposed = false;
    let retirement: Readonly<{ dispose(): void }> | undefined;
    const changed = () => {
      if (disposed) return;
      retirement?.dispose();
      retirement = captureActiveServerAccountScopeLifetime()?.onRetire(() => {
        // Retirement can occur during a sibling's render; the incumbent owner finishes
        // retiring its token before demand captures the replacement. This is not a reset bus.
        queueMicrotask(changed);
      });
      listener();
    };
    const unsubscribeProfile = getStorage().subscribe(changed, { profileScope: true });
    const unsubscribeApplied = subscribeAppliedActiveServer(changed);
    const unsubscribeAvailability = subscribeAppliedActiveServerRuntimeAvailability(changed);
    changed();
    return () => {
      disposed = true;
      retirement?.dispose();
      unsubscribeProfile();
      unsubscribeApplied();
      unsubscribeAvailability();
    };
  }, [enabled]);
  const read = React.useCallback(() => enabled ? captureActiveServerAccountScopeLifetime() : null, [enabled]);
  return React.useSyncExternalStore(subscribe, read, read);
}

/** Retain the active Home's bodies for a mounted consumer independently of hydration. */
export function useRetainArtifactBodies(
  ids: readonly string[],
  serverId: string | null | undefined,
  accountId?: string | null,
): void {
  const lifetime = useActiveServerAccountScopeLifetime(Boolean(serverId) && ids.length > 0);
  const key = JSON.stringify([...new Set(ids)].sort());
  React.useEffect(() => {
    if (!lifetime || !areServerProfileIdentifiersEquivalent(lifetime.scope.serverId, serverId)
      || (accountId != null && accountId !== lifetime.scope.accountId)) return;
    return retainArtifactBodies(JSON.parse(key) as string[], lifetime);
  }, [key, serverId, accountId, lifetime]);
}

/**
 * A surface that is waiting for the Session list, the Machines roster or the Project rows names the ones it
 * draws and reads those at once; a launch otherwise reads them after its destination has painted
 * (`sync.acquireAccountInventories`).
 */
export function useAccountInventoryDemand(inventories: readonly AccountInventory[], active = true, scope?: ServerAccountScope | null): void {
  const activeLifetime = useActiveServerAccountScopeLifetime(active && scope !== null);
  const lifetime = scope === undefined || areServerAccountScopesEqual(activeLifetime?.scope, scope) ? activeLifetime : null;
  const named = React.useRef(inventories);
  named.current = inventories;
  const key = inventories.join();
  React.useEffect(() => {
    if (!lifetime?.isCurrent()) return;
    return sync.acquireAccountInventories(named.current);
  }, [lifetime, key]);
}

/** Use the existing Account lifetime so mounted readers renew demand after restore or Home switch. */
export function usePeripheralFeedDemand(feed: PeripheralFeed, enabled = true): void {
  const lifetime = useActiveServerAccountScopeLifetime(enabled);
  React.useEffect(() => {
    if (!lifetime?.isCurrent()) return;
    return sync.acquirePeripheralFeed(feed);
  }, [feed, lifetime]);
}

export function useFriends() {
  usePeripheralFeedDemand('friends');
  return useStorage(useShallow((state) => state.friends));
}

export function useFriendRequests(enabled = true) {
  usePeripheralFeedDemand('friends', enabled);
  return useStorage(
    useShallow((state) => {
      // Filter friends to get pending requests (where status is 'pending')
      const requests = Object.values(state.friends).filter((friend) => friend.status === 'pending');
      return requests.length > 0 ? requests : emptyArray as UserProfile[];
    })
  );
}

const selectFriendRequestCount = createFriendRequestCountSelector();

export function useFriendRequestCount(enabled = true): number {
  usePeripheralFeedDemand('friends', enabled);
  return useStorage(selectFriendRequestCount);
}

export function useAcceptedFriends() {
  usePeripheralFeedDemand('friends');
  return useStorage(
    useShallow((state) => {
      const friends = Object.values(state.friends).filter((friend) => friend.status === 'friend');
      return friends.length > 0 ? friends : emptyArray as UserProfile[];
    })
  );
}

export function useFeedItems() {
  usePeripheralFeedDemand('feed');
  return useStorage(useShallow((state) => state.feedItems));
}
export function useFeedLoaded() {
  return useStorage((state) => state.feedLoaded);
}
export function useFriendsLoaded() {
  return useStorage((state) => state.friendsLoaded);
}

export function useFriend(userId: string | undefined) {
  usePeripheralFeedDemand('friends', Boolean(userId));
  const subscribe = React.useCallback((listener: () => void) => userId
    ? getStorage().subscribe(listener, { friends: [userId] })
    : () => {}, [userId]);
  const read = React.useCallback(() => userId ? getStorage().getState().friends[userId] : undefined, [userId]);
  const readInitial = React.useCallback(() => userId ? getStorage().getInitialState().friends[userId] : undefined, [userId]);
  return React.useSyncExternalStore(subscribe, read, readInitial);
}

export function useUser(userId: string | undefined) {
  const subscribe = React.useCallback((listener: () => void) => userId
    ? getStorage().subscribe(listener, { users: [userId] })
    : () => {}, [userId]);
  const read = React.useCallback(() => userId ? getStorage().getState().users[userId] : undefined, [userId]);
  const readInitial = React.useCallback(() => userId ? getStorage().getInitialState().users[userId] : undefined, [userId]);
  return React.useSyncExternalStore(subscribe, read, readInitial);
}

export function useRequestedFriends() {
  usePeripheralFeedDemand('friends');
  return useStorage(
    useShallow((state) => {
      // Filter friends to get sent requests (where status is 'requested')
      const requests = Object.values(state.friends).filter((friend) => friend.status === 'requested');
      return requests.length > 0 ? requests : emptyArray as UserProfile[];
    })
  );
}

export { useScopedSessionHandoffRecency, type ScopedSessionHandoffRecency } from './sessionHandoffRecency';
