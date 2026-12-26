// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveAlwaysOnOffer } from '@happier-dev/plugin-ui';
import { PluginError } from '@happier-dev/plugin-sdk';
import { SeoLabStartBody, SeoSpeedTab, type SeoSpeedTabProps } from './Speed.js';
import { SeoSearchSources, SeoUrlInspection } from './Crawl.js';
import { SeoSiteMoveSurface, useSeoSitePlacement } from './SiteMove.js';
import type { Site } from '../sites.js';
import { SEO_ACTION_IDS } from '../seoActionIds.js';
import { SeoKeywordLibrary } from './Keywords.js';
import { SeoReferrals, type SeoReferralColumn } from './Referrals.js';
import { SeoLearning, teamSeatLine } from './Learning.js';
import { speedLanes, labInpNote } from './speedModel.js';
import { ENGLISH_WORDS } from './words.js';
import { inspectionView } from './crawlModel.js';
import { measured, unknown } from './sources.js';
import type { SeoKeywordList } from './keywordModel.js';
import { CWV, DAY, LAB_RUN, NOW, RUM } from './growthV2Fixtures.testSupport.js';
import { mountSeo, type MountedSeo } from './mount.test-support.js';

function SiteMove(props: Omit<React.ComponentProps<typeof SeoSiteMoveSurface>, 'placement'>) {
  const placement = useSeoSitePlacement(props.site.id);
  return <SeoSiteMoveSurface {...props} placement={placement} />;
}

let mounted: MountedSeo | undefined;
afterEach(async () => {
  await mounted?.dispose();
  mounted = undefined;
});

function speedProps(
  overrides: Partial<SeoSpeedTabProps> = {},
): SeoSpeedTabProps {
  return {
    metric: 'inp',
    onMetricChange: () => undefined,
    formFactor: 'PHONE',
    onFormFactorChange: () => undefined,
    lanes: speedLanes({
      metric: 'inp',
      rum: { kind: 'ready', value: RUM },
      cwv: { kind: 'ready', value: CWV },
      running: null,
      now: NOW,
    }),
    axis: Array.from({ length: 28 }, (_, index) => NOW - (27 - index) * DAY),
    markers: [{ id: 'v1.43', at: NOW - 2 * DAY, version: 'v1.43' }],
    runs: [LAB_RUN],
    running: null,
    start: {
      page: '/pricing',
      pages: ['/pricing', '/docs'],
      formFactor: 'PHONE',
      runner: 'local',
    },
    onStartChange: () => undefined,
    onRunLab: () => undefined,
    openRunId: null,
    onOpenRun: () => undefined,
    onLaneAction: () => undefined,
    onFixWithAgent: () => undefined,
    ...overrides,
  };
}

