import type { resolvePoolRunTeamAccount } from '@/session/services/poolTeamCredentialLaunch';
import type { ConnectedServicesDefaultUnavailableDetailsV1 } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import { bindDirectVoiceTurn } from '@/agent/voice/agent/directVoiceTurn';
import type { RestrictedStartLaunchProfileV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import type { SelectedProviderConnectionV1 } from '@happier-dev/protocol/providers/connections/selectedConnectionV1';
import { isSessionModelRefSourceBound, type PersonalSessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { randomUUID } from 'node:crypto';

import type { AgentId } from '@happier-dev/agents';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { convertBackendTargetRefV2ToV1, readBackendTargetRefV2, writePersistedBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { selectRunOwnAgentV1, type WorkflowRunSignInsV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { AcpCatalogUnavailableError } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import type { AccountSettings, AcpConfigOptionOverridesV1, BackendTargetRefV1, BackendTargetRefV2, BackendTargetRefV2Input, ConnectedServiceBindingsV2, ExecutionRunConnectedServicesLaunchV1, PluginContributionIdentityV1, TeamCredentialProviderModelSelectionV1, SessionInputCausalPermissionAuthorityV1, SecretReferenceOverlayV1, SessionUsageLimitRecoveryV1 } from '@happier-dev/protocol';

import type {
    ExecutionRunHostRuntime,
} from '@/agent/runtime/bridges/executionRun/executionRunHostRuntime';
import type {
    ExecutionRunHostRunScopeBinding,
    CreateCliExecutionRunBackendParams,
    NativeAgentSessionInteractionHostBinding,
    ResolvedCliEngineRegistry,
} from '@/agent/runtime/registry/engineRegistryTypes';
import {
    buildExecutionRunRuntimeIdentityPublication,
    withExecutionRunRuntimeIdentityPublication,
} from '@/agent/runtime/identity/executionRunRuntimeIdentityPublication';
import type { ExecutionRunPermissionRequestStoreProvider } from '@/agent/runtime/bridges/executionRun/executionRunPermissionResponseTarget';
import type { ExecutionRunRetainedInteractionScope } from '@/agent/runtime/bridges/executionRun/retainedInteractionEligibility';
import type { ExecutionRunBackendStartContext } from '@/agent/executionRuns/registry/executionRunBackendTypes';
import { resolveBackendEngineAdapterResolution } from '@/agent/runtime/registry/engineRegistry';
import { throwIfPluginRuntimeStartBlocked } from '@/agent/runtime/registry/throwIfPluginRuntimeStartBlocked';
import { logger } from '@/ui/logger';
import { readConnectedServiceChildMemberLogContextFromEnv } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { readConnectedServiceRuntimeFailureFromDiagnostic } from '@/daemon/connectedServices/runtimeAuth/sanitizeConnectedServiceRuntimeFailureClassification';
import { recoverConnectedServiceRuntimeFailure } from '@/daemon/connectedServices/runtimeAuth/handleConnectedServiceRuntimeAuthFailure';
import { ConnectedServiceTemporaryThrottleRetryScheduler, type ConnectedServiceTemporaryThrottleRetryIntent } from '@/daemon/connectedServices/runtimeAuth/temporaryThrottleRetryScheduler';
import { readContinuationCustomResumePrompt, resolveContinuationResumePromptMode } from '@/daemon/connectedServices/continuation/switchRecovery';
import { configuration } from '@/configuration';
import { ConnectedServicesDefaultUnavailableError } from '@/session/services/spawnConnectedServicesDefaults';
import { checkExecutionRunConnectedServicesGenerationCurrent, readExecutionRunBroughtAgents } from '@/daemon/controlClient';
import { isSignedInOnAnotherAccountsMachine } from '@/daemon/sessionEncryption/ownMachineAccountKeys';
import { REQUESTER_SESSION_CREDENTIAL_FILE_ENV } from '@/daemon/sessionEncryption/requesterSessionCustody';
import { AgentProviderRequirementsV1Schema } from '@happier-dev/protocol/providers/compatibility/v1';
import { readStoredCredentials } from '@/persistence';
import { resolveExecutionRunRuntimeBackendId, resolveExecutionRunRuntimeBackendTarget } from '../backendTargets';
import type { ExecutionRunLaunchAuthority } from '../requesterScope';
import { resolveAgentCliOverrideEnvKey } from '@happier-dev/cli-common/agents/resolution';
import { picksAgentSignIn, prepareAgentLaunchEnvironment, resolveNativeAgentLaunchEnvironment, withoutReplacedPresetKeys } from '@/agent/runtime/launchEnvironment';
import type { ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { assertBackendEnabledByAccountSettings } from '@/settings/backendEnabled';
import { SavedSecretOperationAdmissionError } from "@/settings/secrets/savedSecretCatalogRead";
import { createSavedSecretMaterializerFromSnapshotV1 } from '@/settings/secrets/savedSecretCatalog';
import {
    LaunchSecretReferenceOverlayError,
    attachLaunchSecretReferenceOverlayProviderError,
    resolveSecretReferenceOverlayEnvironment,
} from '@/settings/secrets/secretReferenceOverlay';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { registerSessionTranscriptSecret } from '@/api/session/client/transport/transcriptSecretRedaction';
import type { ResolveManagedProviderPurposeBindingIntent } from '@/providers/managed/resolvePurposeBindingSnapshot';
import type { ProviderRuntimeModelProjectionReader } from '@/providers/spawn/runtimeCatalog';
import type { DirectManagedProviderEndpointPreparer } from '@/providers/lifecycle/prepareDirectLaunch';
import { createProviderLaunchResourceScope } from '@/providers/lifecycle/resourceScope';
import { traceRunPreparationPhase } from '@/providers/diagnostics';
import { normalizeUnsetEnvKeys, stripUnsetEnvironmentVariables } from '@/utils/processEnv/buildScopedProcessEnv';

import { withExecutionRunHostRuntimeCleanup } from '../hostRuntime/cleanup';
import { createLazyExecutionRunHostRuntime } from '../hostRuntime/lazy';
import { createExecutionRunProviderRefusal, sanitizeExecutionRunError } from '../errors';
import {
    ExecutionRunConnectedServicesError,
    hasConnectedExecutionRunBinding,
    resolveExecutionRunConnectedServicesEnv,
    resolveExecutionRunRequesterHome,
    resolveExecutionRunConnectedServicesSelection,
    type ResolvedExecutionRunConnectedServicesSelection,
} from './connectedServicesEnv';
import { buildExecutionRunConfiguration } from './openInputs';
import {
    type ExecutionRunConnectedAccountProviderLaunch,
    type ExecutionRunTeamCredentialProviderBindingPreparer,
    type ExecutionRunProviderLaunchServices,
    type PreparedExecutionRunProviderLaunch,
} from './providerLaunch';
import { assertExecutionRunProviderLaunchPlacement, prepareExecutionRunRuntimeProviderLaunch } from './providerPreparation';
import { assertExecutionRunStructuredAnalysisModelAllowed, readExecutionRunSelectedModelStructuredOutputSupport, usesExecutionRunProviderModel } from '../structuredOutputAdmission';
import { createBackgroundTaskRuntime } from './backgroundTaskRuntime';
import { resolveNestedRunnerExecutable } from '@/packagedRuntime/managedTools/nestedRunnerExecutable';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { resolveAgentNativeHomeLaunchEnvironment } from '@/agent/runtime/resolveAgentNativeHomeLaunchEnvironment';
import { createAgentCliHostResolutionEnvironment, createMemberAgentCliLaunchContext } from '@/plugins/runtime/exec/system/tools/agentCliBinding';
import { CONNECTED_SERVICE_CURRENTNESS_AUTHORITY_FAILURE_CODES } from '@/daemon/connectedServices/accountGroups/generation/groupMutationCurrentnessFailure';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';

/**
 * The Run's resolved connected-services selection, reported to its Run owner
 * BEFORE materialization. The daemon opens direct Team material inside that
 * materialization, and the Home asks the Run owner to attest this exact
 * selection then, before any registration exists. `agentContribution` is the
 * Run's own Agent from its engine resolution; null when that names none.
 */
export type ExecutionRunConnectedServicesSelectionReport = Readonly<{
    connectedServicesBindings: ConnectedServiceBindingsV2;
    agentContribution: PluginContributionIdentityV1 | null;
}>;

function normalizeAccountSettings(value: unknown): AccountSettings | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return accountSettingsParse(value);
}

function resolveExecutionRunAccountSettings(accountSettings: unknown): AccountSettings | null {
    return normalizeAccountSettings(accountSettings);
}

function resolveExecutionRunCompatBackendTarget(
    backendTarget: BackendTargetRefV2Input | null | undefined,
): Readonly<{
    canonical: BackendTargetRefV2;
    compat: BackendTargetRefV1;
}> | null {
    if (!backendTarget) {
        return null;
    }

    const canonical = readBackendTargetRefV2(backendTarget);
    return {
        canonical,
        compat: convertBackendTargetRefV2ToV1(canonical),
    };
}

async function isSignedInOnAnotherPersonsComputer(): Promise<boolean> {
    const signIn = await readStoredCredentials();
    // Unreadable private custody does not say whose computer this is, so nothing of its owner is used.
    return signIn ? isSignedInOnAnotherAccountsMachine(signIn)
        : sessionProcessEnvironment()[REQUESTER_SESSION_CREDENTIAL_FILE_ENV] !== undefined;
}

type LazyExecutionRunRuntimeShellConfig = Parameters<typeof createLazyExecutionRunHostRuntime>[0] & Readonly<{
    retireProviderResources(): Promise<void>;
}>;

/** The own Agents an encrypted person's device sent with this Run. Their Account can't be read here. */
export type ExecutionRunBroughtAgents = Readonly<{ accountId: string; agents: WorkflowRunSignInsV1['ownAgents'] }>;

function createEngineExecutionRunRuntimeShellConfig(opts: Readonly<{
    backgroundTaskDirect?: true | 'voice_auto';
    nativeSandbox?: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionConfigurationSnapshot['nativeSandbox'];
    nativeProcessOwner?: CreateCliExecutionRunBackendParams['nativeProcessOwner'];
    onToolNormalizationSource?: CreateCliExecutionRunBackendParams['onToolNormalizationSource'];
    functionTools?: CreateCliExecutionRunBackendParams['functionTools'];
    workflowActionContext?: CreateCliExecutionRunBackendParams['workflowActionContext'];
    readApprovalProfileSelection?: CreateCliExecutionRunBackendParams['readApprovalProfileSelection'];
    launchAuthority: ExecutionRunLaunchAuthority;
    cwd: string;
    runId?: string;
    controllerOccurrenceId?: string;
    callId?: string;
    sidechainId?: string;
    scope: ExecutionRunRetainedInteractionScope;
    projectLaunchContext?: CreateCliExecutionRunBackendParams['projectLaunchContext'];
    projectContext?: CreateCliExecutionRunBackendParams['projectContext'];
    projectSetupOperation?: CreateCliExecutionRunBackendParams['projectSetupOperation'];
    resolveProjectSetupOperation?: CreateCliExecutionRunBackendParams['resolveProjectSetupOperation'];
    onProjectSetupQuestion?: CreateCliExecutionRunBackendParams['onProjectSetupQuestion'];
    getPermissionRequestStore?: ExecutionRunPermissionRequestStoreProvider;
    backendId: string;
    backendTarget?: BackendTargetRefV2Input;
    agentTarget?: AgentExecutionTargetV1;
    runnerAgentTarget?: AgentExecutionTargetV1;
    backendSourceKind?: string;
    modelId?: string;
    modelSelectionSource?: CreateCliExecutionRunBackendParams['modelSelectionSource'];
    onEffectiveEngine?: (engine: Readonly<{ agentId: string; modelId?: string }>) => void;
    modelSelection?: PersonalSessionModelRef;
    configuration?: CreateCliExecutionRunBackendParams['configuration'];
    /** Matching attached Session metadata, retained only for this runtime construction. */
    sessionConfigurationMetadata?: import('@/api/types').Metadata;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    /** With a pool as the model source: which account in it pays, decided when this runtime opens. */
    resolvePoolTeamAccount?: (signal: AbortSignal) => Promise<Awaited<ReturnType<typeof resolvePoolRunTeamAccount>>>;
    onConnectedServicesDefaultWarning?: (warning: ConnectedServicesDefaultUnavailableDetailsV1) => void;
    sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
    secretReferenceOverlay?: SecretReferenceOverlayV1;
    /** Already materialized first-launch values; never persisted or used on resume. */
    secretReferenceEnvironment?: Readonly<Record<string, string>>;
    broughtAgents?: ExecutionRunBroughtAgents;
    broughtProvider?: SelectedProviderConnectionV1;
    /** The Preset this Run started with. Every launch reads its current plain values. */
    presetId?: string;
    presetInherited?: boolean;
    broughtPreset?: RestrictedStartLaunchProfileV1;
    causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    reviewVerification?: CreateCliExecutionRunBackendParams['reviewVerification'];
    permissionMode: string;
    workspaceWrites?: 'allow' | 'deny';
    /** Normalized Protocol settings; the outer input normalizes raw settings exactly once. */
    accountSettings?: AccountSettings | null;
    connectedServices?: ConnectedServiceBindingsV2 | null;
    connectedServicesDefaultServiceIds?: readonly string[];
    start?: ExecutionRunBackendStartContext | null;
    happyHomeDir?: string | null;
    engineRegistry?: ResolvedCliEngineRegistry;
    /** Owning Happier Session id when the host scope has one; absent for detached Runs. */
    happierSessionId?: string;
    sessionInteractionHost?: NativeAgentSessionInteractionHostBinding;
    sessionOwnedRunScope?: ExecutionRunHostRunScopeBinding;
    prepareRunTeamCredentialProviderBinding?: ExecutionRunTeamCredentialProviderBindingPreparer;
    onConnectedServicesRegistration?: (registration: ExecutionRunConnectedServicesLaunchV1) => void | Promise<void>;
    onConnectedServicesSelection?: (selection: ExecutionRunConnectedServicesSelectionReport) => void | Promise<void>;
    machineId?: string;
    resolveProvidersFeatureEnabled?: () => boolean | Promise<boolean>;
    resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
    resolveManagedPurposeBindingIntentSelection?: import('@/providers/modelManagement/connectedAccountCatalog').ResolveManagedProviderPurposeBindingIntentSelection;
    managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
    connectedAccountProviderLaunch?: ExecutionRunConnectedAccountProviderLaunch;
    readModelProjection?: ProviderRuntimeModelProjectionReader;
    prepareManagedEndpoint?: DirectManagedProviderEndpointPreparer;
    providerLaunch?: ExecutionRunProviderLaunchServices;
    resolveAccountSettingsSnapshot?: import('@/settings/accountSettings/activeAccountSettingsSnapshot').AccountSettingsSnapshotResolver;
}>): LazyExecutionRunRuntimeShellConfig {
    let resolvedBackendPromise: Promise<ExecutionRunHostRuntime> | null = null;
    let activeConnectedServicesEnv: Awaited<ReturnType<typeof resolveExecutionRunConnectedServicesEnv>> = null;
    // Retain the incumbent per-attempt launch scopes before preparation can
    // reject, including attempts replaced by existing rejected-start recovery.
    const providerResources = createProviderLaunchResourceScope();

    const resolveBackend = async (signal: AbortSignal): Promise<ExecutionRunHostRuntime> => {
        signal.throwIfAborted();
        if (resolvedBackendPromise) return await resolvedBackendPromise;
        resolvedBackendPromise = (async () => {
            if (opts.resolvePoolTeamAccount) opts = { ...opts, ...await opts.resolvePoolTeamAccount(signal) };
            assertExecutionRunProviderLaunchPlacement({ scope: opts.scope,
                selection: opts.modelSelection, teamCredentialModel: opts.teamCredentialModel,
                providerLaunch: opts.providerLaunch });
            const trace = <T>(phase: Parameters<typeof traceRunPreparationPhase>[1], work: () => T | Promise<T>) =>
                traceRunPreparationPhase(opts.runId, phase, signal, work);
            // Another person's own Agent comes from their Account. The same id in the computer owner's list is a different program.
            const forAnotherPerson = opts.scope === 'detached' && opts.launchAuthority === 'requester';
            // The daemon keeps the one sent for a Run in a guest's Session. Without one the Session's own sign-in decides.
            const ownAgentId = (opts.runnerAgentTarget ?? opts.agentTarget)?.definitionId;
            const sent = ownAgentId && opts.runId && opts.scope === 'session_owned' && await isSignedInOnAnotherPersonsComputer()
                ? await readExecutionRunBroughtAgents({ runId: opts.runId, runnerPid: process.pid, definitionId: ownAgentId,
                    ...(opts.controllerOccurrenceId ? { controllerOccurrenceId: opts.controllerOccurrenceId } : {}) }, signal) : null;
            if (sent && !('brought' in sent)) {
                signal.throwIfAborted();
                throw new ExecutionRunConnectedServicesError(sent.errorMessage ?? sent.error ?? 'The own Agent sent for this Run could not be read',
                    sent.errorCode, sent.uxDiagnostic, sent.failureCause);
            }
            const broughtAgents = forAnotherPerson ? opts.broughtAgents : sent?.brought;
            const readBroughtAgent = (agentTarget: AgentExecutionTargetV1 | undefined) =>
                selectRunOwnAgentV1(broughtAgents?.agents, agentTarget);
            const resolveEngine = (backendId: string, agentTarget?: AgentExecutionTargetV1) => {
                const brought = readBroughtAgent(agentTarget);
                const suppliedAcpDefinition = brought && broughtAgents ? { definition: brought.definition, accountId: broughtAgents.accountId } : undefined;
                const definitionAccount = forAnotherPerson ? opts.resolveAccountSettingsSnapshot?.readOperationContext?.() ?? undefined : undefined;
                if (forAnotherPerson && agentTarget?.definitionId && !definitionAccount && !suppliedAcpDefinition) {
                    throw new AcpCatalogUnavailableError('encryption-material-unavailable');
                }
                if (!opts.engineRegistry) return resolveBackendEngineAdapterResolution(backendId, {
                    happyHomeDir: opts.happyHomeDir ?? configuration.happyHomeDir,
                    ...(agentTarget ? { agentTarget } : {}),
                    ...(definitionAccount ? { savedSecretOperationContext: definitionAccount } : {}),
                    ...(suppliedAcpDefinition ? { suppliedAcpDefinition } : {}),
                });
                return agentTarget ? opts.engineRegistry.resolveForAgentTarget(agentTarget, definitionAccount, suppliedAcpDefinition)
                    : opts.engineRegistry.resolveForBackendId(backendId);
            };
            const engineResolution = await trace('engine_resolution', () => resolveEngine(opts.backendId, opts.agentTarget));
            if (engineResolution) {
                throwIfPluginRuntimeStartBlocked(engineResolution);
            }
            if (!engineResolution) {
                throw new Error(`Unsupported execution-run backend: ${opts.backendId}`);
            }
            const credentialResolution = opts.runnerAgentTarget
                ? await resolveEngine(resolveExecutionRunRuntimeBackendId(opts.runnerAgentTarget), opts.runnerAgentTarget)
                : engineResolution;
            if (!credentialResolution) throw new Error('Unsupported execution-run runner Agent');
            throwIfPluginRuntimeStartBlocked(credentialResolution);
            const credentialBackendTarget = opts.runnerAgentTarget
                ? readBackendTargetRefV2(resolveExecutionRunRuntimeBackendTarget(opts.runnerAgentTarget, opts.engineRegistry?.contributions)!)
                : opts.backendTarget ? readBackendTargetRefV2(opts.backendTarget) : null;
            const runtimeCore = engineResolution.engineAdapter.runtimeCore;
            if (!opts.backgroundTaskDirect && typeof runtimeCore?.createExecutionRunBackend !== 'function') {
                throw new Error(`Engine adapter for ${opts.backendId} does not expose runtimeCore.createExecutionRunBackend`);
            }
            const effectiveBackendTarget = opts.backendTarget
                ? readBackendTargetRefV2(opts.backendTarget)
                : null;
            if (opts.modelSelection && !effectiveBackendTarget) {
                throw new Error('Execution-run model selection requires an exact backend target');
            }
            const buildBoundedOpenInputs = (providerModelOptions?: readonly Readonly<{ id: string }>[]) => effectiveBackendTarget
                ? buildExecutionRunConfiguration({
                    backendTarget: effectiveBackendTarget,
                    runnerAgentTarget: opts.runnerAgentTarget,
                    modelSelectionSource: opts.modelSelectionSource,
                    ...(opts.modelId ? { modelId: opts.modelId } : {}),
                    ...(opts.modelSelection
                        ? { modelSelection: opts.modelSelection }
                        : {}),
                    ...(opts.configuration ? { configuration: opts.configuration } : {}),
                    ...(opts.sessionConfigurationMetadata ? { sessionMetadata: opts.sessionConfigurationMetadata } : {}),
                    ...(providerModelOptions !== undefined ? { providerModelOptions } : {}),
                    ...(opts.sessionConfigOptionOverrides
                        ? {
                            sessionConfigOptionOverrides:
                                opts.sessionConfigOptionOverrides,
                        }
                        : {}),
                    ...(opts.start?.acpSessionModeId
                        ? { acpSessionModeId: opts.start.acpSessionModeId }
                        : {}),
                    permissionMode: opts.permissionMode,
                    ...(opts.start?.allowedTools !== undefined ? { allowedTools: opts.start.allowedTools } : {}),
                    ...(opts.start?.unlistedTools !== undefined ? { unlistedTools: opts.start.unlistedTools } : {}),
                    workspaceWrites: opts.workspaceWrites,
                    nativeSandbox: opts.nativeSandbox,
                    updatedAtMs: Date.now(),
                })
                : null;
            const resolveConnectedServicesSelection = (connectedServices: ConnectedServiceBindingsV2 | null | undefined) =>
                trace('connected_services_selection', () => resolveExecutionRunConnectedServicesSelection({
                    runId: opts.runId,
                    backendId: credentialResolution.backendId,
                    agentCatalogEntry: credentialResolution.agent.catalogEntry ?? null,
                    contributions: opts.engineRegistry?.contributions,
                    teamCredentialModel: opts.teamCredentialModel,
                    launchAuthority: opts.launchAuthority,
                    operationContext: opts.launchAuthority === 'requester' || opts.teamCredentialModel
                        ? opts.resolveAccountSettingsSnapshot?.readOperationContext?.() ?? undefined
                        : undefined,
                    onConnectedServicesDefaultWarning: opts.onConnectedServicesDefaultWarning,
                    signal,
                    backendSourceKind:
                        opts.backendSourceKind ?? 'built_in',
                    ...(connectedServices !== undefined
                        ? { connectedServices }
                        : {}),
                    ...(opts.connectedServicesDefaultServiceIds
                        && opts.connectedServicesDefaultServiceIds.length > 0
                        ? {
                            connectedServicesDefaultServiceIds:
                                opts.connectedServicesDefaultServiceIds,
                        }
                        : {}),
                }));
            const usesProviderAccount = opts.modelSelection && 'source' in opts.modelSelection;
            const connectedServicesSelection = usesProviderAccount
                ? null
                : await resolveConnectedServicesSelection(opts.connectedServices).catch(async (error: unknown) => {
                    // An encrypted guest's default accounts can't be read there. A Provider they chose starts without them.
                    if (error instanceof ConnectedServicesDefaultUnavailableError && error.catalogReason === 'encryption-material-unavailable'
                        && !opts.connectedServicesDefaultServiceIds?.length && opts.modelSelection && isSessionModelRefSourceBound(opts.modelSelection)
                        && await isSignedInOnAnotherPersonsComputer()) return null;
                    throw error;
                });
            const prepareRunTeamCredentialProviderBinding = opts.teamCredentialModel
                ? opts.prepareRunTeamCredentialProviderBinding
                    ?? opts.sessionInteractionHost?.prepareRunTeamCredentialProviderBinding
                : opts.sessionInteractionHost?.prepareRunTeamCredentialProviderBinding;
            let providerLaunch: PreparedExecutionRunProviderLaunch | null = null;
            if (effectiveBackendTarget && (
                opts.modelSelection || opts.teamCredentialModel || opts.sessionInteractionHost?.prepareRunTeamCredentialProviderBinding
                || (connectedServicesSelection && hasConnectedExecutionRunBinding(connectedServicesSelection.bindings))
            )) {
                providerLaunch = await prepareExecutionRunRuntimeProviderLaunch({
                    signal,
                    ...(opts.backgroundTaskDirect ? { backgroundTaskDirect: opts.backgroundTaskDirect } : {}),
                    scope: opts.scope,
                    providerLaunch: opts.providerLaunch,
                    controllerOccurrenceId: opts.controllerOccurrenceId,
                    ...(opts.modelSelection ? { selection: opts.modelSelection } : {}),
                    sessionConfigOptionOverrides: opts.sessionConfigOptionOverrides,
                    ...(opts.teamCredentialModel ? { teamCredentialModel: opts.teamCredentialModel } : {}),
                    backendTarget: effectiveBackendTarget,
                    runnerAgentTarget: opts.runnerAgentTarget,
                    machineId: opts.machineId,
                    agentId: engineResolution.agentId,
                    runId: String(opts.runId ?? '').trim(),
                    connectedServices: usesProviderAccount
                        ? opts.connectedServices ?? null
                        : connectedServicesSelection?.bindings ?? null,
                    happyHomeDir:
                        opts.happyHomeDir ?? configuration.happyHomeDir,
                    resolveProvidersFeatureEnabled: opts.resolveProvidersFeatureEnabled,
                    resolveAccountSettingsSnapshot: opts.resolveAccountSettingsSnapshot,
                    ...(opts.broughtProvider ? { broughtProvider: opts.broughtProvider } : {}),
                    ...(opts.resolveManagedPurposeBindingIntent ? { resolveManagedPurposeBindingIntent: opts.resolveManagedPurposeBindingIntent } : {}),
                    ...(opts.resolveManagedPurposeBindingIntentSelection ? { resolveManagedPurposeBindingIntentSelection: opts.resolveManagedPurposeBindingIntentSelection } : {}),
                    managedProviderAccountAuthority: opts.managedProviderAccountAuthority,
                    connectedAccountProviderLaunch: opts.connectedAccountProviderLaunch,
                    ...(opts.readModelProjection ? { readModelProjection: opts.readModelProjection } : {}),
                    ...(opts.prepareManagedEndpoint ? { prepareManagedEndpoint: opts.prepareManagedEndpoint } : {}),
                    retainCleanup: providerResources.register,
                    ...(prepareRunTeamCredentialProviderBinding
                        ? { prepareTeamCredentialProviderBinding: prepareRunTeamCredentialProviderBinding }
                        : {}),
                });
            }
            if (opts.backgroundTaskDirect && providerLaunch?.generateBackgroundTaskText) {
                if (!opts.runId) {
                    throw createExecutionRunProviderRefusal(createProviderErrorV1('provider_endpoint_unavailable'));
                }
                const current = await providerLaunch.revalidateBeforeCommit(signal);
                if (!current.ok) throw createExecutionRunProviderRefusal(current.error);
                const generate = providerLaunch.generateBackgroundTaskText;
                if (opts.backgroundTaskDirect === 'voice_auto') {
                    if (!generate.createStreaming) throw createExecutionRunProviderRefusal(createProviderErrorV1('provider_endpoint_unavailable'));
                    return createBackgroundTaskRuntime(opts.runId, generate, bindDirectVoiceTurn(generate.createStreaming, generate.imageDestination));
                }
                return createBackgroundTaskRuntime(opts.runId, generate);
            }
            const boundedOpenInputs = buildBoundedOpenInputs(
                providerLaunch?.providerBinding?.model.modelOptions,
            );
            if (opts.backgroundTaskDirect === true && typeof runtimeCore?.createExecutionRunBackend !== 'function') {
                throw new Error(`Engine adapter for ${opts.backendId} does not expose runtimeCore.createExecutionRunBackend`);
            }
            let materializedConnectedServicesSelection:
                ResolvedExecutionRunConnectedServicesSelection | null =
                providerLaunch?.providerBinding
                && providerLaunch.connectedServices
                && hasConnectedExecutionRunBinding(
                    providerLaunch.connectedServices,
                )
                    ? {
                        bindings: providerLaunch.connectedServices,
                        source:
                            connectedServicesSelection?.source ?? 'explicit',
                        hadCredentials:
                            connectedServicesSelection?.hadCredentials ?? null,
                    }
                    : providerLaunch?.providerBinding
                        ? null
                        : connectedServicesSelection;
            // Connected-services env resolution (generic, provider-agnostic): resolved via the
            // daemon bridge BEFORE the per-backend launch and merged into the isolation bundle
            // env so every backend path (catalog/ACP + plugin) receives it the same way.
            // Connected selections FAIL CLOSED: a throw here rejects the run's backend
            // resolution loudly instead of silently running on ambient/native auth.
            // Defaulting happens INSIDE the helper through the session spawn-defaulting owner
            // (QA2-F02) — never from this process's account-settings snapshot.
            const connectedServicesRunKey = String(opts.runId ?? '').trim() || `run_${opts.backendId}_${randomUUID()}`;
            let connectedServicesEnv: Awaited<
                ReturnType<typeof resolveExecutionRunConnectedServicesEnv>
            > = null;
            let requesterHome: Awaited<ReturnType<typeof resolveExecutionRunRequesterHome>> | undefined;
            let usesHostHome = false;
            let secretReferenceRedaction: ReturnType<typeof createProviderRedactionLease> | null = null;
            let releaseSecretReferenceTranscript: readonly (() => void)[] = [];
            const closeSecretReference = () => {
                for (const release of releaseSecretReferenceTranscript) release();
                secretReferenceRedaction?.close();
            };
            const failStartup = async (error: unknown): Promise<never> => {
                const launchFailure = providerLaunch || secretReferenceRedaction
                    ? sanitizeExecutionRunError(error, value => {
                        const providerSafe = providerLaunch?.sanitizeDiagnosticText(value) ?? value;
                        return secretReferenceRedaction?.redact(providerSafe) ?? providerSafe;
                    }, opts.runId ? { runId: opts.runId } : undefined)
                    : error;
                const startupCleanup = createProviderLaunchResourceScope({
                    onCleanupError: () => logger.warnLocalFile('[Execution Run] Launch resource cleanup failed', { runId: opts.runId }),
                });
                startupCleanup.register(closeSecretReference);
                startupCleanup.register(providerLaunch?.cleanupOnExit);
                startupCleanup.register(requesterHome ? () => requesterHome?.cleanup() : null);
                startupCleanup.register(connectedServicesEnv ? () => connectedServicesEnv?.cleanup() : null);
                await startupCleanup.release().catch(() => undefined);
                throw launchFailure;
            };
            try {
                const providerSource = providerLaunch?.providerBinding?.source;
                if (providerSource?.kind === 'connected_account' && providerLaunch?.connectedServices) {
                    materializedConnectedServicesSelection = await resolveConnectedServicesSelection(providerLaunch.connectedServices);
                }
                if (credentialBackendTarget && usesExecutionRunProviderModel(opts)) {
                    await assertExecutionRunStructuredAnalysisModelAllowed({
                        backendTarget: convertBackendTargetRefV2ToV1(credentialBackendTarget),
                        intent: opts.start?.intent,
                        modelId: opts.modelId,
                        modelSelection: opts.modelSelection,
                        teamCredentialModel: opts.teamCredentialModel,
                        prepared: providerLaunch ?? undefined,
                        signal,
                    });
                }
                // The Run owner learns its exact selection before the daemon
                // materializes it: direct Team material is opened inside that
                // materialization, and the Home asks the Run owner to attest it.
                if (materializedConnectedServicesSelection && opts.onConnectedServicesSelection) {
                    await opts.onConnectedServicesSelection({
                        connectedServicesBindings: materializedConnectedServicesSelection.bindings,
                        agentContribution: credentialResolution.agent.identity ?? null,
                    });
                }
                connectedServicesEnv = await trace('connected_services_materialization', () => resolveExecutionRunConnectedServicesEnv({
                    signal,
                    runId: connectedServicesRunKey,
                    ...(opts.controllerOccurrenceId ? { controllerOccurrenceId: opts.controllerOccurrenceId } : {}),
                    backendId: credentialResolution.backendId,
                    backendSourceKind: opts.backendSourceKind ?? 'built_in',
                    agentCatalogEntry: credentialResolution.agent.catalogEntry ?? null,
                    contributions: opts.engineRegistry?.contributions,
                    ...(opts.connectedServices !== undefined
                        ? {
                            connectedServices:
                                providerLaunch?.connectedServices
                                ?? opts.connectedServices,
                        }
                        : {}),
                    ...(opts.connectedServicesDefaultServiceIds && opts.connectedServicesDefaultServiceIds.length > 0
                        ? { connectedServicesDefaultServiceIds: opts.connectedServicesDefaultServiceIds }
                        : {}),
                    launchAuthority: opts.launchAuthority,
                    resolvedSelection: materializedConnectedServicesSelection,
                    cwd: opts.cwd,
                    modelId: boundedOpenInputs?.configuration.model.value ?? opts.modelSelection?.modelId ?? opts.modelId,
                }));
                activeConnectedServicesEnv = connectedServicesEnv;
                signal.throwIfAborted();
                if (connectedServicesEnv && opts.onConnectedServicesRegistration) {
                    await opts.onConnectedServicesRegistration(connectedServicesEnv.registration);
                }
                // A guest's own Session is signed in as the guest and holds only their values, so its Run is their own.
                // The Agent's ordinary home there is still the computer owner's.
                usesHostHome = opts.launchAuthority === 'installed_account' && !await isSignedInOnAnotherPersonsComputer();
                // An account selected for this person already comes with their own home.
                if (!usesHostHome && opts.launchAuthority !== 'unattributed' && !connectedServicesEnv) {
                    requesterHome = await trace('requester_home', () => resolveExecutionRunRequesterHome({ signal,
                        runId: connectedServicesRunKey, agentId: credentialResolution.agentId, cwd: opts.cwd,
                        ...(opts.controllerOccurrenceId ? { controllerOccurrenceId: opts.controllerOccurrenceId } : {}) }));
                }
            } catch (error) {
                return await failStartup(error);
            }
            let secretReferenceEnvironment: Readonly<Record<string, string>> =
                opts.secretReferenceEnvironment ?? {};
            if (opts.secretReferenceOverlay && !opts.secretReferenceEnvironment) {
                try {
                    const snapshot = await trace('secret_reference_snapshot', () => opts.resolveAccountSettingsSnapshot?.({
                        secretReferenceOverlay: opts.secretReferenceOverlay,
                    })) ?? null;
                    if (!snapshot) {
                        throw new LaunchSecretReferenceOverlayError('reference_unavailable', 'launch');
                    }
                    const operationContext = opts.resolveAccountSettingsSnapshot?.readOperationContext?.() ?? undefined;
                    secretReferenceEnvironment = resolveSecretReferenceOverlayEnvironment({
                        savedSecretMaterializer: createSavedSecretMaterializerFromSnapshotV1(snapshot, { operationContext }),
                        accountSettings: snapshot.settings,
                        settingsSecretsReadKeys: snapshot.settingsSecretsReadKeys,
                        ...(snapshot.savedSecretResources
                            ? { savedSecretResources: snapshot.savedSecretResources }
                            : {}),
                        secretReferenceOverlay: opts.secretReferenceOverlay,
                    });
                } catch (error) {
                    if (
                        error instanceof LaunchSecretReferenceOverlayError
                        || error instanceof SavedSecretOperationAdmissionError
                    ) {
                        return await failStartup(attachLaunchSecretReferenceOverlayProviderError(error));
                    }
                    return await failStartup(error);
                }
            }
            // Its secrets reach the Agent as a Session's do: in the environment of its own process.
            secretReferenceEnvironment = { ...secretReferenceEnvironment,
                ...readBroughtAgent(opts.agentTarget)?.secretEnvironment, ...readBroughtAgent(opts.runnerAgentTarget)?.secretEnvironment };
            let presetEnvironment: Awaited<ReturnType<typeof import('./presetEnvironment')['readExecutionRunPresetEnvironment']>> = { values: {}, secretValues: [] };
            if (opts.presetId) {
                try {
                    const { readExecutionRunPresetEnvironment } = await import('./presetEnvironment');
                    presetEnvironment = await readExecutionRunPresetEnvironment({ presetId: opts.presetId, inherited: opts.presetInherited, broughtPreset: opts.broughtPreset, signal,
                        resolveAccountSettingsSnapshot: opts.resolveAccountSettingsSnapshot,
                        reservedEnvironmentVariableNames: new Set(AgentProviderRequirementsV1Schema.safeParse(
                            credentialResolution.agent.definition?.providerRequirements).data?.authIsolation.ownedEnvKeys),
                        ...(opts.launchAuthority === 'installed_account' ? { machineEnvironment: sessionProcessEnvironment() } : {}) });
                } catch (error) {
                    return await failStartup(error);
                }
            }
            const diagnosticValues = [...Object.values(secretReferenceEnvironment), ...presetEnvironment.secretValues];
            // The admitted overlay values and the Preset's own secret values are this Run's secrets: kept out of its process output and,
            // in the Run's own transcript scope, out of what its Agent writes.
            if (diagnosticValues.length > 0) {
                secretReferenceRedaction = createProviderRedactionLease({
                    values: diagnosticValues,
                });
                releaseSecretReferenceTranscript = diagnosticValues.filter(value => value.length > 0)
                    .map(registerSessionTranscriptSecret);
            }
            const composeIsolationEnvironment = async (connected: typeof connectedServicesEnv) => {
                const agents = [engineResolution.agent, credentialResolution.agent];
                // An account that signs in something else than the Agent (none of its purposes) picks nothing here.
                const accountOrProviderPicked = connected && connected.producedConnectedAccountPurposes?.length !== 0
                    || providerLaunch?.providerBinding;
                const presetSecrets = accountOrProviderPicked
                    ? withoutReplacedPresetKeys(agents, secretReferenceEnvironment, Object.keys(secretReferenceEnvironment)) : secretReferenceEnvironment;
                const prepared = { ...presetEnvironment.values, ...requesterHome?.env, ...connected?.env, ...providerLaunch?.environment, ...presetSecrets };
                const picked = accountOrProviderPicked
                    || picksAgentSignIn(agents, { plain: presetEnvironment.values, secretNames: Object.keys(secretReferenceEnvironment) });
                const processEnv = sessionProcessEnvironment();
                const own = opts.launchAuthority === 'installed_account';
                const { values, unset } = prepareAgentLaunchEnvironment({
                    processEnv, environment: prepared, pickedSignIn: picked ? { agents, values: prepared } : undefined,
                    connectedAccountUnsets: connected?.unsetEnvKeys, providerUnsets: providerLaunch?.unsetEnvKeys,
                    hostSignIn: own ? { kind: 'own' } : { kind: 'withheld',
                        agentCliPathKey: resolveAgentCliOverrideEnvKey(credentialResolution.agent.runtimeSpec?.id ?? credentialResolution.agentId) },
                });
                const nativeHome = usesHostHome && opts.start?.retentionPolicy === 'resumable'
                    ? await resolveAgentNativeHomeLaunchEnvironment({
                        agent: credentialResolution.agent.catalogEntry,
                        settings: opts.accountSettings ?? {},
                        environment: stripUnsetEnvironmentVariables({ ...processEnv, ...values }, unset),
                        directory: opts.cwd,
                        signal,
                    }) : {};
                const launch = resolveNativeAgentLaunchEnvironment({ processEnv, unsetEnvironmentVariables: unset,
                    environmentVariables: { ...stripUnsetEnvironmentVariables(nativeHome, unset), ...values } });
                return { unset: launch.unset, env: launch.values };
            };
            let isolationEnv: ReturnType<typeof stripUnsetEnvironmentVariables>;
            let isolationUnsetEnvKeys: ReturnType<typeof normalizeUnsetEnvKeys>;
            const prepareRunnerAccount = credentialResolution.agent.catalogEntry?.prepareConnectedAccountLaunchEnvironment;
            const prepareRunnerLaunch = () => {
                // A Run on a connected account takes its Agent's preparation, as a Session does; one on a model source takes that source's
                // address and key. A review engine also needs the purposes.
                if (!opts.runnerAgentTarget && (!connectedServicesEnv || !prepareRunnerAccount || providerLaunch?.providerBinding)) return undefined;
                if (connectedServicesEnv && connectedServicesEnv.producedConnectedAccountPurposes === undefined) {
                    throw new ExecutionRunConnectedServicesError('Execution-run Connected Account purpose materialization is unavailable. Restart the daemon.', 'connected_service_run_materialization_unavailable');
                }
                const purposes = connectedServicesEnv?.producedConnectedAccountPurposes ?? [];
                const prepared = prepareRunnerAccount?.({ purposes, launchEnvironment: { values: isolationEnv, unset: isolationUnsetEnvKeys },
                    modelId: boundedOpenInputs?.configuration.model.value ?? opts.modelSelection?.modelId ?? opts.modelId });
                if (prepared) {
                    isolationEnv = { ...prepared.launchEnvironment.values };
                    isolationUnsetEnvKeys = [...prepared.launchEnvironment.unset];
                }
                return { purposes: prepared?.purposes ?? purposes, materialization: prepared?.materialization };
            };
            let runnerAccount: ReturnType<typeof prepareRunnerLaunch>;
            try {
                ({ env: isolationEnv, unset: isolationUnsetEnvKeys } = await composeIsolationEnvironment(connectedServicesEnv));
                runnerAccount = prepareRunnerLaunch();
            }
            catch (error) {
                return await failStartup(error);
            }
            const canRetryNativeCapacity = usesHostHome && !providerLaunch?.providerBinding;
            let nativeRetryScheduler: ConnectedServiceTemporaryThrottleRetryScheduler | undefined;
            const prepareRuntimeFailureRecovery: NonNullable<CreateCliExecutionRunBackendParams['prepareRuntimeFailureRecovery']> = async input => {
                const incumbent = connectedServicesEnv;
                if (!incumbent) {
                    const classification = readConnectedServiceRuntimeFailureFromDiagnostic(input.diagnostic);
                    if (!canRetryNativeCapacity || classification?.kind !== 'capacity') return { status: 'failed' };
                    if (!nativeRetryScheduler) {
                        const scheduler = new ConnectedServiceTemporaryThrottleRetryScheduler({
                            nowMs: Date.now,
                            resume: async () => ({ status: 'superseded', reason: 'run_waiter_unavailable' }),
                        });
                        nativeRetryScheduler = scheduler;
                        providerResources.register(async () => {
                            try { await scheduler.finishRun(connectedServicesRunKey); }
                            finally { scheduler.dispose(); }
                        });
                    }
                    const result = await recoverConnectedServiceRuntimeFailure({
                        scope: { kind: 'run', runId: connectedServicesRunKey },
                        classification, selection: null, switchCoordinator: null,
                        temporaryThrottleScheduler: nativeRetryScheduler,
                        continuation: {
                            interruptedOriginId: input.interruptedOriginId, recoveryKind: 'capacity',
                            resumePromptMode: await resolveContinuationResumePromptMode({ readAccountSettings: () => opts.accountSettings }),
                            customResumePrompt: readContinuationCustomResumePrompt(opts.accountSettings),
                        },
                        signal: input.signal, isCurrent: () => !signal.aborted,
                        nowMs: Date.now, onRecoveryWaiting: input.onRecoveryWaiting,
                    });
                    if (result.status !== 'continue') return { status: 'failed' };
                    return { status: 'continue', input: result.input,
                        prepareResume: async () => ({ values: isolationEnv, unset: isolationUnsetEnvKeys }) };
                }
                const progress: { wait?: SessionUsageLimitRecoveryV1 } = {};
                let result = await incumbent.recoverRuntimeFailure({ ...input, onRecoveryWaiting(wait) {
                    progress.wait = wait;
                    input.onRecoveryWaiting?.(wait);
                } });
                input.signal.throwIfAborted();
                const wait = progress.wait;
                const auth = wait?.selectedAuth;
                if (result === null && wait && wait.nextCheckAtMs !== null && auth?.serviceId) {
                    // Hold the announced deadline in this process without writing the daemon's intent.
                    let intent: ConnectedServiceTemporaryThrottleRetryIntent | null = null;
                    const scheduler = new ConnectedServiceTemporaryThrottleRetryScheduler({
                        nowMs: Date.now,
                        resume: async () => ({ status: 'superseded', reason: 'run_waiter_unavailable' }),
                        store: { read: () => intent, write: (_key, value) => { intent = value; } },
                    });
                    try {
                        const due = await scheduler.waitForRecovery({
                            scope: { kind: 'run', runId: connectedServicesRunKey },
                            serviceId: auth.serviceId, profileId: auth.kind === 'native' ? null : auth.profileId,
                            groupId: auth.kind === 'group' ? auth.groupId : null,
                            issueFingerprint: wait.issueFingerprint, resetAtMs: wait.nextCheckAtMs,
                        }, input.signal);
                        input.signal.throwIfAborted();
                        if (due.status === 'resumed') {
                            // Let the current daemon reattest the surviving Run through its existing entry point.
                            await checkExecutionRunConnectedServicesGenerationCurrent({
                                runId: connectedServicesRunKey, runnerPid: process.pid, registration: incumbent.registration,
                            }, { signal: input.signal });
                            input.signal.throwIfAborted();
                            result = await incumbent.recoverRuntimeFailure(input);
                        }
                    } finally {
                        scheduler.dispose();
                    }
                }
                input.signal.throwIfAborted();
                if (result?.status !== 'continue') {
                    const reason = result?.reason;
                    // The limit alone would hide that nobody's access is left to go on with.
                    if (CONNECTED_SERVICE_CURRENTNESS_AUTHORITY_FAILURE_CODES.some(code => code === reason)) {
                        throw Object.assign(new Error('The sign-in this Run was started with is no longer available on this computer.'),
                            { code: reason });
                    }
                    return { status: 'failed' };
                }
                const quota = readConnectedServiceRuntimeFailureFromDiagnostic(input.diagnostic);
                const previous = quota?.kind === 'usage_limit' && quota.quotaScope === 'account' && quota.groupId
                    ? readConnectedServiceChildMemberLogContextFromEnv(incumbent.env)
                        .find(member => member.serviceId === quota.serviceId && member.groupId === quota.groupId)
                    : undefined;
                return {
                    ...(previous ? {
                        onResumed() {
                            if (!connectedServicesEnv) return;
                            const next = readConnectedServiceChildMemberLogContextFromEnv(connectedServicesEnv.env)
                                .find(member => member.serviceId === previous.serviceId && member.groupId === previous.groupId);
                            if (next && next.profileId !== previous.profileId) {
                                logger.infoFile('[Execution Run] Reopened after account quota', {
                                    runId: opts.runId, reason: 'usage_limit', groupId: previous.groupId,
                                    fromProfileId: previous.profileId, toProfileId: next.profileId,
                                });
                            }
                        },
                    } : {}),
                    status: 'continue',
                    input: result.input,
                    async prepareResume() {
                        if (result.rematerialize) {
                            // Preserve the checkpoint in place; releasing the
                            // incumbent first would remove native resume state.
                            const next = await incumbent.rematerializeForRecovery(input.providerSessionId);
                            connectedServicesEnv = next;
                            activeConnectedServicesEnv = next;
                            ({ env: isolationEnv, unset: isolationUnsetEnvKeys } = await composeIsolationEnvironment(next));
                            input.signal.throwIfAborted();
                            runnerAccount = prepareRunnerLaunch();
                            await opts.onConnectedServicesRegistration?.(next.registration);
                        }
                        input.signal.throwIfAborted();
                        return { values: isolationEnv, unset: isolationUnsetEnvKeys };
                    },
                };
            };
            const runtimeOpts = {
                ...(opts.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
                ...(opts.projectContext ? { projectContext: opts.projectContext } : {}),
                ...(opts.projectSetupOperation ? { projectSetupOperation: opts.projectSetupOperation } : {}),
                ...(opts.resolveProjectSetupOperation ? { resolveProjectSetupOperation: opts.resolveProjectSetupOperation } : {}),
                ...(opts.onProjectSetupQuestion ? { onProjectSetupQuestion: opts.onProjectSetupQuestion } : {}),
                cwd: opts.cwd,
                scope: opts.scope,
                nativeProcessOwner: opts.nativeProcessOwner,
                ...(opts.machineId ? { machineId: opts.machineId } : {}),
                runId: opts.runId,
                ...(opts.controllerOccurrenceId ? { controllerOccurrenceId: opts.controllerOccurrenceId } : {}),
                ...(opts.callId ? { callId: opts.callId } : {}),
                ...(opts.sidechainId ? { sidechainId: opts.sidechainId } : {}),
                ...(opts.getPermissionRequestStore
                    ? { getPermissionRequestStore: opts.getPermissionRequestStore }
                    : {}),
                backendId: engineResolution.backendId,
                backendTarget: opts.backendTarget,
                runnerAgentTarget: opts.runnerAgentTarget,
                ...(opts.runnerAgentTarget ? {
                    resolveRunnerExecutable: async (pathCommand?: string) => {
                        const native = opts.runId
                            ? await opts.projectLaunchContext?.prepareNativeOperation?.(opts.cwd, signal, opts.runId)
                            : undefined;
                        const member = native?.memberIdentity ? createMemberAgentCliLaunchContext({
                            material: { memberIdentity: native.memberIdentity, runtimeHome: native.materialTarget.runtimeHome },
                            managedHappierBinaryPath: native.agentIsolation.managedHappierBinaryPath,
                            signal,
                        }) : undefined;
                        return await resolveNestedRunnerExecutable({
                            runtimeSpec: credentialResolution.agent.runtimeSpec,
                            cwd: native?.workingDirectory ?? opts.cwd,
                            hostEnvironment: createAgentCliHostResolutionEnvironment({
                                processEnv: sessionProcessEnvironment(), happyHomeDir: opts.happyHomeDir ?? configuration.happyHomeDir,
                            }),
                            childEnvironment: isolationEnv,
                            unsetEnvKeys: isolationUnsetEnvKeys,
                            pathCommand,
                            member,
                        });
                    },
                } : {}),
                modelId: opts.modelId,
                ...(boundedOpenInputs?.modelSelection
                    ? { modelSelection: boundedOpenInputs.modelSelection }
                    : {}),
                ...(opts.sessionConfigOptionOverrides
                    ? { sessionConfigOptionOverrides: opts.sessionConfigOptionOverrides }
                    : {}),
                ...(opts.causalPermissionAuthority
                    ? { causalPermissionAuthority: opts.causalPermissionAuthority }
                    : {}),
                ...(opts.reviewVerification ? { reviewVerification: opts.reviewVerification } : {}),
                ...(boundedOpenInputs
                    ? { configuration: boundedOpenInputs.configuration }
                    : {}),
                ...(opts.start?.runtimeDescriptorV1
                    ? { runtimeDescriptorV1: opts.start.runtimeDescriptorV1 }
                    : {}),
                ...(providerLaunch?.providerBinding
                    ? { providerBinding: providerLaunch.providerBinding }
                    : {}),
                ...(providerLaunch?.explainFailure ? { explainProviderFailure: providerLaunch.explainFailure } : {}),
                ...(providerLaunch || secretReferenceRedaction
                    ? {
                        ...(providerLaunch
                            ? { revalidateProviderBeforeOpen: providerLaunch.revalidateBeforeCommit }
                            : {}),
                        sanitizeProviderDiagnosticText:
                            (value: string) => secretReferenceRedaction?.redact(
                                providerLaunch?.sanitizeDiagnosticText(value) ?? value,
                            ) ?? providerLaunch?.sanitizeDiagnosticText(value) ?? value,
                    }
                    : {}),
                ...(runnerAccount ? { runnerConnectedAccountPurposes: runnerAccount.purposes,
                    ...(runnerAccount.materialization ? { runnerConnectedAccountMaterialization: runnerAccount.materialization } : {}) } : {}),
                permissionMode: opts.permissionMode,
                workspaceWrites: opts.workspaceWrites,
                nativeSandbox: opts.nativeSandbox,
                accountSettings: opts.accountSettings ?? null,
                ...(opts.resolveAccountSettingsSnapshot ? { resolveAccountSettingsSnapshot: opts.resolveAccountSettingsSnapshot } : {}),
                ...(opts.workflowActionContext ? { workflowActionContext: opts.workflowActionContext } : {}),
                ...(opts.readApprovalProfileSelection ? { readApprovalProfileSelection: opts.readApprovalProfileSelection } : {}),
                start: opts.start ?? null,
                ...(opts.functionTools ? { functionTools: opts.functionTools } : {}),
                ...(opts.onToolNormalizationSource ? { onToolNormalizationSource: opts.onToolNormalizationSource } : {}),
                ...(opts.happierSessionId ? { happierSessionId: opts.happierSessionId } : {}),
                ...(opts.sessionInteractionHost ? { sessionInteractionHost: opts.sessionInteractionHost } : {}),
                ...(opts.sessionOwnedRunScope ? { sessionOwnedRunScope: opts.sessionOwnedRunScope } : {}),
                ...(connectedServicesEnv ? {
                    connectedServiceRuntimeAuthRefresh: (...args: Parameters<NonNullable<CreateCliExecutionRunBackendParams['connectedServiceRuntimeAuthRefresh']>>) => connectedServicesEnv!.refreshRuntimeAuth(...args),
                } : {}),
                ...(connectedServicesEnv || canRetryNativeCapacity ? {
                    prepareRuntimeFailureRecovery,
                    connectedServiceRuntimeTurnCompleted: async () => {
                        if (connectedServicesEnv) await connectedServicesEnv.completeRuntimeTurn();
                        else await nativeRetryScheduler?.finishRun(connectedServicesRunKey);
                    },
                } : {}),
                get isolation() { return { env: isolationEnv, unsetEnvKeys: isolationUnsetEnvKeys }; },
            };

            let runtime: ExecutionRunHostRuntime;
            try {
                const providerCurrent = providerLaunch
                    ? await trace('runtime_provider_commit', () => providerLaunch.revalidateBeforeCommit(signal)) : undefined;
                if (providerCurrent && !providerCurrent.ok) {
                    throw createExecutionRunProviderRefusal(providerCurrent.error);
                }
                const selectedModelSupportsStructuredOutput = opts.start?.intent === 'review'
                    ? providerLaunch?.providerBinding && effectiveBackendTarget
                        ? await readExecutionRunSelectedModelStructuredOutputSupport({ backendTarget: convertBackendTargetRefV2ToV1(credentialBackendTarget ?? effectiveBackendTarget),
                            prepared: providerLaunch, signal })
                        : await opts.start.readSelectedModelStructuredOutputSupport?.(signal) ?? false
                    : undefined;
                runtime = await trace('runtime_create', () => runtimeCore!.createExecutionRunBackend!({
                    ...runtimeOpts,
                    ...(selectedModelSupportsStructuredOutput !== undefined ? { selectedModelSupportsStructuredOutput } : {}),
                }));
            } catch (error) {
                return await failStartup(error);
            }

            const runtimeWithIdentity = withExecutionRunRuntimeIdentityPublication({
                runtime,
                identity: buildExecutionRunRuntimeIdentityPublication(engineResolution),
                modelContextWindowTokens: providerLaunch?.providerBinding?.model.contextWindowTokens,
            });
            opts.onEffectiveEngine?.({
                agentId: engineResolution.agentId,
            });
            // Authored model preferences are not proof of the model the Agent used.
            const unsubscribeEffectiveEngine = opts.onEffectiveEngine
                ? runtimeWithIdentity.subscribeRuntimeEvents?.((event) => {
                    if (event.kind !== 'usage-observed') return;
                    const observedModel = event.modelId ?? (event.context?.source !== 'derived_estimate' ? event.context?.modelId : null);
                    if (observedModel) opts.onEffectiveEngine?.({ agentId: engineResolution.agentId, modelId: observedModel });
                })
                : undefined;
            const withEffectiveEngineCleanup = unsubscribeEffectiveEngine
                ? withExecutionRunHostRuntimeCleanup(runtimeWithIdentity, unsubscribeEffectiveEngine)
                : runtimeWithIdentity;
            // Connected-services release runs at run end for EVERY retention policy: it
            // unregisters the run's runtime-registry targets and triggers daemon-side cleanup.
            const withProviderCleanup = providerLaunch?.cleanupOnExit
                ? withExecutionRunHostRuntimeCleanup(
                    withEffectiveEngineCleanup,
                    providerLaunch.cleanupOnExit,
                )
                : withEffectiveEngineCleanup;
            const withSecretReferenceCleanup = secretReferenceRedaction
                ? withExecutionRunHostRuntimeCleanup(
                    withProviderCleanup,
                    async () => { closeSecretReference(); },
                )
                : withProviderCleanup;
            return connectedServicesEnv || requesterHome
                ? withExecutionRunHostRuntimeCleanup(withSecretReferenceCleanup, async () => await (connectedServicesEnv ?? requesterHome)?.cleanup())
                : withSecretReferenceCleanup;
        })();
        return await resolvedBackendPromise;
    };

    return {
        resolveRuntime: resolveBackend,
        ownsDetachedAgentProcesses: opts.scope === 'detached',
        async retireProviderResources() {
            // Generic lazy disposal intentionally does not await provisioning.
            // Provider acquisition must settle before its retained scopes retire.
            await resolvedBackendPromise?.catch(() => undefined);
            await providerResources.retire();
        },
        async recoverRejectedStart(error) {
            const retry = await activeConnectedServicesEnv?.recoverRejectedStart(error.classification) ?? false;
            if (retry) resolvedBackendPromise = null;
            return retry;
        },
    };
}

export function createExecutionRunRuntime(opts: Readonly<{
    backgroundTaskDirect?: true | 'voice_auto';
    nativeSandbox?: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionConfigurationSnapshot['nativeSandbox'];
    nativeProcessOwner?: CreateCliExecutionRunBackendParams['nativeProcessOwner'];
    onToolNormalizationSource?: CreateCliExecutionRunBackendParams['onToolNormalizationSource'];
    functionTools?: CreateCliExecutionRunBackendParams['functionTools'];
    workflowActionContext?: CreateCliExecutionRunBackendParams['workflowActionContext'];
    readApprovalProfileSelection?: CreateCliExecutionRunBackendParams['readApprovalProfileSelection'];
    projectLaunchContext?: CreateCliExecutionRunBackendParams['projectLaunchContext'];
    projectContext?: CreateCliExecutionRunBackendParams['projectContext'];
    projectSetupOperation?: CreateCliExecutionRunBackendParams['projectSetupOperation'];
    resolveProjectSetupOperation?: CreateCliExecutionRunBackendParams['resolveProjectSetupOperation'];
    onProjectSetupQuestion?: CreateCliExecutionRunBackendParams['onProjectSetupQuestion'];
    launchAuthority: ExecutionRunLaunchAuthority;
    cwd: string;
    runId?: string;
    controllerOccurrenceId?: string;
    callId?: string;
    sidechainId?: string;
    scope: ExecutionRunRetainedInteractionScope;
    getPermissionRequestStore?: ExecutionRunPermissionRequestStoreProvider;
    backendId: string;
    backendTarget?: BackendTargetRefV2Input;
    runnerAgentTarget?: AgentExecutionTargetV1;
    modelId?: string;
    modelSelectionSource?: CreateCliExecutionRunBackendParams['modelSelectionSource'];
    onEffectiveEngine?: (engine: Readonly<{ agentId: string; modelId?: string }>) => void;
    modelSelection?: PersonalSessionModelRef;
    configuration?: CreateCliExecutionRunBackendParams['configuration'];
    /** Matching attached Session metadata, retained only for this runtime construction. */
    sessionConfigurationMetadata?: import('@/api/types').Metadata;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    /** With a pool as the model source: which account in it pays, decided when this runtime opens. */
    resolvePoolTeamAccount?: (signal: AbortSignal) => Promise<Awaited<ReturnType<typeof resolvePoolRunTeamAccount>>>;
    onConnectedServicesDefaultWarning?: (warning: ConnectedServicesDefaultUnavailableDetailsV1) => void;
    sessionConfigOptionOverrides?: AcpConfigOptionOverridesV1;
    secretReferenceOverlay?: SecretReferenceOverlayV1;
    secretReferenceEnvironment?: Readonly<Record<string, string>>;
    broughtAgents?: ExecutionRunBroughtAgents;
    broughtProvider?: SelectedProviderConnectionV1;
    /** The Preset this Run started with. Every launch reads its current plain values. */
    presetId?: string;
    presetInherited?: boolean;
    broughtPreset?: RestrictedStartLaunchProfileV1;
    causalPermissionAuthority?: SessionInputCausalPermissionAuthorityV1;
    reviewVerification?: CreateCliExecutionRunBackendParams['reviewVerification'];
    permissionMode: string;
    workspaceWrites?: 'allow' | 'deny';
    accountSettings?: Readonly<Record<string, unknown>> | null;
    connectedServices?: ConnectedServiceBindingsV2 | null;
    connectedServicesDefaultServiceIds?: readonly string[];
    start?: ExecutionRunBackendStartContext | null;
    happyHomeDir?: string | null;
    engineRegistry?: ResolvedCliEngineRegistry;
    /** Owning Happier Session id when the host scope has one; absent for detached Runs. */
    happierSessionId?: string;
    sessionInteractionHost?: NativeAgentSessionInteractionHostBinding;
    sessionOwnedRunScope?: ExecutionRunHostRunScopeBinding;
    prepareRunTeamCredentialProviderBinding?: ExecutionRunTeamCredentialProviderBindingPreparer;
    onConnectedServicesRegistration?: (registration: ExecutionRunConnectedServicesLaunchV1) => void | Promise<void>;
    onConnectedServicesSelection?: (selection: ExecutionRunConnectedServicesSelectionReport) => void | Promise<void>;
    machineId?: string;
    resolveProvidersFeatureEnabled?: () => boolean | Promise<boolean>;
    resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
    resolveManagedPurposeBindingIntentSelection?: import('@/providers/modelManagement/connectedAccountCatalog').ResolveManagedProviderPurposeBindingIntentSelection;
    managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
    connectedAccountProviderLaunch?: ExecutionRunConnectedAccountProviderLaunch;
    readModelProjection?: ProviderRuntimeModelProjectionReader;
    prepareManagedEndpoint?: DirectManagedProviderEndpointPreparer;
    providerLaunch?: ExecutionRunProviderLaunchServices;
    resolveAccountSettingsSnapshot?: import('@/settings/accountSettings/activeAccountSettingsSnapshot').AccountSettingsSnapshotResolver;
}>): ExecutionRunHostRuntime {
    const resolvedBackendTarget = resolveExecutionRunCompatBackendTarget(opts.backendTarget);
    const backendId = String(opts.backendId ?? '').trim();
    const accountSettings = resolveExecutionRunAccountSettings(opts.accountSettings);
    if (accountSettings && resolvedBackendTarget?.canonical.sourceKind === 'built_in') {
        assertBackendEnabledByAccountSettings({
            agentId: resolvedBackendTarget.compat.kind === 'builtInAgent' ? resolvedBackendTarget.compat.agentId as AgentId : undefined,
            backendTarget: resolvedBackendTarget.compat,
            settings: accountSettings,
        });
    }
    if (accountSettings && resolvedBackendTarget?.canonical.sourceKind === 'configured') {
        assertBackendEnabledByAccountSettings({
            backendTarget: resolvedBackendTarget.compat,
            settings: accountSettings,
        });
    }
    const persistedTarget = resolvedBackendTarget
        ? writePersistedBackendTargetRefV2(resolvedBackendTarget.canonical) : null;
    const agentTarget = persistedTarget?.kind === 'agent' && persistedTarget.definitionId !== undefined
        ? persistedTarget : undefined;
    const runtimeBackendId = backendId;
    const runtimeBackendTarget = resolvedBackendTarget?.canonical.sourceKind === 'configured'
        ? {
            ...resolvedBackendTarget.canonical,
            configuredBackendId: resolvedBackendTarget.canonical.configuredBackendId ?? resolvedBackendTarget.canonical.backendId,
            sourceKind: 'configured' as const,
        }
        : resolvedBackendTarget?.canonical;
    const runtimeShellConfig = createEngineExecutionRunRuntimeShellConfig({
            launchAuthority: opts.launchAuthority,
            ...(opts.backgroundTaskDirect ? { backgroundTaskDirect: opts.backgroundTaskDirect } : {}),
            nativeSandbox: opts.nativeSandbox,
            nativeProcessOwner: opts.nativeProcessOwner,
            ...(opts.functionTools ? { functionTools: opts.functionTools } : {}),
                ...(opts.onToolNormalizationSource ? { onToolNormalizationSource: opts.onToolNormalizationSource } : {}),
            ...(opts.workflowActionContext ? { workflowActionContext: opts.workflowActionContext } : {}),
            ...(opts.readApprovalProfileSelection ? { readApprovalProfileSelection: opts.readApprovalProfileSelection } : {}),
            ...(opts.projectLaunchContext ? { projectLaunchContext: opts.projectLaunchContext } : {}),
            ...(opts.projectContext ? { projectContext: opts.projectContext } : {}),
            ...(opts.projectSetupOperation ? { projectSetupOperation: opts.projectSetupOperation } : {}),
            ...(opts.resolveProjectSetupOperation ? { resolveProjectSetupOperation: opts.resolveProjectSetupOperation } : {}),
            ...(opts.onProjectSetupQuestion ? { onProjectSetupQuestion: opts.onProjectSetupQuestion } : {}),
            cwd: opts.cwd,
            scope: opts.scope,
            runId: opts.runId,
            ...(opts.controllerOccurrenceId ? { controllerOccurrenceId: opts.controllerOccurrenceId } : {}),
            ...(opts.callId ? { callId: opts.callId } : {}),
            ...(opts.sidechainId ? { sidechainId: opts.sidechainId } : {}),
            ...(opts.getPermissionRequestStore
                ? { getPermissionRequestStore: opts.getPermissionRequestStore }
                : {}),
            backendId: runtimeBackendId,
            ...(agentTarget ? { agentTarget } : {}),
            ...(opts.runnerAgentTarget ? { runnerAgentTarget: opts.runnerAgentTarget } : {}),
            ...(runtimeBackendTarget ? { backendTarget: runtimeBackendTarget } : {}),
            backendSourceKind: resolvedBackendTarget?.canonical.sourceKind ?? 'built_in',
            modelId: opts.modelId,
            onConnectedServicesDefaultWarning: opts.onConnectedServicesDefaultWarning,
            modelSelectionSource: opts.modelSelectionSource,
            ...(opts.onEffectiveEngine ? { onEffectiveEngine: opts.onEffectiveEngine } : {}),
            ...(opts.modelSelection
                ? { modelSelection: opts.modelSelection }
                : {}),
            ...(opts.configuration ? { configuration: opts.configuration } : {}),
            ...(opts.sessionConfigurationMetadata
                ? { sessionConfigurationMetadata: opts.sessionConfigurationMetadata }
                : {}),
            ...(opts.teamCredentialModel
                ? { teamCredentialModel: opts.teamCredentialModel }
                : {}),
            ...(opts.resolvePoolTeamAccount ? { resolvePoolTeamAccount: opts.resolvePoolTeamAccount } : {}),
            ...(opts.sessionConfigOptionOverrides
                ? { sessionConfigOptionOverrides: opts.sessionConfigOptionOverrides }
                : {}),
            ...(opts.secretReferenceOverlay
                ? { secretReferenceOverlay: opts.secretReferenceOverlay }
                : {}),
            ...(opts.secretReferenceEnvironment
                ? { secretReferenceEnvironment: opts.secretReferenceEnvironment }
                : {}),
            ...(opts.broughtAgents ? { broughtAgents: opts.broughtAgents } : {}),
            ...(opts.broughtProvider ? { broughtProvider: opts.broughtProvider } : {}),
            ...(opts.presetId ? { presetId: opts.presetId, presetInherited: opts.presetInherited, broughtPreset: opts.broughtPreset } : {}),
            ...(opts.causalPermissionAuthority
                ? { causalPermissionAuthority: opts.causalPermissionAuthority }
                : {}),
            ...(opts.reviewVerification ? { reviewVerification: opts.reviewVerification } : {}),
            permissionMode: opts.permissionMode,
            workspaceWrites: opts.workspaceWrites,
            accountSettings,
            ...(opts.connectedServices !== undefined ? { connectedServices: opts.connectedServices } : {}),
            ...(opts.connectedServicesDefaultServiceIds && opts.connectedServicesDefaultServiceIds.length > 0
                ? { connectedServicesDefaultServiceIds: opts.connectedServicesDefaultServiceIds }
                : {}),
            start: opts.start ?? null,
            happyHomeDir: opts.happyHomeDir ?? null,
            ...(opts.engineRegistry ? { engineRegistry: opts.engineRegistry } : {}),
            ...(opts.happierSessionId ? { happierSessionId: opts.happierSessionId } : {}),
            ...(opts.sessionInteractionHost ? { sessionInteractionHost: opts.sessionInteractionHost } : {}),
            ...(opts.sessionOwnedRunScope ? { sessionOwnedRunScope: opts.sessionOwnedRunScope } : {}),
            ...(opts.prepareRunTeamCredentialProviderBinding
                ? { prepareRunTeamCredentialProviderBinding: opts.prepareRunTeamCredentialProviderBinding }
                : {}),
            ...(opts.onConnectedServicesRegistration
                ? { onConnectedServicesRegistration: opts.onConnectedServicesRegistration }
                : {}),
            ...(opts.onConnectedServicesSelection
                ? { onConnectedServicesSelection: opts.onConnectedServicesSelection }
                : {}),
            ...(opts.machineId ? { machineId: opts.machineId } : {}),
            ...(opts.resolveProvidersFeatureEnabled
                ? {
                    resolveProvidersFeatureEnabled:
                        opts.resolveProvidersFeatureEnabled,
                }
                : {}),
            ...(opts.resolveAccountSettingsSnapshot
                ? { resolveAccountSettingsSnapshot: opts.resolveAccountSettingsSnapshot }
                : {}),
            ...(opts.resolveManagedPurposeBindingIntent ? { resolveManagedPurposeBindingIntent: opts.resolveManagedPurposeBindingIntent } : {}),
            ...(opts.resolveManagedPurposeBindingIntentSelection ? { resolveManagedPurposeBindingIntentSelection: opts.resolveManagedPurposeBindingIntentSelection } : {}),
            managedProviderAccountAuthority: opts.managedProviderAccountAuthority,
            connectedAccountProviderLaunch: opts.connectedAccountProviderLaunch,
            ...(opts.readModelProjection ? { readModelProjection: opts.readModelProjection } : {}),
            ...(opts.prepareManagedEndpoint ? { prepareManagedEndpoint: opts.prepareManagedEndpoint } : {}),
            ...(opts.providerLaunch ? { providerLaunch: opts.providerLaunch } : {}),
        });
    const runtime = createLazyExecutionRunHostRuntime(runtimeShellConfig);
    return withExecutionRunHostRuntimeCleanup(runtime, runtimeShellConfig.retireProviderResources);
}
