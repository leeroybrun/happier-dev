import * as React from 'react';
import { useDetailsTabPresentationField } from '../workspace/detailsTabLifetime';
import { DETAILS_TAB_FILE_VIEWER_LAUNCH_FIELD } from '../workspace/detailsWorkspaceTypes';
import { I18nManager, Platform, ScrollView, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { HappierPressable, useHappierMaterialColorResolver, type HappierFocusable } from '@happier-dev/plugin-ui/presentation';
import { resolveHappierFocusRingVisible, resolveHappierTabKeySelection } from '@happier-dev/plugin-ui/presentation';
import {
    isPluginUiDestinationBindingAdmittedAtRuntimeV1,
    PluginUiEphemeralInputSettlementV1Schema,
    PluginUiLaunchInputV1Schema,
    type PluginUiDestinationReferenceV1,
    type PluginUiInstanceKeyV1,
    type PluginUiLaunchInputV1,
    type PluginUiTargetKindV1,
} from '@happier-dev/protocol/plugins/ui';
import {
    createPluginSurfaceHostApiError,
    type PluginSurfaceHostApiMethodHandler,
} from '@/components/plugins/surfaces/createPluginSurfaceHostApi';
import { composeMountedHostApiHandlerFactories } from '@/components/plugins/surfaces/composeMountedHostApiHandlers';
import type { BoundPluginSurfaceMountedHostApiHandlersFactory } from '@/components/plugins/surfaces/boundPluginSurfaceController';

import { focusRingStyle } from '@/components/ui/interactions/interactionFeedback';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { PluginSurfacePlacementHost } from '@/components/plugins/surfaces';
import { PluginPageColumnEdges, pluginPageContentFrameStyle } from '@/components/plugins/shared/PluginPageIdentityHeader';
import { FloatingChromeClearedFrame } from '@/components/ui/layout/FloatingChromeClearedFrame';
import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import type { BoundPluginSurfaceBinding } from '@/components/plugins/surfaces/boundPluginSurfaceController';
import { readPluginSurfaceFileViewerHostPurpose } from '@/components/plugins/surfaces/pluginSurfaceOpenableContent';
import {
    isSamePluginSurfaceLaunchAuthority,
    resolvePluginSurfaceLaunchAuthority,
    type PluginSurfaceLaunchAuthority,
    type PluginSurfaceScopedLaunchFacts,
} from '@/components/plugins/surfaces/pluginSurfaceLaunchAuthority';
import {
    createPluginSurfaceLaunchInputStore,
    type PluginSurfaceLaunchInputStore,
} from '@/components/plugins/surfaces/pluginSurfaceLaunchInputStore';
import type {
    PluginSurfaceOpenHandler,
    PluginSurfaceOpenOutcome,
} from '@/components/plugins/surfaces/openPluginSurface';
import { resolvePluginSurfaceDestinationLabel } from '@/components/plugins/surfaces/pluginSurfaceDestinations';
import {
    createPluginSurfaceDestinationOpenSurfaceHandler,
    usePluginSurfaceDestinationNavigationBinding,
    type PluginSurfaceDestinationContainerHandler,
    type PluginSurfaceDestinationOpenResolution,
    type PluginSurfaceDestinationRuntimeAdmission,
} from '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation';
import {
    canRenderPluginUiProjectionEntry,
    type PluginUiPolicyEvaluationContext,
} from '@/sync/domains/plugins/ui/policy';
import type {
    PluginUiProjectionModel,
    PluginUiSurfacePlacementProjection,
} from '@/sync/domains/plugins/ui/projection';
import type { PluginUiProjectionPhase } from '@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness';
import { readPluginUiContributionOrigin } from '@/sync/domains/plugins/ui/projectionOrigins';
import {
    selectPluginDestinationSurfacePlacements,
    selectPluginSurfacePlacementsByDestination,
} from '@/sync/domains/plugins/ui/surfacePlacementSelectors';
import { createPluginLocalizedTextResolver, usePluginLocalizedText, type PluginLocalizedTextResolver } from '@/sync/domains/plugins/ui/i18n';
import {
    captureActiveServerAccountScopeLifetime,
    type ActiveServerAccountScopeLifetime,
} from '@/sync/domains/scope/activeServerAccountScope';
import { t } from '@/text';
import { useDeviceType } from '@/utils/platform/responsive';
import { resolvePluginUiRuntimeFormFactor } from '@/components/appShell/panes/layout/resolveMultiPaneDeviceType';

import { DetailsSurfaceFallback } from './DetailsSurfaceFallback';
import type {
    DetailsSurfaceHostCallbacksV1,
    DetailsSurfaceRenderInputV1,
    DetailsSurfaceRendererV1,
} from './types';
import { motionTokens } from '@/components/ui/motion/motionTokens';

import {
    normalizePluginDetailsDestinationResource,
    createPluginDetailsDestinationResource,
    buildPluginDetailsDestinationTabKey,
    createPluginDetailsDestinationTab,
    type PluginDetailsDestinationResourceV1,
} from '../workspace/pluginDetailsDestinationResource';
export {
    PLUGIN_DETAILS_DESTINATION_RESOURCE_KIND,
    PluginDetailsDestinationResourceV1Schema,
    isPluginDetailsDestinationResourceCandidate,
    normalizePluginDetailsDestinationResource,
    createPluginDetailsDestinationResource,
    buildPluginDetailsDestinationTabKey,
    createPluginDetailsDestinationTab,
    type PluginDetailsDestinationResourceV1,
} from '../workspace/pluginDetailsDestinationResource';

export type PluginDetailsDestinationTargetKind = Extract<PluginUiTargetKindV1, 'session' | 'project'>;

/**
 * The mount facts supplied by the current details scope adapter. The renderer
 * itself supplies the placement, selected projection, ephemeral launch input,
 * instance identity, and deliberately no page subpath.
 */
export type PluginDetailsDestinationMountProps = Omit<
    React.ComponentProps<typeof PluginSurfacePlacementHost>,
    'placement' | 'binding' | 'launchInput' | 'mountInstanceKey' | 'pluginUiProjection' | 'subPath'
> & Readonly<{
    /** Scope currentness is an owner fact, not a property inferred from the model. */
    projectionPhase: PluginUiProjectionPhase;
}>;

/**
 * The direct scope adapter's current launch facts. This helper deliberately
 * consumes the renderer's actual mount/projection facts, so callers cannot
 * derive a target from `scopeId`, a raw target selector, or a current machine.
 */
export function createPluginDetailsDestinationLaunchScopeFacts(input: Readonly<{
    projection: PluginUiProjectionModel | null | undefined;
    mount: PluginDetailsDestinationMountProps;
}>): PluginSurfaceScopedLaunchFacts {
    return Object.freeze({
        serverId: input.mount.serverId ?? null,
        machineId: input.mount.machineId ?? null,
        interactionEnabled: input.mount.projectionPhase === 'current'
            && input.mount.projectionInteractionEnabled === true,
    });
}

export type PluginDetailsDestinationRenderContext = Readonly<{
    resource: PluginDetailsDestinationResourceV1;
    tabKey: string;
    placement: PluginUiSurfacePlacementProjection;
    details: DetailsSurfaceRenderInputV1;
}>;

/**
 * A staged input is usable only when this renderer observes the exact same
 * current authority, destination, target, tab, and instance. The record is
 * private to the host Details lifecycle: it never crosses the tab resource,
 * Protocol payload, route, or plugin-facing resource identity.
 */
export type PluginDetailsDestinationLaunch = Readonly<{
    /** Private store discriminator; never a Details resource or persisted field. */
    handoffKind: 'detailsTab';
    authority: PluginSurfaceLaunchAuthority;
    targetKind: PluginDetailsDestinationTargetKind;
    tabKey: string;
    destination: PluginUiDestinationReferenceV1;
    instanceKey?: PluginUiInstanceKeyV1;
    /** Explicit `undefined` replaces an earlier input instead of retaining it. */
    input: PluginUiLaunchInputV1 | undefined;
    /** Private per-mount host handlers, such as an opaque openable-content ref. */
    binding?: BoundPluginSurfaceBinding;
    /** Host-owned chooser model/factory; never a plugin-rendered chrome node. */
    viewerChoice?: (context: PluginDetailsDestinationRenderContext) => PluginDetailsViewerChoiceModel | null;
    /**
     * Host-owned page header for the content the viewer shows (the File page's mode-less header: name,
     * breadcrumb, facts, Edit, `⋯`); drawn above the chooser. Never a plugin-rendered node.
     */
    header?: (context: PluginDetailsDestinationRenderContext) => React.ReactNode;
    /**
     * Host-private recovery for a previously delivered opaque launch. It may
     * replace this tab with an incumbent built-in tab, but never receives a
     * plugin-facing path/ref through persistence or Protocol.
     */
    unavailableFallback?: (fallback: PluginDetailsDestinationFallback) => void;
}>;

/**
 * The `detailsPane` counterpart to a Details tab handoff. Its key is private
 * AppPane-scope state; the durable overlay arm independently retains only the
 * qualified destination/instance selection.
 */
export type PluginDetailsPaneLaunch = Readonly<{
    handoffKind: 'detailsPane';
    authority: PluginSurfaceLaunchAuthority;
    targetKind: PluginDetailsDestinationTargetKind;
    overlayKey: string;
    destination: PluginUiDestinationReferenceV1;
    instanceKey?: PluginUiInstanceKeyV1;
    input: PluginUiLaunchInputV1 | undefined;
    binding?: BoundPluginSurfaceBinding;
}>;

type PluginDetailsLaunchHandoff = PluginDetailsDestinationLaunch | PluginDetailsPaneLaunch;

export type PluginDetailsViewerChoice = Readonly<{
    /** `builtin` or the canonical `openableContentViewer:*` projection id. */
    id: string;
    label: string;
    /** Bounded plugin attribution or availability state shown below the label. */
    detail?: string;
    selected: boolean;
    /** Retained unavailable preferences stay visible but cannot be selected. */
    disabled?: boolean;
}>;

/**
 * A candidate model owned by the file-opening owner. This Details
 * module owns only the fixed chrome and pending interaction state; it neither
 * ranks viewers nor persists a preference or a file identity.
 */
export type PluginDetailsViewerChoiceModel = Readonly<{
    candidates: readonly PluginDetailsViewerChoice[];
    selectCandidate: (candidateId: string) => Promise<void>;
}>;

export type PluginDetailsDestinationFallback = Readonly<{
    kind: 'unresolved' | 'unavailable';
    resource: PluginDetailsDestinationResourceV1;
    reason?: string;
    details: DetailsSurfaceRenderInputV1;
}>;

export type PluginDetailsDestinationPlacementResolution =
    | Readonly<{
        kind: 'available';
        resource: PluginDetailsDestinationResourceV1;
        placement: PluginUiSurfacePlacementProjection;
    }>
    | Readonly<{
        kind: 'unresolved';
        resource: PluginDetailsDestinationResourceV1;
    }>
    | Readonly<{
        kind: 'unavailable';
        resource: PluginDetailsDestinationResourceV1;
        reason: string;
    }>;

/** The durable tab identity returned after a private launch has been staged. */
export type PluginDetailsDestinationLaunchReceipt = Readonly<{
    resource: PluginDetailsDestinationResourceV1;
    tabKey: string;
}>;

/** Private handoff identity for an already-qualified Details workspace overlay. */
export function buildPluginDetailsPaneOverlayKey(input: Readonly<{
    destination: PluginUiDestinationReferenceV1;
    instanceKey?: PluginUiInstanceKeyV1;
}>): string {
    const instance = input.instanceKey === undefined
        ? 'singleton'
        : `instance-${encodeURIComponent(input.instanceKey)}`;
    return [
        'plugin-details-pane',
        encodeURIComponent(input.destination.pluginId),
        encodeURIComponent(input.destination.localId),
        instance,
    ].join(':');
}

export type PluginDetailsPaneLaunchReceipt = Readonly<{
    destination: PluginUiDestinationReferenceV1;
    instanceKey?: PluginUiInstanceKeyV1;
    overlayKey: string;
}>;

/**
 * The caller supplies a current, normalized details placement. The staging
 * owner derives destination, tab identity, and launch authority from that one
 * record instead of accepting caller-assembled copies.
 */
export type PluginDetailsDestinationLaunchStageInput = Readonly<{
    placement: PluginUiSurfacePlacementProjection;
    targetKind: PluginDetailsDestinationTargetKind;
    /** Current direct-scope facts for this Details owner. */
    scopedLaunchFacts?: PluginSurfaceScopedLaunchFacts | null;
    instanceKey?: PluginUiInstanceKeyV1;
    input: PluginUiLaunchInputV1 | undefined;
    binding?: BoundPluginSurfaceBinding;
    viewerChoice?: (context: PluginDetailsDestinationRenderContext) => PluginDetailsViewerChoiceModel | null;
    header?: (context: PluginDetailsDestinationRenderContext) => React.ReactNode;
    unavailableFallback?: (fallback: PluginDetailsDestinationFallback) => void;
}>;

export type PluginDetailsPaneLaunchStageInput = Readonly<{
    placement: PluginUiSurfacePlacementProjection;
    targetKind: PluginDetailsDestinationTargetKind;
    /** Current direct-scope facts for this Details owner. */
    scopedLaunchFacts?: PluginSurfaceScopedLaunchFacts | null;
    instanceKey?: PluginUiInstanceKeyV1;
    input: PluginUiLaunchInputV1 | undefined;
    binding?: BoundPluginSurfaceBinding;
}>;

export type PluginDetailsDestinationLaunchStore = PluginSurfaceLaunchInputStore<PluginDetailsLaunchHandoff>;

/**
 * Details has one pending selected launch per AppPane scope. This is the same
 * generic pending-open owner used by app pages; a Details tab key is the
 * canonical handoff location instead of a page route/location.
 */
export function createPluginDetailsDestinationLaunchStore(): PluginDetailsDestinationLaunchStore {
    return createPluginSurfaceLaunchInputStore<PluginDetailsLaunchHandoff>((launch) => (
        launch.handoffKind === 'detailsTab' ? launch.tabKey : launch.overlayKey
    ));
}

function isSameDetailsLaunchDestination(
    left: PluginUiDestinationReferenceV1,
    right: PluginUiDestinationReferenceV1,
): boolean {
    return left.pluginId === right.pluginId && left.localId === right.localId;
}

/**
 * Stage one opaque launch against the exact registry-normalized details
 * binding. Replacement is atomic: a fresh open (including one with undefined
 * input) drops any prior private binding/ref before the destination mounts.
 */
export function stagePluginDetailsDestinationLaunch(input: Readonly<{
    store: PluginDetailsDestinationLaunchStore;
    accountLifetime: ActiveServerAccountScopeLifetime | null;
}> & PluginDetailsDestinationLaunchStageInput): PluginDetailsDestinationLaunchReceipt | null {
    const { placement } = input;
    if (
        placement.binding.container !== 'detailsTab'
        || placement.binding.targetKind !== input.targetKind
        || placement.availability.state !== 'available'
    ) {
        return null;
    }
    if (
        (placement.binding.instancePolicy === 'singleton' && input.instanceKey !== undefined)
        || (placement.binding.instancePolicy === 'multiple' && input.instanceKey === undefined)
    ) {
        return null;
    }
    const parsedInput = input.input === undefined
        ? { success: true as const, data: undefined }
        : PluginUiLaunchInputV1Schema.safeParse(input.input);
    if (!parsedInput.success) return null;

    const authority = resolvePluginSurfaceLaunchAuthority({
        placement,
        accountLifetime: input.accountLifetime,
        scoped: input.scopedLaunchFacts,
    });
    if (!authority) return null;

    const resource = createPluginDetailsDestinationResource({
        destination: placement.binding.destination,
        ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
    });
    const tabKey = buildPluginDetailsDestinationTabKey(resource);
    const staged = input.store.stage(Object.freeze({
        handoffKind: 'detailsTab',
        authority,
        targetKind: input.targetKind,
        tabKey,
        destination: resource.destination,
        ...(resource.instanceKey === undefined ? {} : { instanceKey: resource.instanceKey }),
        input: parsedInput.data,
        ...(input.binding === undefined ? {} : { binding: input.binding }),
        ...(input.viewerChoice === undefined ? {} : { viewerChoice: input.viewerChoice }),
        ...(input.header === undefined ? {} : { header: input.header }),
        ...(input.unavailableFallback === undefined ? {} : { unavailableFallback: input.unavailableFallback }),
    }));
    return staged ? Object.freeze({ resource, tabKey }) : null;
}

/**
 * Read a private handoff only after the destination has independently resolved
 * the same exact target binding/current authority. A matching tab key alone is
 * insufficient because multiple-instance keys and projection generations are
 * real identity facts.
 */
export function resolvePluginDetailsDestinationLaunch(input: Readonly<{
    store: PluginDetailsDestinationLaunchStore;
    authority: PluginSurfaceLaunchAuthority | null;
    targetKind: PluginDetailsDestinationTargetKind;
    resource: PluginDetailsDestinationResourceV1;
    tabKey: string;
}>): PluginDetailsDestinationLaunch | null {
    if (!input.authority) return null;
    const launch = input.store.peek({
        authority: input.authority,
        handoffKey: input.tabKey,
    });
    if (
        !launch
        || launch.handoffKind !== 'detailsTab'
        || launch.targetKind !== input.targetKind
        || launch.tabKey !== input.tabKey
        || !isSameDetailsLaunchDestination(launch.destination, input.resource.destination)
        || !isSameInstanceKey(launch.instanceKey, input.resource.instanceKey)
        || !isSamePluginSurfaceLaunchAuthority(launch.authority, input.authority)
    ) {
        return null;
    }
    return launch;
}

/**
 * Stage one opaque `detailsPane` launch against the same AppPane-scope store
 * as Details tabs. The resulting overlay selection has no input/origin field;
 * it is written by the AppPane owner only after this private handoff succeeds.
 */
export function stagePluginDetailsPaneLaunch(input: Readonly<{
    store: PluginDetailsDestinationLaunchStore;
    accountLifetime: ActiveServerAccountScopeLifetime | null;
}> & PluginDetailsPaneLaunchStageInput): PluginDetailsPaneLaunchReceipt | null {
    const { placement } = input;
    if (
        placement.binding.container !== 'detailsPane'
        || placement.binding.targetKind !== input.targetKind
        || placement.availability.state !== 'available'
    ) {
        return null;
    }
    if (
        (placement.binding.instancePolicy === 'singleton' && input.instanceKey !== undefined)
        || (placement.binding.instancePolicy === 'multiple' && input.instanceKey === undefined)
    ) {
        return null;
    }
    const parsedInput = input.input === undefined
        ? { success: true as const, data: undefined }
        : PluginUiLaunchInputV1Schema.safeParse(input.input);
    if (!parsedInput.success) return null;

    const authority = resolvePluginSurfaceLaunchAuthority({
        placement,
        accountLifetime: input.accountLifetime,
        scoped: input.scopedLaunchFacts,
    });
    if (!authority) return null;

    const destination = Object.freeze({ ...placement.binding.destination });
    const overlayKey = buildPluginDetailsPaneOverlayKey({
        destination,
        ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
    });
    const staged = input.store.stage(Object.freeze({
        handoffKind: 'detailsPane',
        authority,
        targetKind: input.targetKind,
        overlayKey,
        destination,
        ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
        input: parsedInput.data,
        ...(input.binding === undefined ? {} : { binding: input.binding }),
    }));
    return staged
        ? Object.freeze({
            destination,
            ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
            overlayKey,
        })
        : null;
}

/** Read a private overlay handoff only for its exact restored selection/current authority. */
export function resolvePluginDetailsPaneLaunch(input: Readonly<{
    store: PluginDetailsDestinationLaunchStore;
    authority: PluginSurfaceLaunchAuthority | null;
    targetKind: PluginDetailsDestinationTargetKind;
    destination: PluginUiDestinationReferenceV1;
    instanceKey?: PluginUiInstanceKeyV1;
}>): PluginDetailsPaneLaunch | null {
    if (!input.authority) return null;
    const overlayKey = buildPluginDetailsPaneOverlayKey({
        destination: input.destination,
        ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
    });
    const launch = input.store.peek({ authority: input.authority, handoffKey: overlayKey });
    if (
        !launch
        || launch.handoffKind !== 'detailsPane'
        || launch.targetKind !== input.targetKind
        || launch.overlayKey !== overlayKey
        || !isSameDetailsLaunchDestination(launch.destination, input.destination)
        || !isSameInstanceKey(launch.instanceKey, input.instanceKey)
        || !isSamePluginSurfaceLaunchAuthority(launch.authority, input.authority)
    ) {
        return null;
    }
    return launch;
}

type PluginDetailsDestinationLaunchScopeValue = Readonly<{
    accountLifetime: ActiveServerAccountScopeLifetime | null;
    store: PluginDetailsDestinationLaunchStore;
}>;

const PluginDetailsDestinationLaunchScopeContext = React.createContext<PluginDetailsDestinationLaunchScopeValue | null>(null);

/**
 * The AppPane-scope lifecycle owner for private details handoffs. Its cleanup
 * releases opaque bindings on scope disposal; Account retirement clears them
 * synchronously before a successor projection can mount.
 */
export function PluginDetailsDestinationLaunchScope(props: Readonly<{
    children: React.ReactNode;
    accountLifetime?: ActiveServerAccountScopeLifetime | null;
}>): React.ReactElement {
    const [store] = React.useState(createPluginDetailsDestinationLaunchStore);
    const accountLifetime = props.accountLifetime === undefined
        ? captureActiveServerAccountScopeLifetime()
        : props.accountLifetime;
    const [, refreshAfterAccountRetirement] = React.useReducer((revision: number) => revision + 1, 0);

    React.useEffect(() => {
        const retirement = accountLifetime?.onRetire(() => {
            store.retire();
            refreshAfterAccountRetirement();
        });
        return () => retirement?.dispose();
    }, [accountLifetime, store]);
    React.useEffect(() => () => { store.retire(); }, [store]);

    const value = React.useMemo(() => Object.freeze({ accountLifetime, store }), [accountLifetime, store]);
    return (
        <PluginDetailsDestinationLaunchScopeContext.Provider value={value}>
            {props.children}
        </PluginDetailsDestinationLaunchScopeContext.Provider>
    );
}

/**
 * Host launchers use this writer immediately before `openDetailsTab`. It is
 * intentionally unavailable outside an AppPane scope rather than falling back
 * to a module-global private-ref map.
 */
export function usePluginDetailsDestinationLaunchStaging(): (
    input: PluginDetailsDestinationLaunchStageInput,
) => PluginDetailsDestinationLaunchReceipt | null {
    const scope = React.useContext(PluginDetailsDestinationLaunchScopeContext);
    return React.useCallback((input) => {
        if (!scope) return null;
        return stagePluginDetailsDestinationLaunch({
            ...input,
            store: scope.store,
            accountLifetime: scope.accountLifetime,
        });
    }, [scope]);
}

/**
 * The matching scoped writer for a full-bleed `detailsPane` overlay. Keeping
 * staging and retirement together lets an outer AppPane host hand off opaque
 * input before it updates the durable overlay selection, without introducing
 * another pane-local store or lifecycle owner.
 */
export function usePluginDetailsPaneLaunchStaging(): Readonly<{
    stage: (input: PluginDetailsPaneLaunchStageInput) => PluginDetailsPaneLaunchReceipt | null;
    retire: () => void;
}> | null {
    const scope = React.useContext(PluginDetailsDestinationLaunchScopeContext);
    return React.useMemo(() => {
        if (!scope) return null;
        return Object.freeze({
            stage: (input: PluginDetailsPaneLaunchStageInput) => stagePluginDetailsPaneLaunch({
                ...input,
                store: scope.store,
                accountLifetime: scope.accountLifetime,
            }),
            retire: () => scope.store.retire(),
        });
    }, [scope]);
}

export type PluginDetailsDestinationOpenSurfaceCallbacks = Readonly<{
    /** The existing Details workspace tab owner; no plugin tab reducer exists. */
    openTab?: (...args: Parameters<NonNullable<DetailsSurfaceHostCallbacksV1['openTab']>>) => void | Promise<PluginSurfaceOpenOutcome>;
    /** The existing Details workspace overlay owner; no plugin overlay store exists. */
    openOverlay?: (...args: Parameters<NonNullable<DetailsSurfaceHostCallbacksV1['openOverlay']>>) => boolean | Promise<boolean | PluginSurfaceOpenOutcome>;
    openTabWindow?: (tab: Parameters<NonNullable<DetailsSurfaceHostCallbacksV1['openTab']>>[0]) => Promise<PluginSurfaceOpenOutcome>;
    openOverlayWindow?: (overlay: Parameters<NonNullable<DetailsSurfaceHostCallbacksV1['openOverlay']>>[0]) => Promise<PluginSurfaceOpenOutcome>;
}>;

export type PluginDetailsDestinationOpenSurfaceAdapterInput = Readonly<{
    targetKind: PluginDetailsDestinationTargetKind;
    projection: PluginUiProjectionModel | null | undefined;
    mount: PluginDetailsDestinationMountProps;
    localize?: PluginLocalizedTextResolver;
    demandTranslations?: (pluginIds: readonly string[]) => Promise<void>;
}> & PluginDetailsDestinationOpenSurfaceCallbacks;

function unavailableDetailsDestination(reason: string): PluginSurfaceOpenOutcome {
    return { ok: false, code: 'unavailable', reason };
}

/**
 * The canonical Details-local `openSurface` adapter. It deliberately resolves
 * only destinations this Details scope can host: app pages and other pane
 * families remain owned by their own navigation adapters instead of becoming
 * a details-specific router/fallback chain.
 */
export type PluginDetailsDestinationNavigationOwners = Readonly<{
    detailsTab: PluginSurfaceDestinationContainerHandler;
    detailsPane: PluginSurfaceDestinationContainerHandler;
    detailsTabWindow?: PluginSurfaceDestinationContainerHandler;
    detailsPaneWindow?: PluginSurfaceDestinationContainerHandler;
}>;

/**
 * Build only the existing Details container delegates. The target binding
 * resolves admission once and invokes one of these exact owner callbacks; the
 * Details owner never re-resolves a request it did not own.
 */
export function createPluginDetailsDestinationNavigationOwners(input: Readonly<{
    store: PluginDetailsDestinationLaunchStore;
    accountLifetime: ActiveServerAccountScopeLifetime | null;
}> & PluginDetailsDestinationOpenSurfaceAdapterInput): PluginDetailsDestinationNavigationOwners {
    const localizePluginText = input.localize ?? createPluginLocalizedTextResolver({ projection: input.projection });
    const scopedLaunchFacts = createPluginDetailsDestinationLaunchScopeFacts({
        projection: input.projection,
        mount: input.mount,
    });
    const openDetailsTab = (resolution: PluginSurfaceDestinationOpenResolution, window = false): PluginSurfaceOpenOutcome | Promise<PluginSurfaceOpenOutcome> => {
        if (window ? !input.openTabWindow : !input.openTab) {
            return unavailableDetailsDestination('details_destination_tab_owner_unavailable');
        }
        const receipt = stagePluginDetailsDestinationLaunch({
            store: input.store,
            accountLifetime: input.accountLifetime,
            placement: resolution.placement,
            targetKind: input.targetKind,
            scopedLaunchFacts,
            ...(resolution.request.instanceKey === undefined ? {} : { instanceKey: resolution.request.instanceKey }),
            input: resolution.request.input,
        });
        if (!receipt) return unavailableDetailsDestination('details_destination_not_current');
        try {
            const tab = createPluginDetailsDestinationTab({
                destination: receipt.resource.destination,
                ...(receipt.resource.instanceKey === undefined ? {} : { instanceKey: receipt.resource.instanceKey }),
                title: resolvePluginSurfaceDestinationLabel(resolution.placement, localizePluginText),
            });
            if (window && input.openTabWindow) return input.openTabWindow(tab).catch(() => {
                input.store.retire();
                return { ok: false, code: 'internal_error', reason: 'details_destination_open_failed' };
            });
            const origin = resolution.openerRegion;
            const opened = input.openTab?.(tab, origin === 'main' || origin === 'side' ? { origin } : undefined);
            if (opened) return opened.catch(() => {
                input.store.retire();
                return { ok: false, code: 'internal_error', reason: 'details_destination_open_failed' };
            });
        } catch {
            // The stage/open pair is atomic from the caller's point of view:
            // a failed incumbent owner cannot leave a private input eligible for
            // a later unrelated Details mount.
            input.store.retire();
            return { ok: false, code: 'internal_error', reason: 'details_destination_open_failed' };
        }
        return { ok: true };
    };
    const openDetailsPane = (resolution: PluginSurfaceDestinationOpenResolution, window = false): PluginSurfaceOpenOutcome | Promise<PluginSurfaceOpenOutcome> => {
        if (window ? !input.openOverlayWindow : !input.openOverlay) {
            return unavailableDetailsDestination('details_destination_overlay_owner_unavailable');
        }
        const receipt = stagePluginDetailsPaneLaunch({
            store: input.store,
            accountLifetime: input.accountLifetime,
            placement: resolution.placement,
            targetKind: input.targetKind,
            scopedLaunchFacts,
            ...(resolution.request.instanceKey === undefined ? {} : { instanceKey: resolution.request.instanceKey }),
            input: resolution.request.input,
        });
        if (!receipt) return unavailableDetailsDestination('details_destination_not_current');
        try {
            const overlay = {
                destination: receipt.destination,
                ...(receipt.instanceKey === undefined ? {} : { instanceKey: receipt.instanceKey }),
            };
            if (window && input.openOverlayWindow) return input.openOverlayWindow(overlay).catch(() => {
                input.store.retire();
                return { ok: false, code: 'internal_error', reason: 'details_destination_open_failed' };
            });
            const opened = input.openOverlay?.(overlay);
            if (opened instanceof Promise) return opened.then(result => {
                if (typeof result !== 'boolean') return result;
                if (result) return { ok: true as const };
                input.store.retire();
                return unavailableDetailsDestination('details_destination_overlay_owner_unavailable');
            }).catch(() => {
                input.store.retire();
                return { ok: false, code: 'internal_error', reason: 'details_destination_open_failed' };
            });
            if (opened !== true) {
                input.store.retire();
                return unavailableDetailsDestination('details_destination_overlay_owner_unavailable');
            }
        } catch {
            input.store.retire();
            return { ok: false, code: 'internal_error', reason: 'details_destination_open_failed' };
        }
        return { ok: true };
    };
    return Object.freeze({
        detailsTab: input.demandTranslations ? async (resolution: PluginSurfaceDestinationOpenResolution) => {
            await input.demandTranslations?.([resolution.placement.pluginId]);
            return openDetailsTab(resolution);
        } : openDetailsTab,
        detailsPane: openDetailsPane,
        ...(input.openTabWindow ? { detailsTabWindow: async (resolution: PluginSurfaceDestinationOpenResolution) => {
            await input.demandTranslations?.([resolution.placement.pluginId]);
            return openDetailsTab(resolution, true);
        } } : {}),
        ...(input.openOverlayWindow ? { detailsPaneWindow: (resolution: PluginSurfaceDestinationOpenResolution) => openDetailsPane(resolution, true) } : {}),
    });
}

/**
 * Compatibility adapter for Details-only embeds that do not yet consume a
 * target-scope binding. Mounted target hosts register the owners above instead.
 */
export function createPluginDetailsDestinationOpenSurfaceHandler(input: Readonly<{
    store: PluginDetailsDestinationLaunchStore;
    accountLifetime: ActiveServerAccountScopeLifetime | null;
}> & PluginDetailsDestinationOpenSurfaceAdapterInput): PluginSurfaceOpenHandler {
    const scopedLaunchFacts = createPluginDetailsDestinationLaunchScopeFacts({
        projection: input.projection,
        mount: input.mount,
    });
    const owners = createPluginDetailsDestinationNavigationOwners(input);
    return createPluginSurfaceDestinationOpenSurfaceHandler({
        placements: input.projection ? selectPluginDestinationSurfacePlacements(input.projection) : [],
        targetKind: input.targetKind,
        accountLifetime: input.accountLifetime,
        scopedLaunchFacts,
        policyContext: input.mount.policyContext,
        ...(
            input.mount.platform === undefined || input.mount.formFactor === undefined
                ? {}
                : {
                    runtimeAdmission: {
                        platform: input.mount.platform,
                        formFactor: input.mount.formFactor,
                    },
                }
        ),
        handlers: owners,
        windowHandlers: { detailsTab: owners.detailsTabWindow, detailsPane: owners.detailsPaneWindow },
    });
}

/**
 * Install navigation only inside the AppPane Details scope that owns the
 * private handoff lifecycle. Outside it, the controller exposes no local
 * fallback method rather than accepting an unbound launch.
 */
export function usePluginDetailsDestinationOpenSurfaceHandler(
    input: PluginDetailsDestinationOpenSurfaceAdapterInput,
): PluginSurfaceOpenHandler | undefined {
    const scope = React.useContext(PluginDetailsDestinationLaunchScopeContext);
    const { localize, demandTranslations } = usePluginLocalizedText({ projection: input.projection });
    return React.useMemo(() => {
        if (!scope) return undefined;
        return createPluginDetailsDestinationOpenSurfaceHandler({
            ...input,
            localize,
            demandTranslations,
            store: scope.store,
            accountLifetime: scope.accountLifetime,
        });
    }, [
        input.mount.formFactor,
        input.mount.machineId,
        input.mount.policyContext,
        input.mount.platform,
        input.mount.projectionInteractionEnabled,
        input.mount.projectionPhase,
        input.mount.serverId,
        input.openOverlay,
        input.openTab,
        input.openOverlayWindow,
        input.openTabWindow,
        input.projection,
        input.targetKind,
        localize,
        demandTranslations,
        scope,
    ]);
}

/**
 * Details registers these exact incumbent container delegates with the parent
 * target binding. The hook deliberately exposes no route/pane selection API.
 */
export function usePluginDetailsDestinationNavigationOwners(
    input: PluginDetailsDestinationOpenSurfaceAdapterInput,
): PluginDetailsDestinationNavigationOwners | undefined {
    const scope = React.useContext(PluginDetailsDestinationLaunchScopeContext);
    const { localize, demandTranslations } = usePluginLocalizedText({ projection: input.projection });
    return React.useMemo(() => {
        if (!scope) return undefined;
        return createPluginDetailsDestinationNavigationOwners({
            ...input,
            localize,
            demandTranslations,
            store: scope.store,
            accountLifetime: scope.accountLifetime,
        });
    }, [
        input.mount.machineId,
        input.mount.policyContext,
        input.mount.projectionInteractionEnabled,
        input.mount.projectionPhase,
        input.mount.serverId,
        input.openOverlay,
        input.openTab,
        input.openOverlayWindow,
        input.openTabWindow,
        input.projection,
        input.targetKind,
        localize,
        demandTranslations,
        scope,
    ]);
}

/**
 * A private staged binding may carry an incumbent file/content capability, but
 * navigation itself remains this scope's canonical handler. Replacing an
 * accidental supplied `openSurface` prevents two Details navigation owners.
 */
export function bindPluginDetailsDestinationOpenSurface(input: Readonly<{
    binding?: BoundPluginSurfaceBinding;
    openSurface?: PluginSurfaceOpenHandler;
    /**
     * A tab opened with a one-shot launch is that launch's mount: settling it hands the tab back to this Details
     * owner, which closes it exactly as its own close control does (the pane returns to what it showed before).
     */
    closeOwnTab?: () => void;
}>): BoundPluginSurfaceBinding | undefined {
    if (!input.binding && !input.openSurface && !input.closeOwnTab) return undefined;
    const closeOwnTab = input.closeOwnTab;
    // Settling hands the tab back once per physical mount; any staged handlers stay installed beside it.
    const settleOwnTab: BoundPluginSurfaceMountedHostApiHandlersFactory | undefined = closeOwnTab ? (mount) => {
        let settled = false;
        return Object.freeze({ handlers: Object.freeze({
            settleEphemeralInput: (request: Parameters<PluginSurfaceHostApiMethodHandler>[0]) => {
                if (!mount.isCurrent() || settled) {
                    return createPluginSurfaceHostApiError('stale_surface', ['ephemeral_input_mount_retired']);
                }
                if (!PluginUiEphemeralInputSettlementV1Schema.safeParse(request.payload).success) {
                    return createPluginSurfaceHostApiError('invalid_payload', ['ephemeral_input_settlement_invalid']);
                }
                settled = true;
                closeOwnTab();
                return null;
            },
        }) });
    } : undefined;
    const createMountedHostApiHandlers = composeMountedHostApiHandlerFactories(
        input.binding?.createMountedHostApiHandlers, settleOwnTab);
    return Object.freeze({
        ...(input.binding ?? {}),
        ...(input.openSurface ? { openSurface: input.openSurface } : {}),
        ...(createMountedHostApiHandlers ? { createMountedHostApiHandlers } : {}),
    });
}

function isCurrentDetailsPaneLaunch(input: Readonly<{
    launch: PluginDetailsPaneLaunch | null;
    authority: PluginSurfaceLaunchAuthority | null;
    targetKind: PluginDetailsDestinationTargetKind;
    destination: PluginUiDestinationReferenceV1;
    instanceKey?: PluginUiInstanceKeyV1;
}>): input is typeof input & Readonly<{
    launch: PluginDetailsPaneLaunch;
    authority: PluginSurfaceLaunchAuthority;
}> {
    const { authority, launch } = input;
    return Boolean(
        launch
        && authority
        && launch.targetKind === input.targetKind
        && isSameDetailsLaunchDestination(launch.destination, input.destination)
        && isSameInstanceKey(launch.instanceKey, input.instanceKey)
        && isSamePluginSurfaceLaunchAuthority(launch.authority, authority),
    );
}

/**
 * Deliver a staged overlay input only while the restored overlay resolves to
 * the exact same current binding. The durable workspace arm never becomes a
 * fallback carrier for the private value.
 */
export function usePluginDetailsPaneLaunch(input: Readonly<{
    placement: PluginUiSurfacePlacementProjection | null;
    targetKind: PluginDetailsDestinationTargetKind;
    projection: PluginUiProjectionModel | null | undefined;
    mount: PluginDetailsDestinationMountProps;
    destination: PluginUiDestinationReferenceV1;
    instanceKey?: PluginUiInstanceKeyV1;
}>): PluginDetailsPaneLaunch | null {
    const scope = React.useContext(PluginDetailsDestinationLaunchScopeContext);
    const authority = React.useMemo(() => (
        scope && input.placement
            ? resolvePluginSurfaceLaunchAuthority({
                placement: input.placement,
                accountLifetime: scope.accountLifetime,
                scoped: createPluginDetailsDestinationLaunchScopeFacts({
                    projection: input.projection,
                    mount: input.mount,
                }),
            })
            : null
    ), [input.mount, input.placement, input.projection, scope]);
    const overlayKey = React.useMemo(() => buildPluginDetailsPaneOverlayKey({
        destination: input.destination,
        ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
    }), [input.destination, input.instanceKey]);
    const subscribe = React.useCallback((onStoreChange: () => void) => (
        scope ? scope.store.subscribe(onStoreChange) : () => {}
    ), [scope]);
    const getSnapshot = React.useCallback(() => (
        scope
            ? resolvePluginDetailsPaneLaunch({
                store: scope.store,
                authority,
                targetKind: input.targetKind,
                destination: input.destination,
                ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
            })
            : null
    ), [authority, input.destination, input.instanceKey, input.targetKind, scope]);
    const staged = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    const [delivered, setDelivered] = React.useState<PluginDetailsPaneLaunch | null>(null);
    const deliveredIsCurrent = isCurrentDetailsPaneLaunch({
        launch: delivered,
        authority,
        targetKind: input.targetKind,
        destination: input.destination,
        ...(input.instanceKey === undefined ? {} : { instanceKey: input.instanceKey }),
    });

    React.useEffect(() => {
        // First describe has not answered yet; missing authority is not a
        // settled withdrawal of the opener's exact pending handoff.
        if (input.mount.projectionPhase === 'establishing') return;
        scope?.store.retireHandoffIfAuthorityChanged({ authority, handoffKey: overlayKey });
    }, [authority, input.mount.projectionPhase, overlayKey, scope]);
    React.useEffect(() => {
        if (staged && scope) {
            setDelivered(staged);
            scope.store.settle(staged);
        } else if (delivered !== null && !deliveredIsCurrent && input.mount.projectionPhase !== 'establishing') {
            setDelivered(null);
        }
    }, [scope, staged, delivered, deliveredIsCurrent, input.mount.projectionPhase]);
    return staged ?? (deliveredIsCurrent ? delivered : null);
}

function isScopeCompatibleWithTarget(
    details: DetailsSurfaceRenderInputV1,
    targetKind: PluginDetailsDestinationTargetKind,
): boolean {
    return details.region === 'details' && details.scope.kind === targetKind;
}

function isSameDestination(
    left: PluginUiDestinationReferenceV1,
    right: PluginUiDestinationReferenceV1,
): boolean {
    return left.pluginId === right.pluginId && left.localId === right.localId;
}

function isSameInstanceKey(
    left: PluginUiInstanceKeyV1 | undefined,
    right: PluginUiInstanceKeyV1 | undefined,
): boolean {
    return left === right;
}

/**
 * Resolve exactly one current registry placement for this durable resource.
 * A same-named placement in a different target/container is not a fallback;
 * duplicate exact placements are likewise unavailable until the registry is
 * corrected rather than letting order choose an owner.
 */
export function resolvePluginDetailsDestinationPlacement(input: Readonly<{
    resource: PluginDetailsDestinationResourceV1;
    targetKind: PluginDetailsDestinationTargetKind;
    projection: PluginUiProjectionModel | null | undefined;
    projectionPhase: PluginUiProjectionPhase;
    policyContext?: PluginUiPolicyEvaluationContext;
    runtimeAdmission?: PluginSurfaceDestinationRuntimeAdmission;
}>): PluginDetailsDestinationPlacementResolution {
    if (input.projectionPhase === 'establishing') {
        return { kind: 'unresolved', resource: input.resource };
    }
    if (input.projectionPhase !== 'current' && input.projectionPhase !== 'retainedOffline') {
        return {
            kind: 'unavailable',
            resource: input.resource,
            reason: 'details_destination_projection_unavailable',
        };
    }
    if (!input.projection) {
        return {
            kind: 'unavailable',
            resource: input.resource,
            reason: 'details_destination_projection_unavailable',
        };
    }

    const matches = selectPluginSurfacePlacementsByDestination(
        input.projection,
        input.resource.destination,
    ).filter((placement) => (
        placement.binding.container === 'detailsTab'
        && placement.binding.targetKind === input.targetKind
    ));
    if (matches.length !== 1) {
        return {
            kind: 'unavailable',
            resource: input.resource,
            reason: 'details_destination_not_admitted',
        };
    }

    const placement = matches[0]!;
    // Account declarations can make the aggregate current while this exact
    // Machine's retained placement is still establishing. It has not changed
    // authority: keep the shared tab pending until its producer settles.
    if (readPluginUiContributionOrigin(placement)?.phase === 'establishing') {
        return { kind: 'unresolved', resource: input.resource };
    }
    if (
        input.runtimeAdmission
        && !isPluginUiDestinationBindingAdmittedAtRuntimeV1({
            binding: placement.binding,
            ...input.runtimeAdmission,
        })
    ) {
        return {
            kind: 'unavailable',
            resource: input.resource,
            reason: 'details_destination_platform_unavailable',
        };
    }
    if (placement.availability.state !== 'available') {
        return {
            kind: 'unavailable',
            resource: input.resource,
            reason: placement.availability.reason,
        };
    }
    if (!canRenderPluginUiProjectionEntry(placement, input.policyContext)) {
        return {
            kind: 'unavailable',
            resource: input.resource,
            reason: 'details_destination_policy_unavailable',
        };
    }
    return { kind: 'available', resource: input.resource, placement };
}

const viewerChoiceStylesheet = StyleSheet.create((theme) => ({
    root: {
        borderBottomColor: theme.colors.border.default,
        borderBottomWidth: 1,
        backgroundColor: theme.colors.surface.base,
        paddingHorizontal: theme.space.s10,
    },
    // One band height: a choice without an attribution line stands as tall as its neighbours. The band's
    // vertical padding sits inside the scroller, which clips, so a choice's hit area can reach into it.
    choices: {
        alignItems: 'stretch',
        gap: theme.space.s8,
        paddingRight: theme.space.s10,
        paddingVertical: theme.space.s6,
    },
    choice: {
        maxWidth: 220,
        borderColor: theme.colors.border.default,
        borderRadius: 8,
        borderWidth: 1,
        justifyContent: 'center',
        paddingHorizontal: theme.space.s10,
        paddingVertical: theme.space.s4,
    },
    choicePressed: {
        opacity: motionTokens.press.opacitySubtle,
    },
    choiceSelected: {
        backgroundColor: theme.colors.surface.base,
        borderColor: theme.colors.border.strong,
    },
    choiceDisabled: {
        opacity: 0.5,
    },
    choiceContent: {
        minWidth: 0,
    },
    label: {
        color: theme.colors.text.secondary,
        ...Typography.variant('meta'),
    },
    labelSelected: {
        color: theme.colors.text.primary,
        ...Typography.default('semiBold'),
    },
    detail: {
        color: theme.colors.text.secondary,
        marginTop: 1,
        ...Typography.variant('micro', 'semiBold'),
    },
}));

/**
 * Fixed Details chrome for a host-supplied candidate model. It deliberately
 * accepts labels and commands rather than a plugin node: layout, focus,
 * accessibility state, and pending-action serialization remain host-owned.
 */
export function PluginDetailsViewerChoiceChrome(props: Readonly<{
    model: PluginDetailsViewerChoiceModel;
}>): React.ReactElement | null {
    const styles = viewerChoiceStylesheet;
    const { theme } = useUnistyles();
    const materialColor = useHappierMaterialColorResolver();
    const [pending, setPending] = React.useState(false);
    const tabRefs = React.useRef(new Map<string, HappierFocusable>());

    const selectCandidate = React.useCallback((candidate: PluginDetailsViewerChoice) => {
        if (pending || candidate.disabled === true || candidate.selected) return;
        setPending(true);
        let operation: Promise<void>;
        try {
            operation = props.model.selectCandidate(candidate.id);
        } catch {
            setPending(false);
            return;
        }
        void operation.catch(() => undefined).finally(() => {
            setPending(false);
        });
    }, [pending, props.model]);

    // Returns whether the key was a tab-selection key: the shared pressable then consumes the event.
    const handleTabKeyDown = React.useCallback((candidateIndex: number, key: string): boolean => {
        const nextIndex = resolveHappierTabKeySelection({
            tabs: props.model.candidates.map((candidate) => ({
                disabled: pending || candidate.disabled === true,
            })),
            currentIndex: candidateIndex,
            key,
            rtl: I18nManager.isRTL,
        });
        if (nextIndex === null || nextIndex < 0) return false;
        const nextCandidate = props.model.candidates[nextIndex];
        if (!nextCandidate) return false;
        selectCandidate(nextCandidate);
        if (nextIndex !== candidateIndex) tabRefs.current.get(nextCandidate.id)?.focus?.();
        return true;
    }, [pending, props.model.candidates, selectCandidate]);

    if (props.model.candidates.length === 0) return null;

    return (
        <View
            style={[styles.root, { backgroundColor: materialColor(theme.colors.surface.base, 'transparent') }]}
            accessibilityRole="tablist"
            accessibilityLabel={t('common.fileViewer')}
        >
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.choices}
            >
                {props.model.candidates.map((candidate, candidateIndex) => {
                    const disabled = pending || candidate.disabled === true;
                    const accessibilityLabel = candidate.detail
                        ? `${candidate.label} · ${candidate.detail}`
                        : candidate.label;
                    return (
                        <HappierPressable
                            key={candidate.id}
                            controlRef={(node) => {
                                if (node) tabRefs.current.set(candidate.id, node);
                                else tabRefs.current.delete(candidate.id);
                            }}
                            testID={`plugin-details-viewer-choice:${candidate.id}`}
                            accessibilityRole="tab"
                            accessibilityLabel={accessibilityLabel}
                            selected={candidate.selected}
                            disabled={disabled}
                            tabIndex={Platform.OS === 'web' ? (candidate.selected && !disabled ? 0 : -1) : undefined}
                            onKeyDown={Platform.OS === 'web' ? (key) => handleTabKeyDown(candidateIndex, key) : undefined}
                            onPress={() => selectCandidate(candidate)}
                            // The choices sit one gap apart in a clipping scroller: the hit area takes half the gap
                            // sideways and the band's padding above and below.
                            hitReach={{ left: theme.space.s8 / 2, right: theme.space.s8 / 2, top: theme.space.s6, bottom: theme.space.s6 }}
                            style={(interactionState) => [
                                styles.choice,
                                candidate.selected ? styles.choiceSelected : null,
                                candidate.selected ? { backgroundColor: materialColor(theme.colors.surface.base) } : null,
                                disabled ? styles.choiceDisabled : null,
                                !disabled && interactionState.pressed ? styles.choicePressed : null,
                                // Inset: a choice fills its horizontal scroller's height, which clips outside it.
                                focusRingStyle({ focused: resolveHappierFocusRingVisible(interactionState.focused), color: theme.colors.border.focus, placement: 'inset' }),
                            ]}
                        >
                            <View style={styles.choiceContent}>
                                <Text
                                    numberOfLines={1}
                                    ellipsizeMode="tail"
                                    style={[
                                        styles.label,
                                        candidate.selected ? styles.labelSelected : null,
                                    ]}
                                >
                                    {candidate.label}
                                </Text>
                                {candidate.detail ? (
                                    <Text
                                        testID={`plugin-details-viewer-choice-detail:${candidate.id}`}
                                        numberOfLines={1}
                                        ellipsizeMode="tail"
                                        style={styles.detail}
                                    >
                                        {candidate.detail}
                                    </Text>
                                ) : null}
                            </View>
                        </HappierPressable>
                    );
                })}
            </ScrollView>
        </View>
    );
}

