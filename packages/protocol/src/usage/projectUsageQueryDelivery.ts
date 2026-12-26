import { EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES, measureExternalActionResultResponseEnvelopeUtf8BytesV1 } from '../actions/externalActionLimits.js';
import { measureSerializedValidatedStrictPluginJsonUtf8Bytes } from '../plugins/contributions/strictJsonValue.js';
import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { sameStrictJsonValue } from '../json/strictJsonValue.js';
import { getUsageQueryKey, normalizeUsageQuery, resolveUsageQueryPeriod, UsageQuerySchema, type UsageQuery } from '../inputs/usageQuery.js';
import { UsageQueryAccountingSchema, type UsageAnalyticsQueryResponse } from './usageAnalyticsContracts.js';
import { projectUsageCostFactTotals, UsageCostFactTotalSchema } from './usageCostFactTotals.js';
import { resolveUsageMergedOutcomePeriod, summarizeUsageMergedOutcomes, UsageWorkSummarySchema,
  UsageMergedOutcomeSummarySchema, UsageWorkProjectionSchema, type UsageMergedOutcomeSummary } from './usageOutcomeAllocation.js';
import { UsageHowYouWorkSchema } from './resolveUsageHowYouWork.js';
import { ConnectedServiceQuotaGetResultV1Schema } from '../connect/providerAccountUsageHistorySchemasV1.js';
import { UsageCoachEvaluationSchema } from './coach/coachFinding.js';
import { QualifiedConnectedAccountGroupRefSchema, QualifiedConnectedAccountServiceRefSchema } from '../connect/qualifiedConnectedAccountProjectionsV4.js';
import { asProtocolZod } from '../plugins/actions/internalProtocolZodAdapter.js';
import { TeamCredentialQuotaWindowV4Schema } from '../teams/credentials/quotaWindowV4.js';
import { ConnectedServicePoolSelectionGetResponseV1Schema } from '../connect/connectedServicePoolSelection.js';
import { UsagePlanInsightsSchema } from './usagePlanInsights.js';
import { RPC_ERROR_CODES } from '../rpc/errors.js';
import { ActionExecuteFailureSchema } from '../actions/actionExecutionResult.js';
import { OperationUpdateRequiredV1Schema } from '../compat/operationUpdateRequiredV1.js';
import { PublicProfilePrivateFactsSchema, PublicProfilePrivateFieldCoverageSchema, PublicProfilePrivateAccountingFactsSchema } from '../account/publicProfileAccounting.js';

/** Usage refusals that require new authority before private evidence can be read. */
export function readUsageAuthorityRefusalCode(errorCode?: string) {
  switch (errorCode) {
    case 'denied':
    case 'permission_denied':
    case 'credential_scope_denied':
    case 'credential_origin_denied':
    case 'present_user_required':
    case 'provider-required':
    case 'not-eligible':
    case 'unauthorized':
    case 'forbidden':
    case 'team_authentication_required':
    case RPC_ERROR_CODES.FORBIDDEN:
    case RPC_ERROR_CODES.TEAM_AUTHENTICATION_REQUIRED:
      return errorCode;
    default:
      return null;
  }
}

export function canRetainUsageReadFailure(errorCode?: string): boolean {
  return readUsageAuthorityRefusalCode(errorCode) === null
    && !['ownership_unproven', 'stale_surface', 'cancelled', 'plugin_resource_context_unavailable',
      RPC_ERROR_CODES.TEAM_AUTHENTICATION_UNAVAILABLE].includes(errorCode ?? '');
}

function isUsageDetailSourceReadable(source: UsageQuerySourceState): boolean {
  return source.source === 'how_you_work' && ['available', 'partial', 'stale', 'pending'].includes(source.status)
    && canRetainUsageReadFailure(source.errorCode);
}

/** The producer record that supplies the accounting observation witness. */
export function readUsageOldestAccountingObservation(value: UsageAnalyticsQueryResponse) {
  let oldestSource: string | undefined;
  let oldestAtMs: number | undefined;
  for (const { source, status, asOfMs } of value.coverage?.sources ?? []) {
    if ((status === 'available' || status === 'partial') && asOfMs !== undefined
      && (oldestAtMs === undefined || asOfMs < oldestAtMs)) {
      oldestSource = source;
      oldestAtMs = asOfMs;
    }
  }
  return oldestSource !== undefined && oldestAtMs !== undefined ? { source: oldestSource, asOfMs: oldestAtMs } : undefined;
}

/** An accounting witness dates the producer's observation. */
export function resolveUsageAccountingAsOfMs(value: UsageAnalyticsQueryResponse): number | undefined {
  return readUsageOldestAccountingObservation(value)?.asOfMs;
}

