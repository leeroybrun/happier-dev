import { Platform } from 'react-native';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { AccountLimitsV1, AccountPlanResponseV1, PlanDefinitionV1 } from '@happier-dev/protocol';

import { t } from '@/text';

import {
    buildPlanLadder,
    formatMinorAmount,
    formatPlanCheckoutActionError,
    formatPlanPeriod,
    formatPlanRestoreActionError,
    formatStorageBytes,
    formatSupporterTenure,
    monthlyPrice,
    nextPlanUp,
} from './planSurfaceCopy';

const limits = (overrides: Partial<AccountLimitsV1>): AccountLimitsV1 => ({
    sessionRetentionDays: null,
    subagentRetentionDays: null,
    toolOutputRetentionDays: null,
    pinnedSessions: null,
    artifactStorageBytes: null,
    ...overrides,
});

const plan = (id: string, amountMinor: number, pins: number): PlanDefinitionV1 => ({
    id,
    name: id === 'pro' ? 'Pro' : 'Plus',
    limits: limits({ pinnedSessions: pins }),
    prices: [{ interval: 'month', amountMinor, currency: 'usd' }],
});

describe('planSurfaceCopy', () => {
    it('draws exactly the offered plans, with Free only when the server publishes base limits', () => {
        const plus = plan('plus', 699, 500);
        const pro = plan('pro', 1900, 1_000);

        const three = buildPlanLadder({ baseLimits: limits({ pinnedSessions: 50 }), plans: [plus, pro], currentPlanId: null });
        expect(three.map((column) => column.id)).toEqual(['free', 'plus', 'pro']);
        expect(three.map((column) => column.current)).toEqual([true, false, false]);
        expect(three[0]?.limits.pinnedSessions).toBe(50);

        const two = buildPlanLadder({ baseLimits: null, plans: [plus], currentPlanId: 'plus' });
        expect(two.map((column) => [column.id, column.current])).toEqual([['plus', true]]);
    });

    it('offers the next plan up from the current one and none above the top', () => {
        const ladder = buildPlanLadder({
            baseLimits: limits({}),
            plans: [plan('plus', 699, 500), plan('pro', 1900, 1_000)],
            currentPlanId: 'plus',
        });
        expect(nextPlanUp(ladder)?.id).toBe('pro');
        expect(nextPlanUp(buildPlanLadder({ baseLimits: limits({}), plans: [plan('plus', 699, 500)], currentPlanId: 'plus' }))).toBeNull();
    });

    it('formats money from minor units and storage in the app\u2019s decimal units', () => {
        expect(formatMinorAmount(299, 'usd', 'en-US')).toBe('$2.99');
        expect(formatMinorAmount(300, 'usd', 'en-US')).toBe('$3');
        expect(formatMinorAmount(0, 'usd', 'en-US')).toBe('$0');
        expect(formatStorageBytes(500_000_000, 'en-US')).toBe('500\u00A0MB');
        expect(formatStorageBytes(1_000_000_000, 'en-US')).toBe('1\u00A0GB');
        expect(formatStorageBytes(5_000_000_000, 'en-US')).toBe('5\u00A0GB');
        expect(monthlyPrice(plan('plus', 699, 500))?.amountMinor).toBe(699);
    });
});

