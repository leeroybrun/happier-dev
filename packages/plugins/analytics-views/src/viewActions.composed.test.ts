import { normalizePluginActionInputHintsV2 } from '@happier-dev/protocol/plugins/actions/v2';
import { describe, expect, it, vi } from 'vitest';
import {
    DatabaseStatementReadSavedQueryInputV1Schema, encodeAnalyticsViewArtifact,
    type AnalyticsViewDefinitionInputV1, type SavedDatabaseQueryRefV1,
} from '@happier-dev/database-protocol/v1';
import type { JsonValue, PluginContributionRef } from '@happier-dev/plugin-sdk';
import { databaseActionLocalIdV1, parsePluginHostActionInvocation, parseQualifiedPluginActionId, type ActionsService } from '@happier-dev/plugin-sdk/actions';
import {
    DATABASE_PLUGIN_ID_V1, DATABASE_STATEMENT_RUN_ACTION_ID_V1, TELEMETRY_ANALYTICS_SCHEMAS_V1,
    TELEMETRY_EVENTS_OVERVIEW_ACTION_ID_V1, TELEMETRY_FUNNEL_READ_ACTION_ID_V1,
} from '@happier-dev/plugin-sdk/database';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { createWorkBoardArtifactBoundary } from '../../../protocol/src/boards/workBoardArtifactV1.testkit.js';
import { createWorkBoardArtifactPortV1 } from '../../../protocol/src/boards/workBoardArtifactV1.js';
import { createWorkBoardV1 } from '../../../protocol/src/boards/workBoardV1.js';
import { createWorkBoardWidgetActionPortV1 } from '../../../protocol/src/widgets/workBoardWidgetActionPortV1.js';
import { ArtifactActionInputSchemasV1, ArtifactActionOutputSchemasV1 } from '../../../protocol/src/artifacts/artifactActionsV1.js';
import { createPluginTestkit, createTestResourceInvocationContext } from '@happier-dev/plugin-sdk/testing';
import { WidgetInstanceActionInputSchemasV1 } from '../../../protocol/src/widgets/actionsV1.js';
import { composeWidgetGroupContextV1 } from '../../../protocol/src/widgets/widgetActionInputResolverV1.js';
import { resolveConfiguredWidgetInputs } from '../../../protocol/src/widgets/widgetInputAdmissionV1.js';
import { DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1 } from '../../../protocol/src/deployments/deploymentActionIdsV1.js';
import { ANALYTICS_VIEW_ACTION_IDS, ANALYTICS_VIEW_DETAIL_RESOURCE_ID, ANALYTICS_VIEW_DOCUMENT_ID, ANALYTICS_VIEW_WIDGET_ID, ANALYTICS_VIEWS_PLUGIN_ID } from './actionIds.js';
import { createRegisteredWorkbenchFixture, definitionRead, sourceRefusalCode } from './databaseWorkbench.testkit.js';
import { plugin as registeredPlugin } from './manifest.js';
import { ANALYTICS_VIEW_HOSTED_REQUIRES_VERIFIED_REVISION_V1 } from './viewContract.js';
import { ANALYTICS_VIEW_ARTIFACT_KIND_V1 } from './viewArtifact.js';
import { analyticsViewContext, AnalyticsViewDetailSchema } from './viewDetail.js';

const artifactId = 'c0aecc53-6cca-4a2d-b103-f3d0947abedf';
const savedQuery = { ownerAccountId: 'query-owner', rowId: 'query', revision: 3 } as const;
const source = { kind: 'database-query', savedQuery } as const;
const sourcePlugin = DATABASE_PLUGIN_ID_V1;
const surface = { serverId: 'home', accountId: 'view-owner', owner: { kind: 'workBoard', boardId: 'board' } } as const;
const revision = { headerVersion: 1, bodyVersion: 1 };
const repinnedSource = { ...source, savedQuery: { ...savedQuery, rowId: 'query:4', revision: 4 } };
const statementRequest = (savedQueryRef: SavedDatabaseQueryRefV1 = savedQuery, parameters: JsonValue = []) =>
    ({ operation: 'statement.run', mode: 'read', savedQuery: savedQueryRef, parameters });

describe('hosted view edits through the Artifact transaction', () => {
    it.each([false, true])('preserves the hosted link and uses only the Artifact owner, stale=%s', async stale => {
        const admittedAccount = 'team-editor';
        const agentSession = 'editor-agent-session';
        const hostedDataViewId = 'hosted-orders';
        const originalBody = JSON.stringify({
            v: 1, source, presentation: { kind: 'table' }, hostedDataViewId,
        });
        let body = originalBody;
        const executedActions: string[] = [];
        const plugin = registeredPlugin;
        const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin });
        const unavailable = () => { throw new Error('Unexercised Actions service boundary'); };
        const execute = async (action: string, input: unknown): Promise<unknown> => {
            executedActions.push(action);
            if (action === 'artifact.get') {
                return { artifact: {
                    artifactId, revision, ownerAccountId: surface.accountId,
                    header: { kind: ANALYTICS_VIEW_ARTIFACT_KIND_V1, title: 'Recent orders' }, body,
                    access: 'edit', publicAudience: 'none', seq: 1, createdAt: 1, updatedAt: 1,
                } };
            }
            if (action === 'artifact.update') {
                const update = ArtifactActionInputSchemasV1['artifact.update'].parse(input);
                expect(update.expectedRevision).toEqual(revision);
                if (stale) throw new PluginError({ code: 'version_mismatch' });
                if (!('body' in update) || typeof update.body !== 'string') throw new Error('Expected the new view definition');
                body = update.body;
                return { artifactId, revision: { headerVersion: 2, bodyVersion: 2 } };
            }
            throw new Error(`Unexpected fixture Action ${action}`);
        };
        const parameters = [{ type: 'text', value: 'paid' }];
        try {
            const result = kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.update, {
                artifactId, expectedRevision: revision, source, title: 'Recent orders', presentation: { kind: 'table' }, parameters,
            }, {
                requesterAccount: { accountId: admittedAccount }, sessionId: agentSession, agentCaller: true, surface: 'agent',
                services: { actions: {
                    execute: execute as ActionsService['execute'],
                    observe: unavailable,
                    executeAdmittedTargetedOperation: unavailable,
                    observeAdmittedTargetedOperation: unavailable,
                    executeWithExecutionOrigin: unavailable,
                    executeAdmittedTargetedOperationWithExecutionOrigin: unavailable,
                } },
            });
            if (!stale) {
                await expect(result).resolves.toEqual({
                    artifactId, revision: { headerVersion: 2, bodyVersion: 2 }, executableChanged: true,
                });
                expect(JSON.parse(body)).toEqual({ ...JSON.parse(originalBody), parameters });
            } else {
                await expect(result).rejects.toMatchObject({ code: 'version_mismatch' });
                expect(body).toBe(originalBody);
            }
            expect(executedActions).toEqual(['artifact.get', 'artifact.update']);
        } finally {
            await kit.dispose();
        }
    });
});

