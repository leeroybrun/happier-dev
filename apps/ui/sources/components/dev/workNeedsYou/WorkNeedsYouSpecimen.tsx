import { useLocalSearchParams } from 'expo-router';
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import {
  WORK_STATE_SECTIONS,
  WorkStateSection,
  type WorkRoster,
} from '@/components/sessions/work/SessionWorkView';
import { WorkSection } from '@/components/sessions/work/WorkSection';
import {
  groupWorkByState,
  projectWork,
  type WorkReportSessionSource,
} from '@/components/sessions/work/workProjection';
import {
  QuestionGroupAsker,
  QuestionSendGroup,
  ReadyQuestionEntry,
  type GroupedQuestionResult,
} from '@/components/tools/renderers/workflow/QuestionSendGroup';
import { readSessionWorkStatusFacts } from '@/components/work/status/sessionWorkStatusFacts';
import {
  createSessionFixture,
  createSessionListRenderableSessionFixture,
} from '@/dev/testkit/fixtures/sessionFixtures';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { useActiveServerAccountScope } from '@/sync/domains/state/storage';
import type { Session } from '@/sync/domains/state/storageTypes';

import { useSeededClientSessions } from './useSeededClientSessions';
import { WorkCrewScene } from './WorkCrewScene';

/**
 * Dev-only specimen of Work › Needs you against lab session-orchestration-1126 `work-W1` / `work-W3`: each worker
 * that needs the person as its card, its waiting requests answered in place, and the section's one Send.
 * `?scene=group` (default) mounts Work's real state sections over two client-local worker Sessions (removed on
 * unmount), so the cards read their requests through the real prompt owners; pick answers to see the Send bar.
 * `?scene=results` mounts the real one-Send group over fixture answers whose delivery settles sent, changed or
 * failed after a short wait, so Send shows its sending and results states.
 * `?scene=crew` (`&guest=1`) draws a Crew at work with "Stop all agents". `?phone=1` draws the phone width.
 * No RPC: the group scene's Send goes through the real approval path and fails without a Machine.
 */

const NOW = Date.now();
const MINUTE = 60_000;
const noop = () => {};

// Release captain's two workers that need you (lab `work-W1`): a permission and a question, then two questions.
const WORKER_REQUESTS: Readonly<
  Record<'smoke' | 'notes', Record<string, unknown>>
> = {
  smoke: {
    'perm-adb': {
      tool: 'Bash',
      arguments: {
        command: 'adb shell pm clear dev.happier.app',
        description: 'Clears the app’s data before checks 7–9.',
      },
      createdAt: NOW - 9 * MINUTE,
    },
    'ask-install': {
      tool: 'AskUserQuestion',
      arguments: {
        questions: [
          {
            header: 'Fresh install',
            question:
              'Check 7 needs a fresh install. Use the internal track, or sideload the APK?',
            multiSelect: false,
            options: [
              {
                label: 'Internal track',
                description:
                  'Covers Play’s real install path. The test account’s drafts are wiped; I re-seed them.',
              },
              {
                label: 'Sideload the APK',
                description:
                  'Keeps the drafts. Check 7 won’t cover Play’s install path.',
              },
            ],
          },
        ],
      },
      createdAt: NOW - 9 * MINUTE,
    },
  },
  notes: {
    'ask-notes': {
      tool: 'AskUserQuestion',
      arguments: {
        questions: [
          {
            header: 'What’s new',
            question:
              'Channels ships behind a flag in rc.2. Mention it in “What’s new”?',
            multiSelect: false,
            options: [
              {
                label: 'Mention it as a preview',
                description: 'One line under New, with how to turn it on.',
              },
              {
                label: 'Leave it out',
                description:
                  'Channels stays out until it ships without a flag.',
              },
            ],
          },
          {
            header: 'Highlights',
            question: 'Which features lead the rc.2 notes? Pick up to three.',
            multiSelect: true,
            options: [
              {
                label: 'Bots',
                description: 'Release captain and its workers.',
              },
              {
                label: 'Channels preview',
                description: 'Slack, Discord and Telegram, behind the flag.',
              },
              {
                label: 'Faster session list',
                description: 'Large Accounts open about 40% faster.',
              },
              {
                label: 'Voice replies',
                description: 'Hear answers while you walk.',
              },
            ],
          },
        ],
      },
      createdAt: NOW - 4 * MINUTE,
    },
  },
};

