import { isSameDynamicModelCatalog } from '@/sync/domains/models/dynamicModelProbeCacheKey';
import { normalizeAcpConfigOptionsArray, type AcpConfigOption } from '@/sync/domains/sessionControl/configOptionsControl';
import { createUnavailablePreflightModelList, type PreflightModelList } from '@/sync/domains/models/modelOptions';
import { AgentModelsProbeObservationSchema, AgentProbeModelSchema, type AgentModelsProbeObservation } from '@happier-dev/protocol/capabilities';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import type { ProbedResourceSnapshot } from '@happier-dev/protocol/common/probedResourceCache';
import type { SpawnFailureV1 } from '@happier-dev/protocol/machines/processes/spawnFailureV1';

import { createPersistentProbedResourceCache, ProbedResourceError, type ProbedResourceFailure } from '@/sync/runtime/probedResources/createPersistentProbedResourceCache';

export type UnavailableConfiguredDefaultModel = NonNullable<AgentModelsProbeObservation['configuredDefaultModel']>;

export type DynamicModelProbeCacheEntry = ProbedResourceFailure & (
    | Readonly<{
        kind: 'success';
        updatedAt: number;
        expiresAt: number;
        value: PreflightModelList;
        cacheable?: boolean;
        unavailableConfiguredDefaultModel?: UnavailableConfiguredDefaultModel;
        staticFallback?: boolean;
        /** Failed refreshes recorded on this fallback list; the cache owns the fast-retry budget. */
        staticFallbackFailures?: number;
        errorUpdatedAt?: number;
        spawnFailure?: SpawnFailureV1;
    }>
    | Readonly<{ kind: 'error'; updatedAt: number; expiresAt: number; spawnFailure?: SpawnFailureV1 }>);

// Launch diagnostics belong to the transient error, never the persisted last-good catalog.
class DynamicModelProbeError extends ProbedResourceError {
    constructor(readonly spawnFailure?: SpawnFailureV1, failure?: ProbedResourceFailure) {
        super('dynamic-model-probe-failed', failure);
    }
}

export const DYNAMIC_MODEL_PROBE_SUCCESS_TTL_MS = 24 * 60 * 60_000;
export const DYNAMIC_MODEL_PROBE_ERROR_BACKOFF_MS = 60_000;
// When dynamic model probing temporarily falls back to a static list (no per-model options),
// retry quickly so users don't have to manually hit refresh to see things like Thinking/Speed.
export const DYNAMIC_MODEL_PROBE_STATIC_FALLBACK_RETRY_MS = 2_000;
// Fast retries after the failed refresh that produced a static fallback; later failures take the error backoff.
export const DYNAMIC_MODEL_PROBE_STATIC_FALLBACK_FAST_RETRIES = 2;
export const DYNAMIC_MODEL_PROBE_TRANSIENT_SUCCESS_MAX_AGE_MS = 10 * 60_000;

const PERSIST_KEY = 'dynamic-model-probe-cache-v1';
const PERSIST_VERSION = 7;
const PERSIST_MAX_ENTRIES = 200;
const PERSIST_MAX_AGE_MS = 30 * 24 * 60 * 60_000;

function normalizePersistedModelList(input: unknown): PreflightModelList | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const inputRecord = input as Record<string, unknown>;
    const modelsRaw = inputRecord.availableModels;
    const supportsFreeformRaw = inputRecord.supportsFreeform;
    if (!Array.isArray(modelsRaw)) return null;

    const normalizeModelOptions = (value: unknown): readonly AcpConfigOption[] | undefined => {
        const normalized = normalizeAcpConfigOptionsArray(value);
        return normalized && normalized.length > 0 ? normalized : undefined;
    };

    const models = modelsRaw.flatMap((rawModel) => {
        if (!rawModel || typeof rawModel !== 'object' || Array.isArray(rawModel)) return [];
        const modelRecord = rawModel as Record<string, unknown>;
        if (typeof modelRecord.id !== 'string' || typeof modelRecord.name !== 'string') return [];
        const modelOptions = normalizeModelOptions(modelRecord.modelOptions);
        const descriptor = createStoredReadSchema(AgentProbeModelSchema).safeParse({
            id: modelRecord.id,
            name: modelRecord.name,
            capabilities: modelRecord.capabilities,
            upstreamRef: modelRecord.upstreamRef,
        });
        if (!descriptor.success) return [];
        const rank = AgentProbeModelSchema.shape.searchRank.safeParse(modelRecord.searchRank);
        return [{
            id: modelRecord.id,
            name: modelRecord.name,
            ...(typeof modelRecord.description === 'string' ? { description: modelRecord.description } : {}),
            ...(rank.success && rank.data !== undefined ? { searchRank: rank.data } : {}),
            ...(typeof modelRecord.extendedContextModelId === 'string'
                && modelRecord.extendedContextModelId.trim().length > 0
                ? { extendedContextModelId: modelRecord.extendedContextModelId }
                : {}),
            ...(modelOptions ? { modelOptions } : {}),
            ...(descriptor.data.upstreamRef ? { upstreamRef: descriptor.data.upstreamRef } : {}),
            // Retained catalogs may contain synthetic rows; missing persisted evidence stays unknown until a new probe.
            capabilities: {
                ...descriptor.data.capabilities,
                structuredOutput: descriptor.data.capabilities?.structuredOutput ?? 'unknown',
            },
        }];
    });
    const supportsFreeform = Boolean(supportsFreeformRaw);
    if (modelsRaw.length > 0 && models.length === 0 && supportsFreeform !== true) return null;
    const source = AgentModelsProbeObservationSchema.shape.source.safeParse(inputRecord.source);
    return { availableModels: models, supportsFreeform,
        ...(source.success && source.data !== undefined ? { source: source.data } : {}) };
}

