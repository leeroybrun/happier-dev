import { themeSurfaceDataSet } from '@happier-dev/plugin-sdk/ui';
import { useHappierThemeSurfaceOverridesEnabled } from '@happier-dev/plugin-ui/presentation';
import { themeSurfaceStyles } from '@/theme/css/themeSurfaceStyles';
import { readSessionRecordingVisibility } from '@/sync/store/sessionRecordingVisibility';
import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { useAiLaunchProfilesForLegacyUi } from '@/sync/store/useAiLaunchProfiles';
import type { PromptPickerOpenRequest } from './commandMenu/promptPickerActionPort';
import { retryableLazy } from '@/components/ui/performance/retryableLazy';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents';
import type { ComposerOptionsInputV1 } from '@happier-dev/protocol/embed';
import { normalizeSessionAddress, sessionAddressKey, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import { reportSessionTypingEdit, stopSessionTyping } from '@/sync/domains/session/humanPresence/sessionHumanPresenceRuntime';
import * as React from 'react';
import { Image } from 'expo-image';
import {
    View,
    Dimensions,
    Platform,
    useWindowDimensions,
    ViewStyle,
    Pressable,
    ScrollView,
    type LayoutChangeEvent,
} from 'react-native';
import { layout } from '@/components/ui/layout/layout';
import { useComposerKeyboardLayout as useComposerKeyboardLayoutContext } from '@/components/sessions/keyboardAvoidance/ComposerKeyboardContext';
import { ReportComposerBottomSheetHeightContext, useReportComposerOverlayOpen } from '@/components/sessions/keyboardAvoidance/ComposerKeyboardContext';
import { usePaneMainColumn } from '@/components/appShell/panes/mainColumn/usePaneMainColumn';
import {
    KeyPressEvent,
    type MultiTextInputSubmitBehavior,
} from '@/components/ui/forms/MultiTextInput';
import { MULTI_TEXT_INPUT_BASE_LINE_HEIGHT } from '@/components/ui/forms/multiTextInputTypography';
import { resolveComposerEditorLineHeightPx } from '@/components/ui/forms/composerEditor/composerEditorLineHeight';
import { scaleTextStyle } from '@/components/ui/text/uiFontScale';
import { composerReferencesFromStructuredMentions, composerStructuredMentionsFromReferences } from '@/components/sessions/composer/composerScopeAdapters';
import type { ComposerEditorReference, ComposerEditorDecoration, ComposerEditorHistoryEffect } from '@/components/ui/forms/composerEditor/composerEditorTypes';
import { buildMentionRefV1, parseMentionRefV1, MENTION_KIND_V1, readMentionRefOpaqueForKindV1 } from '@happier-dev/protocol/runtime/input/mentionRefV1';
import { formatInlineReferenceTokenV1, INLINE_REFERENCE_ATTACHMENT_SCHEME_V1, INLINE_REFERENCE_HREF_PREFIX_V1, scanInlineReferenceTokensV1 } from '@happier-dev/protocol/runtime/input/inlineReferenceTokenV1';
import { planComposerAttachmentReferenceRemoval } from '@/components/sessions/composer/composerAttachmentReferences';
import { restoreFocusToBestTarget, type FocusReturnRef } from '@/keyboard/focusReturn';
import { PastedTextAttachmentEditor } from './components/PastedTextAttachmentEditor';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { formatSessionInputMentionMarkerV1 } from '@happier-dev/protocol/sessions/messages/sessionInputReferenceProjectionV1';
import { parseComposerStructuredInputMentionsForText } from '@/sync/domains/input/draftValues/sessionDraftValueTypes';
import { planComposerReferenceInsertion, recordComposerReferencePublication, readRecentComposerReferenceInsertions, type ComposerReferenceInsertion } from '@/components/sessions/composer/composerReferenceInsertion';
import { applyRecentComposerSkillSelection, buildComposerRecentReferenceSuggestions } from '@/components/sessions/composer/composerRecentReferences';
import { readQuickOpenRecentFiles } from '@/components/workspaces/files/useQuickOpenEmptyState';
import { readComposerSessionSuggestionItems } from '@/sync/domains/input/suggestionSession';
import { readSessionListMeaningfulActivityAt } from '@/sync/domains/session/listing/sessionListOrderingRules';
import { readRegisteredStorageState } from '@/sync/domains/state/storageStateReaderBridge';
import { retainShallow } from '@/sync/domains/state/structuralSharing';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getCurrentAuth } from '@/auth/context/currentAuth';
import { navigateToSession } from '@/hooks/session/useNavigateToSession';
import { useDestinationRouter } from '@/components/appShell/workspace/DestinationInstanceHost';
import { useWorkspaceFileOpener } from '@/components/workspaces/files/useWorkspaceFileOpener';
import { readProjectWorkspaceRefs } from '@/sync/store/domains/projectAccountRows';
import { resolveWorkspaceRefByScope } from '@/sync/domains/workspaces/workspaceRefs';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { isSafeWorkspaceRelativePath } from '@/utils/path/isSafeWorkspaceRelativePath';
import { isAbsoluteLocalPath, normalizeRelativeLocalPath, resolvePathRelativeToRoot } from '@/utils/path/resolvePathRelativeToRoot';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { Typography } from '@/constants/Typography';
import type {
    PermissionMode,
    ModelMode,
} from '@/sync/domains/permissions/permissionTypes';
import type { ModelCatalogNames, ModelOption } from '@/sync/domains/models/modelOptions';
import {
    EXTENDED_CONTEXT_MODEL_TOGGLE_OPTION_ID,
    resolveExtendedContextModelIdForToggle,
} from '@/sync/domains/models/extendedContextModelControl';
import type { CurrentSessionRunnerProcessIdentity } from '@/sync/domains/models/resolveSessionModelSelectionDisposition';
import { ReportedModelStatusIcon } from '@/components/sessions/modelPicker/reportedModelPresentation';
import { buildSessionModelSelectedTriggerPresentation } from '@/components/sessions/modelPicker/buildSessionModelPickerSections';
import { isSessionModelRefSourceBound } from '@happier-dev/protocol/providers/selection/v2';
import { Modal } from '@/modal';
import {
    hapticsLight,
    hapticsError,
} from '@/components/ui/theme/haptics';
import { type ShakeInstance } from '@/components/ui/feedback/Shaker';
import {
    findActiveWord,
    type ActiveWord,
} from '@/components/autocomplete/findActiveWord';
import {
    useActiveSuggestions,
    resolveActiveSuggestionsHandler,
    type ActiveSuggestionsHandler,
    type ActiveSuggestionsSource,
} from '@/components/autocomplete/useActiveSuggestions';
import { resolveComposerSuggestionKind } from '@/components/autocomplete/composerSuggestionKinds';
import { resolveComposerSuggestionKindIdsForTrigger, type ComposerSuggestionKindId } from '@/components/autocomplete/composerSuggestionGrammar';
import { SegmentedTabBar } from '@/components/ui/navigation/SegmentedTabBar';
import { EmptyState } from '@/components/ui/empty/EmptyState';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import {
    TextInputState,
    MultiTextInputHandle,
} from '@/components/ui/forms/MultiTextInput';
import { applySuggestion } from '@/components/autocomplete/applySuggestion';
import {
    resolveCommandMenuComboboxAccessibility,
    useCommandMenuKeyboard,
    type CommandMenuAnchor,
} from '@/components/ui/commandMenu';
import { useTextInputCaretRect } from '@/hooks/ui/textInputCaretRect';
import type { OptionPickerProbeState } from '@/components/sessions/pickers/OptionPickerOverlay';
import {
    StyleSheet,
    useUnistyles,
} from 'react-native-unistyles';
import {
    useSetting,
    useActiveServerAccountScope,
} from '@/sync/domains/state/storage';
import { useUserMessageHistory } from '@/hooks/session/useUserMessageHistory';
import type { NewSessionAfterSendMode } from '@/sync/domains/settings/registry/account/accountSessionCreationSettingDefinitions';
import { ComposerHistorySwipeArea, type ComposerHistoryDirection } from './ComposerHistorySwipeArea';
import { AgentInputKeyboardAccessory } from './components/AgentInputKeyboardAccessory';
import { useComposerKeepsFocusAfterSend } from './hooks/useComposerKeepsFocusAfterSend';
import { buildAgentInputSendMenuItems } from './agentInputSendOptions';
import { getAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/connectionManager';
import { Theme } from '@/theme';
import { t } from '@/text';
import { Metadata } from '@happier-dev/session-core/state';
import {
    getProfileEnvironmentVariables,
    type AIBackendProfile,
} from '@/sync/domains/profiles/profileCompatibility';
import {
    DEFAULT_AGENT_ID,
    type AgentId,
} from '@/agents/catalog/catalog';
import { AgentGlyphSlotMark, AgentIcon } from '@/agents/registry/AgentIcon';
import { resolveBrandMarkGlyphSlotPx } from '@/components/ui/icons/iconOpticalAlignment';
import { AGENT_INPUT_CHIP_ICON_SIZE_PX } from './definitions/agentInputChipIconMetrics';
import { AgentCatalogIdentityIcon } from '@/agents/presentation/AgentCatalogIdentityIcon';
import type { ResolvedAgentCatalogEntry } from '@/agents/backendCatalog/agentCatalogProjection';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
// From the registry rather than the catalog facade: this narrows an id the picker
// supplied, which is the same check the send control's presentation resolver makes.
import { isBundledAgentId } from '@/agents/registry/registryCore';
import { resolveProfileById } from '@/sync/domains/profiles/profileUtils';
import { getProfileDisplayName } from '@/components/profiles/profileDisplay';
import { useScrollEdgeFades } from '@/components/ui/scroll/useScrollEdgeFades';
import { AgentInputScrollableChipRow } from './layout/AgentInputScrollableChipRow';
import { PathAndResumeRow } from './layout/PathAndResumeRow';
import { resolveAgentInputColumn } from './layout/agentInputColumn';
import { resolveAgentInputFolderChipState, type AgentInputFolderChipState } from './definitions/AgentInputFolderChip';
import {
    shouldShowSecondaryControlRow,
    type AgentInputActionBarLayout,
    resolveAgentInputActionBarLayout,
} from './layout/actionBarLogic';
import { useFeatureEnabled } from '@/hooks/server/useFeatureEnabled';
import {
    useSessionAuthoringComposerDictation,
} from '@/components/sessions/authoring/SessionAuthoringComposer';
import { VoiceComposerPlanetMount } from '@/components/voice/composer/VoiceComposerPlanetMount';
import {
    VOICE_ATTEMPT_IDLE_TARGET_GLOBAL,
    type VoiceAttemptIdleTarget,
} from '@/components/voice/attempt/useVoiceAttemptControl';
import {
    clampNumber,
    computeAgentInputKeyboardOpenVariableSectionMaxHeight,
    computeMeasuredPanelInputMaxHeight,
    resolveAgentInputHostPanelHeights,
    type AgentInputPanelMaxHeightMode,
} from './inputMaxHeight';
import { useAgentInputDefaultMaxHeight } from './useAgentInputDefaultMaxHeight';
import { shouldRenderPermissionChip } from './permissionChipVisibility';
import { type AgentInputContentPopoverConfig } from './components/AgentInputContentPopover';
import { AgentInputEngineDetail } from './components/AgentInputEngineDetail';
import { SessionModelSourceBrowseHandoffContext, type SessionModelSourceBrowseHandoff } from '@/components/sessions/modelPicker/SessionModelSourceBrowseHandoff';
import {
    SessionInstrumentStrip,
    type SessionInstrumentStripConnectionStatus,
    type SessionInstrumentStripPermission,
    type SessionInstrumentStripQuota,
} from './instrumentStrip';
import { mergeOptionPickerProbes } from '@/components/sessions/pickers/mergeOptionPickerProbes';
import { AgentInputAttachmentsRow, AgentInputAttachmentsSummaryChip, AgentInputNativeAttachmentViewport } from './components/AgentInputAttachmentsRow';
import { AgentInputReadOnlyDocumentText, AgentInputTextField, AgentInputTextSync } from './components/AgentInputTextLeaves';
import { resolveComposerReferenceChipLabel } from './composerReferenceChipLabel';
import { resolveAgentInputEngineOptionId } from './controls/resolveAgentInputEngineOptionId';
import { openComposerPlacementCustomizer } from './components/openComposerPlacementCustomizer';
import { AgentInputOverlayLayer } from './components/AgentInputOverlayLayer';
import { AgentInputExpansionToggle } from './components/AgentInputExpansionToggle';
import { AgentInputPermissionRequests } from './components/AgentInputPermissionRequests';
import { useRetainedToolCallLocations } from '@/utils/sessions/permissions/useRetainedToolCallLocations';
import { useOptionalSessionTranscriptSource, useSessionTranscriptSource } from '@/components/sessions/transcript/source/SessionTranscriptSourceContext';
import { useComposerFieldTextStyle } from '@/components/sessions/transcript/transcriptMarkdownTypography';
import { resolveArmedComposerContinuation, type ArmedRouteContinuation } from './components/agentContinuationSubmitPresentation';
import { AgentInputSubmitButton } from './components/AgentInputSubmitButton';
import type { MountedPermissionComposer } from '@/components/sessions/composer/sessionPermissionComposer';
import { resolveComposerStopPlacement } from './composerStopPlacement';
import { useAgentInputActionMenuControls } from './controls/useAgentInputActionMenuControls';
import { AGENT_INPUT_COMPACT_CONTROL_IDS } from './controls/agentInputControlRegistry';
import { useAgentInputCoreControlHandlers } from './controls/useAgentInputCoreControlHandlers';
import { useRenderedAgentInputControlRows } from './controls/useRenderedAgentInputControlRows';
import { useSessionAuthoringControls, type SessionAuthoringControlsInput } from '@/components/sessions/authoring/controls/useSessionAuthoringControls';
import { recordLargeTextInputDiagnostic } from '@/utils/system/userInteractionDiagnostics';
import { buildAgentInputSelectionOverlayViewModel } from './selection/buildAgentInputSelectionOverlayViewModel';
import { useAgentInputSelectionAnchors } from './selection/useAgentInputSelectionAnchors';
import { useAgentInputSelectionOverlayController } from './selection/useAgentInputSelectionOverlayController';
import type { AgentInputSelectionOverlayId } from './selection/agentInputSelectionOverlayTypes';
import { deferAgentInputPopoverClose } from './selection/deferAgentInputPopoverClose';
import { useAgentInputExternalPickerRequest } from './selection/useAgentInputExternalPickerRequest';
import type {
    AcpConfigOption,
    AcpConfigOptionValueId,
} from '@/sync/domains/sessionControl/configOptionsControl';
import type { PendingPermissionRequest } from '@/utils/sessions/sessionUtils';
import { isBuiltInOpenApprovalArtifactForSession,
    type OpenApprovalAttentionArtifactForSession } from '@/sync/domains/artifacts/approvalArtifacts';
import {
    selectComposerApprovalRequestsForSurface,
    useComposerApprovalRequests,
} from '@/components/tools/shell/approvals/failedApprovalDismissal';
import { Text, TextSelectabilityScope } from '@/components/ui/text/Text';
import { GlassSurface } from '@/components/ui/glass/GlassSurface';
import type { GlassSurfaceGroup } from '@/components/ui/glass/glassMaterial';
import { isGlassComposerSurface } from './composerSurfaceStyle';
import { resolveComposerSelectionRestore } from './composerSelectionRestore';
import {
    AGENT_INPUT_ACTION_CHIP_ICON_ONLY_STYLE,
    AGENT_INPUT_ACTION_CHIP_HEIGHT_PX,
    AGENT_INPUT_ACTION_CHIP_PRESSED_STYLE,
    AGENT_INPUT_ACTION_CHIP_STYLE,
    AGENT_INPUT_FIELD_PADDING_Y,
    AGENT_INPUT_FIELD_RHYTHM,
    AGENT_INPUT_NATIVE_FIELD_PADDING_Y,
    AGENT_INPUT_FIELD_CONTAINER_STYLE,
    AGENT_INPUT_FIELD_TO_CHIP_RAIL_GAP_PX,
    AGENT_INPUT_PANEL_PADDING_BOTTOM,
    AGENT_INPUT_ACTION_CHIP_GAP_X,
    AGENT_INPUT_CARD_CONTENT_LEADING_INSET,
    AGENT_INPUT_FIELD_CONTAINER_PADDING_Y,
    resolveAgentInputPanelPaddingTop,
    resolveAgentInputPhonePanelPaddingX,
    resolveAgentInputFieldContainerRhythmStyle,
    useAgentInputFieldRhythm,
    NATIVE_ACTION_CHIP_GAP_Y,
    NEW_SESSION_RESTING_RAILS_HEIGHT_PX,
    resolveAgentInputActionChipTextStyle,
    resolveAgentInputBandStyle,
    resolveAgentInputPanelLayoutStyle,
    resolveAgentInputPanelMaterial,
    resolveAgentInputPanelInnerShadowStyle,
    resolveAgentInputPanelShadowStyle,
    resolveAgentInputPhonePanelLayoutStyle,
    resolveAgentInputPanelCapStyle,
    AGENT_INPUT_FIELD_ACCESSORY_EDGES_PX,
    AGENT_INPUT_QUIET_ICON_SIZE_PX,
} from './components/agentInputChromeStyles';
import { resolveComposerCardContentInsetX } from './composerContentInset';
import { AgentInputChipRowReach, resolveAgentInputChipRailHitReach } from './definitions/agentInputChipRowReach';
import { AgentInputReadOnlyChipRow } from './components/AgentInputReadOnlyChipRow';
import type { PermissionToolCallMessageLocation } from '@/utils/sessions/permissions/permissionToolCallLocationTypes';
import { resolvePermissionToolCallLocations } from '@/utils/sessions/permissions/resolvePermissionToolCallLocations';
import { resolveApprovalToolCallLocations } from '@/utils/sessions/approvals/resolveApprovalToolCallLocations';
import {
    resolvePermissionPromptSurface,
    shouldShowGenericPermissionPromptForRequest,
} from '@/utils/sessions/permissions/permissionPromptPolicy';
import { buildSessionMessageRouteId } from "@happier-dev/session-core/messages";
import { normalizeNodeForView } from '@/components/ui/rendering/normalizeNodeForView';
import { useLocalSetting } from '@/sync/store/hooks';
import type { AcpConfigOptionOverridesV1} from '@happier-dev/protocol/sessions/metadata/overrides';
import type { ComposerRefV1 } from '@happier-dev/protocol/plugins/ui/composerRef';
import { composerRefV1Key } from '@happier-dev/protocol/plugins/ui/composerRef';
import { useWebFileDropZone } from '@/hooks/ui/useWebFileDropZone';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { WebDropTargetView } from '@/components/workspaces/files/repositoryTree/WebDropTargetView';
import { readExternalFileDragItems, type WebFileDragEvent } from '@/components/ui/treeDragDrop/externalFileDropAdapter';
import { useEntityDragDropRuntime, useEntityDropDomBinding, readWindowBounds, measureWindowBounds,
    type TreeDropMeasurableRef, type WindowBounds } from '@/components/ui/treeDragDrop';
import { ExternalFileDropOutcomePill } from '@/components/ui/treeDragDrop/ui/ExternalFileDropOutcomePill';
import { ComposerEntityDropTarget } from '@/components/sessions/composer/ComposerEntityDropTarget';
import type { ComposerReferenceSearchHost } from '@/components/autocomplete/composerSuggestionKinds';
import type { FileSuggestionScope } from '@/sync/domains/input/suggestionFile';
import { extractWebAttachmentFilesFromDataTransfer } from '@/utils/files/webAttachmentDataTransfer';
import type { AddWebAttachmentsOptions, AttachmentUploadSource } from '@/sync/domains/attachments/attachmentsUploadFileSource';
import type { AttachmentDraft } from '@/components/sessions/attachments/attachmentDraftModel';
import { readWebDroppedEntries } from '@/utils/files/webDroppedEntries';
import { groupWebDroppedEntries } from '@/components/sessions/attachments/droppedAttachmentSources';
import type {
    AgentInputAttachmentsRowItem,
    AgentInputComposerDecoration,
    AgentInputComposerInputLock,
    AgentInputControlIntent,
    AgentInputExtraActionChip,
    AgentInputStatusBadge as AgentInputStatusBadgeDescriptor,
} from './agentInputContracts';
import { projectAgentInputAttachmentRowItems, readAgentInputImageNumbers } from './agentInputContracts';
import { resolveAttachmentError, resolveAttachmentNote } from './agentInputAttachmentIssue';
import { describeComposerFileDropOutcome } from '@/components/sessions/composer/composerFileDropOutcome';
import type { AgentInputSendIntentOptions, AgentInputSendOptions } from './agentInputSendOptions';
import type { MessageSendMode } from '@/sync/domains/session/control/submitMode';
import type { AgentInputChipPickerOption } from './components/AgentInputChipPickerTypes';
import { isMobileLayoutWidth } from '@/components/sessions/layout/isMobileLayoutWidth';
import { insertTextAtSelection } from './insertTextAtSelection';
import { AgentInputDictationButton } from './components/AgentInputDictationButton';
import { AgentInputDictationRecovery, useDictationRecoveryFailure } from './components/AgentInputDictationRecovery';
import { HappierBodyEdgeContext } from '@happier-dev/plugin-ui/presentation';
import { subscribeToIosHardwareShiftEnter } from './subscribeToIosHardwareShiftEnter';
import {
    COMPOSER_ABORT_CONFIRMATION_WINDOW_MS,
    resolveComposerEnterAction,
    resolveComposerEscapeAction,
    resolveComposerSendShortcutAction,
    buildComposerAfterSendShortcutLabel,
    buildComposerSendShortcutLabels,
} from '@/keyboard/composer';
import { withShortcut } from '@/keyboard/withShortcut';
import { isAppleKeyboardPlatform } from '@/keyboard/composer';
import { useKeyboardShortcutHandlers, type KeyboardShortcutHandlers } from '@/keyboard';
import { useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useNewSessionDockBlocksComposerFocus } from '@/components/sessions/new/navigation/newSessionEntry';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { SyncPerformanceReactProfiler } from '@/components/ui/performance/SyncPerformanceReactProfiler';
import type { PromptInvocationSuggestionMetadata } from '@/sync/domains/input/slashCommands/promptInvocationSuggestion';
import { getAutocompleteSuggestionIdentity, type AutocompleteSuggestion } from '@/components/autocomplete/autocompleteTypes';
import type {
    PluginContributedActionDescriptor,
    PluginContributedActionOpenOutcome,
} from '@/components/plugins/actions/pluginContributedActionController';
import {
    buildStructuredInputMetaOverrides,
    createStructuredInputMentionFromSuggestion,
    reconcileStructuredInputMentionsWithText,
    reconcileStructuredInputMentionsWithTextChange,
    structuredInputMentionSurvivesText,
    type ComposerStructuredInputMention,
} from './structuredInputMentions';
import {
    INPUT_EXPANSION_TOGGLE_INPUT_PADDING_RIGHT,
    normalizeAgentInputExpansionCollapsedMaxHeight,
    resolveAgentInputExpansionToggleVisible,
    shouldReserveAgentInputExpansionToggleSpace,
} from './inputExpansionToggleVisibility';
import { AgentInputCommandMenu } from './commandMenu/AgentInputCommandMenu';
import { AgentInputDocumentPanelContext, AgentInputPopoverClearanceContext, AgentInputPopoverColumnContext } from './selection/useAgentInputPopoverLayout';
import { AgentInputFieldAccessories, resolveAgentInputFieldAccessoryGeometry } from './components/AgentInputFieldAccessories';
import { buildAgentInputPlacementDescriptors, resolveAgentInputPlacementContext } from './controls/buildAgentInputPlacementDescriptors';
import type { AgentInputPlacementContext } from './controls/agentInputControlTypes';
import { getAgentInputFieldAccessoryPlacement } from './controls/agentInputControlRegistry';
import { ExpressionComposerControl, type ExpressionAttachmentHandler } from '@/components/expressions/ExpressionComposerControl';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import type { ExpressionAttachmentDelivery } from '@/components/expressions/expressionChoice';
import { getAgentInputResetStartPlacement } from './definitions/agentInputActionChipPlacements';
import { resolveAgentInputControlLines, selectComposerPlacementPreferences } from './controls/resolveAgentInputControlLines';
import { isPhoneHardware } from '@/utils/platform/isPhoneHardware';
import { AgentInputPromptPicker } from './commandMenu/AgentInputPromptPicker';
import { usePromptPickerController } from './commandMenu/usePromptPickerController';
import { useAgentInputCommandMenu } from './commandMenu/useAgentInputCommandMenu';
import { SelectionListFooter } from '@/components/ui/selectionList/SelectionListFooter';
import { useHardwareKeyboard } from '@/components/ui/selectionList/useHardwareKeyboard';
import { resolveAgentInputCommandMenuAnchor } from './commandMenu/resolveAgentInputCommandMenuAnchor';
import { Icon, type IconName } from '@/components/ui/icons/Icon';
import type { StyleProp } from 'react-native';
import {
    areActiveWordsEqual,
    areLiveInputTextStatusesEqual,
    resolveLiveInputTextStatus,
    type LiveInputTextStatus,
} from './liveInputState';
import { useComposerTextSource, type ComposerTextSource } from './composerTextStore';
import { motionTokens } from '@/components/ui/motion/motionTokens';
import { useSessionViewerComposerReserve } from '@/components/sessions/viewer/SessionViewerController';
import type { TranscriptPermissionDisabledReason } from '@/utils/sessions/deriveTranscriptInteraction';

/** Lab P1: the reference picker's one frame (list and footer), kept as results narrow. */
const REFERENCE_PICKER_HEIGHT_PX = 320;
const LazyResetStartPicker = retryableLazy(() => import('./components/AgentInputResetStartPicker'));

/**
 * The action bar's row rhythm on native, where wrapped rows state it as a
 * margin rather than a `gap`: the same one pixel as the web rails (0 in 0.2), the gap the
 * chips' hit areas split between them, so the setup rail and the machine · folder rail read
 * as one block. Exported so the trailing cluster's own rhythm can be checked against the
 * column's without re-declaring the number.
 */
export const NATIVE_ACTION_BAR_SECTION_GAP_Y = NATIVE_ACTION_CHIP_GAP_Y;
/**
 * The rails sit as close as 0.2's (0 there): one pixel, the gap the chips' hit areas split between them
 * (`resolveAgentInputChipRailHitReach`), so the two rails read as one block under the prompt.
 */
const WEB_ACTION_BAR_ROW_GAP_Y = NATIVE_ACTION_CHIP_GAP_Y;
const WEB_ACTION_BAR_ROW_GAP_MOBILE_Y = NATIVE_ACTION_CHIP_GAP_Y;
const ACTION_BAR_SCROLL_CONTENT_PADDING_RIGHT = 30;
const STATUS_ROW_ITEM_GAP = 8;
const STATUS_ROW_WRAP_GAP = 4;
const AGENT_INPUT_CONTAINER_VERTICAL_PADDING = AGENT_INPUT_FIELD_CONTAINER_PADDING_Y;
// Panel padding and corner radius come from the composer chrome owner; the radius is shared by the
// panel surface, its cast-shadow wrapper and the auxiliary banners stacked above the panel.
const AGENT_INPUT_VARIABLE_SECTION_CONTENT_PADDING_BOTTOM = AGENT_INPUT_FIELD_TO_CHIP_RAIL_GAP_PX;
const AGENT_INPUT_COMMAND_MENU_TEST_ID = 'agent-input-command-menu';
const AGENT_INPUT_COMBOBOX_EXPANDED_STATE = { expanded: true } as const;
const AGENT_INPUT_COMBOBOX_COLLAPSED_STATE = { expanded: false } as const;

const AGENT_INPUT_TEST_IDS = {
    sessionInput: 'session-composer-input',
    sessionSend: 'session-composer-send',
    newSessionInput: 'new-session-composer-input',
    newSessionSend: 'new-session-composer-send',
    connectionStatusText: 'agent-input-connection-status-text',
} as const;

type ProgrammaticHistoryInputState = Readonly<{
    state: TextInputState;
}>;

function resolveHistoryKeyInputState(event: KeyPressEvent, fallback: TextInputState): TextInputState {
    return event.inputState ?? fallback;
}

function areTextInputSelectionsEqual(a: TextInputState['selection'], b: TextInputState['selection']): boolean {
    return a.start === b.start && a.end === b.end;
}

function areStructuredInputMentionListsEqual(
    left: readonly ComposerStructuredInputMention[],
    right: readonly ComposerStructuredInputMention[],
): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function normalizeLayoutHeightPx(height: number): number {
    return Number.isFinite(height) ? Math.max(0, Math.trunc(height)) : 0;
}

function updateNullableLayoutHeight(
    setHeight: React.Dispatch<React.SetStateAction<number | null>>,
    height: number,
): void {
    const nextHeight = normalizeLayoutHeightPx(height);
    setHeight((currentHeight) => (currentHeight === nextHeight ? currentHeight : nextHeight));
}

function updateLayoutHeight(
    setHeight: React.Dispatch<React.SetStateAction<number>>,
    height: number,
): void {
    const nextHeight = normalizeLayoutHeightPx(height);
    setHeight((currentHeight) => (currentHeight === nextHeight ? currentHeight : nextHeight));
}

interface AgentInputProps {
    /** The composer text: a string owned by the host, or a live source the text leaf subscribes to on its own. */
    value: string | ComposerTextSource;
    placeholder: string;
    /** Accessible name for the text input itself, when the host names each composer. */
    inputAccessibilityLabel?: string;
    /** A field-specific repair, supplied by the host's input validation owner. */
    inputAccessibilityHint?: string;
    /** Absent: full selectable document, with no editing, voice or submission. */
    onChangeText?: (text: string) => void;
    onUserTextEdit?: (text: string) => void;
    /** Scope-local observer for the incumbent input's real focus transitions. */
    onComposerFocusChange?: (focused: boolean) => void;
    /** Scope-local access to this mounted input's existing imperative focus method. */
    onComposerFocusRequestChange?: (request: (() => void) | null) => void;
    /** Scope-local access to this mounted input's existing imperative blur method. */
    onComposerBlurRequestChange?: (request: (() => void) | null) => void;
    /** Forwards a control press that activated this input from its document picture. */
    onComposerControlRequestChange?: (request: ((intent: AgentInputControlIntent) => void) | null) => void;
    onPromptPickerOpenRequestChange?: (request: PromptPickerOpenRequest | null) => void;
    onComposerInputFlushRequestChange?: (request: (() => void) | null) => void;
    /** Scope-local observer for this mounted input's resolved action-bar layout. */
    onComposerActionBarLayoutChange?: (layout: AgentInputActionBarLayout) => void;
    /** The card's own host view, for a host that seats something against the card itself (Docked's band). */
    panelHostRef?: React.RefObject<View | null>;
    /** The host's request when the setting is auto (a narrow card asks for wrap); an explicit setting wins. */
    hostActionBarLayout?: AgentInputActionBarLayout;
    sessionId?: string;
    /** Exact immutable Voice target for an existing Session; `null` fails that Session start closed. */
    sessionAddress?: SessionAddress | null;
    /** Exact Composer identity for origin-neutral authoring surfaces without a Session. */
    composerRef?: ComposerRefV1;
    /** Borrows the current suggestion/provider owner; drops retain identity only. */
    composerReferenceHost?: ComposerReferenceSearchHost | null;
    /** Machine-addressed composers use their existing file-search scope. */
    composerFileScope?: FileSuggestionScope | null;
    /** The Session host supplies its normalized access capability and exact Home. */
    sessionTypingPresence?: Readonly<{ serverId: string; canSubmitAgentInput: boolean }>;
    /**
     * The retaining Session surface's presented fact as a subscription; absent hosts are mounted/presented.
     * Its host follows it without rendering; this input reads it where it gates its own controls.
     */
    surfacePresentation?: Readonly<{ get: () => boolean; subscribe: (listener: () => void) => () => void }>;
    /**
     * Submits the composer. Absent means authoring only (a workflow step's
     * prompt): no send or stop affordance, Enter always inserts a newline
     * whatever the Session Enter-to-send preference says, send shortcuts are
     * left to the page (its Mod+Enter Run, Mod+S Save), and nothing touches
     * focus, message history or the submit lock on the way.
     */
    onSend?: (options?: AgentInputSendOptions) => void;
    permissionRedirect?: MountedPermissionComposer;
    sendMenuModes?: readonly MessageSendMode[];
    /**
     * A new-session composer that can choose what follows Send: the resolved default. Its send menu
     * and second send key then offer the other choice. Absent where only one outcome exists.
     */
    newSessionAfterSendMode?: NewSessionAfterSendMode;
    alternateSendMode?: MessageSendMode;
    canSendNextQueued?: boolean;
    /** The Session submit owner admits reset-bound text for its current recipient. */
    resetStartEnabled?: boolean;
    submitAccessibilityLabel?: string;
    /** A named primary action, such as creating an automation from a New Session draft. */
    submitLabel?: string;
    submitTooltipLabel?: string;
    /** Why Send can't be used now: a disabled Send stays reachable and says so on hover and focus. */
    submitDisabledReason?: string;
    sendIcon?: React.ReactNode;
    permissionMode?: PermissionMode;
    /** Resolved launch preview; running Sessions report this through metadata. */
    nativeSandbox?: SessionAuthoringControlsInput['nativeSandbox'];
    /** An embed's allowed permission modes; the mode picker offers only these. */
    allowedPermissionModes?: readonly PermissionMode[] | null;
    /** Shown on the permission chip, with no row chosen, while `permissionMode` is undefined (targets differ). */
    permissionModeUnselectedLabel?: string;
    onPermissionModeChange?: (mode: PermissionMode) => void;
    /** Where the current permission mode comes from (a Team or Group default); the picker names it on that option. */
    permissionModeAttribution?: string | null;
    onPermissionClick?: () => void;
    onAcpSessionModeChange?: (modeId: string) => void;
    retainKeyboardLift?: () => () => void;
    /**
     * Optional override for ACP "session mode" picker options (e.g. OpenCode plan/build).
     *
     * Used by new-session flows to surface ACP modes before a session exists.
     */
    acpSessionModeOptionsOverride?: ReadonlyArray<Readonly<{ id: string; name: string; description?: string }>>;
    /**
     * Optional selected ACP mode when using `acpSessionModeOptionsOverride`.
     *
     * When null/empty, the UI should behave like "Default" (no override).
     */
    acpSessionModeSelectedIdOverride?: string | null;
    /**
     * Optional: show a probe/loading state + refresh control in the ACP mode picker.
     */
    acpSessionModeOptionsOverrideProbe?: OptionPickerProbeState;
    acpConfigOptionsOverride?: ReadonlyArray<AcpConfigOption>;
    acpModelConfigOptionIdOverride?: string | null;
    acpConfigOptionsOverrideProbe?: OptionPickerProbeState;
    acpConfigOptionOverridesOverride?: AcpConfigOptionOverridesV1 | null;
    onAcpConfigOptionChange?: (configId: string, valueId: AcpConfigOptionValueId) => void;
    modelMode?: ModelMode;
    /** Whether the session runtime is active; omitted when this composer has no runtime. */
    sessionActive?: boolean;
    /** Exact backend target for active-runtime provenance (including configured-target identity). */
    agentTargetKey?: string | null;
    currentRunnerProcessIdentity?: CurrentSessionRunnerProcessIdentity | null;
    onModelModeChange?: (mode: ModelMode) => void;
    /**
     * Optional override for model picker options.
     *
     * Used by new-session flows to display preflight/probed model lists before a session exists.
     */
    modelOptionsOverride?: readonly ModelOption[];
    /**
     * Optional: show a probe/loading state + refresh control in the model picker.
     * Intended for preflight (no-session) flows that dynamically probe models.
     */
    modelOptionsOverrideProbe?: OptionPickerProbeState & ModelCatalogNames;
    /** Optional domain-owned model list UI; AgentInput still owns the surrounding engine detail. */
    modelContentOverride?: React.ReactNode;
    modelRoutingHint?: React.ReactNode;
    /**
     * `none` hides the agent/engine picker entirely, including sections the agent's own settings
     * would contribute. Used by an embedded presentation that offers no configuration. Default `auto`.
     */
    engineControls?: 'auto' | 'none';
    /**
     * `controlsOnly` keeps the composer's controls (the engine and model picker, approvals) and draws no
     * text field, send or dictation: a host that grants a Session control without text submission (an
     * embed's "Change model" without Send). Default `full`.
     */
    inputPresentation?: 'full' | 'controlsOnly';
    /** Embedded presentations narrow the host's device-local customization entry. */
    allowPlacementCustomization?: boolean;
    /** Explicit context for a host without a portable Composer identity (for example a workflow launch form). */
    placementContext?: AgentInputPlacementContext;
    /**
     * `none` mounts no voice affordance or dictation, whatever the account enables (the embedded
     * presentation). `dictation` retains the microphone without mounting conversational Voice (a
     * Workflow step authors a document, not a live conversation). Default `auto`.
     */
    voiceAffordance?: 'auto' | 'dictation' | 'none';
    /**
     * `none`: ArrowUp/ArrowDown never recall the person's agent prompts into this field (a human
     * discussion's composer, where those prompts are not what is being written). Default `auto`.
     */
    messageHistory?: 'auto' | 'none';
    /** Controls prompt-library contents independently of recalled message history. Default `auto`. */
    promptLibrary?: 'auto' | 'none';
    /**
     * The ☺ Expression tool. Unicode goes in at the caret. This handler admits rich expressions.
     */
    onExpressionAttachment?: ExpressionAttachmentHandler | null;
    /** The Account this composer sends to. Its packs, GIF consent and recents fill the tool. Omitted: the focused Account. */
    expressionAccountLifetime?: ServerAccountScopeLifetime | null;
    /** Whether stickers and GIFs join the current draft or send as a separate message. */
    expressionMediaDelivery?: ExpressionAttachmentDelivery;
    /**
     * `none`: a bare `@` offers only `autocompleteSuggestions`, with no Recent group drawn from the whole
     * Account (a Discussion, whose roster is the complete set of who can be addressed). Default `auto`.
     */
    referenceRecents?: 'auto' | 'none';
    /** Changes to a non-empty key open the model/agent picker for an explicit external action. */
    openModelPickerRequestKey?: string | null;
    openPathPickerRequestKey?: string | null;
    openMachinePickerRequestKey?: string | null;
    /**
     * A new `key` opens that action chip's popover for an explicit request from another surface (the
     * Work tab opening the Goal control). Collapsed chips open from the action menu's anchor.
     */
    openActionChipRequest?: Readonly<{ chipKey: string; key: string; anchorRef?: React.RefObject<View | null> }> | null;
    metadata?: Metadata | null;
    composerOptionsInput?: ComposerOptionsInputV1 | null;
    onAbort?: () => void | Promise<void>;
    showAbortButton?: boolean;
    connectionStatus?: SessionInstrumentStripConnectionStatus & {
        /** The line names an unavailable launch target; the Machine chip beside it is the one way to change it. */
        recovery?: 'machine';
    };
    /**
     * `compact`: an ask box on a page about one thing (the machine page's "Ask an agent", lab `ra`
     * A1). The composer contains only where it runs and which model answers, on one rail; every
     * other choice keeps the new session's default. Default `full`.
     */
    controlPreset?: 'full' | 'compact';
    /**
     * `document`: the composer is one card in a document (a workflow step), not the floating
     * composer of a conversation. It draws the plain hairline card the read-only presentation
     * draws — no glass rim or cast shadow, whatever the composer style setting — with no outer
     * vertical padding and no reserved empty status row, so the document's own rhythm places it.
     * Default `composer`. `embedded`: a document composer inside a card its host already draws
     * (a workflow step's card): the same document rhythm with no coat and no edge of its own.
     */
    panelPresentation?: 'composer' | 'document' | 'embedded';
    /**
     * Plan/quota usage bundle rendered by the instrument strip. Data path stays
     * System-B-owned (SessionView); the strip only restyles the trigger.
     */
    instrumentQuota?: SessionInstrumentStripQuota | null;
    statusBadges?: ReadonlyArray<AgentInputStatusBadgeDescriptor>;
    /** Admitted statusStrip regions from the shared Composer presentation owner. */
    statusRegions?: React.ComponentProps<typeof SessionInstrumentStrip>['statusRegions'];
    statusTrailingActions?: React.ReactNode;
    /**
     * The host draws the composer's header above the card itself (a Bot draft's name line, carrying its actions):
     * an empty status row reserves no line between that header and the card.
     */
    collapseEmptyStatusRow?: boolean;
    /**
     * A card the host stands in the composer's status region (a one-off machine this draft is creating): under the
     * status line's reserved row, so the composer keeps its top inset, and the standard gap above the input.
     */
    statusCard?: React.ReactNode;
    /** Hosts with an editable permission chip may omit the repeated instrument-strip label. */
    showStatusPermissionMode?: boolean;
    activeStatusBadgeKey?: string | null;
    onActiveStatusBadgeKeyChange?: (key: string | null) => void;
    /** Eligible suggestion kinds for this composer host. Trigger characters follow from the kinds (INV-1). */
    autocompleteKinds: readonly ComposerSuggestionKindId[];
    /** Receives an abort signal for the query it is resolving; a superseded query is never applied (D-15). */
    autocompleteSuggestions: ActiveSuggestionsSource;
    /** Session composer host opens controller-admitted external slash Actions through the canonical Action path. */
    onContributedActionSuggestionSelect?: (
        action: PluginContributedActionDescriptor,
    ) => Promise<PluginContributedActionOpenOutcome> | PluginContributedActionOpenOutcome;
    onFileViewerPress?: () => void;
    agentType?: string;
    agentLabel?: string | null;
    /**
     * A controlled authoring engine/Role label; live Sessions retain their own projection. With
     * `engineControls="none"` it is a fixed chip naming who answers (a walkthrough's model), with no picker.
     */
    engineLabel?: string;
    /** The Agent a fixed `engineLabel` belongs to, for the chip's mark. */
    engineAgentId?: string;
    /**
     * No one Agent is chosen (bulk compose aimed at sessions running different Agents): the engine chip wears
     * the control's own glyph beside `engineLabel` ("Mixed") and its picker opens with no row chosen.
     */
    engineUnselected?: boolean;
    /** Already-demanded picker facts; the closed chip shares the picker's label owner without discovery. */
    modelPickerPresentation?: Parameters<typeof buildSessionModelSelectedTriggerPresentation>[0];
    /** Current machine-qualified catalog identity for the running/preflight Agent. */
    agentCatalogIdentity?: Readonly<{
        entry: ResolvedAgentCatalogEntry;
        machineId: string | null;
        serverId: string | null;
        current: boolean;
    }>;
    onAgentClick?: () => void;
    agentPickerTitle?: string;
    agentPickerOptions?: ReadonlyArray<AgentInputChipPickerOption>;
    /**
     * Extends the composer's own current-Agent rows with more of the Agent catalog,
     * for surfaces that offer other Agents alongside the running one. It receives
     * the rows this composer built and returns the complete list. `agentPickerOptions`
     * still replaces the list outright when a caller owns the whole projection.
     */
    composeAgentPickerOptions?: (
        currentAgentOptions: ReadonlyArray<AgentInputChipPickerOption>,
    ) => ReadonlyArray<AgentInputChipPickerOption>;
    /**
     * The Agent picker opened or closed. Lets a caller defer work that is only
     * worth doing once the user is actually choosing an Agent — a live capability
     * probe, for instance — instead of on every composer mount.
     */
    onAgentPickerVisibilityChange?: (visible: boolean) => void;
    agentPickerSelectedOptionId?: string | null;
    onAgentPickerSelect?: (id: string) => void;
    agentPickerApplyLabel?: string;
    agentPickerProbe?: OptionPickerProbeState;
    machineName?: string | null;
    onMachineClick?: () => void;
    machinePopover?: AgentInputContentPopoverConfig;
    /** The folder shown by the folder chip; shorthand for `folderChipState: {kind:'folder'}`. */
    currentPath?: string | null;
    /** The folder chip's state when it is not simply a folder (no folder, loading, machine unavailable). */
    folderChipState?: AgentInputFolderChipState;
    /** Present when the folder can be removed from the composer (×, Delete, the a11y action, the menu). */
    onRemoveFolder?: () => void;
    onPathClick?: () => void;
    pathPopover?: AgentInputContentPopoverConfig;
    resumeSessionId?: string | null;
    onResumeClick?: () => void;
    resumePopover?: AgentInputContentPopoverConfig;
    resumeIsChecking?: boolean;
    isSendDisabled?: boolean;
    /**
     * The Agent the in-session picker has armed for the next message, or null.
     *
     * The composer does not act on it — the session's send owner does — but the
     * send control names it, because pressing send with a target armed continues
     * this Session with that Agent rather than the one running now.
     */
    armedContinuationTarget?: Readonly<{
        agentId: string;
        sessionModeDescriptor?: ResolvedAgentCatalogEntry['sessionModeDescriptor'];
        /** Exact catalog target key the selected picker row came from. */
        backendTargetKey?: string;
        label: string;
        /**
         * The label of the model chosen for the target Agent, or null while it is
         * still on that Agent's own defaults. It is the picker's OWN label — the
         * exact words the reader just selected — rather than a second lookup that
         * could name the same model differently.
         */
        modelLabel?: string | null;
    }> | null;
    /**
     * A route or model change for the running Agent, armed for the next message
     * (D15). The send control names it; the session's send owner applies it.
     */
    armedRouteContinuation?: ArmedRouteContinuation | null;
    /** Cancels the armed route change (D15); see `AgentInputSubmitButton`. */
    onUnarmRoute?: (() => void) | null;
    unarmRoutePending?: boolean;
    isSending?: boolean;
    disabled?: boolean;
    /** Ephemeral target-owned feedback; it never changes the input document. */
    composerDecorations?: readonly AgentInputComposerDecoration[];
    /** Aggregated target-owned lock state, already bounded by the protocol owner. */
    composerInputLock?: AgentInputComposerInputLock | null;
    minHeight?: number;
    inputMaxHeight?: number;
    inputExpansion?: Readonly<{
        expanded: boolean;
        collapsedMaxHeight?: number;
        onToggle: () => void;
    }>;
    inputPersistence?: Readonly<{
        initialScrollY?: number;
        initialSelection?: TextInputState['selection'];
        restoreToken: string;
        /** Omitted by a host that restores the caret but owns no scroll position. */
        onScrollYChange?: (scrollY: number) => void;
        onSelectionChangePersist: (selection: TextInputState['selection'], textLength: number) => void;
    }>;
    structuredInputMentions?: readonly ComposerStructuredInputMention[];
    /** A text-only host can display Session tokens as chips without binding them. */
    displayUnboundSessionReferences?: boolean;
    /** Availability already decided by the document's owner; the composer only draws it. */
    referenceStates?: ReadonlyMap<string, NonNullable<ComposerEditorReference['state']>>;
    onStructuredInputMentionsChange?: (mentions: readonly ComposerStructuredInputMention[]) => void;
    maxPanelHeight?: number;
    sessionKeyboardHeight?: number;
    /** A cap for the card alone; `maxPanelHeight` is the room of the whole composer, notices above the card included. */
    maxCardHeight?: number;
    /**
     * Reports the composer's measured height without its text lines (status row, chips, paddings): its host keeps
     * room for that plus a floor of text lines when cards stack above it.
     */
    onTextlessHeightChange?: (height: number) => void;
    /** Reports the text's natural height, whatever cap it is shown under: the cards above give it that room. */
    onTextHeightChange?: (height: number) => void;
    /**
     * Defaults to native-floating so existing-session web composers stay flex-bounded
     * without a late measured cap. New-session/modal hosts should use host-constrained
     * when maxPanelHeight is the authoritative all-platform composer budget.
     */
    panelMaxHeightMode?: AgentInputPanelMaxHeightMode;
    profileId?: string | null;
    profileSelectionLabel?: string;
    onProfileClick?: () => void;
    profilePopover?: AgentInputContentPopoverConfig;
    envVarsCount?: number;
    onEnvVarsClick?: () => void;
    envVarsPopover?: AgentInputContentPopoverConfig;
    contentPaddingHorizontal?: number;
    panelStyle?: ViewStyle;
    /** Placement supplied by the host; the transcript remains on the content plane. */
    surfaceGroup?: GlassSurfaceGroup;
    maxWidthCap?: number | null;
    extraActionChips?: ReadonlyArray<AgentInputExtraActionChip>;
    /** UI-only Browser/Review presentation rendered before file/image attachments. */
    attachmentRowItems?: ReadonlyArray<AgentInputAttachmentsRowItem>;
    /** The host is still reading its stored files: a reference without a row is not known to be removed yet. */
    attachmentsLoading?: boolean;
    /**
     * A control rendered immediately before the submit button, at the trailing
     * edge of the action row.
     *
     * `extraActionChips` places contributions in the LEADING chip row, which in
     * a live session already carries model, mode, target, permission, account,
     * attach, mention, branch and diff. A *mode* that must stay operable while
     * the trailing slot is a Stop button — Voice being the case this exists for —
     * has nowhere to go there.
     *
     * Purely additive: when omitted the action row is byte-identical to before.
     */
    trailingAccessory?: React.ReactNode;
    /**
     * Whether the submit button may become the dictation mic when the composer
     * is empty. Defaults to `true` (today's behaviour).
     *
     * Hosts that surface speech through their own control set this `false` so
     * the submit button means exactly one thing — send, or stop. While the
     * button carries the mic, the turn's Stop stays on the rail chip
     * (`resolveComposerStopPlacement`).
     */
    submitDictation?: boolean;
    /**
     * A control pinned to the top-right of the text field itself.
     *
     * This is where an affordance belongs when it **acts on the field's text**
     * rather than on the session — dictation being the case it exists for, since
     * dictation appends words to the input and nothing else.
     *
     * The composer owns the stacking: the accessory takes the expand toggle's
     * slot while that toggle is hidden, and drops one row beneath it when the
     * toggle appears, so the two never collide.
     */
    fieldAccessory?: React.ReactNode;
    onAttachmentsAdded?: (files: readonly File[], options?: AddWebAttachmentsOptions) => readonly AttachmentDraft[] | void;
    /** The attachment owner describes constraints before an OS drop is released. */
    attachmentDropHint?: string;
    hasSendableAttachments?: boolean;
    /** The submit owner has staged changes that can be applied without a message. */
    hasSendableChanges?: boolean;
    permissionRequests?: ReadonlyArray<PendingPermissionRequest>;
    questionRequests?: ReadonlyArray<PendingPermissionRequest>;
    approvalRequests?: ReadonlyArray<OpenApprovalAttentionArtifactForSession>;
    canApprovePermissions?: boolean;
    permissionDisabledReason?: TranscriptPermissionDisabledReason;
    /** The Session behind the requests, for a host whose composer takes no controls from its metadata. */
    permissionRequestMetadata?: Metadata | null;
}

type AgentInputPermissionRequestsProps = React.ComponentProps<typeof AgentInputPermissionRequests>;

const EMPTY_PERMISSION_LOCATIONS_BY_ID: ReadonlyMap<string, PermissionToolCallMessageLocation | null> = new Map();
const NO_APPROVAL_REQUESTS: ReadonlyArray<OpenApprovalAttentionArtifactForSession> = [];
const NO_COMPOSER_PERMISSION_REQUESTS: ReadonlyArray<PendingPermissionRequest> = [];
const EMPTY_APPROVAL_LOCATIONS_BY_ARTIFACT_ID: ReadonlyMap<string, PermissionToolCallMessageLocation | null> = new Map();

function createPastedTextSource(name: string, text: string, bytes: Uint8Array): Extract<AttachmentUploadSource, { kind: 'web' | 'memory' }> {
    if (Platform.OS === 'web') return { kind: 'web', file: new File([text], name, { type: 'text/plain' }) };
    return { kind: 'memory', bytes, name, mimeType: 'text/plain' };
}

const AgentInputAttentionRequestsWithLocations = React.memo(function AgentInputAttentionRequestsWithLocations(
    props: Omit<AgentInputPermissionRequestsProps, 'permissionLocationsById' | 'approvalLocationsByArtifactId'>,
) {
    const source = useSessionTranscriptSource();
    const committedMessageIdsOldestFirst = source.useMessageIdsOldestFirst();
    const committedMessagesById = source.useMessagesById();
    const committedMessagesReducerState = source.useReducerState();

    const permissionLocationsById = useRetainedToolCallLocations(React.useMemo(() => {
        const ids = [...props.permissionRequests, ...props.questionRequests ?? []].map((request) => request.id);
        if (ids.length === 0) return EMPTY_PERMISSION_LOCATIONS_BY_ID;
        return new Map(
            resolvePermissionToolCallLocations({
                permissionIds: ids,
                messageIdsOldestFirst: committedMessageIdsOldestFirst,
                messagesById: committedMessagesById,
                resolveRouteMessageId: (messageId, _message) =>
                    buildSessionMessageRouteId({
                        messageId,
                        messagesById: committedMessagesById,
                        reducerState: committedMessagesReducerState,
                    }),
            }),
        );
    }, [
        committedMessageIdsOldestFirst,
        committedMessagesById,
        committedMessagesReducerState,
        props.permissionRequests,
        props.questionRequests,
    ]));

    const approvalLocationsByArtifactId = useRetainedToolCallLocations(React.useMemo(() => {
        const approvals = (props.approvalRequests ?? []).filter(isBuiltInOpenApprovalArtifactForSession).map((request) => ({
            artifactId: request.artifact.id,
            approval: request.approval,
        }));
        if (approvals.length === 0) return EMPTY_APPROVAL_LOCATIONS_BY_ARTIFACT_ID;
        return resolveApprovalToolCallLocations({
            approvals,
            sessionId: props.sessionId,
            messageIdsOldestFirst: committedMessageIdsOldestFirst,
            messagesById: committedMessagesById,
            resolveRouteMessageId: (messageId, _message) =>
                buildSessionMessageRouteId({
                    messageId,
                    messagesById: committedMessagesById,
                    reducerState: committedMessagesReducerState,
                }),
        });
    }, [
        committedMessageIdsOldestFirst,
        committedMessagesById,
        committedMessagesReducerState,
        props.approvalRequests,
        props.sessionId,
    ]));

    return (
        <AgentInputPermissionRequests
            {...props}
            serverId={source.serverId ?? undefined}
            permissionLocationsById={permissionLocationsById}
            approvalLocationsByArtifactId={approvalLocationsByArtifactId}
        />
    );
});

const stylesheet = StyleSheet.create((theme, runtime) => ({
    /** The reference picker's kind tabs: the footer's inset and divider, mirrored at the top. */
    referencePickerTabs: {
        paddingHorizontal: theme.space.s8,
        paddingVertical: theme.space.s6,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border.default,
    },
    container: resolveAgentInputBandStyle(theme),
    /** A document card: the document's own rhythm places it (`panelPresentation="document"`). */
    containerDocument: {
        paddingTop: 0,
        paddingBottom: 0,
    },
    innerContainer: {
        width: '100%',
        position: 'relative',
    },
    // Default (non-glass) composer surface — the original styling: standard input
    // background + hairline surface border, no drop shadow.
    unifiedPanel: resolveAgentInputPanelLayoutStyle(theme),
    // A phone's card puts its content on the composer's phone line (card on 16, content on 28).
    unifiedPanelPhone: resolveAgentInputPhonePanelLayoutStyle(theme),
    attentionCap: resolveAgentInputPanelCapStyle(theme, false),
    attentionCapPhone: resolveAgentInputPanelCapStyle(theme, true),
    // The composer style changes its shadow; the Elements material owns its fill and
    // `resolveGlassRimStyle` its edge: no lip, no line on light (DESIGN.md, owner 2026-11-16).
    // The cast shadow lives on the `panelShadow` wrapper (glass mode only).
    unifiedPanelGlass: resolveAgentInputPanelInnerShadowStyle(theme),
    panelShadow: resolveAgentInputPanelShadowStyle(theme, false),
    panelShadowGlass: resolveAgentInputPanelShadowStyle(theme, true),
    headerControlsLine: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        columnGap: theme.space.s6,
        minWidth: 0,
    },
    inputContainer: AGENT_INPUT_FIELD_CONTAINER_STYLE,
    readOnlyInputContent: {
        flexDirection: 'column',
        alignItems: 'stretch',
        // The live field's own inset above and below its text, so a reading card's words sit exactly
        // where the composer's do (same edge, same first line, same gap to the chips).
        paddingTop: AGENT_INPUT_CONTAINER_VERTICAL_PADDING + AGENT_INPUT_FIELD_PADDING_Y,
        paddingBottom: AGENT_INPUT_CONTAINER_VERTICAL_PADDING + AGENT_INPUT_FIELD_PADDING_Y,
    },
    /** A reading card hugs its text: the field's reserved line is for typing into. */
    readOnlyDocumentContent: {
        minHeight: 0,
    },
        readOnlyText: {
            color: theme.colors.text.primary,
            textAlign: 'left',
        },
        /** The same composer edge in a document, editable or read-only (C1: read-only is interaction, not an edge). */
        documentPanel: resolveAgentInputPanelLayoutStyle(theme),
        /**
         * Inside a card its host draws: the card is the edge and its rhythm places the text, so the composer draws
         * none and adds no inset above or below (a step's prompt stands where it stood at rest). Its tools may
         * overhang the line (`embeddedTools`), so the panel does not clip them.
         */
        embeddedPanel: { borderWidth: 0, borderRadius: 0, paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, overflow: 'visible' },
        /** Embedded, the host card's content inset is the text edge: the input adds no inset of its own. */
        embeddedInputContainer: { paddingLeft: 0, paddingRight: 0, paddingVertical: 0, minHeight: 0 },
        /**
         * Embedded, the prompt and its tools share one line: the text, then "+" and the field tools at the line's
         * end. No chip rail is drawn under the prompt (lab round 1116b bstep-v-A draws none).
         */
        embeddedLine: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            columnGap: theme.space.s4,
        },
        embeddedTextSection: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
        /** No rail follows the text, so no gap is kept for one. */
        embeddedTextSectionContent: { paddingBottom: 0 },
        /**
         * The line's tools, centred on the prompt's first line. They are a chip tall, a little taller than the
         * line, and overhang it equally above and below rather than making editing taller than rest.
         */
        embeddedTools: {
            flexDirection: 'row',
            alignItems: 'center',
            flexShrink: 0,
            height: AGENT_INPUT_ACTION_CHIP_HEIGHT_PX,
            marginVertical: (MULTI_TEXT_INPUT_BASE_LINE_HEIGHT - AGENT_INPUT_ACTION_CHIP_HEIGHT_PX) / 2,
            // The tools touch sideways, as the field corner's do: the column is only as wide as they are.
        },
        readOnlyPanel: {
            ...resolveAgentInputPanelLayoutStyle(theme),
            width: '100%',
            alignSelf: 'stretch',
        },
    nativeKeyboardPanelContent: {
        minHeight: 0,
    },
    nativeKeyboardVariableSection: {
        flexGrow: 0,
        flexShrink: 1,
        minHeight: 0,
    },
    nativeKeyboardVariableSectionContent: {
        paddingBottom: AGENT_INPUT_VARIABLE_SECTION_CONTENT_PADDING_BOTTOM,
    },
    webVariableSectionEdgeToEdge: {
        marginHorizontal: -8,
    },
    webVariableSectionContentInset: {
        paddingHorizontal: theme.space.s8,
    },
    /** Short of height, the section's content fits its viewport: the rail shrinks, the prompt's line stays. */
    webVariableSectionContentShrinks: {
        flexShrink: 1,
        minHeight: 0,
    },
    composerPresentationEffects: {
        gap: theme.space.s4,
        paddingHorizontal: theme.space.s8,
        paddingTop: theme.space.s4,
    },
    nativeKeyboardFooterSection: {
        flexShrink: 0,
    },

    // Overlay styles
    settingsOverlay: {
        // positioning is handled by `Popover`
    },
    overlaySection: {
        paddingVertical: theme.space.s16,
    },
    overlaySectionTitle: {
        ...Typography.variant('meta', 'semiBold'),
        color: theme.colors.text.secondary,
        paddingHorizontal: theme.space.s16,
        paddingBottom: theme.space.s4,
    },
    overlayInlineRefreshButton: {
        minWidth: 30,
        height: 30,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        backgroundColor: 'transparent',
    },
    overlayInlineRefreshButtonPressed: {
        backgroundColor: theme.colors.surface.pressed,
    },
    overlayInlineRefreshButtonDisabled: {
        opacity: 0.6,
    },
    overlayEffectivePolicy: {
        paddingHorizontal: theme.space.s16,
        paddingTop: theme.space.s2,
        paddingBottom: theme.space.s8,
    },

    // Selection styles
    selectionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: theme.space.s16,
        paddingVertical: theme.space.s8,
        backgroundColor: 'transparent',
    },
    selectionItemPressed: {
        backgroundColor: theme.colors.surface.pressed,
    },
    selectionLabel: {
        fontSize: 14,
        ...Typography.default(),
    },
    selectionLabelActive: {
        color: theme.colors.radio.active,
    },
    selectionLabelInactive: {
        color: theme.colors.text.primary,
    },

    // Status styles
    statusCard: {
        paddingBottom: theme.space.s8,
    },
    statusContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: theme.space.s16,
        paddingBottom: theme.space.s4,
    },
    statusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        columnGap: STATUS_ROW_ITEM_GAP,
        rowGap: STATUS_ROW_WRAP_GAP,
    },
    connectionStatusGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
    },
    statusText: {
        ...Typography.variant('micro'),
    },
    statusDot: {
        marginRight: theme.space.s6,
    },
    permissionModeContainer: {
        flexDirection: 'column',
        alignItems: 'flex-end',
    },
    permissionModeText: {
        ...Typography.variant('micro'),
    },

    // Button styles
    actionButtonsContainer: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        columnGap: theme.space.s8,
        paddingHorizontal: 0,
    },
    actionButtonsColumn: {
        flexDirection: 'column',
        flex: 1,
        minWidth: 0,
        ...(Platform.OS === 'web' ? { gap: WEB_ACTION_BAR_ROW_GAP_Y } : {}),
    },
    actionButtonsColumnMobile: {
        flexDirection: 'column',
        flex: 1,
        minWidth: 0,
        ...(Platform.OS === 'web' ? { gap: WEB_ACTION_BAR_ROW_GAP_MOBILE_Y } : {}),
    },
    actionButtonsColumnNarrow: {
        flexDirection: 'column',
        flex: 1,
        minWidth: 0,
        ...(Platform.OS === 'web' ? { gap: WEB_ACTION_BAR_ROW_GAP_Y } : {}),
    },
    actionButtonsColumnTwoRails: {
        minHeight: NEW_SESSION_RESTING_RAILS_HEIGHT_PX,
    },
    actionButtonsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        columnGap: AGENT_INPUT_ACTION_CHIP_GAP_X,
    },
    /**
     * The trailing cluster: an optional accessory plus submit.
     *
     * It is the chip column's **sibling**, not a passenger inside chip row 1 —
     * see `actionButtonsContainer`, which aligns the two on their shared bottom
     * edge. Nested in the row it was centred against 32pt chips, so every point
     * it stood taller was charged twice, above and below, as a dead band under
     * the input.
     *
     * One row — the accessory sits *before* the submit, reading left-to-right
     * as "mode, then send" (VE-02), also when the chips wrap to a second rail:
     * the container aligns the cluster to the column's bottom edge, so it rides
     * the last rail's line instead of stacking Voice under Send.
     */
    trailingAccessoryInline: {
        flexDirection: 'row',
        // An armed continuation names its destination in words ("Continue with
        // GPT-6-Sol") and is wider than any other occupant of the cluster, which are
        // all fixed-width and never reach the cap. On a phone that sentence, the
        // cancel beside it and the Voice accessory need most of the card: the rail
        // yields to them, because the sentence is what the reader is about to press
        // and must read whole. The cap still leaves the rail a share of the row and
        // its scroll, and an unusually long name ellipsizes inside the label rather
        // than covering the rail.
        flexShrink: 1,
        minWidth: 0,
        maxWidth: '85%',
        alignItems: 'center',
        // No gap of its own: Send's leading margin is the one gap before it (`AGENT_INPUT_SEND_LEADING_GAP_PX`).
    },
    /**
     * Phone, with an armed switch or a named Send: the send cluster is the only occupant of its own row,
     * under the chip rail and at the trailing edge where Send sits, so the rail keeps its natural wrap and
     * the sentence ("Continue via ...") gets the card's whole width before it ellipsizes.
     */
    actionButtonsContainerArmedRow: {
        flexDirection: 'column',
        alignItems: 'stretch',
        rowGap: theme.space.s6,
    },
    actionButtonsColumnArmedRow: {
        // The column's `flex: 1` is a zero basis, which a content-sized stack would collapse to nothing.
        flexGrow: 0,
        flexShrink: 0,
        flexBasis: 'auto',
    },
    trailingAccessoryArmedRow: {
        flexDirection: 'row',
        alignSelf: 'stretch',
        justifyContent: 'flex-end',
        maxWidth: '100%',
    },
    /** Phone: Voice and Send as the last item of the last rail's wrap, pushed to its trailing edge. */
    trailingClusterOnRail: {
        flexDirection: 'row',
        alignItems: 'center',
        // Send's leading margin is the pair's one gap (`AGENT_INPUT_SEND_LEADING_GAP_PX`).
        marginLeft: 'auto',
        // An armed switch names its destination in words; it takes the line and ellipsizes, never wider than the card.
        flexShrink: 1,
        minWidth: 0,
        maxWidth: '100%',
        // Native rails space their items with margins; this item takes a chip's.
        ...(Platform.OS === 'web' ? {} : { marginBottom: NATIVE_ACTION_CHIP_GAP_Y }),
    },
    actionButtonsRowWithBelow: {
        // Match the vertical rhythm of wrapped chip rows on native.
        marginBottom: Platform.OS === 'web' ? 0 : NATIVE_ACTION_BAR_SECTION_GAP_Y,
    },
    pathRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    actionButtonsLeft: {
        flexDirection: 'row',
        ...(Platform.OS === 'web' ? { columnGap: AGENT_INPUT_ACTION_CHIP_GAP_X, rowGap: NATIVE_ACTION_CHIP_GAP_Y } : { marginBottom: -NATIVE_ACTION_CHIP_GAP_Y }),
        flex: 1,
        minWidth: 0,
        flexWrap: 'wrap',
        overflow: 'visible',
    },
    actionButtonsLeftScroll: {
        flex: 1,
        minWidth: 0,
        overflow: 'hidden',
    },
    actionButtonsScrollViewportContent: {
        paddingRight: ACTION_BAR_SCROLL_CONTENT_PADDING_RIGHT,
    },
    actionButtonsLeftScrollInline: {
        flexDirection: 'row',
        alignItems: 'center',
        ...(Platform.OS === 'web' ? { columnGap: AGENT_INPUT_ACTION_CHIP_GAP_X } : { marginBottom: -NATIVE_ACTION_CHIP_GAP_Y }),
    },
    actionButtonsLeftScrollContent: {
        flexDirection: 'row',
        alignItems: 'center',
        ...(Platform.OS === 'web' ? { columnGap: AGENT_INPUT_ACTION_CHIP_GAP_X } : { marginBottom: -NATIVE_ACTION_CHIP_GAP_Y }),
        paddingRight: ACTION_BAR_SCROLL_CONTENT_PADDING_RIGHT,
    },
    actionButtonsFadeLeft: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 24,
        zIndex: 2,
    },
    actionButtonsFadeRight: {
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        width: 24,
        zIndex: 2,
    },
    actionButtonsLeftNoFlex: {
        flex: 0,
    },
    actionItemWrapper: {
        // Non-chip action items (e.g. SCM status) should align with chips on native.
        ...(Platform.OS === 'web' ? {} : { marginRight: theme.space.s6, marginBottom: NATIVE_ACTION_CHIP_GAP_Y }),
    },
    actionChip: AGENT_INPUT_ACTION_CHIP_STYLE,
    /** A chip whose menu is open holds the ink selection fill. */
    actionChipOpen: { backgroundColor: theme.colors.surface.selected },
    actionChipText: resolveAgentInputActionChipTextStyle(theme),
    actionChipCountText: {
        color: theme.colors.composer.chipTint,
    },
    overlayOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: theme.space.s16,
        paddingVertical: theme.space.s8,
    },
    overlayOptionRowPressed: {
        backgroundColor: theme.colors.surface.pressed,
    },
    overlayOptionLabel: {
        fontSize: 14,
        color: theme.colors.text.primary,
        ...Typography.default(),
    },
    overlayOptionLabelSelected: {
        color: theme.colors.radio.active,
    },
    overlayOptionLabelUnselected: {
        color: theme.colors.text.primary,
    },
    overlayOptionDescription: {
        ...Typography.variant('micro'),
        color: theme.colors.text.secondary,
    },
    overlayEmptyText: {
        ...Typography.variant('body'),
        color: theme.colors.text.secondary,
        paddingHorizontal: theme.space.s16,
        paddingVertical: theme.space.s8,
    },
    actionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: AGENT_INPUT_ACTION_CHIP_HEIGHT_PX / 2,
        paddingHorizontal: theme.space.s8,
        justifyContent: 'center',
        minHeight: AGENT_INPUT_ACTION_CHIP_HEIGHT_PX,
        // Keep vertical alignment consistent with `actionChip` on native.
        ...(Platform.OS === 'web' ? {} : { marginRight: theme.space.s6, marginBottom: NATIVE_ACTION_CHIP_GAP_Y }),
    },
    actionButtonPressed: {
        opacity: motionTokens.press.opacity,
    },
    actionButtonIcon: {
        color: theme.colors.composer.chipTint,
    },
}));

