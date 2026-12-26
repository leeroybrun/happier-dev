import { useWindowWidth } from '@/utils/platform/useWindowWidth';
import * as React from 'react';
import { useWorkflowRunAgentReadiness } from './useWorkflowRunAgentReadiness';
import { resolveWorkflowProblemPresentation, type WorkflowProblemPresentation } from '../presentation/workflowProblemPresentation';
import { WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { TechnicalDetailsDisclosure } from '@/components/ui/lists/TechnicalDetailsDisclosure';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { HappierInputField, HappierPageSectionContext, type HappierPageSection } from '@happier-dev/plugin-ui/presentation';
import type {
  JsonValue} from '@happier-dev/protocol/json/strictJsonValue';
import type {
  RoleOverrideV1} from '@happier-dev/protocol/prompts/roles/rolesV1';
import type {
  WorkflowDefinitionV1} from '@happier-dev/protocol/workflows/workflowV1';
import type {
  WorkflowMaterializedLeafV1,
} from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import {
  workflowInputToFieldHint,
  type WorkflowInputDefinition,
} from '@happier-dev/protocol/workflows/workflowV1';
import { validateWorkflowDefinition } from '@happier-dev/protocol/workflows/workflowValidationV1';
import { parseWorkflowDefinitionRefV1 } from '@happier-dev/protocol/workflows/workflowDefinitionRefV1';
import type { InputOptionsConsumerV1 } from '@happier-dev/protocol/inputs';
import type { ActionSessionAddressV1 } from '@happier-dev/protocol/actions/sessionTargetV1';
import {
  actionInputOptionValueKey,
  isSameActionInputOptionValue,
  readActionInputOptionValue,
  type ActionInputOption,
  type ActionInputOptionValue,
} from '@happier-dev/protocol/actions/actionInputHintsRuntime';
import { AgentInput } from '@/components/sessions/agentInput';
import {
  registerComposerFocusTarget,
  requestRegisteredComposerFocus,
} from '@/components/sessions/presentation/sessionComposerPresentationTargets';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import type { AgentInputExtraActionChip } from '@/components/sessions/agentInput/agentInputContracts';
import { createExecutionRunStartContentChip } from '@/components/sessions/runs/launcher/executionRunStartChips';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { readOptionSourceEmptyState } from '@/components/widgets/add/optionSourceEmptyState';
import { inputTypeOptionsSourceId } from '@happier-dev/protocol/inputs/inputTypes';
import { useInputFieldOptions } from '@/components/sessions/actions/useInputFieldOptions';
import { ActionInputOptionsNotice } from '@/components/sessions/actions/ActionInputOptionsNotice';
import { InputTypePickerHostProvider } from '@/components/sessions/actions/InputTypePickerHostProvider';
import { useExecutableParticipantLabel, useExecutableParticipantLabels } from '@/components/sessions/authoring/useExecutableParticipantLabel';
import { useInlineExecutableParticipantPicker } from '@/components/sessions/authoring/useInlineExecutableParticipantPicker';
import { CoreCollectionScope } from '@/components/ui/lists/collection/CoreCollectionScope';
import { usePluginUiTheme } from '@/components/plugins/surfaces/pluginUiThemeProjection';
import { PluginContextualResourceStoreProvider } from '@/components/plugins/surfaces/PluginContextualResourceStoreProvider';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { PhoneDetailsStartContext } from '@/components/appShell/panes/details/PhoneDetailsStartSheet';
import { FieldItem } from '@/components/ui/forms/FieldItem';
import { Item } from '@/components/ui/lists/Item';
import { formatSessionAuthoringEngineLabel } from '@/components/sessions/authoring/controls/SessionAuthoringControls';
import { useRoleDisplayName } from '@/components/roles/catalog/useRoleCatalog';
import { useRoleEnginePresentation } from '@/components/roles/catalog/useRoleEnginePresentation';
import { readAuthoredSessionModelRef } from '@/sync/domains/teams/teamCredentialProviderModelSelection';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { useMachineListForServer, useServerScopedMachineLabel } from '@/sync/domains/state/storage';
import { FieldTextInput } from '@/components/ui/forms/FieldTextInput';
import { DropdownMenu } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import type { AgentInputStatusBadge } from '@/components/sessions/agentInput/agentInputContracts';
import { SegmentedTabBar } from '@/components/ui/navigation/SegmentedTabBar';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { useKeyboardShortcutHandlers } from '@/keyboard';
import { useStartsWithoutAccountKey } from '@/components/settings/machines/managed/cloudMachineDefaultAccess';
import { managedMachinePresetOrigin } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { useKeyboardShortcutLabel } from '@/keyboard/shortcutLabels';
import { useDeviceType } from '@/utils/platform/responsive';
import { t } from '@/text';
import { joinList } from '@/utils/text/joinList';
import {
  buildWorkflowRunStartInputs,
  projectWorkflowRunInputFields,
  readWorkflowBlockShape,
  type WorkflowRunInputFieldState,
} from '@/sync/domains/workflows/workflowAuthoring';
import {
  findWorkflowMainInput,
  isWorkflowChoiceInput,
  isWorkflowPersonInput,
  resolveWorkflowInputCopy,
  resolveWorkflowInputTitle,
} from '../presentation/workflowBuiltinInputPresentation';
import { formatWorkflowInputValue } from '@/sync/domains/workflows/workflowInputText';
import {
  describeWorkflowCommandBlockedReason,
  describeWorkflowInputRepair,
} from '@/components/workflows/presentation/workflowBlockedReasonText';
import {
  WorkflowAcceptedRunRoles,
  WorkflowRunRoles,
  workflowUsedRoleIds,
} from './WorkflowRunRoles';
import { useWorkflowRunRolePrefill } from './useWorkflowRunRolePrefill';
import { useWorkflowRunVisibility } from './useWorkflowRunVisibility';
import { formatWorkflowRunTargetReviewSummary, projectWorkflowRunTargetReview } from './workflowRunTargetReview';
import { workflowBlockReferenceLabel } from '@/sync/domains/workflows/workflowBlockLabel';
import {
  countWorkflowStepsV1,
  walkWorkflowBlocks,
} from '@happier-dev/protocol/workflows/workflowDefinitionEditV1';
import { useWorkflowAccountLifetime } from '../workflowAccountScope';
import { useMachinePoolProjections } from '@/sync/engine/machines/useMachinePoolProjections';
import { useWorkflowRequesterDisclosure, WorkflowRequesterDisclosureView } from '../presentation/WorkflowRequesterDisclosure';
import type { WorkflowRunNowRequest, WorkflowRunNowRetainedRequest } from './useWorkflowRunNowController';
import { readWorkflowEngineChoiceV1, resolveWorkflowStepSelectionV1 } from '@happier-dev/protocol/workflows/workflowStepSelectionV1';
import { useWorkflowPlace } from '../editor/WorkflowProjectTargetControl';
import { resolveAgentInputColumn } from '@/components/sessions/agentInput/layout/agentInputColumn';
import { WorkflowRefusalMachineLink } from './WorkflowRefusalMachineLink';
import { WorkflowStartDetailsLead } from './WorkflowStartDetailsLead';
import type { WorkflowRunPendingComputer } from './resolveWorkflowRunPresetMachine';
import { WorkflowPendingRunStopButton, WorkflowStartingLine } from './WorkflowStartingLine';
import { useApprovalAccountLabel } from '@/components/approvals/useApprovalAccountLabel';
import { ActionApprovalPendingNotice } from '@/components/approvals/ActionApprovalPendingNotice';
import { SectionActionButton } from '@/components/ui/lists/SectionActionButton';
import type { WorkflowPendingRunApproval, WorkflowPendingRunStop } from './useWorkflowRunNowController';
import { isReviewerChoiceInput, useReviewerInputOptions } from './reviewerInputOptions';
import { readWorkflowReviewCompositionInputs, WorkflowReviewCompositionControl } from './WorkflowReviewCompositionControl';
import {
  createWorkflowStartPlacementChips,
  WORKFLOW_START_WHERE_CHIP_KEY,
} from './workflowStartPlacementChips';
import {
  getWorkflowStartVisibilityChipPlacement,
  getWorkflowStepTargetsChipPlacement,
} from '../workflowComposerControlPlacements';

const styles = StyleSheet.create((theme) => ({
  root: { minWidth: 0 },
  // The request's label and status sit in the composer's own column, so they share
  // the card's edges on every host and width (New centres that column on a wide page).
  column: { width: '100%', alignItems: 'center' },
  columnInner: { width: '100%' },
  footer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: theme.space.s8,
    paddingBottom: theme.space.s12,
    paddingTop: theme.space.s8,
  },
  status: {
    flex: 1,
    minWidth: 0,
    minHeight: theme.space.s16,
    justifyContent: 'center',
    gap: theme.space.s4,
  },
  summary: {
    ...Typography.variant('meta'),
    color: theme.colors.text.secondary,
    paddingVertical: theme.space.s12,
    paddingBottom: theme.space.s8,
  },
  mainLabel: {
    ...Typography.variant('meta'),
    color: theme.colors.text.primary,
    paddingTop: theme.space.s12,
  },
  start: { alignItems: 'flex-end', gap: theme.space.s4 },
  rootFill: { flexGrow: 1 },
  footerAtFoot: { marginTop: 'auto' },
  footerStacked: { flexDirection: 'column', alignItems: 'stretch' },
  statusStacked: { flex: 0 },
  shortcut: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s4 },
  keyHint: {
    ...{
      ...Typography.variant('micro', 'regular'),
      ...Typography.mono(),
      ...Typography.tabular(),
    },
    color: theme.colors.text.secondary,
  },
  fields: { gap: theme.space.s12, padding: theme.space.s12 },
  /** The surface around the fields owns their left and right edge. */
  flushFields: { paddingHorizontal: 0 },
  inputFields: { gap: theme.space.s12 },
  hiddenFields: { display: 'none' },
  /** A segmented choice is as wide as its words, starting at the field edge. */
  choice: { flexDirection: 'row' },
  secondary: {
    ...Typography.variant('meta'),
    color: theme.colors.text.secondary,
  },
  required: {
    ...Typography.variant('meta'),
    color: theme.colors.text.destructive,
  },
  /** Readiness, not an error: quiet warning tone, aligned with the composer card's content edge. */
  readiness: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.space.s4,
  },
  readinessText: {
    color: theme.colors.state.warning.textForeground,
    flexShrink: 1,
  },
  // Popover and sheet content carries its own ink; a bare Text has no colour and reads black on dark.
  body: { color: theme.colors.text.primary },
  // The request is typed in the composer; its readiness leads the Inputs fields at their own rhythm.
  mainReadiness: {
    paddingHorizontal: theme.space.s12,
    paddingTop: theme.space.s12,
  },
  visibilityStatus: { color: theme.colors.text.secondary, flexShrink: 1 },
}));

