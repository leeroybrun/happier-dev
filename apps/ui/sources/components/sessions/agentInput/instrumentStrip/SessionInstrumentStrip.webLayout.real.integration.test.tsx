// @vitest-environment jsdom

import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { View } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NewSessionDraftComposerActions } from '@/components/sessions/drafts/NewSessionDraftComposerActions';
import {
  installWebLayoutBridge,
  measureWebLayout,
  type WebLayoutMeasurement,
} from '@/dev/testkit/render/measureWebLayout';
import { buildSessionDraftSyncStatusBadge } from '@/components/sessions/drafts/sessionDraftStatusPresentation';
import { preloadTranslations, setPreferredLanguageFromSettings, t } from '@/text';

import type { AgentInputStatusBadge } from '../agentInputContracts';

/** The composer's status row as a browser lays it out: a phone recomposes it rather than overflowing. */

vi.mock('react-native', async () => vi.importActual('react-native-web'));
vi.mock('react-native-reanimated', async () => {
  // The animation SDK is a boundary, but the strip's entrance wrappers must keep real RNW layout
  // rather than the renderer testkit's symbolic element names (which a browser lays out inline).
  const { createReanimatedModuleMock } =
    await import('@/dev/testkit/mocks/reanimated');
  const { View, ScrollView, Text } =
    await vi.importActual<typeof import('react-native-web')>(
      'react-native-web',
    );
  const mock = createReanimatedModuleMock();
  const animated = { ...mock.default, View, ScrollView, Text };
  return { ...mock, ...animated, default: animated };
});
vi.mock('react-native-unistyles', async () => {
  const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
  return createUnistylesMock();
});
vi.mock('expo-router', async () => {
  const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
  return createExpoRouterMock().module;
});

installWebLayoutBridge();

// Prepare the real component graph during collection, outside the render assertion budget.
const { SessionInstrumentStrip } = await import('./SessionInstrumentStrip');

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

it('anchors Work and Side Question to the badge that opened the popover', async () => {
  const workId = 'session-work-state-status-badge';
  const questionId = 'session-side-question-chip';
  let anchor: unknown;
  function Popover({ id, anchorRef, onRequestClose }: {
    id: string;
    anchorRef: React.RefObject<unknown>;
    onRequestClose: () => void;
  }) {
    React.useLayoutEffect(() => {
      anchor = anchorRef.current;
    }, [anchorRef, id]);
    return <button data-testid={`${id}:popover`} onClick={onRequestClose}>Close</button>;
  }
  const work: AgentInputStatusBadge = {
    key: 'work',
    placement: 'withStatus',
    label: 'Goal active',
    testID: workId,
    renderPopover: (props) => <Popover id={workId} {...props} />,
  };
  const question: AgentInputStatusBadge = {
    key: 'side-question',
    placement: 'withStatus',
    label: 'What is the next step?',
    testID: questionId,
    dismiss: { label: 'Dismiss', onPress: () => {} },
    renderPopover: (props) => <Popover id={questionId} {...props} />,
  };
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const render = (statusBadges: AgentInputStatusBadge[]) => act(async () => {
    root!.render(
      <View style={{ width: 850 }}>
        <SessionInstrumentStrip statusBadges={statusBadges} />
      </View>,
    );
  });
  const element = (id: string) => host!.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const click = (id: string) => act(async () => element(id)!.click());
  const expectPopoverAt = (id: string) => {
    expect(element(`${id}:popover`)).not.toBeNull();
    expect(anchor).toBe(element(id));
  };

  await render([work, question]);
  await click(workId);
  expectPopoverAt(workId);

  await click(`${questionId}:toggle`);
  expect(element(`${workId}:popover`)).toBeNull();
  expectPopoverAt(questionId);

  await click(`${questionId}:popover`);
  expect(element(`${questionId}:popover`)).toBeNull();
  await click(workId);
  expectPopoverAt(workId);

  await render([question]);
  expect(element(workId)).toBeNull();
  expect(element(`${workId}:popover`)).toBeNull();
  await click(`${questionId}:toggle`);
  expectPopoverAt(questionId);
});

