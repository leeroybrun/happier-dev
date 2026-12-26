import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { openArtifactStoredContentBytes } from '@/app/artifacts/artifactStoredContent';
import { readDeploymentDomainArtifactV1, readDeploymentDomainAddressV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import { DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { ProjectSourceOwnerV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import type { DeploymentTelemetryAssignmentsV1 } from '@happier-dev/protocol/deployments/deploymentTelemetryV1';
import { DEPLOYMENT_TELEMETRY_ORIGIN_DOMAIN_STATE, deploymentTelemetryCandidateSelect, deploymentTelemetryCapabilitiesSelect,
    projectDeploymentTelemetryCapabilities, readWorkersTelemetryCandidate } from './deploymentPublication';
import { type DeploymentReceiptGetResultV1Schema, projectDeploymentControllerAvailabilityV1, hasDeploymentReceiptContentV1,
    type DeploymentEnvironmentAccessInputV1, type DeploymentEnvironmentAccessResultV1, type DeploymentEnvironmentControllerResultV1,
    type DeploymentEnvironmentGetInputV1, type DeploymentEnvironmentGetResultV1, type DeploymentReceiptGetInputV1,
    type DeploymentEnvironmentListInputV1, type DeploymentReceiptListInputV1, type DeploymentReceiptReadBatchInputV1,
    type DeploymentReceiptReadBatchResultV1, DeploymentStateV1Schema } from '@happier-dev/protocol';
import { DeploymentDomainHeaderV1Schema, DeploymentEnvironmentHeaderV1Schema, DeploymentReceiptHeaderV1Schema, DeploymentTargetLinkHeaderV1Schema } from '@happier-dev/protocol';
import { canTransitionDeploymentV1, projectDeploymentReceiptActivityV1 } from '@happier-dev/deployments/contracts/v1';
import { getActivePrismaRuntime, getDbProviderFromEnv, prismaRuntime } from '@/storage/prisma';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import type { Tx } from '@/storage/inTx';
import { API_TOKEN_ENVIRONMENT_WORK_ACTION_IDS_V1, evaluateApiTokenGrantV1, type ApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { deploymentFailure, resolveDeploymentEnvironmentAdmissionInTx, projectDeploymentSourceAdmission,
    canDeployDeploymentEnvironment, canTeardownDeploymentEnvironment, admitDeploymentDefinitionMachinesInTx, type DeploymentAuthentication, type DeploymentSourceAdmission } from './deploymentAdmission';
import { DEPLOYMENT_ENVIRONMENT_HEADER_SELECT, loadDeploymentEnvironmentForReadInTx, loadDeploymentEnvironmentInTx, projectDeploymentEnvironmentHeader, readDeploymentDatabasePolicyInTx,
    readDeploymentEnvironmentRequiredSecretUsesInTx, readDeploymentPreviewTemplateEnvironmentId } from './deploymentEnvironmentService';
import { readEnvironmentSecretGrantCoverageInTx } from './environmentSecretGrantRepository';
import { DEPLOYMENT_SECRET_SCOPE_PURPOSES_V1 } from '@happier-dev/deployments';
import { loadDeploymentTargetRowsInTx, projectDeploymentRuntimeReinstallMembers, projectDeploymentTargetHeader,
    readDeploymentEnvironmentMachinesInTx } from './deploymentTargetLinkService';
import { DEPLOYMENT_MACHINE_INSTALLATION_REPLACED_REASON_V1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readCompleteTeardownTargetLinkIdsInTx } from './deploymentDispositionService';
import { openDeploymentReadCursor, refuseDeploymentReadCursor, sealDeploymentReadCursor } from './deploymentReadCursor';
import { projectDeploymentListRow, projectDeploymentSourcePresentation } from './deploymentListProjection';
import { DEPLOYMENT_RECEIPT_HEADER_SELECT, projectDeploymentReceiptHeader, readDeploymentReceiptByRequestKeyInTx, type DeploymentReceiptHeaderRow } from './deploymentService';
import { readLiveReferencedDeploymentIdsInTx } from './deploymentLiveReferences';
import { admitDeploymentStoredContentInTx, admitDeploymentStoredContentReadsInTx, admitDeploymentStoredContentsInTx, deploymentContentReference, projectPlainDeploymentStoredContent } from './deploymentStoredContent';
import { readDeploymentPendingContent } from './deploymentPendingService';
import type { MachineDeploymentReferencesInputV1, MachineDeploymentReferencesPageV1, MachineReferenceV1 } from '@happier-dev/protocol/machines/machineReferenceCensusV1';
import { MachineDeploymentReferenceRoleV1Schema } from '@happier-dev/protocol/machines/machineReferenceCensusV1';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { resolveEffectiveMachineAccessForMachinesInTx } from '@/app/machines/machineAccess';
import { serializeMachinePresence } from '@/app/machines/machineSerialization';
import type { Prisma } from '@prisma/client';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { readProjectSourcesCustodyInTx, resolveProjectSourcesAccessInTx } from '@/app/projects/sources/projectSourceService';
import { platformTargetSupportsRole, readPlatformDeploymentTargetKey } from '@/app/workers/platformTargetRole';
import { resolveProjectSourceQueryScopeInTx } from '@/app/projects/sources/projectSourceQuery';
import { deploymentInProgressStates } from './deploymentAcceptedExecution';
import { readDeploymentDomainEnvironmentIdsForMachineInTx, projectDeploymentDomainMachineReferences, projectDeploymentDomainHeader,
    hasDeploymentDomainVerifiedPublicHttps, readLegacyPlainDeploymentDomainOrigins } from './deploymentDomainService';
import type { VerifiedExternalActionExecutionRequest } from '@/app/auth/externalActionExecutionAuthorization';
import { normalizeScmHostingRepositoryIdentity, sameScmHostingRepositoryIdentity } from '@happier-dev/protocol/scm/hostingRepositoryIdentity';
import { readDeploymentBindingSavedSecretRevisionsV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { readSavedSecretResourcesForAccountInTx } from '@/app/account/savedSecrets/savedSecretResourceService';
import { DeploymentApprovalEnvironmentResultV1Schema } from '@happier-dev/protocol/deployments/deploymentApprovalScopeV1';
import { readArtifactHeadersForCallerInTx, readArtifactsForCallerInTx, readBodiesForAdmittedArtifactHeadersInTx,
    type ArtifactListItemForCaller } from '@/app/artifacts/artifactAccessService';
import { projectArtifactHttpRead } from '@/app/artifacts/artifactHttpRead';
import { artifactVisibleWhere } from '@/app/artifacts/artifactClassification';
import { hasReceiptLinkGrantInTx, readEnvironmentReceiptLinkGranteesInTx, readReceiptLinkGranteesInTx } from '@/app/artifacts/artifactSourceReaders';
import { deploymentEnvironmentPrincipalSelect, type DeploymentEnvironmentPrincipalRow } from './deploymentEnvironmentDeployers';
import { DEPLOYMENT_SKIPPED_STATE_V1 } from '@happier-dev/protocol/deployments/deploymentStateV1';

type AcceptedDeploymentRead = NonNullable<VerifiedExternalActionExecutionRequest['acceptedDeploymentReceipt']>['read'];

/** Approval needs the admitted relationship, never private definition or Link content. */
export async function readDeploymentApprovalEnvironmentInTx(tx: Tx, actorAccountId: string,
    input: Readonly<{ serverId: string; environmentId: string }>, authentication: DeploymentAuthentication,
    admittedEnvironmentId?: string,
) {
    const loaded = admittedEnvironmentId === undefined
        ? await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication)
        : null;
    if (loaded && !loaded.ok) return loaded;
    const environment = loaded?.row ?? await tx.deploymentEnvironment.findUnique({ where: { id: admittedEnvironmentId ?? input.environmentId },
        select: { id: true, projectSourceId: true, purpose: true, previewTemplateEnvironmentId: true,
            previewCompanionOfEnvironmentId: true,
            previewCompanionOfEnvironment: { select: { previewTemplateEnvironmentId: true } } } });
    if (!environment) return deploymentFailure('deployment_unavailable', { phase: 'deployment.approval.environment.read', causeKind: 'not_found' });
    const previewTemplateEnvironmentId = readDeploymentPreviewTemplateEnvironmentId(environment);
    return DeploymentApprovalEnvironmentResultV1Schema.parse({ ok: true, environment: {
        id: environment.id, projectSourceId: environment.projectSourceId, purpose: environment.purpose,
        ...(environment.previewCompanionOfEnvironmentId ? { previewCompanionOfEnvironmentId: environment.previewCompanionOfEnvironmentId } : {}),
        ...(previewTemplateEnvironmentId ? { previewTemplateEnvironmentId } : {}),
    } });
}

function acceptedEnvironmentRead(read: AcceptedDeploymentRead, environmentId: string, deploymentId?: string) {
    return read && (read.environmentId === environmentId || deploymentId !== undefined && read.deploymentId === deploymentId)
        ? { environmentId } : undefined;
}

/** Source rights only: private Artifact availability and native effects retain their own admission. */
export async function readDeploymentEnvironmentAccessInTx(tx: Tx, actorAccountId: string,
    input: DeploymentEnvironmentAccessInputV1, authentication: DeploymentAuthentication = {},
): Promise<DeploymentEnvironmentAccessResultV1> {
    const environmentIds = [...new Set(input.environmentIds)];
    if (!environmentIds.length) return { ok: true, items: [] };
    if (await readCurrentServerIdentityId(process.env, tx) !== input.serverId) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.access.server', causeKind: 'server_mismatch' });
    const environments = new Map<string, Readonly<{ id: string; projectSourceId: string; deletedAt: Date | null; deployerMode: string;
        telemetryMachineId?: string | null; principals: readonly DeploymentEnvironmentPrincipalRow[] }>>();
    for (const ids of portableQueryChunks({ values: environmentIds, bindingsPerValue: 1, fixedBindings: 1 })) {
        const rows = await tx.deploymentEnvironment.findMany({ where: { id: { in: [...ids] } },
            select: { id: true, projectSourceId: true, deletedAt: true, deployerMode: true,
                telemetryMachineId: input.includeTelemetryRoute === true, principals: deploymentEnvironmentPrincipalSelect } });
        for (const row of rows) environments.set(row.id, row);
    }
    const sources = await resolveProjectSourcesAccessInTx(tx, actorAccountId,
        [...new Set([...environments.values()].map(row => row.projectSourceId))], authentication, { includeDeleted: true });
    const items: Extract<DeploymentEnvironmentAccessResultV1, { ok: true }>['items'] = [];
    for (const environmentId of environmentIds) {
        const environment = environments.get(environmentId);
        const source = environment ? sources.get(environment.projectSourceId) : undefined;
        // Missing, malformed and unreadable records disclose the same absence.
        if (!environment || !source?.ok) continue;
        const collectorMachineId = environment.deletedAt === null ? environment.telemetryMachineId : null;
        items.push({ environmentId, read: true,
            deploy: canDeployDeploymentEnvironment(projectDeploymentSourceAdmission(source), environment),
            ...(collectorMachineId ? { telemetryRoute: { projectSourceId: environment.projectSourceId, collectorMachineId } } : {}) });
    }
    return { ok: true, items };
}

/**
 * Content-free routing for one deployment submission (plan 40 §6.8): the Environment's current
 * controller, disclosed only to a caller who may deploy it now. An API token must also be
 * granted a deploy, rollback, restart or backup there by the canonical grant evaluator; that is
 * a routing fact, never a Machine grant. Home still admits the submission itself.
 */
export async function readDeploymentEnvironmentControllerInTx(tx: Tx, actorAccountId: string,
    input: Readonly<{ serverId: string; environmentId: string }>, authentication: DeploymentAuthentication,
    apiTokenGrant?: ApiTokenGrantV1,
): Promise<DeploymentEnvironmentControllerResultV1> {
    const loaded = await loadDeploymentEnvironmentInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication);
    const machineId = loaded.ok ? loaded.row.controllerMachineId : null;
    // One answer for every Environment the token doesn't reach, whether or not it exists.
    if (apiTokenGrant && !API_TOKEN_ENVIRONMENT_WORK_ACTION_IDS_V1.some(actionId => evaluateApiTokenGrantV1({ grant: apiTokenGrant,
        actionId, environmentId: input.environmentId, environmentAdmission: 'pre_open',
        ...(machineId ? { target: { kind: 'machine' as const, machineId }, targetMachineId: machineId } : {}) }).ok)) {
        return deploymentFailure('deployment_access_denied', { phase: 'deployment.environment.controller.grant', causeKind: 'access_denied' });
    }
    if (!loaded.ok) return loaded;
    if (loaded.row.deletedAt || !canDeployDeploymentEnvironment(loaded.admission, loaded.row)) {
        return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.controller.access',
            causeKind: loaded.row.deletedAt ? 'already_deleted' : 'access_denied' });
    }
    if (!loaded.row.controllerMachineId) return deploymentFailure('unsupported_action', {
        phase: 'deployment.environment.controller.placement', causeKind: 'binding_missing',
    });
    return { ok: true, serverId: input.serverId, environmentId: loaded.row.id, controllerMachineId: loaded.row.controllerMachineId };
}

function deploymentMachineReferenceWhere(machineId: string) {
    return { OR: [{ controllerMachineId: machineId }, { buildMachineId: machineId }, { edgeMachineId: machineId }, { telemetryMachineId: machineId },
        { deployments: { some: { state: { in: deploymentInProgressStates() }, OR: [
            { acceptedControllerMachineId: machineId }, { acceptedBuildMachineId: machineId },
        ] } } },
        { targetLinks: { some: { OR: [{ machineId }, { machines: { some: { machineId } } }] } } }],
    } satisfies Prisma.DeploymentEnvironmentWhereInput;
}

/** Machine removal reads only matching relational custody, including retained/tombstoned links. */
export async function readDeploymentMachineReferencesInTx(tx: Tx, actorAccountId: string,
    input: MachineDeploymentReferencesInputV1, authentication: DeploymentAuthentication = {},
): Promise<MachineDeploymentReferencesPageV1 | ReturnType<typeof deploymentFailure<'deployment_unavailable'>>> {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.homeId) return deploymentFailure('deployment_unavailable', { phase: 'deployment.machine.references.server', causeKind: 'server_mismatch' });
    const access = await resolveEffectiveMachineAccessForMachinesInTx(tx, { accountIds: [actorAccountId], machineIds: [input.machineId] });
    if (!access.get(input.machineId)?.get(actorAccountId)) return deploymentFailure('deployment_unavailable', { phase: 'deployment.machine.references.access', causeKind: 'access_denied' });
    const limit = ARTIFACT_LIST_PAGE_MAX_ITEMS_V1;
    const capturedDomainEnvironmentIds = await readDeploymentDomainEnvironmentIdsForMachineInTx(tx, {
        machineId: input.machineId, afterEnvironmentId: input.cursor, limit: limit + 1,
    });
    const rows = await tx.deploymentEnvironment.findMany({ where: {
        ...(input.cursor ? { id: { gt: input.cursor } } : {}),
        OR: [deploymentMachineReferenceWhere(input.machineId), { id: { in: capturedDomainEnvironmentIds } }],
    }, select: { id: true, projectSourceId: true, controllerMachineId: true, buildMachineId: true, edgeMachineId: true, telemetryMachineId: true,
        runtimeTargetLinkId: true, deployments: { where: { state: { in: deploymentInProgressStates() }, OR: [
            { acceptedControllerMachineId: input.machineId }, { acceptedBuildMachineId: input.machineId },
        ] }, select: { acceptedControllerMachineId: true, acceptedBuildMachineId: true } }, targetLinks: { where: {
            OR: [{ machineId: input.machineId }, { machines: { some: { machineId: input.machineId } } }],
        }, select: { id: true, role: true, deletedAt: true, detachedAt: true } },
        domains: { where: { deletedAt: null }, select: { id: true, environmentId: true, capturedPlacements: true } } },
    orderBy: { id: 'asc' }, take: limit + 1 });
    const references: MachineReferenceV1[] = [];
    const selected = rows.slice(0, limit);
    const sources = await resolveProjectSourcesAccessInTx(tx, actorAccountId,
        [...new Set(selected.map(row => row.projectSourceId))], authentication, { includeDeleted: true });
    let coverage: MachineDeploymentReferencesPageV1['coverage'] = 'complete';
    for (const row of selected) {
        // Hidden Source identities stay hidden, but cannot become a false "unused" fact.
        if (!sources.get(row.projectSourceId)?.ok) { coverage = 'partial'; continue; }
        const roles = new Set<NonNullable<MachineReferenceV1['deploymentRoles']>[number]>();
        for (const link of row.targetLinks) roles.add(link.detachedAt ? 'detached'
            : link.deletedAt ? 'retiring' : link.role === 'data' ? 'data'
                : row.runtimeTargetLinkId !== link.id ? 'retiring' : 'runtime');
        if (row.controllerMachineId === input.machineId) roles.add('controller');
        if (row.buildMachineId === input.machineId) roles.add('build');
        if (row.edgeMachineId === input.machineId) roles.add('edge');
        if (row.telemetryMachineId === input.machineId) roles.add('telemetry');
        if (capturedDomainEnvironmentIds.includes(row.id) && row.edgeMachineId !== input.machineId && row.targetLinks.length === 0) roles.add('retiring');
        for (const receipt of row.deployments) {
            if (receipt.acceptedControllerMachineId === input.machineId) roles.add('controller');
            if (receipt.acceptedBuildMachineId === input.machineId) roles.add('build');
        }
        references.push({ kind: 'deployment_environment', id: row.id, name: '',
            deploymentDomains: row.domains.flatMap(domain => projectDeploymentDomainMachineReferences(domain, input.machineId)),
            deploymentRoles: MachineDeploymentReferenceRoleV1Schema.options.filter(role => roles.has(role)) });
    }
    return { homeId: input.homeId, machineId: input.machineId, coverage, references,
        // A cursor must not disclose an unreadable Environment id. If no
        // admitted row can advance this page, coverage already records partial.
        nextCursor: rows.length > limit ? references.at(-1)?.id ?? null : null };
}

