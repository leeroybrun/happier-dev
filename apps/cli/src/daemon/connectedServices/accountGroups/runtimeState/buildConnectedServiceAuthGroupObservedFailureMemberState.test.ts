import { describe, expect, it } from 'vitest';

import {
    buildConnectedServiceAuthGroupObservedFailureMemberState,
} from './buildConnectedServiceAuthGroupObservedFailureMemberState';

it('restores a missing usage limiter without replacing a newer rate-limit observation', () => {
    const existing = { v: 1 as const, lastFailureKind: 'rate_limit', lastFailureProviderLimitId: 'session',
        lastObservedAtMs: 20_000, rateLimitedUntilMs: 40_000 };
    const failure = {
        reason: 'usage_limit', providerLimitId: 'weekly', planType: null,
        observedAtMs: 10_000, retryAtMs: 30_000, cooldownMs: 60_000,
    };
    const recovered = buildConnectedServiceAuthGroupObservedFailureMemberState({ ...failure, existing });
    expect(recovered).toMatchObject({ ...existing, quotaExhaustedUntilMs: 30_000 });
    expect(buildConnectedServiceAuthGroupObservedFailureMemberState({ ...failure, existing: recovered })).toEqual(recovered);
});

it('retains the newer exclusion when replaying an older rejection of the same model', () => {
  const failure = {
    existing: {},
    cooldownMs: 30_000,
    reason: 'plan',
    limitCategory: 'plan_invalid',
    quotaScope: 'model',
    providerLimitId: 'gpt-5.6-sol',
    retryAtMs: null,
    planType: null,
    observedAtMs: 20_000,
  };
  const newer = buildConnectedServiceAuthGroupObservedFailureMemberState(failure);
  expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
    ...failure, existing: newer, observedAtMs: 1_000,
  })).toEqual(newer);
});

it.each(['plan', 'permission_denied'])('preserves the newer account-wide plan deadline on older %s replay', reason => {
  const failure = {
    existing: {}, cooldownMs: 30_000,
    reason,
    limitCategory: 'plan_invalid',
    quotaScope: 'provider',
    retryAtMs: null,
    planType: null,
    observedAtMs: 20_000,
  };
  const newer = buildConnectedServiceAuthGroupObservedFailureMemberState(failure);
  for (const retryAtMs of [null, 90_000]) {
    expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
      ...failure, existing: newer, observedAtMs: 1_000, retryAtMs,
    })).toEqual(newer);
  }
  expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
    ...failure, existing: newer, observedAtMs: 25_000, retryAtMs: 40_000,
  })).toMatchObject({ lastObservedAtMs: 25_000, planUnavailableUntilMs: 40_000 });
});

it('restores a missing plan limiter without replacing a newer rate-limit observation', () => {
    const existing = { lastFailureKind: 'rate_limit', lastObservedAtMs: 20_000, rateLimitedUntilMs: 40_000 };
    expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
        existing, reason: 'plan', retryAtMs: 50_000, cooldownMs: 30_000,
        planType: null, observedAtMs: 10_000,
    })).toMatchObject({ ...existing, planUnavailableUntilMs: 50_000 });
});

