import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import { reviewScopeForInput } from '@happier-dev/protocol/reviews/reviewEngines';
import { ExecutionRunAgentModelPicker } from './ExecutionRunAgentModelPicker';
import { ExecutionRunEngineRunnerPicker } from './ExecutionRunEngineRunnerPicker';
import { nameReviewLauncherAgentDefaults, presentReviewLauncherReviewer, readReviewLauncherReviewerReason, reviewLauncherReviewerNeedsSignIn } from './reviewLauncherReviewerPresentation';
import { PersonalSessionModelRefSchema, readSessionModelRefProviderConnectionId } from '@happier-dev/protocol/providers/selection/v2';
import { ExecutionRunStartResponseSchema, readExecutionRunStartRunCreation } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { createActionExecuteFailureError, isActionOutcomeUnknownErrorCodeV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { resolveExecutionRunImplicitRoleIdV1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import { resolveExecutionRunNotifyParentDefaultV1 } from '@happier-dev/protocol/execution/runs/executionRunNotifyParentDefaultV1';
import type { DiscussionSelectionSourceV1 } from '@happier-dev/protocol/discussions/content';
import { readHappierStructuredInputV1FromMeta } from '@happier-dev/protocol/sessions/userMessageRpc';
import * as React from 'react';
import { readableMessageText } from '@/components/sessions/transcript/messageDisplayText';
import { ScrollView, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { useIsMobileLayoutWidth } from '@/components/sessions/layout/isMobileLayoutWidth';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { ProviderBoundModelRefSchema, type ProviderBoundModelRef } from '@happier-dev/protocol/providers/model-selection';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { buildRolesRailPickerOption } from '@/components/roles/rail/buildRolesRailPickerOption';
import { ContextualStartComposerBody, ContextualStartWhere, useContextualStartComposer, type ContextualStartSource, type ContextualStartAdmissibleSet } from '@/components/sessions/authoring/ContextualStartComposer';
import { ContextualStartLead } from '@/components/sessions/authoring/ContextualStartLead';
import { isWorkflowProjectTarget, type WorkflowAuthoringTarget } from '@/sync/domains/workflows/workflowProjectTarget';
import type { RoleRailItem } from '@/components/roles/rail/rolesRailTypes';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { leafFolderName } from '@/utils/path/pathUtils';
import { useRoleRailCatalog } from '@/components/roles/rail/useRoleRailItems';
import { useMachineCapabilitiesCache } from '@/hooks/server/useMachineCapabilitiesCache';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import { SESSION_EXECUTION_RUN_LAUNCH_UNAVAILABLE_KEYS, useSessionExecutionRunLaunchability } from '@/hooks/session/useSessionExecutionRunLaunchability';
import { useDaemonMergedProjectionInputs } from '@/agents/backendCatalog/useDaemonMergedProjectionInputs';
import { DAEMON_AGENT_CATALOG_SECTIONS } from '@/agents/backendCatalog/agentCatalogSections';
import { useMachineAgents } from '@/agents/machineAgents/useMachineAgents';
import { extractExecutionRunsBackendsFromMachineCapabilitiesState, resolveExecutionRunsCapabilityRead } from '@/sync/domains/executionRuns/extractExecutionRunsBackendsFromMachineCapabilities';
import { appendMountedComposerDraft } from '@/sync/ops/actions/appendMountedComposerDraft';
import { createRepositoryComposerDocumentOwner } from '@/components/sessions/composer/repositoryComposerDocumentOwner';
import {
    promoteAcceptedComposerDocument,
    type ComposerDraftFieldCurrentness,
    type MutableComposerDocumentOwner,
} from '@/components/sessions/composer/composerDocumentOwner';
import {
    ParticipantComposerSubmissionHeld,
    SessionParticipantComposer,
    type ParticipantComposerPreparedSubmission,
} from '@/components/sessions/participants/composer/SessionParticipantComposer';
import { reconcileStructuredInputMentionsWithText, type ComposerStructuredInputMention } from '@/components/sessions/agentInput/structuredInputMentions';
import type { AgentInputExtraActionChip } from '@/components/sessions/agentInput/agentInputContracts';
import { ExecutionRunAgentMark } from '@/components/sessions/runs/ExecutionRunAgentMark';
import { SessionAgentCatalogIdentityIcon } from '@/components/sessions/presentation/SessionAgentCatalogIdentityIcon';
import { ICON_SIZE } from '@/components/ui/icons/Icon';
import { useSleepingMachine } from '@/components/settings/machines/managed/useSleepingMachine';
import { useExecutionRunMachineName } from '@/components/sessions/runs/details/useExecutionRunMachineName';
import { presentActionExecutionFailure, readActionExecutionFailureRecord, resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { resolveActionInputValidationError } from '@/sync/domains/actions/resolveActionInputValidationError';
import { Typography } from '@/constants/Typography';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { useSessionBrowserContextRuntimeContext } from '@/components/sessions/browser/sessionBrowserContextRuntime';
import {
    getSessionInputFailureLabelKey,
} from '@/components/sessions/pending/pendingMessageVisualState';
import { Text } from '@/components/ui/text/Text';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
import { randomUUID } from '@/platform/randomUUID';
import {
    sessionExecutionRunList,
} from '@/sync/ops/sessionExecutionRuns';
import { writeExistingSessionDraft } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { usePreferredServerIdForSession } from '@/sync/runtime/orchestration/serverScopedRpc/usePreferredServerIdForSession';
import { sync } from '@/sync/sync';
import { describePermissionChoice, getPermissionModeLabel } from '@/sync/domains/permissions/permissionModeOptions';
import { executionRunPermissionIntentV1 } from '@happier-dev/protocol/actions/executionRunActionPermissionMode';
import { t } from '@/text';
import { reviewViewRoute } from '@/components/artifacts/artifactViewRoute';
import { readReviewStartActionResultV1 } from '@happier-dev/protocol/actions/specs/executionRunCompletion';
import { readReviewLauncherReviewers, readReviewLauncherSteps, selectReviewLauncherEngines, selectReviewLauncherRetryReviewers, reviewLauncherEngineConfiguration, updateReviewLauncherEngineConfiguration, updateReviewLauncherReviewerInput, appendReviewLauncherEngineMember, isReviewLauncherRoleReviewer, reviewLauncherRoleRowId } from './reviewLauncherSelection';
import { buildExecutionRunActionDraftInputForUi } from '@/sync/domains/actions/buildExecutionRunActionDraftInputForUi';
import { ExecutionRunLauncherOptions, ExecutionRunProfileOptionFields } from './ExecutionRunLauncherOptions';
import {
    resolveExecutionRunLaunchTitle,
    resolveExecutionRunLauncherActionId,
    resolveExecutionRunTargetFieldPath,
    type ExecutionRunIntent,
    type ExecutionRunReviewPresentation,
} from './executionRunLauncherModel';
import { createExecutionRunReportChip, createExecutionRunStartContentChip } from './executionRunStartChips';
import { getExecutionRunStartChipDefinition } from './executionRunStartChipPlacements';
import { ExecutionRunRouteChoiceContent } from './ExecutionRunRouteChoiceContent';
import { resolveExecutionRunRouteChoice } from './resolveExecutionRunRouteChoice';
import { ExecutionRunProfilePicker } from './ExecutionRunProfilePicker';
import { choiceRunsAgent, isFreshExecutionRunBackendChoice, type ExecutionRunLauncherBackendChoice } from './resolveExecutionRunLauncherBackendChoices';
import { presentMachineAgentSetupListRow } from '@/components/sessions/agentPicker/machineAgentSetupRow';
import { MachineAgentSetupPane } from '@/components/machines/agents/MachineAgentSetupPane';
import { useExecutionRunTeamCredentialModel } from './useExecutionRunTeamCredentialModel';
import { ExecutionRunDraftSelectionContext } from './ExecutionRunDraftSelectionContext';
import { resolveExecutionRunIntentTitle } from '@/components/sessions/runs/resolveExecutionRunIntentTitle';
import { useExecutionRunLauncherOptionsModel } from './useExecutionRunLauncherOptionsModel';
import { resolveRowlessExecutionRunStartOptions } from './resolveRowlessExecutionRunStartOptions';
import { settleReviewInputSelection, useReviewExecutionRunLaunchOptions, type ReviewInputSelection, type ReviewInputSelectionProjection } from './useReviewExecutionRunLaunchOptions';
import { motionTokens } from '@/components/ui/motion/motionTokens';
import { PoliteAccessibilityStatus } from '@/components/ui/accessibility/PoliteAccessibilityStatus';
import { readMountedComposerPresentationSnapshot, requestRegisteredComposerFocus, requestRegisteredComposerSubmit } from '@/components/sessions/presentation/sessionComposerPresentationTargets';
import { ModalCardFooterActions } from '@/modal/components/card/ModalCardFooterActions';
import { useFlowSheetGutterPx } from '@/modal/components/card/ModalCardFrame';
import { useIsBottomSheet } from '@/modal/components/card/sheetDragDismiss';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { KeyboardStickyFooter } from '@/components/ui/keyboardAvoidance/KeyboardStickyFooter';
import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import type { CurrentUiContextVoiceInvocationOutcome } from '@/components/appShell/currentUiContext/currentUiContextVoiceToolPort';
import { ReviewChangeTypeSchema } from '@happier-dev/protocol/reviews/reviewStart';
import type { ComposerRefV1 } from '@happier-dev/protocol/plugins/ui/composerRef';
import { useDiscussionWorkflowProject } from '@/components/discussions/useDiscussionWorkflowProject';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { useExecutionRunLaunchContext } from './useExecutionRunLaunchContext';
import { useExactModelChoice } from '@/components/sessions/modelPicker/useExactModelChoice';
import { useExecutionRunChildChoice } from './useExecutionRunChildChoice';
import {
    applyExecutionRunChildSelection,
    clearExecutionRunChildSelection,
    readExecutionRunOptionValues,
    setExecutionRunOptionValue,
    readExecutionRunChildChoice,
    readExecutionRunFanoutMembers,
    type ExecutionRunChildSelection,
    type ExecutionRunFanoutMember,
} from './executionRunChildChoice';
import { ExecutionRunExactModelRow } from './ExecutionRunExactModelRow';
import { SessionCrewRowMark } from '@/components/sessions/agents/launch/SessionCrewRowMark';
import { readSessionPresentationAgentId } from '@/sync/domains/session/presentation/readSessionPresentationAgentId';
import { followExecutionRunCrewRowSetup, readExecutionRunCrewRowId, useExecutionRunCrewRow } from './executionRunCrewRow';
import { describeCrewRowStartRefusal } from '@/sync/ops/actions/sessionSpawnFailurePresentation';
import { executionRunLauncherDraftKey } from '@/components/sessions/agents/launch/agentStartDrafts';
import { ExecutionRunChildChoiceCard } from './ExecutionRunChildChoiceCard';
import { deriveTranscriptInteractionFromSession } from '@/utils/sessions/deriveTranscriptInteraction';
import { useExecutionRunLauncherDraft } from './useExecutionRunLauncherDraft';
import { useComparisonReviewDraft, type ComparisonReviewDraftInput } from './useComparisonReviewDraft';
import { useReviewEngineInventory } from './useReviewEngineInventory';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import { ComparisonReviewFailure } from './ComparisonReviewFields';
import { ReviewStartBody } from './ReviewStartBody';
import { Switch } from '@/components/ui/forms/Switch';
import { Item } from '@/components/ui/lists/Item';
import { useRevealSelectedRow } from '@/components/ui/lists/collection/useRevealSelectedRow';
import { ReviewStartBranchBase, useReviewStartBranchFacts } from '@/components/reviews/start/ReviewStartBranchBase';
import { reviewReviewerIdForSelectionV1, reviewReviewerIdsForStartV1 } from '@happier-dev/protocol/reviews/reviewStart';
import { parseQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { ReviewEngineOptionsPluginContent } from '@/components/reviews/plugins/ReviewPluginContent';
import { compileReviewLauncherInput, isReviewLauncherReviewerUnavailable, readReviewInventoryItemForReviewer, readReviewLauncherCostConsents, readReviewLauncherFileChangers, reviewLauncherRolesStartApart } from './reviewLauncherSelection';
import { buildReviewStartWorkflowDraftSeed } from './reviewStartWorkflowDraft';
import { storeWorkflowDefinitionDraftSeed } from '@/sync/domains/workflows/workflowDefinitionDraftSeed';
import { COMPOSER_CONTENT_HORIZONTAL_INSET } from '@/components/sessions/agentInput/composerContentInset';
import { useMachineListForServer } from '@/sync/domains/state/storage';

type DraftIdentity = Readonly<{ correlationId: string; inputLocalId: string }>;

function createDraftIdentity(): DraftIdentity {
    return { correlationId: randomUUID(), inputLocalId: randomUUID() };
}

export type ExecutionRunStartedPresentation = ExecutionRunReviewPresentation & Readonly<{
    /** The Run's intent in the person's words — what its tab and header are titled by. */
    title: string | null;
}>;

const UNAVAILABLE_REASON_KEYS = SESSION_EXECUTION_RUN_LAUNCH_UNAVAILABLE_KEYS;
const RUN_SESSION_ADMISSIBLE: ContextualStartAdmissibleSet = { who: ['newAgent'], machine: 'fixed', folder: 'fixed' };
const RUN_DETACHED_ADMISSIBLE: ContextualStartAdmissibleSet = { ...RUN_SESSION_ADMISSIBLE, folder: 'select' };
const RUN_GLOBAL_REVIEW_ADMISSIBLE: ContextualStartAdmissibleSet = { ...RUN_DETACHED_ADMISSIBLE, machine: 'select' };
/** The Agent field's own choice for a crew row: whatever the row is set up with. */
const CREW_ROW_SETUP_OPTION_ID = 'crew-row-setup';
const EMPTY_REVIEW_ENGINE_OPTIONS = Object.freeze({});

/**
 * A fresh start of one refused target with its chosen selection. `waiting` are the other refused
 * targets still owed their own question; `startedRunId` is a Run already started by this launch.
 */
type BoundedStartRetry = Readonly<{
    selection: ExecutionRunChildSelection;
    targetKeys: readonly string[];
    waiting: readonly ExecutionRunFanoutMember[];
    startedRunId: string | null;
    reviewInput?: Record<string, unknown>;
}>;

/**
 * The start's fields, reading from the top, with the box that starts it always in sight. A Details pane's form scrolls
 * itself over its docked box (lab presets-crews-final `review-pane`); a flow sheet's stands on the sheet's one gutter
 * inside the frame's scroll, which takes a phone's question head with it, and its frame pins the Start.
 */
function StartForm(props: Readonly<{ sheetHosted: boolean; dock: React.ReactNode; children: React.ReactNode }>) {
    const styles = stylesheet;
    const sheetGutterPx = useFlowSheetGutterPx();
    return props.sheetHosted
        ? <View testID="execution-run-start-form" style={[styles.root, { paddingHorizontal: sheetGutterPx }]}>{props.children}{props.dock}</View>
        : <View style={styles.pane}>
            <ScrollView testID="execution-run-start-form" style={styles.scroll} contentContainerStyle={styles.root}
                keyboardShouldPersistTaps="handled">{props.children}</ScrollView>
            <KeyboardStickyFooter testID="execution-run-start-dock" style={styles.dock}>{props.dock}</KeyboardStickyFooter>
        </View>;
}

/** A quote and the question under it, as the Agent reads them. */
function withSelectionContext(quote: string | null, question: Readonly<{ text: string; mentions: readonly ComposerStructuredInputMention[] }>) {
    const text = quote ? `${quote}\n\n${question.text}` : question.text;
    return { text, mentions: reconcileStructuredInputMentionsWithText({ previousText: question.text, nextText: text, mentions: question.mentions }) };
}

/** A review's scope fields: What to review (ReviewStartSubject) asks these, Advanced asks the rest. */
function isReviewScopeFieldPath(path: string): boolean {
    return path === 'changeType' || path === 'base' || path.startsWith('base.');
}

const stylesheet = StyleSheet.create((theme) => ({
    // The view owns its gutter and its one scroll, so the Details pane and the phone Start sheet frame
    // it the same way (lab flRun `review`/`reviewP`): the start reads from the top, under the header.
    pane: {
        flex: 1,
        minHeight: 0,
    },
    scroll: {
        flex: 1,
    },
    reviewProfiles: { padding: theme.space.s12, paddingBottom: 0 },
    dock: {
        gap: theme.space.s8,
        paddingHorizontal: theme.space.s16,
        paddingTop: theme.space.s8,
        paddingBottom: theme.space.s12,
    },
    // The footer's Machine chip with its state word (lab `start-unavailable`: "MacBook Pro · Offline").
    footerWhere: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s8, flexShrink: 1 },
    footerState: { color: theme.colors.text.tertiary },
    root: {
        flexGrow: 1,
        gap: theme.space.s12,
        paddingHorizontal: theme.space.s16,
        paddingTop: theme.space.s8,
        paddingBottom: theme.space.s16,
    },
    // The participant composer brings the transcript column's gutter; inside the form it hangs that
    // gutter so its card shares the one edge with the lead, Who answers and the foot.
    composerHang: {
        marginHorizontal: -COMPOSER_CONTENT_HORIZONTAL_INSET,
    },
    memberTitle: {
        color: theme.colors.text.primary,
        paddingHorizontal: theme.space.s12,
        paddingTop: theme.space.s12,
    },
    // The options popover gives its content no inset of its own.
    setupPanel: { padding: theme.space.s8 },
    foot: {
        color: theme.colors.text.secondary,
        ...Typography.variant('meta'),
    },
}));

export const SessionInteractiveExecutionRunDraftView = React.memo((props: Readonly<{
    sessionId: string | null;
    workspace?: Readonly<{ machineId: string; cwd: string }>;
    serverId?: string | null;
    onRunStarted: (
        runId: string,
        recovery?: Readonly<{ retryInputLocalId: string; initialText?: string }>,
        presentation?: ExecutionRunStartedPresentation,
    ) => void;
    /** A modal host closes after a Review is accepted, before navigation to its Artifact. */
    onStartAccepted?: () => void;
    /**
     * Host-provided text. Without a `launchOrigin` it seeds the composer. With a Discussion
     * `launchOrigin` it is the selected messages: shown as the draft's context (never as text the
     * person writes their question around) and sent to the agent ahead of the prompt.
     */
    initialText?: string;
    /** Host context seeds the existing Run draft; retained edits still win on reopen. */
    initialActionInput?: Readonly<Record<string, unknown>>;
    comparisonReview?: ComparisonReviewDraftInput | null;
    /** Host selection authors through this form without starting a Review. */
    reviewSelectionProjection?: ReviewInputSelectionProjection;
    capturedSubjectLabel?: string | undefined;
    selectionIsCurrent?: () => boolean;
    onLaunchSelection?: (selection: ReviewInputSelection) => void;
    launchOrigin?: DiscussionSelectionSourceV1 & Readonly<{ draftCorrelationId: string }>;
    autoFocusComposer?: boolean;
    /**
     * What the first message starts (lab `convo-S1`–`S3`): a review, a plan or a delegated task
     * through their canonical Actions, or — without an intent — a plain conversation that stays
     * open beside the Session. Either way nothing exists until the first Send.
     */
    intent?: ExecutionRunIntent | null;
    /**
     * A role the start begins with (Second opinion: a review run by `second_opinion`). The person
     * can still change it from the start's Role chip or engine popover.
     */
    roleId?: string | null;
    /** The Subagent row of this Session's crew a delegated task starts as. Its own Setup runs until the person picks an Agent. */
    crewRowId?: string | null;
    /** What the tab calls this start ("Second opinion"); the heading says the same, never a second name. */
    heading?: string | null;
    /**
     * A sheet hosts this Review start (lab `start-sheet`): its band names it, and its footer carries the Machine,
     * Save as workflow, Cancel and the Start primary, which sends the composer's draft through its own submission.
     */
    sheet?: Readonly<{ onFooterChange: (footer: React.ReactNode) => void; onCancel: () => void }>;
}>) => {
    const router = useRouter();
    const intent = props.intent ?? null;
    const optionsIntent: ExecutionRunIntent = intent ?? 'delegate';
    const styles = stylesheet;
    const selectionContext = props.launchOrigin ? props.initialText?.trim() || null : null;
    const composerInitialText = props.launchOrigin ? undefined : props.initialText;
    const { theme } = useUnistyles();
    const explicitServerId = props.serverId?.trim() || null;
    const preferredServerId = usePreferredServerIdForSession({
        serverId: explicitServerId,
        sessionId: props.sessionId ?? '',
    });
    const serverId = props.sessionId === null ? explicitServerId : preferredServerId;
    const [chosenWorkspace, setChosenWorkspace] = React.useState<typeof props.workspace>();
    const choosingReviewWorkspace = intent === 'review' && props.sessionId === null && !props.workspace && !props.comparisonReview;
    // A Review started outside a Session opens where New Session would, until the person chooses its place.
    const { binding: placeLifetime } = useServerCredentialAccountScopeBinding(choosingReviewWorkspace ? serverId : null);
    const startingPlace = useDiscussionWorkflowProject(placeLifetime, choosingReviewWorkspace).target;
    const startingWorkspace = React.useMemo(() => startingPlace && isWorkflowProjectTarget(startingPlace)
        ? { machineId: startingPlace.machineId, cwd: startingPlace.directory } : undefined, [startingPlace]);
    const workspace = chosenWorkspace ?? props.workspace ?? startingWorkspace;
    const reviewMachines = useMachineListForServer(serverId ?? '', choosingReviewWorkspace);
    const selectingReviewInput = props.reviewSelectionProjection !== undefined;
    const runtimeSessionId = selectingReviewInput ? null : props.sessionId;
    const credentialSelectionOnly = props.reviewSelectionProjection === 'executionRunLaunch';
    const launcher = useExecutionRunLaunchContext(props.sessionId, serverId, workspace, runtimeSessionId === null);
    const { session, accountBinding, accountLifetime, exactSettings, settings, profileCatalogReady, acpCatalogSnapshot, enabledAgentIds, defaultBackend,
        backendTarget, inheritedModelSelection, inheritedConnectedAccountModel, inheritedOptionValues, inheritedTeamCredentialModel, resolveInheritedModelLabel, inheritedRoutePresentation, inheritedConnectedServicesSelection, machineId, machineReachable, machineReachability, bringsOwnAgents, startAction, detachedProtocol } = launcher;
    const [mountedComposerRef, setMountedComposerRef] = React.useState<Extract<ComposerRefV1, { kind: 'participantMessage' | 'newSession' }> | null>(null);
    const initialComposerFocusApplied = React.useRef(false);
    const sessionLaunchability = useSessionExecutionRunLaunchability(
        runtimeSessionId ?? '',
        runtimeSessionId === null ? null : session,
        serverId,
    );
    const { state: machineCapabilitiesState } = useMachineCapabilitiesCache({
        machineId,
        enabled: Boolean(machineId),
        ...(serverId ? { serverId } : {}),
        request: { requests: [{ id: 'tool.executionRuns', ...(runtimeSessionId ? { params: { sessionId: runtimeSessionId } } : {}) }] },
    });
    const executionRunsEnabled = useFeatureEnabled('execution.runs', { scopeKind: 'spawn', serverId });
    // A Review names its reviewers from the computer's own list, so it waits until that was read.
    const startsUnreadMachine = runtimeSessionId !== null && intent !== 'review' && sessionLaunchability.startsUnreadMachine;
    const canLaunchExecutionRuns = runtimeSessionId === null
        ? executionRunsEnabled === true && machineReachable && detachedProtocol?.result.ok === true
        : sessionLaunchability.canLaunchExecutionRuns || startsUnreadMachine;
    const launchUnavailableReason = runtimeSessionId === null
        ? executionRunsEnabled !== true ? 'notEnabled' : machineReachability === 'unreachable' ? 'machineOffline' : null
        : sessionLaunchability.launchUnavailableReason;
    const executionRunsBackends = runtimeSessionId === null
        ? extractExecutionRunsBackendsFromMachineCapabilitiesState(machineCapabilitiesState) ?? {}
        : sessionLaunchability.executionRunsBackends;
    const daemonMergedProjection = useDaemonMergedProjectionInputs({
        sections: DAEMON_AGENT_CATALOG_SECTIONS,
        machineId,
        serverId: serverId ?? null,
        enabled: Boolean(machineId),
    });
    // Which Agents the Machine really has; the New Session picker reads the same inventory.
    const machineAgents = useMachineAgents({ machineId, serverId, load: Boolean(machineId) });
    const browserContextRuntime = useSessionBrowserContextRuntimeContext();
    const [phase, setPhase] = React.useState<'idle' | 'starting' | 'reconciling' | 'unresolved'>('idle');
    const [error, setError] = React.useState<string | ActionExecuteFailure | null>(null);
    const failurePresentation = error && typeof error !== 'string' ? presentActionExecutionFailure(error,
        t('common.requestFailed'), { reviewStart: intent === 'review' }) : null;
    const launcherDraftKey = executionRunLauncherDraftKey({
        intent,
        roleId: props.roleId,
        crewRowId: props.crewRowId,
        discussionCorrelationId: props.launchOrigin?.draftCorrelationId,
        comparisonReview: props.comparisonReview ?? undefined,
    });
    const launcherDraft = useExecutionRunLauncherDraft({
        lifetime: accountLifetime,
        sessionId: selectingReviewInput ? null : props.sessionId,
        draftKey: launcherDraftKey,
        actionId: resolveExecutionRunLauncherActionId(optionsIntent),
        comparisonReview: props.comparisonReview ?? undefined,
        correlationId: props.launchOrigin?.draftCorrelationId,
        createDefaultInput: () => {
            const defaults = buildExecutionRunActionDraftInputForUi({
                actionId: resolveExecutionRunLauncherActionId(optionsIntent),
                sessionId: props.sessionId,
                // A review asks who reviews; it never silently picks the Session's own Agent.
                defaultBackendTarget: intent === 'review' ? null : backendTarget,
                defaultBackendId: defaultBackend?.defaultBackendId ?? null,
                instructions: '',
                // The Report chip sends the Account's existing default explicitly.
                extra: {
                    ...props.initialActionInput,
                    ...(props.comparisonReview?.preselectedEngineIds && !props.initialActionInput?.reviewers
                        ? { reviewers: props.comparisonReview.preselectedEngineIds.map(engineId => ({ kind: 'engine', engineId })) } : {}),
                    ...(props.sessionId === null && props.workspace ? { cwd: props.workspace.cwd } : {}),
                    ...(props.roleId ? { roleId: props.roleId } : {}),
                    ...(props.crewRowId ? { crewRowId: props.crewRowId } : {}),
                    notifyParentOnCompletion: props.sessionId === null ? false : resolveExecutionRunNotifyParentDefaultV1({
                        runClass: intent ? 'bounded' : 'long_lived',
                        accountDefault: settings.executionRunsNotifyParentOnCompletionDefault,
                    }),
                },
            });
            if (!props.crewRowId) return defaults;
            // The row decides its Agent and permission; a default sent here would replace them.
            const { permissionMode: _permission, ...rest } = followExecutionRunCrewRowSetup(defaults);
            return rest;
        },
    });
    const { identity, setIdentity, actionInput, setActionInput: setNormalizedActionInput, setUserActionInput: setActionInput } = launcherDraft;
    const reviewInventory = useReviewEngineInventory({
        scope: reviewScopeForInput(actionInput),
        actionInput,
        enabled: intent === 'review',
        sessionId: props.sessionId,
        machineId: machineId ?? undefined,
        serverId,
        accountBinding,
    });
    const reviewEngineInventory = reviewInventory.status === 'ready' ? reviewInventory.inventory : undefined;
    const reviewProfileRefusal = React.useMemo(() => {
        if (intent !== 'review' || !reviewEngineInventory) return null;
        const reviewers = readReviewLauncherSteps(actionInput).flatMap(step => step.reviewers);
        const refused = reviewers.find(reviewer => isReviewLauncherReviewerUnavailable(reviewEngineInventory, reviewer));
        if (refused?.kind !== 'engine') return null;
        const noneCanRun = !reviewers.some(reviewer => reviewer.kind !== 'person' && !isReviewLauncherReviewerUnavailable(reviewEngineInventory, reviewer));
        const code = readReviewInventoryItemForReviewer(reviewEngineInventory, refused)?.unavailableCode;
        return code ? { error: code, failure: { ok: false as const, error: code, errorCode: code }, noneCanRun }
            : { error: t('common.unavailable'), noneCanRun };
    }, [actionInput, intent, reviewEngineInventory]);
    const comparisonReview = useComparisonReviewDraft({
        sessionId: props.sessionId,
        machineId: machineId ?? undefined,
        serverId,
        comparisonReview: props.comparisonReview ?? null,
        actionInput,
        setActionInput,
        reviewInventory,
    });
    const options = useExecutionRunLauncherOptionsModel({
        sessionId: props.sessionId,
        intent: optionsIntent,
        actionInput,
        setActionInput: setNormalizedActionInput,
        setUserActionInput: setActionInput,
        singleTarget: intent !== 'review',
        enabledAgentIds,
        executionRunsBackends,
        reviewEngines: reviewEngineInventory?.items,
        acpCatalogSnapshot,
        initialBackendTarget: backendTarget,
        inheritedModelSelection,
        inheritedTeamCredentialModel,
        inheritedRoutePresentation,
        inheritedConnectedServicesSelection,
        fallbackAgentId: defaultBackend?.defaultAgentId ?? null,
        machineCapabilitiesState,
        mergedBackendProjectionById: daemonMergedProjection.inputs?.mergedBackendProjectionById ?? null,
        mergedProviderProjectionById: daemonMergedProjection.inputs?.mergedProviderProjectionById ?? null,
        machineAgents: machineAgents.agents,
        bringsOwnAgents,
        startsUnreadMachine,
        backendEnabledByTargetKey: settings.backendEnabledByTargetKey,
    });
    const crewRowId = readExecutionRunCrewRowId(intent, actionInput);
    const crewRow = useExecutionRunCrewRow({ crewRowId, session, serverId, scope: accountBinding?.scope ?? null,
        sessionAgentTitle: options.initialBackendChoice?.title ?? null });
    const sessionAgentId = session ? readSessionPresentationAgentId(session) : null;
    const crewRowRefusal = crewRowId && error && typeof error !== 'string' ? describeCrewRowStartRefusal(error.errorCode, error.details) : null;
    // An unconfirmed Start in a Session can be looked up: its Runs show it, and resuming the Session reaches its runner.
    // A Review asked only of people starts no Run, so it keeps the shared sentence.
    const startsRun = intent !== 'review' || reviewReviewerIdsForStartV1({
        reviewers: readReviewLauncherReviewers(actionInput), steps: [...readReviewLauncherSteps(actionInput)],
    }).length > 0;
    const failureReason = props.sessionId !== null && startsRun && error && typeof error !== 'string' && isActionOutcomeUnknownErrorCodeV1(error.errorCode)
        ? t('sessionDrafts.executionRunStart.submittedUnknown') : crewRowRefusal ?? failurePresentation?.reason ?? null;
    const errorMessage = typeof error === 'string' ? error : failureReason;
    // Start sits in the sheet's footer, so a refusal below the fold would leave the press unanswered.
    const errorRef = useRevealSelectedRow<View>(errorMessage, true);
    const childChoice = useExecutionRunChildChoice();
    const reviewOptions = useReviewExecutionRunLaunchOptions({
        launcher,
        sessionId: props.sessionId,
        serverId,
        backendChoices: options.backendChoices,
        selectedBackendChoice: options.selectedBackendChoice,
        actionInput,
        setActionInput,
        inheritedSelection: options.inheritedDraftTeamCredentialModel,
        onSelectionChange: () => setError(null),
        credentialSelectionOnly,
        busy: phase !== 'idle',
    });
    const { teamCredential, secretState: secretOverlayState } = reviewOptions;
    const machine = useExecutionRunMachineName(session, serverId, workspace?.machineId);
    const sleepingMachine = useSleepingMachine(serverId ?? null, machine.machineId);
    const runIdRef = React.useRef<string | null>(null);
    const notifiedRunIdRef = React.useRef<string | null>(null);
    const submitInFlightRef = React.useRef(false);
    const startedTitleRef = React.useRef<string | null>(null);
    const notifyRunStarted = React.useCallback((runId: string, recovery?: Readonly<{ retryInputLocalId: string; initialText?: string }>) => {
        if (notifiedRunIdRef.current === runId) return;
        notifiedRunIdRef.current = runId;
        const presentation: ExecutionRunStartedPresentation = { title: startedTitleRef.current };
        props.onRunStarted(runId, recovery, presentation);
    }, [props.onRunStarted]);

    const findCorrelatedRun = React.useCallback(async (): Promise<string | null> => {
        // Detached external starts carry no Session correlation contract. An unknown
        // outcome remains explicitly unresolved instead of guessing from another Run.
        if (props.sessionId === null) return null;
        setPhase('reconciling');
        const listed = await sessionExecutionRunList(
            props.sessionId,
            {},
            serverId ? { serverId } : undefined,
        );
        if (!('runs' in listed)) return null;
        const matches = listed.runs.filter((run) => {
            const launchOrigin = run.launchOrigin;
            if (
                !launchOrigin
                || launchOrigin.kind === 'external'
                || launchOrigin.draftCorrelationId !== identity.correlationId
            ) {
                return false;
            }
            return props.launchOrigin
                ? launchOrigin.kind === 'discussion'
                    && launchOrigin.serverId === props.launchOrigin.serverId
                    && launchOrigin.discussionId === props.launchOrigin.discussionId
                    && launchOrigin.messageIds.length === props.launchOrigin.messageIds.length
                    && launchOrigin.messageIds.every((messageId, index) => messageId === props.launchOrigin?.messageIds[index])
                : launchOrigin.kind === 'session'
                    && launchOrigin.sessionId === props.sessionId;
        });
        return matches.length === 1 ? matches[0]!.runId : null;
    }, [identity.correlationId, props.launchOrigin, props.sessionId, serverId]);

    const reviewCostConsents = React.useMemo(() => intent === 'review'
        ? readReviewLauncherCostConsents(actionInput, options.backendChoices, reviewEngineInventory) : [],
    [actionInput, intent, options.backendChoices, reviewEngineInventory]);
    const { items: roles, status: rolesStatus } = useRoleRailCatalog();
    const reviewFileChangers = React.useMemo(() => intent === 'review'
        ? readReviewLauncherFileChangers(actionInput, options.backendChoices, roles) : null, [actionInput, intent, options.backendChoices, roles]);
    const reviewSessionRoute = React.useMemo(() => backendTarget ? {
        agentTargetKey: buildBackendTargetKeyV2(backendTarget),
        selection: inheritedConnectedAccountModel ?? inheritedModelSelection, label: resolveInheritedModelLabel(inheritedModelSelection),
        connectedServices: inheritedConnectedServicesSelection, teamCredentialModel: inheritedTeamCredentialModel,
    } : undefined, [backendTarget, inheritedConnectedAccountModel, inheritedModelSelection, inheritedConnectedServicesSelection, inheritedTeamCredentialModel, resolveInheritedModelLabel]);
    const reviewInheritedModel = React.useMemo(() => intent === 'review'
        ? { ...(reviewSessionRoute ?? { selection: null, label: null }), rolesStartApart: reviewLauncherRolesStartApart(actionInput), inventory: reviewEngineInventory,
            engineRoles: new Map(roles.flatMap(role => role.agentTargetKey ? [[role.roleId, role.engineLabel] as const] : [])) } : undefined,
    [actionInput, intent, reviewEngineInventory, reviewSessionRoute, roles]);
    const reviewStartBlocked = intent === 'review' && !selectingReviewInput && (
        (startsRun && reviewInventory.status !== 'ready')
        || reviewProfileRefusal?.noneCanRun === true
        || reviewCostConsents.some(cost => !cost.accepted)
        || (props.comparisonReview != null && !comparisonReview.plan.canStart)
    );
    /**
     * A review, plan or delegated task: the first message is its instructions, started through the
     * canonical Action (several reviewers fan out there). The captured message is accepted only once
     * the Action returns a Run; a refusal leaves the draft as it was.
     */
    const submitBoundedStartRef = React.useRef<((
        boundedIntent: ExecutionRunIntent,
        submission: ParticipantComposerPreparedSubmission,
        retry?: BoundedStartRetry,
    ) => Promise<void>) | undefined>(undefined);
    const submitBoundedStart = React.useCallback(async (
        boundedIntent: ExecutionRunIntent,
        submission: ParticipantComposerPreparedSubmission,
        retry?: BoundedStartRetry,
    ) => {
        if (submitInFlightRef.current) throw new Error(t('common.loading'));
        if (!retry && reviewStartBlocked) throw new ParticipantComposerSubmissionHeld();
        const targetFieldPath = resolveExecutionRunTargetFieldPath(boundedIntent);
        const draftInput: Record<string, unknown> = {
            ...comparisonReview.launchInput,
            instructions: submission.text,
            ...(secretOverlayState.overlay ? { secretReferenceOverlay: secretOverlayState.overlay } : {}),
        };
        const compiled = boundedIntent === 'review' ? compileReviewLauncherInput(draftInput, submission.text,
            props.sessionId && serverId ? { sessionId: props.sessionId, serverId } : null) : draftInput;
        const drafted = boundedIntent === 'review' && !selectingReviewInput
            ? nameReviewLauncherAgentDefaults(compiled, options.backendChoices, reviewInheritedModel) : compiled;
        // A chosen default or model is a fresh start of the one refused target it answers (D9).
        const input = retry
            ? applyExecutionRunChildSelection(boundedIntent === 'review'
                ? selectReviewLauncherRetryReviewers({ ...retry.reviewInput, ...drafted,
                    reviewers: retry.reviewInput?.reviewers ?? drafted.reviewers }, retry.targetKeys)
                : { ...drafted, [targetFieldPath]: retry.targetKeys }, retry.selection)
            : drafted;
        const selectionCapture = launcherDraft.captureSelection();
        const validationError = resolveActionInputValidationError({
            sessionId: props.sessionId,
            input,
            spec: options.actionSpec as never,
            fields: options.fields as never,
        });
        if (validationError) {
            setError(validationError);
            throw new ParticipantComposerSubmissionHeld();
        }
        if (!accountLifetime?.isCurrent() || !secretOverlayState.readiness.ok || !teamCredential.available) {
            throw new Error(t('common.unavailable'));
        }
        submitInFlightRef.current = true;
        childChoice.begin();
        setError(null);
        setPhase('starting');
        try {
            if (props.reviewSelectionProjection) {
                const selection = await settleReviewInputSelection({
                    launcher,
                    draft: input,
                    operationId: identity.correlationId,
                    isCurrent: props.selectionIsCurrent ?? accountLifetime.isCurrent,
                    projection: props.reviewSelectionProjection,
                });
                setPhase('idle');
                if (selection) props.onLaunchSelection?.(selection);
                else setError(t('common.unavailable'));
                return;
            }
            const comparisonStart = props.comparisonReview && boundedIntent === 'review'
                ? await comparisonReview.submit({ start: startAction, input, instructions: submission.text, operationId: identity.correlationId })
                : null;
            if (comparisonStart && !comparisonStart.actionResult) {
                const { comparison } = comparisonStart;
                const failure = readActionFailureEnvelope(comparison);
                if (failure) throw createActionExecuteFailureError(failure);
                throw new Error(comparison.ok ? t('common.requestFailed') : comparison.error);
            }
            const result = comparisonStart?.actionResult ?? await startAction(options.actionId, input, identity.correlationId);
            const members = readExecutionRunFanoutMembers(result);
            // A target whose Agent can't follow this Session asks D9's question, with host proof that
            // nothing started for it. Members that started keep their Runs and members of unknown
            // outcome stay unknown: the draft keeps only the refused targets, so neither starts again.
            // Each refused target asks its own question, one at a time: a choice is addressed to the one
            // Agent it names, so it resubmits that target alone while the others wait their turn.
            const startedRunId = members.find((member) => member.runId !== null)?.runId ?? retry?.startedRunId ?? null;
            const refused = [...members.filter((member) => member.choice !== null), ...(retry?.waiting ?? [])];
            if (refused.length > 0) {
                const [next, ...waiting] = refused;
                if (retry || refused.length < members.length) {
                    const refusedKeys = refused.map((member) => member.key);
                    setActionInput((previous) => ({ ...(boundedIntent === 'review'
                        ? { ...previous, reviewers: selectReviewLauncherRetryReviewers(retry?.reviewInput ?? drafted, refusedKeys).reviewers }
                        : { ...previous, [targetFieldPath]: refusedKeys }),
                        ...(comparisonStart?.capturedComparisonId ? { comparisonId: comparisonStart.capturedComparisonId } : {}),
                    }));
                }
                childChoice.offer(next!.choice, (selection) => submitBoundedStartRef.current?.(
                    boundedIntent, submission, { selection, targetKeys: [next!.key], waiting, startedRunId,
                        ...(boundedIntent === 'review' ? { reviewInput: retry?.reviewInput ?? drafted } : {}) }) ?? Promise.resolve());
                throw new ParticipantComposerSubmissionHeld();
            }
            const reviewStart = boundedIntent === 'review' ? readReviewStartActionResultV1(result, {
                reviewers: readReviewLauncherReviewers(input), steps: [...readReviewLauncherSteps(input)],
            }) : null;
            if (reviewStart && reviewStart.kind !== 'outcome_unknown' && reviewStart.reviewRound
                && (reviewStart.kind === 'workflow' || reviewStart.runs.length > 0 || reviewStart.failed.length === 0)) {
                launcherDraft.clearAcceptedSelection(selectionCapture, submission.onOutboundHandoff());
                setPhase('idle');
                props.onStartAccepted?.();
                router.push(reviewViewRoute(reviewStart.reviewRound.reviewId, serverId ? { serverId } : undefined) as never);
                return;
            }
            // Several reviewers start as one group (`display.groupId`); its pane shows them all, so
            // any member that started opens it, and the start is accepted. Members that didn't
            // start are said out loud, not dropped; only a start where none did is refused.
            const runId = startedRunId;
            if (!runId) {
                const failure = readActionFailureEnvelope(readActionExecutionFailureRecord(result));
                if (failure) throw createActionExecuteFailureError(failure);
                throw new Error(resolveActionExecutionFailureMessage(result, t('common.requestFailed'),
                    { reviewStart: boundedIntent === 'review' }) ?? t('common.requestFailed'));
            }
            const notStarted = members.filter((member) => member.runId === null).map((member) => (
                options.backendChoices.find((choice) => choice.targetKey === member.key || choice.backendId === member.key)?.title ?? member.key
            ));
            launcherDraft.clearAcceptedSelection(selectionCapture, submission.onOutboundHandoff());
            setPhase('idle');
            props.onRunStarted(runId, undefined, {
                title: resolveExecutionRunLaunchTitle({
                    intent: boundedIntent,
                    instructions: submission.displayText ?? submission.text,
                }),
                ...(notStarted.length > 0 ? { reviewersNotStarted: notStarted } : {}),
                ...(comparisonStart?.comparison.ok ? {
                    comparisonId: comparisonStart.comparison.comparisonId,
                    reviewRunIds: comparisonStart.comparison.reviewRunIds,
                    narrationError: comparisonStart.comparison.narrationError,
                    walkthrough: comparisonReview.plan.walkthrough,
                } : {}),
            });
        } catch (cause) {
            setPhase('idle');
            if (cause instanceof ParticipantComposerSubmissionHeld) throw cause;
            const failureLabelKey = getSessionInputFailureLabelKey(cause);
            setError(readActionFailureEnvelope(cause) ?? (failureLabelKey
                ? t(failureLabelKey)
                : cause instanceof Error ? cause.message : t('common.requestFailed')));
            throw new ParticipantComposerSubmissionHeld();
        } finally {
            submitInFlightRef.current = false;
        }
    }, [accountLifetime, childChoice.begin, childChoice.offer, comparisonReview.submit, comparisonReview.launchInput, launcher, startAction, identity.correlationId, options.actionId, options.actionSpec, options.backendChoices, options.fields, props.comparisonReview, props.reviewSelectionProjection, props.selectionIsCurrent, props.onLaunchSelection, props.onRunStarted, props.onStartAccepted, props.sessionId, reviewEngineInventory, reviewInheritedModel, selectingReviewInput, reviewStartBlocked, router, secretOverlayState.overlay, secretOverlayState.readiness.ok, teamCredential.available]);

    submitBoundedStartRef.current = submitBoundedStart;

    const submitConversationStartRef = React.useRef<((submission: ParticipantComposerPreparedSubmission, childSelection?: ExecutionRunChildSelection) => Promise<void>) | undefined>(undefined);
    const submitConversationStart = React.useCallback(async (submission: ParticipantComposerPreparedSubmission,
        childSelection?: ExecutionRunChildSelection) => {
        if (submitInFlightRef.current) {
            throw new Error(t('common.loading'));
        }
        const selectionCapture = launcherDraft.captureSelection();
        const structuredInput = readHappierStructuredInputV1FromMeta(submission.metaOverrides);
        const startOptions = options.selectedBackendChoice
            ? resolveRowlessExecutionRunStartOptions({
                choice: options.selectedBackendChoice,
                conversation: {
                    sessionId: props.sessionId,
                    text: selectionContext ? `${selectionContext}\n\n${submission.text}` : submission.text,
                    localInputId: submission.localId,
                    ...(structuredInput ? { structuredInput } : {}),
                },
                input: {
                    ...actionInput,
                    ...(secretOverlayState.overlay
                        ? { secretReferenceOverlay: secretOverlayState.overlay }
                        : {}),
                },
            })
            : { ok: false as const };
        submitInFlightRef.current = true;
        childChoice.begin();
        setError(null);
        setPhase('starting');
        let handedOff = false;
        let startIssued = false;
        let runDraftPromotion: Readonly<{
            owner: MutableComposerDocumentOwner;
            acceptedCurrentness: ComposerDraftFieldCurrentness;
        }> | null = null;
        try {
            if (!startOptions.ok || !accountLifetime?.isCurrent() || !secretOverlayState.readiness.ok || !teamCredential.available) {
                throw new Error(t('common.unavailable'));
            }
            let runId = runIdRef.current;
            if (!runId) {
                const intentTitle = resolveExecutionRunIntentTitle(readableMessageText(submission.displayText ?? submission.text));
                startedTitleRef.current = intentTitle;
                const launchOrigin = props.launchOrigin
                    ? { ...props.launchOrigin, draftCorrelationId: identity.correlationId }
                    : props.sessionId === null ? undefined : { kind: 'session' as const, sessionId: props.sessionId, draftCorrelationId: identity.correlationId };
                const startInput = {
                    ...startOptions.options,
                    ...(intentTitle ? { display: { title: intentTitle } } : {}),
                    // Each attempt carries its own correlation so a lost response can be
                    // reconciled; a Discussion launch keeps its selection provenance.
                    ...(launchOrigin ? { launchOrigin } : {}),
                };
                const started = await startAction('execution.run.start',
                    childSelection ? applyExecutionRunChildSelection(startInput, childSelection) : startInput,
                    identity.correlationId, launchOrigin);
                startIssued = true;
                const parsedStart = started.ok ? ExecutionRunStartResponseSchema.safeParse(started.result) : null;
                if (parsedStart?.success) {
                    runId = parsedStart.data.runId;
                } else if (started.ok || readExecutionRunStartRunCreation(started.details) !== 'noRunCreated') {
                    runId = await findCorrelatedRun();
                }
                if (!runId) {
                    const knownNoRun = !started.ok
                        && readExecutionRunStartRunCreation(started.details) === 'noRunCreated';
                    // The Agent can't follow this Session's route (D9): the draft stays and the
                    // chooser asks for its default or an exact model; that choice is a fresh start.
                    if (knownNoRun && childChoice.offer(readExecutionRunChildChoice(started), (selection) => submitConversationStartRef.current?.(submission, selection) ?? Promise.resolve())) {
                        setPhase('idle');
                        throw new ParticipantComposerSubmissionHeld();
                    }
                    setPhase(knownNoRun ? 'idle' : 'unresolved');
                    // An unknown outcome is not a failure: the Run may already exist, so the copy
                    // says so and warns that another Start may create a second conversation.
                    setError(knownNoRun ? started : t('sessionDrafts.executionRunStart.unresolved'));
                    throw new ParticipantComposerSubmissionHeld();
                }
                runIdRef.current = runId;
            }

            if (props.sessionId === null) {
                if (!accountLifetime.isCurrent()) throw new ParticipantComposerSubmissionHeld();
                handedOff = true;
                launcherDraft.clearAcceptedSelection(selectionCapture, submission.onOutboundHandoff());
                notifyRunStarted(runId);
                setPhase('idle');
                return;
            }

            // Until the message is accepted, the Run's own draft holds all of it, the quote included.
            const unsent = withSelectionContext(selectionContext, submission.draft);
            writeExistingSessionDraft({
                scope: accountLifetime.scope,
                sessionId: props.sessionId,
                runId,
                patch: {
                    text: unsent.text,
                    mentions: unsent.mentions,
                    attachments: [...submission.draft.attachments],
                },
            });
            const runDraftOwner = createRepositoryComposerDocumentOwner({
                scope: accountLifetime.scope,
                scopeLifetime: accountLifetime,
                ref: { kind: 'participantMessage', sessionId: props.sessionId, instanceId: identity.inputLocalId },
                address: { kind: 'run', sessionId: props.sessionId, runId },
                isCurrent: accountLifetime.isCurrent,
            });
            const acceptedCurrentness = runDraftOwner.captureCurrentness();
            runDraftPromotion = { owner: runDraftOwner, acceptedCurrentness };

            // The selected messages travel ahead of the prompt so the agent reads both; the transcript
            // shows only what the person wrote, and the Run header shows the context as its chip.
            const outboundText = selectionContext ? `${selectionContext}\n\n${submission.text}` : submission.text;
            const outboundDisplayText = selectionContext ? submission.displayText ?? submission.text : submission.displayText;
            await sync.submitMessage(
                props.sessionId,
                outboundText,
                outboundDisplayText,
                submission.metaOverrides,
                {
                    ...(serverId ? { serverId } : {}),
                    recipient: { kind: 'execution_run', runId },
                    ...(submission.requestedAction ? { requestedAction: submission.requestedAction } : {}),
                    localId: submission.localId,
                    callerSurface: 'participant_composer',
                    onOutboundHandoff: () => {
                        handedOff = true;
                        const residual = submission.onOutboundHandoff();
                        launcherDraft.clearAcceptedSelection(selectionCapture, residual);
                        promoteAcceptedComposerDocument({
                            residual: {
                                text: residual.text,
                                structuredInputMentions: residual.mentions,
                                composerAttachments: residual.attachments,
                            },
                            destination: runDraftOwner,
                            destinationAcceptedCurrentness: acceptedCurrentness,
                        });
                    },
                },
            );
            notifyRunStarted(runId);
            setPhase('idle');
        } catch (cause) {
            if (runIdRef.current) {
                if (!handedOff && runDraftPromotion) {
                    const current = submission.readCurrentDraft();
                    const unsent = withSelectionContext(selectionContext, current);
                    promoteAcceptedComposerDocument({
                        residual: {
                            text: unsent.text,
                            structuredInputMentions: unsent.mentions,
                            composerAttachments: current.attachments,
                        },
                        destination: runDraftPromotion.owner,
                        destinationAcceptedCurrentness: runDraftPromotion.acceptedCurrentness,
                    });
                }
                notifyRunStarted(runIdRef.current, handedOff ? undefined : { retryInputLocalId: submission.localId,
                    ...(props.sessionId === null ? { initialText: submission.readCurrentDraft().text } : {}) });
                setPhase('idle');
            } else if (!startIssued) {
                // The refusal happened before any start reached the Home, so nothing can
                // exist to reconcile and the draft stays editable. Only a start that was
                // actually issued keeps the unresolved recovery the try block chose.
                setPhase('idle');
            }
            if (cause instanceof ParticipantComposerSubmissionHeld) throw cause;
            const failureLabelKey = getSessionInputFailureLabelKey(cause);
            const message = failureLabelKey
                ? t(failureLabelKey)
                : cause instanceof Error ? cause.message : t('errors.failedToSendMessage');
            setError(readActionFailureEnvelope(cause) ?? message);
            throw new ParticipantComposerSubmissionHeld();
        } finally {
            submitInFlightRef.current = false;
        }
    }, [accountLifetime, actionInput, childChoice.begin, childChoice.offer, startAction, findCorrelatedRun, identity, notifyRunStarted, options.selectedBackendChoice, props.launchOrigin, props.sessionId, secretOverlayState.overlay, secretOverlayState.readiness.ok, selectionContext, serverId, teamCredential.available]);

    submitConversationStartRef.current = submitConversationStart;

    const submitPreparedMessage = React.useCallback(
        (submission: ParticipantComposerPreparedSubmission) => (intent
            ? submitBoundedStart(intent, submission)
            : submitConversationStart(submission)),
        [intent, submitBoundedStart, submitConversationStart],
    );

    const editable = phase === 'idle';
    const canSendMessages = props.sessionId === null ? accountLifetime?.isCurrent() === true
        : session !== null && deriveTranscriptInteractionFromSession(session).canSendMessages;
    const unavailable = exactSettings === null
        || !profileCatalogReady
        || (props.sessionId !== null && !session)
        || !canSendMessages
        || canLaunchExecutionRuns !== true
        || reviewStartBlocked
        || options.targetRequirement !== null
        || !secretOverlayState.readiness.ok
        || !teamCredential.available
        || (options.selectedProfileId !== '' && (
            options.selectedProfileChoice?.disabled !== false || !options.selectedProfileMatchesSelectedBackend
        ));
    React.useEffect(() => {
        if (!props.autoFocusComposer || !mountedComposerRef || unavailable || !editable || initialComposerFocusApplied.current) return;
        initialComposerFocusApplied.current = requestRegisteredComposerFocus(mountedComposerRef);
    }, [editable, mountedComposerRef, props.autoFocusComposer, unavailable]);
    const appliedHostSeed = React.useRef(composerInitialText);
    const hostSeedTail = React.useRef(Promise.resolve());
    React.useEffect(() => {
        if (appliedHostSeed.current === composerInitialText || !composerInitialText || !editable || !mountedComposerRef || !accountLifetime?.isCurrent()) return;
        hostSeedTail.current = hostSeedTail.current.then(async () => {
            if (appliedHostSeed.current === composerInitialText || !accountLifetime.isCurrent()) return;
            if (await appendMountedComposerDraft({ scope: accountLifetime.scope, ref: mountedComposerRef, text: composerInitialText })) {
                appliedHostSeed.current = composerInitialText;
            } else if (accountLifetime.isCurrent()) setError(t('common.unavailable'));
        });
    }, [accountLifetime, composerInitialText, editable, mountedComposerRef]);

    // The role this start runs (lab `convo-S1/S2`): the one chosen here, else the role the run-start
    // owner gives its intent (a review is the Reviewer's). Only a chosen role travels as `roleId`; the
    // target Session's admission resolves it and stamps its engine.
    const engineConfiguration = intent === 'review' ? reviewLauncherEngineConfiguration(actionInput) : actionInput;
    // A Role that runs as its own Session can't take background work, so it isn't offered.
    const offeredRoles = React.useMemo(() => roles.filter(item => item.runsAs !== 'session'), [roles]);
    const chosenRoleId = typeof engineConfiguration.roleId === 'string' ? engineConfiguration.roleId : null;
    const roleValue = chosenRoleId ?? resolveExecutionRunImplicitRoleIdV1(intent) ?? null;
    const roleItem = roleValue ? roles.find((item) => item.roleId === roleValue) ?? null : null;
    const chosenRoleAgentTargetKey = chosenRoleId ? roleItem?.agentTargetKey ?? null : null;
    const selectedChoices = React.useMemo(
        () => options.backendChoices.filter((choice) => options.selectedBackendTargetKeys.includes(choice.targetKey)),
        [options.backendChoices, options.selectedBackendTargetKeys],
    );
    const onSelectBackend = options.onSelectBackend;
    /**
     * Who answers. A role with its own engine wins at admission, so picking another Agent (or adding a
     * reviewer on one) leaves that role rather than showing a choice the run would not keep.
     */
    const selectBackend = React.useCallback((targetKey: string) => {
        setError(null);
        const choice = options.backendChoices.find((candidate) => candidate.targetKey === targetKey);
        const adding = !options.selectedBackendTargetKeys.includes(targetKey);
        onSelectBackend(targetKey);
        if (intent !== 'review' && chosenRoleAgentTargetKey && choice && adding && !choiceRunsAgent(choice, chosenRoleAgentTargetKey)) {
            setActionInput((previous) => {
                const { roleId: _roleId, ...next } = previous;
                return next;
            });
        }
    }, [intent, chosenRoleAgentTargetKey, onSelectBackend, options.backendChoices, options.selectedBackendTargetKeys]);
    const chooseRole = React.useCallback((roleId: string) => {
        setError(null);
        const item = roles.find((candidate) => candidate.roleId === roleId);
        // A role on its own Agent moves the shared Who selection to that Agent.
        const roleAgent = item?.agentTargetKey;
        const follow = roleAgent
            ? options.backendChoices.find((choice) => isFreshExecutionRunBackendChoice(choice) && choiceRunsAgent(choice, roleAgent))
            : undefined;
        setActionInput(previous => {
            if (intent === 'review') {
                const selected = follow ? selectReviewLauncherEngines(previous, [follow.reviewEngineId ?? follow.backendId], options.backendChoices) : previous;
                return updateReviewLauncherEngineConfiguration(selected, configuration => ({ ...configuration, roleId }));
            }
            return { ...previous, roleId, ...(follow ? { backendTargetKeys: [follow.targetKey] } : {}) };
        });
    }, [intent, options.backendChoices, roles]);
    const describeRoleConsequence = React.useCallback((item: RoleRailItem) => {
        const roleAgent = item.agentTargetKey;
        if (!roleAgent || selectedChoices.length === 0) return null;
        if (selectedChoices.every((choice) => choiceRunsAgent(choice, roleAgent))) return null;
        return t('agentStart.role.replaces', { agent: selectedChoices.map((choice) => choice.title).join(' + ') });
    }, [selectedChoices]);
    const openRoleSettings = React.useCallback(() => { router.push('/settings/roles' as never); }, [router]);
    const rolesRail = React.useMemo(() => buildRolesRailPickerOption({
        value: roleValue,
        roles: offeredRoles,
        onChange: chooseRole,
        describeConsequence: describeRoleConsequence,
        onManageRoles: openRoleSettings,
    }), [chooseRole, describeRoleConsequence, offeredRoles, openRoleSettings, roleValue]);

    // The shared Who rows and their demanded model details consume the same launch choices.
    const selectedChoice = options.selectedBackendChoice;
    const draftModelSelection = React.useMemo(() => {
        const parsed = ProviderBoundModelRefSchema.safeParse((intent === 'review' ? reviewLauncherEngineConfiguration(actionInput) : actionInput).modelSelection);
        return parsed.success ? parsed.data : null;
    }, [actionInput, intent]);
    // One exact-model chooser serves both asks: D9's after a refusal (the refused Agent's default or an
    // exact model), and the Run's own model from the route chip. The route's list loads once asked for.
    const pendingChildChoice = childChoice.choice;
    const childChoiceAgent = pendingChildChoice
        ? options.backendChoices.find((choice) => choiceRunsAgent(choice, pendingChildChoice.agentTargetKey)) ?? null
        : null;
    const [routeModelDemanded, setRouteModelDemanded] = React.useState(false);
    const demandRouteModel = React.useCallback(() => setRouteModelDemanded(true), []);
    const modelChoiceAgent = pendingChildChoice ? childChoiceAgent : intent === 'review' ? null : selectedChoice;
    const inheritedDraftOptionValues = options.inheritedDraftSelection || options.inheritedDraftTeamCredentialModel ? inheritedOptionValues : undefined;
    const draftOptionValues = React.useMemo(() => ({ ...inheritedDraftOptionValues, ...readExecutionRunOptionValues(actionInput) }),
        [actionInput, inheritedDraftOptionValues]);
    const chooseDraftOptionValue = React.useCallback((optionId: string, value: string) => {
        setError(null);
        setActionInput((previous) => setExecutionRunOptionValue(previous, optionId, value));
    }, [setActionInput]);
    const exactModelChoice = useExactModelChoice({
        agentTargetKey: pendingChildChoice?.agentTargetKey
            ?? (modelChoiceAgent ? buildBackendTargetKeyV2(modelChoiceAgent.backendTarget) : null),
        agentId: modelChoiceAgent?.agentId ?? null,
        machineId,
        serverId,
        selected: pendingChildChoice ? null : draftModelSelection ?? options.inheritedDraftSelection,
        ...(!pendingChildChoice ? { teamModelChoice: teamCredential.pickerProps,
            modelOptionOverrides: draftOptionValues, onSelectOptionControlValue: chooseDraftOptionValue } : {}),
        title: pendingChildChoice ? t('session.agentContinuation.childChoice.chooseModel') : t('agentInput.model.title'),
        fallbackLabel: t('runPage.menu.selectionChoose'),
        enabled: pendingChildChoice !== null || routeModelDemanded,
    });
    const openExactModel = exactModelChoice.open;
    const chooseChild = childChoice.choose;
    const startWithChild = React.useCallback((selection: ExecutionRunChildSelection) => {
        // A failure is already said under the composer by the start itself.
        chooseChild(selection).catch(() => undefined);
    }, [chooseChild]);
    const chooseChildModel = React.useCallback(() => openExactModel((ref) => {
        if (ref) startWithChild(ref);
    }), [openExactModel, startWithChild]);
    const chooseDraftModel = React.useCallback(() => openExactModel((ref) => {
        setError(null);
        setActionInput((previous) => (ref ? applyExecutionRunChildSelection(previous, ref) : clearExecutionRunChildSelection(previous)));
    }), [openExactModel, setActionInput]);
    const exactModelPresentation = exactModelChoice.presentation;
    const exactModelSubtitle = [exactModelPresentation.subtitle, exactModelPresentation.detail].filter(Boolean).join(' · ');

    const reportToSession = actionInput.notifyParentOnCompletion === true;
    const onPatch = options.onPatch;
    const sheetHosted = props.sheet !== undefined && intent === 'review';
    // A Review's own form asks its walkthrough, report and launch settings (ReviewStartOptions); its box asks none again.
    const reviewForm = intent === 'review' && !credentialSelectionOnly;
    const chipRevision = sheetHosted ? undefined : JSON.stringify([actionInput, editable]);
    const renderOptions = React.useCallback((
        sections: React.ComponentProps<typeof ExecutionRunLauncherOptions>['sections'],
        includeFieldPath?: (path: string) => boolean,
    ) => (
        <ExecutionRunLauncherOptions
            profileChoices={options.profileChoices}
            selectedProfileId={options.selectedProfileId}
            selectedPermissionMode={options.selectedPermissionMode}
            permissionModeOptions={options.visiblePermissionModeOptions}
            fields={options.fields}
            input={engineConfiguration}
            editable={editable}
            resolveFieldOptions={options.resolveFieldOptions}
            sections={sections}
            {...(includeFieldPath ? { includeFieldPath } : {})}
            onSelectProfile={(choice) => {
                setError(null);
                options.onSelectProfile(choice);
            }}
            onPatch={(patch) => {
                setError(null);
                options.onPatch(patch);
            }}
        />
    ), [actionInput, editable, options]);

    // RT4: a new Run follows the session's route and model unless the draft chooses its own. On a
    // phone the composer's rail scrolls and shows whole chips only, so a chip with a long label
    // sits past its edge: there the chip keeps just its glyph and the words move beside "Starts
    // when you send". A wide window has room for the labelled chip and says it once.
    const routeInFoot = useIsMobileLayoutWidth();
    const routeFollowed = options.inheritedDraftRoutePresentation !== null;
    const hasSelectedBackend = options.selectedBackendChoice !== null;
    const routeChoice = React.useMemo(() => intent !== 'review' && hasSelectedBackend
        ? resolveExecutionRunRouteChoice({
            inherits: routeFollowed,
            inheritedSelection: options.targetMatchesParent ? inheritedModelSelection ?? null : null,
            inheritedTeamCredentialModel: options.targetMatchesParent ? inheritedTeamCredentialModel : null,
            inheritedRoutePresentation: options.targetMatchesParent ? inheritedRoutePresentation ?? null : null,
            inheritedModelLabel: options.targetMatchesParent ? resolveInheritedModelLabel(inheritedModelSelection ?? null) : null,
        })
        : null,
    [hasSelectedBackend, inheritedModelSelection, inheritedTeamCredentialModel, inheritedRoutePresentation, intent, options.targetMatchesParent, resolveInheritedModelLabel, routeFollowed]);

    const capturedScopeLabel = props.comparisonReview?.scopeLabel ?? props.capturedSubjectLabel;
    const reviewScopeField = intent === 'review' && capturedScopeLabel === undefined && actionInput.scope !== 'repository'
        ? options.fields.find(field => field.path === 'changeType') : undefined;

    // A phone sheet's footer holds only its actions, so the Machine stays in the body there.
    const phoneSheet = useIsBottomSheet();
    const startChips = React.useMemo<ReadonlyArray<AgentInputExtraActionChip>>(() => {
        const chips: AgentInputExtraActionChip[] = [];
        const disabled = !editable;
        if (options.visiblePermissionModeOptions.length > 1) {
            const selected = options.visiblePermissionModeOptions.find((option) => option.value === options.selectedPermissionMode);
            chips.push(createExecutionRunStartContentChip({
                ...getExecutionRunStartChipDefinition('permissions'), pending: true,
                // A stored choice the picker does not offer is named as it is; only a start with none reads "Permissions".
                label: selected?.label ?? describePermissionChoice(options.selectedPermissionMode)?.label
                    ?? (options.selectedPermissionMode || t('executionRuns.newRun.sections.permissions')),
                testID: 'execution-run-start-permissions-chip',
                disabled,
                revision: chipRevision,
                renderContent: () => renderOptions(['permissions']),
            }));
        }
        if (routeChoice) {
            const inherits = routeFollowed;
            const hasModelField = options.fields.some((field) => field.path === 'modelId' && field.visible !== false);
            chips.push(createExecutionRunStartContentChip({
                ...getExecutionRunStartChipDefinition('route'), pending: true,
                icon: inherits ? 'arrow-elbow-down-right' : 'path',
                label: routeChoice.label,
                testID: 'execution-run-start-route-chip',
                iconOnly: routeInFoot,
                disabled,
                revision: `${chipRevision}:${routeChoice.label}:${routeChoice.inheritDetail ?? ''}:${exactModelSubtitle}`,
                renderContent: () => (
                    <ExecutionRunRouteChoiceContent
                        inherits={inherits}
                        canInherit={options.targetMatchesParent}
                        inheritDetail={routeChoice.inheritDetail}
                        onInherit={() => {
                            setError(null);
                            setActionInput(clearExecutionRunChildSelection);
                        }}
                        chooseContent={hasModelField ? (
                            <ExecutionRunExactModelRow
                                subtitle={exactModelSubtitle}
                                {...(exactModelPresentation.accessibilityLabel ? { accessibilityLabel: exactModelPresentation.accessibilityLabel } : {})}
                                onDemand={demandRouteModel}
                                onPress={chooseDraftModel}
                            />
                        ) : null}
                    />
                ),
            }));
        }
        if (props.sessionId !== null && !reviewForm) chips.push(createExecutionRunReportChip({
            pending: true,
            value: reportToSession,
            disabled,
            onChange: (next) => onPatch({ notifyParentOnCompletion: next }),
        }));
        // The route chip owns a Run's model (exact source and model); a review has no route chip.
        const isAdvancedFieldPath = (path: string) => path !== 'permissionMode' && !isReviewScopeFieldPath(path)
            && !(path === 'modelId' && intent !== 'review');
        const hasAdvancedFields = options.fields.some((field) => field.visible !== false && isAdvancedFieldPath(field.path)
            && !['backendTargetKeys', 'reviewers', 'instructions', 'notifyParentOnCompletion', 'secretReferenceOverlay', 'teamCredentialModel', 'teamCredentialSessionBindingConsent'].includes(field.path));
        if (!reviewForm && (options.profileChoices.length > 0 || hasAdvancedFields || (intent === 'review' && teamCredential.picker))) {
            chips.push(createExecutionRunStartContentChip({
                ...getExecutionRunStartChipDefinition('advanced'), pending: true,
                label: t('agentStart.chips.advanced'),
                testID: 'execution-run-start-advanced-chip',
                disabled,
                revision: chipRevision,
                renderContent: () => (
                    <View style={{ gap: theme.space.s16 }}>
                        {renderOptions(['profiles', 'fields'], isAdvancedFieldPath)}
                        {intent === 'review' ? teamCredential.picker : null}
                    </View>
                ),
            }));
        }
        return chips;
    }, [reviewForm, props.sessionId, chipRevision, editable, routeChoice, routeFollowed, routeInFoot, intent, onPatch, onSelectBackend, roleItem?.name, roleValue, rolesRail, rolesStatus, options.backendChoices, options.fields, options.profileChoices.length, options.selectedBackendTargetKeys, options.selectedPermissionMode, options.targetMatchesParent, options.targetRequirement, options.visiblePermissionModeOptions, renderOptions, reportToSession, teamCredential.picker, exactModelSubtitle, exactModelPresentation.accessibilityLabel, demandRouteModel, chooseDraftModel]);

    // Why it can't start yet, said above the kept draft (lab `convo-ST` "Machine offline"): still
    // reading what the machine offers, or the reason agents can't start in this Session.
    const capabilityRead = launchUnavailableReason === null
        && canLaunchExecutionRuns !== true
        && !(executionRunsBackends && Object.keys(executionRunsBackends).length > 0)
        ? resolveExecutionRunsCapabilityRead(machineCapabilitiesState)
        : 'answered';
    // A Machine its Home reports gone answers no capability read, so the sheet says it is offline, not that it is checking.
    const machineOffline = launchUnavailableReason === 'machineOffline' || (capabilityRead !== 'answered' && machineReachability === 'unreachable');
    const sleeping = machineOffline ? sleepingMachine : null;
    const checkingCapabilities = !machineOffline && capabilityRead === 'reading';
    const blockedReason = machineOffline
        ? sleeping?.title ?? t('agentStart.offline', { machine: machine.name })
        : launchUnavailableReason !== null
            ? t(UNAVAILABLE_REASON_KEYS[launchUnavailableReason])
            : checkingCapabilities
                ? t('runPage.launcher.checking')
                : capabilityRead === 'unreadable'
                    ? t('machineAgents.unknown')
                    : canLaunchExecutionRuns !== true
                        ? t('runPage.launcher.unavailableReason')
                        : null;
    const leadAgentIds = intent === 'review'
        ? options.backendChoices.filter((choice) => options.selectedBackendTargetKeys.includes(choice.targetKey)).map((choice) => choice.agentId)
        : selectedChoice ? [selectedChoice.agentId] : [];
    // A review is about the changes in this folder (the scope chip says which), not about the machine. Happier's
    // own folder for a no-folder Session is named by an id, so the sentence says "this folder" for it.
    const sessionMetadata = session ? readSessionOwnerMetadataView(session) : null;
    const reviewDirectory = workspace?.cwd ?? sessionMetadata?.path ?? null;
    const reviewFolder = (reviewDirectory !== null && reviewDirectory === sessionMetadata?.path
        && readSessionDirectoryKind(sessionMetadata) === 'managed' ? null : leafFolderName(reviewDirectory))
        ?? t('agentStart.thisFolder');
    const conversationPermissionLabel = !intent && props.sessionId !== null && options.selectedPermissionMode
        ? getPermissionModeLabel(executionRunPermissionIntentV1(options.selectedPermissionMode)) : null;
    // A Review's button says what it does, so its line only names the first thing still missing for it. A selection
    // starts nothing, so nobody has to accept charges for it.
    const reviewStartNeeds = blockedReason ? null
        : options.targetRequirement ? t('agentStart.chips.reviewerNeeded')
        : selectingReviewInput ? null : reviewCostConsents.find(cost => !cost.accepted)?.consent.title ?? null;
    const startFoot = intent === 'review' ? reviewStartNeeds
        ?? (reviewFileChangers && !blockedReason ? t('agentStart.changesFiles', { agent: reviewFileChangers }) : null) : [
        routeInFoot ? routeChoice?.label : null,
        conversationPermissionLabel ? `${t('agentInput.permissionMode.title')} · ${conversationPermissionLabel}` : null,
        t('agentStart.startsWhenYouSend', { count: 1 }),
    ].filter(Boolean).join(' · ');

    const childParentSelection = pendingChildChoice?.parentModelSelection ?? inheritedModelSelection ?? null;
    const childParentDetail = pendingChildChoice
        ? resolveExecutionRunRouteChoice({
            inherits: true,
            inheritedSelection: childParentSelection,
            inheritedTeamCredentialModel,
            inheritedRoutePresentation: inheritedRoutePresentation ?? null,
            inheritedModelLabel: resolveInheritedModelLabel(childParentSelection),
        }).inheritDetail
        : null;

    const whereTarget = React.useMemo(() => {
        // Keep the chosen Machine available to the folder picker even when it has no default folder.
        return machineId && reviewDirectory !== null ? { machineId, directory: reviewDirectory } : null;
    }, [machineId, reviewDirectory]);
    const saveReviewAsWorkflow = React.useCallback((): CurrentUiContextVoiceInvocationOutcome => {
        if (!accountLifetime?.isCurrent() || !mountedComposerRef || !serverId) return { ok: false, code: 'stale_surface' };
        const snapshot = readMountedComposerPresentationSnapshot({ ref: mountedComposerRef, scope: accountLifetime.scope });
        if (!snapshot) return { ok: false, code: 'stale_surface' };
        try {
            const instructions = snapshot.text.trim() || t('reviewWalkthrough.dialog.defaultInstructions');
            const seed = buildReviewStartWorkflowDraftSeed({
                input: launcher.prepareStartInput('review.start', { ...comparisonReview.launchInput,
                    ...(secretOverlayState.overlay ? { secretReferenceOverlay: secretOverlayState.overlay } : {}) }),
                instructions,
                sourceSession: props.sessionId ? { sessionId: props.sessionId, serverId } : null,
                name: resolveExecutionRunLaunchTitle({ intent: 'review', instructions }),
                project: whereTarget?.directory ? whereTarget : undefined,
                executionTarget: props.sessionId === null ? 'detached_run' : 'session',
            });
            const definitionDraftSeedId = storeWorkflowDefinitionDraftSeed(seed, accountLifetime);
            setError(null);
            router.push({ pathname: '/workflows/new', params: { definitionDraftSeedId, serverId } });
            return { ok: true };
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : t('common.requestFailed'));
            return { ok: false, code: 'internal_error' };
        }
    }, [accountLifetime, mountedComposerRef, serverId, launcher.prepareStartInput, comparisonReview.launchInput,
        secretOverlayState.overlay, props.sessionId, whereTarget, router]);
    const reviewDraftCommands = useCurrentUiContextLocalCommands(intent === 'review' && !selectingReviewInput && editable ? [{
        key: 'review.start.save_as_workflow',
        title: t('workflows.run.saveAsWorkflow'),
        description: 'review.start.save_as_workflow — Open the mounted Review draft as an editable Hunt without starting it.',
        invoke: () => saveReviewAsWorkflow(),
    }] : [], { unbound: 'local' });
    const saveMountedReviewAsWorkflow = useEventCallback(() => { void reviewDraftCommands.invoke('review.start.save_as_workflow'); });
    const chooseContextualWorkspace = React.useCallback((target: WorkflowAuthoringTarget) => {
        if (isWorkflowProjectTarget(target)) setChosenWorkspace({ machineId: target.machineId, cwd: target.directory });
    }, []);
    const contextualSource = React.useMemo<ContextualStartSource>(() => ({
        enabled: accountLifetime !== null,
        busy: !editable,
        loading: checkingCapabilities || (machineId !== null && reviewInventory.status === 'loading'),
        sections: [{ category: 'newAgent', section: { kind: 'static', id: 'new-agents', options: [...(crewRowId ? [{
            id: CREW_ROW_SETUP_OPTION_ID, testID: 'contextual-start-agent:crew-row',
            label: crewRow?.setupLabel ?? t('common.default'),
            ...(crewRow?.engineLabel ? { subtitle: crewRow.engineLabel } : {}),
            icon: crewRow ? <SessionCrewRowMark row={crewRow.row} serverId={serverId} sessionAgentId={sessionAgentId} size={16} /> : undefined,
            onSelect: () => {
                setError(null);
                setActionInput(followExecutionRunCrewRowSetup);
            },
        }] : []), ...options.backendChoices.map(choice => {
            // The shared Agent-picker rule: a not-ready Agent reads placed and marked, and its row opens the
            // Machine's setup (the detail below) rather than choosing it. A chosen one stays a choice.
            const setup = choice.setup && !options.selectedBackendTargetKeys.includes(choice.targetKey) ? choice.setup : null;
            const reason = readReviewLauncherReviewerReason({ kind: 'engine', engineId: choice.reviewEngineId ?? choice.backendId },
                choice, reviewInheritedModel);
            return {
                id: choice.targetKey, testID: `contextual-start-agent:${choice.agentId}`,
                label: choice.title, disabled: choice.disabled, pick: isFreshExecutionRunBackendChoice(choice) && !reason,
                ...(reason ? { subtitle: reason } : {}),
                icon: <SessionAgentCatalogIdentityIcon agentId={choice.agentId} machineId={machineId} serverId={serverId} size={ICON_SIZE.md} />,
                ...(choice.setup ? presentMachineAgentSetupListRow(choice.setup) : {}),
                ...(intent !== 'review' && selectedChoice?.targetKey === choice.targetKey
                    && (draftModelSelection || options.inheritedDraftSelection || teamCredential.selected)
                    ? { subtitle: exactModelPresentation.subtitle } : {}),
                ...(setup ? {} : { onSelect: () => selectBackend(choice.targetKey) }),
            };
        })] } }],
        selectedIds: new Set(crewRowId && options.selectedBackendTargetKeys.length === 0 ? [CREW_ROW_SETUP_OPTION_ID] : options.selectedBackendTargetKeys),
        where: { accountLifetime, target: whereTarget, machineName: choosingReviewWorkspace && !workspace ? null : machine.name,
            machines: choosingReviewWorkspace ? reviewMachines ?? undefined : undefined,
            machineHomeDir: session ? readSessionOwnerMetadataView(session)?.homeDir : null,
            testIDPrefix: 'run-start', choose: chooseContextualWorkspace },
    }), [accountLifetime, checkingCapabilities, reviewInventory.status, choosingReviewWorkspace, crewRow, crewRowId, draftModelSelection, editable, exactModelPresentation.subtitle, intent, machine.name, reviewMachines,
        options.backendChoices, options.inheritedDraftSelection, options.selectedBackendTargetKeys, selectBackend, machineId,
        selectedChoice?.targetKey, serverId, session, reviewInheritedModel, setActionInput, teamCredential.selected, whereTarget, workspace, chooseContextualWorkspace]);
    const contextualComposer = useContextualStartComposer(contextualSource,
        choosingReviewWorkspace ? RUN_GLOBAL_REVIEW_ADMISSIBLE
            : props.sessionId === null && !props.comparisonReview ? RUN_DETACHED_ADMISSIBLE : RUN_SESSION_ADMISSIBLE);
    // A single chosen reviewer's model opens under the list from its row's Change (lab flOpinion
    // `recipe`), never as a whole model list drawn inline.
    const reviewModelChoice = intent === 'review' && !credentialSelectionOnly ? reviewOptions.modelChoice : null;
    const reviewModelTarget = reviewModelChoice ? options.selectedBackendChoice?.targetKey ?? null : null;
    const setupDetails = React.useMemo(() => options.backendChoices.flatMap(choice => {
        const setup = choice.setup && !options.selectedBackendTargetKeys.includes(choice.targetKey) ? choice.setup : null;
        return setup && serverId && machineId ? [[choice.targetKey, () => <View style={styles.setupPanel}><MachineAgentSetupPane agent={setup.agent} serverId={serverId}
            machineId={machineId} machineName={machine.name}
            {...(intent === 'review' ? { onInstallationChecked: reviewInventory.refresh } : {})} /></View>] as const] : [];
    }), [intent, machine.name, machineId, options.backendChoices, options.selectedBackendTargetKeys, reviewInventory.refresh, serverId]);
    const agentPickerInput = intent === 'review' ? null : actionInput;
    const agentDetails = React.useMemo(() => new Map<string, () => React.ReactNode>([...setupDetails, ...intent === 'review' ? reviewModelTarget ? [[reviewModelTarget, () => reviewModelChoice] as const] : [] : options.backendChoices.flatMap(choice => choice.setup && !options.selectedBackendTargetKeys.includes(choice.targetKey) ? [] : [[choice.targetKey, () =>
        <ExecutionRunAgentModelPicker choice={choice} sessionId={props.sessionId} machineId={machineId}
            serverId={serverId} actionInput={agentPickerInput ?? EMPTY_REVIEW_ENGINE_OPTIONS}
            selected={[draftModelSelection, options.inheritedDraftSelection].find(ref => ref && choiceRunsAgent(choice, ref.agentTargetKey)) ?? null}
            inheritedTeamCredentialModel={options.inheritedDraftTeamCredentialModel
                && choiceRunsAgent(choice, options.inheritedDraftTeamCredentialModel.agentTargetKey) ? options.inheritedDraftTeamCredentialModel : null}
            inheritedOptionValues={inheritedDraftOptionValues}
            selectBackend={selectBackend} setActionInput={setActionInput} />] as const])]),
    [agentPickerInput, inheritedDraftOptionValues, draftModelSelection, intent, machineId, options.backendChoices, options.inheritedDraftSelection, options.selectedBackendTargetKeys, reviewModelChoice, reviewModelTarget,
        options.inheritedDraftTeamCredentialModel, props.sessionId, selectBackend, serverId, setActionInput, setupDetails]);

    const reviewStepDetails = React.useCallback<NonNullable<React.ComponentProps<typeof ReviewStartBody>['stepDetails']>>((input, setInput) => {
        const reviewers = readReviewLauncherReviewers(input);
        const details = new Map<string, () => React.ReactNode>(setupDetails);
        for (const [index, reviewer] of reviewers.entries()) {
            if (reviewer.kind !== 'engine') continue;
            const choice = options.backendChoices.find(candidate => (candidate.reviewEngineId ?? candidate.backendId) === reviewer.engineId);
            if (!choice) continue;
            const engineInput = reviewLauncherEngineConfiguration({ ...input, reviewers: [reviewer] });
            const parsed = PersonalSessionModelRefSchema.safeParse(engineInput.modelSelection);
            const setEngineInput: React.Dispatch<React.SetStateAction<Record<string, unknown>>> = update => setInput(previous =>
                updateReviewLauncherReviewerInput(previous, index, update));
            const item = readReviewInventoryItemForReviewer(reviewEngineInventory, reviewer, choice.reviewInventoryItem);
            const profileId = item?.profileId;
            const custody = item?.profileSourceCustody;
            const profile = parseQualifiedPluginContributionKey(profileId);
            const profileChoice = options.profileChoices.find(candidate => candidate.id === profileId
                && (!custody || pluginSourceCustodyV1Equal(candidate.sourceCustody, custody)));
            // A tool with more than one kind of review (DeepSec's repository security audit) asks which on its own row.
            const engineProfiles = options.profileChoices.filter(candidate => candidate.compatibleAgentIds.includes(choice.backendId));
            const member = presentReviewLauncherReviewer(reviewer, index, reviewers, choice, reviewInheritedModel);
            // Only a numbered panel member needs its name over the detail; a lone reviewer's row already says it.
            const renderDetail = () => <>{member.label !== choice.title ? <Text variant="label" emphasis="semiBold"
                style={styles.memberTitle} testID="review-runner-member-title">{member.label}</Text> : null}
                {choice.reviewInventoryItem?.runnerAgents?.length ? <ExecutionRunEngineRunnerPicker engine={choice}
                sessionId={props.sessionId} serverId={serverId} machineId={machineId}
                actionInput={engineInput} selected={parsed.success ? parsed.data : null} setActionInput={setEngineInput}
                onAddMember={choice.reviewInventoryItem.runnerSelection === 'perMember'
                    ? () => setInput(previous => appendReviewLauncherEngineMember(previous, index)) : undefined} />
                : <ExecutionRunAgentModelPicker choice={choice}
                sessionId={props.sessionId} serverId={serverId} machineId={machineId} actionInput={engineInput}
                selected={parsed.success ? parsed.data : null} inheritedTeamCredentialModel={null}
                signInNeeded={reviewLauncherReviewerNeedsSignIn(reviewer, choice, reviewInheritedModel)
                    ? t('machineAgents.blockSignedOut', { agent: choice.title, machine: machine.name }) : undefined}
                selectBackend={() => undefined} setActionInput={setEngineInput} />}
                {engineProfiles.length > 1 ? <View style={styles.reviewProfiles}><ExecutionRunProfilePicker choices={engineProfiles}
                    selectedId={reviewer.profileId ?? profileId ?? ''} editable={editable} sectionLabel={t('agentStart.chips.scope')}
                    resolveAccessibilityLabel={title => t('executionRuns.newRun.a11y.selectProfile', { profile: title })}
                    onSelect={picked => setEngineInput(({ profileId: _profileId, profileSourceCustody: _custody, ...previous }) =>
                        picked.id === choice.reviewInventoryItem?.profileId ? previous
                            : { ...previous, profileId: picked.id, profileSourceCustody: picked.sourceCustody })} /></View> : null}
                {profileChoice ? <ExecutionRunProfileOptionFields profile={profileChoice}
                    options={reviewer.options ?? EMPTY_REVIEW_ENGINE_OPTIONS} editable={editable}
                    predicateContext={{ reviewRunnerSelected: Boolean(reviewer.runnerAgentTarget
                        || (parsed.success && readSessionModelRefProviderConnectionId(parsed.data))) }}
                    onPatch={patch => setEngineInput(previous => ({ ...previous, options: {
                        ...(previous.options && typeof previous.options === 'object' ? previous.options : {}),
                        ...patch,
                    } }))} /> : null}
                {profile && profileId && serverId ? <ReviewEngineOptionsPluginContent pluginId={profile.pluginId}
                    engineId={reviewer.engineId} profileId={profileId} options={reviewer.options ?? EMPTY_REVIEW_ENGINE_OPTIONS}
                    serverId={serverId} /> : null}</>;
            // A Role's row holds the options of its own reviewer; the Agent's row stays free for another.
            details.set(isReviewLauncherRoleReviewer(reviewer, offeredRoles) ? reviewLauncherRoleRowId(reviewer.roleId) : choice.targetKey, renderDetail);
            details.set(reviewReviewerIdForSelectionV1(index), renderDetail);
        }
        return details;
    }, [offeredRoles, options.backendChoices, options.profileChoices, setupDetails, reviewEngineInventory, reviewInheritedModel, machine.name,
        props.sessionId, serverId, machineId, editable]);

    // What to review, first in every Review start (the sheet, or a Session's pane: lab reviews-1117 `entries`, one form):
    // the action's change areas and the checkout's branch against the base chosen beside it (lab `start-branch`), from
    // the checkout summary the start reads.
    const branchFacts = useReviewStartBranchFacts({ sessionId: reviewScopeField ? props.sessionId : null, serverId,
        workspace: reviewScopeField ? workspace : undefined });
    const renderBranchBase = React.useCallback((base: string | null, onChange: (branch: string) => void) => (
        <ReviewStartBranchBase sessionId={props.sessionId} serverId={serverId} workspace={workspace}
            head={branchFacts.head} value={base} onChange={onChange} disabled={!editable} />
    ), [branchFacts.head, editable, props.sessionId, serverId, workspace]);
    const capturedScopeDetail = props.comparisonReview?.scopeDetail;
    const reviewSubject = React.useMemo<React.ComponentProps<typeof ReviewStartBody>['subject']>(() => {
        if (intent === 'review' && capturedScopeLabel !== undefined) {
            return { options: [], capturedComparison: { label: capturedScopeLabel, detail: capturedScopeDetail } };
        }
        if (!reviewScopeField) return null;
        const subjects = (reviewScopeField.options ?? []).flatMap(option => {
            const parsed = ReviewChangeTypeSchema.safeParse(option.value);
            // `all` reviews the same changes as `uncommitted`, so the start offers them once.
            return parsed.success && parsed.data !== 'all' ? [parsed.data] : [];
        });
        // Comparing with a commit asks the action's own base-commit field, the one input that names it (plan 04 §D).
        // The field shows only once a commit is the base, so it can't decide whether to offer that choice.
        const commit = { renderBase: () => renderOptions(['fields'], path => path === 'base.baseCommit') };
        return { options: subjects, changes: branchFacts.changes, commit,
            branch: props.sessionId !== null || workspace ? { head: branchFacts.head, defaultBase: branchFacts.defaultBase, renderBase: renderBranchBase } : null };
    }, [branchFacts.changes, branchFacts.defaultBase, branchFacts.head, capturedScopeLabel, capturedScopeDetail,
        intent, props.sessionId, renderBranchBase, renderOptions, reviewScopeField, workspace]);
    // The sheet's Start and the pane composer's send are the same start, so they say the same words.
    const submitLabel = selectingReviewInput && props.sessionId === null ? t('common.continue')
        : intent === 'review' ? t('runPage.launcher.start.review', { count: 1 })
        : intent ? t(`runPage.launcher.start.${intent}` as const) : t('common.send');
    // The sheet draws no composer input: step Focus is its one focus input. The composer stays the submission owner,
    // and a step without its own Focus gets the start's default instructions (U8 R2 E1).
    const startFromFooter = useEventCallback(() => {
        if (!accountLifetime?.isCurrent() || !mountedComposerRef) return;
        void requestRegisteredComposerSubmit({ ref: mountedComposerRef, scope: accountLifetime.scope,
            ...(sheetHosted ? { options: { inputTextOverride: t('reviewWalkthrough.dialog.defaultInstructions') } } : {}) });
    });
    // The composer's chips live in the form's own Advanced: one Advanced, no second set. The form already asks
    // every Review field the person chooses (what, who, Focus, Then, walkthrough, narrator, keys), and each reviewer's
    // row its model, account and which of its reviews to run, so only report back joins it (U8 R2 SB1).
    const reviewMore = reviewForm && props.sessionId !== null ? { label: t('agentStart.reportToSession'), content:
        <Item title={t('agentStart.reportToSession')} mode="info" showChevron={false}
            rightElement={<Switch testID="review-start-report-switch" value={reportToSession} disabled={!editable}
                onValueChange={next => onPatch({ notifyParentOnCompletion: next })} accessibilityLabel={t('agentStart.reportToSession')} />} /> } : null;
    // Every review start asks who writes its walkthrough, from the one walkthrough plan (U8 R3 E2).
    const reviewNarrator = React.useMemo(() => ({ plan: comparisonReview.fields.plan,
        onSelect: comparisonReview.fields.onSelectNarrator }), [comparisonReview.fields]);
    const sheetFooterChange = props.sheet?.onFooterChange;
    const sheetCancel = props.sheet?.onCancel;
    // The sheet's Machine is its footer's one chip beside Start, on every width (plan 04 Start anatomy; lab `start-sheet`).
    // A folder the person chooses, with its checkout, leads the body: the footer has room for one chip. A host's selector
    // (a Hunt's) keeps the whole place in its body, beside the choices it returns (U8 R9 B2). With no starting place the
    // Machine is the first thing to choose, so it leads the body before its folder.
    const folderFixed = contextualComposer.admissible.folder === 'fixed';
    const machineInFooter = sheetHosted && (folderFixed
        || (!selectingReviewInput && !(choosingReviewWorkspace && startingWorkspace === undefined)));
    const footerStartDisabled = unavailable || !editable || !mountedComposerRef;
    const footerWhereModel = React.useMemo(() => ({ where: contextualComposer.where, admissible: contextualComposer.admissible,
        source: { enabled: contextualSource.enabled, busy: contextualSource.busy } }),
    [contextualComposer.where, contextualComposer.admissible, contextualSource.enabled, contextualSource.busy]);
    const footerMachineOffline = machineOffline;
    const footerMachine = React.useMemo(() => machineInFooter ? <View style={styles.footerWhere}>
        <ContextualStartWhere model={footerWhereModel} presentation="chip" part={folderFixed ? undefined : 'machine'} />
        {footerMachineOffline ? <Text testID="review-start-footer-machine-offline" variant="meta" style={styles.footerState}>{t('status.offline')}</Text> : null}
    </View> : null, [machineInFooter, folderFixed, footerWhereModel, footerMachineOffline, styles.footerWhere, styles.footerState]);
    React.useLayoutEffect(() => {
        if (!sheetFooterChange || !sheetCancel) return;
        // A phone keeps the chip and Start on one row (lab `start-sheet` 390); Save as workflow waits in Advanced there.
        sheetFooterChange(<ModalCardFooterActions lead={footerMachine} leadBeside
            cancel={phoneSheet ? undefined : { onPress: sheetCancel, testID: 'review-execution-run-launch-cancel' }}>
            {/* The link holds its own start alignment; its wrapper takes the footer's centre line. */}
            {selectingReviewInput || phoneSheet ? null : <View><TextLinkButton testID="review-start-footer-save-as-workflow" size="meta"
                label={t('workflows.run.saveAsWorkflow')} disabled={!editable} onPress={saveMountedReviewAsWorkflow} /></View>}
            {/* A host selection settles through the same composer submission; it returns the input and starts nothing. */}
            <RoundButton testID={selectingReviewInput ? 'review-start-footer-use-selection' : 'review-start-footer-start'}
                title={submitLabel}
                disabled={footerStartDisabled} loading={phase === 'starting'} onPress={startFromFooter} />
        </ModalCardFooterActions>);
    }, [sheetFooterChange, sheetCancel, footerMachine, phoneSheet, selectingReviewInput, editable,
        saveMountedReviewAsWorkflow, footerStartDisabled, phase, submitLabel, startFromFooter]);
    React.useEffect(() => () => sheetFooterChange?.(null), [sheetFooterChange]);

    const startQuestion = <View style={sheetHosted ? undefined : styles.composerHang}><SessionParticipantComposer
                inputHidden={sheetHosted}
                // The draft identity rotates as a live prop. Keying on it would remount the
                // composer and discard the text, references and staged attachments the
                // person authored but has not sent anywhere.
                key={JSON.stringify([serverId, accountBinding?.accountId, props.sessionId, launcherDraftKey])}
                sessionId={selectingReviewInput ? null : props.sessionId}
                workspace={workspace ?? (selectingReviewInput && machineId && session
                    ? { machineId, cwd: readSessionOwnerMetadataView(session)?.path ?? '' } : undefined)}
                serverId={serverId}
                canSendMessages={canSendMessages}
                placeholder={intent === 'review' ? t('agentStart.placeholders.review') : undefined}
                // Work with a name starts from a button that says it (lab `review-pane`: Start review); a plain message sends.
                submitLabel={intent ? submitLabel : undefined}
                submitAccessibilityLabel={submitLabel}
                emptyInputText={intent === 'review' ? t('reviewWalkthrough.dialog.defaultInstructions') : undefined}
                disabled={!editable}
                isSendDisabled={unavailable || !editable}
                recipient={null}
                browserContextState={browserContextRuntime?.composerContext.state ?? null}
                initialText={composerInitialText}
                initialLocalId={identity.inputLocalId}
                draftOccurrenceId={identity.inputLocalId}
                launcherDraftKey={launcherDraftKey}
                onDraftDocumentEdit={launcherDraft.onDocumentEdit}
                onComposerRefAvailable={setMountedComposerRef}
                submitPreparedMessage={submitPreparedMessage}
                expressionAttachmentDelivery={intent ? 'unavailable' : 'draft'}
                extraActionChips={startChips}
            /></View>;
    return (
        <StartForm sheetHosted={sheetHosted} dock={<>
            {phase === 'starting' || phase === 'reconciling' ? (
                <Text testID="execution-run-conversation-phase" style={{ color: theme.colors.text.secondary }}>
                    {phase === 'starting'
                        ? t('sessionDrafts.executionRunStart.starting')
                        : t('sessionDrafts.executionRunStart.reconciling')}
                </Text>
            ) : null}
            {errorMessage ? <View ref={errorRef}>{failurePresentation && error && typeof error !== 'string' ? (
                <SurfaceStateCard testID="execution-run-conversation-error" kind="error" size="line"
                    title={t('common.error')} reason={errorMessage ?? failurePresentation.reason} diagnosticCode={error.errorCode}
                    diagnosticDetail={failurePresentation.technicalDetails.filter(detail => detail.key !== 'code')
                        .map(detail => `${detail.label}: ${detail.value}`).join('\n') || undefined}
                    accessibilitySemantics="alert" />
            ) : (
                <Text testID="execution-run-conversation-error" style={{ color: theme.colors.status?.error ?? theme.colors.text.primary }}>
                    {errorMessage}
                </Text>
            )}</View> : null}
            <PoliteAccessibilityStatus
                statusTestID="execution-run-conversation-accessibility-status"
                transitionKey={errorMessage ? `error:${errorMessage}` : `phase:${phase}`}
                announcement={failurePresentation ? '' : errorMessage ?? (phase === 'starting'
                    ? t('sessionDrafts.executionRunStart.starting')
                    : phase === 'reconciling'
                        ? t('sessionDrafts.executionRunStart.reconciling')
                        : '')}
            />
            {phase === 'unresolved' ? (
                <HappierPressable
                    accessibilityRole="button"
                    accessibilityLabel={t('sessionDrafts.startAnother')}
                    testID="execution-run-conversation-start-another"
                    onPress={() => {
                        runIdRef.current = null;
                        notifiedRunIdRef.current = null;
                        setIdentity(createDraftIdentity());
                        setError(null);
                        setPhase('idle');
                    }}
                    style={({ pressed }) => ({
                        alignSelf: 'flex-start',
                        paddingVertical: theme.space.s8,
                        paddingHorizontal: theme.space.s10,
                        borderRadius: 10,
                        backgroundColor: theme.colors.surface.inset,
                        opacity: pressed ? motionTokens.press.opacity : 1,
                    })}
                >
                    <Text style={{ color: theme.colors.text.primary }}>{t('sessionDrafts.startAnother')}</Text>
                </HappierPressable>
            ) : null}
            {startQuestion}
            {startFoot ? <Text testID="execution-run-start-foot" style={styles.foot}>{startFoot}</Text> : null}
        </>}>
            {/* What this start is, right above the composer where the answer will appear (lab S1/S3).
                An Ask Agent draft leads with the lead and the selected context instead (collab lab R1). */}
            {props.launchOrigin && selectionContext ? (
                <ExecutionRunDraftSelectionContext
                    sessionId={props.sessionId}
                    serverId={serverId}
                    origin={props.launchOrigin}
                    contextText={selectionContext}
                    agentId={options.selectedBackendChoice?.agentId ?? null}
                />
            ) : selectingReviewInput || sheetHosted ? null : (
                // A value-returning selector's sheet band already names it; this lead would repeat it.
                <ContextualStartLead testID="execution-run-start-lead"
                    marks={leadAgentIds.length > 0 ? leadAgentIds.slice(0, 3).map((agentId) => (
                        <ExecutionRunAgentMark key={agentId} agentId={agentId} size={28} />
                    )) : crewRow ? <SessionCrewRowMark row={crewRow.row} serverId={serverId} sessionAgentId={sessionAgentId} size={28} tile /> : null}
                    title={props.heading ?? (intent ? t(`runPage.launcher.titles.${intent}` as const) : t('agentStart.titles.conversation'))}
                    description={intent === 'review'
                        ? t('runPage.launcher.descriptions.review', { folder: reviewFolder })
                        : crewRow?.row.job ? crewRow.row.job
                        : intent
                        ? t(`runPage.launcher.descriptions.${intent}` as const, { machine: machine.name })
                        : t('agentStart.descriptions.conversation', { machine: machine.name })} />
            )}
            {/* Until a folder is chosen no Machine is being read, so there is nothing to say yet. */}
            {blockedReason && !(choosingReviewWorkspace && !workspace && launchUnavailableReason === null) ? (
                <SurfaceStateCard
                    testID="execution-run-start-blocked"
                    size="line"
                    kind={checkingCapabilities ? 'loading' : sleeping?.tone === 'neutral' ? 'empty' : machineOffline || capabilityRead === 'unreadable' ? 'warning' : 'denied'}
                    title={blockedReason}
                    reason={sleeping?.reason}
                    action={sleeping?.action}
                    diagnosticCode={detachedProtocol?.result.ok === false && !checkingCapabilities ? detachedProtocol.result.errorCode : null}
                />
            ) : null}
            {pendingChildChoice ? (
                <View>
                    <ExecutionRunChildChoiceCard
                        choice={pendingChildChoice}
                        agentTitle={childChoiceAgent?.title ?? t('session.agentContinuation.childChoice.agentFallback')}
                        parentDetail={childParentDetail}
                        starting={phase === 'starting'}
                        onUseDefault={() => startWithChild('agentDefault')}
                        onChooseModel={chooseChildModel}
                        onCancel={childChoice.cancel}
                    />
                </View>
            ) : null}
            {(choosingReviewWorkspace || sheetHosted) && !(machineInFooter && folderFixed)
                ? <ContextualStartWhere model={contextualComposer} part={machineInFooter ? 'folder' : undefined} /> : null}
            {intent === 'review' ? <ComparisonReviewFailure
                error={reviewProfileRefusal?.error ?? comparisonReview.fields.error}
                failure={reviewProfileRefusal?.failure ?? comparisonReview.fields.failure}
                onRetry={reviewProfileRefusal ? reviewInventory.refresh : comparisonReview.fields.onRetry} /> : null}
            {intent === 'review' && !credentialSelectionOnly ? <ReviewStartBody input={actionInput}
                onChange={setActionInput} source={contextualSource} choices={options.backendChoices} costConsents={reviewCostConsents}
                inheritedModel={reviewInheritedModel} inventory={reviewEngineInventory}
                consumerSessionId={props.sessionId} session={session} stepDetails={reviewStepDetails}
                roles={offeredRoles} ownTargetKey={options.initialBackendChoice?.targetKey ?? null}
                transcriptAvailable={props.sessionId !== null} fixable={props.sessionId !== null || selectingReviewInput} focusInComposer={!sheetHosted} walkthrough={comparisonReview.fields.walkthrough}
                disabled={!editable} details={agentDetails}
                credentials={reviewOptions.controls}
                onSaveAsWorkflow={sheetHosted && (!phoneSheet || selectingReviewInput) ? undefined : saveMountedReviewAsWorkflow}
                subject={reviewSubject} more={reviewMore}
                narrator={reviewNarrator} /> : <ContextualStartComposerBody model={contextualComposer}
                // A crew row's Role is part of the row, so this start offers no other.
                whoAccessory={crewRowId ? undefined : { label: roleItem?.name ?? (rolesStatus === 'loading' ? t('common.loading') : roleValue ?? t('roles.rail.title')),
                    render: close => rolesRail.renderDetailContent?.({ onRequestClose: close }) ?? null }}
                details={agentDetails}
                whoContent={intent === 'review' && credentialSelectionOnly ? reviewOptions.modelChoice : null} />}
            {intent !== 'review' || credentialSelectionOnly ? reviewOptions.controls : null}
        </StartForm>
    );
});