describe('analytics view through declared Actions and the WorkBoard owner', () => {
    it.each([
        { measure: 'visits', collectorMachineId: 'collector' },
        { measure: 'visits' },
        { measure: 'bounceRate', collectorMachineId: 'collector' },
        { measure: 'bounceRate' },
        { measure: 'conversionFromStart', collectorMachineId: 'collector' },
        { measure: 'conversionFromStart' },
    ] as const)('saves and reopens $measure using its admitted source on $collectorMachineId', async test => {
        const { measure } = test;
        const machineId = 'collectorMachineId' in test ? test.collectorMachineId : undefined;
        const kit = await createPluginTestkit({ manifest: registeredPlugin.manifest, module: registeredPlugin });
        const bucketMs = 60_000;
        const since = Date.UTC(2026, 11, 5);
        const range = { from: since + bucketMs, to: since + 3 * bucketMs };
        const selection = { serverId: 'home', environmentId: 'prod', since, until: since + 2 * bucketMs };
        const query = measure === 'conversionFromStart'
            ? { operation: 'funnel', input: machineId ? { ...selection, funnelId: 'checkout', comparisonBucketMs: bucketMs }
                : { ...selection, steps: [{ event: 'checkout_started' }, { event: 'purchase' }], bucketMs } } as const
            : { operation: 'overview', input: { ...selection, bucketMs, limit: 1, includeVisitMetrics: true } } as const;
        const definition = { title: measure === 'conversionFromStart' ? 'Checkout' : measure,
            source: { kind: 'product-analytics', query, ...(machineId ? { collectorMachineId: machineId } : {}) },
            presentation: { kind: 'chart', measure },
        } as const;
        const selectedAction = measure === 'conversionFromStart' ? TELEMETRY_FUNNEL_READ_ACTION_ID_V1 : TELEMETRY_EVENTS_OVERVIEW_ACTION_ID_V1;
        const expectedSource = { ...query.input, since: range.from, until: range.to };
        const parsedSchema = measure === 'conversionFromStart'
            ? (machineId ? TELEMETRY_ANALYTICS_SCHEMAS_V1.funnelRead.input : TELEMETRY_ANALYTICS_SCHEMAS_V1.funnelRead.hostedInput)
            : TELEMETRY_ANALYTICS_SCHEMAS_V1.overview.input;
        const previous = { visits: 9, bounces: 8, buckets: [{ at: since, visits: 9, bounces: 8 }] };
        const unrelatedTrend = { totalEvents: 100, uniqueActors: 12, buckets: [{ at: range.from, events: 100, uniqueActors: 12 }] };
        const emptyBreakdown = { rows: [], hasMore: false };
        const output = measure === 'conversionFromStart'
            ? TELEMETRY_ANALYTICS_SCHEMAS_V1.funnelRead.result.parse({
                definition: null, steps: [], conversionBuckets: [{ at: range.from, conversionFromStart: 0.6 }],
            })
            : TELEMETRY_ANALYTICS_SCHEMAS_V1.overview.result.parse({
                trend: unrelatedTrend, previous: unrelatedTrend, pageviews: unrelatedTrend,
                visitMetrics: { previous, current: { visits: 4, bounces: 1, buckets: [
                    { at: range.from, visits: 4, bounces: 1 }, { at: range.from + bucketMs, visits: 0, bounces: 0 },
                ] } },
                breakdowns: { device: emptyBreakdown, service: emptyBreakdown, path: null, referrer: null, event: null, browser: null },
            });
        let saved: { header: Record<string, unknown>; body: string } | undefined;
        const unused = (): never => { throw new Error('Unexercised Actions service boundary'); };
        const execute = (accountId: string) => async (action: string | PluginContributionRef, input: unknown, options?: { machineId?: string }): Promise<unknown> => {
            if (action === 'artifact.create') {
                saved = input as typeof saved;
                return { artifactId, revision };
            }
            if (action === 'artifact.get') {
                return { artifact: { ...saved, artifactId, revision, ownerAccountId: surface.accountId,
                    access: 'view', publicAudience: 'none', seq: 1, createdAt: 1, updatedAt: 1 } };
            }
            expect(options?.machineId).toBe(machineId);
            if (machineId) {
                expect(action).toEqual(parseQualifiedPluginActionId(selectedAction));
                expect(parsedSchema.parse(input)).toEqual(expectedSource);
            } else {
                expect(action).toBe(DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1);
                expect(input).toEqual({ operation: query.operation, input: expectedSource });
                parsedSchema.parse(expectedSource);
            }
            if (accountId === 'refused-reader') throw new PluginError({ code: 'deployment_access_denied' });
            return machineId ? output : { ok: true, result: output };
        };
        function invocation(accountId: string) {
            return { requesterAccount: { accountId },
                ...(accountId === surface.accountId ? {} : { surface: 'agent' as const, agentCaller: true, sessionId: 'another-account-session' }),
                services: { actions: {
                    execute: execute(accountId) as ActionsService['execute'], observe: unused,
                    executeAdmittedTargetedOperation: unused, observeAdmittedTargetedOperation: unused,
                    executeWithExecutionOrigin: unused, executeAdmittedTargetedOperationWithExecutionOrigin: unused,
                } } };
        }
        const values = measure === 'visits' ? [4, 0] : measure === 'bounceRate' ? [0.25] : [0.6];
        const rows = values.map((value, index) => ({ key: new Date(range.from + index * bucketMs).toISOString(), value, partial: false }));
        const periods = values.map((value, index) => ({ period: { from: range.from + index * bucketMs, to: range.from + (index + 1) * bucketMs }, value }));
        try {
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.create, definition, invocation(surface.accountId))).resolves.toMatchObject({ artifactId });
            expect(JSON.parse(saved!.body)).toMatchObject({ source: definition.source, presentation: definition.presentation });
            const reader = invocation('view-reader');
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId, range }, reader)).resolves.toMatchObject({ measure, chart: { rows } });
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.readSeries, { viewRef: { artifactId, revision }, range }, reader))
                .resolves.toMatchObject({ periods, provenance: { queryRef: { artifactId, revision } },
                    ...(measure === 'visits' ? {} : { missingPeriods: [{ from: range.from + bucketMs, to: range.to }] }) });
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId, range }, invocation('refused-reader')))
                .rejects.toMatchObject({ code: 'deployment_access_denied' });
        } finally {
            await kit.dispose();
        }
    });

    it('previews and opens hosted checkout conversion with the requested period in the chart and its detail context', async () => {
        const kit = await createPluginTestkit({ manifest: registeredPlugin.manifest, module: registeredPlugin });
        const resource = kit.registration('resources', ANALYTICS_VIEW_DETAIL_RESOURCE_ID);
        if (!resource) throw new Error('The saved-view detail is unavailable');
        const bucketMs = 60_000;
        const window = { serverId: 'home', environmentId: 'prod', since: 0, until: bucketMs, bucketMs };
        const range = { from: bucketMs, to: 2 * bucketMs };
        const definition = { title: 'Checkout',
            source: { kind: 'product-analytics', query: { operation: 'funnel', input: {
                ...window, steps: [{ event: 'checkout_started' }, { event: 'purchase' }],
            } } },
            presentation: { kind: 'chart', measure: 'conversionFromStart' },
        } satisfies AnalyticsViewDefinitionInputV1;
        let authored = encodeAnalyticsViewArtifact(definition);
        let environmentId = 'prod';
        let artifactReads = 0;
        let hostedReads = 0;
        let conversion = 0.4;
        let artifactChanged: (() => void) | undefined;
        const publish = new Map<string, () => void>();
        const unavailable = () => { throw new Error('Unexercised Actions service boundary'); };
        const execute = async (action: string, input: unknown): Promise<unknown> => {
            if (action === 'artifact.get') {
                artifactReads++;
                return { artifact: { ...authored, artifactId, revision, ownerAccountId: surface.accountId, access: 'owner',
                    publicAudience: 'none', seq: 1, createdAt: 1, updatedAt: 1 } };
            }
            if (action !== DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1) return unavailable();
            hostedReads++;
            expect(input).toMatchObject({ operation: 'funnel', input: { environmentId, since: range.from, until: range.to } });
            return { ok: true, result: { definition: null, steps: [],
                conversionBuckets: [{ at: range.from, conversionFromStart: conversion }],
            } };
        };
        const observe: ActionsService['observe'] = async (action, input, invalidate) => {
            if (action === 'artifact.get') {
                artifactChanged = invalidate;
                return { dispose() { artifactChanged = undefined; } };
            }
            if (action !== DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1) return unavailable();
            expect(input).toEqual({ serverId: 'home', environmentId });
            const watchedEnvironment = environmentId;
            publish.set(watchedEnvironment, invalidate);
            return { dispose() { publish.delete(watchedEnvironment); } };
        };
        const invocation = { requesterAccount: { accountId: surface.accountId }, services: { actions: {
            execute: execute as ActionsService['execute'], observe,
            executeAdmittedTargetedOperation: unavailable, observeAdmittedTargetedOperation: unavailable,
            executeWithExecutionOrigin: unavailable, executeAdmittedTargetedOperationWithExecutionOrigin: unavailable,
        } } };
        const rows = [{ key: new Date(range.from).toISOString(), value: 0.4, partial: false }];
        try {
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { definition, range }, invocation)).resolves.toMatchObject({
                chart: { style: 'line', rows },
            });
            expect(artifactReads).toBe(0);
            const demand = createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'checkout', launchInput: { artifactId, range } },
                readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input, invocation) }),
                observeAction: (ref, input, invalidate) => kit.observeAction(ref.localId, input,
                    Object.assign(() => invalidate(), { retire: invalidate }), invocation),
            });
            const readDetail = async () => JSON.parse(String(await resource.read(demand)));
            const invalidated = vi.fn();
            const subscription = await resource.observe(invalidated, demand);
            try {
                expect(hostedReads).toBe(1);
                const detail = await readDetail();
                expect(detail).toMatchObject({ detail: { dimensions: ['period'], period: range } });
                expect(detail.document.root.children).toEqual(expect.arrayContaining([expect.objectContaining({
                    kind: 'chart', data: { kind: 'value', value: { rows } },
                })]));
                expect(invalidated).not.toHaveBeenCalled();
                const previousArtifactReads = artifactReads;
                conversion = 0.6;
                expect(publish.has('prod')).toBe(true);
                publish.get('prod')?.();
                expect(invalidated).toHaveBeenCalledTimes(1);
                expect(artifactReads).toBe(previousArtifactReads);
                expect(hostedReads).toBe(2);
                const updated = await readDetail();
                expect(updated.document.root.children).toEqual(expect.arrayContaining([expect.objectContaining({
                    kind: 'chart', data: { kind: 'value', value: { rows: [{ ...rows[0], value: conversion }] } },
                })]));
                expect(hostedReads).toBe(3);

                environmentId = 'staging';
                authored = encodeAnalyticsViewArtifact({ ...definition, source: { ...definition.source,
                    query: { ...definition.source.query, input: { ...definition.source.query.input, environmentId } },
                } });
                artifactChanged?.();
                await vi.waitFor(() => expect(invalidated).toHaveBeenCalledTimes(2));
                expect([...publish.keys()]).toEqual(['staging']);
                expect(hostedReads).toBe(3);

                conversion = 0.8;
                publish.get('staging')?.();
                expect(invalidated).toHaveBeenCalledTimes(3);
                expect((await readDetail()).document.root.children).toEqual(expect.arrayContaining([expect.objectContaining({
                    kind: 'chart', data: { kind: 'value', value: { rows: [{ ...rows[0], value: conversion }] } },
                })]));
            } finally {
                await subscription.dispose();
            }
            expect(publish.size).toBe(0);
        } finally {
            await kit.dispose();
        }
    });

    it('previews, saves and reopens a database chart through the authorized source', async () => {
        const plugin = registeredPlugin;
        const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin });
        const workbench = await createRegisteredWorkbenchFixture([savedQuery], {
            queryViewers: ['chart-viewer', 'refused'],
            connectionViewers: ['chart-viewer'],
        }, [{ period: '2026-12-09', total: 4 }, { period: '2026-12-10', total: 2 }]);
        const resource = kit.registration('resources', ANALYTICS_VIEW_DOCUMENT_ID);
        if (!resource) throw new Error('The saved-view document is unavailable');
        let saved: { header: Record<string, unknown>; body: string } | undefined;
        function bindRequester(accountId: string, sessionId?: string) {
            const execute = async (action: string | PluginContributionRef, input: JsonValue) => {
                if (typeof action === 'object') return workbench.invoke(action, input, accountId, sessionId);
                if (action === 'artifact.create') {
                    saved = input as typeof saved;
                    return { artifactId, revision };
                }
                if (action === 'artifact.get') return ArtifactActionOutputSchemasV1['artifact.get'].parse({
                    artifact: saved && {
                        ...saved, artifactId, revision, ownerAccountId: surface.accountId, access: 'view',
                        publicAudience: 'none', seq: 1, createdAt: 1, updatedAt: 1,
                    },
                });
                throw new Error(`Unexpected fixture Action ${action}`);
            };
            const unavailable = () => { throw new Error('Unexercised Actions service boundary'); };
            return { requesterAccount: { accountId },
                ...(sessionId ? { surface: 'agent' as const, agentCaller: true, sessionId } : {}),
                services: { actions: {
                    execute: execute as ActionsService['execute'],
                    observe: unavailable,
                    executeAdmittedTargetedOperation: unavailable,
                    observeAdmittedTargetedOperation: unavailable,
                    executeWithExecutionOrigin: unavailable,
                    executeAdmittedTargetedOperationWithExecutionOrigin: unavailable,
                } satisfies ActionsService } };
        }
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-10T12:00:00Z'));
        try {
            const definition = {
                title: 'Recent orders', source,
                presentation: { kind: 'chart', series: { periodColumn: 'period', measureColumn: 'total', granularity: 'day' } },
            } satisfies AnalyticsViewDefinitionInputV1;
            const chart = { style: 'line', rows: [
                { key: '2026-12-09T00:00:00.000Z', value: 4, partial: false },
                { key: '2026-12-10T00:00:00.000Z', value: 2, partial: true },
            ] };
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { definition, includeTrust: true }, bindRequester('chart-viewer')))
                .resolves.toMatchObject({ chart, trustStatus: 'draft' });
            expect(saved).toBeUndefined();
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { definition }, bindRequester('refused', 'refused-agent-session')))
                .rejects.toMatchObject({ code: sourceRefusalCode });
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.create, definition, bindRequester(surface.accountId)))
                .resolves.toMatchObject({ artifactId });
            const document = JSON.parse(String(await resource.read(createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'board-orders-chart', launchInput: { artifactId } },
                readAction: async (ref, input) => ({
                    ok: true, result: await kit.invokeAction(ref.localId, input, bindRequester('chart-viewer')),
                }),
            }))));
            expect(document.root.children).toEqual(expect.arrayContaining([expect.objectContaining({
                kind: 'chart', style: chart.style, data: { kind: 'value', value: { rows: chart.rows } },
            })]));
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId }, bindRequester('refused')))
                .rejects.toMatchObject({ code: sourceRefusalCode });
            expect(workbench.readSecretsFor).toEqual(['chart-viewer', 'chart-viewer']);
        } finally {
            clock.mockRestore();
            try { await kit.dispose(); }
            finally { await workbench.dispose(); }
        }
    });

    it('creates a Home-backed Saved View without a Machine and reads it under the viewer’s identity', async () => {
        const boardBoundary = createWorkBoardArtifactBoundary([createWorkBoardV1({ id: surface.owner.boardId, name: 'Product' })]);
        const boardStore = createWorkBoardArtifactPortV1({ ...boardBoundary.transport, ...boardBoundary.forAccount(surface.accountId) });
        const boards = createWorkBoardWidgetActionPortV1(boardStore);
        const kit = await createPluginTestkit({ manifest: registeredPlugin.manifest, module: registeredPlugin });
        const widget = registeredPlugin.manifest.contributes?.ui?.views?.find(view => view.id === ANALYTICS_VIEW_WIDGET_ID);
        const resource = kit.registration('resources', ANALYTICS_VIEW_DOCUMENT_ID);
        if (widget?.container !== 'widget' || !widget.inputs || !resource) throw new Error('The saved-view definition is unavailable');
        const descriptor = { inputs: normalizePluginActionInputHintsV2(widget.inputs), inputSchema: widget.inputSchema };
        const bucketMs = 3_600_000;
        const query = { operation: 'trend', input: { serverId: 'home', environmentId: 'prod', since: 0, until: 1.5 * bucketMs, bucketMs } } as const;
        const productSource = { kind: 'product-analytics', query } as const;
        const presentation = { kind: 'chart', measure: 'events' } as const;
        let saved: { header: Record<string, unknown>; body: string } | undefined;
        let writes = 0;
        const lists: string[] = [];
        const reads: string[] = [];
        const queryInputs: unknown[] = [];
        const unavailable = () => { throw new Error('Unexercised Actions service boundary'); };
        function bindRequester(accountId: string) {
            const signal = new AbortController().signal;
            const execute = async (action: string, input: unknown): Promise<unknown> => {
                if (action === 'artifact.create') {
                    writes++;
                    saved = input as typeof saved;
                    return { artifactId, revision };
                }
                if (action === 'artifact.list') {
                    lists.push(accountId);
                    expect(input).toEqual({ kind: ANALYTICS_VIEW_ARTIFACT_KIND_V1 });
                    const rows = [
                        { artifactId, ownerAccountId: surface.accountId, header: saved?.header },
                        { artifactId: 'private-view', ownerAccountId: 'another-account',
                            header: { kind: ANALYTICS_VIEW_ARTIFACT_KIND_V1, title: 'Private visits' } },
                    ];
                    return ArtifactActionOutputSchemasV1['artifact.list'].parse({ items: rows
                        .filter(row => row.ownerAccountId === accountId)
                        .map(row => ({ ...row, access: 'owner', publicAudience: 'none', headerVersion: 1,
                            seq: 1, createdAt: 1, updatedAt: 1 })) });
                }
                if (action === 'artifact.get') {
                    return ArtifactActionOutputSchemasV1['artifact.get'].parse({ artifact: saved && accountId !== 'withdrawn-viewer' ? {
                        artifactId, revision, ownerAccountId: surface.accountId, header: saved.header,
                        body: saved.body, access: accountId === surface.accountId ? 'owner' : 'view',
                        publicAudience: 'none', seq: 1, createdAt: 1, updatedAt: 1,
                    } : null });
                }
                if (action === 'widgets.item.add') {
                    const { surface: target, instance } = WidgetInstanceActionInputSchemasV1['widgets.item.add'].parse(input);
                    const response = await boards.apply(target, { kind: 'add', instance }, { surface: 'ui' }, signal);
                    if (!response.ok) throw new PluginError({ code: response.errorCode });
                    return response.result;
                }
                if (action !== DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1) throw new Error(`Unexpected fixture Action ${action}`);
                queryInputs.push(parsePluginHostActionInvocation(action, input).input);
                reads.push(accountId);
                if (accountId === 'refused') throw new PluginError({ code: 'deployment_access_denied' });
                return { ok: true, result: { totalEvents: 15, uniqueActors: 12, buckets: [
                    { at: 0, events: 10, uniqueActors: 8 }, { at: bucketMs, events: 5, uniqueActors: 4 },
                ] } };
            };
            return { requesterAccount: { accountId }, signal, services: { actions: {
                execute: execute as ActionsService['execute'],
                observe: unavailable,
                executeAdmittedTargetedOperation: unavailable,
                observeAdmittedTargetedOperation: unavailable,
                executeWithExecutionOrigin: unavailable,
                executeAdmittedTargetedOperationWithExecutionOrigin: unavailable,
            } satisfies ActionsService } };
        }
        try {
            const owner = bindRequester(surface.accountId);
            expect(registeredPlugin.manifest.contributes.actions?.find(action => action.id === ANALYTICS_VIEW_ACTION_IDS.create)?.execution)
                .toMatchObject({ target: 'account', invokingUi: true });
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.create, {
                title: 'Visits', source: productSource, presentation,
            }, owner)).resolves.toMatchObject({ artifactId });
            expect(lists).toEqual([]);
            const inventory = ArtifactActionOutputSchemasV1['artifact.list'].parse(
                await kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.list, {}, owner));
            expect(inventory.items.map(item => ({ artifactId: item.artifactId, title: item.header.title })))
                .toEqual([{ artifactId, title: 'Visits' }]);
            expect(lists).toEqual([surface.accountId]);
            await kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.place, {
                artifactId: inventory.items[0]!.artifactId, serverId: surface.serverId, accountId: surface.accountId,
                boardId: surface.owner.boardId, instanceId: 'visits',
            }, owner);
            const placement = (await boardStore.readBoard(surface.owner.boardId))?.widgets?.[0]?.instance;
            expect(placement?.bindings).toEqual({ artifactId: { kind: 'value', value: artifactId } });
            expect(reads).toEqual([]);
            if (!placement) throw new Error('The widget was not placed');
            const binding = resolveConfiguredWidgetInputs({ instance: placement, descriptor, providedContext: {}, viewerValues: {} });
            if (binding.status !== 'ready') throw new Error('The saved-view reference did not bind');
            const viewer = bindRequester('second-viewer');
            const document = JSON.parse(String(await resource.read(createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'board-visits', launchInput: binding.input },
                readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input, viewer) }),
            }))));
            expect(document.root.children).toEqual(expect.arrayContaining([
                expect.objectContaining({
                    kind: 'chart', style: 'line',
                    partial: { field: { path: ['partial'], type: 'boolean' }, label: '(to date)' },
                    data: { kind: 'value', value: { rows: [
                        { key: new Date(0).toISOString(), value: 10, partial: false },
                        { key: new Date(bucketMs).toISOString(), value: 5, partial: true },
                    ] } },
                }),
            ]));
            // The chart marks its open period itself; no loose line repeats it.
            expect(document.root.children.filter((child: { kind: string; text?: string }) => child.text?.includes('(to date)'))).toEqual([]);
            expect(reads).toEqual(['second-viewer']);
            expect(queryInputs).toEqual([query]);
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, binding.input, bindRequester('withdrawn-viewer')))
                .rejects.toMatchObject({ code: 'analytics_view_not_found' });
            await expect(resource.read(createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'board-visits', launchInput: binding.input },
                readAction: async () => ({ ok: false, errorCode: 'analytics_view_not_found', error: 'Saved View is unavailable' }),
            }))).rejects.toMatchObject({ code: 'analytics_view_not_found' });
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId }, bindRequester('refused')))
                .rejects.toMatchObject({ code: 'deployment_access_denied' });
            expect(reads).toEqual(['second-viewer', 'refused']);
            const filtered = resolveConfiguredWidgetInputs({
                instance: { ...placement, bindings: { ...placement.bindings, range: { kind: 'context', slot: 'range' } } },
                descriptor, viewerValues: {},
                providedContext: composeWidgetGroupContextV1({ providedContext: {}, surfaceOwner: surface.owner,
                    groupBindings: { range: { kind: 'value', value: { from: 0, to: bucketMs } } } }),
            });
            expect(filtered).toMatchObject({ status: 'ready' });
            if (filtered.status !== 'ready') throw new Error('The Board period did not bind');
            await resource.read(createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'board-visits', launchInput: filtered.input },
                readAction: async (ref, input) => ({ ok: true, result: await kit.invokeAction(ref.localId, input, viewer) }),
            }));
            expect(reads).toEqual(['second-viewer', 'refused', 'second-viewer']);
            expect(queryInputs.at(-1)).toEqual({ ...query, input: { ...query.input, until: bucketMs } });
            expect(lists).toEqual([surface.accountId]);
            expect(writes).toBe(1);
        } finally {
            await kit.dispose();
        }
    });

    it('saves one reference, lets a second viewer and an agent read one bounded result each, and preserves refusal', async () => {
        const boardBoundary = createWorkBoardArtifactBoundary([createWorkBoardV1({ id: surface.owner.boardId, name: 'Orders' })]);
        const boardStore = createWorkBoardArtifactPortV1({ ...boardBoundary.transport, ...boardBoundary.forAccount(surface.accountId) });
        const boards = createWorkBoardWidgetActionPortV1(boardStore);
        const plugin = registeredPlugin;
        const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin });
        const widget = plugin.manifest.contributes?.ui?.views?.find(view => view.id === ANALYTICS_VIEW_WIDGET_ID);
        const resource = kit.registration('resources', ANALYTICS_VIEW_DOCUMENT_ID);
        if (widget?.container !== 'widget' || !widget.inputs || !resource) throw new Error('The saved-view definition is unavailable');
        const descriptor = { inputs: normalizePluginActionInputHintsV2(widget.inputs), inputSchema: widget.inputSchema };
        let saved: { header: Record<string, unknown>; body: string } | undefined;
        const statementRequests: Array<{ accountId: string; sessionId?: string; input: unknown }> = [];
        const definitionRequests: string[] = [];
        let artifactWrites = 0;
        let savedRevision = revision;
        const artifactWatchers = new Set<() => void>();
        const workbench = await createRegisteredWorkbenchFixture([savedQuery, repinnedSource.savedQuery], {
            queryViewers: [surface.accountId, 'second-viewer', 'agent-account', 'refused'],
            connectionViewers: ['second-viewer', 'agent-account'],
        });
        const unavailable = () => { throw new Error('Unexercised Actions service boundary'); };
        function bindRequester(accountId: string, sessionId?: string) {
            const signal = new AbortController().signal;
            // The transport dispatches the requested reference to the real registered DATA Action.
            const execute = async (action: string | PluginContributionRef, input: JsonValue): Promise<unknown> => {
                if (typeof action === 'object') {
                    if (action.localId === definitionRead.localId) definitionRequests.push(accountId);
                    else {
                        expect(action).toEqual({ pluginId: sourcePlugin, localId: databaseActionLocalIdV1(DATABASE_STATEMENT_RUN_ACTION_ID_V1) });
                        statementRequests.push({ accountId, sessionId, input });
                    }
                    return await workbench.invoke(action, input, accountId, sessionId);
                }
                if (action === 'artifact.create') {
                    artifactWrites++;
                    saved = input as typeof saved;
                    return { artifactId, revision };
                }
                if (action === 'artifact.get') {
                    return ArtifactActionOutputSchemasV1['artifact.get'].parse({ artifact: saved ? {
                        artifactId, revision: savedRevision, ownerAccountId: surface.accountId, header: saved.header,
                        body: saved.body, access: accountId === surface.accountId ? 'owner' : 'view',
                        publicAudience: 'none', seq: 1, createdAt: 1, updatedAt: 1,
                    } : null });
                }
                if (action === 'artifact.update') {
                    const update = ArtifactActionInputSchemasV1['artifact.update'].parse(input);
                    const { expectedRevision, header } = update;
                    if (expectedRevision.bodyVersion !== savedRevision.bodyVersion ||
                        expectedRevision.headerVersion !== savedRevision.headerVersion) {
                        throw new PluginError({ code: 'version_mismatch' });
                    }
                    if (!('body' in update) || typeof update.body !== 'string' || !header) throw new Error('View update did not include its definition');
                    artifactWrites++;
                    savedRevision = { headerVersion: savedRevision.headerVersion + 1, bodyVersion: savedRevision.bodyVersion + 1 };
                    saved = { body: update.body, header };
                    return { artifactId, revision: savedRevision };
                }
                if (action === 'widgets.item.add') {
                    const { surface: target, instance } = WidgetInstanceActionInputSchemasV1['widgets.item.add'].parse(input);
                    const response = await boards.apply(target, { kind: 'add', instance }, { surface: 'ui' }, signal);
                    if (!response.ok) throw new PluginError({ code: response.errorCode });
                    return response.result;
                }
                throw new Error(`Unexpected fixture Action ${action}`);
            };
            return {
                requesterAccount: { accountId },
                ...(sessionId ? { sessionId, agentCaller: true, surface: 'agent' as const } : {}),
                signal, services: { actions: {
                    execute: execute as ActionsService['execute'],
                    async observe(action, input, invalidate) {
                        if (typeof action === 'object') {
                            expect(action).toEqual(definitionRead);
                            return workbench.observeDefinition(input, Object.assign(() => invalidate(), { retire: invalidate }), accountId, sessionId);
                        }
                        expect(action).toBe('artifact.get');
                        expect(input).toEqual({ artifactId });
                        artifactWatchers.add(invalidate);
                        return { dispose() { artifactWatchers.delete(invalidate); } };
                    },
                    executeAdmittedTargetedOperation: unavailable,
                    observeAdmittedTargetedOperation: unavailable,
                    executeWithExecutionOrigin: unavailable,
                    executeAdmittedTargetedOperationWithExecutionOrigin: unavailable,
                } satisfies ActionsService },
            };
        }
        try {
            const owner = bindRequester(surface.accountId);
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.create, {
                title: 'Recent orders', source, presentation: { kind: 'table' },
            }, owner)).resolves.toMatchObject({ artifactId });
            await kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.place, {
                artifactId, serverId: surface.serverId, accountId: surface.accountId, boardId: surface.owner.boardId, instanceId: 'orders',
            }, owner);
            const placement = (await boardStore.readBoard(surface.owner.boardId))?.widgets?.[0]?.instance;
            expect(placement?.displayName).toBe('Recent orders');
            expect(placement?.bindings).toEqual({ artifactId: { kind: 'value', value: artifactId } });
            expect(artifactWrites).toBe(1);
            expect(boardBoundary.updates).toHaveLength(1);
            expect(statementRequests).toEqual([]);
            expect(definitionRequests).toEqual([]);
            expect(workbench.readSecretsFor).toEqual([]);
            const consent = async (status: 'draft' | 'deprecated') => {
                await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.hostedConsent, {
                    viewRef: { artifactId, revision: savedRevision },
                    consent: { cloudMayReadSource: true, cloudMayReadDatabaseLogin: true },
                }, { ...owner, authority: 'present_user', surface: 'ui' })).rejects.toMatchObject({
                    code: ANALYTICS_VIEW_HOSTED_REQUIRES_VERIFIED_REVISION_V1, details: { status },
                });
            };
            await consent('draft');
            expect(artifactWrites).toBe(1);
            definitionRequests.length = 0;
            expect(JSON.parse(saved!.body)).toEqual({ v: 1, source, presentation: { kind: 'table' } });
            if (!placement) throw new Error('The widget was not placed');
            const binding = resolveConfiguredWidgetInputs({ instance: placement, descriptor, providedContext: {}, viewerValues: {} });
            if (binding.status !== 'ready') throw new Error('The saved-view reference did not bind');
            const viewer = bindRequester('second-viewer');
            const demand = createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'board-orders', launchInput: binding.input },
                readAction: async (ref, input) => {
                    expect(ref).toEqual({ pluginId: ANALYTICS_VIEWS_PLUGIN_ID, localId: ANALYTICS_VIEW_ACTION_IDS.read });
                    return { ok: true, result: await kit.invokeAction(ref.localId, input, viewer) };
                },
                observeAction: (ref, input, invalidate) => kit.observeAction(
                    ref.localId,
                    input,
                    Object.assign(() => invalidate(), { retire: invalidate }),
                    viewer,
                ),
            });
            const invalidated = vi.fn();
            const subscription = await resource.observe(invalidated, demand);
            expect(statementRequests).toEqual([]);
            expect(definitionRequests).toEqual([]);
            const document = () => Promise.resolve(resource.read(demand)).then(bytes => JSON.parse(String(bytes)));
            const firstDocument = await document();
            expect(firstDocument).toMatchObject({ root: { children: expect.arrayContaining([
                expect.objectContaining({ kind: 'status', value: 'Draft', tone: 'warning' }),
                expect.objectContaining({ kind: 'table', incomplete: true, data: { kind: 'value', value: { rows: expect.arrayContaining([{ c0: 'all', c1: 'R-00001' }]) } } }),
            ]) } });
            expect(definitionRequests).toEqual([]);
            expect(statementRequests).toEqual([{ accountId: 'second-viewer', sessionId: undefined, input: statementRequest() }]);
            await workbench.verify(repinnedSource.savedQuery);
            expect(invalidated).not.toHaveBeenCalled();
            await workbench.verify(savedQuery);
            expect(invalidated).toHaveBeenCalledTimes(1);
            await expect(document()).resolves.toMatchObject({ root: { children: expect.arrayContaining([
                expect.objectContaining({ kind: 'status', value: 'Verified' }),
            ]) } });
            expect(statementRequests).toHaveLength(2);
            expect(definitionRequests).toEqual([]);
            expect(artifactWrites).toBe(1);
            expect(boardBoundary.updates).toHaveLength(1);

            const parameters = [{ type: 'text', value: 'paid' }];
            await expect(kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId, parameters }, bindRequester('agent-account', 'agent-session')))
                .resolves.toMatchObject({ source, observedAtMs: expect.any(Number), result: {
                    ok: true, operation: 'statement.run',
                    provenance: { savedQuery, status: 'verified' },
                    results: [{ completeness: { complete: true }, rows: expect.arrayContaining([
                        { cells: [{ type: 'text', value: 'paid' }, { type: 'text', value: 'R-00001' }] },
                    ]) }],
                } });
            expect(statementRequests.at(-1)).toEqual({ accountId: 'agent-account', sessionId: 'agent-session', input: statementRequest(savedQuery, parameters) });
            const denied = createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'board-orders-refused', launchInput: binding.input },
                readAction: async (ref, input) => {
                    try {
                        return { ok: true, result: await kit.invokeAction(ref.localId, input, bindRequester('refused')) };
                    } catch (error) {
                        if (!(error instanceof PluginError)) throw error;
                        return { ok: false, errorCode: error.code, error: error.message };
                    }
                },
            });
            await expect(resource.read(denied)).rejects.toMatchObject({ code: sourceRefusalCode });
            expect(workbench.readSecretsFor).toEqual(['second-viewer', 'second-viewer', 'agent-account']);
            expect(statementRequests).toHaveLength(4);
            expect(definitionRequests).toEqual([]);
            expect(artifactWrites).toBe(1);
            expect(boardBoundary.updates).toHaveLength(1);

            const edit = { artifactId, title: 'Renamed orders', source, presentation: { kind: 'table' } } as const;
            const update = (patch: Record<string, unknown> = {}) => kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.update,
                { ...edit, expectedRevision: savedRevision, ...patch }, owner);
            await expect(update()).resolves.toEqual({
                artifactId, revision: { headerVersion: 2, bodyVersion: 2 }, executableChanged: false,
            });
            await expect(update({ parameters })).resolves.toEqual({
                artifactId, revision: { headerVersion: 3, bodyVersion: 3 }, executableChanged: true,
            });
            await expect(update({ title: 'Retitled again' })).resolves.toEqual({
                artifactId, revision: { headerVersion: 4, bodyVersion: 4 }, executableChanged: false,
            });
            await kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId }, bindRequester('agent-account', 'agent-session'));
            expect(statementRequests.at(-1)?.input).toEqual(statementRequest(savedQuery, parameters));

            await expect(update({ source: repinnedSource })).resolves.toEqual({
                artifactId, revision: { headerVersion: 5, bodyVersion: 5 }, executableChanged: true,
            });
            await expect(update({ source: repinnedSource, expectedRevision: revision, parameters: [] }))
                .rejects.toMatchObject({ code: 'version_mismatch' });
            for (const watcher of artifactWatchers) watcher();
            await vi.waitFor(() => expect(invalidated).toHaveBeenCalledTimes(2));
            await workbench.deprecate(savedQuery);
            expect(invalidated).toHaveBeenCalledTimes(2);
            await kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId }, bindRequester('agent-account', 'agent-session'));
            expect(statementRequests.at(-1)?.input).toEqual(statementRequest(repinnedSource.savedQuery, parameters));
            await workbench.deprecate(repinnedSource.savedQuery);
            expect(invalidated).toHaveBeenCalledTimes(3);
            await consent('deprecated');
            expect(artifactWrites).toBe(5);
            await expect(document()).resolves.toMatchObject({ root: { children: expect.arrayContaining([
                expect.objectContaining({ kind: 'status', value: 'Deprecated' }),
            ]) } });
            expect(statementRequests.at(-1)?.input).toEqual(statementRequest(repinnedSource.savedQuery, parameters));
            expect(statementRequests).toHaveLength(7);
            for (const { input } of statementRequests) {
                expect(DatabaseStatementReadSavedQueryInputV1Schema.safeParse(input).success).toBe(true);
            }
            expect(artifactWrites).toBe(5);
            const range = { from: 2, to: 4 };
            const filtered = resolveConfiguredWidgetInputs({
                instance: { ...placement, bindings: { ...placement.bindings,
                    range: { kind: 'context', slot: 'range' }, parameters: { kind: 'context', slot: 'parameters' },
                } },
                descriptor, viewerValues: {},
                providedContext: composeWidgetGroupContextV1({ providedContext: {}, surfaceOwner: surface.owner,
                    groupBindings: { range: { kind: 'value', value: range }, parameters: { kind: 'value', value: [{ type: 'text', value: 'shipped' }] } } }),
            });
            expect(filtered).toMatchObject({ status: 'ready' });
            if (filtered.status !== 'ready') throw new Error('The Board filter did not bind');
            await expect(Promise.resolve(resource.read({ ...demand,
                context: { kind: 'surface', mountInstanceKey: 'board-orders', launchInput: filtered.input },
            })).then(bytes => JSON.parse(String(bytes)))).resolves.toMatchObject({ root: { children: expect.arrayContaining([
                expect.objectContaining({ kind: 'table', data: { kind: 'value', value: { rows: [
                    { c0: 'shipped', c1: 'R-00002' }, { c0: 'shipped', c1: 'R-00003' }, { c0: 'shipped', c1: 'R-00004' },
                ] } } }),
            ]) } });
            expect(statementRequests.at(-1)).toEqual({ accountId: 'second-viewer', sessionId: undefined,
                input: { ...statementRequest(repinnedSource.savedQuery, [{ type: 'text', value: 'shipped' }]), range } });
            await expect(kit.observeAction(ANALYTICS_VIEW_ACTION_IDS.read, binding.input,
                Object.assign(() => {}, { retire() {} }), bindRequester('other-account', 'other-agent-session')))
                .rejects.toMatchObject({ code: sourceRefusalCode });
            expect(artifactWatchers.size).toBe(1);
            await subscription.dispose();
            expect(artifactWatchers.size).toBe(0);

            const detailResource = kit.registration('resources', ANALYTICS_VIEW_DETAIL_RESOURCE_ID);
            if (!detailResource) throw new Error('The saved-view detail is unavailable');
            let observedAtMs: number | undefined;
            const coldOpen = createTestResourceInvocationContext({
                context: { kind: 'surface', mountInstanceKey: 'saved-view-second-window', launchInput: { artifactId } },
                readAction: async (ref, input) => {
                    const value = await kit.invokeAction(ref.localId, input, viewer);
                    expect(value).toMatchObject({ observedAtMs: expect.any(Number) });
                    observedAtMs = (value as { observedAtMs: number }).observedAtMs;
                    return { ok: true, result: value };
                },
            });
            const payload = JSON.parse(String(await detailResource.read(coldOpen)));
            expect(payload.document.root.children).toEqual(expect.arrayContaining([
                expect.objectContaining({ kind: 'status', label: 'Saved query revision', value: String(repinnedSource.savedQuery.revision) }),
                expect.objectContaining({ kind: 'status', label: 'Data as of', value: expect.stringMatching(/^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M UTC$/u) }),
            ]));
            expect(analyticsViewContext({ artifactId }, AnalyticsViewDetailSchema.parse(payload.detail)).detail).toEqual({
                viewId: artifactId, sourceKind: 'database-query', dimensions: [],
                sourceRevision: repinnedSource.savedQuery.revision, observedAtMs,
            });
        } finally {
            try { await kit.dispose(); }
            finally { await workbench.dispose(); }
        }
    });
});
