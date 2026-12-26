import { isWorkflowActionApprovalInvocationV1, isWorkflowAdmissionReviewInvocationV1, workflowAdmissionReviewIdV1 } from '@happier-dev/protocol/workflows/workflowRunStorageV1';
import { useSessionRecordingVisibility } from '@/hooks/session/useSessionListRecordingPrivacy';
import { useRoleEnginePresentation } from '@/components/roles/catalog/useRoleEnginePresentation';
import { useSideChat } from '@/components/sessions/sideChat/SideChatProvider';
import { openSideChatFromUi, presentSideChatOpenResult } from '@/components/sessions/sideChat/openSideChatFromUi';
import * as React from 'react';
import { useWaitingMachine } from '@/components/settings/machines/managed/useWaitingMachine';
import { readWorkflowRunOwnComputerHours, useWorkflowRunComputerStart } from '../presentation/useWorkflowRunComputerStart';
import { useManagedMachineInventory } from '@/components/settings/machines/managed/useManagedMachineInventory';
import { resolveManagedMachineWorkStatus } from '@/components/work/status/resolveWorkStatusTone';
import { View, type ColorValue } from 'react-native';
import { TechnicalDetailsDisclosure } from '@/components/ui/lists/TechnicalDetailsDisclosure';
import { useDestinationInstanceKey, useDestinationParams, useDestinationRouter, useDestinationVisibility } from '@/components/appShell/workspace/DestinationInstanceHost';
import { usePublishOpenWorkflowActivityRun } from '@/activity/source/openWorkflowActivityRuns';
import { PageHeader } from '@/components/ui/layout/PageHeader';
import { NavigationBackChromeProvider, useNavigationBackControl } from '@/components/ui/layout/NavigationBackChrome';
import { useAppShellColumn } from '@/components/navigation/shell/appRail/appShellColumnContext';
import { Stack } from '@/components/appShell/workspace/destinationRoute';
import { DefaultBackButton } from '@/components/navigation/Header';
import { usePageBackControl } from '@/components/ui/layout/usePageBackControl';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import type {
    JsonValue} from '@happier-dev/protocol/json/strictJsonValue';
import type {
    WorkflowAuthoredInputV1,
    WorkflowProgressEnvelopeV1,
    WorkflowInvocationRecoveryAvailabilityV1,
    WorkflowRunInvocationIndexV1,
    WorkflowRunSummaryV1} from '@happier-dev/protocol/workflows/workflowProgressV1';
