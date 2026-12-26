import { resolveManagedTerminalClaimInTx } from "@/app/auth/managedTerminalEnrollment";
import { completeTerminalAuthRequestInTx, isTerminalAuthRequestDeclined, terminalAuthCompletionFailure, verifyApprovedInstallationBinding } from "./completeTerminalAuthRequest";
import { admitPairingApproverInTx } from "./pairingApproverCurrentness";
import { readManagedEnrollmentAccountId } from "@/app/machines/managed/managedRows";
import { readManagedEnrollmentAccessInTx, retainRestrictedKeySelfBindingInTx } from "@/app/machines/managed/restrictedControllerEnrollment";
import { z } from "zod/mini";
import * as privacyKit from "privacy-kit";
import { createHash } from "node:crypto";
import { AccountPqCurrentBindingProofSchema } from "@happier-dev/protocol/crypto/accountPqCurrentBinding";
import { MachineAccessClassV1Schema } from "@happier-dev/protocol/machines/machineAccessV1";
import { readCurrentAccountPqBindingInTx } from "@/app/encryption/accountContentKeyAdmission";
import { acquireAccountSessionOwnerMetadataFenceInTx } from "@/app/encryption/accountSessionOwnerMetadataFence";
import { TerminalApprovalSuccessSchema, TerminalAuthRequestStatusSchema } from "@happier-dev/protocol/auth/terminalApproval";
import { AccountRecipientKeyUnavailableResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { db } from "@/storage/db";
import { AccountSignInMissingError, auth } from "@/app/auth/auth";
import { debug } from "@/utils/logging/log";
import { type Fastify } from "../../types";
import { terminalAuthRequestExpiresAt, type TerminalAuthRequestPolicy } from "./terminalAuthRequestPolicy";
import { getOrCreateServerIdentityId } from "@/app/serverIdentity/serverIdentity";
import { PresentUserRequiredResponseSchema } from "@/app/api/utils/requirePresentUser";
import { inReadSnapshot, inTx, type Tx } from "@/storage/inTx";
import { inspectProvisioningResponseKind } from "./provisioningResponsePolicy";
import { resolveApiHotEndpointRateLimit } from "@/app/api/utils/apiRateLimitCatalog";
import {
    parseAuthenticationEvidenceSnapshot,
    resolveCurrentAuthenticationEvidenceInTx,
} from "@/app/auth/authenticationEvidence";
import { type AuthTokenAuthenticationEvidenceV1 } from '@happier-dev/protocol/auth/authToken';
import { readRequestHomeEnv } from "@/app/home/settings/requestHomeEnv";
import {
    MachineInstallationKeySelfBindingV1Schema,
    MachineInstallationPairingCandidateV1Schema,
} from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';

const BASE64_URL_REGEX = /^[A-Za-z0-9_-]+$/;
const EXPIRED_TERMINAL_AUTH_CLEANUP_LIMIT = 32;

type IsTerminalAuthExpired = (createdAt: Date) => boolean;

type RegisterTerminalAuthRequestRoutesContext = {
    terminalAuthPolicy: TerminalAuthRequestPolicy;
    isTerminalAuthExpired: IsTerminalAuthExpired;
};

async function resolveApprovedTerminalEvidenceInTx(
    tx: Tx,
    input: Readonly<{
        accountId: string;
        approvalTokenEpoch: number | null;
        snapshotValue: unknown;
        requestHomeEnv: NodeJS.ProcessEnv;
    }>,
): Promise<Readonly<
    | { status: "current"; evidence: readonly AuthTokenAuthenticationEvidenceV1[] }
    | { status: "unavailable" }
>> {
    if (input.approvalTokenEpoch === null) return { status: "current", evidence: [] };
    const account = await tx.account.findUnique({
        where: { id: input.accountId },
        select: { tokenEpoch: true },
    });
    if (account?.tokenEpoch !== input.approvalTokenEpoch) return { status: "unavailable" };
    // Account devices can connect a terminal without a sign-in factor to pass on.
    // Team policy qualifies the resulting credential against its own requirements.
    if (input.snapshotValue === null) return { status: "current", evidence: [] };
    const snapshot = parseAuthenticationEvidenceSnapshot(input.snapshotValue);
    if (!snapshot) return { status: "unavailable" };
    const evidence = await resolveCurrentAuthenticationEvidenceInTx(tx, {
        env: input.requestHomeEnv,
        accountId: input.accountId,
        evidence: snapshot.evidence,
    });
    return evidence.length > 0 ? { status: "current", evidence } : { status: "unavailable" };
}

async function cleanupExpiredTerminalAuthRequests(params: Readonly<{
    now: Date;
    ttlMs: number;
    excludeId?: string;
}>): Promise<void> {
    const expired = await db.terminalAuthRequest.findMany({
        where: {
            createdAt: { lt: new Date(params.now.getTime() - params.ttlMs) },
            ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
        },
        orderBy: { createdAt: "asc" },
        take: EXPIRED_TERMINAL_AUTH_CLEANUP_LIMIT,
        select: { id: true },
    });
    if (expired.length === 0) return;
    await db.terminalAuthRequest.deleteMany({
        where: { id: { in: expired.map((row) => row.id) } },
    });
}

function buildTerminalAuthAuthorizedPayload(params: {
    token: string;
    response: string;
    serverIdentityId: string;
    installationBinding: unknown;
}): {
    state: "authorized";
    token: string;
    response: string;
    serverIdentityId: string;
    installationBinding?: unknown;
} {
    return {
        state: "authorized",
        token: params.token,
        response: params.response,
        serverIdentityId: params.serverIdentityId,
        ...(params.installationBinding === null || params.installationBinding === undefined
            ? {} : { installationBinding: params.installationBinding }),
    };
}


export function registerTerminalAuthRequestRoutes(
    app: Fastify,
    context: RegisterTerminalAuthRequestRoutesContext,
): void {
    const { terminalAuthPolicy, isTerminalAuthExpired } = context;

    app.post('/v1/auth/request', {
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "auth.terminalRequest.poll") },
        schema: {
            body: z.object({
                publicKey: z.string(),
                supportsV2: z.nullish(z.boolean()),
                claimSecretHash: z.nullish(z.string().check(z.length(43), z.regex(BASE64_URL_REGEX))),
                installationBindingCandidate: z.optional(z.unknown()),
            }),
            response: {
                200: z.union([
                    z.strictObject({ state: z.literal('requested'), expiresAt: z.number().check(z.int()) }),
                    z.strictObject({
                        state: z.literal('authorized'),
                        token: z.string(),
                        response: z.string(),
                        serverIdentityId: z.optional(z.string()),
                        installationBinding: z.optional(z.unknown()),
                    }),
                    z.strictObject({ state: z.literal('authorized') }),
                ]),
                400: z.strictObject({ error: z.literal('invalid_installation_binding_candidate') }),
                409: z.object({ error: z.enum([
                    'claim_mismatch',
                    'credential_authentication_evidence_unavailable',
                ]) }),
                410: z.object({ error: z.enum(['expired', 'consumed']) }),
                401: z.object({
                    error: z.literal('Invalid public key')
                })
            }
        }
    }, async (request, reply) => {
        const tweetnacl = (await import("tweetnacl")).default;
        if (String(request.body.publicKey).length > 512) {
            return reply.code(401).send({ error: 'Invalid public key' });
        }
        let publicKey: ReturnType<typeof privacyKit.decodeBase64>;
        try {
            publicKey = privacyKit.decodeBase64(request.body.publicKey);
        } catch {
            return reply.code(401).send({ error: 'Invalid public key' });
        }
        const isValid = tweetnacl.box.publicKeyLength === publicKey.length;
        if (!isValid) {
            return reply.code(401).send({ error: 'Invalid public key' });
        }

        const publicKeyHex = privacyKit.encodeHex(publicKey);
        const requestId = createHash("sha256").update(publicKeyHex).digest("hex").slice(0, 12);
        debug({ module: 'auth-request' }, `Terminal auth request - id: ${requestId}`);

        const claimSecretHash = (request.body.claimSecretHash ?? null) ? String(request.body.claimSecretHash) : null;
        const candidateInput = request.body.installationBindingCandidate;
        const installationBindingCandidate = candidateInput === undefined
            ? undefined : MachineInstallationPairingCandidateV1Schema.safeParse(candidateInput);
        if (installationBindingCandidate && !installationBindingCandidate.success) {
            return reply.code(400).send({ error: "invalid_installation_binding_candidate" as const });
        }

        const existing = await db.terminalAuthRequest.findUnique({
            where: { publicKey: publicKeyHex },
        });
        if (!existing || isTerminalAuthExpired(existing.createdAt)) {
            await cleanupExpiredTerminalAuthRequests({
                now: new Date(),
                ttlMs: terminalAuthPolicy.ttlMs,
                excludeId: existing?.id,
            }).catch(() => {});
            if (existing) {
                await db.terminalAuthRequest.delete({ where: { id: existing.id } }).catch(() => {});
                return reply.code(410).send({ error: "expired" as const });
            }
        }

        if (existing && claimSecretHash && existing.claimSecretHash !== claimSecretHash) {
            return reply.code(409).send({ error: "claim_mismatch" as const });
        }

        if (existing && isTerminalAuthRequestDeclined(existing)) return reply.code(410).send({ error: "consumed" as const });

        const supportsV2 = request.body.supportsV2;
        const answer = existing
            ? typeof supportsV2 === "boolean" && existing.supportsV2 !== supportsV2
                ? await db.terminalAuthRequest.update({ where: { id: existing.id }, data: { supportsV2 } })
                : existing
            : await db.terminalAuthRequest.create({
                data: {
                    publicKey: publicKeyHex,
                    supportsV2: supportsV2 ?? false,
                    ...(claimSecretHash ? { claimSecretHash } : {}),
                    ...(installationBindingCandidate?.success ? { installationBindingCandidate: installationBindingCandidate.data } : {}),
                },
            });

        if (answer.response && answer.responseAccountId) {
            // If this request is claim-gated, never return the bearer token on the unauthenticated polling endpoint.
            if (answer.claimSecretHash) {
                return reply.send({ state: "authorized" as const });
            }
            const serverIdentityId = await getOrCreateServerIdentityId(process.env);
            const requestHomeEnv = await readRequestHomeEnv(request);
            const tokenResult = await inReadSnapshot(async (tx) => {
                const resolved = await resolveApprovedTerminalEvidenceInTx(tx, {
                    accountId: answer.responseAccountId!,
                    approvalTokenEpoch: answer.approvalTokenEpoch,
                    snapshotValue: answer.authenticationEvidence,
                    requestHomeEnv,
                });
                if (resolved.status === "unavailable") {
                    return { status: "evidence_unavailable" } as const;
                }
                return { status: "created", token: await auth.createTokenInTx(tx, answer.responseAccountId!, { session: answer.id,
                    ...(answer.deploymentAppEnrollment !== null ? { deploymentAppEnrollment: answer.deploymentAppEnrollment } : {}) }, { signIn: { existing: answer.id },
                    kind: "terminal",
                    authority: "account_automation",
                    ...(resolved.evidence.length > 0 ? { authenticationEvidence: resolved.evidence } : {}),
                }) } as const;
            }).catch(error => {
                if (error instanceof AccountSignInMissingError) return { status: "consumed" } as const;
                throw error;
            });
            if (tokenResult.status === "consumed") return reply.code(410).send({ error: "consumed" as const });
            if (tokenResult.status === "evidence_unavailable") {
                return reply.code(409).send({ error: "credential_authentication_evidence_unavailable" as const });
            }
            return reply.send(buildTerminalAuthAuthorizedPayload({
                token: tokenResult.token,
                response: answer.response,
                serverIdentityId,
                installationBinding: answer.installationBinding,
            }));
        }

        return reply.send({ state: 'requested', expiresAt: terminalAuthRequestExpiresAt(answer.createdAt, terminalAuthPolicy) });
    });

    // Get auth request status
    app.get('/v1/auth/request/status', {
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "auth.terminalRequest.status") },
        schema: {
            querystring: z.object({
                publicKey: z.string(),
            }),
            response: {
                200: TerminalAuthRequestStatusSchema,
            }
        }
    }, async (request, reply) => {
        const tweetnacl = (await import("tweetnacl")).default;
        if (String(request.query.publicKey).length > 512) {
            return reply.send({ status: 'not_found', supportsV2: false });
        }
        let publicKey: ReturnType<typeof privacyKit.decodeBase64>;
        try {
            publicKey = privacyKit.decodeBase64(request.query.publicKey);
        } catch {
            return reply.send({ status: 'not_found', supportsV2: false });
        }
        const isValid = tweetnacl.box.publicKeyLength === publicKey.length;
        if (!isValid) {
            return reply.send({ status: 'not_found', supportsV2: false });
        }

        const publicKeyHex = privacyKit.encodeHex(publicKey);
        const authRequest = await db.terminalAuthRequest.findUnique({
            where: { publicKey: publicKeyHex }
        });

        if (!authRequest) {
            return reply.send({ status: 'not_found', supportsV2: false });
        }

        if (isTerminalAuthExpired(authRequest.createdAt)) {
            await db.terminalAuthRequest.delete({ where: { id: authRequest.id } }).catch(() => {});
            return reply.send({ status: "not_found", supportsV2: false });
        }

        if (isTerminalAuthRequestDeclined(authRequest)) {
            return reply.send({ status: "not_found", supportsV2: false, declined: true });
        }

        if (authRequest.response && authRequest.responseAccountId) {
            return reply.send({ status: 'authorized', supportsV2: authRequest.supportsV2 });
        }

        return reply.send({
            status: 'pending',
            supportsV2: authRequest.supportsV2,
            ...(authRequest.installationBindingCandidate === null ? {} : { installationBindingCandidate: authRequest.installationBindingCandidate }),
        });
    });

    app.post("/v1/auth/request/claim", {
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "auth.terminalRequest.claim") },
        schema: {
            body: z.object({
                publicKey: z.string(),
                claimSecret: z.string().check(z.minLength(1), z.maxLength(256), z.regex(BASE64_URL_REGEX)),
            }),
            response: {
                200: z.union([
                    z.object({ state: z.literal("requested") }),
                    z.object({
                        state: z.literal("authorized"),
                        token: z.string(),
                        response: z.string(),
                        serverIdentityId: z.optional(z.string()),
                        installationBinding: z.optional(z.unknown()),
                        accessClass: z.optional(z.literal("restricted")),
                        accountPqBinding: z.optional(AccountPqCurrentBindingProofSchema),
                    }),
                ]),
                409: z.object({ error: z.enum([
                    "claim_not_supported",
                    "credential_authentication_evidence_unavailable",
                ]) }),
                401: z.object({ error: z.literal("unauthorized") }),
                410: z.union([z.object({ error: z.literal("expired") }), z.object({ error: z.literal("consumed") })]),
            },
        },
    }, async (request, reply) => {
        const tweetnacl = (await import("tweetnacl")).default;
        if (String(request.body.publicKey).length > 512) {
            return reply.code(410).send({ error: "expired" as const });
        }
        let publicKey: ReturnType<typeof privacyKit.decodeBase64>;
        try {
            publicKey = privacyKit.decodeBase64(request.body.publicKey);
        } catch {
            return reply.code(410).send({ error: "expired" as const });
        }
        const isValid = tweetnacl.box.publicKeyLength === publicKey.length;
        if (!isValid) {
            return reply.code(410).send({ error: "expired" as const });
        }

        const publicKeyHex = privacyKit.encodeHex(publicKey);
        const authRequest = await db.terminalAuthRequest.findUnique({
            where: { publicKey: publicKeyHex },
        });
        if (!authRequest) {
            return reply.code(410).send({ error: "expired" as const });
        }

        if (isTerminalAuthExpired(authRequest.createdAt)) {
            await db.terminalAuthRequest.delete({ where: { id: authRequest.id } }).catch(() => {});
            return reply.code(410).send({ error: "expired" as const });
        }

        if (!authRequest.claimSecretHash) {
            return reply.code(409).send({ error: "claim_not_supported" as const });
        }

        let claimSecretBytes: Buffer;
        try {
            claimSecretBytes = Buffer.from(String(request.body.claimSecret), "base64url");
        } catch {
            return reply.code(401).send({ error: "unauthorized" as const });
        }

        const computedHash = createHash("sha256").update(claimSecretBytes).digest("base64url");
        if (computedHash !== authRequest.claimSecretHash) {
            return reply.code(401).send({ error: "unauthorized" as const });
        }

        if (isTerminalAuthRequestDeclined(authRequest)) return reply.code(410).send({ error: "consumed" as const });
        const { response, responseAccountId } = authRequest;
        if (!response || !responseAccountId) {
            return reply.send({ state: "requested" as const });
        }

        const serverIdentityId = await getOrCreateServerIdentityId(process.env);
        const requestHomeEnv = await readRequestHomeEnv(request);
        const tokenResult = await inTx(async (tx) => {
            const signIn = await tx.accountSignIn.findUnique({
                where: { id: authRequest.id, accountId: responseAccountId },
                select: { id: true, accountId: true, kind: true, method: true },
            });
            const managed = await resolveManagedTerminalClaimInTx(tx, { accountId: responseAccountId,
                homeId: serverIdentityId, authRequest, signInMethod: signIn?.method ?? null });
            if (managed.status === "consumed" || managed.status === "evidence_unavailable") return managed;
            const provisioningKind = inspectProvisioningResponseKind(response, true, true);
            const restricted = provisioningKind === "restricted";
            const restrictedCustody = restricted ? await (async () => {
                if (authRequest.approvalTokenEpoch === null) return null;
                await acquireAccountSessionOwnerMetadataFenceInTx(tx, responseAccountId, 'content');
                const current = await readCurrentAccountPqBindingInTx(tx, responseAccountId);
                if (!current) return null;
                const binding = await verifyApprovedInstallationBinding({
                    binding: authRequest.installationBinding,
                    candidate: authRequest.installationBindingCandidate,
                    homeId: serverIdentityId,
                    accountId: responseAccountId,
                    accountSigningPublicKey: Buffer.from(current.binding.mlDsa65Pk, "base64url"),
                });
                if (!binding || binding === "account_not_enrolled") return null;
                const { machineId, installationId } = binding;
                return { proof: current.proof, scope: { v: 1 as const, homeId: serverIdentityId, machineId, installationId } };
            })() : null;
            if (restricted && !restrictedCustody) return { status: "evidence_unavailable" } as const;
            const resolved = await resolveApprovedTerminalEvidenceInTx(tx, {
                accountId: responseAccountId,
                approvalTokenEpoch: authRequest.approvalTokenEpoch,
                snapshotValue: authRequest.authenticationEvidence,
                requestHomeEnv,
            });
            if (resolved.status === "unavailable") {
                return { status: "evidence_unavailable" } as const;
            }
            const claim = await tx.terminalAuthRequest.updateMany({
                where: { id: authRequest.id, claimedAt: null },
                data: { claimedAt: new Date() },
            });
            if (claim.count === 0) return { status: "consumed" } as const;

            // Minting failure rolls back the claim. Pairing provenance requires
            // a consumed, hardened claim carrying the Account's active content custody.
            const terminalPairingClaimConsumedV1 = authRequest.deploymentAppEnrollment === null
                && (provisioningKind === "dataKey" || provisioningKind === "rotatedContent");
            const token = await auth.createTokenInTx(tx, responseAccountId, {
                session: authRequest.id,
                ...(managed.status === "current" ? { managedEnrollment: managed.scope } : {}),
                ...(authRequest.deploymentAppEnrollment !== null
                    ? { deploymentAppEnrollment: authRequest.deploymentAppEnrollment }
                    : {}),
                ...(terminalPairingClaimConsumedV1 ? { terminalPairingClaimConsumedV1: true } : {}),
                ...(restrictedCustody ? { restrictedMachine: restrictedCustody.scope } : {}),
            }, {
                signIn: { existing: authRequest.id, record: signIn },
                kind: restrictedCustody ? "restricted_machine" : "terminal",
                authority: "account_automation",
                ...(resolved.evidence.length > 0 ? { authenticationEvidence: resolved.evidence } : {}),
            });
            return { status: "created", token, restrictedCustody } as const;
        }).catch(error => {
            if (error instanceof AccountSignInMissingError) return { status: "consumed" } as const;
            throw error;
        });
        if (tokenResult.status === "consumed") return reply.code(410).send({ error: "consumed" as const });
        if (tokenResult.status === "evidence_unavailable") {
            return reply.code(409).send({ error: "credential_authentication_evidence_unavailable" as const });
        }
        return reply.send({
            ...buildTerminalAuthAuthorizedPayload({
                token: tokenResult.token, response, serverIdentityId, installationBinding: authRequest.installationBinding,
            }),
            ...(tokenResult.restrictedCustody ? {
                accessClass: "restricted" as const, accountPqBinding: tokenResult.restrictedCustody.proof,
            } : {}),
        });

    });

    // Decline an open request. Holding its link is enough: the same link already lets its holder approve the
    // computer into their own Account. The request stays until it expires, consumed without a response, so neither
    // this link nor a copy can approve it, and a terminal that asks again doesn't reopen it.
    app.post('/v1/auth/request/decline', {
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "auth.terminalRequest.claim") },
        schema: {
            body: z.object({ publicKey: z.string().check(z.maxLength(512)) }),
            response: {
                200: z.object({ declined: z.literal(true) }),
                401: z.object({ error: z.literal("Invalid public key") }),
                409: z.object({ error: z.literal("already_completed") }),
            },
        },
    }, async (request, reply) => {
        let publicKeyHex: string;
        try {
            publicKeyHex = privacyKit.encodeHex(privacyKit.decodeBase64(request.body.publicKey));
        } catch {
            return reply.code(401).send({ error: "Invalid public key" });
        }
        const declined = await db.terminalAuthRequest.updateMany({
            where: { publicKey: publicKeyHex, response: null, responseAccountId: null, claimedAt: null },
            data: { claimedAt: new Date() },
        });
        if (declined.count === 0) {
            const existing = await db.terminalAuthRequest.findUnique({ where: { publicKey: publicKeyHex } });
            if (existing && !isTerminalAuthRequestDeclined(existing)) return reply.code(409).send({ error: "already_completed" });
        }
        return reply.send({ declined: true });
    });

    // Approve auth request
    app.post('/v1/auth/response', {
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "auth.terminalRequest.complete") },
        preHandler: app.authenticate,
        schema: {
            body: z.strictObject({
                response: z.string(),
                publicKey: z.string(),
                responseKind: z.optional(z.enum(["tokenOnly", "dataKey", "rotatedContent", "restricted"])),
                accessClass: z.optional(MachineAccessClassV1Schema),
                authorizeUnattendedTeamAccess: z.optional(z.boolean()),
                installationBinding: z.optional(z.unknown()),
                /** The computer whose sign-in this answers restricted, or with nobody present. It only ever refuses more. */
                admittedManagedMachine: z.optional(z.strictObject({ homeId: z.string(), managedId: z.string(),
                    /** The answering device's seal over a Restricted computer's own keys, kept for its registration. */
                    installationKeySelfBindingV1: z.optional(MachineInstallationKeySelfBindingV1Schema) })),
            }),
            response: {
                200: TerminalApprovalSuccessSchema,
                400: z.object({ error: z.literal("invalid_provisioning_response") }),
                401: z.object({ error: z.enum(["Invalid public key", "invalid_token"]) }),
                403: PresentUserRequiredResponseSchema,
                404: z.object({ error: z.literal("Request not found") }),
                409: z.union([z.strictObject({
                    error: z.enum([
                        "provisioning_kind_mismatch",
                        "provisioning_material_unavailable",
                        "already_completed",
                        "enrollment_unavailable",
                        "installation_binding_invalid",
                    ]),
                }), AccountRecipientKeyUnavailableResponseSchema]),
                426: z.strictObject({ error: z.literal("terminal_provisioning_update_required") }),
            },
        }
    }, async (request, reply) => {
        const requestHomeEnv = await readRequestHomeEnv(request);
        debug({ module: 'auth-response' }, `Auth response endpoint hit - user: ${request.userId}`);
        const tweetnacl = (await import("tweetnacl")).default;
        if (String(request.body.publicKey).length > 512) {
            return reply.code(401).send({ error: 'Invalid public key' });
        }
        let publicKey: ReturnType<typeof privacyKit.decodeBase64>;
        try {
            publicKey = privacyKit.decodeBase64(request.body.publicKey);
        } catch {
            return reply.code(401).send({ error: 'Invalid public key' });
        }
        const isValid = tweetnacl.box.publicKeyLength === publicKey.length;
        if (!isValid) {
            return reply.code(401).send({ error: 'Invalid public key' });
        }
        const responseKind = request.body.responseKind;
        if (!responseKind) {
            return reply.code(426).send({ error: "terminal_provisioning_update_required" });
        }
        const publicKeyHex = privacyKit.encodeHex(publicKey);
        const requestedUnattendedAccess = request.body.authorizeUnattendedTeamAccess === true;
        const restricted = request.body.accessClass === "restricted";
        if (restricted !== (responseKind === "restricted") || (restricted && requestedUnattendedAccess)) {
            return reply.code(409).send({ error: "provisioning_kind_mismatch" });
        }
        const { installationBinding: submittedInstallationBinding, admittedManagedMachine } = request.body;
        const bindingHomeId = submittedInstallationBinding === undefined ? null : await getOrCreateServerIdentityId(process.env);
        const outcome = await inTx(async (tx) => {
            const approver = await admitPairingApproverInTx(tx, request);
            if (approver === "invalid_token") return { status: approver } as const;
            if (approver === "present_user_required") return { status: approver } as const;
            const managed = admittedManagedMachine
                ? await tx.managedMachine.findUnique({ where: { id: admittedManagedMachine.managedId } }) : null;
            if (admittedManagedMachine) {
                if (managed?.homeId !== admittedManagedMachine.homeId || readManagedEnrollmentAccountId(managed) !== request.userId) {
                    return { status: "present_user_required" } as const;
                }
                const { unattendedSignIn } = await readManagedEnrollmentAccessInTx(tx, managed);
                if (unattendedSignIn !== "full" && !(restricted && unattendedSignIn === "restricted")) {
                    return { status: "present_user_required" } as const;
                }
            }
            const completed = await completeTerminalAuthRequestInTx(tx, {
                accountId: request.userId, publicKeyHex, response: request.body.response, responseKind,
                restricted, requestedUnattendedAccess, submittedInstallationBinding, bindingHomeId,
                requestHomeEnv, authenticationEvidence: request.authTokenAuthenticationEvidence, isTerminalAuthExpired,
            });
            const seal = admittedManagedMachine?.installationKeySelfBindingV1;
            if (completed.status === "success" && completed.binding && restricted && managed && seal) {
                const { machineId, installationId } = completed.binding;
                await retainRestrictedKeySelfBindingInTx(tx, managed, { machineId, installationId, seal });
            }
            return completed;
        });

        if (outcome.status === "present_user_required") return reply.code(403).send({ error: outcome.status });
        if (outcome.status === "invalid_token") return reply.code(401).send({ error: "invalid_token" });
        if (outcome.status === "success") {
            return reply.send(outcome.receipt);
        }
        const { statusCode, ...body } = terminalAuthCompletionFailure(outcome);
        return reply.code(statusCode).send(body);
    });
}