const REASON = 'Connected services · Unavailable';

/** The New Session strip: a blocked-launch badge plus the draft's own actions ("Start another", "Delete draft"). */
type StripBadge = {
  label: string;
  labelNumberOfLines?: number;
  emphasis?: 'quiet' | 'prominent';
  tone?: 'neutral' | 'warning';
  testID?: string;
};

async function measureStrip(
  width: number,
  badge: StripBadge = { label: REASON, labelNumberOfLines: 0 },
  withActions = true,
  more: readonly StripBadge[] = [],
  statusRegions?: React.ComponentProps<typeof import('./SessionInstrumentStrip').SessionInstrumentStrip>['statusRegions'],
): Promise<WebLayoutMeasurement> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <View testID="frame" style={{ width }}>
        <SessionInstrumentStrip
          statusRegions={statusRegions}
          statusBadges={[
            {
              key: 'blocked',
              tone: 'warning',
              testID: 'badge',
              ...badge,
            },
            ...more.map((entry, index) => ({
              key: `more-${index}`,
              ...entry,
            })),
          ]}
          statusTrailingActions={
            withActions ? (
              <View testID="actions" style={{ width: 190, height: 20 }} />
            ) : undefined
          }
        />
      </View>,
    );
  });
  return measureWebLayout(host, {
    viewport: { width: Math.max(width, 400), height: 300 },
    texts: [badge.label, ...more.map((entry) => entry.label)],
    settle: (replay) => act(replay),
  });
}

describe('the composer status line on a phone (owner 2026-11-10)', () => {
  it('keeps the restart consequence readable beside Keep stopped', async () => {
    const consequence = 'Stopped · Next message can restart it';
    const keepStopped = 'Keep stopped';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 310 }}>
          <SessionInstrumentStrip
            connectionStatus={{
              text: consequence,
              color: '#888',
              dotColor: '#888',
              wrapText: true,
              action: { label: keepStopped, onPress: () => {} },
            }}
            statusTrailingActions={<View style={{ width: 24, height: 24 }} />}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 390, height: 844 },
      texts: [consequence, keepStopped],
      settle: (replay) => act(replay),
    });
    const status = layout.rect('agent-input-connection-status-text');
    const action = layout.rect('agent-input-connection-recovery');
    expect(status.clipped).not.toBe(true);
    expect(action.clipped).not.toBe(true);
    expect(action.left).toBeGreaterThanOrEqual(status.right - 0.5);
    expect(action.right).toBeLessThanOrEqual(layout.rect('frame').right + 0.5);
  });

  it.each([[358, 390], [398, 430], [820, 1440]])('shows a refused message\'s whole sentence beside its action in %i px', async (width, viewport) => {
    const refusal = 'Not sent: this session can’t be started on that computer any more. Copy your message and start a new session.';
    const next = 'New session with same setup';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width }}>
          <SessionInstrumentStrip
            connectionStatus={{ text: refusal, color: '#b60', dotColor: '#b60', wrapText: true, wrapAction: true, action: { label: next, onPress: () => {} } }}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: viewport, height: 844 },
      texts: [refusal, next],
      settle: (replay) => act(replay),
    });
    const sentence = layout.rect('agent-input-connection-status-text');
    expect(sentence.clipped).not.toBe(true);
    // A long action never squeezes the sentence into a narrow column.
    expect(sentence.right - sentence.left).toBeGreaterThan(width * 0.6);
    const action = layout.rect('agent-input-connection-recovery');
    expect(action.clipped).not.toBe(true);
    expect(action.right).toBeLessThanOrEqual(layout.rect('frame').right + 0.5);
  });

  it('gives a refused start its own row when the draft actions would press it into a narrow column', async () => {
    const refusal = 'DB_PASSWORD is linked to a vault, which can’t be read on this computer. Save the value itself in Secrets, or start on another computer of your own.';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 850 }}>
          <SessionInstrumentStrip
            connectionStatus={{ text: refusal, color: '#b60', dotColor: '#b60', wrapText: true, action: { label: 'Retry', onPress: () => {} } }}
            statusTrailingActions={<View testID="draft-actions" style={{ width: 510, height: 24 }} />}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 1440, height: 844 },
      texts: [refusal, 'Retry'],
      settle: (replay) => act(replay),
    });
    const sentence = layout.rect('agent-input-connection-status-text');
    expect(sentence.right - sentence.left).toBeGreaterThan(600);
    expect(layout.rect('draft-actions').top).toBeGreaterThanOrEqual(sentence.bottom - 0.5);
  });

  it('keeps a trailing instrument on the status line instead of wrapping it to a row of its own', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 358 }}>
          <SessionInstrumentStrip
            connectionStatus={{
              text: 'Machine offline · message queued',
              color: '#b60',
              dotColor: '#b60',
              action: { label: 'Process when online', onPress: () => {} },
            }}
            statusTrailingActions={<View testID="gauge" style={{ width: 24, height: 24 }} />}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 400, height: 300 },
      texts: ['Machine offline · message queued'],
      settle: (replay) => act(replay),
    });
    const frame = layout.rect('frame');
    const gauge = layout.rect('gauge');
    // One line: the strip is no taller than its line and the gauge sits on it, inside the edge.
    expect(frame.bottom - frame.top).toBeLessThanOrEqual(40);
    expect(gauge.right).toBeLessThanOrEqual(frame.right + 0.5);
    // The line keeps the room the gauge leaves: no empty half-line between its action and the gauge while its
    // sentence is crushed to a letter a line (native 2026-11-11).
    const sentence = layout.rect('agent-input-connection-status-text');
    const action = layout.rect('agent-input-connection-recovery');
    expect(gauge.left - action.right).toBeLessThanOrEqual(24);
    expect(sentence.right - sentence.left).toBeGreaterThan(100);
  });
});

