import * as React from 'react';

import { WorkspaceRouteEntry } from '@/components/appShell/workspace/createWorkspaceRouteEntry';
import { useLocalSearchParams, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useSessionMachineControlTargetState, useSessionWorkspaceNotShared } from '@/components/sessions/model/useSessionMachineTarget';
import { SessionResourcesUnreadPage, SessionResourcesView } from '@/components/sessions/panes/resources/SessionResourcesView';
import { serializeSessionPaneUrlState } from '@/components/sessions/panes/url/sessionPaneUrlState';
import { SessionInvalidLinkFallback } from '@/components/sessions/shell/SessionInvalidLinkFallback';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { createSessionRouteServerScope } from '@/hooks/session/sessionRouteServerScope';
import { useHydrateSessionForRoute } from '@/hooks/session/useHydrateSessionForRoute';
import { normalizeSessionId } from '@/sync/domains/session/normalizeSessionId';
import { isSessionRouteHydrationAvailable, isSessionRouteHydrationMissing } from '@/sync/domains/session/sessionRouteHydrationState';
import { usePreferredServerIdForSession } from '@/sync/runtime/orchestration/serverScopedRpc/usePreferredServerIdForSession';
import { safeRouterBack } from '@/utils/navigation/safeRouterBack';
import { useDeviceType } from '@/utils/platform/responsive';

export function WorkspaceRouteBody() {
    const params = useLocalSearchParams<{ id: string; serverId?: string; process?: string }>();
    const routeScope = React.useMemo(() => createSessionRouteServerScope(params), [params]);
    const sessionId = normalizeSessionId(params.id);
    const hydration = useHydrateSessionForRoute(sessionId, 'SessionResourcesRoute.ensureSessionVisible', routeScope.hydrationOptions);
    const serverId = usePreferredServerIdForSession({ sessionId, serverId: routeScope.serverId });
    const target = useSessionMachineControlTargetState(sessionId, serverId);
    // A guest is never told the Machine: there is no page for them, so the link leads to the Session.
    const notShared = useSessionWorkspaceNotShared(sessionId, serverId);
    const router = useRouter();
    const phone = useDeviceType() === 'phone';
    const presented = useLayoutPresentationActive();
    const ready = isSessionRouteHydrationAvailable(hydration);
    const href = React.useMemo(() => ({ pathname: '/session/[id]' as const, params: { id: sessionId, ...(serverId ? { serverId } : {}) } }),
        [serverId, sessionId]);
    const close = React.useCallback(() => safeRouterBack({ router, fallbackHref: href }), [href, router]);
    // Process Detail is a pushed page on a phone, so the phone's own Back returns to the list (lab r3 `tab-detail` 390).
    const processRef = typeof params.process === 'string' && params.process ? params.process : null;
    const listHref = React.useMemo(() => ({ pathname: '/session/[id]/resources' as const,
        params: { id: sessionId, ...(serverId ? { serverId } : {}) } }), [serverId, sessionId]);
    const changeProcess = React.useCallback((ref: string | null) => {
        if (ref) router.push({ ...listHref, params: { ...listHref.params, process: ref } } as never);
        else safeRouterBack({ router, fallbackHref: listHref as never });
    }, [listHref, router]);
    React.useEffect(() => {
        if (!presented || !ready || !serverId || !notShared && (phone || target.status === 'loading')) return;
        router.redirect({ ...href, params: { ...href.params, ...(target.status === 'ready'
            ? serializeSessionPaneUrlState({ rightTabId: 'resources' }) : {}) } });
    }, [href, notShared, phone, presented, ready, router, serverId, target.status]);

    if (!sessionId || isSessionRouteHydrationMissing(hydration)) return <SessionInvalidLinkFallback hydration={hydration} />;
    if (!phone) return null;
    if (ready && serverId && target.status === 'ready') {
        return <SessionResourcesView key={JSON.stringify([serverId, sessionId, target.machineId])} presentation="page" onBack={close}
            serverId={serverId} sessionId={sessionId} machineId={target.machineId} active={presented}
            processRef={processRef} onProcessRefChange={changeProcess} />;
    }
    return <SessionResourcesUnreadPage hostless={ready && target.status === 'unavailable'} onBack={close} />;
}

export default function RouteEntry() { return <WorkspaceRouteEntry Body={WorkspaceRouteBody} />; }
