import type {
  TelemetryAnalyticsInput,
  TelemetryAnalyticsResult,
  TelemetryCaptureReads,
} from '../telemetryCaptureReads';
import type {
  ProductAnalyticsData,
  ProductBreakdownList,
  ProductDeployMarker,
  ProductDeployImpact,
  ProductDeviceKind,
  ProductFilter,
  ProductFilterDimension,
  ProductFunnel,
  ProductFunnelEdit,
  ProductFunnelOption,
  ProductKpi,
  ProductMetricId,
  ProductLiveNow,
  ProductPropertySelection,
  ProductReadiness,
  ProductRetention,
  ProductTrendBucket,
} from './productAnalyticsModel';
import { getProductFunnelStepPath } from './productAnalyticsModel';
import type { ProductBreakdownSegment } from './ProductBreakdownCard';
import { formatWithCachedDateTimeFormatter } from '@/utils/datetime/cachedIntlFormatters';
import { productAnalyticsBreakdownLimit } from '@happier-dev/plugins-telemetry/capture-views';
import { TELEMETRY_ANALYTICS_SCHEMAS_V1 } from '@happier-dev/database-protocol';
import { readTelemetryVisitBounceRateV1 } from '@happier-dev/plugin-sdk/database';
import { PLUGIN_DAEMON_DATABASE_DEFAULT_LIMITS_V1 } from '@happier-dev/plugin-sdk/storage';
import { HappyError } from '@/utils/errors/errors';

const PAGEVIEW = '$pageview';
/** A speed measurement the script sends by itself; Growth shows it under Speed; nobody named it as an event. */
const WEB_VITAL = '$web_vital';
const ROWS = productAnalyticsBreakdownLimit - 1;
type ProductImpactMetric = Extract<ProductDeployImpact, { kind: 'compared' }>['metrics'][number];
const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

type Filters = NonNullable<TelemetryAnalyticsInput<'trend'>['filters']>;
type Breakdown = TelemetryAnalyticsResult<'breakdown'>;
type Dimension = TelemetryAnalyticsInput<'breakdown'>['dimension'];
type InitialBreakdowns = Partial<Record<Dimension['kind'], Breakdown | null>>;

/** The page's filter dimensions in the analytics contract's own words (`AnalyticsFilterV1.kind`). */
const FILTER_KIND: Readonly<
  Record<ProductFilterDimension, Filters[number]['kind']>
> = {
  page: 'path',
  source: 'referrer',
  utmSource: 'utm_source',
  campaign: 'utm_campaign',
  event: 'event',
  device: 'device',
  browser: 'browser',
  os: 'os',
  release: 'release',
  service: 'service',
};

export function toAnalyticsFilters(filters: readonly ProductFilter[]): Filters {
  return filters.map(
    (filter): Filters[number] => filter.dimension === 'property'
      ? { kind: 'property', key: filter.key, operator: filter.operator, value: filter.value }
      : { kind: FILTER_KIND[filter.dimension], operator: filter.operator, value: filter.value } as Filters[number],
  );
}

/** The store's bucket for a window: minutes inside an hour, hours up to a week, days beyond. */
export function productBucketMs(windowMs: number): number {
  return windowMs <= HOUR ? MINUTE : windowMs <= 7 * DAY ? HOUR : DAY;
}

function listOf(
  result: Breakdown,
  visitors: number | null,
  isEventList: boolean,
  offset: number,
): ProductBreakdownList {
  const visible = result.rows.filter(row => !isEventList || (row.key !== PAGEVIEW && row.key !== WEB_VITAL));
  const firstOmitted = visible[ROWS];
  const nextRow = firstOmitted ? result.rows.indexOf(firstOmitted) : result.hasMore ? result.rows.length : 0;
  const rows = visible.slice(0, ROWS).map(row => {
    const rate = visitors && row.uniqueActors !== null ? row.uniqueActors / visitors : null;
    return {
      key: row.key,
      value: row.uniqueActors,
      share: isEventList ? null : rate,
      ...(isEventList || row.uniqueActors === null ? { occurrences: row.events } : {}),
      ...(isEventList ? { conversion: rate } : {}),
      // This breakdown read covers one window.
      change: null,
    };
  });
  return nextRow > 0 ? { rows, total: null, nextOffset: offset + nextRow } : { rows, total: rows.length };
}

const isDevice = (key: string): key is ProductDeviceKind =>
  key === 'desktop' || key === 'mobile' || key === 'tablet';

