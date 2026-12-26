import { ACP_USAGE_UPDATE_SOURCE } from '@happier-dev/agent-session-host/runtimeUsageObservation';
import { areSameAgentRoutingIdentity } from '@happier-dev/agents/runtime/identity/routing';
import { estimateUsageModelCost } from '@happier-dev/protocol/usage/usageCost';
import { resolveUsageTokenCategories } from '@happier-dev/protocol/usage/usageTokenCategories';
import { UsageObservationTokensSchema, type UsageObservationTokens, type UsageAccountingCoverageReason, type UsageAnalyticsTokens } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { readUsageMoney, subtractUsageMoney, transferUsageMoney, usageMoneyFromNumber, usageMoneyToNumber, withUsageMoney, type ExactUsageMoney } from '@happier-dev/protocol/usage/usageMoney';
import { addUsageMeasuredTokens, projectDeclaredUsageMeasuredTokens, resolveUsageMeasuredTokens, sumKnownUsageTokenParts } from '@happier-dev/protocol/usage/usageAggregation';
import { addUsageCost, addUsageTokens, createEmptyUsageCost, createEmptyUsageTokens, subtractUsageCost, subtractUsageTokens, usageHasAnyValue } from '../usageMetrics';
import type { ResolvedScopedUsageContributions, ScopedUsageContribution, ScopedUsageEventRow } from './resolveScopedUsageContributions';
import { isScopedUsageTurnDelta, readKeyedUsageThread, readScopedUsageAccountingEvidence } from './scopedUsageEventRow';
import { usageRetentionBoundaryScope } from '../usageRetentionBoundary';
import type { UsageSessionMembership } from './usageQueryFilters';
import { withoutRepeatedUsageSums } from './withoutRepeatedUsageSums';
import { readUsageSum, usageSumReplyKey, usageSumReplyKeys } from '../usageSum';
import { comparableScopedUsageCost, createScopedUsageCheckpointCost, scopedReportedUsageCostKind } from './scopedUsageCheckpointCost';
import { resolveUsageCostFacts, vendorApiEquivalentUsageCostSource } from '@happier-dev/protocol/usage/usageCostFacts';

function scopedUsageInferenceId(row: ScopedUsageEventRow): string | undefined {
    if (!isScopedUsageTurnDelta(row)) return undefined;
    const evidence = row.accountingEvidence ?? readScopedUsageAccountingEvidence(row);
    return evidence?.accounting?.inferenceId;
}

function contribution(row: ScopedUsageEventRow, tokens: UsageAnalyticsTokens = row.tokens, cost = row.cost,
    contributingEventIds: readonly string[] = [row.id]): ScopedUsageContribution {
    const { accounting } = readScopedUsageAccountingEvidence(row);
    return { ...row, tokens: tokens.measured ? tokens : projectDeclaredUsageMeasuredTokens(tokens, accounting), cost, contributingEventIds };
}

function usageMeasurementCost(cost: UsageMeasurements['cost']): UsageMeasurements['cost'] {
    if (cost.estimatedUsd === null && (cost.costSource !== 'pricing_estimate' || !cost.breakdown)) return cost;
    return { ...cost, estimatedUsd: null,
        breakdown: cost.costSource === 'pricing_estimate' ? undefined : cost.breakdown };
}

/** Derived amounts follow the admitted share of this source's own increment. */
function withAdmittedUsageEstimate(row: ScopedUsageEventRow, own: UsageMeasurements, tokens: UsageMeasurements['tokens'],
    measured: UsageMeasurements['cost'], keepTokenlessExact = false): UsageMeasurements['cost'] {
    const { estimatedUsd, breakdown, costSource } = own.cost;
    if (estimatedUsd === null && (costSource !== 'pricing_estimate' || !breakdown)) return measured;
    const accounting = row.accountingEvidence?.accounting;
    const tokenParts = (value: UsageMeasurements['tokens']) => sumKnownUsageTokenParts({
        ...value,
        ...(row.tokens.input !== null && accounting?.inputIncludesCache !== false ? { cacheRead: null, cacheWrite: null } : {}),
        ...(row.tokens.output !== null && accounting?.outputIncludesReasoning !== false ? { reasoning: null } : {}),
    });
    // Use the same basis for both operands. An explicit aggregate zero is evidence.
    const sourceTokens = own.tokens.measured?.total ?? own.tokens.total ?? tokenParts(own.tokens);
    const admittedTokens = tokens.measured?.total ?? (own.tokens.total === null ? tokenParts(tokens) : tokens.total);
    // A settled provider estimate can be the only measurement of an exact fact.
    // A measured zero token increment still allocates no derived money.
    const share = sourceTokens === null && keepTokenlessExact ? 1
        : sourceTokens && admittedTokens ? Math.min(1, admittedTokens / sourceTokens) : 0;
    if (share === 0) return measured;

    const scale = (value: number, object: object, field: string) => share === 1
        ? readUsageMoney(object, field, value)
        : usageMoneyFromNumber(value * share);
    const estimate = estimatedUsd === null ? null : scale(estimatedUsd, own.cost, 'estimatedUsd');
    const result = estimate === null ? { ...measured }
        : withUsageMoney({ ...measured, estimatedUsd: usageMoneyToNumber(estimate) }, { estimatedUsd: estimate });
    if (breakdown && costSource === 'pricing_estimate') {
        const parts = Object.fromEntries(Object.entries(breakdown).map(([key, value]) => [key, scale(value, breakdown, key)]));
        result.breakdown = withUsageMoney(Object.fromEntries(Object.entries(parts)
            .map(([key, value]) => [key, usageMoneyToNumber(value)])), parts);
    }
    return result;
}

/** A missing category is no new counter reading, so retain its last measured baseline. */
function retainSnapshotMeasurements(row: ScopedUsageEventRow, previous?: ScopedUsageEventRow): ScopedUsageEventRow {
    if (!previous) return row;
    const previousCost = comparableScopedUsageCost(row.cost, previous.cost);
    return { ...row, tokens: {
        input: row.tokens.input ?? previous.tokens.input,
        output: row.tokens.output ?? previous.tokens.output,
        reasoning: row.tokens.reasoning ?? previous.tokens.reasoning,
        cacheRead: row.tokens.cacheRead ?? previous.tokens.cacheRead,
        cacheWrite: row.tokens.cacheWrite ?? previous.tokens.cacheWrite,
        total: row.tokens.total ?? previous.tokens.total,
    }, cost: { ...row.cost,
        reportedUsd: row.cost.reportedUsd ?? previousCost?.reportedUsd ?? null,
        estimatedUsd: row.cost.estimatedUsd ?? previousCost?.estimatedUsd ?? null,
        invoiceUsd: row.cost.invoiceUsd ?? previousCost?.invoiceUsd ?? null,
        breakdown: row.cost.breakdown || previousCost?.breakdown
            ? { ...previousCost?.breakdown, ...row.cost.breakdown } : undefined,
    } };
}

function measureUsageCheckpoint(row: ScopedUsageEventRow, snapshot: ScopedUsageEventRow): UsageAnalyticsTokens {
    return projectDeclaredUsageMeasuredTokens({ ...snapshot.tokens, total: row.tokens.total }, row.accountingEvidence?.accounting);
}

type UsageDiagnostic = Readonly<{
    row: ScopedUsageEventRow;
    reasons: Set<UsageAccountingCoverageReason>;
}>;

function createUsageDiagnostics() {
    const diagnostics = new Map<string, UsageDiagnostic>();
    return {
        note(row: ScopedUsageEventRow, reason: UsageAccountingCoverageReason) {
            let diagnostic = diagnostics.get(row.id);
            if (!diagnostic) {
                diagnostic = { row, reasons: new Set() };
                diagnostics.set(row.id, diagnostic);
            }
            diagnostic.reasons.add(reason);
        },
        apply(rows: ScopedUsageContribution[], ranks: ReadonlyMap<string, number>) {
            const marked = new Set<string>();
            for (const row of rows) {
                const diagnostic = diagnostics.get(row.id);
                if (!diagnostic) continue;
                row.coverageReasons = [...diagnostic.reasons];
                marked.add(row.id);
            }
            for (const [id, { row, reasons }] of diagnostics) {
                if (marked.has(id)) continue;
                const carrier = contribution({
                    ...row, requestCount: 0, contextUsedTokens: null, contextWindowTokens: null,
                }, createEmptyUsageTokens(), createEmptyUsageCost(row.cost.currency), []);
                rows.push({ ...carrier, coverageReasons: [...reasons] });
            }
            if (rows.length > 1 && diagnostics.size > marked.size) {
                rows.sort((left, right) => ranks.get(left.id)! - ranks.get(right.id)!);
            }
        },
    };
}

type UsageDiagnostics = ReturnType<typeof createUsageDiagnostics>;