const PLAIN_DOMAIN_ORIGIN_CACHE_MAX_ENTRIES = 4_096;
const plainDomainOriginCache = new Map<string, string | null>();

function rememberPlainDomainOrigin(cacheKey: string, origin: string | null) {
    if (plainDomainOriginCache.has(cacheKey)) {
        plainDomainOriginCache.delete(cacheKey);
    } else if (plainDomainOriginCache.size >= PLAIN_DOMAIN_ORIGIN_CACHE_MAX_ENTRIES) {
        const oldest = plainDomainOriginCache.keys().next().value;
        if (oldest !== undefined) plainDomainOriginCache.delete(oldest);
    }
    plainDomainOriginCache.set(cacheKey, origin);
}

/** Reads verified Plain origins and opaque E2EE Domain references for active Environments. */
export async function readDeploymentDomainAnalyticsOrigins(tx: Tx, environmentIds: readonly string[]) {
    const origins = new Map<string, Set<string>>();
    const encryptedDomains = new Map<string, ReturnType<typeof deploymentContentReference<string>>[]>();
    const addOrigins = (environmentId: string, values: readonly string[]) => {
        const environmentOrigins = origins.get(environmentId) ?? new Set<string>();
        values.forEach(origin => environmentOrigins.add(origin));
        origins.set(environmentId, environmentOrigins);
    };
    for (const ids of portableQueryChunks({ values: environmentIds, bindingsPerValue: 1 })) {
        const active = await tx.deploymentDomain.findMany({
            where: { environmentId: { in: [...ids] }, state: DEPLOYMENT_TELEMETRY_ORIGIN_DOMAIN_STATE, deletedAt: null,
                contentArtifact: { kind: DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1, deletedAt: null } },
            select: { id: true, environmentId: true, capturedPlacements: true,
                contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true,
                contentArtifact: { select: { id: true, headerVersion: true, bodyVersion: true,
                    account: { select: { encryptionMode: true } } } } },
        });
        const uncachedPlainDomains: Array<{ domain: typeof active[number] & { contentArtifactId: string }; artifactId: string; cacheKey: string }> = [];
        for (const domain of active) {
            const artifact = domain.contentArtifact;
            if (!artifact || !hasDeploymentArtifactContentV1(domain)) continue;
            if (artifact.account?.encryptionMode === 'plain') {
                const legacy = readLegacyPlainDeploymentDomainOrigins(domain);
                if (legacy.length) {
                    addOrigins(domain.environmentId, legacy);
                } else {
                    if (domain.contentHeaderVersion !== artifact.headerVersion
                        || domain.contentBodyVersion !== artifact.bodyVersion) continue;
                    const cacheKey = `${artifact.id}:${artifact.headerVersion}:${artifact.bodyVersion}`;
                    if (plainDomainOriginCache.has(cacheKey)) {
                        const cached = plainDomainOriginCache.get(cacheKey);
                        if (cached) addOrigins(domain.environmentId, [cached]);
                    } else {
                        uncachedPlainDomains.push({ domain, artifactId: artifact.id, cacheKey });
                    }
                }
            } else if (artifact.account?.encryptionMode === 'e2ee' && hasDeploymentDomainVerifiedPublicHttps(domain)) {
                const refs = encryptedDomains.get(domain.environmentId) ?? [];
                refs.push(deploymentContentReference(domain));
                encryptedDomains.set(domain.environmentId, refs);
            }
        }
        if (uncachedPlainDomains.length > 0) {
            const artifactIds = [...new Set(uncachedPlainDomains.map(item => item.artifactId))];
            const artifacts = await tx.artifact.findMany({
                where: { id: { in: artifactIds } },
                select: { id: true, accountId: true, header: true, headerVersion: true,
                    body: true, bodyVersion: true, dataEncryptionKey: true },
            });
            const artifactsById = new Map(artifacts.map(artifact => [artifact.id, artifact]));
            for (const { domain, artifactId, cacheKey } of uncachedPlainDomains) {
                const artifact = artifactsById.get(artifactId);
                if (!artifact || artifact.accountId === null || artifact.headerVersion !== domain.contentHeaderVersion
                    || artifact.bodyVersion !== domain.contentBodyVersion) continue;
                const mode = 'plain' as const;
                const address = { accountId: artifact.accountId, artifactId: artifact.id, mode, dataEncryptionKey: artifact.dataEncryptionKey };
                const header = openArtifactStoredContentBytes({ ...address, field: 'header', content: artifact.header });
                const body = openArtifactStoredContentBytes({ ...address, field: 'body', content: artifact.body });
                if (!header || !body) {
                    rememberPlainDomainOrigin(cacheKey, null);
                    continue;
                }
                const opened = projectPlainDeploymentStoredContent({ ...artifact, header, body, encryptionMode: mode }, domain, readDeploymentDomainArtifactV1);
                const host = opened.ok && opened.content ? readDeploymentDomainAddressV1(opened.content) : null;
                const origin = host ? `https://${host}` : null;
                rememberPlainDomainOrigin(cacheKey, origin);
                if (origin) addOrigins(domain.environmentId, [origin]);
            }
        }
    }
    return { origins, encryptedDomains };
}

/** The route has authenticated this collector installation. Domain custody comes from its exact retained records. */
export async function readDeploymentTelemetryAssignmentsInTx(tx: Tx, machineId: string): Promise<DeploymentTelemetryAssignmentsV1> {
    const rows = await tx.deploymentEnvironment.findMany({
        where: { telemetryMachineId: machineId, deletedAt: null },
        select: { id: true, telemetryTokenHash: true, ...deploymentTelemetryCandidateSelect,
            ...deploymentTelemetryCapabilitiesSelect, analyticsPublicKeyHash: true,
            projectSource: { select: { owner: true } } },
        orderBy: { id: 'asc' },
    });
    const { origins, encryptedDomains } = await readDeploymentDomainAnalyticsOrigins(tx,
        rows.filter(row => row.telemetryEventsEnabled).map(row => row.id));
    return { ok: true, assignments: rows.flatMap(row => {
        // A Team's existing native issue writer receives its owning Team.
        const owner = ProjectSourceOwnerV1Schema.safeParse(row.projectSource.owner);
        const assignment = { environmentId: row.id, tokenHash: row.telemetryTokenHash,
            capabilities: projectDeploymentTelemetryCapabilities(row),
            ...(owner.success && owner.data.kind === 'team' ? { teamId: owner.data.teamId } : {}),
            ...(row.telemetryEventsEnabled ? {
                ...(row.analyticsPublicKeyHash ? { eventsPublicKeyHash: row.analyticsPublicKeyHash } : {}),
                eventsAllowedOrigins: [...(origins.get(row.id) ?? [])].sort(),
                ...(encryptedDomains.has(row.id) ? { eventsOriginDomains: encryptedDomains.get(row.id) } : {}),
            } : {}),
        };
        const candidate = readWorkersTelemetryCandidate(row);
        return candidate !== null && candidate !== assignment.tokenHash
            ? [assignment, { ...assignment, tokenHash: candidate }] : [assignment];
    }) };
}

