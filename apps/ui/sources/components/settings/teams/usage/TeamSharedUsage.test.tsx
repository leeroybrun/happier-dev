import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } from '@happier-dev/protocol/changes';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { bundledUsageModelPriceCatalog } from '@happier-dev/protocol/usage/usageModelPriceCatalog';

import {
  accountDisplayProfileFixture,
  collectRenderedTestIds,
  createDeferred,
  renderScreen,
  standardCleanup,
  teamCapabilitiesFixture,
  teamMembershipFixture,
  teamSummaryFixture,
} from '@/dev/testkit';
import { createPlainProjectAccountRowListFixture } from '@/dev/testkit/fixtures/projectAccountRows';
import { teamSharedUsageMemberFixture as member } from '@/dev/testkit/fixtures/teamSharedUsageFixtures';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';

import { installSettingsViewCommonModuleMocks } from '../../settingsViewTestHelpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
installSettingsViewCommonModuleMocks({
  storage: 'real',
  router: async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock({ router: { push } }).module,
});

const harness = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(harness);
const { resetTeamsSnapshotsForTests } = await import('@/sync/store/teams/teamsSnapshots');
const { resetTeamsDirectoryEngineForTests } = await import('@/sync/engine/teams/teamsDirectoryEngine');
const { resetTeamActionClientForTests } = await import('@/sync/ops/teams/teamActionClient');
const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
const { storage } = await import('@/sync/domains/state/storage');
const { TeamUsageScreen } = await import('../plan/TeamUsageScreen');
const { TeamOverviewScreen } = await import('../TeamOverviewScreen');
const { TeamUsageSharingScreen } = await import('./TeamUsageSharingScreen');
const { AppPaneProvider } = await import('@/components/appShell/panes/AppPaneProvider');

const SHARED_PATH = '/v1/teams/usage/shared';
const SHARING_PATH = '/v1/teams/usage/sharing';
const SHARING_SET_PATH = '/v1/teams/usage/sharing/set';
const NAMES_PATH = '/v1/teams/usage/shared/names';
const OWN_NAMES_PATH = '/v1/teams/usage/sharing/names';
const PLAN_PATH = '/v1/teams/usage';
const OWN_USAGE_PATH = '/v2/usage/query';
const OWN_USAGE_BATCH_PATH = '/v2/usage/query-batch';

const roster = [
  teamMembershipFixture({ id: 'm-nora', accountId: 'account-nora', role: 'owner', account: accountDisplayProfileFixture('Nora') }),
  teamMembershipFixture({ id: 'm-jun', accountId: 'account-jun', role: 'member', account: accountDisplayProfileFixture('Jun') }),
  teamMembershipFixture({ id: 'm-eva', accountId: 'account-eva', role: 'member', account: accountDisplayProfileFixture('Eva') }),
];
const ADMIN = { viewRoster: true, manageMembers: true, manageOwners: true };

/** A Home without plans, as most are. */
async function home(capabilities: Parameters<typeof teamCapabilitiesFixture>[0], plansEnabled = false) {
  const serverId = await harness.addHome({ name: 'Studio', serverUrl: 'https://studio.example', accountId: 'account-nora', teamsEnabled: true, plansEnabled });
  await harness.selectHomes([serverId]);
  harness.answer(serverId, '/v1/teams/get', { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture(capabilities), counts: null }) });
  harness.answer(serverId, '/v1/teams/members/list', { body: { items: roster, nextCursor: null } });
  return serverId;
}
type Screen = Awaited<ReturnType<typeof renderScreen>>;
const ids = (screen: Screen) => collectRenderedTestIds(screen.tree.toJSON());
const text = (screen: Screen) => JSON.stringify(screen.tree.toJSON());
/** The accessible names inside one part of the page, as one text. */
const names = (screen: Screen, testId: string) => JSON.stringify(screen.findHostByTestId(testId)!.findAll((node) => typeof node.type === 'string')
  .map((node) => node.props['aria-label'] ?? node.props.accessibilityLabel).filter(Boolean));
const wakeTeam = (serverId: string) => act(async () => { publishHomeAccountChange(serverId, [TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1], { teamIds: ['team-1'] }); });
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); }); };
const usagePage = (serverId: string) => renderScreen(<AppPaneProvider><TeamUsageScreen serverId={serverId} teamId="team-1" /></AppPaneProvider>);
const sharingPage = (serverId: string) => renderScreen(<AppPaneProvider><TeamUsageSharingScreen serverId={serverId} teamId="team-1" /></AppPaneProvider>);

beforeEach(async () => {
  resetTeamsSnapshotsForTests();
  resetTeamsDirectoryEngineForTests();
  resetTeamActionClientForTests();
  push.mockClear();
  await harness.reset();
  await harness.selectHomes([]);
});
afterEach(standardCleanup);

