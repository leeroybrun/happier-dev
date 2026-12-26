import { PluginError, type PluginInvocationContext } from '@happier-dev/plugin-sdk';
import { defineProtocolArray, defineProtocolJsonValue, defineProtocolLiteral, defineProtocolObject,
    defineProtocolUnion, growthRowSchema } from '@happier-dev/plugin-sdk/protocol';
import { deleteSiteHistory, openSeoDatabase, SEO_HISTORY_ORDER, type SeoHistoryTable } from './database.js';
import { exportSiteHistoryPage, finalizeGrowthHistoryImport, importGrowthHistoryPage } from './growthHistoryTransfer.js';
import { mutateHistory, readSite, settleAdmittedHistoryWork, text } from './sites.js';

const localInput = { siteId: text, expectedMachineId: text };
export const historyExportInput = defineProtocolObject({ ...localInput, table: text,
    after: defineProtocolUnion([text, defineProtocolLiteral(null)]) }, { policy: 'closed' });
export const historyImportInput = defineProtocolObject({ ...localInput,
    rows: defineProtocolArray(defineProtocolJsonValue()) }, { policy: 'closed' });
export const historyLocalInput = defineProtocolObject(localInput, { policy: 'closed' });

export async function exportHistory(input: ReturnType<typeof historyExportInput.parse>, context: PluginInvocationContext) {
    await settleAdmittedHistoryWork(input.siteId, context.signal);
    return mutateHistory(input.siteId, context, async () => {
        await readSite(input.siteId, context, input.expectedMachineId);
        if (!SEO_HISTORY_ORDER.includes(input.table as SeoHistoryTable)) throw new PluginError({ code: 'seo_history_table_invalid' });
        return exportSiteHistoryPage(await openSeoDatabase(context), input.siteId, input.table as SeoHistoryTable,
            input.after, context.signal);
    });
}

export async function beginHistoryImport(input: ReturnType<typeof historyLocalInput.parse>, context: PluginInvocationContext) {
    await readSite(input.siteId, context, input.expectedMachineId);
    await deleteSiteHistory(input.siteId, context);
    return { ok: true };
}

export async function importHistory(input: ReturnType<typeof historyImportInput.parse>, context: PluginInvocationContext) {
    await readSite(input.siteId, context, input.expectedMachineId);
    await importGrowthHistoryPage(await openSeoDatabase(context), input.siteId,
        input.rows.map(row => growthRowSchema.parse(row)), context.signal);
    return { ok: true };
}

export async function finishHistoryImport(input: ReturnType<typeof historyLocalInput.parse>, context: PluginInvocationContext) {
    await readSite(input.siteId, context, input.expectedMachineId);
    await finalizeGrowthHistoryImport(await openSeoDatabase(context), input.siteId, context.signal);
    return { ok: true };
}
