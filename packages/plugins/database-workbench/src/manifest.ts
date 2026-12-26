import { definePlugin, PluginError, type PluginInvocationContext } from '@happier-dev/plugin-sdk';
import { resolveDatabaseRequesterKindV1, summarizeDatabaseAccessV1 } from '@happier-dev/databases';
import type { DatabaseTargetV1 } from '@happier-dev/plugin-sdk/database';
import { createDatabaseActions } from './actions.js';
import {
    DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1,
    DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1, DATABASE_CONNECTION_SHARE_READ_ONLY_ACTION_LOCAL_ID_V1,
    DATABASE_CONNECTION_UNSHARE_ACTION_LOCAL_ID_V1,
} from './actionIdsDatabaseConnections.js';
import { DATABASE_ACCOUNT_DEFINITION } from './accountDefinition.js';
import { DATABASE_ACCOUNT_STORAGE_ACCESS_ID } from './storageAccess.js';
import {
    admitConnection, connectionActionContext, connectDatabasePrivately, databaseConnections,
    projectConnectionDescriptor,
    readConnectionSavedSecretAction, removeOwnedDatabaseConnection,
    resolveConnection, saveDatabaseConnectionForTeamAction, shareDatabaseConnectionReadOnlyAction,
    unshareDatabaseConnectionAction, updateConnectionAccess,
} from './databaseConnections.js';
import {
    SAVED_DATABASE_QUERY_DELETE_ACTION_LOCAL_ID_V1, SAVED_DATABASE_QUERY_DEPRECATE_ACTION_LOCAL_ID_V1, SAVED_DATABASE_QUERY_LIST_ACTION_LOCAL_ID_V1,
    SAVED_DATABASE_QUERY_READ_ACTION_LOCAL_ID_V1, SAVED_DATABASE_QUERY_SAVE_ACTION_LOCAL_ID_V1,
    SAVED_DATABASE_QUERY_VERIFY_ACTION_LOCAL_ID_V1, SAVED_DATABASE_QUERY_SHARE_ACTION_LOCAL_ID_V1,
} from './actionIdsSavedQueries.js';
import {
    deleteSavedDatabaseQueryAction, deprecateSavedDatabaseQueryAction, listSavedDatabaseQueriesAction, readSavedDatabaseQueryAction,
    resolveSavedDatabaseQueryStatementForRequester, saveSavedDatabaseQueryAction, savedDatabaseQueries, shareSavedDatabaseQueryAction,
} from './savedQueries.js';
import { listSavedCatalogue, verifySavedDatabaseQueryAction } from './savedCatalogue.js';
import { createWorktreeDatabaseTargets, readSessionWorktreeScope } from './worktreeTargets.js';
import { createDatabaseConnectionResourceRuntime, DATABASE_CONNECTION_RESOURCE_ID_V1, type DatabaseWorktreeAccessChange } from './resources.js';
import { createDatabaseRuntime, type DatabaseOperationAdmission } from './runtime.js';
import { createDatabaseInsightProducers } from './insights/findings.js';
import { createDatabaseWorkbenchPlacements } from './ui/placements.js';
import { openWorkbenchActions } from './ui/surface/openWorkbench.js';
import { DATABASE_FINDING_EVENT_REF, DATABASE_FINDING_SETUP_LOCAL_ID, databaseFindingEvent,
    databaseFindingEventSetupAction } from './insights/events.js';
import { DATABASE_INSIGHT_SOURCES_POINT_REF_V1, DATABASE_WORKBENCH_CHART_EDITOR_V1, DatabaseInsightSourceContributionProtocolV1 } from '@happier-dev/database-protocol/v1';
import { CAPTURED_DATABASE_FINDING_EVENT_REF_V1, CAPTURED_DATABASE_FINDING_SUBSCRIPTION_LOCAL_ID_V1,
    CapturedDatabaseFindingV1Schema } from '@happier-dev/database-protocol';
