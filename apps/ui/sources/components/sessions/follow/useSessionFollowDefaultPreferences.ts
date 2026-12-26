import type { SessionAutoFollowPreferencesV1 } from '@happier-dev/protocol/sessions/follow/accountFollow';

import { useActivityFollowRulesByServerId } from '@/activity/source/activityPersonalSessionMembership';
import { readActivityPersonalRuleSnapshot } from '@/activity/source/readActivitySessionRulePolicies';

/** The Account's built-in Follow choices for one Home, as Activity already holds them. */
export function useSessionFollowDefaultPreferences(serverId: string | null): SessionAutoFollowPreferencesV1 | undefined {
    const rules = useActivityFollowRulesByServerId();
    const snapshot = serverId ? readActivityPersonalRuleSnapshot({ personalFollowRulesByServerId: rules }, serverId) : undefined;
    return snapshot?.status === 'ready' ? snapshot.defaultPreferences : undefined;
}