function workerSession(id: 'smoke' | 'notes', serverId: string): Session {
  return createSessionFixture({
    id,
    serverId,
    active: true,
    presence: 'online',
    metadata: {
      path: '/src/happier',
      host: 'pixel-lab',
      homeDir: '/Users/lee',
      machineId: 'machine-1',
      name: id === 'smoke' ? 'Smoke test on Pixel 8' : 'Release notes for 0.3',
      flavor: id === 'smoke' ? 'codex' : 'claude',
    },
    agentState: { requests: WORKER_REQUESTS[id] },
  } as Partial<Session>);
}

function workReport(
  sessionId: string,
  title: string,
  agentId: 'claude' | 'codex',
  turn: 'in_progress' | 'needs_you',
  facts: readonly string[] = [],
): WorkReportSessionSource {
  return {
    sessionId,
    managerSessionId: 'bot-rc',
    title,
    agentId,
    facts,
    atMs: NOW,
    statusFacts: readSessionWorkStatusFacts(
      createSessionListRenderableSessionFixture({
        id: sessionId,
        active: true,
        activeAt: NOW,
        ...(turn === 'needs_you'
          ? {
              latestTurnStatus: undefined,
              updatedAt: NOW,
              hasPendingPermissionRequests: true,
              pendingRequestObservedAt: NOW,
            }
          : { latestTurnStatus: turn, latestTurnStatusObservedAt: NOW }),
      }),
      NOW,
    ),
    stalled: false,
    archived: false,
  };
}

// Release captain's workers as Work projects them (lab `work-W1`: two need you, two still working).
const WORK_GROUPS = groupWorkByState(
  projectWork({
    sessionId: 'bot-rc',
    reportSessions: [
      workReport('smoke', 'Smoke test on Pixel 8', 'codex', 'needs_you'),
      workReport('notes', 'Release notes for 0.3', 'claude', 'needs_you'),
      workReport(
        'shots',
        'Store screenshots for 0.3',
        'claude',
        'in_progress',
        ['Rendering 12 of 30'],
      ),
      workReport(
        'review',
        'App Store review for rc.2',
        'codex',
        'in_progress',
        ['Checks back at 14:00'],
      ),
    ],
    agentEntries: [],
    workflowHeadlineRuns: [],
    managedRuns: [],
    ownTriggerRunIds: new Set(),
    describeAgentStatus: () => 'Running',
    describeProgress: ({ completed, total }) => `${completed} of ${total}`,
  }),
);

const NEEDS_YOU_TITLE = WORK_STATE_SECTIONS.find((section) => section.key === 'needsYou')!.title;
const NO_TITLE_TAILS: ReadonlyMap<string, number> = new Map();
const NO_ROWS: ReadonlyMap<never, never> = new Map<never, never>();

function useSpecimenServerId(): string {
  const accountScope = useActiveServerAccountScope();
  return accountScope?.serverId ?? getActiveServerSnapshot().serverId;
}

/** Work › Needs you and Working (lab `work-W1`, `work-W3-partial`) through Work's own state sections. */
function GroupScene() {
  const serverId = useSpecimenServerId();
  const sessions = React.useMemo(
    () => [workerSession('smoke', serverId), workerSession('notes', serverId)],
    [serverId],
  );
  const seeded = useSeededClientSessions(serverId, sessions);
  const roster = React.useMemo<WorkRoster>(
    () => ({
      sessionId: 'bot-rc',
      serverId,
      session: null,
      sessionAgentId: 'claude',
      rowByEntryId: NO_ROWS,
      activityPreviewById: NO_ROWS,
      originLabelById: NO_ROWS,
      onOpenItem: noop,
      onShowItemInTranscript: noop,
      onOpenPreview: noop,
      onOpenFull: noop,
      onOpenAdvanced: noop,
      onLaunchTeammate: null,
    }),
    [serverId],
  );
  if (!seeded) return null;
  return (
    <>
      {WORK_STATE_SECTIONS.filter(
        (section) => section.key === 'needsYou' || section.key === 'working',
      ).map((section) => (
        <WorkStateSection
          key={section.key}
          section={section}
          items={
            section.key === 'needsYou'
              ? WORK_GROUPS.needsYou
              : WORK_GROUPS.working
          }
          loading={false}
          titleTailStartByKey={NO_TITLE_TAILS}
          roster={roster}
        />
      ))}
    </>
  );
}

