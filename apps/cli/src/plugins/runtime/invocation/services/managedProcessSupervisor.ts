import { managedServiceUnavailable } from './managedServiceUnavailable';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { randomUUID } from 'node:crypto';
import { probeProcessGroupLiveness } from '@happier-dev/cli-common/process';
import { fetchWithCredentialRedirectRefusal, CredentialRequestRedirectError } from '@happier-dev/cli-common/homeTarget';
import { toPluginHttpRedirectFailure } from '../../fetch/redirect';
import { isAbsolute } from 'node:path';
import type { NativeDockerEngineFacts } from '@happier-dev/cli-common/machineSetup';

import type {
    ExecService,
    PluginExecSpawnRequest,
    PluginProcessHandle,
    PluginProcessResult,
} from '@happier-dev/plugin-sdk/exec';
import type {
    ManagedServiceHttpHealthResponse,
    ManagedServiceSnapshot,
    ManagedServiceNativeInstanceV1,
    ManagedServiceNativeLifecycleV1,
    ManagedServiceNativeObservationV1,
} from '@happier-dev/plugin-sdk/managed-services';
import { isPluginError, PluginError } from '@happier-dev/plugin-sdk';
import type { PluginDiagnosticData, PluginProjectNativeFailureV1 } from '@happier-dev/plugin-sdk';
import { PluginDiagnosticDataV1Schema } from '@happier-dev/protocol/daemon/pluginContributionIntrospection';
import { type MachineServiceAccountingV1, type ManagedServiceNativeLogResultV1 } from '@happier-dev/protocol';
import { readManagedServiceEndpointUrl } from '@happier-dev/protocol/plugins/managedServiceEndpointUrl';
import { armDeadlineTimer } from '@happier-dev/protocol/common/deadlineTimer';
import type { ManagedServiceEndpointHostPolicy } from '@happier-dev/protocol';

import type {
    ManagedServiceProcessDurabilityOwner,
    ManagedServiceDurableLogCapture,
} from './managedServiceDurability';
import {
    isManagedServiceHttpHealthResponse,
    MANAGED_SERVICE_NUMERIC_CONTRACT,
} from './managedServiceSpecNormalization';
import {
    installManagedProcessCustodyForHost,
    installPreauthorizedPluginExecSpawnForHost,
    spawnAuthorizedHostExecLaunchForHost,
    type HostAuthorizedPluginExecLaunch,
    type ResolvedPluginExecutable,
    type HostPreparedPluginExecLaunchAuthorizer,
} from './exec';
import {
    readSupervisedPluginProcessIdForHost,
    waitForSupervisedPluginProcessCustody,
    type SupervisedPluginProcessCustody,
} from '../../exec/processSupervisor';
import {
    createProcessCustodyHandshakePath,
    createWindowsJobCustodyName,
    formatWindowsJobCustodyStartIdentity,
    resolveProcessCustodyRuntimeExecutable,
    type ProcessCustodySpawnSpec,
} from '@/subprocess/supervision/processCustody';
import {
    type PackagedRuntimeBinaryExecutableRef,
} from '@/providers/lifecycle/resolveManagedProviderRuntimeLaunch';
import { normalizeLocalServiceScan } from '@/daemon/local/services/inventory/scanner';
import { selectManagedOwnedTreeEndpoint, type ManagedEndpointConfidence } from './managedOwnedTreeEndpoint';
import {
    reserveLoopbackPort,
    type LoopbackHost,
    type LoopbackPortReservation,
} from '@/cloud/loopbackPort';
import { readCredentialRedactionValues } from './credentialRedactionValues';
import { clonePluginPlainData } from '../../plainData';
import { sanitizeExecDiagnosticText } from '../../exec/errors';
import { createManagedServiceNativeLogs, MANAGED_SERVICE_NATIVE_LOG_PAGE_BYTES,
    type ManagedServiceNativeLogReadForHost, type ManagedServiceNativeLogReadOptionsForHost,
    type ManagedServiceNativeLogWatchForHost, type ManagedServiceNativeLogWatchOptionsForHost } from './managedServiceNativeLogs';
import { prepareCgroupProcessLaunchScope } from '@/daemon/platform/linux/linuxProcessLaunchScope';
import { configuration } from '@/configuration';
import { formatProcessOwnerTag, type ProcessOwnerRef } from '@/processes/ownerTag';
import { classifySpawnFailure, type SpawnFailureLimitsReader } from '@/processes/spawnFailure/classifySpawnFailure';
import { logger } from '@/ui/logger';
import type { ProjectServiceLaunchDiagnostics } from '@/workspaces/projectSetup/projectLaunchEnvironment';
import { isWorkspacePathWithin } from '@/daemon/local/services/inventory/provenance';
import type { LocalServiceEstablishmentFailureV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import { throwNativeServiceControlFailure, type ManagedServiceNativeControlResult } from './managedServiceNativeControl';
import type { MachineServiceNativeRuntimeFactsV1 } from '@happier-dev/protocol';
import type { AdmittedServiceExecContextV1, ServiceCommandV1 } from '@/daemon/local/services/launch/serviceCommand';
import type { MachineNativeEffectContext, MachineNativeEffectKey } from '@/daemon/local/services/launch/machineNativeEffectAdmission';
import type { ProviderRedactionLease } from '@/providers/spawn/redaction';
import { captureProcessBirthWitness, type ProcessBirthWitness } from '@/daemon/processIdentity';
import { captureManagedServiceProcessRecoveryRecord, restoreManagedServiceProcess,
    type ManagedServiceProcessRecoveryRecord } from './managedProcessRecovery';
import type { TerminalPtySessionManager, TerminalPtyProjectCustody } from '@/terminal/pty/sessions';
import type { SessionTerminalViewTargetV1 } from '@happier-dev/protocol/terminal/workspace';
import { PROCESS_OWNER_ENV_KEY } from '@/processes/ownerTag';

export type { ManagedServiceProcessRecoveryRecord } from './managedProcessRecovery';

export type ManagedServiceProcessCredential =
    | Readonly<{
        environment: { name: string; value: string };
        httpHeader?: { name: string; value: string };
    }>
    | Readonly<{
        environment?: never;
        httpHeader: { name: string; value: string };
    }>;

/**
 * Host-private headers prepared for one health-probe dispatch. The optional
 * currentness check belongs to the owner that leased the headers and is
 * evaluated immediately before this supervisor fetches.
 */
export type ManagedServiceProcessHealthHeaderLease = Readonly<{
    headers: Readonly<Record<string, string>>;
    isCurrent?(signal?: AbortSignal): Promise<boolean>;
}>;

export type ManagedServiceProcessHealthCheck =
    | Readonly<{
        kind: 'http';
        target?:
            | { kind: 'serverPath'; path: string }
            | { kind: 'url'; url: string };
        alternatives?: readonly Readonly<{
            target: Readonly<{ kind: 'serverPath'; path: string }>;
            response: ManagedServiceHttpHealthResponse;
        }>[];
        headers?: Readonly<Record<string, string>>;
        /** Host-private lease resolver. Public plugin specs cannot supply this callback. */
        resolveHeaders?: (
            signal?: AbortSignal,
        ) => Promise<ManagedServiceProcessHealthHeaderLease>;
        timeoutMs: number;
    }>
    | Readonly<{
        kind: 'command';
        executable: PluginExecSpawnRequest['executable'];
        args?: readonly string[];
        timeoutMs: number;
    }>;

type ManagedServiceProcessLaunch =
    | Readonly<{ launch: PluginExecSpawnRequest; authorizeLaunch?: never }>
    | Readonly<{ launch?: never; authorizeLaunch: ProjectManagedServiceLaunchAuthorizer }>;

/** Host-private admitted Docker evidence; reading it never performs native IO. */
export type ProjectNativeContainerObservation = Readonly<{
    id: string;
    composeProject: string;
    service: string;
    containerName?: string;
    networkNames?: readonly string[];
    nativeImageId?: string;
    /** Portable CONFIG identity proved by the activation image owner for this exact container. */
    imageConfigDigest?: string;
    /** Complete container Config/HostConfig comparison over private activation evidence. */
    configurationMatches?: boolean;
    pid?: number;
    restartCount?: number;
    restartPolicy?: Readonly<{ name: string; maximumRetryCount?: number }>;
}>;

/** Host-only borrowed transport from the admitted native generation. */
export type ProjectNativeDockerPort = Readonly<{
    engineId: string;
    engineKind?: NativeDockerEngineFacts['kind'];
    engineRootless?: NativeDockerEngineFacts['rootless'];
    /** Removes an exact container ID owned by the caller after the native loan ends. */
    removeOwnedContainer?(id: string): Promise<Readonly<{ exitCode: number }>>;
    openStream?(args: readonly string[], signal?: AbortSignal): Promise<Readonly<{
        stream: import('node:stream').Duplex; close(): Promise<void>;
    }>>;
    run(args: readonly string[], signal?: AbortSignal, inputBytes?: Uint8Array,
        options?: Readonly<{ allowTruncatedStdout?: true }>): Promise<Readonly<{
            exitCode: number; stdout: string; stderr?: string; stdoutTruncated?: boolean;
        }>>;
}>;

/** Same-capture effective structural facts, never raw interpolated config or environment. */
export type ProjectNativeRuntimeFacts = MachineServiceNativeRuntimeFactsV1;

/** Invocation-owned redacted output sink for host-native effects. */
export type ProjectNativeStageOutput = Readonly<{
    appendRedacted(stream: 'stdout' | 'stderr', chunk: Uint8Array): void;
    assertWritten(): void;
}>;

/** Builtin codecs use the same native custody owner without impersonating a plugin. */
export type ProjectNativeAccountingResult =
    | Readonly<{ kind: 'sample'; samples: ReadonlyArray<Extract<MachineServiceAccountingV1, { kind: 'sample' }>['samples'][number]> }>
    | Readonly<{ kind: 'unavailable'; reason: 'unavailable' }>;

export type ProjectBuiltinNativeLifecycle = Readonly<{
    /** `refresh` asks the engine again where a live observation would otherwise answer from its last event. */
    inspect(options?: Readonly<{ signal?: AbortSignal; refresh?: true }>): Promise<ManagedServiceNativeObservationV1>;
    admitServiceCommand?(command: ServiceCommandV1, options: Readonly<{ context: MachineNativeEffectContext;
        keys: readonly MachineNativeEffectKey[]; signal?: AbortSignal; environmentOverrides?: Readonly<Record<string, string>>;
        sensitiveValues?: readonly string[]; assertCurrent(): Promise<void> }>): Promise<AdmittedServiceExecContextV1>;
    /** Read-only native launch codec; the host retains its lease until shell-session settlement. */
    shell?(options?: Readonly<{ signal?: AbortSignal }>): Promise<HostAuthorizedPluginExecLaunch>;
    start?(options?: Readonly<{ signal?: AbortSignal }>): Promise<ManagedServiceNativeObservationV1>;
    restart?(options?: Readonly<{ signal?: AbortSignal }>): Promise<ManagedServiceNativeObservationV1>;
    stop(options?: Readonly<{ signal?: AbortSignal }>): ReturnType<ManagedServiceNativeLifecycleV1['stop']>;
    /** Host-only exact admitted generation removal; never a public service control. */
    remove?(options?: Readonly<{ signal?: AbortSignal; stageOutput?: ProjectNativeStageOutput }>): Promise<
        Exclude<Awaited<ReturnType<ManagedServiceNativeLifecycleV1['stop']>>, PluginProjectNativeFailureV1>>;
    /** Read-only removal witness; an exited retained container is still present. */
    inspectRemoval?(options?: Readonly<{ signal?: AbortSignal }>): Promise<'present' | 'absent' | 'unknown'>;
    logs?(options: ManagedServiceNativeLogReadForHost | ManagedServiceNativeLogWatchForHost): Promise<ManagedServiceNativeLogResultV1 | import('@happier-dev/plugin-sdk').Disposable>;
    /** Borrow the original generation's sanitizer without transferring its custody. */
    readLogRedactionLease?(containerIds: readonly string[]): ProviderRedactionLease | undefined;
    prepareStart?(options?: Readonly<{ signal?: AbortSignal }>): Promise<void>;
    /** Builtin native codecs retain uncertainty once their starter can create resources. */
    markStarted?(): void;
    /** Shared native push replaces this capture's watchdog for its whole lifetime. */
    observe?(listener: (observation: ManagedServiceNativeObservationV1) => void,
        options?: Readonly<{ signal?: AbortSignal }>): Promise<Readonly<{ dispose(): Promise<void> }>>;
    nativeContainers?(): readonly ProjectNativeContainerObservation[] | null;
    refreshNativeContainers?(options?: Readonly<{ signal?: AbortSignal }>): Promise<readonly ProjectNativeContainerObservation[] | null>;
    nativeDocker?(options?: Readonly<{ signal?: AbortSignal }>): Promise<ProjectNativeDockerPort>;
    /** Exact aliases from this already-admitted native capture; never performs native IO. */
    nativeInstances?(): readonly ManagedServiceNativeInstanceV1[] | undefined;
    runtimeFacts?(): ProjectNativeRuntimeFacts;
    /** One requested native batch; these metrics are not host process totals. */
    readAccounting?(options?: Readonly<{ signal?: AbortSignal }>): Promise<ProjectNativeAccountingResult>;
    captureAccounting?(): import('@/daemon/local/services/launch/nativeComposeLifecycle').NativeComposeAccountingCapture | null;
    redactedValues?: readonly string[];
}>;

export type ManagedServiceProcessSpec = Readonly<{
    id: string;
    healthCheck?: ManagedServiceProcessHealthCheck;
    watchdog: Readonly<{
        intervalMs: number;
        missedIntervals: number;
    }>;
    startupTimeoutMs?: number;
}> & (
    | Readonly<{
        mode: Readonly<{
            kind: 'managedSpawn';
            /** Lifetime/readiness is endpoint-free; endpointDetection may still observe an optional address. */
            endpointNone?: true;
            /** Request failures and process exit report liveness after readiness. */
            observeRequestOutages?: true;
            host?: string;
            port?: number;
            baseUrl?: string;
            portArgument?: string;
            portEnvironmentKey?: string;
            baseUrlEnvironmentKey?: string;
            endpointDetection?: Readonly<{
                kind: 'detectAfterLaunch';
                minimumConfidence: 'high' | 'medium' | 'low';
            }>;
            onPortCollision?: 'fail' | 'fallback';
            credential?: ManagedServiceProcessCredential;
        }>;
        durableLog?: { enabled: boolean; keepCount: number };
        interactiveTerminal?: Readonly<{ sessions: Pick<TerminalPtySessionManager, 'spawnManagedService'>;
            custody: TerminalPtyProjectCustody; terminalKey: string }>;
    }> & ManagedServiceProcessLaunch
    | Readonly<{
        mode: Readonly<{
            kind: 'native';
            instance: ManagedServiceNativeInstanceV1;
            lifecycle: ManagedServiceNativeLifecycleV1;
            builtinLifecycle?: never;
            observationOnly?: never;
        } | {
            kind: 'native';
            instance?: never;
            lifecycle?: never;
            builtinLifecycle: ProjectBuiltinNativeLifecycle;
            /** An admitted deployment already owns activation; this handle observes it. */
            observationOnly?: true;
            releaseObservation?: () => Promise<void>;
        }>;
        durableLog?: never;
        interactiveTerminal?: never;
    }> & (ManagedServiceProcessLaunch | Readonly<{
        mode: Readonly<{ kind: 'native'; builtinLifecycle: ProjectBuiltinNativeLifecycle; observationOnly: true; releaseObservation: () => Promise<void> }>;
        launch?: never;
        authorizeLaunch?: never;
    }>)
    | Readonly<{
        mode: Readonly<{
            kind: 'externalAttach';
            baseUrl: string;
            credential?: ManagedServiceProcessCredential;
        }>;
        launch?: never;
        authorizeLaunch?: never;
        durableLog?: never;
        interactiveTerminal?: never;
    }>
);

export type ManagedServiceProcessSnapshot = Readonly<{
    id: string;
    instanceId: string;
    state: 'starting' | 'running' | 'healthy' | 'unhealthy' | 'stopped';
    mode: 'managedSpawn' | 'externalAttach' | 'native';
    readiness?: ManagedServiceNativeObservationV1['readiness'];
    nativePhase?: ManagedServiceNativeObservationV1['phase'];
    nativeDisplayName?: ManagedServiceNativeObservationV1['displayName'];
    nativeComposeServices?: ManagedServiceNativeObservationV1['composeServices'];
    /** Admitted native desired stop, retained until a start or restart changes it. */
    expectedDown?: 'stop';
    baseUrl: string | null;
    port: number | null;
    pid: number | null;
    startedAtMs: number | null;
    lastHealthyAtMs: number | null;
    diagnostics: readonly PluginDiagnosticData[];
    diagnosticsTruncated: boolean;
}>;

export type ManagedServiceDiagnosticRetention = Readonly<{
    diagnostics: readonly PluginDiagnosticData[];
    diagnosticsTruncated: boolean;
}>;

export type ManagedServiceProcessStopResult = Readonly<{
    status: 'stopped' | 'detached' | 'accepted' | 'unsupported' | 'termination_incomplete';
}>;

export interface ManagedServiceProcessHandle {
    snapshot(): ManagedServiceProcessSnapshot;
    readonly terminalView?: SessionTerminalViewTargetV1;
    readonly portSource?: import('@happier-dev/protocol/local/services/launcher/v1').LocalServicePortSourceV1;
    readonly launchEnvironmentDiagnostics?: ProjectServiceLaunchDiagnostics;
    /** The launch's environment points at listeners the launching daemon holds. */
    readonly daemonBoundEnvironment?: true;
    readNativeLogs?(options?: ManagedServiceNativeLogReadOptionsForHost): Promise<ManagedServiceNativeLogResultV1>;
    watchNativeLogs?(options: ManagedServiceNativeLogWatchOptionsForHost): Promise<Readonly<{ dispose(): Promise<void> }>>;
    /** Host-private live admission read; absent boundary doubles cannot admit previews. */
    inspectCurrentOccurrence?(options?: Readonly<{ refresh?: true }>): Promise<ManagedServiceProcessSnapshot>;
    observe?(
        listener: (snapshot: ManagedServiceProcessSnapshot) => void,
    ): Readonly<{ dispose(): void }>;
    reportRequestOutage?(reason: import('./managedProviderRequestOutage').ManagedProviderRequestOutage): boolean;
    observeHealth?(listener: (snapshot: ManagedServiceProcessHealthSnapshot) => void): Readonly<{ dispose(): void }>;
    waitUntilHealthy(options?: Readonly<{
        timeoutMs?: number;
        signal?: AbortSignal;
    }>): Promise<ManagedServiceProcessSnapshot>;
    stop(options?: Readonly<{
        signal?: AbortSignal;
    }>): Promise<ManagedServiceProcessStopResult>;
    controlNative?(operation: 'start' | 'stop' | 'restart', options?: Readonly<{ signal?: AbortSignal }>): Promise<ManagedServiceNativeControlResult>;
    /** Publish admitted Stop intent before a host-owned native effect can be observed. */
    expectNativeStop?(): (() => void) | undefined;
    /** Captured from this generation's actual native executors, without inspection. */
    nativeControlCapabilities?: Readonly<Record<'start' | 'stop' | 'restart', boolean>>;
    dispose(): Promise<void>;
}

export type ManagedServiceProcessHealthSnapshot = Readonly<
    Pick<ManagedServiceSnapshot, 'state' | 'readiness' | 'nativePhase'>
    & Pick<ManagedServiceProcessSnapshot, 'expectedDown'>
>;

export interface ManagedServiceProcessSupervisor {
    /** Original requester admission precedes credential material and handle reuse. */
    prepareSpawn?(input: Readonly<{ serverId: string; executable: PluginExecSpawnRequest['executable'];
        environmentKeys: readonly string[] }>, signal?: AbortSignal): Promise<RunnerManagedServiceSupervisionAuthorization>;
    supervise(
        spec: ManagedServiceProcessSpec,
        options?: Readonly<{
            signal?: AbortSignal;
            runnerSupervision?: RunnerManagedServiceSupervisionAuthorization;
            /** Internal owner custody for resources acquired before a public handle exists. */
            registerEstablishmentCleanup?(
                cleanup: () => Promise<void>,
                observation: ManagedServiceEstablishmentCustodyObservation,
            ): Readonly<{ release(): void }>;
        }>,
    ): Promise<ManagedServiceProcessHandle>;
}

export type ManagedServiceEstablishmentCustodyObservation = Readonly<{
    snapshot(): ManagedServiceProcessSnapshot;
    observe: NonNullable<ManagedServiceProcessHandle['observe']>;
    hasAcquiredCustody(): boolean;
}>;

type ManagedServiceProcessScope = Readonly<{
    isOccurrenceCurrent(): boolean;
}> & (
Readonly<{
    kind?: 'plugin';
    occurrenceId: string;
    sourceCustody?: import('@happier-dev/protocol').PluginSourceCustodyV1;
    pluginId: string;
    contributionId: string;
    sessionId?: string;
    operationId?: string;
    exec: Pick<ExecService, 'spawn' | 'run'>;
    nativeLaunch?: NonNullable<Parameters<ExecService['spawn']>[1]>['nativeLaunch'];
    authorizePreparedLaunch?: HostPreparedPluginExecLaunchAuthorizer;
    /** Host-private shared daemon admission, never accepted from an SDK spec. */
    independentInvocation?: true;
    executionKind?: 'machine_native';
    resolveManagedExecutable?(
        executable: PluginExecSpawnRequest['executable'],
        isOccurrenceCurrent: () => boolean,
    ): Promise<ResolvedPluginExecutable>;
}> | (Readonly<{ kind: 'project' }> | Readonly<{ kind: 'machine' }>) & Readonly<{
    projectRoot?: string;
    occurrenceId?: never;
    sourceCustody?: never;
    pluginId?: never;
    contributionId?: never;
    sessionId?: never;
    operationId?: never;
    exec?: never;
}>);

type ProjectManagedServiceLaunch = HostAuthorizedPluginExecLaunch & Readonly<{
    portSource?: import('@happier-dev/protocol/local/services/launcher/v1').LocalServicePortSourceV1;
    launchEnvironmentDiagnostics?: ProjectServiceLaunchDiagnostics;
    daemonBoundEnvironment?: true;
}>;

export type ProjectManagedServiceLaunchAuthorizer = (input: Readonly<{
    endpoint: Readonly<{ baseUrl: string; port: number }> | null;
    signal: AbortSignal;
}>) => Promise<ProjectManagedServiceLaunch>;

type ManagedServiceProcessSupervision = {
    readonly lifecycle: AbortController;
};

type RunnerManagedServiceSupervisionRequest = Readonly<{
    sessionId: string;
    pluginId: string;
    contributionId: string;
    operationClaimId?: string;
    serverId: string;
    occurrenceId: string;
    signal: AbortSignal;
}> & (
    | Readonly<{
        mode: 'managedSpawn';
        executable: PluginExecSpawnRequest['executable'];
        environmentKeys: readonly string[];
    }>
    | Readonly<{
        mode: 'externalAttach';
    }>
);

type RunnerManagedServiceSupervisionAuthorization =
    | Readonly<{
        mode: 'managedSpawn';
        launch:
            | Readonly<{
                kind: 'daemonResolved';
                value: ResolvedPluginExecutable;
            }>
            | Readonly<{ kind: 'runnerPackagedRuntime' }>;
    }>
    | Readonly<{
        mode: 'externalAttach';
    }>;

export interface ManagedServiceProcessSupervisorHost {
    readonly custodyOwner: 'daemon' | 'sessionRunner';
    bind(scope: ManagedServiceProcessScope): ManagedServiceProcessSupervisor;
    captureProjectProcess(handle: ManagedServiceProcessHandle): Promise<ManagedServiceProcessRecoveryRecord | null>;
    restoreProjectProcess(record: ManagedServiceProcessRecoveryRecord): Promise<ManagedServiceProcessHandle>;
}

type ManagedServiceProcessEndpoint = Readonly<{
    baseUrl: string;
    /**
     * Hostname without IPv6 brackets. Loopback for a service this host spawned;
     * whatever the user declared for one they run themselves.
     */
    host: string;
    port: number;
    /** Which rule this endpoint was admitted under, so its health target uses the same one. */
    hostPolicy: ManagedServiceEndpointHostPolicy;
}>;

const MAX_BUFFERED_MANAGED_SERVER_OUTPUT_BYTES = 64 * 1024;
const MAX_MANAGED_SERVICE_DIAGNOSTICS_BYTES = 65_536;
const diagnosticEncoder = new TextEncoder();
function diagnosticJsonBytes(value: unknown): number {
    return diagnosticEncoder.encode(JSON.stringify(value)).byteLength;
}

function fixedRejectedManagedServiceDiagnostic(): PluginDiagnosticData {
    return Object.freeze({
        code: 'plugin_managed_service_diagnostic_rejected',
        severity: 'warning' as const,
        message:
            'Managed-service diagnostic is invalid and was omitted',
    });
}

function readPlainDataStringProperty(
    value: unknown,
    key: string,
): string | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && 'value' in descriptor
        && typeof descriptor.value === 'string'
        ? descriptor.value
        : null;
}

