import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { bindSessionAccessActionHttpRequestV1, isSessionAccessActionIdV1 } from '@happier-dev/protocol/actions/sessionAccessActionFamily';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { SessionGrantMutationV1Schema, type SessionGrantIntentV1, type SessionGrantMutationV1 } from '@happier-dev/protocol/sessions/access/sessionAccessGrantV1';
import { sealPreparedSessionGrantRecipientV1, SessionRecipientEnvelopeBindingError } from '@happier-dev/protocol/sessions/access/sessionRecipientEnvelopeBindingV1';
import { PrepareSessionGrantRecipientRequestV1Schema, RemoveSessionAccessGrantRequestV1Schema, SessionAccessGrantsListResponseV1Schema, SetSessionAccessContextRequestV1Schema, SetSessionAccessGrantResponseV1Schema, RemoveSessionAccessGrantResponseV1Schema, SetSessionAccessContextResponseV1Schema, ResolveSessionAccessPrincipalsRequestV1Schema, ResolveSessionAccessPrincipalsResponseV1Schema, type SessionAccessPrincipalSummaryV1, type SessionAccessCreationDecisionV1, type SessionAccessCreationRefusalV1 } from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import { SessionPublicLinkGetActionResultV1Schema, SessionPublicLinkRemoveActionResultV1Schema, SessionPublicLinkCreateActionInputV1Schema, SessionPublicLinkCreateActionResultV1Schema, projectSessionPublicLinkActionResultV1, projectSessionPublicLinkCreateActionResultV1 } from '@happier-dev/protocol/sessions/access/sessionAccessActionsV1';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { ArtifactPublicLinkIssuedV1 } from '@happier-dev/protocol/actions/executor/artifactPublicLinkActions';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import type { SessionAccessAccountSummaryV1 } from '@happier-dev/protocol/sessions/access/sessionAccessPrincipalV1';
import { generateStoredContentPublicShareMaterialV1 } from '@happier-dev/protocol/sharing/storedContentPublicShareV1';
import { randomUUID } from '@/platform/randomUUID';
import { resolvePortableServerIdentityForRoutingId } from '@/sync/domains/server/resolvePortableServerIdentityForRoutingId';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import type { SessionCollaborationAvailability } from '@/hooks/session/useSessionCollaborationAvailability';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { runWithServerAccountScopeRequestGuard } from '@/sync/runtime/orchestration/serverScopedRpc/serverAccountScopeRequestGuard';
import { createOperationAccountCurrentnessSource } from '@/sync/runtime/orchestration/serverScopedRpc/fetchSessionByIdWithServerScope';
import { isSessionAccessOwner } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { readSessionSnapshotForAuthority, SessionSnapshotReadError } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { readTransferableSessionKey } from '@/sync/encryption/readTransferableSessionDataKey';
import { encryptDataKeyForPublicShare } from '@/sync/encryption/publicShareEncryption';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { readOwnTransferableSessionKey } from './refreshOwnSessionDataKey';
import type { ServerAccountRequestAuthority } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { captureEncryptionGenerationCurrentness } from '@/sync/encryption/encryption';
import { searchUsersPageByUsername } from '@/sync/api/social/apiFriends';
import { createSessionAccessApiErrorFromResponse, HistoricalSessionSharingError, SessionAccessApiError } from './sessionAccessHttpFailure';
export { createSessionAccessApiErrorFromResponse, SessionAccessApiError } from './sessionAccessHttpFailure';
import type { SessionPublicVisualNetworkConsequence } from './sessionPublicVisualNetworkConsequence';
import { SessionAccessCandidatesInspectRequestV1Schema, SessionAccessCandidatesInspectResponseV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import { SessionAccessEncryptionPrepareResultV1Schema, SessionAccessLayoutUpdateResultV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessActionsV1';
import { prepareSessionDataKeyEnvelopesDetached } from './sessionDataKeyEnvelopesApi';
import type { CurrentSessionPreparationProgress } from '@/sync/encryption/prepareCurrentSessionDataKeyEnvelopes';
import { migrateSessionForSharing } from '@/sync/ops/sessions/migrateSessionForSharing';
import { readSessionMetadataMutationFailureCodeV1, type SessionShareStatementChangeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { updateSessionShareStatement } from '@/sync/ops/sessions/updateSessionShareStatement';
import { log } from '@/log';
import { readSessionMetadataLayoutVersion } from '@/sync/engine/sessions/parsePlainSessionPayload';
import { readServedSessionKeyRow } from './servedSessionKeyRow';

/** Batch preview from the same Home policy owner that admits a grant. Older Homes fail closed. */
export async function inspectSessionAccessCandidates(options: SessionAccessRequestOptions & Readonly<{
    sessionId: string;
    subjects: readonly PrincipalRefV1[];
}>) {
    const check = () => {
        if (options.signal?.aborted || options.isCurrent?.() === false) throw new SessionAccessApiError('session_access_stale_scope');
    };
    return await runWithServerRequestAuthorityForServerAccountScope({ scope: options.scope,
        activeRequest: async () => { throw new SessionAccessApiError('session_access_stale_scope'); },
    }, async (authority) => {
        check();
        const body = SessionAccessCandidatesInspectRequestV1Schema.parse({ v: 1, sessionId: options.sessionId, subjects: options.subjects });
        const response = await authority.request('/v2/sessions/access-candidates/inspect', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: options.signal,
        });
        check();
        const payload: unknown = await response.json().catch(() => null);
        check();
        if (!response.ok) throw createSessionAccessApiErrorFromResponse(payload, response.status);
        return SessionAccessCandidatesInspectResponseV1Schema.parse(payload);
    });
}

/**
 * The Session-access family Action was routed to an approval Artifact instead of
 * being executed, so nothing has committed yet.
 *
 * Every leaf of this family (`session.access.grant.set/remove`,
 * `session.access.context.set`, `session.public_link.create/remove`,
 * `session.responsibility.set`) is a deferred-approval Action, and each one used
 * to hand the custody result straight to its own output schema — a `ZodError`
 * that every caller then read as an unknown transport failure while an approval
 * was open. The family answers this once here instead, carrying the Artifact
 * identity so the mounted host can hand it to the shared approval continuation
 * owner (`components/approvals/useActionApprovalContinuation`) rather than
 * inventing a second pending store.
 */
export class SessionAccessApprovalPendingError extends Error {
    constructor(readonly artifactId: string, readonly actionId: string) {
        super('session_access_approval_pending');
        this.name = 'SessionAccessApprovalPendingError';
        Object.setPrototypeOf(this, SessionAccessApprovalPendingError.prototype);
    }
}

/** Preserve the Protocol-owned typed Session-access error at every HTTP consumer. */
export type SessionAccessRequestOptions = Readonly<{
    scope: ServerAccountScope;
    availability: SessionCollaborationAvailability;
    isCurrent?: () => boolean;
    signal?: AbortSignal;
    /** Private delivery removes the capability from the returned Action result. */
    onPublicLinkIssued?: (material: ArtifactPublicLinkIssuedV1) => void | Promise<void>;
    /** View observation only; the existing detached preparation owner retains the work. */
    onEncryptionPreparationProgress?: (progress: CurrentSessionPreparationProgress) => void;
    /** Report a local withdrawal failure beside the acknowledged access change. */
    onShareStatementWithdrawalFailed?: (error: SessionAccessApiError) => void;
}>;

/** Update the sealed audience after Home acknowledges withdrawal. */
async function withdrawFromShareStatement(params: Readonly<{
    authority: ServerAccountRequestAuthority;
    check(): void;
    sessionId: string;
    change: SessionShareStatementChangeV1 | 'retainTeams';
    readSnapshot: () => ReturnType<typeof readSessionSnapshotForAuthority>;
    signal?: AbortSignal;
    onFailure?: (error: SessionAccessApiError) => void;
}>): Promise<void> {
    try {
        const snapshot = await params.readSnapshot();
        params.check();
        if ((snapshot.session.encryptionMode ?? 'e2ee') === 'plain') return;
        const key = await readTransferableSessionKey({
            session: snapshot.servedKeyRow ?? null,
            encryption: params.authority.context.encryption,
        });
        params.check();
        if (!key) {
            if (params.onFailure) throw new SessionAccessApiError('session_data_key_unavailable');
            return;
        }
        let change = params.change;
        if (change === 'retainTeams') {
            const bound = bindSessionAccessActionHttpRequestV1('session.access.grants.list', { sessionId: params.sessionId });
            const response = await params.authority.request(bound.path, {
                method: bound.method, headers: { 'content-type': 'application/json' },
                body: JSON.stringify(bound.body), signal: params.signal,
            });
            params.check();
            const payload: unknown = await response.json().catch(() => null);
            params.check();
            if (!response.ok) throw createSessionAccessApiErrorFromResponse(payload, response.status);
            const access = SessionAccessGrantsListResponseV1Schema.parse(payload);
            if (access.visibility !== 'complete') throw new SessionAccessApiError('session_access_forbidden');
            change = { kind: 'retainTeams', access };
        }
        await updateSessionShareStatement({ scope: params.authority.scope, sessionId: params.sessionId,
            key, change, isCurrent: () => { params.check(); return true; } });
    } catch (error) {
        params.check();
        const failure = error instanceof SessionAccessApiError ? error
            : new SessionAccessApiError(readSessionMetadataMutationFailureCodeV1(error));
        log.log(`[session access] Share statement not updated: ${failure.code}`);
        params.onFailure?.(failure);
    }
    params.check();
}

/** Read the Session and retain the Account mode observed by that same exact Home read. */
async function readSessionShareSnapshot(params: Readonly<{
    authority: ServerAccountRequestAuthority;
    sessionId: string;
    check(): void;
    signal?: AbortSignal;
}>) {
    const { authority } = params;
    const credentials = authority.context.credentials;
    if (!credentials) throw new Error('Session request requires credentials');
    const accountCurrentnessSource = createOperationAccountCurrentnessSource({
        credentials, request: authority.request, readTransport: authority.readTransport, serverId: authority.scope.serverId,
    });
    try {
        const snapshot = await readSessionSnapshotForAuthority({
            authority,
            sessionId: params.sessionId,
            // Share preparation owns migration of historical layouts.
            includeMetadataTupleMutationSnapshot: false,
            includeTurns: false,
            includeServedKeyRow: true,
            signal: params.signal,
            isCurrent: () => { params.check(); return true; },
            accountCurrentnessSource,
        });
        params.check();
        return { ...snapshot, accountEncryptionMode: accountCurrentnessSource.peek()?.mode };
    } catch (error) {
        if (error instanceof SessionSnapshotReadError && error.errorCode === 'stale_response') {
            throw new SessionAccessApiError('session_access_stale_scope');
        }
        throw error;
    } finally {
        accountCurrentnessSource.dispose();
    }
}

type MissingShareSessionKey = 'historical' | 'unavailable';

function classifyMissingShareSessionKey(snapshot: Awaited<ReturnType<typeof readSessionShareSnapshot>>): MissingShareSessionKey {
    return snapshot.accountEncryptionMode === 'plain' && isSessionAccessOwner(snapshot.session.access, snapshot.session.accessLevel)
        ? 'historical'
        : 'unavailable';
}

function shareSessionKeyUnavailable(kind: MissingShareSessionKey, status?: number): SessionAccessApiError {
    return kind === 'historical'
        ? new HistoricalSessionSharingError(status)
        : new SessionAccessApiError('session_data_key_unavailable', status);
}

async function materializeSessionGrant(params: Readonly<{
    authority: ServerAccountRequestAuthority;
    check(): void;
    signal?: AbortSignal;
    sessionId: string;
    mutation: SessionGrantMutationV1;
}>): Promise<Readonly<{
    mutation: SessionGrantMutationV1;
    missingSessionKey: MissingShareSessionKey | null;
    checkCurrentness: () => void;
}>> {
    const encryption = params.authority.context.encryption;
    const encryptionCurrentness = captureEncryptionGenerationCurrentness(encryption, {
        serverId: params.authority.scope.serverId,
    });
    const checkEncryptionScope = () => {
        params.check();
        if (!encryptionCurrentness.isCurrent()) {
            throw new SessionAccessApiError('session_access_stale_scope');
        }
    };
    const snapshot = await readSessionShareSnapshot({ ...params, check: checkEncryptionScope });
    // Sharing a historical tuple first needs its owner/private split. This is
    // preparation of the admitted grant, including generic approval replay;
    // no mounted control may migrate before grant admission. The tuple owner
    // rechecks ownership, currentness and CAS from the actual stored tuple.
    const requiresLayoutMigration = readSessionMetadataLayoutVersion(snapshot.session.metadataLayoutVersion) === 0;
    if (requiresLayoutMigration) {
        await migrateSessionForSharing({ scope: params.authority.scope, sessionId: params.sessionId,
            isCurrent: () => { checkEncryptionScope(); return true; } });
        checkEncryptionScope();
    }
    if ((snapshot.session.encryptionMode ?? 'e2ee') === 'plain') {
        return { mutation: params.mutation, missingSessionKey: null, checkCurrentness: checkEncryptionScope };
    }
    const key = await readOwnTransferableSessionKey({ ...params, check: checkEncryptionScope,
        session: requiresLayoutMigration
            ? await readServedSessionKeyRow({ authority: params.authority, sessionId: params.sessionId, check: checkEncryptionScope })
            : snapshot.servedKeyRow ?? null,
    });
    checkEncryptionScope();
    if (key) {
        await updateSessionShareStatement({ scope: params.authority.scope, sessionId: params.sessionId,
            key, change: { kind: 'add', subject: params.mutation.subject },
            isCurrent: () => { checkEncryptionScope(); return true; } });
    }
    if (params.mutation.subject.kind !== 'account') {
        return { mutation: params.mutation, missingSessionKey: null, checkCurrentness: checkEncryptionScope };
    }
    if (!key) {
        // Only Home commit can decide whether a retained tuple can carry this grant.
        return { mutation: params.mutation, missingSessionKey: classifyMissingShareSessionKey(snapshot), checkCurrentness: checkEncryptionScope };
    }
    const recipientAccountId = params.mutation.subject.accountId;
    const body = PrepareSessionGrantRecipientRequestV1Schema.parse({
        sessionId: params.sessionId, recipientAccountId, prepareRecipientEnvelope: true,
    });
    const response = await params.authority.request('/v2/sessions/access-grants/list', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: params.signal,
    });
    checkEncryptionScope();
    const payload: unknown = await response.json().catch(() => null);
    checkEncryptionScope();
    if (!response.ok) throw createSessionAccessApiErrorFromResponse(payload, response.status);
    try {
        const accountEnvelopeInput = await sealPreparedSessionGrantRecipientV1({
            prepared: payload, accountId: recipientAccountId, dataKey: key.dataKey, randomBytes: getRandomBytes,
            homeId: resolvePortableServerIdentityForRoutingId(params.authority.scope.serverId),
        });
        checkEncryptionScope();
        return { mutation: accountEnvelopeInput ? { ...params.mutation, accountEnvelopeInput } : params.mutation,
            missingSessionKey: null, checkCurrentness: checkEncryptionScope };
    } catch (error) {
        if (error instanceof SessionRecipientEnvelopeBindingError) throw new SessionAccessApiError(error.code);
        throw error;
    }
}

/**
 * Materializes the trusted-host publication material for a new public link.
 *
 * The lookup and fragment secret are independently generated here. The Home
 * sees only the lookup and a key sealed to the fragment held by this device.
 * The public Action input stays bearer-free and key-free.
 */
async function materializePublicLinkCreateMaterial(params: Readonly<{
    authority: ServerAccountRequestAuthority;
    check(): void;
    signal?: AbortSignal;
    sessionId: string;
}>): Promise<Readonly<{
    lookupId: string;
    secret: string;
    encryptedDataKey?: string;
    checkCurrentness: () => void;
}>> {
    const encryption = params.authority.context.encryption;
    const encryptionCurrentness = captureEncryptionGenerationCurrentness(encryption, {
        serverId: params.authority.scope.serverId,
    });
    const checkEncryptionScope = () => {
        params.check();
        if (!encryptionCurrentness.isCurrent()) {
            throw new SessionAccessApiError('session_access_stale_scope');
        }
    };
    const snapshot = await readSessionShareSnapshot({ ...params, check: checkEncryptionScope });
    // Authority stays with the Home transaction and with the mounted host's own
    // capability check; this leaf adds no second access decision.
    const material = generateStoredContentPublicShareMaterialV1(getRandomBytes);
    if ((snapshot.session.encryptionMode ?? 'e2ee') === 'plain') {
        return { ...material, checkCurrentness: checkEncryptionScope };
    }
    const key = await readOwnTransferableSessionKey({ ...params, check: checkEncryptionScope,
        session: snapshot.servedKeyRow ?? null,
    });
    checkEncryptionScope();
    if (!key) throw shareSessionKeyUnavailable(classifyMissingShareSessionKey(snapshot));
    const encryptedDataKey = await encryptDataKeyForPublicShare(key.dataKey, material.secret);
    checkEncryptionScope();
    return { ...material, encryptedDataKey, checkCurrentness: checkEncryptionScope };
}

/**
 * Public links are an independently released publication boundary with their
 * own feature decision, so Session-sharing availability must not withdraw them.
 */
function isSessionPublicLinkActionId(actionId: ActionId): boolean {
    return actionId === 'session.public_link.get'
        || actionId === 'session.public_link.create'
        || actionId === 'session.public_link.remove';
}

function isSessionAccessActionAvailable(
    availability: SessionCollaborationAvailability,
    actionId: ActionId,
): boolean {
    return isSessionPublicLinkActionId(actionId) || availability === 'available';
}

/** Descriptor-owned transport for every Session-access and publication intent. */
export async function executeSessionAccessHttpAction(params: SessionAccessRequestOptions & Readonly<{
    actionId: ActionId;
    input: unknown;
}>): Promise<unknown> {
    // Hold the narrowed family id in a const so the guard below survives into
    // the request closures, which cannot re-narrow a property of `params`.
    const actionId = params.actionId;
    if (!isSessionAccessActionAvailable(params.availability, actionId)) {
        throw new SessionAccessApiError('session_access_sharing_unavailable');
    }
    const spec = getActionSpec(actionId);
    if (!spec.outputSchema) throw new SessionAccessApiError('unsupported_action');
    if (!isSessionAccessActionIdV1(actionId)) throw new SessionAccessApiError('unsupported_action');
    const publicInput = spec.inputSchema.parse(params.input);
    // These intents need the answering client's existing keys and tuple writer.
    // They share the family front door, not its HTTP descriptor binder; pages
    // and CAS writes remain owned by the existing crypto/metadata operations.
    if (actionId === 'session.access.encryption.prepare' || actionId === 'session.access.encryption.reprepare'
        || actionId === 'session.access.layout.update') {
        // The declared strict input above has already admitted these operands.
        const input = publicInput as { sessionId: string; recipientAccountId?: string };
        return await runWithServerAccountScopeRequestGuard({ scope: params.scope, isCurrent: params.isCurrent,
            signal: params.signal, staleError: () => new SessionAccessApiError('session_access_stale_scope'),
        }, async guard => {
            guard.check();
            if (actionId === 'session.access.layout.update') {
                await migrateSessionForSharing({ scope: params.scope, sessionId: input.sessionId, isCurrent: guard.isCurrent });
                guard.check();
                return { status: 'complete' as const };
            }
            return await prepareSessionDataKeyEnvelopesDetached({ scope: params.scope, availability: params.availability,
                sessionId: input.sessionId,
                ...(input.recipientAccountId === undefined ? {} : { reprepareRecipientAccountId: input.recipientAccountId }),
                ...(params.onEncryptionPreparationProgress ? { onProgress: params.onEncryptionPreparationProgress } : {}),
            });
        });
    }
    if (!spec.serverTransport) throw new SessionAccessApiError('unsupported_action');
    const mutation = spec.sideEffectClass !== 'none' && spec.sideEffectClass !== 'read';
    // An already-aborted request proves this host never handed bytes to the
    // transport. After dispatch, cancellation can no longer prove that.
    if (params.signal?.aborted) throw new SessionAccessApiError('cancelled');
    // The typed family binder is the one place an Action input becomes a
    // request, so this leaf keeps no route table of its own.
    return await runWithServerAccountScopeRequestGuard({
        scope: params.scope,
        isCurrent: params.isCurrent,
        signal: params.signal,
        staleError: () => new SessionAccessApiError('session_access_stale_scope'),
    }, async ({ check, signal }) => {
        check();
        return await runWithServerRequestAuthorityForServerAccountScope({
            scope: params.scope,
            activeRequest: async () => { throw new SessionAccessApiError('session_access_stale_scope'); },
        }, async authority => {
            check();
            const readKeySnapshot = (sessionId: string) => readSessionSnapshotForAuthority({ authority, sessionId, includeTurns: false,
                includeServedKeyRow: true, includeMetadataTupleMutationSnapshot: false, isCurrent: () => { check(); return true; } });
            const publicBound = bindSessionAccessActionHttpRequestV1(actionId, publicInput);
            let physicalMutation: SessionGrantMutationV1 | null = null;
            let publicLinkMaterial: Readonly<{ lookupId: string; keyDerivation: 'fragment_v1'; encryptedDataKey?: string }> | null = null;
            let issuedPublicLink: Readonly<{ lookupId: string; secret: string }> | null = null;
            let missingSessionKey: MissingShareSessionKey | null = null;
            let checkMaterializationCurrentness = check;
            if (actionId === 'session.public_link.create') {
                const { sessionId } = publicInput as { sessionId: string };
                const materialized = await materializePublicLinkCreateMaterial({ authority, check, sessionId, signal });
                publicLinkMaterial = materialized.encryptedDataKey === undefined
                    ? { lookupId: materialized.lookupId, keyDerivation: 'fragment_v1' }
                    : { lookupId: materialized.lookupId, keyDerivation: 'fragment_v1', encryptedDataKey: materialized.encryptedDataKey };
                checkMaterializationCurrentness = materialized.checkCurrentness;
                issuedPublicLink = { lookupId: materialized.lookupId, secret: materialized.secret };
            }
            if (actionId === 'session.access.context.set') {
                const { sessionId, primaryTeamId } = SetSessionAccessContextRequestV1Schema.parse(publicInput);
                if (primaryTeamId !== null) {
                    const snapshot = await readKeySnapshot(sessionId);
                    check();
                    if (snapshot.session.encryptionMode !== 'plain') {
                        const key = await readOwnTransferableSessionKey({ authority, sessionId, check, signal,
                            session: snapshot.servedKeyRow ?? null,
                        });
                        check();
                        if (key) await updateSessionShareStatement({ scope: authority.scope, sessionId, key,
                            change: { kind: 'add', subject: { kind: 'team', teamId: primaryTeamId } },
                            isCurrent: () => { check(); return true; } });
                    }
                }
            }
            if (actionId === 'session.access.grant.set') {
                const { sessionId, requiredTeamCredential: _requiredTeamCredential, ...grant } = publicInput as Record<string, unknown> & { sessionId: string };
                const materialized = await materializeSessionGrant({
                    authority,
                    check,
                    signal,
                    sessionId,
                    mutation: SessionGrantMutationV1Schema.parse(grant),
                });
                physicalMutation = materialized.mutation;
                missingSessionKey = materialized.missingSessionKey;
                checkMaterializationCurrentness = materialized.checkCurrentness;
            }
            // The public Action input remains key-free and bearer-free. Only this
            // trusted execution host extends the already-bound physical request
            // with recipient ciphertext or publication material.
            // Only the Account arm of the physical mutation carries recipient
            // ciphertext; Team and Group subjects have no envelope to extend.
            const accountEnvelopeInput = physicalMutation && 'accountEnvelopeInput' in physicalMutation
                ? physicalMutation.accountEnvelopeInput
                : undefined;
            const physicalExtras = accountEnvelopeInput
                ? { accountEnvelopeInput }
                : publicLinkMaterial;
            const bound = physicalExtras && publicBound.body && typeof publicBound.body === 'object'
                ? { ...publicBound, body: { ...publicBound.body, ...physicalExtras } }
                : publicBound;
            checkMaterializationCurrentness();
            const requestInit: RequestInit = {
                method: bound.method,
                ...(bound.body === undefined ? {} : {
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(bound.body),
                }),
                signal,
            };
            let requestIssued = false;
            let response: Response;
            try {
                response = await authority.request(
                    bound.path,
                    requestInit,
                    { onIssued: () => { requestIssued = true; } },
                );
            } catch (error) {
                if (actionId === 'session.public_link.create'
                    && requestIssued
                    && !signal?.aborted) {
                    try {
                        // The server's public-link owner is value-idempotent.
                        // Replay this already-materialized request once so the
                        // lookup and wrapped key remain byte-identical; never
                        // regenerate either after an ambiguous response.
                        checkMaterializationCurrentness();
                        response = await authority.request(bound.path, requestInit);
                    } catch {
                        throw new SessionAccessApiError('outcome_unknown');
                    }
                } else if (mutation && requestIssued) {
                    throw new SessionAccessApiError('outcome_unknown');
                } else {
                    if (signal?.aborted) throw new SessionAccessApiError('cancelled');
                    throw error;
                }
            }
            check();
            const payload: unknown = await response.json().catch(() => null);
            check();
            if (!response.ok) {
                if (actionId === 'session.public_link.remove'
                    && response.status === 404
                    && (payload as Readonly<Record<string, unknown>> | null)?.error === 'Share not found') {
                    // The desired state already holds; publication removal is idempotent.
                    return spec.outputSchema!.parse({ changed: false });
                }
                const responseError = createSessionAccessApiErrorFromResponse(payload, response.status);
                if (missingSessionKey && responseError.code === 'recipient_envelope_required') {
                    throw shareSessionKeyUnavailable(missingSessionKey, responseError.status);
                }
                throw responseError;
            }
            try {
                if (actionId === 'session.public_link.remove') {
                    // The released owner acknowledges removal with `success`;
                    // anything else leaves the committed outcome unproven.
                    if ((payload as Readonly<Record<string, unknown>> | null)?.success !== true) {
                        throw new SessionAccessApiError('outcome_unknown');
                    }
                    return spec.outputSchema!.parse({ changed: true });
                }
                const value = actionId === 'session.public_link.create' && issuedPublicLink
                    ? projectSessionPublicLinkCreateActionResultV1(payload, issuedPublicLink,
                        SessionPublicLinkCreateActionInputV1Schema.parse(publicInput).networkOff === true)
                    : actionId === 'session.public_link.get' ? projectSessionPublicLinkActionResultV1(payload) : payload;
                if (issuedPublicLink && params.onPublicLinkIssued) {
                    const publication = SessionPublicLinkCreateActionResultV1Schema.parse(value);
                    if (!publication.url) throw new Error('public_link_publication_unconfirmed');
                    await params.onPublicLinkIssued({ ...issuedPublicLink, shareId: publication.id,
                        url: publication.url, audience: 'anonymous' });
                    return projectSessionPublicLinkCreateActionResultV1(payload, issuedPublicLink,
                        SessionPublicLinkCreateActionInputV1Schema.parse(publicInput).networkOff === true, true);
                }
                const result = spec.outputSchema!.parse(value);
                if (actionId === 'session.access.grant.remove' || actionId === 'session.access.context.set') {
                    const removal = actionId === 'session.access.grant.remove'
                        ? RemoveSessionAccessGrantRequestV1Schema.parse(publicInput) : null;
                    const sessionId = removal?.sessionId ?? SetSessionAccessContextRequestV1Schema.parse(publicInput).sessionId;
                    const change = removal?.subject.kind === 'account'
                        ? { kind: 'withdrawAccount' as const, accountId: removal.subject.accountId } : 'retainTeams';
                    // The Home already acknowledged the mutation. A local statement failure cannot undo it.
                    await withdrawFromShareStatement({ authority, check, sessionId, change, signal,
                        onFailure: params.onShareStatementWithdrawalFailed, readSnapshot: () => readKeySnapshot(sessionId) }).catch(() => undefined);
                }
                return result;
            } catch (error) {
                if (!mutation) throw error;
                // A 2xx status proves the Home accepted the request, but an
                // unusable acknowledgement cannot prove what it committed.
                throw new SessionAccessApiError('outcome_unknown');
            }
        });
    });
}

/**
 * The mounted controller uses the normal Action executor with this exact
 * Account-bound family leaf, so every human Session-access and publication
 * intent honors Action availability and the user's confirmation setting and
 * reaches the Home through the one declared transport.
 */
export function createSessionAccessClient(options: SessionAccessRequestOptions & Readonly<{ sessionId: string }>) {
    async function execute(actionId: ActionId, input: unknown) {
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        let requestError: unknown;
        const executor = createDefaultActionExecutor({
            sessionAccessAction: async args => {
                try {
                    return await executeSessionAccessHttpAction({ ...options, actionId: args.actionId, input: args.input, signal: args.signal ?? options.signal });
                } catch (error) {
                    requestError = error;
                    throw error;
                }
            },
        });
        const result = await executor.execute(actionId, input, {
            surface: 'ui',
            // The mounted editor is the direct human interaction. Marking that
            // admission explicitly keeps the shared approval owner able to tell
            // it apart from a UI-carried agent or plugin request; it grants no
            // authority the Home would not already check.
            authority: 'present_user',
            serverId: options.scope.serverId,
            defaultSessionId: options.sessionId,
            // The approval origin this family persists requires the invocation's
            // own identity (`ApprovalRequestV1.requestId`), exactly as the Home
            // Team client supplies it. Without it an approval-routed Action of
            // this family cannot even be recorded: it answers
            // `approval_origin_unavailable` instead of creating the Artifact.
            actionRequestId: randomUUID(),
        });
        if (!result.ok) {
            if (requestError) throw requestError;
            throw new SessionAccessApiError(result.errorCode ?? 'session_access_request_failed');
        }
        // An approval-routed Action answers with the custody result, never with
        // the leaf's own output. Report it as the one typed family outcome so no
        // caller parses approval custody as a committed change.
        const approval = ActionApprovalRequestCreatedResultSchema.safeParse(result.result);
        if (approval.success) {
            throw new SessionAccessApprovalPendingError(approval.data.artifactId, approval.data.actionId);
        }
        return result.result;
    }
    return {
        /** The family's one dispatch entry for callers that own their own typed projection. */
        execute,
        list: async () => SessionAccessGrantsListResponseV1Schema.parse(await execute('session.access.grants.list', { sessionId: options.sessionId })),
        set: async (input: SessionGrantIntentV1) => SetSessionAccessGrantResponseV1Schema.parse(await execute('session.access.grant.set', { sessionId: options.sessionId, ...input })),
        remove: async (subject: PrincipalRefV1) => RemoveSessionAccessGrantResponseV1Schema.parse(await execute('session.access.grant.remove', { sessionId: options.sessionId, subject })),
        setContext: async (primaryTeamId: string | null) => SetSessionAccessContextResponseV1Schema.parse(await execute('session.access.context.set', { sessionId: options.sessionId, primaryTeamId })),
        prepareAccess: async (recipientAccountId?: string) => SessionAccessEncryptionPrepareResultV1Schema.parse(await execute(
            recipientAccountId === undefined ? 'session.access.encryption.prepare' : 'session.access.encryption.reprepare',
            { sessionId: options.sessionId, ...(recipientAccountId === undefined ? {} : { recipientAccountId }) },
        )),
        updateHistoricalLayout: async () => SessionAccessLayoutUpdateResultV1Schema.parse(await execute('session.access.layout.update', { sessionId: options.sessionId })),
        getPublicLink: async () => SessionPublicLinkGetActionResultV1Schema.parse(
            await execute('session.public_link.get', { sessionId: options.sessionId }),
        ),
        readPublicVisualNetworkConsequence: async (): Promise<SessionPublicVisualNetworkConsequence> => {
            // Full transcript replay is loaded only for explicit Share preparation.
            const { readSessionPublicVisualNetworkConsequence } = await import('./sessionPublicVisualNetworkConsequence');
            return readSessionPublicVisualNetworkConsequence(options);
        },
        createPublicLink: async (input: Readonly<{ expiresAt?: number; maxUses?: number; isConsentRequired: boolean; networkOff?: boolean }>) =>
            SessionPublicLinkCreateActionResultV1Schema.parse(await execute('session.public_link.create', {
                sessionId: options.sessionId,
                ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
                ...(input.maxUses !== undefined ? { maxUses: input.maxUses } : {}),
                isConsentRequired: input.isConsentRequired,
                ...(input.networkOff !== undefined ? { networkOff: input.networkOff } : {}),
            })),
        removePublicLink: async () => SessionPublicLinkRemoveActionResultV1Schema.parse(
            await execute('session.public_link.remove', { sessionId: options.sessionId }),
        ),
    };
}

/**
 * Home-scoped Account discovery for the access editor.
 *
 * The collaboration directory request is bound to the exact Account scope, so
 * the New Session draft — which has no Session yet — uses the same owner.
 */
export async function searchSessionAccessAccountPage(options: SessionAccessRequestOptions & Readonly<{
    query: string;
    cursor?: string | null;
}>) {
    const assertCurrent = () => {
        if (options.signal?.aborted || options.isCurrent?.() === false) throw new SessionAccessApiError('session_access_stale_scope');
    };
    return await runWithServerRequestAuthorityForServerAccountScope({ scope: options.scope,
        activeRequest: async () => { throw new SessionAccessApiError('session_access_stale_scope'); },
    }, async authority => {
        const credentials = authority.context.credentials;
        if (!credentials) throw new SessionAccessApiError('session_access_stale_scope');
        assertCurrent();
        const page = await searchUsersPageByUsername(credentials, options.query, {
            request: async (path, init) => {
                assertCurrent();
                return await authority.request(path, { ...init, ...(options.signal ? { signal: options.signal } : {}) });
            },
            retry: 'none',
            purpose: 'collaboration',
            ...(options.cursor ? { cursor: options.cursor } : {}),
        });
        assertCurrent();
        return {
            rows: page.users.map((profile): SessionAccessAccountSummaryV1 => ({
                kind: 'account',
                accountId: profile.id,
                name: profile.name,
                username: profile.username,
                firstName: profile.firstName,
                lastName: profile.lastName,
                avatarUrl: profile.avatar?.url ?? null,
            })),
            nextCursor: page.nextCursor,
        };
    });
}

export async function resolveSessionAccessPrincipals(options: SessionAccessRequestOptions & Readonly<{
    subjects: readonly PrincipalRefV1[];
}>): Promise<readonly SessionAccessPrincipalSummaryV1[]> {
    const unique = [...new Map(options.subjects.map((subject) => [JSON.stringify(subject), subject])).values()];
    if (unique.length === 0) return [];
    const assertCurrent = () => {
        if (options.signal?.aborted || options.isCurrent?.() === false) throw new SessionAccessApiError('session_access_stale_scope');
    };
    return await runWithServerRequestAuthorityForServerAccountScope({ scope: options.scope,
        activeRequest: async () => { throw new SessionAccessApiError('session_access_stale_scope'); },
    }, async authority => {
        assertCurrent();
        const body = ResolveSessionAccessPrincipalsRequestV1Schema.parse({ v: 1, subjects: unique });
        const response = await authority.request('/v1/session-access/principals/resolve', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
            ...(options.signal ? { signal: options.signal } : {}),
        });
        assertCurrent();
        if (!response.ok) throw createSessionAccessApiErrorFromResponse(await response.json().catch(() => null), response.status);
        const parsed = ResolveSessionAccessPrincipalsResponseV1Schema.parse(await response.json());
        const requested = new Set(unique.map((subject) => JSON.stringify(subject)));
        return parsed.principals.filter((principal) => {
            const ref = principal.kind === 'account' ? { kind: 'account', accountId: principal.accountId }
                : principal.kind === 'team' ? { kind: 'team', teamId: principal.teamId }
                    : { kind: 'group', teamId: principal.teamId, groupId: principal.groupId };
            return requested.has(JSON.stringify(ref));
        });
    });
}

