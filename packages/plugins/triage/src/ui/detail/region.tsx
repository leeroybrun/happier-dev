import * as React from 'react';
import { ActionFailureDetails } from '../ActionFailureDetails.js';
import { isPluginError, readPluginErrorRequestIdV1, type PluginError } from '@happier-dev/plugin-sdk';
import { PendingApprovalLine } from '../../sessions/pullRequestGlance/PendingApprovalLine.js';
import { PullRequestFailureDetails } from '../../sessions/pullRequestGlance/PullRequestReadFailure.js';

import { presentRetiredTriageSourceConnection, presentTriageSourceConnectionFailure } from '../configuration/sourceConnectionFailure.js';
import { deriveTriageDetailMountInstanceKey } from './mountKey.js';
import {
  Action,
  AutomationsSection,
  Banner,
  Button,
  DetailsPaneFooter,
  HAPPIER_PAGE_METRICS,
  EmptyState,
  ErrorState,
  Form,
  HappierBreadcrumb,
  Heading,
  Icon,
  IconButton,
  Popover,
  Row,
  ScrollArea,
  Stack,
  Status,
  SurfaceState,
  TargetedSurface,
  Text,
  useSessionStates,
  usePluginHostApi,
  usePluginUiFocusTarget,
  usePluginTranslation,
  useSurfaceContext,
  useDetailPageLead,
  WorkflowRunsForSubject,
  type ComposerRefV1,
  type CollectionDetailHeader,
  type PluginTranslate,
} from '@happier-dev/plugin-ui';
import type {
  TriageConfiguredSourceInstanceV1,
  TriageDetailSurfaceInputV1,
  TriageLinkedSessionProjectionV1,
  TriageSourceWorkflowSubjectV1,
  TriageSourceEntrySnapshotV1,
  TriageSourceFailureV1,
} from '@happier-dev/triage-protocol/v1';
import { isInternalTaskReferenceV1, isTriageSourceConnectedAccountInstanceV1 } from '@happier-dev/triage-protocol/v1';
import { readInternalTaskDetailDataV1 } from '../../internalTasks/detailData.js';
import { readTriageTaskClaimReleaseV1 } from '../../internalTasks/claimRelease.js';
import { projectTriageEntrySessionLinkDisplay } from '../../sessions/entrySessionLinks.js';
import { selectTriageSendRecipientV1 } from '../../sessions/entryStartChoices.js';
import { readTriageComparisonSource } from './readComparison.js';
import type { PluginUiActionControlController, OpenAutomationEventRequest, PluginUiTargetedContributionOperationV1 } from '@happier-dev/plugin-sdk/ui';
import { TRIAGE_RUN_CONFIGURED_ACTION_LOCAL_ID_V1 } from '../../actions/configuredActionRunProtocol.js';
import { TRIAGE_READ_SOURCE_SESSION_LINKS_ACTION_LOCAL_ID_V1, TriageReadSourceSessionLinksResultV1Schema, normalizeTriageSourceSessionLinksCoverageV1 } from '../../actions/sessionLinksProtocol.js';
import { applyTriageActionLaunchModeV1, readTriageActionTitleKeyV1, type TriageActionV1 } from '../../settings/actions.js';
import { createReviewCommentLinkedIssueIdV1 } from '@happier-dev/plugin-sdk/reviews';
import { renderSessionInputContextPromptV1 } from '@happier-dev/plugin-sdk/sessions';
import {
  TriageEvidenceDisclosureProvider,
  TriageActivityAgentProvider,
  TriagePostMutationCompletionProvider,
  TriageDetailPanelNavigationProvider,
  TriageStoryLoadingLines,
  type TriageDetailPanelNavigationV1,
  type TriageSourcePanelActionsV1,
  type TriageDetailPrimaryWriteV1,
  type TriageDetailStatusOfferV1,
} from '@happier-dev/triage-sources/ui';

import {
  type TriageListLaneV1,
  type TriageListRowV1,
} from '../../projection/listWindow.js';
import { buildTriageEntryAttachmentPresentation } from '../../composer/mutationPlan.js';
import { buildTriageEntryDetailLaunchInput } from '../../composer/entryDetailLaunchInput.js';
import { projectTriageDispatchContext } from '../../composer/resolveForDispatch.js';
import { useTriageTierBEvidenceInsertion } from '../../composer/tierBEvidenceInsertion.js';
import type { TriageMountedActionsV1 } from '../actions/useTriageActions.js';
import {
  readTriagePinActionLabelV1,
  readTriageRowMarkV1,
  type TriageRowPinHandlersV1,
} from '../list/rows.js';
import type { TriageListDisplayRowV1 } from '../marks/pinnedRows.js';
import {
  TriageEntryActionControls,
  readTriageActionIntentV1,
  resolveTriageReviewPreparationV1,
  type TriageEntryActionRequestV1,
  type TriageEntryActionControlsPropsV1,
  type TriageReviewPreparationV1,
} from '../header/entryActionControls.js';
import { describeTriageEntrySessionPhaseV1, readTriageEntrySessionNoticeSessionV1, type TriageEntrySessionNoticeV1 } from '../header/sessionStartOutcome.js';
import {
  useTriageEntrySessionStart,
  type TriageEntrySessionStartRequestV1,
} from '../header/useEntrySessionStart.js';
import { projectTriageNewSessionFailureV1, type TriageNewSessionFailureV1 } from '../header/newSessionSeedCommand.js';
import { TriagePullRequestReviewChooser } from '../header/PullRequestReviewChooser.js';
import type { TriageActionTargetV1 } from '../state/actionTarget.js';
import { readTriageSelectedObservationV1 } from '../window/selectedObservation.js';
import { presentInternalTaskReadFailure } from '../../internalTasks/readFailure.js';
import { projectTriageDetailHeaderV1, readTriageDetailReadingLineV1, readTriageDetailLeadV1, readTriageDetailContextSegmentsV1, type TriageDetailHeaderV1 } from './header.js';
import { TriageDetailHeaderFacts } from './headerFacts.js';
import {
  readTriageSourceDetailContributionV1,
  readTriageSourceDescriptorV1,
  readTriageSourcePrepareReviewWorkspaceOperationV1,
  readTriageSourceGetOperationV1,
} from './sourceSurface.js';
import { useTriageEntryDetail } from './useTriageEntryDetail.js';
import { TriageLinkedSessions, TriageLinkedSessionsAttention } from './linkedSessions.js';
import { TriageDetailWholeBody, TriageSessionPanel } from './sessionPanel.js';
import { TriageDetailPageLeadProvider, TriageDetailPanelMount, TriageDetailTabbedBody, type TriageDetailActionsNavigationV1, type TriageDetailSourceMountV1, type TriageDetailTabSelectionV1 } from './body.js';
import { TriageAgentStep, TriagePermissionCard, type TriageAgentEntryV1 } from './storyRail.js';
import { describeTriageAgentStatusV1 } from './agentState.js';
import { readTriageActivityNextV1, readTriageActivitySessionEventsV1, TriageActivityNext } from './activityAgent.js';
import { readTriageSessionTitle } from './sessionTitle.js';
import { TriageFixPullRequests } from './fixPullRequests.js';
import { useTriageDetailFixPullRequest } from './useTriageDetailFixPullRequest.js';
import { planTriageDetailTabsV1 } from './tabs.js';
import { projectPullRequestStatusFactsV1 } from '../../sessions/pullRequestGlance/glanceModel.js';
import { TRIAGE_DETAIL_ACTIONS_PANEL_V1, describeTriageSourceFailureV1, formatTriageTimestampV1 } from '@happier-dev/triage-protocol/v1';
import { TriageEditTaskScope, type TriageEditTaskPlacementV1 } from './taskFields.js';
import { TriageTaskStory } from './taskStory.js';
import { TriageTaskOrigin } from './taskOrigin.js';
import { readTriageTaskShareRefV1 } from './taskProperties.js';
import { useHostTaskShareSheet } from '@happier-dev/plugin-ui/hostApi';
import { TriageSourceMark } from '../list/sourceMark.js';
import type { TriageListWindowErrorV1 } from '../../projection/listWindowStore.js';

/**
 * The mounted detail region: the aggregate's common header, and beneath it the
 * source's own detail body.
 *
 * This is the piece that turned a list into a product. Every part of it already
 * existed — the selection reducer, the strict input builder, the six packaged
 * source detail renderers — and nothing mounted them, so a reader could see
 * rows and open none of them.
 *
 * The split is exactly `core/SURFACE.md` §2.2's. The header owns title, source
 * and kind, scope, state, the observing connection, attention and the bounded
 * Session relationship; the source body owns provider-native facts and its own
 * tabs. Neither renders the other's, and this file mounts the source through the
 * shared `TargetedSurface` — it holds no renderer, artifact, catalog or mount
 * lifecycle of its own, because the physical host owns all four.
 *
 * `core/SURFACE.md` §2.3 governs what a refusal is allowed to say: a renderer
 * the host could not mount is named as an unavailable renderer beside the facts
 * the aggregate already holds. It is never reported as a source read failure, a
 * loading state or an empty detail.
 */

export type TriageDetailRegionProps = Readonly<{
  /** Opening and subsequent exact reads belong to the shell's one read owner. */
  exactRead?: import('./postMutationReobservation.js').TriageExactEntryReadV1 | null;
  exactReadFailure?: Readonly<{ failure?: PluginError }>;
  manageSources?: () => void;
  sourceBinding?: Readonly<{ sourceInstanceId: string; configurationRowId: string }>;
  /** The mounted Account's configured instance for this exact selection. */
  admittedInstance?: TriageConfiguredSourceInstanceV1;
  availabilityFailure?: TriageSourceFailureV1;
  sourcePanelActions?: TriageSourcePanelActionsV1;
  tabSelection: TriageDetailTabSelectionV1;
  sessionSelection: Readonly<{
    value: string | null;
    onChange(sessionId: string): void;
    onAvailableSessionsChange(sessions: readonly TriageLinkedSessionProjectionV1[], loadMore: (() => void) | null): void;
    onLoadMore(): void;
  }>;
  headerHosted?: boolean;
  /**
   * The detail is the page (a phone): the Collection hands the detail's one primary a pinned footer through the
   * shared `DetailsPaneFooter`, so the entry's actions end the column instead of scrolling with the header.
   */
  pushed?: boolean;
  row: TriageListRowV1;
  /** The selection remains, but its row is no longer in the current window. */
  lastKnown?: boolean;
  /** Reobserves the shell-owned selected snapshot used by both identity and body. */
  completePostMutation(): Promise<void>;
  /** Bumped once per press of the page's refresh; the open entry's Activity re-reads its source on each bump. */
  refreshGeneration?: number;
  onFixPullRequestsRetryChange?: (retry: (() => void) | null) => void;
  onRetryFixPullRequests?: () => void;
  lanes: readonly TriageListLaneV1[];
  /**
   * The device projection's rows: where the linked fix PR's observation is
   * found, and the pull requests a reader can link (r0.42).
   */
  rows: readonly TriageListRowV1[];
  /** The device projection is still reading `rows` (its first read or a refresh): more may arrive. */
  rowsLoading?: boolean;
  /** The configured connection's display label, when the aggregate knows one. */
  connectionLabel: string | null;
  /**
   * The one aggregate action target, resolved by the shell.
   *
   * It arrives as a prop rather than being derived from `row` because the ONE
   * target reader reads the reducer's `selection` (`ui/state/actionTarget.ts`),
   * and only the shell holds it: a row carries no `sectionId`, and rebuilding a
   * target from the row here would be a second target reader that could act on a
   * different entry than the surface's published context claims.
   */
  target: TriageActionTargetV1;
  /**
   * The CONFIGURED action catalog, read once by the shell.
   *
   * It arrives as a prop for the same reason `target` does: one mount, one
   * read. A hook here would give the detail region its own copy of durable
   * Account configuration, so the editor and the pressed controls could show
   * different sets of the same actions between two settled writes.
   */
  actions: TriageMountedActionsV1;
  /**
   * The Composer this detail was opened FROM, or `null` for an app-origin open.
   *
   * It is the exact address the shell retained from its own closed launch input
   * and never a lookup: `core/COMPOSER.md` §2.1 makes the originating draft a
   * fact of the open, not of whichever Composer happens to be mounted. It stops
   * here — the mounted source is handed a disclosure callback, never this value
   * — because a source that held the address would become a second Composer
   * writer with its own read, token and revision rules.
   */
  originComposer: ComposerRefV1 | null;
  /** The already-projected row and the sole mounted mark handlers. */
  pin: TriageDetailPinActionV1;
  /** Opens the list page's one actions editor on an action; a detail outside that page offers no "Edit action…". */
  onEditAction?: (actionId: string) => void;
  /** Clears the selection; the stacked composition returns to the list. */
  onClose?: (() => void) | undefined;
}>;