function readiness(
  reads: TelemetryCaptureReads,
  input: Readonly<{
    now: number;
    filters: readonly ProductFilter[];
    lastEventAt: number | null;
    collectorReadiness: ProductReadiness | null;
    signal?: AbortSignal;
  }>,
  totalEvents: number,
): ProductReadiness | Promise<ProductReadiness> {
  if (totalEvents > 0 || input.lastEventAt !== null || input.collectorReadiness === 'receiving') return 'receiving';
  if (input.collectorReadiness === 'redeploy_required') return 'redeploy_required';
  if (!input.filters.length) return 'waiting_for_first_data';
  // An empty filtered overview cannot establish first use. Check the source's event catalog
  // when its status has not already told us that it has received data.
  return reads.analytics('names', { since: 0, until: input.now, limit: 1 }, input.signal).then(
    ({ events }) => events.length > 0 ? 'receiving' : 'waiting_for_first_data',
  );
}

function funnelOf(
  result: TelemetryAnalyticsResult<'funnelRead'>,
): ProductFunnel | null {
  if (!result.definition || result.steps.length < 2) return null;
  // The measured funnel's own steps: `definition.steps` is only the first funnel's.
  const definition = result.funnels?.find((funnel) => funnel.id === result.activeFunnelId)?.steps
    ?? result.definition.steps;
  return {
    medianSecondsToConvert: result.medianSecondsToConvert ?? null,
    steps: result.steps.map((step, index) => {
      const filter = definition[index]?.propertyFilter;
      const path = step.event === PAGEVIEW ? getProductFunnelStepPath(definition[index]) : null;
      return {
        event: step.event,
        path,
        condition:
          filter && !path
            ? { key: filter.key, value: String(filter.value) }
            : null,
        actors: step.actors,
        conversionFromStart: step.conversionFromStart,
        dropoffFromPrevious: step.dropoffFromPrevious,
        medianSecondsFromPrevious: step.medianSecondsFromPrevious,
        previousConversionFromStart: result.previousStepConversions?.[step.index] ?? null,
      };
    }),
  };
}

export function readProductLiveSnapshot(bytes: Uint8Array): ProductLiveNow {
  const snapshot = JSON.parse(new TextDecoder().decode(bytes));
  return projectProductLive(TELEMETRY_ANALYTICS_SCHEMAS_V1.live.result.parse(snapshot.result));
}

export function projectProductLive(result: TelemetryAnalyticsResult<'live'>): ProductLiveNow {
  return {
    minutes: result.buckets.slice(-30).map(({ at, uniqueActors, events }) => ({
      at, visitors: events === 0 ? 0 : uniqueActors, events,
    })),
    activePages: result.activePages.map((row) => ({
      key: row.key,
      value: row.uniqueActors,
    })),
    incoming: result.recentEvents.map((event) => ({
      id: event.id,
      event: event.name,
      path: event.path,
      detail: '',
      at: event.at,
    })),
  };
}

type ProductSelection = Readonly<{
  now: number;
  windowMs: number;
  filters: readonly ProductFilter[];
}>;

function analyticsSelection(input: ProductSelection) {
  const filters = toAnalyticsFilters(input.filters);
  return {
    since: input.now - input.windowMs,
    until: input.now,
    ...(filters.length ? { filters } : {}),
  };
}

export function productTrendInput(selection: ProductSelection, metric: 'visitors' | 'pageviews') {
  return {
    ...analyticsSelection(selection),
    bucketMs: productBucketMs(selection.windowMs),
    ...(metric === 'pageviews' ? { event: PAGEVIEW } : {}),
  };
}

const EMPTY_BREAKDOWN: ProductBreakdownList = Object.freeze({ rows: [], total: 0 });
const BREAKDOWN_DIMENSION = {
  top: { kind: 'path' },
  entry: { kind: 'entry' },
  exit: { kind: 'exit' },
  referrers: { kind: 'referrer' },
  utmSource: { kind: 'utm_source' },
  campaign: { kind: 'utm_campaign' },
  events: { kind: 'event' },
  properties: null,
  browser: { kind: 'browser' },
  os: { kind: 'os' },
} as const satisfies Record<ProductBreakdownSegment, Dimension | null>;

export type ProductViewBreakdown = Exclude<ProductBreakdownSegment, 'events' | 'properties'>;
export type ProductViewChoice =
  | { kind: 'metric'; metric: ProductMetricId }
  | { kind: 'breakdown'; segment: ProductViewBreakdown };

