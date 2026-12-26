import { isDeepStrictEqual } from "node:util";
import { afterTx, TransactionReplayRequiredError, type Tx } from "@/storage/inTx";
import { portableQueryChunks } from "@/storage/portableQueryChunks";
import { notifySessionHumanPresenceAccessChanged } from "@/app/session/humanPresence/sessionHumanPresenceService";
import { markAccountProjectionChanges, markSessionAccountsChanged, type AccountChangePublication } from "@/app/changes/markAccountChanged";
import { acquireSessionAccountCursorLocksInTx, type SessionAccountCursorLockOptions } from "@/app/session/changeTracking/acquireSessionAccountCursorLocksInTx";
import { removeRevokedAccountSessionFollowsInTx } from "@/app/session/follow/accountFollowService";
import { readUnsafeSessionFollowAccessEdgesInTx } from "@/app/session/follow/sessionFollowAccessEdges";
import { removeUnsafeSessionFollowEdgesInTx } from "@/app/session/follow/sessionFollowEdgeService";
import { removeUnsafeSessionManagerEdgesInTx } from "@/app/session/follow/sessionManagerService";
import { hasSessionFollowSessionSource } from '@/app/session/follow/sessionFollowSourceIdentity';
import { projectSessionEffectiveAccessV1, type EffectiveSessionAccess } from "./sessionAccess";
import { clearRevokedSessionResponsibilitiesInTx } from "./sessionResponsibilityService";
import { SESSION_METADATA_PRIVACY_UPGRADE_SOURCE_WHERE } from "../metadata/sessionMetadataRecipientProjection";

export interface SessionAccessTransitionEffects {
    readonly changedAccountIds: readonly string[];
    readonly grantedAccountIds: readonly string[];
    readonly revokedAccountIds: readonly string[];
    readonly accountCursors: ReadonlyMap<string, AccountChangePublication>;
}

function readTranscript(access: EffectiveSessionAccess | null): boolean {
    return access?.capabilities.readTranscript === true;
}

function sameEffectiveAccessLevelAndCapabilities(
    left: EffectiveSessionAccess | null,
    right: EffectiveSessionAccess | null,
): boolean {
    if (left === right) return true;
    if (left === null || right === null) return false;
    return left.level === right.level && isDeepStrictEqual(left.capabilities, right.capabilities);
}

export async function resolveAccessTransitionProjectionSessionIdsInTx(tx: Tx, sessionIds: readonly string[]): Promise<string[]> {
    const ids = [...new Set(sessionIds)];
    if (ids.length === 0) return [];
    const projectionIds = new Set<string>(ids);
    for (const chunk of portableQueryChunks({ values: ids, bindingsPerValue: 2, fixedBindings: 1 })) {
        const chunkIds = [...chunk];
        const edges = await tx.sessionFollowEdge.findMany({
            where: { OR: [{ sourceSessionId: { in: chunkIds } }, { destinationSessionId: { in: chunkIds } }] },
            select: { relation: true, sourceSessionId: true, destinationSessionId: true },
        });
        for (const edge of edges) {
            projectionIds.add(edge.destinationSessionId);
            if (edge.relation === "manager" && hasSessionFollowSessionSource(edge)) {
                projectionIds.add(edge.sourceSessionId);
            }
        }
    }
    return [...projectionIds];
}

/** Fence access cleanup's complete relation audience before native or grant writes. */
export async function acquireSessionAccessTransitionCursorLocksInTx(
    tx: Tx,
    sessionIds: readonly string[],
    additionalAccountIds: readonly string[] = [],
    options?: SessionAccountCursorLockOptions,
): Promise<readonly string[]> {
    const projectionSessionIds = await resolveAccessTransitionProjectionSessionIdsInTx(tx, sessionIds);
    const accountIds = await acquireSessionAccountCursorLocksInTx(tx, projectionSessionIds, additionalAccountIds, options);
    const captured = new Set(projectionSessionIds);
    const current = await resolveAccessTransitionProjectionSessionIdsInTx(tx, sessionIds);
    if (current.some(sessionId => !captured.has(sessionId))) {
        throw new TransactionReplayRequiredError("transaction-account-audience-changed");
    }
    return accountIds;
}