function PluginDetailsDestinationSurfaceFrame(props: Readonly<{
    header?: React.ReactNode;
    viewerChoice: PluginDetailsViewerChoiceModel | null;
    children: React.ReactNode;
}>): React.ReactElement {
    return (
        <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
            {props.header ?? null}
            {props.viewerChoice ? <PluginDetailsViewerChoiceChrome model={props.viewerChoice} /> : null}
            <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
                {props.children}
            </View>
        </View>
    );
}

function isCurrentDetailsDestinationLaunch(input: Readonly<{
    launch: PluginDetailsDestinationLaunch | null;
    authority: PluginSurfaceLaunchAuthority | null;
    targetKind: PluginDetailsDestinationTargetKind;
    resource: PluginDetailsDestinationResourceV1;
    tabKey: string;
}>): input is typeof input & Readonly<{
    launch: PluginDetailsDestinationLaunch;
    authority: PluginSurfaceLaunchAuthority;
}> {
    const { authority, launch, resource } = input;
    return Boolean(
        launch
        && authority
        && launch.targetKind === input.targetKind
        && launch.tabKey === input.tabKey
        && isSameDestination(launch.destination, resource.destination)
        && isSameInstanceKey(launch.instanceKey, resource.instanceKey)
        && isSamePluginSurfaceLaunchAuthority(launch.authority, authority),
    );
}