describe('Team usage on a Home without plans', () => {
  it('shows what members share, in finished UTC days, and says who does not share instead of 0', async () => {
    const serverId = await home(ADMIN);
    harness.answer(serverId, SHARED_PATH, { body: { members: [
      member({ accountId: 'account-nora', days: [1, 2] }), member({ accountId: 'account-jun', days: [4.5] }), member({ accountId: 'account-eva' }),
    ] } });
    const screen = await usagePage(serverId);

    await vi.waitFor(() => expect(text(screen)).toContain('teams.usage.shared.shareCount(shared=2,total=3)'));
    const { input } = harness.requestsFor(SHARED_PATH)[0]!;
    expect(input).toEqual({ v: 1, teamId: 'team-1', firstDay: daysAgo(30), lastDay: daysAgo(1) });
    expect(text(screen)).toContain('$7.50');
    // Eva's row says so in words, with no number at all.
    const rows = screen.findHostByTestId('team-shared-usage-members')!.findAll((node) => typeof node.type === 'string' && node.props.role === 'row')
      .map((row) => JSON.stringify(row.props['aria-label'] ?? row.props.accessibilityLabel ?? ''));
    expect(rows.filter((label) => label.includes('Eva'))).toEqual([expect.stringContaining('teams.usage.shared.notShared')]);
    expect(rows.find((label) => label.includes('Eva'))).not.toMatch(/\d/);
    // Nothing about a plan this Home does not have, and no read for it.
    expect(ids(screen)).not.toContain('team-usage-pooled');
    expect(harness.requestsFor(PLAN_PATH)).toHaveLength(0);
    await screen.unmount();
  });

  it('tells a Team where nobody shares yet what members can do, and leads the viewer to their own choice', async () => {
    const serverId = await home(ADMIN);
    harness.answer(serverId, SHARED_PATH, { body: { members: roster.map((row) => member({ accountId: row.accountId })) } });
    const screen = await usagePage(serverId);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-empty'));
    expect(ids(screen)).not.toContain('team-shared-usage-members');
    await act(async () => { screen.pressByTestId('team-shared-usage-empty-choose'); });
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/\/team-1\/usage-sharing$/));
    await screen.unmount();
  });

  it('names the members while the numbers wait, and keeps the old numbers, marked, while another period loads', async () => {
    const serverId = await home(ADMIN);
    let answer!: () => void;
    let gate = new Promise<void>((resolve) => { answer = resolve; });
    let day = 1;
    harness.answer(serverId, SHARED_PATH, { select: () => ({ respondAfter: gate, body: { members: [member({ accountId: 'account-nora', days: [day] })] } }) });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-members'));
    await vi.waitFor(() => expect(text(screen)).toContain('Jun'));
    answer();
    await vi.waitFor(() => expect(text(screen)).toContain('$1.00'));
    expect(ids(screen)).not.toContain('team-shared-usage-refreshing');

    gate = new Promise<void>((resolve) => { answer = resolve; });
    day = 3;
    await act(async () => { screen.pressByTestId('team-shared-usage-filters.period:7days'); });
    expect(ids(screen)).toContain('team-shared-usage-refreshing');
    expect(text(screen)).toContain('$1.00');
    answer();
    await vi.waitFor(() => expect(text(screen)).toContain('$3.00'));
    expect(ids(screen)).not.toContain('team-shared-usage-refreshing');
    await screen.unmount();
  });

  it('replaces the previous period’s numbers with a retry when the new period fails', async () => {
    const serverId = await home(ADMIN);
    const failed = createDeferred<void>();
    harness.answer(serverId, SHARED_PATH, { select: (input) => (input as { firstDay: string }).firstDay === daysAgo(7)
      ? { respondAfter: failed.promise, status: 503, body: { error: 'unavailable' } }
      : { body: { members: [member({ accountId: 'account-nora', days: [2] }), member({ accountId: 'account-jun', days: [11] })] } } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$13.00'));

    await act(async () => { screen.pressByTestId('team-shared-usage-filters.period:7days'); });
    expect(ids(screen)).toContain('team-shared-usage-refreshing');
    expect(text(screen)).toContain('$13.00');
    await act(async () => { failed.resolve(); });
    await vi.waitFor(() => expect(text(screen)).toContain('common.retry'));
    expect(ids(screen)).not.toContain('team-shared-usage-view');
    await screen.unmount();
  });

  it.each(['a member stops sharing', 'a member leaves the Team', 'the viewer loses access'] as const)(
    'drops pre-change numbers during a period switch when %s',
    async (change) => {
      const serverId = await home(ADMIN);
      const oldWeek = createDeferred<void>();
      const newWeek = createDeferred<void>();
      const newMonth = createDeferred<void>();
      const viewerRefused = change === 'the viewer loses access';
      let changed = false;
      harness.answer(serverId, SHARED_PATH, { select: (input) => {
        const week = (input as { firstDay: string }).firstDay === daysAgo(7);
        if (!changed) return { respondAfter: week ? oldWeek.promise : undefined, body: { members: [
          member({ accountId: 'account-nora', days: [week ? 3 : 2] }),
          member({ accountId: 'account-jun', days: [week ? 17 : 11] }),
        ] } };
        if (viewerRefused) return { respondAfter: week ? newWeek.promise : newMonth.promise, status: 403, body: { error: 'team_forbidden' } };
        return { respondAfter: week ? newWeek.promise : newMonth.promise, body: { members: [
          member({ accountId: 'account-nora', days: [week ? 4 : 5] }),
          ...(change === 'a member stops sharing' ? [member({ accountId: 'account-jun' })] : []),
        ] } };
      } });
      const screen = await usagePage(serverId);
      await vi.waitFor(() => expect(text(screen)).toContain('$13.00'));
      await act(async () => { screen.pressByTestId('team-shared-usage-filters.period:7days'); });
      await vi.waitFor(() => expect(harness.requestsFor(SHARED_PATH)).toHaveLength(2));
      expect(text(screen)).toContain('$13.00');

      changed = true;
      if (change === 'a member leaves the Team') {
        harness.answer(serverId, '/v1/teams/members/list', { body: { items: roster.filter((row) => row.accountId !== 'account-jun'), nextCursor: null } });
      }
      await wakeTeam(serverId);
      expect.soft(text(screen).includes('$13.00'), 'earlier period total after the Team wake').toBe(false);
      await act(async () => { oldWeek.resolve(); });
      await vi.waitFor(() => expect(harness.requestsFor(SHARED_PATH)).toHaveLength(3));
      expect.soft(text(screen).includes('$20.00'), 'in-flight total after the Team wake').toBe(false);

      await act(async () => { newWeek.resolve(); });
      await vi.waitFor(() => expect(text(screen)).toContain(viewerRefused ? 'errors.permissionDenied' : '$4.00'));
      expect(ids(screen)).not.toContain('team-shared-usage-refreshing');
      if (viewerRefused) expect(ids(screen)).not.toContain('team-shared-usage-view');

      await act(async () => { screen.pressByTestId('team-shared-usage-filters.period:30days'); });
      expect(text(screen)).not.toContain('$13.00');
      await act(async () => { newMonth.resolve(); });
      await vi.waitFor(() => expect(text(screen)).toContain(viewerRefused ? 'errors.permissionDenied' : '$5.00'));
      expect(ids(screen)).not.toContain('team-shared-usage-refreshing');
      if (viewerRefused) expect(ids(screen)).not.toContain('team-shared-usage-view');
      await screen.unmount();
    },
  );

  it('offers a retry when the Home cannot answer, and refuses the page to someone who manages nobody', async () => {
    const serverId = await home(ADMIN);
    harness.answer(serverId, SHARED_PATH, { status: 503, body: { error: 'unavailable' } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen).some((id) => id.startsWith('team-shared-usage-load'))).toBe(true));
    await vi.waitFor(() => expect(text(screen)).toContain('common.retry'));
    await screen.unmount();

    resetTeamsSnapshotsForTests();
    harness.answer(serverId, '/v1/teams/get', { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture({ viewRoster: true }), counts: null }) });
    const asked = harness.requestsFor(SHARED_PATH).length;
    const refused = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(refused)).toContain('team-usage-unavailable'));
    expect(harness.requestsFor(SHARED_PATH)).toHaveLength(asked);
    await refused.unmount();
  });

  it('drops everybody’s numbers once the Home refuses the viewer, and says why', async () => {
    const serverId = await home(ADMIN);
    harness.answer(serverId, SHARED_PATH, { body: { members: [member({ accountId: 'account-nora', days: [1] })] } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$1.00'));
    harness.answer(serverId, SHARED_PATH, { status: 403, body: { error: 'team_forbidden' } });
    await wakeTeam(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('errors.permissionDenied'));
    expect(text(screen)).not.toContain('$1.00');
    expect(ids(screen)).not.toContain('team-usage-stale');
    await screen.unmount();
  });

  it.each([
    ['a member withdraws and the Home can’t be reached', { dispatchThenFail: true }, true],
    ['a member withdraws and the Home is in trouble', { status: 503, body: { error: 'unavailable' } }, true],
    ['the admin loses the role and the Home refuses', { status: 403, body: { error: 'team_forbidden' } }, true],
    ['nothing changed and the Home can’t be reached', { dispatchThenFail: true }, false],
  ] as const)('keeps nobody’s old totals on the screen after a Team change: %s', async (_case, failure, changed) => {
    const serverId = await home(ADMIN);
    harness.answer(serverId, SHARED_PATH, { body: { members: [member({ accountId: 'account-nora', days: [1] }), member({ accountId: 'account-jun', days: [6] })] } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$7.00'));
    harness.answer(serverId, SHARED_PATH, failure);
    if (changed) {
      await wakeTeam(serverId);
      await vi.waitFor(() => expect(ids(screen).some((id) => id.startsWith('team-shared-usage-load'))).toBe(true));
      expect(text(screen)).not.toMatch(/\$[167]\.00/);
      expect(ids(screen)).not.toContain('team-shared-usage-view');
      await screen.unmount();
      return;
    }
    // Coming back to the page asks again; without a change the last numbers stay, marked with their time.
    await screen.unmount();
    const again = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(again)).toContain('team-usage-stale'));
    expect(text(again)).toContain('$7.00');
    await again.unmount();
  });

  it('does not bring old totals back to someone whose admin role ended and returned', async () => {
    const serverId = await home(ADMIN);
    let gate = Promise.resolve();
    harness.answer(serverId, SHARED_PATH, { select: () => ({ respondAfter: gate, body: { members: [member({ accountId: 'account-jun', days: [6] })] } }) });
    const summary = (capabilities: Parameters<typeof teamCapabilitiesFixture>[0]) => harness.answer(serverId, '/v1/teams/get',
      { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture(capabilities), counts: null }) });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$6.00'));
    let answer!: () => void;
    gate = new Promise<void>((resolve) => { answer = resolve; });
    summary({ viewRoster: true });
    await wakeTeam(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-unavailable'));
    summary(ADMIN);
    await wakeTeam(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-members'));
    expect(text(screen)).not.toContain('$6.00');
    answer();
    await vi.waitFor(() => expect(text(screen)).toContain('$6.00'));
    await screen.unmount();
  });

  it('names a member from a further page of the member list, on a Home without plans', async () => {
    const serverId = await home(ADMIN);
    harness.answer(serverId, '/v1/teams/members/list', { select: (input) => ({ body: (input as { cursor?: string }).cursor
      ? { items: roster.slice(1), nextCursor: null } : { items: roster.slice(0, 1), nextCursor: 'page-2' } }) });
    harness.answer(serverId, SHARED_PATH, { body: { members: [member({ accountId: 'account-nora', days: [1] }), member({ accountId: 'account-jun', days: [2] }), member({ accountId: 'account-eva' })] } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(names(screen, 'team-shared-usage-members')).toContain('Eva'));
    expect(names(screen, 'team-shared-usage-members')).toContain('Jun');
    expect(names(screen, 'team-shared-usage-agents')).toContain('Jun');
    await screen.unmount();
  });

  it('never shows a withdrawn person’s earlier numbers for a period opened later', async () => {
    const serverId = await home(ADMIN);
    let gate = Promise.resolve();
    let members = [member({ accountId: 'account-nora', days: [1] })];
    harness.answer(serverId, SHARED_PATH, { select: () => ({ respondAfter: gate, body: { members } }) });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$1.00'));
    members = [member({ accountId: 'account-nora', days: [3] })];
    await act(async () => { screen.pressByTestId('team-shared-usage-filters.period:7days'); });
    await vi.waitFor(() => expect(text(screen)).toContain('$3.00'));

    members = [member({ accountId: 'account-nora' }), member({ accountId: 'account-jun', days: [4] })];
    await wakeTeam(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$4.00'));
    let answer!: () => void;
    gate = new Promise<void>((resolve) => { answer = resolve; });
    await act(async () => { screen.pressByTestId('team-shared-usage-filters.period:30days'); });
    expect(text(screen)).not.toContain('$1.00');
    answer();
    await vi.waitFor(() => expect(ids(screen)).not.toContain('team-shared-usage-refreshing'));
    await screen.unmount();
  });

  it('asks once for a further page of members the Home fails to answer', async () => {
    const serverId = await home(ADMIN);
    let further = 0;
    harness.answer(serverId, '/v1/teams/members/list', { select: (input) => {
      if (!(input as { cursor?: string }).cursor) return { body: { items: roster.slice(0, 1), nextCursor: 'page-2' } };
      further += 1;
      return { status: 503, body: { error: 'unavailable' } };
    } });
    harness.answer(serverId, SHARED_PATH, { body: { members: [member({ accountId: 'account-nora', days: [1] }), member({ accountId: 'account-jun', days: [2] })] } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$3.00'));
    await vi.waitFor(() => expect(further).toBeGreaterThan(0));
    await settle();
    expect(further).toBe(1);
    await screen.unmount();
  });

  it('tells no use, an unknown amount and a partial one apart, person by person', async () => {
    const serverId = await home(ADMIN);
    harness.answer(serverId, SHARED_PATH, { body: { members: [
      member({ accountId: 'account-nora', days: [2], agents: { codex: 0.5, gemini: 0.5 }, unpricedAgents: ['gemini'], coverage: { status: 'partial', reasons: ['counter_discontinuity'] } }),
      member({ accountId: 'account-jun', days: [4], agents: { codex: 1 }, unpricedAgents: ['codex'], coverage: { status: 'partial', reasons: ['unpriced_tokens'] } }),
      member({ accountId: 'account-eva', days: [] }),
    ] } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-agents'));
    const mix = () => JSON.parse(names(screen, 'team-shared-usage-agents')) as string[];
    expect(mix()).toEqual(expect.arrayContaining([
      expect.stringMatching(/^Nora, .*\$1\.00, .*: common\.unavailable$/),
      expect.stringMatching(/^Jun, .*: common\.unavailable$/),
      expect.stringMatching(/^Eva, teams\.usage\.shared\.nothingUsed$/),
    ]));
    expect(mix().join()).not.toMatch(/Jun[^"]*nothingUsed/);
    const rows = JSON.parse(names(screen, 'team-shared-usage-members')) as string[];
    const row = (name: string) => rows.filter((label) => label.includes(name)).join();
    expect(row('Nora')).toContain('factIncomplete');
    expect(row('Eva')).not.toContain('factIncomplete');
    await screen.unmount();
  });

  it('keeps the plan’s use below the overview on a Home with plans', async () => {
    const serverId = await home(ADMIN, true);
    harness.answer(serverId, SHARED_PATH, { body: { members: [member({ accountId: 'account-nora', days: [1] })] } });
    harness.answer(serverId, PLAN_PATH, { body: { quota: { period: '2026-12', expiresAt: '2027-01-01T00:00:00.000Z', meters: [] }, members: [] } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toEqual(expect.arrayContaining(['team-shared-usage-total', 'team-usage-pooled'])));
    expect(ids(screen).indexOf('team-shared-usage-total')).toBeLessThan(ids(screen).indexOf('team-usage-pooled'));
    await screen.unmount();
  });
});

describe('Projects and Session titles', () => {
  const plain = (value: unknown) => ({ content: { t: 'plain', v: JSON.stringify(value) }, recipientEnvelope: null });
  /** The Home answers Sessions and titles for one member at a time. */
  const sharedHome = async () => {
    const serverId = await home(ADMIN);
    const nora = { accountId: 'account-nora', days: [4], projects: { harbor: 0.75, unknown: 0.25 } };
    harness.answer(serverId, SHARED_PATH, { select: (input) => ({ body: { members: (input as { accountId?: string }).accountId
      ? [member({ ...nora, sessions: { 's-1': 0.75, 's-2': 0.25 } })]
      : [member({ ...nora, level: 'sessions' }), member({ accountId: 'account-jun', days: [6], projects: { j1: 1 } }), member({ accountId: 'account-eva', days: [2] })] } }) });
    harness.answer(serverId, NAMES_PATH, { select: (_input, request) => {
      const one = new URL(request.url).searchParams.get('accountId') === 'account-nora';
      const projects = plain({ harbor: { name: 'Harbor', anchor: 'harbor' } });
      return { body: { members: [{ accountId: 'account-nora', membershipId: 'm-nora', projects, ...(one ? { sessions: plain({ 's-1': { title: 'Paint the pier', version: 2 } }) } : {}) },
        ...(one ? [] : [{ accountId: 'account-jun', membershipId: 'm-jun', projects: null }])] } };
    } });
    return serverId;
  };

  it('shows what each Project cost, whose names are still to come, and what has no Project at all', async () => {
    const serverId = await sharedHome();
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-projects'));
    const projects = () => names(screen, 'team-shared-usage-projects');
    await vi.waitFor(() => expect(projects()).toContain('Harbor'));
    expect(projects()).toContain('$3.00');
    expect(projects()).toContain('teams.usage.shared.namesWaiting');
    expect(projects()).toContain('teams.usage.shared.withoutProject');
    expect(projects()).toContain('teams.usage.shared.totalsOnly(count=1)');
    expect(text(screen)).toContain('teams.usage.shared.namesWaitingNote(names=Jun)');
    // Eva shares totals only and still counts.
    expect(text(screen)).toContain('$12.00');
    await screen.unmount();
  });

  it('asks for a member’s Sessions only once they are opened', async () => {
    const serverId = await sharedHome();
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-projects'));
    await settle();
    const asked = () => harness.requestsFor(SHARED_PATH).filter((request) => (request.input as { accountId?: string }).accountId);
    expect(asked()).toEqual([]);
    expect(text(screen)).not.toContain('Paint the pier');
    await act(async () => { screen.pressByTestId('team-shared-usage-member-account-nora-toggle'); });
    await vi.waitFor(() => expect(text(screen)).toContain('Paint the pier'));
    expect(names(screen, 'team-shared-usage-member-account-nora-sessions')).toContain('teams.usage.shared.namesWaiting');
    expect(asked().map((request) => (request.input as { accountId?: string }).accountId)).toEqual(['account-nora']);
    // Nobody who shares totals only has anything to open.
    expect(ids(screen)).not.toContain('team-shared-usage-member-account-eva-toggle');
    await screen.unmount();
  });

  it('tells an admin without encryption that an encrypted member’s names can’t be shown, and keeps the amount', async () => {
    const serverId = await sharedHome();
    const sealed = { content: { t: 'encrypted', c: Buffer.alloc(64, 7).toString('base64') }, recipientEnvelope: null };
    harness.answer(serverId, NAMES_PATH, { body: { members: [{ accountId: 'account-nora', membershipId: 'm-nora', projects: sealed }, { accountId: 'account-jun', membershipId: 'm-jun', projects: null }] } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-projects-unreadable'));
    expect(names(screen, 'team-shared-usage-projects')).toMatch(/namesUnreadable[^"]*\$3\.00/);
    // Jun's names are only late, and that stays a different sentence.
    expect(text(screen)).toContain('teams.usage.shared.namesWaitingNote(names=Jun)');
    await screen.unmount();
  });

  it('keeps the numbers when the names can’t be read, and offers to read them again', async () => {
    const serverId = await sharedHome();
    harness.answer(serverId, NAMES_PATH, { status: 503, body: { error: 'unavailable' } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-projects-failed'));
    expect(text(screen)).toContain('$12.00');
    await screen.unmount();
  });
});

describe('Budget this month', () => {
  const POLICY_PATH = '/v1/teams/policy/set';
  const NORA = { subject: { kind: 'member', accountId: 'account-nora' }, monthlyUsd: 30 };
  const TEAM = { subject: { kind: 'team' }, monthlyUsd: 40 };
  const budgetsOf = (screen: Screen) => names(screen, 'team-usage-budgets');
  /** 25 December: 24 finished days. The month's answer is told apart from the page's by its amount. */
  const budgetHome = async (budgets: readonly unknown[] | undefined, capabilities: Parameters<typeof teamCapabilitiesFixture>[0] = { ...ADMIN, managePolicy: true }) => {
    const serverId = await home(capabilities);
    harness.answer(serverId, SHARED_PATH, { select: (input) => ({ body: { ...(budgets ? { budgets } : {}), members: [
      member({ accountId: 'account-nora', days: [(input as { firstDay: string }).firstDay === '2026-12-01' ? 24 : 26] }), member({ accountId: 'account-jun' }), member({ accountId: 'account-eva' })] } }) });
    return serverId;
  };
  const asked = () => harness.requestsFor(SHARED_PATH).map((request) => (request.input as { firstDay: string }).firstDay);
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 25, 10) }); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows what the month used of each amount, and names the amount alone for somebody who shares nothing', async () => {
    const serverId = await budgetHome([TEAM, NORA, { subject: { kind: 'member', accountId: 'account-jun' }, monthlyUsd: 700 }]);
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(budgetsOf(screen)).toContain('$24.00'));
    // 24 of 24 days: a dollar a day, so 31 by the end of the month.
    expect(budgetsOf(screen)).toContain('teams.usage.budget.wholeTeam, $24.00 teams.usage.budget.ofAmount(amount=$40), teams.usage.budget.onPace(amount=$31)');
    expect(budgetsOf(screen)).toMatch(/\$24\.00 teams\.usage\.budget\.ofAmount\(amount=\$30\), teams\.usage\.budget\.runsOut\(date=December 30\)/);
    expect(budgetsOf(screen)).toContain('Jun, teams.usage.shared.notShared · $700');
    expect(text(screen)).toContain('teams.usage.budget.counts(shared=1,total=3)');
    expect(asked()).toContain('2026-12-01');
    await screen.unmount();
  });

  it('lets the page stand while the month is read, and asks for no month without a budget', async () => {
    const without = await usagePage(await budgetHome([]));
    await vi.waitFor(() => expect(text(without)).toContain('teams.usage.budget.none'));
    await settle();
    expect(asked()).toEqual(asked().filter((day) => day !== '2026-12-01'));
    await without.unmount();

    await harness.reset();
    resetTeamsSnapshotsForTests();
    const serverId = await budgetHome([TEAM]);
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => { answer = resolve; });
    harness.answer(serverId, SHARED_PATH, { select: (input) => {
      const month = (input as { firstDay: string }).firstDay === '2026-12-01';
      return { ...(month ? { respondAfter: gate } : {}), body: { budgets: [TEAM], members: [member({ accountId: 'account-nora', days: [month ? 24 : 26] })] } };
    } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('$26.00'));
    expect(budgetsOf(screen)).toContain('$40');
    expect(budgetsOf(screen)).not.toContain('$26.00');
    answer();
    await vi.waitFor(() => expect(budgetsOf(screen)).toContain('$24.00'));
    await screen.unmount();
  });

  it('doesn’t ask again for a month the page already shows', async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 31, 10));
    const screen = await usagePage(await budgetHome([TEAM]));
    await vi.waitFor(() => expect(budgetsOf(screen)).toContain('$24.00'));
    await settle();
    expect(new Set(asked())).toEqual(new Set(['2026-12-01']));
    expect(asked()).toHaveLength(1);
    await screen.unmount();
  });

  it('starts on the second day of a month', async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 1, 10));
    const screen = await usagePage(await budgetHome([TEAM]));
    await vi.waitFor(() => expect(budgetsOf(screen)).toContain('teams.usage.budget.startsTomorrow · $40'));
    expect(asked()).not.toContain('2026-12-01');
    await screen.unmount();
  });

  it('saves only the changed amounts, in one change of the Team', async () => {
    const serverId = await budgetHome([TEAM, NORA]);
    harness.answer(serverId, POLICY_PATH, { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture({ ...ADMIN, managePolicy: true }), counts: null }) });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-budgets-edit'));
    await act(async () => { screen.pressByTestId('team-usage-budgets-edit'); });
    const type = (id: string, value: string) => act(async () => { screen.changeTextByTestId(`team-usage-budget-field-${id}`, value); });
    await type('team', 'a lot');
    expect(text(screen)).toContain('teams.usage.budget.invalid');
    await type('team', '40');
    await type('member:account-nora', '');
    await type('member:account-jun', '12,50');
    await act(async () => { screen.pressByTestId('team-usage-budgets-save'); });
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-budgets-edit'));
    expect(harness.requestsFor(POLICY_PATH).map((request) => request.input)).toEqual([{ v: 1, teamId: 'team-1', usageBudgets: [
      { subject: { kind: 'member', accountId: 'account-nora' }, monthlyUsd: null }, { subject: { kind: 'member', accountId: 'account-jun' }, monthlyUsd: 12.5 }] }]);
    await screen.unmount();
  });

  it('lets an owner set the first amount before anybody shares', async () => {
    const serverId = await home({ ...ADMIN, managePolicy: true });
    harness.answer(serverId, SHARED_PATH, { body: { budgets: [], members: roster.map((row) => member({ accountId: row.accountId })) } });
    harness.answer(serverId, POLICY_PATH, { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture({ ...ADMIN, managePolicy: true }), counts: null }) });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-empty'));
    await act(async () => { screen.pressByTestId('team-usage-budgets-edit'); });
    await act(async () => { screen.changeTextByTestId('team-usage-budget-field-team', '90'); });
    await act(async () => { screen.pressByTestId('team-usage-budgets-save'); });
    await vi.waitFor(() => expect(harness.requestsFor(POLICY_PATH).map((request) => request.input))
      .toEqual([{ v: 1, teamId: 'team-1', usageBudgets: [{ subject: { kind: 'team' }, monthlyUsd: 90 }] }]));
    await screen.unmount();
  });

  it('keeps what was typed and says why when the Home refuses it', async () => {
    const serverId = await budgetHome([]);
    harness.answer(serverId, POLICY_PATH, { status: 400, body: { error: 'invalid_team_input' } });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-budgets-edit'));
    await act(async () => { screen.pressByTestId('team-usage-budgets-edit'); });
    await act(async () => { screen.changeTextByTestId('team-usage-budget-field-team', '90'); });
    await act(async () => { screen.pressByTestId('team-usage-budgets-save'); });
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-budgets-error'));
    expect(screen.findByTestId('team-usage-budget-field-team')!.props.value).toBe('90');
    await screen.unmount();
  });

  it('offers to remove the amount of a Project that nobody shares anymore', async () => {
    const subject = { kind: 'project', keys: [{ accountId: 'account-gone', key: 'project-gone' }] };
    const serverId = await budgetHome([{ subject, monthlyUsd: 25 }]);
    harness.answer(serverId, POLICY_PATH, { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture({ ...ADMIN, managePolicy: true }), counts: null }) });
    const screen = await usagePage(serverId);
    await vi.waitFor(() => expect(text(screen)).toContain('teams.usage.budget.projectGone'));
    expect(text(screen)).toContain('$25');
    // Changing it speaks of the same Project in the same words.
    await act(async () => { screen.pressByTestId('team-usage-budgets-edit'); });
    expect(text(screen)).toContain('teams.usage.budget.projectGone');
    await act(async () => { screen.pressByTestId('team-usage-budgets-cancel'); });
    await act(async () => { screen.pressByTestId('team-usage-budget-project:account-gone:project-gone-remove'); });
    await vi.waitFor(() => expect(harness.requestsFor(POLICY_PATH).map((request) => request.input))
      .toEqual([{ v: 1, teamId: 'team-1', usageBudgets: [{ subject, monthlyUsd: null }] }]));
    await screen.unmount();
  });

  it('offers no budget on a Home that doesn’t keep any, and no change to who can’t make one', async () => {
    const older = await usagePage(await budgetHome(undefined));
    await vi.waitFor(() => expect(text(older)).toContain('$26.00'));
    expect(ids(older)).not.toContain('team-usage-budgets');
    await older.unmount();
    await harness.reset();
    resetTeamsSnapshotsForTests();
    const reader = await usagePage(await budgetHome([TEAM], { ...ADMIN, managePolicy: false }));
    await vi.waitFor(() => expect(budgetsOf(reader)).toContain('$24.00'));
    expect(ids(reader)).not.toContain('team-usage-budgets-edit');
    await reader.unmount();
  });

  it('tells a member their own amount, also when they share nothing', async () => {
    const serverId = await home({ viewRoster: true });
    harness.answer(serverId, SHARING_PATH, { body: { level: 'none', includeOutside: false, monthlyBudgetUsd: 700 } });
    const screen = await sharingPage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-sharing-budget'));
    expect(text(screen)).toContain('teams.usage.budget.perMonth(amount=$700)');
    await screen.unmount();
  });
});

