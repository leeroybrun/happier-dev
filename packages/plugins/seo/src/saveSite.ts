import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { PluginError, type PluginInvocationContext } from '@happier-dev/plugin-sdk';
import { isPluginActionApprovalRequestCreated, type PluginActionInputById } from '@happier-dev/plugin-sdk/actions';
import { GROWTH_INDEXNOW_KEY_PATTERN } from '@happier-dev/plugin-sdk/protocol';
import { DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, DEPLOYMENT_RECEIPT_EVENT_REFS_V1,
    PluginEventAutomationSetupResultV1Schema } from '@happier-dev/plugin-sdk/events';
import { GSC_SERVICE, SEO_PLUGIN_ID } from './seoActionIds.js';
import { hasSiteTriggerWork, httpUrl, matchesSiteTriggerPlacement, mutateHistory, readHistoryPlacement, readSite,
    removeTrigger, saveSiteInput, siteCollection, SITE_PAGE_LIMIT, triggerKinds, wantsTrigger,
    type Site, type SiteTriggers, type TriggerKind } from './sites.js';
import { crawlAfterDeploy, dailySearchSync } from './workflow.js';
import type { historyLocalInput } from './siteHistoryActions.js';

type AddTrigger = Exclude<PluginActionInputById['workflow.trigger.add'], { observationOnly: unknown }>;

function triggerScope(site: Site, kind: TriggerKind, cloud: boolean) {
    return kind === 'deploy' ? [site.serverId, site.environmentId, Boolean(site.indexNowKey),
        ...(cloud ? [site.baseUrl, site.sitemapPageLimit ?? site.noSitemapPageLimit, site.indexNowKey ?? null] : [])]
        : [site.gscConnectedAccountId, site.gscProperty, site.cloudGscSecret];
}

/** A crawl reads no project files. Without a chosen folder it starts from the home folder of the site's own Machine. */
function triggerProject(site: Site): NonNullable<Site['workspaceTarget']> {
    return site.workspaceTarget ?? { machineId: site.homeMachineId, directory: '~' };
}

async function addTrigger(kind: TriggerKind, site: Site, project: NonNullable<Site['workspaceTarget']>,
    context: PluginInvocationContext, cloud: boolean) {
    const { actions } = context.services;
    const { signal } = context;
    let input: AddTrigger;
    if (kind === 'deploy') {
        const eventRef = DEPLOYMENT_RECEIPT_EVENT_REFS_V1.succeeded;
        const catalog = await actions.execute('workflow.events.list', { machineId: project.machineId, serverId: site.serverId }, { signal });
        if (isPluginActionApprovalRequestCreated(catalog)) throw new PluginError({ code: 'approval_required' });
        const declaration = catalog.events.find(({ event }) => event.identity.pluginId === eventRef.pluginId && event.identity.localId === eventRef.localId);
        const binding = declaration?.observationBinding;
        if (!binding || !declaration) throw new PluginError({ code: 'seo_deploy_watcher_unavailable' });
        const { result } = await actions.executeWithExecutionOrigin(declaration.setupAction.identity,
            { v: 1, serverId: site.serverId, environmentId: site.environmentId }, { signal, expectedExecutionOrigin: binding.executionOrigin });
        if (isPluginActionApprovalRequestCreated(result)) throw new PluginError({ code: 'approval_required' });
        const { sourceInstanceId, sourceContractVersion, sourceConfig, displayLabel } = PluginEventAutomationSetupResultV1Schema.parse(result);
        const environmentId = site.environmentId!;
        let hosted: Pick<AddTrigger, 'deploymentEnvironment' | 'cloudGrowth'> = {};
        if (cloud) {
            const environment = await actions.execute(DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1,
                { serverId: site.serverId, environmentId }, { signal });
            if (isPluginActionApprovalRequestCreated(environment)) throw new PluginError({ code: 'approval_required' });
            if (!environment.ok) throw new PluginError({ code: environment.error });
            hosted = {
                deploymentEnvironment: { serverId: site.serverId, projectSourceId: environment.environment.projectSourceId, environmentId },
                cloudGrowth: { jobKind: 'seo_crawl', siteId: site.id, baseUrl: site.baseUrl,
                    maxPages: site.sitemapPageLimit ?? site.noSitemapPageLimit,
                    ...(site.indexNowKey ? { indexNowKey: site.indexNowKey } : {}) },
            };
        }
        input = {
            project, executionTarget: { kind: 'detached_run' },
            display: { name: `Crawl after deploy · ${site.displayName}`, description: null },
            target: { kind: 'inline', definition: crawlAfterDeploy.definition },
            inputs: { siteId: site.id, serverId: site.serverId, environmentId, indexNowEnabled: Boolean(site.indexNowKey) },
            // Turning this on is the person's consent; without it an outside event asks before every crawl.
            actionApproval: 'automatic',
            ...hosted,
            trigger: { kind: 'pluginEvent', enabled: true, eventRef, sourceInstanceId, sourceContractVersion, sourceConfig, displayLabel,
                observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: binding.materializationRef },
                filter: null, maximumObservationAgeMs: null },
        };
    } else {
        if (cloud && !site.cloudGscSecret) throw new PluginError({ code: 'cloud_credential_missing' });
        input = {
            project, executionTarget: { kind: 'detached_run' },
            display: { name: `Sync Search Console · ${site.displayName}`, description: null },
            target: { kind: 'inline', definition: dailySearchSync },
            inputs: { siteId: site.id, connectedAccount: {
                service: { pluginId: SEO_PLUGIN_ID, localId: GSC_SERVICE }, accountId: site.gscConnectedAccountId,
            } },
            ...(cloud ? { cloudGrowth: { siteId: site.id, jobKind: 'gsc_sync' as const,
                gscProperty: site.gscProperty!, connectedAccountId: site.gscConnectedAccountId!,
                secret: site.cloudGscSecret! } } : {}),
            trigger: { kind: 'schedule', enabled: true, schedule: { kind: 'interval', scheduleExpr: null, timezone: null, everyMs: 86_400_000 } },
        };
    }
    const result = await actions.execute('workflow.trigger.add', input, { signal }).catch((error: unknown) => {
        // Nobody pressed Save, so nobody consented: keep the site and let each crawl ask.
        if (input.actionApproval !== 'automatic' || !(error instanceof PluginError) || error.code !== 'approval_required') throw error;
        const { actionApproval: _consent, ...asking } = input;
        return actions.execute('workflow.trigger.add', asking, { signal });
    });
    if (isPluginActionApprovalRequestCreated(result)) throw new PluginError({ code: 'approval_required' });
    if (!result.triggerId) throw new PluginError({ code: 'seo_trigger_id_unavailable' });
    return { automationId: result.set.automationId, triggerId: result.triggerId,
        placementKind: cloud ? 'cloud' as const : 'machine' as const };
}

