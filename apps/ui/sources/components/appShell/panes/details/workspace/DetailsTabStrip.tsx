import * as React from 'react';
import { readGalleryDetailsResource } from '@/components/appShell/panes/details/galleryDetailsTab';
import { useUnistyles } from 'react-native-unistyles';
import { DocumentTabStrip, type DocumentTabPresentation, type DocumentTabStripTestIds } from '@/components/ui/navigation/DocumentTabStrip';
import { FileIcon } from '@/components/ui/media/FileIcon';
import { Icon, type IconName } from '@/components/ui/icons/Icon';
import type { AppPaneScopeApi } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { DETAILS_TAB_STRIP_METRICS as M } from '@/components/appShell/panes/details/header/detailsTabHeaderMetrics';
import { t } from '@/text';
import { toTestIdSafeValue } from '@/utils/ui/toTestIdSafeValue';
import type { DetailsTabState, DetailsWorkspaceGroupView } from './detailsWorkspaceTypes';
import { hrefForDestinationRef, type DestinationRef } from '@/components/appShell/destinations/compactAppDestinationCatalog';
import { WorkspaceDestinationRow } from '@/components/appShell/workspace/WorkspaceDestinationRow';
import { buildActiveDetailsRouteParams } from '@/components/sessions/panes/url/sessionPaneUrlState';
import { SESSION_BOARD_DESTINATION } from '@/components/sessions/board/sessionBoardDestination';
import { runGuardedTabNavigation } from '@/utils/navigation/runGuardedNavigation';
import { useWorkspaceRouterFacts } from '@/components/appShell/workspace/WorkspaceNavigationContext';
import { closeMountedDetailsTabs, detailsTabNavigationKey } from './detailsTabLifetime';
import { normalizePluginDetailsDestinationResource } from './pluginDetailsDestinationResource';
import type { PluginUiSurfacePlacementProjection } from '@/sync/domains/plugins/ui/projection';
import { resolvePluginSurfaceDestinationIcon } from '@/components/plugins/surfaces/pluginSurfaceDestinations';

export type DetailsTabStripTestIds = DocumentTabStripTestIds;
export type DetailsTabPresentation = DocumentTabPresentation;
export type DetailsTabStripProps = Readonly<{
    sessionId?: string;
    serverId?: string | null;
    paneScopeId?: string;
    resolveTabHref?: (tab: DetailsTabState) => string | null;
    pane: { [K in 'setActiveDetailsTab' | 'pinDetailsTab' | 'unpinDetailsTab' | 'closeDetailsTab']: (...args: Parameters<AppPaneScopeApi[K]>) => void };
    group: DetailsWorkspaceGroupView;
    resolveTabIconName?: ((tab: DetailsTabState) => string | null | undefined) | null;
    resolveTabPresentation?: ((tab: DetailsTabState) => DetailsTabPresentation | null | undefined) | null;
    /** Each tab's name as its group resolves it (`useDetailsTabTitles`); a tab it leaves out keeps its own title. */
    presentedTitles?: ReadonlyMap<string, string>;
    unsavedTabKeys?: ReadonlySet<string>;
    testIds?: DetailsTabStripTestIds;
}>;

export function detailsTabNativeId(paneScopeId: string | undefined, groupId: string, tabKey: string): string {
    return detailsAriaId('tab', paneScopeId, groupId, tabKey);
}

export function detailsTabPanelNativeId(paneScopeId: string | undefined, groupId: string, tabKey: string): string {
    return detailsAriaId('panel', paneScopeId, groupId, tabKey);
}

function detailsAriaId(kind: 'tab' | 'panel', paneScopeId: string | undefined, groupId: string, tabKey: string): string {
    return `details:${kind}:${encodeURIComponent(paneScopeId ?? '')}:${encodeURIComponent(groupId)}:${encodeURIComponent(tabKey)}`;
}

export function detailsTabDestinationRef(tab: DetailsTabState, sessionId: string, serverId: string | null | undefined, paneScopeId?: string): DestinationRef {
    return {
        kind: tab.kind === 'session' ? 'session' : 'sessionDetails',
        params: { id: sessionId, ...(serverId ? { serverId } : {}), ...buildActiveDetailsRouteParams([tab], tab.key, undefined, paneScopeId) },
    };
}

const DETAILS_TAB_GLYPHS: Readonly<Record<string, IconName>> = {
    commit: 'git-commit', scmReview: 'git-diff', scmStash: 'archive',
    scmPullRequest: 'git-pull-request', terminal: 'terminal', executionRunLauncher: 'play',
    'browser-view': 'globe', board: SESSION_BOARD_DESTINATION.icon,
};

/** The glyph a Details tab's chip carries (a file chip draws its file type instead). */
export function resolveDetailsTabGlyph(tab: DetailsTabState, resolveTabIconName?: ((tab: DetailsTabState) => string | null | undefined) | null, placements: readonly PluginUiSurfacePlacementProjection[] = []): IconName {
    if (tab.kind === 'file') return 'file';
    // A folder's gallery carries its folder; this Session's Media its pictures (lab pr974 SG2).
    if (tab.kind === 'gallery') {
        const resource = readGalleryDetailsResource(tab.resource);
        return resource && 'scope' in resource ? 'image' : 'folder';
    }
    const customIcon = resolveTabIconName?.(tab);
    if (customIcon) return customIcon as IconName;
    const resource = tab.kind === 'pluginDetailsDestination' ? normalizePluginDetailsDestinationResource(tab.resource) : null;
    const placement = resource ? placements.find(entry => entry.binding.container === 'detailsTab'
        && entry.binding.destination.pluginId === resource.destination.pluginId
        && entry.binding.destination.localId === resource.destination.localId) : undefined;
    return placement ? resolvePluginSurfaceDestinationIcon(placement) : DETAILS_TAB_GLYPHS[tab.kind] ?? 'circle';
}