/** How long the recalled message's place in the history stays on screen after a flick. */
const HISTORY_POSITION_HINT_MS = 1200;

const NO_COMPOSER_SHORTCUTS: KeyboardShortcutHandlers = Object.freeze({});
const ALWAYS_PRESENTED_SURFACE = Object.freeze({ get: () => true, subscribe: () => () => {} });

export const AgentInput = React.memo(React.forwardRef<MultiTextInputHandle, AgentInputProps>((props, ref) => {
    const styles = stylesheet;
    const { theme } = useUnistyles();
    const surfaceOverridesEnabled = useHappierThemeSurfaceOverridesEnabled();
    const composerSurfaceState = props.disabled ? 'disabled' : 'default';
    const inputSurfaceStyle = surfaceOverridesEnabled
        ? themeSurfaceStyles.surface({ surface: 'composer', part: 'input', state: composerSurfaceState })
        : undefined;
    const { width: screenWidth, height: screenHeight } = useWindowDimensions();
    const phoneHardware = isPhoneHardware();
    const display = Platform.OS === 'android' && phoneHardware && (props.sessionKeyboardHeight ?? 0) > 0
        ? Dimensions.get('screen')
        : null;
    const fullScreenLandscapeKeyboard = screenWidth > screenHeight
        && display !== null
        && screenWidth === Math.max(display.width, display.height)
        && screenHeight === Math.min(display.width, display.height);
    const surfacePresentation = props.surfacePresentation ?? ALWAYS_PRESENTED_SURFACE;
    const surfacePresented = React.useSyncExternalStore(surfacePresentation.subscribe, surfacePresentation.get, surfacePresentation.get);
    const transcriptSource = useOptionalSessionTranscriptSource();
    // Interactive local samples have conversation presentation without live Session runtime authority.
    const localSampleSource = transcriptSource?.kind === 'readOnly' && transcriptSource.actions !== null ? transcriptSource : null;
    const isConversation = Boolean(props.sessionId || localSampleSource);
    const compactControls = props.controlPreset === 'compact';
    const column = resolveAgentInputColumn({
        screenWidth,
        ...(props.contentPaddingHorizontal === undefined ? {} : { contentPaddingHorizontal: props.contentPaddingHorizontal }),
        ...(props.maxWidthCap === undefined ? {} : { maxWidthCap: props.maxWidthCap }),
        compact: compactControls,
    });
    const attentionRequestSessionId = props.sessionId ?? localSampleSource?.sessionId;
    const submitAccessibilityLabel = props.submitAccessibilityLabel ?? (isConversation ? t('common.send') : undefined);
    const readOnly = props.onChangeText === undefined;
    const voiceFeatureEnabled = useFeatureEnabled('voice');
    const voiceEnabled = !readOnly && voiceFeatureEnabled && props.voiceAffordance !== 'none';
    const documentPanel = props.panelPresentation === 'document' || props.panelPresentation === 'embedded';
    const embeddedPanel = props.panelPresentation === 'embedded';
    const chipTint = theme.colors.composer.chipTint;
    const composerSurfaceStyleSetting = useSetting('composerSurfaceStyle');
    const isGlassComposer = !documentPanel && isGlassComposerSurface({ setting: composerSurfaceStyleSetting });
    const panelMaterialProps = resolveAgentInputPanelMaterial({
        theme, glass: isGlassComposer, surfaceGroup: props.surfaceGroup,
        embedded: embeddedPanel, customBackground: props.panelStyle?.backgroundColor,
    });
    const keyboardSingleKeyShortcutsEnabled = useSetting('keyboardSingleKeyShortcutsEnabled') === true;
    const keyboardShortcutOverridesV1 = useSetting('keyboardShortcutOverridesV1') ?? {};
    const keyboardShortcutDisabledCommandIdsV1 = useSetting('keyboardShortcutDisabledCommandIdsV1') ?? [];
    const renderIoniconNode = React.useCallback(
        (
            name: IconName,
            size: number,
            color: string,
            style?: StyleProp<ViewStyle>,
        ) => normalizeNodeForView(<Icon name={name} size={size} color={color} style={style} />),
        [],
    );
    const renderOcticonNode = React.useCallback(
        (
            name: IconName,
            size: number,
            color: string,
            style?: StyleProp<ViewStyle>,
        ) => normalizeNodeForView(<Icon name={name} size={size} color={color} style={style} />),
        [],
    );

    const defaultInputMaxHeight = useAgentInputDefaultMaxHeight();
    // Existing-session web/Tauri composers are flex-bounded, so their late measured
    // maxPanelHeight must not re-constrain the panel during session switches. Hosts that
    // own an explicit composer budget (for example /new modals) opt into applying it on web.
    const [panelHeightPx, setPanelHeightPx] = React.useState<number | null>(null);
    // The whole composer block (status row, padding and card): what it holds besides the card shares the host's room.
    const [composerBlockHeightPx, setComposerBlockHeightPx] = React.useState<number | null>(null);
    const [inputContainerHeightPx, setInputContainerHeightPx] = React.useState<number | null>(null);
    const [inputContentHeightPx, setInputContentHeightPx] = React.useState<number | null>(null);
    const [inputExpansionToggleVisible, setInputExpansionToggleVisible] = React.useState(false);
    const [actionFooterHeightPx, setActionFooterHeightPx] = React.useState(0);
    const [composerAttentionHeightPx, setComposerAttentionHeightPx] = React.useState(0);
    // The web rail's natural height (kept while the rail is folded) and the presentation notices above it.
    const [variableContentBeforeInputHeightPx, setVariableContentBeforeInputHeightPx] = React.useState(0);
    const [presentationFeedbackHeightPx, setPresentationFeedbackHeightPx] = React.useState(0);
    // The field row's rhythm for this pointer: compact on the desktop, roomy under a finger (owner, 2026-12-01).
    const pointerFieldRhythm = useAgentInputFieldRhythm();
    const fieldRhythm = fullScreenLandscapeKeyboard ? AGENT_INPUT_FIELD_RHYTHM.precise : pointerFieldRhythm;
    const fieldContainerChromeHeightPx = fieldRhythm.containerPaddingY * 2;
    const panelPaddingTopPx = fullScreenLandscapeKeyboard ? theme.space.s4 : resolveAgentInputPanelPaddingTop(
        isMobileLayoutWidth(screenWidth) ? resolveAgentInputPhonePanelPaddingX(theme) : theme.space.s8, fieldRhythm);
    const panelPaddingBottomPx = fullScreenLandscapeKeyboard ? theme.space.s4 : AGENT_INPUT_PANEL_PADDING_BOTTOM;
    // The rhythm's parts of the card: its top padding, the field row's inset and floor, the step to the chips.
    const rhythmStyles = React.useMemo(() => ({
        panel: { paddingTop: panelPaddingTopPx, ...(fullScreenLandscapeKeyboard ? { paddingBottom: panelPaddingBottomPx } : undefined) },
        container: resolveAgentInputFieldContainerRhythmStyle(fieldRhythm),
        readOnlyContent: { paddingTop: fieldRhythm.containerPaddingY + AGENT_INPUT_FIELD_PADDING_Y, paddingBottom: fieldRhythm.containerPaddingY + AGENT_INPUT_FIELD_PADDING_Y },
        textSectionContent: { paddingBottom: fieldRhythm.chipRailGap },
    }), [fieldRhythm, fullScreenLandscapeKeyboard, panelPaddingBottomPx, panelPaddingTopPx]);
    // The card's chrome around its text section: the footer, attention and paddings. None of it depends on the rail.
    const panelChromeOutsideTextSection = actionFooterHeightPx
        + composerAttentionHeightPx
        + panelPaddingTopPx
        + panelPaddingBottomPx
        + fieldRhythm.chipRailGap;
    const uiFontScale = useLocalSetting('uiFontScale');
    // The field reads the transcript's size for this pointer (typed text and placeholder alike).
    const fieldTextStyle = useComposerFieldTextStyle();
    const fieldLineHeightPx = React.useMemo(() => resolveComposerEditorLineHeightPx(
        scaleTextStyle(fieldTextStyle, typeof uiFontScale === 'number' ? uiFontScale : 1),
    ), [fieldTextStyle, uiFontScale]);
    const oneLineInputContainerHeightPx = embeddedPanel ? fieldLineHeightPx : Math.max(
        fieldRhythm.containerMinHeight,
        props.minHeight ?? 0,
        fieldLineHeightPx + AGENT_INPUT_FIELD_PADDING_Y * 2 + fieldContainerChromeHeightPx,
    );
    const nativeFieldPaddingY = embeddedPanel ? 0
        : fullScreenLandscapeKeyboard ? AGENT_INPUT_FIELD_PADDING_Y : AGENT_INPUT_NATIVE_FIELD_PADDING_Y;
    const landscapeInputHeight = fullScreenLandscapeKeyboard ? fieldLineHeightPx * 2 + nativeFieldPaddingY * 2 : undefined;
    const preferredInputMaxHeight = props.inputMaxHeight ?? defaultInputMaxHeight;
    const fallbackInputMaxHeight = landscapeInputHeight === undefined
        ? preferredInputMaxHeight
        : Math.max(preferredInputMaxHeight, landscapeInputHeight);
    const landscapeMinimumCardHeight = landscapeInputHeight !== undefined
        ? panelChromeOutsideTextSection + Math.max(
            oneLineInputContainerHeightPx,
            landscapeInputHeight + (embeddedPanel ? 0 : fieldContainerChromeHeightPx),
        )
        : undefined;
    // The keyboard scaffold already supplies the rotated window's available room.
    const { cardMaxHeight: hostPanelMaxHeight, outsidePanelMaxHeight } = resolveAgentInputHostPanelHeights({
        platform: Platform.OS,
        maxPanelHeight: props.maxPanelHeight,
        maxCardHeight: props.maxCardHeight,
        mode: props.panelMaxHeightMode,
        outsidePanelHeight: composerBlockHeightPx !== null && panelHeightPx !== null ? composerBlockHeightPx - panelHeightPx : null,
        minimumCardHeight: landscapeMinimumCardHeight,
    });
    const panelVariableSectionMaxHeight = React.useMemo(() => {
        if (typeof hostPanelMaxHeight !== 'number') return undefined;
        return computeAgentInputKeyboardOpenVariableSectionMaxHeight({
            panelMaxHeight: hostPanelMaxHeight,
            footerHeight: actionFooterHeightPx + composerAttentionHeightPx,
        });
    }, [actionFooterHeightPx, composerAttentionHeightPx, hostPanelMaxHeight]);
    const nativeAttachmentMaxHeight = landscapeMinimumCardHeight !== undefined && typeof hostPanelMaxHeight === 'number'
        ? Math.max(0, hostPanelMaxHeight - landscapeMinimumCardHeight)
        : panelVariableSectionMaxHeight;
    // The rail never shows part of a chip (DESIGN-ACCEPT-4 R1 follow-up). When the host's room cannot hold the whole
    // rail and one line of the prompt, the rail folds to one summary chip in the prompt's row. Decided here, once, from
    // the rail's natural height (kept while folded), so folding never frees room that would unfold it again.
    const attachmentRailFolded = Platform.OS === 'web'
        && typeof hostPanelMaxHeight === 'number'
        && (props.attachmentRowItems?.length ?? 0) > 0
        && variableContentBeforeInputHeightPx > 0
        && hostPanelMaxHeight - panelChromeOutsideTextSection - presentationFeedbackHeightPx - variableContentBeforeInputHeightPx
            < oneLineInputContainerHeightPx;
    const minimumMeasuredPanelFixedChromeHeight = Platform.OS === 'web'
        ? panelChromeOutsideTextSection
            + presentationFeedbackHeightPx
            + (attachmentRailFolded ? 0 : variableContentBeforeInputHeightPx)
        : undefined;
    const resolvedInputMaxHeight = React.useMemo(() => {
        return computeMeasuredPanelInputMaxHeight({
            panelMaxHeight: hostPanelMaxHeight,
            panelHeight: panelHeightPx,
            inputContainerHeight: inputContainerHeightPx,
            inputContainerChromeHeight: fieldContainerChromeHeightPx,
            minimumFixedChromeHeight: minimumMeasuredPanelFixedChromeHeight,
            fallbackMaxHeight: fallbackInputMaxHeight,
            fallbackMaxHeightMode: isConversation ? 'cap' : 'seed',
        });
    }, [
        fallbackInputMaxHeight,
        fieldContainerChromeHeightPx,
        hostPanelMaxHeight,
        inputContainerHeightPx,
        minimumMeasuredPanelFixedChromeHeight,
        panelHeightPx,
        isConversation,
    ]);
    const textlessHeightPx = composerBlockHeightPx !== null && inputContainerHeightPx !== null
        ? Math.max(0, Math.round(composerBlockHeightPx - inputContainerHeightPx + fieldContainerChromeHeightPx))
        : null;
    const { onTextHeightChange, onTextlessHeightChange } = props;
    React.useEffect(() => {
        if (textlessHeightPx !== null) onTextlessHeightChange?.(textlessHeightPx);
    }, [onTextlessHeightChange, textlessHeightPx]);
    const inputExpansionCollapsedMaxHeight = normalizeAgentInputExpansionCollapsedMaxHeight(
        props.inputExpansion?.collapsedMaxHeight,
    );
    const handleInputContentHeightChange = React.useCallback((height: number) => {
        updateNullableLayoutHeight(setInputContentHeightPx, height);
        onTextHeightChange?.(height);
    }, [onTextHeightChange]);
    const hasInputExpansion = Boolean(props.inputExpansion);
    React.useEffect(() => {
        setInputExpansionToggleVisible((currentVisible) => resolveAgentInputExpansionToggleVisible({
            currentVisible,
            hasInputExpansion,
            inputContentHeightPx,
            collapsedMaxHeight: inputExpansionCollapsedMaxHeight,
        }));
    }, [hasInputExpansion, inputContentHeightPx, inputExpansionCollapsedMaxHeight]);
    const shouldShowInputExpansionToggle = hasInputExpansion && inputExpansionToggleVisible;
    const shouldReserveInputExpansionToggleSpace = shouldReserveAgentInputExpansionToggleSpace({
        hasInputExpansion,
        collapsedMaxHeight: inputExpansionCollapsedMaxHeight,
    });

    const textSource = useComposerTextSource(props.value);
    const readText = textSource.getPrompt;
    const [liveTextStatus, setLiveTextStatus] = React.useState(() => resolveLiveInputTextStatus(readText()));
    const liveTextStatusRef = React.useRef(liveTextStatus);
    // An ordinary key changes the length, not whether there is text; only an open completion menu keys on the length.
    const activeWordRef = React.useRef<ActiveWord | undefined>(undefined);
    const commitLiveTextStatus = React.useCallback((nextStatus: LiveInputTextStatus) => {
        const previousStatus = liveTextStatusRef.current;
        if (areLiveInputTextStatusesEqual(previousStatus, nextStatus)) return;
        liveTextStatusRef.current = nextStatus;
        if (previousStatus.hasText !== nextStatus.hasText || activeWordRef.current !== undefined) {
            setLiveTextStatus(nextStatus);
        }
    }, []);
    const hasText = liveTextStatus.hasText;
    const hasSendableNonText = props.hasSendableAttachments === true || props.hasSendableChanges === true;
    const hasSendableContent = hasText || hasSendableNonText;
    const redirect = props.permissionRedirect;
    const redirectTargets = redirect && !redirect.recoveringDelivery && (hasSendableContent || redirect.hasNonTextDraft)
        && redirect.targets.length > 0 ? redirect.targets : null;
    const redirectShortcuts = React.useMemo(() => redirectTargets ? {
        canQueue: props.sendMenuModes?.includes('server_pending') === true,
        canInterrupt: props.sendMenuModes?.includes('interrupt') === true,
    } : undefined, [redirectTargets, props.sendMenuModes]);
    const redirectLabel = redirectTargets && redirect
        ? redirect.attachmentState === 'uploading'
            ? t('agentInput.permissionRedirect.uploadingAttachments', { count: redirect.uploadingAttachmentCount })
            : redirectTargets.length === 1 ? t('agentInput.permissionRedirect.submit')
                : t('agentInput.permissionRedirect.submitBatch', { count: redirectTargets.length })
        : undefined;
    const redirectBlocked = redirectTargets !== null && redirect?.attachmentState !== 'ready';
    const sendMenuShortcuts = React.useMemo(() => buildComposerSendShortcutLabels({
        alternateMode: props.alternateSendMode ?? 'agent_queue',
        permissionRedirect: redirectShortcuts,
        keyboardSingleKeyShortcutsEnabled, keyboardShortcutOverridesV1, keyboardShortcutDisabledCommandIdsV1,
        platformOS: Platform.OS,
    }), [props.alternateSendMode, redirectShortcuts, keyboardSingleKeyShortcutsEnabled, keyboardShortcutOverridesV1, keyboardShortcutDisabledCommandIdsV1]);
    const afterSendShortcut = React.useMemo(() => buildComposerAfterSendShortcutLabel({
        keyboardSingleKeyShortcutsEnabled, keyboardShortcutOverridesV1, keyboardShortcutDisabledCommandIdsV1,
        platformOS: Platform.OS,
    }), [keyboardSingleKeyShortcutsEnabled, keyboardShortcutOverridesV1, keyboardShortcutDisabledCommandIdsV1]);
    const sendMenuItems = React.useMemo(() => buildAgentInputSendMenuItems({
        modes: props.sendMenuModes,
        shortcuts: sendMenuShortcuts,
        newSessionAfterSendMode: props.newSessionAfterSendMode,
        afterSendShortcut: props.newSessionAfterSendMode ? afterSendShortcut : undefined,
        permissionRedirect: redirectTargets !== null,
    }), [afterSendShortcut, props.newSessionAfterSendMode, props.sendMenuModes, redirectTargets, sendMenuShortcuts]);
    // Dictation edits this exact composer, so it consumes the same edit authority as
    // the text input. A submit-only lock deliberately remains editable; read-only and
    // edit+submit locks do not. Retained Session editors keep their draft tree mounted
    // while hidden. Dictation is live
    // capture, not draft state: feed the existing presentation fact into its one controller so
    // hiding this retained composer ends listening and releases the canonical capture admission.
    const composerInputEditLocked = props.composerInputLock?.mode === 'editAndSubmit';
    const dictationEditable = !readOnly && !props.disabled && !composerInputEditLocked;
    const typingAddress = React.useMemo(
        () => normalizeSessionAddress(props.sessionTypingPresence?.serverId, props.sessionId),
        [props.sessionTypingPresence?.serverId, props.sessionId],
    );
    const typingEditable = dictationEditable
        && surfacePresented
        && props.sessionTypingPresence?.canSubmitAgentInput === true;
    // Only this input's activity is ours to clear. An idle retained composer for
    // the same Session must not stop another mounted input's typing intent.
    const reportedTypingAddressRef = React.useRef<SessionAddress | null>(null);
    const stopTyping = React.useCallback(() => {
        const address = reportedTypingAddressRef.current;
        reportedTypingAddressRef.current = null;
        if (address) stopSessionTyping(address);
    }, []);
    React.useEffect(() => stopTyping, [typingAddress, stopTyping]);
    React.useEffect(() => {
        if (!typingEditable || !hasText) stopTyping();
    }, [typingEditable, hasText, stopTyping]);
    const [fileDragActive, setFileDragActive] = React.useState(false);

    const pendingPermissionRequests = props.permissionRequests ?? [];
    const pendingApprovalRequests = useComposerApprovalRequests(props.approvalRequests ?? NO_APPROVAL_REQUESTS);
    const canApprovePermissions = props.canApprovePermissions === true;
    const permissionPromptSurface = useSetting('permissionPromptSurface');
    const resolvedPermissionPromptSurface = resolvePermissionPromptSurface(permissionPromptSurface);
    const showComposerPermissionCards = resolvedPermissionPromptSurface === 'composer';
    const composerDropScope = useActiveServerAccountScope();
    const confidentialTrayScope = JSON.stringify([props.sessionAddress ?? attentionRequestSessionId, composerDropScope]);
    // Attention removes the row on settlement, before the private response and optional save finish.
    // Keep that one view alive to render its receipt. Review still reads the live Artifact.
    const [confidentialTray, setConfidentialTray] = React.useState<Readonly<{
        scope: string;
        requests: ReadonlyMap<string, Readonly<{ request: OpenApprovalAttentionArtifactForSession; sending: boolean }>>;
    }> | null>(null);
    const heldConfidentialRequests = confidentialTray?.scope === confidentialTrayScope ? confidentialTray.requests : null;
    React.useEffect(() => {
        setConfidentialTray(current => current?.scope === confidentialTrayScope ? current : null);
    }, [confidentialTrayScope]);
    const composerApprovalRequests = React.useMemo(() => {
        const shown = selectComposerApprovalRequestsForSurface(pendingApprovalRequests, resolvedPermissionPromptSurface);
        if (!heldConfidentialRequests?.size) return shown;
        const rows = new Map(shown.map(request => [request.artifact.id, request]));
        for (const [id, { request }] of heldConfidentialRequests) rows.set(id, request);
        return [...rows.values()];
    }, [pendingApprovalRequests, resolvedPermissionPromptSurface, heldConfidentialRequests]);
    const confidentialSendInProgress = heldConfidentialRequests ? [...heldConfidentialRequests.values()].some(entry => entry.sending) : false;
    // With prompts in the transcript its row answers them, so the tray never repeats them, even when a question or approval opens it.
    const composerPermissionRequests = React.useMemo(
        () => showComposerPermissionCards
            ? pendingPermissionRequests.filter((req) => shouldShowGenericPermissionPromptForRequest({ toolName: req.tool, requestKind: req.kind }))
            : NO_COMPOSER_PERMISSION_REQUESTS,
        [pendingPermissionRequests, showComposerPermissionCards],
    );
    const hasComposerAttentionRequests =
        composerPermissionRequests.length > 0
        || (props.questionRequests?.length ?? 0) > 0
        || composerApprovalRequests.length > 0;
    React.useEffect(() => {
        if (!hasComposerAttentionRequests) {
            updateLayoutHeight(setComposerAttentionHeightPx, 0);
        }
    }, [hasComposerAttentionRequests]);

    const resolvedSessionAgentId = resolveAgentIdFromSessionMetadata(props.metadata);
    // Static composer policy remains owned by the closed built-in catalog. An
    // external Agent identity is preserved by the surrounding dynamic catalog
    // and explicit option projections; it must never be coerced to AgentId.
    const agentId: AgentId = resolvedSessionAgentId && isBundledAgentId(resolvedSessionAgentId)
        ? resolvedSessionAgentId
        : DEFAULT_AGENT_ID;
    // A draft has no Session metadata yet; the Agent it chose answers, never the default one.
    const sessionAgentId = resolvedSessionAgentId ?? props.agentType ?? agentId;
    const armedComposerTarget = resolveArmedComposerContinuation({
        armedContinuationTarget: props.armedContinuationTarget,
    });
    // Who answers is fixed (engine controls off, a named engine): the chip names it and opens nothing.
    const fixedEngine = props.engineControls === 'none' && props.engineLabel !== undefined;
    const fixedEngineAgentId = fixedEngine ? props.engineAgentId : undefined;
    const engineChipAgentId = fixedEngineAgentId ?? armedComposerTarget?.agentId ?? props.agentType ?? resolvedSessionAgentId ?? agentId;
    // Explicit authoring selection may be public even when owner metadata is unavailable.
    // A runtime policy default supplies no identity evidence for an existing Session.
    const engineChipMarkAgentId = fixedEngineAgentId ?? armedComposerTarget?.agentId ?? props.agentType ?? resolvedSessionAgentId
        ?? (props.sessionId ? null : engineChipAgentId);

    /**
     * Effective Session-authoring policy, resolved by the shared owner.
     *
     * The composer keeps its own handlers and presentation; what is *selected*
     * and what that selection actually resolves to is answered once, in
     * `components/sessions/authoring/controls`, so the standalone authoring row
     * and this composer cannot drift apart.
     */
    const {
        modelOptions,
        permissionModeOptions,
        permissionModeOrder,
        effectivePermissionPolicy,
        effectivePermissionLabel: authoringEffectivePermissionLabel,
        permissionChipLabel: authoringPermissionChipLabel,
        effectiveModelPolicy,
        selectedModelLabel,
        appliedModelPresentation,
        modelApplyTiming,
        modelNotes,
        canEnterCustomModel,
        shouldShowModelOptionDescriptions,
        selectedModelForControls,
        selectedModelOptionControls,
        selectedEffortLabel,
        acpConfigOptionControls,
        sessionModeChipControl,
        sessionModePickerOptions,
        shouldRenderSessionModeChip,
        sessionModeChipPresentation,
        sessionModeChipInteraction,
    } = useSessionAuthoringControls({
        agentId: sessionAgentId,
        permissionTargetAgentId: armedComposerTarget?.agentId,
        sessionModeDescriptor: armedComposerTarget
            ? armedComposerTarget.sessionModeDescriptor ?? null
            : props.agentCatalogIdentity?.entry.sessionModeDescriptor,
        metadata: props.metadata ?? null,
        composerOptionsInput: props.composerOptionsInput,
        sessionId: props.sessionId,
        sessionActive: props.sessionActive,
        currentRunnerProcessIdentity: props.currentRunnerProcessIdentity,
        permissionMode: props.permissionMode ?? null,
        nativeSandbox: armedComposerTarget ? undefined : props.nativeSandbox,
        allowedPermissionModes: props.allowedPermissionModes ?? null,
        modelMode: props.modelMode ?? null,
        modelOptionsOverride: props.modelOptionsOverride ?? null,
        canChangeModel: !armedComposerTarget && Boolean(props.onModelModeChange),
        canChangeSessionMode: !armedComposerTarget && Boolean(props.onAcpSessionModeChange),
        canChangeConfigOption: !armedComposerTarget && Boolean(props.onAcpConfigOptionChange),
        acpSessionModeOptionsOverride: props.acpSessionModeOptionsOverride ?? null,
        acpSessionModeSelectedIdOverride: props.acpSessionModeSelectedIdOverride ?? null,
        acpConfigOptionsOverride: props.acpConfigOptionsOverride ?? null,
        acpModelConfigOptionIdOverride: props.acpModelConfigOptionIdOverride ?? null,
        acpConfigOptionOverridesOverride: props.acpConfigOptionOverridesOverride ?? null,
        modelCatalogNames: props.modelOptionsOverrideProbe ?? null,
    });

    // Several targets that differ and no pending choice: the chip says so and the picker chooses no row
    // (bulk compose, owner 2026-11-17). The host passes the label only while that is true.
    const permissionModeMixed = props.permissionMode === undefined && Boolean(props.permissionModeUnselectedLabel);
    const permissionChipLabel = permissionModeMixed ? props.permissionModeUnselectedLabel! : authoringPermissionChipLabel;
    const effectivePermissionLabel = permissionModeMixed ? props.permissionModeUnselectedLabel! : authoringEffectivePermissionLabel;

    // Profile data
    const profiles = useAiLaunchProfilesForLegacyUi(Boolean(props.profileId?.trim()));
    const currentProfile = React.useMemo(() => {
        if (props.profileId === undefined || props.profileId === null || props.profileId.trim() === '') {
            return null;
        }
        return resolveProfileById(props.profileId, profiles);
    }, [profiles, props.profileId]);

        const profileLabel = React.useMemo(() => {
            if (props.profileSelectionLabel !== undefined) return props.profileSelectionLabel;
            if (props.profileId === undefined) {
                return null;
            }
            if (props.profileId === null || props.profileId.trim() === '') {
                return t('profiles.noProfile');
            }
        if (currentProfile) {
            return getProfileDisplayName(currentProfile);
        }
        const shortId = props.profileId.length > 8 ? `${props.profileId.slice(0, 8)}…` : props.profileId;
        return `${t('status.unknown')} (${shortId})`;
        }, [props.profileId, props.profileSelectionLabel, currentProfile]);

    const profileIcon = props.profilePopover?.selectionIcon ?? 'code';
    const profileIconColor = props.profilePopover?.selectionUnavailable ? theme.colors.state.warning.foreground : undefined;

    const agentInputEnterToSend = useSetting('agentInputEnterToSend');
    const agentInputEnterToSendNative = useSetting('agentInputEnterToSendNative');
    const agentInputHistoryScope = useSetting('agentInputHistoryScope');
    const agentInputActionBarLayout = useSetting('agentInputActionBarLayout');
    const agentInputChipDensity = useSetting('agentInputChipDensity');
    const composerPlacementPreferences = useLocalSetting('navigationSurfacePlacementsV1', selectComposerPlacementPreferences);

    // A new-session composer has no Session of its own, so its history is the person's recent prompts.
    const historyScope = !props.sessionId || agentInputHistoryScope === 'global' ? 'global' : 'perSession';
    const messageHistory = useUserMessageHistory({
        scope: historyScope,
        sessionId: props.sessionId ?? null,
        serverId: props.sessionTypingPresence?.serverId,
    });

    const inputRef = React.useRef<MultiTextInputHandle>(null);
    const onConfidentialSend: NonNullable<AgentInputPermissionRequestsProps['onConfidentialSend']> = React.useCallback((request, phase) => {
        setConfidentialTray(current => {
            const requests = new Map(current?.scope === confidentialTrayScope ? current.requests : undefined);
            if (phase === 'dismissed') requests.delete(request.artifact.id);
            else requests.set(request.artifact.id, { request, sending: phase === 'sending' });
            return requests.size > 0 ? { scope: confidentialTrayScope, requests } : null;
        });
        if (phase !== 'sending') inputRef.current?.focus();
    }, [confidentialTrayScope]);
    const hardwareKeyboard = useHardwareKeyboard();
    const keepFocusAfterSend = useComposerKeepsFocusAfterSend();
    // Every touch composer, a new session's included: its pin also keeps the keyboard for the next draft.
    const showKeyboardAccessory = !hardwareKeyboard;
    // History flicks cycle from an empty field and keep cycling while it shows a recalled message. The
    // person reaching into that message (focus, a caret move, an edit) ends it until the field is empty again.
    const [historyFlicksArmed, setHistoryFlicksArmed] = React.useState(false);
    const [historyPositionHint, setHistoryPositionHint] = React.useState<string | null>(null);
    React.useEffect(() => {
        if (!historyPositionHint) return;
        const timer = setTimeout(() => setHistoryPositionHint(null), HISTORY_POSITION_HINT_MS);
        return () => clearTimeout(timer);
    }, [historyPositionHint]);
    const blurComposerInput = React.useCallback(() => {
        inputRef.current?.blur();
    }, []);
    const mainColumn = usePaneMainColumn();
    const dockBlocksComposerFocus = useNewSessionDockBlocksComposerFocus();
    const focusAvailable = surfacePresented && !dockBlocksComposerFocus;
    const focusAdmissionRef = React.useRef({ mainColumn, focusAvailable });
    focusAdmissionRef.current = { mainColumn, focusAvailable };
    const pendingComposerFocusRef = React.useRef(false);
    // A host's explicit focus request puts the caret where the composer's document has it: after a host
    // writes the text (the Discussion composer's `@`), the field opens at the end, not where it last was.
    const focusComposerInput = React.useCallback(() => {
        if (!inputRef.current) {
            actionMenuAnchorRef.current?.focus?.();
            return;
        }
        inputRef.current?.focus();
        inputRef.current?.setSelection(inputStateRef.current.selection);
    }, []);
    const requestComposerFocus = React.useCallback(() => {
        const { mainColumn, focusAvailable } = focusAdmissionRef.current;
        if (!focusAvailable) return;
        if (mainColumn?.hidden) {
            pendingComposerFocusRef.current = true;
            mainColumn.setHidden(false);
            return;
        }
        pendingComposerFocusRef.current = false;
        focusComposerInput();
    }, [focusComposerInput]);
    React.useLayoutEffect(() => {
        if (!pendingComposerFocusRef.current) return;
        if (!focusAvailable) {
            pendingComposerFocusRef.current = false;
            return;
        }
        if (mainColumn?.hidden) return;
        // The retained field can receive focus only after the reveal has committed.
        pendingComposerFocusRef.current = false;
        focusComposerInput();
    }, [focusAvailable, focusComposerInput, mainColumn?.hidden]);
    const flushComposerInput = React.useCallback(() => {
        inputRef.current?.flushPendingTextChange?.();
    }, []);
    const lastControlledValueRef = React.useRef(readText());
    const composerInputSubmitLocked = props.composerInputLock !== null && props.composerInputLock !== undefined;
    const sendActionDisabled = Boolean(
        readOnly || props.disabled || props.isSendDisabled || props.isSending || composerInputSubmitLocked,
    );
    const onSendProp = props.onSend;
    const controlsOnly = props.inputPresentation === 'controlsOnly';
    const submitEnabled = !readOnly && onSendProp !== undefined && !controlsOnly;
    // An authoring-only composer never turns Enter into a send.
    const enterToSendEnabled = submitEnabled && (Platform.OS === 'web'
        ? agentInputEnterToSend === true
        : agentInputEnterToSendNative === true);

    React.useEffect(() => {
        props.onComposerFocusRequestChange?.(requestComposerFocus);
        return () => {
            props.onComposerFocusRequestChange?.(null);
        };
    }, [props.onComposerFocusRequestChange, requestComposerFocus]);

    React.useEffect(() => {
        props.onComposerBlurRequestChange?.(blurComposerInput);
        return () => props.onComposerBlurRequestChange?.(null);
    }, [props.onComposerBlurRequestChange, blurComposerInput]);

    React.useEffect(() => {
        props.onComposerInputFlushRequestChange?.(flushComposerInput);
        return () => props.onComposerInputFlushRequestChange?.(null);
    }, [props.onComposerInputFlushRequestChange, flushComposerInput]);

    const handleSend = React.useCallback((options?: AgentInputSendIntentOptions) => {
        // Guarded before any side effect: no flush, blur or history reset without a submit owner.
        if (onSendProp === undefined || sendActionDisabled) {
            return;
        }
        const liveInputText = inputRef.current?.flushPendingTextChange?.()
            ?? inputRef.current?.getText?.()
            ?? inputStateRef.current.text;
        recordLargeTextInputDiagnostic({
            phase: 'send-flush',
            platform: Platform.OS,
            surface: 'agentInput',
            textLength: liveInputText.length,
            selection: inputStateRef.current.selection,
            valueLength: readText().length,
            liveTextLength: liveInputText.length,
        });
        if (inputStateRef.current.text !== liveInputText) {
            const nextState = {
                text: liveInputText,
                selection: { start: liveInputText.length, end: liveInputText.length },
            };
            inputStateRef.current = nextState;
            commitLiveTextStatus(resolveLiveInputTextStatus(liveInputText));
            setInputSelection((currentSelection) => (
                areTextInputSelectionsEqual(currentSelection, nextState.selection) ? currentSelection : nextState.selection
            ));
        }
        if (props.sessionId) {
            stopTyping();
            // Clicking Send can move focus to the button before this handler runs.
            // Restore it during the send gesture, never from a later background update.
            if (keepFocusAfterSend) inputRef.current?.focus();
            else inputRef.current?.blur();
        }
        messageHistory.reset();
        setHistoryFlicksArmed(false);
        const structuredInputMetaOverrides = buildStructuredInputMetaOverrides({
            mentions: structuredInputMentionsRef.current,
            text: liveInputText,
        });
        const hasStructuredInputMeta = Object.keys(structuredInputMetaOverrides).length > 0;
        const shouldCarryLiveInputText = !props.sessionId || liveInputText !== readText();
        onSendProp(
            options?.forceImmediate === true || options?.deliveryIntent != null || options?.afterSend != null || options?.resetStart != null || options?.permissionRedirect != null || hasStructuredInputMeta
                ? {
                    ...(options?.forceImmediate === true ? { forceImmediate: true } : {}),
                    ...(options?.deliveryIntent != null ? { deliveryIntent: options.deliveryIntent } : {}),
                    ...(options?.afterSend != null ? { afterSend: options.afterSend } : {}),
                    ...(options?.resetStart != null ? { resetStart: options.resetStart } : {}),
                    ...(options?.permissionRedirect != null ? { permissionRedirect: options.permissionRedirect } : {}),
                    ...(hasStructuredInputMeta ? { structuredInputMetaOverrides } : {}),
                    ...(shouldCarryLiveInputText ? { inputTextOverride: liveInputText } : {}),
                }
                : (shouldCarryLiveInputText ? { inputTextOverride: liveInputText } : undefined),
        );
    }, [
        keepFocusAfterSend,
        messageHistory,
        onSendProp,
        props.sessionId,
        readText,
        sendActionDisabled,
        stopTyping,
        commitLiveTextStatus,
    ]);
    const handlePrimarySend = React.useCallback(() => {
        if (redirectBlocked) return;
        handleSend(redirectTargets ? { permissionRedirect: redirectTargets } : undefined);
    }, [handleSend, redirectBlocked, redirectTargets]);

    const effectiveChipDensity = React.useMemo<'auto' | 'labels' | 'icons'>(() => {
        if (agentInputChipDensity === 'icons') {
            return 'icons';
        }
        if (agentInputChipDensity === 'labels') {
            return 'labels';
        }
        // auto: selectively hide labels for self-explanatory chips.
        return 'auto';
    }, [agentInputChipDensity]);

    const effectiveActionBarLayout = resolveAgentInputActionBarLayout({
        configuredLayout: agentInputActionBarLayout,
        ...(props.hostActionBarLayout === undefined ? {} : { hostLayout: props.hostActionBarLayout }),
        platform: Platform.OS,
        isMobileLayout: isMobileLayoutWidth(screenWidth),
    });

    React.useEffect(() => {
        props.onComposerActionBarLayoutChange?.(effectiveActionBarLayout);
    }, [effectiveActionBarLayout, props.onComposerActionBarLayoutChange]);

    // In labels mode: always show; in icons mode: never show; in auto: show for 'always' policy chips.
    const showChipLabels = effectiveChipDensity === 'labels' || effectiveChipDensity === 'auto';
    const showAutoHideChipLabels = effectiveChipDensity === 'labels';


    // Abort button state
    const [isAborting, setIsAborting] = React.useState(false);
    const [abortConfirmationExpiresAt, setAbortConfirmationExpiresAt] = React.useState(0);
    const shakerRef = React.useRef<ShakeInstance>(null);
    const [isInputFocused, setIsInputFocused] = React.useState(false);
    const composerKeyboardLayoutForFocus = useComposerKeyboardLayoutContext();

    // Forward ref to the MultiTextInput
    React.useImperativeHandle(ref, () => inputRef.current!, []);

    // Autocomplete state - track text and selection together
    const initialInputState = React.useMemo<TextInputState>(() => ({
        text: readText(),
        selection: { start: readText().length, end: readText().length },
    }), []);
    const inputStateRef = React.useRef<TextInputState>(initialInputState);
    const [inputSelection, setInputSelection] = React.useState<TextInputState['selection']>(initialInputState.selection);
    const [activeWordState, setActiveWordState] = React.useState<ActiveWord | undefined>(() => {
        const initialActiveWord = findActiveWord(initialInputState.text, initialInputState.selection, props.autocompleteKinds, props.structuredInputMentions);
        activeWordRef.current = initialActiveWord;
        return initialActiveWord;
    });
    const [hasAutocompleteTextInteraction, setHasAutocompleteTextInteraction] = React.useState(false);
    // Insert opened the '@' list at this caret offset without writing a trigger; any edit, close or blur ends it.
    const [caretInsertAt, setCaretInsertAt] = React.useState<number | null>(null);
    const inputScopeKeyRef = React.useRef<string | null>(props.sessionId ?? null);
    // Selection restore is an OPEN-time resumption: applied at most once per generation,
    // and voided as soon as the user edits (see composerSelectionRestore).
    const consumedSelectionRestoreTokenRef = React.useRef<string | null>(null);
    const composerEditedSinceOpenRef = React.useRef(false);
    const [uncontrolledStructuredInputMentions, setUncontrolledStructuredInputMentions] = React.useState<ComposerStructuredInputMention[]>([]);
    const structuredInputMentions = props.structuredInputMentions ?? uncontrolledStructuredInputMentions;
    const structuredInputMentionsRef = React.useRef<readonly ComposerStructuredInputMention[]>(structuredInputMentions);
    const applyingReferenceEdit = React.useRef(false);
    const historyAppliedInputStateRef = React.useRef<ProgrammaticHistoryInputState | null>(null);

    React.useEffect(() => {
        structuredInputMentionsRef.current = structuredInputMentions;
    }, [structuredInputMentions]);

    const updateStructuredInputMentions = React.useCallback((
        nextOrUpdater: readonly ComposerStructuredInputMention[]
            | ((current: readonly ComposerStructuredInputMention[]) => readonly ComposerStructuredInputMention[]),
    ) => {
        const current = structuredInputMentionsRef.current;
        const next = typeof nextOrUpdater === 'function'
            ? nextOrUpdater(current)
            : nextOrUpdater;
        if (areStructuredInputMentionListsEqual(current, next)) return;
        structuredInputMentionsRef.current = next;
        if (!props.structuredInputMentions) {
            setUncontrolledStructuredInputMentions([...next]);
        }
        props.onStructuredInputMentionsChange?.(next);
    }, [props.onStructuredInputMentionsChange, props.structuredInputMentions]);

    const handleEditorReferencesChange = React.useCallback((references: readonly ComposerEditorReference[]) => {
        if (applyingReferenceEdit.current) return;
        const text = inputRef.current?.getText?.() ?? inputStateRef.current.text;
        const bindings = references.flatMap((reference) => (
            reference.binding !== null && typeof reference.binding === 'object'
                ? [{ ...reference.binding, tokenText: reference.token, start: reference.start, end: reference.end }]
                : []
        ));
        updateStructuredInputMentions(parseComposerStructuredInputMentionsForText(bindings, text).mentions);
    }, [updateStructuredInputMentions]);

    const isHistoryBrowsing = React.useCallback(() => (
        messageHistory.isBrowsing()
    ), [messageHistory]);

    const hasRetainedHistorySession = React.useCallback(() => (
        messageHistory.hasRetainedSession()
    ), [messageHistory]);

    const updateActiveWordState = React.useCallback((state: TextInputState) => {
        const nextActiveWord = findActiveWord(state.text, state.selection, props.autocompleteKinds, structuredInputMentionsRef.current);
        if (areActiveWordsEqual(activeWordRef.current, nextActiveWord)) return;
        activeWordRef.current = nextActiveWord;
        setActiveWordState(nextActiveWord);
    }, [props.autocompleteKinds]);

    const updateInputSelectionState = React.useCallback((selection: TextInputState['selection']) => {
        // The selection only places the completion menu at the caret; an idle composer does not render on a caret move.
        if (activeWordRef.current === undefined) return;
        setInputSelection((currentSelection) => (
            areTextInputSelectionsEqual(currentSelection, selection) ? currentSelection : selection
        ));
    }, []);

    // Handle combined text and selection state changes
    const handleInputStateChange = React.useCallback((newState: TextInputState) => {
        const previousState = inputStateRef.current;
        const previousText = previousState.text;
        const historyAppliedInputState = historyAppliedInputStateRef.current;
        const isProgrammaticHistoryApply =
            historyAppliedInputState !== null
            && historyAppliedInputState.state.text === newState.text
            && areTextInputSelectionsEqual(historyAppliedInputState.state.selection, newState.selection);
        if (!isProgrammaticHistoryApply && hasRetainedHistorySession()) {
            historyAppliedInputStateRef.current = null;
            messageHistory.pause(newState.text);
            setHistoryFlicksArmed(false);
        }
        // Live edits know the exact replaced selection, which disambiguates equal token text.
        // Programmatic swaps below use the bounded diff-based sibling.
        if (!applyingReferenceEdit.current) {
            updateStructuredInputMentions((current) => reconcileStructuredInputMentionsWithTextChange({
                previousText,
                nextText: newState.text,
                previousSelection: previousState.selection,
                mentions: current,
            }));
        }
        if (newState.text !== previousText && !isProgrammaticHistoryApply) {
            setHasAutocompleteTextInteraction(true);
        }
        if (newState.text !== previousText) setCaretInsertAt(null);
        inputStateRef.current = newState;
        updateActiveWordState(newState);
        const nextStatus = resolveLiveInputTextStatus(newState.text);
        if (newState.text !== previousText && !isProgrammaticHistoryApply) {
            if (!nextStatus.hasText) {
                stopTyping();
            } else if (isInputFocused && typingEditable && typingAddress) {
                reportedTypingAddressRef.current = typingAddress;
                reportSessionTypingEdit(typingAddress, true);
            }
        }
        commitLiveTextStatus(nextStatus);
        updateInputSelectionState(newState.selection);
        props.inputPersistence?.onSelectionChangePersist(newState.selection, newState.text.length);
    }, [commitLiveTextStatus, hasRetainedHistorySession, isInputFocused, messageHistory, props.inputPersistence, stopTyping, typingAddress, typingEditable, updateActiveWordState, updateInputSelectionState, updateStructuredInputMentions]);

    const composerRef = React.useMemo<ComposerRefV1 | null>(() => (
        props.composerRef
        ?? (props.sessionId ? { kind: 'session', sessionId: props.sessionId } : null)
    ), [props.composerRef, props.sessionId]);
    const composerDropTargetId = React.useId();
    const composerDropRuntime = useEntityDragDropRuntime();
    const entityDropDomRef = useEntityDropDomBinding(composerDropRuntime, { beforeRelease: flushComposerInput });
    const composerDropHost = React.useRef<View | null>(null);
    const composerDropNativeBounds = React.useRef<WindowBounds | null>(null);
    const composerDropMeasurable = React.useCallback((): TreeDropMeasurableRef | null => {
        const node = composerDropHost.current;
        if (!node) return null;
        const element = node as unknown as { getBoundingClientRect?: () => DOMRect };
        return element.getBoundingClientRect ? { getBoundingClientRectFn: () => element.getBoundingClientRect!() } : node;
    }, []);
    const panelHostRef = props.panelHostRef;
    const composerEntityDropRef = React.useCallback((node: View | null) => {
        composerDropHost.current = node;
        if (panelHostRef) panelHostRef.current = node;
        entityDropDomRef(node);
    }, [entityDropDomRef, panelHostRef]);
    const composerDropBounds = React.useCallback(() => readWindowBounds(composerDropMeasurable()) ?? composerDropNativeBounds.current, [composerDropMeasurable]);
    // The composer's whole block (status row, attachments and panel): a carried card keeps clear of it.
    const composerBlockBounds = React.useCallback((): WindowBounds | null => {
        const element = composerBlockRef.current as unknown as { getBoundingClientRect?: () => DOMRect } | null;
        return element?.getBoundingClientRect ? readWindowBounds({ getBoundingClientRectFn: () => element.getBoundingClientRect!() }) : null;
    }, []);
    const measureComposerDrop = React.useCallback(() => {
        const node = composerDropHost.current;
        void measureWindowBounds(composerDropMeasurable()).then(bounds => {
            if (composerDropHost.current !== node) return;
            composerDropNativeBounds.current = bounds;
            composerDropRuntime.refresh();
        });
    }, [composerDropMeasurable, composerDropRuntime]);
    const mountedComposerId = React.useId();
    const promptLibraryAvailable = props.promptLibrary !== 'none';
    const promptPickerSessionAddress = props.sessionAddress ?? typingAddress;
    const promptPicker = usePromptPickerController({
        composerKey: JSON.stringify([
            promptPickerSessionAddress ? sessionAddressKey(promptPickerSessionAddress) : null,
            composerRef ? composerRefV1Key(composerRef) : mountedComposerId,
        ]),
        editable: promptLibraryAvailable && dictationEditable && !controlsOnly && surfacePresented,
        canSend: submitEnabled && !sendActionDisabled,
        inputRef,
        stateRef: inputStateRef,
        send: handleSend,
    });
    // The picker spans the composer card over the transcript's bottom; its floating controls step aside meanwhile.
    useReportComposerOverlayOpen(promptPicker.isOpen);
    const [expressionSheetHeight, setExpressionSheetHeight] = React.useState(0);
    const reportExpressionSheetHeight = React.useContext(ReportComposerBottomSheetHeightContext) ?? setExpressionSheetHeight;
    const openPromptPicker = React.useMemo(() => Object.assign(() => {
        flushComposerInput();
        return promptPicker.open();
    }, { read: () => promptPicker.actionPortRef.current }), [flushComposerInput, promptPicker.open, promptPicker.actionPortRef]);
    React.useEffect(() => {
        props.onPromptPickerOpenRequestChange?.(openPromptPicker);
        return () => props.onPromptPickerOpenRequestChange?.(null);
    }, [props.onPromptPickerOpenRequestChange, openPromptPicker]);
    // A Unicode expression is text: it goes in at the caret like typed text.
    const insertExpressionText = React.useCallback((insertedText: string) => {
        const next = insertTextAtSelection({
            text: inputStateRef.current.text,
            selection: inputStateRef.current.selection,
            insertedText,
        });
        inputRef.current?.setTextAndSelection(next.text, next.selection);
    }, []);
    const openPromptPickerFromSlash = React.useCallback(() => {
        flushComposerInput();
        promptPicker.open(activeWordState
            ? { start: activeWordState.offset, end: activeWordState.endOffset }
            : undefined);
    }, [activeWordState, flushComposerInput, promptPicker.open]);
    const dictation = useSessionAuthoringComposerDictation({
        composerRef,
        enabled: voiceEnabled && props.submitDictation !== false,
        presented: surfacePresented,
        editable: dictationEditable,
        transcriptionSessionId: props.sessionId ?? null,
        inputRef,
        stateRef: inputStateRef,
    });
    const handleDictationPress = dictation.onPress;

    /*
     * §2.3 — dictation and conversational Voice stop competing by **placement**.
     *
     * A composer that owns a session mounts both halves itself: the planet in the
     * trailing slot, a peer of Send, and the dictation microphone in the field's
     * top-right corner. Moving dictation to the field is exactly what takes it off
     * the submit button, so the two decisions are one — they are derived here
     * together rather than left to each host to get half right.
     *
     * The three props stay the seam. A host that supplies its own accessory keeps
     * it, and keeps the submit-button microphone with it; this is the default, not
     * a takeover.
     */
    /*
     * The two halves are gated on different facts, and conflating them is what left the New
     * Session composer with no Voice affordance at all (§2.5).
     *
     * Dictation transcribes into *this* exact Composer through the shared authoring seam. A live
     * Session keeps its released Session address; origin-neutral authoring callers provide their
     * own Composer reference and never fabricate a Session. Conversational Voice remains separately
     * Session-targeted by `VoiceComposerPlanetMount` below.
     */
    const mountsVoiceComposerPlanet = voiceEnabled && props.voiceAffordance !== 'dictation';
    const ownsFieldDictation = Boolean(voiceEnabled && composerRef)
        && props.fieldAccessory == null
        && props.submitDictation !== false;
    const dictationPressHandler = voiceEnabled && composerRef && props.submitDictation !== false && !ownsFieldDictation
        ? handleDictationPress
        : undefined;
    const dictationStatus = voiceEnabled ? dictation.status : 'idle';
    const dictationActive = dictationStatus !== 'idle';
    // Only the button that *owns* dictation may have its enablement driven by it.
    const submitDictationActive = dictationActive && Boolean(dictationPressHandler);
    // The composer card: the menus' compact anchor and where Voice setup unfolds above (lab T1).
    const composerCardRef = React.useRef<View>(null);
    const voiceComposerTarget = React.useMemo<VoiceAttemptIdleTarget>(() => (
        props.sessionId === undefined
            ? VOICE_ATTEMPT_IDLE_TARGET_GLOBAL
            : { kind: 'session', sessionAddress: props.sessionAddress ?? null }
    ), [props.sessionAddress, props.sessionId]);
    const voiceComposerPlanet = React.useMemo(
        () => <VoiceComposerPlanetMount
            target={voiceComposerTarget}
            isPresented={surfacePresented}
            setupAnchorRef={composerCardRef}
        />,
        [surfacePresented, voiceComposerTarget],
    );
    const availableFieldAccessory = props.fieldAccessory
        ?? (ownsFieldDictation
            ? <AgentInputDictationButton
                disabled={!dictationEditable || !dictation.available}
                status={dictationStatus}
                onCancel={() => { void dictation.onDiscard(); }}
                onPress={handleDictationPress}
                onFocus={() => { void dictation.onFocus(); }}
            />
            : null);

    React.useEffect(() => {
        historyAppliedInputStateRef.current = null;
        // A different session/scope is a fresh open, so its persisted selection is
        // eligible again.
        composerEditedSinceOpenRef.current = false;
    }, [props.sessionId, historyScope]);

    // Runs in the text leaf's commit (see AgentInputTextSync), so an ordinary key never renders this component.
    const applyControlledText = (value: string) => {
        if (value === lastControlledValueRef.current) return;
        lastControlledValueRef.current = value;

        const current = inputStateRef.current;
        if (current.text === value) return;

        const wasSelectionAtCurrentEnd = current.selection.start === current.text.length
            && current.selection.end === current.text.length;
        const nextSelection = wasSelectionAtCurrentEnd
            ? { start: value.length, end: value.length }
            : {
                start: Math.min(current.selection.start, value.length),
                end: Math.min(current.selection.end, value.length),
            };
        const nextState = {
            text: value,
            selection: nextSelection,
        };
        // An authored controlled snapshot already has ranges for the new text.
        // Otherwise retain the existing reconciliation for stale controlled
        // ranges, including external text-only changes.
        if (props.structuredInputMentions === undefined
            || !props.structuredInputMentions.every((mention) => structuredInputMentionSurvivesText(value, mention))) {
            updateStructuredInputMentions((currentMentions) => reconcileStructuredInputMentionsWithText({
                previousText: current.text,
                nextText: value,
                mentions: currentMentions,
            }));
        }
        setHasAutocompleteTextInteraction(false);
        inputStateRef.current = nextState;
        updateActiveWordState(nextState);
        commitLiveTextStatus(resolveLiveInputTextStatus(value));
        updateInputSelectionState(nextSelection);
    };
    const syncControlledText = (value: string) => {
        applyControlledText(value);
        if (value.length === 0) {
            updateStructuredInputMentions([]);
        }
    };
    const syncControlledTextRef = React.useRef(syncControlledText);
    syncControlledTextRef.current = syncControlledText;
    const onControlledText = React.useCallback((value: string) => syncControlledTextRef.current(value), []);

    React.useEffect(() => {
        updateActiveWordState(inputStateRef.current);
    }, [updateActiveWordState]);

    React.useEffect(() => {
        const nextScopeKey = props.sessionId ?? null;
        if (inputScopeKeyRef.current === nextScopeKey) return;
        inputScopeKeyRef.current = nextScopeKey;

        const liveInputText = inputRef.current?.getText?.();
        const value = readText();
        if (liveInputText === undefined || liveInputText === value) return;

        const nextSelection = { start: value.length, end: value.length };
        const nextState = { text: value, selection: nextSelection };
        historyAppliedInputStateRef.current = { state: nextState };
        if (props.structuredInputMentions === undefined
            || !props.structuredInputMentions.every((mention) => structuredInputMentionSurvivesText(value, mention))) {
            updateStructuredInputMentions((currentMentions) => reconcileStructuredInputMentionsWithText({
                previousText: liveInputText,
                nextText: value,
                mentions: currentMentions,
            }));
        }
        inputStateRef.current = nextState;
        updateActiveWordState(nextState);
        const nextStatus = resolveLiveInputTextStatus(value);
        commitLiveTextStatus(nextStatus);
        updateInputSelectionState(nextSelection);
        inputRef.current?.setTextAndSelection(value, nextSelection);
        historyAppliedInputStateRef.current = null;
    }, [props.sessionId, readText, props.structuredInputMentions, commitLiveTextStatus, updateActiveWordState, updateInputSelectionState, updateStructuredInputMentions]);

    React.useEffect(() => {
        setHasAutocompleteTextInteraction(false);
    }, [props.sessionId]);

    const handleComposerTextChange = React.useCallback((text: string) => {
        // A persisted selection describes the text as it was at OPEN. The moment the user
        // edits, those offsets describe text that no longer exists — and the stored value
        // can be a RANGE, so re-applying it would select a word and let the next keystroke
        // replace it. Void the restore for this composer from here on.
        composerEditedSinceOpenRef.current = true;
        setHasAutocompleteTextInteraction(true);
        props.onChangeText?.(text);
        props.onUserTextEdit?.(text);
    }, [props.onChangeText, props.onUserTextEdit]);

    React.useEffect(() => {
        const selection = props.inputPersistence?.initialSelection;
        const decision = resolveComposerSelectionRestore({
            token: props.inputPersistence?.restoreToken,
            lastConsumedToken: consumedSelectionRestoreTokenRef.current,
            hasEditedSinceOpen: composerEditedSinceOpenRef.current,
            hasSelection: Boolean(selection),
        });
        consumedSelectionRestoreTokenRef.current = decision.consumedToken;
        if (!decision.apply || !selection) return;
        const liveTextLength = inputRef.current?.getText?.().length ?? readText().length;
        recordLargeTextInputDiagnostic({
            phase: 'selection-restore',
            platform: Platform.OS,
            surface: 'agentInput',
            textLength: liveTextLength,
            selection,
            valueLength: readText().length,
        });
        inputRef.current?.setSelection(selection);
    }, [props.inputPersistence?.restoreToken]);

    React.useEffect(() => {
        if (readText().length === 0) {
            updateStructuredInputMentions([]);
        }
    }, [readText, updateStructuredInputMentions]);

    const handleComposerFocus = React.useCallback(() => {
        setHistoryFlicksArmed(false);
        void dictation.onFocus();
        composerKeyboardLayoutForFocus?.setComposerInputFocused?.(true);
        setIsInputFocused(true);
        const focusedActiveWord = findActiveWord(
            inputStateRef.current.text,
            inputStateRef.current.selection,
            props.autocompleteKinds,
            structuredInputMentionsRef.current,
        );
        if (focusedActiveWord) {
            setActiveWordState((currentActiveWord) => (
                areActiveWordsEqual(currentActiveWord, focusedActiveWord) ? currentActiveWord : focusedActiveWord
            ));
            setHasAutocompleteTextInteraction(true);
        }
        messageHistory.warmup();
        props.onComposerFocusChange?.(true);
    }, [composerKeyboardLayoutForFocus, dictation.onFocus, messageHistory, props.autocompleteKinds, props.onComposerFocusChange]);

    const handleComposerBlur = React.useCallback(() => {
        inputRef.current?.flushPendingTextChange?.();
        stopTyping();
        composerKeyboardLayoutForFocus?.setComposerInputFocused?.(false);
        setIsInputFocused(false);
        setCaretInsertAt(null);
        props.onComposerFocusChange?.(false);
    }, [composerKeyboardLayoutForFocus, props.onComposerFocusChange, stopTyping]);

    const applyHistoryInputText = React.useCallback((next: string) => {
        const nextState = { text: next, selection: { start: next.length, end: next.length } };
        const setTextAndSelection = inputRef.current?.setTextAndSelection;
        if (setTextAndSelection) {
            const pendingHistoryApply: ProgrammaticHistoryInputState = {
                state: nextState,
            };
            historyAppliedInputStateRef.current = pendingHistoryApply;
            setTextAndSelection(next, nextState.selection);
        } else {
            props.onChangeText?.(next);
        }
    }, [props.onChangeText]);

    React.useEffect(() => {
        if (Platform.OS !== 'ios' || !enterToSendEnabled || !isInputFocused || props.disabled) {
            return;
        }

        const subscription = subscribeToIosHardwareShiftEnter(() => {
            const nextState = insertTextAtSelection({
                text: inputStateRef.current.text,
                selection: inputStateRef.current.selection,
                insertedText: '\n',
            });

            inputRef.current?.setTextAndSelection(nextState.text, nextState.selection);
        });

        return () => {
            subscription?.remove();
        };
    }, [enterToSendEnabled, isInputFocused, props.disabled]);

    const typedActiveWord = activeWordState?.activeWord ?? null;
    // A typed word leads; otherwise Insert's caret list reads as a bare '@'.
    const activeWord = typedActiveWord ?? (caretInsertAt !== null ? '@' : null);
    const activeSuggestionQuery = isInputFocused && (hasAutocompleteTextInteraction || caretInsertAt !== null) && !props.disabled ? activeWord : null;
    const autocompleteSuggestions = resolveActiveSuggestionsHandler(props.autocompleteSuggestions, activeSuggestionQuery);
    // Selection follows candidate identity, not an index (INV-6) — the hook owns that.
    const resolveSuggestions = React.useCallback<ActiveSuggestionsHandler>(async (query, signal, publish) => {
        if (query !== '@' || !composerDropScope || props.referenceRecents === 'none') return autocompleteSuggestions(query, signal, publish);
        const rows = readRegisteredStorageState()?.sessionListRowsByServerId?.[composerDropScope.serverId];
        const sessions = props.autocompleteKinds.includes('session')
            ? readComposerSessionSuggestionItems({ serverId: composerDropScope.serverId, currentSessionId: props.sessionId ?? null }, readSessionRecordingVisibility())
                .slice().sort((left, right) => readSessionListMeaningfulActivityAt(rows?.[right.id]) - readSessionListMeaningfulActivityAt(rows?.[left.id]))
            : [];
        const recent = buildComposerRecentReferenceSuggestions({
            inserted: readRecentComposerReferenceInsertions(composerDropScope, props.composerFileScope),
            files: props.autocompleteKinds.includes('file') ? readQuickOpenRecentFiles(props.composerFileScope ?? null).map(file => file.fullPath) : [],
            sessions, kinds: props.autocompleteKinds, group: t('newSession.machinePicker.recentTitle'), sessionKindLabel: t('composerReferences.kindSession'),
            attachmentIds: props.attachmentRowItems?.flatMap(item => item.attachmentId && item.status !== 'error'
                && item.availability !== 'unavailable' && item.availability !== 'invalid' ? [item.attachmentId] : []),
            skillSelectionEffect: reference => async () => {
                const query = `$${reference.label}`;
                const current = await resolveActiveSuggestionsHandler(props.autocompleteSuggestions, query)(query, new AbortController().signal, () => {});
                const candidate = current.find(item => {
                    const mention = createStructuredInputMentionFromSuggestion({ suggestion: item, start: 0 });
                    return mention && composerReferencesFromStructuredMentions({ text: item.text, mentions: [mention] })[0]?.ref === reference.ref;
                });
                return applyRecentComposerSkillSelection(candidate, t('capabilities.control.changeFailed'));
            },
        });
        if (recent.length === 0) return autocompleteSuggestions(query, signal, publish);
        // Lab P1: Recent leads, and every kind keeps its own section below it (so a kind tab is never
        // empty on a bare trigger). A row already in Recent is not repeated.
        const recentIdentities = new Set(recent.map(getAutocompleteSuggestionIdentity));
        const withRecent = (rows: readonly AutocompleteSuggestion[]) => [...recent, ...rows.filter(row => !recentIdentities.has(getAutocompleteSuggestionIdentity(row)))];
        publish(recent);
        return withRecent(await autocompleteSuggestions(query, signal, (rows, status) => publish(withRecent(rows), status)));
    }, [composerDropScope, props.autocompleteKinds, props.autocompleteSuggestions, autocompleteSuggestions, props.composerFileScope, props.sessionId, props.attachmentRowItems, props.referenceRecents]);
    // Folder/attachment refreshes only affect bare-@ recents, not an in-flight native catalog query.
    const activeSuggestionsHandler = activeSuggestionQuery === '@' ? resolveSuggestions : autocompleteSuggestions;
    const [suggestions, selected, moveUp, moveDown, selectionPending, suggestionsSettledEmpty, selectionForKind] = useActiveSuggestions(activeSuggestionQuery, activeSuggestionsHandler, { wrapAround: true });
    // Lab P1–P3: a reference trigger (@, $) gets the reference picker — kind tabs, a held frame and its
    // own empty state. Commands keep the plain list.
    const activeTrigger = activeWord?.charAt(0) ?? null;
    const referencePickerTrigger = activeTrigger === '@' || activeTrigger === '$' ? activeTrigger : null;
    const referencePickerKinds = React.useMemo(
        () => referencePickerTrigger === null ? undefined : resolveComposerSuggestionKindIdsForTrigger(props.autocompleteKinds, referencePickerTrigger),
        [props.autocompleteKinds, referencePickerTrigger],
    );
    // A contributed Action can remain externally effectful while its selection
    // awaits canonical dispatch or form preparation. This stays local to the
    // incumbent picker selection owner and follows the same input snapshot currentness.
    const pendingContributedActionSelectionInputRef = React.useRef<TextInputState | null>(null);

    // Several references inserted together (two pictures pasted, three files dropped) are planned one
    // after another on one local snapshot and written to the editor once. Writing each in turn let the
    // editor report its references before the first new chip reached it, which dropped that chip's
    // binding and left its token as raw text.
    const writeComposerReferenceEdit = useEventCallback((text: string, selection: TextInputState['selection'],
        mentions: readonly ComposerStructuredInputMention[], history?: ComposerEditorHistoryEffect) => {
        const bindings = new Map(mentions.map(mention => [mention.start, mention]));
        const current = new Map(buildEditorReferences(inputStateRef.current.text, structuredInputMentionsRef.current)
            .map(reference => [reference.ref, reference]));
        const references = composerReferencesFromStructuredMentions({ text, mentions }).map(reference => {
            const previous = current.get(reference.ref);
            return { ...previous, ...reference, label: previous?.label ?? resolveComposerReferenceChipLabel(reference), binding: bindings.get(reference.start) };
        });
        applyingReferenceEdit.current = true;
        try {
            inputRef.current?.setTextAndSelection(text, selection, references, history);
        } finally {
            applyingReferenceEdit.current = false;
        }
        updateStructuredInputMentions(mentions);
    });
    const insertReferencesInInput = React.useCallback((insertions: ReadonlyArray<Readonly<{ reference: ComposerReferenceInsertion;
        template?: ComposerStructuredInputMention; suggestion?: AutocompleteSuggestion }>>,
        firstAt: Parameters<typeof planComposerReferenceInsertion>[0]['at'], history?: ComposerEditorHistoryEffect): number | null => {
        let text = inputStateRef.current.text;
        let selection = inputStateRef.current.selection;
        let mentions = structuredInputMentionsRef.current;
        const insertedRefs: string[] = [];
        let at = firstAt;
        let cursor: number | null = null;
        for (const { reference, template } of insertions) {
            const operations = planComposerReferenceInsertion({ snapshot: { text, selection,
                references: composerReferencesFromStructuredMentions({ text, mentions }) }, reference, at });
            const edit = operations[0];
            const added = operations[1];
            if (!edit || !added || added.kind !== 'reference.insert' || (edit.kind !== 'text.insert' && edit.kind !== 'text.replaceRange')) continue;
            const range = edit.kind === 'text.insert' ? { start: edit.position.offset, end: edit.position.offset } : edit.range;
            const mention = template ? { ...template, tokenText: added.reference.token, start: added.reference.start, end: added.reference.end }
                : composerStructuredMentionsFromReferences({ references: [added.reference], existing: [] })[0];
            if (!mention) continue;
            const shift = edit.text.length - (range.end - range.start);
            text = text.slice(0, range.start) + edit.text + text.slice(range.end);
            mentions = [
                ...mentions.filter(item => item.end <= range.start || item.start >= range.end)
                    .map(item => item.start >= range.end ? { ...item, start: item.start + shift, end: item.end + shift } : item),
                mention,
            ].sort((left, right) => left.start - right.start);
            cursor = range.start + edit.text.length;
            selection = { start: cursor, end: cursor };
            at = { kind: 'offset', offset: cursor };
            insertedRefs.push(reference.ref);
        }
        if (cursor === null) return null;
        writeComposerReferenceEdit(text, selection, mentions, history);
        if (composerDropScope) recordComposerReferencePublication({ scope: composerDropScope, insertedRefs,
            next: { text, references: composerReferencesFromStructuredMentions({ text, mentions }) }, workspace: props.composerFileScope,
            suggestions: new Map(insertions.flatMap(item => item.suggestion ? [[item.reference.ref, item.suggestion] as const] : [])) });
        return cursor;
    }, [composerDropScope, props.composerFileScope, writeComposerReferenceEdit]);
    const insertReferenceInInput = React.useCallback((reference: ComposerReferenceInsertion,
        at: Parameters<typeof planComposerReferenceInsertion>[0]['at'],
        template?: ComposerStructuredInputMention, suggestion?: AutocompleteSuggestion): number | null => (
        insertReferencesInInput([{ reference, ...(template ? { template } : {}), ...(suggestion ? { suggestion } : {}) }], at)
    ), [insertReferencesInInput]);

    const mentionAddedUploads = React.useCallback((drafts: readonly AttachmentDraft[] | void,
        at: Parameters<typeof planComposerReferenceInsertion>[0]['at'], history?: ComposerEditorHistoryEffect) => {
        if (!drafts || drafts.length === 0) return null;
        return insertReferencesInInput(drafts.map(draft => ({ reference: {
            label: (draft.source.kind === 'web' || draft.source.kind === 'memory') && draft.source.pastedTextNumber !== undefined
                ? t('composerReferences.pastedText', { number: draft.source.pastedTextNumber })
                : draft.source.kind === 'web' ? draft.source.file.name : draft.source.name,
            kind: INLINE_REFERENCE_ATTACHMENT_SCHEME_V1,
            ref: buildMentionRefV1(INLINE_REFERENCE_ATTACHMENT_SCHEME_V1, draft.id),
        } })), at, history);
    }, [insertReferencesInInput]);
    const handleFilesPastedToComposer = React.useCallback((files: readonly File[]) => {
        mentionAddedUploads(props.onAttachmentsAdded?.(files), { kind: 'caret' });
    }, [mentionAddedUploads, props.onAttachmentsAdded]);
    const attachmentIntakeScope = JSON.stringify([composerDropScope, composerRef ? composerRefV1Key(composerRef) : mountedComposerId]);
    const currentAttachmentIntakeScope = React.useRef(attachmentIntakeScope);
    currentAttachmentIntakeScope.current = attachmentIntakeScope;
    const [pastedTextNotice, setPastedTextNotice] = React.useState<Readonly<{ scope: string; attachmentId?: string }> | null>(null);
    const [pastedTextEditor, setPastedTextEditor] = React.useState<Readonly<{ scope: string; attachmentId: string; origin: FocusReturnRef }> | null>(null);
    const openPastedTextEditor = useEventCallback((attachmentId: string, origin: FocusReturnRef) => {
        if (dictationEditable && surfacePresented) setPastedTextEditor({ scope: attachmentIntakeScope, attachmentId, origin });
    });
    const onPasteText = useEventCallback((text: string, range: TextInputState['selection']) => {
        if (!text) {
            setPastedTextNotice({ scope: attachmentIntakeScope });
            return true;
        }
        if (pastedTextNotice?.scope === attachmentIntakeScope && !pastedTextNotice.attachmentId) setPastedTextNotice(null);
        if (!props.onAttachmentsAdded || !dictationEditable || !surfacePresented) return false;
        // The composer switches presentation once a paste alone is thousands of characters.
        // Smaller inputs stay inline. Existing file admission still owns any upload limit.
        const thresholdBytes = 32 * 1024;
        if (text.length * 3 < thresholdBytes) return false;
        const bytes = new TextEncoder().encode(text);
        if (bytes.byteLength < thresholdBytes) return false;
        const number = 1 + (props.attachmentRowItems ?? []).reduce((max, item) => Math.max(max, item.pastedText?.number ?? 0), 0);
        const source = createPastedTextSource(`Pasted text #${number}.txt`, text, bytes);
        let history: ComposerEditorHistoryEffect | undefined;
        const drafts = props.onAttachmentsAdded(source.kind === 'web' ? [source.file] : [], {
            sources: source.kind === 'memory' ? [source] : undefined,
            pastedText: { number, bindHistory: apply => { history = apply; } },
        });
        const draft = drafts?.[0];
        if (!draft || !history || !inputRef.current || mentionAddedUploads(drafts, { kind: 'paste', range }, history) === null) return false;
        setPastedTextNotice({ scope: attachmentIntakeScope, attachmentId: draft.id });
        return true;
    });
    const handleNativeAttachmentsDropped = React.useCallback((drop: import('@/components/ui/forms/nativeComposerInput').NativeComposerAttachmentDrop) => {
        if (currentAttachmentIntakeScope.current !== attachmentIntakeScope || !dictationEditable || !surfacePresented) return;
        if (drop.error) {
            Modal.alert(t('files.transfers.uploadFailed'));
            return;
        }
        mentionAddedUploads(props.onAttachmentsAdded?.([], { sources: drop.sources }), { kind: 'offset', offset: drop.offset });
    }, [attachmentIntakeScope, dictationEditable, mentionAddedUploads, props.onAttachmentsAdded, surfacePresented]);
    const handleFilesDroppedToComposer = React.useCallback(async (event: WebFileDragEvent, mention = true) => {
        const onAttachmentsAdded = props.onAttachmentsAdded;
        const input = inputRef.current;
        if (!onAttachmentsAdded || !event.dataTransfer) return;
        // Claim browser handles before awaiting directory traversal or point measurement.
        const files = extractWebAttachmentFilesFromDataTransfer(event.dataTransfer);
        const directories: string[] = [];
        const entries = readWebDroppedEntries(event.dataTransfer as DataTransfer, { onDirectory: path => directories.push(path) });
        const x = event.clientX ?? event.nativeEvent?.clientX;
        const y = event.clientY ?? event.nativeEvent?.clientY;
        const offset = mention && typeof x === 'number' && typeof y === 'number'
            ? input?.offsetAtPoint({ x, y }) : null;
        const [dropped, point] = await Promise.all([entries, offset]);
        if (inputRef.current !== input || currentAttachmentIntakeScope.current !== attachmentIntakeScope) return;
        const sources = groupWebDroppedEntries(dropped, directories);
        const added = sources.some(source => source.kind === 'folder')
            ? onAttachmentsAdded([], { sources })
            : files.length > 0 ? onAttachmentsAdded(files)
                : dropped.length > 0 ? onAttachmentsAdded(dropped.map(entry => entry.file)) : undefined;
        if (mention) mentionAddedUploads(added, typeof point === 'number' ? { kind: 'offset', offset: point } : { kind: 'caret' });
    }, [attachmentIntakeScope, mentionAddedUploads, props.onAttachmentsAdded]);
    const composerDropZoneHandlers = useWebFileDropZone({
        enabled: Platform.OS === 'web' && dictationEditable && !controlsOnly && surfacePresented && typeof props.onAttachmentsAdded === 'function',
        onFilesDropped: handleFilesDroppedToComposer,
        onFileDragActiveChange: typeof props.onAttachmentsAdded === 'function' ? setFileDragActive : undefined,
    });
    const trayDropZoneHandlers = useWebFileDropZone({
        enabled: Platform.OS === 'web' && dictationEditable && !controlsOnly && surfacePresented && typeof props.onAttachmentsAdded === 'function',
        present: typeof props.onAttachmentsAdded === 'function',
        onFilesDropped: event => handleFilesDroppedToComposer(event, false),
    });

    // Handle suggestion selection
    const handleSuggestionSelect = React.useCallback((index: number) => {
        if (!suggestions[index] || !inputRef.current) return;

        const suggestion = suggestions[index];
        const currentInputState = inputStateRef.current;
        const isSelectionCurrent = () => inputStateRef.current === currentInputState;
        const isContributedActionSelection =
            suggestion.pluginContributedAction !== undefined
            && props.onContributedActionSuggestionSelect !== undefined;
        if (
            isContributedActionSelection
            && pendingContributedActionSelectionInputRef.current === currentInputState
        ) return;
        if (isContributedActionSelection) {
            pendingContributedActionSelectionInputRef.current = currentInputState;
        }
        const activeWordForSelection = findActiveWord(currentInputState.text, currentInputState.selection, props.autocompleteKinds, structuredInputMentionsRef.current);
        const applyResolvedSelection = (result: Readonly<{ text: string; cursorPosition: number }>) => {
            inputRef.current?.setTextAndSelection(result.text, {
                start: result.cursorPosition,
                end: result.cursorPosition,
            });
        };

        const applyDefaultSelection = () => {
            const candidateMention = createStructuredInputMentionFromSuggestion({ suggestion, start: 0 });
            const reference = candidateMention ? composerReferencesFromStructuredMentions({ text: suggestion.text, mentions: [candidateMention] })[0] : undefined;
            if (reference && candidateMention) {
                const insertionReference = { kind: reference.kind, ref: reference.ref, label: reference.label ?? suggestion.label ?? suggestion.text, payload: reference };
                insertReferenceInInput(insertionReference, activeWordForSelection
                    ? { kind: 'activeWord', range: { start: activeWordForSelection.offset, end: activeWordForSelection.endOffset } }
                    : { kind: 'caret' }, candidateMention, suggestion);
                return;
            }
            const result = applySuggestion(
                currentInputState.text,
                currentInputState.selection,
                suggestion.text,
                props.autocompleteKinds,
                true,
            );
            applyResolvedSelection(result);

            const insertionStart = activeWordForSelection?.offset ?? currentInputState.selection.start;
            const mention = createStructuredInputMentionFromSuggestion({ suggestion, start: insertionStart });
            if (mention) {
                updateStructuredInputMentions((current) => [
                    ...current.filter((existing) => existing.start !== mention.start || existing.end !== mention.end),
                    mention,
                ]);
            }
        };

        // A kind whose selection is not "replace the token with a string" owns that
        // rewrite itself (D-20). This used to be a host prop implemented identically
        // in SessionView and useNewSessionScreenModel.
        const applySelection = resolveComposerSuggestionKind(suggestion.kind).applySelection;
        if (applySelection) {
            void applySelection({
                suggestion,
                inputText: currentInputState.text,
                selection: currentInputState.selection,
                activeWord: activeWordForSelection ?? null,
                onContributedActionSuggestionSelect: props.onContributedActionSuggestionSelect,
                onExpressionAttachment: props.onExpressionAttachment,
            }).then((result) => {
                if (!inputRef.current || !isSelectionCurrent()) return;
                if (result.handled) {
                    applyResolvedSelection(result);
                } else if (!result.preserveInput) {
                    applyDefaultSelection();
                }
            }).catch((error: unknown) => {
                Modal.alert(t('common.error'), error instanceof Error ? error.message : t('errors.failedToSendMessage'));
            }).finally(() => {
                if (
                    isContributedActionSelection
                    && pendingContributedActionSelectionInputRef.current === currentInputState
                ) {
                    pendingContributedActionSelectionInputRef.current = null;
                }
                hapticsLight();
            });
            return;
        }

        applyDefaultSelection();
        hapticsLight();
    }, [
        props.autocompleteKinds,
        composerDropScope,
        props.composerFileScope,
        props.onContributedActionSuggestionSelect,
        suggestions,
        insertReferenceInInput,
        updateStructuredInputMentions,
    ]);

    // Action menu popover state
    const composerAnchorRef = React.useRef<View>(null);
    const composerBlockRef = React.useRef<View>(null);
    const handleComposerBlockLayout = React.useCallback((event: LayoutChangeEvent) => {
        updateNullableLayoutHeight(setComposerBlockHeightPx, event.nativeEvent.layout.height);
    }, []);

    const {
        commandMenuOpen,
        items: commandMenuItems,
        selectedIndex: commandMenuSelectedIndex,
        query: commandMenuQuery,
        onSelectFromMenu: commandMenuOnSelect,
        onSelectIndexFromMenu: commandMenuOnSelectIndex,
        onCloseMenu: closeTypedCommandMenu,
        moveUp: commandMenuMoveUp,
        moveDown: commandMenuMoveDown,
        kindTab: referencePickerKindTab,
        setKindTab: setReferencePickerKindTab,
        cycleKindTab: cycleReferencePickerKindTab,
        showsEmptyState: referencePickerShowsEmptyState,
        selectable: commandMenuSelectable,
    } = useAgentInputCommandMenu({
        suggestions,
        selected,
        selectionPending,
        selectionForKind,
        activeWord,
        // Insert's list has no typed word: its trigger is the empty range at the caret it opened at.
        activeWordRange: activeWordState
            ? { start: activeWordState.offset, end: activeWordState.endOffset }
            : caretInsertAt !== null ? { start: caretInsertAt, end: caretInsertAt } : null,
        inputTextLength: activeWordState || caretInsertAt !== null ? liveTextStatusRef.current.length : 0,
        moveUp,
        moveDown,
        handleSuggestionSelect,
        onOpenPromptPicker: promptLibraryAvailable && dictationEditable && !controlsOnly ? openPromptPickerFromSlash : undefined,
        settledEmpty: suggestionsSettledEmpty,
        // Only a focused composer that is querying holds the picker frame; a blurred draft shows no empty picker.
        emptyStateWhenResolved: referencePickerTrigger !== null && activeSuggestionQuery !== null,
        kindTabs: referencePickerKinds,
    });
    // Closing the list also ends Insert's caret list, which has no typed word for the menu to dismiss.
    const commandMenuOnClose = useEventCallback(() => {
        setCaretInsertAt(null);
        closeTypedCommandMenu();
    });
    // Lab P1: the reference picker keeps one height as results narrow and says how it is driven, on a
    // hardware keyboard, in its footer.
    const referencePickerHasTabs = cycleReferencePickerKindTab !== undefined;
    const referencePickerFooter = React.useMemo(() => (
        referencePickerTrigger !== null ? (
            <SelectionListFooter hardwareKeyboardAvailable={hardwareKeyboard} hints={[
                { id: 'move', label: '↑↓', description: t('commandPalette.hints.move') },
                { id: 'mention', label: '↵', description: t('composerReferences.hintMention') },
                ...(referencePickerHasTabs ? [{ id: 'kind', label: '⇥', description: t('composerReferences.hintNextKind') }] : []),
                { id: 'close', label: 'esc', description: t('commandPalette.hints.close') },
            ]} />
        ) : null
    ), [referencePickerTrigger, referencePickerHasTabs, hardwareKeyboard]);
    // The kinds a trigger can mention, as tabs over the list (lab P1/P2); ⇥ cycles them.
    const referencePickerHeader = React.useMemo(() => (
        referencePickerHasTabs && referencePickerKinds ? (
            <View style={styles.referencePickerTabs}>
                <SegmentedTabBar
                    presentation="plain"
                    compact
                    segmentSizing="content"
                    overflow={{ label: t('common.more') }}
                    accessibilityLabel={t('agentInput.suggestionGroups.references')}
                    testIDPrefix="agent-input-reference-kind"
                    tabs={[
                        { id: 'all', label: t('composerReferences.tabAll') },
                        ...referencePickerKinds.map((kind) => {
                            const { sectionTitleKey } = resolveComposerSuggestionKind(kind);
                            return { id: kind, label: t(sectionTitleKey) };
                        }),
                    ]}
                    activeTabId={referencePickerKindTab ?? 'all'}
                    onSelectTab={(id) => setReferencePickerKindTab(id === 'all' ? null : id as ComposerSuggestionKindId)}
                />
            </View>
        ) : null
    ), [referencePickerHasTabs, referencePickerKinds, referencePickerKindTab, setReferencePickerKindTab]);
    // Lab P3: the frame stays and says what was searched; Enter is left to the composer meanwhile.
    const referencePickerSearchText = commandMenuQuery.slice(1).replace(/^"|"$/g, '');
    const referencePickerEmptyState = referencePickerShowsEmptyState ? (
        <EmptyState
            layout="centered"
            size="pane"
            iconName="magnifying-glass"
            title={referencePickerSearchText.length > 0
                ? t('composerReferences.noMatches', { query: referencePickerSearchText })
                : t('composerReferences.nothingToMention')}
            subtitle={t('composerReferences.noMatchesDetail')}
            testID={`${AGENT_INPUT_COMMAND_MENU_TEST_ID}:empty`}
        />
    ) : referencePickerTrigger !== null ? <SurfaceStateCard kind="loading" size="line" title={t('common.loading')} /> : null;
    const commandMenuComboboxAccessibility = React.useMemo(
        () => resolveCommandMenuComboboxAccessibility({
            testID: AGENT_INPUT_COMMAND_MENU_TEST_ID,
            items: commandMenuItems,
            selectedIndex: commandMenuSelectedIndex,
        }),
        [commandMenuItems, commandMenuSelectedIndex],
    );
    const composerInputComboboxProps = props.autocompleteKinds.length === 0
        ? {}
        : {
            accessibilityRole: 'combobox' as const,
            accessibilityState: commandMenuOpen
                ? AGENT_INPUT_COMBOBOX_EXPANDED_STATE
                : AGENT_INPUT_COMBOBOX_COLLAPSED_STATE,
            'aria-haspopup': 'listbox' as const,
            'aria-autocomplete': 'list' as const,
            'aria-controls': commandMenuComboboxAccessibility.listboxId,
            ...(commandMenuOpen && commandMenuComboboxAccessibility.activeDescendantId !== undefined
                ? { 'aria-activedescendant': commandMenuComboboxAccessibility.activeDescendantId }
                : {}),
        };

    const { handleKey: handleCommandMenuKey } = useCommandMenuKeyboard({
        open: commandMenuOpen,
        onMoveUp: commandMenuMoveUp,
        onMoveDown: commandMenuMoveDown,
        onSelect: commandMenuOnSelect,
        onClose: commandMenuOnClose,
        onTab: cycleReferencePickerKindTab,
        selectable: commandMenuSelectable,
    });

    const caretRect = useTextInputCaretRect({
        inputRef,
        selection: activeWord !== null ? inputStateRef.current.selection : inputSelection,
        enabled: isInputFocused && !props.disabled && activeWord !== null,
    });
    // On a compact layout the menu takes the composer card's width and left edge instead of the caret's.
    const compactCommandMenu = isMobileLayoutWidth(screenWidth);
    const commandMenuAnchor: CommandMenuAnchor = React.useMemo(
        () => resolveAgentInputCommandMenuAnchor(caretRect, composerAnchorRef, compactCommandMenu ? composerCardRef : null),
        [caretRect, composerAnchorRef, compactCommandMenu],
    );

    const permissionRequestsFades = useScrollEdgeFades({
        enabledEdges: { top: true, bottom: true },
        overflowThreshold: 2,
        edgeThreshold: 2,
    });
    // A phone viewer docked or expanded in Chat holds its frame above the composer: the attention band
    // takes its share of what is left, so it never covers the dock nor squeezes Expanded below it.
    const viewerComposerReserve = useSessionViewerComposerReserve();
    // A pending decision may take up to half of the room at every width: the request is what the person decides on,
    // and the transcript keeps the other half. Longer facts scroll.
    // Cards take only what their facts need, so a short request stays short.
    const permissionRequestsMaxHeightPx = React.useMemo(() => {
        const available = Math.max(1, (props.maxPanelHeight ?? screenHeight) - viewerComposerReserve);
        return clampNumber(Math.round(available * 0.5), Math.min(160, available), available);
    }, [props.maxPanelHeight, screenHeight, viewerComposerReserve]);
    // What the rest of the composer (input, actions, status row) leaves of the same budget, measured: the tray may
    // grow into it so a long request's decision stays whole above the input (R144-A). Null until measured.
    const permissionRequestsMaxHeightCeilingPx = React.useMemo(() => {
        if (composerBlockHeightPx === null) return null;
        const available = Math.max(1, (props.maxPanelHeight ?? screenHeight) - viewerComposerReserve);
        return Math.max(0, available - (composerBlockHeightPx - composerAttentionHeightPx));
    }, [composerAttentionHeightPx, composerBlockHeightPx, props.maxPanelHeight, screenHeight, viewerComposerReserve]);
    const composerAttentionRequestsNode = React.useMemo(() => {
        if (!attentionRequestSessionId || !hasComposerAttentionRequests) return null;
        const sharedProps: Omit<AgentInputPermissionRequestsProps, 'permissionLocationsById'> = {
            sessionId: attentionRequestSessionId,
            permissionRequests: composerPermissionRequests,
            questionRequests: props.questionRequests,
            approvalRequests: composerApprovalRequests,
            confidentialSendInProgress,
            onConfidentialSend,
            metadata: props.metadata || props.permissionRequestMetadata || null,
            canApprovePermissions,
            disabledReason: props.permissionDisabledReason,
            maxHeightPx: permissionRequestsMaxHeightPx,
            maxHeightCeilingPx: permissionRequestsMaxHeightCeilingPx,
            onContentSizeChange: (_w, h) => {
                permissionRequestsFades.onContentSizeChange?.(_w, h);
            },
            onLayout: (e) => {
                permissionRequestsFades.onViewportLayout?.(e);
            },
            onScroll: (e) => {
                permissionRequestsFades.onScroll?.(e);
            },
            fadeVisibility: permissionRequestsFades.visibility,
        };
        return <AgentInputAttentionRequestsWithLocations {...sharedProps} />;
    }, [
        canApprovePermissions,
        composerApprovalRequests,
        composerPermissionRequests,
        confidentialSendInProgress,
        onConfidentialSend,
        hasComposerAttentionRequests,
        permissionRequestsFades,
        permissionRequestsMaxHeightCeilingPx,
        permissionRequestsMaxHeightPx,
        props.metadata,
        props.permissionRequestMetadata,
        props.permissionDisabledReason,
        props.questionRequests,
        attentionRequestSessionId,
    ]);
    const fixedComposerAttentionRequestsNode = composerAttentionRequestsNode ? (
        <View
            testID="agentInput.permissionRequests.fixed"
            style={embeddedPanel ? null : isMobileLayoutWidth(screenWidth) ? styles.attentionCapPhone : styles.attentionCap}
            onLayout={(event) => {
                updateLayoutHeight(setComposerAttentionHeightPx, event.nativeEvent.layout.height);
            }}
        >
            {composerAttentionRequestsNode}
        </View>
    ) : null;

    const submitCustomModel = React.useCallback((value: string) => {
        const normalized = value.trim();
        if (!normalized) return;
        props.onModelModeChange?.(normalized);
    }, [props.onModelModeChange]);

    const sessionModeOptionsOverrideProbe = props.acpSessionModeOptionsOverrideProbe ?? null;
    const acpConfigOptionsOverrideProbe = props.acpConfigOptionsOverrideProbe ?? null;

    const handleSelectModelOptionValue = React.useCallback((configId: string, valueId: string) => {
        if (configId === EXTENDED_CONTEXT_MODEL_TOGGLE_OPTION_ID) {
            const modelId = resolveExtendedContextModelIdForToggle({
                model: selectedModelForControls,
                enabled: valueId === 'true',
            });
            if (!modelId) return;
            hapticsLight();
            props.onModelModeChange?.(modelId);
            return;
        }
        hapticsLight();
        props.onAcpConfigOptionChange?.(configId, valueId);
    }, [props.onAcpConfigOptionChange, props.onModelModeChange, selectedModelForControls]);
    const hasSettingsAcpConfigSection = Boolean(acpConfigOptionControls);

    const unifiedEnginePickerProbe = React.useMemo<OptionPickerProbeState | undefined>(() => {
        return mergeOptionPickerProbes([
            props.modelOptionsOverrideProbe ?? null,
            props.agentPickerProbe ?? null,
            sessionModeOptionsOverrideProbe ?? null,
            acpConfigOptionsOverrideProbe ?? null,
        ]);
    }, [
        acpConfigOptionsOverrideProbe,
        props.agentPickerProbe,
        props.modelOptionsOverrideProbe,
        sessionModeOptionsOverrideProbe,
    ]);

    const renderResolvedEngineDetail = React.useCallback((
        surfaceVariant: 'carded' | 'plain' = 'carded',
        onRequestClose?: () => void,
    ) => (
        <AgentInputEngineDetail
            fillAvailableSpace
            modelOptions={modelOptions.map((option) => ({
                value: option.value,
                label: option.label,
                ...(appliedModelPresentation?.optionValue === option.value ? {
                    trailingStatusIcon: (
                        <ReportedModelStatusIcon
                            status={appliedModelPresentation.status}
                        />
                    ),
                    accessibilityLabel: `${option.label}. ${appliedModelPresentation.summary}`,
                } : {}),
                description:
                    option.value === 'default'
                    && shouldShowModelOptionDescriptions
                    && (typeof option.description !== 'string' || option.description.trim().length === 0)
                        ? t('agentInput.model.configureInCli')
                        : option.description,
                ...(option.modelOptions ? { modelOptions: option.modelOptions } : {}),
            }))}
            selectedModelId={effectiveModelPolicy.selectedModelId}
            modelSummary={appliedModelPresentation?.summary
                ? `${appliedModelPresentation.summary} · ${modelApplyTiming}`
                : modelApplyTiming}
            modelNotes={modelNotes}
            modelApplyTiming={modelApplyTiming}
            modelEmptyText={t('agentInput.model.configureInCli')}
            canEnterCustomModel={canEnterCustomModel}
            // Keep a single refresh affordance in the model section, but wire it to refresh all
            // probe surfaces that feed the engine popover (CLI detection, models, modes/config).
            modelProbe={unifiedEnginePickerProbe}
            modelContentOverride={props.modelContentOverride}
            modelRoutingHint={props.modelRoutingHint}
            onSelectModel={(value) => {
                hapticsLight();
                props.onModelModeChange?.(value);
                if (onRequestClose) deferAgentInputPopoverClose(onRequestClose);
            }}
            onSubmitCustomValue={canEnterCustomModel ? submitCustomModel : undefined}
            selectedModelOptionControls={selectedModelOptionControls}
            onSelectModelOptionValue={
                props.onAcpConfigOptionChange || props.onModelModeChange
                    ? handleSelectModelOptionValue
                    : undefined
            }
            configControls={acpConfigOptionControls}
            onSelectConfigValue={
                props.onAcpConfigOptionChange
                    ? (configId, valueId) => {
                        hapticsLight();
                        props.onAcpConfigOptionChange?.(configId, valueId);
                    }
                    : undefined
            }
            surfaceVariant={surfaceVariant}
        />
    ), [
        acpConfigOptionControls,
        canEnterCustomModel,
        effectiveModelPolicy.selectedModelId,
        modelOptions,
        modelNotes,
        modelApplyTiming,
        appliedModelPresentation,
        unifiedEnginePickerProbe,
        shouldShowModelOptionDescriptions,
        props.onAcpConfigOptionChange,
        props.modelContentOverride,
        props.modelRoutingHint,
        props.onModelModeChange,
        handleSelectModelOptionValue,
        submitCustomModel,
        selectedModelOptionControls,
    ]);

    const hasInternalAgentPickerOptions = Boolean(
        !armedComposerTarget
        && props.engineControls !== 'none'
        && props.agentType
        && (props.onModelModeChange || hasSettingsAcpConfigSection),
    );

    const effectiveAgentLabel = React.useMemo(() => {
        // No one Agent is chosen: the chip is named by the host's label ("Mixed").
        if (props.engineUnselected === true && props.engineLabel) return props.engineLabel;
        if (engineChipMarkAgentId === null) return t('status.unknown');
        if (typeof props.agentLabel === 'string' && props.agentLabel.length > 0) {
            return props.agentLabel;
        }
        return props.agentType && isBundledAgentId(props.agentType)
            ? resolveAgentCatalogTitle(props.agentType)
            : '';
    }, [engineChipMarkAgentId, props.agentLabel, props.agentType, props.engineLabel, props.engineUnselected]);

    const currentAgentPickerRow = React.useMemo<AgentInputChipPickerOption | null>(() => (
        props.agentType
            ? {
                id: `engine:${props.agentType}`,
                label: effectiveAgentLabel,
                icon: (
                    props.agentCatalogIdentity
                    && (
                        props.agentType === props.agentCatalogIdentity.entry.agentId
                        || props.agentType === props.agentCatalogIdentity.entry.qualifiedId
                    )
                        ? <AgentCatalogIdentityIcon {...props.agentCatalogIdentity} size={12} />
                        : <AgentGlyphSlotMark agentId={props.agentType} slotPx={12} />
                ),
            }
            : null
    ), [effectiveAgentLabel, props.agentCatalogIdentity, props.agentType]);

    const internalAgentPickerOptions = React.useMemo<ReadonlyArray<AgentInputChipPickerOption>>(() => {
        if (!hasInternalAgentPickerOptions || !props.agentType || !currentAgentPickerRow) return [];
        return [{
            ...currentAgentPickerRow,
            deferRenderDetailContent: true,
            deferredDetailContentCacheKey: `session-engine:${props.agentType}`,
            renderDetailContent: ({ onRequestClose }) => renderResolvedEngineDetail('carded', onRequestClose),
        }];
    }, [
        currentAgentPickerRow,
        hasInternalAgentPickerOptions,
        props.agentType,
        renderResolvedEngineDetail,
    ]);

    const agentPickerOptions = React.useMemo<ReadonlyArray<AgentInputChipPickerOption>>(() => {
        if (props.engineControls === 'none') return [];
        // A caller's list stands even when it is empty: a Machine may allow none of the Agents.
        if (props.agentPickerOptions) return props.agentPickerOptions;
        const composeAgentPickerOptions = props.composeAgentPickerOptions;
        if (!composeAgentPickerOptions) {
            return internalAgentPickerOptions;
        }
        // With nothing of its own to configure, the running Agent is still worth naming —
        // but only once a caller has actually contributed another Agent to choose between.
        // Otherwise a lone, inert row would open a picker that offers no decision.
        const ownsCurrentAgentDetail = internalAgentPickerOptions.length > 0;
        const currentAgentOptions = ownsCurrentAgentDetail
            ? internalAgentPickerOptions
            : (currentAgentPickerRow ? [currentAgentPickerRow] : []);
        const composed = composeAgentPickerOptions(currentAgentOptions);
        if (!ownsCurrentAgentDetail && composed.length <= currentAgentOptions.length) {
            return [];
        }
        return composed;
    }, [
        currentAgentPickerRow,
        internalAgentPickerOptions,
        props.agentPickerOptions,
        props.composeAgentPickerOptions,
        props.engineControls,
    ]);

    const effectiveAgentPickerSelectedOptionId = React.useMemo(() => props.engineUnselected === true ? null
        : resolveAgentInputEngineOptionId({
            options: agentPickerOptions,
            selectedOptionId: props.agentPickerSelectedOptionId,
            agentType: props.agentType,
        }), [agentPickerOptions, props.agentPickerSelectedOptionId, props.agentType, props.engineUnselected]);

    const hasAgentPickerOptions = agentPickerOptions.length > 0;

    const {
        overlayAnchorRef,
        actionMenuAnchorRef,
        agentChipAnchorRef,
        permissionChipAnchorRef,
        machineChipAnchorRef,
        sessionModeChipAnchorRef,
        pathChipAnchorRef,
        resumeChipAnchorRef,
        profileChipAnchorRef,
        envVarsChipAnchorRef,
    } = useAgentInputSelectionAnchors();
    const [showActionMenu, setShowActionMenu] = React.useState(false);
    const onSelectionOverlayDismiss = React.useCallback((id: AgentInputSelectionOverlayId) => {
        if (id === 'machine') props.machinePopover?.onRequestClose?.();
        if (id === 'profile') props.profilePopover?.onRequestClose?.();
    }, [props.machinePopover, props.profilePopover]);
    const onSelectionOverlayOpen = React.useCallback((id: AgentInputSelectionOverlayId) => {
        if (id === 'machine') props.machinePopover?.onRequestOpen?.();
        if (id === 'profile') props.profilePopover?.onRequestOpen?.();
    }, [props.machinePopover, props.profilePopover]);
    const resetStartAvailable = props.resetStartEnabled === true && submitEnabled
        && props.sessionId !== undefined && props.sessionAddress !== undefined
        && !props.armedContinuationTarget;
    // `handleSend` follows the live text; the chip only sends on press, so typing must not rebuild
    // the chip array (and with it every control row and the action menu).
    const sendFromResetStartChip = useEventCallback(handleSend);
    const extraActionChips = React.useMemo<readonly AgentInputExtraActionChip[]>(() => {
        if (!resetStartAvailable || !props.sessionId || !props.sessionAddress) return props.extraActionChips ?? [];
        const key = 'resetStart';
        const disabled = sendActionDisabled;
        return [...(props.extraActionChips ?? []), {
            key, controlId: 'delivery',
            placement: getAgentInputResetStartPlacement(),
            render: context => <Pressable ref={context.chipAnchorRef} testID="agent-input-reset-start"
                accessibilityRole="button" accessibilityLabel={t('usage.board.plans.sendAtReset')}
                accessibilityState={{ disabled }} disabled={disabled} style={({ pressed }) => context.chipStyle(pressed)}
                onPress={() => context.toggleCollapsedPopover?.(key)}>
                <Icon name="clock" size={16} color={context.iconColor} />
                {context.showLabel ? <Text style={context.textStyle}>{t('usage.board.plans.sendAtReset')}</Text> : null}
            </Pressable>,
            collapsedContentPopover: {
                title: t('usage.board.plans.sendAtReset'), disabled,
                icon: tint => <Icon name="clock" size={16} color={tint} />,
                renderContent: ({ requestClose }) => <React.Suspense fallback={
                    <ActivitySpinner size="small" accessibilityLabel={t('usage.board.page.loading')} />
                }>
                    <LazyResetStartPicker sessionId={props.sessionId!} serverId={props.sessionAddress!.serverId}
                        onSelect={reset => { requestClose(); sendFromResetStartChip({ resetStart: reset }); }} />
                </React.Suspense>,
            },
        }];
    }, [resetStartAvailable, props.extraActionChips, props.sessionId, props.sessionAddress, sendActionDisabled, sendFromResetStartChip]);
    const {
        activeSelectionOverlay,
        activeExtraCollapsedPopoverChip,
        openSelectionOverlay,
        toggleSelectionOverlay,
        closeSelectionOverlay,
        resetSelectionOverlays,
    } = useAgentInputSelectionOverlayController({
        extraActionChips,
        shouldRenderSessionModeChip,
        canChangePermission: Boolean(props.onPermissionModeChange),
        hasMachinePopover: Boolean(props.machinePopover),
        hasPathPopover: Boolean(props.pathPopover),
        hasResumePopover: Boolean(props.resumePopover),
        hasProfilePopover: Boolean(props.profilePopover),
        hasEnvVarsPopover: Boolean(props.envVarsPopover),
        hasAgentPickerOptions,
        retainKeyboardLift: props.retainKeyboardLift,
        onSelectionOverlayDismiss,
        onSelectionOverlayOpen,
    });
    const openModelPicker = React.useCallback(() => {
        if (!hasAgentPickerOptions) return;
        openSelectionOverlay('agent', 'chip');
    }, [hasAgentPickerOptions, openSelectionOverlay]);
    useAgentInputExternalPickerRequest({ requestKey: props.openModelPickerRequestKey, open: openModelPicker });
    const openMachinePicker = React.useCallback(() => {
        if (props.machinePopover) openSelectionOverlay('machine', 'chip');
    }, [props.machinePopover, openSelectionOverlay]);
    useAgentInputExternalPickerRequest({ requestKey: props.openMachinePickerRequestKey, open: openMachinePicker });
    // A picker opened from a + menu row is that row's submenu: the + menu stays presented, with the picker
    // beside its row, or pushed inside the menu's sheet on a phone (the shared Popover decides which).
    const actionMenuRowAnchorRef = React.useRef<View | null>(null);
    const actionMenuSubmenuOpen = activeSelectionOverlay?.anchor === 'actionMenuRow';
    const actionMenuOpen = showActionMenu || actionMenuSubmenuOpen;
    const returnToActionMenu = useEventCallback(() => {
        if (!actionMenuSubmenuOpen || !activeSelectionOverlay) return;
        setShowActionMenu(true);
        closeSelectionOverlay(activeSelectionOverlay.id);
    });
    const closeActionMenu = useEventCallback(() => {
        setShowActionMenu(false);
        if (actionMenuSubmenuOpen && activeSelectionOverlay) closeSelectionOverlay(activeSelectionOverlay.id);
    });
    const {
        showAgentPicker,
        agentPickerAnchor,
        closeAgentPicker,
        showSessionModePicker,
        sessionModePickerAnchor,
        closeSessionModePicker,
        showPermissionPopover,
        permissionPopoverAnchor,
        closePermissionPopover,
        showMachinePopover,
        machinePopoverAnchor,
        closeMachinePopover,
        showPathPopover,
        pathPopoverAnchor,
        closePathPopover,
        showResumePopover,
        resumePopoverAnchor,
        closeResumePopover,
        showProfilePopover,
        profilePopoverAnchor,
        closeProfilePopover,
        showEnvVarsPopover,
        envVarsPopoverAnchor,
        closeEnvVarsPopover,
        activeExtraCollapsedPopoverAnchor,
        closeActiveExtraCollapsedPopoverChip,
    } = buildAgentInputSelectionOverlayViewModel({
        activeSelectionOverlay,
        activeExtraCollapsedPopoverChip,
        closeSelectionOverlay,
    });

    const onAgentPickerVisibilityChange = props.onAgentPickerVisibilityChange;
    React.useEffect(() => {
        onAgentPickerVisibilityChange?.(showAgentPicker);
    }, [onAgentPickerVisibilityChange, showAgentPicker]);

    // "Runs through" opens the engine pane on one source through the same overlay owner as every
    // other picker; the pane takes the request once, so reopening shows every source.
    const [modelSourceBrowseRequest, setModelSourceBrowseRequest] = React.useState<SessionModelSourceBrowseHandoff['request']>(null);
    React.useEffect(() => {
        if (!showAgentPicker) setModelSourceBrowseRequest(null);
    }, [showAgentPicker]);
    const modelSourceBrowseHandoff = React.useMemo<SessionModelSourceBrowseHandoff | null>(() => hasAgentPickerOptions ? {
        request: modelSourceBrowseRequest,
        taken: () => setModelSourceBrowseRequest(null),
        browse: (agentTargetKey, scope, onSelect) => {
            setModelSourceBrowseRequest((current) => ({ agentTargetKey, scope, key: (current?.key ?? 0) + 1, onSelect }));
            // The + menu can be back by now: the dialog that added the source closed over it.
            setShowActionMenu(false);
            openSelectionOverlay('agent', 'chip');
        },
    } : null, [hasAgentPickerOptions, modelSourceBrowseRequest, openSelectionOverlay]);

    const instrumentStripPermission = React.useMemo<SessionInstrumentStripPermission | null>(() => {
        if (!shouldRenderPermissionChip(permissionChipLabel)) return null;
        const mode = effectivePermissionPolicy.effectiveMode;
        const color = mode === 'acceptEdits' ? theme.colors.permission.acceptEdits
            : mode === 'bypassPermissions' ? theme.colors.permission.bypass
                : mode === 'plan' ? theme.colors.permission.plan
                    : mode === 'read-only' ? theme.colors.permission.readOnly
                        : mode === 'safe-yolo' ? theme.colors.permission.safeYolo
                            : mode === 'yolo' ? theme.colors.permission.yolo
                                : theme.colors.text.secondary;
        return { label: permissionChipLabel, color };
    }, [permissionChipLabel, effectivePermissionPolicy.effectiveMode, theme]);

    const showPermissionChip = Boolean(props.onPermissionModeChange || props.onPermissionClick);
    const hasProfile = Boolean(props.onProfileClick || props.profilePopover);
    const hasEnvVars = Boolean(props.onEnvVarsClick || props.envVarsPopover);
    const {
        hasAgentSelection: hasAgent,
        resolvedAgentLabel,
        handlePermissionPress,
        handleModePress,
        handleModeCycle,
        handleProfilePress,
        handleEnvVarsPress,
        handleAgentPress,
        handleMachinePress,
        handlePathPress,
        handleResumePress,
    } = useAgentInputCoreControlHandlers({
        agentLabel: effectiveAgentLabel,
        hasAgentPickerOptions,
        onAgentClick: props.onAgentClick,
        onPermissionModeChange: props.onPermissionModeChange,
        onPermissionClick: props.onPermissionClick,
        sessionModeChipInteraction,
        sessionModeSelectedId: sessionModeChipControl?.selectedId,
        onSessionModeChange: props.onAcpSessionModeChange,
        profilePopover: props.profilePopover,
        onProfileClick: props.onProfileClick,
        envVarsPopover: props.envVarsPopover,
        onEnvVarsClick: props.onEnvVarsClick,
        machinePopover: props.machinePopover,
        onMachineClick: props.onMachineClick,
        pathPopover: props.pathPopover,
        onPathClick: props.onPathClick,
        resumePopover: props.resumePopover,
        onResumeClick: props.onResumeClick,
        setShowActionMenu,
        closeSelectionOverlay,
        toggleSelectionOverlay,
    });
    const openPathPicker = React.useCallback(() => {
        if (props.pathPopover) openSelectionOverlay('path', 'chip');
        else props.onPathClick?.();
    }, [openSelectionOverlay, props.onPathClick, props.pathPopover]);
    useAgentInputExternalPickerRequest({ requestKey: props.openPathPickerRequestKey, open: openPathPicker });
    /**
     * The armed Agent switch, as the composer is presenting it right now.
     *
     * One owner, shared with the send control, so the chip and the button cannot
     * name different Agents: the picker showing a checkmark on Sonnet 4.6 while
     * the chip still read GPT 5.6 Sol is the defect this removes. The chip reads
     * the arm itself — selection is the arming, so it changes with the rail rather
     * than waiting for a keystroke — while the button additionally requires that
     * pressing it would take the switch.
     */
    const engineName = React.useMemo(() => {
        if (props.engineLabel !== undefined) return props.engineLabel;
        if (engineChipMarkAgentId === null) return t('status.unknown');
        const picker = props.modelPickerPresentation;
        const sourceBoundModel = picker?.selectedTeamCredentialModel
            ?? (picker?.selected && isSessionModelRefSourceBound(picker.selected) ? picker.selected : null);
        if (picker && sourceBoundModel && (
            !armedComposerTarget || armedComposerTarget.backendTargetKey === picker.agentTargetKey
        )) {
            const name = buildSessionModelSelectedTriggerPresentation(picker).subtitle;
            // An id is not a name: until the projection answers, the chip stays on the Agent.
            return !picker.selectedTeamCredentialModel && !picker.providerProjectionAuthoritative
                && !picker.providerProjectionFailed && !picker.providerProjectionOnDemand && name === sourceBoundModel.modelId
                ? resolvedAgentLabel
                : withEffort(name);
        }
        // Selection IS the selection. An armed target with a model chosen names
        // that model; an armed target still on the Agent's own defaults names the
        // Agent, because no model has been chosen to name.
        if (armedComposerTarget) {
            return armedComposerTarget.modelLabel ?? armedComposerTarget.label;
        }
        return hasAgentPickerOptions && selectedModelLabel ? withEffort(selectedModelLabel) : resolvedAgentLabel;
        // A named model carries its effort step ("Muse 1 · high", D23); the Agent's own name never does.
        function withEffort(modelName: string): string {
            return selectedEffortLabel ? `${modelName} · ${selectedEffortLabel}` : modelName;
        }
    }, [props.engineLabel, props.modelPickerPresentation, armedComposerTarget, engineChipMarkAgentId, hasAgentPickerOptions, resolvedAgentLabel, selectedModelLabel, selectedEffortLabel]);
    const engineRole = props.profilePopover?.selectionAgentRole;
    const engineChipLabel = engineRole ? `${engineRole} · ${engineName}` : engineName;
    /**
     * The mark on the engine chip: the armed Agent while one is armed, otherwise
     * the Agent running this Session.
     *
     * Scoped to the chip on purpose. `agentId` still resolves the RUNNING Agent,
     * because permission modes, model options and session modes are facts about
     * what is running — only this one control is about what runs next.
     */
    const engineChipIdentityIcon = React.useMemo(() => {
        // A named engine with no one Agent behind it (bulk compose's "Mixed") wears the control's own glyph,
        // never a default Agent's mark.
        if ((fixedEngine && !fixedEngineAgentId && !props.agentType) || props.engineUnselected === true) {
            return <Icon name="sparkle" size={AGENT_INPUT_CHIP_ICON_SIZE_PX} color={theme.colors.composer.chipTint} testID="agent-input-agent-chip-logo" />;
        }
        if (engineChipMarkAgentId === null) {
            return <AgentIcon agentId={null} size={AGENT_INPUT_CHIP_ICON_SIZE_PX} color={theme.colors.composer.chipTint} testID="agent-input-agent-chip-logo" />;
        }
        const identity = props.agentCatalogIdentity;
        if (identity) {
            const entryMatches = engineChipAgentId === identity.entry.agentId
                || engineChipAgentId === identity.entry.qualifiedId;
            if (entryMatches) {
                return (
                    <AgentCatalogIdentityIcon
                        {...identity}
                        size={resolveBrandMarkGlyphSlotPx(AGENT_INPUT_CHIP_ICON_SIZE_PX)}
                        color={theme.colors.composer.chipTint}
                        testID="agent-input-agent-chip-logo"
                    />
                );
            }
        }
        const selectedOption = agentPickerOptions.find(
            (option) => option.id === effectiveAgentPickerSelectedOptionId,
        );
        // A view row (Favorites) is where the popover opens, not what runs: the chip keeps the chosen Agent's mark.
        if (selectedOption?.view) {
            return <AgentGlyphSlotMark agentId={engineChipMarkAgentId} slotPx={AGENT_INPUT_CHIP_ICON_SIZE_PX} color={theme.colors.composer.chipTint} besideLabel testID="agent-input-agent-chip-logo" />;
        }
        if (armedComposerTarget && (
            !armedComposerTarget.backendTargetKey
            || selectedOption?.id !== armedComposerTarget.backendTargetKey
        )) return undefined;
        return React.isValidElement<Record<string, unknown>>(selectedOption?.icon)
            // A picker row's mark redrawn in the chip's glyph slot: `slotPx` for an Agent's own mark, `size` for a
            // catalog identity mark, both through the one brand-mark sizing rule.
            ? React.cloneElement(selectedOption.icon, {
                slotPx: AGENT_INPUT_CHIP_ICON_SIZE_PX,
                size: resolveBrandMarkGlyphSlotPx(AGENT_INPUT_CHIP_ICON_SIZE_PX),
                testID: 'agent-input-agent-chip-logo',
            })
            : undefined;
    }, [
        agentPickerOptions,
        effectiveAgentPickerSelectedOptionId,
        engineChipAgentId,
        engineChipMarkAgentId,
        fixedEngine,
        fixedEngineAgentId,
        props.agentType,
        props.agentCatalogIdentity,
        props.engineUnselected,
        theme.colors.composer.chipTint,
    ]);
    const armedContinuationIdentityMark = React.useMemo(() => {
        if (!armedComposerTarget) return undefined;
        const selectedOption = agentPickerOptions.find(
            (option) => option.id === effectiveAgentPickerSelectedOptionId,
        );
        return selectedOption !== undefined && selectedOption.id === armedComposerTarget.backendTargetKey
            ? selectedOption.icon
            : undefined;
    }, [agentPickerOptions, armedComposerTarget, effectiveAgentPickerSelectedOptionId]);
    const removePastedText = useEventCallback((row: AgentInputAttachmentsRowItem, inlineText?: string) => {
        if (!row.attachmentId) return;
        flushComposerInput();
        const edit = row.pastedText?.prepareEdit?.();
        if (!edit) return;
        editPastedTextReference(row.attachmentId, inlineText === undefined ? { kind: 'remove' } : { kind: 'inline', text: inlineText }, edit.history);
    });
    const attachmentRowItems = React.useMemo<readonly AgentInputAttachmentsRowItem[]>(() => (
        projectAgentInputAttachmentRowItems({ items: props.attachmentRowItems }).map((item) => {
            // A composer that cannot be edited keeps its row as submitted: nothing is removed
            // and no badge opens an editor. Media previews stay, since they only read.
            if (!dictationEditable) {
                const { onRemove: _onRemove, ...readOnlyItem } = item;
                if (readOnlyItem.kind !== 'badge') return readOnlyItem;
                const { onPress: _onPress, ...readOnlyBadge } = readOnlyItem;
                return readOnlyBadge;
            }
            const remove = item.onRemove;
            const { attachmentId } = item;
            if (!remove && !(item.pastedText && attachmentId)) return item;
            return {
                ...item,
                ...(item.pastedText?.prepareEdit && attachmentId
                    ? { onRemove: () => removePastedText(item) }
                    : remove ? { onRemove: () => { flushComposerInput(); remove(); } } : {}),
                ...(item.pastedText && attachmentId ? {
                    // Replacement issues a fresh file ID. The tray button keeps its visible occurrence and focus.
                    key: `pasted-text:${item.pastedText.number}`,
                    onPress: (context?: { focusReturnRef: FocusReturnRef }) => {
                        openPastedTextEditor(attachmentId, context?.focusReturnRef ?? inputRef);
                    },
                } : {}),
            };
        })
    ), [dictationEditable, flushComposerInput, openPastedTextEditor, props.attachmentRowItems, removePastedText]);
    // Only tray items (those with an `attachmentId`) can be referenced inline, so a plugin or Review badge arriving
    // or leaving keeps the editor's inputs equal and the text and selection owner does not render for it (QB-40).
    const referencedAttachmentItemsRef = React.useRef<readonly AgentInputAttachmentsRowItem[] | undefined>(undefined);
    const referencedAttachmentItems = React.useMemo(() => referencedAttachmentItemsRef.current = retainShallow(
        referencedAttachmentItemsRef.current, attachmentRowItems.filter((item) => item.attachmentId !== undefined),
    ), [attachmentRowItems]);
    const editorAttachmentIds = React.useMemo(() => referencedAttachmentItems.flatMap((item) => (
        item.attachmentId === undefined ? [] : [item.attachmentId]
    )), [referencedAttachmentItems]);
    const referenceRouter = useDestinationRouter();
    const { open: openReferenceFile, canOpen: canOpenReferenceFile } = useWorkspaceFileOpener();
    const buildEditorReferences = React.useCallback((text: string, mentions = structuredInputMentions) => {
        const currentLifetime = captureActiveServerAccountScopeLifetime();
        const sourceServerId = props.sessionAddress?.serverId ?? props.composerReferenceHost?.serverId ?? props.composerFileScope?.serverId;
        const lifetime = currentLifetime && (!sourceServerId || areServerProfileIdentifiersEquivalent(sourceServerId, currentLifetime.scope.serverId))
            ? currentLifetime : null;
        const bindings = new Map(mentions.map((mention) => [mention.start, mention]));
        const attachments = new Map(referencedAttachmentItems.flatMap((item) => item.attachmentId === undefined ? [] : [[item.attachmentId, item] as const]));
        const imageNumbers = readAgentInputImageNumbers(referencedAttachmentItems);
        const references = composerReferencesFromStructuredMentions({ text, mentions }).map((reference): ComposerEditorReference<ComposerStructuredInputMention> => {
            const parsed = parseMentionRefV1(reference.ref);
            const binding = bindings.get(reference.start);
            const label = resolveComposerReferenceChipLabel(reference);
            if (parsed?.scheme !== INLINE_REFERENCE_ATTACHMENT_SCHEME_V1) {
                const readableMarker = formatSessionInputMentionMarkerV1({ ...reference, label });
                const sessionId = reference.kind === MENTION_KIND_V1.session
                    ? readMentionRefOpaqueForKindV1(MENTION_KIND_V1.session, reference.ref) : null;
                const file = reference.kind === MENTION_KIND_V1.file
                    ? readMentionRefOpaqueForKindV1(MENTION_KIND_V1.file, reference.ref) : null;
                const path = file === null ? null : isAbsoluteLocalPath(file.replace(/\\/g, '/'))
                    ? props.composerFileScope ? resolvePathRelativeToRoot({ path: file, root: props.composerFileScope.rootPath, preservePathSpelling: true }) : null
                    : normalizeRelativeLocalPath(file);
                const onOpen = sessionId && lifetime ? () => {
                    const auth = getCurrentAuth();
                    if (!lifetime.isCurrent() || !auth || props.composerReferenceHost?.isCurrent() === false) return;
                    fireAndForget(navigateToSession(sessionId, { serverId: lifetime.scope.serverId }, {
                        router: referenceRouter, refreshFromActiveServer: auth.refreshFromActiveServer,
                    }), { tag: 'AgentInput.openSessionReference' });
                } : lifetime && canOpenReferenceFile && path && !path.endsWith('/') && isSafeWorkspaceRelativePath(path)
                    && (props.sessionAddress || props.composerFileScope) ? () => {
                    if (!lifetime.isCurrent() || props.composerReferenceHost?.isCurrent() === false) return;
                    if (props.sessionAddress) {
                        if (!areServerProfileIdentifiersEquivalent(props.sessionAddress.serverId, lifetime.scope.serverId)) return;
                        fireAndForget(openReferenceFile({ kind: 'session', ...props.sessionAddress, path }, { intent: 'preview', view: 'view' }),
                            { tag: 'AgentInput.openFileReference' });
                        return;
                    }
                    const state = readRegisteredStorageState();
                    const scope = props.composerFileScope;
                    if (!state || !scope || !areServerProfileIdentifiersEquivalent(scope.serverId, lifetime.scope.serverId)) return;
                    const target = resolveWorkspaceRefByScope(readProjectWorkspaceRefs(state), scope);
                    if (target.kind !== 'resolved') return;
                    fireAndForget(openReferenceFile({ kind: 'project', workspaceRefId: target.ref.id, serverId: target.ref.serverId,
                        machineId: target.ref.machineId, rootPath: target.ref.rootPath, path }, { intent: 'preview', view: 'view' }),
                        { tag: 'AgentInput.openFileReference' });
                } : undefined;
                return { ...reference, binding, label, accessibilityLabel: readableMarker,
                    ...(parsed ? props.referenceStates?.has(reference.ref) ? { state: props.referenceStates.get(reference.ref) } : {}
                        : { state: 'unavailable' }),
                    ...(onOpen ? { onOpen } : {}),
                    readableMarker };
            }
            const attachment = attachments.get(parsed.opaque);
            if (!attachment && props.attachmentsLoading) {
                return { ...reference, binding, state: 'pending', label, accessibilityLabel: label, readableMarker: label };
            }
            if (!attachment) {
                return { ...reference, binding, state: 'removed', label: t('composerReferences.attachmentRemoved'),
                    accessibilityLabel: t('composerReferences.attachmentRemoved'), readableMarker: label };
            }
            const number = imageNumbers.get(parsed.opaque);
            const state = attachment.status === 'uploading' || (attachment.attachmentType === 'folder' && attachment.status === 'pending')
                ? 'pending' : attachment.status === 'error' || (attachment.availability && attachment.availability !== 'ready') ? 'unavailable' : 'ready';
            const issue = resolveAttachmentError(attachment) ?? resolveAttachmentNote(attachment);
            const name = number === undefined ? attachment.accessibilityLabel ?? attachment.label
                : t('composerReferences.imageAccessibility', { number, name: attachment.label });
            const thumbnail = attachment.kind === 'media' && attachment.media === 'image'
                ? attachment.renderedPreview ?? (attachment.preview?.kind === 'image'
                    ? <Image source={{ uri: attachment.preview.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    : undefined)
                : undefined;
            return { ...reference, binding, state,
                label: number === undefined ? attachment.label : t('composerReferences.imageNumber', { number }),
                accessibilityLabel: issue ? `${name}: ${issue}` : name,
                ...(issue ? { stateDetail: issue } : {}),
                readableMarker: attachment.pastedText ? `[${attachment.label}]`
                    : number === undefined ? `[${attachment.attachmentType === 'folder' ? 'Folder' : 'File'}: ${attachment.label}]` : `[Image #${number}]`,
                ...(thumbnail === undefined ? {} : { thumbnail }),
                ...(attachment.pastedText && attachment.onPress ? { activation: 'button' as const } : {}),
                ...(attachment.onPress ? { onOpen: (origin?: HTMLElement) => attachment.onPress?.({
                    focusReturnRef: attachment.pastedText && origin ? { current: origin } : inputRef,
                }) } : {}),
            };
        });
        if (!props.displayUnboundSessionReferences || !text.includes(INLINE_REFERENCE_HREF_PREFIX_V1)) return references;
        for (const token of scanInlineReferenceTokensV1(text)) {
            if (readMentionRefOpaqueForKindV1(MENTION_KIND_V1.session, token.ref) === null
                || references.some((reference) => reference.start < token.end && token.start < reference.end)) continue;
            const reference = { ...token, kind: MENTION_KIND_V1.session, token: text.slice(token.start, token.end) };
            const readableMarker = formatSessionInputMentionMarkerV1(reference);
            references.push({ ...reference, accessibilityLabel: readableMarker, readableMarker });
        }
        return references.sort((left, right) => left.start - right.start);
    }, [referencedAttachmentItems, props.attachmentsLoading, props.sessionAddress, props.composerFileScope, props.composerReferenceHost, props.referenceStates, structuredInputMentions,
        props.displayUnboundSessionReferences, composerDropScope, referenceRouter, openReferenceFile, canOpenReferenceFile]);
    const activePastedTextRow = dictationEditable && surfacePresented && pastedTextEditor?.scope === attachmentIntakeScope
        ? referencedAttachmentItems.find(item => item.attachmentId === pastedTextEditor.attachmentId) : undefined;
    const pastedTextNoticeRow = pastedTextNotice?.scope === attachmentIntakeScope && pastedTextNotice.attachmentId
        ? referencedAttachmentItems.find(item => item.attachmentId === pastedTextNotice.attachmentId) : undefined;
    const showEmptyPasteNotice = pastedTextNotice?.scope === attachmentIntakeScope && pastedTextNotice.attachmentId === undefined;
    const pastedTextEditorAnchor = React.useMemo(() => ({
        get current() {
            const origin = pastedTextEditor?.origin?.current;
            const measurable = origin && typeof origin === 'object'
                && ('measureInWindow' in origin || 'getBoundingClientRect' in origin);
            return measurable ? origin : composerAnchorRef.current;
        },
    }), [pastedTextEditor]);
    const closePastedTextEditor = useEventCallback((originRemoved?: boolean) => {
        setPastedTextEditor(null);
        restoreFocusToBestTarget(originRemoved ? inputRef : pastedTextEditor?.origin, inputRef);
    });
    const editPastedTextReference = useEventCallback((attachmentId: string, operation:
        { kind: 'save'; ref: string; label: string } | { kind: 'inline'; text: string } | { kind: 'remove' },
        history: ComposerEditorHistoryEffect,
    ) => {
        let { text, selection } = inputStateRef.current;
        let mentions = structuredInputMentionsRef.current;
        const references = composerReferencesFromStructuredMentions({ text, mentions });
        const edits = planComposerAttachmentReferenceRemoval({ text, references }, [attachmentId]).reverse();
        if (edits.length === 0 && operation.kind === 'inline') edits.push({ kind: 'text.replaceRange', range: selection, text: '' });
        for (const { range } of edits) {
            const replacement = operation.kind === 'save'
                ? formatInlineReferenceTokenV1(operation)
                : operation.kind === 'inline' ? operation.text : '';
            const end = range.start + replacement.length;
            const shift = end - range.end;
            const newMentions = operation.kind === 'save' ? composerStructuredMentionsFromReferences({
                existing: [],
                references: [{ ref: operation.ref, label: operation.label, kind: INLINE_REFERENCE_ATTACHMENT_SCHEME_V1,
                    start: range.start, end, token: replacement }],
            }) : [];
            text = text.slice(0, range.start) + replacement + text.slice(range.end);
            mentions = [
                ...mentions.filter(item => item.end <= range.start),
                ...newMentions,
                ...mentions.filter(item => item.start >= range.end)
                    .map(item => ({ ...item, start: item.start + shift, end: item.end + shift })),
            ];
            const adjust = (offset: number) => offset <= range.start ? offset : offset >= range.end ? offset + shift : end;
            selection = operation.kind === 'inline' ? { start: end, end }
                : { start: adjust(selection.start), end: adjust(selection.end) };
        }
        writeComposerReferenceEdit(text, selection, mentions, history);
    });
    const savePastedText = useEventCallback((text: string) => {
        const row = activePastedTextRow;
        if (!row?.pastedText?.prepareEdit || !row.attachmentId) return false;
        flushComposerInput();
        const originalId = row.attachmentId;
        const edit = row.pastedText.prepareEdit(createPastedTextSource(row.pastedText.name, text, new TextEncoder().encode(text)));
        const id = edit?.replacementId;
        if (!edit || !id) return false;
        editPastedTextReference(originalId, { kind: 'save', label: row.label,
            ref: buildMentionRefV1(INLINE_REFERENCE_ATTACHMENT_SCHEME_V1, id) }, direction => {
            const restored = edit.history(direction);
            if (restored.length > 0) {
                const retired = direction === 'undo' ? id : originalId;
                setPastedTextNotice(notice => notice?.scope === attachmentIntakeScope && notice.attachmentId === retired
                    ? { ...notice, attachmentId: restored[0] } : notice);
            }
            return restored;
        });
        return true;
    });
    const pasteInlineInstead = useEventCallback(async () => {
        const row = pastedTextNoticeRow;
        const scope = attachmentIntakeScope;
        if (!row?.pastedText) return;
        try {
            const text = await row.pastedText.readText();
            if (currentAttachmentIntakeScope.current !== scope) return;
            finishInlinePaste(row, text);
        } catch {
            Modal.alert(t('attachments.alerts.sourceMissingBody'));
        }
    });
    const finishInlinePaste = useEventCallback((row: AgentInputAttachmentsRowItem, text: string) => {
        if (pastedTextNoticeRow?.attachmentId !== row.attachmentId || !dictationEditable || !surfacePresented) return;
        removePastedText(row, text);
        restoreFocusToBestTarget(inputRef);
    });
    const editorDecorations = React.useMemo<readonly ComposerEditorDecoration[]>(() => (
        (props.composerDecorations ?? []).flatMap((decoration) => decoration.decorations.ranges.map((entry) => ({
            ...entry.range, treatment: entry.treatment, ...(entry.label ? { label: entry.label } : {}),
        })))
    ), [props.composerDecorations]);
    // A failed dictation that kept its recording stays beside the field until Retry succeeds or the
    // person discards it; the field's text is never touched by either.
    const recoveryFailure = useDictationRecoveryFailure(dictation.failure, dictation.status);
    const retainedDictationFailure = voiceEnabled ? recoveryFailure : null;
    const dictationNotice = voiceEnabled ? dictation.notice : null;
    const dictationRecovery = React.useMemo(() => retainedDictationFailure || dictationNotice ? (
        // The line's glyph stands on the field's text edge, inside the same inset as the input-lock note.
        <View testID="agent-input-dictation-recovery-slot" style={styles.composerPresentationEffects}>
            <HappierBodyEdgeContext.Provider value>
                <AgentInputDictationRecovery failure={retainedDictationFailure} notice={dictationNotice} status={dictation.status}
                    onRetry={dictation.onRetry} onDiscard={dictation.onDiscard}
                    onDismissNotice={dictation.onDismissNotice} onOpenSetup={dictation.onOpenSetup} />
            </HappierBodyEdgeContext.Provider>
        </View>
    ) : null, [retainedDictationFailure, dictationNotice, dictation.status, dictation.onRetry, dictation.onDiscard,
        dictation.onDismissNotice, dictation.onOpenSetup, styles.composerPresentationEffects]);
    const composerPresentationFeedback = React.useMemo(() => {
        const inputLock = props.composerInputLock ?? null;
        if (inputLock === null && dictationRecovery === null) return null;

        return (
            <>
                {inputLock === null ? null : (
                    <View testID="agent-input-composer-presentation-effects" style={styles.composerPresentationEffects}>
                        {/* The same state line as the dictation recovery beside it, on the field's text edge. */}
                        <HappierBodyEdgeContext.Provider value>
                            <SurfaceStateCard testID="agent-input-composer-lock" kind="warning" size="line" iconName="lock"
                                title={inputLock.reasons.join(' · ')} />
                        </HappierBodyEdgeContext.Provider>
                    </View>
                )}
                {dictationRecovery}
                {pastedTextNoticeRow || showEmptyPasteNotice ? (
                    <View testID="pasted-text-notice" style={[styles.composerPresentationEffects,
                        { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.space.s6 }]}>
                        <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.text.secondary }}>
                            {t(showEmptyPasteNotice ? 'composerReferences.pasteEmpty' : 'composerReferences.pasteConverted')}
                        </Text>
                        {pastedTextNoticeRow && dictationEditable ? (
                            <TextLinkButton size="meta" tone="strong" label={withShortcut(t('composerReferences.pasteInlineInstead'),
                                Platform.OS !== 'web' || isMobileLayoutWidth(screenWidth) ? undefined
                                    : isAppleKeyboardPlatform() ? 'Cmd+Shift+V' : 'Ctrl+Shift+V')} testID="pasted-text-inline-instead"
                                onPress={() => { void pasteInlineInstead(); }} />
                        ) : null}
                    </View>
                ) : null}
            </>
        );
    }, [
        dictationRecovery,
        dictationEditable,
        pastedTextNoticeRow,
        pasteInlineInstead,
        props.composerInputLock,
        screenWidth,
        showEmptyPasteNotice,
        styles.composerPresentationEffects,
        theme.colors.text.secondary,
        theme.space.s6,
    ]);
    const hasVariableContentBeforeInput = attachmentRowItems.length > 0 || composerPresentationFeedback !== null;
    const hasAttachmentRail = attachmentRowItems.length > 0;
    const hasPresentationFeedback = composerPresentationFeedback !== null;
    React.useEffect(() => {
        if (!hasAttachmentRail) updateLayoutHeight(setVariableContentBeforeInputHeightPx, 0);
        if (!hasPresentationFeedback) updateLayoutHeight(setPresentationFeedbackHeightPx, 0);
    }, [hasAttachmentRail, hasPresentationFeedback]);
    const hasMachine = Boolean(props.onMachineClick || props.machinePopover);
    const hasPath = Boolean(props.onPathClick || props.pathPopover);
    const folderChipState = React.useMemo(
        () => resolveAgentInputFolderChipState(props.currentPath, props.folderChipState),
        [props.currentPath, props.folderChipState],
    );
    const hasResume = Boolean(props.onResumeClick || props.resumePopover);
    const hasFiles = Boolean(props.sessionId && props.onFileViewerPress);
    const canStopFromComposer = Boolean(props.onAbort && props.showAbortButton);
    React.useEffect(() => {
        if (abortConfirmationExpiresAt === 0) return;
        if (!canStopFromComposer) {
            setAbortConfirmationExpiresAt(0);
            return;
        }
        const timeout = setTimeout(() => setAbortConfirmationExpiresAt(0), abortConfirmationExpiresAt - Date.now());
        return () => clearTimeout(timeout);
    }, [abortConfirmationExpiresAt, canStopFromComposer]);
    const submitButtonDisabled = submitDictationActive
        ? dictationStatus === 'transcribing'
        : Boolean(props.disabled || props.isSendDisabled || props.isSending || composerInputSubmitLocked || redirectBlocked || (!submitEnabled && !dictationPressHandler));
    // One Stop (P3 §3.3): the send disc on an empty composer, the rail chip once the disc would send.
    // A disabled disc (uploading, resuming, locked) cannot stop, so Stop stays on the rail then.
    const stopPlacement = resolveComposerStopPlacement({
        canStop: canStopFromComposer,
        trailingAvailable: submitEnabled && !submitButtonDisabled,
        hasSendIntent: hasSendableContent || props.armedContinuationTarget != null,
        dictationHoldsTrailing: Boolean(dictationPressHandler) || dictationActive,
    });

    const promptLibraryControlAvailable = promptLibraryAvailable && dictationEditable && !controlsOnly;
    const expressionControlAvailable = dictationEditable && !controlsOnly && !compactControls;
    const accessoryPlacements = React.useMemo(() => ({
        promptLibrary: promptLibraryControlAvailable ? getAgentInputFieldAccessoryPlacement('promptLibrary') : null,
        dictate: ownsFieldDictation ? getAgentInputFieldAccessoryPlacement('dictate', dictationActive) : null,
        expression: expressionControlAvailable ? getAgentInputFieldAccessoryPlacement('expression') : null,
    }), [promptLibraryControlAvailable, ownsFieldDictation, dictationActive, expressionControlAvailable]);
    const placementContext = props.placementContext ?? resolveAgentInputPlacementContext(props.composerRef?.kind, isConversation);
    const placementDescriptors = React.useMemo(() => buildAgentInputPlacementDescriptors({
        coreControls: [
            ...(hasAgent || ((readOnly || fixedEngine) && Boolean(props.agentType || props.engineLabel)) ? [{ id: 'engine' as const }] : []),
            ...(showPermissionChip ? [{ id: 'permission' as const }] : []),
            ...(shouldRenderSessionModeChip ? [{ id: 'mode' as const }] : []),
            ...(hasProfile ? [{ id: 'profile' as const }] : []),
            ...(hasEnvVars ? [{ id: 'env' as const }] : []),
            ...(hasMachine ? [{ id: 'machine' as const, pending: !isConversation && !props.machineName }] : []),
            ...(hasPath ? [{ id: 'path' as const, pending: !isConversation && folderChipState.kind === 'resolving' }] : []),
            ...(hasResume ? [{ id: 'resume' as const }] : []),
            ...(hasFiles ? [{ id: 'files' as const }] : []),
        ],
        chips: extraActionChips,
        accessories: [
            ...(accessoryPlacements.promptLibrary ? [accessoryPlacements.promptLibrary] : []),
            ...(accessoryPlacements.dictate ? [accessoryPlacements.dictate] : []),
            ...(accessoryPlacements.expression ? [accessoryPlacements.expression] : []),
        ],
        phone: phoneHardware,
        newSession: placementContext === 'newSession',
        ...(compactControls ? { containedControlIds: AGENT_INPUT_COMPACT_CONTROL_IDS } : {}),
    }), [hasAgent, showPermissionChip, shouldRenderSessionModeChip, hasProfile, hasEnvVars, hasMachine, hasPath, hasResume, hasFiles,
        isConversation, props.machineName, folderChipState.kind, extraActionChips, accessoryPlacements, phoneHardware, compactControls, placementContext,
        readOnly, fixedEngine, props.agentType, props.engineLabel]);
    const resolvedControls = React.useMemo(() => resolveAgentInputControlLines({
        controls: placementDescriptors,
        preferences: composerPlacementPreferences,
        singleRow: isConversation || compactControls,
    }), [placementDescriptors, composerPlacementPreferences, isConversation, compactControls]);
    React.useEffect(() => {
        if (!activeSelectionOverlay) return;
        const id = activeSelectionOverlay.id === 'collapsedExtra'
            ? extraActionChips.find(chip => chip.key === activeSelectionOverlay.chipKey)?.placement?.id
            : activeSelectionOverlay.id === 'agent' ? 'engine'
                : activeSelectionOverlay.id === 'sessionMode' ? 'mode'
                    : activeSelectionOverlay.id === 'envVars' ? 'env' : activeSelectionOverlay.id;
        const placement = id ? resolvedControls.effectivePlacements[id] : undefined;
        const rowAnchorExists = id !== undefined && (
            resolvedControls.header.includes(id) || resolvedControls.primary.includes(id) || resolvedControls.secondary.includes(id)
        );
        if (placement && placement !== 'hidden' && (activeSelectionOverlay.anchor !== 'chip' || rowAnchorExists)) return;
        closeSelectionOverlay(activeSelectionOverlay.id);
        requestComposerFocus();
    }, [activeSelectionOverlay, extraActionChips, resolvedControls, closeSelectionOverlay, requestComposerFocus]);
    // Another surface (a recovery line, the Goal control) asks for a chip: open it where it is placed,
    // from its row when shown there, otherwise from the + button as a command would.
    const openActionChipRequest = props.openActionChipRequest ?? null;
    // A request from another surface can bring its own anchor (the Goal row in the Work tab): the popover
    // opens there until it closes; the next open from the composer hangs from the chip again.
    const [externalChipAnchorRef, setExternalChipAnchorRef] = React.useState<React.RefObject<View | null> | null>(null);
    React.useEffect(() => {
        if (activeSelectionOverlay === null) setExternalChipAnchorRef(null);
    }, [activeSelectionOverlay]);
    useAgentInputExternalPickerRequest({
        requestKey: openActionChipRequest?.key,
        open: React.useCallback(() => {
            if (!openActionChipRequest) return;
            setExternalChipAnchorRef(openActionChipRequest.anchorRef ?? null);
            const chip = extraActionChips.find(candidate => candidate.key === openActionChipRequest.chipKey);
            const id = chip?.placement?.id;
            const inRow = id !== undefined && (resolvedControls.header.includes(id) || resolvedControls.primary.includes(id) || resolvedControls.secondary.includes(id));
            if (!inRow) chip?.onIntent?.();
            openSelectionOverlay('collapsedExtra', inRow ? 'chip' : 'actionMenu', openActionChipRequest.chipKey);
        }, [extraActionChips, openActionChipRequest, openSelectionOverlay, resolvedControls]),
    });
    const showPromptLibraryButton = !fullScreenLandscapeKeyboard && resolvedControls.accessories.includes('promptLibrary');
    const fieldAccessory = !fullScreenLandscapeKeyboard && (!ownsFieldDictation || resolvedControls.accessories.includes('dictate'))
        ? availableFieldAccessory : null;
    const showExpressionButton = !fullScreenLandscapeKeyboard && resolvedControls.accessories.includes('expression');
    const fieldAccessoryGeometry = resolveAgentInputFieldAccessoryGeometry({
        library: showPromptLibraryButton,
        accessory: fieldAccessory != null,
        expression: showExpressionButton,
        belowToggle: shouldShowInputExpansionToggle,
    });
    const trailingAccessory = props.trailingAccessory ?? (mountsVoiceComposerPlanet ? voiceComposerPlanet : null);
    // Embedded, the tools (and the expand toggle) stand beside the field on its line, so the field keeps no
    // corner for them and the prompt takes every point they do not.
    const fieldInputPaddingRight = embeddedPanel ? undefined : Math.max(fieldAccessoryGeometry.paddingRight ?? 0,
        shouldReserveInputExpansionToggleSpace ? INPUT_EXPANSION_TOGGLE_INPUT_PADDING_RIGHT : 0) || undefined;
    const accessoryMenuChips = React.useMemo<readonly AgentInputExtraActionChip[]>(() => {
        const { promptLibrary, dictate } = accessoryPlacements;
        return [
        ...(promptLibrary ? [{ key: 'promptLibrary', controlId: 'shortcuts' as const,
            placement: promptLibrary,
            render: () => null,
            collapsedAction: ({ dismiss, tint }: Parameters<NonNullable<AgentInputExtraActionChip['collapsedAction']>>[0]) => ({
                id: 'promptLibrary', label: promptLibrary.title, icon: <Icon name={promptLibrary.icon} size={16} color={tint} />,
                onPress: () => { dismiss(); openPromptPicker(); },
            }),
        }] : []),
        ...(dictate ? [{ key: 'dictate', controlId: 'shortcuts' as const,
            placement: dictate,
            render: () => null,
            collapsedAction: ({ dismiss, tint }: Parameters<NonNullable<AgentInputExtraActionChip['collapsedAction']>>[0]) => ({
                id: 'dictate', label: dictate.title, icon: <Icon name={dictate.icon} size={16} color={tint} />,
                onPress: () => { dismiss(); void handleDictationPress(); },
            }),
        }] : []),
        ];
    }, [accessoryPlacements, openPromptPicker, handleDictationPress]);
    const menuActionChips = React.useMemo(() => [...extraActionChips, ...accessoryMenuChips], [extraActionChips, accessoryMenuChips]);
    const actionBarShouldScroll = effectiveActionBarLayout === 'scroll';
    const actionChipTransientStyles = React.useMemo(() => ({
        iconOnly: AGENT_INPUT_ACTION_CHIP_ICON_ONLY_STYLE,
        pressed: AGENT_INPUT_ACTION_CHIP_PRESSED_STYLE,
    }), []);
    const chipStyle = React.useCallback((pressed: boolean) => ([
        styles.actionChip,
        !showChipLabels ? actionChipTransientStyles.iconOnly : null,
        pressed ? actionChipTransientStyles.pressed : null,
    ]), [
        actionChipTransientStyles.iconOnly,
        actionChipTransientStyles.pressed,
        showChipLabels,
        styles.actionChip,
    ]);
    const chipStyleAutoHide = React.useCallback((pressed: boolean) => ([
        styles.actionChip,
        !showAutoHideChipLabels ? actionChipTransientStyles.iconOnly : null,
        pressed ? actionChipTransientStyles.pressed : null,
    ]), [
        actionChipTransientStyles.iconOnly,
        actionChipTransientStyles.pressed,
        showAutoHideChipLabels,
        styles.actionChip,
    ]);

    // Handle abort button press
    const handleAbortPress = React.useCallback(async () => {
        if (!props.onAbort) return;

        setAbortConfirmationExpiresAt(0);
        hapticsError();
        setIsAborting(true);
        const startTime = Date.now();

        try {
            await props.onAbort?.();

            // Ensure minimum 300ms loading time
            const elapsed = Date.now() - startTime;
            if (elapsed < 300) {
                await new Promise(resolve => setTimeout(resolve, 300 - elapsed));
            }
        } catch (error) {
            // Shake on error
            shakerRef.current?.shake();
            console.error('Abort RPC call failed:', error);
        } finally {
            setIsAborting(false);
        }
    }, [props.onAbort]);

    const runAbortShortcutAction = React.useCallback((action: 'armAbort' | 'confirmAbort') => {
        if (action === 'confirmAbort') {
            void handleAbortPress();
            return;
        }
        setAbortConfirmationExpiresAt(Date.now() + COMPOSER_ABORT_CONFIRMATION_WINDOW_MS);
        hapticsError();
        shakerRef.current?.shake();
    }, [handleAbortPress]);

    // The one history step: the arrow keys and the composer swipe differ only in how they ask.
    const stepMessageHistory = React.useCallback((direction: ComposerHistoryDirection, inputState: TextInputState): boolean => {
        const historyBrowsing = isHistoryBrowsing();
        if (direction === 'up' && (historyBrowsing || inputState.selection.start === 0)) {
            const next = messageHistory.moveUp(inputState.text);
            if (next !== null) {
                applyHistoryInputText(next);
                return true;
            }
        }
        const canResumeRetainedSessionDown = hasRetainedHistorySession()
            && inputState.selection.end === inputState.text.length;
        if (direction === 'down' && (historyBrowsing || canResumeRetainedSessionDown)) {
            const next = messageHistory.moveDown(inputState.text);
            if (next !== null) {
                applyHistoryInputText(next);
                return true;
            }
        }
        return false;
    }, [applyHistoryInputText, hasRetainedHistorySession, isHistoryBrowsing, messageHistory]);
    const handleHistorySwipe = React.useCallback((direction: ComposerHistoryDirection) => {
        // A flick has no caret: up reaches back from the start, down walks forward from the end.
        const state = inputStateRef.current;
        const caret = direction === 'up' ? 0 : state.text.length;
        if (!stepMessageHistory(direction, { text: state.text, selection: { start: caret, end: caret } })) return;
        hapticsLight();
        setHistoryFlicksArmed(messageHistory.isBrowsing());
        const position = messageHistory.readPosition();
        setHistoryPositionHint(position ? t('agentInput.historyPosition', position) : null);
    }, [messageHistory, stepMessageHistory]);

    const handleComposerFocusShortcut = React.useCallback(() => {
        if (props.disabled || !surfacePresented) return false;
        requestComposerFocus();
    }, [props.disabled, surfacePresented, requestComposerFocus]);

    const handleComposerAbortShortcut = React.useCallback(() => {
        const escapeAction = resolveComposerEscapeAction({ key: 'Escape', shiftKey: true }, {
            canAbort: canStopFromComposer,
            isAborting,
            abortConfirmationExpiresAt,
            nowMs: Date.now(),
        });
        if (escapeAction) {
            runAbortShortcutAction(escapeAction);
        }
    }, [abortConfirmationExpiresAt, canStopFromComposer, isAborting, runAbortShortcutAction]);

    const keyboardShortcutHandlers = React.useMemo<KeyboardShortcutHandlers>(() => {
        const handlers: KeyboardShortcutHandlers = {
            'composer.focus': handleComposerFocusShortcut,
        };
        if (canStopFromComposer) {
            handlers['composer.abortConfirm'] = handleComposerAbortShortcut;
        }
        if (promptLibraryAvailable && isInputFocused && dictationEditable && !controlsOnly && surfacePresented) {
            handlers['composer.prompts.open'] = openPromptPicker;
        }
        if (dictationEditable && !controlsOnly && surfacePresented) {
            if (sessionModeChipInteraction?.kind === 'picker' && props.onAcpSessionModeChange) {
                handlers['mode.cycle'] = handleModeCycle;
            }
            if (showPermissionChip) handlers['permission.open'] = handlePermissionPress;
            if (props.onPermissionModeChange && permissionModeOrder.length > 1) {
                handlers['permission.cycle'] = () => {
                    const next = permissionModeOrder[(permissionModeOrder.indexOf(effectivePermissionPolicy.effectiveMode) + 1) % permissionModeOrder.length];
                    props.onPermissionModeChange?.(next);
                    hapticsLight();
                };
            }
            if (hasAgentPickerOptions) handlers['session.model.choose'] = openModelPicker;
            for (const chip of extraActionChips) Object.assign(handlers, chip.keyboardShortcutHandlers);
        }
        return handlers;
    }, [canStopFromComposer, handleComposerAbortShortcut, handleComposerFocusShortcut, isInputFocused, dictationEditable, controlsOnly, surfacePresented, openPromptPicker, promptLibraryAvailable,
        sessionModeChipInteraction, props.onAcpSessionModeChange, handleModeCycle, showPermissionChip, handlePermissionPress,
        props.onPermissionModeChange, permissionModeOrder, effectivePermissionPolicy.effectiveMode, hasAgentPickerOptions, openModelPicker, extraActionChips]);
    const layoutPresentation = useLayoutPresentationSignal();
    useKeyboardShortcutHandlers(
        dockBlocksComposerFocus ? NO_COMPOSER_SHORTCUTS : keyboardShortcutHandlers,
        props.surfacePresentation ?? layoutPresentation,
        { isComposerTarget: isInputFocused },
    );

    // Identity-stable handlers: these feed the action-menu and control-row memos, which an inline
    // arrow would invalidate on every keystroke render.
    const handleActionMenuPermissionClick = React.useCallback(() => {
        if (props.onPermissionModeChange) openSelectionOverlay('permission', 'actionMenuRow');
        else props.onPermissionClick?.();
    }, [props.onPermissionModeChange, props.onPermissionClick, openSelectionOverlay]);
    const openCollapsedExtraChipOptionsPopover = React.useCallback((chipKey: string | null) => {
        if (!chipKey) {
            closeSelectionOverlay('collapsedExtra');
            return;
        }
        openSelectionOverlay('collapsedExtra', 'actionMenuRow', chipKey);
    }, [closeSelectionOverlay, openSelectionOverlay]);
    useCurrentUiContextLocalCommands(extraActionChips.flatMap(chip => {
        const popover = chip.collapsedContentPopover;
        if (!chip.currentUiContextCommandScope || !popover || popover.disabled) return [];
        return [{ key: chip.key, title: popover.title,
            description: `${chip.currentUiContextCommandScope}.open`,
            invoke: () => {
                if (popover.isEnabled?.() === false) return false;
                chip.onIntent?.();
                setShowActionMenu(false);
                // A command opens the chip's picker from the + button: no + menu row is there to hang from.
                openSelectionOverlay('collapsedExtra', 'actionMenu', chip.key);
            } }];
    }), { contextKey: 'composer.extraChips' });
    const handleToggleExtraChipCollapsedPopover = React.useCallback((chipKey: string) => {
        toggleSelectionOverlay('collapsedExtra', 'chip', chipKey);
    }, [toggleSelectionOverlay]);
    // "Customize composer…" belongs to a composer the person can edit here: never read-only, controls-only,
    // locked or disabled, and never where the embedding host narrowed placement away.
    const canCustomizeComposer = props.allowPlacementCustomization !== false && !readOnly && !controlsOnly
        && props.disabled !== true && !composerInputEditLocked;
    const customizeDescriptors = resolvedControls.controls;
    const handleCustomizeComposer = React.useCallback(() => {
        setShowActionMenu(false);
        openComposerPlacementCustomizer({ descriptors: customizeDescriptors, context: placementContext,
            placeholder: props.placeholder,
            singleRow: isConversation || compactControls,
            previewValues: {
                // A contributed chip's current value is the one its own overflow row states.
                ...Object.fromEntries(extraActionChips.flatMap((chip) => {
                    const label = chip.collapsedContentPopover?.label ?? chip.collapsedOptionsPopover?.label;
                    return chip.placement && label ? [[chip.placement.id, { label, ...chip.composerPreview?.(theme.colors.composer.chipTint) }]] : [];
                })),
                engine: { label: engineChipLabel, mark: engineChipIdentityIcon },
                mode: { label: sessionModeChipControl?.label ?? null },
                machine: { label: props.machineName ?? null },
                path: { label: props.currentPath ?? null },
            } });
    }, [customizeDescriptors, placementContext, props.placeholder, isConversation, compactControls, theme.colors.composer.chipTint, extraActionChips, engineChipLabel, engineChipIdentityIcon, sessionModeChipControl?.label, props.machineName, props.currentPath]);
    const {
        handleActionMenuPress,
        actionMenuActions,
        hasActionMenuPopoverSections,
    } = useAgentInputActionMenuControls({
        resolvedControls,
        canCustomizeComposer,
        permissionLabel: permissionChipLabel,
        onPermissionClick: showPermissionChip ? handleActionMenuPermissionClick : undefined,
        permissionOpensPicker: Boolean(props.onPermissionModeChange),
        actionMenuAnchorRef,
        actionMenuOpen,
        setShowActionMenu,
        closeSelectionOverlay,
        openSelectionOverlay,
        resetSelectionOverlays,
        inputRef,
        profilePopover: props.profilePopover,
        onProfileClick: props.onProfileClick,
        envVarsPopover: props.envVarsPopover,
        onEnvVarsClick: props.onEnvVarsClick,
        machinePopover: props.machinePopover,
        pathPopover: props.pathPopover,
        resumePopover: props.resumePopover,
        hasAgentPickerOptions,
        onAgentClick: props.onAgentClick,
        tint: theme.colors.composer.chipTint,
        agentId: engineChipAgentId,
        agentIdentityIcon: engineChipIdentityIcon,
        profileLabel,
        profileIcon,
        envVarsCount: props.envVarsCount,
        agentLabel: resolvedAgentLabel,
        engineLabel: engineChipLabel,
        machineName: props.machineName,
        currentPath: props.currentPath,
        folderChipState,
        onRemoveFolder: props.onRemoveFolder,
        resumeSessionId: props.resumeSessionId,
        sessionId: props.sessionId,
        extraActionChips: menuActionChips,
        openCollapsedOptionsPopover: openCollapsedExtraChipOptionsPopover,
        sessionModeLabel: sessionModeChipControl?.label ?? null,
        sessionModeChipInteraction,
        onMachineClick: handleMachinePress,
        onPathClick: handlePathPress,
        onResumeClick: handleResumePress,
        onFileViewerPress: props.onFileViewerPress,
        hasProfile,
        hasEnvVars,
        hasAgent: !readOnly && hasAgent,
    });
    // Insert (a visible entry to the '@' list): opens the list at the caret and writes nothing until a value
    // is chosen, so opening it never changes a draft (WF-ACCEPT-1118B D12). The choice lands at the caret.
    const openCaretInsert = useEventCallback(() => {
        const { selection } = inputStateRef.current;
        setCaretInsertAt(Math.min(selection.start, selection.end));
        inputRef.current?.focus();
    });
    const requestComposerControl = useEventCallback((intent: AgentInputControlIntent) => {
        switch (intent) {
            case 'insertMention': openCaretInsert(); break;
            case 'engine': handleAgentPress(); break;
            case 'actionMenu': handleActionMenuPress(); break;
            case 'promptLibrary': openPromptPicker(); break;
            case 'dictate': void handleDictationPress(); break;
            default: handleToggleExtraChipCollapsedPopover(intent.chipPopover); break;
        }
    });
    React.useEffect(() => {
        props.onComposerControlRequestChange?.(requestComposerControl);
        return () => props.onComposerControlRequestChange?.(null);
    }, [props.onComposerControlRequestChange, requestComposerControl]);

    const {
        controlNodes: renderedActionControlNodes,
        stopControls: stopControlNodes,
        headerControls: headerControlNodes,
        hasPermissionControl,
        secondaryLeadingControls: secondaryLeadingControlsForWrap,
        secondaryTrailingControls: secondaryTrailingControlsForWrap,
        extraChipAnchorRefsByKey,
    } = useRenderedAgentInputControlRows({
        resolvedControls,
        readOnly: readOnly || fixedEngine,
        chips: extraActionChips,
        overlayAnchorRef,
        onToggleExtraChipCollapsedPopover: handleToggleExtraChipCollapsedPopover,
        themeTint: chipTint,
        showChipLabels: readOnly || showChipLabels,
        showAutoHideChipLabels: readOnly || showAutoHideChipLabels,
        chipStyle,
        chipStyleAutoHide,
        textStyle: styles.actionChipText,
        countTextStyle: styles.actionChipCountText,
        actionButtonStyle: styles.actionButton,
        actionButtonPressedStyle: styles.actionButtonPressed,
        showPermissionChip,
        permissionChipAnchorRef,
        permissionChipLabel,
        onPermissionPress: handlePermissionPress,
        hasActionMenuPopoverSections,
        actionMenuAnchorRef,
        onActionMenuPress: handleActionMenuPress,
        actionMenuOpen,
        actionChipOpenStyle: styles.actionChipOpen,
        sessionModeChipControl,
        shouldRenderSessionModeChip,
        sessionModeChipAnchorRef,
        sessionModeChipPresentation,
        onModePress: handleModePress,
        hasProfile,
        profileChipAnchorRef,
        profileIcon,
        profileIconColor,
        profileAccessibilityLabel: props.profilePopover?.selectionAccessibilityLabel,
        profileLabel,
        onProfilePress: handleProfilePress,
        hasEnvVars,
        envVarsChipAnchorRef,
        envVarsCount: props.envVarsCount,
        onEnvVarsPress: handleEnvVarsPress,
        hasAgentSelection: hasAgent || ((readOnly || fixedEngine) && Boolean(props.agentType || props.engineLabel)),
        agentChipAnchorRef,
        agentId: engineChipAgentId,
        agentIdentityIcon: engineChipIdentityIcon,
        agentLabel: resolvedAgentLabel,
        engineLabel: engineChipLabel,
        onAgentPress: handleAgentPress,
        machineChipAnchorRef,
        onMachinePress: handleMachinePress,
        machineName: props.machineName,
        pathChipAnchorRef,
        onPathPress: handlePathPress,
        folderChipState,
        onRemoveFolder: props.onRemoveFolder,
        resumeChipAnchorRef,
        onResumePress: handleResumePress,
        blurInput: blurComposerInput,
        resumeSessionId: props.resumeSessionId,
        resumeIsChecking: props.resumeIsChecking,
        onAbort: props.onAbort,
        showAbortButton: stopPlacement === 'rail',
        isAborting,
        shakerRef,
        onAbortPress: handleAbortPress,
        sessionId: props.sessionId,
        onFileViewerPress: props.onFileViewerPress,
        sourceControlCompact: actionBarShouldScroll || !showChipLabels,
        sourceControlWrapperStyle: styles.actionItemWrapper,
    });

    // One rail in an existing session; a new session adds the machine · folder · resume rail
    // beneath its setup rail at every width (0.2's rails).
    const showSecondaryControlsRow = !isConversation && !compactControls && shouldShowSecondaryControlRow(
        effectiveActionBarLayout,
        secondaryLeadingControlsForWrap.length > 0 || secondaryTrailingControlsForWrap.length > 0,
    );

    // An armed switch (Agent, source or model) names its destination in words and brings its own
    // cancel, so on a phone the send cluster needs most of the card's width. Beside a scrolling rail it
    // takes its own row under the rail instead of squeezing the rail; a wrapping rail carries it on its
    // last line (`trailingClusterRidesRail`). A Send the host names ("Create automation") fills a row of its own
    // under either rail, so every chip above it stays readable (lab `fAuto` setp).
    const namedSubmitFillsRow = submitEnabled && props.submitLabel !== undefined && isMobileLayoutWidth(screenWidth);
    const submitOwnsRow = namedSubmitFillsRow || (submitEnabled
        && (props.armedContinuationTarget != null || props.armedRouteContinuation != null)
        && stopPlacement !== 'trailing'
        && isMobileLayoutWidth(screenWidth)
        && actionBarShouldScroll);

    // Each rail's controls take half of the one chip gap (`actionButtonsLeft*` and the native chip margin).
    const chipRowReach = React.useMemo(() => resolveAgentInputChipRailHitReach(AGENT_INPUT_ACTION_CHIP_GAP_X), []);

    const handlePermissionSelect = React.useCallback((mode: PermissionMode) => {
        hapticsLight();
        props.onPermissionModeChange?.(mode);
        closePermissionPopover();
    }, [closePermissionPopover, props.onPermissionModeChange]);

    // Handle keyboard navigation. Read at key time through one stable handler, so a chrome-only change (an
    // attachment badge, a chip) does not hand the text field a new prop and render it (QB-40).
    const handleKeyPress = useEventCallback((event: KeyPressEvent): boolean => {
        const eventInputText = event.inputState?.text ?? inputRef.current?.getText?.() ?? inputStateRef.current.text;
        const hasSendableInput = resolveLiveInputTextStatus(eventInputText).hasText || hasSendableNonText
            || props.armedContinuationTarget != null || props.armedRouteContinuation != null;
        const sendShortcutAction = !submitEnabled ? null : resolveComposerSendShortcutAction(event, {
            newSessionComposer: props.newSessionAfterSendMode != null,
            keyboardSingleKeyShortcutsEnabled,
            keyboardShortcutOverridesV1,
            keyboardShortcutDisabledCommandIdsV1,
            hasSendableInput,
            canSendNextQueued: props.canSendNextQueued,
            permissionRedirect: redirectShortcuts,
            sendActionDisabled,
            platformOS: Platform.OS,
        });
        if (sendShortcutAction === 'sendAlternateAfterSend') {
            handleSend({ afterSend: props.newSessionAfterSendMode === 'startAnother' ? 'open' : 'startAnother' });
            return true;
        }
        if (sendShortcutAction) {
            const deliveryIntent = sendShortcutAction === 'sendInterrupt' ? 'interrupt'
                : sendShortcutAction === 'sendPending' ? 'server_pending'
                    : hasSendableInput ? (props.alternateSendMode ?? 'agent_queue') : 'agent_queue';
            if (!hasSendableInput) {
                if (deliveryIntent === 'server_pending') return false;
                onSendProp?.({ deliveryIntent, sendNextQueued: true });
            } else {
                handleSend({ deliveryIntent });
            }
            return true;
        }

        const enterAction = resolveComposerEnterAction(event, {
            enterToSendEnabled,
            hasSendableInput,
            sendActionDisabled,
            platformOS: Platform.OS,
        });

        const escapeAction = resolveComposerEscapeAction(event, {
            canAbort: canStopFromComposer,
            isAborting,
            abortConfirmationExpiresAt,
            nowMs: Date.now(),
        });
        if (escapeAction) {
            runAbortShortcutAction(escapeAction);
            return true;
        }

        // D21: command-menu navigation stays after explicit send/abort and before enter-to-send/history.
        if (handleCommandMenuKey(event)) return true;

        if (enterAction === 'send') {
            handlePrimarySend();
            return true;
        }

        // Original key handling. Message history is a Session composer's; an
        // authoring-only field keeps plain caret movement.
        // Shell-like history: only when suggestions are not visible and cursor is at the boundary. Every
        // hardware keyboard reaches this, including a native one (the input forwards its arrow keys).
        if (submitEnabled) {
            const historyInputState = resolveHistoryKeyInputState(event, inputStateRef.current);
            const isCollapsedSelection = historyInputState.selection.start === historyInputState.selection.end;
            // Mod+Up / Mod+Down belong to the transcript message cursor (#1031); only plain arrows recall prompts.
            const modifiedArrow = event.metaKey === true || event.ctrlKey === true;
            if (dictationEditable && props.messageHistory !== 'none' && isCollapsedSelection && !modifiedArrow && (event.key === 'ArrowUp' || event.key === 'ArrowDown')
                && stepMessageHistory(event.key === 'ArrowUp' ? 'up' : 'down', historyInputState)) {
                return true;
            }
        }
        return false; // Key was not handled
    });

    const handleSubmitEditing = React.useCallback(() => {
        if (Platform.OS === 'web') return;
        if (!enterToSendEnabled) return;
        if (sendActionDisabled) return;
        const hasSendableInput = resolveLiveInputTextStatus(inputRef.current?.getText?.() ?? inputStateRef.current.text).hasText || hasSendableNonText
            || props.armedContinuationTarget != null || props.armedRouteContinuation != null;
        if (!hasSendableInput) return;
        handlePrimarySend();
    }, [enterToSendEnabled, handlePrimarySend, hasSendableNonText, props.armedContinuationTarget, props.armedRouteContinuation, sendActionDisabled]);

    const submitBehavior = React.useMemo<MultiTextInputSubmitBehavior | undefined>(() => {
        if (Platform.OS === 'web') return undefined;
        return enterToSendEnabled ? 'submit' : 'newline';
    }, [enterToSendEnabled]);

    // The placement line above the input: a multi-recipient composer's To chip (owner 2026-11-17), fixed while
    // the input scrolls, on the same left edge as the chip rail below.
    const headerControlsLine = headerControlNodes.length > 0 ? (
        <View testID="agent-input-header-line" style={styles.headerControlsLine}>{headerControlNodes}</View>
    ) : null;

    const renderVariableContentBeforeInput = () => {
        if (!hasVariableContentBeforeInput) return null;

        if (Platform.OS !== 'web') {
            return (
                <AgentInputNativeAttachmentViewport
                    items={attachmentRowItems}
                    onRequestComposerFocus={requestComposerFocus}
                    style={[
                        styles.nativeKeyboardVariableSection,
                        typeof nativeAttachmentMaxHeight === 'number'
                            ? { maxHeight: nativeAttachmentMaxHeight }
                            : null,
                    ]}
                    contentContainerStyle={styles.nativeKeyboardVariableSectionContent}
                >
                    {composerPresentationFeedback}
                </AgentInputNativeAttachmentViewport>
            );
        }

        const attachmentsRow = (
            <AgentInputAttachmentsRow
                items={attachmentRowItems}
                onRequestComposerFocus={requestComposerFocus}
            />
        );

        // Notices above the rail measure their own height; the rail measures its natural height, which the layout
        // owner keeps while the rail is folded into its summary chip (`attachmentRailFolded`). While shown, the rail
        // still sits in a viewport that can shrink, so a frame before that decision never clips the prompt.
        return (
            <>
                {composerPresentationFeedback ? (
                    <View onLayout={(event) => updateLayoutHeight(setPresentationFeedbackHeightPx, event.nativeEvent.layout.height)}>
                        {composerPresentationFeedback}
                    </View>
                ) : null}
                {hasAttachmentRail && !attachmentRailFolded ? (
                    <ScrollView
                        testID="agent-input-attachment-rail-viewport"
                        style={styles.nativeKeyboardVariableSection}
                        showsVerticalScrollIndicator={false}
                        alwaysBounceVertical={false}
                    >
                        <View
                            testID="agent-input-variable-content-before-input"
                            onLayout={(event) => {
                                updateLayoutHeight(setVariableContentBeforeInputHeightPx, event.nativeEvent.layout.height);
                            }}
                        >
                            <WebDropTargetView {...trayDropZoneHandlers} testID="agent-input-attachment-drop-target">{attachmentsRow}</WebDropTargetView>
                        </View>
                    </ScrollView>
                ) : null}
            </>
        );
    };

    const permissionModeAttribution = props.permissionModeAttribution ?? null;
    const attributedPermissionModeOptions = React.useMemo(() => permissionModeAttribution === null ? permissionModeOptions
        : permissionModeOptions.map((option) => option.value !== props.permissionMode ? option : {
            ...option,
            attribution: permissionModeAttribution,
        }), [permissionModeAttribution, permissionModeOptions, props.permissionMode]);

    const overlayLayer = (
        <AgentInputOverlayLayer
            overlayAnchorRef={overlayAnchorRef}
            showPermissionPopover={showPermissionPopover && Boolean(props.onPermissionModeChange)}
            permissionPopoverAnchor={permissionPopoverAnchor}
            permissionChipAnchorRef={permissionChipAnchorRef}
            onPermissionPopoverRequestClose={closePermissionPopover}
            onPermissionSelect={handlePermissionSelect}
            agentId={armedComposerTarget?.agentId ?? sessionAgentId}
            permissionModeOptions={attributedPermissionModeOptions}
            effectivePermissionMode={permissionModeMixed ? null : effectivePermissionPolicy.effectiveMode}
            effectivePermissionLabel={effectivePermissionLabel}
            effectivePermissionPolicy={effectivePermissionPolicy}
            styles={styles}
            showActionMenu={actionMenuOpen}
            hasActionMenuPopoverSections={hasActionMenuPopoverSections}
            actionMenuAnchorRef={actionMenuAnchorRef}
            actionMenuRowAnchorRef={actionMenuRowAnchorRef}
            actionMenuSubmenuOpen={actionMenuSubmenuOpen}
            onActionMenuSubmenuReturn={returnToActionMenu}
            onActionMenuRequestClose={closeActionMenu}
            onCustomizeComposer={canCustomizeComposer ? handleCustomizeComposer : undefined}
            actionMenuActions={actionMenuActions}
            maxWidthCap={layout.maxWidth}
            showAgentPicker={showAgentPicker}
            hasAgentPickerOptions={hasAgentPickerOptions}
            agentPickerAnchor={agentPickerAnchor}
            agentChipAnchorRef={agentChipAnchorRef}
            agentPickerTitle={props.agentPickerTitle ?? ''}
            agentPickerOptions={agentPickerOptions}
            effectiveAgentPickerSelectedOptionId={effectiveAgentPickerSelectedOptionId}
            onAgentPickerSelect={props.onAgentPickerSelect}
            onAgentPickerRequestClose={closeAgentPicker}
            agentPickerApplyLabel={props.agentPickerApplyLabel}
            showSessionModePicker={showSessionModePicker}
            shouldRenderSessionModeChip={shouldRenderSessionModeChip}
            sessionModePickerAnchor={sessionModePickerAnchor}
            sessionModeChipAnchorRef={sessionModeChipAnchorRef}
            sessionModePickerOptions={sessionModePickerOptions}
            sessionModeSelectedOptionId={sessionModeChipControl?.selectedId ?? null}
            onSessionModeSelect={(selectedId) => {
                props.onAcpSessionModeChange?.(selectedId);
                closeSessionModePicker();
            }}
            onSessionModeRequestClose={closeSessionModePicker}
            activeExtraCollapsedPopoverChip={activeExtraCollapsedPopoverChip}
            activeExtraCollapsedPopoverAnchor={activeExtraCollapsedPopoverAnchor}
            activeExtraCollapsedPopoverExternalAnchorRef={externalChipAnchorRef}
            extraChipAnchorRefsByKey={extraChipAnchorRefsByKey}
            onActiveExtraCollapsedPopoverChipClose={closeActiveExtraCollapsedPopoverChip}
            showMachinePopover={showMachinePopover}
            machinePopoverAnchor={machinePopoverAnchor}
            machineChipAnchorRef={machineChipAnchorRef}
            machinePopover={props.machinePopover}
            onMachinePopoverRequestClose={closeMachinePopover}
            showProfilePopover={showProfilePopover}
            profilePopoverAnchor={profilePopoverAnchor}
            profileChipAnchorRef={profileChipAnchorRef}
            profilePopover={props.profilePopover}
            onProfilePopoverRequestClose={closeProfilePopover}
            showPathPopover={showPathPopover}
            pathPopoverAnchor={pathPopoverAnchor}
            pathChipAnchorRef={pathChipAnchorRef}
            pathPopover={props.pathPopover}
            onPathPopoverRequestClose={closePathPopover}
            showResumePopover={showResumePopover}
            resumePopoverAnchor={resumePopoverAnchor}
            resumeChipAnchorRef={resumeChipAnchorRef}
            resumePopover={props.resumePopover}
            onResumePopoverRequestClose={closeResumePopover}
            showEnvVarsPopover={showEnvVarsPopover}
            envVarsPopoverAnchor={envVarsPopoverAnchor}
            envVarsChipAnchorRef={envVarsChipAnchorRef}
            envVarsPopover={props.envVarsPopover}
            onEnvVarsPopoverRequestClose={closeEnvVarsPopover}
        />
    );

    const instrumentStrip = (
        <SessionInstrumentStrip
            serverId={props.sessionTypingPresence?.serverId}
            sessionId={props.sessionId}
            agentId={sessionAgentId}
            agentTargetKey={props.agentTargetKey}
            metadata={props.metadata ?? null}
            sessionActive={props.sessionActive}
            currentRunnerProcessIdentity={props.currentRunnerProcessIdentity}
            connectionStatus={props.connectionStatus ?? null}
            permission={props.showStatusPermissionMode === false || hasPermissionControl ? null : instrumentStripPermission}
            quota={props.instrumentQuota ?? null}
            statusBadges={props.statusBadges}
            statusRegions={props.statusRegions}
            statusTrailingActions={showKeyboardAccessory
                ? <><AgentInputKeyboardAccessory />{props.statusTrailingActions}</>
                : props.statusTrailingActions}
            activeStatusBadgeKey={props.activeStatusBadgeKey}
            onActiveStatusBadgeKeyChange={props.onActiveStatusBadgeKeyChange}
            onGitPress={props.onFileViewerPress}
            // A compact composer has no Session to report on: an empty strip reserves no row above it.
            collapseWhenEmpty={documentPanel || compactControls || props.collapseEmptyStatusRow === true}
            contentInsetX={resolveComposerCardContentInsetX(theme, screenWidth)}
        />
    );

    const statusArea = (
        <>
            {instrumentStrip}
            {props.statusCard ? <View style={styles.statusCard}>{props.statusCard}</View> : null}
        </>
    );

    if (readOnly) {
        // The document owner has already placed and admitted these exact ranges.
        // Reading never searches the live catalog or rebinds a frozen reference.
        return (
            <SessionModelSourceBrowseHandoffContext.Provider value={modelSourceBrowseHandoff}>
            <AgentInputPopoverClearanceContext.Provider value={documentPanel ? undefined : composerBlockRef}>
            <AgentInputPopoverColumnContext.Provider value={overlayAnchorRef}>
            <AgentInputDocumentPanelContext.Provider value={documentPanel}>
            <AgentInputTextSync textSource={textSource} onText={onControlledText} />
            <TextSelectabilityScope selectable>
                <View ref={overlayAnchorRef} testID="agent-input-composer" style={[styles.container, documentPanel ? styles.containerDocument : null, { paddingHorizontal: props.contentPaddingHorizontal ?? 0 }]}>
                    {instrumentStrip}
                    <GlassSurface testID="agent-input-material-surface" themeSurface={{ surface: 'composer', part: 'root', state: props.disabled ? 'disabled' : 'default' }} {...panelMaterialProps} style={[styles.unifiedPanel, isMobileLayoutWidth(screenWidth) ? styles.unifiedPanelPhone : null, rhythmStyles.panel, props.panelStyle, styles.readOnlyPanel, embeddedPanel ? styles.embeddedPanel : null]}>
                        {composerPresentationFeedback}
                        {headerControlsLine}
                        <AgentInputAttachmentsRow items={attachmentRowItems} />
                        <View {...{ dataSet: themeSurfaceDataSet('composer', 'input', composerSurfaceState) }} style={[styles.inputContainer, rhythmStyles.container, styles.readOnlyInputContent, rhythmStyles.readOnlyContent, documentPanel ? styles.readOnlyDocumentContent : null, embeddedPanel ? styles.embeddedInputContainer : null, inputSurfaceStyle]}>
                            {/* A reading document's card is calm: about three lines, then More (DESIGN-4 M4). */}
                            <AgentInputReadOnlyDocumentText source={textSource} mentions={structuredInputMentions} accessibilityLabel={props.inputAccessibilityLabel} clamp={documentPanel}
                                style={[fieldTextStyle, styles.readOnlyText]} />
                        </View>
                        {renderedActionControlNodes.length > 0 || secondaryLeadingControlsForWrap.length > 0 || secondaryTrailingControlsForWrap.length > 0 || trailingAccessory != null ? (
                            <AgentInputReadOnlyChipRow testID="agent-input-read-only-chips"
                                engine={renderedActionControlNodes}
                                chips={[...secondaryLeadingControlsForWrap, ...secondaryTrailingControlsForWrap]}
                                trailing={trailingAccessory} />
                        ) : null}
                    </GlassSurface>
                </View>
            </TextSelectabilityScope>
            {overlayLayer}
            </AgentInputDocumentPanelContext.Provider>
            </AgentInputPopoverColumnContext.Provider>
            </AgentInputPopoverClearanceContext.Provider>
            </SessionModelSourceBrowseHandoffContext.Provider>
        );
    }

    // Send (or Stop) for this composer; one node, placed by the footer below.
    const submitButtonNode = !controlsOnly && (submitEnabled || dictationPressHandler) ? (
        <AgentInputSubmitButton
            testID={isConversation ? AGENT_INPUT_TEST_IDS.sessionSend : AGENT_INPUT_TEST_IDS.newSessionSend}
            sessionId={props.sessionId}
            submitAccessibilityLabel={submitAccessibilityLabel}
            submitLabel={redirectLabel ?? props.submitLabel}
            fillsRow={namedSubmitFillsRow}
            // A named Send says its key too ("Post to GitHub (⌘↵)"): the second send key, as the person bound it.
            submitTooltipLabel={props.submitTooltipLabel === undefined ? undefined
                : withShortcut(props.submitTooltipLabel, sendMenuShortcuts[props.alternateSendMode ?? 'agent_queue'])}
            submitDisabledReason={props.submitDisabledReason}
            disabled={submitButtonDisabled}
            isSending={props.isSending}
            isStopping={isAborting}
            hasSendableContent={submitEnabled && (hasSendableContent || redirectTargets !== null)}
            holdsStop={stopPlacement === 'trailing'}
            stopShakerRef={stopPlacement === 'trailing' ? shakerRef : undefined}
            dictationPressHandler={dictationPressHandler}
            dictationAvailable={dictation.available}
            dictationStatus={dictationStatus}
            armedContinuationTarget={submitEnabled ? props.armedContinuationTarget ?? null : null}
            armedRouteContinuation={submitEnabled ? props.armedRouteContinuation ?? null : null}
            onUnarmRoute={props.onUnarmRoute ?? null}
            unarmRoutePending={props.unarmRoutePending === true}
            armedContinuationIdentityMark={armedContinuationIdentityMark}
            onSend={handleSend}
            onPrimarySend={handlePrimarySend}
            sendMenuItems={sendMenuItems}
            onStop={handleAbortPress}
        />
    ) : null;
    // A phone's rails take the card's whole width and wrap; Voice and Send (armed or not) ride the end of the
    // last rail, at the card's bottom-right corner (calm-shell C2p, b-new3-Ap): beside the last chips when
    // they fit, otherwise on their own line. Beside both rails, as on wider screens, the pair narrowed every
    // rail into extra lines and stranded Send mid-card. A scrolling rail keeps the pair beside it.
    const trailingClusterRidesRail = isMobileLayoutWidth(screenWidth) && !actionBarShouldScroll && !submitOwnsRow;
    const railTrailingCluster = trailingClusterRidesRail && (trailingAccessory != null || submitButtonNode != null) ? (
        <View style={styles.trailingClusterOnRail}>
            {trailingAccessory}
            {submitButtonNode}
        </View>
    ) : null;
    // The field tools (prompt library, dictation): in the field's top-right corner, or on an embedded line.
    const fieldAccessories = (
        <AgentInputFieldAccessories showLibrary={showPromptLibraryButton} onOpenLibrary={openPromptPicker} libraryOpen={promptPicker.isOpen}
            accessory={fieldAccessory}
            expression={showExpressionButton ? (
                <ExpressionComposerControl size={AGENT_INPUT_QUIET_ICON_SIZE_PX} interactiveTargetEdgesPx={AGENT_INPUT_FIELD_ACCESSORY_EDGES_PX}
                    onInsertText={insertExpressionText} onExpressionAttachment={props.onExpressionAttachment}
                    mediaDelivery={props.expressionMediaDelivery} accountLifetime={props.expressionAccountLifetime}
                    onSheetHeightChange={reportExpressionSheetHeight} />
            ) : null}
            orderedIds={resolvedControls.accessories} belowToggle={shouldShowInputExpansionToggle}
            placement={embeddedPanel ? 'inline' : 'corner'} />
    );
    // Embedded, the host card's rhythm places the text: the field adds no inset above or below it.
    const fieldPaddingY = embeddedPanel ? 0 : AGENT_INPUT_FIELD_PADDING_Y;
    // Embedded, the footer's controls end the prompt's own line instead of adding a rail under it: "+" and
    // any chips, then the field tools, then the trailing cluster. Every node here is the footer's own, placed
    // once, so "+" keeps its menu, attachments and anchors.
    const embeddedTools = embeddedPanel ? (
        <View testID="agent-input-embedded-tools" style={styles.embeddedTools}>
            <AgentInputChipRowReach reach={chipRowReach}>
                {renderedActionControlNodes}
                {stopControlNodes}
                {secondaryLeadingControlsForWrap}
                {secondaryTrailingControlsForWrap}
            </AgentInputChipRowReach>
            {fieldAccessories}
            {props.inputExpansion && shouldShowInputExpansionToggle ? (
                <AgentInputExpansionToggle
                    expanded={props.inputExpansion.expanded}
                    onToggle={props.inputExpansion.onToggle}
                    placement="inline"
                />
            ) : null}
            {trailingAccessory}
            {submitButtonNode}
        </View>
    ) : null;
    // The prompt's text section (web scrolls it within the card's height cap).
    const webTextSection = controlsOnly ? null : (
            <ScrollView
                style={[
                    styles.nativeKeyboardVariableSection,
                    styles.webVariableSectionEdgeToEdge,
                    typeof panelVariableSectionMaxHeight === 'number'
                        ? { maxHeight: panelVariableSectionMaxHeight }
                        : null,
                    embeddedPanel ? styles.embeddedTextSection : null,
                ]}
                contentContainerStyle={[
                    styles.nativeKeyboardVariableSectionContent,
                    rhythmStyles.textSectionContent,
                    styles.webVariableSectionContentInset,
                    styles.webVariableSectionContentShrinks,
                    embeddedPanel ? styles.embeddedTextSectionContent : null,
                ]}
                keyboardShouldPersistTaps="handled"
                alwaysBounceVertical={false}
            >
                {renderVariableContentBeforeInput()}
                <View
                    ref={composerAnchorRef}
                    collapsable={false}
                    {...{ dataSet: themeSurfaceDataSet('composer', 'input', composerSurfaceState) }}
                    style={[styles.inputContainer, rhythmStyles.container, props.minHeight ? { minHeight: props.minHeight } : undefined, embeddedPanel ? styles.embeddedInputContainer : null, inputSurfaceStyle]}
                    onLayout={(event) => {
                        updateNullableLayoutHeight(setInputContainerHeightPx, event.nativeEvent.layout.height);
                    }}
                >
                    {attachmentRailFolded ? (
                        <AgentInputAttachmentsSummaryChip items={attachmentRowItems} onRequestComposerFocus={requestComposerFocus} />
                    ) : null}
                    <ComposerHistorySwipeArea
                        enabled={dictationEditable && submitEnabled && props.messageHistory !== 'none' && (!liveTextStatus.hasText || historyFlicksArmed)}
                    hint={historyPositionHint}
                        onStep={handleHistorySwipe}
                    >
                    <AgentInputTextField
                        {...composerInputComboboxProps}
                        textSource={textSource}
                        buildReferences={buildEditorReferences}
                        ref={inputRef}
                        composerRef={composerRef}
                        testID={isConversation ? AGENT_INPUT_TEST_IDS.sessionInput : AGENT_INPUT_TEST_IDS.newSessionInput}
                        textStyle={fieldTextStyle}
                        paddingTop={fieldPaddingY}
                        attachmentIds={editorAttachmentIds}
                        decorations={editorDecorations}
                        onReferencesChange={handleEditorReferencesChange}
                        paddingBottom={fieldPaddingY}
                        paddingRight={fieldInputPaddingRight}
                        onChangeText={handleComposerTextChange}
                        placeholder={props.placeholder}
                        placeholderTextColor={theme.colors.composer.chipTint}
                        accessibilityLabel={props.inputAccessibilityLabel ?? props.placeholder}
                        accessibilityHint={props.inputAccessibilityHint}
                        onKeyPress={handleKeyPress}
                        onStateChange={handleInputStateChange}
                        initialScrollY={props.inputPersistence?.initialScrollY}
                        scrollRestoreToken={props.inputPersistence?.restoreToken}
                        onScrollYChange={props.inputPersistence?.onScrollYChange}
                        onFocus={handleComposerFocus}
                        onBlur={handleComposerBlur}
                        submitBehavior={submitBehavior}
                        onSubmitEditing={handleSubmitEditing}
                        maxHeight={resolvedInputMaxHeight}
                        editable={!props.disabled && !composerInputEditLocked}
                        onFilesPasted={props.onAttachmentsAdded ? handleFilesPastedToComposer : undefined}
                        onPasteText={onPasteText}
                        onAttachmentsDropped={props.onAttachmentsAdded && dictationEditable && surfacePresented ? handleNativeAttachmentsDropped : undefined}
                        attachmentDropScope={attachmentIntakeScope}
                        onContentHeightChange={handleInputContentHeightChange}
                    />
                    </ComposerHistorySwipeArea>
                    {props.inputExpansion && shouldShowInputExpansionToggle && !embeddedPanel ? (
                        <AgentInputExpansionToggle
                            expanded={props.inputExpansion.expanded}
                            onToggle={props.inputExpansion.onToggle}
                        />
                    ) : null}
                    {embeddedPanel ? null : fieldAccessories}
                </View>
            </ScrollView>
    );
    // The prompt's text section on native.
    const nativeTextSection = controlsOnly ? null : (
            <View
                style={[
                    styles.nativeKeyboardVariableSection,
                    styles.nativeKeyboardVariableSectionContent,
                    rhythmStyles.textSectionContent,
                    typeof panelVariableSectionMaxHeight === 'number'
                        ? { maxHeight: panelVariableSectionMaxHeight }
                        : null,
                    embeddedPanel ? [styles.embeddedTextSection, styles.embeddedTextSectionContent] : null,
                ]}
            >
                {renderVariableContentBeforeInput()}
                <View
                    ref={composerAnchorRef}
                    collapsable={false}
                    {...{ dataSet: themeSurfaceDataSet('composer', 'input', composerSurfaceState) }}
                    style={[styles.inputContainer, rhythmStyles.container, props.minHeight ? { minHeight: props.minHeight } : undefined, embeddedPanel ? styles.embeddedInputContainer : null, inputSurfaceStyle]}
                    onLayout={(event) => {
                        updateNullableLayoutHeight(setInputContainerHeightPx, event.nativeEvent.layout.height);
                    }}
                >
                    <ComposerHistorySwipeArea
                        enabled={dictationEditable && submitEnabled && props.messageHistory !== 'none' && (!liveTextStatus.hasText || historyFlicksArmed)}
                    hint={historyPositionHint}
                        onStep={handleHistorySwipe}
                    >
                    <AgentInputTextField
                        {...composerInputComboboxProps}
                        textSource={textSource}
                        buildReferences={buildEditorReferences}
                        ref={inputRef}
                        composerRef={composerRef}
                        testID={isConversation ? AGENT_INPUT_TEST_IDS.sessionInput : AGENT_INPUT_TEST_IDS.newSessionInput}
                        textStyle={fieldTextStyle}
                        paddingTop={nativeFieldPaddingY}
                        attachmentIds={editorAttachmentIds}
                        decorations={editorDecorations}
                        onReferencesChange={handleEditorReferencesChange}
                        paddingBottom={nativeFieldPaddingY}
                        paddingRight={fieldInputPaddingRight}
                        onChangeText={handleComposerTextChange}
                        placeholder={props.placeholder}
                        placeholderTextColor={theme.colors.composer.chipTint}
                        accessibilityLabel={props.inputAccessibilityLabel ?? props.placeholder}
                        accessibilityHint={props.inputAccessibilityHint}
                        onKeyPress={handleKeyPress}
                        onStateChange={handleInputStateChange}
                        initialScrollY={props.inputPersistence?.initialScrollY}
                        scrollRestoreToken={props.inputPersistence?.restoreToken}
                        onScrollYChange={props.inputPersistence?.onScrollYChange}
                        onFocus={handleComposerFocus}
                        onBlur={handleComposerBlur}
                        submitBehavior={submitBehavior}
                        onSubmitEditing={handleSubmitEditing}
                        maxHeight={resolvedInputMaxHeight}
                        editable={!props.disabled && !composerInputEditLocked}
                        onFilesPasted={props.onAttachmentsAdded ? handleFilesPastedToComposer : undefined}
                        onPasteText={onPasteText}
                        onAttachmentsDropped={props.onAttachmentsAdded && dictationEditable && surfacePresented ? handleNativeAttachmentsDropped : undefined}
                        attachmentDropScope={attachmentIntakeScope}
                        onContentHeightChange={handleInputContentHeightChange}
                    />
                    </ComposerHistorySwipeArea>
                    {props.inputExpansion && shouldShowInputExpansionToggle && !embeddedPanel ? (
                        <AgentInputExpansionToggle
                            expanded={props.inputExpansion.expanded}
                            onToggle={props.inputExpansion.onToggle}
                        />
                    ) : null}
                    {embeddedPanel ? null : fieldAccessories}
                </View>
            </View>
    );
    // One footer for the web and native panels.
    const actionFooter = (
            <View
                {...{ dataSet: themeSurfaceDataSet('composer', 'toolbar', props.disabled ? 'disabled' : 'default') }}
                style={[styles.nativeKeyboardFooterSection, surfaceOverridesEnabled ? themeSurfaceStyles.surface({ surface: 'composer', part: 'toolbar', state: composerSurfaceState }) : null]}
                onLayout={(event) => {
                    updateLayoutHeight(setActionFooterHeightPx, event.nativeEvent.layout.height);
                }}
            >
                {canStopFromComposer ? (
                    <Text accessibilityLiveRegion="polite" style={abortConfirmationExpiresAt === 0
                        ? { height: 0 }
                        : [styles.composerPresentationEffects, { color: theme.colors.text.secondary }]}>
                        {abortConfirmationExpiresAt === 0 ? null : t('agentInput.pressAgainToStop')}
                    </Text>
                ) : null}
                <View style={[styles.actionButtonsContainer, submitOwnsRow ? styles.actionButtonsContainerArmedRow : null]}>
                <View
                    style={[
                        screenWidth < 420 ? styles.actionButtonsColumnNarrow : styles.actionButtonsColumn,
                        isMobileLayoutWidth(screenWidth) ? styles.actionButtonsColumnMobile : null,
                        showSecondaryControlsRow ? styles.actionButtonsColumnTwoRails : null,
                        submitOwnsRow ? styles.actionButtonsColumnArmedRow : null,
                    ]}
                >{[
                    <View
                        key="row1"
                        style={[styles.actionButtonsRow, showSecondaryControlsRow ? styles.actionButtonsRowWithBelow : null]}
                    >
                        {actionBarShouldScroll ? (<>
                            <AgentInputScrollableChipRow
                                containerStyle={styles.actionButtonsLeftScroll}
                                contentStyle={styles.actionButtonsLeftScrollContent}
                                indicatorColor={theme.colors.composer.chipTint}
                                fadeLeftStyle={styles.actionButtonsFadeLeft}
                                fadeRightStyle={styles.actionButtonsFadeRight}
                            >
                                <AgentInputChipRowReach reach={chipRowReach}>{renderedActionControlNodes as any}</AgentInputChipRowReach>
                            </AgentInputScrollableChipRow>
                            {stopControlNodes.length > 0 ? (
                                <View style={styles.actionButtonsLeftScrollInline}>
                                    <AgentInputChipRowReach reach={chipRowReach}>{stopControlNodes}</AgentInputChipRowReach>
                                </View>
                            ) : null}
                        </>) : (
                            <View style={styles.actionButtonsLeft}>
                                <AgentInputChipRowReach reach={chipRowReach}>{renderedActionControlNodes as any}{stopControlNodes}</AgentInputChipRowReach>
                                {showSecondaryControlsRow ? null : railTrailingCluster}
                            </View>
                        )}
                    </View>,
                    (showSecondaryControlsRow) ? (
                        actionBarShouldScroll ? (
                            // As in row 1, the rail's flex fills horizontal space;
                            // directly inside the column it instead collapses its height.
                            <View key="row2" style={styles.actionButtonsRow}>
                                <AgentInputScrollableChipRow
                                    containerStyle={styles.actionButtonsLeftScroll}
                                    contentStyle={styles.actionButtonsScrollViewportContent}
                                    indicatorColor={theme.colors.composer.chipTint}
                                    fadeLeftStyle={styles.actionButtonsFadeLeft}
                                    fadeRightStyle={styles.actionButtonsFadeRight}
                                >
                                    <AgentInputChipRowReach reach={chipRowReach}><PathAndResumeRow
                                        styles={{
                                            pathRow: styles.pathRow,
                                            actionButtonsLeft: styles.actionButtonsLeftScrollInline,
                                        }}
                                        fillAvailableWidth={false}
                                        leadingControls={secondaryLeadingControlsForWrap}
                                        trailingControls={secondaryTrailingControlsForWrap}
                                    /></AgentInputChipRowReach>
                                </AgentInputScrollableChipRow>
                            </View>
                        ) : (
                            <AgentInputChipRowReach key="row2" reach={chipRowReach}><PathAndResumeRow
                                styles={{
                                    pathRow: styles.pathRow,
                                    actionButtonsLeft: styles.actionButtonsLeft,
                                }}
                                leadingControls={secondaryLeadingControlsForWrap}
                                trailingControls={secondaryTrailingControlsForWrap}
                                end={railTrailingCluster}
                            /></AgentInputChipRowReach>
                        )
                    ) : null,
                ]}</View>
                {trailingClusterRidesRail ? null : (
                    <View
                        style={[
                            styles.trailingAccessoryInline,
                            submitOwnsRow ? styles.trailingAccessoryArmedRow : null,
                        ]}
                    >
                        {trailingAccessory}
                        {submitButtonNode}
                    </View>
                )}
                </View>
            </View>
    );

    return (
        <SessionModelSourceBrowseHandoffContext.Provider value={modelSourceBrowseHandoff}>
        <AgentInputPopoverClearanceContext.Provider value={documentPanel ? undefined : composerBlockRef}>
        <AgentInputPopoverColumnContext.Provider value={overlayAnchorRef}>
        <AgentInputDocumentPanelContext.Provider value={documentPanel}>
        <AgentInputTextSync textSource={textSource} onText={onControlledText} />
        <SyncPerformanceReactProfiler id="sessions.agentInput">
            <View
                testID="agent-input-composer"
                ref={composerBlockRef}
                // Measured by the composer's pickers (their clearance).
                collapsable={false}
                onLayout={handleComposerBlockLayout}
                pointerEvents={Platform.OS === 'web' ? 'auto' : undefined}
                style={[
                    styles.container,
                    documentPanel ? styles.containerDocument : null,
                    { paddingHorizontal: column.paddingHorizontal },
                    expressionSheetHeight > 0 ? { marginBottom: expressionSheetHeight } : null,
                ]}
            >
            <View style={[
                styles.innerContainer,
                ...(column.maxWidth === undefined ? [] : [{ maxWidth: column.maxWidth }]),
            ]} ref={overlayAnchorRef}>
                {overlayLayer}
                {activePastedTextRow?.pastedText && pastedTextEditor ? (
                    <PastedTextAttachmentEditor
                        key={pastedTextEditor.attachmentId}
                        label={activePastedTextRow.label}
                        attachment={activePastedTextRow.pastedText}
                        anchorRef={pastedTextEditorAnchor}
                        onSave={savePastedText}
                        onPasteInline={(text) => { removePastedText(activePastedTextRow, text); closePastedTextEditor(true); }}
                        onRemove={() => { removePastedText(activePastedTextRow); closePastedTextEditor(true); }}
                        onClose={closePastedTextEditor}
                    />
                ) : null}
                <AgentInputCommandMenu
                    open={commandMenuOpen && !promptPicker.isOpen}
                    anchor={commandMenuAnchor}
                    query={commandMenuQuery}
                    items={commandMenuItems}
                    selectedIndex={commandMenuSelectedIndex}
                    onMoveUp={commandMenuMoveUp}
                    onMoveDown={commandMenuMoveDown}
                    onSelect={(_item, index) => commandMenuOnSelectIndex(index)}
                    onRequestClose={commandMenuOnClose}
                    maxHeight={referencePickerFooter ? REFERENCE_PICKER_HEIGHT_PX : 240}
                    {...(compactCommandMenu ? { matchAnchorWidth: true, maxWidth: screenWidth } : {})}
                    {...(referencePickerFooter ? { footer: referencePickerFooter, fillHeight: true } : {})}
                    {...(referencePickerHeader ? { header: referencePickerHeader } : {})}
                    emptyState={referencePickerEmptyState}
                    testID={AGENT_INPUT_COMMAND_MENU_TEST_ID}
                />
                {promptPicker.isOpen ? (
                    <AgentInputPromptPicker
                        // The picker spans the composer card edge to edge (Prompts lab R1), as the compact menu does.
                        anchor={{ kind: 'view', ref: composerCardRef }}
                        serverId={props.sessionAddress?.serverId ?? props.sessionTypingPresence?.serverId ?? getAppliedActiveServerSnapshot().serverId}
                        sessionId={props.sessionId ?? null}
                        composerRef={composerRef ?? undefined}
                        canSend={submitEnabled && !sendActionDisabled}
                        onRequestClose={promptPicker.close}
                        onApply={promptPicker.apply}
                        onActionPortChange={promptPicker.setActionPort}
                    />
                ) : null}

                {outsidePanelMaxHeight === undefined ? statusArea : (
                    <ScrollView
                        style={{
                            flexGrow: 0,
                            maxHeight: Math.max(0, outsidePanelMaxHeight - styles.container.paddingTop - styles.container.paddingBottom),
                        }}
                        keyboardShouldPersistTaps="handled"
                    >
                        {statusArea}
                    </ScrollView>
                )}

                {/* Box 2: Action Area (Input + Send) */}
                <WebDropTargetView
                    ref={composerEntityDropRef}
                    style={isGlassComposer ? styles.panelShadowGlass : styles.panelShadow}
                    onLayout={(event) => {
                        updateNullableLayoutHeight(setPanelHeightPx, event.nativeEvent.layout.height);
                        measureComposerDrop();
                    }}
                    onDragEnter={composerDropZoneHandlers.onDragEnter}
                    onDragLeave={composerDropZoneHandlers.onDragLeave}
                    onDragOver={composerDropZoneHandlers.onDragOver}
                    onDrop={composerDropZoneHandlers.onDrop}
                >
                <GlassSurface
                    ref={composerCardRef}
                    testID="agent-input-material-surface"
                    themeSurface={{ surface: 'composer', part: 'root', state: props.disabled ? 'disabled' : 'default' }}
                    {...panelMaterialProps}
                    style={[
                        styles.unifiedPanel,
                        isMobileLayoutWidth(screenWidth) ? styles.unifiedPanelPhone : null,
                        rhythmStyles.panel,
                        isGlassComposer ? styles.unifiedPanelGlass : null,
                        documentPanel ? styles.documentPanel : null,
                        embeddedPanel ? styles.embeddedPanel : null,
                        props.panelStyle,
                        typeof hostPanelMaxHeight === 'number' ? { maxHeight: hostPanelMaxHeight } : null,
                    ]}
                >
                    {fileDragActive && typeof props.onAttachmentsAdded === 'function' ? (
                        <ExternalFileDropOutcomePill testID="agent-input-drop-overlay"
                            outcome={{ glyph: 'attach', tone: 'allowed', ...describeComposerFileDropOutcome({
                                carried: readExternalFileDragItems(),
                                nextImageNumber: readAgentInputImageNumbers(attachmentRowItems).size + 1,
                                ...(props.attachmentDropHint ? { hint: props.attachmentDropHint } : {}),
                            }) }} />
                    ) : null}
                    {Platform.OS === 'web' ? (
                        <>
                            {fixedComposerAttentionRequestsNode}
                            {headerControlsLine}
                            {embeddedPanel ? <View style={styles.embeddedLine}>{webTextSection}{embeddedTools}</View> : webTextSection}
                            {embeddedPanel ? null : actionFooter}
                        </>
                    ) : (
                        <View style={styles.nativeKeyboardPanelContent}>
                            {fixedComposerAttentionRequestsNode}
                            {headerControlsLine}
                            {embeddedPanel ? <View style={styles.embeddedLine}>{nativeTextSection}{embeddedTools}</View> : nativeTextSection}
                            {embeddedPanel ? null : actionFooter}
                        </View>
                    )}
                </GlassSurface>
                {/* After the panel, so its drop outline paints over the panel's own fill (it is the target's one visible mark). */}
                {composerRef && composerDropScope ? <ComposerEntityDropTarget
                    id={composerDropTargetId} scope={composerDropScope} refValue={composerRef}
                    bounds={composerDropBounds} clearBounds={composerBlockBounds} presented={surfacePresented}
                    editable={dictationEditable && !controlsOnly} kinds={props.autocompleteKinds}
                    inputRef={inputRef} externalFilesActive={fileDragActive}
                    referenceHost={props.composerReferenceHost} fileScope={props.composerFileScope}
                    /> : null}
                </WebDropTargetView>
            </View>
            </View>
        </SyncPerformanceReactProfiler>
        </AgentInputDocumentPanelContext.Provider>
        </AgentInputPopoverColumnContext.Provider>
        </AgentInputPopoverClearanceContext.Provider>
        </SessionModelSourceBrowseHandoffContext.Provider>
    );
}));