export function isProductViewBreakdown(segment: ProductBreakdownSegment): segment is ProductViewBreakdown {
  return segment !== 'events' && segment !== 'properties';
}

function breakdownInput(input: ProductSelection, dimension: Dimension): TelemetryAnalyticsInput<'breakdown'> {
  return { ...analyticsSelection(input), dimension, limit: ROWS + 1 };
}

function productOverviewInput(selection: ProductSelection) {
  return { ...productTrendInput(selection, 'visitors'), limit: ROWS + 1, includeVisitMetrics: true as const };
}

export function productViewQuery(input: Readonly<{
  selection: ProductSelection;
  choice: ProductViewChoice;
  address: NonNullable<TelemetryCaptureReads['analyticsViewSource']>['address'];
  collectorMachineId: string;
  funnel: ProductFunnelOption | undefined;
}>) {
  const { selection, choice, address } = input;
  if (choice.kind === 'breakdown') {
    return {
      query: { operation: 'breakdown', input: { ...breakdownInput(selection, BREAKDOWN_DIMENSION[choice.segment]), ...address } },
      measure: 'uniqueActors',
    } as const;
  }
  switch (choice.metric) {
    case 'visitors':
    case 'pageviews':
      return {
        query: { operation: 'trend', input: { ...productTrendInput(selection, choice.metric), ...address } },
        measure: choice.metric === 'visitors' ? 'uniqueActors' : 'events',
      } as const;
    case 'visits':
    case 'bounceRate':
      return {
        query: { operation: 'overview', input: { ...productOverviewInput(selection), ...address } },
        measure: choice.metric,
      } as const;
    case 'conversionRate': {
      const { funnel, collectorMachineId } = input;
      if (!funnel) return null;
      const bucketMs = productBucketMs(selection.windowMs);
      return {
        query: { operation: 'funnel', input: {
          ...analyticsSelection(selection), ...address,
          ...(collectorMachineId ? { funnelId: funnel.id, comparisonBucketMs: bucketMs } : { steps: [...funnel.steps], bucketMs }),
        } },
        measure: 'conversionFromStart',
      } as const;
    }
  }
}

const EVENT_NAMES_LIMIT = Math.min(50, PLUGIN_DAEMON_DATABASE_DEFAULT_LIMITS_V1.maximumResultRows - 1);

export async function readProductReleaseNames(
  reads: TelemetryCaptureReads,
  input: ProductSelection,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const result = await reads.analytics('breakdown', breakdownInput({
    ...input,
    filters: input.filters.filter(filter => filter.dimension !== 'release'),
  }, { kind: 'release' }), signal);
  return result.rows.map(row => row.key);
}

type ProductPropertyChoice = Readonly<{
  id: string;
  label: string;
  selection?: ProductPropertySelection;
}>;

export type ReadProductPropertyChoices = (
  key: string | null,
  offset: number,
  signal: AbortSignal,
) => Promise<Readonly<{ choices: readonly ProductPropertyChoice[]; nextOffset: number | null }>>;

function readProductPropertyKeys(
  reads: TelemetryCaptureReads,
  input: ProductSelection,
  offset: number,
  signal: AbortSignal,
) {
  const eventFilter = input.filters.flatMap(filter => filter.dimension === 'event' && filter.operator === 'is' ? [filter] : [])[0];
  return reads.analytics('properties', {
    since: input.now - input.windowMs,
    until: input.now,
    limit: ROWS + 1,
    ...(offset > 0 ? { offset } : {}),
    ...(eventFilter ? { event: eventFilter.value } : {}),
  }, signal);
}

export async function readProductPropertyChoices(
  reads: TelemetryCaptureReads,
  input: ProductSelection,
  key: string | null,
  offset: number,
  signal: AbortSignal,
): ReturnType<ReadProductPropertyChoices> {
  if (key === null) {
    const result = await readProductPropertyKeys(reads, input, offset, signal);
    return {
      choices: result.propertyKeys.map(id => ({ id, label: id })),
      nextOffset: result.hasMore ? offset + result.propertyKeys.length : null,
    };
  }
  const result = await reads.analytics('breakdown', {
    ...breakdownInput({
      ...input,
      filters: input.filters.filter(filter => filter.dimension !== 'property'),
    }, { kind: 'property', key, scalarValues: true }),
    offset,
  }, signal);
  return {
    choices: result.rows.flatMap(row => {
      const value = row.propertyValue;
      if (value === undefined) return [];
      const id = JSON.stringify(value);
      return [{ id, label: id, selection: { key, value } }];
    }),
    nextOffset: result.hasMore ? offset + result.rows.length : null,
  };
}

