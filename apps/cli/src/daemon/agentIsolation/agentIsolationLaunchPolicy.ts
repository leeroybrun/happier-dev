import { resolveMachineAgentExecutionPlacementV1 } from '@happier-dev/protocol/machines/agentIsolationV1';
import { realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { PluginError } from '@happier-dev/plugin-sdk/errors';
import type { ActionExecutorContext, MachineAgentIsolationOwnStatusV1, MachineAgentIsolationStatusV1 } from '@happier-dev/protocol';
import { readHostReviewedChildReceivingAdmissionV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { isCanonicalAbsolutePathInsideRoot } from '@/utils/path/expandHomeDirPath';
import type { HostAgentIsolationLaunchKind } from './agentIsolationLaunchKind';
import type { SessionMcpLocalContext } from '@/mcp/runtime/sessionMcpLocalTransport';
import type { RpcHandlerContext } from '@/api/rpc/types';
import type { MachineAccessRoleV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import type { RequesterWorkAttributionV1 } from '@/daemon/lifecycle/requesterWorkAttribution';
import { RequesterWorkAttributionV1Schema } from '@happier-dev/protocol/machines/requesterWorkAttributionV1';
import { logger } from '@/ui/logger';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readContextRetainedVerifiedExternalActionRequester, readRetainedVerifiedExternalActionRequester, type VerifiedExternalActionRequester } from './verifiedExternalActionRequester';
export { retainVerifiedExternalActionRequester, readRetainedVerifiedExternalActionRequester, type VerifiedExternalActionRequester } from './verifiedExternalActionRequester';
import type { AgentIsolationMemberNativeIdentity } from './agentIsolationNativeIdentity';
import type { AgentLaunchMaterialization } from './agentLaunchMaterials';
import type { AgentIsolationDaemonObservation, AgentIsolationMemberRequester } from './provisioning';
import { resolveUnixAgentLaunchCwd } from './unixAgentIdentityAdapter';
import { hasVerifiedIsolatedWorkerDirectoryTraverseAcl } from './reconcileIsolatedWorkerWorkspaceAccess';

/** Captured only by authenticated private root ingress; never an Action/RPC DTO. */
export type AuthenticatedLocalRootCustody = NonNullable<ActionExecutorContext['authenticatedLocalRootCustody']>;

/** Host child ingress has verified its exact admitted packet/job. Reconciles a
 * retained root binding, never grants an execution role or changes provenance. */
export type VerifiedReceivingChild = Readonly<{
    actorAccountId: string;
    custodianAccountId: string;
    machineId: string;
    installationId: string;
}>;

export type HostRequesterExecutionIdentity =
    /** Legacy tag for a present custodian or admitted Machine Manage grantee.
     * `machineManager` marks a Manage grantee who is not the custodian. */
    | Readonly<{ kind: 'owner_person'; requester: RequesterWorkAttributionV1; machineManager?: true }>
    | Readonly<{ kind: 'isolated'; requester: RequesterWorkAttributionV1;
        /** Legacy requester-authority marker; Machine policy decides native placement. */
        separationRequired: boolean;
        /** Verified present person, not a Session/Agent execution source. */
        presentPerson?: true;
        /** Verified Account automation, not a Session/Agent execution source. */
        accountAutomation?: true }>
    | Readonly<{ kind: 'unknown'; reason: 'requester_authority_unavailable' | 'session_requester_unavailable' }>;

type HostAgentIsolationRefusalReason = Extract<HostRequesterExecutionIdentity, { kind: 'unknown' }>['reason']
    | Extract<MachineAgentIsolationStatusV1, { kind: 'unavailable' }>['code']
    | 'owner_person_authority_required' | 'launch_probe_failed' | 'isolation_not_ready'
    | 'workspace_not_ready' | 'unsupported_platform' | 'agent_launch_kind_unavailable';

function throwNativeAdmissionRefusal(error: PluginError, reason: HostAgentIsolationRefusalReason,
    launchKind?: HostAgentIsolationLaunchKind, status?: HostAgentIsolationLaunchSnapshot['status']): never {
    try {
        logger.warnLocalFile('[P11] Native execution admission refused', { code: error.code, reason,
            ...(status ? { status: status.kind } : {}),
            ...(status?.kind === 'applying' ? { isolationPhase: status.phase } : {}),
            ...(launchKind ? { launchKind } : {}), phase: 'native_execution_admission' });
    } catch { /* File diagnostics cannot replace the original no-effect refusal. */ }
    throw error;
}

/** The daemon has not read this Machine's isolation policy yet (Machine
 * registration still settling). Unread is never "isolation off". */
export function isHostAgentIsolationPolicyUnread(snapshot: Pick<HostAgentIsolationLaunchSnapshot, 'status'> | undefined): boolean {
    return snapshot?.status.kind === 'unavailable' && snapshot.status.code === 'metadata_unavailable';
}

export function refuseIsolationNotReady(status: HostAgentIsolationLaunchSnapshot['status'], code: string,
    launchKind?: HostAgentIsolationLaunchKind): never {
    const reason = status.kind === 'unavailable' ? status.code : 'isolation_not_ready';
    // An unread policy fails closed as "this Machine is not ready yet", which a
    // later start can pass; it is not "isolation is required and not set up".
    const unread = reason === 'metadata_unavailable';
    throwNativeAdmissionRefusal(new PluginError({ code,
        message: unread ? 'This Machine is still starting' : 'Requester execution protection is unavailable', retryable: unread,
        details: { reason, status: status.kind, ...(status.kind === 'applying' ? { phase: status.phase }
            : unread ? { phase: 'native_execution_preparation' } : {}),
            ...(status.kind === 'unavailable' && status.probeFailure ? { probeFailure: status.probeFailure } : {}),
            ...(launchKind ? { launchKind } : {}) } }), reason, launchKind, status);
}

type HostRequesterActionContext = Readonly<Pick<RpcHandlerContext,
    'machineAdmission' | 'verifyMachineAdmissionCurrent' | 'callerInputAuthorization' | 'sessionActionOrigin'
    | 'requesterSessionBootstrap' | 'localActionContext'> & {
        authority?: RpcHandlerContext['callerAuthority']; signal?: AbortSignal;
        /** Retained nested host context when a local delegation also supplies its own context. */
        inheritedLocalActionContext?: RpcHandlerContext['localActionContext'];
        actionCaller?: NonNullable<RpcHandlerContext['localActionContext']>['actionCaller'];
        requesterWorkAttributionV1?: RequesterWorkAttributionV1;
        externalActionExecutionAuthorization?: RpcHandlerContext['callerInputAuthorization'];
        verifiedExternalActionRequester?: VerifiedExternalActionRequester;
        authenticatedLocalRootCustody?: AuthenticatedLocalRootCustody;
        admittedHostWorkflowRequester?: ActionExecutorContext['admittedHostWorkflowRequester'];
    }>;

/** Restore only host-private proof, never replace an existing receipt or guard. */
export function projectVerifiedExternalActionRequesterContext<T extends HostRequesterActionContext>(context: T): T & HostRequesterActionContext {
    const proof = readContextRetainedVerifiedExternalActionRequester(context);
    if (!proof || context.verifiedExternalActionRequester && context.verifyMachineAdmissionCurrent) return context;
    return { ...context, verifiedExternalActionRequester: context.verifiedExternalActionRequester ?? proof,
        ...(!context.machineAdmission && !context.verifyMachineAdmissionCurrent
            ? { verifyMachineAdmissionCurrent: proof.isCurrent } : {}) };
}

type HostAccountMachineCustody = Readonly<{
    accountId: string; custodianAccountId: string; machineId: string; installationId: string;
}>;

/** Host-private authority, never a request DTO or a caller-selected identity. */
export type HostRequesterExecutionIdentityInput = Readonly<{
    rpcContext?: RpcHandlerContext;
    actionContext?: HostRequesterActionContext;
    /** null is an observed unavailable binding; undefined permits verified closed binding qualification. */
    hostHomeServerIdentityId?: string | null;
    /** Verified physical receiver custody for routed work whose stamp retains its original child. */
    hostCustodianAccountId?: string | null;
    hostExecutionTarget?: Readonly<{ machineId: string; installationId: string }>;
    /** Already verified receiving child; physical custody still decides ownership. */
    verifiedReceivingChild?: VerifiedReceivingChild;
    /** Closed host composition only: same stored Account, authenticated current
     * Machine row and local installation, independently bound to the held Home.
     * This is Agent custody, never present-person proof or historical birth. */
    hostAccountAgent?: HostAccountMachineCustody;
    /** Closed ordinary API CLI workflow; authenticated API self, actual current
     * Machine/local installation and held Home, never a Session's bearer source. */
    hostAccountAutomation?: HostAccountMachineCustody;
    sessionRequester?: RequesterWorkAttributionV1;
    /** Retained birth Home, independent of attribution.serverId's saved-profile handle. */
    sessionRequesterHomeServerIdentityId?: string | null;
    /** Existing trusted Session runner's Machine binding; never inferred from Session ownership. */
    sessionCustodianAccountId?: string | null;
}>;

/** Invocation source survives nested host contexts independently of Account ownership. */
function readHostRequesterInvocationSource(input: Pick<HostRequesterExecutionIdentityInput,
    'rpcContext' | 'actionContext' | 'sessionRequester'>) {
    const context = input.rpcContext ?? input.actionContext;
    const binding = context?.callerInputAuthorization?.binding ?? input.actionContext?.externalActionExecutionAuthorization?.binding;
    const localContexts = [context?.localActionContext, input.actionContext?.inheritedLocalActionContext];
    const sessionOrigin = context?.sessionActionOrigin ?? binding?.sessionActionOrigin
        ?? input.actionContext?.externalActionExecutionAuthorization?.binding.sessionActionOrigin
        ?? localContexts.find(local => local?.externalActionExecutionAuthorization?.binding.sessionActionOrigin)
            ?.externalActionExecutionAuthorization?.binding.sessionActionOrigin;
    const isSessionCaller = (caller: HostRequesterActionContext['actionCaller']) => caller?.kind === 'session'
        || caller?.kind === 'workflowRun' && caller.authorization.principal.kind === 'session';
    const bindings = [binding, input.actionContext?.externalActionExecutionAuthorization?.binding,
        ...localContexts.map(local => local?.externalActionExecutionAuthorization?.binding)];
    // Attribution also describes ordinary host work. Only an unsigned private
    // root can explain it without an agent origin; identity qualification still
    // belongs to selectHostRequesterExecutionIdentity below.
    const localRoot = !binding && !input.actionContext?.externalActionExecutionAuthorization
        && !localContexts.some(local => local?.externalActionExecutionAuthorization)
        && (input.actionContext?.authenticatedLocalRootCustody
            ?? localContexts.find(local => local?.authenticatedLocalRootCustody)?.authenticatedLocalRootCustody);
    // A claimed host Workflow reuses the Account bootstrap for credentials.
    // Ingress knows its source. A Session origin still owns its own placement.
    const hostWorkflow = Boolean(input.rpcContext?.admittedHostWorkflowRequester
        || input.actionContext?.admittedHostWorkflowRequester
        || localContexts.some(local => local?.admittedHostWorkflowRequester));
    return {
        sessionOrigin,
        agentSource: !!sessionOrigin
            || localContexts.some(local => isSessionCaller(local?.actionCaller))
            || isSessionCaller(input.actionContext?.actionCaller)
            || !hostWorkflow && (!!input.sessionRequester || !!context?.requesterSessionBootstrap
                || !localRoot && (localContexts.some(local => !!local?.requesterWorkAttributionV1)
                    || !!input.actionContext?.requesterWorkAttributionV1))
            || bindings.some(candidate => candidate?.workflowActionOrigin?.sessionAuthority?.authorization.principal.kind === 'session'),
        inheritedAutomation: localContexts.some(local => local?.authority === 'account_automation'),
    };
}

/** Adapt only host-retained original ingress to the local invocation predicate.
 * Session source and nested automation remain automation, even under a person-shaped outer context. */
export function projectVerifiedExternalActionHostInvocation(
    context: ActionExecutorContext & HostRequesterActionContext,
): ActionExecutorContext | undefined {
    if (!context.externalActionExecutionAuthorization) return context;
    if (!readRetainedVerifiedExternalActionRequester(context.externalActionExecutionAuthorization)) return undefined;
    const source = readHostRequesterInvocationSource({ actionContext: context });
    if (source.agentSource || source.inheritedAutomation) return undefined;
    return { ...context, externalActionExecutionAuthorization: undefined };
}

/** Project ingress-owned child evidence; public/serialized child-shaped data
 * cannot carry the private requester facet or reviewed-child issuer proof. */
function readVerifiedReceivingChild(input: HostRequesterExecutionIdentityInput): VerifiedReceivingChild | null {
    if (input.verifiedReceivingChild) return input.verifiedReceivingChild;
    const reviewed = readHostReviewedChildReceivingAdmissionV1(
        input.rpcContext?.reviewedChildActionContext ?? input.rpcContext?.localActionContext ?? input.actionContext);
    if (reviewed) return reviewed;
    const authorization = (input.rpcContext ?? input.actionContext)?.callerInputAuthorization
        ?? input.actionContext?.externalActionExecutionAuthorization;
    const child = readRequesterAccountActionContext(authorization)?.deploymentChild;
    const target = input.hostExecutionTarget;
    if (!authorization || !child || !input.hostCustodianAccountId || !target
        || child.machineId !== target.machineId || child.installationId !== target.installationId) return null;
    return { actorAccountId: authorization.binding.accountId, custodianAccountId: input.hostCustodianAccountId,
        machineId: child.machineId, installationId: child.installationId };
}

/** Presence and Account equality come from verified ingress, never command/Session operands. */
export function selectHostRequesterExecutionIdentity(input: HostRequesterExecutionIdentityInput): HostRequesterExecutionIdentity {
    if (input.actionContext) input = { ...input,
        actionContext: projectVerifiedExternalActionRequesterContext(input.actionContext) };
    const unknown = (reason: Extract<HostRequesterExecutionIdentity, { kind: 'unknown' }>['reason']): HostRequesterExecutionIdentity =>
        ({ kind: 'unknown', reason });
    const context = input.rpcContext ?? input.actionContext;
    if (input.hostCustodianAccountId === null || input.hostHomeServerIdentityId === null)
        return unknown('requester_authority_unavailable');
    const hostAccount = input.hostAccountAgent ?? input.hostAccountAutomation;
    if (hostAccount) {
        if (input.hostAccountAgent && input.hostAccountAutomation || context || input.sessionRequester || !input.hostHomeServerIdentityId
            || !hostAccount.custodianAccountId) return unknown('requester_authority_unavailable');
        const requester = RequesterWorkAttributionV1Schema.safeParse({
            serverId: input.hostHomeServerIdentityId, accountId: hostAccount.accountId,
            machineId: hostAccount.machineId, installationId: hostAccount.installationId,
        });
        if (!requester.success) return unknown('requester_authority_unavailable');
        return { kind: 'isolated', requester: requester.data,
            separationRequired: requester.data.accountId !== hostAccount.custodianAccountId,
            ...(input.hostAccountAutomation ? { accountAutomation: true as const } : {}) };
    }
    const admission = context?.machineAdmission ?? context?.admittedHostWorkflowRequester
        ?? context?.localActionContext?.admittedHostWorkflowRequester
        ?? input.actionContext?.inheritedLocalActionContext?.admittedHostWorkflowRequester;
    const session = input.sessionRequester && RequesterWorkAttributionV1Schema.safeParse(input.sessionRequester);
    if (input.sessionRequester && !session?.success) return unknown('session_requester_unavailable');
    const originalRequester = input.actionContext?.verifiedExternalActionRequester;
    const binding = context?.callerInputAuthorization?.binding ?? input.actionContext?.externalActionExecutionAuthorization?.binding;
    const home = binding?.serverIdentityId ?? input.hostHomeServerIdentityId;
    if (binding && input.hostHomeServerIdentityId && binding.serverIdentityId !== input.hostHomeServerIdentityId)
        return unknown('requester_authority_unavailable');
    if (context?.signal?.aborted) return unknown('requester_authority_unavailable');
    const { agentSource, inheritedAutomation } = readHostRequesterInvocationSource(input);
    if (session?.success && (!input.sessionRequesterHomeServerIdentityId
        || home && input.sessionRequesterHomeServerIdentityId !== home)) return unknown('session_requester_unavailable');
    if (!context && session?.success) {
        return { kind: 'isolated', requester: session.data,
            separationRequired: !home || !input.sessionCustodianAccountId || session.data.accountId !== input.sessionCustodianAccountId };
    }
    const localContexts = [context?.localActionContext, input.actionContext?.inheritedLocalActionContext];
    const local = !admission && !binding && !originalRequester && !agentSource
        && !input.actionContext?.externalActionExecutionAuthorization
        && !localContexts.some(value => value?.externalActionExecutionAuthorization)
        ? input.actionContext?.authenticatedLocalRootCustody
            ?? localContexts.find(value => value?.authenticatedLocalRootCustody)?.authenticatedLocalRootCustody
        : undefined;
    if (local && (local.serverIdentityId !== input.hostHomeServerIdentityId
        || local.accountId !== input.hostCustodianAccountId
        || local.machineId !== input.hostExecutionTarget?.machineId
        || local.installationId !== input.hostExecutionTarget.installationId)) return unknown('requester_authority_unavailable');
    if ((!local && !context?.verifyMachineAdmissionCurrent) || !home) return unknown('requester_authority_unavailable');
    // Supported older Homes and direct authenticated Action HTTP do not carry a
    // raw-RPC receipt. Their ORIGINAL verified root explicitly names the actor
    // and custodian. Reconcile it with the held physical receiver, never infer
    // a requester from daemon credentials or fabricate a Machine role.
    const root = originalRequester?.authorization.binding;
    if (!admission && !local && (!root || !binding || !isDeepStrictEqual(root, binding)
        || input.hostHomeServerIdentityId !== root.serverIdentityId
        || input.hostCustodianAccountId !== root.custodianAccountId
        || input.hostExecutionTarget?.machineId !== root.machineId
        || input.hostExecutionTarget.installationId !== root.installationId)) return unknown('requester_authority_unavailable');
    const custody = admission ?? (root && { actorAccountId: root.accountId, custodianAccountId: root.custodianAccountId,
        machineId: root.machineId, installationId: root.installationId })
        ?? (local && { actorAccountId: local.accountId, custodianAccountId: local.accountId,
            machineId: local.machineId, installationId: local.installationId });
    if (!custody) return unknown('requester_authority_unavailable');
    const verifiedChild = readVerifiedReceivingChild(input);
    const retainedReceivingChild = verifiedChild?.actorAccountId === custody.actorAccountId
        && verifiedChild.custodianAccountId === custody.custodianAccountId
        && verifiedChild.machineId === custody.machineId
        && verifiedChild.installationId === custody.installationId;
    if (binding && (binding.accountId !== custody.actorAccountId || !retainedReceivingChild
        && (binding.machineId !== custody.machineId || binding.installationId !== custody.installationId
            || binding.custodianAccountId !== custody.custodianAccountId)))
        return unknown('requester_authority_unavailable');
    const target = input.hostExecutionTarget ?? custody;
    const requester = session?.success ? session.data : {
        serverId: home, accountId: custody.actorAccountId, machineId: target.machineId, installationId: target.installationId,
    };
    if ((!session?.success && requester.serverId !== home)
        || requester.machineId !== target.machineId || requester.installationId !== target.installationId)
        return unknown('session_requester_unavailable');
    const owner = requester.accountId === (input.hostCustodianAccountId ?? custody.custodianAccountId);
    const authority = input.rpcContext?.callerAuthority ?? input.actionContext?.authority
        ?? (local ? context?.localActionContext?.authority : undefined);
    const presentPerson = !agentSource && authority === 'present_user' && !inheritedAutomation;
    // Manage is full control of this physical Machine. Consume the admitted
    // role, never a role on another Machine or copied Agent/Session custody.
    // Approval replay retains Home's verified original root instead of raw RPC
    // admission. Both carry the same admitted role; raw admission takes precedence.
    const manager = !agentSource && (admission?.role ?? root?.admittedMachineRole) === 'manage'
        && custody.actorAccountId === requester.accountId
        && custody.machineId === target.machineId && custody.installationId === target.installationId
        && custody.custodianAccountId === (input.hostCustodianAccountId ?? custody.custodianAccountId);
    const unrestricted = owner || manager;
    if (presentPerson && unrestricted) return { kind: 'owner_person', requester, ...(owner ? {} : { machineManager: true as const }) };
    return { kind: 'isolated', requester, separationRequired: !unrestricted,
        ...(presentPerson ? { presentPerson: true as const } : {}),
        ...(!agentSource && authority === 'account_automation' ? { accountAutomation: true as const } : {}) };
}

/** Custodian and admitted Manage Account automation retain typed operations, not
 * person break-glass. Genuine Agent/Session custody never qualifies by role or Account equality. */
export function isHostRequesterUnrestrictedOwner(identity: HostRequesterExecutionIdentity): boolean {
    return identity.kind === 'owner_person' || identity.kind === 'isolated'
        && !identity.separationRequired && identity.accountAutomation === true;
}

// The installed process environment belongs to its Account. Machine Manage
// grants host operations separately from access to the custodian's credentials.
export function canPreviewInstalledMachineEnvironmentForHost(
    identity: HostRequesterExecutionIdentity,
    custodianAccountId: string | null | undefined,
): boolean {
    return identity.kind !== 'unknown' && identity.requester.accountId === custodianAccountId
        && isHostRequesterUnrestrictedOwner(identity);
}

/** Agent folder reads use Agent execution, even when the person can administer
 * the Machine's filesystem. This does not grant person break-glass to an Agent. */
export function resolveHostRequesterAgentExecutionIdentity(
    identity: HostRequesterExecutionIdentity,
): Exclude<HostRequesterExecutionIdentity, { kind: 'owner_person' }> {
    return identity.kind === 'unknown' ? identity : { kind: 'isolated', requester: identity.requester,
        separationRequired: identity.kind === 'isolated' && identity.separationRequired };
}

/** Agent execution consumes the Machine placement policy. Requester custody and
 * person/administration authority remain independent of execution placement. */
export function resolveHostRequesterAgentPlacementForHost(input: Readonly<{
    identity: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }>;
    snapshot?: Pick<HostAgentIsolationLaunchSnapshot, 'enabled' | 'memberProvisioning'>;
    platform?: NodeJS.Platform;
}>): 'daemon' | 'sharedAgent' | 'member' {
    return resolveMachineAgentExecutionPlacementV1({ policy: input.snapshot ?? { enabled: false },
        platform: input.platform ?? process.platform });
}

/** A committed member binding is ready independently of the shared agent user. */
export function projectMemberNativeOperationSnapshot(snapshot: HostAgentIsolationLaunchSnapshot | undefined): HostAgentIsolationLaunchSnapshot | undefined {
    return snapshot && { ...snapshot, status: { kind: 'effective', platform: 'linux' } };
}

export function isUnqualifiedSharedAgentIsolationStatus(status: HostAgentIsolationLaunchSnapshot['status'] | undefined): boolean {
    return status?.kind === 'unavailable' && status.code === 'provisioning_unavailable'
        && !status.setup && !status.prerequisite && !status.probeFailure;
}

/** The present custodian uses person placement except when opening the Shell of
 * their own Session recorded as a native member. An unread policy throws the same
 * retryable refusal Session launch returns, never a guessed placement.
 * Owner ruling 2026-11-27: a Manage grantee who is not the custodian gets their
 * own terminal as their member user where the policy places Agents as member
 * users, and keeps the person placement otherwise. */
export function resolveHostRequesterTerminalPlacementForHost(input: Readonly<{
    identity: HostRequesterExecutionIdentity;
    ownSessionRunsAsMember?: boolean;
    readPolicy: () => (Pick<HostAgentIsolationLaunchSnapshot, 'enabled' | 'memberProvisioning'>
        & Partial<Pick<HostAgentIsolationLaunchSnapshot, 'status'>>) | undefined;
    platform?: NodeJS.Platform;
}>): 'person' | 'daemon' | 'sharedAgent' | 'member' | undefined {
    if (input.identity.kind === 'owner_person' && !input.identity.machineManager && !input.ownSessionRunsAsMember) return 'person';
    if (input.identity.kind === 'unknown') return undefined;
    const snapshot = input.readPolicy();
    if (snapshot?.status && isHostAgentIsolationPolicyUnread({ status: snapshot.status }))
        refuseIsolationNotReady(snapshot.status, 'agent_isolation_unavailable', 'terminal');
    const placement = resolveMachineAgentExecutionPlacementV1({ policy: snapshot ?? { enabled: false },
        platform: input.platform ?? process.platform });
    if (input.identity.kind === 'owner_person') return placement === 'member' ? 'member' : 'person';
    return placement;
}

/** The identity a terminal runs as at its placement: a Manage grantee placed as
 * their member user runs as that separated member, exactly like a Use guest. */
export function resolveHostRequesterTerminalIdentityForHost(
    identity: Exclude<HostRequesterExecutionIdentity, { kind: 'unknown' }>,
    placement: ReturnType<typeof resolveHostRequesterTerminalPlacementForHost>,
): Exclude<HostRequesterExecutionIdentity, { kind: 'unknown' }> {
    return identity.kind === 'owner_person' && placement === 'member'
        ? { kind: 'isolated', requester: identity.requester, separationRequired: true, presentPerson: true }
        : identity;
}

/**
 * Ordinary host Workspace effects may also run directly for verified custodian
 * Agent work when the held Machine policy disables isolation. This placement
 * conveys no Manage, credential or person break-glass authority.
 */
export function canExecuteRequesterWorkspaceOnDaemonForHost(
    identity: HostRequesterExecutionIdentity,
    readPolicy?: () => Pick<HostAgentIsolationLaunchSnapshot, 'enabled' | 'memberProvisioning'> | undefined,
): boolean {
    if (isHostRequesterUnrestrictedOwner(identity)) return true;
    if (identity.kind !== 'isolated' || identity.separationRequired) return false;
    return isRequesterOwnWorkPlacedOnDaemonForHost(identity, readPolicy);
}

/**
 * Whether a deployment may read this requester's own checkout here. A person who may only use the Machine
 * does so where the owner turned isolation off (owner ruling 2026-11-23); who may deploy is decided before.
 */
export function canReadRequesterCheckoutOnDaemonForHost(
    identity: HostRequesterExecutionIdentity,
    readPolicy?: () => Pick<HostAgentIsolationLaunchSnapshot, 'enabled' | 'memberProvisioning'> | undefined,
): boolean {
    return isHostRequesterUnrestrictedOwner(identity) || isRequesterOwnWorkPlacedOnDaemonForHost(identity, readPolicy);
}

/** The requester of one Action together with the Machine policy's answer for work in their own Project folders. */
export function selectHostRequesterWorkspaceIdentity(
    input: HostRequesterExecutionIdentityInput,
    readPolicy?: () => Pick<HostAgentIsolationLaunchSnapshot, 'enabled' | 'memberProvisioning'> | undefined,
): HostRequesterExecutionIdentity & Readonly<{ canExecuteWorkspaceOnDaemon: boolean }> {
    const identity = selectHostRequesterExecutionIdentity(input);
    return { ...identity, canExecuteWorkspaceOnDaemon: canReadRequesterCheckoutOnDaemonForHost(identity, readPolicy) };
}

/**
 * A Home-admitted grantee's own Project and Session work runs on the daemon
 * exactly when the held Machine policy disables isolation (owner ruling
 * 2026-11-23: guests there run as the Machine owner). An unread policy, an
 * enabled policy and an enabled-but-unavailable policy never place on the
 * daemon. This conveys no Manage, credential or person break-glass authority.
 */
export function isRequesterOwnWorkPlacedOnDaemonForHost(
    identity: HostRequesterExecutionIdentity,
    readPolicy?: () => Pick<HostAgentIsolationLaunchSnapshot, 'enabled' | 'memberProvisioning'> | undefined,
): boolean {
    if (identity.kind !== 'isolated') return false;
    const snapshot = readPolicy?.();
    return snapshot !== undefined && resolveHostRequesterAgentPlacementForHost({ identity, snapshot }) === 'daemon';
}

function assertHostIsolationLaunchKindSupported(
    launchKind: HostAgentIsolationLaunchKind | undefined,
    refuse: (reason: 'unsupported_platform' | 'agent_launch_kind_unavailable') => never,
): void {
    // An Agent's runner-managed server (e.g. OpenCode `serve`) starts a new
    // process through the same prepared RunAs launch as Exec/ACP, so it runs as
    // the requester's own native identity. Attach adopts an existing process,
    // whose identity cannot be changed.
    if (launchKind === 'attach') {
        return refuse(process.platform !== 'linux' ? 'unsupported_platform' : 'agent_launch_kind_unavailable');
    }
}

/** Canonical early check also runs before native environment hooks can execute. */
export function assertHostRequesterExecutionAdmissionForHost(input: Readonly<{
    identity?: HostRequesterExecutionIdentity;
    personBreakGlass?: boolean;
    snapshot?: HostAgentIsolationLaunchSnapshot;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
}>): boolean {
    const identity = input.identity;
    const ownerBreakGlass = input.personBreakGlass === true && identity?.kind === 'owner_person';
    if (input.personBreakGlass && !ownerBreakGlass || identity?.kind === 'unknown') {
        const reason = identity?.kind === 'unknown' ? identity.reason : 'owner_person_authority_required';
        throwNativeAdmissionRefusal(new PluginError({ code: 'agent_isolation_unavailable',
            message: 'Requester execution protection is unavailable', retryable: false, details: { reason } }), reason, input.agentLaunchKind);
    }
    if (identity && !ownerBreakGlass && input.snapshot?.enabled && input.snapshot.status.kind !== 'effective') {
        refuseIsolationNotReady(input.snapshot.status, 'agent_isolation_unavailable', input.agentLaunchKind);
    }
    if (identity && !ownerBreakGlass && input.snapshot?.enabled) {
        const status = input.snapshot.status.kind;
        const launchKind = input.agentLaunchKind;
        assertHostIsolationLaunchKindSupported(launchKind, reason =>
            throwNativeAdmissionRefusal(new PluginError({ code: 'agent_isolation_unavailable',
                message: 'Requester execution protection is unavailable', retryable: false,
                details: { reason, status, ...(launchKind ? { launchKind } : {}) } }), reason, launchKind));
    }
    return ownerBreakGlass;
}

export type { HostAgentIsolationLaunchKind } from './agentIsolationLaunchKind';

export type HostAgentIsolationLaunchSnapshot = Readonly<{
    enabled: boolean;
    /** Explicit owner-reviewed future member creation; legacy enablement is not consent. */
    memberProvisioning?: 'linuxUsersV1';
    /** A prepared member operation carries its admitted native binding, without
     * claiming that the Machine's shared agent user is effective. */
    status: MachineAgentIsolationStatusV1 | Extract<MachineAgentIsolationOwnStatusV1, { protection: 'member_separated' }>['status'];
    /** Canonical Workspace-owner facts, never caller-supplied cwd enrollment. */
    workspaceRoots: readonly string[];
    /** Existing native setup observation, captured once by the operation owner. */
    daemonObservation?: AgentIsolationDaemonObservation | null;
    memberIdentity?: AgentIsolationMemberNativeIdentity;
    localTransport?: Readonly<{ agentUid: number; agentGid?: number; runtimeRoot?: string }>;
    launch?: Readonly<{
        managedHappierBinaryPath: string;
        runtimeHome: string;
        selectedEnvironmentKeys: readonly string[];
        /** Keys owned by the captured Agent's selected Provider binding. */
        providerEnvironmentKeys?: readonly string[];
        environment?: Readonly<Record<string, string>>;
        selectedMaterials: readonly Readonly<{ relativePath: string; contentBase64: string }>[];
        accountSettingsApplication?: import('./agentLaunchFrame').AgentLaunchAccountSettingsApplication;
        /** Live Session lease output; never Machine metadata or general env. */
        sessionMcpContext?: SessionMcpLocalContext;
        /** Marks that a single-command operation launch retired its ephemeral runtimeHome on clean exit. */
        onOperationRuntimeSelfRetired?: () => void;
    }>;
}>;

/** A read of the existing daemon/Workspace authorities; no independent store. */
export type HostAgentIsolationLaunchContext = Readonly<{
    requesterIdentity?: HostRequesterExecutionIdentity;
    /** Native Session custody is demanded before effects, not at service construction. */
    resolveRequesterIdentity?(signal?: AbortSignal): Promise<HostRequesterExecutionIdentity>;
    /** Machine launch default, or the selected executable on a prepared operation. */
    managedHappierBinaryPath?: string;
    memberManagedHappierBinaryPath?: string;
    /** Demand-only qualification at the native readiness/publication owner. */
    qualifyNativeReadiness?(input: Readonly<{ requesterIdentity?: HostRequesterExecutionIdentity; signal?: AbortSignal }>): Promise<void>;
    /** Read the already admitted native binding without setup or a readiness probe. */
    readMember?(input: Readonly<{ requesterIdentity: AgentIsolationMemberRequester;
        rpcContext?: RpcHandlerContext; signal?: AbortSignal }>): Promise<Readonly<{
        identity: AgentIsolationMemberNativeIdentity; daemonObservation: AgentIsolationDaemonObservation;
    }>>;
    /** Existing custodian-authorized setup owner. This does not admit a requester. */
    prepareMember?(input: Readonly<{ requesterIdentity: AgentIsolationMemberRequester;
        /** Already admitted role, retained only for refusal presentation. */
        requesterMachineRole?: MachineAccessRoleV1;
        rpcContext?: RpcHandlerContext; signal?: AbortSignal }>): Promise<Readonly<{
        identity: AgentIsolationMemberNativeIdentity; daemonObservation: AgentIsolationDaemonObservation;
        /** This attempt needed the existing native setup owner. */
        repaired?: true;
    }>>;
    /** Failed native launch only: return the typed refusal when a visible retry is needed. */
    onNativeLaunchFailure?(): Promise<'agent_isolation_unavailable' | undefined>;
    /** Daemon startup: resolves once the Machine's isolation policy metadata is
     * actually readable (or when the daemon stops / registration terminally settles). */
    awaitReadable?(): Promise<void>;
    /** Identity custody also exists when the optional Machine policy/transport
     * port is absent. Absence is not a disabled or effective policy snapshot. */
    read(): HostAgentIsolationLaunchSnapshot | undefined;
    /** The exact Session lease supplies material and live MCP authority. */
    prepareLaunch?(input: Readonly<{ requesterIdentity?: HostRequesterExecutionIdentity; sessionMcpContext?: SessionMcpLocalContext;
        agentNativeLaunch?: boolean;
        mcpLaunchMaterial?: AgentLaunchMaterialization & Readonly<{
            nativeIdentity: Pick<AgentIsolationMemberNativeIdentity, 'agentUid' | 'agentGid' | 'home'>;
        }>;
        signal?: AbortSignal }>): Promise<HostAgentIsolationLaunchContext>;
}>;

/** Read the executable from the context owner. Prepared snapshot-only contexts
 * also carry the selected executable with their native launch material. */
export function readHostAgentIsolationLaunchBinary(context: HostAgentIsolationLaunchContext): string | undefined {
    return context.managedHappierBinaryPath ?? context.read()?.launch?.managedHappierBinaryPath;
}

/** Resolve once at admission. Finite preparation carries this verified identity;
 * withdrawal is observed by the next admission, and cancellation stays local. */
export async function resolveHostRequesterExecutionIdentityForLaunch(input: Readonly<{
    context?: HostAgentIsolationLaunchContext; requesterIdentity?: HostRequesterExecutionIdentity; signal?: AbortSignal;
}>): Promise<HostRequesterExecutionIdentity | undefined> {
    input.signal?.throwIfAborted();
    const identity = input.requesterIdentity ?? (input.context?.resolveRequesterIdentity
        ? await input.context.resolveRequesterIdentity(input.signal)
            ?? { kind: 'unknown' as const, reason: 'requester_authority_unavailable' as const }
        : input.context?.requesterIdentity);
    input.signal?.throwIfAborted();
    return identity;
}

function createHostLaunchRefusal(input: Readonly<{
    requesterIdentity?: HostRequesterExecutionIdentity;
    agentNativeLaunch?: boolean;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
}>, status: HostAgentIsolationLaunchSnapshot['status']) {
    const code = input.requesterIdentity || input.agentNativeLaunch ? 'agent_isolation_unavailable' : 'workspace_exec_isolation_unavailable';
    const launchKind = input.agentLaunchKind ?? (input.agentNativeLaunch ? 'exec' : 'workspaceExec');
    return { code, launchKind, refuse(reason: HostAgentIsolationRefusalReason): never {
        throwNativeAdmissionRefusal(new PluginError({ code, message: 'Agent isolation cannot admit this launch', retryable: false,
            details: { reason, status: status.kind, launchKind } }), reason, launchKind);
    } };
}

function memberCanTraverseStat(
    entry: Readonly<{ uid: number; gid: number; mode: number; isDirectory(): boolean }>,
    member: Pick<AgentIsolationMemberNativeIdentity, 'agentUid' | 'agentGid'>,
): boolean {
    if (!entry.isDirectory()) return false;
    if (entry.uid === member.agentUid) return (entry.mode & 0o100) !== 0;
    if (entry.gid === member.agentGid) return (entry.mode & 0o010) !== 0;
    return (entry.mode & 0o001) !== 0;
}

/**
 * Verify every directory ancestor up to `/` grants member traverse bits via POSIX mode bits
 * OR a kernel-`ctimeNs`-verified POSIX ACL grant recorded by the live isolated-worker reconciler.
 * Any unreconciled or mutated directory returns `false` and falls back fail-closed to RunAs `resolve_cwd`.
 */
async function canMemberTraverseDirectoryChain(
    directoryPath: string,
    member: Pick<AgentIsolationMemberNativeIdentity, 'agentUid' | 'agentGid'>,
): Promise<boolean> {
    let current = directoryPath;
    while (true) {
        const entry = await stat(current, { bigint: true });
        if (!entry.isDirectory()) return false;
        const modeAllows = memberCanTraverseStat(
            { uid: Number(entry.uid), gid: Number(entry.gid), mode: Number(entry.mode), isDirectory: () => true },
            member,
        );
        if (!modeAllows && !hasVerifiedIsolatedWorkerDirectoryTraverseAcl({
            uid: member.agentUid,
            dev: entry.dev,
            ino: entry.ino,
            ctimeNs: entry.ctimeNs,
        })) {
            return false;
        }
        const parent = dirname(current);
        if (parent === current) return true;
        current = parent;
    }
}

function resolveMemberLaunchCwd(managedBinary: string, member: AgentIsolationMemberNativeIdentity,
    cwd: string, workspaceRoots: string[], refuseProbe: () => never, signal?: AbortSignal) {
    return resolveUnixAgentLaunchCwd(managedBinary, {
        v: 1, action: 'resolve_cwd', cwd, workspaceRoots,
        nativeIdentity: { username: member.username, agentUid: member.agentUid, agentGid: member.agentGid, home: member.home },
    }, signal).catch(() => {
        signal?.throwIfAborted();
        return refuseProbe();
    });
}

/** Prepare Project reads under the same retained member binding as the eventual launch. */
export function createMemberProjectAccess(input: Readonly<{
    context?: HostAgentIsolationLaunchContext;
    personBreakGlass?: boolean;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
}> & Omit<Parameters<NonNullable<HostAgentIsolationLaunchContext['prepareLaunch']>>[0], 'signal'>) {
    if (input.personBreakGlass || !input.context) return undefined;
    const context = input.context;
    const held = context.read();
    if (!held?.enabled || !held.memberIdentity) return undefined;
    return async (signal: AbortSignal) => {
        const prepared = context.prepareLaunch ? await context.prepareLaunch({ ...input, signal }) : context;
        const snapshot = prepared.read();
        const refuseProbe = () => createHostLaunchRefusal(input, held.status).refuse('launch_probe_failed');
        if (!snapshot?.memberIdentity || !snapshot.launch || !snapshot.localTransport) return refuseProbe();
        const { memberIdentity, launch } = snapshot;
        return {
            memberIdentity,
            agentIsolation: {
                requesterIdentity: input.requesterIdentity,
                onNativeLaunchFailure: prepared.onNativeLaunchFailure,
                // Project work borrows the admitted member binding. The Agent
                // retains custody of its selected files and MCP material.
                read: () => ({ ...snapshot, enabled: held.enabled, status: held.status,
                    memberProvisioning: held.memberProvisioning, launch: {
                    managedHappierBinaryPath: launch.managedHappierBinaryPath,
                    runtimeHome: launch.runtimeHome,
                    selectedEnvironmentKeys: [], selectedMaterials: [],
                } }),
            } satisfies HostAgentIsolationLaunchContext,
            async resolvePaths(cwd: string, root: string) {
                const result = await resolveMemberLaunchCwd(launch.managedHappierBinaryPath, memberIdentity, cwd, [root], refuseProbe, signal);
                if (result.status === 'unavailable' || !result.workspaceRoots[0]) return null;
                return [result.cwd, result.workspaceRoots[0]] as const;
            },
        };
    };
}

/** Host-only requester admission carried through Exec preparation. An absent
 * identity records an anonymous launch. Final placement still applies Workspace and Agent policy. */
export type HostRequesterLaunchAdmission = Readonly<{
    identity: HostRequesterExecutionIdentity | undefined;
}>;

/** Admit the final paths and native material. Exec supplies its earlier requester admission. */
export async function admitAgentIsolationLaunchForHost(input: Readonly<{
    context?: HostAgentIsolationLaunchContext;
    cwd?: string;
    /** Original host-admitted path, before Exec resolves a caller's cwd. */
    requestedCwd?: string;
    agentNativeLaunch?: boolean;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
    /** Host Exec qualifies Machine tools and daemon-owned Provider processes. */
    hostNativeLaunch?: 'machineSystemTool' | 'managedProvider';
    sessionMcpContext?: SessionMcpLocalContext;
    mcpLaunchMaterial?: NonNullable<Parameters<NonNullable<HostAgentIsolationLaunchContext['prepareLaunch']>>[0]>['mcpLaunchMaterial'];
    signal?: AbortSignal;
    requesterIdentity?: HostRequesterExecutionIdentity;
    personBreakGlass?: boolean;
}>, requesterAdmission?: HostRequesterLaunchAdmission): Promise<Readonly<{ snapshot: HostAgentIsolationLaunchSnapshot; cwd: string;
    onNativeLaunchFailure?: HostAgentIsolationLaunchContext['onNativeLaunchFailure'] }> | undefined> {
    input.signal?.throwIfAborted();
    const identity = requesterAdmission ? requesterAdmission.identity : await resolveHostRequesterExecutionIdentityForLaunch(input);
    if (input.personBreakGlass) {
        if (!requesterAdmission) {
            assertHostRequesterExecutionAdmissionForHost({ identity, personBreakGlass: true, agentLaunchKind: input.agentLaunchKind });
        }
        return undefined;
    }
    // A daemon-owned Provider with no Workspace or Agent intent uses the
    // daemon's placement without reading or qualifying Agent readiness.
    const rootFreeHostLaunch = !identity && input.hostNativeLaunch !== undefined
        && input.cwd === undefined && input.requestedCwd === undefined
        && !input.agentNativeLaunch && input.agentLaunchKind === undefined;
    if (rootFreeHostLaunch && input.hostNativeLaunch === 'managedProvider') return undefined;
    if (!requesterAdmission?.identity) {
        await input.context?.qualifyNativeReadiness?.({ requesterIdentity: identity, signal: input.signal });
    }
    let snapshot = input.context?.read();
    if (!requesterAdmission) assertHostRequesterExecutionAdmissionForHost({ identity, agentLaunchKind: input.agentLaunchKind });
    if (!snapshot?.enabled || rootFreeHostLaunch) return undefined;
    const admittedSnapshot = snapshot;
    const { code, launchKind, refuse } = createHostLaunchRefusal({ ...input, requesterIdentity: identity }, admittedSnapshot.status);
    let onNativeLaunchFailure = input.context?.onNativeLaunchFailure;
    const requestedCwd = input.requestedCwd ?? input.cwd ?? process.cwd();
    const workspaceNotReady = (branch: 'requested_cwd_invalid' | 'cwd_unavailable' | 'workspace_roots_empty' | 'root_invalid' | 'root_unavailable' | 'root_escape', root?: string): never => {
        try {
            logger.warnLocalFile('[P11] Workspace admission refused', {
                branch, cwd: input.cwd ?? requestedCwd, requestedCwd,
                ...(root ? { root } : {}),
                ...(process.geteuid ? { effectiveUid: process.geteuid() } : {}),
            });
        } catch { /* File diagnostics must preserve the original refusal. */ }
        return refuse('workspace_not_ready');
    };
    if (!isAbsolute(requestedCwd) || requestedCwd.includes('\u0000')) return workspaceNotReady('requested_cwd_invalid');
    const requireReady = () => {
        if (process.platform !== 'linux') return refuse('unsupported_platform');
        if (admittedSnapshot.status.kind !== 'effective') return refuseIsolationNotReady(admittedSnapshot.status, code, launchKind);
        assertHostIsolationLaunchKindSupported(launchKind, refuse);
    };
    const prepare = async () => {
        const prepared = await input.context!.prepareLaunch!({ requesterIdentity: identity,
            sessionMcpContext: input.sessionMcpContext, mcpLaunchMaterial: input.mcpLaunchMaterial,
            agentNativeLaunch: input.agentNativeLaunch, signal: input.signal });
        input.signal?.throwIfAborted();
        const projection = prepared.read();
        onNativeLaunchFailure = prepared.onNativeLaunchFailure ?? onNativeLaunchFailure;
        if (!projection) return refuse('launch_probe_failed');
        // Preparation supplies roots and native material, never a new policy
        // decision for work already admitted under this snapshot.
        snapshot = { ...projection, enabled: admittedSnapshot.enabled,
            memberProvisioning: admittedSnapshot.memberProvisioning, status: admittedSnapshot.status };
    };
    const requesterLaunch = !!identity || !!input.agentNativeLaunch || input.agentLaunchKind !== undefined;
    if (requesterLaunch) {
        requireReady();
        if (input.context?.prepareLaunch) await prepare();
    }
    const launchCwd = input.cwd ?? requestedCwd;
    const member = requesterLaunch ? snapshot.memberIdentity : undefined;
    let canonicalCwd: string | null;
    const memberRoots = new Map<string, string | null>();
    if (member) {
        if (!snapshot.launch || !snapshot.localTransport) return refuse('launch_probe_failed');
        // The retained home and Workspace roots belong to the selected member. Other
        // roots still belong to the daemon's Workspace projection.
        const workspaceRoots = snapshot.workspaceRoots.filter(root => isAbsolute(root) && !root.includes('\0')
            && (isCanonicalAbsolutePathInsideRoot(member.home, root)
                || isCanonicalAbsolutePathInsideRoot(member.workspaceRoot, root)));
        let resolvedDirect: Readonly<{ cwd: string; workspaceRoots: readonly (string | null)[] }> | null = null;
        if (!isCanonicalAbsolutePathInsideRoot(member.home, launchCwd)) {
            try {
                const directCwd = await realpath(launchCwd);
                const resolvedLaunchCwd = resolve(launchCwd);
                const traversable = await canMemberTraverseDirectoryChain(directCwd, member)
                    && (resolvedLaunchCwd === directCwd || await canMemberTraverseDirectoryChain(resolvedLaunchCwd, member));
                if (traversable) {
                    const directResults = await Promise.all(workspaceRoots.map(async (root) => {
                        try {
                            return { ok: true as const, path: await realpath(root) };
                        } catch (error) {
                            const code = error && typeof error === 'object' ? (error as NodeJS.ErrnoException).code : undefined;
                            const lexicalMatch = isCanonicalAbsolutePathInsideRoot(root, launchCwd)
                                || isCanonicalAbsolutePathInsideRoot(root, directCwd);
                            if (!lexicalMatch && (code === 'ENOENT' || code === 'ENOTDIR')) {
                                return { ok: true as const, path: null };
                            }
                            return { ok: false as const };
                        }
                    }));
                    const fallbackNeeded = directResults.some(entry => !entry.ok);
                    if (!fallbackNeeded) {
                        resolvedDirect = { cwd: directCwd, workspaceRoots: directResults.map(entry => (entry.ok ? entry.path : null)) };
                    }
                }
            } catch { /* Member-private traversal or missing path falls back to RunAs below. */ }
        }
        if (resolvedDirect) {
            canonicalCwd = resolvedDirect.cwd;
            for (const [index, root] of workspaceRoots.entries()) {
                const canonical = resolvedDirect.workspaceRoots[index];
                if (canonical !== undefined) memberRoots.set(root, canonical);
            }
        } else {
            const result = await resolveMemberLaunchCwd(snapshot.launch.managedHappierBinaryPath, member, launchCwd,
                workspaceRoots, () => refuse('launch_probe_failed'), input.signal);
            if (result.status === 'unavailable') return workspaceNotReady(result.reason,
                result.reason === 'root_unavailable' ? workspaceRoots[result.rootIndex] : undefined);
            canonicalCwd = result.cwd;
            for (const [index, root] of workspaceRoots.entries()) {
                const canonical = result.workspaceRoots[index];
                if (canonical !== undefined) memberRoots.set(root, canonical);
            }
        }
    } else {
        canonicalCwd = await realpath(launchCwd).catch(() => null);
        if (!canonicalCwd) return workspaceNotReady('cwd_unavailable');
    }
    if (snapshot.workspaceRoots.length === 0) {
        return requesterLaunch || input.hostNativeLaunch === 'managedProvider'
            ? workspaceNotReady('workspace_roots_empty')
            : undefined;
    }
    let workspaceExec = false;
    let resolvedRootCount = 0;
    let firstMissingRoot: string | undefined;
    for (const root of snapshot.workspaceRoots) {
        if (!isAbsolute(root)) return workspaceNotReady('root_invalid', root);
        const lexicalMatch = isCanonicalAbsolutePathInsideRoot(root, requestedCwd);
        let canonicalRoot: string | null;
        if (memberRoots.has(root)) {
            canonicalRoot = memberRoots.get(root) ?? null;
            if (canonicalRoot === null) {
                if (lexicalMatch) return workspaceNotReady('root_unavailable', root);
                firstMissingRoot ??= root;
                continue;
            }
        } else {
            try {
                canonicalRoot = await realpath(root);
            } catch (error) {
                const errCode = typeof error === 'object' && error !== null && 'code' in error
                    ? (error as { code?: unknown }).code : undefined;
                if (lexicalMatch || (errCode !== 'ENOENT' && errCode !== 'ENOTDIR')) {
                    return workspaceNotReady('root_unavailable', root);
                }
                firstMissingRoot ??= root;
                continue;
            }
        }
        resolvedRootCount += 1;
        const canonicalMatch = isCanonicalAbsolutePathInsideRoot(canonicalRoot, canonicalCwd);
        if (lexicalMatch && !canonicalMatch) return workspaceNotReady('root_escape', root);
        workspaceExec ||= canonicalMatch;
    }
    // Deleted roots protect nothing: with none left, this is the same as no registered root.
    if (resolvedRootCount === 0) {
        return requesterLaunch || input.hostNativeLaunch === 'managedProvider'
            ? workspaceNotReady('root_unavailable', firstMissingRoot)
            : undefined;
    }
    if (!workspaceExec && input.hostNativeLaunch === 'managedProvider') return workspaceNotReady('root_escape');
    // An explicit kind is issued by a trusted native/Project owner. Its admitted
    // Workspace can belong to a different requester from the daemon's held
    // Account projection; absence there must never downgrade it to host code.
    if (!identity && !input.agentNativeLaunch && input.agentLaunchKind === undefined && !workspaceExec) return undefined;
    // Anonymous host Exec is first classified by its existing Workspace roots;
    // unrelated host work never acquires Session material.
    if (!requesterLaunch) {
        requireReady();
        if (input.context?.prepareLaunch) await prepare();
    }
    if (!snapshot.launch || !snapshot.localTransport) return refuse('launch_probe_failed');
    return { snapshot, cwd: canonicalCwd, ...(onNativeLaunchFailure ? { onNativeLaunchFailure } : {}) };
}
