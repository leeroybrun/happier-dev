import { describe, expect, it } from 'vitest';

import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2 } from '../selection/selectConnectedServiceAuthGroupCandidate';
import type { ConnectedServiceAuthGroupQuotaSnapshot } from '../selection/selectConnectedServiceAuthGroupCandidate';
import { reconcileMemberRuntimeStateWithFreshQuotaEvidence } from './memberRuntimeState';

it.each([false, true])('keeps an unidentified usage window blocked across rate recovery (authenticated=%s)', authenticatedProbe => {
  // The replay restored the usage deadline while keeping the newer rate observation.
  const state = {
    lastFailureKind: 'rate_limit',
    lastFailureProviderLimitId: 'session',
    lastObservedAtMs: 20_000,
    quotaExhaustedUntilMs: 90_000,
    rateLimitedUntilMs: 80_000,
  };
  const quotaSnapshot = {
    capturedAtMs: 52_000,
    staleAfterMs: 60_000,
    meters: [{ meterId: 'session', providerLimitId: 'session',
      limitCategory: 'usage_limit' as const, remainingPct: 80, resetAtMs: null }],
  };
  const evidence = { state, quotaSnapshot, nowMs: 52_000, policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, authenticatedProbe };
  expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence(evidence)).toBe(state);

  const usableRate = { meterId: 'minute', providerLimitId: 'minute',
    limitCategory: 'rate_limit' as const, remainingPct: 80, resetAtMs: null };
  const mixedEvidence = { ...evidence, quotaSnapshot: { ...quotaSnapshot,
    meters: [...quotaSnapshot.meters, usableRate] } };
  const rateRecovered = reconcileMemberRuntimeStateWithFreshQuotaEvidence(mixedEvidence);
  expect(rateRecovered).toEqual({ quotaExhaustedUntilMs: 90_000 });
  expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({
    ...mixedEvidence, state: rateRecovered, nowMs: 90_000,
  })).toBe(rateRecovered);
  expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({
    ...mixedEvidence, state: rateRecovered, nowMs: 90_000,
    quotaSnapshot: { ...quotaSnapshot, capturedAtMs: 90_000 },
  })).toEqual({});
});

it.each([
  { evidence: 'an idle window without a reading', fiveHour: null, sevenDay: 100, cleared: true },
  { evidence: 'a spent readable window', fiveHour: 0, sevenDay: 100, cleared: false },
  { evidence: 'no readable window at all', fiveHour: null, sevenDay: null, cleared: false },
  { evidence: 'an allowance counted in units', fiveHour: null, sevenDay: { remaining: 12 }, cleared: true },
  { evidence: 'a spent allowance counted in units', fiveHour: 80, sevenDay: { remaining: 0 }, cleared: false },
])('judges an unidentified usage block by its readable windows: $evidence', ({ fiveHour, sevenDay, cleared }) => {
  const meter = (id: string, left: number | null | { remaining: number }) => ({
    meterId: id, providerLimitId: id, limitCategory: 'usage_limit' as const, resetAtMs: null, reliable: left !== null,
    ...(typeof left === 'object' && left !== null ? { remainingPct: null, remaining: left.remaining } : { remainingPct: left }),
  });
  const usageFailure = { lastFailureKind: 'usage_limit', lastObservedAtMs: 1_000, quotaExhaustedUntilMs: 90_000_000 };
  // The same readings settle a leftover deadline whose failure kind is no longer known.
  const leftover = { quotaExhaustedUntilMs: 70_000 };
  for (const state of [usageFailure, leftover]) {
    for (const authenticatedProbe of [false, true]) {
      expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({
        state, authenticatedProbe, policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, nowMs: 80_000,
        quotaSnapshot: { capturedAtMs: 80_000, staleAfterMs: 60_000,
          meters: [meter('five_hour', fiveHour), meter('seven_day', sevenDay)] },
      })).toEqual(cleared ? {} : state);
    }
  }
});

