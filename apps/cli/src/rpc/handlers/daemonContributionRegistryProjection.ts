import { readDaemonSourceDeclarations } from './daemonSourceDeclarations';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { DATABASE_CAPTURE_RESOURCE_REF_V1 } from '@happier-dev/protocol/databases/databaseResourceIdentityV1';
import { bindTelemetryCaptureResourceV1,
    type PluginUiDatabaseConnectionReadReferenceV1, type PluginUiTelemetryCaptureReadReferenceV1 } from '@happier-dev/protocol/daemon/machineServiceLogsResource';
import { isSelectedDeploymentDatabaseReadV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { selectCurrentTargetedContribution, type TargetedContributionAdmittedEntry } from '@happier-dev/plugin-sdk';
import { createTargetedContributionsService, projectAdmittedTargetedContributionSnapshot,
    requireAdmittedTargetedOperationExecutionBinding, resolveAdmittedTargetedOperationInput } from '@happier-dev/cli-common/plugins/registration';
import { DATABASE_INSIGHT_SOURCES_POINT_REF_V1, DatabaseDescribeInputV1Schema, DatabaseInsightSourceDescriptorV1ProtocolSchema } from '@happier-dev/plugin-sdk/database';
import type { PluginUiHostReadReferenceV1 } from '@happier-dev/protocol/plugins/ui/client';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { readDaemonPluginSecretConflictDetailsV1 } from '@happier-dev/protocol/plugins/settingsAdministration';
import { readFile } from 'node:fs/promises';
import { DaemonPluginUiCaptureSourceReadRequestSchema, DaemonPluginUiCaptureSourceReadResponseSchema } from '@happier-dev/protocol/daemon/pluginCaptureSources';
import type { MachineLiveStreamCaptureRegistry } from '@/daemon/peer/mediation/stream/captureRegistry';
import { registerPluginCaptureSource } from '@/daemon/peer/mediation/stream/pluginCaptureSource';
import { DaemonPluginStoredImageReadRequestSchema, DaemonPluginStoredImageReadResponseSchema } from '@happier-dev/protocol/daemon/pluginStoredImage';

import type { RpcHandlerContext, RpcHandlerRegistrar } from '@/api/rpc/types';
import type { ApiMachineClient } from '@/api/apiMachine';
import { RPC_ERROR_CODES, RpcError } from '@happier-dev/protocol/rpcErrors';
import { projectMachineRecipeReadTarget } from '@/machines/setup/machineRecipeActionDeps';
import { buildActionExecutorContextForRpc } from './_actionDispatchAdapter';
import { readMachineHomeId } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import { isDelegatedActionRequesterV1 } from '@happier-dev/protocol/actions/delegatedRequesterV1';
import { createDaemonHostResourceActionFailure, createDaemonHostResourceRead, readDaemonHostResourceActionFailure } from './daemonHostResourceRead';
import { readDatabaseProviderReadRecoveryDetailsV1 } from '@happier-dev/protocol/databases/databaseResourceIdentityV1';
import { openDaemonActionReadWatch } from './actionReadWatch';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { createHostReviewedChildPortV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { isHomeAdmittedPresentUserHostInvocation, isPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import type { HostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { configuration } from '@/configuration';
import { runTracedExternalActionStage, traceExternalActionStage } from '@/daemon/externalActions/externalActionPhase';
import { resolveCliFeatureDecision, type CliServerFeaturesSnapshot } from '@/features/featureDecisionService';
import type { PluginCatalogEntry } from '@/plugins/projection/catalog/installed';
import { readCurrentDaemonPluginCatalog } from '@/plugins/daemon/currentCatalog';
import { readPluginSkills } from '@/prompts/skills/library/readPluginSkills';
import { PluginSkillLibraryContentV1Schema } from '@happier-dev/protocol/prompts/library/skills/skillReadV1';
import { pluginSkillIdV1 } from '@happier-dev/protocol/prompts/library/skills/skillLibraryItemV1';
import { mcpProjectionFamily } from '@/plugins/projection/registry/mcp';
import { workflowsProjectionFamily } from '@/plugins/projection/registry/workflows';
import { buildPluginProjectionFamilyV2 } from '@/plugins/projection/families';
import { skillsProjectionFamily } from '@/plugins/projection/registry/skills';
import { machineRecipesProjectionFamily } from '@/plugins/projection/registry/machineRecipes';
import { DaemonContributionRegistryProjectionDescribeRequestSchema, DaemonPluginUiTargetedContributionsReadRequestSchema, DaemonContributionRegistryProjectionAutomationEligibleEventsV1Schema, DaemonPluginUiTargetedSurfaceMountV1Schema, DaemonPluginSettingsGetRequestSchema, DaemonPluginSettingsGetResponseSchema, DaemonPluginSettingsSetRequestSchema, DaemonPluginSettingsSetResponseSchema, DAEMON_PLUGIN_UI_RESOURCE_WATCH_DEFAULT_WAIT_MS, DaemonPluginSecretStatusRequestSchema, DaemonPluginSecretStatusResponseSchema, DaemonPluginSecretSetRequestSchema, DaemonPluginSecretDeleteRequestSchema, DaemonPluginUiResourceReadRequestSchema, DaemonPluginUiResourceReadResponseSchema, DaemonPluginUiResourceWatchOpenRequestSchema, DaemonPluginUiResourceWatchOpenResponseSchema, DaemonPluginUiResourceWatchNextRequestSchema, DaemonPluginUiResourceWatchNextResponseSchema, DaemonPluginUiResourceWatchCloseRequestSchema, DaemonPluginUiResourceWatchCloseResponseSchema, DaemonPluginStructuredMessageActionExecuteResponseSchema, DaemonPluginActionFormConnectedAccountOptionsResolveRequestSchema, DaemonPluginActionSchemasReadRequestSchema, DaemonPluginActionSchemasReadResponseSchema, DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema, DaemonPluginComposerReferenceSearchRequestSchema, DaemonPluginComposerReferenceSearchResponseSchema, DaemonPluginUiArtifactBytesReadRequestSchema, DaemonPluginUiArtifactBytesReadResponseSchema, PluginUiResourceBindingCapabilityV1Schema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { DaemonPluginStructuredMessageActionExecuteRequestSchema } from '@happier-dev/protocol/plugins/actions/daemonInvocationV1';
import { compilePluginJsonSchema } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { embedProtocolJsonSchema, isValidPluginJsonSchemaValue } from '@happier-dev/protocol/plugins/actions/protocol-composable-schema';
import { resolveDeclaredInputLeaves } from '@happier-dev/protocol/plugins/actions/v2';
import type { DaemonPluginSettingsSnapshot, FeatureDecision, DaemonHostedWebFrameCapabilityV1, DaemonReactNativeHostRuntimeIdentityV1, ActionOperationDeclarationV1, DaemonContributionRegistryProjectionDescribeRequest, DaemonContributionRegistryProjectionDescribeResponse, DaemonPluginUiTargetedContributionsReadRequest, DaemonPluginUiTargetedContributionsReadResponse, PluginSettingFieldV2, DaemonPluginUiArtifactBytesReadResponse, DaemonPluginUiTargetedSurfaceMountV1, DaemonPluginStructuredMessageActionInvocationV1, MessageActionReferenceV1, MessageActionResolutionV1, PluginMachineExecutionOriginV1, PluginProjectionBrandAssetV2, PluginProjectionV2 } from '@happier-dev/protocol';
import { resolvePluginMachineExecutionOrigin } from '@/plugins/runtime/resolvePluginMachineExecutionOrigin';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { readPluginSettingSecretCustody } from '@happier-dev/protocol/plugins/contributions/settings';
import { readPluginActionError } from '@happier-dev/protocol/plugins/actions/invocation';
import { projectStructuredMessageActionFailure } from '@/plugins/runtime/invocation/actions/contributedActionFailure';
import { qualifyPluginContributionReferenceV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import {
    isPluginError,
    PluginError,
    type JsonValue,
} from '@happier-dev/plugin-sdk';
import type { SecretsService } from '@happier-dev/plugin-sdk/secrets';
import type { ScopedSettingsService } from '@happier-dev/plugin-sdk/settings';
import { computePluginUiArtifactSha256DigestV1, isPluginUiHermesBytecodeArtifactV1, verifyPluginUiArtifactFileSetIntegrityV1 } from '@happier-dev/protocol/plugins/ui/artifactIntegrity';
import { PluginUiSurfaceBindingV1Schema, selectPluginUiRendererChainMemberV1 } from '@happier-dev/protocol/plugins/contributions/ui/surfaceRegistry';
import { projectPluginUiTargetedContributionIdentityV1, projectPluginUiTargetedContributionsV1, projectPluginUiTargetedContributionsWireV1 } from '@happier-dev/protocol/plugins/ui/targetedContributions';
import { shareDaemonPluginUiTargetedContributionsReadResponse, type DaemonPluginUiTargetedContributionsSharedReadResponse } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { PluginUiArtifactDigestV1, PluginUiArtifactsManifestEntryV2, PluginUiTargetedContributionsV1 } from '@happier-dev/protocol/plugins/ui';
import { DaemonPluginSettingsWatchRequestSchema, DaemonPluginSettingsWatchResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import type { DaemonPluginSettingsWatchResponse } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { DaemonContributionRegistryProjectionAutomationEligibleEventsV1, DaemonContributionRegistryProjectionDescribeUnchangedResponse } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { buildDeferredDaemonProjectionSections, DAEMON_PROJECTION_SECTION_STALE_CODE,
    type DaemonProjectionSectionSha256 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { DaemonPluginTargetedSourceDeclarationV1 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { DaemonPluginUiResourceDeclarationsByPluginIdV1 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';

import {
    createResolvedContributionRegistry,
    resolveMergedContributionRegistry,
} from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { pluginSourceCustodyEqual } from '@/plugins/runtime/sourceAuthority';
import { executeContributedAction } from '@/plugins/runtime/invocation/actions/executeContributedAction';
import type {
    TargetActionCurrentIntentRequest,
    TargetActionCurrentIntentResult,
} from '@/plugins/runtime/invocation/actionExecutor';
import type {
    AdmittedTargetedContributionSnapshot,
    ResolvedContributionRegistry,
} from '@/plugins/projection/registry/types';
import {
    projectDaemonEmbeddedPluginUiRenderer,
    projectDaemonComposerSurfaceCatalog,
} from '@/plugins/projection/registry/composer';
import {
    adaptTargetActivationFacts,
    CLIENT_READ_INTROSPECTION_FAMILIES,
    mapActivationHostToRegistrationHost,
    type PluginTargetActivationIntrospectionSnapshot,
} from '@/plugins/projection/introspection/targetActivationFacts';
import { mapPluginSourceToDiagnosticSource } from '@/plugins/projection/introspection/source';
import {
    resolvePluginUiProjectionHostRuntime,
} from '@/plugins/projection/registry/ui/hostRuntime';
import {
    pluginUiProjectionFamily,
    projectPluginUiRendererAvailability,
    projectPluginUiRendererRef,
    resolvePluginUiRendererProjectionEntry,
} from '@/plugins/projection/registry/ui/projection';
import {
    findGeneratedHostedWebArtifactEntry,
    collectResolvedGeneratedHostedWebArtifactOwners,
    findGeneratedReactNativeArtifactEntry,
    collectResolvedGeneratedReactNativeArtifactOwners,
    collectResolvedGeneratedReactNativeClientContributionArtifactOwners,
    type ResolvedGeneratedHostedWebArtifactOwner,
    type ResolvedGeneratedReactNativeClientContributionArtifactOwner,
    type ResolvedGeneratedReactNativeArtifactOwner,
} from '@/plugins/projection/registry/ui/generatedUiArtifactOwners';
import { resolveDeclarativeProjectionModels } from '@/plugins/projection/registry/ui/declarativeModels';
import { projectPluginFailureText } from '@/plugins/runtime/lifecycle/utils';
import { logger } from '@/ui/logger';
import { readWebLatencyTracePoint, timeWebLatencyPhase } from '@/daemon/externalActions/webLatencyTrace';
import type {
    ReactNativeHostRuntimeReadinessIdentity,
} from '@/plugins/projection/registry/ui/hostRuntime';
import type { ResolvedExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import type { PluginFinalPolicyCurrentRuntime } from '@/plugins/runtime/policy/facts';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import { resolveContainedPluginResourcePath } from '@/plugins/projection/resources/package/resolve';
import { GENERATED_PLUGIN_UI_ARTIFACTS_ROOT_RELATIVE_PATH } from '@/plugins/install/ui/generatedArtifacts';
import { PluginContextServiceError } from '@/plugins/runtime/context/errors';
import type { DeclaredDaemonPluginSecretAdministrationPort } from '@/plugins/runtime/context/secrets';
import { createPluginInvocationLifetime } from '@/plugins/runtime/invocation/lifetime';
import { projectPluginResourceRequesterContext } from '@/plugins/runtime/invocation/services/resourceRequesterContext';
import { isCustodianMachineAdmission, projectRpcRequesterWorkAttribution } from '@/daemon/lifecycle/requesterWorkAttribution';
import type { RequesterSessionAccountContextCustody } from '@/daemon/sessionEncryption/requesterSessionAccountContextCustody';
import type { RequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { admitMountedSelectedActionInput, deriveMountedPluginInvocationCaller, type MountedAccountPluginExecutionSelectionResolver } from '@/plugins/runtime/invocation/mountedPluginInvocationCaller';
import {
    assertLocalSettingsDeclarationsAccessible,
    flattenLocalSettingsFields,
    admitLocalSettingsDeclarations,
} from '@/plugins/settings/localSettingsContributions';
import { resolveNotificationChannelSettingsContributions } from '@/plugins/settings/notificationChannelSettings';
import { resolveInvocationContributionPolicyFacts } from '@/plugins/runtime/policy/evaluate';
import {
    deriveRegistryConnectedAccountPurposeAuthorizations,
    resolveRegistryConnectedAccountActionFormPurposeAuthorization,
} from '@/daemon/connectedServices/purposeBindings/deriveRegistryConnectedAccountPurposeAuthorizations';
import type {
    DaemonConnectedAccountPurposeBindingRuntime,
} from '@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';
import {
    registerDaemonPluginCollectionCandidatePreparationHandler,
} from './daemonPluginCollectionCandidatePreparation';

export type DaemonContributionRegistryProjectionRegistrationOptions = Readonly<{
    /** Same receiving Machine's synchronous, already-opened metadata fact. */
    readMachineMetadataSnapshot?: (machineId: string) => ReturnType<ApiMachineClient['getMachineMetadataSnapshot']> | undefined;
    /** Same receiving Machine Action resolver used by the native service front door. */
    resolveHostActionExecutor?: Parameters<typeof createDaemonHostResourceRead>[0]['resolveActionExecutor'];
    readHostResourceAccountId?: () => string | null;
    sessionAccountContext?: Readonly<{
        serverId: string;
        withSessionAccountContext: RequesterSessionAccountContextCustody['withSessionAccountContext'];
    }>;
    /** Account caller provenance is read from the captured authenticated Home, never a Machine occurrence. */
    resolveAccountPluginExecutionSelection?: MountedAccountPluginExecutionSelectionResolver;
    /** The connected machine binds approval requests to its current Account custody. */
    requestCurrentIntent?: (request: TargetActionCurrentIntentRequest) => Promise<TargetActionCurrentIntentResult>;
    /** Installed Account custody for Actions entering directly through the Machine RPC. */
    resolveActionAutomationContext?: (context: RpcHandlerContext) => Promise<Pick<ActionExecutorContext,
        'actionAutomationPort' | 'serverId' | 'serverIdentityId' | 'externalActionTarget'> | undefined>;
    resolveCaptureRegistry?: () => MachineLiveStreamCaptureRegistry | null;
    resolveRegistry?: () => Promise<ResolvedContributionRegistry>;
    resolveRuntimeRegistry?: () => Promise<ResolvedExecutablePluginRuntimeRegistry>;
    resolveInstalledPackages?: () => Promise<readonly PluginCatalogEntry[]>;
    resolveGeneration?: () => Promise<number>;
    /** Genuine filesystem boundary used by focused Artifact-read race tests. */
    readArtifactFile?: (path: string) => Promise<Uint8Array>;
    resolveHostedWebFeatureDecision?: () => Promise<FeatureDecision> | FeatureDecision;
    resolveReactNativeBundlesFeatureDecision?: () => Promise<FeatureDecision> | FeatureDecision;
    /**
     * The connected machine supplies only its live server/machine identity.
     * This handler combines it with the materialization ID captured by the
     * same registry lease; it never infers either fact from a path or catalog.
     */
    resolvePluginProjectionExecutionOriginContext?: () => Promise<Readonly<{
        serverIdentityId: string;
        machineId: string;
    }> | null> | Readonly<{
        serverIdentityId: string;
        machineId: string;
    }> | null;
    /**
     * Machine-owned resolver for the opaque whole-message reference. The
     * handler receives no content reader and cannot create a second Message
     * authority; unavailable/currentness outcomes fail closed before dispatch.
     */
    resolveMessageActionReference?: (params: Readonly<{
        reference: MessageActionReferenceV1;
        signal?: AbortSignal;
        /** Set when the message's Session runs for another person: it opens as them. */
        requester?: Pick<RequesterSessionRuntimeContext['bootstrap'], 'credentials' | 'serverHttpBaseUrl'>;
    }>) => Promise<MessageActionResolutionV1>;
    // G-RC4: the SAME async server-features provider shape as the inventory/quotas/browser gates.
    // Threaded so the four plugin-UI-tier fallback decisions resolve against the live server
    // snapshot — a server that disables `plugins`/`plugins.ui` cascades the tiers OFF in the
    // projection (master §3.5 "server disables X → daemon refuses").
    resolveServerFeaturesSnapshot?: () => Promise<CliServerFeaturesSnapshot | undefined> | CliServerFeaturesSnapshot | undefined;
    processEnv?: NodeJS.ProcessEnv;
    reactNativeHostRuntime?: ReactNativeHostRuntimeReadinessIdentity;
    observePluginExecution?: HostActionOperationRuntime['observePluginExecution'];
    createFileDownloadPublisher?: (context: RpcHandlerContext) => NonNullable<ActionExecutorContext['prepareFileDownload']>;
    createFileUploadReceiver?: (context: RpcHandlerContext, sourceId: string) => NonNullable<ActionExecutorContext['receiveFileUpload']>;
    /** Current daemon-owned Connected Account purpose runtime for form choices. */
    resolveConnectedAccountPurposeBindingRuntime?: () => Pick<
        DaemonConnectedAccountPurposeBindingRuntime,
        'listActionFormConnectedAccountOptions'
    > | null;
}>;

/**
 * One built describe response, keyed by everything the build reads:
 * the registry generation, the client context (locale, host runtime and
 * feature decisions), brand assets, execution origins and applied policy.
 */
type ProjectionBuild = Readonly<{
    inputKey: string;
    response: DaemonContributionRegistryProjectionDescribeResponse;
    readDeferredSections?: (bindingOverlay: boolean) => ReturnType<typeof buildDeferredDaemonProjectionSections>;
}>;

/**
 * One complete build per handler/output context and selection. Manifest reads
 * replace changed inputs; section pages finish the last advertised build.
 */
/** Section content addresses hash on Node's native SHA-256; protocol owns the encoding. */
const nodeSha256: DaemonProjectionSectionSha256 = bytes => createHash('sha256').update(bytes).digest();
const defaultProjectionBuildScope = {};
const projectionBuildsByScope = new WeakMap<object, Readonly<{
    complete: Map<string, ProjectionBuild>;
    /** Share exact-input preparation only until it settles; failures are not latched. */
    pending: Map<string, Promise<ProjectionBuild>>;
}>>();
let projectionBuildCacheRevision = 0;
/**
 * The installed-package catalog, derived once per runtime registry rather than
 * re-read from disk per request. A registry is immutable; a plugin change
 * publishes a new one.
 */
const installedPackagesByRuntimeRegistry = new WeakMap<
    ResolvedExecutablePluginRuntimeRegistry,
    Promise<readonly PluginCatalogEntry[]>
>();
/**
 * Brand assets are immutable for a given runtime registry; derive and serialize
 * them once per registry instead of re-sorting all targets and re-stringifying
 * on every describe RPC.
 */
const brandAssetsByRuntimeRegistry = new WeakMap<
    ResolvedExecutablePluginRuntimeRegistry,
    Readonly<{
        assets: Readonly<Record<string, PluginProjectionBrandAssetV2>>;
        serialized: string;
    }>
>();
/**
 * Declarative projection models depend only on the immutable registry, its
 * occurrence ids, and the evaluated catalog policy — reuse them across locales,
 * client host runtimes, and execution-origin updates for the same registry.
 */
const declarativeModelsByRuntimeRegistry = new WeakMap<
    ResolvedExecutablePluginRuntimeRegistry,
    Map<string, Readonly<Record<string, import('@/plugins/runtime/invocation/services/declarativeModel').StablePluginDeclarativeModel>>>
>();

export function invalidateDaemonContributionRegistryProjectionCache(): void {
    // Invalidate future manifests without discarding pages already advertised.
    projectionBuildCacheRevision += 1;
}

/**
 * Automated origins ask through the approval owner. Native hosts carry their
 * confirmation and use the same owner for the Action's automatic continuation.
 */
function createPresentUserCurrentIntent(
    requestCurrentIntent: DaemonContributionRegistryProjectionRegistrationOptions['requestCurrentIntent'],
): (request: TargetActionCurrentIntentRequest) => Promise<TargetActionCurrentIntentResult> {
    return async request => {
        const surface = request.invocationSurface ?? request.surface;
        const automaticPresentInvocation = (surface === 'ui' || surface === 'voice')
            && request.automaticChecks?.humanApprovalRequired === false;
        if (surface === 'cli' || surface === 'agent' || surface === 'mcp' || automaticPresentInvocation) {
            request.signal?.throwIfAborted();
            if (!requestCurrentIntent) {
                return { status: 'unavailable', code: 'plugin_action_current_intent_unavailable' };
            }
            return await requestCurrentIntent(request);
        }
        return { status: 'unavailable', code: 'plugin_action_current_intent_unavailable' };
    };
}

async function defaultResolveRegistry(): Promise<ResolvedContributionRegistry> {
    return await resolveMergedContributionRegistry({ happyHomeDir: configuration.happyHomeDir });
}

async function defaultResolveInstalledPackages(): Promise<readonly PluginCatalogEntry[]> {
    const { pluginReloadController } = await import('@/plugins/runtime/reload/singleton');
    return await readCurrentDaemonPluginCatalog({
        happyHomeDir: configuration.happyHomeDir,
        reloadController: pluginReloadController,
    });
}

async function defaultResolveGeneration(): Promise<number> {
    const { pluginReloadController } = await import('@/plugins/runtime/reload/singleton');
    return pluginReloadController.getState().generation;
}

function isExpectedPluginOccurrenceCurrent(
    registry: ResolvedExecutablePluginRuntimeRegistry,
    pluginId: string | undefined,
    expectedOccurrenceId: string | undefined,
): boolean {
    try {
        if (pluginId === undefined) return false;
        const currentOccurrenceId = registry.readPluginOccurrenceId?.(pluginId)
            ?? registry.contributes.occurrenceIdsByPluginId?.[pluginId]
            ?? null;
        return currentOccurrenceId === expectedOccurrenceId;
    } catch {
        return false;
    }
}

/** Project the signed Environment describe onto the daemon-owned connection demand. */
function bindDatabaseConnectionResource(
    registry: ResolvedExecutablePluginRuntimeRegistry,
    reference: PluginUiDatabaseConnectionReadReferenceV1,
    accountId: string | undefined,
    context?: RpcHandlerContext,
): PluginUiDatabaseConnectionReadReferenceV1['binding'] {
    const authorization = context?.callerInputAuthorization?.binding;
    const admission = authorization?.deploymentReadAdmission;
    if (!isSelectedDeploymentDatabaseReadV1(admission)) return reference.binding;
    if (!accountId) throw new PluginError({ code: 'requester_credentials_unavailable' });
    const { callerPluginId, resource, context: surface } = reference.binding;
    const describe = DatabaseDescribeInputV1Schema.safeParse(surface?.kind === 'surface' ? surface.launchInput : undefined);
    if (!describe.success) throw new PluginError({ code: 'plugin_resource_request_invalid' });
    const occurrence = registry.readPluginOccurrenceId?.(callerPluginId)
        ?? registry.contributes.occurrenceIdsByPluginId?.[callerPluginId];
    if (!occurrence) throw new PluginError({ code: 'plugin_resource_not_found' });
    const demandKey = createHash('sha256').update(createCanonicalJsonSigningInput([
        accountId, admission.databaseTarget, authorization?.deploymentDatabaseAccess ?? null,
    ])).digest('hex');
    return { callerPluginId, expectedCallerOccurrenceId: occurrence, resource,
        context: { kind: 'surface', mountInstanceKey: `database-connection:${demandKey}`,
            launchInput: { operation: 'describe', target: admission.databaseTarget } } };
}

function bindNativeCaptureResource(registry: ResolvedExecutablePluginRuntimeRegistry,
    reference: PluginUiTelemetryCaptureReadReferenceV1, accountId: string | undefined) {
    if (!accountId) throw new PluginError({ code: 'requester_credentials_unavailable' });
    const callerPluginId = DATABASE_CAPTURE_RESOURCE_REF_V1.pluginId;
    const occurrence = registry.readPluginOccurrenceId?.(callerPluginId)
        ?? registry.contributes.occurrenceIdsByPluginId?.[callerPluginId];
    const bound = bindTelemetryCaptureResourceV1(reference);
    if (!bound || !occurrence) throw new PluginError({ code: 'plugin_resource_not_found' });
    const { launchInput, resource } = bound;
    return { callerPluginId, expectedCallerOccurrenceId: occurrence,
        resource,
        context: { kind: 'surface' as const, launchInput,
            // The exact Account, operands and window share one producer between watch and read.
            mountInstanceKey: `telemetry-capture:${createHash('sha256').update(createCanonicalJsonSigningInput([accountId, launchInput])).digest('hex')}` },
    };
}

/**
 * The daemon names the plugin behind a host Resource itself, so its viewer cannot hold a stale
 * occurrence: a producer replaced mid-request is an interrupted transport the viewer may repeat.
 */
function projectHostResourceRefusal<Failure extends Readonly<{ code: string; reason: string }>>(failure: Failure) {
    return failure.reason === 'stale_occurrence'
        ? { ...failure, code: 'service_transport_unavailable', reason: 'unavailable' as const } : failure;
}

/** Resolve the descriptor Resource from the same admitted selection as its finite read. */
async function bindSelectedInsightSourceResource(registry: ResolvedExecutablePluginRuntimeRegistry,
    reference: Extract<PluginUiHostReadReferenceV1, { hostRead: 'database.insightSource' }>,
    accountId: string | undefined, context: RpcHandlerContext | undefined) {
    const mounted = context?.localActionContext?.mountedSelectedActionInput;
    const signal = context?.signal;
    if (!accountId || !mounted || !signal) throw new PluginError({ code: 'plugin_selected_action_input_unavailable' });
    const { carrier } = mounted;
    const point = { targetPluginId: DATABASE_INSIGHT_SOURCES_POINT_REF_V1.pluginId,
        id: DATABASE_INSIGHT_SOURCES_POINT_REF_V1.pointId, protocol: DATABASE_INSIGHT_SOURCES_POINT_REF_V1.protocol };
    const source = createTargetedContributionsService({
        subscribeToCatalogChanges: () => () => {},
        async readAdmittedSnapshot() {
            const snapshot = registry.readAdmittedTargetedContributions?.({ targetPluginId: point.targetPluginId,
                pointId: point.id, protocol: point.protocol });
            if (!snapshot) throw new PluginError({ code: 'plugin_targeted_contributions_unavailable' });
            return projectAdmittedTargetedContributionSnapshot(point, snapshot,
                pluginId => registry.readPluginSourceCustody?.(pluginId) ?? null);
        },
    }).bind({ pluginId: point.targetPluginId, signal, isCurrent: () => !signal.aborted });
    const selected = await selectCurrentTargetedContribution<TargetedContributionAdmittedEntry & { descriptor?: JsonValue }>({
        service: source, point, selection: carrier.result.selection, operationRole: carrier.operation.role, signal });
    if (selected.kind !== 'selected') throw new PluginError({ code: 'plugin_selected_action_input_unavailable' });
    const descriptor = DatabaseInsightSourceDescriptorV1ProtocolSchema.safeParse(selected.contribution.descriptor);
    if (!descriptor.success || !sameStrictJsonValue(descriptor.data.changeResourceRef, reference.resource))
        throw new PluginError({ code: 'plugin_resource_not_found' });
    const handle = selected.contribution.operations?.[carrier.operation.role];
    if (!handle) throw new PluginError({ code: 'plugin_selected_action_input_unavailable' });
    const seed = { plugin: { id: point.targetPluginId }, occurrenceId: selected.targetOccurrenceId,
        sourceCustody: carrier.result.selection.target.sourceCustody, selectedActionInputCarrier: carrier,
        isMountedCallerCurrent: mounted.isMountedCallerCurrent };
    const operands = await resolveAdmittedTargetedOperationInput({ seed, assertCurrent: () => signal.throwIfAborted(),
        input: carrier.result.input, binding: requireAdmittedTargetedOperationExecutionBinding(handle, seed),
        expectedSelectedConnectedAccountRef: carrier.result.connectedAccount.kind === 'selected' ? carrier.result.connectedAccount.ref : null,
        selectedActionInputClaimed: { current: false }, signal });
    const callerPluginId = reference.resource.pluginId;
    const occurrence = registry.readPluginOccurrenceId?.(callerPluginId);
    if (!occurrence) throw new PluginError({ code: 'plugin_resource_not_found' });
    return { callerPluginId, expectedCallerOccurrenceId: occurrence, resource: reference.resource,
        context: { kind: 'surface' as const, launchInput: operands,
            mountInstanceKey: `selected-insight:${createHash('sha256').update(createCanonicalJsonSigningInput([accountId, carrier.operation, operands])).digest('hex')}` } };
}

async function resolveProjectionServerFeaturesSnapshot(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
): Promise<CliServerFeaturesSnapshot | undefined> {
    if (!opts?.resolveServerFeaturesSnapshot) return undefined;
    try {
        return await opts.resolveServerFeaturesSnapshot();
    } catch {
        // Best-effort: a failed provider leaves the tiers fail-closed (snapshot-less decision).
        return undefined;
    }
}

async function resolveReactNativeBundlesFeatureDecision(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    serverSnapshot: CliServerFeaturesSnapshot | undefined,
): Promise<FeatureDecision> {
    return await (opts?.resolveReactNativeBundlesFeatureDecision?.()
        ?? resolveCliFeatureDecision({
            featureId: 'plugins.ui.reactNativeBundles',
            env: opts?.processEnv ?? process.env,
            ...(serverSnapshot ? { serverSnapshot } : {}),
        }));
}

async function resolveHostedWebFeatureDecision(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    serverSnapshot: CliServerFeaturesSnapshot | undefined,
): Promise<FeatureDecision> {
    return await (opts?.resolveHostedWebFeatureDecision?.()
        ?? resolveCliFeatureDecision({
            featureId: 'plugins.ui.hostedWeb',
            env: opts?.processEnv ?? process.env,
            ...(serverSnapshot ? { serverSnapshot } : {}),
        }));
}

function normalizeActionPluginIds(pluginIds?: readonly string[]): readonly string[] | undefined {
    if (!pluginIds) return undefined;
    return Object.freeze([...new Set(pluginIds)].sort((left, right) => left.localeCompare(right)));
}

type ProjectionOutputContext = Readonly<{
    eventObservationBindings?: boolean;
    externalSessionNativeImport?: boolean;
    actionSecretInputPaths?: boolean;
    selection?: ProjectionClientContext['selection'];
    actionPluginIds?: readonly string[];
    pluginUiHostRuntime?: ReturnType<typeof resolvePluginUiProjectionHostRuntime>;
    requestedLocale?: string;
}>;

function createProjectionOutputContext(input: ProjectionOutputContext) {
    const full = input.selection === undefined;
    const hostedWeb = input.pluginUiHostRuntime?.hostedWeb;
    const reactNative = input.pluginUiHostRuntime?.reactNativeBundles;
    return {
        selection: input.selection ?? 'full',
        actionPluginIds: input.selection === 'workflowMaterialization' && input.actionPluginIds
            ? normalizeActionPluginIds(input.actionPluginIds) : null,
        eventObservationBindings: full && input.eventObservationBindings === true,
        externalSessionNativeImport: input.externalSessionNativeImport === true,
        actionSecretInputPaths: full && input.actionSecretInputPaths === true,
        // Artifact admission consumes physical-frame availability and the Host
        // UI API, rather than the app release/channel or adapter's name.
        pluginUiHostRuntime: full ? {
            hostedWebEnabled: hostedWeb?.featureEnabled === true,
            hostedWebFrameAvailable: hostedWeb?.featureEnabled === true && hostedWeb.frameCapability !== undefined,
            reactNativeBundlesEnabled: reactNative?.featureEnabled === true,
            hostUiApiVersion: reactNative?.hostRuntime?.hostUiApiVersion ?? null,
        } : null,
        requestedLocale: full ? input.requestedLocale ?? null : null,
    };
}

export async function projectResourceRequesterContext(
    context?: RpcHandlerContext,
    mountedSurface = false,
    resolveExecutionOrigin?: DaemonContributionRegistryProjectionRegistrationOptions['resolvePluginProjectionExecutionOriginContext'],
) {
    if (!context) return undefined;
    const executorContext = buildActionExecutorContextForRpc({ ...context, actionId: 'action.invoke' });
    if (context.originalActionEnvelope && context.callerInputAuthorization) {
        return projectPluginResourceRequesterContext(executorContext, context.localActionContext);
    }
    const admission = mountedSurface ? executorContext.machineAdmission : undefined;
    if (!admission) return projectPluginResourceRequesterContext(executorContext);

    // Mounted reads carry the receiving Machine's authenticated Home to nested Actions.
    const serverId = executorContext.serverId ?? context.localActionContext?.serverId;
    const serverIdentityId = executorContext.serverIdentityId
        ?? (executorContext.callerInputAuthorization || serverId ? undefined
            : readMachineHomeId(await resolveExecutionOrigin?.(), admission.machineId));
    return projectPluginResourceRequesterContext(executorContext, {
        ...executorContext,
        ...(serverId ? { serverId } : {}),
        ...(serverIdentityId ? { serverIdentityId } : {}),
    });
}

function projectTargetActivationFactsForCacheKey(params: Readonly<{
    facts: ProjectionLease['targetActivationFacts'];
    registry: ResolvedContributionRegistry;
    selection: ProjectionClientContext['selection'];
}>): unknown {
    const { facts, registry, selection } = params;
    if (!facts) return null;
    // Only activation facts that can affect this projection selection belong in
    // the cache key: unavailable targets, diagnostics, or stale catalog metadata
    // affect Action availability and diagnostics across execution selections,
    // whereas clean healthy activations only affect contributionIntrospection on
    // the full projection when the plugin declares a required client-read
    // candidate (CLIENT_READ_INTROSPECTION_FAMILIES). Omitting no-op healthy
    // activations prevents lazy plugin starts from triggering full rebuilds.
    const targetsByPluginId = new Map(registry.activationTargets.map((target) => [target.pluginId, target]));
    let clientReadCandidateHostsByPluginId: Map<string, Set<'account' | 'daemon' | 'client'>> | undefined;
    if (selection === undefined) {
        clientReadCandidateHostsByPluginId = new Map();
        for (const candidate of registry.introspectionContributions ?? []) {
            if (candidate.registration !== 'required') continue;
            if (!CLIENT_READ_INTROSPECTION_FAMILIES.has(candidate.family)) continue;
            const hosts = clientReadCandidateHostsByPluginId.get(candidate.pluginId) ?? new Set();
            hosts.add(candidate.runtimeRegistrationHost ?? 'daemon');
            clientReadCandidateHostsByPluginId.set(candidate.pluginId, hosts);
        }
    }
    const relevant: Array<Record<string, unknown>> = [];
    for (const fact of facts) {
        const currentTarget = targetsByPluginId.get(fact.pluginId);
        if (!currentTarget) continue;
        const currentMetadata = (
            fact.pluginVersion === currentTarget.manifest.version
            && fact.source === mapPluginSourceToDiagnosticSource(currentTarget.sourceSpec)
        );
        const hasFailureOrDiagnostic = (
            !currentMetadata
            || fact.status === 'unavailable'
            || fact.diagnostics.length > 0
        );
        const affectsClientIntrospection = (
            selection === undefined
            && clientReadCandidateHostsByPluginId?.get(fact.pluginId)?.has(
                mapActivationHostToRegistrationHost(fact.host),
            ) === true
        );
        if (!hasFailureOrDiagnostic && !affectsClientIntrospection) continue;
        relevant.push({
            pluginId: fact.pluginId,
            pluginVersion: fact.pluginVersion,
            source: fact.source,
            occurrenceId: fact.occurrenceId,
            host: fact.host,
            platform: fact.platform,
            status: fact.status,
            diagnostics: fact.diagnostics,
            ...(hasFailureOrDiagnostic ? { occurredAtMs: fact.occurredAtMs } : {}),
        });
    }
    return relevant;
}

function createProjectionCacheKeyParts(input: ProjectionOutputContext & Readonly<{
    generation: number;
    registryCacheToken: string;
    brandAssetsByPluginId: Readonly<Record<string, PluginProjectionBrandAssetV2>>;
    brandAssetsSerialized?: string;
    pluginExecutionOriginsByPluginId: Readonly<Record<string, PluginMachineExecutionOriginV1>>;
    registry: ResolvedContributionRegistry;
    pluginFinalPolicyCurrentRuntimesById?: ReadonlyMap<string, PluginFinalPolicyCurrentRuntime>;
    targetActivationFacts?: ProjectionLease['targetActivationFacts'];
    pluginDiagnosticsByPluginId?: ProjectionLease['pluginDiagnosticsByPluginId'];
}>): Readonly<Record<string, string>> {
    const full = input.selection === undefined;
    const admission = input.selection === 'connectedAccountAdmission';
    const execution = full || admission || input.selection === 'workflowMaterialization';
    const parts = {
        generation: input.generation,
        registryCacheToken: input.registryCacheToken,
        ...createProjectionOutputContext(input),
        brandAssetsByPluginId: full || admission ? input.brandAssetsByPluginId : null,
        pluginExecutionOriginsByPluginId: execution ? input.pluginExecutionOriginsByPluginId : null,
        pluginFinalPolicyCurrentRuntimes: execution && input.pluginFinalPolicyCurrentRuntimesById
            ? [...input.pluginFinalPolicyCurrentRuntimesById.entries()].sort(([left], [right]) => left.localeCompare(right))
            : [],
        targetActivationFacts: execution ? projectTargetActivationFactsForCacheKey({
            facts: input.targetActivationFacts ?? null,
            registry: input.registry,
            selection: input.selection,
        }) : null,
        pluginDiagnosticsByPluginId: execution ? input.pluginDiagnosticsByPluginId ?? null : null,
    };
    return Object.fromEntries(Object.entries(parts).map(([name, value]) => [
        name,
        name === 'brandAssetsByPluginId' && (full || admission) && input.brandAssetsSerialized !== undefined
            ? input.brandAssetsSerialized
            : JSON.stringify(value),
    ]));
}

/**
 * The key parts of the most recent build, kept only so a build miss can log
 * which part of the key differs from it (diagnostics; never a cache input).
 */
let previousProjectionBuildKeyParts: Readonly<Record<string, string>> | null = null;

function changedProjectionBuildKeyParts(parts: Readonly<Record<string, string>>): readonly string[] {
    const previous = previousProjectionBuildKeyParts;
    previousProjectionBuildKeyParts = parts;
    if (!previous) return ['none-before'];
    return Object.keys(parts).filter((name) => previous[name] !== parts[name]);
}

/** Which kind of client a projection is built for, for the daemon log. */
function projectionClientKind(context: ProjectionClientContext): string {
    if (context.reactNativeHostRuntimeIdentity) {
        return `react-native:${context.reactNativeHostRuntimeIdentity.platform}`;
    }
    if (context.hostedWebFrameCapability) {
        return `${context.hostedWebFrameCapability.platform}:${context.hostedWebFrameCapability.adapter}`;
    }
    return 'unreported';
}

type MountedTargetedContributionSnapshot = Readonly<{
    point: Readonly<{
        pointId: string;
        protocol: Readonly<{ id: string; version: number }>;
    }>;
    snapshot: AdmittedTargetedContributionSnapshot;
}>;

/**
 * The one cold-admission read for a mounted target at its current occurrence.
 * Its callers project public handles and private mounts from these same
 * immutable snapshot objects; this is deliberately not another manifest scan,
 * registry, or activation path. A snapshot that disagrees with the occurrence
 * it was read for is an internal inconsistency, not a caller-visible fence.
 */
function readMountedTargetedContributionSnapshots(input: Readonly<{
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry;
    mountedTarget: Readonly<{ pluginId: string; occurrenceId: string }>;
}>): readonly MountedTargetedContributionSnapshot[] {
    const currentOccurrenceId = input.runtimeRegistry
        .contributes.occurrenceIdsByPluginId?.[input.mountedTarget.pluginId];
    if (currentOccurrenceId !== input.mountedTarget.occurrenceId) {
        throw new PluginError({
            code: 'plugin_targeted_contributions_target_stale',
            message: 'Mounted target immutable generation is no longer current',
        });
    }
    const points = [...(input.runtimeRegistry.contributes.pluginContributionPoints ?? [])]
        .filter((candidate) => candidate.pluginId === input.mountedTarget.pluginId)
        .sort((left, right) => left.definition.id.localeCompare(right.definition.id));
    // A current contributor with no declared target points has one truthful,
    // empty target snapshot. It needs no runtime reader and must not be treated
    // as unavailable merely because there is nothing to admit.
    if (points.length === 0) return Object.freeze([]);
    const readAdmitted = input.runtimeRegistry.readAdmittedTargetedContributions;
    if (!readAdmitted) {
        throw new PluginError({
            code: 'plugin_targeted_contributions_unavailable',
            message: 'Targeted contribution admission is unavailable in the current runtime registry',
        });
    }
    const snapshots: MountedTargetedContributionSnapshot[] = [];
    for (const point of points) {
        for (const protocol of [...point.definition.protocols]
            .sort((left, right) => left.id.localeCompare(right.id) || left.version - right.version)) {
            const snapshot = readAdmitted({
                targetPluginId: input.mountedTarget.pluginId,
                pointId: point.definition.id,
                protocol: { id: protocol.id, version: protocol.version },
            });
            if (!snapshot) {
                throw new PluginError({
                    code: 'plugin_targeted_contributions_unavailable',
                    message: 'Targeted contribution point is not admitted in the current runtime registry',
                });
            }
            if (
                snapshot.target.pluginId !== input.mountedTarget.pluginId
                || snapshot.target.pointId !== point.definition.id
                || snapshot.target.occurrenceId !== input.mountedTarget.occurrenceId
            ) {
                throw new PluginError({
                    code: 'plugin_targeted_contributions_target_stale',
                    message: 'Targeted contribution snapshot does not match the mounted target',
                });
            }
            snapshots.push(Object.freeze({
                point: Object.freeze({
                    pointId: point.definition.id,
                    protocol: Object.freeze({ id: protocol.id, version: protocol.version }),
                }),
                snapshot,
            }));
        }
    }
    return Object.freeze(snapshots);
}

function projectMountedTargetedContributionSnapshots(input: Readonly<{
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry;
    mountedTarget: Readonly<{ pluginId: string; occurrenceId: string }>;
    snapshots: readonly MountedTargetedContributionSnapshot[];
}>): PluginUiTargetedContributionsV1 {
    return projectPluginUiTargetedContributionsV1({
        target: input.mountedTarget,
        snapshots: input.snapshots,
        readSourceCustody: (pluginId) => readTargetedContributionSourceCustody(input.runtimeRegistry, pluginId),
    });
}

function projectTargetedContributionIdentity<
    TIdentity extends Readonly<{ pluginId: string; occurrenceId: string }>,
>(
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry,
    identity: TIdentity,
): TIdentity & Readonly<{
    sourceCustody: NonNullable<ReturnType<
        NonNullable<ResolvedExecutablePluginRuntimeRegistry['readPluginSourceCustody']>
    >>;
}> {
    return projectPluginUiTargetedContributionIdentityV1({
        identity,
        readSourceCustody: (pluginId) => readTargetedContributionSourceCustody(runtimeRegistry, pluginId),
    });
}

function readTargetedContributionSourceCustody(
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry,
    pluginId: string,
) {
    const sourceCustody = runtimeRegistry.readPluginSourceCustody?.(pluginId);
    if (!sourceCustody) {
        throw new PluginError({
            code: 'plugin_targeted_contributions_unavailable',
            message: `Targeted contribution source custody is unavailable for '${pluginId}'`,
        });
    }
    return sourceCustody;
}

/**
 * Projects only the runtime registry's already-admitted target snapshots for
 * one exact occurrence; declarations supply the bounded point/protocol
 * inventory, while the canonical reader supplies every contribution and never
 * activates a plugin.
 */
function readMountedTargetedContributionsProjection(input: Readonly<{
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry;
    mountedTarget: Readonly<{ pluginId: string; occurrenceId: string }>;
    snapshots?: readonly MountedTargetedContributionSnapshot[];
}>): PluginUiTargetedContributionsV1 {
    return projectMountedTargetedContributionSnapshots({
        runtimeRegistry: input.runtimeRegistry,
        mountedTarget: input.mountedTarget,
        snapshots: input.snapshots ?? readMountedTargetedContributionSnapshots(input),
    });
}

function readTargetedSurfaceResourceCapability(
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry,
    pluginId: string,
) {
    try {
        const parsed = PluginUiResourceBindingCapabilityV1Schema.safeParse(
            runtimeRegistry.getPluginUiResourceCapability?.(pluginId),
        );
        return parsed.success
            ? Object.freeze({ ...parsed.data })
            : Object.freeze({ readable: false, dynamic: false });
    } catch {
        return Object.freeze({ readable: false, dynamic: false });
    }
}

/**
 * Projects only selected private mount facts from the already-admitted target
 * snapshots and the same client's renderer projection. The consumer
 * receives the producer-selected renderer, never a second renderer lookup or
 * fallback decision path.
 */
function readMountedTargetedSurfaceMountsProjection(input: Readonly<{
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry;
    mountedTarget: Readonly<{ pluginId: string; occurrenceId: string }>;
    snapshots: readonly MountedTargetedContributionSnapshot[];
    entriesById: Parameters<typeof resolvePluginUiRendererProjectionEntry>[0]['entriesById'];
    pluginUiHostRuntime: ReturnType<typeof resolvePluginUiProjectionHostRuntime>;
    modelsByRendererKey: Readonly<Record<string, import('@/plugins/runtime/invocation/services/declarativeModel').StablePluginDeclarativeModel | undefined>>;
    pluginExecutionOriginsByPluginId: Readonly<Record<string, PluginMachineExecutionOriginV1>>;
}>): readonly DaemonPluginUiTargetedSurfaceMountV1[] {
    const entriesById = input.entriesById;
    const mounts: DaemonPluginUiTargetedSurfaceMountV1[] = [];
    for (const { point, snapshot } of input.snapshots) {
        for (const contribution of snapshot.contributions) {
            if (contribution.surfaces.length === 0) continue;
            const executionOrigin = input.pluginExecutionOriginsByPluginId[contribution.contributor.pluginId];
            if (!executionOrigin) {
                throw new PluginError({
                    code: 'plugin_targeted_surface_mount_unavailable',
                    message: `Targeted Surface execution origin is unavailable for '${contribution.contributor.pluginId}'`,
                });
            }
            const contributorTargetedContributions = readMountedTargetedContributionsProjection({
                runtimeRegistry: input.runtimeRegistry,
                mountedTarget: {
                    pluginId: contribution.contributor.pluginId,
                    occurrenceId: contribution.contributor.occurrenceId,
                },
            });
            for (const surface of contribution.surfaces) {
                const mount = Object.freeze({
                    kind: 'targetedSurface' as const,
                    target: projectTargetedContributionIdentity(
                        input.runtimeRegistry,
                        input.mountedTarget,
                    ),
                    point: Object.freeze({
                        pointId: point.pointId,
                        protocol: Object.freeze({ ...point.protocol }),
                    }),
                    contributor: projectTargetedContributionIdentity(
                        input.runtimeRegistry,
                        surface.contributor,
                    ),
                    role: surface.role,
                    presentation: surface.presentation,
                });
                const candidates = surface.rendererChain.map((renderer) => {
                    const declarativeModel = renderer.definition.kind === 'declarative'
                        ? input.modelsByRendererKey[`${renderer.pluginId}\0${renderer.definition.id}`]
                        : undefined;
                    const rendererProjection = projectPluginUiRendererRef(renderer, declarativeModel);
                    const availability = projectPluginUiRendererAvailability({
                        pluginId: contribution.contributor.pluginId,
                        renderer,
                        declarativeModel,
                        registryRendererRef: rendererProjection.registryRendererRef,
                        entriesById,
                    });
                    const artifactProjection = resolvePluginUiRendererProjectionEntry({
                        pluginId: contribution.contributor.pluginId,
                        renderer: rendererProjection.registryRendererRef,
                        entriesById,
                    });
                    return Object.freeze({
                        renderer,
                        rendererRef: rendererProjection.rendererRef,
                        availability,
                        ...(artifactProjection ? { artifactProjection } : {}),
                    });
                });
                const selectedIdentity = selectPluginUiRendererChainMemberV1(
                    surface.rendererChain.map((renderer) => renderer.identity),
                    candidates
                        .filter((candidate) => candidate.availability.state === 'available')
                        .map((candidate) => candidate.renderer.definition.id),
                ) ?? surface.rendererChain[0]?.identity;
                const selectedCandidate = selectedIdentity
                    ? candidates.find((candidate) => (
                        candidate.renderer.identity.pluginId === selectedIdentity.pluginId
                        && candidate.renderer.identity.localId === selectedIdentity.localId
                    ))
                    : undefined;
                if (!selectedCandidate) {
                    throw new PluginError({
                        code: 'plugin_targeted_surface_mount_unavailable',
                        message: 'Targeted Surface renderer selection is unavailable',
                    });
                }
                const parsed = DaemonPluginUiTargetedSurfaceMountV1Schema.safeParse({
                    ...mount,
                    inputSchema: surface.inputSchema,
                    rendererChain: surface.rendererChain.map((renderer) => renderer.identity),
                    selectedRenderer: {
                        identity: selectedCandidate.renderer.identity,
                        renderer: selectedCandidate.rendererRef,
                        availability: selectedCandidate.availability,
                        ...(selectedCandidate.artifactProjection
                            ? { artifactProjection: selectedCandidate.artifactProjection }
                            : {}),
                    },
                    executionOrigin,
                    resourceCapability: readTargetedSurfaceResourceCapability(
                        input.runtimeRegistry,
                        contribution.contributor.pluginId,
                    ),
                    contributorTargetedContributions,
                });
                if (!parsed.success) {
                    throw new PluginError({
                        code: 'plugin_targeted_surface_mount_unavailable',
                        message: 'Targeted Surface mount facts are unavailable',
                    });
                }
                mounts.push(parsed.data);
            }
        }
    }
    return Object.freeze(mounts);
}

async function resolvePluginExecutionOriginsForProjection(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    registry: ResolvedContributionRegistry,
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry | null,
    selectedPluginIds?: ReadonlySet<string>,
): Promise<Readonly<Record<string, PluginMachineExecutionOriginV1>>> {
    let context: Readonly<{ serverIdentityId: string; machineId: string }> | null = null;
    try {
        context = await opts?.resolvePluginProjectionExecutionOriginContext?.() ?? null;
    } catch {
        // The context is external/currentness data. A failure must remove the
        // stamp, not manufacture a local or coarse-machine substitute.
        return Object.freeze({});
    }
    if (!context) return Object.freeze({});

    // Availability qualifies source eligibility; the admitted runtime custody
    // supplies source identity. Actual install-registry ids retain precedence.
    const materializationIdsByPluginId = selectedPluginIds ? {} : {
        ...Object.fromEntries((runtimeRegistry?.readReleaseLessMaterializations?.() ?? [])
            .filter((materialization) => materialization.enabled
                && materialization.trustState === 'trusted'
                && runtimeRegistry?.readPluginOccurrenceId?.(materialization.pluginId))
            .map(({ pluginId, materializationId }) => [pluginId, materializationId] as const)),
        ...(registry.materializationIdsByPluginId ?? {}),
    };
    const originsByPluginId: Record<string, PluginMachineExecutionOriginV1> = {};
    for (const pluginId of selectedPluginIds ?? Object.keys(materializationIdsByPluginId)) {
        const origin = resolvePluginMachineExecutionOrigin({
            pluginId,
            context,
            materializationId: registry.materializationIdsByPluginId?.[pluginId],
            sourceCustody: runtimeRegistry?.readPluginSourceCustody?.(pluginId),
        });
        if (origin) originsByPluginId[pluginId] = origin;
    }
    return Object.freeze(originsByPluginId);
}

/**
 * A host-presented provenance arm is meaningful only for the Action's
 * declarative semantic placement. Raw Machine Actions use action.invoke.
 */
function isComposerActionPlacement(binding: string): boolean {
    return binding === 'composer.primary'
        || binding === 'composer.more'
        || binding === 'composer.slash';
}

function isHostPresentedActionInvocationAvailable(
    action: Readonly<{
        definition: Readonly<{ placementBindings?: readonly string[] }>;
    }> | undefined,
    invocation: Extract<
        DaemonPluginStructuredMessageActionInvocationV1,
        Readonly<{ kind: 'hostPresentedComposer' | 'hostPresentedMessage' }>
    >,
): boolean {
    const bindings = action?.definition.placementBindings ?? [];
    return invocation.kind === 'hostPresentedComposer'
        ? bindings.some(isComposerActionPlacement)
        : bindings.includes('message.menu');
}

/**
 * Project only immutable, display-safe facts supplied by the current Resource
 * owner. The handler never reopens a package or interprets the manifest brand
 * declaration, so it cannot become a second asset-admission authority.
 */
function readCurrentPluginBrandAssetsForProjection(input: Readonly<{
    registry: ResolvedContributionRegistry;
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry | null;
}>): Readonly<{
    assets: Readonly<Record<string, PluginProjectionBrandAssetV2>>;
    serialized: string;
}> {
    const runtimeRegistry = input.runtimeRegistry;
    const readBrandAsset = runtimeRegistry?.getPluginBrandAsset;
    if (!runtimeRegistry || !readBrandAsset) return Object.freeze({ assets: Object.freeze({}), serialized: '{}' });

    const cached = brandAssetsByRuntimeRegistry.get(runtimeRegistry);
    if (cached) return cached;

    const assetsByPluginId: Record<string, PluginProjectionBrandAssetV2> = {};
    const pluginIds = [...new Set(input.registry.activationTargets.map((target) => target.pluginId))]
        .sort((left, right) => left.localeCompare(right));
    for (const pluginId of pluginIds) {
        const asset = readBrandAsset(pluginId);
        if (asset !== undefined) assetsByPluginId[pluginId] = asset;
    }
    const assets = Object.freeze(assetsByPluginId);
    const entry = Object.freeze({ assets, serialized: JSON.stringify(assets) });
    brandAssetsByRuntimeRegistry.set(runtimeRegistry, entry);
    return entry;
}

async function resolveProjectionHostRuntime(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    params?: Readonly<{
        reactNativeHostRuntimeIdentity?: DaemonReactNativeHostRuntimeIdentityV1;
        hostedWebFrameCapability?: DaemonHostedWebFrameCapabilityV1;
    }>,
): Promise<ReturnType<typeof resolvePluginUiProjectionHostRuntime>> {
    const reactNativeHostRuntime = params?.reactNativeHostRuntimeIdentity
        ? toReactNativeHostRuntimeReadinessIdentity(params.reactNativeHostRuntimeIdentity)
        : opts?.reactNativeHostRuntime;
    // G-RC4: resolve the server-features snapshot once per host-runtime resolve and thread it into
    // every plugin-UI-tier fallback decision so a server that disables `plugins`/`plugins.ui`
    // cascades the tiers OFF in the projection. A missing/failed provider keeps the tiers
    // fail-closed (the decisions still resolve, just snapshot-less ⇒ client-fail-closed default).
    const serverFeaturesSnapshot = await resolveProjectionServerFeaturesSnapshot(opts);
    return resolvePluginUiProjectionHostRuntime({
        hostAppVersion: configuration.currentCliVersion,
        hostedWebFeatureDecision: await resolveHostedWebFeatureDecision(opts, serverFeaturesSnapshot),
        reactNativeBundlesFeatureDecision: await resolveReactNativeBundlesFeatureDecision(opts, serverFeaturesSnapshot),
        ...(reactNativeHostRuntime
            ? { reactNativeHostRuntime }
            : {}),
        ...(params?.hostedWebFrameCapability
            ? { hostedWebFrameCapability: params.hostedWebFrameCapability }
            : {}),
    });
}

function toReactNativeHostRuntimeReadinessIdentity(
    identity: DaemonReactNativeHostRuntimeIdentityV1,
): ReactNativeHostRuntimeReadinessIdentity {
    return Object.freeze({
        ...(identity.appVersion ? { hostAppVersion: identity.appVersion } : {}),
        platform: identity.platform,
        channel: identity.channel,
    });
}

async function acquireProjectionRuntimeRegistryLease(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
): Promise<Readonly<{
    registry: ResolvedExecutablePluginRuntimeRegistry;
    resolveAdmittedPluginMaterializationRef?: NonNullable<
        ResolvedExecutablePluginRuntimeRegistry['resolveAdmittedPluginMaterializationRef']
    >;
    release: () => Promise<void>;
}>> {
    if (opts?.resolveRuntimeRegistry) {
        const registry = await opts.resolveRuntimeRegistry();
        return {
            registry,
            resolveAdmittedPluginMaterializationRef: registry.resolveAdmittedPluginMaterializationRef,
            release: async () => {},
        };
    }

    return await acquireAuthoritativePluginRuntimeRegistryLease({
        happyHomeDir: configuration.happyHomeDir,
    });
}

function sameConnectedAccountServiceRefs(
    left: readonly Readonly<{ pluginId: string; localId: string }>[],
    right: readonly Readonly<{ pluginId: string; localId: string }>[],
): boolean {
    if (left.length !== right.length) return false;
    const key = (entry: Readonly<{ pluginId: string; localId: string }>) => (
        `${entry.pluginId}\u0000${entry.localId}`
    );
    const leftKeys = [...left].map(key).sort();
    const rightKeys = [...right].map(key).sort();
    return leftKeys.every((entry, index) => entry === rightKeys[index]);
}

function isCurrentConnectedAccountActionFormTarget(
    registry: ResolvedExecutablePluginRuntimeRegistry,
    action: Readonly<{ pluginId: string; localId: string }>,
): boolean {
    // Forms consume an admitted declaration before any Action effect. A cold
    // plugin has no applied handler yet; requiring one prevents its setup form
    // from selecting the very account that invocation needs. Occurrence and
    // declared Connected Account access are revalidated by the caller.
    const occurrenceId = registry.readPluginOccurrenceId?.(action.pluginId);
    return occurrenceId != null
        && registry.isPluginOccurrenceCurrent?.(action.pluginId, occurrenceId) === true
        && registry.targetActionInvocations?.expects(action.pluginId, action.localId) === true;
}

function readPluginSettingsDeclaration(
    registry: ResolvedExecutablePluginRuntimeRegistry,
    pluginId: string,
    machineId: string,
    scope: DaemonPluginSettingsSnapshot['scope'],
): Readonly<{
    fields: readonly PluginSettingFieldV2[];
}> {
    const admission = admitLocalSettingsDeclarations({
        settings: [
            ...(registry.contributes.settings ?? []).filter((entry) => (
                entry.definition.scope === scope.kind
            )),
            ...resolveNotificationChannelSettingsContributions(
                registry.contributes.notificationChannels ?? [],
            ).filter((entry) => entry.definition.scope === scope.kind),
        ],
        pluginId,
    });
    const { declarations } = admission;
    if (declarations.length === 0 && admission.errors[0]) throw admission.errors[0];
    assertLocalSettingsDeclarationsAccessible({
        declarations,
        facts: resolveInvocationContributionPolicyFacts({
            facts: { 'machine.id': machineId },
        }),
        supportedScopes: new Set([scope.kind]),
    });
    if (declarations.length === 0) {
        throw new PluginContextServiceError(
            'PLUGIN_SETTINGS_SCOPE_UNAVAILABLE',
            `Plugin settings scope '${scope.kind}' is not declared for '${pluginId}'`,
        );
    }
    return {
        fields: flattenLocalSettingsFields(declarations),
    };
}

function isSecretSettingsField(field: PluginSettingFieldV2): boolean {
    return readPluginSettingSecretCustody(field.secret) !== null;
}

function isPluginSettingsRevisionConflict(error: unknown): boolean {
    return isPluginError(error)
        && (
            error.code === 'plugin_settings_revision_conflict'
            || error.code === 'plugin_secret_revision_conflict'
        );
}

/**
 * The UI/CLI route chooses a portable target, but the daemon remains the
 * authority that decides whether that target still names this receiver. Do
 * not reinterpret a machine id alone as an equivalent local target.
 */
async function assertCurrentDaemonPluginSettingsTarget(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    target: Readonly<{ serverIdentityId: string; machineId: string }>,
    signal: AbortSignal | undefined,
): Promise<void> {
    signal?.throwIfAborted();
    let current: Readonly<{ serverIdentityId: string; machineId: string }> | null = null;
    try {
        current = await opts?.resolvePluginProjectionExecutionOriginContext?.() ?? null;
    } catch {
        signal?.throwIfAborted();
    }
    signal?.throwIfAborted();
    if (
        !current
        || current.serverIdentityId !== target.serverIdentityId
        || current.machineId !== target.machineId
    ) {
        throw new PluginContextServiceError(
            'plugin_settings_target_not_current',
            'The requested daemon Settings target is no longer current.',
        );
    }
}

async function withPluginSettingsService<T>(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    pluginId: string,
    machineId: string,
    scope: DaemonPluginSettingsSnapshot['scope'],
    signal: AbortSignal | undefined,
    run: (params: Readonly<{
        service: ScopedSettingsService;
        secrets: SecretsService | null;
        fields: readonly PluginSettingFieldV2[];
        scope: DaemonPluginSettingsSnapshot['scope'];
    }>) => Promise<T>,
): Promise<T> {
    if (scope.kind !== 'daemon') {
        throw new PluginContextServiceError(
            'PLUGIN_SETTINGS_SCOPE_UNAVAILABLE',
            `Exact-daemon settings RPC does not serve Account scope for '${pluginId}'`,
        );
    }
    const lifetime = createPluginInvocationLifetime(signal);
    let lease: Awaited<ReturnType<typeof acquireProjectionRuntimeRegistryLease>> | null = null;
    try {
        lease = await acquireProjectionRuntimeRegistryLease(opts);
        const { fields } = readPluginSettingsDeclaration(lease.registry, pluginId, machineId, scope);
        const service = lease.registry.createPluginSettingsService?.({
            pluginId,
            scope,
            signal: lifetime.signal,
        }) ?? null;
        if (!service) {
            throw new PluginContextServiceError(
                'PLUGIN_SETTINGS_RUNTIME_UNAVAILABLE',
                `Plugin settings for '${pluginId}' have no current canonical runtime owner`,
            );
        }
        const secrets = lease.registry.createPluginSecretsService?.({
            pluginId,
            signal: lifetime.signal,
        }) ?? null;
        return await run({
            service,
            secrets,
            fields,
            scope,
        });
    } finally {
        try {
            await lease?.release();
        } finally {
            lifetime.complete();
        }
    }
}

/**
 * One bounded, content-free Settings watch request. The scoped daemon service
 * remains the only change producer; this handler observes its revision and
 * releases that service/registry lease before the caller opens the next parked
 * request. The UI record store remains the only Settings snapshot reader.
 */
async function waitForDaemonPluginSettingsWatch(
    input: Readonly<{
        service: ScopedSettingsService;
        knownRevision?: string;
        signal?: AbortSignal;
    }>,
): Promise<DaemonPluginSettingsWatchResponse> {
    input.signal?.throwIfAborted();
    return await new Promise<DaemonPluginSettingsWatchResponse>((resolve, reject) => {
        let settled = false;
        let subscription: ReturnType<ScopedSettingsService['watch']> | null = null;
        let disposeAfterRegistration = false;
        let idleTimer: ReturnType<typeof setTimeout> | null = null;

        const disposeSubscription = (): void => {
            if (!subscription) {
                disposeAfterRegistration = true;
                return;
            }
            const current = subscription;
            subscription = null;
            try {
                const result = current.dispose();
                if (result instanceof Promise) void result.catch(() => undefined);
            } catch {
                // Lease teardown is best effort; the enclosing owner still
                // retires its invocation lifetime and registry lease.
            }
        };
        const onAbort = (): void => {
            fail(input.signal?.reason ?? new Error('Daemon Settings watch aborted'));
        };
        const cleanup = (): void => {
            if (idleTimer !== null) {
                clearTimeout(idleTimer);
                idleTimer = null;
            }
            input.signal?.removeEventListener('abort', onAbort);
            disposeSubscription();
        };
        const settle = (result: DaemonPluginSettingsWatchResponse): void => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(result);
        };
        const fail = (error: unknown): void => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
        };

        input.signal?.addEventListener('abort', onAbort, { once: true });
        if (input.signal?.aborted) {
            onAbort();
            return;
        }
        try {
            subscription = input.service.watch((change) => {
                // The service itself scopes/deduplicates this callback. Keep
                // an identical cursor level-triggered too, so a malformed
                // duplicate cannot ask the UI record store to reread twice.
                if (change.scope.kind !== 'daemon' || change.revision === input.knownRevision) return;
                settle({ status: 'changed', revision: change.revision });
            });
            if (disposeAfterRegistration) {
                disposeSubscription();
                return;
            }
        } catch (error) {
            fail(error);
            return;
        }

        void input.service.snapshot({ signal: input.signal }).then(
            (snapshot) => {
                if (settled) return;
                if (snapshot.scope.kind !== 'daemon') {
                    fail(new PluginContextServiceError(
                        'PLUGIN_SETTINGS_SCOPE_UNAVAILABLE',
                        'Exact-daemon Settings watch received an Account snapshot.',
                    ));
                    return;
                }
                if (input.knownRevision === undefined) {
                    settle({ status: 'ready', revision: snapshot.revision });
                    return;
                }
                if (snapshot.revision !== input.knownRevision) {
                    settle({ status: 'changed', revision: snapshot.revision });
                    return;
                }
                // Reuse the incumbent Resource parked-call budget. This is a
                // bounded RPC lifetime, not a Settings retry timer or poller.
                idleTimer = setTimeout(() => {
                    settle({ status: 'idle', revision: snapshot.revision });
                }, DAEMON_PLUGIN_UI_RESOURCE_WATCH_DEFAULT_WAIT_MS);
            },
            fail,
        );
    });
}

/**
 * Secret-native daemon administration is intentionally independent of the
 * Settings model. The leased port owns declaration lookup, exact origin
 * partitioning, custody, and generation currentness.
 */
async function withDaemonPluginSecretAdministrationPort<T>(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    pluginId: string,
    signal: AbortSignal | undefined,
    run: (params: Readonly<{
        port: DeclaredDaemonPluginSecretAdministrationPort;
        signal: AbortSignal;
    }>) => Promise<T>,
): Promise<T> {
    const lifetime = createPluginInvocationLifetime(signal);
    let lease: Awaited<ReturnType<typeof acquireProjectionRuntimeRegistryLease>> | null = null;
    try {
        lease = await acquireProjectionRuntimeRegistryLease(opts);
        const port = lease.registry.createDaemonPluginSecretAdministrationPort?.({
            pluginId,
            signal: lifetime.signal,
        }) ?? null;
        if (!port) {
            throw new PluginContextServiceError(
                'PLUGIN_SETTINGS_SECRET_CUSTODY_UNAVAILABLE',
                `Plugin '${pluginId}' has no current declared secret custody service`,
            );
        }
        return await run({ port, signal: lifetime.signal });
    } finally {
        try {
            await lease?.release();
        } finally {
            lifetime.complete();
        }
    }
}

async function readDaemonPluginSecretStatus(params: Readonly<{
    pluginId: string;
    secretId: string;
    canonicalOrigin?: string;
    signal?: AbortSignal;
    port: DeclaredDaemonPluginSecretAdministrationPort;
}>): Promise<ReturnType<typeof DaemonPluginSecretStatusResponseSchema.parse>> {
    const status = await params.port.status({
        secretId: params.secretId,
        ...(params.canonicalOrigin === undefined
            ? {}
            : { canonicalOrigin: params.canonicalOrigin }),
        ...(params.signal === undefined ? {} : { signal: params.signal }),
    });
    return DaemonPluginSecretStatusResponseSchema.parse({
        protocolVersion: 1,
        pluginId: params.pluginId,
        secretId: params.secretId,
        state: status.state,
        revision: status.revision,
    });
}

async function mutateDaemonPluginSecret(params: Parameters<typeof readDaemonPluginSecretStatus>[0] & Readonly<{
    serverIdentityId: string;
    machineId: string;
    mutate(): Promise<unknown>;
}>) {
    try {
        await params.mutate();
    } catch (error) {
        if (!isPluginError(error) || !error.details || typeof error.details !== 'object') throw error;
        const details = readDaemonPluginSecretConflictDetailsV1(error.code, {
            kind: 'secret_snapshot', custody: 'daemon', localId: params.secretId,
            target: { kind: 'daemon', serverIdentityId: params.serverIdentityId, machineId: params.machineId },
            state: Reflect.get(error.details, 'state'), revision: Reflect.get(error.details, 'currentRevision'),
            ...(params.canonicalOrigin === undefined ? {} : { canonicalOrigin: params.canonicalOrigin }),
        });
        if (!details) throw error;
        // The socket codec restores this acknowledged refusal as a PluginError.
        return { name: 'PluginError' as const, code: error.code, message: error.message, details };
    }
    return await readDaemonPluginSecretStatus(params);
}

async function readPluginSettingsSnapshot(params: Readonly<{
    pluginId: string;
    service: ScopedSettingsService;
    secrets: SecretsService | null;
    fields: readonly PluginSettingFieldV2[];
    scope: DaemonPluginSettingsSnapshot['scope'];
}>): Promise<DaemonPluginSettingsSnapshot> {
    const stableSnapshot = await params.service.snapshot();
    if (stableSnapshot.scope.kind !== params.scope.kind) {
        throw new PluginContextServiceError(
            'PLUGIN_SETTINGS_SCOPE_UNAVAILABLE',
            `Plugin settings scope '${params.scope.kind}' resolved a different record`,
        );
    }
    const redactedKeys = (await Promise.all(params.fields
        .filter(isSecretSettingsField)
        .map(async (field) => {
            if (!params.secrets) return null;
            try {
                return (await params.secrets.status(field.id)).state === 'configured'
                    ? field.id
                    : null;
            } catch {
                return null;
            }
        })))
        .filter((id): id is string => id !== null)
        .sort((left, right) => left.localeCompare(right));

    return DaemonPluginSettingsGetResponseSchema.parse({
        protocolVersion: 1,
        pluginId: params.pluginId,
        scope: stableSnapshot.scope,
        revision: stableSnapshot.revision,
        values: stableSnapshot.values,
        redactedKeys,
    });
}

async function acquireProjectionContributionRegistryLease(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    requireRuntimeRegistry = false,
): Promise<Readonly<{
    registry: ResolvedContributionRegistry;
    pluginDiagnosticsByPluginId: ResolvedExecutablePluginRuntimeRegistry['pluginDiagnosticsByPluginId'];
    targetActivationFacts: NonNullable<ResolvedExecutablePluginRuntimeRegistry['targetActivationFacts']> | null;
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry | null;
    cacheToken: string;
    release: () => Promise<void>;
}>> {
    const leaseRuntimeRegistry = async () => {
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        return {
            registry: lease.registry.contributes,
            pluginDiagnosticsByPluginId: lease.registry.pluginDiagnosticsByPluginId,
            targetActivationFacts: lease.registry.targetActivationFacts ?? null,
            runtimeRegistry: lease.registry,
            cacheToken: 'runtime',
            release: lease.release,
        };
    };
    if (opts?.resolveRuntimeRegistry || requireRuntimeRegistry) return await leaseRuntimeRegistry();

    const { pluginReloadController } = await import('@/plugins/runtime/reload/singleton');
    if (pluginReloadController.getState().activeRegistry) return await leaseRuntimeRegistry();

    const registry = await (opts?.resolveRegistry ?? defaultResolveRegistry)();
    if (
        (registry.scmBackends?.length ?? 0) > 0
        || (registry.scmHostingProviders?.length ?? 0) > 0
    ) {
        return await leaseRuntimeRegistry();
    }
    return {
        registry,
        pluginDiagnosticsByPluginId: registry.pluginDiagnosticsByPluginId,
        targetActivationFacts: null,
        runtimeRegistry: null,
        cacheToken: 'metadata',
        release: async () => {},
    };
}

type ProjectionClientContext = Readonly<{
    eventObservationBindings?: boolean;
    externalSessionNativeImport?: boolean;
    actionSecretInputPaths?: boolean;
    sectionRead?: Exclude<DaemonContributionRegistryProjectionDescribeRequest, { selection: string }>['sectionRead'];
    selection?: Exclude<DaemonContributionRegistryProjectionDescribeRequest['selection'], 'skills' | 'mountedActions'>;
    actionPluginIds?: readonly string[];
    locale?: string;
    reactNativeHostRuntimeIdentity?: DaemonReactNativeHostRuntimeIdentityV1;
    hostedWebFrameCapability?: DaemonHostedWebFrameCapabilityV1;
}>;

type ProjectionLease = Awaited<ReturnType<typeof acquireProjectionContributionRegistryLease>>;

async function resolveInstalledPackagesForProjection(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry | null,
): Promise<readonly PluginCatalogEntry[]> {
    if (opts?.resolveInstalledPackages || !runtimeRegistry) {
        return await (opts?.resolveInstalledPackages ?? defaultResolveInstalledPackages)();
    }
    let installedPackages = installedPackagesByRuntimeRegistry.get(runtimeRegistry);
    if (!installedPackages) {
        installedPackages = defaultResolveInstalledPackages();
        installedPackagesByRuntimeRegistry.set(runtimeRegistry, installedPackages);
        // A failed read is not kept: the next build reads again.
        installedPackages.catch(() => {
            if (installedPackagesByRuntimeRegistry.get(runtimeRegistry) === installedPackages) {
                installedPackagesByRuntimeRegistry.delete(runtimeRegistry);
            }
        });
    }
    return await installedPackages;
}

/**
 * Leases the current registry, resolves the cheap keyed inputs, and hands the
 * caller the cached build for this client context — building it only on a
 * miss. Declarative models, the installed catalog, SCM activation and the
 * projection itself are all behind the cache check.
 */
async function withProjectionBuild<T>(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    context: ProjectionClientContext,
    requireRuntimeRegistry: boolean,
    consume: (build: ProjectionBuild, lease: ProjectionLease) => T | Promise<T>,
    signal?: AbortSignal,
): Promise<T> {
    const lease = await timeWebLatencyPhase('pluginProjection.registry', () =>
        acquireProjectionContributionRegistryLease(opts, requireRuntimeRegistry));
    try {
        // Lease acquisition can publish a recovered Account census.
        const generation = await timeWebLatencyPhase('pluginProjection.generation', () =>
            (opts?.resolveGeneration ?? defaultResolveGeneration)());
        signal?.throwIfAborted();
        const full = context.selection === undefined;
        const admission = context.selection === 'connectedAccountAdmission';
        const execution = full || admission || context.selection === 'workflowMaterialization';
        const resolvedPluginUiHostRuntime = full ? await timeWebLatencyPhase('pluginProjection.hostRuntime', () => resolveProjectionHostRuntime(opts, {
            ...(context.reactNativeHostRuntimeIdentity
                ? { reactNativeHostRuntimeIdentity: context.reactNativeHostRuntimeIdentity }
                : {}),
            ...(context.hostedWebFrameCapability
                ? { hostedWebFrameCapability: context.hostedWebFrameCapability }
                : {}),
        })) : undefined;
        const cacheScope = opts ?? defaultProjectionBuildScope;
        let scopedBuilds = projectionBuildsByScope.get(cacheScope);
        if (!scopedBuilds) {
            scopedBuilds = { complete: new Map(), pending: new Map() };
            projectionBuildsByScope.set(cacheScope, scopedBuilds);
        }
        const projectionBuildsByKey = scopedBuilds.complete;
        const inFlightProjectionBuildsByKey = scopedBuilds.pending;
        const contextKey = JSON.stringify(createProjectionOutputContext({
            selection: context.selection,
            pluginUiHostRuntime: resolvedPluginUiHostRuntime,
            requestedLocale: context.locale,
            eventObservationBindings: context.eventObservationBindings,
            externalSessionNativeImport: context.externalSessionNativeImport,
            actionSecretInputPaths: context.actionSecretInputPaths,
        }));
        // A page finishes the immutable revision already advertised to this
        // output context. Its plugin-wide facts belong to that build, rather
        // than being read and serialized again for every body page.
        const complete = lease.runtimeRegistry ? projectionBuildsByKey.get(contextKey) : undefined;
        if (context.sectionRead && complete) return await consume(complete, lease);
        const normalizedActionPluginIds = context.selection === 'workflowMaterialization'
            ? normalizeActionPluginIds(context.actionPluginIds)
            : undefined;
        const selectedActionPluginIdSet = normalizedActionPluginIds ? new Set(normalizedActionPluginIds) : undefined;
        const pluginExecutionOriginsByPluginId = execution ? await timeWebLatencyPhase('pluginProjection.executionOrigins', () => resolvePluginExecutionOriginsForProjection(
            opts,
            lease.registry,
            lease.runtimeRegistry,
            selectedActionPluginIdSet,
        )) : {};
        const baseInputs: ProjectionBuildInputs = {
            generation,
            eventObservationBindings: full && context.eventObservationBindings === true,
            externalSessionNativeImport: context.externalSessionNativeImport,
            actionSecretInputPaths: context.actionSecretInputPaths,
            ...(context.selection ? { selection: context.selection } : {}),
            ...(normalizedActionPluginIds ? { actionPluginIds: normalizedActionPluginIds } : {}),
            ...(resolvedPluginUiHostRuntime ? { resolvedPluginUiHostRuntime } : {}),
            brandAssetsByPluginId: {},
            pluginExecutionOriginsByPluginId,
            installedPackages: [],
            ...(full && context.locale ? { locale: context.locale } : {}),
        };
        const cacheRevision = projectionBuildCacheRevision;
        const capture = (inputs: ProjectionBuildInputs) => {
            const currentLease = {
                ...lease,
                targetActivationFacts: lease.runtimeRegistry?.targetActivationFacts ?? lease.targetActivationFacts,
                pluginDiagnosticsByPluginId: lease.runtimeRegistry?.pluginDiagnosticsByPluginId ?? lease.pluginDiagnosticsByPluginId,
            };
            const brandAssetsResult = full || admission
                ? readCurrentPluginBrandAssetsForProjection({
                    registry: lease.registry,
                    runtimeRegistry: lease.runtimeRegistry,
                })
                : null;
            const currentInputs = { ...inputs,
                brandAssetsByPluginId: brandAssetsResult ? brandAssetsResult.assets : inputs.brandAssetsByPluginId,
                pluginFinalPolicyCurrentRuntimesById: lease.runtimeRegistry?.pluginFinalPolicyCurrentRuntimesById,
            };
            const parts = createProjectionCacheKeyParts({ generation, registryCacheToken: lease.cacheToken,
                registry: lease.registry,
                eventObservationBindings: currentInputs.eventObservationBindings,
                externalSessionNativeImport: currentInputs.externalSessionNativeImport,
                actionSecretInputPaths: currentInputs.actionSecretInputPaths,
                selection: context.selection, pluginUiHostRuntime: resolvedPluginUiHostRuntime,
                brandAssetsByPluginId: currentInputs.brandAssetsByPluginId,
                ...(brandAssetsResult ? { brandAssetsSerialized: brandAssetsResult.serialized } : {}),
                pluginExecutionOriginsByPluginId: currentInputs.pluginExecutionOriginsByPluginId,
                pluginFinalPolicyCurrentRuntimesById: currentInputs.pluginFinalPolicyCurrentRuntimesById,
                targetActivationFacts: currentLease.targetActivationFacts,
                pluginDiagnosticsByPluginId: currentLease.pluginDiagnosticsByPluginId,
                ...(context.locale ? { requestedLocale: context.locale } : {}),
            });
            return { lease: currentLease, inputs: currentInputs, parts, inputKey: JSON.stringify([cacheRevision, parts]) };
        };
        const initial = capture(baseInputs);
        const readCached = (inputKey: string) => {
            const cached = lease.runtimeRegistry ? projectionBuildsByKey.get(contextKey) : undefined;
            return cached?.inputKey === inputKey ? cached : undefined;
        };
        const cached = readCached(initial.inputKey);
        if (cached) return await consume(cached, lease);
        const existing = lease.runtimeRegistry ? inFlightProjectionBuildsByKey.get(initial.inputKey) : undefined;
        if (existing) return await consume(await existing, lease);

        const changedKeyParts = changedProjectionBuildKeyParts(initial.parts);
        const startedAtMs = Date.now();
        const started = (async () => {
            const projectionBuilders = await timeWebLatencyPhase('pluginProjection.importBuilders', () =>
                import('@/plugins/projection/registry/projection/v2'));
            const installedPackages = full || admission
                ? await timeWebLatencyPhase('pluginProjection.manifestCatalog', () =>
                    resolveInstalledPackagesForProjection(opts, lease.runtimeRegistry)) : [];
            const prepared = capture({ ...baseInputs, installedPackages,
                pluginExecutionOriginsByPluginId: execution
                    ? await timeWebLatencyPhase('pluginProjection.refreshExecutionOrigins', () =>
                        resolvePluginExecutionOriginsForProjection(opts, lease.registry, lease.runtimeRegistry, selectedActionPluginIdSet)) : {},
            });
            const cachedAfterPreparation = readCached(prepared.inputKey);
            if (cachedAfterPreparation) return cachedAfterPreparation;
            // Initial-key callers already share preparation. From this exact
            // snapshot, build/store is synchronous; joining another build's
            // initial witness here can form a cycle after authority recovery.
            const trace = readWebLatencyTracePoint();
            const projectionStarted = trace ? performance.now() : 0;
            const content = buildSelectedProjection(prepared.lease, prepared.inputs, projectionBuilders);
            const projectionFinished = trace ? performance.now() : 0;
            // Hash the complete full output once, alongside its existing
            // immutable build. Generation alone omits live authority/context
            // changes, and the projection omits the response's catalog siblings.
            const frozenProjection = Object.freeze({
                ...content.projection,
                installedPackagesById: Object.freeze(content.projection.installedPackagesById),
                agentsById: Object.freeze(content.projection.agentsById),
                actionsById: Object.freeze(content.projection.actionsById),
                resourcesById: Object.freeze(content.projection.resourcesById),
                settingsById: Object.freeze(content.projection.settingsById),
                familiesById: Object.freeze(content.projection.familiesById),
                diagnostics: Object.freeze(content.projection.diagnostics),
            }) as typeof content.projection;
            const frozenContent = { ...content, projection: frozenProjection };
            const response = full ? Object.freeze({ ...content,
                projectionDigest: createHash('sha256').update(JSON.stringify(content)).digest('hex'),
            }) : Object.freeze(frozenContent);
            if (trace) {
                try {
                    logger.debugLocalFile('[web-latency]', {
                        phase: 'pluginProjection.buildAndDigest', ...trace,
                        describeMs: projectionFinished - projectionStarted,
                        serializeAndDigestMs: performance.now() - projectionFinished,
                    });
                } catch { /* Diagnostic only. */ }
            }
            const previous = lease.runtimeRegistry ? projectionBuildsByKey.get(contextKey) : undefined;
            if (full && previous && previous.response.projectionDigest === response.projectionDigest) {
                const build = Object.freeze({ ...previous, inputKey: prepared.inputKey });
                projectionBuildsByKey.set(contextKey, build);
                return build;
            }
            const deferredSections = new Map<boolean, ReturnType<typeof buildDeferredDaemonProjectionSections>>();
            const build = Object.freeze({ inputKey: prepared.inputKey, response,
                ...(full ? { readDeferredSections: (bindingOverlay: boolean) => {
                    let sections = deferredSections.get(bindingOverlay);
                    if (!sections) {
                        sections = buildDeferredDaemonProjectionSections(response, { sha256: nodeSha256, bindingOverlay });
                        deferredSections.set(bindingOverlay, sections);
                    }
                    return sections;
                } } : {}) });
            if (lease.runtimeRegistry) {
                projectionBuildsByKey.set(contextKey, build);
            }
            return build;
        })();
        if (lease.runtimeRegistry) inFlightProjectionBuildsByKey.set(initial.inputKey, started);
        void started.then(() => {
            logger.debug('[PLUGIN PROJECTION] Built projection (cache miss)', { generation,
                clientKind: projectionClientKind(context), durationMs: Date.now() - startedAtMs, changedKeyParts });
        }, () => {}).finally(() => {
            if (inFlightProjectionBuildsByKey.get(initial.inputKey) === started) {
                inFlightProjectionBuildsByKey.delete(initial.inputKey);
            }
        });
        return await consume(await started, lease);
    } finally {
        await timeWebLatencyPhase('pluginProjection.registryRelease', lease.release);
    }
}

type ProjectionBuildInputs = Readonly<{
    generation: number;
    eventObservationBindings?: boolean;
    externalSessionNativeImport?: boolean;
    actionSecretInputPaths?: boolean;
    selection?: ProjectionClientContext['selection'];
    actionPluginIds?: readonly string[];
    resolvedPluginUiHostRuntime?: ReturnType<typeof resolvePluginUiProjectionHostRuntime>;
    installedPackages: readonly PluginCatalogEntry[];
    brandAssetsByPluginId: Readonly<Record<string, PluginProjectionBrandAssetV2>>;
    pluginExecutionOriginsByPluginId: Readonly<Record<string, PluginMachineExecutionOriginV1>>;
    pluginFinalPolicyCurrentRuntimesById?: ReadonlyMap<string, PluginFinalPolicyCurrentRuntime>;
    locale?: string;
}>;

function projectActivationIntrospectionRuntimeSnapshot(
    lease: ProjectionLease,
    generation: number,
): PluginTargetActivationIntrospectionSnapshot | undefined {
    const activationIntrospection = lease.targetActivationFacts
        ? adaptTargetActivationFacts({
            generation: lease.runtimeRegistry?.generation ?? generation,
            candidates: lease.registry.introspectionContributions ?? [],
            plugins: lease.registry.activationTargets.map((target) => ({
                pluginId: target.pluginId,
                pluginVersion: target.manifest.version,
                source: mapPluginSourceToDiagnosticSource(target.sourceSpec),
            })),
            targetActivationFacts: lease.targetActivationFacts,
            runtimeState: 'current',
        })
        : undefined;
    return activationIntrospection
        ? Object.freeze({
            ...activationIntrospection,
            // This is a snapshot of the current public projection revision.
            // Individual retained registrations keep their internal activation generation.
            generation,
        })
        : undefined;
}

function buildSelectedProjection(
    lease: ProjectionLease,
    inputs: ProjectionBuildInputs,
    builders: typeof import('@/plugins/projection/registry/projection/v2'),
): DaemonContributionRegistryProjectionDescribeResponse {
    const {
        buildAgentsById,
        buildPluginConnectedAccountAdmissionProjectionV2,
        buildPluginSettingsProjectionV2,
        buildPluginWorkflowMaterializationProjectionV2,
    } = builders;
    if (inputs.selection === 'settings') return { protocolVersion: 1,
        projection: buildPluginSettingsProjectionV2({ registry: lease.registry, generation: inputs.generation }) };
    if (inputs.selection === 'agents') return { protocolVersion: 1, projection: {
        v: 2, generation: inputs.generation, agentsById: buildAgentsById(lease.registry, inputs.generation, inputs.externalSessionNativeImport),
        installedPackagesById: {}, actionsById: {}, resourcesById: {},
        settingsById: {}, familiesById: {}, diagnostics: [],
    } };
    if (inputs.selection === 'workflowMaterialization') return { protocolVersion: 1,
        projection: buildPluginWorkflowMaterializationProjectionV2({
            registry: lease.registry, generation: inputs.generation,
            ...(inputs.actionPluginIds ? { actionPluginIds: inputs.actionPluginIds } : {}),
            pluginExecutionOriginsByPluginId: inputs.pluginExecutionOriginsByPluginId,
            resolveActionPresentUserGatePolicy: lease.runtimeRegistry?.resolveActionPresentUserGatePolicy,
            pluginFinalPolicyCurrentRuntimesById: inputs.pluginFinalPolicyCurrentRuntimesById,
            introspectionRuntimeSnapshot: projectActivationIntrospectionRuntimeSnapshot(lease, inputs.generation),
        }),
    };
    if (inputs.selection === 'connectedAccountAdmission') return { protocolVersion: 1,
        projection: buildPluginConnectedAccountAdmissionProjectionV2({
            registry: lease.registry, generation: inputs.generation, installedPackages: inputs.installedPackages,
            pluginDiagnosticsByPluginId: lease.pluginDiagnosticsByPluginId,
            brandAssetsByPluginId: inputs.brandAssetsByPluginId,
            pluginExecutionOriginsByPluginId: inputs.pluginExecutionOriginsByPluginId,
            ...(lease.runtimeRegistry?.resolveActionPresentUserGatePolicy ? {
                resolveActionPresentUserGatePolicy: lease.runtimeRegistry.resolveActionPresentUserGatePolicy,
            } : {}),
            ...(inputs.pluginFinalPolicyCurrentRuntimesById ? {
                pluginFinalPolicyCurrentRuntimesById: inputs.pluginFinalPolicyCurrentRuntimesById,
            } : {}),
            introspectionRuntimeSnapshot: projectActivationIntrospectionRuntimeSnapshot(lease, inputs.generation),
        }),
    };
    return buildProjection(lease, inputs, builders.buildPluginProjectionV2);
}

function buildProjection(
    lease: ProjectionLease,
    buildInputs: ProjectionBuildInputs,
    buildPluginProjectionV2: typeof import('@/plugins/projection/registry/projection/v2').buildPluginProjectionV2,
): DaemonContributionRegistryProjectionDescribeResponse {
    const {
        generation,
        resolvedPluginUiHostRuntime,
        eventObservationBindings,
        brandAssetsByPluginId,
        pluginExecutionOriginsByPluginId,
        pluginFinalPolicyCurrentRuntimesById,
    } = buildInputs;
    const runtimeRegistry = lease.runtimeRegistry;
    let modelsByRendererKey: Readonly<Record<string, import('@/plugins/runtime/invocation/services/declarativeModel').StablePluginDeclarativeModel>>;
    if (runtimeRegistry && typeof runtimeRegistry.generation === 'number') {
        const policyKey = pluginFinalPolicyCurrentRuntimesById
            ? JSON.stringify([...pluginFinalPolicyCurrentRuntimesById.entries()].sort(([left], [right]) => left.localeCompare(right)))
            : '';
        let modelsByPolicy = declarativeModelsByRuntimeRegistry.get(runtimeRegistry);
        const cachedModels = modelsByPolicy?.get(policyKey);
        if (cachedModels) {
            modelsByRendererKey = cachedModels;
        } else {
            modelsByRendererKey = resolveDeclarativeProjectionModels({
                registry: lease.registry,
                readPluginOccurrenceId: (pluginId) => runtimeRegistry.readPluginOccurrenceId?.(pluginId) ?? null,
                onRendererModelUnavailable({ pluginId, rendererId, error }) {
                    logger.warn('[PLUGIN RUNTIME] Declarative renderer is unavailable: its model could not be built', {
                        pluginId,
                        rendererId,
                        reason: projectPluginFailureText(
                            error instanceof Error ? error : new Error(String(error)),
                        ),
                    });
                },
                ...(runtimeRegistry.targetActionInvocations
                    ? { actionRuntime: runtimeRegistry.targetActionInvocations }
                    : {}),
            });
            if (!modelsByPolicy) {
                modelsByPolicy = new Map();
                declarativeModelsByRuntimeRegistry.set(runtimeRegistry, modelsByPolicy);
            }
            modelsByPolicy.set(policyKey, modelsByRendererKey);
        }
    } else {
        modelsByRendererKey = Object.freeze({});
    }
    const pluginUiHostRuntime = Object.freeze({
        ...resolvedPluginUiHostRuntime,
        declarative: Object.freeze({ modelsByRendererKey }),
        ...(lease.runtimeRegistry?.getPluginUiResourceCapability ? {
            resourceCapabilityForPlugin: (pluginId: string) => (
                lease.runtimeRegistry!.getPluginUiResourceCapability!(pluginId)
            ),
        } : {}),
    });

    const introspectionRuntimeSnapshot = projectActivationIntrospectionRuntimeSnapshot(lease, generation);
    const baseProjection = buildPluginProjectionV2({
        registry: lease.registry,
        generation,
        installedPackages: buildInputs.installedPackages,
        externalSessionNativeImport: buildInputs.externalSessionNativeImport,
        actionSecretInputPaths: buildInputs.actionSecretInputPaths,
        pluginDiagnosticsByPluginId: lease.pluginDiagnosticsByPluginId,
        pluginUiHostRuntime,
        brandAssetsByPluginId,
        pluginExecutionOriginsByPluginId,
        ...(lease.runtimeRegistry?.resolveActionPresentUserGatePolicy
            ? {
                resolveActionPresentUserGatePolicy:
                    lease.runtimeRegistry.resolveActionPresentUserGatePolicy,
            }
            : {}),
        ...(pluginFinalPolicyCurrentRuntimesById
            ? { pluginFinalPolicyCurrentRuntimesById }
            : {}),
        ...(introspectionRuntimeSnapshot ? { introspectionRuntimeSnapshot } : {}),
        ...(buildInputs.locale ? { requestedLocale: buildInputs.locale } : {}),
    });
    // Automation setup and typed pickers share one physical embedded mount owner.
    const projectEmbeddedSurface = (
        contribution: Readonly<{ pluginId: string; localId: string }>,
        occurrenceId: string,
        renderer: Parameters<typeof projectDaemonEmbeddedPluginUiRenderer>[0]['renderer'],
    ) => {
        const runtimeRegistry = lease.runtimeRegistry;
        const executionOrigin = pluginExecutionOriginsByPluginId[contribution.pluginId];
        if (!runtimeRegistry || !executionOrigin) return undefined;
        const rendered = projectDaemonEmbeddedPluginUiRenderer({
            registry: lease.registry, projection: baseProjection, pluginUiHostRuntime, modelsByRendererKey,
            contributor: contribution, occurrenceId, renderer,
        });
        if (!rendered) return undefined;
        try {
            return Object.freeze({
                contribution: Object.freeze({ ...contribution }), occurrenceId,
                projectionGeneration: baseProjection.generation,
                rendererChain: rendered.rendererChain.map(identity => ({ ...identity })),
                selectedRenderer: rendered.selectedRenderer,
                executionOrigin,
                resourceCapability: readTargetedSurfaceResourceCapability(runtimeRegistry, contribution.pluginId),
                contributorTargetedContributions: projectPluginUiTargetedContributionsWireV1(readMountedTargetedContributionsProjection({
                    runtimeRegistry, mountedTarget: { pluginId: contribution.pluginId, occurrenceId },
                })),
            });
        } catch {
            return undefined;
        }
    };
    const inputTypes = baseProjection.familiesById.inputTypes;
    const projection = inputTypes ? Object.freeze({
        ...baseProjection,
        familiesById: Object.freeze({
            ...baseProjection.familiesById,
            inputTypes: Object.freeze({ ...inputTypes, entriesById: Object.freeze(Object.fromEntries(
                Object.entries(inputTypes.entriesById).map(([key, entry]) => {
                    const picker = entry.definition.picker
                        ? qualifyPluginContributionReferenceV1(entry.definition.picker, entry.pluginId) : null;
                    const pickerSurface = picker?.pluginId === entry.pluginId && entry.occurrenceId
                        ? projectEmbeddedSurface({ pluginId: entry.pluginId, localId: entry.definition.id },
                            entry.occurrenceId, { renderer: picker.localId }) : undefined;
                    return [key, Object.freeze({ ...entry, ...(pickerSurface ? { pickerSurface } : {}) })];
                }),
            )) }),
        }),
    }) : baseProjection;
    const composerSurfaceCatalog = lease.runtimeRegistry
        ? projectDaemonComposerSurfaceCatalog({
            registry: lease.registry,
            projection,
            pluginUiHostRuntime,
            modelsByRendererKey,
            pluginExecutionOriginsByPluginId,
            resourceCapabilityForPlugin: (pluginId) => readTargetedSurfaceResourceCapability(
                lease.runtimeRegistry!,
                pluginId,
            ),
            readContributorTargetedContributions: (target) => readMountedTargetedContributionsProjection({
                runtimeRegistry: lease.runtimeRegistry!,
                mountedTarget: target,
            }),
        })
        : undefined;
    // Built from typed producers and validated by the owner tests; the
    // client parses the response once at its boundary. The small Event
    // automation sibling is validated here because its producer carries
    // manifest-typed payload schemas that are looser than the wire type.
    const response: DaemonContributionRegistryProjectionDescribeResponse = {
        protocolVersion: 1,
        projection,
        automationEligibleEvents: projectAutomationEligibleEvents(
            lease.registry, lease.runtimeRegistry, pluginExecutionOriginsByPluginId, eventObservationBindings, projectEmbeddedSurface,
        ),
        ...(composerSurfaceCatalog ? { composerSurfaceCatalog: [...composerSurfaceCatalog] } : {}),
    };
    return response;
}

function projectAutomationEligibleEvents(
    registry: ResolvedContributionRegistry,
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry | null,
    pluginExecutionOriginsByPluginId: Readonly<Record<string, PluginMachineExecutionOriginV1>>,
    eventObservationBindings: boolean | undefined,
    projectEmbeddedSurface?: (
        contribution: Readonly<{ pluginId: string; localId: string }>,
        occurrenceId: string,
        renderer: Parameters<typeof projectDaemonEmbeddedPluginUiRenderer>[0]['renderer'],
    ) => DaemonContributionRegistryProjectionAutomationEligibleEventsV1[number]['setupSurface'],
): DaemonContributionRegistryProjectionAutomationEligibleEventsV1 {
    const observerSources = new Map((runtimeRegistry?.readReleaseLessMaterializations?.() ?? [])
        .map(materialization => [materialization.pluginId, materialization] as const));
    const automationEligibleEvents = (registry.automationEligibleEvents ?? []).map((entry) => {
        const pluginId = entry.event.identity.pluginId;
        const sourceCustody = runtimeRegistry?.readPluginSourceCustody?.(
            pluginId,
        );
        const executionOrigin = pluginExecutionOriginsByPluginId[pluginId];
        // This runtime's release-less declaration has no Machine/Home coordinates;
        // the same lease's execution origin supplies them. The Account census is
        // descriptive and never supplies observer proof.
        const reportedSource = observerSources.get(pluginId);
        const materializationRef = executionOrigin && 'materializationRef' in executionOrigin
            ? executionOrigin.materializationRef
            : executionOrigin && 'sourceRef' in executionOrigin && reportedSource?.enabled
                && reportedSource.trustState === 'trusted' ? {
                    machineId: executionOrigin.sourceRef.machineId, pluginId, materializationId: reportedSource.materializationId,
                } : null;
        const observationBinding = eventObservationBindings && executionOrigin && materializationRef
            && runtimeRegistry?.readPluginOccurrenceId?.(pluginId) === entry.event.occurrenceId
            ? { executionOrigin, materializationRef } : null;
        const currentEntry = sourceCustody
            ? Object.freeze({
                ...entry,
                event: Object.freeze({ ...entry.event, sourceCustody }),
                ...(observationBinding ? { observationBinding } : {}),
            })
            : null;
        if (!currentEntry) return null;
        const renderer = entry.event.automation.source.setupSurface;
        if (!renderer || !projectEmbeddedSurface) return currentEntry;
        return Object.freeze({ ...currentEntry,
            setupSurface: projectEmbeddedSurface(entry.event.identity, entry.event.occurrenceId, renderer) });
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    return DaemonContributionRegistryProjectionAutomationEligibleEventsV1Schema.parse(automationEligibleEvents);
}

async function describeAutomationEvents(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    eventObservationBindings: boolean,
    signal?: AbortSignal,
): Promise<DaemonContributionRegistryProjectionDescribeResponse> {
    const lease = await timeWebLatencyPhase('pluginProjection.registry', () => acquireProjectionRuntimeRegistryLease(opts));
    try {
        const generation = await timeWebLatencyPhase('pluginProjection.generation', () =>
            (opts?.resolveGeneration ?? defaultResolveGeneration)());
        signal?.throwIfAborted();
        const runtime = lease.registry;
        const registry = runtime.contributes;
        const pluginIds = new Set((registry.automationEligibleEvents ?? []).map(entry => entry.event.identity.pluginId));
        const origins = eventObservationBindings && pluginIds.size > 0
            ? await timeWebLatencyPhase('pluginProjection.executionOrigins', () =>
                resolvePluginExecutionOriginsForProjection(opts, registry, runtime, pluginIds))
            : {};
        signal?.throwIfAborted();
        const automationEligibleEvents = await timeWebLatencyPhase('pluginProjection.describeEvents', () =>
            projectAutomationEligibleEvents(registry, runtime, origins, eventObservationBindings));
        return { protocolVersion: 1, projection: {
            v: 2, generation, familiesById: {}, installedPackagesById: {}, agentsById: {},
            actionsById: {}, resourcesById: {}, settingsById: {}, diagnostics: [],
        }, automationEligibleEvents };
    } finally {
        await timeWebLatencyPhase('pluginProjection.registryRelease', lease.release);
    }
}

async function describeProjection(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    request: DaemonContributionRegistryProjectionDescribeRequest,
    signal?: AbortSignal,
    context?: RpcHandlerContext,
): Promise<DaemonContributionRegistryProjectionDescribeResponse | DaemonContributionRegistryProjectionDescribeUnchangedResponse
    | ReturnType<typeof buildDeferredDaemonProjectionSections>['manifest']
    | NonNullable<ReturnType<ReturnType<typeof buildDeferredDaemonProjectionSections>['read']>>> {
    if (request.selection === undefined && request.automationEventsOnly === true) {
        return await describeAutomationEvents(opts, request.supportedEventObservationBindingVersions?.includes(1) === true, signal);
    }
    if (request.selection === 'mountedActions') {
        const { buildPluginMountedActionsProjectionV2 } = await import('@/plugins/projection/registry/projection/v2');
        const lease = await acquireProjectionContributionRegistryLease(opts, true);
        try {
            const generation = await (opts?.resolveGeneration ?? defaultResolveGeneration)();
            signal?.throwIfAborted();
            const assertCallersCurrent = () => {
                signal?.throwIfAborted();
                for (const caller of request.callers) {
                    const sourceCustody = lease.runtimeRegistry?.readPluginSourceCustody?.(caller.pluginId);
                    if (lease.runtimeRegistry?.readPluginOccurrenceId?.(caller.pluginId) !== caller.occurrenceId
                        || !sourceCustody || !pluginSourceCustodyEqual(sourceCustody, caller.sourceCustody)) {
                        throw new PluginError({ code: 'plugin_occurrence_stale', message: 'Mounted caller is no longer current' });
                    }
                }
            };
            assertCallersCurrent();
            const pluginIds = new Set([...request.callers.map(caller => caller.pluginId), ...request.actions.map(action => action.pluginId)]);
            const selectedLease = { ...lease, registry: { ...lease.registry,
                activationTargets: lease.registry.activationTargets.filter(target => pluginIds.has(target.pluginId)),
                introspectionContributions: lease.registry.introspectionContributions?.filter(candidate => pluginIds.has(candidate.pluginId)),
            }, targetActivationFacts: lease.targetActivationFacts?.filter(fact => pluginIds.has(fact.pluginId)) ?? null };
            const pluginExecutionOriginsByPluginId = await resolvePluginExecutionOriginsForProjection(opts, lease.registry, lease.runtimeRegistry, pluginIds);
            // Only portable Action compatibility is projected here; renderer
            // feature decisions and physical hosted frames are not mounted demand.
            const pluginUiHostRuntime = resolvePluginUiProjectionHostRuntime({
                hostAppVersion: configuration.currentCliVersion,
                reactNativeHostRuntime: request.reactNativeHostRuntimeIdentity
                    ? toReactNativeHostRuntimeReadinessIdentity(request.reactNativeHostRuntimeIdentity)
                    : opts?.reactNativeHostRuntime,
            });
            assertCallersCurrent();
            return { protocolVersion: 1, projection: buildPluginMountedActionsProjectionV2({
                registry: lease.registry, generation, actions: request.actions,
                requestedLocale: request.locale,
                actionSecretInputPaths: request.actionSecretInputPaths === true,
                callerPluginIds: request.callers.map(caller => caller.pluginId),
                pluginExecutionOriginsByPluginId,
                pluginUiHostRuntime,
                resolveActionPresentUserGatePolicy: lease.runtimeRegistry?.resolveActionPresentUserGatePolicy,
                pluginFinalPolicyCurrentRuntimesById: lease.runtimeRegistry?.pluginFinalPolicyCurrentRuntimesById,
                introspectionRuntimeSnapshot: projectActivationIntrospectionRuntimeSnapshot(selectedLease, generation),
            }) };
        } finally { await lease.release(); }
    }
    if (request.selection === 'mcpServer') {
        const lease = await acquireProjectionContributionRegistryLease(opts, true);
        try {
            const generation = await (opts?.resolveGeneration ?? defaultResolveGeneration)();
            signal?.throwIfAborted();
            const { pluginId, localId } = request.mcpServer;
            const registry = lease.registry;
            const server = registry.mcpServers?.find(entry => entry.pluginId === pluginId && entry.definition.id === localId);
            const family = buildPluginProjectionFamilyV2({
                registry: { ...registry, mcpServers: server ? [server] : [], mcpDiscoverySources: [] }, generation,
            }, mcpProjectionFamily);
            const plugin = server && registry.pluginDeclarations?.find(entry => entry.pluginId === pluginId);
            return { protocolVersion: 1, projection: {
                v: 2, generation, familiesById: { mcp: family },
                installedPackagesById: plugin ? { [pluginId]: {
                    id: pluginId,
                    displayName: typeof plugin.manifest.displayName === 'string'
                        ? plugin.manifest.displayName : plugin.manifest.displayName.fallback,
                    version: plugin.manifest.version, enabled: true,
                    source: { kind: plugin.sourceSpec.kind, locator: plugin.sourceSpec.locator },
                } } : {},
                agentsById: {}, actionsById: {},
                resourcesById: {}, settingsById: {}, diagnostics: [],
            } };
        } finally { await lease.release(); }
    }
    if (request.selection === 'workflowSource') {
        const lease = await acquireProjectionContributionRegistryLease(opts, true);
        try {
            const generation = await (opts?.resolveGeneration ?? defaultResolveGeneration)();
            signal?.throwIfAborted();
            const { pluginId, localId } = request.workflowSource;
            const registry = lease.registry;
            const workflow = registry.workflows?.find(entry => entry.identity.pluginId === pluginId && entry.identity.localId === localId);
            const family = buildPluginProjectionFamilyV2({
                registry: { ...registry, workflows: workflow ? [workflow] : [] }, generation,
            }, workflowsProjectionFamily);
            return { protocolVersion: 1, projection: {
                v: 2, generation, familiesById: { workflows: family },
                installedPackagesById: {}, agentsById: {}, actionsById: {}, resourcesById: {}, settingsById: {}, diagnostics: [],
            } };
        } finally { await lease.release(); }
    }
    if (request.selection === 'machineRecipes') {
        const assertLocal = async () => {
            signal?.throwIfAborted();
            if (context?.machineAdmission && context.machineAdmission.machineId !== request.machineId) {
                throw new RpcError('Machine admission is no longer current', RPC_ERROR_CODES.FORBIDDEN);
            }
            signal?.throwIfAborted();
        };
        await assertLocal();
        const generation = await (opts?.resolveGeneration ?? defaultResolveGeneration)();
        await assertLocal();
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        let response: DaemonContributionRegistryProjectionDescribeResponse;
        try {
            await assertLocal();
            const registry = lease.registry.contributes;
            // Presence is the availability witness: a supported empty family
            // must not be confused with an older/unavailable family producer.
            const family = registry.machineRecipes === undefined ? undefined
                : buildPluginProjectionFamilyV2({ registry, generation,
                    readPluginBrandAsset: pluginId => lease.registry.getPluginBrandAsset?.(pluginId),
                    ...(request.recipeRefs !== undefined ? { machineRecipeRefs: request.recipeRefs } : {}),
                }, machineRecipesProjectionFamily);
            const target = projectMachineRecipeReadTarget(opts?.readMachineMetadataSnapshot?.(request.machineId));
            response = { protocolVersion: 1, ...(target ? { machineRecipeTarget: target } : {}), projection: {
                v: 2, generation,
                familiesById: family ? { machineRecipes: family } : {},
                installedPackagesById: {}, agentsById: {}, actionsById: {},
                resourcesById: {}, settingsById: {}, diagnostics: [],
            } };
        } finally { await lease.release(); }
        // Disposal may await; retain local cancellation and exact-target binding.
        await assertLocal();
        return response;
    }
    if (request.selection === 'skills') {
        const lease = await acquireProjectionContributionRegistryLease(opts, true);
        try {
            const generation = await (opts?.resolveGeneration ?? defaultResolveGeneration)();
            signal?.throwIfAborted();
            const registry = request.skillIds ? { ...lease.registry, skills: (lease.registry.skills ?? []).filter(
                entry => request.skillIds!.includes(pluginSkillIdV1(entry.identity))) } : lease.registry;
            const pluginExecutionOriginsByPluginId = await resolvePluginExecutionOriginsForProjection(
                opts, registry, lease.runtimeRegistry);
            // Package bytes remain a fresh filesystem read, separate from the
            // immutable registry-shaped responses retained by the cache owner.
            // Keep declarations for unavailable bundles so the Account reader
            // can distinguish a missing supply from a retired Skill.
            return {
                protocolVersion: 1,
                pluginSkills: PluginSkillLibraryContentV1Schema.parse(
                    await readPluginSkills(signal, request.skillIds, registry, { availableOnly: true })),
                projection: {
                    v: 2,
                    generation,
                    familiesById: { skills: buildPluginProjectionFamilyV2({ registry, generation,
                        pluginExecutionOriginsByPluginId }, skillsProjectionFamily) },
                    agentsById: {},
                    installedPackagesById: {},
                    actionsById: {},
                    resourcesById: {},
                    settingsById: {},
                    diagnostics: [],
                },
            };
        } finally {
            await lease.release();
        }
    }
    logger.debug('[PLUGIN PROJECTION] Describe', {
        clientKind: projectionClientKind(request),
        locale: request.locale ?? null,
    });
    signal?.throwIfAborted();
    return await withProjectionBuild(opts, { ...request, eventObservationBindings: request.selection === undefined
        && request.supportedEventObservationBindingVersions?.includes(1) === true,
        externalSessionNativeImport: (request.selection === undefined || request.selection === 'agents')
            && request.externalSessionNativeImport === true,
        actionSecretInputPaths: request.selection === undefined && request.actionSecretInputPaths === true },
        request.selection === 'connectedAccountAdmission' || request.selection === 'workflowMaterialization', (build) => {
        signal?.throwIfAborted();
        if (request.selection === undefined && request.deferredSections === true && build.readDeferredSections) {
            const sections = build.readDeferredSections(request.sectionBindingOverlay === true);
            if (request.sectionRead) {
                const body = sections.read(request.sectionRead.digest, request.sectionRead.offset, request.sectionRead.includeDigests);
                if (!body) throw new RpcError('Projection section is no longer available', DAEMON_PROJECTION_SECTION_STALE_CODE);
                return body;
            }
            if (request.knownProjectionDigest !== build.response.projectionDigest) {
                return sections.describe(request.sectionDemand);
            }
        }
        if (request.selection === undefined && request.knownProjectionDigest !== undefined
            && request.knownProjectionDigest === build.response.projectionDigest) {
            return { protocolVersion: 1, unchanged: true, projectionDigest: request.knownProjectionDigest } satisfies DaemonContributionRegistryProjectionDescribeUnchangedResponse;
        }
        return build.response;
    }, signal);
}

/**
 * The current contributions to one target plugin, tagged with the target's
 * current occurrence. Reads are not fenced: a reloaded plugin answers with its
 * new occurrence and the client remounts. Effects stay occurrence-fenced.
 */
async function readTargetedContributions(
    opts: DaemonContributionRegistryProjectionRegistrationOptions | undefined,
    request: DaemonPluginUiTargetedContributionsReadRequest,
): Promise<Exclude<DaemonPluginUiTargetedContributionsReadResponse, { status: 'current' }> | DaemonPluginUiTargetedContributionsSharedReadResponse> {
    const lease = await acquireProjectionRuntimeRegistryLease(opts);
    try {
        const runtimeRegistry = lease.registry;
        if (request.readMode === 'sourceDeclarations') {
            return readDaemonSourceDeclarations(runtimeRegistry, request);
        }
        const occurrenceId = runtimeRegistry.readPluginOccurrenceId?.(request.pluginId)
            ?? runtimeRegistry.contributes.occurrenceIdsByPluginId?.[request.pluginId]
            ?? null;
        if (!occurrenceId) {
            return { status: 'unavailable', code: 'plugin_targeted_contributions_target_unavailable' };
        }
        const mountedTarget = Object.freeze({ pluginId: request.pluginId, occurrenceId });
        try {
            const snapshots = readMountedTargetedContributionSnapshots({ runtimeRegistry, mountedTarget });
            const targetedContributions = readMountedTargetedContributionsProjection({
                runtimeRegistry,
                mountedTarget,
                snapshots,
            });
            // The admitted chains are the complete private renderer demand.
            // Neither an unrelated family nor a full describe cache miss is a
            // prerequisite for this target's handles and mounts.
            const renderers = [...new Map(snapshots.flatMap(({ snapshot }) => (
                snapshot.contributions.flatMap((contribution) => (
                    contribution.surfaces.flatMap((surface) => surface.rendererChain)
                ))
            )).map((renderer) => [
                `${renderer.pluginId}\0${renderer.definition.id}`, renderer,
            ] as const)).values()];
            const resourcePluginIds = new Set([
                request.pluginId,
                ...targetedContributions.points.flatMap((point) => point.protocols.flatMap((protocol) => (
                    protocol.contributions.map((contribution) => contribution.contributor.pluginId)
                ))),
                ...renderers.flatMap((renderer) => renderer.pluginId ? [renderer.pluginId] : []),
            ]);
            const resourceRegistry = {
                ...runtimeRegistry.contributes,
                resources: runtimeRegistry.contributes.resources.filter((resource) => (
                    resource.pluginId && resourcePluginIds.has(resource.pluginId)
                )),
                activationTargets: runtimeRegistry.contributes.activationTargets.filter((target) => resourcePluginIds.has(target.pluginId)),
            };
            const pluginExecutionOriginsByPluginId = renderers.length > 0 || resourceRegistry.resources.length > 0
                ? await resolvePluginExecutionOriginsForProjection(opts, runtimeRegistry.contributes, runtimeRegistry)
                : Object.freeze({});
            const resourceDeclarationsByPluginId: DaemonPluginUiResourceDeclarationsByPluginIdV1 = Object.fromEntries(
                [...resourcePluginIds].map((pluginId) => [pluginId, {}]),
            );
            if (resourceRegistry.resources.length > 0) {
                const { buildResourcesById } = await import('@/plugins/projection/registry/projection/v2');
                const resourcesById = buildResourcesById(resourceRegistry,
                    deriveRegistryConnectedAccountPurposeAuthorizations(resourceRegistry), pluginExecutionOriginsByPluginId);
                for (const [key, resource] of Object.entries(resourcesById)) {
                    resourceDeclarationsByPluginId[resource.pluginId]![key] = resource;
                }
            }
            if (renderers.length === 0) {
                return shareDaemonPluginUiTargetedContributionsReadResponse({ status: 'current', targetedContributions, targetedSurfaceMounts: [], resourceDeclarationsByPluginId });
            }
            const pluginUiHostRuntime = await resolveProjectionHostRuntime(opts, request);
            const modelsByRendererKey = typeof runtimeRegistry.generation === 'number'
                && renderers.some((renderer) => renderer.definition.kind === 'declarative')
                ? resolveDeclarativeProjectionModels({
                    // Models retain their declared Action/destination inputs,
                    // while unrelated renderers and Session sections are not built.
                    registry: { ...runtimeRegistry.contributes, uiRenderersV2: renderers, sessionInfoSections: [] },
                    readPluginOccurrenceId: (pluginId) => runtimeRegistry.readPluginOccurrenceId?.(pluginId) ?? null,
                    ...(runtimeRegistry.targetActionInvocations
                        ? { actionRuntime: runtimeRegistry.targetActionInvocations }
                        : {}),
                    onRendererModelUnavailable({ pluginId, rendererId, error }) {
                        logger.warn('[PLUGIN RUNTIME] Declarative renderer is unavailable: its model could not be built', {
                            pluginId, rendererId,
                            reason: projectPluginFailureText(error instanceof Error ? error : new Error(String(error))),
                        });
                    },
                })
                : Object.freeze({});
            const rendererProjection = buildPluginProjectionFamilyV2({
                registry: createResolvedContributionRegistry({
                    uiRenderersV2: renderers,
                    occurrenceIdsByPluginId: runtimeRegistry.contributes.occurrenceIdsByPluginId,
                }),
                generation: await (opts?.resolveGeneration ?? defaultResolveGeneration)(),
                pluginUiHostRuntime,
                pluginExecutionOriginsByPluginId,
            }, pluginUiProjectionFamily);
            return shareDaemonPluginUiTargetedContributionsReadResponse({
                status: 'current',
                targetedContributions,
                resourceDeclarationsByPluginId,
                targetedSurfaceMounts: [...readMountedTargetedSurfaceMountsProjection({
                    runtimeRegistry,
                    mountedTarget,
                    snapshots,
                    entriesById: rendererProjection.entriesById,
                    pluginUiHostRuntime,
                    modelsByRendererKey,
                    pluginExecutionOriginsByPluginId,
                })],
            });
        } catch (error) {
            if (error instanceof PluginError) {
                logger.warn('[PLUGIN RUNTIME] Targeted contributions are unavailable for a mounted target', {
                    pluginId: request.pluginId,
                    code: error.code,
                    reason: projectPluginFailureText(error),
                });
                return { status: 'unavailable', code: error.code };
            }
            throw error;
        }
    } finally {
        await lease.release();
    }
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Readonly<Record<string, unknown>>
        : null;
}

function findGeneratedReactNativeArtifactGraph(params: Readonly<{
    owner:
        | ResolvedGeneratedReactNativeArtifactOwner
        | ResolvedGeneratedReactNativeClientContributionArtifactOwner;
    identity: Readonly<{ artifactDigest: PluginUiArtifactDigestV1 }>;
}>): PluginUiArtifactsManifestEntryV2 | null {
    const resolved = findGeneratedReactNativeArtifactEntry({
        owner: params.owner,
        platform: undefined,
    });
    return resolved.entry?.digest === params.identity.artifactDigest ? resolved.entry : null;
}

function findGeneratedHostedWebArtifactGraph(params: Readonly<{
    owner: ResolvedGeneratedHostedWebArtifactOwner;
    identity: Readonly<{ artifactDigest: PluginUiArtifactDigestV1 }>;
}>): PluginUiArtifactsManifestEntryV2 | null {
    const resolved = findGeneratedHostedWebArtifactEntry({ owner: params.owner });
    return resolved.entry?.digest === params.identity.artifactDigest ? resolved.entry : null;
}

function artifactBytesError(
    code: Extract<DaemonPluginUiArtifactBytesReadResponse, { ok: false }>['code'],
    diagnostics: readonly string[],
): DaemonPluginUiArtifactBytesReadResponse {
    return DaemonPluginUiArtifactBytesReadResponseSchema.parse({
        ok: false,
        code,
        diagnostics,
    });
}

async function readVerifiedGeneratedPluginUiArtifactGraph(params: Readonly<{
    pluginRootPath: string | undefined;
    graph: PluginUiArtifactsManifestEntryV2;
    pluginId: string;
    contributionId: string;
    artifactKind: 'reactNativeBundle' | 'hostedWebAsset';
    diagnostics: Readonly<{
        graphInvalid: string;
        rootUnavailable: string;
        pathInvalid: string;
        fileIntegrityFailed: string;
        readFailed: string;
        entryMissing: string;
    }>;
    readArtifactFile?: (path: string) => Promise<Uint8Array>;
    signal?: AbortSignal;
}>): Promise<
    | Readonly<{
        ok: true;
        digest: PluginUiArtifactDigestV1;
        entry: Readonly<{ relativePath: string; bytes: Uint8Array; digest: PluginUiArtifactDigestV1 }>;
        files: readonly Readonly<{ relativePath: string; bytes: Uint8Array; digest: PluginUiArtifactDigestV1 }>[];
    }>
    | Readonly<{ ok: false; response: DaemonPluginUiArtifactBytesReadResponse }>
> {
    params.signal?.throwIfAborted();
    const uniqueFiles = new Set(params.graph.files.map((file) => file.relativePath));
    if (uniqueFiles.size !== params.graph.files.length || !uniqueFiles.has(params.graph.entry)) {
        return Object.freeze({
            ok: false,
            response: artifactBytesError('artifact_integrity_failed', [params.diagnostics.graphInvalid]),
        });
    }
    const pluginRootPath = params.pluginRootPath?.trim();
    if (!pluginRootPath) {
        return Object.freeze({
            ok: false,
            response: artifactBytesError('artifact_unavailable', [params.diagnostics.rootUnavailable]),
        });
    }
    const installedRoot = join(pluginRootPath, GENERATED_PLUGIN_UI_ARTIFACTS_ROOT_RELATIVE_PATH);
    type LoadedArtifactFile = Readonly<{ relativePath: string; bytes: Uint8Array; digest: PluginUiArtifactDigestV1 }>;
    type ArtifactFileLoadOutcome =
        | Readonly<{ ok: true; file: LoadedArtifactFile }>
        | Readonly<{ ok: false; response: DaemonPluginUiArtifactBytesReadResponse }>;
    const fileReader = params.readArtifactFile
        ?? ((path: string) => readFile(path, params.signal ? { signal: params.signal } : undefined));
    const settled = await Promise.allSettled(
        params.graph.files.map(async (file): Promise<ArtifactFileLoadOutcome> => {
            params.signal?.throwIfAborted();
            const resolved = await resolveContainedPluginResourcePath({
                pluginRootPath: installedRoot,
                resourcePath: file.relativePath,
            });
            params.signal?.throwIfAborted();
            if (!resolved) {
                return Object.freeze({
                    ok: false,
                    response: artifactBytesError('artifact_unavailable', [params.diagnostics.pathInvalid]),
                });
            }
            try {
                const bytes = await fileReader(resolved.absolutePath);
                params.signal?.throwIfAborted();
                const digest = bytes.byteLength === file.byteSize ? computePluginUiArtifactSha256DigestV1(bytes) : null;
                if (digest === null || digest !== file.digest) {
                    return Object.freeze({
                        ok: false,
                        response: artifactBytesError('artifact_integrity_failed', [params.diagnostics.fileIntegrityFailed]),
                    });
                }
                return Object.freeze({
                    ok: true,
                    file: Object.freeze({ relativePath: file.relativePath, bytes, digest }),
                });
            } catch (error) {
                if (params.signal?.aborted) {
                    throw error;
                }
                return Object.freeze({
                    ok: false,
                    response: artifactBytesError('artifact_read_failed', [params.diagnostics.readFailed]),
                });
            }
        }),
    );
    params.signal?.throwIfAborted();
    const loadedFiles: LoadedArtifactFile[] = [];
    for (const outcome of settled) {
        if (outcome.status === 'rejected') {
            throw outcome.reason;
        }
        if (!outcome.value.ok) {
            return outcome.value;
        }
        loadedFiles.push(outcome.value.file);
    }

    const integrity = verifyPluginUiArtifactFileSetIntegrityV1({
        files: loadedFiles,
        integrity: {
            digest: params.graph.digest,
            pluginId: params.pluginId,
            contributionId: params.contributionId,
            artifactKind: params.artifactKind,
        },
    });
    if (!integrity.ok) {
        return Object.freeze({
            ok: false,
            response: artifactBytesError('artifact_integrity_failed', [integrity.reasonCode]),
        });
    }
    const entry = loadedFiles.find((file) => file.relativePath === params.graph.entry);
    if (!entry) {
        return Object.freeze({
            ok: false,
            response: artifactBytesError('artifact_integrity_failed', [params.diagnostics.entryMissing]),
        });
    }
    return Object.freeze({
        ok: true,
        digest: integrity.digest,
        entry,
        files: Object.freeze(loadedFiles),
    });
}

type GeneratedReactNativeArtifactReadParams = Readonly<{
    registry: ResolvedContributionRegistry;
    owner:
        | ResolvedGeneratedReactNativeArtifactOwner
        | ResolvedGeneratedReactNativeClientContributionArtifactOwner;
    identity: Readonly<{ artifactDigest: PluginUiArtifactDigestV1 }>;
    readArtifactFile?: (path: string) => Promise<Uint8Array>;
    signal?: AbortSignal;
}>;

/**
 * The generated Artifact graph is the sole daemon byte authority. Selection
 * is digest-only; semantic owners retain their own admission lifecycles.
 */
async function readGeneratedReactNativeArtifactBytesByCacheIdentity(
    params: GeneratedReactNativeArtifactReadParams,
): Promise<DaemonPluginUiArtifactBytesReadResponse> {
    const graph = findGeneratedReactNativeArtifactGraph(params);
    if (!graph || graph.tier !== 'reactNative' || graph.builtWith.bundler !== 'esbuild') {
        return artifactBytesError('artifact_not_found', [
            'generated_react_native_artifact_graph_not_found',
        ]);
    }
    const loaded = await readVerifiedGeneratedPluginUiArtifactGraph({
        pluginRootPath: params.owner.pluginRootPath,
        graph,
        pluginId: params.owner.pluginId,
        contributionId: params.owner.contributionId,
        artifactKind: 'reactNativeBundle',
        diagnostics: {
            graphInvalid: 'generated_react_native_artifact_graph_invalid',
            rootUnavailable: 'generated_react_native_plugin_root_unavailable',
            pathInvalid: 'react_native_artifact_path_invalid',
            fileIntegrityFailed: 'react_native_artifact_file_integrity_failed',
            readFailed: 'react_native_artifact_read_failed',
            entryMissing: 'generated_react_native_entry_missing',
        },
        ...(params.readArtifactFile ? { readArtifactFile: params.readArtifactFile } : {}),
        ...(params.signal ? { signal: params.signal } : {}),
    });
    if (!loaded.ok) return loaded.response;
    // The success contract pins `format: 'plainJs'`, so this authority verifies
    // the claim instead of asserting it. Hermes bytecode is integrity-valid but
    // unloadable by every consumer of this path, so it is refused here rather
    // than shipped to a JS evaluator on the device.
    if (isPluginUiHermesBytecodeArtifactV1(loaded.entry.bytes)) {
        return artifactBytesError('unsupported_artifact_format', ['hermes_bytecode_unsupported']);
    }
    const files = loaded.files.map((file) => Object.freeze({
        relativePath: file.relativePath,
        digest: file.digest,
        byteSize: file.bytes.byteLength,
        bytesBase64: Buffer.from(file.bytes).toString('base64'),
    }));
    const response = {
        ok: true,
        artifactFamily: 'reactNative',
        cacheIdentity: params.identity,
        artifact: {
            artifactKind: 'reactNativeBundle',
            // This is the canonical complete-file-set digest, not an entry-byte digest.
            digest: loaded.digest,
            format: 'plainJs',
            byteSize: loaded.entry.bytes.byteLength,
        },
        files,
    };
    return DaemonPluginUiArtifactBytesReadResponseSchema.parse(response);
}

async function readGeneratedHostedWebArtifactBytesByCacheIdentity(params: Readonly<{
    owner: ResolvedGeneratedHostedWebArtifactOwner;
    identity: Readonly<{ artifactDigest: PluginUiArtifactDigestV1 }>;
    readArtifactFile?: (path: string) => Promise<Uint8Array>;
    signal?: AbortSignal;
}>): Promise<DaemonPluginUiArtifactBytesReadResponse> {
    const graph = findGeneratedHostedWebArtifactGraph(params);
    if (!graph || graph.tier !== 'hostedWeb' || graph.builtWith.staging !== 'staticDirectory') {
        return artifactBytesError('artifact_not_found', ['generated_hosted_web_artifact_graph_not_found']);
    }
    const loaded = await readVerifiedGeneratedPluginUiArtifactGraph({
        pluginRootPath: params.owner.pluginRootPath,
        graph,
        pluginId: params.owner.pluginId,
        contributionId: params.owner.contributionId,
        artifactKind: 'hostedWebAsset',
        diagnostics: {
            graphInvalid: 'generated_hosted_web_artifact_graph_invalid',
            rootUnavailable: 'generated_hosted_web_plugin_root_unavailable',
            pathInvalid: 'hosted_web_artifact_path_invalid',
            fileIntegrityFailed: 'hosted_web_artifact_file_integrity_failed',
            readFailed: 'hosted_web_artifact_read_failed',
            entryMissing: 'generated_hosted_web_entry_missing',
        },
        ...(params.readArtifactFile ? { readArtifactFile: params.readArtifactFile } : {}),
        ...(params.signal ? { signal: params.signal } : {}),
    });
    if (!loaded.ok) return loaded.response;

    return DaemonPluginUiArtifactBytesReadResponseSchema.parse({
        ok: true,
        artifactFamily: 'hostedWeb',
        cacheIdentity: params.identity,
        artifact: {
            artifactKind: 'hostedWebAsset',
            digest: loaded.digest,
            byteSize: loaded.entry.bytes.byteLength,
        },
        files: loaded.files.map((file) => Object.freeze({
            relativePath: file.relativePath,
            digest: file.digest,
            byteSize: file.bytes.byteLength,
            bytesBase64: Buffer.from(file.bytes).toString('base64'),
        })),
    });
}

async function readHostedWebArtifactBytesByCacheIdentity(params: Readonly<{
    registry: ResolvedContributionRegistry;
    identity: Readonly<{ artifactDigest: PluginUiArtifactDigestV1 }>;
    readArtifactFile?: (path: string) => Promise<Uint8Array>;
    signal?: AbortSignal;
}>): Promise<DaemonPluginUiArtifactBytesReadResponse> {
    const generatedOwner = collectResolvedGeneratedHostedWebArtifactOwners(params.registry)
        .map((owner) => ({ owner, graph: findGeneratedHostedWebArtifactGraph({ owner, identity: params.identity }) }))
        .filter((candidate) => candidate.graph !== null)
        .sort((left, right) => `${left.owner.pluginId}\u0000${left.owner.contributionId}`
            .localeCompare(`${right.owner.pluginId}\u0000${right.owner.contributionId}`))[0]?.owner ?? null;
    if (!generatedOwner) {
        return artifactBytesError('artifact_not_found', ['hosted_web_artifact_not_found']);
    }
    return await readGeneratedHostedWebArtifactBytesByCacheIdentity({
        ...params,
        owner: generatedOwner,
    });
}

/**
 * One taxonomy mapping for every live-resource call. The codes are the resource
 * owner's own; only the coarse `reason` is transport vocabulary, and an
 * unrecognized failure stays `unavailable` rather than being reported as a
 * client mistake.
 */
function readPluginUiResourceWatchFailure(error: unknown): Readonly<{
    ok: false;
    code: string;
    reason: 'invalid_payload' | 'stale_occurrence' | 'not_found' | 'unknown_subscription' | 'unavailable';
}> {
    const code = isPluginError(error) ? error.code : 'plugin_resource_unavailable';
    const reason = code === 'plugin_resource_not_found'
        ? 'not_found' as const
        : code === 'plugin_generation_stale'
            ? 'stale_occurrence' as const
            : code === 'plugin_resource_subscription_unknown'
                ? 'unknown_subscription' as const
                : code === 'plugin_resource_declaration_invalid'
                    || code === 'plugin_resource_options_invalid'
                    || code === 'plugin_resource_limit_invalid'
                    ? 'invalid_payload' as const
                    : 'unavailable' as const;
    return { ok: false, code, reason };
}

/** One verified Artifact reader for prepared transfers and host-local consumers. */
export async function readDaemonPluginUiArtifactBytes(
    raw: unknown,
    opts?: DaemonContributionRegistryProjectionRegistrationOptions,
    signal?: AbortSignal,
): Promise<DaemonPluginUiArtifactBytesReadResponse> {
    signal?.throwIfAborted();
    const request = DaemonPluginUiArtifactBytesReadRequestSchema.safeParse(raw);
    if (!request.success) {
        return artifactBytesError('invalid_request', ['plugin_ui_artifact_bytes_request_invalid']);
    }

    const lease = await acquireProjectionRuntimeRegistryLease(opts);
    try {
        signal?.throwIfAborted();
        if (request.data.artifactFamily === 'reactNative') {
            const owner = [
                ...collectResolvedGeneratedReactNativeArtifactOwners(lease.registry.contributes),
                ...collectResolvedGeneratedReactNativeClientContributionArtifactOwners(lease.registry.contributes),
            ]
                .filter(candidate => findGeneratedReactNativeArtifactGraph({ owner: candidate, identity: request.data.cacheIdentity }) !== null)
                .sort((left, right) => left.pluginId.localeCompare(right.pluginId) || left.contributionId.localeCompare(right.contributionId))[0] ?? null;
            if (!owner) {
                return artifactBytesError('artifact_not_found', ['generated_react_native_artifact_owner_not_found']);
            }
            return await readGeneratedReactNativeArtifactBytesByCacheIdentity({
                registry: lease.registry.contributes, owner, identity: request.data.cacheIdentity,
                ...(opts?.readArtifactFile ? { readArtifactFile: opts.readArtifactFile } : {}),
                ...(signal ? { signal } : {}),
            });
        }
        return await readHostedWebArtifactBytesByCacheIdentity({
            registry: lease.registry.contributes, identity: request.data.cacheIdentity,
            ...(opts?.readArtifactFile ? { readArtifactFile: opts.readArtifactFile } : {}),
            ...(signal ? { signal } : {}),
        });
    } finally {
        await lease.release();
    }
}

export function registerDaemonContributionRegistryProjectionHandler(
    rpc: RpcHandlerRegistrar,
    opts?: DaemonContributionRegistryProjectionRegistrationOptions,
): void {
    const hostResources = createDaemonHostResourceRead({
        ...(opts?.resolveHostActionExecutor ? { resolveActionExecutor: opts.resolveHostActionExecutor } : {}),
        ...(opts?.readHostResourceAccountId ? { readAccountId: opts.readHostResourceAccountId } : {}),
    });
    registerDaemonPluginCollectionCandidatePreparationHandler(rpc, {
        resolveCurrentTarget: async ({ signal }) => {
            if (signal?.aborted) return null;
            try {
                const current = await opts?.resolvePluginProjectionExecutionOriginContext?.() ?? null;
                return signal?.aborted ? null : current;
            } catch {
                return null;
            }
        },
        acquireRuntimeRegistryLease: async () => {
            const lease = await acquireProjectionRuntimeRegistryLease(opts);
            return {
                registry: lease.registry,
                release: lease.release,
            };
        },
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE, async (raw: unknown, context?: RpcHandlerContext) => {
        // Parse input for forward compatibility and to avoid accepting accidental session-scoped payloads.
        const request = DaemonContributionRegistryProjectionDescribeRequestSchema.parse(raw);
        return await timeWebLatencyPhase('pluginProjection.describe', () =>
            describeProjection(opts, request, context?.signal, context));
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_UI_TARGETED_CONTRIBUTIONS_READ, async (raw: unknown) => {
        const request = DaemonPluginUiTargetedContributionsReadRequestSchema.parse(raw);
        return await readTargetedContributions(opts, request);
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET, async (
        raw: unknown,
        context?: RpcHandlerContext,
    ) => {
        const request = DaemonPluginSettingsGetRequestSchema.parse(raw);
        await assertCurrentDaemonPluginSettingsTarget(opts, request, context?.signal);
        return await withPluginSettingsService(
            opts,
            request.pluginId,
            request.machineId,
            request.scope,
            context?.signal,
            async ({
                service,
                secrets,
                fields,
                scope,
            }) => {
                const snapshot = await readPluginSettingsSnapshot({
                    pluginId: request.pluginId,
                    service,
                    secrets,
                    fields,
                    scope,
                });
                return snapshot;
            },
        );
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_SET, async (
        raw: unknown,
        context?: RpcHandlerContext,
    ) => {
        const request = DaemonPluginSettingsSetRequestSchema.parse(raw);
        await assertCurrentDaemonPluginSettingsTarget(opts, request, context?.signal);
        return await withPluginSettingsService(
            opts,
            request.pluginId,
            request.machineId,
            request.scope,
            context?.signal,
            async ({
                service,
                secrets,
                fields,
                scope,
            }) => {
                const field = fields.find((candidate) => candidate.id === request.fieldId);
                if (!field) {
                    throw new PluginContextServiceError(
                        'PLUGIN_SETTINGS_UNKNOWN_KEY',
                        `Plugin setting '${request.fieldId}' is not declared in the manifest`,
                    );
                }
                if (isSecretSettingsField(field)) {
                    // Secret fields have one writer: the declared secret
                    // administration port (`secrets.set` / `secrets.delete`).
                    throw new PluginContextServiceError(
                        'PLUGIN_SETTINGS_SECRET_FIELD_REQUIRES_SECRET_WRITE',
                        `Plugin setting '${request.fieldId}' is a secret; write it through the plugin secret RPC`,
                    );
                }
                let status: 'applied' | 'conflict' = 'applied';
                try {
                    // The Settings service owns validation of declared values.
                    if (request.mutation.kind === 'delete') {
                        await service.reset(request.fieldId, {
                            ...(request.expectedRevision === undefined
                                ? {}
                                : { expectedRevision: request.expectedRevision }),
                        });
                    } else {
                        await service.set(request.fieldId, request.mutation.value as JsonValue, {
                            ...(request.expectedRevision === undefined
                                ? {}
                                : { expectedRevision: request.expectedRevision }),
                        });
                    }
                } catch (error) {
                    if (!isPluginSettingsRevisionConflict(error)) throw error;
                    status = 'conflict';
                }
                const snapshot = await readPluginSettingsSnapshot({
                    pluginId: request.pluginId,
                    service,
                    secrets,
                    fields,
                    scope,
                });
                return DaemonPluginSettingsSetResponseSchema.parse({ status, snapshot });
            },
        );
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_WATCH, async (
        raw: unknown,
        context?: RpcHandlerContext,
    ) => {
        const request = DaemonPluginSettingsWatchRequestSchema.parse(raw);
        await assertCurrentDaemonPluginSettingsTarget(opts, request, context?.signal);
        return await withPluginSettingsService(
            opts,
            request.pluginId,
            request.machineId,
            request.scope,
            context?.signal,
            async ({ service }) => {
                const result = await waitForDaemonPluginSettingsWatch({
                    service,
                    ...(request.knownRevision === undefined ? {} : { knownRevision: request.knownRevision }),
                    ...(context?.signal === undefined ? {} : { signal: context.signal }),
                });
                return DaemonPluginSettingsWatchResponseSchema.parse(result);
            },
        );
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_SECRET_STATUS, async (
        raw: unknown,
        context?: RpcHandlerContext,
    ) => {
        const request = DaemonPluginSecretStatusRequestSchema.parse(raw);
        await assertCurrentDaemonPluginSettingsTarget(opts, request, context?.signal);
        return await withDaemonPluginSecretAdministrationPort(
            opts,
            request.pluginId,
            context?.signal,
            async ({ port, signal }) => {
                const status = await readDaemonPluginSecretStatus({
                    pluginId: request.pluginId,
                    secretId: request.secretId,
                    ...(request.canonicalOrigin === undefined
                        ? {}
                        : { canonicalOrigin: request.canonicalOrigin }),
                    port,
                    signal,
                });
                return status;
            },
        );
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_SECRET_SET, async (
        raw: unknown,
        context?: RpcHandlerContext,
    ) => {
        const request = DaemonPluginSecretSetRequestSchema.parse(raw);
        await assertCurrentDaemonPluginSettingsTarget(opts, request, context?.signal);
        return await withDaemonPluginSecretAdministrationPort(
            opts,
            request.pluginId,
            context?.signal,
            ({ port, signal }) => mutateDaemonPluginSecret({
                ...request, port, signal, mutate: () => port.set({ ...request, signal }),
            }),
        );
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_SECRET_DELETE, async (
        raw: unknown,
        context?: RpcHandlerContext,
    ) => {
        const request = DaemonPluginSecretDeleteRequestSchema.parse(raw);
        await assertCurrentDaemonPluginSettingsTarget(opts, request, context?.signal);
        return await withDaemonPluginSecretAdministrationPort(
            opts,
            request.pluginId,
            context?.signal,
            ({ port, signal }) => mutateDaemonPluginSecret({
                ...request, port, signal, mutate: () => port.delete({ ...request, signal }),
            }),
        );
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_STORED_IMAGE_READ, async (raw: unknown, context) => {
        const request = DaemonPluginStoredImageReadRequestSchema.safeParse(raw);
        if (!request.success) return { ok: false, code: 'plugin_session_media_request_invalid' };
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            if (!isExpectedPluginOccurrenceCurrent(lease.registry, request.data.callerPluginId, request.data.expectedCallerOccurrenceId)) {
                return { ok: false, code: 'plugin_generation_stale' };
            }
            const readImage = lease.registry.readUiStoredImage;
            if (!readImage) return { ok: false, code: 'plugin_session_media_unavailable' };
            const input = { ...request.data, ...(context?.signal ? { signal: context.signal } : {}) };
            const admission = context?.machineAdmission;
            const readForRequester = async () => {
                if (!admission || isCustodianMachineAdmission(admission)) return await readImage(input);
                const custody = opts?.sessionAccountContext;
                const attribution = custody && projectRpcRequesterWorkAttribution(context, custody.serverId);
                if (!custody || !attribution) return null;
                return await custody.withSessionAccountContext(input.media.file.sessionId, async requester =>
                    requester ? await readImage({ ...input, requester: requester.bootstrap }) : null,
                    attribution, context?.signal);
            };
            const image = await readForRequester();
            if (!image) return { ok: false, code: 'plugin_session_scope_unavailable' };
            if (!isExpectedPluginOccurrenceCurrent(lease.registry, request.data.callerPluginId, request.data.expectedCallerOccurrenceId)) {
                return { ok: false, code: 'plugin_generation_stale' };
            }
            return DaemonPluginStoredImageReadResponseSchema.parse({ ok: true, image });
        } catch (error) {
            return { ok: false, code: isPluginError(error) ? error.code : 'plugin_session_media_unavailable' };
        } finally {
            await lease.release();
        }
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ, async (raw: unknown, context) => {
        let request = DaemonPluginUiResourceReadRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginUiResourceReadResponseSchema.parse({
                ok: false,
                code: 'plugin_resource_request_invalid',
                reason: 'invalid_payload',
            });
        }
        const databaseReference = !('callerPluginId' in request.data) && request.data.resource.hostRead === 'database.connection'
            ? request.data.resource : null;
        const captureReference = !('callerPluginId' in request.data) && 'resource' in request.data && request.data.resource.hostRead === 'telemetry.capture'
            ? request.data.resource : null;
        const declaredReference = databaseReference ?? captureReference;
        const requesterAccountId = declaredReference
            ? await hostResources.accountId(context, declaredReference)
            : context?.machineAdmission?.actorAccountId;
        if (!declaredReference && !('callerPluginId' in request.data)) {
            try {
                const value = await hostResources.read(request.data.resource, request.data.machineId, context);
                return DaemonPluginUiResourceReadResponseSchema.parse({ ok: true, resource: request.data.resource,
                    contentType: 'application/json', digest: value.digest, bytesBase64: value.bytes.toString('base64') });
            } catch (error) {
                if (context?.originalActionEnvelope && readDaemonHostResourceActionFailure(error)) throw error;
                return { ok: false, code: isPluginError(error) ? error.code : 'service_unavailable', reason: 'unavailable' };
            }
        }
        const refuse = (failure: Extract<ReturnType<typeof DaemonPluginUiResourceReadResponseSchema.parse>, { ok: false }>, generation?: number) => {
            if (request.success && 'callerPluginId' in request.data) {
                const declaredRequest = request.data;
                // Identity only: never include Resource bytes, contextual input or error text.
                logger.infoFile('[PLUGIN RESOURCE] Read refused', {
                    stage: 'plugin_resources.read',
                    ...(context?.transportRequestId ? { requestId: context.transportRequestId } : {}),
                    callerPluginId: declaredRequest.callerPluginId,
                    resourcePluginId: declaredRequest.resource.pluginId,
                    resourceId: declaredRequest.resource.localId,
                    expectedCallerOccurrenceId: declaredRequest.expectedCallerOccurrenceId,
                    ...(generation === undefined ? {} : { generation }),
                    code: failure.code, reason: failure.reason,
                });
            }
            return DaemonPluginUiResourceReadResponseSchema.parse(declaredReference ? projectHostResourceRefusal(failure) : failure);
        };
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            if (databaseReference) {
                const binding = bindDatabaseConnectionResource(lease.registry, databaseReference, requesterAccountId, context);
                request = { success: true, data: { machineId: request.data.machineId, ...binding } };
            }
            if (captureReference) {
                const machineId = request.data.machineId;
                const binding = bindNativeCaptureResource(lease.registry, captureReference, requesterAccountId);
                request = { success: true, data: { machineId, ...binding } };
            }
            if (!('callerPluginId' in request.data)) throw new PluginError({ code: 'plugin_resource_not_found' });
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.callerPluginId,
                request.data.expectedCallerOccurrenceId,
            )) {
                return refuse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                }, lease.registry.generation);
            }
            if (!lease.registry.readUiResource) {
                return refuse({
                    ok: false,
                    code: 'plugin_resource_service_unavailable',
                    reason: 'unavailable',
                }, lease.registry.generation);
            }
            // Caller-scoped by construction: the resource service is bound to the
            // host-stamped calling plugin, so a reference naming another plugin
            // is simply not declared for that bind.
            if (request.data.resource.pluginId !== request.data.callerPluginId) {
                return refuse({
                    ok: false,
                    code: 'plugin_resource_not_found',
                    reason: 'not_found',
                }, lease.registry.generation);
            }
            const value = await lease.registry.readUiResource({
                ...(requesterAccountId ? { requesterAccountId } : {}),
                ...(context ? { requesterContext: await projectResourceRequesterContext(
                    context, request.data.context?.kind === 'surface', opts?.resolvePluginProjectionExecutionOriginContext,
                ) } : {}),
                expectedCallerOccurrenceId: request.data.expectedCallerOccurrenceId,
                callerPluginId: request.data.callerPluginId,
                resourceId: request.data.resource.localId,
                ...(request.data.context === undefined ? {} : { context: request.data.context }),
                ...(context?.signal ? { signal: context.signal } : {}),
            });
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.callerPluginId,
                request.data.expectedCallerOccurrenceId,
            )) {
                return refuse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                }, lease.registry.generation);
            }
            return DaemonPluginUiResourceReadResponseSchema.parse({
                ok: true,
                resource: request.data.resource,
                kind: value.kind,
                contentType: value.contentType,
                digest: value.digest,
                bytesBase64: Buffer.from(value.bytes).toString('base64'),
            });
        } catch (error) {
            const code = isPluginError(error) ? error.code : 'plugin_resource_unavailable';
            const reason = code === 'plugin_resource_not_found'
                ? 'not_found'
                : code === 'plugin_generation_stale'
                    ? 'stale_occurrence'
                    : code === 'plugin_resource_declaration_invalid'
                        || code === 'plugin_resource_options_invalid'
                        || code === 'plugin_resource_limit_invalid'
                        ? 'invalid_payload'
                        : 'unavailable';
            return refuse({ ok: false, code, reason }, lease.registry.generation);
        } finally {
            await lease.release();
        }
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_UI_CAPTURE_SOURCE_READ, async (raw: unknown, context) => {
        const parsed = DaemonPluginUiCaptureSourceReadRequestSchema.safeParse(raw);
        if (!parsed.success) return { ok: false, code: 'invalid_payload' };
        const request = parsed.data;
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            if (!opts) return { ok: false, code: 'capture_source_unavailable' };
            const origin = await opts.resolvePluginProjectionExecutionOriginContext?.();
            if (!origin || origin.machineId !== request.machineId) return { ok: false, code: 'capture_source_denied' };
            if (!isExpectedPluginOccurrenceCurrent(lease.registry, request.callerPluginId, request.expectedCallerOccurrenceId)) {
                return { ok: false, code: 'plugin_occurrence_stale' };
            }
            const registry = opts.resolveCaptureRegistry?.();
            if (!registry) return { ok: false, code: 'capture_source_unavailable' };
            if (request.reference.kind === 'plugin') {
                await registerPluginCaptureSource({ runtimeRegistry: lease.registry, captureRegistry: registry, reference: request.reference.source });
            }
            context?.signal?.throwIfAborted();
            if (!isExpectedPluginOccurrenceCurrent(lease.registry, request.callerPluginId, request.expectedCallerOccurrenceId)) {
                return { ok: false, code: 'plugin_occurrence_stale' };
            }
            const described = registry.describeViewing({ pluginId: request.callerPluginId, reference: request.reference });
            if (!described.ok) return { ok: false, code: described.reasonCode };
            if (!described.source.capabilities) return { ok: false, code: 'capture_source_unavailable' };
            return DaemonPluginUiCaptureSourceReadResponseSchema.parse({ ok: true, source: {
                sourceId: described.source.sourceId, sourceOccurrenceId: described.source.sourceOccurrenceId,
                streamFamily: described.source.streamFamily, supportedCodecs: described.source.capabilities.supportedCodecs,
                requiresApproval: !described.source.plugin,
            } });
        } catch {
            return { ok: false, code: 'capture_source_unavailable' };
        } finally { await lease.release(); }
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_COMPOSER_REFERENCE_SEARCH, async (raw: unknown, context) => {
        const request = DaemonPluginComposerReferenceSearchRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginComposerReferenceSearchResponseSchema.parse({
                ok: false,
                code: 'composer_reference_request_invalid',
                reason: 'invalid_payload',
            });
        }
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.reference.pluginId,
                request.data.expectedOccurrenceId,
            )) {
                return DaemonPluginComposerReferenceSearchResponseSchema.parse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                });
            }
            const references = lease.registry.composerReferences;
            if (!references) {
                return DaemonPluginComposerReferenceSearchResponseSchema.parse({
                    ok: false,
                    code: 'composer_reference_unavailable',
                    reason: 'unavailable',
                });
            }
            const page = await references.search({
                reference: request.data.reference,
                query: request.data.query,
                trigger: request.data.trigger,
                signal: context?.signal ?? new AbortController().signal,
                ...(context ? { approvalContext: buildActionExecutorContextForRpc(context) } : {}),
            });
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.reference.pluginId,
                request.data.expectedOccurrenceId,
            )) {
                return DaemonPluginComposerReferenceSearchResponseSchema.parse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                });
            }
            return DaemonPluginComposerReferenceSearchResponseSchema.parse({
                ok: true,
                reference: request.data.reference,
                page,
            });
        } catch (error) {
            const code = readPluginActionError(error)?.code ?? 'composer_reference_unavailable';
            const reason = code === 'plugin_generation_stale'
                ? 'stale_occurrence'
                : code === 'composer_reference_not_current'
                    ? 'not_current'
                    : 'unavailable';
            return DaemonPluginComposerReferenceSearchResponseSchema.parse({ ok: false, code, reason });
        } finally {
            await lease.release();
        }
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN, async (raw: unknown, context) => {
        let request = DaemonPluginUiResourceWatchOpenRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginUiResourceWatchOpenResponseSchema.parse({
                ok: false,
                code: 'plugin_resource_request_invalid',
                reason: 'invalid_payload',
            });
        }
        const databaseReference = !('callerPluginId' in request.data) && request.data.resource.hostRead === 'database.connection'
            ? request.data.resource : null;
        const captureReference = !('callerPluginId' in request.data) && 'resource' in request.data && request.data.resource.hostRead === 'telemetry.capture'
            ? request.data.resource : null;
        const insightReference = !('callerPluginId' in request.data) && request.data.resource.hostRead === 'database.insightSource'
            ? request.data.resource : null;
        const follow = context?.followHostResource
            ? { ...context.followHostResource, signal: context.signal }
            : null;
        const selectedDeclaredReference = captureReference ?? insightReference ?? (follow ? databaseReference : null);
        const declaredReference = databaseReference ?? selectedDeclaredReference;
        const requesterAccountId = declaredReference
            ? await hostResources.accountId(context, declaredReference)
            : context?.machineAdmission?.actorAccountId;
        const refuse = (failure: ReturnType<typeof readPluginUiResourceWatchFailure>) =>
            DaemonPluginUiResourceWatchOpenResponseSchema.parse(databaseReference || captureReference
                ? projectHostResourceRefusal(failure) : failure);
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        const followWithInitialContent = follow ? {
            ...follow,
            onOpen: async (opened: Parameters<typeof follow.onOpen>[0], readInitialContent?: Parameters<typeof follow.onOpen>[1]) => {
                // The watch owns the producer across reload. Carry its admitted bytes before the digest-only acknowledgement.
                await lease.release();
                if (readInitialContent) {
                    const content = await readInitialContent();
                    follow.signal.throwIfAborted();
                    await follow.onEvent({ version: 1, subscriptionId: opened.subscriptionId, kind: 'pages', pages: [content] });
                }
                await follow.onOpen(opened);
            },
        } : null;
        try {
            if (databaseReference) {
                const binding = bindDatabaseConnectionResource(lease.registry, databaseReference, requesterAccountId, context);
                request = { success: true, data: { machineId: request.data.machineId, ...binding,
                    subscriptionId: request.data.subscriptionId } };
            }
            if (insightReference) {
                const machineId = request.data.machineId;
                const binding = await bindSelectedInsightSourceResource(lease.registry, insightReference, requesterAccountId, context);
                request = { success: true, data: { machineId, ...binding, subscriptionId: request.data.subscriptionId } };
            }
            if (captureReference) {
                const machineId = request.data.machineId;
                const binding = bindNativeCaptureResource(lease.registry, captureReference, requesterAccountId);
                request = { success: true, data: { machineId, ...binding,
                    subscriptionId: request.data.subscriptionId } };
            }
            if (!('callerPluginId' in request.data)) {
                const requestData = request.data;
                const owner = lease.registry.uiResourceWatches;
                if (!owner) throw new PluginError({ code: 'service_admission_unavailable' });
                const accountId = await hostResources.accountId(context, requestData.resource);
                const admission: Parameters<typeof owner.openHost>[0] = { accountId, subscriptionId: requestData.subscriptionId,
                    resource: requestData.resource,
                    bind: (signal, emit, retire) => hostResources.observeAdmitted(requestData.resource, requestData.machineId, context, signal, emit, retire, Boolean(follow)) };
                if (followWithInitialContent) {
                    let baseline: { subscriptionId: string; digest: string } | undefined;
                    await owner.followHost({ ...admission, ...followWithInitialContent,
                        onOpen: async (opened, readInitialContent) => {
                            baseline = opened;
                            await followWithInitialContent.onOpen(opened, readInitialContent);
                        } });
                    return DaemonPluginUiResourceWatchOpenResponseSchema.parse({ ok: true, ...baseline });
                }
                const opened = await owner.openHost(admission);
                try { await hostResources.current(context); }
                catch (error) { await owner.close({ hostAccountId: accountId, subscriptionId: requestData.subscriptionId }); throw error; }
                return DaemonPluginUiResourceWatchOpenResponseSchema.parse({ ok: true, ...opened });
            }
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.callerPluginId,
                request.data.expectedCallerOccurrenceId,
            )) {
                return refuse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                });
            }
            if (!lease.registry.openUiResourceWatch) {
                return DaemonPluginUiResourceWatchOpenResponseSchema.parse({
                    ok: false,
                    code: 'plugin_resource_service_unavailable',
                    reason: 'unavailable',
                });
            }
            // Caller-scoped by construction, exactly like the snapshot read: the
            // watch owner binds the resource service to the host-stamped calling
            // plugin, so a reference naming another plugin is not declared.
            if (!('actionRead' in request.data.resource) && ('readAuthority' in request.data.resource ? request.data.resource.readAuthority.consumer.pluginId
                : request.data.resource.pluginId) !== request.data.callerPluginId) {
                return DaemonPluginUiResourceWatchOpenResponseSchema.parse({
                    ok: false,
                    code: 'plugin_resource_not_found',
                    reason: 'not_found',
                });
            }
            const opened = 'actionRead' in request.data.resource ? await openDaemonActionReadWatch({
                registry: lease.registry, ...request.data, actionRead: request.data.resource.actionRead,
                ...(requesterAccountId ? { requesterAccountId } : {}),
                signal: context?.signal,
                execute: (actionRead, signal, observation) => executeStructuredMessageAction(actionRead, { ...context, signal }, observation),
            }) : await lease.registry.openUiResourceWatch({
                ...(requesterAccountId ? { requesterAccountId } : {}),
                ...(context ? { requesterContext: await projectResourceRequesterContext(
                    context, request.data.context?.kind === 'surface', opts?.resolvePluginProjectionExecutionOriginContext,
                ) } : {}),
                expectedCallerOccurrenceId: request.data.expectedCallerOccurrenceId,
                callerPluginId: request.data.callerPluginId,
                subscriptionId: request.data.subscriptionId,
                ...(selectedDeclaredReference ? { selectedHostResource: selectedDeclaredReference } : {}),
                ...(insightReference ? { selectedSourcePluginId: context?.localActionContext?.mountedSelectedActionInput?.carrier.result.selection.contributor.pluginId } : {}),
                ...(selectedDeclaredReference && followWithInitialContent ? { followHost: followWithInitialContent } : {}),
                ...('readAuthority' in request.data.resource ? { readAuthority: request.data.resource.readAuthority }
                    : { resourceId: request.data.resource.localId }),
                ...(request.data.context === undefined ? {} : { context: request.data.context }),
            });
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.callerPluginId,
                request.data.expectedCallerOccurrenceId,
            )) {
                return refuse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                });
            }
            return DaemonPluginUiResourceWatchOpenResponseSchema.parse({ ok: true, ...opened });
        } catch (error) {
            if (databaseReference && context?.originalActionEnvelope && isPluginError(error)) {
                const details = readDatabaseProviderReadRecoveryDetailsV1(error.code, error.details);
                if (details) throw createDaemonHostResourceActionFailure({ ok: false, errorCode: error.code, error: error.code, details });
            }
            if (!('callerPluginId' in request.data) && context?.originalActionEnvelope
                && readDaemonHostResourceActionFailure(error)) throw error;
            return refuse(readPluginUiResourceWatchFailure(error));
        } finally {
            await lease.release();
        }
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_NEXT, async (raw: unknown, context) => {
        let request = DaemonPluginUiResourceWatchNextRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginUiResourceWatchNextResponseSchema.parse({
                ok: false,
                code: 'plugin_resource_request_invalid',
                reason: 'invalid_payload',
            });
        }
        const databaseReference = !('callerPluginId' in request.data) && request.data.resource.hostRead === 'database.connection'
            ? request.data.resource : null;
        const requesterAccountId = databaseReference
            ? await hostResources.accountId(context, databaseReference)
            : context?.machineAdmission?.actorAccountId;
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            if (databaseReference) {
                const { callerPluginId, expectedCallerOccurrenceId } = bindDatabaseConnectionResource(
                    lease.registry, databaseReference, requesterAccountId, context);
                request = { success: true, data: { machineId: request.data.machineId, callerPluginId,
                    expectedCallerOccurrenceId, subscriptionId: request.data.subscriptionId,
                    ...(request.data.waitMs === undefined ? {} : { waitMs: request.data.waitMs }) } };
            }
            if ('resource' in request.data) {
                const owner = lease.registry.uiResourceWatches;
                if (!owner) throw new PluginError({ code: 'service_admission_unavailable' });
                const hostAccountId = hostResources.releaseAccountId(context);
                try {
                    if (await hostResources.accountId(context, request.data.resource) !== hostAccountId) throw new PluginError({ code: 'scope-retired' });
                    const result = await owner.next({ hostAccountId, subscriptionId: request.data.subscriptionId,
                        resource: request.data.resource,
                        ...(request.data.waitMs === undefined ? {} : { waitMs: request.data.waitMs }),
                        ...(context?.signal ? { signal: context.signal } : {}) });
                    await hostResources.current(context);
                    return DaemonPluginUiResourceWatchNextResponseSchema.parse({ ok: true, ...result });
                } catch (error) {
                    await owner.close({ hostAccountId, subscriptionId: request.data.subscriptionId,
                        resource: request.data.resource });
                    throw error;
                }
            }
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.callerPluginId,
                request.data.expectedCallerOccurrenceId,
            )) {
                return DaemonPluginUiResourceWatchNextResponseSchema.parse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                });
            }
            if (!lease.registry.pollUiResourceWatch) {
                return DaemonPluginUiResourceWatchNextResponseSchema.parse({
                    ok: false,
                    code: 'plugin_resource_service_unavailable',
                    reason: 'unavailable',
                });
            }
            const polled = await lease.registry.pollUiResourceWatch({
                ...(requesterAccountId ? { requesterAccountId } : {}),
                expectedCallerOccurrenceId: request.data.expectedCallerOccurrenceId,
                callerPluginId: request.data.callerPluginId,
                subscriptionId: request.data.subscriptionId,
                ...(request.data.waitMs === undefined ? {} : { waitMs: request.data.waitMs }),
                ...(context?.signal ? { signal: context.signal } : {}),
            });
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                request.data.callerPluginId,
                request.data.expectedCallerOccurrenceId,
            )) {
                return DaemonPluginUiResourceWatchNextResponseSchema.parse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                    reason: 'stale_occurrence',
                });
            }
            return DaemonPluginUiResourceWatchNextResponseSchema.parse(
                polled.status === 'event'
                    ? { ok: true, status: 'event', event: polled.event }
                    : { ok: true, status: 'idle' },
            );
        } catch (error) {
            return DaemonPluginUiResourceWatchNextResponseSchema.parse(
                readPluginUiResourceWatchFailure(error),
            );
        } finally {
            await lease.release();
        }
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_CLOSE, async (raw: unknown, context) => {
        let request = DaemonPluginUiResourceWatchCloseRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginUiResourceWatchCloseResponseSchema.parse({ ok: true, closed: false });
        }
        const databaseReference = !('callerPluginId' in request.data) && request.data.resource.hostRead === 'database.connection'
            ? request.data.resource : null;
        const requesterAccountId = databaseReference
            ? hostResources.releaseAccountId(context)
            : context?.machineAdmission?.actorAccountId;
        if (databaseReference) request = { success: true, data: {
            machineId: request.data.machineId, callerPluginId: databaseReference.binding.callerPluginId, subscriptionId: request.data.subscriptionId,
        } };
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            if ('resource' in request.data) {
                const owner = lease.registry.uiResourceWatches;
                const hostAccountId = hostResources.releaseAccountId(context);
                const closed = await owner?.close({ hostAccountId, subscriptionId: request.data.subscriptionId,
                    resource: request.data.resource }) ?? false;
                return DaemonPluginUiResourceWatchCloseResponseSchema.parse({ ok: true, closed });
            }
            const closed = lease.registry.closeUiResourceWatch?.({
                ...(requesterAccountId ? { requesterAccountId } : {}),
                callerPluginId: request.data.callerPluginId,
                subscriptionId: request.data.subscriptionId,
            }) === true;
            return DaemonPluginUiResourceWatchCloseResponseSchema.parse({ ok: true, closed });
        } catch {
            // Retirement is best effort: the daemon-side owner already fences a
            // subscription whose generation or plugin consumer went away.
            return DaemonPluginUiResourceWatchCloseResponseSchema.parse({ ok: true, closed: false });
        } finally {
            await lease.release();
        }
    });
    async function executeStructuredMessageAction(raw: unknown, context?: RpcHandlerContext,
        readObservation?: Parameters<typeof executeContributedAction>[0]['readObservation']) {
        const request = DaemonPluginStructuredMessageActionExecuteRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                ok: false,
                code: 'plugin_structured_message_action_request_invalid',
            });
        }
        traceExternalActionStage('action.invoke', request.data.requestId, 'contributed.request',
            context?.localActionContext?.actionRequestId ?? context?.transportRequestId);
        if (!request.data.invocation) {
            return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                ok: false, code: 'plugin_action_unavailable',
            });
        }
        const traceStage = <T>(stage: string, operation: () => T | Promise<T>) => runTracedExternalActionStage(
            'action.invoke', context?.localActionContext?.actionRequestId ?? context?.transportRequestId, stage, operation,
        );
        const lease = await traceStage('contributed.runtime_lease', () => acquireProjectionRuntimeRegistryLease(opts));
        let releaseLease = true;
        try {
            const invocation = request.data.invocation;
            // Keep the supported RPC spelling at this ingress seam. All
            // canonical Action-domain consumers receive invocationSurface.
            const invocationSurface = request.data.executionSurface;
            const resolvedAction = lease.registry.contributes.actionsById?.get(
                request.data.qualifiedActionId,
            );
            if (
                (invocation?.kind === 'hostPresentedComposer'
                    || invocation?.kind === 'hostPresentedMessage')
                && !isHostPresentedActionInvocationAvailable(resolvedAction, invocation)
            ) {
                return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                    ok: false,
                    code: 'plugin_action_unavailable',
                });
            }
            const mountedCaller = await traceStage('contributed.mounted_caller', () => deriveMountedPluginInvocationCaller({
                request: {
                    machineId: request.data.machineId,
                    invocationSurface,
                    ...(request.data.invocation ? { invocation: request.data.invocation } : {}),
                },
                registry: lease.registry,
                ...(opts?.resolveAccountPluginExecutionSelection ? {
                    resolveAccountExecutionSelection: (pluginId: string) => opts.resolveAccountPluginExecutionSelection!(pluginId, context?.signal),
                } : {}),
                resolveAdmittedPluginMaterializationRef:
                    lease.resolveAdmittedPluginMaterializationRef,
                resolveExecutionOriginContext: opts?.resolvePluginProjectionExecutionOriginContext
                    ? () => traceStage('contributed.mounted_origin', () => opts.resolvePluginProjectionExecutionOriginContext!())
                    : undefined,
            }));
            if (mountedCaller.status === 'unavailable') {
                return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                    ok: false,
                    code: 'plugin_mounted_caller_unavailable',
                });
            }
            let defaultSessionId = request.data.sessionId;
            if (request.data.resolveClientMessageContext) {
                if (resolvedAction?.definition.execution?.target !== 'client'
                    || !resolvedAction.definition.contributionSurfaces?.includes('ui')
                    || !resolvedAction.definition.placementBindings?.includes('message.menu')
                    || resolvedAction.definition.surfaces[invocationSurface] !== true
                    || (invocation?.kind === 'clientPluginAction' && (
                        mountedCaller.status !== 'available'
                        || buildQualifiedPluginContributionKey({ pluginId: invocation.clientActionBinding.pluginId,
                            localId: invocation.clientActionBinding.contributionLocalId }) !== request.data.qualifiedActionId
                    ))) {
                    return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({ ok: false, code: 'plugin_action_unavailable' });
                }
                if (!isExpectedPluginOccurrenceCurrent(lease.registry, resolvedAction.pluginId, request.data.expectedContributorOccurrenceId)) {
                    return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({ ok: false, code: 'plugin_occurrence_stale' });
                }
            }
            let messageAction: Extract<MessageActionResolutionV1, { status: 'available' }>['snapshot'] | undefined;
            const reference = request.data.messageActionReference;
            if (reference) {
                const resolveReference = async (requester: RequesterSessionRuntimeContext | null) => await opts?.resolveMessageActionReference?.({
                    reference,
                    ...(context?.signal ? { signal: context.signal } : {}),
                    ...(requester ? { requester: requester.bootstrap } : {}),
                });
                let resolution: MessageActionResolutionV1 | undefined;
                try {
                    // The Home admitted another person for this exact Session, so it opens as whom it runs for. This
                    // computer's owner can also call directly, without the Home: they read only what their Account may.
                    const admission = context?.machineAdmission;
                    resolution = opts?.sessionAccountContext && admission && !isCustodianMachineAdmission(admission)
                        ? await opts.sessionAccountContext.withSessionAccountContext(reference.sessionId, resolveReference, undefined, context?.signal)
                        : await resolveReference(null);
                } catch (error) {
                    if (!isPluginError(error)) throw error;
                    return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({ ok: false, code: error.code });
                }
                if (resolution?.status !== 'available') {
                    return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                        ok: false,
                        code: 'plugin_message_action_unavailable',
                    });
                }
                if (
                    request.data.sessionId !== undefined
                    && request.data.sessionId !== resolution.snapshot.sessionId
                ) {
                    return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                        ok: false,
                        code: 'plugin_message_action_unavailable',
                    });
                }
                defaultSessionId = resolution.snapshot.sessionId;
                messageAction = resolution.snapshot;
            }
            if (request.data.resolveClientMessageContext) {
                if (!messageAction || !resolvedAction
                    || !isExpectedPluginOccurrenceCurrent(lease.registry, resolvedAction.pluginId, request.data.expectedContributorOccurrenceId)
                    || (mountedCaller.status === 'available' && !await mountedCaller.isMountedCallerCurrent())
                    || context?.signal?.aborted) {
                    return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({ ok: false, code: 'plugin_message_action_unavailable' });
                }
                return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({ ok: true, result: messageAction });
            }
            const selectedActionInputCarrier = request.data.selectedActionInputCarrier;
            if (selectedActionInputCarrier !== undefined) {
                if (mountedCaller.status !== 'available') return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                    ok: false, code: 'plugin_selected_action_input_unavailable',
                });
                const outerAction = lease.registry.contributes.actionsById?.get(request.data.qualifiedActionId);
                const refusal = admitMountedSelectedActionInput(selectedActionInputCarrier, mountedCaller,
                    outerAction?.pluginId, lease.registry);
                if (refusal) return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({ ok: false, code: refusal });
                let mountedCallerCurrent = false;
                try {
                    mountedCallerCurrent = await mountedCaller.isMountedCallerCurrent();
                } catch {
                    // A carrier is valid only while its admitted mount can
                    // still execute on this Machine.
                }
                if (!mountedCallerCurrent) {
                    return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                        ok: false,
                        code: 'plugin_mounted_caller_unavailable',
                    });
                }
            }
            const accountClientAction = invocation.kind === 'clientPluginAction'
                && mountedCaller.status === 'available' && mountedCaller.approvalInputCustody === 'live_only';
            const relayedUiPress = accountClientAction && invocationSurface === 'ui';
            const homeAdmittedMountedCaller = mountedCaller.status === 'available'
                && (accountClientAction || invocation.kind === 'mountedPluginSurface') ? mountedCaller : undefined;
            // The Account connection carries the child of the admitted Client Action.
            // An Agent or MCP origin can only lower the transport's authority.
            const delegatedClientAction = invocation.kind === 'clientPluginAction' && mountedCaller.status === 'available'
                && isDelegatedActionRequesterV1({ surface: invocationSurface });
            const rpcApprovalContext = buildActionExecutorContextForRpc({ ...context, actionId: 'action.invoke',
                ...(defaultSessionId ? { defaultSessionId } : {}) });
            // Native action.invoke supplies this port through the Action executor. This ingress joins
            // the same contributed Action owner with the installed Account's matching and Run ports.
            const automationContext = !rpcApprovalContext.actionAutomationPort && !readObservation
                && !request.data.requiredReadOnly && resolvedAction && resolvedAction.definition.readOnly !== true && context
                ? await opts?.resolveActionAutomationContext?.(context)
                : undefined;
            const approvalContext: ActionExecutorContext = {
                ...automationContext,
                ...context?.localActionContext,
                ...rpcApprovalContext,
                // A regular Account child or mounted surface press has a Home-admitted
                // Machine receipt but no separate signed Action envelope. Its mounted
                // caller already resolved the Home of this exact installed Machine.
                ...(homeAdmittedMountedCaller && rpcApprovalContext.machineAdmission
                    && !rpcApprovalContext.callerInputAuthorization && !rpcApprovalContext.serverIdentityId
                    && !context?.localActionContext?.serverId
                    ? { serverIdentityId: homeAdmittedMountedCaller.executionServerIdentityId } : {}),
                ...(relayedUiPress && rpcApprovalContext.surface === 'rpc' ? { surface: 'ui' as const } : {}),
                ...(delegatedClientAction ? { surface: invocationSurface, authority: 'account_automation' as const } : {}),
                ...(context?.machineAdmission ? { runtimeAccountId: context.machineAdmission.actorAccountId } : {}),
                ...(context && opts?.createFileDownloadPublisher ? { prepareFileDownload: opts.createFileDownloadPublisher(context) } : {}),
                ...(context && opts?.createFileUploadReceiver && request.data.fileUploadSourceId && mountedCaller.status === 'available'
                    && (invocation.kind === 'mountedPluginSurface' || accountClientAction)
                    ? { receiveFileUpload: opts.createFileUploadReceiver(context, request.data.fileUploadSourceId) } : {}),
                ...(context?.localActionContext?.actionRequestId ?? context?.transportRequestId
                    ? { actionRequestId: context?.localActionContext?.actionRequestId ?? context?.transportRequestId } : {}),
            };
            const reviewedContext: ActionExecutorContext = { ...approvalContext, surface: invocationSurface };
            const nativeReview = request.data.presentUserIntent === 'confirmed' && resolvedAction
                && (invocationSurface === 'ui' || invocationSurface === 'voice')
                && (isPresentUserHostInvocation(reviewedContext)
                    || isHomeAdmittedPresentUserHostInvocation(reviewedContext, 'action.invoke'))
                ? resolvedAction : null;
            // The mount identifies the UI caller. The Action executor admits the Machine target occurrence separately.
            const admittedApprovalContext = nativeReview && invocationSurface === 'ui'
                && invocation.kind === 'mountedPluginSurface' && mountedCaller.status === 'available'
                && mountedCaller.caller.pluginId === nativeReview.pluginId
                ? reviewedContext : approvalContext;
            const attempt = await traceStage('contributed.execute', () => executeContributedAction({
                daemonHoldsApprovalWaiter: true,
                runtimeRegistry: lease.registry,
                ...(readObservation ? { readObservation } : {}),
                actionId: request.data.qualifiedActionId,
                ...(readObservation || request.data.requiredReadOnly ? { requiredReadOnly: true as const } : {}),
                ...(request.data.input === undefined ? {} : { input: request.data.input }),
                expectedContributorOccurrenceId: request.data.expectedContributorOccurrenceId,
                approvalContext: admittedApprovalContext,
                // This internal press marker selects the child's UI policy only
                // with verified person authority. Settled child consent still
                // comes exclusively from the reviewed-child port below.
                ...(relayedUiPress ? { presentUserIntent: 'confirmed' as const } : {}),
                ...(nativeReview ? { reviewedChild: createHostReviewedChildPortV1({
                        actionId: 'action.invoke', context: admittedApprovalContext, reviewAdmitted: true,
                        input: { action: { pluginId: nativeReview.pluginId, localId: nativeReview.definition.id },
                            ...(request.data.input === undefined ? {} : { input: request.data.input }),
                            expectedContributorOccurrenceId: request.data.expectedContributorOccurrenceId },
                    }) } : {}),
                // A finite native Account caller cannot publish a live-only child
                // approval to its caller while this RPC is awaiting that decision.
                requestCurrentIntent: createPresentUserCurrentIntent(
                    invocationSurface === 'cli' && accountClientAction
                        ? undefined : opts?.requestCurrentIntent),
                context: {
                    ...(opts?.observePluginExecution ? { observePluginExecution: opts.observePluginExecution } : {}),
                    ...(context ? { operationRpcContext: context } : {}),
                    ...(request.data.requestId ? { operationRequestId: request.data.requestId } : {}),
                    // Keep the physical origin for confirmation. Only an admitted
                    // client/Account Action grants nested plugin-surface semantics;
                    // an ordinary mounted UI press does not.
                    surface: invocationSurface,
                    invocationSurface,
                    ...(mountedCaller.status === 'available' && invocation?.kind === 'clientPluginAction'
                        ? { admittedPluginActionSurface: 'plugin' as const } : {}),
                    // This ingress already admitted the present user's mounted or host-presented intent.
                    initiatingActionCaller: { kind: 'host' },
                    ...(mountedCaller.status === 'available'
                        ? {
                            caller: mountedCaller.caller,
                            isMountedCallerCurrent: mountedCaller.isMountedCallerCurrent,
                            ...(mountedCaller.approvalInputCustody
                                ? { approvalInputCustody: mountedCaller.approvalInputCustody }
                                : {}),
                        }
                        : {}),
                    ...(selectedActionInputCarrier
                        ? { selectedActionInputCarrier }
                        : {}),
                    ...(defaultSessionId ? { defaultSessionId } : {}),
                    ...(messageAction ? { messageAction } : {}),
                    ...(context?.signal
                        ? { signal: context.signal }
                        : {}),
                    ...(context?.localActionContext?.operationProgress
                        ? { operationProgress: context.localActionContext.operationProgress }
                        : {}),
                },
            }));
            if (!attempt.matched) {
                return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                    ok: false,
                    code: 'plugin_action_unavailable',
                });
            }
            if (attempt.result.ok && attempt.result.deferredApprovalArtifactId !== undefined) {
                return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({ ok: true, result: attempt.result.result });
            }
            if (attempt.result.ok) {
                return DaemonPluginStructuredMessageActionExecuteResponseSchema.parse({
                    ok: true,
                    result: attempt.result.result,
                });
            }
            return projectStructuredMessageActionFailure(attempt.result);
        } finally {
            if (releaseLease) await lease.release();
        }
    }
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE, executeStructuredMessageAction);
    // Action schemas are not in the describe projection; a reader fetches one
    // Action's declared schemas here, for the exact occurrence it projected.
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_ACTION_SCHEMAS_READ, async (raw: unknown) => {
        const request = DaemonPluginActionSchemasReadRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginActionSchemasReadResponseSchema.parse({
                ok: false,
                code: 'plugin_action_schemas_request_invalid',
            });
        }
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            const action = lease.registry.contributes.actionsById?.get(request.data.qualifiedActionId);
            if (!action?.pluginId) {
                return DaemonPluginActionSchemasReadResponseSchema.parse({
                    ok: false,
                    code: 'plugin_action_schemas_unavailable',
                });
            }
            if (!isExpectedPluginOccurrenceCurrent(lease.registry, action.pluginId, request.data.expectedOccurrenceId)) {
                return DaemonPluginActionSchemasReadResponseSchema.parse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                });
            }
            return DaemonPluginActionSchemasReadResponseSchema.parse({
                ok: true,
                ...(action.definition.inputSchema === undefined
                    ? {}
                    : { inputSchema: action.definition.inputSchema }),
                ...(action.definition.outputSchema === undefined
                    ? {}
                    : { outputSchema: action.definition.outputSchema }),
            });
        } finally {
            await lease.release();
        }
    });
    rpc.registerHandler(RPC_METHODS.DAEMON_PLUGIN_ACTION_FORM_CONNECTED_ACCOUNT_OPTIONS_RESOLVE, async (raw: unknown, context) => {
        const request = DaemonPluginActionFormConnectedAccountOptionsResolveRequestSchema.safeParse(raw);
        if (!request.success) {
            return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                ok: false,
                code: 'plugin_action_form_connected_account_options_request_invalid',
            });
        }
        const lease = await acquireProjectionRuntimeRegistryLease(opts);
        try {
            const resolveOptionalAccess = (pluginId: string) => (
                lease.registry.resolveOptionalAccess?.(pluginId) ?? Object.freeze([])
            );
            const authorization = resolveRegistryConnectedAccountActionFormPurposeAuthorization({
                registry: lease.registry.contributes,
                qualifiedActionId: request.data.qualifiedActionId,
                fieldPath: request.data.fieldPath,
                resolveOptionalAccess,
            });
            if (!authorization) {
                return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                    ok: false,
                    code: 'plugin_action_form_connected_account_options_unavailable',
                });
            }
            if (!isExpectedPluginOccurrenceCurrent(
                lease.registry,
                authorization.action.pluginId,
                request.data.expectedOccurrenceId,
            )) {
                return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                });
            }
            if (!isCurrentConnectedAccountActionFormTarget(
                    lease.registry,
                    authorization.action,
                )) {
                return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                    ok: false,
                    code: 'plugin_action_form_connected_account_options_unavailable',
                });
            }
            let runtime: Pick<DaemonConnectedAccountPurposeBindingRuntime, 'listActionFormConnectedAccountOptions'> | null;
            try {
                runtime = opts?.resolveConnectedAccountPurposeBindingRuntime?.() ?? null;
            } catch {
                runtime = null;
            }
            if (!runtime) {
                return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                    ok: false,
                    code: 'plugin_action_form_connected_account_options_unavailable',
                });
            }
            const options = await runtime.listActionFormConnectedAccountOptions({
                purpose: authorization.purpose,
                serviceRefs: authorization.serviceRefs,
                ...(authorization.nativeServicePath ? { nativeServicePath: authorization.nativeServicePath } : {}),
                signal: context?.signal ?? new AbortController().signal,
            });
            const currentAuthorization = resolveRegistryConnectedAccountActionFormPurposeAuthorization({
                registry: lease.registry.contributes,
                qualifiedActionId: request.data.qualifiedActionId,
                fieldPath: request.data.fieldPath,
                resolveOptionalAccess,
            });
            if (
                !currentAuthorization
                || currentAuthorization.action.pluginId !== authorization.action.pluginId
                || currentAuthorization.action.localId !== authorization.action.localId
                || currentAuthorization.purpose.purpose !== authorization.purpose.purpose
                || currentAuthorization.nativeServicePath !== authorization.nativeServicePath
                || !sameConnectedAccountServiceRefs(
                    currentAuthorization.serviceRefs,
                    authorization.serviceRefs,
                )
                || !isExpectedPluginOccurrenceCurrent(
                    lease.registry,
                    currentAuthorization.action.pluginId,
                    request.data.expectedOccurrenceId,
                )
                || !isCurrentConnectedAccountActionFormTarget(
                    lease.registry,
                    currentAuthorization.action,
                )
            ) {
                return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                    ok: false,
                    code: 'plugin_occurrence_stale',
                });
            }
            const inputSchema = lease.registry.contributes.actionsById?.get(request.data.qualifiedActionId)?.definition.inputSchema;
            const referencePath = ['$defs', 'actionInput'];
            let referenceRoot: typeof inputSchema;
            const compileField = (fieldPath: string) => {
                if (!inputSchema) return null;
                const leaves = resolveDeclaredInputLeaves(inputSchema, fieldPath, 'conditional-field');
                if (!leaves) return null;
                // A field's references still resolve against the complete Action declaration.
                return compilePluginJsonSchema({
                    $defs: { actionInput: referenceRoot ??= embedProtocolJsonSchema(inputSchema, referencePath) },
                    anyOf: leaves.map(leaf => embedProtocolJsonSchema(leaf, referencePath)),
                });
            };
            const credentialField = options.some(option => !('nativeServicePath' in option))
                ? compileField(request.data.fieldPath) : null;
            const nativeField = currentAuthorization.nativeServicePath && options.some(option => 'nativeServicePath' in option)
                ? compileField(currentAuthorization.nativeServicePath) : null;
            const eventSourceCredential = lease.registry.contributes.automationEligibleEvents?.some(({ event, setupAction }) =>
                setupAction.id === request.data.qualifiedActionId
                && setupAction.occurrenceId === request.data.expectedOccurrenceId
                && event.automation.source.connectedAccountPurposeBindings?.some(binding =>
                    binding.purpose === currentAuthorization.purpose.purpose));
            return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                ok: true,
                options: options.filter(option => {
                    // Retained Event watchers can redeem brokered Team resources.
                    if (eventSourceCredential && 'selection' in option.value && option.value.selection.deliveryMode === 'direct') {
                        return false;
                    }
                    const validate = 'nativeServicePath' in option
                        ? (option.nativeServicePath === currentAuthorization.nativeServicePath ? nativeField : null)
                        : credentialField;
                    return validate !== null && isValidPluginJsonSchemaValue(validate, option.value);
                }),
                ...(currentAuthorization.serviceRefs.length === 1 ? { service: currentAuthorization.serviceRefs[0] } : {}),
            });
        } catch (error) {
            return DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({
                ok: false,
                code: isPluginError(error)
                    ? error.code
                    : 'plugin_action_form_connected_account_options_unavailable',
            });
        } finally {
            await lease.release();
        }
    });
}