export async function readProductEventNames(
  reads: TelemetryCaptureReads,
  selection: Pick<ProductSelection, 'now' | 'windowMs'>,
  signal?: AbortSignal,
): Promise<readonly string[]> {
  const result = await reads.analytics(
    'names',
    {
      since: selection.now - selection.windowMs,
      until: selection.now,
      limit: EVENT_NAMES_LIMIT,
    },
    signal,
  );
  return result.events.map((entry) => entry.name).filter((name) => name !== WEB_VITAL);
}

export async function readProductBreakdown(
  reads: TelemetryCaptureReads,
  input: ProductSelection,
  segment: ProductBreakdownSegment,
  visitors: number | null,
  signal: AbortSignal,
  initialBreakdowns?: InitialBreakdowns,
  offset = 0,
): Promise<ProductBreakdownList> {
  if (segment === 'properties') {
    const result = await readProductPropertyKeys(reads, input, offset, signal);
    const rows = result.propertyKeys.slice(0, ROWS).map((key) => ({
      key,
      value: null,
      share: null,
      change: null,
    }));
    const hasMore = result.hasMore || result.propertyKeys.length > ROWS;
    return hasMore && rows.length > 0
      ? { rows, total: null, nextOffset: offset + rows.length }
      : { rows, total: rows.length };
  }
  const dimension = BREAKDOWN_DIMENSION[segment];
  if (!dimension) return EMPTY_BREAKDOWN;
  const initial = initialBreakdowns?.[dimension.kind];
  if (initial === null) {
    throw new HappyError('analytics_store_unavailable', false, { code: 'analytics_store_unavailable' });
  }
  const result = initial ?? await reads.analytics('breakdown', {
    ...breakdownInput(input, dimension),
    ...(offset > 0 ? { offset } : {}),
  }, signal);
  return listOf(result, visitors, segment === 'events', offset);
}