function resolveUsagePopulation(rows: ScopedUsageContribution[], diagnostics: UsageDiagnostics,
    ranks: ReadonlyMap<string, number>): ResolvedScopedUsageContributions {
    diagnostics.apply(rows, ranks);
    const coverageReasons = [...new Set(rows.flatMap(row => row.coverageReasons ?? []))];
    return { totalContributions: rows, bucketAttributions: rows, coverageReasons };
}

function differsOnKnownMeasurements(left: UsageMeasurements, right: UsageMeasurements): boolean {
    const differs = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && a !== b;
    return tokenFacets.some(facet => differs(left.tokens[facet], right.tokens[facet]))
        || (left.cost.currency === right.cost.currency && (
            costFacets.some(facet => differs(left.cost[facet], right.cost[facet]))
            || Object.entries(left.cost.breakdown ?? {}).some(([key, value]) => differs(value, right.cost.breakdown?.[key]))
        ));
}

type ExactUsageFact = {
    amount: UsageSeries;
    modelId: ScopedUsageEventRow['modelId'];
    firstObservedIndex?: number;
    nativeCompletionEnd?: number;
};

function createExactUsageReplay(diagnostics: UsageDiagnostics, summedReplies: ReadonlySet<string>) {
    const observed = new Map<string, ExactUsageFact>();
    const newFact = (row: ScopedUsageEventRow): ExactUsageFact => ({
        amount: new UsageSeries(), modelId: row.modelId,
    });
    return (row: ScopedUsageEventRow) => {
        const identity = scopedUsageInferenceId(row);
        if (identity && summedReplies.has(usageSumReplyKey(identity))) {
            // A sum of the Agent's own history already counts this reply.
            return { identity, increment: emptyUsageMeasurements(row.cost.currency), first: false, increased: false };
        }
        const previousFact = identity ? observed.get(identity) : undefined;
        const fact = previousFact ?? newFact(row);
        if (!previousFact) {
            if (identity) observed.set(identity, fact);
            fact.amount.add(row);
            return { identity, fact, increment: row, first: true, increased: true };
        }
        const previous = fact.amount.read(row.cost.currency, scopedReportedUsageCostKind(row.cost));
        if (fact.modelId !== row.modelId || differsOnKnownMeasurements(row, previous)) {
            diagnostics.note(row, 'ambiguous_overlap');
        }
        const increment = admitThreadUsageIncrement(row, previous);
        const increased = retainsUncoveredMeasurement(increment, previous) || (increment.tokens.measured?.total ?? 0) > 0;
        if (increased) fact.amount.add(increment);
        return { identity, fact, increment, first: false, increased };
    };
}

function emptyUsageMeasurements(currency?: string): UsageMeasurements {
    return { tokens: createEmptyUsageTokens(), cost: createEmptyUsageCost(currency) };
}

function addUsageMeasurements(left: UsageMeasurements, right: UsageMeasurements): UsageMeasurements {
    return { tokens: addUsageMeasuredTokens(left.tokens, right.tokens), cost: addUsageCost(left.cost, right.cost) };
}

/** Checkpoints settle the token and derived-money increments of their own source. */
function createSameSourceUsageIncrements() {
    type Source = {
        previous?: ThreadUsageObservation;
        pending: UsageMeasurements;
        interval: UsageMeasurements;
        exact: Map<string, UsageSeries>;
    };
    const sources = new Map<string | null, Source>();
    function source(row: ScopedUsageEventRow): Source {
        const path = row.accountingEvidence?.accounting?.path ?? row.source;
        const existing = sources.get(path);
        if (existing) return existing;
        const empty = emptyUsageMeasurements(row.cost.currency);
        const state = { pending: empty, interval: empty, exact: new Map<string, UsageSeries>() };
        sources.set(path, state);
        return state;
    }
    return {
        exact(row: ScopedUsageEventRow, measured: UsageMeasurements, identity: string | undefined, trackMeasured: boolean) {
            const state = source(row);
            let increment = measured;
            const first = !identity || !state.exact.has(identity);
            if (identity) {
                const exact = state.exact.get(identity) ?? new UsageSeries();
                increment = admitThreadUsageIncrement(measured, exact.read(row.cost.currency, scopedReportedUsageCostKind(row.cost)));
                exact.add(increment);
                state.exact.set(identity, exact);
            }
            const cost = withAdmittedUsageEstimate(row, { ...row, tokens: measured.tokens },
                trackMeasured ? increment.tokens : rawUsageTokens(increment.tokens), emptyUsageMeasurements(row.cost.currency).cost, first);
            state.interval = addUsageMeasurements(state.interval, { tokens: increment.tokens, cost });
            return increment;
        },
        checkpoint(row: ThreadUsageObservation, snapshot: ThreadUsageObservation, reset: boolean, trackMeasured: boolean) {
            const state = source(row);
            const empty = emptyUsageMeasurements(row.cost.currency);
            const previous = reset ? undefined : state.previous;
            const baseline = previous ?? empty;
            const costBaseline = comparableScopedUsageCost(row.cost, baseline.cost) ?? empty.cost;
            const pending = reset ? state.interval : addUsageMeasurements(state.pending, state.interval);
            const pendingCost = comparableScopedUsageCost(row.cost, pending.cost) ?? empty.cost;
            const rawIncrease = subtractUsageTokens(subtractUsageTokens(row.tokens, baseline.tokens), pending.tokens);
            const increment = {
                tokens: trackMeasured ? withThreadTokenIncrease(rawIncrease, row.tokens,
                    addUsageMeasuredTokens(baseline.tokens, pending.tokens)) : rawIncrease,
                cost: subtractUsageCost(subtractUsageCost(row.cost, costBaseline), pendingCost),
            };
            const unsettled = createEmptyUsageTokens();
            for (const facet of tokenFacets) {
                if (row.tokens[facet] === null) unsettled[facet] = pending.tokens[facet];
            }
            const pendingMeasurement = resolveUsageMeasuredTokens(pending.tokens);
            const settledMeasurement = resolveUsageMeasuredTokens(row.tokens).total !== null;
            // A measured checkpoint settles the whole even when individual raw
            // parts stay pending for a later raw counter reading.
            const measured: UsageAnalyticsTokens['measured'] = pendingMeasurement.total === null ? undefined
                : { total: settledMeasurement ? 0 : pendingMeasurement.total, fromParts: true };
            state.pending = reset ? empty : { tokens: measured ? { ...unsettled, measured } : unsettled, cost: {
                ...empty.cost,
                estimatedUsd: row.cost.estimatedUsd === null ? pendingCost.estimatedUsd : null,
                breakdown: pendingCost.breakdown && Object.fromEntries(Object.entries(pendingCost.breakdown)
                    .filter(([key]) => !Object.hasOwn(row.cost.breakdown ?? {}, key))),
            } };
            state.interval = empty;
            state.previous = { ...retainSnapshotMeasurements(row, previous), tokens: snapshot.tokens };
            return increment;
        },
    };
}

/** Can this counter begin without its earlier part? For an Agent's log its source answers that, in the coverage. */
function canMissBaseline({ accountingEvidence }: ScopedUsageEventRow): boolean {
    const accounting = accountingEvidence?.accounting;
    return accounting?.path !== 'native' && accounting?.historyComplete !== true;
}

function isUsageOccupancyOnly(row: ScopedUsageEventRow): boolean {
    return (row.contextUsedTokens != null || row.contextWindowTokens != null)
        && !usageHasAnyValue(row.tokens, row.cost);
}

/** One conversation can hold hundreds of thousands of rows. Others are served between two of them. */
type FoldSteps<Result> = Generator<void, Result, void>;

function complete<Result>(steps: FoldSteps<Result>): Result {
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
}

const never = () => false;

function readAcpTurnCounter(row: ScopedUsageEventRow) {
    const accounting = row.accountingEvidence?.accounting;
    if (!row.turnId || !row.sessionId || !row.agentId || accounting?.path !== 'runtime' || !accounting.runtimeEventOrder) return;
    const { runtimeIncarnationId, sequence } = accounting.runtimeEventOrder;
    return { sessionId: row.sessionId, agentId: row.agentId, runtimeIncarnationId, sequence, epoch: accounting.counterEpoch };
}

type AcpTurnCounter = NonNullable<ReturnType<typeof readAcpTurnCounter>>;

function precedesOnAcpTurnCounter(before: AcpTurnCounter, after: AcpTurnCounter): boolean {
    return before.runtimeIncarnationId === after.runtimeIncarnationId
        && before.epoch === after.epoch && before.sequence < after.sequence
        && before.sessionId === after.sessionId && areSameAgentRoutingIdentity(before.agentId, after.agentId);
}

function subtractAcpTurnMeasurements(current: UsageMeasurements, covered: UsageMeasurements): UsageMeasurements {
    const tokens = withThreadTokenIncrease(subtractUsageTokens(current.tokens, covered.tokens), current.tokens, covered.tokens);
    const comparableCost = comparableScopedUsageCost(current.cost, covered.cost);
    if (!comparableCost) return { tokens, cost: current.cost };
    const cost = uncoveredCostMeasurements(current.cost, undefined, comparableCost, acpCounterCostFields);
    if (cost.breakdown && cost.costSource === comparableCost.costSource) {
        cost.breakdown = uncoveredCostMeasurements(cost.breakdown, undefined, comparableCost.breakdown, Object.keys(cost.breakdown));
    }
    return { tokens, cost };
}

