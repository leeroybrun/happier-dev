import { z } from 'zod/mini';
import { ConnectedServiceQuotaMeterV1Schema, type ConnectedServiceQuotaMeterV1 } from '@happier-dev/protocol/connect/connected-service-schemas';
import { resolveQuotaMeterTone } from '@happier-dev/protocol/connect/accountHealth';
import { deriveQuotaMeterAmounts } from '@happier-dev/protocol/connect/connectedServiceComparableQuota';
import type { ProviderUsageSourceV1 } from '@happier-dev/protocol/providers/contributions';
import { resolvePluginLocalizedStringV2Text, type PluginLocalizedStringV2 } from '@happier-dev/protocol/plugins/contributions/public-types';
import type { ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';

import { deriveQuotaMeterValues, selectLeastRemainingQuotaMeter } from '../deriveQuotaUtilizationPct';
import type { ProviderConnectionUsageRefreshView } from './providerConnectionUsageRefreshResource';

/**
 * Whose money a meter describes. A source read with the connection's own key reports that key unless the
 * provider marks the meter as account-wide; a source read with a separate billing key is the account's.
 */
export type ProviderUsageScope = 'key' | 'account';

/** What the provider reported, never a figure the UI derived a cap or a balance for. */
export const ProviderUsageAmountSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('remainingOfLimit'), remaining: z.number(), limit: z.number() }),
  z.object({ kind: z.literal('remaining'), remaining: z.number() }),
  z.object({ kind: z.literal('used'), used: z.number() }),
]);
export type ProviderUsageAmount = Readonly<z.infer<typeof ProviderUsageAmountSchema>>;

export type ProviderUsageMeterPresentation = Readonly<{
  meterId: string;
  label: string;
  unit: ConnectedServiceQuotaMeterV1['unit'];
  currency?: ConnectedServiceQuotaMeterV1['currency'];
  /** Null when the provider reported no amount: it reads as unknown, never as zero. */
  amount: ProviderUsageAmount | null;
  /** What is left of the provider's own cap; null without one, so no bar is drawn. */
  remainingPct: number | null;
  resetAtMs?: number;
  resetsNever?: true;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
  estimated: boolean;
}>;

export const ConnectedServiceQuotaReportedAmountSchema = z.object({
  amount: z.nullable(ProviderUsageAmountSchema),
  // Older device-cache entries have spend-only amounts with no recorded cap evidence.
  capMissing: z.optional(z.literal(true)),
  unit: ConnectedServiceQuotaMeterV1Schema.shape.unit,
  currency: ConnectedServiceQuotaMeterV1Schema.shape.currency,
});
export type ConnectedServiceQuotaReportedAmount = Readonly<z.infer<typeof ConnectedServiceQuotaReportedAmountSchema>>;

export type ProviderUsageGroupPresentation = Readonly<{
  scope: ProviderUsageScope;
  meters: readonly ProviderUsageMeterPresentation[];
}>;

/** One optional billing key a usage source asks for, as its declaration names it. */
export type ProviderUsageBillingSlot = Readonly<{
  slotId: string;
  title: string | null;
  keyUrl: string | null;
  bound: boolean;
}>;

export type ProviderUsageSourceError = Readonly<{
  sourceId: string;
  scope: ProviderUsageScope;
  /** The billing key slot this source reads with; null when it reads with the connection's own key. */
  billingSlotId: string | null;
  error: ProviderErrorV1;
  /** The source's last good figures are still shown beside the failure. */
  lastGood: boolean;
}>;

export type ProviderConnectionUsagePresentation = Readonly<{
  groups: readonly ProviderUsageGroupPresentation[];
  billingSlots: readonly ProviderUsageBillingSlot[];
  /** A refresh has answered at least once in this page's lifetime. */
  checked: boolean;
  /** The oldest displayed source snapshot, so retained facts never claim a newer read. */
  fetchedAt: number | null;
  sourceErrors: readonly ProviderUsageSourceError[];
  connectionError: ProviderErrorV1 | null;
  unsupported: boolean;
}>;

