import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { normalizePluginUiSubPathV1, PluginUiDestinationReferenceV1Schema } from '@happier-dev/protocol/plugins/ui';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { reviewViewRoute } from '@/components/artifacts/artifactViewRoute';
import { readTriageEntryRouteSegmentV1, TRIAGE_APP_PAGE_DESTINATION_V1 } from '@happier-dev/triage-protocol/v1';
import { buildDeploymentEnvironmentHref } from '@/components/projects/deployments/deploymentNavigation';
import type { PluginUiHostApiSurfaceTargetV1 } from '@happier-dev/protocol/plugins/ui';
import { canonicalizeServerUrl } from '@/sync/domains/server/url/serverUrlCanonical';
import { getSavedHomeConnectionAddress, type ServerProfile } from '@/sync/domains/server/serverProfiles';
import { resolveWebappUrlFromServerUrl } from '@/sync/domains/server/url/resolveWebappUrlFromServerUrl';
import {
    APP_PAGE_MACHINE_SEGMENT,
    buildPluginAppPageRoutePath,
    PLUGIN_APP_PAGE_ROUTE_PREFIX,
    type PluginAppPageMachineQualifier,
} from './pluginAppPageRoutePath';

export {
    buildPluginAppPageRoutePath,
    PLUGIN_APP_PAGE_ROUTE_PREFIX,
    type PluginAppPageMachineQualifier,
} from './pluginAppPageRoutePath';

/** Use a host-issued page route and a Home address; the browser resolves its own Account. */
export function buildPluginPageWebRecoveryUrl(routePath: string, serverUrl: string): string | null {
    const home = canonicalizeServerUrl(serverUrl);
    if (!home || !routePath.startsWith('/') || /^[\/][\/\\]/u.test(routePath)) return null;
    const webapp = new URL(resolveWebappUrlFromServerUrl(home));
    const url = new URL(routePath, webapp);
    if (url.origin !== webapp.origin || url.hash) return null;
    url.searchParams.set('server', home);
    return url.href;
}

/** The browser recovery link for a saved Home: it reaches the Home at the address this device connects through. */
export function buildPluginPageWebRecoveryUrlForHome(routePath: string, home: ServerProfile): string | null {
    return buildPluginPageWebRecoveryUrl(routePath, getSavedHomeConnectionAddress({
        canonicalServerUrl: home.canonicalServerUrl ?? home.serverUrl,
        serverIdentityId: home.serverIdentityId,
    }));
}

