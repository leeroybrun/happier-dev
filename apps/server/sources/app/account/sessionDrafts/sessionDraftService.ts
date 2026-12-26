import type { ReadyAccountEncryptionTransitionFence } from '@/app/encryption/accountEncryptionTransition';
import { readAccountScopedTargetWritesRejectionInTx, readAccountScopedWritesRejectionInTx, type AccountScopedWritePolicyChanged } from '@/app/encryption/accountScopedWritePolicy';
import { SESSION_DRAFT_NEW_SESSION_ADDRESS_PREFIX_V1, SESSION_DRAFT_SOCKET_EVENT, canonicalSessionDraftAddressV1, type SessionDraftExpectedRevisionV1 } from '@happier-dev/protocol/drafts/sessionDrafts';
import { SESSION_DRAFT_V2_SOCKET_EVENT, SessionDraftStoredContentEnvelopeV2StoredSchema, buildSessionDraftAccountChangeEntityIdV2, canonicalSessionDraftAddressV2, isSessionDraftAddressV1, isSessionDraftContentV1, isAccountOwnedDraftAddressV2, type SessionDraftAddressKindV2, type SessionDraftAddressV2, type SessionDraftListResponseV2, type SessionDraftMutateResponseV2, type SessionDraftReadResponseV2, type SessionDraftRecordV2, type SessionDraftStoredContentEnvelopeV2, type AccountOwnedDraftAddressV2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { pluginJsonValuesEqual } from '@happier-dev/protocol/plugins/contributions/jsonSchemaValues';
import { type AccountEncryptionMigrateSessionDraftsDirective } from '@happier-dev/protocol/account/encryptionMigrate';
import * as privacyKit from "privacy-kit";

import { closeDraftEphemeralRunnerActivationsInTx } from "@/app/ephemeralRunner/activationLifecycle";
import { acquireAccountSessionOwnerMetadataFenceInTx } from "@/app/encryption/accountSessionOwnerMetadataFence";
import { markAccountChanged, markAccountChangesBatch } from "@/app/changes/markAccountChanged";
import { resolveEffectiveAccountEncryptionModeFromAccountRow } from "@/app/encryption/accountEncryptionMode";
import { eventRouter } from "@/app/events/eventRouter";
import { acquireUserKvRowLockInTx, applyUserKvMutationsInTx, UserKvMutationConflictError } from "@/app/kv/kvMutate";
import { buildSessionAccessWhere } from "@/app/session/access/sessionAccessWhere";
import type { SessionAccessAuthentication } from "@/app/session/access/sessionAccessAuthentication";
import { afterTx, inReadSnapshot, inTx, type Tx } from "@/storage/inTx";
import { db } from "@/storage/db";
import { portableQueryChunks } from "@/storage/portableQueryChunks";

import {
    ACCOUNT_SESSION_DRAFT_KV_PREFIX,
    parseSessionDraftPhysicalKey,
    sessionDraftPhysicalKey,
    sessionDraftPhysicalKeySessionPrefix,
} from "./sessionDraftPhysicalKey";

export type SessionDraftAddressEpoch = "v1" | "v2";

export type SessionDraftMutationServiceResult = SessionDraftMutateResponseV2
    | AccountScopedWritePolicyChanged
    | Readonly<{ status: "epochUnavailable" }>
    | Readonly<{ status: "sessionUnavailable" }>
    | Readonly<{ status: "invalidContentMode" }>
    | Readonly<{ status: "invalidAddressBinding" }>;

export type SessionDraftReadServiceResult = SessionDraftReadResponseV2
    | Readonly<{ status: "epochUnavailable" }>;

export type SessionDraftAccountMigrationResult =
    | Readonly<{ status: "applied"; records: readonly SessionDraftRecordV2[] }>
    | Readonly<{
        status: "requires_upgrade" | "migration_incomplete";
    }>
    | Readonly<{
        status: "source_mismatch";
        address?: AccountOwnedDraftAddressV2;
        currentRevision?: number;
    }>;

export type SessionDraftAccountMigrationPostStateResult =
    | Readonly<{ status: "matched"; records: readonly SessionDraftRecordV2[] }>
    | Readonly<{ status: "requires_upgrade" | "mismatch" }>;


const SESSION_DRAFT_ROW_SELECT = {
    key: true,
    value: true,
    version: true,
    createdAt: true,
    updatedAt: true,
} as const;

const SESSION_DRAFT_ACCOUNT_ROW_SELECT = {
    accountId: true,
    ...SESSION_DRAFT_ROW_SELECT,
} as const;

const UTF8_ENCODER = new TextEncoder();
const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true });

type SessionDraftKvRow = Readonly<{
    key: string;
    value: Uint8Array | null;
    version: number;
    createdAt: Date;
    updatedAt: Date;
}>;

