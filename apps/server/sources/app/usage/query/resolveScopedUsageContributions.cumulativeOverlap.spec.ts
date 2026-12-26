import { describe, expect, it } from 'vitest';

import { addUsageMeasuredTokens, aggregateUsageContributionCosts, resolveUsageMeasuredTokens } from '@happier-dev/protocol/usage/usageAggregation';
import { estimateUsageModelCost, repriceUsageObservationCost } from '@happier-dev/protocol/usage/usageCost';
import { bundledUsageModelPriceCatalog } from '@happier-dev/protocol/usage/usageModelPriceCatalog';

import { createEmptyUsageCost, createEmptyUsageTokens } from '../usageMetrics';
import { buildUsageActivity } from './buildUsagePremiumSections';
import { projectScopedUsageContribution } from './buildUsageResultProjection';
import { resolveScopedUsageContributions, type ScopedUsageEventRow } from './resolveScopedUsageContributions';
import { matchesUsageFilters } from './usageQueryFilters';

function checkpoint(id: string, time: number, input: number, cacheRead: number | null,
    counterEpoch: string, inputIncludesCache?: boolean): ScopedUsageEventRow {
    return {
        id, sessionId: 'session', agentId: 'claude', source: 'native', scope: 'session_cumulative',
        observedAt: new Date(time), createdAt: new Date(time), isCumulative: true,
        backendMode: null, modelId: null, projectKey: null, workspaceId: null, machineId: null, turnId: null,
        contextUsedTokens: null, contextWindowTokens: null,
        tokens: { ...createEmptyUsageTokens(), input, cacheRead }, cost: createEmptyUsageCost(),
        metadata: { usageAccounting: { historyComplete: true, counterEpoch,
            ...(inputIncludesCache === undefined ? {} : { inputIncludesCache }) } },
    };
}

