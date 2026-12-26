import { isConnectedServiceCredentialHealthStatusReconnectRequired } from '@happier-dev/protocol/connect/connected-service-schemas';
import type { PickPoolAccount } from '@happier-dev/cli-common/connectedAccounts';
import type { QualifiedConnectedAccountGroupV4, QualifiedConnectedAccountRef } from '@happier-dev/protocol';

import { buildQualifiedConnectedAccountAuthGroupSwitchState } from '../switching/buildConnectedServiceAuthGroupSwitchState';
import { selectConnectedServiceAuthGroupCandidate, type ConnectedServiceAuthGroupCandidateSelection } from './selectConnectedServiceAuthGroupCandidate';

export type ProbeIdlePoolQuota = (request: Readonly<{
  group: QualifiedConnectedAccountGroupV4['ref'];
  profileId: string;
  signal: AbortSignal;
}>) => Promise<boolean>;

type PoolWithQuotaProbe = Parameters<PickPoolAccount>[0] & Readonly<{ probeIdlePoolQuota?: ProbeIdlePoolQuota }>;

/** Only this deliberate admission can read quota. Retained selections still use the same picker. */
export function prepareIdlePoolQuotaProbe(pick: PickPoolAccount, probeIdlePoolQuota: ProbeIdlePoolQuota) {
  if (!('recoverIdleQuota' in pick)) return null;
  const initialPick = Object.assign<PickPoolAccount, PickPoolAccount>((pool, accepts) => {
    const observedPool: PoolWithQuotaProbe = { ...pool, probeIdlePoolQuota };
    return pick(observedPool, accepts);
  }, pick);
  const retainedPick: PickPoolAccount = (pool, accepts) => pick(pool, accepts);
  return { initialPick, retainedPick: Object.assign(retainedPick, { ownedOnly: pick.ownedOnly, modelId: pick.modelId }) };
}

/** Prefer the usable active account, then use the pool's policy for this use without moving the pool. */
export function pickConnectedPoolAccount(use: Readonly<{
  modelId?: string;
  ownedOnly?: boolean;
  poolIncarnation?: string;
  recoverIdleQuota?: true;
  admitsAccount?(account: QualifiedConnectedAccountRef): boolean;
  retainsAccount?(account: QualifiedConnectedAccountRef): boolean;
  /** The current request has already received a confirmed quota refusal from this account. */
  exhaustedForRequest?(account: QualifiedConnectedAccountRef): boolean;
  onNoAdmittedAccount?(): void;
  onPoolQuotaExhausted?(resetAtMs: number | null): void;
  onPoolExhausted?(selection: ConnectedServiceAuthGroupCandidateSelection): void;
}>): PickPoolAccount {
  const pick: PickPoolAccount = async ({ group, accounts, signal, probeIdlePoolQuota }: PoolWithQuotaProbe, accepts) => {
    if (use.poolIncarnation !== undefined && group.incarnation !== use.poolIncarnation) return null;
    const { service } = group.ref;
    const state = buildQualifiedConnectedAccountAuthGroupSwitchState({ group, profiles: accounts });
    const profiles = new Map(accounts.map(profile => [profile.ref.accountId, profile]));
    const activeProfile = group.activeConnectedAccountId ? profiles.get(group.activeConnectedAccountId) : undefined;
    const signedOut = activeProfile && isConnectedServiceCredentialHealthStatusReconnectRequired(activeProfile.status) ? activeProfile.ref : null;
    const eligible = state.members.filter(({ profileId, enabled }) => enabled && profiles.has(profileId)
      && (use.admitsAccount?.({ service, accountId: profileId }) ?? true));
    if (!eligible.length) use.onNoAdmittedAccount?.();
    const exhaustedForRequestProfileIds = use.exhaustedForRequest
      ? new Set(eligible.filter(({ profileId }) => use.exhaustedForRequest?.({ service, accountId: profileId })).map(member => member.profileId))
      : undefined;
    if (!use.retainsAccount && signedOut && eligible.length === 1 && eligible[0]?.profileId === signedOut.accountId
      && !exhaustedForRequestProfileIds?.has(signedOut.accountId)) return signedOut;
    const selection = selectConnectedServiceAuthGroupCandidate({
      modelId: use.modelId, nowMs: Date.now(), activeProfileId: group.activeConnectedAccountId,
      allowCurrentProfileRetry: true,
      // A manually selected pool uses its own priority order when the active account cannot serve.
      policy: state.policy.strategy === 'manual' ? { ...state.policy, strategy: 'priority' } : state.policy,
      members: eligible, memberStatesByProfileId: state.memberStatesByProfileId, exhaustedForRequestProfileIds,
    });
    if (!selection.selected) {
      if (use.recoverIdleQuota && probeIdlePoolQuota) {
        const profileId = selection.nextQuotaRetry?.profileId
          ?? selection.excluded.find(member => member.reason === 'quota_exhausted')?.profileId;
        if (profileId && await probeIdlePoolQuota({ group: group.ref, profileId, signal })) return null;
        signal.throwIfAborted();
      }
      if (use.onPoolQuotaExhausted && selection.excluded.length > 0
        && selection.excluded.every(member => member.reason === 'quota_exhausted')) {
        use.onPoolQuotaExhausted(selection.nextQuotaRetry?.retryAtMs ?? null);
      }
      use.onPoolExhausted?.(selection);
    }
    const ordered = selection.decisionTrace.orderedEligibleCandidates;
    const active = ordered.find(member => member.profileId === group.activeConnectedAccountId);
    for (const member of active ? [active, ...ordered.filter(member => member !== active)] : ordered) {
      const profile = profiles.get(member.profileId)!;
      if (use.retainsAccount && !use.retainsAccount(profile.ref)) continue;
      if (!accepts || await accepts(profile)) return profile.ref;
    }
    return null;
  };
  return Object.assign(pick, { modelId: use.modelId, ownedOnly: use.ownedOnly },
    use.recoverIdleQuota ? { recoverIdleQuota: true } : {});
}