/** One Product overview read on the admitted placement. */
export async function readProductAnalytics(
  reads: TelemetryCaptureReads,
  input: ProductSelection & Readonly<{
    lastEventAt: number | null;
    collectorReadiness: ProductReadiness | null;
    signal?: AbortSignal;
  }>,
): Promise<Readonly<{
  data: Omit<ProductAnalyticsData, 'funnel' | 'offlineSince'>;
  visitors: number | null;
  initialBreakdowns: InitialBreakdowns;
}>> {
  const query = productOverviewInput(input);
  const overview = await reads.productOverview(query, input.signal);
  const { trend, previous, pageviews, visitMetrics, breakdowns: { device, service } } = overview;
  // The collector has no actor measurement where nothing matched; nobody is a known number.
  const visitors = trend.totalEvents === 0 ? 0 : trend.uniqueActors;
  const kpis: ProductKpi[] = [
    {
      id: 'visitors',
      value: visitors,
      previous: previous.uniqueActors,
      spark: trend.buckets.map((bucket) => bucket.uniqueActors),
    },
    ...(visitMetrics ? [{
      id: 'visits' as const,
      value: visitMetrics.current.visits,
      previous: visitMetrics.previous.visits,
      spark: visitMetrics.current.buckets.map(bucket => bucket.visits),
    }] : []),
    {
      id: 'pageviews',
      value: pageviews.totalEvents,
      previous: overview.previousPageviews?.totalEvents ?? null,
      spark: pageviews.buckets.map((bucket) => bucket.events),
    },
    ...(visitMetrics ? [{
      id: 'bounceRate' as const,
      value: readTelemetryVisitBounceRateV1(visitMetrics.current),
      previous: readTelemetryVisitBounceRateV1(visitMetrics.previous),
      spark: visitMetrics.current.buckets.map(readTelemetryVisitBounceRateV1),
    }] : []),
  ];
  const pageviewAt = new Map(
    pageviews.buckets.map((bucket) => [bucket.at, bucket.events]),
  );
  const previousPageviewAt = new Map(overview.previousPageviews?.buckets.map(bucket => [bucket.at + input.windowMs, bucket.events]));
  const previousAt = new Map(previous.buckets.map(bucket => [bucket.at + input.windowMs, bucket.uniqueActors]));
  const visitsAt = new Map(visitMetrics?.current.buckets.map(bucket => [bucket.at, bucket]));
  const previousVisitsAt = new Map(visitMetrics?.previous.buckets.map(bucket => [bucket.at + input.windowMs, bucket]));
  const visitorsAt = new Map(trend.buckets.map(bucket => [bucket.at, bucket.uniqueActors]));
  const bucketTimes = overview.previousPageviews
    ? [...new Set([...visitorsAt.keys(), ...pageviewAt.keys(), ...previousAt.keys(), ...previousPageviewAt.keys()])]
      .sort((left, right) => left - right)
    : [...visitorsAt.keys()];
  const buckets: ProductTrendBucket[] = bucketTimes.map(at => ({
    at,
    values: {
      visitors: visitorsAt.get(at) ?? null,
      visits: visitMetrics ? visitsAt.get(at)?.visits ?? 0 : null,
      pageviews: pageviewAt.get(at) ?? 0,
      bounceRate: readTelemetryVisitBounceRateV1(visitsAt.get(at)),
      conversionRate: null,
    },
    previous: {
      visitors: previousAt.get(at) ?? null,
      visits: visitMetrics ? previousVisitsAt.get(at)?.visits ?? 0 : null,
      pageviews: overview.previousPageviews ? previousPageviewAt.get(at) ?? 0 : null,
      bounceRate: readTelemetryVisitBounceRateV1(previousVisitsAt.get(at)),
      conversionRate: null,
    },
  }));
  const deviceTotal = device.rows.reduce((sum, row) => sum + (row.uniqueActors ?? 0), 0);
  const data: Omit<ProductAnalyticsData, 'funnel' | 'offlineSince'> = {
    readiness: await readiness(reads, input, trend.totalEvents),
    totalEvents: trend.totalEvents,
    lastEventAt: input.lastEventAt,
    actorsAvailable: visitors !== null,
    kpis,
    trendBucketMs: query.bucketMs,
    trend: buckets,
    markers: [],
    breakdowns: {
      pages: {
        top: EMPTY_BREAKDOWN,
        entry: EMPTY_BREAKDOWN,
        exit: EMPTY_BREAKDOWN,
      },
      sources: {
        referrers: EMPTY_BREAKDOWN,
        utmSource: EMPTY_BREAKDOWN,
        campaign: EMPTY_BREAKDOWN,
      },
      events: {
        events: EMPTY_BREAKDOWN,
        properties: EMPTY_BREAKDOWN,
      },
      devices: {
        kinds: device.rows
          .filter((row) => isDevice(row.key))
          .map((row) => ({
            id: row.key as ProductDeviceKind,
            share: row.uniqueActors === null || !deviceTotal ? null : row.uniqueActors / deviceTotal,
            ...(row.uniqueActors === null ? { occurrences: row.events } : {}),
          })),
        browser: EMPTY_BREAKDOWN,
        os: EMPTY_BREAKDOWN,
      },
    },
    live: null,
    releases: [],
    surfaces: service.rows.flatMap((row) => (row.key ? [row.key] : [])),
  };
  return { data, visitors, initialBreakdowns: overview.breakdowns };
}

/** `telemetry.funnel.read` for one named funnel; `funnelId` null reads the Environment's first. */
export async function readProductFunnel(
  reads: TelemetryCaptureReads,
  selection: ProductSelection,
  funnelId: string | null,
  signal: AbortSignal,
) {
  const result = await reads.analytics('funnelRead', {
    ...analyticsSelection(selection),
    comparisonBucketMs: productBucketMs(selection.windowMs),
    ...(funnelId === null ? {} : { funnelId }),
  }, signal);
  const funnel = funnelOf(result);
  const conversionBuckets = result.conversionBuckets ?? [];
  const kpi: ProductKpi = {
    id: 'conversionRate',
    value: funnel?.steps[0]?.actors ? funnel.steps.at(-1)!.conversionFromStart : null,
    previous: result.previousConversionFromStart ?? null,
    spark: conversionBuckets.map(bucket => bucket.conversionFromStart),
  };
  const funnels: readonly ProductFunnelOption[] = result.funnels ?? [];
  return {
    funnel,
    kpi,
    conversionBuckets,
    previousConversionBuckets: result.previousConversionBuckets ?? [],
    revision: result.definition?.revision ?? 0,
    funnels,
    activeFunnelId: result.activeFunnelId ?? null,
  };
}

