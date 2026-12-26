import * as React from 'react';
import { router as appRouter, type Href, type ImperativeRouter } from 'expo-router';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';

import { usePathname, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useSetting, useActiveServerAccountScope } from '@/sync/store/hooks';
import { useIsInsideModalBoundary } from '@/modal/context/ModalBoundaryContext';
import type { FocusReturnTarget } from '@/keyboard/focusReturn';
import { useIsMobileLayoutWidth } from '@/components/sessions/layout/isMobileLayoutWidth';
import { useResolveNewSessionOrdinaryEntryRoute } from './newSessionOrdinaryEntryRoute';
import { newSessionBackgroundLaunches, readRouteSessionId, useNewSessionBackgroundLaunches } from '@/components/sessions/new/modules/newSessionBackgroundLaunches';
import { useNewSessionEmbeddedHostState } from './useNewSessionEmbeddedHostState';
import { holdNewSessionPickerReturn } from './newSessionPickerReturns';
import { requestHomeNewSessionComposerFocus } from './newSessionComposerFocus';
import { useNewSessionEmbeddedHost, type NewSessionEmbeddedHost, type NewSessionHostParams } from './newSessionHost';
import { omitNewSessionPromptLinkParams, readNewSessionPromptLinkOffer, readNewSessionRouteParams } from '@/components/appShell/workspace/promptLinkParams';
import { createDeferredMount } from '@/boot/createDeferredMount';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';

const DeferredNewSessionLaunchRecovery = createDeferredMount<Readonly<{ scope: ServerAccountScope }>>(
    () => import('../hooks/screenModel/NewSessionLaunchRecoveryRuntime').then(module => module.NewSessionLaunchRecoveryRuntime),
);

export type NewSessionShellHost = Readonly<{
    enabled: boolean;
    host: NewSessionEmbeddedHost;
    /**
     * Open and drawn. On a desktop the dock stays in front of every page until the person folds or closes it (owner
     * 2026-12-17). A phone's card spans the window and cannot fold, so there it belongs to the screen that opened
     * it: another screen hides it, its draft kept, and returning shows it again. The draft's own pages (`/new`, its
     * pickers) never draw it over themselves.
     */
    visible: boolean;
    /**
     * Open, on this screen or another: its draft and its composer document live (a picker opened from it still reads
     * it by its exact ref). Close retires that authority independently of the mounted view.
     */
    retained: boolean;
    /** Once opened, retain the editor for this Account even with no dock showing. */
    composerMounted: boolean;
    /**
     * The open dock folded to its pill, in the same seat (desktop). Host state, not a setting: it lives as
     * long as the shell, survives page navigation, and every New entry (`open`) unfolds it.
     */
    collapsed: boolean;
    /** The expanded dock owns input until its exit starts. */
    interactive: boolean;
    beginLeaving: () => void;
    /** The draft is in use on the page shown now, so it takes the composer commands there. */
    claimScreen: () => void;
    focusRequest: number;
    /**
     * The control that opened the dock, for this open only: the dock seats in the page pane that holds it. Entries
     * from outside a page pane keep the page's main column even when a control supplied a focus origin.
     */
    origin: unknown;
    open: (params?: NewSessionHostParams, forceFresh?: boolean, origin?: unknown) => void;
    close: () => void;
    collapse: () => void;
    returnToHost: (draftId: string, patch: Readonly<Record<string, unknown>>) => boolean;
}>;

const ShellHostContext = React.createContext<NewSessionShellHost | null>(null);
const DockInteractiveContext = React.createContext(false);
const DockOwnsComposerCommandsContext = React.createContext(false);
const DockPillShownContext = React.createContext(false);
/** The draft's own pages: the docked `/new` redirect and the pickers its composer opens as routes. */
const isDraftRoute = (pathname: string) => pathname === '/new' || pathname.startsWith('/new/');
// The imperative seed/Action adapters share the mounted shell's entry owner.
// This is one UI entry port, retired with its provider, never a draft or focus registry.
let shellEntry: ((href: Href, origin?: unknown) => boolean) | null = null;

export function interceptNewSessionEntry(href: Href, origin?: unknown): boolean {
    return shellEntry?.(href, origin) ?? false;
}

function entryParams(href: Href): Readonly<Record<string, unknown>> | null {
    if (typeof href === 'string') {
        if (href !== '/new' && !href.startsWith('/new?')) return null;
        const query = href.indexOf('?');
        if (query < 0) return {};
        const search = new URLSearchParams(href.slice(query + 1));
        return Object.fromEntries(Array.from(new Set(search.keys()), key => [key, search.getAll(key)]));
    }
    if (href.pathname !== '/new') return null;
    return href.params ?? {};
}