type SessionAccessTransition = Readonly<{
    sessionId: string;
    before: ReadonlyMap<string, EffectiveSessionAccess | null>;
    after: ReadonlyMap<string, EffectiveSessionAccess | null>;
    /** A changed direct projection needs refresh even when stronger access survives. */
    directGrantChangedAccountId?: string;
    /** Accounts receiving a later roster projection in this same transition. */
    additionalPublicationAccountIds?: readonly string[];
    /** The caller already fenced the complete access-transition audience in this transaction. */
    audienceFenced?: true;
}>;

function describeSessionAccessTransition(params: SessionAccessTransition) {
    const changedAccountIds: string[] = [];
    const grantedAccountIds: string[] = [];
    const revokedAccountIds: string[] = [];
    let anyEffectiveAccessChanged = false;
    // Presence qualifies each socket against the source that grants it, so a
    // source change can revoke one credential's view while the structural
    // level/capabilities stay equal (Direct View removed, restricted Team View
    // left). Any real projection change therefore rechecks the room.
    let anyAccessProjectionChanged = false;

    for (const [accountId, beforeAccess] of params.before) {
        const afterAccess = params.after.get(accountId) ?? null;
        // A weaker Group grant may disappear while stronger Direct authority
        // survives. Refresh the ordinary projection so its old context cannot
        // outlive that membership.
        const projectionChanged = beforeAccess === afterAccess
            ? false
            : beforeAccess === null || afterAccess === null
                ? true
                : !isDeepStrictEqual(
                    projectSessionEffectiveAccessV1(beforeAccess),
                    projectSessionEffectiveAccessV1(afterAccess),
                );
        if (!projectionChanged && accountId !== params.directGrantChangedAccountId) continue;
        if (!sameEffectiveAccessLevelAndCapabilities(beforeAccess, afterAccess)) anyEffectiveAccessChanged = true;
        if (projectionChanged) anyAccessProjectionChanged = true;

        changedAccountIds.push(accountId);
        if (!readTranscript(beforeAccess) && readTranscript(afterAccess)) {
            grantedAccountIds.push(accountId);
        }
        if (readTranscript(beforeAccess) && !readTranscript(afterAccess)) {
            revokedAccountIds.push(accountId);
        }
    }

    return { changedAccountIds, grantedAccountIds, revokedAccountIds, anyEffectiveAccessChanged, anyAccessProjectionChanged };
}

