import { randomBytes } from "node:crypto";
import { isMachineCliSignIn } from '@/app/auth/accountSignIns';
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod/mini";

import type { Fastify } from "../types";
import { log } from "@/utils/logging/log";
import { isWebLatencyTraceEnabled, timeWebLatencyPhase } from '@/utils/webLatencyTrace';
import { readAuthDiagnosticsLogsEnabled } from '@/app/home/settings/authDiagnosticsFlag';
import { captureAccountStoredContentCompatibilityForHttpRequest } from "@/app/clientCompatibility/accountStoredContentCompatibility";
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ACCOUNT_DIRECTORY_ERROR_CODES_V1 } from '@happier-dev/protocol/auth/accountDirectory';
import { TEAM_LEGACY_CREDENTIAL_REFUSAL_DETAILS_V1 } from '@happier-dev/protocol/teams';
import { parseAccountApiTokenBearerV1 } from '@happier-dev/protocol/auth/accountApiTokens';
import { type AuthTokenAuthenticationEvidenceV1 } from '@happier-dev/protocol/auth/authToken';
import { PROVIDER_BROKER_OPEN_HTTP_PATH_V1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { DEPLOYMENT_PREVIEW_ARTIFACT_READ_HEADER_V1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { APPROVED_ASK_REPLAY_VERIFY_HEADER_V1, EXTERNAL_ACTION_WORKFLOW_RUN_HEADER_V1 } from '@happier-dev/protocol/actions/externalActionApi';
import { SESSION_ORGANIZATION_BATCH_HTTP_PATH_V1, readSessionOrganizationWorkflowFilingV1 } from '@happier-dev/protocol/sessions/organization/batch';
import { redactHttpRequestUrlForLog } from "@/utils/logging/redactHttpRequestUrlForLog";
import {
    isLegacyHomeCredentialDeniedForRoute,
    isRestrictedAuthTokenDeniedForRoute,
    admitRestrictedMachineActionRoute,
    resolveRestrictedMachineRunAdmission,
    readRestrictedMachineSessionRoute,
    readRestrictedMachineSessionSignedRequest,
    isApiTokenSessionRouteGranted,
    readRestrictedCredentialRouteSessionIds,
    resolveApiTokenSessionActionForRoute,
    isExternalActionSessionRoutePurposeAllowed,
    PRESENT_USER_REQUIRED_ERROR,
} from "./apiTokenRouteAdmission";
import { resolveCommittedExternalActionInputMachine } from "@/app/api/socket/externalActionDispatcher";
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1 } from "@happier-dev/protocol/deployments/deploymentActionIdsV1";
import { DEPLOYMENT_ENVIRONMENT_CONTROLLER_HTTP_PATH_TEMPLATE_V1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { recordRequestMachineDriveReach } from "@/app/machines/machineDriveReach";
import { readBearerCredential, verifyRequestPrincipal, type RequestPrincipalVerification } from "./verifyRequestPrincipal";
import { isApiTokenRequestOriginAllowed } from "./isApiTokenRequestOriginAllowed";
import { readRequestHomeEnv, readRequestHomeLoginEligibilityEnv } from "@/app/home/settings/requestHomeEnv";
import { PresentUserRequiredResponseSchema } from "./requirePresentUser";
import { enableExternalActionHttpBody } from "./externalActionHttpBody";
import {
    EXTERNAL_ACTION_EFFECT_ACTION_HEADER,
    EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER,
    EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_VERIFY_HTTP_PATH_TEMPLATE_V1,
    EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1,
    EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER,
    EXTERNAL_ACTION_RESOLVED_TARGET_HEADER,
    EXTERNAL_ACTION_DEPLOYMENT_CHILD_EXECUTION_HEADER,
    EXTERNAL_ACTION_REVIEWED_CHILD_HEADER,
} from "@happier-dev/protocol/actions/externalActionApi";
import {
    decodeDeploymentChildExecutionV1,
    decodeReviewedActionChildHttpProofV1,
} from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { narrowCredentialAuthority } from "@/app/auth/effectiveCredentialAuthority";
import { ExternalActionAuthorizationRefusalPhaseSchema, projectExternalActionHttpError, type ExternalActionAuthorizationRefusalPhase } from '@happier-dev/protocol/actions/externalActionHttpError';
import { ActionExecuteFailureSchema, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import {
    verifyExternalActionDomainExecutionRequest,
    verifyExternalActionExecutionAuthorizationCurrentness,
    refuseExternalActionExecutionRequest,
    type DeploymentChildHttpRefusalReason,
} from "@/app/auth/externalActionExecutionAuthorization";
import { projectHttpAnswerForRequester } from "@/app/session/access/embedVisitorFailureProjection";

/** Account and declared Session-purpose routes without custom restricted-error configuration. */
export const AccountRouteAuthenticationForbiddenResponseSchema = z.union([
    PresentUserRequiredResponseSchema,
    z.strictObject({ error: z.literal("provider-required"), provider: z.string() }),
    z.strictObject({ error: z.literal("not-eligible") }),
    z.strictObject({ error: z.literal("credential_origin_denied") }),
    z.strictObject({ error: z.literal("credential_scope_denied"), authorizationRefusal: z.optional(ExternalActionAuthorizationRefusalPhaseSchema),
        details: ActionExecuteFailureSchema.shape.details, failureCause: ActionExecuteFailureSchema.shape.failureCause }),
]);

function readScalarHeader(value: unknown): string | null {
    return typeof value === "string" && value.length > 0 ? value : null;
}

function stampApiTokenPrincipal(request: FastifyRequest, principal: NonNullable<FastifyRequest["apiTokenPrincipal"]>): void {
    request.userId = principal.accountId;
    request.authTokenKind = "api_token";
    request.authAuthority = principal.authority;
    request.authTokenLegacy = false;
    request.authTokenAuthenticationEvidence = principal.authenticationEvidence;
    request.apiTokenPrincipal = principal;
}

async function isApiTokenRequestOriginDenied(request: FastifyRequest): Promise<boolean> {
    const origin = request.headers.origin;
    return origin !== undefined
        && request.apiTokenPrincipal !== undefined
        && !await isApiTokenRequestOriginAllowed(request.apiTokenPrincipal.grant, origin,
            () => readRequestHomeEnv(request));
}

function stampSessionRuntimePrincipal(
    request: FastifyRequest,
    principal: NonNullable<FastifyRequest["sessionRuntimePrincipal"]>,
    authenticationEvidence: readonly AuthTokenAuthenticationEvidenceV1[] | undefined,
): void {
    request.userId = principal.accountId;
    request.authTokenKind = "ephemeral_session_runner";
    // The restricted principal remains Session/Machine-bound by its verified typed projection.
    // For shared authorization owners it is nevertheless an autonomous runtime operation,
    // never an operation by the latest human message author or approving caller.
    request.authAuthority = "account_automation";
    request.authTokenLegacy = false;
    request.authTokenAuthenticationEvidence = authenticationEvidence;
    request.sessionRuntimePrincipal = principal;
}
function sendAuthenticationFailure(reply: FastifyReply, error: string) {
    // Authentication owns this response. A route's 401 schema can describe its own publisher refusal.
    return reply.code(401).serializer(JSON.stringify).send({ error });
}

function sendAuthenticationForbidden(reply: FastifyReply, refusal: Readonly<Record<string, unknown>>) {
    // Authentication owns this refusal too. A route's 403 schema describes only its own operation's refusals.
    return reply.code(403).serializer(JSON.stringify).send(refusal);
}

function sendInvalidConnectionCredentialFailure(request: FastifyRequest, reply: FastifyReply,
    authorizationRefusal?: ExternalActionAuthorizationRefusalPhase, failure?: ActionExecuteFailure) {
    const configuredError = request.routeOptions?.config?.connectionAuthFailureError;
    const error = configuredError === "authentication_failed" || configuredError === "invalid_token"
        ? configuredError
        : "invalid_token";
    if (authorizationRefusal === undefined && failure === undefined) {
        const actionId = (request.params as { actionId?: string } | undefined)?.actionId;
        const route = request.routeOptions.url;
        const isCiDeploy = route === `${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}:actionId` && actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1;
        const isCiControllerLookup = request.method === "GET" && route === DEPLOYMENT_ENVIRONMENT_CONTROLLER_HTTP_PATH_TEMPLATE_V1;
        if (error === "invalid_token" && (isCiDeploy || isCiControllerLookup)) {
            return reply.code(401).serializer(JSON.stringify).send({ error, details: {
                message: "The deploy token is invalid, expired, or has been revoked. Check the token or create a new one.",
            } });
        }
        return sendAuthenticationFailure(reply, error);
    }
    return reply.code(401).serializer(JSON.stringify).send({ error, ...(authorizationRefusal ? { authorizationRefusal } : {}),
        ...(failure?.details === undefined ? {} : { details: failure.details }),
        ...(failure?.failureCause === undefined ? {} : { failureCause: failure.failureCause }) });
}

export type AdmittedInternalMcpDispatchContext = Readonly<{
    actionId: ActionId;
    sourceRequest: FastifyRequest;
    targetMethod: string;
    targetUrl: string;
    /** Decided where the Home admitted the Action: the caller's token names it, which is the person's own yes. */
    namedToken?: boolean;
}>;

const INTERNAL_MCP_DISPATCH_HEADER = `x-happier-internal-mcp-${randomBytes(8).toString("hex")}`;
const admittedInternalMcpDispatches = new Map<string, AdmittedInternalMcpDispatchContext>();

/**
 * Carries an already-admitted Action principal across a process-internal
 * Home-route `app.inject` dispatch without re-running `verifyRequestPrincipal`.
 * Uses a per-process random header name + single-use 256-bit nonce deleted immediately
 * on consumption (and in `finally`), so no external HTTP caller can ever forge or replay it.
 */
export async function runWithAdmittedInternalMcpDispatch<T>(
    context: AdmittedInternalMcpDispatchContext,
    fn: (internalHeaders: Readonly<Record<string, string>>) => Promise<T>,
): Promise<T> {
    const nonce = randomBytes(32).toString("base64url");
    admittedInternalMcpDispatches.set(nonce, context);
    try {
        return await fn({ [INTERNAL_MCP_DISPATCH_HEADER]: nonce });
    } finally {
        admittedInternalMcpDispatches.delete(nonce);
    }
}

export function enableAuthentication(app: Fastify) {
    const earlyRequestPrincipals = new WeakMap<FastifyRequest, RequestPrincipalVerification>();

    const readSignedBody = enableExternalActionHttpBody(app);

    // Sync callback fast-path avoids allocating an async Promise + microtask on every non-CORS request.
    app.addHook("onRequest", (request, reply, done) => {
        if (request.headers.origin === undefined) {
            done();
            return;
        }
        const bearer = readBearerCredential(request.headers.authorization);
        if (bearer === null || parseAccountApiTokenBearerV1(bearer) === null) {
            done();
            return;
        }
        void (async () => {
            const verification = await verifyRequestPrincipal({
                request,
                authorizationHeader: request.headers.authorization,
                allowLegacyHomeToken: request.routeOptions.config.allowAccountDirectoryToken !== true,
                readEnv: () => readRequestHomeLoginEligibilityEnv(request),
            });
            // Routes that authenticate in preHandler reuse the canonical verification;
            // only browser-origin admission runs before the body becomes available.
            earlyRequestPrincipals.set(request, verification);
            if (verification.status !== "verified" || !verification.principal.apiTokenPrincipal) return;
            stampApiTokenPrincipal(request, verification.principal.apiTokenPrincipal);
            if (await isApiTokenRequestOriginDenied(request)) {
                await sendAuthenticationForbidden(reply, { error: "credential_origin_denied" });
            }
        })().then(() => done(), (err) => done(err as Error));
    });

    // An Embed's visitor reads the owner's Session; what an answer says about a failure leaves reduced.
    app.addHook('preSerialization', (request, _reply, payload, done) => {
        done(null, request.apiTokenPrincipal ? projectHttpAnswerForRequester(request, payload) : payload);
    });

    app.decorate('authenticate', async function (request: any, reply: any) {
        const headers = request.headers;
        const authHeader = headers.authorization;
        const rawInternalDispatchNonce = authHeader === undefined
            ? readScalarHeader(headers[INTERNAL_MCP_DISPATCH_HEADER])
            : null;
        const internalMcpDispatch = rawInternalDispatchNonce !== null
            ? admittedInternalMcpDispatches.get(rawInternalDispatchNonce)
            : undefined;
        if (rawInternalDispatchNonce !== null) {
            admittedInternalMcpDispatches.delete(rawInternalDispatchNonce);
        }
        if (
            internalMcpDispatch
            && request.method.toUpperCase() === internalMcpDispatch.targetMethod.toUpperCase()
            && request.url === internalMcpDispatch.targetUrl
        ) {
            const source = internalMcpDispatch.sourceRequest;
            request.authTokenEpoch = source.authTokenEpoch;
            request.authSignInId = source.authSignInId;
            request.authMachineId = source.authMachineId;
            request.authLegacySignIn = source.authLegacySignIn;
            request.authTerminalPairingClaimConsumed = source.authTerminalPairingClaimConsumed;
            request.authTerminalCredential = source.authTerminalCredential;
            request.authRestrictedMachine = source.authRestrictedMachine;
            request.authOtherComputer = source.authOtherComputer;
            if (source.apiTokenPrincipal) {
                stampApiTokenPrincipal(request, source.apiTokenPrincipal);
            } else {
                request.userId = source.userId;
                request.authTokenKind = source.authTokenKind;
                request.authAuthority = source.authAuthority;
                request.authTokenLegacy = source.authTokenLegacy;
                request.authTokenAuthenticationEvidence = source.authTokenAuthenticationEvidence;
            }
            const routeOptionsWithInternalMcp = {
                ...request.routeOptions,
                config: {
                    ...request.routeOptions?.config,
                    allowOAuthMcpToken: true as const,
                },
            };
            const allowedAction = request.routeOptions.config.allowAdmittedRemoteMcpAction;
            // A token that names the Action is accepted at that Action's own route. A wider token needs the route's own word.
            const routeAcceptsAction = allowedAction === true || allowedAction === internalMcpDispatch.actionId
                || internalMcpDispatch.namedToken === true;
            if (isRestrictedAuthTokenDeniedForRoute({
                ...request,
                externalActionExecutionAuthorized: routeAcceptsAction,
                routeOptions: routeOptionsWithInternalMcp,
            })) {
                const error = request.routeOptions?.config?.allowAccountDirectoryToken === true
                    ? ACCOUNT_DIRECTORY_ERROR_CODES_V1.invalidRequest
                    : request.routeOptions?.config?.restrictedAuthFailureError
                        ?? PRESENT_USER_REQUIRED_ERROR;
                return sendAuthenticationForbidden(reply, { error });
            }
            if (routeAcceptsAction) {
                request.admittedInternalActionId = internalMcpDispatch.actionId;
            }
            captureAccountStoredContentCompatibilityForHttpRequest(request);
            return;
        }
        const rawExecutionAuthorization = headers[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER];
        const rawMachineSignature = headers[EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER];
        const rawEffectActionId = headers[EXTERNAL_ACTION_EFFECT_ACTION_HEADER];
        const rawEncodedTarget = headers[EXTERNAL_ACTION_RESOLVED_TARGET_HEADER];
        const rawEncodedDeploymentChild = headers[EXTERNAL_ACTION_DEPLOYMENT_CHILD_EXECUTION_HEADER];
        const rawEncodedReviewedChild = headers[EXTERNAL_ACTION_REVIEWED_CHILD_HEADER];
        let executionAuthorization: string | null = null;
        let machineSignature: string | null = null;
        let effectActionId: string | null = null;
        let encodedTarget: string | null = null;
        let encodedDeploymentChild: string | null = null;
        let encodedReviewedChild: string | null = null;
        let hasExternalActionHeader = false;
        if (
            rawExecutionAuthorization !== undefined
            || rawMachineSignature !== undefined
            || rawEffectActionId !== undefined
            || rawEncodedTarget !== undefined
            || rawEncodedDeploymentChild !== undefined
            || rawEncodedReviewedChild !== undefined
        ) {
            executionAuthorization = readScalarHeader(rawExecutionAuthorization);
            machineSignature = readScalarHeader(rawMachineSignature);
            effectActionId = readScalarHeader(rawEffectActionId);
            encodedTarget = readScalarHeader(rawEncodedTarget);
            encodedDeploymentChild = readScalarHeader(rawEncodedDeploymentChild);
            encodedReviewedChild = readScalarHeader(rawEncodedReviewedChild);
            hasExternalActionHeader = executionAuthorization !== null
                || machineSignature !== null
                || effectActionId !== null
                || encodedTarget !== null
                || encodedDeploymentChild !== null
                || encodedReviewedChild !== null;
        }
        // Never log bearer tokens or header contents.
        const logDiagnostics = readAuthDiagnosticsLogsEnabled();
        if (logDiagnostics) {
            log(
                { module: 'auth-decorator' },
                `Auth check - path: ${redactHttpRequestUrlForLog(request.url)}, has header: ${!!authHeader}`,
            );
        }
        if (hasExternalActionHeader) {
            const requesterVerification = authHeader !== undefined
                ? earlyRequestPrincipals.get(request) ?? await verifyRequestPrincipal({ request, authorizationHeader: authHeader,
                    allowLegacyHomeToken: request.routeOptions?.config?.allowAccountDirectoryToken !== true,
                    readEnv: () => readRequestHomeLoginEligibilityEnv(request) }) : null;
            const restrictedMachineSessionRoute = readRestrictedMachineSessionRoute(request);
            // A rejected execution carrier does not invalidate a verified
            // Account bearer. Clients retire Account credentials only on 401.
            let authorizationRefusal: ExternalActionAuthorizationRefusalPhase | undefined;
            let authorizationFailure: ActionExecuteFailure | undefined;
            const refuseExecution = (phase?: ExternalActionAuthorizationRefusalPhase, reason?: DeploymentChildHttpRefusalReason) => {
                if (phase) refuseExternalActionExecutionRequest(phase, { method: request.method, path: request.url,
                    onRefusal: refusal => { authorizationRefusal = refusal; } }, undefined, undefined, reason);
                if (authorizationFailure?.errorCode === 'requester_account_material_unavailable') {
                    return reply.code(409).serializer(JSON.stringify).send({ ...authorizationFailure, code: authorizationFailure.errorCode });
                }
                if (authorizationFailure?.errorCode === 'present_user_required'
                    || authorizationFailure?.errorCode === 'approval_stale'
                    || authorizationFailure?.errorCode === 'workflow_requester_confirmation_required') {
                    const { statusCode, payload } = projectExternalActionHttpError(authorizationFailure.errorCode);
                    return reply.code(statusCode).serializer(JSON.stringify).send(payload);
                }
                return requesterVerification?.status === 'verified' || authorizationFailure?.errorCode === 'credential_scope_denied'
                    ? sendAuthenticationForbidden(reply, { error: 'credential_scope_denied', ...(authorizationRefusal ? { authorizationRefusal } : {}),
                        ...(authorizationFailure?.details === undefined ? {} : { details: authorizationFailure.details }),
                        ...(authorizationFailure?.failureCause === undefined ? {} : { failureCause: authorizationFailure.failureCause }) })
                    : sendInvalidConnectionCredentialFailure(request, reply, authorizationRefusal, authorizationFailure);
            };
            const installedPrincipal = requesterVerification?.status === 'verified'
                && (requesterVerification.principal.kind === 'restricted_machine' || (restrictedMachineSessionRoute
                    && isMachineCliSignIn({ authTokenKind: requesterVerification.principal.kind,
                        authMachineId: requesterVerification.principal.signIn?.machineId }))) ? requesterVerification.principal : undefined;
            if (
                (authHeader !== undefined && !installedPrincipal)
                || !executionAuthorization
                || !machineSignature
                || !effectActionId
                || !encodedTarget
            ) {
                return refuseExecution('proof_shape');
            }
            const deploymentChildExecution = encodedDeploymentChild === null ? undefined
                : decodeDeploymentChildExecutionV1(encodedDeploymentChild, executionAuthorization);
            if (encodedDeploymentChild !== null && !deploymentChildExecution) return refuseExecution('deployment_child_http', 'packet_decode');
            const reviewedChild = encodedReviewedChild === null ? undefined : decodeReviewedActionChildHttpProofV1(encodedReviewedChild);
            if (encodedReviewedChild !== null && !reviewedChild) return refuseExecution('reviewed_child');
            const sessionBinding = request.routeOptions?.config?.restrictedCredentialBinding;
            const routeActionId = resolveApiTokenSessionActionForRoute(request);
            const workflowFiling = request.routeOptions?.url === SESSION_ORGANIZATION_BATCH_HTTP_PATH_V1
                && readSessionOrganizationWorkflowFilingV1(request.body) !== null;
            const routeSessionIds = sessionBinding?.scope === 'session'
                && !workflowFiling
                && isExternalActionSessionRoutePurposeAllowed(request, effectActionId)
                ? readRestrictedCredentialRouteSessionIds(request, sessionBinding) : [];
            if (routeSessionIds === null
                && (request.routeOptions?.url !== PROVIDER_BROKER_OPEN_HTTP_PATH_V1 || request.body?.v !== 3 && request.body?.v !== 4)) {
                return refuseExecution('verification_purpose');
            }
            const [routeSessionId, ...additionalSessionIds] = routeSessionIds ?? [];
            const signed = readRestrictedMachineSessionSignedRequest(request, restrictedMachineSessionRoute, readSignedBody(request));
            const proof = {
                restrictedMachineSessionRoute,
                onRefusal: (phase: ExternalActionAuthorizationRefusalPhase, failure?: ActionExecuteFailure) => {
                    // The innermost owner refuses first; an enclosing carrier refusal must not mask its cause.
                    authorizationRefusal ??= phase;
                    if (failure) authorizationFailure = failure;
                },
                authorizationToken: executionAuthorization,
                machineSignature,
                effectActionId,
                encodedTarget,
                ...signed,
                deploymentPreviewArtifactAdmission: readScalarHeader(request.headers[DEPLOYMENT_PREVIEW_ARTIFACT_READ_HEADER_V1]) ?? undefined,
                ...(readScalarHeader(request.headers[APPROVED_ASK_REPLAY_VERIFY_HEADER_V1]) === '1' ? { approvedAskReplay: true as const } : {}),
                workflowRunId: readScalarHeader(request.headers[EXTERNAL_ACTION_WORKFLOW_RUN_HEADER_V1]) ?? undefined,
                ...(deploymentChildExecution ? { deploymentChildExecution } : {}),
                ...(reviewedChild ? { reviewedChild } : {}),
                ...(restrictedMachineSessionRoute === 'runtime-call' || readScalarHeader(request.headers['idempotency-key']) === null ? {}
                    : { idempotencyKey: readScalarHeader(request.headers['idempotency-key'])! }),
                ...(typeof routeSessionId === 'string' && routeSessionId.length > 0
                    ? { sessionRouteTarget: { kind: 'session' as const, sessionId: routeSessionId,
                        ...(routeActionId ? { actionId: routeActionId } : {}),
                        ...(additionalSessionIds.length > 0 ? { additionalSessionIds } : {}) } } : {}),
                routeInput: {
                    ...(request.params && typeof request.params === 'object' && !Array.isArray(request.params) ? request.params : {}),
                    ...(request.query && typeof request.query === 'object' && !Array.isArray(request.query) ? request.query : {}),
                    ...(request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {}),
                },
            };
            const externalActionRouteId = typeof request.params?.actionId === "string"
                ? request.params.actionId
                : null;
            const authorizationCurrentnessActionId = externalActionRouteId !== null
                && request.routeOptions?.url
                    === EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_VERIFY_HTTP_PATH_TEMPLATE_V1
                ? externalActionRouteId
                : null;
            const verified = authorizationCurrentnessActionId !== null
                ? await verifyExternalActionExecutionAuthorizationCurrentness({
                    ...proof,
                    outerActionId: authorizationCurrentnessActionId,
                    resolveCurrentSessionMachine: app.resolveCurrentSessionMachine,
                })
                : await verifyExternalActionDomainExecutionRequest({ ...proof, resolveCurrentSessionMachine: app.resolveCurrentSessionMachine });
            if (!verified) return refuseExecution();
            const restrictedAdmission = await admitRestrictedMachineActionRoute(
                installedPrincipal, verified, request, restrictedMachineSessionRoute,
            );
            if (restrictedAdmission === false) return sendAuthenticationForbidden(reply, { error: "credential_scope_denied" });
            if (restrictedAdmission !== true) request.restrictedMachineSessionAdmission = restrictedAdmission;
            // A sessionless broker open carries its exact verifier-owned admission.
            if (routeSessionIds === null && !verified.actionBrokerAdmission && !verified.quotaBrokerAdmission) {
                return refuseExecution('verification_purpose');
            }
            if (verified.currentnessResponse?.nativePurpose && !verified.machineNpmProfileAdmission) {
                return refuseExecution();
            }
            if (verified.machineNpmProfileAdmission?.kind === 'denied') {
                return sendAuthenticationForbidden(reply, { ok: false, nativePurpose: 'machine_npm_profile_acquisition',
                    code: verified.machineNpmProfileAdmission.code, requiredRole: 'manage' });
            }
            // A Restricted computer's call was admitted as exactly this route above; its signed start names no route Action.
            if (restrictedAdmission === true && !isExternalActionSessionRoutePurposeAllowed(request, verified.effectActionId, verified.binding.approvalDecisionAdmission)) {
                return sendAuthenticationForbidden(reply, { error: 'credential_scope_denied' });
            }
            if ('authentication' in verified.principal) {
                request.userId = verified.principal.accountId;
                request.authTokenKind = verified.principal.authentication.kind;
                request.authTokenEpoch = verified.principal.authentication.tokenEpoch;
                request.authTokenLegacy = false;
                request.authTokenAuthenticationEvidence = verified.principal.authentication.evidence;
            } else {
                stampApiTokenPrincipal(request, verified.principal);
            }
            request.authRestrictedMachine = installedPrincipal?.restrictedMachine;
            request.authAuthority = narrowCredentialAuthority(verified.effectiveAuthority,
                installedPrincipal ? "account_automation" : request.headers[AUTHORITY_CEILING_HEADER_V1]);
            if (await isApiTokenRequestOriginDenied(request)) {
                return sendAuthenticationForbidden(reply, { error: "credential_origin_denied" });
            }
            request.externalActionExecutionAuthorized = true;
            // A step on another person's computer reaches no more than the sign-in that computer holds for the Run.
            if (proof.workflowRunId !== undefined && verified.binding.accountId !== verified.binding.custodianAccountId) {
                request.authOtherComputer = { v: 1, machineId: verified.binding.machineId };
            }
            request.externalActionCurrentnessResponse = verified.currentnessResponse;
            if (verified.sessionCollectorSource) {
                request.externalActionSessionCollectorAdmission = { source: verified.sessionCollectorSource, principal: verified.principal };
            }
            request.externalActionOwnedPrivateCredentialPromotionAdmitted = verified.ownedPrivateCredentialPromotionAdmitted;
            if (proof.sessionRouteTarget || verified.sessionSnapshotBatchAdmitted) request.externalActionSessionAccessAdmitted = true;
            request.externalActionExecutionAuthorizationBinding = verified.binding;
            request.externalActionManagedGuestActivity = verified.managedGuestActivity;
            request.externalActionBoundMachineSignInId = verified.boundMachineSignInId;
            request.externalActionDeploymentChildMachineRead = verified.deploymentChildMachineRead;
            request.externalActionDeploymentChildSigner = verified.deploymentChildSigner;
            request.externalActionDeploymentChildAdmission = verified.deploymentChildAdmission;
            request.externalActionDeploymentTargetRetentionAdmission = verified.deploymentTargetRetentionAdmission;
            request.externalActionDeploymentChildArtifactRead = verified.deploymentChildArtifactRead;
            request.externalActionApprovalArtifactAuthorized = verified.approvalArtifactAuthorized;
            request.externalActionAcceptedDeploymentRead = verified.acceptedDeploymentReceipt?.read;
            request.externalActionPlatformMaterialAdmission = verified.acceptedDeploymentReceipt?.platformMaterial;
            request.externalActionActionMaterialAdmission = verified.actionMaterialAdmission;
            request.externalActionActionBrokerAdmission = verified.actionBrokerAdmission;
            request.externalActionQuotaBrokerAdmission = verified.quotaBrokerAdmission;
            request.externalActionRegistryAppUpdateRead = verified.registryAppUpdateRead;
            request.externalActionDeploymentSourceRead = verified.deploymentPreparationSourceRead;
            const reviewedEnvironmentId = verified.createPreparationAdmission?.child?.environmentId
                ?? (verified.deploymentDomainPurpose && 'input' in verified.deploymentDomainPurpose
                    ? verified.deploymentDomainPurpose.input.environmentId : undefined);
            request.externalActionReviewedChildAdmission = verified.reviewedChildAdmission
                ? { ...verified.reviewedChildAdmission, ...(reviewedEnvironmentId ? { environmentId: reviewedEnvironmentId } : {}) } : undefined;
            request.externalActionRolloutRecoveryScope = verified.rolloutRecoveryScope;
            // Ordinary authenticated callers have no PAT input ceiling.
            // Carry that explicit fact through the same signed-effect
            // projection rather than inventing a token grant.
            request.externalActionInputConstraints = 'grant' in verified.binding ? {
                models: verified.binding.grant.models,
                permissionModes: verified.binding.grant.permissionModes,
            } : { models: null, permissionModes: null };
            request.externalActionEffectActionId = verified.effectActionId;
            request.externalActionRootActionId = verified.binding.actionId;
            request.externalActionExecutionTarget = verified.target;
            // A reviewed managed child retains its own operation identity inside the signed parent.
            request.externalActionExecutionRequestId = verified.managedExecWakeRequestId
                ?? (verified.deploymentTargetRetentionAdmission?.kind === 'reviewed-child'
                    ? verified.deploymentTargetRetentionAdmission.requestId : verified.binding.requestId);
            request.externalActionExecutionRequestEnvelopeDigest = verified.binding.requestEnvelopeDigest;
            request.externalActionExecutionMachineId = verified.binding.machineId;
            request.externalActionExecutionCustodianAccountId = verified.binding.custodianAccountId;
            if (isRestrictedAuthTokenDeniedForRoute(request)) {
                return sendAuthenticationForbidden(reply, { error: PRESENT_USER_REQUIRED_ERROR });
            }
            captureAccountStoredContentCompatibilityForHttpRequest(request);
            return;
        }
        const bearerToken = readBearerCredential(authHeader);
        if (bearerToken === null) {
            log({ module: 'auth-decorator' }, `Auth failed - missing or invalid header`);
            if (request.routeOptions?.config?.connectionAuthFailureError === "invalid_token") {
                return sendInvalidConnectionCredentialFailure(request, reply);
            }
            return sendAuthenticationFailure(reply, 'Missing authorization header');
        }

        // A pre-marker credential is an ordinary-Home compatibility input,
        // never a Directory or Team credential. Directory routes use only the
        // strict current verifier. Route families that opt out of legacy Home
        // authority still verify it, then refuse it below with 403: the
        // credential remains valid at this Home, and a 401 would make the
        // client discard it.
        const earlyVerification = headers.origin !== undefined ? earlyRequestPrincipals.get(request) : undefined;
        let verification: RequestPrincipalVerification;
        if (earlyVerification !== undefined) {
            verification = earlyVerification;
        } else {
            const verifyInput = {
                request,
                authorizationHeader: authHeader,
                bearerToken,
                allowLegacyHomeToken: request.routeOptions?.config?.allowAccountDirectoryToken !== true,
                readEnv: () => readRequestHomeLoginEligibilityEnv(request),
            };
            verification = isWebLatencyTraceEnabled()
                ? await timeWebLatencyPhase('auth.verify_principal', () => verifyRequestPrincipal(verifyInput))
                : await verifyRequestPrincipal(verifyInput);
        }
        if (
            verification.status === "absent"
            || verification.status === "invalid"
            || verification.status === "rejected_restricted"
        ) {
            log({ module: 'auth-decorator' }, `Auth failed - invalid token`);
            return sendInvalidConnectionCredentialFailure(request, reply);
        }
        if (verification.status === "ineligible") {
            const eligibility = verification.eligibility;
            if (eligibility.statusCode === 401) {
                return sendInvalidConnectionCredentialFailure(request, reply);
            }
            const fallback = eligibility.statusCode === 503 ? "upstream_error" : "not-eligible";
            if (eligibility.statusCode === 403 && eligibility.error === "provider-required") {
                return sendAuthenticationForbidden(reply, { error: "provider-required", provider: eligibility.provider });
            }
            if (eligibility.statusCode === 403 && eligibility.error === "account-disabled") {
                return sendInvalidConnectionCredentialFailure(request, reply);
            }
            // This answer is the sign-in's, not the route's, so no route response schema applies.
            return reply.code(eligibility.statusCode).serializer(JSON.stringify).send({ error: eligibility.error ?? fallback });
        }

        const principal = verification.principal;
        const tokenKind = principal.kind;
        request.authTokenEpoch = principal.tokenEpoch;
        request.authSignInId = principal.signIn?.id;
        request.authMachineId = principal.terminalCredential?.machineId ?? principal.predecessorMachine?.machineId
            ?? principal.signIn?.machineId;
        if (!principal.terminalCredential && principal.signIn?.machineId && principal.signIn.machineDriveReach) {
            recordRequestMachineDriveReach(request, {
                machineId: principal.signIn.machineId,
                rule: principal.signIn.machineDriveReach.rule,
                restricted: principal.signIn.machineDriveReach.restricted,
            });
        }
        request.authLegacySignIn = principal.legacySignIn;
        request.authTerminalPairingClaimConsumed = principal.terminalPairingClaimConsumed;
        request.authTerminalCredential = principal.terminalCredential;
        request.authRestrictedMachine = principal.restrictedMachine;
        request.authOtherComputer = principal.otherComputer;
        if (logDiagnostics) {
            log({ module: 'auth-decorator' }, `Auth success - user: ${principal.accountId}`);
        }
        const apiTokenPrincipal = principal.apiTokenPrincipal;
        if (tokenKind === "api_token" && !apiTokenPrincipal) {
            return sendInvalidConnectionCredentialFailure(request, reply);
        }
        if (apiTokenPrincipal) {
            stampApiTokenPrincipal(request, apiTokenPrincipal);
            if (await isApiTokenRequestOriginDenied(request)) {
                return sendAuthenticationForbidden(reply, { error: "credential_origin_denied" });
            }
        } else if (principal.sessionRuntimePrincipal) {
            stampSessionRuntimePrincipal(
                request,
                principal.sessionRuntimePrincipal,
                principal.authenticationEvidence,
            );
        } else {
            request.userId = principal.accountId;
            request.authTokenKind = tokenKind;
            request.authAuthority = principal.authority;
            request.authTokenLegacy = principal.legacy;
            request.authTokenAuthenticationEvidence = principal.authenticationEvidence;
        }
        const authorityCeiling = headers[AUTHORITY_CEILING_HEADER_V1];
        if (authorityCeiling !== undefined) {
            request.authAuthority = narrowCredentialAuthority(request.authAuthority, authorityCeiling);
        }
        if (tokenKind === "restricted_machine") {
            request.restrictedMachineRunAdmission = await resolveRestrictedMachineRunAdmission(request);
        }
        if (isRestrictedAuthTokenDeniedForRoute(request)) {
            const error = request.routeOptions?.config?.allowAccountDirectoryToken === true
                ? ACCOUNT_DIRECTORY_ERROR_CODES_V1.invalidRequest
                : request.routeOptions?.config?.restrictedAuthFailureError
                    ?? PRESENT_USER_REQUIRED_ERROR;
            // Like the scope refusal above, this answer is the credential's, not the route's, so no route response schema applies.
            return sendAuthenticationForbidden(reply, error === "team_forbidden" && isLegacyHomeCredentialDeniedForRoute(request)
                ? { error, details: TEAM_LEGACY_CREDENTIAL_REFUSAL_DETAILS_V1 }
                : { error });
        }
        if (apiTokenPrincipal) {
            const sessionAction = resolveApiTokenSessionActionForRoute(request);
            const binding = request.routeOptions.config.restrictedCredentialBinding;
            if (sessionAction && binding?.scope === "session") {
                const sessionIds = readRestrictedCredentialRouteSessionIds(request, binding);
                if (sessionIds === null) {
                    return sendAuthenticationForbidden(reply, { error: "credential_scope_denied" });
                }
                for (const sessionId of sessionIds) {
                    const grantInput = { principal: apiTokenPrincipal, sessionId, actionId: sessionAction };
                    if (isApiTokenSessionRouteGranted(grantInput)) continue;
                    // Only a Machine grant can make placement relevant after the
                    // exact Session operand has failed the grant check on its own.
                    if (!apiTokenPrincipal.grant.targets?.machines.length
                        || !isApiTokenSessionRouteGranted({
                            // A stopped Session still belongs to its Machine: a read needs no Runner, and a message waits for the next one.
                            ...grantInput, targetMachineId: await (sessionAction === 'session.message.send'
                                || getActionSpec(sessionAction).sideEffectClass === 'read'
                                ? resolveCommittedExternalActionInputMachine : app.resolveCurrentSessionMachine)?.({
                                accountId: apiTokenPrincipal.accountId, sessionId,
                            }),
                        })) {
                        return sendAuthenticationForbidden(reply, { error: "credential_scope_denied" });
                    }
                }
            }
        }
        captureAccountStoredContentCompatibilityForHttpRequest(request);
    });
}
