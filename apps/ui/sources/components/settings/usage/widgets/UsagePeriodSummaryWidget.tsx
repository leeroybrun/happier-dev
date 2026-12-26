import { readUsageStreak } from '@happier-dev/protocol/usage/usageActivitySummary';
import { formatUsageSharePercent } from '@happier-dev/protocol/usage/usageFormatting';
import { formatWithCachedNumberFormatter } from '@/utils/datetime/cachedIntlFormatters';
import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';
import { UsagePeriodSummaryBody, type UsageSummaryMetric } from '@happier-dev/plugin-ui/presentation';
import { useWidgetFrameBodyCaption, useWidgetFrameBodySummary } from '@/components/widgets/frame/widgetFrameBodyCaption';
import { formatTokenCount, formatUsageCost } from '@/utils/format/usageNumbers';
import { t } from '@/text';
import {
  UsageCoverageLine,
  useUsageAnalyticsView,
  useUsageComparisonCost,
  useUsagePluginTheme,
  type UsageBodyProps,
  UsageBodyNoUsage,
  UsageBodyUnwitnessed, isUsagePeriodUnwitnessed,
  joinUsageCaption, useUsageCardCaptionFacts,
  useUsageCostBasisChipRepeatsPage,
  usageKnownStats,
  usagePartialHistoryLabel,
  type UsageStatCandidate,
} from './usageBodyKit';
import { usageCostKindPhrase, usagePageCostCaption } from '../usageCostPresentation';
import { formatUsageDurationCompact } from './usageHowYouWorkPresentation';
import { usageActiveDayBasis } from './usageChartHost';
import { usageComparison } from '../usageComparisonPresentation';
import { resolveUsageMeasuredTokens } from '@/sync/api/account/usageMeasuredTokens';
import { isMonetaryUsageFact, readUsageCostTotalBound } from '@happier-dev/protocol/usage/usageCostFacts';
import { readUsageCoverageTotalBound } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { readUsageAppCallsEnvironmentIds } from '@/sync/domains/usage/usageAppCallsSource';
import { UsageCostBasisChip } from './UsageModelPrices';
import { usagePeriodSummaryColumns, usagePeriodSummaryStyles } from './usageBodyReadingRoom';


/**
 * "Your month": the one multi-number widget. The hero is the shown metric with its exact preceding
 * range; below it only facts this query actually produced (paid, merged work, agent time).
 */
