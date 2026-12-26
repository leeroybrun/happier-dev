import { useSessionOrganizationEditors } from '@/components/sessions/organization/useSessionOrganizationEditors';
import { createUiSessionPresenterCommand } from '@/components/sessions/actions/sessionMenuCommands';
import * as React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import { findCurrentSessionModel } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents';

import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { SidePaneInspectorSections } from '@/components/ui/lists/SidePaneInspectorSections';
import { ItemList } from '@/components/ui/lists/ItemList';
import { SurfaceStateSizeProvider } from '@/components/ui/surfaces/surfaceStateSize';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Switch } from '@/components/ui/forms/Switch';
import { Icon } from '@/components/ui/icons/Icon';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { SessionRunnerInfoNotice } from '@/components/sessions/sessionRunner/SessionRunnerInfoNotice';
import { canManageMachine } from '@/sync/domains/machines/canManageMachine';
import { hasSessionAgentInputAccess } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { Modal } from '@/modal';
import { t } from '@/text';
import { resolveActionDescription } from '@/text/actionTitles';
import { useSettingsValues } from '@/sync/store/settingsReadHooks';
import { useSessionArchivePending } from '@/hooks/session/useSessionArchivePending';
import {
  storage,
  useSessionSelector,
  useProfile,
  useSetting,
  useActiveServerAccountScope,
  useSessionOrganizationProjection,
  useServerScopedMachine,
} from '@/sync/domains/state/storage';
import type { Session } from '@/sync/domains/state/storageTypes';
import {
  getSessionName,
  resolveLockedSessionTitle,
  useSessionStatus,
} from '@/utils/sessions/sessionUtils';
import { formatSessionPath } from '@/utils/sessions/formatPathRelativeToHome';
import { useHappyAction } from '@/hooks/ui/useHappyAction';
import { HappyError } from '@/utils/errors/errors';
import { getAgentCore, isBundledAgentId } from '@/agents/catalog/catalog';
import { formatAgentLikeIdForDisplay } from '@/agents/catalog/formatAgentLikeIdForDisplay';
import { getAgentVendorResumeId } from '@/agents/runtime/resumeCapabilities';
import { useSessionCollaborationDestinationEntryAdmitted } from '@/hooks/session/useSessionCollaborationAvailability';
import { useOpenSessionCollaboration } from '@/components/sessions/collaboration/useOpenSessionCollaboration';
import { sessionAddressKey, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import {
  isSessionContentReadable,
  readSessionContentAvailability,
} from '@/sync/domains/session/encryptedContentAvailability';
import { useAutomationsSupport } from '@/hooks/server/useAutomationsSupport';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { createDefaultActionExecutor } from '@/sync/ops/actions/defaultActionExecutor';
import { isActionEnabledInState } from '@/sync/domains/settings/actionsSettings';
import { canForkConversation } from '@/sync/domains/sessionFork/forkUiSupport';
import { openSessionForkStrategyFlow } from '@/components/sessions/fork/openSessionForkStrategyFlow';
import { useCurrentUiContextCommandBridge } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { useSessionHandoffAction } from '@/sync/domains/sessionHandoff/useSessionHandoffAction';
import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import { useServerFeaturesSnapshotForServerId } from '@/sync/domains/features/featureDecisionRuntime';
import { useSessionReachableMachineTarget } from '@/components/sessions/model/useSessionMachineReachability';
import { useSessionMachineDisplayIdentity } from '@/components/sessions/model/useSessionMachineTarget';
import { useSessionActionNavigation } from '@/hooks/session/useSessionActionNavigation';
import { confirmSessionArchive } from '@/components/sessions/actions/confirmSessionArchive';
import { confirmSessionDelete } from '@/components/sessions/actions/confirmSessionDelete';
import { selectSessionViewShellSessionForRouteState, useSessionViewShellSession } from '@/components/sessions/shell/sessionViewStableSession';
import { useSessionRuntimeStatusSource } from '@/components/sessions/shell/useSessionRuntimeStatusSource';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import { normalizeSessionId } from '@/sync/domains/session/normalizeSessionId';
import { resolvePreferredServerIdForSessionId } from '@/sync/runtime/orchestration/serverScopedRpc/resolvePreferredServerIdForSessionId';
import { useEnabledAgentIds } from '@/agents/hooks/useEnabledAgentIds';
import { getResolvedBackendCatalogEntries } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { useAcpCatalogForServer } from '@/sync/store/useAcpCatalog';
import { useDaemonMergedProjectionInputs } from '@/agents/backendCatalog/useDaemonMergedProjectionInputs';
import { DAEMON_AGENT_CATALOG_SECTIONS } from '@/agents/backendCatalog/agentCatalogSections';
import { readCurrentProjectedAgentCapabilities } from '@/agents/backendCatalog/currentAgentCapabilities';
import {
  resolveSessionActionDefaultBackend,
  resolveSessionActionDefaultTarget,
} from '@/sync/domains/session/resolveSessionActionDefaultBackend';
import { resolveSessionActionDefaultBackendTitle } from '@/sync/domains/session/resolveSessionActionDefaultBackendTitle';
import { resolveBackendTargetKeyV2 } from '@/agents/backendCatalog/backendTargetKeyV2';
import { createSessionActionTarget } from '@/components/sessions/actions/sessionActionContext';
import { useAccountSessionFollowEditorHost } from '@/components/sessions/follow/useAccountSessionFollowEditorHost';
import {
  SessionHabitsSection,
  SessionSetupSections,
} from '@/components/sessions/work/SessionSetupSections';
import { useSessionFollowDefaultPreferences } from '@/components/sessions/follow/useSessionFollowDefaultPreferences';
import { readSessionFollowHeaderPreset, sessionFollowPresetLabel } from '@/components/sessions/follow/sessionFollowHeaderPreset';
import { executeSessionAction, executeSessionLifecycleAction } from '@/components/sessions/actions/sessionActionExecution';
import {
  SESSION_ACTION_ARCHIVE_ID,
  SESSION_ACTION_DELETE_ID,
  SESSION_ACTION_EDIT_TAGS_ID,
  SESSION_ACTION_FOLLOW_ID,
  SESSION_ACTION_MOVE_TO_FOLDER_ID,
  SESSION_ACTION_PIN_ID,
  SESSION_ACTION_RENAME_ID,
  SESSION_ACTION_RESUME_ID,
  SESSION_ACTION_STOP_ID,
  SESSION_ACTION_UNARCHIVE_ID,
  SESSION_ACTION_UNPIN_ID,
} from '@/components/sessions/actions/sessionActionIds';
import {
  listVisibleSessionActionIds,
  resolveSessionAttentionStandingActionId,
  resolveSessionReadStateActionId,
} from '@/components/sessions/actions/sessionActionAvailability';
import { createSessionActionInfoItemProps } from '@/components/sessions/actions/sessionActionPresentation';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { requireActionSuccess } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { projectSingleSessionActionResult } from '@/sync/ops/sessionOrganization/sessionOrganizationBatch';
import { sessionSetManualReadStateWithServerScope } from '@/sync/ops/sessionReadState';
import { openSessionAuthoringAction } from '@/sync/ops/actions/sessionAuthoringActions';
import { useCurrentUiContextLocalCommands, type CurrentUiContextCommandInvocation } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { buildSessionAutomationsRouteHref, buildSessionDestinationRouteHref } from '@/components/workspaceCockpit/session/sessionCockpitNavigation';
import { useMobileWorkspaceExperienceState } from '@/components/workspaceCockpit/useMobileWorkspaceExperienceState';
import { sessionTagKey } from '@/components/sessions/shell/sessionTagUtils';
import { buildSessionOrganizationListViewState } from '@/sync/domains/session/organization/viewState';
import { resolveSessionAttentionStanding } from '@/sync/domains/session/organization/attentionStanding';
import { useSessionAttentionStandingInputs } from '@/hooks/session/useSessionAttentionStandingInputs';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readSessionPresentationAgentId } from '@/sync/domains/session/presentation/readSessionPresentationAgentId';
import {
  useSessionAddressForSessionId,
  useSessionPluginRuntime,
} from '@/components/sessions/plugins/useSessionPluginRuntime';
import { PluginInlineSurfaceHost } from '@/components/plugins/surfaces';
import { evaluatePluginUiPolicy } from '@/sync/domains/plugins/ui/policy';
import { usePluginUiSessionPolicyEvaluationContext } from '@/components/sessions/model/usePluginUiSessionPolicyEvaluationContext';
import { WorkspaceSyncRelationshipList } from '@/components/workspaces/sync/WorkspaceSyncRelationshipList';
import { openWorkspaceSyncAddMachine } from '@/components/workspaces/sync/openWorkspaceSyncAddMachine';
import { openWorkspaceSyncRelationshipDetails } from '@/components/workspaces/sync/openWorkspaceSyncRelationshipDetails';
import { useSessionWorkspaceDisplayPresentation } from '@/sync/domains/session/listing/useSessionWorkspaceDisplayPresentation';
import { useMachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { getSessionMachineLabel } from '@/utils/sessions/machineDisplayNames';
import {
  emitSessionResumeRequest,
  useSessionResumeRequestAvailable,
} from '@/components/sessions/model/sessionResumeRequests';
import { useClipboardWrite } from '@/hooks/ui/useClipboardWrite';
import {
  isSessionCliVersionBelowMinimum,
  resolveSessionCliVersionNotice,
} from '@/components/sessions/sessionRunner/sessionCliVersionNotice';
import { SessionAgentCatalogIdentityIcon } from '@/components/sessions/presentation/SessionAgentCatalogIdentityIcon';
import { readSessionModelsState } from '@/sync/domains/sessionControl/readSessionControlMetadata';

import { SessionInfoAboutSection } from './SessionInfoAboutSection';
import { SessionInfoDeveloperSection } from './SessionInfoDeveloperSection';
import {
  SessionInfoIdentity,
  type SessionInfoContextAction,
} from './SessionInfoIdentity';
import { useSessionRetentionSummary } from './SessionRetentionNotice';
import { readSessionBotFaceFacts } from '@/components/sessions/bots/face/sessionBotFaceFacts';
import {
  SessionInfoSectionSummaryProvider,
  useSessionInfoSectionSummaryHost,
} from './sessionInfoSectionSummaries';

export type SessionInfoPresentation = 'pane' | 'route';

/** A host's presentation is fixed for its lifetime, so the wrapper never changes type under mounted rows. */
function SessionInfoSections(props: Readonly<{ presentation: SessionInfoPresentation; children?: React.ReactNode }>) {
  return props.presentation === 'pane'
    ? <SidePaneInspectorSections>{props.children}</SidePaneInspectorSections>
    : <>{props.children}</>;
}

/**
 * The Session's Info, as one body for both hosts (P2 U2): the right-rail Info panel on desktop and
 * the `/session/[id]/info` route on phones and direct links. The caller owns the exact address and
 * the frame (pane header or route chrome); nothing below this boundary reads route params, a focused
 * Home or a bare-id fallback.
 */
export type SessionInfoBodyProps = Readonly<{
  address: SessionAddress;
  presentation: SessionInfoPresentation;
  /** Leaving the body after an effect that ends this Session's page (Delete; Stop on the route). */
  onRequestClose: () => void;
  onOpenAutomations?: () => void;
  onOpenResources?: (() => void) | undefined;
}>;

export const SessionInfoBody = React.memo(function SessionInfoBody(
  props: SessionInfoBodyProps,
) {
  const session = useSessionViewShellSession(
    props.address.sessionId,
    props.address.serverId,
  );
  if (!session) {
    // A record the viewer no longer has (deleted, or access lost): one sized state, never another
    // Home's Session of the same id.
    return (
      <View testID="session-info-screen" style={stylesheet.stateHost}>
        <SurfaceStateCard
          testID="session-info-missing"
          kind="unavailable"
          title={t('errors.sessionDeleted')}
          reason={t('errors.sessionDeletedDescription')}
        />
      </View>
    );
  }
  return (
    <View testID="session-info-screen" style={stylesheet.content}>
      <SessionInfoContent
        session={session}
        serverId={props.address.serverId}
        presentation={props.presentation}
        onRequestClose={props.onRequestClose}
        onOpenAutomations={props.onOpenAutomations}
        onOpenResources={props.onOpenResources}
      />
    </View>
  );
});

// Session info is a private-detail surface. Once the canonical content
// availability owner says this viewer cannot open the Session, retain only
// the safe title and identity shell; metadata and actions must not bypass
// the locked Session surface's privacy boundary.
function isSessionInfoContentUnavailable(session: Session): boolean {
  return !isSessionContentReadable(readSessionContentAvailability(session));
}

function SessionInfoContent({
  session: shellSession,
  serverId: sessionServerId,
  presentation,
  onRequestClose,
  onOpenAutomations,
  onOpenResources,
}: Readonly<{
  session: Session;
  serverId: string;
  presentation: SessionInfoPresentation;
  onRequestClose: () => void;
  onOpenAutomations?: () => void;
  onOpenResources?: (() => void) | undefined;
}>) {
  // The shared shell deliberately retains its Session across read-state updates.
  // Info consumes the viewer/cursor itself: never invalidate the whole shell or
  // subscribe this detail surface to unrelated Sessions or transcript arrivals.
  const readStateInputs = useSessionSelector(shellSession.id, sessionServerId, useShallow((session) => {
    const current = session ?? shellSession;
    return [current.viewer, current.lastViewedSessionSeq] as const;
  }));
  const sessionWithReadState = React.useMemo(
    () => selectSessionViewShellSessionForRouteState(storage.getState(), shellSession.id, sessionServerId) ?? shellSession,
    [shellSession, sessionServerId, readStateInputs],
  );
  const session = useSessionRuntimeStatusSource(sessionWithReadState);
  const contentUnavailable = isSessionInfoContentUnavailable(session);
  const metadata = contentUnavailable
    ? null
    : readSessionOwnerMetadataView(session);
  const { theme } = useUnistyles();
  const router = useRouter();
  const { cockpitEnabled } = useMobileWorkspaceExperienceState();
  const openSessionSkills = React.useCallback(() => router.push(buildSessionDestinationRouteHref({
    sessionId: session.id, serverId: sessionServerId, cockpitEnabled, surface: 'skills', rightTabId: 'skills',
  }) as never), [router, session.id, sessionServerId, cockpitEnabled]);
  const sessionActions = useMountedActionExecution(sessionServerId);
  const commandBridge = useCurrentUiContextCommandBridge();
  const writeClipboard = useClipboardWrite(sessionServerId);
  const currentUserId = useProfile(profile => typeof profile?.id === 'string' ? profile.id : null, ['id']);
  const sessionPluginAddress = useSessionAddressForSessionId(
    session.id,
    sessionServerId,
  );
  const pluginRuntime = useSessionPluginRuntime({
    address: sessionPluginAddress,
  });
  const sessionName = contentUnavailable
    ? resolveLockedSessionTitle(session, getSessionName(session))
    : getSessionName(session);
  const sessionStatus = useSessionStatus(session, {
    subscribeToSession: false,
    subscribeToTranscript: false,
  });
  const enabledAgentIds = useEnabledAgentIds();
  const executionRunsEnabled = useFeatureEnabled('execution.runs', {
    scopeKind: 'spawn',
    serverId: sessionServerId,
  });
  const sessionHandoffEnabled = useFeatureEnabled('sessions.handoff');
  // Scoped to THIS Session's server, like the in-Session picker: the child is
  // created on that server, so an unrelated selected server must not decide
  // whether this conversation may continue with another Agent.
  const agentSwitchingEnabled = useFeatureEnabled('sessions.agentSwitching', {
    scopeKind: 'spawn',
    serverId: sessionServerId,
  });
  const serverSnapshot = useServerFeaturesSnapshotForServerId(sessionServerId, {
    enabled: true,
  });
  const { snapshot: acpCatalog } = useAcpCatalogForServer(sessionServerId);
  const backendEnabledByTargetKey = useSetting('backendEnabledByTargetKey');
  const actionsSettingsV1 = useSetting('actionsSettingsV1');
  const sessionReplayEnabled = useSetting('sessionReplayEnabled') === true;
  const settings = useSettingsValues(['experiments', 'featureToggles']);
  const workspaceDisplay = useSessionWorkspaceDisplayPresentation({ serverId: sessionServerId, metadata });
  const hideInactiveSessions = useSetting('hideInactiveSessions') === true;
  const collaborationAdmitted = useSessionCollaborationDestinationEntryAdmitted(sessionServerId);
  const collaborationTarget = React.useMemo(
    () => ({ serverId: sessionServerId, sessionId: session.id }),
    [session.id, sessionServerId],
  );
  // People opens the destination's default mode; Sharing asks it for the Access focus target.
  const openSessionCollaboration = useOpenSessionCollaboration({
    target: collaborationTarget,
    replace: presentation === 'route',
  });
  const openSessionSharing = useOpenSessionCollaboration({
    target: collaborationTarget,
    replace: presentation === 'route',
    focusTarget: 'access',
  });
  const showAutomations = useAutomationsSupport({ scopeKind: 'spawn', serverId: sessionServerId }).enabled;
  // Check if CLI version is outdated
  const isCliOutdated = isSessionCliVersionBelowMinimum(metadata?.version);
  // A session whose Agent the presentation reader cannot name has no brand to
  // show. Substituting the product default would present it as Claude's.
  const agentId = readSessionPresentationAgentId(session);
  const core = isBundledAgentId(agentId) ? getAgentCore(agentId) : null;
  const daemonProjectionMachineId = React.useMemo(() => {
    const raw =
      typeof (metadata as any)?.machineId === 'string'
        ? (metadata as any).machineId
        : '';
    const trimmed = String(raw ?? '').trim();
    return trimmed.length > 0 ? trimmed : null;
  }, [metadata]);
  const daemonMergedProjection = useDaemonMergedProjectionInputs({
    // Agent capabilities and backend entries read Agent declarations only.
    sections: DAEMON_AGENT_CATALOG_SECTIONS,
    machineId: daemonProjectionMachineId,
    serverId: sessionServerId,
  });
  const daemonMergedProjectionInputs =
    daemonMergedProjection.phase === 'ready'
      ? daemonMergedProjection.inputs
      : null;
  const currentAgentCapabilities = React.useMemo(
    () =>
      readCurrentProjectedAgentCapabilities({
        projection: daemonMergedProjectionInputs?.pluginProjectionV2,
        agentId: resolveAgentIdFromSessionMetadata(metadata),
      }),
    [daemonMergedProjectionInputs?.pluginProjectionV2, metadata],
  );
  // The mounted Session owns these availability facts. Feature decisions
  // reuse the exact Session server snapshot and canonical feature owner;
  // Session capability ids remain unknown until an exact capability owner
  // supplies them rather than being inferred from presentation state.
  const pluginPolicyContext = usePluginUiSessionPolicyEvaluationContext({
    platform: pluginRuntime.platform,
    settings,
    serverId: sessionServerId,
    serverFeaturesSnapshot: serverSnapshot,
    facts: {
      pluginEnabled: true,
      sessionAgentId: agentId,
      sessionState: sessionStatus.state,
      machineId: pluginRuntime.machineId,
      projectId: null,
      browserExists: false,
    },
  });
  const sessionInfoSections = React.useMemo(() => {
    if (contentUnavailable) return [];
    return Object.values(
      pluginRuntime.pluginUiProjection?.sessionInfoSectionsById ?? {},
    )
      .map((section) => ({
        section,
        policy: evaluatePluginUiPolicy(section, pluginPolicyContext),
      }))
      .filter((entry) => entry.policy.visible)
      .sort(
        (left, right) =>
          (left.section.order ?? 0) - (right.section.order ?? 0) ||
          left.section.id.localeCompare(right.section.id),
      );
  }, [
    contentUnavailable,
    pluginRuntime.pluginUiProjection?.sessionInfoSectionsById,
    pluginPolicyContext,
  ]);
  const sessionActionDefaultBackend = React.useMemo(
    () =>
      resolveSessionActionDefaultBackend({
        session,
        enabledAgentIds,
        fallbackAgentId: core?.id ?? null,
      }),
    [core?.id, enabledAgentIds, session],
  );
  const sessionActionDefaultBackendEntry = React.useMemo(() => {
    const target = resolveSessionActionDefaultTarget(
      sessionActionDefaultBackend,
    );
    if (!target) return null;
    if (acpCatalog?.catalog.status !== 'ready' || acpCatalog.stale) return null;
    const selectedTargetKey = resolveBackendTargetKeyV2(target);
    return (
      getResolvedBackendCatalogEntries({
        enabledAgentIds,
        acpCatalogSnapshot: acpCatalog.catalog,
        backendEnabledByTargetKey: (backendEnabledByTargetKey as any) ?? null,
        mergedProviderProjectionById:
          daemonMergedProjectionInputs?.mergedProviderProjectionById ?? null,
        mergedBackendProjectionById:
          daemonMergedProjectionInputs?.mergedBackendProjectionById ?? null,
        discoveredBackendIds:
          daemonMergedProjectionInputs?.discoveredBackendIds ?? undefined,
      }).find((entry) => entry.backendTargetKey === selectedTargetKey) ?? null
    );
  }, [
    acpCatalog,
    backendEnabledByTargetKey,
    daemonMergedProjectionInputs?.discoveredBackendIds,
    daemonMergedProjectionInputs?.mergedBackendProjectionById,
    daemonMergedProjectionInputs?.mergedProviderProjectionById,
    enabledAgentIds,
    sessionActionDefaultBackend,
  ]);
  const executor = React.useMemo(
    () =>
      createDefaultActionExecutor({
        resolveServerIdForSessionId: (childSessionId) => {
          const normalizedChildSessionId = normalizeSessionId(childSessionId);
          const resolvedServerId =
            resolvePreferredServerIdForSessionId(normalizedChildSessionId) ??
            sessionServerId;
          const normalizedServerId = String(resolvedServerId).trim();
          return normalizedServerId || null;
        },
        openSession: (childSessionId, options) => {
          router.push(
            buildScopedSessionRouteHref({
              sessionId: childSessionId,
              serverId: options?.serverId ?? sessionServerId,
              query: options?.query,
            }) as any,
          );
        },
      }),
    [router, sessionServerId],
  );

  const forkActionEnabled = React.useMemo(() => {
    return isActionEnabledInState(
      storage.getState() as any,
      'session.fork' as any,
      { surface: 'ui', placement: 'session_info' } as any,
    );
  }, [actionsSettingsV1]);

  const forkSupported = React.useMemo(() => {
    return (
      canForkConversation({
        session,
        replayEnabled: sessionReplayEnabled,
        agentSwitchingEnabled,
        currentAgentCapabilities,
      }) === true
    );
  }, [
    agentSwitchingEnabled,
    currentAgentCapabilities,
    session,
    sessionReplayEnabled,
  ]);
  const handoffActionEnabled = React.useMemo(() => {
    return isActionEnabledInState(
      storage.getState() as any,
      'session.handoff' as any,
      { surface: 'ui', placement: 'session_info' } as any,
    );
  }, [actionsSettingsV1]);
  const reachableMachineTarget = useSessionReachableMachineTarget(
    session.id,
    sessionServerId,
  );
  const reachableMachineId = reachableMachineTarget?.machineId ?? null;
  const { availability: handoffAvailability, run: runHandoff } = useSessionHandoffAction({
    sessionId: session.id,
    session,
    serverId: sessionServerId,
    reachableMachineId,
    sessionHandoffFeatureEnabled: sessionHandoffEnabled,
    execute: executor.execute,
    placement: 'session_info',
  });
  const executionMachineDisplay = useSessionMachineDisplayIdentity(session.id, sessionServerId);
  const currentExecutionMachineId = reachableMachineId ?? (executionMachineDisplay.machineId || null);
  const currentExecutionMachinePresence = useMachinePresenceSummary(
    sessionServerId,
    currentExecutionMachineId,
  );
  const currentExecutionMachine = useServerScopedMachine(
    sessionServerId,
    currentExecutionMachineId,
  );
  const currentExecutionMachineLabel = currentExecutionMachineId
    ? getSessionMachineLabel({
        machineId: currentExecutionMachineId,
        machine: currentExecutionMachine,
        session: { machineId: metadata?.machineId, host: metadata?.host },
      })
    : null;
  const handoffSupported = handoffAvailability.available;
  // The empty Workspace sync section offers the one thing sync starts with: another machine for this folder.
  const workspaceSyncSource = workspaceDisplay.workspaceScope;
  const workspaceSyncRefId = workspaceDisplay.workspaceRefId;
  const addMachineToWorkspace = React.useMemo(
    () =>
      workspaceSyncSource
        ? () =>
            openWorkspaceSyncAddMachine(
              {
                ...workspaceSyncSource,
                ...(workspaceSyncRefId ? { id: workspaceSyncRefId } : {}),
              },
              (summary) =>
                openWorkspaceSyncRelationshipDetails(
                  summary,
                  workspaceSyncRefId,
                ),
            )
        : undefined,
    [workspaceSyncRefId, workspaceSyncSource],
  );

  const vendorResumeId = React.useMemo(
    () => getAgentVendorResumeId(metadata, agentId),
    [agentId, metadata],
  );
  const providerDisplayName = React.useMemo(
    () =>
      formatAgentLikeIdForDisplay(agentId),
    [agentId],
  );

  const handleOpenSameSetup = React.useCallback(async (invocation?: CurrentUiContextCommandInvocation) => {
    const input = {
      sourceSession: { serverId: sessionServerId, sessionId: session.id },
    };
    const binding = sessionActions.binding;
    if (!binding) return false;
    // The authoring owner shows a refusal or a waiting approval; a command caller reads the boolean.
    const opened = await openSessionAuthoringAction(input, binding, { executeAction: (_actionId, actionInput) => invocation
      ? invocation.execute(sessionActions, 'session.authoring.open', actionInput)
      : sessionActions.execute('session.authoring.open', actionInput) });
    return opened.kind === 'opened';
  }, [sessionActions.execute, sessionActions.executeForCaller, sessionActions.binding, session.id, sessionServerId]);
  const [openingSameSetup, handleNewSessionSameSetup] = useHappyAction(async () => { await handleOpenSameSetup(); });

  // The route leaves for the Session, then the list; the panel's host decides where its pane goes.
  const handleExitAfterSessionMutation = useSessionActionNavigation({
    sessionId: session.id, serverId: sessionServerId,
    onNavigate: React.useCallback(() => {
      if (presentation === 'pane') {
        onRequestClose();
        return;
      }
      safeRouterBack({
        router,
        fallbackHref: buildScopedSessionRouteHref({
          sessionId: session.id,
          serverId: sessionServerId,
        }),
      });
      safeRouterBack({
        router,
        fallbackHref: '/',
      });
    }, [onRequestClose, presentation, router, session.id, sessionServerId]),
  });

  const organizationProjection =
    useSessionOrganizationProjection(sessionServerId);
  const organizationListViewState = React.useMemo(
    () =>
      buildSessionOrganizationListViewState({
        serverId: sessionServerId,
        projection: organizationProjection,
      }),
    [organizationProjection, sessionServerId],
  );
  const pinnedSessionKeysV1 = organizationListViewState.pinnedSessionKeysV1;
  const sessionSettingsKey = sessionTagKey(sessionServerId, session.id);
  const isPinnedSession = pinnedSessionKeysV1.includes(sessionSettingsKey);
  const isArchivedSession = session.archivedAt != null;
  const attentionStanding = useSessionAttentionStandingInputs(
    organizationListViewState.attentionStandingOverridesBySessionKey,
  );
  const attentionStandingEnabled = attentionStanding.actionEnabled;
  const isAttentionStandingSession = resolveSessionAttentionStanding(
    attentionStanding.policy,
    sessionSettingsKey,
  );
  const followEditor = useAccountSessionFollowEditorHost({
    serverId: sessionServerId,
    sessionId: session.id,
  });
  // Follow opens the one shared editor (header chip, menu and People use the same host) through the
  // Session Action, so an Agent and this row reach it the same way.
  const followPreset = readSessionFollowHeaderPreset(session, useSessionFollowDefaultPreferences(sessionServerId));
  const followLevelLabel =
    followPreset && followPreset !== 'none' ? sessionFollowPresetLabel(followPreset) : null;
  const handleOpenFollow = async () => {
    await executeSessionAction({
      actionId: SESSION_ACTION_FOLLOW_ID,
      target: sessionActionTarget,
      context: { operations: { openFollowEditor: followEditor.openEditor } },
    });
  };
  const [, openFollow] = useHappyAction(handleOpenFollow);
  const sessionActionTarget = React.useMemo(
    () =>
      createSessionActionTarget({
        session,
        serverId: sessionServerId,
        currentUserId,
        isConnected: sessionStatus.isConnected,
        isPinned: isPinnedSession,
        isRailPinned:
          organizationProjection?.pinsBySessionId[session.id]?.railPinned ===
          true,
        attentionStandingEnabled,
        followEnabled: followEditor.enabled,
        attentionStanding: isAttentionStandingSession,
      }),
    [
      attentionStandingEnabled,
      followEditor.enabled,
      currentUserId,
      isAttentionStandingSession,
      isPinnedSession,
      organizationProjection,
      sessionServerId,
      session,
      sessionStatus.isConnected,
    ],
  );
  const canArchiveSession = sessionActionTarget.canArchive;
  const archivePending = useSessionArchivePending(collaborationTarget);
  const organizationEditors = useSessionOrganizationEditors({ target: sessionActionTarget,
    sourceLabel: sessionName, projection: organizationProjection,
    listView: organizationListViewState, actions: sessionActions });
  const { tagMenuOpen, setTagMenuOpen, editingTags, tagMenuContent,
    tagsDetail: sessionInfoTagDetail, currentSectionTitle, movingToFolder, performMoveToFolder } = organizationEditors;
  const visibleSessionActionIds = React.useMemo(() => {
    const actionIds = listVisibleSessionActionIds({
      target: sessionActionTarget,
      surface: 'sessionInfo',
      organizationEditors,
    });
    return new Set(
      contentUnavailable
        ? actionIds.filter(
            (actionId) =>
              actionId === SESSION_ACTION_ARCHIVE_ID ||
              actionId === SESSION_ACTION_DELETE_ID,
          )
        : actionIds,
    );
  }, [contentUnavailable, sessionActionTarget, organizationEditors.tagsAvailable, organizationEditors.foldersAvailable]);
  const canRenameSession = visibleSessionActionIds.has(
    SESSION_ACTION_RENAME_ID,
  );
  const pinInfoItemProps = React.useMemo(
    () =>
      createSessionActionInfoItemProps({
        actionId: isPinnedSession
          ? SESSION_ACTION_UNPIN_ID
          : SESSION_ACTION_PIN_ID,
      }),
    [isPinnedSession],
  );
  const tagsInfoItemProps = React.useMemo(
    () =>
      createSessionActionInfoItemProps({
        actionId: SESSION_ACTION_EDIT_TAGS_ID,
      }),
    [],
  );
  const moveToFolderInfoItemProps = React.useMemo(
    () =>
      createSessionActionInfoItemProps({
        actionId: SESSION_ACTION_MOVE_TO_FOLDER_ID,
      }),
    [],
  );
  const stopInfoItemProps = React.useMemo(
    () =>
      createSessionActionInfoItemProps({
        actionId: SESSION_ACTION_STOP_ID,
        archivePending,
      }),
    [archivePending],
  );
  const archiveInfoItemProps = React.useMemo(
    () =>
      createSessionActionInfoItemProps({
        actionId: SESSION_ACTION_ARCHIVE_ID,
        archivePending,
      }),
    [archivePending],
  );
  const unarchiveInfoItemProps = React.useMemo(
    () =>
      createSessionActionInfoItemProps({
        actionId: SESSION_ACTION_UNARCHIVE_ID,
      }),
    [],
  );
  const deleteInfoItemProps = React.useMemo(
    () =>
      createSessionActionInfoItemProps({
        actionId: SESSION_ACTION_DELETE_ID,
      }),
    [],
  );
  const readStateActionId = React.useMemo(
    () => resolveSessionReadStateActionId(sessionActionTarget),
    [sessionActionTarget],
  );
  const readStateInfoItem = React.useMemo(
    () =>
      readStateActionId
        ? createSessionActionInfoItemProps({ actionId: readStateActionId })
        : null,
    [readStateActionId],
  );
  const attentionStandingActionId = React.useMemo(
    () => resolveSessionAttentionStandingActionId(sessionActionTarget),
    [sessionActionTarget],
  );
  const handleReadStateAction = React.useCallback(async () => {
    if (!readStateActionId) return;
    await executeSessionAction({
      actionId: readStateActionId,
      target: sessionActionTarget,
      context: { operations: { setManualReadState: (sessionId, state) => sessionSetManualReadStateWithServerScope(
        sessionId, state, { serverId: sessionServerId, executeAction: sessionActions.execute }),
      } },
    });
  }, [readStateActionId, sessionActionTarget, sessionActions.execute, sessionServerId]);
  const [updatingReadState, performReadStateAction] = useHappyAction(
    handleReadStateAction,
  );

  const handleAttentionStandingAction = React.useCallback(async () => {
    if (!attentionStandingActionId) return;
    await executeSessionAction({
      actionId: attentionStandingActionId,
      target: sessionActionTarget,
      context: { operations: { setAttentionStanding: async (sessionId, standing) => {
        const result = projectSingleSessionActionResult(await sessionActions.execute('session.attention.set', { sessionIds: [sessionId], standing }));
        requireActionSuccess(result);
        return { success: true };
      } } },
    });
  }, [attentionStandingActionId, sessionActionTarget, sessionActions.execute]);
  const [updatingAttentionStanding, performAttentionStandingAction] =
    useHappyAction(handleAttentionStandingAction);

  const handleTogglePinned = React.useCallback(async () => {
    await executeSessionAction({
      actionId: isPinnedSession
        ? SESSION_ACTION_UNPIN_ID
        : SESSION_ACTION_PIN_ID,
      target: sessionActionTarget,
      context: {
        operations: {
          setPinned: async (_sessionId, pinned) => {
            const result = projectSingleSessionActionResult(await sessionActions.execute('session.organization.pin.set', {
              sessionIds: [session.id], pinned, surface: 'list',
            }));
            requireActionSuccess(result);
          },
        },
      },
    });
  }, [sessionActions.execute, isPinnedSession, session.id, sessionActionTarget]);
  const [pinningSession, performTogglePinned] =
    useHappyAction(handleTogglePinned);

  const handleStopAndMaybeArchive = React.useCallback(async () => {
    await executeSessionAction({
      actionId: SESSION_ACTION_STOP_ID,
      target: sessionActionTarget,
      context: { hideInactiveSessions },
    });
    // A stopped Session keeps its page: the panel stays beside it; the route returns to it.
    if (presentation === 'route') handleExitAfterSessionMutation();
  }, [
    handleExitAfterSessionMutation,
    hideInactiveSessions,
    presentation,
    sessionActionTarget,
  ]);
  const [stoppingSession, handleStopSession] = useHappyAction(
    handleStopAndMaybeArchive,
  );

  const [archivingSession, performArchive] = useHappyAction(async (alsoArchiveReports: boolean) => {
    await executeSessionAction({
      actionId: SESSION_ACTION_ARCHIVE_ID,
      target: sessionActionTarget,
      input: { alsoArchiveReports },
      context: { hideInactiveSessions },
    });
  });

  const handleUnarchive = React.useCallback(async (invocation?: CurrentUiContextCommandInvocation) => {
    await executeSessionAction({
      actionId: SESSION_ACTION_UNARCHIVE_ID,
      target: sessionActionTarget,
      ...(invocation ? { context: { operations: { unarchiveSession: (sessionId: string, options?: { serverId?: string | null }) =>
        executeSessionLifecycleAction('session.unarchive', sessionId, { ...options,
          mountedCommand: { invocation, engine: sessionActions } }) } } } : {}),
    });
  }, [sessionActionTarget, sessionActions.execute, sessionActions.executeForCaller, sessionActions.binding]);
  const [unarchivingSession, performUnarchive] =
    useHappyAction(async () => { await handleUnarchive(); });

  // Resume belongs to the Session's own composer (its reachability, pending activation and folder
  // recovery): Info only asks it, and only while that exact Home's composer is listening.
  const resumeListenerAvailable = useSessionResumeRequestAvailable(
    session.id,
    sessionServerId,
  );
  const handleResume = React.useCallback(async (invocation?: CurrentUiContextCommandInvocation) => {
    return await executeSessionAction({
      actionId: SESSION_ACTION_RESUME_ID,
      target: sessionActionTarget,
      context: {
        operations: {
          resumeSession: async (sessionId: string) => {
            return await emitSessionResumeRequest(sessionId, sessionServerId, invocation);
          },
        },
      },
    });
  }, [sessionActionTarget, sessionServerId]);
  const [resumingSession, performResume] = useHappyAction(async () => { await handleResume(); });
  const openSessionToResume = React.useCallback(() => {
    router.push(
      buildScopedSessionRouteHref({
        sessionId: session.id,
        serverId: sessionServerId,
      }) as any,
    );
  }, [router, session.id, sessionServerId]);

  // A launcher only, exactly like the Session header: strategy is chosen
  // before any fork effect is issued, from every UI entry point.
  const performFork = React.useCallback(() => {
    openSessionForkStrategyFlow({
      commandBridge,
      navigation: router,
      sessionId: session.id,
      forkSupportSource: session,
      serverId: sessionServerId,
      machineId:
        reachableMachineId ??
        readSessionOwnerMetadataView(session)?.machineId ??
        null,
      forkPoint: { type: 'latest' },
      settings: storage.getState().settings,
      replayEnabled: sessionReplayEnabled,
      currentAgentCapabilities,
      executionRunsEnabled,
      agentSwitchingEnabled,
      navigateToSession: (childSessionId, options) => {
        router.push(
          buildScopedSessionRouteHref({
            sessionId: childSessionId,
            serverId: options?.serverId ?? sessionServerId,
          }) as any,
        );
      },
      navigateToNewSession: (route) => {
        router.push(route as any);
      },
    });
  }, [
    agentSwitchingEnabled,
    commandBridge,
    currentAgentCapabilities,
    executionRunsEnabled,
    reachableMachineId,
    router,
    session,
    sessionReplayEnabled,
    sessionServerId,
    settings,
  ]);

  const handleHandoffAction = React.useCallback(async () => {
    await runHandoff();
  }, [runHandoff]);
  const [handingOffSession, performHandoff] =
    useHappyAction(handleHandoffAction);

  const handleArchiveSession = React.useCallback(async () => {
    const confirmation = await confirmSessionArchive({ leadSessionId: sessionActionTarget.sessionId, serverId: sessionActionTarget.serverId ?? null });
    if (!confirmation.confirmed) return;
    await performArchive(confirmation.alsoArchiveReports);
  }, [performArchive, sessionActionTarget.serverId, sessionActionTarget.sessionId]);

  const [deletingSession, performDelete] = useHappyAction(async (target: typeof sessionActionTarget) => {
    const result = await executeSessionAction({
      actionId: SESSION_ACTION_DELETE_ID,
      target,
      context: { confirmed: true },
    });
    if (result !== false) handleExitAfterSessionMutation();
  });

  const handleDeleteSession = React.useCallback(async () => {
    const deleteTarget = sessionActionTarget;
    const confirmed = await confirmSessionDelete({
      target: deleteTarget,
      metadata,
      machineOnline: currentExecutionMachinePresence.reachability === 'unknown'
        ? null : currentExecutionMachinePresence.reachability === 'reachable',
      machineLabel: currentExecutionMachineLabel ?? metadata?.host ?? null,
    });
    if (!confirmed) return;
    await performDelete(deleteTarget);
  }, [currentExecutionMachinePresence.reachability, currentExecutionMachineLabel, metadata, performDelete, sessionActionTarget]);

  const [, handleRenameSession] = useHappyAction(async () => {
    if (!canRenameSession) return;
    const newName = await Modal.prompt(
      t('sessionInfo.renameSession'),
      t('sessionInfo.renameSessionSubtitle'),
      {
        defaultValue: sessionName,
        placeholder: t('sessionInfo.renameSessionPlaceholder'),
        confirmText: t('common.save'),
        cancelText: t('common.cancel'),
      },
    );
    if (newName?.trim()) {
      await executeSessionAction({
        actionId: SESSION_ACTION_RENAME_ID,
        target: sessionActionTarget,
        input: { title: newName },
      });
    }
  });

  const aiProviderTitle = resolveSessionActionDefaultBackendTitle({
    session,
    sessionActionDefaultBackendEntryTitle:
      sessionActionDefaultBackendEntry?.title ?? null,
    fallbackTitle: providerDisplayName,
  });
  const identityMachineLabel =
    currentExecutionMachineLabel ?? metadata?.host ?? null;
  // The one presentation of a CLI below the minimum, shared with the composer's notice (owner 11-16 F3).
  const cliVersionNotice = resolveSessionCliVersionNotice({ version: metadata?.version, machineLabel: identityMachineLabel });
  const identityPath =
    metadata?.path && readSessionDirectoryKind(metadata) !== 'managed'
      ? formatSessionPath(metadata.path, metadata.homeDir)
      : null;

  // One contextual action, only while it applies: what blocks use (the CLI notice carries its own
  // Copy), then Unarchive, then Resume through the Session's composer (or open it there).
  const contextAction: SessionInfoContextAction | null =
    contentUnavailable || isCliOutdated
      ? null
      : isArchivedSession &&
          sessionActionTarget.canUnarchive &&
          unarchiveInfoItemProps
        ? {
            id: 'unarchive',
            label: t('sessionPages.info.unarchive'),
            icon: 'archive',
            loading: unarchivingSession,
            onPress: performUnarchive,
          }
        : !isArchivedSession && sessionActionTarget.canResume
          ? resumeListenerAvailable
            ? {
                id: 'resume',
                label: t('sessionPages.info.resume'),
                icon: 'play',
                loading: resumingSession,
                onPress: performResume,
              }
            : presentation === 'route'
              ? {
                  id: 'open-to-resume',
                  label: t('sessionPages.info.openToResume'),
                  icon: 'arrow-right',
                  loading: false,
                  onPress: openSessionToResume,
                }
              : null
          : null;

  // The shared action availability decides Stop, as it does for the header and list menus.
  const showStop =
    visibleSessionActionIds.has(SESSION_ACTION_STOP_ID) && stopInfoItemProps;
  const showArchive =
    !isArchivedSession && canArchiveSession && archiveInfoItemProps;
  const showUnarchive =
    isArchivedSession &&
    sessionActionTarget.canUnarchive &&
    unarchiveInfoItemProps &&
    !contentUnavailable;
  const showDelete =
    visibleSessionActionIds.has(SESSION_ACTION_DELETE_ID) &&
    deleteInfoItemProps;
  const showPin = !isArchivedSession && Boolean(pinInfoItemProps);
  const showFolder =
    visibleSessionActionIds.has(SESSION_ACTION_MOVE_TO_FOLDER_ID) &&
    Boolean(moveToFolderInfoItemProps);
  const retentionSummary = useSessionRetentionSummary(
    contentUnavailable ? null : sessionServerId,
  );
  // The model the Session runs now, named by its own catalog; an unknown model is left out, never guessed.
  const sessionModels = readSessionModelsState(metadata);
  const currentModelName =
    findCurrentSessionModel(sessionModels)?.name ?? null;
  // The route's title is the Session's name, renamed in place through the same Action as the menu.
  const [titleDraft, setTitleDraft] = React.useState<string | null>(null);
  const commitTitle = React.useCallback(() => {
    const next = titleDraft?.trim() ?? '';
    setTitleDraft(null);
    if (!next || next === sessionName) return;
    void executeSessionAction({
      actionId: SESSION_ACTION_RENAME_ID,
      target: sessionActionTarget,
      input: { title: next },
    }).catch((error) => {
      Modal.alert(t('common.error'), error instanceof HappyError ? error.message : t('errors.unknownError'));
    });
  }, [sessionActionTarget, sessionName, titleDraft]);
  const routeTitleEditor =
    presentation === 'route' && canRenameSession
      ? {
          value: titleDraft ?? sessionName,
          placeholder: t('sessionInfo.renameSessionPlaceholder'),
          accessibilityLabel: t('sessionInfo.renameSession'),
          onChangeText: setTitleDraft,
          onCommit: commitTitle,
          testID: 'session-info-title-field',
        }
      : undefined;
  const routeMenuActions =
    presentation === 'route' && canRenameSession
      ? [
          {
            id: 'rename',
            testID: 'session-info-rename',
            title: t('sessionInfo.renameSession'),
            onSelect: handleRenameSession,
          },
        ]
      : [];
  const openAllAutomations = React.useCallback(() => {
    if (onOpenAutomations) onOpenAutomations();
    else router.push(buildSessionAutomationsRouteHref({
      sessionId: session.id, serverId: sessionServerId, cockpitEnabled,
    }) as never);
  }, [cockpitEnabled, onOpenAutomations, router, session.id, sessionServerId]);
  const openRemotePermissions = React.useCallback(() => router.push(buildScopedSessionRouteHref({
    sessionId: session.id, serverId: sessionServerId, suffix: '/permissions',
  }) as never), [router, session.id, sessionServerId]);

  const [paletteModalId, setPaletteModalId] = React.useState<string | null | undefined>(undefined);
  useCurrentUiContextLocalCommands(React.useMemo(() => contentUnavailable ? [] : [
    createUiSessionPresenterCommand({ key: `session.action:${SESSION_ACTION_EDIT_TAGS_ID}`, title: t('sessionTags.editTagsLabel'), invoke: () => setTagMenuOpen(true) }),
    ...(showFolder ? [createUiSessionPresenterCommand({ key: `session.action:${SESSION_ACTION_MOVE_TO_FOLDER_ID}`, title: t('sessionPages.info.section'), invoke: performMoveToFolder })] : []),
    { key: 'session.info.skills', title: t('capabilities.skills.title'), invoke: openSessionSkills },
    { key: 'session.info.same-setup', title: t('sessionInfo.newSessionSameSetup'),
      setCommandPalettePresented: (_presented: boolean, modalId?: string | null) => setPaletteModalId(modalId),
      invoke: (_input: unknown, _context: unknown, invocation: CurrentUiContextCommandInvocation) => handleOpenSameSetup(invocation) },
    ...(followEditor.enabled ? [{ key: 'session.info.follow', title: t('sessionPages.info.follow'), invoke: handleOpenFollow }] : []),
    ...(collaborationAdmitted ? [
      { key: 'session.info.people', title: t('sessionPages.info.people'), invoke: openSessionCollaboration },
      { key: 'session.info.sharing', title: t('sessionPages.info.sharing'), invoke: openSessionSharing },
    ] : []),
    ...(showUnarchive ? [{ key: 'session.info.unarchive', title: t('sessionPages.info.unarchive'),
      invoke: (_input: unknown, _context: unknown, invocation: CurrentUiContextCommandInvocation) => handleUnarchive(invocation) }] : []),
    ...(contextAction?.id === 'resume' ? [{ key: 'session.info.resume', title: t('sessionPages.info.resume'),
      invoke: (_input: unknown, _context: unknown, invocation: CurrentUiContextCommandInvocation) => handleResume(invocation) }] : []),
    ...(contextAction?.id === 'open-to-resume' ? [{ key: 'session.info.open-to-resume', title: t('sessionPages.info.openToResume'), invoke: openSessionToResume }] : []),
    ...(showAutomations ? [{ key: 'session.info.all-automations', title: t('sessionPages.info.allAutomations'), invoke: openAllAutomations }] : []),
    ...(addMachineToWorkspace ? [{ key: 'session.info.another-machine', title: t('settings.addMachine'), invoke: addMachineToWorkspace }] : []),
    ...(sessionActionTarget.isOwnedByCurrentUser ? [{ key: 'session.info.permissions', title: t('sessionRemotePermissionGrants.entryTitle'), invoke: openRemotePermissions }] : []),
  ], [collaborationAdmitted, contentUnavailable, contextAction?.id, followEditor.enabled, openSessionSkills, showFolder, performMoveToFolder,
    handleOpenSameSetup, handleOpenFollow, openSessionCollaboration, openSessionSharing,
    openSessionToResume, handleResume, handleUnarchive, showUnarchive, showAutomations,
    addMachineToWorkspace, openAllAutomations, openRemotePermissions, sessionActionTarget.isOwnedByCurrentUser]), {
      contextKey: sessionAddressKey({ sessionId: session.id, serverId: sessionServerId }), foregroundModalId: paletteModalId,
    });

  // I2min: a section its own mounted read proves empty folds into one "Add to this session" row; unknown
  // keeps its slot. Pressing the row unfolds the real section in its place (its own add flow is there).
  const summaryScope = useActiveServerAccountScope(sessionServerId);
  const sectionSummaries = useSessionInfoSectionSummaryHost({ address: collaborationTarget, scope: summaryScope });
  const [unfolded, setUnfolded] = React.useState<Readonly<{ anotherMachine?: true }>>({});
  const foldAnotherMachine = !contentUnavailable && sectionSummaries.facts.anotherMachine === 'empty'
    && !unfolded.anotherMachine;
  const addAnotherMachine = React.useCallback(() => {
    if (addMachineToWorkspace) addMachineToWorkspace();
    else setUnfolded((current) => ({ ...current, anotherMachine: true }));
  }, [addMachineToWorkspace]);

  return (
    <SessionInfoSectionSummaryProvider value={sectionSummaries.host}>
    <ItemList style={{ paddingTop: 0 }}>
      {/* In the side pane an inspector (lab csinfo I2): flat sections, small type, 36px rows. On its own
          page (phones, direct links) a configuration page on sheets (phone-system-1109 p5-info). */}
      <SessionInfoSections presentation={presentation}>
      <SessionInfoIdentity
        presentation={presentation}
        session={session}
        sessionName={sessionName}
        agentId={agentId}
        status={sessionStatus}
        machineReachability={currentExecutionMachinePresence.reachability}
        meta={[agentId ? aiProviderTitle : null, currentModelName].filter(
          (fact): fact is string => Boolean(fact),
        )}
        titleEditor={routeTitleEditor}
        machine={identityMachineLabel}
        path={identityPath}
        renderAgentMark={
          agentId ? (sizePx) => (
            <SessionAgentCatalogIdentityIcon
              agentId={agentId}
              machineId={daemonProjectionMachineId}
              serverId={sessionServerId}
              size={sizePx}
              color={theme.colors.text.secondary}
            />
          ) : undefined
        }
        contextAction={contextAction}
        botFace={readSessionBotFaceFacts(session, sessionServerId)?.face}
        menuActions={routeMenuActions}
        onClose={onRequestClose}
      />

      {/* What blocks use comes first: an outdated CLI, with the command to copy. */}
      {!contentUnavailable && cliVersionNotice ? (
        <ItemGroup surface="none">
          <SurfaceStateCard
            testID="session-info-cli-notice"
            kind="warning"
            layout="inline"
            title={cliVersionNotice.title}
            reason={cliVersionNotice.reason}
            action={{
              label: t('common.copy'),
              onPress: () => {
                void writeClipboard(cliVersionNotice.command);
              },
            }}
          />
        </ItemGroup>
      ) : null}

      {!contentUnavailable && !cliVersionNotice && session.active && hasSessionAgentInputAccess(session) ? (
        <SessionRunnerInfoNotice
          sessionId={session.id}
          serverId={sessionServerId}
          machineId={currentExecutionMachineId}
          metadata={metadata}
          canManageMachine={canManageMachine(currentExecutionMachine)}
        />
      ) : null}

      {/* Setup: how the agent works here. Habits: what starts from it and what writes into it. */}
      {!contentUnavailable ? (
        <SessionSetupSections session={session} serverId={sessionServerId} />
      ) : null}
      {!contentUnavailable && showAutomations ? (
        <SessionHabitsSection sessionId={session.id} serverId={sessionServerId} onOpenEditor={openAllAutomations} />
      ) : null}

      {/* Organize: where this session shows up in your lists, and what reaches you about it. */}
      {!contentUnavailable ? (
        <ItemGroup title={t('sessionPages.info.organizeTitle')}>
          {showFolder && moveToFolderInfoItemProps ? (
            <Item
              {...moveToFolderInfoItemProps}
              title={t('sessionPages.info.section')}
              icon={<Icon name="folder" />}
              subtitle={undefined}
              detail={currentSectionTitle ?? t('sessionPages.info.sectionNone')}
              onPress={performMoveToFolder}
              loading={movingToFolder}
            />
          ) : null}
          {tagsInfoItemProps ? (
            <DropdownMenu
              open={tagMenuOpen}
              onOpenChange={setTagMenuOpen}
              items={tagMenuContent.dropdownItems}
              onSelect={tagMenuContent.dropdownOnSelect}
              closeOnSelect={false}
              onCreateItem={tagMenuContent.dropdownOnCreate}
              search
              searchPlaceholder={t('sessionTags.searchOrAddPlaceholder')}
              emptyLabel={t('sessionTags.noTagsFound')}
              placement="auto-vertical"
              variant="slim"
              matchTriggerWidth={false}
              maxWidthCap={320}
              trigger={({ toggle }) => (
                <Item
                  {...tagsInfoItemProps}
                  title={t('sessionPages.info.tags')}
                  subtitle={undefined}
                  icon={<Icon name="tag" />}
                  detail={sessionInfoTagDetail || t('sessionPages.info.addTag')}
                  onPress={toggle}
                  loading={editingTags}
                />
              )}
            />
          ) : null}
          {showPin && pinInfoItemProps ? (
            <Item
              testID={pinInfoItemProps.testID}
              title={t('sessionPages.info.pinned')}
              icon={<Icon name="push-pin" />}
              loading={pinningSession}
              showChevron={false}
              rightElement={
                <Switch
                  value={isPinnedSession}
                  onValueChange={() => performTogglePinned()}
                  disabled={pinningSession}
                  accessibilityLabel={t('sessionPages.info.pinned')}
                />
              }
            />
          ) : null}
          {followEditor.enabled ? (
            <View ref={followEditor.anchorRef} collapsable={false}>
              <Item
                testID="session-info-follow"
                title={t('sessionPages.info.follow')}
                icon={<Icon name="bell" />}
                pressableRef={followEditor.triggerRef}
                detail={followLevelLabel ?? undefined}
                onPress={openFollow}
              />
              {followEditor.editor}
            </View>
          ) : null}
          {attentionStandingActionId ? (
            <Item
              testID="session-info-attention-standing"
              title={t('sessionPages.info.keepInNeedsYou')}
              subtitle={t('sessionPages.info.keepInNeedsYouSubtitle')}
              icon={<Icon name="tray" />}
              loading={updatingAttentionStanding}
              showChevron={false}
              rightElement={
                <Switch
                  value={isAttentionStandingSession}
                  onValueChange={() => performAttentionStandingAction()}
                  disabled={updatingAttentionStanding}
                  accessibilityLabel={t('sessionPages.info.keepInNeedsYou')}
                />
              }
            />
          ) : null}
          {readStateInfoItem ? (
            <Item
              {...readStateInfoItem}
              subtitle={undefined}
              icon={<Icon name="circle" />}
              showChevron={false}
              onPress={performReadStateAction}
              loading={updatingReadState}
            />
          ) : null}
        </ItemGroup>
      ) : null}

      {foldAnotherMachine ? (
        <ItemGroup testID="session-info-add-to" title={t('sessionPages.info.addToSessionTitle')}>
          {foldAnotherMachine ? (
            <Item
              testID="session-info-add-to:another-machine"
              title={t('sessionPages.info.anotherMachine')}
              detail={t('sessionPages.info.anotherMachineDetail')}
              icon={<Icon name="arrows-clockwise" />}
              showChevron={false}
              onPress={addAnotherMachine}
            />
          ) : null}
        </ItemGroup>
      ) : null}

      {/* Continue: new work from where this session is. */}
      {!contentUnavailable ? (
        <ItemGroup title={t('sessionPages.info.continueTitle')}>
          <Item
            testID="session-info-new-session-same-setup"
            title={t('sessionInfo.newSessionSameSetup')}
            icon={<Icon name="plus-square" />}
            showChevron={false}
            onPress={handleNewSessionSameSetup}
            loading={openingSameSetup}
          />
          {session.access?.role === 'owner' &&
          forkActionEnabled &&
          forkSupported ? (
            <Item
              testID="session-info-fork-session"
              title={t('sessionPages.info.fork')}
              detail={t('sessionPages.info.forkDetail')}
              icon={<Icon name="git-branch" />}
              showChevron={false}
              onPress={performFork}
            />
          ) : null}
          {session.access?.role === 'owner' &&
          handoffActionEnabled &&
          handoffSupported ? (
            <Item
              testID="session-info-hand-off"
              title={t('sessionPages.info.handOff')}
              detail={t('sessionPages.info.handOffDetail')}
              accessibilityHint={resolveActionDescription(getActionSpec('session.handoff')) ?? undefined}
              icon={<Icon name="arrows-left-right" />}
              showChevron={false}
              onPress={performHandoff}
              loading={handingOffSession}
            />
          ) : null}
        </ItemGroup>
      ) : null}

      {/* People and access: navigation only; the People pane owns who hears about it and access. */}
      {!contentUnavailable &&
      (collaborationAdmitted || sessionActionTarget.isOwnedByCurrentUser) ? (
        <ItemGroup title={t('sessionPages.info.peopleTitle')}>
          {collaborationAdmitted ? (
            <Item
              testID="session-info-collaboration"
              icon={<Icon name="users" />}
              title={t('sessionPages.info.people')}
              onPress={() => openSessionCollaboration()}
            />
          ) : null}
          {collaborationAdmitted ? (
            <Item
              testID="session-info-sharing"
              icon={<Icon name="share" />}
              title={t('sessionPages.info.sharing')}
              onPress={() => openSessionSharing()}
            />
          ) : null}
          {sessionActionTarget.isOwnedByCurrentUser ? (
            <Item
              testID="session-info-remote-permission-grants"
              icon={<Icon name="shield-check" />}
              title={t('sessionRemotePermissionGrants.entryTitle')}
              onPress={openRemotePermissions}
            />
          ) : null}
        </ItemGroup>
      ) : null}

      {!contentUnavailable ? (
        <View style={foldAnotherMachine ? stylesheet.folded : undefined}>
          <WorkspaceSyncRelationshipList
            workspaceRefId={workspaceDisplay.syncWorkspaceRefId}
            onAddMachine={addMachineToWorkspace}
          />
        </View>
      ) : null}

      {/* A plugin section is a section of this inspector: its loading, empty and error states are one line. */}
      {sessionInfoSections.map(({ section, policy }) => (
        <ItemGroup key={section.id} surface="none">
          <SurfaceStateSizeProvider size="line">
            <PluginInlineSurfaceHost
              placement={section.placement}
              inlineMount={{
                role: 'sessionInfoSection',
                presentation: 'content',
              }}
              sessionId={session.id}
              machineId={pluginRuntime.machineId}
              serverId={pluginRuntime.serverId}
              pluginUiProjection={pluginRuntime.pluginUiProjection}
              platform={pluginRuntime.platform}
              projectionInteractionEnabled={
                pluginRuntime.phase === 'current' &&
                pluginRuntime.interactionEnabled === true &&
                policy.enabled
              }
              policyContext={pluginPolicyContext}
            />
          </SurfaceStateSizeProvider>
        </ItemGroup>
      ))}

      {!contentUnavailable ? (
        <SessionInfoAboutSection
          session={session}
          metadata={metadata}
          serverId={sessionServerId}
          agentId={agentId}
          agentTitle={aiProviderTitle}
          providerDisplayName={providerDisplayName}
          isConnected={sessionStatus.isConnected}
          isCliOutdated={isCliOutdated}
          vendorResumeId={vendorResumeId}
          vendorResumeLabel={
            core?.resume.uiVendorResumeIdLabelKey
              ? t(core.resume.uiVendorResumeIdLabelKey)
              : null
          }
          executionMachineId={reachableMachineId}
          executionMachineLabel={currentExecutionMachineLabel}
          showUsage
          onOpenResources={onOpenResources}
        />
      ) : null}

      {!contentUnavailable ? (
        <SessionInfoDeveloperSection
          session={session}
          metadata={metadata}
          serverId={sessionServerId}
          providerDisplayName={providerDisplayName}
          status={sessionStatus}
        />
      ) : null}

      {/* Leave: quiet buttons; the irreversible one stands apart at the end. */}
      {showStop || showArchive || showUnarchive || showDelete ? (
        <ItemGroup
          title={t('sessionPages.info.leaveTitle')}
          description={
            retentionSummary
              ? `${t('sessionPages.info.leaveFootnote')} ${retentionSummary}`
              : t('sessionPages.info.leaveFootnote')
          }
          surface="none"
          accessibilityLabel={t('sessionPages.info.leaveLabel')}
        >
          <View
            testID="session-info-leave-actions"
            style={stylesheet.leaveActions}
          >
            {showStop && stopInfoItemProps ? (
              <RoundButton
                testID={stopInfoItemProps.testID}
                size="small"
                display="secondary"
                title={stopInfoItemProps.title}
                titleNumberOfLines="complete"
                accessibilityHint={stopInfoItemProps.subtitle}
                onPress={handleStopSession}
                loading={stoppingSession}
                disabled={stopInfoItemProps.disabled}
              />
            ) : null}
            {showArchive && archiveInfoItemProps ? (
              <RoundButton
                testID={archiveInfoItemProps.testID}
                size="small"
                display="secondary"
                title={archiveInfoItemProps.title}
                titleNumberOfLines="complete"
                accessibilityHint={archiveInfoItemProps.subtitle}
                onPress={handleArchiveSession}
                loading={archivingSession || archivePending}
                disabled={archiveInfoItemProps.disabled}
              />
            ) : null}
            {showUnarchive && unarchiveInfoItemProps ? (
              <RoundButton
                testID={unarchiveInfoItemProps.testID}
                size="small"
                display="secondary"
                title={unarchiveInfoItemProps.title}
                titleNumberOfLines="complete"
                accessibilityHint={unarchiveInfoItemProps.subtitle}
                onPress={performUnarchive}
                loading={unarchivingSession}
              />
            ) : null}
            <View style={stylesheet.leaveSpacer} />
            {showDelete && deleteInfoItemProps ? (
              <RoundButton
                testID={deleteInfoItemProps.testID}
                size="small"
                display="destructive"
                title={deleteInfoItemProps.title}
                titleNumberOfLines="complete"
                accessibilityHint={deleteInfoItemProps.subtitle}
                onPress={handleDeleteSession}
                loading={deletingSession}
              />
            ) : null}
          </View>
        </ItemGroup>
      ) : null}
      </SessionInfoSections>
    </ItemList>
    </SessionInfoSectionSummaryProvider>
  );
}

const stylesheet = StyleSheet.create((theme) => ({
  content: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  stateHost: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.space.s16,
  },
  leaveActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.space.s8,
  },
  // Pushes "Delete" to the far edge when the row fits, apart from the recoverable actions.
  leaveSpacer: {
    flexGrow: 1,
  },
  folded: {
    display: 'none',
  },
}));