function canonicalizeManagedServiceDiagnostic(
    value: unknown,
): PluginDiagnosticData | null {
    try {
        const snapshot = clonePluginPlainData(value, {
            path: 'Managed-service diagnostic',
            invalid: (message) => new TypeError(message),
        });
        const parsed = PluginDiagnosticDataV1Schema.safeParse(snapshot);
        const inputCode = readPlainDataStringProperty(snapshot, 'code');
        if (
            !parsed.success
            || inputCode !== parsed.data.code
        ) return null;
        return clonePluginPlainData(parsed.data, {
            path: 'Managed-service diagnostic',
            invalid: (message) => new TypeError(message),
        });
    } catch {
        return null;
    }
}

export function retainManagedServiceDiagnostic(
    current: ManagedServiceDiagnosticRetention,
    diagnostic: unknown,
): ManagedServiceDiagnosticRetention {
    const canonicalDiagnostic = canonicalizeManagedServiceDiagnostic(
        diagnostic,
    );
    const admitted = canonicalDiagnostic === null
        ? fixedRejectedManagedServiceDiagnostic()
        : canonicalDiagnostic;
    const diagnostics = [...current.diagnostics, admitted];
    let diagnosticsTruncated = current.diagnosticsTruncated
        || canonicalDiagnostic === null;
    while (
        diagnosticJsonBytes(diagnostics)
            > MAX_MANAGED_SERVICE_DIAGNOSTICS_BYTES
    ) {
        diagnostics.shift();
        diagnosticsTruncated = true;
    }
    return Object.freeze({
        diagnostics: Object.freeze(diagnostics),
        diagnosticsTruncated,
    });
}

type ManagedServiceCleanupPhase =
    | 'establishment'
    | 'endpointProjection'
    | 'outputSubscription'
    | 'process'
    | 'durableLog'
    | 'portReservation';
type ManagedServiceCleanupFailure = Readonly<{
    phase: ManagedServiceCleanupPhase;
    cause: unknown;
}>;

function fail(code: string, message: string): never {
    throw new PluginError({ code, message });
}

function managedServiceCleanupAggregate(
    failures: readonly ManagedServiceCleanupFailure[],
): AggregateError & Readonly<{ code: string }> {
    const sanitized: PluginError[] = [];
    const append = (
        phase: ManagedServiceCleanupPhase,
        cause: unknown,
    ): void => {
        if (cause instanceof AggregateError) {
            for (const nested of cause.errors) append(phase, nested);
            return;
        }
        const nestedPhase = isPluginError(cause)
            && cause.code === 'plugin_managed_server_cleanup_failed'
            && cause.details
            && !Array.isArray(cause.details)
            && typeof cause.details === 'object'
            && 'phase' in cause.details
            && (
                cause.details.phase === 'establishment'
                || cause.details.phase === 'endpointProjection'
                || cause.details.phase === 'outputSubscription'
                || cause.details.phase === 'process'
                || cause.details.phase === 'durableLog'
                || cause.details.phase === 'portReservation'
            )
            ? cause.details.phase
            : phase;
        sanitized.push(new PluginError({
            code: 'plugin_managed_server_cleanup_failed',
            message: 'Managed server cleanup did not complete safely',
            details: { phase: nestedPhase },
        }));
    };
    for (const failure of failures) append(failure.phase, failure.cause);
    return Object.assign(new AggregateError(
        sanitized,
        'Managed server cleanup did not complete safely',
    ), {
        code: 'plugin_managed_server_cleanup_failed',
    });
}

export function readManagedServiceProcessCredentialRedactionValues(
    credential: ManagedServiceProcessCredential | undefined,
): readonly string[] {
    if (!credential) return Object.freeze([]);
    const httpHeader = credential.httpHeader;
    const authorizationValue = httpHeader
        && httpHeader.name.trim().toLowerCase() === 'authorization'
        ? httpHeader.value
        : undefined;
    return Object.freeze([...new Set([
        ...readCredentialRedactionValues({
            ...(credential.environment?.value
                ? { rawCredential: credential.environment.value }
                : {}),
            ...(authorizationValue ? { authorizationValue } : {}),
        }),
        ...(httpHeader && !authorizationValue ? [httpHeader.value] : []),
    ])]);
}

function durableLogSecretValues(spec: ManagedServiceProcessSpec): readonly string[] {
    if (spec.mode.kind !== 'managedSpawn') return Object.freeze([]);
    const values = [
        ...(spec.launch?.args ?? []),
        ...Object.values(spec.launch?.env ?? {}),
        ...readManagedServiceProcessCredentialRedactionValues(
            spec.mode.credential,
        ),
        ...(spec.healthCheck?.kind === 'http' ? Object.values(spec.healthCheck.headers ?? {}) : []),
    ];
    return Object.freeze([...new Set(values.filter((value) => value.length > 0))]);
}

function normalizeLoopbackHost(host: string): '127.0.0.1' | '::1' {
    if (host === '127.0.0.1' || host === '::1') return host;
    return fail(
        'plugin_managed_server_endpoint_denied',
        'Managed servers must bind or attach to an explicit loopback address',
    );
}

function validatePort(port: number): number {
    if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
        return fail('plugin_managed_server_endpoint_invalid', 'Managed server port must be between 1 and 65535');
    }
    return port;
}

/**
 * Applies the shared endpoint-URL rule and turns a rejection into this
 * supervisor's typed failure. The `hostPolicy` is the only thing that differs
 * between a port this host allocated for a process it spawned (`ownedLoopback`)
 * and an address the user typed for a server they run (`userDeclaredAttach`).
 */
function parseManagedServiceEndpointUrl(
    value: string,
    hostPolicy: ManagedServiceEndpointHostPolicy,
    options: Readonly<{ allowSearch?: boolean; allowHash?: boolean }> = {},
): ManagedServiceProcessEndpoint {
    const read = readManagedServiceEndpointUrl(value, { hostPolicy, ...options });
    if (read.ok) {
        return Object.freeze({ ...read.endpoint, hostPolicy });
    }
    switch (read.rejection) {
        case 'malformed':
            return fail('plugin_managed_server_endpoint_invalid', 'Managed server base URL is invalid');
        case 'queryOrFragment':
            return fail(
                'plugin_managed_server_endpoint_invalid',
                'Managed server base URLs cannot carry query credentials or fragments',
            );
        case 'port':
            return fail('plugin_managed_server_endpoint_invalid', 'Managed server port must be between 1 and 65535');
        case 'embeddedCredentials':
            return fail(
                'plugin_managed_server_endpoint_denied',
                'Managed server endpoints must not embed credentials in the URL',
            );
        default:
            return fail(
                'plugin_managed_server_endpoint_denied',
                hostPolicy === 'userDeclaredAttach'
                    ? 'Attached server endpoints must be http or https URLs naming a host'
                    : 'Managed server endpoints must use credential-free HTTP loopback URLs',
            );
    }
}

function resolveHealthServerPath(path: string, endpoint: ManagedServiceProcessEndpoint): ManagedServiceProcessEndpoint {
    if (!path.startsWith('/')) {
        return fail('plugin_managed_server_health_invalid', 'Managed server health path must be absolute');
    }
    // A declared service path names a route WITHIN the supervised service, so it
    // resolves under the endpoint's own base path. Resolving it against the
    // origin instead discards a reverse-proxy prefix and probes a route that is
    // not the service — a server the operator declared behind a prefix could
    // never become healthy. A spawned loopback endpoint carries no base path, so
    // its probe URL is unchanged.
    const basePath = new URL(`${endpoint.baseUrl}/`).pathname.replace(/\/+$/u, '');
    const target = parseManagedServiceEndpointUrl(
        new URL(`${basePath}${path}`, `${endpoint.baseUrl}/`).toString(),
        endpoint.hostPolicy,
        { allowSearch: true },
    );
    if (target.host !== endpoint.host || target.port !== endpoint.port) {
        return fail(
            'plugin_managed_server_endpoint_denied',
            'Managed server health checks must target the supervised endpoint',
        );
    }
    return target;
}

