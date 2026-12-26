// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import { createPluginTestkit, type PluginTestServicesFixture, type PluginUiTestkitExecuteActionInput } from '@happier-dev/plugin-sdk/testing';
import { dataForSeoAccountRef, dataForSeoBrokenBacklinksRef, dataForSeoKeywordGapRef } from '@happier-dev/seo-protocol/v1';
import { TELEMETRY_ANALYTICS_SCHEMAS_V1 } from '@happier-dev/plugin-sdk/database';
import { DEPLOYMENT_RECEIPT_EVENT_REFS_V1 } from '@happier-dev/plugin-sdk/events';
import {
  renderSurface as renderSeoSurface,
  SEO_HISTORY_RESOURCE,
  SeoSiteSurface,
} from './SeoSurface.js';
import { PRODUCT_CONTEXT_PATH, SEO_ACTION_IDS, SEO_PLUGIN_ID } from '../seoActionIds.js';
import { renderSurface as renderGrowthColumn } from './GrowthColumnSurface.js';
import { SEO_SITES_RESOURCE } from './siteReads.js';
import { createPluginUiResourceStore } from '@happier-dev/plugin-ui/advanced';
import { saveSiteInput, sites } from '../sites.js';
import { plugin } from '../manifest.js';
import { keywordLists } from '../keywords.js';
import { keywordAdditionTermPrefix } from '../keywordAdditionIdentity.js';
import { AUDIT, CARD_PAGES, CRAWLS, NOW, REPORT, SITES } from './fixtures.testSupport.js';
import { computePluginUiArtifactSha256DigestV1 } from '@happier-dev/protocol/plugins/ui/artifactIntegrity';
import { mountSeo, mountSeoSurface, type MountedSeo } from './mount.test-support.js';
import { CWV, LAB_RUN } from './growthV2Fixtures.testSupport.js';
import {
  growthGscDimensionRowId,
  growthGscDimensionRowPrefix,
  growthGscSyncStateRowId,
} from '@happier-dev/protocol/growth/gscRowsV1';
import type { GrowthRow } from '@happier-dev/plugin-sdk/protocol';
import type { PluginAccountActionContext } from '@happier-dev/plugin-sdk/actions';

let mounted: MountedSeo | undefined;
afterEach(async () => {
  await mounted?.dispose();
  mounted = undefined;
});

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as JsonValue;
const history = {
  contentType: 'application/json',
  bytes: new TextEncoder().encode(
    JSON.stringify({ items: CRAWLS, searchSyncedAt: NOW }),
  ),
  digest: `sha256:${'a'.repeat(64)}`,
};

/**
 * The surface through the host boundary: the SEO Actions and the history Resource are answered at the mounted Host API
 * transport, so the real reads, the view model and the pages stay under test.
 */
function handlers(offline: boolean, sessions: unknown[]) {
  const offlineError = () =>
    new PluginError({
      code: 'seo_history_machine_unavailable',
      details: { homeMachineId: 'machine-dev-box-2' },
    });
  return {
    executeAction: async ({ action }: { action: unknown }) => {
      if (action === 'deployments.environments.get') return json({ ok: true, environment: { telemetryPlacement: 'hosted' } });
      const localId =
        typeof action === 'object' && action !== null && 'localId' in action
          ? String(action.localId)
          : '';
      if (localId === SEO_ACTION_IDS.sitesList)
        return json({ items: SITES, nextCursor: null });
      if (offline) throw offlineError();
      if (localId === SEO_ACTION_IDS.gscReport) return json(REPORT);
      if (localId === SEO_ACTION_IDS.audit) return json(AUDIT);
      throw new PluginError({ code: 'unexpected_action' });
    },
    readResource: async ({ resource }: { resource: unknown }) => {
      if (typeof resource === 'object' && resource !== null && 'hostRead' in resource &&
        resource.hostRead === 'deployments.environments.list') {
        expect(resource).toEqual({ hostRead: 'deployments.environments.list', input: { serverId: 'server-main' } });
        const bytes = new TextEncoder().encode(JSON.stringify({ items: [
          { environment: { id: 'env-production' }, title: 'Production', projectSourceName: 'Fathom' },
        ] }));
        return { contentType: 'application/json', bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
      }
      if (offline) throw offlineError();
      return history;
    },
    readMachineDisplayName: async () => ({
      status: 'ready' as const,
      displayName: 'dev-box-2',
    }),
    openNewSession: async ({ request }: { request: unknown }) => {
      sessions.push(request);
    },
  };
}

async function settle(page: MountedSeo, text: string) {
  for (let attempt = 0; attempt < 50 && !page.text().includes(text); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10));
}

async function pressPaidResearchControl(page: MountedSeo, name: string) {
  const control = await page.kit.findByRole('button', { name });
  await act(async () => page.kit.press(control));
}

async function selectSiteAction(page: MountedSeo, name: string) {
  await page.pressByName('More site actions');
  await act(async () => page.kit.press(await page.getByRole('menuitem', { name })));
}

function changeResearchField(label: string, value: string) {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `input[aria-label="${label}"], textarea[aria-label="${label}"]`,
  );
  expect(field, label).not.toBeNull();
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
  field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