/**
 * Resolve the one server-owned Team creation decision needed by a restored
 * New Session draft. This deliberately reuses the principal-resolution route
 * and its authorization/currentness owner; it is not a second Team policy API.
 */
export async function resolveSessionAccessCreationDecision(options: SessionAccessRequestOptions & Readonly<{
    teamId: string;
}>): Promise<SessionAccessCreationDecisionV1 | SessionAccessCreationRefusalV1 | null> {
    const assertCurrent = () => {
        if (options.signal?.aborted || options.isCurrent?.() === false) throw new SessionAccessApiError('session_access_stale_scope');
    };
    return await runWithServerRequestAuthorityForServerAccountScope({ scope: options.scope,
        activeRequest: async () => { throw new SessionAccessApiError('session_access_stale_scope'); },
    }, async authority => {
        assertCurrent();
        const body = ResolveSessionAccessPrincipalsRequestV1Schema.parse({ v: 1, subjects: [], creationTeamId: options.teamId });
        const response = await authority.request('/v1/session-access/principals/resolve', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
            ...(options.signal ? { signal: options.signal } : {}),
        });
        assertCurrent();
        if (!response.ok) throw createSessionAccessApiErrorFromResponse(await response.json().catch(() => null), response.status);
        const parsed = ResolveSessionAccessPrincipalsResponseV1Schema.parse(await response.json());
        // A member whose sign-in this Team does not accept gets the refusal the Session write would give.
        return parsed.creationRefusal ?? parsed.creationDecision ?? null;
    });
}
