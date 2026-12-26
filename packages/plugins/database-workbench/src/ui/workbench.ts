import type {
    DatabaseCellResultV1,
    DatabaseDescriptorV1,
    DatabaseIncomingForeignKeyV1,
    DatabaseNamedCellV1,
    DatabaseRowsResultV1,
    DatabaseOperationResultV1,
    DatabaseRelationsListInputV1,
    DatabaseRelationV1,
    DatabaseRelationStructureV1,
    DatabaseTargetV1,
    DatabaseTargetsListInputV1,
    DatabaseStatsReadV1,
    DatabaseStatsObservationV1,
} from '@happier-dev/plugin-sdk/database';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import { mergeAbortSignals } from '@happier-dev/plugin-sdk/async';
import { workbenchTargetKey } from '../targetIdentity.js';
import { inspectCell } from './cellInspection.js';
import { createConsoleState } from './consoleState.js';
import { createConsole, createConsoleSavedState, type WorkbenchConsole } from './console.js';
import type { DatabaseCompletionMetadata } from './completions.js';
import { createStagedEdits } from './drafts.js';
import { projectRelationPage } from './projections.js';
import { WorkbenchOperationError } from './operationError.js';
import { equivalentTargetCatalogue, readTargetCatalogue } from './targetCatalogue.js';
import { createResource, type WorkbenchResource } from './resource.js';
import { createKeyedState } from './state.js';
import { createApplyControl, projectStagedApplyInput } from './apply.js';
import { CONSOLE_RESULT_PAGE_ROWS } from './surface/pageSize.js';
import { sameRelation, mergeWorkbenchLocation, foreignKeyNavigation, incomingForeignKeyNavigation, foreignKeyBack, keyEqualityFilter } from './location.js';
import type {
    DatabaseRelations, DatabaseTargets, WorkbenchApplyOutcome, WorkbenchChange, WorkbenchLocation,
    WorkbenchOptions, WorkbenchReview, WorkbenchCellState, WorkbenchActivityResource, WorkbenchControlBinding,
    WorkbenchConflictReloadFailure,
} from './models.js';

export { WorkbenchOperationError } from './operationError.js';
function success<O extends Extract<DatabaseOperationResultV1, { ok: true }>['operation']>(result: DatabaseOperationResultV1, operation: O): Extract<DatabaseOperationResultV1, { ok: true; operation: O }> {
    if (!result.ok) throw new WorkbenchOperationError(result);
    if (result.operation !== operation) throw new TypeError('Database operation returned a different result kind');
    // The operation discriminant proves this generic correlation.
    return result as Extract<DatabaseOperationResultV1, { ok: true; operation: O }>;
}
const key = (value: unknown): string => JSON.stringify(value);
export { workbenchTargetKey } from '../targetIdentity.js';
type ReviewScope = Pick<WorkbenchChange, 'targetKey' | 'relation'>;
type DraftRow = ReviewScope & Pick<WorkbenchChange, 'rowKey'>;
const reviewKey = ({ targetKey, relation }: ReviewScope) => key([targetKey, relation.database, relation.schema, relation.name]);
export const draftKeyFromReviewKey = (scopeKey: string, rowKey: string) => key([scopeKey, rowKey]);
const draftKey = (row: DraftRow) => draftKeyFromReviewKey(reviewKey(row), row.rowKey);

const UNCHANGED_CELL_STATE: WorkbenchCellState = Object.freeze({ kind: 'unchanged' });
const REMOVED_CELL_STATE: WorkbenchCellState = Object.freeze({ kind: 'removed' });
const INSERTED_CELL_STATE: WorkbenchCellState = Object.freeze({ kind: 'inserted' });

