import { createManagedProviderAuthorityError, readManagedProviderAuthorityRefusalSite } from './managedProviderAuthorityError';
import { readFiniteCommandFailureDetailsV1 } from '@happier-dev/protocol/actions/operations/finiteCommandFailureV1';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readTeamCredentialRefusal } from '@/agent/runtime/bridges/executionRun/errors';
import { ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';
import { readAgentIsolationLaunchMaterialFailureCode } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { randomUUID } from 'node:crypto';
import { closeSync, openSync, writeSync } from 'node:fs';
import { createHostScmCommandRunner } from '@/scm/runtime';
import { repositoryCheckpointPhaseUnavailable, runRepositoryCheckpointPhaseHere } from '@/scm/checkpoints/repositoryCheckpointPhase';
import { isDeepStrictEqual } from 'node:util';
import { runConnectedAccountBindingStage, withConnectedAccountBindingDiagnostic } from '../connectedServices/purposeBindings/bindingDiagnostics';
import { readAccountConnectionProviderBrokerFailureDiagnostic } from '@/providers/broker/accountConnectionClient';
import { logger } from '@/ui/logger';
import { closeFilesystemEffectAfterResult } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { withExternalSessionFollowRequestId } from '@/session/external/followFailureDiagnostic';
import { readNativeStartupFailureDetail } from '@/agent/runtime/session/errors/nativeStartupFailureDetail';
import { HAPPIER_DISCUSSION_INVALIDATED_HOST_EVENT_ID_V1 } from '@happier-dev/protocol/plugins/events/hostV1';

import {
    isPluginError,
    PluginError,
    type JsonValue,
} from '@happier-dev/plugin-sdk';
import type {
    ManagedExecutableRef } from '@happier-dev/plugin-sdk/managed-services';
import type {
    PluginCancellationOptions,
    PluginServices } from '@happier-dev/plugin-sdk';
import type {
    HttpPreparedReadInput,
    HttpStreamResponse,
    PreparedHttpRead,
    PluginFetchCredentialBinding } from '@happier-dev/plugin-sdk/http';
import type {
    PluginInvocableActionId } from '@happier-dev/plugin-sdk/actions';
import type {
    McpClient as PluginMcpClient } from '@happier-dev/plugin-sdk/mcp';
import type {
    StorageTransaction,
} from '@happier-dev/plugin-sdk/storage';
import type {
    ProviderBindingStatusRequest,
    ProviderConnectionMutationRequest,
    ProviderConnectionsDescribeRequest,
    ProviderModelLoadRequest,
    ProviderModelProjectionRequest,
    ProviderModelsRequest,
    ProviderModelSettingsMutationRequest,
    ProviderProbeRequest,
    ProviderProfileMigrationConfirmRequest,
    ProviderProfileMigrationConflictConfirmRequest,
    ProviderProfileMigrationPreviewRequest,
    ProviderUsageRefreshRequest,
} from '@happier-dev/plugin-sdk/providers';
import type {
    RunnerDaemonManagedProviderBootstrapV1,
    RunnerDaemonManagedProviderRetentionV1,
    RunnerDaemonSharedGatewayHttpBindingV1,
    RunnerDaemonPluginServiceOperationV1,
    RunnerDaemonPluginServiceResultV1,
    RunnerDaemonPluginServiceSubscriptionEventV1,
    RunnerDaemonProviderTransitionPreparationV1,
} from '@/agent/runtime/session/process/agentRuntimeDaemonPluginServicesProtocol';
import {
    RunnerDaemonManagedProviderBootstrapV1Schema,
    RunnerDaemonFetchConnectedAccountPurposeV1Schema,
    RunnerDaemonProviderTransitionPreparationV1Schema,
    decodeRunnerDaemonPluginServiceWireValueV1,
    encodeRunnerDaemonPluginServiceWireValueV1,
    RUNNER_PLUGIN_SERVICES_UNTYPED_FAILURE_CODE,
    type RunnerDaemonPluginServiceWireInput,
} from '@/agent/runtime/session/process/agentRuntimeDaemonPluginServicesProtocol';
import {
    authorizePluginExecLaunchForHost,
    authorizeResolvedProjectExecLaunchForHost,
    admitAndPrepareAgentProjectForHost,
    issueAgentNativeLaunchQualifierForHost,
    resolveNativeExecutableForHost,
    resolvePluginExecPathForHost,
    resolvePluginExecSystemToolForHost,
    type HostResolvedSystemToolExecutable,
    type HostAgentNativeLaunchPreparation,
    type HostAuthorizedPluginExecLaunch,
} from '@/plugins/runtime/invocation/services/exec';
import { assertHostRequesterExecutionAdmissionForHost, resolveHostRequesterExecutionIdentityForLaunch,
    isHostAgentIsolationPolicyUnread, type HostAgentIsolationLaunchContext, type HostAgentIsolationLaunchKind } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { readSettledMachineIsolationPolicy } from '@/daemon/agentIsolation/sessionPreparation';
import type {
    AgentInvocationTurnAdmissionWitness,
} from '@/plugins/runtime/invocation/services/types';
import type {
    AgentExecutionRunRunnerBindingV1,
    AgentSessionRunnerBindingV1,
} from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import type {
    RunnerManagedProviderServerLaunchAuthority,
} from '@/plugins/runtime/invocation/services/runnerManagedServiceSupervisionAuthorization';
import {
    createExternalSessionsUnavailableCapabilities,
} from '@/session/external/privateContract';
import type {
    AgentRuntimeDaemonServiceAuthorityRunnerIdentity,
} from './sessionBridgeAuthorization';
import type { TrackedSession } from '@/daemon/types';
import {
    RunnerDaemonPluginServicesPreparationCauseV1Schema,
    type RunnerDaemonPluginServicesPreparationCauseV1,
    type AgentRuntimeDaemonServiceResponseV1,
} from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';

export function projectRunnerDaemonPluginServicesFailure(
    error: unknown,
    preparationStage?: RunnerDaemonPluginServicesPreparationCauseV1['stage'],
    options?: Readonly<{ preserveProviderError?: boolean }>,
): Extract<AgentRuntimeDaemonServiceResponseV1, { ok: false }>['error'] {
    const pluginError = isPluginError(error) ? error : null;
    const rawDetails = pluginError?.details;
    const details = isRecord(rawDetails) ? rawDetails : null;
    const candidateCode = pluginError
        ? pluginError.code
        : error && typeof error === 'object'
            ? Reflect.get(error, 'code')
            : undefined;
    const code = typeof candidateCode === 'string'
        && /^[a-z][a-z0-9_]{0,127}$/u.test(candidateCode)
        ? candidateCode
        : RUNNER_PLUGIN_SERVICES_UNTYPED_FAILURE_CODE;
    const finiteCommandFailure = readFiniteCommandFailureDetailsV1(code, rawDetails);
    const retainedCause = RunnerDaemonPluginServicesPreparationCauseV1Schema.safeParse(details?.cause);
    const providerError = pluginError && !options?.preserveProviderError
        ? undefined
        : ProviderErrorV1Schema.safeParse(pluginError ? details?.providerError : error).data;
    const admissionReasonCode = readAccountConnectionProviderBrokerFailureDiagnostic(error)?.admissionReasonCode;
    // Provider materialization already projects its original exception at the
    // adapter boundary. Consume that sanitized owner result through wrappers.
    const materialFailure = readAgentIsolationLaunchMaterialFailureCode(error);
    const actionCause = materialFailure
        ? { ...projectActionFailureCauseV1(error, 'agent_isolation.native_execution_preparation'), errorCode: materialFailure }
        : projectActionFailureCauseV1(error);
    const causeCode = RunnerDaemonPluginServicesPreparationCauseV1Schema.shape.code.safeParse(
        materialFailure ?? admissionReasonCode ?? actionCause.errorCode ?? candidateCode
        ?? (actionCause.errorClass === 'TypeError' || actionCause.errorClass === 'RangeError'
            || actionCause.errorClass === 'SyntaxError' ? actionCause.errorClass : undefined),
    );
    const cause: RunnerDaemonPluginServicesPreparationCauseV1 = retainedCause.success
        ? retainedCause.data
        : { code: causeCode.success ? causeCode.data : code,
            stage: preparationStage ?? 'dispatch' };
    const retryable = pluginError?.retryable ?? providerError?.retryable;
    const teamRefusal = readTeamCredentialRefusal(error);
    return {
        code,
        message: `Runner PluginServices ${preparationStage ? 'preparation' : 'operation'} failed (${cause.stage}: ${cause.code})`,
        cause,
        failureCause: teamRefusal && !('kind' in actionCause) ? { ...actionCause, nativeErrorReason: teamRefusal.reason } : actionCause,
        ...(retryable === undefined ? {} : { retryable }),
        ...(options?.preserveProviderError && providerError ? { providerError } : {}),
        ...(finiteCommandFailure ? { finiteCommandFailure } : {}),
    };
}

export function createRunnerDaemonPluginServicesPreparationError(
    error: unknown,
    stage: RunnerDaemonPluginServicesPreparationCauseV1['stage'],
    options?: Readonly<{ preserveProviderError?: boolean }>,
): PluginError {
    const failure = projectRunnerDaemonPluginServicesFailure(error, stage, options);
    return new PluginError({
        code: failure.code,
        message: failure.message,
        retryable: failure.retryable ?? true,
        details: { cause: { code: failure.cause?.code ?? failure.code, stage },
            ...(failure.providerError ? { providerError: failure.providerError } : {}),
            ...readManagedProviderAuthorityRefusalSite(error) },
        failureCause: failure.failureCause,
    });
}

/** File-only projection; the strict runner response keeps the public failure above. */
export function projectRunnerDaemonPluginServicesFailureDiagnostic(error: unknown) {
    return {
        cause: projectRunnerDaemonPluginServicesFailure(error).cause,
        ...readManagedProviderAuthorityRefusalSite(error),
        ...readAccountConnectionProviderBrokerFailureDiagnostic(error),
        ...readNativeStartupFailureDetail(error),
    };
}

type Invocation = {
    readonly key: string;
    readonly sessionId: string;
    readonly runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
    readonly retainedAgent: AgentExecutionRunRunnerBindingV1;
    readonly executionRunSnapshotId?: string;
    readonly runnerRetainedAgent?: AgentSessionRunnerBindingV1;
    readonly services: PluginServices;
    readonly bindDiscussionHostEvents?: (witness: AgentInvocationTurnAdmissionWitness | undefined) => PluginServices['events']['host'];
    readonly prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation;
    readonly readAgentProjectToPrepare?: () => HostAgentNativeLaunchPreparation | undefined;
    readonly isSetupLeftOut?: () => boolean;
    /** Whether this Run's launch waits for a person's answer about the Project's setup steps. */
    readonly watchProjectSetupQuestion?: (listener: (open: boolean) => void) => Readonly<{ dispose(): void }>;
    readonly prepareNativeOperation?: (signal: AbortSignal, cwd?: string,
        launch?: import('./executionRunNativeOperation').ExecutionRunLaunchInput) => Promise<import('./executionRunNativeOperation').ExecutionRunNativeOperation | undefined>;
    readonly readMemberTranscriptFilesystem?: () => Promise<import('@/plugins/runtime/context/transcripts/fileFollowGrants').MemberTranscriptFilesystemWithNativeHome | undefined>;
    readonly agentIsolation?: HostAgentIsolationLaunchContext;
    readonly managedProvider: ManagedProviderInvocation | null;
    managedProviderStart: Promise<void> | null;
    managedProviderMaterialization: Readonly<{
        endpointUrl: string;
        credentialPlaceholder: string | null;
        promise: Promise<unknown>;
    }> | null;
    readonly disposeOwner: () => void | Promise<void>;
    readonly controller: AbortController;
    readonly mcpClients: Map<string, PluginMcpClient>;
    readonly preparedHttpReads: Map<string, PreparedHttpRead>;
    readonly httpStreams: Map<string, Readonly<{
        lifetime: AbortController;
        opened: Promise<HttpStreamResponse>;
        next(): Promise<IteratorResult<Uint8Array>>;
    }>>;
    readonly memberTranscriptChannels: Map<string, import('@/rpc/handlers/fileSystem/filesystemEffectChannel').FilesystemEffectChannel>;
    readonly subscriptions: Map<string, Subscription>;
    readonly storageTransactions:
        Map<string, StorageTransactionState>;
    readonly systemToolResolutions: Map<string, HostResolvedSystemToolExecutable>;
    readonly execAuthorizations:
        Map<string, HostAuthorizedPluginExecLaunch>;
    readonly authorizeOperation: (
        witness: AgentInvocationTurnAdmissionWitness | undefined,
        options?: Readonly<{
            requireActiveTurn?: boolean;
        }>,
    ) => boolean | Promise<boolean>;
    readonly authorizeManagedProviderMaterialization: () =>
        boolean | Promise<boolean>;
    readonly executeCurrentGlobalAction:
        RunnerDaemonCurrentGlobalActionExecutor;
    readonly currentGlobalMcp:
        RunnerDaemonCurrentGlobalMcpOwner;
    readonly currentGlobalExternalSessions:
        RunnerDaemonCurrentGlobalExternalSessionsOwner;
    disposed: boolean;
    disposal: Promise<void> | null;
};

type ManagedProviderInvocation = Readonly<{
    bootstrap: RunnerDaemonManagedProviderBootstrapV1;
    connectedAccounts: PluginServices['connectedAccounts'] | null;
    isCurrent(): boolean | Promise<boolean>;
    readSupervisionLaunchAuthority(
        serverId: string,
    ): RunnerManagedProviderServerLaunchAuthority | null;
    start(): void | Promise<void>;
    reportSharedGatewayOutage?(report: import('@/plugins/runtime/invocation/services/managedProviderRequestOutage').ManagedProviderRequestOutageReport): boolean;
    readSharedGatewayAccess?(signal?: AbortSignal): Promise<RunnerDaemonSharedGatewayHttpBindingV1>;
    materializeAgentBinding(input: Readonly<{
        endpointUrl: string;
        credentialPlaceholder: string | null;
    }>): unknown | Promise<unknown>;
}>;

type SubscriptionEvent =
    RunnerDaemonPluginServiceSubscriptionEventV1;

type SubscriptionWaiter = Readonly<{
    resolve(delivery: SubscriptionDelivery): void;
    reject(error: unknown): void;
    signal?: AbortSignal;
    abort?: () => void;
}>;

type SubscriptionDeliverySettlement = Readonly<{
    promise: Promise<void>;
    acknowledgeOnly: boolean;
    /**
     * What the daemon-side publisher sees when the runner listener rejects a delivery. It is a
     * property of the subscription, not of the transport: External Sessions has a published
     * acquisition contract, while an Event listener failure is the broker's own isolation case.
     */
    rejection: Readonly<{ code: string; message: string }>;
    resolve(): void;
    reject(error: unknown): void;
}>;

type SubscriptionDelivery = Readonly<{
    event: SubscriptionEvent;
    settlement: SubscriptionDeliverySettlement | null;
}>;

type Subscription = {
    disposable: Readonly<{ dispose(): void | Promise<void> }> | null;
    acquisition: Promise<void> | null;
    closing: boolean;
    readonly queueMode: 'fifo' | 'latest';
    readonly queue: SubscriptionDelivery[];
    readonly authorityScope: 'agent' | 'managedProvider';
    readonly awaitDeliverySettlement: boolean;
    waiter: SubscriptionWaiter | null;
    deliveredSettlement: SubscriptionDeliverySettlement | null;
    disposal: Promise<void> | null;
};

type StorageTransactionState = {
    transaction: StorageTransaction | null;
    commandTail: Promise<void>;
    completion: Promise<void>;
    finish(): void;
    rollback(error: unknown): void;
    closed: boolean;
};

function fail(code: string, message: string): never {
    throw new PluginError({ code, message });
}

function assertManagedProviderRetention(
    retained: RunnerDaemonManagedProviderRetentionV1,
    bootstrap: RunnerDaemonManagedProviderBootstrapV1,
): void {
    const expected: RunnerDaemonManagedProviderRetentionV1 = {
        v: 1,
        scope: bootstrap.scope,
        ...(bootstrap.custody ? { custody: bootstrap.custody } : {}),
        providerPluginHardRevocationRevisionAtAdmission: bootstrap.providerPluginHardRevocationRevisionAtAdmission,
    };
    if (isDeepStrictEqual(retained, expected)) return;
    // Closed field labels only: no authority values or caller-owned strings.
    const scopeFields = [
        ['v', 'scope_version'], ['sessionId', 'scope_session_id'],
        ['runtimeBindingBasis', 'scope_runtime_binding_basis'], ['pluginId', 'scope_plugin_id'],
        ['providerLocalId', 'scope_provider_local_id'], ['occurrenceId', 'scope_occurrence_id'],
        ['sourceCustody', 'scope_source_custody'], ['manifestAuthority', 'scope_manifest_authority'],
        ['operationClaimId', 'scope_operation_claim_id'],
    ] as const;
    const field = retained.v !== expected.v ? 'version'
        : retained.custody !== expected.custody ? 'custody'
            : retained.providerPluginHardRevocationRevisionAtAdmission !== expected.providerPluginHardRevocationRevisionAtAdmission
                ? 'hard_revocation_revision'
                : scopeFields.find(([key]) => !isDeepStrictEqual(retained.scope[key], expected.scope[key]))?.[1] ?? 'scope';
    throw new PluginError({
        code: 'plugin_services_managed_provider_retention_mismatch',
        message: 'Runner requested different managed Provider authority',
        details: { cause: { code: `managed_provider_retention_${field}`, stage: 'dispatch' } },
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null
        && typeof value === 'object'
        && !Array.isArray(value);
}

function decodeJsonValue(
    value: Parameters<
        typeof decodeRunnerDaemonPluginServiceWireValueV1
    >[0],
): JsonValue {
    const decoded =
        decodeRunnerDaemonPluginServiceWireValueV1(value);
    const convert = (
        candidate: RunnerDaemonPluginServiceWireInput,
    ): JsonValue => {
        if (candidate instanceof Uint8Array) {
            return fail(
                'plugin_service_json_value_invalid',
                'Binary data is not valid in this JSON service operation',
            );
        }
        if (Array.isArray(candidate)) {
            return candidate.map((entry) => convert(entry));
        }
        if (
            candidate !== null
            && typeof candidate === 'object'
        ) {
            return Object.fromEntries(
                Object.entries(candidate).map(
                    ([key, entry]) => [key, convert(entry)],
                ),
            );
        }
        return candidate;
    };
    return convert(decoded);
}

function decodeJsonRecord(
    value: Parameters<
        typeof decodeRunnerDaemonPluginServiceWireValueV1
    >[0],
): Readonly<Record<string, JsonValue>> {
    const decoded = decodeJsonValue(value);
    return isRecord(decoded)
        ? decoded
        : fail(
            'plugin_service_json_record_invalid',
            'Plugin service operation requires a JSON object',
        );
}

function decodeFetchCredentialBinding(
    value: Parameters<
        typeof decodeRunnerDaemonPluginServiceWireValueV1
    >[0],
): PluginFetchCredentialBinding {
    const decoded = decodeJsonValue(value);
    const purpose = RunnerDaemonFetchConnectedAccountPurposeV1Schema.safeParse(decoded);
    if (purpose.success) return purpose.data;
    if (
        !isRecord(decoded)
        || decoded.kind !== 'voiceAccountOperation'
        || !isRecord(decoded.provider)
        || typeof decoded.provider.pluginId !== 'string'
        || typeof decoded.provider.localId !== 'string'
        || typeof decoded.operation !== 'string'
        || !isRecord(decoded.parameters)
    ) {
        return fail(
            'plugin_fetch_credential_binding_invalid',
            'Fetch credential binding is invalid',
        );
    }
    return {
        kind: 'voiceAccountOperation',
        provider: {
            pluginId: decoded.provider.pluginId,
            localId: decoded.provider.localId,
        },
        operation: decoded.operation,
        parameters: decoded.parameters,
    };
}

function invocationKey(
    sessionId: string,
    invocationId: string,
): string {
    return `${sessionId}\u0000${invocationId}`;
}

function hasExactInvocationAuthority(
    invocation: Invocation,
    sessionId: string,
    runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity,
    retainedAgent: AgentExecutionRunRunnerBindingV1,
): boolean {
    return invocation.sessionId === sessionId
        && isDeepStrictEqual(invocation.runner, runner)
        && isDeepStrictEqual(
            invocation.retainedAgent,
            retainedAgent,
        );
}

function sameExecutable(
    left: ManagedExecutableRef,
    right: ManagedExecutableRef,
): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function result(
    operation: RunnerDaemonPluginServiceOperationV1,
    value: unknown,
): RunnerDaemonPluginServiceResultV1 {
    return {
        kind: 'plugin_services.result_v1',
        requestId: operation.requestId,
        value: encodeRunnerDaemonPluginServiceWireValueV1(value),
    };
}

type ManagedAgentServiceSupervisionAuthority = Readonly<{
        sessionId: string; runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
        retainedAgent: AgentExecutionRunRunnerBindingV1; invocationId: string;
        executionRunSnapshotId?: string; runnerRetainedAgent?: AgentSessionRunnerBindingV1; signal?: AbortSignal;
}>;

export type RunnerDaemonPluginServicesHost = Readonly<{
    authorizeManagedAgentServiceSupervision(input: ManagedAgentServiceSupervisionAuthority): Promise<void>;
    readManagedProviderSupervisionAuthority(input: Readonly<{
        sessionId: string;
        runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
        retainedAgent: AgentExecutionRunRunnerBindingV1;
        contributionId: string;
        operationClaimId: string;
        serverId?: string;
    }>): Promise<Readonly<{
        bootstrap: RunnerDaemonManagedProviderBootstrapV1;
        expectedLaunch:
            RunnerManagedProviderServerLaunchAuthority | null;
    }> | null>;
    dispatch(input: Readonly<{
        sessionId: string;
        trackedSession?: TrackedSession;
        executionRunSnapshotId?: string;
        runnerRetainedAgent?: AgentSessionRunnerBindingV1;
        runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
        retainedAgent: AgentExecutionRunRunnerBindingV1;
        operation: RunnerDaemonPluginServiceOperationV1;
        signal?: AbortSignal;
    }>): Promise<RunnerDaemonPluginServiceResultV1>;
    dispose(): Promise<void>;
}>;

export type RunnerDaemonCurrentGlobalActionExecutor =
    (
        actionId: PluginInvocableActionId,
        input: unknown,
        options: PluginCancellationOptions | undefined,
        witness: AgentInvocationTurnAdmissionWitness,
    ) => Promise<unknown>;

export type RunnerDaemonCurrentGlobalMcpOwner = Pick<
    PluginServices['mcp'],
    'list' | 'discover' | 'connect'
>;

export type RunnerDaemonCurrentGlobalExternalSessionsOwner = Pick<
    PluginServices['sessions']['external'],
    | 'capabilities'
    | 'list'
    | 'closeList'
    | 'attach'
    | 'readTranscript'
    | 'followTranscript'
    | 'takeover'
>;

export function createRunnerDaemonPluginServicesHost(input: Readonly<{
    createInvocation(params: Readonly<{
        sessionId: string;
        trackedSession?: TrackedSession;
        executionRunSnapshotId?: string;
        runnerRetainedAgent?: AgentSessionRunnerBindingV1;
        runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
        retainedAgent: AgentExecutionRunRunnerBindingV1;
        invocationId: string;
        correlationId: string;
        executionRunCwd?: string;
        witness: AgentInvocationTurnAdmissionWitness | undefined;
        managedProviderRetention?:
            RunnerDaemonManagedProviderRetentionV1;
        providerTransition?: Readonly<{
            selection: NonNullable<Extract<RunnerDaemonPluginServiceOperationV1,
                { kind: 'plugin_services.prepare_v1' }>['providerTransition']>;
            signal: AbortSignal;
        }>;
        signal: AbortSignal;
    }>): Promise<Readonly<{
        services: PluginServices;
        bindDiscussionHostEvents?: Invocation['bindDiscussionHostEvents'];
        prepareAgentNativeLaunch?: HostAgentNativeLaunchPreparation;
        /** While this start's Project hasn't been prepared: the preparation, which can ask the person who waits. */
        readAgentProjectToPrepare?: Invocation['readAgentProjectToPrepare'];
        /** Whether this start left the Project's setup steps out because nobody could be asked. */
        isSetupLeftOut?: Invocation['isSetupLeftOut'];
        watchProjectSetupQuestion?: Invocation['watchProjectSetupQuestion'];
        prepareNativeOperation?: Invocation['prepareNativeOperation'];
        readMemberTranscriptFilesystem?: Invocation['readMemberTranscriptFilesystem'];
        agentIsolation?: HostAgentIsolationLaunchContext;
        managedProvider?: ManagedProviderInvocation | null;
        providerTransition?: RunnerDaemonProviderTransitionPreparationV1;
        resourceDescriptors: Readonly<Record<
            string,
            ReturnType<PluginServices['resources']['describe']>
        >>;
        subscriptionCapabilities: Readonly<{
            settingsWatch: boolean;
            eventSubscriptions: readonly Readonly<{
                pluginId: string;
                localId: string;
            }>[];
            resourceWatches: readonly string[];
            notificationPreferencesWatch: boolean;
        }>;
        dispose(): void | Promise<void>;
        authorizeOperation(
            witness: AgentInvocationTurnAdmissionWitness | undefined,
            options?: Readonly<{
                requireActiveTurn?: boolean;
            }>,
        ): boolean | Promise<boolean>;
        authorizeManagedProviderMaterialization?():
            boolean | Promise<boolean>;
        executeCurrentGlobalAction:
            RunnerDaemonCurrentGlobalActionExecutor;
        currentGlobalMcp: RunnerDaemonCurrentGlobalMcpOwner;
        currentGlobalExternalSessions:
            RunnerDaemonCurrentGlobalExternalSessionsOwner;
    }>>;
}>): RunnerDaemonPluginServicesHost {
    const invocations = new Map<string, Invocation>();
    const closingManagedProviders = new Set<Invocation>();
    const pendingCreations = new Map<
        AbortController,
        Promise<void>
    >();
    let disposed = false;
    let disposal: Promise<void> | null = null;

    const requireInvocation = (
        sessionId: string,
        runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity,
        retainedAgent: AgentExecutionRunRunnerBindingV1,
        operation: Readonly<{ kind: RunnerDaemonPluginServiceOperationV1['kind']; invocationId: string }>,
        runAuthority: Readonly<{
            executionRunSnapshotId?: string;
            runnerRetainedAgent?: AgentSessionRunnerBindingV1;
        }>,
    ): Invocation => {
        const invocation = invocations.get(
            invocationKey(sessionId, operation.invocationId),
        );
        if (
            !invocation
            || invocation.disposed
            || invocation.sessionId !== sessionId
            || !isDeepStrictEqual(invocation.runner, runner)
            || !isDeepStrictEqual(
                operation.kind === 'plugin_services.close_v1' && invocation.executionRunSnapshotId
                    ? invocation.runnerRetainedAgent
                    : invocation.retainedAgent,
                retainedAgent,
            )
            || invocation.executionRunSnapshotId !== runAuthority.executionRunSnapshotId
            || !isDeepStrictEqual(invocation.runnerRetainedAgent, runAuthority.runnerRetainedAgent)
        ) {
            return fail(
                'plugin_services_invocation_unavailable',
                'Runner PluginServices invocation is unavailable',
            );
        }
        return invocation;
    };

    const closeSubscription = async (
        invocation: Invocation,
        subscriptionId: string,
    ): Promise<void> => {
        const subscription =
            invocation.subscriptions.get(subscriptionId);
        if (!subscription) return;
        if (subscription.disposal) {
            return await subscription.disposal;
        }
        subscription.closing = true;
        const attempt = (async () => {
            await subscription.acquisition;
            await subscription.disposable?.dispose();
            if (
                invocation.subscriptions.get(subscriptionId)
                === subscription
            ) {
                invocation.subscriptions.delete(subscriptionId);
            }
            const closed = new PluginError({
                code: 'plugin_service_subscription_closed',
                message: 'Plugin service subscription is closed',
            });
            subscription.deliveredSettlement?.reject(closed);
            subscription.deliveredSettlement = null;
            for (const delivery of subscription.queue.splice(0)) {
                delivery.settlement?.reject(closed);
            }
            const waiter = subscription.waiter;
            subscription.waiter = null;
            if (waiter) {
                if (waiter.abort && waiter.signal) {
                    waiter.signal.removeEventListener(
                        'abort',
                        waiter.abort,
                    );
                }
                waiter.reject(closed);
            }
        })();
        subscription.disposal = attempt;
        try {
            await attempt;
        } catch (error) {
            if (subscription.disposal === attempt) {
                subscription.disposal = null;
            }
            throw error;
        }
    };

    const enqueueSubscriptionEvent = (
        subscription: Subscription,
        event: SubscriptionEvent,
    ): Promise<void> => {
        const pendingEvent = subscription.queue[0]?.event;
        if (
            subscription.queueMode === 'latest'
            && event.kind === 'plugin_connected_accounts.watch.event_v1'
            && !event.event.authorityChanged
            && pendingEvent?.kind === 'plugin_connected_accounts.watch.event_v1'
            && pendingEvent.event.authorityChanged
        ) {
            // Coalescing must retain an authority change until the runner observes it.
            event = { ...event, event: { ...event.event, authorityChanged: true } };
        }
        const settlement: SubscriptionDeliverySettlement | null =
            subscription.awaitDeliverySettlement
                ? (() => {
                    let resolveSettlement!: () => void;
                    let rejectSettlement!: (error: unknown) => void;
                    const promise = new Promise<void>(
                        (resolve, reject) => {
                            resolveSettlement = resolve;
                            rejectSettlement = reject;
                        },
                    );
                    const externalSessionsFollow = event.kind
                        === 'plugin_sessions.external.follow_transcript.opened_v1'
                        || event.kind
                        === 'plugin_sessions.external.follow_transcript.event_v1';
                    return {
                        promise,
                        acknowledgeOnly:
                            event.kind
                            === 'plugin_sessions.external.follow_transcript.opened_v1',
                        rejection: externalSessionsFollow
                            ? {
                                code:
                                    'plugin_external_follow_listener_failed',
                                message:
                                    'External Sessions follow listener rejected delivery',
                            }
                            : {
                                code:
                                    'plugin_service_subscription_listener_failed',
                                message:
                                    'Runner subscription listener rejected delivery',
                            },
                        resolve: resolveSettlement,
                        reject: rejectSettlement,
                    };
                })()
                : null;
        const settled = settlement?.promise ?? Promise.resolve();
        const delivery: SubscriptionDelivery = {
            event,
            settlement,
        };
        const waiter = subscription.waiter;
        if (waiter) {
            subscription.waiter = null;
            if (waiter.abort && waiter.signal) {
                waiter.signal.removeEventListener(
                    'abort',
                    waiter.abort,
                );
            }
            waiter.resolve(delivery);
            return settled;
        }
        if (subscription.queueMode === 'fifo') {
            subscription.queue.push(delivery);
        } else {
            for (const replaced of subscription.queue.splice(0)) {
                replaced.settlement?.resolve();
            }
            subscription.queue.push(delivery);
        }
        return settled;
    };

    const openSubscription = (
        invocation: Invocation,
        subscriptionId: string,
        register: (
            publish: (event: SubscriptionEvent) => Promise<void>,
        ) => Readonly<{ dispose(): void | Promise<void> }> | Promise<Readonly<{ dispose(): void | Promise<void> }>> | null,
        queueMode: Subscription['queueMode'],
        authorityScope: Subscription['authorityScope'] = 'agent',
        awaitDeliverySettlement = false,
    ): Subscription => {
        if (invocation.subscriptions.has(subscriptionId)) {
            return fail(
                'plugin_service_subscription_duplicate',
                'Plugin service subscription already exists',
            );
        }
        const subscription: Subscription = {
            disposable: null,
            acquisition: null,
            closing: false,
            queueMode,
            queue: [],
            authorityScope,
            awaitDeliverySettlement,
            waiter: null,
            deliveredSettlement: null,
            disposal: null,
        };
        invocation.subscriptions.set(
            subscriptionId,
            subscription,
        );
        try {
            const registered = register((event) =>
                enqueueSubscriptionEvent(subscription, event));
            if (registered && 'then' in registered) {
                subscription.acquisition = Promise.resolve(registered).then(disposable => {
                    subscription.disposable = disposable;
                }).catch(error => {
                    if (invocation.subscriptions.get(subscriptionId) === subscription) invocation.subscriptions.delete(subscriptionId);
                    throw error;
                });
            } else subscription.disposable = registered;
        } catch (error) {
            invocation.subscriptions.delete(subscriptionId);
            throw error;
        }
        return subscription;
    };

    const requireStorageTransaction = (
        invocation: Invocation,
        transactionId: string,
    ): StorageTransactionState =>
        invocation.storageTransactions.get(transactionId)
        ?? fail(
            'plugin_storage_transaction_unavailable',
            'Plugin storage transaction is unavailable',
        );

    const runStorageTransactionCommand = async <T>(
        transaction: StorageTransactionState,
        command: (owner: StorageTransaction) => Promise<T>,
    ): Promise<T> => {
        if (transaction.closed || !transaction.transaction) {
            return fail(
                'plugin_storage_transaction_unavailable',
                'Plugin storage transaction is unavailable',
            );
        }
        const run = transaction.commandTail.then(
            async () => await command(transaction.transaction!),
        );
        transaction.commandTail = run.then(
            () => undefined,
            () => undefined,
        );
        return await run;
    };

    const closeHttpStream = async (invocation: Invocation, streamId: string): Promise<void> => {
        const stream = invocation.httpStreams.get(streamId);
        if (!stream) return;
        invocation.httpStreams.delete(streamId);
        stream.lifetime.abort();
        const response = await stream.opened.catch(() => null);
        await response?.dispose();
    };

    const disposeInvocation = async (
        invocation: Invocation,
    ): Promise<void> => {
        if (invocation.disposal) {
            return await invocation.disposal;
        }
        invocation.disposed = true;
        invocations.delete(invocation.key);
        if (invocation.managedProvider) closingManagedProviders.add(invocation);
        invocation.controller.abort();
        invocation.disposal = (async () => {
            const cleanupFailures: unknown[] = [];
            const subscriptionCleanupResults =
                await Promise.allSettled(
                    [...invocation.subscriptions.keys()].map(
                        async (subscriptionId) => {
                            await closeSubscription(
                                invocation,
                                subscriptionId,
                            );
                        },
                    ),
                );
            cleanupFailures.push(
                ...subscriptionCleanupResults.flatMap((result) =>
                    result.status === 'rejected'
                        ? [result.reason]
                        : []),
            );
            const mcpClientDisposals = [
                ...invocation.mcpClients.values(),
            ].map(async (client) => {
                await client.dispose();
            });
            invocation.mcpClients.clear();
            const mcpCleanupResults =
                await Promise.allSettled(mcpClientDisposals);
            cleanupFailures.push(
                ...mcpCleanupResults.flatMap((result) =>
                    result.status === 'rejected'
                        ? [result.reason]
                        : []),
            );
            const httpCleanupResults = await Promise.allSettled(
                [...invocation.preparedHttpReads.values()].map(read => read.dispose()),
            );
            invocation.preparedHttpReads.clear();
            const streamCleanupResults = await Promise.allSettled(
                [...invocation.httpStreams.keys()].map(streamId => closeHttpStream(invocation, streamId)),
            );
            cleanupFailures.push(...streamCleanupResults.flatMap(result => result.status === 'rejected' ? [result.reason] : []));
            cleanupFailures.push(...httpCleanupResults.flatMap(result => result.status === 'rejected' ? [result.reason] : []));
            const transcriptCleanupResults = await Promise.allSettled(
                [...invocation.memberTranscriptChannels.values()].map(channel => channel.dispose()),
            );
            invocation.memberTranscriptChannels.clear();
            cleanupFailures.push(...transcriptCleanupResults.flatMap(result => result.status === 'rejected' ? [result.reason] : []));
            for (
                const authorization
                of invocation.execAuthorizations.values()
            ) {
                authorization.release();
            }
            invocation.execAuthorizations.clear();
            invocation.systemToolResolutions.clear();
            for (
                const transaction
                of invocation.storageTransactions.values()
            ) {
                transaction.closed = true;
            }
            try {
                await Promise.all(
                    [...invocation.storageTransactions.values()]
                        .map(async (transaction) => {
                            await transaction.commandTail;
                            transaction.rollback(new PluginError({
                                code:
                                    'plugin_storage_transaction_closed',
                                message:
                                    'Plugin storage transaction invocation closed',
                            }));
                        }),
                );
                await Promise.allSettled(
                    [...invocation.storageTransactions.values()]
                        .map((transaction) =>
                            transaction.completion),
                );
            } catch (error) {
                cleanupFailures.push(error);
            } finally {
                invocation.storageTransactions.clear();
            }
            try {
                await invocation.disposeOwner();
            } catch (error) {
                cleanupFailures.push(error);
            }
            closingManagedProviders.delete(invocation);
            if (cleanupFailures.length === 1) {
                throw cleanupFailures[0];
            }
            if (cleanupFailures.length > 1) {
                throw new AggregateError(
                    cleanupFailures,
                    'Runner PluginServices invocation cleanup failed',
                );
            }
        })();
        return await invocation.disposal;
    };

    const admitInvocationNativeLaunch = async (invocation: Invocation, kind: HostAgentIsolationLaunchKind,
        signal: AbortSignal | undefined, recheck: () => void) => {
        const assertCurrent = async () => {
            recheck();
            if (disposed || invocation.disposed || invocation.controller.signal.aborted || signal?.aborted
                || !await invocation.authorizeOperation(undefined)) {
                return fail('plugin_services_invocation_unavailable', 'Runner PluginServices invocation is unavailable');
            }
        };
        await assertCurrent();
        const isolation = invocation.agentIsolation;
        const admissionSignal = signal ? AbortSignal.any([invocation.controller.signal, signal]) : invocation.controller.signal;
        const identity = await resolveHostRequesterExecutionIdentityForLaunch({ context: isolation, signal: admissionSignal });
        if (identity && identity.kind !== 'unknown' && isolation?.awaitReadable) {
            await readSettledMachineIsolationPolicy({ read: isolation.read, isUnread: isHostAgentIsolationPolicyUnread,
                awaitReadable: isolation.awaitReadable, signal: admissionSignal });
            admissionSignal.throwIfAborted();
        }
        await isolation?.qualifyNativeReadiness?.({ requesterIdentity: identity, signal: admissionSignal });
        await assertCurrent();
        assertHostRequesterExecutionAdmissionForHost({ identity: identity ?? { kind: 'unknown', reason: 'requester_authority_unavailable' },
            snapshot: isolation?.read(), agentLaunchKind: kind });
    };

    const dispatchOperation = async (
        dispatchInput: Parameters<RunnerDaemonPluginServicesHost['dispatch']>[0],
    ): Promise<RunnerDaemonPluginServiceResultV1> => {
        if (disposed) {
            return fail(
                'plugin_services_host_disposed',
                'Runner PluginServices host is disposed',
            );
        }
        const {
            sessionId,
            runner,
            retainedAgent,
            operation,
            signal,
        } = dispatchInput;
        if (operation.kind === 'plugin_services.prepare_v1') {
            const key = invocationKey(sessionId, operation.invocationId);
            const existing = invocations.get(key);
            const replacesRun = existing?.executionRunSnapshotId !== undefined
                && dispatchInput.executionRunSnapshotId !== undefined
                && existing.executionRunSnapshotId !== dispatchInput.executionRunSnapshotId
                && existing.runnerRetainedAgent !== undefined
                && isDeepStrictEqual(existing.runner, runner)
                && isDeepStrictEqual(existing.runnerRetainedAgent, dispatchInput.runnerRetainedAgent);
            if (existing) {
                if ((existing.executionRunSnapshotId || dispatchInput.executionRunSnapshotId)
                    ? !replacesRun
                    : hasExactInvocationAuthority(
                        existing,
                        sessionId,
                        runner,
                        retainedAgent,
                    )) {
                    return fail(
                        'plugin_services_invocation_duplicate',
                        'Runner PluginServices invocation already exists',
                    );
                }
                if (!replacesRun) await disposeInvocation(existing);
            }
            if (!dispatchInput.executionRunSnapshotId) {
                // A Session holds its managed Provider once, and an Agent opens again while its last start still lets go.
                const closing = [...closingManagedProviders]
                    .filter(candidate => candidate.sessionId === sessionId).map(candidate => candidate.disposal);
                if (closing.length > 0) await new Promise<void>((resolve, reject) => {
                    const stop = () => reject(signal?.reason);
                    if (signal?.aborted) return stop();
                    signal?.addEventListener('abort', stop, { once: true });
                    void Promise.allSettled(closing).then(() => {
                        signal?.removeEventListener('abort', stop);
                        resolve();
                    });
                });
            }
            if (disposed) {
                return fail(
                    'plugin_services_host_disposed',
                    'Runner PluginServices host is disposed',
                );
            }
            const controller = new AbortController();
            let pending = true;
            let settlePendingCreation!: () => void;
            const pendingCreation = new Promise<void>((resolve) => {
                settlePendingCreation = resolve;
            });
            pendingCreations.set(controller, pendingCreation);
            const completePendingCreation = (): void => {
                if (!pending) return;
                pending = false;
                pendingCreations.delete(controller);
                settlePendingCreation();
            };
            let created: Awaited<ReturnType<typeof input.createInvocation>>;
            try {
                created = await input.createInvocation({
                    sessionId,
                    ...(dispatchInput.trackedSession ? { trackedSession: dispatchInput.trackedSession } : {}),
                    ...(dispatchInput.executionRunSnapshotId ? {
                      executionRunSnapshotId: dispatchInput.executionRunSnapshotId,
                      runnerRetainedAgent: dispatchInput.runnerRetainedAgent,
                    } : {}),
                    runner,
                    retainedAgent,
                    invocationId: operation.invocationId,
                    // Surviving runners sent the Run ID in the invocation field.
                    correlationId: operation.executionRunId ?? operation.invocationId,
                    ...(operation.executionRunCwd ? { executionRunCwd: operation.executionRunCwd } : {}),
                    witness: operation.witness,
                    ...(operation.managedProviderRetention
                        ? {
                            managedProviderRetention:
                                operation.managedProviderRetention,
                        }
                        : {}),
                    ...(operation.providerTransition ? { providerTransition: {
                        selection: operation.providerTransition,
                        signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
                    } } : {}),
                    signal: controller.signal,
                });
            } catch (error) {
                completePendingCreation();
                throw error;
            }
            const disposeRejectedCreation = async (): Promise<void> => {
                controller.abort();
                try {
                    await created.dispose();
                } catch {
                    try {
                        logger.warnLocalFile(JSON.stringify({ kind: 'runner_plugin_services_cleanup_failed',
                            stage: 'prepare', resource: 'rejected_invocation' }));
                    } catch { /* Diagnostics must preserve the preparation result. */ }
                } finally {
                    completePendingCreation();
                }
            };
            if (disposed) {
                await disposeRejectedCreation();
                return fail(
                    'plugin_services_host_disposed',
                    'Runner PluginServices host is disposed',
                );
            }
            // The runner decodes this strict schema, whose validator-neutral
            // identities use normalized object prototypes. Retain that same
            // authority here rather than comparing decoded values with the
            // producer's native in-memory representation.
            let managedProvider: ManagedProviderInvocation | null;
            let providerTransition: RunnerDaemonProviderTransitionPreparationV1 | undefined;
            try {
                if (operation.providerTransition) {
                    signal?.throwIfAborted();
                    providerTransition = RunnerDaemonProviderTransitionPreparationV1Schema.parse(created.providerTransition);
                }
                managedProvider = created.managedProvider ? {
                    ...created.managedProvider,
                    bootstrap: RunnerDaemonManagedProviderBootstrapV1Schema.parse(created.managedProvider.bootstrap),
                } : null;
                if (managedProvider && !await managedProvider.isCurrent()) {
                    throw createManagedProviderAuthorityError('host_initial_currentness');
                }
            } catch (error) {
                await disposeRejectedCreation();
                throw error;
            }
            // Creation positively validates the new snapshot before retiring the old Run.
            // A rejected preparation must leave the existing invocation available for cleanup.
            if (replacesRun && existing) {
                try {
                    await disposeInvocation(existing);
                } catch (error) {
                    await disposeRejectedCreation();
                    throw error;
                }
            }
            if (disposed) {
                await disposeRejectedCreation();
                return fail(
                    'plugin_services_host_disposed',
                    'Runner PluginServices host is disposed',
                );
            }
            const invocation: Invocation = {
                key,
                sessionId,
                runner,
                retainedAgent,
                ...(dispatchInput.executionRunSnapshotId ? {
                    executionRunSnapshotId: dispatchInput.executionRunSnapshotId,
                    runnerRetainedAgent: dispatchInput.runnerRetainedAgent,
                } : {}),
                services: created.services,
                ...(created.bindDiscussionHostEvents ? { bindDiscussionHostEvents: created.bindDiscussionHostEvents } : {}),
                ...(created.prepareAgentNativeLaunch ? { prepareAgentNativeLaunch: created.prepareAgentNativeLaunch } : {}),
                ...(created.readAgentProjectToPrepare ? { readAgentProjectToPrepare: created.readAgentProjectToPrepare } : {}),
                ...(created.isSetupLeftOut ? { isSetupLeftOut: created.isSetupLeftOut } : {}),
                ...(created.watchProjectSetupQuestion ? { watchProjectSetupQuestion: created.watchProjectSetupQuestion } : {}),
                ...(created.prepareNativeOperation ? { prepareNativeOperation: created.prepareNativeOperation } : {}),
                ...(created.readMemberTranscriptFilesystem ? { readMemberTranscriptFilesystem: created.readMemberTranscriptFilesystem } : {}),
                ...(created.agentIsolation ? { agentIsolation: created.agentIsolation } : {}),
                managedProvider,
                managedProviderStart: null,
                managedProviderMaterialization: null,
                disposeOwner: created.dispose,
                controller,
                mcpClients: new Map(),
                preparedHttpReads: new Map(),
                httpStreams: new Map(),
                memberTranscriptChannels: new Map(),
                subscriptions: new Map(),
                storageTransactions: new Map(),
                systemToolResolutions: new Map(),
                execAuthorizations: new Map(),
                authorizeOperation:
                    created.authorizeOperation,
                authorizeManagedProviderMaterialization:
                    created.authorizeManagedProviderMaterialization
                    ?? (() => false),
                executeCurrentGlobalAction:
                    created.executeCurrentGlobalAction,
                currentGlobalMcp:
                    created.currentGlobalMcp,
                currentGlobalExternalSessions:
                    created.currentGlobalExternalSessions,
                disposed: false,
                disposal: null,
            };
            invocations.set(key, invocation);
            completePendingCreation();
            const availability = Object.freeze({
                storage:
                    created.services.availability('storage'),
                settings:
                    created.services.availability('settings'),
                secrets:
                    created.services.availability('secrets'),
                events: created.services.availability('events'),
                fetch: created.services.availability('http'),
                fs: created.services.availability('fs'),
                exec: created.services.availability('exec'),
                actions:
                    created.services.availability('actions'),
                providers:
                    created.services.availability('providers'),
                resources:
                    created.services.availability('resources'),
                mcp: created.services.availability('mcp'),
                notifications:
                    created.services.availability(
                        'notifications',
                    ),
                connectedAccounts:
                    created.services.availability(
                        'connectedAccounts',
                    ),
            });
            const storageAvailable =
                availability.storage.status === 'available';
            const settingsDescriptors = Object.freeze({
                account: availability.settings.status === 'available'
                    ? (() => {
                        try {
                            return created.services.settings
                                .forScope({ kind: 'account' })
                                .describe();
                        } catch {
                            return [];
                        }
                    })()
                    : [],
                daemon: availability.settings.status === 'available'
                    ? (() => {
                        try {
                            return created.services.settings
                                .forScope({ kind: 'daemon' })
                                .describe();
                        } catch {
                            return [];
                        }
                    })()
                    : [],
            });
            return result(operation, {
                ...(providerTransition ? { providerTransition } : {}),
                availability,
                storageConsistency: {
                    ephemeral: storageAvailable
                        ? created.services.storage.ephemeral
                            .consistency()
                        : null,
                    daemonSession: storageAvailable
                        ? created.services.storage.daemonSession
                            .consistency()
                        : null,
                    daemon: storageAvailable
                        ? created.services.storage.daemon
                            .consistency()
                        : null,
                },
                settingsDescriptors,
                resourceDescriptors:
                    created.resourceDescriptors,
                subscriptionCapabilities:
                    created.subscriptionCapabilities,
                ...(managedProvider
                    ? { managedProvider: managedProvider.bootstrap }
                    : {}),
            });
        }
        const invocation = requireInvocation(
            sessionId,
            runner,
            retainedAgent,
            operation,
            dispatchInput,
        );
        if (
            operation.kind !== 'plugin_services.close_v1'
            && operation.kind
                !== 'plugin_services.subscription.close_v1'
            && operation.kind !== 'plugin_mcp.client.close_v1'
            && operation.kind !== 'plugin_fetch.prepared_read.dispose_v1'
            && operation.kind !== 'plugin_fetch.stream.next_v1'
            && operation.kind !== 'plugin_fetch.stream.close_v1'
            && operation.kind !== 'host_member_transcript.close_v1'
            && operation.kind !== 'plugin_exec.launch.release_v1'
            && operation.kind !== 'plugin_sessions.external.close_list_v1'
            && operation.kind
                !== 'plugin_storage.transaction.rollback_v1'
        ) {
            const witness = 'witness' in operation
                ? operation.witness
                : undefined;
            const authorized = await runConnectedAccountBindingStage('authorization', async () => operation.kind
                === 'plugin_services.managed_provider.materialize_agent_binding_v1'
                ? await invocation
                    .authorizeManagedProviderMaterialization()
                : await invocation.authorizeOperation(witness, {
                    requireActiveTurn:
                        operation.kind
                            === 'plugin_actions.execute_v1',
                }));
            if (!authorized) {
                if (
                    operation.kind
                        === 'plugin_sessions.external.capabilities_v1'
                ) {
                    return result(
                        operation,
                        createExternalSessionsUnavailableCapabilities(
                            'plugin_generation_retired',
                        ),
                    );
                }
                return fail(
                    'plugin_services_turn_authority_unavailable',
                    'Runner PluginServices operation lacks the exact active-turn authority',
                );
            }
        }
        const services = invocation.services;
        const requireManagedProvider = async () => {
            const managedProvider = invocation.managedProvider;
            if (
                !managedProvider
                || !await managedProvider.isCurrent()
            ) {
                throw createManagedProviderAuthorityError('host_invocation_currentness');
            }
            return managedProvider;
        };
        const connectedAccountsFor = async (
            operationScope: 'managedProvider' | undefined,
        ) => {
            const connectedAccounts = operationScope === 'managedProvider'
                ? (await requireManagedProvider()).connectedAccounts
                : services.connectedAccounts;
            if (!connectedAccounts) {
                return fail(
                    'plugin_service_unavailable',
                    'Runner managed Provider Connected Account service is unavailable',
                );
            }
            return connectedAccounts;
        };
        const operationOptions = signal ? { signal } : {};
        const storageScope = (
            scope: 'ephemeral' | 'daemonSession' | 'daemon',
        ) => services.storage[scope];

        const createInvocationScmCommandRunner = (
            agentIsolation: NonNullable<typeof invocation.agentIsolation>,
            witness: AgentInvocationTurnAdmissionWitness | undefined,
            cancellation: AbortSignal,
        ) => createHostScmCommandRunner({ agentIsolation,
            isCurrent: () => !invocation.disposed && !cancellation.aborted,
            async assertLaunchCurrent(launchSignal) {
                if (invocation.disposed || launchSignal.aborted
                    || !await invocation.authorizeOperation(witness, { requireActiveTurn: false })
                    || invocation.disposed || launchSignal.aborted) {
                    return fail('scm_exec_unavailable', 'Host SCM invocation authority is unavailable');
                }
            },
        });

        switch (operation.kind) {
            case 'host_member_transcript.describe_v1': {
                const member = await invocation.readMemberTranscriptFilesystem?.();
                return result(operation, member ? { home: member.home, nativeHome: member.nativeHome } : null);
            }
            case 'host_member_transcript.open_v1': {
                const member = await invocation.readMemberTranscriptFilesystem?.();
                if (!member) return fail('agent_isolation_unavailable', 'Run member journal is unavailable');
                const channel = await member.open({ workingDirectory: member.nativeHome,
                    accessPolicy: { kind: 'restrictedRoots', roots: [member.nativeHome] },
                    memberTranscript: { home: member.nativeHome, path: operation.path } }, invocation.controller.signal);
                if (invocation.disposed) {
                    await closeFilesystemEffectAfterResult(() => channel.dispose(), operation.requestId);
                    return fail('plugin_services_invocation_unavailable', 'Runner PluginServices invocation is unavailable');
                }
                const channelId = randomUUID();
                invocation.memberTranscriptChannels.set(channelId, channel);
                return result(operation, { channelId });
            }
            case 'host_member_transcript.request_v1': {
                const channel = invocation.memberTranscriptChannels.get(operation.channelId);
                if (!channel) return fail('plugin_services_invocation_unavailable', 'Run member journal channel is unavailable');
                return result(operation, await channel.request(decodeRunnerDaemonPluginServiceWireValueV1(operation.request)));
            }
            case 'host_member_transcript.close_v1': {
                const channel = invocation.memberTranscriptChannels.get(operation.channelId);
                invocation.memberTranscriptChannels.delete(operation.channelId);
                await channel?.dispose();
                return result(operation, null);
            }
            case 'host_scm.checkpoint_v1': {
                if (!invocation.agentIsolation) return result(operation, repositoryCheckpointPhaseUnavailable());
                const cancellation = AbortSignal.any([invocation.controller.signal, ...(signal ? [signal] : [])]);
                // The whole phase runs here: each Git launch keeps its own authorization, without a round trip.
                const phase = await runRepositoryCheckpointPhaseHere(operation.checkpoint, {
                    scmCommandRunner: createInvocationScmCommandRunner(invocation.agentIsolation, operation.witness, cancellation),
                    signal: cancellation,
                });
                // The wire carries no `undefined`; the result is plain JSON data.
                return result(operation, JSON.parse(JSON.stringify(phase)));
            }
            case 'host_scm.run_v1': {
                if (!invocation.agentIsolation) return result(operation, {
                    success: false, stdout: '', stderr: 'scm_exec_unavailable', exitCode: -1,
                });
                const command = operation.command;
                const cancellation = AbortSignal.any([invocation.controller.signal, ...(signal ? [signal] : [])]);
                const run = createInvocationScmCommandRunner(invocation.agentIsolation, operation.witness, cancellation);
                let descriptor: number | undefined;
                try {
                    if (command.output?.kind === 'batch') descriptor = openSync(command.output.path, 'wx', 0o600);
                    return result(operation, await run({
                        bin: command.bin, cwd: command.cwd, args: command.args,
                        stdin: command.stdin, timeoutMs: command.timeoutMs, maxOutputBytes: command.maxOutputBytes,
                        ...(command.env ? { env: Object.fromEntries(Object.entries(command.env).map(([key, value]) => [key, value ?? undefined])) } : {}),
                        signal: cancellation,
                        ...(command.output?.kind === 'file' ? { stdoutFilePath: command.output.path } : {}),
                        ...(descriptor === undefined ? {} : { stdoutConsumer: chunk => {
                            let offset = 0;
                            while (offset < chunk.length) offset += writeSync(descriptor!, chunk.subarray(offset));
                            return 'continue';
                        } }),
                    }));
                } finally { if (descriptor !== undefined) closeSync(descriptor); }
            }
            case 'plugin_services.close_v1':
                await disposeInvocation(invocation);
                return result(operation, null);
            case 'plugin_logger.write_v1': {
                const entry = operation.entry;
                if (entry.kind === 'diagnostic') {
                    services.logger.diagnostic({
                        code: entry.data.code,
                        severity: entry.data.severity,
                        ...(entry.data.message !== undefined
                            ? { message: entry.data.message }
                            : {}),
                        ...(entry.data.details !== undefined
                            ? {
                                details: decodeJsonValue(
                                    entry.data.details,
                                ),
                            }
                            : {}),
                        ...(entry.data.remediation !== undefined
                            ? {
                                remediation:
                                    entry.data.remediation,
                            }
                            : {}),
                    });
                } else {
                    services.logger[entry.level](
                        entry.message,
                        entry.fields === undefined
                            ? undefined
                            : decodeJsonRecord(entry.fields),
                    );
                }
                return result(operation, null);
            }
            case 'plugin_services.managed_provider.start_v1': {
                try {
                    const managedProvider = await requireManagedProvider();
                    assertManagedProviderRetention(operation.retained, managedProvider.bootstrap);
                    invocation.managedProviderStart ??= Promise.resolve(managedProvider.start());
                    await invocation.managedProviderStart;
                    if (!await managedProvider.isCurrent()) {
                        throw createManagedProviderAuthorityError('host_started_currentness');
                    }
                    return result(operation, null);
                } catch (error) {
                    const diagnostic = projectRunnerDaemonPluginServicesFailureDiagnostic(error);
                    if (diagnostic.reason) {
                        try {
                            logger.warnLocalFile(JSON.stringify({ kind: 'runner_managed_provider_start_refused', ...diagnostic }));
                        } catch { /* Preserve the original managed Provider refusal. */ }
                    }
                    throw error;
                }
            }
            case 'plugin_services.managed_provider.materialize_agent_binding_v1': {
                const managedProvider =
                    await requireManagedProvider();
                assertManagedProviderRetention(operation.retained, managedProvider.bootstrap);
                if (!invocation.managedProviderStart) {
                    return fail(
                        'plugin_services_managed_provider_start_required',
                        'Managed Provider must start before Agent materialization',
                    );
                }
                await invocation.managedProviderStart;
                if (!await managedProvider.isCurrent()) {
                    throw createManagedProviderAuthorityError('host_before_materialization');
                }
                const prior = invocation
                    .managedProviderMaterialization;
                if (prior) {
                    return fail(
                        'plugin_services_managed_provider_materialization_already_attempted',
                        'Managed Provider Agent materialization was already attempted',
                    );
                }
                invocation.managedProviderMaterialization ??=
                    Object.freeze({
                        endpointUrl: operation.endpointUrl,
                        credentialPlaceholder:
                            operation.credentialPlaceholder,
                        promise: (async () => {
                            const value = await managedProvider
                                .materializeAgentBinding({
                                    endpointUrl:
                                        operation.endpointUrl,
                                    credentialPlaceholder:
                                        operation
                                            .credentialPlaceholder,
                                });
                            if (!await managedProvider.isCurrent()) {
                                throw createManagedProviderAuthorityError('host_after_materialization');
                            }
                            return value;
                        })(),
                    });
                return result(
                    operation,
                    await invocation
                        .managedProviderMaterialization.promise.catch(error => {
                            throw createRunnerDaemonPluginServicesPreparationError(error, 'managed_provider');
                        }),
                );
            }
            case 'plugin_services.managed_provider.read_shared_gateway_access_v1': {
                const managedProvider = await requireManagedProvider();
                assertManagedProviderRetention(operation.retained, managedProvider.bootstrap);
                if (managedProvider.bootstrap.custody !== 'daemonShared' || !managedProvider.readSharedGatewayAccess) {
                    throw createManagedProviderAuthorityError('host_shared_access_custody');
                }
                if (!invocation.managedProviderStart) {
                    return fail('plugin_services_managed_provider_start_required', 'Shared Provider must start before access');
                }
                await invocation.managedProviderStart;
                if (operation.outage) {
                    return result(operation, managedProvider.reportSharedGatewayOutage?.(operation.outage) ?? false);
                }
                const access = await managedProvider.readSharedGatewayAccess(operationOptions.signal);
                if (!await managedProvider.isCurrent()) {
                    throw createManagedProviderAuthorityError('host_shared_access_currentness');
                }
                return result(operation, access);
            }
            case 'plugin_storage.get_v1':
                return result(
                    operation,
                    await storageScope(operation.scope).get(
                        operation.key,
                        operationOptions,
                    ),
                );
            case 'plugin_storage.get_many_v1':
                return result(operation, await services.storage.daemon.getMany(operation.keys, operationOptions));
            case 'plugin_storage.set_v1':
                await storageScope(operation.scope).set(
                    operation.key,
                    decodeJsonValue(
                        operation.value,
                    ),
                    operationOptions,
                );
                return result(operation, null);
            case 'plugin_storage.delete_v1':
                await storageScope(operation.scope).delete(
                    operation.key,
                    operationOptions,
                );
                return result(operation, null);
            case 'plugin_storage.list_v1':
                return result(
                    operation,
                    await storageScope(operation.scope).list({
                        ...(operation.cursor
                            ? { cursor: operation.cursor }
                            : {}),
                        ...(operation.limit !== undefined
                            ? { limit: operation.limit }
                            : {}),
                        ...(operation.prefix !== undefined
                            ? { prefix: operation.prefix }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_storage.transaction.open_v1': {
                if (
                    invocation.storageTransactions.has(
                        operation.transactionId,
                    )
                ) {
                    return fail(
                        'plugin_storage_transaction_duplicate',
                        'Plugin storage transaction already exists',
                    );
                }
                let resolveReady!: () => void;
                let rejectReady!: (error: unknown) => void;
                const ready = new Promise<void>(
                    (resolve, reject) => {
                        resolveReady = resolve;
                        rejectReady = reject;
                    },
                );
                let finish!: () => void;
                let rollback!: (error: unknown) => void;
                const finished = new Promise<void>(
                    (resolve, reject) => {
                        finish = resolve;
                        rollback = reject;
                    },
                );
                const transaction: StorageTransactionState = {
                    transaction: null,
                    commandTail: Promise.resolve(),
                    completion: Promise.resolve(),
                    finish,
                    rollback,
                    closed: false,
                };
                invocation.storageTransactions.set(
                    operation.transactionId,
                    transaction,
                );
                transaction.completion =
                    storageScope(operation.scope).transaction(
                        async (owner) => {
                            transaction.transaction = owner;
                            resolveReady();
                            await finished;
                        },
                        operationOptions,
                    ).finally(() => {
                        transaction.closed = true;
                        invocation.storageTransactions.delete(
                            operation.transactionId,
                        );
                    });
                void transaction.completion.catch((error) => {
                    rejectReady(error);
                });
                await ready;
                return result(operation, null);
            }
            case 'plugin_storage.transaction.get_v1': {
                const transaction = requireStorageTransaction(
                    invocation,
                    operation.transactionId,
                );
                return result(
                    operation,
                    await runStorageTransactionCommand(
                        transaction,
                        async (owner) => await owner.get(
                            operation.key,
                            operationOptions,
                        ),
                    ),
                );
            }
            case 'plugin_storage.transaction.set_v1': {
                const transaction = requireStorageTransaction(
                    invocation,
                    operation.transactionId,
                );
                await runStorageTransactionCommand(
                    transaction,
                    async (owner) => await owner.set(
                        operation.key,
                        decodeJsonValue(operation.value),
                        operationOptions,
                    ),
                );
                return result(operation, null);
            }
            case 'plugin_storage.transaction.delete_v1': {
                const transaction = requireStorageTransaction(
                    invocation,
                    operation.transactionId,
                );
                await runStorageTransactionCommand(
                    transaction,
                    async (owner) => await owner.delete(
                        operation.key,
                        operationOptions,
                    ),
                );
                return result(operation, null);
            }
            case 'plugin_storage.transaction.commit_v1': {
                const transaction = requireStorageTransaction(
                    invocation,
                    operation.transactionId,
                );
                if (transaction.closed) {
                    return fail(
                        'plugin_storage_transaction_unavailable',
                        'Plugin storage transaction is unavailable',
                    );
                }
                transaction.closed = true;
                const commandTail = transaction.commandTail;
                await commandTail;
                transaction.finish();
                await transaction.completion;
                return result(operation, null);
            }
            case 'plugin_storage.transaction.rollback_v1': {
                const transaction = requireStorageTransaction(
                    invocation,
                    operation.transactionId,
                );
                if (transaction.closed) {
                    return fail(
                        'plugin_storage_transaction_unavailable',
                        'Plugin storage transaction is unavailable',
                    );
                }
                transaction.closed = true;
                const commandTail = transaction.commandTail;
                await commandTail;
                transaction.rollback(new PluginError({
                    code: 'plugin_storage_transaction_rolled_back',
                    message:
                        'Plugin storage transaction was rolled back',
                }));
                await transaction.completion.catch(() => undefined);
                return result(operation, null);
            }
            case 'plugin_settings.snapshot_v1':
                return result(
                    operation,
                    await services.settings.forScope({
                        kind: operation.scope,
                    }).snapshot(
                        operationOptions,
                    ),
                );
            case 'plugin_settings.get_v1':
                return result(
                    operation,
                    await services.settings.forScope({
                        kind: operation.scope,
                    }).get(
                        operation.id,
                        operationOptions,
                    ),
                );
            case 'plugin_settings.set_v1':
                return result(
                    operation,
                    await services.settings.forScope({
                        kind: operation.scope,
                    }).set(
                        operation.id,
                        decodeJsonValue(
                            operation.value,
                        ),
                        {
                            ...(operation.expectedRevision
                                ? {
                                    expectedRevision:
                                        operation
                                            .expectedRevision,
                                }
                                : {}),
                            ...operationOptions,
                        },
                    ),
                );
            case 'plugin_settings.reset_v1':
                return result(
                    operation,
                    await services.settings.forScope({
                        kind: operation.scope,
                    }).reset(
                        operation.id,
                        {
                            ...(operation.expectedRevision
                                ? {
                                    expectedRevision:
                                        operation
                                            .expectedRevision,
                                }
                                : {}),
                            ...operationOptions,
                        },
                    ),
                );
            case 'plugin_settings.watch.open_v1':
                openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publish) =>
                        services.settings.forScope({
                            kind: operation.scope,
                        }).watch((change) => {
                            publish({
                                kind:
                                    'plugin_settings.watch.event_v1',
                                invocationId:
                                    operation.invocationId,
                                subscriptionId:
                                    operation.subscriptionId,
                                scope: operation.scope,
                                change: {
                                    revision: change.revision,
                                    changedIds: [
                                        ...change.changedIds,
                                    ],
                                    values: Object.fromEntries(
                                        Object.entries(
                                            change.values,
                                        ).map(([id, value]) => [
                                            id,
                                            encodeRunnerDaemonPluginServiceWireValueV1(
                                                value,
                                            ),
                                        ]),
                                    ),
                                },
                            });
                        }, operation.keys === undefined ? undefined : { keys: operation.keys }),
                    'fifo',
                );
                return result(operation, null);
            case 'plugin_secrets.status_v1':
                return result(
                    operation,
                    await services.secrets.status(operation.id),
                );
            case 'plugin_secrets.get_v1':
                return result(
                    operation,
                    await services.secrets.get(operation.id, {
                        ...(operation.sourceKind ? { sourceKind: operation.sourceKind } : {}),
                        ...(operation.reason
                            ? { reason: operation.reason }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_secrets.read_saved_secret_v1':
                return result(operation, await services.secrets.readSavedSecret(operation.ref, {
                    ...(operation.resourceRevision === undefined ? {} : { resourceRevision: operation.resourceRevision }),
                    ...operationOptions,
                }));
            case 'plugin_secrets.save_shared_v1': {
                const bytes = Buffer.from(operation.input.bytes, 'base64');
                try {
                    return result(operation, await services.secrets.saveShared(operation.id, {
                        label: operation.input.label, bytes, audience: operation.input.audience,
                    }, operationOptions));
                } finally { bytes.fill(0); }
            }
            case 'plugin_secrets.set_v1':
                return result(
                    operation,
                    await services.secrets.set(
                        operation.id,
                        operation.value,
                        {
                            ...(operation.expectedRevision
                                ? {
                                    expectedRevision:
                                        operation
                                            .expectedRevision,
                                }
                                : {}),
                            ...operationOptions,
                        },
                    ),
                );
            case 'plugin_secrets.delete_v1':
                return result(
                    operation,
                    await services.secrets.delete(
                        operation.id,
                        {
                            ...(operation.expectedRevision
                                ? {
                                    expectedRevision:
                                        operation
                                            .expectedRevision,
                                }
                                : {}),
                            ...operationOptions,
                        },
                    ),
                );
            case 'plugin_events.emit_v1':
                return result(
                    operation,
                    await services.events.plugin.emit(
                        operation.eventId,
                        decodeJsonValue(
                            operation.payload,
                        ),
                        operationOptions,
                    ),
                );
            // The Event broker owns pending-delivery and encoded-byte accounting until its
            // listener settles, so this bridge listener must not resolve the moment it copies an
            // event into transport. Returning `publish(...)` keeps the broker's own bounds and
            // failure isolation in charge instead of growing a second, count-only policy here.
            case 'plugin_events.subscribe.open_v1':
                openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publish) =>
                        services.events.plugin.subscribe(
                            operation.event,
                            async (event) => {
                                await publish({
                                    kind:
                                        'plugin_events.subscribe.event_v1',
                                    invocationId:
                                        operation.invocationId,
                                    subscriptionId:
                                        operation.subscriptionId,
                                    event: {
                                        ref: event.ref,
                                        payload:
                                            encodeRunnerDaemonPluginServiceWireValueV1(
                                                event.payload,
                                            ),
                                        sequence:
                                            event.sequence,
                                    },
                                });
                            },
                        ),
                    'fifo',
                    'agent',
                    true,
                );
                return result(operation, null);
            // Host Events stay synchronous and lossy for their producer: the broker never awaits
            // its own detached drain. Settlement only keeps ONE owner of the count/byte drop
            // policy — the broker — instead of a second count-only quota in this transport.
            case 'plugin_events.host.subscribe.open_v1': {
                const hostEvents = operation.target.eventId === HAPPIER_DISCUSSION_INVALIDATED_HOST_EVENT_ID_V1
                    ? invocation.bindDiscussionHostEvents?.(operation.witness) ?? services.events.host
                    : services.events.host;
                openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publish) =>
                        hostEvents.subscribe(
                            operation.target,
                            async (event) => {
                                await publish({
                                    kind:
                                        'plugin_events.host.subscribe.event_v1',
                                    invocationId:
                                        operation.invocationId,
                                    subscriptionId:
                                        operation.subscriptionId,
                                    event: {
                                        eventId:
                                            event.eventId,
                                        scope: event.scope,
                                        payload:
                                            encodeRunnerDaemonPluginServiceWireValueV1(
                                                event.payload,
                                            ),
                                    },
                                });
                            },
                        ),
                    'fifo',
                    'agent',
                    true,
                );
                return result(operation, null);
            }
            case 'plugin_fetch.stream.open_v1': {
                signal?.throwIfAborted();
                if (invocation.httpStreams.has(operation.streamId)) {
                    return fail('plugin_fetch_stream_duplicate', 'Runner HTTP stream already exists');
                }
                const lifetime = new AbortController();
                const opened = services.http.requestStream(operation.request, { signal: AbortSignal.any(
                    [invocation.controller.signal, lifetime.signal, ...(signal ? [signal] : [])],
                ) });
                let iterator: AsyncIterator<Uint8Array> | undefined;
                const stream = {
                    lifetime, opened,
                    async next() {
                        iterator ??= (await opened).chunks[Symbol.asyncIterator]();
                        return await iterator.next();
                    },
                };
                invocation.httpStreams.set(operation.streamId, stream);
                try {
                    const { status, finalUrl, headers } = await opened;
                    signal?.throwIfAborted();
                    lifetime.signal.throwIfAborted();
                    return result(operation, { status, finalUrl, headers });
                } catch (error) {
                    await closeHttpStream(invocation, operation.streamId).catch(() => undefined);
                    throw error;
                }
            }
            case 'plugin_fetch.stream.next_v1': {
                const stream = invocation.httpStreams.get(operation.streamId);
                if (!stream) return fail('plugin_fetch_stream_unavailable', 'Runner HTTP stream is unavailable');
                try {
                    const chunk = await stream.next();
                    if (!chunk.done) return result(operation, chunk.value);
                } catch (error) {
                    await closeHttpStream(invocation, operation.streamId).catch(() => undefined);
                    throw error;
                }
                await closeHttpStream(invocation, operation.streamId);
                return result(operation, null);
            }
            case 'plugin_fetch.stream.close_v1':
                await closeHttpStream(invocation, operation.streamId);
                return result(operation, null);
            case 'plugin_fetch.prepare_read_v1': {
                const { body, ...request } = operation.request;
                // The canonical HTTP producer owns intent/method admission;
                // the private wire deliberately accepts all HTTP methods.
                const input = { ...request, ...(body === undefined ? {} : { body: new Uint8Array(Buffer.from(body, 'base64')) }) } as HttpPreparedReadInput;
                const read = await services.http.prepareRead(input, operationOptions);
                if (invocation.disposed || signal?.aborted) {
                    await read.dispose();
                    if (signal?.aborted) throw signal.reason;
                    return fail('plugin_services_invocation_unavailable', 'Runner PluginServices invocation is unavailable');
                }
                const readId = randomUUID();
                invocation.preparedHttpReads.set(readId, read);
                return result(operation, { readId });
            }
            case 'plugin_fetch.prepared_read.request_v1': {
                const read = invocation.preparedHttpReads.get(operation.readId);
                if (!read) return fail('plugin_fetch_prepared_read_unavailable', 'Prepared HTTP read is unavailable');
                try {
                    return result(operation, await read.request({ signal: signal ?? invocation.controller.signal }));
                } finally {
                    invocation.preparedHttpReads.delete(operation.readId);
                    await read.dispose();
                }
            }
            case 'plugin_fetch.prepared_read.dispose_v1': {
                const read = invocation.preparedHttpReads.get(operation.readId);
                if (read) {
                    invocation.preparedHttpReads.delete(operation.readId);
                    await read.dispose();
                }
                return result(operation, null);
            }
            case 'plugin_fetch.request_v1':
                {
                const {
                    body,
                    credentialBinding,
                    ...request
                } = operation.request;
                return result(
                    operation,
                    await services.http.request({
                        ...request,
                        ...(body !== undefined
                            ? {
                                body: new Uint8Array(
                                    Buffer.from(
                                        body,
                                        'base64',
                                    ),
                                ),
                            }
                            : {}),
                        ...(credentialBinding
                            ? {
                                credentialBinding:
                                    decodeFetchCredentialBinding(
                                        credentialBinding,
                                    ),
                            }
                            : {}),
                        ...operationOptions,
                    }),
                );
                }
            case 'plugin_providers.invoke_v1': {
                // The runner wire carries host-neutral JSON. The canonical
                // Provider producer stamps machine identity and strictly
                // parses the Protocol request before dispatch.
                const request = decodeJsonValue(operation.request);
                switch (operation.operation) {
                    case 'usage.refresh':
                        return result(operation, await services.providers.usage.refresh(
                            request as ProviderUsageRefreshRequest,
                            operationOptions,
                        ));
                    case 'connections.describe':
                        return result(operation, await services.providers.connections.describe(
                            request as ProviderConnectionsDescribeRequest,
                            operationOptions,
                        ));
                    case 'connections.mutate':
                        return result(operation, await services.providers.connections.mutate(
                            request as ProviderConnectionMutationRequest,
                            operationOptions,
                        ));
                    case 'connections.bindingStatus':
                        return result(operation, await services.providers.connections.bindingStatus(
                            request as ProviderBindingStatusRequest,
                            operationOptions,
                        ));
                    case 'catalog.probe':
                        return result(operation, await services.providers.catalog.probe(
                            request as ProviderProbeRequest,
                            operationOptions,
                        ));
                    case 'catalog.listModels':
                        return result(operation, await services.providers.catalog.listModels(
                            request as ProviderModelsRequest,
                            operationOptions,
                        ));
                    case 'catalog.setModelLoad':
                        return result(operation, await services.providers.catalog.setModelLoad(
                            request as ProviderModelLoadRequest,
                            operationOptions,
                        ));
                    case 'catalog.projectModels':
                        return result(operation, await services.providers.catalog.projectModels(
                            request as ProviderModelProjectionRequest,
                            operationOptions,
                        ));
                    case 'catalog.mutateModelSettings':
                        return result(operation, await services.providers.catalog.mutateModelSettings(
                            request as ProviderModelSettingsMutationRequest,
                            operationOptions,
                        ));
                    case 'migrations.preview':
                        return result(operation, await services.providers.migrations.preview(
                            request as ProviderProfileMigrationPreviewRequest,
                            operationOptions,
                        ));
                    case 'migrations.confirm':
                        return result(operation, await services.providers.migrations.confirm(
                            request as ProviderProfileMigrationConfirmRequest,
                            operationOptions,
                        ));
                    case 'migrations.confirmConflict':
                        return result(operation, await services.providers.migrations.confirmConflict(
                            request as ProviderProfileMigrationConflictConfirmRequest,
                            operationOptions,
                        ));
                }
            }
            case 'plugin_actions.execute_v1': {
                if (!operation.witness) {
                    return fail(
                        'plugin_services_turn_authority_unavailable',
                        'Runner PluginServices Action lacks exact active-turn authority',
                    );
                }
                const actionInput = decodeJsonValue(operation.input);
                return result(
                    operation,
                    await invocation.executeCurrentGlobalAction(
                        operation.actionId,
                        actionInput,
                        operationOptions,
                        operation.witness,
                    ),
                );
            }
            case 'plugin_sessions.external.capabilities_v1':
                return result(
                    operation,
                    await invocation.currentGlobalExternalSessions
                        .capabilities(operationOptions),
                );
            case 'plugin_sessions.external.list_v1': {
                const query = operation.query
                    ? decodeRunnerDaemonPluginServiceWireValueV1(
                        operation.query,
                    ) as Parameters<
                        RunnerDaemonCurrentGlobalExternalSessionsOwner[
                            'list'
                        ]
                    >[0]
                    : undefined;
                return result(
                    operation,
                    await invocation.currentGlobalExternalSessions.list(
                        query,
                        operationOptions,
                    ),
                );
            }
            case 'plugin_sessions.external.close_list_v1':
                await invocation.currentGlobalExternalSessions.closeList(operation.cursor);
                return result(operation, null);
            case 'plugin_sessions.external.attach_v1':
                return result(
                    operation,
                    await invocation.currentGlobalExternalSessions.attach(
                        decodeRunnerDaemonPluginServiceWireValueV1(
                            operation.ref,
                        ) as Parameters<
                            RunnerDaemonCurrentGlobalExternalSessionsOwner[
                                'attach'
                            ]
                        >[0],
                        operationOptions,
                    ),
                );
            case 'plugin_sessions.external.read_transcript_v1':
                return result(
                    operation,
                    await invocation.currentGlobalExternalSessions
                        .readTranscript(
                            decodeRunnerDaemonPluginServiceWireValueV1(
                                operation.ref,
                            ) as Parameters<
                                RunnerDaemonCurrentGlobalExternalSessionsOwner[
                                    'readTranscript'
                                ]
                            >[0],
                            decodeRunnerDaemonPluginServiceWireValueV1(
                                operation.query,
                            ) as Parameters<
                                RunnerDaemonCurrentGlobalExternalSessionsOwner[
                                    'readTranscript'
                                ]
                            >[1],
                            operationOptions,
                        ),
                );
            case 'plugin_sessions.external.follow_transcript.open_v1': {
                let publishFollowEvent:
                    (event: SubscriptionEvent) => Promise<void> =
                    async () => fail(
                        'plugin_service_subscription_unavailable',
                        'External Sessions follow subscription is unavailable',
                    );
                const subscription = openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publish) => {
                        publishFollowEvent = publish;
                        return null;
                    },
                    'fifo',
                    'agent',
                    true,
                );
                void (async () => {
                    try {
                        const acquisition = invocation
                        .currentGlobalExternalSessions.followTranscript(
                            decodeRunnerDaemonPluginServiceWireValueV1(
                                operation.ref,
                            ) as Parameters<
                                RunnerDaemonCurrentGlobalExternalSessionsOwner[
                                    'followTranscript'
                                ]
                            >[0],
                            {
                                ...(decodeRunnerDaemonPluginServiceWireValueV1(
                                    operation.options,
                                ) as Parameters<
                                    RunnerDaemonCurrentGlobalExternalSessionsOwner[
                                        'followTranscript'
                                    ]
                                >[1]),
                                ...operationOptions,
                            },
                            async (event) => {
                                await publishFollowEvent({
                                    kind:
                                        'plugin_sessions.external.follow_transcript.event_v1',
                                    invocationId:
                                        operation.invocationId,
                                    subscriptionId:
                                        operation.subscriptionId,
                                    event:
                                        encodeRunnerDaemonPluginServiceWireValueV1(
                                            event,
                                        ),
                                });
                            },
                        );
                        subscription.acquisition = acquisition.then(
                            (followed) => {
                                if (followed.status === 'following') {
                                    subscription.disposable =
                                        followed.subscription;
                                }
                            },
                            () => undefined,
                        );
                        const followed = await acquisition;
                        if (subscription.closing) {
                            await closeSubscription(
                                invocation,
                                operation.subscriptionId,
                            ).catch(() => undefined);
                            return;
                        }
                        if (followed.status === 'unavailable') {
                            await publishFollowEvent({
                                kind:
                                    'plugin_sessions.external.follow_transcript.opened_v1',
                                invocationId: operation.invocationId,
                                subscriptionId:
                                    operation.subscriptionId,
                                result: followed,
                            });
                            await closeSubscription(
                                invocation,
                                operation.subscriptionId,
                            );
                            return;
                        }
                        await publishFollowEvent({
                            kind:
                                'plugin_sessions.external.follow_transcript.opened_v1',
                            invocationId: operation.invocationId,
                            subscriptionId:
                                operation.subscriptionId,
                            result: {
                                status: 'following',
                                startingCursor:
                                    followed.startingCursor,
                            },
                        });
                    } catch (error) {
                        if (
                            invocation.subscriptions.has(
                                operation.subscriptionId,
                            )
                        ) {
                            const code = isPluginError(error)
                                ? error.code
                                : 'plugin_external_follow_failed';
                            const message = error instanceof Error
                                ? error.message
                                : 'External Sessions follow acquisition failed';
                            await publishFollowEvent({
                                kind:
                                    'plugin_sessions.external.follow_transcript.opened_v1',
                                invocationId: operation.invocationId,
                                subscriptionId:
                                    operation.subscriptionId,
                                result: {
                                    status: 'failed',
                                    code,
                                    message,
                                },
                            }).catch(() => undefined);
                            await closeSubscription(
                                invocation,
                                operation.subscriptionId,
                            ).catch(() => undefined);
                        }
                    }
                })().catch(() => undefined);
                return result(operation, { status: 'opening' });
            }
            case 'plugin_sessions.external.takeover_v1':
                return result(
                    operation,
                    await invocation.currentGlobalExternalSessions.takeover(
                        decodeRunnerDaemonPluginServiceWireValueV1(
                            operation.ref,
                        ) as Parameters<
                            RunnerDaemonCurrentGlobalExternalSessionsOwner[
                                'takeover'
                            ]
                        >[0],
                        decodeRunnerDaemonPluginServiceWireValueV1(
                            operation.request,
                        ) as Parameters<
                            RunnerDaemonCurrentGlobalExternalSessionsOwner[
                                'takeover'
                            ]
                        >[1],
                        operationOptions,
                    ),
                );
            case 'plugin_fs.get_plugin_data_directory_v1':
                return result(
                    operation,
                    await services.fs.getPluginDataDirectory({
                        ...(operation.relativePath !== undefined
                            ? { relativePath: operation.relativePath }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_fs.prepare_download_v1':
                return result(
                    operation,
                    await services.fs.prepareDownload({
                        name: operation.name,
                        bytes: new Uint8Array(Buffer.from(operation.bytes, 'base64')),
                        destination: operation.destination,
                    }, operationOptions),
                );
            case 'plugin_fs.read_file_v1':
                return result(
                    operation,
                    await services.fs.readFile(operation.path, {
                        ...(operation.maxBytes !== undefined
                            ? { maxBytes: operation.maxBytes }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_fs.write_file_v1':
                await services.fs.writeFile(
                    operation.path,
                    new Uint8Array(
                        Buffer.from(operation.data, 'base64'),
                    ),
                    operationOptions,
                );
                return result(operation, null);
            case 'plugin_fs.stat_v1':
                return result(
                    operation,
                    await services.fs.stat(
                        operation.path,
                        operationOptions,
                    ),
                );
            case 'plugin_fs.list_v1':
                return result(
                    operation,
                    await services.fs.list(operation.path, {
                        ...(operation.cursor
                            ? { cursor: operation.cursor }
                            : {}),
                        ...(operation.limit !== undefined
                            ? { limit: operation.limit }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_fs.remove_v1':
                await services.fs.remove(operation.path, {
                    ...(operation.recursive !== undefined
                        ? { recursive: operation.recursive }
                        : {}),
                    ...operationOptions,
                });
                return result(operation, null);
            case 'plugin_resources.describe_v1':
                return result(
                    operation,
                    services.resources.describe(operation.id),
                );
            case 'plugin_resources.read_v1':
                return result(
                    operation,
                    await services.resources.read(operation.id, {
                        ...(operation.maxBytes !== undefined
                            ? { maxBytes: operation.maxBytes }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_resources.watch.open_v1': {
                const subscription = openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publish) =>
                        services.resources.watch(
                            operation.id,
                            (change) => {
                                publish({
                                    kind:
                                        'plugin_resources.watch.event_v1',
                                    invocationId:
                                        operation.invocationId,
                                    subscriptionId:
                                        operation.subscriptionId,
                                    change,
                                });
                            },
                        ),
                    'latest',
                );
                try {
                    await new Promise<void>((resolve, reject) => {
                        const cancel = () => {
                            void closeSubscription(invocation, operation.subscriptionId).catch(() => undefined);
                            reject(signal?.reason);
                        };
                        signal?.addEventListener('abort', cancel, { once: true });
                        void Promise.resolve(subscription.acquisition).then(() => {
                            signal?.removeEventListener('abort', cancel);
                            resolve();
                        }, error => {
                            signal?.removeEventListener('abort', cancel);
                            reject(error);
                        });
                        if (signal?.aborted) cancel();
                    });
                    if (subscription.closing) {
                        await closeSubscription(invocation, operation.subscriptionId);
                        return fail('plugin_service_subscription_closed', 'Plugin service subscription is closed');
                    }
                    return result(operation, null);
                } catch (error) {
                    // A canceled request can settle before attachment; its existing close owns late cleanup.
                    if (!subscription.closing) await closeSubscription(invocation, operation.subscriptionId).catch(() => undefined);
                    throw error;
                }
            }
            case 'plugin_mcp.list_v1':
                return result(
                    operation,
                    await invocation.currentGlobalMcp.list({
                        ...(operation.sessionId
                            ? { sessionId: operation.sessionId }
                            : {}),
                        ...(operation.cursor
                            ? { cursor: operation.cursor }
                            : {}),
                        ...(operation.limit !== undefined
                            ? { limit: operation.limit }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_mcp.discover_v1':
                return result(
                    operation,
                    await invocation.currentGlobalMcp.discover(
                        operation.provider,
                        {
                            ...(operation.input
                                ? {
                                    input:
                                        decodeJsonValue(
                                            operation.input,
                                        ),
                                }
                                : {}),
                            ...(operation.cursor
                                ? { cursor: operation.cursor }
                                : {}),
                            ...(operation.limit !== undefined
                                ? { limit: operation.limit }
                                : {}),
                        },
                        operationOptions,
                    ),
                );
            case 'plugin_mcp.connect_v1': {
                if (invocation.mcpClients.has(operation.clientId)) {
                    return fail(
                        'plugin_mcp_client_duplicate',
                        'MCP client identity already exists',
                    );
                }
                const client = await invocation.currentGlobalMcp.connect(
                    operation.ref,
                    {
                        ...(operation.sessionId
                            ? { sessionId: operation.sessionId }
                            : {}),
                        elicitation: operation.elicitation,
                        ...operationOptions,
                    },
                );
                invocation.mcpClients.set(
                    operation.clientId,
                    client,
                );
                return result(operation, null);
            }
            case 'plugin_mcp.client.list_tools_v1': {
                const client =
                    invocation.mcpClients.get(operation.clientId)
                    ?? fail(
                        'plugin_mcp_client_unavailable',
                        'MCP client is unavailable',
                    );
                return result(
                    operation,
                    await client.listTools({
                        ...(operation.cursor
                            ? { cursor: operation.cursor }
                            : {}),
                        ...(operation.limit !== undefined
                            ? { limit: operation.limit }
                            : {}),
                        ...operationOptions,
                    }),
                );
            }
            case 'plugin_mcp.client.call_tool_v1': {
                const client =
                    invocation.mcpClients.get(operation.clientId)
                    ?? fail(
                        'plugin_mcp_client_unavailable',
                        'MCP client is unavailable',
                    );
                return result(
                    operation,
                    await client.callTool(
                        operation.name,
                        decodeJsonValue(
                            operation.input,
                        ),
                        operationOptions,
                    ),
                );
            }
            case 'plugin_mcp.client.list_resources_v1': {
                const client = invocation.mcpClients.get(operation.clientId)
                    ?? fail('plugin_mcp_client_unavailable', 'MCP client is unavailable');
                return result(operation, await client.listResources({
                    ...(operation.cursor ? { cursor: operation.cursor } : {}),
                    ...operationOptions,
                }));
            }
            case 'plugin_mcp.client.list_resource_templates_v1': {
                const client = invocation.mcpClients.get(operation.clientId)
                    ?? fail('plugin_mcp_client_unavailable', 'MCP client is unavailable');
                return result(operation, await client.listResourceTemplates({
                    ...(operation.cursor ? { cursor: operation.cursor } : {}),
                    ...operationOptions,
                }));
            }
            case 'plugin_mcp.client.read_resource_v1': {
                const client = invocation.mcpClients.get(operation.clientId)
                    ?? fail('plugin_mcp_client_unavailable', 'MCP client is unavailable');
                return result(
                    operation,
                    await client.readResource(operation.uri, operationOptions),
                );
            }
            case 'plugin_mcp.client.subscribe_resource.open_v1': {
                const client = invocation.mcpClients.get(operation.clientId)
                    ?? fail('plugin_mcp_client_unavailable', 'MCP client is unavailable');
                if (invocation.subscriptions.has(operation.subscriptionId)) {
                    return fail(
                        'plugin_service_subscription_duplicate',
                        'Plugin service subscription already exists',
                    );
                }
                let publish: ((event: SubscriptionEvent) => void) | null = null;
                const buffered: SubscriptionEvent[] = [];
                const disposable = await client.subscribeResource(
                    operation.uri,
                    (event) => {
                        const wireEvent: SubscriptionEvent = {
                            kind: 'plugin_mcp.client.subscribe_resource.event_v1',
                            invocationId: operation.invocationId,
                            subscriptionId: operation.subscriptionId,
                            event,
                        };
                        if (publish) publish(wireEvent);
                        else buffered.push(wireEvent);
                    },
                    operationOptions,
                );
                openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publishEvent) => {
                        publish = publishEvent;
                        for (const event of buffered.splice(0)) publishEvent(event);
                        return disposable;
                    },
                    'fifo',
                );
                return result(operation, null);
            }
            case 'plugin_mcp.client.list_prompts_v1': {
                const client = invocation.mcpClients.get(operation.clientId)
                    ?? fail('plugin_mcp_client_unavailable', 'MCP client is unavailable');
                return result(operation, await client.listPrompts({
                    ...(operation.cursor ? { cursor: operation.cursor } : {}),
                    ...operationOptions,
                }));
            }
            case 'plugin_mcp.client.get_prompt_v1': {
                const client = invocation.mcpClients.get(operation.clientId)
                    ?? fail('plugin_mcp_client_unavailable', 'MCP client is unavailable');
                return result(
                    operation,
                    await client.getPrompt(
                        operation.name,
                        operation.args,
                        operationOptions,
                    ),
                );
            }
            case 'plugin_mcp.client.close_v1': {
                const client =
                    invocation.mcpClients.get(operation.clientId);
                invocation.mcpClients.delete(operation.clientId);
                await client?.dispose();
                return result(operation, null);
            }
            case 'plugin_notifications.send_v1':
                return result(
                    operation,
                    await services.notifications.send({
                        ...operation.request,
                        attachments: operation.request.attachments?.map(attachment => ({
                            ...(attachment.cid === undefined ? {} : { cid: attachment.cid }),
                            filename: attachment.filename,
                            mime: attachment.mime,
                            bytes: Buffer.from(attachment.bytesBase64, 'base64'),
                        })),
                        data: operation.request.data === undefined ? undefined : decodeJsonValue(operation.request.data),
                    }, operationOptions),
                );
            case 'plugin_notifications.list_channels_v1':
                return result(
                    operation,
                    await services.notifications.listChannels({
                        ...(operation.cursor
                            ? { cursor: operation.cursor }
                            : {}),
                        ...(operation.limit !== undefined
                            ? { limit: operation.limit }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_notifications.list_categories_v1':
                return result(
                    operation,
                    await services.notifications.listCategories({
                        ...(operation.cursor
                            ? { cursor: operation.cursor }
                            : {}),
                        ...(operation.limit !== undefined
                            ? { limit: operation.limit }
                            : {}),
                        ...operationOptions,
                    }),
                );
            case 'plugin_notifications.preferences_v1':
                return result(
                    operation,
                    await services.notifications.preferences(
                        operation.categoryId,
                        operationOptions,
                    ),
                );
            case 'plugin_notifications.watch_preferences.open_v1':
                openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publish) =>
                        services.notifications.watchPreferences(
                            operation.categoryId,
                            (preferences) => {
                                publish({
                                    kind:
                                        'plugin_notifications.watch_preferences.event_v1',
                                    invocationId:
                                        operation.invocationId,
                                    subscriptionId:
                                        operation.subscriptionId,
                                    preferences: {
                                        ...preferences,
                                        channelIds: [
                                            ...preferences
                                                .channelIds,
                                        ],
                                    },
                                });
                            },
                        ),
                    'latest',
                );
                return result(operation, null);
            case 'plugin_connected_accounts.get_binding_v1':
                return result(
                    operation,
                    await (await connectedAccountsFor(
                        operation.serviceScope,
                    )).getBinding(
                        operation.purpose,
                        operationOptions,
                    ),
                );
            case 'plugin_connected_accounts.resolve_selection_v1': {
                const accounts = await connectedAccountsFor(operation.serviceScope);
                if (!accounts.resolveSelection) {
                    return fail('plugin_service_unavailable', 'Runner Connected Account selection service is unavailable');
                }
                return result(operation, await accounts.resolveSelection(operation.purpose, operationOptions));
            }
            case 'plugin_connected_accounts.request_selection_v1':
                return result(
                    operation,
                    await (await connectedAccountsFor(
                        operation.serviceScope,
                    )).requestSelection({
                        purpose: operation.purpose,
                        reason: operation.reason,
                    }, operationOptions),
                );
            case 'plugin_connected_accounts.materialize_v1':
                return result(
                    operation,
                    await (await connectedAccountsFor(
                        operation.serviceScope,
                    )).materialize(
                        operation.purpose,
                        operation.request,
                        operation.expectedAccount === undefined
                            ? operationOptions
                            : {
                                ...operationOptions,
                                expectedAccount: operation.expectedAccount,
                            },
                    ),
                );
            case 'plugin_connected_accounts.list_accounts_v1':
                return result(
                    operation,
                    await (await connectedAccountsFor(
                        operation.serviceScope,
                    )).listAccounts({
                        purpose: operation.purpose,
                        ...(operation.limit === undefined
                            ? {}
                            : { limit: operation.limit }),
                    }, operationOptions),
                );
            case 'plugin_connected_accounts.materialize_listed_account_v1':
                return result(
                    operation,
                    await (await connectedAccountsFor(
                        operation.serviceScope,
                    )).materializeListedAccount({
                        purpose: operation.purpose,
                        account: operation.account,
                        materialization: operation.request,
                    }, operationOptions),
                );
            case 'plugin_connected_accounts.watch.open_v1': {
                const connectedAccounts =
                    await connectedAccountsFor(
                        operation.serviceScope,
                    );
                openSubscription(
                    invocation,
                    operation.subscriptionId,
                    (publish) =>
                        connectedAccounts.watch(
                            operation.purpose,
                            (bindingEvent) => {
                                const event: SubscriptionEvent = {
                                    kind:
                                        'plugin_connected_accounts.watch.event_v1',
                                    invocationId:
                                        operation.invocationId,
                                    subscriptionId:
                                        operation.subscriptionId,
                                    event: bindingEvent,
                                };
                                publish(event);
                            },
                        ),
                    'latest',
                    operation.serviceScope === 'managedProvider'
                        ? 'managedProvider'
                        : 'agent',
                );
                return result(operation, null);
            }
            case 'plugin_connected_accounts.watch.next_v1':
            case 'plugin_services.subscription.next_v1': {
                const subscription =
                    invocation.subscriptions.get(
                        operation.subscriptionId,
                    )
                    ?? fail(
                        'plugin_service_subscription_unavailable',
                        'Plugin service subscription is unavailable',
                    );
                if (
                    subscription.authorityScope
                        === 'managedProvider'
                ) {
                    await requireManagedProvider();
                }
                if (
                    operation.kind
                        === 'plugin_services.subscription.next_v1'
                    && subscription.awaitDeliverySettlement
                ) {
                    const settlement =
                        subscription.deliveredSettlement;
                    if (settlement) {
                        if (!operation.acknowledgement) {
                            return fail(
                                'plugin_service_subscription_acknowledgement_missing',
                                'Plugin service subscription delivery requires acknowledgement',
                            );
                        }
                        subscription.deliveredSettlement = null;
                        if (operation.acknowledgement === 'settled') {
                            settlement.resolve();
                            if (settlement.acknowledgeOnly) {
                                return result(operation, null);
                            }
                        } else {
                            settlement.reject(new PluginError(
                                settlement.rejection,
                            ));
                            return result(operation, null);
                        }
                    } else if (operation.acknowledgement) {
                        return fail(
                            'plugin_service_subscription_acknowledgement_invalid',
                            'Plugin service subscription has no delivery to acknowledge',
                        );
                    }
                }
                const queued = subscription.queue.shift();
                if (queued) {
                    subscription.deliveredSettlement =
                        queued.settlement;
                    return result(operation, queued.event);
                }
                if (subscription.waiter) {
                    return fail(
                        'plugin_service_subscription_wait_pending',
                        'Plugin service subscription already has a pending wait',
                    );
                }
                const delivery = await new Promise<SubscriptionDelivery>(
                    (resolve, reject) => {
                        const waiter: SubscriptionWaiter = {
                            resolve,
                            reject,
                            ...(signal ? { signal } : {}),
                            ...(signal
                                ? {
                                    abort: () => {
                                        if (
                                            subscription.waiter
                                            !== waiter
                                        ) return;
                                        subscription.waiter =
                                            null;
                                        reject(signal.reason);
                                    },
                                }
                                : {}),
                        };
                        subscription.waiter = waiter;
                        if (waiter.abort && signal) {
                            signal.addEventListener(
                                'abort',
                                waiter.abort,
                                { once: true },
                            );
                            if (signal.aborted) waiter.abort();
                        }
                    },
                );
                subscription.deliveredSettlement =
                    delivery.settlement;
                return result(operation, delivery.event);
            }
            case 'plugin_services.subscription.close_v1':
                await closeSubscription(
                    invocation,
                    operation.subscriptionId,
                );
                return result(operation, null);
            case 'plugin_exec.agent_cli.check_readiness_v1':
                return result(
                    operation,
                    await services.exec.agentCli.checkReadiness({
                        ...operation.request,
                        ...operationOptions,
                    }),
                );
            case 'plugin_exec.system_tools.resolve_v1': {
                const resolved =
                    await resolvePluginExecSystemToolForHost(services.exec, {
                        ...operation.request,
                        ...operationOptions,
                    });
                const resolutionId = randomUUID();
                invocation.systemToolResolutions.set(resolutionId, resolved);
                const { command, args, env, readGithubCliFallback: _readGithubCliFallback, requiresNativeSystemToolGrant, ...publicResult } = resolved;
                return result(operation, {
                    resolutionId,
                    ...(requiresNativeSystemToolGrant ? { requiresNativeSystemToolGrant } : {}),
                    result: publicResult,
                    launch: { command, args: args ?? [], env: env ?? {} },
                });
            }
            case 'plugin_exec.executable.resolve_v1': {
                const resolved = await resolveNativeExecutableForHost(services.exec, operation.executable,
                    signal ?? invocation.controller.signal);
                const authorizationId = randomUUID();
                invocation.execAuthorizations.set(authorizationId, { ...resolved,
                    args: resolved.args ?? [], env: resolved.env ?? {}, release: resolved.release ?? (() => undefined) });
                return result(operation, { authorizationId, launch: {
                    command: resolved.command, args: resolved.args ?? [], env: resolved.env ?? {},
                    ...(resolved.allowedArguments ? { allowedArguments: resolved.allowedArguments } : {}),
                } });
            }
            case 'plugin_exec.launch.authorize_v1':
            case 'plugin_exec.resolved_agent_launch.authorize_v1': {
                if (operation.kind === 'plugin_exec.resolved_agent_launch.authorize_v1' && operation.phase === 'admit') {
                    await admitInvocationNativeLaunch(invocation, operation.agentLaunchKind, signal,
                        () => { requireInvocation(sessionId, runner, retainedAgent, operation, dispatchInput); });
                    return result(operation, null);
                }
                if (operation.kind === 'plugin_exec.resolved_agent_launch.authorize_v1' && operation.project) {
                    const prepareAgentNativeLaunch = invocation.readAgentProjectToPrepare?.();
                    if (prepareAgentNativeLaunch) await admitAndPrepareAgentProjectForHost({ ...operation.project, prepareAgentNativeLaunch,
                        agentIsolation: invocation.agentIsolation, agentNativeLaunch: true, agentLaunchKind: operation.agentLaunchKind,
                        sessionMcpContext: operation.sessionMcpContext, mcpLaunchMaterial: operation.mcpLaunchMaterial,
                        signal: signal ? AbortSignal.any([invocation.controller.signal, signal]) : invocation.controller.signal,
                        assertCurrent() { requireInvocation(sessionId, runner, retainedAgent, operation, dispatchInput); } });
                    return result(operation, invocation.isSetupLeftOut?.() ? { setupLeftOut: true } : null);
                }
                const nativeLaunch = operation.kind === 'plugin_exec.resolved_agent_launch.authorize_v1'
                    ? !operation.mcpLaunchMaterial || operation.sessionMcpContext !== undefined
                    : operation.agentNativeLaunch === true;
                if (nativeLaunch && !invocation.prepareAgentNativeLaunch) {
                    return fail('plugin_exec_native_launch_unavailable', 'Native Agent launch preparation is unavailable');
                }
                const preparationSignal = signal
                    ? AbortSignal.any([invocation.controller.signal, signal]) : invocation.controller.signal;
                const finiteRun = invocation.prepareNativeOperation !== undefined;
                if (finiteRun && (operation.sessionMcpContext || operation.mcpLaunchMaterial)) {
                    return fail('plugin_exec_native_launch_unavailable', 'Session MCP material is unavailable for this Run');
                }
                // Attached Runs own finite native material independently of a
                // Session's MCP transport. The host-only producer captures the
                // admitted Run requester; the runner supplies no new authority.
                const requestedCwd = operation.kind === 'plugin_exec.resolved_agent_launch.authorize_v1'
                    ? operation.launch?.cwd : operation.request.cwd;
                const nativeCwd = finiteRun
                    ? (requestedCwd === undefined || typeof requestedCwd === 'string'
                        ? requestedCwd : await resolvePluginExecPathForHost(services.exec, requestedCwd, preparationSignal))
                    : undefined;
                const nativeOperation = await invocation.prepareNativeOperation?.(preparationSignal,
                        nativeCwd,
                        operation.kind === 'plugin_exec.resolved_agent_launch.authorize_v1'
                            ? { ...operation.launch, sessionEnvironmentKeys: operation.sessionEnvironmentKeys }
                            : { ...operation.request, sessionEnvironmentKeys: operation.sessionEnvironmentKeys });
                const agentIsolation = nativeOperation?.agentIsolation ?? invocation.agentIsolation;
                const prepareAgentNativeLaunch: HostAgentNativeLaunchPreparation | undefined = nativeLaunch
                    ? async (...args) => {
                        const [nativeSignal] = args;
                        const prepared = await invocation.prepareAgentNativeLaunch?.(...args);
                        requireInvocation(sessionId, runner, retainedAgent, operation, dispatchInput);
                        if (nativeSignal.aborted) return fail('plugin_exec_aborted', 'Process operation was aborted');
                        return prepared;
                    } : undefined;
                let launch: HostAuthorizedPluginExecLaunch;
                if (operation.kind === 'plugin_exec.resolved_agent_launch.authorize_v1') {
                    // The strict schema owns the cross-field phase refinement;
                    // this guard narrows its optional tuple at the consumer.
                    if (!operation.launch) return fail('plugin_exec_native_launch_unavailable', 'Resolved native launch tuple is unavailable');
                    const { stdin, hostPolicyEnvKeys: _hostPolicyEnvKeys, ...resolved } = operation.launch;
                    let githubCliFallback: ReturnType<NonNullable<HostResolvedSystemToolExecutable['readGithubCliFallback']>>;
                    if (operation.systemToolResolutionId) {
                        const tool = invocation.systemToolResolutions.get(operation.systemToolResolutionId);
                        if (!tool?.readGithubCliFallback) {
                            return fail('plugin_exec_system_tool_resolution_invalid', 'System-tool resolution is unavailable or does not match the launch');
                        }
                        githubCliFallback = tool.readGithubCliFallback(resolved);
                    }
                    launch = await authorizeResolvedProjectExecLaunchForHost({
                        launch: { ...resolved, githubCliFallback,
                            ...(stdin === undefined ? {} : { stdin: new Uint8Array(Buffer.from(stdin, 'base64')) }) },
                        prepareAgentNativeLaunch, signal: preparationSignal,
                        agentIsolation,
                        agentNativeLaunch: nativeLaunch && !finiteRun,
                        sessionMcpContext: operation.sessionMcpContext,
                        mcpLaunchMaterial: operation.mcpLaunchMaterial,
                        agentLaunchKind: operation.agentLaunchKind,
                        linuxUserSessionEnvironment: operation.linuxUserSessionEnvironment,
                        assertCurrent() { requireInvocation(sessionId, runner, retainedAgent, operation, dispatchInput); },
                    });
                } else {
                let executable = operation.request.executable;
                if (operation.systemToolResolutionId) {
                    const resolved =
                        invocation.systemToolResolutions.get(
                            operation.systemToolResolutionId,
                        );
                    if (
                        !resolved
                        || !sameExecutable(resolved.executable, executable)
                    ) {
                        return fail(
                            'plugin_exec_system_tool_resolution_invalid',
                            'System-tool resolution is unavailable or does not match the launch',
                        );
                    }
                    // A resolution is scoped to this invocation and cleared with it. The
                    // same exact tool may legitimately serve probes and the eventual launch.
                    executable = resolved.executable;
                }
                const {
                    stdin,
                    ...request
                } = operation.request;
                launch = await authorizePluginExecLaunchForHost(
                        services.exec,
                        {
                            ...request,
                            executable,
                            ...(nativeCwd === undefined ? {} : { cwd: nativeCwd }),
                        ...(stdin !== undefined
                                ? {
                                    stdin: new Uint8Array(
                                        Buffer.from(
                                            stdin,
                                            'base64',
                                        ),
                                    ),
                                }
                                : {}),
                        },
                        {
                            ...operationOptions,
                            ...(nativeLaunch ? { nativeLaunch: issueAgentNativeLaunchQualifierForHost(services.exec,
                                () => operation.sessionMcpContext, () => operation.mcpLaunchMaterial,
                                finiteRun ? agentIsolation : undefined) } : {}),
                            ...(prepareAgentNativeLaunch ? { prepareAgentNativeLaunch } : {}),
                            agentIsolation: agentIsolation ?? null,
                            linuxUserSessionEnvironment: operation.linuxUserSessionEnvironment,
                        },
                    );
                }
                const authorizationId = randomUUID();
                invocation.execAuthorizations.set(
                    authorizationId,
                    launch,
                );
                const secretValues = launch.secretRedactionLease?.values() ?? [];
                return result(operation, {
                    authorizationId,
                    // The runner spawns this launch and writes the Session transcript; it
                    // registers these values with its transcript redactor until release.
                    ...(secretValues.length ? { secretValues: [...secretValues] } : {}),
                    launch: {
                        command: launch.command,
                        args: [...launch.args],
                        env: { ...launch.env },
                        ...(launch.cwd ? { cwd: launch.cwd } : {}),
                        ...(launch.launcherCwd === undefined ? {} : { launcherCwd: launch.launcherCwd }),
                        ...(launch.stdin
                            ? {
                                stdin:
                                    Buffer.from(launch.stdin)
                                        .toString('base64'),
                            }
                            : {}),
                        ...(launch.stdinPreamble === undefined ? {} : {
                            stdinPreamble: Buffer.from(launch.stdinPreamble).toString('base64'),
                        }),
                        ...(launch.timeoutMs !== undefined
                            ? { timeoutMs: launch.timeoutMs }
                            : {}),
                        ...(launch.maxStdoutBytes !== undefined
                            ? {
                                maxStdoutBytes:
                                    launch.maxStdoutBytes,
                            }
                            : {}),
                        ...(launch.maxStderrBytes !== undefined
                            ? {
                                maxStderrBytes:
                                    launch.maxStderrBytes,
                            }
                            : {}),
                        ...(launch.windowsVerbatimArguments
                            ? {
                                windowsVerbatimArguments:
                                    true,
                            }
                            : {}),
                        ...(launch.processOwnerTag ? { processOwnerTag: launch.processOwnerTag } : {}),
                        ...(launch.waitForGracefulRootExitBeforeTreeStop ? { waitForGracefulRootExitBeforeTreeStop: true } : {}),
                    },
                });
            }
            case 'plugin_exec.launch.setup_question.open_v1':
                openSubscription(invocation, operation.subscriptionId, publish =>
                    invocation.watchProjectSetupQuestion?.(open => {
                        void publish({ kind: 'plugin_exec.launch.setup_question.event_v1',
                            invocationId: operation.invocationId, subscriptionId: operation.subscriptionId, open });
                    }) ?? null, 'latest');
                return result(operation, null);
            case 'plugin_exec.launch.release_v1': {
                const authorization =
                    invocation.execAuthorizations.get(
                        operation.authorizationId,
                    );
                invocation.execAuthorizations.delete(
                    operation.authorizationId,
                );
                authorization?.release();
                return result(operation, null);
            }
            default:
                return fail(
                    'plugin_service_operation_unavailable',
                    'Runner PluginServices operation is unavailable',
                );
        }
    };

    const readManagedProviderSupervisionAuthority = async (
        authorityInput: Readonly<{
            sessionId: string;
            runner: AgentRuntimeDaemonServiceAuthorityRunnerIdentity;
            retainedAgent: AgentExecutionRunRunnerBindingV1;
            contributionId: string;
            operationClaimId: string;
            serverId?: string;
        }>,
    ): Promise<Readonly<{
        bootstrap: RunnerDaemonManagedProviderBootstrapV1;
        expectedLaunch:
            RunnerManagedProviderServerLaunchAuthority | null;
    }> | null> => {
        if (disposed) return null;
        const exact: Readonly<{
            bootstrap: RunnerDaemonManagedProviderBootstrapV1;
            expectedLaunch:
                RunnerManagedProviderServerLaunchAuthority | null;
        }>[] = [];
        for (const invocation of invocations.values()) {
            const managedProvider = invocation.managedProvider;
            const scope = managedProvider?.bootstrap.scope;
            if (
                invocation.disposed
                || !hasExactInvocationAuthority(
                    invocation,
                    authorityInput.sessionId,
                    authorityInput.runner,
                    authorityInput.retainedAgent,
                )
                || !managedProvider
                || !scope
                || scope.sessionId
                    !== authorityInput.sessionId
                || `${scope.pluginId}/providers/${scope.providerLocalId}`
                    !== authorityInput.contributionId
                || scope.operationClaimId
                    !== authorityInput.operationClaimId
                || !await managedProvider.isCurrent()
            ) continue;
            exact.push(Object.freeze({
                bootstrap: managedProvider.bootstrap,
                expectedLaunch: authorityInput.serverId
                    ? managedProvider
                        .readSupervisionLaunchAuthority(
                            authorityInput.serverId,
                        )
                    : null,
            }));
            if (exact.length > 1) return null;
        }
        return exact[0] ?? null;
    };

    return Object.freeze({
        readManagedProviderSupervisionAuthority,
        async authorizeManagedAgentServiceSupervision(authorityInput: ManagedAgentServiceSupervisionAuthority) {
            const invocation = requireInvocation(authorityInput.sessionId, authorityInput.runner, authorityInput.retainedAgent,
                { kind: 'plugin_exec.resolved_agent_launch.authorize_v1', invocationId: authorityInput.invocationId }, authorityInput);
            await admitInvocationNativeLaunch(invocation, 'managedService', authorityInput.signal,
                () => { requireInvocation(authorityInput.sessionId, authorityInput.runner, authorityInput.retainedAgent,
                    { kind: 'plugin_exec.resolved_agent_launch.authorize_v1', invocationId: authorityInput.invocationId }, authorityInput); });
        },
        dispatch(input: Parameters<typeof dispatchOperation>[0]) {
            const operation = input.operation;
            if (operation.kind === 'plugin_sessions.external.follow_transcript.open_v1') {
                return withExternalSessionFollowRequestId(operation.requestId, () => dispatchOperation(input));
            }
            if (operation.kind !== 'plugin_connected_accounts.get_binding_v1'
                && operation.kind !== 'plugin_connected_accounts.resolve_selection_v1'
                && operation.kind !== 'plugin_connected_accounts.watch.open_v1'
                && operation.kind !== 'plugin_connected_accounts.watch.next_v1') return dispatchOperation(input);
            return withConnectedAccountBindingDiagnostic({
                sessionId: input.sessionId, invocationId: operation.invocationId, requestId: operation.requestId,
                pluginId: input.retainedAgent.pluginId, localId: input.retainedAgent.localAgentId,
                operation: operation.kind === 'plugin_connected_accounts.watch.open_v1' ? 'watch_open'
                    : operation.kind === 'plugin_connected_accounts.watch.next_v1' ? 'watch_next' : 'get_binding',
                // The SDK scope owner adds the declared purpose after authorization;
                // this raw wire argument may contain arbitrary plugin input.
                ...('subscriptionId' in operation ? { subscriptionId: operation.subscriptionId } : {}),
            }, () => runConnectedAccountBindingStage('dispatch', () => dispatchOperation(input)));
        },
        dispose() {
            disposal ??= (async () => {
                disposed = true;
                const pending = [...pendingCreations.entries()];
                for (const [controller] of pending) {
                    controller.abort(
                        'Runner PluginServices host is disposed',
                    );
                }
                await Promise.all([
                    ...invocations.values(),
                ].map(disposeInvocation).concat(
                    pending.map(([, completion]) => completion),
                ));
            })();
            return disposal;
        },
    });
}
