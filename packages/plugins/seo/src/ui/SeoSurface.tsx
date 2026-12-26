/**
 * The site page surface: reads the site's history through the plugin's own Actions on its home Machine, keeps it
 * live through the `history` Resource (pushed when a crawl or sync commits), maps every read through `model.ts`, and
 * turns "… with agent" into a New Session through the host. Pages below it take typed props only.
 */
import { useSeoWords } from './useSeoWords.js';
import { useDataForSeoOffered } from './useDataForSeoResearch.js';
import type { PluginTranslate } from '@happier-dev/plugin-ui';
import { formatSeoNumber } from './seoIntlCache.js';
import { inSentence } from './words.js';
import * as React from 'react';
import {
  defineUiSurface,
  useExecutePluginAction,
  usePluginHostApi,
  LoadingState,
  Action,
  ErrorState,
  Button,
  Row,
  ScrollArea,
  Stack,
  Text,
  usePluginTranslation,
} from '@happier-dev/plugin-ui';
import type { RenderSurface } from '@happier-dev/plugin-sdk/ui';
import type { SeoDeployComparisonReport } from '../gsc.js';
import type { Site } from '../sites.js';
import { bingServiceRef, gscServiceRef, PRODUCT_CONTEXT_PATH, SEO_ACTION_IDS, SEO_PLUGIN_ID } from '../seoActionIds.js';
import {
  auditIssues,
  comparisonWindow,
  formatDay,
  changeRows,
  chartDays,
  crawlRows,
  crawledPageRow,
  deployMarkers,
  diffBanners,
  fixCriticalIntent,
  fixIssueIntent,
  formatMoment,
  growthView,
  issueCounts,
  missingTags,
  shareTags,
  overviewKpis,
  pagePath,
  pagesText,
  queryRow,
  searchPageRow,
  siteHealth,
  siteHeader,
  type SeoAgentIntent,
  type SeoAuditRead,
  type SeoCrawlList,
  type SeoCrawledPage,
  type SeoDiff,
  type SeoGrowthFilters,
  type SeoKeywordMetric,
  type SeoPeriod,
  type SeoReport,
  type SeoSeverity,
} from './model.js';
import { SeoFirstRun, SeoSitePage, type SeoSiteTab } from './SitePage.js';
import {
  SeoOverview,
  type SeoDevice,
  type SeoOverviewHistory,
} from './Overview.js';
import { SeoAudit, type SeoAuditMode } from './Audit.js';
import { SeoGrowthTab, type SeoGrowthSubtab, type SeoPlaybooksProps } from './Growth.js';
import { mergeCrawlDiff, useSeoHistory } from './historyReads.js';
import { useSeoSites } from './siteReads.js';
import { SeoSiteForm, siteSettings } from './SiteForm.js';
import { useSeoPlaybooks } from './useSeoPlaybooks.js';
import { SeoReadFailure } from './SeoReadFailure.js';
import { errorCode, seoFailure, useSeoPagedRead, useSeoRead, type SeoFailure } from './useSeoRead.js';
import { SeoLinkGraph, SeoAiBots, SeoUrlInspection, SeoSearchSources } from './Crawl.js';
import { findingSummary, indexNowReceipts, inspectionView, type SeoIndexNowReceiptRow } from './crawlModel.js';
import { growthPlacementHasCloudHistory } from '@happier-dev/plugin-sdk/protocol';
import { SeoSiteMoveSurface, useSeoSitePlacement } from './SiteMove.js';
import { SeoKeywordLibrarySurface, SeoSiteKeywordsSurface } from './KeywordsSurface.js';
import { SeoSiteReferrals } from './ReferralsSurface.js';
import { SeoSiteSpeed } from './SpeedSurface.js';
import { SeoSiteLearning } from './Learning.js';
import { sourceSetup } from './sources.js';

const action = (localId: string) => ({ pluginId: SEO_PLUGIN_ID, localId });
export { SEO_HISTORY_RESOURCE } from './historyReads.js';
const OFFLINE_CODE = 'seo_history_machine_unavailable';
const SITE_GONE = { code: 'seo_site_not_found' } as const;

type CrawlPages = { items: SeoCrawledPage[]; nextCursor: string | null };
type ReceiptCursor = { key: string; host: string };
type ReceiptPage = { items: SeoIndexNowReceiptRow[]; nextCursor: ReceiptCursor | null; placement?: 'cloud' | 'machine' };

function MoreSeoRows({ title, paging }: Readonly<{
  title: string;
  paging: { hasMore: boolean; busy: boolean; failure?: SeoFailure; loadMore: () => void };
}>) {
  if (paging.failure) return <Action.Failure layout="centered" execution={paging.failure} onRetry={paging.loadMore} />;
  return paging.hasMore ? <Button title={title} size="small" variant="plain" busy={paging.busy} onPress={paging.loadMore} /> : null;
}

/** What `indexnow/submit` answered when it sent nothing, in words. */
const indexNowNotes = (text: PluginTranslate): Readonly<Record<string, string>> => ({
  disabled: text('plugins.seo.ui.indexnowIsOffForThis', 'IndexNow is off for this site. Add its key in Edit site.'),
  crawl_unavailable: text('plugins.seo.ui.thatDeployHasNoFinished', 'That deploy has no finished crawl yet. Crawl the site, then submit again.'),
  no_baseline: text('plugins.seo.ui.thereIsNoEarlierCrawl', 'There is no earlier crawl to compare with, so no changed pages to send yet.'),
  no_changes: text('plugins.seo.ui.noPublicPagesChangedIn', 'No public pages changed in that deploy, so nothing was sent.'),
});

function parseHistory(content: Readonly<{ bytes: Uint8Array }> | undefined): SeoCrawlList | null {
  if (!content) return null;
  try {
    return JSON.parse(new TextDecoder().decode(content.bytes)) as SeoCrawlList;
  } catch {
    return null;
  }
}