describe('Speed tab', () => {
  it('keeps three sources apart, each with its source, and keeps the band word out of the lane at rest', async () => {
    mounted = await mountSeo(() => <SeoSpeedTab {...speedProps()} />);
    for (const lane of ['rum', 'crux', 'lab'])
      expect(mounted.byTestId(`seo-speed-lane-row-${lane}`)).not.toBeNull();
    const text = mounted.text();
    expect(text).toContain('Real users');
    expect(text).toContain('Happier Analytics');
    expect(text).toContain('Chrome users');
    expect(text).toContain('CrUX');
    expect(text).toContain('Lab runs');
    expect(text).toContain('Blocking time stands in for INP');
    expect(text).not.toContain('Needs improvement');
    expect(
      await mounted.getByRole('button', {
        name: 'Real users 258 ms, Needs improvement · p75 between 200 ms and 500 ms',
      }),
    ).toBeTruthy();
  });

  it('names each repair of a lab run in words, also one it does not know yet', async () => {
    const run = { ...LAB_RUN, diagnostics: [{ id: 'render-blocking-resources', savingsMs: 640 }, { id: 'some-later-insight', savingsMs: 90 }] };
    mounted = await mountSeo(() => <SeoSpeedTab {...speedProps({ openRunId: run.id, runs: [run] })} />);
    const detail = mounted.byTestId('seo-lab-detail')!.textContent ?? '';
    expect(detail).toContain('Stop styles and scripts from holding up the page');
    expect(detail).toContain('Some later');
    expect(detail).not.toMatch(/render-blocking|some-later/u);
  });

  it('shows lab TBT with the reason there is no lab INP, and compares with the previous deploy', async () => {
    const onFix = vi.fn();
    mounted = await mountSeo(() => (
      <SeoSpeedTab
        {...speedProps({ openRunId: LAB_RUN.id, onFixWithAgent: onFix })}
      />
    ));
    const detail = mounted.byTestId('seo-lab-detail')!.textContent ?? '';
    expect(detail).toContain('Total blocking time');
    expect(detail).toContain('410 ms');
    expect(detail).toContain(labInpNote(ENGLISH_WORDS.text));
    expect(detail).not.toMatch(/Interaction to next paint/u);
    expect(detail).toContain('Since the last deploy');
    expect(detail).toContain('230 ms');
    await mounted.pressByName('Fix with agent');
    expect(onFix).toHaveBeenCalledWith(LAB_RUN);
  });

  it('says what Analytics would add instead of a zero when it is not installed', async () => {
    const lanes = speedLanes({
      metric: 'inp',
      rum: {
        kind: 'unavailable',
        reason: 'notInstalled',
        code: 'plugin_action_unavailable',
      },
      cwv: { kind: 'ready', value: CWV },
      running: null,
      now: NOW,
    });
    const onLane = vi.fn();
    mounted = await mountSeo(() => (
      <SeoSpeedTab {...speedProps({ lanes, onLaneAction: onLane })} />
    ));
    const rum = mounted.byTestId('seo-speed-lane-label-rum')!.textContent ?? '';
    expect(rum).not.toMatch(/\b0 ms\b/u);
    await mounted.pressByName('Add Analytics with agent');
    expect(onLane).toHaveBeenCalledWith('rum');
    expect(mounted.text()).toContain('240 ms');
  });

  it('offers Local Chrome as a three-run median beside one PageSpeed run', async () => {
    const onChange = vi.fn();
    mounted = await mountSeo(() => (
      <SeoLabStartBody
        start={{ page: '/pricing', pages: ['/pricing'], formFactor: 'PHONE', runner: 'psi' }}
        onChange={onChange}
        onRun={() => undefined}
      />
    ));
    const body = mounted.byTestId('seo-lab-start')!.textContent ?? '';
    expect(body).toContain('3-run median');
    expect(body).toContain('1 PageSpeed run');
    expect(body).not.toContain('Not available yet');
    const local = (await mounted.kit.getAllByRole('radio')).find(({ name }) => name?.includes('Local Chrome'));
    expect(local).toBeDefined();
    await act(async () => mounted!.kit.press(local!));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ runner: 'local' }));
  });

  it('puts the change since the last deploy on the run row, and drops the comparison for a run with no deploy', async () => {
    const deployed = { ...LAB_RUN, commitSha: '4f2a91c0d1e' };
    const undeployed = { ...LAB_RUN, id: 'run-loose', deployId: null, diff: null };
    mounted = await mountSeo(() => (
      <SeoSpeedTab {...speedProps({ runs: [deployed, undeployed], openRunId: undeployed.id })} />
    ));
    const row = mounted.byTestId('seo-lab-row-run-143')!.textContent ?? '';
    expect(row).toContain('4f2a91c');
    expect(row).toContain('+180 ms since last deploy');
    expect(mounted.byTestId('seo-lab-row-run-loose')!.textContent).not.toContain('since last deploy');
    expect(mounted.byTestId('seo-lab-detail')!.textContent).not.toContain('Since the last deploy');
  });

  it('refreshes Chrome field data from the lane on demand', async () => {
    const onLane = vi.fn();
    mounted = await mountSeo(() => (
      <SeoSpeedTab {...speedProps({ onLaneAction: onLane })} />
    ));
    await mounted.pressByName('Refresh Chrome data');
    expect(onLane).toHaveBeenCalledWith('crux');
  });
});

