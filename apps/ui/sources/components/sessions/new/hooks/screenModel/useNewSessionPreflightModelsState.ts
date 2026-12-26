import * as React from 'react';
import { followSignal, useLayoutPresentationSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { readBackendTargetRefV2, type BackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';

import { CLOUD_MODEL_CATALOG_NOT_PUBLISHED } from '@happier-dev/protocol/capabilities';
import { getAgentCore, isBundledAgentId } from '@/agents/catalog/catalog';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
import { resolveCatalogAgentIdForBackendTarget } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { resolveBackendTargetKeyV2 } from '@/agents/backendCatalog/backendTargetKeyV2';
import { discoverMachineModels } from '@/sync/ops/modelDiscovery';
import {
    getModelOptionsForAgentTypeOrPreflight,
    type PreflightModelList,
} from '@/sync/domains/models/modelOptions';
import { buildDynamicModelProbeCacheKey } from '@/sync/domains/models/dynamicModelProbeCacheKey';
import {
    dynamicModelProbeRetryAt,
    findRetainedDynamicModelName,
    hasDynamicModelProbeStaticFallbackFastRetry,
    isDynamicModelProbeCacheFresh,
    isDynamicModelProbePending,
    readDynamicModelProbeCache,
    subscribeDynamicModelProbeCache,
    type DynamicModelProbeCacheEntry,
    type UnavailableConfiguredDefaultModel,
} from '@/sync/domains/models/dynamicModelProbeCache';
import {
    buildNewSessionCapabilityProbeContextKey,
    withoutNewSessionConfigOptionKeyParts,
    withoutNewSessionSelectedModel,
    normalizeNewSessionCapabilityProbeContextCacheKeySuffixParts,
    type NewSessionCapabilityProbeContext,
} from '@/components/sessions/new/modules/newSessionCapabilityProbeContext';
import { NEW_SESSION_MODEL_PROBE_TIMEOUT_MS } from '@/components/sessions/new/modules/newSessionCapabilityProbeTimeoutMs';
import type { SpawnFailureV1 } from '@happier-dev/protocol/machines/processes/spawnFailureV1';
import type { ProbedResourceFailure } from '@/sync/runtime/probedResources/createPersistentProbedResourceCache';
import type { TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol/teams';
import { presentCapabilityInvokeFailure } from '@/components/capabilities/status/presentCapabilityInvokeFailure';
import { readSessionAgentAvailabilityFailure } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { resolvePickedAccountModelsMachineId } from '@/providers/actions/pickedAccountModelsMachine';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { storage } from '@/sync/domains/state/storageStore';
import { getMachineDisplayName } from '@/utils/sessions/machineUtils';
import { t } from '@/text';

/** With no Machine nobody can list the vendor's models, so the answer is an unpublished catalog: its default or a typed ID. */
const UNLISTED_CLOUD_MODELS: PreflightModelList = {
    availableModels: [],
    supportsFreeform: true,
    failureCause: { phase: 'client_start', code: CLOUD_MODEL_CATALOG_NOT_PUBLISHED, failureReason: 'unknown', retryable: false },
};

export function useNewSessionPreflightModelsState(params: Readonly<{
    backendTarget: BackendTargetRefV2 | null | undefined;
    /** The catalog owns identity when the operational target is a compatibility carrier. */
    backendTargetKey?: string;
    providerConnectionId?: string | null;
    runtimeCarrierAgentId?: string | null;
    selectedMachineId: string | null;
    capabilityServerId: string;
    cwd?: string | null;
    includeConfiguredDefaultModel?: boolean;
    probeContext?: NewSessionCapabilityProbeContext | null;
    selectedTeamCredentialModel?: TeamCredentialProviderModelSelectionV1 | null;
    enabled?: boolean;
}>): Readonly<{
    /** Configuration discovery must use the same source as model discovery. */
    usesNativeCatalog: boolean;
    connectedAccountSelected: boolean;
    preflightModels: PreflightModelList | null;
    preflightModelsTargetKey: string | null;
    unavailableConfiguredDefaultModel: UnavailableConfiguredDefaultModel | null;
    modelOptions: ReturnType<typeof getModelOptionsForAgentTypeOrPreflight>;
    probe: Readonly<{
        phase: 'idle' | 'loading' | 'refreshing';
        failed: boolean;
        refreshedAt: number | null;
        spawnFailure: SpawnFailureV1 | null;
        reason?: ProbedResourceFailure['reason'];
        errorCode?: string;
        retryable?: boolean;
        refreshErrorMessage?: string;
        requestDisposition?: ProbedResourceFailure['requestDisposition'];
        failureCause?: ProbedResourceFailure['failureCause'];
        onRefresh?: () => void;
        /** The catalog has not answered yet, so a model missing from it is not known to be unknown. */
        namesPending: boolean;
        retainedModelName?: (modelId: string) => string | null;
    }>;
}> {
    // Presentation starts and stops probing by subscription: a retained host hidden and shown again does
    // not render for it.
    const presentation = useLayoutPresentationSignal();
    const enabled = params.enabled !== false;
    const [preflightModels, setPreflightModels] = React.useState<PreflightModelList | null>(null);
    const [preflightModelsTargetKey, setPreflightModelsTargetKey] = React.useState<string | null>(null);
    const [probePhase, setProbePhase] = React.useState<'idle' | 'loading' | 'refreshing'>('idle');
    const [modelDiscoveryFailed, setModelDiscoveryFailed] = React.useState(false);
    const [spawnFailure, setSpawnFailure] = React.useState<SpawnFailureV1 | null>(null);
    const [failure, setFailure] = React.useState<ProbedResourceFailure>({});
    const [refreshedAt, setRefreshedAt] = React.useState<number | null>(null);
    const [refreshNonce, setRefreshNonce] = React.useState(0);
    const [retryNonce, setRetryNonce] = React.useState(0);
    const lastHandledRefreshNonceRef = React.useRef(0);
    const [configuredModel, setConfiguredModel] = React.useState<Readonly<{
        key: string;
        model: UnavailableConfiguredDefaultModel;
        observedAt: number;
    }> | null>(null);
    const includeConfiguredDefaultModelRef = React.useRef(params.includeConfiguredDefaultModel);
    includeConfiguredDefaultModelRef.current = params.includeConfiguredDefaultModel;
    const preflightModelsRef = React.useRef<PreflightModelList | null>(null);
    const lastCacheKeyRef = React.useRef<string | null>(null);

    const onRefresh = React.useCallback(() => {
        setRefreshNonce((n) => n + 1);
    }, []);

    const backendTarget = params.backendTarget ?? null;
    const backendTargetKey = React.useMemo(() => {
        if (!backendTarget) return null;
        return params.backendTargetKey ?? resolveBackendTargetKeyV2(backendTarget);
    }, [backendTarget, params.backendTargetKey]);

    // Team catalog rows are already provided by the recipient-safe catalog.
    // Native operation probes have no Session authority for either Team delivery
    // mode, and a previous native observation must not become the Team's list.
    const bindingsByServiceId = params.probeContext?.capabilityParams?.connectedServices?.bindingsByServiceId;
    const { hasTeamResourceBinding, connectedAccountSelected } = React.useMemo(() => {
        let teamResource = false;
        let connected = false;
        if (bindingsByServiceId) {
            for (const key of Object.keys(bindingsByServiceId)) {
                const source = bindingsByServiceId[key]?.source;
                if (source === 'team_resource') teamResource = true;
                else if (source === 'connected') connected = true;
                if (teamResource && connected) break;
            }
        }
        return { hasTeamResourceBinding: teamResource, connectedAccountSelected: connected };
    }, [bindingsByServiceId]);
    const teamCatalogSelected = params.selectedTeamCredentialModel?.agentTargetKey === backendTargetKey || hasTeamResourceBinding;

    const backendTargetForProbe = React.useMemo(() => {
        if (!backendTarget) return null;
        // Stabilize by semantic identity (backendTargetKey) so effects don't thrash on object identity churn.
        return readBackendTargetRefV2(backendTarget);
    }, [backendTargetKey, backendTarget?.backendId, backendTarget?.configuredBackendId, backendTarget?.sourceKind]);

    const agentType = React.useMemo<string | null>(() => {
        if (!backendTarget || teamCatalogSelected) return null;
        if (backendTarget.configuredBackendId) {
            return params.runtimeCarrierAgentId ?? null;
        }
        if (!isBundledAgentId(backendTarget.backendId)) {
            return params.runtimeCarrierAgentId ?? null;
        }
        // For built-in backends the backend id is already a canonical agent id.
        // For plugin-contributed backends the provider may still override it.
        return resolveCatalogAgentIdForBackendTarget(backendTarget) ?? backendTarget.backendId;
    }, [backendTarget, params.runtimeCarrierAgentId, teamCatalogSelected]);

    const dynamicProbeEnabled = React.useMemo(() => {
        if (!agentType) return false;
        // An Agent with no bundled model config declares probing through its own
        // contribution; the bundled static-only veto does not apply to it.
        return !isBundledAgentId(agentType)
            || (getAgentCore(agentType)?.model?.dynamicProbe !== 'static-only' && getAgentCore(agentType)?.model?.supportsSelection !== false);
    }, [agentType]);

    const modelListContext = React.useMemo(() => withoutNewSessionSelectedModel(params.probeContext), [params.probeContext]);
    const probeContextKey = buildNewSessionCapabilityProbeContextKey(modelListContext);
    const probeContextCacheKeySuffixParts = React.useMemo(
        () => normalizeNewSessionCapabilityProbeContextCacheKeySuffixParts(modelListContext),
        [probeContextKey],
    );
    const probeContextCapabilityParams = React.useMemo(
        () => modelListContext?.capabilityParams ?? null,
        [probeContextKey],
    );
    const usesHostedCatalog = probeContextCapabilityParams?.runtimeDescriptorV1?.agent.source === 'cloud';
    const hostedCatalogUnlisted = usesHostedCatalog && !params.selectedMachineId;
    const modelSuccessCacheMaxAgeMs = modelListContext?.modelSuccessCacheMaxAgeMs ?? undefined;

    const preflightModelsKey = React.useMemo(() => {
        if (!backendTargetKey || !agentType) return null;
        return buildDynamicModelProbeCacheKey({
            machineId: params.selectedMachineId,
            targetKey: backendTargetKey,
            providerConnectionId: params.providerConnectionId ?? null,
            serverId: params.capabilityServerId,
            cwd: params.cwd ?? null,
            extraKeySuffixParts: probeContextCacheKeySuffixParts,
        });
    }, [agentType, backendTargetKey, params.capabilityServerId, params.cwd, params.providerConnectionId, params.selectedMachineId, probeContextCacheKeySuffixParts]);

    // The identity of the rows this hook holds. A config-only re-key reads again but keeps showing them.
    const catalogScopeKey = React.useMemo(() => {
        if (!backendTargetKey || !agentType) return null;
        return buildDynamicModelProbeCacheKey({
            machineId: params.selectedMachineId,
            targetKey: backendTargetKey,
            providerConnectionId: params.providerConnectionId ?? null,
            serverId: params.capabilityServerId,
            cwd: params.cwd ?? null,
            extraKeySuffixParts: withoutNewSessionConfigOptionKeyParts(probeContextCacheKeySuffixParts),
        });
    }, [agentType, backendTargetKey, params.capabilityServerId, params.cwd, params.providerConnectionId, params.selectedMachineId, probeContextCacheKeySuffixParts]);

    React.useEffect(() => {
        const core = agentType ? getAgentCore(agentType) : null;
        if (!preflightModelsKey || !agentType || core?.model?.dynamicProbe === 'static-only' || core?.model?.supportsSelection === false) {
            setPreflightModels(null);
            preflightModelsRef.current = null;
            setPreflightModelsTargetKey(null);
            setProbePhase('idle');
            setModelDiscoveryFailed(false);
            setSpawnFailure(null);
            setFailure({});
            setRefreshedAt(null);
            lastCacheKeyRef.current = catalogScopeKey;
            return;
        }

        let retryTimeout: ReturnType<typeof setTimeout> | null = null;
        const cacheEntry = readDynamicModelProbeCache(preflightModelsKey, modelSuccessCacheMaxAgeMs);
        const scopeStable = lastCacheKeyRef.current === catalogScopeKey;
        lastCacheKeyRef.current = catalogScopeKey;
        let appliedEntry: DynamicModelProbeCacheEntry | null | undefined;
        const applyEntry = (entry: DynamicModelProbeCacheEntry | null) => {
            appliedEntry = entry;
            const configured = entry?.kind === 'success' && isDynamicModelProbeCacheFresh(entry)
                ? entry.unavailableConfiguredDefaultModel : undefined;
            setConfiguredModel(configured && entry?.kind === 'success'
                ? { key: preflightModelsKey, model: configured, observedAt: entry.updatedAt }
                : null);
            if (entry?.kind === 'success') {
                setPreflightModels(entry.value);
                preflightModelsRef.current = entry.value;
                setPreflightModelsTargetKey(backendTargetKey);
                setRefreshedAt(entry.staticFallback || entry.value.unavailable ? null : entry.updatedAt);
            }
            setModelDiscoveryFailed(entry?.kind === 'error' || (entry?.kind === 'success' && entry.errorUpdatedAt !== undefined));
            setSpawnFailure(entry?.spawnFailure ?? null);
            setFailure({ reason: entry?.reason, errorCode: entry?.errorCode, retryable: entry?.retryable,
                requestDisposition: entry?.requestDisposition, failureCause: entry?.failureCause });
        };
        if (cacheEntry?.kind === 'success') {
            applyEntry(cacheEntry);
        } else {
            if (!scopeStable) {
                setPreflightModels(null);
                preflightModelsRef.current = null;
                setPreflightModelsTargetKey(null);
                setRefreshedAt(null);
            }
            applyEntry(cacheEntry);
        }
        setProbePhase('idle');
        const scheduleRetry = (entry: DynamicModelProbeCacheEntry | null) => {
            if (retryTimeout) clearTimeout(retryTimeout);
            retryTimeout = null;
            if (!enabled || !presentation.get()) return;
            const retryAt = dynamicModelProbeRetryAt(entry);
            if (retryAt === null) return;
            // The cache owns the fast-retry budget for every consumer of this catalog;
            // a spent static fallback waits out the error backoff or an explicit refresh.
            if (entry?.kind === 'success' && entry.staticFallback && !hasDynamicModelProbeStaticFallbackFastRetry(entry)) return;
            retryTimeout = setTimeout(() => {
                setRetryNonce((n) => n + 1);
            }, Math.max(0, retryAt - Date.now()));
        };
        if (!enabled || hostedCatalogUnlisted) return;
        return followSignal(presentation, (presented) => {
            if (!presented) return;
            let cancelled = false;
            const controller = new AbortController();
            let firstObserver = false;
            const unsubscribe = subscribeDynamicModelProbeCache(preflightModelsKey, () => {
                const entry = readDynamicModelProbeCache(preflightModelsKey, modelSuccessCacheMaxAgeMs);
                applyEntry(entry);
                scheduleRetry(entry);
            }, () => { firstObserver = true; });
            const force = refreshNonce !== lastHandledRefreshNonceRef.current;
            lastHandledRefreshNonceRef.current = refreshNonce;
            // A successful catalog is retained for immediate display, but a new demand
            // interval still revalidates. Overlapping observers join the same probe;
            // unavailable/unknown outcomes keep their existing retry/Action policy.
            const cacheEntry = readDynamicModelProbeCache(preflightModelsKey, modelSuccessCacheMaxAgeMs);
            // A catalog that changed while hidden is shown as soon as the surface is presented again.
            if (cacheEntry !== appliedEntry) applyEntry(cacheEntry);
            const revalidate = cacheEntry?.kind === 'success' && dynamicModelProbeRetryAt(cacheEntry) === null
                && cacheEntry.reason !== 'outcomeUnknown' && cacheEntry.retryable !== false
                && (firstObserver || isDynamicModelProbePending(preflightModelsKey));
            if (!force && !revalidate && isDynamicModelProbeCacheFresh(cacheEntry)) {
                scheduleRetry(cacheEntry);
            } else {
                setProbePhase(preflightModelsRef.current ? 'refreshing' : 'loading');
                const cwd = typeof params.cwd === 'string' ? params.cwd.trim() : '';
                void discoverMachineModels({
                    cacheKey: preflightModelsKey,
                    agentType,
                    machineId: params.selectedMachineId!,
                    serverId: params.capabilityServerId,
                    backendTarget: backendTargetForProbe,
                    successMaxAgeMs: modelSuccessCacheMaxAgeMs,
                    timeoutMs: NEW_SESSION_MODEL_PROBE_TIMEOUT_MS,
                    bypassCache: force,
                    revalidate,
                    signal: controller.signal,
                    capabilityParams: {
                        timeoutMs: NEW_SESSION_MODEL_PROBE_TIMEOUT_MS,
                        ...probeContextCapabilityParams,
                        ...(cwd ? { cwd } : {}),
                        ...(includeConfiguredDefaultModelRef.current && cwd ? { includeConfiguredDefaultModel: true } : {}),
                    },
                }).then((entry) => {
                    if (cancelled) return;
                    applyEntry(entry);
                    setProbePhase('idle');
                    scheduleRetry(entry);
                }).catch(() => {
                    if (!cancelled) setProbePhase('idle');
                });
            }
            return () => {
                cancelled = true;
                controller.abort();
                unsubscribe();
                if (retryTimeout) clearTimeout(retryTimeout);
            };
        });
    }, [agentType, backendTargetForProbe, backendTargetKey, preflightModelsKey, modelSuccessCacheMaxAgeMs, enabled, hostedCatalogUnlisted, presentation, params.capabilityServerId, params.cwd, params.selectedMachineId, refreshNonce, retryNonce, probeContextCapabilityParams]);

    const hasCurrentIdentity = lastCacheKeyRef.current === catalogScopeKey;
    // A remounted picker renders before its effect can adopt the retained
    // snapshot. Read that exact current key so the first frame keeps its rows.
    const retainedEntry = dynamicProbeEnabled && !hasCurrentIdentity && preflightModelsKey
        ? readDynamicModelProbeCache(preflightModelsKey, modelSuccessCacheMaxAgeMs) : null;
    const currentModels = hostedCatalogUnlisted ? UNLISTED_CLOUD_MODELS : hasCurrentIdentity ? preflightModels
        : retainedEntry?.kind === 'success' ? retainedEntry.value : null;
    const currentModelsTargetKey = hostedCatalogUnlisted ? backendTargetKey : hasCurrentIdentity ? preflightModelsTargetKey : backendTargetKey;
    const modelOptions = React.useMemo(
        () => {
            if (!agentType) {
                return [] as ReturnType<typeof getModelOptionsForAgentTypeOrPreflight>;
            }
            return getModelOptionsForAgentTypeOrPreflight({
                agentType,
                connectedAccountSelected: connectedAccountSelected || usesHostedCatalog,
                preflight: currentModels,
                preflightTargetKey: currentModelsTargetKey,
                currentTargetKey: backendTargetKey,
            });
        },
        [agentType, backendTargetKey, connectedAccountSelected, currentModels, currentModelsTargetKey, usesHostedCatalog],
    );

    const namesPending = dynamicProbeEnabled && !currentModels && !(hasCurrentIdentity && modelDiscoveryFailed);
    const retainedModelName = React.useCallback((modelId: string) => (
        preflightModelsKey ? findRetainedDynamicModelName(preflightModelsKey, modelId) : null
    ), [preflightModelsKey]);

    const probe = React.useMemo(() => {
        const availability = hasCurrentIdentity
            ? readSessionAgentAvailabilityFailure(failure.errorCode ?? failure.failureCause?.code)
            : null;
        // With a picked account another computer than the chosen one may have answered.
        const listed = hasCurrentIdentity && connectedAccountSelected && params.selectedMachineId && (failure.errorCode || availability)
            ? resolvePickedAccountModelsMachineId(params.capabilityServerId, params.selectedMachineId) : params.selectedMachineId;
        const listedOn = listed ? resolveServerScopedMachine(storage.getState(), params.capabilityServerId, listed) : null;
        const refreshErrorMessage = availability === 'notInstalled' && listedOn && listed !== params.selectedMachineId
            ? t('settingsAgents.detailPage.notInstalledOnMachine', { machine: getMachineDisplayName(listedOn) ?? listedOn.id })
            : connectedAccountSelected && listedOn?.isShared && hasCurrentIdentity && failure.errorCode
            ? t('settingsProviders.errors.ownComputerNeededDescription')
            : availability === 'notInstalled' && agentType
            ? t('settingsAgents.detailPage.installTitle', { agent: resolveAgentCatalogTitle(agentType) })
            : hasCurrentIdentity && failure.failureCause?.actionCause?.errorCode === 'plugin_managed_server_process_exited' && agentType
            ? t('localServices.actions.failure.namedStartFailed', { service: resolveAgentCatalogTitle(agentType) })
            : hasCurrentIdentity && failure.errorCode
                ? presentCapabilityInvokeFailure({ errorCode: failure.errorCode, retryable: failure.retryable })
                : undefined;
        return {
            namesPending,
            ...(dynamicProbeEnabled ? { retainedModelName } : {}),
            phase: teamCatalogSelected ? 'idle' : probePhase,
            failed: hasCurrentIdentity && modelDiscoveryFailed,
            refreshedAt: hasCurrentIdentity ? refreshedAt : null,
            spawnFailure: hasCurrentIdentity ? spawnFailure : null,
            ...(hasCurrentIdentity ? failure : {}),
            ...(refreshErrorMessage === undefined ? {} : { refreshErrorMessage }),
            ...(dynamicProbeEnabled && preflightModelsKey && enabled && !hostedCatalogUnlisted ? { onRefresh } : {}),
        };
    }, [agentType, namesPending, retainedModelName, hasCurrentIdentity, probePhase, modelDiscoveryFailed, refreshedAt, spawnFailure, failure, dynamicProbeEnabled, preflightModelsKey, enabled, hostedCatalogUnlisted, onRefresh, teamCatalogSelected, connectedAccountSelected, params.capabilityServerId, params.selectedMachineId]);
    const unavailableConfiguredDefaultModel = params.includeConfiguredDefaultModel && !modelDiscoveryFailed
        && configuredModel?.key === preflightModelsKey && configuredModel.observedAt === refreshedAt ? configuredModel.model : null;
    return { usesNativeCatalog: !teamCatalogSelected && !usesHostedCatalog, connectedAccountSelected, preflightModels: currentModels,
        preflightModelsTargetKey: currentModels ? currentModelsTargetKey : null,
        unavailableConfiguredDefaultModel, modelOptions, probe };

}