/** Unbounded ranges and ranges without a valid preceding interval have no comparison. */
export function resolveUsageComparisonQuery(candidate: UsageQuery, period?: Readonly<{ startMs?: number; endMs?: number }>): UsageQuery | null {
  const query = normalizeUsageQuery(candidate);
  if (!query.includeComparison) return null;
  const { startMs, endMs } = period ?? query.period;
  if (startMs === undefined || endMs === undefined || endMs <= startMs) return null;
  const previousStart = startMs - (endMs - startMs);
  if (previousStart < 0) return null;
  // Comparison consumers use token/money totals, including client price
  // overrides over the admitted contributions. They do not consume charts or
  // whole-Session message counts from this preceding population.
  return normalizeUsageQuery({ ...query, period: { startMs: previousStart, endMs: startMs },
    breakdown: [], includeSeries: false, includeInsights: false, includeActivity: false,
    includeLeaders: false, includeModelTimeline: false, includeEngineTimeline: undefined, includeMessageStats: false,
    includeSessionEvidence: false, includeTranscriptEvidence: false, includeWorkEvidence: false });
}

/** Source transport currentness is separate from accounting completeness. */
export const UsageQuerySourceStatusSchema = lazyZodSchema(() => z.enum([
  'available', 'stale', 'not_loaded', 'pending', 'error', 'unsupported', 'unknown', 'partial',
]));
const UsageWorkUnreadSessionsSchema = lazyZodSchema(() => {
  const count = z.optional(z.number().check(z.int(), z.positive()));
  return z.strictObject({ machine_unavailable: count, not_entitled: count, timed_out: count, failed: count });
});
export const UsageQuerySourceStateSchema = lazyZodSchema(() => z.strictObject({
  source: z.string().check(z.trim(), z.minLength(1)),
  status: UsageQuerySourceStatusSchema,
  asOfMs: z.optional(z.number().check(z.int(), z.nonnegative())),
  errorCode: z.optional(z.string().check(z.trim(), z.minLength(1))),
  details: ActionExecuteFailureSchema.shape.details,
  failureCause: ActionExecuteFailureSchema.shape.failureCause,
  updateRequired: z.optional(OperationUpdateRequiredV1Schema),
  /** Private Work read coverage, grouped by reason without Session identifiers. */
  unreadSessions: z.optional(UsageWorkUnreadSessionsSchema),
}));
export type UsageQuerySourceState = z.infer<typeof UsageQuerySourceStateSchema>;

/** Pool membership is an Account projection, separate from unique B account/window facts. */
export const UsageQueryPoolSnapshotSchema: z.ZodMiniObject<{
    group: typeof QualifiedConnectedAccountGroupRefSchema;
    memberAccountIds: z.ZodMiniArray<z.ZodMiniString<string>>;
    borrowedMemberAccountIds: z.ZodMiniOptional<z.ZodMiniArray<z.ZodMiniString<string>>>;
    quotaRefusals: z.ZodMiniOptional<z.ZodMiniArray<z.ZodMiniObject<{ accountId: z.ZodMiniString<string>; untilMs: z.ZodMiniNumber<number> }, z.core.$strict>>>;
    activeAccountId: z.ZodMiniNullable<z.ZodMiniString<string>>;
    selection: z.ZodMiniObject<(ReturnType<typeof z.extend<ReturnType<typeof z.omit<typeof UsageQuerySourceStateSchema, { source: true }>>, {
        machineId: z.ZodMiniOptional<z.ZodMiniString<string>>;
        value: z.ZodMiniOptional<typeof ConnectedServicePoolSelectionGetResponseV1Schema>;
    }>>)['shape'], z.core.$strict>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  group: QualifiedConnectedAccountGroupRefSchema,
  memberAccountIds: z.array(z.string().check(z.trim(), z.minLength(1))),
  borrowedMemberAccountIds: z.optional(z.array(z.string().check(z.trim(), z.minLength(1)))),
  /** The pool's own accounts that the vendor refuses, and until when. */
  quotaRefusals: z.optional(z.array(z.strictObject({
    accountId: z.string().check(z.trim(), z.minLength(1)),
    untilMs: z.number().check(z.int(), z.nonnegative()),
  }))),
  activeAccountId: z.nullable(z.string().check(z.trim(), z.minLength(1))),
  selection: (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(z.omit(UsageQuerySourceStateSchema, { source: true }), {
    machineId: z.optional(z.string().check(z.trim(), z.minLength(1))),
    value: z.optional(ConnectedServicePoolSelectionGetResponseV1Schema),
  })),
}).check(z.superRefine((pool, context) => {
  const value = pool.selection.value;
  if (value && !['available', 'stale'].includes(pool.selection.status)) {
    context.addIssue({ code: 'custom', path: ['selection'], message: 'Unavailable selector cannot disclose retained decisions' });
  }
  if (value && 'group' in value && !sameStrictJsonValue(value.group, pool.group)) {
    context.addIssue({ code: 'custom', path: ['selection'], message: 'Selector must identify its qualified pool' });
  }
})));
export type UsageQueryPoolSnapshot = z.infer<typeof UsageQueryPoolSnapshotSchema>;
export type UsagePoolSourceSnapshot = Readonly<{ query: UsageQuery; value: readonly UsageQueryPoolSnapshot[] }>;