/** Header reads acquire only demanded Artifact heads; clients own all private body opening. */
export async function readDeploymentEnvironmentInTx(tx: Tx, actorAccountId: string, input: DeploymentEnvironmentGetInputV1,
    authentication: DeploymentAuthentication = {},
    acceptedRead?: AcceptedDeploymentRead,
    registryRead?: VerifiedExternalActionExecutionRequest['registryAppUpdateRead'],
    includeArtifacts?: true,
) {
    const registryEnvironment = registryRead?.environmentId === input.environmentId ? registryRead : undefined;
    const acceptedEnvironment = acceptedEnvironmentRead(acceptedRead, input.environmentId);
    const loaded = await loadDeploymentEnvironmentForReadInTx(tx, actorAccountId, input.serverId, input.environmentId, authentication, {
        acceptedRead: acceptedEnvironment ?? registryEnvironment,
        linkGrant: { kind: 'environment' },
    });
    if (!loaded.ok) return loaded;
    const pending = readDeploymentPendingContent(loaded.row);
    if (!pending.ok) return pending;
    // One Environment read includes runtime, data and retained link custody.
    // A standalone Link View grant sees ONLY the Links granted to the actor.
    const acceptedOrRegistryRead = Boolean(acceptedEnvironment || registryEnvironment);
    const includeReadinessProjection = hasDeploymentArtifactContentV1(loaded.row) && !loaded.linkGrantOnly && (!acceptedOrRegistryRead || acceptedRead?.readinessFacts === true);
    const includeRuntimeReinstall = !acceptedOrRegistryRead && !loaded.linkGrantOnly;
    const captures = loaded.linkGrantOnly ? null : readDeploymentBindingSavedSecretRevisionsV1(loaded.row.referencedSavedSecretRevisions);
    const resourceIds = captures?.map(capture => capture.resourceId);
    // Stage 1: independent reads depending only on the admitted Environment row (targets, saved secrets, DB policy).
    const [allTargetRows, resources, databasePolicy] = await Promise.all([
        loadDeploymentTargetRowsInTx(tx, loaded.row.id),
        resourceIds?.length ? readSavedSecretResourcesForAccountInTx(tx, actorAccountId,
            authentication.authenticationAuthority
                ? { ...authentication, authenticationAuthority: authentication.authenticationAuthority } : undefined,
            resourceIds) : Promise.resolve([]),
        acceptedOrRegistryRead ? Promise.resolve(loaded.row) : readDeploymentDatabasePolicyInTx(tx, loaded.row),
    ]);
    if (loaded.row.runtimeTargetLinkId && !allTargetRows.some(link => link.id === loaded.row.runtimeTargetLinkId)) {
        return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.read.runtime_target', causeKind: 'binding_missing' });
    }
    const targetRows = loaded.linkGrantOnly
        ? allTargetRows.filter(link => loaded.grantedLinkIds.has(link.id))
        : allTargetRows;
    const targetLinks = targetRows.map(projectDeploymentTargetHeader);
    const runtimeLink = includeReadinessProjection
        ? targetRows.find(row => row.id === loaded.row.runtimeTargetLinkId)
        : undefined;
    // Stage 2: independent reads depending on targetRows/targetLinks (stored contents, teardown IDs, machine presence).
    // Registry admission already selected this Environment. Its Artifact GET
    // consumes the current reference through the existing mode/envelope reader.
    // A standalone Link-only Guest never gets decrypt access to the Environment
    // artifact; admit only their granted TargetLink artifacts.
    const admittedArtifactHeaders = new Map<string, ArtifactListItemForCaller>();
    const storedContentInputs = [
        ...(loaded.linkGrantOnly || !hasDeploymentArtifactContentV1(loaded.row) ? [] : [{ reference: loaded.row, expectedStoredKind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, access: 'read' as const, pendingDeploy: pending.pendingDeploy }]),
        ...targetLinks.filter(hasDeploymentArtifactContentV1).map(reference => ({ reference, expectedStoredKind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1, access: 'read' as const })),
    ];
    const [failures, retainedTargetLinkCleanupCompleteIds, environmentMachines] = await Promise.all([
        registryEnvironment || acceptedRead?.contentCustody && acceptedEnvironment
            ? Promise.resolve([])
            : includeArtifacts
                ? (async () => {
                    const ids = [...new Set(storedContentInputs.map(entry => entry.reference.contentArtifactId))];
                    const headerReads = await readArtifactHeadersForCallerInTx(tx, { actorAccountId, artifactIds: ids });
                    const reads = new Map(headerReads.map(item => [item.artifactId, item.read]));
                    for (const item of headerReads) {
                        if (item.read.ok) admittedArtifactHeaders.set(item.artifactId, item.read.artifact);
                    }
                    return admitDeploymentStoredContentReadsInTx(tx, reads, storedContentInputs.map(entry => ({
                        ...entry, owner: loaded.admission.owner,
                    })));
                })()
                : admitDeploymentStoredContentsInTx(tx, actorAccountId, loaded.admission.owner, storedContentInputs),
        input.includeRetainedTargetLinkCleanup && !loaded.linkGrantOnly
            ? readCompleteTeardownTargetLinkIdsInTx(tx, loaded.row.id,
                targetRows.filter(link => link.deletedAt || link.detachedAt || loaded.row.deletedAt), loaded.row.runtimeTargetLinkId, targetLinks)
            : Promise.resolve([]),
        includeReadinessProjection
            ? readDeploymentEnvironmentMachinesInTx(tx, {
                runtimeLink,
                buildMachineId: loaded.row.buildMachineId,
                controllerMachineId: loaded.row.controllerMachineId,
            })
            : Promise.resolve(null),
    ]);
    const contentFailure = failures.find(failure => failure !== null);
    if (contentFailure) return contentFailure;
    const current = new Map(resources.flatMap(resource => 'ref' in resource && resource.capabilities.use && resource.revision !== null
        ? [[resource.ref, resource.revision] as const] : []));
    const savedSecretRevisions = loaded.linkGrantOnly ? undefined : captures?.flatMap(capture => {
        const revision = current.get(formatSharedSavedSecretRefV1(capture.resourceId));
        return revision === undefined ? [] : [{ resourceId: capture.resourceId, revision }];
    });
    let controller: Extract<DeploymentEnvironmentGetResultV1, { ok: true }>['controller'];
    let secretScope: Extract<DeploymentEnvironmentGetResultV1, { ok: true }>['secretScope'];
    let runtimeReinstall: Extract<DeploymentEnvironmentGetResultV1, { ok: true }>['runtimeReinstall'];
    if (includeReadinessProjection && environmentMachines) {
        const { currentMachines, controllerMachine } = environmentMachines;
        if (loaded.row.controllerMachineId) controller = projectDeploymentControllerAvailabilityV1(loaded.row.controllerMachineId, controllerMachine
            ? { ...serializeMachinePresence(controllerMachine), revokedAt: controllerMachine.revokedAt?.getTime() ?? null }
            : null);
        const reinstalled = includeRuntimeReinstall ? projectDeploymentRuntimeReinstallMembers(runtimeLink, currentMachines) : [];
        // Deploy admission consumes this scope; operational purposes keep their own exact owners.
        const [secretScopeFacts, reinstallAdmitted] = await Promise.all([
            (async () => {
                const required = await readDeploymentEnvironmentRequiredSecretUsesInTx(tx, loaded.row, DEPLOYMENT_SECRET_SCOPE_PURPOSES_V1,
                    targetRows, currentMachines);
                const coverage = await readEnvironmentSecretGrantCoverageInTx(tx, {
                    environmentId: loaded.row.id, requiredSecretUses: required.requiredSecretUses,
                });
                // Seals of earlier revisions stay for what serves now; a new deploy needs the stored one.
                const stored = new Map<string, number>();
                for (const ids of portableQueryChunks({ values: [...new Set(required.requiredSecretUses.map(use => use.resourceId))], bindingsPerValue: 1 })) {
                    for (const row of await tx.savedSecretResource.findMany({ where: { id: { in: [...ids] } }, select: { id: true, revision: true } })) {
                        stored.set(row.id, row.revision);
                    }
                }
                const revisionsCurrent = required.requiredSecretUses.every(use => stored.get(use.resourceId) === use.resourceRevision);
                return { required, coverage, revisionsCurrent };
            })(),
            includeRuntimeReinstall && reinstalled.length > 0 && !loaded.row.deletedAt && loaded.admission.canManage
                ? admitDeploymentDefinitionMachinesInTx(tx, actorAccountId, loaded.admission.owner,
                    reinstalled.map(member => ({ machineId: member.machineId, installationId: member.currentInstallationId })))
                    .then(failure => failure === null)
                : Promise.resolve(false),
        ]);
        const { required, coverage, revisionsCurrent } = secretScopeFacts;
        const unavailableResource = captures?.some(capture => !current.has(formatSharedSavedSecretRefV1(capture.resourceId)));
        const changedResource = captures?.some(capture => current.get(formatSharedSavedSecretRefV1(capture.resourceId)) !== capture.revision);
        secretScope = {
            ...coverage,
            // A saved binding gives the workload access through the exact installation seal.
            // The requester's catalog access only explains how to repair missing coverage.
            ...(required.status === 'incomplete' ? { status: 'unavailable', reason: 'secret_scope_requirements_unavailable' }
                : coverage.missingGrantCount === 0 && revisionsCurrent ? { status: 'ready', reason: 'secret_scope_current' }
                    : unavailableResource ? { status: 'unavailable', reason: 'secret_scope_resource_unavailable' }
                        : changedResource ? { status: 'actionNeeded', reason: 'secret_scope_resource_revision_changed' }
                            : { status: 'actionNeeded', reason: 'secret_scope_grants_required' }),
        } satisfies NonNullable<Extract<DeploymentEnvironmentGetResultV1, { ok: true }>['secretScope']>;
        if (includeRuntimeReinstall && reinstalled.length) {
            // The reinstall fact comes from the owner the Deploy root refusal uses; its availability is the
            // Link writer's own admission (Source manage plus Machine Manage at the current installation).
            runtimeReinstall = {
                reason: DEPLOYMENT_MACHINE_INSTALLATION_REPLACED_REASON_V1, machines: reinstalled,
                available: reinstallAdmitted,
                actionIds: [...DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1],
                // Re-saving re-seals a Saved Secret at its captured revision only while the requester can still use it.
                savedSecrets: { reseal: captures?.flatMap(capture => current.get(formatSharedSavedSecretRefV1(capture.resourceId)) === capture.revision
                    ? [capture.resourceId] : []) ?? [],
                    reenter: captures?.flatMap(capture => current.get(formatSharedSavedSecretRefV1(capture.resourceId)) === capture.revision
                        ? [] : [capture.resourceId]) ?? [] },
            } satisfies NonNullable<Extract<DeploymentEnvironmentGetResultV1, { ok: true }>['runtimeReinstall']>;
        }
    }
    // Redact Environment-wide and ungranted-Link metadata for standalone Link View grant Guests.
    const hidePreviewRelation = loaded.linkGrantOnly
        && Boolean(loaded.row.previewTargetLinkId)
        && !loaded.grantedLinkIds.has(loaded.row.previewTargetLinkId!);
    const visibleRow = loaded.linkGrantOnly
        ? {
            ...loaded.row,
            principals: [],
            telemetryMachineId: null,
            buildMachineId: null,
            edgeMachineId: null,
            runtimeTargetLinkId: loaded.row.runtimeTargetLinkId && loaded.grantedLinkIds.has(loaded.row.runtimeTargetLinkId)
                ? loaded.row.runtimeTargetLinkId
                : null,
            ...(hidePreviewRelation ? {
                purpose: 'standard' as const,
                previewTemplateEnvironmentId: null,
                previewRepositoryId: null,
                previewPullRequestId: null,
                previewTargetLinkId: null,
                previewCompanionOfEnvironmentId: null,
            } : {}),
        }
        : loaded.row;
    const visibleDatabasePolicy = loaded.linkGrantOnly && databasePolicy
        ? { ...databasePolicy, principals: [] }
        : databasePolicy;
    let artifacts: ReturnType<typeof projectArtifactHttpRead>[] | undefined;
    if (includeArtifacts) {
        const runtimeTargetHeader = targetLinks.find(link => link.id === loaded.row.runtimeTargetLinkId);
        const artifactIds = loaded.linkGrantOnly
            ? targetLinks.map(link => link.contentArtifactId)
            : [loaded.row.contentArtifactId,
                ...(runtimeTargetHeader?.source.kind === 'plugin' ? [runtimeTargetHeader.contentArtifactId] : [])];
        const selectedHeaders = new Map<string, ArtifactListItemForCaller>();
        for (const artifactId of artifactIds) {
            if (artifactId === null) continue;
            const header = admittedArtifactHeaders.get(artifactId);
            if (header) selectedHeaders.set(artifactId, header);
        }
        artifacts = (await readBodiesForAdmittedArtifactHeadersInTx(tx, selectedHeaders)).map(projectArtifactHttpRead);
    }
    const result = { ok: true as const,
        environment: projectDeploymentEnvironmentHeader(visibleRow, input.serverId, loaded.admission,
            acceptedEnvironment ? acceptedRead?.manageBindings : undefined, visibleDatabasePolicy,
            loaded.linkGrantOnly ? { contentRedacted: true } : undefined), targetLinks,
        ...(controller ? { controller } : {}),
        ...(secretScope ? { secretScope } : {}),
        ...(runtimeReinstall ? { runtimeReinstall } : {}),
        ...(savedSecretRevisions === undefined ? {} : { savedSecretRevisions }),
        ...(input.includeRetainedTargetLinkCleanup ? { retainedTargetLinkCleanupCompleteIds } : {}),
        ...(!loaded.linkGrantOnly && pending.pendingDeploy ? { pendingDeploy: pending.pendingDeploy } : {}),
        ...(!loaded.linkGrantOnly && 'pendingAdmission' in pending && pending.pendingAdmission ? { pendingAdmission: pending.pendingAdmission } : {})
    } satisfies DeploymentEnvironmentGetResultV1;
    return artifacts === undefined ? result : { ...result, artifacts };
}