describe('draft status actions beside a sign-in blocker', () => {
  it.each([
    { viewportWidth: 1440, stripWidth: 850, showStartLabel: true },
    { viewportWidth: 390, stripWidth: 358, showStartLabel: false },
  ])('fits the actions and sign-in link on a $stripWidth px strip', async ({ viewportWidth, stripWidth, showStartLabel }) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: stripWidth }}>
          <SessionInstrumentStrip
            connectionStatus={{
              text: 'Claude needs sign-in.',
              color: '#b60',
              dotColor: '#b60',
              action: { label: 'Sign in', onPress: () => {} },
            }}
            statusTrailingActions={
              <NewSessionDraftComposerActions deleteDisabled={false} onStartAnother={() => {}} onDelete={async () => {}} />
            }
          />
        </View>,
      );
    });
    const startLabel = t('sessionDrafts.startAnother');
    const deleteLabel = t('sessionDrafts.delete.action');
    const layout = await measureWebLayout(host, {
      viewport: { width: viewportWidth, height: 300 },
      texts: [startLabel, deleteLabel],
      settle: (replay) => act(replay),
    });
    const frame = layout.rect('frame');
    const start = layout.rect('new-session-draft-start-another');
    const remove = layout.rect('new-session-draft-delete');
    const signIn = layout.rect('agent-input-connection-recovery');
    expect(layout.textRects(startLabel).length > 0).toBe(showStartLabel);
    expect(layout.textRects(deleteLabel)).toHaveLength(0);
    expect(start.left).toBeGreaterThanOrEqual(signIn.right);
    expect(remove.right).toBeLessThanOrEqual(frame.right + 0.5);
    expect(remove.top).toBeLessThan(signIn.bottom);
  });
});

