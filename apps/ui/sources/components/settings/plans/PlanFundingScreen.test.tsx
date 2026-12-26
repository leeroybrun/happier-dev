import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import * as React from 'react';
import { Platform } from 'react-native';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublicProviderOfferV1 } from '@happier-dev/protocol/plans/providerOffersV1';

import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import { activateStorageAccountScope } from '@/dev/testkit/runtime/storageRuntime';
import { resetProviderOffersResourceForTests, useProviderOffers } from '@/hooks/server/useProviderOffers';
import { invalidateAccountPlan, resetAccountPlanResourceForTests } from '@/sync/domains/plans/accountPlanResource';
import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { HAPPIER_CLOUD_SERVER_URL } from '@/sync/domains/server/serverProfiles';
import { upsertAndActivateServer } from '@/sync/domains/server/serverRuntime';
import { resetRuntimeFetch, setRuntimeFetch } from '@/sync/http/client';

import { PlanFundingScreen } from './PlanFundingScreen';

/** The words of one row under "What Happier charges for"; a missing row fails the test. */
function chargeText(screen: Awaited<ReturnType<typeof renderScreen>>, id: string): string {
  const row = screen.findByTestId(`plan-funding-charge-${id}`);
  if (!row) throw new Error(`No charge row ${id}`);
  return row.findAll((node) => String(node.type) === 'Text')
    .flatMap((node) => [node.props.children].flat(Infinity))
    .filter((value) => typeof value === 'string').join(' ');
}

const offer = (
  pluginId: string,
  descriptorId: string,
  kind: PublicProviderOfferV1['kind'],
  userBenefit?: string,
): PublicProviderOfferV1 => ({
  pluginId,
  descriptorId,
  kind,
  url: `https://example.test/${descriptorId}`,
  ...(userBenefit ? { userBenefit } : {}),
  validUntil: '2027-11-30T00:00:00.000Z',
});

// The read crosses the real request path (stored credentials, endpoint resolution): let it settle.
const flush = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn += 1)
      await new Promise((resolve) => setTimeout(resolve, 5));
  });
const serviceRows = (
  screen: Awaited<ReturnType<typeof renderScreen>>,
  group: string,
) => {
  const section = screen.findHostByTestId(group);
  if (!section) return [];
  return [
    ...new Set(
      section
        .findAll(
          (node) =>
            typeof node.props.testID === 'string' &&
            node.props.testID.startsWith('plan-funding-service-'),
        )
        .map((node) => node.props.testID as string),
    ),
  ];
};

