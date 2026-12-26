import { PluginActionContributionV2Schema } from '@happier-dev/protocol/plugins/actions/v2';
import { describe, expect, it } from 'vitest';
import { parseQualifiedPluginActionId, type ActionsService } from '@happier-dev/plugin-sdk/actions';
import {
    TELEMETRY_ANALYTICS_SCHEMAS_V1, TELEMETRY_EVENTS_BREAKDOWN_ACTION_ID_V1, TELEMETRY_EVENTS_TREND_ACTION_ID_V1,
} from '@happier-dev/plugin-sdk/database';
import { createPluginTestkit, createTestResourceInvocationContext } from '@happier-dev/plugin-sdk/testing';
import { ArtifactActionOutputSchemasV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { pluginDeclarativeDocumentShowsTextV1 } from '@happier-dev/protocol/plugins/contributions/ui/declarativeDataV1';
import { pluginActionRequiresPresentUserIntent } from '@happier-dev/protocol/plugins/actions/invocation';
import { getWidgetSizeFootprintV1, resolveWidgetSizeChoicesV1 } from '@happier-dev/protocol/widgets/widgetPresentationV1';
import { ANALYTICS_VIEW_ACTION_IDS } from './actionIds.js';
import { plugin } from './manifest.js';
import { ANALYTICS_VIEW_ARTIFACT_KIND_V1 } from './viewArtifact.js';
import { analyticsViewDocumentResource } from './viewWidget.js';

const HOUR_MS = 3_600_000;

/** The saved View's real Read Action and widget document, from a collector trend or a breakdown by person. */
async function readProductView(operation: 'trend' | 'breakdown', breakdownKey = 'Ada Lovelace') {
    const artifactId = 'c0aecc53-6cca-4a2d-b103-f3d0947abedf';
    const input = { serverId: 'home', environmentId: 'prod', since: 0, until: HOUR_MS };
    const query = operation === 'trend'
        ? { operation, input: { ...input, bucketMs: HOUR_MS } }
        : { operation, input: { ...input, dimension: { kind: 'property', key: 'customer' }, limit: 10 } };
    const execute = async (action: unknown) => {
        if (action === 'artifact.get') return ArtifactActionOutputSchemasV1['artifact.get'].parse({ artifact: {
            artifactId, ownerAccountId: 'viewer', access: 'owner', publicAudience: 'none',
            revision: { headerVersion: 1, bodyVersion: 1 },
            header: { kind: ANALYTICS_VIEW_ARTIFACT_KIND_V1, title: 'Events' },
            body: JSON.stringify({ v: 1, source: { kind: 'product-analytics', collectorMachineId: 'collector', query },
                presentation: { kind: 'chart', measure: 'events' } }),
            seq: 1, createdAt: 1, updatedAt: 1,
        } });
        expect(action).toEqual(parseQualifiedPluginActionId(operation === 'trend'
            ? TELEMETRY_EVENTS_TREND_ACTION_ID_V1 : TELEMETRY_EVENTS_BREAKDOWN_ACTION_ID_V1));
        return operation === 'trend'
            ? TELEMETRY_ANALYTICS_SCHEMAS_V1.trend.result.parse({ totalEvents: 10, uniqueActors: 8, buckets: [{ at: 0, events: 10, uniqueActors: 8 }] })
            : TELEMETRY_ANALYTICS_SCHEMAS_V1.breakdown.result.parse({ rows: [{ key: breakdownKey, events: 10, uniqueActors: 8 }], hasMore: false });
    };
    const unavailable = () => { throw new Error('Unexercised Actions service boundary'); };
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin });
    try {
        const result = await kit.invokeAction(ANALYTICS_VIEW_ACTION_IDS.read, { artifactId }, {
            requesterAccount: { accountId: 'viewer' },
            services: { actions: {
                execute: execute as ActionsService['execute'], observe: unavailable,
                executeAdmittedTargetedOperation: unavailable, observeAdmittedTargetedOperation: unavailable,
                executeWithExecutionOrigin: unavailable, executeAdmittedTargetedOperationWithExecutionOrigin: unavailable,
            } },
        });
        return { artifactId, result };
    } finally {
        await kit.dispose();
    }
}

async function renderProductView(operation: 'trend' | 'breakdown') {
    const { artifactId, result } = await readProductView(operation);
    const context = createTestResourceInvocationContext({
        context: { kind: 'surface', mountInstanceKey: `text-${operation}`, launchInput: { artifactId } },
        readAction: async () => ({ ok: true as const, result }),
    });
    return JSON.parse(String(await analyticsViewDocumentResource.runtime.read(context))) as { root: unknown };
}

describe('Analytics View widget documents and the text they show', () => {
    it('retains the empty property label and its count through the registered ordinary Read Action', async () => {
        const { result } = await readProductView('breakdown', '');
        expect(result).toMatchObject({
            chart: { style: 'bar', rows: [{ key: '', value: 10, partial: false }], hasMore: false },
        });
    });

    it('shows the data directly under its name, so a short Board tile is not filled by its source and controls', async () => {
        const { root } = await renderProductView('trend') as { root: { children: Array<{ kind: string }> } };
        expect(root.children.map(child => child.kind).slice(0, 2)).toEqual(['text', 'chart']);
        expect(root.children.map(child => child.kind)).toContain('action');
    });

    it('stands tall enough on a new Board tile to show its whole chart, and can be made lower', () => {
        const widget = plugin.manifest.contributes.ui?.views?.find(view => view.container === 'widget');
        const choices = resolveWidgetSizeChoicesV1('workBoard', widget?.container === 'widget' ? widget.sizeDeclaration : undefined);
        expect(getWidgetSizeFootprintV1('workBoard', choices.defaultSize!)?.height).toBe('regular');
        expect(choices.sizes).toContain('wide');
    });

    it('asks nobody again who pressed Save themselves, and still asks for an agent', () => {
        for (const id of [ANALYTICS_VIEW_ACTION_IDS.create, ANALYTICS_VIEW_ACTION_IDS.update]) {
            const action = plugin.manifest.contributes.actions?.find(candidate => candidate.id === id);
            const asks = (invocationSurface: 'ui' | 'agent') => pluginActionRequiresPresentUserIntent(
                PluginActionContributionV2Schema.parse(action), invocationSurface, {}, invocationSurface === 'ui' ? 'present_user' : 'account_automation');
            expect([asks('ui'), asks('agent')]).toEqual([false, true]);
        }
    });

    it('marks a trend over time as a period axis, so a digest can send it', async () => {
        const document = await renderProductView('trend');
        expect(pluginDeclarativeDocumentShowsTextV1(document.root)).toBe(false);
    });

    it('leaves a breakdown axis unmarked, so its categories count as text that can include names', async () => {
        const document = await renderProductView('breakdown');
        expect(JSON.stringify(document)).toContain('Ada Lovelace');
        expect(pluginDeclarativeDocumentShowsTextV1(document.root)).toBe(true);
    });
});
