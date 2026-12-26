import { definePlugin, PluginError, type PluginInvocationContext } from '@happier-dev/plugin-sdk';
import { defineProtocolObject, growthPlacementHasCloudHistory } from '@happier-dev/plugin-sdk/protocol';
import { seoDatabase, openSeoDatabase } from './database.js';
import { BING_SERVICE, PRODUCT_CONTEXT_PATH, SEO_ACTION_IDS as ids, SEO_PLUGIN_ID } from './seoActionIds.js';
import { readSite, readSiteAndPlacement, removeMachineSite, saveSiteInput, siteInput, text, trackAdmittedHistoryWork, trackMachineHistoryWork } from './sites.js';
import { rebindSiteTriggers, saveSite } from './saveSite.js';
import { accountDefinition, accountStorageAccess, global, gscBindings, gscConnectedAccountAccess, gscNetwork, gscNetworkAccess, readAuditExtensions, safe, type AuditResult } from './accountActions.js';
import { listCloudCrawls, readAuditSnapshot } from './crawlRepository.js';
import { auditCrawl, collectAuditSource, type AuditSourceError } from './audit.js';
import { redirectSuggestionResult, type KeywordMetric } from '@happier-dev/seo-protocol/v1';
import { crawlSelection, diffCrawl, listCrawls, listPages, pagesInput, redirectSuggestionInput, suggestRedirects, CRITICAL_NOTIFICATION } from './history.js';
import { crawlInput, runCrawl } from './runCrawl.js';
import { auditSearch, gscAuditInput, gscInspectInput, gscReportInput, gscSyncInput, inspectUrl, reportSearch, retainedCannibalization, syncSearch } from './gsc.js';
import { GSC_PURPOSE, GSC_SERVICE } from './gscContract.js';
import { gscAccount } from './gscAccount.js';
import { BING_ORIGIN, BING_PURPOSE, bingAccount } from './bing.js';
import { reportSearchPerformance, searchPerformanceProtocol, searchReportInput, searchReportResult, searchSyncInput, syncBing } from './searchPerformance.js';
import { CRUX_ORIGIN, PSI_ORIGIN, readCwv, runLab, syncCrux } from './cwv.js';
import { cwvInput, labInput } from './cwvHistory.js';
import { INDEXNOW_ORIGIN, indexNowInput, indexNowReceiptsInput, readIndexNowReceipts, submitIndexNow } from './indexNow.js';
import { auditKeywordTargets, removeKeywords, removeKeywordsInput } from './keywords.js';
import { deployLearningInput, learnDeployImpact } from './deployLearning.js';
import { composeSeoProjectContext } from './projectContext.js';
import { keywordLists } from './keywords.js';
import { sites } from './sites.js';
import { CRAWL_AFTER_DEPLOY, SEO_DEPLOY_IMPACT_LEARNING, crawlAfterDeploy, deployImpactLearning } from './workflow.js';
import { beginHistoryImport, exportHistory, finishHistoryImport, historyExportInput, historyImportInput,
    historyLocalInput, importHistory } from './siteHistoryActions.js';

// Site IDs are required strings, so unattended work proceeds unless a saved Ask policy applies.
const writesLocal = { ...global, dangerLevel: 'writesLocal' as const, confirmationWhen: { op: 'eq' as const, path: 'siteId', value: null } };
const SEO_RESOURCE_ID = 'history';
const translationLocales = ['en', 'ru', 'pl', 'es', 'fr', 'it', 'pt', 'ca', 'zh-Hans', 'zh-Hant', 'ja', 'de'] as const;
const translations = translationLocales.map(locale => ({ locale, resourceId: `i18n-${locale.toLowerCase()}` }));
const listeners = new Map<string, Set<() => void>>();

