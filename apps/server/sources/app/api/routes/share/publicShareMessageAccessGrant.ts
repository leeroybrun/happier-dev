import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createServerAuthPurposeKeyReader, readLegacyServerMasterSecret } from "@/modules/serverKeyring";
import type { Tx } from '@/storage/inTx';

export const PUBLIC_SHARE_GUEST_SECRET_HEADER = 'x-public-share-guest-secret';

export function hashPublicShareGuestSecret(header: string | string[] | undefined): string | null {
    if (typeof header !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(header)) return null;
    return createHash('sha256').update(header, 'utf8').digest('hex');
}

// The caller reads the active share by its current lookup within this transaction.
// Rotation clears the recorded capabilities along with resetting the counted visits.
export async function readPublicShareGuestGrantIdInTx(tx: Tx, publicShareId: string, guestSecretHash: string): Promise<string | null> {
    const row = await tx.publicShareGuestGrant.findUnique({
        where: { publicShareId_guestSecretHash: { publicShareId, guestSecretHash } },
        select: { id: true },
    });
    return row?.id ?? null;
}

/** The grant IDs of the given guests on one link, by guest secret hash. */
export async function readPublicShareGuestGrantIdsInTx(tx: Tx, publicShareId: string, guestSecretHashes: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const rows = await tx.publicShareGuestGrant.findMany({
        where: { publicShareId, guestSecretHash: { in: [...new Set(guestSecretHashes)] } },
        select: { id: true, guestSecretHash: true },
    });
    return new Map(rows.map(row => [row.guestSecretHash, row.id]));
}

export async function hasPublicShareGuestContinuationInTx(tx: Tx, publicShareId: string, guestSecretHash: string): Promise<boolean> {
    return await readPublicShareGuestGrantIdInTx(tx, publicShareId, guestSecretHash) !== null;
}

export async function recordPublicShareGuestContinuationInTx(tx: Tx, publicShareId: string, guestSecretHash: string): Promise<void> {
    await tx.publicShareGuestGrant.create({ data: { publicShareId, guestSecretHash } });
}

const TOKEN_PREFIX = "psm1";
const TOKEN_MAX_LENGTH = 4096;
const readPurposeKeys = createServerAuthPurposeKeyReader("public-share-messages-access");

export const PUBLIC_SHARE_MESSAGES_ACCESS_TOKEN_HEADER = "x-public-share-messages-access-token";
// One visit: a page left open while an Agent works must still read on. The link's own state is checked on every read.
export const PUBLIC_SHARE_MESSAGES_ACCESS_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export type PublicShareUseLimit =
    | Readonly<{ type: "unlimited" }>
    | Readonly<{ type: "capped"; maxUses: number }>
    | Readonly<{ type: "invalid" }>;

type GrantPayload = Readonly<{
    v: 1;
    psid: string;
    sid: string;
    th: string;
    iat: number;
    exp: number;
}>;

export function resolvePublicShareUseLimit(maxUses: number | null | undefined): PublicShareUseLimit {
    if (maxUses === null || maxUses === undefined) return { type: "unlimited" };
    if (!Number.isInteger(maxUses) || maxUses <= 0) return { type: "invalid" };
    return { type: "capped", maxUses };
}

function signGrantPayload(secret: string | Buffer, payloadHex: string): string {
    return createHmac("sha256", secret).update(payloadHex, "utf8").digest("hex");
}

function safeHex(value: string): boolean {
    return value.length > 0 && value.length % 2 === 0 && /^[0-9a-f]+$/i.test(value);
}

function signaturesMatch(left: string, right: string): boolean {
    if (!safeHex(left) || !safeHex(right)) return false;
    const leftBuffer = Buffer.from(left, "hex");
    const rightBuffer = Buffer.from(right, "hex");
    return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function parsePayload(payloadHex: string): GrantPayload | null {
    if (!safeHex(payloadHex)) return null;
    try {
        const decoded = JSON.parse(Buffer.from(payloadHex, "hex").toString("utf8"));
        if (!decoded || typeof decoded !== "object") return null;
        if ((decoded as { v?: unknown }).v !== 1) return null;
        const payload = decoded as Partial<GrantPayload>;
        if (
            typeof payload.psid !== "string" ||
            typeof payload.sid !== "string" ||
            typeof payload.th !== "string" ||
            typeof payload.iat !== "number" ||
            typeof payload.exp !== "number"
        ) {
            return null;
        }
        return {
            v: 1,
            psid: payload.psid,
            sid: payload.sid,
            th: payload.th,
            iat: payload.iat,
            exp: payload.exp,
        };
    } catch {
        return null;
    }
}

export function createPublicShareMessagesAccessToken(input: Readonly<{
    publicShareId: string;
    sessionId: string;
    tokenHashHex: string;
    nowMs?: number;
    ttlMs?: number;
}>, env: NodeJS.ProcessEnv = process.env): string {
    const secret = readPurposeKeys(env)?.active ?? readLegacyServerMasterSecret(env);
    if (!secret) throw new Error("A server signing key is required for public share message access grants");
    const nowMs = Number.isFinite(input.nowMs) ? Math.trunc(input.nowMs as number) : Date.now();
    const ttlMs = Number.isFinite(input.ttlMs) ? Math.trunc(input.ttlMs as number) : PUBLIC_SHARE_MESSAGES_ACCESS_TOKEN_TTL_MS;
    const payload: GrantPayload = {
        v: 1,
        psid: input.publicShareId,
        sid: input.sessionId,
        th: input.tokenHashHex,
        iat: nowMs,
        exp: nowMs + Math.max(1, ttlMs),
    };
    const payloadHex = Buffer.from(JSON.stringify(payload), "utf8").toString("hex");
    return `${TOKEN_PREFIX}.${payloadHex}.${signGrantPayload(secret, payloadHex)}`;
}

export function validatePublicShareMessagesAccessToken(input: Readonly<{
    token: string | null | undefined;
    publicShareId: string;
    sessionId: string;
    tokenHashHex: string;
    nowMs?: number;
}>, env: NodeJS.ProcessEnv = process.env): boolean {
    const token = typeof input.token === "string" ? input.token.trim() : "";
    if (!token || token.length > TOKEN_MAX_LENGTH) return false;
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return false;
    const [, payloadHex, signature] = parts;
    const keys = readPurposeKeys(env);
    const legacy = readLegacyServerMasterSecret(env);
    const candidates = [...(keys ? [keys.active, ...keys.previous] : []), ...(legacy ? [legacy] : [])];
    if (!candidates.some(key => signaturesMatch(signature, signGrantPayload(key, payloadHex)))) return false;

    const payload = parsePayload(payloadHex);
    if (!payload) return false;
    const nowMs = Number.isFinite(input.nowMs) ? Math.trunc(input.nowMs as number) : Date.now();
    return (
        payload.psid === input.publicShareId &&
        payload.sid === input.sessionId &&
        payload.th === input.tokenHashHex &&
        nowMs < payload.exp
    );
}