describe('plan facts', () => {
    const hosted = (overrides: Partial<AccountLimitsV1>): AccountLimitsV1 => limits({
        sessionRetentionDays: 30,
        pinnedSessions: 50,
        artifactStorageBytes: 500_000_000,
        ...overrides,
    });
    const priced = (id: string, name: string, amountMinor: number, overrides: Partial<AccountLimitsV1>): PlanDefinitionV1 => ({
        id,
        name,
        limits: hosted(overrides),
        prices: [{ interval: 'month', amountMinor, currency: 'usd' }],
    });

    it('prints the same server facts for every plan, with self-host and own key where a plan runs nothing for you', async () => {
        const { planPrintFacts } = await import('./planSurfaceCopy');
        const ladder = buildPlanLadder({
            baseLimits: hosted({}),
            plans: [
                priced('plus', 'Plus', 699, { sessionRetentionDays: 365, artifactStorageBytes: 5_000_000_000, includedServerMonitors: 5, voiceMinutesPerMonth: 20 }),
                priced('pro', 'Pro · Always-On', 1900, { sessionRetentionDays: 365, includedManagedServers: 3, includedServerMonitors: 25, voiceMinutesPerMonth: 60 }),
            ],
            currentPlanId: 'plus',
        });
        const facts = planPrintFacts(ladder);
        expect(facts.map((fact) => fact.id)).toEqual(['history', 'files', 'pins', 'servers', 'monitors', 'voice']);
        const values = (columnId: string) => facts.map((fact) => fact.value(ladder.find((column) => column.id === columnId)!.limits));
        expect(values('free')).toEqual(['30 days', '500 MB', '50', 'self-host', 'self-host', 'own key']);
        expect(values('plus')).toEqual(['1 year', '5 GB', '50', 'self-host', '5', '20 min/mo']);
        expect(values('pro')).toEqual(['1 year', '500 MB', '50', '3', '25', '60 min/mo']);
    });

    it('says cloud computer hours may change wherever their number stands, and nothing where no plan has any', async () => {
        const { planFactsNote, planPrintFacts } = await import('./planSurfaceCopy');
        const build = (hours: number) => buildPlanLadder({ baseLimits: hosted({ cloudComputerHoursPerMonth: 0 }),
            plans: [priced('pro', 'Pro', 1900, { cloudComputerHoursPerMonth: hours })], currentPlanId: null });
        const ladder = build(30);
        const facts = planPrintFacts(ladder);
        const hours = facts.find((fact) => fact.id === 'cloudComputers')!;
        expect(ladder.map((column) => hours.value(column.limits))).toEqual(['none', '30 h/mo']);
        expect(planFactsNote(facts, ladder.map((column) => column.limits))).toContain('Preview, may change');
        const none = build(0);
        expect(planPrintFacts(none).some((fact) => fact.id === 'cloudComputers')).toBe(false);
        expect(planFactsNote(planPrintFacts(none), none.map((column) => column.limits))).toBeNull();
    });
    it('says who every Happier Cloud plan is for, so a new catalog plan cannot ship without its line', async () => {
        const { HAPPIER_CLOUD_PLANS_CONFIG_V1: config, HAPPIER_CLOUD_FREE_LIMITS_V1 } = await import('@happier-dev/protocol/plans/happierCloudPlansCatalog');
        const { planAudienceLine } = await import('./planSurfaceCopy');
        const ladder = buildPlanLadder({ baseLimits: HAPPIER_CLOUD_FREE_LIMITS_V1, plans: config.plans, currentPlanId: null });
        const lines = ladder.map(planAudienceLine);
        expect(lines.every((line) => typeof line === 'string' && line.length > 0)).toBe(true);
        expect(new Set(lines).size).toBe(lines.length);
        expect(planAudienceLine(buildPlanLadder({ baseLimits: null, plans: [plan('studio', 4900, 10)], currentPlanId: null })[0]!)).toBeNull();
    });

    it('leaves out a fact no plan on this server carries, and compares every limit the server sends', async () => {
        const { planCompareRows, planPrintFacts } = await import('./planSurfaceCopy');
        const bare = buildPlanLadder({ baseLimits: limits({ sessionRetentionDays: 60, pinnedSessions: 50 }), plans: [plan('plus', 699, 500)], currentPlanId: null });
        expect(planPrintFacts(bare).map((fact) => fact.id)).toEqual(['history', 'pins']);

        const rich = buildPlanLadder({
            baseLimits: hosted({}),
            plans: [priced('pro', 'Pro', 1900, { includedManagedServers: 3, includedServerMonitors: 25, voiceMinutesPerMonth: 60, toolOutputRetentionDays: 90 })],
            currentPlanId: null,
        });
        expect(planCompareRows(rich).map((row) => row.id)).toEqual(['history', 'subagents', 'toolOutputs', 'pins', 'files', 'servers', 'monitors', 'voice']);
    });

    it('compares the capacity each Happier Cloud plan sends: machines, agents at once, Always-On events, servers and hosted analytics', async () => {
        const { HAPPIER_CLOUD_PLANS_CATALOG_V1: catalog } = await import('@happier-dev/protocol');
        const { planCompareRows } = await import('./planSurfaceCopy');
        const ladder = buildPlanLadder({ baseLimits: catalog.free.limits, plans: catalog.config.plans, currentPlanId: null });
        const rows = planCompareRows(ladder);
        const ids = rows.map((row) => row.id);
        expect(ids).toEqual(expect.arrayContaining(['machines', 'agents', 'servers', 'alwaysOnEvents', 'analytics']));
        const column = (id: string) => rows.map((row) => [row.id, row.value(ladder.find((entry) => entry.id === id)!.limits)]);
        const pro = Object.fromEntries(column('pro'));
        const free = Object.fromEntries(column('free'));
        expect([pro.machines, pro.agents, pro.servers, pro.alwaysOnEvents]).toEqual(['50', '250', '3', '25,000/mo']);
        expect(pro.analytics).toBe(`${catalog.analytics.pro.eventsPerMonth.toLocaleString('en-US')}/mo`);
        // A plan that runs none of a hosted allowance reads self-host, never a zero.
        expect([free.machines, free.agents, free.servers, free.alwaysOnEvents, free.analytics]).toEqual(['15', '30', 'self-host', '1,000/mo', 'self-host']);

        // A server that sends none of these capacities has no rows for them.
        const bare = buildPlanLadder({ baseLimits: limits({ sessionRetentionDays: 60, pinnedSessions: 50 }), plans: [plan('plus', 699, 500)], currentPlanId: null });
        expect(planCompareRows(bare).map((row) => row.id)).not.toEqual(expect.arrayContaining(['machines']));
        expect(planCompareRows(bare).some((row) => ['machines', 'agents', 'alwaysOnEvents', 'analytics'].includes(row.id))).toBe(false);
    });

    it('compares the Growth allowances where a plan includes them, each fact naming the one limit it reads', async () => {
        const { HAPPIER_CLOUD_PLANS_CATALOG_V1: catalog } = await import('@happier-dev/protocol');
        const { planCompareRows, planFacts } = await import('./planSurfaceCopy');
        const ladder = buildPlanLadder({ baseLimits: catalog.free.limits, plans: catalog.config.plans, currentPlanId: null });
        const pro = ladder.find((entry) => entry.id === 'pro')!.limits;
        const growth = planCompareRows(ladder).filter((row) => ['crawl', 'searchConsole', 'social'].includes(row.id));
        expect(growth.map((row) => [row.id, row.limit, row.value(pro)])).toEqual([
            ['crawl', 'growthCrawlPagesPerMonth', `${pro.growthCrawlPagesPerMonth!.toLocaleString('en-US')}/mo`],
            ['searchConsole', 'growthGscSyncsPerMonth', `${pro.growthGscSyncsPerMonth!.toLocaleString('en-US')}/mo`],
            ['social', 'growthSocialJobsPerMonth', `${pro.growthSocialJobsPerMonth!.toLocaleString('en-US')}/mo`],
        ]);
        // No two facts read the same limit: an editor's row is found by its limit.
        const read = Object.values(planFacts()).map((fact) => fact.limit);
        expect(new Set(read).size).toBe(read.length);

        const bare = buildPlanLadder({ baseLimits: limits({ sessionRetentionDays: 60, pinnedSessions: 50 }), plans: [plan('plus', 699, 500)], currentPlanId: null });
        expect(planCompareRows(bare).some((row) => ['crawl', 'searchConsole', 'social'].includes(row.id))).toBe(false);
    });

    it('says what changes between two plans: only limits that differ, the printed facts first and the rest behind the disclosure', async () => {
        const { HAPPIER_CLOUD_PLANS_CATALOG_V1: catalog } = await import('@happier-dev/protocol');
        const { planChangeRows } = await import('./planSurfaceCopy');
        const ladder = buildPlanLadder({ baseLimits: catalog.free.limits, plans: catalog.config.plans, currentPlanId: 'pro' });
        const column = (id: string) => ladder.find((entry) => entry.id === id)!;
        const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

        // Pro and Plus both keep a year of history and 5 GB of files: neither is a change.
        const toPlus = planChangeRows(column('pro'), column('plus'));
        expect(ids(toPlus.atRest)).toEqual(['pins', 'cloudComputers', 'servers', 'monitors', 'voice']);
        // Plus talks one conversation at a time too once it includes voice minutes, so that row may or may not move.
        expect(ids(toPlus.more).filter((id) => id !== 'voiceSessions')).toEqual(['subagents', 'toolOutputs', 'machines', 'agents', 'alwaysOnEvents', 'automationRuns', 'analytics', 'crawl', 'searchConsole', 'social']);

        const toFree = planChangeRows(column('pro'), column('free'));
        expect(ids(toFree.atRest)).toEqual(['history', 'files', 'pins', 'cloudComputers', 'servers', 'monitors', 'voice']);

        // Where none of the printed facts moves, the changes themselves are the list; one more change is not worth a disclosure.
        const base = column('plus');
        const moreMachines = { ...base, id: 'custom', limits: { ...base.limits, registeredPersistentMachinesMax: 40, concurrentInteractiveRuns: 200 } };
        expect(planChangeRows(base, moreMachines)).toMatchObject({ atRest: [{ id: 'machines' }, { id: 'agents' }], more: [] });
        const onePlus = { ...base, id: 'custom', limits: { ...base.limits, pinnedSessions: 600, registeredPersistentMachinesMax: 40 } };
        expect(ids(planChangeRows(base, onePlus).atRest)).toEqual(['pins', 'machines']);
        expect(planChangeRows(base, onePlus).more).toEqual([]);

        // The same limits change nothing.
        expect(planChangeRows(base, base)).toEqual({ atRest: [], more: [] });
    });
});