type FixtureAnswer = Readonly<{
  id: string;
  asker: string;
  label: string;
  result: GroupedQuestionResult;
}>;

// Three ready answers (lab `work-W3-sent` / `work-W3-stale`): two land, one question was asked again meanwhile.
const FIXTURE_ANSWERS: readonly FixtureAnswer[] = [
  {
    id: 'notes-whats-new',
    asker: 'Release notes for 0.3',
    label: 'Channels ships behind a flag in rc.2. Mention it in “What’s new”?',
    result: 'sent',
  },
  {
    id: 'notes-highlights',
    asker: 'Release notes for 0.3',
    label: 'Which features lead the rc.2 notes? Pick up to three.',
    result: 'sent',
  },
  {
    id: 'smoke-install',
    asker: 'Smoke test on Pixel 8',
    label:
      'Check 7 needs a fresh install. Use the internal track, or sideload the APK?',
    result: 'replaced',
  },
  {
    id: 'notes-tone',
    asker: 'Release notes for 0.3',
    label: 'Keep the rc.1 tone for the intro paragraph?',
    result: { failure: 'Not sent: the session stopped' },
  },
];

// Long enough to capture the sending state.
const DELIVERY_MS = 2500;

function FixtureAnswerEntry(
  props: Readonly<{ answer: FixtureAnswer; onSettled: (id: string) => void }>,
) {
  const { answer, onSettled } = props;
  const question = React.useMemo(
    () => ({
      id: answer.id,
      label: answer.label,
      send: () =>
        new Promise<GroupedQuestionResult>((resolve) => {
          setTimeout(() => {
            resolve(answer.result);
            onSettled(answer.id);
          }, DELIVERY_MS);
        }),
    }),
    [answer, onSettled],
  );
  return (
    <QuestionGroupAsker.Provider value={answer.asker}>
      <ReadyQuestionEntry question={question} ready />
    </QuestionGroupAsker.Provider>
  );
}

/** The section's one Send over fixture answers: ready, sending, then each answer's outcome (lab `work-W3`). */
function ResultsScene() {
  const [settled, setSettled] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const onSettled = React.useCallback((id: string) => {
    setSettled((current) => new Set(current).add(id));
  }, []);
  const waiting = FIXTURE_ANSWERS.filter((answer) => !settled.has(answer.id));
  return (
    <QuestionSendGroup>
      <WorkSection
        testID="work-needs-you.results"
        title={NEEDS_YOU_TITLE()}
        count={waiting.length}
        countMode="attention"
        loading={false}
      >
        {waiting.map((answer) => (
          <FixtureAnswerEntry
            key={answer.id}
            answer={answer}
            onSettled={onSettled}
          />
        ))}
      </WorkSection>
    </QuestionSendGroup>
  );
}

export default function WorkNeedsYouSpecimen() {
  const params = useLocalSearchParams<{ scene?: string; phone?: string; guest?: string }>();
  const phone = params.phone === '1';
  const serverId = useSpecimenServerId();
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View
        style={phone ? styles.phoneColumn : styles.workPane}
        testID="work-needs-you"
      >
        {params.scene === 'results' ? <ResultsScene />
          : params.scene === 'crew' ? <WorkCrewScene serverId={serverId} guest={params.guest === '1'} />
            : <GroupScene />}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create((theme) => ({
  page: {
    flexGrow: 1,
    alignItems: 'center',
    backgroundColor: theme.colors.surface.base,
    paddingVertical: theme.space.s24,
  },
  phoneColumn: { width: '100%', maxWidth: 390, paddingTop: theme.space.s8 },
  // The Work pane's width beside a Session at 1440 (lab `work-W1`).
  workPane: { width: 424, paddingTop: theme.space.s8 },
}));
