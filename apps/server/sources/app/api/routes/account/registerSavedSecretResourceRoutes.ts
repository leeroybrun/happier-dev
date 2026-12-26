import { decodeBase64, encodeBase64 } from "privacy-kit";
import { z } from "zod/mini";

import { SavedSecretResourceActionErrorV1Schema, SavedSecretResourceEnvelopeRepairInputV1Schema, SavedSecretResourceEnvelopeRepairOutputV1Schema, SavedSecretResourceRecipientEnvelopeInputV1Schema, SharedSavedSecretCreateInputV1Schema, SharedSavedSecretDeleteInputV1Schema, SharedSavedSecretDeleteOutputV1Schema, SharedSavedSecretGrantsSetInputV1Schema, SharedSavedSecretListInputV1Schema, SharedSavedSecretListOutputV1Schema, SharedHostedCredentialListInputV1Schema, SharedHostedCredentialListOutputV1Schema, SharedSavedSecretMutationOutputV1Schema, SharedSavedSecretPromoteInputV1Schema, SharedSavedSecretPromoteOutputV1Schema, SharedSavedSecretUpdateInputV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import { AccountSettingsUpgradeInputV1Schema, AccountSettingsUpgradeOutputV1Schema } from '@happier-dev/protocol/account/settings/accountSettingsUpgradeV1';
import { savedSecretMaterialsPredecessorReadV1, SavedSecretResourceMaterialsResponseV1Schema, SavedSecretResourceEnvelopeCensusRequestV1Schema, SavedSecretResourceEnvelopeCensusResponseV1Schema, SavedSecretResourceOwedEnvelopeCensusResponseV1Schema } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { personalSavedSecretResourceMutationActionIdV1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionIdsV1';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { evaluateApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import type { FastifyRequest } from 'fastify';
import { inReadSnapshot, inTx } from "@/storage/inTx";
import { getDbProviderFromEnv } from '@/storage/prisma';
import { AccountSettingsPublicationConflict } from '@/app/accountSettings/writeAccountSettingsInTx';
import { readUserKvMutationConflict } from '@/app/kv/kvMutate';
import { type Fastify } from "../../types";
import { isMachineCliSignIn } from "@/app/auth/accountSignIns";
import { isNonMachinePresentUserSignIn, isVerifiedPresentPersonRequest, requireNonMachinePresentUserSignIn, requireOwnSignIn, requirePresentUser, PRESENT_USER_REQUIRED_ERROR, PresentUserRequiredResponseSchema } from "@/app/api/utils/requirePresentUser";
import { requireRouteActionAuthority } from "@/app/api/utils/requireRouteActionAuthority";
import {
    createSavedSecretResourceInTx,
    deleteSavedSecretResourceInTx,
    listSavedSecretResourceMaterialsForAccountInTx,
    listSavedSecretResourceEnvelopeCensusInTx,
    listOwedSavedSecretResourceEnvelopesInTx,
    listSavedSecretResourcePageForAccountInTx,
    listHostedCredentialResourcesInTx,
    promoteSavedSecretResourceInTx,
    readOwnedHostedCredentialPinInTx,
    repairSavedSecretResourceKeyEnvelopesInTx,
    SavedSecretResourceTransactionAbort,
    setSavedSecretGrantAutomationScopeInTx,
    setSavedSecretResourceGrantsInTx,
    updateSavedSecretResourceInTx,
    upgradeAccountSettingsInTx,
    type SavedSecretResourceServiceError,
} from "@/app/account/savedSecrets/savedSecretResourceService";
import { homeDomainActionPathForMethod } from "@/app/api/routes/actions/homeDomainActionRoute";
import { readTeamOperationAuthenticationFromRequest } from "@/app/teams/actorContext";
import { SavedSecretResourceMaterialSelectionV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import { registerSavedSecretActivityRoutes } from '@/app/account/savedSecrets/registerSavedSecretActivityRoutes';

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy;
}

function decodeEnvelopeBytes(value: string): Uint8Array<ArrayBuffer> | null {
    try {
        return copyBytes(decodeBase64(value, "base64"));
    } catch {
        return null;
    }
}

function decodeEnvelopes(
    envelopes: readonly z.infer<typeof SavedSecretResourceRecipientEnvelopeInputV1Schema>[] | undefined,
): ReadonlyArray<{
    recipientAccountId: string;
    encryptedDataKey: Uint8Array<ArrayBuffer>;
    recipientContentPublicKeyFingerprint: string;
}> | null {
    if (!envelopes) return [];
    const decoded = envelopes.map((envelope) => {
        const encryptedDataKey = decodeEnvelopeBytes(envelope.encryptedDataKey);
        return encryptedDataKey
            ? {
                recipientAccountId: envelope.recipientAccountId,
                encryptedDataKey,
                recipientContentPublicKeyFingerprint: envelope.recipientContentPublicKeyFingerprint,
            }
            : null;
    });
    return decoded.every((envelope): envelope is NonNullable<typeof envelope> => envelope !== null)
        ? decoded
        : null;
}

type SavedSecretCustodyInput = Readonly<{
    accountGrants?: readonly string[]; teamGrants?: readonly string[]; groupGrants?: readonly string[];
    keyEnvelopes?: readonly Readonly<{ recipientAccountId: string }>[];
    storedContent?: z.infer<typeof SharedSavedSecretCreateInputV1Schema>['storedContent'];
}>;

/** Nobody but the owner receives the secret, and no hosted worker may read it. */
function keepsOwnerCustody(ownerAccountId: string, secret: SavedSecretCustodyInput): boolean {
    return !secret.accountGrants?.length && !secret.teamGrants?.length && !secret.groupGrants?.length
        && !secret.keyEnvelopes?.some(envelope => envelope.recipientAccountId !== ownerAccountId)
        && !(secret.storedContent?.t === "plain" && "hostedWorkerConsents" in secret.storedContent.v
            && secret.storedContent.v.hostedWorkerConsents?.length);
}

/**
 * The person's own computer signed this token call. It asks under the person's approval settings and signs only the
 * exact input it carries out; somebody else's computer the token may use has no say over the person's secrets.
 */
function isSignedByOwnComputer(request: FastifyRequest): boolean {
    return request.externalActionExecutionCustodianAccountId === request.userId;
}

/**
 * Whether an API token's signed call may make this change. A call for the sharing Action itself, or for a plugin
 * Action or explicit approval request whose token also covers it, may name an audience. A personal secret Action
 * (`secrets.create`, `.update`, `.link`, `.export`) reviewed no audience, so it keeps the secret with its owner.
 */
function isApiTokenSecretChangeAdmitted(
    request: FastifyRequest,
    actionId: "secrets.shared.create" | "secrets.shared.promote" | "secrets.shared.update" | "secrets.shared.grants.set",
    secrets: readonly SavedSecretCustodyInput[],
): boolean {
    if (request.authTokenKind !== "api_token") return true;
    const rootActionId = request.externalActionRootActionId ?? "";
    const personal = personalSavedSecretResourceMutationActionIdV1(rootActionId) === actionId
        && secrets.every(secret => keepsOwnerCustody(request.userId, secret));
    // Saving a new secret of the person's own replaces nothing and tells nobody, so any computer the token may use can.
    if (personal && actionId === "secrets.shared.create") return true;
    if (!isSignedByOwnComputer(request)) return false;
    if (personal || rootActionId === actionId) return true;
    const grant = request.apiTokenPrincipal?.grant;
    return (rootActionId === ACTION_INVOKE_ACTION_ID_V1 || rootActionId === "approval.request.create")
        && !!grant && evaluateApiTokenGrantV1({ grant, actionId }).ok;
}

// Entity catalog routes consume the same wire-to-native envelope boundary.
export { decodeEnvelopes as decodeSavedSecretResourceEnvelopes };

// Composite mutations can return a rejection or throw it to roll back earlier
// writes. Its public classification must be independent of that transaction path.
function savedSecretResourceErrorHttpStatus<MissingResourceStatus extends 400 | 404>(
    error: "resource_not_found" | "forbidden" | "invalid_resource",
    missingResourceStatus: MissingResourceStatus,
): 400 | 403 | MissingResourceStatus;
function savedSecretResourceErrorHttpStatus<MissingResourceStatus extends 400 | 404>(
    error: SavedSecretResourceServiceError,
    missingResourceStatus: MissingResourceStatus,
): 400 | 403 | 409 | MissingResourceStatus;
function savedSecretResourceErrorHttpStatus(
    error: SavedSecretResourceServiceError,
    missingResourceStatus: 400 | 404,
): 400 | 403 | 404 | 409 {
    if (error === "forbidden" || error === "recipient_mode_unsupported" || error === 'terms_acceptance_required'
        || error === 'team_authentication_required' || error === 'team_authentication_unavailable') return 403;
    if (error === "resource_not_found") return missingResourceStatus;
    if (error === "resource_changed" || error === "recipient_changed"
        || error === "settings_conflict" || error === "references_conflict" || error === "account_mode_mismatch") return 409;
    return 400;
}

export function registerSavedSecretResourceRoutes(app: Fastify): void {
    registerSavedSecretActivityRoutes(app);
    // Personal resource management does not require Teams. The resource owner
    // still gates every Team-derived audience/access arm before admitting it.
    const routes = app;
    routes.post(homeDomainActionPathForMethod('secrets.shared.hostedCredentials.list', 'POST'), {
        preHandler: app.authenticate,
        schema: { body: SharedHostedCredentialListInputV1Schema, response: {
            200: SharedHostedCredentialListOutputV1Schema,
            400: SavedSecretResourceActionErrorV1Schema,
            403: SavedSecretResourceActionErrorV1Schema,
            404: SavedSecretResourceActionErrorV1Schema,
            500: SavedSecretResourceActionErrorV1Schema,
        } },
    }, async (request, reply) => {
        try {
            const selection = request.body;
            if ('resourceId' in selection) {
                const pin = await inReadSnapshot(tx => readOwnedHostedCredentialPinInTx(tx, {
                    ...selection, requesterAccountId: request.userId,
                }), { singleStatementRead: true });
                if (pin.ok) return reply.send({ resources: [pin.value] });
                const status = pin.error === 'resource_not_found' ? 404 : pin.error === 'hosted_worker_use_not_allowed' ? 403 : 400;
                return reply.code(status).send({ error: pin.error });
            }
            const authentication = readTeamOperationAuthenticationFromRequest(request);
            return reply.send(await inReadSnapshot(tx => listHostedCredentialResourcesInTx(tx, {
                ...selection, requesterAccountId: request.userId, authentication,
            })));
        } catch {
            return reply.code(500).send({ error: 'internal' });
        }
    });
    const listSavedSecrets = "secrets.shared.list";
    routes.get(homeDomainActionPathForMethod(listSavedSecrets, "GET"), {
        config: { allowAdmittedRemoteMcpAction: listSavedSecrets },
        preHandler: app.authenticate,
        // Catalog reads intentionally return metadata only. Raw plaintext or
        // recipient DEKs are never exposed through a generic HTTP reveal API;
        // materialization remains owned by the admitted daemon/client path.
        schema: { querystring: z.extend(SharedSavedSecretListInputV1Schema, {
            includeHostedWorkerConsents: z.optional(z.pipe(z.literal('true'), z.transform(() => true as const))),
        }),
            response: { 200: SharedSavedSecretListOutputV1Schema, 403: SavedSecretResourceActionErrorV1Schema, 500: SavedSecretResourceActionErrorV1Schema } },
    }, async (request, reply) => {
        try {
            const authentication = readTeamOperationAuthenticationFromRequest(request);
            const page = await inReadSnapshot(tx => listSavedSecretResourcePageForAccountInTx(tx, {
                ...request.query, actorAccountId: request.userId, authentication,
            }));
            if (!page.ok) return reply.code(403).send({ error: page.error });
            return reply.send(page.value);
        } catch {
            return reply.code(500).send({ error: "internal" });
        }
    });

    routes.get("/v1/account/saved-secrets/resources/materials", {
        preHandler: app.authenticate,
        schema: { querystring: SavedSecretResourceMaterialSelectionV1Schema, response: { 200: SavedSecretResourceMaterialsResponseV1Schema, 400: SavedSecretResourceActionErrorV1Schema, 403: SavedSecretResourceActionErrorV1Schema, 404: SavedSecretResourceActionErrorV1Schema, 409: SavedSecretResourceActionErrorV1Schema, 500: SavedSecretResourceActionErrorV1Schema } },
    }, async (request, reply) => {
        try {
            const authentication = readTeamOperationAuthenticationFromRequest(request);
            const selection = request.query;
            if (selection.requireManage && (request.authTokenKind !== 'account' || request.authAuthority !== 'present_user'
                || isMachineCliSignIn(request))) {
                return reply.code(403).send({ error: 'forbidden' });
            }
            const { headerName, headerValue } = savedSecretMaterialsPredecessorReadV1;
            const ordinaryRead = !selection.requireManage && request.headers[headerName] === headerValue;
            const exactReveal = ordinaryRead && selection.resourceId !== undefined && selection.expectedRevision !== undefined;
            const result = await inReadSnapshot(async tx => {
                const rows = await listSavedSecretResourceMaterialsForAccountInTx(tx, request.userId, authentication,
                    selection.resourceId ? [selection.resourceId] : selection.resourceIds, selection.includeReferenceCensus === true,
                    exactReveal ? 'exact_reveal' : ordinaryRead ? 'ordinary_read' : 'current_only');
                // The qualified loader is the one decision: an unauthorized resource answers like a missing one,
                // a visible non-owned resource refuses management, and its row revision decides currentness.
                if (selection.resourceId && (selection.requireManage || selection.expectedRevision !== undefined)) {
                    const [row] = rows;
                    if (!row) return { ok: false as const, error: 'resource_not_found' as const };
                    if (selection.requireManage && row.ownerAccountId !== request.userId) return { ok: false as const, error: 'forbidden' as const };
                    if (selection.expectedRevision !== undefined && row.revision !== selection.expectedRevision) {
                        return { ok: false as const, error: 'resource_changed' as const };
                    }
                }
                return { ok: true as const, rows };
            });
            if (!result.ok) return reply.code(savedSecretResourceErrorHttpStatus(result.error, 404)).send({ error: result.error });
            const rows = result.rows;
            return reply.send({
                resources: rows.map((row) => {
                    if (!("resourceId" in row)) return { entry: row.entry };
                    return {
                        resourceId: row.resourceId,
                        encryptionMode: row.encryptionMode,
                        entry: row.entry,
                        storedContent: row.storedContent,
                        recipientEnvelope: row.encryptedDataKey && row.recipientContentPublicKeyFingerprint
                        ? {
                            encryptedDataKey: encodeBase64(copyBytes(row.encryptedDataKey), "base64"),
                            recipientContentPublicKeyFingerprint: row.recipientContentPublicKeyFingerprint,
                        }
                        : null,
                    };
                }),
            });
        } catch {
            return reply.code(500).send({ error: "internal" });
        }
    });

    // The custodian's repair sweep: every owned E2EE resource's owed envelopes in one read (owner-only by query).
    routes.get("/v1/account/saved-secrets/resources/envelope-census/owed", {
        preHandler: app.authenticate,
        schema: { response: { 200: SavedSecretResourceOwedEnvelopeCensusResponseV1Schema } },
    }, async (request, reply) => {
        const resources = await inReadSnapshot((tx) => listOwedSavedSecretResourceEnvelopesInTx(tx, { accountId: request.userId }));
        return reply.code(200).send({ resources: resources.map((resource) => ({ ...resource, recipients: [...resource.recipients] })) });
    });

    routes.get("/v1/account/saved-secrets/resources/envelope-census", {
        preHandler: app.authenticate,
        schema: {
            querystring: SavedSecretResourceEnvelopeCensusRequestV1Schema,
            response: {
                200: SavedSecretResourceEnvelopeCensusResponseV1Schema,
                400: SavedSecretResourceActionErrorV1Schema,
                403: SavedSecretResourceActionErrorV1Schema,
                404: SavedSecretResourceActionErrorV1Schema,
            },
        },
    }, async (request, reply) => {
        const parsed = SavedSecretResourceEnvelopeCensusRequestV1Schema.safeParse(request.query);
        if (!parsed.success) return reply.code(400).send({ error: "invalid_cursor" });
        const result = await inReadSnapshot((tx) => listSavedSecretResourceEnvelopeCensusInTx(tx, {
            accountId: request.userId,
            resourceId: parsed.data.resourceId,
            cursor: parsed.data.cursor,
            limit: parsed.data.limit,
            authentication: readTeamOperationAuthenticationFromRequest(request),
        }));
        if (!result.ok) {
            return reply.code(savedSecretResourceErrorHttpStatus(result.error, 404)).send({ error: result.error });
        }
        return reply.code(200).send({
            ...result.value,
            recipients: [...result.value.recipients],
        });
    });

    routes.post("/v1/account/saved-secrets/resources/envelopes/repair", {
        preHandler: [app.authenticate, requirePresentUser],
        schema: {
            body: SavedSecretResourceEnvelopeRepairInputV1Schema,
            response: {
                200: SavedSecretResourceEnvelopeRepairOutputV1Schema,
                400: SavedSecretResourceActionErrorV1Schema,
                403: z.union([PresentUserRequiredResponseSchema, SavedSecretResourceActionErrorV1Schema]),
                404: SavedSecretResourceActionErrorV1Schema,
                409: SavedSecretResourceActionErrorV1Schema,
            },
        },
    }, async (request, reply) => {
        const parsed = SavedSecretResourceEnvelopeRepairInputV1Schema.safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: "invalid_resource" });
        const keyEnvelopes = decodeEnvelopes(parsed.data.keyEnvelopes);
        if (!keyEnvelopes) return reply.code(400).send({ error: "invalid_resource" });
        const result = await inTx((tx) => repairSavedSecretResourceKeyEnvelopesInTx(tx, {
            accountId: request.userId,
            resourceId: parsed.data.resourceId,
            expectedRevision: parsed.data.expectedRevision,
            keyEnvelopes,
            authentication: readTeamOperationAuthenticationFromRequest(request),
        }), { /* Secret recipient keys, effective grants and cross-owner reference censuses must stay coherent. */ isolationLevel: "Serializable" });
        if (!result.ok) {
            return reply.code(savedSecretResourceErrorHttpStatus(result.error, 404)).send({ error: result.error });
        }
        return reply.send(result.value);
    });

    const createSavedSecretEffect = "secrets.shared.create";
    routes.post(homeDomainActionPathForMethod(createSavedSecretEffect, "POST"), {
        preHandler: [app.authenticate, requireRouteActionAuthority(createSavedSecretEffect, "account")],
        schema: {
            body: SharedSavedSecretCreateInputV1Schema,
            response: {
                200: SharedSavedSecretMutationOutputV1Schema,
                400: SavedSecretResourceActionErrorV1Schema,
                403: z.union([PresentUserRequiredResponseSchema, SavedSecretResourceActionErrorV1Schema]),
                409: SavedSecretResourceActionErrorV1Schema,
            },
        },
    }, async (request, reply) => {
        const parsed = SharedSavedSecretCreateInputV1Schema.safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: "invalid_resource" });
        const body = parsed.data;
        if (!isApiTokenSecretChangeAdmitted(request, createSavedSecretEffect, [body])) {
            return reply.code(403).send({ error: PRESENT_USER_REQUIRED_ERROR });
        }
        const keyEnvelopes = decodeEnvelopes(body.keyEnvelopes);
        if (!keyEnvelopes) return reply.code(400).send({ error: "invalid_resource" });
        const authentication = readTeamOperationAuthenticationFromRequest(request);
        const result = await inTx((tx) => createSavedSecretResourceInTx(tx, {
            accountId: request.userId,
            authentication,
            ...(isNonMachinePresentUserSignIn(request) && isVerifiedPresentPersonRequest(request)
                ? { homeCloudCredentialConsentByOwner: true as const } : {}),
            resourceId: body.resourceId,
            displayName: body.displayName,
            kind: body.kind,
            encryptionMode: body.encryptionMode,
            storedContent: body.storedContent,
            termsAcceptance: body.termsAcceptance,
            accountGrants: body.accountGrants,
            teamGrants: body.teamGrants,
            groupGrants: body.groupGrants,
            keyEnvelopes,
        }), { /* Secret recipient keys, effective grants and cross-owner reference censuses must stay coherent. */ isolationLevel: "Serializable" });
        if (!result.ok) {
            return reply.code(savedSecretResourceErrorHttpStatus(result.error, 400)).send({ error: result.error });
        }
        return reply.send(result.value);
    });

    const requirePromotionAuthority = requireRouteActionAuthority("secrets.shared.promote", "account");
    routes.post(homeDomainActionPathForMethod("secrets.shared.promote", "POST"), {
        preHandler: [app.authenticate, async (request, reply) => {
            if (request.body && typeof request.body === 'object' && 'operation' in request.body) return requireNonMachinePresentUserSignIn(request, reply);
            if (request.externalActionOwnedPrivateCredentialPromotionAdmitted === true) return;
            return requirePromotionAuthority(request, reply);
        }],
        schema: {
            body: z.union([AccountSettingsUpgradeInputV1Schema, SharedSavedSecretPromoteInputV1Schema]),
            response: {
                200: z.union([SharedSavedSecretPromoteOutputV1Schema, AccountSettingsUpgradeOutputV1Schema]),
                400: SavedSecretResourceActionErrorV1Schema,
                403: z.union([PresentUserRequiredResponseSchema, SavedSecretResourceActionErrorV1Schema]),
                409: SavedSecretResourceActionErrorV1Schema,
            },
        },
    }, async (request, reply) => {
        if ('operation' in request.body) {
            const upgrade = request.body;
            const resources = upgrade.savedSecrets.map(resource => {
                const keyEnvelopes = decodeEnvelopes(resource.keyEnvelopes);
                return keyEnvelopes && { ...resource, accountId: request.userId, keyEnvelopes };
            });
            if (resources.some(resource => resource === null)) return reply.code(400).send({ error: 'invalid_resource' });
            try {
                const result = await inTx(tx => upgradeAccountSettingsInTx(tx, { accountId: request.userId,
                    authentication: readTeamOperationAuthenticationFromRequest(request), upgrade,
                    resources: resources.filter(resource => resource !== null) }), { isolationLevel: 'Serializable' });
                if (!result.ok) return reply.code(savedSecretResourceErrorHttpStatus(result.error, 400)).send({ error: result.error });
                return reply.send(result.value);
            } catch (error) {
                if (error instanceof AccountSettingsPublicationConflict) {
                    const failure = error.result.status === 'version_mismatch' ? 'settings_conflict' : 'settings_invalid';
                    return reply.code(savedSecretResourceErrorHttpStatus(failure, 400)).send({ error: failure });
                }
                if (await readUserKvMutationConflict(error)) return reply.code(409).send({ error: 'references_conflict' });
                if (error instanceof SavedSecretResourceTransactionAbort) {
                    return reply.code(savedSecretResourceErrorHttpStatus(error.error, 400)).send({ error: error.error });
                }
                throw error;
            }
        }
        const parsed = SharedSavedSecretPromoteInputV1Schema.safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: "invalid_resource" });
        const body = parsed.data;
        if (request.externalActionOwnedPrivateCredentialPromotionAdmitted !== true
            && !isApiTokenSecretChangeAdmitted(request, "secrets.shared.promote", [body, ...(body.additionalSavedSecretResources ?? [])])) {
            return reply.code(403).send({ error: PRESENT_USER_REQUIRED_ERROR });
        }
        const keyEnvelopes = decodeEnvelopes(body.keyEnvelopes);
        if (!keyEnvelopes) return reply.code(400).send({ error: "invalid_resource" });
        const additionalResources = (body.additionalSavedSecretResources ?? []).map(resource => {
            const decoded = decodeEnvelopes(resource.keyEnvelopes);
            return decoded ? { ...resource, keyEnvelopes: decoded } : null;
        });
        if (additionalResources.some(resource => resource === null)) return reply.code(400).send({ error: "invalid_resource" });
        let result;
        try {
            result = await inTx(async (tx) => {
                const promoted = await promoteSavedSecretResourceInTx(tx, {
                accountId: request.userId,
                authentication: readTeamOperationAuthenticationFromRequest(request),
                resourceId: body.resourceId,
                displayName: body.displayName,
                kind: body.kind,
                encryptionMode: body.encryptionMode,
                storedContent: body.storedContent,
                termsAcceptance: body.termsAcceptance,
                accountGrants: body.accountGrants,
                teamGrants: body.teamGrants,
                groupGrants: body.groupGrants,
                keyEnvelopes,
                expectedSettingsVersion: body.expectedSettingsVersion,
                nextSettings: body.nextSettings,
                referenceCensus: body.referenceCensus,
                profileMutations: body.profileMutations,
                catalogMutations: body.catalogMutations,
                remoteHostMutation: body.remoteHostMutation,
                notificationChannelMutation: body.notificationChannelMutation,
                ...(body.connectedAccountCredentialMutation ? { connectedAccountCredentialMutation: body.connectedAccountCredentialMutation } : {}),
                additionalSavedSecretResources: additionalResources.filter((resource): resource is NonNullable<typeof resource> => resource !== null),
                personalSecretPromotions: body.personalSecretPromotions,
                opaquePresetRewrites: body.opaquePresetRewrites,
                });
                return promoted;
            }, { /* Secret recipient keys, effective grants and cross-owner reference censuses must stay coherent. */ isolationLevel: "Serializable" });
        } catch (error) {
            if (await readUserKvMutationConflict(error)) {
                return reply.code(savedSecretResourceErrorHttpStatus('references_conflict', 400)).send({ error: 'references_conflict' });
            }
            if (error instanceof AccountSettingsPublicationConflict) {
                const failure = error.result.status === 'version_mismatch' ? 'settings_conflict'
                    : error.result.status === 'profile_transfer_mismatch' ? 'references_conflict' : 'settings_invalid';
                return reply.code(savedSecretResourceErrorHttpStatus(failure, 400)).send({ error: failure });
            }
            if (error instanceof SavedSecretResourceTransactionAbort) {
                return reply.code(savedSecretResourceErrorHttpStatus(error.error, 400)).send({ error: error.error });
            }
            throw error;
        }
        if (!result.ok) {
            return reply.code(savedSecretResourceErrorHttpStatus(result.error, 400)).send({ error: result.error });
        }
        return reply.send(result.value);
    });

    routes.post(homeDomainActionPathForMethod("secrets.shared.update", "POST"), {
        preHandler: [app.authenticate, requireRouteActionAuthority("secrets.shared.update", "account")],
        schema: {
            body: SharedSavedSecretUpdateInputV1Schema,
            response: {
                200: SharedSavedSecretMutationOutputV1Schema,
                400: SavedSecretResourceActionErrorV1Schema,
                403: z.union([PresentUserRequiredResponseSchema, SavedSecretResourceActionErrorV1Schema]),
                404: SavedSecretResourceActionErrorV1Schema,
                409: SavedSecretResourceActionErrorV1Schema,
            },
        },
    }, async (request, reply) => {
        const parsed = SharedSavedSecretUpdateInputV1Schema.safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: "invalid_resource" });
        const body = parsed.data;
        if (!isApiTokenSecretChangeAdmitted(request, "secrets.shared.update", [body])) {
            return reply.code(403).send({ error: PRESENT_USER_REQUIRED_ERROR });
        }
        const keyEnvelopes = decodeEnvelopes(body.keyEnvelopes);
        if (!keyEnvelopes) return reply.code(400).send({ error: "invalid_resource" });
        const result = await inTx((tx) => updateSavedSecretResourceInTx(tx, {
            accountId: request.userId,
            authentication: readTeamOperationAuthenticationFromRequest(request),
            ...(isNonMachinePresentUserSignIn(request) && isVerifiedPresentPersonRequest(request)
                ? { homeCloudCredentialConsentByOwner: true as const } : {}),
            resourceId: body.resourceId,
            expectedRevision: body.expectedRevision,
            displayName: body.displayName,
            kind: body.kind,
            storedContent: body.storedContent,
            termsAcceptance: body.termsAcceptance,
            ...(body.toMode ? { toMode: body.toMode } : {}),
            keyEnvelopes,
        }), {
            // The owner serializes the complete Account audience before its
            // mode/key reads and Secret CAS. PostgreSQL must refresh the
            // pre-admission census snapshot after waiting for that fence.
            isolationLevel: getDbProviderFromEnv(process.env, 'postgres') === 'postgres' ? 'ReadCommitted' : 'Serializable',
        });
        if (!result.ok) {
            if (result.error === 'backup_rekey_required') return reply.code(409).send({
                error: result.error, backups: result.backups, hasOtherBackups: result.hasOtherBackups,
            });
            return reply.code(savedSecretResourceErrorHttpStatus(result.error, 404)).send({ error: result.error });
        }
        return reply.send(result.value);
    });

    const requireSharingAuthority = requireRouteActionAuthority("secrets.shared.grants.set", "account");
    routes.post(homeDomainActionPathForMethod("secrets.shared.grants.set", "POST"), {
        preHandler: [app.authenticate, async (request, reply) =>
            request.authOtherComputer ? requireOwnSignIn(request, reply) : requireSharingAuthority(request, reply)],
        schema: {
            body: SharedSavedSecretGrantsSetInputV1Schema,
            response: {
                200: SharedSavedSecretMutationOutputV1Schema,
                400: SavedSecretResourceActionErrorV1Schema,
                403: z.union([PresentUserRequiredResponseSchema, SavedSecretResourceActionErrorV1Schema]),
                404: SavedSecretResourceActionErrorV1Schema,
                409: SavedSecretResourceActionErrorV1Schema,
            },
        },
    }, async (request, reply) => {
        const parsed = SharedSavedSecretGrantsSetInputV1Schema.safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: "invalid_resource" });
        if (!isApiTokenSecretChangeAdmitted(request, "secrets.shared.grants.set", [parsed.data])) {
            return reply.code(403).send({ error: PRESENT_USER_REQUIRED_ERROR });
        }
        const authentication = readTeamOperationAuthenticationFromRequest(request);
        const { automationScope, keyEnvelopes: encodedEnvelopes, ...body } = parsed.data;
        if (automationScope !== undefined) {
            if (body.accountGrants.length || body.teamGrants.length || body.groupGrants.length || encodedEnvelopes !== undefined) {
                return reply.code(400).send({ error: "invalid_resource" });
            }
            const result = await inTx(tx => setSavedSecretGrantAutomationScopeInTx(tx, {
                resourceId: body.resourceId, expectedRevision: body.expectedRevision,
                automationScope, accountId: request.userId, authentication,
            }), { isolationLevel: 'Serializable' });
            if (!result.ok) return reply.code(savedSecretResourceErrorHttpStatus(result.error, 404)).send({ error: result.error });
            return reply.send(result.value);
        }
        const keyEnvelopes = decodeEnvelopes(encodedEnvelopes);
        if (!keyEnvelopes) return reply.code(400).send({ error: "invalid_resource" });
        const result = await inTx((tx) => setSavedSecretResourceGrantsInTx(tx, {
            accountId: request.userId,
            authentication,
            ...body,
            keyEnvelopes,
        }), { /* Secret recipient keys, effective grants and cross-owner reference censuses must stay coherent. */ isolationLevel: "Serializable" });
        if (!result.ok) {
            return reply.code(savedSecretResourceErrorHttpStatus(result.error, 400)).send({ error: result.error });
        }
        return reply.send(result.value);
    });

    routes.post(homeDomainActionPathForMethod("secrets.shared.delete", "POST"), {
        preHandler: [app.authenticate, requireRouteActionAuthority("secrets.shared.delete", "account")],
        schema: {
            body: SharedSavedSecretDeleteInputV1Schema,
            response: {
                200: SharedSavedSecretDeleteOutputV1Schema,
                400: SavedSecretResourceActionErrorV1Schema,
                403: z.union([PresentUserRequiredResponseSchema, SavedSecretResourceActionErrorV1Schema]),
                404: SavedSecretResourceActionErrorV1Schema,
                409: SavedSecretResourceActionErrorV1Schema,
            },
        },
    }, async (request, reply) => {
        if (request.authTokenKind === "api_token" && !isSignedByOwnComputer(request)) {
            return reply.code(403).send({ error: PRESENT_USER_REQUIRED_ERROR });
        }
        const parsed = SharedSavedSecretDeleteInputV1Schema.safeParse(request.body);
        if (!parsed.success) return reply.code(400).send({ error: "invalid_resource" });
        const body = parsed.data;
        let result;
        try {
            result = await inTx((tx) => deleteSavedSecretResourceInTx(tx, {
                accountId: request.userId,
                authentication: readTeamOperationAuthenticationFromRequest(request),
                resourceId: body.resourceId,
                expectedRevision: body.expectedRevision,
                expectedSettingsVersion: body.expectedSettingsVersion,
                referenceCensus: body.referenceCensus,
                onlyIfUnshared: body.onlyIfUnshared,
                managedResourceDispositions: body.managedResourceDispositions,
            }), { /* Secret recipient keys, effective grants and cross-owner reference censuses must stay coherent. */ isolationLevel: "Serializable" });
        } catch (error) {
            if (await readUserKvMutationConflict(error)) {
                return reply.code(savedSecretResourceErrorHttpStatus('references_conflict', 404)).send({ error: 'references_conflict' });
            }
            if (error instanceof SavedSecretResourceTransactionAbort) {
                return reply.code(savedSecretResourceErrorHttpStatus(error.error, 404)).send({ error: error.error });
            }
            throw error;
        }
        if (!result.ok) {
            if (result.error === "managed_resources_review_required") return reply.code(409).send({ error: result.error, resources: [...result.resources] });
            return reply.code(savedSecretResourceErrorHttpStatus(result.error, 404)).send({ error: result.error });
        }
        return reply.send(result.value);
    });
}
