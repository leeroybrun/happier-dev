import { useOptionalSessionSurfacePresenceSignal } from '@/components/sessions/shell/sessionSurfacePresence';
import { useVisibleSessionTranscriptRefresh } from '@/components/sessions/shell/view/useVisibleSessionTranscriptRefresh';
import { openSessionTagsEditor, useSessionOrganizationEditors } from '@/components/sessions/organization/useSessionOrganizationEditors';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { SESSION_EXPORT_MENU_ID, SESSION_INFO_SAME_SETUP_ACTION_ID, SESSION_INFO_SESSION_LOG_ACTION_ID, SESSION_INFO_MACHINE_ACTION_ID } from './sessionActionIds';
import { getSessionStorageKind } from '@/sync/domains/session/sessionStorageKind';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { useOpenBotTemplate } from '@/components/sessions/bots/templates/openBotTemplate';
import { useDeleteBotTemplate } from '@/components/sessions/bots/templates/useDeleteBotTemplate';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { SessionActionId } from './sessionActionTypes';
import { useSessionActionNavigation } from '@/hooks/session/useSessionActionNavigation';
import { confirmSessionDelete } from './confirmSessionDelete';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import { buildSessionReminderMenuItem } from '@/components/sessions/shell/row/actionMenu/buildSessionRowActionMenuItems';
import { isSessionReminderMenuItemId } from '@/components/sessions/shell/row/actionMenu/handleSessionReminderMenuSelection';
import { useSessionReminderMenu } from '@/components/sessions/shell/row/actionMenu/useSessionReminderMenu';
import { resolveSessionReminderPresentation } from '@/sync/domains/session/organization/attentionStanding';
import { useSessionArchivePending } from '@/hooks/session/useSessionArchivePending';
import { confirmSessionArchive } from '@/components/sessions/actions/confirmSessionArchive';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents';
import * as React from 'react';
import {
  buildSessionAppearanceColorMenuItem,
  resolveSessionAppearanceColorMenuChoice,
} from '@/components/sessions/organization/sessionAppearanceColorMenu';
import {
  useCustomSessionAppearanceColors,
  useSessionAppearancesSupported,
  useSessionOwnAppearanceColor,
} from '@/hooks/session/useSessionAppearance';
import { requireSessionOrganizationMutationScope } from '@/sync/ops/sessionOrganization/requireSessionOrganizationMutationScope';
import { writeSessionOrganizationAppearance } from '@/sync/ops/sessionOrganization/sessionOrganizationMutationOwner';
import { useDetailsTabHeaderActionsCompact } from '@/components/appShell/panes/details/header/DetailsTabHeader';
import { useLayoutPresentationActive, useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { Platform, View } from 'react-native';
import { listUiActionSpecsForPlacement } from '@happier-dev/protocol/actions/actionSpecs';
import { useUnistyles } from 'react-native-unistyles';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useWorkspaceOpenActions } from '@/components/appShell/workspace/useWorkspaceOpenActions';