function DeploySearchImpact({ crawlId, read, reportRevision }: Readonly<{
  crawlId: string;
  reportRevision: number;
  read: (crawlId: string, signal: AbortSignal) => Promise<SeoDeployComparisonReport['deployComparison']>;
}>) {
  const words = useSeoWords();
  const { text } = words;
  const [comparison, retry] = useSeoRead(signal => read(crawlId, signal), [read, crawlId, reportRevision]);
  if (comparison.kind === 'loading') return <LoadingState title={text('plugins.seo.ui.readingSearchImpact', 'Reading Search impact')} />;
  if (comparison.kind === 'failed') return <Action.Failure layout="centered" execution={comparison.failure} title={text('plugins.seo.ui.searchImpactCouldNotBe', 'Search impact could not be read')} onRetry={retry} />;
  const value = comparison.value;
  if (value?.status !== 'comparable') {
    return <Text value={text('plugins.seo.ui.finalSearchConsoleDataIs', 'Final Search Console data is still needed for both comparison periods.')} />;
  }
  return (
    <Stack gap="small">
      <Text variant="meta" value={text('plugins.seo.ui.comparedWith3', '{before} compared with {after}', {
        before: `${formatDay(value.before.startDate, words.locale)} – ${formatDay(value.before.endDate, words.locale)}`,
        after: `${formatDay(value.after.startDate, words.locale)} – ${formatDay(value.after.endDate, words.locale)}` })} />
      {value.incomplete ? <Text variant="meta" value={text('plugins.seo.ui.atLeastOnePeriodContains', 'At least one period contains only the reported top pages.')} /> : null}
      {value.changes.length === 0 ? <Text value={text('plugins.seo.ui.noDeclinesInImpressionsWere', 'No declines in impressions were observed on the compared pages.')} /> : null}
      {value.changes.map(change => (
        <Row key={change.url} gap="small" wrap>
          <Text variant="label" value={pagePath(change.url)} />
          <Text variant="meta" value={change.impressionsDelta === null ? text('plugins.seo.ui.outsideTheReportedTopPages', 'Outside the reported top pages')
            : text('plugins.seo.ui.impressions2', '{count} impressions', { count: `−${formatSeoNumber(Math.abs(change.impressionsDelta), words.locale)}` })} />
        </Row>
      ))}
    </Stack>
  );
}


