import type {
  ConnectedServiceAuthGroupQuotaMeterSnapshot,
  ConnectedServiceAuthGroupQuotaSnapshot,
} from '../selection/selectConnectedServiceAuthGroupCandidate';

/**
 * The single owner of what a member's quota evidence says about usability:
 * - `included`: included allowances remain;
 * - `credits_only`: every spent allowance is a usage allowance and the account still has provider
 *   credit headroom (Codex credits, Claude extra usage), so the provider keeps serving it;
 * - `exhausted`: a usage allowance is spent with no credit headroom, or a request-rate limit is
 *   spent (credits never lift a rate limit).
 *
 * This reads quota observations only. A provider's runtime usage-limit failure is recorded in the
 * member's limiter fields and stays authoritative over any credit headroom seen here.
 */
export type ConnectedServiceAuthGroupQuotaUsability = 'included' | 'credits_only' | 'exhausted';

function numberOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function isConnectedServiceAuthGroupUsageMeter(meter: ConnectedServiceAuthGroupQuotaMeterSnapshot): boolean {
  return meter.limitCategory === 'usage_limit';
}

export function isConnectedServiceAuthGroupRateLimitMeter(meter: ConnectedServiceAuthGroupQuotaMeterSnapshot): boolean {
  return meter.limitCategory === 'rate_limit';
}

/** What is left of this limit, as a percentage or else as a count; `null` without a reading. */
function readMeterRemaining(meter: ConnectedServiceAuthGroupQuotaMeterSnapshot): number | null {
  return numberOrNull(meter.remainingPct) ?? numberOrNull(meter.remaining);
}

/**
 * Whether these limits prove headroom. A limit without a reliable reading (for example a five-hour
 * window nobody uses) says nothing: it neither proves headroom nor denies it. At least one limit
 * needs a reading, and every reading needs quota left.
 */
export function connectedServiceAuthGroupMetersProveRemainingQuota(
  meters: readonly ConnectedServiceAuthGroupQuotaMeterSnapshot[],
): boolean {
  const readings = meters.flatMap((meter) => {
    const remaining = meter.reliable === false ? null : readMeterRemaining(meter);
    return remaining === null ? [] : [remaining];
  });
  return readings.length > 0 && readings.every((remaining) => remaining > 0);
}

export function isConnectedServiceAuthGroupMeterExhausted(meter: ConnectedServiceAuthGroupQuotaMeterSnapshot): boolean {
  const remaining = readMeterRemaining(meter);
  return remaining !== null && remaining <= 0;
}

export function resolveConnectedServiceAuthGroupQuotaUsability(
  snapshot: ConnectedServiceAuthGroupQuotaSnapshot,
): ConnectedServiceAuthGroupQuotaUsability {
  const meters = snapshot.meters ?? [];
  if (meters.some((meter) => isConnectedServiceAuthGroupRateLimitMeter(meter) && isConnectedServiceAuthGroupMeterExhausted(meter))) {
    return 'exhausted';
  }
  const effectiveRemaining = numberOrNull(snapshot.effectiveRemainingPercent);
  const usageSpent = snapshot.exhausted === true
    || meters.some((meter) => isConnectedServiceAuthGroupUsageMeter(meter) && isConnectedServiceAuthGroupMeterExhausted(meter))
    || (effectiveRemaining !== null && effectiveRemaining <= 0);
  if (!usageSpent) return 'included';
  return snapshot.creditsAvailable === true ? 'credits_only' : 'exhausted';
}

export function isConnectedServiceAuthGroupQuotaSnapshotExhausted(snapshot: ConnectedServiceAuthGroupQuotaSnapshot): boolean {
  return resolveConnectedServiceAuthGroupQuotaUsability(snapshot) === 'exhausted';
}

/** Fresh quota that proves a member can serve work: headroom on the usage allowances, or credits. */
export function connectedServiceAuthGroupSnapshotProvesQuotaUsable(snapshot: ConnectedServiceAuthGroupQuotaSnapshot): boolean {
  if (snapshot.exhausted || snapshot.planUnavailable) return false;
  // Spent usage allowances that provider credits still pay prove the member can serve work.
  if (resolveConnectedServiceAuthGroupQuotaUsability(snapshot) === 'credits_only') return true;
  const usageMeters = (snapshot.meters ?? []).filter(isConnectedServiceAuthGroupUsageMeter);
  if (usageMeters.length > 0) return connectedServiceAuthGroupMetersProveRemainingQuota(usageMeters);
  const remaining = numberOrNull(snapshot.effectiveRemainingPercent);
  return remaining !== null && remaining > 0;
}

export function connectedServiceAuthGroupSnapshotProvesRateLimitUsable(snapshot: ConnectedServiceAuthGroupQuotaSnapshot): boolean {
  return connectedServiceAuthGroupMetersProveRemainingQuota(
    (snapshot.meters ?? []).filter(isConnectedServiceAuthGroupRateLimitMeter),
  );
}