export function saveSite(input: ReturnType<typeof saveSiteInput.parse>, context: PluginInvocationContext) {
    return input.id === undefined ? saveSiteRecord(input, context)
        : mutateHistory(input.id, context, () => saveSiteRecord(input, context));
}

/** A Move can rebind saved schedules, using the settings already stored for the site. */
export function rebindSiteTriggers(input: ReturnType<typeof historyLocalInput.parse>, context: PluginInvocationContext) {
    return mutateHistory(input.siteId, context, async () => {
        const previous = await readSite(input.siteId, context, input.expectedMachineId);
        return reconcileSiteTriggers(previous.value, previous, context, Date.now());
    });
}

async function saveSiteRecord(input: ReturnType<typeof saveSiteInput.parse>, context: PluginInvocationContext) {
    if (input.expectedMachineId && (context.chosenMachine?.machineId !== input.expectedMachineId
        || input.homeMachineId !== input.expectedMachineId)) {
        throw new PluginError({ code: 'seo_history_machine_unavailable', details: { homeMachineId: input.expectedMachineId } });
    }
    const url = httpUrl(input.baseUrl);
    if (!url) throw new PluginError({ code: 'seo_invalid_site_url' });
    const previous = input.id === undefined ? null : await readSite(input.id, context);
    const old = previous?.value;
    const now = Date.now();
    const crawlAfterDeploy = input.crawlAfterDeploy ?? old?.crawlAfterDeploy;
    const syncGscDaily = input.syncGscDaily ?? old?.syncGscDaily;
    const cloudGscSecret = input.cloudGscSecret ?? old?.cloudGscSecret;
    const workspaceTarget = input.workspaceTarget === undefined ? old?.workspaceTarget : input.workspaceTarget;
    const sitemapPageLimit = input.sitemapPageLimit ?? old?.sitemapPageLimit;
    const checkPolicy = input.checkPolicy ?? old?.checkPolicy;
    const indexNowKey = input.indexNowKey === undefined ? old?.indexNowKey : input.indexNowKey;
    if (indexNowKey && !GROWTH_INDEXNOW_KEY_PATTERN.test(indexNowKey)) throw new PluginError({ code: 'seo_invalid_indexnow_key' });
    const bingProperty = input.bingProperty === undefined ? old?.bingProperty : input.bingProperty;
    const bingConnectedAccountId = input.bingConnectedAccountId === undefined ? old?.bingConnectedAccountId : input.bingConnectedAccountId;
    const sameEnvironment = old?.serverId === input.serverId && old.environmentId === (input.environmentId ?? null);
    const conversionGoalEvent = input.environmentId
        ? input.conversionGoalEvent === undefined && sameEnvironment ? old?.conversionGoalEvent : input.conversionGoalEvent
        : undefined;
    const site: Site = {
        id: previous?.rowId ?? randomUUID(), displayName: input.displayName, baseUrl: url.href,
        homeMachineId: input.homeMachineId, serverId: input.serverId,
        environmentId: input.environmentId ?? null, gscProperty: input.gscProperty ?? null,
        gscConnectedAccountId: input.gscConnectedAccountId ?? null,
        ...(cloudGscSecret === undefined ? {} : { cloudGscSecret }),
        noSitemapPageLimit: input.noSitemapPageLimit ?? SITE_PAGE_LIMIT,
        ...(sitemapPageLimit === undefined ? {} : { sitemapPageLimit }),
        ...(checkPolicy === undefined ? {} : { checkPolicy }),
        ...(crawlAfterDeploy === undefined ? {} : { crawlAfterDeploy }),
        ...(syncGscDaily === undefined ? {} : { syncGscDaily }),
        ...(workspaceTarget === undefined ? {} : { workspaceTarget }),
        ...(indexNowKey === undefined ? {} : { indexNowKey }),
        ...(old?.keywordAttachments ? { keywordAttachments: old.keywordAttachments } : {}),
        ...(old?.latestLearningArtifactId ? { latestLearningArtifactId: old.latestLearningArtifactId } : {}),
        ...(bingProperty === undefined ? {} : { bingProperty }),
        ...(bingConnectedAccountId === undefined ? {} : { bingConnectedAccountId }),
        ...(conversionGoalEvent === undefined ? {} : { conversionGoalEvent }),
        createdAt: old?.createdAt ?? now, updatedAt: old?.updatedAt ?? now,
    };
    if ((site.crawlAfterDeploy || site.syncGscDaily) && triggerProject(site).machineId !== site.homeMachineId) {
        throw new PluginError({ code: 'seo_trigger_workspace_required' });
    }
    if (site.crawlAfterDeploy && !site.environmentId) throw new PluginError({ code: 'seo_trigger_environment_required' });
    if (site.syncGscDaily && (!site.gscConnectedAccountId || !site.gscProperty)) throw new PluginError({ code: 'seo_trigger_gsc_required' });
    return reconcileSiteTriggers(site, previous, context, now);
}