/**
 * The entry's context as one quiet line: where it lives, where it stands and which connection is reading it —
 * the row's own context, said once under the title rather than again as a label/value form. What the entry IS
 * is its glyph's job (shared with its row), so the kind is not said again in words.
 */
export { readTriageDetailContextLineV1 } from './header.js';

/** The header and the entry actions scroll as one block above the source body, never over it. */
/** The Collection's hosted title, drawn where the story leads with it (a pushed detail); nothing elsewhere. */
function TriageDetailPageTitle(): React.ReactElement {
  return <>{useDetailPageLead()}</>;
}

const DETAIL_HEADER_SCROLL_STYLE_V1 = Object.freeze({ flexGrow: 0, flexShrink: 1, maxHeight: '45%' as const });
/** The pinned footer a pushed detail ends its column with: the entry's action controls. */
export const TRIAGE_DETAIL_FOOTER_TEST_ID_V1 = 'triage-detail-footer';
/** The open task (the task editor, or the source's own changes), shown in place of the entry's story. */
export const TRIAGE_DETAIL_TASK_EDITOR_TEST_ID_V1 = 'triage-detail-task-editor';
/** The story while a task holds its place: still mounted, so its tab, scroll and source state come back on Cancel. */
const DETAIL_PARKED_STYLE_V1 = Object.freeze({ display: 'none' as const });
/** The entry's reason leading the inline identity's facts line, when it adds information. */
export const TRIAGE_DETAIL_REASON_TEST_ID_V1 = 'triage-detail-reason';
const DETAIL_FILL_STYLE_V1 = Object.freeze({ flex: 1, minWidth: 0, minHeight: 0 });
const DETAIL_TITLE_STYLE_V1 = Object.freeze({ flex: 1, minWidth: 0 });

const EMPTY_SESSIONS: readonly TriageLinkedSessionProjectionV1[] = Object.freeze([]);

export type TriageDetailHeaderViewProps = Readonly<{
  /** The Collection's host band already renders identity, actions and Close. */
  headerHosted?: boolean;
  header: TriageDetailHeaderV1;
  /** Retires linked-Session press state when the selected entry/connection changes. */
  instanceKey?: string;
  /** Clears the selection; the stacked composition returns to the list. */
  onClose?: (() => void) | undefined;
  /**
   * These facts are the last ones the aggregate held for this entry, not
   * current ones.
   *
   * It is set exactly when the window no longer lists the selected entry
   * (`ui/shell/lastKnownRow.ts`). Every fact below is then still the entry's
   * own — which is the whole point, because the alternative was a cause with no
   * subject — but none of it has been re-read, so it is stated as past rather
   * than presented as present. Nothing is invented to fill the gap: the source's
   * own detail is not read at all from a retained row, and the facts an
   * admitted contribution would have named are simply absent.
   */
  lastKnown?: boolean;
  /** The detail is the page on a phone: the facts cells go two to a row. */
  narrow?: boolean;
  /** Visible direct Pin/Unpin for the selected entry. */
  pin?: TriageDetailPinActionV1;
  linkedSessionsAttention?: boolean;
  linkedSessionsPageState?: 'idle' | 'loading' | 'failed';
  linkedSessionStates?: ReadonlyMap<string, import('@happier-dev/plugin-ui').SessionStateReadV1>;
  onLoadMoreLinkedSessions?: () => void;
  onSelectLinkedSession?: (sessionId: TriageLinkedSessionProjectionV1['sessionId']) => void;
  /**
   * Whether the header lists the linked Sessions. A tabbed detail shows them
   * as the Overview story's agent step instead, so they appear once.
   */
  showLinkedSessions?: boolean;
}>;

export type TriageDetailPinActionV1 = Readonly<{
  row: TriageListDisplayRowV1;
  handlers: TriageRowPinHandlersV1;
}>;

function renderEntrySessionNotice(
  notice: TriageEntrySessionNoticeV1 | null,
  text: ReturnType<typeof usePluginTranslation>,
  failure = notice?.failure,
  openHostingSignIn?: (signIn: NonNullable<TriageEntrySessionNoticeV1['hostingSignIn']>) => void,
) {
  if (notice === null) return null;
  const label = text(notice.labelKey, notice.label, notice.labelParams);
  if (notice.failureCode !== undefined && (notice.failureDetails !== undefined || notice.failure !== undefined)) {
    return <ActionFailureDetails code={notice.failureCode} details={notice.failureDetails} requestId={failure?.requestId}
      inline={{ fallback: label, diagnostics: failure?.codes }} />;
  }
  if (notice.failureCode !== undefined) return <ActionFailureDetails code={notice.failureCode} message={label} />;
  // A failure's codes sit behind the line's own quiet Details, so the sentence leads and nothing below outweighs it (N13).
  const details = failure === undefined || failure.codes.length === 0 ? undefined : [...new Set(failure.codes),
    ...(failure.requestId === undefined ? [] : [`${text('plugins.triage.sourceFailure.requestId', 'Request ID')}: ${failure.requestId}`])].join('\n');
  if (notice.tone === 'attention') {
    const signIn = notice.hostingSignIn;
    return <SurfaceState kind="warning" size="line" title={label} details={details}
      {...(signIn === undefined || openHostingSignIn === undefined ? {} : { action: {
        label: text('plugins.triage.surface.session.repositoryHostingSignIn', 'Choose account'),
        onPress: () => openHostingSignIn(signIn),
      } })} />;
  }
  return details === undefined ? <Status tone={notice.tone} label={label} />
    : <ErrorState layout="line" title={label} details={details} />;
}

/**
 * The transient action/review controller for exactly one entry and observing
 * connection.
 *
 * Its caller keys this component with the same canonical entry+instance key as
 * the source body. The common header around it stays mounted as §2.2 requires,
 * while every in-flight/busy/review state from A is retired before B's controls
 * render. Keeping the hooks inside this boundary is load-bearing: a keyed JSX
 * wrapper around hooks owned by the parent would remount no state at all.
 */
type TriagePrAutomationLinks = Readonly<{
  scope: Readonly<{
    repository: NonNullable<TriageEntrySessionStartRequestV1['repository']>;
    number: number;
    lifecycleEvent: OpenAutomationEventRequest['eventRef'];
  }>;
  sessionIds: readonly string[];
  needsAttention: boolean;
}>;

function TriagePrSessionAutomations({ links, serverId, label, close }: Readonly<{
  links: TriagePrAutomationLinks;
  serverId: string;
  label: string;
  close(): void;
}>): React.ReactElement {
  const text = usePluginTranslation();
  const { sessions } = useSessionStates(links.sessionIds, { includeActivity: false });
  return (
    <Popover open triggerHidden trigger={label} triggerAccessibilityLabel={label} contentAccessibilityLabel={label}
      sheet={{ title: label }} onOpenChange={open => { if (!open) close(); }}>
      <Stack gap="small">
        {links.sessionIds.map(sessionId =>
          <AutomationsSection key={sessionId} subject={{ kind: 'session', serverId, sessionId }}
            subjectName={readTriageSessionTitle(sessions.get(sessionId), text)}
            pullRequestScope={links.scope} testID={`triage-pr-automations:${sessionId}`} />)}
        {links.needsAttention ? <TriageLinkedSessionsAttention /> : null}
      </Stack>
    </Popover>
  );
}