describe('a Home that offers no hosted Voice', () => {
    const plus = { ...plan('plus', 699, 500), limits: limits({ voiceMinutesPerMonth: 20, voiceConcurrentSessions: 1, includedServerMonitors: 5 }) };
    const read: AccountPlanResponseV1 = {
        plan: { id: 'plus', name: 'Plus', via: 'account', source: 'polar', endsAt: null, renews: true, graceEndsAt: null, overdue: false },
        limits: plus.limits,
        usage: { pinnedSessions: 1, artifactStorageBytes: 0 },
        supporter: { active: false, since: null, number: null, recurringSince: null },
        supporterRing: false,
        quota: {
            period: '2026-12', expiresAt: '2027-01-01T00:00:00.000Z',
            meters: [
                { metric: 'voice_seconds', used: 0, baseLimit: 1_200, granted: 0, limit: 1_200, remaining: 1_200 },
                { metric: 'hosted_ingress_events', used: 3, baseLimit: 5_000, granted: 0, limit: 5_000, remaining: 4_997 },
            ],
        },
        offers: { baseLimits: limits({}), graceDays: 90, plans: [plus], teams: null, supporter: null, portalUrl: null },
    };
    const facts = async (plan: AccountPlanResponseV1) => {
        const { planCompareRows, planPrintFacts } = await import('./planSurfaceCopy');
        const ladder = buildPlanLadder({ baseLimits: plan.offers!.baseLimits, plans: plan.offers!.plans, currentPlanId: 'plus' });
        return [...planPrintFacts(ladder), ...planCompareRows(ladder)].map((fact) => fact.id);
    };

    it('names no voice minutes in the plans or the month, and keeps every other limit', async () => {
        const { withoutHostedVoiceAllowance } = await import('@happier-dev/protocol/plans/accountPlanV1');
        const { buildPlanQuotaGroups } = await import('./planQuotaRows');
        const rows = (plan: AccountPlanResponseV1) => buildPlanQuotaGroups(plan, 'en').flatMap((group) => group.rows.map((row) => row.id));

        expect(await facts(read)).toEqual(expect.arrayContaining(['voice', 'voiceSessions', 'monitors']));
        expect(rows(read)).toContain('voice_seconds');

        const bare = withoutHostedVoiceAllowance(read);
        const ids = await facts(bare);
        expect(ids).toContain('monitors');
        expect(ids.filter((id) => id.startsWith('voice'))).toEqual([]);
        expect(rows(bare)).toContain('hosted_ingress_events');
        expect(rows(bare)).not.toContain('voice_seconds');
    });
});

