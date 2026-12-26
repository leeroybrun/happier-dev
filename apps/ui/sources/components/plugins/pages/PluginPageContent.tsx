import { resolveInstalledPluginText } from '@/sync/domains/plugins/ui/installedPluginText';
import * as React from 'react';
import { DefaultBackButton } from '@/components/navigation/Header';
import { ownChromeHeaderLeft, ownChromeHeaderRight } from '@/components/navigation/ownChromeHeaderItems';
import { NavigationContext } from 'expo-router/build/react-navigation/native/index';
import { PluginUiOpenPageMachinePickerRequestV1Schema, PluginUiSetUnsavedChangesRequestV1Schema, type PluginUiOpenPageMachinePickerRequestV1 } from '@happier-dev/protocol/plugins/ui';
import { Platform, View } from 'react-native';
import { Stack } from '@/components/appShell/workspace/destinationRoute';
import { NativeDestinationIdentityContext, useDestinationInstanceIdentity, type OpenTemporaryWorkspacePage } from '@/components/appShell/workspace/destinationInstanceContext';
import type { PluginSurfaceOpenHandler } from '@/components/plugins/surfaces/openPluginSurface';
import { useIsAppDestinationRootPath } from '@/components/appShell/destinations/useCompactAppDestinations';
import { retryableLazy } from '@/components/ui/performance/retryableLazy';

const LazyPhoneMainTabLine = retryableLazy(
    () => import('@/components/navigation/shell/PhoneMainTabLine').then((module) => ({ default: module.PhoneMainTabLine })),
);
import { useDeviceType } from '@/utils/platform/responsive';
import {
    type DestinationScreenOptions, useDestinationFocus, useDestinationInstanceKey, useDestinationNavigation,
    useDestinationPageTitle, useDestinationRouter, useDestinationVisibility,
} from '@/components/appShell/workspace/DestinationInstanceHost';

import { PluginSurfacePlacementHost } from '@/components/plugins/surfaces';
import { PluginSurfaceFallback } from '@/components/sessions/panes/PluginSurfaceFallback';
import { PluginPageBackStepProvider } from '@/components/plugins/shared/PluginPageBackStep';
import {
    PluginAppPageLoadingFrame, PluginPageColumnEdges, PluginPageIdentityHeaderProvider, pluginCanvasPageFrameStyle, pluginPageContentFrameStyle,
} from '@/components/plugins/shared/PluginPageIdentityHeader';
import { PluginMachineExecutionOriginSelectorView, usePluginMachineExecutionOriginPagePickerState, type PluginOriginPagePicker } from '@/components/settings/machines/PluginMachineExecutionOriginSelector';
import { NavigationLargeTitleProvider, useNavigationTitleChromeShowsTitle } from '@/components/ui/layout/navigationTitleChrome';
import { PluginPagePresentation } from './PluginPagePresentation';
import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useNativeBackLayerBackHandler } from '@/components/ui/overlays/NativeBackLayerBoundary';
import { navigateRetainingDraft } from '@/utils/navigation/runGuardedNavigation';
import { useUnsavedDraftNavigationGuard } from '@/utils/navigation/useUnsavedDraftNavigationGuard';
import { createPluginSurfaceHostApiError, type PluginSurfaceHostApiMethodHandler } from '@/components/plugins/surfaces/createPluginSurfaceHostApi';
import { isHappierTextEntryTarget } from '@happier-dev/plugin-ui/presentation';
import { ESCAPE_LAYER_PRIORITIES, useEscapeLayer } from '@/keyboard/escape';
import type { BoundPluginSurfaceBinding } from '@/components/plugins/surfaces/boundPluginSurfaceController';
import { usePluginSurfaceDestinationNavigationBinding } from '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation';
import { createPluginSurfaceLaunchAuthority, resolveSelectedPluginSurfaceLaunchAuthority } from '@/components/plugins/surfaces/pluginSurfaceLaunchAuthority';
import { isPluginSurfaceMachineBound, usePluginSurfaceExecutionOrigin } from '@/components/plugins/surfaces/pluginSurfaceExecutionOrigin';
import { t } from '@/text';
import { buildPluginDetailRoute } from '@/components/settings/plugins/model/pluginsSurfaceRoutes';
import { usePluginDetailNavigation } from './pluginDetailNavigation';
import { PluginPageCanvasChromeContext, PluginPageNavigationContext } from './pluginPageNavigationContext';
import { useSideChatLauncherReservePx } from '@/components/sessions/sideChat/sideChatLauncherReserve';
import { PluginMachineExecutionChipFitContext, type PluginMachineExecutionCanvasChip } from '@/components/settings/machines/pluginMachineExecutionChipFit';
import { useClaimPhoneBottomForPageBar } from '@/components/navigation/mobile/chrome/PageBarFoldedChrome';

import type { PluginUiProjectionCurrentness } from '@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness';
import type { AppShellPluginUiPageProjection } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { usePluginPageCatalogState } from '@/components/appShell/plugins/usePluginPageCatalogState';
import { PageNotFound } from '@/components/navigation/PageNotFound';
import { resolvePluginPageView, type PluginPage } from './pluginPages';
import type { PluginUiPolicyEvaluationContext } from '@/sync/domains/plugins/ui/policy';
import {
    usePluginPageLaunch,
} from '@/components/plugins/pages/pluginPageNavigation';
import { createPluginPageLocationOwner, type PluginPageLocationOwner } from '@/components/plugins/pages/pluginPageLocation';
import { buildPluginPageWebRecoveryUrlForHome, pluginPageTargetKey } from './pluginPageRoute';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { openExternalUrlWithFeedback } from '@/hooks/ui/useOpenExternalUrl';
import { FloatingChromeClearedFrame } from '@/components/ui/layout/FloatingChromeClearedFrame';
import { RetainedPanelSurface } from '@/components/ui/panels/RetainedPanelSurface';
import {
    PluginPageHeaderActions,
    resolvePluginPageHeaderActions,
} from '@/components/plugins/pages/pluginPageHeaderActions';

