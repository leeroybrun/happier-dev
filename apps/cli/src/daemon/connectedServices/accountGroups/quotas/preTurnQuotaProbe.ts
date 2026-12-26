export type ConnectedServiceAuthGroupQuotaProbeIncompleteReason =
  | 'deadline_exceeded'
  | 'probe_unavailable';

export type ConnectedServiceAuthGroupQuotaProbeResult = Readonly<{
  /** Provider-owned backoff is known per-member evidence, not an incomplete group probe. */
  deferredProfiles?: ReadonlyArray<Readonly<{ profileId: string; retryAtMs: number }>>;
  profilesWithoutQuotaReader?: ReadonlyArray<string>;
  /** Profiles with a quota observation recorded by the probe. Skipped profiles only count as completed. */
  readProfileCount?: number;
}> & Readonly<
  | {
      status: 'complete';
      requestedProfileCount: number;
      completedProfileCount: number;
    }
  | {
      status: 'incomplete';
      requestedProfileCount: number;
      completedProfileCount: number;
      reason: ConnectedServiceAuthGroupQuotaProbeIncompleteReason;
      retryAtMs?: number;
    }
>;

/** One wait decision for classified, pre-turn, observation and spawn callers. */
export function resolveConnectedServiceAuthGroupQuotaProbeWait(input: Readonly<{
  probeResult?: ConnectedServiceAuthGroupQuotaProbeResult;
  hasSelectedProfile: boolean;
  nowMs: number;
}>): Readonly<{ retryAtMs?: number }> | null {
  const result = input.probeResult;
  if (!result) return null;
  const boundaries = (result.deferredProfiles ?? []).map(member => member.retryAtMs)
    .filter(boundary => boundary > input.nowMs);
  if (result.status === 'incomplete') {
    if (result.retryAtMs !== undefined && result.retryAtMs > input.nowMs) boundaries.push(result.retryAtMs);
  } else if (input.hasSelectedProfile || boundaries.length === 0) {
    return null;
  }
  return boundaries.length > 0 ? { retryAtMs: Math.min(...boundaries) } : {};
}
