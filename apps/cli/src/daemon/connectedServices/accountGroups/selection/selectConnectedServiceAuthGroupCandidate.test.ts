import { describe, expect, it } from 'vitest';

import { ConnectedServiceAuthGroupPolicyV2Schema } from '@happier-dev/protocol/connect/connected-service-schemas';
import { ConnectedServicePoolSelectionV1Schema } from '@happier-dev/protocol/connect/connectedServicePoolSelection';
import { SessionSpawnLaunchErrorV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnLaunchErrorV1';
import type { ConnectedServiceQuotaMeterV1, ProviderAccountSubscriptionV1 } from '@happier-dev/protocol';
import { mapCodexRateLimitSnapshotToUsageMeters } from '../../../../../../../packages/plugins/codex/src/agent/auth/services/quota/rateLimitSnapshot';
import { buildConnectedServiceAuthGroupRuntimeStateFromMeters } from '../quotas/projection';
import { resolveRuntimeAuthRecoveryResultDisposition } from '../../runtimeAuth/resolveRuntimeAuthRecoveryResultDisposition';

import {
  DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
  hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason,
  isConnectedServiceAuthGroupProviderLimitSelected,
  isConnectedServiceAuthGroupSoftSwitchCandidateMeaningfullyBetter,
  resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence,
  selectConnectedServiceAuthGroupCandidate,
  resolveConnectedServiceAuthGroupQuotaResetCandidates,
  type ConnectedServiceAuthGroupMemberRuntimeState,
} from './selectConnectedServiceAuthGroupCandidate';

const basePolicy = DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2;

describe('expiry-first selection', () => {
  function state(left: number, reset: number | null, subscription?: ProviderAccountSubscriptionV1) {
    return buildConnectedServiceAuthGroupRuntimeStateFromMeters({
      staleAfterMs: 60_000,
      capturedAtMs: 1_000,
      subscription,
      meters: [{ meterId: 'weekly', label: 'Weekly', used: null, limit: null, unit: 'unknown',
        remainingPct: left, utilizationPct: 100 - left, resetsAt: reset, status: 'ok', details: {},
        windowDurationMs: 604_800_000 }],
    });
  }

  it('skips an observed exhausted account until its known reset even after the snapshot ages out', () => {
    const resolve = (nowMs: number) => selectConnectedServiceAuthGroupCandidate({
      nowMs, activeProfileId: 'primary', allowCurrentProfileRetry: true, policy: basePolicy,
      members: [member('primary', 1, 1), member('backup', 2, 2)],
      memberStatesByProfileId: new Map([['primary', state(0, 120_000)], ['backup', state(40, 150_000)]]),
    });
    const before = resolve(61_001);
    expect(before.selected?.profileId).toBe('backup');
    expect(before.excluded).toContainEqual({ profileId: 'primary', reason: 'quota_exhausted', retryAtMs: 120_000 });
    expect(resolve(120_000).excluded).toEqual([]);
  });

  it('reports which exhausted account has the first known quota retry', () => {
    const resolve = (nowMs: number, primaryRetryAtMs: number | null = 150_000) => {
      const { nextQuotaResetAtMs, ...selection } = selectConnectedServiceAuthGroupCandidate({
        nowMs, activeProfileId: 'primary', allowCurrentProfileRetry: true, policy: basePolicy,
        members: [member('primary', 1, 1), member('backup', 2, 2)],
        memberStatesByProfileId: new Map([['primary', state(0, primaryRetryAtMs)], ['backup', state(0, 120_000)]]),
      });
      return { ...ConnectedServicePoolSelectionV1Schema.parse(selection), nextQuotaResetAtMs };
    };

    const beforeRetry = resolve(61_001);
    expect(beforeRetry.selected).toBeNull();
    expect(beforeRetry.excluded).toEqual(expect.arrayContaining([
      { profileId: 'primary', reason: 'quota_exhausted', retryAtMs: 150_000 },
      { profileId: 'backup', reason: 'quota_exhausted', retryAtMs: 120_000 },
    ]));
    expect(beforeRetry).toMatchObject({
      nextQuotaRetry: { profileId: 'backup', retryAtMs: 120_000 },
      nextQuotaResetAtMs: 120_000,
    });

    const withUnknownRetry = resolve(2_000, null);
    expect(withUnknownRetry.excluded).toContainEqual({ profileId: 'primary', reason: 'quota_exhausted', retryAtMs: null });
    expect(withUnknownRetry).toMatchObject({ selected: null, nextQuotaRetry: { profileId: 'backup', retryAtMs: 120_000 } });

    const atRetry = resolve(120_000);
    expect(atRetry.selected?.profileId).toBe('backup');
    expect(atRetry).not.toHaveProperty('nextQuotaRetry');
  });

  it.each(['quota_probe_deferred', 'quota_evidence_unavailable', 'not_meaningfully_better'] as const)(
    'preserves the selector reason %s through public pool and launch diagnostics', (reason) => {
      const result = selectConnectedServiceAuthGroupCandidate({
        nowMs: 1_000, activeProfileId: 'primary', allowCurrentProfileRetry: false,
        policy: { ...basePolicy, softSwitchRemainingPercent: 10 },
        members: [member('primary', 1, 1), member('backup', 2, 2)],
        memberStatesByProfileId: new Map([
          ['primary', state(5, 10_000)],
          ['backup', reason === 'quota_evidence_unavailable' ? {} : state(5, 20_000)],
        ]),
        ...(reason === 'quota_probe_deferred' ? { quotaProbeDeferredUntilMsByProfileId: new Map([['backup', 2_000]]) } : {}),
        ...(reason === 'quota_evidence_unavailable' ? { requireFreshQuotaEvidence: true } : {}),
        ...(reason === 'not_meaningfully_better' ? { reason: 'soft_threshold' } : {}),
      });
      expect(result.selected).toBeNull();
      expect(result.excluded).toContainEqual(expect.objectContaining({ profileId: 'backup', reason }));
      expect(ConnectedServicePoolSelectionV1Schema.parse(result).excluded).toEqual(result.excluded);
      expect(SessionSpawnLaunchErrorV1Schema.parse({ kind: 'launch_error', code: 'no_eligible_member',
        message: 'No connected account is available', connectedAccountPool: {
          serviceId: 'happier.agent.codex/openai-codex', excluded: result.excluded,
        } }).connectedAccountPool?.excluded).toEqual(result.excluded);
    },
  );

  it.each([
    { current: 'exhausted', reason: 'soft_threshold' },
    { current: 'unproven', reason: 'usage_limit' },
    { current: 'unproven', reason: 'soft_threshold' },
  ])('admits a proven allowance after $current current-member evidence ($reason)', ({ current, reason }) => {
    const result = selectConnectedServiceAuthGroupCandidate({
      reason, nowMs: 1_000, activeProfileId: 'current', allowCurrentProfileRetry: true,
      requireFreshQuotaEvidence: true, policy: basePolicy,
      members: [member('current', 1, 1), member('backup', 2, 2)],
      memberStatesByProfileId: new Map([
        ['current', current === 'exhausted' ? state(0, 10_000) : {}],
        ['backup', state(14, 20_000)],
      ]),
    });
    expect(result.selected?.profileId).toBe('backup');
    expect(result.decisionTrace.candidates.find(candidate => candidate.profileId === 'backup')?.quotaEvidence.status).toBe('fresh');
  });

  it('projects comparator preference separately from sticky selection and input-order exclusions', () => {
    const input = {
      nowMs: 1_000, activeProfileId: 'fresh',
      allowCurrentProfileRetry: true, policy: basePolicy,
      members: [member('fresh', 1, 1), { ...member('disabled', 0, 0), enabled: false }, member('early', 2, 2)],
      memberStatesByProfileId: new Map([
        ['early', state(40, 10_000)], ['fresh', state(95, 20_000)],
      ]),
    };
    const result = selectConnectedServiceAuthGroupCandidate(input);
    expect(result.selected?.profileId).toBe('fresh');
    expect(result.decisionTrace).toMatchObject({
      strategy: 'expiry_first', selectionBasis: 'active_stickiness', sticky: true,
      orderedEligibleCandidates: [
        { profileId: 'early', preferenceDeadlineMs: 10_000, leastLimitedScore: 40 },
        { profileId: 'fresh', preferenceDeadlineMs: 20_000, leastLimitedScore: 95 },
      ],
    });
    expect(result.excluded).toEqual([{ profileId: 'disabled', reason: 'disabled' }]);
    expect(result.decisionTrace.candidates.find((candidate) => candidate.profileId === 'early')?.quotaEvidence.status).toBe('fresh');
    const switching = selectConnectedServiceAuthGroupCandidate({ ...input, allowCurrentProfileRetry: false });
    expect(switching.decisionTrace.orderedEligibleCandidates.map((candidate) => candidate.profileId)).toEqual(['early']);
    expect(switching.selected?.profileId).toBe('early');
    expect(switching.decisionTrace.sticky).toBe(false);
  });

  it('reports manual selection without inventing an eligible preference', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000, activeProfileId: 'fresh',
      policy: { ...basePolicy, strategy: 'manual' }, members: [member('fresh', 1, 1)],
      memberStatesByProfileId: new Map([['fresh', state(95, 20_000)]]),
    });
    expect(result.selected).toBeNull();
    expect(result.decisionTrace).toMatchObject({
      strategy: 'manual', selectionBasis: 'manual_strategy', sticky: false, orderedEligibleCandidates: [],
    });
  });

  it.each([
    { name: 'earlier long allowance reset', left: 40, reset: 10_000, expected: 'early' },
    { name: 'adequate headroom before urgency', left: 14, reset: 10_000, expected: 'fresh' },
    { name: 'least-limited recovery below the threshold', left: 5, reset: 10_000, otherLeft: 10, expected: 'fresh' },
    { name: 'fresh nonrenewing subscription', left: 40, reset: 30_000, renewal: 'off', end: 5_000, expected: 'early' },
    { name: 'renewing periods are not expiry', left: 40, reset: 30_000, renewal: 'on', end: 5_000, expected: 'fresh' },
    { name: 'independently stale subscription', left: 40, reset: 30_000, renewal: 'off', end: 5_000, stale: true, expected: 'fresh' },
    { name: 'passed subscription date', left: 40, reset: 30_000, renewal: 'off', end: 900, expected: 'fresh' },
    { name: 'missing reset', left: 40, reset: null, expected: 'fresh' },
    { name: 'passed reset', left: 40, reset: 900, expected: 'fresh' },
  ] as const)('default uses $name', (scenario) => {
    const subscription: ProviderAccountSubscriptionV1 | undefined = 'renewal' in scenario && scenario.renewal !== undefined
      ? { status: 'subscribed', renewal: scenario.renewal, observedAtMs: 'stale' in scenario ? 0 : 1_000,
        staleAfterMs: 'stale' in scenario ? 500 : 300_000, currentPeriodEndAtMs: scenario.end } : undefined;
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000, activeProfileId: null, policy: basePolicy,
      members: [member('early', 2, 2), member('fresh', 1, 1)],
      memberStatesByProfileId: new Map([
        ['early', state(scenario.left, scenario.reset, subscription)],
        ['fresh', state('otherLeft' in scenario ? scenario.otherLeft ?? 95 : 95, 20_000)],
      ]),
    });
    expect(result.selected?.profileId).toBe(scenario.expected);
  });

  it.each([
    { nowMs: 1_499, expected: 'early' },
    { nowMs: 1_500, expected: 'fresh' },
    { nowMs: 1_501, expected: 'fresh' },
  ])('uses the subscription deadline only while the observation is fresh at $nowMs ms', ({ nowMs, expected }) => {
    const subscription: ProviderAccountSubscriptionV1 = {
      status: 'subscribed', renewal: 'off', observedAtMs: 1_000, staleAfterMs: 500, currentPeriodEndAtMs: 5_000,
    };
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs, activeProfileId: null, policy: basePolicy,
      members: [member('early', 2, 2), member('fresh', 1, 1)],
      memberStatesByProfileId: new Map([
        ['early', state(40, 30_000, subscription)],
        ['fresh', state(95, 20_000)],
      ]),
    });
    expect(result.selected?.profileId).toBe(expected);
  });

  it('does not promote estimated headroom when selecting a pool-specific allowance', () => {
    const early = state(95, 2_000);
    const fresh = state(40, 20_000);
    const input = { nowMs: 1_000, activeProfileId: null,
      policy: { ...basePolicy, quotaLimitSelection: { mode: 'selected' as const, providerLimitIds: ['long'] } },
      members: [member('early', 1, 1), member('fresh', 2, 2)],
      memberStatesByProfileId: new Map([
        ['early', { ...early, subscription: { status: 'subscribed' as const, renewal: 'off' as const,
          observedAtMs: 1_000, staleAfterMs: 300_000, currentPeriodEndAtMs: 2_000 },
          quotaSnapshot: { ...early.quotaSnapshot!, effectiveRemainingPercent: null,
            meters: [{ ...early.quotaSnapshot!.meters![0]!, providerLimitId: 'long', reliable: false }] } }],
        ['fresh', { ...fresh, quotaSnapshot: { ...fresh.quotaSnapshot!,
          meters: [{ ...fresh.quotaSnapshot!.meters![0]!, providerLimitId: 'long' }] } }],
      ]),
    };
    expect(selectConnectedServiceAuthGroupCandidate(input).selected?.profileId).toBe('fresh');
  });

  it('keeps a healthy current account and ranks only the pool-selected allowance on a swap', () => {
    const early = state(40, 10_000);
    const fresh = state(95, 20_000);
    const shortMeter = { meterId: 'session', limitCategory: 'usage_limit' as const, remainingPct: 95,
      resetAtMs: 2_000, providerLimitId: 'short', windowDurationMs: 18_000_000 };
    const states = new Map([
      ['early', { ...early, quotaSnapshot: { ...early.quotaSnapshot!, meters: [
        { ...early.quotaSnapshot!.meters![0]!, providerLimitId: 'long' }, { ...shortMeter, resetAtMs: 15_000 },
      ] } }],
      ['fresh', { ...fresh, quotaSnapshot: { ...fresh.quotaSnapshot!, meters: [
        { ...fresh.quotaSnapshot!.meters![0]!, providerLimitId: 'long' }, shortMeter,
      ] } }],
    ]);
    const input = { nowMs: 1_000, activeProfileId: null,
      policy: basePolicy, members: [member('early', 2, 2), member('fresh', 1, 1)], memberStatesByProfileId: states };
    expect(selectConnectedServiceAuthGroupCandidate(input).selected?.profileId).toBe('early');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input, activeProfileId: 'fresh', allowCurrentProfileRetry: true }).selected?.profileId).toBe('fresh');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input, policy: { ...basePolicy,
      quotaLimitSelection: { mode: 'selected', providerLimitIds: ['short'] },
    } }).selected?.profileId).toBe('fresh');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input, policy: { ...basePolicy, strategy: 'least_limited' } }).selected?.profileId).toBe('fresh');
  });
});

