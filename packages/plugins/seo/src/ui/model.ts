/**
 * The SEO page's view model: the plugin's own Action results projected into what the Growth pages draw. Pure, so
 * every number the page says (a KPI, a deploy marker, an issue's page count) is decided here once and tested here.
 * The read shapes stay owned by the daemon modules; this file only imports their types.
 */
import { seoCheck } from '../checkRegistry.js';
import { seoCheckWords, seoPageChangeWords } from './checkWords.js';
import { ENGLISH_WORDS, inSentence, type SeoWords } from './words.js';
import type { Site } from '../sites.js';
import type { KeywordMetric } from '@happier-dev/seo-protocol/v1';
import type { Finding } from '../checks.js';
import type { CrawlerPurpose } from '../robots.js';
import type { Page } from '../crawler.js';
import type { diffCrawl } from '../history.js';
import type { projectCrawl } from '../crawlRepository.js';
import type { AuditResult } from '../manifest.js';
import type { SeoReport } from '../gsc.js';
import { formatSeoDay, formatSeoNumber, formatSeoSearchDay, formatSeoTimeUtc, formatSeoWeekdayDayUtc } from './seoIntlCache.js';

export type SeoCrawl = ReturnType<typeof projectCrawl>;
export type SeoCrawlList = Readonly<{
  items: readonly SeoCrawl[];
  searchSyncedAt: number | null;
}>;
export type { SeoReport };
export type SeoDiff = Awaited<ReturnType<typeof diffCrawl>>;
export type SeoSeverity = Finding['severity'];
export type SeoAuditRead = AuditResult;
export type SeoBot = Readonly<{
  agent: string;
  purpose: CrawlerPurpose | 'search';
  allowed: boolean;
}>;

export type SeoTone = 'danger' | 'warning' | 'muted' | 'secondary';
export type SeoStateWord = Readonly<{ text: string; tone: SeoTone }>;

const DAY_MS = 86_400_000;

// ─── formatting ─────────────────────────────────────────────────────────────────────────────────────