/** The card's columns, stated so they never follow a store default. */
export const PRODUCT_RETENTION_DAY_OFFSETS = [0, 1, 7, 30] as const;
/**
 * MAU's own 30 days (the Action counts actors active in the last 30 days it reads), so DAU, WAU and MAU stay true at
 * every page window; the page's filters still apply.
 */
export const PRODUCT_RETENTION_HORIZON_MS = 30 * DAY;

export async function readProductRetention(
  reads: TelemetryCaptureReads,
  selection: Pick<ProductSelection, 'now' | 'filters'>,
  signal: AbortSignal,
): Promise<ProductRetention> {
  const result = await reads.analytics('retention', {
    ...analyticsSelection({ ...selection, windowMs: PRODUCT_RETENTION_HORIZON_MS }),
    dayOffsets: [...PRODUCT_RETENTION_DAY_OFFSETS],
  }, signal);
  return {
    dayOffsets: PRODUCT_RETENTION_DAY_OFFSETS,
    cohorts: result.cohorts
      .map((cohort) => ({
        at: cohort.at,
        actors: cohort.actors,
        rates: PRODUCT_RETENTION_DAY_OFFSETS.map(
          (offset) => cohort.retention.find((point) => point.dayOffset === offset)?.rate ?? null,
        ),
      }))
      .sort((a, b) => b.at - a.at),
    dau: result.stickiness.dau,
    wau: result.stickiness.wau,
    mau: result.stickiness.mau,
    stickiness: result.stickiness.dauOverMau,
  };
}