describe('What you share', () => {
  const levels = (screen: Screen) => ids(screen).filter((id) => /^team-usage-sharing-level:[a-z]+$/.test(id)).map((id) => id.split(':')[1]);

  it.each([
    ['a Home that knows names', { body: { membershipId: 'm-nora', sharing: { level: 'none', includeOutside: false } } }, ['none', 'totals', 'projects', 'sessions']],
    ['a Home from before them', { status: 404, body: { error: 'not_found' } }, ['none', 'totals']],
  ])('offers what the Home can hold: %s', async (_case, answer, offered) => {
    const serverId = await home({ viewRoster: true });
    harness.answer(serverId, SHARING_PATH, { body: { level: 'none', includeOutside: false } });
    harness.answer(serverId, OWN_NAMES_PATH, answer);
    const screen = await sharingPage(serverId);
    await vi.waitFor(() => expect(levels(screen).length).toBeGreaterThan(0));
    expect([...new Set(levels(screen))]).toEqual(offered);
    await screen.unmount();
  });

  const ownUsage = (serverId: string) => harness.answer(serverId, OWN_USAGE_PATH, { select: (input) => {
    const outside = (input as { filters?: { execution?: unknown } }).filters?.execution === undefined;
    const own = member({ accountId: 'account-nora', days: [outside ? 9 : 2] }).usage!;
    return { body: { v: 1, totals: own.totals, series: own.days, breakdowns: { agent: own.agents },
      coverage: { ...own.coverage, sources: [], missingDimensions: [], ranked: [] } } };
  } });

  it('shows the person’s own Projects by name before anything is saved, and removes the names with a lower choice', async () => {
    const serverId = await home({ viewRoster: true });
    harness.answer(serverId, SHARING_PATH, { body: { level: 'none', includeOutside: false } });
    harness.answer(serverId, OWN_NAMES_PATH, { body: { membershipId: 'm-nora', sharing: { level: 'none', includeOutside: false } } });
    harness.answer(serverId, `POST ${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, { body: createPlainProjectAccountRowListFixture({ workspaceRefs: [
      { id: 'harbor', serverId, machineId: 'laptop', rootPath: '/home/nora/private-folder/harbor', createdAtMs: 1, label: 'Harbor' }] }) });
    const own = member({ accountId: 'account-nora', days: [4], projects: { harbor: 0.75, unknown: 0.25 } }).usage!;
    harness.answer(serverId, OWN_USAGE_PATH, { body: { v: 1, totals: own.totals, series: own.days, breakdowns: { agent: own.agents, project: own.projects },
      coverage: { ...own.coverage, sources: [], missingDimensions: [], ranked: [] } } });
    const screen = await sharingPage(serverId);
    await vi.waitFor(() => expect(levels(screen)).toContain('projects'));
    await act(async () => { screen.pressByTestId('team-usage-sharing-level:projects'); });
    const projects = 'team-shared-usage-member-account-nora-projects';
    await vi.waitFor(() => expect(ids(screen)).toContain(projects));
    await vi.waitFor(() => expect(names(screen, projects)).toContain('Harbor'));
    expect(names(screen, projects)).toContain('$3.00');
    expect(text(screen)).not.toContain('private-folder');
    expect(harness.requestsFor(SHARING_SET_PATH)).toHaveLength(0);
    await act(async () => { screen.pressByTestId('team-usage-sharing-level:totals'); });
    await vi.waitFor(() => expect(text(screen)).not.toContain('Harbor'));
    await screen.unmount();
  });

  it('starts at Nothing, shows the row a choice would share, and shares only once it is saved', async () => {
    const serverId = await home({ viewRoster: true });
    ownUsage(serverId);
    harness.answer(serverId, SHARING_PATH, { body: { level: 'none', includeOutside: false } });
    harness.answer(serverId, SHARING_SET_PATH, { select: (input) => {
      const { level, includeOutside } = input as { level: string; includeOutside: boolean };
      return { body: { level, includeOutside } };
    } });
    const screen = await sharingPage(serverId);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-sharing-preview'));
    expect(text(screen)).toContain('teams.usage.shared.notShared');
    expect(ids(screen)).not.toContain('team-usage-sharing-outside');
    expect(ids(screen)).not.toContain('team-usage-sharing-save');
    // Nothing asks the Home for no usage at all.
    const usageQuestions = () => harness.requestsFor(OWN_USAGE_BATCH_PATH)
      .flatMap((request) => (request.input as { queries: readonly { dateRange: { startMs: number; endMs: number } }[] }).queries.map((query) => query.dateRange));
    await settle();
    expect(usageQuestions()).toEqual([]);

    await act(async () => { screen.pressByTestId('team-usage-sharing-level:totals'); });
    await vi.waitFor(() => expect(text(screen)).toContain('$2.00'));
    // The same finished days as the owners and admins are answered.
    expect(usageQuestions().length).toBeGreaterThan(0);
    for (const range of usageQuestions()) expect(range).toEqual({ startMs: Date.parse(daysAgo(30)), endMs: Date.parse(daysAgo(0)) });
    await act(async () => { screen.pressByTestId('team-usage-sharing-outside'); });
    await vi.waitFor(() => expect(text(screen)).toContain('$9.00'));
    expect(harness.requestsFor(SHARING_SET_PATH)).toHaveLength(0);

    await act(async () => { screen.pressByTestId('team-usage-sharing-save'); });
    await vi.waitFor(() => expect(ids(screen)).not.toContain('team-usage-sharing-save'));
    expect(harness.requestsFor(SHARING_SET_PATH).map((request) => request.input)).toEqual([
      { v: 1, teamId: 'team-1', level: 'totals', includeOutside: true },
    ]);
    expect(text(screen)).toContain('$9.00');
    await screen.unmount();
  });

  it('shows the Home’s amounts, not the person’s own prices, in cost and in tokens', async () => {
    const serverId = await home({ viewRoster: true });
    const model = 'made-up-model';
    const own = member({ accountId: 'account-nora', days: [2], costKind: 'api_equivalent' }).usage!;
    const priceCatalog = { ...bundledUsageModelPriceCatalog, models: { ...bundledUsageModelPriceCatalog.models, [model]: { inputUsdPerMillion: 10, outputUsdPerMillion: 0 } } };
    harness.answer(serverId, OWN_USAGE_PATH, { select: (input) => ({ body: { v: 1, totals: own.totals, series: own.days, breakdowns: { agent: own.agents }, costFacts: [],
      ...((input as { includePriceCatalog?: boolean }).includePriceCatalog ? { priceCatalog, contributions: own.days.map((day, index) => ({
        id: `event-${index}`, agentId: 'codex', observedAtMs: day.bucketStartMs, sessionId: null, turnId: null, modelId: model, machineId: null, projectKey: null,
        workspaceId: null, source: 'codex-native-accounting', tokens: day.tokens, cost: day.cost })) } : {}),
      coverage: { ...own.coverage, sources: [], missingDimensions: [], ranked: [] } } }) });
    harness.answer(serverId, SHARING_PATH, { body: { level: 'totals', includeOutside: false } });
    storage.getState().applySettingsLocal({ usageModelPriceOverridesV1: { [model]: { kind: 'rates', inputUsdPerMillion: 1_000, outputUsdPerMillion: 0 } } });
    const screen = await sharingPage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-shared-usage-agents'));
    expect(names(screen, 'team-shared-usage-members')).toContain('$2.00');
    expect(names(screen, 'team-shared-usage-agents')).toContain('$2.00');
    await act(async () => { screen.pressByTestId('team-usage-sharing-preview.metric:tokens'); });
    expect(names(screen, 'team-shared-usage-agents')).toContain('200');
    expect(names(screen, 'team-shared-usage-agents')).not.toContain('$');
    await screen.unmount();
  });

  it.each([true, false])('says what the Team’s plan shows whatever the choice, where the Home has plans: %s', async (plansEnabled) => {
    const serverId = await home({ viewRoster: true }, plansEnabled);
    harness.answer(serverId, SHARING_PATH, { body: { level: 'none', includeOutside: false } });
    const screen = await sharingPage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-sharing-preview'));
    if (plansEnabled) await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-sharing-plan-notice'));
    else { await settle(); expect(ids(screen)).not.toContain('team-usage-sharing-plan-notice'); }
    await screen.unmount();
  });

  it('turns the wider choice off with Nothing, so a later Totals starts without it', async () => {
    const serverId = await home({ viewRoster: true });
    ownUsage(serverId);
    harness.answer(serverId, SHARING_PATH, { body: { level: 'totals', includeOutside: true } });
    harness.answer(serverId, SHARING_SET_PATH, { select: (input) => {
      const { level, includeOutside } = input as { level: string; includeOutside: boolean };
      return { body: { level, includeOutside } };
    } });
    const screen = await sharingPage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-sharing-outside'));
    await act(async () => { screen.pressByTestId('team-usage-sharing-level:none'); });
    await act(async () => { screen.pressByTestId('team-usage-sharing-save'); });
    await vi.waitFor(() => expect(ids(screen)).not.toContain('team-usage-sharing-save'));
    await act(async () => { screen.pressByTestId('team-usage-sharing-level:totals'); });
    await act(async () => { screen.pressByTestId('team-usage-sharing-save'); });
    await vi.waitFor(() => expect(harness.requestsFor(SHARING_SET_PATH).map((request) => request.input)).toEqual([
      { v: 1, teamId: 'team-1', level: 'none', includeOutside: false }, { v: 1, teamId: 'team-1', level: 'totals', includeOutside: false },
    ]));
    // Going to Totals and back changes nothing, so there is nothing to save.
    await vi.waitFor(() => expect(ids(screen)).not.toContain('team-usage-sharing-save'));
    await screen.unmount();
  });

  it('keeps the choice open and says why when the Home refuses it', async () => {
    const serverId = await home({ viewRoster: true });
    ownUsage(serverId);
    harness.answer(serverId, SHARING_PATH, { body: { level: 'none', includeOutside: false } });
    harness.answer(serverId, SHARING_SET_PATH, { status: 403, body: { error: 'team_forbidden' } });
    const screen = await sharingPage(serverId);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-sharing-preview'));
    await act(async () => { screen.pressByTestId('team-usage-sharing-level:totals'); });
    await act(async () => { screen.pressByTestId('team-usage-sharing-save'); });
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-sharing-error'));
    expect(ids(screen)).toContain('team-usage-sharing-save');
    await screen.unmount();
  });

  it.each([['a member', { viewRoster: true }], ['an admin', ADMIN]] as const)('is one press from the Team page for %s', async (_who, capabilities) => {
    const serverId = await home(capabilities);
    harness.answer(serverId, SHARING_PATH, { body: { level: 'totals', includeOutside: false } });
    const screen = await renderScreen(<AppPaneProvider><TeamOverviewScreen serverId={serverId} teamId="team-1" /></AppPaneProvider>);
    await vi.waitFor(() => expect(text(screen)).toContain('teams.usage.shared.totals'));
    await act(async () => { screen.pressByTestId('team-overview-usage-sharing'); });
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/\/team-1\/usage-sharing$/));
    await screen.unmount();
  });
});