describe('a long host status beside a readiness badge at 390 (owner 2026-11-11)', () => {
  it('stays one line: the status ellipsizes while its action and the badge keep their width', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 358 }}>
          <SessionInstrumentStrip
            connectionStatus={{
              text: 'Claude needs sign-in',
              color: '#b60',
              dotColor: '#b60',
              action: { label: 'Sign in', onPress: () => {} },
            }}
            statusBadges={[{ key: 'ready', label: 'Base branch needed to start', tone: 'warning', emphasis: 'prominent', testID: 'badge' }]}
            statusTrailingActions={<View testID="close" style={{ width: 24, height: 24 }} />}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 400, height: 300 },
      texts: ['Sign in', 'Base branch needed to start'],
      settle: (replay) => act(replay),
    });
    const frame = layout.rect('frame');
    const sentence = layout.rect('agent-input-connection-status-text');
    const action = layout.rect('agent-input-connection-recovery');
    const badge = layout.rect('badge');
    // One line: no wrapped status and no second row.
    expect(frame.bottom - frame.top).toBeLessThanOrEqual(40);
    expect(sentence.bottom - sentence.top).toBeLessThanOrEqual(20);
    // The status gives way first; the action and the badge stay whole and on the line.
    expect(action.right - action.left).toBeGreaterThanOrEqual(layout.textRects('Sign in')[0]!.width - 0.5);
    expect(badge.right).toBeLessThanOrEqual(frame.right + 0.5);
    expect(layout.textRects('Base branch needed to start')).toHaveLength(1);
    expect(layout.textRects('Base branch needed to start')[0]!.bottom - layout.textRects('Base branch needed to start')[0]!.top)
      .toBeLessThanOrEqual(20);
  });
});

describe('an unreachable Home beside the note that the draft is kept', () => {
  afterEach(async () => { await setPreferredLanguageFromSettings('en'); });

  it.each([['en', 328], ['en', 358], ['de', 328], ['de', 358], ['de', 850]] as const)('says what is wrong and offers Retry before the note takes room (%s, %i px)', async (language, width) => {
    await preloadTranslations(language);
    await setPreferredLanguageFromSettings(language);
    const sentence = t('sidebarFooter.homeUnreachableLine', { home: 'Werkstatt' });
    const note = buildSessionDraftSyncStatusBadge('offline')!;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width }}>
          <SessionInstrumentStrip
            contentInsetX={12}
            connectionStatus={{ text: sentence, color: '#b60', dotColor: '#b60', action: { label: t('common.retry'), onPress: () => {} } }}
            statusBadges={[{ ...note, icon: () => <View testID="mark" style={{ width: 14, height: 14 }} /> }]}
            statusTrailingActions={<View testID="gauge" style={{ width: 24, height: 24 }} />}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: Math.max(width, 400), height: 300 },
      texts: [sentence, t('common.retry'), note.label],
      settle: (replay) => act(replay),
    });
    const words = layout.rect('agent-input-connection-status-text');
    const retry = layout.rect('agent-input-connection-recovery');
    const badge = layout.rect('session-draft-sync-status-badge');
    const mark = layout.rect('mark');
    // The longest pair may end its sentence with an ellipsis on a phone (how much fits depends on the font this
    // computer has); everywhere else it stands whole.
    if (language === 'en' || width > 400) expect(words.clipped).toBe(false);
    expect(words.width).toBeGreaterThan(100);
    expect(words.right).toBeLessThanOrEqual(retry.left + 0.5);
    expect(retry.right).toBeLessThanOrEqual(badge.left + 0.5);
    // The note keeps its mark, inside its own place, and its words for whoever listens.
    expect(mark.left).toBeGreaterThanOrEqual(badge.left - 0.5);
    expect(mark.right).toBeLessThanOrEqual(layout.rect('gauge').left + 0.5);
    expect(host.querySelector('[data-testid="session-draft-sync-status-badge"]')?.getAttribute('aria-label')).toBe(note.label);
    expect(layout.rect('session-draft-sync-status-badge:label').clipped).toBe(width < 560);
    expect(layout.rect('frame').height).toBeLessThanOrEqual(40);
  });

  it.each([328, 358])('takes the first row when a badge that stays whole would leave the sentence no room (%i px)', async (width) => {
    await preloadTranslations('de');
    await setPreferredLanguageFromSettings('de');
    const sentence = t('sidebarFooter.homeUnreachableLine', { home: 'werkstatt.example.test' });
    const update = 'CLI-Update erforderlich';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width }}>
          <SessionInstrumentStrip
            contentInsetX={12}
            connectionStatus={{ text: sentence, color: '#b60', dotColor: '#b60', action: { label: t('common.retry'), onPress: () => {} } }}
            statusBadges={[
              buildSessionDraftSyncStatusBadge('offline')!,
              { key: 'cli', label: update, tone: 'warning', emphasis: 'prominent', testID: 'cli', icon: () => <View style={{ width: 14, height: 14 }} />, onPress: () => {} },
            ]}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 400, height: 300 },
      texts: [sentence, t('common.retry'), update],
      settle: (replay) => act(replay),
    });
    const words = layout.rect('agent-input-connection-status-text');
    const retry = layout.rect('agent-input-connection-recovery');
    const cli = layout.rect('cli');
    expect(words.width).toBeGreaterThan(100);
    expect(words.right).toBeLessThanOrEqual(retry.left + 0.5);
    expect(retry.right).toBeLessThanOrEqual(layout.rect('session-draft-sync-status-badge').left + 0.5);
    expect(cli.top).toBeGreaterThanOrEqual(words.bottom - 0.5);
    expect(cli.right).toBeLessThanOrEqual(layout.rect('frame').right + 0.5);
    expect(layout.rect('cli:label').clipped).toBe(false);
  });
});