/** A receipt header carries no release name, so people tell deploys apart by when they went out. */
const DEPLOY_NAME_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = Object.freeze({
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export async function readProductMarkers(
  reads: TelemetryCaptureReads,
  servingDeploymentId: string | null | undefined,
  signal: AbortSignal,
  locale: string,
): Promise<readonly ProductDeployMarker[]> {
  const receipts = await reads.productReceipts(signal);
  const settled = receipts.flatMap((receipt) =>
    receipt.operation !== 'teardown' && receipt.settledAtMs !== undefined
      ? [{ id: receipt.id, at: receipt.settledAtMs, version: formatWithCachedDateTimeFormatter(
          receipt.settledAtMs, locale, DEPLOY_NAME_FORMAT_OPTIONS), commit: null }]
      : [],
  ).sort((a, b) => b.at - a.at);
  const liveId = servingDeploymentId === undefined ? settled[0]?.id : servingDeploymentId;
  return settled.map((marker) => ({ ...marker, live: marker.id === liveId }));
}

export async function readProductImpact(
  reads: TelemetryCaptureReads,
  marker: ProductDeployMarker,
  markers: readonly ProductDeployMarker[],
  windowMs: number,
  funnelId: string | null,
  signal?: AbortSignal,
): Promise<ProductDeployImpact> {
  const events = await reads.compareProduct(windowMs, funnelId, signal);
  const { funnelConversion: funnel, productDetails } = events;
  const previous = markers.find((item) => item.id === events.previousDeploymentId);
  const sinceMs = Date.now() - marker.at;
  const comparison = events.status === 'comparable' ? events : funnel?.status === 'comparable' ? funnel : null;
  if (!comparison) {
    return {
      kind: 'inconclusive',
      reason: events.status === 'inconclusive' ? events.reasons[0] ?? 'telemetry_unavailable' : 'telemetry_unavailable',
      version: marker.version,
      previousVersion: previous?.version ?? null,
      sinceMs,
      previousLiveMs: previous ? marker.at - previous.at : null,
    };
  }
  if (comparison.liveDeploymentId !== marker.id) {
    throw new HappyError('deployment_unavailable', false, { code: 'deployment_unavailable' });
  }
  const metrics = [
    { id: 'events', result: events },
    { id: 'conversionRate', result: funnel },
  ] as const;
  const beforeConversion = funnel?.status === 'comparable' ? funnel.before?.measurements : undefined;
  const afterConversion = funnel?.status === 'comparable' ? funnel.after?.measurements : undefined;
  const beforeWindow = comparison.before?.measurements?.window;
  const afterWindow = comparison.after?.measurements?.window;
  const windows = beforeWindow && afterWindow ? { before: beforeWindow, after: afterWindow } : null;
  // The two means are rendered as independent lines over their measured intervals.
  const trend = windows && beforeConversion?.value !== undefined && afterConversion?.value !== undefined
    ? [...new Set([windows.before.since, windows.before.until, marker.at, windows.after.since, windows.after.until])]
        .sort((left, right) => left - right)
        .map((at) => ({ at, value: null }))
    : [];
  const repositoryComparison = productDetails?.repositoryComparison;
  return {
    kind: 'compared',
    before: { version: previous?.version ?? '—', commit: repositoryComparison?.beforeSha ?? previous?.commit ?? null },
    after: { ...marker, commit: repositoryComparison?.afterSha ?? marker.commit },
    windowMs: afterWindow ? afterWindow.until - afterWindow.since : windowMs,
    windows,
    metrics: metrics.flatMap<ProductImpactMetric>(({ id, result }) => {
      if (result?.status !== 'comparable') return [];
      const before = result.before?.measurements?.value;
      const after = result.after?.measurements?.value;
      return before !== undefined && after !== undefined ? [{ id, before, after }] : [];
    }).concat(productDetails?.visitors ? [{ id: 'visitors', ...productDetails.visitors }] : []),
    shifts: productDetails?.events?.flatMap(({ key, change }) =>
      change === null || change === 0 ? [] : [{ key, change }]) ?? [],
    commits: null,
    ...(repositoryComparison ? { repositoryComparison } : {}),
    trend,
    rows: productDetails ? {
      pages: productDetails.pages,
      sources: productDetails.sources,
      events: productDetails.events,
      devices: productDetails.devices,
    } : {},
    devices: productDetails?.deviceShares ?? [],
    funnel: productDetails?.funnel ?? null,
    medianSecondsToConvert: productDetails?.medianSecondsToConvert ?? null,
  };
}

/** A new funnel's id: its name as a slug (`funnel` when nothing latin is left), numbered past the ids already taken. */
function newFunnelId(name: string, taken: readonly string[]): string {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'funnel';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * `telemetry.funnel.set` for one named funnel, in the contract's words (a page step is `$pageview` with a path
 * filter). A new funnel gets its id here; the saved funnel's id is returned so the page can show it.
 */
export async function saveProductFunnel(
  reads: TelemetryCaptureReads,
  expectedRevision: number,
  edit: ProductFunnelEdit,
  funnels: readonly ProductFunnelOption[],
): Promise<string> {
  const funnelId = edit.funnelId ?? newFunnelId(edit.name, funnels.map((funnel) => funnel.id));
  const currentSteps = funnels.find((funnel) => funnel.id === edit.funnelId)?.steps;
  const sameSteps = currentSteps?.length === edit.steps.length && edit.steps.every((step, index) => {
    const current = currentSteps[index];
    return current?.event === step.event && current.propertyFilter?.key === step.propertyFilter?.key
      && current.propertyFilter?.value === step.propertyFilter?.value;
  });
  await reads.analytics('funnelSet', {
    expectedRevision, funnelId, name: edit.name, ...(sameSteps ? {} : { steps: [...edit.steps] }),
  });
  return funnelId;
}

/** `telemetry.funnel.set` with `delete`: the owner refuses the Environment's last funnel. */
export async function deleteProductFunnel(reads: TelemetryCaptureReads, expectedRevision: number, funnelId: string) {
  await reads.analytics('funnelSet', { expectedRevision, funnelId, delete: true });
}

/** The schema's own page bound (`maximumResultRows - 1`) for one `telemetry.events.export` page. */
const EXPORT_PAGE_LIMIT = PLUGIN_DAEMON_DATABASE_DEFAULT_LIMITS_V1.maximumResultRows - 1;

export async function exportProductEvents(
  reads: TelemetryCaptureReads,
  input: Readonly<{ since: number; until: number; format?: 'json' | 'ndjson'; offset?: number }>,
  signal?: AbortSignal,
): Promise<TelemetryAnalyticsResult<'export'>> {
  return reads.analytics(
    'export',
    {
      since: input.since,
      until: input.until,
      limit: EXPORT_PAGE_LIMIT,
      ...(input.offset === undefined ? {} : { offset: input.offset }),
      format: input.format ?? 'ndjson',
    },
    signal,
  );
}

export async function deleteProductActor(
  reads: TelemetryCaptureReads,
  actorId: string,
  signal?: AbortSignal,
): Promise<TelemetryAnalyticsResult<'deleteActor'>> {
  return reads.analytics('deleteActor', { actorId }, signal);
}