export async function readDeploymentReceiptInTx(tx: Tx, actorAccountId: string,
    input: Omit<DeploymentReceiptGetInputV1, 'environmentId'> & Readonly<{ environmentId?: string }>,
    authentication: DeploymentAuthentication = {},
    acceptedRead?: AcceptedDeploymentRead,
) {
    const row = await tx.deployment.findUnique({ where: { id: input.deploymentId }, select: DEPLOYMENT_RECEIPT_HEADER_SELECT });
    if (!row || (input.environmentId !== undefined && input.environmentId !== row.environmentId)) return deploymentFailure('deployment_unavailable', { phase: 'deployment.receipt.read', causeKind: row ? 'access_denied' : 'not_found' });
    const admitted = acceptedEnvironmentRead(acceptedRead, row.environmentId, row.id);
    const loaded = await loadDeploymentEnvironmentForReadInTx(tx, actorAccountId, input.serverId, row.environmentId, authentication, {
        acceptedRead: admitted,
        linkGrant: { kind: 'link', targetLinkId: row.targetLinkId },
    });
    if (!loaded.ok) return loaded;
    if (!admitted && !loaded.admission.canDeployMember && !loaded.linkGrantOnly && !await hasReceiptLinkGrantInTx(tx, row.targetLinkId, actorAccountId, authentication)) {
        return deploymentFailure('deployment_unavailable', { phase: 'deployment.receipt.read', causeKind: 'access_denied' });
    }
    const contentFailure = !hasDeploymentReceiptContentV1(row) || admitted && acceptedRead?.contentCustody
        ? null : await admitDeploymentStoredContentInTx(tx, actorAccountId, loaded.admission.owner, row, DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1, 'read');
    if (contentFailure) return contentFailure;
    const deployment = projectDeploymentReceiptHeader(row);
    return { ok: true, deployment,
        // Same Source admission and lifecycle rule as requestCancelDeploymentInTx.
        // This is presentation, not a second authority or an admission proof.
        cancellable: canDeployDeploymentEnvironment(loaded.admission, loaded.row)
            && deployment.cancelRequestedAtMs === undefined && canTransitionDeploymentV1(deployment.state, 'outcome_unknown')
    } satisfies ReturnType<typeof DeploymentReceiptGetResultV1Schema.parse>;
}

/** Content-free activity for the exact authorized Account and optional admitted Source. */
async function readDeploymentActivityInTx(tx: Tx, actorAccountId: string, authentication: DeploymentAuthentication,
    admittedProjectSourceId?: string) {
    const activity = { running: false, failed: false, attentionCount: 0, environmentCount: 0 };
    const provider = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const identifiers = (sql: string) => prismaRuntime.raw(provider === 'mysql' ? sql.replaceAll('"', '`') : sql);
    const scope = admittedProjectSourceId === undefined
        ? await resolveProjectSourceQueryScopeInTx(tx, { actorAccountId, authentication, includeDeleted: true })
        : null;
    if (scope && !scope.ok) return activity;
    const sourceJoin = scope
        ? prismaRuntime.sql`${identifiers('JOIN "ProjectSource" s ON s."id" = e."projectSourceId"')} AND ${scope.where}`
        : prismaRuntime.empty;
    const sourceFilter = admittedProjectSourceId === undefined ? prismaRuntime.empty
        : prismaRuntime.sql`AND ${identifiers('e."projectSourceId"')} = ${admittedProjectSourceId}`;
    const rows = await tx.$queryRaw<Array<{ projectSourceId: string; state: string; environmentCount: bigint | number | string }>>(prismaRuntime.sql`
        ${identifiers(`SELECT e."projectSourceId" AS "projectSourceId", d."state" AS "state", COUNT(*) AS "environmentCount"
            FROM "DeploymentEnvironment" e`)}
        ${sourceJoin}
        ${identifiers(`JOIN "Deployment" d ON d."id" = (
            SELECT newest."id" FROM "Deployment" newest WHERE newest."environmentId" = e."id"
            AND newest."state" <>`)} ${DEPLOYMENT_SKIPPED_STATE_V1}
        ${identifiers(`
            ORDER BY newest."requestedAt" DESC, newest."id" DESC LIMIT 1
        ) WHERE e."deletedAt" IS NULL`)}
        ${sourceFilter}
        ${identifiers('GROUP BY e."projectSourceId", d."state"')}`);
    // The scope admits the IDs. The Source owner parses the stored records before we count them.
    const sources = scope ? await readProjectSourcesCustodyInTx(tx, rows.map(row => row.projectSourceId), { includeDeleted: true }) : null;
    for (const row of rows) {
        if (sources && !sources.has(row.projectSourceId)) continue;
        const fact = projectDeploymentReceiptActivityV1(DeploymentStateV1Schema.parse(row.state));
        activity.running ||= fact.running;
        activity.failed ||= fact.failed;
        if (fact.running || fact.failed) activity.attentionCount += Number(row.environmentCount);
        activity.environmentCount += Number(row.environmentCount);
    }
    return activity;
}

export async function readDeploymentArrivalInTx(tx: Tx, actorAccountId: string, authentication: DeploymentAuthentication) {
    const activity = await readDeploymentActivityInTx(tx, actorAccountId, authentication);
    return activity.environmentCount > 0;
}

/** Index-servable discovery of Environments with a Link grant for the caller's effective principals. */
async function readLinkGrantedEnvironmentIdsInTx(
    tx: Tx,
    actorAccountId: string,
    principals: readonly PrincipalRefV1[],
    excludedSourceIds: ReadonlySet<string>,
    projectSourceId?: string,
): Promise<Readonly<{ linkOnlyEnvIds: string[]; allLinkGrantEnvironmentIds: ReadonlySet<string> }>> {
    const artifactFilter = {
        deletedAt: null,
        kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1,
    } as const;
    const select = {
        artifact: {
            select: {
                deploymentTargetLinks: {
                    select: { environmentId: true, environment: { select: { projectSourceId: true } } },
                    ...(projectSourceId ? { where: { environment: { projectSourceId } } } : {}),
                },
            },
        },
    } as const;
    const envIds = new Set<string>();
    const allLinkGrantEnvironmentIds = new Set<string>();
    const teamIds = [...new Set(principals.flatMap(principal => principal.kind === 'team' ? [principal.teamId] : []))];
    const groupIds = [...new Set(principals.flatMap(principal => principal.kind === 'group' ? [principal.groupId] : []))];
    // Read each principal arm through its own ArtifactGrant index in parallel (never an OR of correlated arms).
    const armQueries: Array<Promise<Array<{ artifact: { deploymentTargetLinks: Array<{ environmentId: string; environment: { projectSourceId: string } }> } }>>> = [
        tx.artifactGrant.findMany({
            where: { principalKind: 'account', accountId: actorAccountId, artifact: artifactFilter },
            select,
        }),
        ...portableQueryChunks({ values: teamIds, bindingsPerValue: 1, fixedBindings: 6 }).map(chunk =>
            tx.artifactGrant.findMany({
                where: { principalKind: 'team', teamId: { in: [...chunk] }, artifact: artifactFilter },
                select,
            }),
        ),
        ...portableQueryChunks({ values: groupIds, bindingsPerValue: 1, fixedBindings: 6 }).map(chunk =>
            tx.artifactGrant.findMany({
                where: { principalKind: 'group', teamGroupId: { in: [...chunk] }, artifact: artifactFilter },
                select,
            }),
        ),
    ];
    for (const rows of await Promise.all(armQueries)) {
        for (const row of rows) {
            for (const link of row.artifact.deploymentTargetLinks) {
                allLinkGrantEnvironmentIds.add(link.environmentId);
                if (!excludedSourceIds.has(link.environment.projectSourceId)) {
                    envIds.add(link.environmentId);
                }
            }
        }
    }
    return { linkOnlyEnvIds: [...envIds], allLinkGrantEnvironmentIds };
}