/** The canonical one-shot accounting fold shared by scalar and batch reads. */
function* foldRetainedUsageContributions(rows: readonly ScopedUsageEventRow[],
    ranks: Map<string, number>, shouldYield: () => boolean, sessionMembership?: UsageSessionMembership): FoldSteps<ResolvedScopedUsageContributions> {
    const isInScope = (row: Pick<ScopedUsageEventRow, 'sessionId'>) => sessionMembership?.(row.sessionId) ?? true;
    const rank = (id: string) => ranks.get(id) ?? Infinity;
    const compare = (left: ScopedUsageEventRow, right: ScopedUsageEventRow) =>
        rank(left.id) - rank(right.id) || left.id.localeCompare(right.id);
    const inferred = new Map<string, ScopedUsageEventRow>();
    let inferenceAmbiguous = false;
    const candidates: ScopedUsageEventRow[] = [];
    const replaced = new Set<string>();
    for (const input of [...rows].sort(compare)) {
        if (shouldYield()) yield;
        const row = input.accountingEvidence ? input
            : { ...input, accountingEvidence: readScopedUsageAccountingEvidence(input) };
        const identity = scopedUsageInferenceId(row);
        if (!identity) { candidates.push(row); continue; }
        const previous = inferred.get(identity);
        if (previous && (previous.tokens.total !== row.tokens.total || previous.modelId !== row.modelId)
            && (isInScope(previous) || isInScope(row)))
            inferenceAmbiguous = true;
        const previousPath = previous?.accountingEvidence?.accounting?.path;
        const path = row.accountingEvidence?.accounting?.path;
        const previousOrder = previous?.accountingEvidence?.accounting?.runtimeEventOrder;
        const order = row.accountingEvidence?.accounting?.runtimeEventOrder;
        const sameRuntime = previousPath === 'runtime' && path === 'runtime' && previousOrder && order
            && previousOrder.runtimeIncarnationId === order.runtimeIncarnationId;
        if (!previous || previousPath !== 'runtime' || (path === 'runtime'
            && (!sameRuntime || order.sequence < previousOrder.sequence))) {
            if (previous) replaced.add(previous.id);
            inferred.set(identity, row);
            candidates.push(row);
        }
    }
    const selected = candidates.filter(row => !replaced.has(row.id));
    const latestFinal = selected.filter(row => row.scope === 'session_final').at(-1);
    const base: ScopedUsageContribution[] = [];
    let previousSnapshot: ScopedUsageEventRow | undefined;
    let previousTokenSnapshot: (ScopedUsageEventRow & { tokens: UsageAnalyticsTokens }) | undefined;
    let pendingTokenDeltas: UsageAnalyticsTokens = createEmptyUsageTokens();
    let checkpointCost: ReturnType<typeof createScopedUsageCheckpointCost> | undefined;
    let pending: ScopedUsageEventRow[] = [];
    let acpTurnCheckpoints: Map<string, { counter: AcpTurnCounter; contributionIndexes: number[] }> | undefined;
    let intervalStartIndex = 0;
    let reportedCoverageStartIndex = 0;
    const snapshotReasons = new Set<UsageAccountingCoverageReason>();
    const uncorrelatedSources = new Set<string | null>();
    let hasInScopeUncorrelatedTurn = false;
    for (const row of selected) {
        if (shouldYield()) yield;
        if (isScopedUsageTurnDelta(row)) {
            const item = contribution(row);
            let unsettled = row;
            if (row.source === 'acp-prompt-usage' && row.turnId && acpTurnCheckpoints) {
                const earlier = acpTurnCheckpoints.get(row.turnId);
                const counter = earlier && readAcpTurnCounter(row);
                if (earlier && counter && precedesOnAcpTurnCounter(earlier.counter, counter)) {
                    // Attribute the overlap to the reply. Only its uncovered part can settle a later checkpoint.
                    unsettled = item;
                    for (const index of earlier.contributionIndexes) {
                        const checkpoint = base[index]!;
                        const remainder = subtractAcpTurnMeasurements(checkpoint, unsettled);
                        const repeats = repeatsCountedUsage(true, remainder.tokens, checkpoint.tokens, undefined, unsettled.tokens, false);
                        base[index] = { ...checkpoint, ...remainder, ...repeats };
                        unsettled = { ...unsettled, ...subtractAcpTurnMeasurements(unsettled, checkpoint) };
                        if (shouldYield()) yield;
                    }
                    acpTurnCheckpoints.delete(row.turnId);
                }
            }
            base.push(item);
            pending.push(unsettled);
            if (!row.accountingEvidence?.accounting?.inferenceId) {
                uncorrelatedSources.add(row.source);
                hasInScopeUncorrelatedTurn ||= isInScope(row);
            }
            continue;
        }
        const hasMeasuredTokens = row.tokens.input !== null || row.tokens.output !== null || row.tokens.reasoning !== null
            || row.tokens.cacheRead !== null || row.tokens.cacheWrite !== null || row.tokens.total !== null;
        if (!hasMeasuredTokens
            && row.cost.reportedUsd === null && row.cost.estimatedUsd === null && row.cost.invoiceUsd == null) {
            // An observation without measurements still witnesses coverage and
            // its own subject. It cannot replace a measured counter baseline.
            base.push(contribution(row));
            continue;
        }
        if ((row.contextUsedTokens != null || row.contextWindowTokens != null)
            && !usageHasAnyValue(row.tokens, row.cost)) {
            // Occupancy is a presentation fact, not an inference counter or money baseline.
            const item = contribution(row);
            base.push(item);
            continue;
        }
        if (latestFinal && compare(row, latestFinal) > 0) continue;
        const intervalTokens = pending.reduce<UsageAnalyticsTokens>((sum, delta) => addUsageMeasuredTokens(sum, delta.tokens), createEmptyUsageTokens());
        const hasTokenSnapshot = hasMeasuredTokens
            && ((row.contextUsedTokens == null && row.contextWindowTokens == null)
                || usageHasAnyValue(row.tokens, createEmptyUsageCost(row.cost.currency)));
        pendingTokenDeltas = addUsageMeasuredTokens(pendingTokenDeltas, intervalTokens);
        const epoch = row.accountingEvidence?.accounting?.counterEpoch;
        const previousEpoch = previousSnapshot?.accountingEvidence?.accounting?.counterEpoch;
        const witnessedReset = previousSnapshot && epoch !== undefined && previousEpoch !== undefined && epoch !== previousEpoch;
        const tokenReset = hasTokenSnapshot && previousTokenSnapshot
            && row.tokens.total !== null && previousTokenSnapshot.tokens.total !== null
            && row.tokens.total < previousTokenSnapshot.tokens.total;
        const reset = previousSnapshot && (witnessedReset || tokenReset);
        if (reset) {
            // A new epoch cannot settle deltas retained across older snapshots.
            // Keep only this interval, as with an ordinary counter reset.
            pendingTokenDeltas = intervalTokens;
            acpTurnCheckpoints?.clear();
        }
        if (reset) reportedCoverageStartIndex = intervalStartIndex;
        if (reset && !witnessedReset && isInScope(row)) snapshotReasons.add('counter_discontinuity');
        const baselineTokens: UsageAnalyticsTokens = previousTokenSnapshot && !reset ? previousTokenSnapshot.tokens : createEmptyUsageTokens();
        const missingBaseline = hasTokenSnapshot && !previousTokenSnapshot
            && row.tokens.total !== null
            && (pendingTokenDeltas.total === null ? row.tokens.total > 0 : row.tokens.total > pendingTokenDeltas.total)
            && canMissBaseline(row);
        const increaseTokens = subtractUsageTokens(row.tokens, baselineTokens);
        if (hasTokenSnapshot && increaseTokens.total !== null && pendingTokenDeltas.total !== null
            && increaseTokens.total < pendingTokenDeltas.total
            && (isInScope(row) || pending.some(isInScope))) snapshotReasons.add('ambiguous_overlap');
        let nextTokenSnapshot: (ScopedUsageEventRow & { tokens: UsageAnalyticsTokens }) | undefined =
            hasTokenSnapshot ? retainSnapshotMeasurements(row, reset ? undefined : previousTokenSnapshot) : undefined;
        // A turn can report parts without a total. Its measured whole is covered here too, or it would count twice.
        let tokens: UsageAnalyticsTokens = hasTokenSnapshot ? subtractUsageTokens(increaseTokens, pendingTokenDeltas) : row.tokens;
        if (hasTokenSnapshot && resolveUsageMeasuredTokens(pendingTokenDeltas).total) {
            tokens = withThreadTokenIncrease(tokens, increaseTokens, pendingTokenDeltas);
        }
        const accounting = row.accountingEvidence?.accounting;
        if (nextTokenSnapshot && (accounting?.inputIncludesCache === true || accounting?.outputIncludesReasoning === true)) {
            // A sparse checkpoint can expose new detail about tokens already present in its whole.
            // Measure retained levels first and preserve the raw delta as separate evidence.
            const level = measureUsageCheckpoint(row, nextTokenSnapshot);
            if (level.measured || baselineTokens.measured) {
                const coveredTurnTokens = subtractUsageTokens(increaseTokens, tokens);
                const covered = resolveUsageMeasuredTokens(projectDeclaredUsageMeasuredTokens(coveredTurnTokens, accounting));
                const previousLevel = resolveUsageMeasuredTokens(baselineTokens).total;
                const currentLevel = resolveUsageMeasuredTokens(level).total ?? 0;
                tokens = { ...tokens, measured: {
                    total: subtractMeasuredUsageLevel(currentLevel, previousLevel, covered.total), fromParts: true,
                } };
            }
            if (level.measured) nextTokenSnapshot = { ...nextTokenSnapshot, tokens: { ...nextTokenSnapshot.tokens, measured: level.measured } };
        }
        const followsMessages = pending.length > 0;
        const { cost, newlyMeasured } = (checkpointCost ??= createScopedUsageCheckpointCost())(row.cost, pending, Boolean(reset));
        pending = [];
        const repeats = repeatsCountedUsage(hasMeasuredTokens, tokens, increaseTokens, reset ? undefined : previousTokenSnapshot?.tokens, pendingTokenDeltas, followsMessages);
        const hasReportedTotal = resolveUsageCostFacts(row.cost).some(fact => fact.kind === scopedReportedUsageCostKind(row.cost));
        const coveredIds: string[] = [];
        const hasMeasuredIncrease = (tokens.measured?.total ?? 0) > 0;
        const hasResidual = hasMeasuredIncrease || usageHasAnyValue(tokens, { ...cost, reportedUsd: 0, invoiceUsd: 0 });
        const totalId = hasResidual ? `${row.id}:reported` : row.id;
        ranks.set(totalId, rank(row.id));
        if (hasReportedTotal) {
            const totalInScope = isInScope(row);
            let coversOutsideScope = false;
            for (let index = reportedCoverageStartIndex; index < base.length; index++) {
                const item = base[index]!;
                const reported = resolveUsageCostFacts(item.cost).some(fact => fact.kind === scopedReportedUsageCostKind(item.cost));
                if (!reported && item.cost.currency === row.cost.currency) {
                    const itemInScope = isInScope(item);
                    if (totalInScope && !itemInScope) {
                        coversOutsideScope = true;
                        continue;
                    }
                    coveredIds.push(item.id);
                    base[index] = { ...item, cost: { ...item.cost,
                        reportedTotalId: itemInScope === totalInScope ? totalId : `${item.id}:outside-session` } };
                }
            }
            // An unmatchable reference preserves partial cost scope without publishing peer ids or counts.
            if (coversOutsideScope) coveredIds.push(`${totalId}:outside-session`);
        }
        const coverageReasons: UsageAccountingCoverageReason[] = missingBaseline ? ['missing_baseline'] : [];
        // Only a complete cumulative population can witness its model. Partial
        // counters and final summaries may carry merely the current/last model.
        const residualModelId = row.scope === 'session_cumulative'
            && row.accountingEvidence?.accounting?.historyComplete === true ? row.modelId : null;
        const checkpointStart = base.length;
        if (coveredIds.length > 0) {
            if (hasResidual) {
                coveredIds.push(row.id);
                const residual = contribution({ ...row, modelId: residualModelId, turnId: null }, tokens,
                    { ...cost, reportedUsd: 0, invoiceUsd: 0,
                        costSource: cost.estimatedUsd !== null && cost.estimatedUsd > 0 ? 'pricing_estimate' : 'none', reportedTotalId: totalId });
                const item = { ...residual, ...repeats, coverageReasons };
                base.push(item);
            }
            const total = contribution({ ...row, id: totalId, modelId: null, turnId: null }, createEmptyUsageTokens(),
                { ...cost, estimatedUsd: 0, reportedTotalContributionIds: coveredIds }, hasResidual ? [] : [row.id]);
            const item = { ...total, ...repeats, coverageReasons };
            base.push(item);
        } else if (hasMeasuredIncrease || usageHasAnyValue(tokens, cost)
            || tokens.input !== null && previousTokenSnapshot?.tokens.input == null
            || tokens.output !== null && previousTokenSnapshot?.tokens.output == null
            || tokens.reasoning !== null && previousTokenSnapshot?.tokens.reasoning == null
            || tokens.cacheRead !== null && previousTokenSnapshot?.tokens.cacheRead == null
            || tokens.cacheWrite !== null && previousTokenSnapshot?.tokens.cacheWrite == null
            || tokens.total !== null && previousTokenSnapshot?.tokens.total == null
            || newlyMeasured) {
            const residual = contribution({ ...row, modelId: residualModelId, turnId: null }, tokens, cost);
            const item = { ...residual, ...repeats, coverageReasons };
            base.push(item);
        }
        if (hasTokenSnapshot && base.length > checkpointStart
            && row.scope === 'session_cumulative' && row.source === ACP_USAGE_UPDATE_SOURCE && row.turnId) {
            const counter = readAcpTurnCounter(row);
            if (counter) {
                const earlier = acpTurnCheckpoints?.get(row.turnId);
                const contributionIndexes = earlier && precedesOnAcpTurnCounter(earlier.counter, counter)
                    ? earlier.contributionIndexes : [];
                for (let index = checkpointStart; index < base.length; index++) contributionIndexes.push(index);
                (acpTurnCheckpoints ??= new Map()).set(row.turnId, { counter, contributionIndexes });
            }
        }
        if (hasReportedTotal) reportedCoverageStartIndex = base.length;
        if (hasTokenSnapshot || witnessedReset) {
            previousTokenSnapshot = nextTokenSnapshot;
            // Only a measured counter settles its pending deltas. Sparse
            // snapshots leave the other category baselines unchanged.
            const pendingMeasurement = resolveUsageMeasuredTokens(pendingTokenDeltas);
            const settled = resolveUsageMeasuredTokens(row.tokens).total !== null;
            pendingTokenDeltas = reset ? createEmptyUsageTokens() : {
                ...(pendingMeasurement.total !== null && (pendingMeasurement.fromParts || row.tokens.total === null)
                    ? { measured: { total: settled ? 0 : pendingMeasurement.total, fromParts: true as const } } : {}),
                input: row.tokens.input === null ? pendingTokenDeltas.input : null,
                output: row.tokens.output === null ? pendingTokenDeltas.output : null,
                reasoning: row.tokens.reasoning === null ? pendingTokenDeltas.reasoning : null,
                cacheRead: row.tokens.cacheRead === null ? pendingTokenDeltas.cacheRead : null,
                cacheWrite: row.tokens.cacheWrite === null ? pendingTokenDeltas.cacheWrite : null,
                total: row.tokens.total === null ? pendingTokenDeltas.total : null,
            };
        }
        previousSnapshot = row;
        intervalStartIndex = base.length;
    }
    const globalReasons = new Set<UsageAccountingCoverageReason>();
    if (inferenceAmbiguous) globalReasons.add('ambiguous_overlap');
    for (const reason of snapshotReasons) globalReasons.add(reason);
    if (hasInScopeUncorrelatedTurn && uncorrelatedSources.size > 1) globalReasons.add('ambiguous_overlap');
    // Every base entry was created by this fold in the already-ranked input
    // order, including adjacent residual/report entries with the same rank.
    // Attach reasons to those owned entries; only the merged population needs
    // an output sort, not each identical output shape of every subject.
    for (const row of base) row.coverageReasons = [...new Set([...globalReasons, ...row.coverageReasons ?? []])];
    const coverageReasons = [...new Set(base.flatMap(row => row.coverageReasons ?? []))];
    return { totalContributions: base, bucketAttributions: base, coverageReasons };
}