describe('the status line band (owner 2026-11-11)', () => {
  it('centres its line in the band, so the free space is not all piled up between it and the composer', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 800 }}>
          <SessionInstrumentStrip
            connectionStatus={{ text: 'Inactive (resumable)', color: '#888', dotColor: '#888' }}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 800, height: 300 },
      texts: ['Inactive (resumable)'],
      settle: (replay) => act(replay),
    });
    const frame = layout.rect('frame');
    const line = layout.rect('agent-input-connection-line');
    const above = line.top - frame.top;
    const below = frame.bottom - line.bottom;
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
  });
});

describe('work items on the status line (owner 2026-11-11, as 0.2)', () => {
  it('keeps the mark of a work item inside its own place when a wrapping sentence takes the line', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 358 }}>
          <SessionInstrumentStrip
            connectionStatus={{ text: 'Arbeitet im Hintergrund · Letzter Durchgang fehlgeschlagen', color: '#888', dotColor: '#888', wrapText: true }}
            statusBadges={[
              { key: 'work', label: '1 arbeitet', testID: 'work', placement: 'withStatus', emphasis: 'quiet',
                icon: () => <View testID="mark" style={{ width: 14, height: 14 }} /> },
              { key: 'note', label: 'Note', testID: 'note' },
            ]}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 390, height: 300 },
      texts: ['Arbeitet im Hintergrund · Letzter Durchgang fehlgeschlagen', '1 arbeitet', 'Note'],
      settle: (replay) => act(replay),
    });
    expect(layout.rect('mark').right).toBeLessThanOrEqual(layout.rect('work').right + 0.5);
    expect(layout.rect('mark').right).toBeLessThanOrEqual(layout.rect('note').left + 0.5);
  });

  it('stands a work item beside the status on the left, and leaves the instruments on the right', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 800 }}>
          <SessionInstrumentStrip
            connectionStatus={{ text: 'Ready', color: '#888', dotColor: '#888' }}
            statusBadges={[
              { key: 'work', label: 'Workflow', testID: 'work', placement: 'withStatus' },
              { key: 'note', label: 'Note', testID: 'note' },
            ]}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 800, height: 300 },
      texts: ['Ready', 'Workflow', 'Note'],
      settle: (replay) => act(replay),
    });
    const line = layout.rect('agent-input-connection-status-text');
    const work = layout.rect('work');
    const note = layout.rect('note');
    const frame = layout.rect('frame');
    // Beside the status (one gap after its words), far from the right cluster.
    expect(work.left - line.right).toBeGreaterThanOrEqual(0);
    expect(work.left - line.right).toBeLessThanOrEqual(16);
    expect(frame.right - note.right).toBeLessThanOrEqual(20.5);
  });
});