function TriageEntryScopedActionRegion(props: Readonly<{
  target: TriageActionTargetV1;
  actions: TriageMountedActionsV1;
  workflowSubject: TriageSourceWorkflowSubjectV1 | null;
  snapshot?: TriageSourceEntrySnapshotV1;
  display: TriageEntrySessionStartRequestV1['display'];
  presentation: TriageEntrySessionStartRequestV1['presentation'];
  lastKnownLocator?: NonNullable<TriageEntrySessionStartRequestV1['lastKnownLocator']>;
  repository?: NonNullable<TriageEntrySessionStartRequestV1['repository']>;
  reviewWorkspace?: NonNullable<TriageEntrySessionStartRequestV1['reviewWorkspace']>;
  sourceContributions?: TriageEntrySessionStartRequestV1['sourceContributions'];
  reviewPreparation: TriageReviewPreparationV1;
  review?: TriageEntryActionControlsPropsV1['review'];
  comparisonRead?: Readonly<{
    operation: PluginUiTargetedContributionOperationV1;
    instance: TriageDetailSurfaceInputV1['instance'];
  }>;
  linkedSessionIds: readonly string[];
  linkedSessions: readonly TriageLinkedSessionProjectionV1[];
  pullRequestAutomation?: TriageSourceEntrySnapshotV1['pullRequestAutomation'];
  taskSessionId?: string;
  /** Whether the reader opened this entry; it decides which action leads. */
  viewerIsAuthor: boolean;
  /**
   * The source's own write controls (merge, close, reviewers…). They stay one visible press away beside Ask and open
   * as an inline section under the action row: a form never rides inside a menu.
   */
  sourceActions?: React.ReactNode;
  sourceChangesOpen: boolean;
  actionsNavigation: TriageDetailActionsNavigationV1;
  /** Source-owned offer for the header composer; the source retains write/confirmation custody. */
  sourcePrimaryWrite?: TriageDetailPrimaryWriteV1;
  /** The exact PR and source connection across workspace approval navigation. */
  reviewKey?: string;
  /** What the source calls itself ("GitHub"), naming that control. */
  sourceLabel?: string | null;
  /** The entry's own state control leading the action row (a task's Status button). */
  /** The pinned phone band: one row, the rest in ⋯ (`TriageEntryActionControls.compact`). */
  compact?: boolean;
  leading?: (verbs: React.ReactNode) => React.ReactNode;
  /** A task with no code repository: the seeded Fix reads Start (lab t1). */
  withoutRepository?: boolean;
  /** Opens the task's title-and-notes editor from the row's ⋯ (where no Notes chapter offers it). */
  editTask?: TriageEditTaskPlacementV1['edit'];
  /** Publishes the row's agent Start/Send for the story's agent chapter (one start controller, two places). */
  onAgentEntry?: (entry: TriageAgentEntryV1 | null) => void;
  onReviewEntry?: (entry: Readonly<{ start(): void }> | null) => void;
  /** A press here linked a Session the page has not read yet. */
  onSessionLinked: () => void;
  /** Opens the page's actions editor on one action (the start chevron's "Edit action…"). */
  onEditAction?: (actionId: string) => void;
  /** Place the controls without moving the selected entry's pending action owner. */
  children(controls: React.ReactElement): React.ReactElement;
}>): React.ReactElement {
  const host = usePluginHostApi();
  const text = usePluginTranslation();
  const controller = useTriageEntrySessionStart({ reviewKey: props.reviewKey });
  const startSession = React.useRef(controller.start);
  React.useLayoutEffect(() => { startSession.current = controller.start; }, [controller.start]);
  // A Happier task can be shared through the host's own ShareSheet; an older host without it offers nothing.
  const shareSheet = useHostTaskShareSheet();
  const viewerScope = useSurfaceContext().accountScope;
  const shareRef = props.target.kind === 'entry' ? readTriageTaskShareRefV1(props.target.entryRef, viewerScope) : null;
  const [orchestrationPrompt, setOrchestrationPrompt] = React.useState<string | null>(null);
  const promptFocus = usePluginUiFocusTarget();
  const editingOrchestration = orchestrationPrompt !== null;
  React.useEffect(() => {
    if (editingOrchestration) promptFocus.focus();
  }, [editingOrchestration, promptFocus]);
  const busy = controller.phase.kind === 'resolving' || controller.phase.kind === 'choosing'
    || controller.phase.kind === 'starting';
  const pendingPrompt = controller.pendingOrchestrationPrompt;
  const editOrchestration = () => {
    if (props.target.kind !== 'entry' || props.snapshot === undefined || busy) return;
    setOrchestrationPrompt(pendingPrompt ?? renderSessionInputContextPromptV1({
      transformedUserText: text('plugins.triage.surface.orchestrate.instruction', 'Plan and orchestrate the work described in this issue.'),
      forgeEvidence: { v: 1, items: [{
        source: { kind: 'entry', label: props.snapshot.scopeLabel },
        author: { kind: 'unknown' },
        text: projectTriageDispatchContext({ entryRef: props.target.entryRef, snapshot: props.snapshot }),
      }] },
    }));
  };
  const prepareOrchestration: PluginUiActionControlController['prepare'] = (options) => {
    if (props.target.kind !== 'entry' || orchestrationPrompt === null || !orchestrationPrompt.trim()) return null;
    const target = props.target;
    // A transient prompt feeds the incumbent controller; it is not Account action configuration.
    const action: TriageActionV1 = {
      actionId: 'orchestrate-issue', label: text('plugins.triage.surface.orchestrate.title', 'Orchestrate this'), enabled: true,
      appliesTo: ['issue'], profileId: null, workspaceMode: 'repository',
      target: { kind: 'agent', promptInvocationId: null, delivery: 'send' },
    };
    return controller.prepareAction({
      action, orchestrationPrompt: pendingPrompt ?? orchestrationPrompt,
      entryRef: target.entryRef, display: props.display,
      sourceInstance: { source: target.entryRef.source, sourceInstanceId: target.sourceInstanceId },
      presentation: props.presentation,
      ...(props.lastKnownLocator === undefined ? {} : { lastKnownLocator: props.lastKnownLocator }),
      ...(props.repository === undefined ? {} : { repository: props.repository }),
    }, options);
  };
  const [comparisonFailure, setComparisonFailure] = React.useState<TriageNewSessionFailureV1 | null>();
  const [readingComparison, setReadingComparison] = React.useState(false);
  const reading = React.useRef(false);
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const readComparison = React.useCallback(async () => {
    const read = props.comparisonRead;
    if (read === undefined || props.target.kind !== 'entry') return undefined;
    return readTriageComparisonSource({ host, read, entryRef: props.target.entryRef,
      ...(props.lastKnownLocator === undefined ? {} : { lastKnownLocator: props.lastKnownLocator }) });
  }, [host, props.comparisonRead, props.lastKnownLocator, props.target]);
  const [automateRead, setAutomateRead] = React.useState<'reading' | 'unavailable' | TriageNewSessionFailureV1>();
  const [automateSessionLinks, setAutomateSessionLinks] = React.useState<TriagePrAutomationLinks>();
  const automateLabel = text('plugins.triage.surface.automate', 'Automate');
  const automate = async () => {
    if (automateRead === 'reading' || props.target.kind !== 'entry' || !props.comparisonRead
        || !props.repository || !props.pullRequestAutomation) return;
    const { entryRef, sourceInstanceId } = props.target;
    const instance = props.comparisonRead.instance;
    const { number, eventLocalId, repositoryInput } = props.pullRequestAutomation;
    const lifecycleEvent = { pluginId: entryRef.source.pluginId, localId: eventLocalId };
    setAutomateRead('reading');
    try {
      // Automate needs the full relation ordered by link time. The detail's
      // small, cursor-ordered preview cannot decide between these two hosts.
      const links = normalizeTriageSourceSessionLinksCoverageV1(TriageReadSourceSessionLinksResultV1Schema.parse(
        await host.executeAction(TRIAGE_READ_SOURCE_SESSION_LINKS_ACTION_LOCAL_ID_V1, { v: 1, entryRef, sourceInstanceId }),
      ));
      if (!mounted.current) return;
      const needsAttention = links.kind !== 'complete' || links.nextCursor !== undefined;
      if (links.links.length > 0 || needsAttention) {
        setAutomateSessionLinks({ scope: { repository: props.repository, number, lifecycleEvent }, needsAttention,
          sessionIds: [...links.links].sort((a, b) => b.linkedAtMs - a.linkedAtMs).map(link => link.sessionId) });
      } else if (isTriageSourceConnectedAccountInstanceV1(instance)) {
        const connectedAccount = instance.binding.account;
        await host.openAutomationEvent({
          eventRef: lifecycleEvent, connectedAccount,
          setupInput: { ...repositoryInput, credentialRef: connectedAccount },
          initialFilter: { v: 1, all: [{ field: '/pullRequest/number', op: 'eq', value: number }] },
        });
      } else {
        setAutomateRead('unavailable');
        return;
      }
      if (mounted.current) setAutomateRead(undefined);
    } catch (error) {
      if (mounted.current) setAutomateRead(projectTriageNewSessionFailureV1(error) ?? 'unavailable');
    }
  };
  const offerAutomate = props.workflowSubject === 'pullRequest' && viewerScope !== undefined && viewerScope !== null
    && props.comparisonRead !== undefined && props.repository !== undefined && props.pullRequestAutomation !== undefined
    && (props.linkedSessions.length > 0 || isTriageSourceConnectedAccountInstanceV1(props.comparisonRead.instance));
  const resolveStartRequest = React.useCallback(async (request: TriageEntryActionRequestV1) => {
    // The pressed action travels WHOLE: its mode, its profile, its prompt, its
    // delivery and its arm are all read by the one controller below. This is
    // the last place a press could have re-decided any of them, and it does
    // not — it only adds the facts this screen holds and the record cannot.
    const workflowSubject = props.workflowSubject;
    if (workflowSubject === null) return { kind: 'unavailable' as const };
    const prefetchedComparison = request.action.target.kind === 'reviewStart'
      ? readComparison().catch(() => undefined)
      : undefined;
    const [executable, comparisonCandidate] = await Promise.all([
      props.actions.resolveForExecution(
        request.action.actionId,
        [workflowSubject],
      ),
      prefetchedComparison,
    ]);
    // Said beside the control that was pressed, never swallowed.
    if (executable.status === 'missing') return { kind: 'missing' as const };
    if (executable.status === 'unavailable') {
      return { kind: 'unavailable' as const, failure: executable.failure };
    }
    // The person's launch for this press (the split's Start now / Add instructions…) over the record's own delivery.
    const action = request.launchMode === undefined ? executable.action
      : applyTriageActionLaunchModeV1(executable.action, request.launchMode);
    if (action === null) return { kind: 'missing' as const };
    // The link index's order carries no Session recency. Follow the reader's
    // selected Session, or the most recently active linked Session.
    const teamModelFromSessionId = action.profileId === null && readTriageActionIntentV1(action) === 'fix'
      ? props.taskSessionId ?? props.linkedSessions.reduce<TriageLinkedSessionProjectionV1 | undefined>(
          (latest, session) => !latest || (session.updatedAtMs ?? -1) > (latest.updatedAtMs ?? -1) ? session : latest,
          undefined,
        )?.sessionId
      : undefined;
    let comparisonSource;
    if (action.target.kind === 'reviewStart') {
      if (prefetchedComparison !== undefined) {
        comparisonSource = comparisonCandidate;
      } else {
        try { comparisonSource = await readComparison(); } catch { /* Findings-only review remains available. */ }
      }
      if (!mounted.current) return null;
    }
    const startRequest = {
      action,
      savedAction: executable.action,
      entryRef: request.entryRef,
      display: props.display,
      // The entry attachment's two halves. Identity is the connection this
      // entry was read through; the presentation is the bounded immutable
      // fallback the host freezes, built by the one composer-side owner so an
      // entry a delivery attaches and an entry the picker attaches are the
      // same record.
      sourceInstance: { source: request.entryRef.source, sourceInstanceId: request.sourceInstanceId },
      presentation: props.presentation,
      ...(props.lastKnownLocator === undefined ? {} : { lastKnownLocator: props.lastKnownLocator }),
      // The entry's own forge repository, exactly as its source declared it.
      // It travels from the observation the reader is looking at, so launch
      // placement joins on the same answer the screen is showing rather than
      // re-reading the entry.
      ...(props.repository === undefined ? {} : { repository: props.repository }),
      ...(props.reviewWorkspace === undefined ? {} : { reviewWorkspace: props.reviewWorkspace }),
      ...(props.sourceContributions === undefined ? {} : { sourceContributions: props.sourceContributions }),
      ...(comparisonSource === undefined ? {} : { comparisonSource }),
      ...(teamModelFromSessionId === undefined ? {} : { teamModelFromSessionId }),
    };
    return { kind: 'ready' as const, request: startRequest };
  }, [props, readComparison]);
  const [reviewBusy, setReviewBusy] = React.useState(false);
  const pendingReview = controller.review;
  const onAction = React.useCallback(async (request: TriageEntryActionRequestV1) => {
    // The Session for this Review is already made: only its form is asked for. New commits need new code.
    if (request.action.target.kind === 'reviewStart' && pendingReview?.actionId === request.action.actionId
      && (props.snapshot?.reviewRevision?.headSha ?? pendingReview.review.observed.headSha) === pendingReview.review.observed.headSha) {
      if (!reviewBusy) controller.requestReviewForm();
      return null;
    }
    const resolved = await resolveStartRequest(request);
    if (resolved?.kind !== 'ready') return resolved;
    controller.start(resolved.request);
    return null;
  }, [controller, pendingReview, props.snapshot, resolveStartRequest, reviewBusy]);
  const prepareSend: NonNullable<TriageEntryActionControlsPropsV1['sendControl']>['prepare'] = async (request, options) => {
    // The displayed action narrows the chooser. Resolve the executable action only once a person picks.
    const selected = await selectTriageSendRecipientV1(host, { action: request.action, repository: props.repository }, options)
      .catch((error: unknown) => ({ kind: 'unavailable' as const, ...(isPluginError(error) ? { failure: error } : {}) }));
    if (options.signal.aborted || !mounted.current || selected.kind === 'cancelled') return null;
    if (selected.kind === 'unavailable') return selected;
    if (selected.kind !== 'sessionAddress') return { kind: 'unavailable' };
    const resolved = await resolveStartRequest(request);
    if (options.signal.aborted || !mounted.current) return null;
    if (resolved?.kind !== 'ready') return resolved;
    const action = resolved.request.action;
    const titleKey = readTriageActionTitleKeyV1(action);
    return controller.prepareAction({ ...resolved.request, destinationChoice: 'existingSession',
      sendPresentation: {
        actionLabel: titleKey === null ? action.label : text(titleKey, action.label),
        untitledSession: text('plugins.triage.surface.actions.untitledSession', 'Untitled Session'),
      } }, options, selected.session);
  };
  const walk = React.useCallback(() => {
    if (reading.current || props.target.kind !== 'entry') return;
    const target = props.target;
    reading.current = true;
    setReadingComparison(true);
    setComparisonFailure(undefined);
    void (async () => {
      try {
        const comparison = await readComparison();
        if (!mounted.current) return;
        if (comparison?.kind !== 'pullRequest') { setComparisonFailure(null); return; }
        const action: TriageActionV1 = {
          actionId: 'walk-comparison', label: text('plugins.triage.surface.walkthrough', 'Walk through'), enabled: true,
          appliesTo: ['pullRequest'], profileId: null, workspaceMode: 'reference_only',
          target: { kind: 'agent', promptInvocationId: null, delivery: 'compose' },
        };
        // The entry stays mounted across source re-admission, which can replace its launch controller.
        startSession.current({
          action, entryRef: target.entryRef, display: props.display,
          sourceInstance: { source: target.entryRef.source, sourceInstanceId: target.sourceInstanceId },
          presentation: props.presentation,
          comparisonDestination: { kind: 'scmReview', comparison, view: 'walkthrough' },
          linkedSessionIds: props.linkedSessionIds,
          ...(props.lastKnownLocator === undefined ? {} : { lastKnownLocator: props.lastKnownLocator }),
          ...(props.repository === undefined ? {} : { repository: props.repository }),
        });
      } catch (error) {
        if (mounted.current) setComparisonFailure(projectTriageNewSessionFailureV1(error) ?? null);
      } finally {
        reading.current = false;
        if (mounted.current) setReadingComparison(false);
      }
    })();
  }, [props, readComparison]);
  const retireReviewChooser = React.useCallback(() => {
    controller.reset();
  }, [controller]);
  const startedSessionId = controller.phase.kind === 'settled'
    && (controller.phase.result.type === 'linked' || controller.phase.result.type === 'opened')
    ? controller.phase.result.sessionId : null;
  const reportSessionLinked = React.useRef(() => {});
  React.useLayoutEffect(() => {
    reportSessionLinked.current = () => {
      if (startedSessionId !== null && !props.linkedSessionIds.includes(startedSessionId)) props.onSessionLinked();
    };
  });
  // Asked once per started Session: a link beyond the first page of Sessions must not be read for again and again.
  React.useEffect(() => { reportSessionLinked.current(); }, [startedSessionId]);
  // A send names the Session it went to (N13), read through the host's one Session state owner.
  const noticeSessionId = readTriageEntrySessionNoticeSessionV1(controller.phase)?.sessionId;
  const noticeSessionIds = React.useMemo(() => noticeSessionId === undefined ? [] : [noticeSessionId], [noticeSessionId]);
  const noticeSessionState = useSessionStates(noticeSessionIds, { includeActivity: false }).sessions.get(noticeSessionId ?? '')?.state ?? null;
  const sessionName = noticeSessionState === null
    ? text('plugins.triage.surface.session.selectedSessionName', 'the selected Session')
    : noticeSessionState.title?.trim() || text('session.untitled', 'Untitled session');
  // A start in flight is said by the control that was pressed (busy at its own width), never a line under the row (N31).
  const starting = controller.phase.kind === 'resolving' || controller.phase.kind === 'starting';
  const notice = describeTriageEntrySessionPhaseV1(controller.phase, { sessionName });
  const sessionFailure = notice?.failure ?? (controller.phase.kind === 'unavailable'
    ? controller.phase.failure : controller.configuredResult?.failure);
  const retainedNotice = controller.phase.kind === 'unavailable'
    && (controller.phase.reason === 'handoffOutcomeUnknown' || controller.phase.reason === 'priorHandoffOutcomeUnknown')
    && controller.configuredResult !== null
    ? describeTriageEntrySessionPhaseV1({ kind: 'handoffSettled', result: controller.configuredResult }) : null;

  return props.children(
    <Stack gap="small">
      {props.workflowSubject === null ? null : orchestrationPrompt === null ? <TriageEntryActionControls
        target={props.target}
        actions={props.actions.actions}
        workflowSubject={props.workflowSubject}
        viewerIsAuthor={props.viewerIsAuthor}
        reviewPreparation={props.reviewPreparation}
        {...(props.review === undefined ? {} : { review: props.review })}
        {...(props.workflowSubject !== 'errorIssue' || props.target.kind !== 'entry' ? {} : {
          taskDraft: { title: props.presentation.label, originError: { entryRef: props.target.entryRef,
            display: { title: props.presentation.label, scopeLabel: props.display.scopeLabel } },
            ...(props.taskSessionId === undefined ? {} : { linkSession: props.taskSessionId }) },
        })}
        onAction={onAction}
        starting={starting || reviewBusy}
        sendControl={{ prepare: prepareSend, onSettled: controller.settleAction }}
        {...(props.onEditAction === undefined ? {} : { onEditAction: props.onEditAction })}
        {...(props.repository === undefined ? {} : { repository: props.repository })}
        {...(props.leading === undefined ? {} : { leading: props.leading })}
        {...(props.compact === true ? { compact: true } : {})}
        {...(props.withoutRepository === true ? { withoutRepository: true } : {})}
        {...(props.sourcePrimaryWrite === undefined ? {} : { sourceWrite: props.sourcePrimaryWrite })}
        {...(props.sourceLabel === undefined || props.sourceLabel === null ? {} : { sourceLabel: props.sourceLabel })}
        overflowItems={[
          ...(props.editTask === undefined || props.editTask === null ? [] : [{
            id: 'edit-task',
            label: text('plugins.triage.tasks.editText', 'Edit title and notes'),
            disabled: props.editTask.disabled,
            onPress: props.editTask.open,
          }]),
          ...(shareSheet === null || shareRef === null ? [] : [{
            id: 'share-task',
            label: text('plugins.triage.tasks.share', 'Share…'),
            onPress: () => { shareSheet.open({ taskRef: shareRef, title: props.presentation.label }); },
          }]),
          ...(props.workflowSubject === 'issue' && props.snapshot !== undefined ? [{
            id: 'orchestrate',
            label: text('plugins.triage.surface.orchestrate.title', 'Orchestrate this'),
            disabled: busy,
            onPress: editOrchestration,
          }] : []),
          ...(offerAutomate ? [{
            id: 'automate',
            label: automateLabel,
            disabled: automateRead === 'reading',
            onPress: () => { void automate(); },
          }] : []),
          ...(props.workflowSubject === 'pullRequest' && props.comparisonRead !== undefined ? [{
            id: 'walkthrough',
            label: text('plugins.triage.surface.walkthrough', 'Walk through'),
            disabled: readingComparison,
            onPress: walk,
          }] : []),
          // The source's own changes are a rarer operation than the row's actions: they live in its one ⋯, and the
          // section under the row is their state (lab c7: one action row).
          ...(props.sourceActions === undefined ? [] : [{
            id: 'source-changes',
            label: text('plugins.triage.surface.detail.sourceChanges', 'Change on {source}', {
              source: props.sourceLabel ?? text('plugins.triage.surface.detail.sourceFallback', 'the source'),
            }),
            disabled: false,
            onPress: props.sourceChangesOpen ? props.actionsNavigation.close : props.actionsNavigation.open,
          }]),
        ]}
        {...(props.onAgentEntry === undefined ? {} : { onAgentEntry: props.onAgentEntry })}
        {...(props.onReviewEntry === undefined ? {} : { onReviewEntry: props.onReviewEntry })}
      /> : (
        <Stack gap="small">
          <Form.TextField labelKey="plugins.triage.surface.orchestrate.prompt" label="Orchestration prompt"
            multiline value={pendingPrompt ?? orchestrationPrompt} onChange={setOrchestrationPrompt}
            focusTarget={promptFocus}
            disabled={busy || pendingPrompt !== null} />
          <Text tone="muted" variant="micro" valueKey="plugins.triage.surface.orchestrate.attached"
            fallback="The issue stays attached even if you replace the prompt." />
          <Row gap="small" wrap>
            <Action.Control action={{ pluginId: 'happier.triage', localId: TRIAGE_RUN_CONFIGURED_ACTION_LOCAL_ID_V1 }}
              titleKey={pendingPrompt === null ? 'plugins.triage.surface.orchestrate.start' : 'plugins.triage.surface.orchestrate.resume'}
              title={pendingPrompt === null ? 'Start orchestration' : 'Resume orchestration'} variant="primary"
              disabled={busy || !orchestrationPrompt.trim()} controller={{ prepare: prepareOrchestration, onSettled: controller.settleAction }} />
            {/* One filled action: leaving the prompt is the quiet way out, not a second slab. */}
            <Button titleKey="plugins.triage.surface.actions.cancel" title="Cancel" variant="plain"
              disabled={busy || pendingPrompt !== null} onPress={() => setOrchestrationPrompt(null)} />
          </Row>
        </Stack>
      )}
      {automateSessionLinks === undefined || !viewerScope ? null : <TriagePrSessionAutomations
        links={automateSessionLinks} serverId={viewerScope.serverId} label={automateLabel}
        close={() => setAutomateSessionLinks(undefined)} />}
      {automateRead === undefined || automateRead === 'reading' ? null : <ActionFailureDetails
        {...(automateRead === 'unavailable' ? {} : { requestId: automateRead.requestId })} inline={{
          fallback: text('plugins.triage.surface.automateUnavailable', 'Automations could not open for this pull request.'),
          diagnostics: automateRead === 'unavailable' ? [] : automateRead.codes,
        }} />}
      {/* Making the pull request's checkout and its Session can take a minute, so this wait says what it is for. */}
      {controller.phase.kind === 'starting' && controller.phase.review === true ? (
        <Status tone="muted" labelKey="plugins.triage.surface.reviewChooser.preparing"
          label="Getting the pull request’s code and a session ready. This can take a minute." />
      ) : null}
      {controller.review === null ? null : (
        <TriagePullRequestReviewChooser
          pending={controller.review}
          formRequest={controller.reviewFormRequest}
          takeFormRequest={controller.takeReviewFormRequest}
          onBusyChange={setReviewBusy}
          onFinished={retireReviewChooser}
        />
      )}
      {/* The Review form is what comes next; an unopened Session is not a problem while it waits. */}
      {controller.review !== null && sessionFailure === undefined ? null : renderEntrySessionNotice(notice, text, sessionFailure, (signIn) => { void host.openConnectedAccounts(signIn); })}
      {renderEntrySessionNotice(retainedNotice, text)}
      {controller.phase.kind === 'waitingForApproval' ? <PendingApprovalLine /> : null}
      {sessionFailure === undefined || (notice !== null && (notice.failureCode === undefined || notice.failureDetails !== undefined)) ? null : (
        <PullRequestFailureDetails codes={sessionFailure.codes} requestId={sessionFailure.requestId} />
      )}
      {comparisonFailure === undefined ? null : comparisonFailure === null ? <Status tone="warning"
        labelKey="plugins.triage.surface.comparisonUnavailable"
        label="This source cannot open a comparison for this pull request." /> : <ActionFailureDetails
        requestId={comparisonFailure.requestId} inline={{
          fallback: text('plugins.triage.surface.comparisonUnavailable', 'This source cannot open a comparison for this pull request.'),
          diagnostics: comparisonFailure.codes,
        }} />}
    </Stack>
  );
}