export function NewSessionShellHostProvider(props: React.PropsWithChildren) {
    const mode = useSetting('newSessionPresentationModeV1');
    const scope = useActiveServerAccountScope();
    const scopeKey = scope ? serverAccountScopeKeySuffix(scope) : '';
    const [openedScopeKey, setOpenedScopeKey] = React.useState<string | null>(null);
    const { host: embeddedHost, replaceParams, markDemanded } = useNewSessionEmbeddedHostState(undefined, { renewOnHandOff: true });
    const resolveOrdinaryEntry = useResolveNewSessionOrdinaryEntryRoute();
    const [visible, setVisible] = React.useState(false);
    const [collapsed, setCollapsed] = React.useState(false);
    const [leaving, setLeaving] = React.useState(false);
    const beginLeaving = React.useCallback(() => setLeaving(true), []);
    const [focusRequest, setFocusRequest] = React.useState(0);
    const [origin, setOrigin] = React.useState<unknown>(null);
    const pathname = usePathname();
    const pathnameRef = React.useRef(pathname);
    pathnameRef.current = pathname;
    const [screen, setScreen] = React.useState<string | null>(null);
    const claimScreen = React.useCallback(() => setScreen(pathnameRef.current), []);
    const isMobileLayout = useIsMobileLayoutWidth();
    const enabled = mode === 'docked';
    const close = React.useCallback(() => {
        setVisible(false);
        setCollapsed(false);
        setLeaving(false);
        newSessionBackgroundLaunches.dismiss();
    }, []);
    // A phone has no pill to fold to (its tab bar's New is the way back): there, folding closes.
    const collapse = React.useCallback(() => {
        if (isMobileLayout) { close(); return; }
        setCollapsed(true);
        setLeaving(false);
    }, [close, isMobileLayout]);
    // However the person opens the Session that just started (Open, the sidebar, a tab, the Inbox, a link), the
    // announcement is done and the dock makes way for it, its next draft kept.
    const { latest } = useNewSessionBackgroundLaunches();
    const startedSessionShown = latest?.kind === 'started' && readRouteSessionId(latest.href) !== null
        && readRouteSessionId(latest.href) === readRouteSessionId(pathname);
    React.useLayoutEffect(() => {
        if (!startedSessionShown) return;
        newSessionBackgroundLaunches.dismiss();
        collapse();
    }, [collapse, startedSessionShown]);
    const open = React.useCallback((params?: Readonly<Record<string, unknown>>, forceFresh = false, opener?: unknown) => {
        const parsed = readNewSessionRouteParams(params ?? {});
        const seededParams = Object.keys(parsed).length > 0 ? parsed : undefined;
        // Only the focused, presented Home registers its field. Seeded and explicit fresh entries own the dock.
        if (enabled && !seededParams && !forceFresh && requestHomeNewSessionComposerFocus()) return;
        if (enabled) {
            // New again focuses the current document; seeded entries and Start another
            // explicitly select a document. Page navigation never reaches this branch.
            if (seededParams || !visible || forceFresh) {
                const ordinary = seededParams ? null : resolveOrdinaryEntry({ forceFresh });
                const promptLink = seededParams ? readNewSessionPromptLinkOffer(seededParams) : null;
                const retainedDraft = !forceFresh && openedScopeKey === scopeKey && promptLink && !seededParams?.draftId
                    ? { draftId: embeddedHost.params.draftId, draftOrigin: embeddedHost.params.draftOrigin }
                    : undefined;
                const entry = seededParams ? { ...retainedDraft, ...(promptLink ? omitNewSessionPromptLinkParams(seededParams) : seededParams) }
                    : { draftId: ordinary!.draftId, draftOrigin: ordinary!.draftOrigin };
                replaceParams({ ...(scope ? { draftServerId: scope.serverId, draftAccountId: scope.accountId } : {}), ...entry }, promptLink);
            }
            markDemanded();
            setOpenedScopeKey(scopeKey);
            setOrigin(opener ?? null);
            setScreen(pathnameRef.current);
            setVisible(true);
            setCollapsed(false);
            setLeaving(false);
            setFocusRequest((request) => request + 1);
            return;
        }
        const entry = resolveOrdinaryEntry({ forceFresh });
        appRouter.push({ pathname: '/new', params: seededParams ?? { draftId: entry.draftId, draftOrigin: entry.draftOrigin } });
    }, [embeddedHost.params.draftId, embeddedHost.params.draftOrigin, enabled, markDemanded, openedScopeKey, replaceParams, resolveOrdinaryEntry, scope, scopeKey, visible]);
    // One return owner keyed by the draft that opened the picker, docked or inline (ruling 2026-11-13 15:07Z): the
    // composer holding that draft takes the result, so no route replacement reopens the dock as a side effect.
    const returnToHost = React.useCallback((draftId: string, patch: Readonly<Record<string, unknown>>) => {
        holdNewSessionPickerReturn(draftId, patch);
        // A page the composer opened for this choice had folded it.
        setCollapsed(false);
        return true;
    }, []);
    const onHandedOff = React.useCallback((destination: Href, outcome?: Readonly<{ opened: boolean }>) => {
        embeddedHost.onHandedOff(destination);
        if (outcome?.opened) collapse();
        else if (typeof destination === 'string') newSessionBackgroundLaunches.presented(destination);
    }, [collapse, embeddedHost.onHandedOff]);
    const host = React.useMemo<NewSessionEmbeddedHost>(() => ({ ...embeddedHost,
        kind: 'docked', createdSessionPresentation: 'inPlace', onHandedOff,
    }), [embeddedHost, onHandedOff]);
    const composerMounted = enabled && openedScopeKey === scopeKey;
    const retained = composerMounted && visible;
    // The docked /new entry is a redirect. Seat its composer on the page the redirect reveals.
    const enteringFromRoute = retained && screen === '/new';
    const onItsScreen = screen === pathname || enteringFromRoute;
    const shown = retained && !isDraftRoute(pathname) && (onItsScreen || !isMobileLayout);
    React.useLayoutEffect(() => {
        if (enteringFromRoute && pathname !== '/new') setScreen(pathname);
    }, [enteringFromRoute, pathname]);
    const interactive = shown && !collapsed && !leaving;
    const value = React.useMemo<NewSessionShellHost>(() => ({ enabled, host, visible: shown, retained, composerMounted, collapsed,
        interactive, beginLeaving, claimScreen, focusRequest, origin, open, close, collapse, returnToHost }),
        [host, enabled, shown, retained, composerMounted, collapsed, interactive, beginLeaving, claimScreen, focusRequest, origin, open, close, collapse, returnToHost] as const);
    React.useLayoutEffect(() => {
        setOpenedScopeKey(null);
        close();
    }, [scopeKey, close]);
    // Provider retirement also retires the only imperative entry port.
    React.useLayoutEffect(() => {
        const entry = (href: Href, opener?: unknown) => {
            if (!enabled) return false;
            const params = entryParams(href);
            if (params === null) return false;
            open(params, false, opener);
            return true;
        };
        shellEntry = entry;
        return () => { if (shellEntry === entry) shellEntry = null; };
    }, [enabled, open]);
    return <ShellHostContext.Provider value={value}>
        {scope ? <DeferredNewSessionLaunchRecovery scope={scope} /> : null}
        <DockInteractiveContext.Provider value={interactive}>
            <DockOwnsComposerCommandsContext.Provider value={interactive && onItsScreen}>
                <DockPillShownContext.Provider value={shown && collapsed && !isMobileLayout}>{props.children}</DockPillShownContext.Provider>
            </DockOwnsComposerCommandsContext.Provider>
        </DockInteractiveContext.Provider>
    </ShellHostContext.Provider>;
}

