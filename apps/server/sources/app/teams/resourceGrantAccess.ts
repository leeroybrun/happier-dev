import { isDeepStrictEqual } from 'node:util';
import * as privacyKit from 'privacy-kit';
import { hasResourceAccessLevelV1, type ResourceContributedAccessLevelV1, type ResourceCallerAccessV1, type ResourceRecipientKeyEnvelopeInputV1,
    type ResourceRecipientCensusRowV1, type ResourceRecipientKeyEnvelopeCommitResponseV1, type ResourceRecipientReadinessSummaryV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { ENCRYPTED_DATA_KEY_LEGACY_TAG, ENCRYPTED_DATA_KEY_OTHER_TAG, ENCRYPTED_DATA_KEY_SELF_TAG,
    readEncryptedDataKeyEnvelopeV1Base64Tag, readEncryptedDataKeyEnvelopeV1Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { summarizeResourceRecipientReadinessV1, type VerifiedOtherResourceRecipientV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { readCurrentAccountResourceRecipientsInTx, type AccountResourceRecipientAdmission, type AccountResourceRecipientRefusal, type CurrentAccountResourceRecipient } from '@/app/encryption/accountContentKeyAdmission';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import { isTeamPrincipalRoleV1, TEAM_PRINCIPAL_ROLES_V1, type TeamRoleV1 } from '@happier-dev/protocol/teams';
import { deriveAccountRecipientEnvelopeReadinessFromRow, type AccountRecipientEnvelopeReadiness,
    type AccountRecipientEnvelopeReadinessRow } from '@/app/encryption/accountRecipientEnvelopeReadiness';
import { readResourceRecipientEnvelopeBindingRejectionV1 } from '@/app/encryption/resourceRecipientEnvelopeBinding';
import { projectRecipientContentKey, type RecipientReadinessRow } from '@/app/session/encryption/sessionDataKeyRecipientProjection';
import type { Tx } from '@/storage/inTx';
import type { AccountStatus, TeamMembershipStatus } from '@/storage/enums.generated';
import { EFFECTIVE_TEAM_MEMBERSHIP_WHERE, isEffectiveTeamMembership, type TeamMembershipLifetimeContext } from './memberships/effectiveMembership';
import { EFFECTIVE_TEAM_GROUP_MEMBERSHIP_WHERE, isEffectiveTeamGroupMembership, type TeamGroupMembershipLifetimeContext } from './groups/effectiveGroupMembership';
import { getDbProviderFromEnv, prismaRuntime } from '@/storage/prisma';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { resolveShareAccountSubjectsInTx, resolveShareSubjectInTx, resolveShareSubjectWithDetailsInTx, resolveShareSubjectsInTx, type ShareSubjectError, type ShareSubjectValidatedDetails } from './shareEligibility';
import { resourceGrantCredentialRelationsSelect } from './resourceGrantRelationsSelect';
export { resourceGrantRelationsSelect } from './resourceGrantRelationsSelect';

type Member = Readonly<{ accountId: string; status: TeamMembershipStatus; account: Readonly<{ status: AccountStatus }> }>;

/** Resource adapters supply current storage facts; links and keys never supply grants. */
export interface ResourceGrantAccessFacts {
    ownerAccountId: string;
    encryptionMode: 'plain' | 'e2ee' | null;
    accountGrants: readonly Readonly<{ accountId: string; accessLevel: ResourceContributedAccessLevelV1; account: Readonly<{ status: AccountStatus }> }>[];
    teamGrants: readonly Readonly<{ teamId?: string; accessLevel: ResourceContributedAccessLevelV1; team: Readonly<{ archivedAt: Date | null; memberships: readonly (Member & { role: TeamRoleV1 })[] }> }>[];
    groupGrants: readonly Readonly<{ teamGroupId?: string; accessLevel: ResourceContributedAccessLevelV1; teamGroup: Readonly<{
        archivedAt: Date | null; team: Readonly<{ archivedAt: Date | null }>;
        memberships: readonly Readonly<{ teamMembership: Member }>[];
    }> }>[];
}

export type ResourceGrantContribution =
    | Readonly<{ kind: 'account'; accountId: string; accessLevel: ResourceContributedAccessLevelV1 }>
    | Readonly<{ kind: 'team'; teamId?: string; accessLevel: ResourceContributedAccessLevelV1 }>
    | Readonly<{ kind: 'group'; teamGroupId?: string; accessLevel: ResourceContributedAccessLevelV1 }>;

export interface ResourceGrantAccess {
    ownerAccountId: string;
    level: ResourceCallerAccessV1;
    encryptionMode: 'plain' | 'e2ee' | null;
}

/** Independent qualifying grants; capability owners must not combine their delegation flags. */
export interface ResourceGrantAccessDecision extends ResourceGrantAccess {
    readonly matchedGrants: readonly ResourceGrantContribution[];
}

export interface ResourceGrantStorageAdapter {
    readAccessFactsBatchInTx(tx: Tx, resourceIds: readonly string[], actorAccountId?: string): Promise<ReadonlyMap<string, ResourceGrantAccessFacts>>;
    readAccessFactsInTx(tx: Tx, resourceId: string, actorAccountId?: string): Promise<ResourceGrantAccessFacts | null>;
}

/** The persisted principal constraint owns non-nullability; this projects its typed arms once. */
export function projectResourceGrantRows<T extends Readonly<{
    principalKind: string; accountId: string | null; teamId: string | null; teamGroupId: string | null;
    account?: unknown; team?: unknown; teamGroup?: unknown;
}>>(grants: readonly T[]) {
    return {
        accountGrants: grants.flatMap(grant => grant.principalKind === 'account'
            ? [{ ...grant, accountId: grant.accountId!, account: grant.account! as NonNullable<T['account']> }] : []),
        teamGrants: grants.flatMap(grant => grant.principalKind === 'team'
            ? [{ ...grant, teamId: grant.teamId!, team: grant.team! as NonNullable<T['team']> }] : []),
        groupGrants: grants.flatMap(grant => grant.principalKind === 'group'
            ? [{ ...grant, teamGroupId: grant.teamGroupId!, teamGroup: grant.teamGroup! as NonNullable<T['teamGroup']> }] : []),
    };
}

type CredentialTeam = Readonly<{ id: string; authenticationPolicy: unknown }>;
type CredentialGrant = Readonly<{
    team: (CredentialTeam & Readonly<{ memberships: readonly Readonly<{ accountId: string }>[] }>) | null;
    teamGroup: Readonly<{ team: CredentialTeam; memberships: readonly Readonly<{ teamMembership: Readonly<{ accountId: string }> }>[] }> | null;
}>;

/** The caller's own Teams, directly or through a Group, that share something in these grants. */
export function resourceGrantCallerTeams(grants: readonly CredentialGrant[], actorAccountId: string): CredentialTeam[] {
    return grants.flatMap(({ team, teamGroup }) => team?.memberships.some(member => member.accountId === actorAccountId) ? [team]
        : teamGroup?.memberships.some(member => member.teamMembership.accountId === actorAccountId) ? [teamGroup.team] : []);
}

/** The caller's own view: a Team that refuses their credential opens nothing to them, nor does its Group. Audiences keep every grant. */
export function withoutRefusedTeamGrants<Grant extends CredentialGrant>(grants: readonly Grant[],
    refused: Pick<ReadonlyMap<string, unknown>, 'has'>): Grant[] {
    return grants.filter(({ team, teamGroup }) => {
        const teamId = (team ?? teamGroup?.team)?.id;
        return teamId === undefined || !refused.has(teamId);
    });
}

/** Lifecycle facts are supplied by the existing membership owners; grant matching lives here. */
export type ResourceGrantPrincipalFacts =
    | Readonly<{ kind: 'account'; accountId: string; active: boolean }>
    | Readonly<{ kind: 'team'; memberships: readonly Pick<TeamMembershipLifetimeContext, 'accountId' | 'role' | 'effective'>[] }>
    | Readonly<{ kind: 'group'; memberships: readonly Pick<TeamGroupMembershipLifetimeContext, 'accountId' | 'effective'>[] }>
    | Readonly<{ kind: 'team_member'; teamMembershipId: string;
        membership: Pick<TeamMembershipLifetimeContext, 'accountId' | 'teamMembershipId' | 'effective'> | null }>;

/** One principal policy for per-actor admission and linear recipient census. */
export function* iterateResourceGrantPrincipalAccountIdsFromFacts(principal: ResourceGrantPrincipalFacts): IterableIterator<string> {
    switch (principal.kind) {
        case 'account':
            if (principal.active) yield principal.accountId;
            break;
        case 'team_member':
            if (principal.membership?.effective && principal.membership.teamMembershipId === principal.teamMembershipId) {
                yield principal.membership.accountId;
            }
            break;
        case 'team':
            for (const member of principal.memberships) {
                if (member.effective && isTeamPrincipalRoleV1(member.role)) yield member.accountId;
            }
            break;
        case 'group':
            for (const member of principal.memberships) {
                if (member.effective) yield member.accountId;
            }
            break;
    }
}

/** Return each qualifying contribution independently; domains retain their capability semantics. */
export function resolveResourceGrantMatchedContributionsFromFacts<T>(
    grants: readonly Readonly<{ principal: ResourceGrantPrincipalFacts; contribution: T }>[], actorAccountId: string,
): T[] {
    return grants.flatMap(({ principal, contribution }) => {
        for (const accountId of iterateResourceGrantPrincipalAccountIdsFromFacts(principal)) {
            if (accountId === actorAccountId) return [contribution];
        }
        return [];
    });
}

export type ResourceGrantTeamPrincipal =
    | Readonly<{ kind: 'team' }>
    | Readonly<{ kind: 'team_group'; teamGroupId: string }>
    | Readonly<{ kind: 'team_member'; teamMembershipId: string }>;

/** Scoped Team resources retain exact membership lifetimes, unlike ordinary Account grants. */
export function resolveTeamResourceGrantMatchedContributionsFromFacts<T>(input: Readonly<{
    teamId: string;
    membership: TeamMembershipLifetimeContext | null;
    groupMemberships: readonly TeamGroupMembershipLifetimeContext[];
    grants: readonly Readonly<{ principal: ResourceGrantTeamPrincipal; contribution: T }>[];
}>): T[] {
    const membership = input.membership;
    if (!membership || membership.teamId !== input.teamId) return [];
    const grants = input.grants.map(({ principal, contribution }): Readonly<{ principal: ResourceGrantPrincipalFacts; contribution: T }> => {
        if (principal.kind === 'team') return { principal: { kind: 'team', memberships: [membership] }, contribution };
        if (principal.kind === 'team_member') return { principal: { ...principal, membership }, contribution };
        return { principal: { kind: 'group', memberships: input.groupMemberships.map(group => ({
            accountId: group.accountId,
            effective: membership.effective && group.effective && group.teamId === input.teamId
                && group.teamGroupId === principal.teamGroupId && group.teamMembershipId === membership.teamMembershipId,
        })) }, contribution };
    });
    return resolveResourceGrantMatchedContributionsFromFacts(grants, membership.accountId);
}

/** New grants and stronger access admit a larger audience capability; tightening does not. */
export function isResourceAccessLevelIncrease(previous: ResourceCallerAccessV1 | null, next: ResourceCallerAccessV1): boolean {
    return !hasResourceAccessLevelV1(previous, next);
}

function hasEffectiveTeamGrant(grant: ResourceGrantAccessFacts['teamGrants'][number], actorAccountId: string): boolean {
    return resolveResourceGrantMatchedContributionsFromFacts([{
        principal: { kind: 'team', memberships: grant.team.memberships.map(member => ({
            ...member, effective: isEffectiveTeamMembership({ accountStatus: member.account.status,
                membershipStatus: member.status, teamArchivedAt: grant.team.archivedAt }),
        })) }, contribution: true,
    }], actorAccountId).length > 0;
}

/** The caller's direct Team audience, using the same membership policy as access admission. */
export function resolveResourceGrantTeamIdsFromFacts(row: Pick<ResourceGrantAccessFacts, 'teamGrants'>, actorAccountId: string): string[] {
    return row.teamGrants.flatMap(grant => grant.teamId !== undefined && hasEffectiveTeamGrant(grant, actorAccountId) ? [grant.teamId] : []);
}

/** Database projection of the same grant policy below, for candidate lists and aggregate counts.
 * The actor and lifecycle predicates must match the SAME membership row.
 * Resource adapters still own visibility and final private-content admission.
 */
export function resourceGrantArmWheres<AccountId extends string | { notIn: string[] }>(accountId: AccountId, sharedWithTeamId?: string) {
    const member = { ...EFFECTIVE_TEAM_MEMBERSHIP_WHERE, accountId };
    return {
        account: { accountId, account: EFFECTIVE_TEAM_MEMBERSHIP_WHERE.account },
        team: { ...(sharedWithTeamId === undefined ? {} : { teamId: sharedWithTeamId }),
            team: { memberships: { some: { ...member, role: { in: [...TEAM_PRINCIPAL_ROLES_V1] } } } } },
        group: { teamGroup: { ...(sharedWithTeamId === undefined ? {} : { teamId: sharedWithTeamId }),
            memberships: { some: { ...EFFECTIVE_TEAM_GROUP_MEMBERSHIP_WHERE, teamMembership: member } } } },
    };
}

export type ResourceGrantPrincipalArm = 'account' | 'team' | 'group';

/**
 * The same grant policy for ordered candidate pages and their counts, as separately
 * index-servable arms. A grant sublink inside the access OR cannot use any resource
 * index (PostgreSQL scanned every Account's resources), and materializing every
 * granted id into `id IN (…)` made each page read and re-bind the caller's whole
 * received inventory (and exceeded SQLite's bind limit at 1,000 shares). Instead the
 * owner index is one arm and each grant principal is one semi-join arm, read through
 * its principal index. Received arms exclude the caller's own resources, so they are
 * disjoint from `owned`; they may overlap each other. Callers apply their selection,
 * keyset and LIMIT to every arm and merge (`mergeResourceGrantArmPages`). Resource
 * adapters still own visibility and final private-content admission.
 */
export function resourceGrantPageAccessArms<Where extends object>(actorAccountId: string,
    grantedThrough: (arm: ResourceGrantPrincipalArm, grantWhere: ReturnType<typeof resourceGrantArmWheres>[ResourceGrantPrincipalArm]) => Where,
    sharedWithTeamId?: string): Readonly<{ owned: Readonly<{ accountId: string }>; received: readonly (Where & Readonly<{ accountId: { not: string } }>)[] }> {
    const grants = resourceGrantArmWheres(actorAccountId, sharedWithTeamId);
    return { owned: { accountId: actorAccountId }, received: (['account', 'team', 'group'] as const).map(arm =>
        ({ accountId: { not: actorAccountId }, ...grantedThrough(arm, grants[arm]) })) };
}

/** The first `limit` rows of the union lie within the union of each arm's first `limit` rows. */
export function mergeResourceGrantArmPages<Row extends Readonly<{ id: string }>>(pages: readonly (readonly Row[])[],
    compare: (left: Row, right: Row) => number, limit?: number): Row[] {
    const merged = [...new Map(pages.flat().map(row => [row.id, row])).values()].sort(compare);
    return limit === undefined ? merged : merged.slice(0, limit);
}

/** SQL projection of the effective-membership owner, shared by resource adapters. */
export function resourceGrantMembershipSqlPredicate(input: Readonly<{
    actorAccountId: string | ReturnType<typeof prismaRuntime.sql>;
    membershipAlias: string; accountAlias: string; teamAlias: string;
    principal: 'team' | 'member';
}>): ReturnType<typeof prismaRuntime.sql> {
    const provider = getDbProviderFromEnv(process.env, 'postgres');
    const sql = prismaRuntime.sql;
    const identifier = (name: string) => prismaRuntime.raw(provider === 'mysql'
        ? `\`${name.replaceAll('`', '``')}\`` : `"${name.replaceAll('"', '""')}"`);
    const column = (alias: string, name: string) => sql`${identifier(alias)}.${identifier(name)}`;
    const status = (value: AccountStatus | TeamMembershipStatus, enumName: 'AccountStatus' | 'TeamMembershipStatus') =>
        provider === 'postgres' || provider === 'pglite' ? sql`CAST(${value} AS ${identifier(enumName)})` : sql`${value}`;
    const member = EFFECTIVE_TEAM_MEMBERSHIP_WHERE;
    const membership = sql`${column(input.membershipAlias, 'accountId')} = ${input.actorAccountId}
        AND ${column(input.membershipAlias, 'status')} = ${status(member.status, 'TeamMembershipStatus')}
        AND ${column(input.accountAlias, 'status')} = ${status(member.account.status, 'AccountStatus')}
        AND ${column(input.teamAlias, 'archivedAt')} IS NULL`;
    if (input.principal === 'member') return membership;
    const roles = prismaRuntime.join(TEAM_PRINCIPAL_ROLES_V1.map(role =>
        provider === 'postgres' || provider === 'pglite' ? sql`CAST(${role} AS ${identifier('TeamRole')})` : sql`${role}`));
    return sql`${membership} AND ${column(input.membershipAlias, 'role')} IN (${roles})`;
}

/** SQL projection for bounded candidate queries that Prisma cannot express.
 * The resource adapter supplies its table names; `a` is the resource alias.
 * Readers still re-admit the captured content through the ordinary access owner.
 */
function resourceGrantSqlArms(input: Readonly<{
    actorAccountId: string; resourceTablePrefix: string; resourceIdColumn: string;
}>, correlated: boolean) {
    const provider = getDbProviderFromEnv(process.env, 'postgres');
    const mysql = provider === 'mysql';
    const sql = prismaRuntime.sql;
    const identifier = (name: string) => prismaRuntime.raw(mysql
        ? `\`${name.replaceAll('`', '``')}\`` : `"${name.replaceAll('"', '""')}"`);
    const column = (alias: string, name: string) => sql`${identifier(alias)}.${identifier(name)}`;
    const account = identifier('Account');
    const team = identifier('Team');
    const membership = identifier('TeamMembership');
    const member = EFFECTIVE_TEAM_MEMBERSHIP_WHERE;
    // PostgreSQL enum columns do not compare to Prisma's text parameters.
    const status = (value: AccountStatus | TeamMembershipStatus, enumName: 'AccountStatus' | 'TeamMembershipStatus') =>
        provider === 'postgres' || provider === 'pglite' ? sql`CAST(${value} AS ${identifier(enumName)})` : sql`${value}`;
    const activeAccount = status(member.account.status, 'AccountStatus');
    const actor = input.actorAccountId;
    const resourceId = column('a', 'id');
    const memberMatches = resourceGrantMembershipSqlPredicate({ actorAccountId: actor,
        membershipAlias: 'm', accountAlias: 'c', teamAlias: 't', principal: 'member' });
    const teamMemberMatches = resourceGrantMembershipSqlPredicate({ actorAccountId: actor,
        membershipAlias: 'm', accountAlias: 'c', teamAlias: 't', principal: 'team' });
    const grantedId = column('g', input.resourceIdColumn);
    const grant = identifier(`${input.resourceTablePrefix}Grant`);
    const selected = correlated ? sql`1` : grantedId;
    const matchRow = correlated ? sql`${grantedId} = ${resourceId} AND` : prismaRuntime.empty;
    return {
        owned: sql`${column('a', 'accountId')} = ${actor}`,
        resourceId,
        received: [
            sql`SELECT ${selected} FROM ${grant} g
                JOIN ${account} c ON ${column('c', 'id')} = ${column('g', 'accountId')}
                WHERE ${matchRow} ${column('g', 'accountId')} = ${actor} AND ${column('c', 'status')} = ${activeAccount}`,
            sql`SELECT ${selected} FROM ${grant} g
                JOIN ${membership} m ON ${column('m', 'teamId')} = ${column('g', 'teamId')}
                JOIN ${account} c ON ${column('c', 'id')} = ${column('m', 'accountId')}
                JOIN ${team} t ON ${column('t', 'id')} = ${column('m', 'teamId')}
                WHERE ${matchRow} ${teamMemberMatches}`,
            sql`SELECT ${selected} FROM ${grant} g
                JOIN ${identifier('TeamGroup')} r ON ${column('r', 'id')} = ${column('g', 'teamGroupId')}
                JOIN ${identifier('TeamGroupMembership')} gm ON ${column('gm', 'teamGroupId')} = ${column('r', 'id')}
                    AND ${column('gm', 'teamId')} = ${column('r', 'teamId')}
                JOIN ${membership} m ON ${column('m', 'id')} = ${column('gm', 'teamMembershipId')}
                    AND ${column('m', 'teamId')} = ${column('gm', 'teamId')}
                JOIN ${account} c ON ${column('c', 'id')} = ${column('m', 'accountId')}
                JOIN ${team} t ON ${column('t', 'id')} = ${column('m', 'teamId')}
                WHERE ${matchRow} ${column('r', 'archivedAt')} IS NULL AND ${memberMatches}`,
        ],
        teamScope(teamId: string) {
            return sql`SELECT ${grantedId} FROM ${grant} g WHERE ${column('g', 'teamId')} = ${teamId}
                UNION ALL
                SELECT ${grantedId} FROM ${grant} g
                JOIN ${identifier('TeamGroup')} r ON ${column('r', 'id')} = ${column('g', 'teamGroupId')}
                WHERE ${column('r', 'teamId')} = ${teamId}`;
        },
    };
}

type ResourceGrantSqlScope = Parameters<typeof resourceGrantSqlArms>[0];

export function resourceGrantAccessSqlPredicate(input: ResourceGrantSqlScope): ReturnType<typeof prismaRuntime.sql> {
    const { owned, received } = resourceGrantSqlArms(input, true);
    return prismaRuntime.sql`(${owned} OR ${prismaRuntime.join(received.map(arm => prismaRuntime.sql`EXISTS (${arm})`), ' OR ')})`;
}

/** Index-driven recipient roots for resource inventories that also traverse descendants. */
export function resourceGrantReceivedIdsSql(input: ResourceGrantSqlScope): ReturnType<typeof prismaRuntime.sql> {
    return prismaRuntime.join(resourceGrantSqlArms(input, false).received, ' UNION ALL ');
}

/** Uncorrelated principal-index arms for a shared page, with optional Team provenance scope. */
export function resourceGrantSharedPageSqlPredicate(input: ResourceGrantSqlScope & Readonly<{
    sharedWithTeamId?: string;
}>): ReturnType<typeof prismaRuntime.sql> {
    const { owned, resourceId, received, teamScope } = resourceGrantSqlArms(input, false);
    const granted = prismaRuntime.sql`${resourceId} IN (${prismaRuntime.join(received, ' UNION ALL ')})`;
    return input.sharedWithTeamId === undefined
        ? prismaRuntime.sql`NOT (${owned}) AND ${granted}`
        : prismaRuntime.sql`${resourceId} IN (${teamScope(input.sharedWithTeamId)}) AND (${owned} OR ${granted})`;
}

type ResourceGrantContributionFacts = Pick<ResourceGrantAccessFacts, 'accountGrants' | 'teamGrants' | 'groupGrants'>;

function resourceGrantPrincipalContributionsFromFacts(row: ResourceGrantContributionFacts): Readonly<{
    principal: ResourceGrantPrincipalFacts; contribution: ResourceGrantContribution;
}>[] {
    return [
        ...row.accountGrants.map(grant => ({ principal: { kind: 'account' as const, accountId: grant.accountId,
            active: grant.account.status === 'active' }, contribution: { kind: 'account' as const, accountId: grant.accountId, accessLevel: grant.accessLevel } })),
        ...row.teamGrants.map(grant => ({ principal: { kind: 'team' as const, memberships: grant.team.memberships.map(member => ({
            ...member, effective: isEffectiveTeamMembership({ accountStatus: member.account.status,
                membershipStatus: member.status, teamArchivedAt: grant.team.archivedAt }),
        })) }, contribution: { kind: 'team' as const, ...(grant.teamId !== undefined ? { teamId: grant.teamId } : {}), accessLevel: grant.accessLevel } })),
        ...row.groupGrants.map(grant => ({ principal: { kind: 'group' as const, memberships: grant.teamGroup.memberships.map(({ teamMembership: member }) => ({
            accountId: member.accountId, effective: isEffectiveTeamGroupMembership({ accountStatus: member.account.status,
                membershipStatus: member.status, teamArchivedAt: grant.teamGroup.team.archivedAt,
                groupArchivedAt: grant.teamGroup.archivedAt }),
        })) }, contribution: { kind: 'group' as const, ...(grant.teamGroupId !== undefined ? { teamGroupId: grant.teamGroupId } : {}), accessLevel: grant.accessLevel } })),
    ];
}

/** Highest live direct/Team/Group grant, independent of a resource's ownership model. */
export function resolveResourceGrantContributedAccessFromFacts(row: ResourceGrantContributionFacts, actorAccountId: string):
    Readonly<{ level: ResourceCallerAccessV1; matchedGrants: readonly ResourceGrantContribution[] }> | null {
    let level: ResourceCallerAccessV1 | null = null;
    const include = (candidate: ResourceContributedAccessLevelV1) => {
        if (isResourceAccessLevelIncrease(level, candidate)) level = candidate;
    };
    const matchedGrants = resolveResourceGrantMatchedContributionsFromFacts(resourceGrantPrincipalContributionsFromFacts(row), actorAccountId);
    for (const candidate of matchedGrants) include(candidate.accessLevel);
    return level === null ? null : { level, matchedGrants };
}

/** Ownership or the highest live direct/Team/Group grant, independent of key readiness. */
export function resolveResourceGrantAccessFromFacts(row: ResourceGrantAccessFacts, actorAccountId: string): ResourceGrantAccessDecision | null {
    const access = { ownerAccountId: row.ownerAccountId, encryptionMode: row.encryptionMode };
    if (row.ownerAccountId === actorAccountId) return { ...access, level: 'owner', matchedGrants: [] };
    const contributed = resolveResourceGrantContributedAccessFromFacts(row, actorAccountId);
    return contributed ? { ...access, ...contributed } : null;
}

/** Live recipients contributed by grants alone; ownership stays with the resource domain. */
export function resolveResourceGrantContributedAudienceLevelsFromFacts(row: ResourceGrantContributionFacts): ReadonlyMap<string, ResourceCallerAccessV1> {
    const audience = new Map<string, ResourceCallerAccessV1>();
    for (const { principal, contribution } of resourceGrantPrincipalContributionsFromFacts(row)) {
        for (const accountId of iterateResourceGrantPrincipalAccountIdsFromFacts(principal)) {
            if (isResourceAccessLevelIncrease(audience.get(accountId) ?? null, contribution.accessLevel)) {
                audience.set(accountId, contribution.accessLevel);
            }
        }
    }
    return audience;
}

export function resolveResourceGrantAudienceLevelsFromFacts(row: ResourceGrantAccessFacts): ReadonlyMap<string, ResourceCallerAccessV1> {
    const audience = new Map<string, ResourceCallerAccessV1>([[row.ownerAccountId, 'owner']]);
    for (const [accountId, level] of resolveResourceGrantContributedAudienceLevelsFromFacts(row)) {
        if (isResourceAccessLevelIncrease(audience.get(accountId) ?? null, level)) audience.set(accountId, level);
    }
    return audience;
}

export function resolveResourceGrantAudienceFromFacts(row: ResourceGrantAccessFacts): string[] {
    return [...resolveResourceGrantAudienceLevelsFromFacts(row).keys()].sort();
}

/** One membership census for requested Principals; resource ownership is not membership. */
export function resolveResourceGrantPrincipalAudiencesFromFacts(row: ResourceGrantContributionFacts, principals: readonly PrincipalRefV1[]): readonly string[][] {
    const audiences = new Map<string, string[]>();
    for (const grant of resourceGrantPrincipalContributionsFromFacts(row)) {
        const contribution = grant.contribution;
        const id = contribution.kind === 'account' ? contribution.accountId
            : contribution.kind === 'team' ? contribution.teamId : contribution.teamGroupId;
        audiences.set(JSON.stringify([contribution.kind, id]), [...new Set(iterateResourceGrantPrincipalAccountIdsFromFacts(grant.principal))].sort());
    }
    return principals.map(principal => audiences.get(JSON.stringify([principal.kind,
        principal.kind === 'account' ? principal.accountId : principal.kind === 'team' ? principal.teamId : principal.groupId])) ?? []);
}

/** One storage snapshot and one decision per distinct resource in this admission. */
export async function resolveResourceGrantAccessBatchInTx(tx: Tx, adapter: ResourceGrantStorageAdapter,
    input: Readonly<{ resourceIds: readonly string[]; actorAccountId: string }>): Promise<readonly (ResourceGrantAccessDecision | null)[]> {
    const ids = [...new Set(input.resourceIds)];
    if (ids.length === 0) return [];
    const facts = await adapter.readAccessFactsBatchInTx(tx, ids, input.actorAccountId);
    const decisions = new Map(ids.map(id => {
        const row = facts.get(id);
        return [id, row ? resolveResourceGrantAccessFromFacts(row, input.actorAccountId) : null] as const;
    }));
    return input.resourceIds.map(id => decisions.get(id) ?? null);
}

export async function resolveResourceGrantAccessInTx(tx: Tx, adapter: ResourceGrantStorageAdapter,
    input: Readonly<{ resourceId: string; actorAccountId: string }>): Promise<ResourceGrantAccessDecision | null> {
    return (await resolveResourceGrantAccessBatchInTx(tx, adapter, {
        resourceIds: [input.resourceId], actorAccountId: input.actorAccountId,
    }))[0] ?? null;
}

export async function resolveResourceGrantAudienceInTx(tx: Tx, adapter: ResourceGrantStorageAdapter, resourceId: string): Promise<string[]> {
    const row = await adapter.readAccessFactsInTx(tx, resourceId);
    return row ? resolveResourceGrantAudienceFromFacts(row) : [];
}

/** Principals without a stored grant (a preview's audience, a prospective share) as the grants they stand for. */
export async function readResourceGrantPrincipalRowsInTx(tx: Tx, input: Readonly<{
    principals: readonly PrincipalRefV1[]; actorAccountId?: string;
}>) {
    const { select } = resourceGrantCredentialRelationsSelect(input.actorAccountId);
    const accountIds = [...new Set(input.principals.flatMap(principal => principal.kind === 'account'
        && (input.actorAccountId === undefined || principal.accountId === input.actorAccountId) ? [principal.accountId] : []))];
    const teamIds = [...new Set(input.principals.flatMap(principal => principal.kind === 'team' ? [principal.teamId] : []))];
    const groupIds = [...new Set(input.principals.flatMap(principal => principal.kind === 'group' ? [principal.groupId] : []))];
    const [accounts, teams, groups] = await Promise.all([
        Promise.all(portableQueryChunks({ values: accountIds, bindingsPerValue: 1 }).map(ids =>
            tx.account.findMany({ where: { id: { in: [...ids] } }, select: { id: true, status: true } }))).then(rows => rows.flat()),
        Promise.all(portableQueryChunks({ values: teamIds, bindingsPerValue: 1, fixedBindings: input.actorAccountId === undefined ? 0 : 1 }).map(ids =>
            tx.team.findMany({ where: { id: { in: [...ids] } }, select: select.team.select }))).then(rows => rows.flat()),
        Promise.all(portableQueryChunks({ values: groupIds, bindingsPerValue: 1, fixedBindings: input.actorAccountId === undefined ? 0 : 1 }).map(ids =>
            tx.teamGroup.findMany({ where: { id: { in: [...ids] } }, select: { id: true, ...select.teamGroup.select } }))).then(rows => rows.flat()),
    ]);
    const accountsById = new Map(accounts.map(account => [account.id, account]));
    const teamsById = new Map(teams.map(team => [team.id, team]));
    const groupsById = new Map(groups.map(group => [group.id, group]));
    return input.principals.flatMap(principal => {
        const account = principal.kind === 'account' ? accountsById.get(principal.accountId) ?? null : null;
        const team = principal.kind === 'team' ? teamsById.get(principal.teamId) ?? null : null;
        const group = principal.kind === 'group' ? groupsById.get(principal.groupId) : undefined;
        const teamGroup = group && principal.kind === 'group' && group.teamId === principal.teamId ? group : null;
        return account || team || teamGroup ? [{ principalKind: principal.kind, accessLevel: 'view' as const, account, team, teamGroup,
            accountId: account?.id ?? null, teamId: team?.id ?? null, teamGroupId: teamGroup?.id ?? null }] : [];
    });
}

export async function readResourceGrantPrincipalContributionsInTx(tx: Tx,
    input: Parameters<typeof readResourceGrantPrincipalRowsInTx>[1]): Promise<ResourceGrantContributionFacts> {
    return projectResourceGrantRows(await readResourceGrantPrincipalRowsInTx(tx, input));
}

/**
 * For an admitted review, compare audiences through the same effective-membership owner as access. A Team or group
 * counts as it stands, not as its members of today: it is missing until it, or the Team above it, holds the resource,
 * because somebody who joins later gets only what the Team holds.
 */
export async function resolveResourceGrantMissingAudienceInTx(tx: Tx, input: Readonly<{
    coveredAccountIds: readonly string[]; ownerTeamId: string | null; requestedAudience: readonly PrincipalRefV1[];
    held: Readonly<{ teamGrants: readonly Readonly<{ teamId?: string }>[]; groupGrants: readonly Readonly<{ teamGroupId?: string }>[] }>;
}>): Promise<PrincipalRefV1[]> {
    const covered = new Set(input.coveredAccountIds);
    const teamIds = new Set([input.ownerTeamId, ...input.held.teamGrants.map(grant => grant.teamId)]);
    const groupIds = new Set(input.held.groupGrants.map(grant => grant.teamGroupId));
    const requested = await readResourceGrantPrincipalContributionsInTx(tx, { principals: input.requestedAudience });
    const audiences = resolveResourceGrantPrincipalAudiencesFromFacts(requested, input.requestedAudience);
    return input.requestedAudience.filter((principal, index) => audiences[index]!.some(accountId => !covered.has(accountId))
        || (principal.kind !== 'account' && !teamIds.has(principal.teamId)
            && !(principal.kind === 'group' && groupIds.has(principal.groupId))));
}

/** Read prospective grants as one batched audience through the same live membership policy as a stored resource. */
export async function readResourceGrantPrincipalsAudienceInTx(tx: Tx, input: Readonly<{
    ownerAccountId: string | null; principals: readonly PrincipalRefV1[];
}>): Promise<string[]> {
    if (input.principals.length === 0) return input.ownerAccountId === null ? [] : [input.ownerAccountId];
    const facts = await readResourceGrantPrincipalContributionsInTx(tx, input);
    const audience = new Set(resolveResourceGrantContributedAudienceLevelsFromFacts(facts).keys());
    if (input.ownerAccountId !== null) audience.add(input.ownerAccountId);
    return [...audience].sort();
}

/** Read a prospective grant through the same live membership policy as a stored resource. */
export async function readResourceGrantPrincipalAudienceInTx(tx: Tx, input: Readonly<{
    ownerAccountId: string | null; principal: PrincipalRefV1;
}>): Promise<string[]> {
    return readResourceGrantPrincipalsAudienceInTx(tx, {
        ownerAccountId: input.ownerAccountId, principals: [input.principal],
    });
}

/** Admins manage ordinary grants; assigning admin remains an owner operation. */
export function mayManageResourceGrants(access: Pick<ResourceGrantAccess, 'level'>, nextLevel?: ResourceContributedAccessLevelV1): boolean {
    return access.level === 'owner' || (access.level === 'admin' && nextLevel !== 'admin');
}

export type ResourceGrantPrincipalError = 'owner_grant_invalid' | 'subject_not_found' | 'subject_ineligible';

/** Resource wire codes have no self-share code; a self-share is simply not an eligible subject. */
function resourceGrantPrincipalError(error: ShareSubjectError): ResourceGrantPrincipalError {
    return error === 'self_grant_invalid' ? 'subject_ineligible' : error;
}

/** Prospective principals are admitted in a batch before private membership facts are inspected. */
export async function validateResourceGrantPrincipalsInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; ownerAccountId: string | null; principals: readonly PrincipalRefV1[]; hasExistingGrant: boolean;
}>): Promise<ResourceGrantPrincipalError | null> {
    const resolutions = await resolveShareSubjectsInTx(tx, { actorAccountId: input.actorAccountId,
        resourceOwnerAccountId: input.ownerAccountId, subjects: input.principals, hasExistingGrant: input.hasExistingGrant });
    for (const { eligibility } of resolutions) {
        if (!eligibility.ok) return resourceGrantPrincipalError(eligibility.error);
    }
    return null;
}

/** Batched Account form of the one share-eligibility rule, for grant previews. */
export async function validateResourceGrantAccountPrincipalsInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; ownerAccountId: string; accountIds: readonly string[];
}>): Promise<ReadonlyMap<string, ResourceGrantPrincipalError | null>> {
    const resolutions = await resolveShareAccountSubjectsInTx(tx, { actorAccountId: input.actorAccountId,
        resourceOwnerAccountId: input.ownerAccountId, subjectAccountIds: input.accountIds, hasExistingGrant: false });
    return new Map(input.accountIds.map((accountId, index) => {
        const resolution = resolutions[index]!;
        return [accountId, resolution.ok ? null : resourceGrantPrincipalError(resolution.error)];
    }));
}

/** A resource grant writer's subject admission: the one share-eligibility rule; an existing grant stays editable. */
export async function validateResourceGrantPrincipalInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; ownerAccountId: string | null; principal: PrincipalRefV1; hasExistingGrant: boolean;
}>): Promise<ResourceGrantPrincipalError | null> {
    const resolution = await resolveShareSubjectInTx(tx, { actorAccountId: input.actorAccountId,
        resourceOwnerAccountId: input.ownerAccountId, subject: input.principal, hasExistingGrant: input.hasExistingGrant });
    return resolution.ok ? null : resourceGrantPrincipalError(resolution.error);
}

export type ValidatedResourceGrantPrincipal =
    | Readonly<{ ok: true; details: ShareSubjectValidatedDetails }>
    | Readonly<{ ok: false; error: ResourceGrantPrincipalError }>;

/** Same subject admission as `validateResourceGrantPrincipalInTx`, retaining the validated row details. */
export async function resolveValidatedResourceGrantPrincipalInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; ownerAccountId: string; principal: PrincipalRefV1; hasExistingGrant: boolean;
}>): Promise<ValidatedResourceGrantPrincipal> {
    const resolution = await resolveShareSubjectWithDetailsInTx(tx, { actorAccountId: input.actorAccountId,
        resourceOwnerAccountId: input.ownerAccountId, subject: input.principal, hasExistingGrant: input.hasExistingGrant });
    return resolution.ok ? { ok: true, details: resolution.details } : { ok: false, error: resourceGrantPrincipalError(resolution.error) };
}

export interface ResourceStoredRecipientEnvelope {
    encryptedDataKey: Uint8Array;
    recipientContentPublicKeyFingerprint: string;
}

type ResourceRecipientReadAccount = AccountRecipientEnvelopeReadinessRow & Readonly<{ id?: string }>;

function admittedOtherRecipient(account: ResourceRecipientReadAccount, current: CurrentAccountResourceRecipient | undefined) {
    const recipient = current?.recipient;
    return account.encryptionMode === 'e2ee' && recipient?.recipientAccountId === account.id ? recipient : undefined;
}

export type ResourceRecipientEnvelopeUse = 'ordinary_read' | 'current_only';

/** Carry the stored recipient bytes after the resource owner has admitted the caller. */
export function projectResourceRecipientEnvelope(account: ResourceRecipientReadAccount, envelope: ResourceStoredRecipientEnvelope,
    readiness = deriveAccountRecipientEnvelopeReadinessFromRow(account),
    currentRecipient?: CurrentAccountResourceRecipient,
    use: ResourceRecipientEnvelopeUse = 'current_only',
    suite?: 'other'): Uint8Array<ArrayBuffer> | null {
    const tag = readEncryptedDataKeyEnvelopeV1Tag(envelope.encryptedDataKey);
    if (suite === 'other' && tag !== ENCRYPTED_DATA_KEY_OTHER_TAG) return null;
    const recipient = tag === ENCRYPTED_DATA_KEY_OTHER_TAG ? admittedOtherRecipient(account, currentRecipient) : undefined;
    if (recipient && use === 'ordinary_read' && currentRecipient?.signedXWingRecipient.binding.v === 2) {
        // The adapter selected this stored envelope by the admitted Account. The
        // client matches historical custody through its authenticated recovery history.
        return new Uint8Array(envelope.encryptedDataKey);
    }
    const fingerprint = tag === ENCRYPTED_DATA_KEY_OTHER_TAG ? recipient?.bindingFingerprint
        : tag === ENCRYPTED_DATA_KEY_LEGACY_TAG && readiness.status === 'available' ? readiness.binding.contentPublicKeyFingerprint
        : undefined;
    return fingerprint === envelope.recipientContentPublicKeyFingerprint ? new Uint8Array(envelope.encryptedDataKey) : null;
}

/** A receipt or owed census credits only the active suite and exact current recipient. */
export function projectCurrentResourceRecipientEnvelope(account: ResourceRecipientReadAccount, envelope: ResourceStoredRecipientEnvelope,
    readiness = deriveAccountRecipientEnvelopeReadinessFromRow(account),
    currentRecipient?: CurrentAccountResourceRecipient): Uint8Array<ArrayBuffer> | null {
    return projectResourceRecipientEnvelope(account, envelope, readiness, currentRecipient, 'current_only', 'other');
}

type ResourceCensusAccount = Readonly<{
    account: RecipientReadinessRow;
    readiness: AccountRecipientEnvelopeReadiness;
    currentRecipient?: CurrentAccountResourceRecipient;
    sealRecipientRefusal?: AccountResourceRecipientRefusal;
}>;

/** Retain historical read readiness and the current sealing decision independently. */
export function projectResourceCensusAccount(
    account: RecipientReadinessRow,
    admission: AccountResourceRecipientAdmission | undefined,
    readiness = deriveAccountRecipientEnvelopeReadinessFromRow(account),
): ResourceCensusAccount {
    if (!admission) return { account, readiness };
    return admission.status === 'available'
        ? { account, readiness, currentRecipient: admission.value }
        : { account, readiness, sealRecipientRefusal: admission };
}

export function projectResourceCensusContentKey(input: ResourceCensusAccount) {
    return input.sealRecipientRefusal ?? projectRecipientContentKey(input.account, input.readiness);
}

/** Shared content census; optional resource-specific key channels compose this projection. */
type ResourceCensusAccess<OwnerAccountId extends string | null> =
    Pick<ResourceGrantAccess, 'encryptionMode' | 'level'> & Readonly<{ ownerAccountId: OwnerAccountId }>;

export function projectResourceRecipientCensusRow(input: ResourceCensusAccount & Readonly<{
    access: ResourceCensusAccess<string | null>;
    ownerDataEncryptionKey: Uint8Array | null;
    envelope?: ResourceStoredRecipientEnvelope;
}>): ResourceRecipientCensusRowV1 {
    const { access, account, readiness, envelope } = input;
    const e2ee = access.encryptionMode === 'e2ee';
    const currentRecipient = admittedOtherRecipient(account, input.currentRecipient) ? input.currentRecipient : undefined;
    const classicalFingerprint = readiness.status === 'available' ? readiness.binding.contentPublicKeyFingerprint : null;
    const fingerprint = currentRecipient?.recipient.bindingFingerprint ?? (null);
    const ownerEnvelope = account.id === access.ownerAccountId && e2ee ? input.ownerDataEncryptionKey : null;
    const ownerTag = ownerEnvelope && readEncryptedDataKeyEnvelopeV1Tag(ownerEnvelope);
    const prepared = e2ee && envelope ? projectCurrentResourceRecipientEnvelope(account, envelope, readiness, currentRecipient) : null;
    return {
        recipientAccountId: account.id, contentKey: projectResourceCensusContentKey(input),
        ...(currentRecipient ? { signedXWingRecipient: currentRecipient.signedXWingRecipient,
            recipientEd25519Pk: currentRecipient.recipientEd25519Pk } : {}),
        contentPublicKeyFingerprint: fingerprint,
        encryptedDataKey: ownerTag !== null && ownerEnvelope ? privacyKit.encodeBase64(new Uint8Array(ownerEnvelope))
            : prepared ? privacyKit.encodeBase64(prepared) : null,
        // Report only a stored tuple fingerprint for the owner slot. Do not assign a new binding to old bytes.
        recipientContentPublicKeyFingerprint: ownerTag === ENCRYPTED_DATA_KEY_LEGACY_TAG
            ? currentRecipient ? null : classicalFingerprint
            : envelope?.recipientContentPublicKeyFingerprint ?? null,
    };
}

/** Project counts for grants already visible to the caller, without returning recipient keys. */
export async function projectResourceGrantRecipientReadiness<Grant extends Readonly<{ principal: PrincipalRefV1 }>>(
    access: ResourceCensusAccess<string | null>,
    facts: ResourceGrantContributionFacts,
    grants: readonly Grant[],
    readRecipientFacts: (accountIds: readonly string[]) => Promise<Readonly<{
        projectedAccounts: readonly ResourceCensusAccount[];
        envelopes: readonly (ResourceStoredRecipientEnvelope & Readonly<{ recipientAccountId: string }>)[];
    }>>,
): Promise<(Grant & Readonly<{ readiness?: ResourceRecipientReadinessSummaryV1 }>)[]> {
    const mode = access.encryptionMode;
    if (!mode || grants.length === 0) return [...grants];
    const audiences = resolveResourceGrantPrincipalAudiencesFromFacts(facts, grants.map(grant => grant.principal))
        .map(audience => audience.filter(accountId => accountId !== access.ownerAccountId));
    const accountIds = [...new Set(audiences.flat())];
    const recipients = new Map<string, ResourceRecipientCensusRowV1>();
    if (accountIds.length > 0) {
        const { projectedAccounts, envelopes } = await readRecipientFacts(accountIds);
        const byAccount = new Map(envelopes.map(envelope => [envelope.recipientAccountId, envelope]));
        const ownerDataEncryptionKey = new Uint8Array();
        for (const recipient of projectedAccounts) {
            recipients.set(recipient.account.id, projectResourceRecipientCensusRow({ ...recipient, access,
                ownerDataEncryptionKey, envelope: byAccount.get(recipient.account.id) }));
        }
    }
    return grants.map((grant, index) => ({ ...grant, readiness: summarizeResourceRecipientReadinessV1(mode,
        audiences[index]!.flatMap(accountId => {
            const recipient = recipients.get(accountId);
            return recipient ? [recipient] : [];
        })) }));
}

/** Address-free census policy shared by resource-specific response adapters. */
export function projectResourceRecipientCensus<OwnerAccountId extends string | null>(input: Readonly<{
    access: ResourceCensusAccess<OwnerAccountId>;
    ownerDataEncryptionKey: Uint8Array;
    callerDataEncryptionKey: Uint8Array | null;
    accounts: readonly ResourceCensusAccount[];
    envelopes: readonly (ResourceStoredRecipientEnvelope & Readonly<{ recipientAccountId: string }>)[];
}>) {
    const { access } = input;
    if (!access.encryptionMode) return { ok: false, error: 'content_unavailable' } as const;
    const plain = access.encryptionMode === 'plain';
    const sharedKeyBasis = access.ownerAccountId === null ? input.callerDataEncryptionKey : input.ownerDataEncryptionKey;
    const callerKey = plain ? null : access.level === 'owner' ? sharedKeyBasis : input.callerDataEncryptionKey;
    // Historic writes could store opaque bytes. A census can only publish framed key envelopes.
    if (!plain && (!sharedKeyBasis || readEncryptedDataKeyEnvelopeV1Tag(sharedKeyBasis) === null
        || !callerKey || (access.level !== 'owner' && readEncryptedDataKeyEnvelopeV1Tag(callerKey) === null))) {
        return { ok: false, error: 'content_unavailable' } as const;
    }
    const byAccount = new Map(input.envelopes.map(envelope => [envelope.recipientAccountId, envelope]));
    return { ok: true, value: {
        ownerAccountId: access.ownerAccountId, access: access.level, encryptionMode: access.encryptionMode,
        dataEncryptionKey: !plain && sharedKeyBasis ? privacyKit.encodeBase64(new Uint8Array(sharedKeyBasis)) : null,
        callerDataEncryptionKey: callerKey ? privacyKit.encodeBase64(new Uint8Array(callerKey)) : null,
        recipients: input.accounts.map(recipient => projectResourceRecipientCensusRow({
            ...recipient, access, ownerDataEncryptionKey: input.ownerDataEncryptionKey, envelope: byAccount.get(recipient.account.id),
        })),
    } } as const;
}

/** Shared structural framing owner for both first-share and subsequent key commits. */
export function validateResourceRecipientKeyEnvelopes(envelopes: readonly ResourceRecipientKeyEnvelopeInputV1[]): boolean {
    return envelopes.every(envelope => {
        const tag = readEncryptedDataKeyEnvelopeV1Base64Tag(envelope.encryptedDataKey);
        return tag === ENCRYPTED_DATA_KEY_LEGACY_TAG || tag === ENCRYPTED_DATA_KEY_OTHER_TAG;
    });
}

/** Owner-key fence and structural envelope validation precede every resource commit. */
export function validateResourceRecipientEnvelopeCommit(input: Readonly<{
    ownerDataEncryptionKey: Uint8Array;
    expectedDataEncryptionKey: string;
    recipientKeyEnvelopes: readonly ResourceRecipientKeyEnvelopeInputV1[];
}>): 'data_key_changed' | 'invalid_recipient_envelope' | null {
    if (!isDeepStrictEqual(new Uint8Array(input.ownerDataEncryptionKey), privacyKit.decodeBase64(input.expectedDataEncryptionKey))) return 'data_key_changed';
    return validateResourceRecipientKeyEnvelopes(input.recipientKeyEnvelopes) ? null : 'invalid_recipient_envelope';
}

/** Account conversion prepares one complete target key set; the target owner's first-key proof supplies its binding. */
export async function validateResourceAccountEncryptionMigrationKeysInTx(tx: Tx, input: Readonly<{
    ownerAccountId: string;
    toMode: 'plain' | 'e2ee';
    ownerContentPublicKeyFingerprint?: string | null;
    targetRecipient?: VerifiedOtherResourceRecipientV1;
    recipients: readonly ResourceRecipientCensusRowV1[];
    recipientKeyEnvelopes?: readonly ResourceRecipientKeyEnvelopeInputV1[];
}>): Promise<boolean> {
    const envelopes = input.recipientKeyEnvelopes;
    if (!envelopes) return false;
    if (input.toMode === 'plain') return envelopes.length === 0;
    const owner = envelopes.find(envelope => envelope.recipientAccountId === input.ownerAccountId);
    const target = input.targetRecipient;
    const ownerFingerprint = target?.recipientAccountId === input.ownerAccountId ? target.bindingFingerprint : null;
    if (!owner || !ownerFingerprint || owner.recipientContentPublicKeyFingerprint !== ownerFingerprint) return false;
    const audience = input.recipients.filter(recipient => recipient.recipientAccountId !== input.ownerAccountId);
    const current = await readCurrentAccountResourceRecipientsInTx(tx, audience.map(row => row.recipientAccountId));
    const expected = new Map<string, string>([[input.ownerAccountId, ownerFingerprint]]);
    for (const row of audience) {
        const fingerprint = current.get(row.recipientAccountId)?.recipient.bindingFingerprint;
        if (fingerprint) expected.set(row.recipientAccountId, fingerprint);
    }
    if (envelopes.length !== expected.size) return false;
    for (const envelope of envelopes) {
        const tag = readEncryptedDataKeyEnvelopeV1Base64Tag(envelope.encryptedDataKey);
        // An owner may keep their own copy under their own content root, as on a normal save.
        const ownCopy = tag === ENCRYPTED_DATA_KEY_SELF_TAG && envelope.recipientAccountId === input.ownerAccountId;
        if ((tag !== ENCRYPTED_DATA_KEY_OTHER_TAG && !ownCopy)
            || expected.get(envelope.recipientAccountId) !== envelope.recipientContentPublicKeyFingerprint) return false;
        expected.delete(envelope.recipientAccountId);
    }
    return true;
}

export interface ResourceRecipientEnvelopeStorageAdapter<Envelope extends ResourceRecipientKeyEnvelopeInputV1> extends ResourceGrantStorageAdapter {
    writeRecipientEnvelopeInTx(tx: Tx, resourceId: string, envelope: Envelope): Promise<void>;
    publishRecipientsChangedInTx(tx: Tx, resourceId: string, accountIds: readonly string[]): Promise<void>;
}

/** Fenced commits and Account transitions share the same live recipient admission. */
export async function applyResourceRecipientKeyEnvelopesInTx<Envelope extends ResourceRecipientKeyEnvelopeInputV1>(
    tx: Tx, adapter: ResourceRecipientEnvelopeStorageAdapter<Envelope>,
    input: Readonly<{ resourceId: string; recipientKeyEnvelopes: readonly Envelope[];
        /** Only the owner may replace their own wrap; every other caller leaves it out. */
        actorAccountId?: string }>,
): Promise<ResourceRecipientKeyEnvelopeCommitResponseV1> {
    const facts = input.recipientKeyEnvelopes.length ? await adapter.readAccessFactsInTx(tx, input.resourceId) : null;
    return applyAdmittedResourceRecipientKeyEnvelopesInTx(tx, adapter, {
        ...input,
        admittedRecipientAccountIds: new Set(input.recipientKeyEnvelopes.flatMap(({ recipientAccountId }) =>
            facts?.encryptionMode === 'e2ee'
                && (facts.ownerAccountId !== recipientAccountId || facts.ownerAccountId === input.actorAccountId)
                && resolveResourceGrantAccessFromFacts(facts, recipientAccountId) !== null ? [recipientAccountId] : [])),
    });
}

/** Revalidate the exact current recipient binding for the resource owner's admitted audience. */
export async function applyAdmittedResourceRecipientKeyEnvelopesInTx<Envelope extends ResourceRecipientKeyEnvelopeInputV1>(
    tx: Tx, adapter: Pick<ResourceRecipientEnvelopeStorageAdapter<Envelope>, 'writeRecipientEnvelopeInTx'>
        & Partial<Pick<ResourceRecipientEnvelopeStorageAdapter<Envelope>, 'publishRecipientsChangedInTx'>>,
    input: Readonly<{ resourceId: string; recipientKeyEnvelopes: readonly Envelope[]; admittedRecipientAccountIds: ReadonlySet<string> }>,
): Promise<ResourceRecipientKeyEnvelopeCommitResponseV1> {
    const appliedRecipientAccountIds: string[] = [];
    const skippedRecipientAccountIds: string[] = [];
    // Check signed bindings only for the admitted recipients with structurally valid OTHER wraps.
    const tags = new Map(input.recipientKeyEnvelopes.map(envelope => [
        envelope,
        input.admittedRecipientAccountIds.has(envelope.recipientAccountId)
            ? readEncryptedDataKeyEnvelopeV1Base64Tag(envelope.encryptedDataKey) : null,
    ] as const));
    const current = await readCurrentAccountResourceRecipientsInTx(tx, input.recipientKeyEnvelopes
        .filter(envelope => tags.get(envelope) === ENCRYPTED_DATA_KEY_OTHER_TAG)
        .map(envelope => envelope.recipientAccountId));
    for (const envelope of input.recipientKeyEnvelopes) {
        const binding = current.get(envelope.recipientAccountId)?.recipient;
        if (!binding || readResourceRecipientEnvelopeBindingRejectionV1({
            encryptedDataKeyTag: tags.get(envelope) ?? null,
            recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
        }, { tag: ENCRYPTED_DATA_KEY_OTHER_TAG, fingerprint: binding.bindingFingerprint })) {
            skippedRecipientAccountIds.push(envelope.recipientAccountId);
            continue;
        }
        await adapter.writeRecipientEnvelopeInTx(tx, input.resourceId, envelope);
        appliedRecipientAccountIds.push(envelope.recipientAccountId);
    }
    await adapter.publishRecipientsChangedInTx?.(tx, input.resourceId, appliedRecipientAccountIds);
    return { appliedRecipientAccountIds, skippedRecipientAccountIds };
}