describe('a used-up account in a pool with hand-picked limits', () => {
  const nowMs = 100_000;
  const spent = (resetAtMs: number, capturedAtMs = nowMs - 100): ConnectedServiceAuthGroupMemberRuntimeState => ({
    providerResetsAtMs: 20_000,
    quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs, effectiveRemainingPercent: 0, meters: [
      { meterId: 'session', limitCategory: 'usage_limit', remainingPct: 0, resetAtMs, providerLimitId: 'short' },
      { meterId: 'weekly', limitCategory: 'usage_limit', remainingPct: 0, resetAtMs: 20_000, providerLimitId: 'long' },
    ] },
  });
  const select = (first: ConnectedServiceAuthGroupMemberRuntimeState) => selectConnectedServiceAuthGroupCandidate({
    nowMs, activeProfileId: 'first', allowCurrentProfileRetry: true,
    policy: { ...basePolicy, quotaLimitSelection: { mode: 'selected', providerLimitIds: ['short'] } },
    members: [member('first', 1, 1), member('second', 2, 2)],
    memberStatesByProfileId: new Map([['first', first], ['second', spent(5_000_000)]]),
  });

  it('is asked again soon when it still reads used up after the reset of a picked limit', () => {
    const { selected, excluded } = select(spent(99_500));
    expect(selected).toBeNull();
    expect(excluded).toContainEqual({ profileId: 'first', reason: 'quota_exhausted', retryAtMs: 99_500 });
    expect(resolveRuntimeAuthRecoveryResultDisposition({ nowMs, classificationResetsAtMs: 99_500,
      classificationProfileId: 'first', classificationFailureKind: 'usage_limit',
      result: { status: 'no_eligible_member', groupExhausted: true, activeProfileId: 'first', generation: 1, excluded },
    })).toMatchObject({ kind: 'durable_wait', nextRetryAtMs: nowMs + 30_000 });
  });

  it('is free to use when that reading is older than its freshness and the reset has passed', () => {
    expect(select(spent(99_500, 1_000)).excluded).not.toContainEqual(expect.objectContaining({ profileId: 'first' }));
  });
});

