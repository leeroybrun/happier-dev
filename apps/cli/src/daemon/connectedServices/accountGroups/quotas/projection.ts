import type {
  ConnectedServiceQuotaMeterV1,
  ProviderAccountUsageSnapshotV1,
  ProviderAccountSubscriptionV1,
} from '@happier-dev/protocol';
import { readConnectedServiceLimitCategoryV1 } from '@happier-dev/protocol/connect/connected-service-limit-category';
import {
  hasConnectedServiceQuotaCreditHeadroom,
  isConnectedServiceQuotaCreditMeter,
} from '@happier-dev/protocol/connect/connectedServiceQuotaLimitSelection';

import type { ConnectedServiceAuthGroupMemberRuntimeState } from '../selection/selectConnectedServiceAuthGroupCandidate';
import {
  normalizeQuotaMeter,
  selectEffectiveQuotaMeter,
  type NormalizedQuotaMeter,
  type ProviderLimitCategory,
} from '../../quotas/normalization';
import { isConnectedServiceAuthGroupQuotaSnapshotExhausted } from './quotaUsability';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function readLimitCategory(value: unknown): ProviderLimitCategory {
  return readConnectedServiceLimitCategoryV1(value) ?? 'usage_limit';
}

function isReliableMeter(meter: ConnectedServiceQuotaMeterV1): boolean | undefined {
  if (meter.status === 'unavailable') return false;
  if (meter.confidence === 'stale' || meter.confidence === 'unknown' || meter.confidence === 'estimated') return false;
  if (meter.status === 'estimated') return false;
  return undefined;
}

export function normalizeConnectedServiceAuthGroupQuotaMeter(
  meter: ConnectedServiceQuotaMeterV1,
): NormalizedQuotaMeter {
  const details = isRecord(meter.details) ? meter.details : {};
  const meterRecord = meter as unknown as Record<string, unknown>;
  return normalizeQuotaMeter({
    meterId: meter.meterId,
    label: meter.label,
    limitCategory: readLimitCategory(meterRecord.limitCategory ?? details.limitCategory),
    remaining: meter.remaining,
    remainingPct: meter.remainingPct,
    utilizationPct: meter.utilizationPct,
    used: meter.used,
    limit: meter.limit,
    resetAtMs: meter.resetAtMs ?? meter.resetsAt,
    providerLimitId: readString(meter.providerLimitId) ?? readString(details.providerLimitId),
    reliable: isReliableMeter(meter),
    applicable: meter.status !== 'unavailable',
  });
}

function readProviderResetsAtMs(snapshot: Readonly<{ meters: readonly ConnectedServiceQuotaMeterV1[] }>): number | null {
  const resetValues = snapshot.meters
    .map((meter) => meter.resetAtMs ?? meter.resetsAt)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0);
  return resetValues.length > 0 ? Math.min(...resetValues) : null;
}


export function projectProviderAccountUsageSnapshotToAuthGroupRuntimeState(
  snapshot: ProviderAccountUsageSnapshotV1,
): ConnectedServiceAuthGroupMemberRuntimeState | null {
  if (snapshot.state !== 'loaded_data' || snapshot.meters.length === 0) return null;
  return buildConnectedServiceAuthGroupRuntimeStateFromMeters({
    capturedAtMs: snapshot.fetchedAtMs,
    staleAfterMs: snapshot.staleAfterMs,
    meters: snapshot.meters,
    subscription: snapshot.subscription,
  });
}

export function buildConnectedServiceAuthGroupRuntimeStateFromMeters(input: Readonly<{
  capturedAtMs: number;
  staleAfterMs: number;
  meters: readonly ConnectedServiceQuotaMeterV1[];
  subscription?: ProviderAccountSubscriptionV1;
}>): ConnectedServiceAuthGroupMemberRuntimeState {
  // Credits are not an allowance: they never set the effective meter or its reset, and only
  // decide whether a spent account still serves work.
  const creditMeters = input.meters.filter(isConnectedServiceQuotaCreditMeter);
  const allowanceMeters = input.meters.filter((meter) => !isConnectedServiceQuotaCreditMeter(meter));
  const normalizedMeters = allowanceMeters.map(normalizeConnectedServiceAuthGroupQuotaMeter);
  const effectiveMeter = selectEffectiveQuotaMeter(normalizedMeters);
  const quotaSnapshot = {
    capturedAtMs: input.capturedAtMs,
    staleAfterMs: input.staleAfterMs,
    effectiveMeterId: effectiveMeter?.meterId ?? null,
    effectiveRemainingPercent: effectiveMeter?.remainingPct ?? null,
    meters: normalizedMeters.map((meter, index) => ({
      meterId: meter.meterId,
      ...(allowanceMeters[index]?.modelId ? { modelId: allowanceMeters[index]?.modelId } : {}),
      limitCategory: meter.limitCategory,
      remainingPct: meter.remainingPct,
      remaining: meter.remaining,
      resetAtMs: meter.resetAtMs,
      providerLimitId: meter.providerLimitId,
      windowDurationMs: allowanceMeters[index]?.windowDurationMs ?? null,
      reliable: meter.reliable && meter.applicable,
    })),
    ...(creditMeters.length > 0 ? { creditsAvailable: creditMeters.some(hasConnectedServiceQuotaCreditHeadroom) } : {}),
  };
  return {
    subscription: input.subscription,
    providerResetsAtMs: effectiveMeter?.resetAtMs ?? readProviderResetsAtMs({ meters: allowanceMeters }),
    quotaSnapshot: {
      ...quotaSnapshot,
      exhausted: isConnectedServiceAuthGroupQuotaSnapshotExhausted(quotaSnapshot),
      planUnavailable: input.meters.length > 0
        && (allowanceMeters.length > 0 ? allowanceMeters : input.meters).every((meter) => meter.status === 'unavailable'),
    },
  };
}