describe('buildConnectedServiceAuthGroupObservedFailureMemberState', () => {
    it.each([
        ['usage_limit', 'quotaExhaustedUntilMs'],
        ['rate_limit', 'rateLimitedUntilMs'],
        ['capacity', 'capacityLimitedUntilMs'],
    ])('records the observation without a %s deadline when provider timing is missing', (reason, deadline) => {
        const state = buildConnectedServiceAuthGroupObservedFailureMemberState({
            existing: {}, reason, retryAtMs: null, cooldownMs: 45_000, planType: null, observedAtMs: 1_000,
        });
        expect(state).toMatchObject({ lastFailureKind: reason, lastObservedAtMs: 1_000 });
        expect(state).not.toHaveProperty(deadline);
    });

    it('records the failed limiter and removes stale window metadata on later unqualified failures', () => {
        const failed = buildConnectedServiceAuthGroupObservedFailureMemberState({ existing: {},
            reason: 'usage_limit', providerLimitId: ' weekly ', retryAtMs: 90_000,
            cooldownMs: 30_000, planType: null, observedAtMs: 1_000 });
        expect(failed).toMatchObject({ lastFailureProviderLimitId: 'weekly' });
        for (const reason of ['usage_limit', 'auth_expired']) {
            expect(buildConnectedServiceAuthGroupObservedFailureMemberState({ existing: failed,
                reason, retryAtMs: null, cooldownMs: 30_000, planType: null, observedAtMs: 2_000,
            })).not.toHaveProperty('lastFailureProviderLimitId');
        }
    });

    it.each([
        { order: 'the unnamed report last', named: 1_000, unnamed: 1_400, namedFirst: true },
        { order: 'the unnamed report first', named: 1_400, unnamed: 1_000, namedFirst: false },
        { order: 'an older named report persisted last', named: 1_000, unnamed: 1_400, namedFirst: false },
    ])('keeps the failing window when a provider reports one rejection twice, with $order', ({ named, unnamed, namedFirst }) => {
        const rejection = { reason: 'usage_limit', retryAtMs: 90_000, cooldownMs: 30_000, planType: null };
        const reports = [
            { ...rejection, providerLimitId: 'weekly', observedAtMs: named },
            { ...rejection, providerLimitId: null, observedAtMs: unnamed },
        ];
        const [first, second] = namedFirst ? reports : [...reports].reverse();
        expect(buildConnectedServiceAuthGroupObservedFailureMemberState({ ...second!,
            existing: buildConnectedServiceAuthGroupObservedFailureMemberState({ ...first!, existing: {} }),
        })).toMatchObject({ lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'weekly',
            lastObservedAtMs: 1_400, quotaExhaustedUntilMs: 90_000 });
    });

    it('does not borrow the earlier window for an unnamed failure with a different reset', () => {
        expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
            existing: { lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'weekly',
                lastObservedAtMs: 1_000, quotaExhaustedUntilMs: 90_000 },
            reason: 'usage_limit', providerLimitId: null, retryAtMs: 95_000,
            cooldownMs: 30_000, planType: null, observedAtMs: 2_000,
        })).not.toHaveProperty('lastFailureProviderLimitId');
    });

    it.each([null, 6_000, 100_000_000])('records model entitlement with the provider deadline or configured cooldown (%s)', (retryAtMs) => {
        expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
            existing: {},
            reason: 'plan',
            limitCategory: 'plan_invalid',
            quotaScope: 'model',
            providerLimitId: 'gpt-5.6-sol',
            retryAtMs,
            cooldownMs: 30_000,
            autoDisablePlanInvalidAccounts: false,
            planType: 'free',
            observedAtMs: 1_000,
        })).toEqual(expect.objectContaining({
            lastFailureKind: 'plan',
            lastFailureCode: 'model_not_entitled',
            modelUnavailableUntilMsByModelId: {
                'gpt-5.6-sol': retryAtMs ?? 31_000,
            },
        }));
    });

    it('marks only exact model entitlement evidence for optional persistent disable', () => {
        expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
            existing: {}, reason: 'plan', limitCategory: 'plan_invalid', quotaScope: 'model',
            providerLimitId: 'gpt-5.6-sol', retryAtMs: null, cooldownMs: 30_000,
            autoDisablePlanInvalidAccounts: true, planType: 'free', observedAtMs: 1_000,
        })).toMatchObject({ autoDisabledReason: 'model_not_entitled' });
        const providerScoped = buildConnectedServiceAuthGroupObservedFailureMemberState({
            existing: {}, reason: 'permission_denied', limitCategory: 'plan_invalid', quotaScope: 'provider',
            providerLimitId: null, retryAtMs: null, cooldownMs: 30_000,
            autoDisablePlanInvalidAccounts: true, planType: 'free', observedAtMs: 1_000,
        });
        expect(providerScoped).toEqual(expect.objectContaining({
            planUnavailableUntilMs:
                31_000,
        }));
        expect(providerScoped).not.toHaveProperty('autoDisabledReason');
        expect(buildConnectedServiceAuthGroupObservedFailureMemberState({
            existing: {}, reason: 'plan', retryAtMs: 6_000, cooldownMs: 30_000,
            planType: 'free', observedAtMs: 1_000,
        })).toMatchObject({ planUnavailableUntilMs: 6_000 });
    });
});