describe('quota reset admission', () => {
  const exhausted: ConnectedServiceAuthGroupMemberRuntimeState = {
    quotaSnapshot: {
      staleAfterMs: 60_000,
      capturedAtMs: 900,
      effectiveRemainingPercent: 0,
      meters: [{ meterId: 'weekly', limitCategory: 'usage_limit', remainingPct: 0, resetAtMs: 100_000, providerLimitId: null }],
    },
  };
  const resolve = (backup: ConnectedServiceAuthGroupMemberRuntimeState) => resolveConnectedServiceAuthGroupQuotaResetCandidates({
    nowMs: 1_000,
    activeProfileId: 'primary',
    policy: basePolicy,
    members: [member('primary', 1, 1), member('backup', 2, 2)],
    memberStatesByProfileId: new Map([['primary', exhausted], ['backup', backup]]),
  });

  it('admits exhausted usable accounts including the current member, but not reconnect-required members', () => {
    expect(resolve(exhausted).map((candidate) => candidate.profileId)).toEqual(['primary', 'backup']);
    expect(resolve({ ...exhausted, credentialHealthStatus: 'needs_reauth' }).map((candidate) => candidate.profileId)).toEqual(['primary']);
  });

  it('offers banked free resets before falling back to a credits-only account', () => {
    expect(resolve({ quotaSnapshot: { ...exhausted.quotaSnapshot!, creditsAvailable: true } })
      .map((candidate) => candidate.profileId)).toEqual(['primary', 'backup']);
    expect(resolve({ quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveRemainingPercent: 40,
      meters: [{ meterId: 'weekly', limitCategory: 'usage_limit', remainingPct: 40, resetAtMs: 100_000, providerLimitId: null }] } }))
      .toEqual([]);
  });

  it('offers an account for a reset only when a limit the pool selected is used up', () => {
    const offered = (selected: string) => resolveConnectedServiceAuthGroupQuotaResetCandidates({
      nowMs: 1_000, activeProfileId: 'backup',
      policy: { ...basePolicy, quotaLimitSelection: { mode: 'selected', providerLimitIds: [selected] } },
      members: [member('backup', 1, 1)],
      memberStatesByProfileId: new Map([['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, meters: [
        { meterId: 'weekly', providerLimitId: 'seven_day', limitCategory: 'usage_limit', remainingPct: 0, resetAtMs: 100_000 },
        { meterId: 'session', providerLimitId: 'five_hour', limitCategory: 'usage_limit', remainingPct: 50, resetAtMs: 100_000 },
      ] } }]]),
    }).map(candidate => candidate.profileId);
    expect(offered('seven_day')).toEqual(['backup']);
    expect(offered('five_hour')).toEqual([]);
  });

  it('does not turn unknown evidence, transient cooldown, or capacity backoff into quota exhaustion', () => {
    expect(resolve({})).toEqual([]);
    expect(resolve({ cooldownUntilMs: 2_000 })).toEqual([]);
    expect(resolve({ capacityLimitedUntilMs: 2_000 })).toEqual([]);
    expect(resolve({ ...exhausted, quotaSnapshot: { ...exhausted.quotaSnapshot!, capturedAtMs: 0 } })).toHaveLength(2);
    expect(resolve({ ...exhausted, quotaSnapshot: { ...exhausted.quotaSnapshot!, capturedAtMs: -100_000 } })).toEqual([]);
  });

  it('does not spend a usage reset for a rate-limit-only exhausted member', () => {
    expect(resolve({ quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveRemainingPercent: 0, meters: [
      { meterId: 'requests', limitCategory: 'rate_limit', remainingPct: 0, resetAtMs: 2_000, providerLimitId: null },
    ] } })).toEqual([]);
  });
});

function member(profileId: string, priority: number, createdAtMs: number) {
  return {
    profileId,
    priority,
    createdAtMs,
    enabled: true,
  };
}

describe('DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2', () => {
  it('is derived from the protocol schema default and stays in lockstep with it', () => {
    // Split-brain hygiene: the daemon default must not diverge from the protocol schema default.
    // Deriving from the schema means a schema-default change (e.g. strategy flip) flows through
    // automatically, with no hand-copied literal to drift.
    expect(DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2.strategy).toBe(
      ConnectedServiceAuthGroupPolicyV2Schema.parse({}).strategy,
    );
    expect(DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2).toEqual(
      ConnectedServiceAuthGroupPolicyV2Schema.parse({}),
    );
  });
});

describe('pool quota-limit selection', () => {
  const selectedWeeklyPolicy = {
    ...basePolicy,
    strategy: 'least_limited' as const,
    quotaLimitSelection: {
      mode: 'selected' as const,
      providerLimitIds: ['weekly'],
    },
  };

  function quotaState(weekly: number | null, spark: number | null): ConnectedServiceAuthGroupMemberRuntimeState {
    return {
      quotaSnapshot: {
        staleAfterMs: 60_000,
        capturedAtMs: 900,
        effectiveMeterId: 'spark',
        effectiveRemainingPercent: spark,
        exhausted: spark === 0,
        meters: [
          { meterId: 'weekly-window', limitCategory: 'usage_limit', remainingPct: weekly, resetAtMs: 10_000, providerLimitId: 'weekly' },
          { meterId: 'spark-window', limitCategory: 'usage_limit', remainingPct: spark, resetAtMs: 20_000, providerLimitId: 'spark' },
        ],
      },
    };
  }

  it('ranks and exhausts candidates from only the selected provider limits', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: null,
      policy: selectedWeeklyPolicy,
      members: [member('weekly-healthy', 1, 1), member('weekly-exhausted', 2, 2)],
      memberStatesByProfileId: new Map([
        ['weekly-healthy', quotaState(40, 0)],
        ['weekly-exhausted', quotaState(0, 100)],
      ]),
    });

    expect(result.selected?.profileId).toBe('weekly-healthy');
    expect(result.selected?.leastLimitedScore).toBe(40);
    expect(result.excluded).toContainEqual({
      profileId: 'weekly-exhausted',
      reason: 'quota_exhausted',
      retryAtMs: 10_000,
    });
  });

  it('keeps selected-but-unreported limits unknown instead of falling back to every meter', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: null,
      policy: {
        ...selectedWeeklyPolicy,
        quotaLimitSelection: { mode: 'selected', providerLimitIds: ['not-reported'] },
      },
      members: [member('only', 1, 1)],
      memberStatesByProfileId: new Map([['only', quotaState(0, 95)]]),
    });

    expect(result.selected).toMatchObject({ profileId: 'only', leastLimitedScore: null });
    expect(result.excluded).toEqual([]);
    expect(result.decisionTrace.candidates[0]?.quotaEvidence).toMatchObject({
      status: 'fresh',
      remainingPercent: null,
      exhausted: false,
    });
  });

  it('uses the same selected limits for soft-source evidence', () => {
    expect(resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence({
      activeProfileId: 'active',
      policy: selectedWeeklyPolicy,
      memberStatesByProfileId: new Map([['active', quotaState(12, 100)]]),
      nowMs: 1_000,
    })).toEqual({
      status: 'at_or_below_threshold',
      remainingPercent: 12,
      thresholdPercent: 15,
    });
  });

  it('uses selected candidate meters after an actual rejection on an unselected allowance', () => {
    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'usage_limit',
      providerLimitId: 'spark',
      policy: selectedWeeklyPolicy,
      profileId: 'candidate',
      nowMs: 1_000,
      memberStatesByProfileId: new Map([['candidate', quotaState(40, 100)]]),
    })).toBe(true);
    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'usage_limit',
      providerLimitId: 'weekly',
      policy: selectedWeeklyPolicy,
      profileId: 'candidate',
      nowMs: 1_000,
      memberStatesByProfileId: new Map([['candidate', quotaState(40, 0)]]),
    })).toBe(true);
  });

  it('keeps unknown hard-failure allowance identity participating for backward-compatible recovery', () => {
    expect(isConnectedServiceAuthGroupProviderLimitSelected({
      policy: selectedWeeklyPolicy,
      providerLimitId: null,
    })).toBe(true);
    expect(isConnectedServiceAuthGroupProviderLimitSelected({
      policy: selectedWeeklyPolicy,
      providerLimitId: 'spark',
    })).toBe(false);
  });

  it('does not apply quota-family selection to auth or entitlement failures', () => {
    for (const reason of ['auth_expired', 'plan']) {
      expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
        reason,
        providerLimitId: 'model-not-in-quota-policy',
        policy: selectedWeeklyPolicy,
        profileId: 'candidate',
        nowMs: 1_000,
        memberStatesByProfileId: new Map([['candidate', quotaState(40, 0)]]),
      })).toBe(true);
    }
  });
});

