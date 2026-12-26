import { isDeepStrictEqual } from 'node:util';
import { readProjectSourceOwnerContinuityFailureInTx } from './projectSourceOwnerContinuity';
import { createHash } from 'node:crypto';
import { z } from 'zod/mini';
import * as privacyKit from 'privacy-kit';
import { decodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import {
    ProjectSourceGrantV1Schema, ProjectSourceOwnerV1Schema, ProjectSourceV1StoredSchema, PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1,
    ProjectSourcesCreateInputV1Schema, ProjectSourcesReadInputV1Schema,
    ProjectSourcesUpdateInputV1Schema, ProjectSourcesDeleteInputV1Schema, ProjectSourcesListInputV1Schema, ProjectDesignBreakpointsV1Schema,
    type ProjectSourceV1, type ProjectSourceListItemV1, type ProjectSourceOwnerV1, type ProjectSourceGrantV1, type SourceAttachmentV1,
    type ProjectSourceAttachmentIntentV1, type ProjectSourcesFailureV1,
    type ProjectSourcesReadOutputV1, type ProjectSourcesListOutputV1, type ProjectSourcesDeleteOutputV1,
    type ProjectSourcePublicationPatchV1, type ProjectSourceRowChangeHintV1,
} from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { isProjectSourceAttachmentKindV1 } from '@happier-dev/protocol/projects/sources/projectSourceAttachmentAdmissionV1';
import { SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { DeploymentArtifactContentReferenceV1Schema } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import { applyPromptStackIntentV1 } from '@happier-dev/protocol/prompts/library/promptStacksV1';
import { isTeamPrincipalRoleV1 } from '@happier-dev/protocol/teams';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import { resourceTeamShareScopeV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import type { Prisma } from '@prisma/client';
import type { Tx } from '@/storage/inTx';
import { prismaRuntime, getDbProviderFromEnv } from '@/storage/prisma';
import { defaultRepeatKeyExpiresAt, fetchRepeatKey, lockPostgresRepeatKeyInTx, saveRepeatKey } from '@/storage/queue/repeatKey';
import { readTransactionDatabaseTime } from '@/storage/transactionDatabaseTime';
import { resolveAccountDisplayLabelV1 } from '@/app/account/profile/accountDisplayProfile';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { readCachedServerIdentityIdForHotPath } from '@/app/serverIdentity/serverIdentity';
import { markAccountChangesBatch, markAccountsChanged } from '@/app/changes/markAccountChanged';
import { acquireArtifactPublicationLocksInTx, readArtifactForCallerInTx, readArtifactHeaderForCallerInTx } from '@/app/artifacts/artifactAccessService';
import { retireDeploymentPreviewsForSourceReplacementInTx, type DeploymentPreviewRetirementPoolSelections } from '@/app/deployments/deploymentPreviewRetirement';
import {
    resolveTeamActorContextsInTx, qualifyTeamOperationAuthenticationsInTx,
    type TeamOperationAuthenticationContext, type TeamActorContext,
} from '@/app/teams/actorContext';
import { projectSourcePrincipalCanRead, projectSourceAdmitsGroup } from './projectSourcePrincipalAccess';
import { projectSourceRowChangeEntityId, type StoredProjectSourceRowChange } from './projectSourceRowChange';
import { EFFECTIVE_TEAM_MEMBERSHIP_WHERE, isEffectiveTeamMembership } from '@/app/teams/memberships/effectiveMembership';
import { resolveShareAccountSubjectsInTx } from '@/app/teams/shareEligibility';
import {
    resolveEffectiveTeamGroupIdsForAccountInTeamsInTx, EFFECTIVE_TEAM_GROUP_MEMBERSHIP_WHERE,
} from '@/app/teams/groups/effectiveGroupMembership';
import { projectSourceAccessCaptureSql, resolveProjectSourceAccessFromCapture, type ProjectSourceAccessCapture } from './projectSourceReadCapture';
import { lockProjectSourceForDefaultsInTx } from './projectSourceWriteLock';
import { readProjectSourceSessionDefaultsInTx, readProjectSourcesSessionDefaultsInTx, prepareProjectSourceSessionDefaultsInTx } from './projectSourceSessionDefaults';
import { projectSourceListFiltersSql, readProjectSourceAccountReferencesInTx, readScopedTeamProjectSourceCountsInTx, readTeamOwnedProjectSourceIdsInTx, resolveProjectSourceQueryScopeInTx } from './projectSourceQuery';
import { mayPublishProjectSourceDirectArtifact } from './projectSourceContentReferences';

const storedAudience = createStoredReadSchema(z.array(ProjectSourceGrantV1Schema));
// Sources with no additional content settings use the original attachment array representation.
const storedAttachmentSettings = z.strictObject({
    v: z.literal(1), items: z.array(z.unknown()), designBreakpoints: z.optional(ProjectDesignBreakpointsV1Schema),
    telemetryCollectorGrant: z.optional(DeploymentArtifactContentReferenceV1Schema),
});
type Authentication = Partial<TeamOperationAuthenticationContext>;
export type ProjectSourceRow = NonNullable<Awaited<ReturnType<Tx['projectSource']['findUnique']>>>;
type SourceRow = ProjectSourceRow;
// Canonically admitted DTOs contain JSON only; remove optional undefined fields at the DB boundary.
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const unavailable = (): ProjectSourcesFailureV1 & { error: 'source_unavailable' } => ({ ok: false, error: 'source_unavailable' });
const invalid = (): ProjectSourcesFailureV1 & { error: 'source_invalid' } => ({ ok: false, error: 'source_invalid' });
const denied = (): ProjectSourcesFailureV1 & { error: 'source_access_denied' } => ({ ok: false, error: 'source_access_denied' });

function storedSourceAttachments(source: ProjectSourceV1, items = source.attachments ?? []): Prisma.InputJsonValue {
    const { designBreakpoints, telemetryCollectorGrant } = source;
    return json(designBreakpoints || telemetryCollectorGrant ? { v: 1, items, designBreakpoints, telemetryCollectorGrant } : items);
}

export function sourceFromRow(row: SourceRow) {
    const stored = Array.isArray(row.attachments) ? null : storedAttachmentSettings.safeParse(row.attachments);
    return ProjectSourceV1StoredSchema.safeParse({
        id: row.id, revision: row.revision, name: row.name,
        ...(row.repository === null ? {} : { repository: row.repository }),
        ...(row.defaultRef === null ? {} : { defaultRef: row.defaultRef }),
        ...(row.subdir === null ? {} : { subdir: row.subdir }),
        audience: row.audience, owner: row.owner,
        createdByAccountId: row.createdByAccountId, createdAt: row.createdAt.getTime(),
        ...(stored?.success ? { attachments: stored.data.items, designBreakpoints: stored.data.designBreakpoints,
            telemetryCollectorGrant: stored.data.telemetryCollectorGrant } : { attachments: row.attachments }),
    });
}

export function sourceOwner(source: Pick<ProjectSourceV1, 'owner'>): ProjectSourceOwnerV1 {
    return source.owner;
}

function ownerFromRow(row: SourceRow) {
    return ProjectSourceOwnerV1Schema.safeParse(row.owner);
}

/** Current membership and credential owners decide; Home governance never grants Source management. */
export async function resolveProjectSourceAdmissionInTx(tx: Tx, actorAccountId: string, grants: readonly ProjectSourceGrantV1[], authentication: Authentication,
    owners: readonly ProjectSourceOwnerV1[] = [], admittedTeamActors: readonly TeamActorContext[] = [],
    qualifiedTeamIds?: ReadonlySet<string>,
    prior?: ProjectSourceAdmissionFacts,
) {
    const admittedByTeam = new Map(prior?.contexts);
    for (const context of admittedTeamActors) admittedByTeam.set(context.team.id, context);
    const teamIds = [...new Set([...grants.map(grant => grant.principal), ...owners]
        .flatMap(principal => principal.kind === 'account' ? [] : [principal.teamId]))];
    const contexts = new Map(await resolveTeamActorContextsInTx(tx, {
        teamIds: teamIds.filter(teamId => !admittedByTeam.has(teamId)), actorAccountId,
    }));
    for (const teamId of teamIds) {
        const admitted = admittedByTeam.get(teamId);
        if (admitted) contexts.set(teamId, admitted);
    }
    const admittedAccountStatus = admittedTeamActors[0]?.accountStatus ?? contexts.values().next().value?.accountStatus;
    const active = prior?.active ?? ((admittedAccountStatus
        ?? (await tx.account.findUnique({ where: { id: actorAccountId }, select: { status: true } }))?.status) === 'active');
    const unverifiedContexts = [...contexts.values()].filter(context =>
        !qualifiedTeamIds?.has(context.team.id) && !prior?.qualified.has(context.team.id));
    const qualified = new Map(prior?.qualified);
    if (unverifiedContexts.length) {
        for (const [teamId, result] of await qualifyTeamOperationAuthenticationsInTx(tx, {
            contexts: unverifiedContexts, ...authentication,
        })) qualified.set(teamId, result);
    }
    for (const teamId of contexts.keys()) {
        if (qualifiedTeamIds?.has(teamId)) qualified.set(teamId, { ok: true });
    }
    const groupIds = await resolveEffectiveTeamGroupIdsForAccountInTeamsInTx(tx, {
        teamIds: teamIds.filter(teamId => !prior?.contexts.has(teamId)), accountId: actorAccountId,
    });
    const groups = new Map(prior?.groups);
    for (const [teamId, ids] of groupIds) groups.set(teamId, new Set(ids));
    return composeProjectSourceAdmission({ actorAccountId, active, contexts, qualified, groups });
}

type ProjectSourceAdmissionFacts = Readonly<{
    actorAccountId: string;
    active: boolean;
    contexts: ReadonlyMap<string, TeamActorContext>;
    qualified: ReadonlyMap<string, Readonly<{ ok: true }> | Readonly<{ ok: false; error: string }>>;
    groups: ReadonlyMap<string, ReadonlySet<string>>;
}>;

/** The Source policy consumes canonical Team, credential and Group decisions, regardless of the read shape. */
export function composeProjectSourceAdmission(input: ProjectSourceAdmissionFacts) {
    const { actorAccountId, active, contexts, qualified, groups } = input;
    const admittedTeam = (teamId: string) => {
        const context = qualified.get(teamId)?.ok === true ? contexts.get(teamId) : undefined;
        return context?.membership && isEffectiveTeamMembership({ accountStatus: context.accountStatus,
            membershipStatus: context.membership.status, teamArchivedAt: context.team.archivedAt }) ? context : undefined;
    };
    const canManageOwner = (owner: ProjectSourceOwnerV1 | undefined) => active && owner !== undefined
        && (owner.kind === 'account' ? owner.accountId === actorAccountId
            : admittedTeam(owner.teamId)?.teamCapabilities.manageSettings === true);
    const canReadPrincipal = (principal: ProjectSourceGrantV1['principal']) => projectSourcePrincipalCanRead(principal, actorAccountId, teamId => {
        const context = admittedTeam(teamId);
        return context?.membership ? { role: context.membership.role, groupIds: groups.get(teamId) ?? new Set<string>() } : undefined;
    });
    return {
        facts: input,
        active,
        canManageOwner,
        canManage(owner: ProjectSourceOwnerV1, audience: readonly ProjectSourceGrantV1[]) {
            return active && (canManageOwner(owner) || audience.some(({ principal }) => principal.kind !== 'account'
                && admittedTeam(principal.teamId)?.teamCapabilities.manageSettings === true));
        },
        canRead(owner: ProjectSourceOwnerV1 | undefined, audience: readonly ProjectSourceGrantV1[]) {
            return active && ((owner !== undefined && canReadPrincipal(owner)) || audience.some(({ principal }) => canReadPrincipal(principal)));
        },
        canReadAsAccountOrTeamMember(owner: ProjectSourceOwnerV1, audience: readonly ProjectSourceGrantV1[]) {
            return active && [owner, ...audience.map(grant => grant.principal)].some(principal => canReadPrincipal(principal)
                && (principal.kind === 'account' || isTeamPrincipalRoleV1(admittedTeam(principal.teamId)?.membership?.role ?? 'guest')));
        },
        admittedTeam,
        effectivePrincipals(owner: ProjectSourceOwnerV1, audience: readonly ProjectSourceGrantV1[]) {
            if (!active) return [];
            const principals = [owner, ...audience.map(grant => grant.principal)];
            const scopedTeamIds = [...new Set(principals.flatMap(principal => principal.kind === 'account' ? [] : [principal.teamId]))];
            // The batch shares current membership reads, never another Source's scope.
            return [{ kind: 'account' as const, accountId: actorAccountId },
                ...scopedTeamIds.flatMap(teamId => principals.some(principal => principal.kind === 'team' && principal.teamId === teamId)
                    && canReadPrincipal({ kind: 'team', teamId }) ? [{ kind: 'team' as const, teamId }] : []),
                ...scopedTeamIds.flatMap(teamId => admittedTeam(teamId) ? [...(groups.get(teamId) ?? [])]
                    .filter(groupId => projectSourceAdmitsGroup(principals, { teamId, id: groupId }))
                    .map(groupId => ({ kind: 'group' as const, teamId, groupId })) : [])];
        },
    };
}

/** Accounts pass the one share-eligibility rule (Accounts already in the previous audience are existing shares);
 * Team and Group principals additionally need the actor's Team settings authority. */
async function validateAudienceInTx(tx: Tx, actorAccountId: string, audience: readonly ProjectSourceGrantV1[],
    admission: ReturnType<typeof composeProjectSourceAdmission>,
    previousAudience: readonly ProjectSourceGrantV1[] = []): Promise<boolean> {
    if (!admission.active) return false;
    const accountIds = (principals: readonly ProjectSourceGrantV1[]) => principals.flatMap(({ principal }) =>
        principal.kind === 'account' && principal.accountId !== actorAccountId ? [principal.accountId] : []);
    const retained = new Set(accountIds(previousAudience));
    const requested = accountIds(audience);
    const resolutions = [];
    for (const hasExistingGrant of [false, true] as const) {
        resolutions.push(await resolveShareAccountSubjectsInTx(tx, {
            actorAccountId, resourceOwnerAccountId: actorAccountId, hasExistingGrant,
            subjectAccountIds: requested.filter(accountId => retained.has(accountId) === hasExistingGrant),
        }));
    }
    if (!resolutions.flat().every(resolution => resolution.ok)) return false;
    const groups: Extract<ProjectSourceGrantV1['principal'], { kind: 'group' }>[] = [];
    for (const { principal } of audience) {
        if (principal.kind !== 'account') {
            if (admission.admittedTeam(principal.teamId)?.teamCapabilities.manageSettings !== true) return false;
            if (principal.kind === 'group') groups.push(principal);
        }
    }
    const groupIds = [...new Set(groups.map(group => group.groupId))];
    const activeGroups = new Map<string, string>();
    for (const ids of portableQueryChunks({ values: groupIds, bindingsPerValue: 1, fixedBindings: 1 })) {
        const rows = await tx.teamGroup.findMany({ where: { id: { in: [...ids] }, archivedAt: null }, select: { id: true, teamId: true } });
        for (const row of rows) activeGroups.set(row.id, row.teamId);
    }
    return groups.every(group => activeGroups.get(group.groupId) === group.teamId);
}

/** One reader census, with a result for every input (including old/new versions of the same Source).
 * It equals read admission: active Accounts, non-guest Team members, members of granted Groups only.
 * Change notices and E2EE recipient wraps both consume it, so neither reaches someone reads refuse. */
export async function resolveProjectSourceAudienceScopesInTx(
    tx: Tx,
    sources: readonly ProjectSourceV1[],
    options?: Readonly<{ knownActiveAccountIds?: readonly string[] }>,
) {
    const accountIds = new Set<string>();
    const teamIds = new Set<string>();
    const groups = new Map<string, Extract<ProjectSourceGrantV1['principal'], { kind: 'group' }>>();
    for (const source of sources) for (const principal of [sourceOwner(source), ...source.audience.map(grant => grant.principal)]) {
        if (principal.kind === 'account') accountIds.add(principal.accountId);
        else if (principal.kind === 'team') teamIds.add(principal.teamId);
        else groups.set(`${principal.teamId}\u0000${principal.groupId}`, principal);
    }
    const teamAccounts = new Map<string, Set<string>>();
    for (const ids of portableQueryChunks({ values: [...teamIds], bindingsPerValue: 1, fixedBindings: 3 /* two statuses, offset */ })) {
        const members = await tx.teamMembership.findMany({ where: { ...EFFECTIVE_TEAM_MEMBERSHIP_WHERE, teamId: { in: [...ids] } },
            select: { accountId: true, teamId: true, role: true } });
        for (const member of members) {
            if (!isTeamPrincipalRoleV1(member.role)) continue;
            accountIds.add(member.accountId);
            const accounts = teamAccounts.get(member.teamId) ?? new Set<string>();
            accounts.add(member.accountId);
            teamAccounts.set(member.teamId, accounts);
        }
    }
    const groupAccounts = new Map<string, Map<string, boolean>>();
    for (const principals of portableQueryChunks({ values: [...groups.values()], bindingsPerValue: 2,
        fixedBindings: 3 /* two effective-membership statuses and offset */ })) {
        const members = await tx.teamGroupMembership.findMany({ where: { ...EFFECTIVE_TEAM_GROUP_MEMBERSHIP_WHERE,
            OR: principals.map(principal => ({ teamGroupId: principal.groupId, group: { teamId: principal.teamId } })),
        }, select: { teamGroupId: true, group: { select: { teamId: true } }, teamMembership: { select: { accountId: true, role: true } } } });
        for (const member of members) {
            accountIds.add(member.teamMembership.accountId);
            const key = `${member.group.teamId}\u0000${member.teamGroupId}`;
            const accounts = groupAccounts.get(key) ?? new Map<string, boolean>();
            accounts.set(member.teamMembership.accountId, isTeamPrincipalRoleV1(member.teamMembership.role));
            groupAccounts.set(key, accounts);
        }
    }
    const knownActive = options?.knownActiveAccountIds?.length ? new Set(options.knownActiveAccountIds) : undefined;
    const unverifiedAccountIds = knownActive
        ? [...accountIds].filter(id => !knownActive.has(id))
        : [...accountIds];
    const activeAccountIds: string[] = knownActive
        ? [...accountIds].filter(id => knownActive.has(id))
        : [];
    for (const ids of portableQueryChunks({ values: unverifiedAccountIds, bindingsPerValue: 1, fixedBindings: 2 /* status, offset */ })) {
        const active = await tx.account.findMany({ where: { id: { in: [...ids] }, status: 'active' }, select: { id: true } });
        activeAccountIds.push(...active.map(account => account.id));
    }
    const active = new Set(activeAccountIds);
    return sources.map(source => {
        const audience = new Map<string, boolean>();
        for (const principal of [sourceOwner(source), ...source.audience.map(grant => grant.principal)]) {
            if (principal.kind === 'group') {
                const accounts = groupAccounts.get(`${principal.teamId}\u0000${principal.groupId}`);
                for (const [accountId, fullReceiptHistory] of accounts ?? []) {
                    if (active.has(accountId)) audience.set(accountId, audience.get(accountId) === true || fullReceiptHistory);
                }
                continue;
            }
            const accounts = principal.kind === 'account' ? [principal.accountId] : teamAccounts.get(principal.teamId) ?? [];
            for (const accountId of accounts) if (active.has(accountId)) audience.set(accountId, true);
        }
        return [...audience].map(([accountId, fullReceiptHistory]) => ({ accountId, fullReceiptHistory }));
    });
}

export async function resolveProjectSourceAudiencesInTx(
    tx: Tx,
    sources: readonly ProjectSourceV1[],
    options?: Readonly<{ knownActiveAccountIds?: readonly string[] }>,
): Promise<string[][]> {
    return (await resolveProjectSourceAudienceScopesInTx(tx, sources, options)).map(readers => readers.map(reader => reader.accountId));
}

/** Source ownership and explicit grants share one current audience census for Source-owned records. */
export async function resolveProjectSourceAudienceInTx(
    tx: Tx,
    sources: readonly ProjectSourceV1[],
    options?: Readonly<{ knownActiveAccountIds?: readonly string[] }>,
): Promise<string[]> {
    return [...new Set((await resolveProjectSourceAudiencesInTx(tx, sources, options)).flat())];
}

/** Content-free AccountChange invalidation reuses the existing commit-boundary publisher. */
async function publishInTx(tx: Tx, sources: readonly ProjectSourceV1[]): Promise<void> {
    await markAccountsChanged(tx, { accountIds: await resolveProjectSourceAudienceInTx(tx, sources), entityId: PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1 });
}

function sourceTeamPrincipals(source: ProjectSourceV1) {
    return [sourceOwner(source), ...source.audience.map(grant => grant.principal)];
}

function sourceShareScope(source: ProjectSourceV1, teamId: string, groupIds: ReadonlySet<string>) {
    const principals = sourceTeamPrincipals(source);
    return resourceTeamShareScopeV1({
        team: principals.some(principal => principal.kind === 'team' && principal.teamId === teamId),
        group: principals.some(principal => principal.kind === 'group' && principal.teamId === teamId && groupIds.has(principal.groupId)),
    });
}

/** Store an address only. The consuming credential supplies permission for any disclosed facts. */
async function publishSourceRowInTx(tx: Tx, change: StoredProjectSourceRowChange, sources: readonly ProjectSourceV1[]): Promise<void> {
    await markAccountChangesBatch(tx, [{
        accountIds: await resolveProjectSourceAudienceInTx(tx, sources),
        entityId: projectSourceRowChangeEntityId(change),
        hint: change,
        wakeEntityId: PROJECT_SOURCES_ACCOUNT_CHANGE_ENTITY_ID_V1,
    }]);
}

function publishSourceCatalogRowInTx(tx: Tx, source: ProjectSourceV1, previous?: ProjectSourceV1): Promise<void> {
    const sources = previous ? [previous, source] : [source];
    const teamIds = [...new Set(sources.flatMap(row => sourceTeamPrincipals(row)
        .flatMap(principal => principal.kind === 'account' ? [] : [principal.teamId])))];
    return publishSourceRowInTx(tx, { kind: 'catalog', sourceId: source.id, revision: source.revision, teamIds }, sources);
}

export async function readProjectSourceRowChangesInTx(
    tx: Tx,
    actorAccountId: string,
    changes: readonly (StoredProjectSourceRowChange & Readonly<{ cursor: number }>)[],
    authentication: Authentication,
): Promise<ReadonlyMap<number, ProjectSourceRowChangeHintV1>> {
    const affectedTeamIds = [...new Set(changes.flatMap(change => change.kind === 'catalog' ? change.teamIds : []))];
    const teamActors = affectedTeamIds.length === 0 ? [] : [...(await resolveTeamActorContextsInTx(tx, {
        actorAccountId, teamIds: affectedTeamIds,
    })).values()];
    const admitted = await resolveProjectSourcesAccessInTx(tx, actorAccountId, changes.map(change => change.sourceId),
        authentication, { admittedTeamActors: teamActors });
    const counts = await readScopedTeamProjectSourceCountsInTx(tx, {
        actorAccountId, authentication, admittedTeamActors: teamActors.filter(actor => actor.capabilities.viewTeam),
    });
    const hints = new Map<number, ProjectSourceRowChangeHintV1>();
    for (const change of changes) {
        const access = admitted.get(change.sourceId);
        if (access?.ok && access.source.revision !== change.revision) continue;
        if (change.kind === 'metadata') {
            if (!access?.ok) continue;
            const { id, revision, name, defaultRef, subdir } = access.source;
            hints.set(change.cursor, { projectSourceChange: { kind: 'metadata', source: { id, revision, name, defaultRef, subdir } } });
            continue;
        }
        const teams = change.teamIds.flatMap(teamId => {
            const count = counts.get(teamId);
            if (count === undefined || count === null) return [];
            const groupIds = new Set(access?.ok ? access.effectivePrincipals.flatMap(principal =>
                principal.kind === 'group' && principal.teamId === teamId ? [principal.groupId] : []) : []);
            const sharedWithTeamScope = access?.ok ? sourceShareScope(access.source, teamId, groupIds) : undefined;
            return [{ teamId, count, ...(sharedWithTeamScope ? { sharedWithTeamScope } : {}) }];
        });
        if (access?.ok || teams.length > 0) hints.set(change.cursor, { projectSourceChange: {
            kind: 'catalog', ...(access?.ok ? { source: access.source } : {}),
            canManage: access?.ok === true && access.canManage, teams,
        } });
    }
    return hints;
}

/** Remove erased identity data while keeping surviving Source content and references. */
export async function eraseProjectSourceAccountReferencesInTx(tx: Tx, accountId: string,
    retiringSetups: ReadonlyMap<string, string>,
): Promise<void> {
    const affected = await readProjectSourceAccountReferencesInTx(tx, accountId);
    const changed: ProjectSourceV1[] = [];
    const sourceIds = new Set([...affected.map(row => row.id), ...retiringSetups.keys()]);
    for (const ids of portableQueryChunks({ values: [...sourceIds], bindingsPerValue: 1 })) {
        const rows = await tx.projectSource.findMany({ where: { id: { in: [...ids] } } });
        for (const row of rows) {
            const parsed = sourceFromRow(row);
            if (!parsed.success) throw new Error('Invalid Project Source during Account erasure');
            const source = parsed.data;
            const audience = source.audience.filter(({ principal }) => principal.kind !== 'account' || principal.accountId !== accountId);
            const retiringSetup = retiringSetups.get(source.id);
            const attachments = (source.attachments ?? []).filter(attachment =>
                attachment.purpose !== 'setup' || attachment.ref.artifactId !== retiringSetup).map(attachment => {
                if (attachment.purpose !== 'setup' || attachment.publishedBy?.accountId !== accountId) return attachment;
                const { publishedBy: _erased, ...rest } = attachment;
                return rest;
            });
            if (isDeepStrictEqual(audience, source.audience) && isDeepStrictEqual(attachments, source.attachments ?? [])) continue;
            const result = await tx.projectSource.updateMany({ where: { id: source.id, revision: source.revision }, data: {
                audience: json(audience),
                attachments: storedSourceAttachments(source, attachments),
                revision: { increment: 1 },
            } });
            if (result.count !== 1) throw new Error('Project Source changed during Account erasure');
            if (!row.deletedAt) changed.push({ ...source, audience, attachments, revision: source.revision + 1 });
        }
    }
    if (changed.length) await publishInTx(tx, changed);
}

/**
 * A Team that ends takes its Sources along: without it nobody can open, change or delete them. One that is
 * also shared with somebody outside the Team, or that an Environment still stands on, stays.
 */
export async function deleteProjectSourcesOfEndedTeamInTx(tx: Tx, teamId: string): Promise<void> {
    const owned = await readTeamOwnedProjectSourceIdsInTx(tx, teamId);
    for (const ids of portableQueryChunks({ values: owned.map(row => row.id), bindingsPerValue: 1 })) {
        const rows = await tx.projectSource.findMany({ where: { id: { in: [...ids] },
            deploymentEnvironments: { none: {} }, previewEnvironments: { none: {} } } });
        const ended = rows.filter(row => {
            const parsed = sourceFromRow(row);
            return parsed.success && parsed.data.audience.every(({ principal }) => principal.kind !== 'account' && principal.teamId === teamId);
        });
        if (ended.length) await tx.projectSource.deleteMany({ where: { id: { in: ended.map(({ id }) => id) } } });
    }
}

// Internal to this owner. Never part of a Source response or repository row.
const sourceAdmissionBasis = Symbol('sourceAdmissionBasis');

export interface ProjectSourceAccess {
    readonly [sourceAdmissionBasis]: ProjectSourceAdmissionFacts;
    readonly ok: true;
    readonly source: ProjectSourceV1;
    readonly owner: ProjectSourceOwnerV1;
    readonly canManage: boolean;
    readonly canManageOwner: boolean;
    readonly canDeployMember: boolean;
    /** The actor's own identity plus the Source-scoped Teams and Groups it currently belongs to. */
    readonly effectivePrincipals: readonly PrincipalRefV1[];
}
export type ProjectSourceAccessResult = ProjectSourceAccess | Readonly<{ ok: false; failure: ReturnType<typeof unavailable> | ReturnType<typeof invalid> }>;

/** Singleton and set readers share one current Account, Team and credential census. */
async function admitSourceRowsInTx(tx: Tx, actorAccountId: string, rows: readonly SourceRow[], authentication: Authentication,
    options: Readonly<{ admittedTeamActors?: readonly TeamActorContext[]; qualifiedTeamIds?: ReadonlySet<string> }> = {},
) {
    const result = new Map<string, ProjectSourceAccessResult>();
    if (!rows.length) return result;
    const entries = rows.map(row => {
        const audience = storedAudience.safeParse(row.audience);
        const parsedOwner = ownerFromRow(row);
        return { row, grants: audience.success ? audience.data : [], owner: parsedOwner.success ? parsedOwner.data : undefined };
    });
    const admission = await resolveProjectSourceAdmissionInTx(tx, actorAccountId, entries.flatMap(entry => entry.grants), authentication,
        entries.flatMap(entry => entry.owner ? [entry.owner] : []), options.admittedTeamActors, options.qualifiedTeamIds);
    return admitProjectSourceEntries(entries, admission);
}

/** Scalar, portable set and captured PostgreSQL reads evaluate the identical stored Source policy. */
export function admitProjectSourceRows(rows: readonly ProjectSourceRow[], admission: ReturnType<typeof composeProjectSourceAdmission>) {
    const entries = rows.map(row => {
        const audience = storedAudience.safeParse(row.audience);
        const parsedOwner = ownerFromRow(row);
        return { row, grants: audience.success ? audience.data : [], owner: parsedOwner.success ? parsedOwner.data : undefined };
    });
    return admitProjectSourceEntries(entries, admission);
}

function admitProjectSourceEntries(entries: readonly Readonly<{ row: ProjectSourceRow; grants: readonly ProjectSourceGrantV1[];
    owner: ProjectSourceOwnerV1 | undefined }>[], admission: ReturnType<typeof composeProjectSourceAdmission>) {
    const result = new Map<string, ProjectSourceAccessResult>();
    for (const { row, grants, owner } of entries) {
        if (!admission.canRead(owner, grants)) { result.set(row.id, { ok: false, failure: unavailable() }); continue; }
        const parsed = sourceFromRow(row);
        if (!parsed.success) { result.set(row.id, { ok: false, failure: invalid() }); continue; }
        const currentOwner = sourceOwner(parsed.data);
        result.set(row.id, { ok: true, source: projectSourceWithAudienceTeams(parsed.data, admission), owner: currentOwner, canManage: admission.canManage(currentOwner, grants),
            canManageOwner: admission.canManageOwner(currentOwner), canDeployMember: admission.canReadAsAccountOrTeamMember(currentOwner, grants),
            effectivePrincipals: admission.effectivePrincipals(currentOwner, grants), [sourceAdmissionBasis]: admission.facts });
    }
    return result;
}

function projectSourceWithAudienceTeams(source: ProjectSourceV1, admission: ReturnType<typeof composeProjectSourceAdmission>): ProjectSourceV1 {
    const teamIds = new Set([sourceOwner(source), ...source.audience.map(grant => grant.principal)]
        .flatMap(principal => principal.kind === 'account' ? [] : [principal.teamId]));
    const audienceTeams = [...teamIds].flatMap(teamId => {
        const team = admission.admittedTeam(teamId)?.team;
        return team ? [{ teamId: team.id, name: team.name }] : [];
    });
    return { ...source, audienceTeams };
}

export async function resolveProjectSourceAccessInTx(tx: Tx, actorAccountId: string, sourceId: string, authentication: Authentication = {},
    options: Readonly<{ includeDeleted?: boolean }> = {}) {
    const sources = await resolveProjectSourcesAccessInTx(tx, actorAccountId, [sourceId], authentication, options);
    return sources.get(sourceId) ?? { ok: false as const, failure: unavailable() };
}

/** Exact demand only; transport chunks do not repeat the Source policy census. */
export async function resolveProjectSourcesAccessInTx(tx: Tx, actorAccountId: string, sourceIds: readonly string[],
    authentication: Authentication = {},
    options: Readonly<{ includeDeleted?: boolean; admittedTeamActors?: readonly TeamActorContext[]; qualifiedTeamIds?: ReadonlySet<string> }> = {},
): Promise<ReadonlyMap<string, ProjectSourceAccessResult>> {
    if (sourceIds.length === 0) return new Map();
    const provider = getDbProviderFromEnv(process.env, 'postgres');
    if (provider === 'postgres' || provider === 'pglite') {
        const ids = prismaRuntime.sql`SELECT s."id" FROM "ProjectSource" s
            WHERE s."id" IN (SELECT jsonb_array_elements_text(${JSON.stringify([...new Set(sourceIds)])}::jsonb))
            ${options.includeDeleted ? prismaRuntime.empty : prismaRuntime.sql`AND s."deletedAt" IS NULL`}`;
        const rows = await tx.$queryRaw<Array<{ capture: ProjectSourceAccessCapture }>>(prismaRuntime.sql`
            SELECT ${projectSourceAccessCaptureSql({ actorAccountId: prismaRuntime.sql`${actorAccountId}`, sourceIds: ids,
                env: authentication.env })} AS capture`);
        return resolveProjectSourceAccessFromCapture(tx, { actorAccountId, authentication, capture: rows[0]!.capture,
            qualifiedTeamIds: options.qualifiedTeamIds });
    }
    const rows: SourceRow[] = [];
    for (const ids of portableQueryChunks({ values: [...new Set(sourceIds)], bindingsPerValue: 1, fixedBindings: 1 })) {
        rows.push(...await tx.projectSource.findMany({ where: { id: { in: [...ids] }, ...(options.includeDeleted ? {} : { deletedAt: null }) } }));
    }
    return admitSourceRowsInTx(tx, actorAccountId, rows, authentication, options);
}

/** Internal Source facts only; installed consumers separately prove the owner's Machine grant. */
export async function readProjectSourceCustodyInTx(tx: Tx, sourceId: string) {
    return (await readProjectSourcesCustodyInTx(tx, [sourceId], { includeDeleted: true })).get(sourceId) ?? null;
}

/** Exact internal parent facts; this does not grant the caller access to a Source. */
export async function readProjectSourcesCustodyInTx(tx: Tx, sourceIds: readonly string[],
    options: Readonly<{ includeDeleted?: boolean }> = {},
) {
    const result = new Map<string, { source: ProjectSourceV1; owner: ProjectSourceOwnerV1 }>();
    for (const ids of portableQueryChunks({ values: [...new Set(sourceIds)], bindingsPerValue: 1, fixedBindings: 1 })) {
        const rows = await tx.projectSource.findMany({ where: { id: { in: [...ids] }, ...(options.includeDeleted ? {} : { deletedAt: null }) } });
        for (const row of rows) {
            const source = sourceFromRow(row);
            if (source.success) result.set(row.id, { source: source.data, owner: sourceOwner(source.data) });
        }
    }
    return result;
}

/** Internal ownership fact only; this does not admit an Account to the Source. */
export async function readProjectSourceOwnerInTx(tx: Tx, sourceId: string): Promise<ProjectSourceOwnerV1 | null> {
    return (await readProjectSourceCustodyInTx(tx, sourceId))?.owner ?? null;
}

function exactRef(a: SourceAttachmentV1, b: SourceAttachmentV1, serverId: string): boolean {
    if (a.purpose !== b.purpose) return false;
    if (a.purpose === 'context' && b.purpose === 'context') return a.entry.id === b.entry.id;
    if (a.purpose === 'context' || b.purpose === 'context' || a.purpose !== b.purpose) return false;
    return a.ref.artifactId === b.ref.artifactId && a.ref.kind === b.ref.kind
        && (a.ref.serverId ?? serverId) === (b.ref.serverId ?? serverId);
}

async function attachAdmissionInTx(tx: Tx, actorAccountId: string, sourceServerId: string, attachment: SourceAttachmentV1,
    publicationSources: readonly ProjectSourceV1[], authentication: Authentication): Promise<ProjectSourcesFailureV1 | null> {
    if (attachment.purpose === 'context' && attachment.entry.placement !== 'system_append') return invalid();
    const ref = attachment.purpose === 'context' ? attachment.entry.ref : attachment.ref;
    // Qualified foreign refs are admitted by the canonical Account-side Artifact reader, like opaque E2EE kind semantics.
    // This transaction grants no document rights, and a local same-id Artifact is never a substitute for another Home.
    // A device may address this Home by its own name for it while the document carries the Home's lasting one.
    if (ref.serverId !== undefined && ref.serverId !== sourceServerId && ref.serverId !== readCachedServerIdentityIdForHotPath()) return attachment.purpose === 'setup' || attachment.purpose === 'design_system'
        ? { ok: false, error: 'artifact_unavailable' } : null;
    if (attachment.purpose === 'design_system') {
        // The Artifact fence is the first Account admission. The Source update
        // also publishes to the previous and prospective Source recipients.
        const recipients = await resolveProjectSourceAudienceInTx(tx, publicationSources);
        await acquireArtifactPublicationLocksInTx(tx, ref.artifactId, [actorAccountId, ...recipients]);
    }
    const opened = await readArtifactHeaderForCallerInTx(tx, { actorAccountId, artifactId: ref.artifactId,
        ...(authentication.authenticationAuthority ? { authentication: {
            env: authentication.env ?? process.env, authority: authentication.authenticationAuthority,
            authenticationEvidence: authentication.authenticationEvidence, tokenEpoch: authentication.authenticatedTokenEpoch,
        } } : {}),
        ...(attachment.purpose === 'design_system' ? { bodyVersion: attachment.revision.bodyVersion } : {}) });
    if (!opened.ok) return { ok: false, error: 'artifact_unavailable' };
    // Read custody cannot widen another person's executable content through a Source.
    if (attachment.purpose === 'setup' && !mayPublishProjectSourceDirectArtifact(actorAccountId, opened.artifact.ownerAccountId))
        return { ok: false, error: 'artifact_unavailable' };
    if (opened.artifact.encryptionMode === 'plain') {
        const header: unknown = decodePlainArtifactStoredContent(privacyKit.encodeBase64(opened.artifact.header));
        if (!isProjectSourceAttachmentKindV1(attachment.purpose, ref.kind, header)) return { ok: false, error: 'artifact_wrong_kind' };
    }
    // E2EE kind admission belongs to the Account-side Action client; recheck access and mode without opening ciphertext.
    return null;
}

async function applyAttachmentInTx(tx: Tx, actorAccountId: string, serverId: string, source: ProjectSourceV1,
    next: ProjectSourceV1, intent: ProjectSourceAttachmentIntentV1, authentication: Authentication) {
    const attachments = [...(source.attachments ?? [])];
    if (intent.kind === 'attach') {
        const failure = await attachAdmissionInTx(tx, actorAccountId, serverId, intent.attachment, [source, next], authentication);
        if (failure) return { ok: false as const, failure };
        const existing = attachments.find(attachment => exactRef(attachment, intent.attachment, serverId));
        if (existing?.purpose === 'context' && !isDeepStrictEqual(existing, intent.attachment)) return { ok: false as const, failure: invalid() };
        if (intent.attachment.purpose === 'onboarding_task' || intent.attachment.purpose === 'design_system') {
            const selected = intent.attachment;
            const sameSelection = existing && (selected.purpose === 'onboarding_task'
                || (existing.purpose === 'design_system' && isDeepStrictEqual(existing.revision, selected.revision)));
            return { ok: true as const, attachments: sameSelection ? attachments
                : [...attachments.filter(item => item.purpose !== selected.purpose), selected] };
        }
        if (intent.attachment.purpose === 'setup') {
            if (existing?.purpose === 'setup' && isDeepStrictEqual(existing.contentRevision, intent.attachment.contentRevision)) {
                return { ok: true as const, attachments };
            }
            const publisher = await tx.account.findUnique({ where: { id: actorAccountId }, select: { name: true, username: true } });
            const publishedAt = await readTransactionDatabaseTime(tx);
            const publication = { ...intent.attachment, publishedAt: publishedAt.getTime(),
                publishedBy: { accountId: actorAccountId, displayName: publisher ? resolveAccountDisplayLabelV1(publisher) : null } };
            return { ok: true as const, attachments: [...attachments.filter(item => item.purpose !== 'setup'), publication] };
        }
        if (!existing) attachments.push(intent.attachment);
    } else if (intent.kind === 'detach') {
        return { ok: true as const, attachments: attachments.filter(attachment => intent.purpose === 'context'
            ? !(attachment.purpose === 'context' && attachment.entry.id === intent.attachmentId)
            : !(attachment.purpose === intent.purpose
                && attachment.ref.artifactId === intent.ref.artifactId
                && attachment.ref.kind === intent.ref.kind
                && (attachment.ref.serverId ?? serverId) === (intent.ref.serverId ?? serverId))) };
    } else {
        const index = attachments.findIndex(attachment => attachment.purpose === 'context' && attachment.entry.id === intent.attachmentId);
        const attachment = attachments[index];
        if (index < 0 || attachment?.purpose !== 'context') return { ok: false as const, failure: invalid() };
        if (intent.kind === 'budget' || intent.kind === 'set_enabled') {
            const applied = applyPromptStackIntentV1({ promptStack: [attachment.entry] }, intent.kind === 'budget'
                ? { kind: 'set_budget', entryId: intent.attachmentId, maxChars: intent.maxChars }
                : { kind: 'set_enabled', entryId: intent.attachmentId, enabled: intent.enabled });
            if (!applied.ok) return { ok: false as const, failure: invalid() };
            attachments[index] = { ...attachment, entry: applied.row.promptStack[0]! };
        } else {
            if (intent.beforeId === intent.attachmentId) return { ok: true as const, attachments };
            if (intent.beforeId !== null && !attachments.some(item => item.purpose === 'context' && item.entry.id === intent.beforeId)) return { ok: false as const, failure: invalid() };
            attachments.splice(index, 1);
            const destination = intent.beforeId === null ? attachments.length : attachments.findIndex(item => item.purpose === 'context' && item.entry.id === intent.beforeId);
            attachments.splice(destination, 0, attachment);
        }
    }
    return { ok: true as const, attachments };
}

/** The Source owner also admits an intended owner before a Source exists. */
export async function canManageProjectSourceOwnerInTx(tx: Tx, actorAccountId: string, owner: ProjectSourceOwnerV1,
    authentication: Authentication = {}): Promise<boolean> {
    return (await resolveProjectSourceAdmissionInTx(tx, actorAccountId, [], authentication, [owner])).canManageOwner(owner);
}

/** Batch owner-manage check across multiple intended owners in one admission pass. */
export async function canManageProjectSourceOwnersInTx(tx: Tx, actorAccountId: string, owners: readonly ProjectSourceOwnerV1[],
    authentication: Authentication = {}): Promise<boolean> {
    if (owners.length === 0) return true;
    const admission = await resolveProjectSourceAdmissionInTx(tx, actorAccountId, [], authentication, owners);
    return owners.every(owner => admission.canManageOwner(owner));
}

/** Create metadata once per actor's intent; replay reads current admitted state, never duplicates an unavailable row. */
export async function createProjectSourceInTx(tx: Tx, actorAccountId: string, input: unknown, authentication: Authentication = {},
    preparedId?: string): Promise<ProjectSourcesReadOutputV1> {
    const parsed = ProjectSourcesCreateInputV1Schema.safeParse(input);
    if (!parsed.success) return invalid();
    const audience = parsed.data.audience ?? [];
    const owner = parsed.data.owner ?? { kind: 'account' as const, accountId: actorAccountId };
    const requestKey = `projects.sources.create:${actorAccountId}:${parsed.data.requestKey}`;
    await lockPostgresRepeatKeyInTx(tx, requestKey);
    const digestInput: unknown[] = [parsed.data.serverId, parsed.data.name,
        parsed.data.repository ?? null, parsed.data.defaultRef ?? null, parsed.data.subdir ?? null, audience];
    if (owner.kind !== 'account' || owner.accountId !== actorAccountId) digestInput.push(owner);
    const digest = createHash('sha256').update(JSON.stringify(digestInput)).digest('base64url');
    const now = await readTransactionDatabaseTime(tx);
    const recorded = await fetchRepeatKey(tx, requestKey, now);
    if (recorded !== null) {
        const actor = await tx.account.findUnique({ where: { id: actorAccountId }, select: { status: true } });
        if (actor?.status !== 'active') return denied();
        const [recordedDigest, sourceId] = recorded.split(':');
        if (recordedDigest !== digest || !sourceId) return { ok: false, error: 'source_conflict' };
        const replay = await resolveProjectSourceAccessInTx(tx, actorAccountId, sourceId, authentication);
        return replay.ok ? { ok: true, source: replay.source, canManage: replay.canManage, canManageOwner: replay.canManageOwner, canManageSessionDefaults: replay.canManageOwner }
            : { ok: false, error: 'source_conflict' };
    }
    const admission = await resolveProjectSourceAdmissionInTx(tx, actorAccountId, audience, authentication, [owner]);
    if (!admission.canManageOwner(owner) || !await validateAudienceInTx(tx, actorAccountId, audience, admission)) return denied();
    const row = await tx.projectSource.create({ data: { ...(preparedId === undefined ? {} : { id: preparedId }), createdByAccountId: actorAccountId,
        name: parsed.data.name, repository: parsed.data.repository === undefined ? prismaRuntime.DbNull : json(parsed.data.repository),
        owner: json(owner), defaultRef: parsed.data.defaultRef,
        subdir: parsed.data.subdir, audience: json(audience), attachments: [] } });
    const source = sourceFromRow(row);
    if (!source.success) throw new Error('Canonical Source write failed stored admission');
    await saveRepeatKey(tx, requestKey, `${digest}:${row.id}`, defaultRepeatKeyExpiresAt(now));
    await publishSourceCatalogRowInTx(tx, source.data);
    return { ok: true, source: projectSourceWithAudienceTeams(source.data, admission), canManage: true, canManageOwner: true, canManageSessionDefaults: true };
}

/** Read disclosure is admitted from current Account, Team and Group lifetimes. */
export async function readProjectSourceInTx(tx: Tx, actorAccountId: string, input: unknown, authentication: Authentication = {}): Promise<Extract<ProjectSourcesReadOutputV1, { ok: true }> | (ProjectSourcesFailureV1 & { error: 'source_invalid' | 'source_unavailable' })> {
    const parsed = ProjectSourcesReadInputV1Schema.safeParse(input);
    if (!parsed.success) return invalid();
    const loaded = await resolveProjectSourceAccessInTx(tx, actorAccountId, parsed.data.sourceId, authentication);
    if (!loaded.ok) return loaded.failure;
    return projectSourceDetail(loaded, await readProjectSourceSessionDefaultsInTx(tx, loaded.source.id));
}

function projectSourceDetail(loaded: ProjectSourceAccess,
    defaults: Awaited<ReturnType<typeof readProjectSourceSessionDefaultsInTx>>) {
    return defaults.ok ? { ...defaults, source: loaded.source, canManage: loaded.canManage,
        canManageOwner: loaded.canManageOwner, canManageSessionDefaults: loaded.canManageOwner } : defaults;
}

/** Exact per-id results share the same admission and detail projection as a single Source read. */
export async function readProjectSourcesInTx(tx: Tx, actorAccountId: string, sourceIds: readonly string[], authentication: Authentication = {}):
    Promise<ReadonlyArray<{ sourceId: string; result: ProjectSourcesReadOutputV1 }>> {
    const ids = [...new Set(sourceIds)];
    const loaded = await resolveProjectSourcesAccessInTx(tx, actorAccountId, ids, authentication);
    const defaults = await readProjectSourcesSessionDefaultsInTx(tx, ids.filter(id => loaded.get(id)?.ok));
    return ids.map(sourceId => {
        const entry = loaded.get(sourceId);
        const result = !entry ? unavailable() : !entry.ok ? entry.failure
            : projectSourceDetail(entry, defaults.get(sourceId) ?? { ok: true });
        return { sourceId, result };
    });
}

/** Source writes and key preparation admit the same prospective audience and owner. */
export async function prepareProjectSourcePublicationInTx(tx: Tx, actorAccountId: string,
    loaded: ProjectSourceAccess,
    patch: ProjectSourcePublicationPatchV1, authentication: Authentication = {},
): Promise<Readonly<{ ok: true; source: ProjectSourceV1; owner: ProjectSourceOwnerV1; canManage: boolean; canManageOwner: boolean }> | ProjectSourcesFailureV1> {
    if (!loaded.canManage) return denied();
    const source = loaded.source;
    const owner = patch.owner ?? loaded.owner;
    const ownerChanged = !isDeepStrictEqual(owner, loaded.owner);
    if (ownerChanged && (!loaded.canManageOwner || loaded.owner.kind !== 'account' || owner.kind !== 'team')) return denied();
    if (!ownerChanged && patch.audience === undefined) {
        return { ok: true, source, owner, canManage: loaded.canManage, canManageOwner: loaded.canManageOwner };
    }

    const audience = patch.audience ?? source.audience;
    const admission = await resolveProjectSourceAdmissionInTx(tx, actorAccountId, audience, authentication, [owner],
        [], undefined, loaded[sourceAdmissionBasis]);
    const canManageOwner = admission.canManageOwner(owner);
    if (ownerChanged && !canManageOwner) return denied();
    // Repeating the audience as it is gives nobody anything new.
    if (patch.audience && !isDeepStrictEqual(patch.audience, source.audience)
        && !await validateAudienceInTx(tx, actorAccountId, patch.audience, admission, source.audience)) return denied();
    return { ok: true, source: projectSourceWithAudienceTeams({ ...source, owner, audience }, admission), owner,
        canManage: admission.canManage(owner, audience), canManageOwner };
}

function sourceStructure({ name: _name, defaultRef: _defaultRef, subdir: _subdir, ...source }: ProjectSourceV1) {
    return source;
}

/** Revision CAS protects metadata and exact attachment intents, never document rights or bytes. */
export async function updateProjectSourceInTx(tx: Tx, actorAccountId: string, input: unknown, authentication: Authentication = {},
    presetPoolSelectionsByAccount?: DeploymentPreviewRetirementPoolSelections): Promise<ProjectSourcesReadOutputV1> {
    const parsed = ProjectSourcesUpdateInputV1Schema.safeParse(input);
    if (!parsed.success) return invalid();
    const loaded = await resolveProjectSourceAccessInTx(tx, actorAccountId, parsed.data.sourceId, authentication);
    if (!loaded.ok) return loaded.failure;
    if (!loaded.canManage) return denied();
    const source = loaded.source;
    const patch = parsed.data.patch;
    // Project Session defaults belong to the Source owner side (OWNER-RULINGS ~19:15Z); audience admins only read them.
    if (patch.sessionDefaults && !loaded.canManageOwner) return denied();
    // Admitted writers only serialize first leaf insertion; the leaf CAS re-reads under this lock.
    if (patch.sessionDefaults) await lockProjectSourceForDefaultsInTx(tx, source.id);
    const metadataEdit = !patch.sessionDefaults || Object.keys(patch).some(key => key !== 'sessionDefaults');
    if (metadataEdit && source.revision !== parsed.data.expectedRevision) return { ok: false, error: 'source_conflict', current: source };
    const previousDefaults = patch.sessionDefaults ? null : await readProjectSourceSessionDefaultsInTx(tx, source.id);
    if (previousDefaults && !previousDefaults.ok) return previousDefaults;
    const publication = await prepareProjectSourcePublicationInTx(tx, actorAccountId, loaded, patch, authentication);
    if (!publication.ok) return publication;
    const next: ProjectSourceV1 = { ...publication.source, ...(patch.name === undefined ? {} : { name: patch.name }) };
    if (patch.repository !== undefined) { delete next.repository; if (patch.repository !== null) next.repository = patch.repository; }
    if (patch.defaultRef !== undefined) { delete next.defaultRef; if (patch.defaultRef !== null) next.defaultRef = patch.defaultRef; }
    if (patch.subdir !== undefined) { delete next.subdir; if (patch.subdir !== null) next.subdir = patch.subdir; }
    if (patch.designBreakpoints !== undefined) {
        delete next.designBreakpoints;
        if (patch.designBreakpoints !== null) next.designBreakpoints = patch.designBreakpoints;
    }
    if (patch.telemetryCollectorGrant !== undefined) {
        const grant = patch.telemetryCollectorGrant;
        if (grant === null) delete next.telemetryCollectorGrant;
        else {
            const opened = await readArtifactForCallerInTx(tx, { actorAccountId, artifactId: grant.contentArtifactId, projection: 'headers' });
            if (!opened.ok || !mayPublishProjectSourceDirectArtifact(actorAccountId, opened.artifact.ownerAccountId)
                || opened.artifact.encryptionMode !== 'e2ee'
                || opened.artifact.publicAudience !== 'none' || opened.artifact.headerVersion !== grant.contentHeaderVersion
                || opened.artifact.bodyVersion !== grant.contentBodyVersion) return { ok: false, error: 'artifact_unavailable' };
            if (opened.artifact.kind !== 'other' || opened.artifact.kindHint !== SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_KIND_V1) {
                return { ok: false, error: 'artifact_wrong_kind' };
            }
            next.telemetryCollectorGrant = grant;
        }
    }
    if (patch.attachment) {
        const applied = await applyAttachmentInTx(tx, actorAccountId, parsed.data.serverId, source, next, patch.attachment, authentication);
        if (!applied.ok) return applied.failure;
        next.attachments = applied.attachments;
    }
    const changed = !isDeepStrictEqual(source, next);
    const defaults = patch.sessionDefaults ? await prepareProjectSourceSessionDefaultsInTx(tx, {
        sourceId: source.id, patch: patch.sessionDefaults,
        audience: async () => (await resolveProjectSourceAudiencesInTx(tx, [next]))[0] ?? [],
    }) : null;
    if (defaults && !defaults.ok) return defaults;
    if (!changed) {
        if (defaults?.ok && defaults.write) { await defaults.write(); await publishInTx(tx, [source]); }
        const leaf = defaults?.ok ? { ok: true as const, sessionDefaults: defaults.sessionDefaults }
            : previousDefaults!;
        return { ...leaf, source, canManage: loaded.canManage, canManageOwner: loaded.canManageOwner, canManageSessionDefaults: loaded.canManageOwner };
    }
    const nextOwner = sourceOwner(next);
    const ownerChanged = !isDeepStrictEqual(loaded.owner, nextOwner);
    if (ownerChanged) {
        const failure = await readProjectSourceOwnerContinuityFailureInTx(tx, actorAccountId, { source: next, owner: nextOwner });
        if (failure) return { ok: false, error: failure, current: source };
    }
    const result = await tx.projectSource.updateMany({ where: { id: source.id, revision: source.revision }, data: {
        name: next.name, repository: next.repository === undefined ? prismaRuntime.DbNull : json(next.repository),
        owner: json(nextOwner), defaultRef: next.defaultRef ?? null,
        subdir: next.subdir ?? null, audience: json(next.audience),
        attachments: storedSourceAttachments(next),
        ...(changed ? { revision: { increment: 1 } } : {}),
    } });
    if (result.count !== 1) {
        const current = await resolveProjectSourceAccessInTx(tx, actorAccountId, source.id, authentication);
        return current.ok ? { ok: false, error: 'source_conflict', current: current.source } : current.failure;
    }
    if (!isDeepStrictEqual(source.repository, next.repository)) {
        // Cleanup refusal must unwind this CAS, not commit a partial replacement.
        await retireDeploymentPreviewsForSourceReplacementInTx(tx, { projectSourceId: source.id,
            ...(presetPoolSelectionsByAccount ? { presetPoolSelectionsByAccount } : {}) });
    }
    if (changed) {
        const metadataOnly = !defaults?.write && isDeepStrictEqual(sourceStructure(source), sourceStructure(next));
        next.revision++;
        if (metadataOnly) await publishSourceRowInTx(tx, { kind: 'metadata', sourceId: next.id, revision: next.revision }, [next]);
        else if (!defaults?.write && (ownerChanged || !isDeepStrictEqual(source.audience, next.audience))) {
            await publishSourceCatalogRowInTx(tx, next, source);
        } else await publishInTx(tx, [source, next]);
    }
    if (defaults?.ok && defaults.write) await defaults.write();
    const leaf = defaults?.ok ? { ok: true as const, sessionDefaults: defaults.sessionDefaults }
        : previousDefaults!;
    return { ...leaf, source: next, canManage: publication.canManage, canManageOwner: publication.canManageOwner, canManageSessionDefaults: publication.canManageOwner };
}

/** Tombstone metadata uniformly; retained Environment and receipt references keep their identity. */
export async function deleteProjectSourceInTx(tx: Tx, actorAccountId: string, input: unknown, authentication: Authentication = {}): Promise<Extract<ProjectSourcesDeleteOutputV1, { ok: true }> | (ProjectSourcesFailureV1 & { error: 'source_invalid' | 'source_unavailable' | 'source_access_denied' | 'source_conflict' })> {
    const parsed = ProjectSourcesDeleteInputV1Schema.safeParse(input);
    if (!parsed.success) return invalid();
    const loaded = await resolveProjectSourceAccessInTx(tx, actorAccountId, parsed.data.sourceId, authentication);
    if (!loaded.ok) return loaded.failure;
    if (!loaded.canManage) return denied();
    if (loaded.source.revision !== parsed.data.expectedRevision) return { ok: false, error: 'source_conflict', current: loaded.source };
    const result = await tx.projectSource.updateMany({ where: { id: loaded.source.id, revision: parsed.data.expectedRevision, deletedAt: null },
        data: { deletedAt: await readTransactionDatabaseTime(tx) } });
    if (result.count !== 1) {
        const current = await resolveProjectSourceAccessInTx(tx, actorAccountId, loaded.source.id, authentication);
        return current.ok ? { ok: false, error: 'source_conflict', current: current.source } : current.failure;
    }
    await publishInTx(tx, [loaded.source]);
    return { ok: true, sourceId: loaded.source.id, revision: loaded.source.revision };
}

/** Search and coverage are over admitted metadata, not an unfiltered database page. */
export async function listProjectSourcesInTx(tx: Tx, actorAccountId: string, input: unknown, authentication: Authentication = {}): Promise<ProjectSourcesListOutputV1> {
    const parsed = ProjectSourcesListInputV1Schema.safeParse(input);
    if (!parsed.success) return invalid();
    const scope = await resolveProjectSourceQueryScopeInTx(tx, { actorAccountId, sharedWithTeamId: parsed.data.sharedWithTeamId, authentication });
    if (!scope.ok) return scope;
    const table = prismaRuntime.raw(getDbProviderFromEnv(process.env, 'postgres') === 'mysql' ? '`ProjectSource`' : '"ProjectSource"');
    const limit = parsed.data.limit === undefined ? prismaRuntime.empty : prismaRuntime.sql`LIMIT ${parsed.data.limit + 1}`;
    const candidates = await tx.$queryRaw<SourceRow[]>(prismaRuntime.sql`SELECT s.* FROM ${table} s
        WHERE ${scope.where} AND ${projectSourceListFiltersSql(parsed.data)} ORDER BY s.id ASC ${limit}`);
    const complete = parsed.data.limit === undefined || candidates.length <= parsed.data.limit;
    const rows = complete ? candidates : candidates.slice(0, parsed.data.limit);
    const sources: ProjectSourceListItemV1[] = [];
    for (const row of rows) {
        const source = sourceFromRow(row);
        if (!source.success) return invalid();
        const teamId = parsed.data.sharedWithTeamId;
        const sharedWithTeamScope = teamId ? sourceShareScope(source.data, teamId, scope.sharedWithTeamGroupIds) : undefined;
        sources.push({ ...source.data, ...(sharedWithTeamScope ? { sharedWithTeamScope } : {}) });
    }
    return { ok: true, sources, coverage: { complete, nextCursor: complete ? null : sources.at(-1)?.id ?? null } };
}