/**
 * The host route surface for `app.page` plugin destinations (EU-5b).
 *
 * The host owns the route — `/plugins/<pluginId>/<localId>/*` — and the plugin
 * owns everything under it. This screen resolves the qualified page from the
 * two identity segments, hands the surface only the remainder as `subPath`, and
 * mounts it through the SAME `PluginSurfacePlacementHost` every other placement
 * uses, so a page is not a second mount path.
 *
 * A page that is missing, disabled, stale, uninstalled or blocked by policy
 * degrades VISIBLY here: the catalog resolves it to a `disabledReason` and the
 * route renders the canonical unavailable surface rather than a blank screen or
 * a redirect that would hide the fact from the user.
 */
/** Machine presentation updates belong to route controls, not the page identity. */
function PluginPageRouteActions(props: Readonly<{
    pluginId: string;
    page: PluginPage | null;
    projection: PluginUiProjectionCurrentness['pluginUiProjection'];
    surfaceTarget?: Parameters<typeof usePluginSurfaceExecutionOrigin>[0]['surfaceTarget'];
    contextualExecutionTarget?: React.ComponentProps<typeof PluginSurfacePlacementHost>['contextualExecutionTarget'];
    accountLifetime: PluginUiProjectionCurrentness['accountLifetime'];
    pagePicker: PluginOriginPagePicker;
    compact: boolean;
    headerActions: Omit<React.ComponentProps<typeof PluginPageHeaderActions>, 'isDaemonExecutionCurrent'> | null;
}>): React.ReactElement {
    const needsMachineExecution = !!props.page && isPluginSurfaceMachineBound({
        pluginId: props.pluginId,
        surface: props.page.placement,
        projection: props.projection,
        contextualTarget: props.contextualExecutionTarget,
    });
    const fixedMachine = props.contextualExecutionTarget?.installationId !== undefined;
    const execution = usePluginSurfaceExecutionOrigin({
        pluginId: props.pluginId,
        projection: props.projection,
        entry: props.page?.placement,
        enabled: needsMachineExecution,
        includeMachineCandidates: !fixedMachine,
        contextualTarget: props.contextualExecutionTarget,
        surfaceTarget: props.page?.placement.target.kind === 'project' ? props.surfaceTarget : undefined,
    });
    const actionAuthority = fixedMachine && needsMachineExecution
        ? execution.selectedSupply && createPluginSurfaceLaunchAuthority({
            ...execution.selectedSupply, accountLifetime: props.accountLifetime,
        })
        : props.headerActions?.actionAuthority;
    return <>
        {needsMachineExecution && !fixedMachine && execution.canChooseMachine ? <PluginMachineExecutionOriginSelectorView pluginId={props.pluginId} pagePicker={props.pagePicker} selection={execution.selection} presentation="chip" compact={props.compact}
            groupTitle={t('settingsPlugins.executionOriginTitle')} testIDPrefix="plugin-page-execution" /> : null}
        {props.headerActions ? <PluginPageHeaderActions {...props.headerActions}
            actionAuthority={actionAuthority}
            machineActionsById={fixedMachine ? execution.machineActionsById : undefined}
            isDaemonExecutionCurrent={execution.isExecutionOriginCurrent} /> : null}
    </>;
}

const signedInLinkLaunchInput = { signedInLink: true } as const;

