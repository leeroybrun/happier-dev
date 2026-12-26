import type {
    FastifyBaseLogger,
    FastifyInstance,
    RawReplyDefaultExpression,
    RawRequestDefaultExpression,
    RawServerDefault,
} from "fastify";
import type { ForwardManagedPluginWebhookOperation } from "./socket/managedPluginWebhookDispatcher";
import { ZodTypeProvider } from "fastify-type-provider-zod";
import type { PeerTcpTunnelRelayTransportFactory } from "@/app/machines/peer/mediation/tunnel/peerRelayStreamTransport";
import type { PeerMediationObservabilityEmitter } from "@/app/api/socket/peer/mediation/observability/events";
import type { PeerMediationViewerSocketOwnershipVerifier } from "@/app/api/socket/viewerSocketOwnership";
import type { ExternalActionDaemonDispatcher } from "@/app/api/socket/externalActionDispatcher";
import type { ExternalProviderBrokerDispatch } from "@/app/api/routes/providers/registerExternalProviderApiRoutes";
import type { TeamCredentialResourceTestBrokerDispatch } from "@/app/api/routes/providers/externalProviderBrokerDispatcher";
import type { VerifiedApiTokenPrincipal, VerifiedAuthToken } from "@/app/auth/auth";
import type { RestrictedMachineRunAdmission, RestrictedMachineSessionAdmission } from "./utils/apiTokenRouteAdmission";
import type { AccountStoredContentCompatibilityEvaluation } from "@/app/clientCompatibility/accountStoredContentCompatibility";
import type { MachineDaemonPresenceSocketServer } from "@/app/machines/machineDaemonPresence";
import type { AutomationReplyHandoffDispatchResultV1 } from '@happier-dev/protocol/automations/event';
import type { SessionServerStartDispatchResultV1 } from '@happier-dev/protocol/sessions/creation/sessionServerStartV1';
import type { AuthTokenAuthenticationEvidenceV1 } from '@happier-dev/protocol/auth/authToken';
import type { VerifiedEphemeralSessionRunnerPrincipal } from "@happier-dev/protocol/ephemeralRunner/principal";
import type { ExternalActionTargetV1, ExternalActionExecutionAuthorizationBindingV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { CallerInputConstraintsV1 } from "@happier-dev/protocol/auth/apiTokenGrant";
import type { CurrentSessionPublisherAuthority } from '@/app/presence/sessionPublisherPresence';
import type { createHomeCloudPublisherHost } from '@/app/session/cloud/createHomeCloudPublisherHost';
import type { startAdmittedHomeCloudSession } from '@/app/session/cloud/commitAdmittedHomeCloudStart';
import type { RunFollowOccurrenceUnavailableCode } from '@/app/session/follow/sessionFollowEdgeService';
import type { ExecutionRunFollowRpcUnavailableCode } from '@/app/session/follow/executionRunFollowSource';
import type { SessionFollowRunRouteReleaseReasonV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowTransportV1';
import type { DeploymentChildMachineRead } from '@/app/deployments/deploymentChildAuthorization';
import type { VerifiedExternalActionExecutionRequest } from '@/app/auth/externalActionExecutionAuthorization';

/**
 * Exact request field that names the Session an HTTP route acts on. A route
 * declares the one it reads; admission never searches the request for a
 * Session, so a route that names none is simply not Runner-reachable.
 */
export type RestrictedCredentialRouteSessionField =
    | "params.sessionId"
    | "params.destinationSessionId"
    | "params.sourceSessionId"
    | "body.sessionId"
    | "body.underSessionId"
    | "body.managerSessionId"
    | "body.expectedManagerSessionId"
    | "body.subject.id"
    | "body.consumer.sessionId"
    | "query.sessionId"
    | "query.sessionAccessSessionId";

/** The change feed accepts either existing selector, never both or neither for a PAT. */
export type RestrictedCredentialRouteSessionSelector = RestrictedCredentialRouteSessionField
    | readonly ["query.sessionId", "query.sessionAccessSessionId"];

/** A body field that names a non-empty list of Sessions; every listed Session is an operand. */
export type RestrictedCredentialRouteSessionListField = "body.sessionIds";

/** Exact request field that names the Machine an HTTP route acts on. */
export type RestrictedCredentialRouteMachineField =
    | "body.machineId"
    | "body.initiatorMachineId";

/**
 * How a route binds a restricted Runner credential to the Session and Machine
 * that credential was issued for.
 *
 * Under the 2026-09-05 ruling the Runner is an ordinary daemon runtime under a
 * Session+Machine-scoped principal: there is no server-local list of Runner
 * "operations". A route states where its request names the Session (and, when
 * it acts on a Machine, where it names that), and HTTP admission binds those
 * exact values to the principal. Which Session capability the operation then
 * requires stays with the domain owner that already resolves Session access;
 * this boundary never duplicates that decision.
 */
export type RestrictedCredentialRouteBinding =
    /** Account-scoped: the route reads nothing Session-specific. */
    | Readonly<{ scope: "account"; allowSessionRuntime?: false }>
    /** List-only runtime read; signed Account query transport keeps its existing admission. */
    | Readonly<{ scope: 'session_managed_subtree'; session: 'body.underSessionId' }>
    | Readonly<{
        scope: "session";
        session: RestrictedCredentialRouteSessionSelector | RestrictedCredentialRouteSessionListField;
        /** Other Session operands whose captured resource ceiling must also be proved. */
        additionalSessions?: readonly (RestrictedCredentialRouteSessionSelector
            | Readonly<{ field: RestrictedCredentialRouteSessionSelector; nullable: true }>)[];
        /** A signed operand declaration does not opt a previously closed route into Runner transport. */
        allowSessionRuntime?: false;
        machine?: RestrictedCredentialRouteMachineField;
        /** The Machine field is optional in this route's body; absent means Session-only. */
        machineOptional?: true;
    }>;

export type Fastify = FastifyInstance<
    RawServerDefault,
    RawRequestDefaultExpression<RawServerDefault>,
    RawReplyDefaultExpression<RawServerDefault>,
    FastifyBaseLogger,
    ZodTypeProvider
>;

declare module 'fastify' {
    interface FastifyContextConfig {
        /** Raw API-token bearer requests are denied unless an HTTP route explicitly opts in. */
        allowApiToken?: true;
        /** A Restricted Machine may present its exact installation identity for registration. */
        allowRestrictedMachineRegistration?: true;
        /** Explicit scope-aware surface; an ordinary PAT opt-in does not admit restricted grants. */
        allowScopedApiToken?: true;
        /** OAuth-minted MCP tokens are admitted only on MCP resource routes that opt in. */
        allowOAuthMcpToken?: true;
        /** Only reached through the admitted, single-use Home Action dispatch. Routes shared by multiple Actions can name the exact admitted Action. */
        allowAdmittedRemoteMcpAction?: true | ActionId;
        /** Session operation checked through the shared grant and effective-access admission owner. */
        apiTokenSessionAction?: ActionId;
        /** Exact semantic mode on the existing pending-delete route; unknown/combined values fail closed. */
        apiTokenSessionActionWhen?: Readonly<{ field: 'withdraw'; equals: 'true'; actionId: ActionId }>;
        /** The batch route's Session operation, selected by `body.op.kind`; an unmapped kind names no operation and fails closed. */
        apiTokenSessionActionByBodyOp?: Readonly<Record<string, ActionId>>;
        /** Account Directory tokens are denied unless a Directory route opts in. */
        allowAccountDirectoryToken?: true;
        /** Cloud Publisher credentials are admitted by Community Index publication routes only. */
        allowCommunityIndexPublisherToken?: true;
        /** Released pre-provenance Home credentials are denied (403, never 401) when a route family opts out. */
        allowLegacyHomeToken?: false;
        /** Runner credentials are denied unless the route binds them to their exact Session/Machine. */
        restrictedCredentialBinding?: RestrictedCredentialRouteBinding;
        /** Keeps connection authentication rejection distinct from an authenticated subject failure. */
        connectionAuthFailureError?: "authentication_failed" | "invalid_token";
        /** Route-family error whose declared response schema represents a denied restricted credential. */
        restrictedAuthFailureError?: "team_forbidden";
        /** Public bearer-only routes can opt out of the global CORS hook. */
        cors?: false;
    }
    interface FastifyInstance {
        /** Sole live Session publisher locality resolver; offline locality remains unavailable. */
        resolveCurrentSessionMachine?: (input: Readonly<{ accountId: string; sessionId: string }>) => Promise<string | null>;
        resolveCurrentSessionMachines?: (input: Readonly<{ accountId: string; sessionIds: readonly string[] }>) => Promise<ReadonlyMap<string, string>>;
        /** Same publisher owner, exposing its request-local initial-mint fact. */
        resolveCurrentSessionPublisher?: (input: Readonly<{ accountId: string; sessionId: string }>) => Promise<CurrentSessionPublisherAuthority | null>;
        /** Set by the local service routes: a committed Session access change ends its previews for whoever lost it. */
        retireSessionPreviewAccess?: (sessionId: string) => void;
        disconnectApiTokenSockets?: (tokenIds: readonly string[]) => void;
    }
    interface FastifyRequest {
        userId: string;
        /** Route-produced ids/codes for the existing content-free completion record. */
        followSourceRoute?: Readonly<{
            sourceKind?: 'execution_run' | 'workflow_run' | 'discussion';
            sourceSessionId?: string;
            sourceRunId?: string;
            sourceMachineId?: string;
            sourceTargetMachineId?: string;
            releaseReason?: SessionFollowRunRouteReleaseReasonV1;
            sourceRpcCode?: ExecutionRunFollowRpcUnavailableCode;
            sourceDiscussionId?: string;
            resultCode: 'ok' | 'invalid_request' | 'forbidden' | 'source_unavailable' | 'unknown';
            sourceReadCode?: 'ready' | 'target_unavailable' | 'rpc_unavailable' | 'rpc_invalid' | RunFollowOccurrenceUnavailableCode;
        }>;
        /** Verified credential provenance; missing is never present-user authority. */
        authTokenKind?: VerifiedAuthToken["authTokenKind"];
        /** Server-stamped authority for Action ingress; never caller-provided input. */
        authAuthority?: "present_user" | "account_automation";
        /** Explicit compatibility provenance; missing never means current. */
        authTokenLegacy?: boolean;
        /** Epoch of the exact verified signed bearer; never inferred from current Account state. */
        authTokenEpoch?: number;
        authSignInId?: string;
        /** Current Machine binding of the verified sign-in. Null proves an unbound sign-in. */
        authMachineId?: string | null;
        /** Verified unscoped sign-in lifecycle, distinct from bearer format provenance. */
        authLegacySignIn?: true;
        /** A verified one-shot hardened terminal claim tied to the current sign-in. */
        authTerminalPairingClaimConsumed?: true;
        /** Verified terminal pairing and deployment enrollment facts. */
        authTerminalCredential?: VerifiedAuthToken["terminalCredential"];
        /** Current installation scope from a server-signed Restricted Machine credential. */
        authRestrictedMachine?: VerifiedAuthToken["restrictedMachine"];
        /** This sign-in was made by the Home for another person's computer. */
        authOtherComputer?: VerifiedAuthToken["otherComputer"];
        restrictedMachineRunAdmission?: RestrictedMachineRunAdmission;
        /** Installed Session purpose admitted at HTTP ingress with the exact signed spawn. */
        restrictedMachineSessionAdmission?: RestrictedMachineSessionAdmission;
        /** Server-produced method/provider facts carried by the verified credential. */
        authTokenAuthenticationEvidence?: readonly AuthTokenAuthenticationEvidenceV1[];
        /** Request-local verified provenance for an admitted PAT; never a raw bearer. */
        apiTokenPrincipal?: VerifiedApiTokenPrincipal;
        /** Exact server-revalidated Runner scope; Account ownership is not authorization. */
        sessionRuntimePrincipal?: VerifiedEphemeralSessionRunnerPrincipal;
        /** Action identity from a route-authorized, single-use internal dispatch. */
        admittedInternalActionId?: ActionId;
        /** Exact Machine-bound external Action proof admitted this request. */
        externalActionExecutionAuthorized?: true;
        externalActionSessionCollectorAdmission?: Readonly<{
            source: NonNullable<VerifiedExternalActionExecutionRequest['sessionCollectorSource']>;
            principal: VerifiedExternalActionExecutionRequest['principal'];
        }>;
        externalActionCurrentnessResponse?: VerifiedExternalActionExecutionRequest['currentnessResponse'];
        externalActionOwnedPrivateCredentialPromotionAdmitted?: VerifiedExternalActionExecutionRequest['ownedPrivateCredentialPromotionAdmitted'];
        /** All declared Session operands passed captured-resource admission at the signed owner. */
        externalActionSessionAccessAdmitted?: true;
        /** Exact immutable binding admitted by the installed execution proof. */
        externalActionExecutionAuthorizationBinding?: ExternalActionExecutionAuthorizationBindingV1;
        /** Exact native child packet already verified by the template HTTP purpose owner. */
        /** Exact native Apply consent consumed by the authorization issuer. */
        /** Immutable caller input ceiling from verified invocation admission, not a later PAT grant. */
        externalActionInputConstraints?: CallerInputConstraintsV1;
        /** Effect id from the verified Machine signature; never read from caller input. */
        externalActionEffectActionId?: string;
        /** Root Action id from the verified execution binding; never read from caller input. */
        externalActionRootActionId?: string;
        /** Exact target from the verified Machine signature; never read from route input. */
        externalActionExecutionTarget?: ExternalActionTargetV1;
        /** Exact admitted request correlation, stamped only after Machine-signature verification. */
        externalActionExecutionRequestId?: string;
        /** Digest from the incumbent admitted Action envelope; private correlation only. */
        externalActionExecutionRequestEnvelopeDigest?: string;
        /** Current installation whose signature admitted the protected request body. */
        externalActionExecutionMachineId?: string;
        /** Custodian from the verified execution binding, independent of requester principal. */
        externalActionExecutionCustodianAccountId?: string;
        /** Home-derived retained guest scope; only verified controller signatures stamp it. */
        externalActionManagedGuestActivity?: Readonly<{ machineId: string; installationId: string; encryptionMode: 'plain' | 'e2ee' }>;
        externalActionBoundMachineSignInId?: string;
        /** Exact original-requester codec read; the authenticated principal is unchanged. */
        externalActionDeploymentChildMachineRead?: DeploymentChildMachineRead;
        /** Installed receiver identity for the closed finite phase, never the original principal. */
        externalActionDeploymentChildSigner?: VerifiedExternalActionExecutionRequest['deploymentChildSigner'];
        /** Request-local admitted job facts, consumed by the secret owner without another admission. */
        externalActionDeploymentChildAdmission?: VerifiedExternalActionExecutionRequest['deploymentChildAdmission'];
        externalActionDeploymentTargetRetentionAdmission?: VerifiedExternalActionExecutionRequest['deploymentTargetRetentionAdmission'];
        externalActionDeploymentChildArtifactRead?: VerifiedExternalActionExecutionRequest['deploymentChildArtifactRead'];
        externalActionApprovalArtifactAuthorized?: VerifiedExternalActionExecutionRequest['approvalArtifactAuthorized'];
        /** Exact HTTP read scope proven by this controller's accepted receipt. */
        externalActionAcceptedDeploymentRead?: NonNullable<VerifiedExternalActionExecutionRequest['acceptedDeploymentReceipt']>['read'];
        externalActionPlatformMaterialAdmission?: NonNullable<VerifiedExternalActionExecutionRequest['acceptedDeploymentReceipt']>['platformMaterial'];
        externalActionActionMaterialAdmission?: VerifiedExternalActionExecutionRequest['actionMaterialAdmission'];
        externalActionActionBrokerAdmission?: VerifiedExternalActionExecutionRequest['actionBrokerAdmission'];
        externalActionQuotaBrokerAdmission?: VerifiedExternalActionExecutionRequest['quotaBrokerAdmission'];
        externalActionRegistryAppUpdateRead?: VerifiedExternalActionExecutionRequest['registryAppUpdateRead'];
        /** Exact metadata and admitted preparation capability; conveys no ordinary Source edit authority. */
        externalActionDeploymentSourceRead?: VerifiedExternalActionExecutionRequest['deploymentPreparationSourceRead'];
        /** Exact generic reviewed child after signature and admitted-job scope validation. */
        externalActionReviewedChildAdmission?: NonNullable<VerifiedExternalActionExecutionRequest['reviewedChildAdmission']>
            & Readonly<{ environmentId?: string }>;
        /** Pure deterministic failed-rollout recovery scope derived from the signed root + reviewed child (DB state verified by the canonical owner). */
        externalActionRolloutRecoveryScope?: VerifiedExternalActionExecutionRequest['rolloutRecoveryScope'];
        startTime?: number;
        accountStoredContentCompatibility?: AccountStoredContentCompatibilityEvaluation;
    }
    interface FastifyInstance {
        authenticate: any;
        forwardRpcForUser: import('./socket/serverRpcForwarder').ForwardRpcForUser;
        forwardAutomationReplyHandoffToMachine: (
            params: unknown,
        ) => Promise<AutomationReplyHandoffDispatchResultV1>;
        forwardManagedPluginWebhookToMachine: ForwardManagedPluginWebhookOperation;
        forwardSessionServerStartToMachine: (
            params: unknown,
            options?: Readonly<{ signal?: AbortSignal }>,
        ) => Promise<SessionServerStartDispatchResultV1>;
        forwardExternalActionToMachine: ExternalActionDaemonDispatcher;
        stopHomeCloudPublisher: ReturnType<typeof createHomeCloudPublisherHost>['stopPublisher'];
        openHomeCloudPublisher: Parameters<typeof startAdmittedHomeCloudSession>[0]['openPublisher'];
        forwardExternalProviderBrokerRequest?: ExternalProviderBrokerDispatch;
        forwardTeamCredentialBrokerResourceTest?: TeamCredentialResourceTestBrokerDispatch;
        disconnectAccountSockets: (accountId: string) => void;
        machineDaemonPresence: MachineDaemonPresenceSocketServer;
        publishHostedAnalyticsChange?: (environmentId: string) => void;
        createPeerTcpTunnelRelayTransport?: PeerTcpTunnelRelayTransportFactory;
        peerMediationObservability?: PeerMediationObservabilityEmitter;
        verifyPeerMediationViewerSocketOwnership?: PeerMediationViewerSocketOwnershipVerifier;
    }
}
