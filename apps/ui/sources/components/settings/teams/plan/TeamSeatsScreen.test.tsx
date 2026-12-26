import * as React from 'react';
import Color from 'color';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_TEAM_MEMBERSHIP_CAPABILITIES_V1, type TeamSeatsV1 } from '@happier-dev/protocol/teams';
import { act } from 'react-test-renderer';

import {
  accountDisplayProfileFixture,
  collectRenderedTestIds,
  homePlansFixture,
  renderScreen,
  standardCleanup,
  teamCapabilitiesFixture,
  teamMembershipFixture,
  teamSummaryFixture,
} from '@/dev/testkit';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';

import { installSettingsViewCommonModuleMocks } from '../../settingsViewTestHelpers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

installSettingsViewCommonModuleMocks({
  storage: 'real',
  unistyles: async () => {
    const { darkTheme } = await import('@/theme');
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock({ theme: darkTheme, rt: { themeName: 'dark', colorScheme: 'dark' } });
  },
  router: async () => ({
    useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }),
    useNavigation: () => ({ setOptions: vi.fn() }),
    useLocalSearchParams: () => ({}),
  }),
});

const { Platform, StyleSheet } = await import('react-native');
const harness = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(harness);
const { resetTeamsSnapshotsForTests } = await import('@/sync/store/teams/teamsSnapshots');
const { resetTeamsDirectoryEngineForTests } = await import('@/sync/engine/teams/teamsDirectoryEngine');
const { resetTeamActionClientForTests } = await import('@/sync/ops/teams/teamActionClient');
const { TeamSeatsScreen } = await import('./TeamSeatsScreen');
const { TeamUsageScreen } = await import('./TeamUsageScreen');
const { TeamSeatReviewSheet } = await import('./TeamSeatReviewSheet');
const { Modal } = await import('@/modal');
const { formatPlanDate } = await import('@/components/plans/planSurfaceCopy');
// The Home front door loads the Action executor on its first read; resolve that graph before any case's deadline starts.
await import('@/sync/ops/actions/defaultActionExecutor');

const SEATS_PATH = '/v1/teams/billing/seats';
const DECIDE_PATH = '/v1/teams/seats/requests/decide';
const USAGE_PATH = '/v1/teams/usage';
const ROSTER_PATH = '/v1/teams/members/list';
const CANCEL_PATH = '/v1/teams/billing/cancel';
const POLICY_PATH = '/v1/teams/policy/set';
const PORTAL_PATH = '/v1/teams/team-1/billing/portal';
const billingActions = { portalAvailable: true, cancellationAvailable: true, cancellationPending: false, cancellationScheduled: false };

const owner = teamMembershipFixture({ id: 'm-nora', accountId: 'account-nora', role: 'owner', account: accountDisplayProfileFixture('Nora') });
const guest = teamMembershipFixture({
  id: 'm-eva', accountId: 'account-eva', role: 'guest', account: accountDisplayProfileFixture('Eva'),
  capabilities: { ...NO_TEAM_MEMBERSHIP_CAPABILITIES_V1, setRole: true },
});

function seats(overrides: Partial<TeamSeatsV1> = {}): TeamSeatsV1 {
  return {
    freeSeats: 3,
    paidSeats: 6,
    activeMemberCount: 7,
    activeGuestCount: 1,
    monthlyPrice: { amountMinor: 2400, currency: 'usd' },
    checkoutAvailable: true,
    autoApproveSeats: false,
    pendingRequests: [
      { id: 'seat-1', accountId: 'account-jun', requestedRole: 'member', status: 'pending_approval', createdAt: '2026-12-05T09:00:00.000Z', profile: accountDisplayProfileFixture('Jun') },
    ],
    ...overrides,
  };
}

async function home(capabilities: Parameters<typeof teamCapabilitiesFixture>[0], paidPlansEnabled = true, plansEnabled = true, supporterEnabled?: boolean) {
  const serverId = await harness.addHome({
    name: 'Happier Cloud', serverUrl: 'https://cloud.example', accountId: 'account-nora', teamsEnabled: true, plansEnabled, paidPlansEnabled, supporterEnabled,
  });
  await harness.selectHomes([serverId]);
  harness.answer(serverId, '/v1/teams/get', { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture(capabilities) }) });
  harness.answer(serverId, ROSTER_PATH, { body: { items: [owner, guest], nextCursor: null } });
  return serverId;
}

const ids = (screen: Awaited<ReturnType<typeof renderScreen>>) => collectRenderedTestIds(screen.tree.toJSON());
const platformOS = Platform.OS;

beforeEach(async () => {
  resetTeamsSnapshotsForTests();
  resetTeamsDirectoryEngineForTests();
  resetTeamActionClientForTests();
  await harness.reset();
  await harness.selectHomes([]);
  Platform.OS = 'web';
  vi.mocked(Modal.confirm).mockReset().mockResolvedValue(false);
});
afterEach(() => {
  Platform.OS = platformOS;
  standardCleanup();
});