export function PluginPageContent(props: Readonly<{
    page: PluginPage | null;
    /**
     * The route's page catalog, where a page that presents another of its plugin's declared views a lens apart
     * (`replacePageLocation` `view`) finds that view's title. Absent: the chrome names the mounted page.
     */
    views?: readonly PluginPage[];
    projection: AppShellPluginUiPageProjection;
    routePathFor: (subPath: string, view: string | null) => string;
    readBackLocation?: () => string | undefined;
    /** The declared view the route names (`?view=`): the chrome titles it from the first frame of a cold load. */
    initialView?: string | null;
    contextualExecutionTarget?: React.ComponentProps<typeof PluginSurfacePlacementHost>['contextualExecutionTarget'];
    projectContext?: React.ComponentProps<typeof PluginSurfacePlacementHost>['projectContext'];
    deploymentEnvironment?: React.ComponentProps<typeof PluginSurfacePlacementHost>['deploymentEnvironment'];
    isHostCurrent?: React.ComponentProps<typeof PluginSurfacePlacementHost>['isHostCurrent'];
    reviewContext?: React.ComponentProps<typeof PluginSurfacePlacementHost>['reviewContext'];
    joinedArtifact?: React.ComponentProps<typeof PluginSurfacePlacementHost>['joinedArtifact'];
    policyContext?: PluginUiPolicyEvaluationContext;
    appChrome?: boolean;
    accountScopeRestoring?: boolean;
    entryDetail?: boolean;
    /** The target adapter chooses its incumbent physical host inside page focus/visibility. */
    renderContent?: (content: React.ReactElement) => React.ReactNode;
    pluginId: string;
    localId: string;
    /** Canonical plugin-local location; `''` at the page root. */
    subPath: string | null;
}>): React.ReactElement {
    const isFocused = useDestinationFocus();
    const isVisible = useDestinationVisibility();
    const router = useDestinationRouter();
    const projection = props.projection;
    const page = props.page;

    const accountLifetime = projection.accountLifetime;
    // An app-scope projection is a catalog union, so its top-level machine and
    // generation are intentionally absent when more than one contributor is
    // selected. Page chrome belongs to this exact admitted page instead: reuse
    // the selected-origin resolver that already fences launch authority rather
    // than falling back to the aggregate projection.
    const pageHeaderActionAuthority = React.useMemo(() => (
        resolveSelectedPluginSurfaceLaunchAuthority({
            placement: page?.placement ?? null,
            accountLifetime,
        })
    ), [accountLifetime, page?.placement]);
    // Header actions are host chrome rather than a mounted plugin renderer,
    // but they still make daemon-backed Action calls. This scope only borrows
    // the incumbent Account lifetime and component/projection lifetime so the
    // canonical dispatcher can cancel and reject a retired header invocation.
    const pageHeaderActionScope = React.useMemo(
        () => new AbortController(),
        [accountLifetime, page, pageHeaderActionAuthority, projection.pluginUiProjection],
    );
    React.useEffect(() => {
        const retirement = accountLifetime?.onRetire(() => pageHeaderActionScope.abort());
        return () => {
            retirement?.dispose();
            pageHeaderActionScope.abort();
        };
    }, [accountLifetime, pageHeaderActionScope]);
    const isPageHeaderActionCurrent = React.useCallback(() => (
        !pageHeaderActionScope.signal.aborted
        && accountLifetime?.isCurrent() === true
        && props.isHostCurrent?.() !== false
    ), [accountLifetime, pageHeaderActionScope, props.isHostCurrent]);
    const appTargetBinding = usePluginSurfaceDestinationNavigationBinding();
    const destinationInstance = useDestinationInstanceIdentity();
    const nativeScene = React.useContext(NativeDestinationIdentityContext);

    // The page location owner decides when a detail needs a history entry.
    // Back and Forward traverse that history on every platform.
    //
    // The live location and mount currentness are read through refs so the
    // owner's identity is the PAGE's, not a value that changes on every
    // navigation. Rebuilding it per location would rearm a fresh participant
    // mid-interaction and lose the step the user is standing on.
    const pageLocationRef = React.useRef<string | null>(props.subPath);
    pageLocationRef.current = props.subPath;
    const pageIsMountedRef = React.useRef(true);
    React.useEffect(() => {
        pageIsMountedRef.current = true;
        return () => { pageIsMountedRef.current = false; };
    }, []);
    const pageTargetKey = page ? pluginPageTargetKey(page.target) : null;
    // One dirty fact per physical page/Account/target, with synchronous admission
    // and notifications only on transitions. No edited content crosses this seam.
    const dirtyOwner = React.useMemo(() => {
        let isDirty = false;
        const listeners = new Set<() => void>();
        const dirty = {
            get current() { return isDirty; },
            set current(next: boolean) {
                if (isDirty === next) return;
                isDirty = next;
                for (const listener of listeners) listener();
            },
        };
        return {
            dirty,
            getSnapshot: () => isDirty,
            subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
            publish: (next: boolean) => { dirty.current = next; },
        };
    }, [accountLifetime, pageTargetKey, props.localId, props.pluginId]);
    const hasUnsavedChanges = React.useSyncExternalStore(dirtyOwner.subscribe, dirtyOwner.getSnapshot, dirtyOwner.getSnapshot);
    const dirtyFact = dirtyOwner.dirty;
    const publishDirty = dirtyOwner.publish;
    const targetKeyRef = React.useRef(pageTargetKey);
    targetKeyRef.current = pageTargetKey;
    React.useLayoutEffect(() => {
        const retirement = accountLifetime?.onRetire(() => publishDirty(false));
        return () => retirement?.dispose();
    }, [accountLifetime, publishDirty]);
    const locationOwnerRef = React.useRef<PluginPageLocationOwner | null>(null);
    const canLeaveHistoryWithoutDiscard = React.useCallback(() => locationOwnerRef.current?.hasPreservingBackStep() === true, []);
    const discardDirtyFact = React.useCallback(() => publishDirty(false), [publishDirty]);
    const captureDecisionCurrentness = React.useCallback(() => {
        const location = pageLocationRef.current;
        const target = targetKeyRef.current;
        return () => pageIsMountedRef.current && accountLifetime?.isCurrent() === true
            && pageLocationRef.current === location && targetKeyRef.current === target;
    }, [accountLifetime]);
    const navigation = React.useContext(NavigationContext);
    const departure = useUnsavedDraftNavigationGuard({ navigation, isDirty: hasUnsavedChanges, isDirtyRef: dirtyFact,
        onDiscard: discardDirtyFact, captureDecisionCurrentness, canLeaveHistoryWithoutDiscard, tag: 'PluginPageContent.unsavedChanges' });
    const requestDeparture = departure.requestLeaveAndWait;
    const allowPreservingReplacement = page?.placement.renderer.kind === 'reactNative';
    // Read once per owner: later routes this owner writes carry the view it settled, not the one the mount arrived on.
    const initialViewRef = React.useRef(props.initialView ?? null);
    initialViewRef.current = props.initialView ?? null;
    const locationOwner = React.useMemo(() => createPluginPageLocationOwner({
        pageLocalId: props.localId,
        currentSubPath: () => pageLocationRef.current,
        initialView: initialViewRef.current,
        routePathFor: props.routePathFor,
        replaceLocation: (routePath) => {
            router.replace(routePath as Parameters<typeof router.replace>[0]);
        },
        returnToLocation: routePath => router.returnTo?.(routePath as Parameters<typeof router.replace>[0]) === true,
        pushLocation: routePath => { router.push(routePath as Parameters<typeof router.push>[0]); },
        isCurrent: () => pageIsMountedRef.current && accountLifetime?.isCurrent() !== false,
        beforeReplace: options => requestDeparture(() => pageIsMountedRef.current
            && accountLifetime?.isCurrent() === true && options?.signal?.aborted !== true),
        retainEditor: navigate => navigateRetainingDraft(dirtyFact, navigate),
        allowPreservingReplacement,
    }), [accountLifetime, allowPreservingReplacement, dirtyFact, props.localId, props.pluginId, props.routePathFor, requestDeparture, router]);
    locationOwnerRef.current = locationOwner;
    React.useEffect(() => () => locationOwner.dispose(), [locationOwner]);
    const pageIsLive = props.subPath !== null && !!page && page.disabledReason === null;
    // Addressed by the ROUTE, not by the resolved catalog entry: the launch
    // input belongs to the navigation that carried it, so it must be delivered
    // — and, when this location is not a live page, retired — from the same two
    // identity segments plus the plugin-local location the user arrived at.
    const launch = usePluginPageLaunch({
        pluginId: props.pluginId,
        localId: props.localId,
        // Qualified links carry their own location. The Account-wide launch
        // queue belongs to the unqualified page's selected producer.
        subPath: props.joinedArtifact || props.contextualExecutionTarget?.installationId !== undefined ? null : props.subPath,
        preserveDeliveredLaunch: pageIsLive && locationOwner.preservesCurrentEditor(),
    });
    // A companion opened from this page shows the page's own entity: its launch input and current location.
    const pageLaunchInput = props.joinedArtifact ? signedInLinkLaunchInput : launch?.input;
    const surfaceInput = React.useMemo(() => ({
        ...(pageLaunchInput === undefined ? {} : { launchInput: pageLaunchInput }), subPath: props.subPath,
        ...(props.reviewContext ? { review: props.reviewContext } : {}),
    }), [pageLaunchInput, props.subPath, props.reviewContext]);
    const temporaryPageOwner = (destinationInstance ?? nativeScene)?.navigation?.openTemporaryPage;
    const pageOpenFacts = React.useRef({ isFocused, isVisible, pageIsLive, temporaryPageOwner, isPageHeaderActionCurrent });
    pageOpenFacts.current = { isFocused, isVisible, pageIsLive, temporaryPageOwner, isPageHeaderActionCurrent };
    // Reads its facts when called: a new identity here rebuilds the mounted page and ends every read it has running.
    const openTemporaryPage = React.useCallback<OpenTemporaryWorkspacePage>((href, stage) => {
        const facts = pageOpenFacts.current;
        if (!facts.isFocused || !facts.isVisible || !facts.pageIsLive || !facts.isPageHeaderActionCurrent()) return false;
        return facts.temporaryPageOwner?.(href, stage) ?? false;
    }, []);
    // The App binding keeps the qualified resolver. This mount lends only its
    // own runtime-local Workspace operation for a requested temporary page.
    const appOpenSurface = appTargetBinding?.openSurface;
    const openSurface = React.useMemo<PluginSurfaceOpenHandler | undefined>(() => appOpenSurface
        ? (request, sourceAccount, openerRegion) => appOpenSurface(request, sourceAccount, openerRegion,
            request.presentation === 'temporary' && pageOpenFacts.current.temporaryPageOwner ? openTemporaryPage : undefined)
        : undefined, [appOpenSurface, openTemporaryPage]);
    const detailNavigation = usePluginDetailNavigation({ identity: `${props.pluginId}/${props.localId}`,
        lifetime: accountLifetime, scope: accountLifetime?.scope ?? null, live: pageIsLive,
        presented: isFocused && isVisible, title: page?.label ?? props.pluginId, openSurface, surfaceInput });
    const setPageNavigation = React.useCallback<PluginSurfaceHostApiMethodHandler>(request =>
        detailNavigation.owner.setPageNavigation(request.payload), [detailNavigation.owner]);
    const scopeActionOwner = React.useMemo(() => ({ kind: 'shell.columns' as const,
        columns: { main: () => detailNavigation.readColumn('main') },
    }), [detailNavigation.readColumn]);
    // A location this owner did not settle on — a push, a deep link, or the
    // user's own history walk — retires the declared step. Losing the live
    // page does the same even if its route sub-path has not moved; otherwise a
    // later renderer could inherit a Back step declared by a retired one.
    React.useLayoutEffect(() => {
        locationOwner.retireForeignLocationChange(pageIsLive ? props.subPath : null);
    }, [locationOwner, pageIsLive, props.subPath]);
    // Registered through the app's ONE native-Back layer owner for the whole
    // focused lifetime of a live page, rather than only while a step is
    // declared. React Native dispatches Back in REVERSE registration order, so
    // a listener that came and went with plugin state would keep changing its
    // position relative to overlays that registered later; a stable
    // registration keeps "overlay first, then the page, then ordinary
    // navigation" true no matter when the plugin declared its step. Going
    // through the layer owner rather than `BackHandler` directly is what makes
    // an enclosing pane yield to this page, and what keeps a retained,
    // invisible underlay from answering a Back the user aimed at what they see.
    const consumePageBack = React.useCallback(() => {
        if (!dirtyFact.current && !locationOwner.hasBackStep()) return false;
        router.back();
        return true;
    }, [dirtyFact, locationOwner, router]);
    useNativeBackLayerBackHandler(
        Platform.OS === 'android' && isFocused && pageIsLive,
        consumePageBack,
    );
    // Escape is the desktop and web keyboard's Back, and it is NOT navigation:
    // it has to be ordered against the overlays, popovers, palettes and modals
    // that must consume it first. That ordering is the app's Escape layer stack,
    // so the page joins it at pane priority rather than installing a key
    // listener of its own. Yielding (`false`) when the page has no step is what
    // lets a lower layer — a session surface, a draft — answer the same press.
    // The stack lets a code editor's Escape through so a pane around it can close; a page is where the person is
    // writing, so there it never leads away.
    const consumePageEscape = React.useCallback((event: unknown) =>
        !isHappierTextEntryTarget((event as { target?: unknown } | null)?.target) && consumePageBack(), [consumePageBack]);
    useEscapeLayer({
        priority: ESCAPE_LAYER_PRIORITIES.pane,
        enabled: isFocused && pageIsLive,
        onEscape: consumePageEscape,
    });

    const setUnsavedChanges = React.useCallback<PluginSurfaceHostApiMethodHandler>(request => {
        const payload = PluginUiSetUnsavedChangesRequestV1Schema.safeParse(request.payload);
        if (!payload.success) return createPluginSurfaceHostApiError('invalid_payload', ['plugin_page_unsaved_changes_invalid']);
        publishDirty(payload.data.isDirty);
        return {};
    }, [publishDirty]);
    // A `canvas` page draws its whole header row, the host's Machine chip included: the host keeps that chip's
    // presenter in the page body, hands the page its words (`page.machine`) and opens its picker where the page drew it.
    const canvasPage = props.appChrome === true && page?.headerStyle === 'canvas';
    const [canvasChip, setCanvasChip] = React.useState<PluginMachineExecutionCanvasChip | undefined>();
    const canvasChipRef = React.useRef(canvasChip);
    canvasChipRef.current = canvasChip;
    const canvasAnchorRef = React.useRef<React.ElementRef<typeof View> | null>(null);
    const [canvasAnchor, setCanvasAnchor] = React.useState<PluginUiOpenPageMachinePickerRequestV1['anchor'] | null>(null);
    const canvasChipFit = React.useMemo(() => canvasPage
        ? { canvas: true as const, anchor: canvasAnchorRef, publish: setCanvasChip } : undefined, [canvasPage]);
    // The host's own way back for the page, as its header would take it; set below once the header's rule is known.
    const canvasBackRef = React.useRef<(() => void) | null>(null);
    const openPageMachinePicker = React.useCallback<PluginSurfaceHostApiMethodHandler>(request => {
        const payload = PluginUiOpenPageMachinePickerRequestV1Schema.safeParse(request.payload);
        if (!payload.success) return createPluginSurfaceHostApiError('invalid_payload', ['plugin_page_machine_picker_invalid']);
        const chip = canvasChipRef.current;
        if (!chip) return createPluginSurfaceHostApiError('unavailable', ['plugin_page_machine_picker_unavailable']);
        setCanvasAnchor(payload.data.anchor ?? null);
        chip.open();
        return {};
    }, []);
    const returnToOpener = launch?.temporaryPage?.finish;
    const pageBack = React.useCallback<PluginSurfaceHostApiMethodHandler>(async () => {
        if (returnToOpener) return await returnToOpener() ? {}
            : createPluginSurfaceHostApiError('unavailable', ['plugin_page_back_unavailable']);
        const back = canvasBackRef.current;
        if (!back) return createPluginSurfaceHostApiError('unavailable', ['plugin_page_back_unavailable']);
        back();
        return {};
    }, [returnToOpener]);
    // What the page says it shows (a design, a post) names its tab; the page's own name stands in until it says so.
    const [entityLabel, setEntityLabel] = React.useState<string | null>(null);
    const binding = React.useMemo<BoundPluginSurfaceBinding>(() => ({
        ...(openSurface ? { openSurface } : {}),
        scopeActionOwner,
        isCurrentUiContextLocationOwned: locationOwner.ownsCurrentLocation,
        onCurrentEntityLabel: setEntityLabel,
        // Only a live page has a location to replace. Elsewhere the method is
        // not installed, so the mount truthfully does not advertise it.
        ...(pageIsLive
            ? {
                mountedHostApiHandlers: {
                    replacePageLocation: locationOwner.handleReplaceRequest,
                    setUnsavedChanges,
                    setPageNavigation,
                    ...(canvasPage ? { openPageMachinePicker } : {}),
                    ...(canvasPage || returnToOpener ? { pageBack } : {}),
                },
                disposeMountedHostApiHandlers: detailNavigation.owner.clear,
            }
            : {}),
    }), [locationOwner, openSurface, pageIsLive, setUnsavedChanges, setPageNavigation, detailNavigation.owner, scopeActionOwner,
        canvasPage, openPageMachinePicker, pageBack, returnToOpener]);
    const recoveryAction = React.useMemo(() => ({
        label: t('settingsPlugins.managePlugin'),
        onPress: () => { router.push(buildPluginDetailRoute('settings', props.pluginId)); },
    }), [props.pluginId, router]);


    const phoneTitleChrome = useNavigationTitleChromeShowsTitle();
    // A phone main screen hides its bar, so the bar's own "shows the title" fact no longer says it is a phone: the device does.
    const phone = useDeviceType() === 'phone';
    // The page names the declared view on screen: one page may present several of its plugin's views a lens apart.
    const settledView = React.useSyncExternalStore(locationOwner.subscribe, locationOwner.selectedView, locationOwner.selectedView);
    // The route's `?view=` is the view on screen until the page settles another: losing liveness for a moment (its
    // execution origin revalidating) retires the owner's step and view without any location change.
    const selectedView = settledView ?? props.initialView ?? null;
    const home = projection.platform === 'desktop' && accountLifetime
        ? getServerProfileById(accountLifetime.scope.serverId) : null;
    const browserHref = props.subPath !== null && home
        ? buildPluginPageWebRecoveryUrlForHome(props.routePathFor(props.subPath, selectedView), home)
        : null;
    const webRecoveryAction = browserHref && accountLifetime ? {
        label: t('machineProcesses.portMenu.openInBrowser'),
        onPress: () => { void openExternalUrlWithFeedback(browserHref, {
            serverId: accountLifetime.scope.serverId, expectedAccountId: accountLifetime.scope.accountId,
        }); },
    } : undefined;
    const chromeTitle = resolvePluginPageView(page, props.views, props.pluginId, selectedView)?.label ?? null;
    // A hosted page may keep its declaration after the Machine can no longer supply its renderer.
    const hostedRendererUnavailable = page?.placement.renderer.kind === 'hostedWeb'
        && (page.disabledReasonCode ?? page.disabledReason) === 'renderer_unavailable';
    const catalogState = usePluginPageCatalogState(
        props.pluginId, isVisible && (page === null || hostedRendererUnavailable) && props.subPath !== null,
        props.contextualExecutionTarget,
    );
    const declarationPending = props.subPath !== null && page === null
        && (catalogState === 'pending' || (accountLifetime === null && props.accountScopeRestoring === true));
    // Until a declaration names a plugin, its package's display name is its id.
    const packageName = projection.pluginUiProjection?.installedPackagesById[props.pluginId]?.displayName;
    const pluginName = packageName === props.pluginId ? undefined : resolveInstalledPluginText(props.pluginId, 'displayName', packageName);
    const headerTitle = chromeTitle ?? pluginName ?? '';

    const pageHeaderActions = React.useMemo(
        () => resolvePluginPageHeaderActions(page),
        [page],
    );
    const activePageForHeader = pageIsLive ? page : null;
    // The page owns its picker and hands it to the Machine chip the bar mounts, outside the page's providers.
    const pageIdentity = JSON.stringify([accountLifetime?.scope?.serverId, accountLifetime?.scope?.accountId, props.pluginId, props.localId]);
    const pagePicker = usePluginMachineExecutionOriginPagePickerState(props.pluginId, pageIdentity);
    const routeActions = React.useMemo(() => <PluginPageRouteActions
        pluginId={props.pluginId}
        pagePicker={pagePicker}
        page={page}
        projection={projection.pluginUiProjection}
        // A phone keeps the Machine chip compact (its mark), so a name arriving late never widens the head and wraps it
        // (QA-WAVE-1115 H3); the picker it opens names the Machine in full.
        compact={phoneTitleChrome || phone}
        surfaceTarget={props.projectContext?.target}
        contextualExecutionTarget={props.contextualExecutionTarget}
        accountLifetime={accountLifetime}
        headerActions={activePageForHeader && openSurface && pageHeaderActions.length > 0 && page?.headerStyle !== 'canvas' ? {
            actions: pageHeaderActions,
            page: activePageForHeader,
            projection: projection.pluginUiProjection,
            actionAuthority: pageHeaderActionAuthority,
            openSurface,
            signal: pageHeaderActionScope.signal,
            isCurrent: isPageHeaderActionCurrent,
        } : null}
    />, [
        accountLifetime,
        activePageForHeader,
        openSurface,
        pageHeaderActions,
        pageHeaderActionScope.signal,
        projection.pluginUiProjection,
        pageHeaderActionAuthority,
        isPageHeaderActionCurrent,
        page,
        pagePicker,
        props.contextualExecutionTarget,
        props.pluginId,
        props.projectContext?.target,
        phoneTitleChrome,
        phone,
    ]);
    // An addressed entry is already pushed on a phone, even before its renderer reports a Back step.
    const phoneEntry = props.appChrome === true && phone && props.entryDetail === true;
    const rootPath = props.routePathFor('', null);
    const pageBackStep = React.useSyncExternalStore(locationOwner.subscribe, locationOwner.hasBackStep, locationOwner.hasBackStep);
    const mainScreen = useIsAppDestinationRootPath(rootPath) && !pageBackStep && !phoneEntry;
    const hosted = useDestinationInstanceKey() !== null;
    const pageLabel = page?.label;
    const takeEntryBack = React.useCallback(() => {
        if (!consumePageBack()) router.replace(rootPath as Parameters<typeof router.replace>[0]);
    }, [consumePageBack, rootPath, router]);
    const headerFallbackLeft = React.useCallback(() => <DefaultBackButton label={pageLabel} onPress={takeEntryBack} />,
        [pageLabel, takeEntryBack]);
    // A canvas page draws no host header, so it takes the Back that header would draw, from the same owner (the
    // tab's navigation when hosted): an entry pushed on a phone takes its fallback step; otherwise the stack's Back,
    // which a main screen hides because its tab bar is the way around. A phone canvas page claims the bottom and has
    // no tab bar, so over another screen (a Project's Studio) it keeps that Back at its own place too.
    const tabNavigation = useDestinationNavigation();
    const subscribeStack = React.useCallback((onChange: () => void) => tabNavigation?.addListener('state', onChange) ?? (() => {}),
        [tabNavigation]);
    const stackBack = React.useSyncExternalStore(subscribeStack, () => tabNavigation?.canGoBack() ?? false, () => false);
    const canvasBack = !canvasPage ? null : phoneEntry ? takeEntryBack
        : stackBack && (phone || !mainScreen) ? () => tabNavigation?.goBack() : null;
    canvasBackRef.current = canvasBack;
    const hasCanvasBack = canvasBack !== null;
    const launcherReservePx = useSideChatLauncherReservePx();
    const canvasChrome = React.useMemo(() => {
        if (!canvasPage) return null;
        return {
            ...(canvasChip ? { machine: { label: canvasChip.label, ...(canvasChip.note ? { note: canvasChip.note } : {}) } } : {}),
            ...(hasCanvasBack ? { back: true as const } : {}),
            // It draws its own header, so it keeps that header's trailing end clear of the phone Side Chat launcher,
            // as every host header does.
            ...(launcherReservePx > 0 ? { headerEndInsetPx: launcherReservePx } : {}),
        };
    }, [canvasChip, canvasPage, hasCanvasBack, launcherReservePx]);
    // The page's controls (a Machine picker, its actions) carry their own chrome: no iOS shared item glass under them.
    const headerOptions = React.useMemo<DestinationScreenOptions>(() => ({
        // The tab's name until the page states its own (`useHappierPageName`), and again once it withdraws it.
        title: entityLabel?.trim() || (chromeTitle ?? ''),
        headerTitle,
        ...(mainScreen ? { headerBackVisible: false } : {}),
        ...(phoneEntry ? hosted ? { headerFallbackLeft } : ownChromeHeaderLeft(headerFallbackLeft) : {}),
        ...ownChromeHeaderRight(() => routeActions),
    }), [chromeTitle, entityLabel, headerFallbackLeft, headerTitle, hosted, mainScreen, phoneEntry, routeActions]);
    // A phone's top-level collection page (an app page whose header is its Collection toolbar) leads with its name as
    // its large title under the navigation row, as the Inbox tab does (lab `merged-list` 390, `phone-P4`); the bar then
    // carries Back and the page's controls only. Wide layouts keep the name in the toolbar row.
    const toolbarPage = props.appChrome === true && page?.headerStyle === 'toolbar';
    const mainScreenHead = toolbarPage && phone && mainScreen && pageIsLive;
    const largeTitle = toolbarPage && (phoneTitleChrome || mainScreenHead);
    // On a main screen it is that screen's whole head, as every phone main screen's (`MainScreenHeader`): the Home line,
    // then the title with the Machine, the magnifier and + on its line, and no bar above.
    // A live canvas page is its own whole head: no bar above it, and no bar items it would draw a second time.
    const pageHeaderOptions = React.useMemo(() => canvasPage && pageIsLive ? { title: headerOptions.title, headerShown: false }
        : !largeTitle ? headerOptions
        : mainScreenHead ? { ...headerOptions, headerTitle: '', headerShown: false } : { ...headerOptions, headerTitle: '' },
    [canvasPage, headerOptions, largeTitle, mainScreenHead, pageIsLive]);
    // A settled App Shell catalog can still lack the exact declaration for this route.
    const renderPage = (body: React.ReactNode) => <PluginPagePresentation pluginId={props.pluginId} localId={props.localId} picker={pagePicker}
        accountScope={accountLifetime?.scope ?? null} visible={isVisible}
        contextualTarget={props.contextualExecutionTarget ?? undefined}
        demandProjection={props.subPath !== null && (!page || (!page.disabledReason && isPluginSurfaceMachineBound({
            pluginId: props.pluginId, surface: page.placement, projection: projection.pluginUiProjection,
            contextualTarget: props.contextualExecutionTarget,
        })))}
        actions={canvasPage ? null : routeActions}>{body}</PluginPagePresentation>;

    const renderHostedContent = (body: React.ReactElement) => (
        <PluginSurfaceFocusEligibilityProvider
            active={isFocused}
            presentationActive={isVisible}
            currentUiContextActive={isFocused}
        >
            {props.renderContent ? props.renderContent(body) : body}
        </PluginSurfaceFocusEligibilityProvider>
    );

    // A declared page keeps its physical host while execution revalidates.
    // The host owns its notice and retention; only a missing declaration waits here.
    if (declarationPending) {
        const loading = (
            <View testID="plugin-app-page-establishing" style={{ flex: 1 }}>
                {props.appChrome ? <PluginAppPageLoadingFrame testID="plugin-app-page-loading" entryDetail={props.entryDetail === true} /> : (
                    <View style={pluginPageContentFrameStyle}>
                        <PluginSurfaceFallback testID="plugin-app-page-loading" state="loading" />
                    </View>
                )}
            </View>
        );
        return renderPage(
            <>
                {props.appChrome ? <Stack.Screen options={headerOptions} /> : null}
                {props.entryDetail ? renderHostedContent(loading) : loading}
            </>
        );
    }

    if (props.appChrome && !props.reviewContext && props.subPath !== null && !page && catalogState === 'absent') {
        return renderPage(
            <>
                <PluginPageRouteChrome title={t('navigation.pageNotFound')} options={headerOptions} />
                <PageNotFound testID="plugin-app-page-not-found" onHome={() => router.replace('/')} />
            </>
        );
    }

    if (props.subPath === null || !page || page.disabledReason) {
        const unavailableReasonCode = props.subPath === null
            ? 'plugin_surface_open_sub_path_invalid'
            : page?.disabledReasonCode ?? page?.disabledReason ?? projection.unavailableReasonCode ?? 'plugin_app_page_unavailable';

        return renderPage(
            <>
                {props.appChrome ? <PluginPageRouteChrome title={chromeTitle ?? pluginName ?? t('common.unavailable')} options={headerOptions} /> : null}
                <PluginSurfaceFallback
                    testID="plugin-app-page-unavailable"
                    subjectName={pluginName ?? props.pluginId}
                    reasonCode={unavailableReasonCode}
                    reason={catalogState === 'offline' ? t('pluginSurfaces.state.offline.titleNothingLoaded')
                        : page?.disabledReasonCode ? page.disabledReason ?? undefined : undefined}
                    action={recoveryAction}
                />
            </>
        );
    }

    // Hidden live pages keep their physical host and pending command subscriber connected.
    // The retained surface withdraws presentation so Resources and motion stop while hidden.
    const pageContent = (
        // The page body clears the shell's floating bottom chrome (a phone's tab bar, a docked New Session over
        // it): the plugin owns its scrolling, so its host keeps what that chrome covers within reach.
        // A pinned footer inside it (a pushed detail's actions) then clears that chrome once, not again (D17).
        <RetainedPanelSurface isActive={isVisible}>
                {/* The Home line stands on the screen's own edge, as on every main screen, not on the page's inset. */}
                {mainScreenHead ? (
                    <React.Suspense fallback={null}>
                        <LazyPhoneMainTabLine />
                    </React.Suspense>
                ) : null}
                <FloatingChromeClearedFrame testID="plugin-app-page-host" style={canvasPage ? pluginCanvasPageFrameStyle : pluginPageContentFrameStyle}>
                    <PluginPageColumnEdges canvas={canvasPage}>
                    <PluginPageBackStepProvider owner={locationOwner} readBackLocation={props.readBackLocation}>
                    <NavigationLargeTitleProvider largeTitle={largeTitle}>
                    <PluginPageIdentityHeaderProvider pluginId={props.pluginId} title={headerTitle} icon={page.icon} description={page.description} headerStyle={page.headerStyle === 'toolbar' ? 'toolbar' : undefined}
                        largeTitle={largeTitle} entryDetail={props.entryDetail === true}
                        // A Machine or Project page is a tab under that host's own header (plan 30 §3.7): that header is its
                        // identity, so a page still loading draws no second title that leaves when it arrives.
                        identityOwner={page.target.kind === 'app' ? 'page' : 'host'}>
                    {canvasPage ? <PluginCanvasPageChrome chipFit={canvasChipFit} routeActions={routeActions}
                        anchorRef={canvasAnchorRef} anchor={canvasAnchor} /> : null}
                    <PluginPageNavigationContext.Provider value={detailNavigation.projection}>
                    <PluginPageCanvasChromeContext.Provider value={canvasChrome}>
                    <PluginSurfacePlacementHost
                        // Keeps the page's name and loading frame up while the host's code arrives, as the host itself does next.
                        codeFallback={<PluginSurfaceFallback testID="plugin-app-page-loading" state="loading" />}
                        placement={page.placement}
                        contextualExecutionTarget={props.contextualExecutionTarget}
                        projectContext={props.projectContext}
                        deploymentEnvironment={props.deploymentEnvironment}
                        isHostCurrent={props.isHostCurrent}
                        reviewContext={props.reviewContext}
                        projectId={props.projectContext?.target?.checkout?.id}
                        policyContext={props.policyContext}
                        pluginUiProjection={projection.pluginUiProjection}
                        machineId={page.target.kind === 'machine' ? page.target.machineId : page.target.kind === 'deploymentEnvironment' ? null : projection.machineId}
                        serverId={page.target.kind === 'machine' || page.target.kind === 'deploymentEnvironment'
                            ? page.target.serverId : projection.serverId}
                        platform={projection.platform}
                        binding={binding}
                        subPath={props.subPath}
                        launchInput={pageLaunchInput}
                        joinedArtifact={props.joinedArtifact}
                        launch={launch ?? undefined}
                        mountInstanceKey={launch?.instanceKey}
                        unavailableAction={recoveryAction}
                        webRecoveryAction={webRecoveryAction}
                        projectionInteractionEnabled={projection.phase === 'current'
                            && projection.interactionEnabled}
                    />
                    </PluginPageCanvasChromeContext.Provider>
                    </PluginPageNavigationContext.Provider>
                    </PluginPageIdentityHeaderProvider>
                    </NavigationLargeTitleProvider>
                    </PluginPageBackStepProvider>
                    </PluginPageColumnEdges>
                </FloatingChromeClearedFrame>
        </RetainedPanelSurface>
    );

    return renderPage(
        <>
            {props.appChrome ? <Stack.Screen options={pageHeaderOptions} /> : null}
            {renderHostedContent(pageContent)}
        </>
    );
}