export function encodeSessionDraftContentForKv(
    content: SessionDraftStoredContentEnvelopeV2 | null,
): string | null {
    return content === null
        ? null
        : privacyKit.encodeBase64(UTF8_ENCODER.encode(JSON.stringify(content)));
}

export function decodeSessionDraftContentFromKv(
    value: Uint8Array | null,
): SessionDraftStoredContentEnvelopeV2 | null {
    if (value === null) return null;
    let raw: unknown;
    try {
        raw = JSON.parse(UTF8_FATAL_DECODER.decode(value));
    } catch {
        throw new Error("Stored session draft content is malformed");
    }
    const parsed = SessionDraftStoredContentEnvelopeV2StoredSchema.safeParse(raw);
    if (!parsed.success) throw new Error("Stored session draft content is malformed");
    return parsed.data;
}

function mapRow(row: SessionDraftKvRow, address?: SessionDraftAddressV2): SessionDraftRecordV2 {
    const resolvedAddress = address ?? parseSessionDraftPhysicalKey(row.key);
    if (!resolvedAddress) throw new Error("Stored session draft key is malformed");
    return {
        address: resolvedAddress,
        revision: row.version,
        content: decodeSessionDraftContentFromKv(row.value),
        createdAt: row.createdAt.getTime(),
        updatedAt: row.updatedAt.getTime(),
    };
}

function buildSessionDraftReadAccessWhere(tx: Tx, accountId: string, authentication: SessionAccessAuthentication) {
    return buildSessionAccessWhere({ tx, accountId, capability: "readTranscript", mode: "effective_access_v1", authentication });
}

/**
 * Account-owned drafts follow Account mode. Session-bound drafts consume the
 * canonical readable-Session decision and retain Account-private visibility.
 */
async function resolveAddressMode(
    tx: Tx,
    accountId: string,
    address: SessionDraftAddressV2,
    authentication: SessionAccessAuthentication,
): Promise<"plain" | "e2ee" | null> {
    if (isAccountOwnedDraftAddressV2(address)) {
        const account = await tx.account.findUnique({
            where: { id: accountId },
            select: { encryptionMode: true },
        });
        if (!account) return null;
        const resolved = resolveEffectiveAccountEncryptionModeFromAccountRow(account);
        return resolved.status === "ready" ? resolved.mode : null;
    }
    const session = await tx.session.findFirst({
        where: {
            AND: [
                { id: address.sessionId },
                await buildSessionDraftReadAccessWhere(tx, accountId, authentication),
            ],
        },
        select: { encryptionMode: true },
    });
    if (!session) return null;
    return session.encryptionMode === "plain" ? "plain" : "e2ee";
}

function contentMatchesAddress(
    content: SessionDraftStoredContentEnvelopeV2 | null,
    address: SessionDraftAddressV2,
): boolean {
    if (content === null || content.t === "encrypted") return true;
    return canonicalSessionDraftAddressV2(content.v.address)
        === canonicalSessionDraftAddressV2(address);
}

function contentMatchesMode(
    content: SessionDraftStoredContentEnvelopeV2 | null,
    mode: "plain" | "e2ee",
): boolean {
    return content === null || (mode === "plain" ? content.t === "plain" : content.t === "encrypted");
}

/**
 * V1 addresses keep their exact released hint/event shape. V2-only addresses
 * publish a version-specific hint and socket event whose discriminators the
 * strict V1 parsers reject, so a released client ignores them instead of
 * feeding an unknown address into its V1 draft handler.
 */
function buildDraftMutationPublication(
    params: Readonly<{
        accountId: string;
        address: SessionDraftAddressV2;
        record: SessionDraftRecordV2;
    }>,
) {
    const status = params.record.content === null ? "deleted" as const : "present" as const;
    const addressV1 = isSessionDraftAddressV1(params.address) && isSessionDraftContentV1(params.record.content)
        ? params.address
        : null;
    const hint = addressV1
        ? {
            v: 1 as const,
            sessionDraft: true as const,
            address: addressV1,
            revision: params.record.revision,
            status,
        }
        : {
            v: 2 as const,
            sessionDraftV2: true as const,
            address: params.address,
            revision: params.record.revision,
            status,
        };
    return {
        accountId: params.accountId,
        entityId: buildSessionDraftAccountChangeEntityIdV2(params.address),
        hint,
        payload: {
            type: addressV1 ? SESSION_DRAFT_SOCKET_EVENT : SESSION_DRAFT_V2_SOCKET_EVENT,
            ...hint,
        },
        recipientFilter: isAccountOwnedDraftAddressV2(params.address)
            ? ({ type: "user-scoped-only" } as const)
            : ({ type: "all-interested-in-session", sessionId: params.address.sessionId } as const),
    };
}