const tokenFacets = Object.keys(UsageObservationTokensSchema.shape) as (keyof ScopedUsageEventRow['tokens'])[];
const costFacets = ['reportedUsd', 'invoiceUsd'] as const;
const acpCounterCostFields = [...costFacets, 'estimatedUsd'] as const;

type UsageMeasurements = Pick<ScopedUsageContribution, 'tokens' | 'cost'>;
type ThreadUsageObservation = ScopedUsageEventRow & Pick<UsageMeasurements, 'tokens'>;

function rawUsageTokens({ measured: _measured, ...raw }: UsageAnalyticsTokens) {
    return raw;
}

function uncoveredIncrement(delta: number | null | undefined, own: number | null | undefined,
    other: number | null | undefined): number | null {
    if (delta == null) return null;
    return Math.max(0, delta - Math.max(0, (other ?? 0) - (own ?? 0)));
}

function uncoveredCostMeasurements<T extends object, Key extends keyof T & string>(
    current: T, own: T | undefined, other: T | undefined, fields: readonly Key[],
): T {
    const result = { ...current };
    const exact: Record<string, ExactUsageMoney> = {};
    const zero = usageMoneyFromNumber(0);
    for (const field of fields) {
        const value = current[field];
        if (typeof value !== 'number') continue;
        const previous = other?.[field];
        const local = own?.[field];
        const debt = subtractUsageMoney(
            typeof previous === 'number' ? readUsageMoney(other!, field, previous) : zero,
            typeof local === 'number' ? readUsageMoney(own!, field, local) : zero);
        const difference = subtractUsageMoney(readUsageMoney(current, field, value), debt.units > 0n ? debt : zero);
        exact[field] = difference.units > 0n ? difference : zero;
        Reflect.set(result, field, usageMoneyToNumber(exact[field]));
    }
    return withUsageMoney(result, exact);
}