describe('the site surface', () => {
  it('scrolls the whole Site page inside the frame the App gives it', async () => {
    mounted = await mountSeoSurface(renderSeoSurface, handlers(false, []), { siteId: SITES[0]!.id });
    await settle(mounted, 'Crawl now');
    let scroller = mounted.byTestId('seo-site-page');
    expect(scroller).not.toBeNull();
    while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    expect(scroller?.textContent).toContain('Crawl now');
  });

  it('keeps the open Growth Site and its edit through inventory reorder, then falls back on removal', async () => {
    const [first, second] = SITES;
    function snapshot(items: typeof SITES) {
      const bytes = new TextEncoder().encode(JSON.stringify({ items }));
      return { ...history, bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
    }
    let inventory = snapshot([first!, second!]);
    const boundary = handlers(false, []);
    const readSitesResource = vi.fn(async () => inventory);
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, readSitesResource,
      watchResource: ({ resource }) => ({ digest: typeof resource === 'object' && 'localId' in resource &&
        resource.localId === SEO_SITES_RESOURCE.localId ? inventory.digest : history.digest }),
    }, {});
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Edit site');
    const nameField = () => document.querySelector<HTMLInputElement>('input[aria-label="Site name"]');
    expect(nameField()?.value).toBe(first!.displayName);
    await act(async () => changeResearchField('Site name', 'Unsaved Growth edit'));
    expect(nameField()?.value).toBe('Unsaved Growth edit');

    inventory = snapshot([second!, first!]);
    await act(async () => mounted!.kit.invalidateResource(SEO_SITES_RESOURCE, inventory.digest));
    await vi.waitFor(() => expect(readSitesResource).toHaveBeenCalledTimes(2));
    expect.soft(nameField()?.value).toBe('Unsaved Growth edit');

    inventory = snapshot([second!]);
    await act(async () => mounted!.kit.invalidateResource(SEO_SITES_RESOURCE, inventory.digest));
    await settle(mounted, second!.displayName);
    expect(mounted.text()).toContain(second!.displayName);
    expect(nameField()).toBeNull();
  });

  it('uses one Account Site read when the desktop rail directly opens the selected site', async () => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(boundary.executeAction);
    const inventory = vi.fn(async () => {
      const bytes = new TextEncoder().encode(JSON.stringify({ items: SITES }));
      return { ...history, bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
    });
    const store = createPluginUiResourceStore({ client: { readResource: inventory } });
    const sitesRef = { pluginId: 'happier.seo', localId: 'site-list' } as const;
    const readSitesResource = async () => {
      const entry = store.getEntry(sitesRef);
      return entry.getSnapshot().value ?? (await entry.refresh()).value!;
    };
    const openSurface = vi.fn(async ({ input }: { input?: unknown }) => {
      expect(input).toEqual({ siteId: SITES[1]!.id });
      await landing.kit.updateLaunchInput(json(input));
    });
    const desktop = { ...boundary, executeAction, readSitesResource, openSurface };
    const column = await mountSeoSurface(renderGrowthColumn, desktop, {});
    const landing = await mountSeoSurface(renderSeoSurface, desktop, {});
    try {
      await settle(landing, '11.7k');
      expect(landing.text()).toContain('11.7k');
      await column.pressByName('docs.fathom.dev, Weekly crawl');
      await settle(landing, 'docs.fathom.dev');
      expect(openSurface).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
        action: expect.objectContaining({ localId: SEO_ACTION_IDS.gscReport }),
        input: expect.objectContaining({ siteId: SITES[1]!.id }),
      })));
      expect.soft(inventory).toHaveBeenCalledTimes(1);
      expect(executeAction.mock.calls.filter(([call]) => (call.action as { localId?: string }).localId === SEO_ACTION_IDS.sitesList)).toHaveLength(0);
    } finally {
      await column.dispose();
      await landing.dispose();
      store.dispose();
    }
  });

  it('runs competitor research only after approval and adds one term without rewriting the Site mapping', async () => {
    const site = {
      ...SITES[0]!,
      keywordAttachments: [{ listId: 'launch', targets: [{ termId: 'plan', targetUrl: 'https://fathom.dev/pricing' }] }],
    };
    type StoredList = ReturnType<typeof keywordLists.schema.parse>;
    const original = { id: 'plan', keyword: 'pricing plan', priority: 2, source: 'manual' } as const;
    let list: StoredList = { id: 'launch', name: 'Launch', terms: [original] };
    let revision = 1;
    const writeList = vi.fn(async (value: StoredList, { expectedRevision }: { expectedRevision: number }) => {
      expect(expectedRevision).toBe(revision);
      list = value;
      return { rowId: list.id, revision: ++revision, value: list };
    });
    const writeSite = vi.fn();
    const services = { storage: { account: { collection: (definition: { id: string }) =>
      definition.id === sites.id
        ? { async get(id: string) { return id === site.id ? { rowId: id, revision: 1, value: site } : null; }, put: writeSite }
        : { async get(id: string) { return id === list.id ? { rowId: id, revision, value: list } : null; }, put: writeList },
    } } } as unknown as PluginTestServicesFixture;
    const owner = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services });
    const boundary = handlers(false, []);
    const credentialRef = { service: { pluginId: 'happier.seo.dataforseo', localId: 'dataforseo' }, accountId: 'research' };
    const getPaidResults = vi.fn(async () => json({
      keywords: [{ keyword: 'usage-based pricing', searchVolume: 40, cpc: null, competition: null, difficulty: null }],
    }));
    const admissions = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    function open() {
      return mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />, {
        ...boundary,
        async openConnectedAccounts({ request }) {
          expect(request).toMatchObject({ service: credentialRef.service });
          return { kind: 'selected', account: credentialRef };
        },
        async executeAction(call) {
          const { action, input } = call;
          if (action === 'action.spec.get') return json({ id: input && (input as { id?: string }).id, title: 'Find competitor keyword gaps' });
          if (typeof action === 'object' && action !== null && 'localId' in action) {
            if (action.pluginId === credentialRef.service.pluginId) {
              expect(action.localId).toBe('keywords/gap');
              expect(input).toMatchObject({
                credentialRef, domain: 'https://fathom.dev/', comparisonDomain: 'other.example',
                locationCode: 2826, languageCode: 'en',
              });
              if (!admissions()) throw new PluginError({ code: 'plugin_action_current_intent_rejected' });
              return getPaidResults();
            }
            if (action.localId === SEO_ACTION_IDS.keywordsList || action.localId === SEO_ACTION_IDS.keywordsSave) {
              return owner.invokeAction(action.localId, input as JsonValue, { surface: 'ui' });
            }
          }
          return boundary.executeAction(call);
        },
      });
    }
    async function openKeywords() {
      mounted = await open();
      await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Keywords' })));
      await settle(mounted, 'pricing plan');
      expect(mounted.text()).toContain('pricing plan');
    }
    try {
      await openKeywords();
      expect(admissions).not.toHaveBeenCalled();
      expect(getPaidResults).not.toHaveBeenCalled();
      await mounted!.pressByName('Competitor keyword gap');
      await mounted!.pressByName('Choose DataForSEO account');
      expect(mounted!.text()).toContain('Account selected');
      await act(async () => {
        changeResearchField('Competitor domain', 'other.example');
        changeResearchField('Location code', '2826');
        changeResearchField('Language code', 'en');
      });
      expect(mounted!.text()).toContain('Run one billable domain comparison on the selected account.');
      expect(getPaidResults).not.toHaveBeenCalled();
      await mounted!.pressByName('Run keyword gap');
      await vi.waitFor(() => expect(admissions).toHaveBeenCalledTimes(1));
      expect(getPaidResults).not.toHaveBeenCalled();
      expect(writeList).not.toHaveBeenCalled();
      await mounted!.pressByName('Run keyword gap');
      await settle(mounted!, 'usage-based pricing');
      expect(getPaidResults).toHaveBeenCalledTimes(1);
      await mounted!.pressByName('Add usage-based pricing to Launch');
      await vi.waitFor(() => expect(writeList).toHaveBeenCalledTimes(1));
      expect(list.terms).toMatchObject([original, { keyword: 'usage-based pricing', source: 'dataforseo' }]);
      expect(writeSite).not.toHaveBeenCalled();
      await mounted!.dispose();
      await openKeywords();
      expect(mounted!.text()).toContain('usage-based pricing');
      await expect(owner.invokeAction(SEO_ACTION_IDS.keywordsList, { siteId: site.id }, { surface: 'ui' })).resolves.toMatchObject({
        items: [{ id: 'launch', terms: [{ ...original, targetUrl: 'https://fathom.dev/pricing' },
          { keyword: 'usage-based pricing', targetUrl: null }] }],
      });
      expect(admissions).toHaveBeenCalledTimes(2);
      expect(getPaidResults).toHaveBeenCalledTimes(1);
      expect(writeList).toHaveBeenCalledTimes(1);
      expect(writeSite).not.toHaveBeenCalled();
    } finally { await owner.dispose(); }
  });

  it.each(['vendor failure', 'declined Ask'] as const)('withdraws old Keyword Gap additions and stale provider feedback after a changed search (%s)', async (secondOutcome) => {
    const site = {
      ...SITES[0]!,
      keywordAttachments: [{ listId: 'launch', targets: [] }],
    };
    const boundary = handlers(false, []);
    const credentialRef = { service: dataForSeoAccountRef, accountId: 'research' };
    const paidSearch = vi.fn(async (_input: unknown) => json({
      keywords: [{ keyword: 'usage-based pricing', searchVolume: 40, cpc: null, competition: null, difficulty: null }],
    }));
    const vendorFailure = 'The provider could not read the submitted comparison.';
    const save = vi.fn();
    const requests: unknown[] = [];
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />, {
      ...boundary,
      async openConnectedAccounts() { return { kind: 'selected', account: credentialRef }; },
      async executeAction(call) {
        const { action, input } = call;
        if (typeof action === 'object' && action !== null && 'localId' in action) {
          if (action.localId === SEO_ACTION_IDS.keywordsList) {
            return json({ items: [{ id: 'launch', name: 'Launch', terms: [] }], nextCursor: null });
          }
          if (action.localId === SEO_ACTION_IDS.keywordsSave) {
            save(input);
            throw new PluginError({ code: 'unexpected_action' });
          }
          if (action.localId === dataForSeoKeywordGapRef.localId) {
            expect(action).toEqual(dataForSeoKeywordGapRef);
            requests.push(input);
            if (requests.length === 1) return paidSearch(input);
            if (secondOutcome === 'declined Ask') {
              throw new PluginError({ code: 'plugin_action_current_intent_rejected' });
            }
            await paidSearch(input);
            throw new PluginError({ code: 'dataforseo_unavailable', message: vendorFailure });
          }
        }
        return boundary.executeAction(call);
      },
    });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Keywords' })));
    await pressPaidResearchControl(mounted, 'Competitor keyword gap');
    await pressPaidResearchControl(mounted, 'Choose DataForSEO account');
    await act(async () => {
      changeResearchField('Competitor domain', 'first.example');
      changeResearchField('Location code', '2826');
      changeResearchField('Language code', 'en');
    });
    const add = { name: 'Add usage-based pricing to Launch' };
    await pressPaidResearchControl(mounted, 'Run keyword gap');
    expect(await mounted.kit.findByRole('button', add)).toBeDefined();

    await act(async () => {
      changeResearchField('Competitor domain', 'second.example');
      changeResearchField('Location code', '2840');
    });
    await pressPaidResearchControl(mounted, 'Run keyword gap');

    expect(requests).toEqual([
      { credentialRef, domain: site.baseUrl, comparisonDomain: 'first.example', locationCode: 2826, languageCode: 'en' },
      { credentialRef, domain: site.baseUrl, comparisonDomain: 'second.example', locationCode: 2840, languageCode: 'en' },
    ]);
    expect(paidSearch).toHaveBeenCalledTimes(secondOutcome === 'declined Ask' ? 1 : 2);
    expect(await mounted.queryByRole('button', add)).toBeUndefined();
    expect(mounted.text()).not.toContain('usage-based pricing');
    expect(save).not.toHaveBeenCalled();
    if (secondOutcome === 'vendor failure') {
      expect(mounted.text()).toContain(vendorFailure);
      await act(async () => changeResearchField('Competitor domain', 'third.example'));
      expect(mounted.text()).not.toContain(vendorFailure);
      expect(paidSearch).toHaveBeenCalledTimes(2);
    }
  });

  it('reads the selected deploy’s Search impact on demand and keeps missing top rows distinct', async () => {
    const boundary = handlers(false, []);
    const deployCrawlId = 'crawl-142';
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.gscReport && (call.input as { compareDeployCrawlId?: string }).compareDeployCrawlId === deployCrawlId) {
        return json({ deployComparison: { status: 'comparable', incomplete: true,
          before: { startDate: '2026-03-16', endDate: '2026-03-22' },
          after: { startDate: '2026-03-23', endDate: '2026-03-29' },
          changes: [{ url: 'https://fathom.dev/measured-drop', impressionsDelta: -26 },
            { url: 'https://fathom.dev/unobserved', impressionsDelta: null, status: 'not_in_top_rows', beforeImpressions: 80 }],
        } });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    mounted.measure('seo-overview-chart', 900);
    const comparisonCalls = () => executeAction.mock.calls.filter(([{ input }]) =>
      input && 'compareDeployCrawlId' in (input as object));
    expect(comparisonCalls()).toHaveLength(0);
    await act(async () => mounted!.kit.press(await mounted!.getByRole('radio', { name: 'Mobile' })));
    await mounted.pressByName('4f2a91c');
    expect(comparisonCalls()).toHaveLength(0);
    await mounted.pressByName('Search impact');
    await settle(mounted, '/measured-drop');
    expect(comparisonCalls()).toEqual([[expect.objectContaining({ input: {
      siteId: 'site-fathom', compareDeployCrawlId: deployCrawlId, comparisonOnly: true, device: 'mobile',
      connectedAccount: expect.objectContaining({ accountId: 'gsc-fathom' }),
    } })]]);
    expect(mounted.text()).toContain('/measured-drop');
    expect(mounted.text()).toContain('−26');
    expect(mounted.text()).toContain('/unobserved');
    expect(mounted.text()).toContain('Outside the reported top pages');
  });

  it('refreshes an open deploy’s Search impact when Search Console sync supplies final days', async () => {
    const boundary = handlers(false, []);
    const deploy = CRAWLS[0]!;
    function snapshot(items: typeof CRAWLS, searchSyncedAt: number) {
      const bytes = new TextEncoder().encode(JSON.stringify({ items, searchSyncedAt }));
      return { ...history, bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
    }
    let content = snapshot(CRAWLS, NOW);
    const readResource = vi.fn(async () => content);
    const finalComparison = Promise.withResolvers<JsonValue>();
    const readComparison = vi.fn(async () => content === syncedHistory
      ? finalComparison.promise
      : json({ deployComparison: { status: 'awaiting_final_data', changes: [] } }));
    const syncedHistory = snapshot(CRAWLS, NOW + 1);
    const executeAction = async (call: PluginUiTestkitExecuteActionInput) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.gscSync) {
        content = syncedHistory;
        mounted!.kit.invalidateResource(SEO_HISTORY_RESOURCE, content.digest);
        return json({ latestFinalDate: '2026-12-08', dailyRows: 7, queries: 0, pages: 1 });
      }
      if (localId === SEO_ACTION_IDS.gscReport &&
          (call.input as { compareDeployCrawlId?: string }).compareDeployCrawlId === deploy.crawlId) {
        return readComparison();
      }
      return boundary.executeAction(call);
    };
    const publish = () => mounted!.kit.invalidateResource(SEO_HISTORY_RESOURCE, content.digest);
    const pending = 'Final Search Console data is still needed for both comparison periods.';

    mounted = await mountSeo(() => <SeoSiteSurface siteId={deploy.siteId} now={NOW} />,
      { ...boundary, executeAction, readResource, watchResource: () => ({ digest: content.digest }) });
    await settle(mounted, '11.7k');
    mounted.measure('seo-overview-chart', 900);
    await mounted.pressByName(deploy.commitSha!.slice(0, 7));
    await mounted.pressByName('Search impact');
    expect(mounted.text()).toContain(pending);
    expect(readComparison).toHaveBeenCalledOnce();

    const historyReads = readResource.mock.calls.length;
    content = snapshot([{ ...deploy, pagesTotal: deploy.pagesTotal + 1 }, ...CRAWLS.slice(1)], NOW);
    await act(async () => publish());
    expect(readResource).toHaveBeenCalledTimes(historyReads + 1);
    expect(readComparison).toHaveBeenCalledOnce();

    await selectSiteAction(mounted, 'Sync Search Console now');
    await vi.waitFor(() => expect(readResource).toHaveBeenCalledTimes(historyReads + 2));
    expect(readComparison).toHaveBeenCalledTimes(2);
    expect(mounted.text()).toContain(pending);
    await act(async () => finalComparison.resolve(json({ deployComparison: {
      status: 'comparable', incomplete: false,
      before: { startDate: '2026-11-25', endDate: '2026-12-01' },
      after: { startDate: '2026-12-02', endDate: '2026-12-08' },
      changes: [{ url: 'https://site.example/guide', impressionsDelta: -26 }],
    } })));
    expect(mounted.text()).toContain('/guide');
    expect(mounted.text()).toContain('−26');
    expect(mounted.text()).not.toContain(pending);
    expect(readComparison).toHaveBeenCalledTimes(2);
  });

  it('offers no country choice without countries, and no metrics lookup without a provider that has metrics', async () => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      if (call.action === 'action.spec.get') throw new PluginError({ code: 'plugin_action_unavailable' });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    expect(mounted.text()).toContain('Desktop');
    expect(mounted.text()).not.toMatch(/countr/i);
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await settle(mounted, 'code search api');
    expect(mounted.text()).toContain('Optimize with agent');
    expect(mounted.text()).not.toContain('Look up metrics');
  });

  it('shows retained query, search-page and crawled-page rows on the mounted Growth tabs', async () => {
    const boundary = handlers(false, []);
    const workspaceTarget = { machineId: SITES[0]!.homeMachineId, directory: '/workspace' };
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      if (call.action === 'action.spec.get') return json({ id: 'happier.seo.dataforseo/actions/keywords/ideas' });
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items: [{ ...SITES[0], workspaceTarget }] });
      if (localId === SEO_ACTION_IDS.siteContext) return json({ context: { path: PRODUCT_CONTEXT_PATH, where: '/workspace' } });
      if (localId === SEO_ACTION_IDS.keywordMetric) return json({ metric: { volume: 1200, difficulty: 26 } });
      if (localId === SEO_ACTION_IDS.pagesList) {
        return json({ items: [{ url: 'https://fathom.dev/crawled-only', title: 'Crawled only', statusCode: 200 }], nextCursor: null });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    const tab = async (name: string) => {
      await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name })));
    };
    await tab('Growth');
    await settle(mounted, 'code search api');
    expect.soft(mounted.text()).toContain('code search api');
    await settle(mounted, '/workspace');
    expect(mounted.text()).toContain('/workspace');
    const keywordCalls = () => executeAction.mock.calls.filter(([call]) =>
      (call.action as { localId?: string }).localId === SEO_ACTION_IDS.keywordMetric);
    expect(keywordCalls()).toHaveLength(0);
    await mounted.pressByName('Look up keyword metrics for code search api');
    expect(keywordCalls()).toHaveLength(1);
    expect(keywordCalls()[0]?.[0].input).toEqual({ keyword: 'code search api' });
    mounted.measure('seo-close-to-page-one:stage', 1200);
    expect(mounted.text()).toContain('1.2k/mo');
    await tab('Queries');
    expect.soft(mounted.text()).toContain('code search api');
    await tab('Search pages');
    expect.soft(mounted.text()).toContain('/docs/self-hosting');
    await tab('Crawled pages');
    await settle(mounted, 'Crawled only');
    expect(mounted.text()).toContain('Crawled only');
  });

  it('keeps already read crawled pages visible during explicit continuation when Search Console is unavailable', async () => {
    const boundary = handlers(false, []);
    const continuation = Promise.withResolvers<JsonValue>();
    const first = { url: 'https://fathom.dev/page-one', title: 'First crawled page', statusCode: 200 };
    const next = { url: 'https://fathom.dev/page-two', title: 'Second crawled page', statusCode: 200 };
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.gscReport) {
        throw Object.assign(new Error('Report unavailable'), { code: 'gsc_history_read_failed' });
      }
      if (localId === SEO_ACTION_IDS.pagesList) {
        const input = call.input as { after?: string };
        if (input.after !== undefined) return continuation.promise;
        return json({ items: [first], nextCursor: first.url });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, 'Search history could not be read');
    for (const name of ['Growth', 'Crawled pages']) {
      await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name })));
    }
    const requestedPages = () => executeAction.mock.calls
      .filter(([{ action }]) => (action as { localId: string }).localId === SEO_ACTION_IDS.pagesList)
      .map(([{ input }]) => input);
    await vi.waitFor(() => expect(requestedPages()).toHaveLength(1));
    expect(mounted.text()).toContain(first.title);
    expect(mounted.text()).not.toContain(next.title);
    expect(mounted.text()).not.toContain('Search history could not be read');
    await mounted.pressByName('Load more crawled pages');
    expect(requestedPages()).toEqual([expect.not.objectContaining({ after: expect.anything() }),
      expect.objectContaining({ after: first.url })]);
    expect(mounted.text()).toContain(first.title);
    await act(async () => continuation.resolve(json({ items: [next], nextCursor: null })));
    await settle(mounted, next.title);
    expect(mounted.text()).toContain(first.title);
    expect(mounted.text()).not.toContain('Load more crawled pages');
  });

  it('reviews paid backlink redirect suggestions without changing the Site or deployment', async () => {
    const site = SITES[0]!;
    const boundary = handlers(false, []);
    const credentialRef = { service: dataForSeoAccountRef, accountId: 'research' };
    const otherCredential = { ...credentialRef, accountId: 'other-research' };
    const admissions = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    const paidSearch = vi.fn(async () => json({
      redirectEvidenceError: null,
      redirects: [
        { source: 'https://fathom.dev/broken-product', destination: 'https://fathom.dev/current-product',
          statusCode: 301, referringUrls: ['https://referrer.example/review'] },
        { source: 'https://fathom.dev/old-reference', destination: null, statusCode: 301,
          referringUrls: ['https://referrer.example/archive'] },
      ],
    }));
    const executed = vi.fn(boundary.executeAction);
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />, {
      ...boundary,
      async openConnectedAccounts({ request }) {
        expect(request).toMatchObject({ service: credentialRef.service });
        return { kind: 'selected', account: request.accountId ? otherCredential : credentialRef };
      },
      async executeAction(call) {
        const { action, input } = call;
        if (typeof action === 'object' && action !== null && 'localId' in action && action.localId === SEO_ACTION_IDS.keywordsList) {
          return json({ items: [], nextCursor: null });
        }
        if (typeof action === 'object' && action !== null && 'pluginId' in action && action.pluginId === credentialRef.service.pluginId) {
          expect(action).toEqual(dataForSeoBrokenBacklinksRef);
          expect(input).toEqual({ credentialRef, target: site.baseUrl, siteId: site.id });
          if (!admissions()) throw new PluginError({ code: 'plugin_action_current_intent_rejected' });
          return paidSearch();
        }
        return executed(call);
      },
    });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Keywords' })));
    await settle(mounted!, 'No list attached to this site yet.');
    expect(mounted!.text()).toContain('No list attached to this site yet.');
    expect(admissions).not.toHaveBeenCalled();
    await pressPaidResearchControl(mounted, 'Broken backlinks');
    await pressPaidResearchControl(mounted, 'Choose DataForSEO account');
    expect(mounted!.text()).toContain('Read one billable backlink result page on the selected account.');
    expect(paidSearch).not.toHaveBeenCalled();
    await pressPaidResearchControl(mounted, 'Find broken backlinks');
    await vi.waitFor(() => expect(admissions).toHaveBeenCalledOnce());
    expect(paidSearch).not.toHaveBeenCalled();
    await pressPaidResearchControl(mounted, 'Find broken backlinks');
    await settle(mounted!, 'https://fathom.dev/current-product');
    const text = mounted!.text();
    expect(text).toContain('https://fathom.dev/broken-product');
    expect(text).toContain('https://fathom.dev/old-reference');
    expect(text).toContain('301');
    expect(text).toContain('No destination suggested');
    expect(text).toContain('https://referrer.example/review');
    expect(admissions).toHaveBeenCalledTimes(2);
    expect(paidSearch).toHaveBeenCalledOnce();
    await mounted!.pressByName('Change DataForSEO account');
    expect(mounted!.text()).not.toContain('https://fathom.dev/broken-product');
    expect(paidSearch).toHaveBeenCalledOnce();
    expect(executed.mock.calls.filter(([call]) => {
      const { action } = call;
      return typeof action === 'object' && action !== null && 'localId' in action &&
        (action.localId.includes('/save') || action.localId.includes('/publish') || action.localId.includes('/deploy'));
    })).toHaveLength(0);
  });

  it('shows the historical Crawl coverage in the selected Deploy Diff', async () => {
    const boundary = handlers(false, []);
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      if ((call.action as { localId?: string }).localId !== SEO_ACTION_IDS.crawlDiff) return boundary.executeAction(call);
      const { crawlId } = call.input as { crawlId: string };
      return json({ crawlId, previousCrawlId: 'earlier', banners: [], nextCursor: null,
        counts: { critical: 0, warning: 0, info: 0 }, changes: [] });
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    const historicalDeploy = (await mounted.kit.getAllByRole('button')).find(({ name }) => name?.includes('After 9c1e07b deploy'));
    expect(historicalDeploy).toBeDefined();
    await act(async () => mounted!.kit.press(historicalDeploy!));
    const auditText = () => mounted?.byTestId('seo-audit-tab')?.textContent;
    await vi.waitFor(() => {
      expect(auditText()).toContain('Crawl crawl-141');
      expect(auditText()).toContain(' · 404 pages');
    });
    expect(auditText()).not.toContain(' · 412 pages');
  });

  it('uses the bound Search Console account and requests the next diff page on demand', async () => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.gscSync) return json({ latestFinalDate: REPORT.latestFinalDate });
      if (localId !== SEO_ACTION_IDS.crawlDiff) return boundary.executeAction(call);
      const { crawlId, after } = call.input as { crawlId: string; after?: string };
      return json({ crawlId, previousCrawlId: 'earlier', banners: [], nextCursor: after ? null : 'next',
        counts: { critical: after ? 1 : 0, warning: 0, info: 0 },
        changes: after ? [{ code: 'became_noindex', severity: 'Critical', url: 'https://fathom.dev/later-regression',
          previous: null, current: null }] : [] });
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('radio', { name: 'Mobile' })));
    await vi.waitFor(() => expect(executeAction.mock.calls.some(([{ input }]) =>
      (input as { device?: string; connectedAccount?: { accountId?: string } })?.device === 'mobile'
      && (input as { connectedAccount?: { accountId?: string } }).connectedAccount?.accountId === 'gsc-fathom',
    )).toBe(true));
    expect(mounted.byTestId('seo-overview-chart')).not.toBeNull();
    await selectSiteAction(mounted, 'Sync Search Console now');
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: expect.objectContaining({ localId: SEO_ACTION_IDS.gscSync }),
      input: expect.objectContaining({ siteId: 'site-fathom', connectedAccount: expect.objectContaining({ accountId: 'gsc-fathom' }) }),
    }));
    const deploy = (await mounted.kit.getAllByRole('button')).find(({ name }) => name?.includes('After 4f2a91c deploy'));
    expect(deploy).toBeDefined();
    await act(async () => mounted!.kit.press(deploy!));
    const diffRequests = () => executeAction.mock.calls.filter(([{ action }]) =>
      (action as { localId?: string }).localId === SEO_ACTION_IDS.crawlDiff);
    await vi.waitFor(() => expect(diffRequests()).toHaveLength(1));
    expect(mounted.text()).not.toContain('/later-regression');
    await mounted.pressByName('Load more changes');
    await settle(mounted, '/later-regression');
    expect(mounted.text()).toContain('/later-regression');
    expect(diffRequests()).toHaveLength(2);
  });

  it('saves edits and removes the current site from the mounted page', async () => {
    const boundary = handlers(false, []);
    const storedSite = { ...SITES[0]!, latestLearningArtifactId: 'published-learning',
      keywordAttachments: [{ listId: 'keywords', targets: [{ termId: 'growth', targetUrl: SITES[0]!.baseUrl }] }] };
    let items = [storedSite];
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items });
      if (localId === SEO_ACTION_IDS.siteSave) {
        const settings = saveSiteInput.parse(call.input);
        const site = { ...storedSite, ...settings, id: storedSite.id };
        items = [site];
        return json({ site });
      }
      if (localId === SEO_ACTION_IDS.siteRemove) {
        items = [];
        return json({ removed: true });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Edit site');
    expect(await mounted.getByRole('button', { name: 'Deployment Environment: Fathom · Production' })).toBeDefined();
    await act(async () => mounted!.kit.press(await mounted!.kit.getByRole('switch', { name: 'Sync Search Console daily' })));
    expect(mounted.text()).toContain('you permit this Home to read and use while your devices are offline');
    expect(mounted.text()).toContain('Revoke that permission in Saved Secrets to stop Cloud use.');
    expect.soft(await mounted.queryByRole('button', { name: 'Save changes', state: { disabled: true } })).toBeUndefined();
    await act(async () => {
      for (const [label, value] of [['Site name', 'Edited site'], ['Project directory', '/work/site']]) {
        const field = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
        expect(field).not.toBeNull();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
      }
    });
    await mounted.pressByName('Save changes');
    await settle(mounted, 'Edited site');
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({ action: expect.objectContaining({ localId: SEO_ACTION_IDS.siteSave }),
      input: expect.objectContaining({ id: 'site-fathom', displayName: 'Edited site', syncGscDaily: true }) }));
    expect(items).toEqual([expect.objectContaining({ keywordAttachments: storedSite.keywordAttachments,
      latestLearningArtifactId: storedSite.latestLearningArtifactId })]);
    await selectSiteAction(mounted, 'Remove site');
    await settle(mounted, 'See how search finds your site');
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({ action: expect.objectContaining({ localId: SEO_ACTION_IDS.siteRemove }),
      input: { siteId: 'site-fathom' } }));
    expect(mounted.text()).toContain('See how search finds your site');
  });

  it('carries one selected Open Graph page to the existing Project Session with the branded asset handoff', async () => {
    const sessions: unknown[] = [];
    const boundary = handlers(false, sessions);
    const workspaceTarget = { machineId: 'site-project-machine', directory: '/workspace/site-project' };
    const executeAction = vi.fn(async (call: { action: unknown }) => {
      switch ((call.action as { localId?: string }).localId) {
        case SEO_ACTION_IDS.sitesList:
          return json({ items: [{ ...SITES[0], workspaceTarget }], nextCursor: null });
        case SEO_ACTION_IDS.pagesList:
          return json({ items: CARD_PAGES, nextCursor: null });
        default:
          return boundary.executeAction(call);
      }
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Audit' })));
    mounted.measure('seo-audit:stage', 1200);
    const issue = (await mounted.kit.getAllByRole('button')).find(({ name }) => name?.includes('No social card'));
    expect(issue).toBeDefined();
    await act(async () => mounted!.kit.press(issue!));
    const fix = await mounted.getByRole('button', { name: 'Fix /integrations/linear with agent' });
    await vi.waitFor(() => expect(mounted!.text()).toContain('No og:image'));
    const readsBeforeLaunch = executeAction.mock.calls.length;
    expect(sessions).toHaveLength(0);
    await act(async () => mounted!.kit.press(fix));
    expect(executeAction).toHaveBeenCalledTimes(readsBeforeLaunch);
    expect(sessions).toEqual([expect.objectContaining({
      placement: { kind: 'exactTarget', serverId: 'server-main', ...workspaceTarget },
    })]);
    const { prompt } = sessions[0] as { prompt: string };
    expect(prompt).toContain('https://fathom.dev/integrations/linear');
    expect(prompt).not.toContain('https://fathom.dev/integrations/jira');
    expect(prompt).toMatch(/happier\.design/i);
    expect(prompt).toMatch(/Open Graph/i);
    expect(prompt).toContain('DESIGN.md');
    expect(prompt).toContain('og:image');
    expect(prompt).toMatch(/public asset URL/i);
  });

  it('shows a failed additional Audit source while keeping the findings from working sources', async () => {
    const site = sites.schema.parse({ ...SITES[0]!, gscProperty: null, gscConnectedAccountId: null });
    const crawlId = 'cloud-audit-sources';
    const unavailable = 'happier.fixture-broken-audit';
    const working = 'happier.fixture-working-audit';
    const runContributor = vi.fn(async (source: string) => {
      if (source === unavailable) throw new PluginError({ code: 'check_unavailable' });
      return { findings: [{ code: 'fixture_content_check', kind: 'review', severity: 'Warning',
        message: 'Fixture content check found an issue', urls: [site.baseUrl] }] };
    });
    const services = {
      storage: { account: { collection: () => ({ get: async () => ({ rowId: site.id, revision: 1, value: site }) }) } },
      growthPlacement: {
        async read() { return { revision: 1, placement: { kind: 'cloud' } }; },
        async listSiteRows(_siteId: string, kind: string) {
          if (kind === 'crawl') return [{ kind, id: crawlId, value: {
            header: { servingUrl: site.baseUrl, trigger: 'manual', startedAt: 1, finishedAt: 2 },
            summary: { state: 'succeeded', pagesTotal: 1, discovery: 'links',
              sitemapStatus: 'absent', truncated: false, graphObserved: true },
          } }];
          if (kind === 'crawlPage') return [{ kind, id: JSON.stringify([crawlId, site.baseUrl]), value: {
            crawlId, page: { url: site.baseUrl, statusCode: 200, robotsMeta: 'noindex', title: 'Docs',
              inSitemap: false, schemaTypes: [], jsonLd: 'absent', fetchedAt: 2,
              analysis: { canonicals: [], hreflang: [], edges: [], schemaIssues: [], emptyShell: false, contentDigest: null, fingerprint: null } },
          } }];
          return [];
        },
      },
      targetedContributions: { observeForSelf() {
        return { async readCurrent() {
          return { contributions: [unavailable, working].map((pluginId) => ({
            contributor: { pluginId }, operations: { audit: pluginId },
          })) };
        }, dispose() {} };
      } },
      actions: { executeAdmittedTargetedOperation: runContributor },
    } as unknown as PluginTestServicesFixture;
    const owner = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services });
    const boundary = handlers(false, []);
    try {
      mounted = await mountSeoSurface(renderSeoSurface, {
        ...boundary,
        async executeAction(call) {
          if (typeof call.action === 'object' && call.action.localId === SEO_ACTION_IDS.audit) {
            return owner.invokeAction(call.action.localId, call.input as JsonValue, {
              surface: 'ui', requesterAccount: { accountId: 'requester' },
            });
          }
          return boundary.executeAction(call);
        },
      }, { siteId: site.id });
      await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Audit' })));
      mounted.measure('seo-audit:stage', 1200);
      const builtIn = (await mounted.kit.getAllByRole('button')).find(({ name }) => name?.includes('Hidden from search'));
      expect(builtIn).toBeDefined();
      expect(runContributor).not.toHaveBeenCalled();
      await mounted.pressByName('Run additional audit checks');
      expect(runContributor.mock.calls.map(([source]) => source)).toEqual([unavailable, working]);
      expect(mounted.text()).toContain('Fixture content check found an issue');
      expect(mounted.text()).toContain('Hidden from search');
      expect(mounted.text()).toContain(unavailable);
      expect(mounted.text()).toMatch(/unavailable/i);
    } finally {
      await mounted?.dispose();
      mounted = undefined;
      await owner.dispose();
    }
  });

  it.each(['pending', 'different'] as const)(
    'shows the audited crawl coverage while the History listing is %s',
    async (historyState) => {
      const boundary = handlers(false, []);
      const pendingHistory = Promise.withResolvers<typeof history>();
      const audit = { ...AUDIT, crawl: {
        ...AUDIT.crawl!, crawlId: 'audited-crawl', pagesTotal: 3, pages2xx: 2, pagesNoindex: 1,
      }, findings: AUDIT.findings.slice(0, 1) };
      mounted = await mountSeoSurface(renderSeoSurface, {
        ...boundary,
        executeAction(call) {
          if (typeof call.action === 'object' && call.action.localId === SEO_ACTION_IDS.audit) return json(audit);
          return boundary.executeAction(call);
        },
        readResource(call) {
          if (typeof call.resource === 'object' && 'localId' in call.resource &&
              call.resource.localId === SEO_HISTORY_RESOURCE.localId && historyState === 'pending') {
            return pendingHistory.promise;
          }
          return boundary.readResource(call);
        },
      }, { siteId: 'site-fathom' });
      await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Audit' })));

      const coverage = () => mounted?.byTestId('seo-link-graph')?.textContent;
      await vi.waitFor(() => expect(coverage()).toMatch(/\b3 pages\b/));
      expect(mounted.byTestId('seo-audit-tab')?.textContent).toMatch(/\b3 pages\b/);
    },
  );

  it('shows the harvested image in the mounted audit preview', async () => {
    const boundary = handlers(false, []);
    const ogImage = 'https://fathom.dev/share.png';
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) =>
      (call.action as { localId?: string }).localId === SEO_ACTION_IDS.pagesList
        ? json({ items: [{ ...CARD_PAGES[0], ogImage }], nextCursor: null }) : boundary.executeAction(call));
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Audit' })));
    mounted.measure('seo-audit:stage', 1200);
    const issue = (await mounted.kit.getAllByRole('button')).find(({ name }) => name?.includes('No social card'));
    expect(issue).toBeDefined();
    await act(async () => mounted!.kit.press(issue!));
    await vi.waitFor(() => expect(document.querySelector(`img[src="${ogImage}"]`)).not.toBeNull());
    const reads = executeAction.mock.calls.map(([call]) => call)
      .filter(call => (call.action as { localId?: string }).localId === SEO_ACTION_IDS.pagesList);
    expect(reads).toHaveLength(1);
    expect(reads[0]?.input).toEqual(expect.objectContaining({
      urls: [...new Set(AUDIT.findings.filter(finding => finding.code === 'missing_og_card').flatMap(finding => finding.urls))],
    }));
  });

  it('browses registry playbooks, installs one and opens a session to add a URL', async () => {
    const sessions: unknown[] = [];
    const boundary = handlers(false, sessions);
    const sourceId = 'plugin:happier.seo:playbooks';
    const itemId = 'content-audit';
    let installed = false;
    const firstInstall = Promise.withResolvers<never>();
    const install = vi.fn(async (_input: unknown) => {
      installed = true;
      return { skillIds: ['skill-content-audit'], includedInSessionId: null };
    }).mockImplementationOnce(() => firstInstall.promise);
    const readCatalog = vi.fn(async () => json({ pages: [{
      sourceId, status: { state: 'ok', fetchedAt: NOW }, total: 1, nextCursor: null,
      items: [{ kind: 'skill', sourceId, itemId, title: 'Content audit', version: 'v1' }],
    }] })).mockRejectedValueOnce(new PluginError({ code: 'registry_unreachable' }));
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      if (call.action === 'registries.sources.list') return json({ sources: [{ id: sourceId, title: 'Editorial playbooks' }] });
      if (call.action === 'registries.items.list') return readCatalog();
      if (call.action === 'skills.list') return json({ items: installed ? [{
        skillId: 'skill-content-audit', provenance: { kind: 'registry', registry: { sourceId, itemId } },
      }] : [], revision: 'library-revision' });
      if (call.action === 'skills.install') return json(await install(call.input));
      return boundary.executeAction(call);
    });
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction },
    );
    await settle(mounted, '11.7k');
    await act(async () => {
      await mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' }));
    });
    await settle(mounted, 'Editorial playbooks');
    expect(mounted.text()).toContain('Editorial playbooks');
    expect(mounted.text()).toContain('Some playbooks could not be read');
    await mounted.pressByName('Retry');
    await mounted.pressByName('Install Content audit');
    const busy = document.querySelector('[aria-label="Install Content audit"]');
    expect(busy?.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      firstInstall.reject(new PluginError({ code: 'registry_unreachable', message: 'Registry is offline' }));
    });
    expect(mounted.text()).toContain('Registry is offline');
    await mounted.pressByName('Install Content audit');
    expect(install).toHaveBeenCalledWith({ source: { kind: 'registry', sourceId, itemId, version: 'v1' } });
    await mounted.getByRole('button', { name: 'Run Content audit with agent' });
    expect(readCatalog).toHaveBeenCalledTimes(2);
    await mounted.pressByName('Add URL');
    expect(sessions).toEqual([expect.objectContaining({ prompt: expect.stringContaining('skills.install') })]);
  });

  it.each([true, false])('reads newly committed crawl history once, with watch support %s', async (live) => {
    const boundary = handlers(false, []);
    let content = { ...history, digest: `sha256:${'a'.repeat(64)}` };
    const readResource = vi.fn(() => content);
    const executeAction = vi.fn(async (call: { action: unknown }) => {
      const localId = (call.action as { localId: string }).localId;
      if (localId === SEO_ACTION_IDS.gscSync) {
        content = { ...content, digest: `sha256:${'c'.repeat(64)}`, bytes: new TextEncoder().encode(JSON.stringify({
          items: [{ ...CRAWLS[0], crawlId: 'new-crawl', state: 'succeeded', pagesTotal: 777 }, ...CRAWLS],
          searchSyncedAt: NOW + 1,
        })) };
        if (live) mounted!.kit.invalidateResource(SEO_HISTORY_RESOURCE, content.digest);
        return { latestFinalDate: REPORT.latestFinalDate };
      }
      if (localId !== SEO_ACTION_IDS.crawlRun) return boundary.executeAction(call);
      content = {
        ...content, digest: `sha256:${'b'.repeat(64)}`,
        bytes: new TextEncoder().encode(JSON.stringify({
          items: [{ ...CRAWLS[0], crawlId: 'new-crawl', state: 'succeeded', pagesTotal: 777 }, ...CRAWLS],
          searchSyncedAt: NOW,
        })),
      };
      if (live) mounted!.kit.invalidateResource(SEO_HISTORY_RESOURCE, content.digest);
      return { crawlId: 'new-crawl', state: 'succeeded' };
    });
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction, readResource, ...(live ? { watchResource: () => ({ digest: content.digest }) } : {}) },
    );
    await settle(mounted, '11.7k');
    expect(mounted.text()).toContain('11.7k');
    const initialReads = readResource.mock.calls.length;
    await mounted.pressByName('Crawl now');
    await settle(mounted, '777 pages');
    expect(mounted.text()).toContain('777 pages');
    expect(readResource.mock.calls.length - initialReads).toBe(1);
    for (const localId of [SEO_ACTION_IDS.gscReport, SEO_ACTION_IDS.audit]) {
      expect(executeAction.mock.calls.filter(([call]) => (call.action as { localId: string }).localId === localId)).toHaveLength(2);
    }
    await selectSiteAction(mounted, 'Sync Search Console now');
    await vi.waitFor(() => expect(readResource.mock.calls.length - initialReads).toBe(2));
    expect(executeAction.mock.calls.filter(([call]) =>
      (call.action as { localId: string }).localId === SEO_ACTION_IDS.audit)).toHaveLength(3);
  });

  it('shows the crawl refusal when a site has no crawl history', async () => {
    const boundary = handlers(false, []);
    const cause = new PluginError({
      code: 'seo_history_machine_unavailable',
      message: 'The site history Machine is unavailable',
    });
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      {
        ...boundary,
        readResource: () => ({ ...history, bytes: new TextEncoder().encode(JSON.stringify({ items: [], searchSyncedAt: NOW })) }),
        executeAction: (call) => {
          if (typeof call.action === 'object' && call.action.localId === SEO_ACTION_IDS.crawlRun) throw cause;
          return boundary.executeAction(call);
        },
      },
    );
    await mounted.pressByName('Crawl now');
    await settle(mounted, cause.message);
    expect(mounted.text()).toContain(cause.message);
  });

  it('says a failed read and a failed Action in the words of the App, with the original sentence as detail', async () => {
    const boundary = handlers(false, []);
    const presentActionFailure = async ({ failure }: { failure: unknown }) => {
      const { errorCode, message } = failure as { errorCode: string; message?: string };
      return { reason: `Übersetzt: ${errorCode}`, nextStep: null, technicalDetails: [
        ...(message ? [{ key: 'message', label: 'Grund', value: message }] : []), { key: 'code', label: 'Code', value: errorCode }] };
    };
    const executeAction = async (call: { action: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.crawlRun) throw new PluginError({ code: 'placement_conflict' });
      if (localId === SEO_ACTION_IDS.gscReport) throw new PluginError({ code: 'gsc_access_denied', message: 'Google refused owner.example.' });
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction, presentActionFailure }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await settle(mounted, 'Übersetzt: gsc_access_denied');
    expect(mounted.text()).toContain('Search history could not be read');
    expect(mounted.text()).toContain('Übersetzt: gsc_access_denied');
    await mounted.pressByName('Details');
    expect(mounted.text()).toContain('Grund: Google refused owner.example.');
    await mounted.pressByName('Crawl now');
    await settle(mounted, 'Übersetzt: placement_conflict');
    expect(mounted.text()).toContain('Übersetzt: placement_conflict');
  });

  it('refreshes the SEO reads only for the published crawl facts they use', async () => {
    const boundary = handlers(false, []);
    let content = history;
    const executeAction = vi.fn(boundary.executeAction);
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction, readResource: () => content,
        watchResource: () => ({ digest: content.digest }) },
    );
    const requestCount = (id: string) => executeAction.mock.calls.filter(([call]) =>
      (call.action as { localId: string }).localId === id).length;
    const previous = CRAWLS[0]!;
    const failed = { ...previous, crawlId: 'failed-crawl', deploymentId: null,
      startedAt: previous.startedAt + 3, state: 'failed' as const };
    const completed = { ...previous, crawlId: 'completed-crawl', deploymentId: null,
      startedAt: previous.startedAt + 1, pagesTotal: 777 };
    const deployed = { ...failed, crawlId: 'deployment-crawl', deploymentId: 'new-deploy',
      startedAt: previous.startedAt + 2 };
    const publish = async (revision: string, items: typeof CRAWLS) => {
      content = { ...history, digest: `sha256:${revision.repeat(64)}`,
        bytes: new TextEncoder().encode(JSON.stringify({ items, searchSyncedAt: NOW })) };
      await act(async () => mounted!.kit.invalidateResource(SEO_HISTORY_RESOURCE, content.digest));
    };

    await vi.waitFor(() => {
      expect(requestCount(SEO_ACTION_IDS.audit)).toBe(1);
      expect(requestCount(SEO_ACTION_IDS.gscReport)).toBe(1);
    });
    await publish('b', [failed, ...CRAWLS]);
    await settle(mounted, 'Crawl failed');
    expect(mounted.text()).toContain('Crawl failed');
    expect.soft(requestCount(SEO_ACTION_IDS.audit)).toBe(1);
    const reportsAfterFailure = requestCount(SEO_ACTION_IDS.gscReport);
    expect.soft(reportsAfterFailure).toBe(1);

    // An earlier-started crawl finished successfully while the failed attempt stays at the head.
    await publish('c', [failed, completed, ...CRAWLS]);
    await settle(mounted, '777 pages');
    expect(mounted.text()).toContain('777 pages');
    expect.soft(requestCount(SEO_ACTION_IDS.audit)).toBe(2);
    expect.soft(requestCount(SEO_ACTION_IDS.gscReport) - reportsAfterFailure).toBe(1);

    const reportsAfterSuccess = requestCount(SEO_ACTION_IDS.gscReport);
    await publish('d', [failed, deployed, completed, ...CRAWLS]);
    await vi.waitFor(() => expect(requestCount(SEO_ACTION_IDS.gscReport) - reportsAfterSuccess).toBe(1));
    expect(requestCount(SEO_ACTION_IDS.audit)).toBe(2);
  });

  it('loads one report and one audit when the delayed first history is empty', async () => {
    const boundary = handlers(false, []);
    const readHistory = Promise.withResolvers<typeof history>();
    const executeAction = vi.fn(async (call: { action: unknown }) => {
      const { localId } = call.action as { localId: string };
      if (localId === SEO_ACTION_IDS.audit) return json({ crawl: null, findings: [], extensions: [], sourceErrors: [] });
      if (localId === SEO_ACTION_IDS.gscReport) return json({ ...REPORT, daily: [], latestFinalDate: null, deploys: [] });
      return boundary.executeAction(call);
    });
    const readResource = vi.fn(() => readHistory.promise);
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction, readResource } as never,
    );
    await settle(mounted, 'fathom.dev');
    expect(mounted.text()).toContain('fathom.dev');
    expect(readResource).toHaveBeenCalledTimes(1);
    const count = (localId: string) => executeAction.mock.calls.filter(([call]) =>
      (call.action as { localId: string }).localId === localId).length;
    expect.soft(count(SEO_ACTION_IDS.gscReport)).toBe(1);
    expect.soft(count(SEO_ACTION_IDS.audit)).toBe(1);
    await act(async () => {
      const bytes = new TextEncoder().encode(JSON.stringify({ items: [], searchSyncedAt: null }));
      readHistory.resolve({ ...history, bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) });
    });
    for (const localId of [SEO_ACTION_IDS.gscReport, SEO_ACTION_IDS.audit]) {
      expect(count(localId)).toBe(1);
    }
  });

  it('reconciles early Report, filtered Report and Audit with a newer first History snapshot', async () => {
    const boundary = handlers(false, []);
    const readHistory = Promise.withResolvers<typeof history>();
    let committed = false;
    const audit = vi.fn(() => committed ? json(AUDIT) : json({ crawl: null, findings: [], extensions: [], sourceErrors: [] }));
    const report = vi.fn((_device?: string) => committed ? json(REPORT)
      : json({ ...REPORT, daily: [], latestFinalDate: null, deploys: [] }));
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId: string };
      if (localId === SEO_ACTION_IDS.audit) return audit();
      if (localId === SEO_ACTION_IDS.gscReport) return report((call.input as { device?: string }).device);
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction, readResource: () => readHistory.promise },
      { siteId: 'site-fathom' });
    await settle(mounted, 'fathom.dev');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('radio', { name: 'Mobile' })));
    expect(report.mock.calls).toEqual([[undefined], ['mobile']]);
    expect(audit).toHaveBeenCalledOnce();
    expect(mounted.text()).not.toContain('11.7k');

    await act(async () => {
      committed = true;
      readHistory.resolve(history);
    });
    await settle(mounted, '11.7k');
    expect.soft(mounted.text()).toContain('11.7k');
    expect.soft(mounted.text()).toContain('Fix 3 critical with agent');
    expect.soft(report.mock.calls).toEqual([[undefined], ['mobile'], [undefined], ['mobile']]);
    expect(audit).toHaveBeenCalledTimes(2);
  }, 30000);

  it('reads the site, its history and audit, and asks the agent for the critical fix', async () => {
    const sessions: unknown[] = [];
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      handlers(false, sessions) as never,
    );
    await settle(mounted, '11.7k');
    const text = mounted.text();
    for (const fact of [
      'fathom.dev',
      'History on dev-box-2',
      'Search Console through 29 Nov',
      '11.7k',
      '462k',
      '398',
    ])
      expect(text).toContain(fact);
    await mounted.pressByName('Fix 3 critical with agent');
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ prompt: expect.stringContaining('seo-regressions'), skills: ['seo-regressions'] });
  });

  it('uses the rail site result without listing sites again', async () => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(boundary.executeAction);
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction, readResource: ({ input }) => {
      expect(input).toEqual({ siteId: 'site-fathom' });
      return history;
    } }, {});
    await settle(mounted, '11.7k');
    expect(mounted.text()).toContain('11.7k');
    expect(executeAction.mock.calls.filter(([call]) =>
      (call.action as { localId: string }).localId === SEO_ACTION_IDS.sitesList)).toHaveLength(1);
  });

  it('reuses unchanged history when reopening a previously viewed site', async () => {
    const [first, second] = SITES;
    const perSite = (siteId: string, pagesTotal: number) => {
      const bytes = new TextEncoder().encode(JSON.stringify({ items: [{ ...CRAWLS[0], siteId, pagesTotal }], searchSyncedAt: NOW }));
      return { ...history, bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
    };
    const snapshots = new Map([[first!.id, perSite(first!.id, 121)], [second!.id, perSite(second!.id, 262)]]);
    let selected = first!.id;
    const operand = (input: unknown) => (input as { siteId?: string } | undefined)?.siteId ?? selected;
    const calls: string[] = [];
    const watches: { siteId: string; signal: AbortSignal }[] = [];
    mounted = await mountSeoSurface(renderSeoSurface, { ...handlers(false, []),
      readResource({ input }) {
        const siteId = operand(input);
        calls.push(siteId);
        return snapshots.get(siteId)!;
      },
      watchResource({ resource, input, signal }) {
        if (typeof resource === 'object' && 'localId' in resource && resource.localId !== SEO_HISTORY_RESOURCE.localId) return {};
        const siteId = operand(input);
        watches.push({ siteId, signal });
        return { digest: snapshots.get(siteId)!.digest };
      },
    }, { siteId: selected });
    await settle(mounted, '121 pages');
    expect(mounted.text()).toContain('121 pages');
    selected = second!.id;
    await act(async () => mounted!.kit.updateLaunchInput({ siteId: selected }));
    await settle(mounted, '262 pages');
    expect.soft(mounted.text()).toContain('262 pages');
    expect.soft(watches[0]?.signal.aborted).toBe(true);
    selected = first!.id;
    await act(async () => mounted!.kit.updateLaunchInput({ siteId: selected }));
    await settle(mounted, '121 pages');
    expect(mounted.text()).toContain('121 pages');
    expect(watches.map(watch => watch.siteId)).toEqual([first!.id, second!.id, first!.id]);
    expect(watches.map(watch => watch.signal.aborted)).toEqual([true, true, false]);
    expect(calls).toEqual([first!.id, second!.id]);
  });

  it('loads the report and audit while the machine label is pending', async () => {
    const boundary = handlers(false, []);
    const { id: siteId, serverId, homeMachineId: machineId } = SITES[0]!;
    const label = Promise.withResolvers<Awaited<ReturnType<typeof boundary.readMachineDisplayName>>>();
    const readMachineDisplayName = vi.fn(() => label.promise);
    // Hold History separately so its initial reconciliation cannot affect the Machine label check.
    const readHistory = Promise.withResolvers<typeof history>();
    const executeAction = vi.fn((call: PluginUiTestkitExecuteActionInput) => boundary.executeAction(call));
    mounted = await mountSeo(() => <SeoSiteSurface siteId={siteId} now={NOW} />,
      { ...boundary, readMachineDisplayName, executeAction, readResource: () => readHistory.promise });
    await settle(mounted, 'Fix 3 critical with agent');
    expect(mounted.text()).toContain('11.7k');
    expect(mounted.text()).toContain('Fix 3 critical with agent');
    expect(mounted.text()).toContain('History on its home Machine');
    const reads = (localId: string) => executeAction.mock.calls.flatMap(([{ action, input }]) =>
      typeof action === 'object' && 'localId' in action && action.localId === localId ? [{ action, input }] : []);
    for (const localId of [SEO_ACTION_IDS.gscReport, SEO_ACTION_IDS.audit]) {
      expect(reads(localId)).toEqual([{ action: { pluginId: SEO_PLUGIN_ID, localId }, input: { siteId } }]);
    }

    await act(async () => { label.resolve(await boundary.readMachineDisplayName()); });
    await settle(mounted, 'History on dev-box-2');
    expect(mounted.text()).toContain('History on dev-box-2');
    expect(readMachineDisplayName).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ request: { serverId, machineId } }));
    for (const localId of [SEO_ACTION_IDS.gscReport, SEO_ACTION_IDS.audit]) {
      expect(reads(localId)).toHaveLength(1);
    }
  });

  it('calls a Site clean only after a crawl', async () => {
    const boundary = handlers(false, []);
    let crawl: unknown = null;
    mounted = await mountSeo(() => <SeoSiteSurface siteId="site-fathom" now={NOW} />, {
      ...boundary,
      readResource: () => ({ ...history, bytes: new TextEncoder().encode(JSON.stringify({ items: crawl ? CRAWLS : [], searchSyncedAt: NOW })) }),
      executeAction: async (call: { action: unknown }) => (call.action as { localId?: string }).localId === SEO_ACTION_IDS.audit
        ? json({ ...AUDIT, crawl, findings: [], extensions: [] }) : boundary.executeAction(call),
    } as never);
    await settle(mounted, 'Site health');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Audit' })));
    await settle(mounted, 'No finished crawl yet.');
    expect(mounted.byTestId('seo-audit-tab')?.textContent).toContain('No finished crawl yet.');
    expect(mounted.text()).not.toContain('Every page reads well');

    crawl = AUDIT.crawl;
    await mounted.dispose();
    mounted = await mountSeo(() => <SeoSiteSurface siteId="site-fathom" now={NOW} />, {
      ...boundary, executeAction: async (call: { action: unknown }) => (call.action as { localId?: string }).localId === SEO_ACTION_IDS.audit
        ? json({ ...AUDIT, crawl, findings: [], extensions: [] }) : boundary.executeAction(call),
    } as never);
    await settle(mounted, 'Site health');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Audit' })));
    await settle(mounted, 'Every page reads well');
    expect(mounted.text()).toContain('No issues. Every page reads well.');
  });

  it('says the history Machine is offline instead of drawing an empty chart', async () => {
    const boundary = handlers(true, []);
    const removeRequests: unknown[] = [];
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.siteRemove) {
        removeRequests.push(call.input);
        return json({ removed: true });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction } as never,
    );
    await settle(mounted, 'currently offline');
    const text = mounted.text();
    const recovery = 'History lives on dev-box-2, currently offline.';
    expect(text).toContain(recovery);
    expect(text.indexOf(recovery)).toBeLessThan(text.indexOf('Impressions'));
    expect(text).not.toContain('11.7k');
    expect(
      await mounted.queryByRole('button', { name: 'Crawl now' }),
    ).toBeUndefined();

    await mounted.pressByName('More site actions');
    const removeAction = await mounted.getByRole('menuitem', { name: 'Remove site' });
    expect(removeAction.state?.disabled).not.toBe(true);
    await act(async () => mounted!.kit.press(removeAction));
    expect(removeRequests).toEqual([{ siteId: 'site-fathom' }]);
  });

  it('never says there was no crawl while the finished crawl is being read or could not be read', async () => {
    const boundary = handlers(false, []);
    let failAudit!: () => void;
    let recovered = false;
    const firstRead = new Promise<never>((_, reject) => {
      failAudit = () => reject(new PluginError({ code: 'machine_rpc_timeout' }));
    });
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction: async (call: { action: unknown }) => {
        if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.audit && !recovered) return firstRead;
        return boundary.executeAction(call);
      } } as never,
    );
    await settle(mounted, 'Site health');
    const health = () => mounted!.byTestId('seo-site-health')?.textContent;
    expect(mounted.byTestId('seo-site-health')?.querySelector('[aria-label="Reading the latest crawl"]')).not.toBeNull();
    expect(health()).not.toContain('No finished crawl yet');
    // This site has no Environment, so no deploy starts a crawl.
    expect(mounted.byTestId('seo-crawls')?.textContent).not.toContain('Each deploy starts a crawl.');

    await act(async () => failAudit());
    await settle(mounted, 'The latest crawl could not be read');
    expect(health()).toContain('The latest crawl could not be read');
    expect(health()).not.toContain('No finished crawl yet');
    recovered = true;
    await mounted.pressByName('Retry');
    await settle(mounted, 'indexable');
    expect(health()).toContain('indexable');
  });

  it('shows the placed Cloud GSC report when the history Machine is offline', async () => {
    const boundary = handlers(true, []);
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction: async (call: { action: unknown }) => {
        const localId = typeof call.action === 'object' && call.action !== null && 'localId' in call.action
          ? String(call.action.localId) : '';
        if (localId === SEO_ACTION_IDS.gscReport) return json(REPORT);
        return boundary.executeAction(call);
      } } as never,
    );
    await settle(mounted, '11.7k');
    expect(mounted.text()).toContain('11.7k');
    expect(mounted.byTestId('seo-overview-chart')).not.toBeNull();
    const text = mounted.text();
    const recovery = 'Crawl history lives on dev-box-2, currently offline.';
    expect(text).toContain(recovery);
    expect(text.indexOf(recovery)).toBeLessThan(text.indexOf('Crawls and deploys'));
    expect(mounted.byTestId('seo-site-health')?.textContent).toContain('Shown when dev-box-2 is online.');
    expect(mounted.byTestId('seo-site-health')?.textContent).not.toContain('No finished crawl yet');
    expect(await mounted.queryByRole('button', { name: 'Re-crawl' })).toBeUndefined();
  });

  it('shows a Cloud Site\u2019s crawls while its Machine is offline', async () => {
    const boundary = handlers(true, []);
    mounted = await mountSeo(
      () => <SeoSiteSurface siteId="site-fathom" now={NOW} />,
      { ...boundary, executeAction: async (call: { action: unknown }) => {
        const localId = typeof call.action === 'object' && call.action !== null && 'localId' in call.action
          ? String(call.action.localId) : '';
        if (localId === SEO_ACTION_IDS.gscReport) return json(REPORT);
        if (localId === SEO_ACTION_IDS.audit) return json(AUDIT);
        if (localId === SEO_ACTION_IDS.crawlsList) return json({ items: CRAWLS, searchSyncedAt: null });
        return boundary.executeAction(call);
      } } as never,
    );
    await settle(mounted, 'From the crawl of');
    expect(mounted.byTestId('seo-site-health')?.textContent).toContain('From the crawl of');
    expect(mounted.text()).not.toContain('currently offline');
  });

  it('opens direct site setup when Growth opens from the rail with no sites yet', async () => {
    mounted = await mountSeoSurface(
      renderSeoSurface,
      {
        executeAction: ({ action }) => {
          if (typeof action === 'object' && action.localId === SEO_ACTION_IDS.sitesList) return { items: [] };
          if (action === 'action.options.resolve') return {
            actionId: null, fieldPath: null, optionsSourceId: 'host-input:machine', options: [],
          };
          throw new Error(`unexpected ${JSON.stringify(action)}`);
        },
      },
      {},
    );
    await settle(mounted, 'See how search finds your site');
    expect(mounted.text()).toContain('Add a site');
    await mounted.pressByName('Add a site');
    await mounted.getByRole('textbox', { name: 'Site name' });
    await mounted.getByRole('textbox', { name: 'Site URL' });
    // Every field says what it is on screen, not only to assistive technology (owned-audit G2).
    await settle(mounted, 'History Machine');
    const visible = [...document.querySelectorAll<HTMLElement>('[data-testid="seo-site-form"] div[dir="auto"]')]
      .filter(node => node.children.length === 0).map(node => node.textContent);
    for (const label of ['Site URL', 'Site name', 'History Machine', 'Project directory', 'Search Console property', 'IndexNow key']) {
      expect(visible).toContain(label);
    }
    // The first-run page stays behind the sheet, and the disabled primary says what it waits on.
    expect(mounted.text()).toContain('See how search finds your site');
    expect(mounted.text()).toContain('Name the site to add it.');
    await mounted.getByRole('button', { name: 'Add site', state: { disabled: true } });
  });
  it('opens the Add Site form at once when another page asked for a new Site', async () => {
    mounted = await mountSeoSurface(renderSeoSurface, {
      executeAction: ({ action }) => {
        if (typeof action === 'object' && action.localId === SEO_ACTION_IDS.sitesList) return { items: [] };
        if (action === 'action.options.resolve') return {
          actionId: null, fieldPath: null, optionsSourceId: 'host-input:machine', options: [],
        };
        throw new Error(`unexpected ${JSON.stringify(action)}`);
      },
    }, { view: 'addSite' });
    await mounted.getByRole('textbox', { name: 'Site URL' });
  });
  it('opens Machine setup once and lets the Add Site form pick the Machine after it appears', async () => {
    const machine = { label: 'New History Machine', value: { serverId: 'home', machineId: 'new-machine' } };
    const options = vi.fn().mockReturnValueOnce([]).mockReturnValueOnce([machine]);
    const openMachineSetup = vi.fn();
    mounted = await mountSeoSurface(renderSeoSurface, {
      readResource: () => {
        const bytes = new TextEncoder().encode(JSON.stringify({ items: [] }));
        return { contentType: 'application/json', bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
      },
      async executeAction({ action, input }) {
        if (typeof action === 'object' && action.localId === SEO_ACTION_IDS.sitesList) return { items: [] };
        if (action === 'action.options.resolve') return { actionId: null, fieldPath: null,
          optionsSourceId: 'host-input:machine', options: options() };
        if (action === 'workspace.tabs.open') { openMachineSetup(input); return json({ ok: true }); }
        throw new Error(`unexpected ${JSON.stringify(action)}`);
      },
    }, {});
    await mounted.pressByName('Add a site');
    await act(async () => {
      const field = document.querySelector<HTMLInputElement>('input[aria-label="Site name"]');
      expect(field).not.toBeNull();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Recovery draft');
      field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    await mounted.pressByName('Add a machine');
    expect(openMachineSetup).toHaveBeenCalledExactlyOnceWith({ href: '/settings/machines/add' });
    expect(options).toHaveBeenCalledOnce();
    await mounted.pressByName('Refresh machines');
    expect(await mounted.getByRole('textbox', { name: 'Site name' })).toHaveProperty('value', 'Recovery draft');
    expect(options).toHaveBeenCalledTimes(2);
    // The only Machine is the choice already.
    expect(await mounted.getByRole('button', { name: `History Machine: ${machine.label}` })).toBeDefined();
  });
  it('enrolls the chosen Environment for deploy crawling when a fresh Site is saved', async () => {
    const serverId = 'home';
    const machineId = 'growth-machine';
    const environment = { id: 'preview', title: 'Preview', projectSourceName: 'Site project' };
    const otherEnvironment = { id: 'production', title: 'Production', projectSourceName: 'Site project' };
    const event = DEPLOYMENT_RECEIPT_EVENT_REFS_V1.succeeded;
    const setupAction = { ...event, localId: 'deployment-succeeded/setup' };
    const materializationRef = { machineId, materializationId: 'fixture', pluginId: event.pluginId };
    const executionOrigin = { serverIdentityId: 'sid_fixture', sourceRef: { machineId, pluginId: event.pluginId,
      sourceCustody: { kind: 'development', registeredRootId: 'fixture' } } };
    const listEvents = vi.fn(async () => ({ machineId, events: [{ event: { identity: event },
      setupAction: { identity: setupAction }, observationBinding: { executionOrigin, materializationRef } }] }));
    const setup = vi.fn(async (_reference: unknown, input: unknown, _options: unknown) => ({
      result: { v: 1, sourceContractVersion: 1, sourceInstanceId: 'environment:preview', displayLabel: 'Preview',
        sourceConfig: { ...(input as object), observingSince: 1 } }, executionOrigin,
    }));
    const enroll = vi.fn(async (_input: unknown) => ({ set: { automationId: 'crawl-preview' }, triggerId: 'deploy-preview' }));
    const store = vi.fn(async (value: ReturnType<typeof sites.schema.parse>) => ({ rowId: value.id, revision: 1, value }));
    // Account persistence and the external workflow service are the two boundaries of the registered Action.
    const services = { storage: { account: { collection: (definition: { id: string }) => {
      expect(definition.id).toBe(sites.id);
      return { put: store };
    } } }, growthPlacement: { async read() { return null; } }, actions: {
      executeWithExecutionOrigin: setup,
      async execute(action: string, input: unknown) {
        if (action === 'workflow.events.list') return listEvents();
        if (action === 'workflow.trigger.add') return enroll(input);
        throw new Error(`unexpected host Action: ${action}`);
      },
    } } as unknown as PluginTestServicesFixture;
    const owner = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services });
    const actionLists = vi.fn(() => json({
      ok: true, items: [environment, otherEnvironment].map(({ id }) => ({ id, projectSourceId: 'site-project' })),
      nextCursor: null, projectSources: [{ id: 'site-project', name: 'Site project' }],
    }));
    const environmentReads = vi.fn(() => {
      const bytes = new TextEncoder().encode(JSON.stringify({
        items: [environment, otherEnvironment].map(({ id, ...titles }) => ({ environment: { id }, ...titles })),
      }));
      return { contentType: 'application/json', bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
    });
    const openSurface = vi.fn(async () => {});
    try {
      mounted = await mountSeoSurface(renderSeoSurface, {
        openSurface,
        async readResource({ resource }) {
          expect(resource).toEqual({ hostRead: 'deployments.environments.list', input: { serverId } });
          return environmentReads();
        },
        executeAction: async call => {
          if (typeof call.action === 'object' && call.action.localId === SEO_ACTION_IDS.sitesList) {
            return json({ items: [], nextCursor: null });
          }
          if (call.action === 'action.options.resolve') return {
            actionId: null, fieldPath: null, optionsSourceId: 'host-input:machine',
            options: [{ value: { serverId, machineId }, label: 'Growth Machine' }],
          };
          if (call.action === 'deployments.environments.list') {
            expect(call.input).toMatchObject({ serverId });
            return actionLists();
          }
          if (typeof call.action === 'object' && call.action.localId === SEO_ACTION_IDS.siteSave) {
            return owner.invokeAction(call.action.localId, call.input as JsonValue, {
              surface: 'ui', chosenMachine: { machineId, installationId: 'fixture' },
            });
          }
          throw new Error(`unexpected ${JSON.stringify(call.action)}`);
        },
      }, {});
      await settle(mounted, 'See how search finds your site');
      expect(mounted.text()).toContain('See how search finds your site');
      await mounted.pressByName('Add a site');
      await act(async () => {
        for (const [label, value] of [['Site name', 'New project'], ['Site URL', 'https://example.com/']]) {
          const field = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
          expect(field).not.toBeNull();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
          field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
        }
      });
      await vi.waitFor(() => expect(mounted!.text()).toContain('Deployment Environment'));
      await mounted.pressByName('Deployment Environment: None');
      await act(async () => {
        const destinations = (await mounted!.kit.getAllByRole('menuitemradio')).filter(item => item.name !== 'None');
        expect.soft(destinations.map(item => item.name)).toEqual(['Site project · Preview', 'Site project · Production']);
        expect(destinations).toHaveLength(2);
        await mounted!.kit.press(destinations[0]!);
      });
      // The switch says what it does to people who see it, not only to a screen reader.
      expect.soft(mounted.text()).toContain('Crawl after each deploy');
      await act(async () => mounted!.kit.press(await mounted!.getByRole('switch', { name: 'Crawl after each deploy' })));
      expect.soft(await mounted.queryByRole('button', { name: 'Add site', state: { disabled: true } })).toBeUndefined();
      expect.soft(environmentReads).toHaveBeenCalledOnce();
      expect.soft(actionLists).not.toHaveBeenCalled();
      await act(async () => {
        const field = document.querySelector<HTMLInputElement>('input[aria-label="Project directory"]');
        expect(field).not.toBeNull();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '/work/site');
        field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
      });
      await act(async () => mounted!.kit.press(await mounted!.getByRole('switch', { name: 'Sync Search Console daily' })));
      expect(mounted.text()).toContain('Choose a Search Console account and enter its property to sync daily.');
      await mounted.getByRole('button', { name: 'Add site', state: { disabled: true } });
      await act(async () => mounted!.kit.press(await mounted!.getByRole('switch', { name: 'Sync Search Console daily' })));
      expect(store).not.toHaveBeenCalled();
      expect(listEvents).not.toHaveBeenCalled();
      expect(setup).not.toHaveBeenCalled();
      expect(enroll).not.toHaveBeenCalled();
      await mounted.pressByName('Add site');
      await vi.waitFor(() => expect(openSurface).toHaveBeenCalledOnce());
      expect(listEvents).toHaveBeenCalledOnce();
      expect(setup).toHaveBeenCalledExactlyOnceWith(setupAction,
        { v: 1, serverId, environmentId: environment.id }, expect.objectContaining({ expectedExecutionOrigin: executionOrigin }));
      expect(enroll).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        project: { machineId, directory: '/work/site' },
        inputs: expect.objectContaining({ siteId: store.mock.calls[0]?.[0].id, serverId, environmentId: environment.id }),
        trigger: expect.objectContaining({ kind: 'pluginEvent', eventRef: event, sourceInstanceId: 'environment:preview' }),
      }));
      expect(store).toHaveBeenCalledWith(expect.objectContaining({ serverId, homeMachineId: machineId,
        environmentId: environment.id, crawlAfterDeploy: true, workspaceTarget: { machineId, directory: '/work/site' },
        workflowTriggers: { deploy: { automationId: 'crawl-preview', triggerId: 'deploy-preview', placementKind: 'machine' } },
      }), expect.objectContaining({ expectedRevision: 'absent' }));
      expect(store).toHaveBeenCalledOnce();
    } finally { await owner.dispose(); }
  });
});