describe('Team › Seats', () => {
  it('shows an automatically approved seat is waiting for billing, while keeping recovery available', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({
      autoApproveSeats: true,
      pendingRequests: seats().pendingRequests.map((request) => ({ ...request, status: 'pending_confirmation' as const })),
    }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-review:seat-1'));
    const copy = screen.getTextContent();
    expect(copy).toContain('teams.billing.requestAdding');
    expect(copy).not.toContain('teams.billing.waitingTitle');
    expect(copy).not.toContain('teams.billing.waitingDescription');
    await screen.unmount();
  });

  it('shows the billing owner the request waiting for their yes, who holds a seat, and the guests they can give one to', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats() });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-review:seat-1'));
    expect(ids(screen)).toEqual(expect.arrayContaining([
      'team-seats-person:account-nora',
      'team-seats-give:account-eva',
      'team-seats-auto-approve-row',
    ]));
    expect(screen.getTextContent()).toContain('teams.billing.waitingTitle');
    expect(screen.getTextContent()).toContain('teams.billing.waitingDescription');
    expect(screen.findByTestId('team-seats-sub')?.props.children).toContain('$144');
    expect(screen.findByTestId('team-seats-guests-line')?.props.children).toBe('teams.billing.guestsLine(count=1,cap=30)');
    expect(harness.requestsFor(SEATS_PATH)).toHaveLength(1);
    expect(ids(screen)).not.toContain('team-billing-portal');
    expect(ids(screen)).not.toContain('team-billing-cancel');
    await screen.unmount();
  });

  it('renders the signed consent for the pending requester and seat holder independently of the guest', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true }, true, true, true);
    const data = seats();
    harness.answer(serverId, SEATS_PATH, { body: {
      ...data,
      pendingRequests: data.pendingRequests.map(request => ({ ...request, profile: { ...request.profile, supporter: true } })),
    } });
    harness.answer(serverId, ROSTER_PATH, { body: {
      items: [{ ...owner, account: { ...owner.account, supporter: true } }, guest], nextCursor: null,
    } });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    try {
      await vi.waitFor(() => expect(ids(screen)).toEqual(expect.arrayContaining([
        'team-seats-request:seat-1', 'team-seats-person:account-nora', 'team-seats-guest:account-eva',
      ])));
      const rings = (id: string) => screen.root.findAll(node => node.props.testID === id)
        .flatMap(row => row.findAll(node => node.props.testID === 'account-avatar-supporter-ring' && typeof node.type === 'string'));
      expect(rings('team-seats-request:seat-1').length).toBeGreaterThan(0);
      expect(rings('team-seats-person:account-nora').length).toBeGreaterThan(0);
      expect(rings('team-seats-guest:account-eva')).toHaveLength(0);
      expect(harness.requestsFor(ROSTER_PATH)).toHaveLength(1);
    } finally {
      await screen.unmount();
    }
  });

  it.each(['ios', 'android'] as const)('shows Seats as read-only on %s', async (platform) => {
    Platform.OS = platform;
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ billingActions, autoApproveSeats: true }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toEqual(expect.arrayContaining([
      'team-seats-request:seat-1', 'team-seats-person:account-nora', 'team-seats-guest:account-eva',
    ])));
    // Whether new seats are bought at once is shown here and chosen on the web.
    expect(ids(screen)).not.toContain('team-seats-auto-approve-switch');
    const autoApprove = screen.findAllByTestId('team-seats-auto-approve-row');
    expect(autoApprove.length).toBeGreaterThan(0);
    expect(autoApprove.every((node) => node.props.onPress === undefined)).toBe(true);
    expect(screen.getTextContent()).toContain('common.on');
    expect(ids(screen)).not.toContain('team-seats-review:seat-1');
    expect(ids(screen)).not.toContain('team-seats-give:account-eva');
    expect(ids(screen)).not.toContain('team-seats-checkout');
    expect(screen.findAllByTestId('team-seats-sub').map((node) => node.props.children)).toEqual([]);
    expect(ids(screen)).not.toContain('team-billing-portal');
    expect(ids(screen)).not.toContain('team-billing-cancel');
    await screen.unmount();
  });

  it('shows Team Free what Team adds instead of seats and guests', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 0, activeMemberCount: 2, activeGuestCount: 0, pendingRequests: [] }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-with-team'));
    expect(ids(screen)).not.toContain('team-seats-guests');
    expect(ids(screen)).not.toContain('team-seats-auto-approve-row');
    await screen.unmount();
  });

  it('says when the paid plan ended, how long its history limits stay, and counts everyone who is still here', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    const endedAt = Date.now() - 86_400_000;
    harness.answer(serverId, '/v1/plans', { body: homePlansFixture() });
    harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 0, freeSeats: 1, activeMemberCount: 2, activeGuestCount: 1, pendingRequests: [],
      billingActions: { ...billingActions, cancellationAvailable: false, periodEndsAt: new Date(endedAt).toISOString() } }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(screen.findByTestId('team-seats-ended')?.props.children).toBe(
      `teams.billing.planEnded(date=${formatPlanDate(endedAt)},until=${formatPlanDate(endedAt + 90 * 86_400_000)})`));
    expect(screen.getTextContent()).toContain('teams.billing.freeHeadlineDetail(count=2,max=1)');
    expect(ids(screen)).toEqual(expect.arrayContaining(['team-seats-person:account-nora', 'team-seats-person:account-eva']));
    await screen.unmount();
  });

  it('shows the Home’s Beta full decision to an eligible Team owner', async () => {
    const serverId = await home({ viewRoster: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: { ...seats({ paidSeats: 0, pendingRequests: [], checkoutAvailable: false }), full: true } });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-with-team'));
    // Beta full stands where the purchase would be, not as a note under an empty button row.
    expect(ids(screen)).toContain('team-seats-full');
    expect(ids(screen)).not.toContain('team-seats-checkout-note');
    expect(screen.getTextContent()).toContain('planSurface.planFull');
    expect(ids(screen)).not.toContain('team-seats-checkout');
    expect(harness.requestsFor('/v1/teams/team-1/billing/checkout')).toHaveLength(0);
    await screen.unmount();
  });

  it('asks an owner without a verified e-mail where receipts go, and asks again when Polar refuses the address', async () => {
    const serverId = await home({ viewRoster: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 0, activeMemberCount: 2, activeGuestCount: 0, pendingRequests: [] }) });
    const checkoutPath = '/v1/teams/team-1/billing/checkout';
    const url = 'https://checkout.example/team';
    const prompt = vi.mocked(Modal.prompt).mockReset();
    prompt.mockImplementationOnce(async () => {
      harness.answer(serverId, `POST ${checkoutPath}`, { status: 409, body: { error: 'receipt_email_refused' } });
      return 'nora@nowhere.example';
    }).mockImplementationOnce(async () => null)
      .mockImplementationOnce(async () => {
        harness.answer(serverId, `POST ${checkoutPath}`, { body: { url } });
        return ' billing@acme.example ';
      });
    harness.answer(serverId, `POST ${checkoutPath}`, { status: 409, body: { error: 'receipt_email_required' } });
    const open = vi.fn();
    vi.stubGlobal('open', open);
    try {
      const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
      await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-checkout'));
      await act(async () => { await screen.pressByTestIdAsync('team-seats-checkout'); });
      await vi.waitFor(() => expect(screen.getTextContent()).toContain('teams.seats.receiptEmailRefused'));
      expect(prompt).toHaveBeenCalledTimes(2);
      expect(prompt.mock.calls.map(call => String(call[1]).includes('teams.seats.receiptEmailHelp'))).toEqual([true, true]);
      expect(open).not.toHaveBeenCalled();

      await act(async () => { await screen.pressByTestIdAsync('team-seats-checkout'); });
      await vi.waitFor(() => expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer'));
      expect(harness.requestsFor(checkoutPath).at(-1)?.input).toEqual({ receiptEmail: 'billing@acme.example' });
      expect(screen.getTextContent()).not.toContain('teams.seats.receiptEmailRefused');
      await screen.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the exact Team checkout pending then reloads the seats after that order settles', async () => {
    const serverId = await home({ viewRoster: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 0, activeMemberCount: 2, activeGuestCount: 0, pendingRequests: [] }) });
    const checkoutPath = '/v1/teams/team-1/billing/checkout';
    const url = 'https://checkout.example/team';
    const checkoutId = 'c505e71d-4c29-4045-86aa-ec921383884a';
    const refreshPath = '/v1/billing/refresh';
    harness.answer(serverId, `POST ${checkoutPath}`, { body: { url, checkoutId } });
    harness.answer(serverId, `POST ${refreshPath}`, { body: { ok: true, checkoutReceipt: { status: 'pending' } } });
    const open = vi.fn();
    vi.stubGlobal('open', open);
    try {
      const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
      await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-checkout'));
      expect(harness.requestsFor(checkoutPath)).toHaveLength(0);
      await act(async () => { await screen.pressByTestIdAsync('team-seats-checkout'); });
      await vi.waitFor(() => expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer'));
      expect(harness.requestsFor(checkoutPath)).toHaveLength(1);
      expect(ids(screen)).toContain('team-seats-check-again');
      await screen.pressByTestIdAsync('team-seats-check-again');
      await vi.waitFor(() => expect(harness.requestsFor(refreshPath)).toHaveLength(1));
      expect(harness.requestsFor(refreshPath)[0]?.input).toMatchObject({ checkoutId, teamId: 'team-1' });
      expect(ids(screen)).toContain('team-seats-with-team');
      harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 2, activeMemberCount: 2, activeGuestCount: 0, checkoutAvailable: false }) });
      harness.answer(serverId, `POST ${refreshPath}`, { body: { ok: true, checkoutReceipt: { status: 'settled' } } });
      await screen.pressByTestIdAsync('team-seats-check-again');
      await vi.waitFor(() => expect(screen.findByTestId('team-seats-sub')?.props.children).toContain('$48'));
      expect(ids(screen)).not.toContain('team-seats-check-again');
      await screen.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('finishes a waiting purchase by itself once the Home has recorded the payment', async () => {
    const serverId = await home({ viewRoster: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 0, activeMemberCount: 2, activeGuestCount: 0, pendingRequests: [] }) });
    const checkoutId = 'c505e71d-4c29-4045-86aa-ec921383884a';
    harness.answer(serverId, 'POST /v1/teams/team-1/billing/checkout', { body: { url: 'https://checkout.example/team', checkoutId } });
    harness.answer(serverId, 'POST /v1/billing/refresh', { body: { ok: true, checkoutReceipt: { status: 'settled' } } });
    vi.stubGlobal('open', vi.fn());
    try {
      const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
      await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-checkout'));
      await act(async () => { await screen.pressByTestIdAsync('team-seats-checkout'); });
      await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-check-again'));

      harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 2, activeMemberCount: 2, activeGuestCount: 0, checkoutAvailable: false }) });
      const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
      const { TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } = await import('@happier-dev/protocol/changes');
      await act(async () => publishHomeAccountChange(serverId, [TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1]));

      await vi.waitFor(() => expect(ids(screen)).not.toContain('team-seats-check-again'));
      expect(harness.requestsFor('/v1/billing/refresh').map((request) => request.input)).toEqual([
        expect.objectContaining({ checkoutId, teamId: 'team-1' }),
      ]);
      await screen.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { ending: false, spare: 'teams.billing.spareSeats(count=1)', nextBill: true },
    { ending: true, spare: 'teams.billing.spareSeatsEnding(count=1)', nextBill: false },
  ])('bills the people who hold a seat next, and says how long a paid seat left free costs nothing (ending: $ending)', async ({ ending, spare, nextBill }) => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 3, activeMemberCount: 2, activeGuestCount: 0,
      billingActions: { ...billingActions, cancellationScheduled: ending } }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-spare'));
    expect(screen.findByTestId('team-seats-spare')?.props.children).toBe(spare);
    expect(String(screen.findByTestId('team-seats-sub')?.props.children).includes('$48')).toBe(nextBill);
    await screen.unmount();
  });

  it('opens the Team portal on the selected Home and carries its refusal without opening a link', async () => {
    const serverId = await home({ viewRoster: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ billingActions }) });
    const url = 'https://billing.example/team';
    harness.answer(serverId, `POST ${PORTAL_PATH}`, { body: { url } });
    const open = vi.fn();
    vi.stubGlobal('open', open);
    try {
      const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
      await vi.waitFor(() => expect(ids(screen)).toContain('team-billing-portal'));
      expect(harness.requestsFor(PORTAL_PATH)).toHaveLength(0);
      await screen.pressByTestIdAsync('team-billing-portal');
      await vi.waitFor(() => expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer'));

      harness.answer(serverId, `POST ${PORTAL_PATH}`, { status: 403, body: { error: 'team_forbidden' } });
      await screen.pressByTestIdAsync('team-billing-portal');
      await vi.waitFor(() => expect(JSON.stringify(screen.tree.toJSON())).toContain('teams.errors.forbidden'));

      harness.answer(serverId, `POST ${PORTAL_PATH}`, { status: 404, body: { error: 'customer_not_found' } });
      await screen.pressByTestIdAsync('team-billing-portal');
      await vi.waitFor(() => expect(JSON.stringify(screen.tree.toJSON())).toContain('teams.billing.portalAccountMissing'));
      expect(open).toHaveBeenCalledTimes(1);
      await screen.unmount();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('confirms cancellation before dispatch and keeps paid benefits when renewal is turned off', async () => {
    const serverId = await home({ viewRoster: true, manageOwners: true });
    const periodEndsAt = '2027-01-24T12:00:00.000Z';
    const endsOn = `planSurface.planEndsLine(date=${formatPlanDate(Date.parse(periodEndsAt))})`;
    harness.answer(serverId, SEATS_PATH, { body: seats({ billingActions: { ...billingActions, periodEndsAt } }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-billing-cancel'));
    await screen.pressByTestIdAsync('team-billing-cancel');
    expect(Modal.confirm).toHaveBeenCalledTimes(1);
    expect(vi.mocked(Modal.confirm).mock.calls[0]?.[1]).toContain(endsOn);
    expect(harness.requestsFor(CANCEL_PATH)).toHaveLength(0);

    vi.mocked(Modal.confirm).mockResolvedValue(true);
    harness.answer(serverId, CANCEL_PATH, { select: () => {
      harness.answer(serverId, SEATS_PATH, {
        body: seats({ billingActions: { ...billingActions, cancellationPending: true } }),
      });
      return { body: { status: 'pending' } };
    } });
    await screen.pressByTestIdAsync('team-billing-cancel');
    await vi.waitFor(() => expect(JSON.stringify(screen.tree.toJSON())).toContain('teams.billing.cancellationPending'));

    harness.answer(serverId, CANCEL_PATH, { select: () => {
      harness.answer(serverId, SEATS_PATH, {
        body: seats({ billingActions: { ...billingActions, cancellationAvailable: false, cancellationScheduled: true, periodEndsAt } }),
      });
      return { body: { status: 'scheduled' } };
    } });
    await screen.pressByTestIdAsync('team-billing-cancel');
    await vi.waitFor(() => expect(ids(screen)).not.toContain('team-billing-cancel'));
    expect(JSON.stringify(screen.tree.toJSON())).toContain('teams.billing.cancellationScheduled');
    expect(JSON.stringify(screen.tree.toJSON())).toContain(endsOn);
    expect(ids(screen)).toContain('team-seats-guests');
    expect(screen.findByTestId('team-seats-sub')?.props.children).not.toContain('$144');
    expect(ids(screen)).toContain('team-billing-portal');
    expect(harness.requestsFor(CANCEL_PATH).map((request) => request.input)).toEqual([
      { v: 1, teamId: 'team-1' },
      { v: 1, teamId: 'team-1' },
    ]);
    await screen.unmount();
  });

  it('carries the Home refusal to a viewer it does not answer, with no seats invented', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true });
    harness.answer(serverId, SEATS_PATH, { status: 403, body: { error: 'team_forbidden' } });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-unavailable'));
    expect(ids(screen)).not.toContain('team-seats-blocks');
    expect(ids(screen)).not.toContain('team-billing-portal');
    expect(ids(screen)).not.toContain('team-billing-cancel');
    await screen.unmount();
  });

  it('does not open a billing read from a direct Seats link on a Home without paid plans', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true }, false);
    harness.answer(serverId, SEATS_PATH, { status: 404, body: { error: 'team_not_found' } });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-unavailable'));
    expect(harness.requestsFor(SEATS_PATH)).toHaveLength(0);
    expect(ids(screen)).not.toContain('team-seats-checkout');
    await screen.unmount();
  });

  it('opens the existing paid Team subscription when its Home stops selling seats', async () => {
    const capabilities = teamCapabilitiesFixture({ viewRoster: true, manageMembers: true, manageOwners: true });
    const serverId = await home(capabilities, false);
    harness.answer(serverId, '/v1/teams/get', { body: { ...teamSummaryFixture({ capabilities }), hasPaidSeats: true } });
    harness.answer(serverId, SEATS_PATH, { body: seats({ monthlyPrice: null, checkoutAvailable: false, billingActions }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    try {
      await vi.waitFor(() => expect(ids(screen).some(id => id === 'team-billing-portal' || id === 'team-seats-unavailable')).toBe(true));
      expect(ids(screen)).toContain('team-billing-portal');
      expect(ids(screen)).toContain('team-billing-cancel');
      expect(ids(screen)).not.toContain('team-seats-checkout');
      expect(harness.requestsFor(SEATS_PATH)).toHaveLength(1);
    } finally {
      await screen.unmount();
    }
  });

  it('lets the billing owner add new seats without being asked, and says what that charges', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ pendingRequests: [] }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    const shown = () => screen.findByTestId('team-seats-auto-approve-switch')?.props.value;
    await vi.waitFor(() => expect(shown()).toBe(false));
    expect(screen.getTextContent()).toContain('teams.billing.autoApproveBody');

    // A refusal says why and leaves the switch where the Home has it.
    harness.answer(serverId, POLICY_PATH, { status: 403, body: { error: 'team_forbidden' } });
    await act(async () => { screen.findByTestId('team-seats-auto-approve-switch')?.props.onValueChange(true); });
    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-auto-approve-error'));
    expect(shown()).toBe(false);

    harness.answer(serverId, POLICY_PATH, { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture({ viewRoster: true, manageMembers: true, manageOwners: true }) }) });
    harness.answer(serverId, SEATS_PATH, { body: seats({ pendingRequests: [], autoApproveSeats: true }) });
    await act(async () => { screen.findByTestId('team-seats-auto-approve-switch')?.props.onValueChange(true); });
    await vi.waitFor(() => expect(shown()).toBe(true));
    expect(ids(screen)).not.toContain('team-seats-auto-approve-error');
    expect(harness.requestsFor(POLICY_PATH).at(-1)?.input).toEqual({ v: 1, teamId: 'team-1', autoApproveSeats: true });
    await vi.waitFor(() => expect(harness.requestsFor(SEATS_PATH).length).toBeGreaterThan(1));
    await screen.unmount();
  });

  it('shows new seats as off when another owner turned them off again before the page read the Team', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ pendingRequests: [] }) });
    harness.answer(serverId, POLICY_PATH, { body: teamSummaryFixture({ capabilities: teamCapabilitiesFixture({ viewRoster: true, manageMembers: true, manageOwners: true }) }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    const shown = () => screen.findByTestId('team-seats-auto-approve-switch')?.props.value;
    await vi.waitFor(() => expect(shown()).toBe(false));
    await act(async () => { screen.findByTestId('team-seats-auto-approve-switch')?.props.onValueChange(true); });
    await vi.waitFor(() => expect(harness.requestsFor(SEATS_PATH).length).toBeGreaterThan(1));
    await vi.waitFor(() => expect(shown()).toBe(false));
    await screen.unmount();
  });

  it('says beside the billing portal that the last payment failed', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats({ billingActions: { ...billingActions, paymentOverdue: true } }) });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-billing-portal'));
    expect(screen.getTextContent()).toContain('teams.billing.paymentOverdueBody');
    await screen.unmount();
  });

  it('keeps the last bill beside one stale notice when a refresh fails, and converges on retry', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats() });
    const screen = await renderScreen(<TeamSeatsScreen serverId={serverId} teamId="team-1" />);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-review:seat-1'));
    expect(ids(screen)).not.toContain('team-stale');

    // A matching Team change refreshes Seats; that read fails while the Team itself still answers.
    harness.answer(serverId, SEATS_PATH, { status: 503, body: { error: 'service_unavailable' } });
    const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
    const { TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } = await import('@happier-dev/protocol/changes');
    await act(async () => publishHomeAccountChange(serverId, [TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1]));
    await vi.waitFor(() => expect(harness.requestsFor(SEATS_PATH)).toHaveLength(2));
    await vi.waitFor(() => expect(ids(screen)).toContain('team-stale'));
    // The last-known bill stays, said once to be out of date, with one retry.
    expect(screen.findByTestId('team-seats-sub')?.props.children).toContain('$144');

    harness.answer(serverId, SEATS_PATH, { body: seats({ paidSeats: 7, activeMemberCount: 8 }) });
    await screen.pressByTestIdAsync('team-stale-retry');
    await vi.waitFor(() => expect(ids(screen)).not.toContain('team-stale'));
    expect(screen.findByTestId('team-seats-sub')?.props.children).toContain('$168');
    await screen.unmount();
  });
});

