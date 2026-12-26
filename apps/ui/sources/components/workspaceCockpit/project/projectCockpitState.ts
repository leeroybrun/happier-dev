import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { normalizeProjectNavigationItemId } from '@/sync/domains/settings/navigationPlacement';
import { PluginUiDestinationReferenceV1Schema, type PluginUiDestinationReferenceV1 } from '@happier-dev/protocol/plugins/ui';
import { parsePluginProjectPageRoutePath } from '@/components/plugins/pages/pluginPageRoute';
import { buildPluginSurfaceDestinationId } from '@/components/plugins/surfaces/pluginSurfaceDestinations';

import { PROJECT_PAGES, type ProjectPageV1 } from './projectPages';

export { PROJECT_PAGES, PROJECT_PAGE_ROUTE_NAMES, type ProjectPageV1 } from './projectPages';
export type ProjectPageSelection =
    | Readonly<{ kind: 'builtin'; page: ProjectPageV1 }>
    | Readonly<{ kind: 'plugin'; destination: PluginUiDestinationReferenceV1; subPath: string }>;

export function projectPageSelectionId(selection: ProjectPageSelection): ProjectPageV1 | `plugin:${string}` {
    return selection.kind === 'builtin' ? selection.page
        : buildPluginSurfaceDestinationId(selection.destination.pluginId, selection.destination.localId);
}
/** Companion ids are retained registry selections, never alternate Project page routes. */
export type ProjectMobileSurface = ProjectPageV1 | 'browse' | 'git' | 'tabs' | 'terminal' | 'browser';
export type ProjectRememberedSelectionId = ProjectMobileSurface | `plugin:${string}`;

/** The existing selection preference stores page identity only, never a page-local location or input. */
export function readProjectPluginSelectionId(value: string | null | undefined): Extract<ProjectPageSelection, { kind: 'plugin' }> | null {
    const match = /^plugin:([^:]+):([^:]+)$/.exec(value ?? '');
    if (!match) return null;
    const destination = PluginUiDestinationReferenceV1Schema.safeParse({ pluginId: match[1], localId: match[2] });
    return destination.success ? { kind: 'plugin', destination: destination.data, subPath: '' } : null;
}

export function normalizeProjectRememberedSelectionId(value: string | null | undefined): ProjectRememberedSelectionId | null {
    const builtin = normalizeProjectMobileSurface(value);
    if (builtin) return builtin;
    const plugin = readProjectPluginSelectionId(value);
    return plugin ? projectPageSelectionId(plugin) : null;
}
export type ProjectRouteKind = ProjectPageV1 | 'index' | 'terminal';
/** Every built-in page (and the phone terminal) has its own route; the list above is the one owner of the names. */
const PROJECT_ROUTE_PATH = new RegExp(`^/projects/([^/]+)(?:/(${[...PROJECT_PAGES, 'terminal'].join('|')}))?/?$`);

export function normalizeProjectPage(value: string | null | undefined): ProjectPageV1 | null {
    const normalized = value?.trim() ?? '';
    return PROJECT_PAGES.find(page => page === normalized) ?? null;
}

export function normalizeProjectMobileSurface(value: string | null | undefined): ProjectMobileSurface | null {
    const page = normalizeProjectPage(value);
    if (page) return page;
    const normalized = value?.trim() ?? '';
    return normalized === 'browse' || normalized === 'git' || normalized === 'tabs'
        || normalized === 'terminal' || normalized === 'browser' ? normalized : null;
}

export function resolveProjectPageForSurface(surface: ProjectMobileSurface): ProjectPageV1 {
    return normalizeProjectPage(normalizeProjectNavigationItemId(surface)) ?? 'overview';
}

export function resolveProjectRightTabIdForSurface(surface: ProjectMobileSurface): string | null {
    if (surface === 'code' || surface === 'browse') return 'files';
    if (surface === 'changes' || surface === 'git') return 'git';
    if (surface === 'browser' || surface === 'services' || surface === 'scripts' || surface === 'terminal') return surface;
    return null;
}

export function resolveProjectMobileSurfaceIntent(input: Readonly<{
    routeKind: ProjectRouteKind;
    activeRightTabId?: string | null;
    detailsTargetPresent?: boolean;
    overviewVisible?: boolean;
    persistedSurface?: string | null;
    explicitSurfaceHint?: string | null;
}>): ProjectMobileSurface {
    const explicit = normalizeProjectMobileSurface(input.explicitSurfaceHint);
    if (input.routeKind !== 'index') {
        // The pathname owns the page. A hint may only project a companion on that page.
        return explicit ?? input.routeKind;
    }
    return explicit ?? normalizeProjectMobileSurface(input.persistedSurface)
        ?? (input.overviewVisible ? 'overview'
            : input.activeRightTabId === 'files' ? 'browse'
                : input.activeRightTabId === 'git' ? 'git'
                    : input.activeRightTabId === 'browser' ? 'browser'
                    : input.activeRightTabId === 'services' ? 'services'
                        : input.activeRightTabId === 'scripts' ? 'scripts'
                            : input.activeRightTabId === 'terminal' ? 'terminal'
                            : input.detailsTargetPresent ? 'tabs' : 'overview');
}