import { emitCapturedDatabaseFinding } from './insights/events.js';
import {
    ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID, WORKBENCH_FILE_RENDERER_ID, WORKBENCH_PAGE_ARTIFACT_ID, WORKBENCH_PAGE_RENDERER_ID, WORKBENCH_PAGE_VIEW_ID,
    WORKBENCH_PANEL_ARTIFACT_ID, WORKBENCH_PANEL_RENDERER_ID, WORKBENCH_PANEL_VIEW_ID,
    WORKBENCH_RAIL_ARTIFACT_ID, WORKBENCH_RAIL_RENDERER_ID,
} from './ui/surface/views.js';

const activityRefreshSetting = {
    id: 'activityRefreshIntervalMs',
    title: { key: 'plugins.database.activity.refreshInterval', fallback: 'Activity refresh interval (ms)' },
    description: {
        key: 'plugins.database.activity.refreshIntervalDescription',
        fallback: 'Use 0 to refresh manually. Activity refreshes automatically only while it is open.',
    },
    // Preserve the existing maximum representable timer interval.
    schema: { type: 'integer', minimum: 0, maximum: 2_147_483_647 },
    default: 5_000,
} as const;
const workbenchSettingsTitle = { key: 'plugins.database.settings.title', fallback: 'Database Workbench' };

const translationLocales = ['ca', 'de', 'en', 'es', 'fr', 'it', 'ja', 'pl', 'pt', 'ru', 'zh-Hans', 'zh-Hant'] as const;
const translations = translationLocales.map(locale => ({ locale, resourceId: `i18n-${locale.toLowerCase()}` }));
const sqliteFileView = {
    container: 'detailsTab', instancePolicy: 'singleton',
    renderer: WORKBENCH_FILE_RENDERER_ID, title: workbenchSettingsTitle, icon: 'database',
} as const;
const sqliteFileViews = [
    { ...sqliteFileView, id: 'sqlite-project-file', target: { kind: 'project' } },
    { ...sqliteFileView, id: 'sqlite-session-file', target: { kind: 'session' } },
] satisfies import('@happier-dev/plugin-sdk/ui').PluginUiViewV2Input[];

const worktreeTargets = createWorktreeDatabaseTargets();
const worktreeRequest = (context: PluginInvocationContext) => ({ identity: context, storage: context.services.storage.daemon,
    requester: resolveDatabaseRequesterKindV1(context), databaseEngines: context.services.databaseEngines,
    worktreeEnvironment: context.services.worktreeEnvironment, signal: context.signal });

function deploymentTargets(context: Pick<PluginInvocationContext['services'], 'deploymentDatabases'>) {
    const service = context.deploymentDatabases;
    if (!service) throw new PluginError({ code: 'deployment_target_role_unavailable' });
    return service;
}

const admitDatabaseOperation: DatabaseOperationAdmission = async ({ input, context, access }) => {
    if (isDeploymentTarget(input.target)) return deploymentTargets(context.services).admit(input, access);
    if (input.target.kind === 'worktree') return worktreeTargets.admit({ input, access, ...worktreeRequest(context) });
    // The host binds a held demand to its admitted Account and the producer binds its exact target.
    // Agents and Team grantees still need their own admission before using the connection.
    if (access === 'read' && input.subscriptionId && input.target.ownerAccountId === context.requesterAccount?.accountId
        && resolveDatabaseRequesterKindV1(context) === 'person') return undefined;
    const admitted = await admitConnection(input.target, access, connectionActionContext(context));
    return { access: summarizeDatabaseAccessV1(admitted.facts) };
};

const runtime = createDatabaseRuntime({
    async listTargets(input, context) {
        if (input.scope.kind === 'environment') return deploymentTargets(context.services).listTargets(input);
        if (input.scope.kind === 'connection') {
            const connectionContext = connectionActionContext(context);
            const { value, facts } = await admitConnection(input.scope, 'read', connectionContext);
            if (!value) throw new PluginError({ code: 'database_target_unavailable' });
            return {
                targets: [projectConnectionDescriptor(value, connectionContext, facts.person.mayWrite)],
                completeness: { complete: true },
            };
        }
        if (input.scope.kind === 'catalog') {
            const requester = context.requesterAccount;
            if (!requester) throw new PluginError({ code: 'database_target_unavailable' });
            const linked = context.services.deploymentDatabases;
            return listSavedCatalogue(input.scope, requester.accountId, context, linked && (async () => linked.listTargets(input)));
        }
        const scope = input.scope.kind === 'session' ? await readSessionWorktreeScope(context) : input.scope;
        return worktreeTargets.list({ input: { ...input, scope }, ...worktreeRequest(context) });
    },
    resolve({ input, context, access }) {
        if (isDeploymentTarget(input.target)) return deploymentTargets(context.services).resolve(input, access);
        if (input.target.kind === 'worktree') return worktreeTargets.resolve({ input, access, ...worktreeRequest(context) });
        return resolveConnection(input.target, access, { ...connectionActionContext(context), secrets: context.services.secrets });
    },
    admit: admitDatabaseOperation,
    resolveSavedStatement: resolveSavedDatabaseQueryStatementForRequester,
});