function canonicalHealthCheckFacts(
    check: ManagedServiceProcessHealthCheck,
    hostPolicy: ManagedServiceEndpointHostPolicy,
): ManagedServiceProcessHealthCheck {
    if (check.kind === 'command') return check;
    const { resolveHeaders: _resolveHeaders, ...canonicalCheck } = check;
    const fixtureEndpoint = Object.freeze({
        baseUrl: 'http://127.0.0.1:49152',
        host: '127.0.0.1',
        port: 49_152,
        hostPolicy: 'ownedLoopback' as const,
    });
    if (check.alternatives) {
        return {
            ...canonicalCheck,
            alternatives: check.alternatives.map((alternative) => {
                const canonical = new URL(healthCheckUrl(
                    check,
                    fixtureEndpoint,
                    alternative.target,
                ));
                return {
                    ...alternative,
                    target: {
                        kind: 'serverPath' as const,
                        path: `${canonical.pathname}${canonical.search}`,
                    },
                };
            }),
        };
    }
    if (!check.target) return canonicalCheck;
    if (check.target.kind === 'url') {
        return {
            ...canonicalCheck,
            target: {
                kind: 'url',
                url: parseManagedServiceEndpointUrl(check.target.url, hostPolicy, { allowSearch: true }).baseUrl,
            },
        };
    }
    const canonical = new URL(resolveHealthServerPath(check.target.path, fixtureEndpoint).baseUrl);
    return {
        ...canonicalCheck,
        target: { kind: 'serverPath', path: `${canonical.pathname}${canonical.search}` },
    };
}

function canonicalSpecFacts(spec: ManagedServiceProcessSpec): unknown {
    if (spec.startupTimeoutMs !== undefined && (
        !Number.isSafeInteger(spec.startupTimeoutMs)
        || spec.startupTimeoutMs
            < MANAGED_SERVICE_NUMERIC_CONTRACT.startupTimeoutMs.minimum
    )) {
        return fail('plugin_managed_server_timeout_invalid', 'Managed server startup timeout must be a positive safe integer');
    }
    if (!spec.watchdog || (
        !Number.isSafeInteger(spec.watchdog.intervalMs)
        || spec.watchdog.intervalMs
            < MANAGED_SERVICE_NUMERIC_CONTRACT.healthIntervalMs.minimum
        || !Number.isSafeInteger(spec.watchdog.missedIntervals)
        || spec.watchdog.missedIntervals
            < MANAGED_SERVICE_NUMERIC_CONTRACT.consecutiveFailures.minimum
    )) {
        return fail(
            'plugin_managed_server_watchdog_invalid',
            'Managed server watchdog interval or consecutive-failure count is invalid',
        );
    }
    if (spec.healthCheck && (
        !Number.isSafeInteger(spec.healthCheck.timeoutMs)
        || spec.healthCheck.timeoutMs
            < MANAGED_SERVICE_NUMERIC_CONTRACT.healthTimeoutMs.minimum
    )) {
        return fail(
            'plugin_managed_server_health_timeout_invalid',
            'Managed server health timeout must be a positive safe integer',
        );
    }
    if (spec.healthCheck?.kind === 'http' && spec.healthCheck.alternatives) {
        if (
            spec.healthCheck.target !== undefined
            || spec.healthCheck.alternatives.length === 0
            || spec.healthCheck.alternatives.some((alternative) => (
                alternative.target.kind !== 'serverPath'
                || typeof alternative.target.path !== 'string'
                || alternative.target.path.length === 0
                || !isManagedServiceHttpHealthResponse(alternative.response)
            ))
        ) {
            return fail(
                'plugin_managed_server_health_invalid',
                'Managed server ordered health alternatives are invalid',
            );
        }
    }
    if (spec.durableLog && (
        !Number.isSafeInteger(spec.durableLog.keepCount)
        || spec.durableLog.keepCount
            < MANAGED_SERVICE_NUMERIC_CONTRACT.durableLogKeepCount.minimum
    )) {
        return fail(
            'plugin_managed_server_timeout_invalid',
            'Managed server durable-log keep count must be a positive safe integer',
        );
    }
    if (spec.mode.kind === 'externalAttach') {
        const endpoint = parseManagedServiceEndpointUrl(spec.mode.baseUrl, 'userDeclaredAttach');
        return {
            ...spec,
            mode: { ...spec.mode, baseUrl: endpoint.baseUrl },
            ...(spec.healthCheck
                ? { healthCheck: canonicalHealthCheckFacts(spec.healthCheck, 'userDeclaredAttach') }
                : {}),
        };
    }
    if (spec.mode.kind === 'native') {
        return spec;
    }
    if (spec.mode.endpointNone) {
        if (spec.healthCheck?.kind === 'http') {
            throw managedServiceUnavailable('http_health_requires_endpoint', 'URL-less service has no HTTP health capability', { serviceId: spec.id });
        }
        return spec;
    }
    const host = normalizeLoopbackHost(spec.mode.host ?? '127.0.0.1');
    const port = spec.mode.port === undefined ? null : validatePort(spec.mode.port);
    const baseUrl = spec.mode.baseUrl === undefined
        ? null
        : parseManagedServiceEndpointUrl(spec.mode.baseUrl, 'ownedLoopback').baseUrl;
    if (baseUrl !== null) {
        const parsed = parseManagedServiceEndpointUrl(baseUrl, 'ownedLoopback');
        if (parsed.host !== host || (port !== null && parsed.port !== port)) {
            return fail(
                'plugin_managed_server_endpoint_invalid',
                'Managed server base URL must match its selected loopback host and port',
            );
        }
    }
    return {
        ...spec,
        mode: {
            ...spec.mode,
            host,
            port,
            baseUrl,
        },
        ...(spec.healthCheck
            ? { healthCheck: canonicalHealthCheckFacts(spec.healthCheck, 'ownedLoopback') }
            : {}),
    };
}

function assertSpecId(id: string): void {
    if (typeof id !== 'string' || id.length === 0 || id.length > 256) {
        fail('plugin_managed_server_id_invalid', 'Managed server id must be between 1 and 256 code units');
    }
}

function assertNotAborted(signal?: AbortSignal): void {
    if (signal?.aborted) fail('plugin_managed_server_aborted', 'Managed server operation was aborted');
}

async function waitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
    assertNotAborted(signal);
    if (!signal) return await promise;
    let abort: (() => void) | null = null;
    const aborted = new Promise<never>((_resolve, reject) => {
        abort = () => reject(new PluginError({
            code: 'plugin_managed_server_aborted',
            message: 'Managed server operation was aborted',
        }));
        signal.addEventListener('abort', abort, { once: true });
    });
    try {
        return await Promise.race([promise, aborted]);
    } finally {
        if (abort) signal.removeEventListener('abort', abort);
    }
}

function freezeSnapshot(snapshot: ManagedServiceProcessSnapshot): ManagedServiceProcessSnapshot {
    return Object.freeze({ ...snapshot });
}

function processExitEvidence(observed: PluginProcessResult['termination']['observed'] | undefined):
    Pick<LocalServiceEstablishmentFailureV1, 'exitCode' | 'signal'> {
    if (observed?.kind === 'exit') return { exitCode: observed.exitCode };
    if (observed?.kind === 'signal') return { signal: observed.signal };
    return {};
}

function processExitCode(result: PluginProcessResult): string {
    const observed = result.termination.observed;
    if (observed.kind === 'exit') return `exit_${observed.exitCode}`;
    if (observed.kind === 'signal') return 'signal';
    return observed.diagnostic.code;
}

type ManagedServiceProcessHttpHealthCheck = Extract<
    ManagedServiceProcessHealthCheck,
    Readonly<{ kind: 'http' }>
>;

type ManagedServiceProcessHttpHealthTarget =
    NonNullable<ManagedServiceProcessHttpHealthCheck['target']>;

function healthCheckUrl(
    check: ManagedServiceProcessHttpHealthCheck,
    endpoint: ManagedServiceProcessEndpoint,
    target: ManagedServiceProcessHttpHealthTarget | undefined = check.target,
): string {
    if (!target || target.kind === 'serverPath') {
        const path = target?.path ?? '/';
        return resolveHealthServerPath(path, endpoint).baseUrl;
    }
    const parsedTarget = parseManagedServiceEndpointUrl(target.url, endpoint.hostPolicy, { allowSearch: true });
    if (parsedTarget.host !== endpoint.host || parsedTarget.port !== endpoint.port) {
        return fail(
            'plugin_managed_server_endpoint_denied',
            'Managed server health checks must target the supervised endpoint',
        );
    }
    return parsedTarget.baseUrl;
}

function validateHealthCheckTargets(
    check: ManagedServiceProcessHttpHealthCheck,
    endpoint: ManagedServiceProcessEndpoint,
): void {
    if (check.alternatives) {
        for (const alternative of check.alternatives) {
            healthCheckUrl(check, endpoint, alternative.target);
        }
        return;
    }
    healthCheckUrl(check, endpoint);
}

function readsManagedServiceHttpHealthResponse(
    body: unknown,
    response: ManagedServiceHttpHealthResponse,
): boolean {
    if (
        typeof body !== 'object'
        || body === null
        || Array.isArray(body)
    ) {
        return false;
    }
    const record = body as Readonly<Record<string, unknown>>;
    return Object.entries(response.required).every(([name, requirement]) => {
        const value = record[name];
        switch (requirement) {
            case 'true':
                return value === true;
            case 'nonEmptyString':
                return typeof value === 'string' && value.length > 0;
            case 'nonNegativeInteger':
                return typeof value === 'number'
                    && Number.isInteger(value)
                    && value >= 0;
            case 'array':
                return Array.isArray(value);
            case 'object':
                return typeof value === 'object'
                    && value !== null
                    && !Array.isArray(value);
        }
    });
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
    assertNotAborted(signal);
    return new Promise((resolve, reject) => {
        const finish = () => {
            signal?.removeEventListener('abort', abort);
            resolve();
        };
        const timer = setTimeout(finish, ms);
        const abort = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
            reject(new PluginError({
                code: 'plugin_managed_server_aborted',
                message: 'Managed server operation was aborted',
            }));
        };
        signal?.addEventListener('abort', abort, { once: true });
        if (signal) {
            void Promise.resolve().then(() => {
                if (signal.aborted) abort();
            });
        }
    });
}