export async function publishDraftMutationInTx(
    tx: Tx,
    params: Readonly<{
        accountId: string;
        address: SessionDraftAddressV2;
        record: SessionDraftRecordV2;
    }>,
): Promise<void> {
    const publication = buildDraftMutationPublication(params);
    await markAccountChanged(tx, {
        accountId: publication.accountId,
        kind: "account",
        entityId: publication.entityId,
        hint: publication.hint,
    });
    afterTx(tx, () => {
        eventRouter.emitEphemeral({
            userId: publication.accountId,
            payload: publication.payload,
            recipientFilter: publication.recipientFilter,
        });
    });
}

async function publishDraftMutationsBatchInTx(
    tx: Tx,
    mutations: readonly Readonly<{
        accountId: string;
        address: SessionDraftAddressV2;
        record: SessionDraftRecordV2;
    }>[],
): Promise<void> {
    if (mutations.length === 0) return;
    if (mutations.length === 1) {
        await publishDraftMutationInTx(tx, mutations[0]!);
        return;
    }
    const publications = mutations.map(buildDraftMutationPublication);
    await markAccountChangesBatch(
        tx,
        publications.map((publication) => ({
            accountIds: [publication.accountId],
            entityId: publication.entityId,
            hint: publication.hint,
        })),
    );
    afterTx(tx, () => {
        for (const publication of publications) {
            eventRouter.emitEphemeral({
                userId: publication.accountId,
                payload: publication.payload,
                recipientFilter: publication.recipientFilter,
            });
        }
    });
}

async function readRowInTx(
    tx: Tx,
    accountId: string,
    key: string,
): Promise<SessionDraftKvRow | null> {
    return await tx.userKVStore.findUnique({
        where: { accountId_key: { accountId, key } },
        select: SESSION_DRAFT_ROW_SELECT,
    });
}

/** Discover the retained draft bindings which need the Session deletion lifecycle. */
export async function readDraftBoundSessionIdsInTx(tx: Tx, accountId: string): Promise<string[]> {
    const rows = await tx.userKVStore.findMany({
        where: { accountId, key: { startsWith: ACCOUNT_SESSION_DRAFT_KV_PREFIX }, value: { not: null } },
        select: { key: true },
    });
    return rows.flatMap(({ key }) => {
        const address = parseSessionDraftPhysicalKey(key);
        return address && !isAccountOwnedDraftAddressV2(address) ? [address.sessionId] : [];
    });
}

/**
 * Tombstones every draft address bound to the Session across a set of Accounts
 * in one batched sweep. Parsed canonical addresses and the encoded segment
 * prefix keep one Session from matching a sibling whose id shares its leading
 * characters.
 */
export async function tombstoneSessionDraftsForLifecycleInTx(
    tx: Tx,
    params: Readonly<{ accountIds: readonly string[]; sessionId: string }>,
): Promise<boolean> {
    return tombstoneSessionDraftsForSessionsInTx(tx, new Map([[params.sessionId, params.accountIds]]));
}

function sessionBoundDraftKeys(sessionId: string) {
    const mainKey = sessionDraftPhysicalKey({ kind: "session", sessionId });
    return [
        ...(mainKey ? [{ key: mainKey }] : []),
        { key: { startsWith: sessionDraftPhysicalKeySessionPrefix(sessionId) } },
    ];
}

export async function hasSessionBoundDraft(input: Readonly<{
    accountId: string;
    sessionId: string;
    access: { kind: "admitted-runtime" } | { kind: "owner"; authentication: SessionAccessAuthentication };
}>): Promise<boolean | null> {
    return await inReadSnapshot(async tx => {
        if (input.access.kind === "owner") {
            const readable = await buildSessionDraftReadAccessWhere(tx, input.accountId, input.access.authentication);
            const session = await tx.session.findFirst({
                where: { id: input.sessionId, accountId: input.accountId, encryptionMode: "plain", AND: [readable] },
                select: { id: true },
            });
            if (!session) return null;
        }
        return (await tx.userKVStore.findFirst({
            where: { accountId: input.accountId, value: { not: null }, OR: sessionBoundDraftKeys(input.sessionId) },
            select: { key: true },
        })) !== null;
    });
}

/**
 * Someone who lost access keeps their own unsent text hidden; it goes with the Session. They hear nothing of it, so
 * no Account change or cursor is needed. Everybody a Session change was ever published to is asked: drafts have no
 * index by Session alone.
 */
export async function deleteHiddenSessionDraftsInTx(tx: Tx, sessionIds: readonly string[], ownerAccountId: string): Promise<void> {
    for (const chunk of portableQueryChunks({ values: sessionIds, bindingsPerValue: 1, fixedBindings: 2 })) {
        const others = await tx.accountChange.findMany({
            where: { sessionId: { in: [...chunk] }, accountId: { not: ownerAccountId } },
            select: { sessionId: true, accountId: true },
            distinct: ["sessionId", "accountId"],
        });
        const drafts = others.flatMap(({ sessionId, accountId }) => sessionId ? [{ accountId, OR: sessionBoundDraftKeys(sessionId) }] : []);
        for (const draftChunk of portableQueryChunks({ values: drafts, bindingsPerValue: 3, fixedBindings: 1 })) {
            await tx.userKVStore.deleteMany({ where: { value: { not: null }, OR: [...draftChunk] } });
        }
    }
}

