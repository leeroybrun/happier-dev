import type { BackendTargetRefV1} from '@happier-dev/protocol/backends/targets/backendTargetRef';
import type { BackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { buildProviderCliCapabilityId } from '@/capabilities/cliCapabilityId';
import { machineCapabilitiesInvoke } from '@/sync/ops/capabilities';
import {
    isDynamicModelProbeCacheFresh,
    readDynamicModelProbeCache,
    runDynamicModelProbeDedupe,
    writeDynamicModelProbeCacheError,
    writeDynamicModelProbeCacheUnavailable,
    writeDynamicModelProbeCacheSuccess,
    writeDynamicModelProbeCacheTransientSuccess,
    type DynamicModelProbeCacheEntry,
} from '@/sync/domains/models/dynamicModelProbeCache';
import { parsePreflightModelListFromProbeModelsResult } from '@/sync/domains/models/parsePreflightModelListFromProbeModelsResult';
import { stableJsonStringify } from '@/utils/json/stableJsonStringify';
import { invokeAgentInventoryProbeAction } from './actions/agentInventoryActionDeps';
import type { MachineCapabilitiesInvokeResult } from './capabilities';
import { SpawnFailureV1Schema, type SpawnFailureV1 } from '@happier-dev/protocol/machines/processes/spawnFailureV1';
import type { ProbedResourceFailure } from '@/sync/runtime/probedResources/createPersistentProbedResourceCache';
import { AgentModelsProbeObservationSchema, readCapabilityInvokeFailure } from '@happier-dev/protocol/capabilities';
import { findModelOptionForEffectiveModelId } from '@happier-dev/agents';
import { readSessionRuntimeFailureCause } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';

/** Shared discovery lifecycle for model pickers and voice catalog requests. */
type MachineModelDiscoveryParams = Readonly<{
    cacheKey: string;
    agentType: string;
    machineId: string;
    serverId?: string | null;
    backendTarget?: BackendTargetRefV1 | BackendTargetRefV2 | null;
    successMaxAgeMs?: number;
    timeoutMs?: number;
    capabilityParams: Readonly<Record<string, unknown>>;
    bypassCache?: boolean;
    /** Read again after an observer gap without forcing the daemon's own cache. */
    revalidate?: boolean;
    signal?: AbortSignal;
}>;

export async function discoverMachineModels(params: MachineModelDiscoveryParams): Promise<DynamicModelProbeCacheEntry | null> {
    return await discoverMachineModelsWithTransport(params, (signal) => invokeAgentInventoryProbeAction({
        agentId: params.agentType, machineId: params.machineId, serverId: params.serverId,
        backendTarget: params.backendTarget,
        capabilityParams: params.capabilityParams,
        transportTimeoutMs: params.timeoutMs,
        bypassCache: params.bypassCache,
        signal,
    }, 'probeModels'));
}

/** The inventory Action is already admitted; do not recurse into its own front door. */
export async function discoverMachineModelsForActions(params: MachineModelDiscoveryParams): Promise<DynamicModelProbeCacheEntry | null> {
    return await discoverMachineModelsWithTransport(params, (signal) => machineCapabilitiesInvoke(params.machineId, {
        id: buildProviderCliCapabilityId(params.agentType), method: 'probeModels',
        params: { ...params.capabilityParams, ...(params.backendTarget ? { backendTarget: params.backendTarget } : {}),
            ...(params.bypassCache ? { bypassCache: true } : {}) },
    }, { ...(params.serverId ? { serverId: params.serverId } : {}), ...(params.timeoutMs ? { timeoutMs: params.timeoutMs } : {}), signal }));
}

async function discoverMachineModelsWithTransport(params: MachineModelDiscoveryParams, invoke: (signal: AbortSignal) => Promise<MachineCapabilitiesInvokeResult>): Promise<DynamicModelProbeCacheEntry | null> {
    const readEntry = () => readDynamicModelProbeCache(params.cacheKey, params.successMaxAgeMs);
    const cached = readEntry();
    if (!params.bypassCache && !params.revalidate && isDynamicModelProbeCacheFresh(cached)) return cached;

    return runDynamicModelProbeDedupe(params.cacheKey, async (signal) => {
        let spawnFailure: SpawnFailureV1 | undefined;
        let failure: ProbedResourceFailure | undefined;
        try {
            const response = await invoke(signal);
            if (signal.aborted) return readEntry();
            if (!response.supported) failure = {
                reason: response.reason,
                ...(response.errorCode ? { errorCode: response.errorCode } : {}),
                ...(response.retryable === undefined ? {} : { retryable: response.retryable }),
                ...(response.requestDisposition ? { requestDisposition: response.requestDisposition } : {}),
                ...(response.failureCause ? { failureCause: response.failureCause } : {}),
            };
            if (response.supported && !response.response.ok) failure = {
                reason: 'error',
                ...readCapabilityInvokeFailure({ ...response.response.error, errorCode: response.response.error.code }),
            };
            if (response.supported && response.response.ok) {
                const result = response.response.result;
                const record = result && typeof result === 'object' && !Array.isArray(result)
                    ? result as Record<string, unknown> : null;
                // Older daemons ignore session runtime context and return account-default rows.
                const runtimeAccepted = params.capabilityParams.runtimeDescriptorV1 == null
                    || record?.runtimeDescriptorV1Accepted === true;
                const parsed = runtimeAccepted ? parsePreflightModelListFromProbeModelsResult(result) : null;
                if (runtimeAccepted) {
                    const failure = SpawnFailureV1Schema.safeParse(record?.spawnFailure);
                    if (failure.success) spawnFailure = failure.data;
                }
                if (parsed && record) {
                    const failureCause = readSessionRuntimeFailureCause(record);
                    if (failureCause) failure = { failureCause };
                    if (parsed.unavailable === true) {
                        writeDynamicModelProbeCacheUnavailable(params.cacheKey, Date.now(), spawnFailure, failure);
                        return readEntry();
                    }
                    const previous = readDynamicModelProbeCache(params.cacheKey, params.successMaxAgeMs);
                    const previousList = previous?.kind === 'success' && !previous.value.unavailable ? previous.value : null;
                    const list = previousList && stableJsonStringify(previousList) === stableJsonStringify(parsed) ? previousList : parsed;
                    const failed = Boolean(spawnFailure) || record.refreshError === true || (record.source === 'static' && record.refreshError !== false);
                    const observedAt = typeof record.observedAt === 'number' && Number.isFinite(record.observedAt)
                        ? record.observedAt : Date.now();
                    if (!failed) {
                        const configuredDefaultModel = AgentModelsProbeObservationSchema.shape.configuredDefaultModel.safeParse(record.configuredDefaultModel);
                        const configured = configuredDefaultModel.success ? configuredDefaultModel.data : undefined;
                        const unavailableConfiguredDefaultModel = record.source === 'dynamic' && !failureCause
                            && configured && configured.modelId !== 'default'
                            && !findModelOptionForEffectiveModelId(list.availableModels, configured.modelId, model => model.id)
                            ? configured : undefined;
                        if (record.cacheable === false) {
                            writeDynamicModelProbeCacheTransientSuccess(params.cacheKey, list, observedAt, false, unavailableConfiguredDefaultModel);
                        } else {
                            writeDynamicModelProbeCacheSuccess(params.cacheKey, list, observedAt, unavailableConfiguredDefaultModel);
                        }
                        return readEntry();
                    }
                    if (!previousList || (record.source !== 'static' && typeof record.observedAt === 'number' && previous?.kind === 'success' && record.observedAt > previous.updatedAt)) {
                        // A daemon can retain a real last-good observation after failure. A static fallback
                        // is display-only and must never acquire a successful-observation timestamp.
                        writeDynamicModelProbeCacheTransientSuccess(params.cacheKey, list, observedAt, record.source === 'static' || typeof record.observedAt !== 'number');
                    }
                }
            }
        } catch (error) {
            failure = { reason: 'error', ...readCapabilityInvokeFailure(error) };
            // Transport failures are visible through the resource error state, including retained data.
        }
        if (signal.aborted) return readEntry();
        writeDynamicModelProbeCacheError(params.cacheKey, Date.now(), spawnFailure, failure);
        return readEntry();
    }, params.signal);
}
