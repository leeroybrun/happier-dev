// Initialise the Agent catalog before the Cost bodies reach it through the Usage test harness.
import '@/agents/backendCatalog/agentCatalogProjection';
import { bundledUsageModelPriceCatalog } from '@happier-dev/protocol/usage/usageModelPriceCatalog';
import { WidgetFrameBodyCaptionContext, WidgetFrameBodySummaryContext, type WidgetSummaryReading } from '@/components/widgets/frame/widgetFrameBodyCaption';
import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChartDatum, CompositionStrip, HappierDataMetric, HappierDataRows, HappierProvenanceChip, HappierDataTable, RankedRows, StackedSeriesChart, UsageAgentRiver, UsageConstellation } from '@happier-dev/plugin-ui/presentation';
import { WidgetPresentationProvider } from '@happier-dev/plugin-ui/components';
import { normalizeUsageQuery } from '@happier-dev/protocol/inputs/usageQuery';
import { resolveUsageComparisonQuery, resolveUsagePageAggregation, type UsageAccountingSourceSnapshot } from '@happier-dev/protocol/usage/resolveUsagePageAggregation';
import { projectUsagePageCost, resolveUsageCostForSelection} from '@happier-dev/protocol/usage/usageCostFacts';
import { repriceUsageAnalyticsResponse} from '@happier-dev/protocol/usage/usageCost';
import { type UsageAnalyticsContribution, type UsageAnalyticsQueryResponse } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { addUsageMeasuredTokens, createEmptyUsageTokens } from '@happier-dev/protocol/usage/usageAggregation';
import { allocateUsageOutcomes } from '@happier-dev/protocol/usage/usageOutcomeAllocation';
import { UsageAnalyticsQueryRequestSchema, UsageAnalyticsQueryResponseSchema } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { resolveUsageTokenCategories } from '@happier-dev/protocol/usage/usageTokenCategories';
import { projectUsageAnalyticsSummary } from '@happier-dev/protocol/usage/usageCost';
import { ScmPullRequestWorkEvidenceSchema } from '@happier-dev/protocol/scm/pullRequests';
import { summarizeUsageWork } from './usageWorkPresentation';
import { usagePageCostTrend } from '../usageCostPresentation';
import { UsageChartInteractions } from '../usageChartInteractions';
import { ChartTooltip } from '@/components/ui/charts';
import { renderScreen, standardCleanup } from '@/dev/testkit';
import { renderMountedCurrentUiContext } from '@/dev/testkit/harness/mountedCurrentUiContext';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { getPreferredLanguage, preloadTranslations, setPreferredLanguageFromSettings, t } from '@/text';
import { UsagePeriodSummaryWidget } from './UsagePeriodSummaryWidget';
import { formatUsageDurationCompact } from './usageHowYouWorkPresentation';
import { UsageFootprintWidget } from './UsageFootprintWidget';
import { formatTokenCount } from '@/utils/format/usageNumbers';
import { UsageCostFactsWidget } from './UsageCostFactsWidget';
import { UsageWidgetBody } from './UsageWidgetBody';
import { readUsageCoverageRows, UsageSourceCoverageWidget, UsageUnpricedWidget } from './UsageSourcePanels';
import { UsageDailyWidget } from './UsageDailyWidget';
import { UsageFlowWidget } from './UsageFlowWidget';
import { UsageBreakdownsWidget } from './UsageBreakdownsWidget';
import { UsageConstellationBody } from './UsageChartStyleBodies';
import { usageAgentTitle, usageSourceTitle } from '@/sync/domains/usage/usageLabels';
import { leadingUsageRows, usageAdmittedAccountingCoverage, UsageCoverageLine, UsagePageCaptionHost, UsageShowAllRows, usagePartialHistoryLabel, usagePeriodPhrase } from './usageBodyKit';
import { usageQaAccountingFixture } from '@/dev/testkit/fixtures/usageQaAccountingFixture';
import { UsageEfficiencyWidget } from './UsageEfficiencyWidget';
import { UsageModelPricesEditor } from './UsageModelPrices';
import type { UsageWidgetBodyModel } from '../useUsageWidgetResource';

let controlsHome: Awaited<ReturnType<typeof serveActionHomes>> | undefined;
afterEach(async () => { standardCleanup(); await controlsHome?.dispose(); controlsHome = undefined; });
async function renderControls(children: React.ReactNode) {
  controlsHome = await serveActionHomes({ homes: [{ key: 'cost', serverUrl: 'https://usage-cost-controls.test', accountId: 'cost-account' }],
    route: request => request.path === '/v1/kv/bulk' ? Response.json({ values: [] }) : undefined });
  const server = controlsHome.homes.cost!;
  publishAppliedActiveServerSnapshot({ serverId: server.id, serverUrl: server.serverUrl, generation: 0 });
  return renderMountedCurrentUiContext(children);
}

const day = 86_400_000;
const tokens = { input: 10, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 10 };
function mountedCosts(unpriced: boolean | 'all' = false, tokenCount = 10) {
  const tokens = { input: tokenCount, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: tokenCount };
  const query = normalizeUsageQuery({ period: { startMs: 0, endMs: day }, metric: 'cost', costBasis: 'auto', breakdown: ['agent'] });
  const contributions: UsageAnalyticsContribution[] = [
    { id: 'a', sessionId: 's', turnId: 'a', observedAtMs: 1, eventCount: 1, agentId: 'claude', modelId: 'unknown-a',
      machineId: null, projectKey: null, workspaceId: null, source: 'runtime', sourceContext: { path: 'runtime', execution: 'happier' }, tokens,
      cost: unpriced === 'all' ? { reportedUsd: null, estimatedUsd: null, currency: 'USD', costSource: 'none' }
        : { reportedUsd: 1, estimatedUsd: 0.5, invoiceUsd: 0.2, currency: 'USD' } },
    { id: 'b', sessionId: 's', turnId: 'b', observedAtMs: 2, eventCount: 1, agentId: 'claude', modelId: 'unknown-b',
      machineId: null, projectKey: null, workspaceId: null, source: 'runtime', sourceContext: { path: 'runtime', execution: 'happier' }, tokens,
      cost: unpriced ? { reportedUsd: null, estimatedUsd: null, currency: 'USD', costSource: 'none' }
        : { reportedUsd: 2, estimatedUsd: 0.7, currency: 'USD' } },
  ];
  const cost = { reportedUsd: unpriced ? 1 : 3, estimatedUsd: unpriced ? 0.5 : 1.2, invoiceUsd: 0.2, currency: 'USD', costSource: 'none' as const };
  const slice = resolveUsagePageAggregation({ queries: [query], accounting: [{ query, status: 'available', value: repriceUsageAnalyticsResponse({
    v: 1, totals: { eventCount: 2, tokens: { ...tokens, input: tokenCount * 2, total: tokenCount * 2 }, cost }, contributions,
    series: [{ bucketStartMs: 0, bucketEndMs: day, eventCount: 2, tokens: { ...tokens, input: tokenCount * 2, total: tokenCount * 2 }, cost }],
    breakdowns: { agent: [{ key: 'claude', eventCount: 2, tokens: { ...tokens, input: tokenCount * 2, total: tokenCount * 2 }, cost }] },
    engineTimeline: [{ bucketStartMs: 0, bucketEndMs: day, leaders: [{ key: 'claude', eventCount: 2,
      tokens: { ...tokens, input: tokenCount * 2, total: tokenCount * 2 }, cost }] }],
  }, bundledUsageModelPriceCatalog) }] }, bundledUsageModelPriceCatalog).results[0]!;
  const identity = { query, authority: { serverId: 'home', accountId: 'usage-account' } };
  const model: UsageWidgetBodyModel = { requestedQuery: identity, shownQuery: identity, slice, pending: false, error: null,
    freshness: 'fresh', updatingPreviousPeriod: false, refreshing: false, refresh: async () => {} };
  return { query, slice, model, serverId: 'home' };
}

/** What a Home says about a period it read: to its end, or with history still missing. */
const periodCoverage = (complete: boolean): NonNullable<UsageAnalyticsQueryResponse['coverage']> => ({ status: complete ? 'complete' : 'partial',
  reasons: complete ? [] : ['incomplete_history'], missingDimensions: [], ranked: [], range: { complete },
  sources: [{ source: 'runtime', path: 'runtime', status: 'available', eventCount: 2, historyComplete: complete }] });

/** The caption a mounted body lends its frame (`useWidgetFrameBodyCaption`); a frame owner, not the body, draws it. */
function lentCaption() {
  let caption: string | null = null;
  return { lend: (next: string | null) => { if (next !== null) caption = next; }, read: () => caption };
}


/** Cost facts says one figure at rest; with a lead, the other facts are read in its basis chip's disclosure (82E). */
function readCostFacts(screen: { findAllByType: (type: unknown) => { props: Record<string, any> }[] }, id: string) {
  const metrics = screen.findAllByType(HappierDataMetric);
  return {
    lead: metrics.find(metric => metric.props.testID === `${id}.total`)?.props.value as number | string | undefined,
    atRest: metrics.filter(metric => String(metric.props.testID).startsWith(`${id}.fact.`)),
    chip: String(screen.findAllByType(ChartDatum).find(row => row.props.testID === `${id}.total.basis.detail`)?.props.datum.subtitle ?? ''),
  };
}

