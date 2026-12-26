import { describe, expect, it } from "vitest";

import {
    createPublicShareMessagesAccessToken,
    resolvePublicShareUseLimit,
    validatePublicShareMessagesAccessToken,
} from "./publicShareMessageAccessGrant";

const SECRET = "public-share-message-grant-test-secret";
const PUBLIC_SHARE_ID = "ps_1";
const SESSION_ID = "session_1";
const TOKEN_HASH_HEX = "0".repeat(64);
const LEGACY_ENV = { HANDY_MASTER_SECRET: SECRET };

function createToken(env: NodeJS.ProcessEnv = LEGACY_ENV): string {
    return createPublicShareMessagesAccessToken({
        publicShareId: PUBLIC_SHARE_ID,
        sessionId: SESSION_ID,
        tokenHashHex: TOKEN_HASH_HEX,
        nowMs: 1_000,
        ttlMs: 500,
    }, env);
}

describe("public share message access grants", () => {
    it("validates a grant only while it is bound to the same share, session, and token hash", () => {
        const token = createToken();

        expect(validatePublicShareMessagesAccessToken({
            token,
            publicShareId: PUBLIC_SHARE_ID,
            sessionId: SESSION_ID,
            tokenHashHex: TOKEN_HASH_HEX,
            nowMs: 1_499,
        }, LEGACY_ENV)).toBe(true);
        expect(validatePublicShareMessagesAccessToken({
            token,
            publicShareId: "ps_other",
            sessionId: SESSION_ID,
            tokenHashHex: TOKEN_HASH_HEX,
            nowMs: 1_499,
        }, LEGACY_ENV)).toBe(false);
        expect(validatePublicShareMessagesAccessToken({
            token,
            publicShareId: PUBLIC_SHARE_ID,
            sessionId: "session_other",
            tokenHashHex: TOKEN_HASH_HEX,
            nowMs: 1_499,
        }, LEGACY_ENV)).toBe(false);
        expect(validatePublicShareMessagesAccessToken({
            token,
            publicShareId: PUBLIC_SHARE_ID,
            sessionId: SESSION_ID,
            tokenHashHex: "1".repeat(64),
            nowMs: 1_499,
        }, LEGACY_ENV)).toBe(false);
    });

    it("keeps an open page's visit through a working day", () => {
        const claims = { publicShareId: PUBLIC_SHARE_ID, sessionId: SESSION_ID, tokenHashHex: TOKEN_HASH_HEX };
        const token = createPublicShareMessagesAccessToken({ ...claims, nowMs: 1_000 }, LEGACY_ENV);
        expect(validatePublicShareMessagesAccessToken({ ...claims, token, nowMs: 1_000 + 8 * 60 * 60 * 1000 }, LEGACY_ENV)).toBe(true);
    });

    it("rejects expired or tampered grants", () => {
        const token = createToken();
        const tamperedToken = token.replace(/.$/, token.endsWith("0") ? "1" : "0");

        expect(validatePublicShareMessagesAccessToken({
            token,
            publicShareId: PUBLIC_SHARE_ID,
            sessionId: SESSION_ID,
            tokenHashHex: TOKEN_HASH_HEX,
            nowMs: 1_500,
        }, LEGACY_ENV)).toBe(false);
        expect(validatePublicShareMessagesAccessToken({
            token: tamperedToken,
            publicShareId: PUBLIC_SHARE_ID,
            sessionId: SESSION_ID,
            tokenHashHex: TOKEN_HASH_HEX,
            nowMs: 1_499,
        }, LEGACY_ENV)).toBe(false);
    });

    it("requires a configured signing key to issue a grant", () => {
        expect(() => createToken({ HANDY_MASTER_SECRET: "   " })).toThrow();
    });

    it("issues with the active key and accepts grants from retained and pre-keyring keys", () => {
        const claims = { publicShareId: PUBLIC_SHARE_ID, sessionId: SESSION_ID, tokenHashHex: TOKEN_HASH_HEX, nowMs: 1_100 };
        const legacy = createToken();
        const first = { id: "first", secret: "first-signing-key" };
        const second = { id: "second", secret: "second-signing-key" };
        const configure = (active: typeof first, previous: typeof first[] = []) => ({
            ...LEGACY_ENV, HAPPIER_SERVER_AUTH_KEYRING: JSON.stringify({ active, previous }),
        });
        const firstToken = createToken(configure(first));
        const rotated = configure(second, [first]);
        expect(firstToken).not.toEqual(legacy);
        expect(createToken(rotated)).not.toEqual(firstToken);
        for (const token of [legacy, firstToken]) {
            expect(validatePublicShareMessagesAccessToken({ ...claims, token }, rotated)).toBe(true);
        }
        expect(validatePublicShareMessagesAccessToken({ ...claims, token: firstToken }, configure(second))).toBe(false);
    });

    it("distinguishes unlimited, capped, and malformed persisted use limits", () => {
        expect(resolvePublicShareUseLimit(null)).toEqual({ type: "unlimited" });
        expect(resolvePublicShareUseLimit(2)).toEqual({ type: "capped", maxUses: 2 });
        expect(resolvePublicShareUseLimit(0)).toEqual({ type: "invalid" });
        expect(resolvePublicShareUseLimit(-1)).toEqual({ type: "invalid" });
        expect(resolvePublicShareUseLimit(1.5)).toEqual({ type: "invalid" });
    });
});