export function SeoSiteSurface(
  props: Readonly<{ siteId: string; initialSite?: Site; now?: number }>,
) {
  const words = useSeoWords();
  const { text } = words;
  const hostApi = usePluginHostApi();
  const { siteId, initialSite } = props;
  const now = props.now ?? Date.now();
  const exec = React.useCallback(
    <T,>(
      localId: string,
      input: Record<string, unknown>,
      signal: AbortSignal,
    ) =>
      hostApi.executeAction(action(localId), input as never, {
        signal,
      }) as Promise<T>,
    [hostApi],
  );

  const [tab, setTab] = React.useState<SeoSiteTab>('overview');
  const [siteForm, setSiteForm] = React.useState<'edit' | 'add' | { connectGscAccount: string } | null>(null);
  const [savedSite, setSavedSite] = React.useState<Site | null>(null);
  const [removed, setRemoved] = React.useState(false);
  const [extensions, setExtensions] = React.useState<SeoAuditRead | null>(null);
  const [keywordMetrics, setKeywordMetrics] = React.useState<Readonly<Record<string, SeoKeywordMetric>>>();
  const [period, setPeriod] = React.useState<SeoPeriod>('28d');
  const [device, setDevice] = React.useState<SeoDevice>('all');
  const [auditMode, setAuditMode] = React.useState<SeoAuditMode>('audit');
  const [openIssueId, setOpenIssueId] = React.useState<string | null>(null);
  const [auditSearch, setAuditSearch] = React.useState('');
  const [severity, setSeverity] = React.useState<readonly SeoSeverity[] | null>(
    null,
  );
  const [diffCrawlId, setDiffCrawlId] = React.useState<string | null>(null);
  const [growthTab, setGrowthTab] =
    React.useState<SeoGrowthSubtab>('opportunities');
  const [growthSearch, setGrowthSearch] = React.useState('');
  const [inspectUrl, setInspectUrl] = React.useState<string | null>(null);
  const [showSources, setShowSources] = React.useState(false);
  const [showMove, setShowMove] = React.useState(false);
  const [indexNowTarget, setIndexNowTarget] = React.useState<string | null>(null);
  const [indexNowNote, setIndexNowNote] = React.useState<string | null>(null);
  const [filters, setFilters] = React.useState<SeoGrowthFilters>({
    minImpressions: null,
    maxDifficulty: null,
  });

  const { value: inventory } = useSeoSites({ enabled: initialSite === undefined });
  const site = savedSite ?? initialSite ?? inventory.value?.find(candidate => candidate.id === siteId);
  const placement = useSeoSitePlacement(site?.id);
  const connectedAccount = site?.gscConnectedAccountId
    ? { service: gscServiceRef, accountId: site.gscConnectedAccountId } : null;
  const searchAccountId = connectedAccount?.accountId;
  const readDeployImpact = React.useCallback(async (crawlId: string, signal: AbortSignal) => {
    const report = await exec<SeoDeployComparisonReport>(SEO_ACTION_IDS.gscReport, { siteId, compareDeployCrawlId: crawlId, comparisonOnly: true,
      connectedAccount: { service: gscServiceRef, accountId: searchAccountId },
      ...(device !== 'all' ? { device } : {}),
    }, signal);
    return report.deployComparison;
  }, [device, exec, searchAccountId, siteId]);
  const [machineRead] = useSeoRead(
    site ? (signal) => hostApi.readMachineDisplayName(
      { serverId: site.serverId, machineId: site.homeMachineId }, { signal },
    ) : null,
    [hostApi, site?.serverId, site?.homeMachineId],
  );

  // Crawls are pushed: the history Resource re-reads crawls.list whenever a crawl or sync commits on the home Machine.
  const { resource: historyResource, refresh: refreshHistory, machineUnavailable } = useSeoHistory(siteId);
  const [homeCrawls] = useSeoRead(
    site && machineUnavailable ? signal => exec<SeoCrawlList>(SEO_ACTION_IDS.crawlsList, { siteId }, signal) : null,
    [exec, site?.id], true,
  );
  const crawlsFromHome = machineUnavailable && homeCrawls.kind === 'ready' ? homeCrawls.value : null;
  const { crawls, latest, deploymentCrawlIds } = React.useMemo(() => {
    const crawls = crawlsFromHome ?? parseHistory(historyResource.value);
    return {
      crawls,
      latest: crawls?.items.find((item) => item.state === 'succeeded') ?? null,
      // The Search report includes deployment attempts regardless of crawl outcome.
      deploymentCrawlIds: JSON.stringify(crawls?.items.filter((item) => item.deploymentId !== null)
        .map((item) => item.crawlId) ?? []),
    };
  }, [crawlsFromHome, historyResource.value]);
  const latestCrawlId = latest?.crawlId ?? null;
  const syncedAt = crawls?.searchSyncedAt ?? null;
  const [historyBaseline, setHistoryBaseline] = React.useState({ siteId, seen: false,
    syncedAt, latestCrawlId, deploymentCrawlIds, auditRevision: 0, reportRevision: 0 });
  const [metricsOffered] = useDataForSeoOffered(hostApi, tab === 'growth');
  const [reportRead, retryReport] = useSeoRead(
    site
      ? (signal) =>
          exec<SeoReport>(
            SEO_ACTION_IDS.gscReport,
            { siteId },
            signal,
          )
      : null,
    [exec, site?.id, historyBaseline.reportRevision],
  );
  const [filteredReport, retryFilteredReport] = useSeoRead(
    site && connectedAccount && device !== 'all'
      ? signal => exec<SeoReport>(SEO_ACTION_IDS.gscReport, { siteId, connectedAccount, device }, signal)
      : null,
    [exec, site?.id, connectedAccount?.accountId, device, historyBaseline.reportRevision],
    true,
  );
  const [auditRead, retryAudit] = useSeoRead(
    site
      ? (signal) => exec<SeoAuditRead>(SEO_ACTION_IDS.audit, { siteId }, signal)
      : null,
    [exec, site?.id, historyBaseline.auditRevision],
  );

  if (historyBaseline.siteId !== siteId || (crawls && (!historyBaseline.seen ||
    historyBaseline.syncedAt !== syncedAt || historyBaseline.latestCrawlId !== latestCrawlId ||
    historyBaseline.deploymentCrawlIds !== deploymentCrawlIds))) {
    const sameSite = historyBaseline.siteId === siteId;
    const laterHistory = sameSite && historyBaseline.seen;
    const firstHistory = sameSite && !historyBaseline.seen && site ? crawls : null;
    const auditedCrawlId = auditRead.kind === 'ready' ? auditRead.value.crawl?.crawlId ?? null : null;
    const firstAuditNeedsRefresh = firstHistory !== null && (syncedAt !== null || auditedCrawlId !== latestCrawlId);
    // The full Report does not expose a Search sync or the successful crawl behind its opportunities.
    const firstReportNeedsRefresh = firstHistory !== null && (syncedAt !== null || latestCrawlId !== null ||
      firstHistory.items.some(item => item.deploymentId !== null));
    const crawlOrSyncChanged = laterHistory &&
      (historyBaseline.syncedAt !== syncedAt || historyBaseline.latestCrawlId !== latestCrawlId);
    const deploymentsChanged = laterHistory && historyBaseline.deploymentCrawlIds !== deploymentCrawlIds;
    setHistoryBaseline({ siteId, seen: crawls !== null, syncedAt, latestCrawlId, deploymentCrawlIds,
      auditRevision: historyBaseline.auditRevision + Number(firstAuditNeedsRefresh || crawlOrSyncChanged),
      reportRevision: historyBaseline.reportRevision + Number(firstReportNeedsRefresh || crawlOrSyncChanged || deploymentsChanged) });
  }
  const diffPaging = useSeoPagedRead<SeoDiff, string>(
    site && tab === 'audit' && auditMode === 'diff' && diffCrawlId
      ? (after, signal) => exec(SEO_ACTION_IDS.crawlDiff, { siteId, crawlId: diffCrawlId, ...(after ? { after } : {}) }, signal) : null,
    mergeCrawlDiff, [exec, site?.id, diffCrawlId],
  );
  const { result: diffRead, retry: retryDiff } = diffPaging;

  const baselineAudit = auditRead.kind === 'ready' ? auditRead.value : null;
  const audit = React.useMemo(() => baselineAudit?.crawl && extensions?.crawl?.crawlId === baselineAudit.crawl.crawlId
    ? { ...baselineAudit, extensions: extensions.extensions, sourceErrors: extensions.sourceErrors }
    : baselineAudit, [baselineAudit, extensions]);
  const issues = React.useMemo(() => audit ? auditIssues(audit, words) : [], [audit, words]);
  const openCard = issues.find(issue => issue.id === openIssueId && issue.code === 'missing_og_card');
  const auditedCrawlId = audit?.crawl?.crawlId;
  const cardPaging = useSeoPagedRead<CrawlPages, string>(
    site && tab === 'audit' && auditMode === 'audit' && openCard && auditedCrawlId
      ? (after, signal) => exec(SEO_ACTION_IDS.pagesList, {
          siteId, crawlId: auditedCrawlId, urls: openCard.pages, ...(after ? { after } : {}),
        }, signal) : null,
    (previous, next) => ({ ...next, items: [...previous.items, ...next.items] }), [exec, site?.id, auditedCrawlId, openCard],
  );
  const cardPagesRead = cardPaging.result;
  const crawlPaging = useSeoPagedRead<CrawlPages, string>(
    site && tab === 'growth' && growthTab === 'crawled' && latestCrawlId
      ? (after, signal) => exec(SEO_ACTION_IDS.pagesList, { siteId, crawlId: latestCrawlId, ...(after ? { after } : {}) }, signal) : null,
    (previous, next) => ({ ...next, items: [...previous.items, ...next.items] }), [exec, site?.id, latestCrawlId],
  );
  const { result: crawlPagesRead, retry: retryCrawlPages } = crawlPaging;

  // URL Inspection is read only and runs when the person opens a page's inspection, never on render.
  const [inspectionRead, retryInspection] = useSeoRead(
    site && inspectUrl && connectedAccount
      ? (signal) => exec<{ inspectionResult: unknown }>(SEO_ACTION_IDS.gscInspect,
          { siteId, url: inspectUrl, connectedAccount }, signal)
      : null,
    [exec, site?.id, inspectUrl, connectedAccount?.accountId], true,
  );

  const receiptPaging = useSeoPagedRead<ReceiptPage, ReceiptCursor>(
    site && showSources && site.indexNowKey
      ? (after, signal) => exec(SEO_ACTION_IDS.indexNowReceipts, after ? { siteId, after } : { siteId }, signal)
      : null,
    (previous, next) => ({ ...next, items: [...previous.items, ...next.items], placement: next.placement ?? previous.placement }),
    [exec, site?.id, site?.indexNowKey],
  );
  const { result: receiptsRead, retry: retryReceipts } = receiptPaging;
  const report = reportRead.kind === 'ready' ? reportRead.value : null;
  const latestDeploy = React.useMemo(() => showSources ? [...(report?.deploys ?? [])].sort((a, b) =>
    (b.deploymentObservedAt ?? b.startedAt) - (a.deploymentObservedAt ?? a.startedAt))[0] : undefined,
  [showSources, report]);
  const machineReceipts = receiptsRead.kind === 'ready' && (receiptsRead.value.placement ?? 'machine') === 'machine'
    ? receiptsRead.value : undefined;
  const lastDeployHasReceipt = machineReceipts?.items.some(receipt => receipt.deploymentId === latestDeploy?.deploymentId);
  const checkLatestDeploy = showSources && machineReceipts && latestDeploy && receiptPaging.hasMore && !lastDeployHasReceipt;
  const [latestReceipts, retryLatestReceipts] = useSeoRead<ReceiptPage>(checkLatestDeploy
    ? (signal) => exec(SEO_ACTION_IDS.indexNowReceipts, { siteId, deploymentId: latestDeploy.deploymentId }, signal)
    : null, [exec, siteId, latestDeploy?.deploymentId], true);

  const crawl = useExecutePluginAction(action(SEO_ACTION_IDS.crawlRun));
  const indexNow = useExecutePluginAction(action(SEO_ACTION_IDS.indexNowSubmit));
  const sync = useExecutePluginAction(action(SEO_ACTION_IDS.gscSync));
  const saveAccount = useExecutePluginAction(action(SEO_ACTION_IDS.siteSave));
  const syncBing = useExecutePluginAction(action(SEO_ACTION_IDS.searchSync));
  const [pickerFailure, setPickerFailure] = React.useState<SeoFailure | null>(null);
  const remove = useExecutePluginAction(action(SEO_ACTION_IDS.siteRemove));
  const enrichAudit = useExecutePluginAction(action(SEO_ACTION_IDS.audit));
  const keyword = useExecutePluginAction(action(SEO_ACTION_IDS.keywordMetric));
  const [keywordMissing, setKeywordMissing] = React.useState(false);
  const crawlNow = async () => {
    const result = await crawl.execute({ siteId, trigger: 'manual' });
    if (result.status === 'success' && historyResource.subscription !== 'live') {
      await refreshHistory();
    }
  };
  const openAgent = React.useCallback(
    (intent: SeoAgentIntent) => {
      void hostApi.openNewSession({
        sessionName: intent.title,
        prompt: intent.prompt,
        ...(intent.skill ? { skills: [intent.skill] } : {}),
        ...(site ? { placement: { kind: 'exactTarget' as const, serverId: site.serverId,
          machineId: site.workspaceTarget?.machineId ?? site.homeMachineId,
          ...(site.workspaceTarget ? { directory: site.workspaceTarget.directory } : {}) } } : {}),
      });
    },
    [hostApi, site],
  );
  const showPlaybooks = tab === 'growth' && growthTab === 'opportunities' && reportRead.kind === 'ready';
  const playbooks = useSeoPlaybooks(showPlaybooks);
  const [contextRead] = useSeoRead(
    showPlaybooks && site?.workspaceTarget ? signal => exec<{ context: SeoPlaybooksProps['context'] }>(
      SEO_ACTION_IDS.siteContext, { siteId }, signal) : null,
    [exec, site?.id, site?.workspaceTarget?.directory], true,
  );

  /** One read of a connected search source, after connecting it and whenever the person asks again. */
  async function readSource(source: 'gsc' | 'bing', { gscProperty, gscConnectedAccountId, bingProperty, bingConnectedAccountId }: Site) {
    const property = source === 'gsc' ? gscProperty : bingProperty;
    const accountId = source === 'gsc' ? gscConnectedAccountId : bingConnectedAccountId;
    if (!property || !accountId) return;
    const outcome = source === 'gsc'
      ? await sync.execute({ siteId, connectedAccount: { service: gscServiceRef, accountId } })
      : await syncBing.execute({ siteId, source, bingAccount: { service: bingServiceRef, accountId } });
    if (outcome.status === 'success' && historyResource.subscription !== 'live') await refreshHistory();
  }

  if (removed) return <SeoGrowthLanding removedSiteId={siteId} />;
  // Adding or editing a site is a flow sheet over the page it started from.
  const connectGscAccount = typeof siteForm === 'object' ? siteForm?.connectGscAccount : undefined;
  const siteFormSheet = siteForm ? <SeoSiteForm site={siteForm === 'add' ? undefined : site ?? undefined}
    connectGscAccount={connectGscAccount}
    onCancel={() => setSiteForm(null)} onSave={(updated) => {
      if (updated.id === siteId) {
        setSavedSite(updated);
        setDevice('all');
        if (connectGscAccount) void readSource('gsc', updated);
      } else {
        void hostApi.openSurface({ pluginId: SEO_PLUGIN_ID, localId: 'growth' }, { siteId: updated.id });
      }
      setSiteForm(null);
    }} /> : null;

  if (!site) return inventory.error || inventory.value
    ? <SeoReadFailure title={text('plugins.seo.ui.thisSiteCouldNotBe', 'This site could not be read')} error={inventory.error ?? SITE_GONE} />
    : <LoadingState title={text('plugins.seo.ui.readingTheSite', 'Reading the site')} />;
  const machineName = machineRead.kind === 'ready' && machineRead.value.status === 'ready'
    ? machineRead.value.displayName : text('plugins.seo.ui.itsHomeMachine', 'its home Machine');
  const offline =
    [reportRead, auditRead].some(
      (read) => read.kind === 'failed' && read.code === OFFLINE_CODE,
    ) ||
    (!crawlsFromHome && historyResource.error !== undefined &&
      errorCode(historyResource.error) === OFFLINE_CODE);
  const header = siteHeader(site, {
    machineName,
    machineOnline: !offline,
    historyPlacement: placement.read.kind === 'ready' && growthPlacementHasCloudHistory(placement.read.value.placement)
      ? 'cloud' : placement.read.kind === 'loading' ? null : 'machine',
    latestFinalDate: report?.latestFinalDate ?? null,
  }, words);
  const hasSelection = device !== 'all';
  const chartReport = hasSelection && filteredReport.kind === 'ready' ? filteredReport.value : report;
  const days = chartReport ? chartDays(chartReport.daily, period, words) : [];
  const history: SeoOverviewHistory = chartReport
    ? {
        kind: 'ready',
        kpis: overviewKpis(chartReport.daily, period, words),
        days,
        markers: deployMarkers(chartReport, days, { now }, words),
        finalThrough: chartReport.latestFinalDate ? formatDay(chartReport.latestFinalDate, words.locale) : null,
        health: audit ? siteHealth(audit, issues) : null,
        ...(auditRead.kind === 'failed' ? { healthRead: { kind: 'failed' as const, failure: auditRead.failure, onRetry: retryAudit } }
          : auditRead.kind === 'loading' ? { healthRead: { kind: 'loading' as const } } : {}),
        crawlsAfterDeploy: Boolean(site.environmentId && site.crawlAfterDeploy),
        ...(offline ? { offlineCrawlMachine: machineName } : {}),
        healthLine: latest ? text('plugins.seo.ui.fromTheCrawlOf', 'From the crawl of {time}. {pages}.', {
          time: inSentence(formatMoment(latest.startedAt, now, words), words.locale), pages: pagesText(latest.pagesTotal, words) })
          : offline ? '' : text('plugins.seo.ui.noFinishedCrawlYet2', 'No finished crawl yet.'),
        crawls: crawlRows(crawls?.items ?? [], { now }, words),
      }
    : offline
      ? { kind: 'offline', machine: machineName, lastSeen: null }
    : reportRead.kind === 'failed'
      ? {
          kind: 'failed',
          title: text('plugins.seo.ui.searchHistoryCouldNotBe', 'Search history could not be read'),
          failure: reportRead.failure,
          onRetry: retryReport,
        }
      : auditRead.kind === 'failed'
        ? {
            kind: 'failed',
            title: text('plugins.seo.ui.theLatestCrawlCouldNot', 'The latest crawl could not be read'),
            failure: auditRead.failure,
            onRetry: retryAudit,
          }
        : { kind: 'loading' };
  const critical = issues.filter((issue) => issue.severity === 'Critical');
  const counts = issueCounts(issues);
  const diff = diffRead.kind === 'ready' && diffRead.value.crawlId === diffCrawlId ? diffRead.value : null;
  const diffCrawl = diff ? crawls?.items.find((item) => item.crawlId === diff.crawlId) : undefined;
  const auditViewCrawl = auditMode === 'diff' ? diffCrawl : audit !== null ? audit.crawl : latest;
  const sourceError = pickerFailure ?? [saveAccount.execution, sync.execution, syncBing.execution].find(
    outcome => outcome.status === 'error' || outcome.status === 'outcomeUnknown');
  const actionError = [crawl.execution, remove.execution, enrichAudit.execution].find(
    outcome => outcome.status === 'error' || outcome.status === 'outcomeUnknown') ?? sourceError;
  async function onSiteAction(id: string) {
    if (id === 'edit' || id === 'add') setSiteForm(id);
    if (id === 'sources') setShowSources(true);
    if (id === 'move') setShowMove(true);
    if (id === 'remove' && (await remove.execute({ siteId })).status === 'success') setRemoved(true);
    if ((id === 'gsc' || id === 'bing') && site) await readSource(id, site);
  }
  async function readKeyword(value: string) {
    setKeywordMissing(false);
    const outcome = await keyword.execute({ keyword: value });
    if (outcome.status !== 'success') return;
    const { metric } = outcome.result as { metric: SeoKeywordMetric | null };
    if (metric) setKeywordMetrics(current => ({ ...current, [value]: metric }));
    else setKeywordMissing(true);
  }

  // The person signs in or pastes a key in Happier's own account picker, never in an Agent draft.
  const connectSource = async (source: 'gsc' | 'bing') => {
    setPickerFailure(null);
    try {
      const selection = await hostApi.openConnectedAccounts({ service: source === 'gsc' ? gscServiceRef : bingServiceRef });
      if (selection?.kind !== 'connected' && selection?.kind !== 'selected') return;
      const { accountId } = selection.account;
      // Bing's property is the site itself. Google has several kinds, so the person confirms theirs in the site form.
      if (source === 'gsc' && !site.gscProperty) return setSiteForm({ connectGscAccount: accountId });
      const saved = await saveAccount.execute({ ...siteSettings(site), ...(source === 'gsc' ? { gscConnectedAccountId: accountId }
        : { bingProperty: new URL('/', site.baseUrl).href, bingConnectedAccountId: accountId }) });
      if (saved.status !== 'success') return;
      const { site: updated } = saved.result as { site: Site };
      setSavedSite(updated);
      await readSource(source, updated);
    } catch (error) {
      setPickerFailure(seoFailure(error, text));
    }
  };
  if (showSources) {
    const deploys = report?.deploys ?? [];
    const receipts = receiptsRead.kind === 'ready' ? indexNowReceipts(receiptsRead.value.items, deploys, words) : null;
    const sendIndexNow = async (input: Record<string, unknown>, target: string) => {
      setIndexNowNote(null);
      setIndexNowTarget(target);
      const outcome = await indexNow.execute({ siteId, ...input });
      setIndexNowTarget(null);
      if (outcome.status !== 'success') return;
      const { status } = outcome.result as { status: string };
      if (status === 'settled') {
        retryReceipts();
        if (checkLatestDeploy) retryLatestReceipts();
      } else setIndexNowNote(indexNowNotes(text)[status] ?? text('plugins.seo.ui.nothingWasSentToIndexnow', 'Nothing was sent to IndexNow.'));
    };
    const indexNowError = indexNow.execution.status === 'error' || indexNow.execution.status === 'outcomeUnknown'
      ? indexNow.execution : null;
    return (
      <Stack gap="medium">
        <Button title={text('plugins.seo.ui.backToTheSite', 'Back to the site')} variant="plain" size="small" onPress={() => setShowSources(false)} />
        {receiptsRead.kind === 'failed' && site.indexNowKey ? <Action.Failure layout="centered" execution={receiptsRead.failure} title={text('plugins.seo.ui.indexnowReceiptsCouldNotBe', 'IndexNow receipts could not be read')} onRetry={retryReceipts} /> : null}
        {checkLatestDeploy && latestReceipts.kind === 'failed' ? <Action.Failure layout="centered" execution={latestReceipts.failure} title={text('plugins.seo.ui.theLatestDeploysIndexnowReceipt', 'The latest deploy’s IndexNow receipt could not be read')} onRetry={retryLatestReceipts} /> : null}
        {sourceError?.status === 'error' || sourceError?.status === 'outcomeUnknown' ? <Action.Failure layout="centered" execution={sourceError} /> : null}
        {indexNowError ? <Action.Failure layout="centered" execution={indexNowError} /> : null}
        {indexNowNote ? <ErrorState kind="unavailable" layout="line" title={indexNowNote} /> : null}
        <SeoSearchSources
          sources={{
            gsc: site.gscProperty && connectedAccount
              ? { property: site.gscProperty, through: report?.latestFinalDate ? formatDay(report.latestFinalDate, words.locale) : null }
              : null,
            bing: site.bingProperty ? { property: site.bingProperty } : null,
            indexNow: Boolean(site.indexNowKey),
          }}
          receipts={receipts}
          retrying={indexNowTarget}
          submit={machineReceipts && latestDeploy && !lastDeployHasReceipt
            && (!receiptPaging.hasMore || (latestReceipts.kind === 'ready' && latestReceipts.value.items.length === 0))
            ? {
                title: latestDeploy.commitSha
                  ? text('plugins.seo.ui.submitChangedPagesFrom', 'Submit changed pages from {version}', { version: latestDeploy.commitSha.slice(0, 7) })
                  : text('plugins.seo.ui.submitChangedPagesFromThe', 'Submit changed pages from the latest deploy'),
                busy: indexNowTarget === 'submit',
                onPress: () => void sendIndexNow({ deploymentId: latestDeploy.deploymentId }, 'submit'),
              }
            : null}
          onConnect={source => void connectSource(source)}
          onEditIndexNow={() => setSiteForm('edit')}
          onRetry={(deploymentId, host, receiptRevision) =>
            void sendIndexNow({ deploymentId, host, retry: true,
              ...(receiptRevision === undefined ? {} : { receiptRevision }) }, `${deploymentId}:${host}`)}
        />
        <MoreSeoRows title={text('plugins.seo.ui.loadMoreReceipts', 'Load more receipts')} paging={receiptPaging} />
        {siteFormSheet}
      </Stack>
    );
  }
  const speedPages = [...new Set([site.baseUrl, ...(report?.pages ?? []).slice(0, 9).map((row) => row.key)])];
  const speedMarkers = (report?.deploys ?? []).map((deploy) => ({
    id: deploy.crawlId,
    at: deploy.deploymentObservedAt ?? deploy.startedAt,
    version: deploy.commitSha?.slice(0, 7) ?? text('plugins.seo.ui.deploy', 'Deploy'),
  }));
  const inspection = inspectUrl ? (
    <SeoUrlInspection
      url={inspectUrl}
      inspection={inspectionRead.kind === 'ready' ? inspectionView(inspectionRead.value.inspectionResult, words) : null}
      unavailable={!connectedAccount
        ? { line: sourceSetup(text).gsc.line, action: { title: sourceSetup(text).gsc.action, onPress: () => void connectSource('gsc') } }
        : inspectionRead.kind === 'failed'
          ? { failure: inspectionRead.failure, onRetry: retryInspection }
          : null}
      onClose={() => setInspectUrl(null)}
      onFixCanonical={() => openAgent({
        skill: 'seo-regressions',
        title: text('plugins.seo.ui.fixCanonicalFor', 'Fix canonical for {page}', { page: pagePath(inspectUrl, site.baseUrl) }),
        prompt: `Use the seo-regressions skill to fix the canonical of ${inspectUrl} on ${header.name}: Google selected a different canonical than the page declares.`,
      })}
    />
  ) : null;

  return (
    <Stack gap="medium">
    {actionError?.status === 'error' || actionError?.status === 'outcomeUnknown'
      ? <Action.Failure layout="centered" execution={actionError} /> : null}
    <SeoSitePage
      header={header}
      tab={tab}
      onTabChange={setTab}
      menu={[
        { id: 'edit', label: text('plugins.seo.ui.editSite', 'Edit site') },
        { id: 'add', label: text('plugins.seo.ui.addASite', 'Add a site') },
        { id: 'sources', label: text('plugins.seo.ui.searchSources', 'Search sources') },
        { id: 'move', label: text('plugins.seo.ui.moveSite', 'Move site') },
        ...(connectedAccount && site.gscProperty ? [{ id: 'gsc', label: text('plugins.seo.ui.syncSearchConsoleNow', 'Sync Search Console now'), disabled: offline || sync.execution.status === 'pending' }] : []),
        ...(site.bingConnectedAccountId && site.bingProperty ? [{ id: 'bing', label: text('plugins.seo.ui.syncBingWebmasterNow', 'Sync Bing Webmaster now'), disabled: offline || syncBing.execution.status === 'pending' }] : []),
        { id: 'remove', label: text('plugins.seo.ui.removeSite', 'Remove site'), destructive: true, disabled: remove.execution.status === 'pending' },
      ]}
      onMenuSelect={onSiteAction}
      crawling={crawl.execution.status === 'pending'}
      onCrawlNow={crawlNow}
      speed={tab === 'speed' ? (
        <SeoSiteSpeed site={site} now={now} period={period} pages={speedPages} markers={speedMarkers} onAgent={openAgent} />
      ) : null}
      keywords={tab === 'keywords' ? (
        <SeoSiteKeywordsSurface
          site={site}
          searchSyncedAt={syncedAt}
          onInspect={setInspectUrl}
          onAgent={openAgent}
        />
      ) : null}
      learning={tab === 'learning' ? <SeoSiteLearning site={site} machineName={machineName} connectedAccount={connectedAccount} placement={placement} /> : null}
      overview={
        <Stack gap="medium">
        {hasSelection && filteredReport.kind === 'failed' ? <Action.Failure layout="centered" execution={filteredReport.failure} title={text('plugins.seo.ui.searchFilterCouldNotBe', 'Search filter could not be applied')} onRetry={retryFilteredReport} /> : null}
        <SeoOverview
          period={period}
          onPeriodChange={setPeriod}
          device={device}
          onDeviceChange={setDevice}
          searchFiltersEnabled={connectedAccount !== null && !!site.gscProperty}
          onConnectSearch={connectedAccount !== null && site.gscProperty ? undefined : () => void connectSource('gsc')}
          {...(chartReport && comparisonWindow(chartReport.daily, period, words) ? { comparedWith: comparisonWindow(chartReport.daily, period, words)! } : {})}
          history={history}
          running={
            crawl.execution.status === 'pending'
              ? { label: text('plugins.seo.ui.crawling', 'Crawling'), done: null, total: null }
              : null
          }
          onOpenDeployDiff={(crawlId) => {
            setDiffCrawlId(crawlId);
            setAuditMode('diff');
            setTab('audit');
          }}
          {...(searchAccountId && site.gscProperty ? {
            renderDeploySearchImpact: (crawlId: string) => (
              <DeploySearchImpact
                key={JSON.stringify([crawlId, device, searchAccountId])}
                crawlId={crawlId}
                read={readDeployImpact}
                reportRevision={historyBaseline.reportRevision}
              />
            ),
          } : {})}
          onOpenAudit={() => {
            setAuditMode('audit');
            setTab('audit');
          }}
          onOpenIssue={(id) => {
            setOpenIssueId(id);
            setAuditMode('audit');
            setTab('audit');
          }}
          onOpenCrawl={(crawlId) => {
            setDiffCrawlId(crawlId);
            setAuditMode('diff');
            setTab('audit');
          }}
          onFixCritical={() => openAgent(fixCriticalIntent({ id: siteId, name: header.name }, critical, words))}
          onRecrawl={crawlNow}
        />
        </Stack>
      }
      audit={
        <Stack gap="medium">
        {auditMode === 'audit' && audit?.crawl ? <Button title={text('plugins.seo.ui.runAdditionalAuditChecks', 'Run additional audit checks')} variant="secondary"
          busy={enrichAudit.execution.status === 'pending'} onPress={async () => {
            const result = await enrichAudit.execute({ siteId, includeExtensions: true });
            if (result.status === 'success') setExtensions(result.result as SeoAuditRead);
          }} /> : null}
        {auditMode === 'audit' && audit?.sourceErrors?.map(({ source, code }, index) => (
          <ErrorState key={`${source}:${index}`} title={text('plugins.seo.ui.auditChecksUnavailableFrom', 'Audit checks unavailable from {source}', { source })} details={code} />
        ))}
        {auditMode === 'diff' && diffRead.kind === 'failed' ? <Action.Failure layout="centered" execution={diffRead.failure} title={text('plugins.seo.ui.crawlComparisonCouldNotBe', 'Crawl comparison could not be read')} onRetry={retryDiff} /> : null}
        <SeoAudit
          mode={auditMode}
          onModeChange={setAuditMode}
          projectName={null}
          crawledLine={
            auditViewCrawl
              ? `${text('plugins.seo.ui.crawled', 'Crawled {time}', { time: inSentence(formatMoment(auditViewCrawl.startedAt, now, words), words.locale) })} · ${pagesText(auditViewCrawl.pagesTotal, words)}`
              : auditMode === 'audit' ? text('plugins.seo.ui.notCrawledYet', 'Not crawled yet') : null
          }
          issues={issues}
          noIssues={audit?.crawl ? <Text tone="secondary" value={text('plugins.seo.ui.noIssuesEveryPageReads', 'No issues. Every page reads well.')} />
            : auditRead.kind === 'loading' ? <LoadingState title={text('plugins.seo.ui.readingTheLatestCrawl', 'Reading the latest crawl')} rows={3} />
            : auditRead.kind === 'failed' ? <Action.Failure layout="centered" execution={auditRead.failure}
                title={text('plugins.seo.ui.theLatestCrawlCouldNot', 'The latest crawl could not be read')} onRetry={retryAudit} />
            : <Text tone="secondary" value={text('plugins.seo.ui.noFinishedCrawlYet2', 'No finished crawl yet.')} />}
          openIssueId={openIssueId}
          onOpenIssue={setOpenIssueId}
          search={auditSearch}
          onSearchChange={setAuditSearch}
          severity={severity}
          onSeverityChange={setSeverity}
          detail={(issue) => {
            const cardPages = issue === openCard && cardPagesRead.kind === 'ready'
              ? cardPagesRead.value.items : null;
            const sample = cardPages?.find(page => page.ogImage) ?? cardPages?.[0];
            return {
              share: sample ? {
                text: sample.title ?? header.name,
                card: { domain: new URL(site.baseUrl).host,
                  title: sample.ogTitle ?? sample.title ?? undefined,
                  description: sample.ogDescription ?? sample.metaDescription ?? undefined,
                  imageUrl: sample.ogImage ?? undefined },
              } : null,
              tags: cardPages?.length ? shareTags(cardPages, words) : null,
              bots: issue.code === 'ai_search_bot_blocked' && audit?.crawl ? (audit.robots?.bots ?? null) : null,
              pages: issue.pages.map((url) => {
                const page = cardPages?.find((entry) => entry.url === url);
                return { url, path: pagePath(url, site!.baseUrl), reason: (page && missingTags(page, words)) ?? issue.reason ?? issue.title, impressions: null };
              }),
            };
          }}
          onFix={(issue, pages) =>
            openAgent(fixIssueIntent({ id: siteId, name: header.name }, issue, pages, words))
          }
          onPageAction={(kind, url) => {
            if (kind === 'fix') {
              const issue = issues.find((entry) => entry.id === openIssueId);
              if (issue) openAgent(fixIssueIntent({ id: siteId, name: header.name }, issue, [url], words));
            } else void hostApi.openExternalLink(url);
          }}
          diff={{
            deploy: diff
              ? (diffCrawl?.commitSha?.slice(0, 7) ?? text('plugins.seo.ui.thisCrawl', 'This crawl'))
              : text('plugins.seo.ui.latestCrawl', 'Latest crawl'),
            comparedWith: diff?.previousCrawlId ? text('plugins.seo.ui.theCrawlBefore', 'the crawl before') : null,
            banners: diff ? diffBanners(diff.banners, words, diffCrawl?.pagesTotal) : [],
            rows: diff ? changeRows(diff, site!.baseUrl, words) : [],
            summary:
              diff &&
              !diff.banners.includes('detail_pruned') &&
              !diff.banners.includes('first_crawl')
                ? text('plugins.seo.ui.criticalWarningsInfo', '{critical} critical, {warning} warnings, {info} info.', { critical: diff.counts.critical, warning: diff.counts.warning, info: diff.counts.info })
                : null,
            provenance: diff
              ? text('plugins.seo.ui.crawl2', 'Crawl {id}', { id: diff.crawlId })
              : text('plugins.seo.ui.criticalWarnings', '{critical} critical, {warning} warnings', { critical: counts.critical, warning: counts.warning }),
            onInvestigate: () => openAgent(fixCriticalIntent({ id: siteId, name: header.name }, critical, words)),
            onRecrawl: crawlNow,
          }}
        />
        {auditMode === 'diff' ? <MoreSeoRows title={text('plugins.seo.ui.loadMoreChanges', 'Load more changes')} paging={diffPaging} /> : null}
        {auditMode === 'audit' && openCard ? <MoreSeoRows title={text('plugins.seo.ui.loadMoreSocialPreviews', 'Load more social previews')} paging={cardPaging} /> : null}
        {auditMode === 'audit' && audit?.crawl && !openIssueId ? (
          <>
            <SeoLinkGraph
              summary={findingSummary(issues)}
              pages={audit.crawl.pagesTotal}
              onOpenIssue={setOpenIssueId}
            />
            <SeoAiBots bots={audit.robots?.bots ?? []} llms={audit.llms ?? null} />
          </>
        ) : null}
        </Stack>
      }
      growth={
          <SeoGrowthTab
            tab={growthTab}
            onTabChange={setGrowthTab}
            search={growthSearch}
            onSearchChange={setGrowthSearch}
            filters={filters}
            onFiltersChange={setFilters}
            view={report ? growthView(report, { filters, baseUrl: site.baseUrl, keywordMetrics }, words) : null}
            reportFeedback={reportRead.kind === 'failed' ? <Action.Failure layout="centered" execution={reportRead.failure} title={text('plugins.seo.ui.searchHistoryCouldNotBe', 'Search history could not be read')} onRetry={retryReport} /> : report ? null
              : <LoadingState title={text('plugins.seo.ui.readingSearchConsole', 'Reading Search Console')} rows={6} />}
            keywordSource={keywordMetrics ? text('plugins.seo.ui.dataforseoUsEnglish', 'DataForSEO (US, English)') : null}
            {...(metricsOffered.kind === 'ready' ? { onReadKeyword: readKeyword } : {})}
            keywordBusy={keyword.execution.status === 'pending'}
            keywordFeedback={keyword.execution.status === 'error' || keyword.execution.status === 'outcomeUnknown'
              ? <Action.Failure layout="centered" execution={keyword.execution} />
              : keywordMissing ? <ErrorState title={text('plugins.seo.ui.noKeywordMetricsReturned', 'No keyword metrics returned')} description={text('plugins.seo.ui.checkTheDataforseoAccountBinding', 'Check the DataForSEO account binding or try another query.')} /> : null}
            queries={report && growthTab === 'queries' ? report.queries.map(row => queryRow(row, keywordMetrics?.[row.key], words)) : []}
            searchPages={report && growthTab === 'pages' ? report.pages.map(row => searchPageRow(row, site.baseUrl, words)) : []}
            crawledPages={growthTab === 'crawled' && crawlPagesRead.kind === 'ready'
              ? crawlPagesRead.value.items.map(page => crawledPageRow(page, site.baseUrl)) : null}
            crawlPagesFeedback={latestCrawlId && growthTab === 'crawled' && crawlPagesRead.kind === 'loading'
              ? <LoadingState title={text('plugins.seo.ui.readingCrawledPages', 'Reading crawled pages')} rows={4} />
              : crawlPagesRead.kind === 'failed' ? <Action.Failure layout="centered" execution={crawlPagesRead.failure} onRetry={retryCrawlPages} /> : growthTab === 'crawled'
                ? <MoreSeoRows title={text('plugins.seo.ui.loadMoreCrawledPages', 'Load more crawled pages')} paging={crawlPaging} /> : null}
            onOptimize={(row) =>
              openAgent({
                skill: 'seo-growth',
                title: text('plugins.seo.ui.optimizeFor', 'Optimize for "{query}"', { query: row.query }),
                prompt: `Use the seo-growth skill to move "${row.query}" (position ${row.position}) onto page one for ${header.name}.`,
              })
            }
            onOpenPage={(url) => void hostApi.openExternalLink(url)}
            referrals={growthTab === 'referrals' ? (
              <SeoSiteReferrals site={site} now={now} report={report} syncedAt={syncedAt} onAgent={openAgent}
                onChooseGoal={() => setSiteForm('edit')} />
            ) : null}
            playbooks={{
              ...playbooks,
              siteName: header.name,
              context: contextRead.kind === 'ready' ? contextRead.value.context : null,
              onRun: (item) => item.skillId &&
                openAgent({
                  title: item.title,
                  prompt: `Use the ${item.skillId} skill for ${header.name}.`,
                }),
              onEditContext: () =>
                openAgent({
                  skill: 'product-marketing',
                  title: text('plugins.seo.ui.productContext', 'Product context'),
                  prompt: `Use the product-marketing skill to draft or update ${PRODUCT_CONTEXT_PATH} for ${header.name}.`,
                }),
            }}
          />
      }
    />
    {inspection}
    {showMove ? (
      <SeoSiteMoveSurface site={site} machineName={machineName} placement={placement} onClose={() => setShowMove(false)} />
    ) : null}
    {siteFormSheet}
    </Stack>
  );
}