describe('the Growth v2 tabs on the mounted site page', () => {
  it('saves one Cloud deploy review for the selected site only after choosing a cadence', async () => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, conversionGoalEvent: 'signup' };
    const project = { machineId: site.homeMachineId, directory: '/workspace/fathom' };
    const workflow = 'plugin:happier.seo/seo-deploy-impact-learning';
    const automationId = 'c4a23ed2-290c-4c8f-b7e8-0e91b6f5c2a8';
    const trigger = { kind: 'schedule', enabled: true,
      schedule: { kind: 'interval', everyMs: 14 * 86_400_000, scheduleExpr: null, timezone: null } };
    let saved: unknown;
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      switch (call.action) {
        case 'account.plan.get':
          return json({ offers: { plans: [] } });
        case 'workflow.trigger.list':
          return json({ sets: saved ? [saved] : [] });
        case 'workflow.run.list':
          return json({ runs: [] });
        case 'workflow.trigger.add':
          saved = { automationId, revision: 1, hostedWorkflow: true, health: 'available', enabled: true,
            placements: [], target: { kind: 'workflow', ref: workflow }, context: { inputs: { siteId: site.id } },
            triggers: [{ ...trigger, id: '36a75a81-2495-4def-bf85-ae0297ab7332', revision: 1,
              nextRunAt: NOW + trigger.schedule.everyMs, createdAt: NOW, updatedAt: NOW }] };
          return json({ set: saved });
        default: {
          const { localId } = call.action as { localId?: string };
          if (localId === SEO_ACTION_IDS.sitesList) return json({
            items: [{ ...site, workspaceTarget: project }, ...SITES.slice(1)], nextCursor: null,
          });
          if (localId === SEO_ACTION_IDS.sitePlacement) return json({
            placement: { revision: 1, placement: { kind: 'cloud' } },
          });
          return boundary.executeAction(call);
        }
      }
    });
    const addCalls = () => executeAction.mock.calls.filter(([call]) => call.action === 'workflow.trigger.add');
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: site.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Learning' })));
    await mounted.pressByName('Schedule deploy reviews');
    expect(addCalls()).toHaveLength(0);
    await mounted.pressByName('Every two weeks');
    await mounted.pressByName('Enable deploy reviews');
    await mounted.getByRole('switch', { name: 'Deploy impact learning', state: { checked: true } });
    expect(addCalls()).toEqual([[expect.objectContaining({ input: expect.objectContaining({
      workflow, project, inputs: { siteId: site.id },
      cloudGrowth: { jobKind: 'workflow_template', workflow, siteId: site.id, gscProperty: site.gscProperty,
        conversionGoal: { environmentId: site.environmentId, event: 'signup' } },
      trigger,
    }) })]]);
  });

  it('pauses only the selected site’s Cloud deploy review while its History Machine sleeps and turns it on with the current goal', async () => {
    const boundary = handlers(true, []);
    const site = { ...SITES[0]!, conversionGoalEvent: 'purchase' };
    const workflow = 'plugin:happier.seo/seo-deploy-impact-learning';
    const selected = {
      automationId: '768abae4-cab3-4f4f-920c-c091f0179e29', revision: 3,
      hostedWorkflow: true, health: 'available', enabled: true, placements: [],
      target: { kind: 'workflow', ref: workflow }, context: { inputs: { siteId: site.id } },
      triggers: [{ id: 'bca41611-328e-4128-bfe1-de217c1bd662', revision: 2, kind: 'schedule', enabled: true,
        createdAt: NOW, updatedAt: NOW, nextRunAt: NOW + 1000,
        schedule: { kind: 'interval', scheduleExpr: null, timezone: null, everyMs: 14 * 86_400_000 } }],
    };
    const other = { ...selected, automationId: 'ffaa514b-e808-45d2-8b05-daf4bce9b9ba', context: { inputs: { siteId: SITES[1]!.id } } };
    let current = selected;
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      switch (call.action) {
        case 'account.plan.get':
          return json({ offers: { plans: [] } });
        case 'workflow.trigger.list':
          return json({ sets: [other, current] });
        case 'workflow.run.list':
          return json({ runs: [] });
        case 'workflow.trigger.update':
          current = { ...current, revision: current.revision + 1,
            enabled: (call.input as { patch: { enabled: boolean } }).patch.enabled };
          return json({ set: current });
        default:
          if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.sitesList) {
            return json({ items: [site, ...SITES.slice(1)], nextCursor: null });
          }
          return boundary.executeAction(call);
      }
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: site.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Learning' })));
    const writeCalls = () => executeAction.mock.calls.filter(([call]) => call.action === 'workflow.trigger.update');
    const enabled = await mounted.getByRole('switch', { name: 'Deploy impact learning', state: { checked: true } });
    expect(writeCalls()).toHaveLength(0);
    await act(async () => mounted!.kit.press(enabled));
    const disabled = await mounted.getByRole('switch', { name: 'Deploy impact learning', state: { checked: false } });
    expect(mounted.text()).toContain('If you change the goal, turn deploy reviews off and on.');
    await act(async () => mounted!.kit.press(disabled));
    await mounted.getByRole('switch', { name: 'Deploy impact learning', state: { checked: true } });
    expect(writeCalls().map(([call]) => call.input)).toEqual([
      { automationId: selected.automationId, expectedRevision: selected.revision, patch: { enabled: false } },
      { automationId: selected.automationId, expectedRevision: selected.revision + 1, patch: { enabled: true,
        cloudGrowth: { jobKind: 'workflow_template', workflow, siteId: site.id, gscProperty: site.gscProperty,
          conversionGoal: { environmentId: site.environmentId, event: 'purchase' } } } },
    ]);
  });

  it.each([
    { latestLearningArtifactId: undefined, expectedArtifact: 'cloud-takeaways' },
    { latestLearningArtifactId: 'machine-takeaways', expectedArtifact: 'machine-takeaways' },
  ])('reopens the selected site’s $expectedArtifact while the History Machine sleeps', async ({ latestLearningArtifactId, expectedArtifact }) => {
    const boundary = handlers(true, []);
    const site = { ...SITES[0]!, latestLearningArtifactId };
    const automationId = '7bd2cd64-a010-4fdb-85a8-88d76ad91ddb';
    const otherAutomationId = 'e2aca50d-6894-41bc-aaf1-e9f6011e7633';
    const runId = 'f7822651-cbfe-4fd0-8444-be293f7ef288';
    const openResource = vi.fn(async () => {});
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.sitesList) {
        return json({ items: [site], nextCursor: null });
      }
      switch (call.action) {
        case 'account.plan.get':
          return json({ offers: { plans: [] } });
        case 'workflow.trigger.list':
          expect(call.input).toEqual({ workflow: 'plugin:happier.seo/seo-deploy-impact-learning' });
          return json({ sets: [
            { automationId: otherAutomationId, hostedWorkflow: true, context: { inputs: { siteId: 'other-site' } } },
            { automationId, hostedWorkflow: true, context: { inputs: { siteId: site.id } } },
          ] });
        case 'workflow.run.list':
          expect(call.input).toMatchObject({ automationId, origin: 'automation', states: ['succeeded'] });
          return json({ runs: [{ id: runId, automationId, state: 'succeeded', machineId: null, finishedAt: new Date(NOW).toISOString() }] });
        case 'artifact.list':
          expect(call.input).toEqual({ artifactIds: [latestLearningArtifactId] });
          return json({ items: [{ artifactId: latestLearningArtifactId, createdAt: NOW + 1000 }] });
        case 'workflow.run.get':
          expect(call.input).toMatchObject({ runId });
          return json({ run: { id: runId, machineId: null }, result: {
            status: 'written', changedPages: 2, insufficientSample: true, artifactId: 'cloud-takeaways',
          } });
        default:
          return boundary.executeAction(call);
      }
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction, openResource }, { siteId: site.id });
    const learningTab = await mounted.getByRole('tab', { name: 'Learning' });
    expect(executeAction.mock.calls.map(([call]) => call.action)).not.toContain('workflow.trigger.list');
    await act(async () => mounted!.kit.press(learningTab));
    const reads = () => executeAction.mock.calls.map(([call]) => call.action);
    if (latestLearningArtifactId) {
      await vi.waitFor(() => expect(reads().filter(action => action === 'artifact.list')).toHaveLength(1));
      expect(mounted.byTestId('seo-learning-result')?.textContent).not.toContain('No run yet.');
    } else {
      await settle(mounted, 'Too few samples yet');
      expect(reads().filter(action => action === 'artifact.list')).toHaveLength(0);
    }
    expect(reads()).not.toContain('artifact.get');
    await mounted.pressByName('Open');
    expect(openResource).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      resource: { kind: 'artifact', artifactId: expectedArtifact },
    }));
  });

  it('passes the selected Search Console account and opens the saved deploy takeaways', async () => {
    const boundary = handlers(false, []);
    const openResource = vi.fn(async () => {});
    const connectedAccount = { service: { pluginId: 'happier.seo', localId: 'gsc' }, accountId: 'search' };
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      if (call.action === 'account.plan.get') return json({ offers: { plans: [] } });
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({
        items: [{ ...SITES[0], gscConnectedAccountId: connectedAccount.accountId, latestLearningArtifactId: 'retained' }],
        nextCursor: null,
      });
      if (localId === SEO_ACTION_IDS.deployLearning) return json({
        status: 'written', artifactId: 'new-review', changedPages: 2, insufficientSample: false,
      });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction, openResource }, { siteId: SITES[0]!.id });
    await settle(mounted, '11.7k');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Learning' })));
    await mounted.pressByName('Run deploy review');
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: expect.objectContaining({ localId: SEO_ACTION_IDS.deployLearning }),
      input: { siteId: SITES[0]!.id, connectedAccount },
    }));
    await settle(mounted, '2 changed pages compared');
    await mounted.pressByName('Open');
    expect(openResource).toHaveBeenCalledWith(expect.objectContaining({
      resource: { kind: 'artifact', artifactId: 'new-review' },
    }));
  });

  it('opens Learning and reads the Always-On offer from the Home', async () => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(async (call: { action: unknown }) => {
      if (call.action === 'account.plan.get') return json({ offers: { plans: [] } });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await settle(mounted, '11.7k');
    expect(executeAction).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'account.plan.get' }));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Learning' })));
    await settle(mounted, 'Always-On on your Home');
    expect(mounted.byTestId('seo-learning')).not.toBeNull();
    expect(mounted.text()).toContain('Always-On on your Home');
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'account.plan.get' }));
    const card = mounted.byTestId('seo-learning-always-on')!.textContent;
    expect(card).toContain('Run a review now on dev-box-2');
    expect(card).toContain('schedule reviews in Cloud for a site stored there');
    expect(card).toContain('Your Home runs Always-On on your own server');
    expect(mounted.text()).not.toContain('$15');
    expect(await mounted.queryByRole('radio')).toBeUndefined();
    await mounted.getByRole('button', { name: 'Run deploy review' });
  });

  it('explains the hosted Always-On offer as Pro $19/mo and Team $24 a seat', async () => {
    const boundary = handlers(false, []);
    const limits = { sessionRetentionDays: 30, subagentRetentionDays: 7, toolOutputRetentionDays: 7, pinnedSessions: 3,
      artifactStorageBytes: null, includedManagedServers: null, includedServerMonitors: null };
    const executeAction = vi.fn(async (call: { action: unknown }) => {
      if (call.action === 'account.plan.get') return json({
        plan: null, limits, usage: { pinnedSessions: 0, artifactStorageBytes: null },
        supporter: { active: false, since: null, number: null, recurringSince: null }, supporterRing: false,
        offers: { baseLimits: limits, graceDays: 0, supporter: null, portalUrl: null,
          plans: [{ id: 'pro', name: 'Pro', limits: { ...limits, includedManagedServers: 1, includedServerMonitors: 25 },
            prices: [{ interval: 'month', amountMinor: 1900, currency: 'usd' }] }],
          teams: { freeSeats: 0, seatPrices: [{ interval: 'month', amountMinor: 2400, currency: 'usd' }] } },
      });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await settle(mounted, '11.7k');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Learning' })));
    await settle(mounted, 'Always-On is included in Pro');
    const card = mounted.byTestId('seo-learning-always-on')!.textContent;
    expect(card).toContain('$19/mo');
    expect(card).toContain('$24 a seat');
    expect(mounted.text()).not.toContain('$15');
    expect(await mounted.queryByRole('radio')).toBeUndefined();
  });

  it.each(['Overview', 'Referrals'])('shows unknown search metrics in %s without observations', async (view) => {
    const boundary = handlers(false, []);
    const executeAction = async (call: { action: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items: [{ ...SITES[0], bingProperty: SITES[0]!.baseUrl }] });
      if (localId === SEO_ACTION_IDS.gscReport) return json({ ...REPORT, daily: [], pages: [], latestFinalDate: null });
      if (localId === SEO_ACTION_IDS.searchReport) return json({ daily: [] });
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await settle(mounted, 'Avg. position');
    if (view === 'Overview') {
      expect(mounted.byTestId('seo-kpi-clicks')?.textContent).toContain('—');
      return;
    }
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Referrals' })));
    await settle(mounted, 'Organic search');
    expect(mounted.byTestId('seo-referrals-organic')?.textContent).toContain('Google—Bing—');
  });

  it('offers Search Console where its chart would be empty', async () => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, gscProperty: null, gscConnectedAccountId: null };
    const executeAction = async (call: { action: unknown }) =>
      (call.action as { localId?: string }).localId === SEO_ACTION_IDS.gscReport
        ? json({ ...REPORT, daily: [], pages: [], latestFinalDate: null }) : boundary.executeAction(call);
    const openConnectedAccounts = vi.fn(async () => ({ kind: 'dismissed' as const }));
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />,
      { ...boundary, executeAction, openConnectedAccounts });
    await settle(mounted, 'Positions and clicks from Google appear once Search Console is connected.');
    expect(mounted.text()).toContain('Positions and clicks from Google appear once Search Console is connected.');
    expect(mounted.byTestId('seo-search-card')).toBeNull();
    expect(mounted.byTestId('seo-site-health')).not.toBeNull();
    await mounted.pressByName('Connect');
    await vi.waitFor(() => expect(openConnectedAccounts).toHaveBeenCalledOnce());
  });

  it.each(['gsc', 'bing'] as const)('shows a measured %s zero alongside the disconnected provider', async (source) => {
    const boundary = handlers(false, []);
    const site = {
      ...SITES[0]!,
      gscProperty: source === 'gsc' ? SITES[0]!.baseUrl : null,
      gscConnectedAccountId: source === 'gsc' ? SITES[0]!.gscConnectedAccountId : null,
      bingProperty: source === 'bing' ? SITES[0]!.baseUrl : null,
      bingConnectedAccountId: source === 'bing' ? 'bing-account' : null,
    };
    const today = '2026-12-02';
    const observations = [
      { date: '2026-11-04', clicks: 51, impressions: 120, ctr: 0.425, position: 2 },
      { date: '2026-11-05', clicks: 0, impressions: 7, ctr: 0, position: 5 },
      { date: today, clicks: 0, impressions: 19, ctr: 0, position: 4 },
      { date: '2026-12-03', clicks: 24, impressions: 40, ctr: 0.6, position: 2 },
    ];
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.gscReport) return json({ ...REPORT, daily: source === 'gsc' ? observations : [] });
      if (localId === SEO_ACTION_IDS.searchReport) {
        const { startDate, endDate } = call.input as { startDate: string; endDate?: string };
        const daily = observations.filter((row) => row.date >= startDate && (!endDate || row.date <= endDate));
        return json({ source: 'bing', property: site.bingProperty, daily, dimensions: [] });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />,
      { ...boundary, executeAction });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Referrals' })));
    await vi.waitFor(() => {
      expect(mounted!.byTestId('seo-referrals-organic-total')?.textContent).toBe('0');
      expect(mounted!.byTestId('seo-referrals-organic')?.textContent)
        .toContain(source === 'gsc' ? 'Google0BingConnect' : 'GoogleConnectBing0');
    });
    if (source === 'gsc') {
      expect(executeAction).not.toHaveBeenCalledWith(expect.objectContaining({ action: expect.objectContaining({ localId: SEO_ACTION_IDS.searchReport }) }));
    } else {
      expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
        action: expect.objectContaining({ localId: SEO_ACTION_IDS.searchReport }),
        input: { siteId: site.id, source: 'bing', startDate: '2026-11-05', endDate: today },
      }));
    }
  });

  it.each(['connected', 'dismissed', 'refused'] as const)('takes the Bing key in the account picker (%s)', async (outcome) => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, baseUrl: 'https://fathom.dev/docs', bingProperty: null, bingConnectedAccountId: null };
    const account = { service: { pluginId: 'happier.seo', localId: 'bing' }, accountId: 'bing-account' };
    const openNewSession = vi.fn();
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.siteSave) return json({ site: { ...site, ...(call.input as object) } });
      if (localId === SEO_ACTION_IDS.searchSync) {
        if (outcome === 'refused') throw new PluginError({ code: 'bing_access_denied' });
        return json({ source: 'bing', dailyRows: 1, dimensionRows: 1 });
      }
      return boundary.executeAction(call);
    });
    const inputsOf = (id: string) => executeAction.mock.calls
      .flatMap(([call]) => (call.action as { localId?: string }).localId === id ? [call.input] : []);
    const openConnectedAccounts = vi.fn(async ({ request }: { request: unknown }) => {
      expect(request).toEqual({ service: account.service });
      return outcome === 'dismissed' ? { kind: 'dismissed' as const } : { kind: 'connected' as const, account };
    });
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />,
      { ...boundary, executeAction, openConnectedAccounts, openNewSession });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Search sources');
    await mounted.pressByName('Connect Bing');
    await vi.waitFor(() => expect(openConnectedAccounts).toHaveBeenCalledOnce());
    expect(openNewSession).not.toHaveBeenCalled();
    if (outcome === 'dismissed') {
      expect(inputsOf(SEO_ACTION_IDS.siteSave)).toEqual([]);
      expect(mounted.text()).toContain('Connect Bing');
      return;
    }
    await vi.waitFor(() => expect(inputsOf(SEO_ACTION_IDS.searchSync)).toEqual([{ siteId: site.id, source: 'bing', bingAccount: account }]));
    expect(inputsOf(SEO_ACTION_IDS.siteSave)).toEqual([expect.objectContaining({
      id: site.id, displayName: site.displayName, gscConnectedAccountId: site.gscConnectedAccountId,
      bingProperty: 'https://fathom.dev/', bingConnectedAccountId: account.accountId,
    })]);
    await settle(mounted, 'https://fathom.dev/');
    if (outcome === 'refused') await settle(mounted, 'bing_access_denied');
    // A wrong or replaced key is changed where the source is shown as connected.
    await mounted.pressByName('Change account');
    await vi.waitFor(() => expect(openConnectedAccounts).toHaveBeenCalledTimes(2));
  });

  it.each(['saved property', 'no property yet', 'dismissed', 'refused'] as const)('connects Search Console with its Google account (%s)', async (scenario) => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, baseUrl: 'https://www.fathom.dev/docs', gscConnectedAccountId: null,
      gscProperty: scenario === 'saved property' ? 'https://www.fathom.dev/' : null };
    const account = { service: { pluginId: 'happier.seo', localId: 'gsc' }, accountId: 'google-account' };
    const openNewSession = vi.fn();
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.siteSave) return json({ site: { ...site, ...(call.input as object) } });
      if (localId === SEO_ACTION_IDS.gscSync) {
        if (scenario === 'refused') throw new PluginError({ code: 'gsc_access_denied' });
        return json({ latestFinalDate: '2026-12-02', dailyRows: 1, queries: 1, pages: 1 });
      }
      return boundary.executeAction(call);
    });
    const inputsOf = (id: string) => executeAction.mock.calls
      .flatMap(([call]) => (call.action as { localId?: string }).localId === id ? [call.input] : []);
    const openConnectedAccounts = vi.fn(async ({ request }: { request: unknown }) => {
      expect(request).toEqual({ service: account.service });
      return scenario === 'dismissed' ? { kind: 'dismissed' as const } : { kind: 'connected' as const, account };
    });
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />,
      { ...boundary, executeAction, openConnectedAccounts, openNewSession });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Search sources');
    await mounted.pressByName('Connect');
    await vi.waitFor(() => expect(openConnectedAccounts).toHaveBeenCalledOnce());
    expect(openNewSession).not.toHaveBeenCalled();
    if (scenario === 'dismissed') {
      expect(inputsOf(SEO_ACTION_IDS.siteSave)).toEqual([]);
      return;
    }
    if (scenario !== 'saved property') {
      // Google has domain and address properties, so the person confirms which one before anything is saved.
      await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>('input[aria-label="Search Console property"]')?.value)
        .toBe('sc-domain:fathom.dev'));
      expect(inputsOf(SEO_ACTION_IDS.siteSave)).toEqual([]);
      await mounted.pressByName('Save changes');
    }
    await vi.waitFor(() => expect(inputsOf(SEO_ACTION_IDS.gscSync)).toEqual([{ siteId: site.id, connectedAccount: account }]));
    expect(inputsOf(SEO_ACTION_IDS.siteSave)).toEqual([expect.objectContaining({
      id: site.id, displayName: site.displayName, gscConnectedAccountId: account.accountId,
      gscProperty: scenario === 'saved property' ? 'https://www.fathom.dev/' : 'sc-domain:fathom.dev',
    })]);
    if (scenario === 'refused') await settle(mounted, 'gsc_access_denied');
  });

  it.each(['read', 'refused'] as const)('reads Bing again from the site menu (%s)', async (outcome) => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, bingProperty: SITES[0]!.baseUrl, bingConnectedAccountId: 'bing-account' };
    const syncs: unknown[] = [];
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />, { ...boundary,
      executeAction: async (call) => {
        if ((call.action as { localId?: string }).localId !== SEO_ACTION_IDS.searchSync) return boundary.executeAction(call);
        syncs.push(call.input);
        if (outcome === 'refused') throw new PluginError({ code: 'bing_access_denied' });
        return json({ source: 'bing', dailyRows: 1, dimensionRows: 1 });
      } });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Sync Bing Webmaster now');
    await vi.waitFor(() => expect(syncs).toEqual([{ siteId: site.id, source: 'bing',
      bingAccount: { service: { pluginId: 'happier.seo', localId: 'bing' }, accountId: 'bing-account' } }]));
    if (outcome === 'refused') await settle(mounted, 'bing_access_denied');
  });

  it('updates open Referrals when a Bing sync settles', async () => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, bingProperty: SITES[0]!.baseUrl, bingConnectedAccountId: 'bing-account' };
    let clicks = 3;
    let content = history;
    mounted = await mountSeo(() => <SeoSiteSurface siteId={site.id} initialSite={site} now={NOW} />, {
      ...boundary,
      readResource: () => content,
      watchResource: () => ({ digest: content.digest }),
      executeAction: async (call) => {
        if ((call.action as { localId?: string }).localId !== SEO_ACTION_IDS.searchReport) return boundary.executeAction(call);
        return json({ source: 'bing', property: site.bingProperty, dimensions: [],
          daily: [{ date: '2026-12-02', clicks, impressions: 19, ctr: 0, position: 4 }] });
      },
    });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Referrals' })));
    await vi.waitFor(() => expect(mounted!.byTestId('seo-referrals-organic')?.textContent).toContain('Bing3'));
    clicks = 8;
    content = { ...history, digest: `sha256:${'d'.repeat(64)}`,
      bytes: new TextEncoder().encode(JSON.stringify({ items: CRAWLS, searchSyncedAt: NOW + 1 })) };
    await act(async () => mounted!.kit.invalidateResource(SEO_HISTORY_RESOURCE, content.digest));
    await vi.waitFor(() => expect(mounted!.byTestId('seo-referrals-organic')?.textContent).toContain('Bing8'));
  });

  it.each([
    { scenario: 'when Search Console cannot be read', searchUnavailable: true, collector: false },
    { scenario: 'without a Social plugin boundary', searchUnavailable: false, collector: false },
    { scenario: 'when a computer keeps the events', searchUnavailable: false, collector: true },
  ])('shows measured Analytics referrals $scenario', async ({ searchUnavailable, collector }) => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList)
        return json({ items: [{ ...SITES[0], environmentId: 'referral-environment' }] });
      if (searchUnavailable && localId === SEO_ACTION_IDS.gscReport)
        throw new PluginError({ code: 'seo_history_machine_unavailable' });
      if (collector && call.action === 'deployments.environments.get')
        return json({ ok: true, environment: { telemetryPlacement: 'machine', telemetryMachineId: 'referral-computer' } });
      if (collector && localId === 'events/referral-channels')
        return json({ rows: [{ channel: 'ai_referrals', entries: 17 }, { channel: 'social_referrals', entries: 5 }] });
      if (call.action === 'deployments.environments.analytics.query')
        return json({
          ok: true, result: { rows: [
            { channel: 'ai_referrals', entries: 17 },
            { channel: 'social_referrals', entries: 5 },
          ] },
        });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Referrals' })));
    await vi.waitFor(() => {
      expect(mounted!.byTestId('seo-referrals-ai')?.textContent).toContain('17');
      expect(mounted!.byTestId('seo-referrals-social')?.textContent).toContain('5');
    });
    if (searchUnavailable) {
      expect(mounted.byTestId('seo-referrals-organic')?.textContent).toContain('Google—');
    } else {
      expect(await mounted.queryByRole('button', { name: 'Open post' })).toBeUndefined();
      const actions = executeAction.mock.calls.map(([call]) => call.action);
      expect(actions.filter(action => action === 'deployments.environments.analytics.query')).toHaveLength(collector ? 0 : 1);
      expect(actions).not.toContainEqual(expect.objectContaining({ pluginId: 'happier.social' }));
    }
    const input = {
        serverId: SITES[0]!.serverId, environmentId: 'referral-environment',
        since: expect.any(Number), until: expect.any(Number), attribution: { goalEvents: [] },
    };
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining(collector ? {
      action: { pluginId: 'happier.telemetry', localId: 'events/referral-channels' }, input,
    } : {
      action: 'deployments.environments.analytics.query', input: { operation: 'referralChannels', input },
    }));
  });

  it.each([
    { scenario: 'without a Site goal', goal: null, socialMissing: false },
    { scenario: 'with a Site goal and Social', goal: 'subscription', socialMissing: false },
    { scenario: 'with a Site goal and Social unavailable at navigation', goal: 'subscription', socialMissing: true },
  ])('opens Analytics Referrals with one grouped request $scenario', async ({ goal, socialMissing }) => {
    const boundary = handlers(false, []);
    const openSurface = vi.fn(async () => {
      if (socialMissing) throw new PluginError({ code: 'unavailable' });
    });
    const publicationKey = 'post.exact.from.preview';
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList)
        return json({ items: [{ ...SITES[0], environmentId: 'referral-environment', ...(goal ? { conversionGoalEvent: goal } : {}) }] });
      if (localId === SEO_ACTION_IDS.gscReport)
        throw new PluginError({ code: 'seo_history_machine_unavailable' });
      if (call.action === 'deployments.environments.analytics.query') {
        const { attribution } = TELEMETRY_ANALYTICS_SCHEMAS_V1.referralChannels.input.parse((call.input as { input: unknown }).input);
        return json({
          ok: true, result: { rows: [
            { channel: 'ai_referrals', entries: 17 },
            { channel: 'social_referrals', entries: 5 },
          ], ...(attribution ? { attribution: {
            since: 0, until: 1, observedEntries: 5,
            posts: [{ postKey: publicationKey, siteClicks: 3, cohortLandings: 2,
              goals: attribution.goalEvents.map(event => ({ event, count: 0 })) }],
          } } : {}) },
        });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction, openSurface }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Referrals' })));
    await vi.waitFor(() => {
      expect(mounted!.byTestId('seo-referrals-ai')?.textContent).toContain('17');
      expect(mounted!.byTestId('seo-referrals-social')?.textContent).toContain('5');
    });
    expect(mounted.byTestId('seo-referrals-organic')?.textContent).toContain('Google—');
    const analyticsCalls = executeAction.mock.calls.filter(([call]) => call.action === 'deployments.environments.analytics.query');
    expect(analyticsCalls).toEqual([[expect.objectContaining({
      action: 'deployments.environments.analytics.query',
      input: { operation: 'referralChannels', input: {
        serverId: SITES[0]!.serverId, environmentId: 'referral-environment',
        since: expect.any(Number), until: expect.any(Number),
        attribution: { goalEvents: goal ? [goal] : [] },
      } },
    })]]);
    expect(executeAction.mock.calls.filter(([{ action }]) => (action as { pluginId?: string })?.pluginId === 'happier.social'))
      .toHaveLength(0);
    expect(openSurface).not.toHaveBeenCalled();
    if (!goal) {
      expect(mounted.text()).toContain('Choose a goal');
      const posts = mounted.byTestId('seo-referral-posts')?.textContent;
      expect(posts).toContain('3 visits');
      expect(posts).not.toContain('—');
      await mounted.pressByName('Open post');
      expect(openSurface).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input: { publicationKey } }));
    } else {
      expect(mounted.byTestId('seo-referral-posts')?.textContent).toContain('3 visits · 0 conversions');
      await mounted.pressByName('Open post');
      expect(openSurface).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        view: { pluginId: 'happier.social', localId: 'posts' }, input: { publicationKey },
      }));
      if (socialMissing) {
        expect(await mounted.queryByRole('button', { name: 'Open post' })).toBeUndefined();
        expect(mounted.byTestId('seo-referrals-ai')?.textContent).toContain('17');
        expect(mounted.byTestId('seo-referrals-social')?.textContent).toContain('5');
        expect(mounted.byTestId('seo-referral-posts')?.textContent).toContain('3 visits · 0 conversions');
      }
      expect(executeAction.mock.calls.filter(([call]) => call.action === 'deployments.environments.analytics.query')).toHaveLength(1);
      expect(executeAction.mock.calls.filter(([{ action }]) => (action as { pluginId?: string })?.pluginId === 'happier.social'))
        .toHaveLength(0);
    }
  });

  it('requires an explicit goal for the newly selected Analytics Environment', async () => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, environmentId: 'live', conversionGoalEvent: 'subscription' };
    const readResource = vi.fn(async ({ resource }: { resource: unknown }) => {
      if (typeof resource !== 'object' || resource === null || !('hostRead' in resource) ||
        resource.hostRead !== 'deployments.environments.list') return boundary.readResource({ resource });
      expect(resource).toEqual({ hostRead: 'deployments.environments.list', input: { serverId: site.serverId } });
      const bytes = new TextEncoder().encode(JSON.stringify({ items: [
        { environment: { id: 'live' }, title: 'Live' },
        { environment: { id: 'preview' }, title: 'Preview' },
      ] }));
      return { bytes, contentType: 'application/json', digest: computePluginUiArtifactSha256DigestV1(bytes) };
    });
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items: [site] });
      if (localId === SEO_ACTION_IDS.siteSave) return json({ site: { ...site, ...(call.input as object) } });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction, readResource }, { siteId: site.id });
    await selectSiteAction(mounted, 'Edit site');
    await vi.waitFor(() => expect(mounted!.text()).toContain('Deployment Environment'));
    await mounted.pressByName('Deployment Environment: Live');
    await act(async () => mounted!.kit.press(await mounted!.getByRole('menuitemradio', { name: 'Preview' })));
    const writes = () => executeAction.mock.calls.filter(([{ action }]) =>
      (action as { localId?: string }).localId === SEO_ACTION_IDS.siteSave);
    expect(writes()).toHaveLength(0);
    await mounted.pressByName('Save changes');
    expect(writes()).toEqual([[expect.objectContaining({ input: expect.objectContaining({
      id: site.id, environmentId: 'preview', conversionGoalEvent: null,
    }) })]]);
    expect(readResource.mock.calls.filter(([{ resource }]) =>
      typeof resource === 'object' && resource !== null && 'hostRead' in resource,
    )).toHaveLength(1);
  });

  it('chooses a conversion goal from Referrals through the existing Site editor', async () => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, environmentId: 'referral-environment' };
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items: [site] });
      if (localId === SEO_ACTION_IDS.siteSave) return json({ site: { ...site, conversionGoalEvent: 'subscription' } });
      if (call.action === 'deployments.environments.analytics.query') return json({ ok: true, result: { rows: [] } });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: site.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Growth' })));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Referrals' })));
    await mounted.pressByName('Choose a goal');
    await act(async () => {
      const field = document.querySelector<HTMLInputElement>('input[aria-label="Conversion goal event"]');
      expect(field).not.toBeNull();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'subscription');
      field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    const saveCalls = () => executeAction.mock.calls.filter(([{ action }]) => (action as { localId?: string }).localId === SEO_ACTION_IDS.siteSave);
    expect(saveCalls()).toHaveLength(0);
    await mounted.pressByName('Save changes');
    expect(saveCalls()).toEqual([[expect.objectContaining({ input: expect.objectContaining({
      id: site.id, environmentId: site.environmentId, conversionGoalEvent: 'subscription',
    }) })]]);
    await vi.waitFor(() => expect(mounted!.text()).toContain('Goal event: subscription'));
  });

  it.each(['hosted', 'machine'] as const)('shows the latest %s Analytics Web Vitals of a whole day across pages for the selected path', async (placement) => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, baseUrl: 'https://example.test/guide', environmentId: 'vitals-environment' };
    const day = 86_400_000;
    const pages: { offset: number; groupBy?: string }[] = [];
    const executeAction = async (call: PluginUiTestkitExecuteActionInput) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items: [site] });
      if (localId === SEO_ACTION_IDS.cwvRead) return json(CWV);
      if (placement === 'machine' && call.action === 'deployments.environments.get')
        return json({ ok: true, environment: { telemetryPlacement: 'machine', telemetryMachineId: 'vitals-computer' } });
      if (placement === 'machine' ? localId === 'events/web-vitals' : call.action === 'deployments.environments.analytics.query') {
        const input = placement === 'machine' ? call.input : (call.input as { input: unknown }).input;
        expect(input).toMatchObject({
          serverId: site.serverId, environmentId: site.environmentId, path: '/guide', bucketMs: day,
        });
        const { until, offset, groupBy } = input as { until: number; offset: number; groupBy?: string };
        pages.push({ offset, groupBy });
        const result = {
            rows: [{
              at: until - (offset === 0 ? 2 : 1) * day, metric: 'LCP', path: '/guide', deploymentId: null,
              p75: offset === 0 ? 780 : 1500, samples: offset === 0 ? 11 : 6,
            }],
            hasMore: offset === 0,
        };
        return json(placement === 'machine' ? result : { ok: true, result });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: site.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await vi.waitFor(() => expect(mounted!.byTestId('seo-speed-value-rum')?.textContent).toContain('1.5 s'));
    expect(pages).toEqual([{ offset: 0, groupBy: 'page' }, { offset: 1, groupBy: 'page' }]);
    expect(mounted.text()).toContain('17 visits');
  });

  it('uses the selected Site period for Hosted Web Vitals without resampling Chrome', async () => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, environmentId: 'vitals-environment' };
    const day = 86_400_000;
    const durations: number[] = [];
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.sitesList) return json({ items: [site] });
      if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.cwvRead) return json(CWV);
      if (call.action === 'deployments.environments.analytics.query') {
        const { since, until } = (call.input as { input: { since: number; until: number } }).input;
        const duration = (until - since) / day;
        durations.push(duration);
        return json({ ok: true, result: { rows: [{ at: until - day, metric: 'LCP', path: '/',
          deploymentId: null, p75: duration === 7 ? 1450 : 2100, samples: 8 }], hasMore: false } });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, {
      ...boundary, executeAction,
    }, { siteId: site.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('radio', { name: '7d' })));
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await vi.waitFor(() => expect(durations).toEqual([7]));
    expect(mounted.byTestId('seo-speed-value-rum')?.textContent).toContain('1.45 s');
    expect(executeAction.mock.calls.filter(([{ action }]) => (action as { localId?: string }).localId === SEO_ACTION_IDS.cwvRead)).toHaveLength(1);
  });

  it.each(['local', 'psi'] as const)('opens a populated %s Speed page whose choices arrive after its first render', async (source) => {
    const boundary = handlers(false, []);
    const selectedUrl = new URL('/late-report-page', SITES[0]!.baseUrl).href;
    const report = Promise.withResolvers<JsonValue>();
    const run = { ...LAB_RUN, id: `${source}-retained`, url: selectedUrl, source };
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.gscReport) return report.promise;
      if (localId === SEO_ACTION_IDS.cwvRead) {
        const { url } = call.input as { url: string };
        return json({ ...CWV, lab: url === selectedUrl ? [run] : [] });
      }
      if (call.action === 'deployments.environments.analytics.query') {
        const { input } = call.input as { input: { until: number; path: string } };
        return json({ ok: true, result: { rows: [{ at: input.until - 86_400_000, metric: 'LCP', path: input.path,
          deploymentId: null, p75: 1340, samples: 8 }], hasMore: false } });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await vi.waitFor(() => expect(mounted!.byTestId('seo-speed-value-rum')?.textContent).toContain('1.34 s'));
    await act(async () => report.resolve(json({ ...REPORT, pages: [{ ...REPORT.pages[0]!, key: selectedUrl }] })));
    await mounted.pressByName('Run lab audit');
    await mounted.pressByName(`Page: ${SITES[0]!.baseUrl}`);
    const pageChoice = await mounted.queryByRole('menuitemradio', { name: selectedUrl });
    expect(pageChoice).toBeDefined();
    await act(async () => mounted!.kit.press(pageChoice!));
    await vi.waitFor(() => expect(mounted!.byTestId(`seo-lab-row-${run.id}`)).not.toBeNull());
    expect(mounted.byTestId('seo-speed-value-crux')?.textContent).toContain('2.2 s');
    expect(mounted.byTestId('seo-speed-value-lab')?.textContent).toContain('2.4 s');
    expect(mounted.byTestId(`seo-lab-row-${run.id}`)?.textContent)
      .toContain(source === 'local' ? 'Local Chrome' : 'PageSpeed Insights');
  });

  it.each([false, true])('discovers DataForSEO without paying for a request (available %s)', async (available) => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      if (call.action === 'action.spec.get') {
        if (!available) throw new PluginError({ code: 'plugin_action_unavailable' });
        return json({ id: 'happier.seo.dataforseo/actions/keywords/ideas' });
      }
      if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.keywordsList) {
        return json({ items: [{ id: 'core', name: 'Core product', terms: [] }], nextCursor: null });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { view: 'keywords' });
    await settle(mounted, 'Search & add keywords with AI');
    expect(mounted.byTestId('seo-keywords-ai-cost')?.textContent).toContain(
      available ? 'Each search uses credits' : 'Volume and difficulty need your DataForSEO account',
    );
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: 'action.spec.get', input: expect.objectContaining({ id: 'happier.seo.dataforseo/actions/keywords/ideas' }),
    }));
    expect(executeAction.mock.calls.filter(([{ action }]) => typeof action === 'object'
      && (action as { pluginId?: string }).pluginId === 'happier.seo.dataforseo')).toHaveLength(0);
  });

  it('takes the DataForSEO account in the account picker and checks availability again', async () => {
    const boundary = handlers(false, []);
    const openNewSession = vi.fn();
    let connected = false;
    const openConnectedAccounts = vi.fn(async ({ request }: { request: unknown }) => {
      expect(request).toEqual({ service: dataForSeoAccountRef });
      connected = true;
      return { kind: 'connected' as const, account: { service: dataForSeoAccountRef, accountId: 'research' } };
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, openConnectedAccounts, openNewSession,
      executeAction: async (call) => {
        if (call.action === 'action.spec.get') {
          if (!connected) throw new PluginError({ code: 'plugin_action_unavailable' });
          return json({ id: 'happier.seo.dataforseo/actions/keywords/ideas' });
        }
        return (call.action as { localId?: string }).localId === SEO_ACTION_IDS.keywordsList
          ? json({ items: [{ id: 'core', name: 'Core product', terms: [] }], nextCursor: null }) : boundary.executeAction(call);
      } }, { view: 'keywords' });
    await settle(mounted, 'Volume and difficulty need your DataForSEO account');
    await mounted.pressByName('Choose DataForSEO account');
    await settle(mounted, 'Each search uses credits');
    expect(openConnectedAccounts).toHaveBeenCalledOnce();
    expect(openNewSession).not.toHaveBeenCalled();
  });

  it('shows retained Search Console periods, term changes and unavailable competing-page evidence on the mounted Site', async () => {
    const property = 'sc-domain:fathom.dev';
    const current = { windowStart: '2026-11-08', windowEnd: '2026-12-05' };
    const prior = { windowStart: '2026-10-11', windowEnd: '2026-11-07' };
    const list = { id: 'list-1', name: 'Site terms', terms: [
      { id: 'term-1', keyword: 'growth', priority: 1, source: 'manual' as const },
    ] };
    const site = { ...SITES[0]!, gscProperty: property, keywordAttachments: [
      { listId: list.id, targets: [{ termId: 'term-1', targetUrl: 'https://fathom.dev/pricing' }] },
    ] };
    const query = (window: typeof current, clicks: number, impressions: number, position: number): GrowthRow => ({
      kind: 'gscDimension', id: growthGscDimensionRowId(growthGscDimensionRowPrefix(property, 'query', window), 'growth'),
      value: { ...window, property, dimension: 'query', key: 'growth', clicks, impressions, position, ctr: clicks / impressions },
    });
    const retained: GrowthRow[] = [
      { kind: 'site', id: growthGscSyncStateRowId(property), value: { ...current, property, syncedAt: NOW } },
      query(prior, 4, 32, 11),
      query(current, 12, 96, 8),
    ];
    type Placement = NonNullable<PluginAccountActionContext['services']['growthPlacement']>;
    const providerFetch = vi.fn(() => { throw new Error('Viewing retained evidence must not contact the provider'); });
    const services = {
      storage: { account: { collection: (definition: { id: string }) => ({
        async get(id: string) {
          if (definition.id === sites.id && id === site.id) return { rowId: id, revision: 1, value: site };
          if (definition.id === keywordLists.id && id === list.id) return { rowId: id, revision: 1, value: list };
          return null;
        },
      }) } },
      growthPlacement: {
        async read() { return { revision: 1, placement: { kind: 'cloud' } }; },
        async listSiteRows(siteId: string, kind: GrowthRow['kind'], page: Parameters<Placement['listSiteRows']>[2]) {
          expect(siteId).toBe(site.id);
          return retained.filter(row => row.kind === kind && ('ids' in page
            ? page.ids.includes(row.id) : !page.idPrefix || row.id.startsWith(page.idPrefix)));
        },
      },
      http: { request: providerFetch },
    } as unknown as PluginTestServicesFixture;
    const owner = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services });
    const boundary = handlers(false, []);
    try {
      mounted = await mountSeoSurface(renderSeoSurface, {
        ...boundary,
        async executeAction(call) {
          if ((call.action as { localId?: string }).localId === SEO_ACTION_IDS.keywordsList) {
            return owner.invokeAction(SEO_ACTION_IDS.keywordsList, call.input as JsonValue,
              { surface: 'ui', requesterAccount: { accountId: 'requester' } });
          }
          return boundary.executeAction(call);
        },
      }, { siteId: site.id });
      await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Keywords' })));
      await vi.waitFor(() => {
        expect(mounted!.text()).toContain('2026-11-08 to 2026-12-05 vs 2026-10-11 to 2026-11-07');
        expect(mounted!.text()).toContain('12 clicks (+8), 96 impressions (+64)');
        expect(mounted!.text()).toContain('Competing pages unavailable');
      });
      expect(mounted.text()).not.toContain('pages compete');
      expect(providerFetch).not.toHaveBeenCalled();
    } finally { await owner.dispose(); }
  });

  it('creates two manual keyword lists without a Machine or Session and reopens both', async () => {
    type StoredList = ReturnType<typeof keywordLists.schema.parse>;
    const stored: Array<{ rowId: string; revision: number; value: StoredList }> = [];
    const sessions: unknown[] = [];
    // Account storage is the only substituted persistence seam. The mounted surface runs the registered Actions.
    const services = { storage: { account: { collection: (definition: { id: string }) => ({
      async query() { return { rows: definition.id === keywordLists.id ? stored : [], changeCursor: 0 }; },
      async put(value: StoredList) {
        expect(definition.id).toBe(keywordLists.id);
        const row = { rowId: value.id, revision: 1, value };
        stored.push(row);
        return row;
      },
    }) } } } as unknown as PluginTestServicesFixture;
    const owner = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services });
    const open = () => mountSeoSurface(renderSeoSurface, {
      async executeAction({ action, input }) {
        if (typeof action === 'object' && 'localId' in action) return owner.invokeAction(action.localId, input as JsonValue, { surface: 'ui' });
        throw new PluginError({ code: 'plugin_action_unavailable' });
      },
      async openNewSession({ request }) { sessions.push(request); },
    }, { view: 'keywords' });
    try {
      mounted = await open();
      const lists = [
        { name: 'Pricing research', keyword: 'affordable tracing' },
        { name: 'Onboarding research', keyword: 'instrumentation guide' },
      ];
      for (const [index, { name, keyword }] of lists.entries()) {
        await mounted.pressByName('New list');
        expect(sessions).toHaveLength(0);
        expect(stored).toHaveLength(index);
        await act(async () => {
          const pastedKeywords = index === 0 ? `  ${keyword} \n\n${keyword}\n` : keyword;
          for (const [label, value] of [['List name', name], ['Keywords', pastedKeywords]]) {
            const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`);
            expect(field).not.toBeNull();
            const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
            field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
          }
        });
        await mounted.pressByName('Save list');
        await vi.waitFor(() => expect(mounted!.text()).toContain(keyword));
      }
      expect(stored).toMatchObject(lists.map(({ name, keyword }) => ({ value: { name,
        terms: [{ keyword, source: 'manual' }] },
      })));
      expect(new Set(stored.map(row => row.rowId)).size).toBe(2);
      await mounted.dispose();
      mounted = await open();
      for (const { name, keyword } of lists) {
        const row = await vi.waitFor(async () => {
          const options = await mounted!.kit.getAllByRole('option');
          const matches = options.filter((option) => option.name?.startsWith(name));
          expect(matches).toHaveLength(1);
          return matches[0]!;
        });
        await act(async () => mounted!.kit.press(row));
        await vi.waitFor(() => expect(mounted!.text()).toContain(keyword));
      }
      expect(sessions).toHaveLength(0);
    } finally { await owner.dispose(); }
  });

  it('keeps one shared Site inventory while refreshing the keyword library after its research Session', async () => {
    const sessions: Array<{ prompt?: string }> = [];
    const boundary = handlers(false, sessions);
    let active = true;
    let terms: Array<{ id: string; keyword: string; priority: number; source: 'agent' }> = [];
    const readLibrary = vi.fn(async () => json({ items: [{ id: 'core', name: 'Core product', terms }], nextCursor: null }));
    const directSiteRead = vi.fn(boundary.executeAction);
    const inventory = vi.fn(async () => {
      const bytes = new TextEncoder().encode(JSON.stringify({ items: SITES }));
      return { ...history, bytes, digest: computePluginUiArtifactSha256DigestV1(bytes) };
    });
    const store = createPluginUiResourceStore({ client: { readResource: inventory } });
    const sitesRef = { pluginId: 'happier.seo', localId: 'site-list' } as const;
    const readSitesResource = async () => {
      const entry = store.getEntry(sitesRef);
      return entry.getSnapshot().value ?? (await entry.refresh()).value!;
    };
    const rail = await mountSeoSurface(renderGrowthColumn, { ...boundary, readSitesResource }, { view: 'keywords' });
    try {
      await settle(rail, 'docs.fathom.dev');
      expect(rail.text()).toContain('docs.fathom.dev');
      mounted = await mountSeoSurface((context) => renderSeoSurface({ ...context, activity: { active } }), {
        ...boundary,
        readSitesResource,
        executeAction: async (call) => {
          if (call.action === 'action.spec.get') throw new PluginError({ code: 'plugin_action_unavailable' });
          return (call.action as { localId?: string }).localId === SEO_ACTION_IDS.keywordsList ? readLibrary() : directSiteRead(call);
        },
      }, { view: 'keywords' });
      await settle(mounted, 'Search & add keywords with AI');
      await act(async () => {
        const field = document.querySelector<HTMLInputElement>('input[aria-label="What to look for"]');
        expect(field).not.toBeNull();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Find terms for /pricing');
        field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
      });
      await mounted.pressByName('Search & add');
      expect(sessions).toEqual([expect.objectContaining({ prompt: expect.stringContaining('Find terms for /pricing'), skills: ['seo-growth'] })]);
      expect(readLibrary).toHaveBeenCalledTimes(1);
      expect.soft(directSiteRead).not.toHaveBeenCalled();
      expect.soft(inventory).toHaveBeenCalledTimes(1);
      const surface = mounted.kit.context.surface;
      active = false;
      await act(async () => mounted!.kit.updateSurface(surface));
      expect(readLibrary).toHaveBeenCalledTimes(1);
      const addition = /"kind":"append","id":"([^"]+)"/.exec(sessions[0]!.prompt!)?.[1];
      expect(addition).toBeDefined();
      terms = [{ id: `${keywordAdditionTermPrefix(addition!)}1`, keyword: 'pricing optimization', priority: 1, source: 'agent' }];
      active = true;
      await act(async () => mounted!.kit.updateSurface(surface));
      await vi.waitFor(() => expect(readLibrary).toHaveBeenCalledTimes(2));
      expect.soft(directSiteRead).not.toHaveBeenCalled();
      expect.soft(inventory).toHaveBeenCalledTimes(1);
      expect(mounted.text()).toContain('pricing optimization');
    } finally {
      await mounted?.dispose();
      mounted = undefined;
      await rail.dispose();
      store.dispose();
    }
  });

  it('opens a Desktop lab run started while viewing Mobile, using single-run copy', async () => {
    const boundary = handlers(false, []);
    const desktop = { ...LAB_RUN, id: 'desktop-run', url: SITES[0]!.baseUrl, strategy: 'desktop' };
    let saved = false;
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (call.action === 'deployments.environments.analytics.query')
        throw new PluginError({ code: 'hosted_analytics_not_configured' });
      if (localId === SEO_ACTION_IDS.cwvRead) {
        const { formFactor } = call.input as { formFactor: string };
        return json({ ...CWV, lab: saved && formFactor === 'DESKTOP' ? [desktop] : [] });
      }
      if (localId === SEO_ACTION_IDS.cwvLabRun) {
        expect(call.input).toMatchObject({ formFactor: 'DESKTOP' });
        saved = true;
        return json({ status: 'measured', run: desktop });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await mounted.pressByName('Run lab audit');
    await act(async () => {
      const desktopOption = (await mounted!.kit.getAllByRole('radio', { name: 'Desktop' })).at(-1);
      expect(desktopOption).toBeDefined();
      await mounted!.kit.press(desktopOption!);
    });
    await act(async () => mounted!.byTestId('seo-lab-run')!.click());
    await vi.waitFor(() => expect(mounted!.byTestId('seo-lab-row-desktop-run')).not.toBeNull());
    expect(mounted.text()).toContain('Lab metrics');
    expect(mounted.text()).toContain('1 PageSpeed run');
  });

  it.each([
    ['lighthouse_missing', 'Install Lighthouse on this Machine to measure with Local Chrome.'],
    ['chrome_missing', 'Install Chrome or Chromium on this Machine to measure with Local Chrome.'],
  ])('says what Local Chrome needs (%s) and falls back to PageSpeed Insights', async (cause, line) => {
    const boundary = handlers(false, []);
    const labCalls: unknown[] = [];
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (call.action === 'deployments.environments.analytics.query')
        throw new PluginError({ code: 'hosted_analytics_not_configured' });
      if (localId === SEO_ACTION_IDS.cwvRead) return json(CWV);
      if (localId === SEO_ACTION_IDS.cwvLabRun) {
        labCalls.push(call.input);
        return (call.input as { runner?: string }).runner === 'local'
          ? json({ status: 'unavailable', cause })
          : json({ status: 'measured', run: { ...LAB_RUN, id: 'psi-run' }, diff: null });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await mounted.pressByName('Run lab audit');
    await act(async () => {
      const local = (await mounted!.kit.getAllByRole('radio')).find(({ name }) => name?.includes('Local Chrome'));
      expect(local).toBeDefined();
      await mounted!.kit.press(local!);
    });
    await act(async () => mounted!.byTestId('seo-lab-run')!.click());
    await settle(mounted, line);
    expect(labCalls[0]).toMatchObject({ siteId: SITES[0]!.id, runner: 'local' });
    await mounted.pressByName('Run with PageSpeed Insights');
    await vi.waitFor(() => expect(labCalls).toHaveLength(2));
    expect(labCalls[1]).toMatchObject({ runner: 'psi' });
  });

  it('says that PageSpeed Insights can\u2019t open a local test site and measures it on Local Chrome instead', async () => {
    const boundary = handlers(false, []);
    const runners: unknown[] = [];
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (call.action === 'deployments.environments.analytics.query')
        throw new PluginError({ code: 'hosted_analytics_not_configured' });
      if (localId === SEO_ACTION_IDS.cwvRead) return json(CWV);
      if (localId === SEO_ACTION_IDS.cwvLabRun) {
        const { runner } = call.input as { runner?: string };
        runners.push(runner);
        return runner === 'psi' ? json({ status: 'unavailable', cause: 'site_address_disallowed' })
          : json({ status: 'measured', run: { ...LAB_RUN, id: 'local-run', source: 'local' }, diff: null });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await mounted.pressByName('Run lab audit');
    await act(async () => mounted!.byTestId('seo-lab-run')!.click());
    await settle(mounted, 'PageSpeed Insights measures public pages only.');
    expect(mounted.text()).toContain('PageSpeed Insights measures public pages only.');
    await mounted.pressByName('Run on Local Chrome');
    await vi.waitFor(() => expect(runners).toEqual(['psi', 'local']));
  });

  it('says that PageSpeed Insights needs a key instead of asking to try again', async () => {
    const boundary = handlers(false, []);
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (call.action === 'deployments.environments.analytics.query')
        throw new PluginError({ code: 'hosted_analytics_not_configured' });
      if (localId === SEO_ACTION_IDS.cwvRead) return json(CWV);
      if (localId === SEO_ACTION_IDS.cwvLabRun) return json({ status: 'unavailable', cause: 'psi_key_required' });
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await mounted.pressByName('Run lab audit');
    await act(async () => mounted!.byTestId('seo-lab-run')!.click());
    await settle(mounted, 'PageSpeed Insights needs a Google API key on this Machine.');
    expect(await mounted.getByRole('button', { name: 'Set up with agent' })).toBeTruthy();
  });

  it('pulls fresh Chrome field data through cwv/sync and says when CrUX needs a key', async () => {
    const boundary = handlers(false, []);
    const syncs: unknown[] = [];
    let reads = 0;
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (call.action === 'deployments.environments.analytics.query')
        throw new PluginError({ code: 'hosted_analytics_not_configured' });
      if (localId === SEO_ACTION_IDS.cwvRead) { reads += 1; return json(CWV); }
      if (localId === SEO_ACTION_IDS.cwvSync) {
        syncs.push(call.input);
        return json(syncs.length === 1 ? { status: 'unavailable', cause: 'crux_key_required' } : { status: 'synced', periods: 25 });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await settle(mounted, 'Chrome users');
    await vi.waitFor(() => expect(reads).toBe(1));
    await mounted.pressByName('Refresh Chrome data');
    await settle(mounted, 'CrUX API key');
    expect(syncs[0]).toEqual({ siteId: SITES[0]!.id, url: SITES[0]!.baseUrl, formFactor: 'PHONE' });
    expect(mounted.text()).toContain('CrUX API key');
    expect(reads).toBe(1);
    await mounted.pressByName('Refresh Chrome data');
    await vi.waitFor(() => expect(reads).toBe(2));
    expect(mounted.text()).not.toContain('CrUX API key');
  });

  it.each(['machine', 'cloud'] as const)('reads IndexNow receipts and retries through the %s site placement', async placement => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, indexNowKey: 'fathom-indexnow-key' };
    const submits: unknown[] = [];
    let receiptReads = 0;
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items: [site], nextCursor: null });
      if (localId === SEO_ACTION_IDS.indexNowReceipts) {
        receiptReads += 1;
        return json({ nextCursor: null, placement, items: [{ key: 'dpl-141', deploymentId: 'dpl-141', host: 'fathom.dev', receiptRevision: 3,
          status: receiptReads > 1 ? 'accepted' : placement === 'cloud' ? 'refused' : 'rate_limited',
          ...(receiptReads === 1 && placement === 'cloud' ? { code: 'indexnow_key_mismatch' } : {}),
          submitted: receiptReads > 1 ? 12 : 0, total: 12 }] });
      }
      if (localId === SEO_ACTION_IDS.indexNowSubmit) {
        submits.push(call.input);
        return json({ status: 'settled', hosts: [{ host: 'fathom.dev', status: 'accepted', submitted: 12, total: 12 }] });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: site.id });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Search sources');
    await settle(mounted, placement === 'cloud' ? 'The published IndexNow key does not match the site setting.' : '429');
    expect(mounted.text()).toContain('Deploy 9c1e07b');
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: expect.objectContaining({ localId: SEO_ACTION_IDS.indexNowReceipts }), input: { siteId: site.id } }));
    await mounted.pressByName('Retry');
    await vi.waitFor(() => expect(receiptReads).toBe(2));
    expect(submits[0]).toEqual({ siteId: site.id, deploymentId: 'dpl-141', host: 'fathom.dev', receiptRevision: 3, retry: true });
    await settle(mounted, '12 pages');
    if (placement === 'cloud') {
      expect(mounted.text()).not.toContain('Submit changed pages from 4f2a91c');
      return;
    }
    await mounted.pressByName('Submit changed pages from 4f2a91c');
    await vi.waitFor(() => expect(submits).toHaveLength(2));
    expect(submits[1]).toEqual({ siteId: site.id, deploymentId: 'dpl-142' });
  });

  it('checks one exact deploy receipt without advancing the IndexNow history page', async () => {
    const boundary = handlers(false, []);
    const site = { ...SITES[0]!, indexNowKey: 'fathom-indexnow-key' };
    const reads: unknown[] = [];
    const executeAction = async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitesList) return json({ items: [site], nextCursor: null });
      if (localId === SEO_ACTION_IDS.indexNowReceipts) {
        reads.push(call.input);
        const { deploymentId, after } = call.input as { deploymentId?: string; after?: unknown };
        if (deploymentId === 'dpl-142' || after) {
          return json({ nextCursor: null, placement: 'machine', items: [] });
        }
        return json({ nextCursor: { key: 'dpl-141', host: 'fathom.dev' },
          placement: 'machine', items: [{ key: 'dpl-141', deploymentId: 'dpl-141', host: 'fathom.dev',
            status: 'accepted', submitted: 12, total: 12 }] });
      }
      return boundary.executeAction(call);
    };
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: site.id });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Search sources');
    await settle(mounted, 'Submit changed pages from 4f2a91c');
    expect(reads).toEqual([{ siteId: site.id }, { siteId: site.id, deploymentId: 'dpl-142' }]);
    expect(mounted.text()).toContain('Submit changed pages from 4f2a91c');
    expect(mounted.text()).toContain('Load more receipts');
  });

  it('sets the IndexNow key from the site form', async () => {
    const boundary = handlers(false, []);
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.siteSave) return json({ site: { ...SITES[0]!, ...(call.input as object) } });
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Edit site');
    const type = async (value: string) => act(async () => {
      const field = document.querySelector<HTMLInputElement>('input[aria-label="IndexNow key"]');
      expect(field).not.toBeNull();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
      field!.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    await type('bad');
    await mounted.getByRole('button', { name: 'Save changes', state: { disabled: true } });
    await type('fathom-indexnow-key');
    expect(mounted.text()).toContain('https://fathom.dev/fathom-indexnow-key.txt');
    await mounted.pressByName('Save changes');
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: expect.objectContaining({ localId: SEO_ACTION_IDS.siteSave }),
      input: expect.objectContaining({ id: SITES[0]!.id, indexNowKey: 'fathom-indexnow-key' }) }));
  });

  it('moves through the SEO placement Action and transfers history without opening a guided Session', async () => {
    const sessions: unknown[] = [];
    const boundary = handlers(false, sessions);
    let placement: { kind: 'machine'; machineId: string } | { kind: 'cloud' } = {
      kind: 'machine', machineId: SITES[0]!.homeMachineId,
    };
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (localId === SEO_ACTION_IDS.sitePlacement) return json({ placement: {
        revision: placement.kind === 'machine' ? 1 : 3, placement,
      } });
      if (localId === SEO_ACTION_IDS.siteMove) {
        placement = { kind: 'cloud' };
        return json({ revision: 3, placement });
      }
      return boundary.executeAction(call);
    });
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await settle(mounted, '11.7k');
    await selectSiteAction(mounted, 'Move site');
    await settle(mounted, 'Now on dev-box-2');
    await mounted.pressByName('Move to Happier Cloud');
    await vi.waitFor(() => expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: expect.objectContaining({ localId: SEO_ACTION_IDS.siteMove }),
      input: { siteId: SITES[0]!.id, destination: { kind: 'cloud' } },
    })));
    expect(sessions).toHaveLength(0);
    await settle(mounted, 'Now on Happier Cloud');
    await vi.waitFor(() => expect(mounted!.text()).toContain('History on Happier Cloud'));
    await mounted.dispose();
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: SITES[0]!.id });
    await vi.waitFor(() => expect(mounted!.text()).toContain('History on Happier Cloud'));
  });

  it('reads Speed without running a lab audit, and inspects a URL read-only only when it is opened', async () => {
    const boundary = handlers(false, []);
    let inspectionRequests = 0;
    const executeAction = vi.fn(async (call: { action: unknown; input?: unknown }) => {
      const { localId } = call.action as { localId?: string };
      if (call.action === 'deployments.environments.analytics.query')
        throw new PluginError({ code: 'hosted_analytics_not_configured' });
      if (localId === SEO_ACTION_IDS.cwvRead) return json(CWV);
      if (localId === SEO_ACTION_IDS.keywordsList)
        return json({ nextCursor: null, items: [{ id: 'core', name: 'Core product', terms: [
          { id: 't1', keyword: 'growth', priority: 3, source: 'gsc', targetUrl: 'https://fathom.dev/pricing' },
        ] }], tracking: { gsc: { status: 'ready', evidence: {
          periods: { current: null, prior: null },
          terms: [{ keyword: 'growth', coverage: 'pending', current: null, prior: null, delta: null, competingPages: 2 }],
          cannibalization: { status: 'observed', findings: [{ keyword: 'growth',
            urls: ['https://fathom.dev/pricing', 'https://fathom.dev/compare/plans'] }] },
        } }, bing: null } });
      if (localId === SEO_ACTION_IDS.gscInspect) {
        inspectionRequests += 1;
        if (inspectionRequests === 1) throw new PluginError({ code: 'gsc_invalid_response' });
        return json({ inspectionResult: { indexStatusResult: { verdict: 'PASS',
          userCanonical: 'https://fathom.dev/pricing', googleCanonical: 'https://fathom.dev/plans',
          lastCrawlTime: '2026-12-02T06:14:00Z', sitemap: [] } } });
      }
      return boundary.executeAction(call);
    });
    const called = (localId: string) =>
      executeAction.mock.calls.some(([{ action }]) => (action as { localId?: string }).localId === localId);
    mounted = await mountSeoSurface(renderSeoSurface, { ...boundary, executeAction }, { siteId: 'site-fathom' });
    await settle(mounted, '11.7k');

    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Speed' })));
    await settle(mounted, 'Chrome users');
    await vi.waitFor(() => expect(called(SEO_ACTION_IDS.cwvRead)).toBe(true));
    expect(mounted.text()).toContain('Add Analytics with agent');
    expect(called(SEO_ACTION_IDS.cwvLabRun)).toBe(false);

    await act(async () => mounted!.kit.press(await mounted!.getByRole('tab', { name: 'Keywords' })));
    await settle(mounted, 'growth');
    expect(mounted.text()).toContain('2 pages compete');
    expect(called(SEO_ACTION_IDS.gscInspect)).toBe(false);
    const row = (await mounted.kit.getAllByRole('button')).find(({ name }) => name?.includes('growth'));
    expect(row).toBeDefined();
    await act(async () => mounted!.kit.press(row!));
    await vi.waitFor(() => expect(inspectionRequests).toBe(1));
    await settle(mounted, 'Search Console returned an unreadable response.');
    expect(mounted.text()).toContain('Search Console returned an unreadable response.');
    await mounted.pressByName('Retry');
    await mounted.getByRole('button', { name: 'Fix canonical with agent' });
    expect(inspectionRequests).toBe(2);
    expect(executeAction).toHaveBeenCalledWith(expect.objectContaining({
      action: expect.objectContaining({ localId: SEO_ACTION_IDS.gscInspect }),
      input: expect.objectContaining({ url: 'https://fathom.dev/pricing',
        connectedAccount: expect.objectContaining({ accountId: 'gsc-fathom' }) }),
    }));
    expect(await mounted.queryByRole('button', { name: 'Request indexing' })).toBeUndefined();
  });
});