/** Source and exact Machine selectors reach the relational owner before pagination, never private bodies. */
export async function listDeploymentEnvironmentsInTx(tx: Tx, actorAccountId: string, input: DeploymentEnvironmentListInputV1,
    authentication: DeploymentAuthentication = {}, includeArtifacts?: true,
) {
    if (await readCurrentServerIdentityId(process.env, tx) !== input.serverId) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.list.server', causeKind: 'server_mismatch' });
    let cursor: string | undefined;
    try { cursor = openDeploymentReadCursor(actorAccountId, input); }
    catch { return refuseDeploymentReadCursor(); }
    if (input.machineId) {
        const access = await resolveEffectiveMachineAccessForMachinesInTx(tx, { accountIds: [actorAccountId], machineIds: [input.machineId] });
        if (!access.get(input.machineId)?.get(actorAccountId)) return deploymentFailure('deployment_unavailable', { phase: 'deployment.environment.list.machine_access', causeKind: 'access_denied' });
    }
    const sources = new Map<string, DeploymentSourceAdmission | null>();
    let projectSourceFailure: Extract<Awaited<ReturnType<typeof resolveDeploymentEnvironmentAdmissionInTx>>, { ok: false }> | null = null;
    if (input.projectSourceId) {
        const source = await resolveDeploymentEnvironmentAdmissionInTx(tx, actorAccountId,
            { serverId: input.serverId, projectSourceId: input.projectSourceId }, authentication);
        if (!source.ok) {
            projectSourceFailure = source;
            sources.set(input.projectSourceId, null);
        } else {
            sources.set(input.projectSourceId, source.admission);
        }
    }
    if (input.projection === 'activity') {
        if (projectSourceFailure) return projectSourceFailure;
        return { ok: true as const, items: [], currentDeployments: [], runtimeTargetLinks: [],
            nextCursor: null, coverage: 'complete' as const,
            activity: await readDeploymentActivityInTx(tx, actorAccountId, authentication, input.projectSourceId) };
    }
    // Deployment content uses the incumbent Artifact-backed structural page budget.
    const limit = Math.min(input.limit ?? ARTIFACT_LIST_PAGE_MAX_ITEMS_V1, ARTIFACT_LIST_PAGE_MAX_ITEMS_V1);
    // Newly generated Environment ids lead the finite inventory; continuation visits older ids.
    const emptyInventoryResult = (nativePreviewAvailable = false) => ({
        ok: true as const,
        items: [],
        projectSources: [],
        currentDeployments: [],
        runtimeTargetLinks: [],
        coverage: 'complete' as const,
        ...(nativePreviewAvailable ? { nativePreviewAvailable: true as const } : {}),
        ...(input.includeTotal ? { totalCount: 0 } : {}),
        ...(input.environmentIds === undefined ? { servingDeployments: [], liveAddressDomains: [] } : {}),
        ...(input.dataTargetLinks ? { dataTargetLinks: [] } : {}),
        ...(includeArtifacts ? { artifacts: [] } : {}),
        nextCursor: null,
    });
    const computeNativePreviewAvailable = async (candidateSourceIds: readonly string[]): Promise<boolean> => {
        if (input.includeNativePreviewAvailability !== true || input.projection === 'findPreview'
            || !selectedRepository || input.previewPullRequestIds === undefined || candidateSourceIds.length === 0) return false;
        const scopedSourceIds = input.projectSourceId ? candidateSourceIds.filter(id => id === input.projectSourceId) : candidateSourceIds;
        if (scopedSourceIds.length === 0) return false;
        const unchecked = scopedSourceIds.filter(id => !sources.has(id));
        if (unchecked.length > 0) {
            for (const [id, source] of await resolveProjectSourcesAccessInTx(tx, actorAccountId, unchecked, authentication, { includeDeleted: true })) {
                sources.set(id, source.ok ? projectDeploymentSourceAdmission(source) : null);
            }
        }
        const matchingSourceIds = scopedSourceIds.filter(id => {
            const admission = sources.get(id);
            const selector = admission?.source.repository;
            const repository = selector && normalizeScmHostingRepositoryIdentity({
                kind: selector.provider.kind, deployment: selector.provider.baseUrl, repository: selector.repository.nameWithOwner,
            });
            return Boolean(repository && sameScmHostingRepositoryIdentity(repository, selectedRepository));
        });
        if (matchingSourceIds.length === 0) return false;
        const standardEnvs = await tx.deploymentEnvironment.findMany({
            where: {
                projectSourceId: { in: matchingSourceIds },
                purpose: 'standard',
                deletedAt: null,
                runtimeTargetLink: { is: { sourceKind: 'plugin', deletedAt: null, detachedAt: null } },
            },
            select: {
                id: true,
                contentArtifactId: true,
                runtimeTargetLink: { select: { id: true, pluginId: true, targetKind: true, contentArtifactId: true } },
            },
        });
        if (standardEnvs.length === 0) return false;
        const capable: { environmentArtifactId: string; targetArtifactId: string }[] = [];
        for (const env of standardEnvs) {
            const link = env.runtimeTargetLink;
            if (!hasDeploymentArtifactContentV1(env) || !link || !hasDeploymentArtifactContentV1(link)) continue;
            const key = readPlatformDeploymentTargetKey(link.pluginId, link.targetKind);
            if (key && await platformTargetSupportsRole(key, 'findPreview')) capable.push({
                environmentArtifactId: env.contentArtifactId, targetArtifactId: link.contentArtifactId,
            });
        }
        if (capable.length === 0) return false;
        const artifactIds = [...new Set(capable.flatMap(env => [env.environmentArtifactId, env.targetArtifactId]))];
        const reads = new Map((await readArtifactHeadersForCallerInTx(tx, { actorAccountId, artifactIds }))
            .map(item => [item.artifactId, item.read]));
        return capable.some(env => reads.get(env.environmentArtifactId)?.ok && reads.get(env.targetArtifactId)?.ok);
    };
    const hydratedSelect = {
        ...DEPLOYMENT_ENVIRONMENT_HEADER_SELECT,
        principals: deploymentEnvironmentPrincipalSelect,
        previewCompanionOfEnvironment: { select: { previewTemplateEnvironmentId: true } },
        // Exact visible groups consume Environment headers, not latest-attempt
        // history. Ordinary inventory retains its incumbent receipt projection.
        deployments: input.environmentIds === undefined
            ? { where: { state: { not: DEPLOYMENT_SKIPPED_STATE_V1 } },
                orderBy: [{ requestedAt: 'desc' as const }, { id: 'desc' as const }], take: 1,
                select: DEPLOYMENT_RECEIPT_HEADER_SELECT } : false,
        domains: input.environmentIds === undefined ? { where: { deletedAt: null }, orderBy: { id: 'asc' as const } } : false,
        runtimeTargetLink: { include: { machines: { orderBy: { position: 'asc' as const } },
            activeDeployment: input.environmentIds === undefined ? { select: DEPLOYMENT_RECEIPT_HEADER_SELECT } : false } },
    } satisfies Prisma.DeploymentEnvironmentSelect;
    const readRows = (where: Prisma.DeploymentEnvironmentWhereInput) => tx.deploymentEnvironment.findMany({
        where, orderBy: { id: 'desc' }, take: limit + 1, select: hydratedSelect,
    });
    // Source metadata access does not imply an openable private Environment.
    // Admit headers in batches through the Artifact owner (including Source
    // custody and recipient envelopes), then fill the existing page window.
    const selectedRepository = input.previewRepository ? normalizeScmHostingRepositoryIdentity(input.previewRepository) : null;
    const hasPreviewFilter = input.previewTemplateEnvironmentId !== undefined
        || input.previewRepositoryId !== undefined
        || input.previewPullRequestIds !== undefined
        || input.previewCompanionOfEnvironmentId !== undefined;
    const linkGrantAdmissions = new Map<string, DeploymentSourceAdmission>();
    const grantedLinkIdsByEnvironment = new Map<string, ReadonlySet<string>>();
    const admittedEnvironmentArtifacts = new Map<string, ArtifactListItemForCaller>();
    const admissionForRow = (row: Readonly<{ id: string; projectSourceId: string }>) =>
        sources.get(row.projectSourceId) ?? linkGrantAdmissions.get(row.id) ?? null;
    const admitRows = async <T extends Readonly<{ id: string; projectSourceId: string; contentArtifactId: string | null; previewTargetLinkId?: string | null }>>(candidates: readonly T[], admittedArtifactIds?: ReadonlySet<string>) => {
        const sourceIds = [...new Set(candidates.map(row => row.projectSourceId))].filter(id => !sources.has(id));
        if (sourceIds.length) {
            for (const [id, source] of await resolveProjectSourcesAccessInTx(tx, actorAccountId, sourceIds, authentication, { includeDeleted: true })) {
                sources.set(id, source.ok ? projectDeploymentSourceAdmission(source) : null);
            }
        }
        const unsourced = candidates.filter(row => !sources.get(row.projectSourceId) && !linkGrantAdmissions.has(row.id));
        if (unsourced.length) {
            const envGrantees = await readEnvironmentReceiptLinkGranteesInTx(tx, unsourced.map(row => row.id), actorAccountId, authentication);
            const matched = unsourced.flatMap(row => {
                const links = envGrantees.get(row.id);
                const grantedIds = links ? [...links].flatMap(([linkId, accounts]) => accounts.has(actorAccountId) ? [linkId] : []) : [];
                return grantedIds.length > 0 ? [{ row, grantedIds: new Set(grantedIds) }] : [];
            });
            if (matched.length) {
                const custodies = await readProjectSourcesCustodyInTx(tx, [...new Set(matched.map(({ row }) => row.projectSourceId))], { includeDeleted: true });
                for (const { row, grantedIds } of matched) {
                    const custody = custodies.get(row.projectSourceId);
                    if (!custody) continue;
                    linkGrantAdmissions.set(row.id, { ...custody, canManage: false, canDeployMember: false, effectivePrincipals: [] });
                    grantedLinkIdsByEnvironment.set(row.id, grantedIds);
                }
            }
        }
        const admitted = candidates.filter(row => {
            if (admissionForRow(row) === null) return false;
            // A Link-only Guest whose previewTargetLinkId is redacted cannot probe preview membership via filters.
            const grantedLinkIds = grantedLinkIdsByEnvironment.get(row.id);
            if (hasPreviewFilter && grantedLinkIds && (!row.previewTargetLinkId || !grantedLinkIds.has(row.previewTargetLinkId))) {
                return false;
            }
            return true;
        });
        const sourceArtifactIds: string[] = [];
        const linkOnlyGrantedIds = new Set<string>();
        for (const row of admitted) {
            if (hasDeploymentArtifactContentV1(row) && admittedArtifactIds?.has(row.contentArtifactId)) continue;
            const grantedLinkIds = grantedLinkIdsByEnvironment.get(row.id);
            if (grantedLinkIds) {
                for (const linkId of grantedLinkIds) linkOnlyGrantedIds.add(linkId);
            } else if (hasDeploymentArtifactContentV1(row)) {
                sourceArtifactIds.push(row.contentArtifactId);
            }
        }
        const linkArtifactIdsByEnvironment = new Map<string, string[]>();
        const linkArtifactIds: string[] = [];
        if (linkOnlyGrantedIds.size > 0) {
            for (const ids of portableQueryChunks({ values: [...linkOnlyGrantedIds], bindingsPerValue: 1 })) {
                const links = await tx.deploymentTargetLink.findMany({
                    where: { id: { in: [...ids] } },
                    select: { id: true, environmentId: true, contentArtifactId: true },
                });
                for (const link of links) {
                    const granted = grantedLinkIdsByEnvironment.get(link.environmentId);
                    if (!granted?.has(link.id) || !hasDeploymentArtifactContentV1(link)) continue;
                    const list = linkArtifactIdsByEnvironment.get(link.environmentId);
                    if (list) list.push(link.contentArtifactId);
                    else linkArtifactIdsByEnvironment.set(link.environmentId, [link.contentArtifactId]);
                    linkArtifactIds.push(link.contentArtifactId);
                }
            }
        }
        const artifactIdsToCheck = [...new Set([...sourceArtifactIds, ...linkArtifactIds])];
        const headers = artifactIdsToCheck.length > 0
            ? new Map((await readArtifactHeadersForCallerInTx(tx, {
                actorAccountId, artifactIds: artifactIdsToCheck,
            })).map(item => [item.artifactId, item.read]))
            : undefined;
        return admitted.filter(row => {
            if (!hasDeploymentArtifactContentV1(row) || !admittedArtifactIds?.has(row.contentArtifactId)) {
                if (grantedLinkIdsByEnvironment.has(row.id)) {
                    const linkArtifacts = linkArtifactIdsByEnvironment.get(row.id) ?? [];
                    if (!linkArtifacts.some(artifactId => headers?.get(artifactId)?.ok)) return false;
                } else if (hasDeploymentArtifactContentV1(row)) {
                    const read = headers?.get(row.contentArtifactId);
                    if (!read?.ok) return false;
                    if (includeArtifacts && admittedArtifactIds === undefined) admittedEnvironmentArtifacts.set(row.contentArtifactId, read.artifact);
                }
            }
            if (!input.previewRepository) return true;
            if (grantedLinkIdsByEnvironment.has(row.id)) return false;
            const selector = admissionForRow(row)!.source.repository;
            const repository = selector && normalizeScmHostingRepositoryIdentity({ kind: selector.provider.kind,
                deployment: selector.provider.baseUrl, repository: selector.repository.nameWithOwner });
            return Boolean(repository && selectedRepository && sameScmHostingRepositoryIdentity(repository, selectedRepository));
        });
    };
    const readReadableRows = async (where: Prisma.DeploymentEnvironmentWhereInput) => {
        const readable: Awaited<ReturnType<typeof readRows>> = [];
        admittedEnvironmentArtifacts.clear();
        let scannedThrough: string | undefined;
        while (readable.length <= limit) {
            const candidates = await readRows(scannedThrough ? { AND: [where, { id: { lt: scannedThrough } }] } : where);
            scannedThrough = candidates.length > limit ? candidates.at(-1)!.id : undefined;
            if (candidates.length) readable.push(...await admitRows(candidates));
            if (!scannedThrough) break;
        }
        return { rows: readable.slice(0, limit + 1), admittedCount: readable.length, scannedThrough };
    };
    // Carry only the existing page window into the next query. The database
    // merges it with that selection chunk in its native collation, preserving
    // the ordinary list/cursor contract without a JavaScript ordering copy.
    const baseFixedBindings = limit + 1 // Retained page candidates.
        + 1 // Continuation through unreadable candidate windows.
        + 2 // List take/offset.
        + (input.environmentIds === undefined ? 1 : 0) // Latest receipt take.
        + (input.projectSourceId ? 1 : 0)
        + (input.previewRepositoryId === undefined ? 0 : 1)
        + (input.previewPullRequestIds === undefined && input.previewTemplateEnvironmentId === undefined ? 0 : 1) // Preview purpose.
        + (input.previewTemplateEnvironmentId === undefined ? 0 : 1)
        + (input.previewCompanionOfEnvironmentId === undefined ? 0 : 1)
        + (cursor ? 1 : 0)
        + (input.machineId ? 7 + deploymentInProgressStates().length : 0);
    // Push actor visibility into SQL before take: limit + 1 so multi-tenant inventories never scan foreign rows.
    // admitRows() remains the final authoritative authorization check on the returned window.
    let visibilityScopes: Array<{ where?: Prisma.DeploymentEnvironmentWhereInput; bindings: number }> = [{ bindings: 0 }];
    let readableSourceIds: string[] = input.projectSourceId && projectSourceFailure === null ? [input.projectSourceId] : [];
    let linkOnlyEnvIds: string[] = [];
    let knownLinkGrantEnvironmentIds: ReadonlySet<string> | undefined;
    if (!input.projectSourceId || projectSourceFailure !== null) {
        const sourceScope = await resolveProjectSourceQueryScopeInTx(tx, { actorAccountId, authentication, includeDeleted: true });
        if (!sourceScope.ok) {
            return projectSourceFailure ?? emptyInventoryResult();
        }
        readableSourceIds = [];
        if (!input.projectSourceId) {
            const provider = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
            const sourceTable = prismaRuntime.raw(provider === 'mysql' ? '`ProjectSource`' : '"ProjectSource"');
            const sourceIdColumn = prismaRuntime.raw(provider === 'mysql' ? 's.`id`' : 's."id"');
            readableSourceIds = (await tx.$queryRaw<Array<{ id: string }>>(prismaRuntime.sql`
                SELECT ${sourceIdColumn} AS id FROM ${sourceTable} s WHERE ${sourceScope.where}
            `)).map(row => row.id);
        }
        const readableSourceIdSet = new Set(readableSourceIds);
        const linkGrants = await readLinkGrantedEnvironmentIdsInTx(
            tx, actorAccountId, sourceScope.principals, readableSourceIdSet, input.projectSourceId,
        );
        linkOnlyEnvIds = linkGrants.linkOnlyEnvIds;
        knownLinkGrantEnvironmentIds = linkGrants.allLinkGrantEnvironmentIds;
        if (readableSourceIds.length === 0 && linkOnlyEnvIds.length === 0) {
            return projectSourceFailure ?? emptyInventoryResult();
        }
        const reserveForIds = input.environmentIds !== undefined || input.previewPullRequestIds !== undefined ? 128 : 0;
        const scopeFixedBindings = baseFixedBindings + reserveForIds;
        if (readableSourceIds.length > 0 && linkOnlyEnvIds.length > 0) {
            const combined = portableQueryChunks({
                values: [...readableSourceIds, ...linkOnlyEnvIds],
                bindingsPerValue: 1,
                fixedBindings: scopeFixedBindings,
            });
            if (combined.length === 1) {
                visibilityScopes = [{
                    where: { OR: [{ projectSourceId: { in: readableSourceIds } }, { id: { in: linkOnlyEnvIds } }] },
                    bindings: readableSourceIds.length + linkOnlyEnvIds.length,
                }];
            } else {
                visibilityScopes = [
                    ...portableQueryChunks({ values: readableSourceIds, bindingsPerValue: 1, fixedBindings: scopeFixedBindings })
                        .map(ids => ({ where: { projectSourceId: { in: [...ids] } } as Prisma.DeploymentEnvironmentWhereInput, bindings: ids.length })),
                    ...portableQueryChunks({ values: linkOnlyEnvIds, bindingsPerValue: 1, fixedBindings: scopeFixedBindings })
                        .map(ids => ({ where: { id: { in: [...ids] } } as Prisma.DeploymentEnvironmentWhereInput, bindings: ids.length })),
                ];
            }
        } else if (readableSourceIds.length > 0) {
            visibilityScopes = portableQueryChunks({ values: readableSourceIds, bindingsPerValue: 1, fixedBindings: scopeFixedBindings })
                .map(ids => ({ where: { projectSourceId: { in: [...ids] } } as Prisma.DeploymentEnvironmentWhereInput, bindings: ids.length }));
        } else {
            visibilityScopes = portableQueryChunks({ values: linkOnlyEnvIds, bindingsPerValue: 1, fixedBindings: scopeFixedBindings })
                .map(ids => ({ where: { id: { in: [...ids] } } as Prisma.DeploymentEnvironmentWhereInput, bindings: ids.length }));
        }
    }
    const maxVisibilityBindings = visibilityScopes.reduce((max, scope) => Math.max(max, scope.bindings), 0);
    const fixedBindings = baseFixedBindings + maxVisibilityBindings;
    const bindingsPerValue = input.environmentIds !== undefined && input.previewPullRequestIds !== undefined ? 2 : 1;
    const environmentChunks = input.environmentIds === undefined ? [undefined]
        : portableQueryChunks({ values: [...new Set(input.environmentIds)], bindingsPerValue, fixedBindings });
    const previewChunks = input.previewPullRequestIds === undefined ? [undefined]
        : portableQueryChunks({ values: [...new Set(input.previewPullRequestIds)], bindingsPerValue, fixedBindings });
    const canReuseTotalPrefix = !cursor && environmentChunks.length === 1 && previewChunks.length === 1 && visibilityScopes.length === 1;
    let hydratedRows: Awaited<ReturnType<typeof readRows>> = [];
    let totalCount = 0;
    let canUseSqlCountForTotal: boolean | undefined;
    const checkSqlCountEligible = async (): Promise<boolean> => {
        if (canUseSqlCountForTotal !== undefined) return canUseSqlCountForTotal;
        if (input.previewRepository !== undefined || linkOnlyEnvIds.length > 0 || readableSourceIds.length === 0) {
            canUseSqlCountForTotal = false;
            return false;
        }
        const uncheckedSourceIds = readableSourceIds.filter(id => !sources.has(id));
        if (uncheckedSourceIds.length > 0) {
            for (const [id, source] of await resolveProjectSourcesAccessInTx(tx, actorAccountId, uncheckedSourceIds, authentication, { includeDeleted: true })) {
                sources.set(id, source.ok ? projectDeploymentSourceAdmission(source) : null);
            }
        }
        canUseSqlCountForTotal = readableSourceIds.every(id => {
            const admission = sources.get(id);
            return admission !== null && admission !== undefined
                && admission.owner.kind === 'account'
                && admission.owner.accountId === actorAccountId;
        });
        return canUseSqlCountForTotal;
    };
    for (const visibilityScope of visibilityScopes) {
        for (const environmentIds of environmentChunks) {
            for (const previewPullRequestIds of previewChunks) {
                const selectionWhere = (after: string | undefined): Prisma.DeploymentEnvironmentWhereInput => ({
                    ...(input.includeDeleted ? {} : { deletedAt: null }),
                    ...(input.projectSourceId ? { projectSourceId: input.projectSourceId } : {}),
                    ...(input.previewCompanionOfEnvironmentId === undefined ? {} : {
                        previewCompanionOfEnvironmentId: input.previewCompanionOfEnvironmentId }),
                    ...(input.projection === 'findPreview' && input.machineId !== undefined
                        ? { purpose: 'standard', ...(input.findPreview?.environmentId ? { id: input.findPreview.environmentId } : {}) }
                        : input.previewPullRequestIds === undefined ? {} : { purpose: 'preview',
                            previewPullRequestId: { in: previewPullRequestIds ? [...previewPullRequestIds] : undefined } }),
                    ...(input.previewRepositoryId === undefined ? {} : { previewRepositoryId: input.previewRepositoryId }),
                    ...(input.previewTemplateEnvironmentId === undefined ? {} : { purpose: 'preview',
                        previewTemplateEnvironmentId: input.previewTemplateEnvironmentId }),
                    ...(after || environmentIds !== undefined ? { id: {
                        ...(environmentIds === undefined ? {} : { in: [...environmentIds] }),
                        ...(after ? { lt: after } : {}),
                    } } : {}),
                    ...(input.machineId ? deploymentMachineReferenceWhere(input.machineId) : {}),
                    ...(visibilityScope.where ? { AND: [visibilityScope.where] } : {}),
                });
                const where = selectionWhere(cursor);
                const page = await readReadableRows(hydratedRows.length ? { OR: [where, { id: { in: hydratedRows.map(row => row.id) } }] } : where);
                hydratedRows = page.rows;
                if (input.includeTotal) {
                    // A cursorless, exhausted single selection has already admitted
                    // the whole inventory; selected rows are validated during page projection below.
                    if (canReuseTotalPrefix && !page.scannedThrough) {
                        totalCount += page.admittedCount;
                        continue;
                    }
                    // Dialect-neutral SQL COUNT(*) when all rows belong to the actor's own admitted personal Sources.
                    if (await checkSqlCountEligible()) {
                        totalCount += await tx.deploymentEnvironment.count({
                            where: {
                                AND: [
                                    selectionWhere(undefined),
                                    { OR: [{ contentArtifactId: null }, { contentArtifact: { accountId: actorAccountId, ...artifactVisibleWhere } }] },
                                ],
                            },
                        });
                        continue;
                    }
                    // Lightweight admission-only count for Team / Link-grant / previewRepository scopes:
                    // no joins, no receipts/Domains/members, and zero Zod header parses.
                    const admittedPageArtifactIds = new Set(hydratedRows.filter(hasDeploymentArtifactContentV1).map(row => row.contentArtifactId));
                    // Reuse the prefix admitted in this snapshot. The last raw candidate
                    // can differ from the last visible row or the response cursor.
                    if (canReuseTotalPrefix) totalCount += page.admittedCount;
                    let after = canReuseTotalPrefix ? page.scannedThrough : undefined;
                    while (true) {
                        const candidates = await tx.deploymentEnvironment.findMany({
                            where: selectionWhere(after),
                            orderBy: { id: 'desc' },
                            take: ARTIFACT_LIST_PAGE_MAX_ITEMS_V1,
                            select: {
                                id: true,
                                projectSourceId: true,
                                contentArtifactId: true,
                                previewTargetLinkId: true,
                            },
                        });
                        totalCount += (await admitRows(candidates, admittedPageArtifactIds)).length;
                        if (candidates.length < ARTIFACT_LIST_PAGE_MAX_ITEMS_V1) break;
                        after = candidates.at(-1)!.id;
                    }
                }
            }
        }
    }
    if (projectSourceFailure && hydratedRows.length === 0) return projectSourceFailure;
    const hasNext = hydratedRows.length > limit;
    const selected = hydratedRows.slice(0, limit);
    const items: ReturnType<typeof projectDeploymentEnvironmentHeader>[] = [];
    const projectSources = new Map<string, Pick<DeploymentSourceAdmission['source'], 'id' | 'name'>>();
    const currentDeployments: ReturnType<typeof projectDeploymentReceiptHeader>[] = [];
    const servingDeployments: ReturnType<typeof projectDeploymentReceiptHeader>[] = [];
    const liveAddressDomains: ReturnType<typeof projectDeploymentDomainHeader>[] = [];
    const runtimeTargetLinks: ReturnType<typeof projectDeploymentTargetHeader>[] = [];
    const receiptLinkIdsToCheck = selected.flatMap(row => {
        if (admissionForRow(row)!.canDeployMember || grantedLinkIdsByEnvironment.has(row.id)) return [];
        if (knownLinkGrantEnvironmentIds !== undefined && !knownLinkGrantEnvironmentIds.has(row.id)) return [];
        return [...row.deployments ?? [], ...(row.runtimeTargetLink?.activeDeployment ? [row.runtimeTargetLink.activeDeployment] : [])]
            .map(receipt => receipt.targetLinkId);
    });
    const receiptLinkGrantees = receiptLinkIdsToCheck.length > 0
        ? await readReceiptLinkGranteesInTx(tx, { linkIds: receiptLinkIdsToCheck }, actorAccountId, authentication)
        : new Map<string, ReadonlySet<string>>();
    let coverage: 'complete' | 'partial' = 'complete';
    for (const row of selected) {
        const source = admissionForRow(row)!;
        const grantedLinkIds = grantedLinkIdsByEnvironment.get(row.id);
        const mayReadReceipt = (targetLinkId: string) => source.canDeployMember
            || (grantedLinkIds?.has(targetLinkId) ?? receiptLinkGrantees.get(targetLinkId)?.has(actorAccountId));
        if (row.runtimeTargetLink && row.runtimeTargetLink.environmentId !== row.id) { coverage = 'partial'; continue; }
        const hidePreviewRelation = Boolean(grantedLinkIds && row.previewTargetLinkId && !grantedLinkIds.has(row.previewTargetLinkId));
        const visibleRow = grantedLinkIds
            ? {
                ...row,
                principals: [],
                telemetryMachineId: null,
                buildMachineId: null,
                edgeMachineId: null,
                runtimeTargetLinkId: row.runtimeTargetLinkId && grantedLinkIds.has(row.runtimeTargetLinkId)
                    ? row.runtimeTargetLinkId
                    : null,
                ...(hidePreviewRelation ? {
                    purpose: 'standard' as const,
                    previewTemplateEnvironmentId: null,
                    previewRepositoryId: null,
                    previewPullRequestId: null,
                    previewTargetLinkId: null,
                    previewCompanionOfEnvironmentId: null,
                } : {}),
            }
            : row;
        const environment = projectDeploymentListRow(DeploymentEnvironmentHeaderV1Schema, () => projectDeploymentEnvironmentHeader(visibleRow, input.serverId, source,
            undefined, undefined, grantedLinkIds ? { contentRedacted: true } : undefined));
        if (!environment) { coverage = 'partial'; continue; }
        const telemetryCollectorGrant = !grantedLinkIds && row.telemetryMachineId ? source.source.telemetryCollectorGrant : undefined;
        items.push(telemetryCollectorGrant ? { ...environment, telemetryCollectorGrant } : environment);
        // Source admission already loaded this exact name. Preserve its existing
        // disclosed-metadata contract, not a copy in Environment metadata/storage.
        if (!grantedLinkIds) {
            projectSources.set(row.projectSourceId, projectDeploymentSourcePresentation(source.source));
        }
        for (const receipt of row.deployments ?? []) {
            if (!mayReadReceipt(receipt.targetLinkId)) continue;
            const projected = projectDeploymentListRow(DeploymentReceiptHeaderV1Schema, () => projectDeploymentReceiptHeader(receipt));
            if (projected) currentDeployments.push(projected);
            else coverage = 'partial';
        }
        for (const domain of row.domains ?? []) {
            if (grantedLinkIds && (!domain.targetLinkId || !grantedLinkIds.has(domain.targetLinkId))) continue;
            const projected = projectDeploymentListRow(DeploymentDomainHeaderV1Schema, () => projectDeploymentDomainHeader(domain));
            if (projected) liveAddressDomains.push(projected);
            else coverage = 'partial';
        }
        if (row.runtimeTargetLink && (!grantedLinkIds || grantedLinkIds.has(row.runtimeTargetLink.id))) {
            const link = row.runtimeTargetLink;
            const projected = projectDeploymentListRow(DeploymentTargetLinkHeaderV1Schema, () => projectDeploymentTargetHeader(link));
            if (projected) runtimeTargetLinks.push(projected);
            else coverage = 'partial';
            if (projected && link.activeDeployment && mayReadReceipt(link.activeDeployment.targetLinkId)) {
                const receipt = projectDeploymentListRow(DeploymentReceiptHeaderV1Schema, () => projectDeploymentReceiptHeader(link.activeDeployment!));
                if (receipt) servingDeployments.push(receipt);
                else coverage = 'partial';
            }
        }
    }
    // Move destination choice only: the projected page's live data custody, read once, then
    // admitted with the exact Environment reader's link-content admission in one batched pass across all page owners.
    // A link whose Artifact this requester may not read is omitted, never disclosed.
    const dataTargetLinks: ReturnType<typeof projectDeploymentTargetHeader>[] = [];
    const dataLinkEntries: {
        owner: DeploymentSourceAdmission['owner'];
        link: Prisma.DeploymentTargetLinkGetPayload<{ include: { machines: true } }>;
    }[] = [];
    if (input.dataTargetLinks && items.length) {
        const ownerByEnvironment = new Map(selected.map(row => [row.id, admissionForRow(row)!.owner]));
        for (const environmentIds of portableQueryChunks({ values: items.map(item => item.id), bindingsPerValue: 1, fixedBindings: 3 })) {
            const links = await tx.deploymentTargetLink.findMany({ where: { environmentId: { in: [...environmentIds] },
                role: 'data', deletedAt: null, detachedAt: null }, orderBy: { id: 'asc' },
                include: { machines: { orderBy: { position: 'asc' } } } });
            for (const link of links) {
                const grantedLinkIds = grantedLinkIdsByEnvironment.get(link.environmentId);
                if (grantedLinkIds && !grantedLinkIds.has(link.id)) continue;
                dataLinkEntries.push({ owner: ownerByEnvironment.get(link.environmentId)!, link });
            }
        }
    }
    if (dataLinkEntries.length > 0) {
        const artifactIds = [...new Set(dataLinkEntries.map(entry => entry.link).filter(hasDeploymentArtifactContentV1).map(link => link.contentArtifactId))];
        const reads = new Map((await readArtifactHeadersForCallerInTx(tx, { actorAccountId, artifactIds }))
            .map(item => [item.artifactId, item.read]));
        const failures = await admitDeploymentStoredContentReadsInTx(tx, reads, dataLinkEntries.map(({ owner, link }) => ({
            owner,
            reference: link,
            expectedStoredKind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1,
            access: 'read' as const,
        })));
        for (const [index, { link }] of dataLinkEntries.entries()) {
            if (failures[index] !== null) continue;
            const projected = projectDeploymentListRow(DeploymentTargetLinkHeaderV1Schema, () => projectDeploymentTargetHeader(link));
            if (projected) dataTargetLinks.push(projected);
            else coverage = 'partial';
        }
    }
    const last = selected.at(-1);
    const nextCursor = hasNext && last
        ? items.at(-1)?.id === last.id ? last.id : sealDeploymentReadCursor(actorAccountId, input, last.id)
        : null;
    let artifacts: ReturnType<typeof projectArtifactHttpRead>[] | undefined;
    if (includeArtifacts) {
        const selectedHeaders = new Map<string, ArtifactListItemForCaller>();
        for (const item of items) {
            if (item.contentRedacted || !hasDeploymentArtifactContentV1(item)) continue;
            const header = admittedEnvironmentArtifacts.get(item.contentArtifactId);
            if (header) selectedHeaders.set(item.contentArtifactId, header);
        }
        const addresses = new Set(servingDeployments.map(receipt => receipt.environmentId));
        const otherIds = [...new Set([
            ...[...currentDeployments, ...servingDeployments]
                .filter(hasDeploymentReceiptContentV1).map(receipt => receipt.contentArtifactId),
            ...liveAddressDomains.filter(hasDeploymentArtifactContentV1).filter(domain => addresses.has(domain.environmentId)).map(domain => domain.contentArtifactId),
        ])].filter(id => !selectedHeaders.has(id));
        const [environmentArtifacts, otherReads] = await Promise.all([
            readBodiesForAdmittedArtifactHeadersInTx(tx, selectedHeaders),
            otherIds.length ? readArtifactsForCallerInTx(tx, actorAccountId, otherIds) : undefined,
        ]);
        artifacts = environmentArtifacts.map(projectArtifactHttpRead);
        for (const read of otherReads?.values() ?? []) {
            if (read.ok) artifacts.push(projectArtifactHttpRead(read.artifact));
        }
    }
    const nativePreviewAvailable = await computeNativePreviewAvailable(readableSourceIds);
    return { ok: true as const, items, projectSources: [...projectSources.values()], currentDeployments, runtimeTargetLinks, coverage,
        ...(nativePreviewAvailable ? { nativePreviewAvailable: true as const } : {}),
        ...(artifacts === undefined ? {} : { artifacts }),
        ...(!input.includeTotal || coverage === 'partial' ? {} : { totalCount }),
        ...(input.environmentIds === undefined ? { servingDeployments, liveAddressDomains } : {}),
        ...(input.dataTargetLinks ? { dataTargetLinks } : {}),
        nextCursor };
}

