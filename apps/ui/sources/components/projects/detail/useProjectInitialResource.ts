import type { AppPaneScopeApi } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { AppPaneContext, useOptionalAppPaneContext } from '@/components/appShell/panes/AppPaneContext';
import { readWorkspaceFileView } from '@/components/workspaces/files/details/workspaceFileDetails/workspaceFileView';
import { buildDetailsWorkspaceStateView } from '@/components/appShell/panes/details/workspace/detailsWorkspaceSelectors';
import { getOwnDetailsWorkspaceRecordEntry } from '@/components/appShell/panes/details/workspace/detailsWorkspaceTypes';
import * as React from 'react';
import { useDestinationParams } from '@/components/appShell/workspace/DestinationInstanceHost';
import { readProjectFileRouteTarget, readProjectRouteCompanion, readProjectRouteStringParam, readProjectSelectedRouteResource, readProjectTerminalRouteTarget, serializeProjectInitialResource } from './projectRouteState';
import { createProjectCommitDetailsTab } from './projectDetailsTabBuilders';
import { createSessionPaneDetailsTab } from '@/components/sessions/panes/url/sessionPaneUrlState';
import type { WorkspaceRefV1 } from '@/sync/domains/workspaces/workspaceRefModel';
import { useProjectRouteRouterRef } from './useProjectRouteRouterRef';
import { openEmbeddedTerminalInDockLocation } from '@/components/sessions/terminal/embeddedTerminalDocking';
import { resolveSessionTerminalDockLocation } from '@/components/sessions/terminal/useSessionTerminalAvailability';
import { useDeviceType } from '@/utils/platform/responsive';
import { storage, useStorage } from '@/sync/domains/state/storage';
import { readCurrentProjectAccountRows } from '@/sync/store/domains/projectAccountRows';
import { EMPTY_TERMINAL_WORKSPACE } from '@/components/sessions/terminal/sessionTerminalWorkspace';
import { initializeSessionTerminalWorkspaceForScope } from '@/components/sessions/terminal/sessionTerminalWorkspaceRuntime';

function resourceAdmissionKey(scopeId: string, resource: Parameters<typeof serializeProjectInitialResource>[0]): string | null {
    return resource ? `${scopeId}:${JSON.stringify(serializeProjectInitialResource(resource))}` : null;
}

/** Destination-owned admission of the initial resource carried by its route. */
export function useProjectInitialResource(pane: Pick<AppPaneScopeApi, 'scopeId' | 'openDetailsTab' | 'selectRightDestination' | 'openBottom' | 'setBottomTab' | 'openRight' | 'setRightTab'>,
    workspaceRef: WorkspaceRefV1 | null): boolean {
    const paneContext = React.useContext(AppPaneContext);
    const routerRef = useProjectRouteRouterRef();
    const params = useDestinationParams<Record<string, string | string[] | undefined>>();
    const fileTarget = readProjectFileRouteTarget(params);
    const commit = readProjectRouteStringParam(params.initialCommit);
    const terminalTarget = readProjectTerminalRouteTarget(params);
    const resource = terminalTarget ?? fileTarget ?? (commit ? { kind: 'commit' as const, sha: commit } : null);
    const tab = commit && resource?.kind === 'commit' ? createProjectCommitDetailsTab(commit)
        : resource ? createSessionPaneDetailsTab(resource) : null;
    const resourcePresence = useOptionalAppPaneContext(value => {
        const details = value.state.scopes[pane.scopeId]?.details;
        return { isOpen: details?.isOpen === true,
            hasResource: Boolean(tab && details && getOwnDetailsWorkspaceRecordEntry(details.tabsByKey, tab.key)),
            viewer: tab?.kind === 'file' ? readWorkspaceFileView(details?.tabState[tab.key]).viewer : undefined };
    });
    const canAdmit = workspaceRef !== null;
    const isTerminalRoute = terminalTarget !== null;
    const terminalRowsReady = useStorage(React.useCallback((state: ReturnType<typeof storage.getState>) =>
        isTerminalRoute && readCurrentProjectAccountRows(state)?.status === 'ready', [isTerminalRoute]));
    const deviceType = useDeviceType();
    const companion = React.useMemo(() => readProjectRouteCompanion({ right: params.right, rightDestination: params.rightDestination }),
        [params.right, params.rightDestination]);
    const companionKey = companion ? JSON.stringify(companion) : null;
    const lastCompanion = React.useRef<string | null>(null);
    React.useEffect(() => {
        if (!canAdmit) return;
        if (!companionKey || !companion) { lastCompanion.current = null; return; }
        const key = `${pane.scopeId}:${companionKey}`;
        if (lastCompanion.current === key) return;
        lastCompanion.current = key;
        // The terminal stands where its rail button opens it: the bottom pane of a wide window, else the side pane.
        if (companion === 'terminal') {
            openEmbeddedTerminalInDockLocation({ pane, dockLocation: resolveSessionTerminalDockLocation(deviceType) });
            return;
        }
        // Availability and unavailable selection are still owned by the sidebar registry/host.
        pane.selectRightDestination(typeof companion === 'string' ? { kind: 'builtin', id: companion } : companion);
    }, [canAdmit, companion, companionKey, deviceType, pane.scopeId, pane.selectRightDestination, pane.openBottom, pane.setBottomTab, pane.openRight, pane.setRightTab]);
    const admissionKey = canAdmit && tab ? resourceAdmissionKey(pane.scopeId, resource) : null;
    const lastAdmitted = React.useRef<string | null>(null);
    React.useEffect(() => {
        // Route resources have no checkout authority until the shared resolver accepts an exact ref.
        if (!canAdmit) return;
        if (!tab) {
            lastAdmitted.current = null;
            return;
        }
        if (lastAdmitted.current === admissionKey) {
            const details = paneContext?.getSnapshot().state.scopes[pane.scopeId]?.details;
            const selected = details ? readProjectSelectedRouteResource(buildDetailsWorkspaceStateView(details)) ?? null : null;
            // Project closed resources and deliberate viewer choices back into the address.
            // Otherwise a repeated explicit URL cannot be distinguished from its old launch hint.
            const viewerChanged = fileTarget && selected?.kind === 'file' && selected.viewer !== fileTarget.viewer;
            if (details && (!resourcePresence?.isOpen || !resourcePresence.hasResource || viewerChanged)) {
                // This tab is already selected. Projecting it must not replay opening side effects
                // such as promoting its preview or resetting the reading anchor.
                lastAdmitted.current = resourceAdmissionKey(pane.scopeId, selected);
                routerRef.current.setParams(serializeProjectInitialResource(selected, resource));
            }
            return;
        }
        // Qualify this destination's Details tab for the current Account. Its addressed
        // source pane still owns the terminal membership and the original shell.
        if (isTerminalRoute && (!terminalRowsReady || !initializeSessionTerminalWorkspaceForScope(pane.scopeId, EMPTY_TERMINAL_WORKSPACE))) return;
        lastAdmitted.current = admissionKey;
        pane.openDetailsTab(tab, { intent: fileTarget?.openAs ?? 'pinned' });
        // Retain the qualified resource in the destination URL across phone/Workspace projection.
        // Admission is idempotent while that resource remains in this mounted destination.
    }, [admissionKey, canAdmit, isTerminalRoute, terminalRowsReady, pane.openDetailsTab, pane.scopeId, paneContext, resourcePresence?.isOpen, resourcePresence?.hasResource, resourcePresence?.viewer, routerRef]);
    return admissionKey !== null && lastAdmitted.current !== admissionKey;
}