/** Landing view when Growth opens from the rail with no siteId: picks the first site or shows the first-run scene. */
function SeoGrowthLanding({ removedSiteId, addSite = false }: Readonly<{ removedSiteId?: string; addSite?: boolean }> = {}) {
  const text = usePluginTranslation();
  const hostApi = usePluginHostApi();
  const [adding, setAdding] = React.useState(addSite);
  const [selectedId, setSelectedId] = React.useState<string>();
  const { value: sites, refresh } = useSeoSites();
  if (!sites.value && !sites.error) {
    return <LoadingState title={text('plugins.seo.ui.readingSites', 'Reading sites')} rows={4} />;
  }
  if (!sites.value) {
    return (
      <SeoReadFailure error={sites.error} title={text('plugins.seo.ui.sitesCouldNotBeRead', 'Sites could not be read')}
        onRetry={() => void refresh()} />
    );
  }
  const addSheet = adding ? <SeoSiteForm onCancel={() => setAdding(false)} onSave={(site) =>
    void hostApi.openSurface({ pluginId: SEO_PLUGIN_ID, localId: 'growth' }, { siteId: site.id })} /> : null;
  const selected = sites.value.find(site => site.id === selectedId && site.id !== removedSiteId)
    ?? sites.value.find(site => site.id !== removedSiteId);
  if (selected?.id !== selectedId) setSelectedId(selected?.id);
  if (selected) return <SeoSiteSurface key={selected.id} siteId={selected.id} initialSite={selected} />;
  return (
    <>
      <SeoFirstRun
        onAddSite={() => setAdding(true)}
        onConnectDeployments={() =>
          void hostApi.openNewSession({
            sessionName: text('plugins.seo.ui.connectDeploymentsToGrowth', 'Connect Deployments to Growth'),
            prompt:
              'Use the seo-growth skill to link a deployment environment to an SEO site and enable post-deploy crawls.',
            skills: ['seo-growth'],
          })
        }
      />
      {addSheet}
    </>
  );
}

/**
 * The site page as a mounted surface: uses launchInput.siteId when supplied, or loads the landing view from the rail.
 * `view: 'addSite'` opens the landing view of an Account without a Site with its form (Social asks for it).
 */
export const renderSurface: RenderSurface = defineUiSurface((context) => {
  const input = context.launchInput as { siteId?: unknown; view?: unknown; listId?: unknown } | undefined;
  if (input?.view === 'keywords') {
    const listId = typeof input.listId === 'string' && input.listId.length > 0 ? input.listId : null;
    return <ScrollArea><SeoKeywordLibrarySurface key={listId ?? 'all'} listId={listId} /></ScrollArea>;
  }
  return <ScrollArea>{typeof input?.siteId === 'string' && input.siteId.length > 0 ? (
    <SeoSiteSurface key={input.siteId} siteId={input.siteId} />
  ) : input?.view === 'addSite' ? (
    <SeoGrowthLanding key="add-site" addSite />
  ) : (
    <SeoGrowthLanding />
  )}</ScrollArea>;
});

export default renderSurface;
