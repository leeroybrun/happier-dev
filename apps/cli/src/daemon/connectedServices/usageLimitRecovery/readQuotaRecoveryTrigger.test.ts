import { describe, expect, it } from 'vitest';
import { buildProviderAccountUsageRecordId, type ProviderAccountUsageSnapshotV1 } from '@happier-dev/protocol';

import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2 } from '../accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { createProviderAccountUsageStore } from '../accountUsage/store';
import { listQuotaUsablePoolMembers } from './readQuotaRecoveryTrigger';

const serviceId = 'happier.agent.claude/claude-subscription';

function usage(account: string, remaining: Readonly<Record<'five_hour' | 'seven_day', number | null>>): ProviderAccountUsageSnapshotV1 {
  const recordKey = { providerId: 'claude', accountSubjectId: account, subjectKind: 'subscription' as const, quotaScope: 'account' as const };
  return {
    v: 1, recordId: buildProviderAccountUsageRecordId(recordKey), recordKey, providerId: 'claude',
    accountSubject: { kind: 'providerSubject', id: account }, observedAtMs: 1_000, fetchedAtMs: 1_000, staleAfterMs: 300_000,
    source: 'providerHttp', confidence: 'confirmed', state: 'loaded_data', planLabel: null, accountLabel: null,
    meters: Object.entries(remaining).map(([meterId, left]) => ({
      meterId, label: meterId, used: null, limit: null, unit: 'unknown', resetsAt: null, status: 'ok',
      utilizationPct: left === null ? null : 100 - left, details: { limitCategory: 'usage_limit', providerLimitId: meterId },
    })),
  };
}

function usableMembers(snapshot: ProviderAccountUsageSnapshotV1, providerLimitIds?: string[]) {
  const accountUsageStore = createProviderAccountUsageStore();
  accountUsageStore.recordSnapshot(usage('failed', { five_hour: 0, seven_day: 40 }),
    { sources: [{ serviceId, profileId: 'failed', bindingKind: 'profile' }] });
  accountUsageStore.recordSnapshot(snapshot, { sources: ['backup', 'disabled'].map(profileId => (
    { serviceId, profileId, bindingKind: 'profile' as const })) });
  return listQuotaUsablePoolMembers({
    snapshot, accountUsageStore,
    group: {
      serviceId, groupId: 'claude', activeProfileId: 'failed', generation: 3,
      policy: { ...DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
        ...(providerLimitIds ? { quotaLimitSelection: { mode: 'selected' as const, providerLimitIds } } : {}) },
      members: ['failed', 'backup', 'disabled'].map((profileId, priority) => ({
        profileId, priority, enabled: profileId !== 'disabled', state: { v: 1 as const }, createdAt: 1 })),
    },
  });
}

describe('pool members served by the recovered account', () => {
  it('names the enabled members that sign in with the account that has quota again', () => {
    expect(usableMembers(usage('recovered', { five_hour: null, seven_day: 100 }))).toEqual(['backup']);
  });

  it('judges the account by the limits the pool uses', () => {
    const snapshot = usage('recovered', { five_hour: 100, seven_day: 0 });
    expect(usableMembers(snapshot)).toEqual([]);
    expect(usableMembers(snapshot, ['five_hour'])).toEqual(['backup']);
  });
});