/**
 * §2.2's common header, rendered once for both the states it has.
 *
 * The mounted detail and a selection the window has stopped listing show the
 * same facts about the same entry and differ only in whether they are current,
 * so they are one renderer with one marker rather than two blocks that drift.
 */
/**
 * The entry's kind glyph in the row's own tone, beside the detail title. It stands on its own (no tile): the
 * same mark the row wears, read through the row's mark owner.
 */
function TriageDetailKindMark(props: Readonly<{ header: TriageDetailHeaderV1 }>): React.ReactElement {
  const mark = readTriageRowMarkV1(props.header.markFacts, props.header.workflowSubject, props.header.kindGlyph);
  return <Icon name={mark.name} tone={mark.tone} />;
}

/** The same failure body for an entry with only a route reference and one with retained facts. */
export function TriageDetailReadFailure(props: Readonly<{
  failure?: PluginError;
  sourceFailure?: TriageSourceFailureV1;
  rosterFailure?: TriageListWindowErrorV1;
  lastReadAtMs?: number | null;
  retry: () => unknown;
  manageSources?: () => void;
}>): React.ReactElement {
  const text = usePluginTranslation();
  const { locale } = useSurfaceContext();
  const { failure, sourceFailure, rosterFailure, lastReadAtMs } = props;
  const code = sourceFailure?.code ?? failure?.code ?? rosterFailure?.code;
  // One message per failure code, from the one presenter: never a second, later read that rewords it (N29).
  const connectionFailure = presentTriageSourceConnectionFailure(code, text);
  if (connectionFailure !== undefined) {
    const details = [
      code,
      ...(failure?.diagnostics ?? []).map(diagnostic => diagnostic.code),
      ...(rosterFailure?.diagnostics ?? []),
      sourceFailure?.requestId ?? (failure === undefined ? rosterFailure?.requestId : readPluginErrorRequestIdV1(failure)),
      sourceFailure?.detail ?? failure?.data.message,
    ];
    return <ErrorState testID="triage-detail-read-failure" kind="unavailable" {...connectionFailure}
      details={[...new Set(details.filter(Boolean))].join('\n')}
      action={props.manageSources === undefined ? undefined
        : <Button titleKey="plugins.triage.surface.sources.manage" title="Manage sources" variant="secondary" onPress={props.manageSources} />} />;
  }
  const refusal = presentInternalTaskReadFailure(code, text);
  const canRetry = (failure?.data.retryable ?? rosterFailure?.retryable) !== false;
  const recovery = canRetry
    ? text('plugins.triage.surface.detail.accountError.description', "This entry's details are unavailable right now. Try again when the connection is available.")
    : text('plugins.triage.surface.detail.accountError.permanent', "The source refused this entry's details. Details below say why.");
  const description = sourceFailure === undefined ? recovery : describeTriageSourceFailureV1(sourceFailure, recovery, text);
  const age = lastReadAtMs == null ? null : text('plugins.triage.surface.detail.lastRead', 'Last read {age}.', {
    age: formatTriageTimestampV1(locale, lastReadAtMs, 'relative', Date.now()),
  });
  return <Stack gap="small">
    <ErrorState
      titleKey={refusal === null ? 'plugins.triage.surface.detail.accountError.title' : undefined}
      title={refusal ?? 'These details could not be read'}
      description={refusal === null ? [age, description].filter(Boolean).join(' ') : undefined}
      action={canRetry ? <Button titleKey="plugins.triage.surface.actions.retry" title="Retry" variant="secondary" onPress={props.retry} /> : undefined}
    />
    {sourceFailure !== undefined ? <ActionFailureDetails code={sourceFailure.code} requestId={sourceFailure.requestId}
      detail={sourceFailure.detail} showReason={false} />
    : failure !== undefined ? <PullRequestFailureDetails
      codes={[failure.code, ...(failure.diagnostics ?? []).map(diagnostic => diagnostic.code)]}
      requestId={readPluginErrorRequestIdV1(failure)} detail={failure.data.message} />
    : rosterFailure === undefined ? null : <PullRequestFailureDetails
      codes={[rosterFailure.code, ...(rosterFailure.diagnostics ?? [])]} requestId={rosterFailure.requestId} />}
  </Stack>;
}

