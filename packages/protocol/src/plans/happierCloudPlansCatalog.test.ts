import { describe, expect, it } from 'vitest';

import { PlansConfigV1Schema } from './accountPlanV1.js';
import {
  HAPPIER_CLOUD_PAID_TEAM_GUESTS_PER_SEAT,
  HAPPIER_CLOUD_FREE_LIMITS_V1,
  HAPPIER_CLOUD_PLANS_CATALOG_V1,
  HAPPIER_CLOUD_PLANS_CONFIG_V1,
} from './happierCloudPlansCatalog.js';

describe('HAPPIER_CLOUD_PLANS_CATALOG_V1', () => {
  it('includes Growth in Pro and the inherited Team tier', () => {
    const { plans, teams } = HAPPIER_CLOUD_PLANS_CONFIG_V1;
    for (const tier of [HAPPIER_CLOUD_FREE_LIMITS_V1, ...plans.filter(({ id }) => id !== 'pro').map(({ limits }) => limits)]) {
      expect(tier).toMatchObject({
        growthCrawlPagesPerMonth: 0,
        growthGscSyncsPerMonth: 0,
        growthSocialJobsPerMonth: 0,
      });
    }
    expect(plans.find(({ id }) => id === teams?.limitsFromPlanId)?.limits).toMatchObject({
      growthCrawlPagesPerMonth: 5_000,
      growthGscSyncsPerMonth: 31,
      growthSocialJobsPerMonth: 62,
    });
  });

  it('validates against PlansConfigV1Schema and keeps monthly-only public offers', () => {
    const parsed = PlansConfigV1Schema.parse(HAPPIER_CLOUD_PLANS_CONFIG_V1);
    expect(parsed.plans.map((plan) => [plan.id, plan.prices.map((p) => [p.interval, p.amountMinor])])).toEqual([
      ['plus', [['month', 699]]],
      ['pro', [['month', 1900]]],
    ]);
    expect(parsed.teams).toEqual({
      freeSeats: 3,
      limitsFromPlanId: 'pro',
      hostedAnalyticsEventsPerMonthPooled: 500_000,
      seatPrices: [{ interval: 'month', amountMinor: 2400, currency: 'usd' }],
    });
    expect(parsed.supporter?.minimumMinor).toBe(300);
  });

  it('locks canonical Free, Pro, Team pooled limits, Voice rate, and add-ons', () => {
    expect(HAPPIER_CLOUD_FREE_LIMITS_V1).toMatchObject({
      sessionRetentionDays: 60,
      pinnedSessions: 50,
      subagentRetentionDays: 7,
      registeredPersistentMachinesMax: 15,
      concurrentInteractiveRuns: 30,
      hostedIngressEventsPerMonth: 1_000,
      includedManagedServers: 0,
      hostedAnalyticsEventsPerMonth: 0,
      hostedHomesMax: 0,
    });

    expect(HAPPIER_CLOUD_PLANS_CONFIG_V1.plans.find((plan) => plan.id === 'plus')?.limits).toMatchObject({
      includedManagedServers: 0,
      includedServerMonitors: 5,
      voiceMinutesPerMonth: 20,
      voiceConcurrentSessions: 1,
    });
    expect(HAPPIER_CLOUD_PLANS_CATALOG_V1.alwaysOnPlanId).toBe('pro');
    const pro = HAPPIER_CLOUD_PLANS_CONFIG_V1.plans.find((plan) => plan.id === HAPPIER_CLOUD_PLANS_CATALOG_V1.alwaysOnPlanId);
    expect(pro?.limits).toMatchObject({
      sessionRetentionDays: 365,
      registeredPersistentMachinesMax: 50,
      concurrentInteractiveRuns: 250,
      hostedIngressEventsPerMonth: 25_000,
      includedManagedServers: 3,
      includedServerMonitors: 25,
      voiceMinutesPerMonth: 60,
      hostedAnalyticsEventsPerMonth: 250_000,
      hostedHomesMax: 0,
    });

    expect(HAPPIER_CLOUD_PLANS_CATALOG_V1.team).toEqual({
      freeMaxMembers: 3,
      freeMaxWorkspacesPerOwner: 1,
      seatPriceMinor: 2400,
      billableRoles: ['owner', 'admin', 'member'],
      freeRoles: ['guest'],
      maxFreeGuestsPerPaidSeat: HAPPIER_CLOUD_PAID_TEAM_GUESTS_PER_SEAT,
      registeredPersistentMachinesPerSeat: 25,
      concurrentInteractiveRunsPerSeat: 250,
      hostedIngressEventsPerSeatPerMonth: 10_000,
      includedManagedServers: 3,
      voiceMinutesPerMemberPerMonth: 60,
      cloudComputerHoursPerMemberPerMonth: 30,
      hostedAnalyticsEventsPerMonthPooled: 500_000,
      hostedAnalyticsRetentionDays: 90,
    });
    expect(HAPPIER_CLOUD_PLANS_CATALOG_V1.analytics).toEqual({
      free: { eventsPerMonth: 0, retentionDays: 0 },
      plus: { eventsPerMonth: 0, retentionDays: 0 },
      pro: { eventsPerMonth: 250_000, retentionDays: 90 },
      teamFree: { eventsPerMonth: 0, retentionDays: 0 },
      team: { eventsPerMonthPooled: 500_000, retentionDays: 90 },
    });
    expect(HAPPIER_CLOUD_PLANS_CATALOG_V1.voice.dictationRateMultiplier).toBe(0.5);
    expect(HAPPIER_CLOUD_PLANS_CATALOG_V1.addOns).toEqual({
      extraManagedServer: { amountMinor: 400, interval: 'month', currency: 'usd', unitsPerPack: 1 },
      extraServerMonitors: { amountMinor: 500, interval: 'month', currency: 'usd', unitsPerPack: 25 },
      voicePack: { minutes: 200, amountMinor: 1200, currency: 'usd' },
      backupVault: [
        { storageGb: 100, amountMinor: 500, interval: 'month', currency: 'usd' },
        { storageGb: 500, amountMinor: 1500, interval: 'month', currency: 'usd' },
      ],
      supporterPack: { minimumAmountMinor: 300, currency: 'usd' },
      companySupporterPass: { amountMinor: 10_000, interval: 'once', currency: 'usd' },
    });
  });
});