const transientSuccessByKey = new Map<string, Readonly<{
    updatedAt: number;
    expiresAt: number;
    retainUntil: number;
    value: PreflightModelList;
    cacheable: boolean;
    staticFallback: boolean;
    staticFallbackFailures: number;
    unavailableConfiguredDefaultModel?: UnavailableConfiguredDefaultModel;
    errorUpdatedAt?: number;
}>>();

const transientUnavailableByKey = new Map<string, Readonly<{
    updatedAt: number;
    expiresAt: number;
    value: PreflightModelList;
}>>();

const persistedCache = createPersistentProbedResourceCache<PreflightModelList>({
    cacheId: 'dynamic-model-probe-cache',
    persistKey: PERSIST_KEY,
    persistVersion: PERSIST_VERSION,
    persistMaxEntries: PERSIST_MAX_ENTRIES,
    persistMaxAgeMs: PERSIST_MAX_AGE_MS,
    staleTimeMs: DYNAMIC_MODEL_PROBE_SUCCESS_TTL_MS,
    errorCooldownMs: DYNAMIC_MODEL_PROBE_ERROR_BACKOFF_MS,
    normalizePersistedValue: normalizePersistedModelList,
    deleteOnPersistVersionMismatch: true,
    onAccountRetired: () => {
        transientSuccessByKey.clear();
        transientUnavailableByKey.clear();
        for (const key of [...listenersByKey.keys()]) notifyDynamicModelProbeCache(key);
    },
});

const listenersByKey = new Map<string, Set<() => void>>();

export function subscribeDynamicModelProbeCache(key: string, listener: () => void, onFirstObserver?: () => void): () => void {
    const listeners = listenersByKey.get(key) ?? new Set<() => void>();
    const firstObserver = listeners.size === 0;
    listeners.add(listener);
    listenersByKey.set(key, listeners);
    if (firstObserver) onFirstObserver?.();
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) listenersByKey.delete(key);
    };
}

export function isDynamicModelProbePending(key: string): boolean {
    return persistedCache.hasPending(key);
}

function notifyDynamicModelProbeCache(key: string): void {
    for (const listener of listenersByKey.get(key) ?? []) listener();
}

/** The name this device last saw for a model in any list of the same catalog as `key`. */
export function findRetainedDynamicModelName(key: string, modelId: string): string | null {
    for (const [retainedKey, entry] of persistedCache.listRetained()) {
        if (!isSameDynamicModelCatalog(retainedKey, key)) continue;
        const model = entry.value.availableModels.find((candidate) => candidate.id === modelId || candidate.extendedContextModelId === modelId);
        if (model?.name.trim() && model.name !== modelId) return model.name;
    }
    return null;
}

export function resetDynamicModelProbeCacheForTests(): void {
    transientSuccessByKey.clear();
    transientUnavailableByKey.clear();
    persistedCache.resetForTests();
}