export function readBoundedAccountingPeriod(value: UsageAnalyticsQueryResponse | undefined) {
  const range = value?.coverage?.range;
  return range?.startMs !== undefined && range.endMs !== undefined
    ? { startMs: range.startMs, endMs: range.endMs } : undefined;
}

export function readWitnessedUsageComparisonPeriod(accounting: UsageAnalyticsQueryResponse | undefined,
  coachPeriod: Readonly<{ startMs: number; endMs: number }> | undefined) {
  return readBoundedAccountingPeriod(accounting) ?? coachPeriod ?? accounting?.coverage?.range;
}

export const USAGE_QUERY_EVIDENCE_SECTIONS = ['work', 'workSessionDetail', 'howYouWork', 'coach'] as const;

function readMergedLinkFacts({ outcomes, ...facts }: UsageMergedOutcomeSummary) {
  return { ...facts, outcomes: outcomes.map(({ key, mergedAtMs }) => ({ key, mergedAtMs })) };
}

const UsagePoolHeadlineSchema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('member_count'), accountCount: z.number().check(z.int(), z.minimum(2)) }),
  z.strictObject({ kind: z.literal('available'), accountCount: z.number().check(z.int(), z.minimum(2)),
    service: QualifiedConnectedAccountGroupRefSchema.shape.service, windowLabel: z.string(),
    remainingFraction: z.number().check(z.minimum(0), z.maximum(1)),
    segments: z.array(z.strictObject({ accountId: z.string(), meterId: z.string() })) }),
]));

const UsageSharedQuotaSchema = lazyZodSchema(() => z.strictObject({
  resourceId: z.string().check(z.minLength(1)),
  service: asProtocolZod(QualifiedConnectedAccountServiceRefSchema),
  windows: z.array(TeamCredentialQuotaWindowV4Schema).check(z.minLength(1)),
  freshness: z.optional(z.strictObject({ capturedAtMs: z.number().check(z.int(), z.nonnegative()),
    staleAfterMs: z.number().check(z.int(), z.positive()) })),
}));
export type UsageSharedQuota = z.infer<typeof UsageSharedQuotaSchema>;

export function hasUsageSharedQuotaSessionScope(query: UsageQuery): query is UsageQuery & { session: NonNullable<UsageQuery['session']> } {
  return query.includeQuota !== false && query.session !== null && query.session.length > 0
    && query.population !== 'public_eligible_personal';
}

