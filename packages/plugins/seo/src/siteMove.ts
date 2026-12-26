import { PluginError, type JsonValue } from '@happier-dev/plugin-sdk';
import { PLUGIN_DAEMON_DATABASE_DEFAULT_LIMITS_V1 } from '@happier-dev/plugin-sdk/storage';
import { isPluginActionApprovalRequestCreated } from '@happier-dev/plugin-sdk/actions';
import type { PluginAccountActionContext } from '@happier-dev/plugin-sdk/actions';
import { defineProtocolArray, defineProtocolJsonValue, defineProtocolLiteral, defineProtocolObject,
    defineProtocolString, defineProtocolUnion, growthRowKindSchema, growthRowSchema, HAPPIER_CLOUD_TERMS_VERSION,
    type GrowthPlacementDestination, type GrowthPlacementResult, type GrowthRow } from '@happier-dev/plugin-sdk/protocol';
import { SEO_HISTORY_ORDER } from './database.js';
import { SEO_ACTION_IDS, SEO_PLUGIN_ID } from './seoActionIds.js';
import { hasSiteTriggerWork, readSite, readSiteAndPlacement, siteTriggersNeedRebinding } from './sites.js';

const text = defineProtocolString({ minLength: 1 });
export const moveSiteInput = defineProtocolObject({ siteId: text, destination: defineProtocolUnion([
    defineProtocolObject({ kind: defineProtocolLiteral('cloud') }, { policy: 'closed' }),
    defineProtocolObject({ kind: defineProtocolLiteral('machine'), machineId: text }, { policy: 'closed' }),
    defineProtocolLiteral(null),
]), termsAcceptance: defineProtocolObject({ version: defineProtocolLiteral(HAPPIER_CLOUD_TERMS_VERSION) },
    { policy: 'closed' }).optional() }, { policy: 'closed' });
const exportResultSchema = defineProtocolObject({ rows: defineProtocolArray(defineProtocolJsonValue()),
    nextCursor: defineProtocolUnion([defineProtocolString(), defineProtocolLiteral(null)]) }, { policy: 'closed' });

function admitted<T extends GrowthPlacementResult>(result: T): Extract<T, { ok: true }> {
    if (!result.ok) throw new PluginError({ code: result.error });
    return result as Extract<T, { ok: true }>;
}

function localRef(localId: string) { return { pluginId: SEO_PLUGIN_ID, localId }; }

async function localAction(context: PluginAccountActionContext, machineId: string, localId: string, input: JsonValue) {
    const result = await context.services.actions.execute(localRef(localId), input,
        { signal: context.signal, machineId });
    if (isPluginActionApprovalRequestCreated(result)) throw new PluginError({ code: 'approval_required' });
    return result;
}

/** The Account action is the sole placement and trigger reconciliation caller for a site move. */
export async function moveSite(input: ReturnType<typeof moveSiteInput.parse>, context: PluginAccountActionContext) {
    const { value: site } = await readSite(input.siteId, context);
    const placement = context.services.growthPlacement;
    if (!placement) throw new PluginError({ code: 'growth_placement_unavailable' });
    const destination: GrowthPlacementDestination | null = input.destination;
    if (destination?.kind === 'machine' && destination.machineId !== site.homeMachineId) {
        throw new PluginError({ code: 'seo_move_machine_unsupported' });
    }
    const reconcileTriggers = async () => {
        if (hasSiteTriggerWork(site)) {
            await localAction(context, site.homeMachineId, SEO_ACTION_IDS.siteTriggersRebind,
                { siteId: site.id, expectedMachineId: site.homeMachineId });
        }
    };
    let current = await placement.read(site.id, { signal: context.signal });
    // A recovery call can reconcile a committed placement and has no path to transfer history.
    if (destination === null) {
        if (!current || current.placement.kind === 'moving') throw new PluginError({ code: 'placement_conflict' });
        if (siteTriggersNeedRebinding(site, current.placement.kind)) await reconcileTriggers();
        return current;
    }
    if (!current) {
        current = admitted(await placement.create(site.id, { kind: 'machine', machineId: site.homeMachineId },
            { signal: context.signal }));
    }
    if (current.placement.kind !== 'moving' && current.placement.kind === destination.kind) {
        await reconcileTriggers();
        return current;
    }
    const originalRevision = current.placement.kind === 'moving' ? current.revision - 1 : current.revision;
    const source = current.placement.kind === 'moving' ? current.placement.from : current.placement;
    if (current.placement.kind === 'moving') {
        if (current.placement.to.kind !== destination.kind || source.kind === destination.kind) {
            throw new PluginError({ code: 'placement_conflict' });
        }
    } else {
        current = admitted(await placement.move(site.id, originalRevision, destination, undefined,
            { signal: context.signal, termsAcceptance: input.termsAcceptance }));
    }
    if (current.placement.kind !== 'moving') throw new PluginError({ code: 'placement_conflict' });
    if (destination.kind === 'cloud' && !current.placement.imported) {
        for (const table of SEO_HISTORY_ORDER) {
            let after: string | null = null;
            do {
                const page: { rows: readonly JsonValue[]; nextCursor: string | null } = exportResultSchema.parse(await localAction(context, site.homeMachineId,
                    SEO_ACTION_IDS.historyExport, { siteId: site.id, expectedMachineId: site.homeMachineId, table, after }));
                if (page.rows.length) {
                    const imported = await placement.importCloudPage(site.id, current.revision,
                        page.rows.map(row => growthRowSchema.parse(row)),
                        { signal: context.signal });
                    if (!imported.ok) throw new PluginError({ code: imported.error });
                }
                after = page.nextCursor;
            } while (after);
        }
        const finished = await placement.finishCloudImport(site.id, current.revision, { signal: context.signal });
        if (!finished.ok) throw new PluginError({ code: finished.error });
    }
    if (destination.kind === 'machine' && !current.placement.imported) {
        await localAction(context, site.homeMachineId, SEO_ACTION_IDS.historyImportBegin,
            { siteId: site.id, expectedMachineId: site.homeMachineId });
        for (const kind of growthRowKindSchema.options) {
            let afterId: string | undefined;
            const take = PLUGIN_DAEMON_DATABASE_DEFAULT_LIMITS_V1.maximumResultRows;
            for (;;) {
                const page = await placement.listSiteRows(site.id, kind, { take, ...(afterId ? { afterId } : {}) },
                    { signal: context.signal });
                if (!page.length) break;
                const rows: GrowthRow[] = page.map(row => growthRowSchema.parse(row));
                await localAction(context, site.homeMachineId, SEO_ACTION_IDS.historyImport,
                    { siteId: site.id, expectedMachineId: site.homeMachineId, rows });
                if (rows.length < take) break;
                afterId = rows.at(-1)!.id;
            }
        }
        await localAction(context, site.homeMachineId, SEO_ACTION_IDS.historyImportFinish,
            { siteId: site.id, expectedMachineId: site.homeMachineId });
    }
    const moved = admitted(await placement.move(site.id, originalRevision, destination,
        destination.kind === 'machine' ? { kind: 'machine', revision: originalRevision + 1 } : undefined,
        { signal: context.signal }));
    await reconcileTriggers();
    return moved;
}

export async function readSitePlacement(input: Readonly<{ siteId: string }>, context: PluginAccountActionContext) {
    const { site, placement } = await readSiteAndPlacement(input.siteId, context);
    const kind = placement?.placement.kind;
    const rebindPending = (kind === 'cloud' || kind === 'machine') && siteTriggersNeedRebinding(site, kind);
    return { placement, rebindPending };
}
