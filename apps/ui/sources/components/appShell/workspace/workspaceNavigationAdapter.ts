import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { CompactAppDestination, DestinationRef } from '../destinations/compactAppDestinationCatalog';
import { hrefForDestinationRef, resolveDestinationRefFromHref } from '../destinations/compactAppDestinationCatalog';
import { createWorkspaceNavigationHistory, recordWorkspaceNavigation, stepWorkspaceNavigation, workspaceNavigationRestorationActions, type WorkspaceNavigationEntry } from './workspaceNavigationHistory';
import { createWorkspaceEmptyTab, reduceWorkspaceState, sameDestinationRef, type WorkspaceAction, type WorkspaceState, type WorkspaceTab } from './workspaceState';
export { sameDestinationRef } from './workspaceState';
import { isWorkflowDraftDestination, isWorkspaceSingletonDestination, resolveWorkspaceDestinationScope, workspaceDestinationNavigationIdentity } from './workspaceDestinationPolicy';
import { createWorkspaceDestinationSplit, createWorkspaceSplit } from './workspaceSplit';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { matchWorkspaceDestinationRoute } from './workspaceRoutes';
import { parseSessionPaneUrlState, serializeSessionPaneUrlState, SESSION_PANE_URL_PARAM_KEYS } from '@/components/sessions/panes/url/sessionPaneUrlState';
import { isSessionDetailsWorkspacePath, resolveSessionCockpitRouteFromPathname } from '@/components/workspaceCockpit/session/sessionCockpitState';

export type WorkspaceOpenOptions = Readonly<{
    mode?: 'preview' | 'newTab' | 'splitLeft' | 'splitRight' | 'splitUp' | 'splitDown';
    tabId?: string;
    groupId?: string;
    beforeTabId?: string | null;
    reuseExisting?: boolean;
    replace?: boolean;
    /** Exact return already selected by an authenticated public flow. */
    admittedEntry?: true;
    /** A phone Details page opens or focuses its own rail tab; the source tab keeps its route. */
    retainSourceTab?: boolean;
    /** Return to Expo’s current overlay over the same local preview. */
    retainOverlaySource?: true;
    /** A retained editor can return from this visit through its preceding history entry. */
    retainedFromTabId?: string;
    temporaryPage?: Readonly<{
        tabId: string;
        opener: NonNullable<WorkspaceTab['temporaryOpener']>;
        stage?: (tabId: string) => boolean;
    }>;
    /** Explicit app-section activation. Ordinary item opens retain the selected section. */
    section?: boolean;
    availableSizePx?: number;
    minimumFirstSizePx?: number;
    minimumSecondSizePx?: number;
    /** Release a source pane only after navigation guards and destination admission succeed. */
    onOpened?: () => void;
}>;

export type WorkspaceTemporaryPageTransition = 'open' | 'finish';

export type WorkspaceOpenDestination = Readonly<{ tabId: string; groupId: string }>;

/** The URL transport does not decide what a tab is or which destination is focused. */
export type WorkspaceUrlTransport = Readonly<{
    commit: (href: string, entry: WorkspaceNavigationEntry, replace: boolean, position: number, temporaryPage?: WorkspaceTemporaryPageTransition) => void;
    adoptCurrent?: (entry: WorkspaceNavigationEntry, position: number) => void;
    traverse?: (direction: -1 | 1) => void;
    /** The browser retains entry positions across reloads; native transports use the local history. */
    canTraverse?: (direction: -1 | 1) => boolean | undefined;
}>;

/** The Projects list's open: the Project at its overview with only its checkout selection. */
const PROJECT_DEFAULT_OPEN_PARAMS = new Set(['workspaceRefId', 'serverId', 'accountId', 'pageId', 'activeRootPath', 'worktreeId']);
function isProjectDefaultOpen(target: DestinationRef): boolean {
    return (target.params.pageId ?? 'overview') === 'overview'
        && Object.keys(target.params).every(key => PROJECT_DEFAULT_OPEN_PARAMS.has(key));
}

// A stored tab's canonical destination is a pure function of the catalog and its (readonly) target.
// The workspace reducer keeps an unchanged tab's target object, so each tab normalizes once per
// catalog instead of on every lookup: a carry asks "is this already open?" on every pointer frame.
const normalizedTabTargets = new WeakMap<readonly CompactAppDestination[], WeakMap<DestinationRef, DestinationRef | null>>();
function normalizedTabTarget(catalog: readonly CompactAppDestination[], target: DestinationRef): DestinationRef | null {
    // Blank tabs share Home's browser URL but have their own destination identity.
    if (target.kind === 'newTab') return target;
    let byTarget = normalizedTabTargets.get(catalog);
    if (!byTarget) { byTarget = new WeakMap(); normalizedTabTargets.set(catalog, byTarget); }
    if (byTarget.has(target)) return byTarget.get(target)!;
    const href = hrefForDestinationRef(catalog, target);
    const normalized = href ? resolveDestinationRefFromHref(catalog, href) : null;
    byTarget.set(target, normalized);
    return normalized;
}

