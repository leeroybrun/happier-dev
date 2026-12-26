import { clearConnectedServiceAuthGroupMemberRuntimeBlockers } from '@happier-dev/protocol/connect/connectedServiceAuthGroupMemberRuntimeStatePolicy';
import { compareConnectedServiceQuotaObservationRecency, isConnectedServiceQuotaObservationFresh } from '@happier-dev/protocol/connect/quotaObservationTime';
import type { ConnectedServiceQuotaSnapshotV1 } from '@happier-dev/protocol';

import { buildConnectedServiceAuthGroupRuntimeStateFromMeters } from '../quotas/projection';
import {
  connectedServiceAuthGroupMeterHasRemainingQuota as meterHasRemainingQuota,
  isConnectedServiceAuthGroupRateLimitMeter as isRateLimitMeter,
  isConnectedServiceAuthGroupUsageMeter as isQuotaMeter,
} from '../quotas/quotaUsability';
import type {
  ConnectedServiceAuthGroupMemberRuntimeState,
  ConnectedServiceAuthGroupPolicyV2,
  ConnectedServiceAuthGroupQuotaSnapshot,
} from '../selection/selectConnectedServiceAuthGroupCandidate';

function numberOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function snapshotProvesQuotaUsable(
  snapshot: ConnectedServiceAuthGroupQuotaSnapshot,
  requireExplicitUsageMeter: boolean,
): boolean {
  if (snapshot.exhausted || snapshot.planUnavailable) return false;
  const quotaMeters = (snapshot.meters ?? []).filter(isQuotaMeter);
  if (quotaMeters.length > 0) return quotaMeters.every(meterHasRemainingQuota);
  if (requireExplicitUsageMeter) return false;
  const remaining = numberOrNull(snapshot.effectiveRemainingPercent);
  return remaining !== null && remaining > 0;
}

function snapshotProvesRateLimitUsable(snapshot: ConnectedServiceAuthGroupQuotaSnapshot): boolean {
  const rateLimitMeters = (snapshot.meters ?? []).filter(isRateLimitMeter);
  return rateLimitMeters.length > 0 && rateLimitMeters.every(meterHasRemainingQuota);
}

function snapshotProvesRuntimeUsable(
  snapshot: ConnectedServiceAuthGroupQuotaSnapshot,
): boolean {
  if (snapshot.exhausted || snapshot.planUnavailable) return false;
  const quotaMeters = (snapshot.meters ?? []).filter(isQuotaMeter);
  if (
    quotaMeters.length > 0
    && !quotaMeters.every(meterHasRemainingQuota)
  ) {
    return false;
  }
  const rateLimitMeters =
    (snapshot.meters ?? []).filter(isRateLimitMeter);
  if (
    rateLimitMeters.length > 0
    && !rateLimitMeters.every(meterHasRemainingQuota)
  ) {
    return false;
  }
  if (
    quotaMeters.length > 0
    || rateLimitMeters.length > 0
  ) {
    return true;
  }
  const remaining =
    numberOrNull(snapshot.effectiveRemainingPercent);
  return remaining !== null && remaining > 0;
}

function isSnapshotNewerThanFailure(
  snapshot: ConnectedServiceAuthGroupQuotaSnapshot,
  state: ConnectedServiceAuthGroupMemberRuntimeState | null,
  nowMs: number,
): boolean {
  const lastObservedAtMs = numberOrNull(state?.lastObservedAtMs);
  return lastObservedAtMs === null || compareConnectedServiceQuotaObservationRecency({
    existingObservedAtMs: lastObservedAtMs,
    incomingObservedAtMs: snapshot.capturedAtMs,
    nowMs,
  }) === 'incoming_newer';
}

export function projectConnectedServiceQuotaSnapshotToAuthGroupQuotaEvidence(
  snapshot: ConnectedServiceQuotaSnapshotV1,
): ConnectedServiceAuthGroupQuotaSnapshot {
  return buildConnectedServiceAuthGroupRuntimeStateFromMeters({
    capturedAtMs: snapshot.fetchedAt,
    staleAfterMs: snapshot.staleAfterMs,
    meters: snapshot.meters,
  }).quotaSnapshot!;
}

