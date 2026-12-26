import type { ActionApprovalRequestCreatedResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { WORKFLOW_AUTHORING_ACTION_ID } from '@happier-dev/protocol/actions/workflowAuthoringActionIds';
import { TELEMETRY_REGRESSIONS_SCHEDULE_ACTION_ID_V1 } from '@happier-dev/database-protocol';
import { useShallow } from 'zustand/react/shallow';
import { useSessionSelector } from '@/sync/domains/state/storage';
// Load the canonical read projection before a cold editor publishes a delete acknowledgement.
import { affectsSelectedWorkflowDefinition, shouldCheckWorkflowDefinitionRevisionOnPush } from '../library/workflowLibraryReads';
import * as React from 'react';
import { readWorkflowEngineChoiceV1 } from '@happier-dev/protocol/workflows/workflowStepSelectionV1';
import { showDocumentShareSheet } from '@/components/sharing/documents/showDocumentShareSheet';
import { createWorkflowDefinitionRoute, createWorkflowRunRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { Platform, ScrollView, View } from 'react-native';
import { useDestinationInstanceKey } from '@/components/appShell/workspace/DestinationInstanceHost';
import { useNavigation, useOpenAppSection, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { randomUUID } from '@/platform/randomUUID';
import { ArtifactCreateOwnerField } from '@/components/artifacts/owner/ArtifactCreateOwnerField';
import { collectWorkflowTeamReferencesV1 } from '@happier-dev/protocol/artifacts/teamArtifactReferenceV1';
import { prepareTeamArtifactDraft } from '@/components/artifacts/owner/prepareTeamArtifactDraft';
import { showArtifactCopyDestinationSheet } from '@/components/artifacts/owner/ArtifactCopyDestinationSheet';
import type { ArtifactTeamOwner } from '@/components/artifacts/owner/useArtifactOwnerChoices';
import { teamSharedKindPath } from '@/components/settings/teams/teamsRoutes';
import { teamAddressKey, type TeamAddress } from '@/sync/domains/teams/teamAddress';
import { WorkflowEventValueContext } from '../editor/WorkflowEventValueContext';
import { StyleSheet } from 'react-native-unistyles';

import { Modal } from '@/modal';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { ModalCardFooterActions } from '@/modal/components/card/ModalCardFooterActions';
import { readDocumentFocusReturnTarget, type FocusReturnTarget } from '@/keyboard/focusReturn';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { useActiveServerAccountScope, useActiveServerAccountScopeLifetime, useActiveMachineFacts, useSetting } from '@/sync/domains/state/storage';
import { areServerAccountScopesEqual, serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { t, tLoose } from '@/text';
import { getWorkflowContextChipDefinition } from '../workflowComposerControlPlacements';
import { takeWorkflowReviewDirectory } from '../run/WorkflowReviewCompositionControl';
import { showWorkflowRepositoryCopySheet } from '../library/WorkflowRepositoryCopySheet';
import { getMachineDisplayName } from '@/utils/sessions/machineUtils';
import { useMountedRef } from '@/hooks/ui/useMountedRef';
import { useNavigationFocusReturn, type NavigationFocusReturnCapture } from '@/utils/navigation/useNavigationFocusReturn';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { useClipboardWrite } from '@/hooks/ui/useClipboardWrite';
import { getClipboardStringSafe, writeResolvedClipboardTextFromUi } from '@/utils/ui/clipboard';
import { subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { publishPresentationNotice } from '@/components/sessions/presentation/presentationNotices';

import { matchesWorkflowAcceptedDefinitionV1, validateWorkflowDefinition } from '@happier-dev/protocol/workflows/workflowValidationV1';
import { pluginJsonValuesEqual } from '@happier-dev/protocol/plugins/contributions/jsonSchemaValues';
import { readDeviceTimeZone } from '../triggers/sessionTriggerForm';
import { prepareWorkflowTriggerWhenAddition, projectWorkflowDraftIncompleteTriggers, removeWorkflowTriggerRow } from '../triggers/workflowTriggerStarts';
import type { WorkflowCompanionAddTrigger, WorkflowCompanionUndoTrigger } from '../events/WorkflowLiveEventsPane';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { WORKFLOW_STARTER_EXAMPLES_V1, type WorkflowStarterExampleSelection, type WorkflowStarterExampleV1 } from '@happier-dev/protocol/workflows/builtins/examples';
import { getBuiltinWorkflowCatalogV1 } from '@happier-dev/protocol/workflows/builtins/catalog';
import { bindPullRequestReviewSourceEventV1 } from '@happier-dev/protocol/workflows/builtins/pullRequestReview';
import type { ArtifactCallerAccessV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { projectNativeJsonValueForTransport, type JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { WorkflowProjectTargetV1, WorkflowTriggerProjectV1 } from '@happier-dev/protocol/workflows';
import { WorkflowDefinitionV1Schema, type WorkflowDefinitionV1 } from '@happier-dev/protocol/workflows/workflowV1';
import { endsWorkflowWithoutFolder, isWorkflowPoolProject, isWorkflowProjectTarget, readWorkflowAuthoringTarget, startsWorkflowWithoutFolder, toWorkflowTriggerProject, withWorkflowRunDirectory, type WorkflowAuthoringTarget, type WorkflowPoolProject } from '@/sync/domains/workflows/workflowProjectTarget';
import { resolveWorkspaceTargetForSession } from '@/sync/domains/session/resolveWorkspaceTargetForSession';

import {
    createWorkflowDefinition,
    deleteWorkflowDefinition,
    getWorkflowDefinition,
    isWorkflowDefinitionConflictError,
    readWorkflowDefinitionRevision,
} from '@/sync/domains/workflows/workflowDefinitionActions';
import {
    buildWorkflowDefinitionCandidate,
    buildWorkflowEditorDraftFromDefinition,
    projectWorkflowRunInputFields,
    validateWorkflowEditorDraft,
    readWorkflowApprovalProfileId,
} from '@/sync/domains/workflows/workflowAuthoring';
import { createWorkflowTriggerIncompleteSeed, EMPTY_WORKFLOW_TRIGGER_INCOMPLETE } from '../triggers/workflowTriggerStarts';
import { readWorkflowDefinitionDraftSeed, storeWorkflowDefinitionDraftSeed } from '@/sync/domains/workflows/workflowDefinitionDraftSeed';
import { useWorkflowEditorDraftSeed } from '@/sync/domains/workflows/workflowEditorDraftSeed';
import {
    createWorkflowEditorDraft,
    followLastWorkflowStep,
    selectWorkflowBlock,
    setWorkflowInspectorGroupExpanded,
    EMPTY_WORKFLOW_EDITOR_VIEW_STATE,
    type WorkflowEditorDraft,
    type WorkflowEditorViewState,
} from '@/sync/domains/workflows/workflowEditorDraft';
import type { WorkflowStarterSessionTarget } from '@happier-dev/protocol/workflows/builtins/examples';
import { applyWorkflowDefinitionEditsV1, countWorkflowStepsV1, restoreWorkflowBlock, setWorkflowDefaultField, setWorkflowStepExecutionField, walkWorkflowBlocks, type WorkflowBlockRemoval } from '@happier-dev/protocol/workflows/workflowDefinitionEditV1';
import { WorkflowDraftEditInputV1Schema, WorkflowMountedDraftV1Schema, type WorkflowDraftEditInputV1, type WorkflowDraftMutationResultV1 } from '@happier-dev/protocol/actions/workflowAuthoringAction';
import type { WorkflowMountedDraftActions } from '@/sync/ops/actions/workflowAuthoringAction';
import { callWorkflowAction, type WorkflowActionCallerContext, type WorkflowActionOperation } from '@/sync/domains/workflows/callWorkflowAction';
import { resolveWorkflowStarter } from '@/sync/domains/workflows/resolveWorkflowStarter';
import { EMPTY_WORKFLOW_ANNOUNCEMENT_STATE, selectWorkflowAnnouncement } from '../accessibility/workflowAnnouncementSelection';
import { formatWorkflowAnnouncement } from '../accessibility/useWorkflowAnnouncements';
import { useWorkflowRunNowController } from '../run/useWorkflowRunNowController';
import { WorkflowStartRefusal } from '../run/WorkflowStartRefusal';
import { workflowBlockReferenceLabel } from '@/sync/domains/workflows/workflowBlockLabel';
import {
    resolveAdmittedWorkflowExecutionTarget,
    resolveWorkflowRunAsTargets,
    type WorkflowRunAsTargetKind,
} from '../run/workflowRunAsTargets';
import { useWorkflowDetachedRunSupport } from '../run/useWorkflowDetachedRunSupport';
import { takeWorkflowRunPress } from '../run/workflowRunPress';
import { resolveContextualWorkflowProjectTarget, resolveWorkflowProjectTargetOnMachine } from './resolveContextualWorkflowTarget';
import { DEPLOYMENT_RECEIPT_EVENT_REFS_V1, isSuccessfulDeploymentReceiptEventV1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { formatWorkflowIssueText } from '../editor/workflowIssueText';
import { enrollWorkflowNativeTriggers } from '../triggers/prepareWorkflowNativeTrigger';
import { readWorkflowReviewedRunSeed } from '@/sync/domains/workflows/workflowReviewedRunSeed';
import { readWorkflowDebugRunSeed, type WorkflowDebugOccurrence, type WorkflowDebugRunSeed } from '@/sync/domains/workflows/workflowDebugRunSeed';
import { deriveWorkflowPlanRunId, readWorkflowPlanResult, startWorkflowPlanReview } from '@/sync/domains/workflows/workflowPlanReview';
import { createWorkflowRunDetailActions } from '@/sync/domains/workflows/workflowRunDetailActions';
import { WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { isSessionAccessOwner } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { isActionApprovalDeclinedErrorCode } from '@happier-dev/protocol/actions/actionExecutionResult';
import { Switch } from '@/components/ui/forms/Switch';
import { readNewSessionAutomationHandoffSeed } from '@/sync/domains/workflows/newSessionAutomationHandoffSeed';
import { readTriggerWorkflowSeed, retargetTriggerToWorkflow } from '../triggers/triggerWorkflowSeed';
import {
    useWorkflowRunComposerModal,
    type WorkflowRunComposerModalProps,
} from '../run/useWorkflowRunComposerModal';
import { useDeviceType } from '@/utils/platform/responsive';
import { environmentTriggerKind, readEnvironmentScheduleAuthoring } from '../triggers/environmentScheduleAuthoring';
import { Text } from '@/components/ui/text/Text';
import { resolveDefaultWorkflowEditorView, resolveShownWorkflowEditorView, WorkflowEditorBody, type WorkflowEditorCommands, type WorkflowEditorView } from './WorkflowEditorBody';
import { WorkflowDefaultEngineControls } from '../editor/WorkflowDefaultEngineControls';
import { useWorkflowAuthoringHost } from './useWorkflowAuthoringHost';
import { useWorkflowDraftComparison, type WorkflowSaveConflict, type WorkflowSaveStatusState } from '../editor/WorkflowSaveStatus';
import type { PageHeaderMenuAction } from '@/components/ui/layout/PageHeaderEntityParts';
import { WorkflowMissingDefinitionState } from './WorkflowMissingDefinitionState';
import { WorkflowEditorCurrentContext } from './WorkflowEditorCurrentContext';
import { WorkflowExamplesSection } from '../library/WorkflowExamplesSection';
import { WorkflowTriggerSection } from '../triggers/WorkflowTriggerSection';
import { useWorkflowTriggerEditing, type WorkflowTriggerSaveFailure } from '../triggers/useWorkflowTriggerEditing';
import { useWorkflowApprovalStarts } from '../triggers/useWorkflowApprovalStarts';
import { editWorkflowTriggerDraft, EMPTY_WORKFLOW_TRIGGER_DRAFT, isWorkflowTriggerDraftDirty, projectWorkflowTriggerEvents, projectWorkflowTriggerRows, readWorkflowTriggerDispatch, WorkflowTriggerSnapshotRestoreError, type WorkflowTriggerSetContextDraft } from '../triggers/workflowTriggerDraft';
import { formatTriggerResultDecides } from '../triggers/formatTriggerSummary';
import { useWorkflowEditorHistory, useWorkflowEditorHistoryLabels, workflowEditorSnapshotsEqual } from '../editor/useWorkflowEditorHistory';
import { createWorkflowEditorReadable, useWorkflowEditorSelector, type WorkflowEditorDraftStore } from '../editor/workflowEditorDraftStore';
import type { PendingWorkflowDefinitionUpdate } from '../editor/saveWorkflowEditorDefinition';
import { sameWorkflowDefinitionAuthoringContentV1 } from '@happier-dev/protocol/workflows/workflowAuthoringEqualityV1';
import { parseMountedWorkflowDraftMutation, saveMountedWorkflowDraft, saveWorkflowEditorDefinition, type PendingWorkflowDefinitionCreate, type WorkflowEditorSavedRevision } from '../editor/saveWorkflowEditorDefinition';
import { retainDeep } from '@/sync/domains/state/structuralSharing';
import { useWorkflowPlace } from '../editor/WorkflowProjectTargetControl';
import { createExecutionRunStartContentChip } from '@/components/sessions/runs/launcher/executionRunStartChips';
import { useActionFieldOptionsForMachine } from '@/components/sessions/actions/useSessionActionFieldOptions';
import { readWorkflowActionFieldRequests } from '@/components/workflows/presentation/workflowActionFieldRequests';
import { formatWorkflowProblemMessage, resolveWorkflowProblemPresentation } from '@/components/workflows/presentation/workflowProblemPresentation';
import { useWorkflowRunsStartingComputer } from '@/components/workflows/presentation/useWorkflowRunsStartingComputer';
import { exportWorkflowDocumentViaAction, importWorkflowDocumentViaAction, type WorkflowImportResult } from '@/sync/domains/workflows/workflowInterchange';
import {
    pickWorkflowDocumentText,
} from '@/sync/domains/workflows/workflowDocumentFile';
import { confirmWorkflowDocumentExport } from '../actions/confirmWorkflowDocumentExport';
import { WorkflowImportReview } from '../editor/WorkflowImportReview';
import { takeWorkflowImportLink } from '../preview/workflowImportLink';
import { useUnsavedDraftNavigationGuard } from '@/utils/navigation/useUnsavedDraftNavigationGuard';
import { readWorkflowAgentRevision, type WorkflowAgentRevision } from '@/sync/domains/workflows/workflowAgentRevision';
import { useWorkflowAgentAuthoring, workflowSideChatRecord } from '../authoring/useWorkflowAgentAuthoring';
import { openSideChatFromUi, presentSideChatOpenResult } from '@/components/sessions/sideChat/openSideChatFromUi';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { useSideChat, useSideChatRecordSession } from '@/components/sessions/sideChat/SideChatProvider';
import { isSideChatOpenPresented } from '@/components/sessions/sideChat/sideChatPresentation';
import { useDetailsPaneAvailable } from '@/components/appShell/panes/details/detailsPaneAvailability';
import { useWorkflowAgentRevision } from '../authoring/useWorkflowAgentRevision';
import type { WorkflowTestStepRequest, WorkflowTestStepSource } from '../editor/stepIo/WorkflowStepIoOverlay';
import { buildWorkflowAgentAuthoringSeed } from '@/sync/domains/workflows/workflowAgentAuthoringSeed';
import { glassSurfaceBackgroundColor } from '@/components/ui/glass/glassSurfacePaint';
import { HAPPIER_PAGE_METRICS } from '@happier-dev/plugin-ui/presentation/pageMetrics';
import { useMachineListForServer } from '@/sync/domains/state/storage';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useWorkflowEditorAccountMemory } from './useWorkflowEditorAccountMemory';
import { useWorkflowDeviceDraft, type WorkflowDeviceDraft, type WorkflowEditorSnapshot } from './useWorkflowDeviceDraft';
import { WorkflowAccountLifetimeProvider } from '../workflowAccountScope';
import { useEntityComposerMention } from '@/components/ui/treeDragDrop/useEntityComposerMention';
import { applyStoreCopyWorkflowUpdate, checkStoreCopyUpdate, readStoreCopyWorkflowVersion, updateStoreCopyStatusForSavedWorkflow, type StoreCopyUpdateCheckResult } from '@/components/store/community/storeCopyUpdate';

const styles = StyleSheet.create((theme) => ({
    // The page's paper, as the editor body paints it (its loading and missing states included).
    root: {
        flex: 1,
        backgroundColor: glassSurfaceBackgroundColor(theme.colors.surface.base, 'content', true),
    },
}));

/**
 * Route host for the neutral workflow editor.
 *
 * It owns draft identity, hydration, Account currentness and the two explicit
 * effects — Run now and Save workflow. Save writes the Account Artifact, then
 * this Account's trigger delta through `workflow.trigger.*` (04 §5.4); Run now
 * freezes the displayed draft through run admission without saving it. Neither
 * is a mode of the other.
 */

/**
 * What a saved-row entry asked for besides opening the definition.
 *
 * Edit, Run now and Schedule are three intents over one editor, not one route:
 * a saved definition carries no reviewed Machine or page-level **Run as**
 * choice, so the collection cannot admit a Run by itself; Schedule reveals the
 * editor's Runs automatically section.
 * It opens the exact Artifact revision here and names the intent; this host
 * then presses its own canonical action once that revision is hydrated.
 */
export type WorkflowSavedEntryIntent = 'run' | 'schedule';

export type WorkflowEditorSource =
    | Readonly<{
        kind: 'new';
        teamCreation?: TeamAddress;
        /** A public, read-only catalog selection; Save is the only persistence effect. */
        exampleKey?: string;
        builtinId?: string;
        requestImport?: boolean;
        /** With `requestImport`: the document is in this page's own address instead of a file. */
        importFromLink?: boolean;
        /**
         * Opaque handle to an accepted definition a person chose to review as a
         * new Run after in-place recovery proved impossible. It seeds the draft
         * and its placement; nothing is admitted until Run now is pressed.
         */
        reviewedRunSeedId?: string;
        /**
         * Opaque handle to New Session's composed prompt ("Make this prompt a workflow…", 04 §5.5):
         * it seeds the draft, its placement and the first step's exact composer document. Nothing is
         * written until Save; the editor opens on Runs automatically.
         */
        newSessionDraftSeedId?: string;
        /**
         * Opaque handle to a trigger's own steps opened through Save as workflow (F1): the draft, and
         * the trigger its first Save points at the new workflow.
         */
        triggerWorkflowSeedId?: string;
        /** An unsaved portable copy; the handle carries no Artifact authority. */
        definitionDraftSeedId?: string;
    }>
    | Readonly<{
        kind: 'saved';
        definitionId: string;
        /**
         * What the opening surface asked for once this revision is reviewed.
         * Omitted means Edit: open the definition and change nothing.
         */
        intent?: WorkflowSavedEntryIntent;
        agentRevision?: WorkflowAgentRevision;
        agentRevisionSeedId?: string;
        /** Opaque handle to a failed Run's step opened with "Debug in editor" (`workflowDebugRunSeed`). */
        debugRunSeedId?: string;
    }>;

/** A draft's definition as a Run start sends it. */
function toRunDefinition({ onRunFailure, alwaysAtEnd, ...definition }: WorkflowDefinitionV1) {
    return { ...definition, inputs: [...definition.inputs], blocks: [...definition.blocks],
        ...(onRunFailure === undefined ? {} : { onRunFailure: [...onRunFailure] }),
        ...(alwaysAtEnd === undefined ? {} : { alwaysAtEnd: [...alwaysAtEnd] }) };
}

type SavedRevision = Pick<Awaited<ReturnType<typeof getWorkflowDefinition>>, 'definitionId' | 'revision' | 'metadata' | 'definition'>;


const NO_WORKFLOW_INPUTS: WorkflowEditorDraft['inputs'] = [];
/** One empty identity, so clearing highlights that are already clear does not re-render the editor. */
const NO_HIGHLIGHTED_BLOCKS: readonly string[] = [];
const identityDraft = <T,>(value: T): T => value;
const readDefaultConversation = (value: WorkflowEditorDraft | null) => value?.defaults.conversation;
const readHasDraft = (value: WorkflowEditorDraft | null) => value !== null;
const readTriggerInputs = (value: WorkflowEditorDraft | null) => value?.inputs ?? NO_WORKFLOW_INPUTS;

function sameOwnPropsExcept(
    left: Readonly<Record<string, unknown>>,
    right: Readonly<Record<string, unknown>>,
    excludedKey: string,
): boolean {
    let leftCount = 0;
    for (const key in left) {
        if (!Object.hasOwn(left, key) || key === excludedKey) continue;
        leftCount += 1;
        if (!Object.hasOwn(right, key) || !Object.is(left[key], right[key])) return false;
    }
    let rightCount = 0;
    for (const key in right) {
        if (Object.hasOwn(right, key) && key !== excludedKey) rightCount += 1;
    }
    return leftCount === rightCount;
}

function stepMatchesBaselineByFastShallow(
    candidate: WorkflowEditorDraft['blocks'][number],
    baseline: WorkflowEditorDraft['blocks'][number],
): boolean {
    if (candidate === baseline) return true;
    if (candidate.kind !== 'step' || baseline.kind !== 'step') return false;
    return candidate.document.text === baseline.document.text
        && candidate.document.references === baseline.document.references
        && candidate.document.attachments === baseline.document.attachments
        && sameOwnPropsExcept(
            candidate as Readonly<Record<string, unknown>>,
            baseline as Readonly<Record<string, unknown>>,
            'document',
        );
}

/** Only the set's Roles controls subscribe to step edits; the trigger menu keeps its inputs. */
const WorkflowEditorTriggerSection = React.memo(function WorkflowEditorTriggerSection(props: React.ComponentProps<typeof WorkflowTriggerSection> & Readonly<{
    draftStore: WorkflowEditorDraftStore;
}>) {
    const { draftStore, ...section } = props;
    return <WorkflowTriggerSection {...section} definitionSource={draftStore} />;
});
/** While the Run review is closed it keeps the draft it last showed. */
const keepShownDraft = (): boolean => true;
/** Equal content keeps the previous value (and identity). */
const sameRetainedValue = <T,>(left: T, right: T): boolean => retainDeep(left, right) === left;

/**
 * The stable semantic identity of an editor source.
 *
 * Route hosts build `source` inline, so its object identity changes on every
 * render and can never decide whether this is the same logical draft. Keying on
 * kind plus the ids that actually select content is what lets a rerender keep
 * the prompt text, caret, steps, scroll position and dirty state, while a
 * genuinely different source still initializes from scratch.
 *
 * New-entry intents are distinct sources when they select different reviewed
 * bytes or ask to replace the draft through Import. The current reviewed seed
 * is retained as source-local state after its committed temp-store intake.
 */
function workflowEditorSourceKey(source: WorkflowEditorSource): string {
    switch (source.kind) {
        case 'new':
            return [
                'new',
                source.reviewedRunSeedId ?? '',
                source.newSessionDraftSeedId ?? '',
                source.triggerWorkflowSeedId ?? '',
                source.definitionDraftSeedId ?? '',
                source.exampleKey ?? '',
                source.builtinId ?? '',
                source.requestImport === true ? 'import' : 'author',
                ...(source.teamCreation ? [teamAddressKey(source.teamCreation)] : []),
            ].join('\u0000');
        case 'saved':
            return `saved\u0000${source.definitionId}\u0000${source.agentRevisionSeedId ?? ''}`;
    }
}

export function WorkflowEditorHostScreen(props: Readonly<{ source: WorkflowEditorSource; accountLifetime?: ServerAccountScopeLifetime | null }>): React.ReactElement {
    // The Workflow editor owns definition hydration and draft custody. The
    // embedded New Session composer admits its own repository address.
    const { source } = props;
    const starterKey = source.kind === 'new' && source.definitionDraftSeedId === undefined ? source.exampleKey : undefined;
    const starter = starterKey === undefined ? undefined : WORKFLOW_STARTER_EXAMPLES_V1.find(entry => entry.key === starterKey);
    return <WorkflowAccountLifetimeProvider value={props.accountLifetime}>
        {starter === undefined ? <WorkflowEditorHostScreenReady {...props} />
            : <WorkflowStarterRoute key={starter.key} {...props} starter={starter} />}
    </WorkflowAccountLifetimeProvider>;
}

function WorkflowStarterRoute(props: React.ComponentProps<typeof WorkflowEditorHostScreenReady> & Readonly<{
    starter: WorkflowStarterExampleV1;
}>) {
    const focusedLifetime = useActiveServerAccountScopeLifetime();
    const accountLifetime = props.accountLifetime === undefined ? focusedLifetime : props.accountLifetime;
    // The starter is resolved once per verified Account, not per credential lifetime: a same-Account
    // recheck withdraws the lifetime but keeps the mounted draft, and only another Account resolves again.
    const scopeKey = accountLifetime ? serverAccountScopeKeySuffix(accountLifetime.scope) : null;
    const [resolved, setResolved] = React.useState<Readonly<{
        scopeKey: string | null;
        result: Awaited<ReturnType<typeof resolveWorkflowStarter>> | null;
        error?: unknown;
    }> | null>(null);
    const [attempt, retry] = React.useReducer((value: number) => value + 1, 0);
    const key = props.starter.key;
    const resolvedRef = React.useRef(resolved);
    resolvedRef.current = resolved;
    React.useEffect(() => {
        if (accountLifetime?.isCurrent() === false) return;
        if (resolvedRef.current?.scopeKey === scopeKey && resolvedRef.current.result !== null) return;
        const controller = new AbortController();
        void resolveWorkflowStarter({ key, timezone: readDeviceTimeZone(), accountLifetime, signal: controller.signal }).then(result => {
            if (!controller.signal.aborted) setResolved({ scopeKey, result });
        }, error => {
            if (!controller.signal.aborted) setResolved({ scopeKey, result: null, error });
        });
        return () => controller.abort();
    }, [key, accountLifetime, attempt, scopeKey]);
    const current = resolved?.scopeKey === scopeKey ? resolved : null;
    if (current === null) return <SurfaceStateCard testID="workflow-editor-loading" kind="loading"
        title={t('workflows.editor.loadingTitle')} accessibilitySemantics="status" />;
    if (current.result === null) {
        const problem = resolveWorkflowProblemPresentation(current.error);
        return <SurfaceStateCard replacesContent testID="workflow-editor-error" kind="error" title={problem.title} reason={problem.message}
            action={problem.repairLabel === null ? undefined : { label: problem.repairLabel, onPress: () => { setResolved(null); retry(); } }}
            accessibilitySemantics={problem.accessibilitySemantics} />;
    }
    if (current.result.status === 'requires_session') return <ScrollView style={styles.root}>
        <SurfaceStateCard testID="workflow-editor-starter-context" kind="empty" title={t('workflows.examples.chooseSession')}
            reason={tLoose(props.starter.descriptionKey)} accessibilitySemantics="status" />
        <WorkflowExamplesSection />
    </ScrollView>;
    return <WorkflowEditorHostScreenReady source={props.source} accountLifetime={props.accountLifetime} starterExample={current.result.example} />;
}

function WorkflowEditorHostScreenReady(props: Readonly<{
    source: WorkflowEditorSource;
    accountLifetime?: ServerAccountScopeLifetime | null;
    starterExample?: WorkflowStarterExampleSelection;
}>): React.ReactElement {
    const mountedRef = useMountedRef();
    const router = useRouter();
    const navigateWithFocusReturn = useNavigationFocusReturn();
    const runFocusReturnRef = React.useRef<NavigationFocusReturnCapture | null>(null);
    const openSection = useOpenAppSection();
    const destinationInstanceKey = useDestinationInstanceKey();
    const nativeEditorRoute = Platform.OS !== 'web' && destinationInstanceKey === null;
    const navigation = useNavigation();
    // A retained editor tab behind another tab parks its Machine inventory and reads the current one when shown.
    const presented = useLayoutPresentationActive();
    const focusedMachines = useActiveMachineFacts(props.accountLifetime === undefined, presented);
    const focusedAccountScope = useActiveServerAccountScope();
    const focusedAccountLifetime = useActiveServerAccountScopeLifetime();
    const accountLifetime = props.accountLifetime === undefined ? focusedAccountLifetime : props.accountLifetime;
    const workflowRunDetailActions = React.useMemo(() => createWorkflowRunDetailActions({ accountLifetime }), [accountLifetime]);
    const activeAccountScope = accountLifetime?.scope ?? null;
    const mention = useEntityComposerMention();
    const addressedMachines = useMachineListForServer(activeAccountScope?.serverId ?? '', props.accountLifetime !== undefined, presented);
    const machines = props.accountLifetime === undefined ? focusedMachines : addressedMachines ?? [];
    const accountScopeKey = activeAccountScope === null
        ? null
        : serverAccountScopeKeySuffix(activeAccountScope);
    const unsavedSourceKey = JSON.stringify([workflowEditorSourceKey(props.source), destinationInstanceKey]);
    // A new document that Save created is that saved definition from then on, before any route promotion.
    const [createdDefinition, setCreatedDefinition] = React.useState<Readonly<{ sourceKey: string; definitionId: string }> | null>(null);
    const createdDefinitionId = props.source.kind !== 'saved' && createdDefinition?.sourceKey === unsavedSourceKey
        ? createdDefinition.definitionId : null;
    const deviceDraft = useWorkflowDeviceDraft(accountLifetime, props.source.kind === 'saved'
        ? `saved:${props.source.definitionId}`
        : createdDefinitionId !== null ? `saved:${createdDefinitionId}` : unsavedSourceKey);
    const deviceDraftBasisRef = React.useRef<Readonly<{ key: string | null; draft: WorkflowDeviceDraft }> | null>(null);
    const [handledRecoveryKey, setHandledRecoveryKey] = React.useState<string | null>(null);
    const [warnPrivateRecovery, setWarnPrivateRecovery] = React.useState(false);
    const [triggerRecoveryFailed, setTriggerRecoveryFailed] = React.useState(false);
    const persistDeviceDraft = deviceDraft.write;
    const deviceDraftKey = deviceDraft.key;
    const moveDeviceDraft = deviceDraft.moveTo;
    // A Save in flight clears the draft under the key its definition has by then (its saved identity after a create).
    const clearDeviceDraft = useEventCallback(() => {
        deviceDraftBasisRef.current = null;
        setWarnPrivateRecovery(false);
        setTriggerRecoveryFailed(false);
        return persistDeviceDraft(null);
    });
    const runNow = useWorkflowRunNowController(accountLifetime,
        props.source.kind === 'saved' || destinationInstanceKey !== null
            ? `editor:${destinationInstanceKey ?? ''}:${workflowEditorSourceKey(props.source)}` : undefined);
    const agentSeedId = props.source.kind === 'saved' ? props.source.agentRevisionSeedId ?? null : null;
    const [agentSeedState, setAgentSeedState] = React.useState(() => ({
        id: agentSeedId, seed: agentSeedId === null ? null : readWorkflowAgentRevision(agentSeedId),
        lifetime: accountLifetime,
    }));
    if (agentSeedState.id !== agentSeedId) {
        setAgentSeedState({ id: agentSeedId, seed: agentSeedId === null ? null : readWorkflowAgentRevision(agentSeedId),
            lifetime: accountLifetime });
    }
    const agentSeed = agentSeedState.id === agentSeedId && agentSeedState.seed?.lifetime?.isCurrent()
        ? agentSeedState.seed : null;
    React.useEffect(() => {
        const lifetime = agentSeedState.seed?.lifetime;
        if (!lifetime) return;
        const subscription = lifetime.onRetire(() => setAgentSeedState((current) => ({ ...current, seed: null })));
        return () => subscription.dispose();
    }, [agentSeedState.seed]);
    const [highlightedBlockIds, setHighlightedBlockIds] = React.useState<readonly string[]>(NO_HIGHLIGHTED_BLOCKS);
    const [savedByAgent, setSavedByAgent] = React.useState(false);
    const observedAgentRevisionRef = React.useRef<string | null>(null);

    const reviewedRunSeedId = props.source.kind === 'new'
        ? props.source.reviewedRunSeedId ?? null
        : null;
    // Render can be replayed before commit. Read non-destructively and retain
    // only the seed for this logical source; the committed editor consumes it.
    const reviewedRunSeedState = useWorkflowEditorDraftSeed(reviewedRunSeedId, readWorkflowReviewedRunSeed, props.accountLifetime);
    const reviewedRunSeed = reviewedRunSeedState.seed;
    // "Debug in editor": a failed Run's step, only ever for the saved workflow that Run came from.
    const debugRunSeedState = useWorkflowEditorDraftSeed(props.source.kind === 'saved' ? props.source.debugRunSeedId ?? null : null,
        readWorkflowDebugRunSeed, props.accountLifetime);
    const debugRunSeed = props.source.kind === 'saved' && debugRunSeedState.seed?.definitionId === props.source.definitionId
        ? debugRunSeedState.seed : null;
    const [selectedDebugOccurrence, setSelectedDebugOccurrence] = React.useState<Readonly<{
        seed: WorkflowDebugRunSeed;
        occurrence: WorkflowDebugOccurrence;
    }> | null>(null);
    const debugOccurrence = selectedDebugOccurrence !== null && selectedDebugOccurrence.seed === debugRunSeed
        ? selectedDebugOccurrence.occurrence : debugRunSeed;
    const debugRun = React.useMemo(() => debugRunSeed === null || debugOccurrence === null ? null
        : { runId: debugRunSeed.sourceRunId, fromOccurrencePath: debugOccurrence.fromOccurrencePath,
            sourceAttemptId: debugOccurrence.sourceAttemptId }, [debugOccurrence, debugRunSeed]);
    const rerunFromHere = useWorkflowRunNowController(accountLifetime, debugRunSeed === null ? undefined : `rerun:${debugRunSeed.sourceRunId}`);

    /**
     * A private seed belongs to the exact server and Account that opened it.
     *
     * A reviewed Run copy and a captured Session both arrive as already-decrypted
     * Account-private bytes held in memory, not as an id another Account could
     * re-open. Re-initialization is keyed on the Account, so without this the
     * Account-only change re-adopted those same bytes and stamped them with the
     * new scope — presenting, and offering to save, one Account's private
     * workflow as another's. There is nothing to re-read, so the honest outcome
     * is to withdraw the seed and say so.
     */
    // All unsaved handoffs are render-safe and retained only for their original
    // Account lifetime; the committed editor consumes their route handles.
    const newSessionDraftSeedId = props.source.kind === 'new' ? props.source.newSessionDraftSeedId ?? null : null;
    const newSessionSeedState = useWorkflowEditorDraftSeed(newSessionDraftSeedId, readNewSessionAutomationHandoffSeed, props.accountLifetime);
    const newSessionSeed = newSessionSeedState.seed;
    const triggerWorkflowSeedId = props.source.kind === 'new' ? props.source.triggerWorkflowSeedId ?? null : null;
    const triggerSeedState = useWorkflowEditorDraftSeed(triggerWorkflowSeedId, readTriggerWorkflowSeed, props.accountLifetime);
    const triggerSeed = triggerSeedState.seed;
    const definitionDraftSeedId = props.source.kind === 'new' ? props.source.definitionDraftSeedId ?? null : null;
    const definitionDraftSeedState = useWorkflowEditorDraftSeed(definitionDraftSeedId, readWorkflowDefinitionDraftSeed, props.accountLifetime);
    const definitionDraftSeed = definitionDraftSeedState.seed;
    const privateDraftSeedUnavailable = [reviewedRunSeedState, definitionDraftSeedState, newSessionSeedState, triggerSeedState]
        .some(({ id, seed }) => id !== null && seed === null);
    const newCatalogSource = props.source.kind === 'new' ? props.source : null;
    const catalogExample = props.starterExample;
    const catalogSeed = catalogExample ?? (newCatalogSource !== null
        ? getBuiltinWorkflowCatalogV1().find((entry) => entry.id === newCatalogSource.builtinId) : undefined);
    // The trigger still to point at this workflow once it is saved; cleared when that write lands.
    const pendingRetargetRef = React.useRef(triggerSeed?.retarget ?? null);
    const [retargetFailed, setRetargetFailed] = React.useState(false);
    const createDraftForSource = (
        seed: typeof reviewedRunSeed,
    ): WorkflowEditorDraft | null => (
        privateDraftSeedUnavailable ? null : seed !== null
            ? buildWorkflowEditorDraftFromDefinition({
                draftId: randomUUID(),
                name: seed.name,
                definition: seed.definition,
                captureProvenance: seed.captureProvenance,
            })
            : definitionDraftSeed !== null
                ? definitionDraftSeed.draft ?? (definitionDraftSeed.definition === undefined
                    ? createWorkflowEditorDraft({ draftId: randomUUID(), name: definitionDraftSeed.name, blocks: [] })
                    : buildWorkflowEditorDraftFromDefinition({ draftId: randomUUID(), ...definitionDraftSeed, definition: definitionDraftSeed.definition }))
            : newSessionSeed !== null
                ? newSessionSeed.draft
                : triggerSeed !== null
                    ? buildWorkflowEditorDraftFromDefinition({ draftId: randomUUID(), name: '', definition: triggerSeed.definition })
                    : catalogSeed !== undefined
                        ? buildWorkflowEditorDraftFromDefinition({ draftId: randomUUID(), name: tLoose(catalogSeed.titleKey), definition: catalogSeed.definition })
                        : createWorkflowEditorDraft({ draftId: randomUUID() })
    );

    /**
     * The draft lives in a store this editor owns, not in its React state: a keystroke re-renders
     * only the fields that read the changed slice (the body's regions and controls), never this
     * whole screen. Readers here subscribe to the facts they decide on; handlers read it when called.
     */
    const [draftStore] = React.useState(() => createWorkflowEditorReadable<WorkflowEditorDraft | null>(
        props.source.kind === 'saved' ? null : createDraftForSource(reviewedRunSeed),
    ));
    /** The accepted snapshot every Save, Action and history entry reads; its draft follows the store. */
    const snapshotRef = React.useRef<WorkflowEditorSnapshot | null>(null);
    const writeDraft = (next: WorkflowEditorDraft | null, write: (value: WorkflowEditorDraft | null) => void) => {
        write(next);
        const current = snapshotRef.current;
        if (next !== null && current !== null && current.draft !== next) snapshotRef.current = { ...current, draft: next };
    };
    const setDraft = (next: WorkflowEditorDraft | null) => writeDraft(next, draftStore.set);
    // Readers re-render with this screen's own render, so a write made while rendering is announced at commit.
    const stageDraftDuringRender = (next: WorkflowEditorDraft | null) => writeDraft(next, draftStore.stage);
    React.useLayoutEffect(() => { draftStore.publish(); });
    const draftId = useWorkflowEditorSelector(draftStore, (value) => value?.draftId ?? null);
    /** The body reads a present draft; between this screen's write and its re-render it keeps the last one. */
    const bodyDraftStore = React.useMemo((): WorkflowEditorDraftStore => {
        let shown: WorkflowEditorDraft | null = null;
        return { subscribe: draftStore.subscribe, get: () => {
            const value = draftStore.get();
            if (value !== null) shown = value;
            return shown!;
        } };
    }, [draftStore]);
    // The pristine baseline is the exact draft this editor started from, not a
    // second construction of it: comparing against a different object with a
    // different draft id would report an untouched editor as dirty.
    const initialDraftBaselineRef = React.useRef<WorkflowEditorDraft | null>(draftStore.get());
    const [contentScopeKey, setContentScopeKey] = React.useState<string | null>(
        props.source.kind === 'saved' ? null : accountScopeKey,
    );
    const teamCreation = props.source.kind === 'new' ? props.source.teamCreation : undefined;
    const initialCreateOwner: ArtifactTeamOwner | undefined = teamCreation ? { kind: 'team', teamId: teamCreation.teamId } : undefined;
    const [createOwner, setCreateOwner] = React.useState(initialCreateOwner);
    const [saved, setSaved] = React.useState<SavedRevision | null>(null);
    const [storeCopyUpdate, setStoreCopyUpdate] = React.useState<StoreCopyUpdateCheckResult | null>(null);
    const [storeCopyUpdatePending, setStoreCopyUpdatePending] = React.useState(false);
    const [storeCopyComparison, setStoreCopyComparison] = React.useState<Parameters<typeof useWorkflowDraftComparison>[0]['comparison']>(null);
    /** One Store check belongs to one logical editor opening, never to every saved revision. */
    const checkedStoreCopyOpenRef = React.useRef<string | null>(null);
    const savedRef = React.useRef<SavedRevision | null>(saved);
    savedRef.current = saved;
    const storeCopyOpenKey = saved?.metadata.storeCopy?.lineage === undefined
        ? null
        : `${accountScopeKey}:${saved.definitionId}`;
    const [savedRouteId, setSavedRouteId] = React.useState<string | null>(null);
    /** Bumped whenever a different logical source takes over this editor. */
    const sourceGenerationRef = React.useRef(0);
    const [testRun, setTestRun] = React.useState<Readonly<{
        runId: string;
        definition: WorkflowDefinitionV1;
        stepSource: WorkflowTestStepSource | undefined;
    }> | null>(null);
    /** Test run: the same reviewed start as Run now, with its results read here instead of on the Run page. */
    const [testDraft, setTestDraft] = React.useState(false);
    /** The Step I/O overlay's Test step under review: the draft runs from that occurrence, pins as mock outputs. */
    const [testStep, setTestStep] = React.useState<WorkflowTestStepRequest | null>(null);
    const [definitionAccess, setDefinitionAccess] = React.useState<ArtifactCallerAccessV1 | null>(null);
    const accessResolved = (props.source.kind === 'new' && saved === null) || definitionAccess !== null;
    const editability = useWorkflowEditorSelector(draftStore, (draft) => draft?.editability);
    const canWriteDefinition = accessResolved && definitionAccess !== 'view';
    const canEditDefinition = canWriteDefinition && editability === undefined;
    const canUpgradeDefinition = canWriteDefinition && editability?.issue.code === 'legacy_run_when_requires_save';
    // Definition grants do not confer ownership of anyone else's trigger set.
    // Every admitted reader manages only the active Account's personal set.
    const canManagePersonalTriggers = accessResolved;
    // A successful Copy acknowledges a new current Artifact without replacing
    // this route's accepted draft or its pending personal-memory Save.
    const editableDefinitionId = saved?.definitionId ?? (props.source.kind === 'saved' ? props.source.definitionId : null);
    const routeAgentSourceIsCurrent = props.source.kind === 'saved' && props.source.definitionId === editableDefinitionId;
    const sourceKind = props.source.kind;
    const sourceDefinitionId = props.source.kind === 'saved' ? props.source.definitionId : null;
    const privateSeedWithdrawn = reviewedRunSeedState.retired || definitionDraftSeedState.retired
        || newSessionSeedState.retired || triggerSeedState.retired;
    const requestedInitializationKey = `${workflowEditorSourceKey(props.source)}\u0000${accountScopeKey ?? ''}\u0000${privateSeedWithdrawn ? 'withdrawn' : ''}`;
    const [initializedKey, setInitializedKey] = React.useState(requestedInitializationKey);
    // The first Save assigns an Artifact identity to this exact accepted draft.
    // Its URL promotion is not a new document or Account initialization boundary.
    const firstSavePromotion = sourceKind === 'saved'
        && initializedKey.startsWith('new\u0000')
        && saved !== null && sourceDefinitionId === saved.definitionId
        && savedRouteId === sourceDefinitionId
        && contentScopeKey === accountScopeKey
        && agentSeedId === null
        && props.source.kind === 'saved' && props.source.agentRevision === undefined;
    const initializationKey = requestedInitializationKey;
    const authoringSourceKey = String(sourceGenerationRef.current);
    const sideChat = useSideChat();
    const executeSideChatAction = React.useMemo(() => createFrontDoorActionExecute(), []);
    const selectedRecordSession = useSideChatRecordSession(sideChat,
        editableDefinitionId !== null && activeAccountScope && focusedAccountScope
            && areServerAccountScopesEqual(activeAccountScope, focusedAccountScope)
            ? workflowSideChatRecord(editableDefinitionId) : null);
    const [agentSession, setAgentSession] = React.useState<Readonly<{ sessionId: string; serverId: string; scopeKey: string | null; definitionId: string; sourceKey: string }> | null>(null);
    const locallyCreatedSession = agentSession?.scopeKey === accountScopeKey && agentSession.sourceKey === authoringSourceKey
        && agentSession.definitionId === editableDefinitionId ? agentSession : null;
    const pinnedAuthoringSession = selectedRecordSession ?? locallyCreatedSession;
    // A Create receipt can supply revisions without having a record association at Session birth.
    const authoringSessionId = pinnedAuthoringSession?.sessionId
        ?? (routeAgentSourceIsCurrent && props.source.kind === 'saved' ? agentSeed?.sessionId ?? null : null);
    const authoringServerId = pinnedAuthoringSession?.serverId ?? activeAccountScope?.serverId ?? null;
    const authoringHomeIsActive = authoringServerId !== null && focusedAccountScope !== null
        && areServerProfileIdentifiersEquivalent(authoringServerId, focusedAccountScope.serverId);
    const liveAgentRevision = useWorkflowAgentRevision(authoringHomeIsActive ? authoringSessionId : null, editableDefinitionId, `${authoringSourceKey}\u0000${accountScopeKey ?? ''}`);
    const initialAgentRevision = routeAgentSourceIsCurrent && props.source.kind === 'saved' ? props.source.agentRevision ?? agentSeed?.snapshot ?? null : null;
    const agentRevision = liveAgentRevision && (!initialAgentRevision
        || liveAgentRevision.revision.headerVersion > initialAgentRevision.revision.headerVersion
        || liveAgentRevision.revision.bodyVersion > initialAgentRevision.revision.bodyVersion) ? liveAgentRevision : initialAgentRevision;
    const onAgentSessionCreated = React.useCallback((target: Readonly<{ sessionId: string; serverId: string }>) => {
        if (editableDefinitionId === null || authoringSourceKey !== String(sourceGenerationRef.current)) return;
        setAgentSession({ ...target, scopeKey: accountScopeKey, definitionId: editableDefinitionId, sourceKey: authoringSourceKey });
    }, [accountScopeKey, authoringSourceKey, editableDefinitionId]);
    const openAgentAuthoring = useWorkflowAgentAuthoring();
    const detailsPaneAvailable = useDetailsPaneAvailable();
    const [hydrationFailure, setHydrationFailure] = React.useState<Readonly<{ error: unknown }> | null>(null);
    const hydrationRefreshRef = React.useRef<((checkAcceptedRevision?: boolean, conflictDiscarded?: boolean) => void) | null>(null);
    const isPhone = useDeviceType() === 'phone';
    const [view, setView] = React.useState<WorkflowEditorView>(definitionDraftSeed?.initialView ?? resolveDefaultWorkflowEditorView(isPhone));
    const [selection, setSelection] = React.useState<WorkflowEditorViewState>(EMPTY_WORKFLOW_EDITOR_VIEW_STATE);
    const reviewSeedDefinition = draftStore.get();
    const reviewInputSeed = React.useMemo(() => takeWorkflowReviewDirectory(reviewSeedDefinition,
        reviewedRunSeed?.inputs ?? definitionDraftSeed?.inputValues ?? {}), [definitionDraftSeed, reviewSeedDefinition, reviewedRunSeed]);
    const [inputValues, setInputValues] = React.useState<Readonly<Record<string, JsonValue | undefined>>>(reviewInputSeed.values);
    const [inputRawTextValues, setInputRawTextValues] = React.useState<Readonly<Record<string, string>>>({});
    const [inputSheetOpen, setInputSheetOpen] = React.useState(reviewedRunSeed?.planReview !== undefined);
    const [planEditingAccepted, setPlanEditingAccepted] = React.useState(false);
    const planReview = planEditingAccepted ? undefined : reviewedRunSeed?.planReview;
    const planOriginReadable = props.accountLifetime === undefined || accountLifetime?.isCurrent() === true;
    const planOriginFacts = useSessionSelector(
        planOriginReadable ? planReview?.originSessionId ?? '' : '',
        props.accountLifetime?.scope.serverId,
        useShallow((session) => ({
            ownedPlanOriginId: session && isSessionAccessOwner(session.access, session.accessLevel) ? session.id : null,
            summaryText: session?.metadata?.summary?.text ?? null,
        })),
    );
    const ownedPlanOriginId = planOriginFacts.ownedPlanOriginId;
    const planOriginName = planOriginFacts.summaryText ?? t('agentStart.reportToSession');
    const [reportBack, setReportBack] = React.useState(true);
    const [planPending, setPlanPending] = React.useState(false);
    const planPendingRef = React.useRef(false);
    const [savePending, setSavePending] = React.useState(false);
    const [cancelAutomationCheck, setCancelAutomationCheck] = React.useState<(() => void) | null>(null);
    // A failed create may already be committed. Save and a deliberate Copy are
    // distinct intents; each retries its original id and content until readback.
    const pendingDefinitionCreatesRef = React.useRef<{ save: PendingWorkflowDefinitionCreate | null; copy: PendingWorkflowDefinitionCreate | null }>({ save: null, copy: null });
    const [deletePending, setDeletePending] = React.useState(false);
    const deletePendingRef = React.useRef(false);
    const deleteAbortRef = React.useRef<AbortController | null>(null);
    React.useEffect(() => () => deleteAbortRef.current?.abort(), []);
    const [saveConflict, setSaveConflict] = React.useState<WorkflowSaveConflict | null>(null);
    const pendingDefinitionUpdateRef = React.useRef<Readonly<{ update: PendingWorkflowDefinitionUpdate; isCurrent: () => boolean }> | null>(null);
    /**
     * The description is Artifact metadata beside the name, outside the portable
     * definition: hydrated from the opened revision (or a reviewed copy's seed)
     * and written with the title on Save.
     */
    const [description, setDescription] = React.useState<string>(reviewedRunSeed?.description ?? definitionDraftSeed?.description ?? newSessionSeed?.description
        ?? (catalogSeed === undefined ? '' : tLoose(catalogSeed.descriptionKey)));
    const savedDescriptionRef = React.useRef<string>(description);
    /** When this editor last saved (for "Saved just now"); `null` after opening a revision. */
    const [savedAtMs, setSavedAtMs] = React.useState<number | null>(null);
    /** The last explicit Save's failure, stated in the save status until the next Save. */
    const [saveFailure, setSaveFailure] = React.useState<string | WorkflowTriggerSaveFailure | null | undefined>(undefined);
    // Every host-carried intent goes through the page's own command gate, so
    // it can never bypass the reason the page shows beside the visible action.
    const editorCommandsRef = React.useRef<WorkflowEditorCommands | null>(null);
    const runNowAnchorRef = React.useRef<View | null>(null);
    /** The header's save line: Run review opens below it where the header draws no Run now of its own. */
    const runNowPlacementRef = React.useRef<View | null>(null);
    const testRunAnchorRef = React.useRef<View | null>(null);
    // The contextual default comes from the canonical New Session resolver, and
    // only when it produces a genuinely valid choice (UX §2.3). A reviewed copy
    // keeps its predecessor's accepted target instead.
    const accountMemory = useWorkflowEditorAccountMemory(props.accountLifetime, { workspaceRefs: false });
    const recentMachinePaths = accountMemory.recentMachinePaths as
        | ReadonlyArray<Readonly<{ machineId?: string | null; path?: string | null }>>
        | undefined;
    const rememberedDefinitionId = initializedKey === initializationKey
        ? saved?.definitionId ?? sourceDefinitionId : sourceDefinitionId;
    const rememberedProject = rememberedDefinitionId === null ? null
        : accountMemory.workflowProjectTargetsByDefinitionId[rememberedDefinitionId] ?? null;
    const rememberAuthoringMemory = accountMemory.remember;
    const newSessionProject = newSessionSeed?.project ? toWorkflowTriggerProject(newSessionSeed.project) : null;
    const resolveStarterProject = (target: WorkflowStarterSessionTarget): WorkflowProjectTargetV1 | null => {
        if (activeAccountScope === null) return null;
        const workspace = resolveWorkspaceTargetForSession({ sessionId: target.sessionId, serverId: activeAccountScope.serverId });
        if (workspace === null || workspace.machineId !== target.machineId) return null;
        const project = { machineId: workspace.machineId, directory: workspace.rootPath };
        return isWorkflowProjectTarget(project) ? project : null;
    };
    const starterProject = definitionDraftSeed?.sessionTarget === undefined ? null : resolveStarterProject(definitionDraftSeed.sessionTarget);
    const [projectTarget, setProjectTargetState] = React.useState<WorkflowTriggerProjectV1 | null>(() => {
        const target = definitionDraftSeed?.project ?? rememberedProject ?? reviewedRunSeed?.project ?? newSessionProject ?? starterProject;
        return target && reviewInputSeed.directory !== undefined ? withWorkflowRunDirectory(target, reviewInputSeed.directory) : target;
    });
    const savedProjectTargetRef = React.useRef(projectTarget);
    const authoredProjectTargetRef = React.useRef(false);
    // A Machine Pool is a place for the next Run only: the Workflow keeps its own, which its schedules and triggers use.
    const [runPool, setRunPool] = React.useState<WorkflowPoolProject | null>(null);
    const setProjectTarget = React.useCallback((target: WorkflowTriggerProjectV1 | null) => {
        authoredProjectTargetRef.current = true;
        setRunPool(null);
        setProjectTargetState(target);
    }, []);
    const seededContextualTargetRef = React.useRef(definitionDraftSeed?.project !== undefined || reviewedRunSeed?.project !== undefined || newSessionProject !== null
        || definitionDraftSeed?.sessionTarget !== undefined || rememberedProject !== null);
    /** Whether this logical source has already been offered the place its saved triggers run at. */
    const offeredTriggerPlaceRef = React.useRef(false);
    /** Whether this logical source has already been offered the contextual Agent. */
    const seededContextualAgentRef = React.useRef(false);
    React.useEffect(() => {
        // A delayed Account projection may replace only the contextual seed,
        // never a Machine/path the person or a mounted Action already authored.
        if (definitionDraftSeed?.project !== undefined || rememberedProject === null || authoredProjectTargetRef.current) return;
        const target = reviewInputSeed.directory === undefined ? rememberedProject : withWorkflowRunDirectory(rememberedProject, reviewInputSeed.directory);
        savedProjectTargetRef.current = target;
        seededContextualTargetRef.current = true;
        setProjectTargetState(target);
    }, [definitionDraftSeed?.project, rememberedProject, reviewInputSeed.directory]);
    // Run as is one page-level, Run-scoped choice. A reviewed copy keeps the
    // runtime its predecessor actually accepted rather than silently reverting
    // to the protocol default. Which runtimes are offered is projected from the
    // canonical Execution Run capability owner for the exact selected machine,
    // never from a standing policy constant.
    const machineDetachedRunSupport = useWorkflowDetachedRunSupport(
        projectTarget?.machineId ?? null,
        activeAccountScope?.serverId ?? null,
    );
    // A place without a machine is a saved cloud computer: the Home sets it up with this Happier for the Run.
    const detachedRunSupport = projectTarget !== null && projectTarget.machineId === undefined
        ? 'supported' : machineDetachedRunSupport;
    const runAsTargets = React.useMemo(
        () => resolveWorkflowRunAsTargets({ detachedExecutionRun: detachedRunSupport }),
        [detachedRunSupport],
    );
    const initialExecutionTarget = definitionDraftSeed?.executionTarget ?? reviewedRunSeed?.executionTarget.kind ?? 'session';
    const [executionTarget, setExecutionTarget] = React.useState<WorkflowRunAsTargetKind>(initialExecutionTarget);
    const savedExecutionTargetRef = React.useRef(initialExecutionTarget);

    // Explicit Plan identities and an unsaved draft's first-save promotion keep
    // their existing handle; route-stable pending custody stays in runNow.
    const pendingRunIdRef = React.useRef<string | null>(null);
    const pendingRunId = runNow.pendingRunId ?? pendingRunIdRef.current;
    /** The draft exactly as loaded at `saved.revision`, for edited-since-save detection. */
    const savedDraftRef = React.useRef<WorkflowEditorDraft | null>(null);
    /** Whether this source already consumed its one-shot "open in import" request. */
    const importRequestedRef = React.useRef(false);
    /** Which saved-row entry intent this source already pressed. */
    const consumedEntryIntentKeyRef = React.useRef<string | null>(null);

    /**
     * One logical source initializes exactly once.
     *
     * Route hosts rebuild `source` on every render, so an effect keyed on it
     * re-created the draft continuously: every keystroke was followed by a fresh
     * draft id, which discarded the prompt text and caret and made an untouched
     * editor read as dirty against a baseline it no longer matched. The key
     * below is semantic, and re-initialization happens during render so the
     * next paint already shows the new source — Account-private Artifact content
     * is retired before another Account's same opaque id can resolve.
     */
    if (firstSavePromotion && initializedKey !== initializationKey) {
        setInitializedKey(initializationKey);
        setSavedRouteId(null);
    }
    if (initializedKey !== initializationKey && !firstSavePromotion) {
        // A withdrawn private seed has no bytes to re-adopt; it must not fall
        // back to an empty draft that looks like the reviewed copy opened fine.
        const withdrawn = privateSeedWithdrawn;
        const nextReviewedRunSeed = reviewedRunSeed;
        const next = sourceKind === 'saved' || withdrawn
            ? null
            : createDraftForSource(nextReviewedRunSeed);
        // Everything source-local is reset in this one place, and the generation
        // it stamps is what a slower publication is checked against. Collected
        // Run inputs, an open input sheet, a pending Run id, a save in flight or
        // the page-level Run as choice left behind are how a source-A save or
        // import used to land in source B's editor.
        sourceGenerationRef.current += 1;
        setInitializedKey(initializationKey);
        setCreatedDefinition(null);
        setCreateOwner(initialCreateOwner);
        pendingRetargetRef.current = withdrawn ? null : triggerSeed?.retarget ?? null;
        setRetargetFailed(false);
        stageDraftDuringRender(next);
        initialDraftBaselineRef.current = next;
        savedDraftRef.current = null;
        setSaved(null);
        checkedStoreCopyOpenRef.current = null;
        setStoreCopyUpdate(null);
        setStoreCopyUpdatePending(false);
        setStoreCopyComparison(null);
        setTestDraft(false);
        setTestStep(null);
        setTestRun(null);
        setDefinitionAccess(null);
        setSaveConflict(null);
        setSavedAtMs(null);
        setSavedByAgent(false);
        setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS);
        observedAgentRevisionRef.current = null;
        setSaveFailure(undefined);
        const nextDescription = withdrawn ? '' : nextReviewedRunSeed?.description ?? definitionDraftSeed?.description ?? newSessionSeed?.description
            ?? (catalogSeed === undefined ? '' : tLoose(catalogSeed.descriptionKey));
        setDescription(nextDescription);
        savedDescriptionRef.current = nextDescription;
        setSavePending(false);
        setCancelAutomationCheck(null);
        pendingDefinitionCreatesRef.current = { save: null, copy: null };
        setCreateOwner(undefined);
        setDeletePending(false);
        deleteAbortRef.current?.abort();
        deleteAbortRef.current = null;
        deletePendingRef.current = false;
        setSavedRouteId(null);
        setHydrationFailure(null);
        setSelection(EMPTY_WORKFLOW_EDITOR_VIEW_STATE);
        setView(withdrawn ? 'steps' : definitionDraftSeed?.initialView ?? 'steps');
        const nextReviewInputSeed = takeWorkflowReviewDirectory(next, withdrawn ? {} : nextReviewedRunSeed?.inputs ?? definitionDraftSeed?.inputValues ?? {});
        setInputValues(nextReviewInputSeed.values);
        setInputRawTextValues({});
        setInputSheetOpen(!withdrawn && nextReviewedRunSeed?.planReview !== undefined);
        setPlanEditingAccepted(false);
        setReportBack(true);
        setPlanPending(false);
        planPendingRef.current = false;
        const nextExecutionTarget = withdrawn ? 'session' : definitionDraftSeed?.executionTarget ?? nextReviewedRunSeed?.executionTarget.kind ?? 'session';
        setExecutionTarget(nextExecutionTarget);
        savedExecutionTargetRef.current = nextExecutionTarget;
        setHandledRecoveryKey(null);
        deviceDraftBasisRef.current = null;
        setWarnPrivateRecovery(false);
        setTriggerRecoveryFailed(false);
        pendingRunIdRef.current = null;
        importRequestedRef.current = false;
        consumedEntryIntentKeyRef.current = null;
        setContentScopeKey(sourceKind === 'saved' ? null : accountScopeKey);
        // A different logical source is a different pristine draft, so the
        // contextual Agent is offered to it again rather than being consumed
        // for the whole mount.
        seededContextualAgentRef.current = false;
        offeredTriggerPlaceRef.current = false;
        const seededProjectTarget = withdrawn ? null : definitionDraftSeed?.project ?? rememberedProject ?? nextReviewedRunSeed?.project ?? newSessionProject ?? starterProject;
        const nextProjectTarget = seededProjectTarget && nextReviewInputSeed.directory !== undefined
            ? withWorkflowRunDirectory(seededProjectTarget, nextReviewInputSeed.directory) : seededProjectTarget;
        setProjectTargetState(nextProjectTarget);
        savedProjectTargetRef.current = nextProjectTarget;
        authoredProjectTargetRef.current = false;
        seededContextualTargetRef.current = nextProjectTarget !== null || (!withdrawn
            && (definitionDraftSeed?.sessionTarget !== undefined || definitionDraftSeed?.project === null));
    }

    /**
     * Whether the source this work started under is still the one on screen.
     *
     * The Account lifetime answers "is this still the same Account"; it cannot
     * answer "is this still the same workflow", which is the question a save, an
     * import or a Run admission that outlives a navigation actually needs.
     */
    const captureSourceGeneration = React.useCallback(() => {
        const generation = sourceGenerationRef.current;
        return () => mountedRef.current && sourceGenerationRef.current === generation;
    }, [mountedRef]);

    const retryHydration = React.useCallback(() => {
        setHydrationFailure(null);
        hydrationRefreshRef.current?.();
    }, []);

    const machineName = React.useMemo(() => {
        const machineId = projectTarget?.machineId ?? null;
        if (machineId === null) return null;
        const machine = machines.find((candidate) => candidate.id === machineId);
        return machine === undefined ? machineId : getMachineDisplayName(machine);
    }, [machines, projectTarget?.machineId]);
    // Folders read home-relative wherever this editor says where it runs (07 copy rules).
    const machineHomeDir = machines.find((candidate) => candidate.id === projectTarget?.machineId)?.metadata?.homeDir ?? null;
    const defaultConversation = useWorkflowEditorSelector(draftStore, readDefaultConversation);
    const shownTarget = React.useMemo(() => readWorkflowAuthoringTarget(projectTarget, defaultConversation), [defaultConversation, projectTarget]);
    const { summary: whereSummary } = useWorkflowPlace({ target: shownTarget, machineName, machineHomeDir });
    // Trigger edits are part of the draft (04 §5.4): written after the definition on Save.
    const catalogEventSeed = catalogExample?.eventSeed;
    const initialIncomplete = React.useMemo(() => {
        if (definitionDraftSeed?.incompleteTriggers !== undefined) return definitionDraftSeed.incompleteTriggers;
        return createWorkflowTriggerIncompleteSeed(definitionDraftSeed
            ?? (catalogEventSeed === undefined ? undefined : { eventSeed: catalogEventSeed }));
    }, [authoringSourceKey, catalogEventSeed, definitionDraftSeed?.eventSeed, definitionDraftSeed?.eventEditSeed, definitionDraftSeed?.nativeEvent, definitionDraftSeed?.deploymentEvent,
        definitionDraftSeed?.deploymentEnvironmentName, definitionDraftSeed?.incompleteTriggers]);
    const triggers = useWorkflowTriggerEditing({ definitionId: editableDefinitionId, sourceKey: authoringSourceKey, projectTarget,
        ...(definitionDraftSeed?.lifetimeSession === undefined ? {} : { lifetimeSession: definitionDraftSeed.lifetimeSession }),
        ...(definitionDraftSeed?.startContext?.session === undefined ? {} : { sessionIntake: definitionDraftSeed.startContext.session }),
        accountLifetime, initialIncomplete, initialIncompleteEdited: definitionDraftSeed?.draft !== undefined, scheduleEnvironment: definitionDraftSeed?.scheduleEnvironment,
        shareDeployTrigger: definitionDraftSeed?.shareDeployTrigger });
    React.useEffect(() => {
        if (seededContextualTargetRef.current) return;
        // A saved Workflow already runs somewhere when its triggers say so; that place comes before a guess.
        if (triggers.status === 'loading') return;
        // Triggers first saved from this page follow its Where; they never set it.
        const triggerPlace = offeredTriggerPlaceRef.current ? null : triggers.set?.project;
        offeredTriggerPlaceRef.current = true;
        // A Pool is only its triggers' own place; the Workflow itself runs on one computer.
        const contextual = (triggerPlace && !isWorkflowPoolProject(triggerPlace) ? triggerPlace : null) ?? resolveContextualWorkflowProjectTarget({
            machines,
            scope: accountLifetime?.isCurrent() ? activeAccountScope : null,
            recentMachinePaths: recentMachinePaths ?? [],
        });
        // Nothing valid yet is not a reason to fabricate one; the control stays
        // visibly unresolved and Run now states that as its blocking reason.
        if (contextual === null) return;
        seededContextualTargetRef.current = true;
        const target = reviewInputSeed.directory === undefined ? contextual : withWorkflowRunDirectory(contextual, reviewInputSeed.directory);
        savedProjectTargetRef.current = target;
        setProjectTargetState((current) => current ?? target);
    }, [accountLifetime, activeAccountScope, initializationKey, machines, recentMachinePaths, reviewInputSeed.directory, triggers.set, triggers.status]);
    const approvals = useWorkflowApprovalStarts({ triggers, workflow: useWorkflowEditorSelector(draftStore, readWorkflowApprovalProfileId),
        machineId: projectTarget?.machineId ?? null, scope: accountLifetime?.scope });
    const eventValueContext = React.useMemo(() => ({ triggerEvents: triggers.triggerEvents, triggerNeedsSetup: triggers.valuesNeedSetup }),
        [triggers.triggerEvents, triggers.valuesNeedSetup]);
    const triggerInputs = useWorkflowEditorSelector(draftStore, readTriggerInputs);
    React.useEffect(() => {
        if (privateSeedWithdrawn || saved !== null) return;
        if (definitionDraftSeed?.triggers !== undefined) {
            triggers.restoreSnapshot(definitionDraftSeed.triggers);
            // Beside a draft they are the person's own edits, carried over from the page before.
            if (definitionDraftSeed.draft === undefined) triggers.startWith(triggers.readDraft());
            return;
        }
        if (newSessionSeed !== null && newSessionSeed.triggers.length > 0) {
            triggers.setDraft({
                ...EMPTY_WORKFLOW_TRIGGER_DRAFT,
                adds: newSessionSeed.triggers.map(({ clientId, definition }) => ({ clientId, trigger: definition })),
            });
            return;
        }
        const trigger = definitionDraftSeed?.trigger ?? catalogExample?.trigger;
        if (trigger === undefined) return;
        triggers.startWith(editWorkflowTriggerDraft(EMPTY_WORKFLOW_TRIGGER_DRAFT, { kind: 'add', clientId: randomUUID(), trigger,
            ...(definitionDraftSeed?.payloadSchema === undefined ? {} : { payloadSchema: definitionDraftSeed.payloadSchema }) }));
    }, [initializationKey, definitionDraftSeed?.trigger, definitionDraftSeed?.payloadSchema, definitionDraftSeed?.triggers,
        definitionDraftSeed?.draft, catalogExample?.trigger, newSessionSeed, privateSeedWithdrawn, saved?.definitionId, triggers.setDraft,
        triggers.startWith, triggers.readDraft, triggers.restoreSnapshot]);
    {
        const current = draftStore.get();
        snapshotRef.current = current === null ? null : { draft: current, description, projectTarget, executionTarget,
            triggers: triggers.captureSnapshot(), incompleteTriggers: triggers.incomplete };
    }
    const recoveryPending = deviceDraft.recovered !== null && handledRecoveryKey !== deviceDraft.key;
    const applyDeviceRecovery = useEventCallback(() => {
        const recovered = deviceDraft.recovered;
        if (!recoveryPending || recovered === null || initializedKey !== initializationKey
            || contentScopeKey !== accountScopeKey || !accessResolved) return;
        if (sourceKind === 'saved' && saved === null) return;
        if (recovered.triggerBaseRevision !== undefined && triggers.status === 'loading') return;

        setHandledRecoveryKey(deviceDraft.key);
        const snapshot = recovered.snapshot;
        const baseline = savedDraftRef.current;
        const revision = saved?.revision ?? null;
        const triggerSetChanged = recovered.triggerBaseRevision !== undefined
            && recovered.triggerBaseRevision !== (triggers.set?.revision ?? null);
        let triggerRestoreFailed = false;
        if (recovered.triggerBaseRevision !== undefined) {
            try {
                if (triggers.status !== 'ready') throw new WorkflowTriggerSnapshotRestoreError();
                triggers.restoreSnapshot(snapshot.triggers);
            } catch {
                triggerRestoreFailed = true;
                setTriggerRecoveryFailed(true);
            }
        }
        if (triggerSetChanged || !pluginJsonValuesEqual(recovered.baseRevision, revision) || triggerRestoreFailed) {
            setSaveConflict({ currentDraft: baseline, currentDescription: savedDescriptionRef.current, currentRevision: revision });
        }
        deviceDraftBasisRef.current = { key: deviceDraft.key, draft: recovered };
        setWarnPrivateRecovery(recovered.omittedPrivateValues);
        if (canEditDefinition) {
            setDraft(snapshot.draft);
            setDescription(snapshot.description);
        }
        setProjectTarget(snapshot.projectTarget);
        setExecutionTarget(snapshot.executionTarget);
        if (!triggerRestoreFailed) triggers.updateIncomplete(() => snapshot.incompleteTriggers);
    });
    React.useLayoutEffect(() => { applyDeviceRecovery(); }, [
        accessResolved, accountScopeKey, applyDeviceRecovery, contentScopeKey, initializationKey,
        initializedKey, recoveryPending, saved, triggers.status,
    ]);

    const persistSnapshot = useEventCallback((snapshot: WorkflowEditorSnapshot, triggersChanged = false,
        acceptedRevision?: NonNullable<WorkflowDeviceDraft['baseRevision']>, acceptedTriggerRevision?: number | null) => {
        // Callers update the trigger draft first; onUseExample must preserve this ordering.
        const current = deviceDraftBasisRef.current;
        const basis = current?.key === deviceDraft.key ? current.draft : undefined;
        const triggersEdited = triggers.isEdited(snapshot.incompleteTriggers);
        const triggerDirty = triggersChanged || triggersEdited || isWorkflowTriggerDraftDirty(triggers.readDraft())
            || snapshot.incompleteTriggers.pending.length > 0 || Object.keys(snapshot.incompleteTriggers.edits).length > 0;
        // Recovery follows unsaved intent. Returning to the accepted baseline
        // must retire the old revision before a later saved update can advance it.
        if (!definitionHasChanges(snapshot.draft)
            && snapshot.description === savedDescriptionRef.current
            && pluginJsonValuesEqual(snapshot.projectTarget, savedProjectTargetRef.current)
            && snapshot.executionTarget === savedExecutionTargetRef.current
            && !triggersEdited) {
            void clearDeviceDraft();
            return;
        }
        const triggerBaseRevision = acceptedTriggerRevision !== undefined ? acceptedTriggerRevision
            : basis?.triggerBaseRevision === undefined && triggerDirty
                ? triggers.set?.revision ?? null : basis?.triggerBaseRevision;
        const next = {
            baseRevision: acceptedRevision ?? (basis === undefined ? saved?.revision ?? null : basis.baseRevision),
            ...(triggerBaseRevision === undefined ? {} : { triggerBaseRevision }),
            snapshot,
        };
        deviceDraftBasisRef.current = { key: deviceDraft.key, draft: next };
        persistDeviceDraft(next);
    });
    // Each trigger a Save writes is this editor's own: a later one that fails leaves only the rest unsaved.
    React.useLayoutEffect(() => {
        if (triggers.acceptedRevision === undefined || snapshotRef.current === null) return;
        persistSnapshot(snapshotRef.current, false, undefined, triggers.acceptedRevision);
    }, [persistSnapshot, triggers.acceptedRevision]);
    // Import opens a fresh review document with a new draft id; it is an
    // initialization boundary, not a change to the prior document's history.
    const history = useWorkflowEditorHistory<WorkflowEditorSnapshot>(`${sourceGenerationRef.current}\u0000${draftId ?? ''}`, (snapshot) => {
        // Restore the semantic trigger intent before changing any other field:
        // inaccessible private trigger configuration cannot be fabricated.
        triggers.restoreSnapshot(snapshot.triggers);
        triggers.updateIncomplete(() => snapshot.incompleteTriggers);
        snapshotRef.current = snapshot;
        setDraft(snapshot.draft);
        setDescription(snapshot.description);
        setProjectTarget(snapshot.projectTarget);
        setExecutionTarget(snapshot.executionTarget);
        setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS);
        setSavedByAgent(false);
        persistSnapshot(snapshot);
    });
    const changeSnapshot = (patch: Partial<WorkflowEditorSnapshot>, label: string, committed = true, resultSelected = false) => {
        const before = snapshotRef.current;
        if (before === null) return false;
        const after = { ...before, ...patch };
        // The person chose where it works, so the definition no longer starts without a folder.
        if (canEditDefinition && patch.projectTarget && endsWorkflowWithoutFolder(patch.projectTarget)
            && startsWorkflowWithoutFolder(after.draft.defaults.conversation)) {
            after.draft = setWorkflowDefaultField(after.draft, 'conversation', { kind: 'fresh' });
        }
        if (!resultSelected) after.draft = followLastWorkflowStep(before.draft, after.draft);
        if (!history.record(before, after, label, committed)) return false;
        snapshotRef.current = after;
        if (after.draft !== before.draft) setDraft(after.draft);
        persistSnapshot(after, after.triggers !== before.triggers && !pluginJsonValuesEqual(after.triggers, before.triggers));
        setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS);
        setSavedByAgent(false);
        return true;
    };
    const presentDraftCommand = React.useCallback(async (
        actionId: typeof WORKFLOW_AUTHORING_ACTION_ID['draftUndo' | 'draftRedo' | 'draftDiscard'],
        title: string,
    ): Promise<void> => {
        const draftId = snapshotRef.current?.draft.draftId;
        if (!accountLifetime?.isCurrent() || draftId === undefined) return;
        const sourceIsCurrent = captureSourceGeneration();
        const isCurrent = () => accountLifetime.isCurrent() && sourceIsCurrent();
        try {
            const outcome = await callWorkflowAction({ actionId, accountLifetime, input: { scope: accountLifetime.scope, draftId },
                parseResult: parseMountedWorkflowDraftMutation });
            if (!isCurrent() || !('status' in outcome) || outcome.status === 'applied' || outcome.status === 'unchanged') return;
            const reason = outcome.status === 'refused' ? outcome.reason : 'workflow_draft_unavailable';
            if (reason === 'cancelled') return;
            void Modal.alert(title, reason === WorkflowTriggerSnapshotRestoreError.code ? t('workflows.editor.historyRestoreRequiresSetup')
                : formatWorkflowProblemMessage(new WorkflowActionError({ message: reason, rawCode: reason })));
        } catch (error) {
            if (isCurrent()) void Modal.alert(title, formatWorkflowProblemMessage(error));
        }
    }, [accountLifetime, captureSourceGeneration]);
    const historyControls = React.useMemo((): typeof history.controls => {
        const controls = history.controls;
        return {
            get undoLabel() { return controls.undoLabel; },
            get redoLabel() { return controls.redoLabel; },
            ...(controls.subscribe === undefined ? {} : { subscribe: controls.subscribe }),
            undo: () => presentDraftCommand(WORKFLOW_AUTHORING_ACTION_ID.draftUndo, t('workflows.editor.undo')),
            redo: () => presentDraftCommand(WORKFLOW_AUTHORING_ACTION_ID.draftRedo, t('workflows.editor.redo')),
        };
    }, [history.controls, presentDraftCommand]);

    // The controlled editor resolves no catalog of its own, so the Agent options
    // and every step prompt's reference scope come from this one host adapter —
    // the same one the Automation wrappers consume.
    const authoringHost = useWorkflowAuthoringHost({
        projectTarget,
        serverId: activeAccountScope?.serverId ?? null,
    });

    /**
     * A pristine neutral draft adopts the contextual Agent, once.
     *
     * UX §2.3/J1: a new workflow starts from the same Agent New Session would
     * start from — but only when that resolver produces a genuinely available
     * choice for this exact Machine, which is why this waits for the host
     * adapter's projected default instead of picking the bundled fallback.
     *
     * Only a blank `new` source may adopt context, and only while the draft is
     * still byte-identical to the one this editor started from. Authored seeds
     * (including captures, copies and catalog templates) and imported documents
     * preserve their defaults, including an omitted Agent.
     * Because this is initialization rather than an edit, the pristine baseline
     * moves with it and the editor does not report itself dirty.
     */
    const contextualAgentTarget = authoringHost.authoringFacts.contextualDefaultAgentTarget ?? null;
    const isBlankNewDraftSource = props.source.kind === 'new'
        && props.source.reviewedRunSeedId === undefined
        && props.source.definitionDraftSeedId === undefined
        && props.source.newSessionDraftSeedId === undefined
        && props.source.triggerWorkflowSeedId === undefined
        && props.source.exampleKey === undefined
        && props.source.builtinId === undefined
        && props.source.requestImport !== true;
    const draftIsPristine = useWorkflowEditorSelector(draftStore, (value) => value !== null && value === initialDraftBaselineRef.current);
    React.useEffect(() => {
        if (seededContextualAgentRef.current) return;
        if (!isBlankNewDraftSource) return;
        const draft = draftStore.get();
        if (contextualAgentTarget === null || draft === null || !draftIsPristine) return;
        if (draft !== initialDraftBaselineRef.current) return;
        if (readWorkflowEngineChoiceV1(draft.defaults) !== undefined || draft.defaults.agentTarget) return;
        seededContextualAgentRef.current = true;
        const seeded = setWorkflowDefaultField(draft, 'agentTarget', contextualAgentTarget);
        initialDraftBaselineRef.current = seeded;
        setDraft(seeded);
    }, [contextualAgentTarget, draftIsPristine, draftStore, isBlankNewDraftSource]);

    const reviewIsTestRun = runNow.retainedRequest === null ? testDraft : runNow.retainedRequest.editorTestRun === true;
    const startRun = React.useCallback(async (
        inputs: Readonly<Record<string, JsonValue>> | undefined,
        roleOverrides?: WorkflowRunComposerModalProps['roleOverrides'],
        visibleTeamId?: string,
        directory?: string,
    ): Promise<void> => {
        const draft = draftStore.get();
        if (planPendingRef.current || draft === null) return;
        const retained = runNow.retainedRequest;
        const testingDraft = reviewIsTestRun || (retained === null
            ? testStep !== null : retained.input.source.kind === 'inline' && retained.input.source.testStep !== undefined);
        const ownRunTarget = retained === null && projectTarget && directory !== undefined ? withWorkflowRunDirectory(projectTarget, directory) : projectTarget;
        const runProjectTarget = runPool ?? ownRunTarget;
        if (retained === null && (runProjectTarget === null || runProjectTarget.directory.trim().length === 0)) return;
        if (retained === null && runPool === null && ownRunTarget !== projectTarget) setProjectTarget(ownRunTarget);
        const validation = validateWorkflowEditorDraft(draft);
        // Authoring edits and runtime availability describe the next start. Recovery
        // belongs to the controller's already-reviewed snapshot, including Plan comparison.
        const normalizedDefinition = retained?.input.source.kind === 'inline'
            ? WorkflowDefinitionV1Schema.parse(retained.input.source.definition) : validation.normalizedDefinition;
        if (retained === null && (!validation.valid || normalizedDefinition === undefined)) return;
        // An unavailable runtime is refused rather than downgraded: quietly
        // running effectful work under different execution semantics is exactly
        // what the page-level choice exists to prevent.
        const admittedTarget = retained !== null ? retained.input.executionTarget ?? { kind: 'session' as const } : resolveAdmittedWorkflowExecutionTarget({
            selected: executionTarget,
            targets: runAsTargets,
        });
        if (admittedTarget === null) return;
        const source = retained?.input.source ?? (normalizedDefinition === undefined ? null : {
            kind: 'inline' as const,
            ...(saved?.definitionId ? { sourceArtifactId: saved.definitionId } : {}),
            // Test step uses this device’s mock outputs and runs privately.
            ...(visibleTeamId === undefined || testStep !== null ? {} : { visibleTeamId }),
            definition: toRunDefinition(normalizedDefinition),
            ...(testStep === null ? {} : { testStep: { fromOccurrencePath: testStep.fromOccurrencePath,
                ...(testStep.seed === undefined ? {} : { seed: testStep.seed }),
                ...(testStep.mockOutputs.length === 0 ? {} : { mockOutputs: [...testStep.mockOutputs] }) } }),
        });
        if (source === null) return;
        const runId = pendingRunId ?? (!testingDraft && planReview && reviewedRunSeed
            ? planReview.runId ?? deriveWorkflowPlanRunId(reviewedRunSeed.sourceRunId, planReview.invocationId) : randomUUID());
        pendingRunIdRef.current = runId;
        const sourceGenerationIsCurrent = captureSourceGeneration();
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        const sourceIsCurrent = () => lifetime.isCurrent() && sourceGenerationIsCurrent();
        // One prompt is a workflow and Run now needs no name (UX §2.2 J1). The
        // admitted title is `min(1)` at its Protocol owner, so an unnamed draft
        // admits with no metadata rather than an empty title the schema refuses.
        const title = draft.name.trim();
        const captureProvenance = draft.captureProvenance;
        // The review's text travels with the request, so the review keeps reading it while the start settles.
        const reviewedDescription = (snapshotRef.current?.description ?? '').trim();
        const start = () => runNow.runNow({
            runId,
            ...(retained !== null ? {
                ...retained.input,
                ...(retained.project === undefined ? {} : { project: retained.project }),
            } : {
                ...(title.length === 0 ? {} : { metadata: { title,
                    ...(reviewedDescription.length === 0 ? {} : { description: reviewedDescription }),
                    ...(captureProvenance === undefined ? {} : { captureProvenance }),
                } }),
                executionTarget: admittedTarget,
                source,
                ...(inputs === undefined ? {} : { inputs }),
                ...(roleOverrides === undefined ? {} : { roleOverrides: [...roleOverrides] }),
                ...(runProjectTarget === null ? {} : { project: runProjectTarget }),
                ...(testDraft ? { editorTestRun: true as const } : {}),
                ...(ownedPlanOriginId && reportBack && !testDraft ? { onComplete: { kind: 'originating_session' as const } } : {}),
            }),
            ...(ownedPlanOriginId ? { originSessionId: ownedPlanOriginId } : {}),
            isInvocationCurrent: sourceIsCurrent,
            // The composer stays open with the refusal's reason (04 §4.8).
            refusal: 'inline',
        });
        let admitted: Awaited<ReturnType<typeof runNow.runNow>>;
        try {
            if (!testingDraft && planReview && reviewedRunSeed && normalizedDefinition !== undefined) {
                planPendingRef.current = true;
                setPlanPending(true);
                // The draft may stay open after Cancel. Re-read the canonical live
                // access fact before admission instead of trusting its old seed.
                const source = await workflowRunDetailActions.getRun(reviewedRunSeed.sourceRunId);
                if (!sourceIsCurrent()) return;
                if (!source.callerAccess.canEdit) throw new WorkflowActionError({ message: 'run_access_denied', rawCode: 'run_access_denied' });
                if (planReview.completeReview) {
                    // Cancel deliberately retains an editable draft. A changed
                    // authored source is Edit first, not the original Plan Run:
                    // resolve that human decision before any effectful admission.
                    if (!matchesWorkflowAcceptedDefinitionV1(normalizedDefinition, readWorkflowPlanResult(planReview.value)?.proposal)) {
                        const accepted = await Modal.confirm(t('workflows.review.editPlan'), t('workflows.review.editedPlanBody'), {
                            confirmText: t('workflows.review.editPlan'), cancelText: t('common.cancel'),
                        });
                        if (!accepted || !sourceIsCurrent()) return;
                        await workflowRunDetailActions.completeReview({ runId: reviewedRunSeed.sourceRunId,
                            invocation: { recordId: planReview.invocationId }, expectedContentRevision: planReview.expectedContentRevision,
                            mode: 'use_result', value: planReview.value, followUp: { kind: 'editing' } });
                        if (!sourceIsCurrent()) return;
                        setPlanEditingAccepted(true);
                        pendingRunIdRef.current = null;
                        setInputSheetOpen(false);
                        return;
                    }
                    const result = await startWorkflowPlanReview({ runId: reviewedRunSeed.sourceRunId,
                        planRunId: runId,
                        invocationId: planReview.invocationId, expectedContentRevision: planReview.expectedContentRevision,
                        value: planReview.value }, { start, completeReview: (request) => {
                            if (!sourceIsCurrent()) throw new Error(t('errors.operationFailed'));
                            return workflowRunDetailActions.completeReview(request);
                        } });
                    admitted = result?.started ?? null;
                } else admitted = await start();
            } else admitted = await start();
        } catch (cause) {
            if (sourceIsCurrent()) Modal.alert(t('common.error'), formatWorkflowProblemMessage(cause));
            return;
        } finally {
            if (sourceIsCurrent()) {
                planPendingRef.current = false;
                setPlanPending(false);
            }
        }
        // `null` means nothing was admitted by this call, so the caller-allocated
        // id stays pending and a retry reuses it rather than starting a second Run.
        if (admitted === null) return;
        // The Run really was admitted, so it is never discarded; but if this
        // editor has since moved to another workflow, taking over that page with
        // the previous source's navigation is not this call's decision.
        if (!sourceIsCurrent()) return;
        pendingRunIdRef.current = null;
        setInputSheetOpen(false);
        if (testStep !== null) setTestStep(null);
        if (testDraft) setTestDraft(false);
        if (testingDraft && normalizedDefinition !== undefined) {
            const admittedTestStep = source.kind === 'inline' ? source.testStep : undefined;
            setTestRun({
                runId: admitted.run.id,
                definition: normalizedDefinition,
                stepSource: admittedTestStep === undefined ? undefined : {
                    fromOccurrencePath: admittedTestStep.fromOccurrencePath,
                    ...(admittedTestStep.seed === undefined ? {} : { seed: admittedTestStep.seed }),
                },
            });
            return;
        }
        // The retained editor gives focus back to the field the person left from when shown again.
        const focusReturn = runFocusReturnRef.current;
        runFocusReturnRef.current = null;
        const openRun = () => router.pushRetainingCurrent(createWorkflowRunRoute(admitted.run.id, lifetime.scope.serverId) as never);
        if (focusReturn) focusReturn.navigate(openRun);
        else openRun();
    }, [accountLifetime, captureSourceGeneration, draftStore, executionTarget, pendingRunId, projectTarget, router, runAsTargets, runNow, runPool, planReview, reviewedRunSeed, ownedPlanOriginId, reportBack, reviewIsTestRun, saved?.definitionId, setProjectTarget, testDraft, testStep]);

    const [runWaitsForStart, setRunWaitsForStart] = React.useState(false);
    const runOpenedByLinkRef = React.useRef(false);
    const openDraftRunReview = React.useCallback((testingDraft: boolean) => {
        if (draftStore.get() === null || runNow.isPending(pendingRunId ?? '')) return;
        // Remember the field focused before the review takes focus; Start's navigation carries it.
        runFocusReturnRef.current?.cancel();
        runFocusReturnRef.current = navigateWithFocusReturn.capture();
        if (runNow.hasUnsettledAdmission(pendingRunId ?? '')) {
            setInputSheetOpen(true);
            return;
        }
        // Why an earlier start ended after its review had closed doesn't hold up this one.
        runNow.clearRefusal();
        // The composer starts by itself when a press on Run now leaves nothing to fill in or choose.
        if (!authoredProjectTargetRef.current && projectTarget !== null && reviewInputSeed.directory !== undefined) {
            setProjectTarget(withWorkflowRunDirectory(projectTarget, reviewInputSeed.directory));
        }
        setTestDraft(testingDraft);
        setTestStep(null);
        // Without edit access only the sheet can change where it runs.
        setRunWaitsForStart(testingDraft || runOpenedByLinkRef.current || !canEditDefinition);
        setInputSheetOpen(true);
    }, [canEditDefinition, draftStore, navigateWithFocusReturn, pendingRunId, projectTarget, reviewInputSeed.directory, runNow, setProjectTarget]);

    const handleRunNow = React.useCallback(() => openDraftRunReview(false), [openDraftRunReview]);
    const handleTestRun = React.useCallback(() => openDraftRunReview(true), [openDraftRunReview]);

    // Test step (Plan D `OD-D1`): the same reviewed start as Run now, for the draft from one occurrence, with this
    // device's pins as that request's mock outputs.
    const handleTestStep = React.useCallback((request: WorkflowTestStepRequest) => {
        if (draftStore.get() === null || runNow.isPending(pendingRunId ?? '')) return;
        if (runNow.hasUnsettledAdmission(pendingRunId ?? '')) {
            setInputSheetOpen(true);
            return;
        }
        setTestDraft(false);
        setTestStep(request);
        setRunWaitsForStart(true);
        setInputSheetOpen(true);
    }, [draftStore, pendingRunId, runNow]);

    const { clearRefusal } = runNow;
    // While a start is unsettled, the review is the request it already sent: Start re-sends that
    // request (its graph, inputs and Where), never the draft as it is now.
    const runRetained = runNow.retainedRequest;
    const retainedDefinition = React.useMemo(() => {
        const source = runRetained?.input.source;
        if (source?.kind === 'saved') return runRetained?.reviewedDefinition ?? null;
        if (source?.kind !== 'inline') return null;
        const parsed = WorkflowDefinitionV1Schema.safeParse(source.definition);
        return parsed.success ? parsed.data : null;
    }, [runRetained]);
    const retainedMachine = runRetained?.project ? machines.find((candidate) => candidate.id === runRetained.project?.machineId) : undefined;
    const whereMachineName = runRetained?.project ? retainedMachine ? getMachineDisplayName(retainedMachine) : runRetained.project.machineId : machineName;
    const whereHomeDir = runRetained?.project ? retainedMachine?.metadata?.homeDir ?? null : machineHomeDir;
    const reportShown = runRetained !== null ? runRetained.input.onComplete?.kind === 'originating_session' : reportBack;
    const dismissInputSheet = React.useCallback(() => {
        if (planPendingRef.current) return;
        runFocusReturnRef.current?.cancel();
        runFocusReturnRef.current = null;
        clearRefusal();
        setInputSheetOpen(false);
    }, [clearRefusal]);

    // Draft updates are immutable. The exact accepted snapshot is clean even
    // when an optional editor field is explicitly undefined (not strict JSON).
    const dirtyEvalCacheRef = React.useRef<Readonly<{
        candidate: WorkflowEditorDraft;
        baseline: WorkflowEditorDraft;
        dirty: boolean;
    }> | null>(null);
    const definitionHasChangesAgainst = (candidate: WorkflowEditorDraft | null, baseline: WorkflowEditorDraft | null): boolean => {
        if (candidate === null) return false;
        if (baseline === null) return true;
        if (candidate === baseline) return false;
        const cached = dirtyEvalCacheRef.current;
        if (cached !== null && cached.candidate === candidate && cached.baseline === baseline) return cached.dirty;
        if (candidate.draftId !== baseline.draftId
            || candidate.name !== baseline.name
            || candidate.blocks.length !== baseline.blocks.length
            || candidate.inputs.length !== baseline.inputs.length
            || (candidate.captureProvenance !== undefined) !== (baseline.captureProvenance !== undefined)
            || (candidate.roles !== undefined) !== (baseline.roles !== undefined)
            || (candidate.finalOutput !== undefined) !== (baseline.finalOutput !== undefined)) {
            dirtyEvalCacheRef.current = { candidate, baseline, dirty: true };
            return true;
        }
        let fastMatch = sameOwnPropsExcept(candidate, baseline, 'blocks');
        for (let i = 0; i < candidate.blocks.length; i += 1) {
            const candBlock = candidate.blocks[i]!;
            const baseBlock = baseline.blocks[i]!;
            if (candBlock === baseBlock) continue;
            if (candBlock.kind !== baseBlock.kind || candBlock.id !== baseBlock.id || candBlock.name !== baseBlock.name) {
                dirtyEvalCacheRef.current = { candidate, baseline, dirty: true };
                return true;
            }
            if (candBlock.kind === 'step' && baseBlock.kind === 'step'
                && candBlock.document.text !== baseBlock.document.text) {
                dirtyEvalCacheRef.current = { candidate, baseline, dirty: true };
                return true;
            }
            if (fastMatch && !stepMatchesBaselineByFastShallow(candBlock, baseBlock)) {
                fastMatch = false;
            }
        }
        const dirty = fastMatch ? false : !workflowEditorSnapshotsEqual(candidate, baseline);
        dirtyEvalCacheRef.current = { candidate, baseline, dirty };
        return dirty;
    };
    const definitionHasChanges = React.useCallback(
        (candidate: WorkflowEditorDraft | null) => definitionHasChangesAgainst(candidate, savedDraftRef.current ?? initialDraftBaselineRef.current),
        [],
    );
    const definitionBaseline = savedDraftRef.current ?? initialDraftBaselineRef.current;
    const selectDefinitionDraftDirty = React.useMemo(
        () => (candidate: WorkflowEditorDraft | null) => definitionHasChangesAgainst(candidate, definitionBaseline),
        [definitionBaseline],
    );
    const definitionDraftDirty = useWorkflowEditorSelector(draftStore, selectDefinitionDraftDirty);
    const [stepsUnsavedStore] = React.useState(() => createWorkflowEditorReadable(false));
    stepsUnsavedStore.stage(definitionDraftDirty);
    React.useLayoutEffect(() => { stepsUnsavedStore.publish(); });
    const descriptionDraftDirty = description !== savedDescriptionRef.current;
    const projectTargetDirty = !pluginJsonValuesEqual(projectTarget, savedProjectTargetRef.current);

    // The Run review reads the draft only while it is open: typing never rebuilds a closed sheet.
    const runReviewDraft = useWorkflowEditorSelector(draftStore, identityDraft, inputSheetOpen ? Object.is : keepShownDraft);
    // The review's Agent choice is an edit of the draft, recorded like any other.
    const changeReviewedEngine = useEventCallback((next: WorkflowEditorDraft) => {
        changeSnapshot({ draft: next }, t('workflows.editor.history.edited'));
    });
    const changeReviewedProject = useEventCallback((next: WorkflowTriggerProjectV1) => {
        const current = snapshotRef.current;
        if (current === null) return;
        changeSnapshot({ projectTarget: next, triggers: triggers.followWhere(current.triggers, current.projectTarget, next) },
            t('workflows.editor.history.where'));
        setProjectTarget(next);
    });
    const inputModalProps = React.useMemo<WorkflowRunComposerModalProps | null>(() => runReviewDraft === null ? null : ({
        definition: retainedDefinition ?? validateWorkflowEditorDraft(runReviewDraft).normalizedDefinition,
        sourceArtifactId: saved?.definitionId ?? null,
        ...(saved?.definitionId ? { optionsConsumer: { kind: 'workflow' as const, workflow: saved.definitionId } } : {}),
        inputs: retainedDefinition?.inputs ?? runReviewDraft.inputs,
        retainedRequest: runRetained,
        values: inputValues,
        onChangeValues: setInputValues,
        rawTextValues: inputRawTextValues,
        onChangeRawTextValues: setInputRawTextValues,
        workflowName: runRetained?.input.metadata?.title ?? runReviewDraft.name,
        // Run now hangs under the editor's own header, which already names this workflow.
        identityOnPage: true,
        preview: (runRetained !== null ? runRetained.input.metadata?.description ?? '' : description) || (retainedDefinition?.blocks ?? runReviewDraft.blocks).map((block) => workflowBlockReferenceLabel(block)).join('\n'),
        ...(planReview && !reviewIsTestRun ? { preview: readWorkflowPlanResult(planReview.value)?.document, notice: t('workflows.review.planRunNotice') } : {}),
        ...(reviewIsTestRun ? { notice: t('workflows.testRun.notice') } : {}),
        // A retained request is described by what it sent, not by how the draft compares now.
        includesUnsavedEdits: runRetained === null && (definitionDraftDirty || descriptionDraftDirty),
        machineId: (runRetained?.project ?? runPool ?? projectTarget)?.machineId ?? null,
        directory: (runRetained?.project ?? runPool ?? projectTarget)?.directory ?? null,
        ...(runRetained || runPool ? {} : { onChangeDirectory: (directory: string) => {
            if (projectTarget) changeReviewedProject(withWorkflowRunDirectory(projectTarget, directory));
        } }),
        machineName: whereMachineName,
        machineHomeDir: whereHomeDir,
        executionTarget: runRetained !== null ? runRetained.input.executionTarget : { kind: executionTarget },
        serverId: activeAccountScope?.serverId ?? null,
        ...(ownedPlanOriginId && activeAccountScope ? { originSession: {
            serverId: activeAccountScope.serverId, sessionId: ownedPlanOriginId,
        } } : {}),
        startPlacement: {
            target: runRetained?.project ? readWorkflowAuthoringTarget(runRetained.project, retainedDefinition?.defaults.conversation) : shownTarget, machineName: whereMachineName,
            pool: runRetained?.project ? null : runPool, machineHomeDir: whereHomeDir,
            machines, accountLifetime: props.accountLifetime,
            // The sent Where is shown without a setter; only a new start chooses again.
            ...(runRetained?.project ? {} : { onChange: (target: WorkflowAuthoringTarget) => changeReviewedProject(toWorkflowTriggerProject(target)),
                onChangePool: setRunPool }),
            testID: 'workflow-start-where-chip', testIDPrefix: 'workflow-start-where',
        },
        onStartPlacementRecovered: clearRefusal,
        extraActionChips: [
        // The page's Run as belongs to the next start; the review's "Each step runs in" row already names what a
        // sent request runs in (the composer's reviewed target), so Start adds no second chip saying it again.
        ...(ownedPlanOriginId && !reviewIsTestRun ? [{ ...createExecutionRunStartContentChip({ ...getWorkflowContextChipDefinition('planReport'), pending: true,
            label: t('workflows.review.reportBackTitle', { session: planOriginName }), title: t('workflows.review.reportBackTitle', { session: planOriginName }),
            testID: 'workflow-plan-report-chip', revision: String([reportShown, runRetained !== null]), renderContent: <Item
                title={t('workflows.review.reportBackTitle', { session: planOriginName })} subtitle={t('workflows.review.reportBackBody', { session: planOriginName })}
                showChevron={false} rightElementOutsidePressable
                // A sent request's completion choice is fixed; the switch shows it and only a new start changes it.
                rightElement={<Switch testID="workflow-plan-report-switch" value={reportShown} onValueChange={setReportBack}
                    disabled={planPending || runRetained !== null} />} /> }),
            }] : [])],
        // An editable draft's Run review changes its Agent with the editor's own picker, editing the draft itself.
        ...(canEditDefinition && runRetained === null ? { agentControl: <WorkflowDefaultEngineControls
            defaults={runReviewDraft.defaults} roles={runReviewDraft.roles} readDraft={bodyDraftStore.get} editable
            // The review row already names the field, so its control is the unlabelled field select (C24).
            presentation="selects" onChange={changeReviewedEngine}
            facts={authoringHost.authoringFacts} testIDPrefix="workflow-run-inputs-review-engine" /> } : {}),
        onRun: (inputs, roleOverrides, visibleTeamId, directory) => { void startRun(inputs, roleOverrides, visibleTeamId, directory); },
        onCancel: dismissInputSheet,
        pending: planPending || runNow.isPending(pendingRunId ?? ''),
        pendingApproval: runNow.pendingApproval,
        pendingStop: runNow.pendingStop,
        pendingComputer: runNow.pendingComputer,
        reconciling: runNow.stateFor(pendingRunId ?? '') === 'reconciling',
        startProblem: runNow.refusal,
    }), [activeAccountScope?.serverId, clearRefusal, definitionDraftDirty, descriptionDraftDirty, description, dismissInputSheet, executionTarget, runReviewDraft, inputRawTextValues, inputValues, machineName, machines, pendingRunId, projectTarget, runPool, shownTarget, retainedDefinition, whereHomeDir, whereMachineName, runNow, runRetained, saved?.definitionId, startRun, planReview, ownedPlanOriginId, planOriginName, reportShown, planPending, reviewIsTestRun, testStep, canEditDefinition, bodyDraftStore, changeReviewedEngine, changeReviewedProject, authoringHost.authoringFacts]);

    const runComposer = useWorkflowRunComposerModal({ open: inputSheetOpen, props: inputModalProps, waitForStart: runWaitsForStart,
        anchorRef: reviewIsTestRun ? testRunAnchorRef : runNowAnchorRef,
        ...(reviewIsTestRun ? {} : { placementRef: runNowPlacementRef }) });
    // The Home starts this Run itself and the page's own line says so, with Stop: the review would only lie over that.
    const startStandsOnPage = useWorkflowRunsStartingComputer(
        saved && runNow.pendingComputer ? activeAccountScope?.serverId : null, saved?.definitionId,
    ).some(run => run.runId === pendingRunId && run.state === 'queued');
    React.useEffect(() => {
        if (startStandsOnPage) setInputSheetOpen(false);
    }, [startStandsOnPage]);
    const documentPresentation = React.useMemo(() => ({ editable: canEditDefinition }), [canEditDefinition]);

    const handleSave = React.useCallback(async (caller?: WorkflowActionCallerContext, asCopy = false, operation?: WorkflowActionOperation): Promise<WorkflowDraftMutationResultV1 | ActionApprovalRequestCreatedResult> => {
        const snapshot = snapshotRef.current;
        // Try again on a failed Copy keeps that Copy, rather than saving back
        // into the source Artifact. Once acknowledged, Copy starts a new intent.
        const copying = asCopy || pendingDefinitionCreatesRef.current.copy !== null;
        if (!canManagePersonalTriggers || (copying && !canEditDefinition)) return { status: 'refused', reason: 'workflow_draft_read_only' };
        if (triggerRecoveryFailed || (!copying && saveConflict !== null)) return { status: 'refused', reason: 'save_conflict' };
        if (snapshot === null) return { status: 'unavailable' };
        if (savePending) return { status: 'refused', reason: 'save_pending' };
        history.commit();
        const { draft: openedDraft, description, projectTarget: project } = snapshot;
        const upgrading = canUpgradeDefinition;
        let draft = upgrading && !openedDraft.name.trim() ? { ...openedDraft, name: t('workflows.page.untitled') } : openedDraft;
        const { pending, edits } = snapshot.incompleteTriggers;
        const observationRows = pending.filter(row => row.nativeEvent !== undefined || row.deploymentEvent !== undefined);
        if (triggers.hasExpiredOnceTime()
            || !triggers.complete && (copying || Object.keys(edits).length > 0 || observationRows.length !== pending.length)) {
            return { status: 'refused', reason: 'workflow_trigger_setup_required' };
        }
        const definitionChanged = upgrading || canEditDefinition && (copying || saved === null
            || definitionHasChanges(draft) || description !== savedDescriptionRef.current);
        let draftRevision = history.getRevision();
        const lifetime = accountLifetime;
        if (!lifetime?.isCurrent()) return { status: 'unavailable' };
        // Same Account is not the same workflow: a save that resolves after this
        // editor moved to another source must not stamp that source's revision.
        let sourceIsCurrent = captureSourceGeneration();
        const isCurrent = () => lifetime.isCurrent() && sourceIsCurrent();
        const signal = operation?.signal;
        setSavePending(true);
        setSaveFailure(undefined);
        return (async (): Promise<WorkflowDraftMutationResultV1 | ActionApprovalRequestCreatedResult> => {
            let persisted: WorkflowEditorSavedRevision | null = saved;
            let preparedDraft;
            let eventProjection = { triggerEvents: triggers.triggerEvents, intendedTriggers: triggers.intendedTriggers };
            try {
                const createIntent = copying ? 'copy' : 'save';
                const retainedCreate = pendingDefinitionCreatesRef.current[createIntent];
                if (!caller && createOwner && (copying || !persisted) && !retainedCreate) {
                    const authored = buildWorkflowDefinitionCandidate(draft);
                    const reviewed = await prepareTeamArtifactDraft({
                        body: authored, owner: createOwner, scope: lifetime.scope, collect: collectWorkflowTeamReferencesV1,
                        parse: value => WorkflowDefinitionV1Schema.parse(value), isCurrent, signal,
                    });
                    if (!reviewed || !isCurrent() || draftRevision !== history.getRevision()) {
                        return { status: 'refused', reason: 'cancelled' };
                    }
                    if (reviewed !== authored) {
                        draft = { ...draft, defaults: reviewed.defaults, blocks: reviewed.blocks, roles: reviewed.roles,
                            onRunFailure: reviewed.onRunFailure, alwaysAtEnd: reviewed.alwaysAtEnd };
                        // Keep the maker's choices in the unsaved draft so a retry cannot reapply the old references.
                        if (sourceKind === 'new') {
                            history.record(snapshot, { ...snapshot, draft }, t('artifacts.teamReferences.title'));
                            draftRevision = history.getRevision();
                        }
                    }
                }
                if (observationRows.length > 0) {
                    let next = triggers.draft;
                    const machineId = observationRows.find(row => row.nativeEvent !== undefined)?.nativeEvent?.machineId;
                    const runsOn = next.context?.project ?? triggers.set?.project ?? project
                        ?? (machineId === undefined ? null : resolveWorkflowProjectTargetOnMachine({
                            machineId, machines, recentMachinePaths: recentMachinePaths ?? [],
                        }));
                    if (runsOn?.machineId === undefined) return { status: 'refused', reason: 'workflow_trigger_setup_required' };
                    const configured = await enrollWorkflowNativeTriggers(next, observationRows, runsOn.machineId, lifetime, signal, caller);
                    if (!isCurrent() || draftRevision !== history.getRevision()) return { status: 'refused', reason: 'draft_retired' };
                    if (signal?.aborted) return { status: 'refused', reason: 'cancelled' };
                    if (!configured) return { status: 'refused', reason: 'workflow_trigger_setup_required' };
                    next = configured;
                    if (triggers.set === null && project === null) {
                        next = editWorkflowTriggerDraft(next, { kind: 'setContext', context: { ...next.context, project: runsOn } });
                    }
                    const triggerSnapshot = triggers.captureSnapshot(next);
                    const configuredRows = triggerSnapshot.rows.filter(row => observationRows.some(pendingRow => pendingRow.clientId === row.identity.clientId));
                    // Enrollment completes the same Add intent. Undo/Redo keep its identity and the surrounding edits.
                    history.mapSnapshots(previous => {
                        const resolved = configuredRows.filter(row => previous.incompleteTriggers.pending.some(item => item.clientId === row.identity.clientId));
                        if (resolved.length === 0) return previous;
                        return { ...previous,
                            triggers: { ...previous.triggers, project: previous.triggers.project ?? triggerSnapshot.project,
                                rows: [...previous.triggers.rows, ...resolved] },
                            incompleteTriggers: { ...previous.incompleteTriggers, pending: previous.incompleteTriggers.pending
                                .filter(item => !resolved.some(row => row.identity.clientId === item.clientId)) },
                        };
                    });
                    triggers.setDraft(next);
                    triggers.updateIncomplete(() => EMPTY_WORKFLOW_TRIGGER_INCOMPLETE);
                    preparedDraft = next;
                    eventProjection = projectWorkflowTriggerEvents(triggers.set, preparedDraft);
                }
                const validation = validateWorkflowEditorDraft(draft, { triggerEvents: eventProjection.triggerEvents });
                if (definitionChanged && (!validation.valid || validation.normalizedDefinition === undefined)) {
                    setSaveFailure(t('workflows.save.failedBody'));
                    return { status: 'refused', reason: 'invalid_workflow' };
                }
                const triggerDraft = preparedDraft ?? triggers.draft;
                const authoredDefinition = definitionChanged ? validation.normalizedDefinition : saved?.definition;
                if (!copying && authoredDefinition && projectWorkflowTriggerRows(triggers.set, triggerDraft).some(row =>
                    row.enabled && row.trigger.kind === 'pluginEvent' && isSuccessfulDeploymentReceiptEventV1(row.trigger))
                    && walkWorkflowBlocks(authoredDefinition.blocks).some(block =>
                        block.kind === 'action' && block.actionId === TELEMETRY_REGRESSIONS_SCHEDULE_ACTION_ID_V1)) {
                    const values = triggerDraft.context?.inputs ?? triggers.set?.context?.inputs ?? {};
                    const issue = projectWorkflowRunInputFields({ inputs: authoredDefinition.inputs, values })
                        .find(field => field.blocking);
                    if (issue?.errorCode) {
                        setSaveFailure(formatWorkflowIssueText({ code: issue.errorCode, path: `/input/${issue.definition.name}` }));
                        return { status: 'refused', reason: issue.errorCode };
                    }
                }
                if (definitionChanged && validation.normalizedDefinition !== undefined) {
                    persisted = await saveWorkflowEditorDefinition({ draft, description, definition: validation.normalizedDefinition,
                        ...(eventProjection.intendedTriggers === undefined ? {} : { intendedTriggers: eventProjection.intendedTriggers }),
                        saved: persisted, baseline: { draft: savedDraftRef.current ?? initialDraftBaselineRef.current, description: savedDescriptionRef.current },
                        pendingCreate: pendingDefinitionCreatesRef.current[createIntent],
                        retainCreate: (pending) => { pendingDefinitionCreatesRef.current[createIntent] = pending; },
                        owner: createOwner, copying, upgradeLegacy: upgrading, accountLifetime: lifetime, ...(caller === undefined ? {} : { caller }),
                        ...(operation === undefined ? {} : { operation }), isCurrent,
                        trackUpdate: (update) => {
                            const pending = { update, isCurrent };
                            pendingDefinitionUpdateRef.current = pending;
                            return () => {
                                if (pendingDefinitionUpdateRef.current === pending) pendingDefinitionUpdateRef.current = null;
                            };
                        },
                        acknowledge: (result, acceptedDraft, acceptedDescription, kind) => {
                            const adopted = upgrading ? buildWorkflowEditorDraftFromDefinition({
                                draftId: acceptedDraft.draftId, name: result.metadata.title,
                                definition: result.definition, editability: result.editability,
                                captureProvenance: result.metadata.captureProvenance,
                            }) : acceptedDraft;
                            if (upgrading) {
                                setDraft(adopted);
                                history.reset();
                            }
                            savedDraftRef.current = adopted;
                            savedDescriptionRef.current = acceptedDescription;
                            const next = { definitionId: result.definitionId, revision: result.revision,
                                metadata: result.metadata, definition: result.definition };
                            persisted = next;
                            setSaved(next);
                            setDefinitionAccess(result.access);
                            setSavedAtMs(Date.now());
                            setSavedByAgent(false);
                            setSaveConflict(null);
                            // A later Project or trigger write can fail after this definition commits.
                            // Keep any retained draft based on the definition this Save acknowledged.
                            if (!copying && sourceKind === 'saved' && deviceDraftBasisRef.current !== null && snapshotRef.current !== null) {
                                persistSnapshot(snapshotRef.current, false, result.revision);
                            }
                            if (!copying && sourceKind === 'new' && kind === 'created') {
                                // The draft moves to the created definition, so a reopen continues it and never creates again.
                                const basis = deviceDraftBasisRef.current;
                                const moved = basis !== null && basis.key === deviceDraftKey && snapshotRef.current !== null
                                    ? { ...basis.draft, baseRevision: result.revision, snapshot: snapshotRef.current } : null;
                                const movedKey = moveDeviceDraft(`saved:${result.definitionId}`, moved);
                                deviceDraftBasisRef.current = movedKey !== null && moved !== null ? { key: movedKey, draft: moved } : null;
                                setHandledRecoveryKey(movedKey);
                                setCreatedDefinition({ sourceKey: unsavedSourceKey, definitionId: result.definitionId });
                            }
                            if (copying && kind === 'created') {
                                // Copy changes document identity at the existing source boundary.
                                sourceGenerationRef.current += 1;
                                sourceIsCurrent = captureSourceGeneration();
                                setAgentSession(null);
                                setAgentSeedState((current) => ({ ...current, seed: null }));
                                observedAgentRevisionRef.current = null;
                                setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS);
                                pendingRetargetRef.current = null;
                                setRetargetFailed(false);
                                setTestDraft(false);
                                setTestStep(null);
                                setTestRun(null);
                                pendingRunIdRef.current = null;
                                history.reset();
                                pendingDefinitionCreatesRef.current = { save: null, copy: null };
                            }
                        },
                    });
                }
                if (persisted === null || !isCurrent()) return { status: 'refused', reason: 'draft_retired' };
                const persistedRemembered = persisted.definitionId === rememberedDefinitionId ? rememberedProject : null;
                const shouldRememberProject = !pluginJsonValuesEqual(project, persistedRemembered);
                if (copying) {
                    if (shouldRememberProject) {
                        await rememberAuthoringMemory({ workflowProjectTargetsByDefinitionId: { [persisted.definitionId]: project } });
                        if (!sourceIsCurrent()) return { status: 'refused', reason: 'draft_retired' };
                        if (!lifetime.isCurrent()) throw new Error('Workflow Account retired while saving its project target');
                        savedProjectTargetRef.current = project;
                        setSavedAtMs(Date.now());
                    }
                    // Copy saves the portable definition and personal placement;
                    // it does not duplicate or retarget the original trigger set.
                    return { status: 'applied' };
                }
                // Write personal placement memory and the authoritative trigger delta concurrently so a
                // placement-memory round trip (or failure) never delays or skips saving triggers (07 S4).
                const memoryTask = shouldRememberProject
                    ? rememberAuthoringMemory({ workflowProjectTargetsByDefinitionId: { [persisted.definitionId]: project } })
                    : null;
                const triggerTask = triggers.save(persisted.definitionId, isCurrent, caller, operation, preparedDraft);
                const [memoryResult, triggerResult] = await Promise.allSettled([
                    memoryTask ?? Promise.resolve(undefined),
                    triggerTask,
                ]);
                if (!sourceIsCurrent()) return { status: 'refused', reason: 'draft_retired' };
                if (memoryResult.status === 'fulfilled' && shouldRememberProject) {
                    if (!lifetime.isCurrent()) throw new Error('Workflow Account retired while saving its project target');
                    savedProjectTargetRef.current = project;
                    setSavedAtMs(Date.now());
                }
                if (!isCurrent()) return { status: 'refused', reason: 'draft_retired' };
                if (signal?.aborted) return { status: 'refused', reason: 'cancelled' };
                if (triggerResult.status === 'rejected') throw triggerResult.reason;
                const triggerOutcome = triggerResult.value;
                if (triggerOutcome === 'stale') {
                    setSaveFailure(t('workflows.save.failedBody'));
                    return { status: 'refused', reason: 'draft_retired' };
                }
                if (typeof triggerOutcome === 'object') {
                    setSaveFailure(triggerOutcome);
                    if (triggerOutcome.approval) return triggerOutcome.approval;
                }
                if (memoryResult.status === 'rejected') throw memoryResult.reason;
                // Save as workflow: point the originating trigger at this workflow (04 §5.4). Until
                // that write lands the trigger keeps its own steps and the status says so.
                const retarget = pendingRetargetRef.current;
                if (retarget !== null && isCurrent()) {
                    try {
                        await retargetTriggerToWorkflow(retarget, persisted.definitionId, caller, accountLifetime, operation,
                            retargetFailed ? isCurrent : undefined);
                        if (!isCurrent()) return { status: 'refused', reason: 'draft_retired' };
                        pendingRetargetRef.current = null;
                        setRetargetFailed(false);
                    } catch {
                        if (!isCurrent()) return { status: 'refused', reason: 'draft_retired' };
                        if (signal?.aborted) return { status: 'refused', reason: 'cancelled' };
                        setRetargetFailed(true);
                        setSaveFailure(t('workflows.triggers.editor.retargetFailed'));
                        return { status: 'refused', reason: 'trigger_retarget_failed' };
                    }
                }
                if (sourceKind === 'new' && typeof triggerOutcome !== 'object') {
                    setSavedRouteId(persisted.definitionId);
                }
                if (typeof triggerOutcome === 'object') return { status: 'refused', reason: triggerOutcome.code ?? 'trigger_save_failed' };
                if (history.getRevision() === draftRevision) {
                    savedExecutionTargetRef.current = snapshot.executionTarget;
                    await clearDeviceDraft();
                }
                return { status: 'applied' };
            } catch (error) {
                // The same visible draft can report a retired writer. A closed or
                // replaced editor has no place to show the previous draft's failure.
                if (!sourceIsCurrent()) return { status: 'refused', reason: 'draft_retired' };
                if (signal?.aborted) return { status: 'refused', reason: 'cancelled' };
                // A concurrent save keeps the local document and says so; it is
                // never resolved by last-writer-wins or a silent merge.
                if (lifetime.isCurrent() && isWorkflowDefinitionConflictError(error) && persisted !== null && pendingDefinitionCreatesRef.current.copy === null) {
                    try {
                        const current = await getWorkflowDefinition({ definitionId: persisted.definitionId, accountLifetime });
                        if (!isCurrent()) return { status: 'refused', reason: 'draft_retired' };
                        setDefinitionAccess(current.access);
                        setSaveConflict({
                            currentDraft: buildWorkflowEditorDraftFromDefinition({
                                draftId: randomUUID(),
                                name: current.metadata.title,
                                definition: current.definition,
                                editability: current.editability,
                                captureProvenance: current.metadata.captureProvenance,
                            }),
                            currentDescription: current.metadata.description ?? '',
                            currentRevision: current.revision,
                            savedBy: current.savedBy,
                            savedAt: current.savedAt,
                        });
                    } catch {
                        if (isCurrent()) setSaveConflict({ currentDraft: null, currentRevision: null });
                    }
                    return { status: 'refused', reason: 'save_conflict' };
                }
                // The closed code says which save failed and why — no access, a
                // definition that needs repair, private content this device
                // cannot open. It stays in the save status (no alert, no toast),
                // with the edits kept and Try again beside it.
                const failure = `${formatWorkflowProblemMessage(error)} ${t('workflows.save.failedBody')}`;
                setSaveFailure(failure);
                if (asCopy) await Modal.alert(t('workflows.save.failedTitle'), failure);
                return { status: 'refused', reason: error instanceof WorkflowActionError && error.code ? error.code : 'save_failed' };
            } finally {
                if (sourceIsCurrent()) {
                    setCancelAutomationCheck(null);
                    setSavePending(false);
                }
            }
        })();
    }, [accountLifetime, canEditDefinition, canUpgradeDefinition, canManagePersonalTriggers, captureSourceGeneration, clearDeviceDraft, createOwner, deviceDraftKey, moveDeviceDraft, unsavedSourceKey, definitionDraftDirty, descriptionDraftDirty, description, saved, saveConflict, savePending, sourceKind, persistSnapshot, triggerRecoveryFailed, triggers, history, machines, recentMachinePaths, rememberAuthoringMemory, rememberedDefinitionId, rememberedProject, retargetFailed]);

    const presentSaveResult = React.useCallback((asCopy: boolean) => {
        const draftId = snapshotRef.current?.draft.draftId;
        if (!accountLifetime?.isCurrent() || draftId === undefined || cancelAutomationCheck !== null) return;
        const sourceIsCurrent = captureSourceGeneration();
        const abort = new AbortController();
        const isCurrent = () => accountLifetime.isCurrent() && sourceIsCurrent();
        let checking = false;
        const operation: WorkflowActionOperation = {
            signal: abort.signal,
            operationProgress: {
                update() {},
                automationIndexPending(pending) {
                    checking = pending;
                    if (isCurrent()) setCancelAutomationCheck(pending ? () => () => { if (checking && isCurrent()) abort.abort(); } : null);
                },
            },
        };
        const request = saveMountedWorkflowDraft(accountLifetime, draftId, { ...operation, ...(asCopy ? { asCopy: true } : {}) });
        void request.then(result => {
            if (!isCurrent() || !('status' in result)) return;
            if (result.status === 'unavailable') setSaveFailure(t('workflows.save.failedBody'));
            if (result.status !== 'refused' || result.reason !== 'workflow_trigger_setup_required') return;
            setSaveFailure(t('workflows.triggers.card.incomplete'));
            setView('steps');
            editorCommandsRef.current?.schedule();
            void Modal.alert(t('workflows.save.failedTitle'), t('workflows.triggers.card.incomplete'),
                [{ text: t('common.ok'), style: 'cancel' }]);
        }).catch(error => {
            if (isCurrent() && !abort.signal.aborted) setSaveFailure(`${formatWorkflowProblemMessage(error)} ${t('workflows.save.failedBody')}`);
        });
    }, [accountLifetime, cancelAutomationCheck, captureSourceGeneration]);
    const saveFromUi = React.useCallback(() => presentSaveResult(false), [presentSaveResult]);
    const handleSaveAsCopy = React.useCallback(() => presentSaveResult(true), [presentSaveResult]);


    /**
     * A saved-row Run now or Schedule presses this page's own action.
     *
     * The intent is consumed exactly once, after the exact Artifact revision is
     * hydrated under the current Account, and it calls the same handler as the
     * visible button — so Run now still freezes the reviewed draft through the
     * run-admission owner (collecting declared inputs first) and Schedule
     * reveals Runs automatically, where triggers are added. It never replaces the
     * hydrated draft, and when the action cannot proceed the person lands on the
     * reviewed definition with that action's blocking reason already visible.
     */
    const savedEntryIntent = props.source.kind === 'saved' ? props.source.intent : undefined;
    const savedEntryIntentKey = props.source.kind === 'saved' && savedEntryIntent !== undefined
        ? `${props.source.definitionId}\u0000${savedEntryIntent}`
        : null;
    React.useEffect(() => {
        if (
            savedEntryIntent === undefined
            || savedEntryIntentKey === null
            || consumedEntryIntentKeyRef.current === savedEntryIntentKey
        ) return;
        if (recoveryPending || draftId === null || saved === null || definitionAccess === null || contentScopeKey !== accountScopeKey) return;
        // Where it runs is settled only once its triggers are read: asking for a computer before that would be wrong.
        if (savedEntryIntent === 'run' && (triggers.status === 'loading' || (seededContextualTargetRef.current && projectTarget === null))) return;
        const commands = editorCommandsRef.current;
        if (commands === null) return;
        consumedEntryIntentKeyRef.current = savedEntryIntentKey;
        if (savedEntryIntent === 'run') {
            runOpenedByLinkRef.current = props.source.kind !== 'saved' || !takeWorkflowRunPress(props.source.definitionId);
            commands.runNow();
            runOpenedByLinkRef.current = false;
        }
        else if (canManagePersonalTriggers) commands.schedule();
    }, [
        accountScopeKey,
        contentScopeKey,
        canManagePersonalTriggers,
        definitionAccess,
        draftId,
        saved,
        savedEntryIntent,
        savedEntryIntentKey,
        props.source,
        projectTarget,
        recoveryPending,
        triggers.status,
    ]);

    /**
     * Native focuses the first prompt of a neutral new workflow (UX §2.2 J1).
     * On web, focusing would scroll the title and actions out of view. The native
     * intent belongs to this source and is consumed once through the
     * page's one focus owner, which waits for that prompt to mount, and it is
     * never replayed by a rerender, a hydrated saved definition, an imported or
     * reviewed document, or an Account change.
     */
    const initialPromptFocusConsumedRef = React.useRef(false);
    React.useEffect(() => {
        if (Platform.OS === 'web' || initialPromptFocusConsumedRef.current) return;
        if (props.source.kind !== 'new' || reviewedRunSeed !== null || props.source.requestImport === true) return;
        const draft = draftStore.get();
        if (draft === null) return;
        const first = draft.blocks[0];
        if (first?.kind !== 'step') return;
        const commands = editorCommandsRef.current;
        if (commands === null) return;
        initialPromptFocusConsumedRef.current = true;
        commands.focusPrompt(first.id);
    }, [draftId, draftStore, props.source, reviewedRunSeed]);

    // A picked file and a pasted document open through the one import flow (Plan D UD3): the same codec,
    // the same typed failures, and a repair draft only for canonical issues.
    const openImportedWorkflowSource = React.useCallback(async (source: string, draft: WorkflowEditorDraft,
        sourceIsCurrent: () => boolean, options?: Readonly<{ confirmReplacement: boolean; pasted?: boolean }>) => {
        const failedTitle = t(options?.pasted ? 'workflows.interchange.importFailedPastedTitle' : 'workflows.interchange.importFailedTitle');
        const openReviewDraft = (review: WorkflowEditorDraft, importedDescription?: string) => {
            if (!sourceIsCurrent()) return;
            if (sourceKind === 'saved') {
                if (!accountLifetime?.isCurrent()) return;
                const definitionDraftSeedId = storeWorkflowDefinitionDraftSeed({
                    name: review.name, draft: review, description: importedDescription ?? '',
                }, accountLifetime);
                router.pushRetainingCurrent({ pathname: '/workflows/new', params: {
                    definitionDraftSeedId, serverId: accountLifetime.scope.serverId,
                } } as never);
                return;
            }
            if (options?.confirmReplacement && draftStore.get() !== draft) return;
            savedDraftRef.current = null;
            setSaved(null);
            setSelection(EMPTY_WORKFLOW_EDITOR_VIEW_STATE);
            setDescription(importedDescription ?? '');
            const current = snapshotRef.current;
            if (current !== null) persistSnapshot({ ...current, draft: review, description: importedDescription ?? '' });
            setDraft(review);
        };
        let imported: WorkflowImportResult;
        try {
            imported = await importWorkflowDocumentViaAction({ source, currentDraft: draft, draftId: randomUUID() });
        } catch (error) {
            // The import Action's own refusal (a Machine or Home it could not reach) passes through as its typed cause,
            // never as "not a Happier workflow".
            if (sourceIsCurrent()) await Modal.alert(failedTitle, formatWorkflowProblemMessage(error));
            return;
        }
        if (!sourceIsCurrent()) return;
        if (!imported.ok) {
            if (imported.messageKey !== null || imported.issues.length === 0) {
                await Modal.alert(
                    failedTitle,
                    imported.yamlLocation === undefined
                        ? t(imported.messageKey ?? 'workflows.interchange.importFailedInvalidDocument')
                        : t('workflows.interchange.importFailedInvalidYamlAt', imported.yamlLocation),
                );
                return;
            }
            Modal.show({
                component: WorkflowImportReview,
                props: {
                    issues: imported.issues,
                    ...(imported.repairDraft === undefined ? {} : { repairDraft: imported.repairDraft }),
                    onOpenRepair: (review: WorkflowEditorDraft) => openReviewDraft(review, imported.description),
                },
                closeOnBackdrop: true,
                chrome: {
                    kind: 'card',
                    title: t('workflows.interchange.importIssuesTitle'),
                    testID: 'workflow-import-review-modal',
                    bodyScroll: 'auto',
                    dimensions: { width: HAPPIER_PAGE_METRICS.dialogWidthPx.wide, maxHeightRatio: 0.92, size: 'md' },
                },
            });
            return;
        }
        if (options?.confirmReplacement && sourceKind !== 'saved') {
            if (draftStore.get() !== draft) return;
            const replace = await Modal.confirm(t('workflows.interchange.replaceDraft'), t('workflows.interchange.replaceDraftBody'), {
                confirmText: t('workflows.interchange.replaceDraft'), cancelText: t('common.cancel'),
            });
            if (!replace) return;
        }
        openReviewDraft(imported.draft, imported.description);
    }, [accountLifetime, draftStore, persistSnapshot, router, sourceKind]);

    const handleImportJson = React.useCallback(() => {
        const draft = draftStore.get();
        if (!canEditDefinition || draft === null) return;
        // Picking a document is a platform round trip the person can leave. The
        // imported document replaces the draft it was opened against, never
        // whichever workflow happens to be on screen when the picker returns.
        const sourceIsCurrent = captureSourceGeneration();
        void (async () => {
            let importedSource: string | null;
            try {
                importedSource = await pickWorkflowDocumentText();
            } catch {
                if (!sourceIsCurrent()) return;
                await Modal.alert(
                    t('workflows.interchange.importFailedTitle'),
                    t('workflows.interchange.importFailedInvalidDocument'),
                );
                return;
            }
            if (importedSource === null || !sourceIsCurrent()) return;
            await openImportedWorkflowSource(importedSource, draft, sourceIsCurrent);
        })();
    }, [canEditDefinition, captureSourceGeneration, draftStore, openImportedWorkflowSource]);

    const openWorkflowText = React.useCallback((read: () => Promise<string | null>, options?: Readonly<{ confirmReplacement: boolean; pasted?: boolean }>) => {
        const draft = draftStore.get();
        if (!canEditDefinition || draft === null) return;
        const sourceIsCurrent = captureSourceGeneration();
        void (async () => {
            const text = await read();
            if (text === null || text.trim() === '' || !sourceIsCurrent()) return;
            await openImportedWorkflowSource(text, draft, sourceIsCurrent, options);
        })();
    }, [canEditDefinition, captureSourceGeneration, draftStore, openImportedWorkflowSource]);
    const handlePasteWorkflow = React.useCallback(() => openWorkflowText(getClipboardStringSafe, { confirmReplacement: true, pasted: true }), [openWorkflowText]);

    const writeClipboard = useClipboardWrite();
    const handleCopyDocument = React.useCallback((format: 'yaml' | 'json') => {
        const draft = draftStore.get();
        if (draft === null) return;
        const sourceIsCurrent = captureSourceGeneration();
        void (async () => {
            try {
                await writeResolvedClipboardTextFromUi(async () => {
                    const exported = await exportWorkflowDocumentViaAction({
                        draft, description: snapshotRef.current?.description, ...(format === 'yaml' ? { format } : {}),
                    });
                    return !sourceIsCurrent() ? undefined : format === 'yaml' ? exported.yaml ?? exported.json : exported.json;
                }, writeClipboard);
            } catch (error) {
                if (sourceIsCurrent()) await Modal.alert(t('common.error'), formatWorkflowProblemMessage(error));
            }
        })();
    }, [captureSourceGeneration, draftStore, writeClipboard]);

    const handleExportJson = React.useCallback(() => {
        const draft = draftStore.get();
        if (draft === null) return;
        const sourceIsCurrent = captureSourceGeneration();
        void (async () => {
            try {
                const exported = await exportWorkflowDocumentViaAction({ draft, description: snapshotRef.current?.description });
                if (sourceIsCurrent()) await confirmWorkflowDocumentExport({ name: draft.name, json: exported.json });
            } catch (error) {
                if (sourceIsCurrent()) await Modal.alert(t('common.error'), formatWorkflowProblemMessage(error));
            }
        })();
    }, [captureSourceGeneration, draftStore]);

    // Action-step field options are read for the Where Machine only while an
    // Action step exists, so an editor without one issues no capabilities read.
    // The requests change only with an Action step's literal inputs, so a prompt keystroke keeps them.
    const actionFieldRequests = useWorkflowEditorSelector(draftStore, readWorkflowActionFieldRequests, sameRetainedValue);
    const resolveActionFieldOptions = useActionFieldOptionsForMachine({
        machineId: projectTarget?.machineId ?? null,
        serverId: activeAccountScope?.serverId ?? null,
        enabled: actionFieldRequests.hasActionBlocks,
        requests: actionFieldRequests.requests,
    });

    const triggersEdited = triggers.isEdited();
    const readDraftDirty = (documentDraft: WorkflowEditorDraft | null, documentDescription: string) => documentDraft !== null
        && (projectTargetDirty || executionTarget !== savedExecutionTargetRef.current || saveConflict !== null
            || saveFailure !== undefined || (canEditDefinition && (definitionHasChanges(documentDraft) || documentDescription !== savedDescriptionRef.current || retargetFailed))
            || (canManagePersonalTriggers && triggersEdited));
    const hasDraft = useWorkflowEditorSelector(draftStore, readHasDraft);
    const routeDraftDirty = hasDraft
        && (projectTargetDirty || executionTarget !== savedExecutionTargetRef.current || saveConflict !== null || saveFailure !== undefined
            || (canEditDefinition && (definitionDraftDirty || descriptionDraftDirty || retargetFailed))
            || (canManagePersonalTriggers && triggersEdited));
    // Initial hydration, pushed saved content and Agent snapshots share one
    // adoption decision. Read dirty state when the read settles, not when it starts.
    const acceptSavedRevision = useEventCallback((revision: Pick<Awaited<ReturnType<typeof getWorkflowDefinition>>,
        'definitionId' | 'revision' | 'metadata' | 'definition' | 'editability' | 'savedBy' | 'savedAt'>, changedBlockIds: readonly string[] | null = null) => {
        const accepted = saved?.definitionId === revision.definitionId && contentScopeKey === accountScopeKey;
        if (accepted && (revision.revision.headerVersion < saved.revision.headerVersion
                || revision.revision.bodyVersion < saved.revision.bodyVersion)) return;
        if (accepted && pluginJsonValuesEqual(revision.revision, saved.revision)) {
            // Home can publish the saved bytes before the Session receipt arrives.
            // Adoption already recorded their history; the receipt adds attribution only.
            if (changedBlockIds !== null) {
                setSavedByAgent(true);
                setHighlightedBlockIds(changedBlockIds);
            }
            return;
        }
        const pending = pendingDefinitionUpdateRef.current;
        const pendingUpdate = pending?.isCurrent() ? pending.update : null;
        // Leave matching bytes to the Save receipt, which owns the final result.
        if (accepted && changedBlockIds === null && pendingUpdate?.definitionId === revision.definitionId
            && pluginJsonValuesEqual(pendingUpdate.expectedRevision, saved.revision)
            && pluginJsonValuesEqual(pendingUpdate.metadata, revision.metadata)
            && sameWorkflowDefinitionAuthoringContentV1(pendingUpdate.definition, revision.definition)) return;
        const draft = draftStore.get();
        const incoming = buildWorkflowEditorDraftFromDefinition({
            draftId: draft?.draftId ?? randomUUID(),
            name: revision.metadata.title,
            definition: revision.definition,
            editability: revision.editability,
            captureProvenance: revision.metadata.captureProvenance,
        });
        if (accepted && canEditDefinition && draft !== null
            && (saveConflict !== null || definitionHasChanges(draft) || description !== savedDescriptionRef.current || pendingUpdate !== null)) {
            setSaveConflict({ currentDraft: incoming, currentDescription: revision.metadata.description ?? '',
                currentRevision: revision.revision, savedBy: revision.savedBy, savedAt: revision.savedAt });
            return;
        }
        const nextDescription = revision.metadata.description ?? '';
        const before = snapshotRef.current;
        savedDraftRef.current = incoming;
        initialDraftBaselineRef.current = incoming;
        savedDescriptionRef.current = nextDescription;
        if (before !== null) {
            const after = { ...before, draft: incoming, description: nextDescription };
            if (accepted || changedBlockIds !== null) history.record(before, after,
                t(changedBlockIds === null ? 'workflows.editor.history.edited' : 'workflows.editor.history.agent'));
            snapshotRef.current = after;
            if (accepted && saveConflict === null && deviceDraftBasisRef.current !== null) {
                persistSnapshot(after, false, revision.revision);
            }
        }
        setDraft(incoming);
        setDescription(nextDescription);
        setSaved({ definitionId: revision.definitionId, revision: revision.revision,
            metadata: revision.metadata, definition: revision.definition });
        if (!accepted) {
            setSaveConflict(null);
            setSaveFailure(undefined);
        }
        if (accepted || changedBlockIds !== null) setSavedAtMs(Date.now());
        setSavedByAgent(changedBlockIds !== null);
        setHighlightedBlockIds(changedBlockIds ?? NO_HIGHLIGHTED_BLOCKS);
        setContentScopeKey(accountScopeKey);
    });
    const currentStoreCopyUpdate = React.useMemo(() => {
        const lineage = saved?.metadata.storeCopy?.lineage;
        if (storeCopyUpdate === null || saved === null || lineage === undefined) return storeCopyUpdate;
        return updateStoreCopyStatusForSavedWorkflow({ checked: storeCopyUpdate, lineage, definition: saved.definition });
    }, [saved, storeCopyUpdate]);
    const storeCopyComparisonFocusReturnRef = React.useRef<FocusReturnTarget>(null);
    React.useEffect(() => {
        const opening = savedRef.current;
        const lifetime = accountLifetime;
        if (opening === null || storeCopyOpenKey === null || lifetime === null) return;
        const lineage = opening.metadata.storeCopy?.lineage;
        if (lineage === undefined || checkedStoreCopyOpenRef.current === storeCopyOpenKey) return;
        checkedStoreCopyOpenRef.current = storeCopyOpenKey;
        const sourceGeneration = sourceGenerationRef.current;
        const controller = new AbortController();
        void checkStoreCopyUpdate({ kind: 'workflow', definitionId: opening.definitionId, lineage,
            definition: opening.definition, recipient: lifetime, signal: controller.signal,
        }).then(result => {
            if (controller.signal.aborted || sourceGenerationRef.current !== sourceGeneration || !lifetime.isCurrent()) return;
            setStoreCopyUpdate(result);
        });
        return () => controller.abort();
    }, [accountLifetime, storeCopyOpenKey]);
    const applyStoreCopyUpdate = React.useCallback(async (mode: 'replace' | 'copy_separate') => {
        const update = currentStoreCopyUpdate;
        const lifetime = accountLifetime;
        const lineage = saved?.metadata.storeCopy?.lineage;
        if (update === null || saved === null || lineage === undefined || lifetime === null || routeDraftDirty
            || (update.state !== 'update_available' && update.state !== 'needs_choice')) return;
        const sourceIsCurrent = captureSourceGeneration();
        if (!lifetime.isCurrent() || !sourceIsCurrent()) return;
        if (mode === 'copy_separate' && update.state !== 'needs_choice') return;
        if (mode === 'replace' && update.state === 'needs_choice') {
            const replace = await Modal.confirm(t('common.update'), t('workflows.save.storeUpdateReplaceEdits'), {
                confirmText: t('common.update'), cancelText: t('common.cancel'),
            });
            if (!replace || !lifetime.isCurrent() || !sourceIsCurrent()) return;
        }
        setStoreCopyUpdatePending(true);
        try {
            const applied = await applyStoreCopyWorkflowUpdate({ definitionId: saved.definitionId, expectedRevision: saved.revision,
                latestVersion: update.latestVersion, recipient: lifetime,
                ...(mode === 'copy_separate' ? { mode } : update.state === 'needs_choice' ? { mode: 'replace_confirmed' }
                    : { mode: 'replace_unedited' }),
            });
            if (!lifetime.isCurrent() || !sourceIsCurrent()) return;
            if (applied.kind === 'needs_choice') {
                setStoreCopyUpdate({ ...applied.update, latestTitle: update.latestTitle });
                return;
            }
            if (applied.kind === 'separate') {
                setStoreCopyComparison(null);
                router.push(createWorkflowDefinitionRoute(applied.definitionId, lifetime.scope.serverId) as never);
                return;
            }
            acceptSavedRevision(applied.receipt);
            setStoreCopyComparison(null);
            setStoreCopyUpdate({ state: 'up_to_date', currentVersion: update.latestVersion, locallyModified: false });
        } catch (cause) {
            if (lifetime.isCurrent() && sourceIsCurrent()) await Modal.alert(t('common.error'), formatWorkflowProblemMessage(cause));
        } finally {
            if (lifetime.isCurrent() && sourceIsCurrent()) setStoreCopyUpdatePending(false);
        }
    }, [accountLifetime, acceptSavedRevision, captureSourceGeneration, currentStoreCopyUpdate, routeDraftDirty, router, saved]);
    const compareStoreCopyUpdate = React.useCallback(async () => {
        const update = currentStoreCopyUpdate;
        const lifetime = accountLifetime;
        const lineage = saved?.metadata.storeCopy?.lineage;
        if ((update?.state !== 'needs_choice' && update?.state !== 'update_available')
            || saved === null || lineage === undefined || lifetime === null || routeDraftDirty) return;
        storeCopyComparisonFocusReturnRef.current = typeof document === 'undefined' ? null : readDocumentFocusReturnTarget(document);
        const sourceIsCurrent = captureSourceGeneration();
        if (!lifetime.isCurrent() || !sourceIsCurrent()) return;
        setStoreCopyUpdatePending(true);
        try {
            const upstream = await readStoreCopyWorkflowVersion({ definitionId: saved.definitionId, latestVersion: update.latestVersion, recipient: lifetime });
            if (!lifetime.isCurrent() || !sourceIsCurrent()) return;
            const localDraft = draftStore.get();
            if (localDraft === null) return;
            setStoreCopyComparison({ localDraft, basis: 'storeCopy', bundle: upstream.comparison, localDescription: saved.metadata.description ?? '',
                currentDescription: upstream.description, currentRevision: null,
                currentDraft: buildWorkflowEditorDraftFromDefinition({ draftId: localDraft.draftId, name: upstream.title,
                    definition: upstream.definition }) });
        } catch (cause) {
            if (lifetime.isCurrent() && sourceIsCurrent()) await Modal.alert(t('common.error'), formatWorkflowProblemMessage(cause));
        } finally {
            if (lifetime.isCurrent() && sourceIsCurrent()) setStoreCopyUpdatePending(false);
        }
    }, [accountLifetime, captureSourceGeneration, currentStoreCopyUpdate, draftStore, routeDraftDirty, saved]);
    const storeCopyComparisonFooter = React.useMemo(() => <ModalCardFooterActions>
        {currentStoreCopyUpdate?.state === 'needs_choice' ? <RoundButton display="secondary" title={t('workflows.save.storeUpdateKeepCopy')}
            testID="workflow-editor-store-update-comparison-keep"
            disabled={!canEditDefinition || routeDraftDirty || storeCopyUpdatePending}
            onPress={() => { void applyStoreCopyUpdate('copy_separate'); }} /> : null}
        <RoundButton title={t('common.update')} testID="workflow-editor-store-update-comparison-update"
            disabled={!canEditDefinition || routeDraftDirty || storeCopyUpdatePending} loading={storeCopyUpdatePending}
            onPress={() => { void applyStoreCopyUpdate('replace'); }} />
    </ModalCardFooterActions>, [applyStoreCopyUpdate, canEditDefinition, currentStoreCopyUpdate?.state, routeDraftDirty, storeCopyUpdatePending]);
    useWorkflowDraftComparison({
        comparison: storeCopyComparison,
        title: t('workflows.save.compare'),
        testIDPrefix: 'workflow-editor-store-update',
        focusReturnRef: storeCopyComparisonFocusReturnRef,
        footer: storeCopyComparisonFooter,
        onRequestClose: () => setStoreCopyComparison(null),
    });
    const matchesAcceptedRevision = useEventCallback((current: Awaited<ReturnType<typeof readWorkflowDefinitionRevision>>) =>
        current !== null && saved?.definitionId === current.definitionId
        && contentScopeKey === accountScopeKey && definitionAccess === current.access
        && pluginJsonValuesEqual(saved.revision, current.revision));
    const hydrationWasPresented = React.useRef(presented);
    React.useEffect(() => {
        const resumed = presented && !hydrationWasPresented.current;
        hydrationWasPresented.current = presented;
        if (!presented || sourceKind !== 'saved' || sourceDefinitionId === null) return;
        // A saved copy owns its new identity; never rehydrate the route's original.
        const accepted = saved !== null && contentScopeKey === accountScopeKey;
        if (accepted && saved.definitionId !== sourceDefinitionId) return;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        let controller: AbortController | null = null;
        let cancelled = false;
        const refresh = (checkAcceptedRevision = false, conflictDiscarded = false) => {
            controller?.abort();
            const attempt = new AbortController();
            controller = attempt;
            void (async () => {
                try {
                    if (checkAcceptedRevision && agentRevision === null && agentSeedId === null) {
                        const current = await readWorkflowDefinitionRevision({
                            definitionId: sourceDefinitionId, accountLifetime: lifetime, signal: attempt.signal,
                        });
                        if (cancelled || attempt.signal.aborted || !lifetime.isCurrent()) return;
                        if (matchesAcceptedRevision(current)) {
                            setHydrationFailure(null);
                            return;
                        }
                    }
                    const result = await getWorkflowDefinition({ definitionId: sourceDefinitionId, accountLifetime: lifetime, signal: attempt.signal });
                    if (cancelled || attempt.signal.aborted || !lifetime.isCurrent()) return;
                    setHydrationFailure(null);
                    setDefinitionAccess(result.access);
                    // Exact reviewed Agent snapshots retain their bytes until a conflict with the saved version
                    // is discarded; otherwise this read supplies access only.
                    if (!conflictDiscarded && (agentRevision !== null || agentSeedId !== null)) return;
                    acceptSavedRevision(result);
                } catch (error) {
                    if (cancelled || attempt.signal.aborted || !lifetime.isCurrent()) return;
                    setHydrationFailure({ error });
                }
            })();
        };
        hydrationRefreshRef.current = refresh;
        const unsubscribe = accepted ? subscribeHomeAccountChange(event => {
            if (affectsSelectedWorkflowDefinition(event, lifetime, sourceDefinitionId)) {
                refresh(shouldCheckWorkflowDefinitionRevisionOnPush(event));
            }
        }, { serverIds: [lifetime.scope.serverId], reconnect: 'refresh' }) : () => {};
        if (!accepted || agentRevision !== null || agentSeedId !== null || resumed) refresh(accepted && resumed);
        return () => {
            cancelled = true;
            controller?.abort();
            unsubscribe();
            if (hydrationRefreshRef.current === refresh) hydrationRefreshRef.current = null;
        };
    }, [accountLifetime, accountScopeKey, agentRevision, agentSeedId, contentScopeKey, presented, saved?.definitionId, sourceDefinitionId, sourceKind]);
    React.useEffect(() => {
        if (!agentRevision || !activeAccountScope || agentRevision.definitionId !== editableDefinitionId) return;
        const key = `${accountScopeKey}:${agentRevision.definitionId}:${agentRevision.revision.headerVersion}:${agentRevision.revision.bodyVersion}`;
        if (observedAgentRevisionRef.current === key) return;
        observedAgentRevisionRef.current = key;
        acceptSavedRevision(agentRevision, agentRevision.changedBlockIds);
    }, [accountScopeKey, activeAccountScope, agentRevision, description, draftStore, editableDefinitionId, routeDraftDirty, savePending, saved]);
    /**
     * The one save status (B1): the host's save owner is the only thing that
     * knows whether this draft is kept. Only an empty new draft is "Not saved yet";
     * seeded content also needs its first Save, even without a local edit.
     * The receipt reflects the accepted snapshot, so an edit made while saving
     * is not marked saved.
     */
    const { undoLabel: discardUndoLabel } = useWorkflowEditorHistoryLabels(history.controls);
    // Contextual Agent defaults alone do not populate the empty editor.
    // Compare content, not seed kinds: imports and plugin copies use this same owner.
    const emptyDraftRef = React.useRef<Readonly<{
        draftId: string;
        defaults: WorkflowEditorDraft['defaults'];
        draft: WorkflowEditorDraft;
    }> | null>(null);
    const hasDescription = description.trim().length > 0;
    const isSaved = saved !== null;
    const selectDraftIsEmpty = React.useCallback((value: WorkflowEditorDraft | null) => {
        if (value === null) return true;
        if (isSaved || hasDescription) return false;
        if (value.name.length > 0 || value.inputs.length > 0 || value.blocks.length !== 1
            || value.captureProvenance !== undefined || value.observationFingerprint !== undefined) {
            return false;
        }
        const first = value.blocks[0]!;
        if (first.kind !== 'step'
            || (first.name !== undefined && first.name.length > 0)
            || first.document.text.length > 0
            || first.document.references.length > 0
            || first.document.attachments.length > 0
            || first.input.length > 0) {
            return false;
        }
        let cached = emptyDraftRef.current;
        if (cached === null || cached.draftId !== value.draftId || cached.defaults !== value.defaults) {
            cached = {
                draftId: value.draftId,
                defaults: value.defaults,
                draft: createWorkflowEditorDraft({ draftId: value.draftId, defaults: value.defaults }),
            };
            emptyDraftRef.current = cached;
        }
        return workflowEditorSnapshotsEqual(value, cached.draft);
    }, [hasDescription, isSaved]);
    const draftIsEmpty = useWorkflowEditorSelector(draftStore, selectDraftIsEmpty);
    const onChangeTriggerDraft = useEventCallback((next: React.ComponentProps<typeof WorkflowTriggerSection>['draft']) => {
        return editMountedDraft({ expectedDraftRevision: history.getRevision(), settings: { triggers: triggers.captureSnapshot(next) } }, t('workflows.editor.history.triggers'));
    });
    const readLatestChange = history.readLatestChange;
    const saveStatus = React.useMemo((): WorkflowSaveStatusState => {
        if (cancelAutomationCheck !== null) return { kind: 'checkingAutomations', onCancel: cancelAutomationCheck };
        if (savePending) return { kind: 'saving' };
        if (saveFailure !== undefined && routeDraftDirty) {
            if (saveFailure === null || typeof saveFailure === 'string') return { kind: 'failed', reason: saveFailure };
            const recovery = saveFailure.recovery;
            return { kind: 'failed', reason: saveFailure.message, ...(recovery === undefined ? {} : {
                recovery: {
                    label: recovery.label,
                    onPress: () => {
                        const next = recovery.readDraftWithCurrentTurn();
                        if (!next) {
                            setSaveFailure({ ...saveFailure, message: t('automations.exactTurn.unavailable') });
                            return;
                        }
                        if (onChangeTriggerDraft(next).status === 'applied') {
                            setSaveFailure(undefined);
                        }
                    },
                },
            }) };
        }
        if (routeDraftDirty) return { kind: 'unsaved' };
        if (saved === null) return { kind: draftIsEmpty ? 'notSaved' : 'unsaved' };
        // Discard asks no confirmation; while its history entry is the one Undo would reverse, the
        // status says the edits went (DESIGN-9 N44) so the Undo beside it is plainly the way back.
        const discarded = discardUndoLabel !== null && discardUndoLabel === t('common.discardChanges');
        // The Home push and Agent receipt can arrive in either order. The exact
        // adopted draft identifies their edit in the existing Undo history.
        const change = savedByAgent ? readLatestChange() : undefined;
        const comparison = change !== undefined && change.after.draft === savedDraftRef.current
            && agentRevision?.definitionId === saved.definitionId && pluginJsonValuesEqual(agentRevision.revision, saved.revision)
            ? { localDraft: change.before.draft, localDescription: change.before.description,
                currentDraft: change.after.draft, currentDescription: change.after.description, currentRevision: saved.revision,
                savedBy: agentRevision.savedBy, savedAt: agentRevision.savedAt }
            : undefined;
        return { kind: 'saved', savedAtMs, ...(savedByAgent ? { byAgent: true } : {}), ...(discarded ? { discarded: true } : {}),
            ...(comparison === undefined ? {} : { agentComparison: comparison }) };
    }, [agentRevision, cancelAutomationCheck, discardUndoLabel, draftIsEmpty, readLatestChange, routeDraftDirty, saveFailure, savePending,
        saved, savedAtMs, savedByAgent, onChangeTriggerDraft]);

    /**
     * Re-run the edited draft from the debugged occurrence, reusing eligible results through Run admission.
     */
    const rerunDebuggedStep = React.useCallback(async () => {
        const draft = draftStore.get();
        const lifetime = accountLifetime;
        if (debugRunSeed === null || debugRun === null || saved === null || draft === null || lifetime === null
            || rerunFromHere.isPending(rerunFromHere.pendingRunId ?? '')) return;
        const retainedSource = rerunFromHere.retainedRequest?.input.source;
        const definition = retainedSource === undefined ? validateWorkflowEditorDraft(draft).normalizedDefinition : undefined;
        const source = retainedSource ?? (definition === undefined ? undefined : {
            kind: 'inline' as const,
            sourceArtifactId: saved.definitionId,
            definition: toRunDefinition(definition),
            replay: { runId: debugRun.runId, intent: 'from_occurrence' as const,
                fromOccurrencePath: debugRun.fromOccurrencePath, sourceAttemptId: debugRun.sourceAttemptId,
                ...(routeDraftDirty ? {} : { targetRevision: saved.revision }) },
        });
        if (source === undefined) return;
        const sourceIsCurrent = captureSourceGeneration();
        const isCurrent = () => lifetime.isCurrent() && sourceIsCurrent();
        let admitted: Awaited<ReturnType<typeof rerunFromHere.runNow>>;
        try {
            admitted = await rerunFromHere.runNow({
                runId: rerunFromHere.pendingRunId ?? randomUUID(),
                executionTarget: debugRunSeed.executionTarget ?? undefined,
                project: debugRunSeed.project,
                inputs: debugRunSeed.inputs,
                source,
                isInvocationCurrent: isCurrent,
                refusal: 'inline',
            });
        } catch (cause) {
            if (isCurrent()) Modal.alert(t('common.error'), formatWorkflowProblemMessage(cause));
            return;
        }
        if (admitted === null || !isCurrent()) return;
        router.pushRetainingCurrent(createWorkflowRunRoute(admitted.run.id, lifetime.scope.serverId) as never);
    }, [accountLifetime, captureSourceGeneration, debugRun, debugRunSeed, draftStore, rerunFromHere, routeDraftDirty, router, saved]);
    const rerunPending = rerunFromHere.isPending(rerunFromHere.pendingRunId ?? '');
    const selectDebugOccurrence = (occurrence: WorkflowDebugOccurrence) => {
        if (debugRunSeed === null || rerunFromHere.hasUnsettledAdmission(rerunFromHere.pendingRunId ?? '')) return;
        setSelectedDebugOccurrence({ seed: debugRunSeed, occurrence });
        rerunFromHere.clearRefusal();
    };

    const requestPageSave = React.useCallback(async (): Promise<boolean> => {
        editorCommandsRef.current?.save();
        return false;
    }, []);
    const collectionHref = teamCreation ? teamSharedKindPath(teamCreation, 'workflows') : '/workflows';
    const leaveEditor = React.useCallback(() => {
        if (router.canGoBack()) router.back();
        else router.replace(collectionHref as never);
    }, [collectionHref, router]);
    const { reset: resetHistory } = history;
    const { captureSnapshot: captureTriggerSnapshot, setDraft: setTriggerDraft, updateIncomplete: updateIncompleteTriggers, starting: startingTriggers } = triggers;
    const discardDepartingDraft = React.useCallback(() => {
        const baseline = savedDraftRef.current ?? initialDraftBaselineRef.current;
        const before = snapshotRef.current;
        void clearDeviceDraft();
        if (baseline === null || before === null) return;
        // A retained workspace tab outlives its departure. Discard must retire
        // the host's edits and recovery history, not only the guard's dirty ref.
        snapshotRef.current = { ...before, draft: baseline, description: savedDescriptionRef.current,
            projectTarget: savedProjectTargetRef.current,
            triggers: captureTriggerSnapshot(startingTriggers.draft), incompleteTriggers: startingTriggers.incomplete };
        setDraft(baseline);
        setDescription(savedDescriptionRef.current);
        setProjectTarget(savedProjectTargetRef.current);
        setExecutionTarget(savedExecutionTargetRef.current);
        setTriggerDraft(startingTriggers.draft);
        updateIncompleteTriggers(() => startingTriggers.incomplete);
        resetHistory();
        setSelection(EMPTY_WORKFLOW_EDITOR_VIEW_STATE);
        setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS);
        setSaveConflict(null);
        setSaveFailure(undefined);
        setRetargetFailed(false);
    }, [captureTriggerSnapshot, clearDeviceDraft, resetHistory, setTriggerDraft, startingTriggers, updateIncompleteTriggers]);
    const captureDraftDecisionCurrentness = React.useCallback(() => {
        const lifetime = accountLifetime;
        const sourceIsCurrent = captureSourceGeneration();
        const draftId = snapshotRef.current?.draft.draftId;
        return () => (lifetime?.isCurrent() ?? true) && sourceIsCurrent()
            && snapshotRef.current?.draft.draftId === draftId;
    }, [accountLifetime, captureSourceGeneration]);
    // The Artifact can be acknowledged before placement/triggers finish. A
    // pending Save still owns the draft even when its definition looks clean.
    // Discard and ordinary Back share the host's unsaved-draft decision.
    const draftNavigation = useUnsavedDraftNavigationGuard({
        navigation,
        isDirty: routeDraftDirty || savePending,
        onSave: requestPageSave,
        onDiscard: discardDepartingDraft,
        onLeave: leaveEditor,
        captureDecisionCurrentness: captureDraftDecisionCurrentness,
        tag: 'WorkflowEditorHostScreen.beforeRemove',
    });
    const handleDelete = React.useCallback(async () => {
        if (!canEditDefinition || saved === null || deletePendingRef.current) return;
        const lifetime = accountLifetime;
        if (lifetime === null) return;
        const sourceIsCurrent = captureSourceGeneration();
        const savedTitle = savedDraftRef.current?.name;
        deletePendingRef.current = true;
        const controller = new AbortController();
        deleteAbortRef.current = controller;
        const retirement = lifetime.onRetire(() => {
            controller.abort();
            if (!sourceIsCurrent()) return;
            deletePendingRef.current = false;
            setDeletePending(false);
        });
        try {
            // The delete Action owns the order (this workflow's triggers first, 03 §5.5).
            await deleteWorkflowDefinition({ definitionId: saved.definitionId,
                ...(savedTitle === undefined ? {} : { title: savedTitle }),
                signal: controller.signal, accountLifetime,
                onTransportIssued: () => {
                    if (lifetime.isCurrent() && sourceIsCurrent()) setDeletePending(true);
                } });
            if (!lifetime.isCurrent() || !sourceIsCurrent()) return;
            // Nothing is left to keep: leave without the unsaved-draft prompt.
            draftNavigation.allowSavedNavigation();
            await clearDeviceDraft();
            savedDraftRef.current = null;
            initialDraftBaselineRef.current = null;
            setDraft(null);
            router.replace('/workflows' as never);
        } catch (error) {
            if (lifetime.isCurrent() && sourceIsCurrent()) {
                if (error instanceof WorkflowActionError && isActionApprovalDeclinedErrorCode(error.rawCode)) return;
                await Modal.alert(t('workflows.page.deleteFailedTitle'), formatWorkflowProblemMessage(error));
            }
        } finally {
            retirement.dispose();
            if (deleteAbortRef.current === controller) deleteAbortRef.current = null;
            if (lifetime.isCurrent() && sourceIsCurrent()) {
                deletePendingRef.current = false;
                setDeletePending(false);
            }
        }
    }, [accountLifetime, canEditDefinition, captureSourceGeneration, clearDeviceDraft, draftNavigation.allowSavedNavigation, router, saved]);

    /**
     * Discard changes on a saved workflow (DESIGN-9 N44): the edits go, the saved version comes back
     * and the page stays. It is one labelled history entry, so Undo brings the edits back.
     */
    const { record: recordHistory } = history;
    const handleDiscardChanges = React.useCallback(async (): Promise<WorkflowDraftMutationResultV1> => {
        if (!canEditDefinition) return { status: 'refused', reason: 'workflow_draft_read_only' };
        if (saved === null || savedDraftRef.current === null) return { status: 'unavailable' };
        const lifetime = accountLifetime;
        if (!lifetime?.isCurrent()) return { status: 'unavailable' };
        const before = snapshotRef.current;
        if (before === null) return { status: 'refused', reason: 'draft_retired' };
        // After a conflict the saved version is the one saved elsewhere, so one Undo spans the whole discard.
        if (saveConflict?.currentDraft) {
            savedDraftRef.current = { ...saveConflict.currentDraft, draftId: before.draft.draftId };
            savedDescriptionRef.current = saveConflict.currentDescription ?? '';
        }
        const savedDraft = savedDraftRef.current;
        const after = {
            ...before,
            draft: savedDraft,
            description: savedDescriptionRef.current,
            projectTarget: savedProjectTargetRef.current,
            executionTarget: savedExecutionTargetRef.current,
            triggers: captureTriggerSnapshot(EMPTY_WORKFLOW_TRIGGER_DRAFT),
            incompleteTriggers: EMPTY_WORKFLOW_TRIGGER_INCOMPLETE,
        };
        recordHistory(before, after, t('common.discardChanges'));
        snapshotRef.current = after;
        setTriggerDraft(EMPTY_WORKFLOW_TRIGGER_DRAFT);
        updateIncompleteTriggers(() => EMPTY_WORKFLOW_TRIGGER_INCOMPLETE);
        setDraft(savedDraft);
        setDescription(savedDescriptionRef.current);
        setProjectTarget(savedProjectTargetRef.current);
        setExecutionTarget(savedExecutionTargetRef.current);
        setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS);
        setSaveFailure(undefined);
        setSaveConflict(null);
        await clearDeviceDraft();
        // The next save must start from that version's revision, not from the one the conflict refused.
        if (saveConflict !== null) hydrationRefreshRef.current?.(false, true);
        return { status: 'applied', draftRevision: history.getRevision() };
    }, [accountLifetime, canEditDefinition, captureTriggerSnapshot, clearDeviceDraft, recordHistory, saveConflict, saved, setTriggerDraft, updateIncompleteTriggers]);

    // Both native settings controls and admitted Actions author one revisioned snapshot.
    const editMountedDraft = (edit: Readonly<{
        expectedDraftRevision: number;
        ops?: WorkflowDraftEditInputV1['ops'];
        settings?: Partial<Omit<WorkflowEditorSnapshot, 'draft'>>;
        triggerEdit?: WorkflowDraftEditInputV1['triggerEdit'];
    }>, label: string, committed = true): WorkflowDraftMutationResultV1 => {
        if (!canManagePersonalTriggers || (!canEditDefinition
            && ((edit.ops?.length ?? 0) > 0 || edit.settings?.description !== undefined))) {
            return { status: 'refused', reason: 'workflow_draft_read_only' };
        }
        const current = snapshotRef.current;
        if (!current) return { status: 'unavailable' };
        const revision = history.getRevision();
        if (edit.expectedDraftRevision !== revision) return { status: 'refused', reason: 'stale_draft_revision', draftRevision: revision };
        const result = applyWorkflowDefinitionEditsV1(current.draft, edit.ops ?? []);
        if (!result.ok) return { status: 'refused', reason: result.issue.code, draftRevision: revision };
        let settings = edit.settings;
        if (edit.triggerEdit !== undefined) {
            const { clientId } = edit.triggerEdit;
            const incomplete = current.incompleteTriggers;
            if (edit.triggerEdit.kind !== 'removeAdded') {
                if (current.triggers.rows.some(row => row.identity.clientId === clientId)
                    || incomplete.pending.some(row => row.clientId === clientId)) {
                    return { status: 'refused', reason: 'invalid_trigger_snapshot', draftRevision: revision };
                }
                const row = edit.triggerEdit.kind === 'stageMachineEvent'
                    ? { clientId, when: { kind: 'pluginEvent' as const, value: null }, nativeEvent: edit.triggerEdit.nativeEvent }
                    : { clientId, when: { kind: 'pluginEvent' as const, value: null, eventRef: DEPLOYMENT_RECEIPT_EVENT_REFS_V1.failed },
                        deploymentEvent: edit.triggerEdit.deploymentEvent };
                settings = { ...settings, incompleteTriggers: { ...incomplete, pending: [...incomplete.pending, row] } };
            } else {
                const pending = incomplete.pending.filter(row => row.clientId !== clientId);
                if (pending.length !== incomplete.pending.length) {
                    settings = { ...settings, incompleteTriggers: { ...incomplete, pending } };
                } else {
                    const rows = current.triggers.rows.filter(row => row.identity.triggerId !== undefined || row.identity.clientId !== clientId);
                    if (rows.length !== current.triggers.rows.length) {
                        settings = { ...settings, triggers: { ...current.triggers, rows } };
                    }
                }
            }
        }
        // Restore validates unavailable private trigger content before recording history
        // or applying the definition and other settings, preserving atomic rejection.
        try {
            if (settings?.triggers !== undefined) {
                const restored = triggers.restoreSnapshot(settings.triggers, 'edit');
                if (restored === null) return { status: 'refused', reason: 'draft_retired', draftRevision: revision };
                settings = { ...settings, triggers: restored };
            }
            if (settings?.projectTarget !== undefined && edit.settings?.triggers === undefined) {
                settings = { ...settings, triggers: triggers.followWhere(settings.triggers ?? current.triggers,
                    current.projectTarget, settings.projectTarget) };
            }
        } catch (error) {
            return { status: 'refused', reason: error instanceof WorkflowTriggerSnapshotRestoreError
                ? error.code : 'invalid_trigger_snapshot', draftRevision: revision };
        }
        let nextDraft = result.draft;
        if (settings?.triggers !== undefined) {
            const previousTriggers = new Map(current.triggers.rows.map(row => [row.identity.clientId, row.trigger]));
            const selectedEvent = settings.triggers.rows.find(row => row.trigger?.kind === 'pluginEvent'
                && !pluginJsonValuesEqual(row.trigger, previousTriggers.get(row.identity.clientId)));
            if (selectedEvent?.trigger?.kind === 'pluginEvent') {
                nextDraft = bindPullRequestReviewSourceEventV1(nextDraft, selectedEvent.trigger.eventRef);
            }
        }
        const resultSelected = edit.ops?.some(op => op.kind === 'set_final_output') === true;
        if (!changeSnapshot({ draft: nextDraft, ...settings }, label, committed, resultSelected)) {
            return { status: 'unchanged', draftRevision: revision };
        }
        const incompleteTriggers = settings?.incompleteTriggers;
        if (incompleteTriggers !== undefined) updateIncompleteTriggers(() => incompleteTriggers);
        if (settings?.description !== undefined) setDescription(settings.description);
        if (settings?.projectTarget !== undefined) setProjectTarget(settings.projectTarget);
        if (settings?.executionTarget !== undefined) setExecutionTarget(settings.executionTarget);
        setHighlightedBlockIds(result.changedBlockIds);
        return { status: 'applied', draftRevision: history.getRevision(), changedBlockIds: [...result.changedBlockIds] };
    };

    const mountedDraftActions: WorkflowMountedDraftActions = {
        getSnapshot: () => {
            const current = snapshotRef.current;
            const scope = authoringHost.sessionBindingScope;
            if (!current || !scope) return null;
            const validation = validateWorkflowEditorDraft(current.draft, { triggerEvents: triggers.triggerEvents });
            return WorkflowMountedDraftV1Schema.parse({ scope, draftId: current.draft.draftId, name: current.draft.name,
                definition: projectNativeJsonValueForTransport(buildWorkflowDefinitionCandidate(current.draft)),
                blockLabels: walkWorkflowBlocks(current.draft.blocks).map(block => ({ id: block.id, label: workflowBlockReferenceLabel(block) })),
                settings: { description: current.description, projectTarget: current.projectTarget,
                    executionTarget: current.executionTarget, triggers: projectNativeJsonValueForTransport(current.triggers) },
                incompleteTriggers: projectWorkflowDraftIncompleteTriggers(current.incompleteTriggers),
                ...(saveConflict === null ? {} : { saveConflict: {
                    currentRevision: saveConflict.currentRevision,
                    currentDraft: saveConflict.currentDraft === null ? null : {
                        name: saveConflict.currentDraft.name,
                        definition: projectNativeJsonValueForTransport(buildWorkflowDefinitionCandidate(saveConflict.currentDraft)),
                    },
                } }),
                validationIssues: validation.issues, dirty: readDraftDirty(current.draft, current.description), draftRevision: history.getRevision() });
        },
        execute: async (actionId, input, signal, caller) => {
            if (signal?.aborted) return { status: 'refused', reason: 'cancelled' };
            if (actionId === WORKFLOW_AUTHORING_ACTION_ID.draftSave) {
                const asCopy = typeof input === 'object' && input !== null && 'asCopy' in input && input.asCopy === true;
                return await handleSave(caller, asCopy, { signal, operationProgress: caller?.operationProgress });
            }
            if (actionId === WORKFLOW_AUTHORING_ACTION_ID.draftDiscard) {
                if (!canEditDefinition) return { status: 'refused', reason: 'workflow_draft_read_only' };
                return saved !== null ? await handleDiscardChanges()
                    : await draftNavigation.requestLeaveAndWait() ? { status: 'applied' } : { status: 'refused', reason: 'cancelled' };
            }
            const current = snapshotRef.current;
            if (!current) return { status: 'unavailable' };
            const revision = history.getRevision();
            if (actionId === WORKFLOW_AUTHORING_ACTION_ID.draftEdit) {
                const parsed = WorkflowDraftEditInputV1Schema.safeParse(input);
                if (!parsed.success) return { status: 'refused', reason: 'invalid_parameters' };
                const changesTriggers = parsed.data.settings?.triggers !== undefined || parsed.data.triggerEdit !== undefined;
                const label = changesTriggers && !parsed.data.ops?.length
                    ? t('workflows.editor.history.triggers') : t('workflows.editor.history.agent');
                return editMountedDraft(parsed.data, label);
            }
            if (!canEditDefinition) return { status: 'refused', reason: 'workflow_draft_read_only' };
            try {
                if (actionId === WORKFLOW_AUTHORING_ACTION_ID.draftUndo) history.controls.undo();
                else if (actionId === WORKFLOW_AUTHORING_ACTION_ID.draftRedo) history.controls.redo();
                else return { status: 'unavailable' };
            } catch (error) {
                return { status: 'refused', reason: error instanceof WorkflowTriggerSnapshotRestoreError
                    ? error.code : 'history_restore_failed', draftRevision: history.getRevision() };
            }
            return { status: history.getRevision() === revision ? 'unchanged' : 'applied', draftRevision: history.getRevision() };
        },
    };
    /** The name the menu shares, read when chosen: a rename does not rebuild the menu. */
    const readShareName = React.useCallback(() => draftStore.get()?.name.trim() ?? '', [draftStore]);
    const editWithAgent = React.useCallback(async () => {
        if (!canEditDefinition || saved === null) return;
        const recordRef = workflowSideChatRecord(saved.definitionId);
        const sourceIsCurrent = captureSourceGeneration();
        const isCurrent = () => sourceIsCurrent() && (accountLifetime?.isCurrent() ?? true);
        if (pinnedAuthoringSession && sideChat) {
            const { sessionId, serverId } = pinnedAuthoringSession;
            const result = await openSideChatFromUi(executeSideChatAction, { sessionId, serverId }, {
                expectedAccountId: accountLifetime?.scope.accountId,
            }, recordRef);
            if (isSideChatOpenPresented(result) || !isCurrent()) return;
            if (result.status === 'unavailable' && result.reason !== 'not_found') {
                presentSideChatOpenResult(result);
                return;
            }
        }
        return openAgentAuthoring(buildWorkflowAgentAuthoringSeed({
            kind: 'edit',
            name: savedDraftRef.current?.name ?? readShareName(),
            definitionId: saved.definitionId,
            revision: saved.revision,
        }), { recordRef, onCreated: onAgentSessionCreated });
    }, [accountLifetime, canEditDefinition, captureSourceGeneration, onAgentSessionCreated,
        executeSideChatAction, openAgentAuthoring, pinnedAuthoringSession, readShareName, saved, sideChat]);
    React.useEffect(() => {
        // The guard must receive the accepted draft and trigger snapshot before
        // replacement. Edits made during Save stay here until they are saved.
        if (savedRouteId === null || sourceKind !== 'new' || savePending) return;
        if (routeDraftDirty) {
            // Later edits did not join this accepted Save. Only a subsequent
            // clean Save may authorize its in-place route promotion.
            setSavedRouteId(null);
            return;
        }
        // Create and saved URLs share one dynamic native screen. Change its
        // parameter, not its screen key, so the accepted editor stays mounted.
        if (nativeEditorRoute) router.setParams({ id: savedRouteId });
        else router.replace(createWorkflowDefinitionRoute(savedRouteId, props.accountLifetime?.scope.serverId) as never);
    }, [nativeEditorRoute, routeDraftDirty, router, savePending, savedRouteId, sourceKind, accountLifetime]);
    const handleCopyTo: PageHeaderMenuAction['onSelect'] = React.useCallback((intent) => {
        const lifetime = accountLifetime;
        if (saved === null || !accessResolved || savePending || !lifetime?.isCurrent()) return;
        const sourceIsCurrent = captureSourceGeneration();
        const isCurrent = () => lifetime.isCurrent() && sourceIsCurrent();
        const creates = new Map<string | undefined, Pick<Parameters<typeof createWorkflowDefinition>[0], 'definitionId' | 'definition'>>();
        showArtifactCopyDestinationSheet({ scope: lifetime.scope, copy: async (owner, action) => {
            if (!isCurrent()) return false;
            const key = owner?.teamId;
            try {
                let create = creates.get(key);
                if (!create) {
                    const definition = await prepareTeamArtifactDraft({
                        body: saved.definition, owner, scope: lifetime.scope, collect: collectWorkflowTeamReferencesV1,
                        // Leaving out the Role that chose the Agent leaves a Step without one: say so here, before the create refuses it.
                        parse: value => {
                            const checked = validateWorkflowDefinition(value);
                            if (!checked.valid || !checked.normalizedDefinition) throw new Error('workflow_definition_invalid');
                            return checked.normalizedDefinition;
                        }, isCurrent, signal: action.getSignal(),
                    });
                    if (!definition) return false;
                    create = { definitionId: randomUUID(), definition };
                    creates.set(key, create);
                }
                const copied = await createWorkflowDefinition({ ...create, owner,
                    metadata: { ...saved.metadata, title: t('workflows.copyName', { name: saved.metadata.title }) },
                    accountLifetime: lifetime });
                if (!isCurrent()) return false;
                router.push(createWorkflowDefinitionRoute(copied.definitionId, lifetime.scope.serverId) as never);
                return true;
            } catch (error) {
                if (isCurrent()) void Modal.alert(t('common.error'), formatWorkflowProblemMessage(error));
                return false;
            }
        } }, intent?.anchor);
    }, [accountLifetime, accessResolved, captureSourceGeneration, router, saved, savePending]);
    const menuActions = React.useMemo((): readonly PageHeaderMenuAction[] => {
        const actions: PageHeaderMenuAction[] = [];
        if (saved !== null && activeAccountScope) actions.push({ id: 'mentionInComposer', title: t('entityDragDrop.composer.mentionInComposer'),
            testID: 'workflow-editor-menu-mention-in-composer',
            onSelect: async () => { await mention({ kind: 'workflow', scope: activeAccountScope, workflowId: saved.definitionId }, readShareName() || t('workflows.page.untitled')); } });
        if (saved !== null && accessResolved) actions.push({ id: 'copyTo', title: t('artifacts.browser.actions.copyTo'),
            testID: 'workflow-editor-menu-copy-to', opensChooser: true, disabled: savePending,
            onSelect: handleCopyTo });
        if (saved !== null && currentStoreCopyUpdate !== null) {
            if (currentStoreCopyUpdate.state === 'update_available' || currentStoreCopyUpdate.state === 'needs_choice') {
                if (currentStoreCopyUpdate.state === 'needs_choice') actions.push({ id: 'storeUpdateKeepSeparate',
                    title: t('common.keep'), testID: 'workflow-editor-menu-store-update-keep-separate',
                    disabled: !canEditDefinition || routeDraftDirty || storeCopyUpdatePending,
                    loading: storeCopyUpdatePending, onSelect: () => applyStoreCopyUpdate('copy_separate') });
                if (currentStoreCopyUpdate.state === 'needs_choice') actions.push({ id: 'storeUpdate', title: t('common.update'), testID: 'workflow-editor-menu-store-update',
                    disabled: !canEditDefinition || routeDraftDirty || storeCopyUpdatePending,
                    loading: storeCopyUpdatePending, onSelect: () => applyStoreCopyUpdate('replace') });
            } else if (currentStoreCopyUpdate.state === 'restricted' || currentStoreCopyUpdate.state === 'removed'
                || currentStoreCopyUpdate.state === 'unreachable') {
                actions.push({ id: 'storeUpdateUnavailable', title: t('common.update'),
                    testID: 'workflow-editor-menu-store-update-unavailable', disabled: true,
                    subtitle: 'failure' in currentStoreCopyUpdate && currentStoreCopyUpdate.failure
                        ? formatWorkflowProblemMessage(currentStoreCopyUpdate.failure)
                        : ('reason' in currentStoreCopyUpdate ? currentStoreCopyUpdate.reason : undefined) ?? t('common.unavailable'),
                    onSelect: () => {} });
            }
        }
        // A saved workflow is an Artifact; Share opens the one document share sheet (07 S7/S8, INT I2).
        if (saved !== null) {
            // Wide layouts carry Edit with an agent as the header's quiet action instead (07 §3).
            if (canEditDefinition && !detailsPaneAvailable) actions.push({ id: 'agent', title: t('workflows.authoring.edit'), testID: 'workflow-editor-menu-agent',
                onSelect: async () => { await editWithAgent(); } });
            actions.push({
                id: 'share',
                title: t('workflows.destination.rowMenu.share'),
                testID: 'workflow-editor-menu-share',
                onSelect: (intent) => showDocumentShareSheet({
                    anchor: intent?.anchor,
                    kind: 'workflow-definition.v1',
                    ...(activeAccountScope ? { scope: activeAccountScope } : {}),
                    artifactId: saved.definitionId,
                    name: readShareName() || t('workflows.page.untitled'),
                    subtitle: savedDraftRef.current
                        ? t('workflows.examples.stepCount', { count: countWorkflowStepsV1(savedDraftRef.current.blocks) }) : undefined,
                    linkPath: createWorkflowDefinitionRoute(saved.definitionId, props.accountLifetime?.scope.serverId),
                    // "Send a copy instead" is the existing JSON export (INT I2).
                    onSendCopy: () => editorCommandsRef.current?.exportJson(),
                }),
            });
        }
        actions.push({
            id: 'export',
            title: t('workflows.exportJson'),
            testID: 'workflow-editor-menu-export',
            onSelect: () => editorCommandsRef.current?.exportJson(),
        });
        actions.push({ id: 'copyYaml', title: t('workflows.copyYaml'), testID: 'workflow-editor-menu-copy-yaml',
            onSelect: () => handleCopyDocument('yaml') });
        actions.push({ id: 'copyJson', title: t('workflows.copyJson'), testID: 'workflow-editor-menu-copy-json',
            onSelect: () => handleCopyDocument('json') });
        if (canEditDefinition) actions.push({ id: 'paste', title: t('workflows.pasteWorkflow'), testID: 'workflow-editor-menu-paste',
            onSelect: handlePasteWorkflow });
        if (canEditDefinition && saved !== null && accountLifetime) actions.push({
            id: 'copyToRepository',
            title: t('workflows.destination.repository.copy'),
            testID: 'workflow-editor-menu-copy-to-repository',
            disabled: routeDraftDirty || savePending,
            onSelect: () => showWorkflowRepositoryCopySheet({ definitionId: saved.definitionId, lifetime: accountLifetime }),
        });
        // Destructive operations close the menu, never open it (DESIGN-9 N46), as a group of their own.
        if (saved === null && canEditDefinition) actions.push({ id: 'discard', title: t('common.discard'),
            testID: 'workflow-editor-menu-discard', disabled: savePending, destructive: true, category: 'remove',
            onSelect: () => presentDraftCommand(WORKFLOW_AUTHORING_ACTION_ID.draftDiscard, t('common.discard')) });
        if (canEditDefinition && saved !== null && routeDraftDirty) actions.push({ id: 'discardChanges',
            title: t('common.discardChanges'), testID: 'workflow-editor-menu-discard-changes', disabled: savePending,
            destructive: true, category: 'remove', onSelect: () => presentDraftCommand(WORKFLOW_AUTHORING_ACTION_ID.draftDiscard, t('common.discardChanges')) });
        if (canEditDefinition && saved !== null) {
            actions.push({
                id: 'delete',
                title: t('workflows.page.deleteWorkflow'),
                testID: 'workflow-editor-menu-delete',
                destructive: true, category: 'remove',
                disabled: deletePending,
                onSelect: () => handleDelete(),
            });
        }
        return actions;
    }, [accountLifetime, activeAccountScope, accessResolved, applyStoreCopyUpdate, canEditDefinition, compareStoreCopyUpdate, detailsPaneAvailable,
        editWithAgent, handleCopyDocument, handleDelete, handleCopyTo, handlePasteWorkflow, mention, presentDraftCommand, readShareName,
        currentStoreCopyUpdate, routeDraftDirty, savePending, deletePending, saved, storeCopyUpdatePending]);

    React.useEffect(() => {
        if (props.source.kind !== 'new' || props.source.requestImport !== true || importRequestedRef.current) return;
        importRequestedRef.current = true;
        if (props.source.importFromLink === true) openWorkflowText(async () => takeWorkflowImportLink());
        else handleImportJson();
    }, [handleImportJson, openWorkflowText, props.source]);

    const onTriggerEditSeedApplied = useEventCallback<Parameters<NonNullable<React.ComponentProps<typeof WorkflowTriggerSection>['onEditSeedApplied']>>, void>((trigger, seed) => {
        const current = snapshotRef.current;
        if (current) snapshotRef.current = { ...current, triggers: triggers.captureSnapshot(undefined, {
            triggerId: seed.triggerId, revision: seed.expectedTriggerRevision, trigger,
        }) };
    });
    // More settings' Priority, Concurrency limit, and Q11 Post a summary are the trigger set's context: one trigger-draft edit, one Undo step.
    const onChangeTriggerDispatch = useEventCallback((patch: Pick<WorkflowTriggerSetContextDraft, 'priority' | 'maxActiveRuns'>) => {
        onChangeTriggerDraft(editWorkflowTriggerDraft(triggers.readDraft(), { kind: 'setContext', context: patch }));
    });
    const offerRemovalUndo = useEventCallback((title: string, restore: (current: WorkflowEditorSnapshot) => void) => {
        const draftId = snapshotRef.current?.draft.draftId;
        if (draftId === undefined || !accountLifetime?.isCurrent()) return;
        const sourceIsCurrent = captureSourceGeneration();
        publishPresentationNotice({
            key: `workflow-draft-removal:${draftId}`,
            severity: 'info',
            message: t('workflows.editor.removedBlock', { block: title }),
            emphasis: title,
            undo: { label: t('workflows.editor.undo'), run: () => {
                const current = snapshotRef.current;
                if (sourceIsCurrent() && accountLifetime.isCurrent() && current?.draft.draftId === draftId) restore(current);
            } },
        });
    });
    const restoreRemovedBlock = useEventCallback((current: WorkflowEditorSnapshot, removal: WorkflowBlockRemoval) => {
        if (!canEditDefinition) return;
        const draft = restoreWorkflowBlock(current.draft, removal);
        changeSnapshot({ draft }, t('workflows.editor.undo'));
    });
    const onBlockRemoved = useEventCallback((removal: WorkflowBlockRemoval) => {
        offerRemovalUndo(workflowBlockReferenceLabel(removal.block), current => restoreRemovedBlock(current, removal));
    });
    const restoreRemovedTrigger = useEventCallback((settings: Partial<Pick<WorkflowEditorSnapshot, 'triggers' | 'incompleteTriggers'>>) => {
        const result = editMountedDraft({ expectedDraftRevision: history.getRevision(), settings }, t('workflows.editor.undo'));
        if (result.status === 'refused') {
            void Modal.alert(t('workflows.editor.undo'), formatWorkflowProblemMessage(new WorkflowActionError({
                message: result.reason, rawCode: result.reason,
            })));
        }
    });
    const onRemoveTriggerRow = useEventCallback<Parameters<NonNullable<React.ComponentProps<typeof WorkflowTriggerSection>['onRemoveRow']>>, void>((row, rowKey, title) => {
        const current = snapshotRef.current;
        if (current === null) return;
        const matchesTrigger = (candidate: WorkflowEditorSnapshot['triggers']['rows'][number]) => row.kind === 'saved'
            ? candidate.identity.triggerId === row.triggerId : candidate.identity.clientId === row.clientId;
        const matchesPending = (candidate: WorkflowEditorSnapshot['incompleteTriggers']['pending'][number]) =>
            row.kind === 'new' && candidate.clientId === row.clientId;
        const triggerIndex = current.triggers.rows.findIndex(matchesTrigger);
        const pendingIndex = current.incompleteTriggers.pending.findIndex(matchesPending);
        const trigger = current.triggers.rows[triggerIndex];
        const pending = current.incompleteTriggers.pending[pendingIndex];
        if (trigger === undefined && pending === undefined) return;
        const { [rowKey]: incompleteEdit, ...remainingEdits } = current.incompleteTriggers.edits;
        const settings = {
            ...(trigger === undefined ? {} : { triggers: triggers.captureSnapshot(removeWorkflowTriggerRow(triggers.readDraft(), row)) }),
            incompleteTriggers: { edits: remainingEdits, pending: current.incompleteTriggers.pending.filter(item => !matchesPending(item)) },
        };
        const result = editMountedDraft({ expectedDraftRevision: history.getRevision(), settings }, t('workflows.editor.history.triggers'));
        if (result.status !== 'applied') return;
        offerRemovalUndo(title, latest => {
            const { pending: latestPending, edits } = latest.incompleteTriggers;
            const rows = latest.triggers.rows;
            if (rows.some(matchesTrigger) || latestPending.some(matchesPending)) return;
            restoreRemovedTrigger({
                ...(trigger === undefined ? {} : { triggers: { ...latest.triggers,
                    rows: [...rows.slice(0, triggerIndex), trigger, ...rows.slice(triggerIndex)],
                } }),
                incompleteTriggers: {
                    pending: pending === undefined ? latestPending
                        : [...latestPending.slice(0, pendingIndex), pending, ...latestPending.slice(pendingIndex)],
                    edits: incompleteEdit === undefined ? edits : { ...edits, [rowKey]: incompleteEdit },
                },
            });
        });
    });
    const companionExecution = useMountedActionExecution(activeAccountScope);
    const editCompanionTrigger = useEventCallback(async (
        patch: Pick<WorkflowDraftEditInputV1, 'triggerEdit'> | { settings: { triggers: JsonValue } },
        title: string,
        caller: Parameters<WorkflowCompanionAddTrigger>[2],
    ) => {
        const current = snapshotRef.current;
        if (current === null || !accountLifetime?.isCurrent()) return false;
        const sourceIsCurrent = captureSourceGeneration();
        try {
            const result = await callWorkflowAction({
                actionId: WORKFLOW_AUTHORING_ACTION_ID.draftEdit, accountLifetime,
                input: { scope: accountLifetime.scope, draftId: current.draft.draftId,
                    expectedDraftRevision: history.getRevision(), ...patch },
                parseResult: parseMountedWorkflowDraftMutation,
                ...(caller ? { context: { ...caller.context, executeChildAction: (actionId, input) =>
                    caller.invocation.execute(companionExecution, actionId, input) } } : {}),
            });
            if (!sourceIsCurrent() || !accountLifetime.isCurrent()) return false;
            if ('status' in result && (result.status === 'applied' || result.status === 'unchanged')) return result.status === 'applied';
            const reason = 'status' in result && result.status === 'refused' ? result.reason : 'workflow_draft_unavailable';
            throw new WorkflowActionError({ message: reason, rawCode: reason });
        } catch (error) {
            if (caller) throw error;
            if (sourceIsCurrent() && accountLifetime.isCurrent()) void Modal.alert(title, formatWorkflowProblemMessage(error));
            return false;
        }
    });
    const onAddTriggerWhen: WorkflowCompanionAddTrigger = useEventCallback(async (when, seed, caller) => {
        const addition = prepareWorkflowTriggerWhenAddition({ draft: triggers.readDraft(), when, seed });
        const patch = addition.kind === 'complete'
            ? { settings: { triggers: projectNativeJsonValueForTransport(triggers.captureSnapshot(addition.draft)) } }
            : addition.row.nativeEvent ? { triggerEdit: { kind: 'stageMachineEvent' as const, clientId: addition.clientId, nativeEvent: addition.row.nativeEvent } }
                : addition.row.deploymentEvent ? { triggerEdit: { kind: 'stageDeploymentEvent' as const, clientId: addition.clientId,
                    deploymentEvent: addition.row.deploymentEvent } } : null;
        if (patch && await editCompanionTrigger(patch, t('workflows.events.addToWorkflow'), caller)) return addition.clientId;
    });
    const canUndoAddedTrigger = React.useCallback((clientId: string) => (
        triggers.draft.adds.some(add => add.clientId === clientId)
        || triggers.incomplete.pending.some(row => row.clientId === clientId)
    ), [triggers.draft.adds, triggers.incomplete.pending]);
    const onUndoAddedTrigger: WorkflowCompanionUndoTrigger = useEventCallback((clientId, caller) =>
        editCompanionTrigger({ triggerEdit: { kind: 'removeAdded', clientId } }, t('workflows.editor.undo'), caller));
    const onChangeIncompleteTriggers = useEventCallback((update: Parameters<typeof triggers.updateIncomplete>[0]) => {
        const current = snapshotRef.current;
        if (current === null) return;
        editMountedDraft({ expectedDraftRevision: history.getRevision(), settings: {
            incompleteTriggers: update(current.incompleteTriggers),
        } }, t('workflows.editor.history.triggers'));
    });
    const triggerIncomplete = React.useMemo(() => ({ state: triggers.incomplete, onChange: onChangeIncompleteTriggers }),
        [triggers.incomplete, onChangeIncompleteTriggers]);
    const startContext = definitionDraftSeed?.startContext;
    const retainedEvent = definitionDraftSeed?.retainedEvent;
    const savedDefinitionId = saved?.definitionId;
    const triggerBodyProps = React.useMemo(() => {
        if (!canManagePersonalTriggers || draftId === null || !accessResolved || contentScopeKey !== accountScopeKey) return null;
        // One trigger owner, two presentations: the When card (Steps) and the When clause (Sentence).
        const section = {
            accountLifetime: props.accountLifetime,
            testIDPrefix: 'workflow-editor',
            startContext,
            retainedEvent,
            workflowDefinitionId: savedDefinitionId,
            set: triggers.set,
            draft: triggers.draft,
            scheduleModes: triggers.scheduleModes,
            onEditSeedApplied: onTriggerEditSeedApplied,
            onChangeDraft: onChangeTriggerDraft,
            status: triggers.status,
            onRetry: triggers.retry,
            whereTarget: projectTarget,
            whereSummary,
            onRemoveRow: onRemoveTriggerRow,
            inputs: triggerInputs,
            stepsUnsavedSource: stepsUnsavedStore,
            incomplete: triggerIncomplete,
        } satisfies React.ComponentProps<typeof WorkflowTriggerSection>;
        const triggerRows = projectWorkflowTriggerRows(triggers.set, triggers.draft);
        const dispatch = readWorkflowTriggerDispatch(triggers.set, triggers.draft);
        return {
            onSave: saveFromUi,
            triggersSummary: triggers.summary,
            ...(triggerRows.length === 0 ? {} : {
                triggerDispatch: {
                    priority: dispatch.priority,
                    maxActiveRuns: dispatch.maxActiveRuns,
                    onChange: onChangeTriggerDispatch,
                },
            }),
            onAddTriggerWhen,
            hasTriggerRow: triggers.hasTriggerRow,
            canUndoAddedTrigger,
            onUndoAddedTrigger,
            resultDecides: formatTriggerResultDecides(triggerRows.map((row) => row.trigger)),
            triggersSection: <WorkflowEditorTriggerSection draftStore={bodyDraftStore} {...section} />,
            triggersSentence: <WorkflowEditorTriggerSection draftStore={bodyDraftStore} {...section} presentation="sentence" />,
        };
    }, [
        accessResolved,
        accountScopeKey,
        bodyDraftStore,
        canManagePersonalTriggers,
        canUndoAddedTrigger,
        contentScopeKey,
        draftId,
        whereSummary,
        onAddTriggerWhen,
        onChangeTriggerDispatch,
        onChangeTriggerDraft,
        onTriggerEditSeedApplied,
        onUndoAddedTrigger,
        projectTarget,
        props.accountLifetime,
        onRemoveTriggerRow,
        retainedEvent,
        saveFromUi,
        savedDefinitionId,
        startContext,
        stepsUnsavedStore,
        triggerIncomplete,
        triggerInputs,
        triggers.draft,
        triggers.scheduleModes,
        triggers.hasTriggerRow,
        triggers.retry,
        triggers.set,
        triggers.status,
        triggers.summary,
    ]);

    // The private seed this editor opened belongs to another Account now. There
    // is no id to re-open it under this one and no honest way to keep showing
    // it, so the editor states that rather than presenting the previous
    // Account's prompts with this Account's Save.
    if (privateSeedWithdrawn || (routeAgentSourceIsCurrent && agentSeedId !== null && agentSeedState.lifetime !== null
        && !agentSeedState.lifetime.isCurrent())) {
        return (
            <SurfaceStateCard replacesContent
                testID="workflow-editor-account-changed"
                kind="unavailable"
                title={t('workflows.editor.accountChangedTitle')}
                reason={t('workflows.editor.accountChangedBody')}
                accessibilitySemantics="status"
            />
        );
    }
    // Reload loses a temporary handle without changing the Account. Keep that
    // missing source unavailable rather than substituting a blank editable draft.
    if (deviceDraft.recovered === null
        && (privateDraftSeedUnavailable || (routeAgentSourceIsCurrent && agentSeedId !== null && agentSeed === null))) {
        return <WorkflowMissingDefinitionState testID="workflow-editor-draft-unavailable"
            source={privateDraftSeedUnavailable ? 'unsaved-copy' : 'definition'}
            onOpenCollection={() => openSection('/workflows', true)} />;
    }
    // Preserve the owner's typed reason; a transport failure alone is not
    // proof the definition is unavailable or deleted.
    if (hydrationFailure !== null) {
        const problem = resolveWorkflowProblemPresentation(hydrationFailure.error);
        if (problem.missingDefinition) {
            return <WorkflowMissingDefinitionState onOpenCollection={() => openSection('/workflows', true)} />;
        }
        return (
            <SurfaceStateCard
                testID="workflow-editor-error"
                kind={problem.code === 'content_unavailable' ? 'unavailable' : 'error'}
                title={problem.title}
                reason={problem.message}
                action={problem.repairLabel === null ? undefined : { label: problem.repairLabel, onPress: retryHydration }}
                accessibilitySemantics={problem.accessibilitySemantics}
            />
        );
    }
    // A reviewed copy is single-use. Returning here through history must say the
    // copy is gone rather than silently presenting an empty draft as if it were
    // the Run the person asked to review.
    if (props.source.kind === 'new'
        && props.source.reviewedRunSeedId !== undefined
        && reviewedRunSeed === null && deviceDraft.recovered === null) {
        return <WorkflowMissingDefinitionState testID="workflow-editor-reviewed-run-missing" />;
    }
    if (recoveryPending || draftId === null || !accessResolved || contentScopeKey !== accountScopeKey) {
        // Account-private content cannot be held over as last-known-good across
        // an Account change, so this states that the workflow is opening rather
        // than showing a blank page with no explanation.
        return (
            <SurfaceStateCard
                testID="workflow-editor-loading"
                kind="loading"
                title={t('workflows.editor.loadingTitle')}
                accessibilitySemantics="status"
            />
        );
    }

    const addedTriggerKinds = triggers.draft.adds.map(row => environmentTriggerKind(row.trigger,
        definitionDraftSeed?.scheduleEnvironment, definitionDraftSeed?.shareDeployTrigger));
    const scheduleNotice = addedTriggerKinds.includes('schedule')
        ? readEnvironmentScheduleAuthoring(definitionDraftSeed?.scheduleEnvironment, 'schedule', triggers.set,
            addedTriggerKinds.some(kind => kind !== 'schedule')).notice : undefined;
    return (
        <WorkflowEventValueContext.Provider value={eventValueContext}>
        <View style={styles.root}>
            {presented ? <WorkflowEditorCurrentContext draftStore={bodyDraftStore} scope={authoringHost.sessionBindingScope}
                workflowId={saved?.definitionId} view={resolveShownWorkflowEditorView(view, isPhone)} selectedBlockId={selection.selectedBlockId} /> : null}
            {deletePending ? <SurfaceStateCard testID="workflow-editor-deleting" size="line" kind="loading"
                title={t('status.working')} reason={t('workflows.page.deleteWorkflow')} accessibilitySemantics="status" /> : null}
            {deviceDraft.failed || warnPrivateRecovery || triggerRecoveryFailed ? <SurfaceStateCard
                testID="workflow-editor-device-draft-warning" size="line" kind="warning"
                title={t(deviceDraft.failed ? 'workflows.save.deviceDraftUnavailable'
                    : triggerRecoveryFailed ? 'workflows.editor.historyRestoreRequiresSetup' : 'workflows.save.deviceDraftPrivateValues')}
                accessibilitySemantics="status"
            /> : null}
            {editability === undefined ? null : <SurfaceStateCard
                testID="workflow-editor-legacy-read-only"
                kind="warning"
                size="line"
                title={t(`workflows.issue.${editability.issue.code}`)}
                accessibilitySemantics="status"
                {...(canUpgradeDefinition ? { action: { label: t('common.save'),
                    onPress: saveFromUi, disabled: savePending, testID: 'workflow-editor-upgrade-cleanup' } } : {})}
            />}
            {saved !== null && (currentStoreCopyUpdate?.state === 'update_available' || currentStoreCopyUpdate?.state === 'needs_choice') ? <SurfaceStateCard
                testID="workflow-editor-store-update-notice" size="line" kind="empty" iconName="info"
                title={t(currentStoreCopyUpdate.state === 'needs_choice'
                    ? 'workflows.save.storeUpdateAvailableEdited' : 'workflows.save.storeUpdateAvailable',
                    { version: currentStoreCopyUpdate.latestVersion })}
                reason={routeDraftDirty ? t('workflows.save.storeUpdateSaveFirst')
                    : triggerBodyProps?.triggerDispatch !== undefined ? t('workflows.save.storeUpdateTriggers') : undefined}
                accessibilitySemantics="status"
                secondaryAction={currentStoreCopyUpdate.state === 'update_available' ? { label: t('workflows.save.compare'),
                    testID: 'workflow-editor-store-update-compare',
                    disabled: routeDraftDirty || storeCopyUpdatePending, busy: storeCopyUpdatePending,
                    onPress: compareStoreCopyUpdate } : undefined}
                action={{ label: t(currentStoreCopyUpdate.state === 'needs_choice' ? 'workflows.save.compare' : 'common.update'),
                    testID: currentStoreCopyUpdate.state === 'needs_choice' ? 'workflow-editor-store-update-compare' : 'workflow-editor-store-update-apply',
                    disabled: !canEditDefinition || routeDraftDirty || storeCopyUpdatePending,
                    busy: storeCopyUpdatePending,
                    onPress: currentStoreCopyUpdate.state === 'needs_choice' ? compareStoreCopyUpdate : () => applyStoreCopyUpdate('replace') }}
            /> : saved !== null && (currentStoreCopyUpdate?.state === 'restricted' || currentStoreCopyUpdate?.state === 'unreachable')
                && currentStoreCopyUpdate.failure ? <SurfaceStateCard
                    testID="workflow-editor-store-update-unavailable" size="line"
                    kind={currentStoreCopyUpdate.state === 'restricted' ? 'denied' : 'unavailable'}
                    title={resolveWorkflowProblemPresentation(currentStoreCopyUpdate.failure).title}
                    reason={formatWorkflowProblemMessage(currentStoreCopyUpdate.failure)}
                    accessibilitySemantics="status"
                /> : null}
            {/* The editor body owns this page's one scroll, because it also owns
                the pinned command surface that must stay on screen while the
                authored document scrolls beneath it. */}
            {scheduleNotice ? <Text>{scheduleNotice}</Text> : null}
            <WorkflowEditorBody
                triggerEvents={triggers.triggerEvents}
                createOwnerField={sourceKind === 'new' && saved === null && activeAccountScope ? <ArtifactCreateOwnerField
                    serverId={activeAccountScope.serverId} testID="workflow-editor:create-owner" owner={createOwner}
                    onChange={setCreateOwner} disabled={savePending} /> : undefined}
                approvals={approvals}
                accountLifetime={props.accountLifetime}
                draftStore={bodyDraftStore}
                onBack={draftNavigation.requestBack}
                onBlockRemoved={onBlockRemoved}
                focusNameOnMount={newCatalogSource !== null && (catalogSeed !== undefined || newCatalogSource.exampleKey !== undefined)}
                documentPresentation={documentPresentation}
                {...(!canEditDefinition || saved === null || !detailsPaneAvailable ? {} : { onEditWithAgent: editWithAgent })}
                debugRun={debugRun}
                {...(debugRunSeed === null ? {} : {
                    onSelectDebugOccurrence: selectDebugOccurrence,
                    reviewNotice: (
                        <View testID="workflow-editor-debug-run-notice">
                            <ItemGroup title={t('workflows.run.debugRun.title')}>
                                <Item
                                    title={t('workflows.run.debugRun.failedAt', { step: debugRunSeed.stepLabel })}
                                    subtitle={t('workflows.run.debugRun.reuseNote')}
                                    subtitleLines={0}
                                    showChevron={false}
                                    rightElement={saved === null ? undefined : (
                                        <RoundButton testID="workflow-editor-debug-rerun" size="small"
                                            title={t('workflows.run.debugRun.rerunFromHere')}
                                            loading={rerunPending} disabled={rerunPending}
                                            onPress={() => { void rerunDebuggedStep(); }} />
                                    )}
                                />
                            </ItemGroup>
                            <WorkflowStartRefusal refusal={rerunFromHere.refusal} testID="workflow-editor-debug-refusal" />
                        </View>
                    ),
                    onBackToRun: () => {
                        if (!debugRunSeedState.lifetime?.isCurrent()) return;
                        router.push(createWorkflowRunRoute(debugRunSeed.sourceRunId, debugRunSeedState.lifetime.scope.serverId) as never);
                    },
                })}
                {...(reviewedRunSeed === null ? {} : {
                    reviewNotice: (
                        <ItemGroup>
                            <Item
                                testID="workflow-editor-reviewed-copy-notice"
                                title={t('workflows.page.reviewedCopyTitle')}
                                subtitle={t('workflows.page.reviewedCopyBody')}
                                subtitleLines={0}
                                showChevron={false}
                            />
                        </ItemGroup>
                    ),
                    onBackToRun: () => {
                        if (!reviewedRunSeedState.lifetime?.isCurrent()) return;
                        router.push(createWorkflowRunRoute(reviewedRunSeed.sourceRunId, reviewedRunSeedState.lifetime.scope.serverId) as never);
                    },
                })}
                authoringFacts={authoringHost.authoringFacts}
                existingSessions={authoringHost.existingSessions}
                sessionOptionsStatus={authoringHost.sessionOptionsStatus}
                onRetrySessionOptions={authoringHost.retrySessionOptions}
                sessionDropCandidates={authoringHost.sessionDropCandidates}
                sessionBindingScope={authoringHost.sessionBindingScope}
                onSessionOptionsDemandChange={authoringHost.onSessionOptionsDemandChange}
                mountedDraftActions={mountedDraftActions}
                composerScope={authoringHost.composerScope}
                commandsRef={editorCommandsRef}
                onChange={(next, label, committed) => {
                    if (!canEditDefinition) return;
                    let editLabel = label;
                    if (editLabel === undefined) {
                        const previousBlocks = walkWorkflowBlocks(bodyDraftStore.get().blocks);
                        const nextBlocks = walkWorkflowBlocks(next.blocks);
                        const edit = selectWorkflowAnnouncement(
                            { ...EMPTY_WORKFLOW_ANNOUNCEMENT_STATE, blockIds: previousBlocks.map((block) => block.id) },
                            { ...EMPTY_WORKFLOW_ANNOUNCEMENT_STATE, blockIds: nextBlocks.map((block) => block.id) },
                        );
                        editLabel = edit === null ? t('workflows.editor.history.edited') : formatWorkflowAnnouncement(edit, (id) => {
                            const block = nextBlocks.find((entry) => entry.id === id) ?? previousBlocks.find((entry) => entry.id === id);
                            return block === undefined ? id : workflowBlockReferenceLabel(block);
                        });
                    }
                    changeSnapshot({ draft: next }, editLabel, committed);
                }}
                onUseExample={(insertion) => {
                    if (!canEditDefinition) return;
                    const nextTriggerDraft = insertion.trigger === undefined ? triggers.draft
                        : editWorkflowTriggerDraft(triggers.draft, { kind: 'add', clientId: randomUUID(), trigger: insertion.trigger });
                    const nextProject = insertion.sessionTarget === undefined ? projectTarget : resolveStarterProject(insertion.sessionTarget);
                    triggers.setDraft(nextTriggerDraft);
                    changeSnapshot({ draft: insertion.draft, projectTarget: nextProject,
                        triggers: triggers.followWhere(triggers.captureSnapshot(nextTriggerDraft), projectTarget, nextProject) },
                    t('workflows.editor.history.example'));
                    setProjectTarget(nextProject);
                    if (insertion.sessionTarget !== undefined) seededContextualTargetRef.current = true;
                }}
                {...(canEditDefinition ? { history: historyControls, onCommitChange: history.commit } : {})}
                highlightedBlockIds={highlightedBlockIds}
                {...(newSessionSeed?.composer === undefined ? {} : { composerSeeds: [newSessionSeed.composer] })}
                machineName={machineName}
                projectTarget={shownTarget}
                projectMachines={machines}
                onChangeProjectTarget={(target) => {
                    editMountedDraft({ expectedDraftRevision: history.getRevision(), settings: { projectTarget: toWorkflowTriggerProject(target) } }, t('workflows.editor.history.where'));
                }}
                selectedBlockId={selection.selectedBlockId}
                onSelectBlock={(blockId) => { setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS); setSelection((current) => selectWorkflowBlock(current, blockId)); }}
                onCustomizeBlock={(blockId) => { setHighlightedBlockIds(NO_HIGHLIGHTED_BLOCKS); setSelection((current) => selectWorkflowBlock(current, blockId)); }}
                inspectorGroupDisclosure={selection.inspectorGroupDisclosure}
                onChangeInspectorGroup={(groupId, expanded) => setSelection((current) => (
                    setWorkflowInspectorGroupExpanded(current, groupId, expanded)
                ))}
                view={view}
                onChangeView={setView}
                executionTarget={executionTarget}
                runAsTargets={runAsTargets}
                onChangeExecutionTarget={(next) => {
                    editMountedDraft({ expectedDraftRevision: history.getRevision(), settings: { executionTarget: next } }, t('workflows.editor.history.target'));
                }}
                onRunNow={handleRunNow}
                onTestRun={handleTestRun}
                testRunId={testRun?.runId ?? null}
                testRunDefinition={testRun?.definition ?? null}
                testStepSource={testRun?.stepSource}
                onTestStep={handleTestStep}
                testStepPending={runNow.isPending(pendingRunId ?? '')}
                runNowAnchorRef={runNowAnchorRef}
                runNowPlacementRef={runNowPlacementRef}
                testRunAnchorRef={testRunAnchorRef}
                runPending={runNow.isPending(pendingRunId ?? '')}
                {...(triggerBodyProps ?? {})}
                savePending={savePending || cancelAutomationCheck !== null}
                saveStatus={saveStatus}
                resolveActionFieldOptions={resolveActionFieldOptions}
                currentWorkflowRef={saved?.definitionId ?? null}
                description={description}
                {...(canEditDefinition ? { onChangeDescription: (next: string) => {
                    editMountedDraft({ expectedDraftRevision: history.getRevision(), settings: { description: next } }, t('workflows.editor.history.description'), false);
                } } : {})}
                saveConflict={canEditDefinition ? saveConflict : null}
                menuActions={menuActions}
                {...(canEditDefinition ? { onSaveAsCopy: handleSaveAsCopy, onImportJson: handleImportJson } : {})}
                onExportJson={handleExportJson}
            />
            {runComposer}
        </View>
        </WorkflowEventValueContext.Provider>
    );
}

/** Re-exported so a host can clear an override without importing the draft owner. */
export { setWorkflowStepExecutionField };