function readSessionIdentity(ref: DestinationRef, scope?: ServerAccountScope | null) {
    const routedSession = ref.params.workspacePathname
        ? resolveSessionCockpitRouteFromPathname(ref.params.workspacePathname) : null;
    if (ref.kind !== 'session' && ref.kind !== 'sessionDetails'
        && (!routedSession || routedSession.sessionId !== ref.params.id)) return null;
    const serverId = ref.params.serverId ?? scope?.serverId;
    // Missing qualifiers denote the current persisted workspace realm.
    return { id: ref.params.id, serverId, accountId: ref.params.accountId
        ?? (areServerProfileIdentifiersEquivalent(serverId, scope?.serverId) ? scope?.accountId : undefined) };
}

export function workspaceRestoredSessionKey(ref: DestinationRef, scope?: ServerAccountScope | null): string | null {
    const address = ref.kind === 'session' && ref.params.id ? readSessionIdentity(ref, scope) : null;
    return address && JSON.stringify([address.id, resolveServerProfileScopeIdForIdentifier(address.serverId), address.accountId]);
}

/**
 * Which restored tab a cold address belongs to: the same Session, Project or declared resource, else the same page.
 * A blank tab and a singleton (admitted by its own policy) have none.
 */
function workspaceRestoredTabKey(ref: DestinationRef, catalog: readonly CompactAppDestination[], scope?: ServerAccountScope | null): string | null {
    const resource = workspaceRestoredResourceKey(ref, scope);
    if (resource !== null) return resource;
    if (ref.kind === 'newTab' || isWorkspaceSingletonDestination(catalog, ref)) return null;
    const declared = workspaceDestinationNavigationIdentity(ref, catalog, scope);
    if (declared !== null) return declared;
    const page = normalizedTabTarget(catalog, ref);
    return page && JSON.stringify([page.kind, Object.keys(page.params).sort().map(key => [key, page.params[key]])]);
}

/** A Session or a Project keeps one tab per Home, whatever page of it the tab shows. */
export function workspaceRestoredResourceKey(ref: DestinationRef, scope?: ServerAccountScope | null): string | null {
    if (ref.kind !== 'project' || !ref.params.workspaceRefId) return workspaceRestoredSessionKey(ref, scope);
    return JSON.stringify([ref.kind, ref.params.workspaceRefId, resolveServerProfileScopeIdForIdentifier(ref.params.serverId ?? scope?.serverId)]);
}

export function readWorkspaceColdPreview(state: WorkspaceState, address: DestinationRef, initialTabId: string | undefined,
    catalog: readonly CompactAppDestination[], scope?: ServerAccountScope | null,
): WorkspaceTab | undefined {
    const id = state.groups[state.focusedGroupId].activeTabId;
    if (id !== initialTabId) return undefined;
    const tab = state.tabs[id];
    const key = tab.preview ? workspaceRestoredTabKey(address, catalog, scope) : null;
    return key !== null && workspaceRestoredTabKey(tab.target, catalog, scope) === key ? tab : undefined;
}

export function findWorkspaceRestoredTab<T extends Pick<WorkspaceTab, 'target'>>(target: DestinationRef, candidates: readonly T[],
    catalog: readonly CompactAppDestination[], scope?: ServerAccountScope | null,
): T | undefined {
    const key = workspaceRestoredTabKey(target, catalog, scope);
    return key === null ? undefined : candidates.find(tab => workspaceRestoredTabKey(tab.target, catalog, scope) === key);
}

type WorkspaceNavigationAdapterInput = Readonly<{
    getState: () => WorkspaceState;
    getCatalog: () => readonly CompactAppDestination[];
    getScope?: () => ServerAccountScope | null;
    getRecentSessionPreviewKeepCount?: () => number;
    dispatch: (action: WorkspaceAction) => void;
    transport: WorkspaceUrlTransport;
    createId: () => string;
    onChange: () => void;
    resolveOpenHref?: (href: string) => string | null;
    /** Capture source intent before a new destination replaces it; commit only after successful navigation. */
    prepareOpen?: (source: WorkspaceNavigationEntry, destination: WorkspaceNavigationEntry,
        options: WorkspaceOpenOptions) => ((opened: WorkspaceNavigationEntry) => void) | undefined;
}>;

/** One navigation, run on the workspace or on a copy of it. `false`: it did not happen. */
export type WorkspaceMove = (navigation: ReturnType<typeof createWorkspaceNavigationAdapter>, getState: () => WorkspaceState) => boolean | void;

/** Whether `move` leaves `tabId` open on its page. It runs on a copy with that tab kept, so the real rules answer. */
export function workspaceMoveKeepsTab(input: WorkspaceNavigationAdapterInput, tabId: string, move: WorkspaceMove): boolean {
    const before = input.getState();
    if (!before.tabs[tabId]) return false;
    let state = reduceWorkspaceState(before, { type: 'promoteTab', tabId });
    const copy = createWorkspaceNavigationAdapter({ ...input, getState: () => state,
        dispatch: action => { state = reduceWorkspaceState(state, action); },
        transport: { commit: () => {} }, onChange: () => {}, prepareOpen: undefined });
    const moved = move({ ...copy, openHref: (href, options, ...rest) => copy.openHref(href, { ...options, onOpened: undefined }, ...rest) }, () => state);
    const kept = state.tabs[tabId];
    return moved !== false && kept !== undefined && sameDestinationRef(kept.target, before.tabs[tabId].target);
}