export function useNewSessionShellHost(): NewSessionShellHost | null { return React.useContext(ShellHostContext); }

export function useNewSessionLaunchRecoveryProvided(): boolean { return React.useContext(ShellHostContext) !== null; }

/**
 * The dock owns composer commands on the screen it was opened or last used on. A page the person moved to since keeps
 * its own composer's focus and keys, with the draft still open in front of it. Dialogs open above the dock.
 */
export function useNewSessionDockBlocksComposerFocus(): boolean {
    const ownsCommands = React.useContext(DockOwnsComposerCommandsContext);
    const inModal = useIsInsideModalBoundary();
    const inDock = useNewSessionEmbeddedHost()?.kind === 'docked';
    return ownsCommands && !inModal && !inDock;
}

/** The folded dock rests under the shown page's composer, which keeps the room for it. */
export function useNewSessionDockPillShown(): boolean {
    return React.useContext(DockPillShownContext);
}

/** The phone dock covers the page's faces. The desktop dock leaves them in view. */
export function useNewSessionDockCoversHomeFaces(): boolean {
    const interactive = React.useContext(DockInteractiveContext);
    const isMobileLayout = useIsMobileLayoutWidth();
    return interactive && isMobileLayout;
}

export function useNewSessionPickerReturnHost(): NewSessionShellHost['returnToHost'] | null {
    return React.useContext(ShellHostContext)?.returnToHost ?? null;
}

export function useNewSessionEntryRouter(): ReturnType<typeof useRouter> {
    const router = useRouter();
    const shell = React.useContext(ShellHostContext);
    return React.useMemo(() => ({ ...router,
        push: ((href, options) => { if (!interceptNewSessionEntry(href)) router.push(href, options); }) as ImperativeRouter['push'],
        replace: ((href, options) => { if (!interceptNewSessionEntry(href)) router.replace(href, options); }) as ImperativeRouter['replace'],
    }), [router, shell?.open]);
}

export function useOpenNewSession(): (options?: Readonly<{ forceFresh?: boolean; opener?: FocusReturnTarget }>) => void {
    const shell = React.useContext(ShellHostContext);
    const router = useRouter();
    const resolveOrdinaryEntry = useResolveNewSessionOrdinaryEntryRoute();
    return React.useCallback((options) => {
        if (shell?.enabled) { shell.open(undefined, options?.forceFresh, options?.opener); return; }
        const { draftId, draftOrigin } = resolveOrdinaryEntry(options);
        router.push({ pathname: '/new', params: { draftId, draftOrigin } });
    }, [resolveOrdinaryEntry, router, shell]);
}
