import { SEO_PLUGIN_ID, seoRedirectSuggestionsRef, seoSitesListRef } from '@happier-dev/seo-protocol/v1';

export { SEO_PLUGIN_ID };
export const GSC_SERVICE = 'gsc';
export const BING_SERVICE = 'bing';
export const GSC_OAUTH_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GSC_OAUTH_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
export const gscServiceRef = { pluginId: SEO_PLUGIN_ID, localId: GSC_SERVICE } as const;
export const bingServiceRef = { pluginId: SEO_PLUGIN_ID, localId: BING_SERVICE } as const;
export const PRODUCT_CONTEXT_PATH = '.agents/product-marketing.md';
export const SEO_SITES_RESOURCE_ID = 'site-list';
export const socialPostsView = { pluginId: 'happier.social', localId: 'posts' } as const;
export const SEO_ACTION_IDS = {
    sitesList: seoSitesListRef.localId, siteSave: 'sites/save', siteMove: 'sites/move', sitePlacement: 'sites/placement', siteRemove: 'sites/remove',
    historyExport: 'sites/history-export', historyImportBegin: 'sites/history-import-begin',
    historyImport: 'sites/history-import', historyImportFinish: 'sites/history-import-finish',
    siteTriggersRebind: 'sites/triggers-rebind',
    siteRemoveLocal: 'sites/remove-local',
    crawlRun: 'crawls/run', crawlsList: 'crawls/list', crawlDiff: 'crawls/diff',
    crawlsListLocal: 'crawls/local-list', crawlDiffLocal: 'crawls/local-diff', pagesListLocal: 'pages/local-list',
    audit: 'audit/run', auditLocal: 'audit/local-run', pagesList: 'pages/list', gscSync: 'gsc/sync', gscReport: 'gsc/report', gscReportLocal: 'gsc/local-report',
    cwvSync: 'cwv/sync', cwvCruxSync: 'cwv/crux-sync', cwvRead: 'cwv/read', cwvReadLocal: 'cwv/read-local', cwvLabRun: 'cwv/lab-run',
    cwvSyncLocal: 'cwv/local-sync',
    cwvLabRunLocal: 'cwv/local-lab-run',
    indexNowSubmit: 'indexnow/submit', indexNowReceipts: 'indexnow/receipts', redirectSuggestions: seoRedirectSuggestionsRef.localId, gscInspect: 'gsc/inspect-url',
    searchSync: 'search/sync', searchReport: 'search/report', searchReportLocal: 'search/local-report',
    keywordsList: 'keywords/list', keywordsSave: 'keywords/save', keywordsRemove: 'keywords/remove',
    deployLearning: 'deploy-impact/learn',
    keywordMetric: 'keywords/metric', siteContext: 'sites/product-context',
} as const;

export function seoActionId(localId: (typeof SEO_ACTION_IDS)[keyof typeof SEO_ACTION_IDS]) {
    return `${SEO_PLUGIN_ID}/actions/${localId}` as const;
}