function isRetainableDetailsDestinationLaunch(input: Readonly<{
    launch: PluginDetailsDestinationLaunch | null;
    targetKind: PluginDetailsDestinationTargetKind;
    resource: PluginDetailsDestinationResourceV1;
    tabKey: string;
}>): input is typeof input & Readonly<{ launch: PluginDetailsDestinationLaunch }> {
    const { launch, resource } = input;
    return Boolean(
        launch
        && launch.authority.accountLifetime?.isCurrent() !== false
        && launch.targetKind === input.targetKind
        && launch.tabKey === input.tabKey
        && isSameDestination(launch.destination, resource.destination)
        && isSameInstanceKey(launch.instanceKey, resource.instanceKey),
    );
}

/**
 * The one details mount that takes a private pending launch. Taking it moves
 * the value out of the scope slot into its tab lifetime (File viewers) or its
 * mount (other one-shot launches). A later open replaces the whole launch.
 */
function PluginDetailsDestinationSurfaceMount(props: Readonly<{
    targetKind: PluginDetailsDestinationTargetKind;
    projection: PluginUiProjectionModel | null | undefined;
    mount: PluginDetailsDestinationMountProps;
    resolution: PluginDetailsDestinationPlacementResolution;
    details: DetailsSurfaceRenderInputV1;
    renderFallback: (fallback: PluginDetailsDestinationFallback) => React.ReactNode;
}>): React.ReactElement {
    const scope = React.useContext(PluginDetailsDestinationLaunchScopeContext);
    const targetNavigationBinding = usePluginSurfaceDestinationNavigationBinding();
    const fallbackOpenSurface = usePluginDetailsDestinationOpenSurfaceHandler({
        targetKind: props.targetKind,
        projection: props.projection,
        mount: props.mount,
        openTab: props.details.callbacks.openTab,
        openOverlay: props.details.callbacks.openOverlay,
    });
    const openSurface = targetNavigationBinding?.openSurface ?? fallbackOpenSurface;
    const resource = props.resolution.resource;
    const tabKey = props.details.tab.key;
    const authority = React.useMemo(() => (
        scope && props.resolution.kind === 'available'
            ? resolvePluginSurfaceLaunchAuthority({
                placement: props.resolution.placement,
                accountLifetime: scope.accountLifetime,
                scoped: createPluginDetailsDestinationLaunchScopeFacts({
                    projection: props.projection,
                    mount: props.mount,
                }),
            })
            : null
    ), [props.mount, props.projection, props.resolution, scope]);
    const subscribe = React.useCallback((onStoreChange: () => void) => (
        scope ? scope.store.subscribe(onStoreChange) : () => {}
    ), [scope]);
    const getSnapshot = React.useCallback(() => (
        scope
            ? resolvePluginDetailsDestinationLaunch({
                store: scope.store,
                authority,
                targetKind: props.targetKind,
                resource,
                tabKey,
            })
            : null
    ), [authority, resource, scope, tabKey, props.targetKind]);
    const staged = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    const [delivered, setDelivered] = React.useState<PluginDetailsDestinationLaunch | null>(null);
    // File host custody follows the tab, not a responsive presentation's mount.
    // Other one-shot launches retain their existing mount-local lifetime.
    const fileLaunchField = useDetailsTabPresentationField(DETAILS_TAB_FILE_VIEWER_LAUNCH_FIELD);
    const retainedFileLaunch = fileLaunchField?.value as PluginDetailsDestinationLaunch | undefined;
    const currentDelivered = delivered ?? retainedFileLaunch ?? null;
    const deliveredIsCurrent = props.resolution.kind === 'available' && isCurrentDetailsDestinationLaunch({
        launch: currentDelivered,
        authority,
        targetKind: props.targetKind,
        resource,
        tabKey,
    });
    const launch = staged ?? (deliveredIsCurrent ? currentDelivered : null);
    // A tab opened with a one-shot launch may settle back to this owner; one stable binding per launch, so the
    // mount's handlers (and its single settlement) survive re-renders.
    const closeTab = props.details.callbacks.closeTab;
    const launchBinding = launch?.binding;
    const launched = launch?.input !== undefined || launchBinding?.openableWorkspaceFile !== undefined;
    const surfaceBinding = React.useMemo(() => bindPluginDetailsDestinationOpenSurface({
        binding: launchBinding,
        openSurface,
        ...(launched && closeTab ? { closeOwnTab: () => closeTab(tabKey) } : {}),
    }), [closeTab, launchBinding, launched, openSurface, tabKey]);
    const deviceType = useDeviceType();
    // Resolve current authority and the exact private handoff before granting
    // the File host's phone placement. A durable tab/input is not that custody.
    const resolution: PluginDetailsDestinationPlacementResolution = props.resolution.kind === 'available'
        && !isPluginUiDestinationBindingAdmittedAtRuntimeV1({
            binding: props.resolution.placement.binding,
            platform: props.mount.platform ?? 'web',
            formFactor: props.mount.formFactor ?? resolvePluginUiRuntimeFormFactor({ deviceType }),
            hostPurpose: readPluginSurfaceFileViewerHostPurpose(launch?.binding),
        })
        ? { kind: 'unavailable', resource, reason: 'details_destination_platform_unavailable' }
        : props.resolution;
    const retainedDelivered = isRetainableDetailsDestinationLaunch({
        launch: currentDelivered,
        targetKind: props.targetKind,
        resource,
        tabKey,
    }) ? currentDelivered : null;
    const fallback = resolution.kind === 'available'
        ? retainedDelivered && !deliveredIsCurrent
            ? {
                kind: 'unavailable' as const,
                resource,
                reason: 'details_destination_launch_authority_changed',
                details: props.details,
            }
            : null
        : {
            kind: resolution.kind,
            resource,
            ...(resolution.kind === 'unavailable' ? { reason: resolution.reason } : {}),
            details: props.details,
        };
    const fallbackLaunch = fallback && retainedDelivered ? retainedDelivered : null;
    const fallbackInvocationRef = React.useRef<Readonly<{
        launch: PluginDetailsDestinationLaunch;
        reason: string | undefined;
    }> | null>(null);

    React.useEffect(() => {
        if (props.mount.projectionPhase === 'establishing') return;
        scope?.store.retireHandoffIfAuthorityChanged({
            authority,
            handoffKey: tabKey,
        });
    }, [authority, props.mount.projectionPhase, scope, tabKey]);
    React.useEffect(() => {
        if (staged && scope) {
            if (fileLaunchField && readPluginSurfaceFileViewerHostPurpose(staged.binding)) {
                fileLaunchField.setValue(staged);
                setDelivered(null);
            } else {
                setDelivered(staged);
            }
            scope.store.settle(staged);
        } else if (delivered !== null && !deliveredIsCurrent && props.mount.projectionPhase !== 'establishing') {
            setDelivered(null);
        }
    }, [scope, staged, delivered, deliveredIsCurrent, props.mount.projectionPhase, fileLaunchField]);
    React.useEffect(() => {
        // A newly mounted presenter can still be resolving its credential
        // reader. Pending resolution must not replace the retained File tab.
        if (!fallback || fallback.kind === 'unresolved' || !fallbackLaunch?.unavailableFallback) return;
        const prior = fallbackInvocationRef.current;
        if (prior?.launch === fallbackLaunch && prior.reason === fallback.reason) return;
        fallbackInvocationRef.current = Object.freeze({
            launch: fallbackLaunch,
            reason: fallback.reason,
        });
        try {
            fallbackLaunch.unavailableFallback(fallback);
        } catch {
            // Recovery is host-owned best effort; failure must not revive a
            // retired private ref or replace the canonical tombstone.
        }
    }, [fallback, fallbackLaunch]);
    if (fallback) {
        return <>{props.renderFallback(fallback)}</>;
    }
    // Resolution is now narrowed to the exact available binding; only that
    // branch may receive private launch state or mount a plugin renderer.
    if (resolution.kind !== 'available') {
        return <DetailsSurfaceFallback status="missing" />;
    }
    const context: PluginDetailsDestinationRenderContext = {
        resource,
        tabKey,
        placement: resolution.placement,
        details: props.details,
    };
    let viewerChoice: PluginDetailsViewerChoiceModel | null = null;
    try {
        viewerChoice = launch?.viewerChoice?.(context) ?? null;
    } catch {
        viewerChoice = null;
    }
    let header: React.ReactNode = null;
    try {
        header = launch?.header?.(context) ?? null;
    } catch {
        header = null;
    }
    // A Details tab is a plugin page beside the Session: its body takes the App page's column, so the plugin's
    // toolbars, sheets and editors stand on the page edge its header already keeps. As there, the plugin owns its
    // scrolling, so the body stops above a phone's floating tab bar.
    const placementHost = (
        <PluginSurfaceFocusEligibilityProvider active>
            <FloatingChromeClearedFrame style={pluginPageContentFrameStyle}>
            <PluginPageColumnEdges>
            <PluginSurfacePlacementHost
                {...props.mount}
                placement={resolution.placement}
                pluginUiProjection={props.projection}
                projectionInteractionEnabled={props.mount.projectionPhase === 'current'
                    && props.mount.projectionInteractionEnabled === true}
                binding={surfaceBinding}
                launchInput={launch?.input}
                mountInstanceKey={resource.instanceKey}
                subPath={undefined}
            />
            </PluginPageColumnEdges>
            </FloatingChromeClearedFrame>
        </PluginSurfaceFocusEligibilityProvider>
    );
    return viewerChoice || header
        ? <PluginDetailsDestinationSurfaceFrame header={header} viewerChoice={viewerChoice}>{placementHost}</PluginDetailsDestinationSurfaceFrame>
        : placementHost;
}