describe('resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence measured quota', () => {
  const softPolicy = { ...basePolicy, softSwitchRemainingPercent: 20 };
  function activeStates(remainingPercent: number): Map<string, ConnectedServiceAuthGroupMemberRuntimeState> {
    return new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['active', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: remainingPercent } }],
    ]);
  }




  it('keeps measured quota above the threshold', () => {
    const evidence = resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence({
      activeProfileId: 'active',
      policy: softPolicy,
      memberStatesByProfileId: activeStates(30),
      nowMs: 1_000,
    });
    expect(evidence).toEqual({ status: 'above_threshold', remainingPercent: 30, thresholdPercent: 20 });
  });

  it('uses measured quota at or below the threshold', () => {
    const evidence = resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence({
      activeProfileId: 'active',
      policy: softPolicy,
      memberStatesByProfileId: activeStates(15),
      nowMs: 1_000,
    });
    expect(evidence).toEqual({ status: 'at_or_below_threshold', remainingPercent: 15, thresholdPercent: 20 });
  });

  it('keeps stale low source evidence actionable only until its known quota reset boundary', () => {
    const memberStatesByProfileId = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([[
      'active',
      {
        quotaSnapshot: {
          staleAfterMs: 1_000,
          capturedAtMs: 1_000,
          effectiveMeterId: 'weekly',
          effectiveRemainingPercent: 5,
          meters: [{
            meterId: 'weekly',
            limitCategory: 'usage_limit',
            remainingPct: 5,
            resetAtMs: 20_000,
            providerLimitId: 'weekly',
          }],
        },
      },
    ]]);
    const input = {
      activeProfileId: 'active',
      policy: softPolicy,
      memberStatesByProfileId,
    } as const;

    expect(resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence({
      ...input,
      nowMs: 10_000,
    })).toEqual({
      status: 'at_or_below_threshold',
      remainingPercent: 5,
      thresholdPercent: 20,
    });
    expect(resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence({
      ...input,
      nowMs: 20_000,
    })).toEqual({ status: 'unknown', reason: 'missing_fresh_quota_snapshot' });
  });

  it('does not extend stale low source evidence when the effective quota reset is unknown', () => {
    expect(resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence({
      activeProfileId: 'active',
      policy: softPolicy,
      memberStatesByProfileId: new Map([[
        'active',
        {
          quotaSnapshot: {
            staleAfterMs: 1_000,
            capturedAtMs: 1_000,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 5,
            meters: [{
              meterId: 'weekly',
              limitCategory: 'usage_limit' as const,
              remainingPct: 5,
              resetAtMs: null,
              providerLimitId: 'weekly',
            }],
          },
        },
      ]]),
      nowMs: 10_000,
    })).toEqual({ status: 'unknown', reason: 'missing_fresh_quota_snapshot' });
  });
});