/** One exact teardown retry or one newest-first history window, without private content. */
export async function listDeploymentReceiptsInTx(tx: Tx, actorAccountId: string,
    input: DeploymentReceiptListInputV1,
    authentication: DeploymentAuthentication = {},
    acceptedRead?: AcceptedDeploymentRead,
) {
    const { serverId, environmentId, teardownRequestKey, ...history } = input;
    const loaded = await loadDeploymentEnvironmentForReadInTx(tx, actorAccountId, serverId, environmentId, authentication, {
        acceptedRead: teardownRequestKey === undefined ? acceptedEnvironmentRead(acceptedRead, environmentId) : undefined,
        linkGrant: teardownRequestKey === undefined ? { kind: 'environment' } : undefined,
    });
    if (!loaded.ok) return loaded;
    if (teardownRequestKey !== undefined) {
        if (!canTeardownDeploymentEnvironment(loaded.admission, loaded.row)) return deploymentFailure('deployment_access_denied');
        if (Object.values(history).some(value => value !== undefined)) return deploymentFailure('deployment_invalid');
        const receipt = await readDeploymentReceiptByRequestKeyInTx(tx, environmentId, teardownRequestKey);
        if (receipt && receipt.operation !== 'teardown') return deploymentFailure('deployment_conflict');
        return { ok: true as const, items: receipt ? [projectDeploymentReceiptHeader(receipt)] : [], nextCursor: null };
    }
    const guestLinkIds = loaded.admission.canDeployMember || acceptedEnvironmentRead(acceptedRead, environmentId) ? undefined
        : loaded.linkGrantOnly ? [...loaded.grantedLinkIds]
        : [...(await readReceiptLinkGranteesInTx(tx, { environmentId }, actorAccountId, authentication))]
            .flatMap(([linkId, accounts]) => accounts.has(actorAccountId) ? [linkId] : []);
    const linkScope = guestLinkIds === undefined ? {} : { targetLinkId: { in: guestLinkIds } };
    const filters: Prisma.DeploymentWhereInput = { environmentId: input.environmentId,
        ...linkScope,
        ...(input.state ? { state: input.state } : {}),
        ...(input.attemptsOnly ? { NOT: { state: DEPLOYMENT_SKIPPED_STATE_V1 } } : {}),
        ...(input.actorAccountId ? { requestedByAccountId: input.actorAccountId } : {}),
        ...(input.requestedAtFromMs !== undefined || input.requestedAtToMs !== undefined ? { requestedAt: {
            ...(input.requestedAtFromMs === undefined ? {} : { gte: new Date(input.requestedAtFromMs) }),
            ...(input.requestedAtToMs === undefined ? {} : { lt: new Date(input.requestedAtToMs) }),
        } } : {}),
        ...(input.operation ? { operation: input.operation } : {}) };
    if (input.inProgressOnly) {
        // The Environment lock admits one in-progress receipt, so observing
        // that fact never needs to page settled history or fetch content.
        const busy = await tx.deployment.findFirst({ where: { ...filters,
            AND: { state: { in: deploymentInProgressStates() } } }, select: DEPLOYMENT_RECEIPT_HEADER_SELECT });
        return { ok: true as const, items: busy ? [projectDeploymentReceiptHeader(busy)] : [], nextCursor: null };
    }
    const orderBy = input.orderBy ?? 'requestedAt';
    const limit = Math.min(input.limit ?? ARTIFACT_LIST_PAGE_MAX_ITEMS_V1, ARTIFACT_LIST_PAGE_MAX_ITEMS_V1);
    const cursor = input.cursor ? await tx.deployment.findFirst({
        where: { id: input.cursor, environmentId, ...linkScope }, select: { id: true, requestedAt: true, settledAt: true },
    }) : null;
    if (input.cursor && (!cursor || (orderBy === 'settledAt' && cursor.settledAt === null))) return deploymentFailure('deployment_invalid');
    const rows = await tx.deployment.findMany({
        where: orderBy === 'settledAt'
            ? {
                ...filters,
                settledAt: { not: null },
                ...(cursor ? { OR: [{ settledAt: { lt: cursor.settledAt! } },
                    { settledAt: cursor.settledAt!, id: { lt: cursor.id } }] } : {}),
            }
            : {
                ...filters,
                ...(cursor ? { OR: [{ requestedAt: { lt: cursor.requestedAt } },
                    { requestedAt: cursor.requestedAt, id: { lt: cursor.id } }] } : {}),
            },
        orderBy: orderBy === 'settledAt' ? [{ settledAt: 'desc' }, { id: 'desc' }] : [{ requestedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: DEPLOYMENT_RECEIPT_HEADER_SELECT,
    });
    const hasNext = rows.length > limit;
    const selected = rows.slice(0, limit);
    const items = selected.flatMap(row => {
        const projected = projectDeploymentListRow(DeploymentReceiptHeaderV1Schema, () => projectDeploymentReceiptHeader(row));
        return projected ? [projected] : [];
    });
    // Only the admitted archive-retirement executor of this Environment receives live references.
    const liveReferencedDeploymentIds = acceptedRead?.liveReferences && acceptedRead.environmentId === environmentId
        ? [...await readLiveReferencedDeploymentIdsInTx(tx, environmentId, selected.map(row => row.id))] : undefined;
    return { ok: true as const, items, nextCursor: hasNext ? selected.at(-1)!.id : null,
        ...(liveReferencedDeploymentIds ? { liveReferencedDeploymentIds } : {}) };
}

type RawDeploymentReceiptRow = Omit<DeploymentReceiptHeaderRow, 'cancelRequestedAt' | 'requestedAt' | 'startedAt' | 'settledAt'> & Readonly<{
    cancelRequestedAt: Date | string | number | bigint | null;
    requestedAt: Date | string | number | bigint;
    startedAt: Date | string | number | bigint | null;
    settledAt: Date | string | number | bigint | null;
}>;

const toReceiptDate = (value: Date | string | number | bigint): Date =>
    value instanceof Date ? value : new Date(typeof value === 'bigint' ? Number(value) : value);

/** Batched newest-first receipt headers across authorized Environments in O(1) SQL queries. */
export async function readDeploymentReceiptsBatchInTx(
    tx: Tx,
    actorAccountId: string,
    input: DeploymentReceiptReadBatchInputV1,
    authentication: DeploymentAuthentication = {},
): Promise<DeploymentReceiptReadBatchResultV1> {
    const environmentIds = [...new Set(input.environmentIds)];
    if (!environmentIds.length) return { ok: true as const, results: [] };
    if (await readCurrentServerIdentityId(process.env, tx) !== input.serverId) {
        return deploymentFailure('deployment_unavailable', { phase: 'deployment.receipt.batch.server', causeKind: 'server_mismatch' });
    }
    const environments = new Map<string, Readonly<{ id: string; projectSourceId: string }>>();
    for (const ids of portableQueryChunks({ values: environmentIds, bindingsPerValue: 1, fixedBindings: 1 })) {
        const rows = await tx.deploymentEnvironment.findMany({
            where: { id: { in: [...ids] } },
            select: { id: true, projectSourceId: true },
        });
        for (const row of rows) environments.set(row.id, row);
    }
    if (!environments.size) return { ok: true as const, results: [] };

    const sources = await resolveProjectSourcesAccessInTx(
        tx,
        actorAccountId,
        [...new Set([...environments.values()].map(row => row.projectSourceId))],
        authentication,
        { includeDeleted: true },
    );

    const envIdsNeedingLinkGrants: string[] = [];
    for (const row of environments.values()) {
        const source = sources.get(row.projectSourceId);
        if (!source?.ok || !projectDeploymentSourceAdmission(source).canDeployMember) {
            envIdsNeedingLinkGrants.push(row.id);
        }
    }
    const envLinkGrantees = envIdsNeedingLinkGrants.length > 0
        ? await readEnvironmentReceiptLinkGranteesInTx(tx, envIdsNeedingLinkGrants, actorAccountId, authentication)
        : new Map<string, Map<string, ReadonlySet<string>>>();

    const unsourcedCandidateIds: string[] = [];
    const unsourcedSourceIds = new Set<string>();
    for (const environmentId of envIdsNeedingLinkGrants) {
        const row = environments.get(environmentId)!;
        if (sources.get(row.projectSourceId)?.ok) continue;
        const links = envLinkGrantees.get(environmentId);
        const hasGrant = links !== undefined && [...links.values()].some(accounts => accounts.has(actorAccountId));
        if (hasGrant) {
            unsourcedCandidateIds.push(environmentId);
            unsourcedSourceIds.add(row.projectSourceId);
        }
    }
    const unsourcedCustodies = unsourcedSourceIds.size > 0
        ? await readProjectSourcesCustodyInTx(tx, [...unsourcedSourceIds], { includeDeleted: true })
        : new Map<string, unknown>();

    // Missing, malformed, and unauthorized Environments disclose the same absence (omitted from results).
    const authorizedEnvironments: Array<Readonly<{ environmentId: string; allowedLinkIds: ReadonlySet<string> | undefined }>> = [];
    const unrestrictedEnvIds: string[] = [];
    const linkScopedEnvIds: string[] = [];
    const allowedLinkIdsByEnv = new Map<string, ReadonlySet<string>>();
    const allAllowedLinkIds = new Set<string>();

    for (const environmentId of environmentIds) {
        const row = environments.get(environmentId);
        if (!row) continue;
        const source = sources.get(row.projectSourceId);
        if (source?.ok) {
            const admission = projectDeploymentSourceAdmission(source);
            if (admission.canDeployMember) {
                authorizedEnvironments.push({ environmentId, allowedLinkIds: undefined });
                unrestrictedEnvIds.push(environmentId);
            } else {
                const links = envLinkGrantees.get(environmentId);
                const granted = new Set(links ? [...links].flatMap(([linkId, accounts]) => accounts.has(actorAccountId) ? [linkId] : []) : []);
                authorizedEnvironments.push({ environmentId, allowedLinkIds: granted });
                if (granted.size > 0) {
                    linkScopedEnvIds.push(environmentId);
                    allowedLinkIdsByEnv.set(environmentId, granted);
                    for (const linkId of granted) allAllowedLinkIds.add(linkId);
                }
            }
            continue;
        }
        if (!unsourcedCustodies.has(row.projectSourceId)) continue;
        const links = envLinkGrantees.get(environmentId);
        const granted = new Set(links ? [...links].flatMap(([linkId, accounts]) => accounts.has(actorAccountId) ? [linkId] : []) : []);
        if (granted.size === 0) continue;
        authorizedEnvironments.push({ environmentId, allowedLinkIds: granted });
        linkScopedEnvIds.push(environmentId);
        allowedLinkIdsByEnv.set(environmentId, granted);
        for (const linkId of granted) allAllowedLinkIds.add(linkId);
    }

    if (!authorizedEnvironments.length) return { ok: true as const, results: [] };

    const orderBy = input.orderBy ?? 'requestedAt';
    const limit = input.inProgressOnly
        ? 1
        : Math.min(input.limitPerEnvironment ?? ARTIFACT_LIST_PAGE_MAX_ITEMS_V1, ARTIFACT_LIST_PAGE_MAX_ITEMS_V1);
    const takePerEnv = input.inProgressOnly ? 1 : limit + 1;

    const { sql, raw, join, empty } = getActivePrismaRuntime();
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'sqlite'));
    const quote = dialect === 'mysql' ? '`' : '"';
    const col = (name: string) => raw(`${quote}${name}${quote}`);
    const tbl = col('Deployment');
    const inProgressStates = input.inProgressOnly ? deploymentInProgressStates() : [];
    const fromDate = input.requestedAtFromMs !== undefined ? new Date(input.requestedAtFromMs) : undefined;
    const toDate = input.requestedAtToMs !== undefined ? new Date(input.requestedAtToMs) : undefined;
    const fixedBindings = 1 // takePerEnv
        + (input.state !== undefined ? 1 : 0)
        + (input.attemptsOnly ? 1 : 0)
        + (input.actorAccountId !== undefined ? 1 : 0)
        + (fromDate !== undefined ? 1 : 0)
        + (toDate !== undefined ? 1 : 0)
        + (input.operation !== undefined ? 1 : 0)
        + inProgressStates.length;

    const orderClause = orderBy === 'settledAt'
        ? sql`${col('settledAt')} DESC, ${col('id')} DESC`
        : sql`${col('requestedAt')} DESC, ${col('id')} DESC`;
    const filterClauses = sql`
        ${input.state !== undefined ? sql`AND ${col('state')} = ${input.state}` : empty}
        ${input.attemptsOnly ? sql`AND ${col('state')} <> ${DEPLOYMENT_SKIPPED_STATE_V1}` : empty}
        ${input.actorAccountId !== undefined ? sql`AND ${col('requestedByAccountId')} = ${input.actorAccountId}` : empty}
        ${fromDate !== undefined ? sql`AND ${col('requestedAt')} >= ${fromDate}` : empty}
        ${toDate !== undefined ? sql`AND ${col('requestedAt')} < ${toDate}` : empty}
        ${input.operation !== undefined ? sql`AND ${col('operation')} = ${input.operation}` : empty}
        ${input.inProgressOnly ? sql`AND ${col('state')} IN (${join([...inProgressStates])})` : empty}
        ${orderBy === 'settledAt' && !input.inProgressOnly ? sql`AND ${col('settledAt')} IS NOT NULL` : empty}
    `;

    const rowsByEnvironment = new Map<string, DeploymentReceiptHeaderRow[]>();
    const appendRows = (rawRows: readonly RawDeploymentReceiptRow[], enforceLinkGrant: boolean) => {
        for (const rawRow of rawRows) {
            if (enforceLinkGrant && !allowedLinkIdsByEnv.get(rawRow.environmentId)?.has(rawRow.targetLinkId)) continue;
            const normalized: DeploymentReceiptHeaderRow = {
                ...rawRow,
                cancelRequestedAt: rawRow.cancelRequestedAt === null ? null : toReceiptDate(rawRow.cancelRequestedAt),
                requestedAt: toReceiptDate(rawRow.requestedAt),
                startedAt: rawRow.startedAt === null ? null : toReceiptDate(rawRow.startedAt),
                settledAt: rawRow.settledAt === null ? null : toReceiptDate(rawRow.settledAt),
            };
            const list = rowsByEnvironment.get(normalized.environmentId);
            if (list) list.push(normalized);
            else rowsByEnvironment.set(normalized.environmentId, [normalized]);
        }
    };

    const queryChunk = async (envIds: readonly string[], linkIds?: readonly string[]) => {
        const rows = await tx.$queryRaw<RawDeploymentReceiptRow[]>(sql`
            SELECT ranked.${col('id')}, ranked.${col('environmentId')}, ranked.${col('targetLinkId')},
                ranked.${col('revision')}, ranked.${col('operation')}, ranked.${col('state')},
                ranked.${col('requestKey')}, ranked.${col('requestedByAccountId')}, ranked.${col('actionOperationId')},
                ranked.${col('contentArtifactId')}, ranked.${col('contentHeaderVersion')}, ranked.${col('contentBodyVersion')},
                ranked.${col('originRunId')}, ranked.${col('approvalProfileId')},
                ranked.${col('acceptedControllerMachineId')}, ranked.${col('acceptedControllerInstallationId')},
                ranked.${col('acceptedBuildMachineId')}, ranked.${col('acceptedBuildInstallationId')},
                ranked.${col('predecessorDeploymentId')}, ranked.${col('restoreBackupId')},
                ranked.${col('rollbackOfDeploymentId')}, ranked.${col('promotedFromDeploymentId')},
                ranked.${col('cancelRequestedAt')}, ranked.${col('requestedAt')},
                ranked.${col('startedAt')}, ranked.${col('settledAt')}
            FROM (
                SELECT ${col('id')}, ${col('environmentId')}, ${col('targetLinkId')},
                    ${col('revision')}, ${col('operation')}, ${col('state')},
                    ${col('requestKey')}, ${col('requestedByAccountId')}, ${col('actionOperationId')},
                    ${col('contentArtifactId')}, ${col('contentHeaderVersion')}, ${col('contentBodyVersion')},
                    ${col('originRunId')}, ${col('approvalProfileId')},
                    ${col('acceptedControllerMachineId')}, ${col('acceptedControllerInstallationId')},
                    ${col('acceptedBuildMachineId')}, ${col('acceptedBuildInstallationId')},
                    ${col('predecessorDeploymentId')}, ${col('restoreBackupId')},
                    ${col('rollbackOfDeploymentId')}, ${col('promotedFromDeploymentId')},
                    ${col('cancelRequestedAt')}, ${col('requestedAt')},
                    ${col('startedAt')}, ${col('settledAt')},
                    ROW_NUMBER() OVER (PARTITION BY ${col('environmentId')} ORDER BY ${orderClause}) AS env_rank
                FROM ${tbl}
                WHERE ${col('environmentId')} IN (${join([...envIds])})
                    ${linkIds ? sql`AND ${col('targetLinkId')} IN (${join([...linkIds])})` : empty}
                    ${filterClauses}
            ) ranked
            WHERE ranked.env_rank <= ${takePerEnv}
            ORDER BY ranked.${col('environmentId')} ASC, ranked.env_rank ASC
        `);
        appendRows(rows, linkIds !== undefined);
    };

    for (const chunk of portableQueryChunks({ values: unrestrictedEnvIds, bindingsPerValue: 1, fixedBindings })) {
        await queryChunk(chunk);
    }
    if (linkScopedEnvIds.length > 0 && allAllowedLinkIds.size > 0) {
        const linkList = [...allAllowedLinkIds];
        for (const envChunk of portableQueryChunks({ values: linkScopedEnvIds, bindingsPerValue: 1, fixedBindings: fixedBindings + Math.min(linkList.length, 50) })) {
            const scopedLinks = [...new Set(envChunk.flatMap(envId => [...(allowedLinkIdsByEnv.get(envId) ?? [])]))];
            if (!scopedLinks.length) continue;
            for (const linkChunk of portableQueryChunks({ values: scopedLinks, bindingsPerValue: 1, fixedBindings: fixedBindings + envChunk.length })) {
                await queryChunk(envChunk, linkChunk);
            }
        }
    }

    const results = authorizedEnvironments.map(({ environmentId }) => {
        const rows = rowsByEnvironment.get(environmentId) ?? [];
        const hasNext = !input.inProgressOnly && rows.length > limit;
        const selected = rows.slice(0, limit);
        const items = selected.flatMap(row => {
            const projected = projectDeploymentListRow(DeploymentReceiptHeaderV1Schema, () => projectDeploymentReceiptHeader(row));
            return projected ? [projected] : [];
        });
        return {
            environmentId,
            items,
            nextCursor: hasNext ? selected.at(-1)!.id : null,
        };
    });

    return { ok: true as const, results };
}