/** Read the raw path before URL can erase traversal segments. */
export function parsePluginProjectPageRoutePath(href: string): Readonly<{
    workspaceRefId: string; pluginId: string; localId: string; subPath: string;
}> | null {
    const path = href.split(/[?#]/, 1)[0] ?? '';
    const match = /^\/projects\/([^/]+)\/plugins\/([^/]+)\/([^/]+)(?:\/(.*))?\/?$/.exec(path);
    if (!match) return null;
    try {
        const workspaceRefId = decodeURIComponent(match[1]!);
        const pluginId = decodeURIComponent(match[2]!);
        const localId = decodeURIComponent(match[3]!);
        if (!workspaceRefId || workspaceRefId === 'open' || workspaceRefId === 'sources') return null;
        if ([workspaceRefId, pluginId, localId].some(value => !value.trim() || /[\u0000-\u001f\u007f\\]/u.test(value))) return null;
        if ([pluginId, localId].some(value => /\//u.test(value) || value === '.' || value === '..')) return null;
        if (!PluginUiDestinationReferenceV1Schema.safeParse({ pluginId, localId }).success) return null;
        const rawSubPath = (match[4] ?? '').replace(/\/$/, '');
        const decoded = rawSubPath ? rawSubPath.split('/').map(segment => decodeURIComponent(segment)) : [];
        if (decoded.some(segment => /[/\\]/u.test(segment))) return null;
        const subPath = normalizePluginUiSubPathV1(decoded.join('/'));
        return subPath === null ? null : { workspaceRefId, pluginId, localId, subPath };
    } catch { return null; }
}

/** Split the host's Machine qualifier from the path the plugin owns. */
export function readPluginAppPageLocation(subPath: string | null): Readonly<{
    subPath: string;
    machine: PluginAppPageMachineQualifier | null;
}> | null {
    if (subPath === null) return null;
    const [prefix, serverId, machineId, installationId, ...path] = subPath.split('/');
    if (prefix !== APP_PAGE_MACHINE_SEGMENT) return { subPath, machine: null };
    if (!serverId || !machineId || !installationId
        || [serverId, machineId, installationId].some(id => id.trim() !== id || id.includes('\\'))) return null;
    return { subPath: path.join('/'), machine: { serverId, machineId, installationId } };
}

/** The selected entry is part of Triage's shareable route even before its page is declared. */
export function pluginAppPageRouteSelectsEntry(pluginId: string, subPath: string | null): boolean {
    return pluginId === TRIAGE_APP_PAGE_DESTINATION_V1.pluginId
        && (readPluginAppPageLocation(subPath)?.subPath.split('/').some(segment => readTriageEntryRouteSegmentV1(segment) !== null) ?? false);
}

/** Exact app-page address before URL parsing can normalize away invalid path segments. */
export function parsePluginAppPageRoutePath(href: string): Readonly<{
    pluginId: string; localId: string; subPath: string;
}> | null {
    const path = href.split(/[?#]/, 1)[0] ?? '';
    const match = /^\/plugins\/([^/]+)\/([^/]+)(?:\/(.*))?\/?$/.exec(path);
    if (!match) return null;
    try {
        const pluginId = decodeURIComponent(match[1]!);
        const localId = decodeURIComponent(match[2]!);
        if (!PluginUiDestinationReferenceV1Schema.safeParse({ pluginId, localId }).success) return null;
        if ([pluginId, localId].some(value => /[/\\]/u.test(value) || value === '.' || value === '..')) return null;
        const decoded = (match[3] ?? '').replace(/\/$/, '').split('/').map(segment => decodeURIComponent(segment));
        if (decoded.some(segment => /[/\\]/u.test(segment))) return null;
        const subPath = normalizePluginUiSubPathV1(decoded.join('/'));
        return subPath === null ? null : { pluginId, localId, subPath };
    } catch { return null; }
}

export type PluginPageTarget = Readonly<{ kind: 'app'; context?: Readonly<{ kind: 'review'; reviewId: string; serverId?: string | null }> }> | Readonly<{
    kind: 'project';
    workspaceRefId: string;
    serverId?: string | null;
    rawWorktreeId?: string | null;
    rawActiveRootPath?: string | null;
}> | Readonly<{ kind: 'machine'; serverId: string; machineId: string }>
    | Pick<Extract<PluginUiHostApiSurfaceTargetV1, { kind: 'deploymentEnvironment' }>, 'kind' | 'serverId' | 'projectSourceId' | 'environmentId'>;

export function pluginPageTargetKey(target: PluginPageTarget): string {
    if (target.kind === 'machine') return JSON.stringify(['machine', target.serverId, target.machineId]);
    if (target.kind === 'deploymentEnvironment') {
        return JSON.stringify([target.kind, target.serverId, target.projectSourceId, target.environmentId]);
    }
    return target.kind === 'app' ? target.context ? JSON.stringify(['app', 'review', target.context.serverId ?? null, target.context.reviewId]) : 'app' : JSON.stringify([
        'project', target.serverId ?? null, target.workspaceRefId,
        target.rawWorktreeId ?? null, target.rawActiveRootPath ?? null,
    ]);
}

/** Machine plugin destinations share the existing Machine page and its selection query. */
export function buildPluginMachinePageRoutePath(input: Readonly<{
    serverId: string; machineId: string; pluginId: string; localId: string; subPath?: string;
}>): string {
    const subPath = normalizePluginUiSubPathV1(input.subPath ?? '');
    if (subPath === null) throw new Error('plugin_surface_open_sub_path_invalid');
    // The Machine page's one tab encoder, so a link and an in-place tab switch never drift.
    return machinePageHref({ door: 'rail', target: input, tab: {
        id: 'plugin', pluginId: input.pluginId, localId: input.localId, ...(subPath ? { pluginPath: subPath } : {}),
    } });
}

/** One target-aware route builder also owns navigation to a page's local location. */
export function buildPluginPageRoutePath(input: PluginPageTarget & Readonly<{
    pluginId: string; localId: string; subPath?: string; view?: string | null;
}>): string {
    switch (input.kind) {
        case 'app': {
            if (!input.context) return buildPluginAppPageRoutePath(input);
            const subPath = normalizePluginUiSubPathV1(input.subPath ?? '');
            if (subPath === null) throw new Error('plugin_surface_open_sub_path_invalid');
            const query = new URLSearchParams({ pluginId: input.pluginId, localId: input.localId });
            if (subPath) query.set('pluginPath', subPath);
            if (input.view != null && input.view !== input.localId) query.set('view', input.view);
            const path = reviewViewRoute(input.context.reviewId, { serverId: input.context.serverId ?? undefined });
            return `${path}${input.context.serverId == null ? '?' : '&'}${query}`;
        }
        case 'project': return buildPluginProjectPageRoutePath(input);
        case 'machine': return buildPluginMachinePageRoutePath(input);
        case 'deploymentEnvironment': {
            const subPath = normalizePluginUiSubPathV1(input.subPath ?? '');
            if (subPath === null) throw new Error('plugin_surface_open_sub_path_invalid');
            return buildDeploymentEnvironmentHref({ ...input, tab: 'overview', pluginPage: { ...input, subPath } });
        }
    }
}

export function buildPluginProjectPageRoutePath(input: Readonly<{
    workspaceRefId: string; pluginId: string; localId: string; subPath?: string;
    serverId?: string | null; rawWorktreeId?: string | null; rawActiveRootPath?: string | null;
}>): string {
    const root = `/projects/${encodeURIComponent(input.workspaceRefId)}/plugins/${encodeURIComponent(input.pluginId)}/${encodeURIComponent(input.localId)}`;
    const query = new URLSearchParams();
    if (input.serverId?.trim()) query.set('serverId', input.serverId.trim());
    const activeRootPath = readWorkspacePathSpellingV1(input.rawActiveRootPath);
    if (input.rawWorktreeId?.trim()) query.set('worktreeId', input.rawWorktreeId.trim());
    else if (activeRootPath) query.set('activeRootPath', activeRootPath);
    return appendPluginPageRouteSubPath(query.size ? `${root}?${query}` : root, input.subPath ?? '');
}

/** Extend only the plugin-local location of a host-issued root, retaining its query. */
export function appendPluginPageRouteSubPath(routePath: string, subPath: string): string {
    const normalized = normalizePluginUiSubPathV1(subPath);
    if (normalized === null) throw new Error('plugin_surface_open_sub_path_invalid');
    const [root, query] = routePath.split('?', 2);
    const path = normalized ? `${root}/${normalized.split('/').map(encodeURIComponent).join('/')}` : root!;
    return query ? `${path}?${query}` : path;
}

/** The declared view an app-page route names in its `view` query, or `null`. The page resolves it against its views. */
export function readPluginAppPageRouteView(value: unknown): string | null {
    const view = Array.isArray(value) ? value[0] : value;
    return typeof view === 'string' && view.trim() !== '' && !/[/\\]/u.test(view) ? view : null;
}

/**
 * The two identity segments of a generated plugin-page route.
 *
 * Expo Router hands a dynamic segment back as a string or, on a repeated match,
 * an array; both spellings resolve to the same identity here so the screen never
 * carries a second parsing rule. A missing or empty segment resolves to `''`,
 * which the page catalog fails closed on — the host never guesses a page.
 */
export type PluginPageRouteIdentity = Readonly<{
    pluginId: string;
    localId: string;
}>;

/** A contextual app page selected inside an already opened Review Artifact. */
export type PluginReviewPageSelection = PluginPageRouteIdentity & Readonly<{ subPath: string | null; view: string | null }>;

export function readPluginReviewPageSelection(params: Readonly<Record<string, unknown>>): PluginReviewPageSelection | null {
    const identity = readPluginPageRouteIdentity(params);
    if (!identity.pluginId && !identity.localId) return null;
    const rawPath = Array.isArray(params.pluginPath) ? params.pluginPath[0] : params.pluginPath;
    return { ...identity, subPath: rawPath === undefined ? '' : typeof rawPath === 'string'
        ? normalizePluginUiSubPathV1(rawPath) : null, view: readPluginAppPageRouteView(params.view) };
}

function readRouteSegment(value: unknown): string {
    if (Array.isArray(value)) {
        return readRouteSegment(value[0]);
    }
    return typeof value === 'string' ? value.trim() : '';
}

export function readPluginPageRouteIdentity(
    params: Readonly<Record<string, unknown>>,
): PluginPageRouteIdentity {
    return {
        pluginId: readRouteSegment(params.pluginId),
        localId: readRouteSegment(params.localId),
    };
}