function readTransientSuccess(key: string, nowMs = Date.now(), successMaxAgeMs = DYNAMIC_MODEL_PROBE_SUCCESS_TTL_MS): DynamicModelProbeCacheEntry | null {
    const entry = transientSuccessByKey.get(key) ?? null;
    if (!entry) return null;
    if (nowMs >= 0 && nowMs > entry.retainUntil) {
        transientSuccessByKey.delete(key);
        return null;
    }
    return {
        kind: 'success',
        updatedAt: entry.updatedAt,
        expiresAt: entry.staticFallback ? entry.expiresAt : Math.min(entry.expiresAt, entry.updatedAt + successMaxAgeMs),
        value: entry.value,
        cacheable: entry.cacheable,
        staticFallback: entry.staticFallback,
        ...(entry.unavailableConfiguredDefaultModel ? { unavailableConfiguredDefaultModel: entry.unavailableConfiguredDefaultModel } : {}),
        ...(entry.staticFallback ? { staticFallbackFailures: entry.staticFallbackFailures } : {}),
        ...(entry.errorUpdatedAt !== undefined ? { errorUpdatedAt: entry.errorUpdatedAt } : {}),
    };
}

function readTransientUnavailable(key: string, nowMs = Date.now()): DynamicModelProbeCacheEntry | null {
    const entry = transientUnavailableByKey.get(key) ?? null;
    if (!entry) return null;
    if (nowMs >= 0 && nowMs > entry.expiresAt) {
        transientUnavailableByKey.delete(key);
        return null;
    }
    return {
        kind: 'success',
        updatedAt: entry.updatedAt,
        expiresAt: entry.expiresAt,
        value: entry.value,
        cacheable: false,
        errorUpdatedAt: entry.updatedAt,
    };
}

export function readDynamicModelProbeCache(
    key: string,
    successMaxAgeMs = DYNAMIC_MODEL_PROBE_SUCCESS_TTL_MS,
): DynamicModelProbeCacheEntry | null {
    const snap: ProbedResourceSnapshot<PreflightModelList> = persistedCache.getSnapshot(key);
    const failure = snap.error instanceof DynamicModelProbeError ? snap.error.spawnFailure : undefined;
    const diagnostic = { ...(failure ? { spawnFailure: failure } : {}),
        ...(snap.error instanceof ProbedResourceError ? snap.error.failure : {}) };
    const transient = readTransientSuccess(key, Date.now(), successMaxAgeMs);
    if (transient) return transient.kind === 'success' && transient.errorUpdatedAt !== undefined
        ? { ...transient, ...diagnostic } : transient;
    if (snap.dataUpdatedAt !== null && snap.data) {
        return {
            kind: 'success',
            updatedAt: snap.dataUpdatedAt,
            expiresAt: snap.dataUpdatedAt + Math.min(DYNAMIC_MODEL_PROBE_SUCCESS_TTL_MS, successMaxAgeMs),
            value: snap.data,
            cacheable: true,
            ...(snap.errorUpdatedAt !== null ? { errorUpdatedAt: snap.errorUpdatedAt } : {}),
            ...diagnostic,
        };
    }
    const transientUnavailable = readTransientUnavailable(key);
    if (transientUnavailable) return { ...transientUnavailable, ...diagnostic };
    if (snap.errorUpdatedAt !== null) {
        return {
            kind: 'error',
            updatedAt: snap.errorUpdatedAt,
            expiresAt: snap.errorUpdatedAt + DYNAMIC_MODEL_PROBE_ERROR_BACKOFF_MS,
            ...diagnostic,
        };
    }
    return null;
}

export function writeDynamicModelProbeCacheSuccess(
    key: string,
    value: PreflightModelList,
    nowMs = Date.now(),
    unavailableConfiguredDefaultModel?: UnavailableConfiguredDefaultModel,
): void {
    transientSuccessByKey.delete(key);
    transientUnavailableByKey.delete(key);
    persistedCache.writeSuccess(key, value, nowMs);
    if (unavailableConfiguredDefaultModel) {
        // Keep this folder's settings evidence with the observation in memory only.
        retainTransientSuccess(key, value, nowMs, { cacheable: true, unavailableConfiguredDefaultModel });
    }
    notifyDynamicModelProbeCache(key);
}

function retainTransientSuccess(
    key: string,
    value: PreflightModelList,
    nowMs: number,
    options: Readonly<{
        cacheable: boolean;
        staticFallback?: boolean;
        unavailableConfiguredDefaultModel?: UnavailableConfiguredDefaultModel;
    }>,
): void {
    const { cacheable, staticFallback = false, unavailableConfiguredDefaultModel } = options;
    transientSuccessByKey.set(key, {
        updatedAt: nowMs,
        expiresAt: nowMs + (staticFallback ? DYNAMIC_MODEL_PROBE_STATIC_FALLBACK_RETRY_MS : DYNAMIC_MODEL_PROBE_SUCCESS_TTL_MS),
        retainUntil: Date.now() + (staticFallback ? DYNAMIC_MODEL_PROBE_TRANSIENT_SUCCESS_MAX_AGE_MS : DYNAMIC_MODEL_PROBE_SUCCESS_TTL_MS),
        cacheable,
        staticFallback,
        staticFallbackFailures: 0,
        unavailableConfiguredDefaultModel,
        value,
    });
}