export function UsagePeriodSummaryWidget(props: UsageBodyProps) {
  const { theme } = useUnistyles();
  const chartTheme = useUsagePluginTheme();
  const view = useUsageAnalyticsView(props.slice, props.query);
  const accounting = props.slice.accounting;
  const previousAccounting = props.slice.comparison?.accounting;
  const unknown = isUsagePeriodUnwitnessed(accounting);
  const previousCost = useUsageComparisonCost(props.slice, props.query.costBasis,
    props.query.metric === 'cost' ? view?.pageCost.selection : null);
  const { period } = useUsageCardCaptionFacts(props.query);
  // The caption names what counts as an active day only when the card shows a day figure; the Agent time variant
  // already says its measure in its own fact.
  const basis = view && !props.query.includeSessionEvidence
    && (view.insights.activeDays !== null || view.hero.longestStreakDays !== null) ? usageActiveDayBasis('usage') : null;
  useWidgetFrameBodyCaption(joinUsageCaption(period, basis));
  const appCalls = readUsageAppCallsEnvironmentIds(props.query.sources) !== null;
  // The page's basis selector may already say this basis in the chip's word (API-equivalent): then neither repeats it.
  const basisOnPage = useUsageCostBasisChipRepeatsPage(view?.pageCost.unavailableReason === null ? view.pageCost.selection?.kind ?? null : null, appCalls);
  const measuredIntervals = props.slice.howYouWork?.intervals;
  const intervals = measuredIntervals?.coverage === 'complete_for_supplied_facts' ? measuredIntervals : null;
  const agentTime = intervals ? formatUsageDurationCompact(intervals.agentTimeMs) : null;
  // Until the Session activity it comes from has answered, Agent time keeps its place in the row; it leaves it only when
  // that read ends without one. Usage that ran outside Happier has no turns to time, so it opens no place.
  const activityRead = props.slice.sources.find(source => source.source === 'how_you_work')?.status;
  const agentTimeReading = agentTime === null && props.slice.pending && (view?.hero.sessions ?? 0) > 0
    && (activityRead === undefined || activityRead === 'pending' || activityRead === 'not_loaded');
  const elapsedTime = intervals ? formatUsageDurationCompact(intervals.elapsedBusyMs) : null;
  const elapsedCaption = elapsedTime === null || elapsedTime === agentTime ? undefined : t('usage.board.page.elapsedTime', { time: elapsedTime });
  // The caption above already names the period; the headline's sentence says only what the figure leaves out.
  const agentTimeAbove = useWidgetFrameBodySummary(view && !unknown && agentTime !== null ? {
    figure: agentTime,
    unit: t('usage.board.page.agentTime'),
    sentence: elapsedCaption,
  } : null);
  if (!view)
    return <UsageBodyNoUsage slice={props.slice} testID={props.testID} readingShape={{ kind: 'summary', query: props.query }} onRetry={props.model.refresh} />;
  if (unknown)
    return <UsageBodyUnwitnessed slice={props.slice} sources={UNWITNESSED_SOURCES} onRetry={props.model.refresh} testID={props.testID} />;
  const cost = props.query.metric === 'cost';
  const selectedCost = view.pageCost;
  const currency = selectedCost.selection?.currency ?? view.costPresentation.currency;
  const costCaption = usagePageCostCaption(selectedCost, props.query.sources);
  // A total that can only be missing something is a lower bound: "at least". One that may be off either way
  // keeps the partial word in its caption (design clarity 1203 §3.3).
  const bounds = { tokens: readUsageCoverageTotalBound(accounting?.coverage, 'tokens'),
    cost: readUsageCostTotalBound(selectedCost.accounting, selectedCost.selection) };
  const qualifier = (measure: 'tokens' | 'cost') =>
    bounds[measure] === 'at_least' ? t('usage.board.page.atLeast') : undefined;
  const partialCaption = (measure: 'tokens' | 'cost', caption?: string) => joinUsageCaption(caption,
    bounds[measure] === 'partial' ? usagePartialHistoryLabel() : null) || undefined;
  const formatCost = (value: number) => formatUsageCost(value, currency);
  // The money's basis is a chip beside it rather than a caption; a cost the owner could not total keeps its reason.
  const amount = selectedCost.amountUsd;
  const costBasisChip = !basisOnPage && selectedCost.unavailableReason === null && selectedCost.selection && amount !== null
    ? <UsageCostBasisChip slice={props.slice} kind={selectedCost.selection.kind}
      appCalls={appCalls}
      figure={[qualifier('cost'), formatCost(amount)].filter(Boolean).join(' ')}
      testID={`${props.testID}.cost.basis`} /> : null;
  const costFigureCaption = costBasisChip || basisOnPage ? undefined : costCaption;
  // The measured token figure is the analytics owner's (`resolveUsageMeasuredTokens`): the reported total, or else
  // the sum of the parts agents reported. "At least" qualifies it; how it was added up is the header Details' (80B M2).
  const tokens = view.hero.totalTokens;
  const current = cost ? amount : tokens;
  // A total added up from parts is a floor, in either period: it cannot establish an exact change.
  const previousTokens = previousAccounting ? resolveUsageMeasuredTokens(previousAccounting.totals.tokens) : null;
  const previous = previousAccounting
    ? cost
      ? previousCost
      : view.hero.totalTokensFromParts || previousTokens?.fromParts ? null : previousAccounting.totals.tokens.total
    : null;
  const comparison = usageComparison(current, previous, cost
    ? { current: bounds.cost, previous: readUsageCostTotalBound(previousAccounting, selectedCost.selection) }
    : { current: bounds.tokens, previous: readUsageCoverageTotalBound(previousAccounting?.coverage, 'tokens') });
  // The value line says API-priced money only: a zero-token tariff is no API price, so with only that the line is quiet,
  // as the Cost fact's "Without an API price" says (lab fidelity D15).
  const apiEquivalent = props.slice.costFactTotals?.find(fact => fact.kind === 'api_equivalent' && fact.currency === currency
    && isMonetaryUsageFact(fact));
  const invoice = props.slice.costFactTotals?.find(fact => fact.kind === 'invoice' && fact.currency === currency);
  const merged = props.slice.workSummary?.mergedPrCount ?? null;
  const outside = accounting?.summary?.execution.groups.find(group => group.execution === 'outside');
  const subline = [
    comparison !== null ? t('usage.board.page.vsPrevious') : null,
    t('usage.board.page.sessionsCount', { count: formatWithCachedNumberFormatter(view.hero.sessions) }),
    outside && (outside.tokens ?? 0) > 0 && outside.share !== null
      ? t('usage.board.page.outsideTokenShare', { share: formatUsageSharePercent(outside.share) })
      : null,
    // Only beside what you paid: when the Cost column shows the same API-priced amount, the line would say it twice
    // (design clarity 1203 #10).
    !cost && invoice?.amountUsd != null && apiEquivalent?.amountUsd != null
      ? t('usage.board.page.atApiPrices', {
          amount: formatUsageCost(apiEquivalent.amountUsd, currency),
        })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // A figure this query did not produce gets no slot (`usageKnownStats`, 82B B2); the page header says what was not read.
  const streak = readUsageStreak(view.hero.longestStreakDays, props.slice.accounting?.coverage);
  const stats: UsageStatCandidate<UsageSummaryMetric>[] = [];
  // The column carries the metric the hero does not: in Cost mode the hero already says the cost and why it may be
  // unavailable, so the column shows the tokens and the one cost message is said once (R135 N2).
  // The columns are the query's (one decision with the first read's room); each takes this query's own figure.
  for (const column of usagePeriodSummaryColumns(props.query)) {
    if (column === 'tokens')
      stats.push({ id: 'tokens', label: t('usage.tokens'), value: tokens, valueFormatter: formatTokenCount,
        ...(tokens !== null ? { qualifier: qualifier('tokens'), caption: partialCaption('tokens') } : {}) });
    else if (column === 'money')
      stats.push(invoice?.amountUsd != null
        ? { id: 'paid', label: t('usage.board.page.youPaid'), value: invoice.amountUsd,
          valueFormatter: (value) => formatUsageCost(value, currency), caption: usageCostKindPhrase('invoice') }
        : { id: 'cost', label: t('usage.cost'), value: amount,
          valueFormatter: formatCost, caption: amount === null ? costFigureCaption : partialCaption('cost', costFigureCaption), basis: costBasisChip,
          ...(amount !== null && qualifier('cost') ? { qualifier: qualifier('cost') } : {}) });
    else if (column === 'merged')
      stats.push({ id: 'merged', label: t('usage.board.page.mergedPrs'), value: merged,
        // A measured figure, a zero included, says what counted it.
        caption: merged !== null && merged > 0 ? t('usage.board.page.linkedByEvidence') : t('usage.board.page.noneLinkedByEvidence') });
    else if (column === 'agent') {
      // The query chooses the statistic; asynchronous arrivals only replace its value. An unanswered duration never
      // temporarily becomes Active days.
      if (!agentTimeAbove) stats.push({ id: 'agent', label: t('usage.board.page.agentTime'),
        ...(agentTimeReading ? { value: 0, pending: true } : { value: agentTime, caption: elapsedCaption }) });
    } else
      stats.push({ id: 'active', label: t('usage.board.page.activeDays'), value: view.insights.activeDays,
        caption: streak && streak.days > 0 ? [streak.bound === 'at_least' ? t('usage.board.page.atLeast') : null,
          t('usage.board.page.longestStreak', { count: streak.days })].filter(Boolean).join(' ') : undefined });
  }
  const hero: UsageSummaryMetric = {
    id: 'total',
    label: cost ? t('usage.cost') : t('usage.tokens'),
    value: current ?? UNKNOWN_VALUE,
    caption: current === null ? cost ? costFigureCaption : t('common.unavailable')
      : partialCaption(cost ? 'cost' : 'tokens', cost ? costFigureCaption : undefined),
    ...(cost && costBasisChip ? { basis: costBasisChip } : {}),
    ...(current !== null && qualifier(cost ? 'cost' : 'tokens') ? { qualifier: qualifier(cost ? 'cost' : 'tokens') } : {}),
    // A total the read could not establish is the quiet dash alone: "— tokens" would read as a measured figure.
    unit: cost || current === null ? undefined : t('usage.board.page.tokensUnit'),
    valueFormatter: cost ? formatCost : formatTokenCount,
    ...(comparison !== null ? { comparison: { value: comparison.value, label: subline, meaning: 'neutral' as const } } : {}),
  };
  // One figure leads a card. Under the card's own headline the metric's total is the first of the facts, named by its label.
  const facts = usageKnownStats<UsageSummaryMetric>(stats);
  return (
    <UsagePeriodSummaryBody theme={chartTheme} testID={props.testID}
      stats={agentTimeAbove ? [{ ...hero, unit: undefined, caption: hero.caption ?? (comparison === null ? subline : undefined) }, ...facts] : facts}
      spacing={{ body: theme.space.s20, statColumns: theme.space.s24, statRows: theme.space.s16 }}
      subline={subline} sublineStyle={usagePeriodSummaryStyles.subline} {...(agentTimeAbove ? {} : { hero })} coverage={<UsageCoverageLine
        slice={props.slice}
        sources={['accounting', 'comparison']}
        onRetry={props.model.refresh}
        testID={`${props.testID}.coverage`}
      />} />
  );
}


const UNKNOWN_VALUE = '—';
const UNWITNESSED_SOURCES = ['accounting', 'comparison'] as const;