/**
 * The review rows ("Agent and model", "Each step runs in") start on the column's one gutter, where the title,
 * description and Request label start, rather than a row inset in from it (FIN-DESIGN-ACCEPT-9 X3).
 */
const REVIEW_ROWS_ON_COLUMN_EDGE: HappierPageSection = { rowDividerColor: 'transparent', rowInsetPx: 0, framed: false };

const EMPTY_RAW_TEXT: Readonly<Record<string, string>> = {};
const NO_POOL_SCOPES: Parameters<typeof useMachinePoolProjections>[0] = [];
const EMPTY_VALUES: Readonly<Record<string, JsonValue>> = {};
const EMPTY_AUTOCOMPLETE_KINDS: React.ComponentProps<
  typeof AgentInput
>['autocompleteKinds'] = [];
const EMPTY_AUTOCOMPLETE_SUGGESTIONS: React.ComponentProps<
  typeof AgentInput
>['autocompleteSuggestions'] = async () => [];

export type WorkflowRunComposerProps = Readonly<{
  inputs: readonly WorkflowInputDefinition[];
  /** Discovery reopens this admitted descriptor; local field bags cannot grant a source read. */
  optionsConsumer?: Extract<InputOptionsConsumerV1, { kind: 'workflow' }>;
  values: Readonly<Record<string, JsonValue | undefined>>;
  onChangeValues: (
    next: Readonly<Record<string, JsonValue | undefined>>,
  ) => void;
  rawTextValues?: Readonly<Record<string, string>>;
  onChangeRawTextValues?: (next: Readonly<Record<string, string>>) => void;
  onRun: (
    inputs: Readonly<Record<string, JsonValue>> | undefined,
    roleOverrides?: readonly RoleOverrideV1[],
    visibleTeamId?: string,
    /** The committed repository folder after applying any unfinished text buffer. */
    directory?: string,
  ) => void;
  definition?: WorkflowDefinitionV1;
  sourceArtifactId?: string | null;
  /** Accepted repeat facts: their presence makes targets and Roles read-only. */
  materializedLeaves?: readonly WorkflowMaterializedLeafV1[];
  roleOverrides?: readonly RoleOverrideV1[];
  onChangeRoleOverrides?: (overrides: readonly RoleOverrideV1[]) => void;
  visibleTeamId?: string;
  onChangeVisibleTeamId?: (teamId: string) => void;
  onCancel: () => void;
  pending?: boolean;
  /** The cloud computer a pending start waits for (`WorkflowRunNowController.pendingComputer`). */
  pendingComputer?: WorkflowRunPendingComputer | null;
  pendingApproval?: WorkflowPendingRunApproval | null;
  pendingStop?: WorkflowPendingRunStop | null;
  /** Admission is unresolved after a lost reply, rather than refused. */
  reconciling?: boolean;
  /**
   * Why the last Start was refused, from the canonical Workflow problem owner.
   */
  startProblem?: (Pick<WorkflowProblemPresentation, 'message' | 'technicalDetails' | 'startRecovery' | 'machineLink'>
    & Partial<Pick<WorkflowProblemPresentation, 'accessibilitySemantics' | 'declinedByAccountId'>>) | null;
  startDisabled?: boolean;
  /** Why this start can't work whatever else is filled in: said first, before any press. */
  startRefusal?: string;
  /** No folder is chosen where this start needs one: said in the readiness line, beside a missing input or Team. */
  startNeedsFolder?: boolean;
  /**
   * The request this surface already sent while its admission is unsettled
   * (`WorkflowRunNowController.retainedRequest`). Start re-sends exactly it,
   * so the review shows its values read-only instead of the editable ones.
   */
  retainedRequest?: WorkflowRunNowRetainedRequest | null;
  /** The opening launcher requests focus once its caller input and Start are ready. */
  autoFocusComposer?: boolean;
  /** Opened by a press on Run now: that press is the yes, so it starts by itself when there is nothing to fill in or choose. */
  startWhenNothingToChoose?: boolean;
  /** A host with its own gutter (the Start pane and phone sheet) sets the column's side inset; defaults to the conversation's. */
  contentPaddingHorizontal?: number;
  /** A host whose section sizes the card (Docked) passes `null`, as it does to its own composer. */
  maxWidthCap?: number | null;
  /** Hangs from the control that already names the run key (Run now): Start does not repeat it. */
  triggerNamesShortcut?: boolean;
  testIDPrefix?: string;
  workflowName?: string;
  /** Host-owned placement facts beneath the shared workflow identity. */
  leadContent?: React.ReactNode;
  /**
   * The page the review hangs from already shows the workflow's mark, name and summary (Run now in the
   * editor): the review draws no second identity lead (FIN-DESIGN-ACCEPT-2 F13).
   */
  identityOnPage?: boolean;
  preview?: string;
  includesUnsavedEdits?: boolean;
  notice?: string;
  machineId?: string | null;
  directory?: string | null;
  /** An editable start's folder owner; repository Review inputs project this same directory. */
  onChangeDirectory?: (directory: string) => void;
  machineName?: string | null;
  machineHomeDir?: string | null;
  executionTarget?: WorkflowRunNowRequest['executionTarget'];
  serverId?: string | null;
  /** Exact invoking Session, used by the shared declared context-default owner. */
  originSession?: ActionSessionAddressV1;
  /** Placement comes from the host, including New's phone floating composer. */
  surfaceGroup?: React.ComponentProps<typeof AgentInput>['surfaceGroup'];
  /** The existing Where and folder controls for an editable Workflow start. */
  startPlacement?: Omit<Parameters<typeof createWorkflowStartPlacementChips>[0], 'placeLabels'>;
  onStartPlacementRecovered?: () => void;
  extraActionChips?: readonly AgentInputExtraActionChip[];
  /** The composer's own status row: a machine being created for this task (D23) shows its progress here. */
  statusBadges?: React.ComponentProps<typeof AgentInput>['statusBadges'];
  /** The host's own status-row actions (a docked composer's new draft, collapse and close): kept in every mode. */
  statusTrailingActions?: React.ComponentProps<typeof AgentInput>['statusTrailingActions'];
  /** The host's own status line (a docked draft's "New session"): kept in every mode. */
  connectionStatus?: React.ComponentProps<typeof AgentInput>['connectionStatus'];
  /** A card in the composer's status region: the machine this task is creating. */
  statusCard?: React.ComponentProps<typeof AgentInput>['statusCard'];
  workflowChip?: AgentInputExtraActionChip;
  /** Retained, but never submitted, when the selection has no text input. */
  retainedText?: string;
  authoringControls?: Pick<
    React.ComponentProps<typeof AgentInput>,
    | 'machineName'
    | 'machinePopover'
    | 'currentPath'
    | 'folderChipState'
    | 'onRemoveFolder'
    | 'pathPopover'
  >;
  /** Catalog-facing input copy (built-ins); authored workflows name their inputs themselves. */
  /** The host's own Agent and model picker for this draft, shown on the review's Agent row in place of its summary. */
  agentControl?: React.ReactNode;
  /** Demand-mounted choice from the shared executable participant picker. */
  pickAgentParticipant?: React.ComponentProps<
    typeof InputTypePickerHostProvider
  >['pickAgentParticipant'];
}>;

function WorkflowRunAgentSummary(props: Readonly<{
  definition: WorkflowDefinitionV1; testID: string; serverId?: string | null;
}>) {
  const values = React.useMemo(() => resolveWorkflowStepSelectionV1({
    defaults: props.definition.defaults, purpose: 'authoring',
  }).selection, [props.definition.defaults]);
  const presentEngine = useRoleEnginePresentation(props.serverId);
  const modelId = readAuthoredSessionModelRef(values)?.modelId;
  const engine = values.agentTarget ? presentEngine({ agentTargetKey: buildBackendTargetKeyV2(values.agentTarget),
    ...(modelId ? { modelId } : {}) }) : null;
  const engineChoice = readWorkflowEngineChoiceV1(props.definition.defaults);
  const roleName = useRoleDisplayName(engineChoice && 'roleId' in engineChoice ? engineChoice.roleId : null,
    props.definition.roles, props.serverId ?? undefined);
  const summary = formatSessionAuthoringEngineLabel({ values,
    engine: engineChoice, workflowRoles: props.definition.roles, roleName,
    agentLabel: engine?.label ?? t('workflows.input.unavailable') });
  return <Item testID={props.testID} title={t('workflows.page.sections.agentTitle')}
    subtitle={summary} showChevron={false} subtitleLines={0} />;
}

