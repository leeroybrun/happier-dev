import { useWindowWidth } from '@/utils/platform/useWindowWidth';
import * as React from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import type { Message } from '@happier-dev/session-core/messages';

import { useOptionalPinnedDetailsTabCommand } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { useDestinationInstanceKey } from '@/components/appShell/workspace/destinationInstanceContext';
import {
  useRouter,
  type Href,
} from '@/components/appShell/workspace/destinationRoute';
import { AgentInputContentPopover } from '@/components/sessions/agentInput/components/AgentInputContentPopover';
import { resolveComposerCardContentInsetX } from '@/components/sessions/agentInput/composerContentInset';
import { buildSessionExecutionRunRouteHref } from '@/components/sessions/agents/navigation/buildSessionExecutionRunRouteHref';
import { createSessionPaneScopeId } from '@/components/sessions/panes/sessionPaneScopeId';
import { createSessionAgentSignInRoute } from '@/components/sessions/presentation/sessionAgentAuthRequiredPresentation';
import { readSideQuestionAnswer } from '@/sync/domains/session/subagents/sideQuestions/sessionSideQuestionActions';
import { readExecutionRunModelId } from '@/components/sessions/runs/resolveExecutionRunSelectionLabel';
import { useRunAnsweringEngine } from '@/components/sessions/runs/useRunAnsweringEngine';
import { createExecutionRunDetailsTab } from '@/components/sessions/runs/launcher/executionRunLauncherModel';
import { ChainTranscriptList } from '@/components/sessions/transcript/ChainTranscriptList';
import { TranscriptActivityLineRow } from '@/components/sessions/transcript/TranscriptSessionActivityLine';
import {
  AppSessionTranscriptSourceProvider,
  createAppSidechainHistoryLoader,
} from '@/components/sessions/transcript/source/appSessionTranscriptSource';
import { useSessionTranscriptSource } from '@/components/sessions/transcript/source/SessionTranscriptSourceContext';
import { SETTINGS_ROUTES } from '@/components/settings/catalog/routes';
import { buildSettingHref } from '@/components/settings/catalog/settingDeclarations';
import { SESSION_RESUME_SETTINGS } from '@/components/settings/session/sessionResumeSettings';
import { FieldTextInput } from '@/components/ui/forms/FieldTextInput';
import { IconButton } from '@/components/ui/buttons/IconButton';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Icon } from '@/components/ui/icons/Icon';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { SheetDragZone } from '@/modal/components/card/sheetDragDismiss';
import {
  isSidechainHydrationPendingStatus,
  useEnsureSidechainsLoaded,
} from '@/hooks/session/useEnsureSidechainsLoaded';
import { resolveExecutionRunVisibleMessages } from '@/sync/domains/session/subagents/visibleMessages/resolveSessionSubagentVisibleMessages';
import { useSessionSidechainMessages } from '@/sync/domains/state/storage';
import { useServerScopedMachineLabel } from '@/sync/store/hooks';
import { useClipboardWrite } from '@/hooks/ui/useClipboardWrite';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { t } from '@/text';

import {
  canContinueSideQuestionAsSideChat,
  joinSideQuestionCaption,
  presentSideQuestionContext,
  presentSideQuestionFailure,
  presentSideQuestionRefusal,
  resolveSideQuestionFix,
  type SideQuestionFix,
} from './sideQuestionPresentation';
import {
  SIDE_QUESTION_SURFACE_TEST_ID,
  SideQuestionAddToMessage,
  SideQuestionFixAction,
  useSideQuestionSurfaceMotion,
  useSideQuestionTranscriptClearance,
} from './SideQuestionSurfaceParts';
import type {
  SessionSideQuestion,
  SessionSideQuestionAdmissionRefusal,
  SessionSideQuestionAsk,
  SessionSideQuestionRun,
} from './useSessionSideQuestion';

/** The answer scrolls past this height with its actions pinned below it (lab btw-1129 scene spec, desktop). */
const ANSWER_SCROLL_CAP_PX = 312;
const NO_MESSAGES: readonly Message[] = Object.freeze([]);
/** "Change who answers" opens the Side questions settings at Answered by. */
const CHANGE_RUNNER_HREF = buildSettingHref(SETTINGS_ROUTES.sessionResume, SESSION_RESUME_SETTINGS.settings.sideQuestionRunner);