describe('the status line right edge (owner 2026-11-11)', () => {
  it('ends the last visible instrument on the composer content edge when a plugin region renders nothing', async () => {
    // A plugin region with nothing to say (a Session with no pull request) must take no slot or gap.
    function EmptyRegion() {
      return null;
    }
    const layout = await measureStrip(800, { label: 'Ready', labelNumberOfLines: 1 }, false, [], [
      { emphasis: 'prominent', node: <EmptyRegion key="empty" /> },
    ]);
    const frame = layout.rect('frame');
    const badge = layout.rect('badge');
    // The strip's content edge is its own horizontal inset in from the frame (20 on a desktop composer).
    expect(frame.right - badge.right).toBeLessThanOrEqual(20.5);
  });
});

describe('the composer status row, as a browser lays it out', () => {
  it('keeps the badge and the draft actions on one line where they fit', async () => {
    const layout = await measureStrip(900);
    const badge = layout.rect('badge');
    const actions = layout.rect('actions');
    expect(
      Math.abs(
        (badge.top + badge.bottom) / 2 - (actions.top + actions.bottom) / 2,
      ),
    ).toBeLessThanOrEqual(3);
    expect(actions.right).toBeLessThanOrEqual(layout.rect('frame').right + 0.5);
  });

  it('on a phone gives the badge its own row and moves the actions beneath, all inside the strip', async () => {
    const layout = await measureStrip(358);
    const frame = layout.rect('frame');
    const badge = layout.rect('badge');
    const actions = layout.rect('actions');
    // Nothing runs past the strip's edge (before: the actions overflowed a 390 phone by ~90 px).
    expect(badge.right).toBeLessThanOrEqual(frame.right + 0.5);
    expect(actions.right).toBeLessThanOrEqual(frame.right + 0.5);
    // The badge stays one line at its natural width rather than squeezing into a multi-line capsule.
    expect(badge.height).toBeLessThanOrEqual(30);
    expect(actions.top).toBeGreaterThanOrEqual(badge.bottom);
    // Both stay right-aligned with the strip's content edge (its 20 px inset).
    expect(frame.right - badge.right).toBeLessThanOrEqual(20.5);
    expect(frame.right - actions.right).toBeLessThanOrEqual(20.5);
  });

  it('on a narrow strip ellipsizes a quiet note and a plain value before it shortens a prominent badge', async () => {
    // The Goal chip (prominent) beside the Session capability note (quiet), at the 388 px composer.
    const layout = await measureStrip(
      388,
      { label: 'Goal paused', testID: 'goal', tone: 'neutral' },
      false,
      [{ label: 'brand-voice turned off \u00b7 applied now to this Session', emphasis: 'quiet', testID: 'note' }],
    );
    expect(layout.rect('goal:label').clipped).not.toBe(true);
    expect(layout.rect('goal:label').text).toBe('Goal paused');
    expect(layout.rect('note:label').clipped).toBe(true);
    expect(layout.rect('note').right).toBeLessThanOrEqual(layout.rect('frame').right + 0.5);
  });

  it('keeps a long sentence badge inside the strip on a phone, wrapping its words instead of running past the edge', async () => {
    // The managed wake failure line: a sentence, passed with no explicit line count.
    const layout = await measureStrip(
      358,
      { label: 'Codex couldn\u2019t start. Your message is still queued. Ask someone who manages this machine to start it.' },
      false,
    );
    expect(layout.rect('badge').right).toBeLessThanOrEqual(layout.rect('frame').right + 0.5);
  });

  it('keeps a prominent admitted plugin badge whole beside a quiet host note', async () => {
    const { definePlugin } = await import('@happier-dev/plugin-sdk');
    const { parsePluginManifest } = await import('@happier-dev/plugin-sdk/manifest');
    const { createSurfaceContextFixture } = await import('@happier-dev/plugin-sdk/testing');
    const { ComposerStatusBadge } = await import('@happier-dev/plugin-ui/components');
    const { HappierUiEnvironmentProvider, projectHappierUiEnvironment } = await import('@happier-dev/plugin-ui/environment');
    const authored = definePlugin({
      id: 'acme.status', version: '1.0.0',
      composer: { regions: { checks: {
        placement: 'statusStrip', emphasis: 'prominent', renderer: { renderer: 'checks-view' },
      } } },
      ui: { renderers: [{ id: 'checks-view', kind: 'reactNative', artifact: 'checks-view' }] },
    });
    const parsed = parsePluginManifest(authored.manifest);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const definition = parsed.manifest.contributes!.composerRegions![0]!;
    const emphasis = definition.emphasis;
    if (emphasis !== 'prominent') throw new Error('The admitted region must retain its prominent emphasis');
    const layout = await measureStrip(388,
      { label: 'brand-voice turned off · applied now to this Session', emphasis: 'quiet', testID: 'note' },
      false, [], [{ emphasis, node: (
        <HappierUiEnvironmentProvider environment={projectHappierUiEnvironment(createSurfaceContextFixture())}>
          <ComposerStatusBadge testID="plugin-checks" label="PR checks running" emphasis={emphasis} />
        </HappierUiEnvironmentProvider>
      ) }],
    );
    expect(layout.rect('plugin-checks:label').text).toBe('PR checks running');
    expect(layout.rect('plugin-checks:label').clipped).not.toBe(true);
    expect(layout.rect('note:label').clipped).toBe(true);
    expect(layout.rect('plugin-checks').right).toBeLessThanOrEqual(layout.rect('frame').right + 0.5);
  });
});