/** The emitting side increases max(own, other) only after catching up to the other side. */
function admitUsageSeriesIncrement<T extends UsageMeasurements>(row: T, own: UsageMeasurements, other: UsageMeasurements): T {
    const tokens = createEmptyUsageTokens();
    for (const facet of tokenFacets) {
        tokens[facet] = uncoveredIncrement(row.tokens[facet], own.tokens[facet], other.tokens[facet]);
    }
    const ownCost = comparableScopedUsageCost(row.cost, own.cost);
    const otherCost = comparableScopedUsageCost(row.cost, other.cost);
    const cost = uncoveredCostMeasurements(row.cost, ownCost, otherCost, costFacets);
    if (row.cost.breakdown) {
        cost.breakdown = uncoveredCostMeasurements(row.cost.breakdown, ownCost?.breakdown, otherCost?.breakdown,
            Object.keys(row.cost.breakdown));
    }
    return { ...row, tokens, cost };
}

function subtractMeasuredUsageLevel(current: number, baseline: number | null, covered: number | null): number {
    return Math.max(0, current - (baseline ?? 0) - (covered ?? 0));
}

/** Keep raw counter detail separate from the increment of the measured level. */
function withThreadTokenIncrease(raw: UsageAnalyticsTokens, current: UsageAnalyticsTokens,
    coveredTokens: UsageAnalyticsTokens): UsageAnalyticsTokens {
    const level = resolveUsageMeasuredTokens(current);
    if (level.total === null) return raw;
    const covered = resolveUsageMeasuredTokens(coveredTokens);
    if (!level.fromParts && !covered.fromParts) return raw;
    const total = subtractMeasuredUsageLevel(level.total, null, covered.total);
    return { ...raw, measured: { total, fromParts: true } };
}

/**
 * A running total repeats counted usage when messages or an earlier total already cover all of its tokens. Cost
 * that arrives without tokens belongs to the messages before it. An unknown amount never shows a repeat.
 */
function repeatsCountedUsage(hasTokens: boolean, remaining: UsageAnalyticsTokens, level: UsageAnalyticsTokens,
    earlierTotal: UsageAnalyticsTokens | undefined, messages: UsageAnalyticsTokens, followsMessages: boolean): { repeatsCountedUsage: true } | undefined {
    const known = (tokens: UsageAnalyticsTokens | undefined) => tokens !== undefined && resolveUsageMeasuredTokens(tokens).total !== null;
    const repeats = hasTokens
        ? known(level) && (known(messages) || known(earlierTotal)) && (resolveUsageMeasuredTokens(remaining).total ?? 0) === 0
        : followsMessages;
    return repeats ? { repeatsCountedUsage: true } : undefined;
}

function admitThreadUsageIncrement(row: UsageMeasurements, covered: UsageMeasurements): UsageMeasurements {
    const contribution = admitUsageSeriesIncrement(row, emptyUsageMeasurements(row.cost.currency), covered);
    return { ...contribution, tokens: withThreadTokenIncrease(contribution.tokens, row.tokens, covered.tokens) };
}

function retainsUncoveredMeasurement(row: UsageMeasurements, covered: UsageMeasurements): boolean {
    const uncovered = (value: number | null | undefined, previous: number | null | undefined) =>
        value != null && (value > 0 || previous == null);
    const cost = comparableScopedUsageCost(row.cost, covered.cost);
    return tokenFacets.some(facet => uncovered(row.tokens[facet], covered.tokens[facet]))
        || costFacets.some(facet => uncovered(row.cost[facet], cost?.[facet]))
        || Object.entries(row.cost.breakdown ?? {}).some(([key, value]) => uncovered(value, cost?.breakdown?.[key]));
}

type ScopedReportedCostKind = ReturnType<typeof scopedReportedUsageCostKind>;
type UsageSeriesCost = { currency: string } & Partial<Record<ScopedReportedCostKind, UsageMeasurements['cost']>>;

/** A long conversation keeps several of these for each reply and running total, so one holds its amounts only. */
class UsageSeries {
    private tokens: UsageAnalyticsTokens = createEmptyUsageTokens();
    private readonly costs: UsageSeriesCost[] = [];

    private costOf(currency: string) {
        return this.costs.find(cost => cost.currency === currency);
    }

    read(currency: string, kind: ScopedReportedCostKind, includeInvoice = true): UsageMeasurements {
        const parts = this.costOf(currency);
        let cost = parts?.[kind] ?? createEmptyUsageCost(currency);
        if (kind === 'api_equivalent') {
            // The invoice is an independent monetary fact on both raw report forms.
            cost = { ...cost, costSource: vendorApiEquivalentUsageCostSource };
            const reported = parts?.reported;
            if (includeInvoice && reported?.invoiceUsd != null) {
                cost = transferUsageMoney(reported, 'invoiceUsd', reported.invoiceUsd,
                    { ...cost, invoiceUsd: reported.invoiceUsd }, 'invoiceUsd');
            }
        } else if (!includeInvoice) {
            cost = { ...cost, invoiceUsd: null };
        }
        return { tokens: this.tokens, cost };
    }

    add(row: UsageMeasurements) {
        this.tokens = addUsageMeasuredTokens(this.tokens, row.tokens);
        const { cost } = row;
        const { currency } = cost;
        let parts = this.costOf(currency);
        if (!parts) this.costs.push(parts = { currency });
        const kind = scopedReportedUsageCostKind(cost);
        if (kind === 'reported') {
            parts.reported = addUsageCost(parts.reported ?? createEmptyUsageCost(currency), cost);
        } else {
            parts.api_equivalent = addUsageCost(parts.api_equivalent ?? createEmptyUsageCost(currency),
                { ...cost, estimatedUsd: null, invoiceUsd: null });
            if (cost.invoiceUsd != null || cost.estimatedUsd !== null) {
                parts.reported = addUsageCost(parts.reported ?? createEmptyUsageCost(currency),
                    { ...cost, costSource: 'none', reportedUsd: null, breakdown: undefined });
            }
        }
    }

    *operands(): Iterable<UsageMeasurements> {
        const { tokens } = this;
        for (const parts of this.costs) {
            if (parts.reported) yield { tokens, cost: parts.reported };
            if (parts.api_equivalent) yield { tokens, cost: { ...parts.api_equivalent, costSource: vendorApiEquivalentUsageCostSource } };
        }
    }

    addSeries(other: UsageSeries) {
        let first = true;
        for (const value of other.operands()) {
            this.add(first ? value : { ...value, tokens: createEmptyUsageTokens() });
            first = false;
        }
    }

    includeMaximum(row: UsageMeasurements) {
        this.add(admitThreadUsageIncrement(row, this.read(row.cost.currency, scopedReportedUsageCostKind(row.cost))));
    }

    includeSeriesMaximum(other: UsageSeries) {
        // Token facets share a stream. Money retains its denomination and report kind.
        for (const value of other.operands()) this.includeMaximum(value);
    }

    hasVendorEquivalent(currency: string) {
        const vendor = this.costOf(currency)?.api_equivalent;
        return vendor?.reportedUsd != null || vendor?.breakdown !== undefined;
    }

    hasReported(currency: string) {
        return this.costOf(currency)?.reported?.reportedUsd != null;
    }

    currencies() {
        return this.costs.map(({ currency }) => currency);
    }
}

type CheckpointBounds = {
    maximum: UsageSeries;
    pending?: UsageSeries;
    left?: CheckpointBounds;
    right?: CheckpointBounds;
};

/**
 * A source's checkpoint bounds store levels plus exact facts proved outside
 * them. Lazy range increments preserve earlier and later proof on a replay
 * without walking historical checkpoints for each response.
 */