export const UsageQueryResultSliceSchema = lazyZodSchema(() => z.strictObject({
  key: z.string().check(z.minLength(1)),
  requestedQuery: UsageQuerySchema,
  shownQuery: UsageQuerySchema,
  accounting: z.optional(UsageQueryAccountingSchema),
  /** Actual observation witnesses retained by the local Resource, distinct from requested coverage. */
  accountingObservationRange: z.optional(z.strictObject({ startMs: z.number().check(z.int(), z.nonnegative()),
    endMs: z.number().check(z.int(), z.nonnegative()) })),
  costFactTotals: z.optional(z.array(UsageCostFactTotalSchema)),
  quota: z.optional(z.array(ConnectedServiceQuotaGetResultV1Schema)),
  sharedQuota: z.optional(z.array(UsageSharedQuotaSchema)),
  pools: z.optional(z.array(UsageQueryPoolSnapshotSchema)),
  pooledHeadline: z.optional(UsagePoolHeadlineSchema),
  planInsights: z.optional(UsagePlanInsightsSchema),
  comparison: z.optional(z.strictObject({ query: UsageQuerySchema, accounting: z.optional(UsageQueryAccountingSchema),
    costFactTotals: z.optional(z.array(UsageCostFactTotalSchema)),
    source: UsageQuerySourceStateSchema })),
  work: z.optional(UsageWorkProjectionSchema),
  workSummary: z.optional(UsageWorkSummarySchema),
  mergedOutcomes: z.optional(UsageMergedOutcomeSummarySchema),
  /** Profile preparation keeps bounded public facts, never its private Work and interval models. */
  publicProfileEvidence: z.optional(z.strictObject({
    facts: PublicProfilePrivateFactsSchema,
    fieldCoverage: PublicProfilePrivateFieldCoverageSchema,
    accountingFacts: z.optional(PublicProfilePrivateAccountingFactsSchema),
    lenses: z.array(z.strictObject({ execution: z.enum(['happier', 'outside']), facts: PublicProfilePrivateFactsSchema,
      accountingFacts: z.optional(PublicProfilePrivateAccountingFactsSchema) })),
  })),
  howYouWork: z.optional(UsageHowYouWorkSchema),
  coach: z.optional(UsageCoachEvaluationSchema),
  /** Delivery omissions are distinct from acquisition/source currentness. */
  incomplete: z.optional(z.strictObject({
    reason: z.literal('response_size_limit'),
    /** Work includes its Session detail and dependent merged-outcome summary. */
    omittedSections: z.array(z.enum(USAGE_QUERY_EVIDENCE_SECTIONS)).check(z.minLength(1), z.refine(sections => new Set(sections).size === sections.length)),
    recovery: z.literal('narrow_query'),
  })),
  sources: z.array(UsageQuerySourceStateSchema),
  pending: z.boolean(),
}).check(z.superRefine((slice, context) => {
  const omissions = slice.incomplete?.omittedSections ?? [];
  const compactWork = omissions.includes('workSessionDetail');
  const contributions = slice.accounting?.contributions;
  const work = slice.work;
  const compactWorkInputs = work && slice.accounting && contributions === undefined
    && work.allocations.length === 0 && work.branchAllocations.length === 0;
  const completeWorkInputs = work && contributions && new Set(contributions.map(row => row.id)).size === contributions.length
    && [work.allocations, work.branchAllocations].every(rows => rows.length === contributions.length
      && rows.every((row, index) => row.contributionId === contributions[index]!.id));
  for (const section of omissions) {
    if (section === 'workSessionDetail') {
      if (!compactWorkInputs || omissions.includes('work')) {
        context.addIssue({ code: 'custom', path: ['incomplete'], message: 'Omitted Work Session detail requires only Work links and summaries' });
      }
      continue;
    }
    if (slice[section] !== undefined || section === 'work' && (slice.mergedOutcomes !== undefined || slice.accounting?.contributions !== undefined)) {
      context.addIssue({ code: 'custom', path: ['incomplete'], message: 'Omitted evidence must not be presented as complete delivered facts' });
    }
  }
  if (slice.key !== getUsageQueryKey(slice.requestedQuery)) {
    context.addIssue({ code: 'custom', path: ['key'], message: 'Result key must identify the requested query' });
  }
  if (!slice.requestedQuery.includeAccounting && (slice.accounting || slice.comparison || slice.costFactTotals || slice.work || slice.workSummary || slice.mergedOutcomes || slice.howYouWork || slice.coach || slice.publicProfileEvidence)) {
    context.addIssue({ code: 'custom', path: ['accounting'], message: 'Quota-only demand cannot disclose accounting or Session evidence' });
  }
  // An Action snapshot names exactly what it queried. Previous-period display
  // belongs to the retained Resource consumer, never relabelled Action facts.
  if (getUsageQueryKey(slice.shownQuery) !== slice.key) {
    context.addIssue({ code: 'custom', path: ['shownQuery'], message: 'Shown facts must identify the queried slice' });
  }
  if (slice.costFactTotals && (!slice.accounting || !sameStrictJsonValue(
    slice.costFactTotals, projectUsageCostFactTotals(slice.accounting.costFacts ?? [])))) {
    context.addIssue({ code: 'custom', path: ['costFactTotals'], message: 'Money totals must preserve the exact admitted accounting and source provenance' });
  }
  if (slice.comparison?.costFactTotals && (!slice.comparison.accounting || !sameStrictJsonValue(
    slice.comparison.costFactTotals, projectUsageCostFactTotals(slice.comparison.accounting.costFacts ?? [])))) {
    context.addIssue({ code: 'custom', path: ['comparison', 'costFactTotals'], message: 'Comparison money totals must preserve their admitted accounting and source provenance' });
  }
  // Retained private evidence and its calendar can have an older read window
  // during progression. Accounting comparisons belong to the witnessed A window.
  const accountingPeriod = 'relative' in slice.shownQuery.period
    ? readWitnessedUsageComparisonPeriod(slice.accounting, slice.coach?.period)
    : slice.shownQuery.period;
  if (slice.comparison) {
    const expected = resolveUsageComparisonQuery(slice.requestedQuery, accountingPeriod);
    if (!expected || getUsageQueryKey(slice.comparison.query) !== getUsageQueryKey(expected)) {
      context.addIssue({ code: 'custom', path: ['comparison', 'query'], message: 'Comparison must identify the exact preceding range' });
    }
  }
  if (work && (!slice.requestedQuery.includeWorkEvidence || !compactWork && !completeWorkInputs)) {
    context.addIssue({ code: 'custom', path: ['work'], message: 'Work must conserve the exact admitted contributions' });
  }
  if ((slice.quota || slice.sharedQuota) && !slice.sources.some(source => source.source === 'quota' && ['available', 'partial', 'stale'].includes(source.status))) {
    context.addIssue({ code: 'custom', path: ['quota'], message: 'Unavailable allowance cannot disclose protected facts' });
  }
  if (slice.sharedQuota && !hasUsageSharedQuotaSessionScope(slice.shownQuery)) {
    context.addIssue({ code: 'custom', path: ['sharedQuota'], message: 'Shared allowance requires private Session scope' });
  }
  if (slice.planInsights?.accounts.some(account => !slice.quota?.some(read => sameStrictJsonValue(read.source, account.source)))) {
    context.addIssue({ code: 'custom', path: ['planInsights', 'accounts'], message: 'Plan facts must identify an admitted qualified allowance account' });
  }
  const week = slice.planInsights?.recordedWeek;
  const witnessedPeriod = 'relative' in slice.shownQuery.period
    ? slice.coach?.period ?? accountingPeriod
    : slice.shownQuery.period;
  const pullRequestsRead = slice.workSummary?.pullRequestsRead === true;
  if (!pullRequestsRead && (slice.workSummary?.mergedPrCount !== undefined || slice.workSummary?.mergedSessionCount !== undefined
    || slice.workSummary?.mergedInPeriodCount !== undefined)) {
    context.addIssue({ code: 'custom', path: ['workSummary'], message: 'Exact merged counts require admitted PR coverage' });
  }
  const readableWorkSource = slice.sources.find(source => source.source === 'work'
    && ['available', 'partial', 'stale', 'pending'].includes(source.status));
  if (slice.mergedOutcomes) {
    const mergedPeriod = resolveUsageMergedOutcomePeriod(witnessedPeriod, readableWorkSource?.asOfMs);
    const expected = work && mergedPeriod && readableWorkSource
      && (compactWork ? compactWorkInputs : completeWorkInputs)
      ? summarizeUsageMergedOutcomes({ work, contributions: contributions ?? [], period: mergedPeriod,
        timeZoneOffsetMinutes: slice.shownQuery.timeZoneOffsetMinutes, pullRequestsRead })
      : undefined;
    // Session detail is needed to reconstruct Agent attribution. The other
    // summary facts still have their exact admitted PR witnesses.
    const conforms = expected && (compactWork
      ? sameStrictJsonValue(readMergedLinkFacts(slice.mergedOutcomes), readMergedLinkFacts(expected))
      : sameStrictJsonValue(slice.mergedOutcomes, expected));
    if (!conforms) {
      context.addIssue({ code: 'custom', path: ['mergedOutcomes'], message: 'Merged outcomes must preserve the admitted Work, period and calendar' });
    }
  }
  if (week?.status === 'available' && (!slice.accounting?.activity
    || week.startMs !== accountingPeriod?.startMs || week.endMs !== accountingPeriod?.endMs
    || week.timeZoneOffsetMinutes !== slice.shownQuery.timeZoneOffsetMinutes)) {
    context.addIssue({ code: 'custom', path: ['planInsights', 'recordedWeek'], message: 'Recorded week must preserve admitted accounting period and calendar' });
  }
  if ((slice.work?.outcomes.length || slice.work?.branches.length || slice.work?.allocations.some(row => row.evidence.length > 0)
    || slice.work?.branchAllocations.some(row => row.evidence.length > 0)) && !readableWorkSource) {
    context.addIssue({ code: 'custom', path: ['work'], message: 'Unavailable Work sources cannot disclose private evidence' });
  }
  const intervals = slice.howYouWork?.intervals;
  // A pending or ordinarily failed detail replacement may carry the same
  // rolling query's witnessed window while accounting has already advanced.
  const retainedDetailPeriod = intervals && 'relative' in slice.shownQuery.period
    && witnessedPeriod?.endMs !== undefined && intervals.period.endMs < witnessedPeriod.endMs
    && intervals.period.startMs === (resolveUsageQueryPeriod(slice.shownQuery, intervals.period.endMs).startMs ?? 0)
    && slice.sources.some(source => (source.status === 'pending' || (source.status === 'stale' && source.errorCode !== undefined))
      && isUsageDetailSourceReadable(source) && source.asOfMs !== undefined && intervals.period.endMs <= source.asOfMs)
    ? intervals.period : undefined;
  const detailPeriod = retainedDetailPeriod ?? witnessedPeriod;
  if (intervals && (intervals.timeZoneOffsetMinutes !== slice.shownQuery.timeZoneOffsetMinutes
    || (detailPeriod?.startMs !== undefined && intervals.period.startMs !== detailPeriod.startMs)
    || (detailPeriod?.endMs !== undefined && intervals.period.endMs !== detailPeriod.endMs))) {
    context.addIssue({ code: 'custom', path: ['howYouWork'], message: 'Intervals must identify the shown period and calendar' });
  }
  if (intervals && !slice.sources.some(isUsageDetailSourceReadable)) {
    context.addIssue({ code: 'custom', path: ['howYouWork'], message: 'Unavailable detail cannot disclose private intervals' });
  }
  const agentCalendar = slice.howYouWork?.agentCalendar;
  const calendarPeriod = retainedDetailPeriod?.endMs === agentCalendar?.period.endMs
    ? detailPeriod : witnessedPeriod;
  const calendarRequestedPeriod = agentCalendar && resolveUsageQueryPeriod(slice.shownQuery,
    calendarPeriod?.endMs ?? agentCalendar.period.endMs);
  if (agentCalendar && (agentCalendar.timeZoneOffsetMinutes !== slice.shownQuery.timeZoneOffsetMinutes
    || agentCalendar.period.startMs > agentCalendar.period.endMs
    || calendarRequestedPeriod?.startMs !== undefined && calendarPeriod?.startMs !== undefined && agentCalendar.period.startMs !== calendarPeriod.startMs
    || calendarPeriod?.endMs !== undefined && agentCalendar.period.endMs !== calendarPeriod.endMs)) {
    context.addIssue({ code: 'custom', path: ['howYouWork', 'agentCalendar'], message: 'Agent calendar must identify the shown period and fixed offset' });
  }
  if (slice.coach && (slice.coach.queryKey !== slice.key
    || (slice.shownQuery.period.startMs !== undefined && slice.coach.period.startMs !== slice.shownQuery.period.startMs)
    || (slice.shownQuery.period.endMs !== undefined && slice.coach.period.endMs !== slice.shownQuery.period.endMs))) {
    context.addIssue({ code: 'custom', path: ['coach'], message: 'Coach must identify the exact admitted query period' });
  }
  // Accounting and plan readings carry their own admission; every other evidence comes from Session detail.
  if (slice.coach?.findings.some(finding => finding.evidence.some(evidence => evidence.kind !== 'accounting' && evidence.kind !== 'plan'))
    && !slice.sources.some(isUsageDetailSourceReadable)) {
    context.addIssue({ code: 'custom', path: ['coach'], message: 'Unavailable detail cannot disclose private Coach evidence' });
  }
})));
export type UsageQueryResultSlice = z.infer<typeof UsageQueryResultSliceSchema>;