describe('the side question chip on a crowded phone status line (QA-1 pass 2, 2026-11-29)', () => {
  const QUESTION = 'How does this offline fixture report admission?';
  const frameOf = (testId: string) => host!.querySelector<HTMLElement>(`[data-testid="${testId}"] > [data-happier-hit-area="true"]`);

  it('keeps the words a finger-wide target with their mark, and both hit areas reach 44 on the open sides', async () => {
    const { HappierUiPlatformProvider } = await import('@happier-dev/plugin-ui/environment');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <HappierUiPlatformProvider platform={{ platform: 'ios', colorScheme: 'light' }}>
          <View testID="frame" style={{ width: 358, paddingTop: 40, paddingBottom: 40 }}>
            <SessionInstrumentStrip
              connectionStatus={{
                text: 'Inactive (resumable)',
                color: '#888',
                dotColor: '#888',
                action: { label: 'Ask Happier', onPress: () => {} },
              }}
              statusBadges={[
                {
                  key: 'side-question',
                  placement: 'withStatus',
                  label: QUESTION,
                  testID: 'chip',
                  tone: 'neutral',
                  emphasis: 'prominent',
                  icon: () => <View testID="chip-mark" style={{ width: 14, height: 14 }} />,
                  dismiss: { label: 'Dismiss', onPress: () => {} },
                  renderPopover: () => null,
                },
                { key: 'cli', label: 'CLI update required', tone: 'warning', emphasis: 'prominent', testID: 'cli', onPress: () => {} },
              ]}
            />
          </View>
        </HappierUiPlatformProvider>,
      );
    });
    await measureWebLayout(host, { viewport: { width: 400, height: 300 }, texts: [QUESTION], settle: (replay) => act(replay) });
    frameOf('chip:toggle')?.setAttribute('data-testid', 'toggle-hit');
    frameOf('chip:dismiss')?.setAttribute('data-testid', 'dismiss-hit');
    const layout = await measureWebLayout(host, {
      viewport: { width: 400, height: 300 },
      texts: [QUESTION],
      edgeProbeTestIds: ['toggle-hit', 'dismiss-hit'],
    });
    const toggle = layout.rect('chip:toggle');
    const dismiss = layout.rect('chip:dismiss');
    const mark = layout.rect('chip-mark');
    // The words never shrink to a sliver: their target holds the mark inside it, at least a finger wide.
    expect(toggle.width).toBeGreaterThanOrEqual(44);
    expect(mark.right).toBeLessThanOrEqual(toggle.right + 0.5);
    expect(dismiss.left).toBeGreaterThanOrEqual(toggle.right - 0.5);
    // The drawn capsule stays 24 high; the hit areas reach 44 and are not clipped or covered on their open sides.
    expect(toggle.height).toBeLessThanOrEqual(24.5);
    const toggleHit = layout.rect('toggle-hit');
    const dismissHit = layout.rect('dismiss-hit');
    expect(toggleHit.height).toBeGreaterThanOrEqual(44 - 0.5);
    expect(dismissHit.height).toBeGreaterThanOrEqual(44 - 0.5);
    expect(dismissHit.width).toBeGreaterThanOrEqual(44 - 0.5);
    expect(toggleHit.receivesPointerAtEdges).toMatchObject({ top: true, bottom: true });
    expect(dismissHit.receivesPointerAtEdges).toMatchObject({ top: true, bottom: true });
    // Every drawn target keeps its own taps: neither chip target nor the next instrument is covered by another's reach.
    expect(toggle.receivesPointer).toBe(true);
    expect(dismiss.receivesPointer).toBe(true);
    expect(layout.rect('cli').receivesPointer).toBe(true);
    // The two targets meet at the slot's edge and never overlap.
    expect(dismissHit.left).toBeGreaterThanOrEqual(toggleHit.right - 0.5);
  });
});