const ACCOUNT_LIMIT_SCOPES = new Set<
  NonNullable<ConnectedServiceQuotaMeterV1['limitScope']>
>(['account', 'workspace', 'organization']);

/** Prefer a reported amount. Within comparable amounts, the lowest remaining fraction wins. */
export function selectProviderConnectionUsageSummaryMeter(
  presentation: Pick<ProviderConnectionUsagePresentation, 'groups'>,
): ProviderUsageMeterPresentation | null {
  const account = presentation.groups.find(group => group.scope === 'account');
  const key = presentation.groups.find(group => group.scope === 'key');
  const hasAmount = (meter: ProviderUsageMeterPresentation) => meter.amount !== null;
  const hasRemaining = (meter: ProviderUsageMeterPresentation) =>
    meter.amount !== null && meter.amount.kind !== 'used';
  const meters = presentation.groups.flatMap(group => group.meters);
  const constrained = selectLeastRemainingQuotaMeter(
    meters,
    meter => hasAmount(meter) ? meter.remainingPct : null,
  );
  return constrained?.meter ?? account?.meters.find(hasRemaining) ?? key?.meters.find(hasRemaining)
    ?? account?.meters.find(hasAmount) ?? key?.meters.find(hasAmount)
    ?? selectLeastRemainingQuotaMeter(meters, meter => meter.remainingPct)?.meter ?? null;
}

function presentAmount(
  meter: ConnectedServiceQuotaMeterV1,
): ProviderUsageAmount | null {
  const { used, limit, remaining } = deriveQuotaMeterAmounts(meter);
  if (limit !== null && remaining !== null)
    return { kind: 'remainingOfLimit', remaining, limit };
  // A reported negative balance stays negative: it is what the provider will bill against.
  if (remaining !== null) return { kind: 'remaining', remaining };
  if (used !== null) return { kind: 'used', used };
  return null;
}

/** The provider reports less than nothing left, so it refuses paid requests until credit is added. */
export function isOverdrawnProviderAmount(amount: ProviderUsageAmount | null): boolean {
  return amount !== null && amount.kind !== 'used' && amount.remaining < 0;
}

/** Connected-account windows retain percentages for capped counts and report money or uncapped amounts as amounts. */
export function presentConnectedServiceQuotaReportedAmount(
  meter: ConnectedServiceQuotaMeterV1,
): ConnectedServiceQuotaReportedAmount | undefined {
  const amount = presentAmount(meter);
  // Providers may report billing amounts without naming a denomination.
  const displaysAmount = meter.currency || meter.unit === 'usd'
    || (meter.unit === 'unknown' && amount !== null)
    || (amount?.kind === 'remainingOfLimit' && amount.limit === 0);
  if (!displaysAmount && deriveQuotaMeterValues(meter).remainingPct !== null) return undefined;
  return {
    amount,
    ...(amount?.kind === 'used' ? { capMissing: true as const } : {}),
    unit: meter.unit,
    ...(meter.currency ? { currency: meter.currency } : {}),
  };
}

function presentMeter(
  meter: ConnectedServiceQuotaMeterV1,
): ProviderUsageMeterPresentation {
  const amount = presentAmount(meter);
  const { remainingPct } = deriveQuotaMeterValues(meter);
  const resetAtMs = meter.resetAtMs ?? meter.resetsAt;
  return {
    meterId: meter.meterId,
    label: meter.label,
    unit: meter.unit,
    ...(meter.currency ? { currency: meter.currency } : {}),
    amount,
    remainingPct,
    ...(resetAtMs == null ? {} : { resetAtMs }),
    ...(meter.details.resetsNever ? { resetsNever: meter.details.resetsNever } : {}),
    tone: isOverdrawnProviderAmount(amount)
      ? 'danger'
      : resolveQuotaMeterTone({ remainingPct, status: meter.status }),
    estimated: meter.status === 'estimated',
  };
}