export const UsageQueryBatchResultSchema: z.ZodMiniObject<{
    v: z.ZodMiniLiteral<1>;
    results: z.ZodMiniArray<typeof UsageQueryResultSliceSchema>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  v: z.literal(1),
  results: z.array(UsageQueryResultSliceSchema),
}).check(z.superRefine((batch, context) => {
  const keys = new Set<string>();
  batch.results.forEach((slice, index) => {
    if (keys.has(slice.key)) context.addIssue({ code: 'custom', path: ['results', index, 'key'], message: 'Duplicate query slice' });
    keys.add(slice.key);
  });
})));
export type UsageQueryBatchResult = z.infer<typeof UsageQueryBatchResultSchema>;


type EvidenceSection = NonNullable<UsageQueryResultSlice['incomplete']>['omittedSections'][number];
type EvidenceOmission = { index: number; section: EvidenceSection; bodyBytes: number };
const bytes = (value: unknown) => measureSerializedValidatedStrictPluginJsonUtf8Bytes(value, 'usageQueryDelivery');
type Accounting = NonNullable<UsageQueryResultSlice['accounting']>;
type SourceGroup = NonNullable<NonNullable<Accounting['coverage']>['sourceSummary']>['groups'][number];

function projectAccounting(value: Accounting, includeRows: boolean, summaryDelivery = false): Accounting {
  const { priceCatalog: _catalog, contributions, sessionIds, sessionMembership, ...facts } = value;
  // These are Resource repricing/calendar operands, not additional Action facts.
  // A broad agent read needs the admitted totals, not a second copy of every
  // hourly cell and its tariff population. Selected Session reads retain detail.
  if (summaryDelivery && facts.summary) {
    const { pricing: _pricing, rankedPricing: _ranked, accountingCalendar: _calendar, ...summary } = facts.summary;
    facts.summary = summary;
  }
  const coverage = facts.coverage;
  if (summaryDelivery && coverage && !coverage.sourceSummary) {
    const groups = new Map<string, SourceGroup>();
    for (const row of coverage.sources) {
      const key = JSON.stringify([row.path, row.status, row.captureKind]);
      const group = groups.get(key);
      if (group) {
        group.sourceCount++;
        group.eventCount += row.eventCount;
      } else {
        groups.set(key, { path: row.path, status: row.status,
          ...(row.captureKind === undefined ? {} : { captureKind: row.captureKind }),
          sourceCount: 1, eventCount: row.eventCount });
      }
    }
    facts.coverage = { ...coverage, sources: [], sourceSummary: {
      sourceCount: coverage.sources.length, groups: [...groups.values()],
    } };
  }
  // Work conserves these exact rows. Summary/comparison facts do not need them.
  return { ...facts,
    ...(!summaryDelivery && sessionIds !== undefined ? { sessionIds } : {}),
    ...(!summaryDelivery && sessionMembership !== undefined ? { sessionMembership } : {}),
    ...(includeRows && contributions !== undefined ? { contributions } : {}),
  };
}