/** Names the tab of a page that mounts no surface; a mounted page's tab takes its label from the screen options. */
function PluginPageRouteChrome(props: Readonly<{
    title: string;
    options: React.ComponentProps<typeof Stack.Screen>['options'];
}>): React.ReactElement {
    useDestinationPageTitle(props.title);
    return <Stack.Screen options={props.options} />;
}

/**
 * A canvas page's host chrome: it takes the phone's bottom while the page is the one on screen (its own toolbar stands
 * there), and keeps the Machine chip's presenter, whose picker opens at the rectangle the page reports.
 */
function PluginCanvasPageChrome(props: Readonly<{
    chipFit: React.ContextType<typeof PluginMachineExecutionChipFitContext>;
    routeActions: React.ReactNode;
    anchorRef: React.RefObject<React.ElementRef<typeof View> | null>;
    anchor: PluginUiOpenPageMachinePickerRequestV1['anchor'] | null;
}>): React.ReactElement | null {
    useClaimPhoneBottomForPageBar();
    if (!props.chipFit) return null;
    const anchor = props.anchor;
    return <>
        <View ref={props.anchorRef} pointerEvents="none" style={anchor
            ? { position: 'absolute', left: anchor.x, top: anchor.y, width: anchor.width, height: anchor.height }
            : { position: 'absolute', right: 0, top: 0, width: 0, height: 0 }} />
        <PluginMachineExecutionChipFitContext.Provider value={props.chipFit}>{props.routeActions}</PluginMachineExecutionChipFitContext.Provider>
    </>;
}