function createCheckpointBounds(rows: readonly ScopedUsageEventRow[]) {
    let root: CheckpointBounds | undefined;
    const node = (): CheckpointBounds => ({ maximum: new UsageSeries() });
    const advance = (bounds: CheckpointBounds, credit: UsageSeries) => {
        bounds.maximum.addSeries(credit);
        (bounds.pending ??= new UsageSeries()).addSeries(credit);
    };
    const pull = (bounds: CheckpointBounds) => {
        bounds.maximum = new UsageSeries();
        if (bounds.left) bounds.maximum.includeSeriesMaximum(bounds.left.maximum);
        if (bounds.right) bounds.maximum.includeSeriesMaximum(bounds.right.maximum);
    };
    const push = (bounds: CheckpointBounds) => {
        if (!bounds.pending) return;
        if (bounds.left) advance(bounds.left, bounds.pending);
        if (bounds.right) advance(bounds.right, bounds.pending);
        bounds.pending = undefined;
    };
    function record(bounds: CheckpointBounds, start: number, end: number, index: number, level: UsageMeasurements) {
        if (end - start === 1) {
            bounds.maximum.includeMaximum(level);
            return;
        }
        // Apply prior credits only to checkpoints that already existed.
        push(bounds);
        const mid = start + Math.floor((end - start) / 2);
        if (index < mid) record(bounds.left ??= node(), start, mid, index, level);
        else record(bounds.right ??= node(), mid, end, index, level);
        pull(bounds);
    }
    function creditRange(bounds: CheckpointBounds, start: number, end: number,
        from: number, through: number, value: UsageSeries) {
        if (end <= from || start >= through) return;
        if (start >= from && end <= through) {
            advance(bounds, value);
            return;
        }
        push(bounds);
        const mid = start + Math.floor((end - start) / 2);
        if (bounds.left) creditRange(bounds.left, start, mid, from, through, value);
        if (bounds.right) creditRange(bounds.right, mid, end, from, through, value);
        pull(bounds);
    }
    return {
        record(index: number, level: UsageMeasurements) {
            record(root ??= node(), 0, rows.length, index, level);
        },
        credit(from: number, through: number, credit: UsageSeries) {
            if (root && from < through) creditRange(root, 0, rows.length, from, through, credit);
        },
        get maximum() { return root?.maximum; },
    };
}

type ThreadUsageSource = 'native' | 'runtime';

function threadUsageSource(row: ScopedUsageEventRow): ThreadUsageSource {
    return (row.accountingEvidence ?? readScopedUsageAccountingEvidence(row)).accounting?.path === 'native' ? 'native' : 'runtime';
}

/**
 * An Agent can reopen a conversation at an earlier running total and count on from there. Only its newest request is
 * new then, and nothing when it first repeats the reading it goes on from. Every other fall stays a new counter.
 * A forked conversation goes on with the total of the one it came from, so its first reading adds only its newest request.
 */
function continueReopenedCounters(rows: readonly ScopedUsageEventRow[], ranks: ReadonlyMap<string, number>): readonly ScopedUsageEventRow[] {
    const accountingOf = (row: ScopedUsageEventRow) => readScopedUsageAccountingEvidence(row).accounting;
    if (!rows.some(row => accountingOf(row)?.lastRequest)) return rows;
    const counters = new Map<ThreadUsageSource, { row: ScopedUsageEventRow; own: UsageMeasurements; readings: Set<string> }>();
    const continued = new Map<string, ScopedUsageEventRow>();
    for (const row of [...rows].sort((left, right) => ranks.get(left.id)! - ranks.get(right.id)!)) {
        if (!row.isCumulative || row.tokens.total === null) continue;
        const { lastRequest: last, forked } = accountingOf(row) ?? {};
        const path = threadUsageSource(row);
        const reading = JSON.stringify([row.tokens, last]);
        const before = counters.get(path);
        let own: UsageMeasurements = row;
        if (before && row.tokens.total >= before.row.tokens.total!) {
            if (before.own !== before.row) own = addUsageMeasurements(before.own, {
                tokens: subtractUsageTokens(row.tokens, before.row.tokens), cost: subtractUsageCost(row.cost, before.row.cost) });
        } else if (last && (before || forked)) {
            own = before?.readings.has(reading) ? before.own : addUsageMeasurements(before?.own ?? emptyUsageMeasurements(row.cost.currency), {
                tokens: last, cost: withAdmittedUsageEstimate(row, row, last, createEmptyUsageCost(row.cost.currency)) });
        }
        if (own !== row) continued.set(row.id, { ...row, tokens: own.tokens, cost: { ...row.cost, ...own.cost } });
        counters.set(path, { row, own, readings: (before?.readings ?? new Set()).add(reading) });
    }
    return continued.size ? rows.map(row => continued.get(row.id) ?? row) : rows;
}

/** Retain the invocation cost and scope. The thread fold decides all token increments. */
function prepareThreadReportedTotals(ordered: readonly ScopedUsageEventRow[], ranks: Map<string, number>) {
    const totals = new Map<string, ScopedUsageContribution>();
    const finals = ordered.filter(row => row.scope === 'session_final' && row.cost.reportedUsd !== null);
    if (finals.length === 0) return totals;
    const { totalContributions } = complete(foldRetainedUsageContributions(ordered, ranks, never));
    const contributions = new Map(totalContributions.map(row => [row.id, row]));
    for (const { id } of finals) {
        const total = contributions.get(`${id}:reported`) ?? contributions.get(id);
        if (total?.cost.reportedTotalContributionIds) totals.set(id, total);
    }
    return totals;
}

/** Reuse the retained links, substituting the admitted presentation of a reconciled response. */
function connectThreadReportedTotals(rows: ScopedUsageContribution[], raw: readonly ScopedUsageEventRow[],
    totals: ReturnType<typeof prepareThreadReportedTotals>, ranks: ReadonlyMap<string, number>) {
    if (totals.size === 0) return;
    const byId = new Map(rows.filter(row => !row.cost.reportedTotalContributionIds).map(row => [row.id, row]));
    const byResponse = new Map<string, ScopedUsageContribution[]>();
    for (const row of rows) {
        const key = scopedUsageInferenceId(row);
        if (!key) continue;
        const presentations = byResponse.get(key);
        if (presentations) presentations.push(row);
        else byResponse.set(key, [row]);
    }
    const original = new Map(raw.map(row => [row.id, row]));
    for (const [id, total] of totals) {
        const coveredIds = new Set<string>();
        for (const coveredId of total.cost.reportedTotalContributionIds!) {
            // This is the retained fold's residual. Link the actual increment below.
            if (coveredId === id) continue;
            const source = original.get(coveredId);
            const key = source && scopedUsageInferenceId(source);
            const own = byId.get(coveredId);
            const admitted = key ? (byResponse.get(key) ?? []).filter(row => ranks.get(row.id)! <= ranks.get(coveredId)!)
                : own ? [own] : [];
            if (!admitted.length) coveredIds.add(coveredId);
            for (const row of admitted) {
                row.cost = { ...row.cost, reportedTotalId: total.id };
                coveredIds.add(row.id);
            }
        }
        const increment = byId.get(id);
        if (increment) {
            increment.cost = { ...increment.cost, reportedTotalId: total.id };
            coveredIds.add(id);
        }
        total.cost = { ...total.cost, reportedTotalContributionIds: [...coveredIds] };
    }
}

function checkpointsBefore(rows: readonly ScopedUsageEventRow[], completedAt: number) {
    let start = 0;
    let end = rows.length;
    while (start < end) {
        const mid = start + Math.floor((end - start) / 2);
        if (rows[mid]!.observedAt.getTime() < completedAt) start = mid + 1;
        else end = mid;
    }
    return start;
}

type UsageCounter = {
    last?: ThreadUsageObservation;
    epochBase: UsageSeries;
    level: UsageSeries;
    exact: UsageSeries;
};

function normalizeThreadCheckpoint(row: ThreadUsageObservation, counter: UsageCounter, firstCheckpointFloor: UsageMeasurements | undefined,
    diagnostics: UsageDiagnostics) {
    const epoch = row.accountingEvidence?.accounting?.counterEpoch;
    const previousEpoch = counter.last?.accountingEvidence?.accounting?.counterEpoch;
    const witnessedReset = epoch !== undefined && previousEpoch !== undefined && epoch !== previousEpoch;
    const retained = retainSnapshotMeasurements(row, witnessedReset ? undefined : counter.last);
    const retainedLevel = measureUsageCheckpoint(row, retained);
    const previousTotal = counter.last?.tokens.measured?.total ?? counter.last?.tokens.total;
    const nextTotal = retainedLevel.measured?.total ?? row.tokens.total;
    const decreased = nextTotal !== null && previousTotal != null && nextTotal < previousTotal;
    const reset = witnessedReset || decreased;
    const snapshot = reset ? row : retained;
    const measured = (reset ? measureUsageCheckpoint(row, row) : retainedLevel).measured;
    const checkpoint = measured ? { ...row, tokens: { ...row.tokens, measured } } : row;
    if (reset) {
        counter.epochBase = counter.level;
        counter.level = new UsageSeries();
        if (!witnessedReset) diagnostics.note(row, 'counter_discontinuity');
    }
    const costKind = scopedReportedUsageCostKind(row.cost);
    const level = addUsageMeasurements(counter.epochBase.read(row.cost.currency, costKind), checkpoint);
    const exactTokens = counter.exact.read(row.cost.currency, costKind).tokens;
    const exact = measured ? resolveUsageMeasuredTokens(exactTokens).total : exactTokens.total;
    const increase = measured ? resolveUsageMeasuredTokens(level.tokens).total
        : row.tokens.total === null ? null : level.tokens.total;
    // An absolute counter below its source's own exact lower bound disagrees
    // with measured facts.
    if (increase !== null && exact !== null && increase < exact) diagnostics.note(row, 'ambiguous_overlap');
    if (firstCheckpointFloor && canMissBaseline(row)) {
        const excess = admitThreadUsageIncrement(checkpoint, firstCheckpointFloor);
        const reportedBreakdown = row.cost.costSource === 'provider_reported'
            || row.cost.costSource === 'provider_reported_api_equivalent' || row.cost.costSource === 'invoice';
        if (usageHasAnyValue(excess.tokens, excess.cost) || measured && (excess.tokens.measured?.total ?? 0) > 0
            || (reportedBreakdown && Object.values(excess.cost.breakdown ?? {}).some(amount => amount > 0))) {
            diagnostics.note(row, 'missing_baseline');
        }
    }
    counter.last = measured ? { ...snapshot, tokens: { ...snapshot.tokens, measured } } : snapshot;
    counter.level.includeMaximum(level);
    return { checkpoint, level, snapshot: counter.last, reset };
}