/** A comparison that only Coach dates leaves with it: without that period nobody can check its range. */
export function withoutUsageCoach({ coach: _coach, ...slice }: UsageQueryResultSlice): UsageQueryResultSlice {
  if (!('relative' in slice.shownQuery.period) || readBoundedAccountingPeriod(slice.accounting)) return slice;
  const { comparison: _comparison, ...facts } = slice;
  return facts;
}

function omitEvidence(slice: UsageQueryResultSlice, section: EvidenceSection): UsageQueryResultSlice {
  const incomplete = { reason: 'response_size_limit' as const, recovery: 'narrow_query' as const,
    omittedSections: [
      ...(slice.incomplete?.omittedSections ?? []).filter(previous => section !== 'work' || previous !== 'workSessionDetail'),
      section,
    ] };
  if (section === 'workSessionDetail' && slice.work) {
    return { ...slice, work: { ...slice.work, allocations: [], branchAllocations: [] },
      ...(slice.accounting ? { accounting: projectAccounting(slice.accounting, false) } : {}), incomplete };
  }
  if (section === 'work') {
    const { work: _work, mergedOutcomes: _merged, ...facts } = slice;
    return { ...facts, ...(slice.accounting ? { accounting: projectAccounting(slice.accounting, false) } : {}), incomplete };
  }
  if (section === 'howYouWork') {
    const { howYouWork: _detail, ...facts } = slice;
    return { ...facts, incomplete };
  }
  if (section === 'coach') {
    return { ...withoutUsageCoach(slice), incomplete };
  }
  throw new Error(`Cannot omit Usage evidence section: ${section}`);
}

