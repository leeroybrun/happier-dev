import type {
    ConnectedServiceAuthGroupMemberStateV1,
} from '@happier-dev/protocol';

function readNonNegativeNumber(value: unknown): number | null {
    if (
        typeof value !== 'number'
        || !Number.isFinite(value)
        || value < 0
    ) {
        return null;
    }
    return Math.trunc(value);
}

function readModelCooldowns(value: unknown): Record<string, number> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const cooldowns: Record<string, number> = {};
    for (const [modelId, candidate] of Object.entries(value)) {
        const cooldownUntilMs = readNonNegativeNumber(candidate);
        if (modelId.trim().length > 0 && cooldownUntilMs !== null) {
            cooldowns[modelId] = cooldownUntilMs;
        }
    }
    return cooldowns;
}

function resolveUsageLimitRetryAtMs(input: Readonly<{
    retryAtMs: number | null;
    cooldownMs: number;
    observedAtMs: number;
}>): number | null {
    if (input.retryAtMs !== null) return input.retryAtMs;
    const cooldownMs = readNonNegativeNumber(input.cooldownMs);
    return cooldownMs === null
        ? null
        : input.observedAtMs + cooldownMs;
}

/** Used-up limits that cover only an account's free models; its paid models still answer. */
const FREE_MODEL_LIMIT_IDS: ReadonlySet<string> = new Set(['openrouter_free_tier_daily']);

/**
 * The limit that the latest observation names. A provider can report one rejection twice, and only one
 * report names the limit, in either order. An unnamed observation takes the name from the other report
 * when both declare the same deadline, which identifies one rejection; otherwise its limit stays unknown.
 */
function resolveLastFailureProviderLimitId(input: Readonly<{
    existing: ConnectedServiceAuthGroupMemberStateV1;
    existingIsLatest: boolean;
    reason: string;
    providerLimitId: string | null;
    retryAtMs: number | null;
}>): string | null {
    const existingLimitId = input.existing.lastFailureProviderLimitId?.trim() || null;
    const latestLimitId = input.existingIsLatest ? existingLimitId : input.providerLimitId;
    if (latestLimitId) return latestLimitId;
    const existingDeadlineMs = input.reason === 'usage_limit'
        ? input.existing.quotaExhaustedUntilMs
        : input.existing.rateLimitedUntilMs;
    const describesSameRejection = input.existing.lastFailureKind === input.reason
        && input.retryAtMs !== null
        && input.retryAtMs === existingDeadlineMs;
    return describesSameRejection ? existingLimitId ?? input.providerLimitId : null;
}

export function buildConnectedServiceAuthGroupObservedFailureMemberState(
    input: Readonly<{
        existing: ConnectedServiceAuthGroupMemberStateV1;
        reason: string;
        limitCategory?: string | null;
        quotaScope?: string | null;
        providerLimitId?: string | null;
        retryAtMs?: number | null;
        retryAfterMs?: number | null;
        resetsAtMs?: number | null;
        cooldownMs: number;
        autoDisablePlanInvalidAccounts?: boolean;
        planType: string | null | undefined;
        observedAtMs: number;
    }>,
): ConnectedServiceAuthGroupMemberStateV1 {
    const state: ConnectedServiceAuthGroupMemberStateV1 = { ...input.existing };
    const newerObservation = (state.lastObservedAtMs ?? -1) > input.observedAtMs;
    const providerLimitId = input.providerLimitId?.trim();
    const resetsAtMs = readNonNegativeNumber(input.resetsAtMs);
    const retryAfterMs = readNonNegativeNumber(input.retryAfterMs);
    const retryAtMs = resetsAtMs ?? (retryAfterMs === null
        ? readNonNegativeNumber(input.retryAtMs)
        : input.observedAtMs + retryAfterMs);
    const usageRetry = { retryAtMs, cooldownMs: input.cooldownMs, observedAtMs: input.observedAtMs };
    if (input.reason === 'usage_limit' && providerLimitId && FREE_MODEL_LIMIT_IDS.has(providerLimitId)) {
        // Selection looks a refusal's limit up here, so only a request this limit refused skips the account.
        return {
            ...state,
            modelUnavailableUntilMsByModelId: {
                ...readModelCooldowns(state.modelUnavailableUntilMsByModelId),
                [providerLimitId]: resolveUsageLimitRetryAtMs(usageRetry) ?? input.observedAtMs,
            },
        };
    }
    if (!newerObservation) {
        state.lastFailureKind = input.reason;
        state.lastObservedAtMs = input.observedAtMs;
        if (input.planType) state.lastObservedPlanType = input.planType;
    }
    const lastFailureProviderLimitId = resolveLastFailureProviderLimitId({
        existing: input.existing,
        existingIsLatest: newerObservation,
        reason: input.reason,
        providerLimitId: input.reason === 'usage_limit' || input.reason === 'rate_limit' ? providerLimitId || null : null,
        retryAtMs,
    });
    delete state.lastFailureProviderLimitId;
    if (lastFailureProviderLimitId !== null) state.lastFailureProviderLimitId = lastFailureProviderLimitId;
    if (
        input.limitCategory === 'plan_invalid'
        && input.quotaScope === 'model'
        && providerLimitId
    ) {
        const existingCooldowns = readModelCooldowns(state.modelUnavailableUntilMsByModelId);
        const deadline = resolveUsageLimitRetryAtMs(usageRetry) ?? input.observedAtMs;
        return {
            ...state,
            lastFailureCode: 'model_not_entitled',
            modelUnavailableUntilMsByModelId: {
                ...existingCooldowns,
                [providerLimitId]: newerObservation
                    ? Math.max(deadline, existingCooldowns[providerLimitId] ?? 0)
                    : deadline,
            },
            ...(input.autoDisablePlanInvalidAccounts === true
                ? { autoDisabledReason: 'model_not_entitled' as const }
                : {}),
        };
    }
    if (input.reason === 'plan' || (input.reason === 'permission_denied' && input.limitCategory === 'plan_invalid')) {
        return {
            ...state,
            planUnavailableUntilMs:
                (newerObservation ? state.planUnavailableUntilMs : null) ?? resolveUsageLimitRetryAtMs(usageRetry),
        };
    }
    switch (input.reason) {
        case 'usage_limit':
        case 'rate_limit': {
            if (retryAtMs === null) return state;
            const deadlineKey = input.reason === 'usage_limit' ? 'quotaExhaustedUntilMs' : 'rateLimitedUntilMs';
            if (!newerObservation) {
                if (resetsAtMs !== null) state.providerResetsAtMs = resetsAtMs;
                else if (state.providerResetsAtMs !== retryAtMs) delete state.providerResetsAtMs;
            }
            return { ...state, [deadlineKey]: (newerObservation ? state[deadlineKey] : null) ?? retryAtMs };
        }
        case 'capacity':
            if (retryAtMs === null) return state;
            return {
                ...state,
                capacityLimitedUntilMs:
                    (newerObservation ? state.capacityLimitedUntilMs : null) ?? retryAtMs,
            };
        case 'auth_expired':
        case 'refresh_failed':
        case 'account_disabled':
            return {
                ...state,
                authInvalidUntilMs: retryAtMs,
            };
        case 'validation':
            return {
                ...state,
                validationBlockedUntilMs: retryAtMs,
            };
        default:
            return state;
    }
}