describe('selectConnectedServiceAuthGroupCandidate', () => {
  it('reports the active failed member’s reset without selecting it on initial recovery', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      activeProfileId: 'active',
      nowMs: 1_000,
      reason: 'usage_limit',
      policy: { ...basePolicy, strategy: 'priority' },
      members: [member('active', 0, 0), member('backup', 1, 1)],
      memberStatesByProfileId: new Map([
        ['active', { quotaExhaustedUntilMs: 120_000 }],
        ['backup', { quotaExhaustedUntilMs: 240_000 }],
      ]),
    });
    expect(result.selected).toBeNull();
    expect(result.excluded).toContainEqual({ profileId: 'active', reason: 'current_active', retryAtMs: 120_000 });
  });

  it('does not treat the active profile as a meaningfully better soft-switch target', () => {
    expect(isConnectedServiceAuthGroupSoftSwitchCandidateMeaningfullyBetter({
      activeProfileId: 'active',
      candidate: {
        ...member('active', 1, 1),
        leastLimitedScore: 95,
      },
      policy: {
        ...basePolicy,
        softSwitchRemainingPercent: 20,
      },
    })).toBe(false);
  });

  it('selects the next eligible member by priority', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority' },
      members: [
        member('active', 1, 1),
        member('backup-b', 20, 2),
        member('backup-a', 10, 3),
      ],
      memberStatesByProfileId: new Map(),
    });

    expect(result.selected?.profileId).toBe('backup-a');
  });

  it('ranks least-limited candidates by normalized quota headroom', () => {
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['low', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 25 } }],
      ['high', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 75 } }],
      ['medium', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'model:gpt-5', effectiveRemainingPercent: 60 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'least_limited' },
      members: [
        member('low', 1, 1),
        member('medium', 1, 2),
        member('high', 1, 3),
      ],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('high');
  });

  it('restores the priority-primary member once its limit reset has landed when autoRestorePrimaryWhenReset is enabled', () => {
    // We soft-switched away from the priority-primary earlier because it hit a usage limit. Its
    // provider reset has now landed (providerResetsAtMs <= now) and a fresh healthy snapshot proves
    // headroom. The current `backup` is above the soft-switch threshold, so without restore the
    // group would stay on `backup`; restore must override that and re-pin the recovered primary.
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['primary', {
        providerResetsAtMs: 500,
        lastFailureKind: 'usage_limit',
        lastObservedAtMs: 400,
        quotaSnapshot: {
          staleAfterMs: 60_000,
          capturedAtMs: 900,
          effectiveMeterId: 'weekly',
          effectiveRemainingPercent: 60,
          meters: [{
            meterId: 'weekly',
            limitCategory: 'usage_limit',
            remainingPct: 60,
            resetAtMs: null,
            providerLimitId: 'weekly',
          }],
        },
      }],
      ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 80 } }],
      ['other', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 90 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'backup',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'priority', autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 15, cooldownMs: 500 },
      members: [member('primary', 10, 1), member('backup', 20, 2), member('other', 30, 3)],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('primary');
  });

  it.each([
    {},
    { lastFailureKind: 'usage_limit', providerResetsAtMs: null },
    { lastFailureKind: 'usage_limit', providerResetsAtMs: 500 },
    { providerResetsAtMs: 5_000 },
  ])('restores fresh healthy primary quota after an automatic fallback without reset history (%j)', (failureState) => {
    const input = {
      nowMs: 1_000,
      activeProfileId: 'backup',
      allowCurrentProfileRetry: true,
      lastSwitchReason: 'usage_limit',
      lastSwitchAt: 400,
      policy: { ...basePolicy, strategy: 'priority' as const, autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 0 },
      members: [member('primary', 100, 1), member('backup', 200, 2)],
      memberStatesByProfileId: new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
        ['primary', { ...failureState, quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveRemainingPercent: 37 } }],
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveRemainingPercent: 9 } }],
      ]),
    };
    expect(selectConnectedServiceAuthGroupCandidate(input).selected?.profileId).toBe('primary');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input, lastSwitchReason: 'manual' }).selected?.profileId).toBe('backup');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input, lastSwitchAt: 950 }).selected?.profileId).toBe('backup');
  });

  it('restores a recovered higher-priority member while the first member remains exhausted', () => {
    const input = {
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      lastSwitchReason: 'usage_limit',
      lastSwitchAt: 400,
      policy: { ...basePolicy, strategy: 'priority' as const, autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 0 },
      members: [member('active', 300, 3), member('primary', 100, 1), member('recovered', 200, 2)],
      memberStatesByProfileId: new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
        ['primary', { quotaSnapshot: { staleAfterMs: 500, capturedAtMs: 900, effectiveRemainingPercent: 0, exhausted: true } }],
        ['recovered', { quotaSnapshot: { staleAfterMs: 500, capturedAtMs: 900, effectiveRemainingPercent: 42 } }],
        ['active', { quotaSnapshot: { staleAfterMs: 500, capturedAtMs: 900, effectiveRemainingPercent: 5 } }],
      ]),
    };
    const result = selectConnectedServiceAuthGroupCandidate(input);
    expect(result.selected?.profileId).toBe('recovered');
    expect(result.decisionTrace.candidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ profileId: 'primary', decision: 'excluded', exclusionReason: 'quota_exhausted' }),
      expect.objectContaining({ profileId: 'recovered', decision: 'selected' }),
    ]));

    expect(selectConnectedServiceAuthGroupCandidate({ ...input, lastSwitchReason: 'manual' }).selected?.profileId).toBe('active');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input, lastSwitchAt: 950 }).selected?.profileId).toBe('active');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input,
      policy: { ...input.policy, autoRestorePrimaryWhenReset: false },
    }).selected?.profileId).toBe('active');
    expect(selectConnectedServiceAuthGroupCandidate({ ...input,
      members: input.members.map((candidate) => candidate.profileId === 'recovered' ? { ...candidate, priority: 400 } : candidate),
    }).selected?.profileId).toBe('active');

    for (const recoveredState of [
      { quotaSnapshot: { staleAfterMs: 500, capturedAtMs: 100, effectiveRemainingPercent: 42 } },
      { quotaSnapshot: { staleAfterMs: 500, capturedAtMs: 900, effectiveRemainingPercent: 0 } },
      { credentialHealthStatus: 'needs_reauth', quotaSnapshot: { staleAfterMs: 500, capturedAtMs: 900, effectiveRemainingPercent: 42 } },
    ] satisfies ConnectedServiceAuthGroupMemberRuntimeState[]) {
      expect(selectConnectedServiceAuthGroupCandidate({ ...input,
        memberStatesByProfileId: new Map([...input.memberStatesByProfileId, ['recovered', recoveredState]]),
      }).selected?.profileId).toBe('active');
    }

    const legacyInput = { ...input, lastSwitchReason: undefined };
    expect(selectConnectedServiceAuthGroupCandidate(legacyInput).selected?.profileId).toBe('active');
    expect(selectConnectedServiceAuthGroupCandidate({ ...legacyInput,
      memberStatesByProfileId: new Map([...input.memberStatesByProfileId, ['recovered', {
        ...input.memberStatesByProfileId.get('recovered'), lastFailureKind: 'usage_limit', providerResetsAtMs: 500,
      }]]),
    }).selected?.profileId).toBe('recovered');
  });

  it('does not restore the primary when autoRestorePrimaryWhenReset is disabled (default)', () => {
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['primary', {
        providerResetsAtMs: 500,
        lastFailureKind: 'usage_limit',
        lastObservedAtMs: 400,
        quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 60 },
      }],
      ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 80 } }],
      ['other', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 90 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'backup',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'priority', autoRestorePrimaryWhenReset: false, softSwitchRemainingPercent: 15 },
      members: [member('primary', 10, 1), member('backup', 20, 2), member('other', 30, 3)],
      memberStatesByProfileId: states,
    });

    // Restore disabled → the above-threshold current `backup` is retained (no re-pin to primary).
    expect(result.selected?.profileId).toBe('backup');
  });

  it('F3: does not restore-pin the primary under least_limited strategy (headroom ranking wins)', () => {
    // Under least_limited there is no fixed "primary"; enabling autoRestore must NOT convert the
    // pool into oldest/lowest-priority pinning over a higher-headroom candidate.
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['primary', {
        providerResetsAtMs: 500,
        lastFailureKind: 'usage_limit',
        lastObservedAtMs: 400,
        quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 60 },
      }],
      ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 40 } }],
      ['other', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 90 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'backup',
      policy: { ...basePolicy, strategy: 'least_limited', autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 15, cooldownMs: 100 },
      members: [member('primary', 10, 1), member('backup', 20, 2), member('other', 30, 3)],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('other');
  });

  it('F2: does not restore-revert a manual choice when the primary was never limited', () => {
    // Priority strategy, autoRestore on, but the primary carries no landed provider reset / limiter
    // history — the user simply made `backup` active. Restore must NOT bounce that choice back.
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['primary', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 60 } }],
      ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 80 } }],
      ['other', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 90 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'backup',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'priority', autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 15 },
      members: [member('primary', 10, 1), member('backup', 20, 2), member('other', 30, 3)],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('backup');
  });

  it('F2: does not restore-revert to the primary while its limit reset has not yet landed', () => {
    // Primary was limited but its provider reset is still in the future (has not landed): it is not
    // yet a safe restore target, so the above-threshold current member is retained.
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['primary', {
        providerResetsAtMs: 5_000,
        lastFailureKind: 'usage_limit',
        lastObservedAtMs: 400,
        quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 60 },
      }],
      ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 80 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'backup',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'priority', autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 15 },
      members: [member('primary', 10, 1), member('backup', 20, 2)],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('backup');
  });

  it('F1: fails closed and does not restore a primary whose headroom is unknown (stale/missing snapshot)', () => {
    // Primary was limited and its reset landed, but there is no fresh snapshot, so its headroom is
    // unknown. Restoring on unknown evidence risks an immediate soft-switch-away (flap); treat
    // unknown as not-safe-to-restore and retain the above-threshold current member.
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['primary', {
        providerResetsAtMs: 500,
        lastFailureKind: 'usage_limit',
        lastObservedAtMs: 400,
      }],
      ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 80 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'backup',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'priority', autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 15, cooldownMs: 100 },
      members: [member('primary', 10, 1), member('backup', 20, 2)],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('backup');
  });

  it('does not restore a primary that is at/below the soft-switch threshold (avoids restore-then-flap)', () => {
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['primary', {
        providerResetsAtMs: 500,
        lastFailureKind: 'usage_limit',
        lastObservedAtMs: 400,
        quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 5 },
      }],
      ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 80 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'backup',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'priority', autoRestorePrimaryWhenReset: true, softSwitchRemainingPercent: 15 },
      members: [member('primary', 10, 1), member('backup', 20, 2)],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('backup');
  });

  it('ranks least-limited candidates by generic effective meter headroom', () => {
    const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
      ['gemini-daily', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 30 } }],
      ['future-model', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'model:gpt-6', effectiveRemainingPercent: 65 } }],
      ['weekly', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 5 } }],
    ]);

    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'least_limited' },
      members: [
        member('weekly', 1, 1),
        member('gemini-daily', 1, 2),
        member('future-model', 1, 3),
      ],
      memberStatesByProfileId: states,
    });

    expect(result.selected?.profileId).toBe('future-model');
  });

  it('temporarily excludes recently observed usage-limit failures when no reset timestamp was available', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'least_limited', cooldownMs: 500 },
      members: [
        member('recently-limited', 1, 1),
        member('healthy', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        // No fresh quota snapshot on the recently-limited member: a healthy snapshot captured AFTER
        // the failure would (correctly) clear the recent-limiter blocker via
        // reconcileMemberRuntimeStateWithFreshQuotaEvidence — this test pins the no-fresh-evidence
        // exclusion window.
        ['recently-limited', {
          lastFailureKind: 'usage_limit',
          lastObservedAtMs: 750,
        }],
        ['healthy', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 30 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('healthy');
    expect(result.excluded).toContainEqual({
      profileId: 'recently-limited',
      reason: 'quota_exhausted',
      retryAtMs: 1_250,
    });
  });

  it('honors provider reset timestamps as cooldown floors', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: {
        ...basePolicy,
        strategy: 'priority',
        cooldownMs: 100,
        honorProviderResetsAt: true,
      },
      members: [
        member('reset-later', 1, 1),
        member('ready', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['reset-later', { cooldownStartedAtMs: 500, providerResetsAtMs: 2_000 }],
      ]),
    });

    expect(result.selected?.profileId).toBe('ready');
    expect(result.excluded).toContainEqual({
      profileId: 'reset-later',
      reason: 'cooldown',
      retryAtMs: 2_000,
    });
  });

  it('does not treat provider reset timestamps as cooldowns without a blocking state', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: {
        ...basePolicy,
        strategy: 'priority',
        honorProviderResetsAt: true,
      },
      members: [
        member('active', 1, 1),
        member('healthy-backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['healthy-backup', {
          providerResetsAtMs: 2_000,
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 88,
          },
        }],
      ]),
    });

    expect(result.selected?.profileId).toBe('healthy-backup');
    expect(result.excluded).not.toContainEqual(expect.objectContaining({
      profileId: 'healthy-backup',
      reason: 'cooldown',
    }));
  });

  it('clears stale cooldown blockers when fresh usable quota evidence proves the member is healthy', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      policy: {
        ...basePolicy,
        strategy: 'least_limited',
        cooldownMs: 30_000,
        honorProviderResetsAt: true,
        softSwitchRemainingPercent: 15,
      },
      members: [
        member('active', 1, 1),
        member('backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['active', {
          cooldownStartedAtMs: 900,
          cooldownUntilMs: 60_000,
          providerResetsAtMs: 60_000,
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 950,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 52,
          },
        }],
        ['backup', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 950,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 90,
          },
        }],
      ]),
    });

    expect(result.selected?.profileId).toBe('active');
    expect(result.excluded).not.toContainEqual(expect.objectContaining({
      profileId: 'active',
      reason: 'cooldown',
    }));
  });

  it('starts on the current low-quota member when no safe better candidate exists', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'least_limited', softSwitchRemainingPercent: 15 },
      members: [
        member('active', 1, 1),
        member('backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['active', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 10 } }],
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, exhausted: true }, providerResetsAtMs: 5_000 }],
      ]),
    });

    expect(result.selected?.profileId).toBe('active');
    expect(result.excluded).toContainEqual({
      profileId: 'backup',
      reason: 'quota_exhausted',
      retryAtMs: 5_000,
    });
  });

  it('switches from a low-quota current member only when a safe better candidate exists', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'least_limited', softSwitchRemainingPercent: 15 },
      members: [
        member('active', 1, 1),
        member('backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['active', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 10 } }],
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 75 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('backup');
  });

  it('does not treat a future-dated quota observation as fresh soft-switch evidence', () => {
    expect(resolveConnectedServiceAuthGroupSoftSwitchSourceEvidence({
      activeProfileId: 'active',
      policy: {
        ...basePolicy,
        softSwitchRemainingPercent: 15,
      },
      memberStatesByProfileId: new Map([[
        'active',
        {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 10_000,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 0,
          },
        },
      ]]),
      nowMs: 1_000,
    })).toEqual({ status: 'unknown', reason: 'missing_fresh_quota_snapshot' });
  });

  it('soft-switches from a low-quota current member under priority strategy when a safer candidate exists', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'priority', softSwitchRemainingPercent: 15 },
      members: [
        member('active', 1, 1),
        member('backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['active', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 10 } }],
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 75 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('backup');
  });

  it('keeps the current member when it is above the soft-switch threshold', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'least_limited', softSwitchRemainingPercent: 15 },
      members: [
        member('active', 1, 1),
        member('backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['active', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 50 } }],
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 90 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('active');
  });

  it('keeps the current member below threshold when candidates are not better', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'least_limited', softSwitchRemainingPercent: 15 },
      members: [
        member('active', 1, 1),
        member('backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['active', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 10 } }],
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'weekly', effectiveRemainingPercent: 5 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('active');
  });

  it('separates capacity backoff from account quota exhaustion', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority' },
      members: [
        member('active', 1, 1),
        member('capacity-limited', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['capacity-limited', { capacityLimitedUntilMs: 5_000 }],
      ]),
    });

    expect(result.selected).toBeNull();
    expect(result.excluded).toContainEqual({
      profileId: 'capacity-limited',
      reason: 'capacity_limited',
      retryAtMs: 5_000,
    });
    expect(result.excluded).not.toContainEqual(expect.objectContaining({
      profileId: 'capacity-limited',
      reason: 'quota_exhausted',
    }));
  });

  it('excludes persisted quota and rate exhaustion from selector ranking after restart', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'least_limited' },
      members: [
        member('quota-exhausted', 1, 1),
        member('rate-limited', 2, 2),
        member('healthy', 3, 3),
      ],
      memberStatesByProfileId: new Map([
        ['quota-exhausted', { quotaExhaustedUntilMs: 5_000 }],
        ['rate-limited', { rateLimitedUntilMs: 4_000 }],
        ['healthy', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 30 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('healthy');
    expect(result.excluded).toEqual(expect.arrayContaining([
      { profileId: 'quota-exhausted', reason: 'quota_exhausted', retryAtMs: 5_000 },
      { profileId: 'rate-limited', reason: 'quota_exhausted', retryAtMs: 4_000 },
    ]));
  });

  it('uses fresh usable quota evidence instead of stale persisted quota exhaustion in the same selection pass', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority', cooldownMs: 500 },
      members: [
        member('was-blocked', 1, 1),
        member('fallback', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['was-blocked', {
          quotaExhaustedUntilMs: 10_000,
          providerResetsAtMs: 10_000,
          lastFailureKind: 'usage_limit',
          lastObservedAtMs: 400,
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 75,
            meters: [{
              meterId: 'weekly',
              limitCategory: 'usage_limit',
              remainingPct: 75,
              resetAtMs: null,
              providerLimitId: 'weekly',
            }],
          },
        }],
        ['fallback', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 50,
          },
        }],
      ]),
    });

    expect(result.selected?.profileId).toBe('was-blocked');
    expect(result.excluded).not.toContainEqual(expect.objectContaining({
      profileId: 'was-blocked',
    }));
  });

  it('does not use generic headroom to erase an exact usage-limit failure without a matching usage meter', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority', cooldownMs: 500 },
      members: [
        member('reported-exhausted', 1, 1),
        member('fallback', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['reported-exhausted', {
          quotaExhaustedUntilMs: 10_000,
          lastFailureKind: 'usage_limit',
          lastObservedAtMs: 500,
          providerResetsAtMs: 10_000,
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'generic',
            effectiveRemainingPercent: 99,
          },
        }],
        ['fallback', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 50,
          },
        }],
      ]),
    });

    expect(result.selected?.profileId).toBe('fallback');
    expect(result.excluded).toContainEqual(expect.objectContaining({
      profileId: 'reported-exhausted',
      reason: 'quota_exhausted',
    }));
  });

  it('preserves a true exhausted quota meter even when another fresh meter has headroom', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority' },
      members: [
        member('weekly-exhausted', 1, 1),
        member('fallback', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['weekly-exhausted', {
          quotaExhaustedUntilMs: 10_000,
          providerResetsAtMs: 10_000,
          lastFailureKind: 'usage_limit',
          lastObservedAtMs: 800,
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'primary',
            effectiveRemainingPercent: 91,
            meters: [
              {
                meterId: 'primary',
                limitCategory: 'usage_limit',
                remainingPct: 91,
                resetAtMs: null,
                providerLimitId: 'primary',
              },
              {
                meterId: 'weekly',
                limitCategory: 'usage_limit',
                remainingPct: 0,
                resetAtMs: 5_000,
                providerLimitId: 'weekly',
              },
            ],
          },
        }],
        ['fallback', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 50,
          },
        }],
      ]),
    });

    expect(result.selected?.profileId).toBe('fallback');
    expect(result.excluded).toContainEqual({
      profileId: 'weekly-exhausted',
      reason: 'quota_exhausted',
      retryAtMs: 5_000,
    });
  });

  it('does not let unknown quota outrank known healthy quota', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'least_limited' },
      members: [
        member('unknown', 1, 1),
        member('healthy', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['healthy', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 60 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('healthy');
  });

  it('allows quota-unknown targets only for hard usage-limit recovery', () => {
    const emptyStates = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>();

    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'usage_limit',
      profileId: 'fallback',
      nowMs: 1_000,
      memberStatesByProfileId: emptyStates,
    })).toBe(true);
    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'same_provider_account_exhausted',
      profileId: 'fallback',
      nowMs: 1_000,
      memberStatesByProfileId: emptyStates,
    })).toBe(true);
    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'soft_threshold',
      profileId: 'fallback',
      nowMs: 1_000,
      memberStatesByProfileId: emptyStates,
    })).toBe(false);
    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'same_provider_account_exhausted',
      profileId: 'fallback',
      nowMs: 1_000,
      memberStatesByProfileId: new Map([
        ['fallback', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 0,
          },
        }],
      ]),
    })).toBe(false);
    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'usage_limit',
      profileId: 'fallback',
      nowMs: 1_000,
      memberStatesByProfileId: new Map([
        ['fallback', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 0,
          },
        }],
      ]),
    })).toBe(false);
  });

  it('excludes auth, plan, and validation blockers from quota ranking', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'least_limited' },
      members: [
        member('auth-blocked', 1, 1),
        member('plan-blocked', 2, 2),
        member('validation-blocked', 3, 3),
        member('healthy', 4, 4),
      ],
      memberStatesByProfileId: new Map([
        ['auth-blocked', { authInvalidUntilMs: 5_000 }],
        ['plan-blocked', { planUnavailableUntilMs: 5_000 }],
        ['validation-blocked', { validationBlockedUntilMs: 5_000 }],
        ['healthy', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 40 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('healthy');
    expect(result.excluded).toEqual(expect.arrayContaining([
      { profileId: 'auth-blocked', reason: 'auth_invalid', retryAtMs: 5_000 },
      { profileId: 'plan-blocked', reason: 'plan_unavailable', retryAtMs: 5_000 },
      { profileId: 'validation-blocked', reason: 'validation_blocked', retryAtMs: 5_000 },
    ]));
  });

  it('excludes a member only for the model whose entitlement cooldown is active', () => {
    const input = {
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: basePolicy,
      members: [member('restricted', 1, 1), member('fallback', 2, 2)],
      memberStatesByProfileId: new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
        ['restricted', { modelUnavailableUntilMsByModelId: { 'gpt-5.6-sol': 86_401_000 } }],
      ]),
    };

    expect(selectConnectedServiceAuthGroupCandidate({
      ...input,
      providerLimitId: 'gpt-5.6-sol',
    })).toMatchObject({
      selected: { profileId: 'fallback' },
      excluded: expect.arrayContaining([
        { profileId: 'restricted', reason: 'plan_unavailable', retryAtMs: 86_401_000 },
      ]),
    });
    expect(selectConnectedServiceAuthGroupCandidate({
      ...input,
      providerLimitId: 'gpt-5.6-codex',
    }).selected?.profileId).toBe('restricted');
  });

  it('does not make auth- or capacity-blocked profiles selectable from quota headroom alone', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 10_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'least_limited' },
      members: [
        member('stale-auth-blocked', 1, 1),
        member('lower-headroom', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['stale-auth-blocked', {
          authInvalidUntilMs: 60_000,
          capacityLimitedUntilMs: 60_000,
          credentialHealthStatus: 'needs_reauth',
          lastFailureKind: 'auth_expired',
          lastObservedAtMs: 1_000,
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 9_500,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 92,
            meters: [{
              meterId: 'weekly',
              limitCategory: 'usage_limit',
              remainingPct: 92,
              resetAtMs: 60_000,
              providerLimitId: 'weekly',
            }],
          },
        }],
        ['lower-headroom', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 9_500,
            effectiveMeterId: 'weekly',
            effectiveRemainingPercent: 40,
          },
        }],
      ]),
    });

    expect(result.selected?.profileId).toBe('lower-headroom');
    expect(result.excluded).toContainEqual(expect.objectContaining({
      profileId: 'stale-auth-blocked',
      reason: 'auth_invalid',
    }));
  });

  it('excludes reconnect-required credential health from automatic selection', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority' },
      members: [
        member('reauth', 1, 1),
        member('healthy', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['reauth', { credentialHealthStatus: 'needs_reauth' } as ConnectedServiceAuthGroupMemberRuntimeState],
      ]),
    });

    expect(result.selected?.profileId).toBe('healthy');
    expect(result.excluded).toContainEqual({
      profileId: 'reauth',
      reason: 'auth_invalid',
    });
  });

  it('keeps retryable credential-health states selectable while excluding reconnect-required health', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority' },
      members: [
        member('refreshing', 1, 1),
        member('retryable-refresh-failed', 2, 2),
        member('reauth', 3, 3),
        member('healthy', 4, 4),
      ],
      memberStatesByProfileId: new Map([
        ['refreshing', { credentialHealthStatus: 'refreshing' }],
        ['retryable-refresh-failed', { credentialHealthStatus: 'refresh_failed_retryable' }],
        ['reauth', { credentialHealthStatus: 'needs_reauth' }],
        ['healthy', { credentialHealthStatus: 'connected' }],
      ]),
    });

    expect(result.selected?.profileId).toBe('refreshing');
    expect(result.excluded).toEqual(expect.arrayContaining([
      { profileId: 'reauth', reason: 'auth_invalid' },
    ]));
    expect(result.excluded).not.toEqual(expect.arrayContaining([
      { profileId: 'refreshing', reason: 'auth_invalid' },
      { profileId: 'retryable-refresh-failed', reason: 'auth_invalid' },
    ]));
  });

  it('excludes snapshot-level eligibility blockers from candidate selection', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'priority' },
      members: [
        member('active', 1, 1),
        member('plan-blocked', 2, 2),
        member('capacity-limited', 3, 3),
        member('healthy', 4, 4),
      ],
      memberStatesByProfileId: new Map([
        ['plan-blocked', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            meters: [{
              meterId: 'plan',
              limitCategory: 'plan_invalid',
              remainingPct: null,
              resetAtMs: null,
              providerLimitId: 'plan',
            }],
          },
        }],
        ['capacity-limited', {
          quotaSnapshot: {
            staleAfterMs: 60_000,
            capturedAtMs: 900,
            meters: [{
              meterId: 'capacity',
              limitCategory: 'capacity',
              remainingPct: null,
              resetAtMs: 5_000,
              providerLimitId: 'capacity',
            }],
          },
        }],
        ['healthy', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 40 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('healthy');
    expect(result.excluded).toEqual(expect.arrayContaining([
      expect.objectContaining({ profileId: 'plan-blocked', reason: 'plan_unavailable' }),
      { profileId: 'capacity-limited', reason: 'capacity_limited', retryAtMs: 5_000 },
    ]));
  });

  it('does not treat non-quota snapshot unavailability as quota exhaustion', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      allowCurrentProfileRetry: true,
      policy: { ...basePolicy, strategy: 'least_limited' },
      members: [
        member('active', 1, 1),
        member('backup', 2, 2),
      ],
      memberStatesByProfileId: new Map([
        ['active', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, planUnavailable: true } }],
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: 900, effectiveMeterId: 'daily', effectiveRemainingPercent: 20 } }],
      ]),
    });

    expect(result.selected?.profileId).toBe('active');
    expect(result.excluded).not.toContainEqual(expect.objectContaining({
      profileId: 'active',
      reason: 'quota_exhausted',
    }));
  });

  it('never auto-selects for manual strategy', () => {
    const result = selectConnectedServiceAuthGroupCandidate({
      nowMs: 1_000,
      activeProfileId: 'active',
      policy: { ...basePolicy, strategy: 'manual' },
      members: [member('backup', 1, 1)],
      memberStatesByProfileId: new Map(),
    });

    expect(result.selected).toBeNull();
    expect(result.reason).toBe('manual_strategy');
  });
});