/** Keep exact framing while each potentially omitted body is measured separately once. */
function projectMeasurementSkeleton(slice: UsageQueryResultSlice): unknown {
  return { ...slice,
    ...(slice.work === undefined ? {} : {
      work: { allocations: null, branchAllocations: null, outcomes: null, branches: null },
      ...(slice.mergedOutcomes === undefined ? {} : { mergedOutcomes: null }),
      ...(slice.accounting?.contributions === undefined ? {} : {
        accounting: { ...slice.accounting, contributions: null },
      }),
    }),
    ...(slice.howYouWork === undefined ? {} : { howYouWork: null }),
    ...(slice.coach === undefined ? {} : { coach: null }),
  };
}

function applyOmission(slices: UsageQueryResultSlice[], { index, section, bodyBytes }: EvidenceOmission): number {
  const previous = slices[index]!;
  const next = omitEvidence(previous, section);
  slices[index] = next;
  return bytes(projectMeasurementSkeleton(next)) - bytes(projectMeasurementSkeleton(previous)) - bodyBytes;
}

function omitDetailUntilFit(
  slices: UsageQueryResultSlice[], detail: readonly EvidenceOmission[], serializedBytes: number,
): number {
  for (const omission of detail) {
    if (serializedBytes <= EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES) break;
    if (omission.section === 'workSessionDetail' && !slices[omission.index]!.work) continue;
    serializedBytes += applyOmission(slices, omission);
  }
  return serializedBytes;
}

