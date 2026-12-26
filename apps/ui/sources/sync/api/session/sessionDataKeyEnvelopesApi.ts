import { type PatchSessionDataKeyEnvelopeRequestV1, type SessionDataKeyEnvelopeDuePageV1, type SessionDataKeyEnvelopeItemV1, type SessionDataKeyEnvelopeSummaryV1 } from '@happier-dev/protocol/sessions/encryption/sessionDataKeyEnvelopes';
import { runSessionDataKeyPreparationDetached } from '@happier-dev/protocol/sessions/encryption/sessionDataKeyPreparationPass';
import { sealCurrentSessionAccountRecipientV1, sealSessionEmbedRecipientEnvelopeV1 } from '@happier-dev/protocol/sessions/encryption/prepareSessionDataKeyEnvelopeItemV1';

import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { resolveAccountScopedCryptoMaterialFromCredentials } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { serverAccountScopedResourceKey } from '@/sync/domains/scope/serverAccountScope';
import { resolvePortableServerIdentityForRoutingId } from '@/sync/domains/server/resolvePortableServerIdentityForRoutingId';
import { mapAsyncCryptoBatchWithYield } from '@/sync/encryption/cryptoBatchYield';
import { SESSION_DATA_KEY_SEAL_CHUNK_SIZE } from '@/sync/encryption/directShareEncryption';
import { getRandomBytes } from '@/platform/cryptoRandom';
import {
    prepareCurrentSessionDataKeyEnvelopes,
    type CurrentSessionDataKeyEnvelopeTransport,
    type CurrentSessionPreparationOutcome,
    type CurrentSessionPreparationProgress,
} from '@/sync/encryption/prepareCurrentSessionDataKeyEnvelopes';
import { captureEncryptionGenerationCurrentness } from '@/sync/encryption/encryption';
import { readTransferableSessionKey } from '@/sync/encryption/readTransferableSessionDataKey';
import { readSessionMetadataLayoutVersion } from '@/sync/engine/sessions/parsePlainSessionPayload';
import { migrateSessionForSharing } from '@/sync/ops/sessions/migrateSessionForSharing';
import { updateSessionShareStatement } from '@/sync/ops/sessions/updateSessionShareStatement';
import { isApiTokenGrantTargetMemberV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { ACCOUNT_SCOPED_BLOB_V2_PREFIX } from '@happier-dev/protocol/crypto/accountScopedCipherEnvelope';
import { ACCOUNT_API_TOKENS_UPDATE_HTTP_PATH_V1, type AccountApiTokensUpdateHttpInputV1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { verifyEmbedSessionRecipientBindingV1, type EmbedSessionTargetsV1 } from '@happier-dev/protocol/embed/embedSessionRecipientBindingV1';
import { isEmbedStatementV2, renewEmbedSessionRecipientBindingV2, verifyEmbedSessionRecipientBindingV2 } from '@happier-dev/protocol/embed/embedSessionRecipientBindingV2';
import { readOwnApiTokenComputers } from '@/sync/ops/account/readOwnApiTokenComputers';
import { openSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import type { SessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { addRecipientsToShareStatementV1, shareStatementAdmitsAudienceAccountV1, shareStatementNamesRecipientV1, type ShareStatementV1 } from '@happier-dev/protocol/teams/shareStatementV1';
import {
    SessionSnapshotReadError,
} from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { createOperationAccountCurrentnessSource, fetchSessionByIdWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/fetchSessionByIdWithServerScope';
import { readSessionBatchForAuthority } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionBatchForAuthority';
import { createTaskLimiter } from '@/sync/runtime/orchestration/runTasksWithLimit';
import { isTerminalAuthError } from '@/sync/runtime/connectivity/authErrors';

import type { SessionAccessRequestOptions } from './sessionAccessApi';
import { SessionAccessApiError } from './sessionAccessHttpFailure';
import { readOwnTransferableSessionKey } from './refreshOwnSessionDataKey';
import { createEnvelopeTransport, readSessionDataKeyEnvelopeDuePage, runWithSessionEnvelopeAuthority, type SessionEnvelopeAuthorityOptions, type BoundEnvelopeAuthority, type BoundEnvelopeCollection, type SessionDataKeyEnvelopeCollectionState } from './sessionDataKeyEnvelopeTransport';
import { readServedSessionKeyRow } from './servedSessionKeyRow';
import { readSessionDetailAccessProjectionVersion } from './sessionDetailAccessProjection';
export type { SessionDataKeyEnvelopeCollectionState } from './sessionDataKeyEnvelopeTransport';

/**
 * The exact-Account transport for one Session's recipient data-key envelope
 * collection, and the production host that drives the canonical preparation pass
 * over it.
 *
 * The collection is the internal page an already-authorized manager works
 * through. Manual preparation enters the Session-access Action family once;
 * committed grants continue here without another approval. Pages have no
 * independent Action or per-page approval policy. What this collection
 * does share with the Collaboration surface beside it is the authority contract —
 * one captured Home/Account authority spans the Session snapshot, the local key
 * opening, and every GET/PATCH of the pass, so a page can never be sealed under
 * one Account and committed under another.
 */

export type SessionDataKeyEnvelopeRequestOptions = SessionAccessRequestOptions & Readonly<{
    sessionId: string;
}>;

async function runWithEnvelopeCollectionAuthority<TResult>(
    options: SessionDataKeyEnvelopeRequestOptions,
    operation: (bound: BoundEnvelopeCollection) => Promise<TResult>,
): Promise<TResult> {
    if (options.availability !== 'available') {
        throw new SessionAccessApiError('session_access_sharing_unavailable');
    }
    return await runWithSessionEnvelopeAuthority(options, bound => operation({ ...bound, sessionId: options.sessionId }));
}

/** From the owner metadata only this Account can seal, never from the Home's own row. */
function readOwnSessionMachineId(
    sessionId: string,
    envelope: SessionOwnerMetadataEnvelopeV1 | null | undefined,
    credentials: AuthCredentials | null | undefined,
    contentRoot: Uint8Array | undefined,
): string | null {
    if (envelope?.t !== 'encrypted' || !credentials) return null;
    try {
        const material = !envelope.c.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)
            ? resolveAccountScopedCryptoMaterialFromCredentials(credentials)
            : contentRoot ? { type: 'contentRoot' as const, contentRoot } : null;
        const opened = openSessionOwnerMetadataEnvelopeV1({ accountMode: 'e2ee', envelope, material });
        return opened.ok && opened.ownerMetadata.sessionId === sessionId
            ? opened.ownerMetadata.workspace?.machineId ?? null : null;
    } catch {
        return null;
    }
}

/** The keys of those Sessions this Account owns and that run on this Machine, read from what this device itself opens. */
export async function readOwnSessionKeysOnMachine({ authority, sessionIds, machineId, signal, assertCurrent }: Readonly<{
    authority: BoundEnvelopeAuthority['authority']; sessionIds: readonly string[]; machineId: string; signal?: AbortSignal; assertCurrent: () => void;
}>): Promise<Array<Readonly<{ sessionId: string; dataKey: Uint8Array }>>> {
    const { encryption, credentials } = authority.context;
    if (!encryption || sessionIds.length === 0) return [];
    const rows = await readSessionBatchForAuthority({ authority, sessionIds, ownerMetadataOnly: true,
        includeSnapshot: true, includeTurns: false, includeMessages: false, signal,
        accessProjectionVersion: readSessionDetailAccessProjectionVersion(authority.scope.serverId), assertCurrent });
    const contentRoot = await encryption.copyCurrentAccountContentRoot();
    const keys: Array<Readonly<{ sessionId: string; dataKey: Uint8Array }>> = [];
    try {
        for (const [sessionId, { detail }] of rows) {
            if (detail?.status !== 200 || detail.body.session.encryptionMode !== 'e2ee') continue;
            const { session } = detail.body;
            if (readOwnSessionMachineId(sessionId, session.ownerMetadata, credentials, contentRoot) !== machineId) continue;
            const opened = await readTransferableSessionKey({ session, encryption });
            if (opened) keys.push({ sessionId, dataKey: opened.dataKey });
        }
    } finally {
        contentRoot?.fill(0);
    }
    assertCurrent();
    return keys;
}

type StoredEmbed = SessionDataKeyEnvelopeDuePageV1['embeds'][number];
type ProvenEmbed = Readonly<{ recipientPublicKey: string; targets: EmbedSessionTargetsV1 }>;

/** What the owner's own proof says about an Embed or limited token. A limited token is given only the Sessions its owner named, an Embed also those on its computers. */
function proveEmbed(embed: StoredEmbed, owner: Readonly<{ contentRoot: Uint8Array; homeId: string; accountId: string }>): ProvenEmbed | null {
    const { contentRoot, homeId, accountId } = owner;
    const stated = verifyEmbedSessionRecipientBindingV2({ binding: embed.binding, contentRoot, expected: { homeId, accountId, tokenId: embed.embedTokenId } });
    if (stated) return { recipientPublicKey: stated.recipientPublicKey,
        targets: isEmbedStatementV2(stated) ? stated.grant.targets : { sessions: stated.grant.targets?.sessions ?? [], machines: [] } };
    return verifyEmbedSessionRecipientBindingV1({ binding: embed.binding, contentRoot, expected: { ...embed, homeId, accountId } }) ? embed : null;
}

/** A statement lists the owner's computers. It is signed again when they changed, with the rules it already has. */
async function renewStatedComputers(bound: BoundEnvelopeAuthority, embeds: readonly StoredEmbed[],
    owner: Readonly<{ contentRoot: Uint8Array; homeId: string }>): Promise<void> {
    const { authority, guard } = bound;
    const { accountId } = authority.scope;
    const limited = embeds.filter(embed => embed.binding.startsWith('v2.'));
    if (limited.length === 0) return;
    const computers = await readOwnApiTokenComputers({ request: authority.request, accountId, ...owner, signal: guard.signal });
    for (const { embedTokenId: tokenId, binding } of limited) {
        const embedSessionRecipientBinding = renewEmbedSessionRecipientBindingV2({ binding, computers, contentRoot: owner.contentRoot,
            expected: { homeId: owner.homeId, accountId, tokenId } });
        if (!embedSessionRecipientBinding || embedSessionRecipientBinding === binding) continue;
        // The Home refuses it when the token's rules changed meanwhile; the next pass reads the new statement.
        await authority.request(ACCOUNT_API_TOKENS_UPDATE_HTTP_PATH_V1, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tokenId, embedSessionRecipientBinding } satisfies AccountApiTokensUpdateHttpInputV1), signal: guard.signal });
    }
}

type OwnerProof = Readonly<{ shareStatement: ShareStatementV1 | undefined; readMachineId(): string | null }>;

/**
 * The one check before this pass seals anything. The list is a worklist, not a
 * decision: a person must be named by the opened Session's own share statement, and an Embed must carry the
 * owner's proof of its key and targets, with this Session among them.
 */
function isChosenByOwner(
    item: SessionDataKeyEnvelopeDuePageV1['items'][number],
    provenEmbeds: ReadonlyMap<string, ProvenEmbed>,
    owner: OwnerProof,
): boolean {
    const { sessionId, recipient } = item;
    if (recipient.kind === 'account') {
        return shareStatementNamesRecipientV1(owner.shareStatement, { kind: 'account', accountId: recipient.accountId });
    }
    const embed = provenEmbeds.get(recipient.embedTokenId);
    if (embed?.recipientPublicKey !== recipient.recipientPublicKey) return false;
    const session = { kind: 'session', sessionId } as const;
    return isApiTokenGrantTargetMemberV1(embed, session)
        || (embed.targets!.machines.length > 0 && isApiTokenGrantTargetMemberV1(embed, session, owner.readMachineId()));
}

/** Use the Home's current-grant page as the worklist for the recovering Account. */
export function deliverDueSessionDataKeyEnvelopes(
    options: SessionEnvelopeAuthorityOptions & Readonly<{ scopeGeneration: number; requestConcurrencyLimit: number }>,
): Promise<void> {
    const key = serverAccountScopedResourceKey(options.scope, 'session-envelope-due', String(options.scopeGeneration));
    return runSessionDataKeyPreparationDetached(key, () => runWithSessionEnvelopeAuthority(options, async bound => {
        const { authority, guard } = bound;
        const { encryption, credentials } = authority.context;
        if (!encryption) return;
        const currentness = captureEncryptionGenerationCurrentness(encryption, authority.scope);
        const isCurrent = () => guard.isCurrent() && currentness.isCurrent();
        const check = () => {
            if (!isCurrent()) throw new SessionAccessApiError('scope_changed');
        };
        const homeId = resolvePortableServerIdentityForRoutingId(authority.scope.serverId);
        const patch = createTaskLimiter(options.requestConcurrencyLimit);
        let cursor: string | null = null;
        do {
            check();
            const page = await readSessionDataKeyEnvelopeDuePage(bound, cursor);
            if (!page) return;
            check();
            if (page.items.length > 0 || page.embeds.length > 0) {
                const contentRoot = page.embeds.length > 0 ? await encryption.copyCurrentAccountContentRoot() : undefined;
                try {
                    check();
                    const owner = contentRoot && homeId ? { contentRoot, homeId } : null;
                    const provenEmbeds = new Map(page.embeds.flatMap(embed => {
                        const proven = owner && proveEmbed(embed, { ...owner, accountId: authority.scope.accountId });
                        return proven ? [[embed.embedTokenId, proven] as const] : [];
                    }));
                    if (owner) await renewStatedComputers(bound, page.embeds, owner);
                    check();
                    if (page.items.length === 0) { cursor = page.nextCursor; continue; }
                    const sessionIds = [...new Set(page.items.map(item => item.sessionId))];
                    const rows = await readSessionBatchForAuthority({ authority, sessionIds, ownerMetadataOnly: true,
                        includeSnapshot: true, includeTurns: false, includeMessages: false, signal: guard.signal,
                        accessProjectionVersion: readSessionDetailAccessProjectionVersion(authority.scope.serverId), assertCurrent: check });
                    const keys = new Map<string, ReturnType<typeof readTransferableSessionKey>>();
                    const prepared = await mapAsyncCryptoBatchWithYield(page.items, async (item): Promise<Readonly<{
                        sessionId: string;
                        request: PatchSessionDataKeyEnvelopeRequestV1;
                    }> | null> => {
                        const { sessionId, recipient } = item;
                        const detail = rows.get(sessionId)?.detail;
                        if (detail?.status !== 200 || detail.body.session.encryptionMode !== 'e2ee') return null;
                        let pending = keys.get(sessionId);
                        if (!pending) {
                            pending = readTransferableSessionKey({ session: detail.body.session, encryption });
                            keys.set(sessionId, pending);
                        }
                        const opened = await pending;
                        if (opened === null || !isCurrent()) return null;
                        const { dataKey: sessionDataKey, sharedMetadata } = opened;
                        const { ownerMetadata } = detail.body.session;
                        if (!isChosenByOwner(item, provenEmbeds, { shareStatement: sharedMetadata.teamShareStatementV1,
                            readMachineId: () => readOwnSessionMachineId(sessionId, ownerMetadata, credentials, contentRoot) })) return null;
                        switch (recipient.kind) {
                            case 'account': {
                                const sealed = await sealCurrentSessionAccountRecipientV1({
                                    currentRecipient: recipient.currentRecipient, accountId: recipient.accountId,
                                    actor: { accountId: authority.scope.accountId,
                                        readXWingPublicKey: async () => await encryption.readOwnAccountXWingPublicKey?.() },
                                    sessionDataKey, homeId: homeId ?? undefined, randomBytes: getRandomBytes,
                                });
                                if (sealed.kind !== 'prepared') return null;
                                return { sessionId, request: {
                                    entries: [sealed.entry], delivery: { kind: recipient.kind, directGrantId: recipient.directGrantId },
                                } };
                            }
                            case 'embed': {
                                if (!homeId) return null;
                                const { encryptedDataKey } = await sealSessionEmbedRecipientEnvelopeV1({
                                    ...recipient, serverIdentityId: homeId, accountId: authority.scope.accountId,
                                    sessionId, sessionDataKey, randomBytes: getRandomBytes,
                                });
                                return { sessionId, request: { delivery: recipient, encryptedDataKey } };
                            }
                        }
                    }, { chunkSize: SESSION_DATA_KEY_SEAL_CHUNK_SIZE, isCurrent });
                    const submissions = await Promise.allSettled(prepared.flatMap(work => work ? [patch(async () => {
                        check();
                        try {
                            await createEnvelopeTransport({ ...bound, sessionId: work.sessionId })
                                .patchPage(work.request);
                        } catch (error) {
                            // Current access and readiness can change after discovery. Other grants in the page can still settle.
                            if (!(error instanceof SessionAccessApiError) || !(
                                error.code === 'recipient_changed' || error.code === 'recipient_key_unavailable'
                                || error.code === 'session_not_found' || error.code === 'forbidden'
                                || error.code === 'session_data_key_unavailable' || error.code === 'data_key_not_required'
                            )) throw error;
                        }
                    })] : []));
                    const failure = submissions.find(result => result.status === 'rejected');
                    if (failure?.status === 'rejected') throw failure.reason;
                } finally {
                    contentRoot?.fill(0);
                }
            }
            cursor = page.nextCursor;
        } while (cursor !== null);
    }), { startAfterInFlight: true });
}

/**
 * The collection alone: the one transport for default discovery, the explicit
 * `state=all` diagnostic, and the preparation pass. Each call captures and
 * releases its own exact authority.
 */
export function createSessionDataKeyEnvelopeClient(
    options: SessionDataKeyEnvelopeRequestOptions & Readonly<{
        state?: SessionDataKeyEnvelopeCollectionState;
    }>,
): CurrentSessionDataKeyEnvelopeTransport {
    return {
        fetchPage: async (cursor) => await runWithEnvelopeCollectionAuthority(
            options,
            async bound => await createEnvelopeTransport(bound, options.state).fetchPage(cursor),
        ),
        patchPage: async (request) => await runWithEnvelopeCollectionAuthority(
            options,
            async bound => await createEnvelopeTransport(bound).patchPage(request),
        ),
    };
}

/**
 * One page of the Home-owned Session audience, read without opening or sealing
 * any key.
 *
 * Both the mounted editor's default discovery and its `Show all recipients`
 * expansion come through here, so the aggregate the manager reads and the
 * worklist the pass walks can never disagree about what the Home said.
 */
export type SessionDataKeyEnvelopeCollectionPage =
    | Readonly<{
        status: 'not_required';
        summary: null;
        items: readonly [];
        nextCursor: null;
    }>
    | Readonly<{
        status: 'required';
        /** Continuation pages omit the aggregate; a cursorless page must provide it. */
        summary: SessionDataKeyEnvelopeSummaryV1 | null;
        items: readonly SessionDataKeyEnvelopeItemV1[];
        nextCursor: string | null;
    }>;

const NOT_REQUIRED_PAGE: SessionDataKeyEnvelopeCollectionPage = Object.freeze({
    status: 'not_required', summary: null, items: [] as const, nextCursor: null,
});

export async function readSessionDataKeyEnvelopeCollectionPage(
    options: SessionDataKeyEnvelopeRequestOptions & Readonly<{
        state?: SessionDataKeyEnvelopeCollectionState;
        cursor?: string | null;
    }>,
): Promise<SessionDataKeyEnvelopeCollectionPage> {
    try {
        const cursor = options.cursor ?? null;
        const page = await createSessionDataKeyEnvelopeClient(options).fetchPage(cursor);
        if (page.status === 'not_required') return NOT_REQUIRED_PAGE;
        if (cursor === null && page.summary === null) {
            throw new Error('Cursorless Session data-key discovery omitted its summary');
        }
        return { status: 'required', summary: page.summary, items: page.items, nextCursor: page.nextCursor };
    } catch (error) {
        // A Home that rejects the whole collection as not required is saying the same
        // thing the plain page says: there is nothing here to prepare.
        if (error instanceof SessionAccessApiError && error.code === 'data_key_not_required') {
            return NOT_REQUIRED_PAGE;
        }
        throw error;
    }
}

/**
 * The Session key this pass may reseal: opened from the served row and proven to be this
 * Session's by its own shared metadata, never taken from the hydrated key map, which proves
 * nothing about which resource the Home named. Layout 0 proves nothing either, so the first
 * share of a historical Session moves it to layout 1 once through the tuple owner
 * (`session.access.layout.update`) and reads the row again.
 */
async function openBoundSessionKey(
    bound: BoundEnvelopeCollection,
    isCurrent: () => boolean,
): ReturnType<typeof readTransferableSessionKey> {
    const check = () => {
        if (!isCurrent()) throw new SessionAccessApiError('scope_changed');
    };
    const readRow = () => readServedSessionKeyRow({ authority: bound.authority, sessionId: bound.sessionId, check });
    let row = await readRow();
    if (!isCurrent()) return null;
    // Only a Session this device holds an envelope for can be moved; without one there is nothing to share.
    if (row && typeof row.dataEncryptionKey === 'string' && readSessionMetadataLayoutVersion(row.metadataLayoutVersion) === 0) {
        await migrateSessionForSharing({ scope: bound.authority.scope, sessionId: bound.sessionId, isCurrent });
        if (!isCurrent()) return null;
        row = await readRow();
        if (!isCurrent()) return null;
    }
    return await readOwnTransferableSessionKey({ authority: bound.authority, sessionId: bound.sessionId, session: row,
        check, signal: bound.guard.signal });
}

/** A Session's own key, for the computer its person moves that Session to. */
export async function readSessionDataKeyForMove(
    options: Pick<SessionDataKeyEnvelopeRequestOptions, 'scope' | 'sessionId' | 'isCurrent' | 'signal'>,
): Promise<Uint8Array | null> {
    return await runWithSessionEnvelopeAuthority(options, async bound =>
        (await openBoundSessionKey({ ...bound, sessionId: options.sessionId }, bound.guard.isCurrent))?.dataKey ?? null);
}

/**
 * One preparation pass for the current Session, under one captured authority.
 *
 * The admitted Session context supplies the storage mode, and the served row supplies the
 * caller's own envelope with the metadata that proves it is this Session's. Neither is derived
 * from the other — an E2EE Session whose envelope this device cannot open must stay
 * distinguishable from a plain Session that never had one.
 */
export async function prepareSessionDataKeyEnvelopesForScope(
    options: SessionDataKeyEnvelopeRequestOptions & Readonly<{
        reprepareRecipientAccountId?: string;
        onProgress?: ((progress: CurrentSessionPreparationProgress) => void) | undefined;
    }>,
): Promise<CurrentSessionPreparationOutcome> {
    return await runWithEnvelopeCollectionAuthority(options, async bound => {
        const encryption = bound.authority.context.encryption;
        // The context carries the envelope bytes, so bind the Account-encryption generation
        // before asking for it. Capturing after this await could bless a retired envelope under a
        // newer generation of the same Account owner.
        const encryptionCurrentness = captureEncryptionGenerationCurrentness(encryption, {
            serverId: bound.authority.scope.serverId,
            sessionId: bound.sessionId,
        });
        const isCurrent = () => bound.guard.isCurrent() && encryptionCurrentness.isCurrent();
        const credentials = bound.authority.context.credentials;
        if (!credentials) throw new Error('Session request requires credentials');
        const currentness = createOperationAccountCurrentnessSource({ credentials,
            request: bound.authority.request, serverId: bound.authority.scope.serverId });
        let context: Awaited<ReturnType<typeof fetchSessionByIdWithServerScope>>;
        try {
            context = await fetchSessionByIdWithServerScope({
                authority: bound.authority, serverId: bound.authority.scope.serverId, sessionId: bound.sessionId,
                contentDemand: 'encryption-context', activeCredentials: credentials,
                activeEncryption: encryption, activeRequest: bound.authority.request,
                sessionDataKeys: new Map(), sessionDataKeyEnvelopes: new Map(),
                accountCurrentnessSource: currentness, isCurrent, signal: bound.guard.signal,
                applySessions: () => {}, log: { log() {} },
            });
        } catch (error) {
            if (error instanceof SessionSnapshotReadError && error.errorCode === 'stale_response') {
                return {
                    status: 'scope_changed',
                    preparedCount: 0,
                    skippedCount: 0,
                    summary: null,
                    recipientsNeedingSetup: [],
                    invalidBindingRecipients: [],
                };
            }
            if (isTerminalAuthError(error)) throw new SessionSnapshotReadError('unauthorized');
            throw error;
        } finally {
            currentness.dispose();
        }
        if (!isCurrent() || context.errorCode === 'stale_response') {
            return {
                status: 'scope_changed',
                preparedCount: 0,
                skippedCount: 0,
                summary: null,
                recipientsNeedingSetup: [],
                invalidBindingRecipients: [],
            };
        }
        const keyUnavailable = context.errorCode === 'session_key_unavailable' || context.errorCode === 'session_key_invalid';
        if (!context.ok && !keyUnavailable) throw new SessionSnapshotReadError(context.errorCode ?? 'unavailable', context.httpStatus);
        // These two admitted context outcomes identify E2EE material that cannot
        // be transferred; a legacy Account reader likewise contributes no standalone key.
        const sessionEncryptionMode = keyUnavailable ? 'e2ee' : context.encryptionMode;
        if (sessionEncryptionMode !== 'plain' && sessionEncryptionMode !== 'e2ee') throw new SessionSnapshotReadError('invalid_response');
        const capturedEncryptionScope = sessionEncryptionMode === 'e2ee'
            ? encryptionCurrentness.capturedScope
            : null;
        // A keyless plain Session opens nothing at all. A stale envelope on a Session the Home now
        // reports as plain is not a reason to run recipient cryptography, so this is decided from
        // the mode rather than from whether some bytes happen to be present.
        const sessionKey = sessionEncryptionMode === 'plain' || !encryption
            ? null
            : await openBoundSessionKey(bound, isCurrent);
        if (!isCurrent()) {
            return {
                status: 'scope_changed',
                preparedCount: 0,
                skippedCount: 0,
                summary: null,
                recipientsNeedingSetup: [],
                invalidBindingRecipients: [],
            };
        }
        // Choosing one person here is a share: it names them first.
        let shareStatement = sessionKey?.sharedMetadata.teamShareStatementV1;
        const chosenAccountId = options.reprepareRecipientAccountId;
        if (sessionKey && chosenAccountId !== undefined && !shareStatementAdmitsAudienceAccountV1(shareStatement, chosenAccountId)) {
            const subject = { kind: 'account', accountId: chosenAccountId } as const;
            await updateSessionShareStatement({ scope: bound.authority.scope, sessionId: bound.sessionId, key: sessionKey, change: { kind: 'add', subject }, isCurrent });
            shareStatement = addRecipientsToShareStatementV1(shareStatement, [subject]) ?? undefined;
        }
        return await prepareCurrentSessionDataKeyEnvelopes({
            actor: { accountId: bound.authority.scope.accountId,
                readXWingPublicKey: async () => await encryption?.readOwnAccountXWingPublicKey?.() },
            sessionEncryptionMode,
            scope: {
                session: { serverId: bound.authority.scope.serverId, sessionId: bound.sessionId },
            },
            transport: createEnvelopeTransport(bound, options.reprepareRecipientAccountId === undefined ? 'action_required' : 'all'),
            ...(options.reprepareRecipientAccountId === undefined ? {} : { reprepareRecipientAccountId: options.reprepareRecipientAccountId }),
            sessionDataKey: sessionKey?.dataKey ?? null,
            shareStatement,
            isHostScopeCurrent: bound.guard.isCurrent,
            // The same Account encryption owner that opened the key above decides whether that key
            // is still current when the page is committed.
            ...(encryption ? {
                encryption,
                ...(capturedEncryptionScope ? { capturedEncryptionScope } : {}),
            } : {}),
            ...(options.onProgress ? { onProgress: options.onProgress } : {}),
        });
    });
}


/**
 * Reuse one exact-scope pass and deliberately detach it from a mounted editor.
 * The underlying authority guard still stops credential/Home changes; closing a
 * popover merely stops that view from observing progress and never cancels work.
 */
export function prepareSessionDataKeyEnvelopesDetached(
    options: Omit<SessionDataKeyEnvelopeRequestOptions, 'isCurrent' | 'signal'> & Readonly<{
        reprepareRecipientAccountId?: string;
        onProgress?: ((progress: CurrentSessionPreparationProgress) => void) | undefined;
    }>,
): Promise<CurrentSessionPreparationOutcome> {
    const key = serverAccountScopedResourceKey(options.scope, 'session-envelope-preparation',
        JSON.stringify([options.sessionId, options.reprepareRecipientAccountId ?? null]));
    return runSessionDataKeyPreparationDetached(key, async () => await prepareSessionDataKeyEnvelopesForScope({
        scope: options.scope,
        sessionId: options.sessionId,
        availability: options.availability,
        ...(options.reprepareRecipientAccountId === undefined ? {} : { reprepareRecipientAccountId: options.reprepareRecipientAccountId }),
        ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    }));
}
