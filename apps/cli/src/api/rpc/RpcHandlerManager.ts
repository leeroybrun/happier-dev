import { BACKUP_RECEIVER_SETUP_CHILDREN_V1, MACHINE_SETUP_APPLY_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { DATABASE_DESCRIBE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { MACHINE_REACHABILITY_CONFIGURE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/reachability/actionIdsV1';
import { readFiniteCommandFailureDetailsV1 } from '@happier-dev/protocol/actions/operations/finiteCommandFailureV1';
import { isPluginError, type PluginErrorContractData } from '@happier-dev/protocol/plugins/errors';
import { createSocketRpcAbortError, createSocketRpcContinuation, type SocketRpcContinuationHandler } from '@happier-dev/sync-client';
import { SocketRpcContinuationReturnV1Schema, SocketRpcRegistrationBatchReceiptV1Schema, supportsSocketRpcResponseContentV1 } from '@happier-dev/protocol/socketRpc';
import { openWorkspaceSyncTargetOperationContinuation } from './workspaceSyncOperationContinuation';
import { isExecutionRunStartRpcPurpose, projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { isReviewScmPreparationEffectV1, isWorkspaceSyncRelationshipWriteActionId } from '@happier-dev/protocol/actions/actionIds';
/**
 * Generic RPC handler manager for session and machine clients
 * Manages RPC method registration, encryption/decryption, and handler execution
 */

import { logger as defaultLogger } from '@/ui/logger';
import { bindToHostedSessionScope } from '@/agent/runtime/lifecycle/hostedSessionScope';
import type { MachineKeyRefusal } from '@/api/machine/installedMachineKey';
import { SessionGoalControlFailureV1Schema, type SessionGoalControlFailureV1 } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateRpc';
import { createHash, randomUUID } from 'node:crypto';
import { decodeBase64, encodeBase64, encrypt, decrypt } from '@/api/encryption';
import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED, socketRpcCodec, type SocketRpcContent } from '@happier-dev/sync-client';
import type {
    RpcHandler,
    RpcHandlerMap,
    RpcRequest,
    RpcHandlerConfig,
    RpcHandlerActiveExecution,
    RpcHandlerContext,
    RpcOperationDiagnostics,
    RpcAuthorizationResult,
    RpcLocalActionContext,
} from './types';
import { RPC_ADMISSION_PREDICATES, type RpcAdmissionPredicate } from './types';
import type { Socket } from 'socket.io-client';
import { readRetainedSessionActionCustodyIdV1 } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { SOCKET_RPC_EVENTS, SocketRpcCancellationPayloadSchema, SocketRpcRequestIdSchema, SessionTransferRoutingV1Schema, SessionTransferRpcMethodV1Schema, SessionActionRpcOriginV1Schema, isSessionActionRpcMethodV1, SOCKET_RPC_TRANSPORT_RESPONSE_ENVELOPE_VERSION_V1, SocketRpcMachineAdmissionContextV1Schema } from '@happier-dev/protocol/socketRpc';
import { readStructuredMessageActionRoutingV1 } from '@happier-dev/protocol/plugins/actions/daemonInvocationV1';
import type { SocketRpcTransportAcknowledgementV1 } from '@happier-dev/protocol/socketRpc';
import { AUTOMATION_REPLY_HANDOFF_DAEMON_RPC_METHOD_V1 } from '@happier-dev/protocol/automations/event';
import { EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1 } from '@happier-dev/protocol/actions/externalActionApi';
import { MANAGED_FINITE_WAKE_RPC_METHOD } from '@happier-dev/protocol/machines/managed/managedPolicyV1';
import { MANAGED_ACTIVITY_READ_RPC_METHOD, MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD,
    ManagedActivityReadRequestV1Schema, ManagedAdmissionDrainConfirmRequestV1Schema } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { SESSION_SERVER_START_DAEMON_RPC_METHOD_V1 } from '@happier-dev/protocol/sessions/creation/sessionServerStartV1';
import { MANAGED_PLUGIN_WEBHOOK_DAEMON_RPC_METHOD_V1, ManagedPluginWebhookOriginV1Schema } from '@happier-dev/protocol/plugins/webhooks/managedRepositoryWebhookRpcV1';
import { isSocketRpcActionApiServerOriginAuthorizationContext, isSocketRpcAutomationReplyHandoffServerOriginAuthorizationContext, isSocketRpcSessionServerStartServerOriginAuthorizationContext, isSocketRpcMachineAccessLossServerOriginAuthorizationContext, isSocketRpcSessionAuthorizationNamespace, parseSocketRpcAuthorizationContext, resolveSocketRpcSessionAuthorization } from '@happier-dev/protocol/socketRpc';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { MACHINE_RPC_TIMEOUT_ERROR_CODE, RPC_ERROR_CODES, RPC_ERROR_MESSAGES } from '@happier-dev/protocol/rpcErrors';
import { isRawSessionSpawnRpcMethodV1, RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { ACTION_OPERATION_RPC_METHODS_V1 } from '@happier-dev/protocol/actions/operations/v1';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { CallerInputConstraintsV1Schema } from '@happier-dev/protocol/auth/callerInputConstraintsV1';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeSchema } from '@happier-dev/protocol/actions/externalActionApi';
import { isExternalActionInvocationTransportFrameV2, openExternalActionRequestV2, usesRecipientSealedExternalActionTransportV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { OpenProjectInputV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { computeExternalActionSocketRpcRequestDigestV1, isExternalActionAuthorizationBoundToEnvelope } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { isHandoffFiniteExportServerOrigin, isSocketRpcLocalServicesPreviewAdmissionServerOriginAuthorizationContext } from '@happier-dev/protocol/socketRpc';
import { isSocketRpcMachineReadServerOriginAuthorizationContext, SOCKET_RPC_SERVER_ORIGIN_MACHINE_READ_METHODS } from '@happier-dev/protocol/socketRpc';
import { WorkspaceSyncSourceRoutingV1Schema, WorkspaceSyncSourceExecutionV1Schema, WorkspaceSyncTargetRoutingV1Schema, WorkspaceSyncSourceWriterTargetRoutingV1Schema,
    WorkspaceSyncSeedRoutingV1Schema, isWorkspaceSyncSourceWriterTargetMethodV1, isWorkspaceSyncTargetMethodV1 } from '@happier-dev/protocol/socketRpc';
import { SessionHandoffWorkspaceEndpointsSettledV1Schema, WorkspaceSyncPrepareBetweenRequestV1Schema, WorkspaceSyncTargetBootstrapPrepareV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { isDeepStrictEqual } from 'node:util';
import { resolveMachineRpcExternalActionEffectV1, resolveMachineRpcRoutePolicy } from '@happier-dev/protocol/machines/peer/mediation/rpc/routePolicyV1';
import { readReviewedMachineRpcChildFamilyV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/reviewedChildFamilyV1';
import { doesWorkspaceSyncSourceRootMatchRouting, doesWorkspaceSyncSourceWriterTargetRootMatchRouting,
    doesWorkspaceSyncTargetRoutingMatchWriterTarget, doesWorkspaceSyncProjectSourceRequestMatchRouting,
    doesWorkspaceSyncSeedRootMatchRouting, doesWorkspaceSyncFinitePrepareRequestMatchRouting,
    doesWorkspaceSyncTargetPrepareMatchAdmittedAction, isOwnAccountProjectSourceRequest, markTrustedMachineRpcStruct } from '@/api/machine/machineRpcAuthorization';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { retainVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import { resolveExternalActionRootInvocationAuthority, isReviewedMachineRpcChild, readReviewedExternalActionInput, requiresDeploymentChildSourceProof } from '@/api/externalActionExecutionAuthorization';
import { doesWorkspaceSyncCopyRetirementRootMatchV1, WorkspaceSyncCommittedCopyTargetV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncCommittedCopyV1';
import { openInstalledRequesterAccountContext, withInstallationXWing } from '@/daemon/externalActions/openInstalledControllerCodec';
import { isRestrictedDeploymentCarrierCodecV1, openRetainedCheckoutTeardownV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { deploymentOperationForRootActionV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readDeploymentReferenceServiceListEnvironmentIdV1 } from '@happier-dev/protocol/actions/specs/deploymentPreparationScope';
import { readDeploymentChildRpcV1, doesDeploymentChildInputMatchRootV1 } from '@happier-dev/protocol/deployments/deploymentChildRpcV1';
import { DeploymentReadAdmissionV1Schema, isSelectedDeploymentDatabaseReadV1, isSessionDeploymentTelemetryReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { projectDeploymentChildRoutingV1 } from '@happier-dev/protocol/deployments/deploymentChildRoutingV1';
import { readDeploymentArchiveRpcEffectV1 } from '@happier-dev/protocol/deployments/deploymentArchiveRpcV1';
import { invokeHostAdmittedSignedReviewedChildV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { projectNativeJsonValueForTransport, sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { isRoleActionIdV1 } from '@happier-dev/protocol/prompts/roles/roleActionIdsV1';
import { isWorkspaceSyncTargetInstalledContent, openWorkspaceSyncTargetContent } from './workspaceSyncTargetContent';
import { waitForObservation } from '@/api/client/accountEncryptionCurrentnessObservation';
import { timeWebLatencyPhase, withStorageReadTrace, withWebLatencyTrace } from '@/daemon/externalActions/webLatencyTrace';
import { AgentModelsProbeObservationSchema, type AgentModelsProbeObservation } from '@happier-dev/protocol/capabilities';
import { SpawnFailureV1Schema, type SpawnFailureV1 } from '@happier-dev/protocol/machines/processes/spawnFailureV1';
import { TeamControllerArmingKeyServerOriginV1Schema } from '@happier-dev/protocol/deployments/machineSecretGrantV1';
import { ManagedInstallationServerOriginV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { invokeReviewedServiceMoveChild } from './reviewedServiceMoveChild';
import { readCapabilityRefusalDetails } from '@/capabilities/errors';
import { ActionFailureCauseV1Schema, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';

/** Admitting ingress: the authenticated Home socket, or the same-OS-user local Session channel. */
export type RpcRequestSource = 'authenticated_home_socket' | 'local_session_channel';

type OwnedHandlerRegistrationContext = {
    ownerId: string;
    previousMethods: ReadonlySet<string>;
    nextMethods: Set<string>;
};

type PausedRequestAdmission = Readonly<{
    details?: unknown;
    revalidate?: (signal: AbortSignal) => Promise<void>;
    wait?: (signal: AbortSignal) => Promise<void>;
}>;

export type RpcHandlerRegistrationReadiness =
    | Readonly<{ status: 'ready' }>
    | Readonly<{
        status: 'timeout' | 'disconnected';
        missingMethods: readonly string[];
    }>;

type RegistrationReadinessWaiter = Readonly<{
    requiredMethods: readonly string[];
    requiredPrefixedMethods: ReadonlySet<string>;
    resolve: (result: RpcHandlerRegistrationReadiness) => void;
    timeout: ReturnType<typeof setTimeout>;
}>;

type ModelProbeDiagnostic = Readonly<{
    source?: AgentModelsProbeObservation['source'];
    refreshError?: boolean;
    availableModelsCount: number;
    spawnFailure?: Readonly<{ code: SpawnFailureV1['reason'] }>;
}>;

type RequestDiagnostic = {
    requestId: string;
    method: string;
    transportCorrelated: boolean;
    outcomeCode: string;
    callerClass: 'unadmitted' | 'unattributed' | 'machine_custodian' | 'machine_guest' | 'session' | 'server_origin' | 'local';
    admissionPredicate: string;
    admissionDenied?: boolean;
    acknowledgementOutcomeCode?: string;
    goalControlFailure?: SessionGoalControlFailureV1;
    modelProbe?: ModelProbeDiagnostic;
    capabilityFailure?: ReturnType<typeof readCapabilityRefusalDetails>;
    workspaceSyncProof?: WorkspaceSyncProofDiagnostic;
    failureCause?: Readonly<{ phase: string }>;
    effectAttempted?: boolean | null;
    failure?: Readonly<{
        failedPhase?: string;
        cancelled?: boolean;
        phaseDurationsMs: Readonly<Record<string, number>>;
        phaseTimingsMs?: RpcOperationDiagnostics['phaseTimingsMs'];
        causeCode?: string;
    }>;
};

// One family table owns both request decoding and response encoding. Dual-use
// reads retain ordinary encrypted client admission; the other families are Home-only.
const SERVER_ORIGIN_RPC_FAMILIES: readonly Readonly<{
    methods: readonly string[];
    isAuthorization: (value: unknown) => boolean;
    serverOnly: boolean;
    requiresMachineAdmission?: boolean;
    bindsMachineRead?: boolean;
    bindsManagedInstallation?: boolean;
}>[] = [
    { methods: [AUTOMATION_REPLY_HANDOFF_DAEMON_RPC_METHOD_V1], isAuthorization: isSocketRpcAutomationReplyHandoffServerOriginAuthorizationContext, serverOnly: true },
    { methods: [SESSION_SERVER_START_DAEMON_RPC_METHOD_V1], isAuthorization: isSocketRpcSessionServerStartServerOriginAuthorizationContext, serverOnly: true },
    { methods: [MANAGED_PLUGIN_WEBHOOK_DAEMON_RPC_METHOD_V1],
        isAuthorization: value => ManagedPluginWebhookOriginV1Schema.safeParse(value).success, serverOnly: true },
    { methods: [EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1, RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW, MANAGED_FINITE_WAKE_RPC_METHOD], isAuthorization: isSocketRpcActionApiServerOriginAuthorizationContext, serverOnly: true },
    { methods: [RPC_METHODS.DAEMON_MACHINE_ACCESS_LOSS], isAuthorization: isSocketRpcMachineAccessLossServerOriginAuthorizationContext, serverOnly: true },
    { methods: [RPC_METHODS.DAEMON_LOCAL_SERVICES_PREVIEW_ADMISSION], isAuthorization: isSocketRpcLocalServicesPreviewAdmissionServerOriginAuthorizationContext, serverOnly: true, requiresMachineAdmission: true },
    { methods: [RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_PREPARE], isAuthorization: isHandoffFiniteExportServerOrigin, serverOnly: false, requiresMachineAdmission: true },
    { methods: SOCKET_RPC_SERVER_ORIGIN_MACHINE_READ_METHODS, isAuthorization: isSocketRpcMachineReadServerOriginAuthorizationContext, serverOnly: false, bindsMachineRead: true },
    { methods: [RPC_METHODS.CAPABILITIES_INVOKE], isAuthorization: value => ManagedInstallationServerOriginV1Schema.safeParse(value).success
        || TeamControllerArmingKeyServerOriginV1Schema.safeParse(value).success,
        serverOnly: false, bindsManagedInstallation: true },
];

function readOutcomeCode(value: unknown, thrown = false, method?: string): string {
    if (!value || typeof value !== 'object') return thrown ? 'unclassified_error' : 'ok';
    const result = value as Record<string, unknown>;
    const domainCode = (result.status === 'error' || result.ok === false) && result.error && typeof result.error === 'object'
        && 'code' in result.error ? result.error.code : undefined;
    const code = (thrown && result.code === 'RPC_REQUEST_TIMEOUT' ? result.code : undefined)
        ?? readRpcErrorCode(value) ?? result.errorCode
        ?? (thrown || result.ok === false ? result.code : undefined)
        ?? domainCode ?? (result.ok === false ? result.error ?? (result.status === 'error' ? undefined : result.status) : undefined);
    // Retain typed native refusals as well as transport codes, never error prose.
    // Match the existing RPC provider diagnostic token budget (128 characters).
    // The end assertion rejects trailing newlines too, unlike JavaScript's `$`.
    // Capability codes already use hyphens (invoke-failed, preflight refusals).
    // Other RPC diagnostic vocabularies retain their existing stricter grammar.
    const token = method === RPC_METHODS.CAPABILITIES_INVOKE
        ? /^[A-Za-z][A-Za-z0-9_-]{0,127}(?![\s\S])/
        : /^[A-Za-z][A-Za-z0-9_]{0,127}(?![\s\S])/;
    if (typeof code === 'string' && token.test(code)) return code;
    if (thrown && result.name === 'AbortError') return 'request_cancelled';
    return thrown || code !== undefined || typeof result.error === 'string' || result.ok === false || result.status === 'error'
        ? 'unclassified_error' : 'ok';
}

function readCapabilityFailureDiagnostic(method: string, value: unknown) {
    if (method !== RPC_METHODS.CAPABILITIES_INVOKE && method !== RPC_METHODS.CAPABILITIES_DETECT) return;
    if (value && typeof value === 'object' && 'ok' in value && value.ok === false && 'error' in value) {
        return readCapabilityRefusalDetails(value.error);
    }
    return readCapabilityRefusalDetails(value);
}

type WorkspaceSyncProofDiagnostic = Readonly<{ targetBootstrap?: boolean; targetReplacementApproval: boolean }>;

/**
 * Presence only, so a replay can name the hop that lost a reviewed destination proof:
 * never the proof, a digest, an id or a path. The receiving owner still validates it.
 */
function readWorkspaceSyncProofDiagnostic(method: string, params: unknown): WorkspaceSyncProofDiagnostic | undefined {
    const create = method === RPC_METHODS.DAEMON_WORKSPACE_SYNC_RELATIONSHIP_CREATE;
    if (!create && method !== RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE) return;
    const carried = (field: string) => !!params && typeof params === 'object' && Reflect.get(params, field) !== undefined;
    return create ? { targetReplacementApproval: carried('targetReplacementApproval') }
        : { targetBootstrap: carried('targetBootstrap'), targetReplacementApproval: carried('targetReplacementApproval') };
}

function readModelProbeDiagnostic(method: string, value: unknown): ModelProbeDiagnostic | undefined {
    if (method !== RPC_METHODS.CAPABILITIES_INVOKE || !value || typeof value !== 'object'
        || !('ok' in value) || value.ok !== true || !('result' in value)) return;
    const observation = value.result;
    if (!observation || typeof observation !== 'object' || !('availableModels' in observation)
        || !Array.isArray(observation.availableModels)) return;
    // Project only closed scalar facts. Revalidating model rows would add work
    // proportional to the catalog and risk disclosing native model/error text.
    const source = AgentModelsProbeObservationSchema.shape.source.safeParse('source' in observation ? observation.source : undefined);
    const failure = 'spawnFailure' in observation ? observation.spawnFailure : undefined;
    const reason = SpawnFailureV1Schema.shape.reason.safeParse(
        failure && typeof failure === 'object' && 'reason' in failure ? failure.reason : undefined,
    );
    return {
        ...(source.success && source.data !== undefined ? { source: source.data } : {}),
        ...('refreshError' in observation && typeof observation.refreshError === 'boolean'
            ? { refreshError: observation.refreshError } : {}),
        availableModelsCount: observation.availableModels.length,
        // The diagnostic code is the canonical closed cause, never a raw OS error.
        ...(reason.success ? { spawnFailure: { code: reason.data } } : {}),
    };
}

export class RpcTransportDisconnect extends Error {
    readonly code = 'RPC_TARGET_TRANSPORT_DISCONNECTED';

    constructor(readonly transportReason?: string) {
        super('RPC target transport disconnected');
    }
}

export class RpcHandlerManager {
    private handlers: RpcHandlerMap = new Map();
    private readonly scopePrefix: string;
    private readonly scopeKind: RpcHandlerConfig['scopeKind'];
    private readonly localMachineId: string | null;
    private rpcContent: SocketRpcContent | typeof ACCOUNT_MODE_DOWNGRADE_UNVERIFIED | null;
    private contentRefusal: MachineKeyRefusal | null = null;
    private readonly authorizeRequest: RpcHandlerConfig['authorizeRequest'];
    private readonly resolveSessionDecisionContext: RpcHandlerConfig['resolveSessionDecisionContext'];
    private readonly resolveSessionBrowserContent: RpcHandlerConfig['resolveSessionBrowserContent'];
    private readonly prepareRequesterAccountContext: RpcHandlerConfig['prepareRequesterAccountContext'];
    private readonly protectedSessionRequester: RpcHandlerConfig['protectedSessionRequester'];
    private readonly resolveExternalActionEncryption: RpcHandlerConfig['resolveExternalActionEncryption'];
    private readonly projectTransportAcknowledgement:
        RpcHandlerConfig['projectTransportAcknowledgement'];
    private readonly logger: (message: string, data?: unknown) => void;
    private readonly completionLogger: (message: string, data?: unknown) => void;
    private readonly onRegistrationError: RpcHandlerConfig['onRegistrationError'];
    private readonly onRegistrationAcknowledged:
        RpcHandlerConfig['onRegistrationAcknowledged'];
    private readonly onHandlerAvailabilityChanged: RpcHandlerConfig['onHandlerAvailabilityChanged'];
    private readonly nowMs: () => number;
    private socket: Socket | null = null;
    private readonly observedSockets = new WeakSet<Socket>();
    private readonly permanentlyRejectedRegistrationMethods = new Set<string>();
    private initialRegistrationOffer: Readonly<{ first: string; remaining: readonly string[] }> | null = null;
    private acknowledgedRegistrationMethods = new Set<string>();
    private registrationReadinessWaiters = new Set<RegistrationReadinessWaiter>();
    private readonly inFlightRequestCounts = new Map<string, number>();
    private readonly pausedRequestAdmission = new Map<string, PausedRequestAdmission>();
    private activeTransportRequestControllers = new Set<AbortController>();
    private readonly machineAdmissionSignals = new WeakMap<NonNullable<RpcHandlerContext['verifyMachineAdmissionCurrent']>, AbortSignal>();
    private readonly retainedTransportDisconnects = new WeakMap<AbortSignal, (reason: RpcTransportDisconnect, abort: () => void) => boolean>();
    /**
     * The authenticated relay stamps this short-lived id immediately before it
     * dispatches here. It is deliberately transport-local: a caller cannot
     * cancel another caller's work by reusing its own outbound id.
     */
    private activeTransportRequestControllersByRequestId = new Map<string, AbortController>();
    private idleResolvers = new Set<() => void>();
    private nextHandlerExecutionId = 1;
    private activeHandlerExecutions = new Map<number, Readonly<{
        method: string;
        startedAtMs: number;
        sessionEffect?: RpcHandlerActiveExecution['sessionEffect'];
    }>>();
    private readonly ownedHandlerMethodsByOwner = new Map<string, Set<string>>();
    private ownedHandlerRegistration: OwnedHandlerRegistrationContext | null = null;
    /** RPC namespace prefix → inactive Machine role id. Set by the Machine role runtime on each reconcile. */
    private inactiveRoleNamespaces: ReadonlyArray<readonly [prefix: string, roleId: string]> = [];

    constructor(config: RpcHandlerConfig) {
        this.scopePrefix = config.scopePrefix;
        this.scopeKind = config.scopeKind;
        this.localMachineId = config.localMachineId ?? null;
        this.rpcContent = this.createEncryptionContent(config);
        const authorizeRequest = config.authorizeRequest;
        this.authorizeRequest = authorizeRequest ? async (request, source) => {
            request.signal?.throwIfAborted();
            const pending = Promise.resolve(authorizeRequest(request, source));
            // Admission cannot retain a retired request even when a shared read
            // or external transport settles later. Accepted work omits this signal.
            return await (request.signal ? waitForObservation(pending, request.signal) : pending);
        } : undefined;
        this.resolveSessionDecisionContext = config.resolveSessionDecisionContext;
        this.resolveSessionBrowserContent = config.resolveSessionBrowserContent;
        this.prepareRequesterAccountContext = config.prepareRequesterAccountContext;
        this.protectedSessionRequester = config.protectedSessionRequester;
        this.resolveExternalActionEncryption = config.resolveExternalActionEncryption;
        this.projectTransportAcknowledgement =
            config.projectTransportAcknowledgement;
        this.logger = config.logger || ((msg, data) => defaultLogger.debug(msg, data));
        this.completionLogger = config.logger ?? ((msg, data) => defaultLogger.infoFile(msg, data));
        this.onRegistrationError = config.onRegistrationError;
        this.onRegistrationAcknowledged = config.onRegistrationAcknowledged;
        this.onHandlerAvailabilityChanged = config.onHandlerAvailabilityChanged;
        this.nowMs = config.nowMs ?? (() => performance.now());
    }

    adoptEncryptionContext(context: Pick<RpcHandlerConfig, 'encryptionMode' | 'encryptionKey' | 'encryptionVariant'>): void {
        this.rpcContent = this.createEncryptionContent(context);
        this.contentRefusal = null;
    }

    /** `contentRefusal` is the typed cause and sentence callers get while no content can open. */
    retireEncryptionContext(refusal: typeof ACCOUNT_MODE_DOWNGRADE_UNVERIFIED | null = null,
        contentRefusal: MachineKeyRefusal | null = null): void {
        this.rpcContent = refusal;
        this.contentRefusal = contentRefusal;
    }

    private createEncryptionContent(context: Pick<RpcHandlerConfig, 'encryptionMode' | 'encryptionKey' | 'encryptionVariant'>): SocketRpcContent {
        if (context.encryptionMode === 'plain') return { mode: 'plain' };
        if (!context.encryptionKey || !context.encryptionVariant) throw new Error('RPC encryption material is unavailable');
        const key = new Uint8Array(context.encryptionKey);
        const variant = context.encryptionVariant;
        return { mode: 'e2ee', cipher: {
            encryptRaw: async (value, contentVersion) => encodeBase64(encrypt(key, variant, value, contentVersion)),
            decryptRaw: async (ciphertext) => decrypt(key, variant, decodeBase64(ciphertext)),
        } };
    }

    /**
     * Register an RPC handler for a specific method
     * @param method - The method name (without prefix)
     * @param handler - The handler function
     */
    registerHandler<TRequest = any, TResponse = any>(
        method: string,
        handler: RpcHandler<TRequest, TResponse>
    ): void {
        const ownedRegistration = this.ownedHandlerRegistration;
        if (ownedRegistration) {
            ownedRegistration.nextMethods.add(method);
        } else {
            for (const methods of this.ownedHandlerMethodsByOwner.values()) {
                methods.delete(method);
            }
        }
        const prefixedMethod = this.getPrefixedMethod(method);
        const alreadyRegistered = this.handlers.has(prefixedMethod);

        // The relay registers the method name, while invocation reads this handler.
        // Replacing its implementation leaves the current registration intact.
        this.handlers.set(prefixedMethod, bindToHostedSessionScope(handler));

        if (!alreadyRegistered && this.socket) {
            this.publishHandlerRegistration(prefixedMethod);
        }
        if (!alreadyRegistered) this.onHandlerAvailabilityChanged?.(method);
    }

    private canPublishHandlerRegistration(socket: Socket, prefixedMethod: string): boolean {
        const auth = socket.auth;
        if (typeof auth === 'object' && auth.clientType === 'machine-scoped') {
            const method = this.readUnprefixedMethod(prefixedMethod);
            const sessionAuthorization = resolveSocketRpcSessionAuthorization(method);
            // Keep daemon Action handlers available in-process; only their socket
            // publication is scoped. The closed map also declares Session writes
            // carried by the Machine lifecycle, alongside spawn and bulk transfers.
            if (method !== RPC_METHODS.SESSION_SPAWN_NEW
                && !SessionTransferRpcMethodV1Schema.safeParse(method).success
                && ((isSocketRpcSessionAuthorizationNamespace(method) && !sessionAuthorization)
                    || (sessionAuthorization?.routeToSessionOwnerDaemon === true && sessionAuthorization.machineScope !== true))) {
                return false;
            }
        }
        return true;
    }

    private publishHandlerRegistration(prefixedMethod: string): boolean {
        const socket = this.socket;
        if (!socket || !this.canPublishHandlerRegistration(socket, prefixedMethod)) return false;
        socket.emit(SOCKET_RPC_EVENTS.REGISTER, { method: prefixedMethod });
        return true;
    }

    /**
     * Handle an incoming RPC request
     * @param request - The RPC request data
     * @param callback - The response callback
     */
    async handleRequest(
        request: RpcRequest,
        callback?: (response: unknown) => void,
        source?: RpcRequestSource,
        localActionContext?: RpcLocalActionContext,
    ): Promise<any> {
        const requestStartedAtMs = Date.now();
        // Diagnostic correlation never supplies cancellation or admission authority.
        const trace = SocketRpcRequestIdSchema.safeParse(request.traceId);
        const diagnosticId = trace.success ? trace.data : request.requestId;
        const traceRequestId = typeof diagnosticId === 'string' ? diagnosticId.replace(/^rpc_/u, '') : diagnosticId;
        const response = await withWebLatencyTrace(traceRequestId, () => this.observeRequest(request.method, diagnosticId,
            diagnostic => this.dispatchRequest(request, diagnostic, requestStartedAtMs, trace.success, source,
                source === 'local_session_channel' ? localActionContext : undefined)));
        // Cancellation signals the handler; its settled result still owns the reply.
        callback?.(response);
        return response;
    }

    /** Payload-free identity shared by handler and native transport diagnostics. */
    projectRequestDiagnostic(request: Readonly<{ method: string; requestId?: unknown; traceId?: unknown }>): Readonly<{
        method: string; requestId?: string;
    }> {
        const trace = request.traceId === undefined ? undefined : SocketRpcRequestIdSchema.safeParse(request.traceId);
        const parsed = trace?.success ? trace : SocketRpcRequestIdSchema.safeParse(request.requestId);
        const registeredMethod = this.handlers.has(request.method) ? this.readUnprefixedMethod(request.method) : null;
        // Only registered declarations supply diagnostic names, never caller routes/scopes.
        const safeMethod = registeredMethod === null ? '<unregistered>'
            : /^[a-zA-Z0-9_.-]+$/.test(registeredMethod) ? registeredMethod : '<registered>';
        // The relay mints rpc_<UUID>. Opaque ids are correlated by digest, never copied as
        // text: the typed transport slot also accepts paths, credentials and LF.
        return {
            method: safeMethod,
            ...(parsed.success ? { requestId: /^(?:rpc_)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.data)
                ? parsed.data : `sha256:${createHash('sha256').update(parsed.data).digest('hex')}` } : {}),
        };
    }

    private async observeRequest(
        method: string, requestId: unknown, dispatch: (diagnostic: RequestDiagnostic) => Promise<unknown>, local = false,
    ): Promise<unknown> {
        const receivedAtMs = this.nowMs();
        const identity = this.projectRequestDiagnostic({ method, requestId });
        const diagnostic: RequestDiagnostic = {
            method: identity.method, transportCorrelated: !local && identity.requestId !== undefined,
            requestId: identity.requestId ?? randomUUID(),
            outcomeCode: 'unclassified_error', callerClass: local ? 'local' : 'unattributed', admissionPredicate: 'request_admission',
        };
        try {
            if (diagnostic.transportCorrelated) this.completionLogger('[RPC] Request received', {
                method: diagnostic.method, requestId: diagnostic.requestId,
            });
            const storageRead = diagnostic.method === RPC_METHODS.DAEMON_STORAGE_SUMMARY_GET
                || diagnostic.method === RPC_METHODS.DAEMON_STORAGE_SCAN_GET
                || diagnostic.method === RPC_METHODS.DAEMON_STORAGE_CATEGORY_LIST;
            const response = await (storageRead ? withStorageReadTrace(diagnostic.requestId,
                () => timeWebLatencyPhase('storage.dispatch', () => dispatch(diagnostic))) : dispatch(diagnostic));
            if (local) {
                diagnostic.outcomeCode = readOutcomeCode(response, false, diagnostic.method);
                diagnostic.modelProbe = readModelProbeDiagnostic(diagnostic.method, response);
                diagnostic.capabilityFailure = readCapabilityFailureDiagnostic(diagnostic.method, response);
                this.recordFailureDiagnostic(diagnostic, response);
                const failure = SessionGoalControlFailureV1Schema.safeParse(
                    response && typeof response === 'object' ? Reflect.get(response, 'goalControlFailure') : undefined);
                if (failure.success) diagnostic.goalControlFailure = failure.data;
            }
            return response;
        } catch (error) {
            diagnostic.outcomeCode = readOutcomeCode(error, true);
            diagnostic.capabilityFailure = readCapabilityFailureDiagnostic(diagnostic.method, error);
            this.recordFailureDiagnostic(diagnostic, error);
            throw error;
        } finally {
            this.completionLogger('[RPC] Request completed', {
                method: diagnostic.method, requestId: diagnostic.requestId,
                durationMs: Math.max(0, Math.round(this.nowMs() - receivedAtMs)),
                outcomeCode: diagnostic.outcomeCode, callerClass: diagnostic.callerClass,
                ...(diagnostic.outcomeCode === 'ok' ? {} : {
                    errorCode: diagnostic.outcomeCode,
                    failureCause: diagnostic.failureCause ?? { phase: diagnostic.failure?.failedPhase
                        ? `rpc.${diagnostic.failure.failedPhase}` : diagnostic.admissionDenied
                            ? `rpc.admission.${diagnostic.admissionPredicate}` : 'rpc.handler' },
                    effectAttempted: diagnostic.effectAttempted ?? null,
                }),
                ...(diagnostic.admissionDenied || diagnostic.outcomeCode === RPC_ERROR_CODES.FORBIDDEN
                    ? { admissionPredicate: diagnostic.admissionPredicate } : {}),
                ...(diagnostic.acknowledgementOutcomeCode ? { acknowledgementOutcomeCode: diagnostic.acknowledgementOutcomeCode } : {}),
                ...(diagnostic.goalControlFailure ? { goalControlFailure: diagnostic.goalControlFailure } : {}),
                ...(diagnostic.modelProbe ? { modelProbe: diagnostic.modelProbe } : {}),
                ...(diagnostic.capabilityFailure ? { capabilityFailure: diagnostic.capabilityFailure } : {}),
                ...(diagnostic.workspaceSyncProof ? { workspaceSyncProof: diagnostic.workspaceSyncProof } : {}),
                ...(diagnostic.failure ?? {}),
            });
        }
    }

    private recordFailureDiagnostic(diagnostic: RequestDiagnostic, value: unknown): void {
        if (diagnostic.outcomeCode === 'ok' || !value || typeof value !== 'object') return;
        // The typed cause owner excludes prose/operands. Retain only its phase,
        // never raw error objects, returned content, headers or request payloads.
        const rawFailureCause = Reflect.get(value, 'failureCause');
        if (rawFailureCause != null && typeof rawFailureCause === 'object') {
            const cause = ActionFailureCauseV1Schema.safeParse(rawFailureCause);
            if (cause.success) diagnostic.failureCause = { phase: cause.data.phase };
        }
        const attempted = Reflect.get(value, 'effectAttempted');
        // The reserved Action pre-open response has no execution body. Its
        // correlated cancellation was settled before the Action was dispatched.
        diagnostic.effectAttempted = typeof attempted === 'boolean' ? attempted
            : diagnostic.method === EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1
                && diagnostic.outcomeCode === 'cancelled' && Reflect.get(value, 'kind') === 'invalid_request' ? false : null;
    }

    private reportAdmissionDenial(diagnostic: RequestDiagnostic, predicate: RpcAdmissionPredicate): void {
        if (RPC_ADMISSION_PREDICATES.some(known => known === predicate)) {
            diagnostic.admissionPredicate = predicate;
            diagnostic.admissionDenied = true;
        }
    }

    private reportOperationDiagnostics(diagnostic: RequestDiagnostic, operation: RpcOperationDiagnostics): void {
        diagnostic.failure = { ...diagnostic.failure, ...operation,
            phaseDurationsMs: { ...diagnostic.failure?.phaseDurationsMs, ...operation.phaseDurationsMs } };
    }

    private async dispatchRequest(request: RpcRequest, diagnostic: RequestDiagnostic, requestStartedAtMs: number, hasDiagnosticTrace: boolean, source?: RpcRequestSource, localActionContext?: RpcLocalActionContext): Promise<unknown> {
        // Admission captures its reply codec; later key adoption only affects new requests.
        const admittedContent = this.rpcContent;
        if (!admittedContent || admittedContent === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED) {
            if (source === 'authenticated_home_socket' && this.contentRefusal) {
                diagnostic.outcomeCode = this.contentRefusal.errorCode;
                return { ...this.contentRefusal, effectAttempted: false };
            }
            // Only the current authenticated Home carrier receives the content-free custody refusal.
            const errorCode = source === 'authenticated_home_socket' && admittedContent === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED
                ? admittedContent : RPC_ERROR_CODES.UPDATE_REQUIRED;
            diagnostic.outcomeCode = errorCode;
            return { error: 'RPC encryption material is unavailable', errorCode,
                ...(errorCode === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED ? { effectAttempted: false } : {}) };
        }
        // The same-OS-user local channel carries the packet in the plain codec: both ends already hold
        // the Session key and the hop never leaves the machine. Handlers keep the Session's content mode.
        let rpcContent: SocketRpcContent = source === 'local_session_channel' ? { mode: 'plain' } : admittedContent;
        const privateMethod = this.readUnprefixedMethod(request.method);
        const managedWebhook = privateMethod === MANAGED_PLUGIN_WEBHOOK_DAEMON_RPC_METHOD_V1;
        const confidential = privateMethod === RPC_METHODS.APPROVAL_REQUEST_SECRET_CONTINUE
            || privateMethod === RPC_METHODS.DAEMON_SECRET_SOURCE_INVOKE
            || privateMethod === RPC_METHODS.DAEMON_DEPLOYMENT_VAULT_RECOVERY
            || privateMethod === RPC_METHODS.DAEMON_BROWSER_PROFILE_COOKIE_SOURCE_READ
            || privateMethod === RPC_METHODS.DAEMON_BROWSER_PROFILE_COOKIES_APPLY
            || privateMethod === RPC_METHODS.DAEMON_BROWSER_PROFILE_PASSKEYS_APPLY;
        let callId: string | null = null;
        let operationContinuation: ReturnType<typeof createSocketRpcContinuation> | undefined;
        let remoteOperation: Awaited<ReturnType<typeof openWorkspaceSyncTargetOperationContinuation>> | undefined;
        const respond = (request: RpcRequest, result: unknown, acknowledgement: SocketRpcTransportAcknowledgementV1 | null = null) => {
            // Keep answer refusals distinguishable from the strict success acknowledgement.
            if (privateMethod === RPC_METHODS.SESSION_USER_ACTION_ANSWER && result && typeof result === 'object'
                && !('ok' in result) && 'error' in result && typeof result.error === 'string') {
                const errorCode = 'errorCode' in result && typeof result.errorCode === 'string'
                    ? result.errorCode : 'permission_update_failed';
                result = { ...result, ok: false, errorCode };
            }
            diagnostic.outcomeCode = readOutcomeCode(result, false, diagnostic.method);
            diagnostic.modelProbe = readModelProbeDiagnostic(diagnostic.method, result);
            diagnostic.capabilityFailure = readCapabilityFailureDiagnostic(diagnostic.method, result);
            this.recordFailureDiagnostic(diagnostic, result);
            const rawGoalControlFailure = result && typeof result === 'object'
                ? Reflect.get(result, 'goalControlFailure')
                : undefined;
            if (rawGoalControlFailure != null && typeof rawGoalControlFailure === 'object') {
                const failure = SessionGoalControlFailureV1Schema.safeParse(rawGoalControlFailure);
                if (failure.success) diagnostic.goalControlFailure = failure.data;
            }
            const contentVersion = source === 'authenticated_home_socket' && request.responseContentVersion === 1
                && supportsSocketRpcResponseContentV1(privateMethod) && diagnostic.outcomeCode === 'ok'
                ? 1 : undefined;
            const encode = () => this.encodeTransportResponse(request, result, acknowledgement, callId, rpcContent, contentVersion);
            return privateMethod === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE
                ? timeWebLatencyPhase('pluginProjection.encodeResponse', encode) : encode();
        };
        const deny = (predicate: string, result: unknown = { error: RPC_ERROR_MESSAGES.FORBIDDEN, errorCode: RPC_ERROR_CODES.FORBIDDEN }) => {
            if (diagnostic.callerClass === 'unattributed') diagnostic.callerClass = 'unadmitted';
            diagnostic.admissionPredicate = predicate;
            diagnostic.admissionDenied = true;
            // These predicates are fixed labels at the existing admission checks,
            // never request data. A refusal precedes handler effects.
            const refusal = result && typeof result === 'object'
                && Reflect.get(result, 'errorCode') === RPC_ERROR_CODES.FORBIDDEN
                ? { ...result, effectAttempted: false,
                    failureCause: projectActionFailureCauseV1({ code: RPC_ERROR_CODES.FORBIDDEN }, `rpc.admission.${predicate}`) }
                : result;
            return respond(request, refusal);
        };
        let machineAdmission = request.machineAdmission === undefined
            ? null : SocketRpcMachineAdmissionContextV1Schema.safeParse(request.machineAdmission);
        if (machineAdmission && (!machineAdmission.success || !this.authorizeRequest)) {
            diagnostic.callerClass = 'unadmitted';
            return await deny('machine_admission');
        }
        const workspaceSyncSourceRouting = request.workspaceSyncSourceRouting === undefined
            ? null : WorkspaceSyncSourceRoutingV1Schema.safeParse(request.workspaceSyncSourceRouting);
        const workspaceSyncSourceExecution = request.workspaceSyncSourceExecution === undefined
            ? null : WorkspaceSyncSourceExecutionV1Schema.safeParse(request.workspaceSyncSourceExecution);
        const originalActionEnvelope = request.originalActionEnvelope === undefined
            ? null : ExternalActionRequestEnvelopeSchema.safeParse(request.originalActionEnvelope);
        const isProjectSource = this.readUnprefixedMethod(request.method) === RPC_METHODS.DAEMON_WORKSPACE_SYNC_MATERIALIZE_FOR_OPEN;
        const isFiniteSource = this.readUnprefixedMethod(request.method) === RPC_METHODS.DAEMON_WORKSPACE_SYNC_PREPARE_BETWEEN
            && workspaceSyncSourceRouting !== null;
        const workspaceSyncTargetRouting = request.workspaceSyncTargetRouting === undefined
            ? null : WorkspaceSyncTargetRoutingV1Schema.safeParse(request.workspaceSyncTargetRouting);
        const workspaceSyncSourceWriterTargetRouting = request.workspaceSyncSourceWriterTargetRouting === undefined
            ? null : WorkspaceSyncSourceWriterTargetRoutingV1Schema.safeParse(request.workspaceSyncSourceWriterTargetRouting);
        const workspaceSyncSeedRouting = request.workspaceSyncSeedRouting === undefined
            ? null : WorkspaceSyncSeedRoutingV1Schema.safeParse(request.workspaceSyncSeedRouting);
        const isWorkspaceSourcePhase = isProjectSource || isFiniteSource;
        const targetMethod = this.readUnprefixedMethod(request.method);
        const isWorkspaceTargetPhase = isWorkspaceSyncTargetMethodV1(targetMethod);
        if (workspaceSyncSeedRouting && (!workspaceSyncSeedRouting.success || !machineAdmission?.success
            || !this.authorizeRequest || workspaceSyncSourceRouting || workspaceSyncTargetRouting || workspaceSyncSourceWriterTargetRouting
            || request.method !== `${this.scopePrefix}:${RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_PREPARE}`
            || workspaceSyncSeedRouting.data.sourceWriterTarget.sourceWriter.machineId !== this.scopePrefix
            || !isWorkspaceSyncTargetInstalledContent(request.params))) {
            return await deny('workspace_seed_routing');
        }
        if (workspaceSyncSourceWriterTargetRouting && (!workspaceSyncSourceWriterTargetRouting.success
            || !isWorkspaceSyncSourceWriterTargetMethodV1(workspaceSyncSourceWriterTargetRouting.data.target.phase, targetMethod)
            || !machineAdmission?.success || !this.authorizeRequest || workspaceSyncSourceRouting
            || workspaceSyncTargetRouting && (!workspaceSyncTargetRouting.success
                || !doesWorkspaceSyncTargetRoutingMatchWriterTarget(workspaceSyncTargetRouting.data, workspaceSyncSourceWriterTargetRouting.data))
            || request.method !== `${this.scopePrefix}:${targetMethod}`)) {
            return await deny('workspace_writer_target_routing');
        }
        const archiveExecution = workspaceSyncSourceExecution?.success ? workspaceSyncSourceExecution.data.externalActionExecution : undefined;
        const archiveProof = archiveExecution?.deploymentChildExecution;
        if (isWorkspaceSyncTargetInstalledContent(request.params)) {
            const installation = readInstallationIdentityIfExistsSync();
            const installedRouting = workspaceSyncSeedRouting?.success ? workspaceSyncSeedRouting.data
                : workspaceSyncSourceWriterTargetRouting?.success ? workspaceSyncSourceWriterTargetRouting.data
                : isWorkspaceSourcePhase && workspaceSyncSourceRouting?.success ? workspaceSyncSourceRouting.data
                : isWorkspaceTargetPhase && workspaceSyncTargetRouting?.success ? workspaceSyncTargetRouting.data
                : archiveProof?.archiveOrigin && readDeploymentArchiveRpcEffectV1(targetMethod) ? archiveProof
                : targetMethod === RPC_METHODS.DAEMON_DEPLOYMENT_CHILD && workspaceSyncSourceExecution?.success
                    ? workspaceSyncSourceExecution.data.externalActionExecution.deploymentChildRouting : undefined;
            const content = installation && installedRouting && typeof request.params === 'string'
                ? openWorkspaceSyncTargetContent({ ciphertext: request.params, installation, machineId: this.scopePrefix,
                    method: request.method, routing: installedRouting }) : null;
            if (!content) return await respond(request, { error: 'Installed workspace target content is unavailable', errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
            rpcContent = content;
        }
        if (workspaceSyncTargetRouting && (!isWorkspaceTargetPhase || !workspaceSyncTargetRouting.success
            || !machineAdmission?.success || !this.authorizeRequest || workspaceSyncSourceRouting
            || request.method !== `${this.scopePrefix}:${targetMethod}`)) {
            return await deny('workspace_target_routing');
        }
        if ((isWorkspaceSourcePhase || workspaceSyncSourceRouting) && !(this.authorizeRequest && isOwnAccountProjectSourceRequest(request))
            && (!isWorkspaceSourcePhase
            || !workspaceSyncSourceRouting?.success || !machineAdmission?.success || !this.authorizeRequest
            || request.method !== `${this.scopePrefix}:${isFiniteSource ? RPC_METHODS.DAEMON_WORKSPACE_SYNC_PREPARE_BETWEEN
                : RPC_METHODS.DAEMON_WORKSPACE_SYNC_MATERIALIZE_FOR_OPEN}`
            || !workspaceSyncSourceExecution?.success
            || workspaceSyncSourceExecution.data.method !== request.method
            || isFiniteSource && workspaceSyncSourceExecution.data.params !== request.params)) {
            return await deny('workspace_source_routing');
        }
        const workspaceContext = workspaceSyncSourceRouting?.success ? workspaceSyncSourceRouting.data.sourceContext
            : workspaceSyncTargetRouting?.success ? workspaceSyncTargetRouting.data.targetContext
                : workspaceSyncSeedRouting?.success ? workspaceSyncSeedRouting.data.sourceWriterTarget.source.sourceContext : undefined;
        if (workspaceContext && (!isDeepStrictEqual(workspaceContext.machineAdmission, machineAdmission?.success ? machineAdmission.data : undefined)
            || workspaceContext.callerAuthority !== request.callerAuthority
            || !isDeepStrictEqual(workspaceContext.sessionActionOrigin, request.sessionActionOrigin)
            || !isDeepStrictEqual(workspaceContext.callerInputConstraints, request.callerInputConstraints))) {
            return await deny('workspace_caller_context');
        }
        const parsedInputAuthorization = request.callerInputAuthorization === undefined
            ? null : ExternalActionExecutionAuthorizationV1Schema.safeParse(request.callerInputAuthorization);
        const archiveRouting = archiveProof?.externalActionExecution.deploymentChildRouting;
        const deploymentArchiveChild = Boolean(parsedInputAuthorization?.success && archiveExecution && archiveProof?.archiveOrigin && archiveRouting
            && (archiveRouting.kind === 'build' || archiveRouting.kind === 'member' && archiveRouting.phase !== 'cleanup')
            && (parsedInputAuthorization.data.binding.deploymentChildRoot === true)
            && archiveRouting.actionId === `deployments.${deploymentOperationForRootActionV1(parsedInputAuthorization.data.binding.actionId,
                parsedInputAuthorization.data.binding.deploymentPreparationAdmission)}`
            && readDeploymentArchiveRpcEffectV1(targetMethod) === archiveExecution.effectActionId
            && archiveExecution.installationId === archiveRouting.installationId
            && sameStrictJsonValue(archiveExecution.authorization, parsedInputAuthorization.data)
            // The parent proof keeps the box sealed to the receiver, which signs its
            // download with the opened, box-free root; match the signed root identity as Home does.
            && archiveProof.externalActionExecution.authorization.token === parsedInputAuthorization.data.token
            && sameStrictJsonValue(archiveProof.externalActionExecution.authorization.binding, parsedInputAuthorization.data.binding)
            && sameStrictJsonValue(archiveExecution.target, parsedInputAuthorization.data.binding.target)
            && workspaceSyncSourceExecution?.success && workspaceSyncSourceExecution.data.method === request.method
            && sameStrictJsonValue(workspaceSyncSourceExecution.data.params, request.params)
            && machineAdmission?.success && this.authorizeRequest
            && machineAdmission.data.machineId === this.scopePrefix && this.scopePrefix === this.localMachineId
            && (request.callerAuthority === 'account_automation'
                || request.callerAuthority === 'present_user'
                    && resolveExternalActionRootInvocationAuthority(parsedInputAuthorization.data) === 'present_user')
            && isDeepStrictEqual(request.sessionActionOrigin, parsedInputAuthorization.data.binding.sessionActionOrigin));
        // The one cross-Machine child owner names the family; Setup families also need Manage here.
        const childFamily = parsedInputAuthorization?.success && workspaceSyncSourceExecution?.success && machineAdmission?.success
            ? readReviewedMachineRpcChildFamilyV1({ binding: parsedInputAuthorization.data.binding,
                effectActionId: workspaceSyncSourceExecution.data.externalActionExecution.effectActionId, method: targetMethod,
                target: machineAdmission.data, reviewedChild: workspaceSyncSourceExecution.data.externalActionExecution.reviewedChild }) : null;
        const sessionAgentReadinessChild = childFamily === 'readiness';
        const serviceMoveChild = Boolean(parsedInputAuthorization?.success && originalActionEnvelope?.success
            && workspaceSyncSourceExecution?.success && machineAdmission?.success && this.authorizeRequest
            && childFamily !== null
            && (childFamily !== 'setup_plan' && childFamily !== 'backup_receiver_setup' || machineAdmission.data.role === 'manage')
            && workspaceSyncSourceExecution.data.externalActionExecution.installationId === parsedInputAuthorization.data.binding.installationId
            && isDeepStrictEqual(workspaceSyncSourceExecution.data.externalActionExecution.authorization, parsedInputAuthorization.data)
            && isDeepStrictEqual(workspaceSyncSourceExecution.data.originalActionEnvelope, originalActionEnvelope.data)
            && workspaceSyncSourceExecution.data.method === request.method
            && sameStrictJsonValue(workspaceSyncSourceExecution.data.params, request.params)
            && machineAdmission.data.machineId === this.scopePrefix && this.scopePrefix === this.localMachineId
            && machineAdmission.data.actorAccountId === parsedInputAuthorization.data.binding.accountId
            // Home may lower the signed root's authority for this finite child.
            // Keep that ceiling; credential provenance only sets its maximum.
            && (request.callerAuthority === 'account_automation'
                || request.callerAuthority === resolveExternalActionRootInvocationAuthority(parsedInputAuthorization.data))
            && isDeepStrictEqual(request.sessionActionOrigin, parsedInputAuthorization.data.binding.sessionActionOrigin));
        const projectWriterTarget = workspaceSyncSourceWriterTargetRouting?.success
            && parsedInputAuthorization?.success && parsedInputAuthorization.data.binding.actionId === 'projects.open';
        const seedInputAuthorizationMatchesRequest = !!(workspaceSyncSeedRouting?.success && parsedInputAuthorization?.success
            && (!workspaceSyncSourceExecution || workspaceSyncSourceExecution.success) && machineAdmission?.success && this.authorizeRequest
            && doesWorkspaceSyncSeedRootMatchRouting(parsedInputAuthorization.data, workspaceSyncSeedRouting.data,
                workspaceSyncSourceExecution?.success ? workspaceSyncSourceExecution.data : undefined));
        if (workspaceSyncSeedRouting && !seedInputAuthorizationMatchesRequest) {
            return await deny('workspace_seed_authorization');
        }
        if (projectWriterTarget && workspaceSyncSourceWriterTargetRouting?.success && parsedInputAuthorization?.success
            && workspaceSyncSourceWriterTargetRouting.data.target.phase !== 'release'
            && (!workspaceSyncSourceExecution?.success
                || workspaceSyncSourceExecution.data.method !== `${workspaceSyncSourceWriterTargetRouting.data.sourceWriter.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_MATERIALIZE_FOR_OPEN}`
                || workspaceSyncSourceExecution.data.externalActionExecution.installationId !== parsedInputAuthorization.data.binding.installationId
                || !isDeepStrictEqual(workspaceSyncSourceExecution.data.externalActionExecution.authorization, parsedInputAuthorization.data))) {
            return await deny('workspace_source_execution');
        }
        const referenceServiceExecution = workspaceSyncSourceExecution?.success ? workspaceSyncSourceExecution.data : null;
        const referenceServiceChild = referenceServiceExecution?.externalActionExecution;
        // Home carried the reviewed read without distributing requester custody.
        const homeReferenceServiceRead = source === 'authenticated_home_socket' && machineAdmission?.success
            && this.authorizeRequest && !parsedInputAuthorization && !originalActionEnvelope
            && this.scopePrefix === this.localMachineId && targetMethod === RPC_METHODS.MACHINES_SERVICE_LIST
            && request.method === `${this.scopePrefix}:${targetMethod}` && machineAdmission.data.machineId === this.scopePrefix
            && referenceServiceExecution?.method === request.method
            && sameStrictJsonValue(referenceServiceExecution.params, request.params)
            && readDeploymentReferenceServiceListEnvironmentIdV1(referenceServiceChild?.authorization.binding,
                referenceServiceChild?.effectActionId, referenceServiceChild?.reviewedChild);
        if (workspaceSyncSourceExecution && ((!homeReferenceServiceRead && !serviceMoveChild && !deploymentArchiveChild
            && !isProjectSource && !isFiniteSource && !projectWriterTarget && !seedInputAuthorizationMatchesRequest) || !workspaceSyncSourceExecution.success)
            || originalActionEnvelope && (!originalActionEnvelope.success || !parsedInputAuthorization?.success
                || !(serviceMoveChild || parsedInputAuthorization.data.binding.actionId === 'projects.open' && targetMethod === RPC_METHODS.PROJECTS_OPEN
                    || parsedInputAuthorization.data.binding.actionId === 'projects.script.run' && targetMethod === RPC_METHODS.DAEMON_PROJECTS_SCRIPT_RUN
                    || parsedInputAuthorization.data.binding.actionId === 'projects.compute.exec' && targetMethod === RPC_METHODS.DAEMON_PROJECTS_COMPUTE_EXEC
                    || parsedInputAuthorization.data.binding.actionId === 'action.operations.cancel' && targetMethod === ACTION_OPERATION_RPC_METHODS_V1.cancel
                    || isWorkspaceSyncRelationshipWriteActionId(parsedInputAuthorization.data.binding.actionId)
                        && resolveMachineRpcExternalActionEffectV1(targetMethod, parsedInputAuthorization.data.binding) === parsedInputAuthorization.data.binding.actionId)
                || request.method !== `${this.scopePrefix}:${targetMethod}`
                || !isExternalActionAuthorizationBoundToEnvelope(parsedInputAuthorization.data.binding,
                    { actionId: parsedInputAuthorization.data.binding.actionId, machineId: serviceMoveChild ? parsedInputAuthorization.data.binding.machineId : this.scopePrefix, envelope: originalActionEnvelope.data }))) {
            return await deny('original_action_binding');
        }
        const writerTargetInputAuthorizationMatchesRequest = !!(parsedInputAuthorization?.success
            && workspaceSyncSourceWriterTargetRouting?.success && machineAdmission?.success && this.authorizeRequest
            && doesWorkspaceSyncSourceWriterTargetRootMatchRouting(parsedInputAuthorization.data,
                workspaceSyncSourceWriterTargetRouting.data, machineAdmission.data)
            && (doesWorkspaceSyncCopyRetirementRootMatchV1(parsedInputAuthorization.data, workspaceSyncSourceWriterTargetRouting.data)
                ? resolveExternalActionRootInvocationAuthority(parsedInputAuthorization.data)
                : workspaceSyncSourceWriterTargetRouting.data.source.sourceContext.callerAuthority) === request.callerAuthority
            && isDeepStrictEqual(workspaceSyncSourceWriterTargetRouting.data.source.sourceContext.sessionActionOrigin, request.sessionActionOrigin)
            && isDeepStrictEqual(workspaceSyncSourceWriterTargetRouting.data.source.sourceContext.callerInputConstraints, request.callerInputConstraints));
        const sourceInputAuthorizationMatchesRequest = (() => {
            if (!parsedInputAuthorization?.success || !machineAdmission?.success
                || !workspaceSyncSourceRouting?.success || !workspaceContext || !this.authorizeRequest) return false;
            if (isFiniteSource && (!workspaceSyncSourceExecution?.success
                || workspaceSyncSourceExecution.data.externalActionExecution.effectActionId !== parsedInputAuthorization.data.binding.actionId
                || workspaceSyncSourceExecution.data.externalActionExecution.installationId !== parsedInputAuthorization.data.binding.installationId
                || !isDeepStrictEqual(workspaceSyncSourceExecution.data.externalActionExecution.authorization, parsedInputAuthorization.data))) return false;
            return doesWorkspaceSyncSourceRootMatchRouting(parsedInputAuthorization.data, workspaceSyncSourceRouting.data);
        })();
        const isStoppedResetCredit = targetMethod === RPC_METHODS.DAEMON_SESSION_USAGE_LIMIT_CONSUME_RESET_CREDIT;
        const machineInputAuthorizationMatchesRequest = (() => {
            if (!parsedInputAuthorization?.success || !machineAdmission?.success || !this.authorizeRequest) return false;
            const binding = parsedInputAuthorization.data.binding;
            const admission = machineAdmission.data;
            // The Home already verified the installed signer and opaque request. Keep its original
            // Action identity distinct from the relay's target-local cancellation correlation.
            const expectedAuthority = resolveExternalActionRootInvocationAuthority(parsedInputAuthorization.data);
            const effectActionId = resolveMachineRpcExternalActionEffectV1(this.readUnprefixedMethod(request.method), binding);
            return binding.machineId === this.scopePrefix && binding.machineId === this.localMachineId
                && admission.machineId === binding.machineId && admission.installationId === binding.installationId
                && admission.actorAccountId === binding.accountId && admission.custodianAccountId === binding.custodianAccountId
                // The stopped reset receiver opens the exact signed Session after decoding.
                && (isStoppedResetCredit
                    ? source === 'authenticated_home_socket' && binding.target.kind === 'session'
                    : binding.target.kind === 'machine' && binding.target.machineId === binding.machineId)
                && request.method === `${this.scopePrefix}:${this.readUnprefixedMethod(request.method)}`
                && (effectActionId === binding.actionId
                    || isReviewScmPreparationEffectV1(binding.actionId, targetMethod))
                && request.callerAuthority === expectedAuthority
                && isDeepStrictEqual(binding.sessionActionOrigin, request.sessionActionOrigin);
        })();
        // Home has verified the source signature and the destination admission. The
        // receiving authorizer still owns capture and execution custody.
        const handoffTargetInputAuthorizationMatchesRequest = (() => {
            if (source !== 'authenticated_home_socket' || !parsedInputAuthorization?.success
                || !machineAdmission?.success || !this.authorizeRequest
                || workspaceSyncTargetRouting || workspaceSyncSourceWriterTargetRouting
                || parsedInputAuthorization.data.requesterAccountContext) return false;
            const authorization = parsedInputAuthorization.data;
            const admission = machineAdmission.data;
            return this.scopePrefix === this.localMachineId && admission.machineId === this.scopePrefix
                && request.method === `${this.scopePrefix}:${targetMethod}`
                && admission.actorAccountId === authorization.binding.accountId
                && authorization.binding.actionId === 'session.handoff'
                && resolveMachineRpcExternalActionEffectV1(targetMethod, authorization.binding, admission) === 'session.handoff.prepare_target'
                && request.callerAuthority === resolveExternalActionRootInvocationAuthority(authorization)
                && isDeepStrictEqual(authorization.binding.sessionActionOrigin, request.sessionActionOrigin);
        })();
        const sessionTransitionInput = parsedInputAuthorization?.success
            && parsedInputAuthorization.data.binding.actionId === 'session.agent.transition'
            && (targetMethod === SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION
                || targetMethod === SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND);
        const sessionInputAuthorizationMatchesRequest = (() => {
            if (!parsedInputAuthorization?.success || !this.localMachineId
                || this.scopePrefix === this.localMachineId) return false;
            const binding = parsedInputAuthorization.data.binding;
            const privateAccountCustody = !!parsedInputAuthorization.data.requesterAccountContext && !!this.prepareRequesterAccountContext;
            const apiRootAdmission = 'grant' in binding && !parsedInputAuthorization.data.requesterAccountContext && !!this.authorizeRequest;
            // A foreign requester's signed retained effect spends this Session's own custody;
            // its daemon forwards the Home-verified root without an Account box.
            const retainedSessionEffect = source === 'authenticated_home_socket' && !parsedInputAuthorization.data.requesterAccountContext
                && !!this.authorizeRequest && readRetainedSessionActionCustodyIdV1(binding) === this.scopePrefix;
            if (!privateAccountCustody && !apiRootAdmission && !retainedSessionEffect) return false;
            const expectedAuthority = resolveExternalActionRootInvocationAuthority(parsedInputAuthorization.data);
            // Session roots use the same declared method/effect owner as
            // Machine roots. Keep transition's existing composite input phase.
            const effectActionId = resolveMachineRpcExternalActionEffectV1(targetMethod, binding);
            const methodMatches = sessionTransitionInput
                || resolveSocketRpcSessionAuthorization(targetMethod)?.routeToSessionOwnerDaemon === true
                    && (effectActionId === binding.actionId
                        || isExecutionRunStartRpcPurpose(binding.actionId, effectActionId, request.method));
            return methodMatches && binding.machineId === this.localMachineId
                && (binding.target.kind === 'machine' && binding.target.machineId === this.localMachineId
                    || binding.target.kind === 'session' && binding.target.sessionId === this.scopePrefix)
                && request.method === `${this.scopePrefix}:${targetMethod}` && request.callerAuthority === expectedAuthority
                && isDeepStrictEqual(binding.sessionActionOrigin, request.sessionActionOrigin);
        })();
        const workflowRoleInputAuthorizationMatchesRequest = (() => {
            if (!parsedInputAuthorization?.success) return false;
            const binding = parsedInputAuthorization.data.binding;
            return !!binding.workflowActionOrigin?.sessionAuthority && binding.target.kind === 'session'
                && binding.target.sessionId === this.scopePrefix && request.callerAuthority === 'account_automation'
                && request.method === `${this.scopePrefix}:${targetMethod}`
                && binding.actionId === targetMethod && targetMethod.startsWith('session.') && isRoleActionIdV1(targetMethod);
        })();
        const sessionActionOrigin = request.sessionActionOrigin === undefined
            ? null : SessionActionRpcOriginV1Schema.safeParse(request.sessionActionOrigin);
        // The closed Action relay's authorizer checks the Session origin against the admitted root.
        const homeSessionActionRelay = sessionActionOrigin?.success
            && source === 'authenticated_home_socket'
            && request.method === this.getPrefixedMethod(EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1)
            && isSocketRpcActionApiServerOriginAuthorizationContext(request.authorization)
            && machineAdmission?.success;
        if (sessionActionOrigin && (!sessionActionOrigin.success
            || request.callerAuthority !== 'account_automation'
            || isWorkspaceTargetPhase && !workspaceSyncTargetRouting?.success
                && (!machineAdmission?.success || machineAdmission.data.machineId !== this.scopePrefix || !this.authorizeRequest)
            || !serviceMoveChild && !machineInputAuthorizationMatchesRequest && !handoffTargetInputAuthorizationMatchesRequest && !sessionInputAuthorizationMatchesRequest && !sourceInputAuthorizationMatchesRequest
                && !writerTargetInputAuthorizationMatchesRequest && !seedInputAuthorizationMatchesRequest
                && !homeSessionActionRelay
                && !isSessionActionRpcMethodV1(this.readUnprefixedMethod(request.method)))) {
            return await deny('session_action_origin', { error: 'Invalid Session Action origin', errorCode: RPC_ERROR_CODES.FORBIDDEN });
        }
        const parsedTransferRouting = request.transferRouting === undefined
            ? null : SessionTransferRoutingV1Schema.safeParse(request.transferRouting);
        if (parsedTransferRouting && (!parsedTransferRouting.success
            || parsedTransferRouting.data.sessionId !== this.scopePrefix
            || request.method !== `${parsedTransferRouting.data.sessionId}:${parsedTransferRouting.data.method}`)) {
            return await deny('session_transfer_routing', { error: 'Invalid Session transfer routing', errorCode: RPC_ERROR_CODES.FORBIDDEN });
        }
        const parsedConstraints = request.callerInputConstraints === undefined
            ? null
            : CallerInputConstraintsV1Schema.safeParse(request.callerInputConstraints);
        if (parsedConstraints && !parsedConstraints.success) {
            return await deny('caller_input_constraints', {
                error: 'Invalid RPC caller input constraints',
                errorCode: RPC_ERROR_CODES.FORBIDDEN,
            });
        }
        const parsedRequestId = request.requestId === undefined
            ? null
            : SocketRpcRequestIdSchema.safeParse(request.requestId);
        if (parsedRequestId && !parsedRequestId.success) {
            return await deny('request_correlation', {
                error: 'Invalid RPC request correlation',
                errorCode: RPC_ERROR_CODES.FORBIDDEN,
            });
        }
        const requestId = parsedRequestId && parsedRequestId.success
            ? parsedRequestId.data
            : null;
        if (parsedInputAuthorization) {
            let matchesRequest = serviceMoveChild || deploymentArchiveChild || machineInputAuthorizationMatchesRequest || handoffTargetInputAuthorizationMatchesRequest || sessionInputAuthorizationMatchesRequest || sourceInputAuthorizationMatchesRequest
                || writerTargetInputAuthorizationMatchesRequest || seedInputAuthorizationMatchesRequest || workflowRoleInputAuthorizationMatchesRequest;
            if (!matchesRequest && parsedInputAuthorization.success && requestId) {
                const binding = parsedInputAuthorization.data.binding;
                try {
                    matchesRequest = (binding.actionId === 'session.message.send'
                            && targetMethod === SESSION_RPC_METHODS.SESSION_USER_MESSAGE_SEND
                        || binding.actionId === 'session.user_action.answer'
                            && targetMethod === RPC_METHODS.SESSION_USER_ACTION_ANSWER)
                        && binding.requestId === requestId
                        && binding.machineId === this.localMachineId
                        && binding.target.kind === 'session'
                        && binding.target.sessionId === this.scopePrefix
                        && request.method === `${this.scopePrefix}:${targetMethod}`
                        && binding.requestEnvelopeDigest === computeExternalActionSocketRpcRequestDigestV1({
                            method: request.method, requestId, params: request.params, target: binding.target,
                        });
                } catch { matchesRequest = false; }
            }
            if (!matchesRequest) {
                return await deny('caller_input_authorization', {
                    error: 'Invalid RPC caller input authorization', errorCode: RPC_ERROR_CODES.FORBIDDEN,
                });
            }
        }
        if (requestId && this.activeTransportRequestControllersByRequestId.has(requestId)) {
            // A duplicate target-side id must not replace the first controller:
            // doing so would let one cancel event abort the wrong live effect.
            return await deny('request_correlation_collision', {
                error: 'RPC request correlation collision',
                errorCode: RPC_ERROR_CODES.FORBIDDEN,
            });
        }
        const receivingMethod = this.readUnprefixedMethod(request.method);
        let countedInFlight = !this.pausedRequestAdmission.has(receivingMethod);
        if (countedInFlight) this.beginInFlightRequest(receivingMethod);
        const controller = new AbortController();
        this.activeTransportRequestControllers.add(controller);
        if (requestId) {
            this.activeTransportRequestControllersByRequestId.set(requestId, controller);
        }
        const timeoutMs = typeof request.timeoutMs === 'number'
            && Number.isSafeInteger(request.timeoutMs)
            && request.timeoutMs > 0
            ? request.timeoutMs
            : null;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const cancellationDeadlineAtMs = timeoutMs === null ? null : requestStartedAtMs + timeoutMs;
        const deadlineAtMs = cancellationDeadlineAtMs;
        const armDeadline = () => {
            if (cancellationDeadlineAtMs === null) return;
            timeout = setTimeout(() => {
                if (Date.now() < cancellationDeadlineAtMs) { armDeadline(); return; }
                controller.abort(Object.assign(new Error('RPC request timed out'), {
                    code: 'RPC_REQUEST_TIMEOUT', rpcErrorCode: MACHINE_RPC_TIMEOUT_ERROR_CODE,
                }));
            }, Math.min(2_147_483_647, Math.max(0, cancellationDeadlineAtMs - Date.now())));
        };
        armDeadline();
        let handlerExecutionId: number | null = null;
        let disposeRequesterAccountContext: (() => Promise<void>) | undefined;
        let phase = 'request_admission';
        let phaseStartedAtMs = this.nowMs();
        const phaseDurationsMs: Record<string, number> = {};
        const nextPhase = (next: string) => {
            const now = this.nowMs();
            phaseDurationsMs[phase] = (phaseDurationsMs[phase] ?? 0) + Math.max(0, Math.round(now - phaseStartedAtMs));
            phase = next;
            phaseStartedAtMs = now;
        };
        try {
            const sessionDecisionAuthorization = parseSocketRpcAuthorizationContext(request.authorization);
            if (resolveSocketRpcSessionAuthorization(request.method)?.serverMintedContext === 'session.mcpApp'
                && (source !== 'authenticated_home_socket' || request.callerAuthority !== 'present_user'
                    || sessionDecisionAuthorization?.kind !== 'session.mcpApp'
                    || sessionDecisionAuthorization.sessionId !== this.scopePrefix)) {
                return await deny('session_authorization');
            }
            let sessionBrowserContent: RpcHandlerContext['sessionBrowserContent'];
            if (sessionDecisionAuthorization?.kind === 'session.browser') {
                if (source !== 'authenticated_home_socket' || request.callerAuthority !== 'present_user'
                    || sessionDecisionAuthorization.machineId !== this.scopePrefix || !this.resolveSessionBrowserContent) {
                    return await deny('session_authorization');
                }
                const content = await this.resolveSessionBrowserContent({ authorization: sessionDecisionAuthorization, signal: controller.signal });
                if (!content) return await deny('session_authorization', { error: 'Session encryption material is unavailable',
                    errorCode: RPC_ERROR_CODES.UPDATE_REQUIRED });
                sessionBrowserContent = content;
                rpcContent = content.mode === 'plain' ? { mode: 'plain' } : { mode: 'e2ee', cipher: {
                    encryptRaw: async value => content.encodeRpc(value), decryptRaw: async value => content.decodeRpc(value),
                } };
            }
            // Home changes the physical route, while the original Session-scoped envelope stays sealed.
            const contentMethod = sessionDecisionAuthorization?.kind === 'session.browser'
                ? `${sessionDecisionAuthorization.sessionId}:${this.readUnprefixedMethod(request.method)}` : request.method;
            const pausedAtArrival = this.pausedRequestAdmission.get(this.readUnprefixedMethod(request.method));
            const admissionRevalidation = this.revalidatePausedRequestAdmission(this.readUnprefixedMethod(request.method), controller.signal);
            if (admissionRevalidation) await admissionRevalidation;
            if (!this.pausedRequestAdmission.has(receivingMethod) && !countedInFlight && !controller.signal.aborted) {
                this.beginInFlightRequest(receivingMethod);
                countedInFlight = true;
            }
            const pausedAdmission = this.pausedRequestAdmission.get(this.readUnprefixedMethod(request.method))
                ?? (controller.signal.aborted ? pausedAtArrival : undefined);
            if (pausedAdmission) {
                // Bind an encrypted refusal to the actual request before encoding it.
                // An unbound transport error cannot carry definite no-effect evidence.
                try {
                    const decoded = await socketRpcCodec.decodeRequestParams(rpcContent, request.params, contentMethod);
                    callId = decoded.callId;
                } catch (error) {
                    return await respond(request, { error: 'Unable to open RPC content',
                        errorCode: readRpcErrorCode(error) ?? RPC_ERROR_CODES.UPDATE_REQUIRED });
                }
                return await deny('handler_admission', { error: 'RPC client temporarily unavailable', errorCode: RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE,
                    ...(pausedAdmission.details === undefined ? {} : { details: pausedAdmission.details }) });
            }
            controller.signal.throwIfAborted();
            const isRequesterDecisionMethod = request.method.endsWith(`:${RPC_METHODS.APPROVAL_REQUEST_DECIDE}`);
            const isSessionDecisionRoute = isRequesterDecisionMethod
                && (request.method !== `${this.scopePrefix}:${RPC_METHODS.APPROVAL_REQUEST_DECIDE}`
                    || sessionDecisionAuthorization?.kind === 'session.permission.respond');
            let requesterApprovalDecision: RpcHandlerContext['requesterApprovalDecision'];
            if (isSessionDecisionRoute) {
                if (request.callerAuthority !== 'present_user' || sessionDecisionAuthorization?.kind !== 'session.permission.respond'
                    || !sessionDecisionAuthorization.authentication
                    || request.method !== `${sessionDecisionAuthorization.sessionId}:${RPC_METHODS.APPROVAL_REQUEST_DECIDE}`
                    || !this.resolveSessionDecisionContext) return await deny('session_decision_authorization');
                const admitted = await this.resolveSessionDecisionContext({ authorization: sessionDecisionAuthorization, signal: controller.signal });
                if (!admitted) return await deny('session_decision_currentness');
                rpcContent = admitted.content;
                requesterApprovalDecision = { sessionId: sessionDecisionAuthorization.sessionId,
                    actor: sessionDecisionAuthorization.actor,
                    isCurrent: async () => {
                        try { return !controller.signal.aborted && await admitted.isCurrent() && !controller.signal.aborted; }
                        catch { return false; }
                    } };
                if (!await requesterApprovalDecision.isCurrent()) return await deny('session_decision_currentness');
            }
            const serverOriginFamily = this.readServerOriginRpcFamily(request);
            const isServerOriginRequest = this.isServerOriginRequest(request);
            if ((serverOriginFamily?.serverOnly && !isServerOriginRequest)
                || (isServerOriginRequest && serverOriginFamily?.requiresMachineAdmission && (!machineAdmission?.success || !this.authorizeRequest))) {
                return await deny('reserved_server_origin', {
                    error: RPC_ERROR_MESSAGES.FORBIDDEN,
                    errorCode: RPC_ERROR_CODES.FORBIDDEN,
                });
            }

            // Decrypt the incoming params (unless session is plaintext).
            let decryptedParams: unknown;
            try {
                const decoded = await socketRpcCodec.decodeRequestParams(
                    isServerOriginRequest || this.isContentFreeRequest(request) ? { mode: 'plain' } : rpcContent,
                    request.params,
                    contentMethod,
                );
                decryptedParams = decoded.params;
                diagnostic.workspaceSyncProof = readWorkspaceSyncProofDiagnostic(diagnostic.method, decryptedParams);
                callId = decoded.callId;
                if (!hasDiagnosticTrace && request.requestId === undefined && callId !== null) diagnostic.requestId = callId;
            } catch (error) {
                return await respond(request, {
                    error: managedWebhook ? 'target_unavailable'
                        : confidential ? 'confidential_continuation_failed' : error instanceof Error ? error.message : 'Unable to open RPC content',
                    errorCode: confidential ? 'confidential_continuation_failed' : readRpcErrorCode(error) ?? RPC_ERROR_CODES.UPDATE_REQUIRED,
                });
            }

            const rpcMethod = request.method.slice(request.method.indexOf(':') + 1);
            const structuredRouting = readStructuredMessageActionRoutingV1(rpcMethod, decryptedParams);
            if (rpcMethod === RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE && !structuredRouting
                || structuredRouting && structuredRouting.machineId !== this.scopePrefix
                || machineAdmission?.success && (structuredRouting || machineAdmission.data.structuredMessageRouting)
                    && !isDeepStrictEqual(structuredRouting, machineAdmission.data.structuredMessageRouting)) {
                return await deny('structured_message_routing');
            }

            const handler = this.handlers.get(request.method)
                ?? (requesterApprovalDecision ? this.handlers.get(`${this.scopePrefix}:${RPC_METHODS.APPROVAL_REQUEST_DECIDE}`) : undefined);
            if (!handler) {
                return await respond(request, this.unregisteredMethodResult(rpcMethod));
            }
            if (requesterApprovalDecision && (!decryptedParams || typeof decryptedParams !== 'object' || Array.isArray(decryptedParams)
                || !('sessionId' in decryptedParams) || decryptedParams.sessionId !== requesterApprovalDecision.sessionId)) {
                return await deny('session_decision_target');
            }
            if (requesterApprovalDecision && decryptedParams && typeof decryptedParams === 'object'
                && 'decisionSource' in decryptedParams) {
                // Display modality belongs to this authenticated requester packet,
                // never the public Action input or the receiving transport surface.
                const { decisionSource, ...actionInput } = decryptedParams;
                if (decisionSource !== 'voice') return await deny('session_decision_source');
                requesterApprovalDecision = { ...requesterApprovalDecision, decisionSource };
                decryptedParams = actionInput;
            }

            if (parsedTransferRouting?.success) {
                const routing = parsedTransferRouting.data;
                const isInit = routing.method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT
                    || routing.method === RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_INIT;
                if (isInit && (!decryptedParams || typeof decryptedParams !== 'object' || Array.isArray(decryptedParams)
                    || (decryptedParams as Record<string, unknown>).t !== routing.t
                    || (routing.t === 'session_attachment_upload_v1'
                        && (decryptedParams as Record<string, unknown>).sessionId !== routing.sessionId))) {
                    return await deny('session_transfer_payload', { error: 'Session transfer payload does not match routing', errorCode: RPC_ERROR_CODES.FORBIDDEN });
                }
            }

            const authorizationRequest = Object.freeze({
                    ...(localActionContext ? { localActionContext } : {}),
                    callerAuthority: request.callerAuthority === 'present_user' ? 'present_user' as const : 'account_automation' as const,
                    ...(sessionActionOrigin?.success ? { sessionActionOrigin: sessionActionOrigin.data } : {}),
                    method: request.method,
                    params: decryptedParams,
                    // The receiving computer fetches a built image in its own person's name. The requester's build here already
                    // passed the owner's share record, and the archive handler serves only the image of the signed step.
                    ...(this.isContentFreeRequest(request) || deploymentArchiveChild && targetMethod === RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD
                        && archiveProof?.archiveOrigin?.holderMachineId === this.scopePrefix && isWorkspaceSyncTargetInstalledContent(request.params)
                        ? { contentFree: true as const } : {}),
                    authorization: request.authorization,
                    transportResponseEnvelopeVersion: request.transportResponseEnvelopeVersion,
                    ...(machineAdmission?.success ? { machineAdmission: markTrustedMachineRpcStruct(machineAdmission.data, 'machineAdmission') } : {}),
                    ...(source === 'authenticated_home_socket' && request.receivingMachineAdmission
                        ? { receivingMachineAdmission: request.receivingMachineAdmission } : {}),
                    ...(workspaceSyncSourceRouting?.success ? { workspaceSyncSourceRouting: markTrustedMachineRpcStruct(workspaceSyncSourceRouting.data, 'workspaceSyncSourceRouting') } : {}),
                    ...(workspaceSyncSourceExecution?.success ? { workspaceSyncSourceExecution: markTrustedMachineRpcStruct(workspaceSyncSourceExecution.data, 'workspaceSyncSourceExecution') } : {}),
                    ...(workspaceSyncTargetRouting?.success ? { workspaceSyncTargetRouting: markTrustedMachineRpcStruct(workspaceSyncTargetRouting.data, 'workspaceSyncTargetRouting') } : {}),
                    ...(workspaceSyncSourceWriterTargetRouting?.success ? { workspaceSyncSourceWriterTargetRouting: markTrustedMachineRpcStruct(workspaceSyncSourceWriterTargetRouting.data, 'workspaceSyncSourceWriterTargetRouting') } : {}),
                    ...(workspaceSyncSeedRouting?.success ? { workspaceSyncSeedRouting: markTrustedMachineRpcStruct(workspaceSyncSeedRouting.data, 'workspaceSyncSeedRouting') } : {}),
                    ...((serviceMoveChild || deploymentArchiveChild || handoffTargetInputAuthorizationMatchesRequest || sessionInputAuthorizationMatchesRequest || sourceInputAuthorizationMatchesRequest || writerTargetInputAuthorizationMatchesRequest || seedInputAuthorizationMatchesRequest || workflowRoleInputAuthorizationMatchesRequest) && parsedInputAuthorization?.success
                        ? { callerInputAuthorization: markTrustedMachineRpcStruct(parsedInputAuthorization.data, 'callerInputAuthorization') } : {}),
                    signal: controller.signal,
            });
            let workspaceSyncPrivateExecution: RpcHandlerContext['workspaceSyncPrivateExecution'];
            let directWorkspaceRequester: RpcHandlerContext['directWorkspaceRequester'];
            let ownerShareUnlisted: RpcHandlerContext['ownerShareUnlisted'];
            if (this.authorizeRequest) {
                nextPhase('authorize_request');
                diagnostic.callerClass = 'unadmitted';
                diagnostic.admissionPredicate = 'authorize_request';
                const authorization = await timeWebLatencyPhase('machineRpc.authorize', () => this.authorizeRequest!(authorizationRequest, source === 'authenticated_home_socket' ? source : undefined));
                // Home verification can settle false because this request was cancelled.
                // Preserve that lifecycle result before interpreting an access refusal.
                controller.signal.throwIfAborted();
                if (!authorization.ok) {
                    const failedPhase = phase;
                    nextPhase('response');
                    diagnostic.failure = { failedPhase, cancelled: false, phaseDurationsMs: { ...phaseDurationsMs } };
                    diagnostic.admissionDenied = true;
                    if (authorization.admissionPredicate) this.reportAdmissionDenial(diagnostic, authorization.admissionPredicate);
                    // Admission failed before the domain handler. Use the
                    // manager's error envelope, not a domain result flag.
                    const refusal = {
                        error: confidential ? 'confidential_continuation_failed' : authorization.error,
                        ...(confidential ? { errorCode: 'confidential_continuation_failed' } : authorization.errorCode ? { errorCode: authorization.errorCode } : {}),
                        ...(!confidential && authorization.failureCause ? { failureCause: authorization.failureCause } : {}),
                        effectAttempted: false,
                    };
                    if (privateMethod === RPC_METHODS.STOP_SESSION && authorization.admissionPredicate
                        && refusal.errorCode === RPC_ERROR_CODES.FORBIDDEN && !authorization.failureCause) {
                        return await deny(authorization.admissionPredicate, refusal);
                    }
                    return await respond(request, refusal);
                }
                if (authorization.machineAdmission) machineAdmission = { success: true, data: authorization.machineAdmission };
                workspaceSyncPrivateExecution = authorization.workspaceSyncPrivateExecution;
                directWorkspaceRequester = authorization.directWorkspaceRequester;
                ownerShareUnlisted = authorization.ownerShareUnlisted;
            }
            nextPhase('input_binding');
            // Session handlers validate the relay's actor themselves and need
            // not install a manager admission callback. Attribute its parsed
            // stamp without treating the presence of authorization as denial.
            const sessionAuthorization = sessionDecisionAuthorization;
            diagnostic.callerClass = machineAdmission?.success
                ? machineAdmission.data.actorAccountId === machineAdmission.data.custodianAccountId ? 'machine_custodian' : 'machine_guest'
                : isServerOriginRequest ? 'server_origin'
                    : sessionAuthorization?.sessionId === this.scopePrefix ? 'session' : 'unattributed';

            // Home relays joint target routing only from D's own socket with D's installation signature, and
            // only to D's physical parent. D compared its Open at this ingress before forwarding, so the parent
            // consumes that decision, including for an encrypted Open only D can open.
            const forwardedByOpenMachine = workspaceSyncTargetRouting?.success
                && workspaceSyncTargetRouting.data.targetMachineId !== this.scopePrefix;
            if (parsedInputAuthorization?.success && parsedInputAuthorization.data.binding.actionId === 'projects.open'
                && (machineInputAuthorizationMatchesRequest && targetMethod === RPC_METHODS.PROJECTS_OPEN
                    || writerTargetInputAuthorizationMatchesRequest && !forwardedByOpenMachine && workspaceSyncSourceWriterTargetRouting?.success
                        && workspaceSyncSourceWriterTargetRouting.data.target.phase !== 'release')) {
                // Only D can open its original protected Project input. P1/P2
                // retain the exact envelope and D's packet, never D's key. Any other
                // receiver of D's writer-target call cannot bind the Open to this
                // Machine below, so it refuses rather than skipping the comparison.
                const authorization = parsedInputAuthorization.data;
                const binding = authorization.binding;
                const sourcePacket = workspaceSyncSourceWriterTargetRouting?.success
                    ? workspaceSyncSourceWriterTargetRouting.data.source : undefined;
                const retainedEnvelope = sourcePacket?.originalActionEnvelope ?? (originalActionEnvelope?.success ? originalActionEnvelope.data : undefined);
                const parsedEnvelope = ExternalActionRequestEnvelopeSchema.safeParse(retainedEnvelope ?? { v: 1,
                    requestId: binding.requestId, target: binding.target, input: decryptedParams });
                if (!parsedEnvelope.success) {
                    return await deny('project_envelope');
                }
                const envelope = parsedEnvelope.data;
                let originalInput: unknown = envelope.v === 1 ? envelope.input : undefined;
                if (envelope.v === 2 && authorization.invocationTransportKey) {
                    if (source !== 'authenticated_home_socket' || this.scopePrefix !== binding.machineId || !machineAdmission?.success
                        || machineAdmission.data.installationId !== binding.installationId) return await deny('project_envelope');
                    const admitted = retainVerifiedExternalActionRequester({ authorization, isCurrent: async () => !controller.signal.aborted });
                    originalInput = await readReviewedExternalActionInput({ authorization: admitted, envelope, signal: controller.signal });
                } else if (envelope.v === 2) {
                    const encryption = await this.resolveExternalActionEncryption?.(controller.signal, authorization).catch(() => null);
                    if (encryption?.serverIdentityId === binding.serverIdentityId) {
                        originalInput = openExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, envelope, material: encryption.material, binding: {
                            serverIdentityId: binding.serverIdentityId, accountId: binding.accountId,
                            actionId: binding.actionId, requestId: binding.requestId, target: binding.target,
                            ...('authentication' in binding ? { authentication: {
                                kind: binding.authentication.kind, tokenEpoch: binding.authentication.tokenEpoch,
                            } } : { credentialId: binding.credentialId }),
                        } })?.input;
                    }
                }
                const opened = OpenProjectInputV1Schema.safeParse(originalInput);
                const targetPrepare = targetMethod === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE
                    ? WorkspaceSyncTargetBootstrapPrepareV1Schema.safeParse(decryptedParams) : undefined;
                const body = sourcePacket ? undefined : OpenProjectInputV1Schema.safeParse(decryptedParams);
                const matches = isExternalActionAuthorizationBoundToEnvelope(binding,
                    { actionId: 'projects.open', machineId: this.scopePrefix, envelope }) && opened.success
                    && (sourcePacket && workspaceSyncSourceWriterTargetRouting?.success
                        ? doesWorkspaceSyncProjectSourceRequestMatchRouting(opened.data, authorization, sourcePacket)
                            && opened.data.materialization.kind === 'sync'
                            && opened.data.materialization.targetPath === workspaceSyncSourceWriterTargetRouting.data.target.targetRootPath
                            // The SOURCE writer names the definition; D's signed Open names the choice.
                            && (!targetPrepare || targetPrepare.success && doesWorkspaceSyncTargetPrepareMatchAdmittedAction(
                                targetPrepare.data, opened.data.materialization.workspaceAction))
                        : body?.success && isDeepStrictEqual(opened.data, body.data));
                if (!matches || controller.signal.aborted) {
                    return await deny(controller.signal.aborted ? 'request_cancelled' : 'project_input_binding');
                }
            }

            let admittedTargetRouting = workspaceSyncTargetRouting?.success ? workspaceSyncTargetRouting.data : undefined;
            const admittedWriterTarget = workspaceSyncSourceWriterTargetRouting?.success
                ? workspaceSyncSourceWriterTargetRouting.data : undefined;
            if (!admittedTargetRouting && writerTargetInputAuthorizationMatchesRequest
                && admittedWriterTarget?.source.sourceContext && machineAdmission?.success
                && this.scopePrefix !== admittedWriterTarget.target.targetMachineId) {
                // Home has independently admitted D and this installed receiver. Keep the
                // original caller ceiling; the target owner must still prove D maps to this
                // physical Machine/root through its current native bind before any effect.
                admittedTargetRouting = WorkspaceSyncTargetRoutingV1Schema.parse({ ...admittedWriterTarget.target,
                    targetContext: { ...admittedWriterTarget.source.sourceContext, machineAdmission: machineAdmission.data } });
            }

            if (sourceInputAuthorizationMatchesRequest && parsedInputAuthorization?.success) {
                // Home has verified this installation and the original admission. Bind the decrypted
                // body before retaining the requester's root.
                const matchesRouting = isFiniteSource ? doesWorkspaceSyncFinitePrepareRequestMatchRouting
                    : doesWorkspaceSyncProjectSourceRequestMatchRouting;
                if (!workspaceSyncSourceRouting?.success
                    || !matchesRouting(decryptedParams, parsedInputAuthorization.data, workspaceSyncSourceRouting.data)) {
                    return await deny('workspace_source_body');
                }
            }

            let callerInputAuthorization = parsedInputAuthorization?.success ? parsedInputAuthorization.data : undefined;
            let retainedCheckoutTeardown: RpcHandlerContext['retainedCheckoutTeardown'];
            let requesterInvocation: import('@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1').ExternalActionRequesterInvocationV1 | undefined;
            const decryptedDeploymentChild = callerInputAuthorization && targetMethod === RPC_METHODS.DAEMON_DEPLOYMENT_CHILD
                ? readDeploymentChildRpcV1({ deploymentChildRoot: callerInputAuthorization.binding.deploymentChildRoot, rootActionId: callerInputAuthorization.binding.actionId,
                    rootPreparationAdmission: callerInputAuthorization.binding.deploymentPreparationAdmission,
                    reviewedChild: workspaceSyncSourceExecution?.success ? workspaceSyncSourceExecution.data.externalActionExecution.reviewedChild : undefined,
                    effectActionId: workspaceSyncSourceExecution?.success ? workspaceSyncSourceExecution.data.externalActionExecution.effectActionId : '',
                    method: targetMethod, params: decryptedParams }) : null;
            if (targetMethod === RPC_METHODS.DAEMON_DEPLOYMENT_CHILD
                && (!decryptedDeploymentChild || !serviceMoveChild || !workspaceSyncSourceExecution?.success
                    || !machineAdmission?.success || decryptedDeploymentChild.machineId !== this.scopePrefix
                    || decryptedDeploymentChild.installationId !== machineAdmission.data.installationId
                    || !sameStrictJsonValue(projectDeploymentChildRoutingV1(decryptedDeploymentChild),
                        workspaceSyncSourceExecution.data.externalActionExecution.deploymentChildRouting))) {
                return await deny('deployment_child_routing');
            }
            if (machineInputAuthorizationMatchesRequest && callerInputAuthorization?.binding.actionId === 'session.agent.transition') {
                const phase = decryptedParams && typeof decryptedParams === 'object' && !Array.isArray(decryptedParams)
                    ? decryptedParams as Record<string, unknown> : null;
                if (!phase || typeof phase.sessionId !== 'string' || !phase.sessionId.trim()
                    || targetMethod !== RPC_METHODS.STOP_SESSION && phase.type !== 'resume-session') {
                    return await respond(request, { error: RPC_ERROR_MESSAGES.FORBIDDEN, errorCode: RPC_ERROR_CODES.FORBIDDEN });
                }
            }
            if (sessionInputAuthorizationMatchesRequest && sessionTransitionInput && targetMethod === SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION) {
                const phase = decryptedParams && typeof decryptedParams === 'object' && !Array.isArray(decryptedParams)
                    ? decryptedParams as Record<string, unknown> : null;
                if (phase?.serviceId !== 'session.agentTransition' || (phase.action !== 'enforce' && phase.action !== 'clear')) {
                    return await respond(request, { error: RPC_ERROR_MESSAGES.FORBIDDEN, errorCode: RPC_ERROR_CODES.FORBIDDEN });
                }
            }
            if (callerInputAuthorization?.requesterAccountContext && targetMethod === RPC_METHODS.DAEMON_WORKSPACE_SYNC_COMMITTED_COPY_REMOVE
                && writerTargetInputAuthorizationMatchesRequest && admittedWriterTarget?.target.phase === 'remove') {
                const installation = readInstallationIdentityIfExistsSync();
                const removal = WorkspaceSyncCommittedCopyTargetV1Schema.safeParse(decryptedParams);
                const admitted = installation && removal.success && await withInstallationXWing({ installationId: installation.installationId,
                    installationPrivateKey: decodeBase64(installation.privateKey, 'base64url') }, installationXWing => openRetainedCheckoutTeardownV1({
                    authorization: callerInputAuthorization!, routing: admittedWriterTarget!, request: removal.data,
                    machineId: this.scopePrefix, installationId: installation.installationId, installationXWing }));
                if (!admitted || controller.signal.aborted) return await deny('requester_account_binding');
                retainedCheckoutTeardown = admitted;
            } else if (callerInputAuthorization?.requesterAccountContext && !deploymentArchiveChild) {
                const finitePreparation = isFiniteSource && sourceInputAuthorizationMatchesRequest;
                if ((!serviceMoveChild && !machineInputAuthorizationMatchesRequest && !sessionInputAuthorizationMatchesRequest && !finitePreparation) || !this.prepareRequesterAccountContext
                    || controller.signal.aborted) {
                    return await deny('requester_account_admission');
                }
                const installation = finitePreparation || serviceMoveChild ? readInstallationIdentityIfExistsSync() : null;
                const preparationRequest = finitePreparation ? WorkspaceSyncPrepareBetweenRequestV1Schema.safeParse(decryptedParams) : null;
                if (finitePreparation && (!installation || !preparationRequest?.success)) return await deny('requester_account_admission');
                const signedSessionRequest = source === 'authenticated_home_socket' && sessionInputAuthorizationMatchesRequest;
                const retainSessionRunRequester = signedSessionRequest
                    && (targetMethod === SESSION_RPC_METHODS.EXECUTION_RUN_START || targetMethod === SESSION_RPC_METHODS.SIDE_QUESTION_START_V1);
                const { accountId, serverIdentityId } = callerInputAuthorization.binding;
                // A protected runner never holds the key to its requester's Settings, so it can't open their
                // Account for any signed Session Action. Its daemon answers the facts those handlers read.
                const protectedRequester = signedSessionRequest && this.protectedSessionRequester?.accountId === accountId
                    && this.protectedSessionRequester.homeServerIdentityId === serverIdentityId;
                const method = this.readUnprefixedMethod(request.method);
                const openProtectedInvocation = async () => {
                    const hostInstallation = readInstallationIdentityIfExistsSync();
                    if (!hostInstallation || !this.localMachineId || !callerInputAuthorization) return null;
                    const opened = await openInstalledRequesterAccountContext({ authorization: callerInputAuthorization,
                        machineId: this.localMachineId, installationId: hostInstallation.installationId, serverIdentityId,
                        installationPrivateKey: decodeBase64(hostInstallation.privateKey, 'base64url'),
                        purpose: { kind: 'machine_rpc', method, params: decryptedParams } });
                    if (!opened) return null;
                    // This Session's authenticated daemon supplies its admitted Account facts.
                    // Keep the bound invocation and discard the credential carrier at this hop.
                    const { requesterAccountContext: _privateBox, ...authorization } = callerInputAuthorization;
                    return { authorization, invocation: opened.invocation };
                };
                nextPhase('requester_preparation');
                const prepared = await timeWebLatencyPhase('machineRpc.requesterPreparation', async () => protectedRequester
                    ? openProtectedInvocation() : this.prepareRequesterAccountContext!({ authorization: callerInputAuthorization!,
                    purpose: finitePreparation && installation && preparationRequest?.success
                        ? { kind: 'workspace_sync_prepare', controller: { machineId: this.scopePrefix, installationId: installation.installationId },
                            request: preparationRequest.data }
                        : { kind: 'machine_rpc', method, params: decryptedParams,
                            ...(serviceMoveChild && workspaceSyncSourceExecution?.success
                                ? { reviewedChild: workspaceSyncSourceExecution.data.externalActionExecution.reviewedChild } : {}),
                            ...(serviceMoveChild && !sessionAgentReadinessChild && installation ? { recipient: { machineId: this.scopePrefix, installationId: installation.installationId } } : {}) },
                    // The exact signed child/SOURCE request was admitted above.
                    // Private preparation shares its local cancellation lifetime.
                    ...(serviceMoveChild ? { verifyServiceMoveChildCurrent: async () => !controller.signal.aborted } : {}),
                    ...(workspaceSyncSourceExecution?.success && (decryptedDeploymentChild
                        || serviceMoveChild && childFamily === 'backup_receiver_setup' && targetMethod === BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply.action)
                        ? { deploymentChildExecution: workspaceSyncSourceExecution.data } : {}),
                    ...(finitePreparation ? { verifyWorkspaceSyncPrepareCurrent: async () => !controller.signal.aborted } : {}),
                    ...(machineAdmission?.success ? { receivingAdmission: machineAdmission.data } : {}),
                    signal: controller.signal }));
                nextPhase('input_binding');
                if (!prepared) {
                    return await deny('requester_account_preparation');
                }
                disposeRequesterAccountContext = 'dispose' in prepared ? prepared.dispose : undefined;
                if (controller.signal.aborted || prepared.authorization.token !== callerInputAuthorization.token
                    || !isDeepStrictEqual(prepared.authorization.binding, callerInputAuthorization.binding)) {
                    return await deny('requester_account_binding');
                }
                // The authenticated Home admitted the exact signed Run input.
                // Preserve that root for the Agent launch after opening its Account ports.
                callerInputAuthorization = retainSessionRunRequester
                    ? retainVerifiedExternalActionRequester({ authorization: prepared.authorization, isCurrent: async () => !controller.signal.aborted })
                    : prepared.authorization;
                requesterInvocation = prepared.invocation;
            }

            let homeVerifiedDeploymentChild: RpcHandlerContext['homeVerifiedDeploymentChild'];
            if (serviceMoveChild && childFamily !== null && childFamily !== 'service_move') {
                if (!callerInputAuthorization || !originalActionEnvelope?.success || !workspaceSyncSourceExecution?.success) {
                    return await deny('caller_input_authorization');
                }
                const deploymentChild = decryptedDeploymentChild;
                if (deploymentChild && (deploymentChild.machineId !== this.scopePrefix
                    || !machineAdmission?.success || deploymentChild.installationId !== machineAdmission.data.installationId)) {
                    return await deny('caller_input_authorization');
                }
                const execution = workspaceSyncSourceExecution.data.externalActionExecution;
                const requester = readRequesterAccountActionContext(callerInputAuthorization);
                const currentness = requester?.accountEncryptionCurrentness;
                if (deploymentChild && requester && currentness && requiresDeploymentChildSourceProof({
                    binding: callerInputAuthorization.binding, child: deploymentChild,
                    ...(machineAdmission?.success ? { receivingCustodianAccountId: machineAdmission.data.custodianAccountId } : {}),
                }) && usesRecipientSealedExternalActionTransportV2({ foreignCustodian: true, accountEncryptionMode: currentness.mode })) {
                    // Home verified the source's inner request id and signature. The
                    // receiving socket uses a separate relay id for cancellation.
                    // A root from the person's own computer is sealed with their Account key, in the Account's own frame.
                    const ownRoot = callerInputAuthorization.binding.accountId === callerInputAuthorization.binding.custodianAccountId;
                    if (source !== 'authenticated_home_socket' || !await requester.isCurrent()
                        || originalActionEnvelope.data.v !== 2 || !isExternalActionInvocationTransportFrameV2(originalActionEnvelope.data.payload.c)
                            && !(ownRoot && isExternalActionInvocationTransportFrameV2(originalActionEnvelope.data.payload.c, 'current'))
                        || execution.authorization.invocationTransportKey || callerInputAuthorization.invocationTransportKey
                        || !isExternalActionAuthorizationBoundToEnvelope(callerInputAuthorization.binding, {
                            actionId: callerInputAuthorization.binding.actionId, machineId: callerInputAuthorization.binding.machineId,
                            envelope: originalActionEnvelope.data,
                        })) return await deny('caller_input_authorization');
                    const binding = callerInputAuthorization.binding;
                    if (binding.actionId === 'deployments.environments.create' && deploymentChild.actionId === 'deployments.deploy') {
                        const derived = execution.reviewedChild ? doesDeploymentChildInputMatchRootV1({
                            rootActionId: binding.actionId, rootInput: undefined, child: deploymentChild, rootBinding: binding,
                            rootReviewedChildPlan: binding.deploymentReviewedChildPlan, rootPreparationAdmission: binding.deploymentPreparationAdmission,
                            reviewedChild: execution.reviewedChild,
                        }) : (deploymentChild.kind === 'prepare' || deploymentChild.kind === 'review')
                            && deploymentChild.input.serverId === binding.serverIdentityId
                            && deploymentChild.input.requestKey === binding.requestId;
                        if (!derived) return await deny('caller_input_authorization');
                    }
                    homeVerifiedDeploymentChild = deploymentChild;
                } else if (!await isReviewedMachineRpcChild(childFamily, { authorization: callerInputAuthorization,
                    envelope: originalActionEnvelope.data, signal: controller.signal,
                    actionId: childFamily === 'deployment' && deploymentChild ? deploymentChild.actionId : execution.effectActionId,
                    machineId: this.scopePrefix, params: decryptedParams, method: targetMethod,
                    target: execution.target, reviewedChild: execution.reviewedChild })) {
                    return await deny('caller_input_authorization');
                }
            }

            // Call the handler
            nextPhase('handler');
            diagnostic.admissionPredicate = 'handler_admission';
            if (diagnostic.transportCorrelated) this.completionLogger('[RPC] Request admitted', {
                method: diagnostic.method, requestId: diagnostic.requestId, callerClass: diagnostic.callerClass,
            });
            handlerExecutionId = this.beginHandlerExecution(
                this.readUnprefixedMethod(request.method),
            );
            if (request.continuation === true && privateMethod === RPC_METHODS.DAEMON_WORKSPACE_SYNC_COMMITTED_COPY_REMOVE) {
                const returnTo = SocketRpcContinuationReturnV1Schema.safeParse(request.continuationReturn);
                const socket = this.socket;
                if (!returnTo.success || !socket || !requestId) throw Object.assign(new Error('Original removal operation transport is unavailable'),
                    { code: 'project_setup_operation_unavailable' });
                let onRequest: SocketRpcContinuationHandler = async () => { throw new Error('Operation continuation is not ready'); };
                operationContinuation = createSocketRpcContinuation({ socket, requestId, method: request.method,
                    content: rpcContent, returnTo: returnTo.data, signal: controller.signal,
                    onRequest: (value, call) => onRequest(value, call) });
                remoteOperation = await openWorkspaceSyncTargetOperationContinuation(operationContinuation, controller.signal,
                    handler => { onRequest = handler; }, () => controller.abort(new Error('RPC operation Stop requested')));
                localActionContext = { ...localActionContext, ...remoteOperation };
            }
            if (request.continuation === true && privateMethod === RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3) {
                // The issuing App's own request carries the captured pair back; no other caller answers it.
                const returnTo = SocketRpcContinuationReturnV1Schema.safeParse(request.continuationReturn);
                if (returnTo.success && this.socket && requestId) {
                    const handback = createSocketRpcContinuation({ socket: this.socket, requestId, method: request.method,
                        content: rpcContent, returnTo: returnTo.data, signal: controller.signal,
                        onRequest: async () => { throw new Error('Handoff handback only sends requests'); } });
                    operationContinuation = handback;
                }
            }
            if (privateMethod === RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW) {
                const returnTo = SocketRpcContinuationReturnV1Schema.safeParse(request.continuationReturn);
                if (request.continuation !== true || !returnTo.success || !this.socket || !requestId) return await deny('machine_admission');
                operationContinuation = createSocketRpcContinuation({ socket: this.socket, requestId, method: request.method,
                    content: { mode: 'plain' }, returnTo: returnTo.data, signal: controller.signal,
                    onRequest: async () => { throw new Error('Host Resource watch only sends updates'); } });
            }
            if (request.continuation === true && (privateMethod === RPC_METHODS.DAEMON_AGENTS_INSTALL_READ
                || (privateMethod === RPC_METHODS.DAEMON_INFERENCE_MODELS_STATUS && request.modelInventoryAccessObserved === true))) {
                const returnTo = SocketRpcContinuationReturnV1Schema.safeParse(request.continuationReturn);
                if (source !== 'authenticated_home_socket' || !machineAdmission?.success || !returnTo.success || !this.socket || !requestId) {
                    return await deny('machine_admission');
                }
                operationContinuation = createSocketRpcContinuation({ socket: this.socket, requestId, method: request.method,
                    content: rpcContent, returnTo: returnTo.data, signal: controller.signal,
                    onRequest: async () => { throw new Error('Machine observation only sends updates'); } });
            }
            if (privateMethod === RPC_METHODS.DAEMON_CONNECTED_SERVICE_POOL_SELECTION_GET_BATCH_V1) {
                if (source !== 'authenticated_home_socket' || !machineAdmission?.success) return await deny('machine_admission');
                // A retained capability can outlive a Home rollback. Report method absence before
                // executing the handler when that Home cannot deliver the continuation handshake.
                if (request.continuationReturn === undefined) {
                    return await respond(request, { error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND });
                }
                const returnTo = SocketRpcContinuationReturnV1Schema.safeParse(request.continuationReturn);
                if (request.continuation !== true || !returnTo.success || !this.socket || !requestId) return await deny('machine_admission');
                operationContinuation = createSocketRpcContinuation({ socket: this.socket, requestId, method: request.method,
                    content: rpcContent, returnTo: returnTo.data, signal: controller.signal,
                    onRequest: async () => { throw new Error('Pool selection only sends results'); } });
            }
            const projectOpenRequestId = source === 'authenticated_home_socket'
                && targetMethod === RPC_METHODS.PROJECTS_OPEN && machineAdmission?.success
                && request.projectOpenRequestId !== undefined
                ? SocketRpcRequestIdSchema.safeParse(request.projectOpenRequestId) : null;
            const verifyMachineAdmissionCurrent = async () => !controller.signal.aborted;
            if (source === 'authenticated_home_socket' && machineAdmission?.success
                && (targetMethod === MACHINE_SETUP_APPLY_ACTION_ID_V1 || targetMethod === MACHINE_REACHABILITY_CONFIGURE_ACTION_ID_V1
                    || callerInputAuthorization?.binding.actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1
                    || callerInputAuthorization?.binding.actionId === MACHINE_REACHABILITY_CONFIGURE_ACTION_ID_V1)) {
                this.machineAdmissionSignals.set(verifyMachineAdmissionCurrent, controller.signal);
            }
            const actingAccountId = source === 'authenticated_home_socket'
                && this.scopeKind === 'session'
                && request.method === `${this.scopePrefix}:${SESSION_RPC_METHODS.SESSION_GOAL_SET}`
                && request.authorization?.kind === 'session.write'
                && request.authorization.sessionId === this.scopePrefix
                && typeof request.actingAccountId === 'string' && request.actingAccountId.length > 0
                ? request.actingAccountId : undefined;
            const handlerContext: RpcHandlerContext = Object.freeze({
                ...(actingAccountId ? { actingAccountId } : {}),
                ...(source === 'local_session_channel' ? { verifiedLocalPeer: true as const } : {}),
                ...(source === 'authenticated_home_socket' && isRawSessionSpawnRpcMethodV1(targetMethod)
                    ? { authenticatedHomeSocket: true as const } : {}),
                ...(localActionContext ? { localActionContext } : {}),
                ...(retainedCheckoutTeardown ? { retainedCheckoutTeardown } : {}),
                ...(workspaceSyncPrivateExecution ? { workspaceSyncPrivateExecution } : {}),
                ...(directWorkspaceRequester ? { directWorkspaceRequester } : {}),
                ...(ownerShareUnlisted ? { ownerShareUnlisted } : {}),
                // The same codec choice as encodeResponse for this call, fixed at admission.
                contentMode: this.isServerOriginRequest(request) || this.isContentFreeRequest(request)
                    ? 'plain' : source === 'local_session_channel' ? admittedContent.mode : rpcContent.mode,
                ...(rpcContent.mode === 'e2ee' && this.isContentFreeRequest(request) ? { withoutMachineKey: true as const } : {}),
                ...(sessionBrowserContent ? { sessionBrowserContent } : {}),
                signal: controller.signal,
                ...(privateMethod === RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW && operationContinuation
                    ? { sendHostResourceWatchFrame: operationContinuation.call } : {}),
                ...(privateMethod === RPC_METHODS.DAEMON_AGENTS_INSTALL_READ && operationContinuation
                    ? { sendAgentInstallJobUpdate: operationContinuation.call } : {}),
                ...(privateMethod === RPC_METHODS.DAEMON_INFERENCE_MODELS_STATUS && operationContinuation
                    ? { sendModelInventoryUpdate: operationContinuation.call } : {}),
                ...(privateMethod === RPC_METHODS.DAEMON_CONNECTED_SERVICE_POOL_SELECTION_GET_BATCH_V1 && operationContinuation
                    ? { sendPoolSelectionResult: operationContinuation.call } : {}),
                ...(privateMethod === RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3 && operationContinuation ? {
                    settleHandoffWorkspaceEndpoints: async (value: unknown) =>
                        SessionHandoffWorkspaceEndpointsSettledV1Schema.parse(await operationContinuation!.call(value)),
                } : {}),
                reportSessionEffect: (effect: NonNullable<RpcHandlerActiveExecution['sessionEffect']>) => this.reportSessionEffect(handlerExecutionId, effect),
                reportOperationDiagnostics: (operation: RpcOperationDiagnostics) => this.reportOperationDiagnostics(diagnostic, operation),
                requestStartedAtMs,
                ...(deadlineAtMs === null ? {} : { deadlineAtMs }),
                reportAdmissionDenial: (predicate: RpcAdmissionPredicate) => this.reportAdmissionDenial(diagnostic, predicate),
                callerAuthority: requesterInvocation?.authority === 'account_automation' ? 'account_automation'
                    : request.callerAuthority === 'present_user' ? request.callerAuthority : 'account_automation',
                ...(sessionActionOrigin?.success ? { sessionActionOrigin: sessionActionOrigin.data } : {}),
                ...(workspaceSyncSourceRouting?.success ? { workspaceSyncSourceRouting: workspaceSyncSourceRouting.data } : {}),
                ...(workspaceSyncSourceExecution?.success ? { workspaceSyncSourceExecution: workspaceSyncSourceExecution.data } : {}),
                ...(homeVerifiedDeploymentChild ? { homeVerifiedDeploymentChild } : {}),
                ...(originalActionEnvelope?.success && (serviceMoveChild || machineInputAuthorizationMatchesRequest)
                    ? { originalActionEnvelope: originalActionEnvelope.data } : {}),
                ...(admittedTargetRouting ? { workspaceSyncTargetRouting: admittedTargetRouting } : {}),
                ...(workspaceSyncSourceWriterTargetRouting?.success ? { workspaceSyncSourceWriterTargetRouting: workspaceSyncSourceWriterTargetRouting.data } : {}),
                ...(workspaceSyncSeedRouting?.success ? { workspaceSyncSeedRouting: workspaceSyncSeedRouting.data } : {}),
                ...(callerInputAuthorization ? {
                    callerInputAuthorization,
                ...(requesterInvocation?.callerInputConstraints ? { callerInputConstraints: requesterInvocation.callerInputConstraints }
                  : 'grant' in callerInputAuthorization.binding ? {
                    callerInputConstraints: {
                        models: callerInputAuthorization.binding.grant.models,
                        permissionModes: callerInputAuthorization.binding.grant.permissionModes,
                    },
                    } : {}),
                } : parsedConstraints?.success ? { callerInputConstraints: parsedConstraints.data } : {}),
                ...(requestId ? { transportRequestId: requestId } : {}),
                ...(projectOpenRequestId?.success ? { projectOpenRequestId: projectOpenRequestId.data } : {}),
                ...(request.authorization ? { authorization: request.authorization } : {}),
                ...(requesterApprovalDecision ? { requesterApprovalDecision } : {}),
                // Finite managed-installation requests have no Machine receipt.
                // Both forms were admitted above; finite work retains only local cancellation.
                ...(machineAdmission?.success || isServerOriginRequest && serverOriginFamily?.bindsManagedInstallation ? {
                    ...(machineAdmission?.success ? { machineAdmission: machineAdmission.data } : {}),
                    verifyMachineAdmissionCurrent,
                } : {}),
            });
            const result = serviceMoveChild && childFamily === 'service_move'
                ? await invokeReviewedServiceMoveChild({ method: targetMethod, params: decryptedParams, context: handlerContext,
                    execute: context => Promise.resolve(handler(decryptedParams, context)) })
                : serviceMoveChild && childFamily === 'session_project_files_source' && machineAdmission?.success
                    && workspaceSyncSourceExecution?.success && workspaceSyncSourceExecution.data.externalActionExecution.reviewedChild
                ? await invokeHostAdmittedSignedReviewedChildV1({
                    context: { signal: controller.signal },
                    child: {
                        ...workspaceSyncSourceExecution.data.externalActionExecution.reviewedChild,
                        input: projectNativeJsonValueForTransport(decryptedParams),
                    },
                    receivingAdmission: machineAdmission.data,
                    execute: async (_input, issued) => await handler(decryptedParams, {
                        ...handlerContext,
                        reviewedChildActionContext: issued,
                    }),
                })
                : await handler(decryptedParams, handlerContext);
            await remoteOperation?.flushOperationUpdates();

            // Encrypt and return the response
            nextPhase('response');
            const acknowledgement = confidential || managedWebhook ? null : this.projectAcknowledgement(
                request,
                decryptedParams,
                result,
                diagnostic,
            );
            const response = await respond(request, result, acknowledgement);
            return response;
        } catch (error) {
            const failedPhase = phase;
            nextPhase('response');
            const causeCode = error instanceof Error && error.cause ? readOutcomeCode(error.cause, true) : 'unclassified_error';
            // An abort signals the handler. Only an abort rejection settles it as cancellation.
            const { aborted, reason } = controller.signal;
            const cancelled = aborted && (error === reason || (error instanceof Error && readRpcErrorCode(error) === undefined
                && (error.cause === reason || error.name === 'AbortError' || ('code' in error && error.code === 'ERR_CANCELED'))));
            const settledError = cancelled ? reason : error;
            diagnostic.failure = { failedPhase, cancelled,
                ...(['RPC_REQUEST_TIMEOUT', 'ERR_CANCELED', 'ECONNABORTED', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT']
                    .includes(causeCode) ? { causeCode } : {}),
                ...diagnostic.failure,
                phaseDurationsMs: { ...phaseDurationsMs, ...diagnostic.failure?.phaseDurationsMs } };
            if (managedWebhook) {
                return await respond(request, { kind: 'unavailable', code: 'target_unavailable' });
            }
            if (confidential) {
                return await respond(request, { error: 'confidential_continuation_failed', errorCode: 'confidential_continuation_failed' });
            }
            const rpcErrorCode = readRpcErrorCode(settledError);
            if (rpcContent.mode === 'e2ee' && callId === null) {
                // Content acquisition can fail before an encrypted request is opened.
                // Its only valid reply is a typed refusal without private resolver details.
                return await respond(request, { error: 'RPC encryption material is unavailable',
                    errorCode: rpcErrorCode ?? RPC_ERROR_CODES.UPDATE_REQUIRED });
            }
            const capabilityDetails = readCapabilityFailureDiagnostic(diagnostic.method, error);
            const finiteDetails = readFiniteCommandFailureDetailsV1(rpcErrorCode,
                error && typeof error === 'object' && 'details' in error ? error.details : undefined);
            const pluginError = isPluginError(error) ? error : null;
            const forwardedCause = ActionFailureCauseV1Schema.safeParse(
                pluginError?.data.failureCause
                    ?? (error && typeof error === 'object' && 'failureCause' in error ? error.failureCause : undefined),
            );
            const errorResponse = {
                error: redactBugReportSensitiveText(capabilityDetails ? readOutcomeCode(error, true)
                    : settledError instanceof Error ? settledError.message : 'Unknown error'),
                ...(rpcErrorCode ? { errorCode: rpcErrorCode } : {}),
                ...(error && typeof error === 'object' && 'requestId' in error && typeof error.requestId === 'string'
                    ? { requestId: error.requestId } : {}),
                ...(error && typeof error === 'object' && 'effectAttempted' in error && typeof error.effectAttempted === 'boolean'
                    ? { effectAttempted: error.effectAttempted } : {}),
                ...(capabilityDetails || finiteDetails ? { details: capabilityDetails ?? finiteDetails } : {}),
                failureCause: forwardedCause.success ? forwardedCause.data : projectActionFailureCauseV1(settledError, 'rpc.handler'),
            };
            const outcomeCode = readOutcomeCode(settledError, true);
            const response = await respond(request, pluginError ? {
                name: 'PluginError', code: pluginError.code, message: errorResponse.error,
                retryable: pluginError.retryable, failureCause: errorResponse.failureCause,
            } satisfies PluginErrorContractData : errorResponse);
            diagnostic.capabilityFailure = capabilityDetails;
            // Native OS/process codes and cancellation are diagnostic facts;
            // preserve them before the existing transport projection drops them.
            diagnostic.outcomeCode = outcomeCode;
            return response;
        } finally {
            operationContinuation?.dispose();
            nextPhase('requester_cleanup');
            await timeWebLatencyPhase('machineRpc.requesterCleanup', () => disposeRequesterAccountContext?.());
            nextPhase('complete');
            if (handlerExecutionId !== null) {
                this.activeHandlerExecutions.delete(handlerExecutionId);
            }
            if (timeout) clearTimeout(timeout);
            this.activeTransportRequestControllers.delete(controller);
            if (requestId && this.activeTransportRequestControllersByRequestId.get(requestId) === controller) {
                this.activeTransportRequestControllersByRequestId.delete(requestId);
            }
            if (countedInFlight) this.finishInFlightRequest(receivingMethod);
        }
    }

    /**
     * Invoke a registered handler in-process (no encryption/decryption).
     *
     * This is intended for internal control-plane surfaces (e.g. MCP tools) that
     * must delegate to the same handler implementations as session RPC.
     */
    async invokeLocal(method: string, params: unknown, options?: Readonly<{
        signal?: AbortSignal;
        localActionContext?: import('./types').RpcLocalActionContext;
        verifiedPeerAuthority?: 'present_user' | 'account_automation';
        /** Installed ingress result for this exact invocation; only its host-private authority reaches the handler. */
        admissionResult?: Extract<RpcAuthorizationResult, { ok: true }>;
        /** Installed host forwards an already-admitted requester; input never supplies authority. */
        rpcContext?: Pick<RpcHandlerContext, 'machineAdmission' | 'verifyMachineAdmissionCurrent' | 'callerInputAuthorization'
            | 'callerAuthority' | 'callerInputConstraints' | 'sessionActionOrigin' | 'originalActionEnvelope'
            | 'followHostResource' | 'requesterSessionBootstrap' | 'localActionContext' | 'workspaceSyncSourceWriterTargetRouting'
            | 'retainedCheckoutTeardown' | 'sessionProjectOpenRows' | 'verifiedLocalPeer'>;
    }>): Promise<unknown> {
        return await this.invokeLocalHandler(method, params, this.handlers.get(this.getPrefixedMethod(method)), options);
    }

    /** Retain an owning lifecycle's local handler while sharing RPC admission, diagnostics and idle draining. */
    async invokeLocalHandler(
        method: string,
        params: unknown,
        handler: RpcHandler<unknown, unknown> | undefined,
        options?: Parameters<RpcHandlerManager['invokeLocal']>[2],
    ): Promise<unknown> {
        const prefixedMethod = this.getPrefixedMethod(method);
        const requestStartedAtMs = Date.now();
        // In-process admission fixes the content mode at invocation, like a dispatched call.
        const admittedContentMode = this.rpcContent === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED ? undefined : this.rpcContent?.mode;
        const callerInputConstraints = options?.rpcContext?.callerInputConstraints
            ?? options?.localActionContext?.callerInputConstraints;
        // Admission and the native handler consume the same host-private authority.
        const callerAuthority = options?.localActionContext?.authority === 'account_automation'
            || options?.localActionContext?.actionCaller?.kind === 'session' ? 'account_automation'
            : options?.rpcContext?.callerAuthority ?? options?.verifiedPeerAuthority ?? options?.localActionContext?.authority;
        return this.observeRequest(prefixedMethod, undefined, async diagnostic => {
            diagnostic.admissionPredicate = 'handler_admission';
            diagnostic.workspaceSyncProof = readWorkspaceSyncProofDiagnostic(diagnostic.method, params);
            if (!handler) {
                return this.unregisteredMethodResult(method);
            }
            const signal = options?.signal ?? new AbortController().signal;
            const localRequester = options?.rpcContext !== undefined
                || options?.localActionContext?.authority === 'account_automation'
                || options?.localActionContext?.actionCaller?.kind === 'session'
                || options?.verifiedPeerAuthority === 'account_automation';
            let directWorkspaceRequester = options?.admissionResult?.directWorkspaceRequester;
            let localSessionAuthorization = options?.admissionResult?.localSessionAuthorization;
            // Admission may lower the role the caller arrived with; the handler reads what was admitted.
            let machineAdmission = options?.admissionResult?.machineAdmission ?? options?.rpcContext?.machineAdmission;
            if ((localRequester || this.scopeKind === 'session')
                && resolveMachineRpcRoutePolicy(method).requesterExecutionIsolationRequired === true) {
                // A fresh Action's local delegation is not an owner-person default.
                // Re-enter the installed receiving owner unless this exact direct
                // invocation already completed its admission at that owner.
                // Closed host calls with no requester keep their own authority.
                if ((!options?.rpcContext && this.scopeKind !== 'session') || !this.authorizeRequest) {
                    const errorCode = 'agent_isolation_unavailable';
                    return {
                        errorCode,
                        error: 'Requester execution admission is unavailable. Update or restart the controller daemon and retry through authenticated Machine ingress.',
                        failureCause: projectActionFailureCauseV1({ code: errorCode }, 'rpc.admission.local_requester_unavailable',
                            { allowUnknownErrorCode: true }),
                        effectAttempted: false,
                    };
                }
                const authorization = options?.admissionResult ?? await this.authorizeRequest({ method: prefixedMethod, params,
                    machineAdmission: options?.rpcContext?.machineAdmission,
                    verifyMachineAdmissionCurrent: options?.rpcContext?.verifyMachineAdmissionCurrent,
                    callerAuthority,
                    callerInputAuthorization: options?.rpcContext?.callerInputAuthorization,
                    sessionActionOrigin: options?.rpcContext?.sessionActionOrigin,
                    localActionContext: options?.localActionContext,
                    inheritedLocalActionContext: options?.rpcContext?.localActionContext,
                    requesterSessionBootstrap: options?.rpcContext?.requesterSessionBootstrap,
                    signal,
                });
                signal.throwIfAborted();
                if (!authorization.ok) return { error: authorization.error,
                    ...(authorization.errorCode ? { errorCode: authorization.errorCode } : {}),
                    ...(authorization.failureCause ? { failureCause: authorization.failureCause } : {}), effectAttempted: false };
                directWorkspaceRequester = authorization.directWorkspaceRequester;
                localSessionAuthorization = authorization.localSessionAuthorization;
                machineAdmission = authorization.machineAdmission ?? machineAdmission;
            }
            let countedInFlight = !this.pausedRequestAdmission.has(method);
            if (countedInFlight) this.beginInFlightRequest(method);
            let handlerExecutionId: number | null = null;
            try {
                const pausedAtArrival = this.pausedRequestAdmission.get(method);
                const admissionRevalidation = this.revalidatePausedRequestAdmission(method, signal);
                if (admissionRevalidation) await admissionRevalidation;
                if (!this.pausedRequestAdmission.has(method) && !countedInFlight && !signal.aborted) {
                    this.beginInFlightRequest(method);
                    countedInFlight = true;
                }
                const pausedAdmission = this.pausedRequestAdmission.get(method)
                    ?? (signal.aborted ? pausedAtArrival : undefined);
                if (pausedAdmission) {
                    return { error: 'RPC client temporarily unavailable', errorCode: RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE,
                        ...(pausedAdmission.details === undefined ? {} : { details: pausedAdmission.details }) };
                }
                signal.throwIfAborted();
                handlerExecutionId = this.beginHandlerExecution(method);
                return await handler(params, Object.freeze({
                    ...(options?.admissionResult?.admittedHostWorkflowRequester ? { admittedHostWorkflowRequester: options.admissionResult.admittedHostWorkflowRequester } : {}),
                    ...(directWorkspaceRequester ? { directWorkspaceRequester } : {}),
                    ...(localSessionAuthorization ? { authorization: localSessionAuthorization } : {}),
                    ...(options?.admissionResult?.workspaceSyncPrivateExecution
                        ? { workspaceSyncPrivateExecution: options.admissionResult.workspaceSyncPrivateExecution } : {}),
                    ...(options?.rpcContext ? {
                        machineAdmission,
                        verifyMachineAdmissionCurrent: options.rpcContext.verifyMachineAdmissionCurrent,
                        callerInputAuthorization: options.rpcContext.callerInputAuthorization,
                        sessionActionOrigin: options.rpcContext.sessionActionOrigin,
                        originalActionEnvelope: options.rpcContext.originalActionEnvelope,
                        followHostResource: options.rpcContext.followHostResource,
                        requesterSessionBootstrap: options.rpcContext.requesterSessionBootstrap,
                        ...(options.rpcContext.sessionProjectOpenRows ? {
                            sessionProjectOpenRows: options.rpcContext.sessionProjectOpenRows } : {}),
                        ...(options.rpcContext.workspaceSyncSourceWriterTargetRouting ? {
                            workspaceSyncSourceWriterTargetRouting: options.rpcContext.workspaceSyncSourceWriterTargetRouting } : {}),
                        ...(options.rpcContext.retainedCheckoutTeardown ? {
                            retainedCheckoutTeardown: options.rpcContext.retainedCheckoutTeardown } : {}),
                    } : {}),
                    ...(callerInputConstraints ? { callerInputConstraints } : {}),
                    ...(admittedContentMode ? { contentMode: admittedContentMode } : {}),
                    ...(options?.rpcContext?.verifiedLocalPeer ? { verifiedLocalPeer: true as const } : {}),
                    signal,
                    requestStartedAtMs,
                    reportSessionEffect: (effect: NonNullable<RpcHandlerActiveExecution['sessionEffect']>) => this.reportSessionEffect(handlerExecutionId, effect),
                    reportOperationDiagnostics: (operation: RpcOperationDiagnostics) => this.reportOperationDiagnostics(diagnostic, operation),
                    reportAdmissionDenial: (predicate: RpcAdmissionPredicate) => this.reportAdmissionDenial(diagnostic, predicate),
                    ...(callerAuthority ? { callerAuthority } : {}),
                    ...(options?.localActionContext
                        ? { localActionContext: options.localActionContext }
                        : {}),
                }));
            } finally {
                if (handlerExecutionId !== null) this.activeHandlerExecutions.delete(handlerExecutionId);
                if (countedInFlight) this.finishInFlightRequest(method);
            }
        }, true);
    }

    onSocketConnect(socket: Socket, options?: Readonly<{ offerRegistrationBatch: true }>): void {
        if (this.socket && this.socket !== socket) {
            this.settleRegistrationReadinessWaiters('disconnected');
        }
        this.socket = socket;
        this.initialRegistrationOffer = null;
        this.acknowledgedRegistrationMethods.clear();
        // Rejection policy belongs to the relay admission that produced it.
        // Every connect starts fresh admission, including reuse of the same Socket.
        this.permanentlyRejectedRegistrationMethods.clear();
        if (!this.observedSockets.has(socket)) {
            this.observedSockets.add(socket);
            const onRegistrationError = (error: unknown) => {
                if (this.socket !== socket) return;
                const type = error && typeof error === 'object' && !Array.isArray(error)
                    ? (error as Record<string, unknown>).type
                    : null;
                if (type !== 'register') {
                    return;
                }
                const rejection = error as Record<string, unknown>;
                const method = typeof rejection.method === 'string' && this.handlers.has(rejection.method)
                    ? rejection.method : undefined;
                this.finishLegacyRegistrationOffer(typeof rejection.method === 'string' ? rejection.method : undefined);
                if (method && rejection.retryable === false) {
                    this.permanentlyRejectedRegistrationMethods.add(method);
                }
                // The relay owns rejection policy. Log only its bounded error code
                // and a method we actually registered, never arbitrary response bags.
                const safeErrors = ['Forbidden', 'Invalid method name', 'Machine replaced',
                    'Machine unavailable', 'Internal error', 'client-upgrade-required', RPC_ERROR_MESSAGES.METHOD_NOT_AVAILABLE];
                this.logger('[RPC] [ERROR] Handler registration rejected', {
                    ...(method ? { method } : {}),
                    error: typeof rejection.error === 'string' && safeErrors.includes(rejection.error)
                        ? rejection.error : 'Registration rejected',
                    ...(typeof rejection.retryable === 'boolean' ? { retryable: rejection.retryable } : {}),
                });
                this.onRegistrationError?.(error);
            };
            socket.on(SOCKET_RPC_EVENTS.ERROR, onRegistrationError);
            socket.on(SOCKET_RPC_EVENTS.REGISTERED, (data: unknown) => {
                if (this.socket !== socket) return;
                const method = data && typeof data === 'object' && !Array.isArray(data)
                    ? (data as Record<string, unknown>).method
                    : null;
                if (typeof method !== 'string') return;
                this.finishLegacyRegistrationOffer(method);
                this.acknowledgeRegistrations([method]);
            });
            socket.on(SOCKET_RPC_EVENTS.REGISTERED_BATCH, (data: unknown) => {
                if (this.socket !== socket || !this.initialRegistrationOffer) return;
                const receipt = SocketRpcRegistrationBatchReceiptV1Schema.safeParse(data);
                if (!receipt.success) return;
                this.initialRegistrationOffer = null;
                for (const rejection of receipt.data.rejected) onRegistrationError(rejection);
                this.acknowledgeRegistrations(receipt.data.registered);
            });
            socket.on(SOCKET_RPC_EVENTS.CANCEL, (payload: unknown) => {
                if (this.socket !== socket) {
                    return;
                }
                const parsed = SocketRpcCancellationPayloadSchema.safeParse(payload);
                if (!parsed.success) {
                    return;
                }
                this.cancelTransportRequest(parsed.data.requestId);
            });
        }
        const methods = [...this.handlers.keys()];
        if (options?.offerRegistrationBatch) {
            const [first, ...remaining] = methods.filter(method => this.canPublishHandlerRegistration(socket, method));
            if (first && remaining.length > 0) {
                this.initialRegistrationOffer = { first, remaining };
                socket.emit(SOCKET_RPC_EVENTS.REGISTER, { method: first, batch: { v: 1, remainingMethods: remaining } });
                return;
            }
        }
        for (const method of methods) this.publishHandlerRegistration(method);
    }

    private finishLegacyRegistrationOffer(method?: string): void {
        const offer = this.initialRegistrationOffer;
        if (!offer || (method !== undefined && offer.first !== method)) return;
        this.initialRegistrationOffer = null;
        for (const remaining of offer.remaining) {
            if (this.handlers.has(remaining)) this.publishHandlerRegistration(remaining);
        }
    }

    private acknowledgeRegistrations(methods: readonly string[]): void {
        const acknowledged: { method: string; wasAcknowledged: boolean }[] = [];
        for (const method of methods) {
            if (!this.handlers.has(method)) continue;
            const wasAcknowledged = this.acknowledgedRegistrationMethods.has(method);
            this.acknowledgedRegistrationMethods.add(method);
            this.permanentlyRejectedRegistrationMethods.delete(method);
            acknowledged.push({ method, wasAcknowledged });
        }
        this.settleReadyRegistrationWaiters();
        for (const { method, wasAcknowledged } of acknowledged) {
            this.onRegistrationAcknowledged?.(method);
            if (!wasAcknowledged) this.onHandlerAvailabilityChanged?.(this.readUnprefixedMethod(method));
        }
    }

    /** Caller cancellation for one in-flight transport request, from any ingress that admitted it. */
    cancelTransportRequest(requestId: string): void {
        this.activeTransportRequestControllersByRequestId
            .get(requestId)
            ?.abort(createSocketRpcAbortError());
    }

    /** The admitted native owner can consume one observed transport loss. */
    captureOriginalTransportSignal(ingress: Pick<RpcHandlerContext, 'signal' | 'verifyMachineAdmissionCurrent'>): AbortSignal {
        return (ingress.verifyMachineAdmissionCurrent && this.machineAdmissionSignals.get(ingress.verifyMachineAdmissionCurrent)) ?? ingress.signal;
    }

    retainTransportDisconnect(signal: AbortSignal, retain: (reason: RpcTransportDisconnect, abort: () => void) => boolean): () => void {
        this.retainedTransportDisconnects.set(signal, retain);
        return () => this.retainedTransportDisconnects.delete(signal);
    }

    onSocketDisconnect(transportReason?: string): void {
        this.socket = null;
        this.initialRegistrationOffer = null;
        this.acknowledgedRegistrationMethods.clear();
        this.settleRegistrationReadinessWaiters('disconnected');
        this.cancelTransportRequests(transportReason);
    }

    /** Retire callers while their reply socket is still available during close. */
    cancelTransportRequests(transportReason?: string): void {
        for (const controller of this.activeTransportRequestControllers) {
            if (controller.signal.aborted) continue;
            const reason = new RpcTransportDisconnect(transportReason);
            if (transportReason && this.retainedTransportDisconnects.get(controller.signal)?.(reason, () => controller.abort(reason))) continue;
            controller.abort(reason);
        }
        for (const [requestId, controller] of this.activeTransportRequestControllersByRequestId) {
            if (controller.signal.aborted) this.activeTransportRequestControllersByRequestId.delete(requestId);
        }
    }

    async waitForRegisteredHandlers(
        methods: readonly string[],
        options: Readonly<{ timeoutMs: number }>,
    ): Promise<RpcHandlerRegistrationReadiness> {
        const requiredMethods = Array.from(new Set(methods.map((method) => method.trim()).filter(Boolean)));
        const requiredPrefixedMethods = new Set(requiredMethods.map((method) => this.getPrefixedMethod(method)));
        if (this.areRegistrationMethodsAcknowledged(requiredPrefixedMethods)) {
            return { status: 'ready' };
        }
        if (!this.socket) {
            return {
                status: 'disconnected',
                missingMethods: this.readMissingRegistrationMethods(requiredMethods),
            };
        }

        return await new Promise<RpcHandlerRegistrationReadiness>((resolve) => {
            let waiter!: RegistrationReadinessWaiter;
            const timeout = setTimeout(() => {
                this.registrationReadinessWaiters.delete(waiter);
                resolve({
                    status: 'timeout',
                    missingMethods: this.readMissingRegistrationMethods(requiredMethods),
                });
            }, Math.max(0, options.timeoutMs));
            waiter = {
                requiredMethods,
                requiredPrefixedMethods,
                resolve,
                timeout,
            };
            this.registrationReadinessWaiters.add(waiter);
            this.settleReadyRegistrationWaiters();
        });
    }

    /**
     * Replay only registrations whose receipt has not reached the active socket.
     *
     * Socket.IO can deliver a client's initial registration burst before a
     * server finishes post-connect admission and installs its listener. The
     * caller owns when a replay is justified; this manager preserves the
     * receipt/current-socket boundary and never replays acknowledged handlers.
     */
    replayUnacknowledgedHandlerRegistrations(methods?: readonly string[]): readonly string[] {
        const socket = this.socket;
        if (!socket) return [];

        if (methods === undefined) this.initialRegistrationOffer = null;
        const replayedMethods: string[] = [];
        const candidates = methods === undefined
            ? Array.from(this.handlers.keys(), (method) => this.readUnprefixedMethod(method))
            : methods;
        for (const method of new Set(candidates.map((candidate) => candidate.trim()).filter(Boolean))) {
            const prefixedMethod = this.getPrefixedMethod(method);
            if (
                !this.handlers.has(prefixedMethod)
                || this.acknowledgedRegistrationMethods.has(prefixedMethod)
                || this.permanentlyRejectedRegistrationMethods.has(prefixedMethod)
            ) {
                continue;
            }
            if (this.publishHandlerRegistration(prefixedMethod)) {
                replayedMethods.push(method);
            }
        }
        return replayedMethods;
    }

    /**
     * Get the number of registered handlers
     */
    getHandlerCount(): number {
        return this.handlers.size;
    }

    getInFlightRequestCount(): number {
        return Array.from(this.inFlightRequestCounts.values()).reduce((total, count) => total + count, 0);
    }

    getActiveHandlerExecutions(): readonly RpcHandlerActiveExecution[] {
        const observedAtMs = this.nowMs();
        return Array.from(this.activeHandlerExecutions.values(), (execution) => ({
            method: execution.method,
            activeForMs: Math.max(0, Math.round(observedAtMs - execution.startedAtMs)),
            ...(execution.sessionEffect ? { sessionEffect: execution.sessionEffect } : {}),
        }));
    }

    /** The single planned-restart owner closes admission; existing requests retain their lifetimes. */
    pauseRequestAdmission(methods: readonly string[], refusal: PausedRequestAdmission = {}): () => void {
        const selected = new Set(methods);
        for (const method of selected) this.pausedRequestAdmission.set(method, refusal);
        let released = false;
        return () => {
            if (released) return;
            released = true;
            for (const method of selected) {
                if (this.pausedRequestAdmission.get(method) === refusal) this.pausedRequestAdmission.delete(method);
            }
        };
    }

    private revalidatePausedRequestAdmission(method: string, signal: AbortSignal): Promise<void> | undefined {
        // An unreadable owner cannot reopen admission. The callback releases only
        // its own pause after observing definitive retirement at that owner.
        const pause = this.pausedRequestAdmission.get(method);
        return pause && (pause.wait ?? pause.revalidate)?.(signal).catch(() => undefined);
    }

    /** Includes receiving authorization and cleanup, before/after handler execution. */
    async waitForIdle(signal?: AbortSignal, methods?: readonly string[]): Promise<void> {
        signal?.throwIfAborted();
        const selected = methods ? new Set(methods) : null;
        const busy = () => selected
            ? Array.from(selected).some(method => this.inFlightRequestCounts.has(method))
            : this.inFlightRequestCounts.size > 0;
        if (!busy()) {
            return;
        }
        await new Promise<void>((resolve, reject) => {
            const cleanup = () => {
                this.idleResolvers.delete(onIdle);
                signal?.removeEventListener('abort', onAbort);
            };
            const onIdle = () => { if (!busy()) { cleanup(); resolve(); } };
            const onAbort = () => { cleanup(); reject(signal?.reason); };
            this.idleResolvers.add(onIdle);
            signal?.addEventListener('abort', onAbort, { once: true });
            if (signal?.aborted) onAbort();
        });
    }

    /** Whether the existing relay has acknowledged this handler's registration. */
    isHandlerRegistrationAcknowledged(method: string): boolean {
        return this.acknowledgedRegistrationMethods.has(this.getPrefixedMethod(method));
    }

    /**
     * Check if a handler is registered
     * @param method - The method name (without prefix)
     */
    hasHandler(method: string): boolean {
        const ownedRegistration = this.ownedHandlerRegistration;
        if (ownedRegistration) {
            if (ownedRegistration.nextMethods.has(method)) {
                return true;
            }
            if (ownedRegistration.previousMethods.has(method)) {
                return false;
            }
        }
        const prefixedMethod = this.getPrefixedMethod(method);
        return this.handlers.has(prefixedMethod);
    }

    unregisterHandler(method: string): boolean {
        const prefixedMethod = this.getPrefixedMethod(method);
        const removed = this.handlers.delete(prefixedMethod);
        this.permanentlyRejectedRegistrationMethods.delete(prefixedMethod);
        if (!removed) {
            return false;
        }
        for (const methods of this.ownedHandlerMethodsByOwner.values()) {
            methods.delete(method);
        }
        if (this.socket) {
            this.acknowledgedRegistrationMethods.delete(prefixedMethod);
            this.socket.emit(SOCKET_RPC_EVENTS.UNREGISTER, { method: prefixedMethod });
        }
        return true;
    }

    /**
     * The one refusal for work owned by an inactive Machine role: its handlers are not
     * registered, and a call into one of its namespaces answers `machine_role_inactive`
     * instead of method-not-found. Owned by the daemon's Machine role runtime.
     */
    setInactiveRoleNamespaces(namespaces: ReadonlyArray<readonly [prefix: string, roleId: string]>): void {
        this.inactiveRoleNamespaces = [...namespaces];
    }

    /** The inactive Machine role whose namespace holds `method`, or null when no inactive role owns it. */
    inactiveRoleIdFor(method: string): string | null {
        return this.inactiveRoleNamespaces.find(([prefix]) => method.startsWith(prefix))?.[1] ?? null;
    }

    private unregisteredMethodResult(method: string): Readonly<{ error: string; errorCode: string; roleId?: string }> {
        const roleId = this.inactiveRoleIdFor(method);
        return roleId
            ? { error: 'The Machine role that serves this method is not active', errorCode: RPC_ERROR_CODES.MACHINE_ROLE_INACTIVE, roleId }
            : { error: RPC_ERROR_MESSAGES.METHOD_NOT_FOUND, errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND };
    }

    replaceOwnedHandlers<T>(ownerId: string, register: () => T): T {
        const normalizedOwnerId = ownerId.trim();
        if (!normalizedOwnerId) {
            throw new Error('RPC handler owner id is required');
        }
        if (this.ownedHandlerRegistration) {
            throw new Error(`Nested RPC handler replacement is not supported: ${normalizedOwnerId}`);
        }

        const previousMethods = new Set(this.ownedHandlerMethodsByOwner.get(normalizedOwnerId) ?? []);
        const previousHandlers = new Map<string, RpcHandler>();
        for (const method of previousMethods) {
            const handler = this.handlers.get(this.getPrefixedMethod(method));
            if (handler) {
                previousHandlers.set(method, handler);
            }
        }
        const context: OwnedHandlerRegistrationContext = {
            ownerId: normalizedOwnerId,
            previousMethods,
            nextMethods: new Set(),
        };
        this.ownedHandlerRegistration = context;

        try {
            const result = register();
            this.ownedHandlerMethodsByOwner.set(normalizedOwnerId, context.nextMethods);
            for (const staleMethod of previousMethods) {
                if (!context.nextMethods.has(staleMethod)) {
                    this.unregisterHandler(staleMethod);
                }
            }
            return result;
        } catch (error) {
            for (const nextMethod of context.nextMethods) {
                if (!previousMethods.has(nextMethod)) {
                    this.unregisterHandler(nextMethod);
                }
            }
            for (const [method, handler] of previousHandlers) {
                this.handlers.set(this.getPrefixedMethod(method), handler);
            }
            this.ownedHandlerMethodsByOwner.set(normalizedOwnerId, previousMethods);
            throw error;
        } finally {
            this.ownedHandlerRegistration = null;
        }
    }

    /**
     * Clear all handlers
     */
    clearHandlers(): void {
        this.handlers.clear();
        this.permanentlyRejectedRegistrationMethods.clear();
        this.acknowledgedRegistrationMethods.clear();
        this.ownedHandlerMethodsByOwner.clear();
        this.logger('Cleared all RPC handlers');
    }

    private encodeResponse(request: RpcRequest, response: unknown, callId: string | null, rpcContent: SocketRpcContent, contentVersion?: 1): Promise<unknown> {
        return socketRpcCodec.encodeResponse(
            this.isServerOriginRequest(request) || this.isContentFreeRequest(request) ? { mode: 'plain' } : rpcContent,
            response,
            callId,
            contentVersion,
        );
    }

    private async encodeTransportResponse(
        request: RpcRequest,
        result: unknown,
        acknowledgement: SocketRpcTransportAcknowledgementV1 | null = null,
        callId: string | null = null,
        rpcContent: SocketRpcContent,
        contentVersion?: 1,
    ): Promise<unknown> {
        const encodedResult = await this.encodeResponse(request, result, callId, rpcContent, contentVersion);
        if (
            request.transportResponseEnvelopeVersion
            !== SOCKET_RPC_TRANSPORT_RESPONSE_ENVELOPE_VERSION_V1
        ) {
            return encodedResult;
        }
        return {
            v: SOCKET_RPC_TRANSPORT_RESPONSE_ENVELOPE_VERSION_V1,
            result: encodedResult,
            ...(acknowledgement ? { acknowledgement } : {}),
        };
    }

    private projectAcknowledgement(
        request: RpcRequest,
        params: unknown,
        result: unknown,
        diagnostic: RequestDiagnostic,
    ): SocketRpcTransportAcknowledgementV1 | null {
        if (
            request.transportResponseEnvelopeVersion
            !== SOCKET_RPC_TRANSPORT_RESPONSE_ENVELOPE_VERSION_V1
            || !this.projectTransportAcknowledgement
        ) {
            return null;
        }
        try {
            return this.projectTransportAcknowledgement({
                method: request.method,
                params,
                result,
                ...(request.authorization
                    ? { authorization: request.authorization }
                    : {}),
            });
        } catch (error) {
            diagnostic.acknowledgementOutcomeCode = readOutcomeCode(error, true);
            return null;
        }
    }

    /**
     * Get the prefixed method name
     * @param method - The method name
     */
    private getPrefixedMethod(method: string): string {
        return `${this.scopePrefix}:${method}`;
    }

    private readUnprefixedMethod(method: string): string {
        const prefix = `${this.scopePrefix}:`;
        return method.startsWith(prefix) ? method.slice(prefix.length) : method;
    }

    private beginHandlerExecution(method: string): number {
        const id = this.nextHandlerExecutionId;
        this.nextHandlerExecutionId += 1;
        this.activeHandlerExecutions.set(id, {
            method,
            startedAtMs: this.nowMs(),
        });
        return id;
    }

    private reportSessionEffect(id: number | null, effect: NonNullable<RpcHandlerActiveExecution['sessionEffect']>): void {
        const execution = id === null ? undefined : this.activeHandlerExecutions.get(id);
        if (execution && id !== null) this.activeHandlerExecutions.set(id, {
            ...execution, sessionEffect: Object.freeze({ ...effect }),
        });
    }

    /**
     * The one list of calls that carry nothing under this Machine's key and that its owner's share record doesn't
     * decide. Each one's own handler does.
     */
    private isContentFreeRequest(request: RpcRequest): boolean {
        if (this.localMachineId !== this.scopePrefix || request.machineAdmission?.machineId !== this.scopePrefix) return false;
        // Once their Machine access ended, a person can no longer open this Machine's key. Their Stop then says only
        // which Session, which the Home that routes it already knows.
        if (request.method === this.getPrefixedMethod(RPC_METHODS.STOP_SESSION)) {
            return request.machineAdmission.actorAccountId !== request.machineAdmission.custodianAccountId
                && request.authorization?.kind === 'session.write'
                && isDeepStrictEqual(request.params, { sessionId: request.authorization.sessionId });
        }
        if (request.method === this.getPrefixedMethod(MANAGED_ACTIVITY_READ_RPC_METHOD)) return ManagedActivityReadRequestV1Schema.safeParse(request.params).success;
        return request.method === this.getPrefixedMethod(MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD)
            && ManagedAdmissionDrainConfirmRequestV1Schema.safeParse(request.params).success
            || this.isEnvironmentMemberRead(request);
    }

    /**
     * An Environment member's read, sealed to this installation. Home's Environment
     * admission decides it (docs/encryption-machines.md). The Action executor refuses a sealed input that isn't the
     * read its signed root names.
     */
    private isEnvironmentMemberRead(request: RpcRequest): boolean {
        const followsResource = request.method === this.getPrefixedMethod(RPC_METHODS.DAEMON_PLUGIN_UI_HOST_RESOURCE_FOLLOW);
        if (request.method !== this.getPrefixedMethod(EXTERNAL_ACTION_DAEMON_RPC_METHOD_V1)
            && !followsResource
            || !isSocketRpcActionApiServerOriginAuthorizationContext(request.authorization)) return false;
        const params = readRecord(request.params);
        const binding = readRecord(readRecord(params.executionAuthorization).binding);
        if (binding.deploymentReadAdmission === undefined) return false;
        const read = DeploymentReadAdmissionV1Schema.safeParse(binding.deploymentReadAdmission);
        if (!read.success) return false;
        if (isSessionDeploymentTelemetryReadAdmissionV1(read.data) || 'savedHealthWatcher' in read.data) return true;
        // Only the connection follow, which carries the same installation-sealed describe as the finite Action.
        if (readRecord(params.envelope).v !== 2 || (followsResource && !(isSelectedDeploymentDatabaseReadV1(read.data)
            && formatQualifiedPluginActionId(read.data.action) === DATABASE_DESCRIBE_ACTION_ID_V1))) return false;
        const authorization = ExternalActionExecutionAuthorizationV1Schema.safeParse(params.executionAuthorization);
        return authorization.success && isRestrictedDeploymentCarrierCodecV1(authorization.data.binding);
    }

    private readServerOriginRpcFamily(request: RpcRequest) {
        return SERVER_ORIGIN_RPC_FAMILIES.find(family => family.methods.some(method => request.method === this.getPrefixedMethod(method)));
    }

    private isServerOriginRequest(request: RpcRequest): boolean {
        const family = this.readServerOriginRpcFamily(request);
        if (!family?.isAuthorization(request.authorization)) return false;
        if (family.bindsManagedInstallation) {
            const authorization = ManagedInstallationServerOriginV1Schema.safeParse(request.authorization);
            const controllerMachineId = authorization.success
                ? authorization.data.purpose.controller?.machineId
                : TeamControllerArmingKeyServerOriginV1Schema.safeParse(request.authorization).data?.scope.delegate.machineId;
            return controllerMachineId === this.scopePrefix && this.localMachineId === this.scopePrefix
                && this.authorizeRequest !== undefined;
        }
        if (!family.bindsMachineRead) return true;
        return isSocketRpcMachineReadServerOriginAuthorizationContext(request.authorization)
            && request.authorization.machineId === this.scopePrefix
            && this.localMachineId === this.scopePrefix
            && this.authorizeRequest !== undefined;
    }

    private areRegistrationMethodsAcknowledged(methods: ReadonlySet<string>): boolean {
        for (const method of methods) {
            if (!this.acknowledgedRegistrationMethods.has(method)) {
                return false;
            }
        }
        return true;
    }

    private readMissingRegistrationMethods(methods: readonly string[]): readonly string[] {
        return methods.filter((method) => (
            !this.acknowledgedRegistrationMethods.has(this.getPrefixedMethod(method))
        ));
    }

    private settleReadyRegistrationWaiters(): void {
        for (const waiter of Array.from(this.registrationReadinessWaiters)) {
            if (!this.areRegistrationMethodsAcknowledged(waiter.requiredPrefixedMethods)) {
                continue;
            }
            this.registrationReadinessWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            waiter.resolve({ status: 'ready' });
        }
    }

    private settleRegistrationReadinessWaiters(status: 'disconnected'): void {
        for (const waiter of Array.from(this.registrationReadinessWaiters)) {
            this.registrationReadinessWaiters.delete(waiter);
            clearTimeout(waiter.timeout);
            waiter.resolve({
                status,
                missingMethods: this.readMissingRegistrationMethods(waiter.requiredMethods),
            });
        }
    }

    private beginInFlightRequest(method: string): void {
        this.inFlightRequestCounts.set(method, (this.inFlightRequestCounts.get(method) ?? 0) + 1);
    }

    private finishInFlightRequest(method: string): void {
        const count = this.inFlightRequestCounts.get(method) ?? 0;
        if (count <= 1) this.inFlightRequestCounts.delete(method);
        else this.inFlightRequestCounts.set(method, count - 1);
        if (this.idleResolvers.size > 0) {
            const resolvers = Array.from(this.idleResolvers);
            for (const resolve of resolvers) {
                resolve();
            }
        }
    }
}

/**
 * Factory function to create an RPC handler manager
 */
export function createRpcHandlerManager(config: RpcHandlerConfig): RpcHandlerManager {
    return new RpcHandlerManager(config);
}
