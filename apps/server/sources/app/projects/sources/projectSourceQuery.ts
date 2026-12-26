import type { Prisma } from '@prisma/client';
import { isTeamPrincipalRoleV1 } from '@happier-dev/protocol/teams';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import type { ProjectSourcesFailureV1, ProjectSourcesListInputV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { resolveTeamActorContextsInTx, type TeamActorContext, type TeamOperationAuthenticationContext } from '@/app/teams/actorContext';
import { EFFECTIVE_TEAM_MEMBERSHIP_WHERE, isEffectiveTeamMembership } from '@/app/teams/memberships/effectiveMembership';
import { resourceGrantMembershipSqlPredicate } from '@/app/teams/resourceGrantAccess';
import type { Tx } from '@/storage/inTx';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { sqlTextSetSubquery } from '@/storage/storageSql';
import { getDbProviderFromEnv, prismaRuntime } from '@/storage/prisma';
import { resolveDbSqlDialect } from '@/config/databaseProvider';
import { resolveProjectSourceAdmissionInTx } from './projectSourceService';

const dialect = () => resolveDbSqlDialect(getDbProviderFromEnv(process.env, 'postgres'));
const column = (name: string) => prismaRuntime.raw(dialect() === 'mysql'
    ? `s.\`${name}\`` : `s."${name}"`);
const either = (arms: readonly Prisma.Sql[]) => arms.length ? prismaRuntime.sql`(${prismaRuntime.join([...arms], ' OR ')})` : prismaRuntime.sql`1 = 0`;
const sourceTable = () => prismaRuntime.raw(dialect() === 'mysql' ? '`ProjectSource`' : '"ProjectSource"');
/** JSON admission remains in the database, before ordering, cursor and limit.
 * PostgreSQL containment consumes the Source owner's partial GIN indexes. */
function contains(columnName: 'owner' | 'audience', principal: PrincipalRefV1): Prisma.Sql {
    const value = columnName === 'owner' ? principal : [{ principal }];
    const provider = dialect();
    if (provider === 'postgres') return prismaRuntime.sql`${column(columnName)} @> ${JSON.stringify(value)}::jsonb`;
    if (provider === 'mysql') return prismaRuntime.sql`JSON_CONTAINS(${column(columnName)}, ${JSON.stringify(value)})`;
    const fields = Object.entries(principal);
    const match = (root: Prisma.Sql) => prismaRuntime.join(fields.map(([key, value]) =>
        prismaRuntime.sql`json_extract(${root}, ${`$.${key}`}) = ${value}`), ' AND ');
    return columnName === 'owner' ? prismaRuntime.sql`(${match(column('owner'))})`
        : prismaRuntime.sql`EXISTS (SELECT 1 FROM json_each(${column('audience')}) grant_entry
            WHERE ${match(prismaRuntime.raw("json_extract(grant_entry.value, '$.principal')"))})`;
}

/** Use the same typed principal containment as the catalog across database providers. */
export function readAccountOwnedProjectSourceIdsInTx(tx: Tx, accountId: string): Promise<Array<{ id: string }>> {
    return tx.$queryRaw`SELECT s.id FROM ${sourceTable()} s WHERE ${contains('owner', { kind: 'account', accountId })}`;
}

/** The Sources a Team owns, deleted ones included. */
export function readTeamOwnedProjectSourceIdsInTx(tx: Tx, teamId: string): Promise<Array<{ id: string }>> {
    return tx.$queryRaw`SELECT s.id FROM ${sourceTable()} s WHERE ${contains('owner', { kind: 'team', teamId })}`;
}

/** Find retained sources with direct grants or setup attribution for the erased Account. */
export function readProjectSourceAccountReferencesInTx(tx: Tx, accountId: string): Promise<Array<{ id: string }>> {
    const publisher = [{ purpose: 'setup', publishedBy: { accountId } }];
    const attachments = column('attachments');
    const provider = dialect();
    const authoredSetup = provider === 'postgres'
        ? prismaRuntime.sql`(${attachments} @> ${JSON.stringify(publisher)}::jsonb
            OR ${attachments} @> ${JSON.stringify({ items: publisher })}::jsonb)`
        : provider === 'mysql'
            ? prismaRuntime.sql`(JSON_CONTAINS(${attachments}, ${JSON.stringify(publisher)})
                OR JSON_CONTAINS(${attachments}, ${JSON.stringify(publisher)}, '$.items'))`
            : prismaRuntime.sql`EXISTS (SELECT 1 FROM json_each(CASE WHEN json_type(${attachments}) = 'array'
                THEN ${attachments} ELSE json_extract(${attachments}, '$.items') END) attachment
                WHERE json_extract(attachment.value, '$.purpose') = 'setup'
                  AND json_extract(attachment.value, '$.publishedBy.accountId') = ${accountId})`;
    return tx.$queryRaw`SELECT s.id FROM ${sourceTable()} s
        WHERE ${contains('audience', { kind: 'account', accountId })} OR ${authoredSetup}`;
}

/** Erasure inventories the backing Artifact, including setup saved before publisher attribution. */
export async function readTeamProjectSourceSetupIdsInTx(tx: Tx, artifactIds: readonly string[]): Promise<string[]> {
    if (artifactIds.length === 0) return [];
    const provider = dialect();
    const attachments = column('attachments');
    const sql = prismaRuntime.sql;
    const entries = provider === 'mysql' ? sql`JSON_TABLE(IF(JSON_TYPE(${attachments}) = 'ARRAY',
        ${attachments}, JSON_EXTRACT(${attachments}, '$.items')), '$[*]' COLUMNS (
        purpose VARCHAR(32) PATH '$.purpose', artifactId VARCHAR(191) PATH '$.ref.artifactId')) attachment`
        : provider === 'sqlite' ? sql`json_each(CASE WHEN json_type(${attachments}) = 'array'
            THEN ${attachments} ELSE json_extract(${attachments}, '$.items') END) attachment`
        : sql`LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(${attachments}) = 'array'
            THEN ${attachments} ELSE ${attachments}->'items' END) attachment(value)`;
    const owner = column('owner');
    const teamOwner = provider === 'postgres' ? sql`${owner}->>'kind'`
        : provider === 'mysql' ? sql`JSON_UNQUOTE(JSON_EXTRACT(${owner}, '$.kind'))`
        : sql`json_extract(${owner}, '$.kind')`;
    const purpose = provider === 'postgres' ? sql`attachment.value->>'purpose'`
        : provider === 'mysql' ? sql`attachment.purpose` : sql`json_extract(attachment.value, '$.purpose')`;
    const artifact = provider === 'postgres' ? sql`attachment.value->'ref'->>'artifactId'`
        : provider === 'mysql' ? sql`attachment.artifactId COLLATE utf8mb4_unicode_ci`
        : sql`json_extract(attachment.value, '$.ref.artifactId')`;
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT DISTINCT s.id FROM ${sourceTable()} s
        CROSS JOIN ${entries} WHERE ${teamOwner} = 'team' AND ${purpose} = 'setup'
        AND ${artifact} IN (${sqlTextSetSubquery(provider, artifactIds, 'utf8mb4_unicode_ci')})`;
    return rows.map(({ id }) => id);
}

async function resolveSourceVisibilityInTx(tx: Tx, input: Readonly<{
    actorAccountId: string;
    authentication?: Partial<TeamOperationAuthenticationContext>;
    admittedTeamActors?: readonly TeamActorContext[];
    membershipTeamIds?: readonly string[];
}>) {
    const teamIds = input.membershipTeamIds ?? (await tx.teamMembership.findMany({ where: {
        ...EFFECTIVE_TEAM_MEMBERSHIP_WHERE, accountId: input.actorAccountId,
    }, select: { teamId: true } })).map(({ teamId }) => teamId);
    const grants = teamIds.map(teamId => ({ principal: { kind: 'team' as const, teamId }, level: 'view' as const }));
    const owner = { kind: 'account' as const, accountId: input.actorAccountId };
    const admission = await resolveProjectSourceAdmissionInTx(tx, input.actorAccountId, grants, input.authentication ?? {}, [owner], input.admittedTeamActors);
    if (!admission.active) return null;
    const principals = admission.effectivePrincipals(owner, grants);
    const readable = either(principals.flatMap(principal => principal.kind === 'group'
        ? [contains('audience', principal)] : [contains('owner', principal), contains('audience', principal)]));
    const membershipTeamIds = new Set(teamIds);
    const groupsByTeam = new Map<string, Extract<PrincipalRefV1, { kind: 'group' }>[]>();
    for (const principal of principals) {
        if (principal.kind !== 'group') continue;
        const groups = groupsByTeam.get(principal.teamId) ?? [];
        groups.push(principal);
        groupsByTeam.set(principal.teamId, groups);
    }
    return {
        readable,
        principals,
        selectTeam(teamId: string) {
            if (!admission.admittedTeam(teamId)) {
                return membershipTeamIds.has(teamId) ? { kind: 'unavailable' } as const : { kind: 'empty' } as const;
            }
            const groups = groupsByTeam.get(teamId) ?? [];
            const team = { kind: 'team', teamId } as const;
            return {
                kind: 'selected' as const,
                where: either([contains('owner', team), contains('audience', team), ...groups.map(group => contains('audience', group))]),
                groupIds: groups.map(group => group.groupId),
            };
        },
    };
}

/** Shared by Source pages, Source counts and Source-context Artifact classification.
 * The returned predicate always binds ProjectSource as alias `s`. */
export async function resolveProjectSourceQueryScopeInTx(tx: Tx, input: Readonly<{
    actorAccountId: string;
    sharedWithTeamId?: string;
    includeDeleted?: boolean;
    authentication?: Partial<TeamOperationAuthenticationContext>;
    /** The summary's same-transaction structural admission; Source qualification remains native. */
    admittedTeamActor?: TeamActorContext;
}>): Promise<Readonly<{ ok: true; where: Prisma.Sql; principals: readonly PrincipalRefV1[];
    sharedWithTeamGroupIds: ReadonlySet<string> }> | Readonly<{ ok: false; error: ProjectSourcesFailureV1['error'] }>> {
    const teamId = input.sharedWithTeamId;
    const context = teamId === undefined ? undefined
        : input.admittedTeamActor ?? (await resolveTeamActorContextsInTx(tx, {
            teamIds: [teamId], actorAccountId: input.actorAccountId,
        })).get(teamId);
    const membership = context?.membership && isEffectiveTeamMembership({ accountStatus: context.accountStatus,
        membershipStatus: context.membership.status, teamArchivedAt: context.team.archivedAt })
        ? context.membership : null;
    // A guest may discover a matching Source through an independent grant.
    // For ordinary members, the selected Team and its own Groups cover the
    // entire selected slice. A missing membership has no selected slice.
    const membershipTeamIds = teamId === undefined ? undefined
        : !membership ? [] : isTeamPrincipalRoleV1(membership.role) ? [teamId] : undefined;
    const visibility = await resolveSourceVisibilityInTx(tx, {
        ...input, admittedTeamActors: context ? [context] : undefined, membershipTeamIds,
    });
    const selection = input.sharedWithTeamId ? visibility?.selectTeam(input.sharedWithTeamId) : undefined;
    if (!visibility || selection?.kind === 'unavailable') return { ok: false, error: 'source_unavailable' };
    const selected = selection?.kind === 'selected' ? selection.where : selection?.kind === 'empty'
        ? prismaRuntime.sql`1 = 0` : prismaRuntime.sql`1 = 1`;
    return { ok: true, where: prismaRuntime.sql`${input.includeDeleted ? prismaRuntime.empty : prismaRuntime.sql`${column('deletedAt')} IS NULL AND `}${visibility.readable} AND ${selected}`,
        principals: visibility.principals,
        sharedWithTeamGroupIds: new Set(selection?.kind === 'selected' ? selection.groupIds : []) };
}

/** Single-statement PostgreSQL CTE + WHERE projection of the canonical ProjectSource visibility rule.
 * Binds ProjectSource as alias `s`; callers still run full Source + Team auth admission on captured rows. */
export function projectSourcePostgresVisibilitySql(input: Readonly<{
    actorAccountId: string;
    includeDeleted?: boolean;
}>): Readonly<{ ctes: Prisma.Sql; where: Prisma.Sql }> {
    const sql = prismaRuntime.sql;
    const actorAccount: PrincipalRefV1 = { kind: 'account', accountId: input.actorAccountId };
    const teamMemberMatches = resourceGrantMembershipSqlPredicate({
        actorAccountId: input.actorAccountId,
        membershipAlias: 'm', accountAlias: 'a', teamAlias: 't', principal: 'team',
    });
    const groupMemberMatches = resourceGrantMembershipSqlPredicate({
        actorAccountId: input.actorAccountId,
        membershipAlias: 'm', accountAlias: 'a', teamAlias: 't', principal: 'member',
    });
    const ctes = sql`project_source_actor AS MATERIALIZED (
        SELECT a."id" FROM "Account" a
        WHERE a."id" = ${input.actorAccountId}
            AND a."status" = CAST(${EFFECTIVE_TEAM_MEMBERSHIP_WHERE.account.status} AS "AccountStatus")
    ), project_source_actor_teams AS MATERIALIZED (
        SELECT m."teamId" FROM "TeamMembership" m
        JOIN "Team" t ON t."id" = m."teamId"
        JOIN "Account" a ON a."id" = m."accountId"
        WHERE ${teamMemberMatches}
    ), project_source_actor_groups AS MATERIALIZED (
        SELECT g."teamId", g."teamGroupId" FROM "TeamGroupMembership" g
        JOIN "TeamMembership" m ON m."id" = g."teamMembershipId" AND m."teamId" = g."teamId"
        JOIN "Team" t ON t."id" = m."teamId"
        JOIN "Account" a ON a."id" = m."accountId"
        JOIN "TeamGroup" tg ON tg."id" = g."teamGroupId" AND tg."teamId" = g."teamId"
        WHERE tg."archivedAt" IS NULL AND ${groupMemberMatches}
    )`;
    const readable = either([
        sql`(EXISTS (SELECT 1 FROM project_source_actor) AND ${either([
            contains('owner', actorAccount),
            contains('audience', actorAccount),
        ])})`,
        sql`EXISTS (SELECT 1 FROM project_source_actor_teams t
            WHERE s."owner" @> jsonb_build_object('kind', 'team', 'teamId', t."teamId")
                OR s."audience" @> jsonb_build_array(jsonb_build_object('principal', jsonb_build_object('kind', 'team', 'teamId', t."teamId"))))`,
        sql`EXISTS (SELECT 1 FROM project_source_actor_groups g
            WHERE s."audience" @> jsonb_build_array(jsonb_build_object('principal', jsonb_build_object('kind', 'group', 'teamId', g."teamId", 'groupId', g."teamGroupId"))))`,
    ]);
    const where = input.includeDeleted ? readable : sql`(${column('deletedAt')} IS NULL AND ${readable})`;
    return { ctes, where };
}

type ScopedTeamProjectSources = Readonly<{
    actorAccountId: string;
    authentication?: Partial<TeamOperationAuthenticationContext>;
    admittedTeamActors: readonly TeamActorContext[];
}>;

/** The directory asks for presence without counting the matched Sources. */
export async function readScopedTeamProjectSourcePresenceInTx(tx: Tx, input: ScopedTeamProjectSources): Promise<ReadonlyMap<string, boolean | null>> {
    const matches = await readScopedTeamProjectSourceMatchesInTx(tx, input, 'presence');
    return new Map([...matches].map(([teamId, count]) => [teamId, count === null ? null : count !== 0]));
}

/** A row change asks for absolute counts on just the Teams it affects. */
export function readScopedTeamProjectSourceCountsInTx(tx: Tx, input: ScopedTeamProjectSources): Promise<ReadonlyMap<string, number | null>> {
    return readScopedTeamProjectSourceMatchesInTx(tx, input, 'count');
}

async function readScopedTeamProjectSourceMatchesInTx(tx: Tx, input: ScopedTeamProjectSources,
    mode: 'presence' | 'count',
): Promise<ReadonlyMap<string, number | null>> {
    const counts = new Map<string, number | null>();
    if (input.admittedTeamActors.length === 0) return counts;
    const visibility = await resolveSourceVisibilityInTx(tx, input);
    if (!visibility) return counts;
    const table = sourceTable();
    const selections: { teamId: string; arm: Prisma.Sql }[] = [];
    for (const { team: { id } } of input.admittedTeamActors) {
        const selection = visibility.selectTeam(id);
        counts.set(id, selection.kind === 'unavailable' ? null : 0);
        if (selection.kind !== 'selected') continue;
        // Each requested Team can use the native containment indexes before the
        // shared reader predicate is applied. The same Source can match multiple Teams.
        // The generated ordinal identifies the arm without spending a bind
        // on a result label, so a Team filter that fits alone still fits here.
        const ordinal = prismaRuntime.raw(String(selections.length));
        selections.push({
            teamId: id,
            arm: prismaRuntime.sql`SELECT ${ordinal} AS team_ordinal, ${column('id')} AS source_id
                FROM ${table} s WHERE ${column('deletedAt')} IS NULL AND ${selection.where}`,
        });
    }
    const countField = mode === 'count' ? prismaRuntime.sql`, COUNT(*) AS source_count` : prismaRuntime.sql`, 1 AS source_count`;
    const grouping = mode === 'count' ? prismaRuntime.sql`GROUP BY matching.team_ordinal` : prismaRuntime.empty;
    const distinct = mode === 'presence' ? prismaRuntime.sql`DISTINCT` : prismaRuntime.empty;
    for (const chunk of portableQueryChunks({
        values: selections,
        bindingsPerValue: ({ arm }) => arm.values.length,
        fixedBindings: visibility.readable.values.length,
        compoundSelectsPerValue: 1,
    })) {
        const rows = await tx.$queryRaw<Readonly<{ team_ordinal: number | bigint; source_count: number | bigint }>[]>(prismaRuntime.sql`
            SELECT ${distinct} matching.team_ordinal${countField}
            FROM (${prismaRuntime.join(chunk.map(({ arm }) => arm), ' UNION ALL ')}) matching
            JOIN ${table} s ON ${column('id')} = matching.source_id
            WHERE ${visibility.readable}
            ${grouping}
        `);
        for (const { team_ordinal, source_count } of rows) counts.set(selections[Number(team_ordinal)]!.teamId, Number(source_count));
    }
    return counts;
}

export function projectSourceListFiltersSql(input: ProjectSourcesListInputV1): Prisma.Sql {
    const filters: Prisma.Sql[] = [];
    if (input.cursor) filters.push(prismaRuntime.sql`${column('id')} > ${input.cursor}`);
    if (input.audience) filters.push(contains('audience', input.audience));
    const query = input.query?.trim().toLocaleLowerCase();
    if (query) {
        const provider = dialect();
        const repositoryName = provider === 'postgres' ? prismaRuntime.sql`${column('repository')} #>> '{repository,nameWithOwner}'`
            : prismaRuntime.sql`json_extract(${column('repository')}, '$.repository.nameWithOwner')`;
        const text = provider === 'mysql' ? prismaRuntime.sql`JSON_UNQUOTE(${repositoryName})` : repositoryName;
        const needle = `%${query.replace(/[!%_]/g, value => `!${value}`)}%`;
        filters.push(either([column('name'), text, column('defaultRef'), column('subdir')]
            .map(value => prismaRuntime.sql`LOWER(${value}) LIKE ${needle} ESCAPE '!'`)));
    }
    return filters.length ? prismaRuntime.sql`${prismaRuntime.join(filters, ' AND ')}` : prismaRuntime.sql`1 = 1`;
}

export async function countScopedTeamProjectSourcesInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; sharedWithTeamId: string; authentication?: Partial<TeamOperationAuthenticationContext>;
    admittedTeamActor?: TeamActorContext;
}>): Promise<Readonly<{ ok: true; count: number }> | Readonly<{ ok: false; error: ProjectSourcesFailureV1['error'] }>> {
    const scope = await resolveProjectSourceQueryScopeInTx(tx, input);
    if (!scope.ok) return scope;
    const rows = await tx.$queryRaw<Readonly<{ count: bigint | number }>[]>(prismaRuntime.sql`SELECT COUNT(*) AS count FROM ${sourceTable()} s WHERE ${scope.where}`);
    return { ok: true, count: Number(rows[0]?.count ?? 0) };
}