export async function tombstoneSessionDraftsForSessionsInTx(
    tx: Tx,
    accountIdsBySession: ReadonlyMap<string, readonly string[]>,
): Promise<boolean> {
    const scopes = [...accountIdsBySession].flatMap(([sessionId, accountIds]) => {
        const keyMatchers = sessionBoundDraftKeys(sessionId);
        return portableQueryChunks({
            values: [...new Set(accountIds)], bindingsPerValue: 1, fixedBindings: keyMatchers.length + 2,
        }).map(accountChunk => ({ accountChunk, keyMatchers }));
    });
    const targetsByAccount = new Map<string, Array<{ row: SessionDraftKvRow; address: SessionDraftAddressV2 }>>();
    for (const chunk of portableQueryChunks({
        values: scopes,
        bindingsPerValue: ({ accountChunk, keyMatchers }) => accountChunk.length + keyMatchers.length,
        fixedBindings: 2, // Non-null filter and Prisma offset bind.
    })) {
        const rows = await tx.userKVStore.findMany({
            where: {
                value: { not: null },
                OR: chunk.map(({ accountChunk, keyMatchers }) => ({
                    accountId: { in: [...accountChunk] },
                    OR: keyMatchers,
                })),
            },
            orderBy: [{ accountId: "asc" }, { key: "asc" }],
            select: SESSION_DRAFT_ACCOUNT_ROW_SELECT,
        });
        for (const row of rows) {
            const address = parseSessionDraftPhysicalKey(row.key);
            if (!address || isAccountOwnedDraftAddressV2(address)
                || !accountIdsBySession.get(address.sessionId)?.includes(row.accountId)) continue;
            const list = targetsByAccount.get(row.accountId) ?? [];
            list.push({ row, address });
            targetsByAccount.set(row.accountId, list);
        }
    }
    if (targetsByAccount.size === 0) return false;

    const allTargets: Array<{ accountId: string; row: SessionDraftKvRow; address: SessionDraftAddressV2 }> = [];
    for (const [accountId, targets] of targetsByAccount) {
        const application = await applyUserKvMutationsInTx(
            tx,
            { uid: accountId },
            targets.map(({ row }) => ({ key: row.key, value: null, version: row.version })),
        );
        if (!application.success) {
            throw new Error("Session draft lifecycle tombstone lost its transactional revision");
        }
        for (const target of targets) {
            allTargets.push({ accountId, ...target });
        }
    }

    // The KV CAS result has revisions but not persisted timestamps. Read those
    // facts together across matching accounts while retaining census order for publication.
    const updatedByAccountAndKey = new Map<string, SessionDraftKvRow>();
    const compositeKey = (accountId: string, key: string) => `${accountId}\u0000${key}`;
    for (const chunk of portableQueryChunks({
        values: allTargets,
        bindingsPerValue: 2,
        fixedBindings: 1, // Prisma offset bind.
    })) {
        const updated = await tx.userKVStore.findMany({
            where: {
                OR: chunk.map(({ accountId, row }) => ({ accountId, key: row.key })),
            },
            select: SESSION_DRAFT_ACCOUNT_ROW_SELECT,
        });
        for (const row of updated) {
            updatedByAccountAndKey.set(compositeKey(row.accountId, row.key), row);
        }
    }
    const publications = allTargets.map(({ accountId, row, address }) => {
        const updated = updatedByAccountAndKey.get(compositeKey(accountId, row.key));
        if (!updated) throw new Error("Session draft lifecycle tombstone row disappeared");
        return {
            accountId,
            address,
            record: mapRow(updated, address),
        };
    });
    await publishDraftMutationsBatchInTx(tx, publications);
    return true;
}

/**
 * Tombstones every draft address bound to the Session — the main composer draft
 * plus its Run, discussion and new-discussion drafts — in one lifecycle
 * transaction. Parsed canonical addresses and the encoded segment prefix keep
 * one Session from matching a sibling whose id shares its leading characters.
 */
export async function tombstoneSessionDraftForLifecycleInTx(
    tx: Tx,
    params: Readonly<{ accountId: string; sessionId: string }>,
): Promise<boolean> {
    return await tombstoneSessionDraftsForLifecycleInTx(tx, {
        accountIds: [params.accountId],
        sessionId: params.sessionId,
    });
}