import type {
    WorkflowReplayAgentOverrideV1} from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import type {
    WorkflowDefinitionV1,
} from '@happier-dev/protocol/workflows/workflowV1';
import type { WorkflowRunAcceptedContextV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { createWorkflowRunUsageAccumulatorV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { EXECUTION_RUN_PERMISSION_RESPOND_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isActionApprovalDeclinedErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ClipboardWriteResultSchema } from '@happier-dev/protocol/actions/clipboardActionFamily';
import { WorkflowResultContractSchema } from '@happier-dev/protocol/workflows/workflowV1';
import { parseWorkflowDefinitionRefV1, resolveBuiltinWorkflowDefinitionV1, prepareWorkflowRunStartV1 } from '@happier-dev/protocol/workflows';
import { readWorkflowPlanResult } from '@/sync/domains/workflows/workflowPlanReview';
import { canStartWorkflowAnotherRound, canStartWorkflowRunAgain } from '@/components/workflows/presentation/workflowLifecyclePresentation';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { canManageMachine } from '@/sync/domains/machines/canManageMachine';
import { resolveTriggerEditorHref } from '../triggers/triggerEditorDestination';

import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { PageLoadingRows } from '@/components/ui/layout/PageLoadingRows';
import { SurfaceFreshnessLine } from '@/components/ui/surfaces/SurfaceFreshnessLine';
import { Text } from '@/components/ui/text/Text';
import { createExecutionRunStartContentChip } from '@/components/sessions/runs/launcher/executionRunStartChips';
import { t } from '@/text';
import { getWorkflowContextChipDefinition } from '../workflowComposerControlPlacements';
import { projectWorkflowFlow } from '../flow/workflowFlowProjection';
import { workflowBlockReferenceLabel } from '@/sync/domains/workflows/workflowBlockLabel';
import { getStorage, useStorage, useActiveServerAccountScopeLifetime, useArtifact, useServerScopedMachine, useWorkflowRun } from '@/sync/domains/state/storage';
import { sync } from '@/sync/sync';
import { createFrontDoorActionExecute, requireActionSuccess } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { presentActionExecutionResult } from '@/sync/ops/actions/alertActionExecutionFailure';
import {
    isWorkflowInvocationFactOlder,
    refreshLoadedAttentionSpan,
    resolveVisibleWorkflowInvocations,
    selectWorkflowRunFirstFailedInvocation,
    selectWorkflowRunMemberInvocation,
    selectWorkflowRunWindowInvocations,
    workflowRunRowFromSummary,
} from '@/sync/store/domains/workflowRuns';
import { createWorkflowRunDetailActions, workflowRunDetailActions } from '@/sync/domains/workflows/workflowRunDetailActions';
import { workflowRunStoreKey, selectWorkflowInvocationOpened, selectWorkflowInvocationRecoveryAvailability } from '@/sync/store/domains/workflowRuns';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { publishOpenedWorkflowRunDetail, refreshWorkflowRunById } from '@/sync/engine/workflows/refreshWorkflowRun';
import { subscribeVisibleWorkflowRunListInvalidation } from '@/sync/domains/workflows/workflowRunListInvalidation';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerAccountScopesEqual, serverAccountScopeKeySuffix, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { Modal } from '@/modal';
import { useHostActivelyViewed } from '@/utils/runtime/useHostActivelyViewed';
import { useMountedRef } from '@/hooks/ui/useMountedRef';
import { useSessionDisplayTitles } from '@/utils/sessions/sessionDisplayTitle';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';

import {
    WorkflowRunContent,
    type WorkflowRunContentProps,
    type WorkflowRunDetailView,
    type WorkflowRunOperationKind,
} from '../run/WorkflowRunContent';
import { useWorkflowRunResultReview } from '../run/WorkflowRunReview';
import { resolveWorkflowRunReport } from '../run/workflowRunReport';
import { workflowHasCollectOutcomesPolicy, workflowRunMayProduceReview } from '../run/workflowRunReviewResult';
import {
    resolveWorkflowRecoveryChoices,
    isWorkflowWorkspaceUnavailableReason,
    projectWorkflowInvocationRecovery,
    projectWorkflowRunFailure,
    selectWorkflowRunFailureInvocation,
    requiresUncertainPriorEffectsAcknowledgement,
    type WorkflowRecoveryContinuation,
    type WorkflowRecoveryChoiceHandlers,
} from '../run/workflowRunDetailPresentation';
import { isTerminalWorkflowRunState, isWorkflowRunStopPending } from '../presentation/workflowLifecyclePresentation';
import { createWorkflowInvocationStructureProjector, projectUnconfirmedWorkflowWaitReview, projectWorkflowInvocationStructure, resolveWorkflowInvocationBlock, resolveWorkflowInvocationBlockContext } from '../run/workflowInvocationStructure';
import { SETTINGS_ROUTES } from '@/components/settings/catalog/routes';
import { hasWorkflowInvocationRequest } from '../run/workflowPermissionRequests';
import { useWorkflowRunPublicationRequests } from '../run/useWorkflowRunPublicationRequests';
import {
    buildWorkflowReviewedRunSeed,
    storeWorkflowReviewedRunSeed,
} from '@/sync/domains/workflows/workflowReviewedRunSeed';
import { storeWorkflowDebugRunSeed } from '@/sync/domains/workflows/workflowDebugRunSeed';
import { useWorkflowCompletionMoment } from '../run/useWorkflowCompletionMoment';
import { useWorkflowAnnouncements } from '../accessibility/useWorkflowAnnouncements';
import type { WorkflowAnnouncementTerminalKind } from '../accessibility/workflowAnnouncementSelection';
import {
    WORKFLOW_ATTENTION_LIFECYCLES,
    isWorkflowAttentionInvocation,
    summarizeWorkflowInvocationCoverage,
} from '@/components/workflows/presentation/workflowLifecyclePresentation';
import { WorkflowPendingRunStopButton } from '../run/WorkflowStartingLine';
import { useWorkflowRunNowController } from '../run/useWorkflowRunNowController';
import { useSaveRunAsWorkflow } from '../run/useSaveRunAsWorkflow';
import {
    useWorkflowRunComposerModal,
    type WorkflowRunComposerModalProps,
} from '../run/useWorkflowRunComposerModal';
import { projectAcceptedWorkflowRunTarget } from '../run/projectAcceptedWorkflowRunTarget';
import { walkWorkflowBlocks } from '@happier-dev/protocol/workflows/workflowDefinitionEditV1';
import { WorkflowRunAgentOverrideField, type WorkflowRunAgentChoice } from '../run/WorkflowRunAgentOverrideField';
import { WorkflowStartRefusal } from '../run/WorkflowStartRefusal';
import { useOpenExecutionRunDetails } from '@/components/sessions/runs/useOpenExecutionRunDetails';
import { useDeviceType } from '@/utils/platform/responsive';
import {
    nameMissingAgentProblem,
    resolveWorkflowProblemPresentation,
    type WorkflowProblemPresentation,
} from '@/components/workflows/presentation/workflowProblemPresentation';
import { readWorkflowInvocationId, readWorkflowRunId } from '@/sync/domains/workflows/workflowRunRoute';
import { useOpenProject } from '@/components/projects/useOpenProject';
import { writeClipboardStringFromUi } from '@/utils/ui/clipboard';
import { getMachineDisplayName, isMachineDisplayNamePending } from '@/utils/sessions/machineDisplayNames';
import { readManagedLaunchName } from '@/components/approvals/approvalReferenceReading';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { useMachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { normalizeResultPreview } from '../presentation/resultPreview';
import { useWorkflowRunSourceTitles } from '../presentation/useWorkflowRunSourceTitles';
import { formatWorkflowUsageLabel } from '../presentation/workflowUsagePresentation';
import {
    presentWorkflowRunTitle,
    resolveWorkflowRunDisplayName,
} from '../presentation/workflowRunDisplayName';
import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import type { ExecutionRunPromptResponse } from '@/components/tools/shell/permissions/executionRunPromptResponseTarget';
import { RunWorkNotifications } from '@/components/sessions/work/RunWorkNotifications';
import { useDetailsPaneAvailable } from '@/components/appShell/panes/details/detailsPaneAvailability';
import { createWorkflowDefinitionRoute, createWorkflowInvocationRoute, createWorkflowRunRoute, readWorkflowFailedStepEditIntent, readWorkflowRunTarget } from '@/sync/domains/workflows/workflowRunRoute';
import { WorkflowInvocationReview, type WorkflowInvocationReviewBuffers } from '../run/WorkflowInvocationReview';
import { runNamesItsPreset, WorkflowOccurrenceRunContent, WorkflowOccurrenceRunDetails } from '../run/WorkflowOccurrenceRunContent';
import { readSessionRouteServerId } from '@/hooks/session/sessionRouteServerScope';
import { useWorkflowPluginSource } from '../library/workflowLibraryReads';
import { glassSurfaceBackgroundColor } from '@/components/ui/glass/glassSurfacePaint';

/**
 * The exact managed Run route.
 *
 * It resolves its Run from the one Account-scoped `workflowRunsById` owner by
 * `runId`, so a deep link, a list tap, an agent result and the Automation
 * provenance wrapper all render one body. The screen owns route state only —
 * selected invocation, view, in-flight command — never a second lifecycle
 * interpretation.
 */

/** Accumulates optional terminal Run usage strictly from already-loaded invocation pages (no eager off-page fetches). */
function publishWorkflowRunUsageFromLoadedPages(
    runId: string,
    scope: Parameters<typeof workflowRunStoreKey>[1],
): void {
    const store = getStorage().getState();
    const key = workflowRunStoreKey(runId, scope);
    const summary = store.workflowRunsById[key]?.summary;
    const detail = store.workflowRunDetailsById[key];
    if (!detail || !isTerminalWorkflowRunState(detail.run.state) || (detail.usage ?? detail.run.usageSummary) !== undefined) return;
    if (summary?.revision !== detail.run.revision) return;
    const invocationEntry = store.workflowRunInvocationsByRunId[key];
    const history = invocationEntry?.history;
    if (!history?.loaded || history.nextCursor !== null || history.parentRevision !== detail.run.revision) return;
    const usage = createWorkflowRunUsageAccumulatorV1();
    for (const id of history.invocationIds) {
        const fact = invocationEntry.factsById[id];
        const progress = fact?.opened?.index.contentRevision === fact?.contentRevision
            ? fact?.opened?.progress : undefined;
        if (!progress) return;
        usage.add(progress);
    }
    const total = usage.read();
    if (total) {
        publishOpenedWorkflowRunDetail({ ...detail, usage: total }, scope);
    }
}

const styles = StyleSheet.create((theme) => ({
    // The page's paper, as the editor's page paints it (lab run-A): the Run is a document, not a canvas.
    root: {
        flex: 1,
        backgroundColor: glassSurfaceBackgroundColor(theme.colors.surface.base, 'content', true),
    },
    // In another page's pane the run sits on that pane's surface, not on a page canvas of its own.
    embeddedRoot: {
        flex: 1,
    },
    centered: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.space.s8,
        paddingHorizontal: theme.space.s16,
    },
    /** Quiet run notices (content unavailable, accepted while paused); Text paints no colour of its own. */
    notice: {
        color: theme.colors.text.secondary,
    },
}));

const EMPTY_PROGRESS_BY_INVOCATION_ID: ReadonlyMap<string, WorkflowProgressEnvelopeV1> = new Map();
function readStoredKnownProgressRevisions(
    runId: string,
    scope: ServerAccountScope,
): Readonly<{ knownProgressRevisions?: Readonly<Record<string, string>> }> {
    const factsById = getStorage().getState().workflowRunInvocationsByRunId[workflowRunStoreKey(runId, scope)]?.factsById;
    if (!factsById) return {};
    const revisions: Record<string, string> = {};
    let count = 0;
    for (const [id, fact] of Object.entries(factsById)) {
        if (fact.opened) {
            revisions[id] = fact.opened.index.contentRevision;
            count += 1;
        }
    }
    return count > 0 ? { knownProgressRevisions: revisions } : {};
}

type ActiveAccountScopeLifetime = NonNullable<ReturnType<typeof captureActiveServerAccountScopeLifetime>>;
type ExactInvocationResponse = Awaited<ReturnType<typeof workflowRunDetailActions.getInvocation>>;

type PendingPermissionDecision = Readonly<{
    accountLifetime: ActiveAccountScopeLifetime;
    contentIdentity: string;
    runId: string;
    invocationId: string;
    executionRunId: string;
    requestId: string;
}>;

const EMPTY_PERMISSION_DECISIONS: ReadonlyMap<string, PendingPermissionDecision> = new Map();
const EMPTY_PERMISSION_REQUEST_IDS: ReadonlySet<string> = new Set();
const NO_RECOVERY_AVAILABILITY: ReadonlyMap<string, WorkflowInvocationRecoveryAvailabilityV1> = new Map();
/** The page connects every choice of a failed step; which of them there are is the recovery owner's answer. */
const EVERY_RECOVERY_CHOICE: Required<WorkflowRecoveryChoiceHandlers> = {
    onContinuePrepared: true, onReattach: true, onRetrySameConversation: true, onRetryFreshAgent: true, onRetry: true,
    onRetryWithReplacement: true, onRestoreWorkspace: true, onStartReviewedNewRun: true, onRunWithAnotherAgent: true,
};

/**
 * The exact invocation read this screen has issued and not seen settle.
 *
 * The selected row keeps its last-known content visible while the read is in
 * flight, but no permission or recovery callback may act on it until the
 * matching response confirms it. This token is the issuing authority: only
 * the latest issued read for this Account, Run and selection may publish and
 * confirm, so a response that lost its race is ignored rather than
 * regressing fresher content or arming callbacks from superseded evidence.
 * The record id is the physical attempt's identity, so matching it plus a
 * parent revision at least as fresh as the issued one is the complete match.
 */
type PendingExactInvocationRead = Readonly<{
    contentIdentity: string;
    runId: string;
    invocationId: string;
    revision: number;
    contentRevision: string | null;
}>;

/**
 * The one durable Run operation this screen has issued and not seen settle.
 *
 * Every durable operation — pause, resume, cancel, retry, continuation,
 * reattach, workspace restoration, deletion — carries the Run's
 * `expectedRevision`, so two in flight at once are a currentness race the
 * person did not ask for. This token is the mutex: it is taken at issuance,
 * scoped to the exact Account and Run it was issued for, and released only by
 * the operation that took it. A settlement that arrives after the token moved
 * on belongs to nobody on screen and cannot overwrite a newer result.
 */
type PendingRunOperation = Readonly<{
    kind: WorkflowRunOperationKind;
    contentIdentity: string;
    controller?: AbortController;
}>;

/**
 * A continuation page that could not be appended, for exactly one Account, Run
 * and window.
 *
 * It is presentation state, not a durable Run operation failure: the window
 * keeps every row it already read and the cursor Retry needs, so Retry asks for
 * the same next page again rather than reloading the Run. Routed through
 * `controlError` it borrowed the outcome region's voice, outlived the page it
 * described and was cleared by the next unrelated control — this is the same
 * shape the Workflows library reads use (`workflowLibraryReads`). Keying
 * it by the content identity is what retires it with everything else private to
 * this Run when the Account or the Run changes.
 */
type WorkflowRunPagingFailure = Readonly<{
    contentIdentity: string;
    window: 'history' | 'attention';
}>;

/** Names the step a sent Agent swap applies to, from the same frozen graph the request was built from. */
function describeReplayOverrideStep(
    definition: WorkflowDefinitionV1 | null,
    acceptedContext: WorkflowRunAcceptedContextV1 | null,
    override: Pick<WorkflowReplayAgentOverrideV1, 'sourceKey' | 'blockId'>,
): string {
    const owner = override.sourceKey === '$root' ? definition : acceptedContext?.frozenChildren[override.sourceKey] ?? null;
    const block = owner ? walkWorkflowBlocks(owner.blocks).find((candidate) => candidate.id === override.blockId) : undefined;
    return block ? workflowBlockReferenceLabel(block) : override.blockId;
}

function firstParam(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

/**
 * The exact identity of a permission request.
 *
 * The daemon settles a request against its execution Run, so a request id is
 * unique only inside that Run. Keying the decision by both is what keeps a
 * withdrawn control — and its settlement — attached to the request the person
 * actually answered rather than a same-named one on another attempt.
 */
function permissionRequestKey(executionRunId: string, requestId: string): string {
    return `${executionRunId}\u0000${requestId}`;
}

function isDefinitivePermissionDecisionPreIssuanceResponse(response: Readonly<{
    ok: boolean;
    errorCode?: string;
}>): boolean {
    if (response.ok) return false;
    return response.errorCode === 'execution_run_target_unavailable'
        || response.errorCode === 'execution_run_invalid_question_answer';
}

function resolveAnnouncementTerminal(
    state: WorkflowRunSummaryV1['state'],
    knownFailure: boolean,
): WorkflowAnnouncementTerminalKind | null {
    switch (state) {
        case 'succeeded': return knownFailure ? 'completed_with_failures' : 'completed';
        case 'failed': return 'failed';
        case 'outcome_uncertain': return 'outcome_uncertain';
        case 'paused': return 'paused';
        case 'interrupted': return 'interrupted';
        default: return null;
    }
}

/**
 * The page a Run's own states (loading, not found, failed) sit on. Its header is what publishes Back
 * to the navigation chrome (or draws it on wide layouts), so a Run that no longer exists is never a
 * dead end. A pane that hosts the Run (`embedded`) owns Back itself and draws no header.
 */
function RunStateFrame(props: Readonly<{ embedded: boolean; title?: string; testID?: string; children: React.ReactNode }>): React.ReactElement {
    return (
        <View testID={props.testID} style={props.embedded ? styles.embeddedRoot : styles.root}>
            {props.embedded ? null : <PageHeader testID="workflow-run-state-header" title={props.title ?? t('workflows.run.title')} alwaysShowBack />}
            {props.children}
        </View>
    );
}

export function WorkflowRunScreen(props: Readonly<{
    /**
     * Hosted inside another page's pane (the Inbox's detail): the run draws on the pane's own
     * surface and leaves the host route's header alone; the pane owns Back.
     */
    embedded?: boolean;
    acknowledgeFailure?: boolean;
}> = {}): React.ReactElement {
    const router = useDestinationRouter();
    const params = useDestinationParams<{ runId?: string | string[]; invocationId?: string | string[]; serverId?: string | string[];
        target?: string | string[]; automationId?: string | string[] }>();
    const target = readWorkflowRunTarget(params);
    const hostActivelyViewed = useHostActivelyViewed();
    const destinationVisible = useDestinationVisibility();
    const activelyViewed = hostActivelyViewed && destinationVisible;
    const runId = target?.runId ?? null;
    const invocationId = readWorkflowInvocationId(firstParam(params.invocationId));
    const serverId = firstParam(params.serverId);
    const title = t('workflows.run.title');
    const onBack = React.useCallback(() => {
        if (runId !== null && invocationId !== null) router.replace(createWorkflowRunRoute(runId, serverId) as never);
        else safeRouterBack({ router, fallbackHref: '/workflows' });
    }, [invocationId, router, runId, serverId]);
    const headerLeft = React.useCallback(({ tintColor }: Readonly<{ tintColor?: ColorValue }>) => (
        <DefaultBackButton testID="workflow-run-back" tintColor={tintColor} onPress={onBack} />
    ), [onBack]);
    // A hosted destination has no Expo header: its Back belongs in the page header's own slot, on
    // the title line, rather than trailing among the header actions (the Workflow editor does the same).
    const hosted = useDestinationInstanceKey() !== null && props.embedded !== true;
    const inheritedBack = useNavigationBackControl();
    const pageBack = usePageBackControl('workflow-run-back', onBack);
    const columnVisible = useAppShellColumn().columnVisible && props.embedded !== true;
    const options = React.useMemo(() => hosted ? { headerTitle: title } : { headerTitle: title, headerLeft }, [headerLeft, hosted, title]);
    return <>
        {props.embedded ? null : <Stack.Screen options={options} />}
        {/* Beside the visible Workflows column, which already lists the Runs, the page has no Back of its
            own (as the editor): the column is where you came from (lab run-A). */}
        <NavigationBackChromeProvider control={columnVisible ? null : hosted ? pageBack : inheritedBack}>
            {target?.kind === 'occurrence' ? <WorkflowOccurrenceRunContent target={target} serverId={readSessionRouteServerId(params)} active={activelyViewed}
                renderManagedRun={({ runId: managedRunId, occurrenceDetails, conversationTrigger }) => <WorkflowRunBody runId={managedRunId}
                    occurrenceDetails={occurrenceDetails} originConversationTrigger={conversationTrigger} onCloseInvocation={onBack} embedded={props.embedded === true}
                    acknowledgeFailure={props.acknowledgeFailure !== false} />} />
                : target === null ? <RunStateFrame embedded={props.embedded === true}>
                    <View style={styles.centered}><SurfaceStateCard testID="workflow-run-unavailable" kind="unavailable"
                        title={t('workflows.destination.history.loadFailedTitle')} reason={t('workflows.destination.history.loadFailedBody')} /></View>
                </RunStateFrame> : <WorkflowRunBody onCloseInvocation={onBack} embedded={props.embedded === true} acknowledgeFailure={props.acknowledgeFailure !== false} />}
        </NavigationBackChromeProvider>
    </>;
}

const selectMachineId = (machine: Machine | null): string | null => machine?.id ?? null;
const selectMachineConfirmedUnmanaged = (machine: Machine | null): boolean => machine?.managedMachineRef === null;
const selectMachineRevokedAt = (machine: Machine | null) => machine?.revokedAt;
const selectMachineHomeDir = (machine: Machine | null): string | null => machine?.metadata?.homeDir ?? null;

function WorkflowRunBody(props: Readonly<{ runId?: string; occurrenceDetails?: (run: WorkflowRunSummaryV1) => React.ReactNode;
    originConversationTrigger?: WorkflowRunContentProps['originConversationTrigger']; onCloseInvocation: () => void; embedded?: boolean; acknowledgeFailure: boolean }>): React.ReactElement {
    const openExecutionRunDetails = useOpenExecutionRunDetails();
    const { theme } = useUnistyles();
    // On a phone each section already stands on the page text inset, which meets the header's Back (NF-32): no
    // second inset outside it.
    const phone = useDeviceType() === 'phone';
    const contentStyle = React.useMemo(() => ({
        paddingHorizontal: phone ? 0 : theme.space.s16,
        paddingVertical: theme.space.s16,
        gap: theme.space.s16,
    }), [phone, theme.space.s16]);
    const mountedRef = useMountedRef();
    const router = useDestinationRouter();
    const openProject = useOpenProject();
    const hostActivelyViewed = useHostActivelyViewed();
    const destinationVisible = useDestinationVisibility();
    const activelyViewed = hostActivelyViewed && destinationVisible;
    // Inside another pane the Run opens no details column of its own: a step opens its own page.
    const sidePanesAvailable = useDetailsPaneAvailable();
    const detailsPaneAvailable = sidePanesAvailable && props.embedded !== true;
    const params = useDestinationParams<{ runId?: string | string[]; invocationId?: string | string[]; serverId?: string | string[];
        editFailedStep?: string | string[] }>();
    const runId = props.runId ?? readWorkflowRunId(firstParam(params.runId));
    const requestedInvocationId = readWorkflowInvocationId(firstParam(params.invocationId));
    const editFailedStep = readWorkflowFailedStepEditIntent(params);
    const exactServerId = firstParam(params.serverId);
    const activeLifetime = useActiveServerAccountScopeLifetime();
    const { binding } = useServerCredentialAccountScopeBinding(exactServerId ?? null);
    const accountLifetime = exactServerId ? binding : activeLifetime;
    const workflowRunDetailActions = React.useMemo(() => createWorkflowRunDetailActions({ accountLifetime }), [accountLifetime]);
    const [executeUiAction] = React.useState(() => createFrontDoorActionExecute());
    // Run again (reviewed, possibly with another Agent) and Another round are different requests,
    // so each keeps its own pending identity: pressing one never re-sends the other.
    const runNow = useWorkflowRunNowController(accountLifetime, `replay:${runId ?? ''}`);
    const anotherRoundStart = useWorkflowRunNowController(accountLifetime, `another-round:${runId ?? ''}`);
    const activeAccountScope = accountLifetime?.scope ?? null;
    const accountScopeKey = activeAccountScope === null
        ? null
        : serverAccountScopeKeySuffix(activeAccountScope);

    // The map key binds the viewer's Home/Account; private controls still wait for this
    // mounted reader's exact observation, including after credential renewal.
    //
    // Ownership is the Account *and* the Run, because this screen stays mounted
    // across a Run change. Keyed on the Account alone, everything private below
    // — definition, accepted context, result, progress, attention rows, the
    // selection and the acknowledgement — stayed on screen from the previous Run
    // and combined with the next Run's already-cached lifecycle row, which is
    // how Run A's steps and actions appeared under Run B's status.
    const cachedRow = useWorkflowRun(runId, { enabled: accountLifetime?.isCurrent() === true, scope: activeAccountScope });
    usePublishOpenWorkflowActivityRun(activelyViewed ? cachedRow : null, accountLifetime);
    const contentIdentity = `${accountScopeKey ?? ''}\u0000${runId ?? ''}`;
    const contentIdentityRef = React.useRef(contentIdentity);
    contentIdentityRef.current = contentIdentity;
    const isContentIdentityCurrent = React.useCallback(
        (expectedIdentity: string) => mountedRef.current && contentIdentityRef.current === expectedIdentity,
        [mountedRef],
    );
    const [contentScopeKey, setContentScopeKey] = React.useState<string | null>(null);
    const reviewBuffers = useStorage((state) => state.getWorkflowRunReviewBuffers(runId ?? '', activeAccountScope));
    // The review card retires after Use; its confirmation belongs to the Run.
    const [acceptedReview, setAcceptedReview] = React.useState<Readonly<{ contentIdentity: string; invocationId: string }> | null>(null);
    const contentScopeKeyRef = React.useRef(contentScopeKey);
    contentScopeKeyRef.current = contentScopeKey;
    const [firstFailedInvocationResolution, setFirstFailedInvocationResolution] = React.useState<'loading' | 'resolved' | 'error'>('loading');
    const firstFailedReadRef = React.useRef<AbortController | null>(null);
    const detail = cachedRow?.detail;
    const observedSource = detail?.acceptedContext?.source;
    const observedSourceArtifactId = cachedRow?.summary?.sourceArtifactId ?? (
        observedSource?.kind === 'saved' || observedSource?.kind === 'automation'
            ? observedSource.definitionId ?? null
            : null
    );
    // Revocation clears private content, but this mounted Run still demands
    // its admitted source's grant changes. Retain only that routing identity.
    const demandedSourceRef = React.useRef({ contentIdentity, sourceArtifactId: observedSourceArtifactId });
    if (demandedSourceRef.current.contentIdentity !== contentIdentity || observedSourceArtifactId !== null) {
        demandedSourceRef.current = { contentIdentity, sourceArtifactId: observedSourceArtifactId };
    }
    const demandedSourceArtifactId = demandedSourceRef.current.sourceArtifactId;
    const definition = detail?.definition ?? null;
    const acceptedContext = detail?.acceptedContext ?? null;
    const result = detail?.result;
    const finalOutputInvocationId = detail?.finalOutputInvocationId ?? null;
    const resolvedUsage = detail?.usage ?? detail?.run.usageSummary;
    const usageLabel = resolvedUsage === undefined ? null : formatWorkflowUsageLabel(resolvedUsage, {
        tokens: t('usage.tokens'), input: t('usage.tokenMix.input'), output: t('usage.tokenMix.output'),
    });
    /** How many attention pages produced the loaded span; bounds the background refresh. */
    const attentionPageCountRef = React.useRef(0);
    const attentionRefreshNeededRef = React.useRef(true);
    // Private content and its row token are one exact observation, never
    // separately refreshed maps that could arm a new row with an old blob.
    const runInvocationsStoreKey = activelyViewed && runId ? workflowRunStoreKey(runId, activeAccountScope) : null;
    const runInvocationsScope = React.useMemo(
        () => ({ workflowRunInvocationsByRunId: runInvocationsStoreKey ? [runInvocationsStoreKey] as const : [] as readonly string[] }),
        [runInvocationsStoreKey],
    );
    const storedInvocations = useStorage((state) => (runInvocationsStoreKey ? state.workflowRunInvocationsByRunId[runInvocationsStoreKey] ?? null : null), runInvocationsScope);
    const invocationFacts = storedInvocations?.factsById ?? null;
    const invocationEvidenceById = React.useMemo(() => new Map(Object.entries(invocationFacts ?? {}).flatMap(
        ([id, fact]) => fact.opened ? [[id, fact.opened] as const] : [],
    )), [invocationFacts]);
    const progressByInvocationId = React.useMemo(() => new Map(
        [...invocationEvidenceById].map(([id, evidence]) => [id, evidence.progress]),
    ), [invocationEvidenceById]);
    const readRecoveryAvailabilityById = React.useMemo(() => {
        const next = new Map<string, WorkflowInvocationRecoveryAvailabilityV1>();
        for (const id of invocationEvidenceById.keys()) {
            const availability = selectWorkflowInvocationRecoveryAvailability(storedInvocations, id);
            if (availability) next.set(id, availability);
        }
        return next;
    }, [invocationEvidenceById, storedInvocations]);
    const [loadState, setLoadState] = React.useState<'loading' | 'ready' | 'failed'>('loading');
    const [readProblem, setLoadProblem] = React.useState<WorkflowProblemPresentation | null>(null);
    /**
     * Asking for the Run again.
     *
     * A failed first read is not proof the Run is gone, and the person had no
     * way to ask again: the effect only re-runs when the Account, the Run or the
     * cached revision changes, none of which a transport failure produces. This
     * is the same explicit attempt counter the editor and Session adapters use.
     */
    const [loadAttempt, setLoadAttempt] = React.useState(0);
    const [invocationInvalidationToken, setInvocationInvalidationToken] = React.useState(0);
    const summaryInvalidationRef = React.useRef<'materialized' | 'refresh' | null>(null);
    const [view, setView] = React.useState<WorkflowRunDetailView>('flow');
    // Undefined has not chosen a step yet; null is the person's explicit close.
    const [invocationSelection, setSelectedInvocationId] = React.useState<string | null | undefined>(requestedInvocationId ?? undefined);
    const followedOpeningIdRef = React.useRef<string | undefined>(undefined);
    const selectInvocation = React.useCallback((invocationId: string) => {
        followedOpeningIdRef.current = undefined;
        setSelectedInvocationId(invocationId);
        if (!detailsPaneAvailable && requestedInvocationId === null && runId !== null) {
            router.push(createWorkflowInvocationRoute(runId, invocationId, activeAccountScope?.serverId) as never);
        }
    }, [activeAccountScope?.serverId, detailsPaneAvailable, requestedInvocationId, router, runId]);
    const selectedInvocationId = invocationSelection ?? null;
    const [pendingOperation, setPendingOperation] = React.useState<PendingRunOperation | null>(null);
    /**
     * The issuing authority for the mutex. Two presses can land in one frame,
     * so a guard reading rendered state would admit both; the ref refuses the
     * second before anything is sent.
     */
    const pendingOperationRef = React.useRef<PendingRunOperation | null>(null);
    React.useEffect(() => () => pendingOperationRef.current?.controller?.abort(), []);
    const [loadingMoreInvocations, setLoadingMoreInvocations] = React.useState(false);
    const [loadingMoreAttention, setLoadingMoreAttention] = React.useState(false);
    /**
     * The attention continuation this screen has issued and not seen settle.
     *
     * Two presses land in one frame, so a guard reading rendered state would
     * admit both and send the same cursor twice — two responses merging the
     * same rows and racing each other's `nextCursor`. This is the same token
     * mutex the durable Run operations use: it is taken at issuance and
     * released only by the request that took it.
     */
    const pendingAttentionPageRef = React.useRef<object | null>(null);
    const [pagingFailure, setPagingFailure] = React.useState<WorkflowRunPagingFailure | null>(null);
    const [controlError, setControlError] = React.useState<WorkflowProblemPresentation | null>(null);
    /**
     * A cancellation this screen submitted and the canonical owner accepted.
     *
     * It covers the window before the invocation index reports the durable
     * `cancel_requested` rows; from then on that index is the authority and
     * this only agrees with it.
     */
    const [cancelRequestReceipt, setCancelRequestReceipt] = React.useState(false);
    /**
     * The permission decisions this screen has sent and not seen settle.
     *
     * The mirror ref is the issuing authority: two presses land in one frame,
     * so a guard reading rendered state would let the opposite decision race
     * the one already in flight. Nothing is settled here — the machine's
     * execution owner records the answer and the canonical read reports it.
     */
    const [pendingPermissionDecisions, setPendingPermissionDecisions] = React.useState<ReadonlyMap<string, PendingPermissionDecision>>(EMPTY_PERMISSION_DECISIONS);
    const pendingPermissionDecisionsRef = React.useRef(pendingPermissionDecisions);
    /** The latest exact invocation read; older responses belong to nobody on screen. */
    const exactInvocationRequestRef = React.useRef<PendingExactInvocationRead | null>(null);
    const [selectedReadUnavailable, setSelectedContentUnavailable] = React.useState(true);
    const [selectedReadPending, setSelectedReadPending] = React.useState(true);
    const [selectedReadProblem, setSelectedReadProblem] = React.useState<WorkflowProblemPresentation | null>(null);
    const [runAgainInputOpen, setRunAgainInputOpen] = React.useState(false);
    const [runAgainAgentOverride, setRunAgainAgentOverride] = React.useState<
        (Pick<WorkflowReplayAgentOverrideV1, 'sourceKey' | 'blockId'> & { engine?: WorkflowRunAgentChoice; step: string }) | null
    >(null);
    const [runAgainValues, setRunAgainValues] = React.useState<Readonly<Record<string, JsonValue | undefined>>>({});
    const [runAgainRawTextValues, setRunAgainRawTextValues] = React.useState<Readonly<Record<string, string>>>({});
    /**
     * The exact attempt whose unknown prior effects the person acknowledged.
     * Both the row and content revision are pinned, so a newer publication or
     * a different invocation cannot silently inherit this acknowledgement.
     */
    const [acknowledgedUncertainInvocation, setAcknowledgedUncertainInvocation] = React.useState<Readonly<{
        recordId: string;
        contentRevision: string;
    }> | null>(null);
    /**
     * What the last completed load observed, so a background invalidation knows
     * whether it still has to open the Run's private half at all.
     */
    const loadedDetailRef = React.useRef<Readonly<{
        contentIdentity: string;
        revision: number | null;
        terminal: boolean;
    }> | null>(null);
    /**
     * The lifecycle each invocation had at the last committed observation, and
     * whether announcements have a baseline yet. Both belong to one Run: carried
     * across a Run change they turn B's first load into "these rows just changed".
     */
    const [previousLifecyclesRef] = React.useState<{ current: ReadonlyMap<string, string> }>(() => ({ current: new Map() }));
    const [announcementsEnabled, setAnnouncementsEnabled] = React.useState(false);

    /**
     * A different Run (or Account) takes over this mounted screen immediately.
     *
     * Withdrawing during render rather than when the next read resolves is the
     * whole point: between navigation and that response there is a window where
     * the previous Run's private detail would otherwise be rendered beside the
     * new Run's cached lifecycle row, and its still-live actions would address
     * the new Run.
     */
    const [observedContent, setObservedContent] = React.useState(() => ({ identity: contentIdentity, lifetime: accountLifetime }));
    if (observedContent.identity !== contentIdentity || observedContent.lifetime !== accountLifetime) {
        setObservedContent({ identity: contentIdentity, lifetime: accountLifetime });
        setContentScopeKey(null);
        contentScopeKeyRef.current = null;
        attentionPageCountRef.current = 0;
        // Nothing about the next Run is confirmed yet; the exact read marks
        // it so before requesting rather than exposing armed callbacks for a
        // frame beside the new Run's cached lifecycle row.
        exactInvocationRequestRef.current = null;
        setSelectedContentUnavailable(true);
        setSelectedReadPending(true);
        setSelectedReadProblem(null);
        setLoadProblem(null);
        pendingOperationRef.current?.controller?.abort();
        pendingOperationRef.current = null;
        setPendingOperation(null);
        setControlError(null);
        setCancelRequestReceipt(false);
        setPendingPermissionDecisions(EMPTY_PERMISSION_DECISIONS);
        pendingPermissionDecisionsRef.current = EMPTY_PERMISSION_DECISIONS;
        setLoadingMoreInvocations(false);
        pendingAttentionPageRef.current = null;
        setLoadingMoreAttention(false);
        setPagingFailure(null);
        setRunAgainInputOpen(false);
        setRunAgainValues({});
        setRunAgainRawTextValues({});
        setAcknowledgedUncertainInvocation(null);
        setSelectedInvocationId(requestedInvocationId ?? undefined);
        setView('flow');
        setLoadState('loading');
        setFirstFailedInvocationResolution('loading');
        previousLifecyclesRef.current = new Map();
        loadedDetailRef.current = null;
        setAnnouncementsEnabled(false);
    }

    // The Run's one invocation fact map and the windows over it (03 §6.2); this
    // screen holds no fact copies, only route paging state.
    const sideChat = useSideChat();
    const contentBelongsToActiveScope = accountLifetime?.isCurrent() === true && contentScopeKey === contentIdentity;
    const visibleInvocations = contentBelongsToActiveScope ? storedInvocations : null;
    const invocationWindow = visibleInvocations?.history ?? null;
    const attentionNextCursor = visibleInvocations?.attention.nextCursor ?? null;

    const observedRevision = cachedRow?.summary?.revision ?? null;
    const observedTerminal = cachedRow?.summary === undefined || cachedRow.summary === null
        ? false
        : isTerminalWorkflowRunState(cachedRow.summary.state);
    /**
     * A revision this screen has published but not yet read.
     *
     * The load cannot simply depend on the shared row's revision: its own read
     * writes that row, so the first load would immediately retire itself and
     * start over. Until a load records what it observed there is nothing to
     * refresh — the load in progress is what will read it — and once one has,
     * only a revision it has not seen re-triggers the effect.
     */
    const loadedDetail = loadedDetailRef.current;
    const pendingRefreshRevision = loadedDetail !== null
        && loadedDetail.contentIdentity === contentIdentity
        && loadedDetail.revision !== observedRevision
        ? observedRevision
        : null;

    React.useEffect(() => {
        if (!activelyViewed || runId === null) return;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        summaryInvalidationRef.current = 'refresh';
        const unsubscribe = subscribeVisibleWorkflowRunListInvalidation({
            lifetime,
            runId,
            sourceArtifactId: demandedSourceArtifactId,
            // Detail is demanded even while its first read is in flight. A
            // row wake must retire that read rather than publish stale facts.
            isVisibleWindowLoaded: () => true,
            readNotCurrent: () => loadedDetailRef.current?.contentIdentity !== contentIdentity,
            invalidate: ({ summaryCurrent, attentionUnchanged }) => {
                summaryInvalidationRef.current = summaryCurrent ? 'materialized' : 'refresh';
                if (!attentionUnchanged) attentionRefreshNeededRef.current = true;
                setInvocationInvalidationToken((token) => token + 1);
            },
        });
        return () => { summaryInvalidationRef.current = null; unsubscribe(); };
    }, [accountLifetime, activeLifetime, accountScopeKey, activelyViewed, runId, demandedSourceArtifactId]);

    React.useEffect(() => () => {
        firstFailedReadRef.current?.abort();
    }, [accountLifetime, activeLifetime, activelyViewed, contentIdentity, loadAttempt]);

    React.useEffect(() => {
        if (!activelyViewed || runId === null) return;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        // This observation belongs to one invalidation, never a later focus or retry.
        const summaryInvalidation = summaryInvalidationRef.current;
        summaryInvalidationRef.current = null;
        // Recording a completed revision clears pendingRefreshRevision. That
        // transition acknowledges the load; it is not another read request.
        if (summaryInvalidation === null && pendingRefreshRevision === null
            && loadedDetail?.contentIdentity === contentIdentity) return;
        if (summaryInvalidation !== 'materialized' || pendingRefreshRevision !== null) attentionRefreshNeededRef.current = true;
        const requestScopeKey = contentIdentity;
        /**
         * A background invalidation restates what changed; it does not reopen
         * the Run.
         *
         * The private half of Run detail is frozen at admission — definition,
         * accepted context, inputs — except for the result, its exact producer
         * and usage, which a Run writes once when it settles. Re-reading all of
         * it on every revision bump made an ordinary progress update scan and
         * decrypt the whole Run, and replaced the loaded index pages with their
         * first page. An Account wake can precede its summary read, so the
         * demanded background load confirms the shared summary through its
         * canonical lean refresh owner unless catch-up already published it
         * or that newer shared row is what triggered this load.
         */
        const isBackgroundRefresh = loadedDetail !== null && loadedDetail.contentIdentity === contentIdentity
            && getStorage().getState().workflowRunDetailsById[workflowRunStoreKey(runId, lifetime.scope)] !== undefined;
        let cancelled = false;
        let failureReadOwnsController = false;
        const controller = new AbortController();
        const retirement = lifetime.onRetire(() => controller.abort());
        setLoadProblem(null);
        setLoadState((current) => (
            contentScopeKeyRef.current === requestScopeKey && current === 'ready'
                ? current
                : 'loading'
        ));
        if (!isBackgroundRefresh) setFirstFailedInvocationResolution('loading');

        void (async () => {
            try {
                const retainedFacts = isBackgroundRefresh
                    ? getStorage().getState().workflowRunInvocationsByRunId[workflowRunStoreKey(runId, lifetime.scope)]?.factsById
                    : undefined;
                const knownProgress = isBackgroundRefresh ? readStoredKnownProgressRevisions(runId, lifetime.scope) : {};
                const readHistory = () => workflowRunDetailActions.listInvocations({
                    runId, includeContent: true, ...knownProgress,
                }, controller.signal);
                const readAttentionSpan = () => refreshLoadedAttentionSpan({
                    listPage: ({ cursor }) => workflowRunDetailActions.listInvocations({
                        runId,
                        ...(cursor === undefined ? {} : { cursor }),
                        lifecycles: WORKFLOW_ATTENTION_LIFECYCLES,
                        includeContent: true,
                        ...knownProgress,
                    }, controller.signal),
                    previousPageCount: Math.max(1, attentionPageCountRef.current),
                    signal: controller.signal,
                });
                const terminalBackgroundRefresh = isBackgroundRefresh && loadedDetail.terminal === true;
                const backgroundHistory = isBackgroundRefresh && !terminalBackgroundRefresh ? readHistory() : undefined;
                const backgroundAttention = isBackgroundRefresh && !terminalBackgroundRefresh && attentionRefreshNeededRef.current
                    ? readAttentionSpan() : null;
                void backgroundHistory?.catch(() => undefined);
                void backgroundAttention?.catch(() => undefined);
                const knownTerminalTransition = isBackgroundRefresh && loadedDetail.terminal === false && observedTerminal;
                if (isBackgroundRefresh && !knownTerminalTransition && summaryInvalidation !== 'materialized'
                    && (summaryInvalidation === 'refresh' || pendingRefreshRevision === null)) {
                    await refreshWorkflowRunById(runId, { signal: controller.signal, fence: lifetime, accountLifetime: lifetime });
                    if (cancelled || !lifetime.isCurrent() || !isContentIdentityCurrent(requestScopeKey)) return;
                }
                const readStoredRow = () => getStorage().getState().workflowRunsById[workflowRunStoreKey(runId, lifetime.scope)];
                const readStoredSummary = () => readStoredRow()?.summary;
                const isAdmissionHold = (run: WorkflowRunSummaryV1 | null | undefined) => run?.state === 'waiting_for_review'
                    && run.heldStep?.invocationId === workflowAdmissionReviewIdV1(runId);
                let refreshedSummary = readStoredSummary();
                const summaryTerminal = refreshedSummary === undefined || refreshedSummary === null
                    ? observedTerminal
                    : isTerminalWorkflowRunState(refreshedSummary.state);
                if (terminalBackgroundRefresh && summaryTerminal
                    && refreshedSummary?.revision === loadedDetail.revision
                    && getStorage().getState().workflowRunInvocationsByRunId[workflowRunStoreKey(runId, lifetime.scope)]?.history.loaded === true) {
                    setLoadState('ready');
                    return;
                }
                firstFailedReadRef.current?.abort();
                const needsExactDetail = !isBackgroundRefresh
                    || (summaryTerminal && loadedDetail?.terminal === false);
                let admissionHeld = isAdmissionHold(refreshedSummary);
                // Its row already says everything about a Run that ended before anything was sealed for it.
                let nothingToOpen = false;
                const exactRead = needsExactDetail && !admissionHeld
                    ? workflowRunDetailActions.getRun(runId, controller.signal, undefined, { workflowRunUsageMode: 'summary_only' })
                    : null;
                const coldHistory = isBackgroundRefresh ? undefined : readHistory();
                // Observe an early history rejection while the exact read still owns error presentation.
                void coldHistory?.catch(() => undefined);
                const detail = exactRead === null ? null : await exactRead.catch(async (error: unknown) => {
                    const code = error instanceof WorkflowActionError ? error.code : null;
                    if (code !== 'custody_pending' && code !== 'content_unavailable') {
                        // Its row still says which Run failed and on which computer; the refusal says why.
                        if (code === 'target_unavailable' && !refreshedSummary) await refreshWorkflowRunById(runId,
                            { signal: controller.signal, fence: lifetime, accountLifetime: lifetime }).catch(() => undefined);
                        throw error;
                    }
                    await refreshWorkflowRunById(runId, { signal: controller.signal, fence: lifetime, accountLifetime: lifetime });
                    refreshedSummary = readStoredSummary();
                    admissionHeld = code === 'custody_pending' && isAdmissionHold(refreshedSummary);
                    nothingToOpen = code === 'content_unavailable' && !!refreshedSummary && readStoredRow()?.metadata === null;
                    if (!admissionHeld && !nothingToOpen) throw error;
                    return null;
                });
                if (cancelled || !lifetime.isCurrent() || !isContentIdentityCurrent(requestScopeKey)) return;
                if (detail !== null) {
                    // The body lands in the one shared owner; this screen keeps no copy.
                    //
                    // An opened accepted context that carries no authored title
                    // is an untitled Run, not private content this device could
                    // not open: the sparse metadata sidecar omits the key when
                    // the snapshot is readable but unnamed, and projecting that
                    // as `unavailable` locked a perfectly readable Run in the
                    // collection and in every Session card that reads the same row.
                    publishOpenedWorkflowRunDetail(detail, lifetime.scope);
                    setContentScopeKey(requestScopeKey);
                }

                // What this pass actually observed, which is the read's own
                // answer whenever it opened the Run. Recording the revision the
                // render happened to hold would leave the ref behind the row it
                // just published and make the next render repeat the whole load.
                if (admissionHeld || nothingToOpen) setContentScopeKey(requestScopeKey);
                const observedState = detail === null
                    ? { revision: refreshedSummary?.revision ?? observedRevision, terminal: summaryTerminal }
                    : { revision: detail.run.revision, terminal: isTerminalWorkflowRunState(detail.run.state) };

                const resolveHistoryPage = async (pending: ReturnType<typeof readHistory> | undefined) => {
                    if (pending === undefined) return readHistory();
                    const page = await pending;
                    // A first page that raced a newer Run revision needs a fresh cursor and rows.
                    const expectedRevision = detail?.run.revision ?? refreshedSummary?.revision;
                    if (expectedRevision !== undefined && page.parentRevision < expectedRevision
                        && !cancelled && lifetime.isCurrent() && isContentIdentityCurrent(requestScopeKey)) return readHistory();
                    return page;
                };
                const historyPromise = resolveHistoryPage(coldHistory ?? backgroundHistory);
                const publishUsageFromLoadedPages = () => {
                    if (cancelled || !lifetime.isCurrent() || !isContentIdentityCurrent(requestScopeKey)) return;
                    publishWorkflowRunUsageFromLoadedPages(runId, lifetime.scope);
                };
                const attentionFromHistory = async () => {
                    const history = await historyPromise;
                    if (!observedState.terminal) {
                        return { invocations: [], parentRevision: observedState.revision ?? history.parentRevision,
                            invocationDetails: [], nextCursor: undefined };
                    }
                    if (!history.nextCursor && history.parentRevision === observedState.revision) {
                        const invocations = history.invocations.filter(row => WORKFLOW_ATTENTION_LIFECYCLES.includes(row.lifecycle));
                        // History already publishes the opened content to the shared fact map.
                        return { invocations, parentRevision: history.parentRevision,
                            invocationDetails: [], nextCursor: undefined };
                    }
                    const mergedKnownProgress = {
                        ...knownProgress.knownProgressRevisions,
                        ...Object.fromEntries(
                            (history.invocationDetails ?? []).map(({ index }) => [index.id, index.contentRevision]),
                        ),
                    };
                    return workflowRunDetailActions.listInvocations({
                        runId, lifecycles: WORKFLOW_ATTENTION_LIFECYCLES, includeContent: true,
                        ...(Object.keys(mergedKnownProgress).length > 0 ? { knownProgressRevisions: mergedKnownProgress } : {}),
                    }, controller.signal);
                };

                // A parked interrupted Run is read the same way: its failed step is why it stopped.
                const observedRunState = detail?.run.state ?? refreshedSummary?.state;
                const observedMachineId = detail?.run.machineId ?? refreshedSummary?.machineId;
                const resolveFirstFailedInvocation = async (
                    firstFailedInvocationId: string | null,
                    pageParentRevision: number,
                    extraIndices: readonly WorkflowRunInvocationIndexV1[] = [],
                ) => {
                    const history = await historyPromise;
                    const indices = extraIndices.length === 0 ? history.invocations
                        : [...new Map([...history.invocations, ...extraIndices].map(index => [index.id, index])).values()];
                    const accepted = detail ?? getStorage().getState().workflowRunDetailsById[workflowRunStoreKey(runId, lifetime.scope)];
                    const structure = projectWorkflowInvocationStructure({
                        definition: accepted?.definition ?? null, frozenChildren: accepted?.acceptedContext?.frozenChildren,
                        invocations: indices,
                        progressByInvocationId: new Map([
                            ...history.invocations.flatMap(index => {
                                const opened = retainedFacts?.[index.id]?.opened;
                                return opened?.index.contentRevision === index.contentRevision ? [[index.id, opened.progress] as const] : [];
                            }),
                            ...(history.invocationDetails ?? []).map(opened => [opened.index.id, opened.progress] as const),
                        ]),
                    });
                    const first = selectWorkflowRunFailureInvocation({ invocations: indices, structure, firstFailedInvocationId });
                    if (!first) return null;
                    const fromHistory = history.invocationDetails?.find(opened => opened.index.id === first.id
                        && opened.index.contentRevision === first.contentRevision);
                    if (observedState.terminal && fromHistory && fromHistory.index.lifecycle === 'failed'
                        && fromHistory.parentRevision === observedState.revision
                        && pageParentRevision <= fromHistory.parentRevision) {
                        return { ...fromHistory.index, opened: fromHistory };
                    }
                    // One demanded exact failure, including the same recovery availability the
                    // inspector reads. Index-only discovery cannot explain an off-page failure.
                    const { invocation: opened } = await workflowRunDetailActions.getInvocation(
                        { runId, invocationId: first.id },
                        controller.signal,
                        observedRunState === 'interrupted' && observedMachineId
                            ? { externalActionTarget: { kind: 'machine', machineId: observedMachineId } }
                            : undefined,
                    );
                    if (opened.index.runId !== runId || opened.index.id !== first.id
                        || opened.parentRevision < pageParentRevision || isWorkflowInvocationFactOlder(opened.index, first)) {
                        throw new WorkflowActionError({ message: 'Failure detail does not match its invocation', rawCode: 'content_unavailable' });
                    }
                    return opened.index.lifecycle === 'failed' ? { ...opened.index, opened } : null;
                };
                const failedPromise = !observedState.terminal && observedRunState !== 'interrupted'
                    ? Promise.resolve(null)
                    : (async () => {
                        const history = await historyPromise;
                        if (observedState.terminal && !history.nextCursor && history.parentRevision === observedState.revision) {
                            const failedInHistory = history.invocations.find(row => row.lifecycle === 'failed');
                            if (failedInHistory) return resolveFirstFailedInvocation(failedInHistory.id, history.parentRevision);
                            if (observedRunState === 'succeeded') return null;
                        }
                        if (observedRunState === 'succeeded') {
                            const accepted = detail ?? getStorage().getState().workflowRunDetailsById[workflowRunStoreKey(runId, lifetime.scope)];
                            if (!workflowHasCollectOutcomesPolicy(accepted?.definition, accepted?.acceptedContext?.frozenChildren)) {
                                return null;
                            }
                        }
                        const page = await workflowRunDetailActions.listInvocations({ runId, lifecycles: ['failed'], limit: 1 }, controller.signal);
                        return resolveFirstFailedInvocation(page.invocations[0]?.id ?? null, page.parentRevision, page.invocations);
                    })();
                // Awaited after the Run's pages land; a rejection settles only failure discovery
                // so a loaded Run never turns into a failed screen.
                failedPromise.catch(() => undefined);
                const settleFirstFailedInvocation = async () => {
                    // Once the pages land, refreshing the same revision's summary
                    // leaves this lookup in charge of settling the failure link.
                    failureReadOwnsController = true;
                    firstFailedReadRef.current = controller;
                    const isCurrent = () => !controller.signal.aborted && lifetime.isCurrent()
                        && isContentIdentityCurrent(requestScopeKey)
                        && (readStoredSummary()?.revision ?? null) === observedState.revision;
                    try {
                        const failedPage = await failedPromise;
                        if (!isCurrent()) return;
                        getStorage().getState().setWorkflowRunFirstFailedInvocation({ runId, scope: lifetime.scope, invocation: failedPage });
                        setFirstFailedInvocationResolution('resolved');
                    } catch {
                        if (isCurrent()) setFirstFailedInvocationResolution('error');
                    } finally {
                        if (firstFailedReadRef.current === controller) firstFailedReadRef.current = null;
                        retirement.dispose();
                    }
                };
                if (isBackgroundRefresh) {
                    // Keep structural invalidation pending until a successful
                    // replay. A neutral wake can supersede an in-flight pass.
                    const attentionRead = backgroundAttention === null ? null : (async () => {
                        const span = await backgroundAttention;
                        const expectedRevision = detail?.run.revision ?? refreshedSummary?.revision;
                        if (expectedRevision !== undefined && span.parentRevision !== null && span.parentRevision < expectedRevision
                            && !cancelled && lifetime.isCurrent() && isContentIdentityCurrent(requestScopeKey)) {
                            return readAttentionSpan();
                        }
                        return span;
                    })();
                    const [page, refreshedAttention] = await Promise.all([historyPromise, attentionRead]);
                    if (cancelled || !lifetime.isCurrent() || !isContentIdentityCurrent(requestScopeKey)) return;
                    if (loadedDetail.terminal === false && observedState.terminal) {
                        setFirstFailedInvocationResolution('loading');
                    }
                    const store = getStorage().getState();
                    store.applyWorkflowRunInvocationPage({
                        runId, scope: lifetime.scope,
                        invocations: page.invocations,
                        invocationDetails: page.invocationDetails,
                        nextCursor: page.nextCursor ?? null,
                        parentRevision: page.parentRevision,
                        mode: 'refresh',
                    });
                    if (refreshedAttention) {
                        store.applyWorkflowRunInvocationPage({
                            runId, scope: lifetime.scope,
                            window: 'attention',
                            invocations: refreshedAttention.invocations,
                            invocationDetails: refreshedAttention.invocationDetails,
                            nextCursor: refreshedAttention.nextCursor,
                            parentRevision: refreshedAttention.parentRevision ?? page.parentRevision,
                            mode: 'refresh',
                        });
                        attentionRefreshNeededRef.current = false;
                    }
                    loadedDetailRef.current = {
                        contentIdentity: requestScopeKey,
                        revision: observedState.revision,
                        terminal: observedState.terminal,
                    };
                    setPagingFailure(previous => !refreshedAttention && previous?.window === 'attention' ? previous : null);
                    setLoadState('ready');
                    publishUsageFromLoadedPages();
                    await settleFirstFailedInvocation();
                    return;
                }

                // A cold summary can outlive its holds. Use the exact Run to admit the
                // attention read, while history is already in flight.
                const resolvedRun = detail?.run;
                const needsAttentionQuery = !observedState.terminal && resolvedRun !== undefined
                    && (resolvedRun.heldCount === undefined || resolvedRun.heldCount > 0 || resolvedRun.invocationAttentionRequired);
                // The Run's own pages land as soon as they answer, so the page can arrive whole (DESIGN-15
                // R12) without also waiting on the separate first-failure lookup, which settles after.
                const [page, attentionPage] = await Promise.all([
                    historyPromise,
                    needsAttentionQuery || admissionHeld ? workflowRunDetailActions.listInvocations({
                        runId, lifecycles: WORKFLOW_ATTENTION_LIFECYCLES, includeContent: true,
                    }, controller.signal) : attentionFromHistory(),
                ]);
                if (cancelled || !lifetime.isCurrent() || !isContentIdentityCurrent(requestScopeKey)) return;
                const store = getStorage().getState();
                store.applyWorkflowRunInvocationPage({
                    runId, scope: lifetime.scope,
                    invocations: page.invocations,
                    invocationDetails: page.invocationDetails,
                    nextCursor: page.nextCursor ?? null,
                    parentRevision: page.parentRevision,
                    mode: 'replace',
                });
                store.applyWorkflowRunInvocationPage({
                    runId, scope: lifetime.scope,
                    window: 'attention',
                    invocations: attentionPage.invocations,
                    invocationDetails: attentionPage.invocationDetails,
                    nextCursor: attentionPage.nextCursor ?? null,
                    parentRevision: attentionPage.parentRevision,
                    mode: 'replace',
                });
                attentionPageCountRef.current = 1;
                attentionRefreshNeededRef.current = false;
                loadedDetailRef.current = {
                    contentIdentity: requestScopeKey,
                    revision: observedState.revision,
                    terminal: observedState.terminal,
                };
                // Fresh first pages supersede a failed continuation of the ones
                // they replaced.
                setPagingFailure(null);
                setLoadState('ready');
                publishUsageFromLoadedPages();
                await settleFirstFailedInvocation();
            } catch (error) {
                if (cancelled || !lifetime.isCurrent() || !isContentIdentityCurrent(requestScopeKey)) return;
                setLoadProblem(resolveWorkflowProblemPresentation(error));
                setFirstFailedInvocationResolution('error');
                // Last-known-good detail stays visible, but readiness remains
                // truthful until both public invocation windows have loaded.
                setLoadState('failed');
            }
        })();

        return () => {
            cancelled = true;
            if (!failureReadOwnsController) {
                controller.abort();
                retirement.dispose();
            }
        };
        // `observedRevision`/`observedTerminal` are deliberately not dependencies:
        // they are read from the render that produced `pendingRefreshRevision`,
        // and depending on them directly would restart the whole load whenever
        // the shared row moved for a reason this screen has already read.
    }, [accountLifetime, activeLifetime, accountScopeKey, activelyViewed, contentIdentity, invocationInvalidationToken, isContentIdentityCurrent, loadAttempt, pendingRefreshRevision, runId]);

    const retryLoad = React.useCallback(() => {
        setLoadProblem(null);
        setControlError(null);
        setLoadState('loading');
        summaryInvalidationRef.current = 'refresh';
        setLoadAttempt((attempt) => attempt + 1);
    }, []);

    // The Account-scoped subscription already owns summary currentness. Start
    // acknowledgements and pushed rows can render before the private exact read.
    const summary: WorkflowRunSummaryV1 | null = cachedRow?.summary ?? null;
    // The approvals this Run's result publication waits on, read from the approval inventory for the viewed Run only.
    const publicationRequests = useWorkflowRunPublicationRequests({
        scope: activeAccountScope, runId: runId ?? '', active: activelyViewed && summary !== null
            && (!isTerminalWorkflowRunState(summary.state) || summary.workflowCustodyState === 'pending') });
    // Only these Machine facts are read here, each a primitive: a heartbeat that replaces the record re-renders nothing.
    const runMachineServerId = activeAccountScope?.serverId ?? '';
    const runMachineId = useServerScopedMachine(runMachineServerId, summary?.machineId ?? '', selectMachineId);
    const runMachineRevokedAt = useServerScopedMachine(runMachineServerId, summary?.machineId ?? '', selectMachineRevokedAt);
    const runMachineHomeDir = useServerScopedMachine(runMachineServerId, summary?.machineId ?? '', selectMachineHomeDir);
    const runMachineManaged = useServerScopedMachine(runMachineServerId, summary?.machineId ?? '', canManageMachine) === true;
    const runMachineConfirmedUnmanaged = useServerScopedMachine(runMachineServerId, summary?.machineId ?? '', selectMachineConfirmedUnmanaged);
    const runMachinePresence = useMachinePresenceSummary(activeAccountScope?.serverId,
        activelyViewed ? runMachineId : null, accountLifetime);
    const runMachineReachability = runMachinePresence.reachability;
    const runMachineReachable = runMachineReachability === 'unknown' ? undefined : runMachineReachability === 'reachable';
    const runMachineLastSeenAt = runMachinePresence.lastSeenAt ?? null;
    // Scope the managed-machine inventory read to this Run's enrolled machineId, skipping Machines confirmed unmanaged.
    const managedHomeId = activelyViewed && runMachineId !== null && !runMachineConfirmedUnmanaged ? activeAccountScope?.serverId ?? null : null;
    const managedHomes = React.useMemo(() => managedHomeId ? [managedHomeId] : [], [managedHomeId]);
    const managedInventory = useManagedMachineInventory(managedHomes, undefined, undefined, false, runMachineId ?? undefined);
    const runManagedMachine = runMachineId !== null && activeAccountScope
        ? managedInventory.machinesByEnrolledMachineIdByServerId[activeAccountScope.serverId]?.[runMachineId] : undefined;
    const runManagedName = readManagedLaunchName(runManagedMachine);
    const runManagedNamePending = managedInventory.firstAnswerPending;
    // Undefined reserves a name slot while the Machine details are opening. A cloud computer's own metadata holds
    // only its provider's host, so its slot also waits for the name the person gave it.
    const selectRunMachineName = React.useCallback((machine: Machine | null): string | null | undefined => {
        const named = machine && { ...machine, managedName: runManagedName };
        return isMachineDisplayNamePending(named)
            || (runManagedNamePending && machine?.managedMachineRef && !machine.metadata?.displayName?.trim())
            ? undefined : getMachineDisplayName(named);
    }, [runManagedName, runManagedNamePending]);
    const runMachineName = useServerScopedMachine(runMachineServerId, summary?.machineId ?? '', selectRunMachineName);
    // Home answers with the reason it stored for a Run that ended before anything was sealed: reading it again changes nothing.
    const isStoredOutcome = readProblem !== null && summary !== null && cachedRow?.metadata === null
        && isTerminalWorkflowRunState(summary.state) && summary.errorCode === readProblem.code;
    const loadProblem = nameMissingAgentProblem(isStoredOutcome && readProblem.repair === 'retry'
        ? { ...readProblem, repair: 'none' as const, repairLabel: null } : readProblem,
    { name: runMachineName ?? null, canManage: runMachineManaged });
    const runMachineStatus = runMachineId !== null && activeAccountScope ? resolveManagedMachineWorkStatus({
        machineId: runMachineId, revokedAt: runMachineRevokedAt, online: runMachineReachable ?? null,
        nativeState: runMachinePresence.nativeState, machineName: runMachineName ?? '',
        managedMachine: runManagedMachine,
    }) ?? undefined : undefined;
    const computerStart = useWorkflowRunComputerStart(activeAccountScope?.serverId, summary, activelyViewed);
    const visibleDefinition = contentBelongsToActiveScope ? definition : null;
    const visibleAcceptedContext = contentBelongsToActiveScope ? acceptedContext : null;
    const failureToAcknowledge = props.acknowledgeFailure && activelyViewed && contentBelongsToActiveScope && detail && visibleAcceptedContext
        && summary?.failureUnseen && summary.state === 'failed' && summary.finishedAt !== null
        && summary.ownerAccountId === activeAccountScope?.accountId && loadState === 'ready'
        ? { runId: summary.id, revision: summary.revision, failedAt: summary.finishedAt } : null;
    const seenRunId = failureToAcknowledge?.runId;
    const seenRevision = failureToAcknowledge?.revision;
    const seenFailedAt = failureToAcknowledge?.failedAt;
    React.useEffect(() => {
        if (!seenRunId || seenRevision === undefined || !seenFailedAt || !accountLifetime?.isCurrent()) return;
        const abort = new AbortController();
        const retirement = accountLifetime.onRetire(() => abort.abort());
        let current = true;
        const request = { runId: seenRunId, revision: seenRevision, failedAt: seenFailedAt };
        void workflowRunDetailActions.markFailureSeen(request, abort.signal)
            .then(receipt => {
                if (current && accountLifetime.isCurrent() && isContentIdentityCurrent(contentIdentity)) {
                    getStorage().getState().applyWorkflowRunFailureSeenReceipt(accountLifetime.scope, request, receipt);
                }
            }).catch(error => {
                if (current && !abort.signal.aborted && accountLifetime.isCurrent() && isContentIdentityCurrent(contentIdentity)) {
                    setControlError(resolveWorkflowProblemPresentation(error, 'run'));
                }
            });
        return () => { current = false; abort.abort(); retirement.dispose(); };
    }, [accountLifetime, contentIdentity, isContentIdentityCurrent, loadAttempt, seenRunId, seenRevision, seenFailedAt, workflowRunDetailActions]);
    // A queued Run, or a claimed one its Machine hasn't started, has no admitted content to open yet (its exact read
    // answers custody_pending), so its own lean row's access is the whole fact: the person can still Stop it (R12 M3).
    const neverStarted = summary?.state === 'queued' && accountLifetime?.isCurrent() === true;
    const awaitingCustody = neverStarted || (summary?.state === 'claimed'
        && summary.workflowCustodyState === 'pending' && accountLifetime?.isCurrent() === true);
    const loadingRunContent = loadState === 'loading' || (awaitingCustody && loadProblem?.code === 'custody_pending');
    const callerAccess = contentBelongsToActiveScope || awaitingCustody ? cachedRow?.callerAccess : undefined;
    const canEdit = callerAccess?.canEdit === true;
    const interrupted = summary?.state === 'interrupted';
    // The person pressed Retry while the Run's computer slept: it goes on once the computer is up and can say what is left to retry.
    // `asked`: the computer is up and was asked; the pressed Retry stays busy until it answers.
    const [retryWhenAwake, setRetryWhenAwake] = React.useState<Readonly<{ run: string | null; asked?: true }> | null>(null);
    const retryStarting = retryWhenAwake !== null && retryWhenAwake.run === contentIdentity;
    const retryAsked = retryWhenAwake?.asked === true;
    const waitingMachine = useWaitingMachine(activeAccountScope?.serverId ?? null,
        activelyViewed && (summary?.state === 'running' || summary?.state === 'claimed' || (interrupted && canEdit)) ? runMachineId : null,
        interrupted ? { label: t('workflows.recovery.retry'), onStart: () => setRetryWhenAwake({ run: contentIdentity }) } : undefined);
    // What a sleeping computer said before it slept can't be acted on; its choices come back with it.
    const interruptedComputerAway = interrupted && (runMachineStatus?.state === 'stopped' || runMachineStatus?.state === 'starting');
    const recoveryAvailabilityByInvocationId = interruptedComputerAway ? NO_RECOVERY_AVAILABILITY : readRecoveryAvailabilityById;
    // Only the computer knows what can be retried, so a Run that was read without it is read again when it is back.
    const readWithoutMachineRef = React.useRef<string | null>(null);
    const rereadSelectedRef = React.useRef(false);
    React.useEffect(() => {
        if (!interrupted || !activelyViewed) return;
        if (runMachineReachable === false) readWithoutMachineRef.current = contentIdentity;
        else if (runMachineReachable === true && readWithoutMachineRef.current !== null) {
            const readHere = readWithoutMachineRef.current === contentIdentity;
            readWithoutMachineRef.current = null;
            if (!readHere) return;
            rereadSelectedRef.current = true;
            summaryInvalidationRef.current = 'refresh';
            setInvocationInvalidationToken((token) => token + 1);
        }
    }, [activelyViewed, contentIdentity, interrupted, runMachineReachable]);
    const acceptedSource = visibleAcceptedContext?.source;
    // The lean row can name the source as soon as the Run is waiting for Machine custody.
    const sourceArtifactId = contentBelongsToActiveScope || awaitingCustody ? observedSourceArtifactId : null;
    const catalogSourceRef = acceptedSource?.kind === 'catalog' ? acceptedSource.ref : null;
    const sourceRef = sourceArtifactId ?? catalogSourceRef;
    const hasSource = sourceRef !== null;
    const catalogSource = sourceArtifactId === null ? parseWorkflowDefinitionRefV1(catalogSourceRef) : null;
    // Source editing still uses active-Account Artifact/plugin facts. Do not read a
    // colliding source or offer its editor from another Home's otherwise readable Run.
    const sourceAccountAvailable = areServerAccountScopesEqual(activeLifetime?.scope, activeAccountScope);
    const pluginSourceActive = activelyViewed && sourceAccountAvailable && catalogSource?.kind === 'plugin';
    const pluginSource = useWorkflowPluginSource(catalogSource?.kind === 'plugin' ? catalogSourceRef : null, pluginSourceActive);
    const pluginSourcePresent = pluginSource.status === 'ready';
    // A retained tab still names its Run while hidden. The keyed cache read stays local;
    // the source header request below still belongs to the actively viewed page.
    const sourceArtifact = useArtifact(sourceAccountAvailable ? sourceArtifactId ?? '' : '');
    const sourceAccess = sourceArtifact?.access;
    const sourceAvailable = (sourceAccountAvailable && sourceArtifactId !== null && sourceAccess !== undefined)
        || (catalogSource?.kind === 'builtin' && resolveBuiltinWorkflowDefinitionV1(catalogSource.id) !== null)
        || (catalogSource?.kind === 'plugin' && pluginSourcePresent);
    const sourceIdentity = `${accountScopeKey ?? ''}\u0000${sourceRef ?? ''}`;
    const currentSourceRef = React.useRef({ identity: sourceIdentity, access: sourceAccess, active: activelyViewed,
        available: sourceAvailable, lifetime: accountLifetime });
    currentSourceRef.current = { identity: sourceIdentity, access: sourceAccess, active: activelyViewed,
        available: sourceAvailable, lifetime: accountLifetime };
    /** A settled missing/failed source releases its existing pending-control slot. */
    const [sourceReadIdentity, setSourceReadIdentity] = React.useState<string | null>(null);
    React.useEffect(() => {
        if (!activelyViewed || !sourceAccountAvailable || sourceArtifactId === null) return;
        const lifetime = accountLifetime;
        if (!lifetime?.isCurrent()) return;
        // Warm source headers already carry the access fact. A cold direct Run URL
        // demands only this source's header through Sync's existing exact batch owner.
        if (getStorage().getState().artifacts[sourceArtifactId]?.access !== undefined) {
            setSourceReadIdentity(sourceIdentity);
            return;
        }
        const controller = new AbortController();
        const retirement = lifetime.onRetire(() => controller.abort());
        const settle = () => {
            if (!controller.signal.aborted && lifetime.isCurrent()) setSourceReadIdentity(sourceIdentity);
        };
        setSourceReadIdentity(null);
        void sync.refreshArtifactsByIds([sourceArtifactId], { signal: controller.signal }).then(settle, settle);
        return () => { controller.abort(); retirement.dispose(); };
    }, [accountLifetime, activelyViewed, loadAttempt, sourceAccountAvailable, sourceArtifactId, sourceIdentity]);
    const sourceAction = React.useMemo((): Readonly<{ kind: 'edit' | 'open'; onPress(): void; onAddTrigger?: () => void }> | null => {
        const lifetime = accountLifetime;
        if (!activelyViewed || !sourceAvailable || sourceRef === null || !lifetime?.isCurrent()) return null;
        const editableSavedSource = sourceArtifactId !== null && sourceAccess !== 'view';
        const navigate = (href: Parameters<typeof router.push>[0], preferRetained = false) => {
            const latest = currentSourceRef.current;
            if (!mountedRef.current || !lifetime.isCurrent() || latest.lifetime !== lifetime || !latest.active
                || !latest.available || latest.identity !== sourceIdentity || latest.access !== sourceAccess) return;
            if (preferRetained && router.returnToRetained?.()) return;
            router.push(href);
        };
        return { kind: editableSavedSource ? 'edit' : 'open',
            onPress: () => navigate(createWorkflowDefinitionRoute(sourceRef) as never, editableSavedSource),
            ...(editableSavedSource ? { onAddTrigger: () => navigate(resolveTriggerEditorHref({
                workflowDefinitionId: sourceArtifactId, serverId: lifetime.scope.serverId,
            }) as never) } : {}),
        };
    }, [accountLifetime, activelyViewed, mountedRef, router, sourceAccess, sourceArtifactId, sourceAvailable, sourceIdentity, sourceRef]);
    const sourceHeaderPending = sourceAccountAvailable && sourceArtifactId !== null && sourceAccess === undefined
        && sourceReadIdentity !== sourceIdentity;
    const sourceActionPending = sourceAction === null && activelyViewed && sourceHeaderPending;
    // A Run of an inline Workflow has no source page; the Run list's reader names it.
    const inlineSourceSummary = sourceRef === null && cachedRow?.metadata?.kind !== 'available' ? cachedRow?.summary : undefined;
    const inlineSources = React.useMemo(() => inlineSourceSummary ? [{ summary: inlineSourceSummary }] : [], [inlineSourceSummary]);
    const readInlineSourceTitle = useWorkflowRunSourceTitles(inlineSources, true, accountLifetime);
    const inlineSourceTitle = inlineSources[0] ? readInlineSourceTitle(inlineSources[0]) : null;
    // PageHeader publishes the same Run title to the workspace while custody is pending.
    const runTitle = presentWorkflowRunTitle(
        resolveWorkflowRunDisplayName(cachedRow?.metadata, visibleAcceptedContext ?? undefined, sourceArtifact?.title ?? inlineSourceTitle),
        { pending: loadState === 'loading' || sourceHeaderPending, state: summary?.state },
    );
    const visibleResult = contentBelongsToActiveScope ? result : undefined;
    const visibleFinalOutputInvocationId = contentBelongsToActiveScope ? finalOutputInvocationId : null;
    const allInvocations = resolveVisibleWorkflowInvocations(visibleInvocations);
    const mayProduceReview = React.useMemo(() => workflowRunMayProduceReview({
        definition: visibleDefinition,
        frozenChildren: visibleAcceptedContext?.frozenChildren,
        invocations: allInvocations,
        result: visibleResult,
    }), [allInvocations, visibleAcceptedContext?.frozenChildren, visibleDefinition, visibleResult]);
    // The Review this Run produced and whether it is the Run's result (a Hunt): the page shows that Review in place.
    const resultReview = useWorkflowRunResultReview({ runId, scope: activeAccountScope,
        result: visibleResult, enabled: activelyViewed && mayProduceReview });
    const visibleFirstFailedInvocation = firstFailedInvocationResolution === 'resolved'
        ? selectWorkflowRunFirstFailedInvocation(visibleInvocations)
        : null;
    const visibleUsageLabel = contentBelongsToActiveScope ? usageLabel : null;
    const visibleProgressByInvocationId = contentBelongsToActiveScope
        ? progressByInvocationId
        : EMPTY_PROGRESS_BY_INVOCATION_ID;
    const visibleReplay = contentBelongsToActiveScope ? detail?.replay : undefined;
    const visibleResultLabel = React.useMemo(() => {
        // A null output is a settled result with nothing to read; it never prints as "null".
        if (visibleResult === undefined || visibleResult === null) return null;
        const raw = typeof visibleResult === 'string' ? visibleResult : JSON.stringify(visibleResult);
        return normalizeResultPreview(raw).display;
    }, [visibleResult]);
    // A deep link selects an invocation; losing that query releases the selection
    // it made. Without this the previous link's row stayed selected — and after a
    // Run change it named a row this Run does not have.
    const requestedInvocationIdRef = React.useRef(requestedInvocationId);
    React.useEffect(() => {
        const previousRequested = requestedInvocationIdRef.current;
        requestedInvocationIdRef.current = requestedInvocationId;
        if (requestedInvocationId !== null) setSelectedInvocationId(requestedInvocationId);
        else if (previousRequested !== null) setSelectedInvocationId(null);
    }, [requestedInvocationId]);
    // One navigable identity map for Activity, Flow and the exact selection, so
    // a row that has never been opened still knows which authored node and
    // occurrence it is without decrypting anything.
    const invocationSessionAddresses = React.useMemo(() => {
        const serverId = activeAccountScope?.serverId;
        if (!serverId) return [];
        const ids = new Set<string>();
        for (const progress of visibleProgressByInvocationId.values()) {
            const execution = progress.execution;
            if (execution?.kind === 'session' || execution?.kind === 'session_ready') ids.add(execution.sessionId);
        }
        for (const leaf of visibleAcceptedContext?.materializedLeaves ?? []) {
            const participants = leaf.participantBindings?.selections.map(choice => choice.participant)
                ?? (leaf.participant ? [leaf.participant] : []);
            for (const participant of participants) {
                if (participant.kind === 'session' && areServerProfileIdentifiersEquivalent(participant.session.serverId, serverId)) {
                    ids.add(participant.session.sessionId);
                }
            }
        }
        return [...ids].map(sessionId => ({ serverId, sessionId }));
    }, [activeAccountScope?.serverId, visibleAcceptedContext?.materializedLeaves, visibleProgressByInvocationId]);
    const invocationSessionTitles = useSessionDisplayTitles(invocationSessionAddresses);
    const isSessionVisible = useSessionRecordingVisibility();
    const sessionDisplayLabelsById = React.useMemo(() => new Map(invocationSessionAddresses.flatMap((address, index) => {
        const title = isSessionVisible(address) ? invocationSessionTitles[index] : t('message.sessionReferenceUnavailable');
        return title == null ? [] : [[address.sessionId, title] as const];
    })), [invocationSessionAddresses, invocationSessionTitles, isSessionVisible]);
    const presentEngine = useRoleEnginePresentation(activeAccountScope?.serverId, { namesDefault: false });
    const invocationStructureProjector = React.useMemo(() => createWorkflowInvocationStructureProjector({
        definition: visibleDefinition,
        frozenChildren: visibleAcceptedContext?.frozenChildren,
        materializedLeaves: visibleAcceptedContext?.materializedLeaves,
        inputs: visibleAcceptedContext?.inputs,
        serverId: activeAccountScope?.serverId,
        resolveAgentLabel: targetKey => presentEngine({ agentTargetKey: targetKey }).label,
    }), [activeAccountScope?.serverId, presentEngine, visibleAcceptedContext?.frozenChildren, visibleAcceptedContext?.inputs, visibleAcceptedContext?.materializedLeaves, visibleDefinition]);
    const invocationStructure = React.useMemo(() => invocationStructureProjector({
        invocations: allInvocations,
        progressByInvocationId: visibleProgressByInvocationId,
        invocationEvidenceById: contentBelongsToActiveScope ? invocationEvidenceById : undefined,
        sessionDisplayLabelsById,
    }), [invocationStructureProjector, allInvocations, contentBelongsToActiveScope, invocationEvidenceById, sessionDisplayLabelsById, visibleProgressByInvocationId]);
    const visibleAttentionInvocations = React.useMemo(() => selectWorkflowRunWindowInvocations(visibleInvocations, 'attention')
        .filter(entry => isWorkflowAttentionInvocation(entry.lifecycle, invocationStructure.get(entry.id)?.coverageKind, summary?.state)),
    [invocationStructure, visibleInvocations, summary?.state]);
    const selectedInvocation = selectedInvocationId === null
        ? null
        : allInvocations.find((entry) => entry.id === selectedInvocationId) ?? null;
    const selectedInvocationContentRevision = selectedInvocation?.contentRevision ?? null;
    const selectedInvocationLifecycle = selectedInvocation?.lifecycle ?? null;
    const selectedEvidence = selectedInvocationId === null ? undefined : invocationEvidenceById.get(selectedInvocationId);
    const selectedContentUnavailable = selectedReadUnavailable || !contentBelongsToActiveScope
        || selectedInvocation === null || selectedEvidence === undefined
        || selectedEvidence.index.contentRevision !== selectedInvocation.contentRevision;
    const invocationCoverage = React.useMemo(() => summarizeWorkflowInvocationCoverage(allInvocations, {
        kindsByInvocationId: new Map([...invocationStructure].map(([id, entry]) => [id, entry.coverageKind])),
        historyComplete: invocationWindow?.loaded === true && invocationWindow.nextCursor == null,
        ...(summary === null ? {} : { runState: summary.state }),
        knownFailure: visibleFirstFailedInvocation !== null,
    }), [allInvocations, invocationStructure, invocationWindow?.loaded, invocationWindow?.nextCursor, summary?.state, visibleFirstFailedInvocation]);
    const changedRowCount = React.useMemo(() => allInvocations.reduce((count, invocation) => (
        previousLifecyclesRef.current.get(invocation.id) === invocation.lifecycle ? count : count + 1
    ), 0), [allInvocations]);
    React.useEffect(() => {
        previousLifecyclesRef.current = new Map(allInvocations.map((entry) => [entry.id, entry.lifecycle]));
    }, [allInvocations]);
    React.useEffect(() => {
        if (invocationWindow?.loaded) setAnnouncementsEnabled(true);
    }, [invocationWindow?.loaded]);
    const announcementProjection = React.useMemo(() => visibleDefinition === null ? null
        : projectWorkflowFlow(visibleDefinition, visibleAcceptedContext?.frozenChildren, undefined, { presentation: 'run' }),
    [visibleAcceptedContext?.frozenChildren, visibleDefinition]);
    const failureInvocation = selectWorkflowRunFailureInvocation({ invocations: allInvocations, structure: invocationStructure,
        firstFailedInvocationId: visibleFirstFailedInvocation?.id ?? null, runState: summary?.state })
        ?? visibleAttentionInvocations[0] ?? null;
    const failurePresentation = React.useMemo(() => summary === null ? null : projectWorkflowRunFailure({
        run: summary, invocation: failureInvocation,
        progress: failureInvocation === null ? null : visibleProgressByInvocationId.get(failureInvocation.id) ?? null,
        recoveryAvailability: failureInvocation === null ? null : recoveryAvailabilityByInvocationId.get(failureInvocation.id) ?? null,
        structure: invocationStructure, projection: announcementProjection,
        machineHomeDirectory: runMachineHomeDir ?? null,
        ...(summary.machineId === null || runMachineReachable === undefined ? {} : { machine: {
            name: runMachineName ?? summary.machineId, reachable: runMachineReachable, lastSeenAt: runMachineLastSeenAt,
        } }),
        invocations: allInvocations,
        invocationHistoryComplete: invocationWindow?.loaded === true && invocationWindow.nextCursor == null,
    }), [summary, failureInvocation, visibleProgressByInvocationId, recoveryAvailabilityByInvocationId, invocationStructure,
        announcementProjection, runMachineName, runMachineHomeDir, runMachineReachable, runMachineLastSeenAt, allInvocations, invocationWindow?.loaded, invocationWindow?.nextCursor]);
    // Open the same exact outcome/attention identity the Run already presents. Wait for terminal
    // failure discovery so a completed output cannot briefly displace the failed step.
    const openingAdmissionReviewId = summary?.state === 'waiting_for_review' && summary.heldStep?.invocationId === workflowAdmissionReviewIdV1(summary.id)
        ? summary.heldStep.invocationId : null;
    const lastInvocation = allInvocations.at(-1);
    const lastExecutionInvocation = lastInvocation && isWorkflowAdmissionReviewInvocationV1(lastInvocation)
        ? allInvocations.at(-2) : lastInvocation;
    const resultOnPage = React.useMemo(() => summary?.state === 'succeeded'
        && resolveWorkflowRunReport({ definition: visibleDefinition, result: visibleResult }) !== null, [summary?.state, visibleDefinition, visibleResult]);
    const openingInvocationId = openingAdmissionReviewId ?? (summary !== null && isTerminalWorkflowRunState(summary.state)
        && firstFailedInvocationResolution !== 'resolved' ? null
        : failurePresentation?.invocationId ?? (summary?.state === 'succeeded'
            // A result the page already shows (its Review, or its Report) opens no step beside it (U8 R4 R1).
            ? resultReview?.isResult === true || resultOnPage ? null : visibleFinalOutputInvocationId ?? lastExecutionInvocation?.id ?? null : null));
    // The opening selection follows the Run (a hold, then its final output or last step) until the person
    // picks a row themselves; a deliberate choice, closing the pane included, is never moved.
    React.useEffect(() => {
        if (!activelyViewed || !detailsPaneAvailable) return;
        // The hold the page followed is over and its result is on the page: nothing stays open beside it.
        if (openingInvocationId === null) {
            if (resultOnPage && invocationSelection != null && invocationSelection === followedOpeningIdRef.current) setSelectedInvocationId(undefined);
            return;
        }
        if (invocationSelection !== undefined && invocationSelection !== followedOpeningIdRef.current) return;
        followedOpeningIdRef.current = openingInvocationId;
        setSelectedInvocationId(openingInvocationId);
    }, [activelyViewed, detailsPaneAvailable, openingInvocationId, invocationSelection, resultOnPage]);

    const announcementState = React.useMemo(() => ({
        blockIds: announcementProjection?.nodes.map((node) => node.nodeId) ?? [],
        selectedBlockId: selectedInvocationId === null
            ? null
            : invocationStructure.get(selectedInvocationId)?.nodeId ?? selectedInvocationId,
        blockingIssue: null,
        attentionCount: visibleAttentionInvocations.length,
        terminal: summary === null ? null : resolveAnnouncementTerminal(summary.state, invocationCoverage.knownFailure),
        changedRowCount,
        selectedRowChanged: selectedInvocationId !== null
            && previousLifecyclesRef.current.get(selectedInvocationId) !== allInvocations.find((entry) => entry.id === selectedInvocationId)?.lifecycle,
        // The same paging facts the visible content states: partial windows are
        // announced as loaded, never as exact totals of the whole Run.
        attentionHasMore: attentionNextCursor !== null,
        historyIncomplete: !(invocationWindow?.loaded === true && invocationWindow?.nextCursor == null),
    } as const), [allInvocations, announcementProjection, changedRowCount, invocationCoverage.knownFailure, invocationStructure, selectedInvocationId, summary, visibleAttentionInvocations.length, attentionNextCursor, invocationWindow?.loaded, invocationWindow?.nextCursor]);
    useWorkflowAnnouncements({
        state: announcementState,
        enabled: announcementsEnabled,
        resolveBlockLabel: (nodeId) => announcementProjection?.nodesById.get(nodeId)?.label ?? nodeId,
    });

    /**
     * Settle one exact invocation read through the existing Run index and
     * opened-progress owners. Only the latest issued read for this Account,
     * Run and selection publishes: a superseded or mismatched
     * response is ignored, so it can neither regress fresher content nor arm
     * a callback from evidence nobody confirmed. Callers fence Account/content
     * lifetime before using this; the response itself never becomes local
     * settlement. Related reads publish their own facts and never confirm the
     * selected evidence. Returns whether the response was published.
     */
    const settleExactInvocation = React.useCallback((
        token: PendingExactInvocationRead,
        response: ExactInvocationResponse,
        relatedInvocationId?: string,
    ): boolean => {
        if (exactInvocationRequestRef.current !== token) return false;
        if (!isContentIdentityCurrent(token.contentIdentity)) return false;
        const invocationId = relatedInvocationId ?? token.invocationId;
        const index = response.invocation?.index;
        if (index?.runId !== token.runId || index?.id !== invocationId) return false;
        if (response.invocation.parentRevision < token.revision) return false;
        if (relatedInvocationId === undefined && token.contentRevision !== null && isWorkflowInvocationFactOlder(index, {
            id: token.invocationId, contentRevision: token.contentRevision,
        })) return false;
        const known = getStorage().getState().workflowRunInvocationsByRunId[workflowRunStoreKey(token.runId, activeAccountScope)]?.factsById[invocationId];
        if (known && isWorkflowInvocationFactOlder(index, known)) return false;
        // The selected row stays visible through history, while the store's
        // attention membership follows the fresh lifecycle: a settled row
        // leaves the filtered window so its approve/answer callbacks withdraw.
        getStorage().getState().upsertWorkflowRunInvocation({
            runId: token.runId, scope: activeAccountScope,
            invocation: { ...response.invocation.index, opened: response.invocation },
            parentRevision: response.invocation.parentRevision,
        });
        if (relatedInvocationId === undefined) {
            setSelectedContentUnavailable(false);
            setSelectedReadProblem(null);
        }
        return true;
    }, [activeAccountScope, isContentIdentityCurrent]);

    React.useEffect(() => {
        if (!activelyViewed || runId === null || selectedInvocationId === null) return;
        if (loadState === 'loading' && summary !== null && isTerminalWorkflowRunState(summary.state)
            && summary.heldCount === 0 && !summary.invocationAttentionRequired) return;
        const requestIdentity = contentIdentity;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        let cancelled = false;
        const controller = new AbortController();
        const retirement = lifetime.onRetire(() => controller.abort());
        const token: PendingExactInvocationRead = {
            contentIdentity: requestIdentity,
            runId,
            invocationId: selectedInvocationId,
            revision: summary?.revision ?? 0,
            contentRevision: selectedInvocationContentRevision,
        };
        exactInvocationRequestRef.current = token;
        const held = selectWorkflowInvocationOpened(getStorage().getState()
            .workflowRunInvocationsByRunId[workflowRunStoreKey(runId, lifetime.scope)], selectedInvocationId);
        const sameContentRevision = selectedInvocationContentRevision !== null
            && held?.index.contentRevision === selectedInvocationContentRevision;
        const sameLifecycle = selectedInvocationLifecycle !== null
            && held?.index.lifecycle === selectedInvocationLifecycle;
        const currentSummaryRevision = summary !== null && held !== undefined && held.parentRevision >= summary.revision;
        const hydratedTerminal = summary !== null && isTerminalWorkflowRunState(summary.state)
            && contentScopeKeyRef.current === requestIdentity && currentSummaryRevision && sameContentRevision;
        const hydratedInterrupted = summary?.state === 'interrupted'
            && contentScopeKeyRef.current === requestIdentity && currentSummaryRevision && sameContentRevision
            && held?.recoveryAvailability !== undefined && !rereadSelectedRef.current;
        const isActiveGeneration = selectedInvocationLifecycle === 'running'
            && held?.progress.blockKind === 'step'
            && held.progress.previousAttemptRecordId !== undefined;
        const hydratedActive = summary !== null && !isTerminalWorkflowRunState(summary.state)
            && summary.state !== 'interrupted'
            && contentScopeKeyRef.current === requestIdentity && sameContentRevision && sameLifecycle
            // Every change of a held review has its own content revision, and answering names it. Other holds are asked again.
            && (selectedInvocationLifecycle === 'waiting_for_review' || !WORKFLOW_ATTENTION_LIFECYCLES.includes(selectedInvocationLifecycle))
            && !isActiveGeneration;
        if (hydratedTerminal || hydratedInterrupted || hydratedActive) {
            retirement.dispose();
            setSelectedContentUnavailable(false);
            setSelectedReadPending(false);
            setSelectedReadProblem(null);
            return;
        }
        // The last-known content stays rendered, but the evidence is
        // unconfirmed before this request answers: no permission or recovery
        // callback may act on it until the matching response confirms it.
        setSelectedContentUnavailable(true);
        setSelectedReadPending(true);
        setSelectedReadProblem(null);
        void (async () => {
            try {
                const machineContext = summary?.state === 'interrupted' && summary.machineId
                    ? { externalActionTarget: { kind: 'machine' as const, machineId: summary.machineId } }
                    : undefined;
                const response = await workflowRunDetailActions.getInvocation(
                    { runId, invocationId: selectedInvocationId },
                    controller.signal,
                    machineContext,
                );
                if (cancelled || !lifetime.isCurrent()) return;
                rereadSelectedRef.current = false;
                settleExactInvocation(token, response);
            } catch (error) {
                // The index remains useful when the exact Action read fails.
                if (!cancelled && lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)
                    && exactInvocationRequestRef.current === token) {
                    setSelectedContentUnavailable(true);
                    setSelectedReadProblem(resolveWorkflowProblemPresentation(error));
                }
            } finally {
                if (!cancelled && lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)
                    && exactInvocationRequestRef.current === token) setSelectedReadPending(false);
            }
        })();
        return () => {
            cancelled = true;
            controller.abort();
            retirement.dispose();
        };
    }, [accountLifetime, accountScopeKey, activelyViewed, contentIdentity, invocationInvalidationToken, isContentIdentityCurrent, loadAttempt, loadState, settleExactInvocation, runId, selectedInvocationId, selectedInvocationContentRevision, selectedInvocationLifecycle, summary?.machineId, summary?.revision, summary?.state]);

    // One owner decides the haptic and its visible twin together, so a device
    // can never buzz for a completion the screen did not show.
    const completionEmphasis = useWorkflowCompletionMoment({
        state: summary?.state ?? null,
        identity: contentIdentity,
        observing: activelyViewed,
    });

    /**
     * Issue one durable operation against this exact Run under the mutex.
     *
     * `operation` receives the shared row owner's latest summary at admission,
     * including pushed revisions React has not committed to the screen yet. The
     * returned Run lands in the shared row owner only while this token is still
     * the one in flight for this Account and Run; a settlement that lost that
     * race is dropped, and the authoritative state arrives through the
     * canonical read. `settle` runs in that same fenced window for the one
     * operation whose result is not a Run (deletion).
     */
    const issueRunOperation = React.useCallback(async <T,>(
        kind: WorkflowRunOperationKind,
        operation: (current: WorkflowRunSummaryV1, owns: () => boolean, dispatch: Readonly<{
            signal?: AbortSignal;
            onTransportIssued: () => void;
        }>) => Promise<T>,
        settle: (result: T) => void,
    ): Promise<void> => {
        if (!canEdit || runId === null) return;
        if (pendingOperationRef.current !== null) return;
        const requestIdentity = contentIdentity;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        const current = getStorage().getState().workflowRunsById[workflowRunStoreKey(runId, lifetime.scope)]?.summary;
        if (current == null) return;
        const controller = kind === 'delete' ? new AbortController() : undefined;
        const token: PendingRunOperation = { kind, contentIdentity: requestIdentity, ...(controller ? { controller } : {}) };
        pendingOperationRef.current = token;
        if (kind !== 'delete') setPendingOperation(token);
        setControlError(null);
        const owns = () => pendingOperationRef.current === token
            && lifetime.isCurrent()
            && isContentIdentityCurrent(requestIdentity);
        try {
            const result = await operation(current, owns, {
                ...(controller ? { signal: controller.signal } : {}),
                onTransportIssued: () => { if (owns()) setPendingOperation(token); },
            });
            if (owns()) settle(result);
        } catch (error) {
            if (error instanceof WorkflowActionError && isActionApprovalDeclinedErrorCode(error.rawCode)) return;
            // The durable intent may still have been recorded; the authoritative
            // Run state arrives through the canonical read, never from this catch.
            // The canonical mapping decides the sentence AND whether it
            // interrupts; keeping only the sentence is what left a failed Stop
            // silent to a screen reader.
            if (owns()) setControlError(resolveWorkflowProblemPresentation(error, 'run'));
        } finally {
            if (pendingOperationRef.current === token) {
                pendingOperationRef.current = null;
                if (lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)) setPendingOperation(null);
            }
        }
    }, [accountLifetime, canEdit, contentIdentity, isContentIdentityCurrent, runId]);

    const settleRun = React.useCallback((result: Readonly<{ run: WorkflowRunSummaryV1 }>) => {
        getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(result.run)], activeAccountScope);
    }, [activeAccountScope]);

    /**
     * Cancellation is the one control whose acceptance is not its application.
     *
     * Pause and resume move the returned Run's own state, so the shared row
     * says what happened. An accepted cancellation of an admitted Run keeps the
     * Run active and answers `intent: 'cancel_requested'`; the request receipt
     * therefore has to be kept, or the label reverts to **Stop** the instant the
     * transport settles. It is recorded separately from the transport mutex and
     * is superseded by the indexed `cancel_requested` rows the next read brings.
     */
    const settleControl = React.useCallback((result: Readonly<{
        run: WorkflowRunSummaryV1;
        intent: 'pause_requested' | 'paused' | 'resumed' | 'recovery_required' | 'unavailable' | 'cancel_requested' | 'cancelled';
    }>) => {
        if (result.intent === 'cancel_requested') setCancelRequestReceipt(true);
        settleRun(result);
    }, [settleRun]);

    const submitControl = React.useCallback(async (
        kind: 'pause' | 'resume' | 'cancel',
    ) => {
        if (runId === null) return;
        await issueRunOperation(kind, async (current, owns) => {
            if (kind === 'cancel') {
                return await workflowRunDetailActions.cancelCurrentRun({ runId, expectedRevision: current.revision }, owns);
            }
            return kind === 'pause'
            ? workflowRunDetailActions.pauseRun({ runId, expectedRevision: current.revision })
            : workflowRunDetailActions.resumeRun({
                    mode: 'boundary',
                    runId,
                    expectedRevision: current.revision,
                });
        }, settleControl);
    }, [issueRunOperation, runId, settleControl, workflowRunDetailActions]);

    const loadMoreInvocations = React.useCallback(async () => {
        if (runId === null || invocationWindow?.nextCursor == null || loadingMoreInvocations) return;
        const requestIdentity = contentIdentity;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        setLoadingMoreInvocations(true);
        try {
            const page = await workflowRunDetailActions.listInvocations({
                runId, cursor: invocationWindow.nextCursor, includeContent: true,
                ...readStoredKnownProgressRevisions(runId, lifetime.scope),
            });
            if (!lifetime.isCurrent() || !isContentIdentityCurrent(requestIdentity)) return;
            getStorage().getState().applyWorkflowRunInvocationPage({
                runId, scope: lifetime.scope, invocations: page.invocations, nextCursor: page.nextCursor ?? null,
                invocationDetails: page.invocationDetails,
                parentRevision: page.parentRevision, mode: 'append',
            });
            publishWorkflowRunUsageFromLoadedPages(runId, lifetime.scope);
            // Only the page that actually arrived clears the failure it replaces.
            setPagingFailure((current) => (current?.window === 'history' ? null : current));
        } catch {
            // The loaded rows and the cursor are untouched: only this page is
            // missing, and Retry asks for exactly it again.
            if (lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)) {
                setPagingFailure({ contentIdentity: requestIdentity, window: 'history' });
            }
        } finally {
            if (lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)) setLoadingMoreInvocations(false);
        }
    }, [accountLifetime, contentIdentity, invocationWindow?.nextCursor, isContentIdentityCurrent, loadingMoreInvocations, runId, workflowRunDetailActions]);

    const loadMoreAttention = React.useCallback(async () => {
        if (runId === null || attentionNextCursor === null) return;
        if (pendingAttentionPageRef.current !== null) return;
        const requestIdentity = contentIdentity;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        const token = {};
        pendingAttentionPageRef.current = token;
        setLoadingMoreAttention(true);
        try {
            const page = await workflowRunDetailActions.listInvocations({
                runId, cursor: attentionNextCursor, lifecycles: WORKFLOW_ATTENTION_LIFECYCLES,
                includeContent: true,
                ...readStoredKnownProgressRevisions(runId, lifetime.scope),
            });
            if (!lifetime.isCurrent() || !isContentIdentityCurrent(requestIdentity)) return;
            getStorage().getState().applyWorkflowRunInvocationPage({
                runId, scope: lifetime.scope, window: 'attention', invocations: page.invocations, nextCursor: page.nextCursor ?? null,
                invocationDetails: page.invocationDetails,
                parentRevision: page.parentRevision, mode: 'append',
            });
            attentionPageCountRef.current += 1;
            setPagingFailure((current) => (current?.window === 'attention' ? null : current));
        } catch {
            if (lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)) {
                setPagingFailure({ contentIdentity: requestIdentity, window: 'attention' });
            }
        } finally {
            // Only the request that took the token releases it, so a settlement
            // that lost its Account or Run cannot free a newer one.
            if (pendingAttentionPageRef.current === token) {
                pendingAttentionPageRef.current = null;
                if (lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)) setLoadingMoreAttention(false);
            }
        }
    }, [accountLifetime, attentionNextCursor, contentIdentity, isContentIdentityCurrent, runId, workflowRunDetailActions]);

    /**
     * The window whose continuation failed, once — and only once — the failure
     * still belongs to what is on screen.
     */
    const visiblePagingFailure = pagingFailure !== null && pagingFailure.contentIdentity === contentIdentity
        ? pagingFailure.window
        : null;

    const selectedProgress = selectedInvocationId === null
        ? null
        : visibleProgressByInvocationId.get(selectedInvocationId) ?? null;
    const selectedGenerationPreviousId = selectedInvocation?.lifecycle === 'running' && selectedProgress?.blockKind === 'step'
        ? selectedProgress.previousAttemptRecordId ?? null : null;
    const selectedOpenPrContext = React.useMemo(() => {
        if (!visibleDefinition || selectedProgress?.blockKind !== 'wait') return null;
        const context = resolveWorkflowInvocationBlockContext({ definition: visibleDefinition,
            frozenChildren: visibleAcceptedContext?.frozenChildren, sourceRef: catalogSourceRef,
            invocationPath: selectedProgress.invocationPath });
        if (context?.sourceRef !== 'builtin:open-a-pull-request' || context.block.kind !== 'wait'
            || context.block.id !== 'confirm-open-pr') return null;
        const condition = context.definition.blocks.find(block => block.kind === 'if' && block.id === 'second-opinion-disagreed');
        if (condition?.kind !== 'if' || !condition.then.includes(context.block)) return null;
        const memberOrdinal = context.definition.blocks.findIndex(block => block.id === 'second-opinion');
        return memberOrdinal < 0 ? null : { memberOrdinal: String(memberOrdinal) };
    }, [catalogSourceRef, selectedProgress, visibleAcceptedContext?.frozenChildren, visibleDefinition]);
    const selectedCondition = selectedOpenPrContext && selectedInvocation?.parentRecordId
        ? invocationFacts?.[selectedInvocation.parentRecordId] : undefined;
    const selectedOpinionParentId = selectedCondition?.parentRecordId ?? null;
    const selectedOpinionMemberOrdinal = selectedOpenPrContext?.memberOrdinal ?? null;
    const selectedOpinionInvocation = React.useMemo(() => selectedOpinionParentId !== null && selectedOpinionMemberOrdinal !== null
        ? selectWorkflowRunMemberInvocation(invocationFacts, selectedOpinionParentId, selectedOpinionMemberOrdinal) : null,
    [invocationFacts, selectedOpinionParentId, selectedOpinionMemberOrdinal]);
    const selectedRelatedInvocationId = selectedGenerationPreviousId ?? selectedOpinionInvocation?.id ?? null;
    const selectedRelatedProgress = selectedRelatedInvocationId === null ? null
        : visibleProgressByInvocationId.get(selectedRelatedInvocationId) ?? null;
    const activeGeneration = selectedGenerationPreviousId !== null && selectedRelatedProgress?.review?.decision?.kind === 'generate';
    const selectedRelatedReadInvocationId = selectedGenerationPreviousId ?? (
        selectedOpenPrContext && selectedCondition === undefined ? selectedInvocation?.parentRecordId ?? null : null
    );

    React.useEffect(() => {
        if (!activelyViewed || runId === null || (selectedRelatedReadInvocationId === null
            && (selectedOpinionParentId === null || selectedOpinionMemberOrdinal === null))) return;
        const lifetime = accountLifetime;
        const token = exactInvocationRequestRef.current;
        if (!lifetime || !token || token.contentIdentity !== contentIdentity || token.invocationId !== selectedInvocationId) return;
        const known = selectedRelatedReadInvocationId === null ? undefined
            : getStorage().getState().workflowRunInvocationsByRunId[workflowRunStoreKey(runId, lifetime.scope)]?.factsById[selectedRelatedReadInvocationId];
        if (known?.opened && !isWorkflowInvocationFactOlder(known.opened.index, known)) return;
        let cancelled = false;
        const controller = new AbortController();
        const retirement = lifetime.onRetire(() => controller.abort());
        void (async () => {
            if (selectedRelatedReadInvocationId !== null) {
                const machineContext = summary?.state === 'interrupted' && summary.machineId
                    ? { externalActionTarget: { kind: 'machine' as const, machineId: summary.machineId } }
                    : undefined;
                const response = await workflowRunDetailActions.getInvocation(
                    { runId, invocationId: selectedRelatedReadInvocationId },
                    controller.signal,
                    machineContext,
                );
                if (!cancelled && lifetime.isCurrent()) settleExactInvocation(token, response, selectedRelatedReadInvocationId);
            } else if (selectedOpinionParentId !== null && selectedOpinionMemberOrdinal !== null) {
                // The server owns the newest attempt of this exact sibling slot,
                // including when history has never loaded its record id.
                const response = await workflowRunDetailActions.listInvocations({ runId, parentRecordId: selectedOpinionParentId,
                    memberOrdinal: selectedOpinionMemberOrdinal, includeContent: true }, controller.signal);
                if (cancelled || !lifetime.isCurrent()) return;
                for (const invocation of response.invocationDetails ?? []) {
                    if (invocation.index.parentRecordId === selectedOpinionParentId && invocation.index.memberOrdinal === selectedOpinionMemberOrdinal) {
                        settleExactInvocation(token, { invocation }, invocation.index.id);
                    }
                }
            }
        })().catch(error => {
            if (!cancelled && lifetime.isCurrent() && isContentIdentityCurrent(contentIdentity)
                && exactInvocationRequestRef.current === token) setControlError(resolveWorkflowProblemPresentation(error));
        });
        return () => { cancelled = true; controller.abort(); retirement.dispose(); };
    }, [accountLifetime, activelyViewed, contentIdentity, invocationInvalidationToken, isContentIdentityCurrent, loadAttempt,
        runId, selectedInvocationId, selectedInvocationContentRevision, selectedOpinionParentId, selectedOpinionMemberOrdinal,
        selectedRelatedReadInvocationId, settleExactInvocation,
        summary?.machineId, summary?.revision, summary?.state, workflowRunDetailActions]);

    const selectedReviewProgress = React.useMemo(() => activeGeneration && selectedProgress && selectedRelatedProgress
        ? { ...selectedProgress, result: selectedRelatedProgress.result, resultContract: selectedRelatedProgress.resultContract }
        : selectedProgress ?? projectUnconfirmedWorkflowWaitReview({
        definition: visibleDefinition, frozenChildren: visibleAcceptedContext?.frozenChildren,
        invocation: selectedInvocation, structure: selectedInvocationId === null ? undefined : invocationStructure.get(selectedInvocationId),
    }), [activeGeneration, invocationStructure, selectedInvocation, selectedInvocationId, selectedProgress, selectedRelatedProgress,
        visibleAcceptedContext?.frozenChildren, visibleDefinition]);
    const settleReview = React.useCallback((run: WorkflowRunSummaryV1, acceptedInvocationId?: string) => {
        if (acceptedInvocationId) setAcceptedReview({ contentIdentity, invocationId: acceptedInvocationId });
        getStorage().getState().upsertWorkflowRuns([workflowRunRowFromSummary(run)], activeAccountScope);
        summaryInvalidationRef.current = 'refresh';
        setInvocationInvalidationToken((token) => token + 1);
    }, [activeAccountScope, contentIdentity]);
    const selectedExecutionRunId = selectedProgress?.execution?.kind === 'detached_run'
        ? selectedProgress.execution.runId
        : null;

    const retirePendingPermissionDecision = React.useCallback((decision: PendingPermissionDecision) => {
        const requestKey = permissionRequestKey(decision.executionRunId, decision.requestId);
        if (pendingPermissionDecisionsRef.current.get(requestKey) !== decision) return;
        const next = new Map(pendingPermissionDecisionsRef.current);
        next.delete(requestKey);
        pendingPermissionDecisionsRef.current = next;
        setPendingPermissionDecisions(next);
    }, []);

    React.useEffect(() => {
        if (selectedInvocationId === null || selectedProgress === null) return;
        for (const decision of pendingPermissionDecisionsRef.current.values()) {
            if (
                decision.accountLifetime.isCurrent()
                && decision.contentIdentity === contentIdentity
                && decision.runId === runId
                && decision.invocationId === selectedInvocationId
                && (
                    selectedExecutionRunId !== decision.executionRunId
                    || !hasWorkflowInvocationRequest(selectedProgress, decision.requestId)
                )
            ) {
                // Only the canonical opened invocation content can establish
                // that the request this screen answered has been withdrawn.
                retirePendingPermissionDecision(decision);
            }
        }
    }, [contentIdentity, pendingPermissionDecisions, retirePendingPermissionDecision, runId, selectedExecutionRunId, selectedInvocationId, selectedProgress]);

    /**
     * Answers one request for the selected detached Execution Run.
     *
     * The canonical prompt card that calls this owns the in-flight, answered
     * and failed presentation, so a failure is rejected back to it rather than
     * shown a second time here. The promise settles only after the exact
     * re-read, so the card's own in-flight state spans the whole exchange.
     */
    const respondToSelectedRequest = React.useCallback(async (request: ExecutionRunPromptResponse): Promise<void> => {
        if (
            activeAccountScope === null
            || summary === null
            || runId === null
            || selectedInvocationId === null
            || selectedExecutionRunId === null
            || !summary.machineId?.trim()
        ) throw new Error(t('errors.operationFailed'));
        const requestKey = permissionRequestKey(selectedExecutionRunId, request.requestId);
        // The decision already in flight owns this request: the opposite press
        // must not send a competing answer the machine would settle second.
        if (pendingPermissionDecisionsRef.current.has(requestKey)) return;
        const requestIdentity = contentIdentity;
        const lifetime = accountLifetime;
        if (lifetime === null) throw new Error(t('errors.operationFailed'));
        const decision: PendingPermissionDecision = {
            accountLifetime: lifetime,
            contentIdentity: requestIdentity,
            runId,
            invocationId: selectedInvocationId,
            executionRunId: selectedExecutionRunId,
            requestId: request.requestId,
        };
        const pending = new Map(pendingPermissionDecisionsRef.current).set(requestKey, decision);
        pendingPermissionDecisionsRef.current = pending;
        setPendingPermissionDecisions(pending);
        setControlError(null);
        const controller = new AbortController();
        const retirement = lifetime.onRetire(() => controller.abort());
        let transportIssued = false;
        let definitivePreIssuanceFailure = false;
        let responseFailure: Error | null = null;
        try {
            try {
                const response = await executeUiAction(EXECUTION_RUN_PERMISSION_RESPOND_ACTION_ID_V1, {
                    runId: selectedExecutionRunId,
                    requestId: request.requestId,
                    ...('nativeChoice' in request ? { nativeChoice: request.nativeChoice }
                        : 'answers' in request ? { answers: request.answers,
                        ...(request.answerDetails === undefined ? {} : { answerDetails: request.answerDetails }) } : { approved: request.approved }),
                }, {
                    surface: 'ui',
                    serverId: activeAccountScope.serverId,
                    expectedAccountId: activeAccountScope.accountId,
                    executionRunTargetMachineId: summary.machineId,
                    signal: controller.signal,
                    onTransportIssued: () => {
                        transportIssued = true;
                    },
                });
                if (!lifetime.isCurrent() || !isContentIdentityCurrent(requestIdentity)) return;
                // An Action may queue its own approval without reaching the
                // detached writer. There is no uncertain answer to withdraw.
                if (response.ok && !transportIssued) retirePendingPermissionDecision(decision);
                if (!response.ok) {
                    definitivePreIssuanceFailure = !transportIssued || isDefinitivePermissionDecisionPreIssuanceResponse(response);
                    // The prompt's existing save-failed controller needs the
                    // native-applied follow-up operand after this request retires.
                    try { requireActionSuccess(response); }
                    catch (error) { responseFailure = error instanceof Error ? error : new Error(t('errors.operationFailed')); }
                }
            } catch (error) {
                // The daemon may still have recorded the answer; an unreachable
                // machine only means this screen cannot say that it did.
                if (!lifetime.isCurrent() || !isContentIdentityCurrent(requestIdentity)) return;
                definitivePreIssuanceFailure = !transportIssued;
                responseFailure = new Error(resolveWorkflowProblemPresentation(error, 'run').message);
            }

            if (!lifetime.isCurrent() || !isContentIdentityCurrent(requestIdentity)) return;
            try {
                // The reconcile re-read joins the same single flight the
                // selection effect owns: it supersedes an older in-flight
                // read, and a newer one supersedes it. Only its matching
                // answer publishes and confirms.
                const reconcileToken: PendingExactInvocationRead = {
                    contentIdentity: requestIdentity,
                    runId,
                    invocationId: selectedInvocationId,
                    revision: summary?.revision ?? 0,
                    contentRevision: selectedInvocationContentRevision,
                };
                exactInvocationRequestRef.current = reconcileToken;
                const exact = await workflowRunDetailActions.getInvocation({
                    runId,
                    invocationId: selectedInvocationId,
                }, controller.signal);
                if (!lifetime.isCurrent() || !isContentIdentityCurrent(requestIdentity)) return;
                const confirmed = settleExactInvocation(reconcileToken, exact);
                // Rejected exact content cannot prove that an issued request
                // settled. Only accepted current evidence may retire it.
                const requestSettled = confirmed && !(exact.invocation.progress.execution?.kind === 'detached_run'
                    && exact.invocation.progress.execution.runId === selectedExecutionRunId
                    && hasWorkflowInvocationRequest(exact.invocation.progress, request.requestId));
                if (requestSettled) retirePendingPermissionDecision(decision);
            } catch (error) {
                if (lifetime.isCurrent() && isContentIdentityCurrent(requestIdentity)) {
                    setControlError(resolveWorkflowProblemPresentation(error, 'run'));
                }
            }
            // A failed refresh cannot turn a definitive refusal into an uncertain write.
            if (definitivePreIssuanceFailure) retirePendingPermissionDecision(decision);
            if (responseFailure !== null) throw responseFailure;
        } finally {
            retirement.dispose();
        }
    }, [activeAccountScope, contentIdentity, executeUiAction, isContentIdentityCurrent, settleExactInvocation, retirePendingPermissionDecision, runId, selectedExecutionRunId, selectedInvocationId, selectedInvocationContentRevision, summary]);
    /**
     * The withdrawn controls for the attempt currently on screen. A decision
     * belonging to another execution Run is not shown here, so its key cannot
     * disable a same-named request on this one.
     */
    const pendingRequestIds = React.useMemo(() => {
        if (selectedExecutionRunId === null || selectedInvocationId === null || pendingPermissionDecisions.size === 0) {
            return EMPTY_PERMISSION_REQUEST_IDS;
        }
        const requestIds = new Set<string>();
        for (const decision of pendingPermissionDecisions.values()) {
            if (
                decision.accountLifetime.isCurrent()
                && decision.contentIdentity === contentIdentity
                && decision.runId === runId
                && decision.invocationId === selectedInvocationId
                && decision.executionRunId === selectedExecutionRunId
            ) {
                requestIds.add(decision.requestId);
            }
        }
        return requestIds;
    }, [contentIdentity, pendingPermissionDecisions, runId, selectedExecutionRunId, selectedInvocationId]);
    const uncertaintyAcknowledgementRequired = requiresUncertainPriorEffectsAcknowledgement({
        invocation: selectedInvocation,
        progress: selectedProgress,
    });
    /**
     * The one recovery eligibility answer this screen acts on.
     *
     * `WorkflowRunContent` renders its cards from the same projection, so the
     * control that is drawn and the handler it can reach are decided once.
     * While this screen re-derived restoration from a looser condition of its
     * own, D4's two arms could be live together — restore this Run, or start a
     * reviewed new one that repeats its completed work.
     */
    const selectedRecovery = React.useMemo(() => (
        summary === null ? null : projectWorkflowInvocationRecovery({
            run: summary,
            invocation: selectedInvocation,
            progress: selectedProgress,
            recoveryAvailability: selectedInvocationId === null
                ? null
                : recoveryAvailabilityByInvocationId.get(selectedInvocationId) ?? null,
            machineHomeDirectory: runMachineHomeDir ?? null,
            ...(summary.machineId === null || runMachineReachable === undefined ? {} : { machine: {
                name: runMachineName ?? summary.machineId, reachable: runMachineReachable,
                lastSeenAt: runMachineLastSeenAt,
            } }),
            invocations: allInvocations,
            invocationHistoryComplete: (invocationWindow?.loaded ?? false) && invocationWindow?.nextCursor == null,
        })
    ), [allInvocations, invocationWindow, recoveryAvailabilityByInvocationId, runMachineName, runMachineHomeDir, runMachineReachable, runMachineLastSeenAt, selectedInvocation, selectedInvocationId, selectedProgress, summary]);
    const selectedRelatedExecution = React.useMemo(() => {
        if (!selectedOpenPrContext || !summary || !selectedOpinionInvocation || !selectedRelatedProgress?.execution) return null;
        const recovery = projectWorkflowInvocationRecovery({ run: summary, invocation: selectedOpinionInvocation,
            progress: selectedRelatedProgress, machineHomeDirectory: runMachineHomeDir ?? null,
            recoveryAvailability: recoveryAvailabilityByInvocationId.get(selectedOpinionInvocation.id) ?? null });
        return { execution: selectedRelatedProgress.execution, canInspectExecution: recovery.canInspectExecution };
    }, [recoveryAvailabilityByInvocationId, runMachineHomeDir, selectedOpenPrContext, selectedOpinionInvocation,
        selectedRelatedProgress, summary]);
    // Acknowledgement is recorded against the exact attempt it was given for.
    // Changing selection therefore withdraws it rather than carrying blanket
    // consent to a different invocation.
    const uncertaintyAcknowledged = acknowledgedUncertainInvocation !== null
        && acknowledgedUncertainInvocation.recordId === selectedInvocationId
        && acknowledgedUncertainInvocation.contentRevision === selectedInvocationContentRevision;
    const acknowledgeUncertainPriorEffects = React.useCallback(() => {
        if (selectedInvocationId === null || selectedInvocationContentRevision === null) return;
        setAcknowledgedUncertainInvocation((current) => (
            current?.recordId === selectedInvocationId && current.contentRevision === selectedInvocationContentRevision
                ? null : { recordId: selectedInvocationId, contentRevision: selectedInvocationContentRevision }
        ));
    }, [selectedInvocationContentRevision, selectedInvocationId]);

    const retrySelected = React.useCallback(async (
        conversation: 'same_conversation' | 'fresh_agent',
        replacement?: WorkflowAuthoredInputV1,
    ) => {
        if (runId === null || selectedInvocationId === null || !selectedRecovery
            || selectedRecovery.retryCausalInvocationIds.length === 0) return;
        // An attempt whose prior effects are unknown is not retried until this
        // exact attempt has been acknowledged. The Action owner revalidates.
        if (uncertaintyAcknowledgementRequired && !uncertaintyAcknowledged) return;
        await issueRunOperation('retry', (current) => workflowRunDetailActions.retryInvocation({
            runId,
            expectedRevision: current.revision,
            invocation: { recordId: selectedInvocationId },
            causalInvocationIds: [...selectedRecovery.retryCausalInvocationIds],
            conversation,
            input: replacement === undefined
                ? { kind: 'original' }
                : { kind: 'replacement', value: replacement },
            ...(uncertaintyAcknowledgementRequired ? { acknowledgeUncertainPriorEffects: true as const } : {}),
        }), settleRun);
    }, [issueRunOperation, runId, selectedInvocationId, selectedRecovery, settleRun, uncertaintyAcknowledged, uncertaintyAcknowledgementRequired, workflowRunDetailActions]);

    // The Retry pressed while the computer slept asks it, once it is up, what the failed step can do and takes the first
    // choice. Where that isn't a retry, or what the step already did has to be confirmed first, the step opens instead.
    const failureInvocationId = failurePresentation?.invocationId ?? null;
    React.useEffect(() => {
        if (!retryStarting) return;
        if (!interrupted) { setRetryWhenAwake(null); return; }
        if (retryAsked || !runMachineReachable || interruptedComputerAway || runId === null || runMachineId === null || failureInvocationId === null) return;
        setRetryWhenAwake({ run: contentIdentity, asked: true });
        void issueRunOperation('retry', async (current) => {
            const { invocation } = await workflowRunDetailActions.getInvocation({ runId, invocationId: failureInvocationId }, undefined,
                { externalActionTarget: { kind: 'machine', machineId: runMachineId } });
            const recovery = projectWorkflowInvocationRecovery({ run: current, invocation: invocation.index, progress: invocation.progress,
                recoveryAvailability: invocation.recoveryAvailability ?? null, machineHomeDirectory: runMachineHomeDir ?? null });
            const first = resolveWorkflowRecoveryChoices(recovery, EVERY_RECOVERY_CHOICE).offered[0];
            if (recovery.requiresUncertaintyAcknowledgement || (first !== 'same' && first !== 'fresh' && first !== 'retry')) return null;
            return await workflowRunDetailActions.retryInvocation({ runId, expectedRevision: current.revision,
                invocation: { recordId: failureInvocationId }, causalInvocationIds: [...recovery.retryCausalInvocationIds],
                conversation: first === 'same' ? 'same_conversation' : 'fresh_agent', input: { kind: 'original' } });
        }, (result) => { if (result) settleRun(result); else selectInvocation(failureInvocationId); })
            .finally(() => setRetryWhenAwake(null));
    }, [contentIdentity, failureInvocationId, interrupted, interruptedComputerAway, issueRunOperation, retryAsked, retryStarting, runId, runMachineHomeDir, runMachineId,
        runMachineReachable, selectInvocation, settleRun, workflowRunDetailActions]);

    /**
     * Accepts the continuation the execution owner prepared for this exact
     * invocation. It records a new attempt on the same logical invocation and
     * preserves the previous one; it never repeats completed predecessors.
     */
    const continuePrepared = React.useCallback(async (choice: WorkflowRecoveryContinuation) => {
        // The canonical continuation input is required and non-empty.
        if (choice.document.text.trim().length === 0) return;
        await retrySelected(choice.conversation, { document: choice.document, input: choice.input });
    }, [retrySelected]);

    const restoreSelectedWorkspace = React.useCallback(async () => {
        const machineId = summary?.machineId;
        if (runId === null || selectedInvocationId === null || !machineId) return;
        await issueRunOperation('restore_workspace', (current) => workflowRunDetailActions.restoreWorkspace({
            mode: 'recover', runId, expectedRevision: current.revision,
            invocations: [{
                kind: 'restore_workspace',
                invocation: { recordId: selectedInvocationId },
                conversation: selectedProgress?.recovery?.conversation ?? 'fresh_agent',
                input: selectedProgress?.recovery?.input ?? { kind: 'original' },
            }],
        }, machineId), settleRun);
    }, [issueRunOperation, runId, selectedInvocationId, selectedProgress, settleRun, summary?.machineId, workflowRunDetailActions]);

    const reattachSelected = React.useCallback(async () => {
        if (runId === null || selectedInvocationId === null) return;
        await issueRunOperation('reattach', (current) => workflowRunDetailActions.resumeRun({
            mode: 'recover', runId, expectedRevision: current.revision,
            invocations: [{ kind: 'reattach', invocation: { recordId: selectedInvocationId } }],
        }), settleRun);
    }, [issueRunOperation, runId, selectedInvocationId, settleRun, workflowRunDetailActions]);

    const deleteRun = React.useCallback(async () => {
        if (runId === null || summary === null) return;
        await issueRunOperation(
            'delete',
            (current, _owns, dispatch) => workflowRunDetailActions.deleteRun({ runId, expectedRevision: current.revision },
                dispatch.signal, dispatch.onTransportIssued),
            () => {
                getStorage().getState().removeWorkflowRun(runId, activeAccountScope);
                router.back();
            },
        );
    }, [activeAccountScope, issueRunOperation, router, runId, summary, workflowRunDetailActions]);

    const admitRunAgain = React.useCallback(async (
        inputs: Readonly<Record<string, JsonValue>> | undefined,
        // Another round (C4 Y9): the same accepted inputs and participants, with the owner adding the
        // prior round's results as context. It is a new Run, never a retry of this one.
        intent?: 'another_round',
        ignoreAgentOverride = false,
    ) => {
        if (visibleDefinition === null || visibleAcceptedContext === null || summary === null) return;
        const activeAgentOverride = ignoreAgentOverride ? null : runAgainAgentOverride;
        if (intent === undefined && activeAgentOverride !== null && activeAgentOverride.engine === undefined) return;
        const requestIdentity = contentIdentity;
        const prepared = prepareWorkflowRunStartV1({ definition: visibleDefinition,
            acceptedContext: visibleAcceptedContext, ...(inputs === undefined ? {} : { inputs }),
            replay: { runId: summary.id, ...(intent !== undefined ? { intent } : activeAgentOverride?.engine ? { agentOverride: {
                sourceKey: activeAgentOverride.sourceKey, blockId: activeAgentOverride.blockId,
                ...activeAgentOverride.engine,
            } } : {}) } });
        const admitted = await (intent === 'another_round' ? anotherRoundStart : runNow).runNow({
            refusal: 'inline',
            isInvocationCurrent: () => isContentIdentityCurrent(requestIdentity),
            ...prepared,
            // "Run again" repeats this Run. Its accepted runtime is part of what
            // it was: dropping it would silently repeat effectful work under
            // different execution, approval and lifecycle semantics.
            ...(prepared.project ? { project: projectAcceptedWorkflowRunTarget(prepared.project) } : {}),
        });
        if (admitted === null || !isContentIdentityCurrent(requestIdentity)) return;
        setRunAgainInputOpen(false);
        router.push(createWorkflowRunRoute(admitted.run.id, activeAccountScope?.serverId) as never);
    }, [activeAccountScope, anotherRoundStart, contentIdentity, isContentIdentityCurrent, router, runNow, runAgainAgentOverride, summary, visibleAcceptedContext, visibleDefinition]);

    const requestRunAgain = React.useCallback(async () => {
        if (visibleDefinition === null || visibleAcceptedContext === null) return;
        if (runNow.hasUnsettledAdmission(runNow.pendingRunId ?? '')) {
            setRunAgainInputOpen(true);
            return;
        }
        runNow.clearRefusal();
        setRunAgainValues(prepareWorkflowRunStartV1({ definition: visibleDefinition,
            acceptedContext: visibleAcceptedContext }).inputs ?? {});
        setRunAgainRawTextValues({});
        setRunAgainAgentOverride(null);
        setRunAgainInputOpen(true);
    }, [runNow, visibleAcceptedContext, visibleDefinition]);

    const requestRunAgainAnyway = React.useCallback(() => {
        if (visibleDefinition === null || visibleAcceptedContext === null) return;
        if (runNow.hasUnsettledAdmission(runNow.pendingRunId ?? '')) {
            setRunAgainInputOpen(true);
            return;
        }
        runNow.clearRefusal();
        setRunAgainAgentOverride(null);
        void admitRunAgain(undefined, undefined, true);
    }, [admitRunAgain, runNow, visibleAcceptedContext, visibleDefinition]);

    const requestAnotherRound = React.useCallback(() => {
        // A pending start (including a lost reply) rejoins its own Run id rather than minting another.
        if (!anotherRoundStart.hasUnsettledAdmission(anotherRoundStart.pendingRunId ?? '')) {
            anotherRoundStart.clearRefusal();
        }
        void admitRunAgain(undefined, 'another_round');
    }, [admitRunAgain, anotherRoundStart]);

    // The Run root records settlement. Only an authored occurrence can be a Debug cut.
    const debugProgress = selectedProgress?.blockKind === 'root' ? null : selectedProgress;
    const canOpenDebugEditor = summary !== null && summary.sourceArtifactId !== null
        && isTerminalWorkflowRunState(summary.state) && visibleAcceptedContext?.workspaceTarget != null && visibleDefinition !== null;
    const debugEditorHref = React.useCallback((invocationId: string, progress: WorkflowProgressEnvelopeV1) => {
        if (!canOpenDebugEditor || summary?.sourceArtifactId == null || visibleAcceptedContext?.workspaceTarget == null || !visibleDefinition
            || progress.blockKind === 'root' || !accountLifetime?.isCurrent() || !isContentIdentityCurrent(contentIdentity)) return null;
        const prepared = prepareWorkflowRunStartV1({ definition: visibleDefinition, acceptedContext: visibleAcceptedContext });
        const block = resolveWorkflowInvocationBlock({
            definition: visibleDefinition,
            frozenChildren: visibleAcceptedContext.frozenChildren,
            invocationPath: progress.invocationPath,
        });
        return { pathname: '/workflows/[id]', params: {
            id: summary.sourceArtifactId,
            debugRunSeedId: storeWorkflowDebugRunSeed({
                sourceRunId: summary.id, definitionId: summary.sourceArtifactId,
                fromOccurrencePath: progress.invocationPath, sourceAttemptId: invocationId,
                stepLabel: block ? workflowBlockReferenceLabel(block) : progress.invocationPath.blockId,
                inputs: prepared.inputs ?? {},
                project: projectAcceptedWorkflowRunTarget(visibleAcceptedContext.workspaceTarget.project),
                executionTarget: visibleAcceptedContext.executionTarget,
            }, exactServerId ? accountLifetime : undefined),
            ...(exactServerId ? { serverId: exactServerId } : {}),
        } } as const;
    }, [accountLifetime, canOpenDebugEditor, contentIdentity, exactServerId, isContentIdentityCurrent, summary, visibleAcceptedContext, visibleDefinition]);
    const debugInEditor = React.useCallback(() => {
        if (selectedInvocationId === null || debugProgress === null) return;
        const href = debugEditorHref(selectedInvocationId, debugProgress);
        if (href !== null) router.push(href as never);
    }, [debugEditorHref, debugProgress, router, selectedInvocationId]);
    // History is bodyless. Resolve the same failed step already loaded by this Run before opening its editor.
    const failedStepId = editFailedStep ? visibleFirstFailedInvocation?.id ?? null : null;
    const failedStepProgress = failedStepId === null ? null : visibleProgressByInvocationId.get(failedStepId) ?? null;
    React.useEffect(() => {
        if (!activelyViewed || failedStepId === null || failedStepProgress === null) return;
        const href = debugEditorHref(failedStepId, failedStepProgress);
        if (href !== null) router.replace(href as never);
    }, [activelyViewed, debugEditorHref, failedStepId, failedStepProgress, router]);

    const requestRunWithAnotherAgent = React.useCallback(() => {
        if (runNow.hasUnsettledAdmission(runNow.pendingRunId ?? '')) {
            setRunAgainInputOpen(true);
            return;
        }
        if (!selectedRecovery?.canRunWithAnotherAgent || !selectedProgress || !visibleAcceptedContext || !visibleDefinition) return;
        let definition = visibleDefinition;
        let sourceKey: WorkflowReplayAgentOverrideV1['sourceKey'] = '$root';
        for (const scope of selectedProgress.invocationPath.scope) {
            if (scope.kind !== 'workflow') continue;
            const owner = walkWorkflowBlocks(definition.blocks).find((candidate) => candidate.id === scope.blockId);
            if (owner?.kind !== 'workflow') return;
            const child = visibleAcceptedContext.frozenChildren[owner.workflowRef];
            if (!child) return;
            definition = child;
            sourceKey = owner.workflowRef;
        }
        const blockId = selectedProgress.invocationPath.blockId;
        const leaf = visibleAcceptedContext.materializedLeaves.find((candidate) => candidate.sourceKey === sourceKey
            && candidate.blockId === blockId && candidate.kind === 'step');
        if (!leaf) return;
        const block = walkWorkflowBlocks(definition.blocks).find((candidate) => candidate.id === blockId);
        if (block?.kind !== 'step') return;
        setRunAgainValues(prepareWorkflowRunStartV1({ definition: visibleDefinition,
            acceptedContext: visibleAcceptedContext }).inputs ?? {});
        setRunAgainRawTextValues({});
        setRunAgainAgentOverride({ sourceKey, blockId, step: workflowBlockReferenceLabel(block) });
        setRunAgainInputOpen(true);
    }, [runNow, selectedProgress, selectedRecovery, visibleAcceptedContext, visibleDefinition]);

    /**
     * D4's second arm: when the recorded workspace cannot be used and no
     * restoration producer exists, the only truthful offer is opening the
     * accepted definition as a **new** Run the person reviews and starts. This
     * admits nothing — it hands the editor a reviewed copy — and the original
     * Run keeps its own history, results and identity.
     */
    const startReviewedNewRun = React.useCallback(() => {
        if (summary === null || visibleDefinition === null || visibleAcceptedContext?.workspaceTarget == null) return;
        if (!accountLifetime?.isCurrent() || !isContentIdentityCurrent(contentIdentity)) return;
        const reasonCode = selectedProgress?.reason?.code;
        if (!isWorkflowWorkspaceUnavailableReason(reasonCode)) return;
        const seedId = storeWorkflowReviewedRunSeed(buildWorkflowReviewedRunSeed({
            run: summary,
            definition: visibleDefinition,
            acceptedContext: visibleAcceptedContext,
            reasonCode,
        }), exactServerId ? accountLifetime : undefined);
        router.push({ pathname: '/workflows/new', params: { reviewedRunSeedId: seedId,
            ...(exactServerId ? { serverId: exactServerId } : {}) } } as never);
    }, [accountLifetime, contentIdentity, exactServerId, isContentIdentityCurrent, router, selectedProgress, summary, visibleAcceptedContext, visibleDefinition]);

    const copyWorkspace = React.useCallback(async (directory: string) => {
        const requestIdentity = contentIdentity;
        if (!accountLifetime?.isCurrent() || !isContentIdentityCurrent(requestIdentity)) return;
        const response = await writeClipboardStringFromUi(directory, (actionId, input) => executeUiAction(actionId, input, {
            surface: 'ui', serverId: accountLifetime.scope.serverId, expectedAccountId: accountLifetime.scope.accountId,
        }));
        const copied = response.ok && ClipboardWriteResultSchema.safeParse(response.result).success;
        if (!isContentIdentityCurrent(requestIdentity)) return;
        Modal.alert(
            copied ? t('common.copied') : t('common.error'),
            copied
                ? t('items.copiedToClipboard', { label: t('common.path') })
                : t('items.failedToCopyToClipboard'),
        );
    }, [accountLifetime, contentIdentity, executeUiAction, isContentIdentityCurrent]);

    const openWorkspace = React.useCallback(async (workspaceRefId: string, directory: string) => {
        if (!activeAccountScope || !isContentIdentityCurrent(contentIdentity)) return;
        const opened = await openProject(workspaceRefId, { serverId: activeAccountScope.serverId, activeRootPath: directory });
        if (!opened) {
            setControlError({
                code: null,
                title: t('workflows.workspace.title'),
                message: t('workflows.workspace.unavailableBody'),
                repair: 'none',
                repairLabel: null,
                accessibilitySemantics: 'alert',
            });
        }
    }, [activeAccountScope, contentIdentity, isContentIdentityCurrent, openProject]);

    const openSavedRunDraft = useSaveRunAsWorkflow({
        accountLifetime, serverId: exactServerId,
        isCurrent: React.useCallback(() => isContentIdentityCurrent(contentIdentity), [contentIdentity, isContentIdentityCurrent]),
    });
    const saveAsWorkflow = React.useCallback(() => openSavedRunDraft({
        run: summary, definition: visibleDefinition, acceptedContext: visibleAcceptedContext,
    }), [openSavedRunDraft, summary, visibleDefinition, visibleAcceptedContext]);

    /**
     * A mutating control only exists while the private evidence it acts on is
     * the evidence the current exact read validated.
     *
     * When that read fails the last-known progress stays inspectable and says
     * so, but approving a request or continuing an attempt from superseded
     * content is a decision nobody can stand behind: the request may already be
     * resolved or replaced. Deciding it once here keeps every control honest
     * without a guard bolted onto each button.
     */
    const selectedEvidenceConfirmed = !selectedContentUnavailable;
    const reviewCurrent = React.useCallback(() => activelyViewed && isContentIdentityCurrent(contentIdentity),
        [activelyViewed, contentIdentity, isContentIdentityCurrent]);
    const whenEvidenceConfirmed = React.useCallback(
        <T,>(callback: T | undefined): T | undefined => (canEdit && selectedEvidenceConfirmed ? callback : undefined),
        [canEdit, selectedEvidenceConfirmed],
    );
    const stopFromSelectedWait = summary?.availability.cancel && selectedInvocation?.lifecycle === 'waiting_for_review'
        && !isWorkflowActionApprovalInvocationV1(selectedInvocation)
        && selectedReviewProgress?.blockKind === 'wait' && selectedInvocationContentRevision !== null
        && (visibleAcceptedContext && visibleDefinition)
        ? whenEvidenceConfirmed(() => submitControl('cancel'))
        : undefined;
    const stopSelectedGeneration = React.useCallback(async (): Promise<void> => {
        const execution = selectedProgress?.execution;
        const lifetime = accountLifetime;
        if (!lifetime?.isCurrent() || summary?.machineId == null || !isContentIdentityCurrent(contentIdentity)) return;
        if (execution?.kind !== 'session' && execution?.kind !== 'session_ready' && execution?.kind !== 'detached_run') return;
        const controller = new AbortController();
        const retirement = lifetime.onRetire(() => controller.abort());
        try {
            const context = {
                surface: 'ui' as const, serverId: lifetime.scope.serverId, expectedAccountId: lifetime.scope.accountId,
                signal: controller.signal,
            };
            const response = execution.kind === 'detached_run'
                ? await executeUiAction('execution.run.stop', { sessionId: null, runId: execution.runId }, {
                    ...context, executionRunTargetMachineId: summary.machineId,
                })
                : await executeUiAction('session.turn.cancel', { sessionId: execution.sessionId }, context);
            if (!controller.signal.aborted && isContentIdentityCurrent(contentIdentity)) {
                presentActionExecutionResult(response);
            }
        } finally { retirement.dispose(); }
    }, [accountLifetime, contentIdentity, executeUiAction, isContentIdentityCurrent, selectedProgress?.execution, summary]);
    const selectedGeneration = activeGeneration && selectedInvocation ? {
        attempt: selectedInvocation.attempt,
        onStop: whenEvidenceConfirmed(selectedProgress?.execution?.kind === 'session'
            || selectedProgress?.execution?.kind === 'session_ready' || selectedProgress?.execution?.kind === 'detached_run'
            ? stopSelectedGeneration : undefined),
    } : undefined;

    /**
     * The durable stop receipt, from the canonical owner rather than from the
     * request's own lifetime. A terminal Run has already applied it, so the
     * receipt retires with the state it was waiting for.
     */
    const cancelRequested = summary !== null
        && !isTerminalWorkflowRunState(summary.state)
        && (cancelRequestReceipt || allInvocations.some((entry) => entry.lifecycle === 'cancel_requested'));

    /**
     * The one problem the outcome region reports, keeping the canonical
     * presentation rather than flattening it to a sentence.
     */
    const reportedProblem: WorkflowProblemPresentation | null = controlError
        ?? (loadState === 'failed' ? loadProblem : null)
        ?? (loadState === 'failed'
            ? {
                code: null,
                title: t('workflows.destination.history.loadFailedTitle'),
                message: t('workflows.destination.history.loadFailedBody'),
                repair: 'retry',
                repairLabel: t('common.retry'),
                accessibilitySemantics: 'alert',
            }
            : null);
    // The outcome line states the custody wait and the next pushed Run change reloads its content.
    const visibleProblem = awaitingCustody && reportedProblem?.code === 'custody_pending' ? null : reportedProblem;
    const openEncryptionSettings = React.useCallback(() => {
        if (!activelyViewed || !isContentIdentityCurrent(contentIdentity) || !activeAccountScope) return;
        router.push({ pathname: SETTINGS_ROUTES.accountSecurity,
            params: { serverId: activeAccountScope.serverId, accountId: activeAccountScope.accountId } } as never);
    }, [activelyViewed, activeAccountScope, contentIdentity, isContentIdentityCurrent, router]);
    const openAgentSetup = React.useCallback(() => {
        if (!activelyViewed || !isContentIdentityCurrent(contentIdentity) || !runMachineId || !runMachineServerId) return;
        router.push(machinePageHref({ door: 'rail', target: { machineId: runMachineId, serverId: runMachineServerId }, page: 'agents' }) as never);
    }, [activelyViewed, contentIdentity, isContentIdentityCurrent, router, runMachineId, runMachineServerId]);
    const effectiveSelectedReadPending = selectedReadPending || (!contentBelongsToActiveScope && loadingRunContent);
    const effectiveSelectedReadProblem = selectedReadProblem
        ?? (!contentBelongsToActiveScope && !loadingRunContent ? loadProblem : null);
    const repairReadProblem = effectiveSelectedReadProblem?.repair === 'settings' ? openEncryptionSettings
        : effectiveSelectedReadProblem?.repair === 'agent_setup' ? openAgentSetup
        : effectiveSelectedReadProblem?.repair === 'retry' || effectiveSelectedReadProblem?.repair === 'refresh' ? retryLoad : undefined;
    const repairVisibleProblem = visibleProblem?.repair === 'settings' ? openEncryptionSettings
        : visibleProblem?.repair === 'agent_setup' ? openAgentSetup
        : visibleProblem?.repair === 'retry' || visibleProblem?.repair === 'refresh' ? retryLoad : undefined;
    // One selected-read state, placed inside Review when it exists (including
    // its phone modal), otherwise inside the exact detail. Outer failures are
    // only Run loading/control failures, never a duplicate of this state.
    // Retain already-visible details while a refresh runs. Explain the wait when it holds Continue.
    const confirmingWaitEvidence = selectedInvocationLifecycle === 'waiting_for_review' && selectedProgress?.blockKind === 'wait';
    const selectedReadState = !selectedContentUnavailable ? null : effectiveSelectedReadPending
        ? selectedProgress === null || confirmingWaitEvidence
            ? <SurfaceStateCard testID="workflow-run-read-pending" size="line" kind="loading"
                title={t(confirmingWaitEvidence ? 'workflows.run.confirmingWaitDetails' : 'common.loading')}
                accessibilitySemantics="status" />
            : null
        : effectiveSelectedReadProblem ? <SurfaceStateCard testID="workflow-run-read-problem" size="line"
            kind={effectiveSelectedReadProblem.accessibilitySemantics === 'status' ? 'unavailable' : 'error'}
            title={effectiveSelectedReadProblem.title} reason={effectiveSelectedReadProblem.message}
            accessibilitySemantics={effectiveSelectedReadProblem.accessibilitySemantics}
            action={repairReadProblem && effectiveSelectedReadProblem.repairLabel ? {
                testID: 'workflow-run-read-retry', label: effectiveSelectedReadProblem.repairLabel, onPress: repairReadProblem,
            } : undefined} />
            : selectedProgress !== null
                ? <SurfaceFreshnessLine testID="workflow-run-read-freshness" reason={t('workflows.run.evidenceStale')}
                    action={{ testID: 'workflow-run-read-retry', label: t('common.retry'), onPress: retryLoad }} />
                : <SurfaceStateCard testID="workflow-run-read-problem" size="line" kind="unavailable"
                    title={t('workflows.contentUnavailable')}
                    reason={t('workflows.readState.keysBody')}
                    accessibilitySemantics="status"
                    action={{ testID: 'workflow-run-read-retry', label: t('common.retry'), onPress: retryLoad }} />;

    // The controller's methods are stable; the memoized composer must consume its observed state,
    // not the method object's identity. No second admission state or pending guard lives here.
    const runAgainState = runNow.stateFor(runNow.pendingRunId ?? '');
    const runAgainPending = runAgainState === 'submitting' || runAgainState === 'reconciling';
    const runAgainRefusal = runNow.refusal;
    const anotherRoundState = anotherRoundStart.stateFor(anotherRoundStart.pendingRunId ?? '');
    const anotherRoundPending = anotherRoundState === 'submitting' || anotherRoundState === 'reconciling';
    // Another round has no review of its own, so its progress and refusal speak on the page; Run again's
    // speak in its open composer and on the page once that closes.
    const pageStart = anotherRoundPending || anotherRoundStart.refusal !== null || anotherRoundStart.pendingStop
        ? { state: anotherRoundState, pending: anotherRoundPending, refusal: anotherRoundStart.refusal, stop: anotherRoundStart.pendingStop }
        : runAgainInputOpen ? null : { state: runAgainState, pending: runAgainPending, refusal: runAgainRefusal, stop: runNow.pendingStop };
    const runAgainStatus = pageStart === null ? null : <>
        {pageStart.pending ? <SurfaceStateCard testID="workflow-run-again-pending" size="line" kind="loading"
            title={t(pageStart.state === 'reconciling' ? 'workflows.start.stillStarting' : 'workflows.start.starting')}
            accessibilitySemantics="status" />
            : pageStart.refusal ? <WorkflowStartRefusal refusal={pageStart.refusal} testID="workflow-run-again-refused" /> : null}
        {pageStart.stop ? <WorkflowPendingRunStopButton {...pageStart.stop} /> : null}
    </>;
    // While Run again is unsettled its review is the request it re-sends, including any Agent swap.
    const runAgainRetained = runNow.retainedRequest;
    const retainedReplay = runAgainRetained?.input.source.kind === 'inline' ? runAgainRetained.input.source.replay : undefined;
    const runAgainOverrideShown = runAgainRetained === null ? runAgainAgentOverride
        : retainedReplay?.agentOverride === undefined ? null : (({ sourceKey, blockId, ...engine }) => ({
            sourceKey, blockId, engine,
            step: describeReplayOverrideStep(visibleDefinition, visibleAcceptedContext, retainedReplay.agentOverride!),
        }))(retainedReplay.agentOverride);
    const runAgainTarget = runAgainRetained?.project ?? visibleAcceptedContext?.workspaceTarget?.project ?? null;
    const runAgainModalProps = React.useMemo<WorkflowRunComposerModalProps | null>(
        () => visibleDefinition === null || visibleAcceptedContext?.workspaceTarget == null ? null : ({
            definition: visibleDefinition,
            materializedLeaves: visibleAcceptedContext?.materializedLeaves,
            roleOverrides: visibleAcceptedContext?.roleOverrides,
            inputs: visibleDefinition.inputs,
            ...(sourceRef ? { optionsConsumer: { kind: 'workflow' as const, workflow: sourceRef } } : {}),
            values: runAgainValues,
            onChangeValues: setRunAgainValues,
            rawTextValues: runAgainRawTextValues,
            onChangeRawTextValues: setRunAgainRawTextValues,
            workflowName: visibleAcceptedContext?.metadata?.title,
            notice: t('workflows.recovery.repeatedEffectWarning'),
            startDisabled: runAgainOverrideShown !== null && runAgainOverrideShown.engine === undefined,
            retainedRequest: runAgainRetained,
            preview: visibleAcceptedContext?.metadata?.description || visibleDefinition.blocks.map((block) => workflowBlockReferenceLabel(block)).join('\n'),
            machineId: visibleAcceptedContext?.machineId ?? null,
            directory: runAgainTarget?.directory ?? null,
            machineName: runMachineName,
            machineHomeDir: runAgainTarget?.machineId === runMachineId ? runMachineHomeDir ?? null : null,
            executionTarget: runAgainRetained?.input.executionTarget ?? visibleAcceptedContext?.executionTarget,
            ...(visibleAcceptedContext === null ? {} : {
                // No setter: this is the accepted (or already sent) target.
                startPlacement: { target: runAgainTarget, machineName: runMachineName ?? null,
                    machineHomeDir: runAgainTarget?.machineId === runMachineId ? runMachineHomeDir ?? null : null,
                    fallbackLabel: visibleAcceptedContext.machineId,
                    testID: 'workflow-start-where-chip', testIDPrefix: 'workflow-repeat-where' },
                ...(runAgainOverrideShown === null ? {} : { extraActionChips: [{ ...createExecutionRunStartContentChip({
                ...getWorkflowContextChipDefinition('agentOverride'), title: t('workflows.start.agentForStep', { step: runAgainOverrideShown.step }), pending: true,
                label: t('workflows.start.agentForStep', { step: runAgainOverrideShown.step }),
                testID: 'workflow-run-another-agent-chip',
                revision: JSON.stringify([runAgainOverrideShown.engine, runAgainRetained !== null]),
                disabled: runAgainPending || runAgainRetained !== null,
                renderContent: <WorkflowRunAgentOverrideField step={runAgainOverrideShown.step} value={runAgainOverrideShown.engine}
                    serverId={activeAccountScope?.serverId} machineId={visibleAcceptedContext?.machineId ?? null}
                    directory={visibleAcceptedContext.workspaceTarget.project.directory}
                    disabled={runAgainPending || runAgainRetained !== null}
                    onChange={(engine) => setRunAgainAgentOverride((current) => current === null ? null : { ...current, engine })} />,
            }) }] }),
            }),
            onRun: (inputs) => { void admitRunAgain(inputs); },
            onCancel: () => setRunAgainInputOpen(false),
            pending: runAgainPending,
            pendingApproval: runNow.pendingApproval,
            pendingStop: runNow.pendingStop,
            pendingComputer: runNow.pendingComputer,
            reconciling: runAgainState === 'reconciling',
            startProblem: runAgainRefusal,
        }),
        [activeAccountScope?.serverId, admitRunAgain, runAgainOverrideShown, runAgainPending, runAgainRawTextValues, runAgainRefusal, runAgainRetained, runAgainState, runAgainTarget, runAgainValues, runMachineId, runMachineName, runMachineHomeDir, runNow.pendingComputer, runNow.pendingStop, sourceRef, visibleAcceptedContext, visibleDefinition],
    );

    // One host, one presentation for one composer: Run again anchors to its button on wide layouts and
    // becomes the sheet on phones, exactly as Run now does (DESIGN-14 D7).
    const runAgainAnchorRef = React.useRef<View | null>(null);
    const runAgainComposer = useWorkflowRunComposerModal({
        open: runAgainInputOpen,
        props: runAgainModalProps,
        testID: 'workflow-run-again-inputs-modal',
        anchorRef: runAgainAnchorRef,
    });

    if (runId === null) {
        return (
            <RunStateFrame embedded={props.embedded === true}>
                <View style={styles.centered}><SurfaceStateCard
                    testID="workflow-run-unavailable"
                    kind="unavailable"
                    title={t('workflows.destination.history.loadFailedTitle')}
                    reason={t('workflows.destination.history.loadFailedBody')}
                /></View>
            </RunStateFrame>
        );
    }

    if (summary === null) {
        return (
            <RunStateFrame embedded={props.embedded === true} testID="workflow-run-screen"
                {...(runTitle.kind === 'pending' ? { title: runTitle.title } : {})}>
                {loadState === 'failed' ? <View style={styles.centered}>
                    <SurfaceStateCard
                        testID="workflow-run-load-failed"
                        kind="error"
                        title={visibleProblem?.title ?? t('workflows.destination.history.loadFailedTitle')}
                        reason={visibleProblem?.message ?? t('workflows.destination.history.loadFailedBody')}
                        action={repairVisibleProblem && visibleProblem?.repairLabel
                            ? { label: visibleProblem.repairLabel, onPress: repairVisibleProblem } : undefined}
                        accessibilitySemantics={visibleProblem?.accessibilitySemantics ?? 'alert'}
                    />
                </View> : <PageLoadingRows testID="workflow-run-loading" />}
            </RunStateFrame>
        );
    }

    const pausedReviewFeedback = acceptedReview?.contentIdentity === contentIdentity && acceptedReview.invocationId === selectedInvocationId
        && (summary.state === 'paused' || summary.state === 'pause_requested')
        ? <Text testID="workflow-review-settled" accessibilityLiveRegion="polite" style={styles.notice}>{t('workflows.review.acceptedPaused')}</Text> : null;
    return (
        <View
            testID="workflow-run-screen"
            style={props.embedded ? styles.embeddedRoot : styles.root}
        >
            <WorkflowRunContent
                originConversationTrigger={props.originConversationTrigger}
                occurrenceDetails={props.occurrenceDetails?.(summary) ?? (summary.origin.kind === 'automation'
                    ? <WorkflowOccurrenceRunDetails target={{ kind: 'occurrence', automationId: summary.origin.automationId, runId: summary.id }}
                        serverId={activeAccountScope?.serverId ?? null} active={activelyViewed} managedRunState={summary.state}
                        showsPreset={runNamesItsPreset(summary)} />
                    : null)}
                runAgainStatus={runAgainStatus}
                embedded={props.embedded === true}
                notificationOperation={activeAccountScope !== null && visibleAcceptedContext !== null
                    && !isTerminalWorkflowRunState(summary.state) ? <RunWorkNotifications
                        source={{ kind: 'workflow_run', runId: summary.id }}
                        serverId={activeAccountScope.serverId} /> : undefined}
                run={summary}
                replay={visibleReplay}
                onOpenSourceRun={(sourceRunId) => router.push(createWorkflowRunRoute(sourceRunId, activeAccountScope?.serverId) as never)}
                machineName={runMachineName}
                computerStart={computerStart}
                ownComputerHours={readWorkflowRunOwnComputerHours(runManagedMachine, summary.id)}
                sessionPlacement={visibleAcceptedContext?.workspaceTarget?.sessionPlacement}
                machineNamePending={summary.machineId !== null && runMachineName === undefined}
                machineLastSeenAt={runMachineLastSeenAt}
                // A Run that waits to start says what its computer does for it, not only the computer's state.
                machineStatus={computerStart === null ? runMachineStatus : undefined}
                // Once the pressed Retry has the computer starting, there is nothing more to press.
                waitingMachine={runMachineStatus?.state === 'stopped' ? waitingMachine
                    : retryStarting ? { machineName: runMachineName ?? t('common.machine'), title: t('common.loading'), tone: 'neutral',
                        ...waitingMachine, action: undefined } : null}
                {...(runMachineId === null
                    ? {}
                    : { machineReachable: runMachineReachable })}
                title={runTitle.title}
                titlePending={runTitle.kind === 'pending'}
                definition={visibleDefinition}
                // Before its Machine accepts a Run there is nothing to load: its header says what it waits for.
                mapUnavailable={visibleDefinition !== null || loadState === 'loading' ? undefined
                    : loadProblem?.code === 'content_unavailable' ? 'locked' : 'absent'}
                frozenChildren={visibleAcceptedContext?.frozenChildren}
                materializedLeaves={visibleAcceptedContext?.materializedLeaves}
                rolesChangedForRun={(visibleAcceptedContext?.roleOverrides?.length ?? 0) > 0}
                inputs={visibleAcceptedContext?.inputs}
                sessionDisplayLabelsById={sessionDisplayLabelsById}
                hasSource={hasSource}
                sourceAction={sourceAction}
                onAddTrigger={sourceAction?.onAddTrigger}
                sourceActionPending={sourceActionPending}
                invocations={allInvocations}
                invocationsLoaded={invocationWindow?.loaded ?? false}
                invocationHistoryComplete={(invocationWindow?.loaded ?? false) && invocationWindow?.nextCursor == null}
                selectedInvocationId={selectedInvocationId}
                onSelectInvocation={selectInvocation}
                onDeselectInvocation={() => {
                    if (requestedInvocationId !== null) props.onCloseInvocation();
                    else setSelectedInvocationId(null);
                }}
                active={activelyViewed}
                serverId={activeAccountScope?.serverId ?? null}
                invocationPage={requestedInvocationId !== null}
                reviewOffersRunStop={stopFromSelectedWait !== undefined}
                renderReviewCard={selectedInvocation && selectedReviewProgress && selectedInvocationContentRevision !== null
                    && ((visibleAcceptedContext && visibleDefinition) || isWorkflowAdmissionReviewInvocationV1(selectedInvocation))
                    && (activeGeneration || selectedInvocation.lifecycle === 'waiting_for_review'
                        || (selectedInvocation.lifecycle === 'completed' && (
                            selectedReviewProgress.blockKind === 'wait'
                                ? selectedReviewProgress.wait !== undefined
                                : WorkflowResultContractSchema.safeParse(selectedReviewProgress.resultContract).data?.kind === 'json'
                                    && selectedReviewProgress.result !== undefined && readWorkflowPlanResult(selectedReviewProgress.result) !== null)))
                    ? (onDiscuss, placement) => <>{pausedReviewFeedback}<WorkflowInvocationReview key={`${contentIdentity}:${selectedInvocation.id}`}
                        run={summary} callerAccess={{ canEdit }} acceptedContext={visibleAcceptedContext ?? undefined} invocation={selectedInvocation}
                        definition={visibleDefinition ?? undefined}
                        progress={selectedReviewProgress} contentRevision={selectedInvocationContentRevision} buffers={reviewBuffers}
                        generation={selectedGeneration}
                        waitPresentation={selectedOpenPrContext ? {
                            title: t('workflows.review.openPrTitle'), waitingLabel: t('workflows.review.openPrWaiting'),
                            primaryLabel: t('workflows.review.openPrContinue'), consequence: t('workflows.review.openPrContinueBody'),
                            onStop: stopFromSelectedWait, stopConsequence: t('workflows.review.openPrStopBody'),
                            previousResult: selectedRelatedProgress?.result === undefined ? undefined : {
                                value: selectedRelatedProgress.result,
                                contract: WorkflowResultContractSchema.safeParse(selectedRelatedProgress.resultContract).data,
                            },
                        // Every Wait for you offers its other decision beside Continue: stopping the run (U8 R4 A2). A Wait has
                        // no deny result of its own; the run's cancel is the "no" its prompt names.
                        } : stopFromSelectedWait ? { onStop: stopFromSelectedWait } : undefined}
                        readState={selectedReadState}
                        belowResult={placement?.belowResult}
                        active={activelyViewed} confirmed={selectedEvidenceConfirmed} compact={placement?.compact === true}
                        accountLifetime={accountLifetime}
                        stepTitle={placement?.title} stepSubtitle={placement?.subtitle}
                        viewerAccountId={activeAccountScope?.accountId ?? null}
                        current={reviewCurrent} onSettled={settleReview}
                        onDiscuss={onDiscuss} machineName={runMachineName}
                        acknowledgeUncertainPriorEffects={uncertaintyAcknowledged ? acknowledgedUncertainInvocation ?? undefined : undefined}
                        machineReachable={runMachineReachable}
                        onOpenDraft={(seed) => {
                            if (!accountLifetime?.isCurrent() || !isContentIdentityCurrent(contentIdentity)) return;
                            router.push({ pathname: '/workflows/new', params: {
                                reviewedRunSeedId: storeWorkflowReviewedRunSeed(seed, exactServerId ? accountLifetime : undefined),
                                ...(exactServerId ? { serverId: exactServerId } : {}),
                            } } as never);
                        }}
                        onOpenRun={(id) => router.push(createWorkflowRunRoute(id, activeAccountScope?.serverId) as never)} /></>
                    : pausedReviewFeedback === null ? undefined : () => pausedReviewFeedback}
                view={view}
                onChangeView={setView}
                pendingControl={pendingOperation?.kind ?? null}
                onPause={canEdit ? () => { void submitControl('pause'); } : undefined}
                onResume={canEdit ? () => { void submitControl('resume'); } : undefined}
                onCancel={canEdit ? () => { void submitControl('cancel'); } : undefined}
                usageLabel={visibleUsageLabel}
                resultLabel={visibleResultLabel}
                result={visibleResult}
                resultReview={resultReview}
                finalOutputInvocationId={visibleFinalOutputInvocationId}
                firstFailedInvocationId={visibleFirstFailedInvocation?.id ?? null}
                firstFailedInvocationResolution={firstFailedInvocationResolution}
                failurePresentation={failurePresentation}
                selectedInvocationProgress={selectedProgress}
                selectedRelatedExecution={selectedRelatedExecution}
                selectedInvocationRecoveryAvailability={selectedInvocationId === null
                    ? null
                    : recoveryAvailabilityByInvocationId.get(selectedInvocationId) ?? null}
                invocationProgressById={visibleProgressByInvocationId}
                invocationStructure={invocationStructure}
                invocationStructureProjector={invocationStructureProjector}
                onOpenSession={activeAccountScope === null ? undefined : (sessionId) => router.push(
                    buildScopedSessionRouteHref({ sessionId, serverId: activeAccountScope.serverId }) as never,
                )}
                onOpenExecutionRun={activeAccountScope === null || !summary.machineId?.trim() ? undefined : (executionRunId) => {
                    if (summary.machineId === null) return;
                    void openExecutionRunDetails({ sessionId: null, serverId: activeAccountScope.serverId,
                        machineId: summary.machineId, runId: executionRunId });
                }}
                // Native permission answers have their own Session/execution
                // authority; Run edit access only controls mutations of this Run.
                onRespondToRequest={selectedEvidenceConfirmed && selectedExecutionRunId !== null
                    ? respondToSelectedRequest
                    : undefined}
                pendingRequestIds={pendingRequestIds}
                workspaceHomeDirectory={runMachineHomeDir ?? null}
                onCopyWorkspace={(directory) => { void copyWorkspace(directory); }}
                onOpenWorkspace={openWorkspace}
                onLoadMoreInvocations={invocationWindow?.nextCursor == null ? undefined : () => { void loadMoreInvocations(); }}
                loadingMoreInvocations={loadingMoreInvocations}
                loadMoreInvocationsFailed={visiblePagingFailure === 'history'}
                onLoadMoreAttention={attentionNextCursor === null ? undefined : () => { void loadMoreAttention(); }}
                loadingMoreAttention={loadingMoreAttention}
                loadMoreAttentionFailed={visiblePagingFailure === 'attention'}
                attentionHasMore={attentionNextCursor !== null}
                onRetrySameConversation={whenEvidenceConfirmed(selectedInvocationId && selectedRecovery?.canRetrySameConversation ? () => { void retrySelected('same_conversation'); } : undefined)}
                onRetryFreshAgent={whenEvidenceConfirmed(selectedInvocationId && selectedRecovery?.canRetryFreshAgent ? () => { void retrySelected('fresh_agent'); } : undefined)}
                onRunWithAnotherAgent={whenEvidenceConfirmed(selectedRecovery?.canRunWithAnotherAgent
                    && visibleAcceptedContext !== null
                    ? requestRunWithAnotherAgent : undefined)}
                // An Action or frame retries with the owner's causal set and its original input; the wire
                // still names a conversation, and a new one is the only thing it can start.
                onRetry={whenEvidenceConfirmed(selectedInvocationId && selectedRecovery?.canRetry ? () => { void retrySelected('fresh_agent'); } : undefined)}
                onRetryWithReplacement={whenEvidenceConfirmed(selectedInvocationId
                    && (selectedRecovery?.canRetrySameConversation || selectedRecovery?.canRetryFreshAgent)
                    ? (input) => { void retrySelected(input.conversation, { document: input.document, input: input.input }); }
                    : undefined)}
                preparedRecovery={selectedProgress?.recovery ?? null}
                onContinuePrepared={whenEvidenceConfirmed(selectedInvocationId !== null && selectedProgress?.recovery !== undefined
                    ? (choice) => { void continuePrepared(choice); }
                    : undefined)}
                uncertaintyAcknowledged={uncertaintyAcknowledged}
                onAcknowledgeUncertainPriorEffects={whenEvidenceConfirmed(uncertaintyAcknowledgementRequired
                    ? acknowledgeUncertainPriorEffects
                    : undefined)}
                onReattach={whenEvidenceConfirmed(selectedInvocationId !== null && selectedRecovery?.canReattach === true
                    ? () => { void reattachSelected(); }
                    : undefined)}
                onDelete={canEdit && isTerminalWorkflowRunState(summary.state) ? () => { void deleteRun(); } : undefined}
                deleteBlockedByCustody={isTerminalWorkflowRunState(summary.state) && summary.workflowCustodyState === 'pending'}
                publicationRequests={publicationRequests}
                onOpenPublicationRequest={(href) => router.push(href as never)}
                onRunAgain={canStartWorkflowRunAgain({ run: summary, canEdit, cancelRequested,
                    hasAcceptedContext: visibleAcceptedContext !== null, machineReachable: runMachineReachable })
                    ? () => { void requestRunAgain(); }
                    : undefined}
                onRunAgainAnyway={summary.state === 'skipped' && canStartWorkflowRunAgain({ run: summary, canEdit, cancelRequested,
                    hasAcceptedContext: visibleAcceptedContext !== null, machineReachable: runMachineReachable })
                    ? requestRunAgainAnyway
                    : undefined}
                onOpenFailureInSideChat={summary.state === 'failed' && sideChat && accountLifetime
                    ? async (failureContext) => {
                        if (!accountLifetime.isCurrent()) return;
                        const prompt = [
                            `Debug failed workflow run ${failureContext.runId}${failureContext.errorCode ? ` (${failureContext.errorCode})` : ''}.`,
                            failureContext.summary,
                        ].filter(Boolean).join('\n\n');
                        const result = await openSideChatFromUi(executeUiAction, {
                            fresh: true,
                            serverId: accountLifetime.scope.serverId,
                            record: { kind: 'workflowRun', id: failureContext.runId },
                            prompt,
                        }, { expectedAccountId: accountLifetime.scope.accountId });
                        if (accountLifetime.isCurrent()) presentSideChatOpenResult(result);
                    }
                    : undefined}
                runAgainAnchorRef={runAgainAnchorRef}
                onDebugInEditor={canOpenDebugEditor && debugProgress !== null && selectedInvocationId !== null ? debugInEditor : undefined}
                // A failure only a Machine setting can fix leads to that Machine's page for it: admin access lives on
                // Security, a setup the Machine can't support on Setup.
                onOpenMachineRemedy={activeAccountScope === null || summary.machineId === null ? undefined : (remedy) => {
                    if (summary.machineId === null) return;
                    router.push(machinePageHref({
                        door: 'rail', target: { machineId: summary.machineId, serverId: activeAccountScope.serverId },
                        tab: remedy === 'configure_admin_access' ? { id: 'security', reveal: 'admin' } : { id: 'setup' },
                    }) as never);
                }}
                // Offered where the definition takes the previous round as context (Debate, Panel, Fresh opinions).
                onAnotherRound={canStartWorkflowAnotherRound({ run: summary, canEdit, cancelRequested, machineReachable: runMachineReachable,
                    hasAcceptedContext: visibleAcceptedContext !== null, definition: visibleDefinition })
                    ? requestAnotherRound
                    : undefined}
                onSaveAsWorkflow={visibleDefinition === null
                    || visibleAcceptedContext?.workspaceTarget == null
                    ? undefined
                    : () => { void saveAsWorkflow(); }}
                saveAsWorkflowPending={false}
                onStartReviewedNewRun={whenEvidenceConfirmed(visibleAcceptedContext !== null
                    && selectedInvocationId !== null
                    && selectedRecovery?.canStartReviewedNewRun === true
                    ? startReviewedNewRun
                    : undefined)}
                onRestoreWorkspace={whenEvidenceConfirmed(selectedInvocationId !== null
                    && selectedRecovery?.canRestoreWorkspace === true
                    ? () => { void restoreSelectedWorkspace(); }
                    : undefined)}
                completionEmphasis={completionEmphasis}
                cancelRequested={cancelRequested}
                errorLabel={visibleProblem?.message ?? null}
                errorDetails={visibleProblem?.technicalDetails}
                errorSemantics={visibleProblem?.accessibilitySemantics ?? 'alert'}
                onReload={repairVisibleProblem}
                reloadLabel={visibleProblem?.repairLabel ?? undefined}
                selectedContentUnavailable={selectedContentUnavailable}
                selectedReadState={selectedReadState}
                contentContainerStyle={contentStyle}
            />
            {runAgainComposer}
        </View>
    );
}
