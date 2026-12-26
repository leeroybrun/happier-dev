import { createPersonalSessionModelSelection, isSessionModelRefSourceBound, readSessionModelRefProviderConnectionId, type PersonalSessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { explainRejectedProviderModel } from '@/providers/lifecycle/explainRejectedProviderModel';
import { presentModelNotInProviderList } from '@happier-dev/protocol/providers/refusalTextV1';
import { resolveProviderContributionRegistryView } from '@/providers/registry/contributions';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { join } from 'node:path';

import { createExecutionRunProviderRefusal } from '../errors';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { projectAgentSessionProviderBindingV1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import type { AcpConfigOptionOverridesV1, BackendTargetRefV2Input, ConnectedServiceBindingsV2, SessionRuntimeIssueV1, TeamCredentialProviderModelSelectionV1, ProviderErrorV1 } from '@happier-dev/protocol';
import type { AgentSessionProviderBinding } from '@happier-dev/plugin-sdk/agents/runtime';
import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { resolveExecutionRunRuntimeBackendId, resolveExecutionRunRuntimeBackendTarget } from '../backendTargets';

import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import { readLeasedAgentProviderRequirements } from '@/plugins/runtime/providerBindings/adapter';
import { prepareDirectProviderLaunch, type DirectManagedProviderEndpointPreparer } from '@/providers/lifecycle/prepareDirectLaunch';
import type { PrepareProviderLaunchInput } from '@/providers/lifecycle/prepareLaunch';
import type { ManagedPurposeLaunchContext } from '@/providers/lifecycle/managedPurposeLaunch';
import { createProviderLaunchResourceScope, type ProviderLaunchCleanup } from '@/providers/lifecycle/resourceScope';
import { createProviderRuntimeStateStore } from '@/providers/runtimeState';
import { createRuntimeProviderSpawnAuthorizationAttempt } from '@/providers/spawn/authorize';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { logProviderUnexpectedFailure } from '@/providers/diagnostics';
import type { ProviderRuntimeModelProjectionReader } from '@/providers/spawn/runtimeCatalog';
import type { ResolveManagedProviderPurposeBindingIntent } from '@/providers/managed/resolvePurposeBindingSnapshot';
import type { ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import type { SavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { SessionTeamCredentialLaunchUnavailableError } from '@/session/services/sessionTeamCredentialLaunchError';
import { hasConnectedExecutionRunBinding } from './connectedServicesEnv';
import { bindBackgroundTaskGeneration, type BackgroundTaskBrokerRequest, type GenerateBackgroundTaskText } from '@/providers/broker/backgroundTaskRequest';
import { readProviderBrokerGenerationRouteV1 } from '@/providers/broker/requestPolicyV1';

type Cleanup = (() => void | Promise<void>) | null;

export type ExecutionRunConnectedAccountProviderLaunch = Pick<ManagedPurposeLaunchContext,
    'purposeBindings' | 'connectedAccountRequestAuth' | 'providerConnectionHttpTransport'
    | 'observeConnectedAccountSourceModels' | 'resolveProviderAddresses'>;

export type ExecutionRunProviderSelectionInput = Readonly<{
    signal?: AbortSignal;
    backgroundTaskDirect?: true | 'voice_auto';
    selection: PersonalSessionModelRef;
    sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
    backendTarget: BackendTargetRefV2Input;
    machineId?: string;
    agentId: string;
    runId: string;
    connectedServices?: ConnectedServiceBindingsV2 | null;
    featureEnabled: PrepareProviderLaunchInput['featureEnabled'];
    happyHomeDir: string;
    accountSettingsSnapshot?: ActiveAccountSettingsSnapshot | null;
    readAccountSettingsSnapshot?: () => ActiveAccountSettingsSnapshot | null;
    savedSecretOperationContext?: SavedSecretOperationContextV1;
    resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
    resolveManagedPurposeBindingIntentSelection?: import('@/providers/modelManagement/connectedAccountCatalog').ResolveManagedProviderPurposeBindingIntentSelection;
    managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
    connectedAccountProviderLaunch?: ExecutionRunConnectedAccountProviderLaunch;
    readModelProjection?: ProviderRuntimeModelProjectionReader;
    /** Borrowed from this Run's pinned daemon snapshot; its owner releases it. */
    runtimeRegistryLease?: PluginRuntimeRegistryLease;
}>;

/** Only the caller's exact choice crosses the existing snapshot service seam. */
export type ExecutionRunProviderLaunchRequest = Readonly<{
    runnerAgentTarget?: AgentExecutionTargetV1;
    selection?: PersonalSessionModelRef;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
    backendTarget: BackendTargetRefV2Input;
    agentId: string;
    runId: string;
    controllerOccurrenceId?: string;
    backgroundTaskDirect?: true | 'voice_auto';
    connectedServices?: ConnectedServiceBindingsV2 | null;
    expectedAccountSettingsScopeKey: string;
}>;

export type ExecutionRunProviderLaunchServices = Readonly<{
    prepareLaunch(input: ExecutionRunProviderLaunchRequest, signal?: AbortSignal): Promise<PreparedExecutionRunProviderLaunch>;
}>;

export type PreparedExecutionRunProviderLaunch = Readonly<{
    environment: Readonly<Record<string, string>>;
    unsetEnvKeys: readonly string[];
    connectedServices?: ConnectedServiceBindingsV2 | null;
    providerBinding?: AgentSessionProviderBinding;
    explainFailure?: (cause: SessionRuntimeIssueV1['failureCause']) => Promise<SessionRuntimeIssueV1['failureCause']>;
    /** Raw binding-selected bytes for native member projection; never persisted host config. */
    memberNativeConfig?: import('@/providers/spawn/compose').ComposedProviderBindingMaterialization['memberNativeConfig'];
    generateBackgroundTaskText?: GenerateBackgroundTaskText;
    sanitizeDiagnosticText: (value: string) => string;
    additionalRedactionValues: readonly string[];
    revalidateBeforeCommit: (signal?: AbortSignal) => Promise<Readonly<
        { ok: true } | { ok: false; error: ProviderErrorV1 }
    >>;
    cleanupOnExit: Cleanup;
}>;

/**
 * Host-owned adapter that opens one Team credential binding for an exact Run.
 * Session-owned Runs adapt their incumbent Session host through this seam;
 * detached Runs receive the daemon-owned opener for the authenticated Machine.
 */
export type ExecutionRunTeamCredentialProviderBindingPreparer = (input: Readonly<{
    runId: string;
    agentId: string;
    machineId?: string;
    selection?: TeamCredentialProviderModelSelectionV1;
    providerSettingsOperationContext?: SavedSecretOperationContextV1;
}>) => Promise<Readonly<{
    providerBinding: AgentSessionProviderBinding;
    memberNativeConfig?: PreparedExecutionRunProviderLaunch['memberNativeConfig'];
    backgroundTaskRequest?: BackgroundTaskBrokerRequest;
    environmentOverlay: import('@happier-dev/protocol').SessionEnvOverlayV1;
    additionalRedactionValues: readonly string[];
    cleanup(): void | Promise<void>;
}> | null>;

function validateExecutionRunProviderSelectionInput(input: ExecutionRunProviderSelectionInput): void {
    const connectionId = readSessionModelRefProviderConnectionId(input.selection);
    const context = {
        connectionId: connectionId ?? undefined,
        ...(input.machineId ? { machineId: input.machineId } : {}),
    };
    if (!input.runId.trim()) throw createExecutionRunProviderRefusal(createProviderErrorV1('provider_agent_runtime_unsupported', context));
    if (connectionId !== null && !input.accountSettingsSnapshot) throw createExecutionRunProviderRefusal(createProviderErrorV1('provider_connection_not_found', context));
}

function createExecutionRunProviderPreparation(
    input: Omit<ExecutionRunProviderSelectionInput, 'selection'> & Readonly<{ selection?: PersonalSessionModelRef }>,
    lease: Awaited<ReturnType<typeof acquireAuthoritativePluginRuntimeRegistryLease>>,
): PrepareProviderLaunchInput {
    const operationContext = input.savedSecretOperationContext;
    return {
        ...(input.selection ? { selection: createPersonalSessionModelSelection(input.selection, Date.now()) } : {}),
        backendTarget: input.backendTarget,
        machineId: input.machineId,
        agentId: input.agentId,
        previousBinding: null,
        connectedServices: input.connectedServices ?? null,
        featureEnabled: input.featureEnabled,
        managedPurposeContext: { lease, happyHomeDir: input.happyHomeDir, signal: input.signal,
            ...input.connectedAccountProviderLaunch,
            readModelProjection: input.readModelProjection,
            resolveManagedPurposeBindingIntentSelection: input.resolveManagedPurposeBindingIntentSelection,
            accountAuthority: input.managedProviderAccountAuthority },
        resolvePrerequisites: async () => {
            const requirements = readLeasedAgentProviderRequirements({ lease, agentId: input.agentId });
            return requirements
                ? { ok: true as const }
                : { ok: false as const, error: createProviderErrorV1('provider_incompatible_with_agent', {
                    connectionId: input.selection ? readSessionModelRefProviderConnectionId(input.selection) ?? undefined : undefined,
                    ...(input.machineId ? { machineId: input.machineId } : {}),
                }) };
        },
        createAuthorizationAttempt: async ({ selection, machineId, agentTargetKey, agentId }) =>
            createRuntimeProviderSpawnAuthorizationAttempt({
                signal: input.signal,
                selection, machineId, agentTargetKey, agentId, lease,
                backgroundTaskDirect: input.backgroundTaskDirect ? true : undefined,
                sessionConfigOptionOverrides: input.sessionConfigOptionOverrides,
                // Each child is authorized against its owning Account, never
                // the process-global Account of another active Session.
                getAccountSettingsSnapshot: input.readAccountSettingsSnapshot
                    ?? (operationContext ? () => operationContext.readSnapshot()
                        : () => input.accountSettingsSnapshot ?? null),
                savedSecretOperationContext: input.savedSecretOperationContext,
                runtimeStateStore: createProviderRuntimeStateStore({ happyHomeDir: input.happyHomeDir, machineId }),
                materializationBaseDir: join(input.happyHomeDir, 'providers', 'materialized'),
                scope: { kind: 'execution_run', executionRunId: input.runId },
                resolveManagedPurposeBindingIntent: input.resolveManagedPurposeBindingIntent,
                readModelProjection: input.readModelProjection,
            }),
    };
}

const nativeLaunch = Object.freeze({
    environment: Object.freeze({}),
    unsetEnvKeys: Object.freeze([]),
    sanitizeDiagnosticText: (value: string) => value,
    additionalRedactionValues: Object.freeze([]),
    revalidateBeforeCommit: async () => Object.freeze({ ok: true as const }),
    cleanupOnExit: null,
});

/**
 * Canonical execution-run adapter over the shared direct Provider lifecycle.
 * The structured selection is re-authorized and re-materialized for each
 * runtime creation; only the resulting bounded SDK inputs live for the run.
 */
export async function prepareExecutionRunProviderLaunch(input: Readonly<{
    runnerAgentTarget?: AgentExecutionTargetV1;
    signal?: AbortSignal;
    selection?: PersonalSessionModelRef;
    sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    backendTarget: BackendTargetRefV2Input;
    machineId?: string;
    agentId: string;
    runId: string;
    backgroundTaskDirect?: true | 'voice_auto';
    connectedServices?: ConnectedServiceBindingsV2 | null;
    featureEnabled: PrepareProviderLaunchInput['featureEnabled'];
    happyHomeDir: string;
    accountSettingsSnapshot?: ActiveAccountSettingsSnapshot | null;
    readAccountSettingsSnapshot?: () => ActiveAccountSettingsSnapshot | null;
    savedSecretOperationContext?: SavedSecretOperationContextV1;
    prepareTeamCredentialProviderBinding?: ExecutionRunTeamCredentialProviderBindingPreparer;
    resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
    resolveManagedPurposeBindingIntentSelection?: import('@/providers/modelManagement/connectedAccountCatalog').ResolveManagedProviderPurposeBindingIntentSelection;
    managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
    connectedAccountProviderLaunch?: ExecutionRunConnectedAccountProviderLaunch;
    readModelProjection?: ProviderRuntimeModelProjectionReader;
    prepareManagedEndpoint?: DirectManagedProviderEndpointPreparer;
    retainCleanup?: (cleanup: ProviderLaunchCleanup) => void;
    runtimeRegistryLease?: PluginRuntimeRegistryLease;
}>): Promise<PreparedExecutionRunProviderLaunch> {
    if (input.runnerAgentTarget) {
        input = { ...input, backendTarget: resolveExecutionRunRuntimeBackendTarget(input.runnerAgentTarget,
            input.runtimeRegistryLease?.registry.contributes)!,
            agentId: resolveExecutionRunRuntimeBackendId(input.runnerAgentTarget) };
    }
    if ((!input.selection || input.teamCredentialModel) && input.prepareTeamCredentialProviderBinding) {
        const teamBinding = await input.prepareTeamCredentialProviderBinding({
            runId: input.runId,
            agentId: input.agentId,
            ...(input.machineId ? { machineId: input.machineId } : {}),
            ...(input.teamCredentialModel ? { selection: input.teamCredentialModel } : {}),
            ...(input.savedSecretOperationContext ? { providerSettingsOperationContext: input.savedSecretOperationContext } : {}),
        });
        if (teamBinding) {
            const environment: Record<string, string> = {};
            const unsetEnvKeys: string[] = [];
            for (const entry of teamBinding.environmentOverlay) {
                if (entry.value === null) unsetEnvKeys.push(entry.name);
                else environment[entry.name] = entry.value;
            }
            const redaction = createProviderRedactionLease({
                values: teamBinding.additionalRedactionValues,
            });
            // The Run's end and its retained launch resources both release this binding, which can close only once.
            const bindingResources = createProviderLaunchResourceScope();
            bindingResources.register(() => { redaction.close(); });
            bindingResources.register(teamBinding.cleanup);
            const cleanupOnExit = async () => { await bindingResources.release(); };
            let generateBackgroundTaskText: GenerateBackgroundTaskText | undefined;
            const route = input.backgroundTaskDirect
                ? readProviderBrokerGenerationRouteV1(teamBinding.providerBinding.upstream.protocol)
                : null;
            const request = teamBinding.backgroundTaskRequest;
            if (input.backgroundTaskDirect === true || (route && (request || input.teamCredentialModel?.deliveryMode === 'brokered'))) {
                if (!route || !request) {
                    try { await cleanupOnExit(); } catch (error) { logProviderUnexpectedFailure('launch', error); }
                    throw createExecutionRunProviderRefusal(createProviderErrorV1(
                        route ? 'provider_endpoint_unavailable' : 'provider_incompatible_with_agent'));
                }
                generateBackgroundTaskText = bindBackgroundTaskGeneration({ route, request,
                    modelId: teamBinding.providerBinding.model.id, redaction,
                    imageInput: teamBinding.providerBinding.model.capabilities?.imageInput,
                    thinkingControl: teamBinding.providerBinding.model.thinkingControl,
                    configOptions: input.sessionConfigOptionOverrides });
            }
            input.retainCleanup?.(cleanupOnExit);
            return Object.freeze({
                environment: Object.freeze(environment),
                unsetEnvKeys: Object.freeze(unsetEnvKeys),
                ...(input.connectedServices !== undefined
                    ? { connectedServices: input.connectedServices }
                    : {}),
                providerBinding: teamBinding.providerBinding,
                ...(teamBinding.memberNativeConfig ? { memberNativeConfig: teamBinding.memberNativeConfig } : {}),
                ...(generateBackgroundTaskText ? { generateBackgroundTaskText } : {}),
                sanitizeDiagnosticText: redaction.redact,
                additionalRedactionValues: redaction.values(),
                revalidateBeforeCommit: async () => Object.freeze({ ok: true as const }),
                cleanupOnExit,
            });
        }
        if (input.teamCredentialModel) {
            throw new SessionTeamCredentialLaunchUnavailableError();
        }
    }
    if (input.teamCredentialModel) {
        throw new SessionTeamCredentialLaunchUnavailableError();
    }
    if ((!input.selection || !isSessionModelRefSourceBound(input.selection)) && !(input.connectedServices != null && hasConnectedExecutionRunBinding(input.connectedServices))) {
        return nativeLaunch;
    }
    const providerInput = input;
    if (input.selection) validateExecutionRunProviderSelectionInput({ ...input, selection: input.selection });

    const lease = input.runtimeRegistryLease ?? await acquireAuthoritativePluginRuntimeRegistryLease({
        happyHomeDir: input.happyHomeDir,
    });
    const { resolvePrerequisites, createAuthorizationAttempt, ...launchInput } = createExecutionRunProviderPreparation(providerInput, lease);
    const direct = await prepareDirectProviderLaunch<never>({
        signal: input.signal,
        ...launchInput,
        scope: { kind: 'execution_run', executionRunId: input.runId },
        ...(input.backgroundTaskDirect ? { backgroundTaskDirect: input.backgroundTaskDirect,
            sessionConfigOptionOverrides: input.sessionConfigOptionOverrides } : {}),
    }, {
        initialResources: input.runtimeRegistryLease ? [] : [{
            onFailure: lease.release,
            onExit: lease.release,
        }],
        resolvePrerequisites,
        createAuthorizationAttempt,
        prepareManagedEndpoint: input.prepareManagedEndpoint,
        retainCleanup: input.retainCleanup,
    });

    if (!direct.ok) {
        const snapshot = input.readAccountSettingsSnapshot?.() ?? input.accountSettingsSnapshot;
        const catalog = snapshot?.providerConnectionsCatalog;
        const ref = input.selection && 'source' in input.selection && input.selection.source === 'connected_account' ? input.selection : null;
        const providerName = ref
            ? resolveProviderContributionRegistryView(lease.registry.contributes, undefined)
                .providersByContributionKey.get(buildQualifiedPluginContributionKey(ref.purpose.consumer))?.definition.name
            : catalog?.status === 'ready'
                ? catalog.catalog.connections.find(({ id }) => id === direct.error.connectionId)?.displayName : undefined;
        throw createExecutionRunProviderRefusal(direct.error, input.selection
            && presentModelNotInProviderList(direct.error, { modelId: input.selection.modelId, providerName }));
    }
    if (direct.kind === 'native') return nativeLaunch;
    if (direct.kind === 'backgroundTask') return Object.freeze({ ...nativeLaunch,
        generateBackgroundTaskText: direct.generateBackgroundTaskText,
        revalidateBeforeCommit: direct.revalidateBeforeCommit,
        cleanupOnExit: direct.cleanupOnExit,
    });
    if (direct.kind === 'managedPurpose') return Object.freeze({
        environment: direct.environment, unsetEnvKeys: direct.unsetEnvKeys,
        connectedServices: direct.connectedServices ?? { v: 2, bindingsByServiceId: {} },
        providerBinding: direct.providerBinding,
        memberNativeConfig: direct.memberNativeConfig,
        sanitizeDiagnosticText: direct.sanitizeDiagnosticText, additionalRedactionValues: direct.additionalRedactionValues,
        revalidateBeforeCommit: direct.revalidateBeforeCommit, cleanupOnExit: direct.cleanupOnExit,
    });
    const selection = input.selection;
    const connectionId = selection ? readSessionModelRefProviderConnectionId(selection) : null;
    if (!selection || connectionId === null) {
        await direct.cleanupOnExit?.();
        throw createExecutionRunProviderRefusal(createProviderErrorV1('provider_incompatible_with_agent'));
    }

    let projectedProviderBinding: AgentSessionProviderBinding;
    try {
        projectedProviderBinding = projectAgentSessionProviderBindingV1({
            metadata: direct.bindingMetadata,
            materialization: direct.launchMaterialization,
        });
    } catch {
        await direct.cleanupOnExit?.();
        throw createExecutionRunProviderRefusal(createProviderErrorV1('provider_materialization_failed', {
            connectionId,
            ...(input.machineId ? { machineId: input.machineId } : {}),
        }));
    }
    if (
        projectedProviderBinding.connectionId !== connectionId
        || projectedProviderBinding.model.id !== selection.modelId
    ) {
        await direct.cleanupOnExit?.();
        throw createExecutionRunProviderRefusal(createProviderErrorV1('provider_authorization_changed', {
            connectionId,
            ...(input.machineId ? { machineId: input.machineId } : {}),
        }));
    }

    return Object.freeze({
        environment: direct.environment,
        unsetEnvKeys: direct.unsetEnvKeys,
        ...(input.connectedServices !== undefined
            ? { connectedServices: direct.connectedServices }
            : {}),
        providerBinding: projectedProviderBinding,
        explainFailure: cause => explainRejectedProviderModel(cause, { happyHomeDir: input.happyHomeDir,
            machineId: input.machineId, binding: direct.bindingMetadata }),
        memberNativeConfig: direct.memberNativeConfig,
        sanitizeDiagnosticText: direct.sanitizeDiagnosticText,
        additionalRedactionValues: direct.additionalRedactionValues,
        revalidateBeforeCommit: direct.revalidateBeforeCommit,
        cleanupOnExit: direct.cleanupOnExit,
    });
}