describe('Restore purchases outcome', () => {
    it('says the store could not restore when billing.restore refuses as unavailable, and a check failure otherwise', () => {
        expect(formatPlanRestoreActionError('billing_restore_unavailable')).toBe(t('planSurface.restoreUnavailable'));
        expect(formatPlanRestoreActionError('plans_unavailable')).toBe(t('planSurface.checkFailed'));
        expect(formatPlanRestoreActionError(undefined)).toBe(t('planSurface.checkFailed'));
        expect(t('planSurface.restoreUnavailable')).not.toBe(t('planSurface.checkFailed'));
    });
});

describe('Beta full plans (U3)', () => {
    it('carries a full plan into its ladder column and says a refused checkout is full', () => {
        const ladder = buildPlanLadder({
            baseLimits: null,
            plans: [{ ...plan('plus', 699, 500), full: true }, plan('pro', 1900, 1_000)],
            currentPlanId: null,
        });
        expect(ladder.map((column) => [column.id, column.full])).toEqual([['plus', true], ['pro', false]]);
        expect(formatPlanCheckoutActionError('plan_capacity_reached')).toBe(t('planSurface.planFullRefusal'));
        expect(formatPlanCheckoutActionError('payment_failed')).toBe(t('planSurface.paymentFailed'));
        expect(formatPlanCheckoutActionError('plan_change_unconfirmed')).toBe(t('planSurface.planChangeUnconfirmed'));
        expect(t('planSurface.planFullRefusal')).not.toBe(formatPlanCheckoutActionError('checkout_open_failed'));
    });
});