describe('PORT-PS-AB selector admission', () => {
  it.each(['unknown', 'stale', 'below_threshold'] as const)('rejects a soft-threshold alternative with %s evidence', evidence => {
    const request = { nowMs: 1_000_000, activeProfileId: 'primary', reason: 'soft_threshold',
      policy: { ...basePolicy, autoSwitch: true, softSwitchRemainingPercent: 15 },
      members: [{ profileId: 'backup', enabled: true, priority: 1, createdAtMs: 1 }],
      memberStatesByProfileId: new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>(evidence === 'unknown' ? [] : [
        ['backup', { quotaSnapshot: { staleAfterMs: 60_000, capturedAtMs: evidence === 'stale' ? 1 : 1_000_000,
          effectiveRemainingPercent: evidence === 'below_threshold' ? 10 : 100, exhausted: false } }],
      ]) };
    expect(selectConnectedServiceAuthGroupCandidate(request).selected).toBeNull();
    expect(selectConnectedServiceAuthGroupCandidate({ ...request, reason: 'usage_limit' }).selected?.profileId).toBe('backup');
  });

  it('unions live models with both classified model fields', () => {
    const request = { nowMs: 1_000, activeProfileId: 'primary', requiredModelIds: ['live-model'], modelId: 'other-model', providerLimitId: 'classified-model',
      policy: basePolicy, members: [{ profileId: 'backup', enabled: true, priority: 1, createdAtMs: 1 }],
      memberStatesByProfileId: new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
        ['backup', { modelUnavailableUntilMsByModelId: { 'classified-model': 100_000 } }],
      ]) };
    expect(selectConnectedServiceAuthGroupCandidate(request).selected).toBeNull();
    expect(selectConnectedServiceAuthGroupCandidate({ ...request, providerLimitId: undefined }).selected?.profileId).toBe('backup');
  });
});