function publish(siteId: string) {
    for (const invalidate of listeners.get(siteId) ?? []) invalidate();
}
async function history(siteId: string, context: PluginInvocationContext) {
    const { value: site } = await readSite(siteId, context, true);
    return { db: await openSeoDatabase(context), site };
}
function unavailableResource(): never {
    throw new PluginError({ code: 'plugin_resource_producer_placement_unavailable' });
}
export type { AuditResult } from './accountActions.js';

const keywordMetricInput = defineProtocolObject({ keyword: text }, { policy: 'closed' });
const trackHistoryAction = <I extends { siteId: string }, O>(run: (input: I, context: PluginInvocationContext) => Promise<O>) =>
    (input: I, context: PluginInvocationContext) => trackAdmittedHistoryWork(input.siteId, context, () => run(input, context));
const trackMachineHistoryAction = <I extends { siteId: string }, O>(run: (input: I, context: PluginInvocationContext) => Promise<O>) =>
    (input: I, context: PluginInvocationContext) => trackMachineHistoryWork(input.siteId, context, () => run(input, context));
const actions = {
    [ids.searchSync]: { ...writesLocal, title: { key: 'bundledPlugins.seo.text.syncSearchPerformance', fallback: 'Sync search performance' }, inputSchema: searchSyncInput,
        confirmation: { title: { key: 'bundledPlugins.seo.text.syncBingWebmaster', fallback: 'Sync Bing Webmaster' }, body: { key: 'bundledPlugins.seo.text.readSitePerformanceAndUpdateLocalSearch', fallback: 'Read site performance and update local search history.' } },
        hostAccess: [BING_PURPOSE, 'bing-api'],
        connectedAccountPurposeBindings: [{ path: 'bingAccount', purpose: BING_PURPOSE }],
        run: trackMachineHistoryAction((input: ReturnType<typeof searchSyncInput.parse>, context: PluginInvocationContext) => syncBing(input, context, publish)) },
    [ids.searchReport]: accountDefinition.actions[ids.searchReport],
    [ids.searchReportLocal]: { ...safe, surfaces: ['plugin'] as const, title: 'Read local search performance', inputSchema: searchReportInput,
        resultSchema: searchReportResult, run: trackMachineHistoryAction(reportSearchPerformance) },
    [ids.gscInspect]: { ...safe, title: { key: 'bundledPlugins.seo.text.inspectAUrlInSearchConsole', fallback: 'Inspect a URL in Search Console' }, inputSchema: gscInspectInput,
        hostAccess: [GSC_PURPOSE, gscNetwork], connectedAccountPurposeBindings: gscBindings, run: inspectUrl },
    [ids.cwvRead]: accountDefinition.actions[ids.cwvRead],
    [ids.cwvReadLocal]: { ...safe, surfaces: ['plugin'] as const, title: 'Read local Core Web Vitals',
        inputSchema: cwvInput, run: trackMachineHistoryAction(readCwv) },
    [ids.cwvSync]: accountDefinition.actions[ids.cwvSync],
    [ids.cwvCruxSync]: accountDefinition.actions[ids.cwvCruxSync],
    [ids.cwvLabRun]: accountDefinition.actions[ids.cwvLabRun],
    [ids.cwvSyncLocal]: { ...writesLocal, surfaces: ['plugin'] as const,
        title: 'Sync local Core Web Vitals field history', inputSchema: cwvInput, hostAccess: ['crux-api'],
        run: trackMachineHistoryAction((input: ReturnType<typeof cwvInput.parse>, context) => syncCrux(input, context, publish)) },
    [ids.cwvLabRunLocal]: { ...global, surfaces: ['plugin'] as const, dangerLevel: 'externalSideEffect' as const, confirmationWhen: { op: 'eq' as const, path: 'siteId', value: null },
        title: 'Measure lab performance on the history Machine', inputSchema: labInput, hostAccess: ['psi-api'],
        run: trackMachineHistoryAction((input: ReturnType<typeof labInput.parse>, context) => runLab(input, context, publish)) },
    [ids.redirectSuggestions]: { ...safe, surfaces: ['plugin'] as const, title: 'Find live redirect destinations',
        inputSchema: redirectSuggestionInput, resultSchema: redirectSuggestionResult, run: trackMachineHistoryAction(suggestRedirects) },
    [ids.indexNowSubmit]: { ...global, dangerLevel: 'externalSideEffect' as const, confirmationWhen: { op: 'eq' as const, path: 'siteId', value: null },
        title: { key: 'bundledPlugins.seo.text.submitPublicUrlsToIndexnow', fallback: 'Submit public URLs to IndexNow' }, inputSchema: indexNowInput, cli: { path: ['seo', 'indexnow', 'submit'] },
        confirmation: { title: { key: 'bundledPlugins.seo.text.submitPublicUrls', fallback: 'Submit public URLs' }, body: { key: 'bundledPlugins.seo.text.notifyIndexnowAboutTheSelectedUrlsOr', fallback: 'Notify IndexNow about the selected URLs or the public URLs changed by this deployment.' } },
        hostAccess: ['indexnow-api'], run: trackHistoryAction(submitIndexNow) },
    [ids.indexNowReceipts]: { ...safe, title: { key: 'bundledPlugins.seo.text.readIndexnowSubmissionReceipts', fallback: 'Read IndexNow submission receipts' }, inputSchema: indexNowReceiptsInput,
        cli: { path: ['seo', 'indexnow', 'receipts'] }, run: trackHistoryAction(readIndexNowReceipts) },
    [ids.deployLearning]: { ...global, dangerLevel: 'writesRemote' as const, confirmationWhen: { presentUserUi: false as const }, title: { key: 'bundledPlugins.seo.text.writeDeployImpactTakeaways', fallback: 'Write deploy impact takeaways' }, inputSchema: deployLearningInput,
        hostAccess: [GSC_PURPOSE, gscNetwork], connectedAccountPurposeBindings: gscBindings,
        confirmation: { title: { key: 'bundledPlugins.seo.text.saveDeployTakeaways', fallback: 'Save deploy takeaways' }, body: { key: 'bundledPlugins.seo.text.createAnEditableMarkdownArtifactInYour', fallback: 'Create an editable Markdown Artifact in your Account.' } },
        run: trackMachineHistoryAction(learnDeployImpact) },
    [ids.keywordsList]: accountDefinition.actions[ids.keywordsList],
    [ids.keywordsSave]: accountDefinition.actions[ids.keywordsSave],
    [ids.keywordsRemove]: { ...global, dangerLevel: 'destructive' as const, changesAccount: true, title: { key: 'bundledPlugins.seo.text.removeAKeywordList', fallback: 'Remove a keyword list' }, inputSchema: removeKeywordsInput,
        tool: { name: 'seo_keywords_remove' }, cli: { path: ['seo', 'keywords', 'remove'] },
        confirmation: { title: { key: 'bundledPlugins.seo.text.removeKeywordList', fallback: 'Remove keyword list' }, body: { key: 'bundledPlugins.seo.text.removeThisListFromYourAccount', fallback: 'Remove this list from your Account.' } }, run: removeKeywords },
    [ids.sitesList]: accountDefinition.actions[ids.sitesList],
    [ids.siteSave]: { ...global, title: { key: 'bundledPlugins.seo.text.saveAnSeoSite', fallback: 'Save an SEO site' }, dangerLevel: 'writesRemote' as const, changesAccount: true, confirmationWhen: { presentUserUi: false as const },
        confirmation: { title: { key: 'bundledPlugins.seo.text.saveSeoSite', fallback: 'Save SEO site' }, body: { key: 'bundledPlugins.seo.text.saveThisSiteConfigurationToYourHappier', fallback: 'Save this site configuration to your Happier Account.' } },
        inputSchema: saveSiteInput, run: (value: ReturnType<typeof saveSiteInput.parse>, context: PluginInvocationContext) => saveSite(value, context) },
    [ids.siteTriggersRebind]: { ...writesLocal, surfaces: ['plugin'] as const, changesAccount: true,
        title: 'Rebind saved SEO site schedules', inputSchema: historyLocalInput, run: rebindSiteTriggers },
    [ids.siteMove]: accountDefinition.actions[ids.siteMove],
    [ids.sitePlacement]: accountDefinition.actions[ids.sitePlacement],
    [ids.historyExport]: { ...safe, returnsContent: 'download' as const, surfaces: ['plugin'] as const, title: 'Export local SEO history page',
        inputSchema: historyExportInput, run: exportHistory },
    [ids.historyImportBegin]: { ...writesLocal, surfaces: ['plugin'] as const, title: 'Begin local SEO history import',
        inputSchema: historyLocalInput, run: beginHistoryImport },
    [ids.historyImport]: { ...writesLocal, surfaces: ['plugin'] as const, title: 'Import local SEO history page',
        inputSchema: historyImportInput, run: importHistory },
    [ids.historyImportFinish]: { ...writesLocal, surfaces: ['plugin'] as const, title: 'Finish local SEO history import',
        inputSchema: historyLocalInput, run: finishHistoryImport },
    [ids.siteRemove]: accountDefinition.actions[ids.siteRemove],
    [ids.siteRemoveLocal]: { ...global, surfaces: ['plugin'] as const, title: 'Remove the site from its history Machine',
        dangerLevel: 'writesLocal' as const, inputSchema: siteInput,
        run: ({ siteId }: ReturnType<typeof siteInput.parse>, context: PluginInvocationContext) => removeMachineSite(siteId, context) },
    [ids.siteContext]: { ...safe, title: { key: 'bundledPlugins.seo.text.findSiteProductContext', fallback: 'Find site product context' }, inputSchema: siteInput,
        async run({ siteId }: ReturnType<typeof siteInput.parse>, context: PluginInvocationContext) {
            const { value: site } = await readSite(siteId, context, true);
            if (!site.workspaceTarget) return { context: null };
            const files = await context.services.actions.execute('daemon.filesystem.listFiles', {
                rootPath: site.workspaceTarget.directory, query: PRODUCT_CONTEXT_PATH, includeHidden: true,
            }, { signal: context.signal });
            if (!('ok' in files) || !files.ok) throw new PluginError({ code: 'code' in files ? String(files.code) :
                'errorCode' in files ? files.errorCode : 'seo_context_unavailable' });
            return { context: files.paths.some(path => path.replaceAll('\\', '/') === PRODUCT_CONTEXT_PATH)
                ? { path: PRODUCT_CONTEXT_PATH, where: site.workspaceTarget.directory }
                : null };
        } },
    [ids.crawlRun]: { ...writesLocal, title: { key: 'bundledPlugins.seo.text.crawlASite', fallback: 'Crawl a site' }, inputSchema: crawlInput,
        confirmation: { title: { key: 'bundledPlugins.seo.text.crawlSite', fallback: 'Crawl site' }, body: { key: 'bundledPlugins.seo.text.readTheSiteAndRecordANew', fallback: 'Read the site and record a new crawl on the home machine.' } },
        operation: { version: 1 as const, visibility: 'activity' as const, progress: 'reported' as const, presentation: { onStart: 'current' as const } },
        run: trackHistoryAction((value: ReturnType<typeof crawlInput.parse>, context: PluginInvocationContext) => runCrawl(value, context, publish)) },
    [ids.crawlsList]: accountDefinition.actions[ids.crawlsList],
    // The history Resource below also reads Home's crawls here while this Machine is online.
    [ids.crawlsListLocal]: { ...safe, surfaces: ['plugin'] as const, title: 'Read SEO crawls on the Site Machine', inputSchema: siteInput,
        async run({ siteId }: ReturnType<typeof siteInput.parse>, context: PluginInvocationContext) {
            const { site, service, placement } = await readSiteAndPlacement(siteId, context);
            if (growthPlacementHasCloudHistory(placement)) return listCloudCrawls(service, siteId, context.signal);
            if (placement?.placement.kind === 'moving') throw new PluginError({ code: 'placement_conflict' });
            const { db } = await history(siteId, context);
            return listCrawls(site, db, context.signal);
        } },
    [ids.crawlDiff]: accountDefinition.actions[ids.crawlDiff],
    [ids.crawlDiffLocal]: { ...safe, surfaces: ['plugin'] as const, title: 'Compare local SEO crawls', inputSchema: crawlSelection,
        async run({ siteId, crawlId, after }: ReturnType<typeof crawlSelection.parse>, context: PluginInvocationContext) {
            const { db } = await history(siteId, context);
            return diffCrawl(siteId, crawlId, db, context.signal, after);
        } },
    [ids.audit]: accountDefinition.actions[ids.audit],
    [ids.auditLocal]: { ...safe, surfaces: ['plugin'] as const, title: 'Audit local crawl history', inputSchema: gscAuditInput,
        hostAccess: [GSC_PURPOSE, gscNetwork], connectedAccountPurposeBindings: gscBindings,
        async run(value: ReturnType<typeof gscAuditInput.parse>, context: PluginInvocationContext): Promise<AuditResult> {
            return trackMachineHistoryWork(value.siteId, context, async () => {
            const { siteId } = value;
            const { db, site } = await history(siteId, context);
            const snapshot = await readAuditSnapshot(siteId, db, context.signal, value.crawlId);
            if (!snapshot) return { crawl: null, findings: [], extensions: [], sourceErrors: [] };
            const audit = auditCrawl(snapshot, site.checkPolicy);
            const { signal, services } = context;
            const searchErrors: AuditSourceError[] = [];
            const search = value.connectedAccount
                ? collectAuditSource('gsc', searchErrors, signal, () => auditSearch(value, context, db, site))
                : collectAuditSource('gsc', searchErrors, signal, () => retainedCannibalization(site, db, context));
            const sourceErrors: AuditSourceError[] = [];
            const extensionsRead = value.includeExtensions && services.availability('targetedContributions').status === 'available'
                ? readAuditExtensions(site, snapshot.crawl.crawlId, context, sourceErrors) : [];
            const [searchFindings, extensions, pageKeywords] = await Promise.all([search, extensionsRead,
                auditKeywordTargets(site, snapshot.pages, context)]);
            return { ...audit, findings: [...audit.findings, ...pageKeywords, ...(searchFindings ?? [])], extensions,
                sourceErrors: [...searchErrors, ...sourceErrors] };
            });
        } },
    [ids.pagesList]: accountDefinition.actions[ids.pagesList],
    [ids.pagesListLocal]: { ...safe, surfaces: ['plugin'] as const, title: 'List locally crawled pages', inputSchema: pagesInput,
        async run(value: ReturnType<typeof pagesInput.parse>, context: PluginInvocationContext) {
            const { db } = await history(value.siteId, context);
            return listPages(value, db, context.signal);
        } },
    [ids.gscSync]: { ...writesLocal, title: { key: 'bundledPlugins.seo.text.syncSearchConsole', fallback: 'Sync Search Console' }, inputSchema: gscSyncInput,
        confirmation: { title: { key: 'bundledPlugins.seo.text.syncSearchConsole', fallback: 'Sync Search Console' }, body: { key: 'bundledPlugins.seo.text.readSearchConsoleDataAndUpdateThe', fallback: "Read Search Console data and update the site's local history." } },
        hostAccess: [GSC_PURPOSE, gscNetwork], connectedAccountPurposeBindings: gscBindings,
        run: trackHistoryAction((value: ReturnType<typeof gscSyncInput.parse>, context: PluginInvocationContext) => syncSearch(value, context, publish)) },
    [ids.gscReport]: accountDefinition.actions[ids.gscReport],
    [ids.gscReportLocal]: { ...safe, surfaces: ['plugin'] as const, title: 'Read local Search Console report', inputSchema: gscReportInput,
        hostAccess: [GSC_PURPOSE, gscNetwork], connectedAccountPurposeBindings: gscBindings,
        async run(value: ReturnType<typeof gscReportInput.parse>, context: PluginInvocationContext) {
            return trackMachineHistoryWork(value.siteId, context, async () => {
                const { db, site } = await history(value.siteId, context);
                return reportSearch(value, context, db, site);
            });
        } },
    [ids.keywordMetric]: { ...safe, title: { key: 'bundledPlugins.seo.text.lookUpKeywordVolumeAndDifficulty', fallback: 'Look up keyword volume and difficulty' }, inputSchema: keywordMetricInput,
        async run(value: ReturnType<typeof keywordMetricInput.parse>, { services, signal }: PluginInvocationContext): Promise<{ metric: KeywordMetric | null }> {
            if (services.availability('targetedContributions').status !== 'available') return { metric: null };
            const catalog = await services.targetedContributions.observeForSelf(plugin.contributionPoints.checks, { onInvalidated() {} });
            try {
                const { contributions } = await catalog.readCurrent({ signal });
                for (const { operations } of contributions) {
                    if (!operations.keywordMetric) continue;
                    const result = await services.actions.executeAdmittedTargetedOperation(operations.keywordMetric, value, { signal });
                    if (result.metric) return result;
                }
                return { metric: null };
            } finally {
                catalog.dispose();
            }
        } },
};