import { useSettingsValues } from '@/sync/store/settingsReadHooks';
import { storage, useStorage, useProfile, useSetting, useSessionOrganizationProjection } from '@/sync/domains/state/storage';
import type { StorageSubscriptionScope } from '@/sync/domains/state/storageSubscriptions';
import { resolveSessionListHomeSubscriptionKeys } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { useDaemonMergedProjectionInputs } from '@/agents/backendCatalog/useDaemonMergedProjectionInputs';
import { readAgentSessionCompactionAvailability, readCurrentProjectedAgentCapabilities } from '@/agents/backendCatalog/currentAgentCapabilities';
import { resolveAgentCatalogProjection } from '@/agents/backendCatalog/agentCatalogProjection';
import { useEnabledAgentIds } from '@/agents/hooks/useEnabledAgentIds';
import { readSessionPresentationAgentId } from '@/sync/domains/session/presentation/readSessionPresentationAgentId';
import { hasSessionAgentInputAccess } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { resolveAgentIdFromFlavor } from '@/agents/registry/registryCore';
import type { Session } from '@/sync/domains/state/storageTypes';
import { DropdownMenu, type DropdownMenuItem, type DropdownMenuSelection } from '@/components/ui/forms/dropdown/DropdownMenu';
import type { PopoverAnchor } from '@/components/ui/popover';
import { resolvePressTriggerAnchor } from '@/components/ui/popover/resolvePointerMenuAnchor';
import { isActionEnabledInState } from '@/sync/domains/settings/actionsSettings';
import { buildExecutionRunActionDraftInputForUi } from '@/sync/domains/actions/buildExecutionRunActionDraftInputForUi';
import { useOpenExecutionRunLauncherDraft } from '@/components/sessions/runs/launcher/useOpenExecutionRunLauncherDraft';
import { t } from '@/text';
import { resolveActionTitle } from '@/text/actionTitles';
import { useFindSurfaceRuntime } from '@/keyboard/KeyboardShortcutProvider';
import { useSessionCockpitSurfaceNavigation } from '@/components/workspaceCockpit/session/SessionCockpitSurfaceNavigation';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { Modal } from '@/modal';
import { useActionApprovalContinuation } from '@/components/approvals/useActionApprovalContinuation';
import { createDefaultActionExecutor } from '@/sync/ops/actions/defaultActionExecutor';
import { requireActionSuccess } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { canForkConversation } from '@/sync/domains/sessionFork/forkUiSupport';
import { openSessionForkStrategyFlow } from '@/components/sessions/fork/openSessionForkStrategyFlow';
import { useCurrentUiContextCommandBridge } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { useSessionHandoffAction } from '@/sync/domains/sessionHandoff/useSessionHandoffAction';
import type { PluginSurfaceOpenHandler } from '@/components/plugins/surfaces/openPluginSurface';
import { useAccountSessionFollowEditorHost } from '@/components/sessions/follow/useAccountSessionFollowEditorHost';
import { SessionFollowHeaderChip } from '@/components/sessions/follow/SessionFollowHeaderChip';
import { useIsTablet } from '@/utils/platform/responsive';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import {
  resolveSessionActionDefaultBackend,
  resolveSessionActionDefaultTarget,
} from '@/sync/domains/session/resolveSessionActionDefaultBackend';
import { usePreferredServerIdForSession } from '@/sync/runtime/orchestration/serverScopedRpc/usePreferredServerIdForSession';
import { resolveSessionTargetServerId } from '@/components/sessions/model/resolveSessionTargetServerId';
import { getVoiceAgentSessionTeleportAvailability } from '@/voice/agent/getVoiceAgentSessionTeleportAvailability';
import { teleportVoiceAgentToSessionRoot } from '@/voice/agent/teleportVoiceAgentToSessionRoot';
import { useHasGlobalVoiceAgentConversation } from '@/voice/agent/useHasGlobalVoiceAgentConversation';
import { navigateWithBlurOnWeb } from '@/utils/platform/navigateWithBlurOnWeb';
import { readExternalSessionLink } from '@/sync/domains/session/external/readExternalSessionLink';
import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import { readExternalSessionFollowPolicy } from '@/sync/domains/session/external/externalSessionFollowMetadata';
import { resolveExternalSessionFollowFailureMessageKey, setExternalSessionFollowPolicy, useExternalSessionFollowPolicyIntent } from '@/components/sessions/external/follow/setExternalSessionFollowPolicy';
import { readSessionDisplayTitleField } from '@/sync/state/selectors';
import { getSessionName, getSessionStatus } from '@/utils/sessions/sessionUtils';
import { EXACT_TURN_AUTOMATION_HEADER_ACTION_ID, readExactActiveParentTurn } from '@/components/automations/sessionLifecycle/exactTurnAutomationPrefill';
import { useSessionReachableMachineTarget } from '@/components/sessions/model/useSessionMachineReachability';
import {
  executeSessionAction,
} from '@/components/sessions/actions/sessionActionExecution';
import {
  createSessionActionTarget,
  describeSessionActionTargetDecisions,
} from '@/components/sessions/actions/sessionActionContext';
import { useSessionFollowDefaultPreferences } from '@/components/sessions/follow/useSessionFollowDefaultPreferences';
import {
  createSessionActionDropdownItem,
} from '@/components/sessions/actions/sessionActionPresentation';
import {
  listVisibleSessionActionIds,
} from '@/components/sessions/actions/sessionActionAvailability';
import {
  SESSION_ACTION_ARCHIVE_ID,
  SESSION_ACTION_DELETE_ID,
  SESSION_ACTION_EDIT_TAGS_ID,
  SESSION_ACTION_MOVE_TO_FOLDER_ID,
  SESSION_ACTION_RENAME_ID,
  SESSION_ACTION_SET_APPEARANCE_COLOR_ID,
  SESSION_ACTION_RESUME_ID,
  SESSION_ACTION_STOP_ID,
  SESSION_ACTION_TOOL_CALLS_MENU_ID,
  resolveManualReadStateFromSessionActionId,
} from '@/components/sessions/actions/sessionActionIds';
import { buildSessionMetadataStabilitySignature } from '@/sync/domains/session/metadata/sessionMetadataStability';
import { HappyError } from '@/utils/errors/errors';
import { readOpenSessionStopHoldFailure, tryShowSessionStopDaemonUnavailable } from '@/components/sessions/sessionStopArchiveFlow';
import { alertActionFailure, readSafeFailureDetails } from '@/utils/errors/alertActionFailure';
import { alertPluginActionFailure } from '@/components/plugins/actions/openPluginContributedAction';
import type { PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';
import type { PluginSurfaceScopedLaunchFacts } from '@/components/plugins/surfaces/pluginSurfaceLaunchAuthority';
import {
  PLUGIN_SESSION_HEADER_ACTION_MENU_PREFIX,
  dispatchPluginSessionHeaderAction,
  type PluginSessionHeaderActionPresentation,
} from './pluginHeaderActions';
import type { StorageState } from '@/sync/store/types';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { buildSessionOrganizationListViewState } from '@/sync/domains/session/organization/viewState';
import { resolveSessionAttentionStanding } from '@/sync/domains/session/organization/attentionStanding';
import { useSessionAttentionStandingInputs } from '@/hooks/session/useSessionAttentionStandingInputs';
import { sessionTagKey } from '@/components/sessions/shell/sessionTagUtils';
import {
  SESSION_HEADER_ACTION_SIZE_PX,
} from '@/components/sessions/actions/sessionHeaderIconMetrics';
import { SessionHeaderActionButton, SessionHeaderGlyph, useSessionHeaderActionHitReach } from '@/components/sessions/actions/SessionHeaderActionButton';
import { ChromeGlyphEmphasisContext } from '@/components/ui/icons/chromeGlyphInk';
import { useHappierHitArea } from '@happier-dev/plugin-ui/presentation';
import { Icon } from '@/components/ui/icons/Icon';
import { buildSessionDebugInformationForSession } from '@/components/sessions/debug/sessionDebugInformation';
import { useClipboardWrite } from '@/hooks/ui/useClipboardWrite';
import { copySessionDebugInformationToClipboard, isSessionCopyActionId } from '@/components/sessions/debug/sessionDebugClipboard';
import { createSessionCopyMenuItem } from '@/components/sessions/debug/sessionDebugMenuItem';
import { resolveBugReportAccountIdForServer } from '@/components/settings/bugReports/bugReportSessionTarget';
import { emitSessionResumeRequest } from '@/components/sessions/model/sessionResumeRequests';
import { useResumeCapabilityOptions } from '@/agents/hooks/useResumeCapabilityOptions';
import { supportsExternalSessionBackgroundFollow } from '@/components/sessions/external/browse/resolveExternalSessionBrowseSourceOptions';
import { useOptionalCurrentUiContextReader } from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { openSessionFollowDestinationPicker } from '@/components/sessions/follow/openSessionFollowDestinationPicker';
import { useSessionCompanionController } from '@/components/sessions/companion/state/useSessionCompanionController';
import {
  resolveSessionCompanionHeaderAccessibilityLabel,
  type SessionCompanionHeaderIntent,
} from '@/components/sessions/companion/sessionCompanionHeaderIntent';
import { SessionCompanionHeaderButton } from '@/components/sessions/companion/SessionCompanionHeaderButton';
import { applySessionCompanionHumanIntent } from '@/components/sessions/companion/presentation/sessionCompanionHumanAction';
import type { SessionCompanionMutationOutcome } from '@/components/sessions/companion/state/useSessionCompanionController';
import { useSessionCompanionRevealPort } from '@/components/sessions/companion/presentation/SessionCompanionRevealPort';
import { normalizeSessionAddress, sessionAddressKey } from '@/sync/domains/session/sessionAddress';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { createSessionPeopleMenuItem, useSessionPeopleAttentionLabel } from './sessionHeaderPeopleMenuItem';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import {
  SESSION_HEADER_MENU_SPEC_PRESENTATION,
  composeSessionHeaderMenu,
  resolveSessionHeaderMenuCategoryTitles,
  resolveSessionHeaderExtraItemGroup,
  type SessionHeaderMenuGroup,
} from './sessionHeaderMenuGroups';
import { getSessionActionMetadata, resolveSessionActionTitle } from './sessionActionMetadata';
import { readSessionToolCallsMenuChoice } from './sessionToolCallsMenuState';
import { useOpenSessionComputerScreen } from '@/components/computer/useOpenSessionComputerScreen';
import { useOpenSessionSimulatorPreview } from '@/components/sessions/simulator/useOpenSessionSimulatorPreview';
import { NO_SESSION_HEADER_TASK_LINKS, SESSION_HEADER_TASK_MENU_ID_PREFIX, useSessionHeaderTaskLinks } from '@/components/sessions/shell/view/SessionHeaderTaskLinks';
import { SessionHeaderOptionalEntriesFoldedContext } from '@/components/sessions/shell/view/sessionHeaderTitleCompact';
import { buildSessionMenuCommands } from './sessionMenuCommands';
import {
  buildTranscriptDensityMenuItem,
  readTranscriptDensityMenuSelection,
  useTranscriptDensityChoice,
} from '@/components/sessions/transcript/density/transcriptDensityChoice';
import { openSessionAuthoringAction } from '@/sync/ops/actions/sessionAuthoringActions';

const SESSION_FOLLOW_IN_ANOTHER_SESSION_ACTION_ID = 'follow.set';

type SessionHeaderActionMenuProps = Readonly<{
  sessionId: string;
  session: Session;
  /** A focused Session list borrows this exact source and its editors without drawing header chrome. */
  commandsOnly?: boolean;
  commandPalettePresentation?: Readonly<{ presented: boolean; modalId?: string | null }>;
  onCommandPalettePresented?: (presented: boolean, modalId?: string | null) => void;
  /**
   * Optional extra items to include in the action menu (typically from adjacent header icon actions
   * that are folded into the three-dots menu on narrow layouts).
   *
   * Extra item IDs must not collide with protocol action spec IDs.
   */
  extraItems?: ReadonlyArray<DropdownMenuItem>;
  /**
   * Optional handler for selecting extra items. Return `true` when the selection was handled.
   * This is primarily used to bridge extra items that need access to parent-owned state (e.g.
   * opening a pane tab) without adding new cross-cutting dependencies here.
   */
  onSelectExtraItem?: (actionId: string, anchor?: PopoverAnchor) => boolean;
  pluginUiProjection?: PluginUiProjectionModel | null;
  /** Exact Session-scope authority; never reconstruct it from header state. */
  pluginUiScopedLaunchFacts?: PluginSurfaceScopedLaunchFacts | null;
  /** Existing Account-scope lifetime predicate for the rendered header authority. */
  pluginUiScopeIsCurrent?: (() => boolean) | null;
  /** Exact route Account authority for draft-producing Session actions. */
  actionAccountLifetime?: ServerAccountScopeLifetime | null;
  onOpenPluginSurface?: PluginSurfaceOpenHandler;
  /** One normalized list from the Session header's responsive-policy owner. */
  pluginHeaderActions?: readonly PluginSessionHeaderActionPresentation[];
  /** The Session header's bounded direct/overflow policy, never plugin metadata. */
  pluginHeaderActionPlacement?: 'direct' | 'overflow';
  /** Final placement from the Session header's one optional-action selector. */
  companionHeaderActionPlacement?: 'direct' | 'overflow' | null;
  /** One semantic descriptor consumed by both Companion presentations. */
  companionHeaderIntent?: SessionCompanionHeaderIntent | null;
  /** Live collaboration presentation stays inside this memoized header child. */
  collaborationHeader?: Readonly<{
    target: SessionAddress;
  }>;
  /**
   * The Session's right rail is not on screen: People and Computer, which the rail carries, are reached
   * from this menu instead (calm-shell R2-1), through their own openers.
   */
  destinationsInMenu?: boolean;
  /** A header control that sits just before the ⋯ (the no-rail (i)), after Follow (lab cshead H1p). */
  beforeMenu?: React.ReactNode;
}>;

function readCurrentSessionForOpenMenu(sessionId: string, fallback: Session): Session {
  const current = storage.getState().sessions[sessionId];
  if (!current) return fallback;

  const fallbackServerId = typeof fallback.serverId === 'string' ? fallback.serverId.trim() : '';
  if (!fallbackServerId) return current;

  const currentServerId = typeof current.serverId === 'string' ? current.serverId.trim() : '';
  return currentServerId
    && areServerProfileIdentifiersEquivalent(currentServerId, fallbackServerId)
    ? current
    : fallback;
}

const EMPTY_STORAGE_SUBSCRIPTION_KEYS: readonly PropertyKey[] = Object.freeze([]);

function readCurrentSessionActionTargetSnapshot(
  state: Pick<StorageState, 'sessionListRowsByServerId'>,
  sessionId: string,
  serverId: string | null,
  fallback: Session,
) {
  const normalizedServerId = typeof serverId === 'string' ? serverId.trim() : '';
  const scopedRenderable = normalizedServerId
    ? state.sessionListRowsByServerId?.[normalizedServerId]?.[sessionId]
    : undefined;
  return scopedRenderable ?? fallback;
}

function showSessionHeaderActionError(error: unknown, title?: string): void {
  if (error instanceof HappyError) {
    const holdFailure = readOpenSessionStopHoldFailure(error);
    alertActionFailure({ title: holdFailure?.title ?? title, reason: holdFailure?.reason ?? error.message, code: error.code ?? null, requestId: error.requestId, failureCause: error.failureCause,
      context: { ...readSafeFailureDetails(error.details),
        ...(error.effectAttempted === undefined ? {} : { effectAttempted: error.effectAttempted }) } });
    return;
  }
  Modal.alert(title ?? t('common.error'), t('errors.unknownError'));
}

type WebActionMenuTriggerProps = React.ButtonHTMLAttributes<HTMLButtonElement> & Readonly<{
  'data-testid': string;
  ref?: React.Ref<HTMLButtonElement>;
  style: React.CSSProperties;
}>;

const WEB_MENU_TRIGGER_STYLE: React.CSSProperties = {
  position: 'relative',
  width: SESSION_HEADER_ACTION_SIZE_PX,
  height: SESSION_HEADER_ACTION_SIZE_PX,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  margin: 0,
  border: 0,
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
  appearance: 'none',
  WebkitAppearance: 'none',
};
const WEB_MENU_TRIGGER_RESTING_STYLE = { width: SESSION_HEADER_ACTION_SIZE_PX, height: SESSION_HEADER_ACTION_SIZE_PX };

/**
 * The header ⋯ on the web is a native `button` (its click opens the menu from the keyboard and the
 * pointer alike). It is drawn at the header action square; a finger reaches past it through the
 * shared hit-area frame, never through a larger button.
 */
function SessionHeaderMenuWebTrigger(props: Readonly<{
  label: string;
  onToggle: () => void;
  triggerRef: { current: View | null };
  children: React.ReactNode;
}>) {
  const [engaged, setEngaged] = React.useState(false);
  const hitArea = useHappierHitArea({
    restingStyle: () => WEB_MENU_TRIGGER_RESTING_STYLE,
    hitReach: useSessionHeaderActionHitReach(),
  });
  const webTriggerProps: WebActionMenuTriggerProps = {
    type: 'button',
    ref: (node) => { props.triggerRef.current = node as unknown as View; },
    'data-testid': 'session-header-action-menu-trigger',
    role: 'button',
    'aria-label': props.label,
    onClick: (event) => {
      if (!event) return;
      event.stopPropagation();
      props.onToggle();
    },
    style: WEB_MENU_TRIGGER_STYLE,
    // A raw button has no pressable state: it feeds pointer and keyboard engagement to the chrome ink.
    onMouseEnter: () => setEngaged(true),
    onMouseLeave: () => setEngaged(false),
    onFocus: (event) => setEngaged(event.currentTarget.matches(':focus-visible')),
    onBlur: () => setEngaged(false),
  };
  return React.createElement('button', webTriggerProps, hitArea.frame,
    <ChromeGlyphEmphasisContext.Provider value={engaged}>{props.children}</ChromeGlyphEmphasisContext.Provider>);
}

function areSessionActionMenuMetadataSemanticallyEqual(
  prev: Session,
  next: Session,
): boolean {
  if (prev === next) return true;
  return (
    buildSessionMetadataStabilitySignature(prev.metadata)
      === buildSessionMetadataStabilitySignature(next.metadata)
    && buildSessionMetadataStabilitySignature(readSessionOwnerMetadataView(prev))
      === buildSessionMetadataStabilitySignature(readSessionOwnerMetadataView(next))
  );
}

function didSessionHeaderActionMenuPropsChange(
  prev: SessionHeaderActionMenuProps,
  next: SessionHeaderActionMenuProps,
): boolean {
  if (prev.sessionId !== next.sessionId) return true;
  if (prev.commandsOnly !== next.commandsOnly) return true;
  if (prev.commandPalettePresentation !== next.commandPalettePresentation) return true;
  if (prev.onCommandPalettePresented !== next.onCommandPalettePresented) return true;
  if (prev.extraItems !== next.extraItems) return true;
  if (prev.onSelectExtraItem !== next.onSelectExtraItem) return true;
  if (prev.pluginUiProjection !== next.pluginUiProjection) return true;
  if (prev.pluginUiScopedLaunchFacts !== next.pluginUiScopedLaunchFacts) return true;
  if (prev.pluginUiScopeIsCurrent !== next.pluginUiScopeIsCurrent) return true;
  if (prev.actionAccountLifetime !== next.actionAccountLifetime) return true;
  if (prev.onOpenPluginSurface !== next.onOpenPluginSurface) return true;
  if (prev.pluginHeaderActions !== next.pluginHeaderActions) return true;
  if (prev.pluginHeaderActionPlacement !== next.pluginHeaderActionPlacement) return true;
  if (prev.companionHeaderActionPlacement !== next.companionHeaderActionPlacement) return true;
  if (prev.companionHeaderIntent !== next.companionHeaderIntent) return true;
  if (prev.collaborationHeader !== next.collaborationHeader) return true;
  if (prev.destinationsInMenu !== next.destinationsInMenu) return true;
  // The header's resolved props are cached, so this element changes only with the header's own facts.
  if (prev.beforeMenu !== next.beforeMenu) return true;
  if (prev.session.serverId !== next.session.serverId) return true;
  if (!areSessionActionMenuMetadataSemanticallyEqual(prev.session, next.session)) return true;
  if (prev.session.active !== next.session.active) return true;
  if (prev.session.owner !== next.session.owner) return true;
  if (prev.session.archivedAt !== next.session.archivedAt) return true;
  if (prev.session.access !== next.session.access) return true;
  return (prev.session.seq > 0) !== (next.session.seq > 0);
}

type SessionHeaderMenuRows = Readonly<{
  items: ReadonlyArray<DropdownMenuItem>;
  select: (actionId: string, selection?: DropdownMenuSelection) => void;
}>;

const NO_MENU_ROWS: ReadonlyArray<DropdownMenuItem> = [];

type SessionHeaderMenuRowsStore = Readonly<{
  get: () => SessionHeaderMenuRows | null;
  set: (rows: SessionHeaderMenuRows) => void;
  subscribe: (listener: () => void) => () => void;
}>;

function createSessionHeaderMenuRowsStore(): SessionHeaderMenuRowsStore {
  let rows: SessionHeaderMenuRows | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => rows,
    set: (next) => {
      if (rows && next.items === rows.items && next.select === rows.select) return;
      rows = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

/** The ⋯ menu: the only reader of the published rows, so a row change redraws the menu, not the header. */
function SessionHeaderMenuDropdown(props: Omit<React.ComponentProps<typeof DropdownMenu>, 'items' | 'onSelect'> & Readonly<{
  rows: SessionHeaderMenuRowsStore;
}>) {
  const { rows: store, ...menuProps } = props;
  const rows = React.useSyncExternalStore(store.subscribe, store.get, store.get);
  const items = props.open ? rows?.items ?? NO_MENU_ROWS : NO_MENU_ROWS;
  const categoryTitles = React.useMemo(() => resolveSessionHeaderMenuCategoryTitles(items), [items]);
  const onSelect = React.useCallback((actionId: string, selection?: DropdownMenuSelection) => {
    store.get()?.select(actionId, selection);
  }, [store]);
  return <DropdownMenu {...menuProps} items={items} categoryTitles={categoryTitles} onSelect={onSelect} />;
}

type SessionHeaderMenuRowsProps = SessionHeaderActionMenuProps & Readonly<{
  open: boolean;
  commandsActive: boolean;
  palettePresented: boolean;
  paletteModalId: string | null | undefined;
  setOpen: (open: boolean) => void;
  session: Session;
  sessionServerId: ReturnType<typeof resolveSessionTargetServerId>;
  companionAddress: ReturnType<typeof normalizeSessionAddress>;
  followEditor: ReturnType<typeof useAccountSessionFollowEditorHost>;
  showCompanionInOverflow: boolean;
  companionHeaderIntent: SessionCompanionHeaderIntent | null | undefined;
  applyCompanionHeaderIntent: () => Promise<void>;
  invokePluginHeaderAction: (menuActionId: string, anchor?: PopoverAnchor) => void;
  /** The open menu's rows and their selection, handed to the trigger's DropdownMenu. */
  publish: (rows: SessionHeaderMenuRows) => void;
}>;

/**
 * Everything only the menu's rows read: Action availability, handoff, approvals, Machine and daemon
 * facts. The presented Session's command surface also demands these operations; an approval a row
 * started outlives the menu, so the owner stays mounted after its first demand.
 */
function SessionHeaderActionMenuRows(props: SessionHeaderMenuRowsProps) {
  const { open, setOpen, session, sessionServerId, companionAddress, followEditor, showCompanionInOverflow,
    companionHeaderIntent, applyCompanionHeaderIntent, invokePluginHeaderAction } = props;
  const detailPresented = open || props.palettePresented;
  const actionsPresented = detailPresented || props.commandsActive;
  const refreshTranscript = useVisibleSessionTranscriptRefresh(props.sessionId, sessionServerId);
  const surfacePresence = useOptionalSessionSurfacePresenceSignal();
  const subscribeSurface = React.useCallback((listener: () => void) => surfacePresence?.subscribe(listener) ?? (() => {}), [surfacePresence]);
  const readSurfaceVisible = React.useCallback(() => surfacePresence?.get().visible === true, [surfacePresence]);
  const surfaceVisible = React.useSyncExternalStore(subscribeSurface, readSurfaceVisible, readSurfaceVisible);
  const observationScope = React.useMemo(() => ({
    sessionCloudTranscriptObservations: detailPresented ? [props.sessionId] : [],
  }), [detailPresented, props.sessionId]);
  const readCloudTranscriptObserved = React.useCallback((state: StorageState) => detailPresented
    && state.sessionCloudTranscriptObservations[props.sessionId]?.status === 'observed', [detailPresented, props.sessionId]);
  const cloudTranscriptObserved = useStorage(readCloudTranscriptObserved, observationScope);
  const showRefreshTranscript = surfaceVisible && cloudTranscriptObserved;
  const openExecutionRunDraft = useOpenExecutionRunLauncherDraft();
  const commandBridge = useCurrentUiContextCommandBridge();
  const presentationActiveSignal = useLayoutPresentationSignal();
  const sessionPresentationControllerRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    // Presentation only starts and stops this work: a subscription, so a show/hide renders nothing here.
    const start = (presentationActive: boolean): (() => void) | void => {
      const controller = new AbortController();
      sessionPresentationControllerRef.current = controller;
      const retirement = props.actionAccountLifetime?.onRetire(() => controller.abort());
      if (!presentationActive) controller.abort();
      return () => { controller.abort(); retirement?.dispose(); };
    };
    let current = presentationActiveSignal.get();
    let stop = start(current);
    const unsubscribe = presentationActiveSignal.subscribe(() => {
      if (presentationActiveSignal.get() === current) return;
      current = presentationActiveSignal.get();
      stop?.();
      stop = start(current);
    });
    return () => { unsubscribe(); stop?.(); };
  }, [props.actionAccountLifetime, props.sessionId, presentationActiveSignal]);
  const { theme } = useUnistyles();
  const findSurfaceRuntime = useFindSurfaceRuntime();
  const cockpitNavigation = useSessionCockpitSurfaceNavigation();
  const router = useRouter();
  const enabledAgentIds = useEnabledAgentIds();
  const settings = useSettingsValues(['actionsSettingsV1', 'experiments', 'featureToggles', 'backendEnabledByTargetKey']);
  const profileId = useProfile(profile => profile?.id ?? null);
  const actionDraftAccountScope = props.actionAccountLifetime?.isCurrent() === true
    ? props.actionAccountLifetime.scope
    : null;
  const sessionReplayEnabled = useSetting('sessionReplayEnabled');
  const voice = useSetting('voice');
  const hasGlobalVoiceAgentConversation = useHasGlobalVoiceAgentConversation();
  const sessionHandoffEnabled = useFeatureEnabled('sessions.handoff');
  // People is a rail destination; the header's ⋯ carries it (with its conversation attention) only
  // while the rail is not on screen. No named-viewer presence is read for a header entry any more.
  const collaborationAttentionLabel = useSessionPeopleAttentionLabel(
    props.destinationsInMenu === true ? props.collaborationHeader?.target ?? null : null,
  );
  const giveBotCopy = useOpenBotTemplate(session, sessionServerId ?? '', true);
  const deleteBotTemplate = useDeleteBotTemplate(session);
  const workspaceOpen = useWorkspaceOpenActions(buildScopedSessionRouteHref({
    sessionId: props.sessionId, serverId: sessionServerId ?? null,
  }));
  const navigateAfterDelete = useSessionActionNavigation({
    sessionId: props.sessionId, serverId: sessionServerId ?? null,
    onNavigate: React.useCallback(() => safeRouterBack({ router, fallbackHref: '/' }), [router]),
  });
  const writeClipboard = useClipboardWrite(sessionServerId ?? null, { enabled: actionsPresented });
  const followApproval = useActionApprovalContinuation({
    scopeKey: JSON.stringify([sessionServerId, props.sessionId, profileId]),
    serverId: sessionServerId ?? '', onExecuted: () => {},
  });
  const archivePending = useSessionArchivePending(companionAddress);
  // The one Computer opener; offline keeps the entry with its presence reason (calm-shell R2-2).
  const computerOpener = useOpenSessionComputerScreen({ sessionId: props.sessionId, serverId: sessionServerId ?? null });
  const openComputer = props.destinationsInMenu === true ? computerOpener : null;
  // The rail does not carry the simulator, so the ⋯ is its entry wherever the Session is open.
  const openSimulator = useOpenSessionSimulatorPreview({
    sessionId: props.sessionId, serverId: sessionServerId ?? null, active: open,
  });
  const executionRunsEnabled = useFeatureEnabled('execution.runs', sessionServerId
    ? { scopeKind: 'spawn', serverId: sessionServerId }
    : undefined);
  // Scoped to THIS Session's server, like the in-Session picker: the child is
  // created on that server, so an unrelated selected server must not decide
  // whether this conversation may continue with another Agent.
  const agentSwitchingEnabled = useFeatureEnabled('sessions.agentSwitching', {
    scopeKind: 'spawn',
    serverId: sessionServerId,
  });
  const currentUserId = typeof profileId === 'string' ? profileId : null;
  const reachableMachineId = useSessionReachableMachineTarget(props.sessionId, sessionServerId)?.machineId ?? null;
  const ownerMetadata = readSessionOwnerMetadataView(session);
  const declaredAgentId = resolveAgentIdFromSessionMetadata(ownerMetadata);
  const resumeAgentId = declaredAgentId
    ?? resolveAgentIdFromFlavor(ownerMetadata?.flavor ?? null);
  const { resumeCapabilityOptions } = useResumeCapabilityOptions({
    agentId: resumeAgentId,
    machineId: reachableMachineId,
    serverId: sessionServerId,
    settings,
    enabled: session.active !== true,
  });
  const organizationProjection = useSessionOrganizationProjection(sessionServerId ?? null);
  const organizationListViewState = React.useMemo(() => buildSessionOrganizationListViewState({
    serverId: sessionServerId ?? '',
    projection: organizationProjection,
  }), [organizationProjection, sessionServerId]);
  const attentionStanding = useSessionAttentionStandingInputs(
    organizationListViewState.attentionStandingOverridesBySessionKey,
  );
  const sessionAttentionStandingKey = typeof sessionServerId === 'string' && sessionServerId.trim()
    ? sessionTagKey(sessionServerId, props.sessionId)
    : null;
  const attentionStandingEnabled = attentionStanding.actionEnabled && sessionAttentionStandingKey != null;
  const isAttentionStandingSession = sessionAttentionStandingKey != null
    && resolveSessionAttentionStanding(attentionStanding.policy, sessionAttentionStandingKey);
  // Colour data is detail: read only while this menu is open (closed-popover rule).
  const sessionAppearancesSupported = useSessionAppearancesSupported(sessionServerId, { enabled: actionsPresented });
  const appearanceDataActive = detailPresented && sessionAppearancesSupported;
  const ownAppearanceColor = useSessionOwnAppearanceColor(sessionServerId, props.sessionId, { enabled: appearanceDataActive });
  const customAppearanceColors = useCustomSessionAppearanceColors(sessionServerId, { enabled: appearanceDataActive });
  const [customColorPickerLoading, setCustomColorPickerLoading] = React.useState(false);
  // Give a copy… drafts the template before its editor opens; the row shows that work instead of the menu vanishing.
  const [giveBotCopyPending, setGiveBotCopyPending] = React.useState(false);
  const isSessionConnected = getSessionStatus(session).isConnected;
  const isListPinned = organizationProjection?.pinsBySessionId[props.sessionId]?.listPinned === true;
  const isRailPinned = organizationProjection?.pinsBySessionId[props.sessionId]?.railPinned === true;
  const readSessionActionSnapshot = React.useCallback((state: Pick<StorageState, 'sessionListRowsByServerId'>) => (
    readCurrentSessionActionTargetSnapshot(state, props.sessionId, sessionServerId ?? null, session)
  ), [props.sessionId, sessionServerId, session]);
  const buildSessionActionTarget = React.useCallback((snapshot: ReturnType<typeof readSessionActionSnapshot>) => createSessionActionTarget({
    session: snapshot,
    ownerSession: session,
    serverId: sessionServerId ?? null,
    currentUserId,
    isConnected: isSessionConnected,
    attentionStandingEnabled,
    followEnabled: followEditor.enabled,
    attentionStanding: isAttentionStandingSession,
    resumeCapabilityOptions,
    isPinned: isListPinned,
    isRailPinned,
  }), [
    attentionStandingEnabled,
    currentUserId,
    followEditor.enabled,
    isAttentionStandingSession,
    isListPinned,
    isRailPinned,
    isSessionConnected,
    resumeCapabilityOptions,
    session,
    sessionServerId,
  ]);
  const sessionActionRowSubscriptionScope = React.useMemo<StorageSubscriptionScope>(() => {
    const keys = resolveSessionListHomeSubscriptionKeys(sessionServerId);
    const rowKeys = keys.length > 0 ? keys : EMPTY_STORAGE_SUBSCRIPTION_KEYS;
    // Closed-menu decision checks also read this session's loaded message records (for unread/read state).
    // Scoping both maps prevents wakes from other servers' rows and from unrelated sessions' messages.
    return detailPresented
      ? { sessionListRowsByServerId: rowKeys }
      : {
          sessionListRowsByServerId: rowKeys,
          sessionMessages: props.sessionId ? [props.sessionId] : EMPTY_STORAGE_SUBSCRIPTION_KEYS,
        };
  }, [detailPresented, props.sessionId, sessionServerId]);
  // Memoize the latest `{ snapshot, sessionMessages, target, decisions }` per builder identity so
  // unrelated same-server row updates (which keep this session's row & message references unchanged)
  // skip `createSessionActionTarget` + `JSON.stringify`, and render reuses the target built in-selector.
  const cachedSessionActionTarget = React.useMemo(() => {
    let lastSnapshot: ReturnType<typeof readSessionActionSnapshot> | undefined;
    let lastSessionMessages: StorageState['sessionMessages'][string] | undefined;
    let lastTarget: ReturnType<typeof createSessionActionTarget> | undefined;
    let lastDecisions: string | undefined;
    const getTarget = (
      snapshot: ReturnType<typeof readSessionActionSnapshot>,
      sessionMessages: StorageState['sessionMessages'][string] | undefined,
    ) => {
      if (
        lastTarget !== undefined
        && Object.is(lastSnapshot, snapshot)
        && Object.is(lastSessionMessages, sessionMessages)
      ) {
        return lastTarget;
      }
      lastSnapshot = snapshot;
      lastSessionMessages = sessionMessages;
      lastTarget = buildSessionActionTarget(snapshot);
      lastDecisions = undefined;
      return lastTarget;
    };
    const getDecisions = (
      snapshot: ReturnType<typeof readSessionActionSnapshot>,
      sessionMessages: StorageState['sessionMessages'][string] | undefined,
    ) => {
      if (
        lastDecisions !== undefined
        && Object.is(lastSnapshot, snapshot)
        && Object.is(lastSessionMessages, sessionMessages)
      ) {
        return lastDecisions;
      }
      const target = getTarget(snapshot, sessionMessages);
      lastDecisions = describeSessionActionTargetDecisions(target);
      return lastDecisions;
    };
    return { getTarget, getDecisions };
  }, [buildSessionActionTarget]);
  // Open, the executable target follows the live row. Closed, the header needs only which Actions the
  // row offers, so it subscribes to those decisions: a streamed row write (seq, activity, thinking) or
  // a text-only message revision commits nothing, while a read, access or lifecycle change does.
  const selectSessionActionState = React.useMemo(() => (state: StorageState) => (
    detailPresented
      ? readSessionActionSnapshot(state)
      : cachedSessionActionTarget.getDecisions(
          readSessionActionSnapshot(state),
          state.sessionMessages?.[props.sessionId],
        )
  ), [cachedSessionActionTarget, detailPresented, props.sessionId, readSessionActionSnapshot]);
  const sessionActionSelection = useStorage(selectSessionActionState, sessionActionRowSubscriptionScope);
  const sessionActionTarget = React.useMemo(() => {
    const state = storage.getState();
    const snapshot = detailPresented && typeof sessionActionSelection !== 'string'
      ? sessionActionSelection
      : readSessionActionSnapshot(state);
    return cachedSessionActionTarget.getTarget(snapshot, state.sessionMessages?.[props.sessionId]);
  }, [
    cachedSessionActionTarget,
    detailPresented,
    props.sessionId,
    readSessionActionSnapshot,
    sessionActionSelection,
  ]);
  const reminderMenu = useSessionReminderMenu();
  const reminderRecord = sessionAttentionStandingKey
    ? organizationListViewState.attentionStandingOverridesBySessionKey[sessionAttentionStandingKey] : undefined;
  const organizationActions = useMountedActionExecution(sessionServerId ?? null);
  const organizationEditors = useSessionOrganizationEditors({ target: sessionActionTarget,
    sourceLabel: getSessionName(session), projection: organizationProjection,
    listView: organizationListViewState, actions: organizationActions });
  const executor = React.useMemo(
    () => createDefaultActionExecutor({
      resolveServerIdForSessionId: () => sessionServerId,
      openSession: (childSessionId, options) => {
        router.push(buildScopedSessionRouteHref({
          sessionId: childSessionId,
          serverId: options?.serverId ?? sessionServerId,
          query: options?.query,
        }) as any);
      },
    }),
    [router, sessionServerId],
  );
  const { availability: handoffAvailability, run: runHandoff } = useSessionHandoffAction({
    sessionId: props.sessionId, session, serverId: sessionServerId, reachableMachineId,
    sessionHandoffFeatureEnabled: sessionHandoffEnabled, execute: executor.execute, placement: 'session_action_menu',
  });
  const teleportAvailability = React.useMemo(
    () => getVoiceAgentSessionTeleportAvailability({ voice, sessionId: props.sessionId }),
    [props.sessionId, voice],
  );
  const showTeleportAction = teleportAvailability.ok && hasGlobalVoiceAgentConversation;
  const externalSessionLink = readExternalSessionLink(ownerMetadata);
  const desiredExternalSessionFollowPolicy = useExternalSessionFollowPolicyIntent(sessionServerId ?? null, externalSessionLink);
  const externalSessionFollowPolicy = desiredExternalSessionFollowPolicy ?? readExternalSessionFollowPolicy(ownerMetadata);
  const daemonMergedProjection = useDaemonMergedProjectionInputs({
    sections: ['agentsById'],
    machineId: externalSessionLink?.machineId ?? reachableMachineId ?? ownerMetadata?.machineId ?? null,
    serverId: sessionServerId,
    enabled: externalSessionLink !== null || declaredAgentId !== null,
  });
  const currentAgentCapabilities = React.useMemo(() => (
    daemonMergedProjection.phase === 'ready'
      ? readCurrentProjectedAgentCapabilities({
        projection: daemonMergedProjection.inputs?.pluginProjectionV2,
        agentId: declaredAgentId,
      })
      : null
  ), [daemonMergedProjection.inputs?.pluginProjectionV2, daemonMergedProjection.phase, declaredAgentId]);
  const publishedRuntimeCapabilities = ownerMetadata?.agentRuntimeCapabilitiesV1;
  const runtimeDescriptor = ownerMetadata?.runtimeDescriptorV1;
  // A person the Session is shared with doesn't get the owner's facts; the shared ones name the Agent.
  const compactAgentId = declaredAgentId ?? readSessionPresentationAgentId(session);
  const compactAgentTitle = React.useMemo(() => (compactAgentId
    ? resolveAgentCatalogProjection(compactAgentId, { enabledAgentIds: [] }).title
    : t('status.unknown')), [compactAgentId]);
  const mayCompact = hasSessionAgentInputAccess(session);
  const compactAvailability = React.useMemo(() => readAgentSessionCompactionAvailability({
    agentId: compactAgentId,
    metadata: { agentRuntimeCapabilitiesV1: publishedRuntimeCapabilities, runtimeDescriptorV1: runtimeDescriptor },
    currentAgentCapabilities,
  }), [compactAgentId, publishedRuntimeCapabilities, runtimeDescriptor, currentAgentCapabilities]);
  const supportsExternalSessionBackgroundFollowForLink = React.useMemo(() => {
    if (!externalSessionLink || daemonMergedProjection.phase !== 'ready') {
      return false;
    }
    return supportsExternalSessionBackgroundFollow({
      providerId: externalSessionLink.agentId,
      source: externalSessionLink.source,
      projection: daemonMergedProjection.inputs?.pluginProjectionV2,
    });
  }, [daemonMergedProjection.inputs?.pluginProjectionV2, daemonMergedProjection.phase, externalSessionLink]);
  const accountToolCalls = useSetting('transcriptToolCalls');
  const followDefaults = useSessionFollowDefaultPreferences(sessionServerId);
  // How much of each turn this device's transcript shows (#996): the first row of the menu, one tap away.
  const transcriptDensityChoice = useTranscriptDensityChoice();
  // Rows mount on first open and stay: later opens list the Tasks at once, as the chip form would. Only a
  // folded header lists them; otherwise its facts line carries them as chips.
  const tasksFolded = React.useContext(SessionHeaderOptionalEntriesFoldedContext);
  const headerTaskLinks = useSessionHeaderTaskLinks();
  const taskLinks = tasksFolded ? headerTaskLinks : NO_SESSION_HEADER_TASK_LINKS;
  const actions = React.useMemo(() => {
    if (!actionsPresented) return NO_MENU_ROWS;
    const actionItems: DropdownMenuItem[] = listUiActionSpecsForPlacement('session_action_menu')
      .filter((spec) => isActionEnabledInState({ settings } as any, spec.id, { surface: 'ui', placement: 'session_action_menu' } as any))
      .filter((spec) => spec.id !== 'session.fork' || canForkConversation({
        session,
        replayEnabled: sessionReplayEnabled,
        agentSwitchingEnabled,
        currentAgentCapabilities,
      }) === true)
      .filter((spec) => spec.id !== 'session.compact' || mayCompact)
      // Grey only while the owner's Session has no computer to move from; anything else won't change here.
      .filter((spec) => spec.id !== 'session.handoff' || handoffAvailability.available
        || (handoffAvailability.reason === 'session_ineligible' && sessionActionTarget.canWriteOwnerMetadata))
      .map((spec) => {
        // Named after the Agent (D24: "Muse can't compact a session yet"); the capability owner decides.
        const compactDisabledReason = spec.id === 'session.compact' && compactAvailability.status !== 'supported'
          ? t(compactAvailability.status === 'unsupported' ? 'session.actionMenu.compactUnsupported' : 'session.actionMenu.compactChecking',
            { agent: compactAgentTitle })
          : undefined;
        const title = resolveActionTitle(spec.id, spec);
        return {
          id: spec.id,
          title,
          // A spec's description is written for agents; a menu row says only why it can't be used right now.
          subtitle: compactDisabledReason ?? (spec.id === 'session.handoff'
            && !handoffAvailability.available ? t('session.actionMenu.handoffUnavailable.noSource') : undefined),
          ...(compactDisabledReason ? { disabled: true, accessibilityLabel: `${title}. ${compactDisabledReason}` } : {}),
          ...(spec.id === 'session.handoff' && handoffAvailability.available !== true
            ? { disabled: true }
            : {}),
        };
      });

    const iconColor = theme.colors.chrome.header.foreground;
    const out: Array<Readonly<{ group: SessionHeaderMenuGroup; item: DropdownMenuItem }>> = [];
    const push = (group: SessionHeaderMenuGroup, item: DropdownMenuItem) => { out.push({ group, item }); };
    // How this transcript reads on this device sits directly under Show tool calls, in the same `display` group;
    // without that row (a Session whose display the viewer cannot change) it leads the group alone.
    let densityPushed = false;
    const pushDensity = () => {
      densityPushed = true;
      push('display', buildTranscriptDensityMenuItem({
        preference: transcriptDensityChoice.preference,
        autoDensity: transcriptDensityChoice.autoDensity,
        icon: <Icon name="list" size={16} color={iconColor} />,
      }));
    };
    for (const link of taskLinks) {
      push('open', { id: `${SESSION_HEADER_TASK_MENU_ID_PREFIX}${link.key}`, title: `${t('boards.kinds.task')} · ${link.title}`,
        icon: <Icon name="check-square" size={16} color={iconColor} /> });
    }
    push('open', { id: 'header.findChat', title: t('find.surface.chat'), icon: <Icon name="magnifying-glass" size={16} color={iconColor} /> });
    for (const item of workspaceOpen.presentationItems) push('open', item);
    if (openComputer) {
      push('open', { id: 'header.openComputer', title: t('computerUse.presentation.sourceComputer'),
        disabled: Boolean(openComputer.disabledReason), subtitle: openComputer.disabledReason ?? undefined,
        icon: <Icon name="desktop" size={16} color={iconColor} /> });
    }
    if (openSimulator) {
      push('open', { id: 'header.openSimulator', title: t('simulatorPreview.title'),
        icon: <Icon name="device-mobile" size={16} color={iconColor} /> });
    }

    if (props.collaborationHeader && props.destinationsInMenu === true) {
      push('open', createSessionPeopleMenuItem({
        iconColor: theme.colors.chrome.header.foreground,
        attentionColor: theme.colors.text.link,
        attentionLabel: collaborationAttentionLabel,
      }));
    }

    if (showRefreshTranscript) {
      push('open', {
        id: 'header.refreshTranscript',
        title: t('common.refresh'),
        icon: <Icon name="arrows-clockwise" size={16} color={iconColor} />,
      });
    }
    if (Array.isArray(props.extraItems) && props.extraItems.length > 0) {
      for (const item of props.extraItems) {
        // The open menu reads the live row; the exact-turn action exists only while a turn is in progress.
        if (item.id === EXACT_TURN_AUTOMATION_HEADER_ACTION_ID && !readExactActiveParentTurn(session)) continue;
        push(resolveSessionHeaderExtraItemGroup(item.id), item);
      }
    }

    if (showCompanionInOverflow && companionHeaderIntent) {
      push('open', {
        id: 'header.openCompanion',
        title: `${t('sessionBoard.companion.title')} · ${t('sessionBoard.companion.pane.itemCount', {
          count: companionHeaderIntent.itemCount,
        })}`,
        accessibilityLabel: resolveSessionCompanionHeaderAccessibilityLabel(companionHeaderIntent),
        checked: companionHeaderIntent.checked,
        icon: <Icon name="stack-simple" size={16} color={theme.colors.chrome.header.foreground} />,
      });
    }

    if (props.pluginHeaderActionPlacement === 'overflow') {
      for (const item of (props.pluginHeaderActions ?? []).map((action): DropdownMenuItem => ({
        id: action.menuActionId,
        title: action.title,
        icon: <Icon name={action.iconName} size={16} color={theme.colors.chrome.header.foreground} />,
        ...(action.enabled ? {} : { disabled: true }),
      }))) push('open', item);
    }

    for (const actionId of listVisibleSessionActionIds({
      target: sessionActionTarget,
      surface: 'sessionHeader',
      sessionAppearancesSupported,
      organizationEditors,
    })) {
      if (actionId === SESSION_ACTION_SET_APPEARANCE_COLOR_ID) {
        push(getSessionActionMetadata(actionId)?.group ?? 'session', buildSessionAppearanceColorMenuItem({
          menuId: SESSION_ACTION_SET_APPEARANCE_COLOR_ID,
          iconColor: theme.colors.chrome.header.foreground,
          base: createSessionActionDropdownItem({ actionId, iconColor: theme.colors.chrome.header.foreground }),
          current: ownAppearanceColor,
          customColors: customAppearanceColors,
          theme,
          customPickerLoading: customColorPickerLoading,
        }));
        continue;
      }
      const item = createSessionActionDropdownItem({
        actionId,
        target: sessionActionTarget,
        iconColor: theme.colors.chrome.header.foreground,
        accountToolCalls,
        followDefaults,
        archivePending,
      });
      if (item) push(getSessionActionMetadata(actionId)?.group ?? 'session', item);
      if (item && actionId === SESSION_ACTION_TOOL_CALLS_MENU_ID) pushDensity();
    }
    if (!densityPushed) pushDensity();
    const { reminderAction } = sessionActionTarget;
    if (reminderAction.canSchedule || (reminderRecord && reminderAction.canClear)) {
      const nowMs = Date.now();
      push('session', buildSessionReminderMenuItem(iconColor, reminderMenu.presets,
        resolveSessionReminderPresentation(reminderRecord, nowMs), nowMs, reminderAction.canSchedule));
    }

    if (props.collaborationHeader) {
      push('session', { id: 'header.share', title: t('common.share'),
        icon: <Icon name="share-network" size={16} color={iconColor} /> });
    }
    if (giveBotCopy) {
      push('session', { id: 'header.giveBotCopy', title: t('botTemplates.giveCopyEllipsis'),
        subtitle: t('botTemplates.giveCopyDescription'), keepMenuOpen: true,
        ...(giveBotCopyPending ? { loading: true, disabled: true } : {}),
        icon: <Icon name="copy" size={16} color={iconColor} /> });
    }
    if (deleteBotTemplate) {
      push('finish', { id: 'header.deleteBotTemplate', title: t('botTemplates.deleteTemplateEllipsis'), destructive: true,
        icon: <Icon name="trash" size={16} color={theme.colors.state.danger.foreground} /> });
    }

    // After the session's own rows: "This session" opens with its name, the rail choice and Talk (lab
    // `b-promote`); following rows come after them.
    if (externalSessionLink && (externalSessionFollowPolicy === 'background_follow' || supportsExternalSessionBackgroundFollowForLink)) {
      push('session', {
        id: 'session.externalSession.backgroundFollow',
        title: t('session.actionMenu.backgroundFollow'),
        icon: <Icon name="arrows-clockwise" size={16} color={iconColor} />,
        subtitle: externalSessionFollowPolicy === 'background_follow' ? t('common.enabled') : t('common.disabled'),
      });
    }

    if (followEditor.enabled && sessionServerId) {
      push('session', {
        id: SESSION_FOLLOW_IN_ANOTHER_SESSION_ACTION_ID,
        // The glyph the following Session's transcript shows for these inputs, distinct from Share.
        icon: <Icon name="arrow-elbow-down-right" size={16} color={iconColor} />,
        title: t('session.follow.sources.add'),
        subtitle: t('session.follow.sources.includeNextTurn'),
      });
    }

    if (sessionServerId) {
      if (getSessionStorageKind(session) === 'persisted') {
        push('open', { id: SESSION_EXPORT_MENU_ID, title: t('transcriptExport.session'),
          icon: <Icon name="file-arrow-down" size={16} color={iconColor} /> });
      }
      push('open', { id: SESSION_INFO_SESSION_LOG_ACTION_ID, title: resolveSessionActionTitle(getSessionActionMetadata(SESSION_INFO_SESSION_LOG_ACTION_ID)!),
        icon: <Icon name="file-text" size={16} color={iconColor} /> });
      if (reachableMachineId) push('open', { id: SESSION_INFO_MACHINE_ACTION_ID, title: resolveSessionActionTitle(getSessionActionMetadata(SESSION_INFO_MACHINE_ACTION_ID)!),
        icon: <Icon name="desktop" size={16} color={iconColor} /> });
    }
    if (props.actionAccountLifetime && sessionServerId) {
      push('work', { id: SESSION_INFO_SAME_SETUP_ACTION_ID, title: resolveSessionActionTitle(getSessionActionMetadata(SESSION_INFO_SAME_SETUP_ACTION_ID)!),
        icon: <Icon name="copy" size={16} color={iconColor} /> });
    }
    push('session', { id: 'header.reportIssue', title: resolveSessionActionTitle(getSessionActionMetadata('header.reportIssue')!),
      icon: <Icon name="bug" size={16} color={iconColor} /> });

    if (actionsPresented) push('session', createSessionCopyMenuItem({
      iconColor,
      information: buildSessionDebugInformationForSession(session),
    }));

    if (showTeleportAction) {
      push('open', {
        id: 'voice.teleport',
        title: t('voiceSurface.a11y.teleport'),
        subtitle: undefined,
        icon: <Icon name="microphone" size={16} color={iconColor} />,
      });
    }

    for (const item of actionItems) {
      const presentation = SESSION_HEADER_MENU_SPEC_PRESENTATION[item.id];
      push(presentation?.group ?? 'work', presentation
        ? { ...item, icon: <Icon name={presentation.icon} size={16} color={iconColor} /> }
        : item);
    }
    // Grouped by what each row does; destructive operations close the menu, after everything else.
    return composeSessionHeaderMenu(out);
  }, [
    open,
    actionsPresented,
    props.actionAccountLifetime,
    sessionAppearancesSupported,
    organizationEditors.tagsAvailable,
    organizationEditors.foldersAvailable,
    ownAppearanceColor,
    customAppearanceColors,
    customColorPickerLoading,
    theme,
    archivePending,
    collaborationAttentionLabel,
    props.destinationsInMenu,
    props.collaborationHeader,
    props.extraItems,
    showRefreshTranscript,
    openComputer,
    openSimulator,
    showCompanionInOverflow,
    companionHeaderIntent?.accessibility,
    companionHeaderIntent?.checked,
    companionHeaderIntent?.itemCount,
    agentSwitchingEnabled,
    currentAgentCapabilities,
    compactAvailability,
    compactAgentTitle,
    mayCompact,
    session,
    giveBotCopy,
    giveBotCopyPending,
    deleteBotTemplate,
    sessionReplayEnabled,
    settings,
    showTeleportAction,
    handoffAvailability,
    externalSessionLink,
    externalSessionFollowPolicy,
    supportsExternalSessionBackgroundFollowForLink,
    followEditor.enabled,
    sessionServerId,
    reachableMachineId,
    sessionActionTarget,
    reminderMenu.presets,
    reminderRecord,
    accountToolCalls,
    followDefaults,
    transcriptDensityChoice.preference,
    transcriptDensityChoice.autoDensity,
    workspaceOpen.presentationItems,
    props.pluginHeaderActionPlacement,
    props.pluginHeaderActions,
    taskLinks,
    theme.colors.chrome.header.foreground,
  ]);
  const handleActionError = (error: unknown) => showSessionHeaderActionError(error,
    props.commandsOnly ? getSessionName(session, sessionServerId) : undefined);
  const select = (actionId: string, selection?: DropdownMenuSelection) => {
    if (actionId === 'header.refreshTranscript' && showRefreshTranscript) {
      setOpen(false);
      return refreshTranscript().catch(handleActionError);
    }
    const densityPreference = readTranscriptDensityMenuSelection(actionId);
    if (densityPreference) {
      // A segment changes the transcript in place; the menu stays open to show it.
      transcriptDensityChoice.setPreference(densityPreference);
      return;
    }
    if (actionId === SESSION_ACTION_EDIT_TAGS_ID) {
      setOpen(false);
      return openSessionTagsEditor({ target: sessionActionTarget, sourceLabel: getSessionName(session), binding: organizationActions.binding });
    }
    if (actionId === SESSION_ACTION_MOVE_TO_FOLDER_ID) {
      setOpen(false);
      return organizationEditors.moveToFolder().catch(handleActionError);
    }
    if (actionId === SESSION_INFO_SAME_SETUP_ACTION_ID) {
      const lifetime = props.actionAccountLifetime;
      if (lifetime && sessionServerId) fireAndForget(openSessionAuthoringAction({
        sourceSession: { sessionId: props.sessionId, serverId: sessionServerId },
      }, lifetime), { tag: 'SessionHeaderActionMenu.sameSetup' });
      return;
    }
    if (actionId === SESSION_INFO_SESSION_LOG_ACTION_ID) {
      router.push(buildScopedSessionRouteHref({ sessionId: props.sessionId, serverId: sessionServerId, suffix: '/log' }) as never);
      return;
    }
    if (actionId === SESSION_EXPORT_MENU_ID && sessionServerId) {
      setOpen(false);
      const { sessionId } = props;
      fireAndForget(import('@/components/sessions/export/ExportSheet').then(({ showExportSheet }) => {
        showExportSheet({ sessionId, serverId: sessionServerId, initialScope: 'session' });
      }), { tag: 'SessionHeaderActionMenu.exportSession' });
      return;
    }
    if (actionId === SESSION_INFO_MACHINE_ACTION_ID) {
      if (reachableMachineId && sessionServerId) router.push(machinePageHref({ door: 'rail', target: { machineId: reachableMachineId, serverId: sessionServerId } }) as never);
      return;
    }
    if (workspaceOpen.select(actionId)) { setOpen(false); return; }
    if (isSessionReminderMenuItemId(actionId)) {
      setOpen(false);
      return reminderMenu.select(actionId, sessionActionTarget).catch(handleActionError);
    }
    if (actionId === SESSION_ACTION_SET_APPEARANCE_COLOR_ID || actionId.startsWith(`${SESSION_ACTION_SET_APPEARANCE_COLOR_ID}:`)) {
      // Custom color… keeps the menu open while the picker loads; the choice closes it when ready.
      return (async () => {
        const color = await resolveSessionAppearanceColorMenuChoice({
          menuId: SESSION_ACTION_SET_APPEARANCE_COLOR_ID,
          itemId: actionId,
          current: ownAppearanceColor,
          serverId: sessionServerId ?? null,
          onPickerLoading: setCustomColorPickerLoading,
          closeMenus: () => setOpen(false),
        });
        if (color === undefined) return;
        setOpen(false);
        await writeSessionOrganizationAppearance({
          scope: await requireSessionOrganizationMutationScope(sessionServerId ?? null),
          sessionId: props.sessionId,
          color,
        });
      })().catch(handleActionError);
    }
    if (actionId === 'header.giveBotCopy') {
      // The menu stays open with the row's spinner until the editor is ready (the Custom color… pattern).
      if (!giveBotCopy || giveBotCopyPending) return;
      setGiveBotCopyPending(true);
      fireAndForget(giveBotCopy().finally(() => {
        setGiveBotCopyPending(false);
        setOpen(false);
      }), { tag: 'SessionHeaderActionMenu.execute.giveBotCopy' });
      return;
    }
    setOpen(false);
    if (actionId === 'header.deleteBotTemplate') {
      void deleteBotTemplate?.();
      return;
    }
    if (actionId.startsWith(SESSION_HEADER_TASK_MENU_ID_PREFIX)) {
      // The Task's owning page, the same destination its chip opens.
      const link = taskLinks.find(candidate => `${SESSION_HEADER_TASK_MENU_ID_PREFIX}${candidate.key}` === actionId);
      if (link) navigateWithBlurOnWeb(() => router.push(link.href as never));
      return;
    }
    if (actionId === 'header.findChat') {
      // On a phone cockpit the transcript stays mounted behind other tabs: bring it forward first.
      cockpitNavigation?.switchSurface('chat');
      // The transcript registers once its tab is in front; it opens then.
      findSurfaceRuntime.open(`transcript:${sessionServerId ?? ''}:${props.sessionId}`, { whenRegistered: cockpitNavigation !== null });
      return;
    }
    if (actionId === 'header.openComputer') {
      openComputer?.open();
      return;
    }
    if (actionId === 'header.openSimulator') {
      openSimulator?.open();
      return;
    }
    if (actionId === 'header.openCompanion' && showCompanionInOverflow) {
      applyCompanionHeaderIntent();
      return;
    }
    if (props.onSelectExtraItem?.(actionId, selection?.anchor) === true) return;
    if (actionId === 'header.reportIssue') {
      fireAndForget((async () => {
        const serverId = sessionServerId ?? '';
        const accountId = await resolveBugReportAccountIdForServer(serverId);
        navigateWithBlurOnWeb(() => router.push({
          pathname: '/settings/report-issue',
          params: { sessionId: props.sessionId, serverId, accountId: accountId ?? '' },
        }));
      })(), { tag: 'SessionHeaderActionMenu.execute.reportIssue' });
      return;
    }
    if (isSessionCopyActionId(actionId)) {
      const currentSession = readCurrentSessionForOpenMenu(props.sessionId, session);
      fireAndForget(copySessionDebugInformationToClipboard(buildSessionDebugInformationForSession(currentSession), actionId, writeClipboard), {
        tag: 'SessionHeaderActionMenu.execute.copyInformation',
      });
      return;
    }
    if (actionId.startsWith(PLUGIN_SESSION_HEADER_ACTION_MENU_PREFIX)) {
      invokePluginHeaderAction(actionId, selection?.anchor);
      return;
    }
    if (actionId === 'session.externalSession.backgroundFollow') {
      const nextPolicy = externalSessionFollowPolicy === 'background_follow' ? 'attached_only' : 'background_follow';
      fireAndForget((async () => {
        const signal = sessionPresentationControllerRef.current?.signal;
        if (!externalSessionLink || !signal || signal.aborted) return;
        // One shared operation owner with the External Sessions settings
        // surface: it fences the settlement on the exact link identity and
        // the active Account lifetime, and applies the canonical local
        // projection catch-up on success.
        const outcome = await setExternalSessionFollowPolicy({
          sessionId: props.sessionId,
          serverId: sessionServerId ?? null,
          link: externalSessionLink,
          policy: nextPolicy,
          registerApproval: followApproval.requestApproval,
          signal,
        });
        if (outcome.kind === 'stale') return;
        if (outcome.kind !== 'applied') {
          // The daemon owns live follow eligibility, so a refusal here is a
          // real outcome the user asked for. Report it the same way the
          // External Sessions settings surface reports the same operation
          // instead of silently discarding the tap.
          await Modal.alert(
            t('common.error'),
            t(resolveExternalSessionFollowFailureMessageKey(outcome)),
          );
        }
      })(), { tag: 'SessionHeaderActionMenu.execute.externalSessionBackgroundFollow' });
      return;
    }
    if (actionId === SESSION_FOLLOW_IN_ANOTHER_SESSION_ACTION_ID) {
      if (!sessionServerId) return;
      openSessionFollowDestinationPicker({
        serverId: sessionServerId,
        sessionId: props.sessionId,
      }, followEditor.triggerRef);
      return;
    }
    if (actionId === 'voice.teleport') {
      fireAndForget(teleportVoiceAgentToSessionRoot({ sessionId: props.sessionId }), {
        tag: 'SessionHeaderActionMenu.execute.voiceTeleport',
      });
      return;
    }
    const manualReadState = resolveManualReadStateFromSessionActionId(actionId);
    const handledSessionActionIds: ReadonlySet<string> = new Set(listVisibleSessionActionIds({
      target: sessionActionTarget,
      surface: 'sessionHeader',
    }));
    const toolCallsChoice = readSessionToolCallsMenuChoice(actionId);
    if (toolCallsChoice && handledSessionActionIds.has(SESSION_ACTION_TOOL_CALLS_MENU_ID)) {
      return executeSessionAction({ actionId: SESSION_ACTION_TOOL_CALLS_MENU_ID, target: sessionActionTarget,
        input: { toolCalls: toolCallsChoice.toolCalls } }).catch(handleActionError);
    }
    if (manualReadState || handledSessionActionIds.has(actionId)) {
      const presentationSignal = sessionPresentationControllerRef.current?.signal;
      return (async () => {
        try {
          if (actionId === SESSION_ACTION_RENAME_ID) {
            const currentSessionTitle = readSessionDisplayTitleField(session).value ?? ownerMetadata?.name ?? '';
            const newName = await Modal.prompt(
              t('sessionInfo.renameSession'),
              undefined,
              {
                defaultValue: currentSessionTitle,
                placeholder: t('sessionInfo.renameSessionPlaceholder'),
                confirmText: t('common.save'),
                cancelText: t('common.cancel'),
              },
            );
            if (!newName?.trim()) return;
            await executeSessionAction({
              actionId: SESSION_ACTION_RENAME_ID,
              target: sessionActionTarget,
              input: { title: newName },
            });
            return;
          }
          if (actionId === SESSION_ACTION_DELETE_ID) {
            if (!await confirmSessionDelete({ target: sessionActionTarget })) return;
            const result = await executeSessionAction({ actionId, target: sessionActionTarget,
              context: { confirmed: true } });
            if (result !== false) navigateAfterDelete();
            return;
          }
          let alsoArchiveReports = false;
          if (actionId === SESSION_ACTION_ARCHIVE_ID) {
            const confirmation = await confirmSessionArchive({ leadSessionId: props.sessionId, serverId: sessionServerId ?? null });
            if (!confirmation.confirmed) return;
            alsoArchiveReports = confirmation.alsoArchiveReports;
          }
          await executeSessionAction({
            actionId: actionId as SessionActionId,
            target: sessionActionTarget,
            ...(actionId === SESSION_ACTION_ARCHIVE_ID ? { input: { alsoArchiveReports } } : {}),
            ...(actionId === 'ui.session.follow'
              ? { context: { operations: { openFollowEditor: followEditor.openEditor } } }
              : {}),
            ...(actionId === SESSION_ACTION_RESUME_ID
              ? {
                  context: {
                    operations: {
                      resumeSession: async (sessionId: string) => {
                        await emitSessionResumeRequest(sessionId, sessionServerId);
                      },
                    },
                  },
                }
              : {}),
          });
        } catch (error) {
          if (actionId === SESSION_ACTION_STOP_ID && error instanceof HappyError && tryShowSessionStopDaemonUnavailable(error, {
            onRetry: () => { void select(actionId); },
            shouldContinue: () => presentationSignal?.aborted === false && organizationActions.isCurrent(),
          })) return;
          handleActionError(error);
        }
      })();
    }
    if (actionId === 'session.fork') {
      // A launcher only. The header must not also run the old auto-strategy
      // path behind the modal: the user chooses Native, Replay or Configure
      // before any fork effect is issued.
      openSessionForkStrategyFlow({
        commandBridge,
        navigation: router,
        sessionId: props.sessionId,
        forkSupportSource: session,
        serverId: sessionServerId ?? null,
        machineId: reachableMachineId ?? ownerMetadata?.machineId ?? null,
        forkPoint: { type: 'latest' },
        settings: storage.getState().settings,
        replayEnabled: sessionReplayEnabled,
        currentAgentCapabilities,
        executionRunsEnabled: executionRunsEnabled === true,
        agentSwitchingEnabled,
        navigateToSession: (childSessionId, options) => {
          router.push(buildScopedSessionRouteHref({
            sessionId: childSessionId,
            serverId: options?.serverId ?? sessionServerId,
          }) as any);
        },
        navigateToNewSession: (route) => {
          navigateWithBlurOnWeb(() => router.push(route as any));
        },
      });
      return;
    }
    if (actionId === 'session.compact') {
      return (async () => {
        try {
          requireActionSuccess(await executor.execute('session.compact', { sessionId: props.sessionId }, {
            surface: 'ui', defaultSessionId: props.sessionId, serverId: sessionServerId ?? undefined,
          }), 'session.compact');
        } catch (error) { handleActionError(error); }
      })();
    }
    if (actionId === 'session.handoff') {
      if (!handoffAvailability.available) {
        return;
      }
      return (async () => {
        const res = await runHandoff();
        if (!res?.ok) return;
      })().catch(handleActionError);
    }
    const defaultBackend = resolveSessionActionDefaultBackend({
      session,
      enabledAgentIds,
    });
    const input = buildExecutionRunActionDraftInputForUi({
      actionId: actionId as ActionId,
      sessionId: props.sessionId,
      defaultBackendTarget: resolveSessionActionDefaultTarget(defaultBackend),
      defaultBackendId: defaultBackend?.defaultBackendId ?? null,
      instructions: '',
    });
    const actionDraftServerId = typeof sessionServerId === 'string' ? sessionServerId.trim() : '';
    if (
      !actionDraftServerId
      || !actionDraftAccountScope
      || props.actionAccountLifetime?.isCurrent() !== true
      || !areServerProfileIdentifiersEquivalent(actionDraftAccountScope.serverId, actionDraftServerId)
    ) return;
    openExecutionRunDraft({ scope: actionDraftAccountScope, sessionId: props.sessionId, actionId: actionId as ActionId, input });
  };
  const latestSelect = React.useRef(select);
  latestSelect.current = select;
  const stableSelect = React.useCallback((actionId: string, selection?: DropdownMenuSelection) => latestSelect.current(actionId, selection), []);
  const paletteCommands = React.useMemo(() => buildSessionMenuCommands({
    items: actions, select: stableSelect,
    ...(props.commandsOnly ? { keyPrefix: 'session.list.action:' as const } : {}),
  }), [actions, stableSelect, props.commandsOnly]);
  useCurrentUiContextLocalCommands(paletteCommands, { contextKey: companionAddress ? sessionAddressKey(companionAddress) : undefined, foregroundModalId: props.paletteModalId });
  const { publish } = props;
  const openedMenuSelect = React.useRef(select);
  const selectMenuItem = React.useCallback((actionId: string, selection?: DropdownMenuSelection) => openedMenuSelect.current(actionId, selection), []);
  // DropdownMenu closes before dispatching selection. Keep the published rows and their selection on the same Session facts.
  React.useLayoutEffect(() => {
    if (!open) return;
    openedMenuSelect.current = select;
    publish({ items: actions, select: selectMenuItem });
  }, [actions, open, publish, select, selectMenuItem]);
  return null;
}

// Only command demand follows presentation. The trigger and its anchor stay still.
function SessionHeaderActionMenuDemand(props: Omit<SessionHeaderMenuRowsProps, 'commandsActive'> & Readonly<{
  hasCommandConsumer: boolean;
  rowsRequested: boolean;
}>) {
  const { hasCommandConsumer, rowsRequested, ...rows } = props;
  const presented = useLayoutPresentationActive();
  const commandsActive = hasCommandConsumer && presented;
  return commandsActive || rowsRequested ? <SessionHeaderActionMenuRows {...rows} commandsActive={commandsActive} /> : null;
}

function SessionHeaderActionMenuInner(props: SessionHeaderActionMenuProps) {
  const [open, setOpen] = React.useState(false);
  const [localPalettePresented, setPalettePresented] = React.useState(false);
  const [localPaletteModalId, setPaletteModalId] = React.useState<string | null | undefined>(undefined);
  const palettePresented = props.commandPalettePresentation?.presented ?? localPalettePresented;
  const paletteModalId = props.commandPalettePresentation ? props.commandPalettePresentation.modalId : localPaletteModalId;
  // Controls without a current-context command consumer still defer rows until the menu first opens.
  const [rowsMounted, setRowsMounted] = React.useState(false);
  const [rowsStore] = React.useState(createSessionHeaderMenuRowsStore);
  const currentUiContextReader = useOptionalCurrentUiContextReader();
  // The mounted Session owns both menu rows and command availability. A command consumer
  // must not need to open another surface before it can discover or invoke an operation.
  const handleOpenChange = React.useCallback((next: boolean) => {
    if (next) setRowsMounted(true);
    setOpen(next);
  }, []);
  const setCommandPalettePresented = React.useCallback((presented: boolean, modalId?: string | null) => {
    props.onCommandPalettePresented?.(presented, modalId);
    setPaletteModalId(presented ? modalId : undefined);
    if (presented) setRowsMounted(true);
    setPalettePresented(presented);
  }, [props.onCommandPalettePresented]);
  const session = React.useMemo(
    () => open || palettePresented ? readCurrentSessionForOpenMenu(props.sessionId, props.session) : props.session,
    [open, palettePresented, props.session, props.sessionId],
  );
  const preferredSessionServerId = usePreferredServerIdForSession({
    serverId: session.serverId ?? null,
    sessionId: props.sessionId,
  });
  const sessionServerId = React.useMemo(
    () => resolveSessionTargetServerId(props.sessionId, preferredSessionServerId ?? session.serverId ?? null),
    [preferredSessionServerId, session.serverId, props.sessionId],
  );
  const companionAddress = React.useMemo(
    () => normalizeSessionAddress(sessionServerId, props.sessionId),
    [props.sessionId, sessionServerId],
  );
  useCurrentUiContextLocalCommands([{ key: props.commandsOnly ? 'session.list.menu.open' : 'session.menu.open', title: t('session.actionMenu.openA11y'),
    setCommandPalettePresented,
    invoke: () => handleOpenChange(true) }], { contextKey: companionAddress ? sessionAddressKey(companionAddress) : undefined, foregroundModalId: paletteModalId });
  const companionRevealPort = useSessionCompanionRevealPort(companionAddress);
  const openCompanionFullSurface = React.useCallback(() => {
    companionRevealPort?.openFullSurface();
  }, [companionRevealPort]);
  const companion = useSessionCompanionController({
    sessionId: props.sessionId,
    serverId: sessionServerId,
    openFullSurface: openCompanionFullSurface,
  });
  const showCompanionInOverflow = props.companionHeaderActionPlacement === 'overflow'
    && companionRevealPort !== null
    && companion.availability === 'ready'
    && props.companionHeaderIntent !== null
    && props.companionHeaderIntent !== undefined;
  const showCompanionDirect = props.companionHeaderActionPlacement === 'direct'
    && companionRevealPort !== null
    && companion.availability === 'ready'
    && props.companionHeaderIntent !== null
    && props.companionHeaderIntent !== undefined;
  const companionHeaderIntent = props.companionHeaderIntent;
  const applyCompanionHeaderIntent = React.useCallback(async () => {
    if (!companionHeaderIntent) return;
    switch (companionHeaderIntent.operation) {
      case 'hide':
        await applySessionCompanionHumanIntent({ address: companionAddress, intent: { kind: 'companion.hide' } });
        return;
      case 'expand':
        await applySessionCompanionHumanIntent({ address: companionAddress, intent: { kind: 'companion.collapse.set', collapsed: false } });
        return;
      case 'show':
      case 'show_and_open_full':
        {
          const mutation: { outcome: SessionCompanionMutationOutcome | null } = { outcome: null };
          const admitted = await applySessionCompanionHumanIntent({
            address: companionAddress,
            intent: { kind: 'companion.show' },
            onCompanionMutation: outcome => { mutation.outcome = outcome; },
          });
          if (admitted && mutation.outcome) {
            if (companionHeaderIntent.operation === 'show') companionRevealPort?.revealAfterMutation(mutation.outcome);
            else companionRevealPort?.openFullSurface();
          }
        }
        return;
      case 'open_full':
        companionRevealPort?.openFullSurface();
        return;
    }
  }, [companionAddress, companionHeaderIntent, companionRevealPort]);
  // The Follow editor opens under the header chip (lab P2-A), or under ⋯ where no chip is drawn.
  const menuAnchorRef = React.useRef<View>(null);
  const followChipAnchorRef = React.useRef<View>(null);
  const followAnchorRef = React.useMemo(() => ({
    get current() { return followChipAnchorRef.current ?? menuAnchorRef.current; },
  }) as React.RefObject<View | null>, []);
  const followEditor = useAccountSessionFollowEditorHost({ serverId: sessionServerId ?? null, sessionId: props.sessionId, anchorRef: followAnchorRef });
  // A tight header (the band's measured compact fit: a narrow pane, a session column beside the editor) folds
  // Follow into ⋯, where its row stays and the editor anchors, so the title keeps its room. A phone keeps the icon.
  const headerCompact = useDetailsTabHeaderActionsCompact();
  const followChipCompact = !useIsTablet();
  const invokePluginHeaderAction = React.useCallback((menuActionId: string, anchor?: PopoverAnchor) => {
    // Both responsive controls re-resolve the selected descriptor against the
    // current projection through this one callback. The descriptor list never
    // gains execution authority merely by being rendered directly.
    fireAndForget((async () => {
      const outcome = await dispatchPluginSessionHeaderAction({
        projection: props.pluginUiProjection,
        menuActionId,
        anchor,
        scopedLaunchFacts: props.pluginUiScopedLaunchFacts,
        scopeIsCurrent: props.pluginUiScopeIsCurrent,
        sessionId: props.sessionId,
        openSurface: props.onOpenPluginSurface,
        ...(currentUiContextReader
          ? { readCurrentUiContext: currentUiContextReader.readCurrentUiContext }
          : {}),
      });
      if (outcome && !outcome.ok) {
        alertPluginActionFailure(outcome);
      }
    })(), { tag: 'SessionHeaderActionMenu.execute.pluginHeaderAction' });
  }, [
    props.onOpenPluginSurface,
    props.pluginUiScopedLaunchFacts,
    props.pluginUiScopeIsCurrent,
    props.pluginUiProjection,
    props.sessionId,
    currentUiContextReader,
  ]);
  const directPluginHeaderActions = props.pluginHeaderActionPlacement === 'direct'
    ? props.pluginHeaderActions ?? []
    : [];

  const commandRows = (
    <SessionHeaderActionMenuDemand {...props} open={open}
      hasCommandConsumer={currentUiContextReader !== null} rowsRequested={rowsMounted || palettePresented}
      palettePresented={palettePresented} paletteModalId={paletteModalId} setOpen={setOpen}
      session={session} sessionServerId={sessionServerId} companionAddress={companionAddress}
      followEditor={followEditor} showCompanionInOverflow={showCompanionInOverflow}
      companionHeaderIntent={companionHeaderIntent} applyCompanionHeaderIntent={applyCompanionHeaderIntent}
      invokePluginHeaderAction={invokePluginHeaderAction} publish={rowsStore.set} />
  );
  if (props.commandsOnly) return <>{followEditor.editor}{commandRows}</>;

  return (
    <>
      {showCompanionDirect && companionHeaderIntent ? (
        <SessionCompanionHeaderButton
          intent={companionHeaderIntent}
          onPress={applyCompanionHeaderIntent}
        />
      ) : null}
      {directPluginHeaderActions.map((action) => (
        <SessionHeaderActionButton
          key={action.menuActionId}
          onPress={(event) => {
            if (action.enabled) {
              invokePluginHeaderAction(action.menuActionId, resolvePressTriggerAnchor(event));
            }
          }}
          disabled={!action.enabled}
          testID={`session-header-plugin-action-${action.menuActionId}`}
          accessibilityLabel={action.title}
        >
          <SessionHeaderGlyph name={action.iconName} />
        </SessionHeaderActionButton>
      ))}
      {followEditor.enabled && sessionServerId && !headerCompact ? (
        <SessionFollowHeaderChip
          sessionId={props.sessionId}
          serverId={sessionServerId}
          compact={followChipCompact}
          anchorRef={followChipAnchorRef}
          open={followEditor.open}
          onPress={() => followEditor.openEditor({ address: { serverId: sessionServerId, sessionId: props.sessionId }, archived: session.archivedAt != null })}
        />
      ) : null}
      {followEditor.editor}
      {props.beforeMenu ?? null}
      {commandRows}
    <View ref={menuAnchorRef} collapsable={false}>
    <SessionHeaderMenuDropdown
      rows={rowsStore}
      open={open}
      onOpenChange={handleOpenChange}
      showCategoryTitles
      // On a phone the menu is the anchored panel under its ⋯ (owner R2), named by the session it acts on.
      trigger={({ toggle }) => {
        const label = t('session.actionMenu.openA11y');
        const icon = <SessionHeaderGlyph name="dots-three" />;

        if (Platform.OS === 'web') {
          return (
            <SessionHeaderMenuWebTrigger
              label={label}
              onToggle={toggle}
              triggerRef={followEditor.triggerRef}
            >
              {icon}
            </SessionHeaderMenuWebTrigger>
          );
        }

        return (
          <SessionHeaderActionButton
            controlRef={(node) => { followEditor.triggerRef.current = node as unknown as View | null; }}
            onPress={toggle}
            testID="session-header-action-menu-trigger"
            accessibilityLabel={label}
          >
            {icon}
          </SessionHeaderActionButton>
        );
      }}
      placement="bottom"
      variant="slim"
      rowKind="selectableRow"
      search={false}
      matchTriggerWidth={false}
      maxWidthCap={320}
    />
    </View>
    </>
  );
}

export const SessionHeaderActionMenu = React.memo(
  SessionHeaderActionMenuInner,
  (prev, next) => !didSessionHeaderActionMenuPropsChange(prev, next),
);