function WorkflowApprovalDeclineReason({ serverId, decidingAccountId, fallback }: Readonly<{
  serverId: string | null;
  decidingAccountId: string;
  fallback: string;
}>) {
  const decider = useApprovalAccountLabel(serverId, decidingAccountId, 'sentence');
  return decider ? `${t('detailPages.approval.requester.declinedBy')} ${decider}` : fallback;
}

/** One start presentation; FIN owns defaults, validation and the admitted input map. */
export function WorkflowRunComposer(
  props: WorkflowRunComposerProps,
): React.ReactElement {
  const { theme } = useUnistyles();
  const shortcutLabel = useKeyboardShortcutLabel('workflow.run');
  // The key is said once: not beside a trigger that already names it, and not on a phone, which has no keys.
  const phone = useDeviceType() === 'phone';
  // In the phone Start sheet the one primary sits at the sheet's foot at full width (lab flows PSPEC),
  // as the opinion sheet's does; every other host keeps Start at the action size under the composer.
  const phoneSheet = React.useContext(PhoneDetailsStartContext) !== null;
  const runShortcut =
    phone || props.triggerNamesShortcut === true ? undefined : shortcutLabel;
  const prefix = props.testIDPrefix ?? 'workflow-run-inputs';
  const acceptedRepeat = props.materializedLeaves !== undefined;
  const targetReview = React.useMemo(() => projectWorkflowRunTargetReview({
    definition: props.definition, materializedLeaves: props.materializedLeaves,
  }), [props.definition, props.materializedLeaves]);
  // Replay admission validates the immutable accepted bindings, not today's authored defaults or catalog.
  const definitionValidation = React.useMemo(
    () =>
      props.definition && !acceptedRepeat
        ? validateWorkflowDefinition(props.definition)
        : null,
    [acceptedRepeat, props.definition],
  );
  const definitionIssue =
    definitionValidation?.issues.find((issue) => issue.severity === 'error') ??
    null;
  const roleIds = React.useMemo(
    () => (props.definition ? workflowUsedRoleIds(props.definition) : []),
    [props.definition],
  );
  // While an earlier request is unsettled, the review is that request: its inputs, Roles and Team.
  const retained = props.retainedRequest ?? null;
  const reviewedDefinition = retained?.reviewedDefinition ?? props.definition;
  const reviewCompositionInputs = React.useMemo(() => readWorkflowReviewCompositionInputs(reviewedDefinition), [reviewedDefinition]);
  const showsWorkflowAgent = React.useMemo(() => reviewedDefinition
    ? readWorkflowBlockShape(reviewedDefinition).showsWorkflowAgent : false, [reviewedDefinition]);
  const reviewedMachineId = retained?.project?.machineId ?? props.machineId;
  const agentReadinessCause = useWorkflowRunAgentReadiness({
    definition: definitionIssue === null ? reviewedDefinition : undefined,
    materializedLeaves: props.materializedLeaves,
    machineId: reviewedMachineId,
    serverId: props.serverId,
    enabled: retained === null,
  });
  const suppliedMachineName = props.machineName ?? props.authoringControls?.machineName;
  const scopedMachineName = useServerScopedMachineLabel(props.serverId, suppliedMachineName ? null : reviewedMachineId);
  const reviewedProject = retained?.project ?? (reviewedMachineId && props.directory
    ? { machineId: reviewedMachineId, directory: props.directory } : null);
  // One Where: the composer's chip already says it and changes it; the review row stands in only without one.
  const presented = useLayoutPresentationActive();
  const startPlacement = props.startPlacement;
  const placementRefusal = retained === null && startPlacement?.onChange !== undefined
    && props.startProblem?.startRecovery === 'choose_own_machine' ? props.startProblem : null;
  const canChooseOwnMachine = placementRefusal !== null;
  const hasWhereChip = startPlacement !== undefined;
  const scopedPlacementMachines = useMachineListForServer(startPlacement?.accountLifetime?.scope.serverId ?? props.serverId ?? '',
    hasWhereChip && startPlacement?.onChange !== undefined && startPlacement.machines === undefined, presented);
  const onStartPlacementRecovered = props.onStartPlacementRecovered;
  const startPlace = useWorkflowPlace({ target: startPlacement?.pool ?? startPlacement?.target,
    machineName: startPlacement?.machineName ?? scopedMachineName, machineHomeDir: startPlacement?.machineHomeDir });
  const madeWithoutKey = useStartsWithoutAccountKey(startPlacement?.accountLifetime?.scope.serverId ?? props.serverId ?? null,
    retained === null && startPlace.preset ? managedMachinePresetOrigin(startPlace.preset) : undefined);
  const startRefusal = props.startRefusal ?? (madeWithoutKey ? t('managedMachines.creation.fullAccessAfterCreation') : undefined);
  const placeMachineLabel = startPlace.machineName;
  const placeFolderLabel = startPlace.code?.label ?? null;
  const startPlacementChips = React.useMemo(() => {
    if (!startPlacement) return [];
    const chips = createWorkflowStartPlacementChips({
      ...startPlacement,
      machineName: startPlacement.machineName ?? scopedMachineName,
      placeLabels: { machine: placeMachineLabel, folder: placeFolderLabel },
      machines: startPlacement.machines ?? scopedPlacementMachines ?? undefined,
      ...(canChooseOwnMachine ? {
        ownedMachinesOnly: true,
        pool: null,
        onChangePool: undefined,
      } : {}),
      ...(startPlacement.onChange ? {
        onChange: (target) => {
          const changedMachine = target.machineId !== startPlacement.target?.machineId;
          if (canChooseOwnMachine && !changedMachine) return;
          startPlacement.onChange?.(target);
          if (changedMachine) onStartPlacementRecovered?.();
        },
      } : {}),
    });
    return canChooseOwnMachine ? chips.filter(chip => chip.key === WORKFLOW_START_WHERE_CHIP_KEY) : chips;
  }, [startPlacement, canChooseOwnMachine, onStartPlacementRecovered, placeFolderLabel, placeMachineLabel, scopedMachineName, scopedPlacementMachines]);
  const whereSummary = useWorkflowPlace({ target: reviewedProject,
    machineName: suppliedMachineName ?? scopedMachineName, machineHomeDir: props.machineHomeDir }).summary
    ?? t('workflows.page.inspector.whereMissing');
  const reviewedExecutionTarget = retained ? retained.input.executionTarget : props.executionTarget;
  const screenWidth = useWindowWidth();
  const column = resolveAgentInputColumn({
    screenWidth,
    ...(props.contentPaddingHorizontal === undefined
      ? {}
      : { contentPaddingHorizontal: props.contentPaddingHorizontal }),
    ...(props.maxWidthCap === undefined ? {} : { maxWidthCap: props.maxWidthCap }),
  });
  const columnStyle = [
    styles.column,
    { paddingHorizontal: column.paddingHorizontal },
  ];
  const columnInnerStyle = [
    styles.columnInner,
    column.maxWidth === undefined ? null : { maxWidth: column.maxWidth },
  ];
  const retainedSource = retained?.input.source;
  const visibility = useWorkflowRunVisibility(
    acceptedRepeat ? null : props.sourceArtifactId,
    { selectedTeamId: props.visibleTeamId, onChange: props.onChangeVisibleTeamId },
  );
  const requesterDisclosure = useWorkflowRequesterDisclosure({
    machineId: retained?.project?.machineId ?? props.machineId,
    serverId: props.serverId,
    retention: 'run',
  });
  const visibleTeamId =
    retainedSource !== undefined
      ? retainedSource.kind === 'catalog' || retainedSource.kind === 'repo'
        ? null
        : (retainedSource.visibleTeamId ?? null)
      : visibility.resolution.ok
        ? visibility.resolution.visibleTeamId
        : null;
  const selectedTeam = visibility.teams.find(
    (team) => team.id === visibleTeamId,
  );
  const visibilityLabel = selectedTeam
    ? t('workflows.start.visibility.visibleTo', {
        team: selectedTeam.name ?? selectedTeam.id,
      })
    : t('workflows.start.visibility.chooseTeam');
  const roleDraft = useWorkflowRunRolePrefill(
    !acceptedRepeat && roleIds.length > 0 ? props.sourceArtifactId : null,
    { overrides: props.roleOverrides, onChange: props.onChangeRoleOverrides },
  );
  const roleOverrides = retained
    ? (retained.input.roleOverrides ?? props.roleOverrides ?? [])
    : (props.roleOverrides ?? roleDraft.overrides);
  const [localRawTextValues, setLocalRawTextValues] = React.useState<
    Readonly<Record<string, string>>
  >({});
  // On a Pool the folder is that of the computer the Run gets, so there is nothing to change or ask for.
  const directoryInput = retained === null && (props.onChangeDirectory || props.startPlacement?.pool) ? reviewCompositionInputs?.cwd : undefined;
  const rawTextValues = retained
    ? EMPTY_RAW_TEXT
    : (props.rawTextValues ?? localRawTextValues);
  const setRawTextValues = props.onChangeRawTextValues ?? setLocalRawTextValues;
  const authoredValues = retained
    ? (retained.input.inputs ?? EMPTY_VALUES)
    : props.values;
  const values = React.useMemo(() => directoryInput
    ? { ...authoredValues, [directoryInput]: props.directory ?? '' } : authoredValues,
  [authoredValues, directoryInput, props.directory]);
  const changeValues = React.useCallback((next: WorkflowRunComposerProps['values']) => {
    if (!directoryInput) { props.onChangeValues(next); return; }
    const directory = next[directoryInput];
    if (typeof directory === 'string' && directory !== props.directory) props.onChangeDirectory?.(directory);
    const inputs = { ...next };
    delete inputs[directoryInput];
    props.onChangeValues(inputs);
  }, [directoryInput, props.directory, props.onChangeDirectory, props.onChangeValues]);
  const changeReviewCompositionValues = React.useCallback((next: WorkflowRunComposerProps['values']) => {
    changeValues(next);
    const buffers = { ...rawTextValues };
    for (const name of Object.values(reviewCompositionInputs ?? {})) {
      if (name !== undefined) delete buffers[name];
    }
    setRawTextValues(buffers);
  }, [changeValues, rawTextValues, reviewCompositionInputs, setRawTextValues]);
  const fields = React.useMemo(
    () =>
      projectWorkflowRunInputFields({
        inputs: props.inputs,
        definition: props.definition,
        values,
        rawTextValues,
        originSession: props.originSession,
      }),
    [props.inputs, props.definition, values, props.originSession, rawTextValues],
  );
  const reviewCompositionValues = React.useMemo(
    () => reviewCompositionInputs === null ? EMPTY_VALUES : buildWorkflowRunStartInputs(fields) ?? EMPTY_VALUES,
    [fields, reviewCompositionInputs],
  );
  // Nothing in the review can change while it re-sends the retained request.
  const locked = props.pending === true || retained !== null;
  // The line says which request it re-sends: this Run, Run again, or Another round.
  const retainedLine =
    retained?.unresolved !== true
      ? null
      : retainedSource?.kind === 'inline' && retainedSource.replay
        ? retainedSource.replay.intent === 'another_round'
          ? t('workflows.start.retry.anotherRound')
          : t('workflows.start.retry.runAgain')
        : t('workflows.start.retry.start');
  // Host-bound inputs (the previous round, a trigger id, a diff fingerprint) are never asked; they keep their defaults.
  const personFields = React.useMemo(
    () => fields.filter((field) => isWorkflowPersonInput(field.definition)),
    [fields],
  );
  const mainName = findWorkflowMainInput(props.inputs)?.name;
  const main =
    personFields.find((field) => field.definition.name === mainName && field.definition.name !== directoryInput) ?? null;
  // Each participant input is its own composer chip (dpRev 4); the other inputs share Inputs.
  const participantFields = React.useMemo(
    () => personFields.filter((field) => field !== main && isParticipantInput(field.definition)),
    [personFields, main],
  );
  const remaining = personFields.filter((field) => field !== main && !isParticipantInput(field.definition)
    && field.definition.name !== directoryInput
    && field.definition.name !== reviewCompositionInputs?.reviewers && field.definition.name !== reviewCompositionInputs?.steps);
  const participantValues = React.useMemo(
    () => participantFields.map((field) => field.value),
    [participantFields],
  );
  const participantLabels = useExecutableParticipantLabels(participantValues, props.serverId ?? null);
  const missingFields = fields.filter(
    (field) => field.errorCode === 'missing_required_input',
  );
  const missing = missingFields.length;
  // The composer's own input (the Request) is said once, by the readiness row: the Inputs chip counts only its own fields.
  const inputsMissingFields = missingFields.filter((field) => remaining.includes(field));
  const blocked = fields.find((field) => field.blocking) ?? null;
  // A retained request was reviewed when it was first sent; the canonical admission owner re-checks it.
  const disabled =
    props.pending === true || props.pendingStop?.requested === true ||
    (retained === null &&
      (props.startDisabled === true ||
        startRefusal !== undefined ||
        props.startNeedsFolder === true ||
        canChooseOwnMachine ||
        agentReadinessCause !== null ||
        blocked !== null ||
        definitionIssue !== null ||
        (!acceptedRepeat && roleDraft.status !== 'ready') ||
        visibility.status !== 'ready' ||
        !visibility.resolution.ok));
  const hasMainInput = main !== null;
  const [focusRef] = React.useState(() => Symbol('workflow-run-input'));
  const focusRequestRef = React.useRef<(() => void) | null>(null);
  const focusCurrentRef = React.useRef(false);
  focusCurrentRef.current = hasMainInput && !locked && presented;
  const onComposerFocusRequestChange = React.useCallback(
    (request: (() => void) | null) => {
      focusRequestRef.current = request;
    },
    [],
  );
  React.useEffect(() => {
    if (!hasMainInput) return;
    return registerComposerFocusTarget(focusRef, {
      isCurrent: () => focusCurrentRef.current,
      focusComposer: () => {
        if (!focusCurrentRef.current || !focusRequestRef.current) return false;
        focusRequestRef.current();
        return true;
      },
    });
  }, [focusRef, hasMainInput]);
  const initialFocusApplied = React.useRef(false);
  React.useEffect(() => {
    if (
      !props.autoFocusComposer ||
      disabled ||
      !presented ||
      !hasMainInput ||
      initialFocusApplied.current
    )
      return;
    initialFocusApplied.current = requestRegisteredComposerFocus(focusRef);
  }, [disabled, focusRef, hasMainInput, presented, props.autoFocusComposer]);
  // A Team still to choose is one more thing Start needs: it is said in the one readiness line, as "Team needed to
  // start", beside a missing input ("Request and Team needed to start") or once nothing earlier holds Start.
  const teamUnavailable = retained === null && visibility.selectionUnavailable;
  const teamMissing = retained === null && visibility.status === 'ready' && !visibility.resolution.ok && !teamUnavailable;
  const teamTitle = teamMissing ? t('workflows.start.visibility.team') : null;
  const placeTitles = [
    ...(retained === null && props.startNeedsFolder === true ? [t('newSession.wizardSection.folder')] : []),
    ...(teamTitle === null ? [] : [teamTitle]),
  ];
  const missingInput = blocked?.errorCode === 'missing_required_input' ? resolveWorkflowInputTitle(blocked.definition) : null;
  const neededToStart = missingInput !== null ? joinList([missingInput, ...placeTitles]) : null;
  const earlierReason =
    !acceptedRepeat && roleDraft.status !== 'ready'
      ? roleDraft.status === 'failed'
        ? t('workflows.start.rolesPrefillFailed')
        : t('common.loading')
      : definitionIssue !== null
        ? describeWorkflowCommandBlockedReason({
            reason: 'definition_invalid',
            blockingIssue: definitionIssue,
          })
        : agentReadinessCause;
  const needed = neededToStart ?? (blocked === null && earlierReason === null && placeTitles.length > 0 ? joinList(placeTitles) : null);
  const reason =
    retained !== null
      ? retainedLine
      : placementRefusal?.message ?? startRefusal ?? (teamUnavailable
        ? t('teams.errors.notFound')
        : needed !== null
          ? t('workflows.start.addToStart', { name: needed })
          : blocked !== null
            ? t('workflows.issue.invalid_input')
            : (earlierReason ?? props.startProblem?.message ?? null));
  // Hosted in a composer whose chip names the workflow (New, docked or full page): the chips already say the
  // workflow, its Machine, folder and Agent, so this owner adds only what they don't (owner 08).
  const composerHosted = props.workflowChip !== undefined;
  // 07 §3: an untouched missing value is readiness, not an error. It never interrupts as an alert.
  const readinessOnly =
    placementRefusal === null && (
      retained !== null || startRefusal === undefined && (
      agentReadinessCause !== null ||
      needed !== null ||
      (roleDraft.status === 'loading' && blocked === null))
    );
  // A refused Start is a sentence to read whole: it keeps its own line under the card. A hosted composer's status
  // line holds only what Start still needs, beside its other short facts.
  const reasonInStatusLine = composerHosted && reason !== props.startProblem?.message && reason !== startRefusal;
  const neededMarked = retained === null && placementRefusal === null && startRefusal === undefined && needed !== null;
  const hostStatusBadges = props.statusBadges;
  const statusBadges = React.useMemo(() => {
    if (!reasonInStatusLine || reason === null) return hostStatusBadges;
    const readiness: AgentInputStatusBadge = {
      key: 'workflow-start-readiness', label: reason, testID: `${prefix}-reason`,
      tone: readinessOnly ? 'neutral' : 'warning',
      ...(neededMarked ? { icon: (tint: string) => <Icon name="warning" size={ICON_SIZE.xs} color={tint} /> } : {}),
    };
    return [...(hostStatusBadges ?? []), readiness];
  }, [neededMarked, reasonInStatusLine, hostStatusBadges, prefix, readinessOnly, reason]);
  const visibilityProblem = visibility.error instanceof WorkflowActionError
    ? resolveWorkflowProblemPresentation(visibility.error)
    : null;
  const visibilityHint =
    retained !== null || visibility.status === 'ready'
      ? undefined
      : visibility.status === 'failed'
        ? visibilityProblem?.message ?? t('workflows.start.visibility.loadFailed')
        : t('common.loading');
  const changeText = React.useCallback(
    (name: string, text: string) => {
      // Raw buffers survive intermediate numbers and malformed JSON. Only FIN parses them.
      setRawTextValues({ ...rawTextValues, [name]: text });
    },
    [rawTextValues, setRawTextValues],
  );
  const changeValue = React.useCallback(
    (name: string, value: JsonValue | undefined) => {
      const next = { ...rawTextValues };
      delete next[name];
      setRawTextValues(next);
      changeValues({ ...values, [name]: value });
    },
    [changeValues, values, rawTextValues, setRawTextValues],
  );
  const submit = React.useCallback(() => {
    if (disabled) return;
    const inputs = buildWorkflowRunStartInputs(fields);
    const directory = directoryInput ? inputs?.[directoryInput] : undefined;
    if (typeof directory === 'string') props.onRun(inputs, roleOverrides, visibleTeamId ?? undefined, directory);
    else if (visibleTeamId !== null)
      props.onRun(inputs, roleOverrides, visibleTeamId);
    else if (props.definition) props.onRun(inputs, roleOverrides);
    else props.onRun(inputs);
  }, [
    disabled,
    directoryInput,
    fields,
    props.definition,
    props.onRun,
    roleOverrides,
    visibleTeamId,
  ]);
  useKeyboardShortcutHandlers({ 'workflow.run': submit });
  // Only this sheet can choose a Machine Pool, so whoever has one gets that choice.
  const offersPools = props.startWhenNothingToChoose === true && props.startPlacement?.onChangePool !== undefined;
  const poolScopes = React.useMemo(() => offersPools && props.serverId ? [{ serverId: props.serverId, machines: scopedPlacementMachines ?? [] }]
    : NO_POOL_SCOPES, [offersPools, props.serverId, scopedPlacementMachines]);
  const pools = useMachinePoolProjections(poolScopes)[0];
  const settling = visibility.status === 'loading' || (!acceptedRepeat && roleDraft.status === 'loading')
    || (pools !== undefined && !pools.ready && pools.featureStatus !== 'error' && pools.status !== 'error');
  const nothingToChoose = !disabled && retained === null && props.startProblem == null
    && personFields.length === 0 && visibility.teams.length === 0 && (pools === undefined || (pools.ready && pools.pools.length === 0))
    // The computer and folder are known.
    && (props.startPlacement?.pool != null || (!!props.machineId && !!props.directory?.trim()))
    // What the sheet has to say first: a notice, a further choice, or whose computer this is.
    && !props.notice && !props.extraActionChips?.length && requesterDisclosure === null;
  const openingPressSettled = React.useRef(props.startWhenNothingToChoose !== true);
  React.useEffect(() => {
    if (openingPressSettled.current || settling) return;
    // Decided once: a sheet that turned out to need the person never starts by itself later.
    openingPressSettled.current = true;
    if (nothingToChoose) submit();
  }, [nothingToChoose, settling, submit]);
  const summary = React.useMemo(() => {
    if (!props.definition)
      return (
        props.preview ??
        props.workflowName ??
        t('workflows.start.preview')
      ).replace(/\s*\n\s*/g, ' → ');
    const first = props.definition.blocks[0];
    const last = props.definition.blocks.at(-1);
    const route = first
      ? [
          workflowBlockReferenceLabel(first),
          ...(last && last !== first
            ? [workflowBlockReferenceLabel(last)]
            : []),
        ].join(' → ')
      : '';
    // One step's name is the composer's own text: the route line adds only the count.
    if (!last || last === first) return t('workflows.examples.stepCount', { count: countWorkflowStepsV1(props.definition.blocks) });
    return [
      t('workflows.examples.stepCount', {
        count: countWorkflowStepsV1(props.definition.blocks),
      }),
      route,
    ]
      .filter(Boolean)
      .join(' · ');
  }, [props.definition, props.preview, props.workflowName]);
  // A caller without a description passes the step names; the summary already says the route, so the lead
  // keeps only a real description.
  const stepNamesPreview = React.useMemo(
    () => props.definition?.blocks.map((block) => workflowBlockReferenceLabel(block)).join('\n'),
    [props.definition],
  );
  // The identity lead names the workflow; the fixed chip identifies its saved definition.
  const workflowLabel = [
    t('workflows.start.workflow'),
    ...(props.sourceArtifactId && !props.includesUnsavedEdits
      ? [t('workflows.page.saveStatus.saved')]
      : []),
  ].join(' · ');
  // Start keeps its own word while it works: the spinner replaces it in place and the line beside it
  // says "Starting…", so the pressed button never changes width (DESIGN-16 D11).
  const startLabel =
    retained?.unresolved === true
      ? t('workflows.start.retry.action')
      : t('workflows.start.start');
  const chips = React.useMemo<readonly AgentInputExtraActionChip[]>(
    () => [
      ...(props.workflowChip
        ? [props.workflowChip]
        : [
            createExecutionRunStartContentChip({
              key: 'workflow-start-definition',
              icon: 'git-branch',
              label: workflowLabel,
              controlId: 'workflow',
              placementId: 'workflow',
              pending: true,
              title: t('workflows.start.workflow'),
              testID: `${prefix}-workflow-chip`,
              renderContent: (
                <View style={styles.fields}>
                  <Text style={styles.body}>
                    {props.preview ??
                      props.workflowName ??
                      t('workflows.start.preview')}
                  </Text>
                </View>
              ),
            }),
          ]),
      ...participantFields.map((field, index) => {
        const definition = field.definition;
        const title = resolveWorkflowInputTitle(definition);
        return createExecutionRunStartContentChip({
          key: `workflow-start-input:${definition.name}`,
          icon: 'users',
          controlId: 'workflowInputs',
          placementId: `workflowInputs:${definition.name}`,
          pending: true,
          // The chip reads as who was picked; before a pick, what is needed (dpRev 4).
          label:
            participantLabels[index] ??
            (field.errorCode === 'missing_required_input'
              ? t('workflows.start.inputNeeded', { name: title })
              : title),
          title,
          testID: `${prefix}-${definition.name}-chip`,
          revision: JSON.stringify([field.value, locked]),
          renderContent: (
            <WorkflowRunInputs
              fields={[field]}
              values={values}
              rawTextValues={rawTextValues}
              onChangeText={changeText}
              onChangeValue={changeValue}
              pending={locked}
              machineId={props.machineId ?? null}
              serverId={props.serverId ?? null}
              prefix={prefix}
              optionsConsumer={props.optionsConsumer}
              pickAgentParticipant={props.pickAgentParticipant}
            />
          ),
        });
      }),
      ...(remaining.length === 0 && inputsMissingFields.length === 0
        ? []
        : [
            createExecutionRunStartContentChip({
              key: 'workflow-start-inputs',
              icon: 'sliders-horizontal',
              controlId: 'workflowInputs',
              placementId: 'workflowInputs',
              pending: true,
              label:
                inputsMissingFields.length === 1
                  ? t('workflows.start.neededNamed', {
                      name: resolveWorkflowInputTitle(inputsMissingFields[0]!.definition),
                    })
                  : inputsMissingFields.length > 1
                    ? t('workflows.start.needed', { count: inputsMissingFields.length })
                    : t('workflows.start.inputs'),
              title: t('workflows.start.inputs'),
              testID: `${prefix}-inputs-chip`,
              revision: JSON.stringify([values, rawTextValues, locked]),
              renderContent: (
                <View>
                  {main?.errorCode === 'missing_required_input' ? (
                    <View style={styles.mainReadiness}>
                      <FieldItem label={resolveWorkflowInputTitle(main.definition)}>
                        {/* The footer says it once in the readiness tone; here it is the field's state, as for its siblings. */}
                        <Text style={styles.secondary}>
                          {t('workflows.start.required')}
                        </Text>
                      </FieldItem>
                    </View>
                  ) : null}
                  <WorkflowRunInputs
                    fields={remaining}
                    values={values}
                    rawTextValues={rawTextValues}
                    onChangeText={changeText}
                    onChangeValue={changeValue}
                    pending={locked}
                    machineId={props.machineId ?? null}
                    serverId={props.serverId ?? null}
                    prefix={prefix}
                    optionsConsumer={props.optionsConsumer}
                    pickAgentParticipant={props.pickAgentParticipant}
                  />
                </View>
              ),
            }),
          ]),
      ...startPlacementChips,
      ...(props.extraActionChips ?? []),
      ...(visibility.teams.length === 0
        ? []
        : [
            createExecutionRunStartContentChip({
              key: 'workflow-start-visibility',
              icon: 'users',
              label: visibilityLabel,
              controlId: 'sessionAccess',
              pending: true,
              placement: getWorkflowStartVisibilityChipPlacement(),
              title: t('session.access.title'),
              testID: `${prefix}-visibility-chip`,
              revision: `${visibleTeamId ?? ''}:${locked}`,
              renderContent: (
                <View style={styles.fields}>
                  {visibility.teams.length === 1 && visibleTeamId !== null ? (
                    <Text style={styles.body}>{visibilityLabel}</Text>
                  ) : (
                    <WorkflowRunVisibilityChoice
                      teams={visibility.teams}
                      selectedId={visibleTeamId}
                      onSelect={visibility.onChange}
                      pending={locked}
                    />
                  )}
                  <Text style={styles.secondary}>
                    {t('workflows.start.visibility.transcripts')}
                  </Text>
                </View>
              ),
            }),
          ]),
      ...(!props.definition ||
      (roleIds.length === 0 &&
        roleOverrides.length === 0 &&
        !props.materializedLeaves?.some((leaf) => leaf.role))
        ? []
        : [
            createExecutionRunStartContentChip({
              key: 'workflow-start-roles',
              icon: 'users',
              title: t('workflows.start.rolesTitle'),
              controlId: 'workflowRoles',
              placementId: 'workflowRoles',
              pending: true,
              label:
                roleOverrides.length > 0
                  ? t('workflows.start.rolesChanged', {
                      count: roleOverrides.length,
                    })
                  : t('workflows.start.rolesYour'),
              testID: `${prefix}-roles-chip`,
              revision: JSON.stringify([roleOverrides, locked]),
              renderContent: (
                <View style={styles.fields}>
                  {acceptedRepeat ? (
                    <WorkflowAcceptedRunRoles
                      leaves={props.materializedLeaves ?? []}
                    />
                  ) : roleDraft.status !== 'ready' && retained === null ? (
                    <View>
                      <Text
                        accessibilityRole={
                          roleDraft.status === 'failed' ? 'alert' : undefined
                        }
                        style={styles.body}
                      >
                        {roleDraft.status === 'failed'
                          ? t('workflows.start.rolesPrefillFailed')
                          : t('common.loading')}
                      </Text>
                      {roleDraft.status === 'failed' ? (
                        <RoundButton
                          size="small"
                          title={t('common.retry')}
                          onPress={roleDraft.retry}
                        />
                      ) : null}
                    </View>
                  ) : (
                    <WorkflowRunRoles
                      definition={props.definition}
                      roleIds={roleIds}
                      serverId={props.serverId}
                      machineId={props.machineId ?? null}
                      directory={props.directory ?? null}
                      overrides={roleOverrides}
                      onChange={roleDraft.onChange}
                      pending={locked}
                      prefix={prefix}
                    />
                  )}
                </View>
              ),
            }),
          ]),
      ...(targetReview.length === 0
        ? []
        : [
            createExecutionRunStartContentChip({
              key: 'workflow-start-targets',
              icon: 'stack',
              controlId: 'workflowTargets',
              placement: getWorkflowStepTargetsChipPlacement(),
              pending: true,
              // The chip names what the steps run in, beside "Workflow" ("A session" said nothing there, DESIGN-15 R11).
              label: [
                ...new Set(
                  targetReview.map((leaf) =>
                    leaf.executionTarget.kind === 'session'
                      ? t('workflows.start.targetsSessions')
                      : t('workflows.start.targetsBackground'),
                  ),
                ),
              ].join(' · '),
              title: t('workflows.start.targetsTitle'),
              testID: `${prefix}-targets-chip`,
              renderContent: (
                <View style={styles.fields}>
                  {targetReview.map((leaf) => {
                    const block =
                      leaf.sourceKey === '$root' && props.definition
                        ? walkWorkflowBlocks(props.definition.blocks).find(
                            (candidate) => candidate.id === leaf.blockId,
                          )
                        : null;
                    return (
                      <FieldItem
                        key={JSON.stringify([leaf.sourceKey, leaf.blockId])}
                        label={
                          block
                            ? workflowBlockReferenceLabel(block)
                            : t('workflows.start.workflow')
                        }
                      >
                        <Text style={styles.body}>
                          {leaf.executionTarget.kind === 'session'
                            ? t('workflows.page.sections.aSession')
                            : t('workflows.page.sections.aBackgroundRun')}
                        </Text>
                      </FieldItem>
                    );
                  })}
                </View>
              ),
            }),
          ]),
    ],
    [
      changeText,
      changeValue,
      main,
      missing,
      missingFields,
      inputsMissingFields,
      participantFields,
      participantLabels,
      prefix,
      startPlacementChips,
      canChooseOwnMachine,
      props.extraActionChips,
      props.machineId,
      props.directory,
      props.pending,
      props.preview,
      props.serverId,
      props.optionsConsumer,
      props.pickAgentParticipant,
      values,
      locked,
      props.workflowChip,
      props.workflowName,
      rawTextValues,
      remaining,
      acceptedRepeat,
      props.definition,
      props.materializedLeaves,
      targetReview,
      roleDraft.onChange,
      roleDraft.retry,
      roleDraft.status,
      roleIds,
      roleOverrides,
      visibility.teams,
      visibility.onChange,
      visibilityLabel,
      visibleTeamId,
      workflowLabel,
    ],
  );
  const [machinePickerRequest, setMachinePickerRequest] = React.useState(0);
  const startControl = canChooseOwnMachine ? (
    <View style={styles.start}>
      <RoundButton
        testID={`${prefix}-choose-own-machine`}
        size={phoneSheet ? 'normal' : 'small'}
        title={t('workflows.start.chooseOwnMachine')}
        accessibilityHint={placementRefusal?.message}
        onPress={() => setMachinePickerRequest(request => request + 1)}
      />
    </View>
  ) : (
    <View style={styles.start}>
      <RoundButton
        testID={`${prefix}-run`}
        size={phoneSheet ? 'normal' : 'small'}
        title={startLabel}
        accessibilityLabel={startLabel}
        shortcutCommandId="workflow.run"
        leading={<Icon name={retained?.unresolved === true ? 'arrow-clockwise' : 'play'}
          size={ICON_SIZE.xs} color={disabled ? theme.colors.text.tertiary : theme.colors.button.primary.tint} />}
        disabled={props.pendingApproval != null || (disabled && props.pending !== true)}
        loading={props.pending && props.pendingApproval == null}
        accessibilityHint={reason ?? visibilityHint}
        onPress={submit}
      />
      {runShortcut ? (
        <View testID={`${prefix}-shortcut`} style={styles.shortcut}
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.keyHint}>{runShortcut}</Text>
          <Text style={styles.secondary}>{t('workflows.start.shortcutStarts')}</Text>
        </View>
      ) : null}
    </View>
  );
  const workflowSource = props.sourceArtifactId ? 'artifact' : parseWorkflowDefinitionRefV1(props.optionsConsumer?.workflow)?.kind;
  return (
    <View testID={prefix} style={[styles.root, phoneSheet ? styles.rootFill : null]}>
      <View testID={`${prefix}-${main === null ? 'preview' : 'main'}`}>
        <View style={columnStyle}>
          <View style={columnInnerStyle}>
            {/* Hosted, the workflow's chip is its identity and the chip's popover previews it (description,
                steps, inputs); a second header above the composer would repeat it (owner 08). */}
            {props.definition && props.workflowName && !composerHosted && props.identityOnPage !== true ? <WorkflowStartDetailsLead
              name={props.workflowName} description={main === null || props.preview === stepNamesPreview ? undefined : props.preview} summary={summary}
              source={workflowSource === 'artifact' ? t('workflows.start.library')
                : workflowSource === 'builtin' ? t('workflows.start.builtin')
                  : workflowSource === 'plugin' ? t('workflows.plugins.fromPlugins') : undefined}
              inputs={personFields.map(field => resolveWorkflowInputTitle(field.definition))}>
              {hasWhereChip ? null : props.leadContent}
            </WorkflowStartDetailsLead> : null}
            {/* Hosted, the composer's own chips already say where and with what this starts. */}
            {reviewedDefinition && !composerHosted ? <HappierPageSectionContext.Provider value={REVIEW_ROWS_ON_COLUMN_EDGE}>
              {hasWhereChip ? null : <Item testID={`${prefix}-review-where`} title={t('workflows.page.sections.whereTitle')}
                subtitle={whereSummary} showChevron={false} subtitleLines={0} />}
              {!acceptedRepeat && showsWorkflowAgent
                ? props.agentControl !== undefined && retained === null
                  ? <Item testID={`${prefix}-review-agent`} title={t('workflows.page.sections.agentTitle')}
                      showChevron={false} rightElementOutsidePressable accessoryLayout="adaptive" rightElement={props.agentControl} />
                  : <WorkflowRunAgentSummary definition={reviewedDefinition} serverId={props.serverId}
                    testID={`${prefix}-review-agent`} /> : null}
              <Item testID={`${prefix}-review-target`} title={t('workflows.page.sections.eachStepRunsIn')}
                subtitle={formatWorkflowRunTargetReviewSummary(targetReview, reviewedExecutionTarget)}
                showChevron={false} subtitleLines={0} />
            </HappierPageSectionContext.Provider> : null}
            {reviewCompositionInputs ? <HappierPageSectionContext.Provider value={REVIEW_ROWS_ON_COLUMN_EDGE}>
              <WorkflowReviewCompositionControl inputs={reviewCompositionInputs} values={reviewCompositionValues}
              onChangeValues={changeReviewCompositionValues} machineId={reviewedMachineId} directory={props.directory}
              serverId={props.serverId} disabled={locked || acceptedRepeat} testID={`${prefix}-review-composition`} />
            </HappierPageSectionContext.Provider> : null}
            {main === null ? (props.definition && props.workflowName ? null : (
              <Text
                testID={`${prefix}-summary`}
                selectable
                numberOfLines={1}
                style={styles.summary}
              >
                {summary}
              </Text>
            )) : composerHosted ? null : (
              <Text testID={`${prefix}-main-label`} style={styles.mainLabel}>
                {resolveWorkflowInputTitle(main.definition)}
              </Text>
            )}
          </View>
        </View>
        <PluginContextualResourceStoreProvider>
          <AgentInput
            placementContext="workflow"
            // A Run review card is narrower than its window: its chips wrap rather than clip under Start
            // on a phone (FIN QA-DESIGN-R3), as a step card's do.
            hostActionBarLayout="wrap"
            panelPresentation="document"
            trailingAccessory={startControl}
            {...(props.contentPaddingHorizontal === undefined
              ? {}
              : { contentPaddingHorizontal: props.contentPaddingHorizontal })}
            surfaceGroup={props.surfaceGroup}
            {...(canChooseOwnMachine ? undefined : props.authoringControls)}
            value={
              main === null
                ? (props.retainedText ?? props.preview ??
                  props.workflowName ??
                  t('workflows.start.preview'))
                : (rawTextValues[main.definition.name] ??
                  formatWorkflowInputValue(main.value))
            }
            displayUnboundSessionReferences={main !== null}
            onChangeText={main === null ? undefined : (text) => changeText(main.definition.name, text)}
            placeholder={
              main === null
                ? t('workflows.start.preview')
                : (main.definition.presentation?.placeholder === undefined
                  ? main.definition.description ?? resolveWorkflowInputTitle(main.definition)
                  : resolveWorkflowInputCopy(main.definition.presentation.placeholder))
            }
            inputAccessibilityLabel={
              main === null
                ? t('workflows.start.preview')
                : resolveWorkflowInputTitle(main.definition)
            }
            inputAccessibilityHint={
              main?.blocking ? (reason ?? undefined) : undefined
            }
            disabled={locked}
            onComposerFocusRequestChange={onComposerFocusRequestChange}
            voiceAffordance="none"
            autocompleteKinds={EMPTY_AUTOCOMPLETE_KINDS}
            autocompleteSuggestions={EMPTY_AUTOCOMPLETE_SUGGESTIONS}
            extraActionChips={chips}
            openActionChipRequest={canChooseOwnMachine && machinePickerRequest > 0 ? {
              chipKey: WORKFLOW_START_WHERE_CHIP_KEY,
              key: String(machinePickerRequest),
            } : null}
            statusBadges={statusBadges}
            statusTrailingActions={props.statusTrailingActions}
            connectionStatus={props.connectionStatus}
            statusCard={props.statusCard}
            {...(props.maxWidthCap === undefined ? {} : { maxWidthCap: props.maxWidthCap })}
          />
        </PluginContextualResourceStoreProvider>
        {canChooseOwnMachine ? null : <WorkflowRequesterDisclosureView model={requesterDisclosure} />}
      </View>
      <View style={[columnStyle, phoneSheet ? styles.footerAtFoot : null]}>
        <View
          testID={`${prefix}-footer`}
          style={[columnInnerStyle, styles.footer, phoneSheet ? styles.footerStacked : null]}
        >
          <View testID={`${prefix}-status`} style={[styles.status, phoneSheet ? styles.statusStacked : null]}>
            {/* What Start still needs sits directly under the composer card, before the facts about the Run
                (FIN-DESIGN-ACCEPT-10 P6). */}
            {reason === null || reasonInStatusLine ? null : (
              <View
                testID={`${prefix}-reason`}
                style={styles.readiness}
                {...(readinessOnly
                  ? {}
                  : props.startProblem?.accessibilitySemantics === 'status'
                    ? { accessibilityLiveRegion: 'polite' as const }
                    : { accessibilityRole: 'alert' as const })}
              >
                {neededMarked ? (
                  <Icon
                    name="warning"
                    size={ICON_SIZE.xs}
                    color={theme.colors.state.warning.foreground}
                  />
                ) : null}
                <Text
                  testID={`${prefix}-reason-text`}
                  style={
                    retained !== null || (readinessOnly && neededMarked)
                      ? styles.readinessText
                      : readinessOnly
                        ? styles.secondary
                        : props.startProblem?.accessibilitySemantics === 'status'
                          ? styles.secondary
                          : styles.required
                  }
                >
                  {reason === props.startProblem?.message && props.startProblem.declinedByAccountId ? (
                    <WorkflowApprovalDeclineReason
                      serverId={props.serverId ?? null}
                      decidingAccountId={props.startProblem.declinedByAccountId}
                      fallback={reason}
                    />
                  ) : reason}
                </Text>
              </View>
            )}
            {props.startProblem?.machineLink ? (
              <WorkflowRefusalMachineLink link={props.startProblem.machineLink} onLeave={props.onCancel}
                testID={`${prefix}-start-problem-machine`} />
            ) : null}
            {props.notice ? (
              <Text style={styles.secondary}>{props.notice}</Text>
            ) : null}
            {props.reconciling ? (
              <Text
                testID={`${prefix}-reconciling`}
                accessibilityLiveRegion="polite"
                style={styles.secondary}
              >
                {t('workflows.start.stillStarting')}
              </Text>
            ) : null}
            {props.pendingApproval ? (
              props.pendingApproval.waiting ? (
                <View style={styles.readiness}>
                  <ActionApprovalPendingNotice
                    testID={`${prefix}-approval`}
                    presentation="line"
                    message={t('approvals.waitingForYou')}
                    onOpenApproval={props.pendingApproval.reopen}
                  />
                  <SectionActionButton
                    testID={`${prefix}-approval-cancel`}
                    title={t('approvals.cancelRequest')}
                    loading={props.pendingApproval.cancelling}
                    onPress={props.pendingApproval.cancel}
                  />
                </View>
              ) : null
            ) : props.pending && !props.reconciling ? (
              <WorkflowStartingLine
                testID={`${prefix}-starting`}
                style={styles.secondary}
                serverId={props.serverId ?? null}
                computer={props.pendingComputer ?? null}
                machineId={retained?.project?.machineId ?? null}
                stop={props.pendingStop}
              />
            ) : props.pendingStop ? <WorkflowPendingRunStopButton {...props.pendingStop} /> : null}
            {props.includesUnsavedEdits ? (
              <Text testID={`${prefix}-unsaved`} style={styles.secondary}>
                {t('workflows.start.unsaved')}
              </Text>
            ) : null}
            {/* "Runs on your machines" is only true on the person's own Machine; a shared Machine says
                whose it is in the disclosure above instead. */}
            {visibility.shared && !canChooseOwnMachine && requesterDisclosure === null ? (
              <Text testID={`${prefix}-own-machines`} style={styles.secondary}>
                {t('workflows.start.visibility.machines')}
              </Text>
            ) : null}
            {selectedTeam?.sessionCreationPolicy === 'team_required' ? (
              <Text
                testID={`${prefix}-team-required`}
                accessibilityLiveRegion="polite"
                style={styles.secondary}
              >
                {t('workflows.start.visibility.requiredSessionsEditable')}
              </Text>
            ) : null}
            {retained !== null ? null : visibility.status !== 'ready' ? (
              <View style={styles.readiness}>
                <Text
                  role={
                    visibility.status === 'failed' ? visibilityProblem?.accessibilitySemantics ?? 'alert' : undefined
                  }
                  style={styles.visibilityStatus}
                >
                  {visibilityHint}
                </Text>
                {visibility.status === 'failed' && (!visibilityProblem || visibilityProblem.repair === 'retry') ? (
                  <RoundButton
                    testID={`${prefix}-visibility-retry`}
                    size="small"
                    title={t('common.retry')}
                    onPress={visibility.retry}
                  />
                ) : null}
              </View>
            ) : null}
            {props.startProblem?.technicalDetails ? (
              <TechnicalDetailsDisclosure title={t('workflows.run.technicalDetails')}
                testID={`${prefix}-start-problem-details`}
                lines={props.startProblem.technicalDetails} />
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}

function WorkflowRunVisibilityChoice(
  props: Readonly<{
    teams: readonly Readonly<{ id: string; name: string | null }>[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    pending: boolean;
  }>,
) {
  const [open, setOpen] = React.useState(false);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      selectedId={props.selectedId}
      items={props.teams.map((team) => ({
        id: team.id,
        title: team.name ?? team.id,
        disabled: props.pending,
      }))}
      itemTrigger={{
        title: t('workflows.start.visibility.chooseTeam'),
        itemProps: { disabled: props.pending },
      }}
      onSelect={(id) => {
        props.onSelect(id);
        setOpen(false);
      }}
    />
  );
}

/** A choice, several choices, or a value a custom picker returned (already validated by its host). */
function readWorkflowSelection(value: unknown): JsonValue | undefined {
  if (!Array.isArray(value)) return readActionInputOptionValue(value);
  return value.flatMap((item) => {
    const option = readActionInputOptionValue(item);
    return option === undefined ? [] : [option];
  });
}

function isParticipantInput(definition: WorkflowInputDefinition): boolean {
  return (
    definition.inputType !== undefined &&
    'hostType' in definition.inputType &&
    definition.inputType.hostType === 'agentParticipant'
  );
}

/** A chosen participant reads as its session or model; other choice fields keep their option labels. */
function WithParticipantLabel(
  props: Readonly<{
    participant: boolean;
    value: unknown;
    serverId: string | null;
    children: (valueLabel: string | undefined) => React.ReactElement;
  }>,
): React.ReactElement {
  return props.participant && props.value !== undefined ? (
    <ParticipantLabel value={props.value} serverId={props.serverId}>
      {props.children}
    </ParticipantLabel>
  ) : (
    props.children(undefined)
  );
}

function ParticipantLabel(
  props: Readonly<{
    value: unknown;
    serverId: string | null;
    children: (valueLabel: string | undefined) => React.ReactElement;
  }>,
): React.ReactElement {
  return props.children(
    useExecutableParticipantLabel(props.value, props.serverId),
  );
}

/** The one choice a Session the start fills in rests on, before the Sessions a person may name instead. */
const ORIGIN_SESSION_VALUE = null;

function WithReviewerOptions(
  props: Readonly<{
    value: unknown;
    options: readonly ActionInputOption[];
    serverId: string | null;
    children: (options: readonly ActionInputOption[]) => React.ReactElement;
  }>,
): React.ReactElement {
  return props.children(
    useReviewerInputOptions(props.value, props.options, props.serverId),
  );
}

/** Only mounted while Inputs is open; option reads stay local to this leaf. */
export function WorkflowRunInputs(
  props: Readonly<{
    fields: readonly WorkflowRunInputFieldState[];
    values: WorkflowRunComposerProps['values'];
    rawTextValues: Readonly<Record<string, string>>;
    onChangeText: (name: string, text: string) => void;
    onChangeValue: (name: string, value: JsonValue | undefined) => void;
    pending: boolean;
    machineId: string | null;
    serverId: string | null;
    prefix: string;
    /** The fields stand on their surface's own text edge. */
    flush?: boolean;
    optionsConsumer?: WorkflowRunComposerProps['optionsConsumer'];
    pickAgentParticipant?: WorkflowRunComposerProps['pickAgentParticipant'];
    /** Catalog-facing copy; input names and option values remain the authored contract. */
  }>,
) {
  const { theme } = useUnistyles();
  const router = useRouter();
  const accountLifetime = useWorkflowAccountLifetime();
  const selectTheme = usePluginUiTheme(theme);
  const participantPicker = useInlineExecutableParticipantPicker();
  // Every Run form (composer, trigger, Run again) shows only what a person is asked for.
  const fields = React.useMemo(
    () =>
      props.fields.filter(
        (field) => isWorkflowPersonInput(field.definition),
      ),
    [props.fields],
  );
  const pick = props.pickAgentParticipant ?? participantPicker.pick;
  const pickAgentParticipant: NonNullable<WorkflowRunComposerProps['pickAgentParticipant']> = (request) => pick({ ...request,
    needsNewAgent: fields.some((field) => field.needsNewAgent && field.definition.name === request.field) });
  const requests = fields.map(({ definition }) => ({
    field: workflowInputToFieldHint(definition, resolveWorkflowInputCopy),
    draftInput: props.values,
    ...(props.optionsConsumer ? { consumer: props.optionsConsumer } : {}),
  }));
  const {
    resolveOptions,
    state: optionsState,
    retry,
    snapshot,
  } = useInputFieldOptions({
    requests,
    machineId: props.machineId,
    sessionId: null,
    serverId: props.serverId,
    accountLifetime,
    enabled: fields.some(
      (field) =>
        field.definition.optionsSourceId !== undefined ||
        field.definition.inputType !== undefined,
    ),
  });
  return (
    <InputTypePickerHostProvider
      enabled={fields.some((field) => field.definition.inputType !== undefined)}
      {...resolveOptions.pickerContext}
      pickAgentParticipant={pickAgentParticipant}
      contextKey={JSON.stringify([
        props.optionsConsumer,
        props.values,
        snapshot,
      ])}
    >
      <CoreCollectionScope>
        <View style={[styles.fields, props.flush ? styles.flushFields : undefined]}>
          {participantPicker.body}
          {/* The input port owns this pending request. Retain its field while Browse is visible. */}
          <View style={[styles.inputFields, participantPicker.body ? styles.hiddenFields : undefined]}
            accessibilityElementsHidden={participantPicker.body !== null}
            importantForAccessibility={participantPicker.body ? 'no-hide-descendants' : 'auto'}>
          {fields.map((field, index) => {
            const definition = field.definition;
            const hint = requests[index]!.field;
            const title = hint.title;
            const id = `${props.prefix}-${definition.name}`;
            const repair =
              field.errorCode === 'missing_required_input'
                ? t('workflows.start.required')
                : describeWorkflowInputRepair({
                    valueType: definition.valueType,
                    errorCode: field.errorCode,
                    needsNewAgent: field.needsNewAgent,
                  });
            // A choice or yes/no control already shows its default selected, so only a field that cannot show it says it.
            const controlShowsDefault = isWorkflowChoiceInput(definition) || definition.valueType === 'boolean';
            const state =
              props.values[definition.name] === undefined &&
              props.rawTextValues[definition.name] === undefined &&
              !field.filledByOriginSession
                ? definition.default === undefined
                  // What a choice left open means is said while it is open.
                  ? isWorkflowChoiceInput(definition) && !definition.required && hint.description
                    ? `${t('workflows.start.optional')} · ${hint.description}`
                    : t('workflows.start.optional')
                  : controlShowsDefault
                    ? hint.description
                    : t('workflows.start.defaultValue', { value: formatWorkflowInputValue(definition.default) })
                : hint.description;
            if (isWorkflowChoiceInput(definition)) {
              const listed = resolveOptions(hint);
              const available = field.filledByOriginSession
                ? [{ value: ORIGIN_SESSION_VALUE, label: t('workflows.page.inspector.originSession') }, ...listed]
                : listed;
              const fieldValue = field.value === undefined && field.filledByOriginSession
                ? ORIGIN_SESSION_VALUE : field.value;
              const optionState = optionsState(hint);
              const selected = readWorkflowSelection(fieldValue);
              const emptyAction = props.pending ? undefined : readOptionSourceEmptyState(hint.optionsSourceId
                ?? (hint.inputType && 'hostType' in hint.inputType ? inputTypeOptionsSourceId(hint.inputType) : undefined)).action;
              const choice = (options: readonly ActionInputOption[]) => (
                <FieldItem
                  key={definition.name}
                  label={title}
                  supportingText={repair ?? state}
                >
                  <WithParticipantLabel
                    participant={isParticipantInput(definition)}
                    value={field.value}
                    serverId={props.serverId}
                  >
                    {(valueLabel) => (
                      <HappierInputField<ActionInputOptionValue>
                        frame="none"
                        field={hint}
                        value={fieldValue}
                        {...(valueLabel === undefined ? {} : { valueLabel })}
                        selection={selected}
                        options={options}
                        optionsStatus={optionState.status}
                        optionsNotice={<ActionInputOptionsNotice state={optionState} retry={() => retry()} />}
                        optionsEmptyAction={emptyAction && <RoundButton testID={`${id}-empty`} size="small" display="secondary"
                          title={emptyAction.label}
                          onPress={() => router.push(emptyAction.href as Parameters<typeof router.push>[0])} />}
                        isEqual={isSameActionInputOptionValue}
                        keyForOption={(option) =>
                          actionInputOptionValueKey(option.value)
                        }
                        theme={selectTheme}
                        disabled={props.pending}
                        testID={id}
                        onChange={(value) =>
                          props.onChangeValue(
                            definition.name,
                            value === ORIGIN_SESSION_VALUE && field.filledByOriginSession
                              ? undefined
                              : readWorkflowSelection(value),
                          )
                        }
                      />
                    )}
                  </WithParticipantLabel>
                </FieldItem>
              );
              return isReviewerChoiceInput(definition) ? (
                <WithReviewerOptions key={definition.name} value={field.value} options={available} serverId={props.serverId}>
                  {choice}
                </WithReviewerOptions>
              ) : (
                choice(available)
              );
            }
            // A yes/no input is one more field in this stack: its label, the choice beneath it and its
            // state under that, on the same edge as its sibling fields (a page row's inset would step it in).
            if (definition.valueType === 'boolean')
              return (
                <FieldItem
                  key={definition.name}
                  label={title}
                  supportingText={repair ?? state}
                >
                  <View style={styles.choice}>
                    <SegmentedTabBar<'unset' | 'yes' | 'no'>
                      role="radiogroup"
                      segmentSizing="content"
                      accessibilityLabel={title}
                      activeTabId={
                        field.value === true
                          ? 'yes'
                          : field.value === false
                            ? 'no'
                            : 'unset'
                      }
                      tabs={[
                        ...(!definition.required
                          ? [
                              {
                                id: 'unset' as const,
                                label: t('workflows.page.blocks.notSet'),
                              },
                            ]
                          : []),
                        { id: 'yes' as const, label: t('common.yes') },
                        { id: 'no' as const, label: t('common.no') },
                      ]}
                      onSelectTab={(value) =>
                        props.onChangeValue(
                          definition.name,
                          value === 'unset' ? undefined : value === 'yes',
                        )
                      }
                      disabled={props.pending}
                      testIDPrefix={id}
                    />
                  </View>
                </FieldItem>
              );
            const value =
              props.rawTextValues[definition.name] ??
              (definition.valueType === 'json' && field.value !== undefined
                ? JSON.stringify(field.value)
                : formatWorkflowInputValue(field.value));
            // A missing required value is readiness, said as supporting text; only a value the person
            // typed that cannot be used is an error on the field (07 §3: untouched fields never show errors).
            const missingRequired =
              field.errorCode === 'missing_required_input';
            return (
              <FieldItem
                key={definition.name}
                label={title}
                supportingText={missingRequired ? (repair ?? state) : state}
              >
                <FieldTextInput
                  testID={id}
                  value={value}
                  accessibilityLabel={title}
                  placeholder={hint.placeholder}
                  error={missingRequired ? null : repair}
                  multiline={definition.valueType !== 'number'}
                  monospace={definition.valueType === 'json'}
                  inputMode={
                    definition.valueType === 'number' ? 'decimal' : undefined
                  }
                  editable={!props.pending}
                  onChangeText={(text) =>
                    props.onChangeText(definition.name, text)
                  }
                />
              </FieldItem>
            );
          })}
          </View>
        </View>
      </CoreCollectionScope>
    </InputTypePickerHostProvider>
  );
}