export function createManagedServiceProcessSupervisorHost(params: Readonly<{
    readSpawnFailureLimits?: SpawnFailureLimitsReader;
    fetch?: typeof fetch;
    now?: () => number;
    createInstanceId?: () => string;
    reservePort?: (
        host: LoopbackHost,
        preferredPort?: number,
        signal?: AbortSignal,
    ) => Promise<LoopbackPortReservation>;
    durability?: ManagedServiceProcessDurabilityOwner;
    captureProcessStartIdentity?: (pid: number) => Promise<string | null>;
    custodyOwner?: 'daemon' | 'sessionRunner';
    authorizeRunnerSupervision?: (
        input: RunnerManagedServiceSupervisionRequest,
    ) => Promise<RunnerManagedServiceSupervisionAuthorization>;
    resolveRunnerPackagedRuntimeExecutable?: (
        executable: PackagedRuntimeBinaryExecutableRef,
    ) => Promise<string | null>;
    transformRunnerManagedSpawnEnvironment?(
        environment: Readonly<Record<string, string>>,
    ): Readonly<Record<string, string>>;
    installPreauthorizedSpawn?: typeof installPreauthorizedPluginExecSpawnForHost;
    /** Native-custody runtime resolution; injected only by tests. */
    resolveProcessCustodyRuntimeExecutable?: () => string | null;
    /** Host platform; injected only by platform contract tests. */
    platform?: NodeJS.Platform;
}>): ManagedServiceProcessSupervisorHost {
    const now = params.now ?? Date.now;
    const fetchImpl = params.fetch ?? globalThis.fetch;
    const createInstanceId = params.createInstanceId ?? randomUUID;
    const custodyOwner = params.custodyOwner ?? 'daemon';
    const reservePort = params.reservePort ?? reserveLoopbackPort;
    // The establish scope shadows `process` with the supervised handle, so the host platform is
    // captured once here where the global is still visible.
    const hostPlatform: NodeJS.Platform = params.platform ?? process.platform;
    const projectRecovery = new WeakMap<ManagedServiceProcessHandle, Readonly<{
        process: ProcessBirthWitness;
        windowsJobName?: string;
    }>>();
    function resolveInitialEndpoint(spec: ManagedServiceProcessSpec): ManagedServiceProcessEndpoint | null {
        if (spec.mode.kind === 'externalAttach') {
            return parseManagedServiceEndpointUrl(spec.mode.baseUrl, 'userDeclaredAttach');
        }
        return null;
    }

    function launchRequest(spec: ManagedServiceProcessSpec, endpoint: ManagedServiceProcessEndpoint | null) {
        if (spec.mode.kind !== 'managedSpawn' || !spec.launch) {
            return fail('plugin_managed_server_launch_invalid', 'Managed server launch facts are missing');
        }
        const mode = spec.mode;
        const args = [...(spec.launch.args ?? [])];
        if (mode.portArgument) {
            if (!endpoint) return fail(
                'plugin_managed_server_endpoint_invalid',
                'Detected endpoints cannot be injected before launch',
            );
            args.push(mode.portArgument, String(endpoint.port));
        }
        const env = { ...(spec.launch.env ?? {}) };
        if (mode.portEnvironmentKey) {
            if (!endpoint) return fail(
                'plugin_managed_server_endpoint_invalid',
                'Detected endpoints cannot be injected before launch',
            );
            env[mode.portEnvironmentKey] = String(endpoint.port);
        }
        if (mode.baseUrlEnvironmentKey) {
            if (!endpoint) return fail(
                'plugin_managed_server_endpoint_invalid',
                'Detected endpoints cannot be injected before launch',
            );
            env[mode.baseUrlEnvironmentKey] = endpoint.baseUrl;
        }
        if (mode.credential?.environment) {
            env[mode.credential.environment.name] = mode.credential.environment.value;
        }
        return Object.freeze({
            ...spec.launch,
            maxStdoutBytes: spec.launch.maxStdoutBytes ?? MAX_BUFFERED_MANAGED_SERVER_OUTPUT_BYTES,
            maxStderrBytes: spec.launch.maxStderrBytes ?? MAX_BUFFERED_MANAGED_SERVER_OUTPUT_BYTES,
            ...(args.length > 0 ? { args: Object.freeze(args) } : {}),
            ...(Object.keys(env).length > 0 ? { env: Object.freeze(env) } : {}),
        });
    }

    async function establish(
        spec: ManagedServiceProcessSpec,
        entry: ManagedServiceProcessSupervision,
        scope: ManagedServiceProcessScope,
        registerEstablishmentCleanup?: (
            cleanup: () => Promise<void>,
            observation: ManagedServiceEstablishmentCustodyObservation,
        ) => Readonly<{ release(): void }>,
        preparedRunnerSupervision?: RunnerManagedServiceSupervisionAuthorization,
    ): Promise<ManagedServiceProcessHandle> {
        const serviceIdentity = { serviceId: spec.id, pluginId: scope.pluginId };
        let endpoint = resolveInitialEndpoint(spec);
        let endpointOwnerPid: number | null = null;
        if (spec.healthCheck?.kind === 'http' && endpoint) {
            validateHealthCheckTargets(spec.healthCheck, endpoint);
        }
        const issuedInstanceId = createInstanceId();
        const instanceId = typeof issuedInstanceId === 'string' ? issuedInstanceId.trim() : '';
        if (!instanceId) {
            return fail('plugin_managed_server_identity_failed', 'Host could not issue a managed server identity');
        }
        const processOwner: ProcessOwnerRef = { kind: 'service', serviceId: instanceId,
            ...(scope.pluginId ? { pluginId: scope.pluginId } : {}),
            ...(scope.sessionId ? { sessionId: scope.sessionId } : {}) };
        const processOwnerTag = formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir, owner: processOwner });

        let process: PluginProcessHandle | null = null;
        let serviceTerminal: Awaited<ReturnType<TerminalPtySessionManager['spawnManagedService']>> | undefined;
        let terminalView: SessionTerminalViewTargetV1 | undefined;
        let portSource: import('@happier-dev/protocol/local/services/launcher/v1').LocalServicePortSourceV1 | undefined;
        let launchEnvironmentDiagnostics: ProjectManagedServiceLaunch['launchEnvironmentDiagnostics'];
        let daemonBoundEnvironment: ProjectManagedServiceLaunch['daemonBoundEnvironment'];
        let retainedLaunchRelease: HostAuthorizedPluginExecLaunch['release'] | null = null;
        let launchRedactedValues: readonly string[] = Object.values(spec.launch?.env ?? {})
            .flatMap(value => readCredentialRedactionValues({ rawCredential: value }));
        const retainLaunchDiagnostics = (launch: ProjectManagedServiceLaunch): void => {
            portSource = launch.portSource;
            launchEnvironmentDiagnostics = launch.launchEnvironmentDiagnostics;
            daemonBoundEnvironment = launch.daemonBoundEnvironment;
            // Project secrets may use arbitrary environment names. Treat values
            // as private rather than inferring secrecy from a variable's name.
            launchRedactedValues = Object.values(launch.env)
                .flatMap(value => readCredentialRedactionValues({ rawCredential: value }));
        };
        const retainLaunch = (release: HostAuthorizedPluginExecLaunch['release']): void => {
            retainedLaunchRelease = release;
        };
        let portReservation: LoopbackPortReservation | null = null;
        let processStartIdentity: string | null = null;
        let projectBirthWitness: ProcessBirthWitness | null = null;
        let projectWindowsJobName: string | undefined;
        let supervisionLaunch: ResolvedPluginExecutable | null = null;
        let endpointProjectionToken: string | null = null;
        let endpointProjectionPublication: Promise<void> | null = null;
        let endpointProjectionRelease: Promise<void> | null = null;
        let durableLog: ManagedServiceDurableLogCapture | null = null;
        let outputSubscription: Readonly<{ dispose(): void }> | null = null;
        let processTerminal: Readonly<
            | { kind: 'result'; result: PluginProcessResult }
            | { kind: 'failed' }
        > | null = null;
        let processTerminalObservation: Promise<void> | null = null;
        let processContainmentTerminated = false;
        let cleanupPromise: Promise<void> | null = null;
        let outputDisposed = false;
        let processDisposed = false;
        let logClosed = false;
        const lifecycleProbeController = new AbortController();
        const observesRequestOutages = spec.mode.kind === 'managedSpawn' && spec.mode.observeRequestOutages === true;
        let watchdogTimer: ReturnType<typeof setInterval> | null = null;
        let nativeObservationSubscription: Readonly<{ dispose(): Promise<void> }> | null = null;
        let nativeObservationDelivery = Promise.resolve();
        let watchdogInFlight = false;
        let consecutiveHealthMisses = 0;
        const snapshotListeners = new Set<
            (snapshot: ManagedServiceProcessSnapshot) => void
        >();
        const healthListeners = new Set<(snapshot: ManagedServiceProcessHealthSnapshot) => void>();
        let snapshot = freezeSnapshot({
            id: spec.id,
            instanceId,
            state: 'starting',
            mode: spec.mode.kind,
            baseUrl: endpoint?.baseUrl ?? null,
            port: endpoint?.port ?? null,
            pid: null,
            startedAtMs: spec.mode.kind !== 'externalAttach' ? now() : null,
            lastHealthyAtMs: null,
            diagnostics: Object.freeze([]),
            diagnosticsTruncated: false,
        });
        const projectHealth = (value: ManagedServiceProcessSnapshot): ManagedServiceProcessHealthSnapshot => Object.freeze({
            state: value.state, ...(value.readiness ? { readiness: value.readiness } : {}),
            ...(value.nativePhase ? { nativePhase: value.nativePhase } : {}),
            ...(value.expectedDown ? { expectedDown: value.expectedDown } : {}),
        });
        let healthSnapshot = projectHealth(snapshot);
        function retainObserverFailure(): void {
            const retained = retainManagedServiceDiagnostic(snapshot, {
                code: 'plugin_managed_service_observer_failed',
                severity: 'warning',
            });
            snapshot = freezeSnapshot({ ...snapshot, ...retained });
        }
        function notifySnapshotListeners(
            diagnoseFailures: boolean,
        ): void {
            const failedListeners: Array<
                (snapshot: ManagedServiceProcessSnapshot) => void
            > = [];
            for (const listener of snapshotListeners) {
                try {
                    listener(snapshot);
                } catch {
                    failedListeners.push(listener);
                }
            }
            if (failedListeners.length === 0) return;
            for (const listener of failedListeners) {
                snapshotListeners.delete(listener);
            }
            if (!diagnoseFailures) return;
            retainObserverFailure();
            notifySnapshotListeners(false);
        }
        const setSnapshot = (
            next: ManagedServiceProcessSnapshot,
        ): void => {
            const healthChanged = snapshot.state !== next.state || snapshot.readiness !== next.readiness
                || snapshot.nativePhase !== next.nativePhase || snapshot.expectedDown !== next.expectedDown;
            snapshot = freezeSnapshot(next);
            if (healthChanged) {
                healthSnapshot = projectHealth(snapshot);
                for (const listener of healthListeners) {
                    try { listener(healthSnapshot); }
                    catch { healthListeners.delete(listener); retainObserverFailure(); }
                }
            }
            notifySnapshotListeners(true);
        };
        const observeSnapshot = (listener: (snapshot: ManagedServiceProcessSnapshot) => void) => {
            snapshotListeners.add(listener);
            try {
                listener(snapshot);
            } catch {
                snapshotListeners.delete(listener);
                retainObserverFailure();
                notifySnapshotListeners(false);
            }
            return Object.freeze({
                dispose() {
                    snapshotListeners.delete(listener);
                },
            });
        };
        function recordHealthyProbe(): void {
            const next = { ...snapshot, state: 'healthy' as const, lastHealthyAtMs: now() };
            if (snapshot.state !== next.state) {
                setSnapshot(next);
            } else {
                // Fresh liveness is available to direct readers without waking
                // semantic observers for an already healthy service.
                snapshot = freezeSnapshot(next);
            }
        }
        const isStopped = (): boolean => snapshot.state === 'stopped';
        const isStopping = (): boolean => cleanupPromise !== null;
        const hasProvenManagedProcessTermination = (): boolean => {
            if (spec.mode.kind === 'externalAttach' || !process) return true;
            const terminal = processTerminal;
            return processContainmentTerminated
                && terminal?.kind === 'result'
                && (
                    terminal.result.termination.observed.kind === 'exit'
                    || terminal.result.termination.observed.kind === 'signal'
                );
        };
        const terminationIncomplete = (cause?: unknown): PluginError => new PluginError({
            code: 'plugin_managed_server_termination_incomplete',
            message: 'Managed server termination could not be verified',
            retryable: true,
        }, cause === undefined ? undefined : { cause });
        const observeSpawnedProcessTerminal = (): void => {
            if (!process || processTerminalObservation) return;
            processTerminalObservation = process.wait().then((result) => {
                processTerminal = Object.freeze({ kind: 'result', result });
                if (scope.kind === 'project') {
                    const observed = result.termination.observed;
                    const requested = result.termination.requestedBy;
                    logger.infoFile('[managed-service-lifecycle]', {
                        phase: 'process_terminal', serviceId: snapshot.instanceId, pid: snapshot.pid,
                        observed: observed.kind, requestedBy: requested.kind,
                        ...(observed.kind === 'exit' ? { exitCode: observed.exitCode } : {}),
                        ...(observed.kind === 'signal' ? { signal: observed.signal } : {}),
                        ...(requested.kind === 'dispose' && requested.reason ? { reason: requested.reason } : {}),
                    });
                }
                if (spec.mode.kind === 'native' || isStopping() || isStopped() || !isGenerationUsable()) {
                    return;
                }
                lifecycleProbeController.abort();
                stopWatchdog();
                if (spec.mode.kind === 'managedSpawn' && spec.interactiveTerminal) {
                    // An interactive exit settles this occurrence. Only an explicit
                    // declaration Start may create its replacement.
                    void cleanup().catch(() => setUnhealthy('plugin_managed_server_termination_incomplete'));
                    return;
                }
                if (observesRequestOutages && snapshot.state === 'unhealthy') return;
                const observed = result.termination.observed;
                const message = processFailureMessage(result);
                setUnhealthy('plugin_managed_server_process_exited', {
                    ...(observed.kind === 'failed' ? observed.diagnostic
                        : { details: { spawnFailure: classifySpawnFailure(undefined),
                            ...(scope.kind === 'project' && snapshot.state !== 'starting'
                                ? { establishmentFailure: { cause: 'process_exited', ...processExitEvidence(observed) } }
                                : {}) } }),
                    ...(message ? { message } : {}),
                });
            }).catch(() => {
                processTerminal = Object.freeze({ kind: 'failed' });
                if (spec.mode.kind === 'native' || isStopping() || isStopped() || !isGenerationUsable()) {
                    return;
                }
                lifecycleProbeController.abort();
                stopWatchdog();
                if (observesRequestOutages && snapshot.state === 'unhealthy') return;
                setUnhealthy('plugin_managed_server_process_failed');
            });
            void processTerminalObservation;
        };
        function processFailureMessage(result: PluginProcessResult): string | undefined {
            // The process owner already retained bounded stdout/stderr for its terminal
            // result. Project that same output; do not install another stream collector.
            const observed = result.termination.observed;
            const printed = sanitizeExecDiagnosticText([
                observed.kind === 'failed' ? observed.diagnostic.message : '',
                Buffer.from(result.stdout).toString('utf8'),
                Buffer.from(result.stderr).toString('utf8'),
            ].filter(Boolean).join('\n'), MAX_MANAGED_SERVICE_DIAGNOSTICS_BYTES, {
                redactedValues: [...launchRedactedValues, ...(spec.mode.kind === 'managedSpawn'
                    ? readManagedServiceProcessCredentialRedactionValues(spec.mode.credential) : [])],
            });
            if (printed.trim() || scope.kind !== 'project') return printed || undefined;
            // A person's own command that printed nothing: say how it ended, or its record holds only a code.
            return observed.kind === 'exit' ? `The command ended with code ${observed.exitCode} and printed nothing.`
                : observed.kind === 'signal' ? `The command was ended by ${observed.signal} and printed nothing.` : undefined;
        }
        let programLeftInBackground = false;
        function retainProjectEstablishmentFailure(): void {
            if (scope.kind !== 'project' || !process || entry.lifecycle.signal.aborted || !isGenerationUsable()) return;
            const message = processTerminal?.kind === 'result' ? processFailureMessage(processTerminal.result) : undefined;
            setUnhealthy(spec.mode.kind === 'native' ? 'native_service_start_failed' : 'plugin_managed_server_process_failed', {
                ...(message ? { message } : {}),
            });
            // Nothing the program printed says this, so the service's own record names the cause.
            if (programLeftInBackground) setUnhealthy('program_left_in_background' satisfies LocalServiceEstablishmentFailureV1['cause']);
        }
        const assertProcessRunning = async (): Promise<void> => {
            if (!processTerminal || spec.mode.kind === 'native') return;
            if (processTerminal.kind === 'failed') {
                return fail('plugin_managed_server_process_failed', 'Managed server process observation failed');
            }
            const observed = processTerminal.result.termination.observed;
            if (observed.kind === 'failed') {
                throw new PluginError({ code: 'plugin_managed_server_process_exited',
                    message: observed.diagnostic.message, details: observed.diagnostic.details });
            }
            throw new PluginError({ code: 'plugin_managed_server_process_exited',
                message: `Managed server process exited (${processExitCode(processTerminal.result)})`,
                // A launcher exit supplies no target exec errno (notably systemd-run).
                details: { spawnFailure: classifySpawnFailure(undefined),
                    establishmentFailure: await establishmentFailure(processTerminal.result,
                        spec.mode.kind === 'managedSpawn' ? spec.mode.port : undefined) } });
        };
        async function establishmentFailure(result: PluginProcessResult | undefined, declaredPort?: number): Promise<LocalServiceEstablishmentFailureV1> {
            const observed = result?.termination.observed;
            const stderr = result ? Buffer.from(spec.mode.kind === 'managedSpawn' && spec.interactiveTerminal
                ? result.stdout : result.stderr).toString('utf8') : '';
            // Retained stderr can end in a runtime footer, stack or error metadata.
            // Keep the latest error summary, otherwise the latest substantive line.
            let lastMeaningfulLine: string | undefined;
            let lastErrorLine: string | undefined;
            let pythonFrame = false;
            for (const rawLine of stderr.split(/\r\n?|\n/u)) {
                const line = rawLine.trim();
                if (/^File ".+", line \d+(?:, in .+)?$/u.test(line)) {
                    pythonFrame = true;
                    continue;
                }
                // Python source excerpts and caret annotations belong to the preceding frame.
                if (pythonFrame && /^\s+\S/u.test(rawLine)) continue;
                pythonFrame = false;
                if (!line
                    || /^Node\.js v\d+\.\d+\.\d+(?:[-+]\S+)?$/u.test(line)
                    || /^\s+at\s+/u.test(rawLine)
                    || /^Traceback \(most recent call last\):$/u.test(line)
                    || /^\s+from\s+.+:\d+:in\s/u.test(rawLine)
                    || /^goroutine \d+ \[[^\]]+\]:$/u.test(line)
                    || /^\s+.+\.go:\d+(?:\s+\+0x[\da-f]+)?$/iu.test(rawLine)
                    || /^[\w./]+\.[\w.]+\([^)]*\)$/u.test(line)
                    || /^exit status \d+$/u.test(line)
                    || /^[{}\[\]];?$/u.test(line)
                    || /^[~^]+$/u.test(line)) continue;
                lastMeaningfulLine = line;
                if (/\b[\w.]*Error(?:\s+\[[^\]]+\])?:|\b[\w.]*Exception:|^(?:panic|fatal error):|\([^()]+(?:Error|Exception)\)$/iu.test(line)) lastErrorLine = line;
            }
            const lastLine = lastErrorLine ?? lastMeaningfulLine;
            const lastStderrLine = lastLine ? sanitizeExecDiagnosticText(lastLine, 2_048, {
                redactedValues: [...launchRedactedValues, ...(spec.mode.kind === 'managedSpawn'
                    ? readManagedServiceProcessCredentialRedactionValues(spec.mode.credential) : [])],
            }) : undefined;
            // Node uses EADDRINUSE on Linux/macOS/Windows; native Winsock also
            // reports WSAEADDRINUSE/10048. A bound port alone is not exit causality.
            const collision = /\b(?:EADDRINUSE|WSAEADDRINUSE)\b|address already in use|Only one usage of each socket address/iu.test(stderr);
            const parsedPort = collision ? Number(/\bport\s*:\s*(\d+)\b/iu.exec(stderr)?.[1]
                ?? /(?:listen|bind)[^\r\n]*:(\d+)\b/iu.exec(stderr)?.[1]) : NaN;
            // A Unix socket or named pipe can fail before the declared HTTP bind.
            // Its path/negative port contradicts attribution to a TCP listener.
            const nonTcpBind = /\bport\s*:\s*-\d+\b|\b(?:listen|bind)[^\r\n]*(?:\s|['"])(?:\/|\\)[^\s'"]+|\baddress\s*:\s*['"]?(?:\/|\\)/iu.test(stderr);
            const port = nonTcpBind ? undefined
                : Number.isSafeInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65_535
                    ? parsedPort : declaredPort;
            let sameProject: boolean | undefined;
            if (port !== undefined && (collision || !result)) {
                try {
                    const { scanPlatformLocalServices } = await import('@/daemon/local/services/inventory/platform/scan');
                    const scan = await scanPlatformLocalServices();
                    const listeners = scan.listeners.filter(listener => listener.port === port);
                    if (scope.kind === 'project' && scope.projectRoot) {
                        const roots = listeners.flatMap(listener => {
                            const cwd = listener.pid === undefined ? undefined : scan.processes.get(listener.pid)?.cwd;
                            return cwd ? [cwd] : [];
                        });
                        if (roots.some(root => isWorkspacePathWithin(scope.projectRoot!, root))) sameProject = true;
                        else if (listeners.length > 0 && roots.length === listeners.length) sameProject = false;
                    }
                } catch {
                    // Optional listener provenance cannot erase retained exit evidence.
                }
            }
            // Asked before the failed Start's cleanup ends what is left in the group.
            const rootPid = process ? readSupervisedPluginProcessIdForHost(process) : null;
            const leftInBackground = observed?.kind === 'exit' && observed.exitCode === 0 && hostPlatform !== 'win32'
                && rootPid !== null && probeProcessGroupLiveness(rootPid) === 'alive';
            if (leftInBackground) programLeftInBackground = true;
            return { cause: port !== undefined && (collision || !result) ? 'port_in_use'
                : leftInBackground ? 'program_left_in_background' : 'process_exited',
                ...processExitEvidence(observed),
                ...(lastStderrLine ? { lastStderrLine } : {}),
                ...(port !== undefined && (collision || !result) ? { port } : {}),
                ...(sameProject === undefined ? {} : { sameProject }) };
        }
        const rejectUnstartedProjectProcess = async (code: string): Promise<void> => {
            if (scope.kind !== 'project' || !process || readSupervisedPluginProcessIdForHost(process) !== null) return;
            // Node reports an OS spawn failure asynchronously without assigning a PID.
            // This authorized root never started, so it owns no descendant tree to stop.
            const result = await process.wait();
            await processTerminalObservation;
            if (result.termination.observed.kind !== 'failed') return;
            const diagnostic = result.termination.observed.diagnostic;
            process = null;
            processContainmentTerminated = true;
            throw new PluginError({ code, message: diagnostic.message, details: diagnostic.details });
        };
        const isGenerationUsable = (): boolean => {
            try {
                return scope.isOccurrenceCurrent() && !entry.lifecycle.signal.aborted;
            } catch {
                return false;
            }
        };
        const assertGenerationUsable = (): void => {
            if (!isGenerationUsable()) fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
        };
        const requireEndpoint = (): ManagedServiceProcessEndpoint => endpoint ?? fail(
            'plugin_managed_server_endpoint_unavailable',
            'Managed server endpoint detection is incomplete',
        );
        async function publishEndpointProjection(): Promise<void> {
            if (scope.kind === 'project' || scope.kind === 'machine') return;
            if (endpointProjectionPublication) {
                await endpointProjectionPublication;
                return;
            }
            const durability = params.durability;
            const sessionId = scope.sessionId;
            if (
                endpointProjectionToken
                || !durability
                || !sessionId
                || isStopping()
                || isStopped()
                || !endpoint
                || spec.mode.kind === 'native'
            ) return;
            const publication = (async () => {
                // The projection persists the address only; which policy admitted
                // it is re-derived from the record's own `mode` when it is read.
                const { hostPolicy: _hostPolicy, ...projectedEndpoint } = requireEndpoint();
                const common = {
                    sessionId,
                    pluginId: scope.pluginId,
                    contributionId: scope.contributionId,
                    ...(scope.operationId
                        ? { operationClaimId: scope.operationId }
                        : {}),
                    serverId: spec.id,
                    instanceId,
                    sourceCustody: scope.sourceCustody ?? (() => {
                        throw new PluginError({
                            code: 'plugin_managed_server_projection_custody_missing',
                            message: 'Managed server endpoint projection source custody is unavailable',
                        });
                    })(),
                    custodyOwner,
                    endpoint: projectedEndpoint,
                    createdAtMs: snapshot.startedAtMs ?? now(),
                };
                if (spec.mode.kind === 'managedSpawn') {
                    if (
                        snapshot.pid === null
                        || !processStartIdentity
                    ) {
                        return fail(
                            'plugin_managed_server_projection_custody_missing',
                            'Managed server endpoint projection requires exact process custody',
                        );
                    }
                    endpointProjectionToken =
                        await durability.publishEndpointProjection(Object.freeze({
                            ...common,
                            mode: 'managedSpawn',
                            process: Object.freeze({
                                pid: snapshot.pid,
                                startIdentity: processStartIdentity,
                            }),
                        }));
                    return;
                }
                endpointProjectionToken =
                    await durability.publishEndpointProjection(Object.freeze({
                        ...common,
                        mode: 'externalAttach',
                        process: null,
                    }));
            })();
            endpointProjectionPublication = publication;
            try {
                await publication;
            } finally {
                if (endpointProjectionPublication === publication) {
                    endpointProjectionPublication = null;
                }
            }
        }

        async function releaseEndpointProjection(): Promise<void> {
            if (scope.kind === 'project' || scope.kind === 'machine') return;
            if (endpointProjectionPublication) {
                await endpointProjectionPublication;
            }
            if (!endpointProjectionToken || !params.durability) return;
            const projectionToken = endpointProjectionToken;
            endpointProjectionRelease ??= params.durability
                .releaseEndpointProjection({
                    instanceId,
                    projectionToken,
                    sessionId: scope.sessionId!,
                    pluginId: scope.pluginId,
                })
                .then(() => {
                    if (endpointProjectionToken === projectionToken) {
                        endpointProjectionToken = null;
                    }
                })
                .finally(() => {
                    endpointProjectionRelease = null;
                });
            await endpointProjectionRelease;
        }

        const setUnhealthy = (code: string, diagnostic?: Pick<PluginDiagnosticData, 'message' | 'details'>): void => {
            if (snapshot.state === 'stopped') return;
            const retained = retainManagedServiceDiagnostic(snapshot, {
                ...diagnostic,
                code,
                severity: 'error',
            });
            setSnapshot({
                ...snapshot,
                state: 'unhealthy',
                ...retained,
            });
        };

        async function runBoundedHealthProbe(
            operation: (signal: AbortSignal) => Promise<boolean>,
            signal: AbortSignal | undefined,
            timeoutMs: number,
        ): Promise<boolean> {
            assertNotAborted(signal);
            assertGenerationUsable();
            if (lifecycleProbeController.signal.aborted) return false;
            const controller = new AbortController();
            let rejectForAbort: ((error: PluginError) => void) | null = null;
            const callerAbort = new Promise<never>((_resolve, reject) => {
                rejectForAbort = reject;
            });
            const abort = () => {
                controller.abort();
                rejectForAbort?.(new PluginError({
                    code: 'plugin_managed_server_aborted',
                    message: 'Managed server operation was aborted',
                }));
            };
            signal?.addEventListener('abort', abort, { once: true });
            let resolveForLifecycle: (() => void) | null = null;
            const lifecycleInterrupted = new Promise<false>((resolve) => {
                resolveForLifecycle = () => {
                    controller.abort();
                    resolve(false);
                };
                lifecycleProbeController.signal.addEventListener('abort', resolveForLifecycle, { once: true });
            });
            let timedOut = false;
            let timeout: ReturnType<typeof setTimeout> | null = null;
            const timeoutResult = new Promise<false>((resolve) => {
                timeout = setTimeout(() => {
                    timedOut = true;
                    controller.abort();
                    resolve(false);
                }, Math.max(1, timeoutMs));
                timeout.unref?.();
            });
            try {
                return await Promise.race([
                    operation(controller.signal),
                    timeoutResult,
                    callerAbort,
                    lifecycleInterrupted,
                ]);
            } catch (error) {
                if (signal?.aborted) {
                    return fail('plugin_managed_server_aborted', 'Managed server operation was aborted');
                }
                if (timedOut) return false;
                throw error;
            } finally {
                if (timeout) clearTimeout(timeout);
                signal?.removeEventListener('abort', abort);
                if (resolveForLifecycle) {
                    lifecycleProbeController.signal.removeEventListener('abort', resolveForLifecycle);
                }
            }
        }

        async function checkHealth(signal: AbortSignal | undefined, timeoutMs?: number, explicitNativeInspection = false): Promise<boolean> {
            assertNotAborted(signal);
            assertGenerationUsable();
            if (spec.mode.kind === 'native') {
                const observation = await inspectNative(signal, explicitNativeInspection);
                return observation.phase === 'running' && observation.readiness === 'ready';
            }
            const healthCheck = spec.healthCheck;
            if (!healthCheck) return true;
            const probeTimeoutMs = timeoutMs ?? healthCheck.timeoutMs;
            if (healthCheck.kind === 'command') {
                return await runBoundedHealthProbe(async (probeSignal) => {
                    if (!scope.exec) {
                        throw managedServiceUnavailable('project_command_health_authorization_unavailable', 'Project command-health admission is unavailable', { ...serviceIdentity, phase: 'managed_service.health' });
                    }
                    const result = await scope.exec.run({
                        executable: healthCheck.executable,
                        args: healthCheck.args,
                        timeoutMs: probeTimeoutMs,
                    }, { signal: probeSignal });
                    return result.termination.observed.kind === 'exit'
                        && result.termination.observed.exitCode === 0;
                }, signal, probeTimeoutMs);
            }
            return await runBoundedHealthProbe(async (probeSignal) => {
                const alternatives = healthCheck.alternatives ?? [{
                    target: healthCheck.target,
                    response: undefined,
                }];
                for (const alternative of alternatives) {
                    const leasedHeaders = healthCheck.resolveHeaders
                        ? await healthCheck.resolveHeaders(probeSignal)
                        : undefined;
                    if (
                        leasedHeaders?.isCurrent
                        && !await leasedHeaders.isCurrent(probeSignal)
                    ) {
                        return false;
                    }
                    const headers = { ...(healthCheck.headers ?? {}), ...(leasedHeaders?.headers ?? {}) };
                    const credentialHeader = spec.mode.kind === 'native' ? undefined : spec.mode.credential?.httpHeader;
                    const privateHeaderNames = new Set([
                        ...Object.keys(leasedHeaders?.headers ?? {}),
                        ...(credentialHeader ? [credentialHeader.name] : []),
                    ].map(name => name.trim().toLowerCase()));
                    let response: Response;
                    try {
                        response = await fetchWithCredentialRedirectRefusal(healthCheckUrl(
                            healthCheck, requireEndpoint(), alternative.target,
                        ), { method: 'GET', headers, signal: probeSignal }, fetchImpl, privateHeaderNames);
                    } catch (error) {
                        if (error instanceof CredentialRequestRedirectError) {
                            stopWatchdog();
                            setUnhealthy(error.code, { message: error.message, details: { status: error.status } });
                            await releaseEndpointProjection();
                        }
                        throw error;
                    }
                    try {
                        if (!response.ok) continue;
                        if (!alternative.response) return true;
                        const contentType = response.headers.get('content-type') ?? '';
                        if (!/^application\/(?:[^;]+\+)?json(?:\s*;|$)/iu.test(contentType)) {
                            continue;
                        }
                        const body = await response.json().catch(() => null);
                        if (readsManagedServiceHttpHealthResponse(
                            body,
                            alternative.response,
                        )) {
                            return true;
                        }
                    } finally {
                        // Status-only and rejected shaped probes both settle
                        // their bodies so repeating watchdogs retain no socket.
                        try {
                            await response.body?.cancel();
                        } catch {
                            // A consumed, locked, or aborted body is settled.
                        }
                    }
                }
                return false;
            }, signal, probeTimeoutMs);
        }

        async function scanOwnedTreeEndpoint(managedPid: number, signal: AbortSignal,
            minimumConfidence: ManagedEndpointConfidence, listenerOwnerPids?: readonly number[]) {
            const { scanPlatformLocalServices } = await import('@/daemon/local/services/inventory/platform/scan');
            assertNotAborted(signal);
            const scan = await waitWithAbort(scanPlatformLocalServices(listenerOwnerPids ? { listenerOwnerPids } : {}), signal);
            assertNotAborted(signal);
            await assertProcessRunning();
            assertGenerationUsable();
            const inventorySnapshot = normalizeLocalServiceScan({
                machineId: 'managed-service-endpoint-detection', now: now(), previous: null,
                listeners: scan.listeners, processes: scan.processes, workspaces: scan.workspaces,
            });
            const selected = selectManagedOwnedTreeEndpoint({
                // An owned wildcard listener also answers on this Machine's loopback.
                // Keep process-tree ownership/ambiguity checks; never admit a foreign interface.
                entries: inventorySnapshot.entries.filter(candidate => candidate.state === 'listening'
                    && (candidate.address.kind === 'loopback' || candidate.address.kind === 'wildcard')),
                managedPid, minimumConfidence,
            });
            const entry = selected ? inventorySnapshot.entries.find(({ id }) => id === selected.id) : undefined;
            return { selected, family: entry?.address.family, ownerPid: selected?.provenance?.process?.pid ?? null,
                complete: scan.diagnostics.length === 0 && (scan.socketOwnerReadFailures?.length ?? 0) === 0 };
        }

        async function observeOwnedTreeEndpoint(managedPid: number, signal: AbortSignal): Promise<boolean> {
            if (spec.mode.kind !== 'managedSpawn' || !spec.mode.endpointDetection) return false;
            const { minimumConfidence } = spec.mode.endpointDetection;
            // A found endpoint is re-confirmed from its owner's own sockets through the same
            // selector (P03-OVERBUILT-HUNT-5): a Machine-wide process walk every watchdog
            // interval only (re)discovers. Anything else falls back to that walk.
            const confirmed = endpoint && endpointOwnerPid !== null
                ? await scanOwnedTreeEndpoint(managedPid, signal, minimumConfidence, [endpointOwnerPid]) : null;
            const observed = confirmed?.complete && confirmed.selected?.port === endpoint?.port
                && confirmed.ownerPid === endpointOwnerPid
                ? confirmed : await scanOwnedTreeEndpoint(managedPid, signal, minimumConfidence);
            const { selected } = observed;
            endpointOwnerPid = observed.ownerPid;
            const host = selected && observed.family === 'ipv6'
                ? '::1' as const : '127.0.0.1' as const;
            endpoint = selected ? Object.freeze({ host, port: selected.port,
                baseUrl: host === '::1' ? `http://[::1]:${selected.port}` : `http://127.0.0.1:${selected.port}`,
                hostPolicy: 'ownedLoopback' as const }) : null;
            // A command may ignore its assigned PORT. Only the observed owned
            // listener can establish that the service uses its isolated slot.
            if (endpoint && portSource === 'assigned' && endpoint.port !== spec.mode.port) portSource = 'fixed';
            if (snapshot.baseUrl !== (endpoint?.baseUrl ?? null) || snapshot.port !== (endpoint?.port ?? null)) {
                setSnapshot({ ...snapshot, baseUrl: endpoint?.baseUrl ?? null, port: endpoint?.port ?? null });
            }
            if (!endpoint) await releaseEndpointProjection();
            return endpoint !== null;
        }

        const observesOptionalEndpoint = spec.mode.kind === 'managedSpawn' && spec.mode.endpointNone && Boolean(spec.mode.endpointDetection);

        async function watchdogTick(): Promise<void> {
            if (watchdogInFlight || isStopped() || (processTerminal && spec.mode.kind !== 'native')) return;
            const healthCheck = spec.healthCheck;
            if (!healthCheck && spec.mode.kind !== 'native' && !observesOptionalEndpoint) return;
            if (!isGenerationUsable()) {
                if (watchdogTimer) {
                    clearInterval(watchdogTimer);
                    watchdogTimer = null;
                }
                return;
            }
            watchdogInFlight = true;
            try {
                if (observesOptionalEndpoint && snapshot.pid !== null) {
                    try {
                        if (await observeOwnedTreeEndpoint(snapshot.pid, AbortSignal.any([entry.lifecycle.signal, lifecycleProbeController.signal]))) {
                            await publishEndpointProjection();
                        }
                    } catch {
                        if (!isStopping() && !isStopped() && !processTerminal && isGenerationUsable()) {
                            endpoint = null;
                            setSnapshot({ ...snapshot, baseUrl: null, port: null });
                            await releaseEndpointProjection();
                        }
                    }
                }
                // An address observation never establishes readiness for an endpoint-free lifetime.
                if (!healthCheck && spec.mode.kind !== 'native') return;
                const healthy = await checkHealth(undefined, healthCheck?.timeoutMs);
                // Native inspection admits and publishes its lifecycle facts itself.
                if (spec.mode.kind === 'native') return;
                if (healthy) {
                    consecutiveHealthMisses = 0;
                    if (!isStopped() && !processTerminal && isGenerationUsable()) {
                        recordHealthyProbe();
                        await publishEndpointProjection();
                    }
                    return;
                }
            } catch (error) {
                if (error instanceof CredentialRequestRedirectError) return;
                // A failed probe is one missed interval; the bounded watchdog decides terminal health truth.
            } finally {
                watchdogInFlight = false;
            }
            if (isStopped() || (processTerminal && spec.mode.kind !== 'native') || !isGenerationUsable() || spec.mode.kind === 'native') return;
            consecutiveHealthMisses += 1;
            if (consecutiveHealthMisses >= spec.watchdog.missedIntervals) {
                setUnhealthy('plugin_managed_server_watchdog_unhealthy');
                await releaseEndpointProjection();
            }
        }

        function startWatchdog(): void {
            if (nativeObservationSubscription || observesRequestOutages) return;
            if (watchdogTimer || (!spec.healthCheck && spec.mode.kind !== 'native' && !observesOptionalEndpoint)) return;
            const intervalMs = spec.watchdog.intervalMs;
            watchdogTimer = setInterval(() => { void watchdogTick(); }, intervalMs);
            watchdogTimer.unref?.();
            if (observesOptionalEndpoint) void watchdogTick();
        }

        function stopWatchdog(): void {
            if (!watchdogTimer) return;
            clearInterval(watchdogTimer);
            watchdogTimer = null;
        }

        async function releasePortReservation(): Promise<void> {
            const reservation = portReservation;
            if (!reservation) return;
            await reservation.release();
            if (portReservation === reservation) portReservation = null;
        }

        const nativeLogs = createManagedServiceNativeLogs({ signal: entry.lifecycle.signal,
            maxBytes: MANAGED_SERVICE_NATIVE_LOG_PAGE_BYTES,
            isCurrent: () => isGenerationUsable() && !observationDetached,
            redactedValues: () => [...launchRedactedValues, ...(spec.mode.kind === 'native' ? spec.mode.builtinLifecycle?.redactedValues ?? [] : [])
                .flatMap(rawCredential => readCredentialRedactionValues({ rawCredential }))],
            ...(spec.mode.kind === 'native' && (spec.mode.builtinLifecycle?.logs || !spec.mode.builtinLifecycle && spec.mode.lifecycle.logs) ? {
                async invoke(request: ManagedServiceNativeLogReadForHost | ManagedServiceNativeLogWatchForHost) {
                    if (spec.mode.kind !== 'native') return { kind: 'unavailable' as const, reason: 'unsupported' as const };
                    if (spec.mode.builtinLifecycle) return spec.mode.builtinLifecycle.logs!(request);
                    // The disclosure option is host-private, never a plugin SDK input.
                    const { allowIncompleteSecretMasking: _allowIncompleteSecretMasking, ...pluginRequest } = request;
                    return pluginRequest.kind === 'watch' ? spec.mode.lifecycle.logs!(spec.mode.instance, pluginRequest)
                        : spec.mode.lifecycle.logs!(spec.mode.instance, pluginRequest);
                },
            } : spec.mode.kind === 'managedSpawn' && spec.interactiveTerminal ? {
                async invoke(request: ManagedServiceNativeLogReadForHost | ManagedServiceNativeLogWatchForHost) {
                    return serviceTerminal ? serviceTerminal.logs(request) : { kind: 'unavailable' as const, reason: 'unavailable' as const };
                },
            } : {}),
        });
        const readNativeLogs = nativeLogs.read;

        async function collectNativeFailureOutput(signal?: AbortSignal): Promise<void> {
            if (spec.mode.kind !== 'native' || isStopping() || nativeStopped || !isGenerationUsable()) return;
            const mode = spec.mode;
            const logs = mode.builtinLifecycle
                ? mode.builtinLifecycle.logs?.bind(mode.builtinLifecycle)
                : mode.lifecycle.logs?.bind(mode.lifecycle, mode.instance);
            if (!logs) return;
            const outputSignal = AbortSignal.any([entry.lifecycle.signal, lifecycleProbeController.signal, ...(signal ? [signal] : [])]);
            if (outputSignal.aborted) return;
            try {
                const output = await readNativeLogs({ signal: outputSignal });
                if (outputSignal.aborted || isStopping() || nativeStopped || !isGenerationUsable()) return;
                if (output.kind === 'unavailable' && output.reason === 'unsupported') return;
                if (output.kind !== 'page') throw new Error('native_service_logs_unavailable');
                const message = output.page.text;
                if (message && !snapshot.diagnostics.some(item => item.code === 'native_service_output' && item.message === message)) {
                    setSnapshot({ ...snapshot, ...retainManagedServiceDiagnostic(snapshot, {
                        code: 'native_service_output', severity: 'info', message,
                    }) });
                }
            } catch {
                if (outputSignal.aborted || isStopping() || nativeStopped || !isGenerationUsable()) return;
                // Log failure cannot withdraw a separate native lifetime observation.
                if (!snapshot.diagnostics.some(diagnostic => diagnostic.code === 'native_service_logs_unavailable')) {
                    setSnapshot({ ...snapshot, ...retainManagedServiceDiagnostic(snapshot, {
                        code: 'native_service_logs_unavailable', severity: 'warning',
                    }) });
                }
            }
        }

        function validateNativeObservation(observation: ManagedServiceNativeObservationV1): void {
            if (!observation
                || !['running', 'stopped', 'unknown'].includes(observation.phase)
                || !['ready', 'not_ready', 'not_reported'].includes(observation.readiness)
                || (observation.endpoint !== null && typeof observation.endpoint !== 'string')
                || (observation.displayName !== undefined && (typeof observation.displayName !== 'string' || observation.displayName.length === 0))) {
                throw managedServiceUnavailable('native_observation_invalid', 'Native observation is invalid', serviceIdentity);
            }
        }

        function nativeObservationState(observation: ManagedServiceNativeObservationV1): ManagedServiceProcessSnapshot['state'] {
            return observation.phase === 'stopped'
                ? hasProvenManagedProcessTermination() ? 'stopped' : 'unhealthy'
                : observation.phase === 'unknown' ? 'unhealthy'
                    : observation.readiness === 'ready' ? 'healthy'
                        : spec.mode.kind === 'native' && spec.mode.observationOnly && observation.readiness === 'not_ready' ? 'unhealthy' : 'running';
        }

        async function inspectNative(signal?: AbortSignal, explicitFailureOutput = false,
            pushed?: ManagedServiceNativeObservationV1, clearExpectedDown = false): Promise<ManagedServiceNativeObservationV1> {
            if (spec.mode.kind !== 'native') {
                throw managedServiceUnavailable('native_lifecycle_unavailable', 'Native lifecycle is unavailable', serviceIdentity);
            }
            assertNotAborted(signal);
            assertGenerationUsable();
            const wasFailed = snapshot.state === 'unhealthy' || snapshot.nativePhase === 'stopped';
            try {
                const observation = pushed ?? await waitWithAbort(spec.mode.builtinLifecycle
                    ? spec.mode.builtinLifecycle.inspect({ signal })
                    : spec.mode.lifecycle.inspect(spec.mode.instance, { signal }), signal);
                assertNotAborted(signal);
                assertGenerationUsable();
                validateNativeObservation(observation);
                // A delayed read cannot supersede an already authoritative stop witness.
                if (nativeStopped || isStopped() && !spec.mode.observationOnly) {
                    return observation;
                }
                endpoint = observation.endpoint === null
                    ? null
                    : parseManagedServiceEndpointUrl(observation.endpoint, 'ownedLoopback');
                // Native resource death is not settlement of a still-owned starter tree.
                const state = nativeObservationState(observation);
                if (state === 'stopped' && !spec.mode.observationOnly && (!wasFailed || explicitFailureOutput)) {
                    // Publishing terminal custody lets the managed owner begin cleanup.
                    // Withdraw serving first, then read output before terminal cleanup retires IO.
                    setSnapshot({ ...snapshot, state: 'unhealthy', nativePhase: observation.phase,
                        readiness: observation.readiness, baseUrl: null, port: null });
                    await collectNativeFailureOutput(signal);
                    assertNotAborted(signal);
                    assertGenerationUsable();
                    if (nativeStopped || isStopped()) return observation;
                }
                const next = {
                    ...snapshot,
                    state,
                    readiness: observation.readiness,
                    nativePhase: observation.phase,
                    nativeDisplayName: observation.displayName,
                    nativeComposeServices: observation.composeServices,
                    baseUrl: endpoint?.baseUrl ?? null,
                    port: endpoint?.port ?? null,
                    ...(observation.phase === 'running' && observation.readiness === 'ready'
                        ? { lastHealthyAtMs: now() }
                        : {}),
                } satisfies ManagedServiceProcessSnapshot;
                // An external start retires the old stop intent at the same
                // owner that publishes native liveness. Equal running reads
                // during an admitted Stop must keep its pending intent.
                if (clearExpectedDown || observation.phase === 'running' && snapshot.nativePhase !== 'running') delete next.expectedDown;
                if (snapshot.state !== next.state
                    || snapshot.readiness !== next.readiness
                    || snapshot.nativePhase !== next.nativePhase
                    || snapshot.nativeDisplayName !== next.nativeDisplayName
                    || JSON.stringify(snapshot.nativeComposeServices) !== JSON.stringify(next.nativeComposeServices)
                    || snapshot.expectedDown !== next.expectedDown
                    || snapshot.baseUrl !== next.baseUrl
                    || snapshot.port !== next.port) {
                    setSnapshot(next);
                } else if (snapshot.lastHealthyAtMs !== next.lastHealthyAtMs) {
                    // A diagnostic read retains fresh liveness without invalidating
                    // semantic lifecycle subscribers on every watchdog sample.
                    snapshot = freezeSnapshot(next);
                }
                if ((!spec.mode.builtinLifecycle?.observe || observation.phase !== 'unknown') && state !== 'stopped' && (!wasFailed || explicitFailureOutput) && (state === 'unhealthy' || observation.phase === 'stopped'
                    || explicitFailureOutput && observation.readiness === 'not_ready')) {
                    await collectNativeFailureOutput(signal);
                }
                return observation;
            } catch (error) {
                // Failure of a current native read withdraws its previous running evidence,
                // but cancellation/retirement cannot supersede settled native custody.
                if (!nativeStopped && snapshot.nativePhase !== 'stopped' && !isStopped() && !signal?.aborted
                    && !entry.lifecycle.signal.aborted && isGenerationUsable()) {
                    endpoint = null;
                    const code = 'plugin_managed_service_native_observation_failed';
                    if (snapshot.state !== 'unhealthy' || snapshot.nativePhase !== 'unknown'
                        || snapshot.readiness !== 'not_reported' || snapshot.baseUrl !== null || snapshot.port !== null
                        || !snapshot.diagnostics.some(diagnostic => diagnostic.code === code)) {
                        setSnapshot({ ...snapshot, state: 'unhealthy', nativePhase: 'unknown',
                            readiness: 'not_reported', baseUrl: null, port: null,
                            ...retainManagedServiceDiagnostic(snapshot, { code, severity: 'error' }) });
                    }
                    await releaseEndpointProjection();
                    if (!wasFailed || explicitFailureOutput) await collectNativeFailureOutput(signal);
                }
                throw error;
            }
        }

        let nativeStopped = false;
        let observationDetached = false;

        async function cleanup(): Promise<void> {
            if (!cleanupPromise) {
                if (spec.mode.kind === 'native' && spec.mode.observationOnly) observationDetached = true;
                lifecycleProbeController.abort();
                stopWatchdog();
                const attempt = (async () => {
                    const failures: ManagedServiceCleanupFailure[] = [];
                    await nativeLogs.dispose();
                    if (nativeObservationSubscription) {
                        await nativeObservationSubscription.dispose();
                        nativeObservationSubscription = null;
                    }
                    if (spec.mode.kind === 'native' && !spec.mode.observationOnly && !nativeStopped) {
                        if (snapshot.state === 'stopped') {
                            nativeStopped = true;
                        } else {
                            const result = spec.mode.builtinLifecycle
                                ? await spec.mode.builtinLifecycle.stop()
                                : await spec.mode.lifecycle.stop(spec.mode.instance);
                            if ('kind' in result) throwNativeServiceControlFailure(result);
                            nativeStopped = result.status === 'stopped';
                            if (!nativeStopped) {
                                try {
                                    nativeStopped = (await inspectNative()).phase === 'stopped';
                                } catch {
                                    // Uncertain observation retains custody.
                                }
                            }
                            if (!nativeStopped) {
                                return fail(
                                    'plugin_managed_server_termination_incomplete',
                                    'Native service stop is unconfirmed',
                                );
                            }
                        }
                        const state = hasProvenManagedProcessTermination() ? 'stopped' : 'unhealthy';
                        if (snapshot.state !== state || snapshot.nativePhase !== 'stopped') {
                            setSnapshot({ ...snapshot, state, nativePhase: 'stopped' });
                        }
                    }
                    if (!processDisposed) {
                        if (!process) {
                            processDisposed = true;
                        }
                        let processDisposalFailure: unknown = null;
                        if (process) {
                            try {
                                await process.dispose();
                                processContainmentTerminated = true;
                                // The canonical process handle only resolves
                                // disposal after its exact terminal result is
                                // available. Join that same waiter here so the
                                // managed-service snapshot and projection are
                                // decided from the terminal fact, not a later
                                // microtask scheduling accident.
                                await processTerminalObservation;
                            } catch (error) {
                                processDisposalFailure = error;
                            }
                        }
                        // The canonical process handle resolves `dispose()`
                        // and its terminal waiter from the same observed OS
                        // fact. Join that already-started waiter before
                        // deciding whether cleanup proved termination; merely
                        // returning from the termination request is not proof.
                        if (
                            process
                            && !hasProvenManagedProcessTermination()
                        ) {
                            // `dispose()` returning or a terminator reporting
                            // success does not establish that the exact child
                            // exited. Keep its projection, logs, port lease and
                            // host-private process custody until a real terminal
                            // observation arrives.
                            throw terminationIncomplete(processDisposalFailure);
                        }
                        if (process) processDisposed = true;
                        if (
                            processDisposalFailure !== null
                            && !(
                                isPluginError(processDisposalFailure)
                                && processDisposalFailure.code
                                    === 'plugin_exec_termination_incomplete'
                            )
                        ) {
                            failures.push({
                                phase: 'process',
                                cause: processDisposalFailure,
                            });
                        }
                    }
                    try {
                        await releaseEndpointProjection();
                    } catch (error) {
                        failures.push({
                            phase: 'endpointProjection',
                            cause: error,
                        });
                    }
                    if (!outputDisposed) {
                        try {
                            outputSubscription?.dispose();
                            outputDisposed = true;
                        } catch (error) {
                            failures.push({
                                phase: 'outputSubscription',
                                cause: error,
                            });
                        }
                    }
                    if (!logClosed) {
                        try {
                            await durableLog?.close();
                            logClosed = true;
                        } catch (error) {
                            failures.push({
                                phase: 'durableLog',
                                cause: error,
                            });
                        }
                    }
                    try {
                        await releasePortReservation();
                    } catch (error) {
                        failures.push({
                            phase: 'portReservation',
                            cause: error,
                        });
                    }
                    if (failures.length > 0) {
                        throw managedServiceCleanupAggregate(failures);
                    }
                    const release = retainedLaunchRelease;
                    await release?.();
                    retainedLaunchRelease = null;
                    if (processDisposed && !isStopped() && !(spec.mode.kind === 'native' && spec.mode.observationOnly)) {
                        setSnapshot({ ...snapshot, state: 'stopped' });
                    }
                    if (observationDetached) {
                        healthListeners.clear();
                        snapshotListeners.clear();
                    }
                })();
                cleanupPromise = attempt;
                try {
                    await attempt;
                } finally {
                    if (cleanupPromise === attempt) cleanupPromise = null;
                    if (spec.mode.kind === 'native' && !observationDetached && !nativeStopped && !isStopped() && isGenerationUsable()) {
                        startWatchdog();
                    }
                }
                return;
            }
            await cleanupPromise;
        }

        const establishHandle = async (): Promise<
            ManagedServiceProcessHandle
        > => {
        if (spec.mode.kind === 'native') {
            if (custodyOwner !== 'daemon') {
                throw managedServiceUnavailable('native_daemon_custody_required', 'Native lifetime requires daemon custody', serviceIdentity);
            }
            assertGenerationUsable();
            if (spec.mode.observationOnly) {
                // Plan 41 activated this exact generation once. Observation can never
                // acquire a starter or recreate an absent/stopped deployment.
                if (!spec.mode.builtinLifecycle) throw managedServiceUnavailable('deployment_native_observation_unavailable', 'Deployment native observation is unavailable', serviceIdentity);
            } else if (scope.kind === 'project' && spec.authorizeLaunch) {
                const launch = await spec.authorizeLaunch({ endpoint: null, signal: entry.lifecycle.signal });
                retainLaunchDiagnostics(launch);
                try {
                    assertGenerationUsable();
                    assertNotAborted(entry.lifecycle.signal);
                } catch (error) {
                    await launch.release();
                    throw error;
                }
                let startRequired = true;
                if (spec.mode.builtinLifecycle) {
                    // Recovery first observes the surviving native resource. Unknown is
                    // retained as unknown, never permission to run a replacement starter.
                    retainLaunch(launch.release);
                    const incumbent = await spec.mode.builtinLifecycle.inspect({ signal: entry.lifecycle.signal });
                    startRequired = incumbent.phase === 'stopped';
                    if (startRequired) await spec.mode.builtinLifecycle.prepareStart?.({ signal: entry.lifecycle.signal });
                }
                assertGenerationUsable();
                assertNotAborted(entry.lifecycle.signal);
                if (startRequired) {
                    const linuxProcessLaunchScope = hostPlatform === 'linux' ? await prepareCgroupProcessLaunchScope() : null;
                    assertGenerationUsable();
                    assertNotAborted(entry.lifecycle.signal);
                    process = spawnAuthorizedHostExecLaunchForHost({ ...launch, processOwnerTag }, {
                        readSpawnFailureLimits: params.readSpawnFailureLimits,
                        signal: entry.lifecycle.signal, retainLaunch, linuxProcessLaunchScope,
                    }).handle;
                    if (readSupervisedPluginProcessIdForHost(process) !== null) spec.mode.builtinLifecycle?.markStarted?.();
                }
            } else if (scope.exec && spec.launch) {
                const ownerInstall = installManagedProcessCustodyForHost(scope.exec, spec.launch, null, undefined, processOwner);
                try { process = await scope.exec.spawn(spec.launch, { signal: entry.lifecycle.signal }); }
                finally { ownerInstall.dispose(); }
            } else {
                throw managedServiceUnavailable('native_launch_authorization_unavailable', 'Native launch admission is unavailable', serviceIdentity);
            }
            observeSpawnedProcessTerminal();
            await rejectUnstartedProjectProcess('native_service_start_failed');
            if (spec.mode.builtinLifecycle && process) {
                // A PID-less OS spawn failure was rejected above and never
                // acquired native custody. Retain uncertainty for actual starters.
                spec.mode.builtinLifecycle.markStarted?.();
                // Detached up is a finite starter. Its exit does not decide resource death;
                // join it before the first post-launch native observation instead.
                const result = await waitWithAbort(process.wait(), entry.lifecycle.signal);
                if (result.termination.observed.kind !== 'exit' || result.termination.observed.exitCode !== 0) {
                    if (result.termination.observed.kind === 'failed') {
                        throw new PluginError({ code: 'native_service_start_failed',
                            message: result.termination.observed.diagnostic.message,
                            details: result.termination.observed.diagnostic.details });
                    }
                    throw new PluginError({ code: 'native_service_start_failed', message: 'Native starter failed',
                        details: { spawnFailure: classifySpawnFailure(undefined), establishmentFailure: await establishmentFailure(result) } });
                }
                await process.dispose();
                processContainmentTerminated = true;
                await processTerminalObservation;
            }
            if (spec.mode.builtinLifecycle?.observe) {
                nativeObservationSubscription = await spec.mode.builtinLifecycle.observe(observation => {
                    // Preserve event order (including die/restart before a later
                    // running reconcile) and new-failure diagnostic deduplication.
                    nativeObservationDelivery = nativeObservationDelivery.then(async () => {
                        if (lifecycleProbeController.signal.aborted || !isGenerationUsable()) return;
                        await inspectNative(entry.lifecycle.signal, false, observation);
                    }).catch(() => {});
                }, { signal: lifecycleProbeController.signal });
                await nativeObservationDelivery;
            } else await inspectNative(entry.lifecycle.signal);
            startWatchdog();
        } else if (spec.mode.kind === 'managedSpawn') {
            let managedProcessCustody: ProcessCustodySpawnSpec | null = null;
            if (hostPlatform === 'win32' && !spec.interactiveTerminal) {
                // Windows managed spawn is real job custody — but it is
                // fail-closed about its helper: without the staged custody
                // runtime the host cannot prove containment, so it refuses
                // to spawn at all rather than owning an uncontained tree.
                const custodyExecutablePath = (
                    params.resolveProcessCustodyRuntimeExecutable
                    ?? resolveProcessCustodyRuntimeExecutable
                )();
                if (!custodyExecutablePath) {
                    return fail(
                        'plugin_managed_server_custody_failed',
                        'Managed server process-tree custody helper is unavailable on Windows',
                    );
                }
                managedProcessCustody = Object.freeze({
                    jobName: createWindowsJobCustodyName(instanceId),
                    executablePath: custodyExecutablePath,
                    handshakePath: createProcessCustodyHandshakePath(),
                });
            }
            if (!spec.mode.endpointDetection && !spec.mode.endpointNone) {
                const host = normalizeLoopbackHost(
                    spec.mode.host ?? '127.0.0.1',
                );
                const declaredEndpoint = spec.mode.baseUrl
                    ? parseManagedServiceEndpointUrl(spec.mode.baseUrl, 'ownedLoopback')
                    : null;
                if (declaredEndpoint && (
                    declaredEndpoint.host !== host
                    || (
                        spec.mode.port !== undefined
                        && declaredEndpoint.port
                            !== validatePort(spec.mode.port)
                    )
                )) {
                    return fail(
                        'plugin_managed_server_endpoint_invalid',
                        'Managed server base URL must match its selected loopback host and port',
                    );
                }
                const preferredPort = declaredEndpoint?.port
                    ?? (spec.mode.port === undefined
                        ? undefined
                        : validatePort(spec.mode.port));
                const requestedEndpoint = declaredEndpoint
                    ?? (preferredPort === undefined
                        ? null
                        : Object.freeze({
                            host,
                            port: preferredPort,
                            baseUrl: host === '::1'
                                ? `http://[::1]:${preferredPort}`
                                : `http://${host}:${preferredPort}`,
                            hostPolicy: 'ownedLoopback' as const,
                        }));
                if (spec.healthCheck?.kind === 'http') {
                    if (requestedEndpoint) {
                        validateHealthCheckTargets(spec.healthCheck, requestedEndpoint);
                    } else if (spec.healthCheck.target?.kind === 'url') {
                        return fail(
                            'plugin_managed_server_endpoint_denied',
                            'Managed server health checks must target the supervised loopback endpoint',
                        );
                    }
                }
                try {
                    portReservation = await reservePort(
                        host,
                        preferredPort,
                        entry.lifecycle.signal,
                    );
                } catch (error) {
                    assertNotAborted(entry.lifecycle.signal);
                    const collision = error !== null
                        && typeof error === 'object'
                        && 'code' in error
                        && error.code === 'EADDRINUSE';
                    if (
                        preferredPort === undefined
                        || spec.mode.onPortCollision !== 'fallback'
                        || !collision
                    ) {
                        throw new PluginError({ code: 'plugin_managed_server_port_unavailable',
                            message: 'The selected managed server port is unavailable',
                            failureCause: projectActionFailureCauseV1(error, 'managed_service.port'),
                            ...(collision && preferredPort !== undefined ? { details: {
                                establishmentFailure: await establishmentFailure(undefined, preferredPort),
                            } } : {}) });
                    }
                    portReservation = await reservePort(
                        host,
                        undefined,
                        entry.lifecycle.signal,
                    );
                }
                assertGenerationUsable();
                assertNotAborted(entry.lifecycle.signal);
                if (portReservation.host !== host) {
                    return fail(
                        'plugin_managed_server_port_unavailable',
                        'The selected managed server port belongs to another loopback host',
                    );
                }
                const port = validatePort(portReservation.port);
                endpoint = Object.freeze({
                    host,
                    port,
                    baseUrl: declaredEndpoint
                        && declaredEndpoint.port === port
                        ? declaredEndpoint.baseUrl
                        : host === '::1'
                            ? `http://[::1]:${port}`
                            : `http://${host}:${port}`,
                    hostPolicy: 'ownedLoopback' as const,
                });
                setSnapshot({
                    ...snapshot,
                    baseUrl: endpoint.baseUrl,
                    port: endpoint.port,
                });
                if (spec.healthCheck?.kind === 'http') {
                    validateHealthCheckTargets(spec.healthCheck, endpoint);
                }
            }
            const request = scope.kind === 'project' || scope.kind === 'machine' ? null : launchRequest(spec, endpoint);
            if (custodyOwner === 'sessionRunner') {
                if (scope.kind === 'project' || scope.kind === 'machine' || !request || !scope.sessionId || !params.authorizeRunnerSupervision) {
                    return fail(
                        'plugin_managed_server_authorization_unavailable',
                        'Runner-owned managed server launch authorization is unavailable',
                    );
                }
                const authorization = preparedRunnerSupervision ?? await params.authorizeRunnerSupervision({
                    mode: 'managedSpawn',
                    sessionId: scope.sessionId,
                    pluginId: scope.pluginId,
                    contributionId: scope.contributionId,
                    ...(scope.operationId
                        ? { operationClaimId: scope.operationId }
                        : {}),
                    serverId: spec.id,
                    occurrenceId: scope.occurrenceId,
                    executable: request.executable,
                    environmentKeys: Object.freeze(Object.keys(request.env ?? {}).sort()),
                    signal: entry.lifecycle.signal,
                });
                if (authorization.mode !== 'managedSpawn') {
                    return fail(
                        'plugin_managed_server_authorization_unavailable',
                        'Runner-owned managed server launch authorization is unavailable',
                    );
                }
                if (authorization.launch.kind === 'daemonResolved') {
                    supervisionLaunch = authorization.launch.value;
                } else {
                    if (
                        request.executable.kind
                            !== 'packaged-runtime-binary'
                    ) {
                        return fail(
                            'plugin_managed_server_executable_unavailable',
                            'Runner packaged-runtime authorization does not match the requested executable',
                        );
                    }
                    if (!params.resolveRunnerPackagedRuntimeExecutable) {
                        return fail(
                            'plugin_managed_server_executable_unavailable',
                            'Exact runner packaged runtime resolution is unavailable',
                        );
                    }
                    const command = await params
                        .resolveRunnerPackagedRuntimeExecutable(
                            request.executable,
                        );
                    if (!command || !isAbsolute(command)) {
                        return fail(
                            'plugin_managed_server_executable_unavailable',
                            'Runner packaged runtime is unavailable',
                        );
                    }
                    supervisionLaunch = Object.freeze({
                        command,
                        args: Object.freeze([]),
                        env: Object.freeze({ PATH: '' }),
                    });
                }
                assertGenerationUsable();
                assertNotAborted(entry.lifecycle.signal);
            }
            const spawnAuthorized = async (
                launch: PluginExecSpawnRequest | null,
            ): Promise<PluginProcessHandle> => {
                if (scope.kind === 'project' || scope.kind === 'machine') {
                    if (!spec.authorizeLaunch) {
                        throw managedServiceUnavailable('project_launch_authorization_unavailable', 'Project launch admission is unavailable', serviceIdentity);
                    }
                    const authorized = await spec.authorizeLaunch({ endpoint, signal: entry.lifecycle.signal });
                    // The capture exists before any Process does. Establishment cleanup owns both.
                    retainLaunch(authorized.release);
                    retainLaunchDiagnostics(authorized);
                    assertGenerationUsable();
                    assertNotAborted(entry.lifecycle.signal);
                    if (spec.interactiveTerminal) {
                        const terminal = spec.interactiveTerminal;
                        serviceTerminal = await terminal.sessions.spawnManagedService({ terminalKey: terminal.terminalKey,
                            custody: terminal.custody, signal: entry.lifecycle.signal,
                            launch: { ...authorized, env: { ...authorized.env, [PROCESS_OWNER_ENV_KEY]: processOwnerTag } } });
                        projectWindowsJobName = serviceTerminal.windowsJobName;
                        terminalView = { kind: 'terminal_view', machineId: terminal.custody.machineId,
                            terminalId: serviceTerminal.terminalId, terminalKey: terminal.terminalKey,
                            cwd: serviceTerminal.cwd, interactive: true };
                        return serviceTerminal.process;
                    }
                    const linuxProcessLaunchScope = hostPlatform === 'linux' ? await prepareCgroupProcessLaunchScope() : null;
                    assertGenerationUsable();
                    assertNotAborted(entry.lifecycle.signal);
                    return spawnAuthorizedHostExecLaunchForHost({ ...authorized, processOwnerTag }, {
                        ...(scope.kind === 'project' && custodyOwner === 'daemon' ? { serviceOutputLifetime: { serviceId: spec.id } } : {}),
                        endsWholeProcessGroup: true,
                        readSpawnFailureLimits: params.readSpawnFailureLimits,
                        signal: entry.lifecycle.signal,
                        retainLaunch,
                        linuxProcessLaunchScope,
                        ...(managedProcessCustody ? { processCustody: managedProcessCustody } : {}),
                    }).handle;
                }
                if (!launch) {
                    throw managedServiceUnavailable('managed_launch_authorization_unavailable', 'Managed launch admission is unavailable', serviceIdentity);
                }
                const authorizedLaunchRequest = supervisionLaunch
                    && params.transformRunnerManagedSpawnEnvironment
                    ? Object.freeze({
                        ...launch,
                        env: params.transformRunnerManagedSpawnEnvironment(
                            Object.freeze({ ...(launch.env ?? {}) }),
                        ),
                    })
                    : launch;
                const preauthorization = supervisionLaunch
                    ? (params.installPreauthorizedSpawn
                        ?? installPreauthorizedPluginExecSpawnForHost)(
                        scope.exec,
                        authorizedLaunchRequest,
                        supervisionLaunch,
                        scope.authorizePreparedLaunch
                            ? (launch, signal) => scope.authorizePreparedLaunch!(launch, signal, scope.nativeLaunch)
                            : undefined,
                    )
                    : null;
                const custodyInstall = installManagedProcessCustodyForHost(
                        scope.exec,
                        authorizedLaunchRequest,
                        managedProcessCustody,
                        scope.independentInvocation ? {
                            signal: entry.lifecycle.signal,
                            isOccurrenceCurrent: scope.isOccurrenceCurrent,
                            ...(scope.resolveManagedExecutable ? {
                                resolveManagedExecutable: scope.resolveManagedExecutable,
                            } : {}),
                        } : undefined,
                        processOwner,
                        scope.executionKind,
                        // Finite daemon invocations (including preflight) have no successor.
                        // Session and independently retained services have their own lifetime.
                        custodyOwner === 'daemon' && !scope.sessionId && !scope.independentInvocation
                            && !scope.executionKind ? true : undefined,
                    );
                try {
                    // Runner qualifiers belong to the original proxy Exec;
                    // its prepared authorizer consumes them, not physical Exec.
                    return await scope.exec.spawn(
                        authorizedLaunchRequest,
                        { signal: entry.lifecycle.signal,
                            ...(!scope.authorizePreparedLaunch && scope.nativeLaunch
                                ? { nativeLaunch: scope.nativeLaunch } : {}) },
                    );
                } finally {
                    preauthorization?.dispose();
                    custodyInstall?.dispose();
                }
            };
            assertGenerationUsable();
            assertNotAborted(entry.lifecycle.signal);
            await releasePortReservation();
            assertGenerationUsable();
            assertNotAborted(entry.lifecycle.signal);
            process = await spawnAuthorized(request);
            // Custody begins at spawn return. Start terminal observation before
            // any later log, projection, endpoint, or health setup can fail.
            observeSpawnedProcessTerminal();
            await rejectUnstartedProjectProcess('plugin_managed_server_process_exited');
            let custodyFacts: SupervisedPluginProcessCustody | null = null;
            if (managedProcessCustody) {
                const custodyWaitStartedAt = performance.now();
                // The helper writes the handshake only after the target was
                // assigned to the occurrenceId-unique job and resumed, so these
                // facts are the custody-established fact. Without them the
                // establishment fails before any projection or use.
                custodyFacts = await waitForSupervisedPluginProcessCustody({
                    custody: managedProcessCustody,
                    signal: entry.lifecycle.signal,
                });
                assertNotAborted(entry.lifecycle.signal);
                if (!custodyFacts) {
                    return fail(
                        'plugin_managed_server_custody_failed',
                        'Managed server job custody could not be established',
                    );
                }
                logger.infoFile('[PluginExec] Launch preparation phase', {
                    phase: 'target_resume_acknowledged',
                    launcherPid: readSupervisedPluginProcessIdForHost(process),
                    targetPid: custodyFacts.targetPid,
                    durationMs: Math.round(performance.now() - custodyWaitStartedAt),
                });
            }
            const processId = custodyFacts
                ? custodyFacts.targetPid
                : readSupervisedPluginProcessIdForHost(process);
            if (scope.kind === 'project') {
                projectBirthWitness = processId === null ? null : await captureProcessBirthWitness(processId);
                if (!projectBirthWitness) {
                    await assertProcessRunning();
                    return fail('plugin_managed_server_process_identity_unavailable',
                        'Managed service process birth could not be observed');
                }
                projectWindowsJobName = custodyFacts?.jobName ?? projectWindowsJobName;
            }
            if (entry.lifecycle.signal.aborted) {
                return fail('plugin_managed_server_aborted', 'Managed server operation was aborted');
            }
            // The program exists from here on, whether or not it ever opens its port.
            setSnapshot({ ...snapshot, pid: processId });
            if (spec.mode.endpointDetection && !spec.mode.endpointNone) {
                if (processId === null) {
                    return fail(
                        'plugin_managed_server_endpoint_unavailable',
                        'Managed server endpoint detection requires an observable process id',
                    );
                }
                const managedPid = processId;
                const deadlineController = new AbortController();
                const disarmDeadline = spec.startupTimeoutMs === undefined ? undefined
                    : armDeadlineTimer(Date.now() + spec.startupTimeoutMs, () => deadlineController.abort());
                const signal = AbortSignal.any([
                    entry.lifecycle.signal, lifecycleProbeController.signal, deadlineController.signal,
                ]);
                try {
                    for (;;) {
                        assertNotAborted(entry.lifecycle.signal);
                        await assertProcessRunning();
                        assertGenerationUsable();
                        if (await observeOwnedTreeEndpoint(managedPid, signal)) break;
                        await delay(25, signal);
                    }
                } catch (error) {
                    assertNotAborted(entry.lifecycle.signal);
                    await assertProcessRunning();
                    if (!deadlineController.signal.aborted) throw error;
                } finally {
                    disarmDeadline?.();
                }
                if (!endpoint) {
                    return fail(
                        'plugin_managed_server_endpoint_unavailable',
                        'Managed server owned-tree endpoint was unavailable or ambiguous',
                    );
                }
                if (spec.healthCheck?.kind === 'http') {
                    validateHealthCheckTargets(spec.healthCheck, endpoint);
                }
            }
            if (params.durability) {
                try {
                    const pid = processId;
                    // Project recovery already captured its native birth. Only plugin
                    // endpoint projections consume this separate legacy string identity.
                    if (scope.kind !== 'project') {
                        if (custodyFacts) {
                            // Windows job custody IS the projection identity, separate
                            // from the target's birth witness retained for Project recovery.
                            processStartIdentity = formatWindowsJobCustodyStartIdentity(
                                custodyFacts.jobName,
                            );
                        } else {
                            processStartIdentity = pid === null || !params.captureProcessStartIdentity
                                ? null
                                : await params.captureProcessStartIdentity(pid);
                        }
                        if (pid === null || !processStartIdentity) {
                            fail(
                                'plugin_managed_server_custody_failed',
                                'Managed server process identity could not be captured safely',
                            );
                        }
                    }
                    if (spec.durableLog?.enabled) {
                        durableLog = await params.durability.openLog({
                            instanceId,
                            serverId: spec.id,
                            keepCount: spec.durableLog.keepCount,
                            secretValues: durableLogSecretValues(spec),
                            nowMs: snapshot.startedAtMs ?? now(),
                            onDiagnostic: (diagnostic) => {
                                setSnapshot({
                                    ...snapshot,
                                    ...retainManagedServiceDiagnostic(snapshot, diagnostic),
                                });
                            },
                        });
                        outputSubscription = process.onOutput((chunk) => {
                            durableLog?.write(chunk.stream, chunk.data);
                        });
                    }
                } catch (error) {
                    if (
                        isPluginError(error)
                        && error.code === 'plugin_managed_server_custody_failed'
                    ) {
                        throw error;
                    }
                    fail(
                        'plugin_managed_server_custody_failed',
                        'Managed server custody could not be established',
                    );
                }
            }
        } else if (custodyOwner === 'sessionRunner') {
            if (scope.kind === 'project' || scope.kind === 'machine' || !scope.sessionId || !params.authorizeRunnerSupervision) {
                return fail(
                    'plugin_managed_server_authorization_unavailable',
                    'Runner-owned managed server attach authorization is unavailable',
                );
            }
            const authorization = await params.authorizeRunnerSupervision({
                mode: 'externalAttach',
                sessionId: scope.sessionId,
                pluginId: scope.pluginId,
                contributionId: scope.contributionId,
                ...(scope.operationId
                    ? { operationClaimId: scope.operationId }
                    : {}),
                serverId: spec.id,
                occurrenceId: scope.occurrenceId,
                signal: entry.lifecycle.signal,
            });
            if (authorization.mode !== 'externalAttach') {
                return fail(
                    'plugin_managed_server_authorization_unavailable',
                    'Runner-owned managed server attach authorization is unavailable',
                );
            }
        }

        const nativeControl = spec.mode.kind === 'native' && spec.mode.observationOnly
            ? spec.mode.builtinLifecycle : undefined;
        const expectNativeStop = () => {
            if (!isGenerationUsable() || snapshot.expectedDown === 'stop') return;
            setSnapshot({ ...snapshot, expectedDown: 'stop' });
            return () => {
                if (!isGenerationUsable() || snapshot.expectedDown !== 'stop') return;
                const next = { ...snapshot };
                delete next.expectedDown;
                setSnapshot(next);
            };
        };
        const handle: ManagedServiceProcessHandle = Object.freeze({
            snapshot: () => snapshot,
            ...(observesRequestOutages ? {
                reportRequestOutage(reason: import('./managedProviderRequestOutage').ManagedProviderRequestOutage) {
                    const accepts = () => snapshot.state === 'healthy' && !isStopping() && isGenerationUsable();
                    if (!accepts()) return false;
                    const markUnavailable = () => {
                        lifecycleProbeController.abort();
                        setUnhealthy(reason);
                    };
                    if (reason === 'plugin_managed_server_request_cancelled') {
                        // Every ended Run and stopped turn cancels its request. Others may be
                        // streaming through this child, so only a child that no longer answers is replaced.
                        void checkHealth(undefined).catch(() => false).then(answers => {
                            if (!answers && accepts()) markUnavailable();
                        });
                        return false;
                    }
                    markUnavailable();
                    return true;
                },
            } : {}),
            ...(terminalView ? { terminalView } : {}),
            get portSource() { return portSource; },
            get launchEnvironmentDiagnostics() { return launchEnvironmentDiagnostics; },
            get daemonBoundEnvironment() { return daemonBoundEnvironment; },
            nativeControlCapabilities: Object.freeze({ start: Boolean(nativeControl?.start),
                stop: Boolean(nativeControl?.stop), restart: Boolean(nativeControl?.restart) }),
            ...(nativeControl ? { expectNativeStop } : {}),
            readNativeLogs,
            watchNativeLogs: nativeLogs.watch,
            observeHealth(listener: (snapshot: ManagedServiceProcessHealthSnapshot) => void) {
                healthListeners.add(listener);
                try { listener(healthSnapshot); }
                catch { healthListeners.delete(listener); retainObserverFailure(); }
                return Object.freeze({ dispose() { healthListeners.delete(listener); } });
            },
            async inspectCurrentOccurrence(options?: Readonly<{ refresh?: true }>) {
                if (spec.mode.kind === 'native' && (!isStopped() || spec.mode.observationOnly)) await inspectNative(entry.lifecycle.signal, false,
                    options?.refresh ? await spec.mode.builtinLifecycle?.inspect({ signal: entry.lifecycle.signal, refresh: true }) : undefined);
                return snapshot;
            },
            observe: observeSnapshot,
            async waitUntilHealthy(options?: { timeoutMs?: number; signal?: AbortSignal }) {
                if ((spec.mode.kind === 'managedSpawn' && spec.mode.endpointNone && !spec.healthCheck)
                    || (spec.mode.kind === 'native' && snapshot.readiness === 'not_reported')) {
                    throw managedServiceUnavailable('readiness_unreported', 'Service has no reported readiness capability', { ...serviceIdentity, phase: 'managed_service.health' });
                }
                const timeoutMs = options?.timeoutMs;
                if (timeoutMs !== undefined && (
                    !Number.isSafeInteger(timeoutMs)
                    || timeoutMs
                        < MANAGED_SERVICE_NUMERIC_CONTRACT
                            .startupTimeoutMs.minimum
                )) {
                    return fail(
                        'plugin_managed_server_timeout_invalid',
                        'Managed server health deadline must be a positive safe integer',
                    );
                }
                const deadline = timeoutMs === undefined ? undefined : now() + timeoutMs;
                const deadlineController = new AbortController();
                const disarmDeadline = timeoutMs === undefined ? undefined
                    : armDeadlineTimer(Date.now() + timeoutMs, () => deadlineController.abort());
                const signal = AbortSignal.any([
                    ...(options?.signal ? [options.signal] : []),
                    entry.lifecycle.signal, lifecycleProbeController.signal, deadlineController.signal,
                ]);
                const assertWaitUsable = async (): Promise<void> => {
                    assertNotAborted(options?.signal);
                    assertGenerationUsable();
                    if (isStopping() || isStopped()) {
                        return fail('plugin_managed_server_stopped', 'Managed server handle is stopped');
                    }
                    await assertProcessRunning();
                };
                let explicitNativeInspection = true;
                try {
                    while (deadline === undefined || now() <= deadline) {
                        await assertWaitUsable();
                        if (deadlineController.signal.aborted) break;
                        let healthy = false;
                        const remainingMs = deadline === undefined ? undefined : Math.max(1, deadline - now());
                        try {
                            healthy = await waitWithAbort(checkHealth(
                                signal,
                                remainingMs === undefined ? undefined : spec.healthCheck
                                    ? Math.min(spec.healthCheck.timeoutMs, remainingMs)
                                    : remainingMs,
                                explicitNativeInspection,
                            ), signal);
                        } catch (error) {
                            await assertWaitUsable();
                            if (deadlineController.signal.aborted) break;
                            if (error instanceof CredentialRequestRedirectError) throw toPluginHttpRedirectFailure(error);
                            if (isPluginError(error)) throw error;
                        } finally {
                            explicitNativeInspection = false;
                        }
                        await assertWaitUsable();
                        if (deadlineController.signal.aborted) break;
                        if (healthy) {
                            if (spec.mode.kind !== 'native') {
                                recordHealthyProbe();
                            }
                            await publishEndpointProjection();
                            await assertWaitUsable();
                            startWatchdog();
                            return snapshot;
                        }
                        if (deadline !== undefined && now() >= deadline) break;
                        await delay(
                            deadline === undefined ? 25 : Math.min(25, Math.max(1, deadline - now())),
                            signal,
                        );
                    }
                } catch (error) {
                    await assertWaitUsable();
                    if (!deadlineController.signal.aborted) throw error;
                } finally {
                    disarmDeadline?.();
                }
                setUnhealthy('plugin_managed_server_health_timeout');
                return fail(
                    'plugin_managed_server_health_timeout',
                    'Managed server did not become healthy before its startup timeout',
                );
            },
            async stop(options?: { signal?: AbortSignal }): Promise<ManagedServiceProcessStopResult> {
                assertNotAborted(options?.signal);
                if (spec.mode.kind === 'native' && spec.mode.observationOnly) {
                    assertGenerationUsable();
                    const result = await spec.mode.builtinLifecycle!.stop(options);
                    if ('kind' in result) throwNativeServiceControlFailure(result);
                    assertNotAborted(options?.signal);
                    const observation = await inspectNative(options?.signal);
                    if (result.status === 'accepted') {
                        return { status: observation.phase === 'stopped' ? 'stopped' : 'termination_incomplete' };
                    }
                    return result;
                }
                try {
                    await waitWithAbort(cleanup(), options?.signal);
                } catch (error) {
                    if (
                        isPluginError(error)
                        && error.code === 'plugin_managed_service_unavailable'
                        && error.details
                        && !Array.isArray(error.details)
                        && typeof error.details === 'object'
                        && 'reason' in error.details
                        && error.details.reason === 'stop_unsupported'
                    ) {
                        return Object.freeze({ status: 'unsupported' });
                    }
                    if (
                        isPluginError(error)
                        && error.code === 'plugin_managed_server_termination_incomplete'
                    ) {
                        return Object.freeze({ status: 'termination_incomplete' });
                    }
                    if (spec.mode.kind === 'native' && !options?.signal?.aborted && !isPluginError(error)) {
                        return Object.freeze({ status: 'termination_incomplete' });
                    }
                    throw error;
                }
                return Object.freeze({ status: spec.mode.kind !== 'externalAttach' ? 'stopped' : 'detached' });
            },
            async controlNative(operation: 'start' | 'stop' | 'restart', options?: { signal?: AbortSignal }): Promise<ManagedServiceNativeControlResult> {
                assertNotAborted(options?.signal);
                assertGenerationUsable();
                if (!nativeControl?.[operation]) {
                    return { kind: 'unsupported', reason: 'unsupported' };
                }
                // The native observation may arrive before its control reply.
                // Keep the admitted intent on this same snapshot, so that push
                // does not temporarily turn a deliberate stop into an outage.
                const undoExpectedStop = operation === 'stop' ? expectNativeStop() : undefined;
                let observation: ManagedServiceNativeObservationV1;
                try {
                    if (operation === 'stop') {
                        const result = await nativeControl.stop(options);
                        if ('kind' in result) throwNativeServiceControlFailure(result);
                        if (result.status === 'accepted') return { kind: 'accepted' };
                        if (result.status === 'termination_incomplete') return { kind: 'outcome_unknown' };
                        observation = { phase: 'stopped', readiness: 'not_reported', endpoint: null,
                            ...(snapshot.nativeDisplayName !== undefined ? { displayName: snapshot.nativeDisplayName } : {}),
                            ...(snapshot.nativeComposeServices !== undefined ? { composeServices: snapshot.nativeComposeServices } : {}) };
                    } else {
                        observation = await nativeControl[operation]!(options);
                    }
                } catch (error) {
                    undoExpectedStop?.();
                    throw error;
                }
                validateNativeObservation(observation);
                const state = nativeObservationState(observation);
                // A settled effect remains true after observation retirement. Only
                // current readers receive a newly published native snapshot.
                if (isGenerationUsable() && !options?.signal?.aborted) {
                    // Start/restart's accepted observation and desired state
                    // publish together: no intermediate stopped or stale-intent
                    // health fact reaches C1 between those two changes.
                    try { await inspectNative(options?.signal, false, observation, operation !== 'stop'); }
                    catch (error) { if (isGenerationUsable() && !options?.signal?.aborted) throw error; }
                }
                return { kind: 'observed', state };
            },
            async dispose(): Promise<void> {
                await cleanup();
            },
        });
        if (projectBirthWitness) projectRecovery.set(handle, { process: projectBirthWitness,
            ...(projectWindowsJobName ? { windowsJobName: projectWindowsJobName } : {}) });

        if (!spec.healthCheck && spec.mode.kind !== 'native') {
            // The no-health readiness commit fences through the same
            // currentness/stopping/running owners as the probed path: a process
            // that settled terminal while establishment was suspended keeps its
            // unhealthy observation and publishes nothing, instead of being
            // promoted over its own terminal fact.
            if (!isStopping() && !isStopped() && !processTerminal && isGenerationUsable()) {
                setSnapshot({
                    ...snapshot,
                    state: spec.mode.kind === 'managedSpawn' && spec.mode.endpointNone ? 'running' : 'healthy',
                    lastHealthyAtMs: spec.mode.kind === 'managedSpawn' && spec.mode.endpointNone ? null : now(),
                });
                await publishEndpointProjection();
                startWatchdog();
            }
        }
        return handle;
        };
        if (spec.mode.kind === 'native' && spec.mode.observationOnly && spec.mode.releaseObservation) {
            retainLaunch(spec.mode.releaseObservation);
        }
        const cleanupCustody = registerEstablishmentCleanup?.(cleanup, {
            snapshot: () => snapshot,
            observe: observeSnapshot,
            hasAcquiredCustody: () => process !== null || retainedLaunchRelease !== null,
        });
        try {
            return await establishHandle();
        } catch (error) {
            retainProjectEstablishmentFailure();
            try {
                await cleanup();
                cleanupCustody?.release();
            } catch (cleanupError) {
                throw Object.assign(managedServiceCleanupAggregate([
                    { phase: 'establishment', cause: error },
                    { phase: 'establishment', cause: cleanupError },
                ]), { failureCause: projectActionFailureCauseV1(error, 'managed_service.establishment') });
            }
            throw error;
        }
    }

    function bind(scope: ManagedServiceProcessScope): ManagedServiceProcessSupervisor {
        return Object.freeze({
            async prepareSpawn(request: Readonly<{ serverId: string; executable: PluginExecSpawnRequest['executable'];
                environmentKeys: readonly string[] }>, signal?: AbortSignal) {
                assertNotAborted(signal);
                if (!scope.isOccurrenceCurrent()) return fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
                if (custodyOwner !== 'sessionRunner' || scope.kind === 'project' || scope.kind === 'machine'
                    || !scope.sessionId || !params.authorizeRunnerSupervision) {
                    return fail('plugin_managed_server_authorization_unavailable', 'Runner-owned managed server launch authorization is unavailable');
                }
                const authorization = await params.authorizeRunnerSupervision({ mode: 'managedSpawn',
                    sessionId: scope.sessionId, pluginId: scope.pluginId, contributionId: scope.contributionId,
                    ...(scope.operationId ? { operationClaimId: scope.operationId } : {}),
                    serverId: request.serverId, occurrenceId: scope.occurrenceId,
                    executable: request.executable, environmentKeys: request.environmentKeys,
                    signal: signal ?? new AbortController().signal });
                assertNotAborted(signal);
                if (!scope.isOccurrenceCurrent()) return fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
                return authorization;
            },
            async supervise(spec: ManagedServiceProcessSpec, options?: {
                signal?: AbortSignal;
                runnerSupervision?: RunnerManagedServiceSupervisionAuthorization;
                registerEstablishmentCleanup?(
                    cleanup: () => Promise<void>,
                    observation: ManagedServiceEstablishmentCustodyObservation,
                ): Readonly<{ release(): void }>;
            }) {
                if (!scope.isOccurrenceCurrent()) {
                    return fail('plugin_generation_stale', 'Plugin occurrenceId is stale');
                }
                assertNotAborted(options?.signal);
                assertSpecId(spec.id);
                canonicalSpecFacts(spec);
                const entry: ManagedServiceProcessSupervision = {
                    lifecycle: new AbortController(),
                };
                const abort = (): void => entry.lifecycle.abort(
                    options?.signal?.reason,
                );
                options?.signal?.addEventListener('abort', abort, {
                    once: true,
                });
                try {
                    return await establish(
                        spec,
                        entry,
                        scope,
                        options?.registerEstablishmentCleanup,
                        options?.runnerSupervision,
                    );
                } finally {
                    options?.signal?.removeEventListener('abort', abort);
                }
            },
        });
    }

    return Object.freeze({ custodyOwner, bind,
        async captureProjectProcess(handle: ManagedServiceProcessHandle) {
            const retained = projectRecovery.get(handle);
            return retained ? captureManagedServiceProcessRecoveryRecord(handle.snapshot(), retained.process, retained.windowsJobName) : null;
        },
        async restoreProjectProcess(record: ManagedServiceProcessRecoveryRecord) {
            const handle = await restoreManagedServiceProcess(record);
            projectRecovery.set(handle, { process: record.process,
                ...(record.windowsJobName ? { windowsJobName: record.windowsJobName } : {}) });
            return handle;
        },
    });
}
