import type { RpcActionExecutor } from './_actionDispatchAdapter';
import type { SessionLifecycleActionId } from './sessionLifecycleActionExecutor';
import type { RpcHandlerContext } from '@/api/rpc/types';
import type { RpcHandler, RpcHandlerRegistrar } from '@/api/rpc/types';
import { readStoredCredentials, type StoredCredentials } from '@/persistence';
import { ConnectedServiceCredentialHttpClient } from '@/api/client/connectedServiceCredentialApi';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { admitOwnMachineAccount, requireOwnMachineAccountKeyProof, startsOnInstalledSignIn } from '@/daemon/sessionEncryption/ownMachineAccountKeys';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { readProvenMachineRpcAccountRequestV1 } from '@happier-dev/protocol/crypto/accountKeyProofV1';
import { configuration } from '@/configuration';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import type { SessionSpawnDirectTargetTransport, MachineActionDirectTargetTransport } from '@/session/actions/createCliActionDeps';
import {
    type ActionSpecRpcRegistrationScope,
    SESSION_HANDOFF_LIFECYCLE_RPC_SCOPES,
    SESSION_LIFECYCLE_RPC_SCOPES,
    SESSION_SPAWN_NEW_RPC_SCOPES,
} from './actionSpecRpcRegistration';
import { registerActionSpecRpcHandlers, type RegisterActionSpecRpcHandlersParams } from './registerActionSpecRpcHandlers';
import { normalizeSpawnSessionNonceResolution } from '@happier-dev/protocol/sessions/spawnSessionNonce';
import { createSessionHandoffTargetSpawnNonce } from '@/session/shared/spawnNonce';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SessionHandoffPrepareTargetResponseSchema } from '@happier-dev/protocol/sessions/control/handoff/handoffSchemas';
import { logger } from '@/ui/logger';
import {
    awaitSpawnedSessionId,
    type SpawnSessionNonceResolver,
} from '@/session/services/awaitSpawnedSessionId';
import { projectDaemonSpawnUnavailable, projectRequesterSessionCustodyLaunchError, SPAWN_SESSION_ERROR_CODES, type SpawnSessionOptions } from '@/session/shared/spawnSessionContract';
import { SpawnDaemonSessionRequestSchema, PRIVATE_SPAWN_SESSION_RPC_METHODS } from './spawnSessionOptionsContract';
import type { SessionLifecycleActionHandler } from '@/session/actions/lifecycle/sessionLifecycleTypes';
import { startSessionWithOwnRequester } from '@/session/actions/lifecycle/requesterSessionLifecycle';
import { readProvenSessionRequesterRequestV1, SessionRequesterBootstrapRpcRequestV1Schema, openSessionRequesterBootstrapRpcRequestV1,
    SessionRequesterHandoffBootstrapRpcRequestV1Schema, openSessionRequesterHandoffBootstrapRpcRequestV1,
    SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema, openSessionRequesterHandoffPreflightBootstrapRpcRequestV1,
    SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema, openSessionRequesterHandoffWorkspaceCaptureRpcRequestV1,
    type SessionRequesterHandoffBootstrapRpcRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { withInstallationXWingIdentity } from '@/daemon/externalActions/openInstalledControllerCodec';
import { REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS, type RequesterSessionRuntimeRefusalCode } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type { CurrentMachineInstallation } from '@/daemon/identity/currentMachineInstallation';
import { captureRequesterCurrentnessRefusal, readRequesterSessionCustodyRefusalCode,
    type RequesterSessionCustodyRefusalCode } from '@/daemon/sessionEncryption/requesterCurrentness';
import { admitRequesterSessionBootstrap, prepareRequesterSessionBootstrap } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { createMachineSessionDirectTargetTransport, createMachineSessionTargetPreparation } from './sessionServerStartLifecycleAdapter';
import type { MachineWorkspaceSyncRpcService } from '@/api/machine/rpcHandlers.workspaceSync';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { createActionExecuteFailureError, readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createOwnMachineAccountKeysFailure } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { readAccountRoleOverridesFromSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import type { ResolveRequesterSessionRuntimeContext, RequesterSessionRuntimeContext, AdmittedRequesterSessionBootstrap } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { readDefaultSessionIdFromRpcInput } from './registerActionSpecRpcHandlers';
import { isAdmittedRequesterSessionBootstrapCurrent } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { retainRequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/requesterSessionRuntimeContextLifetime';
import { TargetedActionRpcRequestV1Schema } from '@happier-dev/protocol/actions/actionRpcTransport';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { areServerProfileIdentifiersEquivalent } from '@happier-dev/protocol/features/payload/capabilities/serverIdentityCapabilities';
import type { RequesterWorkAttributionV1 } from '@happier-dev/protocol/machines/requesterWorkAttributionV1';
import type { createSessionHandoffPrepareTargetJobStore } from '@/session/handoff/prepare/sessionHandoffPrepareTargetJobStore';
import type { SessionHandoffPrepareTargetResultGetSuccessResponse } from '@happier-dev/protocol';
import { readKeptWorkflowRefusal } from '@/daemon/workflows/keptWorkflowSession';
import { createWorkflowRequesterCustody, retainWorkflowRequesterCredentials, retireWorkflowRequesterCredentials } from '@/daemon/workflows/requesterCustody';
import { sessionControlUnavailable, sessionControlThrownFailure } from '@/session/shared/sessionControlFailure';
import { isScopedHandoffSessionContinuationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { projectExternalActionRequesterHttpAuthorization } from '@/api/externalActionExecutionAuthorization';

function matchesPreparedHandoffNativeTarget(
    input: Pick<SpawnSessionOptions, 'agentTarget' | 'backendTarget' | 'directory' | 'resume' | 'transcriptStorage' | 'runtimeDescriptorV1'>,
    prepared: SessionHandoffPrepareTargetResultGetSuccessResponse | undefined,
): boolean {
    if (!prepared) return false;
    const selectedTarget = input.agentTarget ?? input.backendTarget;
    const preparedTarget = prepared.resume.agentTarget ?? {
        kind: 'backend' as const, backendId: prepared.resume.agent, sourceKind: 'built_in' as const,
    };
    return !!selectedTarget
        && input.resume === prepared.resume.resume && input.directory === prepared.resume.directory
        && input.transcriptStorage === prepared.resume.transcriptStorage
        && buildBackendTargetKeyV2(selectedTarget) === buildBackendTargetKeyV2(preparedTarget)
        && sameStrictJsonValue(input.runtimeDescriptorV1 ?? null, prepared.runtimeDescriptorV1 ?? null);
}

type RpcRegistrar = RpcHandlerRegistrar;
type RequesterSessionRuntimeOwner = Readonly<{
    serverId: string;
    resolve: ResolveRequesterSessionRuntimeContext;
    release(context: RequesterSessionRuntimeContext): Promise<void>;
    /** Who started this running Session, from its process record. */
    readSessionRequester?(sessionId: string): RequesterWorkAttributionV1 | undefined;
    stopForHandoff?(sessionId: string, expectedSpawnNonce: string): Promise<'stopped' | 'already_inactive' | 'failed'>;
}>;


/**
 * A withdrawal removes the sign-in this Machine kept for the person's Session. Once they are let in again, their own
 * press (Resume, a message) brings it along as their first start did. What an Agent, a program or an API key sends never does.
 */
async function saveBroughtRequesterSignIn(context: RpcHandlerContext, sessionId: string,
    boundary: SessionHandoffRequesterBootstrapBoundary): Promise<boolean> {
    const requester = readRequesterAccountActionContext(context.callerInputAuthorization);
    const admission = context.machineAdmission;
    const verify = context.verifyMachineAdmissionCurrent;
    const binding = context.callerInputAuthorization?.binding;
    if (!requester || !admission || !verify || !binding || context.callerAuthority !== 'present_user'
        || !('authentication' in binding) || binding.accountId !== admission.actorAccountId) return false;
    const prepared = await prepareRequesterSessionBootstrap({ credentials: requester.credentials,
        ownRequestEvidence: { kind: 'admitted' }, machineAdmission: admission,
        attribution: { serverId: boundary.serverId, accountId: admission.actorAccountId,
            machineId: admission.machineId, installationId: admission.installationId },
        homeServerIdentityId: binding.serverIdentityId, boundary, verifyMachineAdmissionCurrent: verify,
        preparedSessionId: sessionId, boundSessionId: sessionId, signal: context.signal });
    if (!prepared) return false;
    try { return await prepared.admitted.bindExistingSession(sessionId) !== null; }
    catch (error) {
        // A record with other facts stays as it is; the refusal already found for it is what the person reads.
        if (error instanceof Error && error.message === 'requester_session_custody_mismatch') return false;
        throw error;
    } finally { await prepared.admitted.dispose(); }
}

async function withRequesterSessionRuntime(input: unknown, context: RpcHandlerContext,
    sessionId: string, owner: RequesterSessionRuntimeOwner | undefined,
    handler: (input: unknown, context?: RpcHandlerContext) => Promise<unknown>,
    refused: (reason: RequesterSessionRuntimeRefusalCode, custodyRefusal?: RequesterSessionCustodyRefusalCode) => unknown =
        reason => sessionControlUnavailable('session.lifecycle.requester_runtime', reason),
    reopening?: SessionHandoffRequesterBootstrapBoundary): Promise<unknown> {
    if (!owner) return refused('requester_session_runtime_owner_unavailable');
    if (!context.verifyMachineAdmissionCurrent || !await context.verifyMachineAdmissionCurrent()) {
        return refused('requester_machine_admission_unavailable');
    }
    const admission = context.machineAdmission;
    const resolveSaved = () => captureRequesterCurrentnessRefusal(() => owner.resolve(sessionId,
        admission ? { serverId: owner.serverId, accountId: admission.actorAccountId,
            machineId: admission.machineId, installationId: admission.installationId } : undefined));
    let { value: runtime, branch } = await resolveSaved();
    if (!runtime && reopening && await saveBroughtRequesterSignIn(context, sessionId, reopening)) ({ value: runtime, branch } = await resolveSaved());
    if (!runtime) return refused('requester_session_custody_unavailable', readRequesterSessionCustodyRefusalCode(branch));
    // Admitted once here, held until this handler settles: a handoff's own Stop exits the
    // runner that lent this custody, and its later steps still consume it.
    const releaseOperation = retainRequesterSessionRuntimeContext(runtime);
    try {
        const bootstrap = runtime.bootstrap;
        if (bootstrap.getBoundSessionId() !== sessionId || bootstrap.attribution.serverId !== owner.serverId) {
            return refused('requester_session_bootstrap_mismatch');
        }
        if (!await isAdmittedRequesterSessionBootstrapCurrent({ ...context, requesterSessionBootstrap: bootstrap })) {
            return refused('requester_session_bootstrap_not_current');
        }
        return await handler(input, { ...context, requesterSessionBootstrap: bootstrap, requesterSessionRuntimeContext: runtime,
            localActionContext: { ...context.localActionContext, requesterWorkAttributionV1: bootstrap.attribution } });
    } finally { releaseOperation(); await owner.release(runtime); }
}

type HandoffPhaseAuthorization = NonNullable<RpcHandlerContext['callerInputAuthorization']>;
type ReadHandoffPrepareAuthorization = (handoffId: string) => Promise<HandoffPhaseAuthorization | undefined>;

function isHandoffPhaseBound(input: unknown, binding: HandoffPhaseAuthorization['binding'] | undefined): boolean {
    if (binding?.handoffPreflight) {
        const admission = binding.handoffAdmission;
        return !!admission && !!input && typeof input === 'object'
            && Reflect.get(input, 'sessionId') === admission.sessionId
            && Reflect.get(input, 'sourceMachineId') === admission.sourceMachineId
            && Reflect.get(input, 'targetMachineId') === admission.targetMachineId;
    }
    if (!binding?.handoffContinuation) return true;
    const admission = binding.handoffAdmission;
    if (!admission || !input || typeof input !== 'object'
        || Reflect.get(input, 'handoffId') !== binding.handoffContinuation.handoffId) return false;
    return [['sessionId', admission.sessionId], ['sourceMachineId', admission.sourceMachineId],
        ['targetMachineId', admission.targetMachineId]].every(([key, expected]) =>
        !Object.hasOwn(input, key!) || Reflect.get(input, key!) === expected);
}

async function readAdmittedHandoffTargetSessionId(
    method: string, input: unknown, context: RpcHandlerContext, readPrepareAuthorization?: ReadHandoffPrepareAuthorization,
): Promise<string | undefined> {
    switch (method) {
        case RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3:
        case RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_RESUME_V3:
        case RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_RESULT_GET_V3:
        case RPC_METHODS.DAEMON_SESSION_HANDOFF_STATUS_GET_V3:
        case RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT_V3:
        case RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3:
            break;
        default:
            return undefined;
    }
    const { machineAdmission, callerInputAuthorization } = context;
    if (!machineAdmission || !callerInputAuthorization || !input || typeof input !== 'object') return undefined;
    const { binding } = callerInputAuthorization;
    const handoff = binding.handoffAdmission;
    if (!handoff || binding.handoffPreflight || binding.accountId !== machineAdmission.actorAccountId || binding.custodianAccountId !== machineAdmission.custodianAccountId
        || binding.admittedMachineRole !== machineAdmission.role
        || handoff.targetMachineId !== machineAdmission.machineId || handoff.targetInstallationId !== machineAdmission.installationId
        || binding.machineId !== handoff.targetMachineId || binding.installationId !== handoff.targetInstallationId
        || binding.target.kind !== 'machine' || binding.target.machineId !== handoff.targetMachineId
        || Reflect.get(input, 'mode') === 'source_cleanup') return undefined;
    const handoffId = Reflect.get(input, 'handoffId');
    if (typeof handoffId !== 'string' || !handoffId) return undefined;
    // Ingress has already matched a transported continuation to this phase.
    if (binding.handoffContinuation) return handoff.sessionId;

    // Admission names the Session and peers. The retained prepare proof supplies
    // the exact handoff ID when the incoming binding omits its continuation.
    const retained = await readPrepareAuthorization?.(handoffId);
    if (!retained || retained.token !== callerInputAuthorization.token) return undefined;
    const { handoffContinuation, ...retainedBinding } = retained.binding;
    if (!handoffContinuation || !sameStrictJsonValue(retainedBinding, binding)
        || !isHandoffPhaseBound(input, retained.binding)) return undefined;
    return handoff.sessionId;
}

export { SESSION_HANDOFF_LIFECYCLE_RPC_SCOPES };

export type SessionHandoffRequesterBootstrapBoundary = Readonly<{
    installedCredentials?: StoredCredentials;
    serverId: string;
    serverHttpBaseUrl: string;
    happyHomeDir: string;
    getObservedServerIdentityId(): string | null | Promise<string | null>;
    readInstallation?(): Promise<CurrentMachineInstallation | null>;
    retainHandoffRequesterCustody?(request: SessionRequesterHandoffBootstrapRpcRequestV1['input'],
        bootstrap: AdmittedRequesterSessionBootstrap): Promise<void>;
    readActiveHandoffPrepareJob?(jobId: string): Promise<void> | undefined;
}>;

/** Rebuild the HTTP port for the accepted target using its own installation. */
async function projectScopedHandoffTargetTransport(
    context: RpcHandlerContext,
    boundary: SessionHandoffRequesterBootstrapBoundary | undefined,
): Promise<RpcHandlerContext | null> {
    const { callerInputAuthorization: authorization, machineAdmission: admission, verifyMachineAdmissionCurrent } = context;
    if (!authorization || !admission || !verifyMachineAdmissionCurrent || !boundary?.readInstallation) return null;
    const { binding } = authorization;
    if (admission.actorAccountId !== binding.accountId || admission.custodianAccountId !== binding.custodianAccountId
        || admission.machineId !== binding.machineId || admission.installationId !== binding.installationId) return null;
    const [current, homeId] = await Promise.all([boundary.readInstallation(), boundary.getObservedServerIdentityId()]);
    if (!current || !homeId || current.machineId !== admission.machineId
        || current.identity.installationId !== admission.installationId) return null;
    const projected = await projectExternalActionRequesterHttpAuthorization({
        authorization, serverId: boundary.serverId, serverIdentityId: homeId, serverHttpBaseUrl: boundary.serverHttpBaseUrl,
        target: binding.target, installationId: current.identity.installationId, privateKey: current.identity.privateKey,
        rootAdmitted: true, isCurrent: verifyMachineAdmissionCurrent, signal: context.signal,
    });
    return projected ? { ...context, callerInputAuthorization: projected } : null;
}

/** Handoff ingress owns the private carriers; preflight reads never acquire persistent transfer custody.
 * A workspace capture keeps the admitted bootstrap for the capture owner to dispose on release. */
export async function withSessionHandoffRequesterBootstrap(params: Readonly<{
    method: string;
    input: unknown;
    context?: RpcHandlerContext;
    boundary?: SessionHandoffRequesterBootstrapBoundary;
    handler(input: unknown, context?: RpcHandlerContext): Promise<unknown>;
}>): Promise<unknown> {
    const { input, context, boundary, handler } = params;
    const kind = input && typeof input === 'object' ? Reflect.get(input, 'kind') : undefined;
    const readOnly = kind === 'requester_session_handoff_preflight_bootstrap_v1';
    const capture = kind === 'requester_session_handoff_workspace_capture_v1';
    if (!readOnly && !capture && kind !== 'requester_session_handoff_bootstrap_v1') return await handler(input, context);
    const refused = (phase: string) => sessionControlUnavailable(`session.handoff.requester_bootstrap.${phase}`);
    const parsed = readOnly ? SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema.safeParse(input)
        : capture ? SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema.safeParse(input)
        : SessionRequesterHandoffBootstrapRpcRequestV1Schema.safeParse(input);
    if (params.method !== (readOnly ? RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3
        : capture ? RPC_METHODS.DAEMON_SESSION_HANDOFF_WORKSPACE_CAPTURE_V3
        : RPC_METHODS.DAEMON_SESSION_HANDOFF_PREPARE_TARGET_V3) || !parsed.success
        || !boundary || !context?.machineAdmission || !context.verifyMachineAdmissionCurrent
        || parsed.data.input.targetMachineId !== context.machineAdmission.machineId
        || !await context.verifyMachineAdmissionCurrent() || !isHandoffPhaseBound(parsed.data.input, context.callerInputAuthorization?.binding)) return refused('admission');
    let bootstrap = parsed.data.requesterBootstrap;
    if ('kind' in bootstrap) {
        let installation: CurrentMachineInstallation | null | undefined;
        try { installation = await boundary.readInstallation?.(); }
        catch (error) { return sessionControlThrownFailure(error, 'session.handoff.requester_bootstrap.installation'); }
        const opened = installation && installation.machineId === context.machineAdmission.machineId
            && installation.identity.installationId === context.machineAdmission.installationId
            ? await withInstallationXWingIdentity(installation.identity, installationXWing =>
                (readOnly ? openSessionRequesterHandoffPreflightBootstrapRpcRequestV1 : capture ? openSessionRequesterHandoffWorkspaceCaptureRpcRequestV1
                    : openSessionRequesterHandoffBootstrapRpcRequestV1)({ request: parsed.data, machineId: installation.machineId,
                    installationId: installation.identity.installationId, installationXWing })) : null;
        if (!opened) return refused('opening');
        bootstrap = opened.requesterBootstrap;
    } else if (readOnly || capture) return refused('credentials');
    let active = true;
    let custody: Awaited<ReturnType<typeof admitRequesterSessionBootstrap>>;
    try { custody = await admitRequesterSessionBootstrap({ bootstrap, boundary,
        provenRequest: readProvenSessionRequesterRequestV1({ ...parsed.data, requesterBootstrap: bootstrap } as Parameters<typeof readProvenSessionRequesterRequestV1>[0]),
        context: readOnly ? { ...context,
            verifyMachineAdmissionCurrent: async () => active && await context.verifyMachineAdmissionCurrent!() } : context,
        existingSessionId: parsed.data.input.sessionId }); }
    catch (error) { return sessionControlThrownFailure(error, 'session.handoff.requester_bootstrap.custody'); }
    if (!custody) return refused('custody');
    let captureAccount: import('@/daemon/sessionEncryption/requesterAccountActionContext').RequesterAccountActionContext | null = null;
    try {
        const observedServerIdentityId = await boundary.getObservedServerIdentityId() ?? '';
        if (capture && context.callerInputAuthorization) {
            captureAccount = await custody.admitted.projectRetainedActionAccountContext(
                context.callerInputAuthorization, observedServerIdentityId, context.signal);
        }
        const authorization = context.callerInputAuthorization
            ? capture ? captureAccount?.authorization
                : await custody.admitted.projectExternalActionAuthorization(context.callerInputAuthorization,
                    observedServerIdentityId, context.signal) : undefined;
        if (context.callerInputAuthorization && !authorization) { await custody.cleanupOnFailure(); return refused('projection'); }
        if (!readOnly && parsed.data.kind === 'requester_session_handoff_bootstrap_v1') {
            const binding = await custody.admitted.bindExistingSession(parsed.data.input.sessionId);
            if (!binding) { await custody.cleanupOnFailure(); return refused('binding'); }
            await boundary.retainHandoffRequesterCustody?.(parsed.data.input, custody.admitted);
        }
        const result = await handler(parsed.data.input, { ...context, requesterSessionBootstrap: custody.admitted,
            ...(authorization ? { callerInputAuthorization: authorization } : {}) });
        if (capture) {
            // Only a created member capture keeps the bootstrap; its release disposes it.
            if (!result || typeof result !== 'object' || Reflect.get(result, 'ok') !== true
                || Reflect.get(result, 'capture') !== 'member') await custody.cleanupOnFailure();
            else custody.admitted.savedSecretOperationContext.withdrawCatalog();
        } else if (!readOnly) {
            const prepared = SessionHandoffPrepareTargetResponseSchema.safeParse(result);
            if (!prepared.success || prepared.data.status.status === 'aborted') {
                await custody.cleanupOnFailure();
            } else {
                // Later signed phases recover the protected Session credentials.
                // Release this bootstrap when the prepare job is done borrowing it.
                const jobId = prepared.data.status.jobId;
                const job = jobId ? boundary.readActiveHandoffPrepareJob?.(jobId) : undefined;
                const dispose = () => custody.admitted.dispose().catch(() => {
                    logger.warn('[Session handoff] Could not release the target preparation bootstrap');
                });
                if (job) void job.then(dispose, dispose);
                else await dispose();
            }
        }
        return result;
    } catch (error) {
        if (readOnly) context.signal.throwIfAborted();
        else await custody.cleanupOnFailure();
        return sessionControlThrownFailure(error, 'session.handoff.requester_bootstrap.handler');
    }
    finally {
        await captureAccount?.dispose();
        if (readOnly) { active = false; await custody.cleanupOnFailure(); }
    }
}

export function registerSessionLifecycleRpcHandlers(params: Readonly<{
    rpcHandlerManager: RpcRegistrar;
    actionExecutor: RpcActionExecutor;
    actionIds?: readonly SessionLifecycleActionId[];
    scopes?: readonly ActionSpecRpcRegistrationScope[];
    targetMachineId?: string;
    defaultMachineTarget?: true;
    observeExecution?: RegisterActionSpecRpcHandlersParams['observeExecution'];
    mapResponseForMethod?: RegisterActionSpecRpcHandlersParams['mapResponseForMethod'];
    mapRequestForMethod?: RegisterActionSpecRpcHandlersParams['mapRequestForMethod'];
    requesterBootstrapBoundary?: SessionHandoffRequesterBootstrapBoundary;
    requesterSessionRuntime?: RequesterSessionRuntimeOwner;
    readHandoffPrepareAuthorization?: ReadHandoffPrepareAuthorization;
}>): void {
    registerActionSpecRpcHandlers({
        rpcHandlerManager: { registerHandler: (method, handler) => params.rpcHandlerManager.registerHandler(method, async (input, context) => {
            if (input && typeof input === 'object' && Reflect.get(input, 'kind') === 'requester_session_handoff_bootstrap_v1') {
                return await withSessionHandoffRequesterBootstrap({ method, input, context,
                    boundary: params.requesterBootstrapBoundary, handler });
            }
            const admission = context?.machineAdmission;
            const phaseInput = input && typeof input === 'object' && Reflect.get(input, 'kind') === 'targeted_action_rpc'
                ? Reflect.get(input, 'input') : input;
            if (!isHandoffPhaseBound(phaseInput, context?.callerInputAuthorization?.binding)) return { ok: false, errorCode: 'invalid_request' };
            if (context?.callerInputAuthorization?.binding.handoffContinuation?.holdTarget
                && method === RPC_METHODS.DAEMON_SESSION_HANDOFF_COMMIT_V3
                && phaseInput && typeof phaseInput === 'object' && Reflect.get(phaseInput, 'mode') === 'source_cleanup') {
                return { ok: false, errorCode: 'invalid_request' };
            }
            // Custody gate is skipped when requesterSessionBootstrap is already set; only in-process code (invokeLocal rpcContext, an admitted sealed bootstrap) sets it today.
            if (!admission || admission.actorAccountId === admission.custodianAccountId || context.requesterSessionBootstrap) {
                return await handler(input, context);
            }
            let lifecycleInput = input;
            if (input && typeof input === 'object' && Reflect.get(input, 'kind') === 'targeted_action_rpc') {
                const parsed = TargetedActionRpcRequestV1Schema.safeParse(input);
                if (!parsed.success || parsed.data.target.kind !== 'machine'
                    || parsed.data.target.machineId !== admission.machineId) {
                    return sessionControlUnavailable('session.lifecycle.target_binding');
                }
                lifecycleInput = parsed.data.input;
            }
            const replay = lifecycleInput && typeof lifecycleInput === 'object' ? Reflect.get(lifecycleInput, 'replay') : undefined;
            const scopedBinding = context.callerInputAuthorization?.binding;
            if (scopedBinding && isScopedHandoffSessionContinuationV1(scopedBinding)) {
                if (!await readAdmittedHandoffTargetSessionId(method, lifecycleInput, context, params.readHandoffPrepareAuthorization)) {
                    return sessionControlUnavailable('session.handoff.requester.binding');
                }
                const projected = await projectScopedHandoffTargetTransport(context, params.requesterBootstrapBoundary);
                return projected ? await handler(input, projected) : sessionControlUnavailable('session.handoff.requester.transport');
            }
            const sessionId = readDefaultSessionIdFromRpcInput(lifecycleInput)
                ?? (replay && typeof replay === 'object' && typeof Reflect.get(replay, 'previousSessionId') === 'string'
                    ? String(Reflect.get(replay, 'previousSessionId')).trim() : undefined)
                ?? await readAdmittedHandoffTargetSessionId(method, lifecycleInput, context, params.readHandoffPrepareAuthorization);
            if (!sessionId) return sessionControlUnavailable('session.lifecycle.session');
            // Whoever started a Session may stop it, also after the share ended. Its process record says who that is;
            // their sign-in is gone by then, and a post-quantum guest never leaves one here. The record decides a Stop
            // whichever way it came, also a Home-signed one; a signed Stop it doesn't name keeps the ordinary admission below.
            if (method === RPC_METHODS.STOP_SESSION) {
                const owner = params.requesterSessionRuntime;
                const requester = owner?.readSessionRequester?.(sessionId);
                if (requester && requester.serverId === owner?.serverId && requester.accountId === admission.actorAccountId
                    && requester.machineId === admission.machineId && requester.installationId === admission.installationId) {
                    return await handler(input, { ...context, admittedStopSessionId: sessionId });
                }
                // A Stop sent without this Machine's key, or unsigned, stands only on that record.
                if (!context.callerInputAuthorization && (requester || context.withoutMachineKey)) {
                    return sessionControlUnavailable('session.lifecycle.requester_runtime', 'requester_session_bootstrap_mismatch');
                }
            }
            return await withRequesterSessionRuntime(input, context, sessionId, params.requesterSessionRuntime, handler);
        }) },
        actionExecutor: params.actionExecutor,
        ...(params.targetMachineId ? { targetMachineId: params.targetMachineId } : {}),
        ...(params.defaultMachineTarget ? { defaultMachineTarget: true } : {}),
        actionIds: params.actionIds,
        scopes: params.scopes ?? SESSION_LIFECYCLE_RPC_SCOPES,
        ...(params.observeExecution ? { observeExecution: params.observeExecution } : {}),
        ...(params.mapResponseForMethod ? { mapResponseForMethod: params.mapResponseForMethod } : {}),
        ...(params.mapRequestForMethod ? { mapRequestForMethod: params.mapRequestForMethod } : {}),
    });
}

async function resolveProductionSessionSpawnNewActionExecutor(params: Readonly<{
    sessionSpawnDirectTargetTransport?: SessionSpawnDirectTargetTransport;
    machineActionDirectTargetTransport?: MachineActionDirectTargetTransport;
    sessionCreationInstallation?: Pick<CurrentMachineInstallation['identity'], 'installationId' | 'privateKey'>;
    requesterContext?: RpcHandlerContext;
}> = {}): Promise<RpcActionExecutor> {
    const requester = params.requesterContext?.requesterSessionBootstrap;
    const credentials = requester?.credentials ?? await readStoredCredentials().catch(() => null);
    if (!credentials) {
        return {
            execute: async () => ({
                ok: false,
                errorCode: 'not_authenticated',
                error: 'not_authenticated',
            }),
        };
    }
    const shared = {
        credentials,
        ...(params.machineActionDirectTargetTransport
            ? { machineActionDirectTargetTransport: params.machineActionDirectTargetTransport } : {}),
        ...(params.sessionCreationInstallation ? {
            externalActionMachineInstallationId: params.sessionCreationInstallation.installationId,
            externalActionMachineRequestPrivateKey: params.sessionCreationInstallation.privateKey,
        } : {}),
        ...(params.sessionSpawnDirectTargetTransport
            ? { sessionSpawnDirectTargetTransport: params.sessionSpawnDirectTargetTransport }
            : {}),
    };
    return createCliActionExecutorFromCredentials(requester ? {
        ...shared,
        requesterSessionBootstrap: requester,
        serverId: requester.attribution.serverId,
        serverApiUrl: requester.serverHttpBaseUrl,
        machineId: requester.attribution.machineId,
        workflowRequesterCustody: createWorkflowRequesterCustody({ credentials: requester.credentials,
            attribution: requester.attribution, machineAdmission: requester.savedSecretOperationContext.machineAdmission,
            happyHomeDir: configuration.happyHomeDir,
            homeServerIdentityId: requester.homeServerIdentityId, serverHttpBaseUrl: requester.serverHttpBaseUrl }),
        readCredentials: async () => await requester.isCurrent() ? requester.credentials : null,
        actionsSettingsProvider: {
            getActionsSettings: () => requester.savedSecretOperationContext.readSnapshot()?.settings.actionsSettingsV1
                ?? normalizeActionsSettingsV1(undefined),
            getAccountSettings: () => requester.savedSecretOperationContext.readSnapshot()?.settings ?? null,
            getAccountRoleOverrides: () => {
                const snapshot = requester.savedSecretOperationContext.readSnapshot();
                return snapshot ? readAccountRoleOverridesFromSnapshot(snapshot)
                    : { status: 'unavailable', reason: 'source-unavailable' };
            },
        },
    } : shared);
}

/**
 * Registers the public Action transport alongside, but never through, the
 * private daemon Session-lifecycle spawn transport below.
 */
export function registerSessionSpawnNewRpcHandlers(params: Readonly<{
    rpcHandlerManager: RpcRegistrar;
    actionExecutor?: RpcActionExecutor;
    /** Exact daemon receiver transport retained after server-scoped machine routing. */
    sessionSpawnDirectTargetTransport?: SessionSpawnDirectTargetTransport;
    machineActionDirectTargetTransport?: MachineActionDirectTargetTransport;
    sessionCreationInstallation?: Pick<CurrentMachineInstallation['identity'], 'installationId' | 'privateKey'>;
    readRequesterWorkspaceScope?: MachineWorkspaceSyncRpcService['readRequesterWorkspaceScope'];
    requesterBootstrapBoundary?: Readonly<{
        installedCredentials?: StoredCredentials;
        serverId: string;
        serverHttpBaseUrl: string;
        happyHomeDir: string;
        getObservedServerIdentityId(): string | null;
        readInstallation?(): Promise<CurrentMachineInstallation | null>;
        spawnLifecycleHandler: SessionLifecycleActionHandler;
        resolveSpawnSessionByNonce?: SpawnSessionNonceResolver;
        readMachineMetadataSnapshot?: SessionSpawnDirectTargetTransport['readMachineMetadataSnapshot'];
    }>;
    observeExecution?: RegisterActionSpecRpcHandlersParams['observeExecution'];
}>): void {
    const bootstrapRefused = () => ({ ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' });
    const withRequesterBootstrap = (handler: RpcHandler<unknown, unknown>, custodyOnly = false): RpcHandler<unknown, unknown> => async (input, context) => {
        if (!input || typeof input !== 'object'
            || Reflect.get(input, 'kind') !== 'requester_session_bootstrap_v1') {
            return custodyOnly ? bootstrapRefused() : await handler(input, context);
        }
        const parsed = SessionRequesterBootstrapRpcRequestV1Schema.safeParse(input);
        const boundary = params.requesterBootstrapBoundary;
        if (!parsed.success || !boundary || !context || !context.machineAdmission
            || parsed.data.input.executionTarget.machineId !== context.machineAdmission.machineId) {
            return bootstrapRefused();
        }
        if (custodyOnly && (context.callerAuthority !== 'present_user' || parsed.data.scope !== 'workflow_trigger'
            || !('kind' in parsed.data.requesterBootstrap))) {
            return bootstrapRefused();
        }
        let requesterBootstrap = parsed.data.requesterBootstrap;
        let armedWorkflow: string | undefined;
        let openedBy: CurrentMachineInstallation['identity'] | undefined;
        if ('kind' in requesterBootstrap) {
            if (!context.verifyMachineAdmissionCurrent || !await context.verifyMachineAdmissionCurrent()) {
                return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
            }
            const installation = await boundary.readInstallation?.().catch(() => null);
            const opened = installation && installation.machineId === context.machineAdmission.machineId
                && installation.identity.installationId === context.machineAdmission.installationId
                ? await withInstallationXWingIdentity(installation.identity, installationXWing =>
                    openSessionRequesterBootstrapRpcRequestV1({ request: parsed.data, machineId: installation.machineId,
                        installationId: installation.identity.installationId, installationXWing })) : null;
            if (!opened) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
            requesterBootstrap = opened.requesterBootstrap;
            armedWorkflow = opened.scope === 'workflow_trigger' ? opened.armedWorkflow : undefined;
            openedBy = installation?.identity;
        }
        let custody: Awaited<ReturnType<typeof admitRequesterSessionBootstrap>>;
        try { custody = await admitRequesterSessionBootstrap({ bootstrap: requesterBootstrap, boundary, context,
            ...(custodyOnly ? { waitForHome: false } : {}),
            provenRequest: readProvenSessionRequesterRequestV1({ ...parsed.data, requesterBootstrap } as Parameters<typeof readProvenSessionRequesterRequestV1>[0]) }); }
        catch (error) {
            if (!context.signal.aborted && readActionErrorCodeV1(error)) {
                return sessionControlThrownFailure(error, 'session.requester_bootstrap.custody');
            }
            custody = null;
        }
        if (!custody) return { ok: false, errorCode: context.signal.aborted ? 'cancelled' : 'target_unavailable',
            error: context.signal.aborted ? 'cancelled' : 'target_unavailable' };
        if (parsed.data.scope === 'workflow_trigger') {
            try {
                const admitted = custody.admitted;
                // Same Home rule as a guest's Session: the requester names the shared Home identity,
                // never this receiver's own saved profile id.
                const homeServerIdentityId = admitted.homeServerIdentityId;
                if (!areServerProfileIdentifiersEquivalent(boundary.serverId, parsed.data.input.executionTarget.serverId,
                    identifier => identifier === boundary.serverId || identifier === homeServerIdentityId ? homeServerIdentityId : undefined)) {
                    return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
                }
                if (parsed.data.input.operation === 'retain') {
                    const { scopeId: triggerId, automationId } = parsed.data.input;
                    const { accountId, machineId, installationId } = admitted.attribution;
                    const refusal = !armedWorkflow ? null : !automationId || !homeServerIdentityId || !openedBy ? 'target_unavailable'
                        : await readKeptWorkflowRefusal({ sealedStart: armedWorkflow, installation: openedBy,
                            holder: { homeId: homeServerIdentityId, accountId, automationId, triggerId, machineId, installationId } });
                    if (refusal) return { ok: false, errorCode: refusal, error: refusal };
                    await retainWorkflowRequesterCredentials({ scopeId: parsed.data.input.scopeId,
                        automationId: parsed.data.input.automationId, ...(armedWorkflow ? { armedWorkflow } : {}),
                        happyHomeDir: boundary.happyHomeDir, credentials: admitted.credentials,
                        attribution: admitted.attribution, homeServerIdentityId: admitted.homeServerIdentityId,
                        machineAdmission: context.machineAdmission });
                } else {
                    await retireWorkflowRequesterCredentials({ scopeId: parsed.data.input.scopeId,
                        happyHomeDir: boundary.happyHomeDir, ...admitted.attribution,
                        serverHttpBaseUrl: boundary.serverHttpBaseUrl, signal: context.signal,
                        homeServerIdentityId: admitted.homeServerIdentityId });
                }
                return { ok: true };
            } catch {
                return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
            } finally { await custody.admitted.dispose(); }
        }
        const projectedAuthorization = context.callerInputAuthorization
            ? await custody.admitted.projectExternalActionAuthorization(context.callerInputAuthorization,
                boundary.getObservedServerIdentityId() ?? '', context.signal)
            : undefined;
        if (context.callerInputAuthorization && !projectedAuthorization) {
            await custody.cleanupOnFailure();
            return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
        }
        const requesterContext = Object.freeze({ ...context, requesterSessionBootstrap: custody.admitted,
            ...(projectedAuthorization ? { callerInputAuthorization: projectedAuthorization } : {}) });
        try {
            const response = await handler(parsed.data.input, requesterContext);
            if (!response || typeof response !== 'object'
                || !['success', 'pending'].includes(String(Reflect.get(response, 'type')))) await custody.cleanupOnFailure();
            return response;
        } catch {
            await custody.cleanupOnFailure();
            return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
        }
    };
    if (params.requesterBootstrapBoundary) {
        params.rpcHandlerManager.registerHandler(RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY,
            withRequesterBootstrap(bootstrapRefused, true));
    }
    registerActionSpecRpcHandlers({
        rpcHandlerManager: {
            registerHandler: (method, handler) => params.rpcHandlerManager.registerHandler(method, withRequesterBootstrap(handler)),
        },
        // A source daemon forwards an admitted Session start root wrapped for
        // this exact receiver; the local Machine transport names this daemon.
        ...(params.machineActionDirectTargetTransport
            ? { targetMachineId: params.machineActionDirectTargetTransport.machineId } : {}),
        resolveActionExecutor: async request => {
            const requester = request.ingress?.requesterSessionBootstrap;
            if (!requester && params.actionExecutor) return params.actionExecutor;
            const directTransport = requester && params.requesterBootstrapBoundary
                ? { ...createMachineSessionDirectTargetTransport({
                    machineId: requester.attribution.machineId,
                    spawnLifecycleHandler: params.requesterBootstrapBoundary.spawnLifecycleHandler,
                    ...(params.requesterBootstrapBoundary.readMachineMetadataSnapshot ? {
                        readMachineMetadataSnapshot: params.requesterBootstrapBoundary.readMachineMetadataSnapshot,
                    } : {}),
                    ...(params.requesterBootstrapBoundary.resolveSpawnSessionByNonce
                        ? { resolveSpawnSessionByNonce: params.requesterBootstrapBoundary.resolveSpawnSessionByNonce } : {}),
                }), admitMultiProviderPoolLaunchRoute: params.sessionSpawnDirectTargetTransport?.admitMultiProviderPoolLaunchRoute }
                : requester ? undefined : params.sessionSpawnDirectTargetTransport;
            return await resolveProductionSessionSpawnNewActionExecutor({
                ...(params.machineActionDirectTargetTransport
                    ? { machineActionDirectTargetTransport: params.machineActionDirectTargetTransport } : {}),
                ...(params.sessionCreationInstallation
                    ? { sessionCreationInstallation: params.sessionCreationInstallation } : {}),
                ...(request.ingress ? { requesterContext: request.ingress } : {}),
                ...(directTransport ? { sessionSpawnDirectTargetTransport: {
                    ...directTransport,
                    ...(request.ingress ? { prepare: createMachineSessionTargetPreparation({
                        requesterContext: request.ingress, readRequesterWorkspaceScope: params.readRequesterWorkspaceScope,
                    }) } : {}),
                    spawnedSession: { ...directTransport.spawnedSession, spawn: async (input, context) => {
                        if (requester && (!input || typeof input !== 'object'
                            || (requester.preparedSessionId !== undefined
                                && Reflect.get(input, 'existingSessionId') !== requester.preparedSessionId)
                            || typeof Reflect.get(input, 'sessionCreationTag') !== 'string'
                            || !await requester.isCurrent())) {
                            return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE,
                                errorMessage: 'Requester Session creation identity unavailable' };
                        }
                        const response = await directTransport.spawnedSession.spawn(input, {
                            ...request.ingress, ...context,
                            ...(requester ? { requesterSessionBootstrap: requester } : {}),
                        });
                        return response;
                    } },
                } } : {}),
            });
        },
        scopes: SESSION_SPAWN_NEW_RPC_SCOPES,
        ...(params.observeExecution ? { observeExecution: params.observeExecution } : {}),
    });
}

/**
 * Private machine transport owner for the pre-Action Session lifecycle RPCs.
 * This transport has its own request vocabulary and lifecycle contract; it
 * must never project raw machine payloads into the public session.spawn_new
 * Action schema.
 */
export function registerPrivateSpawnSessionRpcHandlers(params: Readonly<{
    rpcHandlerManager: RpcRegistrar;
    spawnLifecycleHandler: SessionLifecycleActionHandler;
    resolveSpawnSessionByNonce?: SpawnSessionNonceResolver;
    /**
     * The advertised Session-spawn V1 owner must return the authoritative
     * create-or-rejoin fact with every resolved Session id.
     */
    requireSessionCreationOutcome?: boolean;
    requesterSessionRuntime?: RequesterSessionRuntimeOwner;
    handoffTargetResume?: Readonly<{ prepareJobStore: ReturnType<typeof createSessionHandoffPrepareTargetJobStore>; machineId?: string }>;
    requesterBootstrapBoundary?: SessionHandoffRequesterBootstrapBoundary;
}>): void {
    const settlePrimaryFreshSpawn = async (response: unknown): Promise<unknown> => {
        if (!response || typeof response !== 'object' || (response as { type?: unknown }).type !== 'success') {
            return response;
        }
        const sessionId = typeof (response as { sessionId?: unknown }).sessionId === 'string'
            ? (response as { sessionId: string }).sessionId.trim()
            : '';
        if (sessionId) {
            const normalized = normalizeSpawnSessionNonceResolution({
                status: 'success',
                sessionId,
                sessionCreationOutcome: (response as { sessionCreationOutcome?: unknown })
                    .sessionCreationOutcome,
            });
            if (
                params.requireSessionCreationOutcome === true
                && (
                    normalized.status !== 'success'
                    || !normalized.sessionCreationOutcome
                )
            ) {
                return {
                    type: 'error',
                    errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE,
                    errorMessage: 'Advertised session-spawn V1 did not return create-or-rejoin outcome',
                };
            }
            return {
                type: 'success',
                sessionId,
                ...(normalized.status === 'success' && normalized.sessionCreationOutcome
                    ? { sessionCreationOutcome: normalized.sessionCreationOutcome }
                    : {}),
            };
        }
        const spawnNonce = typeof (response as { spawnNonce?: unknown }).spawnNonce === 'string'
            ? (response as { spawnNonce: string }).spawnNonce.trim()
            : '';
        if (!spawnNonce || !params.resolveSpawnSessionByNonce) {
            return {
                type: 'error',
                errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED,
                errorMessage: 'Spawn succeeded without a resolvable session identity',
            };
        }
        const settled = await awaitSpawnedSessionId({
            result: response,
            spawnNonce,
            resolveSpawnSessionByNonce: params.resolveSpawnSessionByNonce,
        });
        if (
            params.requireSessionCreationOutcome === true
            && settled.type === 'success'
            && !settled.sessionCreationOutcome
        ) {
            return {
                type: 'error',
                errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE,
                errorMessage: 'Advertised session-spawn V1 did not return create-or-rejoin outcome',
            };
        }
        return settled;
    };

    const handle = async (
        input: unknown,
        providerSafe: boolean,
        context?: RpcHandlerContext,
    ): Promise<unknown> => {
        const parsed = SpawnDaemonSessionRequestSchema.safeParse(input);
        if (!parsed.success) {
            return {
                type: 'error',
                errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
                errorMessage: 'Invalid session spawn request',
            };
        }
        const binding = context?.callerInputAuthorization?.binding;
        if (binding?.handoffContinuation && (providerSafe || !binding.handoffAdmission
            || (binding.handoffContinuation.holdTarget
                ? parsed.data.spawnNonce !== createSessionHandoffTargetSpawnNonce(binding.handoffContinuation.handoffId)
                : binding.actionId !== 'session.spawn_new')
            || parsed.data.type !== 'resume-session'
            || parsed.data.sessionId !== binding.handoffAdmission.sessionId
            || binding.machineId !== binding.handoffAdmission.targetMachineId
            || binding.installationId !== binding.handoffAdmission.targetInstallationId)) {
            return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
                errorMessage: 'Invalid Session handoff resume' };
        }
        let launchAccepted = false;
        let resumeContext = context;
        // Only the handoff this Machine prepared may say so: it takes a Session out of its sandbox.
        const { handoffStateTransfer: _callerValue, ...callerSpawnData } = parsed.data;
        // A Session opened again is never at its first start, whatever the caller says.
        if (callerSpawnData.type === 'resume-session') delete callerSpawnData.freshSessionCreation;
        let admittedSpawnData: typeof parsed.data = callerSpawnData;
        if (binding?.handoffContinuation) {
            const store = params.handoffTargetResume?.prepareJobStore;
            const job = await store?.findByHandoffId(binding.handoffContinuation.handoffId);
            const prepared = job?.prepareTargetResult;
            if (!store || !job || !prepared
                || job.status.status !== 'ready_for_cutover' || !parsed.data.spawnNonce
                || job.schemaVersion === 2 && (job.recordKind !== 'prepared_target'
                    || job.sessionId !== parsed.data.sessionId || job.terminal.status !== 'open'
                    || job.resume.status === 'preexisting_unowned'
                    || (job.resume.status === 'attempted' || job.resume.status === 'confirmed')
                        && job.resume.attemptId !== parsed.data.spawnNonce)
                || job.prepareTargetRequest && (job.prepareTargetRequest.sessionId !== binding.handoffAdmission?.sessionId
                    || job.prepareTargetRequest.targetMachineId !== binding.machineId)
                || !matchesPreparedHandoffNativeTarget(parsed.data, prepared)) {
                return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
                    errorMessage: 'Session handoff does not match the prepared native target' };
            }
            admittedSpawnData = { ...callerSpawnData, handoffStateTransfer: job.prepareTargetRequest?.stateTransfer ?? 'transfer' };
            resumeContext = { ...context!, beforeSessionRunnerLaunch: async () => {
                if (context?.signal.aborted) return false;
                try {
                    await store.upgradeReadyV1ToPreparedV2({ jobId: job.jobId, sessionId: parsed.data.sessionId! });
                    const accepted = await store.transitionPredecessorV2(job.jobId, current => {
                        if (current.recordKind !== 'prepared_target' || current.terminal.status !== 'open'
                            || current.status.status !== 'ready_for_cutover' || current.sessionId !== parsed.data.sessionId
                            || current.resume.status === 'preexisting_unowned'
                            || (current.resume.status === 'attempted' || current.resume.status === 'confirmed')
                                && current.resume.attemptId !== parsed.data.spawnNonce) return null;
                        if (current.resume.status !== 'not_attempted') return null;
                        const now = Date.now();
                        return { ...current, transitionRevision: current.transitionRevision + 1, updatedAtMs: now,
                            resume: { status: 'attempted', attemptId: parsed.data.spawnNonce!, acceptedAtMs: now },
                            targetCleanup: { status: 'pending' } };
                    });
                    launchAccepted = accepted?.recordKind === 'prepared_target' && accepted.terminal.status === 'open'
                        && (accepted.resume.status === 'attempted' || accepted.resume.status === 'confirmed')
                        && accepted.resume.attemptId === parsed.data.spawnNonce;
                    return launchAccepted;
                } catch { return false; }
            } };
        } else if (params.handoffTargetResume && parsed.data.type === 'resume-session' && parsed.data.sessionId
            && parsed.data.executionAuthorization?.requestId) {
            const job = await params.handoffTargetResume.prepareJobStore.findByHandoffId(parsed.data.executionAuthorization.requestId);
            const request = job?.prepareTargetRequest;
            const targetMachineId = context?.machineAdmission?.machineId ?? context?.requesterSessionBootstrap?.attribution.machineId ?? params.handoffTargetResume.machineId;
            if (request?.stateTransfer === 'existing') {
                if (request.sessionId !== parsed.data.sessionId || request.targetMachineId !== targetMachineId
                    || job?.status.status !== 'ready_for_cutover'
                    || !matchesPreparedHandoffNativeTarget(parsed.data, job.prepareTargetResult)) {
                    return { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
                        errorMessage: 'Session handoff does not match the prepared native target' };
                }
                admittedSpawnData = { ...callerSpawnData, handoffStateTransfer: 'existing' };
            } else if (request && request.sessionId === parsed.data.sessionId && request.targetMachineId === targetMachineId
                && job?.status.status === 'ready_for_cutover'
                && matchesPreparedHandoffNativeTarget(parsed.data, job.prepareTargetResult)) {
                admittedSpawnData = { ...callerSpawnData, handoffStateTransfer: 'transfer' };
            }
        }
        const admission = context?.machineAdmission;
        const scopedHandoff = binding && isScopedHandoffSessionContinuationV1(binding);
        if (scopedHandoff) {
            const projected = resumeContext && await projectScopedHandoffTargetTransport(resumeContext, params.requesterBootstrapBoundary);
            if (!projected) return projectDaemonSpawnUnavailable('requester_machine_admission_unavailable', 'Requester Machine admission unavailable');
            resumeContext = projected;
        }
        const boundary = params.requesterBootstrapBoundary;
        const installed = boundary?.installedCredentials;
        const foreignResume = admission && !context.requesterSessionBootstrap && !scopedHandoff
            && !admitOwnMachineAccount(installed, admission.actorAccountId, admission.custodianAccountId);
        if (foreignResume && (parsed.data.type !== 'resume-session' || !parsed.data.sessionId)) {
            return projectDaemonSpawnUnavailable('requester_session_custody_unavailable', 'Requester Session credential unavailable');
        }
        if (context?.authenticatedHomeSocket && !foreignResume && !binding?.handoffContinuation && !context.requesterSessionBootstrap) {
            // The local Action context is available only after the Account proof has been opened.
            const requester = readRequesterAccountActionContext(context.callerInputAuthorization);
            if (!requester || requester.accountEncryptionCurrentness.mode === 'e2ee' && !requester.credentials.encryption) {
                if (!boundary || !installed) throw createActionExecuteFailureError(createOwnMachineAccountKeysFailure());
                const mode = await runWithServerHttpBaseUrl(boundary.serverHttpBaseUrl, () =>
                    new ConnectedServiceCredentialHttpClient(installed).getAccountEncryptionMode({
                        signal: context.signal, throwOnTransportError: true,
                    }));
                if (mode === 'unknown') return projectDaemonSpawnUnavailable('requester_machine_admission_unavailable', 'Account encryption mode is unavailable');
                if (mode === 'e2ee') {
                    const method = providerSafe ? PRIVATE_SPAWN_SESSION_RPC_METHODS.providerSafe : PRIVATE_SPAWN_SESSION_RPC_METHODS.primary;
                    const machineId = (params.handoffTargetResume?.machineId ?? admission?.machineId)?.trim();
                    if (!machineId) return projectDaemonSpawnUnavailable('requester_machine_admission_unavailable', 'Requester Machine admission unavailable');
                    requireOwnMachineAccountKeyProof(installed, readProvenMachineRpcAccountRequestV1({ machineId, method }, input));
                }
            }
        }
        // Custody that reaches this private receiver belongs to the local caller: a Run, or a Session. The work of the
        // person signed in here starts or resumes a Session as their own click does, without it.
        const brought = resumeContext?.requesterSessionBootstrap;
        if (brought && await startsOnInstalledSignIn(installed, brought)) resumeContext = { ...resumeContext!, requesterSessionBootstrap: undefined };
        const lent = admittedSpawnData.type === 'resume-session' ? undefined : resumeContext?.requesterSessionBootstrap;
        const response = lent ? await runWithServerHttpBaseUrl(lent.serverHttpBaseUrl, () => startSessionWithOwnRequester<unknown>({
            parent: lent, context: resumeContext, isCurrent: () => lent.isCurrent(),
            unavailable: () => projectDaemonSpawnUnavailable('requester_session_custody_unavailable', 'Requester Session credential unavailable'),
            start: own => params.spawnLifecycleHandler(admittedSpawnData, { ...resumeContext, requesterSessionBootstrap: own }) }))
            : foreignResume && resumeContext ? await withRequesterSessionRuntime(admittedSpawnData, resumeContext,
            parsed.data.sessionId!, params.requesterSessionRuntime, params.spawnLifecycleHandler, (reason, custodyRefusal) => ({
                type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
                errorMessage: REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS[reason],
                runtimeFailureReason: 'runner_authority_unavailable',
                errorDetail: reason === 'requester_session_custody_unavailable'
                    ? projectRequesterSessionCustodyLaunchError(REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS[reason], custodyRefusal)
                    : { kind: 'launch_error', code: reason, message: REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS[reason] },
            }), boundary)
            : await params.spawnLifecycleHandler(admittedSpawnData, resumeContext);
        if (binding?.handoffContinuation && !launchAccepted && response && typeof response === 'object'
            && Reflect.get(response, 'type') === 'success') {
            const store = params.handoffTargetResume!.prepareJobStore;
            const job = await store.findByHandoffId(binding.handoffContinuation.handoffId);
            if (job?.schemaVersion === 2 && job.recordKind === 'prepared_target'
                && (job.resume.status === 'attempted' || job.resume.status === 'confirmed')
                && job.resume.attemptId === parsed.data.spawnNonce && job.terminal.status === 'open') return response;
            if (job) {
                await store.upgradeReadyV1ToPreparedV2({ jobId: job.jobId, sessionId: parsed.data.sessionId! });
                await store.transitionPredecessorV2(job.jobId, current => current.recordKind === 'prepared_target'
                    && current.resume.status === 'not_attempted' && current.terminal.status === 'open'
                    ? { ...current, transitionRevision: current.transitionRevision + 1, updatedAtMs: Date.now(),
                        resume: { status: 'preexisting_unowned' }, targetCleanup: { status: 'not_owned', reason: 'preexisting_or_adopted' } }
                    : null);
            }
            return projectDaemonSpawnUnavailable('session_handoff_launch_custody_unavailable', 'Prepared Session handoff runner was not launched');
        }
        // Resume and seeded-row attach preserve an existing Session identity.
        // Their creator already owns birth settlement; this RPC only launches
        // its runner and must not require a second fresh-create outcome.
        if (providerSafe || parsed.data.type === 'resume-session' || parsed.data.existingSessionId) {
            return response;
        }
        return await settlePrimaryFreshSpawn(response);
    };

    params.rpcHandlerManager.registerHandler(
        PRIVATE_SPAWN_SESSION_RPC_METHODS.providerSafe,
        async (input, context) => await handle(input, true, context),
    );
    params.rpcHandlerManager.registerHandler(
        PRIVATE_SPAWN_SESSION_RPC_METHODS.primary,
        async (input, context) => await handle(input, false, context),
    );
}