export type ProjectRouteContext = Readonly<{
    serverId?: string | null;
    layoutId?: string | null;
    /** Selection references a Source attachment; its owner/surface are read from the Artifact. */
    attachedDashboard?: ProjectAttachedDashboardSelection | null;
    comparisonId?: string | null;
    routeParams?: Readonly<Record<string, string | string[] | undefined>>;
}>;
export type ProjectAttachedDashboardSelection = Readonly<{ sourceId: string; artifactId: string; serverId?: string }>;

export function resolveProjectRoutePathForSurface(input: Readonly<{
    workspaceRefId: string;
    surface: ProjectMobileSurface;
    page?: ProjectPageV1;
    rawWorktreeId?: string | null;
    rawActiveRootPath?: string | null;
}> & ProjectRouteContext): `/projects/${string}/${ProjectPageV1}` | `/projects/${string}/${ProjectPageV1}?${string}` {
    const page = input.page ?? resolveProjectPageForSurface(input.surface);
    const basePath: `/projects/${string}/${ProjectPageV1}` = `/projects/${encodeURIComponent(input.workspaceRefId)}/${page}`;
    const searchParams = new URLSearchParams();
    for (const [key, raw] of Object.entries(input.routeParams ?? {})) {
        if (key === 'workspaceRefId' || key === 'pageId' || key === 'pluginId' || key === 'localId' || key === 'subPath'
            || key === 'worktreeId' || key === 'activeRootPath' || key === 'mobileSurface') continue;
        const value = Array.isArray(raw) ? raw[0] : raw;
        if (value !== undefined) searchParams.set(key, value);
    }
    const activeRootPath = readWorkspacePathSpellingV1(input.rawActiveRootPath);
    if (input.rawWorktreeId?.trim()) searchParams.set('worktreeId', input.rawWorktreeId.trim());
    else if (activeRootPath) searchParams.set('activeRootPath', activeRootPath);
    for (const key of ['serverId', 'layoutId', 'comparisonId'] as const) {
        if (input[key] === null) searchParams.delete(key);
        const value = input[key]?.trim();
        if (value) searchParams.set(key, value);
    }
    if (input.attachedDashboard !== undefined) {
        searchParams.delete('dashboardSourceId');
        searchParams.delete('dashboardArtifactId');
        searchParams.delete('dashboardServerId');
        if (input.attachedDashboard) {
            searchParams.delete('layoutId');
            searchParams.set('dashboardSourceId', input.attachedDashboard.sourceId);
            searchParams.set('dashboardArtifactId', input.attachedDashboard.artifactId);
            if (input.attachedDashboard.serverId) searchParams.set('dashboardServerId', input.attachedDashboard.serverId);
        }
    }
    if (input.surface !== page) searchParams.set('mobileSurface', input.surface);
    const query = searchParams.toString();
    return query ? `${basePath}?${query}` : basePath;
}

export function resolveProjectCockpitRouteFromPathname(
    pathname: string | null | undefined,
    persistedSurface?: string | null,
    explicitSurfaceHint?: string | null,
): Readonly<{ workspaceRefId: string; page: ProjectPageV1; surface: ProjectMobileSurface; selection?: ProjectPageSelection }> | null {
    const plugin = parsePluginProjectPageRoutePath(pathname ?? '');
    if (plugin) {
        const query = (pathname ?? '').split('?', 2)[1]?.split('#', 1)[0];
        const hint = normalizeProjectMobileSurface(explicitSurfaceHint ?? new URLSearchParams(query).get('mobileSurface'));
        return { workspaceRefId: plugin.workspaceRefId,
        // Companion APIs keep their closed built-in vocabulary. Selection alone owns the page body.
        page: 'overview', surface: hint && !normalizeProjectPage(hint) ? hint : 'overview', selection: { kind: 'plugin',
            destination: { pluginId: plugin.pluginId, localId: plugin.localId }, subPath: plugin.subPath } };
    }
    if ((pathname ?? '').split(/[?#]/, 1)[0]?.includes('/plugins/')) return null;
    let url: URL;
    try { url = new URL(pathname ?? '', 'https://happier.invalid'); } catch { return null; }
    const match = PROJECT_ROUTE_PATH.exec(url.pathname);
    if (!match) return null;
    let workspaceRefId: string;
    try { workspaceRefId = decodeURIComponent(match[1]!); } catch { return null; }
    // Static selection flows precede checkout acceptance and have no cockpit.
    if (workspaceRefId === 'open' || workspaceRefId === 'sources') return null;
    const routeKind = match[2] as ProjectRouteKind | undefined;
    const rememberedPlugin = routeKind === undefined ? readProjectPluginSelectionId(persistedSurface) : null;
    if (rememberedPlugin) return { workspaceRefId, page: 'overview', surface: 'overview', selection: rememberedPlugin };
    const surface = resolveProjectMobileSurfaceIntent({ routeKind: routeKind ?? 'index', persistedSurface,
        explicitSurfaceHint: explicitSurfaceHint ?? url.searchParams.get('mobileSurface') });
    return { workspaceRefId, page: normalizeProjectPage(routeKind) ?? resolveProjectPageForSurface(surface), surface };
}