/** A Details tab's close, as its strip offers it: an unsaved tab asks first. */
export function useGuardedDetailsTabClose(closeDetailsTab: AppPaneScopeApi['closeDetailsTab'], scopeId?: string): (tabKey: string, finish?: () => void) => true | Promise<boolean> {
    return React.useCallback((tabKey: string, finish = () => closeDetailsTab(tabKey)) => {
        const keys = [scopeId ? detailsTabNavigationKey(scopeId, tabKey) : tabKey];
        return runGuardedTabNavigation(keys, () => closeMountedDetailsTabs(keys, finish));
    }, [closeDetailsTab, scopeId]);
}

/** Details owns resource semantics; DocumentTabStrip owns the shared document chrome. */
export const DetailsTabStrip = React.memo((props: DetailsTabStripProps) => {
    const { theme } = useUnistyles();
    const { sessionId, serverId, resolveTabHref, resolveTabIconName } = props;
    const workspace = useWorkspaceRouterFacts();
    const closeTab = useGuardedDetailsTabClose(props.pane.closeDetailsTab, props.paneScopeId);
    const [previousTitleRows] = React.useState<{ current: ReadonlyMap<DetailsTabState, DetailsTabState> }>(() => ({ current: new Map() }));
    const tabs = React.useMemo(() => {
        const nextTitleRows = new Map<DetailsTabState, DetailsTabState>();
        const rows = props.group.tabs.map(tab => {
            const title = props.presentedTitles?.get(tab.key);
            if (!title || title === tab.title) return tab;
            // Another title changing must not replace an unchanged derived row.
            // Exact source identity keeps every other visual field current.
            const previous = previousTitleRows.current.get(tab);
            const row = previous?.title === title ? previous : { ...tab, title };
            nextTitleRows.set(tab, row);
            return row;
        });
        previousTitleRows.current = nextTitleRows;
        return rows;
    }, [props.group.tabs, props.presentedTitles]);
    const primaryColor = theme.colors.text.primary;
    const secondaryColor = theme.colors.text.secondary;
    const renderLeadingIcon = React.useCallback((tab: DetailsTabState, active: boolean) => {
        if (tab.kind === 'file') return <FileIcon fileName={tab.title} size={M.tabGlyphPx}
            testID={`session-details-tab-file-icon-${toTestIdSafeValue(tab.key)}`} />;
        return <Icon name={resolveDetailsTabGlyph(tab, resolveTabIconName)} size={M.tabGlyphPx}
            color={active ? primaryColor : secondaryColor} />;
    }, [resolveTabIconName, primaryColor, secondaryColor]);
    const wrapTab = React.useCallback((tab: DetailsTabState, content: React.ReactNode) => {
        const href = resolveTabHref ? resolveTabHref(tab)
            : sessionId ? hrefForDestinationRef(EMPTY_CATALOG, detailsTabDestinationRef(tab, sessionId, serverId, props.paneScopeId)) : null;
        const scope = workspace?.read().desktopPresentation;
        const windowTarget = props.paneScopeId && scope?.layoutId ? {
            kind: 'paneTab' as const, serverId: scope.serverId, accountId: scope.accountId,
            layoutId: scope.layoutId, scopeId: props.paneScopeId, tabKey: tab.key,
        } : undefined;
        return <WorkspaceDestinationRow href={href} middleClickBehavior="passthrough" openOptions={windowTarget ? { windowTarget } : undefined}
            onOpened={() => runGuardedTabNavigation(
                [props.paneScopeId ? detailsTabNavigationKey(props.paneScopeId, tab.key) : tab.key],
                () => props.pane.closeDetailsTab(tab.key),
            )}>{content}</WorkspaceDestinationRow>;
    }, [props.pane.closeDetailsTab, props.paneScopeId, resolveTabHref, serverId, sessionId, workspace]);
    return <DocumentTabStrip
        tabs={tabs}
        activeTabKey={props.group.activeTabKey}
        accessibilityLabel={t('common.details')}
        onActivate={props.pane.setActiveDetailsTab}
        onPin={props.pane.pinDetailsTab}
        onUnpin={props.pane.unpinDetailsTab}
        onClose={closeTab}
        resolveTabPresentation={props.resolveTabPresentation}
        unsavedTabKeys={props.unsavedTabKeys}
        testIds={props.testIds}
        tabNativeId={(key) => detailsTabNativeId(props.paneScopeId, props.group.id, key)}
        panelNativeId={(key) => detailsTabPanelNativeId(props.paneScopeId, props.group.id, key)}
        renderLeadingIcon={renderLeadingIcon}
        wrapTab={wrapTab}
    />;
});

const EMPTY_CATALOG = Object.freeze([]);