/** 11,700 → "11.7k", 462,000 → "462k", 948 → "948". */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  const scaled = (divisor: number, suffix: string) => {
    const amount = value / divisor;
    const text =
      Math.abs(amount) >= 100
        ? amount.toFixed(0)
        : amount.toFixed(1).replace(/\.0$/u, '');
    return `${text}${suffix}`;
  };
  if (abs >= 1_000_000) return scaled(1_000_000, 'M');
  if (abs >= 1_000) return scaled(1_000, 'k');
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function compareIsoDate(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function formatDay(date: string, locale = 'en-US'): string {
  return formatSeoDay(date, locale);
}

/** The Search Console day a moment falls on (its data is reported in Pacific time). */
export function searchDay(at: number): string {
  return formatSeoSearchDay(at);
}

export function formatMoment(
  at: number,
  now: number,
  words: SeoWords = ENGLISH_WORDS,
): string {
  const { text, locale } = words;
  const time = formatSeoTimeUtc(at, locale);
  if (searchDay(at) === searchDay(now)) return text('plugins.seo.ui.today2', 'Today, {time}', { time });
  const day = formatSeoWeekdayDayUtc(at, locale);
  return `${day} · ${time}`;
}

const shortSha = (sha: string | null) => (sha ? sha.slice(0, 7) : null);
export const pagesText = (count: number, { text, locale }: SeoWords) =>
  count === 1 ? text('plugins.seo.ui.1Page', '1 page') : text('plugins.seo.ui.pages2', '{count} pages', { count: formatSeoNumber(count, locale) });

/** A page as a path when it is on the site, so rows read `/pricing` rather than the whole URL. */
export function pagePath(url: string, baseUrl?: string): string {
  try {
    const parsed = new URL(url);
    if (!baseUrl || parsed.origin === new URL(baseUrl).origin)
      return `${parsed.pathname}${parsed.search}` || '/';
    return url;
  } catch {
    return url;
  }
}

// ─── sites (the Growth column and the page header) ─────────────────────────────────────────────────

export type SeoSiteRow = Readonly<{
  id: string;
  name: string;
  mark: string;
  state: SeoStateWord | null;
}>;

/** The mark a site gets when it has no image: its first letter, the way the lab draws it. */
export const siteMark = (name: string) =>
  (name.replace(/^https?:\/\//u, '').trim()[0] ?? '?').toUpperCase();

/**
 * The column row's one quiet fact: critical issues speak in rose; otherwise what the site lacks or how it is crawled.
 * `criticalBySite` comes from each site's latest audit, when it was read.
 */
export function siteRows(
  sites: readonly Site[],
  criticalBySite: Readonly<Record<string, number>> = {},
  { text }: SeoWords = ENGLISH_WORDS,
): SeoSiteRow[] {
  return sites.map((site) => {
    const critical = criticalBySite[site.id] ?? 0;
    const state: SeoStateWord | null =
      critical > 0
        ? { text: text('plugins.seo.ui.critical', '{count} critical', { count: critical }), tone: 'danger' }
        : !site.gscProperty
          ? { text: text('plugins.seo.ui.noSearchConsole', 'No Search Console'), tone: 'secondary' }
          : !site.environmentId
            ? { text: text('plugins.seo.ui.weeklyCrawl', 'Weekly crawl'), tone: 'secondary' }
            : null;
    return {
      id: site.id,
      name: site.displayName,
      mark: siteMark(site.displayName),
      state,
    };
  });
}

export type SeoSiteHeader = Readonly<{
  name: string;
  mark: string;
  /** Environment · project, when the site is linked to one. */
  environment: string | null;
  machine: string;
  machineOnline: boolean;
  historyPlacement: 'cloud' | 'machine' | null;
  searchThrough: string | null;
}>;

export function siteHeader(
  site: Site,
  facts: Readonly<{
    environmentName?: string;
    projectName?: string;
    machineName: string;
    machineOnline: boolean;
    historyPlacement?: SeoSiteHeader['historyPlacement'];
    latestFinalDate?: string | null;
  }>,
  { locale }: SeoWords = ENGLISH_WORDS,
): SeoSiteHeader {
  const environment = [facts.environmentName, facts.projectName]
    .filter(Boolean)
    .join(' · ');
  return {
    name: site.displayName,
    mark: siteMark(site.displayName),
    environment: environment || null,
    machine: facts.machineName,
    machineOnline: facts.machineOnline,
    historyPlacement: facts.historyPlacement === undefined ? 'machine' : facts.historyPlacement,
    searchThrough: facts.latestFinalDate
      ? formatDay(facts.latestFinalDate, locale)
      : null,
  };
}

// ─── Overview ───────────────────────────────────────────────────────────────────────────────────────

export type SeoPeriod = '7d' | '28d' | '3m' | '16m';
export const PERIOD_DAYS: Readonly<Record<SeoPeriod, number>> = {
  '7d': 7,
  '28d': 28,
  '3m': 91,
  '16m': 486,
};

export type SeoKpiId = 'clicks' | 'impressions' | 'ctr' | 'position';
export type SeoKpi = Readonly<{
  id: SeoKpiId;
  label: string;
  value: string;
  /** "18%", "0.2 pt", "1.8"; null without a previous period to compare with. */
  change: string | null;
  /** Up is better for every measure: a lower average position is an improvement. */
  improved: boolean | null;
  spark: readonly (number | null)[];
}>;
export type SeoChartDay = Readonly<{
  id: string;
  label: string;
  clicks: number;
  impressions: number;
}>;
export type SeoDeployMarker = Readonly<{
  id: string;
  day: number;
  version: string;
  title: string | null;
  commit: string | null;
  when: string;
  /** Critical changes this deploy introduced, when its diff was read. */
  critical: number | null;
  /** Site-wide impressions in the 7 days after against the 7 days before, when both are final. */
  impressionsChange: string | null;
}>;
export type SeoDeployLabel = Readonly<{ version: string; title?: string }>;

type Daily = SeoReport['daily'][number];

function sum(rows: readonly Daily[]) {
  let clicks = 0;
  let impressions = 0;
  let weightedPosition = 0;
  for (const row of rows) {
    clicks += row.clicks;
    impressions += row.impressions;
    weightedPosition += row.position * row.impressions;
  }
  return {
    clicks,
    impressions,
    ctr: impressions ? clicks / impressions : null,
    position: impressions ? weightedPosition / impressions : null,
  };
}

function relative(current: number, previous: number) {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function overviewKpis(
  daily: readonly Daily[],
  period: SeoPeriod,
  { text }: SeoWords = ENGLISH_WORDS,
): SeoKpi[] {
  const days = PERIOD_DAYS[period];
  const ordered = [...daily].sort((a, b) => compareIsoDate(a.date, b.date));
  const current = ordered.slice(-days);
  const previous = ordered.slice(-2 * days, -days);
  const now = sum(current);
  const before = previous.length ? sum(previous) : null;
  const spark = (pick: (row: Daily) => number | null) => ordered.slice(-28).map(pick);
  const pct = (a: number, b: number | undefined) => {
    const change = b === undefined ? null : relative(a, b);
    return {
      change: change === null ? null : `${Math.abs(change)}%`,
      improved: change === null ? null : change >= 0,
    };
  };
  const ctrDelta = now.ctr !== null && before?.ctr != null ? (now.ctr - before.ctr) * 100 : null;
  const positionDelta = now.position !== null && before?.position != null ? before.position - now.position : null;
  return [
    {
      id: 'clicks',
      label: text('plugins.seo.ui.clicks', 'Clicks'),
      value: current.length ? formatCompact(now.clicks) : '—',
      ...pct(now.clicks, before?.clicks),
      spark: spark((row) => row.clicks),
    },
    {
      id: 'impressions',
      label: text('plugins.seo.ui.impressions', 'Impressions'),
      value: current.length ? formatCompact(now.impressions) : '—',
      ...pct(now.impressions, before?.impressions),
      spark: spark((row) => row.impressions),
    },
    {
      id: 'ctr',
      label: text('plugins.seo.ui.avgCtr', 'Avg. CTR'),
      value: now.ctr === null ? '—' : `${(now.ctr * 100).toFixed(1)}%`,
      change: ctrDelta === null ? null : text('plugins.seo.ui.pt', '{count} pt', { count: Math.abs(ctrDelta).toFixed(1) }),
      improved: ctrDelta === null ? null : ctrDelta >= 0,
      spark: spark(row => row.impressions ? row.ctr : null),
    },
    {
      id: 'position',
      label: text('plugins.seo.ui.avgPosition', 'Avg. position'),
      value: now.position?.toFixed(1) ?? '—',
      change:
        positionDelta === null ? null : Math.abs(positionDelta).toFixed(1),
      improved: positionDelta === null ? null : positionDelta >= 0,
      spark: spark(row => row.impressions ? -row.position : null),
    },
  ];
}

/** The days the KPI changes are compared with ("Oct 5 – Nov 1"); null without a full previous period. */
export function comparisonWindow(daily: readonly Daily[], period: SeoPeriod, { locale }: SeoWords = ENGLISH_WORDS): string | null {
  const days = PERIOD_DAYS[period];
  const previous = [...daily].sort((a, b) => compareIsoDate(a.date, b.date)).slice(-2 * days, -days);
  if (previous.length < days) return null;
  return `${formatDay(previous[0]!.date, locale)} – ${formatDay(previous.at(-1)!.date, locale)}`;
}

export function chartDays(
  daily: readonly Daily[],
  period: SeoPeriod,
  { locale }: SeoWords = ENGLISH_WORDS,
): SeoChartDay[] {
  return [...daily]
    .sort((a, b) => compareIsoDate(a.date, b.date))
    .slice(-PERIOD_DAYS[period])
    .map((row) => ({
      id: row.date,
      label: formatDay(row.date, locale),
      clicks: row.clicks,
      impressions: row.impressions,
    }));
}

/** Deploys inside the plotted days, each on the day Search Console counts it under. */
export function deployMarkers(
  report: SeoReport,
  days: readonly SeoChartDay[],
  options: Readonly<{
    labels?: Readonly<Record<string, SeoDeployLabel>>;
    critical?: Readonly<Record<string, number>>;
    now: number;
  }>,
  words: SeoWords = ENGLISH_WORDS,
): SeoDeployMarker[] {
  const { text } = words;
  const index = new Map(days.map((day, at) => [day.id, at]));
  return report.deploys.flatMap((deploy) => {
    // The day the deploy went out, as gsc.report compares it: the receipt's settle time, else the crawl's start.
    const deployedAt = deploy.deploymentObservedAt ?? deploy.startedAt;
    const date = searchDay(deployedAt);
    const day = index.get(date);
    if (day === undefined) return [];
    const label = options.labels?.[deploy.deploymentId];
    const change = deploy.impressionsChange ?? null;
    return [
      {
        id: deploy.crawlId,
        day,
        version: label?.version ?? shortSha(deploy.commitSha) ?? text('plugins.seo.ui.deploy', 'Deploy'),
        title: label?.title ?? null,
        commit: shortSha(deploy.commitSha),
        when: formatMoment(deployedAt, options.now, words),
        critical: options.critical?.[deploy.crawlId] ?? null,
        impressionsChange:
          change === null
            ? null
            : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}%`,
      },
    ];
  });
}

// ─── audit issues ───────────────────────────────────────────────────────────────────────────────────

export type SeoIssue = Readonly<{
  id: string;
  code: string;
  severity: SeoSeverity;
  title: string;
  reason: string | null;
  /** The contributing plugin's name for a check that is not SEO's own ("DataForSEO", "AI Search"). */
  source: string | null;
  pages: readonly string[];
}>;

const SEVERITY_RANK: Readonly<Record<SeoSeverity, number>> = {
  Critical: 0,
  Warning: 1,
  Info: 2,
};

/** One issue per check (and contributing source), its pages merged; most severe and widest first. */
export function auditIssues(audit: SeoAuditRead, { text }: SeoWords = ENGLISH_WORDS): SeoIssue[] {
  const issues = new Map<
    string,
    { finding: Finding; source: string | null; pages: Set<string> }
  >();
  const add = (finding: Finding, source: string | null) => {
    const id = source ? `${source}:${finding.code}` : finding.code;
    const issue = issues.get(id) ?? {
      finding,
      source,
      pages: new Set<string>(),
    };
    for (const url of finding.urls) issue.pages.add(url);
    issues.set(id, issue);
  };
  for (const finding of audit.findings) add(finding, null);
  for (const finding of audit.extensions) add(finding, finding.source);
  return [...issues.entries()]
    .map(([id, { finding, source, pages }]) => {
      const check = seoCheckWords(finding.code, text);
      return {
        id,
        code: finding.code,
        severity: finding.severity,
        source,
        title: check?.title ?? finding.message,
        reason: check?.why ?? null,
        pages: [...pages],
      };
    })
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        b.pages.length - a.pages.length,
    );
}

export const issueCounts = (issues: readonly SeoIssue[]) => ({
  critical: issues.filter((issue) => issue.severity === 'Critical').length,
  warning: issues.filter((issue) => issue.severity === 'Warning').length,
  info: issues.filter((issue) => issue.severity === 'Info').length,
});

// ─── site health ────────────────────────────────────────────────────────────────────────────────────

export type SeoHealth = Readonly<{
  total: number;
  indexable: number;
  fine: number;
  warnings: number;
  critical: number;
  excluded: number;
  /** The critical issues worth reading first, at most three. */
  top: readonly SeoIssue[];
  criticalIssues: number;
}>;

export function siteHealth(
  audit: SeoAuditRead,
  issues: readonly SeoIssue[],
): SeoHealth | null {
  if (!audit.crawl) return null;
  const { pagesTotal, pages2xx, pagesNoindex } = audit.crawl;
  const indexable = Math.max(0, pages2xx - pagesNoindex);
  const criticalPages = new Set(
    issues
      .filter((issue) => issue.severity === 'Critical')
      .flatMap((issue) => issue.pages),
  );
  const warningPages = new Set(
    issues
      .filter((issue) => issue.severity === 'Warning')
      .flatMap((issue) => issue.pages)
      .filter((url) => !criticalPages.has(url)),
  );
  const excluded = Math.max(0, pagesTotal - indexable - criticalPages.size);
  const fine = Math.max(
    0,
    pagesTotal - excluded - criticalPages.size - warningPages.size,
  );
  const critical = issues.filter((issue) => issue.severity === 'Critical');
  return {
    total: pagesTotal,
    indexable,
    fine,
    warnings: warningPages.size,
    critical: criticalPages.size,
    excluded,
    top: critical.slice(0, 3),
    criticalIssues: critical.length,
  };
}

// ─── crawls and deploys ─────────────────────────────────────────────────────────────────────────────

export type SeoCrawlRow = Readonly<{
  id: string;
  kind: 'deploy' | 'schedule' | 'manual';
  title: string;
  subtitle: string;
  state: SeoStateWord | null;
}>;

const failureWords = (text: SeoWords['text']): Readonly<Record<string, string>> => ({
  site_unreachable: text('plugins.seo.ui.siteDidNotAnswer', 'Site did not answer'),
  robots_disallowed: text('plugins.seo.ui.robotsTxtDisallowsCrawling', 'robots.txt disallows crawling'),
  inconclusive: text('plugins.seo.ui.inconclusive', 'Inconclusive'),
});

export function crawlRows(
  crawls: readonly SeoCrawl[],
  options: Readonly<{
    labels?: Readonly<Record<string, SeoDeployLabel>>;
    critical?: Readonly<Record<string, number>>;
    now: number;
  }>,
  words: SeoWords = ENGLISH_WORDS,
): SeoCrawlRow[] {
  const { text } = words;
  return crawls.map((crawl) => {
    const label = crawl.deploymentId
      ? options.labels?.[crawl.deploymentId]
      : undefined;
    const crawledVersion = label?.version ?? shortSha(crawl.commitSha);
    const kind =
      crawl.trigger === 'deploy'
        ? 'deploy'
        : crawl.trigger === 'schedule'
          ? 'schedule'
          : 'manual';
    const title =
      kind === 'deploy'
        ? crawledVersion ? text('plugins.seo.ui.afterDeploy', 'After {version} deploy', { version: crawledVersion }) : text('plugins.seo.ui.afterADeploy', 'After a deploy')
        : kind === 'schedule'
          ? text('plugins.seo.ui.scheduledCrawl', 'Scheduled crawl')
          : text('plugins.seo.ui.crawl', 'Crawl');
    const subtitle = [
      formatMoment(crawl.startedAt, options.now, words),
      pagesText(crawl.pagesTotal, words),
      shortSha(crawl.commitSha),
    ]
      .filter(Boolean)
      .join(' · ');
    const critical = options.critical?.[crawl.crawlId];
    const state: SeoStateWord | null =
      crawl.state === 'running'
        ? { text: text('plugins.seo.ui.crawling', 'Crawling'), tone: 'secondary' }
        : crawl.state === 'failed'
          ? {
              text: failureWords(text)[crawl.failureCode ?? ''] ?? text('plugins.seo.ui.crawlFailed', 'Crawl failed'),
              tone: 'danger',
            }
          : critical === undefined
            ? null
            : critical > 0
              ? { text: text('plugins.seo.ui.critical', '{count} critical', { count: critical }), tone: 'danger' }
              : { text: text('plugins.seo.ui.noChanges', 'No changes'), tone: 'secondary' };
    return { id: crawl.crawlId, kind, title, subtitle, state };
  });
}

// ─── diff banners ───────────────────────────────────────────────────────────────────────────────────

export type SeoBanner = Readonly<{
  id: string;
  tone: 'info' | 'warning';
  title: string;
  description: string;
}>;

/** The four diff banners (plan §3.2), each said once; a pruned or first crawl is never shown as "0 changes". */
export function diffBanners(banners: readonly string[], { text, locale }: SeoWords = ENGLISH_WORDS, pagesRead?: number): SeoBanner[] {
  const copy: Readonly<Record<string, Omit<SeoBanner, 'id'>>> = {
    first_crawl: {
      tone: 'info',
      title: text('plugins.seo.ui.firstCrawlOfThisSite', 'First crawl of this site'),
      description: text('plugins.seo.ui.changesShowFromTheNext', 'Changes show from the next crawl on.'),
    },
    detail_pruned: {
      tone: 'info',
      title: text('plugins.seo.ui.pageDetailForThisOlder', 'Page detail for this older crawl is no longer kept'),
      description:
        text('plugins.seo.ui.itsSummaryStaysCompareA', 'Its summary stays. Compare a newer crawl to see page changes.'),
    },
    truncated: {
      tone: 'warning',
      title: text('plugins.seo.ui.crawlStoppedAtThePage', 'Crawl stopped at the page limit'),
      description: pagesRead === undefined ? '' : text('plugins.seo.ui.crawlPagesRead', 'Pages read: {count}. The comparison may leave out others.',
        { count: formatSeoNumber(pagesRead, locale) }),
    },
    sitemap_disappeared: {
      tone: 'warning',
      title: text('plugins.seo.ui.theSitemapDisappeared', 'The sitemap disappeared'),
      description:
        text('plugins.seo.ui.pagesWereFoundThroughLinks', 'Pages were found through links instead, so pages missing from the sitemap are not counted as lost.'),
    },
  };
  return banners.flatMap((id) => (copy[id] ? [{ id, ...copy[id] }] : []));
}

// ─── deploy diff rows ───────────────────────────────────────────────────────────────────────────────

export type SeoChangeRow = Readonly<{
  id: string;
  severity: SeoSeverity;
  path: string;
  title: string;
  before: string | null;
  after: string | null;
}>;

export function changeRows(diff: SeoDiff, baseUrl?: string, { text }: SeoWords = ENGLISH_WORDS): SeoChangeRow[] {
  return diff.changes.map((change) => {
    const pair = (
      pick: (page: NonNullable<typeof change.current>) => string | null,
    ) =>
      [
        change.previous ? pick(change.previous) : null,
        change.current ? pick(change.current) : null,
      ] as const;
    const [before, after] =
      change.code === 'became_noindex'
        ? (['index', 'noindex'] as const)
        : change.code === 'became_error'
          ? pair(
              (page) =>
                page.fetchError ??
                (page.statusCode === null ? null : String(page.statusCode)),
            )
          : change.code === 'canonical_moved_away'
            ? ([
                'self',
                change.current?.canonicalUrl
                  ? pagePath(change.current.canonicalUrl, baseUrl)
                  : null,
              ] as const)
            : ([null, null] as const);
    return {
      id: `${change.url}:${change.code}`,
      severity: change.severity,
      path: pagePath(change.url, baseUrl),
      title: seoPageChangeWords(change.code, text) ?? change.code,
      before,
      after,
    };
  });
}

// ─── what the pages send (social card tags) ─────────────────────────────────────────────────────────

export type SeoTagRow = Readonly<{
  tag: string;
  state: 'missing' | 'fallback' | 'present';
  reading: string;
  count: string;
}>;

export type SeoCardPage = Pick<
  Page,
  'url' | 'ogTitle' | 'ogDescription' | 'ogImage' | 'title' | 'metaDescription'
>;

/** For the pages an issue names: how many send each card tag, read from their crawled tags. */
export function shareTags(pages: readonly SeoCardPage[], { text }: SeoWords = ENGLISH_WORDS): SeoTagRow[] {
  const total = pages.length;
  const count = (has: (page: SeoCardPage) => boolean) => pages.filter(has).length;
  const image = count((page) => Boolean(page.ogImage));
  const description = count((page) => Boolean(page.ogDescription));
  const title = count((page) => Boolean(page.ogTitle));
  const row = (tag: string, present: number, fallback?: string): SeoTagRow =>
    present === total
      ? {
          tag,
          state: 'present',
          reading: text('plugins.seo.ui.present', 'Present'),
          count: text('plugins.seo.ui.of', '{part} of {total}', { part: total, total }),
        }
      : fallback
        ? {
            tag,
            state: 'fallback',
            reading: fallback,
            count: text('plugins.seo.ui.of', '{part} of {total}', { part: total - present, total }),
          }
        : {
            tag,
            state: 'missing',
            reading: text('plugins.seo.ui.missing', 'Missing'),
            count: text('plugins.seo.ui.of', '{part} of {total}', { part: total - present, total }),
          };
  return [
    row('og:image', image),
    row('og:description', description),
    row('twitter:card', image, text('plugins.seo.ui.fallsBackToSummary', 'Falls back to summary')),
    row('og:title', title),
  ];
}

/** Which tags one page is missing, said as the row's reason ("No og:image, og:description"). */
export function missingTags(page: SeoCardPage, { text }: SeoWords = ENGLISH_WORDS): string | null {
  const missing = [
    !page.ogImage && 'og:image',
    !page.ogDescription && 'og:description',
    !page.ogTitle && 'og:title',
  ].filter(Boolean);
  return missing.length ? text('plugins.seo.ui.no2', 'No {tags}', { tags: missing.join(', ') }) : null;
}

// ─── Growth ─────────────────────────────────────────────────────────────────────────────────────────

export type SeoKeywordMetric = Readonly<KeywordMetric>;
export type SeoQueryRow = Readonly<{
  id: string;
  query: string;
  position: string;
  impressions: string;
  clicks: string;
  volume: string | null;
  difficulty: number | null;
}>;
export type SeoPageRow = Readonly<{
  id: string;
  path: string;
  detail: string;
  fact: string;
}>;
export type SeoGrowthFilters = Readonly<{
  minImpressions: number | null;
  maxDifficulty: number | null;
}>;
export type SeoGrowth = Readonly<{
  closeToPageOne: readonly SeoQueryRow[];
  closeToPageOneTotal: number;
  lowCtr: readonly SeoPageRow[];
  notFound: readonly SeoPageRow[];
  notFoundTotal: number;
  /** Live pages missing from the top pages Google reported. Their impressions are unknown, not zero. */
  notReported: readonly SeoPageRow[];
  notReportedTotal: number;
  siteCtr: string;
  keywordMetrics: boolean;
}>;

export function queryRow(row: SeoReport['queries'][number], metric?: SeoKeywordMetric,
  { text, locale }: SeoWords = ENGLISH_WORDS): SeoQueryRow {
  return {
    id: row.key,
    query: row.key,
    position: row.position.toFixed(1),
    impressions: formatCompact(row.impressions),
    clicks: formatSeoNumber(row.clicks, locale),
    volume: metric?.volume != null ? text('plugins.seo.ui.mo', '{count}/mo', { count: formatCompact(metric.volume) }) : null,
    difficulty: metric?.difficulty ?? null,
  };
}

export function searchPageRow(row: SeoReport['pages'][number], baseUrl?: string,
  { text }: SeoWords = ENGLISH_WORDS): SeoPageRow {
  return { id: row.key, path: pagePath(row.key, baseUrl),
    detail: text('plugins.seo.ui.impressions2', '{count} impressions', { count: formatCompact(row.impressions) }),
    fact: text('plugins.seo.ui.ctr', '{percent}% CTR', { percent: (row.ctr * 100).toFixed(1) }) };
}

export type SeoCrawledPage = SeoCardPage & Pick<Page, 'statusCode' | 'fetchError'>;
export function crawledPageRow(page: SeoCrawledPage, baseUrl?: string): SeoPageRow {
  return { id: page.url, path: pagePath(page.url, baseUrl),
    detail: page.statusCode === null ? page.fetchError ?? '—' : String(page.statusCode),
    fact: page.title ?? '—' };
}

export function growthView(
  report: SeoReport,
  options: Readonly<{
    filters: SeoGrowthFilters;
    keywordMetrics?: Readonly<Record<string, SeoKeywordMetric>>;
    baseUrl?: string;
  }>,
  words: SeoWords = ENGLISH_WORDS,
): SeoGrowth {
  const { text } = words;
  const metrics = options.keywordMetrics;
  const { minImpressions, maxDifficulty } = options.filters;
  const striking = report.opportunities.strikingDistance
    .filter(
      (row) => minImpressions === null || row.impressions > minImpressions,
    )
    .filter(
      (row) =>
        maxDifficulty === null ||
        !metrics ||
        (metrics[row.key]?.difficulty ?? Infinity) < maxDifficulty,
    );
  const pageTotal = report.pages.reduce(
    (acc, row) => ({
      clicks: acc.clicks + row.clicks,
      impressions: acc.impressions + row.impressions,
    }),
    { clicks: 0, impressions: 0 },
  );
  return {
    closeToPageOne: striking.map((row) => queryRow(row, metrics?.[row.key], words)),
    closeToPageOneTotal: striking.length,
    lowCtr: report.opportunities.lowCtr.slice(0, 3).map((row) => searchPageRow(row, options.baseUrl, words)),
    notFound: report.opportunities.zeroImpressions.slice(0, 3).map((url) => ({
      id: url,
      path: pagePath(url, options.baseUrl),
      detail: text('plugins.seo.ui.inSitemapIndexable200', 'In sitemap · indexable · 200'),
      fact: '',
    })),
    notFoundTotal: report.opportunities.zeroImpressions.length,
    notReported: report.opportunities.notInTopRows.slice(0, 3).map((url) => ({
      id: url, path: pagePath(url, options.baseUrl), detail: '', fact: '',
    })),
    notReportedTotal: report.opportunities.notInTopRows.length,
    siteCtr: pageTotal.impressions ? `${((pageTotal.clicks / pageTotal.impressions) * 100).toFixed(1)}%` : '—',
    keywordMetrics: Boolean(metrics),
  };
}

// ─── the agent's work ───────────────────────────────────────────────────────────────────────────────

/** What a "… with agent" press asks for; the surface turns it into a New Session through the host. */
export type SeoAgentIntent = Readonly<{
  /** Growth's own skill this work uses, given to the Session. A skill from the person's library is already theirs. */
  skill?: 'seo-growth' | 'seo-regressions' | 'product-marketing';
  title: string;
  prompt: string;
}>;

type SeoIntentSite = Readonly<{ id: string; name: string }>;

/** What is wrong and what to change, in the check's own words; a contributed check has only its title. */
const issueAdvice = (issue: SeoIssue): string[] => {
  const check = seoCheck(issue.code);
  return check ? [`${check.why} ${check.fix}`] : [];
};

/** The Agent reads the check's own English name, whatever language the page is shown in. */
const issueName = (issue: SeoIssue) => seoCheck(issue.code)?.title ?? issue.title;

export function fixIssueIntent(
  site: SeoIntentSite,
  issue: SeoIssue,
  pages: readonly string[] = issue.pages,
  { text, locale }: SeoWords = ENGLISH_WORDS,
): SeoAgentIntent {
  return {
    skill: 'seo-growth',
    title: text('plugins.seo.ui.fixOn', 'Fix {issue} on {site}', { issue: inSentence(issue.title, locale), site: site.name }),
    prompt: [
      `Use the seo-growth skill to fix "${issueName(issue)}" on ${site.name} (site ${site.id}, ${issue.severity}, check ${issue.code}).`,
      ...issueAdvice(issue),
      `Pages: ${pages.join(', ')}.`,
      ...(issue.code === 'missing_og_card' ? [
        "Discover the happier.design Actions and use the project's DESIGN.md with the shared 1200×630 Open Graph preset. Render a Happier Artifact for review, or use a project file or uploaded Artifact if Design is unavailable.",
        "Stage the reviewed image using the project's existing asset workflow. Set og:image to the site's public asset URL.",
        'Use the existing deploy approval, then recrawl the selected pages to confirm the public image.',
      ] : []),
      'Open one draft pull request with the fix.',
    ].join('\n'),
  };
}

export function fixCriticalIntent(
  site: SeoIntentSite,
  issues: readonly SeoIssue[],
  { text }: SeoWords = ENGLISH_WORDS,
): SeoAgentIntent {
  return {
    skill: 'seo-regressions',
    title: text('plugins.seo.ui.fixCriticalOn', 'Fix {count} critical on {site}', { count: issues.length, site: site.name }),
    prompt: [
      `Use the seo-regressions skill to fix the critical search issues on ${site.name} (site ${site.id}):`,
      ...issues.map((issue) => [`- ${issueName(issue)}: ${issue.pages.join(', ')}.`, ...issueAdvice(issue)].join(' ')),
      'Open one draft pull request with the fixes.',
    ].join('\n'),
  };
}