/** Conversion and exact replay consume the same Account-owned draft census. */
async function readAccountOwnedDraftRowsInTx(tx: Tx, accountId: string): Promise<SessionDraftKvRow[]> {
    const rows = await tx.userKVStore.findMany({
        where: {
            accountId,
            key: { startsWith: ACCOUNT_SESSION_DRAFT_KV_PREFIX },
            value: { not: null },
        },
        orderBy: { key: "asc" },
        select: SESSION_DRAFT_ROW_SELECT,
    });
    return rows.filter(row => {
        const address = parseSessionDraftPhysicalKey(row.key);
        // Unknown reserved rows are not evidence of Session ownership. Keep
        // them in the census so conversion refuses rather than stranding data.
        return address === null || isAccountOwnedDraftAddressV2(address);
    });
}

function hasSuccessorDraftRows(rows: readonly SessionDraftKvRow[]): boolean {
    return rows.some((row) => {
        const address = parseSessionDraftPhysicalKey(row.key);
        return !address || !isSessionDraftAddressV1(address)
            || !isSessionDraftContentV1(decodeSessionDraftContentFromKv(row.value));
    });
}

/**
 * Rewrites every canonical Account-owned draft in the incumbent
 * atomic Account migration transaction. Session-bound drafts keep their owner.
 */
export async function migrateNewSessionDraftsForAccountModeInTx(
    tx: Tx,
    params: Readonly<{
        accountId: string;
        toMode: "plain" | "e2ee";
        directive?: AccountEncryptionMigrateSessionDraftsDirective;
        fence?: ReadyAccountEncryptionTransitionFence;
    }>,
): Promise<SessionDraftAccountMigrationResult> {
    const rows = await readAccountOwnedDraftRowsInTx(tx, params.accountId);
    // Only the explicitly capable directive may replace successor content;
    // the unversioned writer cannot safely preserve its authoring intent.
    if (!(params.directive && "v" in params.directive && params.directive.v === 2)
        && hasSuccessorDraftRows(rows)) {
        return { status: "requires_upgrade" };
    }
    if (!params.directive) {
        return rows.length === 0
            ? { status: "applied", records: [] }
            : { status: "requires_upgrade" };
    }

    const incomingByKey = new Map<
        string,
        AccountEncryptionMigrateSessionDraftsDirective["items"][number]
    >();
    for (const item of params.directive.items) {
        const key = sessionDraftPhysicalKey(item.address);
        if (!key || incomingByKey.has(key)
            || !contentMatchesMode(item.content, params.toMode)
            || !contentMatchesAddress(item.content, item.address)) {
            return { status: "migration_incomplete" };
        }
        incomingByKey.set(key, item);
    }
    if (incomingByKey.size !== rows.length) return { status: "migration_incomplete" };
    for (const row of rows) {
        const item = incomingByKey.get(row.key);
        if (!item) return { status: "migration_incomplete" };
        if (item.expectedRevision !== row.version) return {
            status: "source_mismatch", address: item.address, currentRevision: row.version,
        };
    }
    if (rows.length === 0) return { status: "applied", records: [] };
    const writes = params.directive.items.flatMap(item => item.content?.t === 'encrypted'
        ? [{ kind: 'account_session_draft_private_payload' as const, ciphertext: item.content.c }]
        : []);
    if (await readAccountScopedTargetWritesRejectionInTx(tx, params.accountId, params.toMode, writes, params.fence)) {
        return { status: "migration_incomplete" };
    }

    const application = await applyUserKvMutationsInTx(
        tx,
        { uid: params.accountId },
        rows.map((row) => {
            const item = incomingByKey.get(row.key);
            if (!item) throw new Error("Validated session draft migration became incomplete");
            return {
                key: row.key,
                value: encodeSessionDraftContentForKv(item.content),
                version: item.expectedRevision,
            };
        }),
    );
    if (!application.success) return { status: "source_mismatch" };

    const updatedKeys = rows.map((row) => row.key);
    const keyChunks = portableQueryChunks({ values: updatedKeys, bindingsPerValue: 1, fixedBindings: 2 });
    const updatedRows: SessionDraftKvRow[] = [];
    for (const chunk of keyChunks) {
        updatedRows.push(...await tx.userKVStore.findMany({
            where: { accountId: params.accountId, key: { in: [...chunk] } },
            orderBy: { key: "asc" },
            select: SESSION_DRAFT_ROW_SELECT,
        }));
    }
    if (keyChunks.length > 1) {
        updatedRows.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
    }
    if (updatedRows.length !== rows.length) {
        throw new Error("Session draft migration rows disappeared after atomic CAS");
    }
    const records: SessionDraftRecordV2[] = [];
    const publications: Array<{
        accountId: string;
        address: SessionDraftAddressV2;
        record: SessionDraftRecordV2;
    }> = [];
    for (const row of updatedRows) {
        const item = incomingByKey.get(row.key);
        if (!item) throw new Error("Validated session draft migration became incomplete");
        const record = mapRow(row, item.address);
        records.push(record);
        publications.push({
            accountId: params.accountId,
            address: item.address,
            record,
        });
    }
    await publishDraftMutationsBatchInTx(tx, publications);
    return { status: "applied", records };
}

