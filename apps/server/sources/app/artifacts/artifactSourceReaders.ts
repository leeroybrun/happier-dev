import type { ResourceAccessLevelV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { projectResourceGrantRows } from '@/app/teams/resourceGrantAccess';
import { DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1,
    DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol';
import type { AccountStatus } from '@/storage/enums.generated';
import type { Tx } from '@/storage/inTx';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { isProjectSourceContentStoredKind, projectSourceContentTeamCustodyLevels,
    readProjectSourceContentReferencesInTx, projectSourceDirectContentReference, isProjectSourceDirectContentKind,
    mayPublishProjectSourceDirectArtifact } from '@/app/projects/sources/projectSourceContentReferences';
import { resolveResourceGrantAudienceFromFacts, resourceGrantRelationsSelect } from '@/app/teams/resourceGrantAccess';
import { artifactVisibleWhere } from './artifactClassification';
import { isHostedDeploymentArtifactStoredKind, isPlainArtifactDataKeyBytes } from './artifactStoredContent';
import { artifactGrantFacts, resolveArtifactAccessFromFacts, withArtifactFoldersInTx, type StoredArtifactAccessFacts, type StoredArtifactAudienceFacts } from './artifactGrantStorageAdapter';
import type { ProjectSourceOwnerV1, ProjectSourcePublicationPatchV1, ProjectSourceV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import type { ProjectSourceContentReference } from '@/app/projects/sources/projectSourceContentReferences';
import { qualifyTeamOperationAuthenticationsInTx, resolveTeamActorContextsInTx,
    type TeamOperationAuthenticationContext } from '@/app/teams/actorContext';

type ArtifactIdentity = StoredArtifactAccessFacts;

export interface ArtifactSourceReader {
    readonly accountId: string;
    readonly account: Readonly<{ status: AccountStatus }>;
}

/**
 * Canonical predicate for TargetLink Artifact custody grants (owner-Team admin custody,
 * owner-Account admin custody, or team-policy required grants). Excluded from Link View
 * grantee discovery and preserved in place during Link grant migration.
 */
export function isDeploymentTargetLinkCustodyGrant(
    grant: Readonly<{
        principalKind: string;
        accountId?: string | null;
        teamId?: string | null;
        accessLevel: string;
        requiredByTeamPolicy?: boolean;
    }>,
    owner: ProjectSourceOwnerV1,
): boolean {
    return grant.requiredByTeamPolicy === true
        || (owner.kind === 'team' && grant.principalKind === 'team' && grant.teamId === owner.teamId && grant.accessLevel === 'admin')
        || (owner.kind === 'account' && grant.principalKind === 'account' && grant.accountId === owner.accountId && grant.accessLevel === 'admin');
}

/**
 * Resolve Link View grantees across each Link's lineage (both current head and any retained
 * ancestors) so migrated head grants cover historical receipts and clean revocation on the head
 * removes access across the whole lineage.
 * Custody grants (owner-Team admin, owner-Account admin, team-policy required) are excluded,
 * and Team/Group grants enforce Team sign-in qualification when caller authentication is supplied.
 */
async function readReceiptLinkGranteesWithEnvironmentsInTx(tx: Tx,
    input: Readonly<{ linkIds: readonly string[] } | { environmentId: string } | { environmentIds: readonly string[] }>,
    actorAccountId?: string,
    authentication?: Partial<TeamOperationAuthenticationContext>,
): Promise<Readonly<{
    byLink: Map<string, ReadonlySet<string>>;
    byEnvironment: Map<string, Map<string, ReadonlySet<string>>>;
}>> {
    const byLink = new Map<string, ReadonlySet<string>>();
    const byEnvironment = new Map<string, Map<string, ReadonlySet<string>>>();
    const select = { id: true, environmentId: true, predecessorTargetLinkId: true,
        environment: { select: { projectSourceId: true } } } as const;
    let envIds: string[];
    let requestedLinkIds: Set<string> | null = null;
    if ('environmentId' in input) {
        envIds = [input.environmentId];
    } else if ('environmentIds' in input) {
        envIds = [...new Set(input.environmentIds)];
    } else {
        const uniqueLinkIds = [...new Set(input.linkIds)];
        if (uniqueLinkIds.length === 0) return { byLink, byEnvironment };
        requestedLinkIds = new Set(uniqueLinkIds);
        const seedEnvIds = new Set<string>();
        for (const ids of portableQueryChunks({ values: uniqueLinkIds, bindingsPerValue: 1 })) {
            const rows = await tx.deploymentTargetLink.findMany({ where: { id: { in: [...ids] } }, select: { id: true, environmentId: true } });
            for (const row of rows) seedEnvIds.add(row.environmentId);
        }
        envIds = [...seedEnvIds];
    }
    if (envIds.length === 0) return { byLink, byEnvironment };

    const allLinks: Array<{ id: string; environmentId: string; predecessorTargetLinkId: string | null; environment: { projectSourceId: string } }> = [];
    for (const ids of portableQueryChunks({ values: envIds, bindingsPerValue: 1 })) {
        allLinks.push(...await tx.deploymentTargetLink.findMany({ where: { environmentId: { in: [...ids] } }, select }));
    }
    if (allLinks.length === 0) return { byLink, byEnvironment };

    const linkById = new Map(allLinks.map(link => [link.id, link]));
    const successorsOf = new Map<string, string[]>();
    for (const link of allLinks) {
        if (!link.predecessorTargetLinkId) continue;
        const predecessor = linkById.get(link.predecessorTargetLinkId);
        if (predecessor?.environmentId !== link.environmentId) continue;
        const list = successorsOf.get(predecessor.id);
        if (list) list.push(link.id);
        else successorsOf.set(predecessor.id, [link.id]);
    }

    const collectLineage = (startId: string): ReadonlySet<string> => {
        const start = linkById.get(startId);
        if (!start) return new Set();
        const lineage = new Set<string>([startId]);
        let currentPredecessor = start.predecessorTargetLinkId;
        while (currentPredecessor && !lineage.has(currentPredecessor)) {
            const pred = linkById.get(currentPredecessor);
            if (!pred || pred.environmentId !== start.environmentId) break;
            lineage.add(pred.id);
            currentPredecessor = pred.predecessorTargetLinkId;
        }
        const queue = [startId];
        while (queue.length > 0) {
            const current = queue.pop()!;
            for (const nextId of successorsOf.get(current) ?? []) {
                if (!lineage.has(nextId)) {
                    lineage.add(nextId);
                    queue.push(nextId);
                }
            }
        }
        return lineage;
    };

    const targetLinks = requestedLinkIds
        ? allLinks.filter(link => requestedLinkIds!.has(link.id))
        : allLinks;
    const lineageByLink = new Map<string, ReadonlySet<string>>();
    const neededDirectIds = new Set<string>();
    for (const link of targetLinks) {
        let lineage = lineageByLink.get(link.id);
        if (!lineage) {
            lineage = collectLineage(link.id);
            lineageByLink.set(link.id, lineage);
            // In a non-branching chain/cycle within one environment, every node in the lineage
            // reaches the exact same ancestor+descendant set, so compute and share it once in O(L).
            let isLinearChain = true;
            for (const memberId of lineage) {
                if ((successorsOf.get(memberId)?.length ?? 0) > 1) {
                    isLinearChain = false;
                    break;
                }
            }
            if (isLinearChain) {
                for (const memberId of lineage) lineageByLink.set(memberId, lineage);
            }
        }
        for (const id of lineage) neededDirectIds.add(id);
    }

    const { readProjectSourcesCustodyInTx } = await import('@/app/projects/sources/projectSourceService');
    const sourceIds = [...new Set([...neededDirectIds].flatMap(id => {
        const link = linkById.get(id);
        return link ? [link.environment.projectSourceId] : [];
    }))];
    const custodies = sourceIds.length
        ? await readProjectSourcesCustodyInTx(tx, sourceIds, { includeDeleted: true })
        : new Map<string, Readonly<{ source: ProjectSourceV1; owner: ProjectSourceOwnerV1 }>>();

    const baseGrantSelect = resourceGrantRelationsSelect(actorAccountId);
    const grantSelect = {
        grants: {
            ...baseGrantSelect.grants,
            select: {
                ...baseGrantSelect.grants.select,
                requiredByTeamPolicy: true,
                teamGroup: {
                    select: {
                        ...baseGrantSelect.grants.select.teamGroup.select,
                        teamId: true,
                    },
                },
            },
        },
    } as const;

    const readDirectLinks = (ids: readonly string[]) => tx.deploymentTargetLink.findMany({
        where: { id: { in: [...ids] }, contentArtifact: { ...artifactVisibleWhere, kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1 } },
        select: {
            id: true,
            environmentId: true,
            environment: { select: { projectSourceId: true } },
            contentArtifact: {
                select: {
                    id: true, kind: true, accountId: true, sharedFolderId: true, ...grantSelect,
                    _count: { select: { deploymentTargetLinks: true } },
                },
            },
        },
    });
    type DirectLinkArtifact = NonNullable<Awaited<ReturnType<typeof readDirectLinks>>[number]['contentArtifact']>;
    const fetchedRows: Array<{
        id: string;
        environmentId: string;
        projectSourceId: string;
        contentArtifact: Omit<DirectLinkArtifact, 'accountId'> & { accountId: string };
    }> = [];
    for (const ids of portableQueryChunks({ values: [...neededDirectIds], bindingsPerValue: 1, fixedBindings: 6 })) {
        for (const row of await readDirectLinks(ids)) {
            const artifact = row.contentArtifact;
            // Link custody is Account-owned; a Team-owned Artifact adds no Link readers.
            if (!artifact || artifact._count.deploymentTargetLinks !== 1 || artifact.accountId === null) continue;
            fetchedRows.push({
                id: row.id,
                environmentId: row.environmentId,
                projectSourceId: row.environment.projectSourceId,
                contentArtifact: { ...artifact, accountId: artifact.accountId },
            });
        }
    }

    // Filter direct custody first. Inherited access supplies ordinary Link View rights.
    const linksWithFolders = await withArtifactFoldersInTx(tx, fetchedRows.map(row => row.contentArtifact), actorAccountId);
    const artifactById = new Map(linksWithFolders.map(artifact => [artifact.id, artifact]));
    const nonCustodyByLink = fetchedRows.flatMap(row => {
        const custody = custodies.get(row.projectSourceId);
        const artifact = artifactById.get(row.contentArtifact.id);
        if (!custody || !artifact) return [];
        return [{ row, artifact, grants: artifact.grants.filter(grant => !isDeploymentTargetLinkCustodyGrant(grant, custody.owner)) }];
    });

    let qualifiedTeams: ReadonlyMap<string, Readonly<{ ok: true }> | Readonly<{ ok: false; error: string }>> | undefined;
    if (actorAccountId !== undefined && authentication !== undefined) {
        const teamIds = [...new Set(nonCustodyByLink.flatMap(({ artifact, grants }) =>
            [...grants, ...(artifact.folderPath?.flatMap(folder => folder.grants) ?? [])].flatMap(grant => {
                if (grant.principalKind === 'team' && grant.teamId) return [grant.teamId];
                if (grant.principalKind === 'group' && grant.teamGroup?.teamId) return [grant.teamGroup.teamId];
                return [];
            })))];
        if (teamIds.length > 0) {
            const contexts = await resolveTeamActorContextsInTx(tx, { teamIds, actorAccountId });
            qualifiedTeams = await qualifyTeamOperationAuthenticationsInTx(tx, {
                contexts: [...contexts.values()],
                ...authentication,
            });
        }
    }

    const direct = new Map<string, Readonly<{ environmentId: string; audience: ReadonlySet<string> }>>();
    for (const { row, artifact, grants } of nonCustodyByLink) {
        const qualifies = (grant: { principalKind: string; teamId: string | null; teamGroup: { teamId: string } | null }) => {
            if (qualifiedTeams === undefined) return true;
            if (grant.principalKind === 'team') return grant.teamId !== null && qualifiedTeams.get(grant.teamId)?.ok === true;
            if (grant.principalKind === 'group') return grant.teamGroup !== null && qualifiedTeams.get(grant.teamGroup.teamId)?.ok === true;
            return true;
        };
        const [folder, ...ancestors] = artifact.folderPath ?? [];
        const qualifyFolder = (row: NonNullable<typeof folder>) => ({ ...row, grants: row.grants.filter(qualifies) });
        const audience = new Set(resolveResourceGrantAudienceFromFacts(artifactGrantFacts({
            ...artifact,
            folderPath: folder ? [qualifyFolder(folder), ...ancestors.map(qualifyFolder)] : undefined,
            grants: grants.filter(qualifies), sourceReaderAccounts: [],
        })));
        audience.delete(row.contentArtifact.accountId);
        direct.set(row.id, { environmentId: row.environmentId, audience });
    }

    const audienceByLineage = new Map<ReadonlySet<string>, ReadonlySet<string>>();
    for (const link of targetLinks) {
        const lineage = lineageByLink.get(link.id);
        let audience = lineage ? audienceByLineage.get(lineage) : undefined;
        if (!audience) {
            const collected = new Set<string>();
            for (const id of lineage ?? []) {
                const grant = direct.get(id);
                if (grant?.environmentId === link.environmentId) {
                    for (const accountId of grant.audience) collected.add(accountId);
                }
            }
            audience = collected;
            if (lineage) audienceByLineage.set(lineage, audience);
        }
        byLink.set(link.id, audience);
        let envMap = byEnvironment.get(link.environmentId);
        if (!envMap) {
            envMap = new Map();
            byEnvironment.set(link.environmentId, envMap);
        }
        envMap.set(link.id, audience);
    }
    return { byLink, byEnvironment };
}

/** A live Link grant extends to receipts of that Link and its lineage. */
export async function readReceiptLinkGranteesInTx(tx: Tx,
    input: Readonly<{ linkIds: readonly string[] } | { environmentId: string }>, actorAccountId?: string,
    authentication?: Partial<TeamOperationAuthenticationContext>,
) {
    return (await readReceiptLinkGranteesWithEnvironmentsInTx(tx, input, actorAccountId, authentication)).byLink;
}

/** Batch Environment-scoped Link grantees for Environment list admission (never for Environment artifact decrypt access). */
export async function readEnvironmentReceiptLinkGranteesInTx(tx: Tx,
    environmentIds: readonly string[], actorAccountId?: string,
    authentication?: Partial<TeamOperationAuthenticationContext>,
): Promise<Map<string, Map<string, ReadonlySet<string>>>> {
    return (await readReceiptLinkGranteesWithEnvironmentsInTx(tx, { environmentIds }, actorAccountId, authentication)).byEnvironment;
}

export async function hasReceiptLinkGrantInTx(tx: Tx, linkId: string, accountId: string,
    authentication?: Partial<TeamOperationAuthenticationContext>,
): Promise<boolean> {
    return (await readReceiptLinkGranteesInTx(tx, { linkIds: [linkId] }, accountId, authentication)).get(linkId)?.has(accountId) === true;
}

/** Actual Source content references confer read access only while their owning custody holds. */
export function projectArtifactSourceReadersFromFacts<T extends Readonly<{ accountId: string }>>(input: Readonly<{
    artifact: Pick<StoredArtifactAccessFacts, 'id' | 'kind' | 'accountId'> & Readonly<{
        grants: readonly Readonly<{ principalKind: string; accountId: string | null; teamId: string | null;
            teamGroupId: string | null; accessLevel: ResourceAccessLevelV1;
            team?: Readonly<{ archivedAt: unknown }> | null }>[];
    }>;
    reference: Pick<ProjectSourceContentReference, 'projectSourceId' | 'contentArtifactId' | 'expectedStoredKind'>;
    admittedSource: Readonly<{ source: Readonly<{ id: string }>; owner: ProjectSourceOwnerV1 }>;
    readers: readonly T[];
}>): readonly T[] {
    const { artifact, reference, admittedSource: { source, owner } } = input;
    if (source.id !== reference.projectSourceId || artifact.id !== reference.contentArtifactId
        || artifact.kind !== reference.expectedStoredKind || !isProjectSourceContentStoredKind(artifact.kind)) return [];
    const grants = projectResourceGrantRows(artifact.grants);
    // The attachment writer admits direct content's protected parent relation.
    const controls = isProjectSourceDirectContentKind(artifact.kind) || (owner.kind === 'team' ? grants.teamGrants.some(grant => grant.teamId === owner.teamId
        && projectSourceContentTeamCustodyLevels(reference.expectedStoredKind).includes(grant.accessLevel)
        && grant.team.archivedAt === null)
        : owner.accountId === artifact.accountId || reference.expectedStoredKind === DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1
            && grants.accountGrants.some(grant => grant.accountId === owner.accountId && grant.accessLevel === 'admin'));
    return controls ? input.readers : [];
}

/** Source supplies read access only to its actual, privately held deployment content. */
export async function withArtifactSourceReadersInTx<T extends StoredArtifactAudienceFacts & { dataEncryptionKey?: Uint8Array }>(tx: Tx, rows: readonly T[], actorAccountId?: string,
    projectSourceId?: string,
) {
    // For direct readers, only Home disclosure needs a reverse reference. The stored
    // plain marker and author survive controller reassignment on an encrypted Account.
    const hostedCandidates = new Set<string>();
    const needsSourceAudience = new Set<string>();
    const content = rows.filter(row => {
        if (isProjectSourceDirectContentKind(row.kind) || !isProjectSourceContentStoredKind(row.kind)) return false;
        const hostedCandidate = row.account?.encryptionMode === 'e2ee' && row.dataEncryptionKey !== undefined
            && isHostedDeploymentArtifactStoredKind(row.kind)
            && isPlainArtifactDataKeyBytes(row.dataEncryptionKey);
        if (hostedCandidate) hostedCandidates.add(row.id);
        const direct = actorAccountId !== undefined
            && resolveArtifactAccessFromFacts({ ...row, sourceReaderAccounts: [] }, actorAccountId);
        if (!direct) needsSourceAudience.add(row.id);
        return hostedCandidate || !direct;
    });
    const hosted = new Set<string>();
    const readersByArtifact = new Map<string, ArtifactSourceReader[]>();
    const selectedReferences = new Map<string, ProjectSourceContentReference>();
    if (content.length) {
        const { readProjectSourcesCustodyInTx, resolveProjectSourcesAccessInTx, resolveProjectSourceAudienceScopesInTx }
            = await import('@/app/projects/sources/projectSourceService');
        const byId = new Map(content.map(row => [row.id, row]));
        const idsByKind = new Map<string, string[]>();
        for (const { id, kind } of content) {
            if (kind === null) continue;
            const ids = idsByKind.get(kind);
            if (ids) ids.push(id);
            else idsByKind.set(kind, [id]);
        }
        const relatedContent: ProjectSourceContentReference[] = [];
        for (const [storedKind, artifactIds] of idsByKind) {
            relatedContent.push(...await readProjectSourceContentReferencesInTx(tx, { artifactIds, storedKind }));
        }
        const references = relatedContent.filter(reference => {
            const id = reference.contentArtifactId;
            if (hostedCandidates.has(id) && reference.hostedDeploymentAuthorAccountId === byId.get(id)?.accountId) hosted.add(id);
            return needsSourceAudience.has(id);
        });
        const sourceIds = [...new Set(references.map(reference => reference.projectSourceId))];
        const admitted = actorAccountId === undefined ? undefined : await resolveProjectSourcesAccessInTx(tx, actorAccountId, sourceIds);
        const admittedSources = admitted === undefined ? undefined
            : new Map([...admitted].flatMap(([id, admission]) => admission.ok ? [[id, admission] as const] : []));
        const missingCustodySourceIds = admittedSources === undefined
            ? sourceIds
            : sourceIds.filter(id => !admittedSources.has(id));
        const extraCustody = missingCustodySourceIds.length
            ? await readProjectSourcesCustodyInTx(tx, missingCustodySourceIds)
            : new Map<string, Readonly<{ source: ProjectSourceV1; owner: ProjectSourceOwnerV1 }>>();
        const sources = new Map<string, Readonly<{ source: ProjectSourceV1; owner: ProjectSourceOwnerV1 }>>();
        if (admittedSources) for (const [id, admission] of admittedSources) sources.set(id, admission);
        for (const [id, custody] of extraCustody) sources.set(id, custody);
        const sourceValues = [...sources.values()];
        const audienceBySource = new Map<string, readonly Readonly<{ accountId: string; fullReceiptHistory: boolean }>[]>();
        if (actorAccountId === undefined) {
            const audiences = await resolveProjectSourceAudienceScopesInTx(tx, sourceValues.map(value => value.source));
            for (const [index, value] of sourceValues.entries()) audienceBySource.set(value.source.id, audiences[index]!);
        } else {
            for (const [id, admission] of admittedSources ?? []) {
                audienceBySource.set(id, [{ accountId: actorAccountId, fullReceiptHistory: admission.canDeployMember }]);
            }
        }
        const linkIds = references.flatMap(reference => {
            if (reference.expectedStoredKind === DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1 && reference.receiptTargetLinkId) {
                return [reference.receiptTargetLinkId];
            }
            if (reference.expectedStoredKind === DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1 && reference.targetLinkId) {
                return [reference.targetLinkId];
            }
            return [];
        });
        const linkAuthentication = actorAccountId === undefined ? undefined : {};
        const linkGrantees = linkIds.length
            ? await readReceiptLinkGranteesInTx(tx, { linkIds }, actorAccountId, linkAuthentication)
            : new Map<string, ReadonlySet<string>>();
        const accountControlled = new Map<string, Set<string>>();
        const controlledIds = [...new Set(references.filter(reference => {
            const source = sources.get(reference.projectSourceId);
            return source?.owner.kind === 'account' && reference.expectedStoredKind === DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1
                && source.owner.accountId !== byId.get(reference.contentArtifactId)!.accountId;
        }).map(reference => reference.contentArtifactId))];
        for (const ids of portableQueryChunks({ values: controlledIds, bindingsPerValue: 1, fixedBindings: 3 })) {
            const accountGrants = await tx.artifactGrant.findMany({ where: { principalKind: 'account', artifactId: { in: [...ids] }, accessLevel: 'admin' },
                select: { artifactId: true, accountId: true } });
            for (const grant of accountGrants) {
                const accounts = accountControlled.get(grant.artifactId) ?? new Set<string>();
                accounts.add(grant.accountId!);
                accountControlled.set(grant.artifactId, accounts);
            }
        }
        const accountIdsByArtifact = new Map<string, Set<string>>();
        for (const reference of references) {
            const source = sources.get(reference.projectSourceId);
            if (!source) continue;
            const artifact = byId.get(reference.contentArtifactId)!;
            const candidateAccountIds = new Set<string>();
            for (const reader of audienceBySource.get(source.source.id) ?? []) {
                if (reference.expectedStoredKind !== DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1 || reader.fullReceiptHistory) {
                    candidateAccountIds.add(reader.accountId);
                }
            }
            if (reference.expectedStoredKind === DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1 && reference.receiptTargetLinkId) {
                for (const accountId of linkGrantees.get(reference.receiptTargetLinkId) ?? []) candidateAccountIds.add(accountId);
            } else if (reference.expectedStoredKind === DEPLOYMENT_TARGET_LINK_ARTIFACT_STORED_KIND_V1 && reference.targetLinkId) {
                for (const accountId of linkGrantees.get(reference.targetLinkId) ?? []) candidateAccountIds.add(accountId);
            }
            const readers = projectArtifactSourceReadersFromFacts({
                artifact: { ...artifact, grants: [...artifact.grants,
                    ...[...(accountControlled.get(artifact.id) ?? [])].map(accountId => ({ principalKind: 'account', accountId, teamId: null, teamGroupId: null,
                        accessLevel: 'admin' as const }))] },
                reference, admittedSource: source,
                readers: [...candidateAccountIds].map(accountId => ({ accountId })),
            });
            const accounts = accountIdsByArtifact.get(artifact.id) ?? new Set<string>();
            for (const { accountId } of readers) accounts.add(accountId);
            accountIdsByArtifact.set(artifact.id, accounts);
        }
        const accountsById = new Map<string, { id: string; status: AccountStatus }>();
        for (const ids of portableQueryChunks({ values: [...new Set([...accountIdsByArtifact.values()].flatMap(ids => [...ids]))],
            bindingsPerValue: 1, fixedBindings: 1 })) {
            for (const account of await tx.account.findMany({ where: { id: { in: [...ids] } }, select: { id: true, status: true } })) {
                accountsById.set(account.id, account);
            }
        }
        for (const [artifactId, accountIds] of accountIdsByArtifact) {
            readersByArtifact.set(artifactId, [...accountIds].flatMap(accountId => {
                const account = accountsById.get(accountId);
                return account ? [{ accountId, account: { status: account.status } }] : [];
            }));
        }
    }
    if (projectSourceId && actorAccountId && rows.some(row => isProjectSourceDirectContentKind(row.kind))) {
        const { resolveProjectSourceAccessInTx } = await import('@/app/projects/sources/projectSourceService');
        const admitted = await resolveProjectSourceAccessInTx(tx, actorAccountId, projectSourceId);
        if (admitted.ok) {
            for (const artifact of rows) {
                const reference = projectSourceDirectContentReference(admitted.source, artifact.kind);
                if (!reference || reference.contentArtifactId !== artifact.id) continue;
                selectedReferences.set(artifact.id, reference);
                readersByArtifact.set(artifact.id, projectArtifactSourceReadersFromFacts({ artifact, reference,
                    admittedSource: admitted, readers: [{ accountId: actorAccountId, account: { status: 'active' as const } }] }).slice());
            }
        }
    }
    return rows.map(row => {
        const selectedReference = selectedReferences.get(row.id);
        return { ...row, sourceReaderAccounts: readersByArtifact.get(row.id) ?? [],
            ...(hosted.has(row.id) ? { hostedDeploymentContent: true as const } : {}),
            ...(selectedReference ? { projectSourceContentReference: selectedReference } : {}) };
    });
}

/** The sharing owner prepares an owned draft, or content already held by the selected Source. */
export async function readArtifactSourcePublicationReadersInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; artifact: ArtifactIdentity; projectSourceId: string; projectSourcePatch?: ProjectSourcePublicationPatchV1;
}>): Promise<readonly ArtifactSourceReader[] | null> {
    const storedKind = input.artifact.kind;
    if (!storedKind || !isProjectSourceDirectContentKind(storedKind)) return null;
    const { resolveProjectSourceAccessInTx, resolveProjectSourceAudiencesInTx, prepareProjectSourcePublicationInTx } = await import('@/app/projects/sources/projectSourceService');
    const admitted = await resolveProjectSourceAccessInTx(tx, input.actorAccountId, input.projectSourceId);
    if (!admitted.ok) return null;
    const attached = projectSourceDirectContentReference(admitted.source, storedKind);
    if (attached?.contentArtifactId !== input.artifact.id
        && (!admitted.canManage || !mayPublishProjectSourceDirectArtifact(input.actorAccountId, input.artifact.accountId))) return null;
    const publication = input.projectSourcePatch
        ? await prepareProjectSourcePublicationInTx(tx, input.actorAccountId, admitted, input.projectSourcePatch) : admitted;
    if (!publication.ok) return null;
    const [audience = []] = await resolveProjectSourceAudiencesInTx(tx, [publication.source]);
    const accounts: Array<{ id: string; status: AccountStatus }> = [];
    for (const idChunk of portableQueryChunks({ values: [...new Set(audience)], bindingsPerValue: 1 })) {
        accounts.push(...await tx.account.findMany({
            where: { id: { in: [...idChunk] } },
            select: { id: true, status: true },
        }));
    }
    return projectArtifactSourceReadersFromFacts({ artifact: input.artifact,
        reference: { projectSourceId: admitted.source.id, contentArtifactId: input.artifact.id, expectedStoredKind: storedKind },
        admittedSource: publication, readers: accounts.map(account => ({ accountId: account.id, account: { status: account.status } })) });
}