describe('a long side question beside the Session status (QA-1 pass 2, 2026-11-29)', () => {
  const QUESTION = 'How does the offline fixture report admission when the Machine comes back online after a long sleep, and which owner decides it?';

  it('keeps the Session status whole and shortens the side question first', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <View testID="frame" style={{ width: 358 }}>
          <SessionInstrumentStrip
            connectionStatus={{ text: 'Running', color: '#888', dotColor: '#888' }}
            statusBadges={[{
              key: 'side-question',
              placement: 'withStatus',
              label: QUESTION,
              testID: 'chip',
              tone: 'neutral',
              emphasis: 'prominent',
              dismiss: { label: 'Dismiss', onPress: () => {} },
              renderPopover: () => null,
            }]}
          />
        </View>,
      );
    });
    const layout = await measureWebLayout(host, {
      viewport: { width: 400, height: 300 },
      texts: ['Running', QUESTION],
      settle: (replay) => act(replay),
    });
    const frame = layout.rect('frame');
    const sentence = layout.rect('agent-input-connection-status-text');
    const chip = layout.rect('chip');
    // The Session's own status keeps its full words (its box holds all of its text); the question is what gives way.
    expect(sentence.clipped).toBe(false);
    if (sentence.clientWidth === undefined) throw new Error("Expected to measure the status sentence");
    expect(sentence.scrollWidth).toBeLessThanOrEqual(sentence.clientWidth + 1);
    expect(layout.rect(`chip:toggle`).width).toBeGreaterThanOrEqual(44);
    expect(chip.width).toBeGreaterThanOrEqual(66 - 0.5);
    expect(chip.right).toBeLessThanOrEqual(frame.right + 0.5);
    expect(chip.left).toBeGreaterThanOrEqual(sentence.right - 0.5);
  });
});