function scopeOf(
  source: ProviderUsageSourceV1,
  meter: ConnectedServiceQuotaMeterV1,
  connectedAccount: boolean,
): ProviderUsageScope {
  return connectedAccount || source.billingCredential ||
    (meter.limitScope && ACCOUNT_LIMIT_SCOPES.has(meter.limitScope))
    ? 'account'
    : 'key';
}

/**
 * The Provider connection's Usage section: the declared usage sources' last refresh as amounts grouped by
 * whose money they describe, plus the billing keys those sources ask for. A source whose billing key is not
 * bound contributes no figures and no failure: without that key there is nothing to read.
 */
export function presentProviderConnectionUsage(
  input: Readonly<{
    sources: readonly ProviderUsageSourceV1[];
    /** When present, the plan comes from this same selected Connected Account. */
    connectedAccountPlanLabel?: string | null;
    isBillingSlotBound: (slotId: string) => boolean;
    view: ProviderConnectionUsageRefreshView | null;
    /** The reader's words for the plugin's texts; the author's without one. */
    localizeText?: (value: PluginLocalizedStringV2) => string;
  }>,
): ProviderConnectionUsagePresentation {
  const billingSlots: ProviderUsageBillingSlot[] = [];
  for (const source of input.sources) {
    const billing = source.billingCredential;
    if (!billing || billingSlots.some((slot) => slot.slotId === billing.slotId))
      continue;
    billingSlots.push({
      slotId: billing.slotId,
      title: billing.title === undefined ? null
        : input.localizeText?.(billing.title) ?? resolvePluginLocalizedStringV2Text(billing.title),
      keyUrl: billing.keyUrl ?? null,
      bound: input.isBillingSlotBound(billing.slotId),
    });
  }
  const unbound = (source: ProviderUsageSourceV1) =>
    Boolean(source.billingCredential) &&
    !input.isBillingSlotBound(source.billingCredential!.slotId);
  const result = input.view?.result ?? null;
  const byScope: Record<ProviderUsageScope, ProviderUsageMeterPresentation[]> =
    { key: [], account: [] };
  const sourceErrors: ProviderUsageSourceError[] = [];
  let fetchedAt: number | null = null;
  const connectedAccount = input.connectedAccountPlanLabel !== undefined;
  if (result) {
    for (const source of input.sources) {
      if (unbound(source)) continue;
      const snapshot = input.view?.snapshotsBySourceId[source.id];
      if (snapshot) {
        if (snapshot.meters.length > 0)
          fetchedAt = Math.min(fetchedAt ?? snapshot.fetchedAtMs, snapshot.fetchedAtMs);
        const omitted = source.connectedAccount?.omitMetersByPlan
          ?.find(plan => plan.planLabel === input.connectedAccountPlanLabel)?.meterIds;
        for (const meter of snapshot.meters) {
          if (!omitted?.includes(meter.meterId)) byScope[scopeOf(source, meter, connectedAccount)].push(presentMeter(meter));
        }
      }
      const outcome = result.status === 'success' ? result.sources.find(
        (candidate) => candidate.sourceId === source.id,
      ) : undefined;
      if (outcome?.status === 'error') {
        sourceErrors.push({
          sourceId: source.id,
          scope: connectedAccount || source.billingCredential ? 'account' : 'key',
          billingSlotId: source.billingCredential?.slotId ?? null,
          error: outcome.error,
          lastGood: Boolean(snapshot),
        });
      }
    }
  }
  return {
    groups: (['key', 'account'] as const).flatMap((scope) =>
      byScope[scope].length > 0 ? [{ scope, meters: byScope[scope] }] : [],
    ),
    billingSlots,
    checked: result !== null,
    fetchedAt,
    sourceErrors,
    connectionError: result?.status === 'error' ? result.error : null,
    unsupported: result?.status === 'not_supported',
  };
}