type SideQuestionSurfaceProps = Readonly<{
  sideQuestion: SessionSideQuestion;
  sessionId: string;
  serverId: string | null;
  refusalMachineId: string | null;
  /** Whether this person may write in the Session. A reader keeps the answer to themselves. */
  canWrite: boolean;
  /** The composer's status row: the surface rises above it at its width. */
  anchorRef: React.RefObject<any>;
  /** The chip: a collapse contracts into it and a reopen rises from it. */
  chipRef?: React.RefObject<any> | null;
  /** Outside press or Esc: collapse to the chip (only × dismisses). */
  onRequestClose: () => void;
}>;

type Presentation = 'popover' | 'sheet';

/**
 * The side question, open: an anchored surface rising from the composer's status row (desktop popover; on a phone,
 * the shared bottom sheet undimmed at its medium detent, so the transcript above stays live). Its body is the Run's
 * own transcript list, so rhythm, read-only tool folds and density come from the transcript owners. The body is
 * the shared popover's retained body, so a width change between popover and sheet keeps the same mounted list.
 */
export function SideQuestionSurface(props: SideQuestionSurfaceProps) {
  const { sideQuestion } = props;
  return (
    <AgentInputContentPopover
      open
      anchor="row"
      anchorRef={props.anchorRef}
      phonePresentation="sheet"
      onRequestClose={props.onRequestClose}
      // The question is the visible title; "Side question" is the surface's accessible name only.
      header={{
        title: t('sideQuestion.accessibilityName'),
        placement: 'label',
      }}
      scrollEnabled={false}
      testID={SIDE_QUESTION_SURFACE_TEST_ID}
      content={({ maxHeight, presentation }) => {
        const frame = { anchorRef: props.anchorRef, chipRef: props.chipRef ?? null, presentation: presentation ?? 'popover', maxHeight };
        return sideQuestion.kind === 'refused' ? (
          <SideQuestionRefusalBody sideQuestion={sideQuestion} frame={frame} serverId={props.serverId} machineId={props.refusalMachineId} />
        ) : sideQuestion.kind === 'ask' ? (
          <SideQuestionAskBody sideQuestion={sideQuestion} frame={frame} />
        ) : (
          <AppSessionTranscriptSourceProvider
            sessionId={props.sessionId}
            serverId={props.serverId}
            readOnly
          >
            <SideQuestionBody sideQuestion={sideQuestion} sessionId={props.sessionId} serverId={props.serverId} canWrite={props.canWrite} frame={frame} />
          </AppSessionTranscriptSourceProvider>
        );
      }}
    />
  );
}

type SurfaceFrame = Readonly<{
  anchorRef: React.RefObject<any>;
  chipRef: React.RefObject<any> | null;
  presentation: Presentation;
  maxHeight: number;
}>;

/** One body root for both states: its motion, and (desktop) the transcript clearance it reports. */
function useSurfaceBodyRoot(sideQuestion: SessionSideQuestion, frame: SurfaceFrame) {
  const bodyRef = React.useRef<View>(null);
  const titleRef = React.useRef<React.ElementRef<typeof Text>>(null);
  const reportClearance = useSideQuestionTranscriptClearance(frame.presentation === 'popover');
  const motion = useSideQuestionSurfaceMotion({
    bodyRef,
    titleRef,
    chipRef: frame.chipRef,
    rowRef: frame.anchorRef,
    openOrigin: sideQuestion.openOrigin,
    enabled: frame.presentation === 'popover',
    registerCollapseMotion: sideQuestion.registerCollapseMotion,
  });
  const { onFirstLayout } = motion;
  const onLayout = React.useCallback((event: LayoutChangeEvent) => {
    reportClearance(event);
    onFirstLayout();
  }, [onFirstLayout, reportClearance]);
  return { bodyRef, titleRef, onLayout };
}

function useChangeRunner(): () => void {
  const router = useRouter();
  return React.useCallback(() => router.push(CHANGE_RUNNER_HREF as Href), [router]);
}