describe('Search sources', () => {
  it('shows IndexNow receipts per host, retries a deploy host and submits the latest deploy', async () => {
    const onRetry = vi.fn();
    const onSubmit = vi.fn();
    mounted = await mountSeo(() => (
      <SeoSearchSources
        sources={{ gsc: null, bing: null, indexNow: true }}
        receipts={[
          { deploymentId: 'dpl-141', label: 'Deploy 9c1e07b', retryable: true,
            hosts: [{ host: 'fathom.dev', status: 'rate_limited', submitted: 0, total: 12 }] },
          { deploymentId: 'selection:abc', label: 'Selected pages', retryable: false,
            hosts: [{ host: 'fathom.dev', status: 'refused', submitted: 0, total: 2, httpStatus: 403 }] },
        ]}
        retrying={null}
        submit={{ title: 'Submit changed pages from 4f2a91c', busy: false, onPress: onSubmit }}
        onConnect={() => undefined}
        onEditIndexNow={() => undefined}
        onRetry={onRetry}
      />
    ));
    expect(mounted.byTestId('seo-receipt-dpl-141-fathom.dev')!.textContent).toContain('429');
    expect(mounted.byTestId('seo-receipt-selection:abc-fathom.dev')!.textContent).toContain('Refused');
    const retries = (await mounted.kit.getAllByRole('button')).filter(({ name }) => name === 'Retry');
    expect(retries).toHaveLength(1);
    await mounted.pressByName('Retry');
    expect(onRetry).toHaveBeenCalledWith('dpl-141', 'fathom.dev');
    await mounted.pressByName('Submit changed pages from 4f2a91c');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('URL Inspection', () => {
  it('is read only: no request-indexing control, and Fix canonical with agent for a differing canonical', async () => {
    const onFix = vi.fn();
    const inspection = inspectionView({
      indexStatusResult: {
        verdict: 'PASS',
        userCanonical: 'https://fathom.dev/pricing',
        googleCanonical: 'https://fathom.dev/plans',
        lastCrawlTime: '2026-12-02T06:14:00Z',
      },
    });
    mounted = await mountSeo(() => (
      <SeoUrlInspection
        url="https://fathom.dev/pricing"
        inspection={inspection}
        unavailable={null}
        onClose={() => undefined}
        onFixCanonical={onFix}
      />
    ));
    expect(await mounted.queryByRole('button', { name: 'Request indexing' })).toBeUndefined();
    expect(mounted.text()).toContain('Google has no API to request indexing');
    expect(mounted.text()).toContain('Google-selected canonical');
    expect(mounted.text()).toContain('https://fathom.dev/plans');
    await mounted.pressByName('Fix canonical with agent');
    expect(onFix).toHaveBeenCalledTimes(1);
  });
});

describe('Keywords library', () => {
  const list: SeoKeywordList = {
    id: 'core',
    name: 'Core product',
    terms: [
      {
        id: 't1',
        keyword: 'code search',
        cluster: 'Core',
        priority: 3,
        source: 'gsc',
      },
      {
        id: 't2',
        keyword: 'semantic code search',
        cluster: 'Semantic',
        priority: 2,
        source: 'agent',
      },
    ],
  };

  it('says the paid cost before a search and undoes only the AI add', async () => {
    const onUndo = vi.fn();
    const onSearch = vi.fn();
    mounted = await mountSeo(() => (
      <SeoKeywordLibrary
        rows={[
          {
            list,
            attachments: [
              {
                kind: 'site',
                id: 's1',
                name: 'fathom.dev',
                targets: 1,
                unassigned: 1,
              },
            ],
          },
        ]}
        selectedId="core"
        onSelect={() => undefined}
        onNewList={() => undefined}
        onCreateWithAgent={() => undefined}
        onOpenSite={() => undefined}
        onAttach={() => undefined}
        aiAdd={{
          list,
          research: { kind: 'ready', estimate: null },
          prompt: 'low KD terms',
          onPromptChange: () => undefined,
          onSearch,
          added: [list.terms[1]!],
          onUndo,
          undoing: false,
          onResearchConnected: () => undefined,
        }}
      />
    ));
    expect(mounted.byTestId('seo-keywords-ai-cost')!.textContent).toContain(
      'asks you before it runs',
    );
    expect(mounted.text()).toContain('fathom.dev');
    expect(mounted.text()).toContain('Search Console');
    expect(mounted.text()).toContain('Added 1 keyword in 1 cluster');
    await mounted.pressByName('Undo');
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onSearch).not.toHaveBeenCalled();
  });
});

describe('Referrals', () => {
  const columns: readonly SeoReferralColumn[] = [
    {
      id: 'organic',
      title: 'Organic search',
      line: 'Clicks from search results',
      total: measured(4550, 'gsc'),
      unit: 'clicks',
      rows: [
        { name: 'Google', value: measured(3940, 'gsc') },
        { name: 'Bing', value: measured(610, 'bing') },
      ],
      signups: measured(212, 'analytics'),
    },
    {
      id: 'ai',
      title: 'AI referrals',
      line: 'Visits from links in AI answers',
      total: measured(714, 'analytics'),
      unit: 'visits',
      rows: [],
      signups: measured(27, 'analytics'),
    },
    {
      id: 'social',
      title: 'Social referrals',
      line: 'Tagged links and social networks',
      total: measured(1064, 'analytics'),
      unit: 'visits',
      rows: [],
      signups: measured(52, 'analytics'),
    },
  ];

  it('shows organic, AI and social side by side and opens the post behind a tagged visit', async () => {
    const onOpen = vi.fn();
    mounted = await mountSeo(() => (
      <SeoReferrals
        columns={columns}
        socialAvailable
        analyticsMissing={false}
        onOpenPost={onOpen}
        onAddAnalytics={() => undefined}
        posts={[
          {
            targetKey: 'post-launch',
            title: 'Launch',
            when: 'Thu, Dec 3',
            visits: measured(642, 'analytics'),
            signups: measured(31, 'analytics'),
          },
          {
            targetKey: null,
            title: '',
            when: null,
            visits: measured(117, 'analytics'),
            signups: measured(13, 'analytics'),
          },
        ]}
      />
    ));
    for (const id of ['organic', 'ai', 'social'])
      expect(mounted.byTestId(`seo-referrals-${id}`)).not.toBeNull();
    expect(mounted.byTestId('seo-referrals-organic-total')!.textContent).toBe(
      '4,550',
    );
    expect(mounted.text()).toContain('Not linked to a post');
    expect(await mounted.queryByRole('button', { name: 'Open post' })).toBeTruthy();
    await mounted.pressByName('Open post');
    expect(onOpen).toHaveBeenCalledWith('post-launch');
  });

  it('keeps Analytics totals and an attributed row when Social is unavailable', async () => {
    mounted = await mountSeo(() => (
      <SeoReferrals
        columns={columns}
        socialAvailable={false}
        analyticsMissing={false}
        onOpenPost={() => undefined}
        onAddAnalytics={() => undefined}
        posts={[{
          targetKey: 'post-launch',
          title: 'Launch',
          when: null,
          visits: measured(642, 'analytics'),
          signups: measured(31, 'analytics'),
        }]}
      />
    ));
    expect(mounted.byTestId('seo-referrals-ai-total')?.textContent).toBe('714');
    expect(mounted.byTestId('seo-referrals-social-total')?.textContent).toBe('1,064');
    expect(mounted.byTestId('seo-referral-posts')?.textContent).toContain('642 visits');
    expect(await mounted.queryByRole('button', { name: 'Open post' })).toBeUndefined();
  });

  it('degrades in place without Analytics or Social: Not measured, never 0, and no post links', async () => {
    const missing = unknown('analytics', 'notInstalled');
    const degraded = columns.map((column) =>
      column.id === 'organic'
        ? { ...column, signups: missing }
        : { ...column, total: missing, signups: missing },
    );
    mounted = await mountSeo(() => (
      <SeoReferrals
        columns={degraded}
        socialAvailable={false}
        analyticsMissing
        onOpenPost={() => undefined}
        onAddAnalytics={() => undefined}
        posts={[
          {
            targetKey: 'post-launch',
            title: 'Launch',
            when: null,
            visits: missing,
            signups: missing,
          },
        ]}
      />
    ));
    expect(mounted.byTestId('seo-referrals-ai-total')!.textContent).toBe(
      'Not measured',
    );
    expect(mounted.byTestId('seo-referrals-social-total')!.textContent).toBe(
      'Not measured',
    );
    expect(mounted.byTestId('seo-referrals-organic-total')!.textContent).toBe(
      '4,550',
    );
    expect(await mounted.queryByRole('button', { name: 'Open post' })).toBeUndefined();
    expect(mounted.byTestId('seo-referral-posts')!.textContent).not.toMatch(
      /\b0 visits\b/u,
    );
  });
});

describe('Learning and Always-On', () => {
  type Plan = NonNullable<Parameters<typeof resolveAlwaysOnOffer>[0]['plan']>;
  const limits = {
    sessionRetentionDays: 30,
    subagentRetentionDays: 7,
    toolOutputRetentionDays: 7,
    pinnedSessions: 3,
    artifactStorageBytes: null,
    includedManagedServers: null,
    includedServerMonitors: null,
  };
  const proLimits = {
    ...limits,
    includedManagedServers: 1,
    includedServerMonitors: 25,
  };
  const plan = {
    plan: null,
    limits,
    usage: { pinnedSessions: 0, artifactStorageBytes: null },
    supporter: {
      active: false,
      since: null,
      number: null,
      recurringSince: null,
    },
    supporterRing: false,
    offers: {
      baseLimits: limits,
      graceDays: 0,
      supporter: null,
      portalUrl: null,
      plans: [
        {
          id: 'pro',
          name: 'Pro',
          limits: proLimits,
          prices: [
            { interval: 'month' as const, amountMinor: 1900, currency: 'usd' },
          ],
        },
      ],
      teams: {
        freeSeats: 0,
        seatPrices: [
          { interval: 'month' as const, amountMinor: 2400, currency: 'usd' },
        ],
      },
    },
  } satisfies Plan;

  it('explains Always-On from the Home plan (Pro $19/mo, Team $24 a seat) without a placement choice and says when a sample is too small', async () => {
    const offer = resolveAlwaysOnOffer({
      plan,
      homeName: 'Happier Cloud',
      locale: 'en-US',
    });
    mounted = await mountSeo(() => (
      <SeoLearning
        templates={[
          {
            id: 'seo-deploy-impact-learning',
            title: 'Deploy impact learning',
            line: 'Every 2 weeks',
            enabled: false,
            available: true,
          },
        ]}
        onToggle={() => undefined}
        offer={offer}
        seatLine={teamSeatLine(plan.offers.teams)}
        machineName="dev-box-2"
        takeaways={{
          title: 'Deploy impact takeaways',
          onOpen: () => undefined,
        }}
        result={{ kind: 'written', changedPages: 3, insufficientSample: true }}
      />
    ));
    const text = mounted.text();
    expect(text).toContain('$19');
    expect(text).toContain('$24 a seat');
    expect(text).not.toContain('$15');
    const card = mounted.byTestId('seo-learning-always-on')!.textContent;
    expect(card).toContain('Run a review now on dev-box-2');
    expect(card).toContain('schedule reviews in Cloud for a site stored there');
    expect(card).toContain('Always-On is included in Pro at $19/mo');
    // Review placement follows the Site and whether the review is manual or scheduled.
    expect(await mounted.queryByRole('radio')).toBeUndefined();
    expect(mounted.byTestId('seo-learning-placement:machine')).toBeNull();
    expect(mounted.byTestId('seo-learning-result')!.textContent).toContain(
      'Too few samples yet',
    );
  });

  it('moves a site between its Machine and Happier Cloud only through the chosen target', async () => {
    const calls: string[] = [];
    const site = { id: 'site-1', displayName: 'fathom.dev', homeMachineId: 'machine-1' } as Site;
    mounted = await mountSeo(() => (
      <SiteMove
        site={site}
        machineName="dev-box-2"
        onClose={() => undefined}
      />
    ), { executeAction: ({ action }) => {
      calls.push(action.localId);
      return action.localId === 'sites/placement'
        ? { placement: { revision: 1, placement: { kind: 'machine', machineId: 'machine-1' } } }
        : { revision: 3, placement: { kind: 'cloud' } };
    } });
    await act(async () => {});
    const pane = mounted.byTestId('seo-site-move')!.textContent ?? '';
    expect(pane).toContain('Now on dev-box-2');
    await mounted.pressByName('Move to Happier Cloud');
    expect(calls).toEqual(['sites/placement', 'sites/move']);
    expect(mounted.byTestId('seo-site-move')?.textContent).toContain('Now on Happier Cloud');
  });

  it.each([false, true])('resumes unfinished Site Move rebinding after reopening (first recovery fails: %s)', async (failsOnce) => {
    const site = { id: 'site-1', displayName: 'fathom.dev', homeMachineId: 'machine-1' } as Site;
    const cloud = { kind: 'cloud' };
    const inputs: unknown[] = [];
    mounted = await mountSeo(() => <SiteMove site={site} machineName="dev-box-2"
      onClose={() => undefined} />, { executeAction: ({ action, input }) => {
      if (action.localId === SEO_ACTION_IDS.sitePlacement) return { placement: { revision: 3, placement: cloud },
        rebindPending: true };
      inputs.push(input);
      if (failsOnce && inputs.length === 1) throw new PluginError({ code: 'seo_history_machine_unavailable' });
      return { revision: 3, placement: cloud };
    } });
    await act(async () => {});
    expect(mounted.text()).not.toContain('Move to dev-box-2');
    const recovery = { siteId: site.id, destination: null };
    expect(inputs).toEqual([recovery]);
    if (failsOnce) {
      await mounted.pressByName('Retry');
      expect(inputs).toEqual([recovery, recovery]);
    }
    expect(mounted.byTestId('seo-site-move')?.textContent).toContain('Now on Happier Cloud');
    expect(mounted.byTestId('seo-site-move-primary')).toBeNull();
  });

  it('keeps the site in place when the person declines first-use Cloud Terms', async () => {
    const site = { id: 'site-1', displayName: 'fathom.dev', homeMachineId: 'machine-1' } as Site;
    mounted = await mountSeo(() => <SiteMove site={site} machineName="dev-box-2"
      onClose={() => undefined} />, { executeAction: ({ action }) => {
      if (action.localId === 'sites/placement') return { placement: { revision: 1,
        placement: { kind: 'machine', machineId: 'machine-1' } } };
      throw new PluginError({ code: 'terms_acceptance_declined' });
    } });
    await act(async () => {});
    await mounted.pressByName('Move to Happier Cloud');
    expect(mounted.byTestId('seo-site-move')?.textContent).toContain('Now on dev-box-2');
    expect(mounted.text()).not.toContain('The site could not be moved');
  });

  it('explains how to unblock a Cloud-to-Machine move with pending Social posts', async () => {
    const site = { id: 'site-1', displayName: 'fathom.dev', homeMachineId: 'machine-1' } as Site;
    mounted = await mountSeo(() => <SiteMove site={site} machineName="dev-box-2"
      onClose={() => undefined} />, { executeAction: ({ action }) => {
      if (action.localId === 'sites/placement') return { placement: { revision: 3,
        placement: { kind: 'cloud' } } };
      throw new PluginError({ code: 'scheduled_posts_pending' });
    } });
    await act(async () => {});
    await mounted.pressByName('Move to dev-box-2');
    expect(mounted.byTestId('seo-site-move')?.textContent).toContain('Now on Happier Cloud');
    expect(mounted.text()).toContain('Cancel the scheduled Social posts for this site');
  });
});