function isDeploymentTarget(target: DatabaseTargetV1) {
    return target.kind === 'managed_deployment' || target.kind === 'deployment_service';
}

export const plugin = definePlugin({
    ...DATABASE_ACCOUNT_DEFINITION,
    entrypoints: { daemon: './.happier-plugin-build/daemon.js' },
    activation: { events: [] },
    accountCollections: { [databaseConnections.id]: databaseConnections, [savedDatabaseQueries.id]: savedDatabaseQueries },
    contributionPoints: {
        [DATABASE_INSIGHT_SOURCES_POINT_REF_V1.pointId]: DatabaseInsightSourceContributionProtocolV1.point(),
    },
    serviceLaunchEnvironments: { 'database-discovery': {
        declaration: { environmentNames: [] }, runtime: worktreeTargets.launch,
    } },
    settings: {
        preferences: {
            title: workbenchSettingsTitle,
            target: { kind: 'plugin' },
            scope: 'account',
            fields: [activityRefreshSetting],
        },
    },
    openableContentViewers: Object.fromEntries(sqliteFileViews.map(({ id }) => [`${id}-viewer`, {
        destination: id,
        contentClasses: ['binary'] as const,
        extensions: ['.sqlite', '.db', '.sqlite3'],
        defaultForExtensions: true as const,
    }])),
    ui: {
        translations,
        settingsGroups: [{ id: 'workbench', title: workbenchSettingsTitle, icon: 'settings' }],
        settingsPages: [{
            id: 'activity',
            group: { kind: 'plugin', localId: 'workbench' },
            title: { key: 'plugins.database.insights.activity', fallback: 'Activity' },
            subtitle: activityRefreshSetting.title,
            keywords: ['activity refresh interval', 'auto-refresh', 'manual refresh'],
            renderer: 'activity-settings-renderer',
        }],
        views: [{
            // Databases on Dev servers, beside the services that use them.
            id: WORKBENCH_PANEL_VIEW_ID, container: 'servicesPanel', target: { kind: 'services' }, renderer: WORKBENCH_PANEL_RENDERER_ID,
            title: { key: 'plugins.database.section.title', fallback: 'Databases' },
        }, {
            // One database's tables, rows, structure and Console, opened from that section.
            id: WORKBENCH_PAGE_VIEW_ID, container: 'appPage', target: { kind: 'app' }, placement: { kind: 'rail' }, renderer: WORKBENCH_PAGE_RENDERER_ID,
            title: { key: 'plugins.database.page.title', fallback: 'Database' }, icon: 'database',
            description: { key: 'plugins.database.page.description', fallback: 'Browse tables, run SQL and review changes before they’re applied.' },
        }, {
            id: DATABASE_WORKBENCH_CHART_EDITOR_V1.localId, container: 'appPage', target: { kind: 'app' },
            renderer: WORKBENCH_PAGE_RENDERER_ID,
            title: { key: 'plugins.database.savedQuery.editViewChart', fallback: 'Edit chart' },
        }, {
            id: ENVIRONMENT_WORKBENCH_PAGE_VIEW_ID, container: 'appPage', target: { kind: 'deploymentEnvironment' },
            renderer: WORKBENCH_PAGE_RENDERER_ID,
            title: { key: 'plugins.database.page.title', fallback: 'Database' }, icon: 'database',
        }, ...createDatabaseWorkbenchPlacements({
            databaseRenderer: WORKBENCH_RAIL_RENDERER_ID,
            insightsRenderer: WORKBENCH_RAIL_RENDERER_ID,
        }),
        ...sqliteFileViews,
        ],
        renderers: [{
            id: 'activity-settings-renderer',
            kind: 'declarative',
            root: {
                kind: 'field',
                label: activityRefreshSetting.title,
                description: activityRefreshSetting.description,
                control: { kind: 'number', settingId: activityRefreshSetting.id },
            },
        }, {
            id: WORKBENCH_PANEL_RENDERER_ID, kind: 'reactNative', artifact: WORKBENCH_PANEL_ARTIFACT_ID,
            requiredHostMethods: ['executeAction', 'openSurface', 'actionControl'],
        }, {
            id: WORKBENCH_PAGE_RENDERER_ID, kind: 'reactNative', artifact: WORKBENCH_PAGE_ARTIFACT_ID,
            requiredHostMethods: ['executeAction', 'openSurface', 'openResource', 'actionControl', 'replacePageLocation', 'setUnsavedChanges', 'deviceState', 'notify', 'confirm'],
        }, {
            id: WORKBENCH_FILE_RENDERER_ID, kind: 'reactNative', artifact: WORKBENCH_PAGE_ARTIFACT_ID,
            requiredHostMethods: ['executeAction', 'readResource', 'watchResource', 'setUnsavedChanges', 'deviceState', 'confirm'],
        }, {
            id: WORKBENCH_RAIL_RENDERER_ID, kind: 'reactNative', artifact: WORKBENCH_RAIL_ARTIFACT_ID,
            requiredHostMethods: ['executeAction', 'readResource', 'watchResource', 'openSurface', 'actionControl', 'setUnsavedChanges', 'deviceState', 'notify', 'confirm'],
        }],
    },
    events: {
        [DATABASE_FINDING_EVENT_REF.localId]: databaseFindingEvent,
        [CAPTURED_DATABASE_FINDING_SUBSCRIPTION_LOCAL_ID_V1]: {
            declaration: { kind: 'subscription', target: { kind: 'plugin', event: CAPTURED_DATABASE_FINDING_EVENT_REF_V1, optional: true } },
            handler: async (payload, context) => {
                const unsettled = await emitCapturedDatabaseFinding(CapturedDatabaseFindingV1Schema.parse(payload), context);
                if (unsettled) context.services.logger.warn('Database finding observation was not emitted', { code: unsettled.code });
            },
        },
    },
    actions: { ...DATABASE_ACCOUNT_DEFINITION.actions, ...createDatabaseActions({
        useAccountStorage: true,
        ...runtime,
        ...createDatabaseInsightProducers({ executeResolvedOperation: runtime.executeResolvedOperation, admit: admitDatabaseOperation }),
        async connectTarget(input, context) {
            return projectConnectionDescriptor(await connectDatabasePrivately(input, context), connectionActionContext(context), true);
        },
        async readAccess(input, context) {
            if (isDeploymentTarget(input.target)) {
                const admitted = await deploymentTargets(context.services).admit({ operation: 'describe', target: input.target }, 'read');
                return { setBy: 'environment', serverId: admitted.environment.serverId,
                    environmentId: admitted.environment.environmentId, expectedRevision: admitted.environment.revision, access: admitted.access };
            }
            if (input.target.kind === 'worktree') {
                const admitted = await worktreeTargets.readAccess({ input: { operation: 'describe', target: input.target }, access: 'read', ...worktreeRequest(context) });
                return { setBy: 'machine', ...admitted };
            }
            const admitted = await admitConnection(input.target, 'read', connectionActionContext(context));
            return { setBy: admitted.canSetAgentAccess ? 'machine' : 'connectionOwner',
                agentAccess: admitted.agentAccess, access: summarizeDatabaseAccessV1(admitted.facts) };
        },
        async setAccess(input, context) {
            if (input.target.kind !== 'worktree') {
                const agentAccess = await updateConnectionAccess(input.target, input.agentAccess, context);
                return { ok: true, agentAccess };
            }
            const { target, agentAccess } = input;
            if (await worktreeTargets.setAccess({ target, agentAccess, ...worktreeRequest(context) })) {
                try {
                    await context.services.resources.notifyDemands({ resourceId: DATABASE_CONNECTION_RESOURCE_ID_V1,
                        input: { target, agentAccess } satisfies DatabaseWorktreeAccessChange });
                } catch (error) {
                    context.services.logger.warn('Database access notification was not delivered', {
                        code: error instanceof PluginError ? error.code : 'action_failed',
                    });
                }
            }
            return { ok: true, agentAccess };
        },
        async attachReadAccess(input, context) {
            const service = deploymentTargets(context.services);
            if (!service.attachReadAccess) throw new PluginError({ code: 'database_read_access_setup_unavailable' });
            return service.attachReadAccess(input);
        },
        async createReadAccess(input, context) {
            const service = deploymentTargets(context.services);
            if (!service.createReadAccess) throw new PluginError({ code: 'database_read_access_setup_unavailable' });
            return service.createReadAccess(input);
        },
        forgetTarget(input, context) {
            return removeOwnedDatabaseConnection(input.target, context);
        },
    }), ...openWorkbenchActions, [DATABASE_FINDING_SETUP_LOCAL_ID]: databaseFindingEventSetupAction,
        [DATABASE_CONNECTION_PERSONAL_SECRET_ACTION_LOCAL_ID_V1]: readConnectionSavedSecretAction,
        [DATABASE_CONNECTION_SAVE_FOR_TEAM_ACTION_LOCAL_ID_V1]: saveDatabaseConnectionForTeamAction,
        [DATABASE_CONNECTION_SHARE_READ_ONLY_ACTION_LOCAL_ID_V1]: shareDatabaseConnectionReadOnlyAction,
        [DATABASE_CONNECTION_UNSHARE_ACTION_LOCAL_ID_V1]: unshareDatabaseConnectionAction,
        [SAVED_DATABASE_QUERY_READ_ACTION_LOCAL_ID_V1]: readSavedDatabaseQueryAction,
        [SAVED_DATABASE_QUERY_LIST_ACTION_LOCAL_ID_V1]: listSavedDatabaseQueriesAction,
        [SAVED_DATABASE_QUERY_SAVE_ACTION_LOCAL_ID_V1]: saveSavedDatabaseQueryAction,
        [SAVED_DATABASE_QUERY_SHARE_ACTION_LOCAL_ID_V1]: shareSavedDatabaseQueryAction,
        [SAVED_DATABASE_QUERY_DEPRECATE_ACTION_LOCAL_ID_V1]: deprecateSavedDatabaseQueryAction,
        [SAVED_DATABASE_QUERY_DELETE_ACTION_LOCAL_ID_V1]: deleteSavedDatabaseQueryAction,
        [SAVED_DATABASE_QUERY_VERIFY_ACTION_LOCAL_ID_V1]: verifySavedDatabaseQueryAction,
    },
    resources: {
        ...Object.fromEntries(translations.map(({ locale, resourceId }) => [resourceId, {
            kind: 'asset' as const,
            path: `src/i18n/${locale}.json`,
            contentType: 'application/json',
        }])),
        [DATABASE_CONNECTION_RESOURCE_ID_V1]: {
            source: 'dynamic', kind: 'config', contentType: 'application/json', scope: 'surface', execution: { target: 'daemon' },
            hostAccess: [DATABASE_ACCOUNT_STORAGE_ACCESS_ID],
            runtime: createDatabaseConnectionResourceRuntime({
                resolve(context) {
                    if (isDeploymentTarget(context.input.target)) {
                        return deploymentTargets(context).resolve(context.input, 'read');
                    }
                    if (context.input.target.kind === 'worktree') return worktreeTargets.resolve({ input: context.input, access: 'read',
                        identity: context, storage: context.daemonStorage, requester: resolveDatabaseRequesterKindV1(context),
                        databaseEngines: context.databaseEngines, worktreeEnvironment: context.worktreeEnvironment, signal: context.signal });
                    if (!context.secrets) throw new PluginError({ code: 'plugin_resource_demand_unavailable' });
                    return resolveConnection(context.input.target, context.access, { ...context, secrets: context.secrets },
                        context.input.oneTimeConnection, context.verify);
                },
            }),
        },
    },
});

export const PLUGIN_MANIFEST = plugin.manifest;
export const manifest = PLUGIN_MANIFEST;
export const collectionMigrations = plugin.collectionMigrations;