describe('Team seat review sheet', () => {
  it('updates the open review after a lost billing reply and clears it when the Home settles the seat', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    const fullPlan = seats({ freeSeats: 0, paidSeats: 3, activeMemberCount: 3, activeGuestCount: 0 });
    harness.answer(serverId, SEATS_PATH, { body: fullPlan });
    harness.answer(serverId, DECIDE_PATH, { status: 502, body: { error: 'provider_unavailable' } });
    const onClose = vi.fn();
    const setChrome = vi.fn();
    const { TeamSection } = await import('../TeamSection');
    const { publishHomeAccountChange } = await import('@/sync/runtime/orchestration/homeAccountChange');
    const { TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 } = await import('@happier-dev/protocol/changes');
    const screen = await renderScreen(
      <>
        <TeamSeatsScreen serverId={serverId} teamId="team-1" />
        <TeamSection serverId={serverId} teamId="team-1" title="Seats">
          {(context) => (
            <TeamSeatReviewSheet
              context={context}
              subject={{ kind: 'request', requestId: 'seat-1', requestedRole: 'member', name: 'Jun', accountId: 'account-jun', avatarUrl: null, askedAt: '2026-12-05T09:00:00.000Z', status: 'pending_approval' }}
              seats={fullPlan}
              onClose={onClose}
              setChrome={setChrome}
            />
          )}
        </TeamSection>
      </>,
    );
    await vi.waitFor(() => expect(ids(screen)).toContain('team-seats-review:seat-1'));
    const chrome = () => setChrome.mock.calls.at(-1)?.[0] as { footer: React.ReactElement; subtitle?: string };
    const footer = await renderScreen(chrome().footer);
    harness.answer(serverId, SEATS_PATH, { body: {
      ...fullPlan,
      pendingRequests: fullPlan.pendingRequests.map((item) => ({ ...item, status: 'pending_confirmation' })),
    } });
    await footer.pressByTestIdAsync('team-seat-review-confirm');
    await vi.waitFor(() => expect(chrome().subtitle).toBe('teams.billing.requestAdding'));
    const retryFooter = await renderScreen(chrome().footer);
    expect(retryFooter.getTextContent()).toContain('common.retry');
    expect(onClose).not.toHaveBeenCalled();

    harness.answer(serverId, SEATS_PATH, { body: {
      ...fullPlan, paidSeats: 4, activeMemberCount: 4, pendingRequests: [],
    } });
    await act(async () => publishHomeAccountChange(serverId, [TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1]));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(ids(screen)).not.toContain('team-seats-review:seat-1');
    expect(screen.findByTestId('team-seats-sub')?.props.children).toContain('$96');
    expect(harness.requestsFor(DECIDE_PATH)).toHaveLength(1);
    expect(harness.requestsFor(SEATS_PATH)).toHaveLength(3);
    await retryFooter.unmount();
    await footer.unmount();
    await screen.unmount();
  });

  it.each([
    { button: 'confirm', decision: 'approve', status: 'confirmed' },
    { button: 'decline', decision: 'reject', status: 'cancelled' },
  ] as const)('can $decision a reloaded pending confirmation, which says what trying again charges', async ({ button, decision, status }) => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, DECIDE_PATH, { body: { requestId: 'seat-1', status } });
    const setChrome = vi.fn();
    const { TeamSection } = await import('../TeamSection');
    const screen = await renderScreen(
      <TeamSection serverId={serverId} teamId="team-1" title="Seats">
        {(context) => (
          <TeamSeatReviewSheet
            context={context}
            subject={{ kind: 'request', requestId: 'seat-1', requestedRole: 'member', name: 'Jun', accountId: 'account-jun', avatarUrl: null, askedAt: '2026-12-05T09:00:00.000Z', status: 'pending_confirmation' }}
            seats={seats({ nextSeatDueNowMinor: 1200, billingActions: { ...billingActions, cancellationScheduled: true } })}
            onClose={vi.fn()}
            setChrome={setChrome}
          />
        )}
      </TeamSection>,
    );
    const footer = await vi.waitFor(() => {
      const current = setChrome.mock.calls.at(-1)?.[0] as { footer?: React.ReactElement } | undefined;
      expect(current?.footer).toBeTruthy();
      return current!.footer!;
    });
    expect(screen.getTextContent()).toContain('teams.billing.aboutAmount(amount=$12)');
    expect(ids(screen)).toContain('team-seat-review-renews');
    const footerScreen = await renderScreen(footer);
    await footerScreen.pressByTestIdAsync(`team-seat-review-${button}`);
    expect(harness.requestsFor(DECIDE_PATH).map((request) => request.input)).toEqual([
      { v: 1, teamId: 'team-1', requestId: 'seat-1', decision },
    ]);
    await footerScreen.unmount();
    await screen.unmount();
  });

  it('approves a queued seat in the sheet and says billing is adding it', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats() });
    harness.answer(serverId, DECIDE_PATH, { body: { requestId: 'seat-1', status: 'pending_confirmation' } });
    const onDecided = vi.fn();
    const setChrome = vi.fn();
    const { TeamSection } = await import('../TeamSection');
    const screen = await renderScreen(
      <TeamSection serverId={serverId} teamId="team-1" title="Seats">
        {(context) => (
          <TeamSeatReviewSheet
            context={context}
            subject={{ kind: 'request', requestId: 'seat-1', requestedRole: 'member', name: 'Jun', accountId: 'account-jun', avatarUrl: null, askedAt: '2026-12-05T09:00:00.000Z' }}
            seats={seats()}
            onDecided={onDecided}
            onClose={vi.fn()}
            setChrome={setChrome}
          />
        )}
      </TeamSection>,
    );
    // The sheet hands its footer to the modal chrome; press the chrome's primary as a person would.
    const footer = await vi.waitFor(() => {
      const chrome = setChrome.mock.calls.at(-1)?.[0] as { footer?: React.ReactElement } | undefined;
      expect(chrome?.footer).toBeTruthy();
      return chrome!.footer!;
    });
    const name = screen.findByTestId('team-seat-review-name');
    expect(name).not.toBeNull();
    const { darkTheme } = await import('@/theme');
    const nameColor = Color(String(StyleSheet.flatten(name?.props.style).color));
    expect(nameColor.contrast(Color(darkTheme.colors.background.canvas))).toBeGreaterThanOrEqual(4.5);
    const footerScreen = await renderScreen(footer);
    await act(async () => { footerScreen.findByTestId('team-seat-review-confirm')?.props.onPress(); });

    await vi.waitFor(() => expect(harness.requestsFor(DECIDE_PATH).map((request) => request.input)).toEqual([
      { v: 1, teamId: 'team-1', requestId: 'seat-1', decision: 'approve' },
    ]));
    await vi.waitFor(() => expect(onDecided).toHaveBeenCalled());
    await footerScreen.unmount();
    await screen.unmount();
  });

  it.each([
    { name: 'buys a seat for the rest of the month', team: { nextSeatDueNowMinor: 1200 }, shows: ['6 → 7', 'teams.billing.aboutAmount(amount=$12)', '$168'], hides: [] as string[], renews: false },
    { name: 'fills a paid seat for nothing now', team: { paidSeats: 3, activeMemberCount: 2, activeGuestCount: 0, nextSeatDueNowMinor: 0 }, shows: ['$0', '$72'], hides: ['→', '$96'], renews: false },
    { name: 'says that buying a seat turns renewal on again', team: { nextSeatDueNowMinor: 1200, billingActions: { ...billingActions, cancellationScheduled: true } }, shows: ['$12', '$168'], hides: [], renews: true },
    { name: 'promises no renewal for a seat Polar already added to an ending plan', team: { nextSeatDueNowMinor: 0, billingActions: { ...billingActions, cancellationScheduled: true } }, shows: ['$0'], hides: ['→', '$168'], renews: false },
    { name: 'lets an ending plan end when a paid seat is filled', team: { paidSeats: 3, activeMemberCount: 2, activeGuestCount: 0, nextSeatDueNowMinor: 0, billingActions: { ...billingActions, cancellationScheduled: true } }, shows: ['$0'], hides: ['$72', '$24'], renews: false },
  ])('$name', async ({ team, shows, hides, renews }) => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    const { TeamSection } = await import('../TeamSection');
    const screen = await renderScreen(
      <TeamSection serverId={serverId} teamId="team-1" title="Seats">
        {(context) => (
          <TeamSeatReviewSheet
            context={context}
            subject={{ kind: 'request', requestId: 'seat-1', requestedRole: 'member', name: 'Jun', accountId: 'account-jun', avatarUrl: null, askedAt: '2026-12-05T09:00:00.000Z' }}
            seats={seats(team)}
            onClose={vi.fn()}
            setChrome={vi.fn()}
          />
        )}
      </TeamSection>,
    );
    await vi.waitFor(() => expect(ids(screen)).toContain('team-seat-review-body'));
    const copy = screen.getTextContent();
    for (const text of shows) expect(copy).toContain(text);
    for (const text of hides) expect(copy).not.toContain(text);
    expect(ids(screen).includes('team-seat-review-renews')).toBe(renews);
    await screen.unmount();
  });

  it.each([
    { status: 409, error: 'team_seat_request_conflict', cause: 'teams.errors.conflict' },
    { status: 402, error: 'payment_failed', cause: 'teams.billing.paymentFailed' },
  ])('keeps the sheet open on the Home’s typed refusal and says its cause, not a generic failure ($error)', async ({ status, error, cause }) => {
    const serverId = await home({ viewRoster: true, manageMembers: true, manageOwners: true });
    harness.answer(serverId, SEATS_PATH, { body: seats() });
    harness.answer(serverId, DECIDE_PATH, { status, body: { error } });
    const onDecided = vi.fn();
    const onClose = vi.fn();
    const setChrome = vi.fn();
    const { TeamSection } = await import('../TeamSection');
    const screen = await renderScreen(
      <TeamSection serverId={serverId} teamId="team-1" title="Seats">
        {(context) => (
          <TeamSeatReviewSheet
            context={context}
            subject={{ kind: 'request', requestId: 'seat-1', requestedRole: 'member', name: 'Jun', accountId: 'account-jun', avatarUrl: null, askedAt: '2026-12-05T09:00:00.000Z' }}
            seats={seats()}
            onDecided={onDecided}
            onClose={onClose}
            setChrome={setChrome}
          />
        )}
      </TeamSection>,
    );
    const footer = await vi.waitFor(() => {
      const chrome = setChrome.mock.calls.at(-1)?.[0] as { footer?: React.ReactElement } | undefined;
      expect(chrome?.footer).toBeTruthy();
      return chrome!.footer!;
    });
    const footerScreen = await renderScreen(footer);
    await act(async () => { footerScreen.findByTestId('team-seat-review-confirm')?.props.onPress(); });

    await vi.waitFor(() => expect(ids(screen)).toContain('team-seat-review-message'));
    const message = JSON.stringify(screen.findByTestId('team-seat-review-message')?.props.children);
    expect(message).toContain(cause);
    expect(message).not.toContain('teams.billing.failed');
    expect(onDecided).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await footerScreen.unmount();
    await screen.unmount();
  });
});