export function createWorkspaceNavigationAdapter(input: WorkspaceNavigationAdapterInput) {
    let history = createWorkspaceNavigationHistory();
    let sectionPathname: string | null = null;
    const resolveOpenTarget = (href: string): DestinationRef | null => {
        const admitted = input.resolveOpenHref ? input.resolveOpenHref(href) : href;
        const catalog = input.getCatalog();
        const target = admitted ? resolveDestinationRefFromHref(catalog, admitted) : null;
        return target ? resolveWorkspaceDestinationScope(target, catalog, input.getScope?.()) : null;
    };
    const isSessionTerminal = (ref: DestinationRef) => {
        if (ref.params.workspacePathname
            && matchWorkspaceDestinationRoute(ref.params.workspacePathname)?.routeKey === 'session/[id]/terminal') return true;
        if (ref.kind !== 'session') return false;
        const pane = parseSessionPaneUrlState(ref.params);
        return pane?.rightTabId === 'terminal'
            || (!pane?.details && !pane?.rightTabId && pane?.bottomTabId === 'terminal');
    };
    const sessionIdentity = (ref: DestinationRef) => readSessionIdentity(ref, input.getScope?.());
    const sameSessionIdentity = (a: DestinationRef, b: DestinationRef) => {
        const identity = sessionIdentity(a);
        const candidate = sessionIdentity(b);
        return identity !== null && candidate !== null && candidate.id === identity.id
            && (candidate.serverId === identity.serverId || areServerProfileIdentifiersEquivalent(candidate.serverId, identity.serverId))
            && candidate.accountId === identity.accountId;
    };
    const isSessionPhoneSelection = (current: DestinationRef, target: DestinationRef) =>
        sameSessionIdentity(current, target) && current.kind !== 'sessionDetails' && target.kind !== 'sessionDetails'
        && (current.params.workspacePathname !== undefined || target.params.workspacePathname !== undefined
            || current.params.mobileSurface !== undefined || target.params.mobileSurface !== undefined);
    // A Project is one resource per Home: opening it again goes to its tab, like a Session.
    const projectIdentity = (ref: DestinationRef) => ref.kind === 'project' && ref.params.workspaceRefId
        ? { id: ref.params.workspaceRefId, serverId: ref.params.serverId ?? input.getScope?.()?.serverId } : null;
    const sameProjectIdentity = (a: DestinationRef, b: DestinationRef) => {
        const identity = projectIdentity(a);
        const candidate = projectIdentity(b);
        return identity !== null && candidate !== null && candidate.id === identity.id
            && (candidate.serverId === identity.serverId || areServerProfileIdentifiersEquivalent(candidate.serverId, identity.serverId));
    };
    const adoptSessionTarget = (retained: DestinationRef, target: DestinationRef): DestinationRef => {
        const params: Record<string, string> = { ...retained.params, ...target.params,
            ...(retained.params.serverId ? { serverId: retained.params.serverId } : {}),
        };
        const incomingPane = parseSessionPaneUrlState(target.params);
        if (incomingPane?.details) {
            // An addressed resource replaces its previous anchor/view/comparison,
            // while unaddressed side and bottom panes stay in the retained view.
            for (const key of SESSION_PANE_URL_PARAM_KEYS) delete params[key];
            Object.assign(params, serializeSessionPaneUrlState({
                ...parseSessionPaneUrlState(retained.params), ...incomingPane,
            }));
        } else if (retained.kind === 'sessionDetails' && target.kind === 'session'
            && target.params.mobileSurface && target.params.mobileSurface !== 'tabs') {
            // A phone's Details tab that turns to another page of its Session no longer shows that Details page.
            for (const key of SESSION_PANE_URL_PARAM_KEYS) delete params[key];
            Object.assign(params, serializeSessionPaneUrlState({ ...parseSessionPaneUrlState(retained.params), details: undefined }));
        }
        // A responsive return to the Session root must not keep projecting the
        // phone child route from the previous view's params.
        if (!target.params.workspacePathname) delete params.workspacePathname;
        return { ...target, params };
    };
    const findOpenDestination = (target: DestinationRef, state = input.getState(), groupId?: string, tabId?: string,
        mode: WorkspaceOpenOptions['mode'] = 'preview'): WorkspaceOpenDestination | null => {
        const catalog = input.getCatalog();
        const scope = input.getScope?.();
        const singleton = isWorkspaceSingletonDestination(catalog, target);
        const navigationIdentity = workspaceDestinationNavigationIdentity(target, catalog, scope);
        const details = mode !== 'preview' && target.kind === 'session' ? parseSessionPaneUrlState(target.params)?.details : undefined;
        // A kept file placed in its own tab or split needs a tab at that exact address.
        const addressedSessionFile = details?.kind === 'file' && details.openAs === 'pinned';
        const identity = !addressedSessionFile && sessionIdentity(target);
        const tab = Object.values(state.tabs).find(tab => {
            if (tabId && tab.id !== tabId) return false;
            if (groupId && !state.groups[groupId]?.tabIds.includes(tab.id)) return false;
            if (singleton) return tab.target.kind === target.kind && isWorkspaceSingletonDestination(catalog, tab.target);
            if (navigationIdentity !== null) return workspaceDestinationNavigationIdentity(tab.target, catalog, scope) === navigationIdentity;
            const normalized = normalizedTabTarget(catalog, tab.target);
            if (!normalized) return false;
            // Go to a Session retains its pane state. An addressed Details page is
            // its own destination: sharing the Session address cannot select Chat
            // or a different file when an Action asks to reuse an existing tab.
            if (identity && target.kind !== 'sessionDetails') {
                return sameSessionIdentity(normalized, target);
            }
            if (projectIdentity(target)) return sameProjectIdentity(normalized, target);
            return sameDestinationRef(normalized, target);
        });
        const group = tab ? Object.values(state.groups).find(group => group.tabIds.includes(tab.id)) : null;
        return tab && group ? { tabId: tab.id, groupId: group.id } : null;
    };
    const focusedEntry = (): WorkspaceNavigationEntry => {
        const state = input.getState();
        const group = state.groups[state.focusedGroupId];
        const tab = state.tabs[group.activeTabId];
        return { tabId: tab.id, groupId: group.id, target: tab.target, sectionPathname,
            ...(tab.temporaryOpener ? { temporaryOpener: tab.temporaryOpener } : {}) };
    };
    const visit = (replace = false, projectUrl = true, forceProjection = false, section?: 'select' | 'clear', retainedFromTabId?: string, temporaryPage?: WorkspaceTemporaryPageTransition) => {
        const target = focusedEntry().target;
        const catalog = input.getCatalog();
        const pathname = hrefForDestinationRef(catalog, target)?.split(/[?#]/, 1)[0] ?? null;
        const nextSection = section === 'clear' ? null : section === 'select' || sectionPathname === null ? pathname : sectionPathname;
        const sectionChanged = nextSection !== sectionPathname;
        sectionPathname = nextSection;
        const focused = focusedEntry();
        const entry = retainedFromTabId && focused.tabId !== retainedFromTabId
            ? { ...focused, retainedFromTabId } : focused;
        const next = replace && history.index >= 0
            ? { entries: history.entries.map((item, index) => index === history.index ? entry : item), index: history.index }
            : recordWorkspaceNavigation(history, entry);
        const unchanged = next === history;
        if (unchanged && !sectionChanged && !(projectUrl && forceProjection)) return;
        history = next;
        if (projectUrl) {
            const href = hrefForDestinationRef(input.getCatalog(), entry.target);
            if (href) input.transport.commit(href, entry, replace || unchanged, history.index, temporaryPage);
        } else input.transport.adoptCurrent?.(entry, history.index);
        if (!unchanged || sectionChanged) input.onChange();
    };
    const singletonActions = (state: WorkspaceState, target: DestinationRef): readonly WorkspaceAction[] | null => {
        // The catalog owns admission: subpaths never change an app page's mount identity.
        if (!isWorkspaceSingletonDestination(input.getCatalog(), target)) return null;
        const existing = findOpenDestination(target, state);
        return existing ? [
            { type: 'setTarget', tabId: existing.tabId, target },
            { type: 'activateTab', groupId: existing.groupId, tabId: existing.tabId },
        ] : null;
    };
    const isRetiredTemporaryPage = (entry: WorkspaceNavigationEntry) => {
        if (!entry.temporaryOpener) return false;
        const tab = input.getState().tabs[entry.tabId];
        return !tab || !sameDestinationRef(tab.target, entry.target);
    };
    const findTemporaryOpener = (entry: WorkspaceNavigationEntry) => {
        const opener = entry.temporaryOpener;
        if (!opener) return null;
        const { tabs, groups } = input.getState();
        const tab = tabs[opener.tabId];
        const group = Object.values(groups).find(candidate => candidate.tabIds.includes(opener.tabId));
        return group && tab && sameDestinationRef(tab.target, opener.target) ? { tab, groupId: group.id } : null;
    };
    const closeTemporaryPage = (editor: WorkspaceNavigationEntry, projectUrl: boolean) => {
        const opener = findTemporaryOpener(editor);
        input.dispatch({ type: 'closeTab', groupId: editor.groupId, tabId: editor.tabId,
            newTab: createWorkspaceEmptyTab(input.createId()), remember: false });
        // An opener the person closed meanwhile stays closed: the pane shows its last tab, as after any close.
        if (opener) input.dispatch({ type: 'activateTab', groupId: opener.groupId, tabId: opener.tab.id });
        visit(true, projectUrl, true, undefined, undefined, 'finish');
        return true;
    };
    const restore = (entry: WorkspaceNavigationEntry) => {
        if (isRetiredTemporaryPage(entry)) {
            const opener = findTemporaryOpener(entry);
            if (opener) input.dispatch({ type: 'activateTab', groupId: opener.groupId, tabId: opener.tab.id });
            return focusedEntry();
        }
        sectionPathname = entry.sectionPathname === undefined
            ? hrefForDestinationRef(input.getCatalog(), entry.target)?.split(/[?#]/, 1)[0] ?? null
            : entry.sectionPathname;
        const state = input.getState();
        for (const action of singletonActions(state, entry.target) ?? workspaceNavigationRestorationActions(state, entry)) input.dispatch(action);
        const focused = focusedEntry();
        return focused.tabId === entry.tabId && entry.retainedFromTabId
            ? { ...focused, retainedFromTabId: entry.retainedFromTabId } : focused;
    };
    return {
        resolveOpenTarget,
        get sectionPathname() { return sectionPathname; },
        /**
         * The person went back to the main tabs' shared root (`/`), which no workspace section owns: the section they
         * left stops answering for section-scoped readers (the phone bar), and the next open selects a section again.
         */
        clearSection(): void {
            if (sectionPathname === null) return;
            sectionPathname = null;
            input.onChange();
        },
        get history() { return history; },
        get canGoBack() { return input.transport.canTraverse?.(-1) ?? history.index > 0; },
        get canGoForward() { return input.transport.canTraverse?.(1) ?? history.index < history.entries.length - 1; },
        readBackTargetInTab(tabId: string, target: DestinationRef): DestinationRef | undefined {
            const current = history.entries[history.index];
            const preceding = history.entries[history.index - 1];
            if (current?.tabId !== tabId || preceding?.tabId !== tabId || !sameDestinationRef(current.target, target)) return undefined;
            const focused = focusedEntry();
            return focused.tabId === tabId && sameDestinationRef(focused.target, target) ? preceding.target : undefined;
        },
        /** Whether Back shows this address in the same tab. */
        leadsBackTo(tabId: string, href: string): boolean {
            const preceding = this.canGoBack && this.readBackTargetInTab(tabId, focusedEntry().target);
            const target = preceding ? resolveOpenTarget(href) : null;
            return Boolean(preceding && target && sameDestinationRef(preceding, target));
        },
        canReturnToRetained(tabId: string): boolean {
            const current = history.entries[history.index];
            const preceding = history.entries[history.index - 1];
            return this.canGoBack && current?.tabId === tabId && focusedEntry().tabId === tabId
                && preceding !== undefined && current.retainedFromTabId === preceding.tabId
                && input.getState().tabs[preceding.tabId] !== undefined;
        },
        findOpenHref(href: string): WorkspaceOpenDestination | null {
            const target = resolveOpenTarget(href);
            return target ? findOpenDestination(target) : null;
        },
        initialize(href: string, options?: Readonly<{ unresolvedTabId?: string; presentedTabId?: string; backTarget?: DestinationRef }>) {
            if (options?.backTarget) {
                this.openHref(href, { section: true }, false, options.backTarget);
                return;
            }
            const target = resolveOpenTarget(href);
            const focused = focusedEntry();
            // A blank preview seeded from an unowned route has no address to retain.
            const focusedHref = focused.tabId === options?.unresolvedTabId && focused.target.kind === 'newTab'
                ? null : hrefForDestinationRef(input.getCatalog(), focused.target);
            const focusedTarget = focusedHref ? resolveOpenTarget(focusedHref) : null;
            const state = input.getState();
            const scope = input.getScope?.();
            const provisional = target && readWorkspaceColdPreview(state, target, options?.presentedTabId, input.getCatalog(), scope);
            if (provisional && target) {
                const saved = findWorkspaceRestoredTab(target,
                    Object.values(state.tabs).filter(tab => !tab.preview && !tab.presentation), input.getCatalog(), scope);
                if (saved) {
                    // Restoration takes over the saved slot without replacing the mounted page.
                    input.dispatch({ type: 'adoptRestoredTab', tabId: provisional.id, restoredTabId: saved.id,
                        target: sessionIdentity(target) ? adoptSessionTarget(provisional.target, target) : target });
                    visit(true, false, true);
                    return;
                }
            }
            if (target && focusedTarget && sameDestinationRef(focusedTarget, target)) {
                // Several retained panes can have the same URL (notably New Tab).
                // An unchanged address adopts the restored selection, not the first match.
                visit(true, false, true);
                return;
            }
            const reusable = target && sessionIdentity(target) ? findOpenDestination(target) : null;
            if (target && reusable) {
                // Cold admission addresses the Session, not a new pane. Keep its
                // saved view state and Home qualifier while applying explicit URL state.
                const retained = input.getState().tabs[reusable.tabId].target;
                const adopted = adoptSessionTarget(retained, target);
                if (!sameDestinationRef(retained, adopted)) input.dispatch({ type: 'setTarget', tabId: reusable.tabId, target: adopted });
                input.dispatch({ type: 'activateTab', groupId: reusable.groupId, tabId: reusable.tabId });
                visit(true, false, true);
                return;
            }
            // The navigator is already mounting this URL; adopt it rather than
            // dispatching a replacement before its route is registered.
            this.openHref(href, { replace: true }, false);
        },
        openTemporaryPage(href: string, openerTabId: string, stage?: (tabId: string) => boolean): (() => boolean) | null {
            const opener = focusedEntry();
            if (opener.tabId !== openerTabId || !this.openHref(href, {
                tabId: opener.tabId, reuseExisting: false,
                temporaryPage: { tabId: input.createId(), opener: { tabId: opener.tabId, target: opener.target }, stage },
            })) return null;
            const editor = focusedEntry();
            return () => {
                const current = focusedEntry();
                return current.tabId === editor.tabId && sameDestinationRef(current.target, editor.target)
                    && closeTemporaryPage(current, true);
            };
        },
        openHref(href: string, options: WorkspaceOpenOptions = {}, projectUrl = true, backTarget?: DestinationRef): boolean {
            const target = resolveOpenTarget(href);
            if (!target) return false;
            const state = input.getState();
            if (options.tabId && !state.tabs[options.tabId]) return false;
            if (options.groupId && !state.groups[options.groupId]) return false;
            if (options.tabId && options.groupId && !state.groups[options.groupId].tabIds.includes(options.tabId)) return false;
            const temporaryPage = options.temporaryPage;
            if (temporaryPage?.stage?.(temporaryPage.tabId) === false) return false;
            const openingGroupId = options.groupId ?? (options.tabId
                ? Object.values(state.groups).find(group => group.tabIds.includes(options.tabId!))?.id : undefined) ?? state.focusedGroupId;
            const mode = options.mode ?? 'preview';
            const sourceTab = state.tabs[options.tabId ?? state.groups[openingGroupId].activeTabId];
            const sourceEntry: WorkspaceNavigationEntry | undefined = sourceTab
                ? { tabId: sourceTab.id, groupId: openingGroupId, target: sourceTab.target } : undefined;
            if (options.retainOverlaySource) input.transport.adoptCurrent?.(focusedEntry(), history.index);
            if (options.replace && mode === 'preview' && sourceTab && isSessionPhoneSelection(sourceTab.target, target)) {
                options = { ...options, tabId: sourceTab.id, reuseExisting: false };
            }
            const scope = input.getScope?.();
            const isPlainCurrentHomeSession = (ref: DestinationRef) => {
                const identity = readSessionIdentity(ref, scope);
                return ref.kind === 'session' && scope && identity !== null && identity.accountId === scope.accountId
                    && areServerProfileIdentifiersEquivalent(identity.serverId, scope.serverId)
                    && Object.keys(ref.params).every(key => key === 'id' || key === 'serverId' || key === 'accountId');
            };
            const recentSessionPreviewKeepCount = mode === 'preview' && options.tabId === undefined
                && !options.replace && !options.retainSourceTab && !options.retainOverlaySource && !options.section && options.reuseExisting !== false
                && sourceTab?.preview && isPlainCurrentHomeSession(sourceTab.target) && isPlainCurrentHomeSession(target)
                    ? input.getRecentSessionPreviewKeepCount?.() ?? 0 : 0;
            let finishOpen: ((opened: WorkspaceNavigationEntry) => void) | undefined = undefined;
            const admittedSingleton = temporaryPage ? null : singletonActions(state, target);
            // A default Project open retains the current page. An addressed open selects its requested resource.
            // An address the browser already shows (a cold open) always selects its page: the URL isn't written again.
            const addressedProject = target.kind === 'project' && (!projectUrl || !isProjectDefaultOpen(target));
            const presentationPreview = mode === 'preview' && options.reuseExisting !== false
                && (isSessionTerminal(target) || (target.kind === 'session' && (
                    target.params.mobileSurface === 'tabs'
                    || isSessionDetailsWorkspacePath(target.params.workspacePathname)
                )));
            // An ordinary open focuses a known destination, including when its
            // router names the source tab. Only explicit new-tab/split intent
            // creates another tab; a phone view replacement can opt out of reuse.
            const reusable = !isWorkflowDraftDestination(target)
                && (options.reuseExisting || (mode === 'preview' && options.reuseExisting !== false))
                // A Project can have several retained instances. An in-Project preview
                // belongs to its source pane, including that pane's mounted File editor.
                ? (mode === 'preview' && sourceTab && sameProjectIdentity(sourceTab.target, target)
                    ? findOpenDestination(target, state, openingGroupId, sourceTab.id) : null)
                    ?? (presentationPreview ? findOpenDestination(target, state, options.groupId,
                    options.tabId ?? state.groups[openingGroupId].activeTabId) : null)
                    ?? findOpenDestination(target, state, options.reuseExisting ? undefined : options.groupId, undefined, mode) : null;
            const direction = mode === 'splitLeft' ? 'left' : mode === 'splitRight' ? 'right'
                : mode === 'splitUp' ? 'up' : mode === 'splitDown' ? 'down' : null;
            if (direction) {
                if (options.availableSizePx === undefined || options.minimumFirstSizePx === undefined) return false;
                const existing = admittedSingleton ? findOpenDestination(target, state) : reusable;
                const split = {
                    groupId: openingGroupId, direction, createId: input.createId,
                    availableSizePx: options.availableSizePx, minimumExistingSizePx: options.minimumFirstSizePx,
                } satisfies Parameters<typeof createWorkspaceSplit>[1];
                const action = existing
                    ? createWorkspaceSplit(state, { ...split, tabId: existing.tabId })
                    : createWorkspaceDestinationSplit(state, { ...split,
                        tab: { id: input.createId(), target, pinned: false, preview: false } });
                if (!action) return false;
                input.dispatch(action);
                if (existing && (admittedSingleton
                    || ((addressedProject || workspaceDestinationNavigationIdentity(target, input.getCatalog(), scope) !== null)
                        && !sameDestinationRef(state.tabs[existing.tabId].target, target)))) {
                    input.dispatch({ type: 'setTarget', tabId: existing.tabId, target });
                }
            } else if (reusable && !admittedSingleton) {
                const retained = state.tabs[reusable.tabId].target;
                // Reuse retains pane state, but an explicitly selected Session
                // address must qualify a legacy tab before it is projected again.
                if (workspaceDestinationNavigationIdentity(target, input.getCatalog()) !== null) {
                    if (!sameDestinationRef(retained, target)) input.dispatch({ type: 'setTarget', tabId: reusable.tabId, target });
                } else if (target.kind === 'session'
                    && Object.keys(target.params).some(key => key !== 'id' && key !== 'serverId' && key !== 'accountId')) {
                    const adopted = adoptSessionTarget(retained, target);
                    if (!sameDestinationRef(retained, adopted)) input.dispatch({ type: 'setTarget', tabId: reusable.tabId, target: adopted });
                } else if (addressedProject && !sameDestinationRef(retained, target)) {
                    input.dispatch({ type: 'setTarget', tabId: reusable.tabId, target });
                } else if (target.kind === 'session') {
                    const params = { ...retained.params,
                        ...(target.params.serverId ? { serverId: retained.params.serverId ?? target.params.serverId } : {}),
                        ...(target.params.accountId ? { accountId: target.params.accountId } : {}),
                    };
                    const qualified = { ...retained, params };
                    if (!sameDestinationRef(retained, qualified)) input.dispatch({ type: 'setTarget', tabId: reusable.tabId, target: qualified });
                }
                if (mode !== 'preview') input.dispatch({ type: 'promoteTab', tabId: reusable.tabId });
                input.dispatch({ type: 'activateTab', groupId: reusable.groupId, tabId: reusable.tabId });
            } else if (admittedSingleton) {
                if (admittedSingleton.length === 0) return false;
                for (const action of admittedSingleton) input.dispatch(action);
                if (mode === 'newTab') input.dispatch({ type: 'promoteTab', tabId: focusedEntry().tabId });
            } else if (mode === 'preview' && sourceTab && !temporaryPage && !options.retainSourceTab && !options.retainOverlaySource && recentSessionPreviewKeepCount < 2) {
                finishOpen = sourceEntry
                    ? input.prepareOpen?.(sourceEntry, { tabId: sourceTab.id, groupId: openingGroupId, target }, options) : undefined;
                input.dispatch({ type: 'setTarget', tabId: sourceTab.id, target });
                input.dispatch({ type: 'activateTab', groupId: openingGroupId, tabId: sourceTab.id });
            } else {
                const existing = !temporaryPage && (mode === 'preview' || mode === 'newTab')
                    ? Object.values(state.tabs).find((tab) => sameDestinationRef(tab.target, target)
                        && (mode === 'preview' || tab.preview)
                        && (!options.groupId || state.groups[options.groupId].tabIds.includes(tab.id))) : undefined;
                if (existing) {
                    const group = Object.values(state.groups).find((item) => item.tabIds.includes(existing.id));
                    if (!group) return false;
                    if (mode === 'newTab') input.dispatch({ type: 'promoteTab', tabId: existing.id });
                    input.dispatch({ type: 'activateTab', groupId: group.id, tabId: existing.id });
                } else {
                    const tab: WorkspaceTab = { id: temporaryPage?.tabId ?? input.createId(), target, pinned: false, preview: mode === 'preview' && !temporaryPage,
                        ...(temporaryPage ? { temporaryOpener: temporaryPage.opener } : {}) };
                    const openAction: WorkspaceAction = { type: 'openTab', groupId: openingGroupId, tab,
                        beforeTabId: options.beforeTabId, recentSessionPreviewKeepCount,
                        retainPreviewTabId: options.retainOverlaySource ? sourceTab?.id : undefined };
                    finishOpen = sourceEntry
                        ? input.prepareOpen?.(sourceEntry, { tabId: tab.id, groupId: openingGroupId, target }, options) : undefined;
                    // A new preview retires the group's previews; the retained source tab must survive it.
                    if (options.retainSourceTab && sourceTab?.preview) input.dispatch({ type: 'promoteTab', tabId: sourceTab.id });
                    input.dispatch(openAction);
                }
            }
            const opened = focusedEntry();
            finishOpen?.(opened);
            if (backTarget) {
                const backPath = hrefForDestinationRef(input.getCatalog(), backTarget);
                if (backPath) history = recordWorkspaceNavigation(history, {
                    ...opened, target: backTarget, sectionPathname: backPath.split(/[?#]/, 1)[0]!,
                });
            }
            const retainedFromTabId = options.retainedFromTabId ?? (options.retainOverlaySource ? sourceTab?.id : undefined);
            visit(options.replace, projectUrl, true, options.section ? 'select' : undefined,
                history.entries[history.index]?.tabId === retainedFromTabId ? retainedFromTabId : undefined,
                temporaryPage ? 'open' : undefined);
            options.onOpened?.();
            return true;
        },
        activateTab(groupId: string, tabId: string) {
            input.dispatch({ type: 'activateTab', groupId, tabId });
            visit(false, true, true);
        },
        dispatch(action: WorkspaceAction) {
            if (action.type === 'reopenTab') { this.reopenTab(action.tabId); return; }
            const closing = action.type === 'closeTab' || action.type === 'closeTabs';
            const beforeClose = closing ? input.getState() : null;
            input.dispatch(action);
            if (closing && input.getState() === beforeClose) return;
            // Only the freshly inserted Home fallback leaves the selected section.
            const closedToHome = closing && !beforeClose?.tabs[action.newTab.id] && focusedEntry().tabId === action.newTab.id;
            visit(false, true, false, closedToHome ? 'clear' : undefined);
        },
        reopenTab(tabId?: string): boolean {
            const state = input.getState();
            const entry = tabId ? state.recentlyClosed.find(item => item.tab.id === tabId) : state.recentlyClosed[0];
            if (!entry) return false;
            const singleton = singletonActions(state, entry.tab.target)?.find(action => action.type === 'activateTab');
            input.dispatch({ type: 'reopenTab', tabId: entry.tab.id,
                ...(singleton?.type === 'activateTab' ? { reuseTabId: singleton.tabId } : {}),
            });
            visit();
            return true;
        },
        closeTab(groupId: string, tabId: string) {
            this.dispatch({ type: 'closeTab', groupId, tabId, newTab: createWorkspaceEmptyTab(input.createId()) });
        },
        closeTabs(groupId: string, tabIds: readonly string[]) {
            this.dispatch({ type: 'closeTabs', groupId, tabIds, newTab: createWorkspaceEmptyTab(input.createId()) });
        },
        setParams(tabId: string, values: Readonly<Record<string, unknown>>) {
            const state = input.getState();
            const tab = state.tabs[tabId];
            if (!tab) return;
            const params = { ...tab.target.params };
            for (const [key, value] of Object.entries(values)) {
                if (value === undefined || value === null) delete params[key];
                else if (typeof value === 'string') params[key] = value;
                else if (typeof value === 'number' || typeof value === 'boolean') params[key] = String(value);
            }
            const target = { ...tab.target, params };
            if (sameDestinationRef(target, tab.target)) return;
            input.dispatch({ type: 'setTarget', tabId, target });
            if (focusedEntry().tabId === tabId) {
                const current = history.entries[history.index];
                visit(true, true, false, undefined, current?.tabId === tabId ? current.retainedFromTabId : undefined);
            }
        },
        acceptNativeStackHref(href: string) {
            const current = focusedEntry();
            const opener = current.temporaryOpener;
            const target = opener ? resolveDestinationRefFromHref(input.getCatalog(), href) : null;
            if (opener && target && sameDestinationRef(target, opener.target) && closeTemporaryPage(current, false)) return true;
            return this.acceptUrl(href);
        },
        acceptUrl(href: string, entry?: WorkspaceNavigationEntry, position?: number) {
            if (entry) {
                const retired = isRetiredTemporaryPage(entry);
                const restoredEntry = restore(entry);
                const index = position !== undefined && history.entries[position]
                    ? position : history.index;
                history = index >= 0 ? {
                    entries: history.entries.map((item, at) => at === index ? restoredEntry : item), index,
                } : recordWorkspaceNavigation(history, restoredEntry);
                const restoredHref = retired ? hrefForDestinationRef(input.getCatalog(), restoredEntry.target) : null;
                if (restoredHref) input.transport.commit(restoredHref, restoredEntry, true, history.index);
                else input.transport.adoptCurrent?.(restoredEntry, history.index);
                input.onChange();
                return true;
            }
            const target = resolveDestinationRefFromHref(input.getCatalog(), href);
            if (!target) return false;
            const current = focusedEntry();
            // Phone chrome mirrors an already selected pane into its fullscreen route.
            // That handoff (and its return) keeps the destination, Account lifetime and retained
            // source slot. An independently addressed Details resource still opens separately.
            const sameSession = sameSessionIdentity(current.target, target);
            const currentDetails = parseSessionPaneUrlState(current.target.params)?.details;
            const nextDetails = parseSessionPaneUrlState(target.params)?.details;
            const detailsProjection = sameSession && (
                (current.target.kind === 'session' && target.kind === 'sessionDetails' && currentDetails !== undefined
                    && sameStrictJsonValue(currentDetails, nextDetails, { omitUndefinedObjectMembers: true }))
                || (current.target.kind === 'sessionDetails' && target.kind === 'session'
                    && (nextDetails === undefined || sameStrictJsonValue(currentDetails, nextDetails, { omitUndefinedObjectMembers: true })))
                // A File page can update its location without becoming a new resource. In particular,
                // phone Track's line reveal and the page's route projection share the existing tab memory.
                || (current.target.kind === 'sessionDetails' && target.kind === 'sessionDetails'
                    && currentDetails?.kind === 'file' && nextDetails?.kind === 'file'
                    && currentDetails.path === nextDetails.path)
            );
            const currentSession = sessionIdentity(target)
                && findOpenDestination(target, input.getState(), undefined, current.tabId);
            const changedSessionParams = currentSession ? Object.entries(target.params).filter(([key, value]) =>
                key !== 'id' && key !== 'serverId' && key !== 'accountId' && current.target.params[key] !== value) : null;
            // Readiness may re-admit the cold URL after initialization. Its Home
            // alias and omitted view state must not replace the same current pane.
            if (sameDestinationRef(current.target, target)
                || (current.target.kind === target.kind && changedSessionParams?.length === 0
                    && current.target.params.workspacePathname === target.params.workspacePathname)) {
                input.transport.adoptCurrent?.(current, history.index);
                return true;
            }
            // Phone cockpit selection changes the current view, not its retained pane.
            // Fullscreen tool routes and root mobileSurface URLs are views of the
            // same Session. Adopting one must replace the current view, including
            // when the departing route is /git rather than the Session root.
            const phoneSelection = isSessionPhoneSelection(current.target, target);
            return this.openHref(href, phoneSelection
                ? { tabId: current.tabId, reuseExisting: false }
                : detailsProjection ? { tabId: current.tabId } : {}, false);
        },
        step(direction: -1 | 1) {
            if (direction === -1 ? !this.canGoBack : !this.canGoForward) return;
            if (input.transport.traverse) {
                input.transport.traverse(direction);
                return;
            }
            const next = stepWorkspaceNavigation(history, direction);
            if (!next.entry) return;
            history = next.history;
            const restoredEntry = restore(next.entry);
            history = { ...history, entries: history.entries.map((item, index) => index === history.index ? restoredEntry : item) };
            const href = hrefForDestinationRef(input.getCatalog(), restoredEntry.target);
            if (href) input.transport.commit(href, restoredEntry, true, history.index);
            input.onChange();
        },
    };
}