/** Read-only exact post-state matcher for incumbent Account-migration replay. */
export async function matchNewSessionDraftsAccountMigrationPostStateInTx(
    tx: Tx,
    params: Readonly<{
        accountId: string;
        toMode: "plain" | "e2ee";
        directive?: AccountEncryptionMigrateSessionDraftsDirective;
    }>,
): Promise<SessionDraftAccountMigrationPostStateResult> {
    const rows = await readAccountOwnedDraftRowsInTx(tx, params.accountId);
    // Replay must honor the same content epoch as the original transition.
    if (!(params.directive && "v" in params.directive && params.directive.v === 2)
        && hasSuccessorDraftRows(rows)) {
        return { status: "requires_upgrade" };
    }
    if (!params.directive) {
        return rows.length === 0
            ? { status: "matched", records: [] }
            : { status: "requires_upgrade" };
    }

    const incomingByKey = new Map<
        string,
        AccountEncryptionMigrateSessionDraftsDirective["items"][number]
    >();
    for (const item of params.directive.items) {
        const key = sessionDraftPhysicalKey(item.address);
        if (!key || incomingByKey.has(key)
            || !contentMatchesMode(item.content, params.toMode)
            || !contentMatchesAddress(item.content, item.address)) {
            return { status: "mismatch" };
        }
        incomingByKey.set(key, item);
    }
    if (incomingByKey.size !== rows.length) return { status: "mismatch" };

    const records: SessionDraftRecordV2[] = [];
    for (const row of rows) {
        const item = incomingByKey.get(row.key);
        if (!item || row.version !== item.expectedRevision + 1) {
            return { status: "mismatch" };
        }
        let record: SessionDraftRecordV2;
        try {
            record = mapRow(row, item.address);
        } catch {
            return { status: "mismatch" };
        }
        if (record.content === null
            || !pluginJsonValuesEqual(record.content, item.content)) {
            return { status: "mismatch" };
        }
        records.push(record);
    }
    return { status: "matched", records };
}

/** Serializes consumers of an existing draft with its canonical KV mutations. */
export async function acquireSessionDraftLockInTx(tx: Tx, params: Readonly<{
    accountId: string;
    address: SessionDraftAddressV2;
}>): Promise<boolean> {
    const key = sessionDraftPhysicalKey(params.address);
    return key !== null && await acquireUserKvRowLockInTx(tx, { accountId: params.accountId, key });
}

export async function readSessionDraftInTx(tx: Tx, params: Readonly<{
    accountId: string;
    address: SessionDraftAddressV2;
    epoch?: SessionDraftAddressEpoch;
    authentication: SessionAccessAuthentication;
}>): Promise<SessionDraftReadServiceResult> {
    if (params.epoch === "v1" && !isSessionDraftAddressV1(params.address)) return { status: "epochUnavailable" };
    const mode = await resolveAddressMode(tx, params.accountId, params.address, params.authentication);
    if (!mode) return { status: "absent" };
    const key = sessionDraftPhysicalKey(params.address);
    if (!key) return { status: "absent" };
    const row = await readRowInTx(tx, params.accountId, key);
    if (!row) return { status: "absent" };
    const record = mapRow(row, params.address);
    if (params.epoch === "v1" && !isSessionDraftContentV1(record.content)) return { status: "epochUnavailable" };
    return record.content === null
        ? { status: "deleted", record }
        : { status: "present", record };
}

export async function readSessionDraft(params: Readonly<{
    accountId: string;
    address: SessionDraftAddressV2;
    epoch?: SessionDraftAddressEpoch;
    authentication: SessionAccessAuthentication;
}>): Promise<SessionDraftReadServiceResult> {
    return await inReadSnapshot((tx) => readSessionDraftInTx(tx, params), {
        transactionClass: "session-draft.read",
    });
}

async function readReachableDraftSessions(tx: Tx, params: Readonly<{
    accountId: string;
    authentication: SessionAccessAuthentication;
}>, sessionIds: readonly string[]): Promise<ReadonlySet<string>> {
    if (sessionIds.length === 0) return new Set();
    const accessWhere = await buildSessionDraftReadAccessWhere(tx, params.accountId, params.authentication);
    const reachable = new Set<string>();
    for (const chunk of portableQueryChunks({ values: sessionIds, bindingsPerValue: 1, fixedBindings: 16 })) {
        const sessions = await tx.session.findMany({
            where: { AND: [{ id: { in: [...chunk] } }, accessWhere] },
            select: { id: true },
        });
        for (const session of sessions) reachable.add(session.id);
    }
    return reachable;
}

/**
 * One paged reader over the shared reserved KV prefix. The V1 epoch filters
 * V2-only rows out before pagination, so its page size, `nextAfter` cursor and
 * item shape stay exactly what a released V1 client expects even when V2 rows
 * sort between V1 rows.
 */
