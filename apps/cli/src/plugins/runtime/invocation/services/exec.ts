import { managedServiceUnavailable } from './managedServiceUnavailable';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { PluginAgentCliReadinessServiceForHost } from '../../context/agents';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import { realpath } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { createSessionNativeDirectory } from '@/utils/fs/unixPathAccess';
import { transformAgentLaunchFrameEnvironment, type AgentLaunchNativeSocketDirectory } from '@/daemon/agentIsolation/agentLaunchFrame';
import { configuration } from '@/configuration';
import { readHostedSessionScope, sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import type { ManagedExecutableRef } from '@happier-dev/plugin-sdk/managed-services';
import type { AgentCliReadinessService as PluginAgentCliReadinessService, ExecService, PluginExecSpawnRequest, PluginProcessHandle, PluginProcessResult, SystemToolsService as PluginSystemToolsService } from '@happier-dev/plugin-sdk/exec';
import type { PluginFramedBytesClient, PluginJsonRpcClient, PluginJsonRpcConnection, PluginJsonRpcConnectionSpec, PluginJsonStreamClient, PluginLoopbackWebSocketJsonClient, PluginProtocolClientHandle, PluginProtocolClientSpec, PluginProtocolClientSpecByKind, ProtocolClientsService } from '@happier-dev/plugin-sdk/exec/protocol-clients';
import type { PluginPath } from '@happier-dev/plugin-sdk';
import { isPluginError, PluginError } from '@happier-dev/plugin-sdk/errors';
import { resolveWindowsCommandInvocation } from '@happier-dev/cli-common/process';
import type {
    ExecProcessHandleV1,
    ExecRunResultV1,
    ExecSystemToolServiceV1,
    SystemToolLaunchGrantV1,
} from '../../exec/privateContract';

import { createJsonRpcProcessClient } from '../../exec/jsonRpc';
import { createJsonStreamProcessClient } from '../../exec/jsonStream';
import { createFramedBytesProcessClient } from '../../exec/framedBytes';
import {
    createLoopbackWebSocketJsonClient,
    createLoopbackWebSocketHandshakeClient,
} from '../../exec/loopbackWebSocket';
import {
    associateSupervisedPluginProcessHandleForHost,
    spawnSupervisedPluginProcess,
    type SupervisedPluginProcess,
    type SupervisedPluginGracefulStop,
} from '../../exec/processSupervisor';
import { prepareWindowsProcessLaunchCustody, resolveProcessCustodySupportExecutable, type ProcessCustodySpawnSpec } from '@/subprocess/supervision/processCustody';
import { resolveSessionProcessHolderLaunch, trackSessionManagedProcess, type SessionHolderRole } from '@/subprocess/supervision/sessionHolder';
import { resolveNativeAgentRootExitGraceMs } from '@/subprocess/supervision/terminationPolicy';
import { readSessionTargetPlacement, resolveSessionHostCwd } from '@/subprocess/supervision/sessionTargetRelay';
import { createSessionHolderAdoption, JSON_RPC_INITIALIZE_HANDSHAKE, JSON_STREAM_ADOPT_HANDSHAKES } from '@/subprocess/supervision/sessionHolderAdoption';
import {
    PluginExecClientError,
    createPluginExecClientExitError,
    createPluginExecClientAbortError,
    execWorkingDirectoryRefusalMessage,
    projectPluginExecSpawnFailure,
    sanitizeExecDiagnosticText,
} from '../../exec/errors';
import type { HostRuntimeLimitMeasurementRecorder } from '@/agent/runtime/state/runtimeLimitMeasurement';
import type { SpawnFailureLimitsReader } from '@/processes/spawnFailure/classifySpawnFailure';
import { validateEnvVarRecordStrict } from '@/terminal/runtime/envVarSanitization';
import type { ProjectNativeToolchainInput, ProjectNativeToolchainIo, ProjectNativePluginAdapterInput } from '@/workspaces/toolchain/prepareProjectNativeToolchain';
import type { ProjectSecretReferenceEnvironmentInput } from '@/settings/secrets/secretReferenceOverlay';
import { PROCESS_OWNER_ENV_KEY, formatProcessOwnerTag, parseProcessOwnerTag, readHostProcessOwnerTag, withHostProcessOwnerEnvironment, withProcessOwnerEnvironment, type ProcessOwnerRef } from '@/processes/ownerTag';
import { buildCgroupProcessLaunchSpec, prepareCgroupProcessLaunchScope, readCurrentLinuxDaemonScopeUnit, type LinuxProcessLaunchScope } from '@/daemon/platform/linux/linuxProcessLaunchScope';
import { createHappierLinuxScopeName } from '@/daemon/platform/linux/systemdUserResourceGovernor';
import type { OwnerRemainderPort } from '@/daemon/processes/endOwnerRemainder';
import { logger } from '@/ui/logger';
import { admitAgentIsolationLaunchForHost, createMemberProjectAccess, assertHostRequesterExecutionAdmissionForHost, resolveHostRequesterExecutionIdentityForLaunch, resolveHostRequesterAgentExecutionIdentity, resolveHostRequesterAgentPlacementForHost, type HostAgentIsolationLaunchContext, type HostAgentIsolationLaunchKind, type HostRequesterExecutionIdentity, type HostRequesterLaunchAdmission } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { githubCliPathEnvironment, resolveGithubCliFallback } from '@/capabilities/cliAuth/githubCliFallback';
import { buildMemberAgentExecutionPath } from '@/capabilities/installJobs/memberAgentExecutionPath';
import { createUnixAgentIdentityLaunch } from '@/daemon/agentIsolation/unixAgentIdentityAdapter';
import { selectRequiredAgentLaunchFiles } from '@/daemon/agentIsolation/requiredLaunchFiles';
import type { SessionMcpLocalContext } from '@/mcp/runtime/sessionMcpLocalTransport';
import type { consumeDeploymentExecEnvForHost, HostDeploymentRuntimeProjectionV1,
    HostRuntimeDockerTuple, HostRuntimeProjectedDockerInput } from '@/deployments/secrets/deploymentExecEnvPort';
import { carryNativeDockerContextSelectionForHost } from '@/deployments/secrets/environmentRegistryConfig';
import { createProviderRedactionLease, type ProviderRedactionLease } from '@/providers/spawn/redaction';
import { registerSessionTranscriptSecret } from '@/api/session/client/transport/transcriptSecretRedaction';
import type { LinuxUserSessionEnvironment } from '@/utils/processEnv/environmentKeys';
import { buildScopedProcessEnv, mergeProcessEnv, stripUnsetEnvironmentVariables } from '@/utils/processEnv/buildScopedProcessEnv';
import { resolveGitIdentityProcessEnvironment, type AgentLaunchGitIdentity } from '@/scm/gitIdentity';
import { gitTurnIdentityFileForLaunch, withGitTurnIdentity } from '@/scm/gitTurnIdentity';
import { createHostScmCommandRunner } from '@/scm/runtime';
import { awaitExecLaunchPreparation } from './execLaunchPreparation';

type AgentNativeLaunchQualifier = NonNullable<NonNullable<Parameters<ExecService['spawn']>[1]>['nativeLaunch']>;
type McpLaunchMaterial = (NonNullable<Parameters<NonNullable<HostAgentIsolationLaunchContext['prepareLaunch']>>[0]['mcpLaunchMaterial']>
    & Readonly<{ nativeSocketDirectory?: AgentLaunchNativeSocketDirectory }>) | undefined;
type HostExecOptions = NonNullable<Parameters<ExecService['run']>[1]> & {
    beforeSpawn?: (signal: AbortSignal) => Promise<void>;
};

/** Host invocation authority, never an SDK request or launch option. */
export type HostPluginExecExecutionKind = 'person_break_glass' | 'machine_native';

const INTERNAL_PROTOCOL_GRACEFUL_DISPOSERS = new WeakMap<PluginProtocolClientHandle<'jsonRpc'>,
    (beforeTerminate: SupervisedPluginGracefulStop) => Promise<void>>();

/** Host resolution and preparation supply this evidence only before process dispatch. */
function withExecLaunchNotStarted(error: unknown): unknown {
    if (!isPluginError(error)) return error;
    const refusal = new PluginError(error.data, { cause: error });
    Object.defineProperty(refusal, 'execLaunch', { value: 'notStarted', enumerable: true });
    Object.defineProperty(refusal, 'data', {
        value: Object.freeze({ ...refusal.data, execLaunch: 'notStarted' as const }), enumerable: true,
    });
    return refusal;
}

/** Register a host-owned protocol handle that is not spawned by this Exec service (a workspace-source process). */
export function registerPluginProtocolClientGracefulDisposerForHost(handle: PluginProtocolClientHandle<'jsonRpc'>,
    dispose: (beforeTerminate: SupervisedPluginGracefulStop) => Promise<void>): void {
    INTERNAL_PROTOCOL_GRACEFUL_DISPOSERS.set(handle, dispose);
}

/** The supervisor's existing termination grace contains the entire protocol stop. */
export async function disposePluginProtocolClientGracefullyForHost(
    handle: PluginProtocolClientHandle<'jsonRpc'>,
    beforeTerminate: SupervisedPluginGracefulStop,
): Promise<void> {
    const dispose = INTERNAL_PROTOCOL_GRACEFUL_DISPOSERS.get(handle);
    if (!dispose) throw new PluginError({ code: 'plugin_exec_protocol_custody_unavailable', message: 'Protocol client is not owned by this host execution service' });
    await dispose(beforeTerminate);
}

/** Prepared by the host Project owner, never accepted from an SDK Exec request. */
export type HostProjectNativeLaunchAdmission =
    | Readonly<{
        status: 'ready';
        reviewedEffectDigest: string;
        /** Complete private input from the Project composition owner, before native replacement. */
        launchEnvironment?: Readonly<Record<string, string>>;
        /** Captured finite/Session purpose admission; invoked once at the actual process boundary. */
        produceProcessEnvironment?: import('@/daemon/connectedServices/materialize/processConnectedAccountEnvironment').ConnectedAccountProcessEnvironmentProducer;
        verifyCurrent?: () => Promise<void>;
        toolchain: Omit<ProjectNativeToolchainInput, 'cwd' | 'env' | 'signal' | 'pluginAdapter'>;
        nativeAdapter?: Omit<ProjectNativePluginAdapterInput, 'launch'>;
        secretReferences?: ProjectSecretReferenceEnvironmentInput;
    }>
    | Readonly<{
        status: 'refused';
        kind: 'unavailable' | 'unsupported' | 'binding_unavailable' | 'approval_pending'
            | 'effect_changed' | 'native_failed' | 'cancelled' | 'child_required';
        code: string;
        operationId?: string;
    }>;

export type HostPluginExecLaunchOptions = Readonly<{
    signal?: AbortSignal;
    nativeLaunch?: AgentNativeLaunchQualifier;
    projectLaunch?: HostProjectNativeLaunchAdmission;
    /** The selected native adapter's invocation, not the original Agent's. */
    nativeExecutableOwner?: ExecService;
    prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation;
    /** Held invocation context, or null to use the Exec service's own host identity; never SDK data. */
    agentIsolation: HostAgentIsolationLaunchContext | null;
    /** Actual target-daemon P41 candidate capture; never public Exec data. */
    deploymentRuntimeProjection?: HostDeploymentRuntimeProjectionV1;
    /** Effective local runner values, eligible only after native identity admission. */
    linuxUserSessionEnvironment?: LinuxUserSessionEnvironment;
}>;

export type HostAgentNativeLaunchPreparation = (
    signal: AbortSignal,
    cwd?: string,
    environment?: Readonly<Record<string, string>>,
    prepareMemberProjectAccess?: ReturnType<typeof createMemberProjectAccess>,
) => Promise<Readonly<{
    projectLaunch?: HostProjectNativeLaunchAdmission;
    nativeExecutableOwner?: ExecService;
    gitIdentity?: AgentLaunchGitIdentity;
    /** The Project has setup steps that this start left out because nobody could be asked. */
    setupLeftOut?: true;
}> | undefined>;

/** Placement selected by native admission; callers cannot manufacture an identity. */
export type HostAgentNativeMcpPlacement =
    | Readonly<{ kind: 'direct'; nativeAdmission: HostAgentIsolationLaunchContext }>
    | Readonly<{
        kind: 'prepared';
        nativeAdmission: HostAgentIsolationLaunchContext;
        localTransport: NonNullable<NonNullable<ReturnType<HostAgentIsolationLaunchContext['read']>>['localTransport']>;
        managedHappierBinaryPath: string;
        runtimeHome: string;
    }>;

type NativeLaunchQualifiers = WeakSet<object>;
const INTERNAL_NATIVE_LAUNCH_QUALIFIERS = new WeakMap<ExecService, NativeLaunchQualifiers>();
const INTERNAL_NATIVE_SESSION_CONTEXTS = new WeakMap<object, () => SessionMcpLocalContext | undefined>();
const INTERNAL_NATIVE_MCP_MATERIAL = new WeakMap<object, () => McpLaunchMaterial>();
// Captured admission and prepared material belong to the exact native launch
// qualifier, never to another launch using the same Exec service.
const INTERNAL_NATIVE_OPERATIONS = new WeakMap<object, Readonly<{
    operation?: HostAgentIsolationLaunchContext;
    admission?: HostAgentIsolationLaunchContext;
}>>();
type HostResolvedAgentLaunchAuthorizer = (
    launch: ResolvedAgentExecLaunch,
    signal?: AbortSignal,
    nativeLaunch?: AgentNativeLaunchQualifier,
    agentLaunchKind?: HostAgentIsolationLaunchKind,
    mcpLaunchMaterial?: McpLaunchMaterial,
) => Promise<HostAuthorizedPluginExecLaunch>;
const INTERNAL_RESOLVED_AGENT_LAUNCH_AUTHORIZERS = new WeakMap<ExecService, Readonly<{
    signal: AbortSignal;
    nativeMcpPlacement?: true;
    admit(kind: HostAgentIsolationLaunchKind, signal?: AbortSignal): Promise<HostAgentNativeMcpPlacement | null | undefined>;
    prepareProject?(project: AgentProjectLaunch, signal?: AbortSignal, nativeLaunch?: AgentNativeLaunchQualifier): Promise<AgentProjectPreparation>;
    authorize: HostResolvedAgentLaunchAuthorizer;
}>>();

/** A captured incarnation's host-only native authority, never an SDK grant. */
export type HostAgentNativeLaunchAuthority = Readonly<{
    signal: AbortSignal;
    admit(signal?: AbortSignal): Promise<void>;
    authorize(launch: ResolvedAgentExecLaunch, signal?: AbortSignal): Promise<HostAuthorizedPluginExecLaunch>;
    /** Finds a program as the Session's own user, who may not be the user this process runs as. */
    resolveSystemTool(request: Parameters<PluginSystemToolsService['resolve']>[0]): Promise<HostResolvedSystemToolExecutable>;
}>;

export function requireAgentNativeLaunchAuthorityForHost(authority: HostAgentNativeLaunchAuthority | null | undefined,
    kind: HostAgentIsolationLaunchKind = 'attach'): HostAgentNativeLaunchAuthority {
    if (!authority) assertHostRequesterExecutionAdmissionForHost({
        identity: { kind: 'unknown', reason: 'requester_authority_unavailable' }, agentLaunchKind: kind,
    });
    // The canonical unknown admission above always throws.
    return authority!;
}

export function captureAgentNativeLaunchAuthorityForHost(service: ExecService,
    kind: HostAgentIsolationLaunchKind, lifetime?: AbortSignal,
    readMcpLaunchMaterial?: () => McpLaunchMaterial,
    nativeLaunch?: AgentNativeLaunchQualifier): HostAgentNativeLaunchAuthority | null {
    const authority = INTERNAL_RESOLVED_AGENT_LAUNCH_AUTHORIZERS.get(service);
    if (!authority) return null;
    const capturedSignal = lifetime && lifetime !== authority.signal ? AbortSignal.any([authority.signal, lifetime]) : authority.signal;
    const combined = (signal?: AbortSignal) => signal ? AbortSignal.any([capturedSignal, signal]) : capturedSignal;
    return Object.freeze({ signal: capturedSignal,
        admit: async signal => { await authority.admit(kind, combined(signal)); },
        authorize: (launch, signal) => authorizeResolvedAgentNativeExecLaunchForHost(service, launch, combined(signal), nativeLaunch, kind,
            readMcpLaunchMaterial?.()),
        resolveSystemTool: request => resolvePluginExecSystemToolForHost(service, { ...request, signal: combined(request.signal) }),
    });
}

/** Project an existing invocation's admitted placement without selecting another requester. */
export async function admitAgentNativeMcpPlacementForHost(service: ExecService, signal?: AbortSignal): Promise<HostAgentNativeMcpPlacement | null> {
    const authority = INTERNAL_RESOLVED_AGENT_LAUNCH_AUTHORIZERS.get(service);
    if (!authority?.nativeMcpPlacement) return null;
    const placement = await authority.admit('exec', signal);
    return placement === undefined ? fail('agent_isolation_unavailable', 'Admitted native transport is unavailable') : placement;
}

function assertNativeLaunchQualifier(qualifiers: NativeLaunchQualifiers, nativeLaunch?: AgentNativeLaunchQualifier): void {
    if (nativeLaunch === undefined) return;
    if (typeof nativeLaunch !== 'object' || nativeLaunch === null || !qualifiers.has(nativeLaunch)) {
        fail('plugin_exec_native_launch_qualifier_invalid', 'Native Agent launch qualifier does not belong to this Exec service');
    }
}

type NativeHolderLaunch = Readonly<{ role: SessionHolderRole; providerEnvironmentKeys?: readonly string[] }>;
const INTERNAL_NATIVE_HOLDER_LAUNCHES = new WeakMap<object, NativeHolderLaunch>();
const INTERNAL_NATIVE_LAUNCH_CUSTODY = new WeakMap<AgentNativeLaunchQualifier, ReturnType<typeof createNativeProcessCustodyForHost>>();
const AUXILIARY_HOLDER_LAUNCH: NativeHolderLaunch = Object.freeze({ role: 'auxiliary' });

/** Placement inputs for the exact native launch this host qualified. */
export function readAgentNativeHolderLaunchForHost(nativeLaunch: unknown): NativeHolderLaunch {
    return typeof nativeLaunch === 'object' && nativeLaunch !== null
        ? INTERNAL_NATIVE_HOLDER_LAUNCHES.get(nativeLaunch) ?? AUXILIARY_HOLDER_LAUNCH : AUXILIARY_HOLDER_LAUNCH;
}

/** The Run host retains only processes started under its exact launch qualifier. */
export function bindAgentNativeProcessCustodyForHost(
    nativeLaunch: AgentNativeLaunchQualifier,
    owner: ReturnType<typeof createNativeProcessCustodyForHost>,
): void {
    INTERNAL_NATIVE_LAUNCH_CUSTODY.set(nativeLaunch, owner);
}

export function spawnAgentNativeProcessForHost(
    nativeLaunch: AgentNativeLaunchQualifier | undefined,
    spawn: () => SupervisedPluginProcess,
): SupervisedPluginProcess {
    const owner = nativeLaunch ? INTERNAL_NATIVE_LAUNCH_CUSTODY.get(nativeLaunch) : undefined;
    owner?.assertOpen();
    const process = spawn();
    owner?.retain(process);
    return process;
}

/** Only host composition qualifies cold native launch intent; ordinary admission still applies. */
export function issueAgentNativeLaunchQualifierForHost(service: ExecService,
    readSessionMcpContext?: () => SessionMcpLocalContext | undefined,
    readMcpLaunchMaterial?: () => McpLaunchMaterial,
    nativeOperation?: HostAgentIsolationLaunchContext,
    holderRole: SessionHolderRole = 'auxiliary',
    nativeAdmission?: HostAgentIsolationLaunchContext,
    providerEnvironmentKeys?: readonly string[]): AgentNativeLaunchQualifier {
    let qualifiers = INTERNAL_NATIVE_LAUNCH_QUALIFIERS.get(service);
    if (!qualifiers) {
        qualifiers = new WeakSet();
        INTERNAL_NATIVE_LAUNCH_QUALIFIERS.set(service, qualifiers);
    }
    const material = readMcpLaunchMaterial?.();
    const hostUid = process.getuid?.();
    const separateNativeIdentity = material && hostUid !== undefined && material.nativeIdentity.agentUid !== hostUid;
    const qualifier = Object.freeze(separateNativeIdentity ? { separateNativeIdentity: true as const } : {});
    qualifiers.add(qualifier);
    INTERNAL_NATIVE_HOLDER_LAUNCHES.set(qualifier, { role: holderRole,
        ...(providerEnvironmentKeys?.length ? { providerEnvironmentKeys } : {}) });
    if (nativeOperation || nativeAdmission) INTERNAL_NATIVE_OPERATIONS.set(qualifier, {
        ...(nativeOperation ? { operation: nativeOperation } : {}),
        ...(nativeAdmission ? { admission: nativeAdmission } : {}),
    });
    if (readSessionMcpContext) INTERNAL_NATIVE_SESSION_CONTEXTS.set(qualifier, readSessionMcpContext);
    // Classify ordinary versus held native material once when the qualifier is issued.
    // A held provider stays live so withdrawal cannot become a daemon-UID fallback.
    if (material && readMcpLaunchMaterial) INTERNAL_NATIVE_MCP_MATERIAL.set(qualifier, readMcpLaunchMaterial);
    return qualifier as AgentNativeLaunchQualifier;
}

/** The folder and environment an Agent's own process will start with. */
export type AgentProjectLaunch = Readonly<{ cwd: string; env: Readonly<Record<string, string>> }>;
/** Says so when this start left the Project's setup steps out. */
export type AgentProjectPreparation = Readonly<{ setupLeftOut: true }> | null;

/**
 * Prepares the Session's Project before its Agent counts as opened, and asks the person who waits for the start
 * about its setup steps. An Agent may start its own process only with the first message, when that start is over.
 */
export async function prepareAgentProjectForHost(service: ExecService, project: AgentProjectLaunch,
    signal: AbortSignal, nativeLaunch: AgentNativeLaunchQualifier): Promise<AgentProjectPreparation> {
    return await INTERNAL_RESOLVED_AGENT_LAUNCH_AUTHORIZERS.get(service)?.prepareProject?.(
        { ...project, cwd: resolveSessionHostCwd(project.cwd) }, signal, nativeLaunch) ?? null;
}

/** Resolved native transports still consume this exact service's preparation and finalizer. */
export async function authorizeResolvedAgentNativeExecLaunchForHost(
    service: ExecService,
    launch: ResolvedAgentExecLaunch,
    signal?: AbortSignal,
    nativeLaunch?: AgentNativeLaunchQualifier,
    agentLaunchKind: HostAgentIsolationLaunchKind = 'exec',
    mcpLaunchMaterial?: McpLaunchMaterial,
): Promise<HostAuthorizedPluginExecLaunch> {
    try {
        const authorize = INTERNAL_RESOLVED_AGENT_LAUNCH_AUTHORIZERS.get(service);
        if (!authorize) {
            launch.release?.();
            return fail('plugin_exec_native_launch_unavailable', 'Native Agent launch authority is unavailable');
        }
        // As in `authorizeLaunch`: this Machine admits a placed Session's workspace by its Session path.
        const hostLaunch = launch.cwd === undefined ? launch : { ...launch, cwd: resolveSessionHostCwd(launch.cwd) };
        return await authorize.authorize(hostLaunch, signal, nativeLaunch, agentLaunchKind, mcpLaunchMaterial);
    } catch (error) { throw withExecLaunchNotStarted(error); }
}

export type ResolvedPluginExecutable = Readonly<{
    command: string;
    githubCliFallback?: SystemToolLaunchGrantV1['githubCliFallback'];
    args?: readonly string[];
    env?: Readonly<Record<string, string>>;
    allowedArguments?: readonly string[];
    release?: () => void;
}>;

/** Original host authority finalizes a tuple only after local declaration checks. */
export type HostPreparedPluginExecLaunchAuthorizer = (
    launch: HostAuthorizedPluginExecLaunch & Pick<ResolvedHostExecLaunch, 'launchEnvironmentKeys' | 'hostPolicyEnvKeys' | 'unsetEnvKeys'>,
    signal: AbortSignal,
    nativeLaunch?: AgentNativeLaunchQualifier,
) => Promise<HostAuthorizedPluginExecLaunch>;

type PreauthorizedPluginExecSpawn = Readonly<{
    launch: ResolvedPluginExecutable;
    authorizePreparedLaunch?: HostPreparedPluginExecLaunchAuthorizer;
}>;

const INTERNAL_PREAUTHORIZED_SPAWNS = new WeakMap<
    object,
    WeakMap<object, PreauthorizedPluginExecSpawn>
>();

/**
 * Host-internal custody installs, keyed by the exact spawn request. A shared
 * daemon's lifetime transfers before resolution; ordinary invocation ownership
 * remains unchanged. When native custody is present, `launchProcess` starts
 * its helper as the command and passes the authorized target launch through it, so the helper
 * establishes the job containment before the target's first instruction while
 * command/args/cwd/env and stdio stay exactly the authorized ones.
 */
type ManagedPluginExecLifetimeForHost = Readonly<{
    signal: AbortSignal;
    isOccurrenceCurrent(): boolean;
    resolveManagedExecutable?(
        executable: ManagedExecutableRef,
        isOccurrenceCurrent: () => boolean,
    ): Promise<ResolvedPluginExecutable>;
}>;

type ManagedPluginExecCustodyForHost = Readonly<{
    processCustody: ProcessCustodySpawnSpec | null;
    lifetime?: ManagedPluginExecLifetimeForHost;
    executionKind?: 'machine_native';
    processOwnerTag?: string;
    /** The custody owner names a Session: the process roots part of that Session's Agent tree. */
    sessionOwned?: true;
    endsWithDaemon?: true;
}>;

const INTERNAL_MANAGED_PROCESS_CUSTODY = new WeakMap<
    object,
    WeakMap<object, ManagedPluginExecCustodyForHost>
>();

const INTERNAL_OWNER_REBINDERS = new WeakMap<ExecService, (owner: ProcessOwnerRef, signal?: AbortSignal) => ExecService>();

/** A retained Session service must not lend its owner to a finite Run. */
export function bindPluginExecProcessOwnerForHost(service: ExecService, owner: ProcessOwnerRef, signal?: AbortSignal): ExecService {
    const rebind = INTERNAL_OWNER_REBINDERS.get(service);
    if (!rebind) return fail('plugin_exec_owner_binding_unavailable', 'Host process ownership binding is unavailable');
    return rebind(owner, signal);
}

export function installManagedProcessCustodyForHost(
    service: Pick<ExecService, 'spawn' | 'run'>,
    request: Parameters<ExecService['spawn']>[0],
    processCustody: ProcessCustodySpawnSpec | null,
    lifetime?: ManagedPluginExecLifetimeForHost,
    processOwner?: ProcessOwnerRef,
    executionKind?: 'machine_native',
    endsWithDaemon?: true,
): Readonly<{ dispose(): void }> {
    let authorizations = INTERNAL_MANAGED_PROCESS_CUSTODY.get(service);
    if (!authorizations) {
        authorizations = new WeakMap();
        INTERNAL_MANAGED_PROCESS_CUSTODY.set(service, authorizations);
    }
    if (authorizations.has(request)) {
        fail(
            'plugin_exec_preauthorization_unavailable',
            'Process custody is already installed for this exact spawn request',
        );
    }
    const custody: ManagedPluginExecCustodyForHost = Object.freeze({
        processCustody,
        ...(lifetime ? { lifetime } : {}),
        ...(executionKind ? { executionKind } : {}),
        ...(processOwner ? { processOwnerTag: formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir, owner: processOwner }) } : {}),
        ...(processOwner && 'sessionId' in processOwner && processOwner.sessionId ? { sessionOwned: true as const } : {}),
        ...(endsWithDaemon ? { endsWithDaemon } : {}),
    });
    authorizations.set(request, custody);
    return Object.freeze({
        dispose() {
            if (authorizations.get(request) === custody) {
                authorizations.delete(request);
            }
        },
    });
}