const sessionProjectAccess = {
    id: 'session-project', capability: 'sessions', reason: 'Read the Project of the current coding Session.',
    scope: { access: ['read'] },
} as const;

export const plugin = definePlugin({
    ...accountDefinition,
    daemonDatabases: { seo: seoDatabase },
    // Only an Account with SEO data loads this plugin when the daemon starts.
    activation: { events: [], configuration: { accountCollections: [sites, keywordLists].map(({ id }) => ({ pluginId: SEO_PLUGIN_ID, collectionId: id })) } },
    connectedAccountDescriptors: { [GSC_SERVICE]: gscAccount, [BING_SERVICE]: bingAccount },
    hostAccess: { required: [accountStorageAccess, sessionProjectAccess, gscNetworkAccess, ...([['crux-api', CRUX_ORIGIN, 'POST'], ['psi-api', PSI_ORIGIN, 'GET'], ['bing-api', BING_ORIGIN, 'GET'], ['indexnow-api', INDEXNOW_ORIGIN, 'POST']] as const)
        .map(([id, origin, method]) => ({ id, capability: 'network' as const, reason: 'Read performance data or publish opted-in URL changes.',
            scope: { targets: [{ kind: 'fixedOrigin' as const, origin }], methods: [method] } })),
        gscConnectedAccountAccess, {
        id: BING_PURPOSE, capability: 'connectedAccounts', reason: 'Read the selected Bing Webmaster property.',
        scope: { serviceRefs: [BING_SERVICE], operations: ['use'], materializationKinds: ['httpHeaders'] },
    }], optional: [] },
    actions,
    hooks: {
        'seo-project-context': {
            declaration: { on: 'agent.composition.resolve', priority: 50, onlyWhenConfigured: true, hostAccess: [sessionProjectAccess.id, accountStorageAccess.id] },
            handler: composeSeoProjectContext,
        },
    },
    contributionPoints: { ...accountDefinition.contributionPoints, 'search-performance': searchPerformanceProtocol.point() },
    workflows: { [CRAWL_AFTER_DEPLOY]: crawlAfterDeploy, [SEO_DEPLOY_IMPACT_LEARNING]: deployImpactLearning },
    ui: {
        translations,
        views: [{
            id: 'growth', container: 'appPage', target: { kind: 'app' },
            title: { key: 'bundledPlugins.seo.growth.title', fallback: 'Growth' }, icon: 'chart',
            placement: { kind: 'rail' }, renderer: 'seo-site-page', column: { renderer: 'seo-growth-column' },
        }],
        renderers: [
            { id: 'seo-site-page', kind: 'reactNative', artifact: 'seo-site-page-native', requiredHostMethods: ['executeAction', 'openNewSession'] },
            { id: 'seo-growth-column', kind: 'reactNative', artifact: 'seo-growth-column-native', requiredHostMethods: ['executeAction', 'openSurface'] },
        ],
    },
    notifications: { [CRITICAL_NOTIFICATION]: { kind: 'plugin', title: { key: 'bundledPlugins.seo.text.criticalSearchRegressions', fallback: 'Critical search regressions' }, eventIds: [] } },
    skills: {
        'seo-growth': { directory: 'skills/seo-growth',
            description: { key: 'bundledPlugins.seo.skills.seoGrowth', fallback: 'Audit a site and prioritize SEO improvements using crawl evidence and Search Console data in Happier.' } },
        'seo-regressions': { directory: 'skills/seo-regressions',
            description: { key: 'bundledPlugins.seo.skills.seoRegressions', fallback: 'Trace a post-deploy search regression and prepare a verified draft fix.' } },
        'product-marketing': { directory: 'skills/product-marketing',
            description: { key: 'bundledPlugins.seo.skills.productMarketing', fallback: 'Bootstrap and maintain a repository\'s shared product marketing context.' } },
    },
    registrySources: {
        'marketing-playbooks': { title: { key: 'bundledPlugins.seo.text.marketingPlaybooks', fallback: 'Marketing playbooks' }, format: 'git', kinds: ['skill'], url: 'https://github.com/coreyhaines31/marketingskills', path: 'skills' },
        'site-audit-playbooks': { title: { key: 'bundledPlugins.seo.text.siteAuditPlaybooks', fallback: 'Site audit playbooks' }, format: 'git', kinds: ['skill'], url: 'https://github.com/AgriciDaniel/claude-seo', path: 'skills' },
        'search-playbooks': { title: { key: 'bundledPlugins.seo.text.searchPlaybooks', fallback: 'Search playbooks' }, format: 'git', kinds: ['skill'], url: 'https://github.com/iannuttall/seo', path: 'skills' },
    },
    resources: { ...accountDefinition.resources, ...Object.fromEntries(translations.map(({ locale, resourceId }) => [resourceId, {
        kind: 'asset' as const, path: `src/i18n/${locale}.json`, contentType: 'application/json',
    }])), [SEO_RESOURCE_ID]: {
        source: 'dynamic', kind: 'config', contentType: 'application/json', scope: 'surface', execution: { target: 'daemon' },
        runtime: {
            read: unavailableResource,
            observe: unavailableResource,
            createProducer(context) {
                if (context.context.kind !== 'surface') throw new PluginError({ code: 'plugin_resource_demand_unavailable' });
                const demand = siteInput.parse(context.context.launchInput);
                return {
                    async read(invocation) {
                        const outcome = await context.readAction({ pluginId: SEO_PLUGIN_ID, localId: ids.crawlsListLocal }, demand, { signal: invocation.signal });
                        if (!outcome.ok) throw new PluginError({ code: outcome.errorCode, message: outcome.error, failureCause: outcome.failureCause });
                        return JSON.stringify(outcome.result);
                    },
                    observe(invalidate) {
                        let set = listeners.get(demand.siteId);
                        if (!set) { set = new Set(); listeners.set(demand.siteId, set); }
                        set.add(invalidate);
                        return { dispose() {
                            set.delete(invalidate);
                            if (set.size === 0) listeners.delete(demand.siteId);
                        } };
                    },
                    dispose() {},
                };
            },
        },
    } },
});

export const PLUGIN_MANIFEST = plugin.manifest;
export const activate = plugin.activate;
export const activateAccount = (api: Parameters<typeof plugin.activateAccount>[0]) => plugin.activateAccount(api,
    { artifactId: 'account-runtime', exportName: 'activateAccount' });
export const { daemonDatabases, collectionMigrations } = plugin;