export async function listSessionDrafts(params: Readonly<{
    accountId: string;
    after?: string;
    limit?: number;
    epoch?: SessionDraftAddressEpoch;
    addressKinds?: readonly SessionDraftAddressKindV2[];
    sessionIds?: readonly string[];
    authentication: SessionAccessAuthentication;
}>): Promise<SessionDraftListResponseV2> {
    return await inReadSnapshot(async (tx) => {
        const epoch = params.epoch ?? "v1";
        if (epoch === "v2" && params.sessionIds) {
            const sessionIds = [...new Set(params.sessionIds)];
            const reachable = await readReachableDraftSessions(tx, params, sessionIds);
            const addressesByKey = new Map<string, SessionDraftAddressV2>();
            for (const sessionId of sessionIds) {
                if (!reachable.has(sessionId)) continue;
                const address = { kind: "session" as const, sessionId };
                const key = sessionDraftPhysicalKey(address);
                if (key) addressesByKey.set(key, address);
            }
            if (addressesByKey.size === 0) return { items: [] };
            const rowsByKey = new Map<string, SessionDraftKvRow>();
            for (const keys of portableQueryChunks({
                values: [...addressesByKey.keys()],
                bindingsPerValue: 1,
                fixedBindings: 2,
            })) {
                const rows = await tx.userKVStore.findMany({
                    where: { accountId: params.accountId, key: { in: [...keys] } },
                    select: SESSION_DRAFT_ROW_SELECT,
                });
                for (const row of rows) rowsByKey.set(row.key, row);
            }
            const items: SessionDraftRecordV2[] = [];
            for (const [key, address] of addressesByKey) {
                const row = rowsByKey.get(key);
                if (row) items.push(mapRow(row, address));
            }
            return { items };
        }

        const selectedKinds = epoch === "v2" && params.addressKinds
            ? new Set<SessionDraftAddressKindV2>(params.addressKinds)
            : null;
        const physicalPrefix = selectedKinds?.size === 1 && selectedKinds.has("newSession")
            ? `${ACCOUNT_SESSION_DRAFT_KV_PREFIX}${SESSION_DRAFT_NEW_SESSION_ADDRESS_PREFIX_V1}`
            : ACCOUNT_SESSION_DRAFT_KV_PREFIX;
        const limit = params.limit ?? 50;
        const collected: SessionDraftRecordV2[] = [];
        let afterPhysicalKey = params.after
            ? `${ACCOUNT_SESSION_DRAFT_KV_PREFIX}${params.after}`
            : undefined;
        while (collected.length <= limit) {
            const rows = await tx.userKVStore.findMany({
                where: {
                    accountId: params.accountId,
                    key: {
                        startsWith: physicalPrefix,
                        ...(afterPhysicalKey ? { gt: afterPhysicalKey } : {}),
                    },
                    value: { not: null },
                },
                orderBy: { key: "asc" },
                take: 100,
                select: SESSION_DRAFT_ROW_SELECT,
            });
            if (rows.length === 0) break;
            afterPhysicalKey = rows[rows.length - 1]!.key;
            const candidates: Array<{
                row: SessionDraftKvRow;
                address: SessionDraftAddressV2;
            }> = [];
            for (const row of rows) {
                const address = parseSessionDraftPhysicalKey(row.key);
                if (!address) continue;
                if (epoch === "v1" && !isSessionDraftAddressV1(address)) continue;
                if (selectedKinds && !selectedKinds.has(address.kind)) continue;
                candidates.push({ row, address });
            }
            const sessionIds = candidates.flatMap(({ address }) => (
                isAccountOwnedDraftAddressV2(address) ? [] : [address.sessionId]
            ));
            const reachableSessions = await readReachableDraftSessions(tx, params, [...new Set(sessionIds)]);
            for (const { row, address } of candidates) {
                if (!isAccountOwnedDraftAddressV2(address) && !reachableSessions.has(address.sessionId)) continue;
                const record = mapRow(row, address);
                if (epoch === "v1" && !isSessionDraftContentV1(record.content)) continue;
                collected.push(record);
                if (collected.length > limit) break;
            }
            if (collected.length > limit || rows.length < 100) break;
        }
        const items = collected.slice(0, limit);
        const last = collected.length > limit && items.length > 0 ? items[items.length - 1]!.address : null;
        const nextAfter = last === null
            ? undefined
            : epoch === "v1" && isSessionDraftAddressV1(last)
                ? canonicalSessionDraftAddressV1(last)
                : canonicalSessionDraftAddressV2(last);
        return { items, ...(nextAfter ? { nextAfter } : {}) };
    }, {
        transactionClass: "session-draft.list",
    });
}