describe('PlanFundingScreen', () => {
  let offers: () => Response | Promise<Response>;
  let plan: () => Response;
  let offerReads = 0;
  let planReads = 0;
  let dispose: (() => void) | null = null;
  const platformOS = Platform.OS;

  beforeEach(async () => {
    Platform.OS = 'web';
    resetProviderOffersResourceForTests();
    resetAccountPlanResourceForTests();
    offerReads = 0;
    planReads = 0;
    plan = () => Response.json({});
    const server = await upsertAndActivateServer({
      serverUrl: HAPPIER_CLOUD_SERVER_URL,
    });
    const binding = await activateStorageAccountScope({
      serverId: server.id,
      accountId: 'funding-account',
    });
    dispose = () => binding.dispose();
    setRuntimeFetch(async (input) => {
      if (String(input).includes('/v1/provider-offers')) {
        offerReads += 1;
        return offers();
      }
      if (String(input).includes('/v1/account/plan')) {
        planReads += 1;
        return plan();
      }
      return new Response('{}', { status: 200 });
    });
  });

  afterEach(async () => {
    Platform.OS = platformOS;
    await act(async () => {
      dispose?.();
    });
    dispose = null;
    resetRuntimeFetch();
    await standardCleanup();
  });

  it('only reads plan and offer data while the retained Funding destination is presented', async () => {
    offers = () => Response.json({ offers: [] });
    const destination = (presented: boolean) => (
      <PluginSurfaceFocusEligibilityProvider active={false} presentationActive={presented}>
        <PlanFundingScreen />
      </PluginSurfaceFocusEligibilityProvider>
    );

    const screen = await renderScreen(destination(false));
    await flush();
    expect.soft({ planReads, offerReads }, 'hidden first mount').toEqual({
      planReads: 0,
      offerReads: 0,
    });

    await screen.update(destination(true));
    await flush();
    expect({ planReads, offerReads }).toEqual({ planReads: 1, offerReads: 1 });

    await screen.update(destination(false));
    await act(async () => invalidateAccountPlan());
    await flush();
    expect({ planReads, offerReads }, 'after a hidden plan update').toEqual({
      planReads: 1,
      offerReads: 1,
    });
  });

  it('lists the services with a referral link apart from the offers that only help the person', async () => {
    offers = () =>
      Response.json({
        offers: [
          offer(
            'happier.machine.railway',
            'railway',
            'referral_credit',
            'Get $20',
          ),
          offer('happier.seo.dataforseo', 'dataforseo', 'affiliate'),
          offer(
            'happier.machine.docker',
            'docker',
            'promo',
            'Get $250 of Docker sandbox credit',
          ),
        ],
      });
    const screen = await renderScreen(<PlanFundingScreen />);
    await flush();

    expect(offerReads).toBe(1);
    expect(serviceRows(screen, 'plan-funding-services')).toEqual([
      'plan-funding-service-happier.machine.railway/railway',
      'plan-funding-service-happier.seo.dataforseo/dataforseo',
    ]);
    expect(serviceRows(screen, 'plan-funding-offers')).toEqual([
      'plan-funding-service-happier.machine.docker/docker',
    ]);
    // The charges come from the public catalog on the web, one row per way Happier earns.
    expect(
      screen.findAllHostsByTestId('plan-funding-charge-plans'),
    ).not.toHaveLength(0);
    expect(
      screen.findAllHostsByTestId('plan-funding-charge-supporters'),
    ).not.toHaveLength(0);
  });

  it('says when no service has a referral link, and shows no offers section', async () => {
    offers = () => Response.json({ offers: [] });
    const screen = await renderScreen(<PlanFundingScreen />);
    await flush();

    expect(
      screen.findAllHostsByTestId('plan-funding-services-empty'),
    ).not.toHaveLength(0);
    expect(screen.findAllHostsByTestId('plan-funding-offers')).toHaveLength(0);
  });

  it('shares a settled offer read across mounted consumers and keeps unchanged refreshes quiet', async () => {
    const railway = offer('happier.machine.railway', 'railway', 'referral_credit');
    offers = () => Response.json({ offers: [railway] });
    let renders = 0;
    const first = await renderHook(() => {
      renders += 1;
      return useProviderOffers(true);
    });
    await vi.waitFor(() => expect(first.getCurrent().offers).toEqual([railway]));
    const second = await renderHook(() => useProviderOffers(true));
    await flush();
    expect(second.getCurrent().offers).toEqual([railway]);
    expect(offerReads).toBe(1);
    const settledRenders = renders;

    await act(async () => first.getCurrent().retry());
    await flush();
    expect(offerReads).toBe(2);
    expect(renders).toBe(settledRenders);

    const changed = { ...railway, userBenefit: 'New benefit' };
    offers = () => Response.json({ offers: [changed] });
    await first.unmount();
    await second.unmount();
    const reopened = await renderHook(() => useProviderOffers(true));
    await vi.waitFor(() => expect(reopened.getCurrent().offers).toEqual([changed]));
    expect(offerReads).toBe(3);

    const restoredOffers = createDeferred<Response>();
    offers = () => restoredOffers.promise;
    try {
      await act(async () => retireActiveServerAccountScopeLifetime());
      await vi.waitFor(() => expect(offerReads).toBe(4));
      expect(reopened.getCurrent()).toMatchObject({ status: 'loading', offers: [] });
    } finally {
      await act(async () => restoredOffers.resolve(Response.json({ offers: [] })));
    }
    await vi.waitFor(() => expect(reopened.getCurrent()).toMatchObject({ status: 'ready', offers: [] }));
  });

  it('does not advertise Team or Supporter prices absent from a live Home projection', async () => {
    offers = () => Response.json({ offers: [] });
    plan = () => Response.json({
      plan: null,
      limits: { sessionRetentionDays: 60, subagentRetentionDays: 7, toolOutputRetentionDays: null,
        pinnedSessions: 50, artifactStorageBytes: null },
      usage: { pinnedSessions: 0, artifactStorageBytes: null },
      supporter: { active: false, since: null, number: null, recurringSince: null },
      supporterRing: false,
      offers: { baseLimits: null, graceDays: 0, plans: [], teams: null, supporter: null, portalUrl: null },
    });
    const screen = await renderScreen(<PlanFundingScreen />);
    await flush();

    for (const id of ['seats', 'supporters']) {
      expect(chargeText(screen, id)).not.toContain('$');
    }
  });

  it.each(['ios', 'android'] as const)('names what Happier charges for without plan, seat or Supporter prices on %s', async (os) => {
    offers = () => Response.json({ offers: [] });
    const usd = (amountMinor: number) => ({ interval: 'month', amountMinor, currency: 'usd' });
    plan = () => Response.json({
      plan: null,
      limits: { sessionRetentionDays: 60, subagentRetentionDays: 7, toolOutputRetentionDays: null,
        pinnedSessions: 50, artifactStorageBytes: null },
      usage: { pinnedSessions: 0, artifactStorageBytes: null },
      supporter: { active: false, since: null, number: null, recurringSince: null },
      supporterRing: false,
      offers: {
        baseLimits: null, graceDays: 0, supporter: { suggestedMonthlyMinor: 500, minimumMinor: 300, currency: 'usd', presets: { monthly: [300, 500], once: [1000] } }, portalUrl: null,
        plans: [{ id: 'plus', name: 'Plus', limits: { sessionRetentionDays: 365, subagentRetentionDays: 30,
          toolOutputRetentionDays: null, pinnedSessions: 500, artifactStorageBytes: null }, prices: [usd(699)] }],
        teams: { freeSeats: 3, seatPrices: [usd(800)] },
      },
    });
    const web = await renderScreen(<PlanFundingScreen />);
    await flush();
    expect(chargeText(web, 'plans')).toContain('$6.99');
    expect(chargeText(web, 'seats')).toContain('$8');
    expect(chargeText(web, 'supporters')).toContain('$3');
    await web.unmount();

    Platform.OS = os;
    resetAccountPlanResourceForTests();
    const native = await renderScreen(<PlanFundingScreen />);
    await flush();
    for (const id of ['plans', 'seats', 'supporters']) {
      expect(chargeText(native, id)).not.toContain('$');
    }
  });

  it('says the list failed and reads again on Retry', async () => {
    offers = () => new Response('down', { status: 503 });
    const screen = await renderScreen(<PlanFundingScreen />);
    await flush();

    expect(
      screen.findAllHostsByTestId('plan-funding-services-error'),
    ).not.toHaveLength(0);
    offers = () =>
      Response.json({
        offers: [
          offer('happier.machine.railway', 'railway', 'referral_credit'),
        ],
      });
    const retry = screen
      .findByTestId('plan-funding-services-error')!
      .findAll(
        (node) =>
          node.props.title !== undefined &&
          typeof node.props.onPress === 'function',
      )[0]!;
    await act(async () => {
      retry.props.onPress();
    });
    await flush();

    expect(offerReads).toBe(2);
    expect(serviceRows(screen, 'plan-funding-services')).toEqual([
      'plan-funding-service-happier.machine.railway/railway',
    ]);
  });
});