/** Reconcile the complete effective-access transition inside its committing transaction. */
export async function applySessionAccessTransitionsEffectsInTx(tx: Tx, transitions: readonly SessionAccessTransition[]) {
    const effectsBySession = new Map(transitions.map(transition => [transition.sessionId, describeSessionAccessTransition(transition)]));
    const changedBySession = new Map<string, readonly string[]>();
    const revokedBySession = new Map<string, readonly string[]>();
    const audienceChanges: string[] = [];
    const unfencedSessionIds: string[] = [];
    const unfencedAccountIds = new Set<string>();
    for (const transition of transitions) {
        const { sessionId } = transition;
        const effects = effectsBySession.get(sessionId)!;
        if (effects.changedAccountIds.length === 0) continue;
        changedBySession.set(sessionId, effects.changedAccountIds);
        if (effects.revokedAccountIds.length > 0) revokedBySession.set(sessionId, effects.revokedAccountIds);
        if (effects.anyEffectiveAccessChanged) audienceChanges.push(sessionId);
        if (effects.anyAccessProjectionChanged) {
            afterTx(tx, () => notifySessionHumanPresenceAccessChanged({ sessionId }));
        }
        if (!transition.audienceFenced) {
            unfencedSessionIds.push(sessionId);
            for (const accountId of [...effects.changedAccountIds, ...(transition.additionalPublicationAccountIds ?? [])]) {
                unfencedAccountIds.add(accountId);
            }
        }
    }

    if (unfencedSessionIds.length > 0) {
        await acquireSessionAccessTransitionCursorLocksInTx(tx, unfencedSessionIds, [...unfencedAccountIds]);
    }
    const publications: AccountChangePublication[] = [];
    const grantedTransitions = transitions.filter(
        transition => effectsBySession.get(transition.sessionId)!.grantedAccountIds.length > 0,
    );
    if (grantedTransitions.length > 0) {
        // Membership and Account-status transitions can grow a Session's audience
        // without changing its owner's own access projection. The owner holds the
        // work this creates: a retained layout-0 upgrade, or recipient keys for an
        // E2EE Session. The wake names no recipient; the audience census decides.
        // The existing Session audience fence already includes that owner.
        const candidateOwnerBySessionId = new Map<string, string>();
        const grantedSessionIds = [...new Set(grantedTransitions.map(transition => transition.sessionId))];
        for (const chunk of portableQueryChunks({ values: grantedSessionIds, bindingsPerValue: 1, fixedBindings: 3 })) {
            const candidates = await tx.session.findMany({
                where: {
                    id: { in: [...chunk] },
                    OR: [SESSION_METADATA_PRIVACY_UPGRADE_SOURCE_WHERE, { encryptionMode: "e2ee" }],
                },
                select: { id: true, accountId: true },
            });
            for (const candidate of candidates) {
                candidateOwnerBySessionId.set(candidate.id, candidate.accountId);
            }
        }
        const shareRecipientsBySession = new Map<string, readonly string[]>();
        for (const transition of grantedTransitions) {
            const { sessionId } = transition;
            const ownerAccountId = candidateOwnerBySessionId.get(sessionId);
            const { grantedAccountIds } = effectsBySession.get(sessionId)!;
            if (ownerAccountId && grantedAccountIds.some(accountId => accountId !== ownerAccountId)
                && !transition.additionalPublicationAccountIds?.includes(ownerAccountId)) {
                shareRecipientsBySession.set(sessionId, [ownerAccountId]);
            }
        }
        if (shareRecipientsBySession.size > 0) {
            publications.push(...await markAccountProjectionChanges(tx, "share", shareRecipientsBySession));
        }
    }
    // Unsent text stays its author's own: hidden while they have no access, back when they regain it.
    for (const publication of await markSessionAccountsChanged(tx, changedBySession)) publications.push(publication);
    await removeRevokedAccountSessionFollowsInTx(tx, revokedBySession);

    // A changed Session may be either side of a Follow edge. Re-evaluate the
    // complete pair after the mutation: source-access loss by any destination
    // audience member and destination-audience broadening are both unsafe,
    // while an atomic audience contraction that leaves the final pair safe is
    // retained. The Follow service delegates this to Lane 04's one pair owner.
    const unsafe = await readUnsafeSessionFollowAccessEdgesInTx(tx, audienceChanges);
    await removeUnsafeSessionFollowEdgesInTx(tx, unsafe.followers);
    await removeUnsafeSessionManagerEdgesInTx(tx, unsafe.managers);
    await clearRevokedSessionResponsibilitiesInTx(tx, revokedBySession);
    return { effectsBySession, publications };
}

export async function applySessionAccessTransitionEffectsInTx(
    tx: Tx,
    params: SessionAccessTransition,
): Promise<SessionAccessTransitionEffects> {
    const { effectsBySession, publications } = await applySessionAccessTransitionsEffectsInTx(tx, [params]);
    const { changedAccountIds, grantedAccountIds, revokedAccountIds } = effectsBySession.get(params.sessionId)!;
    return {
        changedAccountIds,
        grantedAccountIds,
        revokedAccountIds,
        accountCursors: new Map(publications.map(publication => [publication.accountId, publication])),
    };
}