/** One identity/action presentation, consumed by both inline and host-owned detail containers. */
export function renderTriageDetailHeaderV1(input: Readonly<{
  header: TriageDetailHeaderV1;
  text: PluginTranslate;
  locale: string;
  nowMs: number;
  pin?: TriageDetailPinActionV1;
}>): CollectionDetailHeader {
  // Separate facts, so the host header wraps between them and never inside an address or a branch name.
  const subtitle = readTriageDetailContextSegmentsV1(input.header, input.text, input);
  // A reason that adds information, else the source's speaking status, leads the line as one word with its dot
  // (owner decision 4, polish-1130; lab p7Issues/issue).
  const lead = readTriageDetailLeadV1(input.header);
  return {
    title: input.header.title,
    ...(input.header.breadcrumb === null ? {} : { breadcrumb: input.header.breadcrumb }),
    // The state pill on the action row says the entry's state, so the title stands on the text edge with the facts
    // line and the pills; only a detail without one keeps the kind mark (round 2, decision 21).
    ...(input.header.stateLabel === null ? { leading: <TriageDetailKindMark header={input.header} /> } : {}),
    ...(lead === null ? {} : { subtitleAttention: lead }),
    ...(subtitle.length === 0 ? {} : {
      subtitle,
      subtitleLeading: <TriageSourceMark source={{ pluginId: input.header.sourcePluginId }} />,
    }),
    actions: <TriageDetailHeaderActions header={input.header} pin={input.pin} />,
  };
}

export function TriageInlineDetailIdentity({ identity, controls }: Readonly<{
  identity: CollectionDetailHeader;
  controls?: React.ReactNode;
}>): React.ReactElement {
  return <>
    <Row gap="small" align="center">
      {identity.leading}
      <Stack grow><Heading level={2} value={identity.title} /></Stack>
      {identity.breadcrumb === undefined ? controls : null}
    </Row>
    {identity.subtitle === undefined && identity.subtitleAttention === undefined ? null : (
      <Row gap="xsmall" align="center">
        {identity.subtitleAttention === undefined ? null : (
          <Status tone={identity.subtitleAttention.tone} label={identity.subtitleAttention.text} presentation="inline"
            testID={TRIAGE_DETAIL_REASON_TEST_ID_V1} />
        )}
        {identity.subtitleLeading}
        {identity.subtitle === undefined ? null : <Stack grow><Text variant="micro" tone="secondary" value={typeof identity.subtitle === 'string' ? identity.subtitle : identity.subtitle.join(' · ')} numberOfLines={1} /></Stack>}
      </Row>
    )}
  </>;
}

/**
 * A deep-linked entry that the list has not listed yet (F10): the route already names its kind, so the detail draws the
 * geometry the listed entry will have — the change request's facts strip, the action row's place and the kind's tab
 * row over the reading lines — in the same frame the listed detail uses. The entry's arrival fills them in place, and
 * nothing is inserted above the story. The controls themselves wait for the entry, whose display facts a start needs.
 */
export function TriageDetailRouteReading(props: Readonly<{
  workflowSubject: Parameters<typeof planTriageDetailTabsV1>[0]['workflowSubject'];
  entryTabs: Parameters<typeof planTriageDetailTabsV1>[0]['entryTabs'];
  reading: string;
  pushed: boolean;
  tabSelection: TriageDetailTabSelectionV1;
}>): React.ReactElement {
  const { workflowSubject, entryTabs } = props;
  const composition = React.useMemo(() => planTriageDetailTabsV1({ workflowSubject, entryTabs, fixPullRequest: null }),
    [workflowSubject, entryTabs]);
  const facts = React.useMemo(() => ({
    attention: null,
    sourceLabel: null,
    pullRequestFacts: workflowSubject === 'pullRequest' ? projectPullRequestStatusFactsV1(null, undefined, { reading: true }) : null,
  }), [workflowSubject]);
  const readingLines = (
    <Stack gap="small">
      <Text variant="micro" tone="neutral" value={props.reading} />
      <TriageStoryLoadingLines label={props.reading} />
    </Stack>
  );
  return (
    <Stack style={DETAIL_FILL_STYLE_V1}>
      <Stack gap="medium" style={DETAIL_FILL_STYLE_V1}>
        <ScrollArea clipContentOverflow style={DETAIL_HEADER_SCROLL_STYLE_V1}>
          <Stack gap="small">
            <TriageDetailHeaderFacts header={facts} narrow={props.pushed} />
            {workflowSubject === null ? null : <Stack style={ROUTE_ACTION_ROW_STYLE_V1} />}
          </Stack>
        </ScrollArea>
        <Stack style={DETAIL_FILL_STYLE_V1}>
          {composition.kind !== 'tabs' ? readingLines : (
            <TriageDetailTabbedBody pushed={props.pushed} tabs={composition.tabs}
              sessionTab={composition.sessionTab} tabSelection={props.tabSelection} entry={null} reading={readingLines} fixPullRequest={null} overviewTail={null} fallback={null} />
          )}
        </Stack>
      </Stack>
    </Stack>
  );
}

/** The action row's place while its controls wait for the entry: one small control's height. */
const ROUTE_ACTION_ROW_STYLE_V1 = Object.freeze({ height: HAPPIER_PAGE_METRICS.smallControlHeightPx });

export function TriageDetailHeaderView(props: TriageDetailHeaderViewProps): React.ReactElement {
  const text = usePluginTranslation();
  const surfaceContext = useSurfaceContext();
  const header = props.header;
  const identity = renderTriageDetailHeaderV1({ header, text, locale: surfaceContext.locale, nowMs: Date.now(), pin: props.pin });
  const presenceCopy = header.presence === 'absent'
    ? header.happierTask
      ? text('plugins.triage.surface.detail.taskDeleted', 'This task was deleted.')
      : text('plugins.triage.surface.detail.entryAbsent', 'This entry is no longer at the source.')
    : null;
  const controls = props.headerHosted ? null : (
    <Row gap="xsmall" align="center">
      {identity.actions}
      {props.onClose === undefined ? null : <IconButton icon={<Icon name="close" tone="secondary" />} accessibilityLabel={text('plugins.triage.surface.close', 'Close')} onPress={props.onClose} />}
    </Row>
  );
  return (
    <>
      {props.headerHosted || identity.breadcrumb === undefined ? null : (
        // The entry's place leads the header, its actions on the same row (lab merged-detail-pr), as in the host band.
        <Row gap="small" align="center">
          <Stack grow>
            <HappierBreadcrumb
              items={identity.breadcrumb.map((label, index) => ({ key: String(index), label }))}
              separator={<Icon name="forward" size="small" tone="secondary" />}
              renderLabel={(item) => <Text variant="micro" tone="secondary" value={item.label} numberOfLines={1} />}
            />
          </Stack>
          {controls}
        </Row>
      )}
      {props.headerHosted ? null : <TriageInlineDetailIdentity identity={identity} controls={controls} />}
      <TriageDetailHeaderFacts header={header} narrow={props.narrow === true} />
      {props.lastKnown === true ? <Status tone="muted" labelKey="plugins.triage.surface.detail.lastKnown" label="These are the last facts this page held for this entry, and they may be out of date." /> : null}
      {presenceCopy === null ? null : <Status tone="warning" label={presenceCopy} />}
      {props.showLinkedSessions === false ? null : <TriageLinkedSessions key={props.instanceKey} sessions={header.linkedSessions} hasMore={header.linkedSessionsHasMore} attention={props.linkedSessionsAttention} pageState={props.linkedSessionsPageState} states={props.linkedSessionStates} onLoadMore={props.onLoadMoreLinkedSessions} onSelect={props.onSelectLinkedSession} />}
    </>
  );
}

/** The same selected-entry actions in either the inline identity row or the host band. */
function TriageDetailHeaderActions(props: Readonly<{ header: TriageDetailHeaderV1; pin?: TriageDetailPinActionV1 }>): React.ReactElement {
  const text = usePluginTranslation();
  const hostApi = usePluginHostApi();
  const pinLabel = props.pin === undefined
    ? null
    : readTriagePinActionLabelV1(props.pin.row, text);
  const pinBusy = props.pin !== undefined && props.pin.handlers.busyKey === props.pin.row.key;
  const onSetPinned = React.useCallback(() => {
    if (props.pin !== undefined) props.pin.handlers.onSetPinned(props.pin.row);
  }, [props.pin]);
  const webUrl = props.header.webUrl;
  const openAtSource = React.useCallback(
    () => (webUrl === null ? undefined : hostApi.openExternalLink(webUrl)),
    [hostApi, webUrl],
  );

  return (
    <Row gap="xsmall" align="center">
      {props.pin === undefined || pinLabel === null ? null : (
        <IconButton
          icon={<Icon name="pin" tone={props.pin.row.pinned ? 'accent' : 'secondary'} />}
          accessibilityLabel={pinLabel}
          selected={props.pin.row.pinned}
          busy={pinBusy}
          disabled={props.pin.handlers.unavailableReason !== null}
          onPress={onSetPinned}
        />
      )}
      {webUrl === null ? null : (
        <IconButton
          icon={<Icon name="external" tone="secondary" />}
          accessibilityLabel={text('plugins.triage.surface.detail.openAtSource', 'Open at the source')}
          onPress={openAtSource}
        />
      )}
    </Row>
  );
}

type PublicationReport = NonNullable<TriageDetailPanelNavigationV1['publication']>['published'];