function* foldNativeThread(rows: readonly ScopedUsageEventRow[], ranks: Map<string, number>,
    diagnostics: UsageDiagnostics, reconciledEvidenceIds: Set<string>, shouldYield: () => boolean): FoldSteps<ScopedUsageContribution[]> {
    const ordered = [...rows].sort((left, right) => ranks.get(left.id)! - ranks.get(right.id)!);
    const reportedTotals = prepareThreadReportedTotals(ordered, ranks);
    const checkpoints = new Map<ThreadUsageSource, ReturnType<typeof createCheckpointBounds>>([
        ['native', createCheckpointBounds(ordered)],
        ['runtime', createCheckpointBounds(ordered)],
    ]);
    const exactFloor = new UsageSeries();
    const admitted = new UsageSeries();
    const sums = new Map(ordered.flatMap(row => {
        const sum = readUsageSum(row.metadata);
        return sum ? [[row.id, sum] as const] : [];
    }));
    const replayExact = createExactUsageReplay(diagnostics, new Set([...sums.values()].flatMap(usageSumReplyKeys)));
    const counters = new Map<ThreadUsageSource, UsageCounter>();
    const sourceIncrements = createSameSourceUsageIncrements();
    const result: ScopedUsageContribution[] = [];
    let trackMeasured = false;
    let seenMessage = false;
    for (const [index, observed] of ordered.entries()) {
        if (shouldYield()) yield;
        const scoped = reportedTotals.get(observed.id);
        const cost = scoped
            ? { ...createEmptyUsageCost(observed.cost.currency), billingContext: observed.cost.billingContext }
            : usageMeasurementCost(observed.cost);
        const isExact = isScopedUsageTurnDelta(observed);
        seenMessage ||= isExact;
        const tokens: UsageAnalyticsTokens = isExact
            ? projectDeclaredUsageMeasuredTokens(observed.tokens, observed.accountingEvidence?.accounting) : observed.tokens;
        const row = { ...observed, tokens, cost };
        const path = threadUsageSource(row);
        let counter = counters.get(path);
        if (!counter) {
            counter = { epochBase: new UsageSeries(), level: new UsageSeries(),
                exact: new UsageSeries() };
            counters.set(path, counter);
        }
        const currency = row.cost.currency;
        const empty = emptyUsageMeasurements(currency);
        let keepDetail = false;
        let ownIncrement: UsageMeasurements = observed;
        if (isExact) {
            trackMeasured ||= tokens.measured !== undefined;
            ownIncrement = { ...observed, tokens };
            const { identity, fact, increment, increased, first } = replayExact(row);
            if (increased) exactFloor.add(increment);
            const previousCompletion = fact?.nativeCompletionEnd;
            if (fact && first) fact.firstObservedIndex = index;
            if (fact && path === 'native') {
                // A total read while a sum was still growing may already include its first replies.
                fact.nativeCompletionEnd ??= checkpointsBefore(ordered, sums.get(row.id)?.fromMs ?? row.observedAt.getTime());
            }
            if (fact && (increased || previousCompletion !== fact.nativeCompletionEnd)) {
                const firstIndex = fact.firstObservedIndex!;
                const originalSource = threadUsageSource(ordered[firstIndex]!);
                const credit = new UsageSeries();
                if (increased) credit.add(increment);
                for (const [source, bounds] of checkpoints) {
                    // Only the first presentation establishes source order for
                    // this fact. A replay can raise the amount or supply native time.
                    const sameSource = source === originalSource ? firstIndex : 0;
                    const before = first ? 0 : Math.max(sameSource, previousCompletion ?? 0);
                    const after = Math.max(sameSource, fact.nativeCompletionEnd ?? 0);
                    if (increased) bounds.credit(0, before, credit);
                    bounds.credit(before, after, fact.amount);
                }
            }
            counter.exact.add(sourceIncrements.exact(observed, row, identity, trackMeasured));
            keepDetail = first;
        } else if (!isUsageOccupancyOnly(row) && retainsUncoveredMeasurement(row, empty)) {
            const hasCheckpoint = [...checkpoints.values()].some(bounds => bounds.maximum);
            const firstCheckpointFloor = hasCheckpoint ? undefined : exactFloor.read(currency, scopedReportedUsageCostKind(row.cost));
            const normalized = normalizeThreadCheckpoint(row, counter, firstCheckpointFloor, diagnostics);
            trackMeasured ||= normalized.checkpoint.tokens.measured !== undefined;
            ownIncrement = sourceIncrements.checkpoint({ ...observed, tokens: normalized.checkpoint.tokens },
                normalized.snapshot, normalized.reset, trackMeasured);
            checkpoints.get(path)!.record(index, normalized.level);
        } else if (!scoped) {
            // Context occupancy and measurement-free coverage do not contribute to L.
            result.push(contribution(row));
            continue;
        }

        const maximum = new UsageSeries();
        maximum.includeSeriesMaximum(exactFloor);
        for (const bounds of checkpoints.values()) {
            if (bounds.maximum) maximum.includeSeriesMaximum(bounds.maximum);
        }
        const details = isExact ? row : {
            ...row, turnId: null,
            modelId: row.scope === 'session_cumulative' && row.accountingEvidence?.accounting?.historyComplete === true
                ? row.modelId : null,
        };
        let admittedMeasurement = false;
        let repeats: ReturnType<typeof repeatsCountedUsage>;
        const firstOutput = result.length;
        const costKind = scopedReportedUsageCostKind(row.cost);
        for (const outputCurrency of new Set([currency, ...maximum.currencies()])) {
            const preferred = outputCurrency === currency ? costKind
                : maximum.hasVendorEquivalent(outputCurrency) && !maximum.hasReported(outputCurrency) ? 'api_equivalent' : 'reported';
            const kinds: ScopedReportedCostKind[] = [preferred];
            if (preferred === 'reported' ? maximum.hasVendorEquivalent(outputCurrency) : maximum.hasReported(outputCurrency)) {
                kinds.push(preferred === 'reported' ? 'api_equivalent' : 'reported');
            }
            for (const kind of kinds) {
                const primaryKind = kind === preferred;
                const primary = primaryKind && outputCurrency === currency;
                const covered = admitted.read(outputCurrency, kind, primaryKind);
                const bound = maximum.read(outputCurrency, kind, primaryKind);
                const increase = admitThreadUsageIncrement(primary ? bound : { ...bound, tokens: createEmptyUsageTokens() }, covered);
                const tokens = trackMeasured ? increase.tokens : rawUsageTokens(increase.tokens);
                const hasIncrease = retainsUncoveredMeasurement(increase, covered)
                    || trackMeasured && (increase.tokens.measured?.total ?? 0) > 0;
                if (primary && !isExact) repeats = repeatsCountedUsage(tokenFacets.some(facet => row.tokens[facet] !== null),
                    increase.tokens, row.tokens, undefined, covered.tokens, seenMessage);
                admitted.add(increase);
                admittedMeasurement ||= hasIncrease;
                if (!(hasIncrease || primary && (keepDetail || row.contextUsedTokens != null || row.contextWindowTokens != null))) continue;
                const id = primary ? row.id : primaryKind ? `${row.id}:currency:${outputCurrency}` : `${row.id}:cost:${kind}:${outputCurrency}`;
                if (!primary) ranks.set(id, ranks.get(row.id)!);
                const cost = { ...increase.cost, billingContext: row.cost.billingContext,
                    costSource: increase.cost.costSource === 'none' && kind === costKind ? row.cost.costSource : increase.cost.costSource };
                result.push(contribution({ ...details, ...(primary ? repeats : undefined), id, requestCount: primary && (keepDetail || !isExact) ? row.requestCount : 0 },
                    tokens, primary ? withAdmittedUsageEstimate(observed, ownIncrement, tokens, cost, keepDetail) : cost,
                    primary && (keepDetail || hasIncrease && !isExact) ? [row.id] : []));
            }
        }
        if (scoped) {
            const hasIncrement = result[firstOutput]?.id === row.id;
            const totalId = hasIncrement ? `${row.id}:reported` : row.id;
            ranks.set(totalId, ranks.get(row.id)!);
            const total = { ...scoped, ...repeats, id: totalId, coverageReasons: undefined,
                contributingEventIds: hasIncrement ? [] : [row.id] };
            reportedTotals.set(row.id, total);
            result.push(total);
        } else if (!admittedMeasurement) {
            reconciledEvidenceIds.add(row.id);
        }
    }
    connectThreadReportedTotals(result, ordered, reportedTotals, ranks);
    return result;
}