/**
 * Action read projection, not a transport fallback. Keep the rich admitted read
 * for Resources/exports. Only evidence that cannot fit the existing complete
 * Action envelope is omitted, explicitly, with caller-driven narrower recovery.
 * Agent/MCP broad reads select summary delivery for their smaller tool budgets.
 */
export function projectUsageQueryDelivery(batch: UsageQueryBatchResult, surface?: 'agent' | 'mcp'): UsageQueryBatchResult {
  const result = { ...batch, results: batch.results.map(original => {
    let slice = original;
    const sessions = slice.requestedQuery.session;
    const summary = Boolean(surface) && !(typeof sessions === 'string' || sessions?.length === 1);
    // Agent tools have their own smaller delivery budgets (Pi: 50 KiB tool,
    // 1 MiB bridge). Broad reads deliver conserved summary facts, not event
    // bodies. One selected Session is the existing detail/recovery front door.
    if (summary) {
      for (const section of ['work', 'howYouWork'] as const) {
        if (slice[section] !== undefined) slice = omitEvidence(slice, section);
      }
    }
    return { ...slice,
      ...(slice.accounting ? { accounting: projectAccounting(slice.accounting, slice.work !== undefined, summary) } : {}),
      ...(slice.comparison?.accounting ? { comparison: { ...slice.comparison,
        accounting: projectAccounting(slice.comparison.accounting, false, summary) } } : {}),
    };
  }) };
  const nullBytes = bytes(null);
  const emptyArrayBytes = bytes([]);
  const detail: EvidenceOmission[] = [];
  const links: (EvidenceOmission & { sessionBodyBytes: number })[] = [];
  let fullBodyBytes = 0;
  for (const [index, slice] of result.results.entries()) {
    const { work } = slice;
    if (work) {
      const contributionBytes = slice.accounting?.contributions === undefined
        ? 0 : bytes(slice.accounting.contributions) - nullBytes;
      const sessionBytes = bytes(work.allocations) + bytes(work.branchAllocations) - 2 * emptyArrayBytes + contributionBytes;
      const linkedBytes = bytes(work.outcomes) + bytes(work.branches) - 2 * nullBytes
        + 2 * (emptyArrayBytes - nullBytes)
        + (slice.mergedOutcomes === undefined ? 0 : bytes(slice.mergedOutcomes) - nullBytes);
      if (!slice.incomplete?.omittedSections.includes('workSessionDetail')) {
        detail.push({ index, section: 'workSessionDetail', bodyBytes: sessionBytes });
      }
      links.push({ index, section: 'work', bodyBytes: linkedBytes, sessionBodyBytes: sessionBytes });
      fullBodyBytes += sessionBytes + linkedBytes;
    }
    for (const section of ['howYouWork', 'coach'] as const) {
      if (slice[section] === undefined) continue;
      const bodyBytes = bytes(slice[section]) - nullBytes;
      detail.push({ index, section, bodyBytes });
      fullBodyBytes += bodyBytes;
    }
  }
  let serializedBytes = measureExternalActionResultResponseEnvelopeUtf8BytesV1({ ...result,
    results: result.results.map(projectMeasurementSkeleton),
  }) + fullBodyBytes;
  if (serializedBytes <= EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES) return result;
  // Omit per-Session Work detail across the reply, largest first, before dropping any Work link list.
  detail.sort((a, b) => b.bodyBytes - a.bodyBytes);
  const compact = [...result.results];
  let compactBytes = omitDetailUntilFit(compact, detail, serializedBytes);
  if (compactBytes <= EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES) return { ...result, results: compact };

  // If compact Work still cannot fit, drop the largest linked body from both
  // projections. Spend optional omissions only against the surviving linked
  // rows. The original projection can keep a small sibling's complete answer.
  for (const omission of links.sort((a, b) => b.bodyBytes - a.bodyBytes)) {
    compactBytes += applyOmission(compact, omission);
    serializedBytes += applyOmission(result.results, { ...omission, bodyBytes: omission.bodyBytes + omission.sessionBodyBytes });
    if (compactBytes <= EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES) {
      omitDetailUntilFit(result.results, detail, serializedBytes);
      return result;
    }
  }
  // If summary facts alone exceed the envelope, the existing transport owner
  // still refuses it. No cap bypass, fabricated zero, or silent truncation.
  return { ...result, results: compact };
}