export function reconcileMemberRuntimeStateWithFreshQuotaEvidence(params: Readonly<{
  state: ConnectedServiceAuthGroupMemberRuntimeState | null;
  quotaSnapshot: ConnectedServiceAuthGroupQuotaSnapshot | null;
  policy: ConnectedServiceAuthGroupPolicyV2;
  nowMs: number;
  authenticatedProbe?: boolean;
}>): ConnectedServiceAuthGroupMemberRuntimeState | null {
  const state = params.state;
  const quotaSnapshot = params.quotaSnapshot;
  if (!state || !quotaSnapshot || !isSnapshotNewerThanFailure(quotaSnapshot, state, params.nowMs)) return state;
  if (!isConnectedServiceQuotaObservationFresh({ observedAtMs: quotaSnapshot.capturedAtMs,
    nowMs: params.nowMs, maxAgeMs: quotaSnapshot.staleAfterMs })) return state;
  if (quotaSnapshot.planUnavailable) return state;
  const lastObservedAtMs = numberOrNull(state.lastObservedAtMs);
  const lastFailureWasUsage = state.lastFailureKind === 'usage_limit';
  const lastFailureWasRate = state.lastFailureKind === 'rate_limit';
  const noFailureKind = state.lastFailureKind === undefined || state.lastFailureKind === null;
  const quotaRetryAtMs = numberOrNull(state.quotaExhaustedUntilMs);
  const hasRateBlocker = numberOrNull(state.rateLimitedUntilMs) !== null;
  // Judge a probe at capture. An observation made during cooldown may still reflect the prior allowance.
  const capturedDuringCooldown = lastObservedAtMs !== null && lastObservedAtMs <= params.nowMs
    && quotaSnapshot.capturedAtMs < lastObservedAtMs + params.policy.cooldownMs;
  // The stored window describes the latest failure and only identifies a usage window for a usage failure.
  const failureLimitId = lastFailureWasUsage ? state.lastFailureProviderLimitId?.trim() : null;
  const matchingQuotaMeters = (quotaSnapshot.meters ?? []).filter(meter => isQuotaMeter(meter)
    && (!failureLimitId || meter.providerLimitId === failureLimitId));
  // Once the usage observation loses its window, a partial quota snapshot cannot replace its deadline.
  const quotaUsable = lastFailureWasUsage
    ? !capturedDuringCooldown && !quotaSnapshot.exhausted && matchingQuotaMeters.length > 0
      && matchingQuotaMeters.every(meter => meter.reliable !== false && meterHasRemainingQuota(meter))
    : (noFailureKind || (lastFailureWasRate && quotaRetryAtMs !== null))
      && (quotaRetryAtMs === null || quotaSnapshot.capturedAtMs >= quotaRetryAtMs)
      && snapshotProvesQuotaUsable(quotaSnapshot, false);
  const rateUsable = (lastFailureWasRate || noFailureKind || (lastFailureWasUsage && hasRateBlocker))
    && snapshotProvesRateLimitUsable(quotaSnapshot);
  if (
    params.authenticatedProbe
    && ((!lastFailureWasUsage && quotaRetryAtMs === null) || quotaUsable)
    && (quotaRetryAtMs === null || !hasRateBlocker || rateUsable)
    && snapshotProvesRuntimeUsable(quotaSnapshot)
  ) {
    const cleared = clearConnectedServiceAuthGroupMemberRuntimeBlockers(state);
    if (state.lastFailureKind === 'usage_limit' || state.lastFailureKind === 'rate_limit') {
      delete cleared.providerResetsAtMs;
    }
    // A generic authenticated quota response proves neither entitlement nor success for a rejected model.
    return { ...cleared,
      ...(state.modelUnavailableUntilMsByModelId ? { modelUnavailableUntilMsByModelId: state.modelUnavailableUntilMsByModelId } : {}),
      ...(state.autoDisabledReason ? { autoDisabledReason: state.autoDisabledReason } : {}),
    };
  }

  if (!quotaUsable && !rateUsable) return state;

  const next: {
    -readonly [Key in keyof ConnectedServiceAuthGroupMemberRuntimeState]: ConnectedServiceAuthGroupMemberRuntimeState[Key];
  } = { ...state };
  let changed = false;
  if (quotaUsable) {
    if (next.quotaExhaustedUntilMs !== undefined) {
      delete next.quotaExhaustedUntilMs;
      changed = true;
    }
    if (lastFailureWasUsage) {
      delete next.lastFailureKind;
      delete next.lastFailureProviderLimitId;
      delete next.lastObservedAtMs;
      changed = true;
    }
  }
  if (rateUsable) {
    if (next.rateLimitedUntilMs !== undefined) {
      delete next.rateLimitedUntilMs;
      changed = true;
    }
    if (lastFailureWasRate) {
      delete next.lastFailureKind;
      delete next.lastFailureProviderLimitId;
      delete next.lastObservedAtMs;
      changed = true;
    }
  }
  if ((quotaUsable && (lastFailureWasUsage || noFailureKind))
    || (rateUsable && (lastFailureWasRate || noFailureKind))) {
    for (const key of ['cooldownStartedAtMs', 'cooldownUntilMs', 'exhaustedUntilMs'] as const) {
      if (next[key] !== undefined) {
        delete next[key];
        changed = true;
      }
    }
  }
  if ((quotaUsable || rateUsable) && next.providerResetsAtMs !== undefined) {
    delete next.providerResetsAtMs;
    changed = true;
  }
  return changed ? next : state;
}
