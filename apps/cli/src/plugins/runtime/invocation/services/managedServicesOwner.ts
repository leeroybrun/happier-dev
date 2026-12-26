import { classifyManagedProviderRequestOutage, proveManagedProviderRequestBinding } from './managedProviderRequestOutage';
import { managedServiceUnavailable } from './managedServiceUnavailable';
import { isValidProcessEnvKey } from '@/utils/processEnv/environmentKeys';
import { readDecodedFetchResponseHeaders, type FetchResponseByteStream } from '@happier-dev/cli-common/plugins/http';
import { resolveProjectManagedService } from './projectServiceResolution';
import { createProjectServiceRecoveryStore } from './projectServiceRecoveryStore';
import { createHash, randomBytes } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { isCanonicalAbsolutePathInsideRoot } from '@/utils/path/expandHomeDirPath';
import { isDeepStrictEqual } from 'node:util';
import { createEnvironmentServiceRecovery } from './environmentServiceRecovery';
import { projectActionFailureCauseV1, readActionErrorCodeV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { DeploymentServiceExportV1 } from '@happier-dev/protocol/deployments/storedAppInputV1';
import { bindManagedWorkloadsForHost, type ManagedWorkloadAdmissionForHost } from './managedWorkloads';
import { fetchWithCredentialRedirectRefusal, CredentialRequestRedirectError } from '@happier-dev/cli-common/homeTarget';
import { toPluginHttpRedirectFailure } from '../../fetch/redirect';
import type { Agent } from 'undici';
import { loadUndici } from '@/utils/loadUndici';
import type { ProviderBrokerRetainedCurrentnessInvalidation } from '@/providers/broker/brokerRetainedCurrentnessInvalidation';
import { logger } from '@/ui/logger';
import { isServerProfileHomeIdentity, resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import type { MachineServiceDisclosureRequest } from '@/daemon/local/services/launch/machineServiceDisclosure';
import { assertManagedServiceRequestBodySize } from './managedServiceRequestSize';
import { invalidateProcessLaunchDiscovery } from '@/processes/launchNotification';
import { LOCAL_SERVICE_LAUNCH_LISTENERS_LOST_CODE_V1, LocalServiceEstablishmentFailureV1Schema } from '@happier-dev/protocol/local/services/launcher/v1';
import type { DaemonLocalServiceLauncherStartRequestV1, LocalServiceLaunchTargetV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import { Buffer } from 'node:buffer';
import { isAbsolute, join } from 'node:path';
import { isWorkspacePathWithin } from '@/daemon/local/services/inventory/provenance';
import { createPrivateBearerCredential, replacePrivateBearerFile } from '@/daemon/privateBearerFile';
import {
    WorkspaceRefV1Schema,
    type MachineWorkspaceRefV1,
    type WorkspaceRefV1,
} from '@happier-dev/protocol/workspaces/workspaceRefV1';
import {
    ProjectServiceDeclarationRefV1Schema,
    type ProjectServiceDeclarationRefV1,
    type LocalServiceActionTargetV1,
} from '@happier-dev/protocol/local/services/actions/v1';
import type { ProjectNativeRefV1 } from '@happier-dev/protocol/workspaces/projectSetup/projectManifestV1';
import {
    RequesterWorkAttributionV1Schema,
    type RequesterWorkAttributionV1,
} from '@/daemon/lifecycle/requesterWorkAttribution';
import { createMachineServiceRowProjection } from '@/daemon/local/services/launch/machineServiceRowProjection';
import type { LiveWorkProducerV1, LiveWorkInventoryV1, LiveWorkItemV1 } from '@/daemon/lifecycle/managedActivity';
import type { HappierProcessRootSource, NativeContainerProcessSource } from '@/daemon/processes/roots/listHappierProcessRoots';
import { MachineDeploymentServiceIdentityV1Schema, type MachineDeploymentServiceIdentityV1, type MachineServiceIdentityV1 } from '@happier-dev/protocol/local/services/serviceIdentityV1';
import { createInfrastructureManagedServices, type InfrastructureServiceDeclaration, type InfrastructureServiceSource, type InfrastructureManagedServiceHandle } from './infrastructureManagedServices';
import type { ManagedServiceNativeLogResultV1 } from '@happier-dev/protocol';
import type { ManagedServiceNativeLogReadOptionsForHost } from './managedServiceNativeLogs';
import type { MachineNativeEffectKey, MachineNativeEffectOperation } from '@/daemon/local/services/launch/machineNativeEffectAdmission';
import type { ManagedServiceNativeControlResult } from './managedServiceNativeControl';
import { executeAdmittedServiceCommand, withAdmittedServiceShellForHost, type ServiceCommandV1,
    type ServiceCommandResultV1, type ServiceShellObservation } from '@/daemon/local/services/launch/serviceCommand';

import { isPluginError, PluginError, type Disposable } from '@happier-dev/plugin-sdk';
import type {
    AgentProviderBindingMaterializationV1,
    ManagedExecutableRef,
    QualifiedConnectedAccountPurposeV1,
    RequestAuthFactsV1,
} from '@happier-dev/protocol';
import { AgentProviderBindingMaterializationV1Schema } from '@happier-dev/protocol/providers/materialization/v1';
import { managedServiceEndpointHostPolicyForMode, readManagedServiceEndpointUrl } from '@happier-dev/protocol/plugins/managedServiceEndpointUrl';
import { normalizeProviderOriginRelativePathSyntax } from '@happier-dev/protocol/providers/safety/url';
import { PROVIDER_WIRE_PROTOCOL_LIMITS_V1 } from '@happier-dev/protocol/providers/capabilities/v1';
import { normalizeProviderPublicHeaders } from '@happier-dev/protocol/providers/credential-headers';
import { qualifiedPurposeKey } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import type {
    ManagedDependenciesService,
    ManagedServiceCredentialBinding,
    ManagedServiceHandle,
    ManagedServiceRequest,
    ManagedServiceResponse,
    ManagedServiceSnapshot,
    ManagedServiceSpec,
    ManagedServices,
    ManagedServiceNativeInstanceV1,
    ManagedServiceNativeLifecycleV1,
} from '@happier-dev/plugin-sdk/managed-services';
import type {
    ConnectedAccountMaterialization as PluginConnectedAccountMaterialization } from '@happier-dev/plugin-sdk/connected-accounts';
import type {
    ExecService,
    PluginExecSpawnRequest,
} from '@happier-dev/plugin-sdk/exec';

import {
    type ManagedServiceProcessCredential,
    type ManagedServiceProcessHealthHeaderLease,
    type ManagedServiceProcessHandle,
    type ManagedServiceProcessSnapshot,
    type ManagedServiceProcessHealthSnapshot,
    type ManagedServiceProcessSpec,
    type ManagedServiceProcessSupervisorHost,
    type ProjectManagedServiceLaunchAuthorizer,
    type ProjectBuiltinNativeLifecycle,
    type ProjectNativeStageOutput,
    readManagedServiceProcessCredentialRedactionValues,
    retainManagedServiceDiagnostic,
} from './managedProcessSupervisor';
import type { PluginSourceCustodyV1 } from '@happier-dev/protocol';
import type { HostAuthorizedPluginExecLaunch, ResolvedPluginExecutable } from './exec';
import {
    normalizeManagedServiceHealthyWaitTimeout,
    normalizeManagedServiceSpec,
    MANAGED_SERVICE_NUMERIC_CONTRACT,
    type NormalizedManagedServiceSpec,
} from './managedServiceSpecNormalization';
import type {
    ManagedProviderEndpointAccessProjection,
    ManagedProviderEndpointPath,
    ManagedProviderRuntimeInvocationBinding,
    ManagedServiceCredentialFileCleanup,
    ManagedServicesInvocationBindingContext,
    ManagedServicesInvocationOwner,
    SharedManagedProviderGatewayIdentity,
} from './managedServicesAdapter';
import type { DaemonProviderConnectionViewV1 } from '@happier-dev/protocol/rpc';
import type {
    DeclaredPluginSecretReadPort,
    DeclaredPluginSecretReadResult,
} from '../../context/secrets';
import {
    createRunnerManagedProviderBindingLaunchEnvironmentTransformer,
} from '@/agent/runtime/session/process/runnerManagedProviderBindingMaterialization';
import { machineServiceNativeIdentityKeyV1 } from '@happier-dev/protocol/machines/machineServiceWatchesV1';
import { createMachineManagedServices, createObservationRelease, type MachineManagedServiceHandle, type MachineManagedServiceSupervisionInput,
    type ManagedNativeServiceReference } from './machineManagedServices';
import { runManagedServiceNativeControl, type ManagedServiceNativeControl } from './managedServiceNativeControl';
import { resolveSetupScriptServiceEffects, type SetupScriptServiceEffectsInput } from './setupScriptServiceEffects';
export type { MachineManagedServiceHandle, MachineManagedServiceSupervisionInput, ManagedNativeServiceReference } from './machineManagedServices';

type ManagedServicesScope = Readonly<{
    occurrenceId: string;
    sourceCustody?: PluginSourceCustodyV1;
    pluginId: string;
    contributionQualifiedId: string;
    sessionId?: string;
    operationId?: string;
    /** Captured by the admitted host producer, never a public service spec. */
    requesterWorkAttributionV1?: RequesterWorkAttributionV1;
    independentInvocation?: true;
    signal?: AbortSignal;
    declaredSecretReadPort?: DeclaredPluginSecretReadPort;
    isOccurrenceCurrent(): boolean;
}>;

/** The existing requester-machine admission equality also proves the Machine workspace arm. */
function matchesRequesterMachine(
    workspace: WorkspaceRefV1,
    requester: Pick<RequesterWorkAttributionV1, 'machineId'>,
): workspace is MachineWorkspaceRefV1 {
    return requester.machineId === workspace.machineId;
}

export type WorkspaceProjectManagedServiceWitness = Readonly<{
    kind: 'workspace';
    /** Project service custody is admitted only for a Machine workspace. */
    workspace: MachineWorkspaceRefV1;
    declaration: ProjectServiceDeclarationRefV1;
    /** Resolved native source captured by the admitted Workspace producer. */
    nativeTool?: Extract<ProjectNativeRefV1, { kind: 'native' }>['tool'];
    cwd: string;
    requester: RequesterWorkAttributionV1;
    serviceId: string;
    /** Declaration execution class captured by the admitted native start. */
    execution?: 'primary' | 'portable';
    interactive?: true;
    portSource?: import('@happier-dev/protocol/local/services/launcher/v1').LocalServicePortSourceV1;
}>;

export type EnvironmentProjectManagedServiceWitness = Readonly<{
    kind: 'environment';
    /** Declarations captured from the applied deployment, never a later authoring save. */
    appliedServiceExports?: readonly DeploymentServiceExportV1[];
    serverId: string;
    machineId: string;
    environmentInstanceId: string;
    environmentId: string;
    deploymentId: string;
    release: import('@happier-dev/plugin-sdk').DeploymentSourceMaterializationV1;
    composeService: string;
    serviceId: string;
}>;

export type ProjectManagedServiceWitness = WorkspaceProjectManagedServiceWitness | EnvironmentProjectManagedServiceWitness;

/** Re-enters the original declaration's Start owner, which freshly reviews effect and placement. */
export function buildProjectManagedServiceStartRequest(witness: WorkspaceProjectManagedServiceWitness): DaemonLocalServiceLauncherStartRequestV1 {
    return {
        machineId: witness.workspace.machineId,
        targetId: witness.serviceId,
        workspace: { serverId: witness.workspace.serverId, machineId: witness.workspace.machineId,
            workspaceId: witness.workspace.id, rootPath: witness.workspace.rootPath },
        declaration: witness.declaration,
    };
}

export type ManagedServiceResourceTarget = Readonly<{
    root: HappierProcessRootSource;
    lifecyclePurpose?: LiveWorkItemV1['lifecyclePurpose'];
    project?: Pick<WorkspaceProjectManagedServiceWitness, 'workspace' | 'cwd' | 'requester'>;
    wayBack?: readonly Readonly<{
        label: 'start_again';
        actionId: 'localServices.launcher.start';
        input: DaemonLocalServiceLauncherStartRequestV1;
    }>[];
}>;
export type ProjectManagedServiceHandle = ManagedServiceHandle & ProjectManagedServiceWitness & Readonly<{
    terminalView?: import('@happier-dev/protocol/terminal/workspace').SessionTerminalViewTargetV1;
    /** Launch-time warnings for this occurrence. Capture preference and ingest coverage have their own owner. */
    launchEnvironmentDiagnostics?: ManagedServiceProcessHandle['launchEnvironmentDiagnostics'];
    /** Host-owned retained dependencies publish through the existing diagnostic projection. */
    reportDependencyFailure?(failure: ActionExecuteFailure | null): void;
    readDependencyFailure?(): ActionExecuteFailure | undefined;
    /** Existing exact Home identity captured once at native admission, never resolved per observation. */
    homeServerIdentityId?: string | null;
    instanceId: string;
    serviceExportGeneration?: string;
    endpointKind: NonNullable<LocalServiceLaunchTargetV1['endpointKind']>;
    retirementSignal: AbortSignal;
    isCurrent(): boolean;
    inspectCurrentOccurrence(options?: Readonly<{ refresh?: true }>): Promise<ManagedServiceSnapshot>;
    isServing(): boolean;
    controlNative?(operation: 'start' | 'stop' | 'restart', options: Readonly<{ operation: MachineNativeEffectOperation;
        admittedContext?: import('@/daemon/local/services/launch/machineNativeEffectAdmission').MachineNativeEffectContext; signal?: AbortSignal }>): Promise<ManagedServiceNativeControlResult>;
    nativeControlCapabilities?: ManagedServiceProcessHandle['nativeControlCapabilities'];
    executeServiceCommand?(command: ServiceCommandV1, options: Readonly<{ operation: MachineNativeEffectOperation; signal?: AbortSignal }>): Promise<ServiceCommandResultV1>;
    /** Host-private person-terminal handoff; no caller command/cwd/endpoint. */
    withServiceShell?<TTerminal>(options: Readonly<{ operation: MachineNativeEffectOperation; signal?: AbortSignal }>,
        consume: (launch: HostAuthorizedPluginExecLaunch) => Promise<ServiceShellObservation<TTerminal>>): Promise<ServiceShellObservation<TTerminal>>;
    /** First-deploy compensation of this retained exact generation only. */
    removeNative?(options: Readonly<{ operation: MachineNativeEffectOperation; signal?: AbortSignal; stageOutput?: ProjectNativeStageOutput }>): Promise<ManagedServiceSnapshot>;
    /** Host-private exact keys retained by admitted native supervision. */
    readNativeEffectKeys?(options?: Readonly<{ signal?: AbortSignal }>): Promise<readonly MachineNativeEffectKey[]>;
    identity?: MachineDeploymentServiceIdentityV1;
    lifecyclePurpose: 'development' | 'deployment';
    actionScope: Readonly<{ kind: 'environment'; environmentId: string } | { kind: 'machine'; machineId: string }>;
    observeHealth(listener: (snapshot: ManagedServiceProcessHealthSnapshot) => void): Readonly<{ dispose(): void }>;
    /** Host-only cached health/desired-state fact; never a native inspection. */
    readHealthSnapshot?(): ManagedServiceProcessHealthSnapshot;
    expectNativeStop?: ManagedServiceProcessHandle['expectNativeStop'];
    readLogs?(options?: ManagedServiceNativeLogReadOptionsForHost): Promise<ManagedServiceNativeLogResultV1>;
    watchLogs?: NonNullable<ManagedServiceProcessHandle['watchNativeLogs']>;
    readAccounting?: ProjectBuiltinNativeLifecycle['readAccounting'];
    captureAccounting?(signal: AbortSignal): Promise<ReturnType<NonNullable<ProjectBuiltinNativeLifecycle['captureAccounting']>>>;
    /** Incumbent capture only; this read never inspects the engine or opens custody. */
    readNativeContainers?: ProjectBuiltinNativeLifecycle['nativeContainers'];
    refreshNativeContainers?: ProjectBuiltinNativeLifecycle['refreshNativeContainers'];
    readNativeDocker?: ProjectBuiltinNativeLifecycle['nativeDocker'];
    readNativeRuntimeFacts?: ProjectBuiltinNativeLifecycle['runtimeFacts'];
}>;
export type WorkspaceProjectManagedServiceHandle = Extract<ProjectManagedServiceHandle, { kind: 'workspace' }>;
export type EnvironmentProjectManagedServiceHandle = Extract<ProjectManagedServiceHandle, { kind: 'environment' }> & Readonly<{
    identity: MachineDeploymentServiceIdentityV1;
    lifecyclePurpose: 'deployment';
    actionScope: Readonly<{ kind: 'environment'; environmentId: string }>;
    controlNative: NonNullable<ProjectManagedServiceHandle['controlNative']>;
}>;
function isEnvironmentProjectManagedServiceHandle(handle: ProjectManagedServiceHandle): handle is EnvironmentProjectManagedServiceHandle {
    return handle.kind === 'environment' && handle.identity !== undefined && handle.lifecyclePurpose === 'deployment'
        && handle.actionScope.kind === 'environment' && handle.controlNative !== undefined;
}
export type ProjectManagedServiceSupervisionInput = ProjectManagedServiceWitness & Readonly<{
    specIdentity: string;
    /** Exact native evidence supplied by the admitted capture, never inferred from labels. */
    nativeInstances?: readonly ManagedServiceNativeInstanceV1[];
    signal?: AbortSignal;
    isCurrent(): boolean;
    processSpec: Readonly<{
        mode: Extract<ManagedServiceProcessSpec['mode'], { kind: 'managedSpawn' | 'native' }>;
        startupTimeoutMs?: number;
        interactiveTerminal?: Extract<ManagedServiceProcessSpec, { mode: { kind: 'managedSpawn' } }>['interactiveTerminal'];
        watchdog?: ManagedServiceProcessSpec['watchdog'];
        healthCheck?: Extract<NonNullable<ManagedServiceProcessSpec['healthCheck']>, { kind: 'http' }>;
    }>;
}> & (Readonly<{ kind: 'workspace'; nativeEffects?: never; authorizeLaunch: ProjectManagedServiceLaunchAuthorizer;
    /** Restore daemon-local environment readers for an adopted process, without launching it again. */
    restoreEnvironment?(signal: AbortSignal): Promise<() => Promise<void>>;
}>
    | Readonly<{ kind: 'environment'; authorizeLaunch?: never;
        /** Idempotent lease of the producer-bound observation IO; never native workload teardown. */
        releaseObservation(): Promise<void>;
        /** Cold first-use recovery joins a live observation instead of superseding
         * it: only the activating producer holds the generation's masking lease. */
        recovery?: true;
        processSpec: Readonly<{ mode: Extract<ManagedServiceProcessSpec['mode'], { kind: 'native'; builtinLifecycle: ProjectBuiltinNativeLifecycle }> }>;
        nativeEffects: Readonly<{
    keys: readonly MachineNativeEffectKey[];
    settleNative?: () => Promise<void>;
}> }>);
export type WorkspaceProjectManagedServiceSupervisionInput = Extract<ProjectManagedServiceSupervisionInput, { kind: 'workspace' }>;
export type EnvironmentProjectManagedServiceSupervisionInput = Extract<ProjectManagedServiceSupervisionInput, { kind: 'environment' }>;
type ProjectServiceEstablishmentInput = EnvironmentProjectManagedServiceSupervisionInput
    | (Omit<WorkspaceProjectManagedServiceSupervisionInput, 'workspace'> & Readonly<{ workspace: WorkspaceRefV1 }>);
export type ProjectManagedServiceResolution =
    | Readonly<{ status: 'found'; handle: ProjectManagedServiceHandle }>
    | Readonly<{ status: 'unknown' | 'mismatch' | 'stale' }>;
type ProjectManagedServicesScope = Readonly<{
    signal: AbortSignal;
    isOccurrenceCurrent(): boolean;
    sessionId?: never;
    operationId?: never;
    pluginId?: never;
    contributionQualifiedId?: never;
}>;

type ValidatedManagedServiceClientAccess =
    | Readonly<{ kind: 'none' }>
    | Readonly<{
        kind: 'hostBearer';
        injectEnvironmentKey: string;
        headerName: string;
        scheme: 'Bearer';
    }>
    | Readonly<{
        kind: 'hostBasic';
        username: string;
        injectPasswordEnvironmentKey: string;
    }>
    | Readonly<{
        kind: 'declaredSecretBasic';
        username: string;
        passwordSecretId: string;
        /** Exact `new URL(normalizedAttachUrl).origin` credential scope. */
        canonicalOrigin: string;
    }>;

export type ResolveDeclaredManagedServiceSecret = (query: Readonly<{
    scope: ManagedServicesScope;
    secretId: string;
    canonicalOrigin: string;
    signal?: AbortSignal;
}>) => Promise<DeclaredPluginSecretReadResult | null>;

/** Shown on a running service the daemon adopted after its launch listeners died with the previous daemon. */
const LAUNCH_LISTENERS_LOST_DIAGNOSTICS = Object.freeze([Object.freeze({
    code: LOCAL_SERVICE_LAUNCH_LISTENERS_LOST_CODE_V1, severity: 'warning' as const,
    message: 'Happier restarted since this service was started with capture. Captured calls may fail until you restart it.',
})]);
const SECRET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const HTTP_HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/u;
const MANAGED_SERVICE_REQUEST_METHODS = new Set([
    'GET',
    'HEAD',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS',
]);
// Like the incumbent ambient fetch pool, this pool lives with the process.
// Individual caller/handle signals still own each request and response body.
let managedServiceHttpDispatcher: Agent | undefined;

export function projectManagedServiceSpawnEnvironmentKeys(
    spec: ManagedServiceSpec,
): readonly string[] {
    if (spec.mode.kind !== 'spawn') return Object.freeze([]);
    const environmentKeys = new Set(Object.keys(spec.mode.launch.env ?? {}));
    if (
        spec.mode.endpoint.kind === 'assignAndInject'
        && spec.mode.endpoint.inject
    ) {
        const injection = spec.mode.endpoint.inject;
        if (injection.portEnvironmentKey) {
            environmentKeys.add(injection.portEnvironmentKey);
        }
        if (injection.baseUrlEnvironmentKey) {
            environmentKeys.add(injection.baseUrlEnvironmentKey);
        }
    }
    if (spec.clientAccess?.kind === 'hostBearer') {
        environmentKeys.add(spec.clientAccess.injectEnvironmentKey);
    } else if (spec.clientAccess?.kind === 'hostBasic') {
        environmentKeys.add(spec.clientAccess.injectPasswordEnvironmentKey);
    }
    if ('requestAuth' in spec && spec.requestAuth) {
        environmentKeys.add(spec.requestAuth.injectEnvironmentKey);
    }
    for (const binding of spec.credentialBindings ?? []) {
        if (binding.injection.kind === 'environment') {
            for (const key of Object.values(
                binding.injection.targetEnvironmentKeysByMaterializedKey,
            )) {
                environmentKeys.add(key);
            }
        } else if (binding.injection.kind === 'files') {
            for (const target of Object.values(
                binding.injection.pathsByFileId,
            )) {
                environmentKeys.add(target.environmentKey);
            }
        }
    }
    return Object.freeze([...environmentKeys].sort());
}

function fail(code: string, message: string, options?: ErrorOptions): never {
    throw new PluginError({ code, message }, options);
}

function sanitizedManagedServiceFailure(error: unknown, phase: string): PluginError {
    const establishmentCode = 'plugin_managed_service_establishment_failed';
    const pluginError = isPluginError(error) ? error : null;
    const declaredCode = pluginError?.code === establishmentCode ? null : readActionErrorCodeV1(pluginError);
    const projectedCause = projectActionFailureCauseV1(error, phase);
    // An authored diagnostic may have no native code while its typed refusal still does.
    const failureCause = projectedCause.errorCode === null && declaredCode !== null
        ? { ...projectedCause, errorCode: declaredCode }
        : projectedCause;
    // Summarize only classified facts: exception prose, details and environment may contain credentials.
    const cause = new PluginError({
        code: declaredCode ?? failureCause.errorCode ?? establishmentCode,
        message: `${failureCause.errorClass}: ${failureCause.errorCode ?? 'Managed service operation failed'}`,
        ...(pluginError ? { retryable: pluginError.retryable } : {}),
        failureCause,
    });
    return new PluginError({ code: establishmentCode,
        message: 'Managed service establishment failed', failureCause }, { cause });
}

function translateError(error: unknown, phase = 'managed_service.establishment'): never {
    if (!isPluginError(error)) {
        throw sanitizedManagedServiceFailure(error, phase);
    }
    // The canonical requester launch owner supplies a closed no-effect reason
    // and retryability. Establishment presentation must not erase that refusal.
    if (error.code === 'agent_isolation_unavailable' || error.code === 'credential_request_redirect_refused'
        // The Project's setup ran and failed before this service could start: the setup is the failure.
        || error.code === 'project_setup_step_failed') throw error;
    const code = (() => {
        if (
            error.code.startsWith('plugin_managed_service_')
            || error.code === 'plugin_managed_server_termination_incomplete'
            || error.code === 'plugin_operation_aborted'
            || error.code === 'native_tool_unavailable'
        ) return error.code;
        switch (error.code) {
            case 'plugin_managed_server_id_invalid':
            case 'plugin_managed_server_endpoint_invalid':
            case 'plugin_managed_server_endpoint_denied':
            case 'plugin_managed_server_health_invalid':
            case 'plugin_managed_server_watchdog_invalid':
            case 'plugin_managed_server_timeout_invalid':
                return 'plugin_managed_service_spec_invalid';
            case 'plugin_managed_server_health_timeout':
                return 'plugin_managed_service_health_timeout';
            case 'plugin_managed_server_aborted':
                return 'plugin_operation_aborted';
            default:
                return 'plugin_managed_service_establishment_failed';
        }
    })();
    if (code === 'plugin_managed_service_establishment_failed') {
        const failure = LocalServiceEstablishmentFailureV1Schema.safeParse(error.details && typeof error.details === 'object'
            && !Array.isArray(error.details) && 'establishmentFailure' in error.details
            ? error.details.establishmentFailure : undefined);
        // Repeated presentation keeps the original typed refusal without copying private content.
        const cause = error.code === code && isPluginError(error.cause) ? error.cause : error;
        const sanitized = sanitizedManagedServiceFailure(cause, phase);
        throw new PluginError({ ...sanitized.data,
            ...(failure.success ? { details: { establishmentFailure: failure.data } } : {}) }, { cause: sanitized.cause });
    }
    throw new PluginError({
        code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
        failureCause: error.data.failureCause ?? projectActionFailureCauseV1(error, phase),
    }, error.cause === undefined ? undefined : { cause: error.cause });
}

function flattenManagedServiceCleanupFailures(
    failures: readonly unknown[],
): PluginError[] {
    const flattened: PluginError[] = [];
    const append = (failure: unknown): void => {
        if (failure instanceof AggregateError) {
            for (const nested of failure.errors) append(nested);
            return;
        }
        flattened.push(sanitizedManagedServiceFailure(failure, 'managed_service.cleanup'));
    };
    for (const failure of failures) append(failure);
    return flattened;
}

function managedServiceCleanupAggregate(
    failures: readonly unknown[],
    message: string,
    primaryFailure?: unknown,
): AggregateError & Readonly<{ code: string }> {
    const failureCause = primaryFailure === undefined ? undefined
        : sanitizedManagedServiceFailure(primaryFailure, 'managed_service.establishment').data.failureCause;
    return Object.assign(new AggregateError(
        flattenManagedServiceCleanupFailures(failures),
        message,
    ), {
        code: 'plugin_managed_service_establishment_failed',
        ...(failureCause === undefined ? {} : { failureCause }),
    });
}

function specInvalid(message: string): never {
    return fail('plugin_managed_service_spec_invalid', message);
}

function stableJson(value: unknown): string {
    if (value === undefined) return 'null';
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map(stableJson).join(',')}]`;
    }
    const record = value as Readonly<Record<string, unknown>>;
    return `{${Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
        .join(',')}}`;
}

function canonicalSpecIdentity(spec: ManagedServiceSpec): string {
    const healthCheck = spec.healthCheck?.kind === 'none'
        ? undefined
        : spec.healthCheck;
    if (spec.mode.kind === 'attach') {
        let baseUrl = spec.mode.baseUrl;
        try {
            baseUrl = new URL(baseUrl).toString().replace(/\/$/u, '');
        } catch {
            // The process mechanic returns the stable public validation error.
        }
        return stableJson({
            ...spec,
            mode: { ...spec.mode, baseUrl },
            healthCheck,
        });
    }
    if (spec.mode.kind === 'native') {
        return stableJson({ ...spec, healthCheck });
    }
    const endpoint = spec.mode.endpoint;
    return stableJson({
        ...spec,
        mode: {
            ...spec.mode,
            launch: {
                ...spec.mode.launch,
                args: spec.mode.launch.args ?? [],
                env: spec.mode.launch.env ?? {},
            },
            endpoint: endpoint.kind === 'assignAndInject'
                ? {
                    ...endpoint,
                    host: endpoint.host ?? '127.0.0.1',
                }
                : endpoint,
        },
        healthCheck,
    });
}

function managedServiceSpecConflict(incumbentIdentity: string, requestedIdentity: string): PluginError {
    const incumbent = JSON.parse(incumbentIdentity) as ManagedServiceSpec;
    const requested = JSON.parse(requestedIdentity) as ManagedServiceSpec;
    // Diagnostic labels are fixed. Launch values, environment keys and
    // private paths must stay in the owner, even when the spec conflicts.
    const fields = {
        'mode.kind': [incumbent.mode.kind, requested.mode.kind],
        'mode.launch.env': ['launch' in incumbent.mode ? incumbent.mode.launch.env : undefined,
            'launch' in requested.mode ? requested.mode.launch.env : undefined],
        'mode.launch': ['launch' in incumbent.mode ? incumbent.mode.launch : undefined,
            'launch' in requested.mode ? requested.mode.launch : undefined],
        mode: [incumbent.mode, requested.mode],
        credentialBindings: [incumbent.credentialBindings, requested.credentialBindings],
        clientAccess: [incumbent.clientAccess, requested.clientAccess],
        requestAuth: ['requestAuth' in incumbent ? incumbent.requestAuth : undefined,
            'requestAuth' in requested ? requested.requestAuth : undefined],
        healthCheck: [incumbent.healthCheck, requested.healthCheck],
        healthPolicy: [incumbent.healthPolicy, requested.healthPolicy],
        startupTimeoutMs: [incumbent.startupTimeoutMs, requested.startupTimeoutMs],
        durableLog: [incumbent.durableLog, requested.durableLog],
    };
    const field = Object.entries(fields).find(([, [prior, next]]) => !isDeepStrictEqual(prior, next))?.[0] ?? 'spec';
    const code = 'plugin_managed_service_spec_conflict';
    return new PluginError({
        code,
        message: `The managed service specification differs in ${field}. Restart the provider service to apply the requested specification.`,
        failureCause: {
            phase: 'managed_service.supervise',
            errorClass: 'Error',
            errorCode: code,
            httpStatus: null,
            nativeErrorReason: field,
        },
    });
}

function assertScopeCurrent(scope: ManagedServicesScope): void {
    if (scope.signal?.aborted || !scope.isOccurrenceCurrent()) {
        throw managedServiceUnavailable('invocation_not_current', 'Managed-service invocation authority is no longer current', { pluginId: scope.pluginId });
    }
}

function readsCurrent(check: () => boolean): boolean {
    try {
        return check() === true;
    } catch {
        return false;
    }
}

function assertManagedProviderCurrent(
    binding: ManagedProviderRuntimeInvocationBinding | null,
): asserts binding is ManagedProviderRuntimeInvocationBinding {
    if (
        !binding
        || binding.realm !== 'managedProviderStart'
        || binding.providerLocalId.trim().length === 0
        || !readsCurrent(binding.isCurrent)
    ) {
        throw managedServiceUnavailable('provider_invocation_unavailable', 'Managed Provider invocation authority is unavailable');
    }
}

function assertCanonicalName(
    value: unknown,
    kind: 'environment' | 'header' | 'file',
): asserts value is string {
    if (
        typeof value !== 'string'
        || value.length < 1
        || value !== value.trim()
        || (kind === 'environment'
            && !isValidProcessEnvKey(value))
        || (kind === 'header'
            && !HTTP_HEADER_NAME_PATTERN.test(value))
    ) {
        specInvalid(`Managed-service ${kind} materialization name is invalid`);
    }
}

function assertUniqueNames(
    values: readonly string[],
    kind: 'environment' | 'header' | 'file',
): readonly string[] {
    if (values.length < 1) {
        return specInvalid(
            `Managed-service ${kind} materialization must request at least one name`,
        );
    }
    const seen = new Set<string>();
    for (const value of values) {
        assertCanonicalName(value, kind);
        const identity = kind === 'header'
            ? value.toLowerCase()
            : value;
        if (seen.has(identity)) {
            return specInvalid(
                `Managed-service ${kind} materialization names must be unique`,
            );
        }
        seen.add(identity);
    }
    return values;
}

function assertExactRecordKeys(
    record: Readonly<Record<string, unknown>>,
    requested: readonly string[],
    kind: 'environment' | 'header' | 'file',
): void {
    const actual = Object.keys(record);
    if (actual.length !== requested.length) {
        return specInvalid(
            `Managed-service ${kind} materialization returned a partial shape`,
        );
    }
    const actualIdentities = new Set(actual.map((value) => (
        kind === 'header' ? value.toLowerCase() : value
    )));
    for (const requestedName of requested) {
        const identity = kind === 'header'
            ? requestedName.toLowerCase()
            : requestedName;
        if (!actualIdentities.has(identity)) {
            return specInvalid(
                `Managed-service ${kind} materialization returned a mismatched shape`,
            );
        }
    }
}

type ValidatedCredentialBinding = Readonly<{
    binding: ManagedServiceCredentialBinding;
    requestedNames: readonly string[];
}>;

type ValidatedRequestAuth = Readonly<{
    capabilityPath: string;
    injectEnvironmentKey: string;
    isCurrent(): boolean;
}>;

function validateRequestAuth(
    spec: ManagedServiceSpec,
    context: ManagedServicesInvocationBindingContext,
): ValidatedRequestAuth | null {
    if (!('requestAuth' in spec)) return null;
    const requestAuth = spec.requestAuth;
    if (requestAuth === undefined) return null;
    if (
        typeof requestAuth !== 'object'
        || (requestAuth.kind !== 'connectedAccountCapabilityPath'
            && requestAuth.kind !== 'connectedAccountConsumerAccessPath')
        || Object.keys(requestAuth).length !== 2
        || !Object.hasOwn(requestAuth, 'kind')
        || !Object.hasOwn(requestAuth, 'injectEnvironmentKey')
    ) {
        return specInvalid(
            'Managed-service request-auth declaration is invalid',
        );
    }
    assertCanonicalName(
        requestAuth.injectEnvironmentKey,
        'environment',
    );
    if (spec.mode.kind !== 'spawn') {
        return specInvalid(
            'Attached services cannot receive request-auth capability paths',
        );
    }
    assertManagedProviderCurrent(context.managedProvider);
    const binding = context.requestAuth;
    if (
        !binding
        || binding.realm !== 'managedProviderStart'
        || binding.requestAuthUses.length === 0
        || typeof binding.capabilityPath !== 'string'
        || binding.capabilityPath.length === 0
        || binding.capabilityPath !== binding.capabilityPath.trim()
        || binding.capabilityPath.includes('\0')
        || !isAbsolute(binding.capabilityPath)
        || !binding.isCurrent()
    ) {
        throw managedServiceUnavailable('request_auth_unavailable', 'Managed Provider request-auth capability authority is unavailable', { serviceId: spec.id });
    }
    return Object.freeze({
        capabilityPath: binding.capabilityPath,
        injectEnvironmentKey: requestAuth.injectEnvironmentKey,
        isCurrent: () => binding.isCurrent(),
    });
}

function assertRequestAuthCurrent(
    requestAuth: ValidatedRequestAuth | null,
): void {
    if (requestAuth && !requestAuth.isCurrent()) {
        throw managedServiceUnavailable('request_auth_not_current', 'Managed Provider request-auth capability authority is no longer current');
    }
}

function validateCredentialBindings(
    spec: ManagedServiceSpec,
    requestAuth: ValidatedRequestAuth | null,
    context: ManagedServicesInvocationBindingContext,
): readonly ValidatedCredentialBinding[] {
    const bindings = spec.credentialBindings ?? [];
    if (bindings.length > 0 && spec.durableLog?.enabled === true) {
        return specInvalid(
            'Credential-bearing managed services cannot enable durable logging',
        );
    }
    const environmentDestinations = new Set<string>();
    const headerDestinations = new Set<string>();
    const addEnvironmentDestination = (value: string): void => {
        assertCanonicalName(value, 'environment');
        // Windows environment names are case-insensitive. Keep one portable
        // ownership identity so an author key cannot shadow a host injection
        // only on that platform.
        const normalized = value.toUpperCase();
        if (environmentDestinations.has(normalized)) {
            specInvalid(
                'Managed-service environment injection destinations must be unique',
            );
        }
        environmentDestinations.add(normalized);
    };
    const addHeaderDestination = (value: string): void => {
        assertCanonicalName(value, 'header');
        const normalized = value.toLowerCase();
        if (headerDestinations.has(normalized)) {
            specInvalid(
                'Managed-service HTTP header injection destinations must be unique',
            );
        }
        headerDestinations.add(normalized);
    };
    if (spec.mode.kind === 'spawn') {
        for (const key of Object.keys(spec.mode.launch.env ?? {})) {
            addEnvironmentDestination(key);
        }
        if (spec.mode.endpoint.kind === 'assignAndInject') {
            const injection = spec.mode.endpoint.inject;
            if (injection?.portEnvironmentKey) {
                addEnvironmentDestination(
                    injection.portEnvironmentKey,
                );
            }
            if (injection?.baseUrlEnvironmentKey) {
                addEnvironmentDestination(
                    injection.baseUrlEnvironmentKey,
                );
            }
        }
    }
    if (spec.clientAccess?.kind === 'hostBearer') {
        addEnvironmentDestination(
            spec.clientAccess.injectEnvironmentKey,
        );
        addHeaderDestination(spec.clientAccess.headerName);
    } else if (spec.clientAccess?.kind === 'hostBasic') {
        addEnvironmentDestination(
            spec.clientAccess.injectPasswordEnvironmentKey,
        );
        addHeaderDestination('authorization');
    } else if (spec.clientAccess?.kind === 'declaredSecretBasic') {
        // An attached server is not this host's child, so there is no
        // environment destination — only the request/health authorization
        // header the host renders from the user's own secret.
        addHeaderDestination('authorization');
    }
    if (requestAuth) {
        addEnvironmentDestination(
            requestAuth.injectEnvironmentKey,
        );
    }
    if (spec.healthCheck?.kind === 'http') {
        for (const name of Object.keys(
            spec.healthCheck.headers ?? {},
        )) {
            addHeaderDestination(name);
        }
    }
    const out: ValidatedCredentialBinding[] = [];
    if (bindings.length === 0) return Object.freeze(out);
    for (const binding of bindings) {
        const request = binding.request;
        const injection = binding.injection;
        if (request.kind === 'environment') {
            const names = assertUniqueNames(
                request.keys,
                'environment',
            );
            if (injection.kind !== 'environment') {
                return specInvalid(
                    'Environment materialization requires environment injection',
                );
            }
            if (spec.mode.kind === 'attach') {
                return specInvalid(
                    'Attached services cannot receive environment credentials',
                );
            }
            assertExactRecordKeys(
                injection.targetEnvironmentKeysByMaterializedKey,
                names,
                'environment',
            );
            for (const destination of Object.values(
                injection.targetEnvironmentKeysByMaterializedKey,
            )) {
                addEnvironmentDestination(destination);
            }
            out.push(Object.freeze({ binding, requestedNames: names }));
            continue;
        }
        if (request.kind === 'files') {
            const names = assertUniqueNames(request.fileIds, 'file');
            if (injection.kind !== 'files') {
                return specInvalid(
                    'File materialization requires file injection',
                );
            }
            if (spec.mode.kind === 'attach') {
                return specInvalid(
                    'Attached services cannot receive credential files',
                );
            }
            assertExactRecordKeys(
                injection.pathsByFileId,
                names,
                'file',
            );
            for (const destination of Object.values(
                injection.pathsByFileId,
            )) {
                addEnvironmentDestination(destination.environmentKey);
            }
            out.push(Object.freeze({ binding, requestedNames: names }));
            continue;
        }
        const names = assertUniqueNames(
            request.headerNames,
            'header',
        );
        if (injection.kind !== 'httpHeaders') {
            return specInvalid(
                'HTTP-header materialization requires HTTP-header injection',
            );
        }
        if (
            injection.target === 'providerRequests'
            || injection.target === 'healthAndProviderRequests'
        ) {
            if (spec.mode.kind !== 'spawn') {
                return specInvalid(
                    'Provider-request credentials require a managed Provider spawn',
                );
            }
            assertManagedProviderCurrent(context.managedProvider);
        }
        if (
            injection.target !== 'providerRequests'
            && spec.healthCheck?.kind !== 'http'
        ) {
            return specInvalid(
                'Health-request credentials require an HTTP health check',
            );
        }
        for (const destination of names) {
            addHeaderDestination(destination);
        }
        out.push(Object.freeze({ binding, requestedNames: names }));
    }
    return Object.freeze(out);
}

function validateClientAccess(
    spec: ManagedServiceSpec,
    scope: ManagedServicesScope,
    context: ManagedServicesInvocationBindingContext,
    custodyOwner: ManagedServiceProcessSupervisorHost['custodyOwner'],
): ValidatedManagedServiceClientAccess {
    const access = spec.clientAccess;
    if (!access || access.kind === 'none') {
        return Object.freeze({ kind: 'none' });
    }
    if (access.kind === 'hostBearer') {
        if (spec.mode.kind !== 'spawn') {
            return specInvalid(
                'Host-bearer client access requires a managed Provider spawn',
            );
        }
        assertManagedProviderCurrent(context.managedProvider);
        return Object.freeze({ ...access });
    }
    if (access.kind === 'declaredSecretBasic') {
        // Mirror image of the host-minted kinds: a credential the host mints
        // only means something to a process the host started, and a credential
        // the *user* recorded only means something to a server the user runs.
        if (spec.mode.kind !== 'attach') {
            return specInvalid(
                'Declared-secret Basic client access requires an attached service',
            );
        }
        if (
            typeof access.passwordSecretId !== 'string'
            || access.passwordSecretId.length < 1
            || access.passwordSecretId.length > 256
            || !SECRET_ID_PATTERN.test(access.passwordSecretId)
        ) {
            return specInvalid(
                'Declared-secret Basic password secret id is invalid',
            );
        }
        const username = access.username ?? '';
        if (
            typeof username !== 'string'
            || username.length > 256
            || username !== username.trim()
            || username.includes(':')
            || CONTROL_CHARACTER_PATTERN.test(username)
        ) {
            return specInvalid('Declared-secret Basic username is invalid');
        }
        const endpoint = readManagedServiceEndpointUrl(spec.mode.baseUrl, {
            hostPolicy: 'userDeclaredAttach',
        });
        if (!endpoint.ok) {
            return specInvalid(
                'Declared-secret Basic client access requires a valid attached endpoint',
            );
        }
        return Object.freeze({
            kind: 'declaredSecretBasic' as const,
            username,
            passwordSecretId: access.passwordSecretId,
            canonicalOrigin: new URL(endpoint.endpoint.baseUrl).origin,
        });
    }
    if (spec.mode.kind !== 'spawn') {
        return specInvalid(
            'Host-Basic client access requires an owned spawn',
        );
    }
    // Host-Basic is a host-minted secret the custody owner both generates and
    // holds; it is never disclosed to the plugin. Under Session-runner custody
    // the minting process is the runner, so the credential is only meaningful
    // inside an exact Session lifecycle scope. Under daemon custody the daemon
    // mints, holds and attaches it itself — the same trust boundary host-bearer
    // already relies on above — but its credential must still belong to an
    // exact operation. A occurrenceId only bounds that operation; it is not
    // credential custody by itself.
    if (custodyOwner === 'sessionRunner' && !scope.sessionId) {
        return specInvalid(
            'Host-Basic client access requires an exact Session lifecycle scope',
        );
    }
    if (custodyOwner === 'daemon' && !scope.operationId) {
        return specInvalid(
            'Host-Basic client access requires an exact daemon operation lifecycle scope',
        );
    }
    if (
        typeof access.username !== 'string'
        || access.username.length < 1
        || access.username.length > 256
        || access.username !== access.username.trim()
        || access.username.includes(':')
        || CONTROL_CHARACTER_PATTERN.test(access.username)
    ) {
        return specInvalid('Host-Basic username is invalid');
    }
    if (
        typeof access.injectPasswordEnvironmentKey !== 'string'
        || access.injectPasswordEnvironmentKey.length < 1
        || access.injectPasswordEnvironmentKey.length > 128
        || access.injectPasswordEnvironmentKey
            !== access.injectPasswordEnvironmentKey.trim()
        || !isValidProcessEnvKey(
            access.injectPasswordEnvironmentKey,
        )
    ) {
        return specInvalid(
            'Host-Basic password environment destination is invalid',
        );
    }
    return Object.freeze({ ...access });
}

function renderHostClientCredential(
    access: ValidatedManagedServiceClientAccess,
    value: string,
): ManagedServiceProcessCredential | undefined {
    if (access.kind === 'none') return undefined;
    if (access.kind === 'declaredSecretBasic') {
        return Object.freeze({
            httpHeader: Object.freeze({
                name: 'authorization',
                value: `Basic ${Buffer.from(
                    `${access.username}:${value}`,
                    'utf8',
                ).toString('base64')}`,
            }),
        });
    }
    if (access.kind === 'hostBasic') {
        return Object.freeze({
            environment: Object.freeze({
                name: access.injectPasswordEnvironmentKey,
                value,
            }),
            httpHeader: Object.freeze({
                name: 'authorization',
                value: `Basic ${Buffer.from(
                    `${access.username}:${value}`,
                    'utf8',
                ).toString('base64')}`,
            }),
        });
    }
    return Object.freeze({
        environment: Object.freeze({
            name: access.injectEnvironmentKey,
            value,
        }),
        httpHeader: Object.freeze({
            name: access.headerName,
            value: `${access.scheme} ${value}`,
        }),
    });
}

function createHostClientCredential(
    access: ValidatedManagedServiceClientAccess,
): ManagedServiceProcessCredential | undefined {
    if (access.kind === 'declaredSecretBasic') return undefined;
    return renderHostClientCredential(
        access,
        createPrivateBearerCredential(),
    );
}

/**
 * Resolves the one credential an attached service can be authenticated with.
 *
 * A present lease with an absent or empty value is the unauthenticated case.
 * A missing lease means its custody authority is unavailable and must fail
 * closed. The static process shape remains credential-free while the owner
 * still resolves the declared secret again before each health or exact-handle
 * request.
 */
type ResolvedDeclaredClientCredential = Readonly<{
    credential: ManagedServiceProcessCredential | undefined;
    environmentValue?: string;
    isCurrent?: DeclaredPluginSecretReadResult['isCurrent'];
}>;

async function resolveDeclaredClientCredential(
    access: ValidatedManagedServiceClientAccess,
    scope: ManagedServicesScope,
    resolveDeclaredSecret: ResolveDeclaredManagedServiceSecret | undefined,
    signal: AbortSignal | undefined,
): Promise<ResolvedDeclaredClientCredential> {
    if (access.kind !== 'declaredSecretBasic') {
        return Object.freeze({ credential: createHostClientCredential(access) });
    }
    if (!resolveDeclaredSecret) {
        throw managedServiceUnavailable('declared_secret_resolver_unavailable', 'Declared-secret client access is unavailable', { pluginId: scope.pluginId });
    }
    const secret = await resolveDeclaredSecret({
        scope,
        secretId: access.passwordSecretId,
        canonicalOrigin: access.canonicalOrigin,
        ...(signal ? { signal } : {}),
    });
    if (secret === null) {
        throw managedServiceUnavailable('declared_secret_unavailable', 'Declared-secret client access is unavailable', { pluginId: scope.pluginId });
    }
    return Object.freeze({
        credential: typeof secret.value === 'string' && secret.value.length > 0
            ? renderHostClientCredential(access, secret.value)
            : undefined,
        ...(typeof secret.value === 'string' && secret.value.length > 0
            ? { environmentValue: secret.value }
            : {}),
        isCurrent: secret.isCurrent,
    });
}

function translateHealthCheck(
    value: NormalizedManagedServiceSpec['healthCheck'],
    credentialHeaders: Readonly<Record<string, string>>,
    clientCredentialHeader:
        | Readonly<{ name: string; value: string }>
        | undefined,
    resolveHealthHeaders:
        | ((signal?: AbortSignal) => Promise<ManagedServiceProcessHealthHeaderLease>)
        | undefined,
): ManagedServiceProcessSpec['healthCheck'] {
    if (!value || value.kind === 'none') return undefined;
    if (value.kind === 'command') return value;
    const headers = Object.freeze({
        ...(value.headers ?? {}),
        ...credentialHeaders,
        ...(clientCredentialHeader
            ? { [clientCredentialHeader.name]: clientCredentialHeader.value }
            : {}),
    });
    return Object.freeze({
        kind: 'http' as const,
        ...(value.alternatives
            ? {
                alternatives: Object.freeze(value.alternatives.map(
                    (alternative) => Object.freeze({
                        target: Object.freeze({
                            kind: 'serverPath' as const,
                            path: alternative.target.path,
                        }),
                        response: alternative.response,
                    }),
                )),
            }
            : {}),
        ...(value.target
            ? {
                target: Object.freeze({
                    kind: 'serverPath' as const,
                    path: value.target.path,
                }),
            }
            : {}),
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
        ...(resolveHealthHeaders
            ? { resolveHeaders: resolveHealthHeaders }
            : {}),
        timeoutMs: value.timeoutMs,
    });
}

function translateSpec(
    spec: NormalizedManagedServiceSpec,
    materialized: Readonly<{
        environment: Readonly<Record<string, string>>;
        healthHeaders: Readonly<Record<string, string>>;
        requestHeaders(
            target: 'health' | 'provider',
        ): Promise<Readonly<Record<string, string>>>;
        hasHealthRequestHeaders: boolean;
    }>,
    requestAuth: ValidatedRequestAuth | null,
    credential: ManagedServiceProcessCredential | undefined,
    resolveHealthHeaders:
        | ((signal?: AbortSignal) => Promise<ManagedServiceProcessHealthHeaderLease>)
        | undefined,
    nativeLifecycle?: ManagedServiceNativeLifecycleV1,
    observeRequestOutages = false,
): ManagedServiceProcessSpec {
    const healthCheck = translateHealthCheck(
        spec.healthCheck,
        materialized.healthHeaders,
        credential?.httpHeader,
        resolveHealthHeaders,
    );
    const watchdog = Object.freeze({
        intervalMs: spec.healthPolicy.intervalMs,
        missedIntervals: spec.healthPolicy.consecutiveFailures,
    });
    if (spec.mode.kind === 'attach') {
        return Object.freeze({
            id: spec.id,
            mode: Object.freeze({
                kind: 'externalAttach' as const,
                baseUrl: spec.mode.baseUrl,
                ...(credential ? { credential } : {}),
            }),
            ...(healthCheck ? { healthCheck } : {}),
            watchdog,
            startupTimeoutMs: spec.startupTimeoutMs,
        });
    }
    if (spec.mode.kind === 'native') {
        if (!nativeLifecycle) {
            throw managedServiceUnavailable('native_lifecycle_unavailable', 'Declared native service lifecycle is unavailable', { serviceId: spec.id });
        }
        return Object.freeze({
            id: spec.id,
            mode: Object.freeze({
                kind: 'native' as const,
                instance: spec.mode.instance,
                lifecycle: nativeLifecycle,
            }),
            launch: spec.mode.launch,
            watchdog,
            startupTimeoutMs: spec.startupTimeoutMs,
        });
    }
    if (spec.mode.endpoint.kind === 'none') {
        return Object.freeze({
            id: spec.id,
            mode: Object.freeze({
                kind: 'managedSpawn' as const,
                endpointNone: true as const,
                ...(credential ? { credential } : {}),
            }),
            launch: Object.freeze({
                ...spec.mode.launch,
                env: Object.freeze({
                    ...(spec.mode.launch.env ?? {}),
                    ...materialized.environment,
                    ...(requestAuth
                        ? { [requestAuth.injectEnvironmentKey]: requestAuth.capabilityPath }
                        : {}),
                }),
            }),
            ...(healthCheck ? { healthCheck } : {}),
            watchdog,
            startupTimeoutMs: spec.startupTimeoutMs,
            ...(spec.durableLog ? { durableLog: spec.durableLog } : {}),
        });
    }
    if (spec.mode.endpoint.kind === 'detectAfterLaunch') {
        const environment = Object.freeze({
            ...materialized.environment,
            ...(requestAuth
                ? {
                    [requestAuth.injectEnvironmentKey]:
                        requestAuth.capabilityPath,
                }
                : {}),
        });
        return Object.freeze({
            id: spec.id,
            mode: Object.freeze({
                kind: 'managedSpawn' as const,
                endpointDetection: Object.freeze({
                    kind: 'detectAfterLaunch' as const,
                    minimumConfidence:
                        spec.mode.endpoint.minimumConfidence ?? 'high',
                }),
                ...(credential ? { credential } : {}),
            }),
            launch: Object.freeze({
                ...spec.mode.launch,
                ...(Object.keys(environment).length > 0
                    ? {
                        env: Object.freeze({
                            ...(spec.mode.launch.env ?? {}),
                            ...environment,
                        }),
                    }
                    : {}),
            }),
            ...(healthCheck ? { healthCheck } : {}),
            watchdog,
            startupTimeoutMs: spec.startupTimeoutMs,
            ...(spec.durableLog ? { durableLog: spec.durableLog } : {}),
        });
    }
    const endpoint = spec.mode.endpoint;
    const injection = endpoint.inject;
    const port = endpoint.port.kind === 'fixed'
        ? endpoint.port.port
        : endpoint.port.preferredPort;
    const environment = Object.freeze({
        ...materialized.environment,
        ...(requestAuth
            ? {
                [requestAuth.injectEnvironmentKey]:
                    requestAuth.capabilityPath,
            }
            : {}),
    });
    return Object.freeze({
        id: spec.id,
        mode: Object.freeze({
            kind: 'managedSpawn' as const,
            host: endpoint.host ?? '127.0.0.1',
            ...(port !== undefined ? { port } : {}),
            ...(injection?.argument
                ? { portArgument: injection.argument }
                : {}),
            ...(injection?.portEnvironmentKey
                ? {
                    portEnvironmentKey:
                        injection.portEnvironmentKey,
                }
                : {}),
            ...(injection?.baseUrlEnvironmentKey
                ? {
                    baseUrlEnvironmentKey:
                        injection.baseUrlEnvironmentKey,
                }
                : {}),
            onPortCollision: endpoint.port.onCollision,
            ...(observeRequestOutages ? { observeRequestOutages: true as const } : {}),
            ...(credential ? { credential } : {}),
        }),
        launch: Object.freeze({
            ...spec.mode.launch,
            ...(Object.keys(environment).length > 0
                ? {
                    env: Object.freeze({
                        ...(spec.mode.launch.env ?? {}),
                        ...environment,
                    }),
                }
                : {}),
        }),
        ...(healthCheck ? { healthCheck } : {}),
        watchdog,
        startupTimeoutMs: spec.startupTimeoutMs,
        ...(spec.durableLog
            ? { durableLog: spec.durableLog }
            : {}),
    });
}

type MaterializedCredentialSpec = Readonly<{
    environment: Readonly<Record<string, string>>;
    healthHeaders: Readonly<Record<string, string>>;
    requestHeaders(
        target: 'health' | 'provider',
    ): Promise<Readonly<Record<string, string>>>;
    hasHealthRequestHeaders: boolean;
    isInvalidated(): boolean;
    dispose(): Promise<void>;
}>;

async function stopInvalidatedManagedService(
    handle: ManagedServiceProcessHandle,
): Promise<void> {
    let stopFailure: unknown;
    let result: Awaited<ReturnType<ManagedServiceProcessHandle['stop']>> | undefined;
    try {
        result = await handle.stop();
    } catch (error) {
        stopFailure = error;
    }
    if (result?.status === 'stopped' || result?.status === 'detached') return;
    if (result?.status === 'unsupported') {
        throw managedServiceUnavailable('stop_unsupported', 'Managed service Stop is unsupported',
            { phase: 'managed_service.stop' });
    }
    if (stopFailure === undefined) {
        stopFailure = new PluginError({
            code: 'plugin_managed_server_termination_incomplete',
            message: 'Managed server termination could not be verified',
            retryable: true,
        });
    }
    try {
        await handle.dispose();
    } catch (error) {
        throw managedServiceCleanupAggregate(
            [stopFailure, error],
            'Managed service invalidation cleanup failed',
        );
    }
}

type CredentialBindingCleanupOwner = Readonly<{
    registerFileLease(lease: ManagedServiceCredentialFileCleanup): void;
    registerSubscription(subscription: Readonly<{ dispose(): void }>): void;
    dispose(): Promise<void>;
}>;

function createCredentialBindingCleanupOwner(): CredentialBindingCleanupOwner {
    const fileLeases: ManagedServiceCredentialFileCleanup[] = [];
    const subscriptions: Array<Readonly<{ dispose(): void }>> = [];
    let disposePromise: Promise<void> | null = null;
    let disposed = false;
    const dispose = async (): Promise<void> => {
        if (disposed) return;
        if (disposePromise) return await disposePromise;
        const attempt = (async () => {
            const failures: unknown[] = [];
            for (let index = fileLeases.length - 1; index >= 0; index -= 1) {
                try {
                    await fileLeases[index]!.dispose();
                    fileLeases.splice(index, 1);
                } catch (error) {
                    failures.push(error);
                }
            }
            for (let index = subscriptions.length - 1; index >= 0; index -= 1) {
                try {
                    subscriptions[index]!.dispose();
                    subscriptions.splice(index, 1);
                } catch (error) {
                    failures.push(error);
                }
            }
            if (failures.length > 0) {
                throw managedServiceCleanupAggregate(
                    failures,
                    'Managed-service credential cleanup failed',
                );
            }
            disposed = true;
        })();
        disposePromise = attempt;
        try {
            await attempt;
        } finally {
            if (disposePromise === attempt) disposePromise = null;
        }
    };
    return Object.freeze({
        registerFileLease(lease) {
            if (disposed) {
                return fail(
                    'plugin_managed_service_establishment_failed',
                    'Managed-service credential cleanup is already complete',
                );
            }
            fileLeases.push(lease);
        },
        registerSubscription(subscription) {
            if (disposed) {
                return fail(
                    'plugin_managed_service_establishment_failed',
                    'Managed-service credential cleanup is already complete',
                );
            }
            subscriptions.push(subscription);
        },
        dispose,
    });
}

async function materializeCredentialBindings(input: Readonly<{
    spec: ManagedServiceSpec;
    bindings: readonly ValidatedCredentialBinding[];
    scope: ManagedServicesScope;
    context: ManagedServicesInvocationBindingContext;
    cleanup: CredentialBindingCleanupOwner;
    signal?: AbortSignal;
}>): Promise<MaterializedCredentialSpec> {
    if (input.bindings.length === 0) {
        return Object.freeze({
            environment: Object.freeze({}),
            healthHeaders: Object.freeze({}),
            async requestHeaders() {
                return Object.freeze({});
            },
            hasHealthRequestHeaders: false,
            isInvalidated: () => false,
            dispose: input.cleanup.dispose,
        });
    }
    const connectedAccounts = input.context.connectedAccounts;
    if (!connectedAccounts) {
        throw managedServiceUnavailable('connected_account_materialization_unavailable', 'Connected Accounts materialization is unavailable for managed services', { serviceId: input.spec.id, pluginId: input.scope.pluginId });
    }
    const environment = Object.create(null) as Record<string, string>;
    const healthHeaders = Object.create(null) as Record<string, string>;
    const providerHeaders = Object.create(null) as Record<string, string>;
    let invalidated = false;
    let headerLeaseStale = false;
    let headerLeaseRevision = 0;
    let currentHealthHeaders: Readonly<Record<string, string>> =
        Object.freeze({});
    let currentProviderHeaders: Readonly<Record<string, string>> =
        Object.freeze({});
    let headerRefresh: Promise<void> | null = null;
    const invalidate = (): void => {
        invalidated = true;
    };
    for (const purpose of new Set(
            input.bindings.map(({ binding }) => binding.purpose),
        )) {
        const purposeBindings = input.bindings.filter(
            ({ binding }) => binding.purpose === purpose,
        );
        const hasProcessMaterialization = purposeBindings.some(
            ({ binding }) => binding.injection.kind !== 'httpHeaders',
        );
        const hasRequestHeaders = purposeBindings.some(
            ({ binding }) => binding.injection.kind === 'httpHeaders',
        );
        input.cleanup.registerSubscription(
            connectedAccounts.watch(purpose, event => {
                if (!event.authorityChanged) return;
                if (hasRequestHeaders) {
                    headerLeaseRevision += 1;
                    headerLeaseStale = true;
                }
                if (hasProcessMaterialization) invalidate();
            }),
        );
    }
    for (const validated of input.bindings) {
        assertScopeCurrent(input.scope);
        if (invalidated) {
            throw managedServiceUnavailable('credentials_changed', 'Managed-service credentials changed during establishment', { serviceId: input.spec.id, pluginId: input.scope.pluginId });
        }
        const { binding, requestedNames } = validated;
        const materialized = await connectedAccounts.materialize(
            binding.purpose,
            binding.request,
            input.signal ? { signal: input.signal } : undefined,
        );
        assertScopeCurrent(input.scope);
        if (invalidated) {
            throw managedServiceUnavailable('credentials_changed', 'Managed-service credentials changed during establishment', { serviceId: input.spec.id, pluginId: input.scope.pluginId });
        }
        if (materialized.kind !== binding.request.kind) {
            return specInvalid(
                'Connected Accounts returned the wrong managed-service materialization kind',
            );
        }
        if (binding.injection.kind === 'environment') {
            const value = materialized as Extract<
                PluginConnectedAccountMaterialization,
                Readonly<{ kind: 'environment' }>
            >;
            assertExactRecordKeys(
                value.env,
                requestedNames,
                'environment',
            );
            for (const [source, destination] of Object.entries(
                binding.injection
                    .targetEnvironmentKeysByMaterializedKey,
            )) {
                const secret = value.env[source];
                if (typeof secret !== 'string') {
                    return specInvalid(
                        'Connected Accounts returned a partial environment materialization',
                    );
                }
                environment[destination] = secret;
            }
            continue;
        }
        if (binding.injection.kind === 'httpHeaders') {
            const value = materialized as Extract<
                PluginConnectedAccountMaterialization,
                Readonly<{ kind: 'httpHeaders' }>
            >;
            assertExactRecordKeys(
                value.headers,
                requestedNames,
                'header',
            );
            for (const [name, secret] of Object.entries(
                value.headers,
            )) {
                if (
                    binding.injection.target === 'healthRequests'
                    || binding.injection.target
                        === 'healthAndProviderRequests'
                ) {
                    healthHeaders[name] = secret;
                }
                if (
                    binding.injection.target === 'providerRequests'
                    || binding.injection.target
                        === 'healthAndProviderRequests'
                ) {
                    providerHeaders[name] = secret;
                }
            }
            continue;
        }
        const value = materialized as Extract<
            PluginConnectedAccountMaterialization,
            Readonly<{ kind: 'files' }>
        >;
        assertExactRecordKeys(
            value.files,
            requestedNames,
            'file',
        );
        const fileOwner = input.context.credentialFiles;
        if (!fileOwner) {
            throw managedServiceUnavailable('credential_file_materialization_unavailable', 'Private managed-service credential-file materialization is unavailable', { serviceId: input.spec.id, pluginId: input.scope.pluginId });
        }
        const lease = await fileOwner.materialize({
            scope: Object.freeze({
                occurrenceId: input.scope.occurrenceId,
                pluginId: input.scope.pluginId,
                contributionQualifiedId:
                    input.scope.contributionQualifiedId,
                ...(input.scope.sessionId
                    ? { sessionId: input.scope.sessionId }
                    : {}),
                ...(input.scope.operationId
                    ? { operationId: input.scope.operationId }
                    : {}),
            }),
            files: value.files,
            retainCleanup: input.cleanup.registerFileLease,
        });
        assertExactRecordKeys(
            lease.pathsByFileId,
            requestedNames,
            'file',
        );
        for (const [fileId, destination] of Object.entries(
            binding.injection.pathsByFileId,
        )) {
            const path = lease.pathsByFileId[fileId];
            if (typeof path !== 'string' || path.trim().length === 0) {
                return specInvalid(
                    'Private credential-file owner returned an invalid path',
                );
            }
            environment[destination.environmentKey] = path;
        }
    }
    assertScopeCurrent(input.scope);
    if (invalidated) {
        throw managedServiceUnavailable('credentials_changed', 'Managed-service credentials changed during establishment', { serviceId: input.spec.id, pluginId: input.scope.pluginId });
    }
    currentHealthHeaders = Object.freeze({ ...healthHeaders });
    currentProviderHeaders = Object.freeze({ ...providerHeaders });
    const refreshRequestHeaders = async (): Promise<void> => {
        if (!headerLeaseStale) return;
        headerRefresh ??= (async () => {
            const refreshingRevision = headerLeaseRevision;
            const nextHealthHeaders = Object.create(null) as Record<
                string,
                string
            >;
            const nextProviderHeaders = Object.create(null) as Record<
                string,
                string
            >;
            for (const validated of input.bindings) {
                const { binding, requestedNames } = validated;
                if (binding.injection.kind !== 'httpHeaders') continue;
                assertScopeCurrent(input.scope);
                const materialized = await connectedAccounts.materialize(
                    binding.purpose,
                    binding.request,
                    input.signal ? { signal: input.signal } : undefined,
                );
                if (materialized.kind !== 'httpHeaders') {
                    return specInvalid(
                        'Connected Accounts returned the wrong managed-service materialization kind',
                    );
                }
                assertExactRecordKeys(
                    materialized.headers,
                    requestedNames,
                    'header',
                );
                for (const [name, secret] of Object.entries(
                    materialized.headers,
                )) {
                    if (
                        binding.injection.target === 'healthRequests'
                        || binding.injection.target
                            === 'healthAndProviderRequests'
                    ) nextHealthHeaders[name] = secret;
                    if (
                        binding.injection.target === 'providerRequests'
                        || binding.injection.target
                            === 'healthAndProviderRequests'
                    ) nextProviderHeaders[name] = secret;
                }
            }
            assertScopeCurrent(input.scope);
            currentHealthHeaders = Object.freeze(nextHealthHeaders);
            currentProviderHeaders = Object.freeze(nextProviderHeaders);
            headerLeaseStale =
                headerLeaseRevision !== refreshingRevision;
        })();
        try {
            await headerRefresh;
        } finally {
            headerRefresh = null;
        }
    };
    return Object.freeze({
        environment: Object.freeze(environment),
        healthHeaders: currentHealthHeaders,
        async requestHeaders(target) {
            await refreshRequestHeaders();
            return target === 'health'
                ? currentHealthHeaders
                : currentProviderHeaders;
        },
        hasHealthRequestHeaders: input.bindings.some(({ binding }) => (
            binding.injection.kind === 'httpHeaders'
            && binding.injection.target !== 'providerRequests'
        )),
        isInvalidated: () => invalidated,
        dispose: input.cleanup.dispose,
    });
}

function translateSnapshot(
    value: ManagedServiceProcessSnapshot,
): ManagedServiceSnapshot {
    return Object.freeze({
        id: value.id,
        state: value.state,
        mode: value.mode === 'managedSpawn' ? 'spawn' : value.mode === 'native' ? 'native' : 'attach',
        ...(value.readiness ? { readiness: value.readiness } : {}),
        ...(value.nativePhase ? { nativePhase: value.nativePhase } : {}),
        ...(value.nativeDisplayName !== undefined ? { nativeDisplayName: value.nativeDisplayName } : {}),
        ...(value.nativeComposeServices !== undefined ? { nativeComposeServices: value.nativeComposeServices } : {}),
        baseUrl: value.baseUrl,
        startedAtMs: value.startedAtMs,
        lastHealthyAtMs: value.lastHealthyAtMs,
        diagnostics: value.diagnostics,
        diagnosticsTruncated: value.diagnosticsTruncated,
    });
}

function wrapHandle(
    handle: ManagedServiceProcessHandle,
    cleanupCredentials: () => Promise<void>,
    stopResult: Readonly<{ status: 'stopped' | 'detached' }>,
    healthyWaitDefaultTimeoutMs: number | undefined,
    request: (
        request: ManagedServiceRequest,
        lifetimeSignal: AbortSignal,
        stopSignal: AbortSignal,
    ) => Promise<ManagedServiceResponse>,
    signal?: AbortSignal,
    onTerminalDetected?: (snapshot: ManagedServiceProcessSnapshot, unexpected: boolean) => void,
    onTerminalComplete?: () => void,
    stopOnAuthorityAbort = true,
    retainNativeObservation = false,
): ManagedServiceHandle & Readonly<{ isServing(): boolean }> {
    let underlyingCleanupPromise: Promise<void> | null = null;
    let cleanupPromise: Promise<void> | null = null;
    let underlyingCleanupComplete = false;
    let credentialCleanupComplete = false;
    let terminal = false;
    let terminalCompletionPublished = false;
    const requestLifetime = new AbortController();
    const explicitStop = new AbortController();
    const markTerminal = (): void => {
        if (terminal) return;
        terminal = true;
        requestLifetime.abort('Managed-service handle is terminal');
    };
    const cleanup = async (): Promise<void> => {
        if (credentialCleanupComplete) return;
        if (cleanupPromise) return await cleanupPromise;
        const attempt = cleanupCredentials();
        cleanupPromise = attempt;
        try {
            await attempt;
            credentialCleanupComplete = true;
        } finally {
            if (cleanupPromise === attempt) cleanupPromise = null;
        }
    };
    let terminalObservation: Readonly<{ dispose(): void }> | undefined;
    let abort = (): void => undefined;
    const detachTerminalObservation = (): void => {
        if (!terminalObservation) return;
        terminalObservation.dispose();
        terminalObservation = undefined;
    };
    const runUnderlyingCleanup = async (
        operation: () => Promise<unknown>,
    ): Promise<void> => {
        if (underlyingCleanupComplete) return;
        if (underlyingCleanupPromise) {
            return await underlyingCleanupPromise;
        }
        const attempt = Promise.resolve()
            .then(operation)
            .then((result) => {
                if (
                    result !== null
                    && typeof result === 'object'
                    && 'status' in result
                    && result.status !== 'stopped'
                    && result.status !== 'detached'
                ) {
                    if (result.status === 'unsupported') {
                        throw managedServiceUnavailable('stop_unsupported', 'Managed server termination could not be verified',
                            { retryable: true, phase: 'managed_service.cleanup' });
                    }
                    throw new PluginError({
                        code: 'plugin_managed_server_termination_incomplete',
                        message: 'Managed server termination could not be verified',
                        retryable: true,
                    });
                }
            });
        underlyingCleanupPromise = attempt;
        try {
            await attempt;
            underlyingCleanupComplete = true;
        } finally {
            if (underlyingCleanupPromise === attempt) {
                underlyingCleanupPromise = null;
            }
        }
    };
    const runWithFinalization = async (
        operation: () => Promise<unknown>,
    ): Promise<void> => {
        requestLifetime.abort('Managed-service cleanup is in progress');
        let operationError: unknown;
        try {
            await runUnderlyingCleanup(operation);
        } catch (error) {
            operationError = error;
        }
        let cleanupError: unknown;
        try {
            await cleanup();
        } catch (error) {
            cleanupError = error;
        }
        let observationError: unknown;
        if (operationError === undefined) {
            try {
                detachTerminalObservation();
            } catch (error) {
                observationError = error;
            }
        }
        const failures = [
            observationError,
            operationError,
            cleanupError,
        ].filter((error) => error !== undefined);
        if (failures.length > 1) {
            throw managedServiceCleanupAggregate(
                failures,
                'Managed-service process and credential cleanup failed',
            );
        }
        if (observationError !== undefined) {
            return translateError(observationError, 'managed_service.cleanup');
        }
        if (operationError !== undefined) {
            return translateError(operationError, 'managed_service.stop');
        }
        if (cleanupError !== undefined) {
            return translateError(cleanupError, 'managed_service.cleanup');
        }
        signal?.removeEventListener('abort', abort);
        markTerminal();
        if (!terminalCompletionPublished) {
            terminalCompletionPublished = true;
            onTerminalComplete?.();
        }
    };
    abort = (): void => {
        requestLifetime.abort('Managed-service serving authority retired');
        if (!stopOnAuthorityAbort) return;
        void runWithFinalization(
            async () => await stopInvalidatedManagedService(handle),
        ).catch(() => undefined);
    };
    try {
        terminalObservation = handle.observe?.((snapshot) => {
            if (snapshot.state === 'stopped' && retainNativeObservation) {
                // Retaining the stopped row does not retain process-scoped environment readers.
                void cleanup().catch(() => undefined);
            }
            const processTerminal = snapshot.diagnostics.some(({ code }) => (
                code === 'plugin_managed_server_process_exited'
                || code === 'plugin_managed_server_process_failed'
            ));
            if (
                snapshot.state === 'stopped' && !retainNativeObservation
                || processTerminal
            ) {
                onTerminalDetected?.(snapshot, underlyingCleanupPromise === null);
                void runWithFinalization(
                    async () => await handle.dispose(),
                ).catch(() => undefined);
            }
        });
        if (terminal) detachTerminalObservation();
    } catch {
        // Observation is advisory; explicit lifecycle cleanup remains authoritative.
    }
    if (signal) {
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
    }
    return Object.freeze({
        snapshot: () => translateSnapshot(handle.snapshot()),
        isServing: () => !requestLifetime.signal.aborted && !terminal,
        observe(listener) {
            const observation = handle.observe?.((snapshot) => {
                listener(translateSnapshot(snapshot));
            });
            return observation ?? Object.freeze({ dispose() {} });
        },
        async waitUntilHealthy(options) {
            const timeoutMs = normalizeManagedServiceHealthyWaitTimeout(
                options?.timeoutMs,
                healthyWaitDefaultTimeoutMs,
            );
            try {
                return translateSnapshot(
                    await handle.waitUntilHealthy({
                        timeoutMs,
                        ...(options?.signal
                            ? { signal: options.signal }
                            : {}),
                    }),
                );
            } catch (error) {
                return translateError(error, 'managed_service.health');
            }
        },
        async request(input) {
            if (terminal || requestLifetime.signal.aborted) {
                throw managedServiceUnavailable('service_handle_unavailable', 'Managed-service handle is unavailable');
            }
            try {
                return await request(input, requestLifetime.signal, explicitStop.signal);
            } catch (error) {
                return translateError(error, 'managed_service.request');
            }
        },
        async stop(options) {
            explicitStop.abort('Managed-service stop requested');
            if (retainNativeObservation) {
                const result = await handle.stop(options);
                if (result.status === 'stopped') await cleanup();
                return result;
            }
            await runWithFinalization(
                async () => await handle.stop(options),
            );
            return stopResult;
        },
        async dispose() {
            explicitStop.abort('Managed-service disposal requested');
            await runWithFinalization(
                async () => await handle.dispose(),
            );
        },
    } satisfies ManagedServiceHandle & Readonly<{ isServing(): boolean }>);
}

export type ManagedServiceHandleWrapper = typeof wrapHandle;

type ManagedProviderEndpointAccessFacts = Readonly<{
    scope: ManagedServicesScope;
    binding: ManagedProviderRuntimeInvocationBinding;
    reportRequestOutage?: ManagedServiceProcessHandle['reportRequestOutage'];
    clientAccess: ValidatedManagedServiceClientAccess;
    credential: ManagedServiceProcessCredential | undefined;
    requestHeaders(
        target: 'health' | 'provider',
    ): Promise<Readonly<Record<string, string>>>;
}>;

/**
 * A healthy service's address, admitted under the rule its own mode implies: a
 * spawned service listens on a loopback port this host allocated, an attached
 * one listens wherever the user runs it.
 */
function readHealthyServiceEndpoint(
    service: ManagedServiceHandle,
): Readonly<{ baseUrl: URL; startedAtMs: number | null }> | null {
    try {
        const snapshot = service.snapshot();
        if (
            snapshot.state !== 'healthy'
            || snapshot.baseUrl === null
        ) return null;
        const read = readManagedServiceEndpointUrl(snapshot.baseUrl, {
            hostPolicy: managedServiceEndpointHostPolicyForMode(snapshot.mode),
        });
        if (!read.ok) return null;
        return Object.freeze({
            baseUrl: new URL(read.endpoint.baseUrl),
            startedAtMs: snapshot.startedAtMs,
        });
    } catch {
        return null;
    }
}

type ManagedServiceRequestInput = Readonly<{
    pathAndQuery: string;
    method: string;
    headers: Headers;
    body: Uint8Array | undefined;
    interactive: true | undefined;
    timeoutMs: number | undefined;
    signal: AbortSignal | undefined;
}>;

type ManagedServiceProcessEndpoint = Readonly<{
    baseUrl: URL;
    instanceId: string;
    startedAtMs: number | null;
}>;

function readHealthyServiceProcessEndpoint(
    service: ManagedServiceProcessHandle,
): ManagedServiceProcessEndpoint | null {
    try {
        const snapshot = service.snapshot();
        if (snapshot.state !== 'healthy' || snapshot.baseUrl === null) {
            return null;
        }
        const read = readManagedServiceEndpointUrl(snapshot.baseUrl, {
            hostPolicy: managedServiceEndpointHostPolicyForMode(snapshot.mode),
        });
        if (!read.ok) return null;
        return Object.freeze({
            baseUrl: new URL(read.endpoint.baseUrl),
            instanceId: snapshot.instanceId,
            startedAtMs: snapshot.startedAtMs,
        });
    } catch {
        return null;
    }
}

function requestUnavailable(message: string, cause?: unknown): never {
    return requestFailure(undefined, message, cause);
}

/**
 * Cancellation provenance for one managed request.
 *
 * Establishment and streaming compose several abort authorities into one signal — the caller's own
 * `signal`, the exact handle's lifetime, and the invocation scope — so by the time a request fails
 * the composed signal no longer says who ended it. Reporting all of them as unavailability tells a
 * plugin that its service, credentials or occurrenceId are gone when in fact it cancelled itself, and
 * that is the difference between retrying, re-establishing, and reporting an outage to the user.
 * The caller's signal is therefore consulted directly: it aborted, so this is `plugin_operation_aborted`;
 * anything else (handle/scope/currentness/process retirement, timeout, transport failure) stays
 * `plugin_managed_service_unavailable`.
 */
function requestFailure(
    callerSignal: AbortSignal | null | undefined,
    message: string,
    cause?: unknown,
): never {
    if (!callerSignal?.aborted && cause === undefined) {
        throw managedServiceUnavailable('request_unavailable', message, { phase: 'managed_service.request' });
    }
    throw new PluginError({
        code: callerSignal?.aborted ? 'plugin_operation_aborted' : 'plugin_managed_service_unavailable',
        message,
        ...(cause === undefined ? {} : { failureCause: projectActionFailureCauseV1(cause, 'managed_service.request') }),
    }, cause === undefined ? undefined : { cause });
}

function normalizeManagedServiceRequest(
    request: ManagedServiceRequest,
): ManagedServiceRequestInput {
    if (!request || typeof request !== 'object') {
        return requestUnavailable('Managed-service request is invalid');
    }
    const rawPath = request.pathAndQuery;
    if (typeof rawPath !== 'string') {
        return requestUnavailable('Managed-service request target is invalid');
    }
    const rawPathname = rawPath.split(/[?#]/u, 1)[0] ?? rawPath;
    if (rawPathname.split('/').some((part) => part === '.' || part === '..')) {
        return requestUnavailable(
            'Managed-service request target must not contain traversal segments',
        );
    }
    let pathAndQuery: string;
    try {
        pathAndQuery = normalizeProviderOriginRelativePathSyntax(
            rawPath,
            { allowQuery: true },
        );
    } catch {
        return requestUnavailable('Managed-service request target is invalid');
    }
    const method = request.method ?? 'GET';
    if (
        typeof method !== 'string'
        || !MANAGED_SERVICE_REQUEST_METHODS.has(method)
    ) {
        return requestUnavailable('Managed-service request method is invalid');
    }
    const rawHeaders = request.headers ?? {};
    if (
        typeof rawHeaders !== 'object'
        || rawHeaders === null
        || Array.isArray(rawHeaders)
    ) {
        return requestUnavailable('Managed-service request headers are invalid');
    }
    const headerEntries = Object.entries(rawHeaders);
    const headers = new Headers();
    const seenHeaders = new Set<string>();
    for (const [rawName, value] of headerEntries) {
        const name = rawName.toLowerCase();
        let publicHeaderNameIsValid = true;
        try {
            normalizeProviderPublicHeaders({ [rawName]: '' });
        } catch {
            publicHeaderNameIsValid = false;
        }
        if (
            rawName.length < 1
            || rawName !== rawName.trim()
            || !HTTP_HEADER_NAME_PATTERN.test(rawName)
            || seenHeaders.has(name)
            || !publicHeaderNameIsValid
            || typeof value !== 'string'
            || CONTROL_CHARACTER_PATTERN.test(value)
        ) {
            return requestUnavailable(
                'Managed-service request headers are invalid',
            );
        }
        seenHeaders.add(name);
        headers.set(name, value);
    }
    const body = request.body;
    if (body !== undefined && !(body instanceof Uint8Array)) {
        return requestUnavailable('Managed-service request body is invalid');
    }
    assertManagedServiceRequestBodySize(body);
    if (body !== undefined && (method === 'GET' || method === 'HEAD')) {
        return requestUnavailable(
            'Managed-service GET and HEAD requests cannot include a body',
        );
    }
    const timeoutMs = request.timeoutMs;
    if (
        timeoutMs !== undefined && (
            !Number.isSafeInteger(timeoutMs)
            || timeoutMs < 1
            // Node coerces larger delays to 1 ms.
            || timeoutMs > 2_147_483_647
        )
    ) {
        return requestUnavailable('Managed-service request timeout is invalid');
    }
    if (
        request.signal !== undefined
        && !(request.signal instanceof AbortSignal)
    ) {
        return requestUnavailable('Managed-service request signal is invalid');
    }
    if (request.interactive !== undefined && request.interactive !== true) {
        return requestUnavailable('Managed-service request lifetime is invalid');
    }
    return Object.freeze({
        pathAndQuery,
        method,
        headers,
        ...(body ? { body: body.slice() } : { body: undefined }),
        timeoutMs,
        interactive: request.interactive,
        signal: request.signal,
    });
}

function resolveManagedServiceRequestTarget(
    baseUrl: URL,
    pathAndQuery: string,
): URL {
    try {
        const base = new URL(`${baseUrl.toString().replace(/\/+$/u, '')}/`);
        const target = new URL(pathAndQuery.slice(1), base);
        const basePath = base.pathname.replace(/\/+$/u, '');
        if (
            target.origin !== base.origin
            || target.username !== ''
            || target.password !== ''
            || target.hash !== ''
            || (
                basePath.length > 0
                && target.pathname !== basePath
                && !target.pathname.startsWith(`${basePath}/`)
            )
        ) {
            return requestUnavailable(
                'Managed-service request target escaped its exact handle',
            );
        }
        return target;
    } catch (error) {
        if (isPluginError(error)) throw error;
        return requestUnavailable('Managed-service request target is invalid', error);
    }
}

function mergeManagedServiceRequestHeaders(
    headers: Headers,
    injected: Readonly<Record<string, string>>,
): Headers {
    const merged = new Headers(headers);
    for (const [name, value] of Object.entries(injected)) {
        if (
            name.length < 1
            || !HTTP_HEADER_NAME_PATTERN.test(name)
            || CONTROL_CHARACTER_PATTERN.test(value)
            || merged.has(name)
        ) {
            return requestUnavailable(
                'Managed-service request credentials are invalid',
            );
        }
        merged.set(name, value);
    }
    return merged;
}

type ManagedServiceFetchResponse = Pick<Response, 'type' | 'status' | 'statusText'> & {
    body: FetchResponseByteStream | null;
    headers: Pick<Headers, 'get' | 'forEach'>;
};

type ManagedServiceFetch = (...args: Parameters<typeof globalThis.fetch>) => Promise<ManagedServiceFetchResponse>;

function readManagedServiceResponseHeaders(
    response: ManagedServiceFetchResponse,
): Readonly<Record<string, string>> {
    const headers: Record<string, string> = Object.create(null);
    Object.entries(readDecodedFetchResponseHeaders(response)).forEach(([rawName, value]) => {
        const name = rawName.toLowerCase();
        if (
            name === 'authorization'
            || name === 'proxy-authorization'
            || name === 'set-cookie'
            || name === 'set-cookie2'
        ) return;
        if (
            name.length < 1
            || !HTTP_HEADER_NAME_PATTERN.test(name)
            || CONTROL_CHARACTER_PATTERN.test(value)
        ) {
            return requestUnavailable(
                'Managed-service response headers are invalid',
            );
        }
        headers[name] = value;
    });
    return Object.freeze(headers);
}

function trackManagedServiceResponseBody(input: Readonly<{
    body: FetchResponseByteStream | null;
    signal: AbortSignal;
    callerSignal?: AbortSignal | null;
    observeRequestFailure?(cause: unknown, cancelled: boolean): void;
    cleanup(): void;
}>): ReadableStream<Uint8Array> | null {
    if (!input.body) {
        input.cleanup();
        return null;
    }
    const reader = input.body.getReader();
    let settled = false;
    let reading = false;
    let outputController: ReadableStreamDefaultController<Uint8Array> | null =
        null;
    const settle = (): void => {
        if (settled) return;
        settled = true;
        input.signal.removeEventListener('abort', abort);
        try {
            reader.releaseLock();
        } catch {
            // An in-flight read releases the lock after it settles.
        }
        input.cleanup();
    };
    const cancelInput = (): void => {
        void reader.cancel('Managed-service response body is unavailable')
            .catch(() => undefined);
    };
    const abort = (): void => {
        if (settled) return;
        if (reading && input.callerSignal?.aborted) input.observeRequestFailure?.(undefined, true);
        cancelInput();
        try {
            outputController?.error(input.callerSignal?.aborted
                ? new PluginError({
                    code: 'plugin_operation_aborted',
                    message:
                        'Managed-service request was cancelled by its caller',
                })
                : managedServiceUnavailable('response_body_unavailable', 'Managed-service response body is unavailable',
                    { phase: 'managed_service.request' }));
        } catch {
            // A concurrently settled stream needs no second notification.
        }
        settle();
    };
    input.signal.addEventListener('abort', abort, { once: true });
    return new ReadableStream<Uint8Array>({
        start(controller) {
            outputController = controller;
            if (input.signal.aborted) abort();
        },
        async pull(controller) {
            if (
                settled
                || input.signal.aborted
            ) {
                abort();
                return;
            }
            try {
                reading = true;
                const next = await reader.read();
                reading = false;
                if (input.signal.aborted) {
                    abort();
                    return;
                }
                if (next.done) {
                    controller.close();
                    settle();
                    return;
                }
                if (!(next.value instanceof Uint8Array)) {
                    cancelInput();
                    controller.error(managedServiceUnavailable('response_body_invalid', 'Managed-service response body is invalid',
                        { phase: 'managed_service.request' }));
                    settle();
                    return;
                }
                controller.enqueue(next.value);
            } catch (error) {
                if (!settled) input.observeRequestFailure?.(error, input.callerSignal?.aborted === true);
                controller.error(error);
                settle();
            }
        },
        async cancel(reason) {
            if (settled) return;
            try {
                await reader.cancel(reason);
            } finally {
                settle();
            }
        },
    });
}

async function executeManagedServiceFetch(input: Readonly<{
    fetch: ManagedServiceFetch;
    target: URL;
    init: RequestInit;
    /** Host-injected headers carry credentials even when their names are custom. */
    privateCredentialHeaderNames?: ReadonlySet<string>;
    signals: readonly (AbortSignal | null | undefined)[];
    /** The request's own `signal`, kept apart from the composed lifetime so cancellation stays attributable. */
    callerSignal?: AbortSignal | null;
    observeRequestFailure?(cause: unknown, cancelled: boolean): void;
    interactive?: true;
    stopSignal?: AbortSignal;
    timeoutMs: number | undefined;
    isCurrent(): boolean;
    isDispatchCurrent?(signal: AbortSignal): Promise<boolean>;
}>): Promise<ManagedServiceResponse> {
    if (!input.isCurrent()) {
        return requestUnavailable('Managed-service request is unavailable');
    }
    // Admission is the natural boundary for finite requests. Open-ended reads
    // retain the existing scope/handle retirement signals as well as cancellation.
    const lifetime = composeAbortSignals(input.interactive === true
        ? input.signals
        : [input.callerSignal, input.stopSignal]);
    const timeout = new AbortController();
    const timeoutHandle = input.timeoutMs === undefined ? undefined : setTimeout(
        () => timeout.abort('Managed-service request timed out'),
        input.timeoutMs,
    );
    const establishment = composeAbortSignals([
        lifetime.signal,
        timeout.signal,
    ]);
    let establishmentCleaned = false;
    const cleanupEstablishment = (): void => {
        if (establishmentCleaned) return;
        establishmentCleaned = true;
        clearTimeout(timeoutHandle);
        establishment.cleanup();
    };
    let lifetimeCleaned = false;
    const cleanupLifetime = (): void => {
        if (lifetimeCleaned) return;
        lifetimeCleaned = true;
        lifetime.cleanup();
    };
    if (establishment.signal.aborted) {
        cleanupEstablishment();
        cleanupLifetime();
        return requestFailure(
            input.callerSignal,
            'Managed-service request is unavailable',
        );
    }
    if (
        input.isDispatchCurrent
        && !await input.isDispatchCurrent(establishment.signal)
    ) {
        cleanupEstablishment();
        cleanupLifetime();
        return requestFailure(
            input.callerSignal,
            'Managed-service request is unavailable',
        );
    }
    if (establishment.signal.aborted) {
        cleanupEstablishment();
        cleanupLifetime();
        return requestFailure(
            input.callerSignal,
            'Managed-service request is unavailable',
        );
    }
    let response: ManagedServiceFetchResponse;
    try {
        response = await fetchWithCredentialRedirectRefusal(input.target, {
            ...input.init,
            credentials: 'omit',
            redirect: 'manual',
            signal: establishment.signal,
        }, input.fetch, input.privateCredentialHeaderNames);
    } catch (cause) {
        cleanupEstablishment();
        cleanupLifetime();
        if (cause instanceof CredentialRequestRedirectError) throw toPluginHttpRedirectFailure(cause);
        input.observeRequestFailure?.(cause, input.callerSignal?.aborted === true);
        return requestFailure(
            input.callerSignal,
            'Managed-service request failed',
            cause,
        );
    }
    let status: number;
    let statusText: string;
    let headers: Readonly<Record<string, string>>;
    try {
        status = response.status;
        statusText = response.statusText.slice(0, 1_024);
        if (
            status < 100
            || status > 599
            || (status >= 300 && status < 400)
        ) {
            cleanupEstablishment();
            await response.body?.cancel().catch(() => undefined);
            cleanupLifetime();
            return requestUnavailable(
                'Managed-service response is unavailable',
            );
        }
        headers = readManagedServiceResponseHeaders(response);
    } catch (error) {
        cleanupEstablishment();
        await response.body?.cancel().catch(() => undefined);
        cleanupLifetime();
        if (error instanceof CredentialRequestRedirectError) throw toPluginHttpRedirectFailure(error);
        if (isPluginError(error)) throw error;
        return requestUnavailable('Managed-service response is unavailable', error);
    }
    const establishmentAborted = establishment.signal.aborted;
    cleanupEstablishment();
    if (
        establishmentAborted
        || lifetime.signal.aborted
    ) {
        await response.body?.cancel().catch(() => undefined);
        cleanupLifetime();
        return requestFailure(
            input.callerSignal,
            'Managed-service response is unavailable',
        );
    }
    const body = trackManagedServiceResponseBody({
        body: response.body,
        signal: lifetime.signal,
        ...(input.callerSignal ? { callerSignal: input.callerSignal } : {}),
        ...(input.observeRequestFailure ? { observeRequestFailure: input.observeRequestFailure } : {}),
        cleanup: cleanupLifetime,
    });
    return Object.freeze({
        ok: status >= 200 && status <= 299,
        status,
        statusText,
        headers,
        body,
    });
}

function resolveManagedProviderEndpointUrls(
    baseUrl: URL,
    endpoints: readonly ManagedProviderEndpointPath[],
): ReadonlyMap<string, URL> | null {
    if (
        endpoints.length < 1
        || endpoints.length
            > PROVIDER_WIRE_PROTOCOL_LIMITS_V1.maxProtocolsPerDeclaration
    ) return null;
    const resolved = new Map<string, URL>();
    for (const endpoint of endpoints) {
        if (
            endpoint.endpointTemplateId.trim().length === 0
            || endpoint.servicePath.length < 1
            || endpoint.servicePath.length > 2_048
            || endpoint.servicePath !== endpoint.servicePath.trim()
            || !endpoint.servicePath.startsWith('/')
            || endpoint.servicePath.includes('?')
            || endpoint.servicePath.includes('#')
            || resolved.has(endpoint.endpointTemplateId)
        ) return null;
        try {
            const url = new URL(endpoint.servicePath, baseUrl);
            if (
                url.origin !== baseUrl.origin
                || url.pathname !== endpoint.servicePath
                || url.search !== ''
                || url.hash !== ''
            ) return null;
            resolved.set(endpoint.endpointTemplateId, url);
        } catch {
            return null;
        }
    }
    return resolved;
}

function composeAbortSignals(
    signals: readonly (AbortSignal | null | undefined)[],
): Readonly<{ signal: AbortSignal; cleanup(): void }> {
    const controller = new AbortController();
    const listeners: Array<Readonly<{
        signal: AbortSignal;
        listener(): void;
    }>> = [];
    for (const signal of signals) {
        if (!signal) continue;
        const listener = (): void => controller.abort(signal.reason);
        if (signal.aborted) {
            listener();
            break;
        }
        signal.addEventListener('abort', listener, { once: true });
        listeners.push(Object.freeze({ signal, listener }));
    }
    return Object.freeze({
        signal: controller.signal,
        cleanup() {
            for (const entry of listeners) {
                entry.signal.removeEventListener('abort', entry.listener);
            }
        },
    });
}

type ManagedServiceLifecycle = Readonly<{
    kind: 'session' | 'operation' | 'occurrenceId' | 'project' | 'machine';
    identity: string;
    retainedAcrossOrdinaryGenerationRetirement: boolean;
}>;

export type ManagedServiceSemanticEntry = {
    readonly kind: 'service';
    readonly effectiveOwnerKey: string;
    readonly lifecycle: ManagedServiceLifecycle;
    readonly specIdentity: string;
    readonly establishmentAbort: AbortController;
    /** Consumer authority belongs to this existing physical custody entry. */
    sharedConsumers?: {
        path: string;
        pending: number;
        unsettled: Set<string>;
        healthPaths: readonly string[];
        claims: Map<string, Readonly<{
            token: string;
            capabilityPath: string;
            modelCatalogs?: NonNullable<ManagedServicesInvocationBindingContext['managedProvider']>['modelCatalogs'];
            purposes: readonly NonNullable<NonNullable<ManagedServicesInvocationBindingContext['requestAuth']>['qualifiedRequestAuthUses']>[number]['purpose'][];
            authFacts?: readonly Readonly<{ purpose: QualifiedConnectedAccountPurposeV1; facts: RequestAuthFactsV1 }>[];
        }>>;
        mutation: Promise<void>;
    };
    establishment: Promise<ManagedServiceHandle>;
    establishmentSettled: boolean;
    waiterCount: number;
    terminal: boolean;
    processHandle: ManagedServiceProcessHandle | null;
    // Observation only: successful wrapping transfers all process cleanup custody to the public handle.
    readProcessSnapshot: (() => ManagedServiceProcessSnapshot) | null;
    activityObservation?: Readonly<{ dispose(): void }>;
    readAcquiredCustody?: () => boolean;
    establishmentCleanup: (() => Promise<void>) | null;
    credentialCleanup: CredentialBindingCleanupOwner | null;
    retirement: Promise<void> | null;
    observationRelease?: () => Promise<void>;
    nativeInstances?: readonly ManagedServiceNativeInstanceV1[];
    nativeServiceId?: string;
    nativeHandle?: ManagedServiceHandle;
    nativeControl?: ManagedServiceNativeControl;
    readNativeLogRedactionLease?: ProjectBuiltinNativeLifecycle['readLogRedactionLease'];
} & (
    | Readonly<{
        authority: 'plugin';
        occurrenceId: string;
        pluginId: string;
        scope: ManagedServicesScope;
        project?: never;
    }>
    | Readonly<{
        authority: 'project';
        occurrenceId?: never;
        pluginId?: never;
        scope: ProjectManagedServicesScope;
        project: ProjectManagedServiceWitness & { handle: ProjectManagedServiceHandle | null;
            /** Its program runs, its Start isn't answered yet: listed and stoppable, not a binding. */
            starting?: ProjectManagedServiceHandle; identity?: MachineDeploymentServiceIdentityV1;
            restoreEnvironment?(prepare: NonNullable<WorkspaceProjectManagedServiceSupervisionInput['restoreEnvironment']>): Promise<void> };
    }>
    | Readonly<{
        authority: 'infrastructure';
        occurrenceId?: never;
        pluginId?: never;
        project?: never;
        scope: ProjectManagedServicesScope;
        infrastructure: InfrastructureServiceSource & { identity: InfrastructureManagedServiceHandle['identity']; handle: InfrastructureManagedServiceHandle | null };
    }>
    | Readonly<{
        authority: 'machine';
        occurrenceId?: never;
        pluginId?: never;
        project?: never;
        scope: ProjectManagedServicesScope;
        machine: { serverId: string; machineId: string; watch: MachineManagedServiceSupervisionInput['watch'];
            instance: ManagedServiceNativeInstanceV1; handle: MachineManagedServiceHandle | null };
    }>
);

function managedServiceLifecyclePurpose(entry: ManagedServiceSemanticEntry): NonNullable<LiveWorkItemV1['lifecyclePurpose']> {
    if (entry.authority === 'machine') return entry.machine.watch.lifecyclePurpose;
    if (entry.authority === 'infrastructure') return 'infrastructure';
    return entry.authority === 'project' && entry.project.kind === 'environment' ? 'deployment' : 'development';
}

export type ManagedProviderExplicitStartOperationOutcome = Readonly<{
    status: 'running';
    /** Host-private endpoint authority retained by the semantic operation. */
    projection: ManagedProviderEndpointAccessProjection;
}>;

export type ManagedProviderExplicitStartOperationResult =
    | Readonly<{
        status: 'established';
        value: ManagedProviderExplicitStartOperationOutcome;
    }>
    | Readonly<{ status: 'not_current' }>
    | Readonly<{ status: 'unavailable' }>;

export type ManagedProviderExplicitStartOperationInput = Readonly<{
    /** Borrow a current explicit Start claim; never establish, retire or revive it. */
    existingOnly?: true;
    /** Only admitted shared Provider claims belong to controller custody. */
    sharedProvider?: true;
    operationId: string;
    /** The operation whose pool members each hold a claim of their own.
     * A newer member's claim replaces the others once nothing uses them. */
    poolOperationId?: string;
    pluginId: string;
    contributionQualifiedId: string;
    occurrenceId: string;
    purposeBindingsEqualityKey: string;
    /** Bounds only this caller's joined projection, never the shared operation. */
    signal?: AbortSignal;
    isCurrent(): boolean;
    lifecycleKind?: 'publicExplicitStart' | 'providerBroker';
    retirementGroup?: Readonly<{ identity: string; onRetired(): Promise<void> }>;
    /** Re-enters the durable authority for the retained semantic claim. */
    revalidateRetainedCurrentness?(signal?: AbortSignal, invalidation?: ProviderBrokerRetainedCurrentnessInvalidation): Promise<boolean>;
    establish(input: Readonly<{
        signal: AbortSignal;
        release(): Promise<void>;
    }>): Promise<ManagedProviderExplicitStartOperationOutcome>;
}>;

type ManagedProviderExplicitStartOperationEntry = {
    readonly sharedProvider?: true;
    readonly kind: 'explicitStartOperation';
    readonly operationId: string;
    readonly poolOperationId?: string;
    /** Requests and streams joined to this claim or waiting for it to start. */
    joins: number;
    replaced: boolean;
    readonly pluginId: string;
    readonly contributionQualifiedId: string;
    readonly occurrenceId: string;
    readonly purposeBindingsEqualityKey: string;
    readonly isCurrent: () => boolean;
    readonly lifecycleKind: 'publicExplicitStart' | 'providerBroker';
    readonly retirementGroup: ManagedProviderExplicitStartOperationInput['retirementGroup'];
    cleanupComplete: boolean;
    revalidateRetainedCurrentness: NonNullable<ManagedProviderExplicitStartOperationInput['revalidateRetainedCurrentness']> | null;
    readonly abort: AbortController;
    establishment: Promise<ManagedProviderExplicitStartOperationOutcome>;
    terminal: boolean;
    retirement: Promise<void> | null;
};

export type ManagedServicesSemanticEntry =
    | ManagedServiceSemanticEntry
    | ManagedProviderExplicitStartOperationEntry;

function projectManagedProviderExplicitStartJoin(
    outcome: ManagedProviderExplicitStartOperationOutcome,
    input: Pick<ManagedProviderExplicitStartOperationInput, 'signal' | 'isCurrent'>,
    onSettled: () => void,
): ManagedProviderExplicitStartOperationOutcome {
    const lifetime = new AbortController();
    let active = true;
    const readsJoinCurrent = (): boolean => (
        active
        && !lifetime.signal.aborted
        && !input.signal?.aborted
        && readsCurrent(input.isCurrent)
        && readsCurrent(outcome.projection.isCurrent)
    );
    const unavailable = (): never => { throw managedServiceUnavailable('explicit_start_endpoint_unavailable', 'Managed Provider explicit-start endpoint access is unavailable'); };
    const projection = Object.freeze({
        access: Object.freeze({
            endpointUrl(endpointTemplateId: string): string | null {
                return readsJoinCurrent()
                    ? outcome.projection.access.endpointUrl(endpointTemplateId)
                    : null;
            },
            async request(
                request: ManagedServiceRequest,
            ): Promise<ManagedServiceResponse> {
                if (!readsJoinCurrent()) return unavailable();
                const signals = [
                    lifetime.signal,
                    input.signal,
                    request.signal,
                ].filter((candidate): candidate is AbortSignal => (
                    candidate !== undefined
                ));
                return await outcome.projection.access.request({
                    ...request,
                    signal: signals.length === 1
                        ? signals[0]!
                        : AbortSignal.any(signals),
                });
            },
        }),
        isCurrent: readsJoinCurrent,
        cleanup() {
            if (!active) return;
            active = false;
            lifetime.abort(
                'Managed Provider explicit-start endpoint join retired',
            );
            onSettled();
        },
    });
    return Object.freeze({ status: 'running', projection });
}

function isManagedServiceSemanticEntry(
    entry: ManagedServicesSemanticEntry,
): entry is ManagedServiceSemanticEntry {
    return entry.kind === 'service';
}

function isPluginManagedServiceSemanticEntry(
    entry: ManagedServicesSemanticEntry,
): entry is ManagedServiceSemanticEntry & { authority: 'plugin' } {
    return isManagedServiceSemanticEntry(entry) && entry.authority === 'plugin';
}

function isProjectManagedServiceSemanticEntry(
    entry: ManagedServicesSemanticEntry,
): entry is ManagedServiceSemanticEntry & { authority: 'project' } {
    return isManagedServiceSemanticEntry(entry) && entry.authority === 'project';
}

function isRetainedHostServiceEntry(
    entry: ManagedServicesSemanticEntry,
): entry is ManagedServiceSemanticEntry & { authority: 'project' | 'machine' | 'infrastructure' } {
    return isManagedServiceSemanticEntry(entry) && entry.authority !== 'plugin';
}

function managedProviderExplicitStartOperationEntryKey(input: Readonly<{
    operationId: string;
    pluginId: string;
    contributionQualifiedId: string;
}>): string {
    return [
        'managed-provider-explicit-start-operation',
        input.operationId,
        input.pluginId,
        input.contributionQualifiedId,
    ].join('\u0000');
}

function managedServiceSemanticEntryKey(input: Readonly<{
    lifecycleIdentity: string;
    pluginId: string;
    contributionQualifiedId: string;
    serviceId: string;
    occurrenceId: string;
}>): string {
    return [
        input.lifecycleIdentity,
        input.pluginId,
        input.contributionQualifiedId,
        input.serviceId,
        input.occurrenceId,
    ].join('\u0000');
}

function managedServiceLifecycle(
    scope: ManagedServicesScope,
    custodyOwner: ManagedServiceProcessSupervisorHost['custodyOwner'],
): ManagedServiceLifecycle {
    if (custodyOwner === 'sessionRunner' && scope.sessionId) {
        return Object.freeze({
            kind: 'session',
            identity: `session:${scope.sessionId}`,
            retainedAcrossOrdinaryGenerationRetirement: true,
        });
    }
    if (scope.operationId) {
        return Object.freeze({
            kind: 'operation',
            identity: `operation:${scope.operationId}`,
            retainedAcrossOrdinaryGenerationRetirement: false,
        });
    }
    if (scope.sessionId) {
        throw managedServiceUnavailable('session_runner_custody_required', 'Retained Session managed services require Session-runner custody', { pluginId: scope.pluginId });
    }
    const identity = [
        'occurrenceId',
        scope.pluginId,
        scope.occurrenceId,
        scope.contributionQualifiedId,
    ].join(':');
    return Object.freeze({
        kind: 'occurrenceId',
        identity,
        retainedAcrossOrdinaryGenerationRetirement: false,
    });
}

function waitForManagedServiceEstablishment(
    entry: ManagedServiceSemanticEntry,
    signal?: AbortSignal,
): Promise<ManagedServiceHandle> {
    entry.waiterCount += 1;
    const waiting = !signal
        ? entry.establishment
        : signal.aborted
            ? Promise.reject(new PluginError({
                code: 'plugin_operation_aborted',
                message: 'Managed-service supervision was aborted',
            }))
            : new Promise<ManagedServiceHandle>((resolve, reject) => {
        const aborted = (): void => reject(new PluginError({
            code: 'plugin_operation_aborted',
            message: 'Managed-service supervision was aborted',
        }));
        signal.addEventListener('abort', aborted, { once: true });
        void entry.establishment.then(resolve, reject).finally(() => {
            signal.removeEventListener('abort', aborted);
        });
    });
    return waiting.catch((error) => translateError(error)).finally(() => {
        entry.waiterCount -= 1;
        if (entry.waiterCount === 0 && !entry.establishmentSettled
            && !(entry.authority === 'project' && entry.project.kind === 'environment')) {
            entry.establishmentAbort.abort(
                'Managed-service establishment has no remaining waiters',
            );
        }
    });
}

type SessionManagedServiceIdentity = Readonly<{
    sessionId: string;
    pluginId: string;
    contributionQualifiedId: string;
    serviceId: string;
}> & (
    | Readonly<{ occurrenceId: string; instanceId?: never }>
    | Readonly<{ instanceId: string; occurrenceId?: never }>
);

function sharedProviderGatewayOperationId(gateway: SharedManagedProviderGatewayIdentity): string {
    return `sharedGateway:${JSON.stringify([gateway.homeId, gateway.accountId, gateway.connectionId, gateway.machineId])}`;
}

export type ManagedServicesOwnerInput = Readonly<{
    processSupervisorHost: ManagedServiceProcessSupervisorHost;
    /** Private Project process identities retained across daemon restarts. */
    projectServiceStateDirectory?: string;
    sharedGatewayAccessDirectory?: string;
    resolveManagedExecutable?(scope: ManagedServicesScope, executable: ManagedExecutableRef, isCurrent: () => boolean): Promise<ResolvedPluginExecutable>;
    /** Resolves only the currently admitted manifest-declared native service role. */
    resolveNativeLifecycle?(scope: ManagedServicesScope, instance: ManagedServiceNativeInstanceV1,
        admission: Readonly<{ exec: ExecService; launch: PluginExecSpawnRequest }>): Promise<ManagedServiceNativeLifecycleV1 | null>;
    fetch?: typeof globalThis.fetch;
    registerRawForRedaction?: (
        scope: ManagedServicesScope,
        value: string,
    ) => void;
    /**
     * Reads one secret the supervising plugin declared for its own scope from
     * the daemon-local encrypted secret store. Supplied by the owner
     * construction site because that site already holds the store paths and
     * the declared-access authority; the value never leaves this owner.
     */
    resolveDeclaredSecret?: ResolveDeclaredManagedServiceSecret;
    dependencies:
        | ManagedDependenciesService
        | ((scope: ManagedServicesScope) => ManagedDependenciesService);
    resolveScope(seed: Readonly<{
        occurrenceId: string;
        sourceCustody?: PluginSourceCustodyV1;
        pluginId: string;
        contributionQualifiedId: string;
        sessionId?: string;
        signal?: AbortSignal;
        isOccurrenceCurrent(): boolean;
    }>, context?: ManagedServicesInvocationBindingContext):
        ManagedServicesScope | null;
}>;

export function createManagedServicesOwner(input: ManagedServicesOwnerInput): ManagedServicesInvocationOwner & Readonly<{
    /** Private reboot/readback projection of these SAME native supervisor
     * records. No scan, native IO, copied inventory or service registration. */
    readMachineRebootServices(request: MachineServiceDisclosureRequest & Readonly<{ serverId: string; machineId: string }>): Promise<Readonly<{
        coverage: 'complete' | 'unknown';
        services: readonly Readonly<{ serviceId: string;
            phase: NonNullable<ManagedServiceProcessSnapshot['nativePhase']>;
            readiness: NonNullable<ManagedServiceProcessSnapshot['readiness']> }>[];
    }>>;
    /** Host-private read of incumbent supervisor records; no root registry is retained. */
    readProcessRoots(): readonly HappierProcessRootSource[];
    readNativeContainerSources(): readonly NativeContainerProcessSource[];
    /** Captures exact incumbent Stop custody and its supported original Start Action. */
    readResourceTargets(): readonly ManagedServiceResourceTarget[];
    /** Private daemon projection of the same retained supervisor custody. */
    activity: LiveWorkProducerV1;
    /** Host-private exact native facts; Account disclosure stays with the list Action. */
    machineServiceRows: ReturnType<typeof createMachineServiceRowProjection>;
    dispose(options?: Readonly<{ preserveProjectServices?: boolean; preserveSharedProviderServices?: boolean }>): Promise<void>;
    /** Updated only at the controller's synchronous publication boundary. */
    configureHostBindings(bindings: Omit<ManagedServicesOwnerInput, 'processSupervisorHost' | 'sharedGatewayAccessDirectory'>): void;
    retireSharedProviderServices(pluginIds?: readonly string[]): Promise<void>;
    /** Controller shutdown retires the retained Machine and Project host custody. */
    retireProjectServices(): Promise<void>;
    /** Host-private visibility for bounded custody diagnostics and owner-level tests. */
    readRetainedSemanticCustodyCount(): number;
    /** Exact physical custody only; endpoint health never establishes peer reachability. */
    readSharedProviderGatewayRuntime(input: SharedManagedProviderGatewayIdentity): NonNullable<DaemonProviderConnectionViewV1['runtime']['gateway']>;
    superviseProject(input: WorkspaceProjectManagedServiceSupervisionInput): Promise<WorkspaceProjectManagedServiceHandle>;
    superviseProject(input: EnvironmentProjectManagedServiceSupervisionInput): Promise<EnvironmentProjectManagedServiceHandle>;
    superviseProject(input: ProjectManagedServiceSupervisionInput): Promise<ProjectManagedServiceHandle>;
    superviseMachine(input: MachineManagedServiceSupervisionInput): Promise<MachineManagedServiceHandle>;
    listInfrastructureServices(): readonly InfrastructureManagedServiceHandle[];
    reconcileInfrastructureServices(target: InfrastructureServiceSource, declarations: readonly InfrastructureServiceDeclaration[]): Promise<void>;
    listMachineServices(): readonly MachineManagedServiceHandle[];
    retireMachineServices(input: Readonly<{ serverId: string; machineId: string;
        retainWatches?: readonly MachineManagedServiceSupervisionInput['watch'][] }>): Promise<void>;
    resolveNativeService(instance: ManagedServiceNativeInstanceV1,
        target: Readonly<{ serverId: string; machineId: string }>): ManagedNativeServiceReference | null;
    resolveProjectService(target: Extract<LocalServiceActionTargetV1, { kind: 'managed_service' }>): ProjectManagedServiceResolution;
    /** Exact retained Environment witness, with no inventory traversal or native work. */
    resolveEnvironmentService(serverId: string, identity: MachineServiceIdentityV1): Extract<ProjectManagedServiceHandle, { kind: 'environment' }> | null;
    /** Exact original generation only, including an observation still establishing. */
    readEnvironmentServiceLogRedactionLease(serverId: string, identity: MachineServiceIdentityV1,
        generation: Readonly<{ deploymentId: string; containerIds: readonly string[] }>): ReturnType<NonNullable<ProjectBuiltinNativeLifecycle['readLogRedactionLease']>>;
    /** One inventory pass, carrying exact mounted custody through settlement. */
    resolveMachineServiceTarget(target: Readonly<{ serverId: string; machineId: string; serviceId: string; logs?: boolean }>):
        Promise<Readonly<{ handle: WorkspaceProjectManagedServiceHandle | EnvironmentProjectManagedServiceHandle | MachineManagedServiceHandle; isMounted(): boolean }> | null>;
    resolveProjectServiceDeclaration(targetId: string): ProjectManagedServiceHandle | null;
    listProjectServices(): readonly ProjectManagedServiceHandle[];
    listProjectServices(options: Readonly<{ requireComplete: true; workspaceRoot?: string }>): Promise<readonly ProjectManagedServiceHandle[]>;
    /** Confirmed stopped custody for a physical worktree, including nested service cwd. */
    isWorkspaceStopped(rootPath: string): Promise<boolean>;
    /** Joins this owner's one restart reconciliation; consumers never inspect PIDs. */
    restoreProjectServices(): Promise<void>;
    /** First requested read joins retained deployment observation recovery. */
    restoreEnvironmentServices: ReturnType<typeof createEnvironmentServiceRecovery>;
    resolveSetupScriptServiceEffects(input: SetupScriptServiceEffectsInput): Promise<readonly MachineNativeEffectKey[]>;
    bindScope(
        scope: ManagedServicesScope,
        exec: ExecService,
        context?: Partial<ManagedServicesInvocationBindingContext>,
    ): ManagedServices;
    bindWorkloads(admission: ManagedWorkloadAdmissionForHost): ManagedServices['observeWorkload'];
    bindSessionManagedServiceRequest(input: SessionManagedServiceIdentity): ((
        request: ManagedServiceRequest,
    ) => Promise<ManagedServiceResponse>) | null;
    materializeSessionManagedServiceClientEnvironment(input: SessionManagedServiceIdentity & Readonly<{
        environmentKey: string;
        signal?: AbortSignal;
    }>): Promise<Readonly<Record<string, string>> | null>;
    runManagedProviderExplicitStart(
        input: ManagedProviderExplicitStartOperationInput,
    ): Promise<ManagedProviderExplicitStartOperationResult>;
    retireManagedProviderExplicitStart(input: Readonly<{
        operationId: string;
        pluginId: string;
        contributionQualifiedId: string;
    }>): Promise<boolean>;
    revalidateManagedProviderExplicitStarts(
        signal?: AbortSignal,
        selector?: Parameters<typeof managedProviderExplicitStartOperationEntryKey>[0],
        invalidation?: ProviderBrokerRetainedCurrentnessInvalidation,
    ): Promise<number>;
    retireManagedProviderExplicitStarts(
        lifecycleKind: 'publicExplicitStart' | 'providerBroker',
    ): Promise<number>;
    materializeManagedProviderAgentBinding(input: Readonly<{
        service: ManagedServiceHandle;
        projection: ManagedProviderEndpointAccessProjection;
        endpointTemplateId: string;
        materialize(input: Readonly<{
            endpointUrl: string;
            credentialPlaceholder: string | null;
        }>): Promise<unknown>;
    }>): Promise<Readonly<{
        materialization: AgentProviderBindingMaterializationV1;
        redactionValues: readonly string[];
        /** Host-private exact rendered binding; never a plugin result. */
        httpBinding: Readonly<{ endpointUrl: string; headers: Readonly<Record<string, string>> }>;
        transformLaunchEnvironment(
            environment: Readonly<Record<string, string>>,
        ): Readonly<Record<string, string>>;
    }> | null>;
}> {
    const endpointAccessByService = new WeakMap<
        ManagedServiceHandle,
        ManagedProviderEndpointAccessFacts
    >();
    const clientEnvironmentByService = new WeakMap<
        ManagedServiceHandle,
        (
            environmentKey: string,
            signal?: AbortSignal,
        ) => Promise<Readonly<Record<string, string>>>
    >();
    const restoreEnvironmentServices = createEnvironmentServiceRecovery();
    const projectServiceRecovery = createProjectServiceRecoveryStore(input.projectServiceStateDirectory);
    let projectServiceRestoration: Promise<void> | undefined;
    const semanticEntries = new Map<
        string,
        ManagedServicesSemanticEntry
    >();
    const activityListeners = new Set<() => void>();
    const machineServiceRows = createMachineServiceRowProjection(watch => createHash('sha256').update(JSON.stringify(watch)).digest('hex'));
    const serviceRowHandle = (entry: ManagedServiceSemanticEntry) => entry.authority === 'project' ? entry.project.handle
        : entry.authority === 'machine' ? entry.machine.handle : entry.authority === 'infrastructure' ? entry.infrastructure.handle : null;
    const publishServiceRow = (entry: ManagedServiceSemanticEntry) => {
        const handle = serviceRowHandle(entry);
        if (handle) machineServiceRows.publish(handle);
    };
    const notifyActivity = (): void => {
        for (const listener of activityListeners) {
            try { listener(); } catch { /* Observation cannot alter service custody. */ }
        }
    };
    const observeServiceProcess = (entry: ManagedServiceSemanticEntry, process: ManagedServiceProcessHandle): void => {
        entry.activityObservation?.dispose();
        entry.activityObservation = process.observe?.(snapshot => {
            if (entry.authority === 'project' && entry.project.kind === 'workspace'
                && snapshot.mode === 'managedSpawn' && snapshot.state === 'stopped') entry.terminal = true;
            if (entry.sharedConsumers && process.reportRequestOutage && snapshot.state === 'unhealthy') entry.terminal = true;
            publishServiceRow(entry); notifyActivity();
        });
        notifyActivity();
    };
    const activity: LiveWorkProducerV1 = Object.freeze({
        read(): Omit<LiveWorkInventoryV1, 'idleSince'> {
            // Infrastructure is only observed here: it runs without Happier and is nobody's work.
            const working = [...semanticEntries.values()].filter(entry => !isManagedServiceSemanticEntry(entry) || entry.authority !== 'infrastructure');
            const items: LiveWorkItemV1[] = working.map(entry => {
                if (!isManagedServiceSemanticEntry(entry)) return {
                    category: 'service', ownerRef: entry.operationId,
                    attribution: { kind: 'unknown' }, state: 'unknown',
                };
                const snapshot = entry.readProcessSnapshot?.();
                const transitioning = !entry.establishmentSettled || entry.retirement !== null
                    || entry.nativeControl !== undefined || snapshot?.state === 'starting';
                return {
                    category: 'service', ownerRef: snapshot?.instanceId ?? entry.effectiveOwnerKey,
                    attribution: entry.authority === 'project' ? entry.project.kind === 'workspace' ? entry.project.requester : { kind: 'unknown' }
                        : entry.authority === 'plugin' ? entry.scope.requesterWorkAttributionV1 ?? { kind: 'unknown' } : { kind: 'unknown' },
                    ...(entry.authority === 'project' && entry.project.identity ? { serviceIdentity: entry.project.identity } : {}),
                    lifecyclePurpose: managedServiceLifecyclePurpose(entry),
                    serviceActivity: transitioning || !snapshot || snapshot.nativePhase === 'unknown' ? 'transition' : 'residency',
                    // Native exit does not settle an owner's in-flight establishment or cleanup.
                    state: transitioning ? 'active' : snapshot?.state === 'stopped' ? 'settled' : snapshot ? 'active' : 'unknown',
                };
            });
            return { items, coverage: 'complete' };
        },
        subscribe(listener: () => void): () => void {
            activityListeners.add(listener);
            return () => { activityListeners.delete(listener); };
        },
    });
    let permanentRetirementStarted = false;
    let retainedHostRetirementStarted = false;
    let sharedProviderRetirementStarted = false;
    const resolveSessionManagedServiceEntry = (
        identity: SessionManagedServiceIdentity,
    ): (ManagedServiceSemanticEntry & { authority: 'plugin' }) | null => {
        if (permanentRetirementStarted) return null;
        const matchesIdentity = (entry: ManagedServicesSemanticEntry): entry is ManagedServiceSemanticEntry & { authority: 'plugin' } => (
            isPluginManagedServiceSemanticEntry(entry)
            && !entry.terminal
            && entry.lifecycle.kind === 'session'
            && entry.scope.sessionId === identity.sessionId
            && entry.scope.pluginId === identity.pluginId
            && entry.scope.contributionQualifiedId === identity.contributionQualifiedId
        );
        if (identity.occurrenceId !== undefined) {
            const entry = semanticEntries.get(managedServiceSemanticEntryKey({
                lifecycleIdentity: `session:${identity.sessionId}`,
                ...identity,
                occurrenceId: identity.occurrenceId,
            }));
            return entry && matchesIdentity(entry) ? entry : null;
        }
        const matches = [...semanticEntries.entries()].filter((candidate): candidate is [string, ManagedServiceSemanticEntry & { authority: 'plugin' }] => {
            const [key, entry] = candidate;
            if (!matchesIdentity(entry)) return false;
            const snapshot = entry.readProcessSnapshot?.();
            return key === managedServiceSemanticEntryKey({
                lifecycleIdentity: entry.lifecycle.identity,
                pluginId: identity.pluginId,
                contributionQualifiedId: identity.contributionQualifiedId,
                serviceId: identity.serviceId,
                occurrenceId: entry.occurrenceId,
            }) && snapshot?.instanceId === identity.instanceId;
        });
        return matches.length === 1 ? matches[0]![1] : null;
    };
    const assertAcceptingSupervision = (sharedProvider: boolean, identity: Readonly<{ serviceId: string; pluginId: string }>): void => {
        if (sharedProvider ? sharedProviderRetirementStarted : permanentRetirementStarted) {
            throw managedServiceUnavailable('owner_retired', 'Managed-service owner is permanently retired', identity);
        }
    };
    const platformFetch = globalThis.fetch.bind(globalThis);
    const hostFetch: ManagedServiceFetch = input.fetch ?? (async (target, init) => {
        init?.signal?.throwIfAborted();
        if (process.versions.bun) {
            const options = { ...init, timeout: false };
            return platformFetch(target, options);
        }

        // Managed requests and their redirects use URL targets and buffered byte bodies.
        const body = init?.body;
        if ((typeof target !== 'string' && !(target instanceof URL))
            || (body != null && !(body instanceof Uint8Array))) {
            throw new TypeError('Managed-service fetch requires a URL and a buffered body');
        }
        const { Agent, fetch } = await loadUndici();
        init?.signal?.throwIfAborted();
        // Keep transport deadlines under the owning request and handle lifetimes.
        const dispatcher = managedServiceHttpDispatcher ??= new Agent({ headersTimeout: 0, bodyTimeout: 0 });
        return fetch(target, { ...init, body, headers: Array.from(new Headers(init?.headers)), dispatcher });
    });
    const removeSemanticEntry = (
        entry: ManagedServicesSemanticEntry,
    ): void => {
        if (isManagedServiceSemanticEntry(entry)) {
            const handle = serviceRowHandle(entry);
            if (handle) machineServiceRows.retire(handle);
            entry.activityObservation?.dispose();
            entry.activityObservation = undefined;
        }
        for (const [key, candidate] of semanticEntries) {
            if (candidate === entry) semanticEntries.delete(key);
        }
        notifyActivity();
    };
    const releaseEntryCredentialCleanup = async (
        entry: ManagedServiceSemanticEntry,
    ): Promise<void> => {
        const cleanup = entry.credentialCleanup;
        if (!cleanup) return;
        await cleanup.dispose();
        if (entry.credentialCleanup === cleanup) {
            entry.credentialCleanup = null;
        }
    };
    const releaseEntryProcessHandle = async (
        entry: ManagedServiceSemanticEntry,
        attemptStop: boolean,
    ): Promise<void> => {
        const handle = entry.processHandle;
        if (!handle) return;
        try {
            if (attemptStop && (entry.authority === 'plugin' || entry.authority === 'project' && entry.project.kind === 'workspace')) {
                await stopInvalidatedManagedService(handle);
            } else {
                await handle.dispose();
            }
        } catch (error) {
            throw managedServiceCleanupAggregate(
                [error],
                'Managed-service process cleanup failed',
            );
        }
        if (entry.processHandle === handle) {
            entry.processHandle = null;
            // A retained credential-cleanup failure does not keep an observer
            // attached to a process whose physical handle was released.
            const activityObservation = entry.activityObservation;
            activityObservation?.dispose();
            if (entry.activityObservation === activityObservation) entry.activityObservation = undefined;
        }
    };
    const releaseEntryEstablishmentCleanup = async (
        entry: ManagedServiceSemanticEntry,
    ): Promise<void> => {
        const cleanup = entry.establishmentCleanup;
        if (!cleanup) return;
        try {
            await cleanup();
        } catch (error) {
            throw managedServiceCleanupAggregate(
                [error],
                'Managed-service establishment cleanup failed',
            );
        }
        if (entry.establishmentCleanup === cleanup) {
            entry.establishmentCleanup = null;
        }
    };
    const retireEntry = async (
        entry: ManagedServiceSemanticEntry,
    ): Promise<void> => {
        if (entry.retirement) return await entry.retirement;
        const retirement = (async () => {
            if (entry.authority === 'project') {
                logger.infoFile('[managed-service-lifecycle]', {
                    phase: 'owner_retire', serviceId: entry.readProcessSnapshot?.().instanceId ?? null,
                });
            }
            entry.terminal = true;
            entry.establishmentAbort.abort(
                'Managed-service lifecycle retired during establishment',
            );
            if (entry.nativeControl) await entry.nativeControl.settlement;
            if (
                entry.establishmentSettled
                && (
                    entry.processHandle
                    || entry.establishmentCleanup
                )
            ) {
                const failures: unknown[] = [];
                try {
                    await releaseEntryProcessHandle(entry, false);
                } catch (error) {
                    failures.push(error);
                }
                try {
                    await releaseEntryEstablishmentCleanup(entry);
                } catch (error) {
                    failures.push(error);
                }
                try {
                    await releaseEntryCredentialCleanup(entry);
                } catch (error) {
                    failures.push(error);
                }
                if (
                    entry.processHandle === null
                    && entry.establishmentCleanup === null
                    && entry.credentialCleanup === null
                ) {
                    removeSemanticEntry(entry);
                }
                if (failures.length > 0) {
                    throw managedServiceCleanupAggregate(
                        failures,
                        'Managed-service retained cleanup failed',
                    );
                }
                return;
            }
            let handle: ManagedServiceHandle;
            try {
                handle = await entry.establishment;
            } catch (error) {
                let credentialCleanupFailure: unknown;
                try {
                    await releaseEntryCredentialCleanup(entry);
                } catch (cleanupError) {
                    credentialCleanupFailure = cleanupError;
                }
                if (
                    entry.processHandle === null
                    && entry.establishmentCleanup === null
                    && entry.credentialCleanup === null
                ) {
                    removeSemanticEntry(entry);
                    return;
                }
                if (credentialCleanupFailure !== undefined) {
                    throw managedServiceCleanupAggregate(
                        [error, credentialCleanupFailure],
                        'Managed-service establishment cleanup failed',
                    );
                }
                throw error;
            }
            await handle.dispose();
            removeSemanticEntry(entry);
        })();
        entry.retirement = retirement;
        try {
            await retirement;
        } finally {
            if (entry.retirement === retirement) {
                entry.retirement = null;
            }
        }
    };
    const managedServiceEntriesForExplicitStartOperation = (
        operation: Readonly<{
            operationId: string;
            pluginId: string;
            contributionQualifiedId: string;
            occurrenceId: string;
        }>,
    ): readonly (ManagedServiceSemanticEntry & { authority: 'plugin' })[] => (
        [...semanticEntries.values()]
            .filter(isPluginManagedServiceSemanticEntry)
            .filter((entry) => (
                entry.scope.operationId === operation.operationId
                && entry.pluginId === operation.pluginId
                && entry.scope.contributionQualifiedId
                    === operation.contributionQualifiedId
                && entry.occurrenceId === operation.occurrenceId
            ))
    );
    const explicitStartOperationForScope = (
        scope: ManagedServicesScope,
    ): ManagedProviderExplicitStartOperationEntry | null => {
        if (!scope.operationId) return null;
        const entry = semanticEntries.get(
            managedProviderExplicitStartOperationEntryKey({
                operationId: scope.operationId,
                pluginId: scope.pluginId,
                contributionQualifiedId: scope.contributionQualifiedId,
            }),
        );
        if (
            !entry
            || isManagedServiceSemanticEntry(entry)
            || entry.occurrenceId !== scope.occurrenceId
        ) return null;
        return entry;
    };
    /** An operation on a pool resolves to the claims of all its members. */
    const resolveExplicitStartOperations = (
        identity: Parameters<typeof managedProviderExplicitStartOperationEntryKey>[0],
    ): readonly ManagedProviderExplicitStartOperationEntry[] => {
        const operationId = identity.operationId.trim();
        return [...semanticEntries.values()].filter(
            (entry): entry is ManagedProviderExplicitStartOperationEntry => (
                !isManagedServiceSemanticEntry(entry)
                && (entry.operationId === operationId || entry.poolOperationId === operationId)
                && entry.pluginId === identity.pluginId.trim()
                && entry.contributionQualifiedId === identity.contributionQualifiedId.trim()
            ),
        );
    };
    const retireReplacedExplicitStart = (entry: ManagedProviderExplicitStartOperationEntry): void => {
        if (!entry.replaced || entry.joins > 0) return;
        // A failed closer keeps the terminal claim; the operation's own end or its next start retries it.
        void retireExplicitStartOperation(entry).catch(() => undefined);
    };
    /** Joins a claim once it has started; the request counts from the moment it waits. */
    const joinExplicitStart = async (
        entry: ManagedProviderExplicitStartOperationEntry,
        joinInput: Pick<ManagedProviderExplicitStartOperationInput, 'signal' | 'isCurrent'>,
        accepts: (outcome: ManagedProviderExplicitStartOperationOutcome) => boolean,
    ): Promise<ManagedProviderExplicitStartOperationResult> => {
        const leave = () => {
            entry.joins -= 1;
            retireReplacedExplicitStart(entry);
        };
        entry.joins += 1;
        let outcome: ManagedProviderExplicitStartOperationOutcome;
        try {
            outcome = await entry.establishment;
        } catch (error) {
            leave();
            throw error;
        }
        if (!accepts(outcome)) {
            leave();
            return Object.freeze({ status: 'not_current' as const });
        }
        if (entry.poolOperationId) {
            entry.replaced = false;
            for (const other of resolveExplicitStartOperations({ ...entry, operationId: entry.poolOperationId })) {
                if (other === entry) continue;
                other.replaced = true;
                retireReplacedExplicitStart(other);
            }
        }
        return Object.freeze({
            status: 'established' as const,
            value: projectManagedProviderExplicitStartJoin(outcome, joinInput, leave),
        });
    };
    const retireExplicitStartOperation = async (
        entry: ManagedProviderExplicitStartOperationEntry,
        abort = true,
    ): Promise<void> => {
        if (entry.retirement) return await entry.retirement;
        const retirement = (async () => {
            entry.terminal = true;
            if (abort) {
                entry.abort.abort(
                    'Managed Provider explicit-start operation retired',
                );
            }
            const established = entry.cleanupComplete ? null : await entry.establishment.catch(() => null);
            const results = await Promise.allSettled(
                [
                    ...(established
                        ? [Promise.resolve(
                            established.projection.cleanup(),
                        )]
                        : []),
                    ...managedServiceEntriesForExplicitStartOperation(entry)
                        .map(retireEntry),
                ],
            );
            const failures = results.flatMap((result) => (
                result.status === 'rejected' ? [result.reason] : []
            ));
            if (failures.length > 0) {
                throw managedServiceCleanupAggregate(
                    failures,
                    'Managed Provider explicit-start cleanup failed',
                );
            }
            entry.cleanupComplete = true;
            const group = entry.retirementGroup;
            if (group && ![...semanticEntries.values()].some((other) => (
                other !== entry && !isManagedServiceSemanticEntry(other)
                && other.retirementGroup?.identity === group.identity
            ))) {
                await group.onRetired();
            }
            removeSemanticEntry(entry);
        })();
        entry.retirement = retirement;
        try {
            await retirement;
        } finally {
            if (entry.retirement === retirement) {
                entry.retirement = null;
            }
        }
    };
    const retireSemanticEntry = async (
        entry: ManagedServicesSemanticEntry,
    ): Promise<void> => {
        if (isManagedServiceSemanticEntry(entry)) {
            await retireEntry(entry);
            return;
        }
        await retireExplicitStartOperation(entry);
    };
    const acquireSharedConsumer = async (
        entry: ManagedServiceSemanticEntry,
        scope: ManagedServicesScope,
        context: ManagedServicesInvocationBindingContext,
        signal?: AbortSignal,
    ): Promise<ManagedServiceHandle> => {
        const census = entry.sharedConsumers!;
        census.pending += 1;
        let physical: ManagedServiceHandle;
        try {
            physical = await waitForManagedServiceEstablishment(entry, signal);
        } catch (error) {
            census.pending -= 1;
            throw error;
        }
        const serialize = async (effect: () => Promise<void>): Promise<void> => {
            const mutation = census.mutation.then(effect);
            census.mutation = mutation.catch(() => undefined);
            await mutation;
        };
        const publish = () => replacePrivateBearerFile({
            path: census.path,
            contents: JSON.stringify({ v: 1, consumers: [...census.claims.values()] }),
        });
        const instanceId = entry.readProcessSnapshot!().instanceId;
        const recordClaim = (action: 'claim' | 'release') => {
            const gateway = context.managedProvider!.sharedGateway;
            if (!gateway) return;
            logger.infoFile('[managed-provider-consumer-claim]', {
                action,
                connectionId: gateway.connectionId,
                machineId: gateway.machineId,
                instanceId,
                // Session broker claims already encode { kind, sessionId } in
                // consumerId. Preserve that identity, never derive one from a token.
                consumerId: gateway.consumerId,
            });
        };
        const token = createPrivateBearerCredential();
        let active = true;
        const lifetime = new AbortController();
        let cleanup: Promise<void> | null = null;
        const isCurrent = () => active && !entry.terminal
            && !scope.signal?.aborted && !signal?.aborted
            && readsCurrent(scope.isOccurrenceCurrent)
            && readsCurrent(context.managedProvider!.isCurrent)
            && readsCurrent(context.requestAuth!.isCurrent);
        // The operation authority already projects only admitted, bound purposes.
        const uses = [...new Map(context.requestAuth!.qualifiedRequestAuthUses!.map(use => (
            [qualifiedPurposeKey(use.purpose), use] as const
        ))).values()];
        const subscriptions: Disposable[] = [];
        const disposeSubscriptions = () => {
            for (const subscription of subscriptions.splice(0)) subscription.dispose();
        };
        const materializeFacts = async (use: (typeof uses)[number]) => {
            const materialized = await context.connectedAccounts!.materialize(
                use.purpose.purpose, use.materialization, { signal: lifetime.signal },
            );
            if (materialized.kind !== 'httpHeaders') return specInvalid('Connected Accounts returned the wrong request-auth materialization kind');
            // Publish only facts; the final transport still borrows and substitutes credential headers.
            return { purpose: use.purpose, facts: materialized.facts ?? {} };
        };
        const release = (): Promise<void> => {
            active = false;
            lifetime.abort('Managed Provider consumer retired');
            disposeSubscriptions();
            if (cleanup) return cleanup;
            cleanup = serialize(async () => {
                census.claims.delete(token);
                census.unsettled.add(token);
                if (!entry.terminal) await publish();
                recordClaim('release');
                // Revocation precedes settlement. The wrapper owns complete
                // HTTP/stream/WebSocket lifetime, including requests made by
                // an Agent rather than through this host request adapter.
                if (entry.terminal) await retireEntry(entry);
                // A hard source fence may have already retired this exact
                // physical process. Its canonical stopped witness settles all
                // ingress; stale HTTP authority is neither needed nor usable.
                const physicallySettled = entry.terminal && entry.readProcessSnapshot?.().state === 'stopped';
                if (!physicallySettled) {
                    const settled = await physical.request({
                        pathAndQuery: '/_happier/consumer-access/settle', method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: Buffer.from(JSON.stringify({ token })),
                    });
                    await settled.body?.cancel();
                    if (settled.status !== 200) {
                        return requestUnavailable('Managed Provider consumer settlement is unavailable');
                    }
                }
                census.unsettled.delete(token);
                if (census.claims.size === 0 && census.pending === 0 && census.unsettled.size === 0) await retireEntry(entry);
            }).catch(error => { cleanup = null; throw error; });
            return cleanup;
        };
        try {
            await serialize(async () => {
                census.pending -= 1;
                if (!isCurrent()) return requestUnavailable('Managed Provider consumer authority is unavailable');
                if (context.connectedAccounts) {
                    for (const use of uses) {
                        subscriptions.push(context.connectedAccounts.watch(use.purpose.purpose, event => {
                            if (!event.authorityChanged) return;
                            return serialize(async () => {
                                if (!isCurrent()) return;
                                const fact = await materializeFacts(use);
                                if (!isCurrent()) return;
                                const claim = census.claims.get(token);
                                if (!claim) return;
                                const authFacts = claim.authFacts!.map(previous => (
                                    qualifiedPurposeKey(previous.purpose) === qualifiedPurposeKey(use.purpose) ? fact : previous
                                ));
                                if (isDeepStrictEqual(claim.authFacts, authFacts)) return;
                                census.claims.set(token, { ...claim, authFacts });
                                await publish();
                            }).catch(() => release());
                        }));
                    }
                }
                const authFacts = context.connectedAccounts ? await Promise.all(uses.map(materializeFacts)) : undefined;
                if (!isCurrent()) return requestUnavailable('Managed Provider consumer authority is unavailable');
                census.claims.set(token, {
                    token,
                    capabilityPath: context.requestAuth!.capabilityPath,
                    ...(context.managedProvider!.modelCatalogs
                        ? { modelCatalogs: context.managedProvider!.modelCatalogs } : {}),
                    purposes: uses.map(use => use.purpose),
                    ...(authFacts ? { authFacts } : {}),
                });
                try { await publish(); } catch (error) { census.claims.delete(token); throw error; }
                recordClaim('claim');
            });
        } catch (error) {
            active = false;
            lifetime.abort('Managed Provider consumer admission failed');
            disposeSubscriptions();
            if (census.claims.size === 0 && census.pending === 0 && census.unsettled.size === 0) await retireEntry(entry);
            throw error;
        }
        const physicalFacts = endpointAccessByService.get(physical)!;
        const credential = renderHostClientCredential(physicalFacts.clientAccess, token)!;
        const consumer: ManagedServiceHandle = Object.freeze({
            snapshot: () => active ? physical.snapshot() : { ...physical.snapshot(), state: 'stopped' as const, baseUrl: null },
            observe: physical.observe,
            async waitUntilHealthy(options?: Parameters<ManagedServiceHandle['waitUntilHealthy']>[0]) {
                if (!isCurrent()) return requestUnavailable('Managed Provider consumer authority is unavailable');
                return await physical.waitUntilHealthy(options);
            },
            async request(request: ManagedServiceRequest) {
                if (!isCurrent()) return requestUnavailable('Managed Provider consumer authority is unavailable');
                const normalized = normalizeManagedServiceRequest(request);
                if (census.healthPaths.includes(normalized.pathAndQuery)) return await physical.request(request);
                const endpoint = readHealthyServiceEndpoint(physical);
                if (!endpoint) return requestUnavailable('Managed Provider endpoint is unavailable');
                const current = () => isCurrent() && readHealthyServiceEndpoint(physical)?.baseUrl.toString() === endpoint.baseUrl.toString();
                return await executeManagedServiceFetch({
                    fetch: hostFetch,
                    observeRequestFailure: (cause, cancelled) => {
                        if (!isCurrent()) return;
                        const reason = classifyManagedProviderRequestOutage(cause, cancelled);
                        if (reason) physicalFacts.reportRequestOutage?.(reason);
                    },
                    privateCredentialHeaderNames: new Set([credential.httpHeader!.name.toLowerCase()]),
                    target: resolveManagedServiceRequestTarget(endpoint.baseUrl, normalized.pathAndQuery),
                    init: {
                        method: normalized.method,
                        headers: mergeManagedServiceRequestHeaders(normalized.headers, { [credential.httpHeader!.name]: credential.httpHeader!.value }),
                        ...(normalized.body === undefined ? {} : { body: Uint8Array.from(normalized.body) }),
                    },
                    signals: [lifetime.signal, scope.signal, signal, normalized.signal],
                    ...(normalized.signal ? { callerSignal: normalized.signal } : {}),
                    timeoutMs: normalized.timeoutMs,
                    interactive: normalized.interactive,
                    stopSignal: lifetime.signal,
                    isCurrent: current,
                });
            },
            async stop() { await release(); return { status: 'stopped' as const }; },
            dispose: release,
        });
        endpointAccessByService.set(consumer, {
            ...physicalFacts,
            scope,
            binding: { ...context.managedProvider!, isCurrent },
            credential,
        });
        input.registerRawForRedaction?.(scope, token);
        return consumer;
    };
    const bindScope = (
        rawScope: ManagedServicesScope,
        exec: ExecService,
        suppliedContext: Partial<
            ManagedServicesInvocationBindingContext
        > = {},
    ): ManagedServices => {
        const suppliedScope: ManagedServicesScope = rawScope.requesterWorkAttributionV1
            ? Object.freeze({ ...rawScope, requesterWorkAttributionV1: Object.freeze(
                RequesterWorkAttributionV1Schema.parse(rawScope.requesterWorkAttributionV1),
            ) }) : rawScope;
        const dependencies = typeof input.dependencies === 'function'
            ? input.dependencies(suppliedScope)
            : input.dependencies;
        const suppliedBindingContext: ManagedServicesInvocationBindingContext =
            Object.freeze({
                connectedAccounts:
                    suppliedContext.connectedAccounts ?? null,
                credentialFiles:
                    suppliedContext.credentialFiles ?? null,
                declaredSecretReadPort:
                    suppliedContext.declaredSecretReadPort ?? null,
                managedProvider:
                    suppliedContext.managedProvider ?? null,
                requestAuth:
                    suppliedContext.requestAuth ?? null,
                ...(suppliedContext.authorizePreparedLaunch ? { authorizePreparedLaunch: suppliedContext.authorizePreparedLaunch } : {}),
                ...(suppliedContext.invocationId ? { invocationId: suppliedContext.invocationId } : {}),
            });
        const services: ManagedServices = Object.freeze({
            dependencies,
            observeWorkload: suppliedContext.workloads ?? (async () => ({ kind: 'unavailable' as const, reason: 'admission_unavailable' as const })),
            async supervise(spec, options) {
                const serviceIdentity = { serviceId: spec.id, pluginId: suppliedScope.pluginId };
                assertAcceptingSupervision('requestAuth' in spec && spec.requestAuth?.kind === 'connectedAccountConsumerAccessPath'
                    && suppliedBindingContext.managedProvider?.sharedGateway !== undefined, serviceIdentity);
                let scope = suppliedScope;
                let context = suppliedBindingContext;
                let normalizedSpec = normalizeManagedServiceSpec(spec);
                let requestAuth = validateRequestAuth(
                    normalizedSpec,
                    context,
                );
                let sharedConsumers: ManagedServiceSemanticEntry['sharedConsumers'];
                if ('requestAuth' in normalizedSpec && normalizedSpec.requestAuth?.kind === 'connectedAccountConsumerAccessPath') {
                    const gateway = context.managedProvider?.sharedGateway;
                    const physicalOperationId = gateway ? sharedProviderGatewayOperationId(gateway)
                        : scope.operationId === context.managedProvider?.operationClaimId ? scope.operationId : undefined;
                    const isPhysicalOccurrenceCurrent = gateway
                        ? context.managedProvider?.isPhysicalOccurrenceCurrent : scope.isOccurrenceCurrent;
                    if (!physicalOperationId || !isPhysicalOccurrenceCurrent || !context.requestAuth?.qualifiedRequestAuthUses?.length || !input.sharedGatewayAccessDirectory
                        || input.processSupervisorHost.custodyOwner !== 'daemon'
                        || normalizedSpec.mode.kind !== 'spawn'
                        || normalizedSpec.clientAccess?.kind !== 'hostBearer'
                        || (normalizedSpec.credentialBindings?.length ?? 0) !== 0
                        || (gateway && Object.values(gateway).some(value => typeof value !== 'string' || !value || value.trim() !== value || CONTROL_CHARACTER_PATTERN.test(value)))) {
                        return requestUnavailable('Shared managed Provider custody is unavailable');
                    }
                    assertScopeCurrent(scope);
                    validateCredentialBindings(normalizedSpec, requestAuth, context);
                    // Without a saved connection, keep the existing admitted
                    // operation scope, including its cancellation/currentness.
                    // Consumer access does not itself imply process sharing.
                    if (gateway) scope = {
                        occurrenceId: scope.occurrenceId,
                        ...(scope.sourceCustody ? { sourceCustody: scope.sourceCustody } : {}),
                        pluginId: scope.pluginId, contributionQualifiedId: scope.contributionQualifiedId,
                        ...(scope.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: scope.requesterWorkAttributionV1 } : {}),
                        operationId: physicalOperationId,
                        independentInvocation: true,
                        // Generation retirement still belongs to semanticEntries;
                        // an individual consumer's abort is not physical custody.
                        isOccurrenceCurrent: () => !sharedProviderRetirementStarted && readsCurrent(isPhysicalOccurrenceCurrent),
                    };
                    const prior = semanticEntries.get(managedServiceSemanticEntryKey({
                        lifecycleIdentity: `operation:${physicalOperationId}`,
                        pluginId: scope.pluginId, contributionQualifiedId: scope.contributionQualifiedId,
                        serviceId: normalizedSpec.id, occurrenceId: scope.occurrenceId,
                    }));
                    sharedConsumers = prior && isManagedServiceSemanticEntry(prior)
                        ? prior.sharedConsumers : undefined;
                    sharedConsumers ??= {
                        path: join(input.sharedGatewayAccessDirectory, createPrivateBearerCredential(), 'request-auth', 'consumers.json'),
                        pending: 0, unsettled: new Set(),
                        healthPaths: normalizedSpec.healthCheck?.kind === 'http'
                            ? normalizedSpec.healthCheck.target ? [normalizedSpec.healthCheck.target.path]
                                : (normalizedSpec.healthCheck.alternatives ?? []).map(probe => probe.target.path)
                            : [],
                        claims: new Map(), mutation: Promise.resolve(),
                    };
                    const { requestAuth: declaration, ...physicalSpec } = normalizedSpec;
                    normalizedSpec = normalizeManagedServiceSpec({
                        ...physicalSpec,
                        mode: { ...normalizedSpec.mode, launch: {
                            ...normalizedSpec.mode.launch,
                            env: { ...normalizedSpec.mode.launch.env, [declaration.injectEnvironmentKey]: sharedConsumers.path },
                        } },
                    });
                    context = { ...context, requestAuth: null,
                        managedProvider: { ...context.managedProvider!, isCurrent: scope.isOccurrenceCurrent } };
                    requestAuth = null;
                }
                // Provider claims are their operation id. An Agent claim names the
                // daemon invocation that admitted this binding; scope.operationId
                // stays the correlation that redaction and logs key on.
                const supervisionClaimId = context.managedProvider
                    ? scope.operationId : context.invocationId ?? scope.operationId;
                const processSupervisor = input.processSupervisorHost.bind({
                    occurrenceId: scope.occurrenceId,
                    ...(scope.sourceCustody ? { sourceCustody: scope.sourceCustody } : {}),
                    pluginId: scope.pluginId, contributionId: scope.contributionQualifiedId,
                    ...(scope.sessionId ? { sessionId: scope.sessionId } : {}),
                    ...(supervisionClaimId ? { operationId: supervisionClaimId } : {}),
                    ...(scope.independentInvocation ? { independentInvocation: true as const } : {}),
                    // Bound Provider operations own daemon process supervision independently
                    // of whether they issue a shared gateway consumer capability.
                    ...(context.managedProvider && input.processSupervisorHost.custodyOwner === 'daemon'
                        ? { executionKind: 'machine_native' as const } : {}),
                    ...(scope.independentInvocation && input.resolveManagedExecutable ? {
                        resolveManagedExecutable: (executable: ManagedExecutableRef, isCurrent: () => boolean) => input.resolveManagedExecutable!(scope, executable, isCurrent),
                    } : {}),
                    isOccurrenceCurrent: scope.isOccurrenceCurrent, exec,
                    ...(options?.nativeLaunch ? { nativeLaunch: options.nativeLaunch } : {}),
                    ...(context.authorizePreparedLaunch ? { authorizePreparedLaunch: context.authorizePreparedLaunch } : {}),
                });
                // An Agent's original Exec authority authenticates every
                // acquisition, including reuse, before material or a prior
                // handle is released. Provider/host exact-claim lifetimes keep
                // their distinct supervision contract.
                let runnerSupervision: Awaited<ReturnType<NonNullable<typeof processSupervisor.prepareSpawn>>> | undefined;
                if (context.authorizePreparedLaunch) {
                    if (normalizedSpec.mode.kind === 'native') {
                        throw managedServiceUnavailable('native_daemon_custody_required', 'Native lifetime requires daemon custody', serviceIdentity);
                    }
                    if (normalizedSpec.mode.kind === 'spawn') {
                        if (!processSupervisor.prepareSpawn) throw managedServiceUnavailable('runner_launch_authorization_unavailable', 'Runner launch admission is unavailable', serviceIdentity);
                        const admissionSignals = composeAbortSignals([scope.signal, options?.signal]);
                        try {
                            runnerSupervision = await processSupervisor.prepareSpawn({ serverId: normalizedSpec.id,
                                executable: normalizedSpec.mode.launch.executable,
                                environmentKeys: projectManagedServiceSpawnEnvironmentKeys(normalizedSpec) }, admissionSignals.signal);
                        } catch (error) {
                            if (admissionSignals.signal.aborted) return fail('plugin_operation_aborted', 'Managed-service operation was aborted');
                            return translateError(error);
                        } finally { admissionSignals.cleanup(); }
                    }
                }
                const clientAccess = validateClientAccess(
                    normalizedSpec,
                    scope,
                    context,
                    input.processSupervisorHost.custodyOwner,
                );
                if (
                    (
                        clientAccess.kind === 'hostBasic'
                        || clientAccess.kind === 'declaredSecretBasic'
                    )
                    && !input.registerRawForRedaction
                ) {
                    throw managedServiceUnavailable('redaction_authority_unavailable', 'Host-Basic redaction authority is unavailable', serviceIdentity);
                }
                const bindings = validateCredentialBindings(
                    normalizedSpec,
                    requestAuth,
                    context,
                );
                assertScopeCurrent(scope);
                if (context.managedProvider) {
                    assertManagedProviderCurrent(context.managedProvider);
                }
                assertRequestAuthCurrent(requestAuth);
                if (
                    clientAccess.kind === 'declaredSecretBasic'
                    && !input.resolveDeclaredSecret
                ) {
                    throw managedServiceUnavailable('declared_secret_resolver_unavailable', 'Declared-secret client access is unavailable', serviceIdentity);
                }
                const lifecycle = managedServiceLifecycle(
                    scope,
                    input.processSupervisorHost.custodyOwner,
                );
                const effectiveOwnerKey = [
                    lifecycle.identity,
                    scope.pluginId,
                    scope.contributionQualifiedId,
                    normalizedSpec.id,
                ].join('\u0000');
                const entryKey = managedServiceSemanticEntryKey({
                    lifecycleIdentity: lifecycle.identity,
                    pluginId: scope.pluginId,
                    contributionQualifiedId:
                        scope.contributionQualifiedId,
                    serviceId: normalizedSpec.id,
                    occurrenceId: scope.occurrenceId,
                });
                const specIdentity = canonicalSpecIdentity(normalizedSpec);
                let existing = semanticEntries.get(entryKey);
                if (existing && !isManagedServiceSemanticEntry(existing)) {
                    throw managedServiceUnavailable('service_entry_unavailable', 'Managed-service semantic entry is unavailable', serviceIdentity);
                }
                if (existing) {
                    if (existing.specIdentity !== specIdentity) {
                        throw managedServiceSpecConflict(existing.specIdentity, specIdentity);
                    }
                    if (existing.terminal) {
                        await retireEntry(existing);
                        // Stop yielded to other admissions. Re-resolve the
                        // current shared census and its injected path before
                        // comparing specifications or joining the new owner.
                        return await services.supervise(spec, options);
                    }
                    return sharedConsumers
                        ? await acquireSharedConsumer(existing, suppliedScope, suppliedBindingContext, options?.signal)
                        : await waitForManagedServiceEstablishment(existing, options?.signal);
                }

                const priorEffectiveOwners = [...semanticEntries.values()]
                    .filter(isPluginManagedServiceSemanticEntry)
                    .filter((entry) => (
                        entry.effectiveOwnerKey === effectiveOwnerKey
                        && entry.occurrenceId !== scope.occurrenceId
                    ));
                for (const prior of priorEffectiveOwners) {
                    if (
                        prior.terminal
                        || (prior.lifecycle.kind !== 'session'
                            && !readsCurrent(prior.scope.isOccurrenceCurrent))
                    ) {
                        await retireEntry(prior);
                        // Settlement yields to concurrent admissions. Re-enter
                        // the canonical acquisition so they share whichever
                        // exact entry and private census now owns this scope.
                        return await services.supervise(spec, options);
                    }
                    throw managedServiceUnavailable('occurrence_owns_scope', 'A different managed-service occurrenceId still owns this lifecycle scope', serviceIdentity);
                }

                assertAcceptingSupervision(Boolean(sharedConsumers), serviceIdentity);

                const credentialCleanup =
                    createCredentialBindingCleanupOwner();
                const entry: ManagedServiceSemanticEntry = {
                    kind: 'service',
                    authority: 'plugin',
                    effectiveOwnerKey,
                    lifecycle,
                    occurrenceId: scope.occurrenceId,
                    pluginId: scope.pluginId,
                    specIdentity,
                    scope,
                    establishmentAbort: new AbortController(),
                    establishment: Promise.resolve(null as never),
                    establishmentSettled: false,
                    waiterCount: 0,
                    terminal: false,
                    processHandle: null,
                    readProcessSnapshot: null,
                    establishmentCleanup: null,
                    credentialCleanup,
                    retirement: null,
                    ...(normalizedSpec.mode.kind === 'native' ? { nativeInstances: [normalizedSpec.mode.instance], nativeServiceId: normalizedSpec.id } : {}),
                    ...(sharedConsumers ? { sharedConsumers } : {}),
                };
                entry.establishment = (async () => {
                    const establishmentSignals = composeAbortSignals([
                        scope.signal,
                        entry.establishmentAbort.signal,
                    ]);
                    const credential =
                        clientAccess.kind === 'declaredSecretBasic'
                            ? undefined
                            : createHostClientCredential(clientAccess);
                    let materialized: MaterializedCredentialSpec | null = null;
                    try {
                        assertAcceptingSupervision(Boolean(sharedConsumers), serviceIdentity);
                        if (sharedConsumers) await replacePrivateBearerFile({
                            path: sharedConsumers.path,
                            contents: JSON.stringify({ v: 1, consumers: [] }),
                        });
                        assertScopeCurrent(scope);
                        if (context.managedProvider) {
                            assertManagedProviderCurrent(
                                context.managedProvider,
                            );
                        }
                        materialized = await materializeCredentialBindings({
                            spec: normalizedSpec,
                            bindings,
                            scope,
                            context,
                            cleanup: credentialCleanup,
                            signal: establishmentSignals.signal,
                        });
                        assertAcceptingSupervision(Boolean(sharedConsumers), serviceIdentity);
                        assertScopeCurrent(scope);
                        if (context.managedProvider) {
                            assertManagedProviderCurrent(
                                context.managedProvider,
                            );
                        }
                        assertRequestAuthCurrent(requestAuth);
                        if (clientAccess.kind === 'hostBasic') {
                            for (const value of
                                readManagedServiceProcessCredentialRedactionValues(
                                    credential,
                                )) {
                                input.registerRawForRedaction!(scope, value);
                            }
                        }
                        const staticClientCredential = credential;
                        const establishedMaterialization = materialized;
                        const resolveCurrentDeclaredClientCredential =
                            clientAccess.kind === 'declaredSecretBasic'
                                ? async (signal?: AbortSignal) => {
                                    if (signal?.aborted) {
                                        return fail(
                                            'plugin_operation_aborted',
                                            'Declared-secret client access was aborted',
                                        );
                                    }
                                    assertScopeCurrent(scope);
                                    const current =
                                        await resolveDeclaredClientCredential(
                                            clientAccess,
                                            scope,
                                            input.resolveDeclaredSecret,
                                            signal,
                                        );
                                    if (signal?.aborted) {
                                        return fail(
                                            'plugin_operation_aborted',
                                            'Declared-secret client access was aborted',
                                        );
                                    }
                                    assertScopeCurrent(scope);
                                    if (current.credential) {
                                        for (const value of
                                            readManagedServiceProcessCredentialRedactionValues(
                                                current.credential,
                                            )) {
                                            input.registerRawForRedaction!(
                                                scope,
                                                value,
                                            );
                                        }
                                    }
                                    return current;
                                }
                                : undefined;
                        const resolveCurrentHealthHeaders =
                            establishedMaterialization.hasHealthRequestHeaders
                            || resolveCurrentDeclaredClientCredential
                                ? async (signal?: AbortSignal) => {
                                    const materializedHeaders =
                                        establishedMaterialization
                                            .hasHealthRequestHeaders
                                            ? await establishedMaterialization
                                                .requestHeaders(
                                                'health',
                                                )
                                            : Object.freeze({});
                                    const currentCredential =
                                        resolveCurrentDeclaredClientCredential
                                            ? await resolveCurrentDeclaredClientCredential(
                                                signal,
                                            )
                                            : undefined;
                                    const credentialHeader =
                                        currentCredential?.credential
                                            ?.httpHeader;
                                    return Object.freeze({
                                        headers: Object.freeze({
                                            ...materializedHeaders,
                                            ...(credentialHeader
                                                ? {
                                                    [credentialHeader.name]:
                                                        credentialHeader.value,
                                                }
                                                : {}),
                                        }),
                                        ...(currentCredential?.isCurrent
                                            ? {
                                                isCurrent:
                                                    currentCredential.isCurrent,
                                            }
                                            : {}),
                                    });
                                }
                                : undefined;
                        const nativeLifecycle = normalizedSpec.mode.kind === 'native'
                            ? await input.resolveNativeLifecycle?.(scope, normalizedSpec.mode.instance, { exec, launch: normalizedSpec.mode.launch })
                            : undefined;
                        assertScopeCurrent(scope);
                        if (normalizedSpec.mode.kind === 'native' && !nativeLifecycle) {
                            throw managedServiceUnavailable('native_lifecycle_unavailable', 'Declared native service lifecycle is unavailable', serviceIdentity);
                        }
                        const handle = await processSupervisor.supervise(
                            translateSpec(
                                normalizedSpec,
                                materialized,
                                requestAuth,
                                staticClientCredential,
                                resolveCurrentHealthHeaders,
                                nativeLifecycle ?? undefined,
                                sharedConsumers !== undefined,
                            ),
                            {
                                signal: establishmentSignals.signal,
                                ...(runnerSupervision ? { runnerSupervision } : {}),
                                registerEstablishmentCleanup(cleanup) {
                                    entry.establishmentCleanup = cleanup;
                                    const custody = Object.freeze({
                                        release() {
                                            if (
                                                entry.establishmentCleanup
                                                === cleanup
                                            ) {
                                                entry.establishmentCleanup =
                                                    null;
                                            }
                                        },
                                    });
                                    return custody;
                                },
                            },
                        );
                        entry.processHandle = handle;
                        entry.readProcessSnapshot = () => handle.snapshot();
                        observeServiceProcess(entry, handle);
                        entry.establishmentCleanup = null;
                        if (
                            entry.establishmentAbort.signal.aborted
                            || !scope.isOccurrenceCurrent()
                            || (context.managedProvider
                                && !readsCurrent(
                                    context.managedProvider.isCurrent,
                                ))
                            || (requestAuth
                                && !readsCurrent(requestAuth.isCurrent))
                        ) {
                            await releaseEntryProcessHandle(entry, true);
                            await materialized.dispose();
                            throw managedServiceUnavailable('invocation_changed', 'Managed-service invocation authority changed during establishment', serviceIdentity);
                        }
                        if (materialized.isInvalidated()) {
                            await releaseEntryProcessHandle(entry, true);
                            await materialized.dispose();
                            throw managedServiceUnavailable('credentials_changed', 'Managed-service credentials changed during establishment', serviceIdentity);
                        }
                        const cleanupCredentials = materialized.dispose;
                        const requestHeaders = materialized.requestHeaders;
                        const requestFromExactHandle = async (
                            request: ManagedServiceRequest,
                            lifetimeSignal: AbortSignal,
                            stopSignal: AbortSignal,
                        ): Promise<ManagedServiceResponse> => {
                            if (establishedMaterialization.isInvalidated()) {
                                return requestUnavailable('Managed-service credentials changed');
                            }
                            const normalized = normalizeManagedServiceRequest(
                                request,
                            );
                            const endpoint =
                                readHealthyServiceProcessEndpoint(handle);
                            if (!endpoint) {
                                return requestUnavailable(
                                    'Managed-service endpoint is unavailable',
                                );
                            }
                            const isCurrent = (): boolean => {
                                const current =
                                    readHealthyServiceProcessEndpoint(handle);
                                return !lifetimeSignal.aborted
                                    && !scope.signal?.aborted
                                    && readsCurrent(
                                        scope.isOccurrenceCurrent,
                                    )
                                    && (
                                        !context.managedProvider
                                        || readsCurrent(
                                            context.managedProvider.isCurrent,
                                        )
                                    )
                                    && (
                                        !requestAuth
                                        || readsCurrent(requestAuth.isCurrent)
                                    )
                                    && current !== null
                                    && current.instanceId
                                        === endpoint.instanceId
                                    && current.startedAtMs
                                        === endpoint.startedAtMs
                                    && current.baseUrl.toString()
                                        === endpoint.baseUrl.toString();
                            };
                            if (!isCurrent()) {
                                return requestUnavailable(
                                    'Managed-service endpoint is unavailable',
                                );
                            }
                            const providerHeaders = context.managedProvider
                                ? await requestHeaders('provider')
                                : Object.freeze({});
                            if (!isCurrent()) {
                                return requestUnavailable(
                                    'Managed-service endpoint is unavailable',
                                );
                            }
                            let requestCredential = staticClientCredential;
                            let requestCredentialCurrentness:
                                | DeclaredPluginSecretReadResult['isCurrent']
                                | undefined;
                            if (resolveCurrentDeclaredClientCredential) {
                                const credentialSignals = composeAbortSignals([
                                    lifetimeSignal,
                                    scope.signal,
                                    normalized.signal,
                                ]);
                                try {
                                    const currentCredential =
                                        await resolveCurrentDeclaredClientCredential(
                                            credentialSignals.signal,
                                        );
                                    requestCredential =
                                        currentCredential.credential;
                                    requestCredentialCurrentness =
                                        currentCredential.isCurrent;
                                } finally {
                                    credentialSignals.cleanup();
                                }
                            }
                            if (!isCurrent()) {
                                return requestUnavailable(
                                    'Managed-service endpoint is unavailable',
                                );
                            }
                            const injectedHeaders: Record<string, string> = {
                                ...providerHeaders,
                            };
                            if (requestCredential?.httpHeader) {
                                injectedHeaders[
                                    requestCredential.httpHeader.name
                                ] = requestCredential.httpHeader.value;
                            }
                            const headers = mergeManagedServiceRequestHeaders(
                                normalized.headers,
                                injectedHeaders,
                            );
                            const target = resolveManagedServiceRequestTarget(
                                endpoint.baseUrl,
                                normalized.pathAndQuery,
                            );
                            const requestBody = normalized.body === undefined
                                ? undefined
                                : Uint8Array.from(normalized.body);
                            return await executeManagedServiceFetch({
                                fetch: hostFetch,
                                privateCredentialHeaderNames: new Set(Object.keys(injectedHeaders).map(name => name.toLowerCase())),
                                target,
                                init: {
                                    method: normalized.method,
                                    headers,
                                    ...(requestBody
                                        ? { body: requestBody }
                                        : {}),
                                },
                                signals: [
                                    lifetimeSignal,
                                    scope.signal,
                                    normalized.signal,
                                ],
                                ...(normalized.signal
                                    ? { callerSignal: normalized.signal }
                                    : {}),
                                timeoutMs: normalized.timeoutMs,
                                interactive: normalized.interactive,
                                stopSignal,
                                isCurrent,
                                ...(requestCredentialCurrentness
                                    ? {
                                        isDispatchCurrent:
                                            requestCredentialCurrentness,
                                    }
                                    : {}),
                            });
                        };
                        const wrapped = wrapHandle(
                            handle,
                            cleanupCredentials,
                            Object.freeze({
                                status: normalizedSpec.mode.kind !== 'attach'
                                    ? 'stopped'
                                    : 'detached',
                            }),
                            normalizedSpec.startupTimeoutMs,
                            requestFromExactHandle,
                            scope.signal,
                            () => {
                                entry.terminal = true;
                                const operation =
                                    explicitStartOperationForScope(scope);
                                if (operation) operation.terminal = true;
                            },
                            () => {
                                removeSemanticEntry(entry);
                                const operation =
                                    explicitStartOperationForScope(scope);
                                if (
                                    operation?.terminal
                                    && managedServiceEntriesForExplicitStartOperation(
                                        operation,
                                    ).length === 0
                                ) {
                                    void retireExplicitStartOperation(operation).catch(() => undefined);
                                }
                            },
                        );
                        clientEnvironmentByService.set(
                            wrapped,
                            async (environmentKey, signal) => {
                                assertCanonicalName(environmentKey, 'environment');
                                if (
                                    signal?.aborted
                                    || entry.terminal
                                    || !readsCurrent(scope.isOccurrenceCurrent)
                                ) {
                                    throw managedServiceUnavailable('client_environment_unavailable', 'Managed-service client environment is unavailable', serviceIdentity);
                                }
                                if (clientAccess.kind === 'none') {
                                    return Object.freeze({});
                                }
                                const current = resolveCurrentDeclaredClientCredential
                                    ? await resolveCurrentDeclaredClientCredential(signal)
                                    : null;
                                const value = current?.environmentValue
                                    ?? staticClientCredential?.environment?.value;
                                if (
                                    !value
                                    || current?.isCurrent
                                        && !await current.isCurrent(signal)
                                    || signal?.aborted
                                    || entry.terminal
                                    || !readsCurrent(scope.isOccurrenceCurrent)
                                ) {
                                    throw managedServiceUnavailable('client_environment_unavailable', 'Managed-service client environment is unavailable', serviceIdentity);
                                }
                                return Object.freeze({ [environmentKey]: value });
                            },
                        );
                        if (context.managedProvider) {
                            endpointAccessByService.set(
                                wrapped,
                                Object.freeze({
                                    scope,
                                    binding: context.managedProvider,
                                    clientAccess,
                                    credential: staticClientCredential,
                                    ...(handle.reportRequestOutage ? { reportRequestOutage: handle.reportRequestOutage } : {}),
                                    requestHeaders:
                                        materialized.requestHeaders,
                                }),
                            );
                        }
                        materialized = null;
                        entry.processHandle = null;
                        entry.credentialCleanup = null;
                        if (normalizedSpec.mode.kind === 'native') entry.nativeHandle = wrapped;
                        return wrapped;
                    } catch (error) {
                        try {
                            await releaseEntryCredentialCleanup(entry);
                        } catch (cleanupError) {
                            throw managedServiceCleanupAggregate(
                                [
                                    error,
                                    cleanupError,
                                ],
                                'Managed-service establishment and credential cleanup failed',
                                error,
                            );
                        }
                        throw error;
                    } finally {
                        establishmentSignals.cleanup();
                    }
                })().finally(() => {
                    entry.establishmentSettled = true;
                    notifyActivity();
                    invalidateProcessLaunchDiscovery();
                }).catch((error) => {
                    entry.terminal = true;
                    if (
                        entry.processHandle === null
                        && entry.establishmentCleanup === null
                        && entry.credentialCleanup === null
                    ) {
                        removeSemanticEntry(entry);
                    }
                    if (error instanceof AggregateError) {
                        throw managedServiceCleanupAggregate(
                            [error],
                            'Managed-service establishment cleanup failed',
                            error,
                        );
                    }
                    return translateError(error);
                });
                semanticEntries.set(entryKey, entry);
                notifyActivity();
                return sharedConsumers
                    ? await acquireSharedConsumer(entry, suppliedScope, suppliedBindingContext, options?.signal)
                    : await waitForManagedServiceEstablishment(entry, options?.signal);
            },
        } satisfies ManagedServices);
        return services;
    };
    const projectEntries = () => [...semanticEntries.values()]
        .filter(isProjectManagedServiceSemanticEntry);
    const findEnvironmentServiceEntry = (serverId: string, identity: MachineServiceIdentityV1) => {
        if (identity.kind !== 'deployment') return null;
        const entry = semanticEntries.get(JSON.stringify(['environment-service', serverId, identity.machineId,
            identity.environmentInstanceId, identity.composeService]));
        if (!entry || !isManagedServiceSemanticEntry(entry) || entry.authority !== 'project'
            || entry.project.kind !== 'environment' || !entry.project.identity
            || entry.project.identity.environmentId !== identity.environmentId
            || entry.project.identity.serviceId !== identity.serviceId) return null;
        return entry;
    };
    function restoreProjectServices(): Promise<void> {
        return projectServiceRestoration ??= (async () => {
            const records = await projectServiceRecovery.read();
            await Promise.all(records.map(async record => {
                const process = await input.processSupervisorHost.restoreProjectProcess(record.process);
                await establishProject({ kind: 'workspace', workspace: record.workspace, declaration: record.declaration,
                    requester: record.requester, cwd: record.cwd, specIdentity: record.specIdentity,
                    serviceId: record.process.snapshot.id, ...(record.execution ? { execution: record.execution } : {}),
                    ...(record.interactive ? { interactive: true as const } : {}),
                    ...(record.portSource ? { portSource: record.portSource } : {}),
                    isCurrent: () => true,
                    // Re-adoption has no launch authority, executable or credential lease.
                    authorizeLaunch: async () => { throw managedServiceUnavailable('recovered_service_has_no_launch_authorization', 'Recovered service cannot replay Start', { serviceId: record.process.snapshot.id }); },
                    processSpec: { mode: { kind: 'managedSpawn', ...(record.endpointNone ? { endpointNone: true } : {}) } },
                }, process, record.daemonBoundEnvironment);
            }));
        })();
    }
    function listProjectServices(): readonly ProjectManagedServiceHandle[];
    function listProjectServices(options: Readonly<{ requireComplete: true; workspaceRoot?: string }>): Promise<readonly ProjectManagedServiceHandle[]>;
    function listProjectServices(options?: Readonly<{ requireComplete: true; workspaceRoot?: string }>):
        readonly ProjectManagedServiceHandle[] | Promise<readonly ProjectManagedServiceHandle[]> {
        const listed = (entries: ReturnType<typeof projectEntries>) => Object.freeze(entries.flatMap(entry => entry.project.handle ?? entry.project.starting ?? []));
        if (!options) return listed(projectEntries());
        return (async () => {
            await restoreProjectServices();
            for (;;) {
                const matching = projectEntries().filter(entry => !options.workspaceRoot
                    || entry.project.kind === 'workspace' && isWorkspacePathWithin(options.workspaceRoot, entry.project.cwd));
                if (retainedHostRetirementStarted || matching.some(entry => !readsCurrent(entry.scope.isOccurrenceCurrent)
                    || (entry.project.handle ? !entry.project.handle.isCurrent()
                        : entry.establishmentSettled || entry.terminal || entry.establishmentAbort.signal.aborted))) {
                    throw managedServiceUnavailable('project_native_custody_unsettled', 'Project service native custody is unsettled');
                }
                const establishing = matching.filter(entry => !entry.project.handle && !entry.project.starting);
                if (!establishing.length) return listed(matching);
                // A complete native read joins the lifecycle until its program exists. After that the
                // service is known to be starting, and one that never gets ready must not hold back the others.
                // Do not turn an in-flight Start/Move into a cached Machine failure. Re-read
                // after publication: another declaration may have entered while we waited.
                await Promise.all(establishing.map(entry => entry.establishment.catch(error => {
                    // A failed starter can settle real custody and publish its failed
                    // attempt while still rejecting the caller's Start operation.
                    if (!entry.project.handle) throw error;
                })));
            }
        })();
    }
    async function isWorkspaceStopped(rootPath: string): Promise<boolean> {
        const handles = await listProjectServices({ requireComplete: true });
        const inventory = await activity.read();
        if (inventory.coverage !== 'complete') throw managedServiceUnavailable('project_custody_inventory_incomplete', 'Project service custody is unavailable');
        for (const handle of handles) {
            if (handle.kind !== 'workspace' || !inventory.items.some(item => item.ownerRef === handle.instanceId && item.state !== 'settled')) continue;
            for (const root of [handle.workspace.rootPath, handle.cwd]) {
                // A retained registration remains meaningful after external deletion.
                const physical = await realpath(root).catch((error: unknown) => {
                    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return root;
                    throw error;
                });
                if (isCanonicalAbsolutePathInsideRoot(rootPath, physical)) return false;
            }
        }
        return true;
    }
    function superviseProject(request: WorkspaceProjectManagedServiceSupervisionInput): Promise<WorkspaceProjectManagedServiceHandle>;
    function superviseProject(request: EnvironmentProjectManagedServiceSupervisionInput): Promise<EnvironmentProjectManagedServiceHandle>;
    function superviseProject(request: ProjectManagedServiceSupervisionInput): Promise<ProjectManagedServiceHandle>;
    async function superviseProject(
        request: ProjectManagedServiceSupervisionInput,
    ): Promise<ProjectManagedServiceHandle> {
        // Owners without retained daemon state keep synchronous preparation publication.
        if (input.projectServiceStateDirectory !== undefined) await restoreProjectServices();
        return establishProject(request);
    }
    async function establishProject(
        request: ProjectServiceEstablishmentInput,
        restoredProcess?: ManagedServiceProcessHandle,
        /** The record's own fact: this process was launched through listeners the previous daemon held. */
        recoveredDaemonBoundEnvironment?: true,
    ): Promise<ProjectManagedServiceHandle> {
        let observationTransferred = false;
        const releaseObservation = createObservationRelease(async () => {
            if (request.kind === 'environment') await request.releaseObservation();
        });
        const retireAdoptedObservations = async (nativeInstances: readonly ManagedServiceNativeInstanceV1[] | undefined): Promise<void> => {
            if (request.kind !== 'environment' || !nativeInstances?.length) return;
            const transferred = new Set(nativeInstances.map(machineServiceNativeIdentityKeyV1));
            const retained = [...semanticEntries.values()].flatMap(entry => {
                if (!isManagedServiceSemanticEntry(entry) || entry.authority !== 'machine'
                    || entry.machine.serverId !== request.serverId || entry.machine.machineId !== request.machineId
                    || transferred.has(machineServiceNativeIdentityKeyV1(entry.machine.instance))) return [];
                return [entry.machine.watch];
            });
            await machineServices.retireMachineServices({ serverId: request.serverId, machineId: request.machineId,
                retainWatches: retained });
        };
        try {
        const serviceIdentity = { serviceId: request.serviceId };
        const assertAcceptingProjectSupervision = (): void => {
            if (retainedHostRetirementStarted) {
                throw managedServiceUnavailable('owner_retired', 'Project service custody owner is retired', serviceIdentity);
            }
        };
        assertAcceptingProjectSupervision();
        if (request.signal?.aborted) {
            return fail('plugin_operation_aborted', 'Project service supervision was aborted');
        }
        if (input.processSupervisorHost.custodyOwner !== 'daemon') {
            throw managedServiceUnavailable('project_custody_unavailable', 'Project services require daemon custody', serviceIdentity);
        }
        if (!readsCurrent(request.isCurrent)) {
            throw managedServiceUnavailable('project_admission_not_current', 'Current Project service admission is unavailable', serviceIdentity);
        }
        let witness: ProjectManagedServiceWitness;
        let identity: MachineDeploymentServiceIdentityV1 | undefined;
        let entryKey: string;
        if (!request.specIdentity.trim()) throw managedServiceUnavailable('project_effect_identity_missing', 'Project service effect identity is unavailable', serviceIdentity);
        if (request.kind === 'environment') {
            await request.release.assertCurrent();
            identity = Object.freeze(MachineDeploymentServiceIdentityV1Schema.parse({ kind: 'deployment', machineId: request.machineId,
                environmentId: request.environmentId, environmentInstanceId: request.environmentInstanceId,
                composeService: request.composeService, serviceId: request.serviceId }));
            if (!request.serverId.trim() || !isAbsolute(request.release.rootPath)
                || request.release.environmentId !== identity.environmentId
                || request.release.environmentInstanceId !== identity.environmentInstanceId
                || request.release.deploymentId !== request.deploymentId || request.release.machineId !== identity.machineId
                || request.processSpec.mode.kind !== 'native' || !request.processSpec.mode.builtinLifecycle) {
                throw managedServiceUnavailable('environment_release_mismatch', 'Environment service provenance does not match its admitted release', serviceIdentity);
            }
            witness = Object.freeze({ kind: 'environment', serverId: request.serverId, machineId: identity.machineId,
                environmentId: identity.environmentId, environmentInstanceId: identity.environmentInstanceId,
                deploymentId: request.deploymentId, release: request.release, composeService: identity.composeService, serviceId: identity.serviceId,
                ...(request.appliedServiceExports ? { appliedServiceExports: structuredClone(request.appliedServiceExports) } : {}) });
            entryKey = JSON.stringify(['environment-service', request.serverId, identity.machineId, identity.environmentInstanceId, identity.composeService]);
        } else {
            const workspace = Object.freeze(WorkspaceRefV1Schema.parse(request.workspace));
            const declaration = Object.freeze(ProjectServiceDeclarationRefV1Schema.parse(request.declaration));
            const requester = Object.freeze(RequesterWorkAttributionV1Schema.parse(request.requester));
            if (!isAbsolute(request.cwd) || declaration.workspaceRefId !== workspace.id
                || requester.serverId !== workspace.serverId || !matchesRequesterMachine(workspace, requester) || !request.serviceId.trim()) {
                throw managedServiceUnavailable('project_workspace_mismatch', 'Project service provenance does not match its admitted Workspace', serviceIdentity);
            }
            witness = Object.freeze({ kind: 'workspace', workspace, declaration, requester, cwd: request.cwd,
                serviceId: request.serviceId, ...(request.execution ? { execution: request.execution } : {}),
                ...(request.interactive ? { interactive: true as const } : {}),
                ...(request.portSource ? { portSource: request.portSource } : {}),
                ...(request.nativeTool ? { nativeTool: request.nativeTool } : {}) });
            entryKey = JSON.stringify(['project-service', workspace.serverId, workspace.machineId, workspace.id, declaration, request.cwd]);
        }
        const existing = semanticEntries.get(entryKey);
        if (existing) {
            if (
                !isProjectManagedServiceSemanticEntry(existing)
            ) {
                return fail('plugin_managed_service_spec_conflict', 'A different reviewed service effect owns this Project declaration');
            }
            const joinsLiveObservation = request.kind === 'environment' && request.recovery === true;
            if (existing.terminal || existing.establishmentAbort.signal.aborted
                || request.kind === 'environment' && !joinsLiveObservation && existing.specIdentity !== request.specIdentity) {
                await retireEntry(existing);
                observationTransferred = true;
                return await establishProject(request, restoredProcess);
            }
            if (!joinsLiveObservation && existing.specIdentity !== request.specIdentity) {
                return fail('plugin_managed_service_spec_conflict', 'A different reviewed service effect owns this Project declaration');
            }
            if (request.kind === 'environment' && existing.observationRelease === request.releaseObservation) observationTransferred = true;
            await waitForManagedServiceEstablishment(existing, request.signal);
            if (!existing.project.handle || !readsCurrent(request.isCurrent)) {
                throw managedServiceUnavailable('project_admission_changed', 'Project service admission changed', serviceIdentity);
            }
            if (request.kind === 'workspace' && request.restoreEnvironment) {
                await existing.project.restoreEnvironment?.(request.restoreEnvironment);
            }
            if (request.kind === 'environment' && existing.observationRelease !== request.releaseObservation) await releaseObservation();
            await retireAdoptedObservations(existing.nativeInstances);
            return existing.project.handle;
        }
        let homeServerIdentityId: string | null = null;
        const lifetime = new AbortController();
        const isCurrent = (): boolean => (
            !lifetime.signal.aborted && readsCurrent(request.isCurrent)
        );
        const scope: ProjectManagedServicesScope = {
            signal: lifetime.signal,
            isOccurrenceCurrent: isCurrent,
        };
        const entry: ManagedServiceSemanticEntry & { authority: 'project' } = {
            kind: 'service',
            authority: 'project',
            effectiveOwnerKey: entryKey,
            lifecycle: {
                kind: 'project',
                identity: entryKey,
                retainedAcrossOrdinaryGenerationRetirement: false,
            },
            scope,
            specIdentity: request.specIdentity,
            project: { ...witness, ...(identity ? { identity } : {}), handle: null },
            get nativeInstances() {
                return request.nativeInstances ?? (request.processSpec.mode.kind === 'native'
                    ? request.processSpec.mode.builtinLifecycle?.nativeInstances?.() : undefined);
            },
            nativeServiceId: request.serviceId,
            establishmentAbort: lifetime,
            establishment: Promise.resolve(null as never),
            establishmentSettled: false,
            waiterCount: 0,
            terminal: false,
            processHandle: null,
            readProcessSnapshot: null,
            establishmentCleanup: null,
            credentialCleanup: null,
            retirement: null,
            ...(request.kind === 'environment' ? { observationRelease: request.releaseObservation,
                readNativeLogRedactionLease: request.processSpec.mode.builtinLifecycle.readLogRedactionLease } : {}),
        };
        const assertCurrent = (): void => {
            assertAcceptingProjectSupervision();
            if (!isCurrent()) {
                throw managedServiceUnavailable('project_admission_changed', 'Project service admission changed', serviceIdentity);
            }
        };
        /** An occurrence that isn't established: still starting, or ended before it ever was. */
        const unestablishedHandle = (instanceId: string, read: () => ManagedServiceSnapshot,
            lifecycle: Pick<ManagedServiceHandle, 'waitUntilHealthy' | 'request' | 'stop' | 'dispose'>): ProjectManagedServiceHandle => Object.freeze({
            ...witness, homeServerIdentityId,
            lifecyclePurpose: witness.kind === 'environment' ? 'deployment' : 'development',
            actionScope: witness.kind === 'environment' ? { kind: 'environment', environmentId: witness.environmentId }
                : { kind: 'machine', machineId: witness.workspace.machineId },
            ...(identity ? { identity } : {}), instanceId,
            endpointKind: request.processSpec.mode.kind === 'native' ? 'native'
                : request.processSpec.mode.endpointNone ? 'none' : 'http',
            retirementSignal: lifetime.signal, isCurrent, snapshot: read,
            isServing: () => false,
            inspectCurrentOccurrence: async () => read(),
            observe(listener: Parameters<ManagedServiceHandle['observe']>[0]) {
                listener(read());
                return { dispose() {} };
            },
            observeHealth(listener: (snapshot: ManagedServiceProcessHealthSnapshot) => void) {
                const current = read();
                listener(Object.freeze({ state: current.state,
                    ...(current.readiness ? { readiness: current.readiness } : {}),
                    ...(current.nativePhase ? { nativePhase: current.nativePhase } : {}) }));
                return { dispose() {} };
            },
            readLogs: async () => ({ kind: 'unavailable' as const, reason: 'admission_unavailable' as const }),
            ...lifecycle,
        } satisfies ProjectManagedServiceHandle);
        // The owner retains establishment when its caller stops waiting. From
        // this point only that establishment/supervisor releases observation IO.
        observationTransferred = true;
        entry.establishment = (async () => {
            homeServerIdentityId = await resolveServerProfileHomeIdentityId(witness.kind === 'workspace' ? witness.workspace.serverId : witness.serverId);
            assertCurrent();
            const commonSpec = {
                id: request.serviceId,
                startupTimeoutMs: request.processSpec.startupTimeoutMs,
                ...(request.processSpec.healthCheck ? { healthCheck: request.processSpec.healthCheck } : {}),
                watchdog: request.processSpec.watchdog ?? {
                    intervalMs: MANAGED_SERVICE_NUMERIC_CONTRACT.healthIntervalMs.defaultValue,
                    missedIntervals: MANAGED_SERVICE_NUMERIC_CONTRACT.consecutiveFailures.defaultValue,
                },
            };
            let processSpec: ManagedServiceProcessSpec;
            if (request.kind === 'environment') {
                processSpec = { ...commonSpec, mode: { ...request.processSpec.mode, observationOnly: true, releaseObservation } };
            } else {
                const launchSpec = { ...commonSpec,
                    authorizeLaunch: async (launchInput: Parameters<ProjectManagedServiceLaunchAuthorizer>[0]) => {
                        assertCurrent();
                        const authorized = await request.authorizeLaunch(launchInput);
                        try {
                            assertCurrent();
                        } catch (error) {
                            await authorized.release();
                            throw error;
                        }
                        return authorized;
                    } };
                processSpec = request.processSpec.mode.kind === 'native'
                    ? { ...launchSpec, mode: request.processSpec.mode }
                    : { ...launchSpec, mode: request.processSpec.mode, ...(request.processSpec.interactiveTerminal
                        ? { interactiveTerminal: request.processSpec.interactiveTerminal } : {}) };
            }
            const process = restoredProcess ?? await input.processSupervisorHost.bind({
                kind: 'project',
                ...(witness.kind === 'workspace' ? { projectRoot: witness.workspace.rootPath } : {}),
                isOccurrenceCurrent: isCurrent,
            }).supervise(processSpec, {
                signal: lifetime.signal,
                registerEstablishmentCleanup(cleanup, observation) {
                    entry.establishmentCleanup = cleanup;
                    entry.readProcessSnapshot = observation.snapshot;
                    entry.readAcquiredCustody = observation.hasAcquiredCustody;
                    if (witness.kind === 'workspace') observation.observe(snapshot => {
                        if (entry.project.starting || snapshot.pid === null) return;
                        const end = async (): Promise<void> => {
                            // Established meanwhile: that handle owns the same process now.
                            if (entry.project.handle) await entry.project.handle.dispose();
                            else await retireEntry(entry);
                        };
                        entry.project.starting = unestablishedHandle(snapshot.instanceId, () => translateSnapshot(observation.snapshot()), {
                            waitUntilHealthy: async options => (await entry.establishment).waitUntilHealthy(options),
                            request: async rawRequest => (await entry.establishment).request(rawRequest),
                            async stop(options) {
                                if (entry.project.handle) return entry.project.handle.stop(options);
                                await end();
                                return { status: 'stopped' as const };
                            },
                            dispose: end,
                        });
                        notifyActivity();
                        invalidateProcessLaunchDiscovery();
                    });
                    return Object.freeze({
                        release() {
                            if (entry.establishmentCleanup === cleanup) {
                                entry.establishmentCleanup = null;
                            }
                        },
                    });
                },
            });
            entry.processHandle = process;
            entry.readProcessSnapshot = () => process.snapshot();
            observeServiceProcess(entry, process);
            entry.establishmentCleanup = null;
            try {
                assertCurrent();
            } catch (error) {
                await releaseEntryProcessHandle(entry, true);
                throw error;
            }
            let failedSnapshot: ManagedServiceSnapshot | undefined;
            const retainStoppedProcess = witness.kind === 'workspace' && request.processSpec.mode.kind === 'managedSpawn'
                && (input.projectServiceStateDirectory !== undefined || witness.interactive === true);
            const clearFailedAttempt = () => {
                if (!failedSnapshot) return;
                failedSnapshot = undefined;
                if (retainStoppedProcess) {
                    publishServiceRow(entry);
                    notifyActivity();
                    return;
                }
                lifetime.abort('Project service custody settled');
                removeSemanticEntry(entry);
            };
            let restoredEnvironment: Promise<void> | undefined;
            let releaseRestoredEnvironment: (() => Promise<void>) | undefined;
            if (restoredProcess && witness.kind === 'workspace') {
                entry.project.restoreEnvironment = async prepare => {
                    // Share in-flight work, but let a later Start retry optional contributions
                    // that previously settled with warnings instead of rejecting.
                    restoredEnvironment ??= (async () => {
                        await releaseRestoredEnvironment?.();
                        releaseRestoredEnvironment = undefined;
                        releaseRestoredEnvironment = await prepare(lifetime.signal);
                    })().finally(() => { restoredEnvironment = undefined; });
                    await restoredEnvironment;
                };
            }
            const wrapped = wrapHandle(
                process,
                async () => { await restoredEnvironment; await releaseRestoredEnvironment?.(); },
                { status: 'stopped' },
                request.processSpec.startupTimeoutMs,
                async (rawRequest, requestLifetime, stopSignal) => {
                    const normalized = normalizeManagedServiceRequest(rawRequest);
                    const endpoint = readHealthyServiceProcessEndpoint(process);
                    if (!endpoint) {
                        return requestUnavailable('Project service endpoint is unavailable');
                    }
                    const dispatchCurrent = (): boolean => {
                        const current = readHealthyServiceProcessEndpoint(process);
                        return isCurrent()
                            && !requestLifetime.aborted
                            && current !== null
                            && current.instanceId === endpoint.instanceId
                            && current.baseUrl.toString() === endpoint.baseUrl.toString();
                    };
                    return await executeManagedServiceFetch({
                        fetch: hostFetch,
                        target: resolveManagedServiceRequestTarget(endpoint.baseUrl, normalized.pathAndQuery),
                        init: {
                            method: normalized.method,
                            headers: normalized.headers,
                            ...(normalized.body ? { body: Uint8Array.from(normalized.body) } : {}),
                        },
                        signals: [lifetime.signal, requestLifetime, normalized.signal],
                        ...(normalized.signal ? { callerSignal: normalized.signal } : {}),
                        timeoutMs: normalized.timeoutMs,
                        interactive: normalized.interactive,
                        stopSignal,
                        isCurrent: dispatchCurrent,
                    });
                },
                lifetime.signal,
                (snapshot, unexpected) => {
                    logger.infoFile('[managed-service-lifecycle]', {
                        phase: 'owner_terminal', serviceId: snapshot.instanceId, unexpected,
                    });
                    entry.terminal = true;
                    if (unexpected) {
                        failedSnapshot = Object.freeze({ ...translateSnapshot(snapshot), state: 'failed', baseUrl: null });
                    }
                },
                () => {
                    // Terminal cleanup settles custody, but a failed Project Service
                    // remains reviewable in this same declaration entry until retry/Stop.
                    if (failedSnapshot) {
                        notifyActivity();
                        invalidateProcessLaunchDiscovery();
                        return;
                    }
                    if (retainStoppedProcess) {
                        notifyActivity();
                        invalidateProcessLaunchDiscovery();
                        return;
                    }
                    lifetime.abort('Project service custody settled');
                    removeSemanticEntry(entry);
                },
                // Serving retires with the Project lifetime; admitted background
                // work stops only through the existing explicit lifecycle owner.
                false,
                witness.kind === 'environment' || retainStoppedProcess,
            );
            let dependencyFailure: ActionExecuteFailure | undefined;
            const withDependencyFailure = (snapshot: ManagedServiceSnapshot): ManagedServiceSnapshot => dependencyFailure
                ? { ...snapshot, ...retainManagedServiceDiagnostic(snapshot, { code: dependencyFailure.errorCode,
                    severity: 'error', message: 'A retained service reference is unavailable. Retry or redeploy the Environment.' }) }
                : snapshot;
            const assertAccountingCurrent = async (signal?: AbortSignal) => {
                assertCurrent(); signal?.throwIfAborted();
                if (witness.kind === 'environment') await witness.release.assertCurrent();
                signal?.throwIfAborted(); assertCurrent();
            };
            const handle = Object.freeze({
                ...wrapped,
                ...witness,
                homeServerIdentityId,
                get portSource() { return process.portSource ?? (witness.kind === 'workspace' ? witness.portSource : undefined); },
                // A recovered process keeps no launch diagnostics; the one fact its record kept is that its listeners died with the old daemon.
                get launchEnvironmentDiagnostics() {
                    return process.launchEnvironmentDiagnostics ?? (recoveredDaemonBoundEnvironment ? LAUNCH_LISTENERS_LOST_DIAGNOSTICS : undefined);
                },
                ...(process.terminalView && witness.kind === 'workspace' ? { terminalView: {
                    ...process.terminalView, workspace: { serverId: witness.workspace.serverId,
                        machineId: witness.workspace.machineId, workspaceId: witness.workspace.id, rootPath: witness.workspace.rootPath },
                } } : {}),
                nativeControlCapabilities: process.nativeControlCapabilities,
                lifecyclePurpose: witness.kind === 'environment' ? 'deployment' as const : 'development' as const,
                actionScope: witness.kind === 'environment' ? { kind: 'environment' as const, environmentId: witness.environmentId }
                    : { kind: 'machine' as const, machineId: witness.workspace.machineId },
                ...(identity ? { identity } : {}),
                ...(request.processSpec.mode.kind === 'native' && request.processSpec.mode.builtinLifecycle?.nativeContainers ? {
                    readNativeContainers() {
                        if (!isCurrent()) return null;
                        const native = request.processSpec.mode;
                        return native.kind === 'native' ? native.builtinLifecycle?.nativeContainers?.() ?? null : null;
                    },
                } : {}),
                ...(request.processSpec.mode.kind === 'native' && request.processSpec.mode.builtinLifecycle?.refreshNativeContainers ? {
                    async refreshNativeContainers(options?: Readonly<{ signal?: AbortSignal }>) {
                        if (!isCurrent()) return null;
                        const native = request.processSpec.mode;
                        return native.kind === 'native' ? (await native.builtinLifecycle?.refreshNativeContainers?.(options)) ?? null : null;
                    },
                } : {}),
                ...(request.processSpec.mode.kind === 'native' && request.processSpec.mode.builtinLifecycle?.nativeDocker ? {
                    async readNativeDocker(options?: Readonly<{ signal?: AbortSignal }>) {
                        if (!isCurrent()) throw new PluginError({ code: 'service_unavailable', message: 'The native generation is unavailable' });
                        const native = request.processSpec.mode;
                        if (native.kind !== 'native' || !native.builtinLifecycle?.nativeDocker)
                            throw new PluginError({ code: 'service_unavailable', message: 'The native generation transport is unavailable' });
                        return native.builtinLifecycle.nativeDocker(options);
                    },
                } : {}),
                ...(request.processSpec.mode.kind === 'native' && request.processSpec.mode.builtinLifecycle?.runtimeFacts ? {
                    readNativeRuntimeFacts() {
                        const native = request.processSpec.mode;
                        return isCurrent() && native.kind === 'native' && native.builtinLifecycle?.runtimeFacts
                            ? native.builtinLifecycle.runtimeFacts()
                            : { configuration: null, observedAt: null, freshness: 'unavailable' as const };
                    },
                } : {}),
                ...(request.processSpec.mode.kind === 'native' && request.processSpec.mode.builtinLifecycle?.readAccounting ? {
                    async readAccounting(options?: Readonly<{ signal?: AbortSignal }>) {
                        await assertAccountingCurrent(options?.signal);
                        const native = request.processSpec.mode;
                        if (native.kind !== 'native' || !native.builtinLifecycle?.readAccounting) return { kind: 'unavailable' as const, reason: 'unavailable' as const };
                        const result = await native.builtinLifecycle.readAccounting(options);
                        await assertAccountingCurrent(options?.signal);
                        return result;
                    },
                } : {}),
                ...(request.processSpec.mode.kind === 'native' && request.processSpec.mode.builtinLifecycle?.captureAccounting ? {
                    async captureAccounting(signal: AbortSignal) {
                        await assertAccountingCurrent(signal);
                        const native = request.processSpec.mode;
                        const capture = native.kind === 'native' ? native.builtinLifecycle?.captureAccounting?.() : null;
                        if (!capture) return null;
                        return { ...capture, assertCurrent: () => assertAccountingCurrent(signal),
                            async finish(samples: Parameters<typeof capture.finish>[0]) {
                                await assertAccountingCurrent(signal);
                                return capture.finish(samples);
                            } };
                    },
                } : {}),
                ...(witness.kind === 'environment' && request.kind === 'environment' ? {
                async withServiceShell<TTerminal>(options: Readonly<{ operation: MachineNativeEffectOperation; signal?: AbortSignal }>,
                    consume: (launch: HostAuthorizedPluginExecLaunch) => Promise<ServiceShellObservation<TTerminal>>) {
                    const native = request.processSpec.mode;
                    if (native.kind !== 'native' || !native.builtinLifecycle?.shell)
                        return fail('service_admission_unavailable', 'Service shell admission is unavailable');
                    const shell = native.builtinLifecycle.shell;
                    const signal = AbortSignal.any([lifetime.signal, ...(options.signal ? [options.signal] : []),
                        ...(options.operation.signal ? [options.operation.signal] : [])]);
                    const assertShellCurrent = async () => {
                        signal.throwIfAborted(); assertCurrent();
                        await witness.release.assertCurrent();
                        signal.throwIfAborted(); assertCurrent();
                    };
                    await assertShellCurrent();
                    return runManagedServiceNativeControl(entry, { ...request.nativeEffects,
                        operation: { ...options.operation, signal } }, context => withAdmittedServiceShellForHost({
                            context, signal, assertCurrent: assertShellCurrent,
                            launch: () => shell({ signal }),
                        }, consume), notifyActivity);
                },
                async executeServiceCommand(command: ServiceCommandV1, options: Readonly<{ operation: MachineNativeEffectOperation; signal?: AbortSignal }>) {
                    const native = request.processSpec.mode;
                    if (native.kind !== 'native' || !native.builtinLifecycle?.admitServiceCommand) return fail('service_admission_unavailable', 'Service command admission is unavailable');
                    const admit = native.builtinLifecycle.admitServiceCommand;
                    const signal = AbortSignal.any([lifetime.signal, ...(options.signal ? [options.signal] : []),
                        ...(options.operation.signal ? [options.operation.signal] : [])]);
                    const assertCommandCurrent = async () => {
                        signal.throwIfAborted(); assertCurrent();
                        await witness.release.assertCurrent();
                        signal.throwIfAborted(); assertCurrent();
                    };
                    await assertCommandCurrent();
                    return runManagedServiceNativeControl(entry, { ...request.nativeEffects,
                        operation: { ...options.operation, signal } }, async context => {
                        const admitted = await admit(command, { context, keys: request.nativeEffects.keys, signal,
                            assertCurrent: assertCommandCurrent });
                        return executeAdmittedServiceCommand(admitted);
                    }, notifyActivity);
                },
                async readNativeEffectKeys(options?: Readonly<{ signal?: AbortSignal }>) {
                    options?.signal?.throwIfAborted();
                    assertCurrent();
                    await witness.release.assertCurrent();
                    options?.signal?.throwIfAborted();
                    assertCurrent();
                    return request.nativeEffects.keys;
                },
                async controlNative(operation: 'start' | 'stop' | 'restart', options: Readonly<{ operation: MachineNativeEffectOperation;
                    admittedContext?: import('@/daemon/local/services/launch/machineNativeEffectAdmission').MachineNativeEffectContext; signal?: AbortSignal }>) {
                    assertCurrent();
                    await witness.release.assertCurrent();
                    assertCurrent();
                    if (!process.controlNative) throw managedServiceUnavailable('native_control_unsupported', 'Native service control is unsupported', { ...serviceIdentity, phase: 'managed_service.control' });
                    const signal = AbortSignal.any([lifetime.signal, ...(options.signal ? [options.signal] : []),
                        ...(options.operation.signal ? [options.operation.signal] : [])]);
                    return await runManagedServiceNativeControl(entry, { ...request.nativeEffects,
                        ...(options.admittedContext ? { admittedContext: options.admittedContext } : {}),
                        operation: { ...options.operation, signal } }, async () => {
                        assertCurrent();
                        await witness.release.assertCurrent();
                        assertCurrent();
                        return await process.controlNative!(operation, { signal });
                    }, notifyActivity);
                },
                async removeNative(options: Readonly<{ operation: MachineNativeEffectOperation; signal?: AbortSignal; stageOutput?: ProjectNativeStageOutput }>) {
                    assertCurrent();
                    await witness.release.assertCurrent();
                    const mode = request.processSpec.mode;
                    if (mode.kind !== 'native' || !mode.builtinLifecycle?.remove) return fail('deployment_generation_required', 'Exact native removal custody is unavailable');
                    const remove = mode.builtinLifecycle.remove;
                    const signal = AbortSignal.any([lifetime.signal, ...(options.signal ? [options.signal] : []),
                        ...(options.operation.signal ? [options.operation.signal] : [])]);
                    return await runManagedServiceNativeControl(entry, { ...request.nativeEffects,
                        operation: { ...options.operation, signal } }, async () => {
                        assertCurrent();
                        await witness.release.assertCurrent();
                        const removed = await remove({ signal, ...(options.stageOutput ? { stageOutput: options.stageOutput } : {}) });
                        if (removed.status !== 'stopped') return fail('native_service_control_unconfirmed', 'Exact native removal could not be confirmed');
                        await process.inspectCurrentOccurrence?.();
                        return translateSnapshot(process.snapshot());
                    }, notifyActivity);
                } } : {}),
                readDependencyFailure: () => dependencyFailure,
                reportDependencyFailure(failure: ActionExecuteFailure | null) {
                    if (!isCurrent()) return;
                    dependencyFailure = failure ?? undefined;
                    machineServiceRows.publish(handle);
                    notifyActivity();
                },
                snapshot: () => withDependencyFailure(process.snapshot().state === 'stopped' && failedSnapshot ? failedSnapshot : wrapped.snapshot()),
                readHealthSnapshot: () => process.snapshot(),
                ...(process.expectNativeStop ? { expectNativeStop: process.expectNativeStop } : {}),
                async inspectCurrentOccurrence(options?: Readonly<{ refresh?: true }>) {
                    if (!process.inspectCurrentOccurrence) throw new Error('preview_target_unresolved');
                    await process.inspectCurrentOccurrence(options);
                    // Retained native facts (for example published ports) can change without a health transition.
                    machineServiceRows.publish(handle);
                    return withDependencyFailure(wrapped.snapshot());
                },
                observe(listener: Parameters<ManagedServiceHandle['observe']>[0]) {
                    return wrapped.observe(snapshot => listener(snapshot.state === 'stopped' && failedSnapshot ? failedSnapshot : snapshot));
                },
                observeHealth(listener: (snapshot: ManagedServiceProcessHealthSnapshot) => void) {
                    if (!process.observeHealth) throw managedServiceUnavailable('health_observation_unavailable', 'Managed-service health observation is unavailable', { ...serviceIdentity, phase: 'managed_service.health' });
                    return process.observeHealth(listener);
                },
                async readLogs(options?: ManagedServiceNativeLogReadOptionsForHost) {
                    assertCurrent();
                    if (witness.kind === 'environment') await witness.release.assertCurrent();
                    assertCurrent();
                    if (!process.readNativeLogs) return { kind: 'unavailable' as const, reason: 'unsupported' as const };
                    const result = await process.readNativeLogs(options);
                    assertCurrent();
                    return result;
                },
                async watchLogs(options: Parameters<NonNullable<ManagedServiceProcessHandle['watchNativeLogs']>>[0]) {
                    assertCurrent();
                    if (witness.kind === 'environment') await witness.release.assertCurrent();
                    assertCurrent();
                    if (!process.watchNativeLogs) throw managedServiceUnavailable('native_log_follow_unsupported', 'Native log follow is unsupported', { ...serviceIdentity, phase: 'managed_service.logs' });
                    const subscription = await process.watchNativeLogs({ ...options,
                        signal: AbortSignal.any([lifetime.signal, ...(options.signal ? [options.signal] : [])]),
                        emit(result) { if (isCurrent()) options.emit(result); },
                    });
                    try { assertCurrent(); }
                    catch (error) { await subscription.dispose(); throw error; }
                    return subscription;
                },
                async stop(options?: Parameters<ManagedServiceHandle['stop']>[0]) {
                    if (witness.kind === 'environment') throw managedServiceUnavailable('environment_control_admission_required', 'Environment control requires an admitted host operation', { ...serviceIdentity, phase: 'managed_service.control' });
                    logger.infoFile('[managed-service-lifecycle]', { phase: 'owner_stop', serviceId: process.snapshot().instanceId });
                    const result = await wrapped.stop(options);
                    clearFailedAttempt();
                    return result;
                },
                async dispose() {
                    logger.infoFile('[managed-service-lifecycle]', { phase: 'owner_dispose', serviceId: process.snapshot().instanceId });
                    await wrapped.dispose();
                    clearFailedAttempt();
                },
                instanceId: process.snapshot().instanceId,
                ...(witness.kind === 'environment'
                    ? { serviceExportGeneration: createHash('sha256').update(request.specIdentity).digest('hex') }
                    : {}),
                endpointKind: request.processSpec.mode.kind === 'native' ? 'native' as const
                    : request.processSpec.mode.endpointNone ? 'none' as const : 'http' as const,
                retirementSignal: lifetime.signal,
                isCurrent,
            });
            if (!restoredProcess && retainStoppedProcess && witness.kind === 'workspace') {
                try {
                    const recovery = await input.processSupervisorHost.captureProjectProcess(process);
                    if (!recovery) return fail('plugin_managed_server_process_identity_unavailable', 'Project service process witness is unavailable');
                    await projectServiceRecovery.record({ v: 1, workspace: witness.workspace, declaration: witness.declaration,
                        requester: witness.requester, cwd: witness.cwd, specIdentity: request.specIdentity,
                        ...(request.processSpec.mode.kind === 'managedSpawn' && request.processSpec.mode.endpointNone ? { endpointNone: true } : {}),
                        ...(witness.execution ? { execution: witness.execution } : {}),
                        ...(witness.interactive ? { interactive: true as const } : {}),
                        ...(handle.kind === 'workspace' && handle.portSource ? { portSource: handle.portSource } : {}),
                        ...(process.daemonBoundEnvironment ? { daemonBoundEnvironment: true as const } : {}), process: recovery });
                } catch (error) {
                    await releaseEntryProcessHandle(entry, true);
                    throw error;
                }
            }
            entry.project.handle = handle;
            handle.retirementSignal.addEventListener('abort', () => machineServiceRows.retire(handle), { once: true });
            machineServiceRows.publish(handle);
            entry.processHandle = null;
            return handle;
        })().finally(() => {
            entry.establishmentSettled = true;
            notifyActivity();
            invalidateProcessLaunchDiscovery();
        }).catch(async (error) => {
            try { await releaseObservation(); }
            catch (cleanupError) { error = managedServiceCleanupAggregate([error, cleanupError], 'Project service observation cleanup failed'); }
            entry.terminal = true;
            if (!entry.processHandle && !entry.establishmentCleanup) {
                const snapshot = entry.readProcessSnapshot?.();
                if (snapshot?.state === 'stopped' && snapshot.diagnostics.some(item => item.severity === 'error') && isCurrent()) {
                    // Establishment rejected after acquiring and then settling real custody.
                    // Keep its actual occurrence and bounded diagnostics, never a live binding.
                    const failedSnapshot: ManagedServiceSnapshot = Object.freeze({ ...translateSnapshot(snapshot), state: 'failed', baseUrl: null });
                    const dispose = async () => {
                        lifetime.abort('Failed Project service dismissed');
                        removeSemanticEntry(entry);
                    };
                    const unavailable = async (): Promise<never> => {
                        throw managedServiceUnavailable('project_service_not_started', 'Project service start failed', serviceIdentity);
                    };
                    const failed = entry.project.handle = unestablishedHandle(snapshot.instanceId, () => failedSnapshot, {
                        waitUntilHealthy: unavailable, request: unavailable, dispose,
                        async stop() { await dispose(); return { status: 'stopped' as const }; },
                    });
                    failed.retirementSignal.addEventListener('abort', () => machineServiceRows.retire(failed), { once: true });
                    machineServiceRows.publish(failed);
                    notifyActivity();
                    invalidateProcessLaunchDiscovery();
                } else {
                    removeSemanticEntry(entry);
                }
            }
            return translateError(error);
        });
        semanticEntries.set(entryKey, entry);
        notifyActivity();
        await waitForManagedServiceEstablishment(entry, request.signal);
        if (!entry.project.handle) {
            throw managedServiceUnavailable('project_handle_unavailable', 'Project service establishment is unavailable', serviceIdentity);
        }
        await retireAdoptedObservations(entry.nativeInstances);
        return entry.project.handle;
        } catch (error) {
            if (!observationTransferred) {
                try { await releaseObservation(); }
                catch (cleanupError) { throw managedServiceCleanupAggregate([error, cleanupError], 'Project service observation cleanup failed'); }
            }
            throw error;
        }
    }
    const resolveNativeService = (instance: ManagedServiceNativeInstanceV1,
        target: Readonly<{ serverId: string; machineId: string }>): ManagedNativeServiceReference | null => {
        const identity = machineServiceNativeIdentityKeyV1(instance);
        let adopted: ManagedNativeServiceReference | null = null;
        let pending: ManagedNativeServiceReference | null = null;
        for (const entry of semanticEntries.values()) {
            if (!isManagedServiceSemanticEntry(entry) || entry.authority === 'infrastructure' || entry.terminal || entry.establishmentAbort.signal.aborted
                || !readsCurrent(entry.scope.isOccurrenceCurrent) || !entry.nativeServiceId
                || !entry.nativeInstances?.some(candidate => machineServiceNativeIdentityKeyV1(candidate) === identity)) continue;
            if (entry.authority === 'machine') {
                if (entry.machine.serverId !== target.serverId || entry.machine.machineId !== target.machineId) continue;
                adopted ??= { authority: entry.authority, serviceId: entry.nativeServiceId, handle: entry.machine.handle };
                continue;
            }
            if (entry.authority === 'project') {
                const authority = entry.project.kind === 'workspace' ? entry.project.workspace : entry.project;
                if (authority.serverId !== target.serverId || authority.machineId !== target.machineId) continue;
                const reference = { authority: entry.authority, serviceId: entry.nativeServiceId, handle: entry.project.handle } satisfies ManagedNativeServiceReference;
                if (entry.project.handle) return reference;
                pending ??= reference;
                continue;
            }
            // Plugin native captures are local to this daemon's process owner.
            return { authority: entry.authority, serviceId: entry.nativeServiceId, handle: entry.nativeHandle ?? null };
        }
        return adopted ?? pending;
    };
    const nativeObservationPorts = { entries: semanticEntries,
        supervisorHost: () => input.processSupervisorHost, isRetired: () => retainedHostRetirementStarted,
        wrapHandle, waitForEstablishment: waitForManagedServiceEstablishment, retireEntry,
        removeEntry: removeSemanticEntry, observeProcess: observeServiceProcess, notifyActivity };
    const machineServices = createMachineManagedServices({ ...nativeObservationPorts, resolveNativeService,
        publishServiceRow: machineServiceRows.publish, retireServiceRow: machineServiceRows.retire });
    const infrastructureServices = createInfrastructureManagedServices({ ...nativeObservationPorts,
        publishServiceRow: handle => machineServiceRows.publish(handle),
        retireServiceRow: handle => machineServiceRows.retire(handle) });
    const readResourceTargets = (): readonly ManagedServiceResourceTarget[] => {
        return [...semanticEntries.values()].flatMap(entry => {
            if (!isManagedServiceSemanticEntry(entry)) return [];
            const snapshot = entry.readProcessSnapshot?.();
            if (!snapshot || snapshot.pid === null || snapshot.mode === 'externalAttach') return [];
            const owner = { kind: 'service' as const, serviceId: snapshot.instanceId,
                ...(entry.authority === 'plugin' ? { pluginId: entry.pluginId,
                    ...(entry.scope.sessionId ? { sessionId: entry.scope.sessionId } : {}) }
                    : entry.authority === 'project' && entry.project.kind === 'workspace' ? { workspaceId: entry.project.workspace.id } : {}) };
            const stopHandle = entry.processHandle ?? (entry.authority === 'project' ? entry.project.handle ?? entry.project.starting : undefined);
            const capturedEstablishment = entry.establishmentSettled ? entry.establishment : undefined;
            const stop = (entry.authority === 'plugin' || entry.authority === 'project' && entry.project.kind === 'workspace') && (stopHandle || capturedEstablishment) ? async () => {
                const handle = stopHandle ?? await capturedEstablishment!;
                const result = await handle.stop();
                if (result.status !== 'stopped') {
                    if (result.status !== 'termination_incomplete') {
                        throw managedServiceUnavailable('stop_unverified', 'Managed server termination could not be verified',
                            { serviceId: snapshot.id, pluginId: entry.pluginId, retryable: true, phase: 'managed_service.stop' });
                    }
                    throw new PluginError({
                        code: 'plugin_managed_server_termination_incomplete',
                        message: 'Managed server termination could not be verified',
                        retryable: true,
                    });
                }
            } : undefined;
            const requesterWorkAttributionV1 = entry.authority === 'project'
                ? entry.project.kind === 'workspace' ? entry.project.requester : undefined
                : entry.authority === 'plugin' ? entry.scope.requesterWorkAttributionV1 : undefined;
            const root: HappierProcessRootSource = { owner, pid: snapshot.pid, ownerCreatedAtMs: snapshot.startedAtMs ?? undefined,
                live: snapshot.state !== 'stopped',
                ...(requesterWorkAttributionV1 ? { requesterWorkAttributionV1 } : {}),
                ...(entry.authority === 'project' && entry.project.kind === 'workspace' ? { workspacePath: entry.project.cwd } : {}),
                ...(stop ? { stop } : {}) };
            return [{ root, lifecyclePurpose: managedServiceLifecyclePurpose(entry), ...(entry.authority === 'project' && entry.project.kind === 'workspace' ? {
                project: { workspace: entry.project.workspace, cwd: entry.project.cwd, requester: entry.project.requester },
                wayBack: [{ label: 'start_again' as const,
                actionId: 'localServices.launcher.start' as const, input: {
                    ...buildProjectManagedServiceStartRequest(entry.project), expectedEffectDigest: entry.specIdentity,
                } }] } : {}) }];
        });
    };
    const readNativeContainerSources = (): readonly NativeContainerProcessSource[] => listProjectServices().flatMap(handle => {
        if (!handle.isCurrent() || handle.retirementSignal.aborted) return [];
        const target = handle.kind === 'environment' ? handle : handle.workspace;
        if (!target.serverId || !target.machineId) return [];
        return (handle.readNativeContainers?.() ?? []).flatMap(container => {
            if (handle.kind === 'environment' && container.service !== handle.composeService
                || !/^[a-f0-9]{64}$/u.test(container.id) || !container.pid || !Number.isSafeInteger(container.pid) || container.pid < 1) return [];
            return [{ pid: container.pid, owner: { kind: 'container' as const, serverId: target.serverId, machineId: target.machineId,
                serviceId: handle.serviceId, containerId: container.id, composeProject: container.composeProject, composeService: container.service,
                ...(handle.kind === 'environment' ? { environmentId: handle.environmentId } : {}) },
                ...(handle.kind === 'workspace' ? { requesterWorkAttributionV1: handle.requester, workspacePath: handle.cwd } : {}) }];
        });
    });
    return Object.freeze({
        activity,
        async readMachineRebootServices(request) {
            await restoreProjectServices();
            const services: Array<Readonly<{ serviceId: string;
                phase: NonNullable<ManagedServiceProcessSnapshot['nativePhase']>;
                readiness: NonNullable<ManagedServiceProcessSnapshot['readiness']> }>> = [];
            // Authority coverage, not a health or restart-policy veto.
            let coverage: 'complete' | 'unknown' = permanentRetirementStarted ? 'unknown' : 'complete';
            for (const entry of semanticEntries.values()) {
                if (!isManagedServiceSemanticEntry(entry)) { coverage = 'unknown'; continue; }
                const snapshot = entry.readProcessSnapshot?.();
                if (!entry.establishmentSettled || entry.retirement) coverage = 'unknown';
                if (entry.authority === 'plugin') { coverage = 'unknown'; continue; }
                const target = entry.authority === 'machine' ? entry.machine
                    : entry.authority === 'infrastructure' ? entry.infrastructure
                        : entry.project.kind === 'workspace' ? entry.project.workspace : entry.project;
                if (target.machineId !== request.machineId || !await isServerProfileHomeIdentity(request.serverId, target.serverId)) continue;
                const serviceId = serviceRowHandle(entry)?.serviceId;
                if (!serviceId) { coverage = 'unknown'; continue; }
                if (!snapshot) { coverage = 'unknown'; continue; }
                // Spawn/attach state is its incumbent supervisor's evidence,
                // not an inferred native process generation or health probe.
                const phase = snapshot.mode === 'native' ? snapshot.nativePhase ?? 'unknown'
                    : snapshot.state === 'running' || snapshot.state === 'healthy' || snapshot.state === 'unhealthy' ? 'running'
                    : snapshot.state === 'stopped' ? 'stopped' : 'unknown';
                const readiness = snapshot.readiness ?? (snapshot.state === 'healthy' ? 'ready'
                    : snapshot.state === 'unhealthy' ? 'not_ready' : 'not_reported');
                services.push({ serviceId, phase, readiness });
            }
            return { coverage, services };
        },
        readResourceTargets,
        readNativeContainerSources,
        readProcessRoots: () => readResourceTargets().map(target => target.root),
        readRetainedSemanticCustodyCount: () => semanticEntries.size,
        readSharedProviderGatewayRuntime(gateway) {
            if (permanentRetirementStarted) return { status: 'not_checked', reachability: 'not_checked' };
            const operationId = sharedProviderGatewayOperationId(gateway);
            const entries = [...semanticEntries.values()].filter(isPluginManagedServiceSemanticEntry)
                .filter(entry => entry.sharedConsumers && entry.scope.operationId === operationId);
            const states = entries.map(entry => entry.readProcessSnapshot?.().state);
            // Starting and failed/uncertain custody do not prove running or idle.
            const status = states.some(state => state === 'running' || state === 'healthy') ? 'running'
                : states.every(state => state === 'stopped') ? 'idle' : 'not_checked';
            return { status, reachability: 'not_checked' };
        },
        superviseProject,
        bindWorkloads: admission => bindManagedWorkloadsForHost({ listProjectServices, machineServiceRows }, admission),
        listProjectServices,
        isWorkspaceStopped,
        restoreProjectServices,
        restoreEnvironmentServices,
        machineServiceRows,
        resolveEnvironmentService(serverId, identity) {
            const handle = findEnvironmentServiceEntry(serverId, identity)?.project.handle;
            return handle?.kind === 'environment' && handle.identity
                && handle.isCurrent() && !handle.retirementSignal.aborted ? handle : null;
        },
        readEnvironmentServiceLogRedactionLease(serverId, identity, generation) {
            const entry = findEnvironmentServiceEntry(serverId, identity);
            return entry?.project.kind === 'environment' && entry.project.deploymentId === generation.deploymentId
                ? entry.readNativeLogRedactionLease?.(generation.containerIds) : undefined;
        },
        resolveSetupScriptServiceEffects(request) {
            return resolveSetupScriptServiceEffects(request, listProjectServices(), () => !retainedHostRetirementStarted);
        },
        ...machineServices,
        ...infrastructureServices,
        resolveNativeService,
        resolveProjectService(target: Extract<LocalServiceActionTargetV1, { kind: 'managed_service' }>) {
            return resolveProjectManagedService(target, listProjectServices());
        },
        async resolveMachineServiceTarget(target) {
            for (const entry of semanticEntries.values()) {
                if (!isManagedServiceSemanticEntry(entry) || (entry.authority !== 'project' && entry.authority !== 'machine')) continue;
                const handle = entry.authority === 'project' ? entry.project.handle : entry.machine.handle;
                if (!handle || handle.serviceId !== target.serviceId || (handle.kind === 'workspace' && !target.logs)) continue;
                if (handle.kind === 'environment' && !isEnvironmentProjectManagedServiceHandle(handle)) continue;
                const placement = handle.kind === 'workspace' ? handle.workspace : handle;
                if (handle.kind !== 'workspace' && (placement.machineId !== target.machineId
                    || !await isServerProfileHomeIdentity(target.serverId, placement.serverId)
                    || !handle.isCurrent() || handle.retirementSignal.aborted)) continue;
                return { handle, isMounted: () => semanticEntries.get(entry.effectiveOwnerKey) === entry
                    && serviceRowHandle(entry) === handle };
            }
            return null;
        },
        resolveProjectServiceDeclaration(targetId: string) {
            return listProjectServices().find(handle => handle.kind === 'workspace' && handle.serviceId === targetId) ?? null;
        },
        isAvailable({ occurrenceId, contributionQualifiedId }) {
            return input.resolveScope({
                occurrenceId,
                pluginId:
                    contributionQualifiedId.split('/')[0]
                    ?? '',
                contributionQualifiedId,
                isOccurrenceCurrent: () => true,
            }) !== null;
        },
        bind() {
            throw managedServiceUnavailable('invocation_exec_owner_missing', 'Managed services require the invocation exec owner');
        },
        bindWithExec(seed, exec, context) {
            const resolvedScope = input.resolveScope({
                occurrenceId: seed.occurrenceId,
                ...(seed.sourceCustody
                    ? { sourceCustody: seed.sourceCustody }
                    : {}),
                pluginId: seed.plugin.id,
                contributionQualifiedId:
                    seed.contribution.qualifiedId,
                ...(seed.session
                    ? { sessionId: seed.session.id }
                    : {}),
                signal: seed.signal,
                isOccurrenceCurrent:
                    seed.isOccurrenceCurrent,
            }, context);
            if (!resolvedScope) {
                throw managedServiceUnavailable('invocation_scope_unavailable', 'Managed-services invocation scope is unavailable', { pluginId: seed.plugin.id });
            }
            const operationId = context.managedProvider
                ?.operationClaimId?.trim()
                || seed.correlationId.trim();
            const scope = operationId
                ? Object.freeze({ ...resolvedScope, operationId })
                : resolvedScope;
            return bindScope(scope, exec, context);
        },
        async runManagedProviderExplicitStart(operationInput) {
            const acceptsOperation = () => operationInput.sharedProvider
                ? !sharedProviderRetirementStarted : !permanentRetirementStarted;
            if (!acceptsOperation()) {
                return Object.freeze({ status: 'unavailable' as const });
            }
            if (operationInput.retirementGroup && !operationInput.existingOnly) {
                const retiring = [...semanticEntries.values()].filter(
                    (entry): entry is ManagedProviderExplicitStartOperationEntry => (
                        !isManagedServiceSemanticEntry(entry) && entry.terminal
                        && entry.retirementGroup?.identity === operationInput.retirementGroup?.identity
                    ),
                );
                if (retiring.length > 0) {
                    // A later invocation may finish previously failed cleanup,
                    // but it cannot rejoin the authority being retired.
                    for (const entry of retiring) {
                        if (!entry.retirement) await retireExplicitStartOperation(entry);
                    }
                    return Object.freeze({ status: 'unavailable' as const });
                }
            }
            const operationId = operationInput.operationId.trim();
            const pluginId = operationInput.pluginId.trim();
            const contributionQualifiedId =
                operationInput.contributionQualifiedId.trim();
            const occurrenceId = operationInput.occurrenceId.trim();
            const purposeBindingsEqualityKey =
                operationInput.purposeBindingsEqualityKey.trim();
            if (
                !operationId
                || !pluginId
                || !occurrenceId
                || !purposeBindingsEqualityKey
                || !contributionQualifiedId.startsWith(
                    `${pluginId}/providers/`,
                )
            ) {
                return Object.freeze({ status: 'unavailable' as const });
            }
            if (
                operationInput.signal?.aborted
                || !readsCurrent(operationInput.isCurrent)
            ) {
                return Object.freeze({ status: 'not_current' as const });
            }
            const entryKey = managedProviderExplicitStartOperationEntryKey({
                operationId,
                pluginId,
                contributionQualifiedId,
            });
            let existing = semanticEntries.get(entryKey);
            if (existing && isManagedServiceSemanticEntry(existing)) {
                return Object.freeze({ status: 'unavailable' as const });
            }
            if (operationInput.existingOnly) {
                if (!existing || existing.terminal) return Object.freeze({ status: 'unavailable' as const });
                if (existing.occurrenceId !== occurrenceId || existing.purposeBindingsEqualityKey !== purposeBindingsEqualityKey
                    || !readsCurrent(existing.isCurrent)) return Object.freeze({ status: 'not_current' as const });
                if (existing.revalidateRetainedCurrentness && !await existing.revalidateRetainedCurrentness(operationInput.signal)) {
                    return Object.freeze({ status: 'not_current' as const });
                }
                const running = existing;
                return await joinExplicitStart(running, operationInput, value => (
                    acceptsOperation() && !running.terminal && semanticEntries.get(entryKey) === running
                    && readsCurrent(running.isCurrent) && readsCurrent(operationInput.isCurrent) && readsCurrent(value.projection.isCurrent)
                ));
            }
            const retainedServices =
                managedServiceEntriesForExplicitStartOperation({
                    operationId,
                    pluginId,
                    contributionQualifiedId,
                    occurrenceId,
                });
            if (retainedServices.some((entry) => entry.terminal)) {
                for (const retained of retainedServices) {
                    if (retained.terminal) await retireEntry(retained);
                }
                existing = semanticEntries.get(entryKey);
                if (existing && isManagedServiceSemanticEntry(existing)) {
                    return Object.freeze({ status: 'unavailable' as const });
                }
            }
            if (
                existing
                && managedServiceEntriesForExplicitStartOperation(existing)
                    .some((entry) => entry.terminal)
            ) {
                existing.terminal = true;
            }
            if (
                existing
                && existing.purposeBindingsEqualityKey
                    !== purposeBindingsEqualityKey
            ) {
                await retireExplicitStartOperation(existing);
                return Object.freeze({ status: 'not_current' as const });
            }
            // Shared physical custody has its own operation identity. Its
            // observed death cannot mark each consumer's explicit-Start entry
            // terminal through the ordinary same-scope lookup. Re-enter the
            // existing retirement/start lifecycle instead of rejoining that
            // consumer's dead endpoint. Authority is still checked above and
            // by establishment; no Agent request is retried here.
            if (existing?.sharedProvider && !existing.terminal) {
                const retained = await existing.establishment;
                if (!readsCurrent(retained.projection.isCurrent)) existing.terminal = true;
            }
            if (existing?.terminal) {
                await retireExplicitStartOperation(existing);
                existing = semanticEntries.get(entryKey);
                if (existing && isManagedServiceSemanticEntry(existing)) {
                    return Object.freeze({ status: 'unavailable' as const });
                }
            }
            if (existing) {
                if (
                    existing.occurrenceId !== occurrenceId
                    || !readsCurrent(existing.isCurrent)
                ) {
                    return Object.freeze({ status: 'not_current' as const });
                }
                const running = existing;
                const joined = await joinExplicitStart(running, operationInput, () => (
                    !running.terminal
                    && acceptsOperation()
                    && semanticEntries.get(entryKey) === running
                    && readsCurrent(operationInput.isCurrent)
                ));
                if (joined.status !== 'established' && running.terminal) await retireExplicitStartOperation(running);
                return joined;
            }

            // A terminal physical service can outlive its explicit-start
            // claim while cleanup is incomplete.  Re-admit through that
            // retained custody before invoking the caller's establishment
            // callback; otherwise a new launch attempt could race an exact
            // child whose absence has not been proven.
            const orphanedRetainedServices =
                managedServiceEntriesForExplicitStartOperation({
                    operationId,
                    pluginId,
                    contributionQualifiedId,
                    occurrenceId,
                });
            if (orphanedRetainedServices.some((entry) => !entry.terminal)) {
                return Object.freeze({ status: 'unavailable' as const });
            }
            for (const retained of orphanedRetainedServices) {
                await retireEntry(retained);
            }

            const abort = new AbortController();
            let entry!: ManagedProviderExplicitStartOperationEntry;
            let released = false;
            const release = async (): Promise<void> => {
                if (released) return;
                released = true;
                entry.terminal = true;
                abort.abort('Managed Provider explicit-start operation retired');
                // The canonical retirement owns removal once every closer
                // settles. Its projection can release this claim while an
                // earlier resource failed; keep the exact entry for retry.
                if (!entry.retirementGroup && !entry.retirement) removeSemanticEntry(entry);
            };
            entry = {
                ...(operationInput.sharedProvider ? { sharedProvider: true as const } : {}),
                kind: 'explicitStartOperation',
                operationId,
                ...(operationInput.poolOperationId ? { poolOperationId: operationInput.poolOperationId } : {}),
                joins: 0,
                replaced: false,
                pluginId,
                contributionQualifiedId,
                occurrenceId,
                purposeBindingsEqualityKey,
                isCurrent: operationInput.isCurrent,
                lifecycleKind:
                    operationInput.lifecycleKind ?? 'publicExplicitStart',
                retirementGroup: operationInput.retirementGroup,
                cleanupComplete: false,
                revalidateRetainedCurrentness:
                    operationInput.revalidateRetainedCurrentness ?? null,
                abort,
                establishment: Promise.resolve(null as never),
                terminal: false,
                retirement: null,
            };
            entry.establishment = Promise.resolve().then(async () => {
                if (
                    !acceptsOperation()
                    || entry.terminal
                    || !readsCurrent(operationInput.isCurrent)
                ) {
                    throw managedServiceUnavailable('explicit_start_authority_unavailable', 'Managed Provider explicit-start authority is unavailable', { pluginId });
                }
                return await operationInput.establish(Object.freeze({
                    signal: abort.signal,
                    release,
                }));
            }).catch((error) => {
                entry.terminal = true;
                if (!entry.retirementGroup) removeSemanticEntry(entry);
                throw error;
            });
            semanticEntries.set(entryKey, entry);
            notifyActivity();
            try {
                return await joinExplicitStart(entry, operationInput, () => (
                    acceptsOperation()
                    && !entry.terminal
                    && semanticEntries.get(entryKey) === entry
                    && readsCurrent(operationInput.isCurrent)
                ));
            } catch (error) {
                // An establishment failure still owns the external operation
                // claim until its cleanup and retirement-group acknowledgement
                // have completed. Reuse the existing retirement owner so the
                // Home-side current-operation binding is released exactly once.
                // `entry.establishment` is already settled here, so retirement
                // can safely await its rejected promise without a cycle.
                await retireExplicitStartOperation(entry);
                throw error;
            }
        },
        async retireManagedProviderExplicitStart(identity) {
            const entries = resolveExplicitStartOperations(identity);
            await Promise.all(entries.map(entry => retireExplicitStartOperation(entry)));
            return entries.length > 0;
        },
        async revalidateManagedProviderExplicitStarts(signal, selector, invalidation) {
            signal?.throwIfAborted();
            const entries = selector ? resolveExplicitStartOperations(selector) : [...semanticEntries.values()];
            const candidates = entries.filter(
                (entry): entry is ManagedProviderExplicitStartOperationEntry => (
                    !isManagedServiceSemanticEntry(entry)
                    && (entry.terminal || entry.revalidateRetainedCurrentness !== null)
                ),
            );
            const results = await Promise.all(candidates.map(async (entry) => {
                signal?.throwIfAborted();
                if (semanticEntries.get(managedProviderExplicitStartOperationEntryKey(entry)) !== entry) return false;
                // A failed closer already withdrew authority. Its exact claim
                // remains here solely for cleanup, not another currentness
                // decision or acquisition.
                if (entry.terminal) {
                    await retireExplicitStartOperation(entry);
                    return true;
                }
                let current = false;
                try {
                    const established = await entry.establishment;
                    signal?.throwIfAborted();
                    const readSignal = signal
                        ? AbortSignal.any([signal, entry.abort.signal])
                        : entry.abort.signal;
                    const retainedCurrent =
                        established.projection.isCurrent() === true
                        && await entry.revalidateRetainedCurrentness!(readSignal, invalidation) === true;
                    signal?.throwIfAborted();
                    current = retainedCurrent;
                } catch {
                    signal?.throwIfAborted();
                    // An unreadable currentness source is unknown, not
                    // authority loss. Preserve the retained operation so a
                    // later revalidation can decide it from fresh evidence.
                    return false;
                }
                if (
                    current
                    || entry.terminal
                    || semanticEntries.get(
                        managedProviderExplicitStartOperationEntryKey(entry),
                    ) !== entry
                ) return false;
                await retireExplicitStartOperation(entry);
                return true;
            }));
            return results.filter(Boolean).length;
        },
        async retireManagedProviderExplicitStarts(lifecycleKind) {
            const candidates = [...semanticEntries.values()].filter(
                (entry): entry is ManagedProviderExplicitStartOperationEntry => (
                    !isManagedServiceSemanticEntry(entry)
                    && entry.lifecycleKind === lifecycleKind
                ),
            );
            await Promise.all(candidates.map(async (entry) => {
                await retireExplicitStartOperation(entry);
            }));
            return candidates.length;
        },
        bindSessionManagedServiceRequest(requestInput) {
            const entry = resolveSessionManagedServiceEntry(requestInput);
            if (!entry) return null;
            return async (request) => {
                if (resolveSessionManagedServiceEntry(requestInput) !== entry) {
                    throw managedServiceUnavailable('service_handle_unavailable', 'Managed-service handle is unavailable');
                }
                const handle = await entry.establishment;
                if (resolveSessionManagedServiceEntry(requestInput) !== entry) {
                    throw managedServiceUnavailable('service_handle_unavailable', 'Managed-service handle is unavailable');
                }
                return await handle.request(request);
            };
        },
        async materializeSessionManagedServiceClientEnvironment(requestInput) {
            const entry = resolveSessionManagedServiceEntry(requestInput);
            if (!entry) return null;
            const service = await entry.establishment;
            if (resolveSessionManagedServiceEntry(requestInput) !== entry) return null;
            const materialize = clientEnvironmentByService.get(service);
            const environment = materialize
                ? await materialize(
                    requestInput.environmentKey,
                    requestInput.signal,
                )
                : null;
            return resolveSessionManagedServiceEntry(requestInput) === entry ? environment : null;
        },
        async projectManagedProviderEndpointAccess({
            service,
            endpoints,
            signal,
            isCurrent: isCallerCurrent,
        }): Promise<ManagedProviderEndpointAccessProjection | null> {
            const facts = endpointAccessByService.get(service);
            if (
                !facts
                || signal.aborted
                || facts.scope.signal?.aborted
                || !readsCurrent(facts.scope.isOccurrenceCurrent)
                || !readsCurrent(facts.binding.isCurrent)
                || !readsCurrent(isCallerCurrent)
            ) return null;
            let projectedEndpoint = readHealthyServiceEndpoint(service);
            if (!projectedEndpoint) {
                try {
                    await service.waitUntilHealthy({ signal });
                } catch {
                    return null;
                }
                if (
                    signal.aborted
                    || facts.scope.signal?.aborted
                    || !readsCurrent(facts.scope.isOccurrenceCurrent)
                    || !readsCurrent(facts.binding.isCurrent)
                    || !readsCurrent(isCallerCurrent)
                ) return null;
                projectedEndpoint = readHealthyServiceEndpoint(service);
            }
            if (!projectedEndpoint) return null;
            const endpointUrls = resolveManagedProviderEndpointUrls(
                projectedEndpoint.baseUrl,
                endpoints,
            );
            if (!endpointUrls) return null;
            const lifetime = new AbortController();
            let active = true;
            const readsAccessCurrent = (): boolean => {
                const currentEndpoint =
                    readHealthyServiceEndpoint(service);
                return active
                    && !lifetime.signal.aborted
                    && !signal.aborted
                    && !facts.scope.signal?.aborted
                    && readsCurrent(facts.scope.isOccurrenceCurrent)
                    && readsCurrent(facts.binding.isCurrent)
                    && readsCurrent(isCallerCurrent)
                    && currentEndpoint !== null
                    && currentEndpoint.baseUrl.toString()
                        === projectedEndpoint.baseUrl.toString()
                    && currentEndpoint.startedAtMs
                        === projectedEndpoint.startedAtMs;
            };
            const unavailable = (): never => { throw managedServiceUnavailable('provider_endpoint_unavailable', 'Managed Provider endpoint access is unavailable'); };
            const access = Object.freeze({
                endpointUrl(endpointTemplateId: string): string | null {
                    if (!readsAccessCurrent()) return null;
                    return endpointUrls.get(endpointTemplateId)?.toString()
                        ?? null;
                },
                /**
                 * The one transport for an admitted managed Provider endpoint.
                 * It resolves the trusted caller's relative request against
                 * the supervised origin, then dispatches through that exact
                 * handle so credential injection and redirect handling retain
                 * their existing owner.
                 */
                async request(
                    request: ManagedServiceRequest,
                ): Promise<ManagedServiceResponse> {
                    if (!readsAccessCurrent()) return unavailable();
                    let target: URL;
                    try {
                        target = new URL(
                            request.pathAndQuery,
                            projectedEndpoint.baseUrl,
                        );
                    } catch {
                        return unavailable();
                    }
                    if (
                        // The scheme and origin have to be the supervised
                        // endpoint's own, so an attached https server is
                        // reachable while a request still cannot leave it.
                        target.protocol !== projectedEndpoint.baseUrl.protocol
                        || target.origin !== projectedEndpoint.baseUrl.origin
                        || target.username !== ''
                        || target.password !== ''
                        || target.hash !== ''
                    ) return unavailable();
                    // The response body outlives this call frame, so the
                    // composed signal must too: `composeAbortSignals` needs a
                    // deterministic teardown this scope cannot provide.
                    const signals = [
                        lifetime.signal,
                        signal,
                        facts.scope.signal,
                        request.signal,
                    ].filter((candidate): candidate is AbortSignal => (
                        candidate !== undefined && candidate !== null
                    ));
                    return await service.request({
                        pathAndQuery: `${target.pathname}${target.search}`,
                        ...(request.method ? { method: request.method } : {}),
                        ...(request.headers ? { headers: request.headers } : {}),
                        ...(request.body ? { body: request.body } : {}),
                        timeoutMs: request.timeoutMs,
                        signal: signals.length === 1
                            ? signals[0]!
                            : AbortSignal.any(signals),
                    });
                },
            });
            let cleaned = false;
            return Object.freeze({
                access,
                ...(facts.reportRequestOutage && facts.credential?.httpHeader ? {
                    reportRequestOutage(report) {
                        const header = facts.credential?.httpHeader;
                        if (!header || !readsAccessCurrent()
                            || report.bindingProof !== proveManagedProviderRequestBinding({ [header.name]: header.value })) return false;
                        return facts.reportRequestOutage?.(report.reason) ?? false;
                    },
                } satisfies Pick<ManagedProviderEndpointAccessProjection, 'reportRequestOutage'> : {}),
                isCurrent: readsAccessCurrent,
                async cleanup() {
                    if (cleaned) return;
                    active = false;
                    lifetime.abort(
                        'Managed Provider endpoint access retired',
                    );
                    if (facts.binding.sharedGateway) await service.dispose();
                    cleaned = true;
                },
            });
        },
        async materializeManagedProviderAgentBinding({
            service,
            projection,
            endpointTemplateId,
            materialize,
        }) {
            const facts = endpointAccessByService.get(service);
            const credential = facts?.credential;
            const rawCredential = credential?.environment?.value;
            const renderedCredential = credential?.httpHeader?.value;
            const endpointUrl = projection.access.endpointUrl(
                endpointTemplateId,
            );
            if (
                !facts
                || !endpointUrl
                || !projection.isCurrent()
                || !readsCurrent(facts.scope.isOccurrenceCurrent)
                || !readsCurrent(facts.binding.isCurrent)
            ) return null;
            if (facts.clientAccess.kind === 'none') {
                const rawMaterialization = await materialize({
                    endpointUrl,
                    credentialPlaceholder: null,
                });
                if (
                    endpointAccessByService.get(service) !== facts
                    || !projection.isCurrent()
                    || !readsCurrent(facts.scope.isOccurrenceCurrent)
                    || !readsCurrent(facts.binding.isCurrent)
                ) {
                    throw managedServiceUnavailable('provider_authority_changed', 'Managed Provider authority changed during Agent materialization',
                        { pluginId: facts.scope.pluginId });
                }
                return Object.freeze({
                    materialization:
                        AgentProviderBindingMaterializationV1Schema.parse(
                            rawMaterialization,
                        ),
                    redactionValues: Object.freeze([]),
                    httpBinding: Object.freeze({ endpointUrl, headers: Object.freeze({}) }),
                    transformLaunchEnvironment: (
                        environment: Readonly<Record<string, string>>,
                    ) => environment,
                });
            }
            if (!credential || !rawCredential || !renderedCredential) {
                return null;
            }
            const credentialPlaceholder =
                `happier_runner_provider_${randomBytes(32).toString('base64url')}`;
            const renderedCredentialPlaceholder =
                renderHostClientCredential(
                    facts.clientAccess,
                    credentialPlaceholder,
                )?.httpHeader?.value;
            if (!renderedCredentialPlaceholder) return null;
            const rawMaterialization = await materialize({
                endpointUrl,
                credentialPlaceholder,
            });
            if (
                endpointAccessByService.get(service) !== facts
                || !projection.isCurrent()
                || !readsCurrent(facts.scope.isOccurrenceCurrent)
                || !readsCurrent(facts.binding.isCurrent)
            ) {
                throw managedServiceUnavailable('provider_authority_changed', 'Managed Provider authority changed during Agent materialization',
                        { pluginId: facts.scope.pluginId });
            }
            const transformer =
                createRunnerManagedProviderBindingLaunchEnvironmentTransformer({
                materialization: rawMaterialization,
                placeholder: credentialPlaceholder,
                credential: rawCredential,
                renderedPlaceholder:
                    renderedCredentialPlaceholder,
                renderedCredential,
                isCurrent: () => (
                    endpointAccessByService.get(service) === facts
                    && projection.isCurrent()
                    && readsCurrent(facts.scope.isOccurrenceCurrent)
                    && readsCurrent(facts.binding.isCurrent)
                ),
            });
            return Object.freeze({
                materialization: transformer.materialization,
                redactionValues: transformer.redactionValues,
                httpBinding: Object.freeze({ endpointUrl, headers: Object.freeze({ [credential.httpHeader!.name]: renderedCredential }) }),
                transformLaunchEnvironment: transformer.transform,
            });
        },
        async retireGeneration(occurrenceId, pluginId) {
            const retiring = [...semanticEntries.values()].filter((entry) => {
                if (isManagedServiceSemanticEntry(entry) ? entry.sharedConsumers !== undefined : entry.sharedProvider === true) return false;
                if (!isManagedServiceSemanticEntry(entry)) {
                    return entry.occurrenceId === occurrenceId
                        && entry.pluginId === pluginId;
                }
                return entry.occurrenceId === occurrenceId
                    && entry.pluginId === pluginId
                    && (
                        entry.processHandle !== null
                        || entry.establishmentCleanup !== null
                        || entry.credentialCleanup !== null
                        || !entry.lifecycle
                            .retainedAcrossOrdinaryGenerationRetirement
                    );
            });
            const results = await Promise.allSettled(
                retiring.map(retireSemanticEntry),
            );
            const failures = flattenManagedServiceCleanupFailures(
                results.flatMap((result) => result.status === 'rejected'
                    ? [result.reason]
                    : []),
            );
            if (failures.length > 0) {
                throw new AggregateError(
                    failures,
                    'Failed to retire managed services for the plugin occurrenceId',
                );
            }
        },
        async retireProjectServices() {
            retainedHostRetirementStarted = true;
            const results = await Promise.allSettled([...semanticEntries.values()].filter(isRetainedHostServiceEntry).map(retireEntry));
            const failures = flattenManagedServiceCleanupFailures(results.flatMap(result => (
                result.status === 'rejected' ? [result.reason] : []
            )));
            if (failures.length > 0) {
                throw new AggregateError(failures, 'Failed to retire Project service custody');
            }
        },
        configureHostBindings(bindings) {
            input = Object.freeze({ ...input, ...bindings });
        },
        async retireSharedProviderServices(pluginIds) {
            if (!pluginIds) sharedProviderRetirementStarted = true;
            const entries = [...semanticEntries.values()].filter(entry => (
                (isManagedServiceSemanticEntry(entry) ? entry.sharedConsumers !== undefined : entry.sharedProvider === true)
                && (!pluginIds || (entry.pluginId !== undefined && pluginIds.includes(entry.pluginId)))
            ));
            const results = await Promise.allSettled(entries.map(retireSemanticEntry));
            const failures = flattenManagedServiceCleanupFailures(results.flatMap(result => result.status === 'rejected' ? [result.reason] : []));
            if (failures.length > 0) throw new AggregateError(failures, 'Failed to retire shared Provider custody');
        },
        async dispose(options?: Readonly<{ preserveProjectServices?: boolean; preserveSharedProviderServices?: boolean }>) {
            permanentRetirementStarted = true;
            if (!options?.preserveProjectServices) retainedHostRetirementStarted = true;
            if (!options?.preserveSharedProviderServices) sharedProviderRetirementStarted = true;
            while (true) {
                // Physical service custody is the leaf authority. Retire it
                // before its explicit-start claim so two semantic entries do
                // not concurrently join and then erase the same failed
                // cleanup attempt.
                const entries = [...semanticEntries.values()].filter(entry => (
                    (!options?.preserveProjectServices || !isRetainedHostServiceEntry(entry))
                    && (!options?.preserveSharedProviderServices || !(isManagedServiceSemanticEntry(entry) ? entry.sharedConsumers !== undefined : entry.sharedProvider === true))
                ));
                if (entries.length === 0) break;
                const physical = entries.filter(
                    isManagedServiceSemanticEntry,
                );
                const retiring = physical.length > 0
                    ? physical
                    : entries;
                const results = await Promise.allSettled(
                    retiring.map(async (entry) => {
                        await retireSemanticEntry(entry);
                        removeSemanticEntry(entry);
                    }),
                );
                const failures = flattenManagedServiceCleanupFailures(
                    results.flatMap((result) => result.status === 'rejected'
                        ? [result.reason]
                        : []),
                );
                if (failures.length > 0) {
                    throw new AggregateError(
                        failures,
                        'Failed to permanently retire managed services',
                    );
                }
            }
        },
        bindScope,
    });
}