export async function mutateSessionDraft(params: Readonly<{
    accountId: string;
    address: SessionDraftAddressV2;
    expectedRevision: SessionDraftExpectedRevisionV1;
    content: SessionDraftStoredContentEnvelopeV2 | null;
    epoch?: SessionDraftAddressEpoch;
    authentication: SessionAccessAuthentication;
}>): Promise<SessionDraftMutationServiceResult> {
    const accountOwned = isAccountOwnedDraftAddressV2(params.address);
    // This probe selects the transaction only. Ownership is admitted again
    // behind the Account fence; shared access and runner authority retain SSI.
    const sessionId = isAccountOwnedDraftAddressV2(params.address) ? null : params.address.sessionId;
    const ownSession = sessionId !== null && !params.authentication.sessionRuntimePrincipal
        && await db.session.findFirst({ where: { id: sessionId, accountId: params.accountId }, select: { id: true } }) !== null;
    const accountLocal = accountOwned || ownSession;
    return await inTx(async (tx): Promise<SessionDraftMutationServiceResult> => {
        if (params.epoch === "v1" && (!isSessionDraftAddressV1(params.address) || !isSessionDraftContentV1(params.content))) {
            return { status: "epochUnavailable" };
        }
        if (accountLocal) {
            const account = await tx.account.findUnique({ where: { id: params.accountId }, select: { id: true } });
            if (!account) return { status: "sessionUnavailable" };
            await acquireAccountSessionOwnerMetadataFenceInTx(tx, params.accountId, "content");
            if (ownSession && sessionId !== null && !await tx.session.findFirst({ where: { id: sessionId, accountId: params.accountId }, select: { id: true } })) {
                return { status: "sessionUnavailable" };
            }
        }
        const mode = await resolveAddressMode(tx, params.accountId, params.address, params.authentication);
        if (!mode) return { status: "sessionUnavailable" };
        if (!contentMatchesMode(params.content, mode)) return { status: "invalidContentMode" };
        if (!contentMatchesAddress(params.content, params.address)) return { status: "invalidAddressBinding" };
        const key = sessionDraftPhysicalKey(params.address);
        if (!key) return { status: "sessionUnavailable" };
        if (params.epoch === "v1") {
            const current = await readRowInTx(tx, params.accountId, key);
            if (current && !isSessionDraftContentV1(decodeSessionDraftContentFromKv(current.value))) {
                // An explicit exact-revision tombstone retains the shared activation
                // cancellation contract. A rewrite or stale delete cannot expose or
                // discard successor fields through a V1 success/conflict response.
                if (params.content !== null || params.expectedRevision !== current.version) {
                    return { status: "epochUnavailable" };
                }
            }
        }
        if (accountOwned && params.content?.t === 'encrypted') {
            const rejection = await readAccountScopedWritesRejectionInTx(tx, params.accountId, [{
                kind: 'account_session_draft_private_payload', ciphertext: params.content.c,
            }]);
            if (rejection) return rejection;
        }
        const application = await applyUserKvMutationsInTx(
            tx,
            { uid: params.accountId },
            [{
                key,
                value: encodeSessionDraftContentForKv(params.content),
                version: params.expectedRevision === "absent" ? -1 : params.expectedRevision,
            }],
        );
        if (!application.success) {
            const current = await readRowInTx(tx, params.accountId, key);
            if (params.epoch === "v1" && current && !isSessionDraftContentV1(decodeSessionDraftContentFromKv(current.value))) {
                return { status: "epochUnavailable" };
            }
            return {
                status: "conflict",
                current: current ? mapRow(current, params.address) : { status: "absent" },
            };
        }
        const updated = await readRowInTx(tx, params.accountId, key);
        if (!updated) throw new Error("Session draft mutation row disappeared");
        const record = mapRow(updated, params.address);
        if (params.address.kind === "newSession" && params.content === null) {
            await closeDraftEphemeralRunnerActivationsInTx(tx, { creatorAccountId: params.accountId, draftId: params.address.draftId });
        }
        await publishDraftMutationInTx(tx, {
            accountId: params.accountId,
            address: params.address,
            record,
        });
        return { status: "updated", record };
    }, {
        // Own-Session admission uses the same Account-first lifecycle fence.
        // Shared Session access and runner authority depend on other writers.
        ...(accountLocal ? {} : { isolationLevel: "Serializable" as const }),
        transactionClass: accountLocal ? "session-draft.account-mutate" : "session-draft.session-mutate",
    }).catch(async (error: unknown): Promise<SessionDraftMutationServiceResult> => {
        if (!(error instanceof UserKvMutationConflictError)) throw error;
        // The failed batch must roll back before recovering its public conflict.
        // Read through the draft owner so V1 cannot disclose a successor shape.
        const current = await readSessionDraft(params);
        if (current.status === "epochUnavailable") return current;
        return { status: "conflict", current: current.status === "absent" ? { status: "absent" } : current.record };
    });
}