async function reconcileSiteTriggers(site: Site, previous: Awaited<ReturnType<typeof readSite>> | null,
    context: PluginInvocationContext, now: number) {
    const old = previous?.value;
    const project = triggerProject(site);
    const refs: SiteTriggers = { ...old?.workflowTriggers };
    const placement = hasSiteTriggerWork(site, refs)
        ? (await readHistoryPlacement(site.id, context)).placement : null;
    const placementKind = placement?.placement.kind === 'cloud' ? 'cloud' : 'machine';
    const cloud = placementKind === 'cloud';
    const store = siteCollection(context);
    const save = (value: Site) => store.put({ ...value, ...(Object.keys(refs).length || old?.workflowTriggers ? { workflowTriggers: refs } : {}), updatedAt: now },
        { expectedRevision: previous?.revision ?? 'absent', signal: context.signal });
    let pending = old;
    try {
        const removals = triggerKinds.filter((kind) => {
            const ref = refs[kind];
            return Boolean(ref && (!matchesSiteTriggerPlacement(site, kind, ref, placementKind)
                || !isDeepStrictEqual(old && triggerProject(old), project)
                || !isDeepStrictEqual(old && triggerScope(old, kind, cloud), triggerScope(site, kind, cloud))));
        });
        const settledRemovals = await Promise.allSettled(removals.map(async (kind) => {
            await removeTrigger(refs[kind]!, context);
            delete refs[kind];
        }));
        for (const outcome of settledRemovals) {
            if (outcome.status === 'rejected') throw outcome.reason;
        }
        pending = site;
        const additions = triggerKinds.filter((kind) => wantsTrigger(site, kind) && !refs[kind]);
        const settledAdditions = await Promise.allSettled(additions.map(async (kind) => {
            refs[kind] = await addTrigger(kind, site, project, context, cloud);
        }));
        for (const outcome of settledAdditions) {
            if (outcome.status === 'rejected') throw outcome.reason;
        }
    } catch (error) {
        // A failed Add has no Site ID to retry. Undo its successful enrollments before returning.
        if (!old) {
            await Promise.allSettled(triggerKinds.map(async (kind) => {
                const ref = refs[kind];
                if (!ref) return;
                await removeTrigger(ref, context);
                delete refs[kind];
            }));
        }
        // Preserve refs that still exist so a retry can reconcile them.
        if (!isDeepStrictEqual(refs, old?.workflowTriggers ?? {})) {
            try { await save(pending ?? site); } catch { /* The original child failure is the Action outcome. */ }
        }
        throw error;
    }
    const desired = { ...site, ...(Object.keys(refs).length || old?.workflowTriggers ? { workflowTriggers: refs } : {}) };
    if (old && isDeepStrictEqual(desired, old)) return { site: old };
    const row = await save(site);
    return { site: row.value };
}