it.each([false, true])('clears an independent rate deadline while a known usage window is still blocked (authenticated=%s)', authenticatedProbe => {
  const state = {
    lastFailureKind: 'usage_limit',
    lastFailureProviderLimitId: 'weekly',
    lastObservedAtMs: 20_000,
    quotaExhaustedUntilMs: 90_000,
    rateLimitedUntilMs: 80_000,
  };
  expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({
    state,
    quotaSnapshot: {
      capturedAtMs: 52_000,
    staleAfterMs: 60_000,
      meters: [{ meterId: 'minute', providerLimitId: 'minute',
        limitCategory: 'rate_limit', remainingPct: 80, resetAtMs: null }],
    },
    nowMs: 52_000, policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, authenticatedProbe,
  })).toEqual({
    lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'weekly',
    lastObservedAtMs: 20_000, quotaExhaustedUntilMs: 90_000,
  });
});

describe('reconcileMemberRuntimeStateWithFreshQuotaEvidence', () => {
  it.each([false, true])('clears same-window exhaustion at the policy cooldown boundary (authenticated=%s)', authenticatedProbe => {
    const state = { lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'weekly',
      lastObservedAtMs: 1_000, quotaExhaustedUntilMs: 100_000, providerResetsAtMs: 100_000 };
    expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({ state,
      quotaSnapshot: { capturedAtMs: 31_000, staleAfterMs: 60_000, meters: [{ meterId: 'weekly',
        providerLimitId: 'weekly', limitCategory: 'usage_limit', remainingPct: 80, resetAtMs: null }] },
      policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, nowMs: 31_000, authenticatedProbe,
    })).toEqual({});
  });

  it.each([false, true])('retains failure exhaustion for mismatched, unreliable, early or stale quota (authenticated=%s)', authenticatedProbe => {
    const state = { lastFailureKind: 'usage_limit', lastFailureProviderLimitId: 'weekly',
      lastObservedAtMs: 1_000, quotaExhaustedUntilMs: 100_000 };
    const snapshot: ConnectedServiceAuthGroupQuotaSnapshot = { capturedAtMs: 31_000, staleAfterMs: 60_000,
      effectiveRemainingPercent: 80, meters: [{ meterId: 'weekly', providerLimitId: 'weekly',
        limitCategory: 'usage_limit', remainingPct: 80, resetAtMs: null }] };
    for (const quotaSnapshot of [
      { ...snapshot, meters: [{ ...snapshot.meters![0], providerLimitId: 'session' }] },
      { ...snapshot, meters: [{ ...snapshot.meters![0], reliable: false }] },
      { ...snapshot, capturedAtMs: 30_999 },
      { ...snapshot, capturedAtMs: 31_001 },
      { ...snapshot, staleAfterMs: 0 },
      { ...snapshot, meters: [] },
    ]) {
      expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({ state, quotaSnapshot,
        policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, nowMs: 31_000, authenticatedProbe,
      })).toBe(state);
    }
    expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({ state, quotaSnapshot: snapshot,
      policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2, nowMs: 91_000, authenticatedProbe,
    })).toBe(state);
  });

  it('PORT-PS-AB keeps learned model exclusions after a generic authenticated quota success', () => {
    expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({
      state: { lastFailureKind: 'plan', lastObservedAtMs: 100, cooldownUntilMs: 5_000,
        autoDisabledReason: 'model_not_entitled', modelUnavailableUntilMsByModelId: { 'restricted-model': 100_000 } },
      quotaSnapshot: { capturedAtMs: 1_000, staleAfterMs: 60_000, effectiveRemainingPercent: 80, exhausted: false },
      nowMs: 1_000, authenticatedProbe: true,
      policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
    })).toMatchObject({ autoDisabledReason: 'model_not_entitled',
      modelUnavailableUntilMsByModelId: { 'restricted-model': 100_000 } });
  });

  it('lets current quota evidence supersede a failure timestamp poisoned by a future clock', () => {
    expect(reconcileMemberRuntimeStateWithFreshQuotaEvidence({
      state: {
        lastFailureKind: 'usage_limit',
        lastObservedAtMs: 100_000,
        quotaExhaustedUntilMs: 200_000,
      },
      quotaSnapshot: {
        staleAfterMs: 60_000,
        capturedAtMs: 10_000,
        effectiveMeterId: 'weekly',
        effectiveRemainingPercent: 80,
        meters: [{
          meterId: 'weekly',
          limitCategory: 'usage_limit',
          remainingPct: 80,
          resetAtMs: null,
          providerLimitId: 'weekly',
        }],
      },
      policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
      nowMs: 10_000,
    })).toEqual({});
  });
});