describe('yearly plans', () => {
    const platformOS = Platform.OS;
    beforeEach(() => { Platform.OS = 'web'; });
    afterEach(() => { Platform.OS = platformOS; });

    const month = { interval: 'month', amountMinor: 699, currency: 'usd' } as const;
    const year = { interval: 'year', amountMinor: 6900, currency: 'usd' } as const;
    const endsAt = Date.UTC(2027, 11, 12, 12);
    const member = { id: 'plus', name: 'Plus', via: 'account', source: 'polar', endsAt, renews: true, graceEndsAt: null, overdue: false } as const;

    it('carries a yearly price into the ladder on the web only', () => {
        const plans = [{ ...plan('plus', 699, 500), prices: [month, year] }];
        const ladder = () => buildPlanLadder({ baseLimits: null, plans, currentPlanId: null });
        expect(ladder()[0]).toMatchObject({ price: month, yearlyPrice: year });
        for (const os of ['ios', 'android'] as const) {
            Platform.OS = os;
            expect(ladder()[0]?.yearlyPrice ?? null).toBeNull();
        }
    });

    it('states the price the person really pays at the next date, and none it does not know', () => {
        expect(formatPlanPeriod(member, [month, year])).toContain('$6.99');
        const yearly = formatPlanPeriod({ ...member, interval: 'year' }, [month, year])!;
        expect(yearly).toContain('$69 a year');
        expect(yearly).not.toContain('$6.99');
        const ending = formatPlanPeriod({ ...member, interval: 'year', nextInterval: 'month' }, [month, year])!;
        expect(ending).toContain('$6.99 a month');
        expect(ending).not.toContain('$69 ');
        // Yearly was withdrawn from sale: its subscriber keeps it, and the page has no price to print for it.
        const withdrawn = formatPlanPeriod({ ...member, interval: 'year' }, [month])!;
        expect(withdrawn).toContain('2027');
        expect(withdrawn).not.toContain('$');
    });

    it('states the renewal date of a Team seat without the price of a personal plan', () => {
        const seat = formatPlanPeriod({ ...member, via: 'team', source: 'team' }, [month, year])!;
        expect(seat).toBe(formatPlanPeriod(member, []));
        expect(seat).not.toContain('$');
    });
});

it('counts a supporter\'s months only once there is one', () => {
    const since = Date.UTC(2026, 11, 26);
    const supporter = { active: true, since, number: 2, recurringSince: since };

    expect(formatSupporterTenure(supporter, since + 60_000)).toBe('Supporting since December 2026');
    expect(formatSupporterTenure(supporter, Date.UTC(2027, 0, 27))).toBe('Supporting for 1 month · since December 2026');
});