function readInstalledManagedProcessCustody(
    service: ExecService,
    request: Parameters<ExecService['spawn']>[0],
): ManagedPluginExecCustodyForHost | null {
    const custody = INTERNAL_MANAGED_PROCESS_CUSTODY.get(service)?.get(request) ?? null;
    if (custody) {
        // Custody installs are single-use: they govern exactly one spawn.
        INTERNAL_MANAGED_PROCESS_CUSTODY.get(service)?.delete(request);
    }
    return custody;
}

export function installPreauthorizedPluginExecSpawnForHost(
    service: Pick<ExecService, 'spawn' | 'run'>,
    request: Parameters<ExecService['spawn']>[0],
    launch: ResolvedPluginExecutable,
    authorizePreparedLaunch?: HostPreparedPluginExecLaunchAuthorizer,
): Readonly<{ dispose(): void }> {
    const authorizations = INTERNAL_PREAUTHORIZED_SPAWNS.get(service);
    if (!authorizations || authorizations.has(request)) {
        fail(
            'plugin_exec_preauthorization_unavailable',
            'Exact process launch preauthorization is unavailable',
        );
    }
    const authorization: PreauthorizedPluginExecSpawn = Object.freeze({ launch,
        ...(authorizePreparedLaunch ? { authorizePreparedLaunch } : {}) });
    authorizations.set(request, authorization);
    return Object.freeze({
        dispose() {
            if (authorizations.get(request) === authorization) {
                authorizations.delete(request);
            }
        },
    });
}

export type HostResolvedManagedDependencyExecutable = Readonly<{
    command: string;
    args?: readonly string[];
    env?: Readonly<Record<string, string>>;
    release(): void;
}>;

export type HostResolvedSystemToolExecutable = Awaited<ReturnType<PluginSystemToolsService['resolve']>> & Readonly<{
    command: string;
    /** Carry the exact grant through resolved native transports when finalization needs it. */
    requiresNativeSystemToolGrant?: true;
    readGithubCliFallback?(launch: Readonly<{ command: string; args: readonly string[] }>): SystemToolLaunchGrantV1['githubCliFallback'];
    args?: readonly string[];
    env?: Readonly<Record<string, string>>;
}>;

export type HostAuthorizedPluginExecLaunch = Readonly<{
    command: string;
    args: readonly string[];
    requiredFiles?: readonly string[];
    env: Readonly<Record<string, string>>;
    cwd?: string;
    /** Host-finalized RunAs wrapper directory; cwd remains the logical payload directory. */
    launcherCwd?: string;
    stdin?: Uint8Array;
    /** Host launch frame; provider stdin remains a separate stream. */
    stdinPreamble?: Uint8Array;
    timeoutMs?: number;
    maxStdoutBytes?: number;
    maxStderrBytes?: number;
    windowsVerbatimArguments?: boolean;
    /** Native activation cleanup must finish before descendant termination. Host-only. */
    waitForGracefulRootExitBeforeTreeStop?: true;
    /** Host-private ownership, retained across all native and provider env layers. */
    processOwnerTag?: string;
    /** Secret-only host custody; the existing generation owner retains release. */
    secretRedactionLease?: ProviderRedactionLease;
    /** Exact value-free generation inputs, captured before finite input retirement. */
    deploymentSecretRefs?: readonly Readonly<{ resourceId: string; resourceRevision: number }>[];
    deploymentReferenceAddresses?: import('@/deployments/secrets/deploymentExecEnvPort').DeploymentExecEnvironmentMaterialForHost['referenceAddresses'];
    /** Actual finalized direct-native prefix, captured by the private P41 projection. */
    nativeExecutablePrefix?: readonly string[];
    /** Marks that a single-command operation launch retired its ephemeral runtimeHome on clean exit. */
    onOperationRuntimeSelfRetired?: () => void;
    /** Helper-only AM-9 files are no native mount: retire after actual CLI settlement,
     * even while the existing native effect retains uncertain-command custody. */
    retireDeploymentRuntimeFiles?(): Promise<void>;
    /** Host-only, single-use handoff after activation; never an SDK exec capability. */
    detachDeploymentEnvironmentForObservation?(): HostAuthorizedPluginExecLaunch;
    /** Recheck opaque input custody after asynchronous admission, before spawn. */
    recheckInputs?(): Promise<void>;
    /** Host-only failed native launch recovery and its typed refusal. */
    onNativeLaunchFailure?: HostAgentIsolationLaunchContext['onNativeLaunchFailure'];
    release(): void | Promise<void>;
}>;

/** Dispatches the final authorized tuple through the incumbent OS/process owner. */
export function spawnAuthorizedHostExecLaunchForHost(
    launch: HostAuthorizedPluginExecLaunch,
    options: Readonly<{
        signal?: AbortSignal;
        /** Host-only binary pipeline: stdout belongs to the raw pipe, not diagnostics. */
        pipeStdout?: true;
        /** Project Services retain their pipe writers across daemon replacement. */
        serviceOutputLifetime?: Readonly<{ serviceId: string }>;
        endsWholeProcessGroup?: true;
        processCustody?: ProcessCustodySpawnSpec;
        /** Host-owned worker containment; ordinary Exec retains its dedicated group. */
        posixProcessGroup?: 'inherit';
        processTreeSystemBoundary?: Parameters<typeof spawnSupervisedPluginProcess>[0]['processTreeSystemBoundary'];
        descendantDisposition?: NonNullable<Parameters<ExecService['spawn']>[1]>['descendantDisposition'];
        linuxProcessLaunchScope?: LinuxProcessLaunchScope | null;
        linuxDaemonScopeUnit?: string;
        /** Native environment helpers retain their existing Happier remainder custody. */
        ownerRemainder?: OwnerRemainderPort;
        providerEnvironmentKeys?: readonly string[];
        recordRuntimeLimitMeasurement?: HostRuntimeLimitMeasurementRecorder;
        readSpawnFailureLimits?: SpawnFailureLimitsReader;
        /** Transfer the final capture to the existing service's physical-settlement cleanup. */
        retainLaunch?: (release: HostAuthorizedPluginExecLaunch['release']) => void;
        /** Agent launch: the per-Session holder owns the Agent's pipes and process group. */
        sessionHolder?: SessionHolderRole;
        gracefulRootExitGraceMs?: number;
    }> = {},
): SupervisedPluginProcess {
    const processOwnerTag = launch.processOwnerTag ?? readHostProcessOwnerTag(sessionProcessEnvironment());
    const environment = withHostProcessOwnerEnvironment(launch.env, processOwnerTag);
    if (options.descendantDisposition === 'preserve-on-success') {
        // Stack lifecycle markers describe the daemon, not the native supervisor
        // that takes ownership after this launch succeeds.
        for (const key of Object.keys(environment)) {
            if (key.startsWith('HAPPIER_STACK_')) delete environment[key];
        }
    }
    let supervised: SupervisedPluginProcess;
    let spawnAttempted = false;
    // The service cleanup must retain even a no-launch capture: native
    // preparation may already own resources when the final spawn fails.
    options.retainLaunch?.(launch.release);
    try {
        const holder = resolveSessionProcessHolderLaunch({ role: options.sessionHolder });
        // Target custody is owned by the target holder, never a host job/cgroup wrapper.
        const placed = holder?.target !== undefined;
        if (placed && options.processCustody) {
            // The managed owner requires this host job's handshake before it can expose the service.
            // A target process cannot establish that host-owned custody contract.
            throw new PluginError({ code: 'agent_cli_target_unavailable', retryable: false,
                message: 'The Session target cannot establish the required host process custody' });
        }
        // The shared host itself cannot join a Session Job. Give unheld
        // Session-owned children their own Job before their first instruction.
        const ownWindowsJob = process.platform === 'win32' && readHostedSessionScope()?.end
            && !holder && !options.processCustody && options.descendantDisposition !== 'preserve-on-success'
            && parseProcessOwnerTag(environment[PROCESS_OWNER_ENV_KEY])?.kind === 'session';
        const custody = ownWindowsJob ? prepareWindowsProcessLaunchCustody() : options.processCustody;
        if (ownWindowsJob && !custody) {
            throw new PluginError({ code: 'plugin_exec_spawn_failed', retryable: false,
                message: 'Windows Session process custody helper is unavailable' });
        }
        const unit = createHappierLinuxScopeName(processOwnerTag);
        const scopedLaunch = !placed && options.linuxProcessLaunchScope && unit
            ? buildCgroupProcessLaunchSpec({ scope: options.linuxProcessLaunchScope, unit,
                bindsToUnit: options.linuxDaemonScopeUnit,
                launchSpec: { filePath: launch.command, args: [...launch.args], env: { ...environment } } })
            : null;
        let command = custody ? custody.executablePath : scopedLaunch?.filePath ?? launch.command;
        let args = custody ? [
            'run', `--job=${custody.jobName}`, `--handshake=${custody.handshakePath}`,
            ...(launch.windowsVerbatimArguments ? ['--target-windows-verbatim'] : []),
            '--', launch.command, ...launch.args,
        ] : scopedLaunch?.args ?? launch.args;
        if (options.serviceOutputLifetime && !placed) {
            const executable = resolveProcessCustodySupportExecutable();
            if (!executable) {
                throw managedServiceUnavailable('service_output_support_executable_missing', 'Service output runtime is unavailable',
                    options.serviceOutputLifetime);
            }
            args = ['service-io', '--', command, ...args];
            command = executable;
        }
        spawnAttempted = true;
        supervised = spawnSupervisedPluginProcess({
            sessionHolder: holder && (placed || (!custody && !scopedLaunch)) ? holder : null,
            command,
            args,
            ...((launch.launcherCwd ?? launch.cwd) ? { cwd: launch.launcherCwd ?? launch.cwd } : {}),
            env: scopedLaunch?.env ?? environment,
            ...(launch.stdin ? { stdin: launch.stdin } : {}),
            ...(launch.requiredFiles ? { requiredFiles: launch.requiredFiles } : {}),
            ...(options.providerEnvironmentKeys ? { providerEnvironmentKeys: options.providerEnvironmentKeys } : {}),
            ...(launch.stdinPreamble ? { stdinPreamble: launch.stdinPreamble } : {}),
            ...(launch.timeoutMs === undefined ? {} : { timeoutMs: launch.timeoutMs }),
            ...(launch.maxStdoutBytes === undefined ? {} : { maxStdoutBytes: launch.maxStdoutBytes }),
            ...(launch.maxStderrBytes === undefined ? {} : { maxStderrBytes: launch.maxStderrBytes }),
            ...(launch.secretRedactionLease ? { secretRedactionLease: launch.secretRedactionLease } : {}),
            ...(options.ownerRemainder ? { rootExitObservation: {
                ownerRemainder: options.ownerRemainder, owner: { kind: 'happier' as const },
            } } : {}),
            ...(options.descendantDisposition ? { descendantDisposition: options.descendantDisposition } : {}),
            waitForGracefulRootExitBeforeTreeStop: options.gracefulRootExitGraceMs ?? launch.waitForGracefulRootExitBeforeTreeStop,
            signals: options.signal ? [options.signal] : [],
            ...(options.pipeStdout ? { pipeStdout: true } : {}),
            ...(custody ? { processCustody: custody } : {}),
            ...(ownWindowsJob ? { verifyProcessCustodyOnStop: true } : {}),
            ...(options.endsWholeProcessGroup ? { endsWholeProcessGroup: true } : {}),
            ...(options.processTreeSystemBoundary ? { processTreeSystemBoundary: options.processTreeSystemBoundary } : {}),
            spawnOptions: {
                detached: process.platform !== 'win32' && options.posixProcessGroup !== 'inherit',
                ...(custody || options.serviceOutputLifetime ? {} : { windowsVerbatimArguments: launch.windowsVerbatimArguments }),
            },
            ...(options.recordRuntimeLimitMeasurement
                ? { recordRuntimeLimitMeasurement: options.recordRuntimeLimitMeasurement }
                : {}),
            readSpawnFailureLimits: options.readSpawnFailureLimits,
        });
    } catch (error) {
        if (spawnAttempted && !options.signal?.aborted && launch.onNativeLaunchFailure) {
            // This API is synchronous. Preserve its original spawn error while
            // the existing setup owner repairs for an explicit later retry.
            void launch.onNativeLaunchFailure().catch(() => undefined);
        }
        if (!options.retainLaunch) void launch.release();
        // The holder decision refuses before any process starts; keep its typed code.
        if (!spawnAttempted && isPluginError(error)) throw error;
        const failure = projectPluginExecSpawnFailure(error, {
            cwd: launch.launcherCwd ?? launch.cwd, limits: options.readSpawnFailureLimits?.(),
        }, 'Process could not be started');
        throw new PluginError({ code: 'plugin_exec_spawn_failed', ...failure }, { cause: error });
    }
    const recoverFailedNativeLaunch = launch.onNativeLaunchFailure;
    if (recoverFailedNativeLaunch) {
        const termination = supervised.handle.waitForExit().then(async termination => {
            const observed = termination.observed;
            if (options.signal?.aborted || termination.requestedBy.kind !== 'none'
                || observed.kind === 'exit' && observed.exitCode === 0) return termination;
            // Exec has no payload-accepted marker. Qualify only a failed native
            // result; a healthy member preserves the payload's original failure.
            const code = await recoverFailedNativeLaunch();
            if (!code) return termination;
            return Object.freeze({ ...termination,
                observed: Object.freeze({ kind: 'failed' as const, diagnostic: Object.freeze({
                    code, severity: 'error' as const,
                    message: 'Native execution was unavailable; retry the command',
                }) }),
            });
        });
        const result = supervised.handle.wait().then(async result => Object.freeze({ ...result, termination: await termination }));
        const handle = Object.freeze({ ...supervised.handle, waitForExit: () => termination, wait: () => result });
        associateSupervisedPluginProcessHandleForHost(handle, supervised.child);
        supervised = Object.freeze({ ...supervised, handle });
    }
    if (!options.retainLaunch) void supervised.waitForSettlement().then(() => launch.release());
    return supervised;
}