describe('cumulative overlap accounting', () => {
    describe('ACP checkpoints emitted during a prompt', () => {
        function acp(id: string, sequence: number, turnId: string | null, kind: 'checkpoint' | 'result',
            tokens: Partial<ScopedUsageEventRow['tokens']>, runtime = 'first-runtime'): ScopedUsageEventRow {
            return {
                ...checkpoint(id, sequence, 0, null, runtime),
                agentId: 'fx', turnId, source: kind === 'checkpoint' ? 'acp-usage-update' : 'acp-prompt-usage',
                scope: kind === 'checkpoint' ? 'session_cumulative' : 'turn_delta',
                isCumulative: kind === 'checkpoint',
                tokens: { ...createEmptyUsageTokens(), ...tokens },
                metadata: { usageAccounting: { path: 'runtime', runtimeEventOrder: { runtimeIncarnationId: runtime, sequence } } },
            };
        }

        const whole = { input: 10, output: 4, total: 14, cacheRead: 3, reasoning: 2 };
        const total = (rows: ScopedUsageEventRow[]) => resolveScopedUsageContributions(rows).totalContributions
            .reduce((sum, row) => addUsageMeasuredTokens(sum, row.tokens), createEmptyUsageTokens());
        const result = acp('result', 2, 'one', 'result', whole);
        const before = acp('before', 1, 'one', 'checkpoint', whole);

        it('counts an earlier in-turn checkpoint and its prompt result once', () => {
            expect(total([before, result])).toEqual({ ...createEmptyUsageTokens(), ...whole });
        });

        it('attributes the whole reply to its priced model and turn', () => {
            const modelId = 'gpt-5.4-mini';
            const tokens = { ...whole, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
            const checkpoint = acp('update', 1, 'one', 'checkpoint', tokens);
            const reply = { ...acp('reply', 2, 'one', 'result', tokens), modelId };
            const { totalContributions } = resolveScopedUsageContributions([checkpoint, reply]);
            const model = totalContributions.filter(row => matchesUsageFilters(row, { modelIds: [modelId] }))
                .map(projectScopedUsageContribution);
            const expected = estimateUsageModelCost(modelId, tokens)?.total;
            expect(expected).toBeGreaterThan(0);
            expect(model.map(row => ({ turn: row.turnId, tokens: row.tokens.total,
                estimate: repriceUsageObservationCost(row.cost, row.modelId, row.tokenCategories ?? null,
                    bundledUsageModelPriceCatalog, {}, 'api_equivalent').effectiveUsd,
            }))).toEqual([{ turn: 'one', tokens: 14, estimate: expected }]);
        });

        it.each([
            ['reportedUsd', 'provider_reported', 'reported'],
            ['estimatedUsd', 'pricing_estimate', 'estimated'],
        ] as const)('counts %s once and keeps the full reply amount for a partial checkpoint', (field, costSource, mode) => {
            const withAmount = (row: ScopedUsageEventRow, amount: number) => ({
                ...row, cost: { ...row.cost, [field]: amount, costSource },
            });
            const checkpoint = withAmount(acp('partial', 1, 'one', 'checkpoint', { input: 6, total: 6 }), 0.06);
            const reply = withAmount(result, 0.14);
            const next = withAmount(acp('next', 3, 'two', 'checkpoint', { input: 20, output: 8, total: 28 }), 0.28);
            const settled = resolveScopedUsageContributions([checkpoint, reply]).totalContributions;
            expect(aggregateUsageContributionCosts(settled, mode)[field]).toBe(0.14);
            expect(settled.find(row => row.turnId === 'one')).toMatchObject({ tokens: { total: 14 }, cost: { [field]: 0.14 } });
            const continued = resolveScopedUsageContributions([checkpoint, reply, next]).totalContributions;
            expect(aggregateUsageContributionCosts(continued, mode)[field]).toBe(0.28);
        });

        it('keeps the reply estimate when it covers only part of the checkpoint', () => {
            const checkpoint = acp('larger', 1, 'one', 'checkpoint', { input: 16, output: 4, total: 20 });
            const priced = (row: ScopedUsageEventRow, amount: number) => ({
                ...row, cost: { ...row.cost, estimatedUsd: amount, costSource: 'pricing_estimate' },
            });
            const { totalContributions } = resolveScopedUsageContributions([priced(checkpoint, 0.20), priced(result, 0.14)]);
            expect(totalContributions.map(({ turnId, tokens, cost }) => [turnId, tokens.total, cost.estimatedUsd]))
                .toEqual([[null, 6, 0.06], ['one', 14, 0.14]]);
            expect(aggregateUsageContributionCosts(totalContributions, 'estimated').estimatedUsd).toBe(0.20);
        });

        it('counts either observation by itself and a checkpoint after the result', () => {
            const after = acp('after', 3, 'one', 'checkpoint', whole);
            for (const rows of [[before], [result], [result, after]]) {
                expect(total(rows).total).toBe(14);
            }
        });

        it('counts a second turn after the first turn and its checkpoint', () => {
            expect(total([before, result, acp('second', 3, 'two', 'result', whole)]).total).toBe(28);
            const duringSecond = acp('during-second', 3, 'two', 'checkpoint', { input: 14, output: 6, total: 20 });
            expect(total([result, duringSecond, acp('second', 4, 'two', 'result', whole)]).total).toBe(28);
        });

        it('counts only the uncovered part and settles it at the next checkpoint', () => {
            const partial = acp('partial', 1, 'one', 'checkpoint', { input: 6, output: 1, total: 7, cacheRead: 2 });
            expect(total([partial, result])).toEqual({ ...createEmptyUsageTokens(), ...whole });
            const next = acp('next', 3, 'two', 'checkpoint', { input: 20, output: 8, total: 28, cacheRead: 6, reasoning: 4 });
            expect(total([partial, result, next])).toMatchObject({ input: 20, output: 8, total: 28, cacheRead: 6, reasoning: 4 });
        });

        it('keeps equal counters from other turns, runtimes, or an unattributed update', () => {
            expect(total([{ ...before, turnId: 'other' }, result]).total).toBe(28);
            expect(total([before, acp('restart-result', 2, 'one', 'result', whole, 'restarted')]).total).toBe(28);
            expect(total([{ ...before, turnId: null }, result]).total).toBe(28);
            expect(total([{ ...before, metadata: undefined }, result]).total).toBe(28);
            expect(total([acp('unordered-result', 0, 'one', 'result', whole), before]).total).toBe(14);
        });

        it('adds successive increments and preserves facets absent from a checkpoint', () => {
            const first = acp('input', 1, 'one', 'checkpoint', { input: 6, total: 6 });
            const second = acp('input-complete', 2, 'one', 'checkpoint', { input: 10, total: 10 });
            const reply = acp('reply', 3, 'one', 'result', whole);
            expect(total([first, second, reply])).toEqual({ ...createEmptyUsageTokens(), ...whole });
        });

        it('keeps a measured whole separate from overlapping cache and reasoning details', () => {
            const declareOverlap = (row: ScopedUsageEventRow) => ({
                ...row,
                metadata: { usageAccounting: {
                    ...(row.metadata as { usageAccounting: object }).usageAccounting,
                    inputIncludesCache: true, outputIncludesReasoning: true,
                } },
            });
            const update = declareOverlap(acp('parts', 1, 'one', 'checkpoint', { input: 4, cacheRead: 2 }));
            const reply = declareOverlap(acp('reply', 2, 'one', 'result', { input: 10, output: 4, cacheRead: 3, reasoning: 2 }));
            const counted = total([update, reply]);
            expect(counted).toMatchObject({ input: 10, output: 4, cacheRead: 3, reasoning: 2, total: null });
            expect(resolveUsageMeasuredTokens(counted).total).toBe(14);
        });

        it('counts a reset from zero in a new runtime', () => {
            const start = acp('reset', 3, null, 'checkpoint', { input: 0, output: 0, total: 0 }, 'restarted');
            const update = acp('new', 4, 'two', 'checkpoint', whole, 'restarted');
            const second = acp('second', 5, 'two', 'result', whole, 'restarted');
            expect(total([before, result, start, update, second]).total).toBe(28);
        });
    });

    it('reconciles daily native totals after a refused checkpoint arrives late', () => {
        const day = 86_400_000;
        const first = { ...checkpoint('first', day, 100, null, 'same'), agentId: 'codex', modelId: 'gpt-5.3-codex' };
        const middle = { ...checkpoint('middle', 2 * day, 250, null, 'same'), agentId: 'codex', modelId: 'gpt-5.3-codex' };
        const last = { ...checkpoint('last', 3 * day, 400, null, 'same'), agentId: 'codex', modelId: 'gpt-5.4' };
        const dailyModelInputs = (rows: readonly ScopedUsageEventRow[]) => {
            const result = resolveScopedUsageContributions(rows);
            return result.totalContributions.map(({ observedAt, modelId, tokens }) => [observedAt.getTime(), modelId, tokens.input]);
        };
        expect(dailyModelInputs([first, last])).toEqual([[day, 'gpt-5.3-codex', 100], [3 * day, 'gpt-5.4', 300]]);
        const inOrder = dailyModelInputs([first, middle, last]);
        expect(inOrder).toEqual([[day, 'gpt-5.3-codex', 100], [2 * day, 'gpt-5.3-codex', 150], [3 * day, 'gpt-5.4', 150]]);
        expect(dailyModelInputs([first, last, { ...middle, createdAt: new Date(4 * day) }])).toEqual(inOrder);
    });

    it('goes on from an earlier running total when a conversation is reopened there', () => {
        const reading = (id: string, time: number, total: number, last?: number): ScopedUsageEventRow => {
            const row = checkpoint(id, time, 0, null, 'same');
            return { ...row, agentId: 'codex', tokens: { ...createEmptyUsageTokens(), input: total, total },
                cost: { ...createEmptyUsageCost(), estimatedUsd: total / 100, costSource: 'pricing_estimate' },
                metadata: { usageAccounting: { historyComplete: true, ...(last === undefined ? {} : { lastRequest: { ...createEmptyUsageTokens(), input: last, total: last } }) } } };
        };
        const read = (rows: readonly ScopedUsageEventRow[]) => {
            const result = resolveScopedUsageContributions(rows);
            return [result.totalContributions.map(({ tokens, cost }) => [tokens.total, Number(cost.estimatedUsd?.toFixed(6))]), result.coverageReasons];
        };
        // The third reading repeats the first one, from which the conversation goes on; the sixth reopens it without saying so.
        expect(read([reading('a', 1, 100, 100), reading('b', 2, 500, 400), reading('c', 3, 100, 100), reading('d', 4, 120, 20),
            reading('e', 5, 150, 30), reading('f', 6, 110, 10)])).toEqual([[[100, 1], [400, 4], [20, 0.2], [30, 0.3], [10, 0.1]], []]);
        // A fork goes on with the total of the conversation it came from, so its first reading counts only the newest request.
        const forked = (row: ScopedUsageEventRow): ScopedUsageEventRow => ({ ...row, metadata: { usageAccounting: {
            ...(row.metadata as { usageAccounting: object }).usageAccounting, forked: true } } });
        expect(read([forked(reading('a', 1, 9_100, 100)), forked(reading('b', 2, 9_300, 200))])).toEqual([[[100, 1], [200, 2]], []]);
        // An earlier daemon doesn't send the newest request: its fall stays a new counter, also after a newer daemon's readings.
        expect(read([reading('a', 1, 500), reading('b', 2, 120)])).toEqual([[[500, 5], [120, 1.2]], ['counter_discontinuity']]);
        expect(read([reading('a', 1, 500, 500), reading('b', 2, 120, 20), reading('c', 3, 100), reading('d', 4, 130, 30)]))
            .toEqual([[[500, 5], [20, 0.2], [100, 1], [30, 0.3]], ['counter_discontinuity']]);
    });

    it.each([
        ['declared overlap', true, [100, 100, 130, 170]],
        ['declared disjoint', false, [100, 120, 160, 208]],
        ['undeclared', undefined, [100, 120, 160, 208]],
    ] as const)('conserves measured levels and retains newly witnessed raw cache for %s',
        (_name, inputIncludesCache, expectedTotals) => {
            const rows = [
                checkpoint('initial', 1, 100, null, 'first', inputIncludesCache),
                checkpoint('cache-witness', 2, 100, 20, 'first', inputIncludesCache),
                checkpoint('increase', 3, 130, 30, 'first', inputIncludesCache),
                checkpoint('restart', 4, 40, 8, 'next', inputIncludesCache),
            ];
            const result = resolveScopedUsageContributions(rows);
            expect(result.coverageReasons).toEqual([]);
            expect(result.totalContributions.map(({ id, tokens }) => [id, tokens.cacheRead, tokens.total])).toEqual([
                ['initial', null, null], ['cache-witness', 20, null], ['increase', 10, null], ['restart', 8, null],
            ]);
            let cumulativeTotal = 0;
            expect(result.totalContributions.map(({ tokens }) => {
                cumulativeTotal += resolveUsageMeasuredTokens(tokens).total ?? 0;
                return cumulativeTotal;
            })).toEqual(expectedTotals);
        });

    // OpenRouter documents null cache fields; the Claude Agent passes them through and reports zeros in its running total.
    it.each([
        ['every turn reports a total', [true, true, true]],
        ['no turn reports a total', [false, false, false]],
        ['only the first turn lacks a total', [false, true, true]],
        ['only the last turn lacks a total', [true, true, false]],
    ].flatMap(([name, reportsTotal]) => [undefined, false, true].map(outputIncludesReasoning =>
        [name, outputIncludesReasoning, reportsTotal])) as [string, boolean | undefined, boolean[]][],
    )('counts each turn once beside a running total when %s (output includes thinking: %s)', (_name, outputIncludesReasoning, reportsTotal) => {
        const runtime = (id: string, time: number, scope: string, tokens: Partial<ScopedUsageEventRow['tokens']>): ScopedUsageEventRow => ({
            ...checkpoint(id, time, 0, null, 'same'), source: scope === 'turn_delta' ? 'claude-assistant-usage' : 'claude-sdk-result',
            scope, isCumulative: scope !== 'turn_delta', turnId: scope === 'turn_delta' ? id : null,
            metadata: outputIncludesReasoning === undefined ? null
                : { usageAccounting: { inputIncludesCache: false, outputIncludesReasoning } },
            tokens: { ...createEmptyUsageTokens(), ...tokens },
        });
        const rows = reportsTotal.flatMap((complete, index) => {
            const turn = index + 1;
            return [
                runtime(`turn-${turn}`, turn * 10, 'turn_delta', { input: 1_000, output: 100,
                    ...(complete ? { cacheRead: 0, cacheWrite: 0, total: 1_100 } : {}) }),
                runtime(`running-${turn}`, turn * 10 + 1, 'session_final',
                    { input: turn * 1_000, output: turn * 100, cacheRead: 0, cacheWrite: 0, total: turn * 1_100 }),
            ];
        });
        const { totalContributions } = resolveScopedUsageContributions(rows);
        const sum = (read: (tokens: ScopedUsageEventRow['tokens']) => number | null) =>
            totalContributions.reduce((total, { tokens }) => total + (read(tokens) ?? 0), 0);
        expect({ reported: sum(tokens => tokens.total), measured: sum(tokens => resolveUsageMeasuredTokens(tokens).total) })
            .toEqual({ reported: 3_300, measured: 3_300 });
    });

    describe('recorded activity', () => {
        type Record = Readonly<{ tokens?: number | null; cost?: number; path?: 'native' | 'runtime' }>;
        const row = (id: string, time: number, scope: string, { tokens, cost, path }: Record): ScopedUsageEventRow => ({
            ...checkpoint(id, time, 0, null, 'same'), source: `claude-${scope}`, scope, isCumulative: scope !== 'turn_delta',
            turnId: scope === 'turn_delta' ? id : null,
            tokens: { ...createEmptyUsageTokens(), ...(tokens == null ? {} : { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, total: tokens }) },
            cost: { ...createEmptyUsageCost(), ...(cost === undefined ? {} : { reportedUsd: cost, costSource: 'provider_reported_api_equivalent' }) },
            metadata: path ? { usageAccounting: { path, status: 'available', historyComplete: true, nativeSessionKey: 'b'.repeat(64) } } : null,
        });
        const message = (record: Record) => ['turn_delta', record] as const;
        const total = (record: Record) => ['session_final', record] as const;

        it.each([
            ['turns whose result repeats them and adds their cost', [message({ tokens: 10 }), total({ tokens: 10, cost: 1 }), message({ tokens: 5 }), total({ tokens: 15, cost: 2 })], 2],
            ['several messages in one turn', [message({ tokens: 10 }), message({ tokens: 5 }), total({ tokens: 15, cost: 1 })], 2],
            ['a total with tokens that no message reported', [message({ tokens: 10 }), total({ tokens: 25, cost: 1 })], 2],
            ['a total without any message', [total({ tokens: 10 })], 1],
            ['turns that send only their result', [total({ tokens: 10, cost: 1 }), total({ tokens: 25, cost: 2 }), total({ tokens: 30, cost: 3 })], 3],
            ['a repeated total with later cost', [total({ tokens: 10, cost: 1 }), total({ tokens: 10, cost: 2 })], 1],
            ['known zeros, repeated', [message({ tokens: 0 }), total({ tokens: 0 })], 1],
            ['a source that measures nothing', [message({ tokens: null }), message({ tokens: null })], 2],
            ['a total after unmeasured messages', [message({ tokens: null }), total({ tokens: 10 })], 2],
            ['cost without tokens for counted messages', [message({ tokens: 10 }), total({ cost: 1 })], 1],
            ['cost without tokens or messages', [total({ cost: 1 })], 1],
            ['captured messages beside a live total', [message({ tokens: 10, path: 'native' }), total({ tokens: 10, cost: 1, path: 'runtime' })], 1],
        ] as const)('counts %s', (_name, records, expected) => {
            const rows = records.map(([scope, record], index) => row(`record-${index}`, index + 1, scope, record));
            const { totalContributions } = resolveScopedUsageContributions(rows);
            const days = buildUsageActivity(totalContributions, undefined)?.calendarDays ?? [];
            expect(days.reduce((sum, day) => sum + day.eventCount, 0)).toBe(expected);
        });
    });
});