/** Derive one cell's staged state directly from an already-read row draft with zero serialization. */
export function cellStateFromDraft(held: WorkbenchChange | undefined, column: string): WorkbenchCellState {
    if (!held) return UNCHANGED_CELL_STATE;
    if (held.change.kind === 'delete') return REMOVED_CELL_STATE;
    if (held.change.kind === 'insert') return INSERTED_CELL_STATE;
    if (!held.change.values.some(value => value.column === column)) return UNCHANGED_CELL_STATE;
    return { kind: 'edited', old: held.change.original.find(value => value.column === column)?.value };
}
type ResourceScope = Readonly<{ kind: 'rows' | 'structure'; relation: DatabaseRelationV1 }>
    | Readonly<{ kind: 'schemas' | 'relations' }>
    | Readonly<{ kind: 'access' }>
    | Readonly<{ kind: 'stats'; group: DatabaseStatsReadV1['group'] }>;
type ApplyConflict = Extract<WorkbenchApplyOutcome, { kind: 'conflict' }>;

/** A physical workbench occurrence owns this object until close/Account retirement. */
export function createWorkbenchInstance(options: WorkbenchOptions) {
    const { client } = options;
    const reads = new AbortController();
    const resources = new Map<string, { targetKey?: string; scope?: ResourceScope; resource: { invalidate(clearFailure?: boolean): void; retryFailed?(): void; dispose?(): void } }>();
    const targets = new Map<string, DatabaseDescriptorV1>();
    const local = createKeyedState<WorkbenchLocation>(() => options.location);
    const widths = createKeyedState<Readonly<Record<string, number>>>(() => ({}));
    const drafts = createStagedEdits<WorkbenchChange>(reviewKey);
    const applyOutcomes = createKeyedState<WorkbenchApplyOutcome | undefined>(() => undefined);
    const applyControls = new Map<string, WorkbenchControlBinding>();
    const consoleStores = new Map<string, ReturnType<typeof createConsoleState>>();
    const consoles = new Map<string, WorkbenchConsole>();
    const consoleSaved = createKeyedState(createConsoleSavedState);
    let closed = false;
    if (options.selectedTarget) targets.set(workbenchTargetKey(options.selectedTarget.target), options.selectedTarget);
    function retryReadDemand(targetKey: string) {
        const descriptor = targets.get(targetKey);
        if (descriptor) client.retryReadDemand?.(descriptor.target);
    }
    function resource<T>(
        resourceKey: string, load: (signal: AbortSignal) => Promise<T>, targetKey?: string, scope?: ResourceScope,
        equivalent?: (previous: T, next: T) => boolean,
    ): WorkbenchResource<T> {
        if (closed) throw new Error('Workbench instance is closed');
        const held = resources.get(resourceKey);
        // Each private key is bound to one loader/result type for this instance.
        if (held) return held.resource as WorkbenchResource<T>;
        const value = createResource(load, equivalent, targetKey === undefined ? undefined : () => retryReadDemand(targetKey));
        resources.set(resourceKey, { targetKey, scope, resource: value as WorkbenchResource<unknown> });
        return value;
    }
    function target(targetKey: string): DatabaseDescriptorV1 {
        const descriptor = targets.get(targetKey);
        if (!descriptor) throw new Error('Select a discovered database target first');
        return descriptor;
    }
    function invalidate(targetKey?: string, relation?: DatabaseRelationV1,
        { ownWrite = false, clearFailure = false }: Readonly<{ ownWrite?: boolean; clearFailure?: boolean }> = {}) {
        for (const held of resources.values()) {
            if (ownWrite && held.scope?.kind === 'access') continue;
            if (targetKey !== undefined && held.targetKey !== targetKey) continue;
            if (relation && (!held.scope || !('relation' in held.scope) || !sameRelation(held.scope.relation, relation))) continue;
            if (ownWrite && relation && held.scope?.kind !== 'rows') continue;
            held.resource.invalidate(clearFailure);
        }
    }
    // Only edits.apply publishes an exact relation. SQL writes and lost revisions still refresh the target.
    const unsubscribe = client.subscribeOwnWrites(
        change => {
            const targetKey = workbenchTargetKey(change.target);
            if ('statisticsEnabled' in change) {
                const statistics = [...resources.values()].filter(held => held.targetKey === targetKey
                    && held.scope?.kind === 'stats' && (held.scope.group === 'statements' || held.scope.group === 'indexAdvice'));
                if (statistics.length === 0) return;
                // PostgreSQL discovers the statistics extension when the read demand opens.
                client.releaseReadDemand?.(change.target);
                for (const held of statistics) held.resource.invalidate();
            } else invalidate(targetKey, change.relation, { ownWrite: true });
        },
        (target, policy) => accessResource(workbenchTargetKey(target)).accept(policy),
    );
    function accessResource(targetKey: string) {
        return resource(key(['access', targetKey]), signal => client.access(target(targetKey).target, signal), targetKey, { kind: 'access' });
    }
    const draftOff = drafts.subscribeDirty(dirty => { void client.setUnsavedChanges(dirty); });
    function structure(targetKey: string, relation: DatabaseRelationV1) {
        return resource(key(['structure', targetKey, relation]), async signal => success(await client.operation({ operation: 'relation.structure', target: target(targetKey).target, relation }, signal), 'relation.structure').structure, targetKey, { relation, kind: 'structure' });
    }
    function completionMetadata(targetKey: string, relation?: DatabaseRelationV1, qualifier?: string): DatabaseCompletionMetadata {
        const schemas = new Map<string, DatabaseRelations['schemas'][number]>();
        const relations: Awaited<ReturnType<typeof readRelationCatalogue>>['relations'] = [];
        const columns = new Map<string, DatabaseRelationStructureV1['columns'][number]>();
        for (const held of resources.values()) {
            if (held.targetKey !== targetKey) continue;
            if (held.scope?.kind === 'schemas') {
                const page = (held.resource as WorkbenchResource<DatabaseRelations>).get().data;
                for (const schema of page?.schemas ?? []) schemas.set(schema.name, schema);
            } else if (held.scope?.kind === 'relations') {
                const page = (held.resource as WorkbenchResource<Awaited<ReturnType<typeof readRelationCatalogue>>>).get().data;
                if (page) relations.push(...page.relations);
            } else if (held.scope?.kind === 'structure' && (!relation || sameRelation(held.scope.relation, relation))) {
                const detail = (held.resource as WorkbenchResource<DatabaseRelationStructureV1>).get().data;
                for (const column of detail?.columns ?? []) columns.set(column.name, column);
            }
        }
        const qualified = qualifier !== undefined && (schemas.has(qualifier) || relations.some(item => item.schema === qualifier));
        const matching = new Map(relations.filter(item => !qualified || item.schema === qualifier).map(item => [item.name, item]));
        if (qualified) return { relations: [...matching.values()] };
        return { schemas: [...schemas.values()], relations: [...matching.values()], columns: [...columns.values()] };
    }
    type RelationFilters = Pick<DatabaseRelationsListInputV1, 'schema' | 'search' | 'exactName'>;
    type RelationCursor = DatabaseRelationsListInputV1['page']['after'];
    async function readRelationCatalogue(targetKey: string, filters: RelationFilters, rows: number, signal: AbortSignal, after?: RelationCursor) {
        const result = success(await client.operation({ ...filters, operation: 'relations.list', target: target(targetKey).target,
            page: { rows, ...(after ? { after } : {}) } }, signal), 'relations.list');
        return { relations: result.relations.map(item => ({ schema: item.relation.schema, name: item.relation.name,
            kind: item.kind === 'materialized_view' ? 'matview' as const : item.kind, approxRows: item.estimatedRows ?? null,
            ...(item.size ? { size: item.size } : {}) })), completeness: result.completeness };
    }
    function consoleState(targetKey: string) {
        let held = consoleStores.get(targetKey);
        if (!held) {
            held = createConsoleState(options.consoleStorage(target(targetKey)));
            consoleStores.set(targetKey, held);
            void held.load().catch(client.presentDeviceStorageError);
        }
        return held;
    }
    function conflictAt(scope: ReviewScope): ApplyConflict | undefined {
        const held = applyOutcomes.get(reviewKey(scope));
        return held?.kind === 'conflict' ? held : undefined;
    }
    function conflictHasDraft(scope: ReviewScope, conflict: ApplyConflict): boolean {
        return conflict.why === 'relation_changed'
            ? drafts.changesIn(reviewKey(scope)).length !== 0
            : drafts.get(draftKey({ ...scope, rowKey: conflict.rowKey })) !== undefined;
    }
    function hasUncertainInsert(outcome: Extract<WorkbenchApplyOutcome, { kind: 'unknown' }>) {
        return outcome.submittedInserts.some(rowKey => drafts.get(rowKey) !== undefined);
    }
    function blocksApply(outcomeKey: string) {
        const outcome = applyOutcomes.get(outcomeKey);
        return outcome?.kind === 'unknown' || outcome?.kind === 'conflict';
    }
    /** A receipt belongs to one look at its table: going elsewhere takes it away. */
    function moveTo(next: WorkbenchLocation) {
        const { targetKey, relation, mode } = local.get('location');
        if (relation && (next.targetKey !== targetKey || next.mode !== mode || !sameRelation(next.relation, relation))) {
            const outcomeKey = reviewKey({ targetKey, relation });
            if (applyOutcomes.get(outcomeKey)?.kind === 'applied') applyOutcomes.set(outcomeKey, undefined);
        }
        local.set('location', next);
    }
    const instance = {
        scope: options.scope,
        local,
        widths,
        drafts,
        applyOutcomes,
        draftKey,
        reviewKey,
        takeBackChanges(scope: ReviewScope, rowKeys: readonly string[]) {
            drafts.takeBackMany(rowKeys.map(rowKey => draftKey({ ...scope, rowKey })));
            const outcomeKey = reviewKey(scope);
            const outcome = applyOutcomes.get(outcomeKey);
            if ((outcome?.kind === 'conflict' && !conflictHasDraft(scope, outcome))
                || (outcome?.kind === 'refused' && 'rowKey' in outcome && outcome.rowKey !== undefined && rowKeys.includes(outcome.rowKey))
                || (outcome?.kind === 'unknown' && outcome.reload?.kind === 'done' && !hasUncertainInsert(outcome))) {
                applyOutcomes.set(outcomeKey, undefined);
            }
        },
        async reloadAfterUnknownApply(scope: ReviewScope): Promise<void> {
            const outcomeKey = reviewKey(scope);
            const outcome = applyOutcomes.get(outcomeKey);
            const location = local.get('location');
            if (closed || outcome?.kind !== 'unknown' || outcome.reload?.kind === 'done'
                || location.targetKey !== scope.targetKey || !sameRelation(location.relation, scope.relation)) return;

            const page = instance.page({ ...location, mode: 'data' });
            const previous = page.get();
            page.refresh();
            await page.demand();
            if (closed || applyOutcomes.get(outcomeKey) !== outcome) return;
            const loaded = page.get();
            if (loaded.status !== 'ready' || loaded === previous) {
                const error = loaded.status === 'failed' ? loaded.error : new Error('The table was not reloaded.');
                applyOutcomes.set(outcomeKey, { ...outcome, reload: { kind: 'failed', error } });
                return;
            }
            // Browse is a readback. The original operands of staged edits stay in the draft.
            applyOutcomes.set(outcomeKey, hasUncertainInsert(outcome) ? { ...outcome, reload: { kind: 'done' } } : undefined);
        },
        async reloadConflict(row: DraftRow) {
            const conflict = conflictAt(row);
            const rowDraftKey = draftKey(row);
            const held = drafts.get(rowDraftKey);
            if (closed || !conflict || conflict.why === 'relation_changed' || conflict.rowKey !== row.rowKey
                || !held || held.change.kind === 'insert') return;

            const change = held.change;
            const columns = (change.kind === 'update' ? change.original : change.key).map(cell => cell.column);
            const outcomeKey = reviewKey(row);
            const settlesCurrentDraft = () => !closed && conflictAt(row) === conflict && drafts.get(rowDraftKey) === held;
            const recordReloadFailure = (reloadFailure: WorkbenchConflictReloadFailure) => {
                if (settlesCurrentDraft()) applyOutcomes.set(outcomeKey, { ...conflict, reloadFailure });
            };
            let result: DatabaseRowsResultV1;
            try {
                result = success(await client.operation({
                    operation: 'rows.read', target: target(row.targetKey).target, relation: row.relation, columns, order: [],
                    filter: keyEqualityFilter(change.key), page: { rows: 1 },
                }, reads.signal), 'rows.read').result;
            } catch (error) {
                return recordReloadFailure({ kind: 'failed', error });
            }
            if (!settlesCurrentDraft()) return;
            const [loaded] = result.rows;
            if (!result.completeness.complete || result.rows.length > 1) return recordReloadFailure({ kind: 'incomplete' });
            if (!loaded) return recordReloadFailure({ kind: 'missing' });
            const original: DatabaseNamedCellV1[] = [];
            const columnIndexByName = new Map<string, number>();
            for (let index = 0; index < result.columns.length; index += 1) {
                const name = result.columns[index]!.name;
                if (!columnIndexByName.has(name)) columnIndexByName.set(name, index);
            }
            for (const column of columns) {
                const columnIndex = columnIndexByName.get(column);
                const value = columnIndex === undefined ? undefined : loaded.cells[columnIndex];
                if (!value || value.type === 'partial') return recordReloadFailure({ kind: 'incomplete' });
                original.push({ column, value });
            }
            if (change.kind === 'update') drafts.stage(rowDraftKey, { ...held, change: { ...change, original } });
            applyOutcomes.set(outcomeKey, undefined);
        },
        cellState(rowKey: string, column: string): WorkbenchCellState {
            const location = local.get('location');
            if (!location.relation) return UNCHANGED_CELL_STATE;
            const held = drafts.get(draftKey({ targetKey: location.targetKey, relation: location.relation, rowKey }));
            return cellStateFromDraft(held, column);
        },
        review(selected: readonly WorkbenchChange[]): { groups: WorkbenchReview; input: JsonValue } {
            const first = selected[0];
            if (!first) return { groups: [], input: null };
            const rows = selected.map(held => {
                const change = held.change;
                if (change.kind === 'delete') {
                    return { rowKey: held.rowKey, label: held.label, kind: change.kind,
                        changes: change.key.map(cell => ({ column: cell.column, old: cell.value })) };
                }
                const originalByColumn = change.kind === 'update'
                    ? new Map(change.original.map(cell => [cell.column, cell.value] as const))
                    : undefined;
                return { rowKey: held.rowKey, label: held.label, kind: change.kind,
                    changes: change.values.map(value => ({ column: value.column, new: value.value,
                        ...(originalByColumn ? { old: originalByColumn.get(value.column) } : {}) })) };
            });
            return { groups: [{ relation: first.relation, rows }],
                input: projectStagedApplyInput(client, target(first.targetKey).target, first.relation, selected) };
        },
        target,
        retryReadDemand,
        releaseTargetReads(targetKey: string) {
            const descriptor = targets.get(targetKey);
            if (descriptor) client.releaseReadDemand?.(descriptor.target);
            // Failed reads describe the released connection.
            invalidate(targetKey, undefined, { clearFailure: true });
        },
        renewStatisticsDemand(targetKey: string, group: DatabaseStatsReadV1['group'], hasAvailableSample = true) {
            if (group !== 'statements') return;
            const descriptor = target(targetKey);
            // PostgreSQL discovers the statistics extension when the read demand opens.
            if (descriptor.engine === 'postgresql' || !hasAvailableSample) {
                client.releaseReadDemand?.(descriptor.target);
            }
        },
        activity(targetKey: string, request: Extract<DatabaseStatsReadV1, { group: 'activity' }>): WorkbenchActivityResource<DatabaseStatsObservationV1> {
            if (closed) throw new Error('Workbench instance is closed');
            const resourceKey = key(['activity', targetKey, request]);
            const held = resources.get(resourceKey);
            if (held) return held.resource as WorkbenchActivityResource<DatabaseStatsObservationV1>;
            if (!options.activityResource) throw new Error('Activity requires the host presented-demand resource owner');
            const descriptor = target(targetKey);
            const value = options.activityResource({ read: async ({ signal }) => success(await client.operation({
                operation: 'stats.read', target: descriptor.target, request,
            }, signal), 'stats.read').observation });
            resources.set(resourceKey, { targetKey, resource: value });
            return value;
        },
        /** One statements/tables/indexes read per open or Refresh; the producer owns ranking and coverage. */
        stats(targetKey: string, request: Exclude<DatabaseStatsReadV1, { group: 'activity' }>): WorkbenchResource<DatabaseStatsObservationV1> {
            return resource(key(['stats', targetKey, request]), async signal => success(await client.operation({
                operation: 'stats.read', target: target(targetKey).target, request,
            }, signal), 'stats.read').observation, targetKey, { kind: 'stats', group: request.group });
        },
        lastLook(targetKey: string) {
            if (closed) throw new Error('Workbench instance is closed');
            if (!options.lastLook) throw new Error('Statements comparison requires the host device-local last-look owner');
            return options.lastLook(target(targetKey).target);
        },
        consoleState,
        consoleSavedState: consoleSaved.get,
        statementRanges: options.statementRanges,
        client,
        targets(scope: DatabaseTargetsListInputV1['scope']) {
            return resource<DatabaseTargets>(key(['targets', scope]),
                signal => readTargetCatalogue(client, scope, signal, targets, options.selectedTarget),
                undefined, undefined, equivalentTargetCatalogue);
        },
        machineDisplayName(targetKey: string) {
            const { serverId, machineId } = target(targetKey).placement;
            return resource(key(['machineDisplayName', serverId, machineId]), async signal => {
                const machine = await client.machineDisplayName?.({ serverId, machineId }, { signal });
                return machine?.status === 'ready' ? machine.displayName : null;
            });
        },
        completionMetadata,
        /** Schema page only. Expanded groups demand their own relation page. */
        relations(targetKey: string, after?: string) {
            return resource<DatabaseRelations>(key(['schemas', targetKey, after]), async signal => {
                const result = success(await client.operation({ operation: 'schemas.list', target: target(targetKey).target,
                    page: { rows: options.cataloguePageRows, ...(after ? { after } : {}) } }, signal), 'schemas.list');
                return { schemas: result.schemas.map(schema => ({ name: schema.name, relations: [] })), completeness: result.completeness };
            }, targetKey, { kind: 'schemas' });
        },
        schemaRelations(targetKey: string, schema: string, after?: RelationCursor) {
            return resource(key(['relations', targetKey, schema, after]), signal =>
                readRelationCatalogue(targetKey, { schema }, options.cataloguePageRows, signal, after), targetKey, { kind: 'relations' });
        },
        searchRelations(targetKey: string, search: string, after?: RelationCursor) {
            // The mounted search owns this page. Typing does not retain every query in the Workbench's resource map.
            return createResource(async signal => {
                const cancellation = mergeAbortSignals([reads.signal, signal]);
                try { return await readRelationCatalogue(targetKey, { search }, options.cataloguePageRows, cancellation.signal, after); }
                finally { cancellation.dispose(); }
            }, undefined, () => retryReadDemand(targetKey));
        },
        relationSummary(targetKey: string, relation: DatabaseRelationV1) {
            return resource(key(['relationSummary', targetKey, relation]), async signal =>
                (await readRelationCatalogue(targetKey, { schema: relation.schema, exactName: relation.name }, 1, signal)).relations[0],
                targetKey, { relation, kind: 'rows' });
        },
        structure,
        page(location: WorkbenchLocation) {
            if (!location.relation) throw new Error('Select a relation first');
            const relation = location.relation;
            return resource(key(['page', location.targetKey, relation, location.conditions, location.sort, location.columns, location.page]), async signal => {
                const detail = structure(location.targetKey, relation);
                const [metadataDemand, page] = await Promise.allSettled([
                    detail.demandAnswer(),
                    client.operation({ operation: 'rows.read', target: target(location.targetKey).target, relation,
                        columns: [...location.columns], order: [...location.sort], ...(location.conditions ? { filter: location.conditions } : {}),
                        page: { rows: location.page.rows, ...(location.page.continuation ? { continuation: location.page.continuation } : {}) } }, signal),
                ]);
                if (metadataDemand.status === 'rejected') throw metadataDemand.reason;
                const metadata = detail.get();
                if (!metadata.data) throw metadata.error;
                if (page.status === 'rejected') throw page.reason;
                const result = success(page.value, 'rows.read').result;
                const projected = projectRelationPage(result, metadata.data);
                const rowsByKey = new Map(projected.rows.map(row => [row.rowKey, row] as const));
                const columnNames = result.columns.map(column => column.name);
                const columnIndexByName = new Map<string, number>();
                for (let index = 0; index < columnNames.length; index += 1) {
                    const name = columnNames[index]!;
                    if (!columnIndexByName.has(name)) columnIndexByName.set(name, index);
                }
                const foreignKeysByName = new Map(metadata.data.foreignKeys.map(fk => [fk.name, fk] as const));
                const capability = metadata.data.capabilities.find(item => item.operation === 'edits.apply');
                const available = capability?.available === true;
                return { ...projected, insertColumns: metadata.data.columns, page: { offset: location.page.offset, limit: location.page.rows, approxTotal: result.estimate ?? null,
                    hasNext: !result.completeness.complete && result.completeness.continuation?.kind === 'keyset' || !result.completeness.complete && result.completeness.continuation?.kind === 'offset' },
                    sort: location.sort, conditions: location.conditions,
                    foreignKey(rowKey: string, constraintName: string) {
                        const row = rowsByKey.get(rowKey);
                        const foreignKey = foreignKeysByName.get(constraintName);
                        if (!row || !foreignKey) return { status: 'unavailable' as const, reason: 'missing_key' as const };
                        return foreignKeyNavigation(local.get('location'), foreignKey, columnNames, row.cells);
                    },
                    incomingForeignKeys: metadata.data.incomingForeignKeys ?? [],
                    // The columns whose value alone tells rows apart: a whole-table unique index on that one column.
                    uniqueColumns: metadata.data.indexes.flatMap(index => index.unique && !index.primary && index.predicate === undefined
                        && index.columns.length === 1 && index.columns[0]!.kind === 'column' ? [index.columns[0]!.column] : []),
                    incomingForeignKey(rowKey: string, reference: DatabaseIncomingForeignKeyV1) {
                        const row = rowsByKey.get(rowKey);
                        if (!row) return { status: 'unavailable' as const, reason: 'missing_key' as const };
                        return incomingForeignKeyNavigation(local.get('location'), reference, columnNames, row.cells);
                    },
                    exportInput(rowKeys: readonly string[], format: 'csv' | 'json') {
                        const selected = new Set(rowKeys);
                        return { format, result: { columns: result.columns,
                            rows: result.rows.filter((_row, index) => selected.has(projected.rows[index]!.rowKey)).map(({ cells }) => ({ cells })),
                            completeness: result.completeness } };
                    },
                    capabilities: { edit: available, insert: available, delete: available,
                        ...(capability?.available === false ? { reason: capability.reason } : {}) },
                    cellValue: readCell,
                    inspectCell(rowKey: string, column: string) {
                        const row = rowsByKey.get(rowKey);
                        const columnIndex = columnIndexByName.get(column);
                        const cell = row && columnIndex !== undefined ? row.cells[columnIndex] : undefined;
                        if (!cell) throw new Error('Select a loaded cell first');
                        return inspectCell(cell, range => readCell(rowKey, column, range));
                    } };
                async function readCell(rowKey: string, column: string, range: Parameters<import('./models.js').WorkbenchCellRead>[2]): Promise<DatabaseCellResultV1> {
                    const row = rowsByKey.get(rowKey);
                    if (!row?.identity) throw new Error('This result has no row identity for value inspection');
                    const cell = resource(key(['cell', location.targetKey, relation, row.identity.key, column, range]), async signal => {
                        const value = success(await client.operation({ operation: 'cell.read', target: target(location.targetKey).target,
                            relation, key: row.identity!.key, column, range }, signal), 'cell.read');
                        return { value: value.value, completeness: value.completeness };
                    }, location.targetKey, { relation, kind: 'rows' });
                    await cell.demand();
                    const held = cell.get();
                    if (held.status === 'failed') throw held.error;
                    return held.data!;
                }
            }, location.targetKey, { relation, kind: 'rows' });
        },
        access: accessResource,
        console(targetKey: string): WorkbenchConsole {
            let held = consoles.get(targetKey);
            if (!held) { held = createConsole(instance, targetKey, CONSOLE_RESULT_PAGE_ROWS); consoles.set(targetKey, held); }
            return held;
        },
        async navigate(intent: Partial<WorkbenchLocation>, signal?: AbortSignal) {
            const next = mergeWorkbenchLocation(local.get('location'), intent);
            await client.navigate(next, signal);
            signal?.throwIfAborted();
            moveTo(next);
            return next;
        },
        /** Go to the database's root, where a link straight to a place reopens from, so Back reaches the rail. */
        async openRoot() {
            await client.openRoot();
        },
        /** The host moved the page (its Back, Forward or a link): take its place without writing it back. */
        adopt(place: Pick<WorkbenchLocation, 'mode' | 'relation'>) {
            const current = local.get('location');
            if (current.mode === place.mode && sameRelation(current.relation, place.relation)) return;
            moveTo(mergeWorkbenchLocation(current, { mode: place.mode, relation: place.relation }));
        },
        async back() {
            const previous = foreignKeyBack(local.get('location'));
            if (previous) { await client.navigate(previous); moveTo(previous); }
        },
        refreshTableStatistics(targetKey: string) {
            retryReadDemand(targetKey);
            for (const { targetKey: owner, scope, resource } of resources.values()) {
                if (owner === targetKey && scope?.kind === 'stats' && (scope.group === 'tables' || scope.group === 'indexes')) {
                    resource.invalidate();
                }
            }
        },
        /** The database's Machine is back: what failed while it was away is read again, and answers stay. */
        retryFailedReads(targetKey: string) {
            for (const { targetKey: owner, resource } of resources.values()) {
                if (owner === targetKey) resource.retryFailed?.();
            }
        },
        /** The selected view's Refresh settles with its read, so the control that asked shows it running. */
        refresh(targetKey?: string, relation?: DatabaseRelationV1): Promise<void> | undefined {
            if (targetKey === undefined) {
                for (const key of targets.keys()) retryReadDemand(key);
            } else retryReadDemand(targetKey);
            invalidate(targetKey, relation);
            const location = local.get('location');
            if (!relation || location.targetKey !== targetKey || !sameRelation(location.relation, relation)) return;
            // The selected view's Refresh is demand even if its subscription is being reattached.
            if (location.mode === 'data') return instance.page(location).demand({ borrow: false });
            if (location.mode === 'structure') return structure(location.targetKey, relation).demand({ borrow: false });
        },
        apply(relation: DatabaseRelationV1, targetKey = local.get('location').targetKey): WorkbenchControlBinding & { disabled: boolean } {
            const scope = { targetKey, relation };
            const controlKey = reviewKey(scope);
            let held = applyControls.get(controlKey);
            if (!held) {
                held = createApplyControl({ drafts, readChanges: () => drafts.changesIn(controlKey), draftKey, target, client, isClosed: () => closed,
                    blocksApply: () => blocksApply(controlKey),
                    holdPageForWrite: () => {
                        const location = local.get('location');
                        if (location.mode === 'data' && location.targetKey === targetKey && sameRelation(location.relation, relation)) {
                            return instance.page(location).holdForWrite();
                        }
                    },
                    onOutcome: outcome => {
                        applyOutcomes.set(controlKey, outcome?.kind === 'conflict' && !conflictHasDraft(scope, outcome) ? undefined : outcome);
                    } }, targetKey, relation);
                applyControls.set(controlKey, held);
            }
            return { ...held, disabled: blocksApply(controlKey) };
        },
        close() { if (closed) return; closed = true; unsubscribe(); draftOff(); reads.abort(); for (const console of consoles.values()) console.close(); consoles.clear(); applyControls.clear(); for (const held of resources.values()) held.resource.dispose?.(); resources.clear(); targets.clear(); consoleStores.clear(); drafts.discard(); },
    };
    return instance;
}
export type WorkbenchInstance = ReturnType<typeof createWorkbenchInstance>;