type HostPluginExecLaunchRequest = PluginExecSpawnRequest & Readonly<{
    timeoutMs?: number;
    /** Original invocation keys when the runner has already composed its environment. */
    launchEnvironmentKeys?: readonly string[];
}>;

const INTERNAL_LAUNCH_AUTHORIZERS = new WeakMap<
    ExecService,
    Readonly<{
        resolvePath(path: PluginPath, signal?: AbortSignal): Promise<string>;
        authorize(
            request: HostPluginExecLaunchRequest,
            options?: Readonly<{ signal?: AbortSignal }>,
            projectLaunch?: HostProjectNativeLaunchAdmission,
            nativeExecutableOwner?: ExecService,
            prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation,
            agentIsolation?: HostAgentIsolationLaunchContext | null,
            deploymentRuntimeProjection?: HostDeploymentRuntimeProjectionV1,
            linuxUserSessionEnvironment?: LinuxUserSessionEnvironment,
        ): Promise<HostAuthorizedPluginExecLaunch>;
    }>
>();

/** Resolve a caller's explicit cwd before host-owned native preparation. */
export async function resolvePluginExecPathForHost(service: ExecService, path: PluginPath, signal?: AbortSignal): Promise<string> {
    const owner = INTERNAL_LAUNCH_AUTHORIZERS.get(service);
    if (!owner) return fail('plugin_exec_launch_authorization_unavailable', 'Exact process launch authorization is unavailable in this invocation host');
    return await owner.resolvePath(path, signal);
}

export type PluginExecProcessCustodyForHost = Readonly<{
    requestStop(): Promise<void>;
    waitForSettlement(): Promise<void>;
    onOutcomeUncertain(listener: (error: unknown) => void): () => void;
    hasUnsettledProcesses(): boolean;
}>;

// Host-only lookup for the resources already owned by this exact Exec service.
const INTERNAL_PROCESS_CUSTODY = new WeakMap<ExecService, PluginExecProcessCustodyForHost>();

const INTERNAL_PIPELINE_STAGE_SPAWNERS = new WeakMap<ExecService, (
    request: Parameters<ExecService['spawn']>[0],
    options: Readonly<{ signal: AbortSignal; pipeStdout?: true }>,
) => Promise<SupervisedPluginProcess>>();

/** Give a host-owned pipeline its raw producer stream under ordinary Exec custody. */
export function spawnPluginExecPipelineStageForHost(
    service: ExecService,
    request: Parameters<ExecService['spawn']>[0],
    options: Readonly<{ signal: AbortSignal; pipeStdout?: true }>,
): Promise<SupervisedPluginProcess> {
    const spawn = INTERNAL_PIPELINE_STAGE_SPAWNERS.get(service);
    if (!spawn) return fail('plugin_exec_launch_authorization_unavailable', 'Pipeline launch is unavailable in this invocation host');
    return spawn(request, options);
}

export function readPluginExecProcessCustodyForHost(service: ExecService): PluginExecProcessCustodyForHost {
    const custody = INTERNAL_PROCESS_CUSTODY.get(service);
    if (!custody) return fail('plugin_exec_process_custody_unavailable', 'Native process custody is unavailable in this invocation host');
    return custody;
}

export async function authorizePluginExecLaunchForHost(
    service: ExecService,
    request: HostPluginExecLaunchRequest,
    options: HostPluginExecLaunchOptions,
): Promise<HostAuthorizedPluginExecLaunch> {
    try {
        const owner = INTERNAL_LAUNCH_AUTHORIZERS.get(service);
        if (!owner) {
            return fail(
                'plugin_exec_launch_authorization_unavailable',
                'Exact process launch authorization is unavailable in this invocation host',
            );
        }
        // Only this host entry point supplies the third argument. Extra properties
        // on public run/spawn options cannot opt a plugin into Project effects.
        return await owner.authorize(request, options, options?.projectLaunch, options?.nativeExecutableOwner,
            options?.prepareAgentNativeLaunch, options?.agentIsolation, options?.deploymentRuntimeProjection,
            options?.linuxUserSessionEnvironment);
    } catch (error) { throw withExecLaunchNotStarted(error); }
}

export function createStableRunnerPluginExecService(
    params: Readonly<{
        processOwner?: ProcessOwnerRef;
        inheritedEnvironment?: Readonly<NodeJS.ProcessEnv>;
        signal: AbortSignal;
        isOccurrenceCurrent(): boolean;
        agentCli: PluginAgentCliReadinessService;
        resolveSystemTool(
            request: Parameters<
                PluginSystemToolsService['resolve']
            >[0],
        ): Promise<Readonly<{
            result: Awaited<ReturnType<
                PluginSystemToolsService['resolve']
            >>;
            resolutionId: string;
            requiresNativeSystemToolGrant?: true;
            launch: ResolvedPluginExecutable;
        }>>;
        resolveExecutable(
            executable: ManagedExecutableRef,
            options?: Readonly<{ signal?: AbortSignal }>,
        ): Promise<ResolvedPluginExecutable>;
        authorizeLaunch(
            request: Parameters<ExecService['spawn']>[0]
                & Readonly<{ timeoutMs?: number }>,
            options?: Readonly<{ signal?: AbortSignal; agentNativeLaunch?: true; sessionMcpContext?: SessionMcpLocalContext;
                mcpLaunchMaterial?: McpLaunchMaterial }>,
            systemToolResolutionId?: string,
        ): Promise<HostAuthorizedPluginExecLaunch>;
        authorizeResolvedAgentNativeLaunch?(
            launch: ResolvedHostExecLaunch,
            options?: Readonly<{ signal?: AbortSignal; agentLaunchKind?: HostAgentIsolationLaunchKind; sessionMcpContext?: SessionMcpLocalContext;
                mcpLaunchMaterial?: McpLaunchMaterial }>,
            systemToolResolutionId?: string,
        ): Promise<HostAuthorizedPluginExecLaunch>;
        admitAgentNativeLaunch?(kind: HostAgentIsolationLaunchKind, signal?: AbortSignal): Promise<void>;
        prepareAgentProject?(project: AgentProjectLaunch, options?: Readonly<{ signal?: AbortSignal; sessionMcpContext?: SessionMcpLocalContext;
            mcpLaunchMaterial?: McpLaunchMaterial }>): Promise<AgentProjectPreparation>;
        transformAgentChildLaunchEnvironment?(
            environment: Readonly<Record<string, string>>,
        ): Readonly<Record<string, string>>;
        recordRuntimeLimitMeasurement?:
            HostRuntimeLimitMeasurementRecorder;
        readSpawnFailureLimits?: SpawnFailureLimitsReader;
    }>,
): ExecService {
    const inheritedEnvironment = params.inheritedEnvironment ?? sessionProcessEnvironment();
    const systemToolResolutionIds = new WeakMap<object, string>();
    const base = createStablePluginExecService({
        inheritedEnvironment,
        ...(params.processOwner ? { processOwner: params.processOwner } : {}),
        signal: params.signal,
        readSpawnFailureLimits: params.readSpawnFailureLimits,
        isOccurrenceCurrent: params.isOccurrenceCurrent,
        authorizeLaunch: (request, options) =>
            params.authorizeLaunch(
                request,
                options,
                systemToolResolutionIds.get(
                    request.executable,
                ),
            ),
        ...(params.transformAgentChildLaunchEnvironment
            ? {
                transformAgentChildLaunchEnvironment:
                    params.transformAgentChildLaunchEnvironment,
            }
            : {}),
        async resolveExecutable() {
            return fail(
                'plugin_exec_runner_local_resolution_forbidden',
                'Runner executable resolution must remain daemon-owned',
            );
        },
        async resolvePath() {
            return fail(
                'plugin_exec_runner_local_path_resolution_forbidden',
                'Runner path resolution must remain daemon-owned',
            );
        },
        ...(params.recordRuntimeLimitMeasurement
            ? {
                recordRuntimeLimitMeasurement:
                    params.recordRuntimeLimitMeasurement,
            }
            : {}),
    });
    const resolveSystemTool = async (request: Parameters<PluginSystemToolsService['resolve']>[0]) => {
        try {
            const resolved = await params.resolveSystemTool(request);
            systemToolResolutionIds.set(resolved.result.executable, resolved.resolutionId);
            return resolved;
        } catch (error) { throw withExecLaunchNotStarted(error); }
    };
    const systemTools: PluginSystemToolsService = Object.freeze({
        async resolve(request: Parameters<PluginSystemToolsService['resolve']>[0]) {
            return (await resolveSystemTool(request)).result;
        },
    });
    const service: ExecService = Object.freeze({
        ...base,
        agentCli: params.agentCli,
        systemTools,
    });
    INTERNAL_SYSTEM_TOOL_RESOLVERS.set(service, async request => {
        const resolved = await resolveSystemTool(request);
        return Object.freeze({ ...resolved.result, ...resolved.launch,
            ...(resolved.requiresNativeSystemToolGrant ? { requiresNativeSystemToolGrant: true as const } : {}),
        });
    });
    INTERNAL_EXECUTABLE_RESOLVERS.set(service, params.resolveExecutable);
    INTERNAL_OWNER_REBINDERS.set(service, (owner, signal) => createStableRunnerPluginExecService({ ...params,
        inheritedEnvironment,
        processOwner: owner, signal: signal ? AbortSignal.any([params.signal, signal]) : params.signal }));
    INTERNAL_NATIVE_LAUNCH_QUALIFIERS.set(service, INTERNAL_NATIVE_LAUNCH_QUALIFIERS.get(base)!);
    INTERNAL_RESOLVED_AGENT_LAUNCH_AUTHORIZERS.set(service, { signal: params.signal, async admit(kind, signal) {
        if (params.signal.aborted || signal?.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
        if (!params.isOccurrenceCurrent()) fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
        if (!params.admitAgentNativeLaunch) fail('plugin_exec_native_launch_unavailable', 'Daemon native Agent launch authority is unavailable');
        await params.admitAgentNativeLaunch(kind, signal);
        if (params.signal.aborted || signal?.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
        if (!params.isOccurrenceCurrent()) fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
        // The daemon owns placement and endpoint custody. This delegated Exec
        // does not publish that optional host-only capability in the runner.
        return null;
    }, async prepareProject(project, signal, nativeLaunch) {
        assertNativeLaunchQualifier(INTERNAL_NATIVE_LAUNCH_QUALIFIERS.get(service)!, nativeLaunch);
        return await params.prepareAgentProject?.(project, { signal, ...(nativeLaunch ? {
            sessionMcpContext: INTERNAL_NATIVE_SESSION_CONTEXTS.get(nativeLaunch)?.(),
            mcpLaunchMaterial: INTERNAL_NATIVE_MCP_MATERIAL.get(nativeLaunch)?.() } : {}) }) ?? null;
    }, authorize: async (launch, signal, nativeLaunch, agentLaunchKind, mcpLaunchMaterial) => {
        const assertCurrent = () => {
            if (!params.isOccurrenceCurrent()) fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
            if (params.signal.aborted || signal?.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
        };
        let authorized: HostAuthorizedPluginExecLaunch;
        try {
            assertCurrent();
            const qualifiers = INTERNAL_NATIVE_LAUNCH_QUALIFIERS.get(service)!;
            assertNativeLaunchQualifier(qualifiers, nativeLaunch);
            if (!params.authorizeResolvedAgentNativeLaunch) fail('plugin_exec_native_launch_unavailable', 'Daemon native Agent launch authority is unavailable');
            const processOwnerTag = params.processOwner
                ? formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir, owner: params.processOwner }) : readHostProcessOwnerTag(sessionProcessEnvironment());
            const { systemToolExecutable, ...resolvedLaunch } = launch;
            const systemToolResolutionId = systemToolExecutable && systemToolResolutionIds.get(systemToolExecutable);
            if (systemToolExecutable && !systemToolResolutionId) {
                fail('plugin_exec_system_tool_resolution_invalid', 'Resolved native launch does not own this system-tool grant');
            }
            authorized = await params.authorizeResolvedAgentNativeLaunch({ ...resolvedLaunch,
                ...(processOwnerTag ? { processOwnerTag } : {}) }, { signal, agentLaunchKind,
                  ...(nativeLaunch ? { sessionMcpContext: INTERNAL_NATIVE_SESSION_CONTEXTS.get(nativeLaunch)?.(),
                    mcpLaunchMaterial: INTERNAL_NATIVE_MCP_MATERIAL.get(nativeLaunch)?.() } : { mcpLaunchMaterial }) },
                systemToolResolutionId);
            try { assertCurrent(); }
            catch (error) { await authorized.release(); throw error; }
        } catch (error) {
            launch.release?.();
            throw error;
        }
        let released = false;
        return Object.freeze({ ...authorized, async release() {
            if (released) return;
            released = true;
            try { await authorized.release(); }
            finally { launch.release?.(); }
        } });
    } });
    return service;
}

const INTERNAL_EXECUTABLE_RESOLVERS = new WeakMap<
    ExecService,
    (
        executable: ManagedExecutableRef,
        options?: Readonly<{ signal?: AbortSignal }>,
    ) => Promise<ResolvedPluginExecutable>
>();

const INTERNAL_SYSTEM_TOOL_RESOLVERS = new WeakMap<
    ExecService,
    (
        request: Parameters<PluginSystemToolsService['resolve']>[0],
    ) => Promise<HostResolvedSystemToolExecutable>
>();

export async function resolvePluginExecSystemToolForHost(
    service: ExecService,
    request: Parameters<PluginSystemToolsService['resolve']>[0],
): Promise<HostResolvedSystemToolExecutable> {
    try {
        const resolveSystemTool = INTERNAL_SYSTEM_TOOL_RESOLVERS.get(service);
        if (!resolveSystemTool) {
            fail(
                'plugin_exec_system_tool_resolution_unavailable',
                'System-tool executable resolution is unavailable in this invocation host',
            );
        }
        return await resolveSystemTool(request);
    } catch (error) { throw withExecLaunchNotStarted(error); }
}

export async function resolvePluginExecManagedDependencyForHost(
    service: ExecService,
    dependencyId: string,
    options?: Readonly<{ signal?: AbortSignal }>,
): Promise<HostResolvedManagedDependencyExecutable> {
    try {
        const resolveExecutable = INTERNAL_EXECUTABLE_RESOLVERS.get(service);
        if (!resolveExecutable) {
            fail(
                'plugin_exec_managed_dependency_resolution_unavailable',
                'Managed-dependency executable resolution is unavailable in this invocation host',
            );
        }
        const resolved = await resolveExecutable({
            kind: 'managedDependency',
            id: dependencyId,
        }, options);
        return Object.freeze({
            command: resolved.command,
            ...(resolved.args ? { args: resolved.args } : {}),
            ...(resolved.env ? { env: resolved.env } : {}),
            release: resolved.release ?? (() => undefined),
        });
    } catch (error) { throw withExecLaunchNotStarted(error); }
}

type ProtocolClientKind = PluginProtocolClientSpec['kind'];

export function resolveStablePluginExecInvocation(input: Readonly<{
    command: string;
    args: readonly string[];
    env: NodeJS.ProcessEnv;
}>) {
    return resolveWindowsCommandInvocation(input);
}

type ResolvedHostExecLaunch = Omit<HostAuthorizedPluginExecLaunch, 'windowsVerbatimArguments' | 'release' | 'launcherCwd'>
    & Readonly<{
        /** Explicit invocation keys selected before merging the ambient environment. */
        launchEnvironmentKeys?: readonly string[];
        unsetEnvKeys?: readonly string[];
        hostPolicyEnvKeys?: PluginExecSpawnRequest['hostPolicyEnvKeys'];
        githubCliFallback?: SystemToolLaunchGrantV1['githubCliFallback'];
        release?: () => void;
    }>;

type ResolvedAgentExecLaunch = ResolvedHostExecLaunch & Readonly<{
    systemToolExecutable?: ManagedExecutableRef;
}>;

function validateExecLaunchInput(input: Readonly<{
    maxStdoutBytes?: number; maxStderrBytes?: number; timeoutMs?: number; stdin?: Uint8Array; cwd?: unknown;
}>): void {
    if (typeof input.cwd === 'string' && (!isAbsolute(input.cwd) || input.cwd.includes('\u0000'))) {
        fail('plugin_exec_invalid_cwd', 'Process working directory must be an absolute path without NUL');
    }
    for (const [field, value] of [
        ['maxStdoutBytes', input.maxStdoutBytes],
        ['maxStderrBytes', input.maxStderrBytes],
        ['timeoutMs', input.timeoutMs],
    ] as const) {
        if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
            fail('plugin_exec_invalid_limit', `${field} must be a non-negative safe integer`);
        }
    }
    if (input.stdin !== undefined && !(input.stdin instanceof Uint8Array)) {
        fail('plugin_exec_invalid_input', 'Process stdin must be binary data');
    }
}

export async function resolveNativeExecutableForHost(
    service: ExecService,
    executable: ManagedExecutableRef,
    signal: AbortSignal,
): Promise<ResolvedPluginExecutable> {
    const resolveExecutable = INTERNAL_EXECUTABLE_RESOLVERS.get(service);
    if (!resolveExecutable) fail('native_adapter_invocation_unavailable', 'Native wrapper executable resolution is unavailable');
    return await resolveExecutable(executable, { signal });
}

type HostProjectEnvironmentInput = Readonly<{
    cwd: string;
    env: Readonly<Record<string, string>>;
    projectLaunch: HostProjectNativeLaunchAdmission;
    signal: AbortSignal;
    assertCurrent(): void;
}>;