describe('one selected money basis across Usage bodies', () => {
  it('renders measured parts across breakdowns, cost facts and unpriced usage', async () => {
    const base = mountedCosts('all');
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens', breakdown: ['model'] });
    const parts = { input: 1710, output: 3, reasoning: null, cacheRead: null, cacheWrite: null, total: null };
    const source = base.slice.accounting!;
    const accounting = repriceUsageAnalyticsResponse({ ...source,
      totals: { ...source.totals, tokens: parts },
      contributions: source.contributions!.slice(0, 1).map(row => ({ ...row, modelId: 'parts-model', tokens: parts })),
      breakdowns: { model: [{ key: 'parts-model', eventCount: 1, tokens: parts, cost: source.contributions![0]!.cost }] },
    }, bundledUsageModelPriceCatalog);
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [{ query, status: 'available', value: accounting }] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<>
      <UsageBreakdownsWidget {...base} query={query} slice={slice} id="usage_breakdowns" testID="parts-breakdown" />
      <UsageCostFactsWidget {...base} query={query} slice={slice} id="usage_cost_facts" testID="parts-facts" />
      <UsageUnpricedWidget {...base} query={query} slice={slice} id="usage_unpriced" testID="parts-unpriced" />
    </>);
    expect.soft(screen.findAllByType(RankedRows)[0]?.props.rows ?? []).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'parts-model', value: 1713 }),
    ]));
    const metrics = screen.findAllByType(HappierDataMetric);
    expect.soft(metrics.find(row => row.props.testID === 'parts-facts.fact.unpriced')?.props.value).toBe(1713);
    expect.soft(metrics.find(row => row.props.testID === 'parts-unpriced.tokens')?.props.value).toBe(1713);
  });
  // USAGE-VISUAL-80B M2: "at least" already qualifies a total added up from its parts; how it was added up is the header
  // Details' to say, so no fact, row or note in a card body says it.
  it.each([true, false])('never says how token totals were added up in a card body (all from parts: %s)', async allFromParts => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, metric: 'tokens', breakdown: ['model'] });
    const partsOnly = { ...tokens, total: null };
    const cost = props.slice.accounting!.totals.cost;
    const models = [
      { key: 'parts-model', eventCount: 1, tokens: partsOnly, cost },
      { key: 'second-model', eventCount: 1, tokens: allFromParts ? partsOnly : tokens, cost },
    ];
    const facts = props.slice.costFactTotals!.filter(fact => fact.kind === 'estimated' || fact.kind === 'reported')
      .map(fact => ({ ...fact, tokens: allFromParts || fact.kind === 'reported' ? partsOnly : tokens }));
    const slice = { ...props.slice, costFactTotals: facts,
      accounting: { ...props.slice.accounting!, breakdowns: { model: models } } };
    const screen = await renderScreen(<>
      <UsageCostFactsWidget {...props} query={query} slice={slice} id="usage_cost_facts" testID="parts-facts" />
      <UsageBreakdownsWidget {...props} query={query} slice={slice} id="usage_breakdowns" testID="parts-breakdown" />
    </>);
    const localQualifier = t('usage.board.page.tokensFromParts');
    const sharedQualifier = t(allFromParts ? 'usage.board.page.tokensFromPartsOnce' : 'usage.board.page.tokensFromPartsSome');
    // The lead says the reported money once (D2), the estimated fact stands beneath; neither repeats the qualifier.
    const captions = screen.findAllByType(HappierDataMetric)
      .filter(metric => /^parts-facts\.(total|fact\.)/.test(String(metric.props.testID)));
    expect.soft(captions.map(metric => [
      metric.props.testID, String(metric.props.caption ?? '').includes(localQualifier),
    ])).toEqual([
      ['parts-facts.total', false],
    ]);
    // The estimated fact is read in the lead's basis chip, one press away (82E).
    expect.soft(readCostFacts(screen, 'parts-facts').chip).toContain(t('usage.board.page.factEstimated'));
    const rows = screen.findByType(RankedRows).props.rows as readonly { id: string; value: number; annotation?: string }[];
    expect.soft(Object.fromEntries(rows.map(row => [row.id, [row.value, row.annotation?.includes(localQualifier) ?? false]])))
      .toEqual({ 'parts-model': [10, false], 'second-model': [10, false] });
    expect(screen.getTextContent()).not.toContain(sharedQualifier);
    expect(screen.getTextContent()).not.toContain(localQualifier);
  });
  it('ranks a model nobody reported last, in neutral ink, so a named model leads (USAGE-DESIGN-PASS-57 #11)', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, metric: 'tokens', breakdown: ['model'] });
    const cost = props.slice.accounting!.totals.cost;
    const at = (total: number) => ({ ...props.slice.accounting!.totals.tokens, input: total, total });
    const slice = { ...props.slice, accounting: { ...props.slice.accounting!, breakdowns: { model: [
      { key: 'unknown', eventCount: 2, tokens: at(232), cost },
      { key: 'claude-opus-4-1', eventCount: 1, tokens: at(200), cost },
    ] } } };
    const screen = await renderScreen(<UsageBreakdownsWidget {...props} query={query} slice={slice} id="usage_breakdowns" testID="models" />);
    const rows = screen.findByType(RankedRows).props.rows as readonly { id: string; color: string }[];
    expect(rows.map(row => row.id)).toEqual(['claude-opus-4-1', 'unknown']);
    // The named leader takes the accent; the unreported row keeps the ordinary ink.
    expect(rows[1]!.color).not.toBe(rows[0]!.color);
  });
  it('omits unmeasured model rows while retaining measured zero and known model amounts', async () => {
    const base = mountedCosts();
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens', breakdown: ['model'] });
    const cost = base.slice.accounting!.totals.cost;
    const unknownTokens = { input: null, output: null, reasoning: null, cacheRead: null, cacheWrite: null, total: null };
    const entries = [
      { key: 'unknown', eventCount: 1, tokens: unknownTokens, cost },
      { key: 'measured-zero', eventCount: 1, tokens: { ...tokens, input: 0, total: 0 }, cost },
      { key: 'measured-model', eventCount: 1, tokens, cost },
    ];
    const slice = { ...base.slice, accounting: { ...base.slice.accounting!, breakdowns: { model: entries } } };
    const screen = await renderScreen(<UsageBreakdownsWidget {...base} query={query} slice={slice}
      id="usage_breakdowns" testID="model-measurements" />);
    const rows = screen.findByType(RankedRows).props.rows;
    expect(rows.map((row: { id: string; value: number | null }) => ({ id: row.id, value: row.value }))).toEqual([
      { id: 'measured-model', value: 10 }, { id: 'measured-zero', value: 0 },
    ]);
    const measuredUnknown = { ...slice, accounting: { ...slice.accounting, breakdowns: { model: [
      { ...entries[0]!, tokens: { ...tokens, input: 0, total: 0 } }, entries[2]!,
    ] } } };
    await screen.update(<UsageBreakdownsWidget {...base} query={query} slice={measuredUnknown}
      id="usage_breakdowns" testID="model-measurements" />);
    expect(screen.findByType(RankedRows).props.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'unknown', value: 0 }), expect.objectContaining({ id: 'measured-model', value: 10 }),
    ]));
  });

  it('ranks an agent with unmeasured usage under a quiet dash, its reason on its own line, never a bold word', async () => {
    const base = mountedCosts();
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens', breakdown: ['agent'] });
    const accounting = base.slice.accounting!;
    const unmeasured = { input: null, output: null, reasoning: null, cacheRead: null, cacheWrite: null, total: null };
    const slice = { ...base.slice, accounting: { ...accounting, breakdowns: { agent: [
      ...accounting.breakdowns!.agent!, { key: 'codex', eventCount: 1, tokens: unmeasured, cost: accounting.totals.cost },
    ] } } };
    const screen = await renderScreen(<UsageBreakdownsWidget {...base} query={query} slice={slice}
      id="usage_breakdowns" testID="unmeasured-agents" />);
    expect(screen.getTextContent()).not.toContain(t('usage.board.plans.cellUnknown'));
    expect(screen.getTextContent()).toContain('—');
  });

  it('says a chosen ranking with nothing recorded is waiting for usage, never asks to choose a breakdown (C5)', async () => {
    const base = mountedCosts();
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens', breakdown: ['model'] });
    const accounting = base.slice.accounting!;
    const slice = { ...base.slice, accounting: { ...accounting, totals: { ...accounting.totals, eventCount: 0 }, breakdowns: { model: [] } } };
    const screen = await renderScreen(<UsageBreakdownsWidget {...base} query={query} slice={slice}
      id="usage_breakdowns" testID="first-models" />);
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.breakdownEmptyReason'));
    expect(screen.findHostByTestId('first-models.empty')).not.toBeNull();
    // The daily bars say the same once, instead of a plot of unrecorded days on a 0-to-0 axis.
    const daily = await renderScreen(<UsageDailyWidget {...base} query={query} slice={slice}
      id="usage_daily" testID="first-daily" />);
    expect(daily.findHostByTestId('first-daily.drawn')).toBeNull();
    expect(daily.findHostByTestId('first-daily.empty')).not.toBeNull();
    // And the flow says no usage, not that it needs more history.
    const flow = await renderScreen(<UsageFlowWidget {...base} query={query} slice={slice}
      id="usage_flow" testID="first-flow" />);
    expect(flow.getTextContent()).toContain(t('usage.board.page.noUsageTitle'));
    expect(flow.getTextContent()).toContain(t('usage.board.page.noUsageReason'));
    expect(flow.getTextContent()).not.toContain(t('usage.board.page.flowEmptyTitle'));
  });
  it('opens the price editor from the summary line without enumerating the mapping catalog', async () => {
    const { bundledUsageModelPriceCatalog } = await import('@happier-dev/protocol/usage/usageModelPriceCatalog');
    const base = mountedCosts(true);
    let catalogEnumerations = 0;
    const priceCatalog = { ...bundledUsageModelPriceCatalog, models: new Proxy(bundledUsageModelPriceCatalog.models, {
      ownKeys(models) { catalogEnumerations++; return Reflect.ownKeys(models); },
    }) };
    const screen = await renderScreen(<UsageUnpricedWidget {...base}
      slice={{ ...base.slice, accounting: { ...base.slice.accounting!, priceCatalog } }}
      id="usage_unpriced" testID="catalog-count" />);
    expect(screen.findByTestId('catalog-count.prices.open')).not.toBeNull();
    expect(catalogEnumerations).toBe(0);
  });

  it('tells a new Account that models appear after recorded usage instead of an empty price sheet (C6)', async () => {
    const base = mountedCosts();
    const slice = { ...base.slice, accounting: { ...base.slice.accounting!, contributions: [], breakdowns: {} } };
    const screen = await renderScreen(<UsageModelPricesEditor slice={slice} serverId="home" testID="prices" />);
    expect(screen.findHostByTestId('prices.empty')).not.toBeNull();
    const priced = await renderScreen(<UsageModelPricesEditor slice={base.slice} serverId="home" testID="priced" />);
    expect(priced.findHostByTestId('priced.empty')).toBeNull();
  });
  it('keeps unknown token figures as dashes in the period summary and unpriced fact widgets', async () => {
    const base = mountedCosts(true);
    const unknownTokens = { input: null, output: null, reasoning: null, cacheRead: null, cacheWrite: null, total: null };
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens' });
    const slice = { ...base.slice, accounting: { ...base.slice.accounting!,
      totals: { ...base.slice.accounting!.totals, tokens: unknownTokens } }, costFactTotals: [
        { kind: 'unpriced' as const, eventCount: 1, currency: 'USD', amountUsd: null, tokens: unknownTokens, complete: false,
          sources: ['runtime'], asOfMs: 1 },
      ] };
    const props = { ...base, query, slice, model: { ...base.model, slice } };
    const screen = await renderScreen(<>
      <UsagePeriodSummaryWidget {...props} id="usage_period_summary" testID="unknown-summary" />
      <UsageUnpricedWidget {...props} id="usage_unpriced" testID="unknown-unpriced" />
      <UsageCostFactsWidget {...props} id="usage_cost_facts" testID="unknown-facts" />
    </>);
    expect(screen.findAllByType(HappierDataMetric).find(node => node.props.label === t('usage.tokens'))?.props.value).toBe('—');
    expect(screen.findHostByTestId('unknown-summary.hero')?.props.accessibilityLabel).toContain(`${t('usage.tokens')}: —`);
    expect(screen.findAllByType(HappierDataMetric).find(node => node.props.testID === 'unknown-summary.hero')?.props.caption).toBe(t('common.unavailable'));
    expect(screen.findAllByType(HappierDataMetric).find(node => node.props.testID === 'unknown-unpriced.tokens')?.props.value).toBe('—');
    // Unknown is never 0: the unpriced fact, read in the lead's basis chip, says its tokens are unknown.
    const unknownFacts = readCostFacts(screen, 'unknown-facts');
    expect(unknownFacts.atRest).toHaveLength(0);
    expect(unknownFacts.chip).toContain(`${t('usage.board.page.factUnpriced')} · —`);
    const measured = mountedCosts(false, 0);
    await screen.update(<UsagePeriodSummaryWidget {...measured} query={query}
      id="usage_period_summary" testID="unknown-summary" />);
    expect(screen.findAllByType(HappierDataMetric).find(node => node.props.testID === 'unknown-summary.hero')?.props.value).toBe(0);
    expect(screen.findHostByTestId('unknown-summary.hero')?.props.accessibilityLabel).toContain(`${t('usage.tokens')}: 0`);
  });

  it('distinguishes an empty accounting rollup with unknown coverage from a measured zero', async () => {
    const base = mountedCosts(false, 0);
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens', session: 's' });
    const measured = base.slice.accounting!;
    const coverage = { status: 'unknown' as const, reasons: [], missingDimensions: [],
      range: { startMs: 0, endMs: day, complete: false }, ranked: [], sources: [] };
    const accounting = { v: 1 as const, coverage, totals: { ...measured.totals, eventCount: 0 } };
    const summary = (accounting: typeof measured) => <UsagePeriodSummaryWidget {...base} query={query}
      slice={{ ...base.slice, accounting }} id="usage_period_summary" testID="empty-session-summary" />;
    const screen = await renderScreen(summary(accounting));
    const hero = () => screen.findAllByType(HappierDataMetric).find(node => node.props.testID === 'empty-session-summary.hero');
    // A period nothing witnessed has no figure to lead with: no headline slot is kept for it (never "0 tokens", never a
    // headline-size dash), only the one line that says why (C93-3).
    expect(hero()).toBeUndefined();
    expect(screen.findAllByType(HappierDataMetric)).toHaveLength(0);
    expect(screen.findHostByTestId('empty-session-summary.coverage')).not.toBeNull();
    await screen.update(summary({ ...measured, coverage }));
    expect(hero()!.props).toMatchObject({ value: 0, unit: t('usage.board.page.tokensUnit') });
  });

  it('leads the period summary with the measured token parts when no agent reported a total (USAGE-ACCEPT #13)', async () => {
    const base = mountedCosts();
    const partTokens = { input: 6900, output: 16, reasoning: null, cacheRead: 0, cacheWrite: 0, total: null };
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens' });
    const slice = { ...base.slice, accounting: { ...base.slice.accounting!,
      totals: { ...base.slice.accounting!.totals, tokens: partTokens } } };
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...base} query={query} slice={slice}
      id="usage_period_summary" testID="parts-summary" />);
    const hero = screen.findAllByType(HappierDataMetric).find(node => node.props.testID === 'parts-summary.hero')!;
    expect(hero.props.value).toBe(6916);
    expect(hero.props.caption).toBeUndefined();
    expect(screen.getTextContent()).not.toContain(t('common.unavailable'));
  });

  it('adds only a known, contributing outside token share beside the Happier session count', async () => {
    const base = mountedCosts();
    const query = normalizeUsageQuery({ ...base.query, metric: 'tokens' });
    const source = base.slice.accounting!;
    const contributions = source.contributions!.map((row, index): UsageAnalyticsContribution => index === 0 ? row : {
      ...row, sessionId: null, source: 'native', sourceContext: { path: 'native', execution: 'outside' },
    });
    const compact = projectUsageAnalyticsSummary({ ...source, contributions, messageStats: { sessionCount: 1, messageCount: 1 } },
      UsageAnalyticsQueryRequestSchema.parse({ dateRange: { startMs: 0, endMs: day }, costMode: 'auto' }));
    const summary = compact.summary!;
    const draw = (outsideTokens: number, share: number | null) => {
      const accounting = { ...compact, summary: { ...summary, execution: {
        ...summary.execution, groups: summary.execution.groups.map(group => group.execution === 'outside'
          ? { ...group, tokens: outsideTokens, share } : group),
      } } };
      const slice = { ...base.slice, accounting };
      return <UsagePeriodSummaryWidget {...base} query={query} slice={slice}
        id="usage_period_summary" testID="outside-summary" />;
    };
    const screen = await renderScreen(draw(10, 0.62));
    expect(screen.getTextContent()).toContain('1 Happier session · 62% outside Happier');
    await screen.update(draw(10, 0.9997));
    expect(screen.getTextContent()).toContain('1 Happier session · >99% outside Happier');
    for (const [outsideTokens, share] of [[10, null], [0, 0]] as const) {
      await screen.update(draw(outsideTokens, share));
      expect(screen.getTextContent()).toContain('1 Happier session');
      expect(screen.getTextContent()).not.toContain('outside Happier');
    }
  });

  it('qualifies the token total next to a cost hero when the period has incomplete history', async () => {
    const props = mountedCosts();
    const accounting = { ...props.slice.accounting!, coverage: {
      status: 'partial' as const, reasons: ['incomplete_history' as const], missingDimensions: [],
      range: { startMs: 0, endMs: day, complete: false }, ranked: [], sources: [],
    } };
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} slice={{ ...props.slice, accounting }}
      id="usage_period_summary" testID="bounded-period" />);
    const metric = screen.findAllByType(HappierDataMetric).find(node => node.props.label === t('usage.tokens'));
    expect(metric?.props).toMatchObject({ qualifier: t('usage.board.page.atLeast') });
  });

  it.each([
    { name: 'usage is left out', reasons: ['incomplete_history' as const], atLeast: true, partial: false },
    { name: 'it may be off either way', reasons: ['incomplete_history' as const, 'ambiguous_overlap' as const], atLeast: false, partial: true },
    { name: 'only prices are missing', reasons: ['unpriced_tokens' as const], atLeast: false, partial: false },
    { name: 'only prices are missing and the shown cost lacks a part', reasons: ['unpriced_tokens' as const], atLeast: false, partial: false, unpriced: true },
  ])('says beside the period total what the header says of it when $name', async ({ reasons, atLeast, partial, unpriced = false }) => {
    const props = mountedCosts(unpriced);
    const query = normalizeUsageQuery({ ...props.query, metric: 'tokens' });
    const accounting = { ...props.slice.accounting!, coverage: { status: 'partial' as const, reasons, missingDimensions: [],
      range: { startMs: 0, endMs: day, complete: !atLeast && !partial }, ranked: [], sources: [] } };
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query} slice={{ ...props.slice, accounting }}
      id="usage_period_summary" testID="total" />);
    const total = screen.findAllByType(HappierDataMetric).find(node => node.props.testID === 'total.hero');
    expect(total?.props.qualifier).toBe(atLeast ? t('usage.board.page.atLeast') : undefined);
    expect((total?.props.caption ?? '').includes(usagePartialHistoryLabel())).toBe(partial);
    const header = usageAdmittedAccountingCoverage({ ...props.slice, accounting })?.long ?? '';
    expect(header.includes(t('usage.board.page.coveragePartial', { sources: usageSourceTitle('accounting') }))).toBe(atLeast || partial);
    // A missing price is a gap only while the cost shown lacks an amount.
    if (!atLeast && !partial) expect(header).toBe(unpriced ? t('usage.board.page.coverageReason_unpriced_tokens') : '');
  });

  it('puts a known lower bound on the Costs total while keeping the Agent rows unqualified', async () => {
    const props = mountedCosts(true);
    const accounting = { ...props.slice.accounting!, coverage: {
      status: 'partial' as const, reasons: ['incomplete_history' as const, 'unpriced_tokens' as const], missingDimensions: [],
      range: { startMs: 0, endMs: day, complete: false }, ranked: [], sources: [],
    } };
    const slice = { ...props.slice, accounting };
    const screen = await renderScreen(<>
      <UsageCostFactsWidget {...props} slice={slice} id="usage_cost_facts" testID="bounded-costs" />
      <UsageBreakdownsWidget {...props} slice={slice} id="usage_breakdowns" testID="bounded-agents" />
    </>);
    const total = screen.findAllByType(HappierDataMetric).find(node => node.props.testID === 'bounded-costs.total');
    const atLeast = t('usage.board.page.atLeast');
    expect.soft(total?.props.qualifier).toBe(atLeast);
    expect.soft(total?.props.caption ?? '').toContain(`${atLeast} 20`);
    expect(screen.findByType(RankedRows).props.rows[0].annotation).not.toContain(atLeast);
  });

  it('leads Cost facts with the one page cost the summary shows, the separate facts beside it (USAGE-ACCEPT #3, 80B M5)', async () => {
    const props = mountedCosts();
    const screen = await renderScreen(<>
      <UsagePeriodSummaryWidget {...props} id="usage_period_summary" testID="summary" />
      <UsageCostFactsWidget {...props} id="usage_cost_facts" testID="facts" />
    </>);
    const metrics = screen.findAllByType(HappierDataMetric);
    const summary = metrics.find(metric => metric.props.testID === 'summary.hero')!;
    const total = metrics.find(metric => metric.props.testID === 'facts.total')!;
    expect(total.props.value).toBe(summary.props.value);
    // The lead says the page cost's basis, then the token basis of the fact it is (Usage ruling 11-26 on D2).
    expect(String(total.props.caption).startsWith(String(summary.props.caption))).toBe(true);
    // That fact is not said again; the other facts are supporting detail in the lead's basis chip, each with its value
    // and token basis, never figures in a row at rest (82E).
    const facts = readCostFacts(screen, 'facts');
    expect(facts.atRest).toHaveLength(0);
    expect(facts.chip).toContain(`${t('usage.board.page.factInvoice')} · USD 0.2`);
  });

  it('reveals the selected tariff token basis when the page already names the money basis', async () => {
    const base = mountedCosts();
    const query = normalizeUsageQuery({ ...base.query, costBasis: 'api_equivalent' });
    const amountUsd = 0.00007;
    const fact = { kind: 'api_equivalent', currency: 'USD', amountUsd, eventCount: 1, asOfMs: 1, complete: true };
    const accounting = UsageAnalyticsQueryResponseSchema.parse({
      v: 1,
      totals: { tokens, eventCount: 2, cost: { reportedUsd: amountUsd, estimatedUsd: null, currency: 'USD',
        costSource: 'provider_reported_api_equivalent', apiEquivalentUsd: amountUsd, pricingSource: 'catalog' } },
      costFacts: [
        { ...fact, source: 'provider_reported_api_equivalent', tokens: { ...tokens, input: 7, total: 7 } },
        { ...fact, source: 'catalog', tokens: { ...tokens, input: 18, total: 18 } },
      ],
    });
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [{ query, status: 'available', value: accounting }] },
      bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsageChartInteractions>
      <UsagePageCaptionHost period={query.period} metric="cost" basisSaid costBasisKind="api_equivalent">
        <UsageCostFactsWidget {...base} query={query} slice={slice} id="usage_cost_facts" testID="facts" />
      </UsagePageCaptionHost>
    </UsageChartInteractions>);
    const tooltips = screen.findAllByType(ChartTooltip);
    const vendor = tooltips.find(tooltip => tooltip.props.triggerTestID === 'facts.fact.provider_reported_api_equivalent.detail');
    const lead = tooltips.find(tooltip => tooltip.props.triggerTestID === 'facts.total-datum');
    expect(vendor?.props.subtitle).toContain(t('usage.board.page.factCostTokens', { tokens: '7' }));
    expect(lead?.props.subtitle).toContain(t('usage.board.page.factApiTokens', { tokens: '18' }));
    expect(lead?.props.value).toContain('0.00007');
    expect(screen.findAllByType(HappierProvenanceChip).some(chip => chip.props.testID === 'facts.total.basis')).toBe(false);
  });

  it.each([
    // Only usage left out: the total can only be low, so it says "at least" (design clarity 1203 §3.3).
    { name: 'missing history', reasons: ['incomplete_history' as const], rangeComplete: false, atLeast: true, partial: false, tokenFloor: true },
    // The Agent reported all of the money, so a model without a list price takes nothing from it.
    { name: 'tokens without a price', reasons: ['unpriced_tokens' as const], rangeComplete: true, atLeast: false, partial: false },
    // Records that may overlap or a counter that reset can be off either way: no bound, no exact claim.
    { name: 'an ambiguous overlap', reasons: ['incomplete_history' as const, 'ambiguous_overlap' as const], rangeComplete: false, atLeast: false, partial: true },
    { name: 'complete coverage', reasons: [], rangeComplete: true, atLeast: false, partial: false },
  ])('qualifies the Cost facts lead from its coverage and says its basis with one chip: $name', async ({ reasons, rangeComplete, atLeast, partial, tokenFloor }) => {
    const props = mountedCosts();
    const accounting = { ...props.slice.accounting!, coverage: { status: reasons.length || !rangeComplete ? 'partial' as const : 'complete' as const,
      reasons, missingDimensions: [], range: { startMs: 0, endMs: day, complete: rangeComplete }, ranked: [], sources: [] } };
    const screen = await renderScreen(<UsageCostFactsWidget {...props} slice={{ ...props.slice, accounting }} id="usage_cost_facts" testID="facts" />);
    const total = screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'facts.total')!;
    expect(total.props.qualifier).toBe(atLeast ? t('usage.board.page.atLeast') : undefined);
    // "Partial history" is the chip's to say, in its disclosure, never a second line beside the chip (82F).
    expect(total.props.caption).toBe(tokenFloor
      ? t('usage.board.recap.tokensValue', { value: `${t('usage.board.page.atLeast')} 20` }) : undefined);
    expect(readCostFacts(screen, 'facts').chip.includes(usagePartialHistoryLabel())).toBe(partial);
    // Alone at rest the lead is what the card's title names: no "Cost" label above it.
    expect(total.props.showLabel).toBe(false);
    // The basis is a chip by the figure, never the "not your bill" caption.
    const chips = screen.findAllByType(HappierProvenanceChip).filter(chip => chip.props.testID === 'facts.total.basis');
    expect(chips).toHaveLength(1);
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.kindReported'));
  });

  it('says a card\'s money basis on the page only where its view has no basis chip', async () => {
    const props = mountedCosts(true);
    const read = async (basisSaid: boolean | null) => {
      const caption = lentCaption();
      const card = <WidgetFrameBodyCaptionContext.Provider value={caption.lend}>
        <UsageBreakdownsWidget {...props} id="usage_breakdowns" testID="agents" />
      </WidgetFrameBodyCaptionContext.Provider>;
      await renderScreen(basisSaid === null ? card
        : <UsagePageCaptionHost period={props.query.period} metric="cost" basisSaid={basisSaid}>{card}</UsagePageCaptionHost>);
      return caption.read() ?? '';
    };
    expect(await read(null)).toContain(t('usage.board.page.kindReported'));
    expect(await read(false)).toContain(t('usage.board.page.kindReported'));
    expect(await read(true)).not.toContain(t('usage.board.page.kindReported'));
  });

  it.each([
    // The same admitted money: the lead says it once.
    { name: 'the same amount', amount: 3, absorbed: true },
    // Distinct admitted amounts stay their own facts, however alike they print (J-B76): no tolerance.
    { name: 'a different amount by a billionth', amount: 3.000000001, absorbed: false },
    { name: 'a different amount that prints alike', amount: 3.0000004, absorbed: false },
  ])('takes into the lead only the fact that is its exact money: $name', async ({ amount, absorbed }) => {
    const props = mountedCosts();
    const facts = (props.slice.costFactTotals ?? []).map(fact => fact.kind === 'reported' ? { ...fact, amountUsd: amount } : fact);
    const screen = await renderScreen(<UsageCostFactsWidget {...props} slice={{ ...props.slice, costFactTotals: facts }}
      id="usage_cost_facts" testID="facts" />);
    const metrics = screen.findAllByType(HappierDataMetric);
    expect(metrics.find(metric => metric.props.testID === 'facts.total')?.props.value).toBe(3);
    // A distinct amount stays its own fact, read in the chip; the absorbed one is said only by the lead.
    const read = readCostFacts(screen, 'facts');
    expect(read.atRest).toHaveLength(0);
    expect(read.chip.split(' · ').filter(part => part.startsWith('USD 3')).length).toBe(absorbed ? 0 : 1);
  });

  it('holds the lead on the first read, lands a sole absorbed fact as the lead alone, and keeps it through a refresh', async () => {
    const props = mountedCosts();
    const soleFacts = (props.slice.costFactTotals ?? []).filter(fact => fact.kind === 'reported');
    expect(soleFacts).toHaveLength(1);
    const sole = { ...props.slice, costFactTotals: soleFacts };
    const authority = { serverId: 'home', accountId: 'usage-account' };
    const body = (slice: typeof sole | null, pending: boolean) => <UsageWidgetBody id="usage_cost_facts" input={{}}
      serverId="home" testID="mounted" facts={{ authority, query: props.query, slice, pending, error: null, refresh: async () => {} }} />;
    const screen = await renderScreen(body(null, true));
    const metrics = () => screen.findAllByType(HappierDataMetric);
    const pendingMetrics = () => metrics().filter(metric => metric.props.pending === true);
    const factCells = () => metrics().filter(metric => String(metric.props.testID).startsWith('mounted.fact.'));
    const lead = () => metrics().find(metric => metric.props.testID === 'mounted.total');
    const figure = (metric: ReturnType<typeof lead>) => ({
      size: metric?.props.size, showLabel: metric?.props.showLabel === true,
    });
    const readInlineBasis = () => {
      const chips = screen.findAllByType(HappierProvenanceChip)
        .filter(chip => chip.props.testID === 'mounted.total.basis');
      expect(chips).toHaveLength(1);
      const prices = screen.findHostByTestId('mounted.prices');
      expect(prices?.findAllByType(HappierProvenanceChip).map(chip => chip.props.testID))
        .toContain('mounted.total.basis');
      expect(screen.findByTestId('mounted.prices.open')).toBeTruthy();
    };
    // The first read holds the lead's figure and room for the basis below it.
    const held = pendingMetrics().map(figure);
    expect(pendingMetrics()[0]?.props.basis).toBeTruthy();
    expect(lead()).toBeUndefined();
    await screen.update(body(sole, false));
    expect(pendingMetrics()).toHaveLength(0);
    expect(factCells()).toHaveLength(0);
    expect(lead()?.props.value).toBe(3);
    expect(held).toEqual([figure(lead())]);
    readInlineBasis();
    // The lead's basis chip carries the absorbed fact's token basis beside the page cost's basis.
    const chipDetail = () => screen.findAllByType(ChartDatum).find(row => row.props.testID === 'mounted.total.basis.detail')?.props.datum.subtitle;
    const settledCaption = chipDetail();
    const basis = t('usage.board.page.factCostTokens', { tokens: formatTokenCount(soleFacts[0]!.tokens.total) });
    expect(settledCaption).toContain(basis);
    // The same-scope refresh keeps the settled lead and its basis.
    await screen.update(body(sole, true));
    expect(pendingMetrics()).toHaveLength(0);
    expect(factCells()).toHaveLength(0);
    expect(lead()?.props.value).toBe(3);
    readInlineBasis();
    expect(chipDetail()).toBe(settledCaption);
  });


  it('carries incomplete accounting and its admitted cause into the Agent river share, including during refresh', async () => {
    const base = mountedCosts(false, 12);
    const startMs = Date.UTC(2026, 9, 26);
    const endMs = startMs + 14 * day;
    const query = normalizeUsageQuery({
      ...base.query, period: { startMs, endMs }, metric: 'tokens', includeActivity: true, includeSessionEvidence: false,
    });
    const accounting = base.slice.accounting!;
    const [row] = accounting.contributions!;
    const partial = {
      ...accounting,
      coverage: {
        status: 'partial' as const, range: { startMs, endMs, complete: false }, reasons: ['incomplete_history' as const],
        sources: [{ source: 'runtime', path: 'runtime' as const, status: 'available' as const, eventCount: 1, historyComplete: true }],
        missingDimensions: [], ranked: [],
      },
      totals: { ...accounting.totals, eventCount: 1, tokens: row!.tokens, cost: row!.cost },
      contributions: [{ ...row!, modelId: 'claude-haiku-4-5', observedAtMs: startMs + 1 }],
    };
    const body = (status: 'partial' | 'pending') => {
      const slice = resolveUsagePageAggregation({ queries: [query],
        accounting: [{ query, status, value: partial }],
        howYouWork: [{ query, asOfMs: endMs, detail: { status: 'available', facts: [] } }],
      }, bundledUsageModelPriceCatalog).results[0]!;
      return <UsageFlowWidget {...base} query={query} slice={slice} presentation={{ style: 'agentRiver' }}
        id="usage_flow" testID="river" />;
    };
    const screen = await renderScreen(body('partial'));
    const chart = () => screen.findByType(UsageAgentRiver);
    expect(chart().props.model.weeks[0]?.shares).toEqual([{ agentId: 'claude', share: 1 }]);
    const coverage = {
      short: t('usage.board.charts.coveragePartialShort'),
      long: t('usage.board.page.coveragePartial', { sources: usageSourceTitle('accounting') }),
    };
    expect(chart().props.model.coverage).toEqual(coverage);
    await screen.update(body('pending'));
    expect(chart().props.model.weeks[0]?.shares).toEqual([{ agentId: 'claude', share: 1 }]);
    expect(chart().props.model.coverage).toEqual(coverage);
  });

  it('keeps the displayed River shares and exact values while an accounting refresh is pending or failed', async () => {
    const base = mountedCosts(false, 12);
    const startMs = Date.UTC(2026, 9, 26);
    const endMs = startMs + 14 * day;
    const query = normalizeUsageQuery({
      ...base.query, period: { startMs, endMs }, metric: 'tokens', includeActivity: true, includeSessionEvidence: false,
    });
    const accounting = {
      ...base.slice.accounting!,
      coverage: {
        status: 'complete' as const, range: { startMs, endMs, complete: true }, reasons: [],
        sources: [{ source: 'runtime', path: 'runtime' as const, status: 'available' as const, eventCount: 2, historyComplete: true }],
        missingDimensions: [], ranked: [],
      },
      contributions: base.slice.accounting!.contributions!.map((row, index) => ({
        ...row, agentId: index === 0 ? 'claude' : 'codex', modelId: index === 0 ? 'claude-haiku-4-5' : 'gpt-5',
        observedAtMs: startMs + index * 7 * day + 1,
      })),
    };
    const body = (snapshot: Parameters<typeof resolveUsagePageAggregation>[0]['accounting']) => {
      const slice = resolveUsagePageAggregation({
        queries: [query], accounting: snapshot,
        howYouWork: [{ query, asOfMs: endMs, detail: { status: 'available', facts: [] } }],
      }, bundledUsageModelPriceCatalog).results[0]!;
      return <UsageFlowWidget {...base} query={query} slice={slice} presentation={{ style: 'agentRiver' }}
        id="usage_flow" testID="river" />;
    };
    const screen = await renderScreen(body([{ query, status: 'available', value: accounting }]));
    const chart = () => screen.findByType(UsageAgentRiver);
    await act(async () => {
      chart().findAll(node => node.props.testID === 'river.riverChart' && typeof node.props.onLayout === 'function')[0]!
        .props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 800, height: 190 } } });
    });
    await screen.pressByTestIdAsync('river.riverChart-values-toggle');
    const marks = () => [...new Set(chart().findAll(node => node.props.fillOpacity === 0.9 && typeof node.props.d === 'string')
      .map(node => node.props.d))];
    const exactValues = () => screen.findByType(HappierDataTable).props.rows;
    const drawn = marks();
    const measured = exactValues();
    expect(drawn).toHaveLength(2);
    expect(measured).toHaveLength(2);
    for (const row of measured) expect(row.slice(-2).sort()).toEqual(['0%', '100%']);
    expect(chart().props.model.coverage).toBeUndefined();

    const updates = [
      { status: 'pending', notice: t('usage.board.page.coveragePending', { sources: usageSourceTitle('accounting') }) },
      { status: 'error', errorCode: 'usage_query_failed', notice: t('usage.board.page.coverageFailed', { sources: usageSourceTitle('accounting') }) },
    ] as const;
    for (const { notice, ...snapshot } of updates) {
      await screen.update(body([{ query, ...snapshot, value: accounting }]));
      expect.soft(marks()).toEqual(drawn);
      expect.soft(exactValues()).toEqual(measured);
      expect.soft(chart().props.model.coverage).toBeUndefined();
      expect.soft(screen.getTextContent()).toContain(notice);
    }
  });

  it('draws no empty river plot when weeks were read but no agent recorded a share (C7)', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, metric: 'tokens', includeActivity: true });
    const slice = resolveUsagePageAggregation({ queries: [query],
      accounting: [{ query, status: 'available', value: props.slice.accounting! }],
      howYouWork: [{ query, asOfMs: day, detail: { status: 'available', facts: [] } }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    const calendar = slice.howYouWork!.agentCalendar!;
    const week = (startMs: number) => ({ startMs, endMs: startMs + 7 * day, date: '', weekday: 1, hour: null,
      totals: { ...calendar.periodSummary.totals, tokens: null, eventCount: 0 }, agents: [], leaders: calendar.periodSummary.leaders });
    const empty = { ...slice, howYouWork: { ...slice.howYouWork!, agentCalendar: { ...calendar,
      weeks: [week(0), week(7 * day)], weeklyAgentMix: [] } } };
    const screen = await renderScreen(<UsageFlowWidget {...props} query={query} slice={empty} presentation={{ style: 'agentRiver' }}
      id="usage_flow" testID="river" />);
    expect(screen.findHostByTestId('river.river')).toBeNull();
    expect(screen.findHostByTestId('river.needsData')).not.toBeNull();
  });
  it('shares the accounting cohort with Constellation and keeps unattributed contributions', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, includeActivity: true });
    const accounting = props.slice.accounting!;
    const slice = resolveUsagePageAggregation({ queries: [query],
      accounting: [{ query, status: 'available', value: { ...accounting,
        contributions: accounting.contributions!.map((row, index) => ({ ...row, agentId: index === 0 ? 'legacy' : null })) } }],
      howYouWork: [{ query, asOfMs: day, detail: { status: 'available', facts: [{ kind: 'busy', workId: 'private-work',
        evidenceId: 'private-turn', agentId: 'activity-only', machineId: null, startMs: 10, endMs: 1000 }] } }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    // Without a link the body is one quiet line (USAGE-ACCEPT-1118 #8); one witnessed link draws the whole cohort.
    const unlinked = await renderScreen(<UsageConstellationBody {...props} query={query} slice={slice} id="usage_constellation" testID="constellation" />);
    expect(unlinked.findAllByType(UsageConstellation)).toHaveLength(0);
    expect(unlinked.findByTestId('constellation.empty')).not.toBeNull();
    await unlinked.unmount();
    const linked = { ...slice, howYouWork: { ...slice.howYouWork!, collaboration: { coverage: 'partial' as const, unknownTimestampCount: 0, unknownSourceAgentCount: 0,
      unknownTargetAgentCount: 0, edges: [{ sourceAgentId: 'legacy', targetAgentId: 'legacy', relation: 'run' as const, count: 1 }] } } };
    const screen = await renderScreen(<UsageConstellationBody {...props} query={query} slice={linked} id="usage_constellation" testID="constellation" />);
    const chart = screen.findByType(UsageConstellation);
    expect(chart.props.model.nodes.map((node: { agentId: string | null }) => node.agentId).sort()).toEqual(['legacy', null]);
    await act(async () => {
      chart.findAll(node => node.props.testID === 'constellation.constellationChart' && typeof node.props.onLayout === 'function')[0]!
        .props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 800, height: 330 } } });
    });
    expect(screen.findByTestId('constellation.constellationChart.node.legacy')).not.toBeNull();
    expect(screen.findByTestId('constellation.constellationChart.node.null')).not.toBeNull();
    expect(screen.getTextContent()).toContain(usageAgentTitle(''));
    expect(screen.getTextContent()).not.toContain(t('usage.board.charts.unknownAgent'));
  });
  it('retains measured Agent money beside unpriced observations', async () => {
    const props = mountedCosts(true);
    const caption = lentCaption();
    const screen = await renderScreen(<WidgetFrameBodyCaptionContext.Provider value={caption.lend}>
      <UsageBreakdownsWidget {...props} id="usage_breakdowns" testID="agents" />
    </WidgetFrameBodyCaptionContext.Provider>);
    const row = screen.findByType(RankedRows).props.rows.find((row: { id: string }) => row.id === 'claude');
    expect(row.value).toBe(1);
    // The card's money basis is said once, beside its period; a row repeats it only where its own differs.
    expect(caption.read()).toContain(t('usage.board.page.kindReported'));
    expect(row.annotation ?? '').not.toContain(t('usage.board.page.kindReported'));
    expect(row.annotation ?? '').not.toContain(t('usage.board.page.costUnpricedCaption'));
  });
  it('names exact token breakdown amounts in tokens rather than the dimension being ranked', async () => {
    const props = mountedCosts(false, 2_093_005);
    const query = normalizeUsageQuery({ ...props.query, metric: 'tokens' });
    const screen = await renderScreen(<UsageBreakdownsWidget {...props} query={query} id="usage_breakdowns" testID="token-units" />);
    const datum = screen.findAllByType(ChartDatum).find(node => node.props.testID === 'token-units.agent-datum-0');
    expect(datum?.props.datum.value).toContain('4,186,010');
    expect(datum?.props.datum.value).toContain(t('usage.board.page.tokensUnit'));
  });
  it('keeps waffle marks for pointer inspection and exposes the mix once through Exact values', async () => {
    const props = mountedCosts();
    const tokenValues = { input: 94, output: 6, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 100 };
    const tokenCategories = resolveUsageTokenCategories(tokenValues, { inputIncludesCache: false });
    if (tokenCategories === null) throw new Error('Expected categorized tokens for an explicit accounting convention');
    const accounting = { ...props.slice.accounting!, totals: { ...props.slice.accounting!.totals, tokens: tokenValues }, tokenCategories };
    const screen = await renderScreen(<WidgetPresentationProvider value={{ size: 'small',
      footprint: { columns: 2, columnSpan: 1, rowSpan: 1, height: 'compact', width: 'half' }, geometry: { width: 320, height: 384 } }}>
      <UsageEfficiencyWidget {...props} slice={{ ...props.slice, accounting }} id="usage_efficiency" testID="waffle" />
    </WidgetPresentationProvider>);
    const marks = screen.findAllHostsByTestId('usage-efficiency-mix-trigger');
    expect(marks).toHaveLength(50);
    expect(marks.every(mark => mark.props.accessible === false && mark.props.focusable === false)).toBe(true);
    const toggle = screen.findHostByTestId('waffle.mix-values-toggle');
    expect(toggle?.props.accessibilityLabel).toContain(t('usage.board.charts.showValues'));
    await screen.pressByTestIdAsync('waffle.mix-values-toggle');
    expect(screen.findHostByTestId('waffle.mix-values-row-0')?.props.accessibilityLabel).toContain('94');
    expect(screen.findHostByTestId('waffle.mix-values-row-1')?.props.accessibilityLabel).toContain('6');
  });
  it('draws the mix as the desktop bar on a phone-width view, its legend one entry a row (82C Costs #3)', async () => {
    const props = mountedCosts();
    const tokenValues = { input: 9_917_453, output: 82_547, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 10_000_000 };
    const tokenCategories = resolveUsageTokenCategories(tokenValues, { inputIncludesCache: false });
    if (tokenCategories === null) throw new Error('Expected categorized tokens for an explicit accounting convention');
    const accounting = { ...props.slice.accounting!, totals: { ...props.slice.accounting!.totals, tokens: tokenValues }, tokenCategories };
    const screen = await renderScreen(<WidgetPresentationProvider value={{ size: 'large',
      footprint: { columns: 1, columnSpan: 1, rowSpan: 1, height: 'regular', width: 'full' }, geometry: { width: 340, height: 600 } }}>
      <UsageEfficiencyWidget {...props} slice={{ ...props.slice, accounting }} id="usage_efficiency" testID="phone" />
    </WidgetPresentationProvider>);
    const strip = screen.findByType(CompositionStrip);
    expect(strip.props.variant).toBe('strip');
    expect(strip.props.appearance).toMatchObject({ layout: 'key' });
    await screen.pressByTestIdAsync('phone.mix-values-toggle');
    expect(screen.findHostByTestId('phone.mix-values-row-0')?.props.accessibilityLabel).toContain('99.17%');
    expect(screen.findHostByTestId('phone.mix-values-row-1')?.props.accessibilityLabel).toContain('0.83%');
  });
  it('keeps exact cache-hit precision in percentage units rather than the fractional numeric model', async () => {
    const props = mountedCosts();
    const tokens = { input: 2, output: 0, reasoning: 0, cacheRead: 1, cacheWrite: 0, total: 3 };
    const tokenCategories = resolveUsageTokenCategories(tokens, { inputIncludesCache: false });
    if (tokenCategories === null) throw new Error('Expected categorized tokens for an explicit accounting convention');
    const accounting = { ...props.slice.accounting!, totals: { ...props.slice.accounting!.totals,
      tokens }, tokenCategories };
    const screen = await renderScreen(<UsageEfficiencyWidget {...props} slice={{ ...props.slice, accounting }} id="usage_efficiency" testID="efficiency" />);
    expect(screen.findAllByType(ChartDatum).find(node => node.props.testID === 'efficiency.cacheHit.detail')?.props.datum.value).toContain('33.33%');
  });
  it('formats explicit precision in the selected app language rather than the browser default locale', async () => {
    const previous = getPreferredLanguage();
    try {
      setPreferredLanguageFromSettings('fr');
      await preloadTranslations();
      const screen = await renderScreen(<UsageCostFactsWidget {...mountedCosts(false, 2093005)} id="usage_cost_facts" testID="facts" />);
      // The lead says the reported money (D2), so its exact token basis opens from the lead's basis chip.
      expect(screen.findAllByType(ChartDatum).find(row => row.props.testID === 'facts.total.basis.detail')?.props.datum.subtitle).toContain('4\u202f186\u202f010');
    } finally { setPreferredLanguageFromSettings(previous); await preloadTranslations(); }
  });
  it('reveals the exact token basis of a money fact whose inline token caption is abbreviated', async () => {
    const props = mountedCosts(false, 2093005);
    const screen = await renderScreen(<UsageCostFactsWidget {...props} id="usage_cost_facts" testID="facts" />);
    const reported = screen.findAllByType(ChartDatum).find(row => row.props.testID === 'facts.total.basis.detail');
    expect(reported?.props.datum.subtitle).toContain('4,186,010');
  });
  it('distinguishes an unread Footprint from an observed accounting result', async () => {
    const props = mountedCosts();
    const body = (snapshot: UsageAccountingSourceSnapshot) => {
      const slice = resolveUsagePageAggregation({ queries: [props.query], accounting: [snapshot] },
        bundledUsageModelPriceCatalog).results[0]!;
      return <UsageFootprintWidget {...props} slice={slice} id="usage_footprint" testID="footprint" />;
    };
    const screen = await renderScreen(body({ query: props.query, status: 'pending' }));
    expect.soft(screen.findByTestId('footprint.loading')).toBeTruthy();
    expect.soft(screen.findByTestId('footprint.empty')).toBeFalsy();

    await screen.update(body({ query: props.query, status: 'error', errorCode: 'usage_query_failed' }));
    expect.soft(screen.findByTestId('footprint.unavailable')).toBeTruthy();
    expect.soft(screen.getTextContent()).toContain(t('common.retry'));

    await screen.update(body({ query: props.query, status: 'available', value: props.slice.accounting! }));
    expect(screen.getTextContent()).toContain(formatTokenCount(20));
  });
  it('keeps the private footprint as an accounted-token proxy with no fabricated estimate', async () => {
    const props = mountedCosts(false, 2093005);
    const accounting = props.slice.accounting!;
    const slice = resolveUsagePageAggregation({ queries: [props.query],
      accounting: [{ query: props.query, status: 'available', value: { ...accounting, totals: {
        ...accounting.totals, tokens: { ...accounting.totals.tokens, total: null, measured: { total: 4186010, fromParts: true } },
      } } }],
      howYouWork: [{ query: props.query, asOfMs: day, detail: { status: 'available', facts: [] } }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsageFootprintWidget {...props} slice={slice} id="usage_footprint" testID="footprint" />);
    // A caption-size fact with its proxy note, never the widget's large figure (acceptance 11-22 #26).
    expect(screen.findAllByType(HappierDataMetric).find(row => row.props.testID === 'footprint.tokens')).toBeUndefined();
    expect(screen.getTextContent()).toContain(formatTokenCount(4186010));
    expect(screen.getTextContent()).toContain(t('usage.board.howYouWork.footprintProxyDetail'));
    const datum = screen.findAllByType(ChartDatum).find(row => row.props.testID === 'footprint.tokens.detail');
    expect(datum?.props.datum.value).toContain('4,186,010');
    expect(datum?.findAllByType(UsageCoverageLine)).toHaveLength(0);
  });
  it('does not reaggregate unchanged comparison contributions on a source-progress render', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, period: { startMs: day, endMs: 2 * day } });
    // The page reads the canonical preceding-range query (totals only, no charts or insights).
    const priorQuery = resolveUsageComparisonQuery(query)!;
    let reads = 0;
    // A model without a list price would leave the money "at least".
    const read = { ...props.slice.accounting!, coverage: periodCoverage(true),
      contributions: props.slice.accounting!.contributions!.map(row => ({ ...row, modelId: 'claude-haiku-4-5' })) };
    const previous = { ...read, contributions: read.contributions.map(row =>
      new Proxy(row, { get(target, key, receiver) {
        if (key === 'cost') reads++;
        return Reflect.get(target, key, receiver);
      } })) };
    const withComparison = resolveUsagePageAggregation({ queries: [query], accounting: [
      { query, status: 'available', value: read },
      { query: priorQuery, status: 'available', value: previous },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    expect(reads).toBeGreaterThan(0);
    expect(withComparison.comparison!.accounting).not.toHaveProperty('contributions');
    reads = 0;
    const bodies = (current: typeof withComparison, includeEfficiency = true) => <>
      <UsagePeriodSummaryWidget {...props} query={query} slice={current} id="usage_period_summary" testID="comparison-summary" />
      {includeEfficiency ? <UsageEfficiencyWidget {...props} query={query} slice={current} id="usage_efficiency" testID="comparison-efficiency" /> : null}
    </>;
    const screen = await renderScreen(bodies(withComparison, false));
    expect(reads).toBe(0);
    const metrics = () => screen.findAllByType(HappierDataMetric).filter(metric => metric.props.testID === 'comparison-summary.hero'
      || metric.props.testID === 'comparison-efficiency.perMtok');
    expect(metrics().map(metric => metric.props.comparison?.value)).toEqual(['▲ 0%']);
    reads = 0;
    await screen.update(bodies(withComparison));
    expect(reads).toBe(0);
    expect(metrics().map(metric => metric.props.comparison?.value)).toEqual(['▲ 0%', '▲ 0%']);
    reads = 0;
    await screen.update(bodies({ ...withComparison, pending: true }));
    expect(reads).toBe(0);
    expect(metrics().map(metric => metric.props.comparison?.value)).toEqual(['▲ 0%', '▲ 0%']);
    const changedPrevious = repriceUsageAnalyticsResponse({ ...previous,
      totals: { ...previous.totals, cost: { ...previous.totals.cost, reportedUsd: (previous.totals.cost.reportedUsd ?? 0) * 2 } },
      contributions: previous.contributions.map(row => ({ ...row, cost: { ...row.cost, reportedUsd: (row.cost.reportedUsd ?? 0) * 2 } })),
    }, bundledUsageModelPriceCatalog);
    const changed = resolveUsagePageAggregation({ queries: [query], accounting: [
      { query, status: 'available', value: read },
      { query: priorQuery, status: 'available', value: changedPrevious },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    expect(changed.comparison!.accounting).not.toHaveProperty('contributions');
    await screen.update(bodies(changed));
    expect(metrics().map(metric => metric.props.comparison?.value)).toEqual(['▼ 50%', '▼ 50%']);
  });
  it('gives unrequested calendar evidence no slot in the period summary (82B B2)', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, metric: 'tokens', includeSessionEvidence: false, includeWorkEvidence: false });
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query}
      id="usage_period_summary" testID="summary" />);
    const labels = screen.findAllByType(HappierDataMetric).map(value => value.props.label);
    expect(labels).not.toContain(t('usage.board.page.activeDays'));
    expect(screen.findAllByType(HappierDataMetric).every(value => value.props.value !== '—' || value.props.testID === 'summary.hero')).toBe(true);
  });

  it('renders unpriced tokens from the canonical cost facts, never as money or a fabricated model estimate', async () => {
    const props = mountedCosts(true);
    const expected = props.slice.costFactTotals!.filter(fact => fact.kind === 'unpriced').reduce((sum, fact) => sum + (fact.tokens.total ?? 0), 0);
    expect(expected).toBeGreaterThan(0);
    const screen = await renderScreen(<UsageUnpricedWidget {...props} id="usage_unpriced" testID="unpriced" />);
    const metric = screen.findAllByType(HappierDataMetric).find(row => row.props.testID === 'unpriced.tokens');
    expect(metric?.props.value).toBe(expected);
    expect(metric?.props.unit).toBe(t('usage.board.page.tokensUnit'));
    expect(metric?.props.valueFormatter(expected)).not.toContain('$');
    expect(screen.findByTestId('unpriced.prices.open')).not.toBeNull();
  });
  it('keeps pending and failed accounting distinct from zero unpriced tokens', async () => {
    const props = mountedCosts();
    for (const status of ['pending', 'error'] as const) {
      const slice = resolveUsagePageAggregation({ queries: [props.query], accounting: [{ query: props.query, status }] }, bundledUsageModelPriceCatalog).results[0]!;
      const screen = await renderScreen(<UsageUnpricedWidget {...props} slice={slice} id="usage_unpriced" testID="unpriced" />);
      expect(screen.findAllByType(HappierDataMetric)).toHaveLength(0);
      expect(screen.findByTestId(status === 'pending' ? 'unpriced.loading' : 'unpriced.unavailable')).not.toBeNull();
    }
  });
  it('distinguishes an absent unpriced projection from a witnessed empty population', async () => {
    const props = mountedCosts();
    const screen = await renderScreen(<UsageUnpricedWidget {...props} slice={{ ...props.slice, costFactTotals: undefined }} id="usage_unpriced" testID="unpriced" />);
    expect(screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'unpriced.tokens')?.props.value).toBe('—');
    await screen.update(<UsageUnpricedWidget {...props} slice={{ ...props.slice, costFactTotals: [] }} id="usage_unpriced" testID="unpriced" />);
    expect(screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'unpriced.tokens')?.props.value).toBe(0);
  });
  it.each([
    { historyComplete: true, rangeComplete: true, status: t('usage.board.sources.coverageAvailable') },
    { historyComplete: true, rangeComplete: false, status: t('usage.board.sources.coverageAvailable') },
    { historyComplete: false, rangeComplete: true, status: usagePartialHistoryLabel() },
    { historyComplete: undefined, rangeComplete: true, status: t('usage.board.sources.coverageUnknown') },
  ])('uses capture coverage separately from range coverage (capture $historyComplete, range $rangeComplete)', async ({ historyComplete, rangeComplete, status }) => {
    const props = mountedCosts();
    const accounting = { ...props.slice.accounting!, coverage: { status: rangeComplete ? 'complete' as const : 'partial' as const,
      reasons: rangeComplete ? [] : ['counter_discontinuity' as const], missingDimensions: [],
      range: { startMs: 0, endMs: day, complete: rangeComplete }, ranked: [],
      sources: [{ source: 'claude-sdk-result', path: 'runtime' as const, status: 'available' as const,
        eventCount: 1, captureKind: 'measured' as const, historyComplete }] } };
    const slice = resolveUsagePageAggregation({ queries: [props.query], accounting: [
      { query: props.query, status: 'available', value: accounting },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsageSourceCoverageWidget {...props} slice={slice} id="usage_source_coverage" testID="coverage" />);
    if (historyComplete === false || !rangeComplete) expect(screen.getTextContent()).toContain(usagePartialHistoryLabel());
    // A single row's status is every row's status: said once, on the line right under it, never missing (acceptance 1122 #41).
    expect(screen.findByType(HappierDataRows).props.rows).toEqual([[usageAgentTitle('claude'), '']]);
    expect(screen.getTextContent().split(status)).toHaveLength(2);
  });
  it('renders witnessed source coverage and the canonical incomplete-range reasons instead of claiming a complete inventory', async () => {
    const props = mountedCosts();
    const accounting = { ...props.slice.accounting!, coverage: { status: 'partial' as const, reasons: ['missing_baseline' as const],
      missingDimensions: [], range: { startMs: 0, endMs: day, complete: false }, ranked: [],
      sources: [{ source: 'codex-token-count', path: 'native' as const, status: 'partial' as const,
        eventCount: 2, captureKind: 'from_logs' as const, historyComplete: false, asOfMs: 100 }] } };
    const slice = resolveUsagePageAggregation({ queries: [props.query], accounting: [{ query: props.query, status: 'available', value: accounting }] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderControls(<UsageSourceCoverageWidget {...props} slice={slice} id="usage_source_coverage" testID="coverage" />);
    expect(screen.findByType(HappierDataRows).props.rows).toHaveLength(1);
    // Every row's status is the one the caveat line under the rows already says: it is said once, there (USAGE-ACCEPT 1118 #14).
    expect(screen.findByType(HappierDataRows).props.rows[0][1]).not.toContain(t('usage.board.page.factIncomplete'));
    // The caveat is one compact line; its reasons are one press away, never a paragraph under the rows.
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.coverageReason_missing_baseline'));
    await screen.pressByTestIdAsync('coverage.detail.action');
    expect(screen.getTextContent()).toContain(t('usage.board.page.coverageReason_missing_baseline'));
  });
  it('groups source coverage by Agent identity, never by display name, and keeps the capture names as the row detail (J-B10)', async () => {
    const props = mountedCosts();
    type CoverageSource = NonNullable<NonNullable<typeof props.slice.accounting>['coverage']>['sources'][number];
    const source: Omit<CoverageSource, 'source'> = { path: 'native', status: 'available', eventCount: 1, captureKind: 'measured', asOfMs: 100, historyComplete: true };
    const coverageOf = (sources: readonly CoverageSource[]) => resolveUsagePageAggregation({ queries: [props.query],
      accounting: [{ query: props.query, status: 'available', value: { ...props.slice.accounting!, coverage: { status: 'complete' as const,
        reasons: [], missingDimensions: [], range: { startMs: 0, endMs: day, complete: true }, ranked: [], sources: [...sources] } } }] }, bundledUsageModelPriceCatalog).results[0]!;
    const mount = (sources: readonly CoverageSource[]) => renderControls(<UsageSourceCoverageWidget {...props}
      id="usage_source_coverage" testID="coverage" slice={coverageOf(sources)} />);
    const rowsOf = async (sources: readonly CoverageSource[]) => (await mount(sources)).findByType(HappierDataRows).props.rows as readonly (readonly string[])[];
    // Two installed Agents with distinct routing identities that display under the same name stay two rows.
    expect(usageAgentTitle('research-tool')).toBe(usageAgentTitle('research_tool'));
    const twins = await rowsOf([{ ...source, source: 'native:research-tool', machineId: 'm1' }, { ...source, source: 'native:research_tool', machineId: 'm2' }]);
    expect(twins.map(([title]) => title)).toEqual([usageAgentTitle('research-tool'), usageAgentTitle('research_tool')]);
    // One Agent with two capture kinds is one row. Its visible line says how its usage is known (acceptance 1122 #9);
    // which captures it comes from is secondary detail behind one disclosure, reachable and spoken (review J-B15).
    const claude = await mount([{ ...source, source: 'claude-assistant-usage' }, { ...source, source: 'claude-sdk-result' }]);
    const claudeRows = claude.findByType(HappierDataRows).props.rows as readonly (readonly string[])[];
    expect(claudeRows).toHaveLength(1);
    expect(claudeRows[0]![0]).toBe(usageAgentTitle('claude'));
    // The row's line is the cost-basis sentence only; the capture names are not on it.
    expect(claudeRows[0]![1]).not.toContain(usageSourceTitle('claude-assistant-usage'));
    expect(claude.getTextContent()).not.toContain(usageSourceTitle('claude-assistant-usage'));
    expect(claude.getTextContent()).toContain(t('usage.board.sources.capturesTitle'));
    // An exposed disclosure: its header says whether it is open, and opening it shows and speaks the names.
    const header = () => claude.findHostByTestId('coverage.captures-header')!;
    expect(header().props.accessibilityState).toMatchObject({ expanded: false });
    await claude.pressByTestIdAsync('coverage.captures-header');
    expect(header().props.accessibilityState).toMatchObject({ expanded: true });
    expect(claude.getTextContent()).toContain(usageSourceTitle('claude-assistant-usage'));
    expect(claude.getTextContent()).toContain(usageSourceTitle('claude-sdk-result'));
    // One Agent with a single capture still names that capture ("Measured" says how, not which).
    const summaries = await mount([{ ...source, source: 'claude-sdk-result' }]);
    await summaries.pressByTestIdAsync('coverage.captures-header');
    expect(summaries.getTextContent()).toContain(`${usageAgentTitle('claude')}: ${usageSourceTitle('claude-sdk-result')}`);
    // An available capture says only what its source reported, whatever its capture kind (J-B20).
    for (const reported of [{ ...source, source: 'acp-usage-update', captureKind: undefined }, { ...source, source: 'codex-native-accounting', captureKind: 'from_logs' as const }]) {
      const screen = await mount([reported]);
      expect(screen.getTextContent()).toContain(t('usage.board.sources.coverageAvailable'));
    }
  });
  it('says unknown coverage once when the source rows and the accounting range share it', async () => {
    const props = mountedCosts();
    const accounting = { ...props.slice.accounting!, coverage: {
      status: 'unknown' as const, reasons: ['unknown_source' as const], missingDimensions: [], ranked: [],
      range: { startMs: 0, endMs: day, complete: false },
      sources: [{ source: 'codex-token-count', path: 'native' as const, status: 'unknown' as const, eventCount: 1 }],
    } };
    const screen = await renderScreen(<UsageSourceCoverageWidget {...props} id="usage_source_coverage" testID="coverage"
      slice={{ ...props.slice, accounting, sources: [{ source: 'accounting', status: 'unknown' }] }} />);
    const label = t('usage.board.sources.coverageUnknown');
    expect(screen.getTextContent().split(label)).toHaveLength(2);
    expect(screen.getTextContent()).toContain(t('usage.board.page.coverageReason_unknown_source'));
  });

  it('lists source coverage as a short led list: identical captures across machines say so once with a count, distinct ones fold behind Show all', async () => {
    const props = mountedCosts();
    type CoverageSource = NonNullable<NonNullable<typeof props.slice.accounting>['coverage']>['sources'][number];
    const source: Omit<CoverageSource, 'source'> = { path: 'native', status: 'unknown', eventCount: 0, captureKind: 'measured', asOfMs: 100 };
    const coverageOf = (sources: readonly CoverageSource[]) => resolveUsagePageAggregation({ queries: [props.query],
      accounting: [{ query: props.query, status: 'available', value: { ...props.slice.accounting!, coverage: { status: 'partial' as const,
        reasons: [], missingDimensions: [], range: { startMs: 0, endMs: day, complete: false }, ranked: [], sources: [...sources] } } }] }, bundledUsageModelPriceCatalog).results[0]!;
    const twins = await renderScreen(<UsageSourceCoverageWidget {...props} id="usage_source_coverage" testID="coverage"
      slice={coverageOf([...Array.from({ length: 30 }, (_, index) => ({ ...source, source: 'claude-assistant-usage', machineId: `machine-${index}` })), { ...source, source: 'codex-token-count' }])} />);
    expect(twins.findByType(HappierDataRows).props.rows).toHaveLength(2);
    expect(twins.getTextContent()).toContain('30');
    expect(twins.getTextContent()).toContain(t('usage.board.sources.coverageUnknown'));
    const runtime = await renderScreen(<UsageSourceCoverageWidget {...props} id="usage_source_coverage" testID="coverage"
      slice={coverageOf([
        { ...source, source: 'runtime:codex', machineId: 'codex-machine' },
        { ...source, source: 'codex-native-accounting', machineId: 'codex-machine' },
        { ...source, source: 'acp-prompt-usage' },
      ])} />);
    const runtimeRows = runtime.findByType(HappierDataRows).props.rows as readonly (readonly string[])[];
    expect(runtimeRows.filter(([title]) => title === 'Codex')).toHaveLength(1);
    // Every row shares "Coverage unknown": it is said once, under the rows, not on each row (#41).
    expect(runtimeRows.find(([title]) => title === 'Codex')?.[1]).not.toContain(t('usage.board.sources.coverageUnknown'));
    expect(runtime.getTextContent().split(t('usage.board.sources.coverageUnknown'))).toHaveLength(2);
    expect(runtime.getTextContent()).not.toContain(t('usage.board.page.sourceAgentPromptUsage'));
    // One source across machines whose captures differ in status is still one row, its statuses counted in it (N8).
    const mixed = await renderScreen(<UsageSourceCoverageWidget {...props} id="usage_source_coverage" testID="coverage"
      slice={coverageOf([...Array.from({ length: 3 }, (_, index) => ({ ...source, source: 'claude-assistant-usage', machineId: `available-${index}` })),
        ...Array.from({ length: 2 }, (_, index) => ({ ...source, source: 'claude-assistant-usage', machineId: `partial-${index}`, status: 'partial' as const }))])} />);
    const mixedRows = mixed.findByType(HappierDataRows).props.rows as readonly (readonly string[])[];
    expect(mixedRows).toHaveLength(1);
    // A human row: the source's name, then one status (the most limiting one) and how many machines report it,
    // never a stacked list of every capture's status.
    expect(mixedRows[0]![0]).not.toContain('×');
    expect(mixedRows[0]![1]).toContain(t('usage.board.page.machinesCount', { count: 5 }));
    // Its most limiting status (partial) is the one the caveat line under the rows says, so it is said there, once (#14).
    expect(mixedRows[0]![1]).not.toContain(t('usage.board.page.factIncomplete'));
    expect(mixed.getTextContent()).toContain(usagePartialHistoryLabel());
    expect(mixedRows[0]![1]).not.toContain(';');
    expect(mixedRows[0]![1]).not.toContain(t('usage.board.sources.coverageUnknown'));
    const distinct = await renderControls(<UsageSourceCoverageWidget {...props} id="usage_source_coverage" testID="coverage"
      slice={coverageOf(Array.from({ length: 10 }, (_, index) => ({ ...source, source: `native:agent-${index}` })))} />);
    expect(distinct.findByType(HappierDataRows).props.rows.length).toBeLessThan(10);
    await distinct.pressByTestIdAsync('coverage.showAll.toggle');
    expect(distinct.findByType(HappierDataRows).props.rows).toHaveLength(10);
  });
  it('folds captures that name no Agent into one row and gives each row one status in one casing (acceptance 1122 #9, #41)', async () => {
    const props = mountedCosts();
    type CoverageSource = NonNullable<NonNullable<typeof props.slice.accounting>['coverage']>['sources'][number];
    const source: Omit<CoverageSource, 'source'> = { path: 'native', status: 'available', eventCount: 1, captureKind: 'measured', asOfMs: 100, historyComplete: false };
    const coverageOf = (sources: readonly CoverageSource[]) => resolveUsagePageAggregation({ queries: [props.query],
      accounting: [{ query: props.query, status: 'available', value: { ...props.slice.accounting!, coverage: { status: 'partial' as const,
        reasons: [], missingDimensions: [], range: { startMs: 0, endMs: day, complete: false }, ranked: [], sources: [...sources] } } }] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderControls(<UsageSourceCoverageWidget {...props} id="usage_source_coverage" testID="coverage" slice={coverageOf([
      { ...source, source: 'accounting' },
      { ...source, source: 'claude-sdk-result' },
      { ...source, source: 'acp-prompt-usage', machineId: 'm1', historyComplete: undefined },
      { ...source, source: 'acp-prompt-usage', machineId: 'm2', historyComplete: undefined },
      { ...source, source: 'Usage Hunt Sparse R180 Fixture' },
      { ...source, source: 'codex-native-accounting', historyComplete: undefined },
    ])} />);
    const rows = screen.findByType(HappierDataRows).props.rows as readonly (readonly string[])[];
    // The page's rows are Agents; captures that name none are one row, last, with a plain name. A fixture is data.
    expect(rows.map(([title]) => title)).toEqual([usageAgentTitle('claude'), 'Codex', t('usage.board.page.agentNotReported')]);
    expect(screen.getTextContent()).not.toContain(usageSourceTitle('accounting', undefined, 'coverage'));
    expect(screen.getTextContent()).not.toContain('Usage Hunt Sparse R180 Fixture');
    await screen.pressByTestIdAsync('coverage.captures-header');
    // Their capture names sit behind the same disclosure as every other row's.
    expect(screen.getTextContent().toLowerCase())
      .toContain(`${t('usage.board.page.agentNotReported')}: ${usageSourceTitle('accounting', undefined, 'coverage')}`.toLowerCase());
    expect(screen.getTextContent()).toContain('Usage Hunt Sparse R180 Fixture');
    // Mixed statuses: each row carries its own, status first, one sentence case ("Partial history", "Coverage unknown").
    expect(rows[0]![1]).toBe(usagePartialHistoryLabel());
    expect(rows[1]![1]).toBe(t('usage.board.sources.coverageUnknown'));
    expect(rows[2]![1]).toBe(usagePartialHistoryLabel());
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.factIncomplete'));
  });
  it('on the page says the status most Agents share once and lists only the Agents whose coverage differs (82C Sources #2)', () => {
    const props = mountedCosts();
    type CoverageSource = NonNullable<NonNullable<typeof props.slice.accounting>['coverage']>['sources'][number];
    const source: Omit<CoverageSource, 'source'> = { path: 'native', status: 'available', eventCount: 1, captureKind: 'measured', asOfMs: 100, historyComplete: false };
    const sources: CoverageSource[] = [
      { ...source, source: 'claude-sdk-result' },
      { ...source, source: 'codex-native-accounting', machineId: 'm1' },
      { ...source, source: 'codex-native-accounting', machineId: 'm2' },
      { ...source, source: 'native:research-tool', historyComplete: undefined },
      { ...source, source: 'accounting' },
    ];
    const page = readUsageCoverageRows(sources, true);
    expect(page.common).toBe('partial');
    expect(page.rows.map(row => [row.title, row.label])).toEqual([[usageAgentTitle('research-tool'), t('usage.board.sources.coverageUnknown')]]);
    // Every Agent keeps its captures behind the disclosure, the folded ones included.
    expect(page.captured).toHaveLength(4);
    // Off the page nothing folds: each status stays with its row, or is said once when every row shares it.
    expect(readUsageCoverageRows(sources).rows).toHaveLength(4);
    // No repeated status: every row stays.
    expect(readUsageCoverageRows([sources[0]!, sources[3]!], true).common).toBeNull();
  });
  it.each([7, 30].flatMap(days => (['auto', 'reported', 'estimated', 'api_equivalent'] as const)
    .map(costBasis => ({ days, costBasis, olderUnpriced: false }))).concat([
      { days: 30, costBasis: 'auto', olderUnpriced: true },
    ]))('shares selected $costBasis money across every body at $days days (older unpriced: $olderUnpriced)', async ({ days, costBasis, olderUnpriced }) => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, period: { startMs: 0, endMs: days * day }, costBasis });
    const base = props.slice.accounting!.contributions![0]!;
    const contributions: UsageAnalyticsContribution[] = [
      { ...base, id: 'covered', source: 'runtime', observedAtMs: day + 1,
        cost: { reportedUsd: 0, estimatedUsd: 2, currency: 'USD', costSource: 'pricing_estimate', reportedTotalId: 'final' } },
      { ...base, id: 'final', source: 'final', observedAtMs: day + 2,
        tokens: { ...tokens, input: 0, total: 0 },
        cost: { reportedUsd: 7, estimatedUsd: 0, currency: 'USD', costSource: 'provider_reported', reportedTotalContributionIds: ['covered'] } },
      { ...base, id: 'estimated', sessionId: 'other', source: 'native', observedAtMs: day + 3,
        cost: { reportedUsd: 0, estimatedUsd: 4, currency: 'USD', costSource: 'pricing_estimate' } },
    ];
    if (olderUnpriced) contributions.push({ ...base, id: 'older-unpriced', observedAtMs: 1, modelId: null,
      source: 'claude-assistant-usage',
      cost: { reportedUsd: 0, estimatedUsd: 0, currency: 'USD', costSource: 'none' } });
    const known = { eventCount: 3, tokens: { ...tokens, input: 20, total: 20 },
      cost: { reportedUsd: 7, estimatedUsd: 6, currency: 'USD', costSource: 'none' as const } };
    const older = { eventCount: 1, tokens, cost: contributions.at(-1)!.cost };
    const total = { ...known, eventCount: contributions.length,
      tokens: { ...tokens, input: olderUnpriced ? 30 : 20, total: olderUnpriced ? 30 : 20 } };
    const accounting = repriceUsageAnalyticsResponse({ v: 1, totals: total, contributions,
      series: [{ ...known, bucketStartMs: day, bucketEndMs: 2 * day },
        ...(olderUnpriced ? [{ ...older, bucketStartMs: 0, bucketEndMs: day }] : [])],
      breakdowns: { agent: [{ key: 'claude', ...total }] },
      engineTimeline: [{ bucketStartMs: day, bucketEndMs: 2 * day, leaders: [{ key: 'claude', ...known }] },
        ...(olderUnpriced ? [{ bucketStartMs: 0, bucketEndMs: day, leaders: [{ key: 'claude', ...older }] }] : [])],
    }, bundledUsageModelPriceCatalog, {}, costBasis);
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [{ query, status: 'available', value: accounting }] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<>
      <UsageDailyWidget {...props} query={query} slice={slice} id="usage_daily" testID="whole-daily" />
      <UsageBreakdownsWidget {...props} query={query} slice={slice} id="usage_breakdowns" testID="whole-breakdown" />
      <UsageCostFactsWidget {...props} query={query} slice={slice} id="usage_cost_facts" testID="whole-facts" />
      <UsagePeriodSummaryWidget {...props} query={query} slice={slice} id="usage_period_summary" testID="whole-summary" />
      <UsageEfficiencyWidget {...props} query={query} slice={slice} id="usage_efficiency" testID="whole-efficiency" />
    </>);
    const metrics = screen.findAllByType(HappierDataMetric);
    // The money-only final row has a zero-token tariff identity. It cannot price the
    // two token-bearing rows, whose model has no API price.
    const selected = costBasis === 'auto' ? 11 : costBasis === 'estimated' ? 6 : costBasis === 'reported' ? 7 : null;
    expect(projectUsagePageCost(slice.accounting!, costBasis).amountUsd).toBe(selected);
    expect(metrics.find(metric => metric.props.testID === 'whole-summary.hero')?.props.value).toBe(selected ?? '—');
    // Estimated money has 20 witnessed tokens. The aggregate report has no
    // tokens in its cost fact, and the mixed amount has no joint token basis.
    // A ratio without its basis gets no slot (82B B2).
    expect(metrics.find(metric => metric.props.testID === 'whole-efficiency.perMtok')?.props.value)
      .toBe(costBasis === 'estimated' ? 300_000 : undefined);
    // Each kind of money is said once in Cost facts: by the lead when it is that money (D2), else by its fact.
    // With a lead, the other kinds are read in its basis chip (82E); without one they stand as facts.
    const whole = readCostFacts(screen, 'whole-facts');
    const said = [whole.lead, ...whole.atRest.map(metric => metric.props.value)];
    for (const amount of [7, 6]) {
      expect(said.filter(value => value === amount).length + (whole.chip.includes(`USD ${amount}`) ? 1 : 0), String(amount)).toBe(1);
    }
    expect(screen.findByType(RankedRows).props.rows[0].value).toBe(selected);
    const chart = screen.findByType(StackedSeriesChart);
    const points: { y: number | null }[] = chart.props.series.flatMap((entry: { points: { y: number | null }[] }) => entry.points);
    if (selected === null) {
      expect(points.length).toBeGreaterThan(0);
      expect(points.map(point => point.y)).toEqual(points.map(() => null));
    } else {
      expect(points.reduce((sum, point) => sum + (point.y ?? 0), 0)).toBe(selected);
    }
    if (olderUnpriced) {
      expect(points.some(point => point.y === null)).toBe(true);
      expect(slice.costFactTotals?.find(fact => fact.kind === 'unpriced')?.tokens.total).toBe(30);
      const unpriced = t('usage.board.page.costUnpricedCaption');
      expect(metrics.find(metric => metric.props.testID === 'whole-summary.hero')?.props.caption).not.toBe(unpriced);
      expect(metrics.find(metric => metric.props.testID === 'whole-efficiency.perMtok')?.props.caption).not.toBe(unpriced);
    }
  });
  it('draws a Breakdowns heading per dimension only while the card ranks several, since one dimension is the card\'s own title', async () => {
    const mounted = mountedCosts();
    const claude = mounted.slice.accounting!.breakdowns!.agent![0]!;
    const accounting = { ...mounted.slice.accounting!, breakdowns: { agent: [claude], model: [{ ...claude, key: 'opus' }] } };
    const headings = async (breakdown: readonly ('agent' | 'model')[]) => {
      const q = normalizeUsageQuery({ ...mounted.query, breakdown: [...breakdown] });
      const slice = resolveUsagePageAggregation({ queries: [q], accounting: [{ query: q, status: 'available', value: accounting }] }, bundledUsageModelPriceCatalog).results[0]!;
      const screen = await renderScreen(<UsageBreakdownsWidget {...mounted} query={q} slice={slice} id="usage_breakdowns" testID="heads" />);
      return screen.findAll(node => node.props.accessibilityRole === 'header').length;
    };
    expect(await headings(['model'])).toBe(0);
    expect(await headings(['agent', 'model'])).toBeGreaterThan(0);
  });
  it.each([0, 100, 20_000])('compares Period totals honestly against a prior base of %s', async previousTokens => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, period: { startMs: day, endMs: 2 * day }, metric: 'tokens' });
    const accounting = { ...props.slice.accounting!, coverage: periodCoverage(true), totals: { ...props.slice.accounting!.totals,
      tokens: { ...tokens, total: 22_804, input: 22_804 } } };
    // The page reads the canonical preceding-range query (totals only, no charts or insights).
    const priorQuery = resolveUsageComparisonQuery(query)!;
    const previous = { ...accounting, totals: { ...accounting.totals,
      tokens: { ...tokens, total: previousTokens, input: previousTokens } } };
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [
      { query, status: 'available', value: accounting }, { query: priorQuery, status: 'available', value: previous },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query} slice={slice}
      id="usage_period_summary" testID="summary" />);
    const comparison = screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'summary.hero')?.props.comparison;
    if (previousTokens === 0) expect(comparison).toBeUndefined();
    else expect(comparison).toMatchObject({ value: previousTokens === 100 ? '▲ 228×' : '▲ 14%' });
  });
  it.each([
    { name: 'the Agent reported all of it', costBasis: 'auto', unpriced: false, complete: true, atLeast: false },
    { name: 'only reported money is shown and there is all of it', costBasis: 'reported', unpriced: false, complete: true, atLeast: false },
    { name: 'the API price is shown and one model has none', costBasis: 'api_equivalent', unpriced: false, complete: true, atLeast: true },
    { name: 'one part has no money of any kind', costBasis: 'auto', unpriced: true, complete: true, atLeast: true },
    { name: 'some history was not read', costBasis: 'auto', unpriced: false, complete: false, atLeast: true },
  ] as const)('says "at least" for the money it shows, not for a missing list price: $name', async ({ costBasis, unpriced, complete, atLeast }) => {
    const props = mountedCosts(unpriced);
    const query = normalizeUsageQuery({ ...props.query, period: { startMs: day, endMs: 2 * day }, metric: 'cost', costBasis });
    const { contributions, ...fixture } = props.slice.accounting!;
    // Only one of the two models has a list price.
    const read = (scale: number) => repriceUsageAnalyticsResponse({ ...fixture, coverage: periodCoverage(complete),
      contributions: contributions!.map((row, index) => ({ ...row, modelId: index === 0 ? 'claude-haiku-4-5' : 'unknown-b',
        cost: { ...row.cost, reportedUsd: row.cost.reportedUsd === null ? null : row.cost.reportedUsd * scale } })),
    }, bundledUsageModelPriceCatalog, {}, costBasis);
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [
      { query, status: 'available', value: read(2) }, { query: resolveUsageComparisonQuery(query)!, status: 'available', value: read(1) },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    const reasons = slice.accounting!.coverage!.reasons;
    expect(reasons.includes('unpriced_tokens')).toBe(true);
    const screen = await renderScreen(<>
      <UsagePeriodSummaryWidget {...props} query={query} slice={slice} id="usage_period_summary" testID="period" />
      <UsageCostFactsWidget {...props} query={query} slice={slice} id="usage_cost_facts" testID="facts" />
    </>);
    const figure = (testID: string) => screen.findAllByType(HappierDataMetric).find(row => row.props.testID === testID)!;
    const expected = atLeast ? t('usage.board.page.atLeast') : undefined;
    expect([figure('period.hero').props.qualifier, figure('facts.total').props.qualifier]).toEqual([expected, expected]);
    // The earlier period is as exact as this one, so its change shows only when the money is exact.
    expect(figure('period.hero').props.comparison?.value).toBe(atLeast ? undefined : '▲ 2×');
  });
  it.each([
    { name: 'one record names no model', missing: [], complete: true },
    { name: 'some history was not read', missing: ['incomplete_history'], complete: false },
  ] as const)('says what was paid, and "partial history" only when usage is missing: $name', async ({ missing, complete }) => {
    const props = mountedCosts();
    const accounting = repriceUsageAnalyticsResponse({ ...props.slice.accounting!,
      coverage: { ...periodCoverage(complete), status: 'partial', reasons: ['unattributed_model', ...missing] },
      contributions: props.slice.accounting!.contributions!.map((row, index) => index === 1 ? { ...row, modelId: null } : row),
    }, bundledUsageModelPriceCatalog);
    const slice = resolveUsagePageAggregation({ queries: [props.query], accounting: [
      { query: props.query, status: 'available', value: accounting }] }, bundledUsageModelPriceCatalog).results[0]!;
    let headline: WidgetSummaryReading | undefined;
    const screen = await renderScreen(<WidgetFrameBodySummaryContext.Provider value={(reading) => { if (reading) headline = reading; }}>
      <UsageCostFactsWidget {...props} slice={slice} id="usage_cost_facts" testID="facts" />
    </WidgetFrameBodySummaryContext.Provider>);
    expect(headline?.sentence?.includes(t('usage.board.page.youPaid')) ?? false).toBe(complete);
    const invoice = readCostFacts(screen, 'facts').chip.split('\n').find(line => line.startsWith(t('usage.board.page.factInvoice')));
    expect(invoice?.includes(t('usage.board.page.factIncomplete'))).toBe(!complete);
  });
  // Happier was installed lately, or the history is still being read: the earlier period is only "at least".
  it.each([
    { earlier: true, now: true, scale: 40, shown: ['▲ 10×', '▲ 40×', '▲ 4×'] },
    { earlier: false, now: true, scale: 40, shown: [undefined, undefined, undefined] },
    // Only this period is "at least": more than before stays true, a fall would not, and a price per token can move either way.
    { earlier: true, now: false, scale: 40, shown: ['▲ 10×', '▲ 40×', undefined] },
    { earlier: true, now: false, scale: 0.05, shown: ['▲ 10×', undefined, undefined] },
  ])('claims a change only as far as both periods were read (earlier $earlier, now $now, money x$scale)', async ({ earlier, now, scale, shown }) => {
    const props = mountedCosts();
    const read = (money: number, tokenCount: number, complete: boolean) => {
      const { totals, contributions, ...fixture } = mountedCosts(false, tokenCount).slice.accounting!;
      return repriceUsageAnalyticsResponse({ ...fixture, coverage: periodCoverage(complete),
        totals: { ...totals, cost: { ...totals.cost, reportedUsd: 3 * money } },
        contributions: contributions!.map(row => ({ ...row, modelId: 'claude-haiku-4-5', cost: { ...row.cost, reportedUsd: row.cost.reportedUsd! * money } })),
      }, bundledUsageModelPriceCatalog);
    };
    const changes: unknown[] = [];
    for (const [metric, testID] of [['tokens', 'period.hero'], ['cost', 'period.hero'], ['cost', 'efficiency.perMtok']] as const) {
      const query = normalizeUsageQuery({ ...props.query, period: { startMs: day, endMs: 2 * day }, metric });
      const slice = resolveUsagePageAggregation({ queries: [query], accounting: [
        { query, status: 'available', value: read(scale, 100, now) },
        { query: resolveUsageComparisonQuery(query)!, status: 'available', value: read(1, 10, earlier) },
      ] }, bundledUsageModelPriceCatalog).results[0]!;
      const screen = await renderScreen(testID === 'period.hero'
        ? <UsagePeriodSummaryWidget {...props} query={query} slice={slice} id="usage_period_summary" testID="period" />
        : <UsageEfficiencyWidget {...props} query={query} slice={slice} id="usage_efficiency" testID="efficiency" />);
      const figure = screen.findAllByType(HappierDataMetric).find(row => row.props.testID === testID)!;
      expect(figure.props.value).toBeGreaterThan(0);
      changes.push(figure.props.comparison?.value);
      await screen.unmount();
    }
    expect(changes).toEqual(shown);
  });
  it('does not compare a reported Period total against a prior mixed measured floor', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, period: { startMs: day, endMs: 2 * day }, metric: 'tokens' });
    const accounting = { ...props.slice.accounting!, coverage: periodCoverage(true), totals: { ...props.slice.accounting!.totals,
      tokens: { ...tokens, total: 22_804 } } };
    const priorQuery = resolveUsageComparisonQuery(query)!;
    const previousTokens = { ...tokens, total: 100, measured: { total: 1800, fromParts: true as const } };
    const previous = { ...accounting, totals: { ...accounting.totals, tokens: previousTokens } };
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [
      { query, status: 'available', value: accounting }, { query: priorQuery, status: 'available', value: previous },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query} slice={slice}
      id="usage_period_summary" testID="floor-comparison" />);
    const hero = screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'floor-comparison.hero')!;
    expect(hero.props.value).toBe(22_804);
    expect(hero.props.comparison).toBeUndefined();
  });
  it('says the Period cost once in Cost mode: the hero is the cost, so its column shows the tokens (R135 N2)', async () => {
    const props = mountedCosts(true);
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} id="usage_period_summary" testID="summary" />);
    const metrics = screen.findAllByType(HappierDataMetric);
    expect(metrics.filter(metric => metric.props.label === t('usage.cost'))).toHaveLength(1);
    expect(metrics.find(metric => metric.props.testID === 'summary.hero')?.props.label).toBe(t('usage.cost'));
    expect(metrics.find(metric => metric.props.label === t('usage.tokens'))?.props.value).toBe(props.slice.accounting!.totals.tokens.total);
  });
  it('publishes only complete interval figures, and an unknown Agent time takes no slot (82B B2)', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, includeSessionEvidence: true });
    const accounting = [{ query, status: 'available' as const, value: props.slice.accounting! }];
    const cold = resolveUsagePageAggregation({ queries: [query], accounting }, bundledUsageModelPriceCatalog);
    const facts = [{ workId: 'work', evidenceId: 'turn', agentId: null, machineId: null,
      kind: 'busy' as const, startMs: 0, endMs: 3_600_000 }];
    const partial = resolveUsagePageAggregation({ queries: [query], accounting,
      howYouWork: [{ query, asOfMs: day, detail: { status: 'partial', facts: facts.map(fact => ({ ...fact, endMs: null })) } }] }, bundledUsageModelPriceCatalog);
    const complete = resolveUsagePageAggregation({ queries: [query], accounting,
      howYouWork: [{ query, asOfMs: day, detail: { status: 'available', facts } }] }, bundledUsageModelPriceCatalog);
    // Transcript coverage can be partial while every admitted busy interval is
    // closed. Completeness of this duration belongs to the interval facet.
    const completeIntervals = resolveUsagePageAggregation({ queries: [query], accounting,
      howYouWork: [{ query, asOfMs: day, detail: { status: 'partial', facts } }] }, bundledUsageModelPriceCatalog);
    const measuredZero = resolveUsagePageAggregation({ queries: [query], accounting,
      howYouWork: [{ query, asOfMs: day, detail: { status: 'available', facts: [] } }] }, bundledUsageModelPriceCatalog);
    const pending = resolveUsagePageAggregation({ queries: [query], accounting, previous: complete,
      sources: [{ source: 'how_you_work', status: 'pending' }] }, bundledUsageModelPriceCatalog);
    const refused = resolveUsagePageAggregation({ queries: [query], accounting, previous: complete,
      howYouWork: [{ query, asOfMs: day, detail: { status: 'unknown' } }] }, bundledUsageModelPriceCatalog);
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query}
      slice={cold.results[0]!} id="usage_period_summary" testID="summary" />);
    const statLabels = () => screen.findAllByType(HappierDataMetric)
      .filter(metric => metric.props.size === 'stat').map(metric => metric.props.label);
    // A Cost-mode hero is the cost, so the first column is the tokens (R135 N2); merged work this fixture never read
    // and an Agent time without complete intervals take no slot.
    for (const [batch, expected] of [[cold, null], [partial, null], [complete, formatUsageDurationCompact(3_600_000)], [completeIntervals, formatUsageDurationCompact(3_600_000)], [measuredZero, formatUsageDurationCompact(0)], [pending, formatUsageDurationCompact(3_600_000)], [partial, null], [refused, null]] as const) {
      await screen.update(<UsagePeriodSummaryWidget {...props} query={query}
        slice={batch.results[0]!} id="usage_period_summary" testID="summary" />);
      expect(statLabels()).toEqual(expected === null ? [t('usage.tokens')] : [t('usage.tokens'), t('usage.board.page.agentTime')]);
      expect(screen.findAllByType(HappierDataMetric).find(metric => metric.props.label === t('usage.board.page.agentTime'))?.props.value)
        .toBe(expected ?? undefined);
      expect(screen.getTextContent()).not.toContain(t('usage.board.page.notMeasuredYet'));
    }
  });
  it('presents Agent time once as a duration without a second raw-seconds detail', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, includeSessionEvidence: true });
    const slice = resolveUsagePageAggregation({ queries: [query],
      accounting: [{ query, status: 'available', value: props.slice.accounting! }],
      howYouWork: [{ query, asOfMs: day, detail: { status: 'available', facts: [
        { workId: 'work', evidenceId: 'turn', agentId: null, machineId: null, kind: 'busy', startMs: 0, endMs: 5_400_000 },
      ] } }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query} slice={slice}
      id="usage_period_summary" testID="duration-summary" />);
    const agent = screen.findAllByType(HappierDataMetric).find(metric => metric.props.label === t('usage.board.page.agentTime'))!;
    expect(agent.props.value).toBe(formatUsageDurationCompact(5_400_000));
    expect(screen.getTextContent()).not.toContain('5400');
    expect(screen.getTextContent()).not.toContain('1.5');
    expect(screen.findAllByType(ChartDatum).filter(node => node.props.datum?.label === t('usage.board.page.agentTime'))).toHaveLength(0);
  });
  it('names its period once on a Home card: in the caption, never again under the Agent time headline', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, includeSessionEvidence: true });
    const busy = (index: number) => ({ workId: `work-${index}`, evidenceId: `turn-${index}`, agentId: null, machineId: null,
      kind: 'busy' as const, startMs: 0, endMs: 3_600_000 });
    // Two agents side by side, so the headline also has its clock time to say.
    const slice = resolveUsagePageAggregation({ queries: [query],
      accounting: [{ query, status: 'available', value: props.slice.accounting! }],
      howYouWork: [{ query, asOfMs: day, detail: { status: 'available', facts: [busy(0), busy(1)] } }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    const caption = lentCaption();
    let headline: WidgetSummaryReading | null = null;
    await renderScreen(<WidgetFrameBodyCaptionContext.Provider value={caption.lend}>
      <WidgetFrameBodySummaryContext.Provider value={(reading) => { if (reading) headline = reading; }}>
        <UsagePeriodSummaryWidget {...props} query={query} slice={slice} id="usage_period_summary" testID="home-summary" />
      </WidgetFrameBodySummaryContext.Provider>
    </WidgetFrameBodyCaptionContext.Provider>);
    const period = usagePeriodPhrase(query);
    expect(caption.read()).toContain(period);
    expect(headline).toMatchObject({ figure: formatUsageDurationCompact(7_200_000), unit: t('usage.board.page.agentTime'),
      sentence: t('usage.board.page.elapsedTime', { time: formatUsageDurationCompact(3_600_000) }) });
  });
  it('says the time on the clock only where it differs from the agent time (USAGE-DESIGN-PASS-57 #4)', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, includeSessionEvidence: true });
    const sliceOf = (facts: readonly { startMs: number; endMs: number }[]) => resolveUsagePageAggregation({ queries: [query],
      accounting: [{ query, status: 'available', value: props.slice.accounting! }],
      howYouWork: [{ query, asOfMs: day, detail: { status: 'available', facts: facts.map((fact, index) => (
        { workId: `work-${index}`, evidenceId: `turn-${index}`, agentId: null, machineId: null, kind: 'busy' as const, ...fact })) } }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    const renderAgentTime = async (slice: ReturnType<typeof sliceOf>) => {
      // `format` is a bound getter at runtime; the lib types it as a method, so spy through an accessor-shaped view.
      const formatAccessor: { readonly format: unknown } = Intl.NumberFormat.prototype;
      const numberFormats = vi.spyOn(formatAccessor, 'format', 'get');
      try {
        const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query} slice={slice}
          id="usage_period_summary" testID="clock-summary" />);
        const metric = screen.findAllByType(HappierDataMetric).find(metric => metric.props.label === t('usage.board.page.agentTime'))!;
        const { value, caption } = metric.props;
        const durationFormats = numberFormats.mock.contexts.filter(formatter =>
          (formatter as Intl.NumberFormat).resolvedOptions().style === 'unit');
        await screen.unmount();
        return { value, caption, formats: durationFormats.length };
      } finally {
        numberFormats.mockRestore();
      }
    };
    // One agent at a time: the clock and the agent time are one fact.
    const minute = formatUsageDurationCompact(60_000);
    expect.soft(await renderAgentTime(sliceOf([{ startMs: 0, endMs: 60_000 }])))
      .toEqual({ value: minute, caption: undefined, formats: 2 });
    // Two agents side by side: the clock says the shorter span.
    const hour = formatUsageDurationCompact(3_600_000);
    const twoHours = formatUsageDurationCompact(7_200_000);
    expect(await renderAgentTime(sliceOf([{ startMs: 0, endMs: 3_600_000 }, { startMs: 0, endMs: 3_600_000 }])))
      .toEqual({ value: twoHours, caption: t('usage.board.page.elapsedTime', { time: hour }), formats: 2 });
  });
  it.each([true, false])('explains a missing Reported total with an API price present: %s', async apiPriced => {
    const props = mountedCosts('all');
    const query = normalizeUsageQuery({ ...props.query, costBasis: 'reported' });
    const source = props.slice.accounting!;
    const accounting = repriceUsageAnalyticsResponse({
      ...source,
      contributions: source.contributions!.map(row => ({ ...row, modelId: apiPriced ? 'claude-haiku-4-5' : row.modelId })),
    }, bundledUsageModelPriceCatalog, {}, query.costBasis);
    const slice = resolveUsagePageAggregation({
      queries: [query], accounting: [{ query, status: 'available', value: accounting }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    expect(slice.costFactTotals?.some(fact => fact.kind === 'api_equivalent' && (fact.amountUsd ?? 0) > 0)).toBe(apiPriced);
    const frame = lentCaption();
    const screen = await renderScreen(<>
      <UsagePeriodSummaryWidget {...props} query={query} slice={slice} id="usage_period_summary" testID="missing-summary" />
      <UsageEfficiencyWidget {...props} query={query} slice={slice} id="usage_efficiency" testID="missing-efficiency" />
      <WidgetFrameBodyCaptionContext.Provider value={frame.lend}>
        <UsageBreakdownsWidget {...props} query={query} slice={slice} id="usage_breakdowns" testID="missing-agents" />
      </WidgetFrameBodyCaptionContext.Provider>
    </>);
    const reason = t(apiPriced ? 'usage.board.page.costBasisUnavailable' : 'usage.board.page.factUnpriced');
    // The hero says why its figure is missing; the derived ratio has no slot of its own (82B B2).
    const hero = screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'missing-summary.hero');
    expect.soft(hero?.props.value).toBe('—');
    expect.soft(hero?.props.caption).toBe(reason);
    expect(screen.findAllByType(HappierDataMetric).some(metric => metric.props.testID === 'missing-efficiency.perMtok')).toBe(false);
    expect(frame.read()).toContain(reason);
  });
  it('says no API-price value when only a zero-token row carries an API figure (lab fidelity D15)', async () => {
    const props = mountedCosts('all');
    const query = normalizeUsageQuery({ ...props.query, metric: 'tokens' });
    const source = props.slice.accounting!;
    const none = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    // One unpriced model carries every token; a zero-token row is priced at $0 as an aggregation identity only.
    const accounting = repriceUsageAnalyticsResponse({ ...source, contributions: source.contributions!.map((row, index) =>
      index === 1 ? { ...row, tokens: none } : row) }, bundledUsageModelPriceCatalog, {}, query.costBasis);
    const slice = resolveUsagePageAggregation({
      queries: [query], accounting: [{ query, status: 'available', value: accounting }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    expect(slice.costFactTotals?.some(fact => fact.kind === 'api_equivalent' && fact.amountUsd === 0)).toBe(true);
    const screen = await renderScreen(<>
      <UsagePeriodSummaryWidget {...props} query={query} slice={slice} id="usage_period_summary" testID="identity-summary" />
      <UsageCostFactsWidget {...props} query={query} slice={slice} id="usage_cost_facts" testID="identity-facts" />
    </>);
    const money = t('usage.board.page.atApiPrices', { amount: '§' }).split('§');
    expect(screen.getTextContent()).not.toContain(money[1]!.trim());
    // Cost facts lists no API-price money either; the tokens stay with the unpriced fact.
    const facts = screen.findAllByType(HappierDataMetric).map(metric => metric.props.testID);
    expect(facts).not.toContain('identity-facts.fact.api_equivalent');
    expect(facts).toContain('identity-facts.fact.unpriced');
    // The same priced fact still says its value when a model has an API price.
    const priced = repriceUsageAnalyticsResponse({ ...accounting, contributions: accounting.contributions!.map(row =>
      ({ ...row, modelId: 'claude-haiku-4-5' })) }, bundledUsageModelPriceCatalog, {}, query.costBasis);
    const pricedSlice = resolveUsagePageAggregation({
      queries: [query], accounting: [{ query, status: 'available', value: priced }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    await screen.update(<>
      <UsagePeriodSummaryWidget {...props} query={query} slice={pricedSlice} id="usage_period_summary" testID="identity-summary" />
      <UsageCostFactsWidget {...props} query={query} slice={pricedSlice} id="usage_cost_facts" testID="identity-facts" />
    </>);
    // Priced, the Cost column says the API-priced amount; the summary line does not say it a second time (clarity 1203 #10).
    expect(screen.findAllByType(HappierDataMetric).map(metric => metric.props.testID)).toContain('identity-facts.total');
    expect(screen.getTextContent()).not.toContain(money[1]!.trim());
  });
  it('explains the two missing Reported amounts in the Breakdown rows', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, costBasis: 'reported' });
    const source = props.slice.accounting!;
    const reported = source.contributions![0]!;
    const missing = source.contributions![1]!;
    const cost = { reportedUsd: null, estimatedUsd: null, currency: 'USD' };
    const accounting = repriceUsageAnalyticsResponse({
      ...source,
      contributions: [
        reported,
        { ...missing, agentId: 'codex', modelId: 'claude-haiku-4-5', cost },
        { ...missing, id: 'no-price', agentId: 'gemini', modelId: 'unpriced-model', cost },
      ],
    }, bundledUsageModelPriceCatalog, {}, query.costBasis, UsageAnalyticsQueryRequestSchema.parse({
      dateRange: { startMs: 0, endMs: day }, costMode: query.costBasis, breakdowns: ['agent'],
    }));
    const slice = resolveUsagePageAggregation({
      queries: [query], accounting: [{ query, status: 'available', value: accounting }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(
      <UsageBreakdownsWidget {...props} query={query} slice={slice} id="usage_breakdowns" testID="agents" />,
    );
    const rows = screen.findByType(RankedRows).props.rows;
    expect(rows[0]).toMatchObject({ id: 'claude', value: 1 });
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'codex', value: null, annotation: expect.stringContaining(t('usage.board.page.costBasisUnavailable')) }),
      expect.objectContaining({ id: 'gemini', value: null, annotation: expect.stringContaining(t('usage.board.page.factUnpriced')) }),
    ]));
  });
  it('renders observed merged counts from compact Work facts without allocation rows', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, includeWorkEvidence: true, workProjection: 'summary', includeSessionEvidence: false });
    const value = projectUsageAnalyticsSummary({ ...props.slice.accounting!, sessionMembership: {
      turns: ['a', 'b'].map(turnId => ({ sessionId: 's', turnId, executions: ['happier'] })),
    } }, UsageAnalyticsQueryRequestSchema.parse({ dateRange: { startMs: 0, endMs: day }, costMode: 'auto' }));
    const evidence = ['a', 'b'].map(turnId => ScmPullRequestWorkEvidenceSchema.parse({ sessionId: 's', turnId, repositoryKey: 'repo',
      checkpointRef: `checkpoint/s/${turnId}`, checkpointCommitSha: 'a'.repeat(40), commitSha: 'b'.repeat(40),
      attributionScope: 'no_happier_checkpoint_overlap_observed',
      pullRequest: { provider: { id: 'forge', kind: 'github', displayName: 'Forge', baseUrl: 'https://github.com',
        nameWithOwner: 'owner/repo', urlSafety: { allowedSchemes: ['https:'] } },
        number: 1, title: 'Outcome', url: 'https://github.com/owner/repo/pull/1', baseBranch: 'main', headBranch: 'feature', state: 'merged' },
    }));
    const slice = (evidenceRows: typeof evidence) => resolveUsagePageAggregation({ queries: [query],
      accounting: [{ query, status: 'available', value }],
      work: [{ query, status: 'available', evidence: evidenceRows, pullRequestReadSessions: ['s'] }],
    }, bundledUsageModelPriceCatalog).results[0]!;
    const current = slice(evidence);
    expect(current.accounting).not.toHaveProperty('contributions');
    expect(current.work).toBeUndefined();
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query} slice={current} id="usage_period_summary" testID="summary" />);
    const merged = () => screen.findAllByType(HappierDataMetric).find(metric => metric.props.label === t('usage.board.page.mergedPrs'));
    expect(merged()?.props.value).toBe(1);
    expect(merged()?.props.caption).toBe(t('usage.board.page.linkedByEvidence'));
    await screen.update(<UsagePeriodSummaryWidget {...props} query={query} slice={slice([])} id="usage_period_summary" testID="summary" />);
    expect(merged()?.props.value).toBe(0);
    expect(merged()?.props.caption).toBe(t('usage.board.page.noneLinkedByEvidence'));
  });
  it('gives Agent time and merged work no slot when this Home\'s server is too old to read them; the page header says why (82B B2)', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, includeSessionEvidence: true, includeWorkEvidence: true });
    const accounting = [{ query, status: 'available' as const, value: props.slice.accounting! }];
    const tooOld = (operation: string) => ({ status: 'error' as const, errorCode: 'update_required',
      updateRequired: { kind: 'update_required' as const, operation, component: 'server' as const, reason: 'session_read_batch_unsupported' } });
    const slice = resolveUsagePageAggregation({ queries: [query], accounting,
      sources: [{ source: 'how_you_work', ...tooOld('session.detail') }, { source: 'work', ...tooOld('work.outcomes') }] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsagePeriodSummaryWidget {...props} query={query} slice={slice} id="usage_period_summary" testID="summary" />);
    const labels = screen.findAllByType(HappierDataMetric).map(metric => metric.props.label);
    expect(labels).not.toContain(t('usage.board.page.agentTime'));
    expect(labels).not.toContain(t('usage.board.page.mergedPrs'));
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.notMeasuredYet'));
  });
  it('uses reported then priced money per real QA row across Daily, Flow, Breakdowns, Leaders, Efficiency and Work', async () => {
    const query = normalizeUsageQuery({ metric: 'cost', breakdown: ['agent'], timeZoneOffsetMinutes: 120 });
    const captured = usageQaAccountingFixture();
    const candidates = [...new Set(captured.contributions!.map(row => row.agentId ?? 'unknown'))]
      .map(key => ({ key, eventCount: 1, tokens, cost: captured.totals.cost }));
    const accounting = repriceUsageAnalyticsResponse({ ...captured,
      breakdowns: { ...captured.breakdowns, agent: candidates }, leaders: { ...captured.leaders, agents: candidates },
    }, bundledUsageModelPriceCatalog);
    const rows = accounting.contributions!;
    const claudeCost = rows.filter(row => row.agentId === 'claude')
      .reduce((sum, row) => sum + (row.cost.apiEquivalentUsd ?? row.cost.estimatedUsd ?? 0), 0);
    const reportedCost = captured.totals.cost.reportedUsd ?? 0;
    const total = claudeCost + reportedCost;
    const page = projectUsagePageCost(accounting, 'auto');
    expect(page.amountUsd).toBeCloseTo(total);
    expect(page.selection).toMatchObject({ kind: 'mixed', currency: 'USD' });
    expect(usagePageCostTrend(page).reduce((sum, point) => sum + (point.cost ?? 0), 0)).toBeCloseTo(total);
    const expectedRowCost = (agentId: string) => rows.filter(row => (row.agentId ?? 'unknown') === agentId)
      .reduce((sum, row) => sum + (row.cost.reportedUsd || row.cost.apiEquivalentUsd || row.cost.estimatedUsd || 0), 0);
    for (const entries of [page.accounting.breakdowns!.agent!, page.accounting.leaders!.agents!]) {
      for (const row of entries) expect(resolveUsageCostForSelection(row.cost!, page.selection)).toBeCloseTo(expectedRowCost(row.key));
    }
    expect(resolveUsageCostForSelection(page.accounting.breakdowns!.model!.find(row => row.key === 'unknown')!.cost, page.selection)).toBeCloseTo(reportedCost);
    const summary = summarizeUsageWork(allocateUsageOutcomes({ contributions: rows, evidence: [] }), rows, { metric: 'cost', costBasis: 'auto' });
    expect(summary.total).toBeCloseTo(total);
    expect(summary.moneyBasis).toMatchObject({ kind: 'mixed', currency: 'USD' });
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [{ query, status: 'available', value: accounting }] }, bundledUsageModelPriceCatalog).results[0]!;
    const model: UsageWidgetBodyModel = { requestedQuery: null, shownQuery: null, slice, pending: false, error: null,
      freshness: 'fresh', updatingPreviousPeriod: false, refreshing: false, refresh: async () => {} };
    const props = { query, slice, model, serverId: 'home' };
    const caption = lentCaption();
    const screen = await renderScreen(<>
      <UsageDailyWidget {...props} id="usage_daily" testID="qa-cost-daily" />
      <UsageFlowWidget {...props} id="usage_flow" testID="qa-cost-flow" />
      <WidgetFrameBodyCaptionContext.Provider value={caption.lend}>
        <UsageBreakdownsWidget {...props} id="usage_breakdowns" testID="qa-cost-breakdowns" />
      </WidgetFrameBodyCaptionContext.Provider>
      <UsageEfficiencyWidget {...props} id="usage_efficiency" testID="qa-cost-efficiency" />
    </>);
    for (const chart of screen.findAllByType(StackedSeriesChart)) {
      const values = chart.props.series.flatMap((series: { points: { y: number | null }[] }) => series.points.map(point => point.y));
      expect(values.some((value: number | null) => value !== null && value > 0)).toBe(true);
      expect(values.reduce((sum: number, value: number | null) => sum + (value ?? 0), 0)).toBeCloseTo(total);
    }
    expect(screen.findByType(RankedRows).props.rows.find((row: { id: string }) => row.id === 'claude').value).toBeCloseTo(expectedRowCost('claude'));
    expect(caption.read()).toContain(t('usage.board.page.kindMixed'));
    expect(screen.findByType(RankedRows).props.rows.find((row: { id: string }) => row.id === 'claude').annotation ?? '')
      .not.toContain(t('usage.board.page.kindMixed'));
    expect(screen.findAllByType(HappierDataMetric).some(metric => metric.props.testID === 'qa-cost-efficiency.perMtok')).toBe(false);
  });
  it('groups the real QA Haiku aliases once, conserves their tokens, and keeps Haiku 5.5 distinct', async () => {
    const query = normalizeUsageQuery({ breakdown: ['model'], metric: 'tokens' });
    const accounting = usageQaAccountingFixture();
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [{ query, status: 'available', value: accounting }] }, bundledUsageModelPriceCatalog).results[0]!;
    const model: UsageWidgetBodyModel = { requestedQuery: null, shownQuery: null, slice, pending: false, error: null,
      freshness: 'fresh', updatingPreviousPeriod: false, refreshing: false, refresh: async () => {} };
    const screen = await renderScreen(<UsageBreakdownsWidget query={query} slice={slice} model={model} serverId="home" id="usage_breakdowns" testID="qa-models" />);
    const rows = screen.findByType(RankedRows).props.rows as { id: string; label: string; value: number }[];
    expect(rows.filter(row => row.label === 'Haiku 4.5')).toEqual([expect.objectContaining({ id: 'claude-haiku-4-5', value: 2773382 })]);
    expect(rows.find(row => row.id === 'claude-haiku-5-5')).toMatchObject({ label: 'Haiku 5.5', value: 299832 });
    expect(rows.reduce((sum, row) => sum + row.value, 0)).toBe(accounting.totals.tokens.total);
    expect(slice.accounting!.coverage!.ranked.find(row => row.dimension === 'model')).toMatchObject({ totalEntries: 5, returnedEntries: 5, complete: true });
  });
  it('distinguishes a folded returned ranking from the three real QA machines omitted by the query', async () => {
    const query = normalizeUsageQuery({ breakdown: ['machine'], metric: 'tokens' });
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [{ query, status: 'available', value: usageQaAccountingFixture() }] }, bundledUsageModelPriceCatalog).results[0]!;
    const model: UsageWidgetBodyModel = { requestedQuery: null, shownQuery: null, slice, pending: false, error: null,
      freshness: 'fresh', updatingPreviousPeriod: false, refreshing: false, refresh: async () => {} };
    const screen = await renderControls(<UsageBreakdownsWidget query={query} slice={slice} model={model} serverId="home" id="usage_breakdowns" testID="qa-machines" />);
    expect(screen.findByType(RankedRows).props.rows).toHaveLength(6);
    // The folded list has one disclosure; the omitted-source count appears once its available rows are open.
    expect(screen.findByType(UsageShowAllRows).props).toMatchObject({ total: 20, hidden: 14, unlisted: null });
    // One word for the one control: a partial list still says Show all; what is missing is said once it opens.
    expect(screen.getTextContent()).toContain(`${t('usage.showAll')} · 20`);
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.moreRows', { count: 3 }));
    await screen.pressByTestIdAsync('qa-machines.machine.more.toggle');
    expect(screen.findByType(RankedRows).props.rows).toHaveLength(20);
    expect(screen.getTextContent()).toContain(t('usage.board.page.moreRows', { count: 3 }));
    expect(slice.accounting!.coverage!.ranked.find(row => row.dimension === 'machine')).toMatchObject({ totalEntries: 23, returnedEntries: 20, complete: false });
  });
  it('uses selected page money rather than a legacy fallback for cost per million tokens', async () => {
    const props = mountedCosts();
    const screen = await renderScreen(<UsageEfficiencyWidget {...props} id="usage_efficiency" testID="efficiency" />);
    expect(screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'efficiency.perMtok')?.props.value)
      .toBe(150_000);
  });
  it.each(['parts', 'mixed'] as const)('uses measured %s tokens for current and previous cost per million', async kind => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, period: { startMs: day, endMs: 2 * day } });
    const measured = (amount: number) => kind === 'parts'
      ? { ...createEmptyUsageTokens(), input: amount }
      : addUsageMeasuredTokens({ ...tokens, input: amount / 4, total: amount / 4 },
        { ...createEmptyUsageTokens(), input: amount * 3 / 4 });
    const pricedAccounting = (amount: number) => {
      const fixture = props.slice.accounting!;
      return repriceUsageAnalyticsResponse({ ...fixture, coverage: periodCoverage(true), totals: { ...fixture.totals, tokens: measured(amount) },
        contributions: fixture.contributions!.map(row => ({ ...row, tokens: measured(amount / 2) })),
      }, bundledUsageModelPriceCatalog);
    };
    const accounting = pricedAccounting(400);
    const previous = pricedAccounting(200);
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [
      { query, status: 'available', value: accounting },
      { query: resolveUsageComparisonQuery(query)!, status: 'available', value: previous },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsageEfficiencyWidget {...props} query={query} slice={slice} id="usage_efficiency" testID="measured-efficiency" />);
    const metric = screen.findAllByType(HappierDataMetric).find(row => row.props.testID === 'measured-efficiency.perMtok');
    expect.soft(metric?.props.value).toBe(7_500);
    expect(metric?.props.comparison).toMatchObject({ value: '▼ 50%', meaning: 'good' });
  });
  it.each([23, 5_701])('uses the same comparison presentation for Efficiency with %s preceding tokens', async previousTokens => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, period: { startMs: day, endMs: 2 * day } });
    const pricedAccounting = (count: number) => {
      const fixture = props.slice.accounting!;
      const measured = (n: number) => ({ ...tokens, input: n, total: n });
      return repriceUsageAnalyticsResponse({ ...fixture, coverage: periodCoverage(true), totals: { ...fixture.totals, tokens: measured(count) },
        contributions: fixture.contributions!.map((row, i) => ({ ...row, tokens: measured(i === 0 ? 1 : count - 1) })),
      }, bundledUsageModelPriceCatalog);
    };
    const accounting = pricedAccounting(25);
    const previous = pricedAccounting(previousTokens);
    // The page reads the canonical preceding-range query (totals only, no charts or insights).
    const priorQuery = resolveUsageComparisonQuery(query)!;
    const slice = resolveUsagePageAggregation({ queries: [query], accounting: [
      { query, status: 'available', value: accounting }, { query: priorQuery, status: 'available', value: previous },
    ] }, bundledUsageModelPriceCatalog).results[0]!;
    const screen = await renderScreen(<UsageEfficiencyWidget {...props} query={query} slice={slice} id="usage_efficiency" testID="efficiency" />);
    expect(screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'efficiency.perMtok')?.props.comparison)
      .toMatchObject({ value: previousTokens === 23 ? '▼ 8%' : '▲ 228×', meaning: previousTokens === 23 ? 'good' : 'bad' });
  });
  it('draws only the efficiency figures this read produced: an unknown one takes no slot, never a dash (82B B2)', async () => {
    const props = mountedCosts();
    const screen = await renderScreen(<UsageEfficiencyWidget {...props} id="usage_efficiency" testID="efficiency" />);
    const metrics = screen.findAllByType(HappierDataMetric).filter(metric => String(metric.props.testID).startsWith('efficiency.'));
    // Merged work was not read here, so cost per merged PR has no slot (and no "not measured yet").
    expect(metrics.map(metric => metric.props.testID)).toEqual(['efficiency.cacheHit', 'efficiency.perMtok']);
    expect(metrics.some(metric => metric.props.value === '—')).toBe(false);
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.notMeasuredYet'));
  });
  it('omits the per-merged-PR figure for one Session while keeping its applicable ratios', async () => {
    const props = mountedCosts();
    const query = normalizeUsageQuery({ ...props.query, session: 's1', period: { relative: 'all' } });
    const screen = await renderScreen(<UsageEfficiencyWidget {...props} query={query}
      slice={{ ...props.slice, shownQuery: query, requestedQuery: query }} id="usage_efficiency" testID="efficiency" />);
    const metrics = screen.findAllByType(HappierDataMetric).filter(metric => String(metric.props.testID).startsWith('efficiency.'));
    expect(metrics.map(metric => metric.props.testID)).toEqual(['efficiency.cacheHit', 'efficiency.perMtok']);
  });
  it('uses the common reported basis rather than mixing one invoice with another reported charge', async () => {
    const props = mountedCosts();
    const screen = await renderScreen(<>
      <UsagePeriodSummaryWidget {...props} id="usage_period_summary" testID="summary" />
      <UsageCostFactsWidget {...props} id="usage_cost_facts" testID="facts" />
      <UsageDailyWidget {...props} id="usage_daily" testID="daily" />
      <UsageFlowWidget {...props} id="usage_flow" testID="flow" />
      <UsageBreakdownsWidget {...props} id="usage_breakdowns" testID="breakdown" />
    </>);
    const metrics = screen.findAllByType(HappierDataMetric);
    expect(metrics.find(metric => metric.props.testID === 'summary.hero')?.props.value).toBe(3);
    expect(readCostFacts(screen, 'facts').chip).toContain(`${t('usage.board.page.factInvoice')} · USD 0.2`);
    // The reported money is the lead's, said once there (D2).
    expect(metrics.find(metric => metric.props.testID === 'facts.total')?.props.value).toBe(3);
    expect(metrics.find(metric => metric.props.testID === 'facts.fact.reported')).toBeUndefined();
    expect(screen.findAllByType(StackedSeriesChart).map(chart => chart.props.series.reduce(
      (sum: number, entry: { points: { y: number }[] }) => sum + entry.points[0]!.y, 0))).toEqual([3]);
    // One recorded day is Daily's bar; a flow needs at least two (VISUAL-344 D12).
    expect(screen.findByTestId('flow.empty')).not.toBeNull();
    expect(screen.findByType(RankedRows).props.rows.map((row: { value: number }) => row.value)).toEqual([3]);
  });

  it('keeps the facts\' caveats in the lead\'s basis chip, never as lines under the row (81 R10)', async () => {
    const props = mountedCosts(true);
    const screen = await renderScreen(<UsageCostFactsWidget {...props} id="usage_cost_facts" testID="facts" />);
    expect(readCostFacts(screen, 'facts').atRest).toHaveLength(0);
    const text = screen.getTextContent();
    expect(text).not.toContain(t('usage.board.page.factsOverlap'));
    expect(text).not.toContain(t('usage.board.page.factUnpricedOverlap'));
    expect(screen.findByTestId('facts.prices')).toBeNull();
    const detail = String(screen.findAllByType(ChartDatum).find(row => row.props.testID === 'facts.total.basis.detail')?.props.datum.subtitle);
    expect(detail).toContain(t('usage.board.page.factsOverlap'));
    expect(detail).toContain(t('usage.board.page.factUnpricedOverlap'));
    expect(detail).toContain(t('usage.board.page.factInvoice'));
    expect(detail).toContain(t('usage.board.page.factEstimated'));
    expect(detail).toContain(t('usage.board.page.factUnpriced'));
  });

  it('keeps each fact\'s "incomplete" out of the row at rest, read with that fact in the basis chip (R9, 82E)', async () => {
    const props = mountedCosts();
    const facts = (props.slice.costFactTotals ?? []).map(fact => ({ ...fact, complete: false }));
    expect(facts.length).toBeGreaterThan(1);
    const screen = await renderScreen(<UsageCostFactsWidget {...props} slice={{ ...props.slice, costFactTotals: facts }} id="usage_cost_facts" testID="facts" />);
    // At rest the lead stands alone; no fact says "incomplete" under itself. Each fact's own state is read in the chip.
    expect(readCostFacts(screen, 'facts').atRest).toHaveLength(0);
    expect(screen.getTextContent()).not.toContain(t('usage.board.page.factIncomplete'));
    expect(readCostFacts(screen, 'facts').chip).toContain(t('usage.board.page.factIncomplete'));
  });

  it('keeps missing selected money unavailable instead of drawing a zero total or row', async () => {
    const props = mountedCosts('all');
    const screen = await renderScreen(<>
      <UsagePeriodSummaryWidget {...props} id="usage_period_summary" testID="summary" />
      <UsageDailyWidget {...props} id="usage_daily" testID="daily" />
      <UsageFlowWidget {...props} id="usage_flow" testID="flow" />
      <UsageBreakdownsWidget {...props} id="usage_breakdowns" testID="breakdown" />
    </>);
    // Unknown money is a quiet dash with its reason as the caption, never a headline word.
    expect(screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'summary.hero')?.props.value).toBe('—');
    expect(screen.findAllByType(HappierDataMetric).find(metric => metric.props.testID === 'summary.hero')?.props.caption).toBeTruthy();
    expect(screen.findByType(RankedRows).props.rows[0].value).toBeNull();
    expect(screen.findAllByType(StackedSeriesChart).flatMap(chart => chart.props.series)
      .every((entry: { points: { y: number | null }[] }) => entry.points.every(point => point.y === null))).toBe(true);
  });

  it('reads an empty population as a measured zero cost, never zero beside "Unavailable"', async () => {
    const base = mountedCosts();
    const zeroTokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
    const empty = { v: 1 as const, totals: { eventCount: 0, tokens: zeroTokens, cost: { reportedUsd: null, estimatedUsd: null,
      invoiceUsd: null, currency: 'USD', costSource: 'none' as const } }, contributions: [], series: [], breakdowns: {} };
    for (const metric of ['cost', 'tokens'] as const) {
      const query = normalizeUsageQuery({ ...base.query, metric });
      const slice = resolveUsagePageAggregation({ queries: [query],
        accounting: [{ query, status: 'available', value: repriceUsageAnalyticsResponse(empty, bundledUsageModelPriceCatalog) }] }, bundledUsageModelPriceCatalog).results[0]!;
      const screen = await renderScreen(<UsagePeriodSummaryWidget {...base} query={query} slice={slice}
        id="usage_period_summary" testID="empty" />);
      const figure = screen.findAllByType(HappierDataMetric)
        .find(node => metric === 'cost' ? node.props.testID === 'empty.hero' : node.props.label === t('usage.cost'));
      expect([metric, figure?.props.value, figure?.props.caption]).toEqual([metric, 0, undefined]);
    }
  });

  it('leads a long breakdown with its largest rows and keeps the tail one press away', () => {
    const rows = Array.from({ length: 16 }, (_, index) => ({ id: `m${index}` }));
    expect(leadingUsageRows(rows, false)).toEqual({ rows: rows.slice(0, 6), hidden: 10 });
    expect(leadingUsageRows(rows, true)).toEqual({ rows, hidden: 0 });
    // A list that is only a little longer shows whole: a disclosure for one or two rows is noise.
    expect(leadingUsageRows(rows.slice(0, 8), false)).toEqual({ rows: rows.slice(0, 8), hidden: 0 });
  });
});
