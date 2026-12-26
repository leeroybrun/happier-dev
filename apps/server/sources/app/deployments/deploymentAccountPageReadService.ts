import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { DeploymentDomainHeaderV1Schema, DeploymentEnvironmentHeaderV1Schema, DeploymentTargetLinkHeaderV1Schema } from '@happier-dev/protocol';
import type { Prisma } from '@prisma/client';
import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import type { DeploymentDomainPageInputV1, DeploymentDataPageInputV1, DeploymentDomainPageSuccessV1, DeploymentDataPageSuccessV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { prismaRuntime, getDbProviderFromEnv } from '@/storage/prisma';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import type { Tx } from '@/storage/inTx';
import { SERVER_IDENTITY_CACHE_KEY, projectCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { projectSourceAccessCaptureSql, resolveProjectSourceAccessFromCapture, type ProjectSourceAccessCapture } from '@/app/projects/sources/projectSourceReadCapture';
import { projectSourcePostgresVisibilitySql, resolveProjectSourceQueryScopeInTx } from '@/app/projects/sources/projectSourceQuery';
import { resolveProjectSourcesAccessInTx, type ProjectSourceAccessResult } from '@/app/projects/sources/projectSourceService';
import { readArtifactsForCallerInTx } from '@/app/artifacts/artifactAccessService';
import { projectArtifactHttpRead } from '@/app/artifacts/artifactHttpRead';
import { deploymentFailure, projectDeploymentSourceAdmission, type DeploymentAuthentication, type DeploymentFailure } from './deploymentAdmission';
import { DEPLOYMENT_ENVIRONMENT_HEADER_SELECT, projectDeploymentEnvironmentHeader, type DeploymentEnvironmentHeaderRow } from './deploymentEnvironmentService';
import { projectDeploymentDomainHeader } from './deploymentDomainService';
import { projectDeploymentTargetHeader } from './deploymentTargetLinkService';
import { projectDeploymentListRow, projectDeploymentSourcePresentation } from './deploymentListProjection';
import { admitDeploymentStoredContentReadsInTx, type DeploymentContentReference } from './deploymentStoredContent';
import { openDeploymentReadCursor, refuseDeploymentReadCursor, sealDeploymentReadCursor } from './deploymentReadCursor';
import { deploymentEnvironmentPrincipalSelect, type DeploymentEnvironmentPrincipalRow } from './deploymentEnvironmentDeployers';

type Kind = 'domains' | 'data';
type Input = DeploymentDomainPageInputV1 | DeploymentDataPageInputV1;
type RuntimeTargetLinkRow = Parameters<typeof projectDeploymentTargetHeader>[0];
type Environment = DeploymentEnvironmentHeaderRow & {
    principals: DeploymentEnvironmentPrincipalRow[];
    previewCompanionOfEnvironment: { previewTemplateEnvironmentId: string | null } | null;
    runtimeTargetLink?: RuntimeTargetLinkRow | null;
};
type Domain = Parameters<typeof projectDeploymentDomainHeader>[0];
type CapturedDates<T, K extends keyof T> = Omit<T, K> & { [P in K]: T[P] extends Date ? number : number | null };
type CapturedRuntimeTargetLink = CapturedDates<RuntimeTargetLinkRow, 'createdAt' | 'updatedAt' | 'deletedAt' | 'detachedAt'>;
type CapturedEnvironment = Omit<CapturedDates<Environment, 'createdAt' | 'updatedAt' | 'deletedAt'>, 'runtimeTargetLink'> & {
    runtimeTargetLink?: CapturedRuntimeTargetLink | null;
};
type CapturedDomain = CapturedDates<Domain, 'createdAt' | 'updatedAt' | 'deletedAt' | 'observedAt'>;
type Candidate = { key: string; environment: Environment; domain: Domain | null };
type CapturedCandidate = Omit<Candidate, 'environment' | 'domain'> & { environment: CapturedEnvironment; domain: CapturedDomain | null };
type Capture = { serverIdentity: string | null; sources: ProjectSourceAccessCapture; candidates: CapturedCandidate[] };

/** Only the finite candidate window is captured; Source and Artifact owners decide all access after it. */
async function capturePostgresPage(tx: Tx, actorAccountId: string, input: Input, kind: Kind, cursor: string | undefined, limit: number, authentication: DeploymentAuthentication) {
    const sql = prismaRuntime.sql;
    const domainIds = kind === 'domains' && 'domainIds' in input && input.domainIds !== undefined ? [...new Set(input.domainIds)] : undefined;
    const key = kind === 'domains' ? sql`d."id"` : sql`e."id"`;
    const domain = kind === 'domains' ? sql`to_jsonb(d) || jsonb_build_object(
        'createdAt', EXTRACT(EPOCH FROM d."createdAt") * 1000, 'updatedAt', EXTRACT(EPOCH FROM d."updatedAt") * 1000,
        'deletedAt', EXTRACT(EPOCH FROM d."deletedAt") * 1000, 'observedAt', EXTRACT(EPOCH FROM d."observedAt") * 1000)` : sql`NULL::jsonb`;
    const sourceScope = projectSourcePostgresVisibilitySql({ actorAccountId, includeDeleted: true });
    const rows = await tx.$queryRaw<Capture[]>(sql`WITH ${sourceScope.ctes}, page AS MATERIALIZED (
        SELECT ${key} AS key, e."projectSourceId",
            jsonb_build_object(
                'id', e."id", 'projectSourceId', e."projectSourceId", 'createdByAccountId', e."createdByAccountId",
                'revision', e."revision", 'protection', e."protection", 'purpose', e."purpose",
                'previewTemplateEnvironmentId', e."previewTemplateEnvironmentId", 'previewRepositoryId', e."previewRepositoryId",
                'previewPullRequestId', e."previewPullRequestId", 'previewTargetLinkId', e."previewTargetLinkId",
                'previewCompanionOfEnvironmentId', e."previewCompanionOfEnvironmentId", 'deployerMode', e."deployerMode",
                'dataEditorMode', e."dataEditorMode", 'dataAgentAccess', e."dataAgentAccess",
                'controllerMachineId', e."controllerMachineId", 'buildMachineId', e."buildMachineId",
                'edgeMachineId', e."edgeMachineId", 'telemetryMachineId', e."telemetryMachineId",
                'telemetryEventsEnabled', e."telemetryEventsEnabled", 'runtimeTargetLinkId', e."runtimeTargetLinkId",
                'contentArtifactId', e."contentArtifactId", 'contentHeaderVersion', e."contentHeaderVersion",
                'contentBodyVersion', e."contentBodyVersion",
                'createdAt', EXTRACT(EPOCH FROM e."createdAt") * 1000, 'updatedAt', EXTRACT(EPOCH FROM e."updatedAt") * 1000,
                'deletedAt', EXTRACT(EPOCH FROM e."deletedAt") * 1000
            ) || jsonb_build_object(
                'principals', COALESCE((SELECT jsonb_agg(jsonb_build_object('purpose', dp."purpose", 'principalKind', dp."principalKind",
                        'principalId', dp."principalId", 'principalTeamId', dp."principalTeamId"))
                    FROM "DeploymentEnvironmentDeployer" dp WHERE dp."environmentId" = e."id"), '[]'::jsonb),
                'previewCompanionOfEnvironment', (SELECT jsonb_build_object('previewTemplateEnvironmentId', parent."previewTemplateEnvironmentId")
                    FROM "DeploymentEnvironment" parent WHERE parent."id" = e."previewCompanionOfEnvironmentId"),
                'runtimeTargetLink', ${kind === 'data' ? sql`(SELECT to_jsonb(rtl) || jsonb_build_object(
                    'createdAt', EXTRACT(EPOCH FROM rtl."createdAt") * 1000, 'updatedAt', EXTRACT(EPOCH FROM rtl."updatedAt") * 1000,
                    'deletedAt', EXTRACT(EPOCH FROM rtl."deletedAt") * 1000, 'detachedAt', EXTRACT(EPOCH FROM rtl."detachedAt") * 1000,
                    'machines', COALESCE((SELECT jsonb_agg(to_jsonb(rtm) ORDER BY rtm."position" ASC)
                        FROM "DeploymentTargetLinkMachine" rtm WHERE rtm."targetLinkId" = rtl."id"), '[]'::jsonb))
                    FROM "DeploymentTargetLink" rtl WHERE rtl."id" = e."runtimeTargetLinkId")` : sql`NULL::jsonb`}) AS environment,
            ${domain} AS domain
        FROM "DeploymentEnvironment" e
        JOIN "ProjectSource" s ON s."id" = e."projectSourceId"
        ${kind === 'domains' ? sql`JOIN "DeploymentDomain" d ON d."environmentId" = e."id"` : sql``}
        WHERE e."deletedAt" IS NULL ${kind === 'domains' ? sql`AND d."deletedAt" IS NULL` : sql``}
            AND ${sourceScope.where}
            ${input.projectSourceId ? sql`AND e."projectSourceId" = ${input.projectSourceId}` : sql``}
            ${domainIds ? sql`AND d."id" = ANY(${domainIds}::text[])` : sql``}
            ${cursor ? sql`AND ${key} > ${cursor}` : sql``}
        ORDER BY ${key} ASC LIMIT ${limit + 1}
    ) SELECT (SELECT "value" FROM "SimpleCache" WHERE "key" = ${SERVER_IDENTITY_CACHE_KEY}) AS "serverIdentity",
        (${projectSourceAccessCaptureSql({ actorAccountId: sql`${actorAccountId}`, sourceIds: sql`SELECT DISTINCT "projectSourceId" FROM page`, env: authentication.env })}) AS sources,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('key', p.key, 'environment', p.environment, 'domain', p.domain) ORDER BY p.key)
            FROM page p), '[]'::jsonb) AS candidates`);
    const capture = rows[0]!;
    const candidates: Candidate[] = capture.candidates.map(row => ({ ...row,
        environment: { ...row.environment, createdAt: new Date(row.environment.createdAt), updatedAt: new Date(row.environment.updatedAt),
            deletedAt: row.environment.deletedAt === null ? null : new Date(row.environment.deletedAt),
            runtimeTargetLink: row.environment.runtimeTargetLink ? {
                ...row.environment.runtimeTargetLink,
                createdAt: new Date(row.environment.runtimeTargetLink.createdAt),
                updatedAt: new Date(row.environment.runtimeTargetLink.updatedAt),
                deletedAt: row.environment.runtimeTargetLink.deletedAt === null ? null : new Date(row.environment.runtimeTargetLink.deletedAt),
                detachedAt: row.environment.runtimeTargetLink.detachedAt === null ? null : new Date(row.environment.runtimeTargetLink.detachedAt),
            } : null },
        domain: row.domain ? { ...row.domain, createdAt: new Date(row.domain.createdAt), updatedAt: new Date(row.domain.updatedAt),
            deletedAt: row.domain.deletedAt === null ? null : new Date(row.domain.deletedAt),
            observedAt: row.domain.observedAt === null ? null : new Date(row.domain.observedAt) } : null,
    }));
    return { capture, candidates };
}

async function capturePortablePage(
    tx: Tx,
    input: Input,
    kind: Kind,
    cursor: string | undefined,
    limit: number,
    dialect: 'sqlite' | 'mysql',
    sourceScopeWhere: Prisma.Sql,
): Promise<Candidate[]> {
    const baseEnvironmentSelect = {
        ...DEPLOYMENT_ENVIRONMENT_HEADER_SELECT,
        principals: deploymentEnvironmentPrincipalSelect,
        previewCompanionOfEnvironment: { select: { previewTemplateEnvironmentId: true } },
    } as const satisfies Prisma.DeploymentEnvironmentSelect;
    const identifiers = (fragment: string) => prismaRuntime.raw(dialect === 'mysql' ? fragment.replaceAll('"', '`') : fragment);
    const sourceFilter = input.projectSourceId ? prismaRuntime.sql`AND ${identifiers('e."projectSourceId"')} = ${input.projectSourceId}` : prismaRuntime.empty;
    const domainIds = kind === 'domains' && 'domainIds' in input && input.domainIds !== undefined ? [...new Set(input.domainIds)] : undefined;
    let ids: string[];
    if (kind === 'domains' && domainIds !== undefined) {
        if (domainIds.length === 0) return [];
        const merged: string[] = [];
        for (const chunk of portableQueryChunks({ values: domainIds, bindingsPerValue: 1, fixedBindings: sourceScopeWhere.values.length + 6 })) {
            const rows = await tx.$queryRaw<Array<{ id: string }>>(prismaRuntime.sql`
                ${identifiers('SELECT d."id" AS id FROM "DeploymentDomain" d JOIN "DeploymentEnvironment" e ON e."id" = d."environmentId" JOIN "ProjectSource" s ON s."id" = e."projectSourceId" WHERE d."deletedAt" IS NULL AND e."deletedAt" IS NULL AND ')}
                ${sourceScopeWhere}
                ${sourceFilter}
                ${identifiers(' AND d."id" IN (')}${prismaRuntime.join([...chunk])})
                ${cursor ? prismaRuntime.sql`AND ${identifiers('d."id"')} > ${cursor}` : prismaRuntime.empty}
                ${identifiers(' ORDER BY d."id" ASC LIMIT ')}${limit + 1}
            `);
            for (const row of rows) merged.push(row.id);
        }
        merged.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        ids = merged.slice(0, limit + 1);
    } else if (kind === 'domains') {
        const rows = await tx.$queryRaw<Array<{ id: string }>>(prismaRuntime.sql`
            ${identifiers('SELECT d."id" AS id FROM "DeploymentDomain" d JOIN "DeploymentEnvironment" e ON e."id" = d."environmentId" JOIN "ProjectSource" s ON s."id" = e."projectSourceId" WHERE d."deletedAt" IS NULL AND e."deletedAt" IS NULL AND ')}
            ${sourceScopeWhere}
            ${sourceFilter}
            ${cursor ? prismaRuntime.sql`AND ${identifiers('d."id"')} > ${cursor}` : prismaRuntime.empty}
            ${identifiers(' ORDER BY d."id" ASC LIMIT ')}${limit + 1}
        `);
        ids = rows.map(row => row.id);
    } else {
        const rows = await tx.$queryRaw<Array<{ id: string }>>(prismaRuntime.sql`
            ${identifiers('SELECT e."id" AS id FROM "DeploymentEnvironment" e JOIN "ProjectSource" s ON s."id" = e."projectSourceId" WHERE e."deletedAt" IS NULL AND ')}
            ${sourceScopeWhere}
            ${sourceFilter}
            ${cursor ? prismaRuntime.sql`AND ${identifiers('e."id"')} > ${cursor}` : prismaRuntime.empty}
            ${identifiers(' ORDER BY e."id" ASC LIMIT ')}${limit + 1}
        `);
        ids = rows.map(row => row.id);
    }
    if (ids.length === 0) return [];
    if (kind === 'domains') {
        return (await tx.deploymentDomain.findMany({
            where: { id: { in: ids } },
            include: { environment: { select: baseEnvironmentSelect } },
            orderBy: { id: 'asc' },
        })).map(row => ({ key: row.id, environment: row.environment, domain: row, environmentArtifact: null, domainArtifact: null }));
    }
    return (await tx.deploymentEnvironment.findMany({
        where: { id: { in: ids } },
        select: {
            ...baseEnvironmentSelect,
            runtimeTargetLink: { include: { machines: { orderBy: { position: 'asc' } } } },
        },
        orderBy: { id: 'asc' },
    })).map(row => ({ key: row.id, environment: row, domain: null, environmentArtifact: null, domainArtifact: null }));
}

function listAccountPage(tx: Tx, actorAccountId: string, input: Input, kind: 'domains', authentication: DeploymentAuthentication): Promise<DeploymentDomainPageSuccessV1 | DeploymentFailure>;
function listAccountPage(tx: Tx, actorAccountId: string, input: Input, kind: 'data', authentication: DeploymentAuthentication): Promise<DeploymentDataPageSuccessV1 | DeploymentFailure>;
async function listAccountPage(tx: Tx, actorAccountId: string, input: Input, kind: Kind, authentication: DeploymentAuthentication,
): Promise<DeploymentDomainPageSuccessV1 | DeploymentDataPageSuccessV1 | DeploymentFailure> {
    const cursorInput = { ...input, pageKind: kind };
    let cursor: string | undefined;
    try {
        cursor = openDeploymentReadCursor(actorAccountId, cursorInput);
    } catch { return refuseDeploymentReadCursor(); }
    const limit = Math.min(input.limit ?? ARTIFACT_LIST_PAGE_MAX_ITEMS_V1, ARTIFACT_LIST_PAGE_MAX_ITEMS_V1);
    const dialect = resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
    const postgres = dialect === 'postgres';
    const scopedDomains = kind === 'domains' && 'domainIds' in input && input.domainIds !== undefined;
    let portableServerIdentity: string | null = null;
    let portableScopeWhere: Prisma.Sql | null = null;
    if (!postgres) {
        const cachedIdentity = (await tx.simpleCache.findUnique({ where: { key: SERVER_IDENTITY_CACHE_KEY }, select: { value: true } }))?.value ?? null;
        portableServerIdentity = projectCurrentServerIdentityId(cachedIdentity);
        if (portableServerIdentity !== input.serverId) return deploymentFailure('deployment_unavailable', {
            phase: 'deployment.account.page.server', causeKind: 'server_mismatch',
        });
        const scope = await resolveProjectSourceQueryScopeInTx(tx, { actorAccountId, authentication, includeDeleted: true });
        if (!scope.ok) {
            const empty = { artifacts: [], projectSources: [], nextCursor: null, coverage: 'complete' as const };
            return kind === 'domains' ? { ok: true as const, items: [], ...empty } : { ok: true as const, items: [], runtimeTargetLinks: [], ...empty };
        }
        portableScopeWhere = scope.where;
    }
    const readWindow = async (windowCursor: string | undefined) => {
        if (postgres) {
            const result = await capturePostgresPage(tx, actorAccountId, input, kind, windowCursor, limit, authentication);
            return {
                candidates: result.candidates,
                serverIdentity: projectCurrentServerIdentityId(result.capture.serverIdentity),
                sources: await resolveProjectSourceAccessFromCapture(tx, { actorAccountId, authentication, capture: result.capture.sources }),
            };
        }
        const candidates = await capturePortablePage(tx, input, kind, windowCursor, limit, dialect, portableScopeWhere!);
        const sourceIds = [...new Set(candidates.map(row => row.environment.projectSourceId))];
        return {
            candidates,
            serverIdentity: portableServerIdentity,
            sources: sourceIds.length
                ? await resolveProjectSourcesAccessInTx(tx, actorAccountId, sourceIds, authentication, { includeDeleted: true })
                : new Map<string, ProjectSourceAccessResult>(),
        };
    };
    const artifacts = new Map<string, ReturnType<typeof projectArtifactHttpRead>>();
    const domains: { domain: ReturnType<typeof projectDeploymentDomainHeader>; environment: ReturnType<typeof projectDeploymentEnvironmentHeader> }[] = [];
    const projectSources = new Map<string, ReturnType<typeof projectDeploymentSourcePresentation>>();
    const data: { environment: ReturnType<typeof projectDeploymentEnvironmentHeader> }[] = [];
    const runtimeTargetLinks: ReturnType<typeof projectDeploymentTargetHeader>[] = [];
    let partial = false;
    type AdmittedRow = {
        row: Candidate;
        source: Extract<ProjectSourceAccessResult, { ok: true }>;
        admission: ReturnType<typeof projectDeploymentSourceAdmission>;
        selected: { reference: DeploymentContentReference; kind: string }[];
    };
    function selectContent({ environment, domain }: AdmittedRow['row']): AdmittedRow['selected'] | null {
        if (!hasDeploymentArtifactContentV1(environment) || (domain && !hasDeploymentArtifactContentV1(domain))) return null;
        return [
            { reference: environment, kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1 },
            ...(domain ? [{ reference: domain, kind: DEPLOYMENT_DOMAIN_ARTIFACT_STORED_KIND_V1 }] : []),
        ];
    }
    let pageRows: AdmittedRow[];
    let nextCursorKey: string | null = null;
    if (scopedDomains) {
        const admitted: AdmittedRow[] = [];
        let windowCursor = cursor;
        let checkedServer = false;
        for (;;) {
            const window = await readWindow(windowCursor);
            if (!checkedServer) {
                checkedServer = true;
                if (window.serverIdentity !== input.serverId) return deploymentFailure('deployment_unavailable', {
                    phase: 'deployment.account.page.server', causeKind: 'server_mismatch',
                });
            }
            for (const row of window.candidates) {
                const source = window.sources.get(row.environment.projectSourceId);
                if (!source?.ok) {
                    if (source?.failure.error === 'source_invalid' && admitted.length < limit) partial = true;
                    continue;
                }
                const selected = selectContent(row);
                if (!selected) {
                    if (admitted.length < limit) partial = true;
                    continue;
                }
                admitted.push({ row, source, admission: projectDeploymentSourceAdmission(source), selected });
                if (admitted.length > limit) break;
            }
            if (admitted.length > limit || window.candidates.length <= limit) break;
            windowCursor = window.candidates[window.candidates.length - 1]!.key;
        }
        pageRows = admitted.slice(0, limit);
        nextCursorKey = admitted.length > limit ? pageRows[pageRows.length - 1]!.row.key : null;
    } else {
        const window = await readWindow(cursor);
        if (window.serverIdentity !== input.serverId) return deploymentFailure('deployment_unavailable', {
            phase: 'deployment.account.page.server', causeKind: 'server_mismatch',
        });
        pageRows = window.candidates.slice(0, limit).flatMap(row => {
            const source = window.sources.get(row.environment.projectSourceId);
            if (!source?.ok) {
                if (source?.failure.error === 'source_invalid') partial = true;
                return [];
            }
            const selected = selectContent(row);
            if (!selected) { partial = true; return []; }
            return [{ row, source, admission: projectDeploymentSourceAdmission(source), selected }];
        });
        nextCursorKey = window.candidates.length > limit ? window.candidates[limit - 1]!.key : null;
    }
    // The Artifact owner admits and opens a page's bodies on every database.
    const reads = pageRows.length === 0 ? null : await readArtifactsForCallerInTx(tx, actorAccountId,
        pageRows.flatMap(({ selected }) => selected.map(item => item.reference.contentArtifactId)));
    const failures = reads ? await admitDeploymentStoredContentReadsInTx(tx, reads,
        pageRows.flatMap(({ admission, selected }) => selected.map(item => ({
            reference: item.reference, expectedStoredKind: item.kind, access: 'read', owner: admission.owner,
        })))) : [];
    let contentOffset = 0;
    for (const { row, source, admission, selected } of pageRows) {
        const opened: ReturnType<typeof projectArtifactHttpRead>[] = [];
        for (const [index, item] of selected.entries()) {
            if (failures[contentOffset + index]) break;
            const read = reads?.get(item.reference.contentArtifactId);
            if (!read?.ok) break;
            opened.push(projectArtifactHttpRead(read.artifact));
        }
        contentOffset += selected.length;
        if (opened.length !== selected.length) { partial = true; continue; }
        const environment = projectDeploymentListRow(DeploymentEnvironmentHeaderV1Schema, () => projectDeploymentEnvironmentHeader(row.environment, input.serverId, admission));
        const domain = row.domain ? projectDeploymentListRow(DeploymentDomainHeaderV1Schema, () => projectDeploymentDomainHeader(row.domain!)) : null;
        if (!environment || row.domain && !domain) { partial = true; continue; }
        if (domain) domains.push({ domain, environment });
        else {
            data.push({ environment });
            if (row.environment.runtimeTargetLink) {
                if (row.environment.runtimeTargetLink.environmentId !== row.environment.id) {
                    partial = true;
                } else {
                    const projected = projectDeploymentListRow(DeploymentTargetLinkHeaderV1Schema, () => projectDeploymentTargetHeader(row.environment.runtimeTargetLink!));
                    if (projected) runtimeTargetLinks.push(projected);
                    else partial = true;
                }
            }
        }
        if (!projectSources.has(admission.source.id)) {
            projectSources.set(admission.source.id, projectDeploymentSourcePresentation(admission.source));
        }
        for (const artifact of opened) artifacts.set(artifact.id, artifact);
    }
    const page = { artifacts: [...artifacts.values()], projectSources: [...projectSources.values()],
        nextCursor: nextCursorKey !== null ? sealDeploymentReadCursor(actorAccountId, cursorInput, nextCursorKey) : null,
        coverage: partial ? 'partial' as const : 'complete' as const };
    return kind === 'domains' ? { ok: true as const, items: domains, ...page }
        : { ok: true as const, items: data, runtimeTargetLinks, ...page };
}

export function listDeploymentDomainPageInTx(tx: Tx, actorAccountId: string, input: DeploymentDomainPageInputV1, authentication: DeploymentAuthentication = {}) {
    return listAccountPage(tx, actorAccountId, input, 'domains', authentication);
}
export function listDeploymentDataPageInTx(tx: Tx, actorAccountId: string, input: DeploymentDataPageInputV1, authentication: DeploymentAuthentication = {}) {
    return listAccountPage(tx, actorAccountId, input, 'data', authentication);
}