export function createPluginDetailsDestinationSurfaceRenderer(input: Readonly<{
    targetKind: PluginDetailsDestinationTargetKind;
    projection: PluginUiProjectionModel | null | undefined;
    mount: PluginDetailsDestinationMountProps;
    renderFallback?: (fallback: PluginDetailsDestinationFallback) => React.ReactNode;
}>): DetailsSurfaceRendererV1 {
    const renderFallback = (fallback: PluginDetailsDestinationFallback): React.ReactNode => {
        if (input.renderFallback) return input.renderFallback(fallback);
        return (
            <DetailsSurfaceFallback
                status={fallback.kind === 'unresolved' ? 'pending' : 'missing'}
                reason={fallback.reason}
            />
        );
    };

    return {
        id: `plugin-details-destination:${input.targetKind}`,
        owner: 'plugin',
        order: 5,
        canRender: (details) => (
            isScopeCompatibleWithTarget(details, input.targetKind)
            && normalizePluginDetailsDestinationResource(details.tab.resource) !== null
        ),
        render: (details) => {
            const resource = normalizePluginDetailsDestinationResource(details.tab.resource);
            if (!resource) {
                return <DetailsSurfaceFallback status="missing" />;
            }
            const resolution = resolvePluginDetailsDestinationPlacement({
                resource,
                targetKind: input.targetKind,
                projection: input.projection,
                projectionPhase: input.mount.projectionPhase,
                policyContext: input.mount.policyContext,
            });
            return (
                <PluginDetailsDestinationSurfaceMount
                    targetKind={input.targetKind}
                    projection={input.projection}
                    mount={input.mount}
                    resolution={resolution}
                    details={details}
                    renderFallback={renderFallback}
                />
            );
        },
    };
}
