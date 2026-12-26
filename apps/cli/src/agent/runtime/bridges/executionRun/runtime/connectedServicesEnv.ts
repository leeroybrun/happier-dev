import { REQUESTER_AGENT_HOME_UNAVAILABLE_MESSAGE } from '@/session/shared/spawnSessionContract';
import { CONNECTED_SERVICE_BINDING_UNSUPPORTED, type SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type { ConnectedServiceBindingSelectionV2, ConnectedServiceBindingsV2 } from '@happier-dev/protocol';
import { ConnectedServiceBindingsV2Schema } from '@happier-dev/protocol/connect/connected-service-bindings';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams/credentials/resourceV1';
import type { ConnectedServicesDefaultUnavailableDetailsV1, ConnectedServiceUxDiagnosticV1 } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';

import {
    releaseExecutionRunConnectedServices,
    requestExecutionRunConnectedServicesMaterialization,
    recoverExecutionRunConnectedServicesRejectedStart,
    requestExecutionRunConnectedServiceRuntimeAuthRefresh,
    recoverExecutionRunConnectedServiceRuntimeFailure,
    completeExecutionRunConnectedServiceRuntimeTurn,
} from '@/daemon/controlClient';
import { readStoredCredentials, type StoredCredentials } from '@/persistence';
import {
    ConnectedServicesDefaultUnavailableError,
    createCredentialsSpawnConnectedServicesTeamResourceCatalogResolver,
    readSpawnConnectedAccountServiceIds,
    readTeamModelPurposeCatalogWarning,
    resolveSessionSpawnConnectedServicesDefaultsPayload,
} from '@/session/services/spawnConnectedServicesDefaults';
import type { SavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { readDeclaredCatalogConnectedAccountServiceIds } from '@/agent/catalog/registry';
import type { AgentCatalogEntry } from '@/agent/catalog/types';
import type { AgentSpawnPurposeContributions } from '@/daemon/connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { logger } from '@/ui/logger';
import { CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES, type ExecutionRunConnectedServicesRegistrationV1 } from '@/daemon/connectedServices/runs/materializeContract';
import { readConnectedServiceChildMemberLogContextFromEnv } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import type { ConnectedServiceRuntimeFailureClassification } from '@/daemon/connectedServices/runtimeAuth/types';
import { createExecutionRunCodedError } from '../errors';
import { registerSessionTranscriptSecret } from '@/api/session/client/transport/transcriptSecretRedaction';
import type { RuntimeAuthRefreshViaDaemon } from '@/plugins/runtime/context/runtimeAuthRefresh';
import type { CreateCliExecutionRunBackendParams } from '@/agent/runtime/registry/engineRegistryTypes';

/**
 * Generic (provider-agnostic) connected-services env resolution for execution-run backends.
 *
 * Execution runs spawn their backend inside the Session runner or, when detached, the daemon,
 * so connected-service auth does not pass through Session spawn. This helper — the ONE attach point for
 * run CS env — asks the daemon over the scoped run-materialize control bridge and returns the
 * materialized env (e.g. CODEX_HOME) to merge into the run's isolation bundle BEFORE the
 * per-backend launch. Provider env keys come entirely from the daemon-side provider-owned
 * materializers; no provider branching happens here.
 *
 * Selection resolution (QA2-F02): an explicit per-target selection wins; otherwise the run
 * defaults through `resolveSessionSpawnConnectedServicesDefaultsPayload` — the SAME owner session
 * spawn uses (fresh, bounded blocking settings bootstrap). The runner's in-process settings
 * snapshot is NOT consulted: it is a second, potentially stale settings surface whose
 * empty/partial state silently killed defaulting on a live run. One defaulting owner, one
 * settings path. Explicit `null` = run native, no defaulting.
 *
 * Observability (QA2-F03): every run start emits exactly one info-level decision line —
 * materialized (env key NAMES + selection source), proceeding native, or a fail-closed warn.
 * Env VALUES and tokens never appear in logs (pinned by test).
 *
 * Fail-closed: when a connected selection exists but the daemon cannot resolve + materialize it,
 * this THROWS a typed error — the run must never silently start on the runner's inherited
 * (potentially wrong) account.
 */

export class ExecutionRunConnectedServicesError extends Error {
    readonly code: 'execution_run_connected_services_failed' | 'AGENT_RESUME_PROVIDER_STATE_MISSING';
    readonly errorCode: string;
    readonly executionRunErrorCode: string;

    readonly details?: Readonly<{ failureCause: NonNullable<SessionRuntimeIssueV1["failureCause"]> }>;

    constructor(message: string, errorCode?: string, readonly uxDiagnostic?: ConnectedServiceUxDiagnosticV1, failureCause?: SessionRuntimeIssueV1["failureCause"]) {
        super(message);
        this.name = 'ExecutionRunConnectedServicesError';
        this.errorCode = errorCode ?? 'connected_service_run_materialization_failed';
        this.code = this.errorCode === CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.resumeUnavailable
            ? 'AGENT_RESUME_PROVIDER_STATE_MISSING' : 'execution_run_connected_services_failed';
        this.executionRunErrorCode = failureCause?.code ?? uxDiagnostic?.code ?? this.errorCode;
        if (failureCause) this.details = { failureCause };
    }
}

type ResolveSessionSpawnDefaults = (params: Readonly<{
    agentId: string;
    catalogEntry: AgentCatalogEntry | null;
    contributions?: AgentSpawnPurposeContributions;
    credentials: StoredCredentials;
    operationContext?: SavedSecretOperationContextV1;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    onConnectedServicesDefaultWarning?: (warning: ConnectedServicesDefaultUnavailableDetailsV1) => void;
    signal?: AbortSignal;
}>) => Promise<Readonly<{ connectedServices: ConnectedServiceBindingsV2 }> | null>;

type MaterializationDeps = Readonly<{
    requestMaterialization: typeof requestExecutionRunConnectedServicesMaterialization;
    release: typeof releaseExecutionRunConnectedServices;
    readCredentials: () => Promise<StoredCredentials | null>;
    resolveSessionSpawnDefaults: ResolveSessionSpawnDefaults;
    runnerPid: number;
    recoverRejectedStart?: typeof recoverExecutionRunConnectedServicesRejectedStart;
    refreshRuntimeAuth?: typeof requestExecutionRunConnectedServiceRuntimeAuthRefresh;
    recoverRuntimeFailure?: typeof recoverExecutionRunConnectedServiceRuntimeFailure;
    completeRuntimeTurn?: typeof completeExecutionRunConnectedServiceRuntimeTurn;
}>;

export type ResolvedExecutionRunConnectedServicesEnv = Readonly<{
    env: Readonly<Record<string, string>>;
    producedConnectedAccountPurposes?: readonly string[];
    unsetEnvKeys?: readonly string[];
    connectedServicesBindings: unknown;
    registration: ExecutionRunConnectedServicesRegistrationV1;
    cleanup: () => Promise<void>;
    recoverRejectedStart: (classification: ConnectedServiceRuntimeFailureClassification) => Promise<boolean>;
    refreshRuntimeAuth: RuntimeAuthRefreshViaDaemon;
    recoverRuntimeFailure: (input: Parameters<NonNullable<CreateCliExecutionRunBackendParams['prepareRuntimeFailureRecovery']>>[0]) => ReturnType<typeof recoverExecutionRunConnectedServiceRuntimeFailure>;
    rematerializeForRecovery: (nativeResumeId: string) => Promise<ResolvedExecutionRunConnectedServicesEnv>;
    completeRuntimeTurn: () => Promise<void>;
}>;

export type ResolvedExecutionRunConnectedServicesSelection = Readonly<{
    bindings: ConnectedServiceBindingsV2;
    source: 'explicit' | 'session_default';
    hadCredentials: boolean | null;
}>;

export function hasConnectedExecutionRunBinding(bindings: ConnectedServiceBindingsV2): boolean {
    return Object.values(bindings.bindingsByServiceId)
        .some((binding) => binding.source === 'connected' || binding.source === 'team_resource');
}

function defaultDeps(): MaterializationDeps {
    return {
        requestMaterialization: requestExecutionRunConnectedServicesMaterialization,
        release: releaseExecutionRunConnectedServices,
        readCredentials: async () => await readStoredCredentials(),
        resolveSessionSpawnDefaults: async (params) => {
            const resolveTeamCredentialResourceCatalog =
                createCredentialsSpawnConnectedServicesTeamResourceCatalogResolver(params.credentials);
            return await resolveSessionSpawnConnectedServicesDefaultsPayload({
                ...params,
                ...(resolveTeamCredentialResourceCatalog ? { resolveTeamCredentialResourceCatalog } : {}),
            });
        },
        runnerPid: process.pid,
        recoverRejectedStart: async (request) => await recoverExecutionRunConnectedServicesRejectedStart(request),
        refreshRuntimeAuth: requestExecutionRunConnectedServiceRuntimeAuthRefresh,
        recoverRuntimeFailure: recoverExecutionRunConnectedServiceRuntimeFailure,
        completeRuntimeTurn: completeExecutionRunConnectedServiceRuntimeTurn,
    };
}

/**
 * Resolves the one canonical explicit/default selection without materializing it.
 * Provider authorization consumes this phase first so its declared auth-isolation
 * policy can suppress competing native bindings before any credential side effect.
 */
export async function resolveExecutionRunConnectedServicesSelection(params: Readonly<{
    runId?: string;
    backendId: string;
    backendSourceKind: 'built_in' | 'configured' | (string & {});
    agentCatalogEntry: AgentCatalogEntry | null;
    contributions?: AgentSpawnPurposeContributions;
    connectedServices?: ConnectedServiceBindingsV2 | null;
    connectedServicesDefaultServiceIds?: readonly string[];
    launchAuthority: import('../requesterScope').ExecutionRunLaunchAuthority;
    teamCredentialModel?: TeamCredentialProviderModelSelectionV1;
    operationContext?: SavedSecretOperationContextV1;
    onConnectedServicesDefaultWarning?: (warning: ConnectedServicesDefaultUnavailableDetailsV1) => void;
    signal?: AbortSignal;
    deps?: Pick<MaterializationDeps, 'readCredentials' | 'resolveSessionSpawnDefaults'>;
}>): Promise<ResolvedExecutionRunConnectedServicesSelection | null> {
    const backendId = params.backendId.trim();
    const declaredServiceIds = readSpawnConnectedAccountServiceIds(backendId, params.agentCatalogEntry, params.contributions);
    const supportsCatalogConnectedServices = declaredServiceIds.length > 0;
    const deps = params.deps ?? defaultDeps();

    if (params.connectedServices === null) return null;

    const explicitBindingsByServiceId: Record<string, ConnectedServiceBindingSelectionV2> =
        params.connectedServices !== undefined
            ? { ...params.connectedServices.bindingsByServiceId }
            : {};
    const unsupported = Object.entries(explicitBindingsByServiceId).find(([serviceId, binding]) =>
        (binding.source === 'connected' || binding.source === 'team_resource')
        && !declaredServiceIds.includes(serviceId));
    if (unsupported) {
        const [serviceId] = unsupported;
        const code = CONNECTED_SERVICE_BINDING_UNSUPPORTED;
        const message = `Backend '${backendId}' does not support Connected Service '${serviceId}'. Remove that binding or select a backend that supports it.`;
        logger.warn('[EXECUTION RUN] Connected Services selection refused', {
            code, stage: 'connected_services_selection', runId: params.runId,
        });
        throw new ExecutionRunConnectedServicesError(message, code, undefined, {
            code, phase: 'client_start', failureReason: 'session_configuration_invalid',
            retryable: false, providerErrorMessage: message,
        });
    }
    const hadExplicit = Object.keys(explicitBindingsByServiceId).length > 0;
    const defaultServiceIdsToResolve = (params.connectedServicesDefaultServiceIds ?? []).filter(
        (serviceId) => !Object.prototype.hasOwnProperty.call(explicitBindingsByServiceId, serviceId),
    );

    if (defaultServiceIdsToResolve.some(serviceId => !declaredServiceIds.includes(serviceId))) {
        throw new ExecutionRunConnectedServicesError(
            `Connected services selection is not supported for backend '${backendId}'`,
        );
    }
    const namedDefaults = defaultServiceIdsToResolve.length > 0;
    if (!namedDefaults && params.connectedServices !== undefined) {
        return hasConnectedExecutionRunBinding(params.connectedServices)
            ? { bindings: params.connectedServices, source: 'explicit', hadCredentials: null }
            : null;
    }
    if (!supportsCatalogConnectedServices) return null;

    // Only the installed Account's own Run may read its stored credentials.
    const credentials = params.operationContext?.credentials
        ?? (!params.teamCredentialModel && params.launchAuthority === 'installed_account' ? await deps.readCredentials() : null);
    let resolvedDefaults: Awaited<ReturnType<ResolveSessionSpawnDefaults>> = null;
    try {
        if (credentials) {
            resolvedDefaults = await deps.resolveSessionSpawnDefaults({
                agentId: backendId,
                catalogEntry: params.agentCatalogEntry,
                contributions: params.contributions,
                credentials,
                ...(params.operationContext ? { operationContext: params.operationContext } : {}),
                ...(!namedDefaults && params.teamCredentialModel ? {
                    teamCredentialModel: params.teamCredentialModel,
                    onConnectedServicesDefaultWarning: params.onConnectedServicesDefaultWarning,
                } : {}),
                signal: params.signal,
            });
        } else if (params.teamCredentialModel) {
            throw new ConnectedServicesDefaultUnavailableError(
                'connected_account_purpose_catalog_unavailable', 'purpose_binding', 'authority-not-confirmed',
            );
        }
    } catch (error) {
        if (namedDefaults) throw error;
        const catalogWarning = readTeamModelPurposeCatalogWarning(error, params.teamCredentialModel, params.signal);
        if (!catalogWarning) throw error;
        params.onConnectedServicesDefaultWarning?.(catalogWarning);
    }

    if (!namedDefaults) {
        return resolvedDefaults && hasConnectedExecutionRunBinding(resolvedDefaults.connectedServices)
            ? { bindings: resolvedDefaults.connectedServices, source: 'session_default', hadCredentials: true }
            : null;
    }
    const merged = { ...explicitBindingsByServiceId };
    for (const serviceId of defaultServiceIdsToResolve) {
        const binding = resolvedDefaults?.connectedServices.bindingsByServiceId[serviceId];
        if (!binding || binding.source === 'native') {
            throw new ExecutionRunConnectedServicesError(
                `No stored connected-service default for '${serviceId}' on backend '${backendId}'`,
            );
        }
        merged[serviceId] = binding;
    }
    const bindings = ConnectedServiceBindingsV2Schema.parse({ v: 2, bindingsByServiceId: merged });
    return {
        bindings, source: hadExplicit ? 'explicit' : 'session_default', hadCredentials: credentials !== null,
    };
}

export async function resolveExecutionRunConnectedServicesEnv(params: Readonly<{
    signal?: AbortSignal;
    runId: string;
    controllerOccurrenceId?: string;
    backendId: string;
    backendSourceKind: 'built_in' | 'configured' | (string & {});
    agentCatalogEntry: AgentCatalogEntry | null;
    contributions?: AgentSpawnPurposeContributions;
    connectedServices?: ConnectedServiceBindingsV2 | null;
    /**
     * Bare per-service default tokens (RO-F5): serviceIds asking for their STORED account default,
     * threaded from the run-start request alongside `connectedServices`. Each is resolved to a concrete
     * binding here and merged UNDER any explicit pin (explicit wins; the grammar rejects same-service
     * duplicates pre-resolution). A named default with no stored connected default fails CLOSED — never
     * silently native/ambient. On resume this stays empty: the persisted selection is already concrete.
     */
    connectedServicesDefaultServiceIds?: readonly string[];
    resolvedSelection?: ResolvedExecutionRunConnectedServicesSelection | null;
    launchAuthority: import('../requesterScope').ExecutionRunLaunchAuthority;
    cwd: string;
    modelId?: string;
    deps?: MaterializationDeps;
    recovery?: Readonly<{ activationId: string; nativeResumeId: string }>;
}>): Promise<ResolvedExecutionRunConnectedServicesEnv | null> {
    params.signal?.throwIfAborted();
    const backendId = params.backendId.trim();
    const supportsCatalogConnectedServices =
        readDeclaredCatalogConnectedAccountServiceIds(params.agentCatalogEntry).length > 0;
    const deps = params.deps ?? defaultDeps();

    if (params.connectedServices === null && params.resolvedSelection === undefined) return null;

    const selection = params.resolvedSelection !== undefined
        ? params.resolvedSelection
        : await resolveExecutionRunConnectedServicesSelection({
            runId: params.runId,
            backendId,
            backendSourceKind: params.backendSourceKind,
            agentCatalogEntry: params.agentCatalogEntry,
            contributions: params.contributions,
            launchAuthority: params.launchAuthority,
            signal: params.signal,
            ...(params.connectedServices !== undefined
                ? { connectedServices: params.connectedServices }
                : {}),
            ...(params.connectedServicesDefaultServiceIds
                ? {
                    connectedServicesDefaultServiceIds:
                        params.connectedServicesDefaultServiceIds,
                }
                : {}),
            deps,
        });

    if (!selection) {
        if (supportsCatalogConnectedServices && params.connectedServices === undefined) {
            // QA2-F03: the one decision line for the native path — a run silently starting on the
            // runner-inherited account must always be diagnosable from the log.
            logger.info('[EXECUTION RUN] connected services: no selection resolved; proceeding native', {
                runId: params.runId,
                agentId: backendId,
                reason: 'no_connected_selection',
            });
        }
        return null;
    }

    params.signal?.throwIfAborted();
    const response = await deps.requestMaterialization({
        runId: params.runId,
        runnerPid: deps.runnerPid,
        ...(params.controllerOccurrenceId ? { controllerOccurrenceId: params.controllerOccurrenceId } : {}),
        agentId: backendId,
        connectedServices: selection.bindings,
        cwd: params.cwd,
        ...(params.modelId ? { modelId: params.modelId } : {}),
        ...(params.recovery ? { recovery: params.recovery } : {}),
    }, { signal: params.signal });

    if (!response || response.ok !== true || !('result' in response) || !response.result) {
        params.signal?.throwIfAborted();
        const errorMessage =
            (response && 'errorMessage' in response && typeof response.errorMessage === 'string' && response.errorMessage)
            || (response && 'error' in response && typeof response.error === 'string' && response.error)
            || 'Connected services materialization failed for execution run';
        const errorCode = response && 'errorCode' in response && typeof response.errorCode === 'string'
            ? response.errorCode
            : undefined;
        // QA2-F03: fail-closed decision line (no secrets; error text is the bridge's own message).
        logger.warn('[EXECUTION RUN] connected services: materialization FAILED; failing run start closed', {
            runId: params.runId,
            agentId: backendId,
            source: selection.source,
            ...(errorCode ? { errorCode } : {}),
        });
        throw new ExecutionRunConnectedServicesError(errorMessage, errorCode,
            response && 'uxDiagnostic' in response ? response.uxDiagnostic : undefined,
            response && 'failureCause' in response ? response.failureCause : undefined);
    }

    // The credential collector's secret set for these materializations: kept out of what this Run's
    // Agent writes, in the Run's own scope (a detached Run's in the daemon, else the hosted Session's).
    const releaseTranscriptSecrets = (response.result.secretValues ?? []).map(registerSessionTranscriptSecret);
    let cleanupPromise: Promise<void> | null = null;
    const cleanup = async (): Promise<void> => {
        if (cleanupPromise) return await cleanupPromise;
        const attempt = (async () => {
            for (const releaseSecret of releaseTranscriptSecrets) releaseSecret();
            const result = await deps.release({
                runId: params.runId,
                runnerPid: deps.runnerPid,
                activationId: response.result.activationId,
            });
            if (result.ok !== true) {
                throw new ExecutionRunConnectedServicesError(
                    result.error ?? 'Execution-run connected-services cleanup did not complete',
                    result.errorCode ?? 'connected_service_run_cleanup_unavailable',
                );
            }
        })();
        cleanupPromise = attempt;
        try {
            await attempt;
        } catch (error) {
            if (cleanupPromise === attempt) cleanupPromise = null;
            throw error;
        }
    };

    if (params.signal?.aborted) {
        await cleanup();
        params.signal.throwIfAborted();
    }
    // Env key names and selected identity only; credentials stay private.
    logger.info('[EXECUTION RUN] connected services: materialized', {
        runId: params.runId,
        agentId: backendId,
        source: selection.source,
        envKeys: Object.keys(response.result.env),
        selectedMembers: readConnectedServiceChildMemberLogContextFromEnv(response.result.env),
    });

    return {
        env: { ...response.result.env },
        producedConnectedAccountPurposes: response.result.producedConnectedAccountPurposes,
        ...(response.result.unsetEnvKeys?.length ? { unsetEnvKeys: response.result.unsetEnvKeys } : {}),
        connectedServicesBindings: response.result.connectedServicesBindings,
        registration: response.result.registration,
        cleanup,
        async completeRuntimeTurn() {
            if (cleanupPromise) return;
            await deps.completeRuntimeTurn?.({ runId: params.runId, runnerPid: deps.runnerPid, activationId: response.result.activationId });
        },
        async recoverRuntimeFailure({ diagnostic, providerSessionId, interruptedOriginId, signal, onRecoveryWaiting }) {
            if (cleanupPromise || !deps.recoverRuntimeFailure) return { status: 'failed', reason: 'connected_service_run_materialization_unavailable' };
            return await deps.recoverRuntimeFailure({
                runId: params.runId,
                runnerPid: deps.runnerPid,
                activationId: response.result.activationId,
                nativeResumeId: providerSessionId,
                interruptedOriginId,
                diagnostic,
            }, { signal, onRecoveryWaiting });
        },
        async rematerializeForRecovery(nativeResumeId) {
            const replaced = await resolveExecutionRunConnectedServicesEnv({
                ...params,
                // Retain the admitted selection; Account defaults cannot retarget recovery.
                resolvedSelection: selection,
                recovery: { activationId: response.result.activationId, nativeResumeId },
            });
            if (!replaced) throw new ExecutionRunConnectedServicesError('Connected Account Run recovery lost its admitted selection');
            return replaced;
        },
        async refreshRuntimeAuth(request, options) {
            if (cleanupPromise || !deps.refreshRuntimeAuth) {
                return { status: 'unavailable', reason: 'connected_service_run_materialization_unavailable' };
            }
            return await deps.refreshRuntimeAuth({
                ...request,
                runId: params.runId,
                runnerPid: deps.runnerPid,
                activationId: response.result.activationId,
            }, options);
        },
        async recoverRejectedStart(classification) {
            const modelId = params.modelId ?? classification.providerLimitId;
            if (!modelId || !deps.recoverRejectedStart) return false;
            const result = await deps.recoverRejectedStart({
                runId: params.runId,
                runnerPid: deps.runnerPid,
                activationId: response.result.activationId,
                modelId,
                classification,
            });
            if (result.ok && result.retry) return true;
            if (!result.ok) {
                throw createExecutionRunCodedError(result.errorCode ?? 'connected_service_run_materialization_unavailable',
                    result.errorCode === 'connected_service_run_model_unavailable'
                        ? `No enabled pool member can serve model '${modelId}'`
                        : 'Connected account Run startup recovery was refused');
            }
            return false;
        },
    };
}

/** Asks the daemon for the requester's own native home. Its environment is empty when isolation already gives one. */
export async function resolveExecutionRunRequesterHome(params: Readonly<{
    signal?: AbortSignal;
    runId: string;
    controllerOccurrenceId?: string;
    agentId: string;
    cwd: string;
    deps?: Pick<MaterializationDeps, 'requestMaterialization' | 'release' | 'runnerPid'>;
}>): Promise<Readonly<{ env: Readonly<Record<string, string>>; cleanup: () => Promise<void> }>> {
    const deps = params.deps ?? defaultDeps();
    const response = await deps.requestMaterialization({
        runId: params.runId,
        runnerPid: deps.runnerPid,
        ...(params.controllerOccurrenceId ? { controllerOccurrenceId: params.controllerOccurrenceId } : {}),
        agentId: params.agentId,
        connectedServices: { v: 2, bindingsByServiceId: {} },
        cwd: params.cwd,
        requesterHome: true,
    }, { signal: params.signal });
    params.signal?.throwIfAborted();
    if (!response || response.ok !== true || !('result' in response) || !response.result) {
        const errorCode = response && 'errorCode' in response && response.errorCode
            || CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.requesterHomeUnavailable;
        logger.warn('[EXECUTION RUN] requester home unavailable; failing run start closed', { runId: params.runId, agentId: params.agentId, errorCode });
        throw new ExecutionRunConnectedServicesError(response && 'errorMessage' in response && response.errorMessage
            || REQUESTER_AGENT_HOME_UNAVAILABLE_MESSAGE, errorCode,
            response && 'uxDiagnostic' in response ? response.uxDiagnostic : undefined,
            response && 'failureCause' in response ? response.failureCause : undefined);
    }
    const { env, activationId } = response.result;
    return { env, cleanup: async () => {
        await deps.release({ runId: params.runId, runnerPid: deps.runnerPid, activationId });
    } };
}