async function produceHostProjectEnvironment(input: HostProjectEnvironmentInput,
    launch?: Readonly<{ command: string; args: readonly string[] }>) {
    const assertCurrent = () => {
        if (input.signal.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
        input.assertCurrent();
        if (input.projectLaunch.status === 'ready' && input.projectLaunch.nativeAdapter
            && !input.projectLaunch.nativeAdapter.lease.isCurrent()) {
            fail('native_adapter_retired', 'Project native adapter was retired');
        }
    };
    assertCurrent();
    const admitted = input.projectLaunch;
    if (admitted.status === 'refused') fail(admitted.code, 'Project launch preparation was not admitted');
    if (!input.cwd || !admitted.reviewedEffectDigest) {
        fail('project_launch_preparation_unavailable', 'Project launch requires its admitted root and reviewed effect');
    }
    const { prepareProjectNativeToolchain } = await import('@/workspaces/toolchain/prepareProjectNativeToolchain');
    // Check before toolchain effects or returning an environment. A process launch checks again just before starting.
    if (admitted.toolchain.selection.kind !== 'host' || launch === undefined) await admitted.verifyCurrent?.();
    assertCurrent();
    const native = await prepareProjectNativeToolchain({
        ...admitted.toolchain, cwd: input.cwd, env: admitted.launchEnvironment ?? input.env, signal: input.signal,
        ...(admitted.nativeAdapter ? { pluginAdapter: { ...admitted.nativeAdapter,
            ...(launch ? { launch } : {}),
        } } : {}),
    });
    if (launch === undefined) await admitted.verifyCurrent?.();
    assertCurrent();
    if (native.status === 'refused') fail(native.code, 'Project native environment production was refused');
    // Complete replacement preserves native removals. Only exact bindings may
    // overlay it; no consumer can accidentally merge inherited values back.
    let environment = native.env;
    let secretValues: readonly string[] = [];
    if (admitted.secretReferences) {
        const { resolveProjectSecretReferenceEnvironment } = await import('@/settings/secrets/secretReferenceOverlay');
        const secrets = resolveProjectSecretReferenceEnvironment(admitted.secretReferences);
        secretValues = Object.values(secrets).filter(value => value.length > 0);
        environment = { ...environment, ...secrets };
    }
    if (launch && admitted.produceProcessEnvironment) {
        const produced = await admitted.produceProcessEnvironment(environment, input.signal);
        secretValues = [...secretValues, ...produced.secretValues];
        environment = produced.environment;
    }
    assertCurrent();
    return { ...native, env: Object.freeze({ ...environment }), secretValues };
}

/** Environment-only preparation uses the same owner without a dummy process. */
export async function produceProjectLaunchEnvironmentForHost(input: HostProjectEnvironmentInput): Promise<Readonly<Record<string, string>>> {
    const native = await produceHostProjectEnvironment(input);
    if (native.nativeLaunch) fail('native_toolchain_launch_required', 'This native adapter requires an admitted command');
    return native.env;
}

/** Admit the requester before native preparation can execute effects. */
async function admitExecRequester(input: Readonly<{
    agentIsolation?: HostAgentIsolationLaunchContext;
    requesterIdentity?: HostRequesterExecutionIdentity;
    executionKind?: HostPluginExecExecutionKind;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
    signal: AbortSignal;
}>): Promise<HostRequesterLaunchAdmission> {
    const identity = await resolveHostRequesterExecutionIdentityForLaunch({ context: input.agentIsolation,
        requesterIdentity: input.requesterIdentity, signal: input.signal });
    const personBreakGlass = input.executionKind === 'person_break_glass';
    // Native qualification needs a requester here. Anonymous work is classified
    // against the final paths, which can include a Project adapter's cwd.
    if (identity && !personBreakGlass) {
        await input.agentIsolation?.qualifyNativeReadiness?.({ requesterIdentity: identity, signal: input.signal });
    }
    if (identity || personBreakGlass) {
        assertHostRequesterExecutionAdmissionForHost({ identity, personBreakGlass, agentLaunchKind: input.agentLaunchKind,
            snapshot: personBreakGlass ? undefined : input.agentIsolation?.read() });
    }
    return { identity };
}

/** The one final tuple producer, after the caller's executable/effect admission. */
async function finalizeHostExecLaunch(input: Readonly<{
    launch: ResolvedHostExecLaunch;
    requestedCwd?: string;
    resolveDaemonCwd?: () => Promise<string | undefined>;
    projectLaunch?: HostProjectNativeLaunchAdmission;
    gitIdentity?: AgentLaunchGitIdentity;
    agentIsolation?: HostAgentIsolationLaunchContext;
    sessionMcpContext?: SessionMcpLocalContext;
    mcpLaunchMaterial?: McpLaunchMaterial;
    agentNativeLaunch?: boolean;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
    resolveNativeExecutable?: (executable: ManagedExecutableRef, signal: AbortSignal) => Promise<ResolvedPluginExecutable>;
    /** Issued by the trusted terminal or native lifecycle invocation owner. */
    executionKind?: HostPluginExecExecutionKind;
    requesterAdmission: HostRequesterLaunchAdmission;
    hostNativeLaunch?: Parameters<typeof admitAgentIsolationLaunchForHost>[0]['hostNativeLaunch'];
    linuxUserSessionEnvironment?: LinuxUserSessionEnvironment;
    signal: AbortSignal;
    assertCurrent(): void;
}>): Promise<HostAuthorizedPluginExecLaunch> {
    const { launchEnvironmentKeys, unsetEnvKeys, githubCliFallback, ...resolvedLaunch } = input.launch;
    let released = false;
    let nativeExecutable: ResolvedPluginExecutable | undefined;
    let secretRedactionLease = input.launch.secretRedactionLease;
    let ownsRedactionLease = false;
    let releaseTranscriptSecrets: readonly (() => void)[] = [];
    const release = () => {
        if (released) return;
        released = true;
        try { nativeExecutable?.release?.(); }
        finally {
            try { input.launch.release?.(); }
            finally {
                for (const releaseSecret of releaseTranscriptSecrets) releaseSecret();
                if (ownsRedactionLease) secretRedactionLease?.close();
            }
        }
    };
    const assertCurrent = () => {
        input.assertCurrent();
        if (input.projectLaunch?.status === 'ready' && input.projectLaunch.nativeAdapter
            && !input.projectLaunch.nativeAdapter.lease.isCurrent()) {
            fail('native_adapter_retired', 'Project native adapter was retired');
        }
    };
    try {
        assertCurrent();
        const { identity: requesterIdentity } = input.requesterAdmission;
        if (input.projectLaunch?.status === 'refused') {
            fail(input.projectLaunch.code, 'Project launch preparation was not admitted');
        }
        validateExecLaunchInput(input.launch);
        let environment = input.launch.env;
        let command = input.launch.command;
        let args = input.launch.args;
        let cwd = input.launch.cwd;
        let launcherCwd: string | undefined;
        let stdinPreamble = input.launch.stdinPreamble;
        const hasProjectNativeAdapter = input.projectLaunch?.status === 'ready' && Boolean(input.projectLaunch.nativeAdapter);
        if (input.projectLaunch?.status === 'ready') {
            const native = await produceHostProjectEnvironment({
                cwd: cwd ?? '', env: environment, projectLaunch: input.projectLaunch,
                signal: input.signal, assertCurrent,
            }, { command, args });
            assertCurrent();
            environment = native.env;
            if (native.secretValues.length) {
                // The launch's own transcript scope (a hosted Session's, or a detached Run's in the
                // daemon) masks these values in what that Agent writes; a runner registers its copy.
                releaseTranscriptSecrets = native.secretValues.map(registerSessionTranscriptSecret);
                if (secretRedactionLease) secretRedactionLease.add(native.secretValues);
                else {
                    secretRedactionLease = createProviderRedactionLease({ values: native.secretValues });
                    ownsRedactionLease = true;
                }
            }
            if (native.nativeLaunch) {
                if (!input.resolveNativeExecutable) fail('native_adapter_invocation_unavailable', 'Native wrapper executable resolution is unavailable');
                nativeExecutable = await input.resolveNativeExecutable(native.nativeLaunch.executable, input.signal);
                assertCurrent();
                command = nativeExecutable.command;
                args = [...(nativeExecutable.args ?? []), ...native.nativeLaunch.args];
                cwd = native.nativeLaunch.cwd;
                // The adapter's complete environment is authoritative; a
                // resolver overlay must not revive values it removed.
            }
            assertCurrent();
        }
        const isolated = await admitAgentIsolationLaunchForHost({
            context: input.agentIsolation, cwd, personBreakGlass: input.executionKind === 'person_break_glass',
            hostNativeLaunch: input.hostNativeLaunch,
            sessionMcpContext: input.sessionMcpContext, mcpLaunchMaterial: input.mcpLaunchMaterial, signal: input.signal,
            requestedCwd: input.requestedCwd ?? input.launch.cwd,
            agentNativeLaunch: input.agentNativeLaunch,
            agentLaunchKind: input.agentLaunchKind ?? (input.projectLaunch?.status === 'ready' ? 'workspaceExec' : undefined),
        }, input.requesterAdmission);
        assertCurrent();
        let workspaceCwd = input.launch.cwd;
        if (!isolated && input.resolveDaemonCwd) {
            workspaceCwd = await input.resolveDaemonCwd();
            if (cwd === input.launch.cwd) cwd = workspaceCwd;
            assertCurrent();
        }
        let gitEnvironment: Readonly<Record<string, string>> = {};
        if (input.gitIdentity && workspaceCwd) {
            let run: ReturnType<typeof createHostScmCommandRunner> | undefined;
            gitEnvironment = await resolveGitIdentityProcessEnvironment({
                ...input.gitIdentity,
                cwd: workspaceCwd,
                run: command => {
                    run ??= createHostScmCommandRunner({
                        // The probe uses the workspace placement already selected for this launch.
                        agentIsolation: isolated ? { requesterIdentity, read: () => isolated.snapshot } : undefined,
                        isCurrent: () => !input.signal.aborted,
                    });
                    return run({ ...command, signal: input.signal });
                },
            });
            assertCurrent();
        }
        const turnsOfSessionId = input.gitIdentity?.turnsOfSessionId;
        const gitTurnFile = turnsOfSessionId === undefined ? undefined : gitTurnIdentityFileForLaunch(turnsOfSessionId, isolated !== undefined);
        const gitEnvironmentKeys = [...Object.keys(gitEnvironment), ...(gitTurnFile ? ['GIT_CONFIG_PARAMETERS'] : [])];
        const withGitIdentity = (baseEnv: Readonly<Record<string, string>>) => {
            const named = Object.keys(gitEnvironment).length ? buildScopedProcessEnv({ baseEnv, explicitEnv: gitEnvironment }) : baseEnv;
            return gitTurnFile ? withGitTurnIdentity(named, gitTurnFile) : named;
        };
        let preserveEnvKeys: string[] | undefined;
        if (unsetEnvKeys?.length) {
            preserveEnvKeys = [...launchEnvironmentKeys ?? []];
            const material = isolated?.snapshot.launch;
            for (const key of material?.providerEnvironmentKeys ?? []) {
                if (typeof material?.environment?.[key] === 'string') preserveEnvKeys.push(key);
            }
        }
        if (isolated) {
            const material = isolated.snapshot.launch!;
            if (input.agentNativeLaunch && !material.sessionMcpContext) fail('agent_isolation_unavailable', 'Current Session MCP context is unavailable');
            const selectedFiles = input.launch.requiredFiles?.length ? await selectRequiredAgentLaunchFiles({
                runtimeHome: material.runtimeHome, args, environment, nativeEnvironment: material.environment,
                selectedMaterials: material.selectedMaterials, requiredFiles: input.launch.requiredFiles, signal: input.signal,
            }) : { args, environment: { ...environment, ...material.environment }, selectedMaterials: material.selectedMaterials };
            assertCurrent();
            let nativeEnvironment = withGitIdentity(selectedFiles.environment);
            const memberIdentity = isolated.snapshot.memberIdentity;
            if (githubCliFallback?.memberExecutable && !hasProjectNativeAdapter) {
                if (nativeEnvironment.PATH === undefined && memberIdentity) {
                    nativeEnvironment = { ...nativeEnvironment, PATH: buildMemberAgentExecutionPath({ HOME: memberIdentity.home }) };
                }
                nativeEnvironment = { ...nativeEnvironment, ...githubCliPathEnvironment(nativeEnvironment, githubCliFallback.memberExecutable) };
            }
            const launch = createUnixAgentIdentityLaunch({ ...material, ...selectedFiles, executable: command, cwd: isolated.cwd,
                environment: withHostProcessOwnerEnvironment(nativeEnvironment,
                    input.launch.processOwnerTag ?? readHostProcessOwnerTag(sessionProcessEnvironment())),
                // The admitted Project result is a complete environment. The
                // identity adapter still excludes source/control credentials.
                selectedEnvironmentKeys: [...material.selectedEnvironmentKeys, ...(launchEnvironmentKeys ?? []),
                    ...(input.projectLaunch?.status === 'ready' ? Object.keys(environment) : []),
                    ...gitEnvironmentKeys, PROCESS_OWNER_ENV_KEY],
                unsetEnvKeys, preserveEnvKeys,
                nativeSocketDirectory: input.mcpLaunchMaterial?.nativeSocketDirectory,
                ...(isolated.snapshot.memberIdentity ? { memberIdentity: isolated.snapshot.memberIdentity } : {}),
                sessionMcpContext: material.sessionMcpContext });
            command = launch.command;
            args = [...launch.args];
            environment = { ...launch.env };
            cwd = isolated.cwd;
            // The daemon cannot chdir into a native user's private home before
            // sudo switches identity. The frame retains the admitted payload cwd.
            launcherCwd = process.cwd();
            stdinPreamble = launch.stdinPreamble;
        }
        if (!isolated && process.platform === 'linux' && input.agentNativeLaunch
            && input.projectLaunch?.status !== 'ready' && input.linuxUserSessionEnvironment) {
            environment = { ...input.linuxUserSessionEnvironment, ...environment };
        }
        if (!isolated) {
            // The daemon-owned Provider runs as the Machine's OS user. Native
            // tools may need that home to locate their on-Machine data.
            if (input.hostNativeLaunch === 'managedProvider' && !requesterIdentity && input.projectLaunch?.status !== 'ready') {
                const homeKey = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
                environment = buildScopedProcessEnv({ baseEnv: { [homeKey]: homedir() }, explicitEnv: environment });
            }
            environment = withGitIdentity(environment);
            // Resolve host tools from the final local Project environment. A native
            // adapter supplies its own target environment and owns tool discovery there.
            if (githubCliFallback && !githubCliFallback.memberExecutable && requesterIdentity?.kind !== 'isolated'
                && !hasProjectNativeAdapter) {
                const gh = await resolveGithubCliFallback(environment, cwd ?? input.requestedCwd, sessionProcessEnvironment());
                assertCurrent();
                environment = { ...environment, ...gh.pathEnvironment };
            }
            if (unsetEnvKeys?.length) {
                environment = stripUnsetEnvironmentVariables(environment, unsetEnvKeys, undefined, preserveEnvKeys);
            }
        }
        const invocation = resolveStablePluginExecInvocation({
            command, args, env: environment,
        });
        if (input.projectLaunch?.status === 'ready') await input.projectLaunch.verifyCurrent?.();
        assertCurrent();
        return Object.freeze({
            ...resolvedLaunch,
            command: invocation.command,
            args: Object.freeze([...invocation.args]),
            env: Object.freeze({ ...environment }),
            ...(secretRedactionLease ? { secretRedactionLease } : {}),
            ...(cwd === undefined ? {} : { cwd }),
            ...(launcherCwd === undefined ? {} : { launcherCwd }),
            ...(input.launch.stdin ? { stdin: new Uint8Array(input.launch.stdin) } : {}),
            ...(stdinPreamble ? { stdinPreamble: new Uint8Array(stdinPreamble) } : {}),
            ...(invocation.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
            ...(isolated?.onNativeLaunchFailure ? { onNativeLaunchFailure: isolated.onNativeLaunchFailure } : {}),
            ...(isolated?.snapshot.launch?.onOperationRuntimeSelfRetired
                ? { onOperationRuntimeSelfRetired: isolated.snapshot.launch.onOperationRuntimeSelfRetired }
                : {}),
            release,
        });
    } catch (error) {
        release();
        throw error;
    }
}

/** Admits whose launch this is, then prepares their Project for it. */
export async function admitAndPrepareAgentProjectForHost(input: Readonly<{
    cwd?: string;
    env: Readonly<Record<string, string>>;
    prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation;
    agentIsolation?: HostAgentIsolationLaunchContext;
    sessionMcpContext?: SessionMcpLocalContext;
    mcpLaunchMaterial?: McpLaunchMaterial;
    agentNativeLaunch?: boolean;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
    signal: AbortSignal;
    assertCurrent(): void;
    executionKind?: 'person_break_glass';
    requesterIdentity?: HostRequesterExecutionIdentity;
}>): Promise<Readonly<{ requesterAdmission: HostRequesterLaunchAdmission; prepared?: Awaited<ReturnType<HostAgentNativeLaunchPreparation>> }>> {
    const requesterAdmission = await admitExecRequester(input);
    input.assertCurrent();
    const prepared = await input.prepareAgentNativeLaunch?.(input.signal, input.cwd, input.env,
        createMemberProjectAccess({ context: input.agentIsolation, requesterIdentity: requesterAdmission.identity,
            personBreakGlass: input.executionKind === 'person_break_glass', agentNativeLaunch: input.agentNativeLaunch,
            agentLaunchKind: input.agentLaunchKind, sessionMcpContext: input.sessionMcpContext,
            mcpLaunchMaterial: input.mcpLaunchMaterial }));
    input.assertCurrent();
    return { requesterAdmission, prepared };
}

/** Host-only entry for B1/B9's resolved built-in/literal Project commands.
 * SDK requests still resolve their declared executable through ExecService. */
export async function authorizeResolvedProjectExecLaunchForHost(input: Readonly<{
    launch: ResolvedHostExecLaunch;
    projectLaunch?: HostProjectNativeLaunchAdmission;
    nativeExecutableOwner?: ExecService;
    prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation;
    agentIsolation?: HostAgentIsolationLaunchContext;
    sessionMcpContext?: SessionMcpLocalContext;
    mcpLaunchMaterial?: McpLaunchMaterial;
    agentNativeLaunch?: boolean;
    agentLaunchKind?: HostAgentIsolationLaunchKind;
    signal: AbortSignal;
    assertCurrent(): void;
    /** Host-private: never copied from an SDK request or daemon launch DTO. */
    executionKind?: 'person_break_glass';
    requesterIdentity?: HostRequesterExecutionIdentity;
    linuxUserSessionEnvironment?: LinuxUserSessionEnvironment;
}>): Promise<HostAuthorizedPluginExecLaunch> {
    const assertCurrent = () => {
        if (input.signal.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
        input.assertCurrent();
    };
    let projectLaunch = input.projectLaunch;
    let nativeExecutableOwner = input.nativeExecutableOwner;
    let requesterAdmission: HostRequesterLaunchAdmission;
    let gitIdentity: NonNullable<Awaited<ReturnType<HostAgentNativeLaunchPreparation>>>['gitIdentity'];
    try {
        assertCurrent();
        validateExecLaunchInput(input.launch);
        // Attach borrows an already running Agent. The requester and native client
        // still need admission, but Project setup belongs to the Agent's launch.
        const admitted = await admitAndPrepareAgentProjectForHost({ ...input, cwd: input.launch.cwd, env: input.launch.env,
            prepareAgentNativeLaunch: projectLaunch || input.agentLaunchKind === 'attach'
                ? undefined : input.prepareAgentNativeLaunch, assertCurrent });
        requesterAdmission = admitted.requesterAdmission;
        if (admitted.prepared) ({ projectLaunch, nativeExecutableOwner, gitIdentity } = admitted.prepared);
    } catch (error) {
        input.launch.release?.();
        throw withExecLaunchNotStarted(error);
    }
    const executableOwner = nativeExecutableOwner;
    return await finalizeHostExecLaunch({
        ...input,
        requesterAdmission,
        projectLaunch,
        gitIdentity,
        ...(executableOwner ? {
            resolveNativeExecutable: (executable: ManagedExecutableRef, signal: AbortSignal) =>
                resolveNativeExecutableForHost(executableOwner, executable, signal),
        } : {}),
        assertCurrent,
    }).catch(error => { throw withExecLaunchNotStarted(error); });
}

/** Native-effect IO over the incumbent supervisor and process-tree owner.
 * Tool resolution stays with the admitted managed/system-tool invocation. */
export type ProjectNativeEffectCaptureForHost = Readonly<{
    requestStop(): Promise<void>;
    waitForSettlement(): Promise<void>;
    onOutcomeUncertain(listener: (error: unknown) => void): () => void;
    release(): Promise<void>;
}>;

export type ProjectNativeToolchainIoForHost = ProjectNativeToolchainIo & Readonly<{
    createInvocation(input: Readonly<{
        signal: AbortSignal;
        retainCapture(capture: ProjectNativeEffectCaptureForHost): void;
        agentIsolation?: HostAgentIsolationLaunchContext;
        executionKind?: 'person_break_glass';
        requesterIdentity?: HostRequesterExecutionIdentity;
        assertLaunchCurrent?: () => Promise<void>;
    }>): ProjectNativeToolchainIo;
}>;

/** One invocation's physical resources, shared by SDK Exec and built-in effects. */
export function createNativeProcessCustodyForHost() {
    type OwnedResource = Pick<SupervisedPluginProcess, 'dispose'>
        & Readonly<{ waitForSettlement(): Promise<unknown> }>
        & Partial<Pick<SupervisedPluginProcess, 'onOutcomeUncertain'>>;
    const resources = new Set<OwnedResource>();
    const observers = new Set<(error: unknown) => void>();
    let uncertain: unknown;
    let stopRequested = false;
    const custody: PluginExecProcessCustodyForHost = Object.freeze({
        async requestStop() {
            stopRequested = true;
            await Promise.all([...resources].map(resource => resource.dispose('caller')));
        },
        async waitForSettlement() { await Promise.all([...resources].map(resource => resource.waitForSettlement())); },
        hasUnsettledProcesses: () => resources.size > 0,
        onOutcomeUncertain(listener) {
            observers.add(listener);
            if (uncertain !== undefined) {
                try { listener(uncertain); } catch { /* Observers do not own process custody. */ }
            }
            return () => { observers.delete(listener); };
        },
    });
    return {
        custody,
        assertOpen() { if (stopRequested) fail('plugin_exec_aborted', 'Process operation was aborted'); },
        retain(supervised: OwnedResource) {
            resources.add(supervised);
            const unsubscribe = supervised.onOutcomeUncertain?.(error => {
                uncertain = error;
                for (const listener of [...observers]) {
                    try { listener(error); } catch { /* Observers do not own process custody. */ }
                }
            });
            void supervised.waitForSettlement().then(() => {
                resources.delete(supervised);
                unsubscribe?.();
                if (resources.size === 0) uncertain = undefined;
            });
        },
    };
}

export function createProjectNativeToolchainIoForHost(input: Readonly<{
    ownerRemainder?: OwnerRemainderPort;
    agentIsolation?: HostAgentIsolationLaunchContext;
    resolveTool(tool: string, signal: AbortSignal | undefined, scopedIo: ProjectNativeToolchainIo): ReturnType<ProjectNativeToolchainIo['resolveTool']>;
}>): ProjectNativeToolchainIoForHost {
    const create = (invocation?: Parameters<ProjectNativeToolchainIoForHost['createInvocation']>[0]): ProjectNativeToolchainIoForHost => {
        const { custody, retain, assertOpen } = createNativeProcessCustodyForHost();
        const capture: ProjectNativeEffectCaptureForHost = Object.freeze({
            requestStop: custody.requestStop,
            waitForSettlement: custody.waitForSettlement,
            onOutcomeUncertain: custody.onOutcomeUncertain,
            async release() {
                await custody.requestStop();
                await custody.waitForSettlement();
            },
        });
        invocation?.retainCapture(capture);
        const io: ProjectNativeToolchainIoForHost = Object.freeze({
            resolveTool: (tool, signal) => input.resolveTool(tool, signal, io),
            createInvocation: create,
            async run(request: Parameters<ProjectNativeToolchainIo['run']>[0]) {
                const signal = invocation ? request.signal ? AbortSignal.any([invocation.signal, request.signal]) : invocation.signal : request.signal;
                assertOpen();
                if (signal?.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
                const linuxProcessLaunchScope = process.platform === 'linux' ? await prepareCgroupProcessLaunchScope() : null;
                // Native environment evaluation can execute workspace code before
                // the final script exists. Its actual command uses the same tuple
                // authority, not a preflight that is discarded before spawning.
                const launch = await authorizeResolvedProjectExecLaunchForHost({
                    launch: request, signal: signal ?? new AbortController().signal,
                    agentIsolation: invocation?.agentIsolation ?? input.agentIsolation,
                    executionKind: invocation?.executionKind,
                    requesterIdentity: invocation?.requesterIdentity,
                    agentLaunchKind: 'workspaceExec',
                    assertCurrent() {
                        assertOpen();
                        if (signal?.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
                    },
                });
                try {
                    await invocation?.assertLaunchCurrent?.();
                    assertOpen();
                    if (signal?.aborted) fail('plugin_exec_aborted', 'Process operation was aborted');
                    if (request.output && !request.output.redaction.isActive()) {
                        fail('secret_redaction_unavailable', 'Native output custody is unavailable');
                    }
                } catch (error) {
                    await launch.release();
                    throw withExecLaunchNotStarted(error);
                }
                const supervised = spawnAuthorizedHostExecLaunchForHost({ ...launch,
                    ...(request.output ? { secretRedactionLease: request.output.redaction } : {}),
                    processOwnerTag: formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir, owner: { kind: 'happier' } }),
                }, {
                    ...(signal ? { signal } : {}),
                    linuxProcessLaunchScope,
                    ...(input.ownerRemainder ? { ownerRemainder: input.ownerRemainder } : {}),
                });
                retain(supervised);
                const outputSubscription = request.output ? supervised.handle.onOutput(chunk => {
                    request.output!.onChunk(chunk.stream, chunk.data);
                }) : undefined;
                const settle = async () => {
                    try { await supervised.dispose(); }
                    catch (error) {
                        if (!invocation || !isPluginError(error) || error.code !== 'plugin_exec_termination_incomplete') throw error;
                        await supervised.waitForSettlement();
                    }
                };
                try {
                    const result = await supervised.handle.wait();
                    // Root exit alone is not completed requested tree cleanup.
                    await settle();
                    if (signal?.aborted || result.termination.requestedBy.kind === 'abort') {
                        fail('plugin_exec_aborted', 'Process operation was aborted');
                    }
                    if (result.termination.observed.kind === 'failed') {
                        fail('project_native_toolchain_process_failed', 'Native environment process failed');
                    }
                    if (result.stdoutTruncated && request.allowTruncatedStdout !== true) {
                        fail('project_native_toolchain_output_incomplete', 'Native environment output was incomplete');
                    }
                    return Object.freeze({
                        exitCode: result.termination.observed.kind === 'exit' ? result.termination.observed.exitCode : 1,
                        stdout: Buffer.from(result.stdout).toString('utf8'),
                        stderr: Buffer.from(result.stderr).toString('utf8'),
                        ...(request.allowTruncatedStdout ? { stdoutTruncated: result.stdoutTruncated } : {}),
                    });
                } finally {
                    try { await settle(); }
                    finally { await outputSubscription?.dispose(); }
                }
            },
        });
        return io;
    };
    return create();
}

function fail(code: string, message: string, cause?: unknown): never {
    throw new PluginError({ code, message, ...(cause === undefined ? {} : { failureCause: projectActionFailureCauseV1(cause, 'exec.prepare') }) }, cause === undefined ? undefined : { cause });
}

/** The plugin-facing JSON-RPC client over a host JSON-RPC process client (shared by Exec and workspace-source processes). */
export function guardJsonRpcClient(
    protocol: ReturnType<typeof createJsonRpcProcessClient>,
    assertCurrent: (signal?: AbortSignal) => void,
): PluginJsonRpcClient {
    const requestMethods = new Set<string>();
    const assertCallbackCurrent = () => {
        try {
            assertCurrent();
        } catch (error) {
            protocol.dispose(error instanceof Error ? error : undefined);
            throw error;
        }
    };
    return Object.freeze({
        async request(method: string, requestParams?: JsonValue, requestOptions?: { signal?: AbortSignal; timeoutMs?: number | null }) {
            assertCurrent(requestOptions?.signal);
            const result = await protocol.client.request<JsonValue | undefined, JsonValue>(method, requestParams, requestOptions);
            assertCurrent(requestOptions?.signal);
            return result;
        },
        notify: async (method: string, notificationParams?: JsonValue) => { assertCurrent(); await protocol.client.notify(method, notificationParams); },
        onNotificationReceived(listener: Parameters<PluginJsonRpcClient['onNotificationReceived']>[0]) {
            assertCurrent();
            const unsubscribe = protocol.subscribeNotificationReceived((message) => {
                assertCallbackCurrent();
                listener({
                    method: message.method,
                    ...(message.params === undefined ? {} : { params: message.params as JsonValue }),
                    receivedAtMs: message.receivedAtMs,
                });
            });
            return Object.freeze({ dispose: unsubscribe });
        },
        onNotification(listener: Parameters<PluginJsonRpcClient['onNotification']>[0]) {
            assertCurrent();
            const unsubscribe = protocol.subscribeNotification((message) => {
                assertCallbackCurrent();
                return listener({
                    method: message.method,
                    ...(message.params === undefined ? {} : { params: message.params as JsonValue }),
                });
            });
            return Object.freeze({ dispose: unsubscribe });
        },
        onRequest(method: string, listener: Parameters<PluginJsonRpcClient['onRequest']>[1]) {
            assertCurrent();
            if (requestMethods.has(method)) {
                fail('plugin_exec_protocol_duplicate_handler', `JSON-RPC method '${method}' already has a responder`);
            }
            requestMethods.add(method);
            const unregister = protocol.client.registerRequestHandler(method, async (requestParams, context) => {
                assertCallbackCurrent();
                try {
                    return await listener({
                        id: context.requestId
                            ?? fail('plugin_exec_protocol_invalid_request', 'JSON-RPC server request is missing its correlation id'),
                        method,
                        ...(requestParams === undefined ? {} : { params: requestParams as JsonValue }),
                    });
                } finally {
                    assertCallbackCurrent();
                }
            });
            return Object.freeze({
                dispose() {
                    requestMethods.delete(method);
                    unregister();
                },
            });
        },
        dispose: () => protocol.dispose(),
    });
}

export function adaptStablePluginExecLegacyProcessHandle(
    supervised: SupervisedPluginProcess,
): ExecProcessHandleV1 {
    const exit = supervised.handle.wait().then((result): ExecRunResultV1 => {
        const observed = result.termination.observed;
        if (observed.kind === 'failed') {
            throw new PluginExecClientError(
                observed.diagnostic.code,
                observed.diagnostic.message ?? 'Plugin process failed',
                { details: observed.diagnostic.details },
            );
        }
        return Object.freeze({
            exitCode: observed.kind === 'exit' ? observed.exitCode : null,
            signal: observed.kind === 'signal' ? observed.signal : null,
            stdout: Buffer.from(result.stdout).toString('utf8'),
            stderr: Buffer.from(result.stderr).toString('utf8'),
        });
    });
    // Protocol adapters may use the legacy process handle only for I/O and never observe
    // `exit`; own the rejection immediately while preserving it for callers that do await it.
    void exit.catch(() => undefined);
    return Object.freeze({
        pid: supervised.child.pid ?? null,
        exit,
        writeStdin: async (data) => supervised.handle.write(
            typeof data === 'string' ? new Uint8Array(Buffer.from(data, 'utf8')) : data,
        ),
        kill: () => {
            void supervised.requestTermination({ kind: 'abort' });
        },
        dispose: () => supervised.dispose('caller'),
    });
}

export function createStablePluginExecService(params: Readonly<{
    /** Prepared by the host invocation owner, never an Exec request field. */
    processOwner?: ProcessOwnerRef;
    /** Host-private placement inside an already supervised worker process group. */
    posixProcessGroup?: 'inherit';
    processTreeSystemBoundary?: Parameters<typeof spawnSupervisedPluginProcess>[0]['processTreeSystemBoundary'];
    environment?: Readonly<Record<string, string>>;
    /** Separate from the deliberately narrow child-launch environment. */
    inheritedEnvironment?: Readonly<NodeJS.ProcessEnv>;
    signal: AbortSignal;
    retirementSignal?: AbortSignal;
    isOccurrenceCurrent(): boolean;
    resolveExecutable(executable: ManagedExecutableRef): Promise<ResolvedPluginExecutable>;
    /** Host-only physical owner admission, independent of one consumer invocation. */
    resolveManagedExecutable?(
        executable: ManagedExecutableRef,
        isOccurrenceCurrent: () => boolean,
    ): Promise<ResolvedPluginExecutable>;
    observeProcessOutput?: (output: import('@happier-dev/plugin-sdk/exec').PluginProcessOutput) => void;
    /** Host-private input of an admitted invocation channel (the provisioner `stream` role):
     * bound to the process that selected invocation delivery; returns its unbind. */
    bindProcessInput?: (process: Pick<PluginProcessHandle, 'write' | 'closeStdin'>) => () => void;
    invocationTimeoutMs?: number | null;
    resolvePath(path: PluginPath): Promise<string>;
    /** Finite operation workspace selected by the host; explicit child cwd wins. */
    defaultCwd?: string;
    agentCli?: PluginAgentCliReadinessServiceForHost;
    systemTools?: ExecSystemToolServiceV1;
    prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation;
    agentIsolation?: HostAgentIsolationLaunchContext;
    /** Issued by the private operation owner, never accepted from an SDK request. */
    agentLaunchKind?: HostAgentIsolationLaunchKind;
    executionKind?: HostPluginExecExecutionKind;
    /** Operation-owned authority; applies to qualified and ordinary launches alike. */
    requesterIdentity?: HostRequesterExecutionIdentity;
    assertLaunchCurrent?: (signal: AbortSignal) => Promise<void>;
    authorizeLaunch?(
        request: Parameters<ExecService['spawn']>[0]
            & Readonly<{ timeoutMs?: number }>,
        options?: Readonly<{ signal?: AbortSignal; agentNativeLaunch?: true; sessionMcpContext?: SessionMcpLocalContext;
            mcpLaunchMaterial?: McpLaunchMaterial }>,
    ): Promise<HostAuthorizedPluginExecLaunch>;
    transformAgentChildLaunchEnvironment?(
        environment: Readonly<Record<string, string>>,
    ): Readonly<Record<string, string>>;
    recordRuntimeLimitMeasurement?: HostRuntimeLimitMeasurementRecorder;
    readSpawnFailureLimits?: SpawnFailureLimitsReader;
}>): ExecService {
    const inheritedEnvironment = params.inheritedEnvironment ?? sessionProcessEnvironment();
    const processOwnerTag = params.processOwner
        ? formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir, owner: params.processOwner })
        : readHostProcessOwnerTag(sessionProcessEnvironment());
    const { custody, retain, assertOpen } = createNativeProcessCustodyForHost();
    const nativeLaunchQualifiers = new WeakSet<object>();
    const preResolvedSystemTools = new WeakMap<object, Readonly<{
        launch: ResolvedPluginExecutable;
        expiresAt: number | null;
    }>>();
    const preauthorizedSpawns =
        new WeakMap<object, PreauthorizedPluginExecSpawn>();

    function readCurrentSystemToolLaunch(executable: ManagedExecutableRef): ResolvedPluginExecutable | undefined {
        const preResolved = preResolvedSystemTools.get(executable);
        if (!preResolved) return undefined;
        if (preResolved.expiresAt !== null && preResolved.expiresAt <= Date.now()) {
            preResolvedSystemTools.delete(executable);
            fail('plugin_exec_system_tool_resolution_expired', 'Pre-resolved system-tool launch has expired');
        }
        return preResolved.launch;
    }

    function readNativeSystemToolGithubCliFallback(executable: ManagedExecutableRef,
        launch: Readonly<{ command: string; args: readonly string[] }>,
    ): SystemToolLaunchGrantV1['githubCliFallback'] {
        const tool = readCurrentSystemToolLaunch(executable);
        // A transport may append arguments without changing the admitted wrapper.
        if (!tool || tool.command !== launch.command || (tool.args ?? []).some((arg, index) => arg !== launch.args[index])) {
            fail('plugin_exec_system_tool_resolution_invalid', 'System-tool resolution is unavailable or does not match the launch');
        }
        return tool.githubCliFallback;
    }

    function guard(signal?: AbortSignal, lifetime?: ManagedPluginExecLifetimeForHost): void {
        if (!(lifetime ? lifetime.isOccurrenceCurrent() : params.isOccurrenceCurrent())
            || !lifetime && params.retirementSignal?.aborted) {
            fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
        }
        if (!lifetime) assertOpen();
        if ((lifetime?.signal ?? params.signal).aborted || signal?.aborted) {
            fail('plugin_exec_aborted', 'Process operation was aborted');
        }
    }


    const agentCli: PluginAgentCliReadinessService = Object.freeze({
        async checkReadiness(request: Parameters<PluginAgentCliReadinessService['checkReadiness']>[0]) {
            guard(request.signal);
            if (params.agentCli === undefined) {
                fail('plugin_exec_agent_cli_readiness_unavailable', 'Agent CLI readiness is unavailable in this invocation host');
            }
            const result = await params.agentCli.checkReadiness(request, {
                processEnv: inheritedEnvironment,
                ...(params.environment ? { environment: params.environment } : {}),
                runVersionCommand: request.includeVersion === true ? async (input) => {
                    const { findCatalogEntry } = await import('@/agent/catalog/registry');
                    guard(input.signal);
                    const toolId = findCatalogEntry(input.agentId)?.agentCliSystemTool?.toolId;
                    if (!toolId) fail('plugin_exec_agent_cli_version_unavailable', 'Agent CLI has no declared system-tool execution binding');
                    const resolved = await resolvePluginExecSystemToolForHost(service, {
                        toolId,
                        purpose: 'Read the installed Agent CLI version',
                        preferredPath: input.launch.resolvedPath,
                        signal: input.signal,
                    });
                    if (resolved.command !== input.launch.command
                        || (resolved.args ?? []).length !== input.launch.args.length
                        || !(resolved.args ?? []).every((arg, index) => arg === input.launch.args[index])) {
                        fail('plugin_exec_agent_cli_version_unavailable', 'Authorized Agent CLI launch does not match the resolved CLI');
                    }
                    const processResult = await service.run({
                        executable: resolved.executable,
                        args: input.args,
                        timeoutMs: input.timeoutMs,
                    }, { signal: input.signal });
                    guard(input.signal);
                    if (processResult.termination.observed.kind !== 'exit' || processResult.termination.observed.exitCode !== 0) {
                        fail('plugin_exec_agent_cli_version_failed', 'Agent CLI version execution did not finish successfully');
                    }
                    return {
                        stdout: Buffer.from(processResult.stdout).toString('utf8'),
                        stderr: Buffer.from(processResult.stderr).toString('utf8'),
                    };
                } : undefined,
            });
            guard(request.signal);
            return Object.freeze({ launchable: Object.freeze([...result.launchable]) });
        },
    });

    const systemTools: PluginSystemToolsService = Object.freeze({
        async resolve(request: Parameters<PluginSystemToolsService['resolve']>[0]) {
            try {
                guard(request.signal);
                const executable = Object.freeze({
                    kind: 'systemTool' as const,
                    id: request.toolId,
                });
                if (params.systemTools === undefined) {
                    fail('plugin_exec_system_tool_resolution_unavailable', 'System-tool resolution is unavailable in this invocation host');
                }
                const resolved = await params.systemTools.resolve(request.cwd === undefined && params.defaultCwd
                    ? { ...request, cwd: params.defaultCwd }
                    : request);
                guard(request.signal);
                preResolvedSystemTools.set(executable, Object.freeze({
                    launch: Object.freeze({
                        command: resolved.launch.executablePath,
                        args: Object.freeze([...(resolved.launch.args ?? [])]),
                        env: Object.freeze({ ...(resolved.launch.env ?? {}) }),
                        ...(resolved.githubCliFallback ? { githubCliFallback: resolved.githubCliFallback } : {}),
                        ...(resolved.allowedArguments ? {
                            allowedArguments: Object.freeze([...resolved.allowedArguments]),
                        } : {}),
                    }),
                    expiresAt: resolved.expiresAt ?? null,
                }));
                return Object.freeze({
                    executable,
                    executablePath: resolved.executablePath,
                    ...(resolved.providerExitOwnership === 'direct' ? { providerExitOwnership: 'direct' as const } : {}),
                    ...(resolved.diagnostics ? {
                        diagnostics: Object.freeze(resolved.diagnostics.map((diagnostic) => {
                            const detail = Object.freeze(Object.fromEntries(
                                Object.entries(diagnostic.detail ?? {}).filter(
                                    (entry): entry is [string, string | number] => (
                                        typeof entry[1] === 'string'
                                        || (typeof entry[1] === 'number' && Number.isFinite(entry[1]))
                                    ),
                                ),
                            ));
                            return Object.freeze({
                                code: diagnostic.code,
                                ...(Object.keys(detail).length > 0 ? { detail } : {}),
                            });
                        })),
                    } : {}),
                });
            } catch (error) { throw withExecLaunchNotStarted(error); }
        },
    });

    async function authorizeLaunch(request: Parameters<typeof prepareLaunch>[0], options?: Parameters<typeof prepareLaunch>[1],
        projectLaunch?: HostProjectNativeLaunchAdmission, nativeExecutableOwner?: ExecService,
        prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation, hostAgentIsolation?: HostAgentIsolationLaunchContext | null,
        managedCustody?: ManagedPluginExecCustodyForHost | null, deploymentRuntimeProjection?: HostDeploymentRuntimeProjectionV1,
        linuxUserSessionEnvironment?: LinuxUserSessionEnvironment,
        forwardedLaunchEnvironmentKeys?: readonly string[]): Promise<HostAuthorizedPluginExecLaunch> {
        const args = [request, options, projectLaunch, nativeExecutableOwner, prepareAgentNativeLaunch, hostAgentIsolation, managedCustody] as const;
        let material: Awaited<ReturnType<typeof consumeDeploymentExecEnvForHost>> | undefined;
        let launch: HostAuthorizedPluginExecLaunch | undefined;
        try {
            if (request.deploymentEnv) {
                const { consumeDeploymentExecEnvForHost } = await import('@/deployments/secrets/deploymentExecEnvPort');
                material = await consumeDeploymentExecEnvForHost(request.deploymentEnv, options?.signal,
                    deploymentRuntimeProjection ? 'runtimeProjection' : undefined);
            }
            if (deploymentRuntimeProjection && !material) fail('service_admission_unavailable', 'Candidate runtime custody is unavailable');
            const runtimeMaterial = material;
            const prepareRuntime = deploymentRuntimeProjection && runtimeMaterial
                ? async (host: HostRuntimeDockerTuple, admit: Parameters<HostDeploymentRuntimeProjectionV1['prepare']>[0]['admitNormalization']) =>
                    runtimeMaterial.projectRuntime(deploymentRuntimeProjection, host, async request => {
                        const helper = await admit(request);
                        if (helper.stdin) runtimeMaterial.retainRuntimeBytes(helper.stdin);
                        return helper;
                    }, options?.signal)
                : undefined;
            launch = await prepareLaunch(...args, prepareRuntime, linuxUserSessionEnvironment, forwardedLaunchEnvironmentKeys);
            if (deploymentRuntimeProjection && launch.stdin) runtimeMaterial!.retainRuntimeBytes(launch.stdin);
            if (!material) {
                // Host-native consumers can execute this tuple through their
                // existing IO owner instead of Exec.spawn. Even an input-free
                // normalization command needs fresh installed Home admission.
                const lifetime = managedCustody?.lifetime;
                const assertLaunchCurrent = params.assertLaunchCurrent;
                if (!assertLaunchCurrent) return launch;
                const signal = options?.signal
                    ? AbortSignal.any([lifetime?.signal ?? params.signal, options.signal])
                    : lifetime?.signal ?? params.signal;
                const recheckHostCurrent = async () => {
                    await assertLaunchCurrent(signal);
                    guard(options?.signal, lifetime);
                };
                await recheckHostCurrent();
                const authorized = launch;
                return Object.freeze({ ...authorized, async recheckInputs() {
                    await authorized.recheckInputs?.();
                    await recheckHostCurrent();
                } });
            }
            await material.recheck();
            let retained: typeof material | undefined = material;
            const authorized = launch;
            if (authorized.secretRedactionLease) retained.redaction.add(authorized.secretRedactionLease.values());
            const redaction = retained.redaction;
            const refs = retained.refs;
            const consumed = retained;
            let released = false;
            let carrierRelease: Promise<void> | undefined;
            let retired = false;
            const env: Record<string, string> = deploymentRuntimeProjection
                ? Object.assign(Object.create(null), authorized.env)
                : Object.assign(Object.create(null), authorized.env, retained.env);
            // A private registry config keeps the launch's admitted Docker context selection.
            if (!deploymentRuntimeProjection && retained.env.DOCKER_CONFIG) {
                carryNativeDockerContextSelectionForHost(retained.env.DOCKER_CONFIG, authorized.env);
            }
            const release = () => {
                // A failed AM-9 cleanup remains the same failed acknowledgement;
                // a later native reconciliation must not turn it into success.
                if (carrierRelease) return carrierRelease;
                const pending = (async () => {
                if (released) return;
                released = true;
                const current = consumed;
                retained = undefined;
                try { await authorized.release(); }
                finally {
                    try { if (current) await current.dispose(); else redaction.close(); }
                    finally { for (const key of Object.keys(env)) delete env[key]; }
                }
                })();
                if (deploymentRuntimeProjection) carrierRelease = pending;
                return pending;
            };
            const prepared = Object.freeze({ ...authorized, env,
                ...(deploymentRuntimeProjection ? { retireDeploymentRuntimeFiles: () => consumed.retireRuntimeFiles() } : {}),
                secretRedactionLease: redaction, deploymentSecretRefs: refs, deploymentReferenceAddresses: [...consumed.referenceAddresses],
                async recheckInputs() {
                    if (retired || !retained) fail('unavailable', 'Deployment execution environment is unavailable');
                    const current = retained;
                    await authorized.recheckInputs?.();
                    await current.recheck();
                },
                detachDeploymentEnvironmentForObservation() {
                    if (released || retired || !retained) fail('unavailable', 'Deployment execution environment is unavailable');
                    retired = true;
                    const current = retained;
                    try { current.retireEnvironment(); }
                    finally {
                        retained = undefined;
                        for (const key of Object.keys(env)) delete env[key];
                    }
                    // Reuse the original authorized Docker tuple, not a filtered
                    // application environment or a new ambient environment.
                    const original = authorized.detachDeploymentEnvironmentForObservation?.() ?? authorized;
                    return Object.freeze({ ...original, secretRedactionLease: redaction, deploymentSecretRefs: refs,
                        deploymentReferenceAddresses: [...consumed.referenceAddresses], release });
                },
                release });
            material = undefined;
            return prepared;
        }
        catch (error) {
            try { await launch?.release(); } finally { await material?.dispose(); }
            throw withExecLaunchNotStarted(error);
        }
    }

    async function prepareLaunch(
        request: Parameters<ExecService['spawn']>[0] & Readonly<{ timeoutMs?: number }>,
        options?: { signal?: AbortSignal; nativeLaunch?: AgentNativeLaunchQualifier },
        projectLaunch?: HostProjectNativeLaunchAdmission,
        nativeExecutableOwner?: ExecService,
        prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation,
        hostAgentIsolation?: HostAgentIsolationLaunchContext | null,
        managedCustody?: ManagedPluginExecCustodyForHost | null,
        prepareRuntime?: (host: HostRuntimeDockerTuple,
            admit: Parameters<HostDeploymentRuntimeProjectionV1['prepare']>[0]['admitNormalization']) => Promise<HostRuntimeProjectedDockerInput>,
        linuxUserSessionEnvironment?: LinuxUserSessionEnvironment,
        forwardedLaunchEnvironmentKeys?: readonly string[],
    ): Promise<HostAuthorizedPluginExecLaunch> {
        const lifetime = managedCustody?.lifetime;
        const assertCurrent = () => guard(options?.signal, lifetime);
        const resolveManagedExecutable = lifetime?.resolveManagedExecutable ?? params.resolveManagedExecutable;
        assertCurrent();
        const nativeLaunch = options?.nativeLaunch;
        assertNativeLaunchQualifier(nativeLaunchQualifiers, nativeLaunch);
        const nativeIsolation = nativeLaunch ? INTERNAL_NATIVE_OPERATIONS.get(nativeLaunch) : undefined;
        const nativeOperation = nativeIsolation?.operation;
        hostAgentIsolation = nativeOperation ?? nativeIsolation?.admission ?? hostAgentIsolation;
        const agentNativeLaunch = nativeLaunch !== undefined && !nativeOperation;
        const isolationContext = hostAgentIsolation ?? params.agentIsolation;
        const signal = options?.signal ? AbortSignal.any([lifetime?.signal ?? params.signal, options.signal]) : lifetime?.signal ?? params.signal;
        const requesterAdmission = await admitExecRequester({ agentIsolation: isolationContext,
            requesterIdentity: nativeIsolation?.admission?.requesterIdentity ?? params.requesterIdentity, executionKind: params.executionKind,
            agentLaunchKind: params.agentLaunchKind, signal });
        const { identity: requesterIdentity } = requesterAdmission;
        assertCurrent();
        if (agentNativeLaunch && !params.authorizeLaunch && !params.prepareAgentNativeLaunch && !prepareAgentNativeLaunch) {
            fail('plugin_exec_native_launch_unavailable', 'Native Agent launch preparation is unavailable');
        }
        if (lifetime && (!resolveManagedExecutable || params.authorizeLaunch)) {
            return fail('plugin_exec_managed_launch_authorization_unavailable', 'Physical process launch authorization is unavailable');
        }
        validateExecLaunchInput(request);
        const launchEnvironmentKeys = forwardedLaunchEnvironmentKeys ?? Object.keys(request.env ?? {});
        // A placed Session's Agent names its workspace by the target path; this
        // Machine's admission resolves and authorizes the Session path instead.
        const hostCwd = typeof request.cwd === 'string' ? resolveSessionHostCwd(request.cwd) : undefined;
        const hostNativeLaunch = managedCustody?.executionKind === 'machine_native' ? 'managedProvider'
            : params.executionKind === 'machine_native' && request.executable.kind === 'systemTool' && request.cwd === undefined
                ? 'machineSystemTool' : undefined;
        if (projectLaunch?.status === 'refused') {
            return fail(projectLaunch.code, 'Project launch preparation was not admitted');
        }
        if (params.authorizeLaunch) {
            if (prepareRuntime) fail('service_admission_unavailable', 'Candidate runtime requires the target native host');
            if (projectLaunch) {
                return fail('plugin_project_launch_admission_unavailable', 'Project effects must be produced by the target host');
            }
            const launch = await params.authorizeLaunch(
                hostCwd === undefined || hostCwd === request.cwd ? request : { ...request, cwd: hostCwd },
                agentNativeLaunch ? { ...(options?.signal ? { signal: options.signal } : {}), agentNativeLaunch: true,
                    sessionMcpContext: nativeLaunch ? INTERNAL_NATIVE_SESSION_CONTEXTS.get(nativeLaunch)?.() : undefined,
                    mcpLaunchMaterial: nativeLaunch ? INTERNAL_NATIVE_MCP_MATERIAL.get(nativeLaunch)?.() : undefined }
                    : options === undefined ? undefined : { ...(options.signal ? { signal: options.signal } : {}) },
            );
            try {
                assertCurrent();
            } catch (error) {
                await launch.release();
                throw error;
            }
            const authorizedLaunch = { ...launch, ...(request.requiredFiles ? { requiredFiles: request.requiredFiles } : {}) };
            return hostAgentIsolation || params.agentIsolation ? await finalizeHostExecLaunch({
                launch: { ...authorizedLaunch, launchEnvironmentKeys, unsetEnvKeys: request.unsetEnvKeys },
                ...(hostCwd !== undefined ? { requestedCwd: hostCwd } : {}),
                agentIsolation: hostAgentIsolation ?? params.agentIsolation, agentNativeLaunch,
                ...(nativeLaunch ? { sessionMcpContext: INTERNAL_NATIVE_SESSION_CONTEXTS.get(nativeLaunch)?.(),
                    mcpLaunchMaterial: INTERNAL_NATIVE_MCP_MATERIAL.get(nativeLaunch)?.() } : {}),
                agentLaunchKind: params.agentLaunchKind,
                executionKind: params.executionKind,
                requesterAdmission,
                hostNativeLaunch,
                signal,
                assertCurrent }) : authorizedLaunch;
        }
        const environmentValidation = validateEnvVarRecordStrict(request.env);
        if (!environmentValidation.ok) {
            fail('plugin_exec_invalid_environment', environmentValidation.error);
        }
        let resolved: ResolvedPluginExecutable;
        const preauthorized = preauthorizedSpawns.get(request);
        if (lifetime) {
            try {
                resolved = await resolveManagedExecutable!(request.executable, lifetime.isOccurrenceCurrent);
            } catch (error) {
                if (isPluginError(error)) throw error;
                return fail('plugin_exec_resolve_failed', 'Executable could not be resolved', error);
            }
        } else if (preauthorized) {
            preauthorizedSpawns.delete(request);
            resolved = preauthorized.launch;
        } else {
            const preResolved = readCurrentSystemToolLaunch(request.executable);
            if (preResolved) {
                resolved = preResolved;
            } else {
                try {
                    resolved = await params.resolveExecutable(request.executable);
                } catch (error) {
                    if (isPluginError(error)) throw error;
                    return fail('plugin_exec_resolve_failed', 'Executable could not be resolved', error);
                }
            }
        }
        let released = false;
        const releaseExecutable = () => {
            if (released) return;
            released = true;
            resolved.release?.();
        };
        try {
            assertCurrent();
        } catch (error) {
            releaseExecutable();
            throw error;
        }
        const resolveDaemonCwd = async () => {
            try {
                return typeof request.cwd === 'string' ? await realpath(hostCwd ?? request.cwd)
                    : request.cwd ? await params.resolvePath(request.cwd)
                    : params.defaultCwd ? await realpath(params.defaultCwd) : undefined;
            } catch (error) {
                if (isPluginError(error)) throw error;
                const requestedCwd = typeof request.cwd === 'string' ? request.cwd
                    : request.cwd ? request.cwd.relativePath : params.defaultCwd;
                if (!requestedCwd) return fail('plugin_exec_cwd_unavailable', 'Process working directory could not be resolved', error);
                throw new PluginError({
                    code: 'plugin_exec_cwd_unavailable',
                    message: execWorkingDirectoryRefusalMessage(requestedCwd),
                    details: { cwd: requestedCwd },
                    failureCause: projectActionFailureCauseV1(error, 'exec.prepare'),
                }, { cause: error });
            }
        };
        // An explicit host-bound path can belong to the admitted native UID.
        // PluginPath operands still go through the caller's scoped path resolver.
        const boundCwd = hostCwd ?? (request.cwd === undefined ? params.defaultCwd || undefined : undefined);
        const deferDaemonCwd = boundCwd !== undefined && !!(hostAgentIsolation ?? params.agentIsolation)
            && params.executionKind !== 'person_break_glass'
            && (!!requesterIdentity || agentNativeLaunch || params.agentLaunchKind !== undefined || projectLaunch?.status === 'ready');
        let cwd: string | undefined;
        try { cwd = deferDaemonCwd ? boundCwd : await resolveDaemonCwd(); }
        catch (error) { releaseExecutable(); throw error; }
        try {
            assertCurrent();
        } catch (error) {
            releaseExecutable();
            throw error;
        }
        // Later values replace earlier ones by the system's own rule: Windows reads `PATH` and `Path` as one.
        const environment = mergeProcessEnv({
            baseEnv: mergeProcessEnv({ baseEnv: params.environment ?? {}, explicitEnv: resolved.env }),
            explicitEnv: request.env,
        });
        const readNativeMaterial = () => nativeLaunch ? { sessionMcpContext: INTERNAL_NATIVE_SESSION_CONTEXTS.get(nativeLaunch)?.(),
            mcpLaunchMaterial: INTERNAL_NATIVE_MCP_MATERIAL.get(nativeLaunch)?.() } : undefined;
        let gitIdentity: NonNullable<Awaited<ReturnType<HostAgentNativeLaunchPreparation>>>['gitIdentity'];
        try {
            const prepare = prepareAgentNativeLaunch ?? (agentNativeLaunch ? params.prepareAgentNativeLaunch : undefined);
            if (prepare && !projectLaunch) {
                const prepared = await prepare(signal, cwd, environment, createMemberProjectAccess({
                    context: isolationContext, requesterIdentity, personBreakGlass: params.executionKind === 'person_break_glass',
                    agentNativeLaunch, agentLaunchKind: params.agentLaunchKind, ...readNativeMaterial(),
                }));
                assertCurrent();
                projectLaunch = prepared?.projectLaunch;
                nativeExecutableOwner = prepared?.nativeExecutableOwner;
                gitIdentity = prepared?.gitIdentity;
            }
        } catch (error) {
            releaseExecutable();
            throw error;
        }
        // A candidate is a target-daemon native tool, never an Agent or a
        // caller-supplied Project wrapper. Do not reconstruct identity frames.
        if (prepareRuntime && (agentNativeLaunch || projectLaunch || (hostAgentIsolation ?? params.agentIsolation))) {
            releaseExecutable();
            fail('service_admission_unavailable', 'Candidate runtime requires the target native host');
        }
        const finalize = (launch: ResolvedHostExecLaunch) => finalizeHostExecLaunch({
            signal,
            assertCurrent,
            projectLaunch,
            gitIdentity,
            ...(hostCwd !== undefined ? { requestedCwd: hostCwd } : {}),
            ...(deferDaemonCwd ? { resolveDaemonCwd } : {}),
            agentIsolation: isolationContext,
            agentNativeLaunch,
            ...readNativeMaterial(),
            agentLaunchKind: params.agentLaunchKind,
            executionKind: params.executionKind,
            requesterAdmission,
            hostNativeLaunch,
            linuxUserSessionEnvironment,
            ...(nativeExecutableOwner ? { resolveNativeExecutable: (executable: ManagedExecutableRef, signal: AbortSignal) =>
                resolveNativeExecutableForHost(nativeExecutableOwner, executable, signal) } : {}),
            launch,
        });
        const originalInput: ResolvedHostExecLaunch = {
                ...(processOwnerTag ? { processOwnerTag } : {}),
                command: resolved.command,
                args: [...(resolved.args ?? []), ...(request.args ?? [])],
                ...(request.requiredFiles ? { requiredFiles: [...request.requiredFiles] } : {}),
                env: environment,
                launchEnvironmentKeys,
                ...(!preauthorized?.authorizePreparedLaunch && request.unsetEnvKeys?.length
                    ? { unsetEnvKeys: request.unsetEnvKeys } : {}),
                ...(resolved.githubCliFallback ? { githubCliFallback: resolved.githubCliFallback } : {}),
                ...(cwd ? { cwd } : {}),
                ...(request.stdin ? { stdin: new Uint8Array(request.stdin) } : {}),
                ...(request.timeoutMs === undefined ? {} : { timeoutMs: request.timeoutMs }),
                ...(request.maxStdoutBytes === undefined ? {} : { maxStdoutBytes: request.maxStdoutBytes }),
                ...(request.maxStderrBytes === undefined ? {} : { maxStderrBytes: request.maxStderrBytes }),
                release: releaseExecutable,
        };
        const original = await finalize(originalInput);
        let finalized = original;
        if (prepareRuntime) {
            if (!original.cwd || original.command !== resolved.command || original.args.length !== originalInput.args.length
                || original.args.some((arg, index) => arg !== originalInput.args[index])) {
                await original.release();
                fail('service_admission_unavailable', 'Candidate requires the admitted direct-native profile');
            }
            const admit = async (projection: HostRuntimeProjectedDockerInput) => {
                assertCurrent();
                const prefix = [...(projection.nativePrefix ?? resolved.args ?? []), ...(projection.prefixArguments ?? [])];
                const prepared = await finalize({ ...originalInput, args: [...prefix, ...projection.args],
                    env: projection.env, stdin: projection.stdin, release() {} });
                if (!prepared.cwd) { await prepared.release(); fail('service_admission_unavailable', 'Candidate source is unavailable'); }
                const expected = [...prefix, ...projection.args];
                if (prepared.command !== resolved.command || prepared.args.length !== expected.length
                    || prepared.args.some((arg, index) => arg !== expected[index])) {
                    await prepared.release();
                    fail('service_admission_unavailable', 'The native runtime prefix is unavailable');
                }
                return Object.freeze({ ...prepared, cwd: prepared.cwd,
                    nativeExecutablePrefix: Object.freeze([...prefix]) });
            };
            try {
                const projection = await prepareRuntime({ command: original.command, prefix: resolved.args ?? [],
                    args: request.args ?? [], cwd: original.cwd, env: original.env }, admit);
                const effect = await admit(projection);
                let releasePromise: Promise<void> | undefined;
                const release = () => releasePromise ??= (async () => {
                    try { await effect.release(); } finally { await original.release(); }
                })();
                finalized = Object.freeze({ ...effect, release,
                    // SAME finalized original host profile/custody, never a
                    // raw pre-finalizer tuple or projection helper profile.
                    detachDeploymentEnvironmentForObservation: () => Object.freeze({ ...original, release }) });
            } catch (error) { await original.release(); throw error; }
        }
        if (!preauthorized?.authorizePreparedLaunch) return finalized;
        try {
            const authorized = await preauthorized.authorizePreparedLaunch({
                ...finalized,
                ...(launchEnvironmentKeys.length ? { launchEnvironmentKeys } : {}),
                ...(request.hostPolicyEnvKeys?.length ? { hostPolicyEnvKeys: request.hostPolicyEnvKeys } : {}),
                ...(request.unsetEnvKeys?.length ? { unsetEnvKeys: request.unsetEnvKeys } : {}),
            }, signal);
            try { assertCurrent(); }
            catch (error) { await authorized.release(); throw error; }
            return authorized;
        } catch (error) {
            await finalized.release();
            throw error;
        }
    }

    async function launchProcess(
        request: Parameters<ExecService['spawn']>[0] & Readonly<{ timeoutMs?: number }>,
        options?: HostExecOptions,
        openAccess = false,
        /**
         * A protocol client reads the whole stdout itself: the supervisor then retains none
         * of it (as ACP), so a long-lived Agent's output is not also buffered for a result.
         */
        protocolOwnsStdout = false,
    ): Promise<SupervisedPluginProcess> {
        const launchStartedAt = performance.now();
        // Only the supervisor installs this exact host-owned request; public
        // Exec options cannot transfer invocation authority or process custody.
        const managedCustody = readInstalledManagedProcessCustody(service, request);
        if (managedCustody && options?.descendantDisposition === 'preserve-on-success') {
            throw withExecLaunchNotStarted(new PluginError({ code: 'plugin_exec_managed_handoff_forbidden', message: 'Managed process custody cannot be handed to a native tool' }));
        }
        const holderDecision: Readonly<{ role?: SessionHolderRole; notHeld?: string; providerEnvironmentKeys?: readonly string[] }> = !openAccess ? { notHeld: 'not_open_access' }
            : options?.nativeLaunch === undefined ? { notHeld: 'no_native_launch' }
            : managedCustody ? { notHeld: 'managed_custody' }
            : options.descendantDisposition === 'preserve-on-success' ? { notHeld: 'native_tool_handoff' }
            : readAgentNativeHolderLaunchForHost(options.nativeLaunch);
        const lifetime = managedCustody?.lifetime;
        const preparationSignal = AbortSignal.any([lifetime?.signal ?? params.signal,
            ...(options?.signal ? [options.signal] : []),
            ...(!lifetime && params.retirementSignal ? [params.retirementSignal] : [])]);
        const preparation = (async () => {
            const authorized = await authorizeLaunch(request, options, undefined, undefined, undefined, undefined, managedCustody);
            let launch = authorized;
            const authorizedAt = performance.now();
            try { guard(options?.signal, lifetime); }
            catch (error) { await launch.release(); throw withExecLaunchNotStarted(error); }
            let environment: Readonly<Record<string, string>>;
            let linuxProcessLaunchScope: LinuxProcessLaunchScope | null;
            let linuxDaemonScopeUnit: string | undefined;
            try {
                try {
                    const transform = openAccess ? params.transformAgentChildLaunchEnvironment : undefined;
                    // A RunAs launch carries the Agent environment in its frame; the
                    // wrapper's own environment never holds an Agent credential slot.
                    const framed = transform && authorized.stdinPreamble
                        ? transformAgentLaunchFrameEnvironment(authorized.stdinPreamble, transform) : null;
                    if (framed) launch = Object.freeze({ ...authorized, stdinPreamble: new Uint8Array(framed) });
                    environment = transform && !framed ? transform(authorized.env) : authorized.env;
                } catch (error) {
                    fail('plugin_exec_spawn_failed', 'Process could not be started', error);
                }
                linuxProcessLaunchScope = process.platform === 'linux' && !holderDecision.role
                    ? await prepareCgroupProcessLaunchScope() : null;
                linuxDaemonScopeUnit = linuxProcessLaunchScope && managedCustody?.endsWithDaemon
                    ? await readCurrentLinuxDaemonScopeUnit() : undefined;
                if (params.assertLaunchCurrent) {
                    await params.assertLaunchCurrent(options?.signal
                        ? AbortSignal.any([lifetime?.signal ?? params.signal, options.signal])
                        : lifetime?.signal ?? params.signal);
                }
                await launch.recheckInputs?.();
                await options?.beforeSpawn?.(preparationSignal);
            } catch (error) {
                await launch.release();
                throw withExecLaunchNotStarted(error);
            }
            return { launch, environment, linuxProcessLaunchScope, linuxDaemonScopeUnit, authorizedAt };
        })();
        let prepared: Awaited<typeof preparation>;
        try {
            prepared = await awaitExecLaunchPreparation({ preparation, signal: preparationSignal,
                release: value => value.launch.release() });
        } catch (error) {
            try { guard(options?.signal, lifetime); }
            catch (cancelled) { throw withExecLaunchNotStarted(cancelled); }
            throw withExecLaunchNotStarted(error);
        }
        const { launch, environment, linuxProcessLaunchScope, linuxDaemonScopeUnit, authorizedAt } = prepared;
        const nativeOwner = holderDecision.role && options?.nativeLaunch
            ? INTERNAL_NATIVE_LAUNCH_CUSTODY.get(options.nativeLaunch) : undefined;
        try {
            guard(options?.signal, lifetime);
            nativeOwner?.assertOpen();
        } catch (error) {
            void Promise.resolve().then(() => launch.release()).catch(() => {
                logger.infoFile('[PluginExec] Cancelled launch preparation cleanup failed');
            });
            throw withExecLaunchNotStarted(error);
        }
        const toolId = request.executable.kind === 'systemTool' ? request.executable.id : undefined;
        const gracefulRootExitGraceMs = toolId === 'claude-cli'
            || (typeof toolId === 'object' && toolId.pluginId === 'happier.agent.claude' && toolId.localId === 'claude-cli')
            ? resolveNativeAgentRootExitGraceMs('claude') : undefined;
        const supervised = spawnAuthorizedHostExecLaunchForHost({ ...launch, env: environment,
            processOwnerTag: managedCustody?.processOwnerTag ?? processOwnerTag }, {
            readSpawnFailureLimits: params.readSpawnFailureLimits,
            gracefulRootExitGraceMs,
            ...(holderDecision.providerEnvironmentKeys ? { providerEnvironmentKeys: holderDecision.providerEnvironmentKeys } : {}),
            ...(protocolOwnsStdout ? { pipeStdout: true as const } : {}),
            ...(params.posixProcessGroup ? { posixProcessGroup: params.posixProcessGroup } : {}),
            ...(params.processTreeSystemBoundary ? { processTreeSystemBoundary: params.processTreeSystemBoundary } : {}),
            ...(options?.descendantDisposition ? { descendantDisposition: options.descendantDisposition } : {}),
            signal: lifetime?.signal ?? (options?.signal ? AbortSignal.any([params.signal, options.signal]) : params.signal),
            ...(managedCustody?.processCustody ? { processCustody: managedCustody.processCustody } : {}),
            // Only the managed service supervisor installs this custody.
            ...(managedCustody ? { endsWholeProcessGroup: true as const } : {}),
            ...(linuxProcessLaunchScope ? { linuxProcessLaunchScope } : {}),
            ...(linuxDaemonScopeUnit ? { linuxDaemonScopeUnit } : {}),
            ...(params.recordRuntimeLimitMeasurement
                ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
                : {}),
            // Long-lived Agent processes (not finite runs, managed services or
            // native-tool handoffs) are held by the per-Session holder.
            ...(holderDecision.role ? { sessionHolder: holderDecision.role } : {}),
        });
        nativeOwner?.retain(supervised);
        // A Session-owned managed process (an Agent server such as OpenCode's) launches that
        // Session's MCP relay as its own child; the Session MCP endpoint admits it by peer proof.
        if (managedCustody?.sessionOwned) trackSessionManagedProcess(supervised.child, managedCustody.processCustody?.jobName);
        logger.infoFile('[PluginExec] Launch preparation phase', {
            phase: 'spawn_requested', executableKind: request.executable.kind, pid: supervised.child.pid,
            ...(request.executable.kind === 'systemTool' ? {
                toolId: typeof request.executable.id === 'string' ? request.executable.id : request.executable.id.localId,
            } : {}),
            // Which holder role the launch asked for, or why it asked for none (never silent).
            holder: holderDecision.role ?? holderDecision.notHeld,
            authorizationDurationMs: Math.round(authorizedAt - launchStartedAt),
            durationMs: Math.round(performance.now() - authorizedAt),
            elapsedMs: Math.round(performance.now() - launchStartedAt),
        });
        if (!lifetime) retain(supervised);
        const outputSubscription = !lifetime && options?.outputDelivery === 'invocation' && params.observeProcessOutput
            ? supervised.handle.onOutput(params.observeProcessOutput)
            : null;
        const unbindChannelInput = !lifetime && options?.outputDelivery === 'invocation' && params.bindProcessInput
            ? params.bindProcessInput(supervised.handle)
            : null;
        let inputBound = unbindChannelInput !== null;
        const unbindInput = () => { if (inputBound) { inputBound = false; unbindChannelInput?.(); } };
        // The channel's input ends with the process root, before its pipes settle.
        if (unbindChannelInput) void supervised.handle.waitForExit().then(unbindInput, unbindInput);
        const retire = () => {
            void supervised.dispose('generationRetired').catch(() => undefined);
        };

        const retirementSignal = !lifetime && openAccess ? params.retirementSignal : undefined;
        if (retirementSignal?.aborted) retire();
        else retirementSignal?.addEventListener('abort', retire, { once: true });
        void supervised.waitForSettlement().then(() => {
            outputSubscription?.dispose();
            unbindInput();
            retirementSignal?.removeEventListener('abort', retire);
        });
        return supervised;
    }

    async function spawnProcess(
        request: Parameters<ExecService['spawn']>[0],
        options?: HostExecOptions,
    ): Promise<PluginProcessHandle> {
        return (await launchProcess(request, options, true)).handle;
    }
    async function spawnJsonRpcClient(
        spec: Extract<Parameters<ExecService['clients']['spawn']>[0], { kind: 'jsonRpc' }>,
        options?: HostExecOptions,
    ): Promise<PluginProtocolClientHandle<'jsonRpc'>> {
        const supervised = await launchProcess(spec.launch, options, true, true);
        const protocol = createJsonRpcProcessClient({
            stdout: supervised.child.stdout,
            write: async (data) => supervised.handle.write(typeof data === 'string'
                ? new Uint8Array(Buffer.from(data, 'utf8'))
                : data),
            framing: spec.framing,
            maxFrameBytes: spec.maxFrameBytes,
            requestTimeoutMs: spec.requestTimeoutMs,
            cancellationMethod: spec.cancellationMethod,
            readStderrPreview: () => Buffer.from(supervised.readBufferedStderr()).toString('utf8'),
            onFailure: () => {
                void supervised.dispose('runtimeRecovery');
            },
            // A held primary Agent whose runtime surfaces adopted turns keeps its
            // handshake and in-flight ids for the next runner.
            ...(spec.adoptsHeldAgentTurns ? { sessionHolderAdoption: (deliver: (frame: Record<string, unknown>) => void) =>
                createSessionHolderAdoption({ child: supervised.child, handshake: JSON_RPC_INITIALIZE_HANDSHAKE, deliver }) } : {}),
            ...(params.recordRuntimeLimitMeasurement
                ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
                : {}),
        });
        const client = guardJsonRpcClient(protocol, signal => guard(signal));
        const dispose = async (): Promise<void> => {
            protocol.dispose();
            // The supervisor owns joining and re-observing explicit cleanup.
            // Do not turn its failed observation into a permanent client latch.
            await supervised.dispose('caller');
        };
        void supervised.handle.waitForExit().then(({ observed }) => {
            protocol.settleExit(createPluginExecClientExitError({
                exitCode: observed.kind === 'exit' ? observed.exitCode : null,
                signal: observed.kind === 'signal' ? observed.signal : null,
                ...(observed.kind === 'failed'
                    ? { diagnostic: observed.diagnostic.message ?? observed.diagnostic.code }
                    : {}),
            }, sanitizeExecDiagnosticText(
                Buffer.from(supervised.readBufferedStderr()).toString('utf8'),
                // Exit diagnostics are a preview; wait() owns completed output.
                -1,
            )));
        });
        const handle: PluginProtocolClientHandle<'jsonRpc'> = Object.freeze({
            client,
            process: supervised.handle,
            wait: () => supervised.handle.wait(),
            dispose,
        });
        INTERNAL_PROTOCOL_GRACEFUL_DISPOSERS.set(handle, async beforeTerminate => {
            try { await supervised.dispose('caller', { beforeTerminate }); }
            finally { protocol.dispose(); }
        });
        return handle;
    }

    async function spawnJsonStreamClient(
        spec: Extract<Parameters<ExecService['clients']['spawn']>[0], { kind: 'jsonStream' }>,
        options?: HostExecOptions,
    ): Promise<PluginProtocolClientHandle<'jsonStream'>> {
        const supervised = await launchProcess(spec.launch, options, true, true);
        const readStderrPreview = () => sanitizeExecDiagnosticText(
            Buffer.from(supervised.readBufferedStderr()).toString('utf8'),
            spec.launch.maxStderrBytes ?? 4_096,
        );
        const adoptHandshake = spec.adoptsHeldAgentTurns ? JSON_STREAM_ADOPT_HANDSHAKES[spec.adoptsHeldAgentTurns] : null;
        const protocol = createJsonStreamProcessClient({
            process: adaptStablePluginExecLegacyProcessHandle(supervised),
            stdout: supervised.child.stdout,
            write: async (data) => supervised.handle.write(new Uint8Array(Buffer.from(data, 'utf8'))),
            maxFrameBytes: spec.maxFrameBytes,
            readStderrPreview,
            // As for JSON-RPC, with the request shape the plugin declared.
            ...(adoptHandshake ? { sessionHolderAdoption: (deliver: (record: Record<string, unknown>) => void) =>
                createSessionHolderAdoption({ child: supervised.child, handshake: adoptHandshake, deliver }) } : {}),
            ...(params.recordRuntimeLimitMeasurement
                ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
                : {}),
        });
        const client: PluginJsonStreamClient = Object.freeze({
            closed: protocol.client.closed,
            ...(adoptHandshake ? { heldAgentTurn: protocol.sessionHolderAdoption?.heldTurn ?? Promise.resolve('none' as const) } : {}),
            async write(value: JsonValue) {
                const outcome = await protocol.client.writeRecord(value);
                if (outcome.kind !== 'written') {
                    // Stay in the exec-client vocabulary: an exec-client rejection keeps its own
                    // code and diagnostics, and only a raw stream write failure is named here.
                    const rejected = outcome.error instanceof PluginExecClientError ? outcome.error : null;
                    throw new PluginExecClientError(
                        rejected?.code ?? 'PLUGIN_EXEC_CLIENT_WRITE_FAILED',
                        outcome.error.message,
                        {
                            cause: outcome.error,
                            details: { jsonStreamWriteOutcome: outcome.kind },
                            ...(rejected?.stderrPreview === undefined
                                ? {}
                                : { stderrPreview: rejected.stderrPreview }),
                            ...(rejected?.cleanProcessExit === undefined
                                ? {}
                                : { cleanProcessExit: rejected.cleanProcessExit }),
                        },
                    );
                }
            },
            subscribe(listener: Parameters<PluginJsonStreamClient['subscribe']>[0]) {
                const unsubscribe = protocol.client.subscribe((value) => listener(value as JsonValue));
                return Object.freeze({ dispose: unsubscribe });
            },
            dispose: () => protocol.dispose(),
        });
        const dispose = async (): Promise<void> => {
            protocol.dispose();
            await supervised.dispose('caller');
        };
        void supervised.handle.waitForExit().then(({ observed }) => {
            protocol.settleExit(createPluginExecClientExitError({
                exitCode: observed.kind === 'exit' ? observed.exitCode : null,
                signal: observed.kind === 'signal' ? observed.signal : null,
                ...(observed.kind === 'failed'
                    ? { diagnostic: observed.diagnostic.message ?? observed.diagnostic.code }
                    : {}),
            }, readStderrPreview()));
        });
        return Object.freeze({ client, process: supervised.handle, wait: () => supervised.handle.wait(), dispose });
    }

    async function spawnFramedBytesClient(
        spec: Extract<Parameters<ExecService['clients']['spawn']>[0], { kind: 'framedBytes' }>,
        options?: HostExecOptions,
    ): Promise<PluginProtocolClientHandle<'framedBytes'>> {
        const supervised = await launchProcess(spec.launch, options, true, true);
        const protocol = createFramedBytesProcessClient({
            process: adaptStablePluginExecLegacyProcessHandle(supervised),
            stdout: supervised.child.stdout,
            write: (data) => supervised.handle.write(data),
            framing: spec.framing,
            maxFrameBytes: spec.maxFrameBytes,
            readStderrPreview: () => Buffer.from(supervised.readBufferedStderr()).toString('utf8'),
            ...(params.recordRuntimeLimitMeasurement
                ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
                : {}),
        });
        const client: PluginFramedBytesClient = Object.freeze({
            writeFrame: (frame: Uint8Array) => protocol.client.writeFrame(frame),
            subscribe(listener: Parameters<PluginFramedBytesClient['subscribe']>[0]) {
                const unsubscribe = protocol.client.subscribe(listener);
                return Object.freeze({ dispose: unsubscribe });
            },
            dispose: () => protocol.dispose(),
        });
        const dispose = async (): Promise<void> => {
            protocol.dispose();
            await supervised.dispose('caller');
        };
        void supervised.handle.waitForExit().then(() => {
            protocol.settleExit(new PluginExecClientError('PLUGIN_EXEC_CLIENT_EXITED', 'Plugin process terminated'));
        });
        return Object.freeze({ client, process: supervised.handle, wait: () => supervised.handle.wait(), dispose });
    }

    async function spawnLoopbackWebSocketClient(
        spec: Extract<Parameters<ExecService['clients']['spawn']>[0], { kind: 'loopbackWebSocketJson' }>,
        options?: HostExecOptions,
    ): Promise<PluginProtocolClientHandle<'loopbackWebSocketJson'>> {
        const supervised = await launchProcess(spec.launch, options, true);
        const process = {
            child: { stdin: supervised.child.stdin, stdout: supervised.child.stdout },
            handle: adaptStablePluginExecLegacyProcessHandle(supervised),
            readStderrPreview: () => Buffer.from(supervised.readBufferedStderr()).toString('utf8'),
        };
        let protocol: Awaited<ReturnType<typeof createLoopbackWebSocketJsonClient>>;
        try {
            if (spec.handshake) {
                const handshake = spec.handshake;
                protocol = await createLoopbackWebSocketHandshakeClient({
                    handshake: {
                        byteOrder: handshake.byteOrder,
                        requestFrames: handshake.requestFrames,
                        response: {
                            byteOrder: handshake.byteOrder,
                            maxFrameBytes: spec.maxFrameBytes,
                        },
                    },
                    endpoint: {
                        decodeHandshakeResponse: handshake.decodeResponse,
                        buildHeaders: (endpoint) => endpoint.headers ?? [],
                    },
                    limits: { maxMessageBytes: spec.maxFrameBytes },
                    process,
                    ...(options?.signal ? { optionsSignal: options.signal } : {}),
                    ...(params.recordRuntimeLimitMeasurement
                        ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
                        : {}),
                });
            } else {
                protocol = await createLoopbackWebSocketJsonClient({
                    process,
                    endpoint: {
                        host: spec.endpoint.host,
                        port: spec.endpoint.port,
                        path: spec.endpoint.path ?? '/',
                    },
                    headers: spec.endpoint.headers ?? [],
                    limits: { maxMessageBytes: spec.maxFrameBytes },
                    ...(options?.signal ? { signal: options.signal } : {}),
                    readDiagnosticPreview: () => Buffer.from(supervised.readBufferedStderr()).toString('utf8'),
                    ...(params.recordRuntimeLimitMeasurement
                        ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement }
                        : {}),
                });
            }
        } catch (error) {
            await supervised.dispose('caller');
            if (isPluginError(error)) throw error;
            return fail('plugin_exec_client_create_failed', 'Protocol client could not be created', error);
        }
        const client: PluginLoopbackWebSocketJsonClient = Object.freeze({
            send: (value: JsonValue) => protocol.client.sendJson(value),
            subscribe(listener: Parameters<PluginLoopbackWebSocketJsonClient['subscribe']>[0]) {
                const unsubscribe = protocol.client.subscribe((value) => listener(value as JsonValue));
                return Object.freeze({ dispose: unsubscribe });
            },
            dispose: () => protocol.dispose(),
        });
        const dispose = async (): Promise<void> => {
            protocol.dispose();
            await supervised.dispose('caller');
        };
        void supervised.handle.waitForExit().then(() => {
            protocol.settleExit(new PluginExecClientError('PLUGIN_EXEC_CLIENT_EXITED', 'Plugin process terminated'));
        });
        return Object.freeze({ client, process: supervised.handle, wait: () => supervised.handle.wait(), dispose });
    }

    function assertJsonRpcLimits(spec: Pick<PluginJsonRpcConnectionSpec, 'maxFrameBytes' | 'requestTimeoutMs'>): void {
        if (spec.maxFrameBytes !== undefined && (!Number.isSafeInteger(spec.maxFrameBytes) || spec.maxFrameBytes <= 0)) {
            fail('plugin_exec_invalid_limit', 'maxFrameBytes must be a positive safe integer');
        }
        if (spec.requestTimeoutMs !== undefined && (!Number.isSafeInteger(spec.requestTimeoutMs) || spec.requestTimeoutMs < 0)) {
            fail('plugin_exec_invalid_limit', 'requestTimeoutMs must be a non-negative safe integer');
        }
    }

    async function connectJsonRpc(
        spec: PluginJsonRpcConnectionSpec,
        options?: { signal?: AbortSignal },
    ): Promise<PluginJsonRpcConnection> {
        const signal = options?.signal || params.retirementSignal
            ? AbortSignal.any([params.signal, ...(params.retirementSignal ? [params.retirementSignal] : []),
                ...(options?.signal ? [options.signal] : [])])
            : params.signal;
        guard(signal);
        assertJsonRpcLimits(spec);
        if (spec.endpoint.kind !== 'unixWebSocket' || typeof spec.endpoint.socketPath !== 'string'
            || !isAbsolute(spec.endpoint.socketPath)) {
            fail('plugin_exec_invalid_endpoint', 'A native Unix connection requires an absolute socket path');
        }
        const socket = createConnection({ path: spec.endpoint.socketPath });
        const closed = new Promise<void>(resolve => { socket.once('close', () => resolve()); });
        let protocol: ReturnType<typeof createJsonRpcProcessClient> | undefined;
        const dispose = async (error?: Error): Promise<void> => {
            protocol?.dispose(error);
            socket.destroy(error);
            await closed;
        };
        const abort = () => { void dispose(createPluginExecClientAbortError()); };
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
        void closed.then(() => { signal.removeEventListener('abort', abort); });
        retain({ dispose: async () => await dispose(createPluginExecClientAbortError()), waitForSettlement: async () => await closed });
        try {
            // Keep the native OS error intact: the server's readiness owner decides retries.
            await new Promise<void>((resolve, reject) => {
                socket.once('connect', resolve);
                socket.once('error', reject);
            });
            guard(signal);
            protocol = createJsonRpcProcessClient({
                stdout: socket,
                write: async data => await new Promise<void>((resolve, reject) => {
                    socket.write(data, error => error ? reject(error) : resolve());
                }),
                framing: 'webSocket', maxFrameBytes: spec.maxFrameBytes,
                requestTimeoutMs: spec.requestTimeoutMs, cancellationMethod: spec.cancellationMethod,
                onFailure: error => { void dispose(error); },
                ...(params.recordRuntimeLimitMeasurement ? { recordRuntimeLimitMeasurement: params.recordRuntimeLimitMeasurement } : {}),
            });
            const client = guardJsonRpcClient(protocol, requestSignal => {
                guard(signal);
                guard(requestSignal);
            });
            return Object.freeze({ client, closed, dispose: async () => await dispose() });
        } catch (error) {
            await dispose();
            throw error;
        }
    }

    async function spawnProtocolClient(
        spec: PluginProtocolClientSpec,
        options?: HostExecOptions,
    ): Promise<PluginProtocolClientHandle> {
        try {
            if (spec.kind === 'jsonRpc') assertJsonRpcLimits(spec);
            else if (!Number.isSafeInteger(spec.maxFrameBytes) || spec.maxFrameBytes <= 0) {
                return fail('plugin_exec_invalid_limit', 'maxFrameBytes must be a positive safe integer');
            }
            if (spec.kind === 'loopbackWebSocketJson' && spec.endpoint && (
                !Number.isSafeInteger(spec.endpoint.port)
                || spec.endpoint.port < 1
                || spec.endpoint.port > 65_535
            )) {
                return fail('plugin_exec_invalid_endpoint', 'Loopback WebSocket port is invalid');
            }
            if (spec.kind === 'loopbackWebSocketJson' && spec.handshake && (
                spec.handshake.framing !== 'lengthPrefix'
                || !['little-endian', 'big-endian'].includes(spec.handshake.byteOrder)
            )) {
                return fail('plugin_exec_invalid_handshake', 'Loopback WebSocket handshake framing is invalid');
            }
        } catch (error) { throw withExecLaunchNotStarted(error); }
        switch (spec.kind) {
            case 'jsonRpc': return await spawnJsonRpcClient(spec, options);
            case 'jsonStream': return await spawnJsonStreamClient(spec, options);
            case 'framedBytes': return await spawnFramedBytesClient(spec, options);
            case 'loopbackWebSocketJson': return await spawnLoopbackWebSocketClient(spec, options);
        }
    }

    const clients: ProtocolClientsService = Object.freeze({
        connectJsonRpc,
        async spawn<K extends ProtocolClientKind>(
            spec: PluginProtocolClientSpecByKind<K>,
            options?: { signal?: AbortSignal },
        ): Promise<PluginProtocolClientHandle<K>> {
            return await spawnProtocolClient(spec, options) as PluginProtocolClientHandle<K>;
        },
    });

    async function runProcess(
        request: Parameters<ExecService['run']>[0],
        options?: HostExecOptions,
    ) {
        const selectedRequest = options?.outputDelivery === 'invocation' && params.invocationTimeoutMs !== undefined
            ? { ...request, timeoutMs: params.invocationTimeoutMs ?? undefined }
            : request;
        const handle = (await launchProcess(
            selectedRequest.stdin === undefined
                ? { ...selectedRequest, stdin: new Uint8Array() }
                : selectedRequest,
            options,
        )).handle;
        let result: PluginProcessResult | undefined;
        try {
            result = await handle.wait();
            return result;
        } finally {
            try { await handle.dispose(); }
            catch (error) {
                // A native launcher can report a completed failure while the
                // supervisor still holds unverified descendant custody.
                const termination = result?.termination;
                if (options?.descendantDisposition !== 'preserve-on-success'
                    || termination?.requestedBy.kind !== 'none' || termination.observed.kind !== 'exit' || termination.observed.exitCode === 0
                    || !isPluginError(error) || error.code !== 'plugin_exec_termination_incomplete') throw error;
            }
        }
    }

    function withSpawnAdmission<TResult>(
        source: ExecService,
        admit: (signal: AbortSignal) => Promise<void>,
        effect: (exec: ExecService) => Promise<TResult>,
    ): Promise<TResult> {
        const scoped: ExecService = Object.freeze({
            ...source,
            run: (request: Parameters<ExecService['run']>[0], options?: Parameters<ExecService['run']>[1]) =>
                runProcess(request, { ...options, beforeSpawn: admit }),
            spawn: (request: Parameters<ExecService['spawn']>[0], options?: Parameters<ExecService['spawn']>[1]) =>
                spawnProcess(request, { ...options, beforeSpawn: admit }),
            clients: Object.freeze({
                ...source.clients,
                async spawn<K extends ProtocolClientKind>(spec: PluginProtocolClientSpecByKind<K>, options?: { signal?: AbortSignal }) {
                    return await spawnProtocolClient(spec, { ...options, beforeSpawn: admit }) as PluginProtocolClientHandle<K>;
                },
            }),
            withSpawnAdmission<TResult>(next: (signal: AbortSignal) => Promise<void>, nextEffect: (exec: ExecService) => Promise<TResult>): Promise<TResult> {
                return withSpawnAdmission(this, async signal => { await admit(signal); await next(signal); }, nextEffect);
            },
        });
        return effect(scoped);
    }

    const service: ExecService = Object.freeze({
        agentCli,
        systemTools,
        readEnvironment(keys: readonly string[]): Readonly<Record<string, string>> {
            guard();
            const isWindows = process.platform === 'win32';
            let environment = inheritedEnvironment;
            if (isWindows) {
                const normalized: NodeJS.ProcessEnv = {};
                for (const [key, value] of Object.entries(inheritedEnvironment)) {
                    normalized[key.toUpperCase()] = value;
                }
                environment = normalized;
            }
            const selected: Record<string, string> = {};
            for (const key of keys) {
                const value = environment[isWindows ? key.toUpperCase() : key];
                if (typeof value === 'string') selected[key] = value;
            }
            return Object.freeze(selected);
        },
        async prepareNativeSocketDirectory(options?: Parameters<ExecService['prepareNativeSocketDirectory']>[0]) {
            guard();
            const nativeLaunch = options?.nativeLaunch;
            assertNativeLaunchQualifier(nativeLaunchQualifiers, nativeLaunch);
            const readMaterial = nativeLaunch ? INTERNAL_NATIVE_MCP_MATERIAL.get(nativeLaunch) : undefined;
            const material = readMaterial?.();
            if (readMaterial && !material) return fail('agent_isolation_unavailable', 'Held native transport identity is unavailable');
            // A target's Agent cannot publish a socket into the host's filesystem.
            if (readSessionTargetPlacement(inheritedEnvironment)) {
                return fail('plugin_exec_native_socket_unavailable', 'Host native sockets are unavailable for a placed Session');
            }
            const uid = material?.nativeIdentity.agentUid ?? process.getuid?.();
            if (uid === undefined) return fail('agent_isolation_unavailable', 'Native Unix transport is unavailable');
            const holderLaunch = readAgentNativeHolderLaunchForHost(nativeLaunch);
            const directory = await createSessionNativeDirectory({ uid, prefix: 'happier-codex-', access: 'rwx', runtimeRoot: '/tmp' })
                .catch(error => fail('agent_isolation_unavailable', 'Native Unix transport is unavailable', error));
            try {
                guard();
                const nativeProxy = nativeLaunch?.separateNativeIdentity === true;
                if (!nativeProxy) return Object.freeze({ ...directory, nativeProxy, ...(nativeLaunch ? { nativeLaunch } : {}) });
                if (!nativeLaunch || !material) return fail('agent_isolation_unavailable', 'Held native transport identity is unavailable');
                const bound = issueAgentNativeLaunchQualifierForHost(service,
                    INTERNAL_NATIVE_SESSION_CONTEXTS.get(nativeLaunch), () => ({ ...material,
                        nativeSocketDirectory: { path: join(directory.path, 'private'), daemonUid: process.getuid!() } }),
                    INTERNAL_NATIVE_OPERATIONS.get(nativeLaunch)?.operation, holderLaunch.role,
                    INTERNAL_NATIVE_OPERATIONS.get(nativeLaunch)?.admission, holderLaunch.providerEnvironmentKeys);
                const owner = INTERNAL_NATIVE_LAUNCH_CUSTODY.get(nativeLaunch);
                if (owner) bindAgentNativeProcessCustodyForHost(bound, owner);
                return Object.freeze({ ...directory, nativeProxy, nativeLaunch: bound });
            } catch (error) { await directory.dispose(); throw error; }
        },
        withSpawnAdmission<TResult>(admit: (signal: AbortSignal) => Promise<void>, effect: (exec: ExecService) => Promise<TResult>): Promise<TResult> {
            return withSpawnAdmission(this, admit, effect);
        },
        run: runProcess,
        spawn: spawnProcess,
        clients,
    });
    INTERNAL_PREAUTHORIZED_SPAWNS.set(service, preauthorizedSpawns);
    INTERNAL_NATIVE_LAUNCH_QUALIFIERS.set(service, nativeLaunchQualifiers);
    INTERNAL_RESOLVED_AGENT_LAUNCH_AUTHORIZERS.set(service, { signal: params.signal, nativeMcpPlacement: true, async admit(kind, signal) {
        const combinedSignal = signal ? AbortSignal.any([params.signal, signal]) : params.signal;
        guard(combinedSignal);
        const identity = await resolveHostRequesterExecutionIdentityForLaunch({ context: params.agentIsolation,
            requesterIdentity: params.requesterIdentity, signal: combinedSignal });
        await params.agentIsolation?.qualifyNativeReadiness?.({ requesterIdentity: identity, signal: combinedSignal });
        guard(combinedSignal);
        const snapshot = params.agentIsolation?.read();
        assertHostRequesterExecutionAdmissionForHost({ identity: identity ?? { kind: 'unknown', reason: 'requester_authority_unavailable' },
            snapshot, agentLaunchKind: kind });
        if (!identity || identity.kind === 'unknown') return fail('agent_isolation_unavailable', 'Native requester authority is unavailable');
        const agentIdentity = resolveHostRequesterAgentExecutionIdentity(identity);
        if (agentIdentity.kind !== 'isolated') return fail('agent_isolation_unavailable', 'Native requester authority is unavailable');
        const placement = resolveHostRequesterAgentPlacementForHost({ identity: agentIdentity, snapshot });
        const nativeAdmission: HostAgentIsolationLaunchContext = Object.freeze({
            ...params.agentIsolation, requesterIdentity: identity,
            resolveRequesterIdentity: undefined, qualifyNativeReadiness: undefined,
            // Direct policy is captured at admission. Prepared material retains
            // its owner's existing lifetime instead of reselecting placement.
            read: placement === 'daemon' ? () => snapshot : () => params.agentIsolation?.read(),
        });
        if (placement === 'daemon') return { kind: 'direct', nativeAdmission };
        // Only a prepared invocation owns native transport. A Machine preference
        // cannot confer the selected Agent identity or provision it here.
        if (!params.agentIsolation || !snapshot?.launch || !snapshot.localTransport) return undefined;
        return { kind: 'prepared', nativeAdmission, localTransport: snapshot.localTransport,
            managedHappierBinaryPath: snapshot.launch.managedHappierBinaryPath, runtimeHome: snapshot.launch.runtimeHome };
    }, authorize: async (launch, signal, nativeLaunch, agentLaunchKind, mcpLaunchMaterial) => {
        const combinedSignal = signal ? AbortSignal.any([params.signal, signal]) : params.signal;
        const nativeIsolation = nativeLaunch ? INTERNAL_NATIVE_OPERATIONS.get(nativeLaunch) : undefined;
        const agentNativeLaunch = nativeLaunch !== undefined && !nativeIsolation?.operation;
        const { systemToolExecutable, ...resolvedLaunch } = launch;
        let githubCliFallback = resolvedLaunch.githubCliFallback;
        try {
            guard(combinedSignal);
            if (systemToolExecutable) {
                githubCliFallback = readNativeSystemToolGithubCliFallback(systemToolExecutable, resolvedLaunch);
            }
            assertNativeLaunchQualifier(nativeLaunchQualifiers, nativeLaunch);
            if (agentNativeLaunch && !params.prepareAgentNativeLaunch) {
                fail('plugin_exec_native_launch_unavailable', 'Native Agent launch preparation is unavailable');
            }
        } catch (error) {
            launch.release?.();
            throw error;
        }
        return await authorizeResolvedProjectExecLaunchForHost({
            launch: { ...resolvedLaunch, githubCliFallback, ...(processOwnerTag ? { processOwnerTag } : {}) },
            signal: combinedSignal, assertCurrent: () => guard(combinedSignal),
            ...(!nativeIsolation?.operation && (!mcpLaunchMaterial || nativeLaunch !== undefined)
                ? { prepareAgentNativeLaunch: params.prepareAgentNativeLaunch } : {}),
            agentIsolation: nativeIsolation?.operation ?? nativeIsolation?.admission ?? params.agentIsolation,
            agentNativeLaunch: nativeIsolation?.operation ? false : agentNativeLaunch || !mcpLaunchMaterial, agentLaunchKind,
            requesterIdentity: nativeIsolation?.admission?.requesterIdentity ?? params.requesterIdentity,
            ...(nativeLaunch ? { sessionMcpContext: INTERNAL_NATIVE_SESSION_CONTEXTS.get(nativeLaunch)?.(),
                mcpLaunchMaterial: INTERNAL_NATIVE_MCP_MATERIAL.get(nativeLaunch)?.() } : { mcpLaunchMaterial }),
        });
    } });
    INTERNAL_OWNER_REBINDERS.set(service, (owner, signal) => createStablePluginExecService({ ...params,
        inheritedEnvironment,
        processOwner: owner, signal: signal ? AbortSignal.any([params.signal, signal]) : params.signal }));
    INTERNAL_LAUNCH_AUTHORIZERS.set(service, {
        async resolvePath(path, signal) {
            guard(signal);
            return await params.resolvePath(path);
        },
        authorize: (request, options, project, nativeOwner, prepare, isolation, projection, linuxUserSessionEnvironment) =>
            authorizeLaunch(request, options, project, nativeOwner, prepare, isolation, undefined, projection,
                linuxUserSessionEnvironment, request.launchEnvironmentKeys),
    });
    INTERNAL_PIPELINE_STAGE_SPAWNERS.set(service, (request, options) =>
        launchProcess(request, { signal: options.signal }, true, options.pipeStdout === true));
    INTERNAL_PROCESS_CUSTODY.set(service, custody);
    INTERNAL_EXECUTABLE_RESOLVERS.set(service, async (executable, options) => {
        guard(options?.signal);
        const resolved = await params.resolveExecutable(executable);
        try {
            guard(options?.signal);
            return resolved;
        } catch (error) {
            resolved.release?.();
            throw error;
        }
    });
    INTERNAL_SYSTEM_TOOL_RESOLVERS.set(service, async (request) => {
        const resolved = await systemTools.resolve(request);
        const launch = readCurrentSystemToolLaunch(resolved.executable);
        if (!launch) {
            fail('plugin_exec_system_tool_resolution_unavailable', 'The invocation-local system-tool launch is unavailable');
        }
        const { command, args, env, githubCliFallback } = launch;
        return Object.freeze({ ...resolved, command, args, env,
            ...(githubCliFallback ? { requiresNativeSystemToolGrant: true as const,
                readGithubCliFallback: (nativeLaunch: Readonly<{ command: string; args: readonly string[] }>) =>
                    readNativeSystemToolGithubCliFallback(resolved.executable, nativeLaunch),
            } : {}),
        });
    });
    return service;
}