it.each([
  { limitId: 'codex', weeklyOnly: false },
  { limitId: undefined, weeklyOnly: false },
  { limitId: 'codex', weeklyOnly: true },
])('leaves an account whose selected weekly limit is used up (limit $limitId, weekly-only plan $weeklyOnly)', ({ limitId, weeklyOnly }) => {
  const reading = (weeklyUsedPercent: number) => buildConnectedServiceAuthGroupRuntimeStateFromMeters({
    capturedAtMs: 900, staleAfterMs: 60_000,
    meters: mapCodexRateLimitSnapshotToUsageMeters({ rateLimits: {
      ...(limitId ? { limitId } : {}),
      [weeklyOnly ? 'secondary' : 'primary']: weeklyOnly ? null
        : { usedPercent: 10, windowDurationMins: 300, resetsAt: 1_800_000_000 },
      [weeklyOnly ? 'primary' : 'secondary']: { usedPercent: weeklyUsedPercent, windowDurationMins: 10_080, resetsAt: 1_800_000_000 },
    } }),
  });
  const selection = selectConnectedServiceAuthGroupCandidate({
    nowMs: 1_000, activeProfileId: 'spent', allowCurrentProfileRetry: true,
    policy: { ...basePolicy, quotaLimitSelection: { mode: 'selected', providerLimitIds: ['weekly'] } },
    members: [member('spent', 1, 1), member('backup', 2, 2)],
    memberStatesByProfileId: new Map([['spent', reading(100)], ['backup', reading(40)]]),
  });
  expect(selection.selected?.profileId).toBe('backup');
  expect(selection.excluded).toContainEqual(expect.objectContaining({ profileId: 'spent', reason: 'quota_exhausted' }));
});

