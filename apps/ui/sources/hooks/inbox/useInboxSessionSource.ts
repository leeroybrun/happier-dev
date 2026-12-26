import * as React from 'react';

import { useActivityPersonalSessionMembership } from '@/activity/source/activityPersonalSessionMembership';
import { retryServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { useServerFeaturesSnapshotForServerId } from '@/sync/domains/features/featureDecisionRuntime';
import { readSessionListHomeObservationForServerId } from '@/sync/domains/session/listing/sessionListHomeObservation';
import { resolveSessionListHomeKey } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import { useStorage } from '@/sync/domains/state/storageStore';
import { selectHomeAdmission } from '@/sync/runtime/connectivity/homeAdmissionReadiness';
import { retryActiveServerConnection } from '@/sync/runtime/orchestration/connectionManager';

export function useInboxSessionSource() {
    const { statesByServerId, activeHomeSessionList } = useActivityPersonalSessionMembership();
    const server = activeHomeSessionList?.server;
    const activeKey = resolveSessionListHomeKey(statesByServerId, server?.serverId);
    const active = activeKey ? statesByServerId[activeKey] : undefined;
    const legacy = active?.failureReason === 'unsupported' || active?.failureReason === 'invalid_query';
    const ordinary = useStorage(state => legacy && server
        ? readSessionListHomeObservationForServerId(state.concurrentSessionListCacheByServerId, server.serverId)
        : undefined);
    const homeUnavailable = useStorage(state => {
        if (!server || active?.appliedQueryKey) return false;
        const admission = selectHomeAdmission(state.homeAdmission, server)?.verdict;
        return Boolean(admission && 'retryable' in admission)
            || state.endpointStatus === 'offline' || state.endpointStatus === 'auth_failed'
            || (active?.phase === 'offline' && state.socketStatus === 'error');
    });
    const answered = Boolean(active?.appliedQueryKey || (legacy && ordinary?.lastSuccessAt != null));
    const features = useServerFeaturesSnapshotForServerId(server?.serverId, { enabled: !!server && !answered });
    const retryDiscovery = React.useCallback(async () => {
        if (server) await retryServerFeaturesSnapshot({ serverId: server.serverId });
    }, [server]);

    // Optional Homes can still contribute rows. Only the focused Home can hold first-answer readiness.
    if (!activeHomeSessionList || answered) {
        return { loading: false, retry: undefined };
    }
    if (homeUnavailable || (legacy && (ordinary?.phase === 'error' || ordinary?.phase === 'offline'))) {
        return { loading: false, retry: retryActiveServerConnection };
    }
    if (features.status === 'error') return { loading: false, retry: retryDiscovery };
    if (active?.phase === 'error' && !legacy) return { loading: false, retry: activeHomeSessionList.retry };
    return { loading: true, retry: undefined };
}