export type ReleasedUsageCarryover = Readonly<{
    tokens: UsageObservationTokens;
    complete: boolean;
    modelId: string | null;
}>;

/** The running counter still establishes the next baseline. Only its admitted increment loses the overlap. */
export function applyReleasedUsageCarryovers(rows: ScopedUsageContribution[],
    carryovers: ReadonlyMap<string, ReleasedUsageCarryover>): ScopedUsageContribution[] {
    if (!carryovers.size) return rows;
    return rows.map(row => {
        const carryover = carryovers.get(row.id);
        if (!carryover) return row;
        const { accounting } = readScopedUsageAccountingEvidence(row);
        const tokens = projectDeclaredUsageMeasuredTokens(subtractUsageTokens(row.tokens, carryover.tokens), accounting);
        const estimated = row.cost.estimatedUsd === null ? null
            : estimateUsageModelCost(carryover.modelId, resolveUsageTokenCategories(tokens, accounting));
        const cost = { ...usageMeasurementCost(row.cost),
            estimatedUsd: estimated?.estimatedUsd ?? null,
            ...(estimated?.breakdown ? { breakdown: estimated.breakdown } : {}),
        };
        return { ...row, tokens, cost,
            ...(carryover.complete ? { coverageReasons: row.coverageReasons?.filter(reason => reason !== 'missing_baseline') } : {}),
            ...(!usageHasAnyValue(tokens, cost) ? { repeatsCountedUsage: true } : {}),
        };
    });
}

/** Released reports have a final observation time, rather than a live competing counter. */
export function foldReleasedUsageContributions(legacy: readonly ScopedUsageEventRow[],
    modernPrefix: readonly ScopedUsageContribution[], ranks: Map<string, number>, matchedReports: ReadonlySet<string>): ResolvedScopedUsageContributions {
    const before = complete(foldRetainedUsageContributions(legacy, ranks, never));
    if (modernPrefix.length === 0) return before;
    let modernTokens = createEmptyUsageTokens();
    const modernCosts = new Map<string, ScopedUsageEventRow['cost']>();
    const modern = matchedReports.size ? [...modernPrefix].sort((left, right) => left.observedAt.getTime() - right.observedAt.getTime()) : modernPrefix;
    let nextModern = 0;
    let releasedTokens = createEmptyUsageTokens();
    const releasedCosts = new Map<string, ScopedUsageEventRow['cost']>();
    const totalContributions: ScopedUsageContribution[] = [];
    for (const row of before.totalContributions) {
        while (nextModern < modern.length && (!matchedReports.size || modern[nextModern]!.observedAt <= row.observedAt)) {
            const prior = modern[nextModern++]!;
            modernTokens = addUsageTokens(modernTokens, prior.tokens);
            const { currency } = prior.cost;
            modernCosts.set(currency, addUsageCost(modernCosts.get(currency) ?? createEmptyUsageCost(currency), prior.cost));
        }
        const { currency } = row.cost;
        const cost = releasedCosts.get(currency) ?? createEmptyUsageCost(currency);
        const covered = { tokens: modernTokens, cost: modernCosts.get(currency) ?? createEmptyUsageCost(currency) };
        const residual = admitUsageSeriesIncrement(row, { tokens: releasedTokens, cost }, covered);
        if (retainsUncoveredMeasurement(residual, covered)) {
            totalContributions.push(matchedReports.has(row.id) ? residual : { ...residual, coverageReasons: ['missing_baseline'] });
        }
        releasedTokens = addUsageTokens(releasedTokens, row.tokens);
        releasedCosts.set(currency, addUsageCost(cost, row.cost));
    }
    const coverageReasons = [...new Set(totalContributions.flatMap(row => row.coverageReasons ?? []))];
    return { totalContributions, bucketAttributions: totalContributions, coverageReasons };
}

/** Choose the accounting contract only after Home's admission has scoped the rows. */
function* foldScopedUsageSeries(rows: readonly ScopedUsageEventRow[],
    ranks: Map<string, number>, shouldYield: () => boolean, sessionMembership?: UsageSessionMembership): FoldSteps<ResolvedScopedUsageContributions> {
    const first = rows[0] && readKeyedUsageThread(rows[0]);
    if (!first || !rows.every(row => readKeyedUsageThread(row) === first)
        || !rows.some(row => threadUsageSource(row) !== threadUsageSource(rows[0]!))) {
        return yield* foldRetainedUsageContributions(rows, ranks, shouldYield, sessionMembership);
    }
    const diagnostics = createUsageDiagnostics();
    const reconciledEvidenceIds = new Set<string>();
    const contributions = yield* foldNativeThread(rows, ranks, diagnostics, reconciledEvidenceIds, shouldYield);
    const resolved = resolveUsagePopulation(contributions, diagnostics, ranks);
    return reconciledEvidenceIds.size ? { ...resolved, reconciledEvidenceIds } : resolved;
}

export function foldScopedUsageContributions(stored: readonly ScopedUsageEventRow[],
    ranks: Map<string, number>, sessionMembership?: UsageSessionMembership): ResolvedScopedUsageContributions {
    return complete(foldScopedUsageContributionsSteps(stored, ranks, never, sessionMembership));
}

export function* foldScopedUsageContributionsSteps(stored: readonly ScopedUsageEventRow[],
    ranks: Map<string, number>, shouldYield: () => boolean, sessionMembership?: UsageSessionMembership): FoldSteps<ResolvedScopedUsageContributions> {
    const rows = continueReopenedCounters(withoutRepeatedUsageSums(stored), ranks);
    const boundary = rows.find(row => row.scope === usageRetentionBoundaryScope);
    if (!boundary) return yield* foldScopedUsageSeries(rows, ranks, shouldYield, sessionMembership);

    const live = rows.filter(row => row !== boundary);
    const baseline = boundary.isCumulative ? { ...boundary, scope: 'session_cumulative' } : undefined;
    const withheld = new Set([ranks.get(boundary.id)]);
    const diagnostics = createUsageDiagnostics();
    diagnostics.note(boundary, 'missing_baseline');

    // A non-cumulative boundary is coverage evidence only. A surviving counter
    // without the same measured starting fields establishes the next baseline.
    const firstCheckpoints = new Map<string, ScopedUsageEventRow>();
    for (const row of live) {
        if (isScopedUsageTurnDelta(row) || isUsageOccupancyOnly(row)
            || !retainsUncoveredMeasurement(row, emptyUsageMeasurements(row.cost.currency))) continue;
        const path = threadUsageSource(row);
        const previous = firstCheckpoints.get(path);
        if (!previous || ranks.get(row.id)! < ranks.get(previous.id)!) firstCheckpoints.set(path, row);
    }
    for (const checkpoint of firstCheckpoints.values()) {
        const baselineCost = baseline && comparableScopedUsageCost(checkpoint.cost, baseline.cost);
        if (baseline && baselineCost && threadUsageSource(checkpoint) === threadUsageSource(baseline)
            && tokenFacets.every(facet => checkpoint.tokens[facet] === null || baseline.tokens[facet] !== null)
            && costFacets.every(facet => checkpoint.cost[facet] == null || baselineCost[facet] != null)
            && Object.keys(checkpoint.cost.breakdown ?? {}).every(key => baselineCost.breakdown?.[key] !== undefined)) continue;
        withheld.add(ranks.get(checkpoint.id));
        diagnostics.note(checkpoint, 'missing_baseline');
    }
    const folded = yield* foldScopedUsageSeries(baseline ? [...live, baseline] : live, ranks, shouldYield, sessionMembership);
    const contributions = folded.totalContributions.filter(row => !withheld.has(ranks.get(row.id)))
        .map(row => row.cost.reportedTotalId && withheld.has(ranks.get(row.cost.reportedTotalId))
            ? { ...row, cost: { ...row.cost, reportedTotalId: undefined } } : row);
    return { ...resolveUsagePopulation(contributions, diagnostics, ranks),
        ...(folded.reconciledEvidenceIds ? { reconciledEvidenceIds: folded.reconciledEvidenceIds } : {}) };
}
