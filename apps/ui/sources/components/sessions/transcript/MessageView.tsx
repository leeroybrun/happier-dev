import { TRANSCRIPT_STREAMING_SETTLE_DELAY_MS } from './transcriptSessionCommon';
import { useOptionalSessionTranscriptSource, useSessionTranscriptSource } from '@/components/sessions/transcript/source/SessionTranscriptSourceContext';
import { useTranscriptWorkflowRunAnswer } from '@/components/sessions/transcript/source/TranscriptWorkflowRunAnswer';
import { sync } from '@/sync/sync';
import { workflowRunStoreKey } from '@/sync/store/domains/workflowRuns';
import * as React from "react";
import { useShallow } from 'zustand/react/shallow';
import { HappierProvenanceChip } from '@happier-dev/plugin-ui/presentation';
import { View, Pressable, Platform } from 'react-native';
import { Modal } from '@/modal';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { MarkdownView } from '@/components/markdown/MarkdownView';
import { TranscriptPassageMarkdownView } from './messageSelection/TranscriptPassageMarkdownView';
import { resolveTranscriptPassageSource } from './messageSelection/transcriptPassageSelection';
import { TranscriptFindMessageProvider, useTranscriptFindActive, useTranscriptFindRow } from '@/components/sessions/transcript/find/TranscriptFindContext';
import { FindHighlightedText } from '@/components/ui/text/FindHighlightedText';
import { readBundledPluginName } from '@/sync/domains/plugins/ui/installedPluginText';
import { t } from '@/text';
import { Message, UserTextMessage, AgentTextMessage, ToolCallMessage } from "@happier-dev/session-core/messages";
import { Metadata } from '@happier-dev/session-core/state';
import type { OpenApprovalArtifactForSession } from '@/sync/domains/artifacts/approvalArtifacts';
import { useLayoutMaxWidthStyle } from "@/components/ui/layout/layout";
import { ToolView } from '@/components/tools/shell/views/ToolView';
import { ToolTimelineRow } from '@/components/tools/shell/views/ToolTimelineRow';
import { selectDeliveredTranscriptApprovalRequest, selectToolApprovalRequestsForMessages } from '@/components/tools/shell/views/toolApprovalPromptMatching';
import { ApprovalPromptCard } from '@/components/tools/shell/approvals/ApprovalPromptCard';
import { presentsSettledPetImportApproval } from '@/components/tools/shell/approvals/transcriptSettledApprovalPresentations';
import { readApprovalResultReceipt } from './references/approvalResultInput';
import { presentAutomaticCheckReason } from '@/components/tools/shell/approvals/approvalFailureOutcome';
import { readSessionReactionWakeMetaV1, type SessionReactionWakeMetaV1 } from '@happier-dev/protocol/sessions/messages/sessionReactionWakeV1';
import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import { formatSessionReactionWakeDisplayText } from './userMessageDisplayText';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { readSavedAutomationDraft, SavedAutomationDraft } from './references/AutomationDraftActionResultReference';
import { ApprovalCheckRunLink, readDeclinedApprovalCheckRunId } from '@/components/approvals/ApprovalAutomaticChecks';
import { buildMessageRouteId } from "@happier-dev/session-core/messages";
import { readUnsupportedContentMeta } from "@happier-dev/session-core/messages";
import {
  resolveUnsupportedContentPresentation,
  type UnsupportedContentPresentation,
} from "@happier-dev/session-core/messages";
import type { Option, OptionLongPressHandler } from '@/components/markdown/MarkdownView';
import { isCommittedMessageDiscarded } from "@/utils/sessions/discardedCommittedMessages";
import { presentNotDeliveredMessage } from "@/components/sessions/pending/pendingMessageVisualState";
import { shouldShowTranscriptRowActions, shouldShowTranscriptRowPinAction } from '@/components/sessions/transcript/transcriptRowActionVisibility';
import { MessageSelectionCheckbox } from '@/components/sessions/transcript/messageSelection/MessageSelectionCheckbox';
import { useOptionalTranscriptSelectionRow } from '@/components/sessions/transcript/messageSelection/TranscriptMessageSelectionContext';
import {
  resolveSelectableMessageText,
} from '@/components/sessions/transcript/messageSelection/resolveSelectableMessageText';
import { prepareTranscriptMessageBody, readableMessageText, readTranscriptAttachmentsMeta, resolveTranscriptMessageDisplayText } from '@/components/sessions/transcript/messageDisplayText';
import { renderStructuredMessage } from '@/components/sessions/transcript/structured/StructuredMessageBlock';
import { parseHappierMetaEnvelope } from './structured/happierMetaEnvelope';
import { VoiceAgentTurnV1Schema } from '@happier-dev/protocol/messages/structured/voiceAgentTurnV1';
import { ConversationTurnV1Schema, readConversationTurnOriginV1FromMessageMeta } from '@happier-dev/protocol/messages/structured/conversationTurnOriginV1';
import { hasToolCarriedStructuredResultCard } from '@/components/sessions/transcript/structured/structuredToolResultCards';
import { ForgeEvidenceInputCard } from '@/components/sessions/transcript/forgeEvidence/ForgeEvidenceInputCard';
import { readSessionInputForgeEvidenceV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { Text } from '@/components/ui/text/Text';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { readSessionHostOnboardingPresentationV1 } from '@happier-dev/protocol/sessions';
import { useMessageStructuredReferences } from '@/components/sessions/transcript/references/messageStructuredReferences';
import { useTranscriptNicknameTargets } from '@/components/sessions/transcript/references/TranscriptNicknameReferences';
import { StructuredReferencesRow } from '@/components/sessions/transcript/references/StructuredReferencesRow';
import { useMessageInlineReferences } from '@/components/sessions/transcript/references/useMessageInlineReferences';
import { ComposerAttachmentFallbackRow } from '@/components/sessions/transcript/composerAttachments/ComposerAttachmentFallbackRow';
import { ComposerExpressionRow } from '@/components/sessions/transcript/composerAttachments/ComposerExpressionRow';
import { useMessageComposerAttachments, useMessageComposerExpressions } from '@/components/sessions/transcript/composerAttachments/messageComposerAttachments';
import { useTranscriptMotion } from '@/components/sessions/transcript/motion/TranscriptMotionContext';
import { normalizeActivityPreviewText } from '@/activity/attention/buildActivityPreviewText';
import { ThinkingTimelineRow } from '@/components/sessions/transcript/thinking/ThinkingTimelineRow';
import { resolveThinkingFoldPresentation } from '@/components/sessions/transcript/thinking/thinkingFoldPresentation';
import { PeerMessageRow } from '@/components/sessions/transcript/peer/PeerMessageRow';
import { TranscriptEventRow, TranscriptFailureNotice, TranscriptFollowSourceNotice, TranscriptHostWakeNotice } from '@/components/sessions/transcript/events/TranscriptEventRow';
import { projectWorkerCardDelivery } from '@/components/sessions/transcript/events/followWorkerCardDelivery';
import type { FollowDeliveryProjectionV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowDeliveryProjectionV1';
import { isRuntimeIssueMessageMeta, readRuntimeIssueMessageMeta } from '@/components/sessions/transcript/events/runtimeIssueMessage';
import { useSessionListRuntimeDeadlineNowMs } from '@/hooks/session/sessionListRuntimeClock';
import { isUsageLimitedRuntimeIssue } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { nowServerMs } from '@/sync/runtime/time';
import { TurnFailureRecovery } from '@/components/sessions/transcript/events/TurnFailureRecovery';
import { TeamCredentialDenialRecovery } from '@/components/sessions/transcript/events/TeamCredentialDenialRecovery';
import { AgentAuthRequiredRecovery } from '@/components/sessions/transcript/events/AgentAuthRequiredRecovery';
import { isRuntimeIssueStatedByStartFailureNotice } from '@/components/sessions/startFailure/sessionStartFailureNotice';
import { useTranscriptRuntimeIssueRepeatCount } from '@/components/sessions/transcript/events/runtimeIssueRepeatProjection';
import { isAgentSentInput, isHostAuthoredInputMeta, isHostOnboardingInputMeta, readDiscussionInputOrigin, readHostDiscussionInputMeta, readHostFollowInputMeta } from '@/sync/domains/session/input/hostAuthoredInput';
import { useDiscussionTitles } from '@/components/discussions/useDiscussionTitles';
import type { AgentEvent } from "@happier-dev/session-core/raw";
import { useTranscriptMarkdownTextStyle } from '@/components/sessions/transcript/transcriptMarkdownTypography';
import { readTranscriptSessionMediaMeta } from '@/components/sessions/transcript/structured/happierMetaEnvelope';
import { SessionMediaInlineImages } from '@/components/sessions/media/SessionMediaInlineImages';
import { SessionMessageMedia, SessionMessagePicturesRow } from '@/components/sessions/media/SessionMessageMedia';
import { resolveMessageMediaComposition } from '@/components/sessions/media/messageMediaComposition';
import { readSessionMessageProvenance } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import type { TranscriptRollbackAction } from '@/sync/domains/sessionRollback/rollbackUiSupport';
import { CommittedMessageActions } from '@/components/sessions/transcript/messageActions/CommittedMessageActions';
import { useOpenDiscussionSecondOpinion } from '@/components/discussions/useOpenDiscussionSecondOpinion';
import { useDestinationPaneScopeId } from '@/components/appShell/workspace/DestinationInstanceHost';
import { createSessionPaneScopeId } from '@/components/sessions/panes/sessionPaneScopeId';
import type { DiscussionSecondOpinionSourceV1 } from '@happier-dev/protocol/discussions/secondOpinion';
import { RowActionRevealSlot } from '@/components/ui/lists/RowActionRevealSlot';
import { useCoarsePrimaryPointer, useRowActionHoverHost } from '@/components/sessions/transcript/messageActions/rowActionRevealHost';
import { useTranscriptRowTouchOpened } from '@/components/sessions/transcript/messageActions/transcriptRowTouchReveal';
import { resolveMessagePinAvailability } from '@/components/sessions/transcript/messageActions/resolveMessagePinAvailability';
import type { PersistedSessionMessagePinV1 } from "@happier-dev/session-core/pins";
import { resolveToolRowPinAction } from '@/components/sessions/transcript/toolCalls/ToolCallPinAction';
import { useClipboardWrite } from '@/hooks/ui/useClipboardWrite';
import { settingsDefaults } from '@/sync/domains/settings/settings';
import { StreamingTextContent } from '@/components/sessions/transcript/streaming/StreamingTextContent';
import { useStreamedAgentMessages } from '@/components/sessions/transcript/streaming/streamedAgentText';
import { readStreamSegmentMetaV1 } from "@happier-dev/session-core/reducer";
import { resolveTranscriptMessageServerId } from '@/components/sessions/transcript/source/resolveTranscriptMessageServerId';
import { useTranscriptFileLinks } from '@/components/sessions/transcript/useTranscriptFileLinks';
import {
  deriveTranscriptForkCommonForInteraction,
  type TranscriptForkCommon,
  type TranscriptMessageDisplayCommon,
  type TranscriptToolChromeCommon,
  type TranscriptMessageRouteCommon,
  resolveTranscriptToolRouteMessageId,
  useTranscriptSessionCommon,
} from '@/components/sessions/transcript/transcriptSessionCommon';
import type { TranscriptInteraction } from '@/utils/sessions/deriveTranscriptInteraction';
import { useStorage, useIsFollowedByUserTextMessage, useSessionDisplayNameSource, useSessionSelector } from '@/sync/domains/state/storage';
import type { StorageSubscriptionScope } from '@/sync/domains/state/storageSubscriptions';
import type { StorageState } from '@/sync/store/types';
import { TranscriptCollapsible } from '@/components/sessions/transcript/motion/TranscriptCollapsible';
import { MarkdownInteractiveOptionsFrameContext, type MarkdownInteractiveOptionsFrame } from '@/components/markdown/MarkdownBlockView';
import { mayHaveSuggestedReplies } from '@/components/sessions/transcript/suggestedReplies';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { createWorkflowInvocationRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { getSessionName } from '@/utils/sessions/sessionUtils';
import { TranscriptJumpAttention } from '@/components/sessions/transcript/navigation/TranscriptJumpHighlightOverlay';
import { useTranscriptMessageCursorFocused } from '@/components/sessions/transcript/messageCursor/transcriptMessageCursorStore';
import { normalizeSessionAddress } from '@/sync/domains/session/sessionAddress';
import { useManagerNoticeText } from './useManagerNoticeText';
import { isHostSentLocalId, readManagerNoticeLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { readExternalSessionInputProvenance } from '@/sync/domains/session/input/readExternalSessionInputProvenance';
import { UserMessageBubble, userMessageBubbleAlignerStyle } from './UserMessageBubble';

const EMPTY_FOLLOW_DELIVERY_BY_LOCAL_ID: ReadonlyMap<string, FollowDeliveryProjectionV1 | null> = new Map();
import { formatWithCachedDateTimeFormatter } from '@/utils/datetime/cachedIntlFormatters';
import { buildToolCallMessageRouteId, isRecoveredHistoryTranscriptObservation } from "@happier-dev/session-core/messages";
import type { TranscriptEventEmphasis } from '@/components/sessions/transcript/events/transcriptEventEmphasis';
import { Icon } from '@/components/ui/icons/Icon';
import { ReturnedAnswerQuote } from '@/components/sessions/transcript/returnedAnswer/ReturnedAnswerQuote';
import { readReturnedAnswer } from '@/sync/domains/session/input/returnedAnswer';
import { SessionAskRecord } from '@/components/sessions/transcript/askRecord/SessionAskRecord';
import { isSessionMessageInvocationAnchor, presentsAsSessionAskRecord } from '@/components/sessions/transcript/references/readSessionMessageInvocation';
import { Typography } from '@/constants/Typography';
import { SessionMessageAccountByline } from './SessionMessageAccountByline';
import type { ToolViewDisplaySettings } from '@/components/tools/shell/views/toolViewDisplaySettings';
import { TranscriptTurnChangesCard } from '@/components/sessions/files/turnChanges/TranscriptTurnChangesCard';
import { deriveToolMessageDisplay } from '@/components/sessions/transcript/toolCalls/deriveToolMessageDisplay';
import { projectReviewToolMessage, readReviewToolRunId } from '@/components/sessions/reviews/messages/projectReviewToolMessage';
import { useEnsureSidechainsLoaded } from '@/hooks/session/useEnsureSidechainsLoaded';
import { useTranscriptRowContentDemand } from '@/components/sessions/transcript/viewport/visibility/TranscriptRowContentDemand';
import { resolveToolTranscriptSidechainId } from '@/components/tools/shell/views/resolveToolTranscriptSidechainId';

const NO_AGENT_INLINE_PICTURES: ReadonlyArray<Readonly<{ path: string; numberKey: string }>> = Object.freeze([]);

// The jump-landing ring inherits the radius of the element it paints, so each
// archetype hands its own corner radius to the shared attention surface.
const TRANSCRIPT_MESSAGE_HIGHLIGHT_RADIUS = 12;
const TRANSCRIPT_AGENT_BLOCK_HIGHLIGHT_RADIUS = 16;
const TRANSCRIPT_EVENT_ROW_HIGHLIGHT_RADIUS = 10;

function shouldEnableFallbackTextNativeSelection(platformOS: typeof Platform.OS): boolean {
  return platformOS !== 'ios';
}

function resolveMessageUnsupportedContentPresentation(
  message: Message,
  debugInformationEnabled: boolean,
): UnsupportedContentPresentation | null {
  const kind = readUnsupportedContentMeta(message.meta);
  return kind ? resolveUnsupportedContentPresentation({ kind, debugInformationEnabled }) : null;
}

function shouldHideVoiceAgentTurnMessage(message: Message): boolean {
    if (message.kind !== 'user-text' && message.kind !== 'agent-text') return false;
    if (message.kind === 'user-text' && message.displayText !== undefined) return false;
    const prepared = prepareTranscriptMessageBody(message);
    return prepared.isVoiceAgentTurn && (prepared.text == null || prepared.text.trim().length === 0);
}

export function formatTranscriptMessageTimestamp(createdAt: number): string | null {
  if (!Number.isFinite(createdAt) || createdAt < 0) return null;
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return null;
  return formatWithCachedDateTimeFormatter(date, undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function RecoveredHistoryIndicator(props: Readonly<{ message: Message }>) {
  if (!isRecoveredHistoryTranscriptObservation(props.message)) return null;
  const label = t('message.recoveredHistory');
  const sourceTimestamp = props.message.sourceCreatedAt === undefined
    ? null
    : formatTranscriptMessageTimestamp(props.message.sourceCreatedAt);
  const accessibleText = sourceTimestamp ? `${label} · ${sourceTimestamp}` : label;
  return (
    <Text
      testID={`transcript-recovered-history:${props.message.id}`}
      accessibilityRole="text"
      accessibilityLabel={accessibleText}
      style={styles.recoveredHistoryIndicator}
    >
      {accessibleText}
    </Text>
  );
}

/**
 * The descriptive byline for one durable plugin-mediated message.
 *
 * `SessionMessageProvenanceV1` already carries the external sender and the
 * content provenance the mediating plugin stamped at `session.send`, so this
 * reads them rather than adding a plugin-specific byline: every plugin that
 * mediates an external conversation gets the same descriptive line.
 *
 * `forwarded` is not decoration. It changes WHO authored the message, so the
 * plain "From <sender>" wording would be a false statement about authorship.
 */
function readPluginMessageAttributionLabel(
  provenance: Readonly<{
    pluginId: string;
    displayNameSnapshot?: string;
    externalActor?: Readonly<{ kind: 'human' | 'bot'; displayNameSnapshot?: string }>;
    contentProvenance?: 'original' | 'forwarded' | 'viaBot';
  }>,
): string {
  const externalActor = provenance.externalActor;
  const source = provenance.displayNameSnapshot ?? readBundledPluginName(provenance.pluginId) ?? t('message.pluginAttributionSource');
  if (!externalActor) {
    return t('message.pluginAttribution', { pluginId: source });
  }
  const sender = externalActor.displayNameSnapshot
    ?? (externalActor.kind === 'bot'
      ? t('message.pluginAttributionExternalBot')
      : t('message.pluginAttributionExternalSender'));
  return provenance.contentProvenance === 'forwarded'
    ? t('message.pluginAttributionExternalForwarded', { sender, pluginId: source })
    : t('message.pluginAttributionExternal', { sender, pluginId: source });
}

function MessageProvenanceAttributionLabel(props: Readonly<{
  testID: string;
  label: string;
  /** A second origin on the same quiet line; each part truncates on its own so neither is lost at phone width. */
  detail?: string;
}>) {
  if (props.detail !== undefined) {
    return (
      <View
        testID={props.testID}
        accessibilityRole="text"
        accessibilityLabel={`${props.label} · ${props.detail}`}
        style={styles.messageProvenanceAttributionRow}
      >
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.messageProvenanceAttributionPart}>{props.label}</Text>
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.messageProvenanceAttributionPart}>{`\u00a0·\u00a0${props.detail}`}</Text>
      </View>
    );
  }
  return (
    <Text
      testID={props.testID}
      accessibilityRole="text"
      accessibilityLabel={props.label}
      numberOfLines={1}
      ellipsizeMode="tail"
      style={styles.messageProvenanceAttribution}
    >
      {props.label}
    </Text>
  );
}

// Senders already demanded by a mounted transcript, so every row a sender delivered shares one read.
const demandedProvenanceSenders = new WeakMap<object, Set<string>>();

/**
 * The byline of a message another Session produced: its name, or no name where this person
 * can't see it. An archived or never-opened sender is not held by
 * a cold view, so the exact by-id owner is asked once per distinct sender for this transcript: no
 * turns, no messages, and static/public transcripts never read.
 */
function useSessionProvenanceLabel(sourceSessionId: string, serverId?: string | null): string {
  const transcript = useOptionalSessionTranscriptSource();
  const source = useSessionDisplayNameSource(sourceSessionId, serverId);
  const held = source !== null;
  const homeServerId = serverId ?? transcript?.serverId ?? null;
  React.useEffect(() => {
    if (held || transcript?.kind !== 'app') return;
    const demanded = demandedProvenanceSenders.get(transcript) ?? new Set<string>();
    demandedProvenanceSenders.set(transcript, demanded);
    const key = `${homeServerId ?? ''}\u0000${sourceSessionId}`;
    if (demanded.has(key)) return;
    demanded.add(key);
    void sync.ensureSessionVisibleForMessageRoute(sourceSessionId, {
      ...(homeServerId ? { serverId: homeServerId } : {}), hydrateMessages: false, includeTurnsProjection: false,
    }).then((result) => {
      // A transient failure may be asked again by a later row; an unreadable sender keeps the generic name.
      if (result.kind === 'retryable_failure' || result.kind === 'awaiting_push') demanded.delete(key);
    }, () => { demanded.delete(key); });
  }, [held, homeServerId, sourceSessionId, transcript]);
  return source ? t('message.provenanceFrom', { source: getSessionName(source, serverId) }) : t('message.provenanceFromOtherSession');
}

function SessionMessageProvenanceAttribution(props: Readonly<{
  messageId: string;
  sourceSessionId: string;
  serverId?: string | null;
}>) {
  // Only Session-produced messages subscribe, and only to the fields that can
  // change the source title. The transcript Home qualifies the source identity.
  const label = useSessionProvenanceLabel(props.sourceSessionId, props.serverId);
  return (
    <MessageProvenanceAttributionLabel
      testID={`transcript-provenance-attribution:${props.messageId}`}
      label={label}
    />
  );
}

type WorkflowMessageProvenanceProps = Readonly<{
  messageId: string;
  runId: string;
  invocationRecordId: string;
  /** The step's visible number, stamped on the provenance by the host that ran it. */
  stepOrdinal?: string;
  serverId?: string | null;
  inline?: boolean;
}>;

const EMPTY_WORKFLOW_PROVENANCE_SCOPE: StorageSubscriptionScope = Object.freeze({});

function AppWorkflowMessageProvenanceAttribution(props: WorkflowMessageProvenanceProps) {
  const transcriptSource = useSessionTranscriptSource();
  const serverId = props.serverId ?? transcriptSource.serverId;
  const profileScope = useStorage((state) => state.profileScope);
  const inScope = !serverId || Boolean(profileScope
    && areServerProfileIdentifiersEquivalent(profileScope.serverId, serverId));
  const runKey = inScope ? workflowRunStoreKey(props.runId) : null;
  const runScope = React.useMemo<StorageSubscriptionScope>(
    () => (runKey
      ? {
          workflowRunsById: [runKey],
          ...(props.stepOrdinal === undefined ? { workflowRunInvocationsByRunId: [runKey] } : {}),
        }
      : EMPTY_WORKFLOW_PROVENANCE_SCOPE),
    [props.stepOrdinal, runKey],
  );
  // The transcript owner batches missing facts. Each chip reads only its exact title and authored
  // ordinal; unrelated Runs/invocations never repaint the message. A host-stamped number wins.
  const display = useStorage(
    useShallow(React.useCallback((state: StorageState) => {
      const run = runKey ? state.workflowRunsById[runKey] : undefined;
      return {
        known: run !== undefined,
        title: run?.metadata?.kind === 'available' ? run.metadata.value.title : null,
        stepOrdinal: props.stepOrdinal ?? (runKey
          ? state.workflowRunInvocationsByRunId[runKey]?.factsById[props.invocationRecordId]?.stepOrdinal : undefined),
      };
    }, [props.invocationRecordId, props.stepOrdinal, runKey])),
    runScope,
  );
  const { canOpen } = useTranscriptWorkflowRunAnswer(inScope ? props.runId : null, display.known);
  const source = display.title ?? t('message.provenanceWorkflow');
  const label = display.stepOrdinal === undefined
    ? t('message.provenanceFrom', { source })
    : t('sessionWork.scheduled.provenanceWorkflowStep', { source, step: display.stepOrdinal });
  const testID = `transcript-provenance-attribution:${props.messageId}`;
  if (!inScope || transcriptSource.navigate === null) {
    return <MessageProvenanceAttributionLabel testID={testID} label={label} />;
  }
  return <WorkflowMessageProvenanceChip {...props} label={label}
    onPress={canOpen ? () => transcriptSource.navigate?.(createWorkflowInvocationRoute(props.runId, props.invocationRecordId, serverId)) : undefined} />;
}

function WorkflowMessageProvenanceChip(props: WorkflowMessageProvenanceProps & Readonly<{ label: string; onPress?: () => void }>) {
  const { theme } = useUnistyles();
  return (
    <View style={props.inline ? styles.workflowProvenanceInline : styles.workflowProvenanceRow}>
      <HappierProvenanceChip
        testID={`transcript-provenance-attribution:${props.messageId}`}
        label={props.label}
        accessibilityLabel={props.label}
        onPress={props.onPress}
        // The chip owner draws the capsule ring; the transcript only supplies ink. It hangs from the
        // message's trailing edge (lab lane12-final `b-habit Q`): a quiet ring on the page, no fill.
        colors={{ foreground: theme.colors.text.secondary, background: 'transparent',
          border: theme.colors.border.default, focus: theme.colors.border.focus }}
        labelContent={<Text numberOfLines={1} ellipsizeMode="tail" style={styles.workflowProvenanceText}>{props.label}</Text>}
      />
    </View>
  );
}

export function WorkflowMessageProvenanceAttribution(props: WorkflowMessageProvenanceProps) {
  const source = useSessionTranscriptSource();
  // Static/public transcripts never subscribe to private Account Run content.
  return source.kind === 'app'
    ? <AppWorkflowMessageProvenanceAttribution {...props} />
    : props.inline ? <WorkflowMessageProvenanceChip {...props} label={props.stepOrdinal === undefined
      ? t('message.provenanceFrom', { source: t('message.provenanceWorkflow') })
      : t('sessionWork.scheduled.provenanceWorkflowStep', { source: t('message.provenanceWorkflow'), step: props.stepOrdinal })} />
    : <MessageProvenanceAttributionLabel
      testID={`transcript-provenance-attribution:${props.messageId}`}
      label={t('message.provenanceFrom', { source: t('message.provenanceWorkflow') })}
    />;
}

type DiscussionMessageProvenanceProps = Readonly<{
  messageId: string;
  discussionId: string;
  /** The Session that delivered it; absent when the viewer did, so the Discussion alone is named. */
  senderSessionId?: string | null;
  serverId?: string | null;
}>;

/** "From <Discussion>", or "From <sender> · <Discussion>" when another Session delivered it. */
function DiscussionProvenanceByline(props: Readonly<{ testID: string; senderLabel: string | null; discussion: string }>) {
  return props.senderLabel === null
    ? <MessageProvenanceAttributionLabel testID={props.testID} label={t('message.provenanceFrom', { source: props.discussion })} />
    : <MessageProvenanceAttributionLabel testID={props.testID}
      label={props.senderLabel} detail={props.discussion} />;
}

function useDiscussionProvenanceTitle(discussionId: string, serverId?: string | null): string {
  const transcriptSource = useSessionTranscriptSource();
  const homeServerId = serverId ?? transcriptSource.serverId;
  const address = React.useMemo(() => homeServerId ? { serverId: homeServerId } : null, [homeServerId]);
  const discussionIds = React.useMemo(() => [discussionId], [discussionId]);
  // The shared Discussion repository names it; an unknown title keeps the generic origin.
  return useDiscussionTitles({ address, discussionIds }).get(discussionId) ?? t('message.provenanceDiscussion');
}

function AppDiscussionMessageProvenanceAttribution(props: DiscussionMessageProvenanceProps) {
  const discussion = useDiscussionProvenanceTitle(props.discussionId, props.serverId);
  return (
    <DiscussionProvenanceByline testID={`transcript-provenance-attribution:${props.messageId}`} senderLabel={null} discussion={discussion} />
  );
}

function AppSessionDiscussionMessageProvenanceAttribution(props: DiscussionMessageProvenanceProps & Readonly<{ senderSessionId: string }>) {
  const sender = useSessionProvenanceLabel(props.senderSessionId, props.serverId);
  const discussion = useDiscussionProvenanceTitle(props.discussionId, props.serverId);
  return (
    <DiscussionProvenanceByline testID={`transcript-provenance-attribution:${props.messageId}`} senderLabel={sender} discussion={discussion} />
  );
}

/** A Discussion-delivered input always names the Discussion it came from. */
function DiscussionMessageProvenanceAttribution(props: DiscussionMessageProvenanceProps) {
  const source = useSessionTranscriptSource();
  // Static/public transcripts never subscribe to private Account Discussions.
  if (source.kind !== 'app') {
    return <DiscussionProvenanceByline testID={`transcript-provenance-attribution:${props.messageId}`}
      senderLabel={props.senderSessionId ? t('message.provenanceFromOtherSession') : null} discussion={t('message.provenanceDiscussion')} />;
  }
  return props.senderSessionId
    ? <AppSessionDiscussionMessageProvenanceAttribution {...props} senderSessionId={props.senderSessionId} />
    : <AppDiscussionMessageProvenanceAttribution {...props} />;
}

/** Names the producer of input its person did not type, on the committed message and while it still waits. */
export function MessageProvenanceAttribution(props: Readonly<{ message: Message; serverId?: string | null }>) {
  const provenance = React.useMemo(() => props.message.kind === 'user-text'
    ? readSessionMessageProvenance(props.message.meta, 'stored')
    : null, [props.message]);
  // Authenticated Account actors and descriptive producer provenance are
  // independent: producer metadata never invents or suppresses a human actor.
  // Input the person typed (in the app, the CLI or by voice) or a host relayed carries no origin label;
  // only a producer that is not the person (a Workflow, an Automation, a Session, a plugin) is named.
  const discussion = props.message.kind === 'user-text' ? readDiscussionInputOrigin(props.message.meta) : null;
  if (discussion) {
    return <DiscussionMessageProvenanceAttribution messageId={props.message.id}
      discussionId={discussion.discussionId} senderSessionId={discussion.senderSessionId} serverId={props.serverId} />;
  }
  if (!provenance || provenance.kind === 'host' || provenance.kind === 'happierApp'
    || provenance.kind === 'cli' || provenance.kind === 'voice') return null;
  // Words said to Voice are the person's own, whichever Voice service delivered them; "Spoken" beneath them says so.
  if (provenance.kind === 'pluginSession' && !provenance.externalActor
    && readConversationTurnOriginV1FromMessageMeta(props.message.meta)?.modality === 'voice') return null;
  if (provenance.kind === 'workflow_invocation') {
    return <WorkflowMessageProvenanceAttribution
      messageId={props.message.id}
      runId={provenance.runId}
      invocationRecordId={provenance.invocationRecordId}
      {...(provenance.stepOrdinal === undefined ? {} : { stepOrdinal: provenance.stepOrdinal })}
      serverId={props.serverId}
    />;
  }
  if (provenance.kind === 'happierSession') {
    return (
      <SessionMessageProvenanceAttribution
        messageId={props.message.id}
        sourceSessionId={provenance.sourceSessionId}
        serverId={props.serverId}
      />
    );
  }
  const label = provenance.kind === 'pluginSession'
    ? readPluginMessageAttributionLabel(provenance)
    : t('message.provenanceFrom', { source: t('message.provenanceAutomation') });
  return (
    <MessageProvenanceAttributionLabel
      testID={provenance.kind === 'pluginSession'
        ? `transcript-plugin-attribution:${props.message.id}`
        : `transcript-provenance-attribution:${props.message.id}`}
      label={label}
    />
  );
}

type TranscriptMessageTimestampDisplayMode = TranscriptMessageDisplayCommon['transcriptMessageTimestampDisplayMode'];
type SessionMessagePinToggleHandler = (pin: PersistedSessionMessagePinV1) => void;

function resolveTranscriptMessageSeq(message: Message): number | null {
  if (typeof message.seq !== 'number' || !Number.isFinite(message.seq)) return null;
  const normalized = Math.trunc(message.seq);
  return normalized >= 0 ? normalized : null;
}

function resolveTranscriptMessageBlockIndex(message: Message): number | null {
  if (typeof message.transcriptBlockIndex !== 'number' || !Number.isFinite(message.transcriptBlockIndex)) return null;
  const normalized = Math.trunc(message.transcriptBlockIndex);
  return normalized >= 0 ? normalized : null;
}

function buildMessageMarkdownRenderCacheKey(messageId: string, revision: number | null | undefined): string {
  const normalizedRevision = typeof revision === 'number' && Number.isFinite(revision)
    ? Math.trunc(revision)
    : 'legacy';
  return `${messageId}:${normalizedRevision}`;
}

/**
 * The quiet line under a message: its time, and for a spoken Voice turn what kind of turn it was
 * ("Spoken · 10:12", "Spoken aloud"). A Voice turn keeps its marker at rest, even when times show
 * only on hover.
 */
function resolveMessageMetaText(input: Readonly<{
  showTimestamp: boolean;
  createdAt: number;
  voiceTurnRole: 'user' | 'assistant' | null;
  meta: unknown;
}>): string | null {
  const time = input.showTimestamp ? formatTranscriptMessageTimestamp(input.createdAt) : null;
  if (!input.voiceTurnRole) return time;
  const envelope = parseHappierMetaEnvelope(input.meta);
  const schema = envelope?.kind === 'voice_agent_turn.v1' ? VoiceAgentTurnV1Schema
    : envelope?.kind === 'conversation_turn.v1' ? ConversationTurnV1Schema : null;
  const parsed = schema?.safeParse(envelope?.payload);
  const deviceDisplayName = parsed?.success ? parsed.data.deviceDisplayName?.trim() : null;
  const marker = t(input.voiceTurnRole === 'user' ? 'voiceMoments.spokenTurn'
    : deviceDisplayName ? 'voicePresence.title' : 'voiceMoments.spokenAloud');
  const provenance = deviceDisplayName ? `${marker} · ${deviceDisplayName}` : marker;
  return time ? `${provenance} · ${time}` : provenance;
}

function resolveMessageTimestampPresentation(input: {
  displayMode: TranscriptMessageTimestampDisplayMode;
  isWeb: boolean;
  showActions: boolean;
}): { showTimestamp: boolean; invertTimestampAndActions: boolean } {
  switch (input.displayMode) {
    case 'always':
      return { showTimestamp: true, invertTimestampAndActions: input.isWeb };
    case 'hover_web_always_mobile':
      return { showTimestamp: input.isWeb ? input.showActions : true, invertTimestampAndActions: false };
    case 'never':
      return { showTimestamp: false, invertTimestampAndActions: false };
    case 'hover_web_hidden_mobile':
    default:
      return { showTimestamp: input.isWeb ? input.showActions : false, invertTimestampAndActions: false };
  }
}

type MessageViewProps = {
  message: Message;
  metadata: Metadata | null;
  sessionId: string;
  serverId?: string | null;
  layoutContext?: 'transcript' | 'tool_calls_group';
  /** A containing turn header already renders the exact same attribution. */
  hideProvenanceAttribution?: boolean;
  forcePermissionPromptsInTranscript?: boolean;
  approvalRequests?: readonly OpenApprovalArtifactForSession[];
  activeThinkingMessageId?: string | null;
  thinkingExpanded?: boolean;
  thinkingGroupMessageIds?: readonly string[];
  getThinkingGroupMessageById?: (messageId: string) => Message | null;
  onThinkingExpandedChange?: (next: boolean) => void;
  getMessageById?: (id: string) => Message | null;
  rollbackAction?: TranscriptRollbackAction | null;
  messagePins?: readonly PersistedSessionMessagePinV1[];
  messageRevision?: number | null;
  onToggleMessagePin?: SessionMessagePinToggleHandler;
  onToggleToolPin?: SessionMessagePinToggleHandler;
  eventEmphasis?: TranscriptEventEmphasis;
  /** On the worker update that opens a context-only wake: how many updates woke the session. */
  hostWakeCount?: number;
  interaction?: TranscriptInteraction;
};

export const MessageView = React.memo(function MessageView(props: MessageViewProps) {
  const transcriptSessionCommon = useTranscriptSessionCommon();
  // Subscription width: this is a per-row hook, so a whole-record subscription made every
  // mounted row re-render on turn-lifecycle churn. `presence` was passed but
  // `deriveTranscriptInteractionFromSession` never reads it, so the narrow source drops it.
  const transcriptSource = useSessionTranscriptSource();
  const sessionInteraction = transcriptSource.useInteraction();
  return (
    <MessageViewWithSessionCommon
      {...props}
      interaction={props.interaction ?? sessionInteraction}
      forkCommon={transcriptSessionCommon.fork}
      messageDisplayCommon={transcriptSessionCommon.messageDisplay}
      toolChromeCommon={transcriptSessionCommon.toolChrome}
      toolRouteCommon={transcriptSessionCommon.toolRoute}
    />
  );
});

export const MessageViewWithSessionCommon = React.memo(function MessageViewWithSessionCommon(props: MessageViewProps & {
  forkCommon: TranscriptForkCommon;
  messageDisplayCommon: TranscriptMessageDisplayCommon;
  toolChromeCommon: TranscriptToolChromeCommon;
  toolRouteCommon: TranscriptMessageRouteCommon;
}) {
  const transcriptSource = useSessionTranscriptSource();
  const sourceInteraction = transcriptSource.useInteraction();
  const interaction = props.interaction ?? sourceInteraction;
  const canFork = interaction.canFork === true;
  const committedCanForkRef = React.useRef(canFork);
  React.useLayoutEffect(() => {
    committedCanForkRef.current = canFork;
  }, [canFork]);
  const isForkAllowed = React.useCallback(() => committedCanForkRef.current, []);
  const forkCommon = React.useMemo(
    () => deriveTranscriptForkCommonForInteraction(props.forkCommon, interaction),
    [interaction, props.forkCommon],
  );
  // Read at render time: the row stylesheet evaluates once, so a baked-in
  // `layout.maxWidth` would pin the transcript to whatever content-width mode was
  // active at first evaluation.
  const messageContentMaxWidthStyle = useLayoutMaxWidthStyle();
  const messageContentStyle = React.useMemo(
    () => [styles.messageContainer, messageContentMaxWidthStyle],
    [messageContentMaxWidthStyle],
  );
  // Recognized returns use the quote even when the host delivered the input.
  // Carry this one classification into rendering and attribution.
  const returnedAnswer = React.useMemo(() => readReturnedAnswer(props.message), [props.message]);
  if (shouldHideVoiceAgentTurnMessage(props.message)) return null;
  // Placeholders for content we could not render are dropped here rather than inside the message
  // blocks, so toggling developer diagnostics never changes the hook order of a mounted row.
  if (resolveMessageUnsupportedContentPresentation(
    props.message,
    props.messageDisplayCommon.debugInformationEnabled,
  ) === 'hidden') return null;
  const reactionWake = props.message.kind === 'user-text' ? readSessionReactionWakeMetaV1(props.message.meta) : null;
  const isHostSent = props.message.kind === 'user-text' && isHostSentLocalId(props.message.localId);
  const sentByAgent = props.message.kind === 'user-text' && isAgentSentInput(props.message);
  const isHostFollowInput = isHostSent || (props.message.kind === 'user-text' && !sentByAgent && isHostAuthoredInputMeta(props.message.meta));
  // An exact correlated card already presents this source. Otherwise keep the
  // admitted source visible, even when historical acceptance is unknown.
  if (props.message.kind === 'user-text' && !returnedAnswer
    && readHostFollowInputMeta(props.message.meta) && !props.hostWakeCount
    && props.message.localId && props.toolRouteCommon.followWorkerCardsByInputLocalId?.has(props.message.localId)) return null;
  return (
    <View style={messageContentStyle} renderToHardwareTextureAndroid={true}>
        <RecoveredHistoryIndicator message={props.message} />
        {/* A relayed Discussion message is written by the host's Account; its Discussion names the origin. */}
        {/* Host-sent words (a continuation) never announce the viewer, but another Account that sent them stays named. */}
        {props.message.kind === 'user-text' && !readHostFollowInputMeta(props.message.meta) && !reactionWake && !readHostDiscussionInputMeta(props.message.meta) && (
          <SessionMessageAccountByline
            messageId={props.message.id}
            actor={props.message.accountActor}
            viewerScope={props.messageDisplayCommon.accountActorViewerScope ?? null}
            hasOtherNamedCollaborator={!isHostFollowInput && props.messageDisplayCommon.hasOtherNamedCollaborator === true}
            sentByAgent={sentByAgent}
          />
        )}
        {!props.hideProvenanceAttribution && !returnedAnswer && <MessageProvenanceAttribution
          message={props.message}
          serverId={resolveTranscriptMessageServerId(props.sessionId, props.serverId, props.forkCommon.sessionForkSupportSource?.serverId)}
        />}
        <RenderBlock
          message={props.message}
          isHostFollowInput={isHostFollowInput}
          returnedAnswer={returnedAnswer}
          reactionWake={reactionWake}
          metadata={props.metadata}
          sessionId={props.sessionId}
          serverId={resolveTranscriptMessageServerId(props.sessionId, props.serverId, props.forkCommon.sessionForkSupportSource?.serverId)}
          layoutContext={props.layoutContext ?? 'transcript'}
          forcePermissionPromptsInTranscript={props.forcePermissionPromptsInTranscript}
          approvalRequests={props.approvalRequests}
          activeThinkingMessageId={props.activeThinkingMessageId ?? null}
          thinkingExpanded={props.thinkingExpanded}
          thinkingGroupMessageIds={props.thinkingGroupMessageIds}
          getThinkingGroupMessageById={props.getThinkingGroupMessageById}
          onThinkingExpandedChange={props.onThinkingExpandedChange}
          getMessageById={props.getMessageById}
          rollbackAction={props.rollbackAction}
          messagePins={props.messagePins}
          messageRevision={props.messageRevision}
          onToggleMessagePin={props.onToggleMessagePin}
          onToggleToolPin={props.onToggleToolPin}
          eventEmphasis={props.eventEmphasis}
          hostWakeCount={props.hostWakeCount}
          interaction={interaction}
          canFork={canFork}
          forkCommon={forkCommon}
          isForkAllowed={isForkAllowed}
          messageDisplayCommon={props.messageDisplayCommon}
          toolChromeCommon={props.toolChromeCommon}
          toolRouteCommon={props.toolRouteCommon}
        />
    </View>
  );
});

function ManagerNoticeRow(props: Readonly<{ message: UserTextMessage; sessionId: string; serverId?: string | null }>) {
  const displayText = useManagerNoticeText(props.message.localId, props.serverId);
  return <TranscriptTextNoticeRow {...props} displayText={displayText ?? undefined} />;
}

function HostOnboardingNotice(props: Readonly<{
  message: UserTextMessage; sessionId: string; serverId?: string | null; canSendMessages: boolean;
}>) {
  const source = useSessionTranscriptSource();
  const canSend = source.useInteraction().canSendMessages && props.canSendMessages && source.actions !== null;
  const facts = readSessionHostOnboardingPresentationV1(props.message.meta);
  const displayText = readableMessageText(props.message.text, props.message.meta);
  return <View style={styles.hostOnboarding}>
    <TranscriptTextNoticeRow message={props.message} sessionId={props.sessionId} serverId={props.serverId} displayText={displayText} />
    {facts?.firstTask ? <View style={styles.hostOnboardingTask}>
      <RoundButton testID="bot-template-first-task-chip" title={facts.firstTask} titleNumberOfLines="complete" style={styles.hostOnboardingTaskChip} size="small" display="secondary" disabled={!canSend}
        onPress={() => {
          if (!canSend || !source.actions || !facts.firstTask) return;
          fireAndForget(source.actions.submitMessage(facts.firstTask, { callerSurface: 'message_option' })
            .catch(error => { Modal.alert(t('common.error'), error instanceof Error ? error.message : t('errors.failedToSendMessage')); }),
          { tag: 'MessageView.firstTask' });
        }} />
    </View> : null}
  </View>;
}

// RenderBlock function that dispatches to the correct component based on message kind
function RenderBlock(props: {
  reactionWake: SessionReactionWakeMetaV1 | null;
  isHostFollowInput: boolean;
  returnedAnswer: ReturnType<typeof readReturnedAnswer>;
  message: Message;
  metadata: Metadata | null;
  sessionId: string;
  serverId?: string | null;
  layoutContext: 'transcript' | 'tool_calls_group';
  forcePermissionPromptsInTranscript?: boolean;
  approvalRequests?: readonly OpenApprovalArtifactForSession[];
  activeThinkingMessageId: string | null;
  thinkingExpanded?: boolean;
  thinkingGroupMessageIds?: readonly string[];
  getThinkingGroupMessageById?: (messageId: string) => Message | null;
  onThinkingExpandedChange?: (next: boolean) => void;
  getMessageById?: (id: string) => Message | null;
  interaction: TranscriptInteraction;
  canFork: boolean;
  rollbackAction?: TranscriptRollbackAction | null;
  messagePins?: readonly PersistedSessionMessagePinV1[];
  messageRevision?: number | null;
  onToggleMessagePin?: SessionMessagePinToggleHandler;
  onToggleToolPin?: SessionMessagePinToggleHandler;
  eventEmphasis?: TranscriptEventEmphasis;
  hostWakeCount?: number;
  forkCommon: TranscriptForkCommon;
  isForkAllowed: () => boolean;
  messageDisplayCommon: TranscriptMessageDisplayCommon;
  toolChromeCommon: TranscriptToolChromeCommon;
  toolRouteCommon: TranscriptMessageRouteCommon;
}): React.ReactElement | null {
  const transcriptSource = useSessionTranscriptSource();
  switch (props.message.kind) {
    case 'user-text': {
      const reaction = !props.returnedAnswer ? props.reactionWake : null;
      if (reaction) {
        const { target, quote } = reaction;
        const viewerScope = props.messageDisplayCommon.accountActorViewerScope;
        return <TranscriptTextNoticeRow message={props.message} sessionId={props.sessionId} serverId={props.serverId}
          accountActorViewerScope={viewerScope}
          displayText={target ? formatSessionReactionWakeDisplayText({ ...reaction, quote: undefined }, props.message.accountActor, viewerScope) : undefined}
          footer={<>
            {target ? <TranscriptReactionTargetLink sessionId={props.sessionId} serverId={props.serverId}
              target={target} quote={quote} /> : null}
            {props.message.reactionWithdrawn === true ? <Text>{t('committedMessageActions.reactionRemoved')}</Text> : null}
          </>} />;
      }
      if (props.isHostFollowInput && !props.returnedAnswer) {
        if (isHostOnboardingInputMeta(props.message.meta)) {
          return <HostOnboardingNotice message={props.message} sessionId={props.sessionId} serverId={props.serverId}
            canSendMessages={props.interaction.canSendMessages === true} />;
        }
        const followInput = readHostFollowInputMeta(props.message.meta);
        if (followInput) {
          return <>
            {props.hostWakeCount ? <TranscriptHostWakeNotice count={props.hostWakeCount} /> : null}
            <TranscriptFollowSourceNotice followInput={followInput} sessionId={props.sessionId}
              serverId={props.serverId} messageId={props.message.id} createdAt={props.message.createdAt} />
          </>;
        }
        if (readManagerNoticeLocalId(props.message.localId)) {
          return <ManagerNoticeRow message={props.message} sessionId={props.sessionId} serverId={props.serverId} />;
        }
        const receipt = readApprovalResultReceipt(props.message, presentAutomaticCheckReason);
        if (receipt && 'workflowTriggerResult' in receipt && receipt.workflowTriggerResult !== undefined) {
          const draft = readSavedAutomationDraft(receipt.workflowTriggerResult);
          if (draft) return <SavedAutomationDraft draft={draft} serverId={props.serverId ?? undefined} />;
        }
        const request = receipt ? selectDeliveredTranscriptApprovalRequest(props.approvalRequests, receipt.artifactId) : undefined;
        return <TranscriptTextNoticeRow message={props.message} sessionId={props.sessionId} serverId={props.serverId}
          displayText={receipt?.text}
          declinedCheckRunId={receipt?.status === 'rejected' && request ? readDeclinedApprovalCheckRunId(request.approval) : null}
          approvalReceipt={request && presentsSettledPetImportApproval(request.approval) ? request : undefined} />;
      }
      return (
        <UserTextBlock
          message={props.message}
          returnedAnswer={props.returnedAnswer}
          metadata={props.metadata}
          sessionId={props.sessionId}
          serverId={props.toolChromeCommon.serverId}
          interaction={props.interaction}
          canSendMessages={props.interaction.canSendMessages === true}
          canOpenFiles={props.interaction.canOpenFiles === true}
          canPreviewMedia={props.interaction.canPreviewMedia === true}
          canFork={props.canFork}
          rollbackAction={props.rollbackAction}
          messagePins={props.messagePins}
          messageRevision={props.messageRevision}
          onToggleMessagePin={props.onToggleMessagePin}
          forkCommon={props.forkCommon}
          isForkAllowed={props.isForkAllowed}
          messageDisplayCommon={props.messageDisplayCommon}
        />
      );

    }

    case 'agent-text':
      if (!props.message.isThinking && isRuntimeIssueMessageMeta(props.message.meta)) {
        return <TranscriptTextNoticeRow message={props.message} sessionId={props.sessionId} serverId={props.serverId} tone="failure" />;
      }
      return (
        <AgentTextBlock
          message={props.message}
          metadata={props.metadata}
          sessionId={props.sessionId}
          serverId={props.toolChromeCommon.serverId}
          interaction={props.interaction}
          canSendMessages={props.interaction.canSendMessages === true}
          canOpenFiles={props.interaction.canOpenFiles === true}
          canPreviewMedia={props.interaction.canPreviewMedia === true}
          canFork={props.canFork}
          activeThinkingMessageId={props.activeThinkingMessageId}
          thinkingExpanded={props.thinkingExpanded}
          thinkingGroupMessageIds={props.thinkingGroupMessageIds}
          getThinkingGroupMessageById={props.getThinkingGroupMessageById}
          onThinkingExpandedChange={props.onThinkingExpandedChange}
          rollbackAction={props.rollbackAction}
          messagePins={props.messagePins}
          messageRevision={props.messageRevision}
          onToggleMessagePin={props.onToggleMessagePin}
          forkCommon={props.forkCommon}
          isForkAllowed={props.isForkAllowed}
          messageDisplayCommon={props.messageDisplayCommon}
          toolDisplaySettings={props.toolChromeCommon.toolDisplaySettings}
        />
      );

    case 'tool-call':
      return <ToolCallBlock
        message={props.message}
        metadata={props.metadata}
        sessionId={props.sessionId}
        layoutContext={props.layoutContext}
        forcePermissionPromptsInTranscript={props.forcePermissionPromptsInTranscript}
        approvalRequests={props.approvalRequests}
        activeThinkingMessageId={props.activeThinkingMessageId}
        getMessageById={props.getMessageById}
        interaction={props.interaction}
        rollbackAction={props.rollbackAction}
        messagePins={props.messagePins}
        onToggleToolPin={props.onToggleToolPin}
        messageDisplayCommon={props.messageDisplayCommon}
        toolChromeCommon={props.toolChromeCommon}
        toolRouteCommon={props.toolRouteCommon}
      />;

    case 'agent-event':
      // A composer Ask or Send is one record in the asker's own transcript (its text, targets and results).
      if (isSessionMessageInvocationAnchor(props.message)) {
        return <SessionAskRecord message={props.message} sessionId={props.sessionId}
          serverId={props.toolChromeCommon.serverId ?? props.serverId ?? null} />;
      }
      return (
        <TranscriptJumpAttention
          sessionAddress={transcriptSource.sessionId === props.sessionId ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null}
          routeMessageId={buildMessageRouteId(props.message)}
          seq={resolveTranscriptMessageSeq(props.message)}
          radius={TRANSCRIPT_EVENT_ROW_HIGHLIGHT_RADIUS}
          style={styles.eventHighlightSurface}
        >
          <TranscriptEventRow
            event={props.message.event}
            followDeliveryProjection={props.message.event.type === 'worker-update'
              ? projectWorkerCardDelivery({ ...props.message.event,
                  ownProjection: props.message.followDeliveryProjection },
                  props.toolRouteCommon.followDeliveryByLocalId ?? EMPTY_FOLLOW_DELIVERY_BY_LOCAL_ID)
              : props.message.followDeliveryProjection}
            messageId={props.message.id}
            localId={props.message.localId}
            sessionId={props.sessionId}
            serverId={props.serverId}
            emphasis={props.eventEmphasis}
            hostWakeCount={props.hostWakeCount}
            createdAt={props.message.createdAt}
            navigationEnabled={props.interaction.permissionDisabledReason !== 'public' && transcriptSource.navigate !== null}
          />
        </TranscriptJumpAttention>
      );


    default:
      // Exhaustive check - TypeScript will error if we miss a case
      const _exhaustive: never = props.message;
      throw new Error(`Unknown message kind: ${_exhaustive}`);
  }
}

function TranscriptReactionTargetLink(props: Readonly<{
  sessionId: string; serverId?: string | null; target: NonNullable<SessionReactionWakeMetaV1['target']>; quote?: string;
}>) {
  const { navigate, serverId: sourceServerId } = useSessionTranscriptSource();
  const { messageId, seq, createdAt } = props.target;
  const timestamp = createdAt === undefined ? null : formatTranscriptMessageTimestamp(createdAt);
  const href = buildScopedSessionRouteHref({
    sessionId: props.sessionId,
    serverId: props.serverId ?? sourceServerId,
    ...(seq ? { query: { jumpSeq: seq } } : { messageId }),
  });
  return <>
    {navigate ? <TextLinkButton label={props.quote ?? t('common.open')} presentation="inline" size="meta" testID="transcript-reaction-open-target"
      onPress={() => navigate(href)} /> : props.quote ? <Text>{props.quote}</Text> : null}
    {timestamp ? <Text>{timestamp}</Text> : null}
  </>;
}

/** Host notices reuse the event row without changing the persisted agent-input role. */
function TranscriptTextNoticeRow(props: Readonly<{
  message: AgentTextMessage | UserTextMessage;
  sessionId: string;
  serverId?: string | null;
  tone?: 'failure';
  accountActorViewerScope?: TranscriptMessageDisplayCommon['accountActorViewerScope'];
  displayText?: string;
  approvalReceipt?: OpenApprovalArtifactForSession;
  declinedCheckRunId?: string | null;
  footer?: React.ReactNode;
}>) {
  const transcriptSource = useSessionTranscriptSource();
  const find = useTranscriptFindRow(props.message.id);
  const findSourceRanges = find?.blocks.find((block) => block.id === 'text')?.sourceRanges;
  const repeatCount = useTranscriptRuntimeIssueRepeatCount(props.message.id);
  const sessionRestart = transcriptSource.useSessionRestart?.();
  const runtimeIssue = props.tone === 'failure' && props.message.kind === 'agent-text' ? readRuntimeIssueMessageMeta(props.message.meta) : null;
  const resetAtMs = isUsageLimitedRuntimeIssue(runtimeIssue) ? runtimeIssue.usageLimit?.resetAtMs ?? null : null;
  const serverOffsetMs = resetAtMs === null ? 0 : nowServerMs() - Date.now();
  const localResetAtMs = resetAtMs === null ? null : resetAtMs - serverOffsetMs;
  const readResetWake = React.useCallback((now: number) =>
    localResetAtMs !== null && localResetAtMs > now ? localResetAtMs : null, [localResetAtMs]);
  const localNowMs = useSessionListRuntimeDeadlineNowMs(readResetWake, localResetAtMs !== null && localResetAtMs > Date.now());
  // The row reads what Find and copy read: the display owner's text (a decided approval reads as its receipt).
  const messageText = props.displayText ?? resolveTranscriptMessageDisplayText(props.message, {
    accountActorViewerScope: props.accountActorViewerScope,
    sessionRestart,
    nowMs: localNowMs + serverOffsetMs,
  }).text ?? '';
  // One row stands for a run of identical failures; the suffix keeps Find's ranges over the text intact.
  const displayText = repeatCount === null ? messageText
    : `${messageText} · ${t('session.transcriptFailureRepeated', { count: repeatCount })}`;
  const event = React.useMemo<AgentEvent>(() => ({ type: 'message', message: displayText }), [displayText]);
  const sessionAddress = transcriptSource.sessionId === props.sessionId ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null;
  // Recovery sits below the display text that Find and copy read.
  const recovery = runtimeIssue?.source === 'team_credential'
    ? <TeamCredentialDenialRecovery issue={runtimeIssue} address={sessionAddress} />
    : runtimeIssue?.source === 'auth_error' ? <AgentAuthRequiredRecovery issue={runtimeIssue} /> : runtimeIssue?.failureCause?.phase === 'turn' ? <TurnFailureRecovery issue={runtimeIssue} address={sessionAddress} /> : null;
  // A start failure is said once, by the composer notice (with its action and Details) while it stands;
  // the row reads as history once the Session recovers.
  const statedByStartFailureNotice = useSessionSelector(props.sessionId, props.serverId, (session) => (
    runtimeIssue !== null && session !== null && isRuntimeIssueStatedByStartFailureNotice(runtimeIssue, {
      issue: session.lastRuntimeIssue, sessionActive: session.active === true,
      permissionModeUpdatedAt: session.permissionModeUpdatedAt, modelModeUpdatedAt: session.modelModeUpdatedAt,
    })));
  if (statedByStartFailureNotice) return null;
  return (
    <TranscriptJumpAttention
      sessionAddress={sessionAddress}
      routeMessageId={buildMessageRouteId(props.message)}
      seq={resolveTranscriptMessageSeq(props.message)}
      radius={TRANSCRIPT_EVENT_ROW_HIGHLIGHT_RADIUS}
      style={styles.eventHighlightSurface}
    >
      {props.approvalReceipt ? (
        <ApprovalPromptCard chrome="inline" artifact={props.approvalReceipt.artifact} approval={props.approvalReceipt.approval}
          sessionId={props.sessionId} />
      ) : props.tone === 'failure' ? (
        // Every typed failure keeps its raw cause one press away (Details), under any recovery it offers.
        <TranscriptFailureNotice text={displayText} findSourceRanges={findSourceRanges} issue={runtimeIssue} recovery={recovery}
          agentText={props.message.text === messageText ? null : props.message.text} />
      ) : (
        <TranscriptEventRow
          event={event}
          findSourceRanges={findSourceRanges}
          messageId={props.message.id}
          sessionId={props.sessionId}
          serverId={props.serverId}
          createdAt={props.message.createdAt}
          footer={props.declinedCheckRunId ? <ApprovalCheckRunLink
            runId={props.declinedCheckRunId} serverId={props.serverId ?? transcriptSource.serverId}
            onOpenRoute={transcriptSource.navigate} testID="transcript-approval-result-open-run"
          /> : props.footer}
        />
      )}
    </TranscriptJumpAttention>
  );
}

function UserTextBlock(props: {
  message: UserTextMessage;
  returnedAnswer: ReturnType<typeof readReturnedAnswer>;
  metadata: Metadata | null;
  sessionId: string;
  serverId?: string | null;
  interaction: TranscriptInteraction;
  canSendMessages: boolean;
  canOpenFiles: boolean;
  canPreviewMedia: boolean;
  canFork: boolean;
  rollbackAction?: TranscriptRollbackAction | null;
  messagePins?: readonly PersistedSessionMessagePinV1[];
  messageRevision?: number | null;
  onToggleMessagePin?: SessionMessagePinToggleHandler;
  forkCommon: TranscriptForkCommon;
  isForkAllowed: () => boolean;
  messageDisplayCommon: TranscriptMessageDisplayCommon;
}) {
  const transcriptTextStyle = useTranscriptMarkdownTextStyle();
  const find = useTranscriptFindRow(props.message.id);
  const findActive = useTranscriptFindActive();
  const findSourceRanges = find?.blocks.find((block) => block.id === 'text')?.sourceRanges;
  const { isHovered: isMessageHovered, hoverProps } = useRowActionHoverHost();
  const [isActionRowFocused, setIsActionRowFocused] = React.useState(false);
  const handleActionsFocus = React.useCallback(() => setIsActionRowFocused(true), []);
  const handleActionsBlur = React.useCallback(() => setIsActionRowFocused(false), []);
  const isWeb = Platform.OS === 'web';
	  const transcriptSource = useSessionTranscriptSource();
  const cursorAddress = React.useMemo(() => transcriptSource.sessionId === props.sessionId
    ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null, [transcriptSource.sessionId, transcriptSource.serverId, props.sessionId]);
  const cursorFocused = useTranscriptMessageCursorFocused(cursorAddress, buildMessageRouteId(props.message));
  const writeClipboard = useClipboardWrite(props.serverId ?? transcriptSource.serverId);
  const sourceCanSendMessages = transcriptSource.useInteraction().canSendMessages;
	  const isDiscarded = isCommittedMessageDiscarded(props.metadata, props.message.localId);
  const undeliveredLabel = isDiscarded ? t('message.discarded') : presentNotDeliveredMessage(props.message);
  const { canOpen: canOpenWorkspaceFileLinks, onJumpToAnchor: handleJumpToAnchor, onMarkdownLinkPress: handleMarkdownLinkPress, openPath: handleOpenAttachmentPath } = useTranscriptFileLinks({
    sessionId: props.sessionId, serverId: props.serverId, canOpenFiles: props.canOpenFiles,
    workspacePath: props.messageDisplayCommon.workspacePath,
    homeDir: props.metadata?.homeDir,
    routeMessageId: buildMessageRouteId(props.message), seq: resolveTranscriptMessageSeq(props.message),
  });

  const messageDisplay = React.useMemo(() => resolveTranscriptMessageDisplayText(props.message, {
    debugInformationEnabled: props.messageDisplayCommon.debugInformationEnabled,
    preserveInlineReferences: true,
  }), [props.message, props.messageDisplayCommon.debugInformationEnabled]);
  const isVoiceAgentTurn = messageDisplay.isVoiceAgentTurn;
  // An answer another session returned here is quoted as information, not drawn as the person's bubble.
  const returnedAnswer = props.returnedAnswer;
  const externalInput = React.useMemo(
    () => readExternalSessionInputProvenance(props.message.meta),
    [props.message.meta],
  );
  const externalLabel = externalInput === null ? undefined : t('message.externalInput');

  // Outside evidence delivered to the agent (a PR update, a CI failure) is drawn from its structured metadata
  // (D-I12), as a standalone card instead of the rendered prompt in a bubble.
  const forgeEvidence = React.useMemo(() => readSessionInputForgeEvidenceV1(props.message.meta), [props.message.meta]);
  // Row-local hover/focus state must not re-admit the message's structured content.
  const structuredNode = React.useMemo(() => forgeEvidence !== null
    ? <ForgeEvidenceInputCard evidence={forgeEvidence} testID={`transcript-forge-evidence:${props.message.id}`} sessionId={props.sessionId} serverId={props.serverId} />
    : renderStructuredMessage({
	    message: props.message,
	    sessionId: props.sessionId,
        serverId: props.serverId,
        interaction: props.interaction,
	    onJumpToAnchor: handleJumpToAnchor,
	    debugInformationEnabled: props.messageDisplayCommon.debugInformationEnabled,
	  }), [forgeEvidence, props.message, props.sessionId, props.serverId, props.interaction, handleJumpToAnchor,
    props.messageDisplayCommon.debugInformationEnabled]);
  const sessionMediaMeta = React.useMemo(() => readTranscriptSessionMediaMeta(props.message.meta), [props.message.meta]);
  const isStructuredOnly = structuredNode != null;

  const attachmentsMeta = React.useMemo(() => readTranscriptAttachmentsMeta(props.message.meta), [props.message.meta]);

  const unsupportedContentMeta = React.useMemo(
    () => readUnsupportedContentMeta(props.message.meta),
    [props.message.meta],
  );
  const unsupportedContentText = messageDisplay.unsupportedContentText;
  const markdownText = messageDisplay.text;
  const renderedMarkdownText = markdownText ?? props.message.displayText ?? props.message.text;
  const passageSource = React.useMemo(() => resolveTranscriptPassageSource({ message: props.message,
    sessionId: props.sessionId, serverId: props.serverId ?? transcriptSource.serverId,
    canSendMessages: transcriptSource.kind === 'app' && props.canSendMessages && sourceCanSendMessages,
    discarded: isDiscarded, structured: isStructuredOnly || unsupportedContentMeta != null,
    text: renderedMarkdownText,
  }), [props.message, props.sessionId, props.serverId, transcriptSource.serverId, transcriptSource.kind,
    props.canSendMessages, sourceCanSendMessages, isDiscarded, isStructuredOnly, unsupportedContentMeta, renderedMarkdownText]);

  const nicknameTargets = useTranscriptNicknameTargets();
  const structuredReferenceProjection = useMessageStructuredReferences({
    message: props.message,
    meta: props.message.meta,
    text: renderedMarkdownText,
    ownSessionId: props.sessionId,
    nicknameTargets,
  });
  const userFindRanges = React.useMemo(() => structuredReferenceProjection.projectFindRange
    ? findSourceRanges?.map(structuredReferenceProjection.projectFindRange)
    : findSourceRanges, [findSourceRanges, structuredReferenceProjection]);
  const structuredReferences = structuredReferenceProjection.row;
  const composerAttachments = useMessageComposerAttachments(props.message.meta, isStructuredOnly ? undefined : structuredReferenceProjection.inline);
  const composerExpressions = useMessageComposerExpressions(props.message.meta, isStructuredOnly ? undefined : structuredReferenceProjection.inline);
  // D5: a message composed with inline references shows its pictures numbered above the text and
  // its chips in place; a legacy (0.2) message keeps today's composition. The queued row decides it
  // through the same owner.
  const { inlineComposition, pictureKeys: inlinePictureKeys } = React.useMemo(() => resolveMessageMediaComposition({
    attachments: attachmentsMeta, sessionMedia: sessionMediaMeta, references: structuredReferenceProjection,
  }), [attachmentsMeta, sessionMediaMeta, structuredReferenceProjection]);
  const { inlineReferences, pictures: inlinePictures } = useMessageInlineReferences({
    projection: structuredReferenceProjection,
    pictures: inlinePictureKeys,
    serverId: props.serverId,
    openPath: handleOpenAttachmentPath,
  });

  const handleOptionPress = React.useCallback((option: Option) => {
    fireAndForget((async () => {
      try {
        if (!props.canSendMessages || !sourceCanSendMessages || transcriptSource.actions === null) {
          Modal.alert(t('session.sharing.viewOnly'), t('session.sharing.noEditPermission'));
          return;
        }
        await transcriptSource.actions.submitMessage(option.title, {
          callerSurface: 'message_option',
        });
      } catch (e) {
        Modal.alert(t('common.error'), e instanceof Error ? e.message : t('errors.failedToSendMessage'));
      }
    })(), { tag: 'MessageView.handleOptionPress.userMessage' });
  }, [props.canSendMessages, props.sessionId, sourceCanSendMessages, transcriptSource.actions]);
  const handleOptionLongPress = React.useCallback<OptionLongPressHandler>(async (option) => {
    const ok = await writeClipboard(option.title);
    if (!ok) {
      Modal.alert(t('common.error'), t('items.failedToCopyToClipboard'));
      return false;
    }
    return true;
  }, [writeClipboard]);

  const selectableMessage = React.useMemo(() => {
    if (isDiscarded) return null;
    const base = resolveSelectableMessageText({
      message: props.message,
      isStructuredOnly,
      hasAttachmentBlockToStrip: attachmentsMeta != null,
    });
    return base && unsupportedContentText != null ? { ...base, text: unsupportedContentText } : base;
  }, [attachmentsMeta, isDiscarded, isStructuredOnly, props.message, props.messageRevision, unsupportedContentText]);
  const selectionEnabled = props.messageDisplayCommon.transcriptMessageSelectionEnabled === true && selectableMessage != null;
  const selectionRow = useOptionalTranscriptSelectionRow(props.message.id);
  const selectionModeActionsVisible = selectionEnabled && selectionRow.isSelectionMode;
  const messagePinAvailability = React.useMemo(() => resolveMessagePinAvailability({
    sessionId: props.sessionId,
    seq: resolveTranscriptMessageSeq(props.message),
    transcriptBlockIndex: resolveTranscriptMessageBlockIndex(props.message),
    routeMessageId: buildMessageRouteId(props.message),
    role: 'user',
    pins: props.messagePins ?? [],
    pinActionEnabled: props.messageDisplayCommon.transcriptMessagePinActionEnabled,
  }), [props.message, props.messagePins, props.sessionId, props.messageDisplayCommon.transcriptMessagePinActionEnabled]);
  const coarsePrimaryPointer = useCoarsePrimaryPointer();
  // A touch host (native, coarse-pointer web) opens this message's timestamp and actions by tap or long-press.
  const touchRevealKey = Platform.OS !== 'web' || coarsePrimaryPointer ? props.message.id : null;
  const touchOpened = useTranscriptRowTouchOpened(props.message.id);
  const rowActionVisibilityInput = {
    platformOS: Platform.OS,
    isRowHovered: isMessageHovered,
    isRowFocused: isActionRowFocused || cursorFocused,
    coarsePrimaryPointer,
    selectionModeActive: selectionModeActionsVisible,
    touchOpened,
  } as const;
  const hasPinButton = props.onToggleMessagePin != null && messagePinAvailability.status === 'available';
  const showMessageActions = shouldShowTranscriptRowActions(rowActionVisibilityInput);
  const showPinButton = hasPinButton && shouldShowTranscriptRowPinAction({
    ...rowActionVisibilityInput,
    pinned: messagePinAvailability.status === 'available' && messagePinAvailability.pinned,
  });
  const copyText = selectableMessage?.text ?? (isStructuredOnly ? props.message.text : (markdownText ?? props.message.displayText ?? props.message.text));
  const timestampPresentation = resolveMessageTimestampPresentation({
    displayMode: props.messageDisplayCommon.transcriptMessageTimestampDisplayMode,
    isWeb,
    showActions: showMessageActions,
  });
  const timestampText = resolveMessageMetaText({
    showTimestamp: timestampPresentation.showTimestamp,
    createdAt: props.message.createdAt,
    voiceTurnRole: messageDisplay.isVoiceAgentTurn ? 'user' : null,
    meta: props.message.meta,
  });
  // A Voice turn's marker carries the Voice planet, as the conversation's other Voice lines do.
  const timestampGlyph = messageDisplay.isVoiceAgentTurn ? 'planet' as const : undefined;


  if (isVoiceAgentTurn && (markdownText == null || markdownText.trim().length === 0)) {
    return null;
  }

  // Structured user messages should render as standalone blocks (tool-card style),
  // not inside a chat bubble background, and without echoing displayText fallback.
  if (isStructuredOnly) {
    return (
      <CommittedMessageActions
      message={props.message} sessionId={props.sessionId} serverId={props.serverId}
      selectableText={selectableMessage} copyText={copyText} isStructuredOnly={isStructuredOnly} hasUnsupportedContent={unsupportedContentMeta != null}
      canFork={props.canFork} forkCommon={props.forkCommon} isForkAllowed={props.isForkAllowed}
      settings={props.messageDisplayCommon} rollbackAction={props.rollbackAction}
      messagePins={props.messagePins} onToggleMessagePin={props.onToggleMessagePin}
      showActions={showMessageActions} showPinAction={showPinButton}
      timestampText={timestampText} timestampGlyph={timestampGlyph} invertTimestampAndActions={timestampPresentation.invertTimestampAndActions}
      onActionsFocus={handleActionsFocus} onActionsBlur={handleActionsBlur}
      hoverProps={hoverProps}
      touchRevealKey={touchRevealKey}
      cursorFocused={cursorFocused}
>
      {(actionsRow) => (
        <View
          collapsable={false}
          style={styles.structuredUserMessageContainer}
        >
          {selectionEnabled && selectableMessage ? (
            <MessageSelectionCheckbox
              messageId={props.message.id}
              role={selectableMessage.role}
              previewText={selectableMessage.text}
              testID={`transcript-message-select-checkbox:${props.message.id}`}
              edge="inset"
            />
          ) : null}
          <TranscriptJumpAttention
            sessionAddress={transcriptSource.sessionId === props.sessionId ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null}
            routeMessageId={buildMessageRouteId(props.message)}
            seq={resolveTranscriptMessageSeq(props.message)}
            radius={TRANSCRIPT_MESSAGE_HIGHLIGHT_RADIUS}
            cursorFocused={cursorFocused}
            style={styles.structuredUserMessageContent}
          >
            {structuredNode}
            <SessionMessageMedia
              sessionId={props.sessionId}
              attachments={attachmentsMeta}
              sessionMedia={sessionMediaMeta}
              onOpenPath={handleOpenAttachmentPath}
              canOpenFiles={props.canOpenFiles}
              canPreviewMedia={props.canPreviewMedia}
            />
            <ComposerAttachmentFallbackRow
              messageId={props.message.id}
              attachments={composerAttachments}
            />
            <ComposerExpressionRow
              sessionId={props.sessionId}
              serverId={props.serverId}
              messageId={props.message.id}
              expressions={composerExpressions}
            />
            {structuredReferences.length > 0 ? (
              <StructuredReferencesRow
                sessionId={props.sessionId}
                serverId={props.serverId ?? props.forkCommon.sessionForkSupportSource?.serverId}
                references={structuredReferences}
                fileOpenEnabled={props.canOpenFiles}
                routeMessageId={buildMessageRouteId(props.message)}
                seq={resolveTranscriptMessageSeq(props.message)}
              />
            ) : null}
            {undeliveredLabel ? (
              <Text selectable style={styles.discardedCommittedMessageLabel}>{undeliveredLabel}</Text>
            ) : null}
          </TranscriptJumpAttention>
          {actionsRow}
        </View>
      )}
    </CommittedMessageActions>
    );
  }

  // A message composed with inline references lays its numbered pictures out above the bubble;
  // its non-image files stay inside it. Both halves are painted by the one media owner.
  const bubbleMedia = (
          <SessionMessageMedia
            sessionId={props.sessionId}
            attachments={attachmentsMeta}
            sessionMedia={sessionMediaMeta}
            onOpenPath={handleOpenAttachmentPath}
            canOpenFiles={props.canOpenFiles}
            canPreviewMedia={props.canPreviewMedia}
            parts={inlineComposition ? 'files' : 'all'}
          />
  );
  const bubbleContent = (
          <>
            <TranscriptPassageMarkdownView passageSource={passageSource} destinationSessionId={props.sessionId}
                codeBlockStateKey={JSON.stringify([props.sessionId, props.message.id])} markdown={structuredReferenceProjection.markdown ?? renderedMarkdownText}
                findActive={findActive} findSourceRanges={userFindRanges} renderCacheKey={buildMessageMarkdownRenderCacheKey(props.message.id, props.messageRevision)}
                onOptionPress={handleOptionPress} onOptionLongPress={handleOptionLongPress} onLinkPress={handleMarkdownLinkPress}
                workspaceFileLinks={canOpenWorkspaceFileLinks}
                selectable profile="user" textStyle={transcriptTextStyle} inlineReferences={inlineReferences} />
            {bubbleMedia}
            <ComposerAttachmentFallbackRow
              messageId={props.message.id}
              attachments={composerAttachments}
            />
            <ComposerExpressionRow
              sessionId={props.sessionId}
              serverId={props.serverId}
              messageId={props.message.id}
              expressions={composerExpressions}
            />
            {structuredReferences.length > 0 ? (
              <StructuredReferencesRow
                sessionId={props.sessionId}
                serverId={props.serverId ?? props.forkCommon.sessionForkSupportSource?.serverId}
                references={structuredReferences}
                fileOpenEnabled={props.canOpenFiles}
                routeMessageId={buildMessageRouteId(props.message)}
                seq={resolveTranscriptMessageSeq(props.message)}
              />
            ) : null}
            {undeliveredLabel && (
              <Text selectable style={styles.discardedCommittedMessageLabel}>{undeliveredLabel}</Text>
            )}
          </>
  );

  return (
    <CommittedMessageActions
      message={props.message} sessionId={props.sessionId} serverId={props.serverId}
      selectableText={selectableMessage} copyText={copyText} isStructuredOnly={isStructuredOnly} hasUnsupportedContent={unsupportedContentMeta != null}
      canFork={props.canFork} forkCommon={props.forkCommon} isForkAllowed={props.isForkAllowed}
      settings={props.messageDisplayCommon} rollbackAction={props.rollbackAction}
      messagePins={props.messagePins} onToggleMessagePin={props.onToggleMessagePin}
      showActions={showMessageActions} showPinAction={showPinButton}
      timestampText={timestampText} timestampGlyph={timestampGlyph} invertTimestampAndActions={timestampPresentation.invertTimestampAndActions}
      onActionsFocus={handleActionsFocus} onActionsBlur={handleActionsBlur}
      hoverProps={hoverProps}
      touchRevealKey={touchRevealKey}
      cursorFocused={cursorFocused}
>
      {(actionsRow) => (
      <View
        collapsable={false}
        style={styles.userMessageContainer}
      >
        {selectionEnabled && selectableMessage ? (
          <MessageSelectionCheckbox
            messageId={props.message.id}
            role={selectableMessage.role}
            previewText={selectableMessage.text}
            testID={`transcript-message-select-checkbox:${props.message.id}`}
            edge="inset"
            inBubble={returnedAnswer == null}
          />
        ) : null}
        <View
          style={styles.userMessageWrapper}
          {...(isWeb ? {} : { pointerEvents: 'box-none' as const })}
        >
          {returnedAnswer ? (
          <ReturnedAnswerQuote message={props.message} answer={returnedAnswer} sessionId={props.sessionId} serverId={props.serverId}>
            {bubbleContent}
          </ReturnedAnswerQuote>
          ) : (
          <View style={styles.userMessageBubbleAligner}>
          {inlineComposition && (attachmentsMeta || sessionMediaMeta) ? (
            <SessionMessagePicturesRow
              testID={`transcript-message-pictures:${props.message.id}`}
              sessionId={props.sessionId}
              attachments={attachmentsMeta}
              sessionMedia={sessionMediaMeta}
              onOpenPath={handleOpenAttachmentPath}
              canOpenFiles={props.canOpenFiles}
              canPreviewMedia={props.canPreviewMedia}
              pictureNumbering={inlinePictures}
            />
          ) : null}
          <UserMessageBubble
            {...(externalLabel === undefined ? {} : {
              externalLabel,
              testID: `transcript-external-input:${props.message.id}`,
            })}
            discarded={undeliveredLabel !== null}
            attention={{ sessionAddress: transcriptSource.sessionId === props.sessionId ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null, routeMessageId: buildMessageRouteId(props.message), seq: resolveTranscriptMessageSeq(props.message), radius: TRANSCRIPT_MESSAGE_HIGHLIGHT_RADIUS, cursorFocused }}
          >
            {bubbleContent}
          </UserMessageBubble>
          </View>
          )}
          {actionsRow}
        </View>
      </View>
    )}
    </CommittedMessageActions>
  );
}

/** The one part of an agent row that follows its streamed text; the row draws the message it holds. */
function AgentStreamedText(props: Readonly<{
  message: AgentTextMessage;
  thinkingGroupMessageIds?: readonly string[];
  getThinkingGroupMessageById?: (messageId: string) => Message | null;
  groupedCopyRef: React.MutableRefObject<string | null>;
  sessionId: string;
  resolveMarkdown: (message: AgentTextMessage) => string;
  hidePartialOutput: boolean;
  streamedMessageRef: React.MutableRefObject<AgentTextMessage | null>;
  enabled: boolean;
  settleDelayMs: number;
  onStreamingChange: (streaming: boolean) => void;
  children: (streaming: Parameters<React.ComponentProps<typeof StreamingTextContent>['children']>[0], markdown: string) => React.ReactNode;
}>) {
  const { getThinkingGroupMessageById, resolveMarkdown, sessionId, thinkingGroupMessageIds } = props;
  const { message, groupMessages } = useStreamedAgentMessages(
    props.message, sessionId, getThinkingGroupMessageById ? undefined : thinkingGroupMessageIds,
  );
  const markdown = React.useMemo(() => {
    if (!thinkingGroupMessageIds) return resolveMarkdown(message);
    return thinkingGroupMessageIds.flatMap((id, index) => {
      const current = index === 0 ? message : getThinkingGroupMessageById?.(id) ?? groupMessages[index];
      return current?.kind === 'agent-text' ? [resolveMarkdown(current)] : [];
    }).join('\n\n');
  }, [getThinkingGroupMessageById, groupMessages, message, resolveMarkdown, thinkingGroupMessageIds]);
  React.useLayoutEffect(() => {
    props.streamedMessageRef.current = message;
    props.groupedCopyRef.current = thinkingGroupMessageIds ? markdown : null;
  }, [markdown, message, props.groupedCopyRef, props.streamedMessageRef, thinkingGroupMessageIds]);
  return (
    <StreamingTextContent
      enabled={props.enabled}
      targetText={props.hidePartialOutput ? '...' : markdown}
      settleDelayMs={props.settleDelayMs}
      onStreamingChange={props.onStreamingChange}
    >
      {(streaming) => props.children(streaming, markdown)}
    </StreamingTextContent>
  );
}

function AgentTextBlock(props: {
  message: AgentTextMessage;
  metadata: Metadata | null;
  sessionId: string;
  serverId?: string | null;
  interaction: TranscriptInteraction;
  canSendMessages: boolean;
  canOpenFiles: boolean;
  canPreviewMedia: boolean;
  canFork: boolean;
  activeThinkingMessageId: string | null;
  thinkingExpanded?: boolean;
  thinkingGroupMessageIds?: readonly string[];
  getThinkingGroupMessageById?: (messageId: string) => Message | null;
  onThinkingExpandedChange?: (next: boolean) => void;
  rollbackAction?: TranscriptRollbackAction | null;
  messagePins?: readonly PersistedSessionMessagePinV1[];
  messageRevision?: number | null;
  onToggleMessagePin?: SessionMessagePinToggleHandler;
  forkCommon: TranscriptForkCommon;
  isForkAllowed: () => boolean;
  messageDisplayCommon: TranscriptMessageDisplayCommon;
  toolDisplaySettings?: ToolViewDisplaySettings;
}) {
  const transcriptTextStyle = useTranscriptMarkdownTextStyle();
  const find = useTranscriptFindRow(props.message.id);
  const findActive = useTranscriptFindActive();
  const findSourceRanges = find?.blocks.find((block) => block.id === 'text')?.sourceRanges;
  const findRevealId = find?.reveal?.blockId === 'text' ? find.reveal.requestId : undefined;
  React.useEffect(() => {
    if (findRevealId !== undefined && props.message.isThinking) setThinkingExpandedRef.current(true);
  }, [findRevealId, props.message.isThinking]);
  const setThinkingExpandedRef = React.useRef<(next: boolean) => void>(() => {});
  const { isHovered: isMessageHovered, hoverProps } = useRowActionHoverHost();
  const [isActionRowFocused, setIsActionRowFocused] = React.useState(false);
  const handleActionsFocus = React.useCallback(() => setIsActionRowFocused(true), []);
  const handleActionsBlur = React.useCallback(() => setIsActionRowFocused(false), []);
  const isWeb = Platform.OS === 'web';
  const fallbackTextSelectable = shouldEnableFallbackTextNativeSelection(Platform.OS);
	  const transcriptSource = useSessionTranscriptSource();
  const cursorAddress = React.useMemo(() => transcriptSource.sessionId === props.sessionId
    ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null, [transcriptSource.sessionId, transcriptSource.serverId, props.sessionId]);
  const cursorFocused = useTranscriptMessageCursorFocused(cursorAddress, buildMessageRouteId(props.message));
  const writeClipboard = useClipboardWrite(props.serverId ?? transcriptSource.serverId);
  const sourceCanSendMessages = transcriptSource.useInteraction().canSendMessages;
  const { canOpen: canOpenWorkspaceFileLinks, onJumpToAnchor: handleJumpToAnchor, onMarkdownLinkPress: handleMarkdownLinkPress, openPath: handleOpenAgentSessionMediaPath } = useTranscriptFileLinks({
    sessionId: props.sessionId, serverId: props.serverId, canOpenFiles: props.canOpenFiles,
    workspacePath: props.messageDisplayCommon.workspacePath,
    homeDir: props.metadata?.homeDir,
    routeMessageId: buildMessageRouteId(props.message), seq: resolveTranscriptMessageSeq(props.message),
  });
  const messageDisplay = React.useMemo(() => resolveTranscriptMessageDisplayText(props.message, {
    debugInformationEnabled: props.messageDisplayCommon.debugInformationEnabled,
    thinkingDisplayMode: props.messageDisplayCommon.sessionThinkingDisplayMode,
  }), [props.message, props.messageDisplayCommon.debugInformationEnabled, props.messageDisplayCommon.sessionThinkingDisplayMode]);
  // While the message streams the row holds it (`holdsStreamedAgentTextDelta`): the text leaf follows the
  // streamed text, and Copy reads the message that leaf last drew.
  const resolveMarkdown = React.useCallback((message: AgentTextMessage) => resolveTranscriptMessageDisplayText(message, {
    debugInformationEnabled: props.messageDisplayCommon.debugInformationEnabled,
    thinkingDisplayMode: props.messageDisplayCommon.sessionThinkingDisplayMode,
  }).text ?? message.text, [props.messageDisplayCommon.debugInformationEnabled, props.messageDisplayCommon.sessionThinkingDisplayMode]);
  const streamedMessageRef = React.useRef<AgentTextMessage | null>(null);
  const groupedCopyRef = React.useRef<string | null>(null);
  const {
    sessionThinkingDisplayMode,
    sessionThinkingInlineChrome,
    sessionThinkingInlinePresentation,
    transcriptStreamingMarkdownRenderingEnabled: transcriptStreamingMarkdownRenderingEnabledRaw,
    transcriptStreamingPartialOutputEnabled: transcriptStreamingPartialOutputEnabledRaw,
    transcriptStreamingSettleDelayMs: transcriptStreamingSettleDelayMsRaw,
    transcriptStreamingSmoothingEnabled: transcriptStreamingSmoothingEnabledRaw,
  } = props.messageDisplayCommon;
  const motion = useTranscriptMotion();
  const thinkingPulseEnabled =
    props.message.isThinking === true &&
    props.activeThinkingMessageId === props.message.id &&
    motion?.config.preset !== 'off' &&
    motion?.config.animateThinkingEnabled === true;

  const structuredNode = React.useMemo(() => renderStructuredMessage({
	    message: props.message,
	    sessionId: props.sessionId,
        serverId: props.serverId,
        interaction: props.interaction,
	    onJumpToAnchor: handleJumpToAnchor,
	    debugInformationEnabled: props.messageDisplayCommon.debugInformationEnabled,
	  }), [props.message, props.sessionId, props.serverId, props.interaction, handleJumpToAnchor,
    props.messageDisplayCommon.debugInformationEnabled]);
  const isStructuredOnly = structuredNode != null;
  const agentUnsupportedContentMeta = readUnsupportedContentMeta(props.message.meta);
  const agentUnsupportedContentText = messageDisplay.unsupportedContentText;
  const markdown = messageDisplay.text ?? props.message.text;
  const deriveThinkingSummary = (text: string) => {
    const trimmed = String(text ?? '').trim();
    if (!trimmed) return '';
    const firstLine = trimmed.split('\n').find((line) => line.trim().length > 0) ?? '';
    const cleaned = normalizeActivityPreviewText(firstLine);
    if (cleaned.length <= 120) return cleaned;
    return cleaned.slice(0, 117) + '…';
  };
  const resolveSelectableText = (message: AgentTextMessage) => {
    const base = resolveSelectableMessageText({
      message,
      isStructuredOnly,
      hasAttachmentBlockToStrip: false,
    });
    return base && agentUnsupportedContentText != null ? { ...base, text: agentUnsupportedContentText } : base;
  };
  const selectableMessage = resolveSelectableText(props.message);
  const selectionEnabled = props.messageDisplayCommon.transcriptMessageSelectionEnabled === true && selectableMessage != null;
  const copyText = selectableMessage?.text ?? (isStructuredOnly ? props.message.text : markdown);
  const readCopyText = () => {
    if (groupedCopyRef.current !== null) return groupedCopyRef.current;
    const streamed = streamedMessageRef.current;
    if (streamed === null || streamed === props.message || streamed.id !== props.message.id) return copyText;
    return resolveSelectableText(streamed)?.text ?? (isStructuredOnly ? streamed.text : resolveMarkdown(streamed));
  };
  const handleOptionPress = React.useCallback((option: Option) => {
    fireAndForget((async () => {
      try {
        if (!props.canSendMessages || !sourceCanSendMessages || transcriptSource.actions === null) {
          Modal.alert(t('session.sharing.viewOnly'), t('session.sharing.noEditPermission'));
          return;
        }
        await transcriptSource.actions.submitMessage(option.title, {
          callerSurface: 'message_option',
        });
      } catch (e) {
        Modal.alert(t('common.error'), e instanceof Error ? e.message : t('errors.failedToSendMessage'));
      }
    })(), { tag: 'MessageView.handleOptionPress.agentMessage' });
  }, [props.canSendMessages, props.sessionId, sourceCanSendMessages, transcriptSource.actions]);
  const hideSuggestedRepliesAfterReplyRaw = props.messageDisplayCommon.transcriptHideSuggestedRepliesAfterReply;
  const hideSuggestedRepliesAfterReply = typeof hideSuggestedRepliesAfterReplyRaw === 'boolean'
    ? hideSuggestedRepliesAfterReplyRaw
    : settingsDefaults.transcriptHideSuggestedRepliesAfterReply;
  // The options stay in the message text; answering only hides their buttons, so turning the
  // setting off brings every set back.
  const suggestedRepliesAnswered = useIsFollowedByUserTextMessage(
    props.sessionId,
    props.message,
    hideSuggestedRepliesAfterReply && mayHaveSuggestedReplies(props.message),
  );
  const suggestedRepliesMessageId = props.message.id;
  const suggestedRepliesCreatedAt = props.message.createdAt;
  const frameSuggestedReplies = React.useCallback<MarkdownInteractiveOptionsFrame>((options) => (
    <TranscriptCollapsible id={`suggested-replies:${suggestedRepliesMessageId}`} createdAt={suggestedRepliesCreatedAt} expanded={!suggestedRepliesAnswered}>
      {options}
    </TranscriptCollapsible>
  ), [suggestedRepliesAnswered, suggestedRepliesCreatedAt, suggestedRepliesMessageId]);
  const handleOptionLongPress = React.useCallback<OptionLongPressHandler>(async (option) => {
    const ok = await writeClipboard(option.title);
    if (!ok) {
      Modal.alert(t('common.error'), t('items.failedToCopyToClipboard'));
      return false;
    }
    return true;
  }, [writeClipboard]);

  const selectionRow = useOptionalTranscriptSelectionRow(props.thinkingGroupMessageIds ?? props.message.id);
  const selectionModeActionsVisible = selectionEnabled && selectionRow.isSelectionMode;

  const messagePinAvailability = React.useMemo(() => resolveMessagePinAvailability({
    sessionId: props.sessionId,
    seq: resolveTranscriptMessageSeq(props.message),
    transcriptBlockIndex: resolveTranscriptMessageBlockIndex(props.message),
    routeMessageId: buildMessageRouteId(props.message),
    role: 'assistant',
    pins: props.messagePins ?? [],
    pinActionEnabled: props.messageDisplayCommon.transcriptMessagePinActionEnabled,
  }), [props.message, props.messagePins, props.sessionId, props.messageDisplayCommon.transcriptMessagePinActionEnabled]);
  const coarsePrimaryPointer = useCoarsePrimaryPointer();
  // A touch host (native, coarse-pointer web) opens this message's timestamp and actions by tap or long-press.
  const touchRevealKey = Platform.OS !== 'web' || coarsePrimaryPointer ? props.message.id : null;
  const touchOpened = useTranscriptRowTouchOpened(props.message.id);
  const rowActionVisibilityInput = {
    platformOS: Platform.OS,
    isRowHovered: isMessageHovered,
    isRowFocused: isActionRowFocused || cursorFocused,
    coarsePrimaryPointer,
    selectionModeActive: selectionModeActionsVisible,
    touchOpened,
  } as const;
  const hasPinButton = props.onToggleMessagePin != null && messagePinAvailability.status === 'available';
  const showMessageActions = shouldShowTranscriptRowActions(rowActionVisibilityInput);
  const showPinButton = hasPinButton && shouldShowTranscriptRowPinAction({
    ...rowActionVisibilityInput,
    pinned: messagePinAvailability.status === 'available' && messagePinAvailability.pinned,
  });
  const timestampPresentation = resolveMessageTimestampPresentation({
    displayMode: props.messageDisplayCommon.transcriptMessageTimestampDisplayMode,
    isWeb,
    showActions: showMessageActions,
  });
  const timestampText = resolveMessageMetaText({
    showTimestamp: timestampPresentation.showTimestamp,
    createdAt: props.message.createdAt,
    voiceTurnRole: messageDisplay.isVoiceAgentTurn ? 'assistant' : null,
    meta: props.message.meta,
  });
  // A Voice turn's marker carries the Voice planet, as the conversation's other Voice lines do.
  const timestampGlyph = messageDisplay.isVoiceAgentTurn ? 'planet' as const : undefined;

  const renderThinkingAsToolCard = props.message.isThinking && sessionThinkingDisplayMode === 'tool';
  const renderThinkingInline = props.message.isThinking === true && !renderThinkingAsToolCard;
    const normalizedThinkingInlinePresentation: 'full' | 'summary' =
      sessionThinkingInlinePresentation === 'full' ? 'full' : 'summary';
  // The thought's open state: the list's when it owns it, this row's otherwise. A folded thought is one line with no
  // action row, so it joins its run (`transcriptRowRhythm.ts`); opening it brings back its actions and band (#996).
  const [ownThinkingExpanded, setOwnThinkingExpanded] = React.useState(normalizedThinkingInlinePresentation === 'full');
  const thinkingExpanded = props.thinkingExpanded ?? ownThinkingExpanded;
  const setThinkingExpanded = props.onThinkingExpandedChange ?? setOwnThinkingExpanded;
  setThinkingExpandedRef.current = setThinkingExpanded;
  const thinkingFolded = renderThinkingInline && !thinkingExpanded;
  const thinkingFold = resolveThinkingFoldPresentation({
    density: props.messageDisplayCommon.transcriptDensity ?? 'full',
    streaming: props.activeThinkingMessageId === props.message.id,
    message: props.message,
  });
    const normalizedThinkingInlineChrome: 'plain' | 'card' =
      sessionThinkingInlineChrome === 'plain' ? 'plain' : 'card';
  const thinkingMarkdownTextStyle =
      normalizedThinkingInlineChrome === 'card' ? styles.thinkingMarkdownTextCard : styles.thinkingMarkdownText;

  const transcriptStreamingSmoothingEnabled =
      typeof transcriptStreamingSmoothingEnabledRaw === 'boolean'
          ? transcriptStreamingSmoothingEnabledRaw
          : settingsDefaults.transcriptStreamingSmoothingEnabled;
  const transcriptStreamingSettleDelayMs =
      typeof transcriptStreamingSettleDelayMsRaw === 'number' && Number.isFinite(transcriptStreamingSettleDelayMsRaw)
          ? Math.max(0, Math.trunc(transcriptStreamingSettleDelayMsRaw))
          : TRANSCRIPT_STREAMING_SETTLE_DELAY_MS;
  const transcriptStreamingPartialOutputEnabled =
      typeof transcriptStreamingPartialOutputEnabledRaw === 'boolean'
          ? transcriptStreamingPartialOutputEnabledRaw
          : settingsDefaults.transcriptStreamingPartialOutputEnabled;
  const transcriptStreamingMarkdownRenderingEnabled =
      typeof transcriptStreamingMarkdownRenderingEnabledRaw === 'boolean'
          ? transcriptStreamingMarkdownRenderingEnabledRaw
          : settingsDefaults.transcriptStreamingMarkdownRenderingEnabled;

  const streamSegmentMeta = readStreamSegmentMetaV1(props.message.meta);
  const streamSegmentAssistantState =
      streamSegmentMeta?.segmentKind === 'assistant' ? streamSegmentMeta.segmentState : null;
  const streamSegmentAssistantStreaming =
      streamSegmentMeta?.segmentKind === 'assistant'
          ? (streamSegmentAssistantState === 'streaming' || streamSegmentAssistantState === null)
          : false;
  const streamingPlainEligible =
      props.message.isThinking !== true &&
      isStructuredOnly !== true;
  const shouldRenderActiveStreamSegmentPlain =
      streamingPlainEligible && streamSegmentAssistantStreaming === true;
  const shouldHidePartialStreamingOutput =
      transcriptStreamingPartialOutputEnabled !== true &&
      shouldRenderActiveStreamSegmentPlain;

  // Thinking text streams append-only exactly like assistant text and shares
  // the one pacer instance; only the render-path swap below stays
  // assistant-only (thinking keeps its own renderers).
  const streamingSmoothingEligible =
      messageDisplay.text !== null &&
      motion?.config.preset !== 'off' &&
      transcriptStreamingSmoothingEnabled === true &&
      isStructuredOnly !== true &&
      props.message.peer === undefined &&
      (streamSegmentMeta ? streamSegmentAssistantStreaming === true : true);
  // Only the pacer's streaming transitions affect row accessibility and passage admission.
  // Its changing text stays in StreamingTextContent, below the row's chrome.
  const [streamingActive, setStreamingActive] = React.useState(false);
  const shouldRenderStreamingPlain =
      shouldRenderActiveStreamSegmentPlain || (props.message.isThinking !== true && streamingActive);
  const shouldRenderStreamingMarkdown =
      shouldRenderStreamingPlain && transcriptStreamingMarkdownRenderingEnabled === true;
  const passageDiscarded = isCommittedMessageDiscarded(props.metadata, props.message.localId);
  const passageSource = React.useMemo(() => resolveTranscriptPassageSource({ message: props.message,
    sessionId: props.sessionId, serverId: props.serverId ?? transcriptSource.serverId,
    canSendMessages: transcriptSource.kind === 'app' && props.canSendMessages && sourceCanSendMessages,
    discarded: passageDiscarded, structured: isStructuredOnly || agentUnsupportedContentMeta != null,
    streaming: shouldRenderStreamingPlain || streamSegmentAssistantStreaming, text: markdown,
  }), [props.message, props.sessionId, props.serverId, transcriptSource.serverId, transcriptSource.kind,
    props.canSendMessages, sourceCanSendMessages, passageDiscarded, isStructuredOnly,
    agentUnsupportedContentMeta, shouldRenderStreamingPlain, streamSegmentAssistantStreaming, markdown]);
  // The pacer already meters reveal frequency, so the streaming Markdown path
  // renders its output directly; the parse cache keeps per-frame cost bounded
  // to the changing tail block.
  const committedStreamingMarkdownMessageIdRef = React.useRef<string | null>(null);
  const staticRenderPlaceholderEnabled =
      shouldRenderStreamingMarkdown ||
      committedStreamingMarkdownMessageIdRef.current === props.message.id
          ? false
          : undefined;
  React.useLayoutEffect(() => {
      if (shouldRenderStreamingMarkdown) {
          committedStreamingMarkdownMessageIdRef.current = props.message.id;
      }
  }, [props.message.id, shouldRenderStreamingMarkdown]);
  const streamingRevealAnimationEnabled =
      motion?.config.preset !== 'off' &&
      motion?.config.animateNewItemsEnabled === true;
  const streamingRevealPreset = motion?.config.preset === 'full' ? 'full' : 'subtle';
  const streamingLiveRegionProps = isWeb && shouldRenderStreamingPlain
    ? {
        role: 'log' as const,
        accessibilityLiveRegion: 'polite' as const,
        'aria-live': 'polite' as const,
        'aria-busy': true,
        'aria-atomic': false,
      }
    : null;
  const nicknameTargets = useTranscriptNicknameTargets();
  const structuredReferenceProjectionDeferred = useMessageStructuredReferences({
    message: props.message,
    meta: props.message.meta,
    text: markdown,
    ownSessionId: props.sessionId,
    enabled: messageDisplay.text !== null && !shouldRenderStreamingPlain,
    nicknameTargets: !shouldRenderStreamingMarkdown && !props.message.isThinking ? nicknameTargets : undefined,
  });
  const agentFindRanges = React.useMemo(() => structuredReferenceProjectionDeferred.projectFindRange
    ? findSourceRanges?.map(structuredReferenceProjectionDeferred.projectFindRange)
    : findSourceRanges, [findSourceRanges, structuredReferenceProjectionDeferred]);
  const structuredReferencesDeferred = structuredReferenceProjectionDeferred.row;
  // An agent's own `@Session` references draw as the same inline chips as a user's.
  const { inlineReferences: agentInlineReferences } = useMessageInlineReferences({
    projection: structuredReferenceProjectionDeferred,
    pictures: NO_AGENT_INLINE_PICTURES,
    serverId: props.serverId,
    openPath: handleOpenAgentSessionMediaPath,
    surface: 'agent',
  });
  const agentSessionMediaMeta = React.useMemo(() => readTranscriptSessionMediaMeta(props.message.meta), [props.message.meta]);

  // L7: an interactive transcript (one that can navigate) offers Second opinion and Discuss… on a committed answer.
  const discussionPaneScopeId = useDestinationPaneScopeId(createSessionPaneScopeId(props.sessionId, props.serverId ?? transcriptSource.serverId));
  const navigateFromTranscript = transcriptSource.navigate;
  const answerText = selectableMessage?.text ?? null;
  const openSecondOpinion = useOpenDiscussionSecondOpinion(discussionPaneScopeId);
  const openDiscussionSource = React.useCallback((source: DiscussionSecondOpinionSourceV1, intent: 'second_opinion' | 'discuss') => {
    if (source.kind !== 'session' || answerText === null || !navigateFromTranscript) return;
    openSecondOpinion({ source, intent, sourceText: answerText, onNavigate: navigateFromTranscript });
  }, [answerText, navigateFromTranscript, openSecondOpinion]);

  // Hidden thinking and filtered text keep the mounted row's hook order stable.
  if (messageDisplay.text === null) return null;

  return (
    <CommittedMessageActions
      memberMessageIds={props.thinkingGroupMessageIds}
      message={props.message} sessionId={props.sessionId} serverId={props.serverId}
      selectableText={selectableMessage} copyText={copyText} readCopyText={readCopyText} isStructuredOnly={isStructuredOnly}
      openDiscussionSource={navigateFromTranscript ? openDiscussionSource : undefined}
      canFork={props.canFork} forkCommon={props.forkCommon} isForkAllowed={props.isForkAllowed}
      settings={props.messageDisplayCommon} rollbackAction={props.rollbackAction}
      messagePins={props.messagePins} onToggleMessagePin={props.onToggleMessagePin}
      showActions={showMessageActions} showPinAction={showPinButton}
      timestampText={timestampText} timestampGlyph={timestampGlyph}
      // A spoken reply's marker sits under the start of its left-aligned text; the person's sits under their bubble.
      timestampLeading={messageDisplay.isVoiceAgentTurn} invertTimestampAndActions={timestampPresentation.invertTimestampAndActions}
      onActionsFocus={handleActionsFocus} onActionsBlur={handleActionsBlur}
      hoverProps={hoverProps}
      touchRevealKey={touchRevealKey}
      cursorFocused={cursorFocused}
    >
      {(actionsRow) => (
      <TranscriptJumpAttention
        sessionAddress={transcriptSource.sessionId === props.sessionId ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null}
        routeMessageId={buildMessageRouteId(props.message)}
        seq={resolveTranscriptMessageSeq(props.message)}
        radius={TRANSCRIPT_AGENT_BLOCK_HIGHLIGHT_RADIUS}
        frameless
        cursorFocused={cursorFocused}
        viewProps={{
          collapsable: false,
          ...streamingLiveRegionProps,
          ...(isWeb ? {} : { pointerEvents: 'box-none' as const }),
        }}
        style={[
          styles.agentMessageContainer,
          props.message.isThinking === true ? styles.agentMessageContainerThinking : null,
          thinkingFolded ? styles.agentMessageContainerThinkingFolded : null,
        ]}
      >
        {selectionEnabled && selectableMessage ? (
          <MessageSelectionCheckbox
            messageId={props.message.id}
            memberMessageIds={props.thinkingGroupMessageIds}
            role={selectableMessage.role}
            previewText={selectableMessage.text}
            testID={`transcript-message-select-checkbox:${props.message.id}`}
            edge="flush"
          />
        ) : null}
        {structuredNode}
        <MarkdownInteractiveOptionsFrameContext.Provider value={frameSuggestedReplies}>
        {isStructuredOnly ? null : (
          <AgentStreamedText
            message={props.message}
            thinkingGroupMessageIds={props.thinkingGroupMessageIds}
            getThinkingGroupMessageById={props.getThinkingGroupMessageById}
            groupedCopyRef={groupedCopyRef}
            sessionId={props.sessionId}
            resolveMarkdown={resolveMarkdown}
            hidePartialOutput={shouldHidePartialStreamingOutput}
            streamedMessageRef={streamedMessageRef}
            enabled={streamingSmoothingEligible}
            settleDelayMs={transcriptStreamingSettleDelayMs}
            onStreamingChange={setStreamingActive}
          >
          {(streaming, markdown) => {
            const thinkingRenderMarkdown = props.message.isThinking === true && streamingSmoothingEligible
              ? streaming.displayText : markdown;
            const thinkingStreamingActive = props.message.isThinking === true && streamingSmoothingEligible && streaming.isStreaming;
            const shouldRenderStreamingPlain = shouldRenderActiveStreamSegmentPlain
              || (props.message.isThinking !== true && streaming.isStreaming);
            const shouldRenderStreamingMarkdown = shouldRenderStreamingPlain && transcriptStreamingMarkdownRenderingEnabled === true;
            const streamingMarkdownText = streaming.displayText;
            return renderThinkingAsToolCard ? (
            <ToolView
              metadata={props.metadata}
              tool={{
                id: `thinking:${props.message.id}`,
                name: 'Reasoning',
                state: 'completed',
                input: {},
                createdAt: props.message.createdAt,
                startedAt: null,
                completedAt: props.message.createdAt,
                description: null,
                result: { content: thinkingRenderMarkdown },
              }}
              messages={[]}
              messageId={props.message.id}
              findBodyBlockId="text"
              displaySettings={props.toolDisplaySettings}
            />
          ) : (
              renderThinkingInline ? (
                <ThinkingTimelineRow
                  id={props.message.id}
                  createdAt={props.message.createdAt}
                  label={props.thinkingGroupMessageIds
                    ? t('sessionInfo.thinkingGroupCount', { count: props.thinkingGroupMessageIds.length })
                    : thinkingFold.label}
                  summary={deriveThinkingSummary(thinkingRenderMarkdown)}
                  expandedByDefault={normalizedThinkingInlinePresentation === 'full'}
                  pulseEnabled={thinkingPulseEnabled}
                  chrome={normalizedThinkingInlineChrome}
                  expanded={thinkingExpanded}
                  onExpandedChange={setThinkingExpanded}
                >
                  <MarkdownView
                    testID="transcript-thinking-body-markdown"
                    findActive={findActive} findSourceRanges={findSourceRanges}
                    markdown={thinkingRenderMarkdown}
                    agentTexMath
                    renderCacheKey={props.thinkingGroupMessageIds ? undefined
                      : buildMessageMarkdownRenderCacheKey(props.message.id, props.messageRevision)}
                    onOptionPress={handleOptionPress}
                    onOptionLongPress={handleOptionLongPress}
                    onLinkPress={handleMarkdownLinkPress}
                    workspaceFileLinks={canOpenWorkspaceFileLinks}
                    selectable={true}
                    profile="thinking"
                    textStyle={thinkingMarkdownTextStyle}
                    {...(thinkingStreamingActive
                      ? {
                          streamingMode: 'streaming' as const,
                          streamingAnimated: streamingRevealAnimationEnabled,
                          streamingRevealPreset,
                        }
                      : null)}
                  />
                </ThinkingTimelineRow>
            ) : (
              props.message.peer ? (
                <PeerMessageRow
                  id={props.message.id}
                  createdAt={props.message.createdAt}
                  peer={props.message.peer}
                  summary={deriveThinkingSummary(markdown)}
                  revealRequestId={findRevealId}
                >
                  <TranscriptPassageMarkdownView
                    passageSource={passageSource} destinationSessionId={props.sessionId} markdown={structuredReferenceProjectionDeferred.markdown ?? markdown}
                    codeBlockStateKey={JSON.stringify([props.sessionId, props.message.id])}
                    findActive={findActive} findSourceRanges={agentFindRanges}
                    agentTexMath
                    renderCacheKey={buildMessageMarkdownRenderCacheKey(props.message.id, props.messageRevision)}
                    onOptionPress={handleOptionPress}
                    onOptionLongPress={handleOptionLongPress}
                    onLinkPress={handleMarkdownLinkPress}
                    workspaceFileLinks={canOpenWorkspaceFileLinks}
                    selectable={true}
                    profile="assistant"
                    textStyle={transcriptTextStyle}
                    inlineReferences={agentInlineReferences}
                  />
                </PeerMessageRow>
              ) : shouldRenderStreamingMarkdown ? (
                  <TranscriptPassageMarkdownView
                      passageSource={null} destinationSessionId={props.sessionId} markdown={streamingMarkdownText}
                      codeBlockStateKey={JSON.stringify([props.sessionId, props.message.id])}
                      findActive={findActive} findSourceRanges={findSourceRanges}
                      agentTexMath
                      renderCacheKey={buildMessageMarkdownRenderCacheKey(props.message.id, props.messageRevision)}
                      onOptionPress={handleOptionPress}
                      onOptionLongPress={handleOptionLongPress}
                      onLinkPress={handleMarkdownLinkPress}
                      workspaceFileLinks={canOpenWorkspaceFileLinks}
                      selectable={true}
                      profile="assistant"
                      textStyle={transcriptTextStyle}
                      streamingMode="streaming"
                      streamingAnimated={streamingRevealAnimationEnabled}
                      streamingRevealPreset={streamingRevealPreset}
                  />
              ) : shouldRenderStreamingPlain ? (
                  <Text
                      testID={`transcript-streaming-plain:${props.message.id}`}
                      selectable={fallbackTextSelectable}
                      style={[transcriptTextStyle, styles.streamingPlainText]}
                  >
                      <FindHighlightedText text={streaming.displayText} ranges={findSourceRanges} selectable={fallbackTextSelectable} />
                  </Text>
              ) : (
                  <TranscriptPassageMarkdownView
                      passageSource={passageSource} destinationSessionId={props.sessionId} markdown={structuredReferenceProjectionDeferred.markdown ?? markdown}
                      codeBlockStateKey={JSON.stringify([props.sessionId, props.message.id])}
                      findActive={findActive} findSourceRanges={agentFindRanges}
                      agentTexMath
                      renderCacheKey={buildMessageMarkdownRenderCacheKey(props.message.id, props.messageRevision)}
                      onOptionPress={handleOptionPress}
                      onOptionLongPress={handleOptionLongPress}
                      onLinkPress={handleMarkdownLinkPress}
                      workspaceFileLinks={canOpenWorkspaceFileLinks}
                      selectable={true}
                      profile={props.message.isThinking ? 'thinking' : 'assistant'}
                      textStyle={props.message.isThinking ? styles.thinkingMarkdownText : transcriptTextStyle}
                      staticRenderPlaceholderEnabled={staticRenderPlaceholderEnabled}
                      inlineReferences={agentInlineReferences}
                  />
              )
            )
          );
          }}
          </AgentStreamedText>
        )}
        </MarkdownInteractiveOptionsFrameContext.Provider>
        {structuredReferencesDeferred.length > 0 ? (
          <StructuredReferencesRow
            sessionId={props.sessionId}
            serverId={props.serverId ?? props.forkCommon.sessionForkSupportSource?.serverId}
            references={structuredReferencesDeferred}
            fileOpenEnabled={props.canOpenFiles}
            routeMessageId={buildMessageRouteId(props.message)}
            seq={resolveTranscriptMessageSeq(props.message)}
          />
        ) : null}
        {agentSessionMediaMeta ? (
          <SessionMediaInlineImages
            sessionId={props.sessionId}
            media={agentSessionMediaMeta.inlineMedia}
            onOpenPath={handleOpenAgentSessionMediaPath}
            fileOpenEnabled={props.canOpenFiles}
            mediaPreviewEnabled={props.canPreviewMedia}
          />
        ) : null}
          {thinkingFolded ? null : actionsRow}
      </TranscriptJumpAttention>
    )}
    </CommittedMessageActions>
  );
}
function ToolCallBlock(props: {
  message: ToolCallMessage;
  metadata: Metadata | null;
  sessionId: string;
  layoutContext: 'transcript' | 'tool_calls_group';
  forcePermissionPromptsInTranscript?: boolean;
  approvalRequests?: readonly OpenApprovalArtifactForSession[];
  activeThinkingMessageId: string | null;
  getMessageById?: (id: string) => Message | null;
  interaction: TranscriptInteraction;
  rollbackAction?: TranscriptRollbackAction | null;
  messagePins?: readonly PersistedSessionMessagePinV1[];
  onToggleToolPin?: SessionMessagePinToggleHandler;
  messageDisplayCommon: TranscriptMessageDisplayCommon;
  toolChromeCommon: TranscriptToolChromeCommon;
  toolRouteCommon: TranscriptMessageRouteCommon;
}) {
  const message = React.useMemo(() => projectReviewToolMessage(props.message), [props.message]);
	  const transcriptSource = useSessionTranscriptSource();
  const contentDemand = useTranscriptRowContentDemand();
  const reviewSidechainIds = React.useMemo(() => readReviewToolRunId(props.message) !== null
    && message.tool.state === 'running'
    ? [resolveToolTranscriptSidechainId({ tool: props.message.tool, normalizedToolName: props.message.tool.name })] : [],
  [message.tool.state, props.message]);
  useEnsureSidechainsLoaded({
    enabled: contentDemand && reviewSidechainIds.length > 0 && transcriptSource.loadSidechain !== null,
    sessionId: props.sessionId,
    loadSidechain: transcriptSource.loadSidechain,
    sidechainIds: reviewSidechainIds,
  });
  const structuredPinHost = useRowActionHoverHost();
  const toolRouteMessageId = 'messageRouteId' in props.toolRouteCommon
    ? props.toolRouteCommon.messageRouteId
    : resolveTranscriptToolRouteMessageId(props.message, props.toolRouteCommon);
  // Narrow after the live message and its displayed route are known. Doing this at the list
  // renderer would miss streaming inputs and repeat the route owner's reverse-index lookup.
  const approvalRequests = selectToolApprovalRequestsForMessages({ requests: props.approvalRequests,
    sessionId: props.sessionId, rowId: props.message.id, messages: [message], messageId: toolRouteMessageId });
  const toolSeq = resolveTranscriptMessageSeq(props.message);
  const askRecordServerId = props.toolChromeCommon.serverId ?? null;
  const presentsAskRecord = React.useMemo(() => askRecordServerId !== null
    && presentsAsSessionAskRecord(props.message, { serverId: askRecordServerId, sessionId: props.sessionId }),
  [askRecordServerId, props.message, props.sessionId]);
  const { onJumpToAnchor: handleJumpToAnchor, openPath: handleOpenToolSessionMediaPath } = useTranscriptFileLinks({
    sessionId: props.sessionId, serverId: props.toolChromeCommon.serverId,
    canOpenFiles: props.interaction.canOpenFiles === true,
    workspacePath: props.messageDisplayCommon.workspacePath,
    routeMessageId: toolRouteMessageId, seq: toolSeq,
  });
	  const toolViewTimelineChromeMode = props.toolChromeCommon.toolViewTimelineChromeMode;
  if (!message.tool) {
    return null;
  }
  const structuredNode = React.useMemo(() => renderStructuredMessage({
	    message,
	    sessionId: props.sessionId,
        serverId: props.toolChromeCommon.serverId,
        interaction: props.interaction,
	    onJumpToAnchor: handleJumpToAnchor,
	    debugInformationEnabled: props.messageDisplayCommon.debugInformationEnabled,
	  }), [message, props.sessionId, props.toolChromeCommon.serverId, props.interaction, handleJumpToAnchor,
    props.messageDisplayCommon.debugInformationEnabled]);
  const structuredResultIsCard = hasToolCarriedStructuredResultCard(message);
  const { turnChanges, shouldRenderToolChrome, sessionMedia: toolSessionMediaMeta } = React.useMemo(() => deriveToolMessageDisplay({
    tool: message.tool,
    meta: props.message.meta,
    presentedAsAskRecord: presentsAskRecord,
  }), [message.tool, props.message.meta, presentsAskRecord]);
  const toolPinAction = resolveToolRowPinAction({
    sessionId: props.sessionId,
    seq: toolSeq,
    transcriptBlockIndex: resolveTranscriptMessageBlockIndex(props.message),
    routeMessageId: toolRouteMessageId ?? null,
    pins: props.messagePins,
    pinActionEnabled: props.messageDisplayCommon.transcriptMessagePinActionEnabled,
    readOnlyContext: props.interaction.permissionDisabledReason === 'readOnly',
    onTogglePin: props.onToggleToolPin,
    testID: `transcript-tool-call-pin:${props.message.id}`,
  });
  const coarsePrimaryPointer = useCoarsePrimaryPointer();
  const toolMedia = toolSessionMediaMeta ? (
    <SessionMediaInlineImages
      sessionId={props.sessionId}
      media={toolSessionMediaMeta.inlineMedia}
      onOpenPath={handleOpenToolSessionMediaPath}
      fileOpenEnabled={props.interaction.canOpenFiles === true}
      mediaPreviewEnabled={props.interaction.canPreviewMedia === true}
    />
  ) : null;
  // A feed tool row is a run row: it leaves no space of its own; its list decides the space after it from the
  // row that follows (`transcriptRowRhythm.ts`).
  const containerStyle = [
    styles.toolContainer,
    props.layoutContext === 'tool_calls_group' ? styles.toolContainerEmbedded : null,
  ];
  const containerContent = (
    <TranscriptFindMessageProvider messageId={props.message.id} routeMessageId={toolRouteMessageId}>
      {!shouldRenderToolChrome ? structuredNode : null}
      {turnChanges ? (
        <TranscriptTurnChangesCard
          sessionId={props.sessionId}
          serverId={props.toolChromeCommon.serverId ?? null}
          {...turnChanges}
          messageId={toolRouteMessageId}
          fileOpenEnabled={props.interaction.canOpenFiles === true}
        />
      ) : null}
      {!shouldRenderToolChrome && !presentsAskRecord && toolPinAction ? (
        <RowActionRevealSlot
          revealed={shouldShowTranscriptRowPinAction({
            platformOS: Platform.OS,
            isRowHovered: structuredPinHost.isHovered,
            coarsePrimaryPointer,
            pinned: toolPinAction.pinned,
          })}
          style={styles.structuredToolPinAction}
          testID={`transcript-tool-call-pin-slot:${props.message.id}`}
        >
          {toolPinAction.node}
        </RowActionRevealSlot>
      ) : null}
      {shouldRenderToolChrome ? (toolViewTimelineChromeMode === 'activity_feed' ? (
        <ToolTimelineRow
          tool={message.tool}
          metadata={props.metadata}
          messages={props.message.children}
          sessionId={props.sessionId}
          serverId={props.toolChromeCommon.serverId ?? undefined}
          messageId={toolRouteMessageId}
          jumpHighlightSeq={toolSeq}
          headerAction={toolPinAction}
          approvalRequests={approvalRequests}
          forcePermissionPromptsInTranscript={props.forcePermissionPromptsInTranscript}
          interaction={props.interaction}
          displaySettings={props.toolChromeCommon.toolDisplaySettings}
        >
          {structuredResultIsCard ? null : structuredNode}
          {toolMedia}
        </ToolTimelineRow>
      ) : (
        <ToolView
          tool={message.tool}
          metadata={props.metadata}
          messages={props.message.children}
          sessionId={props.sessionId}
          serverId={props.toolChromeCommon.serverId ?? undefined}
          messageId={toolRouteMessageId}
          jumpHighlightSeq={toolSeq}
          headerAction={toolPinAction}
          approvalRequests={approvalRequests}
          forcePermissionPromptsInTranscript={props.forcePermissionPromptsInTranscript}
          interaction={props.interaction}
          displaySettings={props.toolChromeCommon.toolDisplaySettings}
        >
          {structuredResultIsCard ? null : structuredNode}
          {toolMedia}
        </ToolView>
      )) : null}
      {shouldRenderToolChrome && structuredResultIsCard ? structuredNode : null}
      {presentsAskRecord ? (
        <SessionAskRecord message={props.message} sessionId={props.sessionId} serverId={askRecordServerId} embedded
          details={{
            routeMessageId: buildToolCallMessageRouteId({ toolId: typeof message.tool.id === 'string' ? message.tool.id : null, fallbackMessageId: toolRouteMessageId }),
            revealed: shouldShowTranscriptRowActions({ platformOS: Platform.OS, isRowHovered: structuredPinHost.isHovered,
              coarsePrimaryPointer }),
          }} />
      ) : null}
    </TranscriptFindMessageProvider>
  );
  // The tool chrome (ToolView / ToolTimelineRow) owns the jump-landing attention
  // when it renders. A turn-changes or Ask record has no chrome to own it,
  // so the row container carries the same treatment — one highlight store, one
  // timing owner, one ring per landed row.
  if (!shouldRenderToolChrome) {
    return (
      <TranscriptJumpAttention
        sessionAddress={transcriptSource.sessionId === props.sessionId ? normalizeSessionAddress(transcriptSource.serverId, props.sessionId) : null}
        routeMessageId={toolRouteMessageId ?? null}
        seq={toolSeq}
        radius={TRANSCRIPT_MESSAGE_HIGHLIGHT_RADIUS}
        viewProps={structuredPinHost.hoverProps}
        style={containerStyle}
      >
        {containerContent}
      </TranscriptJumpAttention>
    );
  }
  return (
    <View {...structuredPinHost.hoverProps} style={containerStyle}>
      {containerContent}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // The offered first task stands apart from the greeting that follows it, not pressed against its first line.
  hostOnboarding: { gap: theme.space.s8, paddingBottom: theme.space.s12 },
  hostOnboardingTask: { alignItems: 'flex-start', paddingHorizontal: theme.space.s16 },
  // A long example task wraps inside the column; it is offered whole, never clipped at a phone's edge.
  hostOnboardingTaskChip: { maxWidth: '100%' },
  // One centered column per message: the full row width up to the layout's max width.
  messageContainer: {
    flexDirection: 'column',
    width: '100%',
    alignSelf: 'center',
    minWidth: 0,
  },
  recoveredHistoryIndicator: {
    marginHorizontal: theme.space.s16,
    marginBottom: theme.space.s6,
    fontSize: 12,
    color: theme.colors.message.event.foreground,
  },
    messageProvenanceAttribution: {
    ...Typography.variant('meta'),
    alignSelf: 'stretch',
    marginHorizontal: theme.space.s16,
    // The tag belongs to the bubble under it: the gap above (clear of the previous turn's meta row) is
    // wider than the one between tag and bubble.
    marginTop: theme.space.s12,
    marginBottom: theme.space.s4,
    color: theme.colors.text.secondary,
    textAlign: 'right',
  },
  messageProvenanceAttributionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignSelf: 'stretch',
    marginHorizontal: theme.space.s16,
    marginTop: theme.space.s12,
    marginBottom: theme.space.s4,
  },
  messageProvenanceAttributionPart: {
    ...Typography.variant('meta'),
    flexShrink: 1,
    color: theme.colors.text.secondary,
  },
  workflowProvenanceRow: {
    alignSelf: 'stretch',
    alignItems: 'flex-end',
    paddingHorizontal: theme.space.s16,
    marginTop: theme.space.s12,
    marginBottom: theme.space.s4,
  },
  workflowProvenanceInline: {
    minWidth: 0,
    flexShrink: 1,
  },
  workflowProvenanceText: {
    ...Typography.variant('meta'),
    flexShrink: 1,
    color: theme.colors.text.secondary,
  },
  userMessageContainer: {
    maxWidth: '100%',
    flexDirection: 'column',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    paddingHorizontal: theme.space.s16,
  },
  structuredUserMessageContainer: {
    maxWidth: '100%',
    flexDirection: 'column',
    alignSelf: 'stretch',
    paddingHorizontal: theme.space.s16,
    paddingBottom: theme.transcript.messageGap,
    position: 'relative',
  },
  structuredUserMessageContent: {
    maxWidth: '100%',
  },
    userMessageWrapper: {
      // Stretch the wrapper to the full row width so the absolutely positioned
      // MessageActionRow is measured against the full width — its timestamp/actions can
      // then grow past a small bubble's width instead of being constrained to it (which
      // made short messages wrap the timestamp vertically). The bubble is right-aligned
      // and hugged by userMessageBubbleAligner below.
      alignSelf: 'stretch',
      position: 'relative',
      paddingBottom: theme.transcript.messageGap,
    },
    // Hug + right-align the bubble within the full-width wrapper, capped to the shared prompt
    // silhouette (queued prompts use the same aligner, so the crossover keeps its width).
    userMessageBubbleAligner: userMessageBubbleAlignerStyle,
  userStructuredMessageWrapper: {
    maxWidth: '100%',
  },
  discardedCommittedMessageLabel: {
    marginTop: theme.space.s6,
    fontSize: 12,
    color: theme.colors.message.event.foreground,
  },
  agentMessageContainer: {
    marginHorizontal: theme.space.s16,
    paddingBottom: theme.transcript.messageGap,
    alignSelf: 'stretch',
    position: 'relative',
    maxWidth: '100%',
  },
  agentMessageContainerThinking: {
    alignSelf: 'stretch',
  },
  // Folded, a thought draws no action row and so reserves no band: the list sets the space after it.
  agentMessageContainerThinkingFolded: {
    paddingBottom: 0,
  },
  eventHighlightSurface: {
    alignSelf: 'stretch',
  },
  toolContainer: {
    marginHorizontal: theme.space.s16,
  },
  toolContainerEmbedded: {
    marginHorizontal: 0,
  },
  structuredToolPinAction: {
    alignSelf: 'flex-end',
    marginTop: theme.space.s4,
  },
  debugText: {
    color: theme.colors.message.event.foreground,
    fontSize: 12,
  },
  streamingPlainText: {
    color: theme.colors.text.primary,
  },
    thinkingLabel: {
      marginBottom: theme.space.s6,
      marginLeft: theme.space.s2,
      color: theme.colors.message.event.foreground,
      fontSize: 12,
      fontStyle: 'italic',
      opacity: 0.78,
    },
      thinkingMarkdownText: {
        color: theme.colors.text.secondary,
        fontStyle: 'italic',
        opacity: 0.9,
            fontSize: 14,
            lineHeight: 20,
            marginTop: 0,
            marginBottom: 0,
      },
      thinkingPlainText: {
        color: theme.colors.text.secondary,
        fontStyle: 'italic',
        opacity: 0.9,
        fontSize: 14,
        lineHeight: 20,
      },
      thinkingMarkdownTextCard: {
        color: theme.colors.text.secondary,
        fontStyle: 'italic',
        opacity: 0.95,
            fontSize: 14,
            lineHeight: 20,
            marginTop: 0,
            marginBottom: 0,
      },
      thinkingPlainTextCard: {
        color: theme.colors.text.secondary,
        fontStyle: 'italic',
        opacity: 0.95,
        fontSize: 14,
        lineHeight: 20,
      },
    }));