export function writeDynamicModelProbeCacheTransientSuccess(
    key: string,
    value: PreflightModelList,
    nowMs = Date.now(),
    staticFallback = false,
    unavailableConfiguredDefaultModel?: UnavailableConfiguredDefaultModel,
): void {
    transientUnavailableByKey.delete(key);
    retainTransientSuccess(key, value, nowMs, { cacheable: false, staticFallback, unavailableConfiguredDefaultModel });
    notifyDynamicModelProbeCache(key);
}

export function writeDynamicModelProbeCacheError(key: string, nowMs = Date.now(), spawnFailure?: SpawnFailureV1, failure?: ProbedResourceFailure): void {
    const transient = transientSuccessByKey.get(key);
    if (transient) transientSuccessByKey.set(key, { ...transient, errorUpdatedAt: nowMs,
        staticFallbackFailures: transient.staticFallback ? transient.staticFallbackFailures + 1 : 0 });
    transientUnavailableByKey.delete(key);
    persistedCache.writeError(key, new DynamicModelProbeError(spawnFailure, failure), nowMs);
    notifyDynamicModelProbeCache(key);
}

export function writeDynamicModelProbeCacheUnavailable(key: string, nowMs = Date.now(), spawnFailure?: SpawnFailureV1, failure?: ProbedResourceFailure): void {
    const previous = readDynamicModelProbeCache(key);
    if (previous?.kind === 'success' && !previous.value.unavailable && !previous.staticFallback) {
        writeDynamicModelProbeCacheError(key, nowMs, spawnFailure, failure);
        return;
    }
    transientSuccessByKey.delete(key);
    persistedCache.writeError(key, new DynamicModelProbeError(spawnFailure, failure), nowMs);
    transientUnavailableByKey.set(key, {
        updatedAt: nowMs,
        expiresAt: nowMs + DYNAMIC_MODEL_PROBE_ERROR_BACKOFF_MS,
        value: createUnavailablePreflightModelList(),
    });
    notifyDynamicModelProbeCache(key);
}

export async function runDynamicModelProbeDedupe<T>(
    key: string,
    run: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
): Promise<T> {
    return await persistedCache.runDedupe(key, run, signal);
}

/** A static fallback still inside its fast-retry budget, shared by every consumer of the key. */
export function hasDynamicModelProbeStaticFallbackFastRetry(entry: DynamicModelProbeCacheEntry | null): boolean {
    return entry?.kind === 'success' && entry.staticFallback === true
        && (entry.staticFallbackFailures ?? 0) <= DYNAMIC_MODEL_PROBE_STATIC_FALLBACK_FAST_RETRIES;
}

/** Retry failures without renewing the timestamp of the last successful observation. */
export function dynamicModelProbeRetryAt(entry: DynamicModelProbeCacheEntry | null): number | null {
    if (!entry) return null;
    if (entry.reason === 'outcomeUnknown' || entry.retryable === false) return null;
    if (entry.kind === 'error') return entry.expiresAt;
    if (entry.value.unavailable) return entry.expiresAt;
    if (entry.staticFallback) return (entry.errorUpdatedAt ?? entry.updatedAt) + (hasDynamicModelProbeStaticFallbackFastRetry(entry)
        ? DYNAMIC_MODEL_PROBE_STATIC_FALLBACK_RETRY_MS : DYNAMIC_MODEL_PROBE_ERROR_BACKOFF_MS);
    return entry.errorUpdatedAt === undefined ? null : entry.errorUpdatedAt + DYNAMIC_MODEL_PROBE_ERROR_BACKOFF_MS;
}

export function isDynamicModelProbeCacheFresh(entry: DynamicModelProbeCacheEntry | null, nowMs = Date.now()): boolean {
    if (!entry) return false;
    if (entry.reason === 'outcomeUnknown' || entry.retryable === false) return true;
    const retryAt = dynamicModelProbeRetryAt(entry);
    return nowMs < (retryAt ?? entry.expiresAt);
}