describe('Team › Usage', () => {
  it('refuses a direct Usage link to someone who manages nobody, without reading the plan or the roster', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: false }, true, true);
    harness.answer(serverId, USAGE_PATH, { status: 404, body: { error: 'team_not_found' } });
    const screen = await renderScreen(<TeamUsageScreen serverId={serverId} teamId="team-1" />);
    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-unavailable'));
    expect(harness.requestsFor(USAGE_PATH)).toHaveLength(0);
    expect(harness.requestsFor(ROSTER_PATH)).toHaveLength(0);
    expect(screen.getTextContent()).toContain('errors.permissionDenied');
    await screen.unmount();
  });

  it('shows a Team admin the pooled use and one row per member, with guests on their own plan', async () => {
    const serverId = await home({ viewRoster: true, manageMembers: true });
    harness.answer(serverId, USAGE_PATH, { body: {
      quota: {
        period: '2026-12', expiresAt: '2027-01-01T00:00:00.000Z',
        meters: [{ metric: 'voice_seconds', used: 600, baseLimit: 3600, granted: 0, limit: 3600, remaining: 3000 }],
      },
      members: [{ accountId: 'account-nora', meters: [{ metric: 'voice_seconds', reserved: 0, settled: 600 }] }],
    } });
    const screen = await renderScreen(<TeamUsageScreen serverId={serverId} teamId="team-1" />);

    await vi.waitFor(() => expect(ids(screen)).toContain('team-usage-privacy'));
    const text = JSON.stringify(screen.tree.toJSON());
    expect(text).toContain('teams.usage.guestNotCounted');
    expect(harness.requestsFor(USAGE_PATH).map((request) => request.input)).toEqual([{ v: 1, teamId: 'team-1' }]);
    await screen.unmount();
  });
});
