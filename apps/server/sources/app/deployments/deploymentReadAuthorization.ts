import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import * as deploymentActionIds from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import * as registryIds from '@happier-dev/protocol/registries/registryActionIdsV1';
import type { ExternalActionExecutionAuthorizationBindingV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { DeploymentReadAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readExternalActionBindingAuthority, type ExternalActionBindingAuthorityV1 } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { DatabaseAgentLevelV1Schema } from '@happier-dev/protocol/deployments/deploymentEnvironmentDeployerV1';
import { getDeploymentTargetLinkLineageV1 } from '@happier-dev/deployments/contracts/v1';
import { resolveDatabaseRequesterKindV1, summarizeDatabaseAccessV1 } from '@happier-dev/databases/access';
import { isNativeDeploymentDatabaseStatisticsSetupV1, readDeploymentDatabaseReadAccessSetupV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import type { DeploymentRestartNativeAdmissionV1, DeploymentRestoreNativeAdmissionV1, DeploymentBackupNativeAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';
import type { ProjectReadinessActionIdV1 } from '@happier-dev/protocol/actions/projectReadinessActionIdsV1';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { createDeploymentReadScopeV1 } from '@happier-dev/protocol/actions/specs/deploymentReadScope';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DATABASE_CAPTURE_STATUS_ACTION_ID_V1, isTelemetryCollectorDestructiveActionV1,
    TELEMETRY_FUNNEL_READ_ACTION_ID_V1, TELEMETRY_FUNNEL_SET_ACTION_ID_V1, TELEMETRY_REGRESSIONS_COMPARE_COLLECTOR_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { HEALTH_CHECK_EVENT_REFS_V1 } from '@happier-dev/protocol/deployments/healthCheckV1';
import { AUTOMATION_V3_DEFINITION_LIST_MAX_ITEMS } from '@happier-dev/protocol/automations/automationApiV3';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import type { Tx } from '@/storage/inTx';
import { getDbProviderFromEnv, prismaRuntime } from '@/storage/prisma';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import { resolveProjectSourceQueryScopeInTx } from '@/app/projects/sources/projectSourceQuery';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { loadDeploymentEnvironmentForReadInTx, loadDeploymentEnvironmentInTx, readDeploymentDatabasePolicyInTx, readDeploymentPreviewTemplateEnvironmentId } from './deploymentEnvironmentService';
import { readCurrentManagedDataTargetLinksInTx } from './deploymentTargetLinkService';
import { resolveProjectSourceAccessInTx, resolveProjectSourcesAccessInTx } from '@/app/projects/sources/projectSourceService';
import { canEditDeploymentEnvironmentData, projectDeploymentRuntimeInstallationReplacedFailure, projectDeploymentTelemetryNotSetUpFailure, type DeploymentAuthentication } from './deploymentAdmission';
import type { DeploymentContentReference } from './deploymentStoredContent';
import { admitDeploymentStoredContentsInTx } from './deploymentStoredContent';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1,
    DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol';
import type { ProjectSourceOwnerV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { hasDeploymentReceiptContentV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { hasReceiptLinkGrantInTx } from '@/app/artifacts/artifactSourceReaders';

import { deploymentTelemetryCapabilitiesSelect, projectDeploymentTelemetryCapabilities } from './deploymentPublication';

type DeploymentTargetAuthorization = Readonly<{ ok: true; artifactIds: readonly string[]; receiptTargetLinkId?: string;
    deploymentDatabaseAccess?: ExternalActionExecutionAuthorizationBindingV1['deploymentDatabaseAccess'];
    deploymentTelemetryRead?: ExternalActionExecutionAuthorizationBindingV1['deploymentTelemetryRead'] }>
    | Readonly<{ ok: false; code: 'source_changed' | 'source_access_denied' }>
    | Readonly<{ ok: false; placement: ActionExecuteFailure }> | null;

const environmentSavedHealthTrigger = {
    kind: 'pluginEvent', deletedAt: null, observationTransport: 'checkpointedPull',
    eventPluginId: HEALTH_CHECK_EVENT_REFS_V1.status.pluginId, eventLocalId: HEALTH_CHECK_EVENT_REFS_V1.status.localId,
} as const;

export async function listEnvironmentSavedHealthWatchersInTx(tx: Tx, input: Readonly<{
    accountId: string; serverId: string; environmentId?: string; cursor?: string; authentication: DeploymentAuthentication;
}>) {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.serverId) return null;
    const source = await resolveProjectSourceQueryScopeInTx(tx, {
        actorAccountId: input.accountId, authentication: input.authentication, includeDeleted: true,
    });
    if (!source.ok) return null;
    const limit = AUTOMATION_V3_DEFINITION_LIST_MAX_ITEMS;
    const { sql, raw, empty } = prismaRuntime;
    const exact = input.environmentId;
    const trigger = environmentSavedHealthTrigger;
    // The exact read retains a null watcher row for an admitted Environment
    // with an empty page. Aggregate discovery only needs matching watchers.
    const join = raw(exact === undefined ? 'JOIN' : 'LEFT JOIN');
    const page = sql`
        SELECT e."id" AS "environmentId", w."triggerId", w."machineId", w."installationId", w."authorAccountId"
        FROM "DeploymentEnvironment" e
        JOIN "ProjectSource" s ON s."id" = e."projectSourceId"
        ${join} (
            SELECT a."deploymentEnvironmentId" AS "environmentId", a."accountId" AS "authorAccountId",
                t."id" AS "triggerId", t."watcherMachineId" AS "machineId", t."watcherMachineInstallationId" AS "installationId"
            FROM "Automation" a JOIN "AutomationTrigger" t ON a."id" = t."automationId"
            WHERE a."accountId" <> ${input.accountId} AND a."deletedAt" IS NULL AND t."deletedAt" IS NULL
                AND t."kind" = ${raw("'" + trigger.kind + "'")} AND t."observationTransport" = ${raw("'" + trigger.observationTransport + "'")}
                AND t."eventPluginId" = ${trigger.eventPluginId} AND t."eventLocalId" = ${trigger.eventLocalId}
                AND t."watcherMachineId" IS NOT NULL AND t."watcherMachineInstallationId" IS NOT NULL
                ${input.cursor === undefined ? empty : sql`AND t."id" > ${input.cursor}`}
        ) w ON w."environmentId" = e."id"
        WHERE e."deletedAt" IS NULL AND ${source.where}
            ${exact === undefined ? empty : sql`AND e."id" = ${exact}`}
        ORDER BY w."triggerId" ASC LIMIT ${limit + 1}`;
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const query = dialect === 'postgres' ? page.text : dialect === 'mysql' ? page.sql.replaceAll('"', '`') : page.sql;
    type Watcher = { environmentId: string; triggerId: string; machineId: string; installationId: string; authorAccountId: string };
    const rows = await tx.$queryRawUnsafe<(Watcher | { environmentId: string; triggerId: null })[]>(query, ...page.values);
    if (exact !== undefined && rows.length === 0) return null;
    const watchers = rows.filter((row): row is Watcher => row.triggerId !== null);
    return {
        savedHealthWatchers: watchers.slice(0, limit),
        nextCursor: watchers.length > limit ? watchers[limit - 1]!.triggerId : null,
    };
}

/** Registry demand selects current metadata only; the Environment remains its private-content authority. */
export async function readRegistryAppUpdateAuthorizationInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    authentication: DeploymentAuthentication = {},
): Promise<Readonly<{ environmentIds: readonly string[]; artifactIds: readonly string[] }> | null> {
    const admission = binding.registryAppUpdateAdmission;
    if (!admission || binding.actionId !== registryIds.REGISTRY_UPDATES_CHECK_ACTION_ID_V1 || binding.target.kind !== 'machine'
        || binding.target.machineId !== binding.machineId) return null;
    if (admission.environments.length === 0) return { environmentIds: [], artifactIds: [] };
    if (await readCurrentServerIdentityId(process.env, tx) !== binding.serverIdentityId) return null;
    const rows = new Map<string, { id: string; projectSourceId: string; revision: number; contentArtifactId: string }>();
    const uniqueEnvironmentIds = [...new Set(admission.environments.map(demand => demand.environmentId))];
    for (const ids of portableQueryChunks({ values: uniqueEnvironmentIds, bindingsPerValue: 1 })) {
        for (const row of await tx.deploymentEnvironment.findMany({
            where: { id: { in: [...ids] }, deletedAt: null },
            select: { id: true, projectSourceId: true, revision: true, contentArtifactId: true },
        })) if (hasDeploymentArtifactContentV1(row)) rows.set(row.id, row);
    }
    if (admission.environments.some(demand => rows.get(demand.environmentId)?.revision !== demand.expectedRevision)) return null;
    const sources = await resolveProjectSourcesAccessInTx(tx, binding.accountId,
        [...new Set([...rows.values()].map(row => row.projectSourceId))], authentication, { includeDeleted: true });
    if (admission.environments.some(demand => !sources.get(rows.get(demand.environmentId)!.projectSourceId)?.ok)) return null;
    return {
        environmentIds: admission.environments.map(demand => demand.environmentId),
        artifactIds: admission.environments.map(demand => rows.get(demand.environmentId)!.contentArtifactId),
    };
}

/** Finite registry work keeps its admitted Environments; only their current Artifact membership is selected here. */
export async function readAdmittedRegistryAppUpdateScopeInTx(tx: Tx,
    admission: NonNullable<ExternalActionExecutionAuthorizationBindingV1['registryAppUpdateAdmission']>,
): Promise<Readonly<{ environmentIds: readonly string[]; artifactContents: readonly DeploymentContentReference[] }>> {
    const environmentIds = admission.environments.map(demand => demand.environmentId);
    const artifactContents: DeploymentContentReference[] = [];
    for (const ids of portableQueryChunks({ values: environmentIds, bindingsPerValue: 1 })) {
        const environments = await tx.deploymentEnvironment.findMany({ where: { id: { in: [...ids] } },
            select: { contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } });
        artifactContents.push(...environments.filter(hasDeploymentArtifactContentV1));
    }
    return { environmentIds, artifactContents };
}

/** A finite read spends its signed scope; these reads select content custody, not fresh permission. */
export async function readAdmittedDeploymentReadScopeInTx(tx: Tx,
    admission: Readonly<{ environmentId: string; deploymentId: string; targetLinkId?: string }>
        | Extract<DeploymentReadAdmissionV1, { databaseTarget: unknown }>,
    preloadedEnvironment?: Readonly<{ id: string; deletedAt: Date | null; projectSourceId: string;
        contentArtifactId: string | null; contentHeaderVersion: number; contentBodyVersion: number;
        controllerMachineId?: string | null }>,
): Promise<Readonly<{ artifactContents: readonly DeploymentContentReference[]; managedControllerMachineId?: string; receiptTargetLinkId?: string;
    environment: Readonly<{ id: string; deletedAt: Date | null; projectSourceId: string; contentArtifactId: string | null }> }> | null> {
    const select = { contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } as const;
    const environmentSelect = { ...select, id: true, deletedAt: true, projectSourceId: true } as const;
    const databaseTarget = 'databaseTarget' in admission ? admission.databaseTarget : undefined;
    if ('action' in admission && databaseTarget?.kind === 'managed_deployment') {
        const environment = preloadedEnvironment && preloadedEnvironment.id === admission.environmentId
            && preloadedEnvironment.controllerMachineId !== undefined
            ? (preloadedEnvironment.deletedAt === null
                ? { ...preloadedEnvironment, controllerMachineId: preloadedEnvironment.controllerMachineId }
                : null)
            : await tx.deploymentEnvironment.findFirst({ where: { id: admission.environmentId,
                deletedAt: null }, select: { ...environmentSelect, controllerMachineId: true } });
        const links = environment ? await readCurrentManagedDataTargetLinksInTx(tx, { environmentId: admission.environmentId,
            targetLinkIds: [admission.targetLinkId] }) : null;
        const link = links?.[0];
        if (!environment || !hasDeploymentArtifactContentV1(environment) || !link || !hasDeploymentArtifactContentV1(link) || link.pluginId !== databaseTarget.contribution.pluginId
            || link.contributionLocalId !== databaseTarget.contribution.contributionId) return null;
        return environment.controllerMachineId
            ? { environment, artifactContents: [environment, link], managedControllerMachineId: environment.controllerMachineId } : null;
    }
    const deploymentId = databaseTarget?.kind === 'deployment_service' ? databaseTarget.deploymentId
        : 'deploymentId' in admission ? admission.deploymentId : undefined;
    if (!deploymentId) return null;
    const receiptSelect = { ...select, targetLinkId: true, targetLink: { select: { ...select, environmentId: true } } };
    // The exact receipt selects its own link; an omitted id never reaches a lookup (Prisma reads undefined as no filter).
    const environment = preloadedEnvironment && preloadedEnvironment.id === admission.environmentId
        ? preloadedEnvironment
        : await tx.deploymentEnvironment.findUnique({ where: { id: admission.environmentId }, select: environmentSelect });
    const receipt = await tx.deployment.findFirst({
        where: { id: deploymentId, environmentId: admission.environmentId },
        select: receiptSelect,
    });
    if (!environment || !receipt || !hasDeploymentReceiptContentV1(receipt)
        || admission.targetLinkId !== undefined && receipt.targetLinkId !== admission.targetLinkId) return null;
    const link = receipt.targetLink && receipt.targetLink.environmentId === admission.environmentId ? receipt.targetLink : null;
    return link ? { environment, artifactContents: [environment, link, receipt].filter(hasDeploymentArtifactContentV1), receiptTargetLinkId: receipt.targetLinkId } : null;
}

/** Admits listing on the exact Environment controller before exposing installed carrier facts. */
export async function readDeploymentDatabaseEnvironmentControllerInTx(tx: Tx, input: Readonly<{
    accountId: string;
    machineId: string;
    scope: Extract<DeploymentReadAdmissionV1, { databaseEnvironment: unknown }>;
    authentication: DeploymentAuthentication;
}>) {
    const { environmentId, databaseEnvironment: { serverId, projectSourceId } } = input.scope;
    const loaded = await loadDeploymentEnvironmentForReadInTx(tx, input.accountId, serverId, environmentId,
        input.authentication, { linkGrant: { kind: 'environment' } });
    if (!loaded.ok) return loaded;
    if (loaded.row.deletedAt || loaded.row.projectSourceId !== projectSourceId || loaded.row.controllerMachineId !== input.machineId) return null;
    return { ok: true } as const;
}

/** Resource reads remain Source-authorized. Native occurrence and private builder custody stay with the installed owner. */
export async function readDeploymentReadAuthorizationInTx(tx: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    admission: DeploymentReadAdmissionV1, authentication: DeploymentAuthentication = {},
    callerAuthority?: ExternalActionBindingAuthorityV1,
): Promise<DeploymentTargetAuthorization> {
    if ('action' in admission) {
        if ('telemetryComparison' in admission) {
            const { serverId, environmentId } = admission.telemetryComparison;
            if (binding.actionId !== admission.actionId || binding.environmentId !== environmentId
                || binding.serverIdentityId !== serverId) return null;
            const loaded = await loadDeploymentEnvironmentInTx(tx, binding.accountId, serverId, environmentId, authentication);
            return loaded.ok && !loaded.row.deletedAt && loaded.admission.canDeployMember ? { ok: true, artifactIds: [] }
                : { ok: false, code: 'source_access_denied' };
        }
        if (binding.actionId !== admission.actionId || binding.target.kind !== 'machine'
            || binding.target.machineId !== binding.machineId) return null;
        const readInstalledController = () => tx.machine.findFirst({ where: { id: binding.machineId,
            installationId: binding.installationId, revokedAt: null, replacedByMachineId: null }, select: { id: true } });
        if ('savedHealthWatcher' in admission) {
            const { serverId, environmentId, triggerIds } = admission.savedHealthWatcher;
            const denied = { ok: false, code: 'source_access_denied' } as const;
            if (serverId !== binding.serverIdentityId) return denied;
            const loaded = await loadDeploymentEnvironmentInTx(tx, binding.accountId, serverId, environmentId, authentication);
            if (!loaded.ok || loaded.row.deletedAt) return denied;
            for (const ids of portableQueryChunks({ values: triggerIds, bindingsPerValue: 1 })) {
                const count = await tx.automationTrigger.count({ where: {
                    ...environmentSavedHealthTrigger,
                    id: { in: [...ids] }, watcherMachineId: binding.machineId,
                    watcherMachineInstallationId: binding.installationId,
                    automation: { accountId: binding.custodianAccountId, deploymentEnvironmentId: environmentId, deletedAt: null },
                } });
                if (count !== ids.length) return denied;
            }
            return { ok: true, artifactIds: [] };
        }
        if ('telemetryCollector' in admission) {
            if (admission.telemetryCollector.serverId !== binding.serverIdentityId) return null;
            const { environmentIds } = admission.telemetryCollector;
            const actionId = formatQualifiedPluginActionId(admission.action);
            // Asked only after access. The mint decides an API token's own grant later, so a token keeps the plain refusal.
            const lacksTelemetryCollector = (row: Readonly<{ telemetryMachineId: string | null; telemetryEventsEnabled: boolean }>) =>
                'authentication' in binding && row.telemetryMachineId === null && !row.telemetryEventsEnabled;
            if (isTelemetryCollectorDestructiveActionV1(actionId)) {
                const [environmentId] = environmentIds;
                if (!environmentId || environmentIds.length !== 1) return null;
                const loaded = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId, environmentId, authentication);
                if (!loaded.ok || loaded.row.deletedAt || !loaded.admission.canManage) return { ok: false, code: 'source_access_denied' };
                const row = loaded.row;
                if (lacksTelemetryCollector(row)) return { ok: false, placement: projectDeploymentTelemetryNotSetUpFailure() };
                if (row.telemetryMachineId !== binding.machineId) return { ok: false, code: 'source_access_denied' };
                if (row.purpose !== 'preview' && row.purpose !== 'standard') {
                    return { ok: false, code: 'source_access_denied' };
                }
                const previewTemplateEnvironmentId = readDeploymentPreviewTemplateEnvironmentId(row);
                return { ok: true, artifactIds: [], deploymentTelemetryRead: [{
                    environmentId, revision: row.revision, capabilities: projectDeploymentTelemetryCapabilities(row),
                    clearApproval: { purpose: row.purpose,
                        ...(previewTemplateEnvironmentId ? { previewTemplateEnvironmentId } : {}),
                        ...(row.previewCompanionOfEnvironmentId ? { previewCompanionOfEnvironmentId: row.previewCompanionOfEnvironmentId } : {}) },
                }] };
            }
            if (actionId === TELEMETRY_FUNNEL_SET_ACTION_ID_V1) {
                const [environmentId] = environmentIds;
                if (!environmentId || environmentIds.length !== 1) return null;
                const loaded = await loadDeploymentEnvironmentInTx(tx, binding.accountId, binding.serverIdentityId, environmentId, authentication);
                if (!loaded.ok || loaded.row.deletedAt || !loaded.admission.canManage) return { ok: false, code: 'source_access_denied' };
                const row = loaded.row;
                if (lacksTelemetryCollector(row)) return { ok: false, placement: projectDeploymentTelemetryNotSetUpFailure() };
                if (row.telemetryMachineId !== binding.machineId || !hasDeploymentArtifactContentV1(row)) {
                    return { ok: false, code: 'source_access_denied' };
                }
                return { ok: true, artifactIds: [], deploymentTelemetryRead: [{
                    environmentId, revision: row.revision, capabilities: projectDeploymentTelemetryCapabilities(row),
                    environmentContent: { contentArtifactId: row.contentArtifactId, contentHeaderVersion: row.contentHeaderVersion,
                        contentBodyVersion: row.contentBodyVersion },
                }] };
            }
            const includeAssignment = actionId === DATABASE_CAPTURE_STATUS_ACTION_ID_V1;
            const isRegressionCompare = actionId === TELEMETRY_REGRESSIONS_COMPARE_COLLECTOR_ACTION_ID_V1;
            const includeEnvironmentContent = actionId === TELEMETRY_FUNNEL_READ_ACTION_ID_V1 || isRegressionCompare;
            const rows = new Map<string, Parameters<typeof projectDeploymentTelemetryCapabilities>[0]
                & { projectSourceId: string; revision: number; telemetryMachineId: string | null; telemetryTokenHash?: string | null;
                    telemetryPendingTokenHash?: string | null; telemetryPendingTargetLinkId?: string | null;
                    runtimeTargetLink?: { activeDeploymentId: string | null } | null }
                & Partial<DeploymentContentReference>>();
            for (const ids of portableQueryChunks({ values: environmentIds, bindingsPerValue: 1 })) {
                for (const row of await tx.deploymentEnvironment.findMany({
                    where: { id: { in: [...ids] }, deletedAt: null },
                    select: { id: true, projectSourceId: true, revision: true, telemetryMachineId: true,
                        ...deploymentTelemetryCapabilitiesSelect, telemetryTokenHash: includeAssignment,
                        telemetryPendingTokenHash: includeAssignment, telemetryPendingTargetLinkId: includeAssignment,
                        contentArtifactId: includeEnvironmentContent, contentHeaderVersion: includeEnvironmentContent,
                        contentBodyVersion: includeEnvironmentContent,
                        runtimeTargetLink: isRegressionCompare && { select: { activeDeploymentId: true } } },
                })) rows.set(row.id, row);
            }
            if (rows.size !== environmentIds.length) return null;
            // As with the batch Environment access read, R16 resolves each
            // Source once for these Environment rows and keeps a retained Source's authority.
            const sources = await resolveProjectSourcesAccessInTx(tx, binding.accountId,
                [...new Set([...rows.values()].map(row => row.projectSourceId))], authentication, { includeDeleted: true });
            const facts = environmentIds.map(environmentId => {
                const row = rows.get(environmentId);
                const source = row && sources.get(row.projectSourceId);
                if (!source?.ok || !row) return null;
                // Compare admits an Environment-wide receipt scan. Exact Link reads use receipt admission.
                if (isRegressionCompare && !source.canDeployMember) return null;
                const { contentArtifactId, contentHeaderVersion, contentBodyVersion } = row;
                return { environmentId, revision: row.revision, capabilities: projectDeploymentTelemetryCapabilities(row),
                    ...(contentArtifactId && contentHeaderVersion !== undefined && contentBodyVersion !== undefined
                        ? { environmentContent: { contentArtifactId, contentHeaderVersion, contentBodyVersion } } : {}),
                    ...(isRegressionCompare ? { servingDeploymentId: row.runtimeTargetLink?.activeDeploymentId ?? null } : {}),
                    ...(includeAssignment ? { assignmentStamped: typeof row.telemetryTokenHash === 'string'
                        && row.telemetryPendingTokenHash === null && row.telemetryPendingTargetLinkId === null } : {}) };
            });
            if (!facts.every(fact => fact !== null)) return null;
            if ([...rows.values()].some(lacksTelemetryCollector)) return { ok: false, placement: projectDeploymentTelemetryNotSetUpFailure() };
            return [...rows.values()].every(row => row.telemetryMachineId === binding.machineId)
                ? { ok: true, artifactIds: [], deploymentTelemetryRead: facts } : null;
        }
        if ('databaseEnvironment' in admission) {
            if (admission.databaseEnvironment.serverId !== binding.serverIdentityId) return null;
            const scope = await readDeploymentDatabaseEnvironmentControllerInTx(tx, {
                accountId: binding.accountId, machineId: binding.machineId, scope: admission, authentication,
            });
            return scope?.ok && await readInstalledController() ? { ok: true, artifactIds: [] } : null;
        }
        const loaded = await loadDeploymentEnvironmentForReadInTx(tx, binding.accountId, binding.serverIdentityId,
            admission.environmentId, authentication, {
                linkGrant: { kind: 'link', targetLinkId: admission.targetLinkId },
            });
        if (!loaded.ok || loaded.row.deletedAt) return null;
        const setup = readDeploymentDatabaseReadAccessSetupV1(admission);
        if (setup && !loaded.admission.canManage) return null;
        const target = admission.databaseTarget;
        if (target.environment.serverId !== binding.serverIdentityId || target.environment.projectSourceId !== loaded.row.projectSourceId
            || target.environment.environmentId !== admission.environmentId || target.targetLinkId !== admission.targetLinkId) return null;
        const requester = resolveDatabaseRequesterKindV1({ agentCaller: false,
            authority: readExternalActionBindingAuthority(binding, callerAuthority) });
        if (!requester) return null;
        if (target.kind === 'deployment_service') {
            const policy = await readDeploymentDatabasePolicyInTx(tx, loaded.row);
            const selected = await readDeploymentTargetAuthorizationInTx(tx, loaded.row, {
                actionId: ACTION_INVOKE_ACTION_ID_V1, environmentId: admission.environmentId,
                deploymentId: target.deploymentId, targetLinkId: target.targetLinkId,
                machineId: binding.machineId, installationId: binding.installationId,
            }, undefined, binding);
            const mayReadRequestedLink = loaded.linkGrantOnly
                ? true
                : await mayReadReceiptLinkInTx(tx, binding.accountId, loaded.admission.canDeployMember, target.targetLinkId, authentication);
            const agentLevel = DatabaseAgentLevelV1Schema.safeParse(policy?.dataAgentAccess);
            if (!policy || !agentLevel.success) return null;
            const nativeStatisticsSetup = isNativeDeploymentDatabaseStatisticsSetupV1(admission);
            const summary = nativeStatisticsSetup && binding.admittedMachineRole !== 'manage'
                ? { canRead: true, canWrite: false, reason: 'database_statistics_manage_required' as const }
                : summarizeDatabaseAccessV1({ requester, agentAccess: agentLevel.data,
                    person: nativeStatisticsSetup ? { mayWrite: true, editingOff: false }
                        : { mayWrite: canEditDeploymentEnvironmentData(loaded.admission, policy), editingOff: policy.dataEditorMode === 'off' } });
            const deploymentDatabaseAccess = { agentLevel: agentLevel.data, policyEnvironmentId: policy.id,
                policyRevision: policy.revision, summary, ...(nativeStatisticsSetup ? { nativeStatisticsSetup: true as const } : {}) };
            if (selected?.ok && !loaded.linkGrantOnly) {
                const mayReadLink = selected.receiptTargetLinkId === target.targetLinkId
                    ? mayReadRequestedLink
                    : await mayReadReceiptLinkInTx(tx, binding.accountId, loaded.admission.canDeployMember, selected.receiptTargetLinkId, authentication);
                if (!mayReadLink) return null;
            }
            return selected?.ok ? { ...selected,
                artifactIds: stripLinkOnlyEnvironmentArtifactId(selected.artifactIds, loaded),
                deploymentDatabaseAccess } : selected;
        }
        if (loaded.row.controllerMachineId !== binding.machineId) return null;
        const policy = await readDeploymentDatabasePolicyInTx(tx, loaded.row);
        const controller = await readInstalledController();
        const scope = await readAdmittedDeploymentReadScopeInTx(tx, admission, loaded.row);
        const mayReadTargetLink = loaded.linkGrantOnly
            ? true
            : await mayReadReceiptLinkInTx(tx, binding.accountId, loaded.admission.canDeployMember, admission.targetLinkId, authentication);
        const agentLevel = DatabaseAgentLevelV1Schema.safeParse(policy?.dataAgentAccess);
        if (!policy || !agentLevel.success || !controller || !scope) return null;
        const scopeTargetLinkId = scope.receiptTargetLinkId ?? admission.targetLinkId;
        const mayReadLink = loaded.linkGrantOnly
            || (scopeTargetLinkId === admission.targetLinkId
                ? mayReadTargetLink
                : await mayReadReceiptLinkInTx(tx, binding.accountId, loaded.admission.canDeployMember, scopeTargetLinkId, authentication));
        if (!mayReadLink) return null;
        const deploymentDatabaseAccess = { agentLevel: agentLevel.data, policyEnvironmentId: policy.id, policyRevision: policy.revision,
            summary: summarizeDatabaseAccessV1({ requester, agentAccess: agentLevel.data,
                person: { mayWrite: canEditDeploymentEnvironmentData(loaded.admission, policy), editingOff: policy.dataEditorMode === 'off' } }) };
        return {
            ok: true,
            artifactIds: stripLinkOnlyEnvironmentArtifactId(scope.artifactContents.map(reference => reference.contentArtifactId), loaded),
            deploymentDatabaseAccess,
        };
    }
    if (admission.actionId !== binding.actionId || binding.target.kind !== 'machine'
        || binding.target.machineId !== binding.machineId
        // A compact platform log read names no Machine; an explicit selector must be the executing one.
        || 'machineId' in admission && admission.machineId !== binding.machineId
        || 'installationId' in admission && admission.installationId !== binding.installationId) return null;
    if ('projectId' in admission) {
        const source = await resolveProjectSourceAccessInTx(tx, binding.accountId, admission.projectId, authentication);
        if (!source.ok) return null;
        if (admission.environments.length === 0) return { ok: true, artifactIds: [] };
        const uniqueEnvironmentIds = [...new Set(admission.environments.map(demand => demand.environmentId))];
        const environments = new Map<string, { id: string; revision: number; runtimeTargetLinkId: string | null;
            contentArtifactId: string; contentHeaderVersion: number; contentBodyVersion: number }>();
        for (const ids of portableQueryChunks({ values: uniqueEnvironmentIds, bindingsPerValue: 1, fixedBindings: 2 })) {
            for (const row of await tx.deploymentEnvironment.findMany({
                where: { id: { in: [...ids] }, deletedAt: null, projectSourceId: admission.projectId,
                    controllerMachineId: admission.machineId },
                select: { id: true, revision: true, runtimeTargetLinkId: true,
                    contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true },
            })) if (hasDeploymentArtifactContentV1(row)) environments.set(row.id, row);
        }
        if (admission.environments.some(demand => environments.get(demand.environmentId)?.revision !== demand.expectedRevision)) return null;
        const linksByEnvironment = new Map<string, Array<{ id: string; activeDeploymentId: string | null;
            contentArtifactId: string; contentHeaderVersion: number; contentBodyVersion: number }>>();
        for (const ids of portableQueryChunks({ values: uniqueEnvironmentIds, bindingsPerValue: 1 })) {
            for (const link of await tx.deploymentTargetLink.findMany({
                where: { environmentId: { in: [...ids] } },
                select: { id: true, environmentId: true, activeDeploymentId: true,
                    contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            })) {
                if (!hasDeploymentArtifactContentV1(link)) continue;
                const list = linksByEnvironment.get(link.environmentId);
                if (list) list.push(link);
                else linksByEnvironment.set(link.environmentId, [link]);
            }
        }
        const servingDeploymentIds = [...new Set(admission.environments.flatMap(demand => {
            const environment = environments.get(demand.environmentId)!;
            const runtimeLink = (linksByEnvironment.get(environment.id) ?? []).find(link => link.id === environment.runtimeTargetLinkId);
            return runtimeLink?.activeDeploymentId ? [runtimeLink.activeDeploymentId] : [];
        }))];
        const servingReceiptsById = new Map<string, { id: string; environmentId: string;
            contentArtifactId: string; contentHeaderVersion: number; contentBodyVersion: number }>();
        if (servingDeploymentIds.length > 0) {
            for (const ids of portableQueryChunks({ values: servingDeploymentIds, bindingsPerValue: 1 })) {
                for (const receipt of await tx.deployment.findMany({
                    where: { id: { in: [...ids] } },
                    select: { id: true, environmentId: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true },
                })) if (hasDeploymentReceiptContentV1(receipt)) servingReceiptsById.set(receipt.id, receipt);
            }
        }
        const reads = admission.environments.flatMap(demand => {
            const environment = environments.get(demand.environmentId)!;
            const links = linksByEnvironment.get(environment.id) ?? [];
            const runtimeLink = links.find(link => link.id === environment.runtimeTargetLinkId);
            const servingReceipt = runtimeLink?.activeDeploymentId ? servingReceiptsById.get(runtimeLink.activeDeploymentId) : undefined;
            return [{ reference: environment, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, access: 'read' as const },
                ...links.map(reference => ({ reference, expectedStoredKind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, access: 'read' as const })),
                ...(servingReceipt && servingReceipt.environmentId === environment.id
                    ? [{ reference: servingReceipt, expectedStoredKind: DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1, access: 'read' as const }] : [])];
        });
        const failures = await admitDeploymentStoredContentsInTx(tx, binding.accountId, source.owner, reads);
        return failures.some(failure => failure !== null) ? null : { ok: true, artifactIds: reads.map(read => read.reference.contentArtifactId) };
    }
    const preloadedReceipt = !('targetLinkId' in admission && admission.targetLinkId !== undefined) && 'deploymentId' in admission
        ? await tx.deployment.findUnique({ where: { id: admission.deploymentId }, select: DEPLOYMENT_TARGET_AUTH_RECEIPT_SELECT })
        : undefined;
    const targetLinkId = 'targetLinkId' in admission && admission.targetLinkId !== undefined
        ? admission.targetLinkId
        : preloadedReceipt?.targetLinkId;
    const loaded = await loadDeploymentEnvironmentForReadInTx(tx, binding.accountId, binding.serverIdentityId,
        admission.environmentId, authentication, {
            ...(targetLinkId ? { linkGrant: { kind: 'link', targetLinkId } } : {}),
        });
    if (!loaded.ok) return null;
    const target = await readDeploymentTargetAuthorizationInTx(tx, loaded.row, admission, undefined, binding, undefined, preloadedReceipt);
    const effectiveLinkId = target?.ok ? (target.receiptTargetLinkId ?? targetLinkId) : undefined;
    if (target?.ok && !loaded.linkGrantOnly && !await mayReadReceiptLinkInTx(tx, binding.accountId, loaded.admission.canDeployMember, effectiveLinkId, authentication)) {
        return null;
    }
    return target?.ok
        ? { ...target, artifactIds: stripLinkOnlyEnvironmentArtifactId(target.artifactIds, loaded) }
        : target;
}

function stripLinkOnlyEnvironmentArtifactId(
    artifactIds: readonly string[],
    loaded: Readonly<{ linkGrantOnly: boolean; row: Readonly<{ contentArtifactId: string | null }> }>,
): readonly string[] {
    return loaded.linkGrantOnly
        ? artifactIds.filter(id => id !== loaded.row.contentArtifactId)
        : artifactIds;
}

async function mayReadReceiptLinkInTx(tx: Tx, accountId: string, fullHistory: boolean, linkId?: string, authentication?: DeploymentAuthentication): Promise<boolean> {
    if (fullHistory || linkId === undefined) return true;
    return hasReceiptLinkGrantInTx(tx, linkId, accountId, authentication);
}

const DEPLOYMENT_TARGET_AUTH_RECEIPT_SELECT = {
    id: true,
    environmentId: true,
    targetLinkId: true,
    contentArtifactId: true,
    contentHeaderVersion: true,
    contentBodyVersion: true,
} as const;

type DeploymentTargetAuthReceiptRow = Readonly<{
    id: string;
    environmentId: string;
    targetLinkId: string;
    contentArtifactId: string | null;
    contentHeaderVersion: number;
    contentBodyVersion: number;
}>;

/** One metadata selector serves read roots and native member admission after Source authority is decided. */
export async function readDeploymentTargetAuthorizationInTx(tx: Tx,
    environment: Readonly<{ id: string; deletedAt: Date | null; runtimeTargetLinkId: string | null;
        controllerMachineId: string | null; revision: number; contentArtifactId: string | null;
        contentHeaderVersion: number; contentBodyVersion: number }>,
    admission: Exclude<DeploymentReadAdmissionV1, { actionId: ProjectReadinessActionIdV1 | typeof ACTION_INVOKE_ACTION_ID_V1 }> | DeploymentRestartNativeAdmissionV1
        | DeploymentRestoreNativeAdmissionV1 | Omit<DeploymentRestoreNativeAdmissionV1, 'expectedRevision'> | DeploymentBackupNativeAdmissionV1
        | Readonly<{ actionId: typeof ACTION_INVOKE_ACTION_ID_V1 | typeof deploymentActionIds.DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1; environmentId: string; deploymentId: string;
            targetLinkId: string; machineId: string; installationId: string }>,
    contentAdmission?: Readonly<{ actorAccountId: string; owner: ProjectSourceOwnerV1 }>,
    installedMachine?: Readonly<{ machineId: string; installationId: string }>,
    /** The restore mint admitted this installation as the person's own copy restore recipient: it opens its own
     * copy seal of the source backup credential, so it need not be a source member. */
    copySealRecipient?: true | (() => Promise<boolean>),
    preloadedReceipt?: DeploymentTargetAuthReceiptRow | null | undefined,
): Promise<DeploymentTargetAuthorization> {
    const scope = admission.actionId === ACTION_INVOKE_ACTION_ID_V1 ? createDeploymentReadScopeV1()
        : getActionSpec(admission.actionId).deploymentReadScope;
    if (scope?.target === 'current_health') {
        // Home admits who may read this runtime link's health on its controller;
        // the controller's health owner answers what each target kind can report.
        const link = await tx.deploymentTargetLink.findFirst({ where: {
            id: admission.targetLinkId, environmentId: environment.id,
        }, select: { id: true, deletedAt: true, detachedAt: true, role: true } });
        if (!link || environment.deletedAt || environment.controllerMachineId !== admission.machineId
            || environment.runtimeTargetLinkId !== link.id
            || link.deletedAt || link.detachedAt || link.role !== 'runtime') return null;
        return { ok: true, artifactIds: [] };
    }
    if (!scope) return null;
    if ('kind' in admission && (admission.kind === 'backup' || admission.kind === 'restore') && !admission.deploymentId) {
        const [link] = await readCurrentManagedDataTargetLinksInTx(tx, {
            environmentId: environment.id, targetLinkIds: [admission.targetLinkId],
        }) ?? [];
        if (!link || !hasDeploymentArtifactContentV1(link) || environment.deletedAt
            || !hasDeploymentArtifactContentV1(environment) || !installedMachine
            || environment.controllerMachineId !== admission.machineId
            || installedMachine.machineId !== admission.machineId
            || installedMachine.installationId !== admission.installationId
            || (admission.kind === 'restore' && (admission.mode === 'recover'
                || admission.source.kind !== 'repository' || admission.source.origin))) return null;
        if (!('expectedRevision' in admission) || admission.expectedRevision !== environment.revision) {
            return { ok: false, code: 'source_changed' };
        }
        return { ok: true, artifactIds: [environment.contentArtifactId, link.contentArtifactId] };
    }
    if (!('deploymentId' in admission) || !admission.deploymentId) return null;
    // An omitted link resolves from the exact receipt; it never reaches a lookup as undefined (a Prisma wildcard).
    const receipt = preloadedReceipt !== undefined && (preloadedReceipt === null || preloadedReceipt.id === admission.deploymentId)
        ? preloadedReceipt
        : await tx.deployment.findUnique({ where: { id: admission.deploymentId }, select: DEPLOYMENT_TARGET_AUTH_RECEIPT_SELECT });
    const targetLinkId = admission.targetLinkId ?? receipt?.targetLinkId;
    const link = receipt && targetLinkId ? await tx.deploymentTargetLink.findFirst({ where: { id: targetLinkId, environmentId: environment.id },
        include: { machines: true } }) : null;
    const copy = scope.target === 'restore_receipt' && 'source' in admission
        && admission.source.kind === 'repository' && admission.source.origin;
    if (!link || !receipt || !copy && receipt.environmentId !== environment.id) return null;
    if (scope.target !== 'historical_receipt') {
        if (environment.deletedAt || environment.runtimeTargetLinkId !== link.id || link.deletedAt || link.detachedAt
            || link.role !== 'runtime' || link.sourceKind !== 'host' || link.targetKind !== 'ownServer'
            || scope.target !== 'restore_receipt' && link.activeDeploymentId !== receipt.id) return null;
    }
    if (!copy && receipt.targetLinkId !== link.id) {
        if (scope.target !== 'restore_receipt' || !('source' in admission) || admission.source.kind !== 'repository'
            || !link.predecessorTargetLinkId) return null;
        const retained = await tx.deploymentTargetLink.findMany({ where: { environmentId: environment.id },
            select: { id: true, environmentId: true, predecessorTargetLinkId: true } });
        const headers = retained.map(row => ({ ...row, predecessorTargetLinkId: row.predecessorTargetLinkId ?? undefined }));
        if (!getDeploymentTargetLinkLineageV1({ ...link, predecessorTargetLinkId: link.predecessorTargetLinkId },
            headers).has(receipt.targetLinkId)) return null;
    }
    const receiptContents = !copy && hasDeploymentReceiptContentV1(receipt) ? [receipt] : [];
    if (!copy && !receiptContents.length) return null;
    if (scope.target !== 'historical_receipt' && !copy) {
        const member = link.machines.find(member => member.machineId === admission.machineId && member.state === 'active');
        if (!member) {
            if (!(typeof copySealRecipient === 'function' ? await copySealRecipient() : copySealRecipient)) return null;
        } else if (installedMachine?.machineId === member.machineId && installedMachine.installationId !== member.installationId) {
            if (admission.installationId !== installedMachine.installationId && admission.installationId !== member.installationId) return null;
            return { ok: false, placement: projectDeploymentRuntimeInstallationReplacedFailure({ machineId: member.machineId, retiredInstallationId: member.installationId }) };
        } else if (member.installationId !== admission.installationId) {
            return null;
        }
    }
    const artifactIds = [environment, link, ...receiptContents].filter(hasDeploymentArtifactContentV1)
        .map(row => row.contentArtifactId);
    if (scope.target === 'restore_receipt') {
        const active = link.activeDeploymentId ? await tx.deployment.findFirst({ where: { id: link.activeDeploymentId,
            environmentId: environment.id, targetLinkId: link.id },
            select: { contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } }) : null;
        if (!active || !hasDeploymentReceiptContentV1(active)) return null;
        if (contentAdmission) {
            const failures = await admitDeploymentStoredContentsInTx(tx, contentAdmission.actorAccountId, contentAdmission.owner, [
                { reference: environment, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, access: 'read' },
                { reference: link, expectedStoredKind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, access: 'read' },
                ...[...receiptContents, active].map(reference => ({ reference, expectedStoredKind: DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1, access: 'read' as const })),
            ]);
            if (failures.some(failure => failure !== null)) return null;
        }
        artifactIds.push(active.contentArtifactId);
    }
    // Historical logs deliberately do not infer captured build placement from
    // today's builder or active head. Their native owner proves that private fact.
    if (scope.target !== 'historical_receipt' && 'expectedRevision' in admission && scope.requireEnvironmentRevision
        && admission.expectedRevision !== environment.revision) return { ok: false, code: 'source_changed' };
    return { ok: true, artifactIds, ...(!copy ? { receiptTargetLinkId: receipt.targetLinkId } : {}) };
}

/** An admitted Project read selects current content membership without repeating Source authority. */
export async function readAdmittedProjectReadinessScopeInTx(tx: Tx,
    admission: Extract<DeploymentReadAdmissionV1, { actionId: ProjectReadinessActionIdV1 }>,
): Promise<Readonly<{ artifactContents: readonly DeploymentContentReference[]; servingDeploymentIds: readonly string[] }>> {
    const artifactContents: DeploymentContentReference[] = [];
    const servingDeploymentIds: string[] = [];
    for (const ids of portableQueryChunks({ values: admission.environments.map(item => item.environmentId), bindingsPerValue: 1,
        fixedBindings: 1 })) {
        const environments = await tx.deploymentEnvironment.findMany({ where: { id: { in: [...ids] }, projectSourceId: admission.projectId },
            select: { id: true, runtimeTargetLinkId: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } });
        if (environments.length === 0) continue;
        artifactContents.push(...environments.filter(hasDeploymentArtifactContentV1));
        const runtimeLinkIds = new Set(environments.flatMap(environment => environment.runtimeTargetLinkId ? [environment.runtimeTargetLinkId] : []));
        const links = await tx.deploymentTargetLink.findMany({ where: { environmentId: { in: environments.map(environment => environment.id) } },
            select: { id: true, activeDeploymentId: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } });
        artifactContents.push(...links.filter(hasDeploymentArtifactContentV1));
        const chunkServingIds = [...new Set(links.flatMap(link =>
            runtimeLinkIds.has(link.id) && link.activeDeploymentId ? [link.activeDeploymentId] : []))];
        if (chunkServingIds.length > 0) {
            servingDeploymentIds.push(...chunkServingIds);
            for (const receiptIds of portableQueryChunks({ values: chunkServingIds, bindingsPerValue: 1 })) {
                const receipts = await tx.deployment.findMany({ where: { id: { in: [...receiptIds] } },
                    select: { contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } });
                artifactContents.push(...receipts.filter(hasDeploymentReceiptContentV1));
            }
        }
    }
    return { artifactContents, servingDeploymentIds };
}