export function TriageDetailRegion(props: TriageDetailRegionProps): React.ReactElement {
  const context = useSurfaceContext();
  const hostApi = usePluginHostApi();
  const text = usePluginTranslation();
  // The ONE Triage consumer of a source disclosure, mounted for exactly as long
  // as this detail is: it binds the retained origin address and owns the single
  // revision-checked transaction the disclosed candidate becomes.
  const insertion = useTriageTierBEvidenceInsertion(props.originComposer);
  const row = props.row;
  const sessionSelection = props.sessionSelection;
  const selectedSessionId = sessionSelection.value;
  const tabSelection = props.tabSelection;
  const selectInlineSession = sessionSelection.onChange;
  const selectPanelSession = sessionSelection.onChange;
  const lookup = readTriageSourceDetailContributionV1(context, row.entryRef.source);

  // Which connection this row is showing, and the observation made through it,
  // read from the ONE owner both this region and a bulk selection's per-entry
  // payload consult (`ui/window/selectedObservation.ts`). A second reader here
  // is how a detail opens — or a bulk action attaches — an entry under a
  // connection the row is not showing.
  const selected = React.useMemo(
    () => readTriageSelectedObservationV1(row),
    [row],
  );
  const { sourceInstanceId: boundInstanceId, configurationRowId } = props.sourceBinding ?? {};
  const selection = React.useMemo(() => (
    selected === null
      ? null
      : { entryRef: row.entryRef, sourceInstanceId: selected.sourceInstanceId,
          ...(boundInstanceId === selected.sourceInstanceId ? { sourceInstanceRowId: configurationRowId } : {}) }
  ), [row.entryRef, selected, boundInstanceId, configurationRowId]);
  const observation = selected?.observation ?? null;
  const readFailure = observation === null ? row.observations.flatMap(candidate => (
    candidate.outcome.kind === 'unresolved' ? [candidate.outcome.failure] : []
  ))[0] : undefined;
  const primaryWriteKey = selected === null ? null : deriveTriageDetailMountInstanceKey(row.entryRef, selected.sourceInstanceId);
  const [sourceChanges, setSourceChanges] = React.useState<Readonly<{
    key: string | null; open: boolean; publishing: boolean; fromOverview?: boolean | undefined; published?: PublicationReport;
  }>>({ key: primaryWriteKey, open: false, publishing: false });
  if (sourceChanges.key !== primaryWriteKey) setSourceChanges({ key: primaryWriteKey, open: false, publishing: false });
  const sourceChangesOpen = sourceChanges.key === primaryWriteKey && sourceChanges.open;
  const actionsNavigation = React.useMemo<TriageDetailActionsNavigationV1>(() => ({
    open: () => { setSourceChanges(current => ({ ...current, key: primaryWriteKey, open: true })); },
    close: () => { setSourceChanges(({ published }) => ({ key: primaryWriteKey, open: false, publishing: false, published })); },
  }), [primaryWriteKey]);
  // The Review card on Overview opens the Publish step that another panel holds and shows what it published,
  // so the frame keeps both.
  const publishing = sourceChanges.key === primaryWriteKey && sourceChanges.publishing;
  const { fromOverview, published } = sourceChanges;
  const publication = React.useMemo<NonNullable<TriageDetailPanelNavigationV1['publication']>>(() => ({
    open: publishing, fromOverview, published,
    onOpenChange: (next, change) => {
      setSourceChanges(({ open }) => ({ key: primaryWriteKey, open, publishing: next, ...change }));
    },
  }), [fromOverview, primaryWriteKey, published, publishing]);
  const actionsPanelNavigation = React.useMemo<TriageDetailPanelNavigationV1>(() => ({
    panels: ['overview'], select: actionsNavigation.close, publication,
  }), [actionsNavigation, publication]);
  const [primaryWriteRecord, setPrimaryWriteRecord] = React.useState<Readonly<{
    key: string | null; value: TriageDetailPrimaryWriteV1 | null;
  }> | null>(null);
  const sourcePrimaryWrite = primaryWriteRecord?.key === primaryWriteKey ? primaryWriteRecord.value : null;
  const offerPrimaryWrite = React.useCallback((value: TriageDetailPrimaryWriteV1 | null) => {
    setPrimaryWriteRecord((current) => value === null && current?.key !== primaryWriteKey
      ? current : { key: primaryWriteKey, value });
  }, [primaryWriteKey]);
  // The change request's live status for the header's facts, kept per mounted connection like the write it sits beside.
  const [statusRecord, setStatusRecord] = React.useState<Readonly<{
    key: string | null; value: TriageDetailStatusOfferV1 | null;
  }> | null>(null);
  const sourceStatus = statusRecord?.key === primaryWriteKey ? statusRecord.value : null;
  const offerStatus = React.useCallback((value: TriageDetailStatusOfferV1 | null) => {
    setStatusRecord((current) => value === null && current?.key !== primaryWriteKey
      ? current : { key: primaryWriteKey, value });
  }, [primaryWriteKey]);
  const evidenceDisclosure = React.useMemo(() => ({ ...insertion, panelActions: props.sourcePanelActions,
    primaryWrite: { value: sourcePrimaryWrite, offer: offerPrimaryWrite, offerStatus },
  }), [insertion, offerPrimaryWrite, offerStatus, props.sourcePanelActions, sourcePrimaryWrite]);

  const observedDetail = useTriageEntryDetail(
    props.lastKnown === true || selection === null || observation === null ? null
      : { selection, observation, ...(props.exactRead?.detailData === undefined ? {} : { detailData: props.exactRead.detailData }) },
  );
  const detail = props.exactReadFailure !== undefined
    ? { kind: 'unreachable' as const, ...props.exactReadFailure, retry: props.completePostMutation }
    : props.lastKnown === true ? null
    : props.exactRead === null ? { kind: 'reading' as const } : observedDetail;
  const linkedSessions = detail?.kind === 'ready' ? detail.linkedSessions : EMPTY_SESSIONS;
  const linkedSessionsHasMore = detail?.kind === 'ready'
    ? detail.linkedSessionsNextCursor !== undefined
    : false;
  const sourceDescriptor = props.lastKnown === true ? null : readTriageSourceDescriptorV1(context, row.entryRef.source, text);
  // The header's change facts read the source's own live status offer, the value its write carries: never a second read.
  const detailSourceStatus = sourceStatus?.kind === 'detail' ? sourceStatus : undefined;
  const pullRequestStatus = sourceStatus?.kind === 'current' || sourceStatus?.kind === 'stale' ? sourceStatus.value : null;
  // A source need not offer live PR status. Only the detail's own pending read, or the source saying its status read is
  // still out, holds these cells open; "not available" only once that read settled without the fact (N28).
  const statusReading = sourceStatus?.kind === 'reading' || (sourceStatus === null && detail?.kind === 'reading');
  // The source's page arrives after the detail around it; until it speaks, an unknown fact is only not known yet.
  const statusOffered = sourceStatus !== null;
  const detailFailed = readFailure !== undefined || detail?.kind === 'unreachable'
    || detail?.kind === 'refused' || detail?.kind === 'unavailable';
  const header = React.useMemo(() => projectTriageDetailHeaderV1({
    row,
    lanes: props.lanes,
    connectionLabel: props.connectionLabel,
    sourceDescriptor,
    linkedSessions,
    linkedSessionsHasMore,
    pullRequestStatus,
    sourceStatus: detailSourceStatus,
    statusOffered,
    pullRequestStatusReading: statusReading,
    pullRequestDetailFailed: detailFailed,
    text,
  }), [detailFailed, detailSourceStatus, linkedSessions, linkedSessionsHasMore, props.connectionLabel, props.lanes, pullRequestStatus, row, sourceDescriptor, statusOffered, statusReading, text]);

  const completePostMutation = props.completePostMutation;
  const refreshLinkedSessions = detail?.kind === 'ready' ? detail.refreshLinkedSessions : undefined;
  const rereadLinkedSessions = React.useCallback(() => { refreshLinkedSessions?.(); }, [refreshLinkedSessions]);

  /**
   * The header's action controls, and the one press path they lead to.
   *
   * This mount is the point of the whole unit: the controls, the start
   * controller and the orchestrator behind them all existed and nothing rendered
   * them, so the product's headline feature had never been pressable. It lives
   * here because this is the one component that holds both halves — the shell
   * supplies the selection-derived target, and only this component has read the
   * source's declared descriptor and its admitted operation roles.
   *
   * The controls are absent until the entry's workflow subject and a present
   * observation are both known. Offering actions before the descriptor
   * answers would flash a control set chosen for the wrong subject, and a start
   * needs the display facts the link freezes from that observation.
   */
  const prepareReviewWorkspaceOperation = readTriageSourcePrepareReviewWorkspaceOperationV1(
    context,
    row.entryRef.source,
  );
  const display = React.useMemo(() => (
    observation === null
      ? null
      : projectTriageEntrySessionLinkDisplay(observation)
  ), [observation]);
  const workflowSubject = header.workflowSubject;
  const subjectRuns = detail?.kind === 'ready' && (workflowSubject === 'issue' || workflowSubject === 'pullRequest')
    ? <WorkflowRunsForSubject subject={row.entryRef}
        start={observation && selection ? { sourceInstanceId: selection.sourceInstanceId,
          sourceInstanceRowId: selection.sourceInstanceRowId, lastKnownLocator: observation.locator } : undefined} /> : null;
  const snapshot = observation?.snapshot;
  const locator = observation?.locator;
  // Which tabs this entry's kind declares, joined with its linked fix PR's
  // (r0.42). The link is owned by `useTriageFixPullRequests`; an issue or error
  // group retains the linked PR's declared tabs even while its mount is unavailable.
  const declaredKind = sourceDescriptor?.kinds.find((kind) => kind.id === row.entryRef.kindId);
  const fixDisplay = React.useMemo(() => (
    snapshot === undefined ? null : { title: snapshot.title, scopeLabel: snapshot.scopeLabel }
  ), [snapshot]);
  const fixPullRequest = useTriageDetailFixPullRequest({
    context,
    row,
    rows: props.rows,
    workflowSubject,
    display: fixDisplay,
    instance: detail?.kind === 'ready' ? detail.input.instance
      : detail?.kind === 'reading' && props.exactRead != null ? props.admittedInstance : undefined,
    refreshGeneration: props.refreshGeneration,
    demandFixMount: tabSelection.value !== 'overview'
      && tabSelection.value !== 'activity'
      && tabSelection.value !== 'session',
  });
  const fixRetry = fixPullRequest.state?.kind === 'unreachable' ? fixPullRequest.state.retry : null;
  const reportFixRetry = props.onFixPullRequestsRetryChange;
  React.useLayoutEffect(() => {
    reportFixRetry?.(fixRetry);
    return () => reportFixRetry?.(null);
  }, [fixRetry, reportFixRetry]);
  const fixTabs = fixPullRequest.detailTabs;
  const fixFacts = fixPullRequest.facts;
  const entryFacts = snapshot?.facts;
  const composition = React.useMemo(() => planTriageDetailTabsV1({
    workflowSubject,
    entryTabs: declaredKind?.detailTabs,
    ...(entryFacts === undefined ? {} : { entryFacts }),
    fixPullRequest: fixTabs === undefined ? null : { detailTabs: fixTabs, ...(fixFacts === undefined ? {} : { facts: fixFacts }) },
  }), [declaredKind, entryFacts, fixFacts, fixTabs, workflowSubject]);
  // The fix's checks, as its source sums them for the Checks tab: said again beside the Fix chapter's name (lab c8).
  const fixChecksSummary = composition.kind !== 'tabs' ? undefined
    : composition.tabs.find((tab) => tab.kind === 'shared' && tab.id === 'checks' && tab.from === 'fixPullRequest')?.summary;
  // One public Session read feeds the permission card, agent step and mounted
  // command titles. Only changed titles propagate back into the shell's commands.
  const liveSessionId = header.linkedSessions[0]?.sessionId ?? null;
  const linkedSessionIds = React.useMemo(() => header.linkedSessions.map((session) => session.sessionId), [header.linkedSessions]);
  const linkedSessionStates = useSessionStates(linkedSessionIds, { includeActivity: tabSelection.value === 'activity' }).sessions;
  const liveSession = linkedSessionStates.get(liveSessionId ?? '') ?? { status: 'unavailable' as const, state: null };
  // A Happier Task's own read (state, last Run, live claim); its claiming Session is one of its links, so a released
  // claim is read from the same Session states.
  const taskReview = detail?.kind === 'ready' && isInternalTaskReferenceV1(row.entryRef) ? readInternalTaskDetailDataV1(detail.input.detailData) : null;
  const claimRelease = taskReview?.claim === undefined ? null : readTriageTaskClaimReleaseV1(taskReview.claim,
    linkedSessionStates.get(taskReview.claim.attemptBinding.sessionId)?.state?.taskClaimFacts);
  const liveState = liveSession.state;
  const titledLinkedSessions = React.useMemo(() => header.linkedSessions.map((session) => ({
    ...session,
    displayTitle: readTriageSessionTitle(linkedSessionStates.get(session.sessionId), text),
  })), [header.linkedSessions, linkedSessionStates, text]);
  const reviewEntry = React.useMemo(() => (
    workflowSubject === 'pullRequest'
      ? { kind: 'pullRequest' as const, ...(locator?.webUrl === undefined ? {} : { url: locator.webUrl }) }
      : { kind: 'issue' as const, id: createReviewCommentLinkedIssueIdV1(row.entryRef) }
  ), [locator, row.entryRef, workflowSubject]);
  // The Activity's Happier half (lab c7): the linked Sessions' latest activity as events, then the live agent card and
  // the source's "Next:", handed to the one Activity owner so they sit in the stream before the source's composer.
  const activitySessionEvents = React.useMemo(
    () => readTriageActivitySessionEventsV1(header.linkedSessions, linkedSessionStates, text),
    [header.linkedSessions, linkedSessionStates, text],
  );
  const agentNeedsReader = liveState !== null && liveState.workStatus.bucket === 'needs_you';
  const activityNext = readTriageActivityNextV1(sourcePrimaryWrite, agentNeedsReader);
  const refreshGeneration = props.refreshGeneration ?? 0;
  // The rail says what the agent is doing before its card (lab c7 "Codex is waiting for you"), in the card's own words.
  const liveAgentStatus = liveSession.state === null ? null : describeTriageAgentStatusV1(liveSession.state);
  const activityTailHeading = liveSession.state?.agent === undefined || liveAgentStatus === null ? undefined
    : text('plugins.triage.surface.detail.activity.agentState', '{agent} · {state}', {
      agent: liveSession.state.agent.displayName,
      state: text(liveAgentStatus.labelKey, liveAgentStatus.label, liveAgentStatus.labelParams),
    });
  const admittedReview = detail?.kind === 'ready' ? detail.input.admittedReview : undefined;
  const reviewId = admittedReview?.reviewId;
  const activityAgent = React.useMemo(() => ({
    events: activitySessionEvents,
    refreshGeneration,
    tail: header.linkedSessions.length === 0 ? null : (
      <TriageAgentStep
        onSelectSession={selectInlineSession}
        variant="card"
        sessions={header.linkedSessions}
        hasMore={false}
        live={liveSession}
        reviewEntry={reviewEntry} reviewId={reviewId}
      />
    ),
    next: activityNext === null ? null : <TriageActivityNext sentence={activityNext} text={text} />,
    ...(activityTailHeading === undefined ? {} : { tailHeading: activityTailHeading }),
  }), [activityNext, activityTailHeading, activitySessionEvents, header.linkedSessions, liveSession, refreshGeneration, reviewEntry, reviewId, selectInlineSession, text]);
  const companionInput = detail?.kind === 'ready' && header.linkedSessions.length > 0
    ? buildTriageEntryDetailLaunchInput({
        entryRef: detail.input.observation.entryRef,
        sourceInstance: detail.input.instance.instance,
      })
    : undefined;
  const admittedSurface = lookup.kind === 'admitted' ? lookup.surface : null;
  const entryMount = React.useMemo<TriageDetailSourceMountV1 | null>(() => (
    detail?.kind === 'ready' && admittedSurface !== null
      ? {
          surface: admittedSurface,
          input: detail.input,
          instanceKey: deriveTriageDetailMountInstanceKey(row.entryRef, detail.input.instance.instance.sourceInstanceId),
        }
      : null
  ), [admittedSurface, detail, row.entryRef]);
  const fixPullRequestStep = fixPullRequest.state === null ? null : (
    <TriageFixPullRequests state={fixPullRequest.state} pickable={fixPullRequest.pickable}
      {...(props.onRetryFixPullRequests === undefined ? {} : { onRetry: props.onRetryFixPullRequests })}
      {...(fixChecksSummary === undefined ? {} : { checksSummary: fixChecksSummary })}
      {...(workflowSubject === 'issue' ? { chapter: 2 } : {})}
      {...(fixPullRequest.navigation === null ? {} : { onOpenPrimary: () => { void fixPullRequest.navigation?.open(); } })} />
  );
  const repository = selected?.repository;
  const actionPresentation = React.useMemo(() => (
    snapshot === undefined
      ? null
      : buildTriageEntryAttachmentPresentation({
          title: snapshot.title,
          scopeLabel: snapshot.scopeLabel,
        })
  ), [snapshot]);
  const reviewWorkspace = React.useMemo(() => {
    if (
      prepareReviewWorkspaceOperation === undefined
      || detail?.kind !== 'ready'
      || observation === null
      || snapshot?.reviewRevision === undefined
      || locator === undefined
    ) return undefined;
    return {
      operation: prepareReviewWorkspaceOperation,
      preparation: {
        instance: detail.input.instance,
        entryRef: row.entryRef,
        lastKnownLocator: locator,
        observed: {
          ...snapshot.reviewRevision,
          observedAtMs: observation.observedAtMs,
        },
      },
    };
  }, [detail, locator, observation, prepareReviewWorkspaceOperation, row.entryRef, snapshot]);
  // Durable input readiness belongs here; a sparse list revision is acquired on press by the
  // shared Session-start fact reader, rather than waiting for a list field that may never arrive.
  const reviewPreparation = resolveTriageReviewPreparationV1({
    sourceCanPrepare: prepareReviewWorkspaceOperation !== undefined,
    entryReady: detail?.kind === 'ready',
  });
  const getOperation = readTriageSourceGetOperationV1(context, row.entryRef.source);
  const comparisonRead = React.useMemo(() => getOperation !== undefined && detail?.kind === 'ready'
    ? { operation: getOperation, instance: detail.input.instance } : undefined, [detail, getOperation]);
  const reportLinkedSessions = sessionSelection.onAvailableSessionsChange;
  const loadMoreLinkedSessions = detail?.kind === 'ready' && header.linkedSessionsHasMore && detail.linkedSessionsPageState !== 'loading'
    ? detail.loadMoreLinkedSessions : null;
  // Publish only the current controller callback. Its cursor, rows and failure/retry
  // state stay with useTriageEntryDetail, including when this mount retires.
  React.useLayoutEffect(() => { reportLinkedSessions(titledLinkedSessions, loadMoreLinkedSessions); }, [titledLinkedSessions, loadMoreLinkedSessions, reportLinkedSessions]);
  React.useLayoutEffect(() => () => { reportLinkedSessions([], null); }, [reportLinkedSessions]);
  // The source's actions form lives inline. Cancel returns through this frame's navigation, just as a tabbed form does.
  const sourceActions = composition.kind === 'tabs' && declaredKind?.detailActions === true && entryMount !== null ? (
    <TriagePostMutationCompletionProvider onComplete={completePostMutation}>
    <TriageEvidenceDisclosureProvider disclosure={evidenceDisclosure}>
    <TriageDetailPanelNavigationProvider navigation={actionsPanelNavigation}>
      <TriageDetailPanelMount
        mount={{
          ...entryMount,
          instanceKey: deriveTriageDetailMountInstanceKey(
            row.entryRef,
            entryMount.input.instance.instance.sourceInstanceId,
            'actions',
          ),
        }}
        panel={TRIAGE_DETAIL_ACTIONS_PANEL_V1}
        fallback={null}
      />
    </TriageDetailPanelNavigationProvider>
    </TriageEvidenceDisclosureProvider>
    </TriagePostMutationCompletionProvider>
  ) : undefined;
  // Source re-admission can withdraw its descriptor while a comparison read is pending.
  // Keep the selected entry's controller in place; only its controls wait for the descriptor.
  const actionRegionAvailable = display !== null && actionPresentation !== null && selected !== null;
  const actionRegionShown = workflowSubject !== null && actionRegionAvailable;
  const viewerIsAuthor = row.content?.outcome.viewer.involvement.includes('author') === true;
  // Pushed (the detail is the page), the actions pin to the foot; why the entry is here is a fact, so it stays with
  // the title and facts above the story rather than riding in the thumb bar.
  const pinned = props.pushed === true && actionRegionAvailable;
  // A pushed phone detail on its Session tab gives the chat the page: the entry's facts step aside (the host band's
  // identity and the pinned actions stay), and return with any other tab.
  const sessionFocus = props.pushed === true && tabSelection.value === 'session';
  // A task's Overview is one calm story around the source's own detail (work-loop R3 detail:A): Notes, Blocked by,
  // Sub-tasks, then the agent's work, which the header's Session list therefore leaves to it.
  const isTask = declaredKind?.task === true;
  // The action row's agent Start/Send, published by its one start controller, offered again in the empty agent chapter.
  const [agentEntry, setAgentEntry] = React.useState<TriageAgentEntryV1 | null>(null);
  // The action row's manual Review start, lent to the source's Overview for a pull request whose Review was skipped.
  const [manualReviewStart, setManualReviewStart] = React.useState<Readonly<{ start(): void }> | null>(null);
  // Action-local state (including prompt typing) must not rerender the source's detail body: the body is built here,
  // under the task's edit owner, and handed to the action region's placement as an already-made element.
  const renderDetailBody = (task: TriageEditTaskPlacementV1) => {
    // A task's whole-body source detail becomes the story's Notes chapter; any other source keeps its whole detail.
    const wrapWholeSurface = (notes: React.ReactElement) => !isTask ? notes : (
      <TriageTaskStory
        task={task}
        notes={<Stack gap="small"><TriageTaskOrigin entryRef={row.entryRef} refreshGeneration={props.refreshGeneration} />{notes}</Stack>}
        entryRef={row.entryRef}
        review={taskReview}
        claimRelease={claimRelease}
        // The agent section holds a place only for work to show or an agent entry to offer, so the story draws no
        // hairline over an empty section.
        renderAgentStep={() => header.linkedSessions.length === 0 && agentEntry === null ? null : (
          <TriageAgentStep
            entry={agentEntry}
            onSelectSession={selectInlineSession}
            sessions={header.linkedSessions}
            hasMore={header.linkedSessionsHasMore}
            live={liveSession}
            sessionStates={linkedSessionStates}
            reviewEntry={reviewEntry} reviewId={reviewId}
            {...(detail?.kind === 'ready' ? {
              attention: detail.linkedSessionsAttention,
              pageState: detail.linkedSessionsPageState,
              onLoadMore: sessionSelection.onLoadMore,
            } : {})}
          />
        )}
      />
    );
    const reading = readTriageDetailReadingLineV1(text, header.kindLabel, header.sourceLabel, context.locale);
    return <Stack style={DETAIL_FILL_STYLE_V1}>
      {readFailure !== undefined ? (
        <TriageDetailReadFailure sourceFailure={readFailure}
          lastReadAtMs={header.lastReadAtMs} retry={completePostMutation} manageSources={props.manageSources} />
      ) : observation === null && detail?.kind !== 'unreachable' ? (
        header.presence === 'absent' ? null : <Stack gap="small">
          <EmptyState
            titleKey="plugins.triage.surface.detail.noConnection.title"
            title="No connection to open this through"
            descriptionKey="plugins.triage.surface.detail.noConnection.description"
            description="No configured connection currently observes this entry, so there is nothing to read it with."
          />
          {props.availabilityFailure === undefined ? null : <ActionFailureDetails
            code={props.availabilityFailure.code} detail={props.availabilityFailure.detail}
            requestId={props.availabilityFailure.requestId} showReason={false} />}
        </Stack>
      ) : detail === null || detail.kind === 'reading' ? (() => {
        const readingLines = (
          <Stack gap="small">
            <Text variant="micro" tone="neutral" value={reading} />
            <TriageStoryLoadingLines label={reading} />
          </Stack>
        );
        // The entry's kind already declares its tabs: their row stands over the reading lines from first paint. It is
        // the same tabbed body the settled read fills (same providers, same key), so the row and its page navigation
        // stay one instance and nothing is inserted above the story when the read lands (F10).
        return composition.kind !== 'tabs' || selected === null ? readingLines : (
          <TriagePostMutationCompletionProvider onComplete={completePostMutation}>
            <TriageActivityAgentProvider value={activityAgent}>
            <TriageEvidenceDisclosureProvider disclosure={evidenceDisclosure}>
              <TriageDetailTabbedBody
                pushed={props.pushed}
                key={deriveTriageDetailMountInstanceKey(row.entryRef, selected.sourceInstanceId)}
                tabs={composition.tabs}
                sessionTab={composition.sessionTab}
                tabSelection={tabSelection}
                entry={null}
                reading={readingLines}
                fixPullRequest={null}
                overviewTail={fixPullRequestStep}
                fallback={null}
              />
            </TriageEvidenceDisclosureProvider>
            </TriageActivityAgentProvider>
          </TriagePostMutationCompletionProvider>
        );
      })() : detail.kind === 'unavailable' ? (
        <EmptyState {...presentRetiredTriageSourceConnection(text)} />
      ) : detail.kind === 'unreachable' ? (
        <TriageDetailReadFailure failure={detail.failure}
          lastReadAtMs={header.lastReadAtMs} retry={detail.retry} manageSources={props.manageSources} />
      ) : detail.kind === 'refused' ? (
        <Banner
          tone="warning"
          title={text('plugins.triage.surface.detail.prepareError.title', 'These details could not be prepared')}
          description={text('plugins.triage.surface.detail.prepareError.description', 'What Happier holds for this entry does not fit what a source detail is allowed to receive, so it was not handed over.')}
        />
      ) : lookup.kind !== 'admitted' ? (
        <EmptyState
          titleKey="plugins.triage.surface.detail.noDetail.title"
          title="This source has no detail view"
          descriptionKey="plugins.triage.surface.detail.noDetail.description"
          description="The source that owns this entry does not currently contribute a detail surface."
        />
      ) : composition.kind === 'tabs' && entryMount !== null ? (
        <TriagePostMutationCompletionProvider onComplete={completePostMutation}>
          <TriageActivityAgentProvider value={activityAgent}>
          <TriageEvidenceDisclosureProvider disclosure={evidenceDisclosure}>
            <TriageDetailTabbedBody
              pushed={props.pushed}
              key={entryMount.instanceKey}
              tabs={composition.tabs}
              sessionTab={composition.sessionTab}
              tabSelection={tabSelection}
              companionInput={companionInput}
              {...(sourceActions === undefined ? {} : { actionsNavigation })}
              entry={entryMount}
              fixPullRequest={fixPullRequest.mount}
              fixPullRequestNavigation={fixPullRequest.navigation}
              fixPullRequestsEmpty={fixPullRequest.state?.kind === 'ready' && fixPullRequest.state.primary === null}
              {...(manualReviewStart === null ? {} : { reviewAnyway: manualReviewStart.start })}
              publication={publication}
              overviewLead={liveState === null || liveSessionId === null ? null : (
                liveState.pendingPermissions.map((request) => (
                  <TriagePermissionCard
                    key={request.requestId}
                    sessionId={liveSessionId}
                    state={liveState}
                    request={request}
                  />
                ))
              )}
              overviewTail={(
                <>
                  {isTask ? <TriageTaskOrigin entryRef={row.entryRef} refreshGeneration={props.refreshGeneration} /> : null}
                  {/* A task read through a tabbed source (a GitHub issue on Tasks) keeps its relations after the
                      source's own chapters, as sections. */}
                  {task.relations.blockedBy?.list('section') ?? null}
                  {task.relations.subTasks?.list('section') ?? null}
                  {fixPullRequestStep}
                  <TriageAgentStep
                    number={3}
                    onSelectSession={selectInlineSession}
                    sessions={header.linkedSessions}
                    hasMore={header.linkedSessionsHasMore}
                    live={liveSession}
                    sessionStates={linkedSessionStates}
                    reviewEntry={reviewEntry} reviewId={reviewId}
                    {...(detail.kind === 'ready' ? {
                      attention: detail.linkedSessionsAttention,
                      pageState: detail.linkedSessionsPageState,
                      onLoadMore: sessionSelection.onLoadMore,
                    } : {})}
                  />
                  {subjectRuns}
                </>
              )}
              {...(header.linkedSessions.length === 0 ? {} : {
                session: <TriageSessionPanel sessions={header.linkedSessions} entryRef={row.entryRef} onUnlinked={rereadLinkedSessions}
                  sourceInstanceId={selected?.sourceInstanceId}
                  selectedSessionId={selectedSessionId} onSelectSession={selectPanelSession} />,
              })}
              fallback={(
                <EmptyState
                  titleKey="plugins.triage.surface.detail.mountError.title"
                  title="This source's detail view is unavailable"
                  descriptionKey="plugins.triage.surface.detail.mountError.description"
                  description="Happier couldn't open the source's own view of this entry. The summary above is what this list already knows about it."
                />
              )}
            />
          </TriageEvidenceDisclosureProvider>
          </TriageActivityAgentProvider>
        </TriagePostMutationCompletionProvider>
      ) : (
        <TriageDetailWholeBody
          pushed={props.pushed}
          key={deriveTriageDetailMountInstanceKey(row.entryRef, detail.input.instance.instance.sourceInstanceId)}
          sessions={header.linkedSessions}
          entryRef={row.entryRef}
          companionInput={companionInput}
          onUnlinked={rereadLinkedSessions}
          tabSelection={tabSelection}
          selectedSessionId={selectedSessionId}
          onSelectSession={selectPanelSession}
        >
        {wrapWholeSurface(
        <TriagePostMutationCompletionProvider onComplete={completePostMutation}>
          <TriageEvidenceDisclosureProvider disclosure={evidenceDisclosure}>
            <TargetedSurface
              surface={lookup.surface}
              input={detail.input}
              // A task's source detail is its Notes chapter: one reading line while it loads (delta check 38).
              {...(isTask ? { size: 'line' as const } : {})}
            // Remounts on entry and on connection, and on nothing else: a refresh
            // that re-reads the same selection must not throw away the tab, scroll
            // and parser state the source body is holding.
            //
            // The entry half is the CANONICAL reference, through the one encoder
            // the fold and the pinned-row join already share. `entryId` alone is
            // not the entry: GitLab issue #5 and merge request !5 in one project
            // differ only by `kindId`, and two sources can answer for the same
            // number in different scopes. A key that named only the number folded
            // those into one mount identity, and spelling the join here a second
            // time would be a second encoder for one key.
              instanceKey={deriveTriageDetailMountInstanceKey(row.entryRef, detail.input.instance.instance.sourceInstanceId)}
              fallback={(
                <EmptyState
                // §2.3: the host's mount lifecycle is not source-domain status.
                titleKey="plugins.triage.surface.detail.mountError.title"
                title="This source's detail view is unavailable"
                descriptionKey="plugins.triage.surface.detail.mountError.description"
                description="Happier couldn't open the source's own view of this entry. The summary above is what this list already knows about it."
                />
              )}
            />
          </TriageEvidenceDisclosureProvider>
        </TriagePostMutationCompletionProvider>
        )}
        {subjectRuns}
        </TriageDetailWholeBody>
      )}
      </Stack>;
  };
  const renderDetail = (actionRegion: React.ReactElement | null, task: TriageEditTaskPlacementV1, detailBody: React.ReactElement) => {
  // One open task takes the story's place: the task editor, or the source's own changes opened from the action row's ⋯
  // (publishing or changing at the source is one task, not a form stacked over the PR's tabs). A task's own story
  // holds its editor in the Notes chapter instead.
  const openTask = task.form !== null && !(isTask && composition.kind === 'whole') ? task.form
    : actionRegionShown && sourceChangesOpen && sourceActions !== undefined ? (
      // The section's own way out stands at its top, whatever the source draws inside (CONFIRM-274-A): each change
      // there confirms on its own, so leaving is "Done", the action editor's word for the same close. The Publish step
      // has its own bar, whose Cancel is the one way out.
      <Stack gap="small">
        {publishing ? null : <Row justify="flex-end">
          <Button titleKey="plugins.triage.surface.actions.close" title="Done" variant="plain" size="small"
            onPress={actionsNavigation.close} />
        </Row>}
        {sourceActions}
      </Stack>
    ) : null;
  // Pushed with tabs, the title and facts ride at the top of the story that scrolls; elsewhere they keep their band.
  const headerInStory = props.pushed === true && composition.kind === 'tabs' && entryMount !== null && openTask === null;
  // On a phone an open task has the page: the title and facts scroll away with it instead of squeezing it.
  const headerInTask = props.pushed === true && openTask !== null;
  // While the Publish step is open its bar holds the page's actions.
  const publishTask = publishing && openTask !== null;
  const headerContents = (
    <>
      <TriageDetailHeaderView
        headerHosted={props.headerHosted}
        header={header}
        {...(selected === null ? {} : {
          instanceKey: deriveTriageDetailMountInstanceKey(row.entryRef, selected.sourceInstanceId),
        })}
        pin={props.pin}
        onClose={props.onClose}
        showLinkedSessions={openTask === null && composition.kind === 'whole' && !isTask}
        linkedSessionStates={linkedSessionStates}
        narrow={props.pushed === true}
        onSelectLinkedSession={selectInlineSession}
        {...(detail?.kind === 'ready' ? {
          linkedSessionsAttention: detail.linkedSessionsAttention,
          linkedSessionsPageState: detail.linkedSessionsPageState,
          onLoadMoreLinkedSessions: sessionSelection.onLoadMore,
        } : {})}
      />

      {pinned || publishTask ? null : actionRegion}
      {/* Without an action row (no workflow subject yet) the task's Status still leads its facts. */}
      {/* The task's Status keeps its own width at the start of the facts (lab t1 phone), never a bar. */}
      {sessionFocus || (actionRegionShown && !pinned) || task.lead === null ? null : task.lead()}
      {sessionFocus ? null : task.controls}
      {/* Without an action row there is no ⋯ to open the source's changes from: they stay under the facts. */}
      {sessionFocus || actionRegionShown ? null : sourceActions}
    </>
  );
  const headerLead = <Stack gap="small"><TriageDetailPageTitle />{headerContents}</Stack>;
  return props.lastKnown === true ? (
    <Stack gap="small">
      <TriageDetailHeaderView headerHosted={props.headerHosted} header={header} pin={props.pin}
        onClose={props.onClose} lastKnown />
      {actionRegion}
      {detail?.kind === 'unreachable' || readFailure !== undefined ? detailBody : <EmptyState
        titleKey="plugins.triage.surface.entryNotLoaded.heading"
        title="These details are not loaded"
        descriptionKey="plugins.triage.surface.entryNotLoaded.lastKnown"
        description="These are the last details this page loaded. The entry's current state has not been confirmed."
      />}
    </Stack>
  ) : (
    <Stack style={DETAIL_FILL_STYLE_V1}>
    {/* The Collection's detail body owns the edge (given `detailHeader`); the footer below spans the detail. */}
    <Stack gap="medium" style={DETAIL_FILL_STYLE_V1}>
      {headerInStory || headerInTask ? null : (
      <ScrollArea clipContentOverflow style={DETAIL_HEADER_SCROLL_STYLE_V1}>
      <Stack gap="small">{headerContents}</Stack>
      </ScrollArea>
      )}
      {/* An open task takes the story's place (the header keeps at most part of the pane), and Cancel or Save gives
          it back. The story stays mounted behind it, so the tab, scroll and source state it held return unchanged. */}
      <Stack style={openTask === null ? DETAIL_FILL_STYLE_V1 : DETAIL_PARKED_STYLE_V1}>
        {/* A pushed (phone) detail's title and facts lead the story and scroll away with it (lab merged-detail-*-phone). */}
        <TriageDetailPageLeadProvider lead={headerInStory ? headerLead : null}>
          {detailBody}
        </TriageDetailPageLeadProvider>
      </Stack>
      {openTask === null ? null : (
        <ScrollArea style={DETAIL_FILL_STYLE_V1} testID={TRIAGE_DETAIL_TASK_EDITOR_TEST_ID_V1}>
          <Stack gap="medium">{headerInTask ? headerLead : null}{openTask}</Stack>
        </ScrollArea>
      )}
    </Stack>
    {pinned && !publishTask ? <DetailsPaneFooter testID={TRIAGE_DETAIL_FOOTER_TEST_ID_V1}>{actionRegion}</DetailsPaneFooter> : null}
    </Stack>
  );
  };
  // The task's edit owner wraps the whole detail (keyed per entry instance): its Status leads the action row, its
  // relations are the story's chapters and its editor sits in the Notes chapter, so neither the action region nor the
  // story holds a second copy of its state.
  return (
    <TriageEditTaskScope key={`task-fields:${selected === null ? 'unavailable' : deriveTriageDetailMountInstanceKey(row.entryRef, selected.sourceInstanceId)}`}
      taskFields={props.exactRead?.taskFields}
      taskVersion={props.exactRead?.taskVersion}
      taskFieldChoices={props.exactRead?.taskFieldChoices}
      row={row} {...(detail?.kind === 'ready' ? { instance: detail.input.instance } : {})}
      linkedSessionIds={linkedSessionIds} relationRows={props.rows} relationRowsLoading={props.rowsLoading === true}
      disabled={detail?.kind !== 'ready'} reading={detail?.kind === 'reading'} onApplied={completePostMutation}>{(task) => {
      const detailBody = renderDetailBody(task);
      if (display === null || actionPresentation === null || selected === null) return renderDetail(null, task, detailBody);
      const actionKey = deriveTriageDetailMountInstanceKey(row.entryRef, selected.sourceInstanceId);
      // Custody belongs to the selected entry, not the header/footer where its controls happen to be placed.
      // A key cannot retain a component moved between those parents during a resize.
      return (
        <TriageEntryScopedActionRegion
          key={actionKey}
          reviewKey={workflowSubject === 'pullRequest' ? actionKey : undefined}
          target={props.target}
          actions={props.actions}
          workflowSubject={workflowSubject}
          {...(snapshot === undefined ? {} : { snapshot })}
          display={display}
          presentation={actionPresentation}
          linkedSessionIds={linkedSessionIds}
          onSessionLinked={rereadLinkedSessions}
          linkedSessions={header.linkedSessions}
          {...(snapshot?.pullRequestAutomation === undefined ? {} : { pullRequestAutomation: snapshot.pullRequestAutomation })}
          {...(selectedSessionId === null ? {} : { taskSessionId: selectedSessionId })}
          {...(comparisonRead === undefined ? {} : { comparisonRead })}
          {...(locator === undefined ? {} : { lastKnownLocator: locator })}
          {...(repository === undefined ? {} : { repository })}
          {...(reviewWorkspace === undefined ? {} : { reviewWorkspace })}
          sourceContributions={context.targetedContributions}
          reviewPreparation={reviewPreparation}
          {...(admittedReview === undefined ? {} : { review: { ...admittedReview,
            ...(snapshot?.reviewRevision?.headSha === undefined ? {} : { observedHead: snapshot.reviewRevision.headSha }) } })}
          sourceChangesOpen={sourceChangesOpen}
          actionsNavigation={actionsNavigation}
          {...(sourcePrimaryWrite === null ? {} : { sourcePrimaryWrite })}
          viewerIsAuthor={viewerIsAuthor}
          {...(sourceActions === undefined ? {} : { sourceActions, sourceLabel: header.sourceLabel })}
          {...(pinned || task.lead === null ? {} : { leading: task.lead })}
          compact={pinned}
          withoutRepository={isTask && repository === undefined}
          editTask={isTask && composition.kind === 'whole' ? null : task.edit}
          onAgentEntry={setAgentEntry}
          onReviewEntry={setManualReviewStart}
          {...(props.onEditAction === undefined ? {} : { onEditAction: props.onEditAction })}
        >{(actionRegion) => renderDetail(actionRegion, task, detailBody)}</TriageEntryScopedActionRegion>
      );
    }}</TriageEditTaskScope>
  );
}