function SideQuestionRefusalBody({ sideQuestion, frame, serverId, machineId }: Readonly<{
  sideQuestion: SessionSideQuestionAdmissionRefusal;
  frame: SurfaceFrame;
  serverId: string | null;
  machineId: string | null;
}>) {
  const { theme } = useUnistyles();
  const width = useWindowWidth();
  const insetX = resolveComposerCardContentInsetX(theme, width);
  const root = useSurfaceBodyRoot(sideQuestion, frame);
  const changeRunner = useChangeRunner();
  const [retrying, setRetrying] = React.useState(false);
  const dismissLabel = t('sideQuestion.dismiss');
  const { question, failure } = sideQuestion.refusal;
  const fix = resolveSideQuestionFix({ phase: sideQuestion.status.phase, failure: null, refusal: failure, signInAvailable: false });

  return (
    <View ref={root.bodyRef} onLayout={root.onLayout} style={[styles.body, { maxHeight: frame.maxHeight }]} testID="session-side-question-body">
      <SheetDragZone style={[styles.header, { paddingLeft: insetX }]}>
        <View style={styles.headerText}>
          <Text ref={root.titleRef} style={styles.title} numberOfLines={2} accessibilityRole="header" testID="session-side-question-title">{question}</Text>
        </View>
        <IconButton testID="session-side-question-dismiss" accessibilityLabel={dismissLabel} tooltip={dismissLabel}
          onPress={() => fireAndForget(sideQuestion.dismiss(), { tag: 'sideQuestion.dismiss' })}
          icon={<Icon name="x" size={14} color={theme.colors.text.secondary} />} />
      </SheetDragZone>
      {sideQuestion.status.phase === 'offline' ? (
        <SideQuestionOfflineLine serverId={serverId} machineId={machineId} insetX={insetX} />
      ) : (
        <Text style={[styles.failure, { paddingHorizontal: insetX }]} testID="session-side-question-failure" accessibilityLiveRegion="polite">
          {presentSideQuestionRefusal(failure)}
        </Text>
      )}
      {fix ? (
        <View style={styles.actions} testID="session-side-question-actions">
          <View style={styles.spacer} />
          <SideQuestionFixAction fix={fix} busy={retrying} onPress={() => {
            if (fix === 'change_runner') return changeRunner();
            setRetrying(true);
            fireAndForget(sideQuestion.retry().finally(() => setRetrying(false)), { tag: 'sideQuestion.retry' });
          }} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Bare `/btw` with nothing to reopen: the question field in the surface's title place, submitted through the same
 * start Action as `/btw <question>`. The main composer's draft is never touched; Esc, an outside press or × end it.
 */
function SideQuestionAskBody({ sideQuestion, frame }: Readonly<{
  sideQuestion: SessionSideQuestionAsk;
  frame: SurfaceFrame;
}>) {
  const { theme } = useUnistyles();
  const width = useWindowWidth();
  const insetX = resolveComposerCardContentInsetX(theme, width);
  const root = useSurfaceBodyRoot(sideQuestion, frame);
  const [question, setQuestion] = React.useState('');
  const [asking, setAsking] = React.useState(false);
  const dismissLabel = t('sideQuestion.dismiss');
  const ready = question.trim().length > 0;
  const submit = () => {
    if (!ready || asking) return;
    setAsking(true);
    fireAndForget(sideQuestion.ask(question).finally(() => setAsking(false)), { tag: 'sideQuestion.ask' });
  };

  return (
    <View ref={root.bodyRef} onLayout={root.onLayout} style={[styles.body, { maxHeight: frame.maxHeight }]} testID="session-side-question-body">
      <SheetDragZone style={[styles.header, { paddingLeft: insetX }]}>
        <View style={styles.headerText}>
          <FieldTextInput
            testID="session-side-question-ask-input"
            value={question}
            onChangeText={setQuestion}
            accessibilityLabel={t('sideQuestion.accessibilityName')}
            placeholder={t('sideQuestion.askPlaceholder')}
            autoFocus
            returnKeyType="send"
            onSubmitEditing={submit}
            editable={!asking}
          />
        </View>
        <IconButton testID="session-side-question-dismiss" accessibilityLabel={dismissLabel} tooltip={dismissLabel}
          onPress={() => fireAndForget(sideQuestion.dismiss(), { tag: 'sideQuestion.dismiss' })}
          icon={<Icon name="x" size={14} color={theme.colors.text.secondary} />} />
      </SheetDragZone>
      <View style={styles.actions} testID="session-side-question-actions">
        <View style={styles.spacer} />
        <RoundButton
          testID="session-side-question-ask-submit"
          size="small"
          title={t('sideQuestion.ask')}
          disabled={!ready}
          loading={asking}
          onPress={submit}
        />
      </View>
    </View>
  );
}

/** The offline line names the target Machine when its owner has a name for it. */
function SideQuestionOfflineLine(props: Readonly<{ serverId: string | null; machineId: string | null; insetX: number }>) {
  const machine = useServerScopedMachineLabel(props.serverId, props.machineId);
  return (
    <Text style={[styles.failure, { paddingHorizontal: props.insetX }]} testID="session-side-question-failure" accessibilityLiveRegion="polite">
      {machine ? t('sideQuestion.offlineOn', { machine }) : t('sideQuestion.offline')}
    </Text>
  );
}

function SideQuestionBody(
  props: Pick<SideQuestionSurfaceProps, 'sessionId' | 'serverId' | 'canWrite'> & Readonly<{ sideQuestion: SessionSideQuestionRun; frame: SurfaceFrame }>,
) {
  const { theme } = useUnistyles();
  const windowWidth = useWindowWidth();
  const { sideQuestion, sessionId, serverId, canWrite, frame } = props;
  const { run, status, runState, privateAnswer } = sideQuestion;
  // Outside another person's Session the Run holds the answer; that Session's transcript never does.
  const isPrivate = run.machineId !== undefined;
  const root = useSurfaceBodyRoot(sideQuestion, frame);
  const answerRef = React.useRef<View>(null);
  // The surface's words stand on the composer field's own text inset (optical alignment with the typed line).
  const insetX = resolveComposerCardContentInsetX(theme, windowWidth);
  const source = useSessionTranscriptSource();
  const writeClipboard = useClipboardWrite(serverId ?? source.serverId);
  const interaction = source.useInteraction();
  const parentMetadata = source.useMetadata();
  const machineId = run.machineId ?? parentMetadata?.machineId ?? null;
  const sidechainIds = React.useMemo(
    () => [run.sidechainId],
    [run.sidechainId],
  );
  const hydration = useEnsureSidechainsLoaded({
    enabled: !isPrivate,
    sessionId,
    sidechainIds,
  });
  const sidechainMessages = useSessionSidechainMessages(
    sessionId,
    run.sidechainId,
  );
  const answeredAtMs = runState?.finishedAtMs ?? runState?.startedAtMs ?? 0;
  const privateText = privateAnswer?.text;
  const messages = React.useMemo<Message[]>(
    () => isPrivate
      ? privateText
        ? [{ kind: 'agent-text', id: run.sidechainId, localId: null, createdAt: answeredAtMs, text: privateText }]
        : []
      : [
      ...resolveExecutionRunVisibleMessages({
        runId: run.runId,
        messages: NO_MESSAGES,
        focusedMessages: sidechainMessages,
      }),
    ],
    [answeredAtMs, isPrivate, privateText, run.runId, run.sidechainId, sidechainMessages],
  );
  const loadOlder = React.useMemo(
    () => createAppSidechainHistoryLoader(sessionId, run.sidechainId),
    [run.sidechainId, sessionId],
  );
  const hydrating =
    messages.length === 0 && (isPrivate
      ? status.phase === 'answered' && privateAnswer === null
      : isSidechainHydrationPendingStatus(
        hydration.bySidechainId[run.sidechainId]?.status,
      ));
  // A question outside its Session shows no output while it runs; its Run says when the conversation was read.
  const reading = isPrivate ? !runState?.sideQuestionContextMode : messages.length === 0;
  const answer = readSideQuestionAnswer(messages);
  // The caption names the Run that answered: its effective model and the context path it recorded, never settings.
  const { engine } = useRunAnsweringEngine({
    backendTarget: runState?.backendTarget,
    modelId: runState ? readExecutionRunModelId(runState) : null,
    selection: runState?.resolvedSelection,
    sessionId,
    serverId,
    presented: true,
  });
  const caption = joinSideQuestionCaption(engine?.label, presentSideQuestionContext(runState?.sideQuestionContextMode));

  const router = useRouter();
  const instanceKey = useDestinationInstanceKey();
  const openDetailsTab = useOptionalPinnedDetailsTabCommand(
    createSessionPaneScopeId(sessionId, serverId, instanceKey),
  );
  const [promoteError, setPromoteError] = React.useState<string | null>(null);
  const [promoting, setPromoting] = React.useState(false);
  const continueAsSideChat = React.useCallback(() => {
    if (promoting) return;
    setPromoteError(null);
    setPromoting(true);
    fireAndForget(
      (async () => {
        try {
          const failure = await sideQuestion.promote((runId) => {
            // Same Run, now a side chat: it opens where side chats open.
            if (
              openDetailsTab(
                createExecutionRunDetailsTab(runId, undefined, run.question),
              )
            )
              return;
            const href = buildSessionExecutionRunRouteHref({
              sessionId,
              serverId,
              runId,
            });
            if (href) router.push(href as Href);
          });
          if (failure) setPromoteError(failure);
        } finally {
          setPromoting(false);
        }
      })(),
      { tag: 'sideQuestion.promote' },
    );
  }, [
    openDetailsTab,
    promoting,
    router,
    run.question,
    serverId,
    sessionId,
    sideQuestion,
  ]);

  // One fix beside the failure line, chosen from the typed cause; a sign-in is offered only where its owner can route it.
  const signInRoute = status.phase === 'failed'
    ? createSessionAgentSignInRoute(status.failure?.runtimeIssueV1, machineId, source.serverId)
    : null;
  const fix = resolveSideQuestionFix({
    phase: status.phase,
    failure: status.failure,
    refusal: null,
    signInAvailable: Boolean(signInRoute),
  });
  const changeRunner = useChangeRunner();
  const [fixing, setFixing] = React.useState(false);
  const runFix = (next: SideQuestionFix) => {
    if (next === 'sign_in') {
      if (signInRoute) router.push(signInRoute as Href);
      return;
    }
    if (next === 'change_runner') return changeRunner();
    setFixing(true);
    fireAndForget(sideQuestion.askAgain().finally(() => setFixing(false)), { tag: 'sideQuestion.askAgain' });
  };

  const working = status.phase === 'running';
  const canContinue = !isPrivate && canContinueSideQuestionAsSideChat(status.phase, runState?.lifecycle);
  const continueButton = (
    <RoundButton
      testID="session-side-question-continue"
      size="small"
      display="secondary"
      title={t('sideQuestion.continueAsSideChat')}
      loading={promoting}
      onPress={continueAsSideChat}
    />
  );
  const failureLine = presentSideQuestionFailure(status) ?? privateAnswer?.failure ?? null;
  const dismissLabel = status.dismissStops
    ? t('sideQuestion.stopAndDismiss')
    : t('sideQuestion.dismiss');

  return (
    <View
      ref={root.bodyRef}
      onLayout={root.onLayout}
      style={[styles.body, { maxHeight: frame.maxHeight }]}
      testID="session-side-question-body"
    >
      <SheetDragZone style={[styles.header, { paddingLeft: insetX }]}>
        <View style={styles.headerText}>
          <Text
            ref={root.titleRef}
            style={styles.title}
            numberOfLines={2}
            accessibilityRole="header"
            testID="session-side-question-title"
          >
            {run.question}
          </Text>
          {caption ? (
            <Text
              style={styles.caption}
              numberOfLines={1}
              testID="session-side-question-caption"
            >
              {caption}
            </Text>
          ) : null}
        </View>
        <IconButton
          testID="session-side-question-dismiss"
          accessibilityLabel={dismissLabel}
          tooltip={dismissLabel}
          onPress={() => fireAndForget(sideQuestion.dismiss(), { tag: 'sideQuestion.dismiss' })}
          icon={<Icon name="x" size={14} color={theme.colors.text.secondary} />}
        />
      </SheetDragZone>

      {messages.length > 0 || hydrating ? (
        <View
          ref={answerRef}
          style={frame.presentation === 'sheet' ? styles.answerSheet : styles.answer}
          testID="session-side-question-answer"
        >
          <ChainTranscriptList
            key={run.sidechainId}
            sessionId={sessionId}
            serverId={serverId}
            datasetKey={JSON.stringify([serverId, sessionId, run.sidechainId])}
            messages={messages}
            metadata={parentMetadata}
            interaction={interaction}
            isInitialLoadInFlight={hydrating}
            loadOlder={isPrivate ? undefined : loadOlder}
            messageWrapperTestIdPrefix="session-side-question-message"
          />
        </View>
      ) : null}
      {working && !answer ? (
        <View style={{ paddingHorizontal: insetX }}>
          <TranscriptActivityLineRow
            testID="session-side-question-live"
            // Before the Run's first output it is still taking in the conversation; then it is thinking.
            words={reading ? t('sideQuestion.readingConversation') : t('sideQuestion.thinking')}
            sinceMs={runState?.startedAtMs ?? null}
            animate
          />
        </View>
      ) : null}
      {status.phase === 'offline' ? (
        <SideQuestionOfflineLine serverId={source.serverId ?? serverId} machineId={machineId} insetX={insetX} />
      ) : failureLine ? (
        <Text
          style={[styles.failure, { paddingHorizontal: insetX }]}
          testID="session-side-question-failure"
          accessibilityLiveRegion="polite"
        >
          {failureLine}
        </Text>
      ) : null}
      {sideQuestion.controlFailure ? (
        <Text
          style={[styles.failure, { paddingHorizontal: insetX }]}
          testID="session-side-question-stop-failure"
          accessibilityLiveRegion="polite"
        >
          {sideQuestion.controlFailure}
        </Text>
      ) : null}
      {promoteError ? (
        <Text
          style={[styles.failure, { paddingHorizontal: insetX }]}
          testID="session-side-question-promote-failure"
          accessibilityLiveRegion="polite"
        >
          {promoteError}
        </Text>
      ) : null}

      <View style={styles.actions} testID="session-side-question-actions">
        {status.phase === 'answered' ? (
          <>
            <IconButton
              testID="session-side-question-copy"
              accessibilityLabel={t('sideQuestion.copy')}
              tooltip={t('sideQuestion.copy')}
              disabled={!answer}
              onPress={() => {
                fireAndForget(writeClipboard(answer), {
                  tag: 'sideQuestion.copy',
                });
              }}
              icon={
                <Icon
                  name="copy"
                  size={14}
                  color={theme.colors.text.secondary}
                />
              }
            />
            <View style={styles.spacer} />
            {canWrite ? (
              <SideQuestionAddToMessage
                answerRef={answerRef}
                answer={answer}
                onAdd={sideQuestion.addToMessage}
              />
            ) : null}
            {isPrivate ? null : continueButton}
          </>
        ) : working ? (
          <>
            <View style={styles.spacer} />
            <RoundButton
              testID="session-side-question-stop"
              size="small"
              display="secondary"
              title={t('sideQuestion.stop')}
              onPress={sideQuestion.stop}
            />
          </>
        ) : fix || canContinue ? (
          <>
            <View style={styles.spacer} />
            {/* A stopped Run whose host can still continue it keeps the same way into a side chat. */}
            {canContinue ? continueButton : null}
            {fix ? <SideQuestionFixAction fix={fix} busy={fixing} onPress={() => runFix(fix)} /> : null}
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  body: {
    paddingTop: theme.space.s16,
    paddingBottom: theme.space.s12,
    gap: theme.space.s10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.space.s8,
    paddingRight: theme.space.s10,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: theme.space.s2,
  },
  title: {
    ...Typography.variant('label', 'semiBold'),
    color: theme.colors.text.primary,
  },
  caption: {
    ...Typography.variant('meta'),
    color: theme.colors.text.secondary,
  },
  answer: {
    maxHeight: ANSWER_SCROLL_CAP_PX,
    flexShrink: 1,
    minHeight: 0,
  },
  // The phone sheet's medium detent bounds the body; the answer takes what the header and actions leave.
  answerSheet: {
    flexShrink: 1,
    minHeight: 0,
  },
  failure: {
    ...Typography.variant('body'),
    color: theme.colors.text.secondary,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.space.s8,
    paddingLeft: theme.space.s12,
    paddingRight: theme.space.s16,
  },
  spacer: {
    flex: 1,
  },
}));