describe('provider credits keep spent accounts usable', () => {
  const nowMs = 1_000;
  const window = (remainingPct: number): ConnectedServiceQuotaMeterV1 => ({
    meterId: 'weekly', label: 'Weekly', used: null, limit: null, unit: 'unknown',
    utilizationPct: 100 - remainingPct, remainingPct, resetsAt: 500_000, resetAtMs: 500_000,
    status: 'ok', confidence: 'exact', details: {},
  });
  const codexQuotasWithCredits = (balance: number, spendControlReached = false) => mapCodexRateLimitSnapshotToUsageMeters({
    primary: { usedPercent: 100 },
    credits: { hasCredits: true, unlimited: false, balance: String(balance) },
    spendControlReached,
  });
  const project = (meters: readonly ConnectedServiceQuotaMeterV1[]): ConnectedServiceAuthGroupMemberRuntimeState =>
    buildConnectedServiceAuthGroupRuntimeStateFromMeters({ capturedAtMs: 900, staleAfterMs: 60_000, meters });
  const states = new Map<string, ConnectedServiceAuthGroupMemberRuntimeState>([
    ['credits-only', project(codexQuotasWithCredits(16_845))],
    ['spent', project(codexQuotasWithCredits(0))],
    ['included', project([window(30)])],
  ]);
  const select = (params: Partial<Parameters<typeof selectConnectedServiceAuthGroupCandidate>[0]> = {}) =>
    selectConnectedServiceAuthGroupCandidate({
      nowMs,
      activeProfileId: null,
      policy: ConnectedServiceAuthGroupPolicyV2Schema.parse({ strategy: 'priority' }),
      members: [member('credits-only', 1, 1), member('spent', 2, 2), member('included', 3, 3)],
      memberStatesByProfileId: states,
      ...params,
    });

  it('ranks included quota before credits-only and excludes accounts with neither', () => {
    const selection = select();
    expect(ConnectedServicePoolSelectionV1Schema.safeParse(selection).success).toBe(true);
    expect(selection.selected?.profileId).toBe('included');
    expect(selection.excluded).toEqual([expect.objectContaining({ profileId: 'spent', reason: 'quota_exhausted' })]);
    expect(selection.decisionTrace.orderedEligibleCandidates.map((candidate) => candidate.profileId))
      .toEqual(['included', 'credits-only']);
    expect(select({ members: [member('credits-only', 1, 1), member('spent', 2, 2)] }).selected?.profileId).toBe('credits-only');
  });

  it('keeps a working credits-only account instead of moving it to a spent account', () => {
    expect(select({
      activeProfileId: 'credits-only',
      allowCurrentProfileRetry: true,
      members: [member('spent', 1, 1), member('credits-only', 2, 2)],
    }).selected?.profileId).toBe('credits-only');
    expect(hasConnectedServiceAuthGroupCandidateEvidenceForSwitchReason({
      reason: 'usage_limit', profileId: 'credits-only', nowMs, memberStatesByProfileId: states,
    })).toBe(true);
  });

  it('keeps the provider usage-limit error authoritative over credit headroom', () => {
    const limited = new Map(states);
    limited.set('credits-only', {
      ...states.get('credits-only')!,
      lastFailureKind: 'usage_limit',
      lastObservedAtMs: 950,
      quotaExhaustedUntilMs: 400_000,
    });
    const selection = select({
      activeProfileId: 'credits-only',
      allowCurrentProfileRetry: true,
      reason: 'usage_limit',
      memberStatesByProfileId: limited,
      members: [member('credits-only', 1, 1), member('included', 2, 2)],
    });
    expect(selection.selected?.profileId).toBe('included');
    expect(selection.excluded).toContainEqual(expect.objectContaining({ profileId: 'credits-only', reason: 'quota_exhausted' }));
  });

  it('excludes credit-funded accounts when rate limits or spend controls block them', () => {
    const members = [member('credits-only', 1, 1), member('included', 2, 2)];
    for (const blockedQuotas of [
      codexQuotasWithCredits(16_845, true),
      [...codexQuotasWithCredits(16_845), { ...window(0), meterId: 'rate', details: { limitCategory: 'rate_limit' as const } }],
    ]) {
      const limited = new Map(states).set('credits-only', project(blockedQuotas));
      const selection = select({ members, memberStatesByProfileId: limited });
      expect(selection.selected?.profileId).toBe('included');
      expect(selection.excluded).toContainEqual(expect.objectContaining({ profileId: 'credits-only', reason: 'quota_exhausted' }));
    }
  });
});
